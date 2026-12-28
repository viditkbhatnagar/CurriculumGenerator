/**
 * Start from an existing course document.
 *
 * Athira Hari at India Learns asked on 19 November 2026 to develop courses already drafted in
 * ChatGPT here. Mounted at /api/v3/workflow. `parse` reads a document and returns what was
 * found for the author to review; nothing is saved. `apply` saves the confirmed modules as the
 * Step 4 blueprint and the rest of the document's content (services/courseContent) for the steps
 * to use as they are generated. The Step 1 values are applied by the form itself, which the author submits.
 */
import express, { Request, Response } from 'express';
import multer from 'multer';
import { validateJWT, loadUser, requireRole, requireSignedIn } from '../middleware/auth';
import { UserRole } from '../types/auth';
import { loggingService } from '../services/loggingService';
import { CurriculumWorkflow } from '../models/CurriculumWorkflow';
import {
  COURSE_DOCUMENT_MAX_BYTES,
  blocksFromFile,
  importCourseDocument,
} from '../services/courseDocumentImport';
import { blocksToText } from '../services/courseDocumentBlocks';
import { compareEditedDeck } from '../services/editedDeck';
import {
  compareEditedFile,
  editedFileProblem,
  editedFileRefusal,
} from '../services/editedStepFile';
import { applyProgrammeHours } from '../services/moduleBlueprintService';
import { toBlueprint } from '../services/courseDocumentMapping';
import { cleanContent, hasContent, type CourseContent } from '../services/courseContent';
import { ImportedCourse } from '../models/ImportedCourse';
import { FinishedCourseError, importFinishedCourse } from '../services/finishedCourseImport';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: COURSE_DOCUMENT_MAX_BYTES, files: 1 },
});

const fail = (res: Response, status: number, error: string) =>
  res.status(status).json({ success: false, error });

/** Larger than a document: a finished course carries every lesson and slide (about 1MB a module). */
const uploadCourse = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 40 * 1024 * 1024, files: 1 },
}).single('file');

/**
 * POST /import-finished — a course finished on another copy of the generator (field "file", as
 * GET /:id returns it) into the account of `ownerEmail`, as a private course. Sent again by the
 * same person, it replaces the copy here.
 */
router.post(
  '/import-finished',
  validateJWT,
  loadUser,
  requireSignedIn,
  requireRole(UserRole.ADMINISTRATOR, UserRole.FACULTY),
  (req: Request, res: Response) => {
    uploadCourse(req, res, async (err: unknown) => {
      const file = (req as Request & { file?: Express.Multer.File }).file;
      if (err || !file) return fail(res, 400, 'Choose a course file of up to 40 MB.');
      try {
        const importedBy = String(req.user?.id);
        const result = await importFinishedCourse(
          file.buffer.toString('utf8'),
          req.body?.ownerEmail,
          importedBy
        );
        loggingService.info('Finished course added', { ...result, importedBy });
        res.status(result.replaced ? 200 : 201).json({ success: true, data: result });
      } catch (error) {
        if (error instanceof FinishedCourseError) return fail(res, error.status, error.message);
        loggingService.error('Error adding a finished course', { error });
        fail(res, 500, 'Could not add that course. Nobody but its owner can see what was saved.');
      }
    });
  }
);

/** POST /:id/import-course/parse — a file (field "file") or JSON { text }. Saves nothing. */
router.post('/:id/import-course/parse', validateJWT, loadUser, (req: Request, res: Response) => {
  upload.single('file')(req, res, async (err: unknown) => {
    if (err) {
      const tooBig = (err as { code?: string }).code === 'LIMIT_FILE_SIZE';
      return fail(res, 400, tooBig ? 'That file is over 10 MB.' : 'Upload failed');
    }
    try {
      const file = (req as Request & { file?: Express.Multer.File }).file;
      const text = typeof req.body?.text === 'string' ? req.body.text : '';
      if (!file && !text.trim()) return fail(res, 400, 'Upload a document or paste its text.');

      const workflow = await CurriculumWorkflow.findById(req.params.id).select('_id');
      if (!workflow) return fail(res, 404, 'Workflow not found');

      const result = await importCourseDocument({
        buffer: file?.buffer,
        filename: file?.originalname,
        text,
        workflowId: req.params.id,
      });
      res.json({ success: true, data: result });
    } catch (error) {
      loggingService.error('Error reading course document', { error });
      fail(res, 422, error instanceof Error ? error.message : 'Could not read that document');
    }
  });
});

const countsOf = (content: CourseContent): Record<string, number> =>
  Object.fromEntries(Object.entries(content).map(([kind, list]) => [kind, list.length]));

/** GET /:id/import-course — which course document the steps draw on, and how much of each kind. */
router.get('/:id/import-course', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const found = await ImportedCourse.findOne({ workflowId: req.params.id }).lean();
    res.json({
      success: true,
      data: found
        ? {
            filename: found.filename,
            savedAt: found.updatedAt,
            counts: countsOf(found.content),
            notes: found.content.notes,
          }
        : null,
    });
  } catch (error) {
    loggingService.error('Error reading the imported course', { error });
    fail(res, 500, 'Could not read the imported course');
  }
});

/** POST /:id/import-course/apply — save the reviewed modules and content. */
router.post(
  '/:id/import-course/apply',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { modules, filename, credits, totalHours, content } = req.body as {
        modules?: Array<Record<string, unknown>>;
        content?: unknown;
        filename?: string;
        credits?: number;
        totalHours?: number;
      };
      const kept = content === undefined ? null : cleanContent(content);
      if (!Array.isArray(modules) || (modules.length === 0 && !(kept && hasContent(kept)))) {
        return fail(res, 400, 'Provide at least one module');
      }
      const workflow = await CurriculumWorkflow.findById(req.params.id);
      if (!workflow) return fail(res, 404, 'Workflow not found');

      const asNumber = (v: unknown): number | null =>
        v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) || Number(v) <= 0
          ? null
          : Number(v);
      const list = (v: unknown): string[] =>
        Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : [];

      const cleaned = toBlueprint(
        modules.map((m, i) => ({
          sequenceOrder: i + 1,
          code: String(m.code || ''),
          title: String(m.title || ''),
          credits: asNumber(m.credits),
          contactHours: asNumber(m.contactHours),
          independentHours: asNumber(m.independentHours),
          totalHours: asNumber(m.totalHours),
          topics: list(m.sourceTopics ?? m.topics),
          outcomes: list(m.sourceOutcomes ?? m.outcomes),
          group: String(m.group || ''),
          isElective: !!m.isElective,
        }))
      );
      const untitled = modules.length - cleaned.length;
      if (untitled) return fail(res, 400, `${untitled} module(s) have no title`);

      // Hours come from the document where it gave them; where it gave only credits, from the
      // programme figures the author has confirmed (hours per credit), never from a guess.
      const withHours = applyProgrammeHours(cleaned, {
        credits: asNumber(credits) ?? undefined,
        totalHours: asNumber(totalHours) ?? undefined,
      });

      // Content of a module the author took off the list goes with it.
      if (kept) {
        const codes = new Set(cleaned.map((m) => m.code));
        const stays = (item: { module: string }) => !item.module || codes.has(item.module);
        if (cleaned.length) {
          kept.readings = kept.readings.filter(stays);
          kept.assessments = kept.assessments.filter(stays);
          kept.cases = kept.cases.filter(stays);
          kept.terms = kept.terms.filter(stays);
          kept.lessons = kept.lessons.filter(stays);
        }
        await ImportedCourse.updateOne(
          { workflowId: workflow._id },
          { $set: { filename: String(filename || 'imported course document'), content: kept } },
          { upsert: true }
        );
      }
      const counts = kept ? countsOf(kept) : null;
      if (!cleaned.length) {
        return res.json({ success: true, data: { moduleBlueprint: [], counts } });
      }

      (workflow as any).step4 = {
        ...((workflow as any).step4 || {}),
        moduleBlueprint: withHours,
        blueprintSource: {
          filename: filename || 'imported course document',
          uploadedAt: new Date(),
          totalCredits: withHours.reduce((sum, m) => sum + (m.credits || 0), 0),
          origin: 'course-document',
        },
      };
      workflow.markModified('step4');
      await workflow.save();

      loggingService.info('Course document blueprint saved', {
        workflowId: req.params.id,
        modules: withHours.length,
      });
      res.json({
        success: true,
        data: { moduleBlueprint: withHours, counts },
        message: `Structure saved — Step 4 will generate ${withHours.length} modules from it.`,
      });
    } catch (error) {
      loggingService.error('Error saving course document blueprint', { error });
      fail(res, 500, 'Failed to save the structure');
    }
  }
);

/**
 * POST /:id/step/:stepNumber/edited-file — an edited copy of the step (field "file").
 * Returns the differences from the stored step as proposed changes; saves nothing. The author
 * applies them through /apply-edit (services/editedStepFile).
 */
router.post(
  '/:id/step/:stepNumber/edited-file',
  validateJWT,
  loadUser,
  (req: Request, res: Response) => {
    upload.single('file')(req, res, async (err: unknown) => {
      if (err) {
        const tooBig = (err as { code?: string }).code === 'LIMIT_FILE_SIZE';
        return fail(res, 400, tooBig ? 'That file is over 10 MB.' : 'Upload failed');
      }
      try {
        const step = Number(req.params.stepNumber);
        const refusal = editedFileRefusal(step);
        if (refusal) return fail(res, 400, refusal);
        const file = (req as Request & { file?: Express.Multer.File }).file;
        if (!file) return fail(res, 400, 'Upload the edited file.');

        const workflow = await CurriculumWorkflow.findById(req.params.id).lean();
        if (!workflow) return fail(res, 404, 'Workflow not found');
        const stored = (
          workflow as unknown as Record<string, { notRequired?: unknown } | undefined>
        )[`step${step}`];
        if (!stored || stored.notRequired) {
          return fail(res, 400, `Step ${step} has nothing stored to compare the file with.`);
        }

        let characters: number | undefined;
        let result: { message: string; updates: unknown[] };
        if (step === 11) {
          if (!/\.pptx$/i.test(file.originalname)) {
            return fail(res, 400, 'Upload the edited PowerPoint (.pptx) file of one lesson.');
          }
          result = await compareEditedDeck(workflow, file.buffer);
        } else {
          const text = blocksToText(await blocksFromFile(file.buffer, file.originalname));
          const problem = editedFileProblem(text);
          if (problem) return fail(res, 422, problem);
          characters = text.length;
          result = await compareEditedFile(workflow, step, file.originalname, text);
        }
        const { message, updates } = result;
        res.json({
          success: true,
          data: {
            message,
            proposedChanges: updates.length ? { updates } : undefined,
            // Counted here, not taken from the model's own account of what it changed.
            changes: updates.length,
            characters,
          },
        });
      } catch (error) {
        loggingService.error('Error comparing an edited step file', { error });
        fail(res, 422, error instanceof Error ? error.message : 'Could not read that file');
      }
    });
  }
);

export default router;

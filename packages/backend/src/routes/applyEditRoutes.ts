/**
 * POST /api/v3/workflow/:id/apply-edit: save the changes the chat or an uploaded edited file
 * proposed.
 *
 * In a file of its own since 23 December 2026. Inside workflowRoutes it had no tests, because
 * that file's known type errors stop any test that loads it, and it reported changes as applied
 * that no screen showed. Every change sent now has exactly one outcome: it is placed on a field
 * the step really stores (utils/stepEdit), or it is returned with the reason it was not.
 */
import express, { Request, Response } from 'express';
import { validateJWT, loadUser } from '../middleware/auth';
import { CurriculumWorkflow } from '../models/CurriculumWorkflow';
import { inProgrammeOrder } from '../services/canvasContext';
import { recomputeStep4Totals } from '../services/credit/step4Totals';
import { loggingService } from '../services/loggingService';
import { hydrateModuleDecks, offloadModuleDecks } from '../services/pptDeckStore';
import { loadModulePlans, refreshAggregates, saveModulePlan } from '../services/step10Store';
import { loadPackRows, savePackRow } from '../services/step12Store';
import { hydratePackEntries } from '../services/step12Stubs';
import {
  propagateModuleTitleChange,
  refreshExam,
  refreshStep3Coverage,
  refreshStepCopies,
  regenerateStep10Modules,
  syncStep2CompetencyMirror,
} from '../services/stepEditEffects';
import { snapshotStep } from '../services/stepVersionService';
import { workflowService } from '../services/workflowService';
import { StepUpdate, applyStepEdit } from '../utils/stepEdit';
import { applyStep12Edit } from '../utils/step12Edit';

const router = express.Router();

interface Rejected {
  step: number;
  path?: string;
  action?: string;
  match?: unknown;
  reason: string;
}

/** "Lesson 11" of the whole programme, turned into the lesson's own module and id. */
function byGlobalNumber(update: StepUpdate, plans: any[]): StepUpdate {
  const { globalLessonNumber, ...match } = update.match || {};
  if (globalLessonNumber === undefined) return update;
  const lessons = plans.flatMap((p) =>
    (p.lessons || [])
      .slice()
      .sort((a: any, b: any) => (a.lessonNumber || 0) - (b.lessonNumber || 0))
      .map((lesson: any) => ({ moduleId: p.moduleId, lesson }))
  );
  const hit = lessons[Number(globalLessonNumber) - 1];
  if (!hit) return { ...update, match: { ...match, lessonId: `lesson ${globalLessonNumber}` } };
  return {
    ...update,
    match: { ...match, moduleId: hit.moduleId, lessonId: hit.lesson.lessonId },
  };
}

const moduleTitles = (workflow: any) =>
  new Map<string, string>((workflow.step4?.modules || []).map((m: any) => [m.id, m.title]));
const moduleHours = (workflow: any) =>
  JSON.stringify(
    (workflow.step4?.modules || []).map((m: any) => [m.id, m.credits, m.totalHours, m.contactHours])
  );

function outcomeMessage(applied: number, rejected: Rejected[], kept: string[], queued: number) {
  const total = applied + rejected.length;
  return [
    `Applied ${applied} of ${total} change${total === 1 ? '' : 's'}.`,
    rejected.length ? `${rejected.length} could not be applied.` : '',
    kept.length
      ? `Left out of the new version but kept: ${kept.join(', ')}. Ask for an item to be deleted if it should go.`
      : '',
    queued ? `${queued} module(s) queued for lesson plan regeneration.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

const refusal = (rejected: Rejected[]) => {
  const reasons = [...new Set(rejected.map((r) => r.reason))];
  const advice = reasons.some((r) => /matched|match|which item/.test(r))
    ? ' Name the item by its code (for example PLO1 or M1-LO2) or quote its text.'
    : '';
  return `The change could not be applied: ${reasons.join('; ')}.${advice}`;
};

router.post('/:id/apply-edit', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { stepNumber, newContent, snapshotFirst } = req.body;
    const fail = (status: number, error: string) =>
      res.status(status).json({ success: false, error });

    if (!stepNumber || !newContent) return fail(400, 'stepNumber and newContent are required');
    const updates: StepUpdate[] = newContent.updates;
    if (!Array.isArray(updates) || !updates.length) {
      return fail(400, 'No change was named, so nothing was saved.');
    }

    const workflow: any = await CurriculumWorkflow.findById(id);
    if (!workflow) return fail(404, 'Workflow not found');
    if (!workflow[`step${stepNumber}`]) return fail(400, `Step ${stepNumber} data not found`);
    loggingService.info('Applying canvas edit', {
      workflowId: id,
      stepNumber,
      updates: updates.length,
    });

    // ---- place every change, in memory
    const rejected: Rejected[] = [];
    const kept: string[] = [];
    const touched = new Set<number>();
    const regenerate = new Set<string>();
    const titlesBefore = moduleTitles(workflow);
    const hoursBefore = moduleHours(workflow);
    const examBefore = workflow.step13 && structuredClone(workflow.step13);
    // Lessons, slides and assignment packs are stored outside the workflow: read once, when first needed.
    let plans: any[] | null = null;
    let plansBefore: any[] = [];
    const decks = new Map<any, any>();
    let packs: any[] | null = null;
    let packsBefore: any[] = [];

    const place = async (step: number, update: StepUpdate): Promise<string | undefined> => {
      const data = workflow[`step${step}`];
      if (!data) return `Step ${step} has not been generated yet`;
      if (step === 12) {
        const entries = data.moduleAssignmentPacks || [];
        packs ??= packsBefore = hydratePackEntries(entries, await loadPackRows(id));
        const result = applyStep12Edit(packs, update as any);
        if ('problem' in result) return result.problem;
        packs = result.packs;
        return undefined;
      }
      if (step === 10) {
        if (!plans) {
          plans = inProgrammeOrder(await loadModulePlans(id), data.moduleLessonPlans || []);
          plansBefore = structuredClone(plans);
        }
        if (update?.action === 'regenerate') {
          const named = update.match?.moduleId ?? update.match?.moduleCode;
          const plan = plans.find((p) => named && [p.moduleId, p.moduleCode].includes(named));
          if (!plan) return `no module of Step 10 matched ${JSON.stringify(update.match || {})}`;
          regenerate.add(plan.moduleId);
          return undefined;
        }
      }
      let target = data;
      if (step === 10) target = { moduleLessonPlans: plans };
      if (step === 11) {
        const moduleId = update?.match?.deckId && update.match.moduleId;
        const entry = (data.modulePPTDecks || []).find((m: any) => m.moduleId === moduleId);
        if (!entry) return 'slides are edited on the PowerPoint step, not from the chat';
        if (!decks.has(entry)) decks.set(entry, structuredClone(await hydrateModuleDecks(entry)));
        const mod = decks.get(entry);
        // Slides whose text could not be fetched would be saved back empty.
        if (mod.pptDecks.some((d: any) => (d.slides || []).some((s: any) => !s?.content))) {
          return 'the stored slides could not be read; try again later';
        }
        target = { modulePPTDecks: [mod] };
      }
      const result = applyStepEdit(
        step,
        target,
        step === 10 && update ? byGlobalNumber(update, plans) : update
      );
      if ('problem' in result) return result.problem;
      kept.push(...result.kept);
      return undefined;
    };

    for (const update of updates) {
      const step = Number(update?.step || stepNumber);
      const reason = await place(step, update);
      if (reason) {
        const { path, action, match } = update || {};
        rejected.push({ step, path, action, match, reason });
      } else touched.add(step);
    }
    const refuse = () => {
      loggingService.warn('Apply-edit produced no changes', { workflowId: id, rejected });
      return res.status(400).json({
        success: false,
        error: refusal(rejected),
        rejected,
        appliedCount: 0,
        rejectedCount: rejected.length,
        totalUpdates: updates.length,
      });
    };
    if (rejected.length === updates.length) return refuse();

    // An uploaded edited file can change a great deal at once: the step as it was is kept in its
    // version history first, so the upload can be undone (services/editedStepFile).
    if (snapshotFirst === true) await snapshotStep(id, Number(stepNumber));

    // ---- bring what depends on the changed steps back in line with them
    for (const [moduleId, title] of moduleTitles(workflow)) {
      const old = titlesBefore.get(moduleId);
      if (old === undefined || old === title) continue;
      await propagateModuleTitleChange(workflow, moduleId, old, title);
      if (workflow.step9) refreshStepCopies(workflow, 9);
    }
    if (moduleHours(workflow) !== hoursBefore) recomputeStep4Totals(workflow);
    if (touched.has(2)) syncStep2CompetencyMirror(workflow.step2);
    // Step 3's coverage is counted against the job tasks of Step 1 and the items of Step 2.
    if ((touched.has(1) || touched.has(2) || touched.has(3)) && workflow.step3?.outcomes?.length) {
      refreshStep3Coverage(workflow.step3, workflow.step2, workflow.step1);
      workflow.markModified('step3');
    }
    // Step 5's checks read its sources and the Step 4 outcomes they support. The one rebuild
    // used by generation and the source editor is used here too.
    if ((touched.has(4) || touched.has(5)) && Array.isArray(workflow.step5?.sources)) {
      workflowService.rebuildStep5InPlace(workflow);
    }
    for (const step of [6, 8, 9] as const) if (touched.has(step)) refreshStepCopies(workflow, step);
    if (touched.has(13)) refreshExam(workflow, examBefore);

    // ---- save
    if (packs && packs !== packsBefore) {
      const entries: any[] = workflow.step12.moduleAssignmentPacks || [];
      const next: any[] = [];
      for (let i = 0; i < packs.length; i++) {
        next.push(packs[i] === packsBefore[i] ? entries[i] : await savePackRow(id, packs[i]));
      }
      workflow.step12.moduleAssignmentPacks = next;
    }
    if (touched.has(11)) {
      const entries: any[] = workflow.step11.modulePPTDecks;
      for (const [entry, mod] of decks) {
        for (const deck of mod.pptDecks) {
          deck.slides = (deck.slides || []).map((s: any, i: number) => ({
            ...s,
            slideNumber: i + 1,
          }));
          deck.slideCount = deck.slides.length;
        }
        // Without the old key: slides kept inline must not be read from the file they replace.
        const edited = { ...mod, slidesS3Key: undefined };
        entries[entries.indexOf(entry)] = await offloadModuleDecks(
          id,
          edited,
          `edit-${Date.now()}`
        );
      }
    }
    // Everything is marked, Step 10 excepted: the workflow holds only its stubs, which the
    // lesson store rewrites itself below.
    for (const step of touched) if (step !== 10) workflow.markModified(`step${step}`);
    if (titlesBefore.size)
      for (const s of [4, 9]) if (workflow[`step${s}`]) workflow.markModified(`step${s}`);
    await workflow.save();

    const titles = moduleTitles(workflow);
    const changedPlans = (plans || []).filter(
      (plan, i) => JSON.stringify(plan) !== JSON.stringify(plansBefore[i])
    );
    for (const plan of changedPlans) {
      const before = plansBefore[plans.indexOf(plan)];
      if (titlesBefore.get(plan.moduleId) !== titles.get(plan.moduleId)) {
        plan.moduleTitle = titles.get(plan.moduleId);
      }
      if ((plan.lessons || []).length !== (before.lessons || []).length) {
        plan.totalLessons = plan.plannedLessonCount = plan.lessons.length;
        plan.totalContactHours =
          plan.lessons.reduce((sum: number, l: any) => sum + (l.duration || 0), 0) / 60;
      }
      await saveModulePlan(id, plan);
    }
    if (changedPlans.length) await refreshAggregates(id);

    let queued = 0;
    if (regenerate.size) {
      const user = (req as any).user;
      queued = await regenerateStep10Modules(id, [...regenerate], user?.id || user?.userId).catch(
        (error: Error) => {
          loggingService.error('Failed to queue step 10 regeneration after canvas edit', {
            error: error.message,
            workflowId: id,
          });
          return 0;
        }
      );
      for (let i = queued; i < regenerate.size; i++) {
        rejected.push({
          step: 10,
          action: 'regenerate',
          reason: 'the lesson plans could not be sent for regeneration',
        });
      }
      if (rejected.length >= updates.length) return refuse();
    }

    const applied = updates.length - rejected.length;
    loggingService.info('Canvas edit saved', { workflowId: id, stepNumber, applied, rejected });
    res.json({
      success: true,
      message: outcomeMessage(applied, rejected, kept, queued),
      updatedStep: workflow[`step${stepNumber}`],
      modulesRegenerating: queued,
      appliedCount: applied,
      rejectedCount: rejected.length,
      totalUpdates: updates.length,
      rejected: rejected.length ? rejected : undefined,
    });
  } catch (error: any) {
    loggingService.error('Apply edit failed', { error });
    res.status(500).json({ success: false, error: error.message || 'Failed to apply edit' });
  }
});

export default router;

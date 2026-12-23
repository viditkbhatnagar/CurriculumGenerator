/**
 * 9-Step Workflow API Routes
 * AI-Integrated Curriculum Generator Workflow v2.2
 *
 * Base Path: /api/v3/workflow
 *
 * Steps:
 * 1. Program Foundation (15-20 min)
 * 2. Competency & Knowledge Framework - KSC (10-15 min)
 * 3. Program Learning Outcomes - PLOs (15-20 min)
 * 4. Course Framework & MLOs (25-30 min)
 * 5. Topic-Level Sources - AGI Standards (10 min)
 * 6. Reading Lists (8 min)
 * 7. Auto-Gradable Assessments - MCQ-First (15-20 min)
 * 8. Case Studies (10-15 min)
 * 9. Glossary - Auto-Generated (5 min)
 */

import { withLatestEditionFlags } from '../knowledge/latestEdition';
import { MIN_MODULES } from '../services/moduleFramework';
import { approvalDecision, failedChecks } from '../services/approvalChecks';
import { step1InputProblems } from '../services/step1Rules';
import { step3CoverageReport } from '../services/outcomeCoverage';
import { Router, Request, Response, NextFunction } from 'express';
import config from '../config';
import { FALLBACK_PRICE_MODEL, MODEL_PRICES, priceKeyFor } from '../utils/modelPricing';
import JSZip from 'jszip';
import { validateJWT, loadUser } from '../middleware/auth';
import { workflowService, normaliseBloomLevel } from '../services/workflowService';
import { isFastMovingModule } from '../services/sourceRecency';
import { examPlan, step7SpecifiesExam, withExamAdded } from '../services/step7Authority';
import { parseBlueprintWorkbook, applyProgrammeHours } from '../services/moduleBlueprintService';
import { loggingService } from '../services/loggingService';
import { CurriculumWorkflow, ICurriculumWorkflow } from '../models/CurriculumWorkflow';
import Folder from '../models/Folder';
import { snapshotStep, loadSnapshot } from '../services/stepVersionService';
import { docxBufferToPdf } from '../services/pdfService';
import { wordExportService } from '../services/wordExportService';
import { exportContentOf, exportRenderDataOf } from '../services/exportWorkflowData';
import {
  serveCachedExport,
  getCachedExport,
  hashExportInput,
  stepExportArtifact,
  stepExportContentHash,
  step11DeckIds,
  peekCache,
} from '../services/exportCacheService';
import {
  isNotRequired,
  markNotRequired,
  markRequiredAgain,
  notRequiredProblem,
  withoutNotRequired,
} from '../services/stepNotRequired';
import { analyticsStorageService } from '../services/analyticsStorageService';
import { lessonPlanService } from '../services/lessonPlanService';
import { syllabusService } from '../services/syllabusService';
import { syllabusExportService } from '../services/syllabusExportService';
import { courseSpecificationExportService } from '../services/courseSpecificationExportService';
import { curriculumImportService } from '../services/curriculumImportService';
import { step10ImportService } from '../services/step10ImportService';
import {
  completedModuleIds as step10CompletedModuleIds,
  summariseFromStubs,
  lessonsHeld,
  validationFromStubs,
} from '../services/step10Completion';
import {
  step11ValidationFromDecks,
  step12SummaryFromPacks,
  completePackModuleIds,
  isModulePackComplete,
  missingPackVariants,
} from '../services/deliverableValidation';
import { step8ApprovalBlocker } from '../services/step8Approval';
import { topicTitle } from '../utils/topicShape';
import {
  withLessons,
  saveModulePlan,
  loadModulePlan,
  loadModulePlans,
  findPlanByLessonId,
  refreshAggregates,
  deleteModulePlan,
  restoreStep10Snapshot,
  renameStoredModule,
  loadLessonIndex,
  lessonPlansSignature,
} from '../services/step10Store';
import {
  generateStep10Zip,
  generateFacultyGuideZip,
  facultyGuideForModule,
  FACULTY_GUIDE_FORMAT_VERSION,
} from '../services/stepZipExportService';
import multer from 'multer';
import { llmService } from '../services/llmService';
import {
  addStepJob,
  getStepJobStatus,
  stepQueue,
  removeStepJob,
  isStepJobAbandoned,
} from '../queues/stepQueue';
import { createAuditLog } from '../services/auditService';
import { sanitizeActivityArray } from '../services/activitySanitizer';
import { isStepDone, recordStepApproved } from '../services/stepGating';
import { stepRunStatus } from '../services/stepRunStatus';
import { retryNotice } from '../services/stepRetry';
import { requirePreviousApproval } from '../middleware/approvalGate';
import { requireCreditSystem } from './creditRoutes';
import { complianceOf, standardOf, creditConfirmedAt } from '../services/credit/programme';
import { matchPattern, rebalanceModule, EDITABLE_FIELDS } from '../services/credit/modules';
import { recomputeStep4Totals } from '../services/credit/step4Totals';
import { withKbLinks } from '../services/regulatory/sourceLinks';
import {
  findSpecialisation,
  forSpecialisation,
  specialisationsOf,
  type Specialisation,
} from '../services/specialisations';
import { sanitizeReadingPayload } from '../services/readingValidator';
import { sanitizeSourcePayload } from '../services/sourceValidator';
import crypto from 'crypto';
import { moduleDownloadSlugOf, moduleLabelOf, ModuleLike } from '../utils/moduleIdentity';
import { moduleEntryAt, parseModuleIndex, PER_MODULE_ARRAYS } from '../utils/perModuleExport';
import { isValidObjectId } from 'mongoose';
import { deleteConfirmationProblem } from '../utils/softDelete';
import { hasActiveGeneration } from '../services/generationActivity';
import { step4ApprovalProblems } from '../services/step4Approval';
import {
  authorLevelEdit,
  levelsFor,
  programmeLevelInfo,
  withModuleLevels,
} from '../services/moduleLevels';
import { programmeLevelFromInput } from '../services/programmeLevel';
import {
  essentialKscIdsOf,
  step4Progression,
  step4ValidationReport,
} from '../services/step4Validation';
import { step6ReportOf } from '../services/step6Validation';
import { step7ValidationOf } from '../services/step7Validation';
import { refreshExamCounts, step13Validation } from '../services/step13Validation';
import { applyStep12Edit } from '../utils/step12Edit';
import {
  loadPackRows,
  savePackRow,
  withPacks,
  restoreStep12Snapshot,
} from '../services/step12Store';
import { hydratePackEntries } from '../services/step12Stubs';
import { BLOCKING_KINDS, publicationProblem } from '../services/publication';
import { cleanAssessmentRules, missingAssessmentRules } from '../services/assessmentRules';
import { criteriaRun, startUnitCriteria } from '../services/othm/unitCriteriaRunner';
import { deckRun, startDeckRegeneration } from '../services/pptDeckRegenerator';
import { othmUnits } from '../services/othm/othmModel';
import { OTHM_DOCUMENTS, OthmDocumentKind } from '../services/othm/othmDocx';
import { checkCompetencyEvidence } from '../services/competencyEvidenceRunner';
import {
  competencyItemsOf,
  currentEvidence,
  supportingPassages,
} from '../services/competencyEvidence';
import { openaiService } from '../services/openaiService';
import {
  CAPABILITY_STATEMENT,
  OTHER_SUBJECT,
  scopeProblem,
  SUBJECT_AREAS,
} from '../services/capabilityScope';
import { failedChecksOf, unresolvedIssues } from '../services/unresolvedIssues';
import { DEFAULT_FORMATIVE_TYPES } from '../types/assessmentGenerator';
import {
  condensedCoverage,
  condenseRun,
  startCondensing,
} from '../services/facultyGuide/condenseRunner';

const router = Router();

// A step recorded as not required is not generated, edited or approved until it is brought
// back (services/stepNotRequired). One rule here, ahead of every route of those four steps.
router.post(/^\/([^/]+)\/step(9|11|12|13)(\/.*)?$/, async (req: Request, res: Response, next) => {
  try {
    const id = req.params[0];
    const step = Number(req.params[1]);
    if (!isValidObjectId(id)) return next();
    const found = await CurriculumWorkflow.findById(id).select(`step${step}.notRequired`).lean();
    if (!isNotRequired(found, step)) return next();
    res.status(409).json({
      success: false,
      code: 'STEP_NOT_REQUIRED',
      error: `Step ${step} is recorded as not required for this programme. Bring the step back before working on it.`,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Steps 8 to 13: when the step's own computed checks failed, approval needs a written reason,
 * as Steps 4 to 7 already do. Sends the refusal and returns true, or records the reason given
 * and returns false. The reason, the person and the time are kept on the step.
 */
// `checked` is the copy the checks read, when it differs from the document being saved: Step 12's
// packs are held outside the document (step12Store), and checked without them every pack looked
// empty, so a sound Step 12 was refused (hospital diploma, 22 December 2026).
function heldForReason(
  workflow: any,
  step: number,
  req: Request,
  res: Response,
  checked: any = workflow
): boolean {
  const decision = approvalDecision(failedChecksOf(checked, step), req.body?.overrideReason);
  if (!decision.allowed) {
    res.status(409).json({
      success: false,
      code: 'OVERRIDE_REQUIRED',
      error: `Step ${step} did not pass its checks. Fix them, or approve with a reason.`,
      details: decision.issues,
    });
    return true;
  }
  if (decision.override) {
    workflow[`step${step}`].approvalOverride = {
      ...decision.override,
      by: (req as any).user?.id || (req as any).user?.userId,
      at: new Date(),
    };
    workflow.markModified(`step${step}`);
    loggingService.warn(`Step ${step} approved over failed checks`, {
      workflowId: req.params.id,
      issues: decision.override.issues.length,
    });
  }
  return false;
}

// A step's first generation waits for the previous step's approval (middleware/approvalGate).
// Registered ahead of the step routes so it runs first and passes on with next().
for (let step = 2; step <= 13; step += 1) {
  router.post(`/:id/step${step}`, validateJWT, loadUser, requirePreviousApproval(step));
}
router.put('/:id/step14', validateJWT, loadUser, requirePreviousApproval(14));
// Step 4 also waits for a confirmed credit system (routes/creditRoutes).
router.post('/:id/step4', validateJWT, loadUser, requireCreditSystem);

/**
 * Ensure every Step 3 PLO carries a sequential "PLO{n}" code. SME-added PLOs
 * were stored with only a system id (plo-user-…), so PLO7+ surfaced as that
 * raw id in the UI/exports. Assigns codes to code-less outcomes in array
 * order without disturbing existing valid codes (so MLO linkedPLOs that
 * reference PLO1–PLO6 stay intact). Returns true if anything changed.
 */
function normalizeStep3PloCodes(step3: any): boolean {
  if (!step3 || !Array.isArray(step3.outcomes)) return false;
  const isValid = (c: any) => /^PLO\d+$/i.test(c || '');
  let maxNum = step3.outcomes.reduce((mx: number, o: any) => {
    const m = /^PLO(\d+)$/i.exec(o?.code || '');
    return Math.max(mx, m ? Number(m[1]) : 0);
  }, 0);
  let changed = false;
  for (const o of step3.outcomes) {
    if (!isValid(o?.code)) {
      maxNum += 1;
      o.code = `PLO${maxNum}`;
      o.outcomeNumber = maxNum;
      changed = true;
    }
  }
  return changed;
}

/**
 * Recompute step10.summary from the lesson plans actually present.
 *
 * The summary is written once at generation and goes stale after modules are regenerated,
 * which made the screen show a different lesson count from the exported document.
 *
 * The figures come from the per-module stats carried on each stub, because the lesson bodies
 * are no longer in the document. Adding them up from `lessons` here would report zero case
 * studies and zero formative checks for every programme and then write that over the real
 * summary. Returns true if any figure changed.
 */
function recomputeStep10Summary(step10: any): boolean {
  if (!step10 || !Array.isArray(step10.moduleLessonPlans)) return false;

  const next = summariseFromStubs(step10.moduleLessonPlans);
  const totalContactHours = Math.round(next.totalContactHours * 100) / 100;
  const averageLessonDuration = Math.round(next.averageLessonDuration);

  const prev = step10.summary || {};
  if (
    prev.totalLessons === next.totalLessons &&
    prev.totalContactHours === totalContactHours &&
    prev.caseStudiesIncluded === next.caseStudiesIncluded &&
    prev.formativeChecksIncluded === next.formativeChecksIncluded
  ) {
    return false;
  }
  step10.summary = {
    ...prev,
    totalLessons: next.totalLessons,
    totalContactHours,
    caseStudiesIncluded: next.caseStudiesIncluded,
    formativeChecksIncluded: next.formativeChecksIncluded,
    averageLessonDuration,
  };
  return true;
}

/**
 * Ensure every Step 7 formative/summative assessment carries a unique, stable
 * `id`. Assessment ids are LLM-generated at creation (e.g. "form-<moduleId>-001")
 * so they are sometimes missing or duplicated. The edit endpoints look an
 * assessment up by `a.id === assessmentId`, and the frontend edit form PUTs to
 * `/step7/formative/<assessment.id>` — a missing/duplicate id makes that lookup
 * 404 ("Formative assessment not found"), which is why re-editing the package
 * fails. Backfilling here (persisted on view) makes existing packages editable.
 * Returns true if anything changed.
 */
function normalizeStep7AssessmentIds(step7: any): boolean {
  if (!step7) return false;
  let changed = false;
  const ensureIds = (arr: any, prefix: string) => {
    if (!Array.isArray(arr)) return;
    const seen = new Set<string>();
    arr.forEach((a: any, i: number) => {
      if (!a || typeof a !== 'object') return;
      if (!a.id || typeof a.id !== 'string' || seen.has(a.id)) {
        a.id = `${prefix}-${i + 1}-${crypto.randomBytes(4).toString('hex')}`;
        changed = true;
      }
      seen.add(a.id);
    });
  };
  ensureIds(step7.formativeAssessments, 'form');
  ensureIds(step7.summativeAssessments, 'summ');
  return changed;
}

/**
 * Ensure every Step 4 module has a UNIQUE id. A bad import/edit can leave two
 * modules sharing an id (seen in the wild: MOD102 and MOD103 both "mod2"),
 * which collapses them everywhere keyed by module id — Step 10 generates a plan
 * for only one of them, and the per-module download/view for the duplicate
 * resolves to the WRONG module's lesson plans (e.g. downloading MOD103 returns
 * MOD102's content). Keeps the first occurrence's id and reassigns a fresh,
 * unique id to any later duplicate (or missing) id, derived from the module
 * code so it stays human-traceable. Returns true if anything changed.
 */
function dedupeStep4ModuleIds(step4: any): boolean {
  if (!step4 || !Array.isArray(step4.modules)) return false;
  const seen = new Set<string>();
  let changed = false;
  for (const m of step4.modules) {
    if (!m || typeof m !== 'object') continue;
    const id = m.id ? String(m.id) : '';
    if (!id || seen.has(id)) {
      const base = String(m.code || m.moduleCode || 'mod')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '');
      let next = `${base}-${crypto.randomBytes(3).toString('hex')}`;
      while (seen.has(next)) next = `${base}-${crypto.randomBytes(3).toString('hex')}`;
      m.id = next;
      seen.add(next);
      changed = true;
    } else {
      seen.add(id);
    }
  }
  return changed;
}

/**
 * A fully-shaped blank lesson. Every nested array/object the export, screen and
 * PPT step read is initialised, so a lesson created by import/Add-Lesson never
 * trips an undefined access (e.g. PPT gen reads instructorNotes.discussionPrompts
 * and independentStudy.coreReadings without guards).
 */
function makeBlankLesson(lessonNumber: number, lessonTitle: string, duration: number): any {
  return {
    lessonId: `lesson-user-${crypto.randomBytes(6).toString('hex')}`,
    lessonNumber,
    lessonTitle,
    duration,
    linkedMLOs: [],
    linkedPLOs: [],
    linkedKSCs: [],
    bloomLevel: 'apply',
    objectives: [],
    activities: [],
    materials: { pptDeckRef: '', caseFiles: [], readingReferences: [] },
    instructorNotes: {
      pedagogicalGuidance: '',
      pacingSuggestions: '',
      adaptationOptions: [],
      commonMisconceptions: [],
      discussionPrompts: [],
    },
    independentStudy: { coreReadings: [], supplementaryReadings: [], estimatedEffort: 0 },
    formativeChecks: [],
    userAdded: true,
  };
}

/**
 * Apply the editable fields parsed from an uploaded Step 10 lesson onto the
 * live lesson. Updates only fields actually present in the file; the activity
 * sequence is rebuilt from the file but preserves each activity's non-rendered
 * sub-fields (teaching method, resources, instructor/student actions) by
 * matching on title then sequence order, so editing/reordering the visible
 * columns doesn't wipe or mis-attach them.
 */
function applyParsedLessonFields(live: any, pl: any, modCode?: string): void {
  if (pl.lessonTitle) live.lessonTitle = pl.lessonTitle;
  if (pl.duration !== null && pl.duration > 0) live.duration = pl.duration;
  if (Array.isArray(pl.objectives) && pl.objectives.length > 0) live.objectives = pl.objectives;
  if (pl.bloomLevel) live.bloomLevel = pl.bloomLevel;
  if (pl.linkedMLOs?.length) live.linkedMLOs = pl.linkedMLOs;
  if (pl.linkedPLOs?.length) live.linkedPLOs = pl.linkedPLOs;
  if (pl.linkedKSCs?.length) live.linkedKSCs = pl.linkedKSCs;
  if (pl.topicCoverage) live.topicCoverage = { ...(live.topicCoverage || {}), ...pl.topicCoverage };
  if (pl.independentActivity) {
    live.independentActivity = { ...(live.independentActivity || {}), ...pl.independentActivity };
  }
  if (pl.instructorNotes) {
    live.instructorNotes = live.instructorNotes || {};
    if (pl.instructorNotes.pedagogicalGuidance) {
      live.instructorNotes.pedagogicalGuidance = pl.instructorNotes.pedagogicalGuidance;
    }
    if (pl.instructorNotes.pacingSuggestions) {
      live.instructorNotes.pacingSuggestions = pl.instructorNotes.pacingSuggestions;
    }
    if (pl.instructorNotes.adaptationOptions?.length) {
      live.instructorNotes.adaptationOptions = pl.instructorNotes.adaptationOptions;
    }
  }
  // Required Materials. The export renders three line shapes — "PPT Deck: …",
  // "Case Files: a, b" and "Reading: <citation> (N min)" — so parse each back to
  // the right field. readingReferences are rebuilt from the file (the SME's
  // edited list); pptDeckRef/caseFiles are only replaced when their line is
  // present, otherwise the existing values are preserved.
  if (Array.isArray(pl.materials) && pl.materials.length > 0) {
    const existing = live.materials && typeof live.materials === 'object' ? live.materials : {};
    const readingReferences: any[] = [];
    let pptDeckRef: string = existing.pptDeckRef || '';
    const newCaseFiles: string[] = [];
    let sawCaseLine = false;
    for (const raw of pl.materials) {
      const line = String(raw).trim();
      if (!line) continue;
      if (/^PPT Deck:/i.test(line)) {
        pptDeckRef = line.replace(/^PPT Deck:\s*/i, '').trim();
      } else if (/^Case Files?:/i.test(line)) {
        sawCaseLine = true;
        line
          .replace(/^Case Files?:\s*/i, '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .forEach((c) => newCaseFiles.push(c));
      } else {
        const minMatch = line.match(/\((\d+)\s*min\)\s*$/i);
        const citation = line
          .replace(/^Reading:\s*/i, '')
          .replace(/\s*\(\d+\s*min\)\s*$/i, '')
          .trim();
        if (citation) {
          readingReferences.push({
            sourceId: '',
            citation,
            estimatedMinutes: minMatch ? Number(minMatch[1]) : 0,
          });
        }
      }
    }
    live.materials = {
      ...existing,
      readingReferences,
      pptDeckRef,
      caseFiles: sawCaseLine
        ? Array.from(new Set(newCaseFiles))
        : Array.isArray(existing.caseFiles)
          ? existing.caseFiles
          : [],
    };
  }
  if (Array.isArray(pl.activities) && pl.activities.length > 0) {
    const existing: any[] = Array.isArray(live.activities) ? live.activities : [];
    const norm = (s: string) => (s || '').trim().toLowerCase();
    const consumed = new Set<any>();
    // Match each parsed activity to a live one by title first (survives reorder),
    // then by sequence order, so its non-rendered sub-fields follow the edited row.
    const matchExisting = (pa: any): any => {
      const t = norm(pa.title);
      const byTitle = t ? existing.find((a) => !consumed.has(a) && norm(a.title) === t) : null;
      if (byTitle) return byTitle;
      const bySeq = existing.find((a) => !consumed.has(a) && a.sequenceOrder === pa.sequenceOrder);
      return bySeq || null;
    };
    live.activities = pl.activities.map((pa: any, i: number) => {
      const matched = matchExisting(pa);
      if (matched) consumed.add(matched);
      const ex = matched || {};
      return {
        ...ex,
        activityId: ex.activityId || `${modCode || 'M'}-L${live.lessonNumber}-A${i + 1}`,
        sequenceOrder: pa.sequenceOrder || i + 1,
        title: pa.title,
        type: pa.type || ex.type || 'mini_lecture',
        duration: pa.duration || ex.duration || 0,
        description: pa.description || ex.description || '',
        involvesAI: pa.type === 'ai_activity' || ex.involvesAI === true,
        teachingMethod: ex.teachingMethod || '',
        resources: ex.resources || [],
        instructorActions: ex.instructorActions || [],
        studentActions: ex.studentActions || [],
      };
    });
  }
}

// Programme-structure spreadsheet a faculty member uploads before Step 4.
const blueprintUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (/\.(xlsx|xlsm)$/i.test(file.originalname) || /spreadsheetml|excel/i.test(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Upload the programme structure as an Excel file (.xlsx).'));
    }
  },
});

// Single-file in-memory upload reserved for the curriculum re-import flow.
// 10 MB ceiling matches the typical "full curriculum" Word export size.
const curriculumDocxUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (
      file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      /\.docx$/i.test(file.originalname)
    ) {
      cb(null, true);
    } else {
      cb(new Error('Only .docx files exported by the curriculum generator are accepted.'));
    }
  },
});

// ============================================================================
// TIMEOUT MIDDLEWARE FOR LONG-RUNNING AI GENERATION
// ============================================================================

/**
 * Middleware to extend request timeout for AI-heavy operations
 * Steps 5, 6, 7, 8, 9 can take several minutes with parallel processing
 */
const extendTimeout = (timeoutMs: number = 600000) => {
  return (req: Request, res: Response, next: NextFunction) => {
    // Set Node.js socket timeout
    req.setTimeout(timeoutMs);
    res.setTimeout(timeoutMs);

    // Set keep-alive
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('Keep-Alive', `timeout=${Math.floor(timeoutMs / 1000)}`);

    loggingService.info('Extended timeout for long-running operation', {
      timeoutMs,
      path: req.path,
    });

    next();
  };
};

// ============================================================================
// HELPER: PROPAGATE CHANGES ACROSS ALL STEPS
// ============================================================================

/**
 * Propagate module title changes to all steps that store module info
 * This ensures data consistency across the entire workflow
 */
async function propagateModuleTitleChange(
  workflow: any,
  moduleId: string,
  oldTitle: string,
  newTitle: string
) {
  const stepsToUpdate: string[] = [];

  // Step 5: moduleSummaries
  if (workflow.step5?.moduleSummaries) {
    workflow.step5.moduleSummaries.forEach((summary: any) => {
      if (summary.moduleId === moduleId || summary.moduleTitle === oldTitle) {
        summary.moduleTitle = newTitle;
        stepsToUpdate.push('step5');
      }
    });
  }

  // Step 5: sources (moduleId reference - title in sourcesByModule key)
  if (workflow.step5?.sourcesByModule) {
    // sourcesByModule is keyed by moduleId, not title, so no change needed
    // But if there's a moduleTitle field in sources, update it
  }

  // Step 6: moduleReadingLists or readings with module references
  if (workflow.step6?.moduleReadingLists) {
    workflow.step6.moduleReadingLists.forEach((list: any) => {
      if (list.moduleId === moduleId || list.moduleTitle === oldTitle) {
        list.moduleTitle = newTitle;
        stepsToUpdate.push('step6');
      }
    });
  }
  if (workflow.step6?.moduleSummaries) {
    workflow.step6.moduleSummaries.forEach((summary: any) => {
      if (summary.moduleId === moduleId || summary.moduleTitle === oldTitle) {
        summary.moduleTitle = newTitle;
      }
    });
  }

  // Step 7: quizzes with module references
  if (workflow.step7?.quizzes) {
    workflow.step7.quizzes.forEach((quiz: any) => {
      if (quiz.moduleId === moduleId || quiz.moduleTitle === oldTitle) {
        quiz.moduleTitle = newTitle;
        stepsToUpdate.push('step7');
      }
    });
  }

  // Step 8: caseStudies with module references
  if (workflow.step8?.caseStudies) {
    workflow.step8.caseStudies.forEach((cs: any) => {
      if (cs.moduleId === moduleId || cs.moduleTitle === oldTitle) {
        cs.moduleTitle = newTitle;
        stepsToUpdate.push('step8');
      }
    });
  }

  // Step 10: lesson plans (already-generated module entries hold a stale moduleTitle)
  if (workflow.step10?.moduleLessonPlans) {
    workflow.step10.moduleLessonPlans.forEach((mp: any) => {
      if (mp.moduleId === moduleId || mp.moduleTitle === oldTitle) {
        mp.moduleTitle = newTitle;
        stepsToUpdate.push('step10');
      }
    });
    // The stored row carries its own copy of the title and is what the export reads, so a
    // rename that only touched the stub would show the new title on screen and the old one
    // in the document.
    await renameStoredModule(String(workflow._id), moduleId, oldTitle, newTitle);
  }

  // Mark all affected steps as modified
  const uniqueSteps = [...new Set(stepsToUpdate)];
  uniqueSteps.forEach((step) => workflow.markModified(step));

  if (uniqueSteps.length > 0) {
    loggingService.info('Module title propagated across steps', {
      moduleId,
      oldTitle,
      newTitle,
      affectedSteps: uniqueSteps,
    });
  }
}

/** The curriculum workflow has 14 steps end to end. */
const WORKFLOW_TOTAL_STEPS = 14;

/** Fallback when nothing on file says how many hours a credit is worth. */
const DEFAULT_HOURS_PER_CREDIT = 25;

interface BlueprintModuleInput {
  credits: number | null;
  contactHours: number | null;
  independentHours: number | null;
  totalHours: number | null;
  isElective: boolean;
  group: string;
  [key: string]: unknown;
}

/**
 * Bring Step 1's credit framework into line with an uploaded structure, and
 * give every module its share of the hours.
 *
 * An approved structure is the authority on how big the programme is. When it
 * disagrees with Step 1 — a 180-credit degree recorded as 136 — leaving the two
 * apart gives every module the wrong hours and fails the hours-integrity check,
 * and asking the author to go and retype the totals is work the numbers already
 * determine.
 *
 * Hours per credit is taken from `override` if the author set one, otherwise
 * from hours the spreadsheet itself carried, otherwise from the ratio Step 1
 * already implies (3400h over 136 credits is 25), otherwise a standard 25.
 * Only the credit count and hours change; the credit system is left alone.
 *
 * A student takes every core module and one elective track, so the programme
 * total counts the largest single track rather than all of them.
 *
 * Returns null when there is nothing to reconcile.
 */
function reconcileProgrammeHours(
  workflow: ICurriculumWorkflow,
  modules: BlueprintModuleInput[],
  override?: number
): {
  modules: BlueprintModuleInput[];
  creditFramework: Record<string, unknown>;
  before: { credits: number; totalHours: number };
  after: { credits: number; totalHours: number; hoursPerCredit: number };
} | null {
  const framework = ((workflow.step1 as any)?.creditFramework || {}) as Record<string, number>;

  const creditsOf = (list: BlueprintModuleInput[]) =>
    list.reduce((sum, m) => sum + (m.credits || 0), 0);
  const core = modules.filter((m) => !m.isElective);
  const electives = modules.filter((m) => m.isElective);
  const byTrack = new Map<string, BlueprintModuleInput[]>();
  for (const m of electives) byTrack.set(m.group, [...(byTrack.get(m.group) || []), m]);
  const largestTrack = [...byTrack.values()].reduce(
    (max, list) => Math.max(max, creditsOf(list)),
    0
  );
  const studentCredits = creditsOf(core) + largestTrack;
  if (!studentCredits) return null;

  const sheetHours = modules.reduce((sum, m) => sum + (m.totalHours || 0), 0);
  const sheetCredits = creditsOf(modules);
  const hoursPerCredit =
    override && override > 0
      ? override
      : sheetHours && sheetCredits
        ? sheetHours / sheetCredits
        : framework.totalHours && framework.credits
          ? framework.totalHours / framework.credits
          : DEFAULT_HOURS_PER_CREDIT;

  const totalHours = Math.round(studentCredits * hoursPerCredit);
  const contactPercent = framework.contactHoursPercent ?? 30;
  const contactHours = Math.round(totalHours * (contactPercent / 100));

  const before = { credits: framework.credits || 0, totalHours: framework.totalHours || 0 };
  const nothingChanged =
    before.credits === studentCredits && before.totalHours === totalHours && !override;
  if (nothingChanged) return null;

  const withHours = modules.map((m) => {
    if (!m.credits) return m;
    const moduleTotal = Math.round(m.credits * hoursPerCredit);
    const moduleContact = Math.round(moduleTotal * (contactPercent / 100));
    return {
      ...m,
      totalHours: moduleTotal,
      contactHours: moduleContact,
      independentHours: moduleTotal - moduleContact,
    };
  });

  return {
    modules: withHours,
    creditFramework: {
      ...framework,
      credits: studentCredits,
      totalHours,
      contactHours,
      independentHours: totalHours - contactHours,
      contactHoursPercent: contactPercent,
    },
    before,
    after: { credits: studentCredits, totalHours, hoursPerCredit },
  };
}

/**
 * Keep step2.attitudeItems — the legacy mirror of competencyItems — identical to
 * the array it mirrors. The two share ids, so once they diverge the KSC lookup
 * can serve pre-edit wording back under an edited item's id.
 */
function syncStep2CompetencyMirror(step2: any): void {
  if (!step2 || !Array.isArray(step2.competencyItems) || step2.competencyItems.length === 0) return;
  step2.attitudeItems = step2.competencyItems;
}

/**
 * Recompute step3's Bloom distribution and coverage figures from the outcomes
 * actually on file. The generated report is a snapshot; adding, editing or
 * deleting a PLO leaves it describing a set that no longer exists. Counted by
 * the same function generation uses (services/outcomeCoverage), so the figures
 * mean the same thing before and after an edit.
 *
 * Mutates the given step3 in place. Caller marks step3 modified and saves.
 */
function refreshStep3Coverage(step3: any, step2: any, step1: any): void {
  const outcomes: any[] = Array.isArray(step3?.outcomes) ? step3.outcomes : [];
  const report = step3CoverageReport(
    outcomes,
    step2,
    step1,
    step3?.coverageReport?.deferredToModules
  );
  step3.bloomDistribution = report.bloomDistribution;
  step3.coverageReport = report;
}

/**
 * The modules whose lesson plans are actually finished.
 *
 * Every one of these call sites used to build `new Set(plans.map(p => p.moduleId))` — which
 * counts a module as generated the moment it has an entry, and it gets its entry after its
 * first lesson. See step10Completion for what that cost.
 */
function step10CompletedIds(workflow: any): Set<string> {
  return step10CompletedModuleIds(workflow?.step4?.modules || [], workflow?.step10);
}

/**
 * Remove existing lesson plan entries for the given moduleIds and queue a Step 10 job
 * so the worker (or sync fallback) regenerates them with the latest module data.
 *
 * Returns the number of modules that were actually queued.
 */
async function regenerateStep10Modules(
  workflowId: string,
  moduleIds: string[],
  userId?: string
): Promise<number> {
  const uniqueIds = [...new Set(moduleIds)].filter(Boolean);
  if (uniqueIds.length === 0) return 0;

  const wf = await CurriculumWorkflow.findById(workflowId);
  if (!wf || !wf.step10?.moduleLessonPlans) return 0;

  // Remember how many lessons each module was curated to hold before dropping
  // it. Without this the regeneration has nothing to size itself against and
  // falls back to deriving a count from contact hours, which asks for more
  // lessons than the module has material for and pads the difference with
  // filler. See lessonPlanService.calculateLessonBlocks.
  const plannedLessonCounts: Record<string, number> = {
    ...(wf.step10.plannedLessonCounts || {}),
  };
  //
  // Taken from the stub's recorded target rather than from the lessons it holds. A module
  // truncated by a failed write holds fewer lessons than it was meant to, and reading the
  // count off it would lock the regeneration to the truncated size.
  for (const mp of wf.step10.moduleLessonPlans as any[]) {
    if (!uniqueIds.includes(mp.moduleId)) continue;
    const target = mp.plannedLessonCount || mp.totalLessons || (mp.lessons || []).length;
    if (target) plannedLessonCounts[mp.moduleId] = target;
  }

  const before = wf.step10.moduleLessonPlans.length;
  wf.step10.moduleLessonPlans = wf.step10.moduleLessonPlans.filter(
    (mp: any) => !uniqueIds.includes(mp.moduleId)
  );
  const removed = before - wf.step10.moduleLessonPlans.length;
  if (removed === 0) return 0;

  wf.step10.plannedLessonCounts = plannedLessonCounts;

  // Stamp the request so a run already in flight for this module knows it has been superseded
  // and stops, instead of finishing against the context it captured before the change and
  // overwriting the fresh run. See processStep10NextModule.
  const requested: Record<string, string> = {
    ...((wf.step10 as any).regenerationRequestedAt || {}),
  };
  for (const moduleId of uniqueIds) requested[moduleId] = new Date().toISOString();
  (wf.step10 as any).regenerationRequestedAt = requested;

  wf.markModified('step10');
  await wf.save();

  // Drop the stored lessons too. Leaving them behind would let the module resume from the
  // very content the regeneration is meant to replace.
  for (const moduleId of uniqueIds) {
    await deleteModulePlan(workflowId, moduleId);
  }
  await refreshAggregates(workflowId);

  loggingService.info('Cleared lesson plans for regeneration', {
    workflowId,
    moduleIds: uniqueIds,
    removedCount: removed,
  });

  // Queue regeneration. The worker auto-chains across all remaining ungenerated modules.
  const { queueAllRemainingModules, step10Queue } = await import('../queues/step10Queue');
  if (step10Queue) {
    await queueAllRemainingModules(workflowId, userId);
  } else {
    // Redis not available — kick off in-process regeneration without blocking the response
    workflowService.processStep10NextModule(workflowId).catch((err) => {
      loggingService.error('Sync Step 10 regeneration failed in background', {
        workflowId,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }

  return removed;
}

// ============================================================================
// WORKFLOW MANAGEMENT
// ============================================================================

/**
 * POST /api/v3/workflow
 * Create a new curriculum workflow
 */
router.post('/', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { projectName } = req.body;
    const userId = (req as any).user?.id || (req as any).user?.userId;

    if (!projectName) {
      return res.status(400).json({
        success: false,
        error: 'projectName is required',
      });
    }

    const workflow = await workflowService.createWorkflow(projectName, userId);

    res.status(201).json({
      success: true,
      data: workflow,
      message: 'Workflow created successfully. Ready for Step 1: Program Foundation.',
    });
  } catch (error) {
    loggingService.error('Error creating workflow', { error });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to create workflow',
    });
  }
});

/**
 * GET /api/v3/workflow
 * Get all workflows for authenticated user
 */
router.get('/', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const role = (req as any).user?.role;
    const { status, step } = req.query;

    // Faculty (and any non-admin role) only see their own programs.
    // Administrators see everything — useful for support and overview.
    const query: any = role === 'administrator' ? {} : { createdBy: userId };
    if (status) query.status = status;
    if (step) query.currentStep = parseInt(step as string);

    const workflows = await CurriculumWorkflow.find(query)
      .select('projectName currentStep status createdAt updatedAt stepProgress createdBy folderId')
      .sort({ updatedAt: -1 });

    res.json({
      success: true,
      data: workflows,
      count: workflows.length,
    });
  } catch (error) {
    loggingService.error('Error fetching workflows', { error });
    res.status(500).json({
      success: false,
      error: 'Failed to fetch workflows',
    });
  }
});

/**
 * PATCH /api/v3/workflow/:id/folder
 * Move a workflow into a folder (or out of one, with folderId = null).
 */
router.patch('/:id/folder', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { folderId } = req.body;
    const workflow = await CurriculumWorkflow.findById(id).select('_id');
    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    if (folderId) {
      const folder = await Folder.findById(folderId);
      if (!folder) {
        return res.status(400).json({ success: false, error: 'Folder not found' });
      }
    }
    await CurriculumWorkflow.updateOne({ _id: id }, { $set: { folderId: folderId || null } });
    res.json({ success: true, data: { id, folderId: folderId || null } });
  } catch (error) {
    loggingService.error('Error moving workflow to folder', { error });
    res.status(500).json({ success: false, error: 'Failed to move workflow to folder' });
  }
});

/**
 * GET /api/v3/workflow/:id/step/:stepNumber/versions
 * List the saved version snapshots for a step (newest first).
 */
router.get(
  '/:id/step/:stepNumber/versions',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const stepNumber = parseInt(req.params.stepNumber, 10);
      const workflow: any = await CurriculumWorkflow.findById(req.params.id).select('stepVersions');
      if (!workflow) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }
      const versions = ((workflow.stepVersions as any[]) || [])
        .filter((v) => v.step === stepNumber)
        .sort((a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime())
        .map((v) => ({ fileId: v.fileId, savedAt: v.savedAt, sizeBytes: v.sizeBytes }));
      res.json({ success: true, data: versions });
    } catch (error) {
      loggingService.error('Error listing step versions', { error });
      res.status(500).json({ success: false, error: 'Failed to list versions' });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step/:stepNumber/restore
 * Restore a step to an earlier snapshot. Body: { fileId }. The current
 * version is snapshotted first, so a restore is itself undoable.
 */
router.post(
  '/:id/step/:stepNumber/restore',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const stepNumber = parseInt(req.params.stepNumber, 10);
      const { fileId } = req.body;
      if (isNaN(stepNumber) || stepNumber < 1 || stepNumber > 14) {
        return res.status(400).json({ success: false, error: 'Invalid step number (1-14)' });
      }
      if (!fileId || typeof fileId !== 'string') {
        return res.status(400).json({ success: false, error: 'fileId is required' });
      }

      const workflow: any = await CurriculumWorkflow.findById(id).select('stepVersions');
      if (!workflow) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }

      // The snapshot must belong to this workflow + step.
      const pointer = ((workflow.stepVersions as any[]) || []).find(
        (v) => v.fileId === fileId && v.step === stepNumber
      );
      if (!pointer) {
        return res.status(404).json({ success: false, error: 'Version snapshot not found' });
      }

      let snapshot = (await loadSnapshot(fileId)) as any;

      // Snapshot the current version first — restoring is itself undoable.
      await snapshotStep(id, stepNumber);

      // Step 10's lesson bodies belong in their own collection; writing the snapshot whole
      // would put 26MB of lessons back into a 16MB document.
      if (stepNumber === 10) {
        snapshot = await restoreStep10Snapshot(id, snapshot);
      }
      // Step 12's packs likewise live in their own collection; the document gets stubs.
      if (stepNumber === 12) {
        snapshot = await restoreStep12Snapshot(id, snapshot);
      }

      await CurriculumWorkflow.updateOne(
        { _id: id },
        { $set: { [`step${stepNumber}`]: snapshot } }
      );

      loggingService.info('Step version restored', { workflowId: id, step: stepNumber, fileId });
      res.json({ success: true, message: `Step ${stepNumber} restored to an earlier version` });
    } catch (error) {
      loggingService.error('Error restoring step version', { error });
      res.status(500).json({ success: false, error: 'Failed to restore version' });
    }
  }
);

/**
 * GET /api/v3/workflow/:id
 * Get workflow by ID. Faculty can only fetch programs they own; admins
 * can fetch any. The mock-admin fallback (when Auth0 is unconfigured)
 * is treated as administrator, preserving existing dev behaviour.
 */
/**
 * POST /api/v3/workflow/draft-description  { programTitle, academicLevel?, subjectArea?, industrySector? }
 * An AI draft of a programme description for Step 1, for the author to edit. AGU (Logan Pacey,
 * 3 October 2026): "The generator should be able to create description through step 1": six
 * catalogue courses have none. A draft only: nothing is saved.
 */
router.post('/draft-description', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const title = typeof req.body?.programTitle === 'string' ? req.body.programTitle.trim() : '';
    if (title.length < 5) {
      return res.status(400).json({ success: false, error: 'Give the programme title first' });
    }
    const clip = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 200) : '');
    const subject = SUBJECT_AREAS.find((a) => a.id === req.body?.subjectArea)?.label || '';
    const prompt = [
      `Programme title: ${title.slice(0, 200)}`,
      clip(req.body?.academicLevel) && `Level: ${clip(req.body.academicLevel)}`,
      subject && `Subject area: ${subject}`,
      clip(req.body?.industrySector) && `Learners' sector: ${clip(req.body.industrySector)}`,
    ]
      .filter(Boolean)
      .join('\n');
    const description = await openaiService.generateContent(
      prompt,
      'Write a programme description of 120 to 180 words for a curriculum document: what the programme covers, who it is for, and what learners will be able to do. Plain British English, no headings, no bullet points. Do not invent accreditation, entry requirements, institutions, statistics or career guarantees.',
      // The site's main model. The budget covers its thinking as well as the 180 words.
      { reasoningEffort: 'low', maxTokens: 4000, timeout: 60000 }
    );
    res.json({ success: true, data: { description: description.trim() } });
  } catch (error) {
    loggingService.error('Error drafting a programme description', { error });
    res
      .status(500)
      .json({ success: false, error: 'Could not draft a description. Please try again.' });
  }
});

/**
 * GET /api/v3/workflow/capability
 * What the generator supports, shown before Step 1 (services/capabilityScope).
 */
router.get('/capability', (_req: Request, res: Response) => {
  res.json({
    success: true,
    data: { ...CAPABILITY_STATEMENT, subjectAreas: SUBJECT_AREAS, other: OTHER_SUBJECT },
  });
});

/**
 * GET /api/v3/workflow/deleted
 * Deleted programmes, for an administrator to restore (POST /:id/restore).
 */
router.get('/deleted', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    if ((req as any).user?.role !== 'administrator') {
      return res.status(403).json({ success: false, error: 'Administrators only' });
    }
    const deleted = await CurriculumWorkflow.find({ deletedAt: { $ne: null } })
      .select('projectName deletedAt deletedBy createdBy')
      .sort({ deletedAt: -1 })
      .lean();
    res.json({ success: true, data: deleted });
  } catch (error) {
    loggingService.error('Error listing deleted workflows', { error });
    res.status(500).json({ success: false, error: 'Failed to list deleted programmes' });
  }
});

router.get('/:id', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const role = (req as any).user?.role;
    const workflow = await workflowService.getWorkflow(req.params.id);

    if (!workflow) {
      return res.status(404).json({
        success: false,
        error: 'Workflow not found',
      });
    }

    // Ownership check — admins bypass; everyone else can only see their own.
    if (role !== 'administrator' && String((workflow as any).createdBy) !== String(userId)) {
      return res.status(403).json({
        success: false,
        error: 'You do not have access to this workflow',
      });
    }

    // Step 4's checks computed on view (services/step4Validation). Reports stored before
    // 2026-10-01 carry constant passes; this is for the response only and writes nothing.
    const step4Data = (workflow as any).step4;
    if (Array.isArray(step4Data?.modules) && step4Data.modules.length) {
      step4Data.validationReport = step4ValidationReport({
        modules: step4Data.modules,
        ploIds: ((workflow as any).step3?.outcomes || []).map((o: any) => o.code || o.id),
        declaredHours: (workflow as any).step1?.creditFramework?.totalHours || 0,
        declaredContactHours: (workflow as any).step1?.creditFramework?.contactHours,
        essentialKscIds: essentialKscIdsOf((workflow as any).step2),
        step1: (workflow as any).step1,
      });
      // Each module's level and the sentences for any failed progression check, response only.
      step4Data.moduleLevels = levelsFor(workflow);
      // Ids of the modules on a fast-moving subject, for the "recent textbook required" badge.
      // A list beside the modules, so the stored module fields are left as they are.
      step4Data.fastMovingModuleIds = step4Data.modules
        .filter((m: any) => isFastMovingModule(m))
        .map((m: any) => m.id);
      // The programme level and, when it was defaulted, the note a reviewer must confirm.
      step4Data.programmeLevel = programmeLevelInfo((workflow as any).step1);
      step4Data.progressionProblems = step4Progression(
        step4Data.modules,
        (workflow as any).step1
      ).problems;
    }

    // Steps 6, 7 and 13 likewise (services/step6Validation, step7Validation, step13Validation):
    // their stored reports passed empty lists, read fields that do not exist, or (Step 13) were
    // named differently from what the screen reads. Response only; writes nothing.
    try {
      // Step 5's report too: its source floor became two per weekly topic on 2 October 2026.
      const step5 = (workflow as any).step5;
      if (Array.isArray(step5?.sources)) {
        // Which library textbooks are the newest edition held (a read of the library only).
        step5.sources = await withLatestEditionFlags(step5.sources);
        const fresh = workflowService.buildStep5Summary(
          step5.sources,
          (workflow as any).step4?.modules || [],
          {
            sourceShortfalls: step5.sourceShortfalls,
            subjectFields: step5.subjectFields,
            retractionsRemoved: step5.retractionsRemoved,
          }
        );
        step5.sources = fresh.sources;
        step5.validationReport = fresh.validationReport;
        step5.complianceIssues = fresh.complianceIssues;
        step5.agiCompliant = fresh.agiCompliant;
        step5.adminOverrideRequired = fresh.adminOverrideRequired;
      }
      const step6View = step6ReportOf(workflow as any, new Date().getFullYear());
      if (step6View) Object.assign((workflow as any).step6, step6View);
      const step7View = step7ValidationOf(workflow as any);
      if (step7View) (workflow as any).step7.validation = step7View;
      const step13 = (workflow as any).step13;
      if (step13?.sectionA) {
        // Counts come from the exam's own items, so an exam stored with a mixed-unit summary
        // reads correctly without regeneration.
        const refreshed = refreshExamCounts(step13);
        step13.summary = refreshed.summary;
        step13.overview = refreshed.overview;
        step13.validation = step13Validation(step13, (workflow as any).step3?.outcomes || []);
      }
      // Step 2: which stored passages count as evidence under the current floor.
      for (const item of competencyItemsOf((workflow as any).step2)) {
        if (!item.evidence) continue;
        // Evidence found for earlier wording reads as not checked (currentEvidence).
        if (!currentEvidence(item)) (item as any).evidence = undefined;
        else (item.evidence as any).supporting = supportingPassages(item);
      }
    } catch (error) {
      loggingService.warn('Could not recompute Step 5/6/7/13 checks for view', {
        workflowId: req.params.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    // Lazily backfill any missing PLO codes for this workflow on view, so
    // SME-added PLOs stop showing as raw system ids. Persist best-effort —
    // the response already carries the normalised codes either way.
    if (normalizeStep3PloCodes((workflow as any).step3)) {
      CurriculumWorkflow.updateOne(
        { _id: (workflow as any)._id },
        { $set: { 'step3.outcomes': (workflow as any).step3.outcomes } }
      ).catch((e) =>
        loggingService.warn('PLO code backfill persist failed', { error: e?.message })
      );
    }

    // Keep the Step 10 summary (lesson count / contact hours / etc.) in sync
    // with the lesson plans actually present, so the screen and the exported
    // document show the same figures.
    if (recomputeStep10Summary((workflow as any).step10)) {
      CurriculumWorkflow.updateOne(
        { _id: (workflow as any)._id },
        { $set: { 'step10.summary': (workflow as any).step10.summary } }
      ).catch((e) =>
        loggingService.warn('Step10 summary recompute persist failed', { error: e?.message })
      );
    }

    // Give every Step 4 module a unique id. Duplicate ids (e.g. two modules
    // sharing "mod2") make the per-module download/view resolve to the wrong
    // module's lesson plans and hide that a module was never generated.
    if (dedupeStep4ModuleIds((workflow as any).step4)) {
      CurriculumWorkflow.updateOne(
        { _id: (workflow as any)._id },
        { $set: { 'step4.modules': (workflow as any).step4.modules } }
      ).catch((e) =>
        loggingService.warn('Step4 module id dedupe persist failed', { error: e?.message })
      );
    }

    // Backfill stable ids on Step 7 assessments so the edit endpoints can find
    // them (a missing/duplicate id is what makes re-editing the package 404).
    if (normalizeStep7AssessmentIds((workflow as any).step7)) {
      const step7 = (workflow as any).step7;
      const set: any = {};
      if (Array.isArray(step7.formativeAssessments))
        set['step7.formativeAssessments'] = step7.formativeAssessments;
      if (Array.isArray(step7.summativeAssessments))
        set['step7.summativeAssessments'] = step7.summativeAssessments;
      if (Object.keys(set).length) {
        CurriculumWorkflow.updateOne({ _id: (workflow as any)._id }, { $set: set }).catch((e) =>
          loggingService.warn('Step7 assessment id backfill persist failed', { error: e?.message })
        );
      }
    }

    /**
     * Step 10 lesson bodies are included unless the caller asks for stubs.
     *
     * The India Learns LMS imports curricula through this endpoint and reads
     * `step10.moduleLessonPlans[].lessons`, so it has to keep getting them — see the import
     * contract. It is not code this repo can change, so the default stays what it always was.
     *
     * This application's own screens pass `?lessons=stubs`, because a finished 46-module
     * programme carries around 26MB of teaching content and the module list needs none of it.
     * They fetch a module's lessons from /step10/module/:moduleId when one is opened.
     */
    const withContent: any = req.query.lessons === 'stubs' ? workflow : await withLessons(workflow);
    // Step 12 packs are always included (about 1.7MB for 46 modules): the Step 12 screen and
    // the LMS import both read them, and they live outside the document (step12Store).
    const body: any = await withPacks(withContent);
    // Step 13: whether an exam is designed, added by the lead, or still a choice to offer. It is
    // added to the response, not the document: a field outside the schema is dropped when a
    // document is serialised, so set on the document it never reached the screen.
    const plain = typeof body?.toJSON === 'function' ? body.toJSON() : body;

    res.json({
      success: true,
      data: { ...plain, examPlan: examPlan(workflow) },
    });
  } catch (error) {
    loggingService.error('Error fetching workflow', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: 'Failed to fetch workflow',
    });
  }
});

/**
 * GET /api/v3/workflow/:id/progress
 * Get workflow progress summary
 */
router.get('/:id/progress', async (req: Request, res: Response) => {
  try {
    const workflow = await CurriculumWorkflow.findById(req.params.id).select(
      'projectName currentStep status stepProgress createdAt updatedAt'
    );

    if (!workflow) {
      return res.status(404).json({
        success: false,
        error: 'Workflow not found',
      });
    }

    const completedSteps = workflow.stepProgress.filter(
      (p: any) => p.status === 'completed' || p.status === 'approved'
    ).length;

    res.json({
      success: true,
      data: {
        workflowId: workflow._id,
        projectName: workflow.projectName,
        currentStep: workflow.currentStep,
        status: workflow.status,
        completedSteps,
        // The workflow has 14 steps and the UI says so ("Step n of 14"); this
        // reported 9, which put the progress bar a third ahead of reality.
        totalSteps: WORKFLOW_TOTAL_STEPS,
        progressPercent: Math.round((completedSteps / WORKFLOW_TOTAL_STEPS) * 100),
        stepProgress: workflow.stepProgress,
        estimatedTimeRemaining: calculateRemainingTime(workflow.currentStep),
      },
    });
  } catch (error) {
    loggingService.error('Error fetching workflow progress', { error });
    res.status(500).json({
      success: false,
      error: 'Failed to fetch workflow progress',
    });
  }
});

// ============================================================================
// STEP 1: PROGRAM FOUNDATION
// ============================================================================

/**
 * POST /api/v3/workflow/:id/step1
 * Submit Step 1: Program Foundation
 */
router.post('/:id/step1', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    // Snapshot the current version so this regeneration can be undone.
    await snapshotStep(req.params.id, 1);
    const { id } = req.params;
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const {
      programTitle,
      programDescription,
      academicLevel,
      isCreditAwarding,
      creditSystem,
      credits,
      totalHours,
      customContactPercent,
      targetLearner,
      targetLearnerAgeRange,
      targetLearnerEducationalBackground,
      targetLearnerIndustrySector,
      targetLearnerExperienceLevel,
      deliveryMode,
      deliveryDescription,
      programPurpose,
      jobRoles,
      subjectArea,
      scopeAcknowledged,
    } = req.body;
    // The level set in Step 1 and whether the author stated it (services/programmeLevel).
    const levelInput = programmeLevelFromInput(req.body);

    // Minimal validation stays synchronous
    if (!programTitle || programTitle.length < 3) {
      return res.status(400).json({
        success: false,
        error: 'Program title must be at least 3 characters',
      });
    }
    // Outside the reviewed scope, the author must acknowledge that an expert will review it.
    const outOfScope = scopeProblem(subjectArea, scopeAcknowledged);
    if (outOfScope) {
      return res.status(400).json({ success: false, error: outOfScope });
    }

    const filteredJobRoles = (jobRoles || []).filter((role: any) => {
      if (typeof role === 'string') {
        return role && role.trim();
      }
      return role && role.title && role.title.trim();
    });

    // The minimums the form states, checked before anything is generated (services/step1Rules).
    const shortfalls = step1InputProblems({
      programDescription,
      programPurpose,
      jobRoles: filteredJobRoles,
    });
    if (shortfalls.length) {
      return res.status(400).json({
        success: false,
        error: 'Step 1 needs more detail before it can be generated',
        details: shortfalls,
      });
    }

    const inputData = {
      programTitle,
      programDescription: programDescription || '',
      academicLevel: academicLevel || 'certificate',
      isCreditAwarding: isCreditAwarding ?? true,
      creditSystem: creditSystem || 'uk',
      credits: credits || 60,
      totalHours,
      customContactPercent,
      targetLearnerAgeRange: targetLearnerAgeRange || '',
      targetLearnerEducationalBackground: targetLearnerEducationalBackground || '',
      targetLearnerIndustrySector: targetLearnerIndustrySector || '',
      targetLearnerExperienceLevel: targetLearnerExperienceLevel || 'professional',
      targetLearner: targetLearner,
      deliveryMode: deliveryMode || 'hybrid_blended',
      deliveryDescription: deliveryDescription || '',
      programPurpose: programPurpose || '',
      jobRoles: filteredJobRoles,
      subjectArea: typeof subjectArea === 'string' ? subjectArea : undefined,
      scopeAcknowledged: scopeAcknowledged === true,
      ...(levelInput || {}),
    };

    if (stepQueue) {
      const existingStatus = await getStepJobStatus(1, id);
      // A job whose worker died — a deploy, a restart — stays "active" in Bull until the
      // stalled sweep notices, which can take twenty minutes. Until then this guard told the
      // author the step was already running and the Regenerate button did nothing at all.
      const abandoned = await isStepJobAbandoned(1, id);
      if (
        !abandoned &&
        existingStatus &&
        ['waiting', 'active', 'delayed'].includes(existingStatus.state)
      ) {
        return res.status(202).json({
          success: true,
          data: { jobId: existingStatus.jobId, status: existingStatus.state, stepNumber: 1 },
          message: 'Step 1 generation already in progress.',
        });
      }

      await removeStepJob(1, id);
      const job = await addStepJob(1, id, userId, inputData);
      if (!job) {
        return res.status(500).json({ success: false, error: 'Failed to queue job' });
      }

      return res.status(202).json({
        success: true,
        data: { jobId: job.id, status: 'queued', stepNumber: 1 },
        message: 'Step 1 generation queued. Poll status endpoint for updates.',
      });
    }

    // Fallback: synchronous processing
    const workflow = await workflowService.processStep1(id, inputData);

    res.json({
      success: true,
      data: {
        step1: workflow.step1,
        currentStep: workflow.currentStep,
        status: workflow.status,
        completenessScore: workflow.step1?.completenessScore,
      },
      message:
        workflow.step1?.completenessScore && workflow.step1.completenessScore >= 70
          ? 'Step 1 complete. Ready for Step 2: Competency Framework.'
          : 'Step 1 saved. Please complete all required fields to proceed.',
    });
  } catch (error) {
    loggingService.error('Error processing Step 1', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to process Step 1',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/step1/approve
 * Approve Step 1 and advance to Step 2
 */
router.post('/:id/step1/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const workflow = await CurriculumWorkflow.findById(req.params.id);

    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    if (!workflow.step1) {
      return res.status(400).json({
        success: false,
        error: 'Step 1 data not found. Please save the form first.',
      });
    }

    // Strict validation for approval
    const errors: string[] = [];

    if (!workflow.step1.programTitle || workflow.step1.programTitle.length < 5) {
      errors.push('Program title must be at least 5 characters');
    }
    if (!workflow.step1.programDescription || workflow.step1.programDescription.length < 50) {
      errors.push('Program description must be at least 50 characters');
    }

    // Handle targetLearner as string or object
    const targetLearner = workflow.step1.targetLearner;
    if (typeof targetLearner === 'string') {
      if (!targetLearner || targetLearner.length < 20) {
        errors.push('Target learner description must be at least 20 characters');
      }
    } else if (targetLearner && typeof targetLearner === 'object') {
      // Object format with industrySector, experienceLevel, etc.
      if (!targetLearner.industrySector && !targetLearner.educationalBackground) {
        errors.push('Target learner must have industry sector or educational background');
      }
    } else {
      errors.push('Target learner information is required');
    }

    if (!workflow.step1.programPurpose || workflow.step1.programPurpose.length < 20) {
      errors.push('Program purpose must be at least 20 characters');
    }

    // Handle jobRoles as array of strings or objects
    const jobRoles = workflow.step1.jobRoles || [];
    const validJobRoles = jobRoles.filter((role: any) => {
      if (typeof role === 'string') return role && role.trim();
      return role && role.title && role.title.trim();
    });
    if (validJobRoles.length < 2) {
      errors.push('At least 2 job roles are required');
    }

    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        error: 'Cannot approve Step 1. Missing required fields:',
        details: errors,
      });
    }

    workflow.step1.approvedAt = new Date();
    workflow.step1.approvedBy = userId;

    await workflow.advanceStep(1);

    res.json({
      success: true,
      data: { currentStep: workflow.currentStep, status: workflow.status },
      message: 'Step 1 approved. Now at Step 2: Competency Framework (KSC).',
    });
  } catch (error) {
    loggingService.error('Error approving Step 1', { error });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to approve Step 1',
    });
  }
});

// ============================================================================
// STEP 2: COMPETENCY & KNOWLEDGE FRAMEWORK (KSC)
// ============================================================================

/**
 * POST /api/v3/workflow/:id/step2
 * Submit Step 2: Competency Framework
 */
router.post('/:id/step2', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    // Snapshot the current version so this regeneration can be undone.
    await snapshotStep(req.params.id, 2);
    const { id } = req.params;
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const { benchmarkPrograms, industryFrameworks, institutionalFrameworks } = req.body;

    const inputData = { benchmarkPrograms, industryFrameworks, institutionalFrameworks };

    if (stepQueue) {
      const existingStatus = await getStepJobStatus(2, id);
      // A job whose worker died — a deploy, a restart — stays "active" in Bull until the
      // stalled sweep notices, which can take twenty minutes. Until then this guard told the
      // author the step was already running and the Regenerate button did nothing at all.
      const abandoned = await isStepJobAbandoned(2, id);
      if (
        !abandoned &&
        existingStatus &&
        ['waiting', 'active', 'delayed'].includes(existingStatus.state)
      ) {
        return res.status(202).json({
          success: true,
          data: { jobId: existingStatus.jobId, status: existingStatus.state, stepNumber: 2 },
          message: 'Step 2 generation already in progress.',
        });
      }

      await removeStepJob(2, id);
      const job = await addStepJob(2, id, userId, inputData);
      if (!job) {
        return res.status(500).json({ success: false, error: 'Failed to queue job' });
      }

      return res.status(202).json({
        success: true,
        data: { jobId: job.id, status: 'queued', stepNumber: 2 },
        message: 'Step 2 generation queued. Poll status endpoint for updates.',
      });
    }

    const workflow = await workflowService.processStep2(id, inputData);

    res.json({
      success: true,
      data: {
        step2: workflow.step2,
        currentStep: workflow.currentStep,
        status: workflow.status,
      },
      message: 'Step 2 complete. KSC framework generated. Ready for Step 3: PLOs.',
    });
  } catch (error) {
    loggingService.error('Error processing Step 2', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to process Step 2',
    });
  }
});

/**
 * PUT /api/v3/workflow/:id/step2/ksa/:ksaId
 * Edit a specific KSC item
 */
router.put('/:id/step2/ksa/:ksaId', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id, ksaId } = req.params;
    const { statement, description, importance } = req.body;

    loggingService.info('Updating KSC item', {
      workflowId: id,
      ksaId,
      statement,
      description,
      importance,
    });

    const workflow = await CurriculumWorkflow.findById(id);
    if (!workflow || !workflow.step2) {
      return res.status(404).json({ success: false, error: 'Workflow or Step 2 not found' });
    }

    // Find the item in the appropriate array and update it
    let found = false;
    let updatedItem: any = null;

    // Check knowledge items
    for (const item of workflow.step2.knowledgeItems) {
      if ((item as any).id === ksaId) {
        if (statement !== undefined) (item as any).statement = statement;
        if (description !== undefined) (item as any).description = description;
        if (importance !== undefined) (item as any).importance = importance;
        found = true;
        updatedItem = item;
        break;
      }
    }

    // Check skill items
    if (!found) {
      for (const item of workflow.step2.skillItems) {
        if ((item as any).id === ksaId) {
          if (statement !== undefined) (item as any).statement = statement;
          if (description !== undefined) (item as any).description = description;
          if (importance !== undefined) (item as any).importance = importance;
          found = true;
          updatedItem = item;
          break;
        }
      }
    }

    // Check competency items, then the legacy attitudeItems mirror. Both arrays
    // use the same ids (C1, C2, …), and readers that consult the mirror would
    // otherwise serve the pre-edit wording back — the edit would look like it
    // never took. Apply the change to every array the id appears in.
    if (!found) {
      const competencyArrays = [
        (workflow.step2 as any).competencyItems,
        workflow.step2.attitudeItems,
      ].filter(Array.isArray);

      for (const items of competencyArrays) {
        for (const item of items) {
          if ((item as any).id !== ksaId) continue;
          if (statement !== undefined) (item as any).statement = statement;
          if (description !== undefined) (item as any).description = description;
          if (importance !== undefined) (item as any).importance = importance;
          found = true;
          updatedItem = updatedItem || item;
        }
      }
    }

    if (!found) {
      return res.status(404).json({ success: false, error: 'KSC item not found' });
    }

    // Converge the mirror on the canonical array, so an item that had already
    // drifted is repaired rather than only the edited field being matched up.
    syncStep2CompetencyMirror(workflow.step2);

    // Mark the step2 field as modified so Mongoose saves the changes
    workflow.markModified('step2');
    await workflow.save();

    loggingService.info('KSC item updated successfully', { ksaId, updatedItem });

    res.json({
      success: true,
      data: updatedItem,
      message: 'KSC item updated successfully',
    });
  } catch (error) {
    loggingService.error('Error updating KSC item', { error });
    res.status(500).json({
      success: false,
      error: 'Failed to update KSC item',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/step2/approve
 * Approve Step 2 and advance to Step 3
 */
router.post('/:id/step2/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const workflow = await CurriculumWorkflow.findById(req.params.id);

    if (!workflow || !workflow.step2) {
      return res.status(404).json({ success: false, error: 'Workflow or Step 2 not found' });
    }

    // Fewer than 10 items is approved only with a reason, as other failed checks are.
    const decision = approvalDecision(failedChecks(2, workflow.step2), req.body?.overrideReason);
    if (!decision.allowed) {
      return res.status(409).json({
        success: false,
        code: 'OVERRIDE_REQUIRED',
        error: 'At least 10 KSC items are expected. Regenerate, or approve with a reason.',
        details: decision.issues,
      });
    }
    if (decision.override) {
      (workflow.step2 as any).approvalOverride = {
        ...decision.override,
        by: userId,
        at: new Date(),
      };
      workflow.markModified('step2');
    }

    workflow.step2.approvedAt = new Date();
    workflow.step2.approvedBy = userId;

    await workflow.advanceStep(2);

    res.json({
      success: true,
      data: { currentStep: workflow.currentStep, status: workflow.status },
      message: 'Step 2 approved. Now at Step 3: Program Learning Outcomes.',
    });
  } catch (error) {
    loggingService.error('Error approving Step 2', { error });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to approve Step 2',
    });
  }
});

// ============================================================================
// STEP 3: PROGRAM LEARNING OUTCOMES (PLOs)
// ============================================================================

/**
 * POST /api/v3/workflow/:id/step3
 * Submit Step 3: Generate PLOs
 */
router.post('/:id/step3', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    // Snapshot the current version so this regeneration can be undone.
    await snapshotStep(req.params.id, 3);
    const { id } = req.params;
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const {
      bloomLevels,
      priorityCompetencies,
      outcomeEmphasis,
      targetCount,
      contextConstraints,
      preferredVerbs,
      avoidVerbs,
      stakeholderPriorities,
      exclusions,
    } = req.body;

    // Validation stays synchronous
    if (!bloomLevels || bloomLevels.length < 2) {
      return res.status(400).json({
        success: false,
        error: "At least 2 Bloom's levels are required",
      });
    }

    if (!targetCount || targetCount < 4 || targetCount > 8) {
      return res.status(400).json({
        success: false,
        error: 'Target count must be between 4 and 8 PLOs',
      });
    }

    const inputData = {
      bloomLevels,
      priorityCompetencies: priorityCompetencies || [],
      outcomeEmphasis: outcomeEmphasis || 'mixed',
      targetCount,
      contextConstraints,
      preferredVerbs,
      avoidVerbs,
      // The form sends both and the prompt uses both, but this route dropped them, so an SME's
      // exclusions never reached generation (found 18 October 2026).
      stakeholderPriorities,
      exclusions: Array.isArray(exclusions) ? exclusions : [],
    };

    if (stepQueue) {
      const existingStatus = await getStepJobStatus(3, id);
      // A job whose worker died — a deploy, a restart — stays "active" in Bull until the
      // stalled sweep notices, which can take twenty minutes. Until then this guard told the
      // author the step was already running and the Regenerate button did nothing at all.
      const abandoned = await isStepJobAbandoned(3, id);
      if (
        !abandoned &&
        existingStatus &&
        ['waiting', 'active', 'delayed'].includes(existingStatus.state)
      ) {
        return res.status(202).json({
          success: true,
          data: { jobId: existingStatus.jobId, status: existingStatus.state, stepNumber: 3 },
          message: 'Step 3 generation already in progress.',
        });
      }

      await removeStepJob(3, id);
      const job = await addStepJob(3, id, userId, inputData);
      if (!job) {
        return res.status(500).json({ success: false, error: 'Failed to queue job' });
      }

      return res.status(202).json({
        success: true,
        data: { jobId: job.id, status: 'queued', stepNumber: 3 },
        message: 'Step 3 generation queued. Poll status endpoint for updates.',
      });
    }

    const workflow = await workflowService.processStep3(id, inputData);

    res.json({
      success: true,
      data: {
        step3: workflow.step3,
        currentStep: workflow.currentStep,
        status: workflow.status,
      },
      message: 'Step 3 complete. PLOs generated. Ready for Step 4: Course Framework.',
    });
  } catch (error) {
    loggingService.error('Error processing Step 3', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to process Step 3',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/step3/plo
 * Add a manually-authored Program Learning Outcome to Step 3.
 */
router.post('/:id/step3/plo', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { statement, verb, bloomLevel, assessmentAlignment, jobTaskMapping, competencyLinks } =
      req.body;

    const workflow = await CurriculumWorkflow.findById(id);
    if (!workflow || !workflow.step3) {
      return res.status(404).json({ success: false, error: 'Workflow or Step 3 not found' });
    }

    const cleanStatement = typeof statement === 'string' ? statement.trim() : '';
    if (!cleanStatement) {
      return res.status(400).json({ success: false, error: 'PLO statement is required' });
    }

    const step3 = workflow.step3 as any;
    if (!Array.isArray(step3.outcomes)) step3.outcomes = [];

    // Next PLO number = one past the highest existing PLO code (falls back to
    // array length). Without a code the UI shows the raw system id (PLO7+
    // appeared as "plo-user-…"), so every PLO must carry a "PLO{n}" code.
    const highestPloNum = step3.outcomes.reduce((max: number, o: any) => {
      const m = /^PLO(\d+)$/i.exec(o?.code || '');
      return Math.max(max, m ? Number(m[1]) : 0);
    }, 0);
    const nextNum = Math.max(highestPloNum, step3.outcomes.length) + 1;

    const newPlo = {
      id: `plo-user-${crypto.randomBytes(6).toString('hex')}`,
      code: `PLO${nextNum}`,
      outcomeNumber: nextNum,
      statement: cleanStatement,
      verb: typeof verb === 'string' ? verb.trim() : '',
      bloomLevel: typeof bloomLevel === 'string' && bloomLevel ? bloomLevel : 'apply',
      competencyLinks: Array.isArray(competencyLinks) ? competencyLinks : [],
      jobTaskMapping: Array.isArray(jobTaskMapping) ? jobTaskMapping : [],
      assessmentAlignment:
        typeof assessmentAlignment === 'string' ? assessmentAlignment.trim() : '',
      userAdded: true, // SME-added, like manual Step 5 sources
    };

    step3.outcomes.push(newPlo);
    refreshStep3Coverage(step3, workflow.step2, workflow.step1);
    workflow.markModified('step3');
    await workflow.save();

    loggingService.info('PLO added to Step 3', { workflowId: id, ploId: newPlo.id });
    res.status(201).json({ success: true, data: newPlo, message: 'PLO added' });
  } catch (error) {
    loggingService.error('Error adding PLO', { error });
    res.status(500).json({ success: false, error: 'Failed to add PLO' });
  }
});

/**
 * PUT /api/v3/workflow/:id/step3/plo/:ploId
 * Edit a specific PLO item
 */
router.put('/:id/step3/plo/:ploId', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id, ploId } = req.params;
    const { statement, verb, bloomLevel, assessmentAlignment, jobTaskMapping } = req.body;

    loggingService.info('Updating PLO item', {
      workflowId: id,
      ploId,
      statement,
      verb,
      bloomLevel,
    });

    const workflow = await CurriculumWorkflow.findById(id);
    if (!workflow || !workflow.step3) {
      return res.status(404).json({ success: false, error: 'Workflow or Step 3 not found' });
    }

    // Find the PLO in the outcomes array
    const outcomes = workflow.step3.outcomes || [];
    const ploIndex = outcomes.findIndex((plo: any) => plo.id === ploId);

    if (ploIndex === -1) {
      return res.status(404).json({ success: false, error: 'PLO not found' });
    }

    // Update the PLO fields
    const plo = outcomes[ploIndex] as any;
    if (statement !== undefined) plo.statement = statement;
    if (verb !== undefined) plo.verb = verb;
    if (bloomLevel !== undefined) plo.bloomLevel = bloomLevel;
    if (assessmentAlignment !== undefined) plo.assessmentAlignment = assessmentAlignment;
    if (jobTaskMapping !== undefined) plo.jobTaskMapping = jobTaskMapping;

    refreshStep3Coverage(workflow.step3, workflow.step2, workflow.step1);

    // Mark the step3 field as modified so Mongoose saves the changes
    workflow.markModified('step3');
    await workflow.save();

    loggingService.info('PLO item updated successfully', { ploId, plo });

    res.json({
      success: true,
      data: plo,
      message: 'PLO updated successfully',
    });
  } catch (error) {
    loggingService.error('Error updating PLO', { error });
    res.status(500).json({
      success: false,
      error: 'Failed to update PLO',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/step3/approve
 * Approve Step 3 and advance to Step 4
 */
router.post('/:id/step3/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const workflow = await CurriculumWorkflow.findById(req.params.id);

    if (!workflow || !workflow.step3) {
      return res.status(404).json({ success: false, error: 'Workflow or Step 3 not found' });
    }

    if (!workflow.step3.outcomes || workflow.step3.outcomes.length < 4) {
      return res.status(400).json({
        success: false,
        error: 'At least 4 PLOs are required',
      });
    }

    workflow.step3.approvedAt = new Date();
    workflow.step3.approvedBy = userId;

    await workflow.advanceStep(3);

    res.json({
      success: true,
      data: { currentStep: workflow.currentStep, status: workflow.status },
      message: 'Step 3 approved. Now at Step 4: Course Framework & MLOs.',
    });
  } catch (error) {
    loggingService.error('Error approving Step 3', { error });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to approve Step 3',
    });
  }
});

// ============================================================================
// STEP 4: COURSE FRAMEWORK & MLOs
// ============================================================================

/**
 * POST /api/v3/workflow/:id/step4
 * Submit Step 4: Generate Course Framework
 */
/**
 * PUT /api/v3/workflow/:id/step4/module-count
 * Set how many modules Step 4 should propose on the next generation.
 */
router.put(
  '/:id/step4/module-count',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const count = Number((req.body as { moduleCount?: unknown }).moduleCount);
      if (!Number.isInteger(count) || count < 4 || count > 40) {
        return res.status(400).json({ success: false, error: 'Choose between 4 and 40 modules' });
      }

      const workflow = await CurriculumWorkflow.findById(req.params.id);
      if (!workflow) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }

      (workflow as any).step4 = {
        ...((workflow as any).step4 || {}),
        requestedModuleCount: count,
      };
      workflow.markModified('step4');
      await workflow.save();

      loggingService.info('Step 4 module count set', { workflowId: req.params.id, count });
      res.json({
        success: true,
        data: { requestedModuleCount: count },
        message: `Step 4 will propose ${count} modules on the next generation.`,
      });
    } catch (error) {
      loggingService.error('Error setting Step 4 module count', { error });
      res.status(500).json({ success: false, error: 'Failed to save the module count' });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step4/blueprint/parse
 * Read an uploaded programme-structure spreadsheet and return the modules for
 * review. Nothing is saved — the author confirms or corrects first.
 */
router.post('/:id/step4/blueprint/parse', validateJWT, loadUser, (req: Request, res: Response) => {
  blueprintUpload.single('file')(req, res, async (err: unknown) => {
    if (err) {
      return res
        .status(400)
        .json({ success: false, error: err instanceof Error ? err.message : 'Upload failed' });
    }
    try {
      const buffer = (req as Request & { file?: Express.Multer.File }).file?.buffer;
      const filename =
        (req as Request & { file?: Express.Multer.File }).file?.originalname || 'structure.xlsx';
      if (!buffer) {
        return res.status(400).json({ success: false, error: 'No spreadsheet uploaded' });
      }

      const workflow = await CurriculumWorkflow.findById(req.params.id);
      if (!workflow) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }

      const parsed = await parseBlueprintWorkbook(buffer);
      if (parsed.modules.length === 0) {
        return res.status(400).json({ success: false, error: parsed.warnings[0], data: parsed });
      }

      const credit = (workflow.step1 as any)?.creditFramework || {};
      const modules = applyProgrammeHours(parsed.modules, {
        totalHours: credit.totalHours,
        credits: credit.credits,
        contactHoursPercent: credit.contactHoursPercent,
      });

      // Surface a mismatch against Step 1 rather than quietly rescaling: the
      // author needs to decide which figure is right.
      const warnings = [...parsed.warnings];
      if (credit.credits && parsed.totalCredits && credit.credits !== parsed.totalCredits) {
        warnings.push(
          `This structure totals ${parsed.totalCredits} credits but Step 1 records ${credit.credits}. Update Step 1 if the structure is correct.`
        );
      }

      res.json({
        success: true,
        data: { ...parsed, modules, warnings, filename },
        message: `Found ${parsed.totalModules} modules across ${parsed.groups.length} sections.`,
      });
    } catch (error) {
      loggingService.error('Error parsing module blueprint', { error });
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Could not read that spreadsheet',
      });
    }
  });
});

/**
 * PUT /api/v3/workflow/:id/step4/blueprint
 * Save the confirmed programme structure. Step 4 generation then fills in
 * teaching content for exactly these modules.
 */
router.put('/:id/step4/blueprint', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { modules, filename, hoursPerCredit } = req.body as {
      modules?: Array<Record<string, unknown>>;
      filename?: string;
      hoursPerCredit?: number;
    };
    if (!Array.isArray(modules) || modules.length === 0) {
      return res.status(400).json({ success: false, error: 'Provide at least one module' });
    }

    const workflow = await CurriculumWorkflow.findById(req.params.id);
    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    const cleaned = modules.map((m, index) => ({
      sequenceOrder: index + 1,
      code: String(m.code || `M${String(index + 1).padStart(2, '0')}`).trim(),
      title: String(m.title || '').trim(),
      credits: m.credits === null || m.credits === undefined ? null : Number(m.credits),
      contactHours:
        m.contactHours === null || m.contactHours === undefined ? null : Number(m.contactHours),
      independentHours:
        m.independentHours === null || m.independentHours === undefined
          ? null
          : Number(m.independentHours),
      totalHours: m.totalHours === null || m.totalHours === undefined ? null : Number(m.totalHours),
      group: String(m.group || '').trim(),
      isElective: !!m.isElective,
    }));

    const untitled = cleaned.filter((m) => !m.title).length;
    if (untitled) {
      return res.status(400).json({ success: false, error: `${untitled} module(s) have no title` });
    }

    // The uploaded structure is the approved one, so Step 1 is brought into line
    // with it rather than the author being asked to go and retype the totals.
    // Snapshot Step 1 first so the change shows in Version history and can be
    // rolled back if the structure turns out to be the thing that is wrong.
    const reconciliation = reconcileProgrammeHours(workflow, cleaned, hoursPerCredit);
    if (reconciliation) await snapshotStep(req.params.id, 1);

    (workflow as any).step4 = {
      ...((workflow as any).step4 || {}),
      moduleBlueprint: reconciliation ? reconciliation.modules : cleaned,
      blueprintSource: {
        filename: filename || 'entered by hand',
        uploadedAt: new Date(),
        totalCredits: reconciliation
          ? reconciliation.after.credits
          : cleaned.reduce((sum, m) => sum + (m.credits || 0), 0),
        // Kept so removing the structure can put Step 1 back rather than
        // stranding it on figures derived from something no longer there.
        previousCreditFramework: reconciliation
          ? (workflow.step1 as any)?.creditFramework
          : undefined,
      },
    };
    if (reconciliation) {
      (workflow.step1 as any).creditFramework = reconciliation.creditFramework;
      workflow.markModified('step1');
    }
    workflow.markModified('step4');
    await workflow.save();

    loggingService.info('Module blueprint saved', {
      workflowId: req.params.id,
      modules: cleaned.length,
      reconciled: !!reconciliation,
    });
    res.json({
      success: true,
      data: {
        moduleBlueprint: reconciliation ? reconciliation.modules : cleaned,
        reconciliation: reconciliation
          ? { before: reconciliation.before, after: reconciliation.after }
          : null,
      },
      message: reconciliation
        ? `Structure saved — Step 4 will generate ${cleaned.length} modules. Step 1 updated to ${reconciliation.after.credits} credits / ${reconciliation.after.totalHours} hours to match.`
        : `Structure saved — Step 4 will generate ${cleaned.length} modules.`,
    });
  } catch (error) {
    loggingService.error('Error saving module blueprint', { error });
    res.status(500).json({ success: false, error: 'Failed to save the structure' });
  }
});

/**
 * DELETE /api/v3/workflow/:id/step4/blueprint
 * Drop the structure so Step 4 proposes its own module list again.
 */
router.delete(
  '/:id/step4/blueprint',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const workflow = await CurriculumWorkflow.findById(req.params.id);
      if (!workflow || !(workflow as any).step4) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 4 not found' });
      }
      // Saving the structure rewrote Step 1 to match it; removing the structure
      // puts those figures back, so Step 1 never describes something that is
      // no longer there.
      const previous = (workflow as any).step4.blueprintSource?.previousCreditFramework;
      let restored = false;
      if (previous && workflow.step1) {
        await snapshotStep(req.params.id, 1);
        (workflow.step1 as any).creditFramework = previous;
        workflow.markModified('step1');
        restored = true;
      }

      delete (workflow as any).step4.moduleBlueprint;
      delete (workflow as any).step4.blueprintSource;
      workflow.markModified('step4');
      await workflow.save();
      res.json({
        success: true,
        message: restored
          ? `Structure removed — Step 1 restored to ${previous.credits} credits / ${previous.totalHours} hours.`
          : 'Structure removed',
      });
    } catch (error) {
      loggingService.error('Error clearing module blueprint', { error });
      res.status(500).json({ success: false, error: 'Failed to remove the structure' });
    }
  }
);

router.post('/:id/step4', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = (req as any).user?.id || (req as any).user?.userId;

    if (stepQueue) {
      const existingStatus = await getStepJobStatus(4, id);
      // A job whose worker died — a deploy, a restart — stays "active" in Bull until the
      // stalled sweep notices, which can take twenty minutes. Until then this guard told the
      // author the step was already running and the Regenerate button did nothing at all.
      const abandoned = await isStepJobAbandoned(4, id);
      if (
        !abandoned &&
        existingStatus &&
        ['waiting', 'active', 'delayed'].includes(existingStatus.state)
      ) {
        return res.status(202).json({
          success: true,
          data: { jobId: existingStatus.jobId, status: existingStatus.state, stepNumber: 4 },
          message: 'Step 4 generation already in progress.',
        });
      }

      // Snapshot only once a regeneration is actually going ahead. Snapshotting
      // before the in-progress check meant a second click during a run added
      // another identical entry to Version history.
      await snapshotStep(id, 4);
      await removeStepJob(4, id);
      const job = await addStepJob(4, id, userId);
      if (!job) {
        return res.status(500).json({ success: false, error: 'Failed to queue job' });
      }

      return res.status(202).json({
        success: true,
        data: { jobId: job.id, status: 'queued', stepNumber: 4 },
        message: 'Step 4 generation queued. Poll status endpoint for updates.',
      });
    }

    // No queue available — generate in-process, snapshotting first so this is
    // still undoable.
    await snapshotStep(id, 4);
    const workflow = await workflowService.processStep4(id);

    res.json({
      success: true,
      data: {
        step4: workflow.step4,
        currentStep: workflow.currentStep,
        status: workflow.status,
      },
      message: 'Step 4 complete. Course framework and MLOs generated. Ready for Step 5: Sources.',
    });
  } catch (error) {
    loggingService.error('Error processing Step 4', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to process Step 4',
    });
  }
});

/**
 * PUT /api/v3/workflow/:id/step4/module/:moduleId
 * Edit a specific module
 */
router.put(
  '/:id/step4/module/:moduleId',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, moduleId } = req.params;
      const updates = req.body;

      loggingService.info('Updating module', { workflowId: id, moduleId, updates });

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !workflow.step4) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 4 not found' });
      }

      const module = workflow.step4.modules.find((m: any) => m.id === moduleId);
      if (!module) {
        return res.status(404).json({ success: false, error: 'Module not found' });
      }

      // Capture old title BEFORE we apply updates so we can propagate if it changed
      const oldTitle = (module as any).title;
      // Snapshot the old activities so we can audit-log the actual diff
      // rather than just "edited" — provenance Logan asked for.
      const oldContactActivities: string[] = Array.isArray((module as any).contactActivities)
        ? [...(module as any).contactActivities]
        : [];
      const oldIndependentActivities: string[] = Array.isArray(
        (module as any).independentActivities
      )
        ? [...(module as any).independentActivities]
        : [];

      // Apply updates (excluding mlos to prevent accidental overwrites)
      const { mlos, contactActivities, independentActivities, ...moduleUpdates } = updates;

      // Validate + sanitize the activity arrays if the client sent them.
      // We accept partial updates — only the arrays that appear in the body
      // are touched; the others stay as they were.
      let nextContactActivities: string[] | undefined;
      let nextIndependentActivities: string[] | undefined;
      try {
        if (contactActivities !== undefined) {
          nextContactActivities = sanitizeActivityArray(contactActivities, 'contactActivities');
        }
        if (independentActivities !== undefined) {
          nextIndependentActivities = sanitizeActivityArray(
            independentActivities,
            'independentActivities'
          );
        }
      } catch (validationErr: any) {
        return res.status(400).json({
          success: false,
          error: validationErr?.message || 'Invalid activities payload',
        });
      }

      // Year and level are the author's to set (services/moduleLevels); the label, framework,
      // origin and phase are ours, so a client cannot write them directly.
      const {
        level: editedLevel,
        year: editedYear,
        levelLabel: _label,
        levelFramework: _framework,
        levelOrigin: _origin,
        phase: _phase,
        ...plainUpdates
      } = moduleUpdates;
      let levelFields: Record<string, unknown> | null = null;
      if (editedLevel !== undefined || editedYear !== undefined) {
        const index = workflow.step4.modules.findIndex((m: any) => m.id === moduleId);
        const edit = authorLevelEdit(
          { level: editedLevel, year: editedYear },
          levelsFor(workflow)[index]
        );
        if ('error' in edit) return res.status(400).json({ success: false, error: edit.error });
        levelFields = edit.fields;
      }

      // Hours and credits go through the credit standard (services/credit): the changed values
      // are kept, the rest rebalanced, and the old values kept for undo.
      const creditEdit: Record<string, unknown> = {};
      for (const f of EDITABLE_FIELDS) {
        if (plainUpdates[f] !== undefined) {
          creditEdit[f] = plainUpdates[f];
          delete plainUpdates[f];
        }
      }
      if (plainUpdates.independentHours !== undefined && creditEdit.selfStudyHours === undefined) {
        creditEdit.selfStudyHours = plainUpdates.independentHours;
      }
      delete plainUpdates.independentHours;
      delete plainUpdates.creditEdits;
      delete plainUpdates.lastCreditEdit;
      Object.assign(module, plainUpdates, levelFields || {});
      if (Object.keys(creditEdit).length) {
        const current: any = (module as any).toObject ? (module as any).toObject() : module;
        const before = Object.fromEntries(
          [...EDITABLE_FIELDS, 'independentHours', 'creditEdits'].map((f) => [f, current[f]])
        );
        const next = rebalanceModule(current, creditEdit as any, standardOf(workflow.step1));
        const changedAny = EDITABLE_FIELDS.some((f) => next[f] !== current[f]);
        if (changedAny) {
          Object.assign(module, next, { lastCreditEdit: { before, at: new Date().toISOString() } });
        }
      }
      // Independent hours are stored under two names: the screens write `selfStudyHours`, and
      // generation and some readers use `independentHours` first. An edit that set only one
      // left the other stale, so the screen showed the new figure while Step 12 and the
      // exports kept the old one. Whichever the client sent, both now hold it.
      // (Hours edits went through the rebalance above, which keeps both names in step.)
      const editedIndependent = Object.keys(creditEdit).length
        ? undefined
        : moduleUpdates.selfStudyHours !== undefined
          ? moduleUpdates.selfStudyHours
          : moduleUpdates.independentHours;
      if (editedIndependent !== undefined) {
        (module as any).selfStudyHours = editedIndependent;
        (module as any).independentHours = editedIndependent;
      }
      if (nextContactActivities !== undefined) {
        (module as any).contactActivities = nextContactActivities;
      }
      if (nextIndependentActivities !== undefined) {
        (module as any).independentActivities = nextIndependentActivities;
      }

      // Recalculate hours integrity
      if (creditConfirmedAt(workflow.step1)) {
        recomputeStep4Totals(workflow);
      } else {
        const totalModuleHours = workflow.step4.modules.reduce(
          (sum: number, m: any) => sum + (m.totalHours || 0),
          0
        );
        workflow.step4.hoursIntegrity = totalModuleHours === workflow.step4.totalProgramHours;
      }

      // If title changed, propagate to all downstream steps that snapshotted it
      const titleChanged = moduleUpdates.title !== undefined && moduleUpdates.title !== oldTitle;
      if (titleChanged) {
        await propagateModuleTitleChange(workflow, moduleId, oldTitle, moduleUpdates.title);
      }

      // Detect whether downstream lesson plans (step 10) have been generated for this
      // module — if so, the saved lesson plans now hold stale module context (e.g. the
      // module title still mentions "UK"). We flag this so the UI can prompt the user
      // to regenerate.
      const hasStep10Plans = !!workflow.step10?.moduleLessonPlans?.find(
        (mp: any) => mp.moduleId === moduleId
      );

      // Mark as modified and save
      workflow.markModified('step4');
      await workflow.save();

      // Audit-log activity edits at granular level. We only record an audit
      // entry when the activity arrays were actually included in the
      // request body — otherwise every module edit (title / hours) would
      // produce noisy "activities unchanged" rows.
      const activitiesEdited =
        nextContactActivities !== undefined || nextIndependentActivities !== undefined;
      if (activitiesEdited) {
        const userId = (req as any).user?.id;
        if (userId) {
          try {
            await createAuditLog({
              userId,
              action: 'step4.module.activities.update',
              resourceType: 'curriculumWorkflow',
              resourceId: String(workflow._id),
              details: {
                moduleId,
                moduleCode: (module as any).code,
                contact:
                  nextContactActivities !== undefined
                    ? {
                        previous: oldContactActivities,
                        next: nextContactActivities,
                        previousCount: oldContactActivities.length,
                        nextCount: nextContactActivities.length,
                      }
                    : undefined,
                independent:
                  nextIndependentActivities !== undefined
                    ? {
                        previous: oldIndependentActivities,
                        next: nextIndependentActivities,
                        previousCount: oldIndependentActivities.length,
                        nextCount: nextIndependentActivities.length,
                      }
                    : undefined,
              },
              ipAddress: req.ip,
              userAgent: req.get('user-agent'),
            });
          } catch (auditErr) {
            // Non-fatal — the edit landed, just log and move on.
            loggingService.warn('Audit log for activities update failed', { auditErr });
          }
        }
      }

      loggingService.info('Module updated successfully', {
        moduleId,
        titleChanged,
        hasStep10Plans,
        activitiesEdited,
      });

      res.json({
        success: true,
        data: module,
        hoursIntegrity: workflow.step4.hoursIntegrity,
        // Lets the frontend offer "regenerate lesson plans" when title/description changed
        // and lesson plans already exist for this module
        lessonPlansStale: titleChanged && hasStep10Plans,
        // The pattern the module's split now matches, and the alerts it raises (services/credit).
        credit: creditConfirmedAt(workflow.step1)
          ? await withKbLinks({
              pattern: matchPattern(module as any, standardOf(workflow.step1)),
              alerts: complianceOf(workflow).filter(
                (a) => a.moduleId === moduleId || a.moduleId === null
              ),
            })
          : null,
        message: 'Module updated successfully',
      });
    } catch (error) {
      loggingService.error('Error updating module', { error });
      res.status(500).json({
        success: false,
        error: 'Failed to update module',
      });
    }
  }
);

/**
 * PUT /api/v3/workflow/:id/step4/module/:moduleId/mlo/:mloId
 * Edit a specific MLO within a module
 */
router.put(
  '/:id/step4/module/:moduleId/mlo/:mloId',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, moduleId, mloId } = req.params;
      const { statement, code, bloomLevel, verb, linkedPLOs } = req.body;

      loggingService.info('Updating MLO', {
        workflowId: id,
        moduleId,
        mloId,
        statement,
        bloomLevel,
      });

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !workflow.step4) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 4 not found' });
      }

      const module = workflow.step4.modules.find((m: any) => m.id === moduleId);
      if (!module) {
        return res.status(404).json({ success: false, error: 'Module not found' });
      }

      const mlo = module.mlos?.find((m: any) => m.id === mloId);
      if (!mlo) {
        return res.status(404).json({ success: false, error: 'MLO not found' });
      }

      // Update MLO fields
      if (statement !== undefined) mlo.statement = statement;
      if (code !== undefined) mlo.code = code;
      if (bloomLevel !== undefined) mlo.bloomLevel = bloomLevel;
      if (verb !== undefined) mlo.verb = verb;
      if (linkedPLOs !== undefined) mlo.linkedPLOs = linkedPLOs;

      // Mark as modified and save
      workflow.markModified('step4');
      await workflow.save();

      loggingService.info('MLO updated successfully', { mloId, mlo });

      res.json({
        success: true,
        data: mlo,
        message: 'MLO updated successfully',
      });
    } catch (error) {
      loggingService.error('Error updating MLO', { error });
      res.status(500).json({
        success: false,
        error: 'Failed to update MLO',
      });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step4/module/:moduleId/mlo
 * Append a new MLO to a module. Used by the "+ Add MLO" button on Step 4 —
 * the SME may have realised an outcome was missing after generation.
 */
router.post(
  '/:id/step4/module/:moduleId/mlo',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, moduleId } = req.params;
      const { statement, code, bloomLevel, verb, linkedPLOs } = req.body || {};

      if (!statement || typeof statement !== 'string' || !statement.trim()) {
        return res.status(400).json({ success: false, error: 'MLO statement is required' });
      }

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !(workflow as any).step4) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 4 not found' });
      }

      const module = (workflow as any).step4.modules.find((m: any) => m.id === moduleId);
      if (!module) {
        return res.status(404).json({ success: false, error: 'Module not found' });
      }

      const existing = module.mlos || [];
      const nextOutcomeNumber =
        existing.reduce((max: number, m: any) => Math.max(max, m.outcomeNumber || 0), 0) + 1;
      const moduleSequence = module.sequenceOrder || module.sequence || 1;
      const fallbackCode = `M${moduleSequence}-L${String(nextOutcomeNumber).padStart(2, '0')}`;

      const newMlo: any = {
        id: `mlo-user-${crypto.randomBytes(6).toString('hex')}`,
        outcomeNumber: nextOutcomeNumber,
        code: (code && String(code).trim()) || fallbackCode,
        statement: statement.trim(),
        bloomLevel: bloomLevel || 'apply',
        verb: verb || '',
        linkedPLOs: Array.isArray(linkedPLOs) ? linkedPLOs : [],
        competencyLinks: [],
      };

      module.mlos = [...existing, newMlo];
      (workflow as any).markModified('step4');
      await workflow.save();

      loggingService.info('MLO created', {
        workflowId: id,
        moduleId,
        mloId: newMlo.id,
        code: newMlo.code,
      });

      res.json({ success: true, data: newMlo });
    } catch (error) {
      loggingService.error('Error creating MLO', { error });
      res.status(500).json({ success: false, error: 'Failed to create MLO' });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step4/module/:moduleId/suggest-mlo
 * Ask the LLM to draft the next MLO for a module given context (module
 * description, existing MLOs, PLOs). Returns the draft without saving —
 * the user reviews + saves through the standard create endpoint.
 */
router.post(
  '/:id/step4/module/:moduleId/suggest-mlo',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, moduleId } = req.params;

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !(workflow as any).step4) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 4 not found' });
      }

      const module = (workflow as any).step4.modules.find((m: any) => m.id === moduleId);
      if (!module) {
        return res.status(404).json({ success: false, error: 'Module not found' });
      }

      const plos = (workflow as any).step3?.outcomes || [];
      const existing = module.mlos || [];
      const nextOutcomeNumber =
        existing.reduce((max: number, m: any) => Math.max(max, m.outcomeNumber || 0), 0) + 1;
      const moduleSequence = module.sequenceOrder || module.sequence || 1;
      const draftCode = `M${moduleSequence}-L${String(nextOutcomeNumber).padStart(2, '0')}`;

      const ploLines =
        plos.map((p: any) => `- ${p.code}: ${p.statement}`).join('\n') || '(no PLOs yet)';
      const existingMloLines = existing.length
        ? existing
            .map(
              (m: any, i: number) =>
                `${i + 1}. [${m.bloomLevel}] ${m.statement} (links: ${(m.linkedPLOs || []).join(', ') || 'none'})`
            )
            .join('\n')
        : '(none yet — this will be the first MLO)';

      const systemPrompt = `You are a senior learning design specialist. You write precise, measurable Module Learning Outcomes (MLOs) using Bloom's Revised Taxonomy.

Rules for every MLO:
1. Structure: [Bloom verb] + [specific task] + [context/criterion]
2. ≤25 words
3. Single observable behaviour
4. Genuinely assessable
5. Complements (does not duplicate) the module's existing MLOs
6. Aligns with one or more PLOs

Return STRICT JSON only, no commentary:
{"statement": string, "bloomLevel": "remember"|"understand"|"apply"|"analyze"|"evaluate"|"create", "verb": string, "suggestedLinkedPLOs": string[]}`;

      const userPrompt = `MODULE
Code: ${module.moduleCode || module.code}
Title: ${module.title}
Description: ${module.description || '(none)'}
Total hours: ${module.totalHours} (Contact ${module.contactHours} / Independent ${module.independentHours || module.selfStudyHours || 0})

EXISTING MLOs in this module:
${existingMloLines}

PROGRAMME LEARNING OUTCOMES (pick the codes most aligned with the new MLO):
${ploLines}

Draft the next MLO (#${nextOutcomeNumber}) for this module. It must complement the existing MLOs (different Bloom level or different aspect, not a near-duplicate).`;

      const raw = await llmService.generateStructuredOutput<{
        statement: string;
        bloomLevel: string;
        verb: string;
        suggestedLinkedPLOs?: string[];
      }>(userPrompt, systemPrompt);

      const ploCodes = new Set(plos.map((p: any) => p.code));
      const safeLinked = Array.isArray(raw.suggestedLinkedPLOs)
        ? raw.suggestedLinkedPLOs.filter((c) => ploCodes.has(c))
        : [];

      res.json({
        success: true,
        data: {
          code: draftCode,
          statement: (raw.statement || '').trim(),
          bloomLevel: raw.bloomLevel || 'apply',
          verb: (raw.verb || '').trim(),
          linkedPLOs: safeLinked,
        },
      });
    } catch (error: any) {
      loggingService.error('Error suggesting MLO', { error: error?.message || error });
      res.status(500).json({
        success: false,
        error: 'Failed to suggest MLO',
      });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step4/import
 * Accepts an edited copy of the full curriculum Word export and rewrites
 * step4 to match. Modules match by moduleCode and MLOs by code; items
 * missing from the upload are deleted (strict mode). The previous step4
 * is snapshotted to version history first so SMEs can undo a bad import.
 */
router.post('/:id/step4/import', validateJWT, loadUser, (req: Request, res: Response) => {
  curriculumDocxUpload.single('file')(req, res, async (err: unknown) => {
    if (err) {
      const message = err instanceof Error ? err.message : 'Upload failed';
      return res.status(400).json({ success: false, error: message });
    }
    try {
      const { id } = req.params;
      const fileBuf = (req as Request & { file?: Express.Multer.File }).file?.buffer;
      if (!fileBuf) {
        return res.status(400).json({ success: false, error: 'No DOCX file uploaded' });
      }

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !(workflow as any).step4) {
        return res.status(404).json({
          success: false,
          error: 'Workflow or Step 4 not found — generate Step 4 first',
        });
      }

      const parsed = await curriculumImportService.parseDocx(fileBuf);
      if (parsed.modules.length === 0) {
        return res.status(400).json({
          success: false,
          error:
            'No modules found in the uploaded document. Make sure you uploaded the full curriculum Word export (the one with the "4. Course Structure & Module Learning Outcomes" section).',
        });
      }

      // Snapshot the current Step 4 so the import can be undone from
      // the Version-history modal in the UI.
      await snapshotStep(id, 4);

      const step4 = (workflow as any).step4;
      const liveByCode = new Map<string, any>();
      // Generated modules store their code under `code` (frontend shape); the
      // typed model calls it `moduleCode`. Match on whichever is present, and
      // keep a normalised-title map as a fallback for code-less headings.
      const norm = (s: string) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
      const liveByTitle = new Map<string, any>();
      step4.modules.forEach((m: any) => {
        const code = m.code || m.moduleCode;
        if (code) liveByCode.set(code, m);
        if (m.title) liveByTitle.set(norm(m.title), m);
      });

      const summary = {
        modulesAdded: 0,
        modulesUpdated: 0,
        modulesDeleted: 0,
        mlosAdded: 0,
        mlosUpdated: 0,
        mlosDeleted: 0,
        warnings: parsed.warnings,
      };

      const matchedLiveIds = new Set<string>();

      // Rebuild step4.modules in upload order so SME reorderings stick.
      const newModules: any[] = [];
      parsed.modules.forEach((pmod, idx) => {
        const existing =
          (pmod.moduleCode && liveByCode.get(pmod.moduleCode)) || liveByTitle.get(norm(pmod.title));
        const updated: any = existing
          ? { ...existing }
          : {
              id: `mod-imported-${crypto.randomBytes(6).toString('hex')}`,
              isCore: true,
              prerequisites: [],
              linkedPLOs: [],
              credits: 0,
            };

        if (existing) {
          matchedLiveIds.add(existing.id);
          summary.modulesUpdated += 1;
        } else {
          summary.modulesAdded += 1;
        }

        // Canonical code lives on `code` (what the UI + downstream read); we
        // mirror it to `moduleCode` so the typed model stays consistent too.
        const code = pmod.moduleCode || updated.code || updated.moduleCode || '';
        updated.code = code;
        updated.moduleCode = code;
        updated.title = pmod.title || updated.title;
        updated.description = pmod.description || updated.description || '';
        updated.sequence = idx + 1;
        updated.sequenceOrder = idx + 1;
        if (pmod.totalHours !== null) updated.totalHours = pmod.totalHours;
        if (pmod.contactHours !== null) updated.contactHours = pmod.contactHours;
        if (pmod.independentHours !== null) {
          updated.selfStudyHours = pmod.independentHours; // frontend field
          updated.independentHours = pmod.independentHours; // typed-model field
        }

        // MLO merge — match by code (real data uses id === code), preserve id.
        const liveMlos = Array.isArray(updated.mlos) ? updated.mlos : [];
        const liveMloByCode = new Map<string, any>();
        liveMlos.forEach((m: any) => {
          if (m.code) liveMloByCode.set(m.code, m);
        });
        const uploadedMloCodes = new Set(pmod.mlos.map((m) => m.code).filter(Boolean) as string[]);

        const newMlos: any[] = [];
        pmod.mlos.forEach((pmlo, mIdx) => {
          const existingMlo = pmlo.code ? liveMloByCode.get(pmlo.code) : undefined;
          const mloCode = pmlo.code || existingMlo?.code || `M${idx + 1}-LO${mIdx + 1}`;
          const newMlo: any = existingMlo
            ? { ...existingMlo }
            : {
                id: mloCode, // real MLOs use id === code; keep that convention
                competencyLinks: [],
              };
          if (!existingMlo) summary.mlosAdded += 1;
          else summary.mlosUpdated += 1;

          newMlo.code = mloCode;
          newMlo.outcomeNumber = mIdx + 1;
          newMlo.statement = pmlo.statement;
          newMlo.bloomLevel = pmlo.bloomLevel || newMlo.bloomLevel || 'apply';
          newMlo.verb = pmlo.verb || newMlo.verb || '';
          newMlo.linkedPLOs = pmlo.linkedPLOs;

          newMlos.push(newMlo);
        });
        // Count deletions: live MLOs whose code didn't appear in the upload.
        liveMlos.forEach((m: any) => {
          if (m.code && !uploadedMloCodes.has(m.code)) summary.mlosDeleted += 1;
        });
        updated.mlos = newMlos;

        // Topics replace wholesale — they have weak identity (sequence numbers
        // shift) and SMEs typically edit the whole list. The export doesn't
        // carry a topic's description/linkedMLOs, so preserve those from the
        // matching existing topic (by title) instead of dropping them.
        const liveTopics: any[] = Array.isArray(updated.topics) ? updated.topics : [];
        const liveTopicByTitle = new Map<string, any>();
        liveTopics.forEach((t: any) => {
          // Stored topics are usually plain strings, which carry no id or description to keep.
          const title = topicTitle(t);
          if (title) liveTopicByTitle.set(norm(title), typeof t === 'string' ? {} : t);
        });
        updated.topics = pmod.topics.map((t, tIdx) => {
          const prior = liveTopicByTitle.get(norm(t.title));
          return {
            id: prior?.id || `topic-${crypto.randomBytes(4).toString('hex')}`,
            sequence: t.sequence || tIdx + 1,
            title: t.title,
            hours: t.hours,
            description: prior?.description || '',
            ...(prior?.linkedMLOs ? { linkedMLOs: prior.linkedMLOs } : {}),
          };
        });

        // Activities — string arrays; replace wholesale, drop empties.
        updated.contactActivities = pmod.contactActivities.filter((s) => s.trim());
        updated.independentActivities = pmod.independentActivities.filter((s) => s.trim());

        newModules.push(updated);
      });

      // Strict-mode deletions: live modules not matched by any uploaded module
      // are removed. The snapshot above lets the SME recover from the modal.
      step4.modules.forEach((m: any) => {
        if (!matchedLiveIds.has(m.id)) summary.modulesDeleted += 1;
      });

      // Year, level and position for the new list (services/moduleLevels); author values stay.
      step4.modules = withModuleLevels(newModules, workflow.step1);
      // Recompute totals from the new module list (selfStudyHours is the
      // canonical independent-hours field on generated modules).
      step4.totalProgramHours = newModules.reduce((sum, m) => sum + (m.totalHours || 0), 0);
      step4.totalContactHours = newModules.reduce((sum, m) => sum + (m.contactHours || 0), 0);
      step4.totalIndependentHours = newModules.reduce(
        (sum, m) => sum + (m.selfStudyHours ?? m.independentHours ?? 0),
        0
      );
      step4.hoursIntegrity = true; // SME-edited; re-evaluate on approve.

      (workflow as any).markModified('step4');
      await workflow.save();

      loggingService.info('Curriculum re-import applied', {
        workflowId: id,
        summary,
      });

      res.json({ success: true, data: summary });
    } catch (error: any) {
      loggingService.error('Curriculum import failed', { error: error?.message || error });
      res.status(500).json({
        success: false,
        error: error?.message || 'Failed to import curriculum',
      });
    }
  });
});

/**
 * POST /api/v3/workflow/:id/step4/approve
 * Approve Step 4 and advance to Step 5
 */
router.post('/:id/step4/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const workflow = await CurriculumWorkflow.findById(req.params.id);

    if (!workflow || !workflow.step4) {
      return res.status(404).json({ success: false, error: 'Workflow or Step 4 not found' });
    }

    // With a confirmed credit system the credit rules decide (services/credit): only whole
    // credits and module credits adding up to the programme total block; hours that differ from
    // the standard are a warning faculty can keep with a reason. Without one, the old check.
    if (creditConfirmedAt(workflow.step1)) {
      const blocking = complianceOf(workflow).filter((a) => a.blocking);
      if (blocking.length) {
        return res.status(400).json({
          success: false,
          code: 'CREDIT_RULES',
          error: `Step 4 cannot be approved yet: ${blocking[0].message}${blocking.length > 1 ? ` (and ${blocking.length - 1} more)` : ''}`,
          problems: blocking.map((a) => a.message),
        });
      }
    } else if (!workflow.step4.hoursIntegrity) {
      return res.status(400).json({
        success: false,
        error: 'Module hours must equal total program hours before approval',
      });
    }

    // The same minimum generation uses (services/moduleFramework). Approval demanded 6 after
    // generation was allowed 4, so a 60-credit certificate built as 4 x 15-credit modules was
    // proposed and then refused.
    if (!workflow.step4.modules || workflow.step4.modules.length < MIN_MODULES) {
      return res.status(400).json({
        success: false,
        error: `At least ${MIN_MODULES} modules are required`,
      });
    }

    // Every topic named and every module's hours set (services/step4Approval).
    const problems = step4ApprovalProblems(workflow.step4.modules as any[]);
    if (problems.length) {
      const more = problems.length > 1 ? ` (and ${problems.length - 1} more)` : '';
      return res.status(400).json({
        success: false,
        error: `Step 4 cannot be approved yet: ${problems[0]}${more}`,
        problems,
      });
    }

    // Level progression (services/step4Progression): computed now, from the modules as they are,
    // not from a report stored at generation. A failed check blocks approval unless the author
    // gives a reason, which is kept with the issues it overrode.
    const decision = approvalDecision(
      failedChecks(4, {
        progressionProblems: step4Progression(workflow.step4.modules as any[], workflow.step1)
          .problems,
      }),
      req.body?.overrideReason
    );
    if (!decision.allowed) {
      return res.status(409).json({
        success: false,
        code: 'OVERRIDE_REQUIRED',
        error:
          'Step 4 did not pass its level-progression checks. Fix the modules, or approve with a reason.',
        details: decision.issues,
      });
    }
    if (decision.override) {
      (workflow.step4 as any).approvalOverride = {
        ...decision.override,
        by: userId,
        at: new Date(),
      };
      workflow.markModified('step4');
      loggingService.warn('Step 4 approved over failed progression checks', {
        workflowId: req.params.id,
        issues: decision.override.issues.length,
      });
    }

    workflow.step4.approvedAt = new Date();
    workflow.step4.approvedBy = userId;

    await workflow.advanceStep(4);

    res.json({
      success: true,
      data: { currentStep: workflow.currentStep, status: workflow.status },
      message: 'Step 4 approved. Now at Step 5: Topic-Level Sources.',
    });
  } catch (error) {
    loggingService.error('Error approving Step 4', { error });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to approve Step 4',
    });
  }
});

// ============================================================================
// STEP 5: TOPIC-LEVEL SOURCES (AGI STANDARDS)
// ============================================================================

/**
 * POST /api/v3/workflow/:id/step5
 * Submit Step 5: Generate Topic Sources
 */
router.post('/:id/step5', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    // Snapshot the current version so this regeneration can be undone.
    await snapshotStep(req.params.id, 5);
    const { id } = req.params;
    const userId = (req as any).user?.id || (req as any).user?.userId;

    if (stepQueue) {
      const existingStatus = await getStepJobStatus(5, id);
      // A job whose worker died — a deploy, a restart — stays "active" in Bull until the
      // stalled sweep notices, which can take twenty minutes. Until then this guard told the
      // author the step was already running and the Regenerate button did nothing at all.
      const abandoned = await isStepJobAbandoned(5, id);
      if (
        !abandoned &&
        existingStatus &&
        ['waiting', 'active', 'delayed'].includes(existingStatus.state)
      ) {
        return res.status(202).json({
          success: true,
          data: { jobId: existingStatus.jobId, status: existingStatus.state, stepNumber: 5 },
          message: 'Step 5 generation already in progress.',
        });
      }

      await removeStepJob(5, id);
      const job = await addStepJob(5, id, userId);
      if (!job) {
        return res.status(500).json({ success: false, error: 'Failed to queue job' });
      }

      return res.status(202).json({
        success: true,
        data: { jobId: job.id, status: 'queued', stepNumber: 5 },
        message: 'Step 5 generation queued. Poll status endpoint for updates.',
      });
    }

    const workflow = await workflowService.processStep5(id);

    res.json({
      success: true,
      data: {
        step5: workflow.step5,
        currentStep: workflow.currentStep,
        status: workflow.status,
        agiCompliant: workflow.step5?.agiCompliant,
      },
      message: workflow.step5?.agiCompliant
        ? 'Step 5 complete. AGI-compliant sources generated. Ready for Step 6: Reading Lists.'
        : 'Step 5 complete but has compliance issues. Review required.',
    });
  } catch (error) {
    loggingService.error('Error processing Step 5', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to process Step 5',
    });
  }
});

/**
 * PUT /api/v3/workflow/:id/step5/source/:sourceId
 * Edit a specific source
 */
router.put(
  '/:id/step5/source/:sourceId',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, sourceId } = req.params;
      const {
        title,
        authors,
        year,
        citation,
        doi,
        url,
        category,
        type,
        complexityLevel,
        accessStatus,
      } = req.body;

      loggingService.info('Updating source', { workflowId: id, sourceId, title, authors, year });

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !workflow.step5) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 5 not found' });
      }

      // Find the source in the sources array
      const source = workflow.step5.sources?.find((s: any) => s.id === sourceId);
      if (!source) {
        return res.status(404).json({ success: false, error: 'Source not found' });
      }

      // Update source fields
      if (title !== undefined) source.title = title;
      if (authors !== undefined) source.authors = authors;
      if (year !== undefined) source.year = year;
      if (citation !== undefined) source.citation = citation;
      if (doi !== undefined) source.doi = doi;
      if (url !== undefined) source.url = url;
      if (category !== undefined) source.category = category;
      if (type !== undefined) source.type = type;
      if (complexityLevel !== undefined) source.complexityLevel = complexityLevel;
      if (accessStatus !== undefined) source.accessStatus = accessStatus;

      // Mark as modified and save
      workflow.markModified('step5');
      await workflow.save();

      // Recompute the step's aggregates. Editing a source changes the peer-reviewed
      // share, the free-access ratio, MLO coverage and the compliance verdict; without
      // this the panel keeps showing numbers for the list as it was before the edit.
      await workflowService
        .recomputeStep5(id)
        .catch((err) =>
          loggingService.warn('Step 5 recompute after source change failed', { err })
        );

      loggingService.info('Source updated successfully', { sourceId, source });

      res.json({
        success: true,
        data: source,
        message: 'Source updated successfully',
      });
    } catch (error) {
      loggingService.error('Error updating source', { error });
      res.status(500).json({
        success: false,
        error: 'Failed to update source',
      });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step5/topics
 * Match Step 5 sources to the weekly topics they cover (the two-sources-per-topic rule). A dry
 * run unless `?dryRun=false` is given by an administrator: then the links are saved.
 */
router.post('/:id/step5/topics', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const dryRun = req.query.dryRun !== 'false';
    if (!dryRun && (req as any).user?.role !== 'administrator') {
      return res
        .status(403)
        .json({ success: false, error: 'Only an administrator can save topic links' });
    }
    const detailModule = typeof req.query.module === 'string' ? req.query.module : undefined;
    const result = await workflowService.linkStep5Topics(req.params.id, { dryRun, detailModule });
    res.json({ success: true, data: result });
  } catch (error) {
    loggingService.error('Error linking Step 5 sources to topics', {
      workflowId: req.params.id,
      error: error instanceof Error ? error.message : String(error),
    });
    const message = error instanceof Error ? error.message : 'Failed to link sources to topics';
    res.status(/not found/i.test(message) ? 404 : 500).json({ success: false, error: message });
  }
});

/**
 * POST /api/v3/workflow/:id/step2/evidence
 * Search the knowledge base for the evidence behind each competency statement, and find
 * statements that may be the same competency (services/competencyEvidence). A dry run, which
 * reports the score distributions, unless `?dryRun=false` is given by an administrator.
 */
router.post('/:id/step2/evidence', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const dryRun = req.query.dryRun !== 'false';
    if (!dryRun && (req as any).user?.role !== 'administrator') {
      return res
        .status(403)
        .json({ success: false, error: 'Only an administrator can save competency evidence' });
    }
    const result = await checkCompetencyEvidence(req.params.id, { dryRun });
    res.json({ success: true, data: result });
  } catch (error) {
    loggingService.error('Error checking competency evidence', {
      workflowId: req.params.id,
      error: error instanceof Error ? error.message : String(error),
    });
    const message = error instanceof Error ? error.message : 'Failed to check evidence';
    res
      .status(/not found|no competency/i.test(message) ? 404 : 500)
      .json({ success: false, error: message });
  }
});

/**
 * POST /api/v3/workflow/:id/step6/link-readings
 * Link readings that claim no outcome to the outcomes of the Step 5 source they cite; without
 * one a reading reaches no lesson. A dry run unless `?dryRun=false` is given by an
 * administrator: then the links are saved.
 */
router.post(
  '/:id/step6/link-readings',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      if (!isValidObjectId(req.params.id)) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }
      const dryRun = req.query.dryRun !== 'false';
      if (!dryRun && (req as any).user?.role !== 'administrator') {
        return res
          .status(403)
          .json({ success: false, error: 'Only an administrator can save reading links' });
      }
      const result = await workflowService.linkStep6Readings(req.params.id, { dryRun });
      res.json({ success: true, data: result });
    } catch (error) {
      loggingService.error('Error linking Step 6 readings to outcomes', {
        workflowId: req.params.id,
        error: error instanceof Error ? error.message : String(error),
      });
      const message = error instanceof Error ? error.message : 'Failed to link readings';
      res.status(/not found/i.test(message) ? 404 : 500).json({ success: false, error: message });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step5/source
 * Add a manually-authored source to Step 5. SMEs use this to drop in
 * resources the AI pipeline didn't surface — documents, YouTube links,
 * e-books, articles, physical books (Athira / LUC, 2026-05-18).
 *
 * Manually added entries get userAdded=true and agiCompliant=false so
 * the review UI can distinguish them from AI-vetted sources.
 */
router.post('/:id/step5/source', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const workflow = await CurriculumWorkflow.findById(id);
    if (!workflow || !workflow.step5) {
      return res.status(404).json({ success: false, error: 'Workflow or Step 5 not found' });
    }

    let payload: ReturnType<typeof sanitizeSourcePayload>;
    try {
      payload = sanitizeSourcePayload(req.body);
    } catch (validationErr: any) {
      return res.status(400).json({
        success: false,
        error: validationErr?.message || 'Invalid source payload',
      });
    }

    const step5 = workflow.step5 as any;
    const moduleExists = workflow.step4?.modules?.some(
      (m: any) => m.id === payload.moduleId || m.code === payload.moduleId
    );
    if (!moduleExists) {
      return res.status(400).json({
        success: false,
        error: `Module "${payload.moduleId}" not found on this workflow`,
      });
    }

    const sourceId = `src-user-${crypto.randomBytes(6).toString('hex')}`;

    // SME-attached files. Current clients send uploadedFiles[]; older ones
    // sent a single uploadedFile — normalise both to an array.
    const attachedFiles =
      payload.uploadedFiles && payload.uploadedFiles.length
        ? payload.uploadedFiles
        : payload.uploadedFile
          ? [payload.uploadedFile]
          : [];

    const source = {
      id: sourceId,
      title: payload.title,
      authors: payload.authors,
      year: payload.year,
      publisher: payload.publisher || '',
      citation: payload.citation,
      doi: payload.doi,
      url: payload.url,
      isbn: payload.isbn,
      // Best-fit academic category for an SME-added resource — open_access
      // is the least-restrictive value and doesn't trip validation logic.
      category: 'open_access',
      type: payload.type,
      accessStatus: 'open_access',
      complianceBadges: {
        peerReviewed: false,
        academicText: false,
        professionalBody: false,
        recent: false,
        seminal: false,
        verifiedAccess: false,
        apaValidated: false,
      },
      agiCompliant: false, // SME-added, not AI-vetted
      complianceNotes: payload.complianceNotes,
      relevantTopics: [],
      linkedMLOs: [],
      moduleId: payload.moduleId,
      complexityLevel: payload.complexityLevel,
      userAdded: true,
      resourceType: payload.resourceType,
      // Optional: actual file(s) the SME attached, stored in S3 (or
      // MongoDB GridFS as a fallback) via /api/v3/files/upload.
      ...(attachedFiles.length ? { uploadedFiles: attachedFiles } : {}),
    };

    if (!Array.isArray(step5.sources)) step5.sources = [];
    step5.sources.push(source);

    if (!step5.sourcesByModule || typeof step5.sourcesByModule !== 'object') {
      step5.sourcesByModule = {};
    }
    if (!Array.isArray(step5.sourcesByModule[payload.moduleId])) {
      step5.sourcesByModule[payload.moduleId] = [];
    }
    step5.sourcesByModule[payload.moduleId].push(source);

    // Bump the per-module summary count if it exists. Validation flags
    // stay untouched — a manual add must not flip "all AGI-compliant".
    const summary = Array.isArray(step5.moduleSummaries)
      ? step5.moduleSummaries.find((s: any) => s.moduleId === payload.moduleId)
      : null;
    if (summary) {
      summary.totalSources = (summary.totalSources || 0) + 1;
      summary.agiCompliant = false;
    }
    step5.totalSources = (step5.totalSources || 0) + 1;

    workflow.markModified('step5');
    await workflow.save();

    const userId = (req as any).user?.id;
    if (userId) {
      try {
        await createAuditLog({
          userId,
          action: 'step5.source.add',
          resourceType: 'curriculumWorkflow',
          resourceId: String(workflow._id),
          details: {
            sourceId,
            moduleId: payload.moduleId,
            resourceType: payload.resourceType,
            title: payload.title,
            authors: payload.authors,
            year: payload.year,
            userAdded: true,
          },
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        });
      } catch (auditErr) {
        loggingService.warn('Audit log for source add failed', { auditErr });
      }
    }

    // Recompute the step's aggregates. Editing a source changes the peer-reviewed
    // share, the free-access ratio, MLO coverage and the compliance verdict; without
    // this the panel keeps showing numbers for the list as it was before the edit.
    await workflowService
      .recomputeStep5(id)
      .catch((err) => loggingService.warn('Step 5 recompute after source change failed', { err }));

    loggingService.info('Source added to Step 5', {
      workflowId: id,
      sourceId,
      moduleId: payload.moduleId,
      resourceType: payload.resourceType,
    });

    res.status(201).json({ success: true, data: source, message: 'Source added' });
  } catch (error) {
    loggingService.error('Error adding source', { error });
    res.status(500).json({ success: false, error: 'Failed to add source' });
  }
});

/**
 * DELETE /api/v3/workflow/:id/step5/source/:sourceId
 * Remove a source from Step 5 — symmetric with the add route, also
 * lets reviewers prune AI-generated sources that aren't a fit.
 */
router.delete(
  '/:id/step5/source/:sourceId',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, sourceId } = req.params;
      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !workflow.step5) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 5 not found' });
      }

      const step5 = workflow.step5 as any;
      const flat: any[] = Array.isArray(step5.sources) ? step5.sources : [];
      const idx = flat.findIndex((s: any) => s.id === sourceId);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: 'Source not found' });
      }
      const removed = flat.splice(idx, 1)[0];

      const moduleId = removed?.moduleId;
      if (moduleId && step5.sourcesByModule && Array.isArray(step5.sourcesByModule[moduleId])) {
        step5.sourcesByModule[moduleId] = step5.sourcesByModule[moduleId].filter(
          (s: any) => s.id !== sourceId
        );
      }

      const summary = Array.isArray(step5.moduleSummaries)
        ? step5.moduleSummaries.find((s: any) => s.moduleId === moduleId)
        : null;
      if (summary) {
        summary.totalSources = Math.max(0, (summary.totalSources || 0) - 1);
      }
      step5.totalSources = Math.max(0, (step5.totalSources || 0) - 1);

      workflow.markModified('step5');
      await workflow.save();

      const userId = (req as any).user?.id;
      if (userId) {
        try {
          await createAuditLog({
            userId,
            action: 'step5.source.delete',
            resourceType: 'curriculumWorkflow',
            resourceId: String(workflow._id),
            details: {
              sourceId,
              moduleId,
              wasUserAdded: !!removed?.userAdded,
              title: removed?.title,
            },
            ipAddress: req.ip,
            userAgent: req.get('user-agent'),
          });
        } catch (auditErr) {
          loggingService.warn('Audit log for source delete failed', { auditErr });
        }
      }

      // Recompute the step's aggregates. Editing a source changes the peer-reviewed
      // share, the free-access ratio, MLO coverage and the compliance verdict; without
      // this the panel keeps showing numbers for the list as it was before the edit.
      await workflowService
        .recomputeStep5(id)
        .catch((err) =>
          loggingService.warn('Step 5 recompute after source change failed', { err })
        );

      loggingService.info('Source removed from Step 5', { workflowId: id, sourceId, moduleId });
      res.json({ success: true, message: 'Source removed' });
    } catch (error) {
      loggingService.error('Error removing source', { error });
      res.status(500).json({ success: false, error: 'Failed to remove source' });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step5/approve
 * Approve Step 5 and advance to Step 6
 */
router.post('/:id/step5/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const workflow = await CurriculumWorkflow.findById(req.params.id);

    if (!workflow || !workflow.step5) {
      return res.status(404).json({ success: false, error: 'Workflow or Step 5 not found' });
    }

    // Failed checks block approval unless a reason is given (services/approvalChecks).
    const decision = approvalDecision(failedChecks(5, workflow.step5), req.body?.overrideReason);
    if (!decision.allowed) {
      return res.status(409).json({
        success: false,
        code: 'OVERRIDE_REQUIRED',
        error: 'Step 5 did not pass its checks. Fix them and regenerate, or approve with a reason.',
        details: decision.issues,
      });
    }
    if (decision.override) {
      (workflow.step5 as any).approvalOverride = {
        ...decision.override,
        by: userId,
        at: new Date(),
      };
      workflow.markModified('step5');
      loggingService.warn('Step 5 approved over failed checks', {
        workflowId: req.params.id,
        issues: decision.override.issues.length,
      });
    }

    workflow.step5.approvedAt = new Date();
    workflow.step5.approvedBy = userId;

    await workflow.advanceStep(5);

    res.json({
      success: true,
      data: { currentStep: workflow.currentStep, status: workflow.status },
      message: 'Step 5 approved. Now at Step 6: Reading Lists.',
      warnings: !workflow.step5.agiCompliant
        ? ['Some AGI compliance issues exist - review recommended']
        : [],
    });
  } catch (error) {
    loggingService.error('Error approving Step 5', { error });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to approve Step 5',
    });
  }
});

// ============================================================================
// STEP 6: READING LISTS
// ============================================================================

/**
 * POST /api/v3/workflow/:id/step6
 * Submit Step 6: Generate Reading Lists
 */
router.post('/:id/step6', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    // Snapshot the current version so this regeneration can be undone.
    await snapshotStep(req.params.id, 6);
    const { id } = req.params;
    const userId = (req as any).user?.id || (req as any).user?.userId;

    if (stepQueue) {
      const existingStatus = await getStepJobStatus(6, id);
      // A job whose worker died — a deploy, a restart — stays "active" in Bull until the
      // stalled sweep notices, which can take twenty minutes. Until then this guard told the
      // author the step was already running and the Regenerate button did nothing at all.
      const abandoned = await isStepJobAbandoned(6, id);
      if (
        !abandoned &&
        existingStatus &&
        ['waiting', 'active', 'delayed'].includes(existingStatus.state)
      ) {
        return res.status(202).json({
          success: true,
          data: { jobId: existingStatus.jobId, status: existingStatus.state, stepNumber: 6 },
          message: 'Step 6 generation already in progress.',
        });
      }

      await removeStepJob(6, id);
      const job = await addStepJob(6, id, userId);
      if (!job) {
        return res.status(500).json({ success: false, error: 'Failed to queue job' });
      }

      return res.status(202).json({
        success: true,
        data: { jobId: job.id, status: 'queued', stepNumber: 6 },
        message: 'Step 6 generation queued. Poll status endpoint for updates.',
      });
    }

    const workflow = await workflowService.processStep6(id);

    res.json({
      success: true,
      data: {
        step6: workflow.step6,
        currentStep: workflow.currentStep,
        status: workflow.status,
      },
      message: 'Step 6 complete. Reading lists generated. Ready for Step 7: Assessments.',
    });
  } catch (error) {
    loggingService.error('Error processing Step 6', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to process Step 6',
    });
  }
});

/**
 * PUT /api/v3/workflow/:id/step6/reading/:readingId
 * Edit a specific reading item
 */
router.put(
  '/:id/step6/reading/:readingId',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, readingId } = req.params;
      const {
        title,
        authors,
        year,
        citation,
        doi,
        url,
        category,
        contentType,
        readingType,
        complexity,
        estimatedReadingMinutes,
        specificChapters,
        pageRange,
        sectionNames,
        notes,
        suggestedWeek,
        linkedMLOs,
        assessmentRelevance,
      } = req.body;

      loggingService.info('Updating reading item', {
        workflowId: id,
        readingId,
        title,
        authors,
        year,
      });

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !workflow.step6) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 6 not found' });
      }

      // Find the reading in the readings array
      const reading = workflow.step6.readings?.find((r: any) => r.id === readingId);
      if (!reading) {
        return res.status(404).json({ success: false, error: 'Reading not found' });
      }

      // Update reading fields
      if (title !== undefined) reading.title = title;
      if (authors !== undefined) reading.authors = authors;
      if (year !== undefined) reading.year = year;
      if (citation !== undefined) reading.citation = citation;
      if (doi !== undefined) reading.doi = doi;
      if (url !== undefined) reading.url = url;
      if (category !== undefined) reading.category = category;
      if (contentType !== undefined) reading.contentType = contentType;
      if (readingType !== undefined) reading.readingType = readingType;
      if (complexity !== undefined) reading.complexity = complexity;
      if (estimatedReadingMinutes !== undefined)
        reading.estimatedReadingMinutes = estimatedReadingMinutes;
      if (specificChapters !== undefined) reading.specificChapters = specificChapters;
      if (pageRange !== undefined) reading.pageRange = pageRange;
      if (sectionNames !== undefined) reading.sectionNames = sectionNames;
      if (notes !== undefined) reading.notes = notes;
      if (suggestedWeek !== undefined) reading.suggestedWeek = suggestedWeek;
      if (linkedMLOs !== undefined) reading.linkedMLOs = linkedMLOs;
      if (assessmentRelevance !== undefined) reading.assessmentRelevance = assessmentRelevance;

      // Mark as modified and save
      workflow.markModified('step6');
      await workflow.save();

      loggingService.info('Reading item updated successfully', { readingId, reading });

      res.json({
        success: true,
        data: reading,
        message: 'Reading item updated successfully',
      });
    } catch (error) {
      loggingService.error('Error updating reading item', { error });
      res.status(500).json({
        success: false,
        error: 'Failed to update reading item',
      });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step6/reading
 * Add a manually-authored reading to Step 6. Used when an SME wants a
 * source the AI pipeline didn't surface — Logan / LUC, 2026-05-17.
 *
 * Manually added entries get userAdded=true and agiCompliant=false so
 * the review UI can distinguish them from AI-vetted sources.
 */
router.post('/:id/step6/reading', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const workflow = await CurriculumWorkflow.findById(id);
    if (!workflow || !workflow.step6) {
      return res.status(404).json({ success: false, error: 'Workflow or Step 6 not found' });
    }

    // Validate + sanitize
    let payload: ReturnType<typeof sanitizeReadingPayload>;
    try {
      payload = sanitizeReadingPayload(req.body);
    } catch (validationErr: any) {
      return res.status(400).json({
        success: false,
        error: validationErr?.message || 'Invalid reading payload',
      });
    }

    const step6 = workflow.step6 as any;
    // Confirm the target module exists on the workflow
    const moduleExists = workflow.step4?.modules?.some(
      (m: any) => m.id === payload.moduleId || m.code === payload.moduleId
    );
    if (!moduleExists) {
      return res.status(400).json({
        success: false,
        error: `Module "${payload.moduleId}" not found on this workflow`,
      });
    }

    const readingId = `rd-${crypto.randomBytes(6).toString('hex')}`;
    const sourceId = `src-user-${crypto.randomBytes(6).toString('hex')}`;
    const reading = {
      id: readingId,
      sourceId,
      moduleId: payload.moduleId,
      category: payload.category,
      title: payload.title,
      authors: payload.authors,
      year: payload.year,
      citation: payload.citation,
      doi: payload.doi,
      url: payload.url,
      specificChapters: payload.specificChapters,
      pageRange: payload.pageRange,
      notes: payload.notes,
      contentType: payload.contentType,
      readingType: payload.readingType,
      complexity: payload.complexity,
      estimatedReadingMinutes: payload.estimatedReadingMinutes,
      suggestedWeek: payload.suggestedWeek,
      linkedMLOs: payload.linkedMLOs,
      assessmentRelevance: payload.assessmentRelevance,
      agiCompliant: false, // SME-added, not AI-vetted
      userAdded: true,
      complianceBadges: {
        peerReviewed: false,
        academicText: false,
        professionalBody: false,
        recent: false,
        seminal: false,
        verifiedAccess: false,
        apaValidated: false,
      },
    };

    // Push to the flat list
    if (!Array.isArray(step6.readings)) step6.readings = [];
    step6.readings.push(reading);

    // Push to per-module index (the field the UI reads when a module
    // is selected). Initialise if absent.
    if (!step6.moduleReadings || typeof step6.moduleReadings !== 'object') {
      step6.moduleReadings = {};
    }
    if (!Array.isArray(step6.moduleReadings[payload.moduleId])) {
      step6.moduleReadings[payload.moduleId] = [];
    }
    step6.moduleReadings[payload.moduleId].push(reading);

    // Bump counts on the per-module summary if it exists. Validation
    // flags stay untouched — adding a manual entry shouldn't silently
    // flip "all sources AGI-compliant" from false to true.
    const summary = Array.isArray(step6.moduleSummaries)
      ? step6.moduleSummaries.find((s: any) => s.moduleId === payload.moduleId)
      : null;
    if (summary) {
      if (payload.category === 'core') {
        summary.coreCount = (summary.coreCount || 0) + 1;
        summary.coreReadingMinutes =
          (summary.coreReadingMinutes || 0) + payload.estimatedReadingMinutes;
      } else {
        summary.supplementaryCount = (summary.supplementaryCount || 0) + 1;
        summary.supplementaryReadingMinutes =
          (summary.supplementaryReadingMinutes || 0) + payload.estimatedReadingMinutes;
      }
      summary.totalReadings = (summary.totalReadings || 0) + 1;
      summary.totalReadingMinutes =
        (summary.totalReadingMinutes || 0) + payload.estimatedReadingMinutes;
      summary.agiCompliant = false;
    }

    // Top-level totals
    step6.totalReadings = (step6.totalReadings || 0) + 1;
    if (payload.category === 'core') {
      step6.coreCount = (step6.coreCount || 0) + 1;
      step6.totalCoreMinutes = (step6.totalCoreMinutes || 0) + payload.estimatedReadingMinutes;
    } else {
      step6.supplementaryCount = (step6.supplementaryCount || 0) + 1;
      step6.totalSupplementaryMinutes =
        (step6.totalSupplementaryMinutes || 0) + payload.estimatedReadingMinutes;
    }
    step6.totalReadingMinutes = (step6.totalReadingMinutes || 0) + payload.estimatedReadingMinutes;

    // Persist
    workflow.markModified('step6');
    await workflow.save();

    // Audit
    const userId = (req as any).user?.id;
    if (userId) {
      try {
        await createAuditLog({
          userId,
          action: 'step6.reading.add',
          resourceType: 'curriculumWorkflow',
          resourceId: String(workflow._id),
          details: {
            readingId,
            moduleId: payload.moduleId,
            category: payload.category,
            title: payload.title,
            authors: payload.authors,
            year: payload.year,
            userAdded: true,
          },
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        });
      } catch (auditErr) {
        loggingService.warn('Audit log for reading add failed', { auditErr });
      }
    }

    loggingService.info('Reading added to Step 6', {
      workflowId: id,
      readingId,
      moduleId: payload.moduleId,
      category: payload.category,
    });

    res.status(201).json({
      success: true,
      data: reading,
      message: 'Reading added',
    });
  } catch (error) {
    loggingService.error('Error adding reading', { error });
    res.status(500).json({
      success: false,
      error: 'Failed to add reading',
    });
  }
});

/**
 * DELETE /api/v3/workflow/:id/step6/reading/:readingId
 * Remove a reading from Step 6 — symmetric with the add route for
 * undoing accidental SME additions. Also lets reviewers prune
 * AI-generated entries that aren't a fit.
 */
router.delete(
  '/:id/step6/reading/:readingId',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, readingId } = req.params;
      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !workflow.step6) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 6 not found' });
      }

      const step6 = workflow.step6 as any;
      const flat: any[] = Array.isArray(step6.readings) ? step6.readings : [];
      const idx = flat.findIndex((r: any) => r.id === readingId);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: 'Reading not found' });
      }
      const removed = flat.splice(idx, 1)[0];

      // Remove from per-module index too
      const moduleId = removed?.moduleId;
      if (moduleId && step6.moduleReadings && Array.isArray(step6.moduleReadings[moduleId])) {
        step6.moduleReadings[moduleId] = step6.moduleReadings[moduleId].filter(
          (r: any) => r.id !== readingId
        );
      }

      // Decrement summary counts
      const summary = Array.isArray(step6.moduleSummaries)
        ? step6.moduleSummaries.find((s: any) => s.moduleId === moduleId)
        : null;
      const mins = removed?.estimatedReadingMinutes || 0;
      if (summary) {
        if (removed?.category === 'core') {
          summary.coreCount = Math.max(0, (summary.coreCount || 0) - 1);
          summary.coreReadingMinutes = Math.max(0, (summary.coreReadingMinutes || 0) - mins);
        } else {
          summary.supplementaryCount = Math.max(0, (summary.supplementaryCount || 0) - 1);
          summary.supplementaryReadingMinutes = Math.max(
            0,
            (summary.supplementaryReadingMinutes || 0) - mins
          );
        }
        summary.totalReadings = Math.max(0, (summary.totalReadings || 0) - 1);
        summary.totalReadingMinutes = Math.max(0, (summary.totalReadingMinutes || 0) - mins);
      }

      step6.totalReadings = Math.max(0, (step6.totalReadings || 0) - 1);
      if (removed?.category === 'core') {
        step6.coreCount = Math.max(0, (step6.coreCount || 0) - 1);
        step6.totalCoreMinutes = Math.max(0, (step6.totalCoreMinutes || 0) - mins);
      } else {
        step6.supplementaryCount = Math.max(0, (step6.supplementaryCount || 0) - 1);
        step6.totalSupplementaryMinutes = Math.max(
          0,
          (step6.totalSupplementaryMinutes || 0) - mins
        );
      }
      step6.totalReadingMinutes = Math.max(0, (step6.totalReadingMinutes || 0) - mins);

      workflow.markModified('step6');
      await workflow.save();

      const userId = (req as any).user?.id;
      if (userId) {
        try {
          await createAuditLog({
            userId,
            action: 'step6.reading.delete',
            resourceType: 'curriculumWorkflow',
            resourceId: String(workflow._id),
            details: {
              readingId,
              moduleId,
              wasUserAdded: !!removed?.userAdded,
              title: removed?.title,
            },
            ipAddress: req.ip,
            userAgent: req.get('user-agent'),
          });
        } catch (auditErr) {
          loggingService.warn('Audit log for reading delete failed', { auditErr });
        }
      }

      loggingService.info('Reading removed from Step 6', {
        workflowId: id,
        readingId,
        moduleId,
      });

      res.json({ success: true, message: 'Reading removed' });
    } catch (error) {
      loggingService.error('Error removing reading', { error });
      res.status(500).json({ success: false, error: 'Failed to remove reading' });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step7/regenerate-modules
 * Body: { moduleIds: string[] }
 *
 * Rewrite the assessments for specific modules, leaving the rest alone. Needed when a
 * module's outcomes change, and to fill in modules a cut-short Step 7 run never reached.
 */
router.post(
  '/:id/step7/regenerate-modules',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const moduleIds: string[] = Array.isArray(req.body?.moduleIds) ? req.body.moduleIds : [];
      if (moduleIds.length === 0) {
        return res
          .status(400)
          .json({ success: false, error: 'moduleIds must be a non-empty array' });
      }

      const result = await workflowService.regenerateStep7Modules(id, moduleIds);
      return res.json({
        success: true,
        data: result,
        message: `Regenerated assessments for ${result.regenerated.length} module(s).`,
      });
    } catch (error) {
      loggingService.error('Error regenerating Step 7 modules', { error });
      return res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Failed to regenerate assessments',
      });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step7/recompute
 *
 * Recompute Step 7's weightings, Bloom report and validation flags from the assessments
 * already stored. No model calls, no content changes.
 *
 * Needed because those fields are derived but were only ever written at the end of a
 * generation run: a run that saved its modules and then failed on the final write left the
 * content correct and every derived field stale, with no way to repair the arithmetic short
 * of regenerating content that was already right.
 */
router.post('/:id/step7/recompute', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const workflow = await CurriculumWorkflow.findById(req.params.id);
    if (!workflow || !workflow.step7) {
      return res.status(404).json({ success: false, error: 'Workflow or Step 7 not found' });
    }
    const result = await workflowService.recomputeStep7Derived(workflow);
    return res.json({
      success: true,
      data: result,
      message: `Recomputed weightings and validation across ${result.assessments} assessment(s).`,
    });
  } catch (error) {
    loggingService.error('Error recomputing Step 7 derived fields', { error });
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to recompute Step 7',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/step6/fill-missing
 *
 * Generate reading lists for modules that have none, leaving every existing list alone.
 *
 * A module whose generation failed used to disappear without trace, and the only remedy was
 * to regenerate the whole step - rewriting dozens of good reading lists to recover one, at
 * the cost of a full run. This fills only the gaps.
 */
router.post(
  '/:id/step6/fill-missing',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const result = await workflowService.generateMissingStep6Modules(id);

      res.json({
        success: true,
        data: result,
        message:
          result.repaired.length > 0
            ? `Generated reading lists for ${result.repaired.length} module(s).`
            : 'Every module already has a reading list.',
      });
    } catch (error) {
      loggingService.error('Error filling missing Step 6 modules', { error });
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Failed to fill missing modules',
      });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step6/approve
 * Approve Step 6 and advance to Step 7
 */
router.post('/:id/step6/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const workflow = await CurriculumWorkflow.findById(req.params.id);

    if (!workflow || !workflow.step6) {
      return res.status(404).json({ success: false, error: 'Workflow or Step 6 not found' });
    }

    // Failed checks block approval unless a reason is given (services/approvalChecks).
    const decision = approvalDecision(failedChecks(6, workflow.step6), req.body?.overrideReason);
    if (!decision.allowed) {
      return res.status(409).json({
        success: false,
        code: 'OVERRIDE_REQUIRED',
        error: 'Step 6 did not pass its checks. Fix them and regenerate, or approve with a reason.',
        details: decision.issues,
      });
    }
    if (decision.override) {
      (workflow.step6 as any).approvalOverride = {
        ...decision.override,
        by: userId,
        at: new Date(),
      };
      workflow.markModified('step6');
      loggingService.warn('Step 6 approved over failed checks', {
        workflowId: req.params.id,
        issues: decision.override.issues.length,
      });
    }

    workflow.step6.approvedAt = new Date();
    workflow.step6.approvedBy = userId;

    await workflow.advanceStep(6);

    res.json({
      success: true,
      data: { currentStep: workflow.currentStep, status: workflow.status },
      message: 'Step 6 approved. Now at Step 7: Auto-Gradable Assessments.',
    });
  } catch (error) {
    loggingService.error('Error approving Step 6', { error });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to approve Step 6',
    });
  }
});

// ============================================================================
// STEP 7: AUTO-GRADABLE ASSESSMENTS (MCQ-FIRST)
// ============================================================================

/**
 * POST /api/v3/workflow/:id/step7
 * Submit Step 7: Comprehensive Assessment Generation (Assessment Generator Contract)
 */
router.post('/:id/step7', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    // Snapshot the current version so this regeneration can be undone.
    await snapshotStep(req.params.id, 7);
    const { id } = req.params;
    const userId = (req as any).user?.id || (req as any).user?.userId;

    // Extract user preferences from request body with defaults
    const userPreferences = {
      assessmentStructure: req.body.assessmentStructure || 'both_formative_and_summative',
      assessmentBalance: req.body.assessmentBalance || 'blended_mix',
      certificationStyles: req.body.certificationStyles || ['None'],
      academicTypes: req.body.academicTypes || ['None'],
      summativeFormat: req.body.summativeFormat || 'mixed_format',
      userDefinedSummativeDescription: req.body.userDefinedSummativeDescription,
      formativeTypesPerUnit: req.body.formativeTypesPerUnit || [...DEFAULT_FORMATIVE_TYPES],
      formativePerModule: Number(req.body.formativePerModule) || 2,
      weightages: {
        formative: req.body.weightages?.formative ? Number(req.body.weightages.formative) : 30,
        summative: req.body.weightages?.summative ? Number(req.body.weightages.summative) : 70,
      },
      assessmentMappingStrategy: 'hybrid',
      higherOrderPloPolicy: req.body.higherOrderPloPolicy || 'yes',
      higherOrderPloRules: req.body.higherOrderPloRules,
      useRealWorldScenarios: req.body.useRealWorldScenarios !== false,
      alignToWorkplacePerformance: req.body.alignToWorkplacePerformance !== false,
      integratedRealWorldSummative: req.body.integratedRealWorldSummative !== false,
      generateSampleQuestions: true,
      targetMarket:
        typeof req.body.targetMarket === 'string' ? req.body.targetMarket.trim() : undefined,
    };

    // Validation stays synchronous
    if (
      isNaN(userPreferences.formativePerModule) ||
      userPreferences.formativePerModule < 1 ||
      userPreferences.formativePerModule > 5
    ) {
      return res.status(400).json({
        success: false,
        error: 'Formative assessments per module must be between 1 and 5',
      });
    }

    if (userPreferences.assessmentStructure === 'both_formative_and_summative') {
      const totalWeight =
        (userPreferences.weightages.formative || 0) + (userPreferences.weightages.summative || 0);
      if (Math.abs(totalWeight - 100) > 0.1) {
        return res.status(400).json({
          success: false,
          error: 'Formative and summative weightages must sum to 100%',
        });
      }
    }

    if (stepQueue) {
      const existingStatus = await getStepJobStatus(7, id);
      // A job whose worker died — a deploy, a restart — stays "active" in Bull until the
      // stalled sweep notices, which can take twenty minutes. Until then this guard told the
      // author the step was already running and the Regenerate button did nothing at all.
      const abandoned = await isStepJobAbandoned(7, id);
      if (
        !abandoned &&
        existingStatus &&
        ['waiting', 'active', 'delayed'].includes(existingStatus.state)
      ) {
        return res.status(202).json({
          success: true,
          data: { jobId: existingStatus.jobId, status: existingStatus.state, stepNumber: 7 },
          message: 'Step 7 generation already in progress.',
        });
      }

      await removeStepJob(7, id);
      const job = await addStepJob(7, id, userId, userPreferences);
      if (!job) {
        return res.status(500).json({ success: false, error: 'Failed to queue job' });
      }

      return res.status(202).json({
        success: true,
        data: { jobId: job.id, status: 'queued', stepNumber: 7 },
        message: 'Step 7 generation queued. Poll status endpoint for updates.',
      });
    }

    // Fallback: synchronous processing
    loggingService.info('Starting Step 7 comprehensive assessment generation', {
      workflowId: id,
      structure: userPreferences.assessmentStructure,
      formativePerModule: userPreferences.formativePerModule,
    });

    const workflow = await workflowService.processStep7(id, userPreferences);

    res.json({
      success: true,
      data: {
        step7: workflow.step7,
        currentStep: workflow.currentStep,
        status: workflow.status,
        summary: {
          formativeCount: workflow.step7?.formativeAssessments?.length || 0,
          summativeCount: workflow.step7?.summativeAssessments?.length || 0,
          sampleQuestionsTotal:
            (workflow.step7?.sampleQuestions?.mcq?.length || 0) +
            (workflow.step7?.sampleQuestions?.sjt?.length || 0) +
            (workflow.step7?.sampleQuestions?.caseQuestions?.length || 0) +
            (workflow.step7?.sampleQuestions?.essayPrompts?.length || 0) +
            (workflow.step7?.sampleQuestions?.practicalTasks?.length || 0),
        },
      },
      message:
        'Step 7 complete. Comprehensive assessments generated. Ready for Step 8: Case Studies.',
    });
  } catch (error) {
    loggingService.error('Error processing Step 7', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to process Step 7',
      details: error instanceof Error ? error.stack : undefined,
    });
  }
});

/**
 * DELETE /api/v3/workflow/:id/step7
 * Clear Step 7 data to allow regeneration
 */
/**
 * POST /api/v3/workflow/:id/step7/stop
 * Ask a running Step 7 generation to stop. The run checks between model calls, so it ends
 * when the call in progress returns; nothing from it is saved (services/stepStop).
 */
router.post('/:id/step7/stop', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (stepQueue) {
      const job = await getStepJobStatus(7, id);
      if (!job || !['waiting', 'active', 'delayed'].includes(job.state)) {
        return res.status(409).json({ success: false, error: 'Step 7 is not running.' });
      }
    }
    const user = (req as any).user;
    const result = await CurriculumWorkflow.updateOne(
      { _id: id, 'stepProgress.step': 7 },
      {
        $set: {
          'stepProgress.$.stopRequestedAt': new Date(),
          'stepProgress.$.stopRequestedBy': String(user?.email || user?.id || user?.userId || ''),
        },
      }
    );
    if (!result.matchedCount) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    res.status(202).json({
      success: true,
      message:
        'Stopping Step 7. It ends when the model call in progress returns, usually within a few minutes. Nothing from this run will be saved.',
    });
  } catch (error) {
    loggingService.error('Error stopping Step 7', { error, workflowId: req.params.id });
    res.status(500).json({ success: false, error: 'Could not stop Step 7' });
  }
});

router.delete('/:id/step7', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const workflow = await CurriculumWorkflow.findById(req.params.id);

    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    if (!workflow.step7) {
      return res.status(404).json({ success: false, error: 'Step 7 not found' });
    }

    // Clear Step 7 data
    workflow.step7 = {
      userPreferences: {
        assessmentStructure: 'both_formative_and_summative',
        assessmentBalance: 'blended_mix',
        certificationStyles: ['None'],
        academicTypes: ['None'],
        summativeFormat: 'mixed_format',
        formativeTypesPerUnit: [...DEFAULT_FORMATIVE_TYPES],
        formativePerModule: 2,
        weightages: { formative: 30, summative: 70 },
        assessmentMappingStrategy: 'hybrid',
        higherOrderPloPolicy: 'yes',
        useRealWorldScenarios: true,
        alignToWorkplacePerformance: true,
        integratedRealWorldSummative: true,
        generateSampleQuestions: true,
      },
      formativeAssessments: [],
      summativeAssessments: [],
      sampleQuestions: {
        mcq: [],
        sjt: [],
        caseQuestions: [],
        essayPrompts: [],
        practicalTasks: [],
      },
      lmsPackages: {},
      validation: {
        allFormativesMapped: false,
        allSummativesMapped: false,
        weightsSum100: false,
        sufficientSampleQuestions: false,
        plosCovered: false,
      },
      generatedAt: new Date(),
    };

    // Reset step progress
    const step7Progress = workflow.stepProgress.find((p) => p.step === 7);
    if (step7Progress) {
      step7Progress.status = 'pending';
      step7Progress.completedAt = undefined;
    }

    // Don't change currentStep or status - keep user at Step 7
    await workflow.save();

    loggingService.info('Step 7 data cleared for regeneration', { workflowId: req.params.id });

    res.json({
      success: true,
      message: 'Step 7 data cleared. You can now regenerate.',
    });
  } catch (error) {
    loggingService.error('Error clearing Step 7', { error });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to clear Step 7',
    });
  }
});

/**
 * GET /api/v3/workflow/:id/step7/debug
 * Debug endpoint to check Step 7 data in database
 */
router.get('/:id/step7/debug', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const workflow = await CurriculumWorkflow.findById(req.params.id);

    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    res.json({
      success: true,
      debug: {
        step7Exists: !!workflow.step7,
        formativeCount: workflow.step7?.formativeAssessments?.length || 0,
        summativeCount: workflow.step7?.summativeAssessments?.length || 0,
        sampleQuestions: {
          mcq: workflow.step7?.sampleQuestions?.mcq?.length || 0,
          sjt: workflow.step7?.sampleQuestions?.sjt?.length || 0,
          caseQuestions: workflow.step7?.sampleQuestions?.caseQuestions?.length || 0,
          essayPrompts: workflow.step7?.sampleQuestions?.essayPrompts?.length || 0,
          practicalTasks: workflow.step7?.sampleQuestions?.practicalTasks?.length || 0,
        },
        validation: workflow.step7?.validation,
        currentStep: workflow.currentStep,
        status: workflow.status,
      },
    });
  } catch (error) {
    loggingService.error('Error debugging Step 7', { error });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to debug Step 7',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/step7/approve
 * Approve Step 7 and advance to Step 8
 */
router.post('/:id/step7/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const workflow = await CurriculumWorkflow.findById(req.params.id);

    if (!workflow || !workflow.step7) {
      return res.status(404).json({ success: false, error: 'Workflow or Step 7 not found' });
    }

    // Step 7 is the auto-gradable step. When too few of its formative questions are machine-
    // markable, or no multiple-choice sample exists, approval needs a reason (approvalChecks).
    // The flags are recomputed from the stored assessments so a run saved before they existed
    // is held to them too.
    const step7Checked = {
      ...(workflow.step7 as any),
      validation: step7ValidationOf(workflow as any) || workflow.step7.validation,
    };
    const decision = approvalDecision(failedChecks(7, step7Checked), req.body?.overrideReason);
    if (!decision.allowed) {
      return res.status(409).json({
        success: false,
        code: 'OVERRIDE_REQUIRED',
        error: 'Step 7 did not pass its checks. Fix them and regenerate, or approve with a reason.',
        details: decision.issues,
      });
    }
    if (decision.override) {
      (workflow.step7 as any).approvalOverride = {
        ...decision.override,
        by: userId,
        at: new Date(),
      };
      workflow.markModified('step7');
      loggingService.warn('Step 7 approved over failed checks', {
        workflowId: req.params.id,
        issues: decision.override.issues.length,
      });
    }

    // The remaining validation flags are informational and do not block approval.
    const warnings: string[] = [];
    if (!workflow.step7.validation?.plosCovered) {
      warnings.push('Some PLOs may not be fully covered');
      loggingService.warn('Step 7 approved with validation warnings', {
        workflowId: req.params.id,
        validation: workflow.step7.validation,
      });
    }

    workflow.step7.approvedAt = new Date();
    workflow.step7.approvedBy = userId;

    await workflow.advanceStep(7);

    res.json({
      success: true,
      data: { currentStep: workflow.currentStep, status: workflow.status },
      message: 'Step 7 approved. Now at Step 8: Case Studies.',
      warnings,
    });
  } catch (error) {
    loggingService.error('Error approving Step 7', { error });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to approve Step 7',
    });
  }
});

/**
 * PUT /api/v3/workflow/:id/step7/formative/:assessmentId
 * Edit a specific formative assessment
 */
router.put(
  '/:id/step7/formative/:assessmentId',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, assessmentId } = req.params;
      const {
        title,
        assessmentType,
        description,
        instructions,
        alignedPLOs,
        alignedMLOs,
        assessmentCriteria,
        maxMarks,
        questions,
        feedbackGuidance,
        discussionPrompts,
        selfCheckCriteria,
      } = req.body;

      loggingService.info('Updating formative assessment', { workflowId: id, assessmentId, title });

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !workflow.step7) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 7 not found' });
      }

      // Find the formative assessment in the formativeAssessments array
      const assessment = workflow.step7.formativeAssessments?.find(
        (a: any) => a.id === assessmentId
      );
      if (!assessment) {
        return res.status(404).json({ success: false, error: 'Formative assessment not found' });
      }

      // Update assessment fields
      if (title !== undefined) assessment.title = title;
      if (assessmentType !== undefined) assessment.assessmentType = assessmentType;
      if (description !== undefined) assessment.description = description;
      if (instructions !== undefined) assessment.instructions = instructions;
      if (alignedPLOs !== undefined) assessment.alignedPLOs = alignedPLOs;
      if (alignedMLOs !== undefined) assessment.alignedMLOs = alignedMLOs;
      if (assessmentCriteria !== undefined) assessment.assessmentCriteria = assessmentCriteria;
      if (questions !== undefined) assessment.questions = questions;

      // An ungraded activity cannot acquire a mark total by being edited. The field was
      // accepted unconditionally and persisted, while both the export and the screen then
      // ignored it — a number the author had typed, saved, and never saw again.
      const isUngradedActivity =
        (assessment as any).purpose === 'formative' || (assessment as any).graded === false;
      if (maxMarks !== undefined) {
        if (isUngradedActivity) {
          return res.status(400).json({
            success: false,
            error:
              'This is an ungraded formative activity, so it carries no marks. Change its purpose to a module summative first if it should be graded.',
          });
        }
        assessment.maxMarks = maxMarks;
      }

      // The fields an ungraded activity is actually made of had no way to be edited at all.
      if (feedbackGuidance !== undefined) (assessment as any).feedbackGuidance = feedbackGuidance;
      if (discussionPrompts !== undefined)
        (assessment as any).discussionPrompts = discussionPrompts;
      if (selfCheckCriteria !== undefined)
        (assessment as any).selfCheckCriteria = selfCheckCriteria;

      // Mark as modified and save. step7 is a Mixed field — mark the nested
      // array path too (matches the proven pattern in workflowService) so the
      // edit reliably persists across repeated edits.
      workflow.markModified('step7.formativeAssessments');
      workflow.markModified('step7');
      await workflow.save();

      loggingService.info('Formative assessment updated successfully', {
        assessmentId,
        assessment,
      });

      res.json({
        success: true,
        data: assessment,
        message: 'Formative assessment updated successfully',
      });
    } catch (error) {
      loggingService.error('Error updating formative assessment', { error });
      res.status(500).json({
        success: false,
        error: 'Failed to update formative assessment',
      });
    }
  }
);

/**
 * PUT /api/v3/workflow/:id/step7/summative/:assessmentId
 * Edit a specific summative assessment
 */
router.put(
  '/:id/step7/summative/:assessmentId',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, assessmentId } = req.params;
      const { title, format, overview, alignmentTable, components, markingModel } = req.body;

      loggingService.info('Updating summative assessment', { workflowId: id, assessmentId, title });

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !workflow.step7) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 7 not found' });
      }

      // Find the summative assessment in the summativeAssessments array
      const assessment = workflow.step7.summativeAssessments?.find(
        (a: any) => a.id === assessmentId
      );
      if (!assessment) {
        return res.status(404).json({ success: false, error: 'Summative assessment not found' });
      }

      // Update assessment fields
      if (title !== undefined) assessment.title = title;
      if (format !== undefined) assessment.format = format;
      if (overview !== undefined) assessment.overview = overview;
      if (alignmentTable !== undefined) assessment.alignmentTable = alignmentTable;
      if (components !== undefined) assessment.components = components;
      if (markingModel !== undefined) assessment.markingModel = markingModel;

      // Mark as modified and save. step7 is a Mixed field — mark the nested
      // array path too (matches the proven pattern in workflowService) so the
      // edit reliably persists across repeated edits.
      workflow.markModified('step7.summativeAssessments');
      workflow.markModified('step7');
      await workflow.save();

      loggingService.info('Summative assessment updated successfully', {
        assessmentId,
        assessment,
      });

      res.json({
        success: true,
        data: assessment,
        message: 'Summative assessment updated successfully',
      });
    } catch (error) {
      loggingService.error('Error updating summative assessment', { error });
      res.status(500).json({
        success: false,
        error: 'Failed to update summative assessment',
      });
    }
  }
);

// ============================================================================
// STEP 8: CASE STUDIES
// ============================================================================

/**
 * POST /api/v3/workflow/:id/step8
 * Submit Step 8: Generate Case Studies
 */
router.post('/:id/step8', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    // Snapshot the current version so this regeneration can be undone.
    await snapshotStep(req.params.id, 8);
    const { id } = req.params;
    const userId = (req as any).user?.id || (req as any).user?.userId;

    if (stepQueue) {
      const existingStatus = await getStepJobStatus(8, id);
      // A job whose worker died — a deploy, a restart — stays "active" in Bull until the
      // stalled sweep notices, which can take twenty minutes. Until then this guard told the
      // author the step was already running and the Regenerate button did nothing at all.
      const abandoned = await isStepJobAbandoned(8, id);
      if (
        !abandoned &&
        existingStatus &&
        ['waiting', 'active', 'delayed'].includes(existingStatus.state)
      ) {
        return res.status(202).json({
          success: true,
          data: { jobId: existingStatus.jobId, status: existingStatus.state, stepNumber: 8 },
          message: 'Step 8 generation already in progress.',
        });
      }

      await removeStepJob(8, id);
      const job = await addStepJob(8, id, userId);
      if (!job) {
        return res.status(500).json({ success: false, error: 'Failed to queue job' });
      }

      return res.status(202).json({
        success: true,
        data: { jobId: job.id, status: 'queued', stepNumber: 8 },
        message: 'Step 8 generation queued. Poll status endpoint for updates.',
      });
    }

    const workflow = await workflowService.processStep8(id);

    res.json({
      success: true,
      data: {
        step8: workflow.step8,
        currentStep: workflow.currentStep,
        status: workflow.status,
      },
      message: 'Step 8 complete. Case studies generated. Ready for Step 9: Glossary.',
    });
  } catch (error) {
    loggingService.error('Error processing Step 8', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to process Step 8',
    });
  }
});

/**
 * PUT /api/v3/workflow/:id/step8/case/:caseId
 * Edit a specific case study
 */
router.put(
  '/:id/step8/case/:caseId',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, caseId } = req.params;
      const {
        title,
        caseType,
        difficulty,
        scenario,
        organizationalContext,
        backgroundInformation,
        challengeDescription,
        industryContext,
        brandName,
        linkedMLOs,
        suggestedTiming,
        estimatedDuration,
        learningApplication,
        suggestedApproach,
        discussionPrompts,
        ethicsCompliant,
        noPII,
      } = req.body;

      loggingService.info('Updating case study', { workflowId: id, caseId, title });

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !workflow.step8) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 8 not found' });
      }

      // Find the case study in the caseStudies array
      const caseStudy = workflow.step8.caseStudies?.find((cs: any) => cs.id === caseId);
      if (!caseStudy) {
        return res.status(404).json({ success: false, error: 'Case study not found' });
      }

      // Update case study fields
      if (title !== undefined) caseStudy.title = title;
      if (caseType !== undefined) caseStudy.caseType = caseType;
      if (difficulty !== undefined) caseStudy.difficulty = difficulty;
      if (scenario !== undefined) {
        caseStudy.scenario = scenario;
        // Recalculate word count
        caseStudy.wordCount = scenario.split(/\s+/).filter(Boolean).length;
      }
      if (organizationalContext !== undefined)
        caseStudy.organizationalContext = organizationalContext;
      if (backgroundInformation !== undefined)
        caseStudy.backgroundInformation = backgroundInformation;
      if (challengeDescription !== undefined) caseStudy.challengeDescription = challengeDescription;
      if (industryContext !== undefined) caseStudy.industryContext = industryContext;
      if (brandName !== undefined) caseStudy.brandName = brandName;
      if (linkedMLOs !== undefined) caseStudy.linkedMLOs = linkedMLOs;
      if (suggestedTiming !== undefined) caseStudy.suggestedTiming = suggestedTiming;
      if (estimatedDuration !== undefined) caseStudy.estimatedDuration = estimatedDuration;
      if (learningApplication !== undefined) caseStudy.learningApplication = learningApplication;
      if (suggestedApproach !== undefined) caseStudy.suggestedApproach = suggestedApproach;
      if (discussionPrompts !== undefined) caseStudy.discussionPrompts = discussionPrompts;
      if (ethicsCompliant !== undefined) caseStudy.ethicsCompliant = ethicsCompliant;
      if (noPII !== undefined) caseStudy.noPII = noPII;

      // Mark as modified and save
      workflow.markModified('step8');
      await workflow.save();

      loggingService.info('Case study updated successfully', { caseId, caseStudy });

      res.json({
        success: true,
        data: caseStudy,
        message: 'Case study updated successfully',
      });
    } catch (error) {
      loggingService.error('Error updating case study', { error });
      res.status(500).json({
        success: false,
        error: 'Failed to update case study',
      });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step8/approve
 * Approve Step 8 and advance to Step 9
 */
router.post('/:id/step8/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const workflow = await CurriculumWorkflow.findById(req.params.id);

    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    // Case studies are complete only when they exist, or when the author records that the
    // programme does not require them. See step8Approval.
    const markedNotRequired = req.body?.notRequired === true;
    const blocker = step8ApprovalBlocker(workflow.step8 as any, markedNotRequired);
    if (blocker) {
      return res.status(400).json({ success: false, error: blocker.message, code: blocker.code });
    }

    if (!workflow.step8) {
      // Recorded as not required before any generation ran: there is nothing to approve but
      // the author's decision, which is what the empty step below holds.
      (workflow as { step8?: unknown }).step8 = { caseStudies: [] };
    }
    if (markedNotRequired && !(workflow.step8.caseStudies || []).length) {
      // step8 is a Mixed path; its TypeScript interface has drifted from what is stored.
      (workflow.step8 as { notRequired?: { by?: string; at: Date } }).notRequired = {
        by: userId,
        at: new Date(),
      };
    }
    if (heldForReason(workflow, 8, req, res)) return;
    workflow.step8.approvedAt = new Date();
    workflow.step8.approvedBy = userId;
    workflow.markModified('step8');

    await workflow.advanceStep(8);

    res.json({
      success: true,
      data: { currentStep: workflow.currentStep, status: workflow.status },
      message: 'Step 8 approved. Now at Step 9: Glossary (Auto-Generated).',
    });
  } catch (error) {
    loggingService.error('Error approving Step 8', { error });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to approve Step 8',
    });
  }
});

// ============================================================================
// STEP 9: GLOSSARY (AUTO-GENERATED)
// ============================================================================

/**
 * POST /api/v3/workflow/:id/step9
 * Submit Step 9: Generate Glossary (Automatic - No SME Input)
 */
router.post('/:id/step9', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    // Snapshot the current version so this regeneration can be undone.
    await snapshotStep(req.params.id, 9);
    const { id } = req.params;
    const userId = (req as any).user?.id || (req as any).user?.userId;

    // If queue is available, use background processing
    if (stepQueue) {
      // Check for already-running job
      const existingStatus = await getStepJobStatus(9, id);
      // A job whose worker died — a deploy, a restart — stays "active" in Bull until the
      // stalled sweep notices, which can take twenty minutes. Until then this guard told the
      // author the step was already running and the Regenerate button did nothing at all.
      const abandoned = await isStepJobAbandoned(9, id);
      if (
        !abandoned &&
        existingStatus &&
        ['waiting', 'active', 'delayed'].includes(existingStatus.state)
      ) {
        return res.status(202).json({
          success: true,
          data: { jobId: existingStatus.jobId, status: existingStatus.state, stepNumber: 9 },
          message: 'Step 9 generation already in progress.',
        });
      }

      // Remove old completed/failed job to allow re-submission
      await removeStepJob(9, id);

      const job = await addStepJob(9, id, userId);
      if (!job) {
        return res.status(500).json({ success: false, error: 'Failed to queue job' });
      }

      return res.status(202).json({
        success: true,
        data: { jobId: job.id, status: 'queued', stepNumber: 9 },
        message: 'Step 9 generation queued. Poll status endpoint for updates.',
      });
    }

    // Fallback: synchronous processing (local dev without Redis)
    const workflow = await workflowService.processStep9(id);

    res.json({
      success: true,
      data: {
        step9: workflow.step9,
        currentStep: workflow.currentStep,
        status: workflow.status,
        totalTerms: workflow.step9?.totalTerms,
      },
      message: 'Step 9 complete. Glossary auto-generated. Workflow complete!',
    });
  } catch (error) {
    loggingService.error('Error processing Step 9', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to process Step 9',
    });
  }
});

/**
 * PUT /api/v3/workflow/:id/step9/term/:termId
 * Edit a specific glossary term
 */
router.put(
  '/:id/step9/term/:termId',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, termId } = req.params;
      const {
        term,
        definition,
        exampleSentence,
        technicalNote,
        relatedTerms,
        broaderTerms,
        narrowerTerms,
        synonyms,
        isAcronym,
        acronymExpansion,
        category,
        priority,
        usedInAssessment,
      } = req.body;

      loggingService.info('Updating glossary term', { workflowId: id, termId, term });

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !workflow.step9) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 9 not found' });
      }

      // Find the term in the terms array
      const glossaryTerm = workflow.step9.terms?.find((t: any) => t.id === termId);
      if (!glossaryTerm) {
        return res.status(404).json({ success: false, error: 'Glossary term not found' });
      }

      // Update term fields
      if (term !== undefined) glossaryTerm.term = term;
      if (definition !== undefined) {
        glossaryTerm.definition = definition;
        // Recalculate word count
        glossaryTerm.wordCount = definition.split(/\s+/).filter(Boolean).length;
      }
      if (exampleSentence !== undefined) glossaryTerm.exampleSentence = exampleSentence;
      if (technicalNote !== undefined) glossaryTerm.technicalNote = technicalNote;
      if (relatedTerms !== undefined) glossaryTerm.relatedTerms = relatedTerms;
      if (broaderTerms !== undefined) glossaryTerm.broaderTerms = broaderTerms;
      if (narrowerTerms !== undefined) glossaryTerm.narrowerTerms = narrowerTerms;
      if (synonyms !== undefined) glossaryTerm.synonyms = synonyms;
      if (isAcronym !== undefined) glossaryTerm.isAcronym = isAcronym;
      if (acronymExpansion !== undefined) glossaryTerm.acronymExpansion = acronymExpansion;
      if (category !== undefined) glossaryTerm.category = category;
      if (priority !== undefined) glossaryTerm.priority = priority;
      if (usedInAssessment !== undefined) glossaryTerm.usedInAssessment = usedInAssessment;

      // Mark as modified and save
      workflow.markModified('step9');
      await workflow.save();

      loggingService.info('Glossary term updated successfully', { termId, glossaryTerm });

      res.json({
        success: true,
        data: glossaryTerm,
        message: 'Glossary term updated successfully',
      });
    } catch (error) {
      loggingService.error('Error updating glossary term', { error });
      res.status(500).json({
        success: false,
        error: 'Failed to update glossary term',
      });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step9/approve
 * Approve Step 9 and advance to Step 10
 */
router.post('/:id/step9/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const workflow = await CurriculumWorkflow.findById(req.params.id);

    if (!workflow || !workflow.step9) {
      return res.status(404).json({ success: false, error: 'Workflow or Step 9 not found' });
    }

    if (!workflow.step9.terms || workflow.step9.terms.length < 10) {
      return res.status(400).json({
        success: false,
        error: 'At least 10 glossary terms are required',
      });
    }

    if (heldForReason(workflow, 9, req, res)) return;
    workflow.step9.approvedAt = new Date();
    workflow.step9.approvedBy = userId;

    await workflow.advanceStep(9);

    res.json({
      success: true,
      data: { currentStep: workflow.currentStep, status: workflow.status },
      message: 'Step 9 approved. Now at Step 10: Lesson Plans & PPT Generation.',
    });
  } catch (error) {
    loggingService.error('Error approving Step 9', { error });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to approve Step 9',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/step10
 * Submit Step 10: Generate Lesson Plans and PPT Decks
 * This endpoint queues the generation as a background job
 */
router.post('/:id/step10', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = (req as any).user?.id || (req as any).user?.userId;

    // Snapshot the current lesson plans so this regeneration can be undone.
    await snapshotStep(id, 10);

    loggingService.info('Step 10 generation requested', { workflowId: id });

    // Validate workflow exists and step 9 is complete AND approved
    const existingWorkflow = await CurriculumWorkflow.findById(id);
    if (!existingWorkflow) {
      return res.status(404).json({
        success: false,
        error: 'Workflow not found',
      });
    }

    if (!existingWorkflow.step9) {
      return res.status(400).json({
        success: false,
        error: 'Step 9 must be completed before generating lesson plans',
      });
    }

    // Drift-tolerant Step 9 done check — see services/stepGating.ts.
    if (!isStepDone(existingWorkflow, 9)) {
      return res.status(400).json({
        success: false,
        error: 'Step 9 must be approved before proceeding to Step 10. Please approve Step 9 first.',
      });
    }

    // Import queue functions
    const { queueAllRemainingModules, getAllStep10Jobs, step10Queue } = await import(
      '../queues/step10Queue'
    );

    // Check if Redis/queue is available
    if (!step10Queue) {
      // Fallback to incremental synchronous generation if queue is not available
      loggingService.warn('Step 10 queue not available, using incremental synchronous generation', {
        workflowId: id,
      });

      const existingModules = step10CompletedIds(existingWorkflow).size;
      const totalModules = new Set((existingWorkflow.step4?.modules || []).map((m: any) => m.id))
        .size;

      // Check if already complete
      if (existingModules >= totalModules) {
        return res.json({
          success: true,
          data: existingWorkflow.step10,
          message: 'All modules already generated',
        });
      }

      // Generate the next module only (with immediate response and background processing)
      loggingService.info('Starting Step 10 next module generation', {
        workflowId: id,
        moduleNumber: existingModules + 1,
        totalModules,
      });

      // Start generation in background (don't await)
      workflowService
        .processStep10NextModule(id)
        .then((result) => {
          loggingService.info('Step 10 module generation completed successfully', {
            workflowId: id,
            modulesGenerated: step10CompletedIds(result).size,
            totalModules,
            moduleJustCompleted: existingModules + 1,
          });
        })
        .catch((err) => {
          loggingService.error('Step 10 module generation failed in background', {
            workflowId: id,
            moduleNumber: existingModules + 1,
            totalModules,
            error: err instanceof Error ? err.message : String(err),
            stack: err instanceof Error ? err.stack : undefined,
          });
        });

      // Return immediately with status
      return res.json({
        success: true,
        data: {
          modulesGenerated: existingModules,
          totalModules,
          allComplete: false,
          generationStarted: true,
          message:
            'Generation started in background. Refresh the page in 2-3 minutes to see progress.',
        },
        message: `Module ${existingModules + 1}/${totalModules} generation started. This will take 2-5 minutes. Refresh the page to see progress.`,
      });
    }

    // Check if there are already jobs running
    const existingJobs = await getAllStep10Jobs(id);
    const activeJobs = existingJobs.filter(
      (job) => job && ['waiting', 'active', 'delayed'].includes(job.getState() as any)
    );

    if (activeJobs.length > 0) {
      return res.json({
        success: true,
        data: {
          message: 'Generation already in progress',
          jobsQueued: activeJobs.length,
          modulesGenerated: step10CompletedIds(existingWorkflow).size,
          totalModules: new Set((existingWorkflow.step4?.modules || []).map((m: any) => m.id)).size,
        },
        message: 'Step 10 generation is already in progress. Check status for updates.',
      });
    }

    // Queue the remaining modules
    const jobs = await queueAllRemainingModules(id, userId);

    const modulesGenerated = step10CompletedIds(existingWorkflow).size;
    const totalModules = new Set((existingWorkflow.step4?.modules || []).map((m: any) => m.id))
      .size;

    loggingService.info('Step 10 jobs queued', {
      workflowId: id,
      jobsQueued: jobs.length,
      modulesGenerated,
      totalModules,
    });

    res.json({
      success: true,
      data: {
        jobsQueued: jobs.length,
        modulesGenerated,
        totalModules,
        estimatedTimeMinutes: (totalModules - modulesGenerated) * 15,
      },
      message: `Step 10 generation started. ${totalModules - modulesGenerated} module(s) will be generated in the background.`,
    });
  } catch (error) {
    loggingService.error('Error queueing Step 10', {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      workflowId: req.params.id,
    });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to queue Step 10 generation',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/step10/next-module
 * Generate the next module in Step 10 (one module at a time)
 * This endpoint generates only the next incomplete module, saves it, and returns immediately
 */
router.post(
  '/:id/step10/next-module',
  validateJWT,
  loadUser,
  extendTimeout(600000), // 10 minutes for a single module
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;

      loggingService.info('Step 10 next module generation requested', { workflowId: id });

      // Get workflow
      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow) {
        return res.status(404).json({
          success: false,
          error: 'Workflow not found',
        });
      }

      if (!workflow.step9 || !isStepDone(workflow, 9)) {
        return res.status(400).json({
          success: false,
          error: 'Step 9 must be completed before generating lesson plans',
        });
      }

      // Check how many modules are already generated
      const nmCompletedIds = step10CompletedIds(workflow);
      const existingModules = nmCompletedIds.size;
      const totalModules = new Set((workflow.step4?.modules || []).map((m: any) => m.id)).size;

      if (existingModules >= totalModules) {
        return res.json({
          success: true,
          data: {
            step10: workflow.step10,
            currentStep: workflow.currentStep,
            status: workflow.status,
            allModulesComplete: true,
          },
          message: 'All modules already generated!',
        });
      }

      loggingService.info('Generating next module', {
        workflowId: id,
        moduleNumber: existingModules + 1,
        totalModules,
      });

      // Generate the next module
      const updatedWorkflow = await workflowService.processStep10NextModule(id);

      const newModulesCount = step10CompletedIds(updatedWorkflow).size;
      const allComplete = newModulesCount >= totalModules;

      loggingService.info('Next module generation complete', {
        workflowId: id,
        modulesGenerated: newModulesCount,
        totalModules,
        allComplete,
      });

      res.json({
        success: true,
        data: {
          step10: updatedWorkflow.step10,
          currentStep: updatedWorkflow.currentStep,
          status: updatedWorkflow.status,
          modulesGenerated: newModulesCount,
          totalModules,
          allModulesComplete: allComplete,
        },
        message: allComplete
          ? 'All modules complete!'
          : `Module ${newModulesCount}/${totalModules} generated successfully`,
      });
    } catch (error) {
      loggingService.error('Error generating next module', {
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
        workflowId: req.params.id,
      });
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Failed to generate next module',
      });
    }
  }
);

/**
 * GET /api/v3/workflow/:id/step10/status
 * Get Step 10 generation status (job queue status)
 */
router.get('/:id/step10/status', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    // Get workflow
    const workflow = await CurriculumWorkflow.findById(id);
    if (!workflow) {
      return res.status(404).json({
        success: false,
        error: 'Workflow not found',
      });
    }

    // Import queue functions
    const { getAllStep10Jobs } = await import('../queues/step10Queue');

    // Get all jobs for this workflow
    const jobs = await getAllStep10Jobs(id);

    const jobStatuses = await Promise.all(
      jobs.map(async (job) => {
        const state = await job.getState();
        return {
          jobId: job.id,
          moduleIndex: job.data.moduleIndex,
          state,
          progress: job.progress(),
          attemptsMade: job.attemptsMade,
          processedOn: job.processedOn,
          finishedOn: job.finishedOn,
          failedReason: job.failedReason,
        };
      })
    );

    const modulesGenerated = step10CompletedIds(workflow).size;
    const totalModules = new Set((workflow.step4?.modules || []).map((m: any) => m.id)).size;
    const allComplete = modulesGenerated >= totalModules;

    const activeJobs = jobStatuses.filter((j) =>
      ['waiting', 'active', 'delayed'].includes(j.state)
    );
    const completedJobs = jobStatuses.filter((j) => j.state === 'completed');
    const failedJobs = jobStatuses.filter((j) => j.state === 'failed');

    /**
     * Whether each module's readings can actually reach its lessons.
     *
     * `allComplete` above counts modules, which is exactly the kind of signal that reported
     * success while the reviewed programme had 240 unreachable readings and one outcome with no
     * reading at all. Counts cannot see either, so report the coverage alongside them.
     */
    const { coverageReport } = await import('../services/readingCoverage');
    const readingCoverage = coverageReport(
      (workflow.step4?.modules || []).map((m: any) => ({
        moduleCode: m.code || m.moduleCode || m.id,
        outcomes: m.mlos || m.moduleLearningOutcomes || [],
        readings: (workflow.step6 as any)?.moduleReadings?.[m.id || m.moduleId] || [],
      }))
    );

    res.json({
      success: true,
      data: {
        workflowId: id,
        modulesGenerated,
        totalModules,
        allComplete,
        readingCoverage,
        totalLessons: workflow.step10?.summary?.totalLessons || 0,
        totalContactHours: workflow.step10?.summary?.totalContactHours || 0,
        jobs: {
          total: jobStatuses.length,
          active: activeJobs.length,
          completed: completedJobs.length,
          failed: failedJobs.length,
          details: jobStatuses,
        },
        status: allComplete
          ? 'complete'
          : activeJobs.length > 0
            ? 'in_progress'
            : failedJobs.length > 0
              ? 'failed'
              : 'pending',
      },
    });
  } catch (error) {
    loggingService.error('Error getting Step 10 status', {
      error: error instanceof Error ? error.message : String(error),
      workflowId: req.params.id,
    });
    res.status(500).json({
      success: false,
      error: 'Failed to get Step 10 status',
    });
  }
});

/**
 * GET /api/v3/workflow/:id/step10
 * Retrieve Step 10 data (lesson plans and PPT references)
 */
router.get('/:id/step10', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const workflow = await CurriculumWorkflow.findById(id);
    if (!workflow) {
      return res.status(404).json({
        success: false,
        error: 'Workflow not found',
      });
    }

    if (!workflow.step10) {
      return res.status(404).json({
        success: false,
        error: 'Step 10 data not found. Please generate lesson plans first.',
      });
    }

    res.json({
      success: true,
      data: {
        step10: workflow.step10,
        currentStep: workflow.currentStep,
        status: workflow.status,
      },
    });
  } catch (error) {
    loggingService.error('Error retrieving Step 10', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to retrieve Step 10',
    });
  }
});

/**
 * GET /api/v3/workflow/:id/step10/lesson-index
 *
 * Every lesson's number and title, without the teaching content.
 *
 * The canvas panel lists the whole programme's lessons so a reader can point at one, which
 * is a few hundred short strings. The lesson bodies behind them are around 26MB, and are
 * fetched a module at a time by whatever actually needs to read them.
 */
router.get(
  '/:id/step10/lesson-index',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const index = await loadLessonIndex(req.params.id);
      res.json({ success: true, data: index });
    } catch (error) {
      loggingService.error('Error retrieving Step 10 lesson index', {
        error,
        workflowId: req.params.id,
      });
      res.status(500).json({ success: false, error: 'Failed to retrieve lesson index' });
    }
  }
);

/**
 * GET /api/v3/workflow/:id/step10/module/:moduleId
 *
 * One module's lesson plans, with the lesson bodies.
 *
 * The workflow response carries per-module stubs only — counts, titles and hours. A
 * 46-module programme holds around 26MB of teaching content, which is more than the document
 * it used to live in could hold and more than the screen has any reason to download to show
 * one module. The module list renders from the stubs; this fills in the module being read.
 */
router.get(
  '/:id/step10/module/:moduleId',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, moduleId } = req.params;

      const plan = await loadModulePlan(id, moduleId);
      if (!plan) {
        return res.status(404).json({
          success: false,
          error: 'No lesson plans stored for that module',
        });
      }

      res.json({ success: true, data: plan });
    } catch (error) {
      loggingService.error('Error retrieving module lesson plans', {
        error,
        workflowId: req.params.id,
        moduleId: req.params.moduleId,
      });
      res.status(500).json({
        success: false,
        error: 'Failed to retrieve module lesson plans',
      });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step10/approve
 * Approve Step 10 (Lesson Plans) and advance to Step 11 (PPT Generation)
 */
router.post('/:id/step10/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    loggingService.info('Approving Step 10', { workflowId: id });

    const workflow = await CurriculumWorkflow.findById(id);
    if (!workflow) {
      return res.status(404).json({
        success: false,
        error: 'Workflow not found',
      });
    }

    // Validate Step 10 is complete
    if (!workflow.step10 || !workflow.step10.moduleLessonPlans) {
      return res.status(400).json({
        success: false,
        error: 'Step 10 must be generated before approval',
      });
    }

    const totalModules = new Set((workflow.step4?.modules || []).map((m: any) => m.id)).size;
    // Complete means holding every planned lesson. Counting entries would let a programme be
    // approved with modules holding one lesson of thirty.
    const completedModules = step10CompletedIds(workflow).size;

    if (completedModules < totalModules) {
      return res.status(400).json({
        success: false,
        error: `All modules must be generated before approval. ${completedModules}/${totalModules} modules complete.`,
      });
    }

    // Counted from the stub's recorded total, NOT from `m.lessons`.
    //
    // The workflow document holds per-module stubs whose `lessons` array is empty by
    // construction (see moduleStub), so testing `m.lessons.length === 0` matched every module
    // on every workflow and Step 10 could never be approved — which silently made Steps 11,
    // 12 and 13 unreachable, since nothing else sets step10.approvedAt.
    const modulesWithoutLessons = workflow.step10.moduleLessonPlans.filter(
      (m: any) => lessonsHeld(m) === 0
    );
    if (modulesWithoutLessons.length > 0) {
      return res.status(400).json({
        success: false,
        // Resolve names through step4: lesson plans frequently carry no moduleCode, and
        // mapping it directly produced "Some modules have no lessons generated: , , , ,".
        error: `Some modules have no lessons generated: ${modulesWithoutLessons
          .map((m: any) =>
            moduleLabelOf(
              (workflow.step4 as any)?.modules?.find((s4: any) => s4.id === (m.moduleId || m.id)) ||
                m
            )
          )
          .join(', ')}`,
      });
    }

    // Mark Step 10 as approved
    if (heldForReason(workflow, 10, req, res)) return;
    workflow.step10.approvedAt = new Date();

    // Record what the lessons actually hold. This used to overwrite the flags with six
    // constant `true` values, so every approved programme reported case studies and
    // assessments as integrated, including the 21 Sep 2026 Logistics export that had none.
    workflow.step10.validation = validationFromStubs(
      (workflow.step4 as any)?.modules || [],
      workflow.step10 as any
    );

    // Step 10 is done and Step 11 opens, without moving a programme that is further on back.
    recordStepApproved(workflow, 10);

    workflow.markModified('step10');
    workflow.markModified('stepProgress');
    await workflow.save();

    loggingService.info('Step 10 approved successfully, advancing to Step 11', {
      workflowId: id,
      totalModules: completedModules,
      totalLessons: workflow.step10.summary?.totalLessons || 0,
    });

    res.json({
      success: true,
      data: {
        approvedAt: workflow.step10.approvedAt,
        status: workflow.status,
        currentStep: workflow.currentStep,
        summary: workflow.step10.summary,
      },
      message: 'Step 10 approved! Now at Step 11: PPT Generation.',
    });
  } catch (error) {
    loggingService.error('Error approving Step 10', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to approve Step 10',
    });
  }
});

// ============================================================================
// STEP 11: PPT GENERATION ROUTES (Separated from Step 10 for timeout prevention)
// ============================================================================

/**
 * POST /api/v3/workflow/:id/step11
 * Submit Step 11: Generate PPT decks for all lessons
 * This endpoint queues the generation as a background job
 */
router.post('/:id/step11', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = (req as any).user?.id || (req as any).user?.userId;

    // Snapshot the current PPT decks before regeneration (incl. ?force=true).
    await snapshotStep(id, 11);

    loggingService.info('Step 11 PPT generation requested', { workflowId: id });

    // Validate workflow exists and step 10 is complete AND approved
    const existingWorkflow = await CurriculumWorkflow.findById(id);
    if (!existingWorkflow) {
      return res.status(404).json({
        success: false,
        error: 'Workflow not found',
      });
    }

    if (!existingWorkflow.step10) {
      return res.status(400).json({
        success: false,
        error: 'Step 10 must be completed before generating PPTs',
      });
    }

    // Drift-tolerant Step 10 done check — see services/stepGating.ts.
    if (!isStepDone(existingWorkflow, 10)) {
      return res.status(400).json({
        success: false,
        error:
          'Step 10 must be approved before proceeding to Step 11. Please approve Step 10 first.',
      });
    }

    // Clear any stale lastError from previous attempts so the frontend doesn't
    // immediately cancel the new generation based on an old error
    if (existingWorkflow.step11?.lastError) {
      existingWorkflow.step11.lastError = undefined;
      existingWorkflow.markModified('step11');
      await existingWorkflow.save();
    }

    // ?force=true → regenerate everything from scratch (e.g. after Step 10
    // lesson edits). Without this, the queue would see every module already
    // completed and short-circuit.
    if (req.query.force === 'true' && existingWorkflow.step11?.modulePPTDecks?.length) {
      loggingService.info('Step 11 force-regenerate requested — clearing existing decks', {
        workflowId: id,
        clearedModules: existingWorkflow.step11.modulePPTDecks.length,
      });
      existingWorkflow.step11.modulePPTDecks = [];
      existingWorkflow.step11.lastError = undefined;
      const step11Progress = existingWorkflow.stepProgress.find((p) => p.step === 11);
      if (step11Progress) {
        step11Progress.status = 'in_progress';
        step11Progress.completedAt = undefined;
      }
      existingWorkflow.markModified('step11');
      await existingWorkflow.save();
    }

    // Import queue functions
    const { queueAllRemainingStep11Modules, getAllStep11Jobs, step11Queue } = await import(
      '../queues/step11Queue'
    );

    // Helper: count unique completed modules by matching step10 moduleIds
    const completedModuleIds = new Set(
      (existingWorkflow.step11?.modulePPTDecks || []).map((m: any) => m.moduleId)
    );
    const lessonPlans = existingWorkflow.step10?.moduleLessonPlans || [];

    // Check if Redis/queue is available
    if (!step11Queue) {
      // Fallback to incremental synchronous generation if queue is not available
      loggingService.warn('Step 11 queue not available, using incremental synchronous generation', {
        workflowId: id,
      });

      const totalModules = new Set(lessonPlans.map((m: any) => m.moduleId)).size;
      const existingModules = completedModuleIds.size;

      // Check if already complete
      if (existingModules >= totalModules) {
        return res.json({
          success: true,
          data: existingWorkflow.step11,
          message: 'All PPT decks already generated',
        });
      }

      // Generate the next module only (with immediate response and background processing)
      loggingService.info('Starting Step 11 next module PPT generation', {
        workflowId: id,
        moduleNumber: existingModules + 1,
        totalModules,
      });

      // Start generation in background (don't await)
      workflowService
        .processStep11NextModule(id)
        .then((result) => {
          loggingService.info('Step 11 module PPT generation completed successfully', {
            workflowId: id,
            modulesGenerated: new Set(
              (result.step11?.modulePPTDecks || []).map((m: any) => m.moduleId)
            ).size,
            totalModules,
            moduleJustCompleted: existingModules + 1,
          });
        })
        .catch(async (err) => {
          loggingService.error('Step 11 module PPT generation failed in background', {
            workflowId: id,
            moduleNumber: existingModules + 1,
            totalModules,
            error: err instanceof Error ? err.message : String(err),
            stack: err instanceof Error ? err.stack : undefined,
          });
          // Persist error to workflow document so frontend can detect it
          try {
            const errorWorkflow = await CurriculumWorkflow.findById(id);
            if (errorWorkflow) {
              if (!errorWorkflow.step11) {
                errorWorkflow.step11 = {
                  modulePPTDecks: [],
                  validation: {
                    allLessonsHavePPTs: false,
                    allSlideCountsValid: false,
                    allMLOsCovered: false,
                    allCitationsValid: false,
                  },
                  summary: { totalPPTDecks: 0, totalSlides: 0, averageSlidesPerLesson: 0 },
                  generatedAt: new Date(),
                };
              }
              errorWorkflow.step11.lastError = {
                message: err instanceof Error ? err.message : String(err),
                moduleIndex: existingModules,
                timestamp: new Date(),
              };
              errorWorkflow.markModified('step11');
              await errorWorkflow.save();
            }
          } catch (dbErr) {
            loggingService.error('Failed to persist Step 11 error', {
              error: dbErr instanceof Error ? dbErr.message : String(dbErr),
            });
          }
        });

      // Return immediately with status
      return res.json({
        success: true,
        data: {
          modulesGenerated: existingModules,
          totalModules,
          moduleBeingGenerated: existingModules + 1,
          estimatedTimeMinutes: 15,
        },
        message: `Step 11 PPT generation started for module ${existingModules + 1} of ${totalModules}. Check status endpoint for progress.`,
      });
    }

    // Check if jobs are already in progress, and clean up stale completed/failed ones
    const existingJobs = await getAllStep11Jobs(id);
    const jobStates = await Promise.all(
      existingJobs.map(async (job: any) => ({
        job,
        state: await job.getState(),
      }))
    );

    // Remove stale completed/failed jobs to prevent interference
    const staleJobs = jobStates.filter(({ state }) => ['completed', 'failed'].includes(state));
    for (const { job: staleJob } of staleJobs) {
      try {
        await staleJob.remove();
      } catch (_e) {
        // Ignore removal errors for already-removed jobs
      }
    }

    const activeJobs = jobStates.filter(({ state }) =>
      ['waiting', 'active', 'delayed'].includes(state)
    );

    // Clean up zombie jobs that have been stuck for too long (e.g., from a deploy/crash)
    const STALE_JOB_THRESHOLD = 30 * 60 * 1000; // 30 minutes
    const now = Date.now();
    const genuinelyActiveJobs = [];
    for (const { job: activeJob, state } of activeJobs) {
      const jobAge = now - (activeJob.timestamp || 0);
      if (jobAge > STALE_JOB_THRESHOLD) {
        loggingService.warn('Removing stale Step 11 job', {
          jobId: activeJob.id,
          state,
          ageMinutes: Math.round(jobAge / 60000),
        });
        try {
          await activeJob.remove();
        } catch (_e) {
          // Ignore removal errors
        }
      } else {
        genuinelyActiveJobs.push({ job: activeJob, state });
      }
    }

    if (genuinelyActiveJobs.length > 0) {
      return res.json({
        success: true,
        data: {
          message: 'PPT generation already in progress',
          jobsQueued: genuinelyActiveJobs.length,
          modulesGenerated: completedModuleIds.size,
          totalModules: lessonPlans.length,
        },
        message: 'Step 11 PPT generation is already in progress. Check status for updates.',
      });
    }

    // Queue the remaining modules
    const jobs = await queueAllRemainingStep11Modules(id, userId);

    const modulesGenerated = completedModuleIds.size;
    const totalModules = new Set(lessonPlans.map((m: any) => m.moduleId)).size;

    loggingService.info('Step 11 jobs queued', {
      workflowId: id,
      jobsQueued: jobs.length,
      modulesGenerated,
      totalModules,
    });

    res.json({
      success: true,
      data: {
        jobsQueued: jobs.length,
        modulesGenerated,
        totalModules,
        estimatedTimeMinutes: (totalModules - modulesGenerated) * 20,
      },
      message: `Step 11 PPT generation started. ${totalModules - modulesGenerated} module(s) will be generated in the background.`,
    });
  } catch (error) {
    loggingService.error('Error queueing Step 11', {
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      workflowId: req.params.id,
    });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to queue Step 11 PPT generation',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/step11/next-module
 * Generate PPT for the next module in Step 11 (one module at a time)
 */
router.post(
  '/:id/step11/next-module',
  validateJWT,
  loadUser,
  extendTimeout(600000), // 10 minutes for a single module
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;

      loggingService.info('Step 11 next module PPT generation requested', { workflowId: id });

      // Get workflow
      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow) {
        return res.status(404).json({
          success: false,
          error: 'Workflow not found',
        });
      }

      if (!workflow.step10 || !isStepDone(workflow, 10)) {
        return res.status(400).json({
          success: false,
          error: 'Step 10 must be completed before generating PPTs',
        });
      }

      // Check how many modules are already generated (unique count)
      const nextModuleLessonPlans = workflow.step10?.moduleLessonPlans || [];
      const totalModules = new Set(nextModuleLessonPlans.map((m: any) => m.moduleId)).size;
      const nextModuleCompletedIds = new Set(
        (workflow.step11?.modulePPTDecks || []).map((m: any) => m.moduleId)
      );
      const existingModules = nextModuleCompletedIds.size;

      if (existingModules >= totalModules) {
        return res.json({
          success: true,
          data: {
            step11: workflow.step11,
            currentStep: workflow.currentStep,
            status: workflow.status,
            allModulesComplete: true,
          },
          message: 'All PPT decks already generated!',
        });
      }

      loggingService.info('Generating next module PPT', {
        workflowId: id,
        moduleNumber: existingModules + 1,
        totalModules,
      });

      // Generate the next module PPT
      const updatedWorkflow = await workflowService.processStep11NextModule(id);

      const newCompletedIds = new Set(
        (updatedWorkflow.step11?.modulePPTDecks || []).map((m: any) => m.moduleId)
      );
      const newModulesCount = newCompletedIds.size;
      const allComplete = newModulesCount >= totalModules;

      loggingService.info('Next module PPT generation complete', {
        workflowId: id,
        modulesGenerated: newModulesCount,
        totalModules,
        allComplete,
      });

      res.json({
        success: true,
        data: {
          step11: updatedWorkflow.step11,
          currentStep: updatedWorkflow.currentStep,
          status: updatedWorkflow.status,
          modulesGenerated: newModulesCount,
          totalModules,
          allModulesComplete: allComplete,
        },
        message: allComplete
          ? 'All PPT decks complete!'
          : `PPT for module ${newModulesCount}/${totalModules} generated successfully`,
      });
    } catch (error) {
      loggingService.error('Error generating next module PPT', {
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
        workflowId: req.params.id,
      });
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Failed to generate next module PPT',
      });
    }
  }
);

/**
 * GET /api/v3/workflow/:id/step11/status
 * Get Step 11 PPT generation status
 */
router.get('/:id/step11/status', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    // Get workflow
    const workflow = await CurriculumWorkflow.findById(id);
    if (!workflow) {
      return res.status(404).json({
        success: false,
        error: 'Workflow not found',
      });
    }

    // Import queue functions
    const { getAllStep11Jobs } = await import('../queues/step11Queue');

    // Get all jobs for this workflow
    const jobs = await getAllStep11Jobs(id);

    const jobStatuses = await Promise.all(
      jobs.map(async (job) => {
        const state = await job.getState();
        return {
          jobId: job.id,
          moduleIndex: job.data.moduleIndex,
          state,
          progress: job.progress(),
          attemptsMade: job.attemptsMade,
          processedOn: job.processedOn,
          finishedOn: job.finishedOn,
          failedReason: job.failedReason,
        };
      })
    );

    const statusLessonPlans = workflow.step10?.moduleLessonPlans || [];
    const totalModules = new Set(statusLessonPlans.map((m: any) => m.moduleId)).size;
    const statusCompletedIds = new Set(
      (workflow.step11?.modulePPTDecks || []).map((m: any) => m.moduleId)
    );
    const modulesGenerated = statusCompletedIds.size;
    const allComplete = modulesGenerated >= totalModules;

    const activeJobs = jobStatuses.filter((j) =>
      ['waiting', 'active', 'delayed'].includes(j.state)
    );
    const completedJobs = jobStatuses.filter((j) => j.state === 'completed');
    const failedJobs = jobStatuses.filter((j) => j.state === 'failed');

    res.json({
      success: true,
      data: {
        workflowId: id,
        modulesGenerated,
        totalModules,
        allComplete,
        progressPercent: totalModules > 0 ? Math.round((modulesGenerated / totalModules) * 100) : 0,
        jobs: {
          active: activeJobs.length,
          completed: completedJobs.length,
          failed: failedJobs.length,
          details: jobStatuses,
        },
        step11Summary: workflow.step11?.summary || null,
        status: workflow.status,
        currentStep: workflow.currentStep,
      },
    });
  } catch (error) {
    loggingService.error('Error getting Step 11 status', {
      error: error instanceof Error ? error.message : String(error),
      workflowId: req.params.id,
    });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to get Step 11 status',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/step11/approve
 * Approve Step 11 and mark workflow as ready for final review
 */
router.post('/:id/step11/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    loggingService.info('Approving Step 11', { workflowId: id });

    const workflow = await CurriculumWorkflow.findById(id);
    if (!workflow) {
      return res.status(404).json({
        success: false,
        error: 'Workflow not found',
      });
    }

    // Validate Step 11 is complete
    if (!workflow.step11 || !workflow.step11.modulePPTDecks) {
      return res.status(400).json({
        success: false,
        error: 'Step 11 must be generated before approval',
      });
    }

    // Step 11 builds a deck per module that has lesson plans, so the target is the number of
    // modules whose plans are finished — a half-written module has no full deck to make.
    const totalModules = step10CompletedIds(workflow).size;
    const completedModules = new Set(workflow.step11.modulePPTDecks.map((m: any) => m.moduleId))
      .size;

    if (completedModules < totalModules) {
      return res.status(400).json({
        success: false,
        error: `All module PPTs must be generated before approval. ${completedModules}/${totalModules} modules complete.`,
      });
    }

    // Mark Step 11 as approved
    if (heldForReason(workflow, 11, req, res)) return;
    workflow.step11.approvedAt = new Date();

    // Record what the decks hold. Approval used to overwrite these with four constants.
    workflow.step11.validation = step11ValidationFromDecks(
      workflow.step11.modulePPTDecks.flatMap((m: any) => m.pptDecks || []),
      summariseFromStubs((workflow.step10 as any)?.moduleLessonPlans || []).totalLessons
    );

    // Step 11 is done and Step 12 opens, unless Step 12 is already generated or approved:
    // re-approving Step 11 used to reopen an approved Step 12.
    recordStepApproved(workflow, 11);

    workflow.markModified('step11');
    workflow.markModified('stepProgress');
    await workflow.save();

    loggingService.info('Step 11 approved successfully, advancing to Step 12', {
      workflowId: id,
      totalModules: completedModules,
      totalPPTDecks: workflow.step11.summary?.totalPPTDecks || 0,
    });

    res.json({
      success: true,
      data: {
        approvedAt: workflow.step11.approvedAt,
        status: workflow.status,
        currentStep: workflow.currentStep,
        summary: workflow.step11.summary,
      },
      message: 'Step 11 approved! Now at Step 12: Assignment Packs.',
    });
  } catch (error) {
    loggingService.error('Error approving Step 11', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to approve Step 11',
    });
  }
});

// ============================================================================
// STEP 12: ASSIGNMENT PACKS ROUTES
// ============================================================================

/**
 * POST /api/v3/workflow/:id/step12
 * Submit Step 12: Generate Assignment Packs for all modules (3 delivery variants each)
 */
router.post('/:id/step12', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = (req as any).user?.id || (req as any).user?.userId;

    // Snapshot the current assignment packs before regeneration.
    await snapshotStep(id, 12);

    loggingService.info('Step 12 Assignment Pack generation requested', { workflowId: id });

    const existingWorkflow = await CurriculumWorkflow.findById(id);
    if (!existingWorkflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    if (!existingWorkflow.step11 || !isStepDone(existingWorkflow, 11)) {
      return res.status(400).json({
        success: false,
        error: 'Step 11 must be completed before generating assignment packs',
      });
    }

    // { regenerate: true } rebuilds every module's packs (services/step12Regenerate). Without
    // it, only modules that have no complete packs are generated, as before.
    if (req.body?.regenerate === true) {
      const { getAllStep12Jobs } = await import('../queues/step12Queue');
      const { resetStep12ForRegeneration } = await import('../services/step12Regenerate');
      const jobs = await Promise.all(
        (await getAllStep12Jobs(id)).map(async (job) => ({
          state: await job.getState(),
          moduleIndex: job.data?.moduleIndex,
        }))
      );
      try {
        await resetStep12ForRegeneration(id, jobs);
      } catch (resetError: any) {
        if (resetError?.status === 409) {
          return res.status(409).json({ success: false, error: resetError.message });
        }
        throw resetError;
      }
    }

    // Try background queue first
    try {
      const { queueAllRemainingStep12Modules } = await import('../queues/step12Queue');
      const jobs = await queueAllRemainingStep12Modules(id, userId);

      if (jobs.length > 0) {
        loggingService.info('Step 12 jobs queued', { workflowId: id, jobCount: jobs.length });

        return res.status(202).json({
          success: true,
          data: {
            jobId: String(jobs[0].id),
            status: 'queued',
            message: 'Assignment pack generation started in background',
          },
        });
      }
    } catch (queueError) {
      loggingService.warn('Step 12 queue unavailable, falling back to sync', {
        error: queueError instanceof Error ? queueError.message : String(queueError),
      });
    }

    // Sync fallback
    const updatedWorkflow = await workflowService.processStep12NextModule(id);
    res.json({
      success: true,
      data: updatedWorkflow.step12,
    });
  } catch (error) {
    loggingService.error('Error processing Step 12', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to process Step 12',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/step12/next-module
 * Generate assignment packs for the next module
 */
router.post(
  '/:id/step12/next-module',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const userId = (req as any).user?.id || (req as any).user?.userId;
      // Optional: the module the page's button belongs to (0-based Step 4 position).
      const rawIndex = req.body?.moduleIndex;
      const moduleIndex =
        Number.isInteger(rawIndex) && rawIndex >= 0 && rawIndex < 1000 ? rawIndex : undefined;

      // Try background queue first
      try {
        const { queueAllRemainingStep12Modules } = await import('../queues/step12Queue');
        const jobs = await queueAllRemainingStep12Modules(id, userId, moduleIndex);

        if (jobs.length > 0) {
          return res.status(202).json({
            success: true,
            data: {
              jobId: String(jobs[0].id),
              status: 'queued',
              message: 'Next module assignment pack generation started',
            },
          });
        }
      } catch (queueError) {
        loggingService.warn('Step 12 queue unavailable, falling back to sync');
      }

      // Sync fallback
      const updatedWorkflow = await workflowService.processStep12NextModule(id, moduleIndex);
      res.json({
        success: true,
        data: updatedWorkflow.step12,
      });
    } catch (error) {
      loggingService.error('Error processing Step 12 next module', {
        error,
        workflowId: req.params.id,
      });
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Failed to generate next module',
      });
    }
  }
);

/**
 * GET /api/v3/workflow/:id/step12/status
 * Get Step 12 generation status
 */
router.get('/:id/step12/status', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const workflow = await CurriculumWorkflow.findById(id);

    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    const totalModules = new Set((workflow.step4?.modules || []).map((m: any) => m.id)).size;
    const packs = (workflow.step12?.moduleAssignmentPacks || []) as any[];
    // Complete = all three variants generated; a stored placeholder is a failure, not a pack.
    const completedModules = completePackModuleIds(packs).size;
    const incompleteModules = packs
      .filter((p) => !isModulePackComplete(p))
      .map((p) => ({
        moduleId: p.moduleId,
        moduleCode: p.moduleCode,
        missingVariants: missingPackVariants(p),
      }));

    // Check queue status: the live job if there is one, else the most recent.
    let queueStatus = null;
    let queue: any = null;
    try {
      const { describeStep12Queue } = await import('../queues/step12Queue');
      queue = await describeStep12Queue(id);
      if (queue.available && queue.current) {
        queueStatus = {
          jobId: queue.current.jobId,
          state: queue.current.state,
          moduleIndex: queue.current.moduleIndex,
        };
      }
    } catch (error) {
      queue = { error: error instanceof Error ? error.message : String(error) };
    }

    res.json({
      success: true,
      data: {
        totalModules,
        completedModules,
        modulesGenerated: completedModules,
        incompleteModules,
        allComplete: completedModules >= totalModules,
        totalAssignmentPacks: step12SummaryFromPacks(packs).totalAssignmentPacks,
        lastError: (workflow.step12 as any)?.lastError || null,
        queueStatus,
        queue,
        step12Data: workflow.step12
          ? {
              summary: workflow.step12.summary,
              validation: workflow.step12.validation,
            }
          : null,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to get status',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/step12/approve
 * Approve Step 12 and advance to Step 13
 */
router.post('/:id/step12/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    loggingService.info('Approving Step 12', { workflowId: id });

    const workflow = await CurriculumWorkflow.findById(id);
    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    if (!workflow.step12 || !workflow.step12.moduleAssignmentPacks) {
      return res.status(400).json({
        success: false,
        error: 'Step 12 must be generated before approval',
      });
    }

    const totalModules = new Set((workflow.step4?.modules || []).map((m: any) => m.id)).size;
    const completedModules = completePackModuleIds(
      workflow.step12.moduleAssignmentPacks as any
    ).size;

    if (completedModules < totalModules) {
      return res.status(400).json({
        success: false,
        error: `All module assignment packs must be generated before approval. ${completedModules}/${totalModules} modules have all three delivery variants.`,
      });
    }

    if (heldForReason(workflow, 12, req, res, await withPacks(workflow.toObject()))) return;
    workflow.step12.approvedAt = new Date();

    // Step 12 is done and Step 13 opens.
    recordStepApproved(workflow, 12);

    workflow.markModified('step12');
    workflow.markModified('stepProgress');
    await workflow.save();

    loggingService.info('Step 12 approved, advancing to Step 13', {
      workflowId: id,
      totalModules: completedModules,
    });

    res.json({
      success: true,
      data: {
        approvedAt: workflow.step12.approvedAt,
        status: workflow.status,
        currentStep: workflow.currentStep,
        summary: workflow.step12.summary,
      },
      message: 'Step 12 approved! Now at Step 13: Summative Exam.',
    });
  } catch (error) {
    loggingService.error('Error approving Step 12', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to approve Step 12',
    });
  }
});

// ============================================================================
// STEP 13: SUMMATIVE EXAM ROUTES
// ============================================================================

/**
 * POST /api/v3/workflow/:id/step13
 * Submit Step 13: Generate Summative Exam Package
 */
router.post('/:id/step13', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = (req as any).user?.id || (req as any).user?.userId;

    // Snapshot the current summative exam before regeneration.
    await snapshotStep(id, 13);

    loggingService.info('Step 13 Summative Exam generation requested', { workflowId: id });

    const existingWorkflow = await CurriculumWorkflow.findById(id);
    if (!existingWorkflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    if (!existingWorkflow.step12 || !isStepDone(existingWorkflow, 12)) {
      return res.status(400).json({
        success: false,
        error: 'Step 12 must be completed before generating summative exam',
      });
    }

    // Step 7 owns the assessment design, so decide here whether it calls for an exam at all.
    // The same check runs inside processStep13, but a verdict that will never change should
    // not be discovered inside a queued job that then retries it and writes a failure the
    // author has to go looking for.
    if (!step7SpecifiesExam(existingWorkflow)) {
      // The programme lead may add an exam here, alongside Step 7's own final assessment.
      // The decision is recorded in Step 7's preferences, with who and when; Step 7's
      // assessments are not touched.
      if (req.body?.addExam !== true || !existingWorkflow.step7) {
        const plan = examPlan(existingWorkflow);
        return res.status(400).json({
          success: false,
          code: 'EXAM_NOT_SPECIFIED',
          error: `Step 7's final assessment for this programme${
            plan.finalAssessments.length ? ` (${plan.finalAssessments.join(', ')})` : ''
          } has no written exam in it, so Step 13 has nothing to generate yet. If the programme should also end with an exam, choose "Add a final exam": it is added alongside the Step 7 assessment, which stays as it is.`,
        });
      }
      const user = (req as any).user;
      const step7: any = existingWorkflow.step7;
      step7.userPreferences = withExamAdded(
        step7.userPreferences,
        String(user?.email || user?.id || 'unknown')
      );
      existingWorkflow.markModified('step7');
      await existingWorkflow.save();
      loggingService.info('Final exam added by the programme lead', { workflowId: id });
    }

    // Optional target market set on the Step 13 screen — persist it so the exam
    // generator localises (currency, law, brands, spelling). Stored under the
    // Step 7 assessment preferences (the exam already reads it from there), so
    // localising the exam no longer requires re-running Step 7.
    const examTargetMarket =
      typeof req.body?.targetMarket === 'string' ? req.body.targetMarket.trim() : '';
    if (examTargetMarket) {
      const step7: any = existingWorkflow.step7 || (existingWorkflow.step7 = {} as any);
      step7.userPreferences = step7.userPreferences || {};
      step7.userPreferences.targetMarket = examTargetMarket;
      existingWorkflow.markModified('step7');
      await existingWorkflow.save();
    }

    // Try background queue (generic stepQueue)
    try {
      const { addStepJob, removeStepJob, stepQueue } = await import('../queues/stepQueue');
      if (stepQueue) {
        // Remove old completed/failed job so we can re-submit with the same jobId
        await removeStepJob(13, id);
        const job = await addStepJob(13, id, userId);
        if (job) {
          return res.status(202).json({
            success: true,
            data: {
              jobId: String(job.id),
              status: 'queued',
              message: 'Summative exam generation started in background',
            },
          });
        }
      }
    } catch (queueError) {
      loggingService.warn('Step 13 queue unavailable, falling back to sync');
    }

    // Sync fallback
    const updatedWorkflow = await workflowService.processStep13(id);
    res.json({
      success: true,
      data: updatedWorkflow.step13,
    });
  } catch (error) {
    loggingService.error('Error processing Step 13', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to process Step 13',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/step13/approve
 * Approve Step 13 — workflow is now complete
 */
/**
 * POST /api/v3/workflow/:id/step/:stepNumber/not-required  { notRequired: boolean }
 * Record that the programme does not need this step, or bring the step back
 * (services/stepNotRequired). Rejin sir, 22 December 2026.
 */
router.post(
  '/:id/step/:stepNumber/not-required',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const step = Number(req.params.stepNumber);
      if (!isValidObjectId(req.params.id)) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }
      const workflow = await CurriculumWorkflow.findById(req.params.id);
      if (!workflow) return res.status(404).json({ success: false, error: 'Workflow not found' });

      if (req.body?.notRequired === false) {
        markRequiredAgain(workflow, step);
      } else {
        const problem = notRequiredProblem(workflow, step);
        if (problem) return res.status(400).json({ success: false, error: problem });
        const user = (req as any).user;
        markNotRequired(workflow, step, user?.id || user?.userId);
      }
      await workflow.save();
      loggingService.info('Step not-required mark changed', {
        workflowId: req.params.id,
        step,
        notRequired: isNotRequired(workflow, step),
      });
      res.json({
        success: true,
        data: {
          step,
          notRequired: isNotRequired(workflow, step),
          currentStep: workflow.currentStep,
          status: workflow.status,
        },
      });
    } catch (error: any) {
      loggingService.error('Changing the not-required mark failed', { error });
      res.status(500).json({ success: false, error: error.message || 'Failed to update the step' });
    }
  }
);

router.post('/:id/step13/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    loggingService.info('Approving Step 13', { workflowId: id });

    const workflow = await CurriculumWorkflow.findById(id);
    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    if (!workflow.step13) {
      return res.status(400).json({
        success: false,
        error: 'Step 13 must be generated before approval',
      });
    }

    if (heldForReason(workflow, 13, req, res)) return;
    workflow.step13.approvedAt = new Date();

    // Approving the exam does not open Step 14 (the syllabus is optional).
    recordStepApproved(workflow, 13, { opensNext: false });

    workflow.markModified('step13');
    workflow.markModified('stepProgress');
    await workflow.save();

    loggingService.info('Step 13 approved', {
      workflowId: id,
      totalQuestions: workflow.step13.summary?.totalQuestions || 0,
    });

    res.json({
      success: true,
      data: {
        approvedAt: workflow.step13.approvedAt,
        status: workflow.status,
        currentStep: workflow.currentStep,
        summary: workflow.step13.summary,
      },
      message: 'Step 13 approved! Curriculum is ready for final review and publication.',
    });
  } catch (error) {
    loggingService.error('Error approving Step 13', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to approve Step 13',
    });
  }
});

// ============================================================================
// STEP 14: Course Syllabus
// ============================================================================

/**
 * GET /api/v3/workflow/:id/step14
 * Fetch the syllabus inputs + generated sections (if any).
 */
router.get('/:id/step14', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const workflow = await CurriculumWorkflow.findById(req.params.id);
    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    res.json({ success: true, data: workflow.step14 || null });
  } catch (error) {
    loggingService.error('Error fetching Step 14', { error, workflowId: req.params.id });
    res.status(500).json({ success: false, error: 'Failed to fetch Step 14' });
  }
});

/**
 * PUT /api/v3/workflow/:id/step14
 * Save instructor info + schedule + policies (no generation yet).
 * Body: Step14SyllabusInputs
 */
router.put('/:id/step14', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const inputs = req.body || {};
    // Instructor and semester specifics are often filled in later (the form even
    // pre-fills "To be added"). Default the missing pieces instead of hard-failing
    // with a 400 — the syllabus only renders them as text, so generation should
    // never be blocked just because a semester or instructor name isn't set yet.
    inputs.instructor = inputs.instructor || {};
    inputs.instructor.name = String(inputs.instructor.name || '').trim() || 'To be added';
    inputs.instructor.email = String(inputs.instructor.email || '').trim() || 'To be added';
    inputs.semester = String(inputs.semester || '').trim() || 'To be scheduled';
    const workflow = await syllabusService.saveInputs(req.params.id, inputs);
    res.json({
      success: true,
      data: workflow.step14,
      message: 'Syllabus inputs saved. POST /step14/generate to produce the syllabus.',
    });
  } catch (error) {
    loggingService.error('Error saving Step 14 inputs', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to save Step 14 inputs',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/step14/generate
 * Generate the syllabus: aggregate steps 1–13 + light LLM polish + persist.
 * Saves to step14.generatedSections. Synchronous (~10–30s) — small enough
 * to skip the queue.
 */
router.post(
  '/:id/step14/generate',
  validateJWT,
  loadUser,
  extendTimeout(120000),
  async (req: Request, res: Response) => {
    try {
      const workflow = await syllabusService.generateSyllabus(req.params.id);
      res.json({
        success: true,
        data: workflow.step14,
        message: 'Syllabus generated successfully.',
      });
    } catch (error) {
      loggingService.error('Error generating syllabus', { error, workflowId: req.params.id });
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Failed to generate syllabus',
      });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step14/approve
 * Mark Step 14 as approved (terminal step — completes the workflow).
 */
router.post('/:id/step14/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?.userId;
    const workflow = await CurriculumWorkflow.findById(req.params.id);
    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    if (!workflow.step14?.generatedSections) {
      return res.status(400).json({
        success: false,
        error: 'Generate the syllabus before approving',
      });
    }

    workflow.step14.approvedAt = new Date();
    workflow.step14.approvedBy = userId;
    recordStepApproved(workflow, 14);
    const progress = workflow.stepProgress.find((p) => p.step === 14);
    if (progress) {
      progress.approvedAt = new Date();
      progress.approvedBy = userId;
    }

    workflow.markModified('step14');
    workflow.markModified('stepProgress');
    await workflow.save();

    res.json({
      success: true,
      data: { status: workflow.status, currentStep: workflow.currentStep },
      message: 'Syllabus approved.',
    });
  } catch (error) {
    loggingService.error('Error approving Step 14', { error, workflowId: req.params.id });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to approve Step 14',
    });
  }
});

/**
 * GET /api/v3/workflow/:id/step14/export.docx
 * Stream the program-wide syllabus as a Word document.
 */
router.get(
  '/:id/step14/export.docx',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const workflow = await CurriculumWorkflow.findById(req.params.id);
      if (!workflow) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }
      if (!workflow.step14?.generatedSections) {
        return res.status(400).json({
          success: false,
          error: 'Generate the syllabus before exporting',
        });
      }
      const buffer = await syllabusExportService.generateSyllabusDocument(workflow);
      const safeTitle = (
        (workflow as any).step1?.programTitle ||
        workflow.projectName ||
        'syllabus'
      )
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .substring(0, 60);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}_syllabus.docx"`);
      res.send(buffer);
    } catch (error) {
      loggingService.error('Error exporting syllabus', { error, workflowId: req.params.id });
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Failed to export syllabus',
      });
    }
  }
);

/**
 * GET /api/v3/workflow/:id/step14/module/:moduleId/export.docx
 * Per-module syllabus (Logan's primary ask) — one focused syllabus per module.
 */
router.get(
  '/:id/step14/module/:moduleId/export.docx',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const workflow = await CurriculumWorkflow.findById(req.params.id);
      if (!workflow) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }
      if (!workflow.step14?.generatedSections?.moduleSyllabi?.length) {
        return res.status(400).json({
          success: false,
          error: 'Generate the syllabus before exporting per-module documents',
        });
      }
      const buffer = await syllabusExportService.generateModuleSyllabusDocument(
        workflow,
        req.params.moduleId
      );
      const mod = workflow.step14.generatedSections.moduleSyllabi.find(
        (m) => m.moduleId === req.params.moduleId
      );
      const safeName = `${mod?.moduleCode || req.params.moduleId}_${(
        mod?.moduleTitle || ''
      ).replace(/[^a-zA-Z0-9]+/g, '_')}`
        .substring(0, 80)
        .replace(/_+$/, '');
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}_syllabus.docx"`);
      res.send(buffer);
    } catch (error) {
      loggingService.error('Error exporting module syllabus', {
        error,
        workflowId: req.params.id,
        moduleId: req.params.moduleId,
      });
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Failed to export module syllabus',
      });
    }
  }
);

/**
 * GET /api/v3/workflow/:id/step14/export-all.zip
 * One zip containing every per-module syllabus DOCX.
 */
router.get(
  '/:id/step14/export-all.zip',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const workflow = await CurriculumWorkflow.findById(req.params.id);
      if (!workflow) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }
      if (!workflow.step14?.generatedSections?.moduleSyllabi?.length) {
        return res.status(400).json({
          success: false,
          error: 'Generate the syllabus before exporting per-module documents',
        });
      }
      const buffer = await syllabusExportService.generateAllModuleSyllabiZip(workflow);
      const safeTitle = ((workflow as any).step1?.programTitle || workflow.projectName || 'syllabi')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .substring(0, 60);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeTitle}_module_syllabi.zip"`
      );
      res.send(buffer);
    } catch (error) {
      loggingService.error('Error exporting all module syllabi zip', {
        error,
        workflowId: req.params.id,
      });
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Failed to export module syllabi zip',
      });
    }
  }
);

/**
 * GET /api/v3/workflow/:id/course-specification/export.docx
 * MCAST-style programme course specification — cover, programme description,
 * PLOs, entry requirements, structure table, then one section per unit.
 * Reads step1/step3/step4 only, so it's available as soon as Step 4 has run.
 */
router.get(
  '/:id/course-specification/export.docx',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const workflow = await CurriculumWorkflow.findById(req.params.id);
      if (!workflow) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }
      const buffer = await courseSpecificationExportService.generateDocument(workflow);
      const safeName = ((workflow as any).step1?.programTitle || workflow.projectName || 'course')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .substring(0, 60);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeName}_course_specification.docx"`
      );
      res.send(buffer);
    } catch (error) {
      loggingService.error('Error exporting course specification', {
        error,
        workflowId: req.params.id,
      });
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Failed to export course specification',
      });
    }
  }
);

/**
 * GET /api/v3/workflow/:id/course-specification/export.pdf
 * PDF rendering of the same document — DOCX → mammoth → pdfmake in-process.
 */
router.get(
  '/:id/course-specification/export.pdf',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const workflow = await CurriculumWorkflow.findById(req.params.id);
      if (!workflow) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }
      const docxBuffer = await courseSpecificationExportService.generateDocument(workflow);
      const pdfBuffer = await docxBufferToPdf(docxBuffer);
      const safeName = ((workflow as any).step1?.programTitle || workflow.projectName || 'course')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .substring(0, 60);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeName}_course_specification.pdf"`
      );
      res.send(pdfBuffer);
    } catch (error) {
      loggingService.error('Error exporting course specification PDF', {
        error,
        workflowId: req.params.id,
      });
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Failed to export course specification PDF',
      });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/assign
 * Reassign a workflow to a different user (admin only).
 *
 * Body: { userId: string } OR { email: string }
 *
 * Faculty members only see workflows they own (createdBy === their user
 * id). Admins use this endpoint to transfer ownership — for example,
 * Logan can create the skeleton of a programme and then hand it off to
 * the faculty member responsible for finishing it.
 */
router.post('/:id/assign', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role;
    if (role !== 'administrator') {
      return res.status(403).json({
        success: false,
        error: 'Only administrators can reassign workflows',
      });
    }

    const workflow = await CurriculumWorkflow.findById(req.params.id);
    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    const { userId, email } = req.body || {};
    if (!userId && !email) {
      return res.status(400).json({
        success: false,
        error: 'Provide either userId or email of the new owner',
      });
    }

    // Resolve to a user document so we can fail-fast on unknown targets.
    const { User } = await import('../models/User');
    const target = userId
      ? await User.findById(userId)
      : await User.findOne({ email: String(email).toLowerCase().trim() });

    if (!target) {
      return res.status(404).json({
        success: false,
        error: `No user found for ${userId ? `id ${userId}` : `email ${email}`}`,
      });
    }

    const oldOwner = String(workflow.createdBy);
    workflow.createdBy = target._id as any;
    await workflow.save();

    loggingService.info('Workflow reassigned', {
      workflowId: workflow._id,
      from: oldOwner,
      to: String(target._id),
      newOwnerEmail: target.email,
    });

    res.json({
      success: true,
      message: `Workflow reassigned to ${target.email}`,
      data: {
        workflowId: String(workflow._id),
        newOwner: {
          id: String(target._id),
          email: target.email,
          role: target.role,
        },
      },
    });
  } catch (error) {
    loggingService.error('Error reassigning workflow', {
      error,
      workflowId: req.params.id,
    });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to reassign workflow',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/complete
 * Mark workflow as complete and ready for final review
 */
router.post('/:id/complete', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?.userId;
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const workflow = await CurriculumWorkflow.findById(req.params.id);

    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    // Completing a curriculum submits it to the super admin for approval (services/publication).
    const problem = publicationProblem(workflow, 'submit', (req as any).user?.role);
    if (problem) {
      return res.status(400).json({ success: false, error: problem });
    }

    workflow.status = 'review_pending';
    workflow.completedAt = new Date();
    workflow.publication = {
      ...((workflow.publication as any) || {}),
      submittedAt: new Date(),
      submittedBy: userId,
    };
    workflow.markModified('publication');

    // Calculate total time
    const startTime = workflow.stepProgress.find((p) => p.step === 1)?.startedAt;
    if (startTime) {
      workflow.totalTimeSpentMinutes = Math.round(
        (workflow.completedAt.getTime() - startTime.getTime()) / 60000
      );
    }

    await workflow.save();

    res.json({
      success: true,
      data: {
        status: workflow.status,
        completedAt: workflow.completedAt,
        totalTimeSpentMinutes: workflow.totalTimeSpentMinutes,
      },
      message: 'Submitted for approval. The super admin reviews it before it is published.',
    });
  } catch (error) {
    loggingService.error('Error completing workflow', { error });
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to complete workflow',
    });
  }
});

/**
 * GET /api/v3/workflow/:id/unresolved-issues
 * What the automated checks could not pass (services/unresolvedIssues), for the approver.
 */
router.get('/:id/unresolved-issues', async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const workflow = await CurriculumWorkflow.findById(req.params.id).lean();
    if (!workflow) return res.status(404).json({ success: false, error: 'Workflow not found' });
    // Step 12's checks read pack content, which lives outside the document.
    res.json({
      success: true,
      data: unresolvedIssues(await withPacks(workflow), new Date().getFullYear()),
    });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to list unresolved issues' });
  }
});

/**
 * POST /api/v3/workflow/:id/occupations
 * Match the Step 1 job roles to national occupation codes (India, US, UK, Singapore) and record
 * them; GET returns what was matched, with each occupation's description and tasks.
 */
router.post('/:id/occupations', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const { matchProgrammeOccupations } = await import('../services/occupations/occupationStore');
    res.json({ success: true, data: await matchProgrammeOccupations(req.params.id) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Matching failed';
    res
      .status(/not found/i.test(message) ? 404 : /not been loaded/.test(message) ? 409 : 500)
      .json({ success: false, error: message });
  }
});

router.get('/:id/occupations', async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const wf: any = await CurriculumWorkflow.findById(req.params.id, {
      occupationEvidence: 1,
    }).lean();
    if (!wf) return res.status(404).json({ success: false, error: 'Workflow not found' });
    const evidence = wf.occupationEvidence || null;
    const keys = (evidence?.roles || []).flatMap((r: any) =>
      r.matches.map((m: any) => ({ system: m.system, code: m.code }))
    );
    const { Occupation } = await import('../models/Occupation');
    const details = keys.length ? await Occupation.find({ $or: keys }).lean() : [];
    res.json({ success: true, data: { evidence, occupations: details } });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to read occupation matches' });
  }
});

/**
 * POST /api/v3/workflow/:id/step5/abstracts
 * Give Step 5 sources stored without an abstract their abstract from OpenAlex, by DOI
 * (services/sourceAbstractBackfill). The lesson writer is given it.
 */
router.post('/:id/step5/abstracts', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const { backfillSourceAbstracts } = await import('../services/sourceAbstractBackfill');
    res.json({ success: true, data: await backfillSourceAbstracts(req.params.id) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Abstract lookup failed';
    res.status(/not found/i.test(message) ? 404 : 500).json({ success: false, error: message });
  }
});

/**
 * POST /api/v3/workflow/:id/content-audit
 * Check every module's stored lessons for level, discipline, jurisdiction and repeated-activity
 * faults (services/curriculumDrift), and record the findings for the unresolved issues. Reads the
 * lessons only; writes nothing but the findings.
 */
router.post('/:id/content-audit', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const { auditProgrammeContent } = await import('../services/contentAuditRunner');
    res.json({ success: true, data: await auditProgrammeContent(req.params.id) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Content audit failed';
    res.status(/not found/i.test(message) ? 404 : 500).json({ success: false, error: message });
  }
});

/**
 * POST /api/v3/workflow/:id/step11/regenerate-decks
 *   { selection: 'problems' | 'all', modules?: string[], before?: ISO time }
 * Write chosen decks again in the background: those cut off, built as outlines, or naming CIPD
 * ('problems'), or every deck ('all') of the given modules, or of every module written before
 * `before`. Administrators only: it spends.
 */
router.post(
  '/:id/step11/regenerate-decks',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      if (!isValidObjectId(req.params.id)) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }
      if ((req as any).user?.role !== 'administrator') {
        return res
          .status(403)
          .json({ success: false, error: 'Only an administrator can regenerate decks' });
      }
      const selection = req.body?.selection === 'all' ? 'all' : 'problems';
      const modules = Array.isArray(req.body?.modules)
        ? req.body.modules.filter((m: unknown) => typeof m === 'string')
        : undefined;
      const before = req.body?.before ? new Date(req.body.before) : undefined;
      if (before && Number.isNaN(before.getTime())) {
        return res.status(400).json({ success: false, error: 'before is not a valid time' });
      }
      if (selection === 'all' && !modules?.length && !before) {
        return res.status(400).json({
          success: false,
          error: 'Name the modules to regenerate in full, or give a before time',
        });
      }
      const run = await startDeckRegeneration(req.params.id, {
        selection,
        moduleCodes: modules,
        before,
      });
      res.status(202).json({ success: true, data: run });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to start';
      res.status(/not found/i.test(message) ? 404 : 500).json({ success: false, error: message });
    }
  }
);

/** GET /api/v3/workflow/:id/step11/regenerate-decks — the latest regeneration run. */
router.get('/:id/step11/regenerate-decks', async (req: Request, res: Response) => {
  res.json({ success: true, data: deckRun(req.params.id) || null });
});

/**
 * POST /api/v3/workflow/:id/othm/prepare
 * Start writing each unit's assessment criteria, indicative content and aim (services/othm),
 * which the OTHM-layout documents need. Runs in the background; units already done are skipped.
 */
router.post('/:id/othm/prepare', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const run = await startUnitCriteria(req.params.id);
    res.status(202).json({ success: true, data: run });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to start';
    res.status(/not found/i.test(message) ? 404 : 500).json({ success: false, error: message });
  }
});

/**
 * GET /api/v3/workflow/:id/othm/status
 * Which units have current assessment criteria and an assessment to brief, and the latest run.
 */
router.get('/:id/othm/status', async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    // Unit assessments come from Step 12 packs, held outside the document (step12Store).
    const workflow: any = await withPacks(await CurriculumWorkflow.findById(req.params.id).lean());
    if (!workflow) return res.status(404).json({ success: false, error: 'Workflow not found' });
    const units = othmUnits(workflow).map((u) => ({
      code: u.code,
      title: u.title,
      criteriaReady: !u.outcomes.some((o) => o.missing),
      briefReady: !!u.brief,
    }));
    res.json({ success: true, data: { units, run: criteriaRun(req.params.id) || null } });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Failed to read OTHM status' });
  }
});

/**
 * GET /api/v3/workflow/:id/export/othm/:kind
 * kind: qualification-specification | unit-specifications | assignment-briefs. Built from the
 * stored programme each time (no AI), so it always reflects the current content.
 */
router.get('/:id/export/othm/:kind', async (req: Request, res: Response) => {
  try {
    const doc = OTHM_DOCUMENTS[req.params.kind as OthmDocumentKind];
    if (!doc) return res.status(404).json({ success: false, error: 'Unknown document' });
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    // Unit assessments come from Step 12 packs, held outside the document (step12Store).
    const workflow: any = await withPacks(await CurriculumWorkflow.findById(req.params.id).lean());
    if (!workflow) return res.status(404).json({ success: false, error: 'Workflow not found' });
    if (!workflow.step4?.modules?.length) {
      return res.status(400).json({ success: false, error: 'Step 4 (modules) is needed first' });
    }
    const buffer = await doc.build(workflow);
    const slug = String(
      workflow.step1?.programTitle || workflow.projectName || 'programme'
    ).replace(/[^a-zA-Z0-9]+/g, '-');
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${slug}-${doc.name}.docx"`);
    res.send(buffer);
  } catch (error) {
    loggingService.error('Error exporting OTHM document', {
      workflowId: req.params.id,
      kind: req.params.kind,
      error: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json({ success: false, error: 'Failed to build the document' });
  }
});

/**
 * PUT /api/v3/workflow/:id/assessment-rules
 * { passRequirements?, moderation?, resits?, authenticity?, accessibility? }
 * Record the institution's assessment rules as it states them (services/assessmentRules). Only
 * the rules sent are changed; an empty string clears one. Validated before anything is written.
 */
router.put('/:id/assessment-rules', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const cleaned = cleanAssessmentRules(req.body);
    if ('error' in cleaned) return res.status(400).json({ success: false, error: cleaned.error });
    const user = (req as any).user;
    const set: Record<string, string> = {
      'assessmentRules.updatedAt': new Date().toISOString(),
      'assessmentRules.updatedBy': String(user?.email || user?.id || 'unknown'),
    };
    for (const [key, value] of Object.entries(cleaned.rules)) set[`assessmentRules.${key}`] = value;
    // A field-level update, so a save of another part of the workflow cannot be overwritten.
    const workflow = await CurriculumWorkflow.findByIdAndUpdate(
      req.params.id,
      { $set: set },
      { new: true, projection: { assessmentRules: 1 } }
    ).lean();
    if (!workflow) return res.status(404).json({ success: false, error: 'Workflow not found' });
    const rules = (workflow as any).assessmentRules;
    res.json({
      success: true,
      data: { assessmentRules: rules, missing: missingAssessmentRules(rules) },
    });
  } catch (error) {
    loggingService.error('Error saving assessment rules', {
      workflowId: req.params.id,
      error: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json({ success: false, error: 'Failed to save assessment rules' });
  }
});

/**
 * POST /api/v3/workflow/:id/publish  { acknowledgeIssues?: boolean }
 * The super admin approves a submitted curriculum and publishes it. Refused while checks fail
 * or steps are missing, unless the approver acknowledges them.
 */
router.post('/:id/publish', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const workflow = await CurriculumWorkflow.findById(req.params.id);
    if (!workflow) return res.status(404).json({ success: false, error: 'Workflow not found' });
    const user = (req as any).user;
    const problem = publicationProblem(workflow, 'publish', user?.role);
    if (problem) {
      return res
        .status(user?.role === 'administrator' ? 409 : 403)
        .json({ success: false, error: problem });
    }
    const blocking = unresolvedIssues(await withPacks(workflow), new Date().getFullYear()).filter(
      (i) => BLOCKING_KINDS.has(i.kind)
    );
    if (blocking.length && req.body?.acknowledgeIssues !== true) {
      return res.status(409).json({
        success: false,
        error: `${blocking.length} automated check(s) fail or steps are missing. Review them, then publish with acknowledgeIssues.`,
        issues: blocking,
      });
    }
    workflow.status = 'published';
    workflow.publication = {
      ...((workflow.publication as any) || {}),
      publishedAt: new Date(),
      publishedBy: user?.id,
      acknowledgedIssues: blocking.length,
    };
    workflow.markModified('publication');
    await workflow.save();
    loggingService.info('Curriculum published', {
      workflowId: req.params.id,
      publishedBy: user?.email,
      acknowledgedIssues: blocking.length,
    });
    res.json({
      success: true,
      data: { status: workflow.status, publication: workflow.publication },
    });
  } catch (error) {
    loggingService.error('Error publishing workflow', { error });
    res.status(500).json({ success: false, error: 'Failed to publish' });
  }
});

/**
 * POST /api/v3/workflow/:id/return  { note: string }
 * The super admin sends a submitted curriculum back to its author with a note.
 */
router.post('/:id/return', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 2000) : '';
    if (!note) {
      return res.status(400).json({ success: false, error: 'Say what needs changing (note)' });
    }
    const workflow = await CurriculumWorkflow.findById(req.params.id);
    if (!workflow) return res.status(404).json({ success: false, error: 'Workflow not found' });
    const user = (req as any).user;
    const problem = publicationProblem(workflow, 'return', user?.role);
    if (problem) {
      return res
        .status(user?.role === 'administrator' ? 409 : 403)
        .json({ success: false, error: problem });
    }
    workflow.status = 'step13_complete';
    workflow.publication = {
      ...((workflow.publication as any) || {}),
      returnedAt: new Date(),
      returnedBy: user?.id,
      returnNote: note,
    };
    workflow.markModified('publication');
    await workflow.save();
    res.json({
      success: true,
      data: { status: workflow.status, publication: workflow.publication },
    });
  } catch (error) {
    loggingService.error('Error returning workflow', { error });
    res.status(500).json({ success: false, error: 'Failed to return' });
  }
});

// ============================================================================
// EXPORT & DELIVERABLES
// ============================================================================

/** Why a per-module download refused its `?module=` value (see utils/perModuleExport). */
const MODULE_INDEX_MESSAGE =
  'module must be a whole number: the position of a module in this step, counting from 0';

/**
 * Why a `?module=<index>` request cannot be served, or null when it can. Reads only that
 * step's per-module array, so a wrong index is refused before the export load brings in every
 * module's lesson bodies (about 27MB for the BBA).
 */
async function refuseModuleRequest(
  id: string,
  stepNumber: number,
  moduleIndex: number
): Promise<{ status: number; error: string } | null> {
  const key = PER_MODULE_ARRAYS[stepNumber];
  if (!key) return { status: 400, error: 'Module param only valid for steps 10-12' };
  const stored = await CurriculumWorkflow.findById(id).select(`step${stepNumber}.${key}`).lean();
  if (!stored) return { status: 404, error: 'Workflow not found' };
  if (!moduleEntryAt(stored, stepNumber, moduleIndex)) {
    return { status: 404, error: `Step ${stepNumber} has no module at position ${moduleIndex}` };
  }
  return null;
}

/**
 * Load a workflow for export, with Step 10 lesson bodies filled in.
 *
 * The document keeps only stubs for lesson plans (see step10Store), so an export built
 * straight from `findById` would list every module and print no lessons under any of them.
 *
 * Hydrating BEFORE the content hash is computed also keeps the export cache honest: the hash
 * has to see the lesson content, or a regenerated module that happens to hold the same number
 * of lessons would hash identically and serve the previous document.
 */
async function loadWorkflowForExport(id: string): Promise<any | null> {
  const workflow = await CurriculumWorkflow.findById(id);
  if (!workflow) return null;
  // Step 12 packs, like the lessons, live outside the document (step12Store).
  // A step recorded as not required is left out of every download.
  return withoutNotRequired(await withPacks(await withLessons(workflow)));
}

/**
 * The export's content and render data, cut to one specialisation when `?specialisation=` names
 * one (services/specialisations). `error` when it names none of the programme's tracks.
 */
function exportDataFor(
  workflow: any,
  requested: unknown
): { content: any; render: any; spec: Specialisation | null; error?: string } {
  if (!requested) {
    return { content: exportContentOf(workflow), render: exportRenderDataOf(workflow), spec: null };
  }
  const spec = findSpecialisation(workflow.step4, requested);
  if (!spec) {
    const known = specialisationsOf(workflow.step4).map((s) => s.id);
    return {
      content: null,
      render: null,
      spec: null,
      error: known.length
        ? `Unknown specialisation. This programme has: ${known.join(', ')}`
        : 'This programme has no specialisations.',
    };
  }
  return {
    content: forSpecialisation(exportContentOf(workflow), spec),
    render: forSpecialisation(exportRenderDataOf(workflow), spec),
    spec,
  };
}

/**
 * GET /api/v3/workflow/:id/specialisations
 * The programme's specialisations (elective tracks), for the export menu.
 */
router.get('/:id/specialisations', async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const workflow: any = await CurriculumWorkflow.findById(req.params.id)
      .select({ 'step4.modules': 1 })
      .lean();
    if (!workflow) return res.status(404).json({ success: false, error: 'Workflow not found' });
    const data = specialisationsOf(workflow.step4).map(({ id, name, credits, moduleCodes }) => ({
      id,
      name,
      credits,
      moduleCodes,
    }));
    res.json({ success: true, data });
  } catch (error) {
    loggingService.error('Error listing specialisations', { error });
    res.status(500).json({ success: false, error: 'Failed to list specialisations' });
  }
});

/**
 * GET /api/v3/workflow/:id/export
 * Export complete curriculum package
 */
router.get('/:id/export', async (req: Request, res: Response) => {
  try {
    const workflow = await loadWorkflowForExport(req.params.id);

    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    // Step 9 done, by any of its signals: the status string alone only read 'step9_complete'
    // while Step 9 was the latest step touched.
    if (
      !isStepDone(workflow, 9) &&
      workflow.status !== 'review_pending' &&
      workflow.status !== 'published'
    ) {
      return res.status(400).json({
        success: false,
        error: 'Workflow must be complete before export',
      });
    }

    // Compile full export package
    const exportPackage = {
      programSpecification: {
        ...workflow.step1,
        creditEquivalencies: calculateCreditEquivalencies(workflow.step1?.creditFramework),
      },
      competencyFramework: workflow.step2,
      programLearningOutcomes: workflow.step3,
      courseFramework: workflow.step4,
      sources: workflow.step5,
      readingLists: workflow.step6,
      assessments: workflow.step7,
      caseStudies: workflow.step8,
      glossary: workflow.step9,
      metadata: {
        workflowId: workflow._id,
        projectName: workflow.projectName,
        createdAt: workflow.createdAt,
        completedAt: workflow.completedAt,
        totalTimeMinutes: workflow.totalTimeSpentMinutes,
      },
    };

    res.json({
      success: true,
      data: exportPackage,
    });
  } catch (error) {
    loggingService.error('Error exporting workflow', { error });
    res.status(500).json({
      success: false,
      error: 'Failed to export workflow',
    });
  }
});

/**
 * GET /api/v3/workflow/:id/export/word
 * Export curriculum as Word document (.docx)
 */
router.get('/:id/export/word', async (req: Request, res: Response) => {
  try {
    const workflow = await loadWorkflowForExport(req.params.id);

    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    // Allow export even if not fully complete (for preview purposes). One specialisation's
    // pathway when ?specialisation= names one.
    const data = exportDataFor(workflow, req.query.specialisation);
    if (data.error) return res.status(400).json({ success: false, error: data.error });
    const workflowData = data.render;
    const pathway = data.spec ? `-${data.spec.id}` : '';

    // Generate filename
    const filename = `${workflow.projectName?.replace(/[^a-zA-Z0-9]/g, '-') || 'curriculum'}${pathway}-${new Date().toISOString().split('T')[0]}.docx`;

    // Served through the S3 export cache — a re-download of an unchanged
    // curriculum skips generation (and its per-section OpenAI calls).
    await serveCachedExport(res, {
      workflowId: String(workflow._id),
      artifact: `full-word${pathway}.docx`,
      contentHash: hashExportInput(data.content),
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      filename,
      generate: () => wordExportService.generateDocument(workflowData),
    });

    loggingService.info('Word document export served', {
      workflowId: workflow._id,
      filename,
    });
  } catch (error) {
    loggingService.error('Error exporting Word document', { error });
    res.status(500).json({
      success: false,
      error: 'Failed to export Word document',
    });
  }
});

/**
 * GET /api/v3/workflow/:id/export/word/step/:stepNumber/cache-status
 * Reports whether this step's Word export is already cached in S3 and
 * still current (rendered from the latest content). Lets the UI show a
 * "saved copy" action without downloading anything.
 * Query params: ?module=<0-based-index> (optional, steps 10-12).
 */
router.get(
  '/:id/export/word/step/:stepNumber/cache-status',
  async (req: Request, res: Response) => {
    try {
      const stepNumber = parseInt(req.params.stepNumber, 10);
      if (isNaN(stepNumber) || stepNumber < 1 || stepNumber > 13) {
        return res.status(400).json({ success: false, error: 'Invalid step number (1-13)' });
      }
      const moduleIndex = parseModuleIndex(req.query.module);
      if (moduleIndex === null) {
        return res.status(400).json({ success: false, error: MODULE_INDEX_MESSAGE });
      }
      if (moduleIndex !== undefined) {
        const refusal = await refuseModuleRequest(req.params.id, stepNumber, moduleIndex);
        if (refusal)
          return res.status(refusal.status).json({ success: false, error: refusal.error });
      }
      // Hydrated, because the download hashes a hydrated workflow. Hashing stubs here and
      // lesson bodies there produces two hashes that can never agree, so Step 10 would always
      // report its cached copy stale and the saved-copy option would never appear.
      const workflow = await loadWorkflowForExport(req.params.id);
      if (!workflow) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }
      const peek = await peekCache(
        String(workflow._id),
        stepExportArtifact(stepNumber, moduleIndex),
        stepExportContentHash(workflow, stepNumber, moduleIndex)
      );
      res.json({ success: true, data: peek });
    } catch (error) {
      loggingService.error('Error checking step export cache status', { error });
      res.status(500).json({ success: false, error: 'Failed to check cache status' });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/faculty-guide/condense?modules=0,23 (or =all)
 * Condense the faculty guide's sessions with AI (Dr. Sherin Thomas's 2 October format). Runs
 * in the background and returns at once; lessons already condensed are skipped.
 * GET the same path for the run's progress and each module's coverage.
 */
router.post(
  '/:id/faculty-guide/condense',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      if (!isValidObjectId(req.params.id)) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }
      if ((req as any).user?.role !== 'administrator') {
        return res
          .status(403)
          .json({ success: false, error: 'Only an administrator can run this' });
      }
      const raw = String(req.query.modules || '');
      const modules =
        raw === 'all'
          ? 'all'
          : raw
              .split(',')
              .map((v) => (/^\d{1,4}$/.test(v.trim()) ? Number(v.trim()) : NaN))
              .filter((n) => Number.isInteger(n));
      if (modules !== 'all' && !modules.length) {
        return res
          .status(400)
          .json({ success: false, error: 'Give modules=all or module indexes, e.g. modules=0,23' });
      }
      const run = await startCondensing(req.params.id, modules);
      res.status(202).json({ success: true, data: run });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to start';
      res
        .status(/not found|no such/i.test(message) ? 404 : 500)
        .json({ success: false, error: message });
    }
  }
);

router.get('/:id/faculty-guide/condense', async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    res.json({
      success: true,
      data: {
        run: condenseRun(req.params.id) || null,
        coverage: await condensedCoverage(req.params.id),
      },
    });
  } catch (error) {
    res
      .status(500)
      .json({ success: false, error: error instanceof Error ? error.message : 'Failed' });
  }
});

/**
 * GET /api/v3/workflow/:id/export/faculty-guide
 * The Step 10 lesson plans reorganised as a faculty delivery guide: short bullets under nine
 * headings per session, for the lecturer who has to teach them. Query ?module=<0-based index>
 * returns one module's Word document; without it, a zip of every module's guide.
 */
router.get('/:id/export/faculty-guide', async (req: Request, res: Response) => {
  try {
    // Stubs only: each module's lessons are loaded while its own guide is written.
    const workflow: any = await CurriculumWorkflow.findById(req.params.id);
    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const stubs: any[] = workflow.step10?.moduleLessonPlans || [];
    if (stubs.length === 0) {
      return res.status(400).json({ success: false, error: 'Step 10 has no lesson plans yet' });
    }
    const slug = workflow.projectName?.replace(/[^a-zA-Z0-9]/g, '-') || 'curriculum';

    // ?moduleId=<Step 4 module id> names one module unambiguously. ?module=<n> is kept, and here
    // means the nth module in Step 4's order; the per-step Word route's ?module=<n> counts
    // stored lesson plans instead, which are in the order they were generated.
    if (req.query.module !== undefined || req.query.moduleId !== undefined) {
      const step4Modules: any[] = workflow.step4?.modules || [];
      const step4Module =
        req.query.moduleId !== undefined
          ? step4Modules.find((m: any) => m.id === String(req.query.moduleId))
          : step4Modules[parseInt(req.query.module as string, 10)];
      const stub = step4Module && stubs.find((s: any) => s.moduleId === step4Module.id);
      if (!stub) {
        return res.status(404).json({ success: false, error: 'No lesson plans for that module' });
      }
      const doc = await facultyGuideForModule(String(workflow._id), workflow, stub);
      if (!doc) {
        return res.status(404).json({ success: false, error: 'That module has no lessons yet' });
      }
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${doc.name}"`);
      return res.send(doc.buffer);
    }

    await serveCachedExport(res, {
      workflowId: String(workflow._id),
      artifact: 'faculty-guide.zip',
      contentHash: hashExportInput({
        facultyGuideFormat: FACULTY_GUIDE_FORMAT_VERSION,
        step1: workflow.step1,
        step4: workflow.step4,
        caseTitles: (workflow.step8?.caseStudies || []).map((c: any) => [c.id, c.title]),
        glossary: (workflow.step9?.terms || []).map((t: any) => [t.term, t.definition]),
        // Whether a module's guide is marked incomplete depends on its planned lesson count.
        plannedLessonCounts: workflow.step10?.plannedLessonCounts,
        // The appendix prints each Step 7 formative check in full.
        formatives: workflow.step7?.formativeAssessments,
        plans: await lessonPlansSignature(String(workflow._id)),
      }),
      contentType: 'application/zip',
      filename: `${slug}-Faculty-Delivery-Guide-${new Date().toISOString().split('T')[0]}.zip`,
      generate: () => generateFacultyGuideZip(String(workflow._id), workflow),
    });
  } catch (error) {
    loggingService.error('Faculty guide export failed', { error, workflowId: req.params.id });
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: 'Failed to build the faculty delivery guide' });
    }
  }
});

/**
 * GET /api/v3/workflow/:id/export/word/step/:stepNumber
 * Export a single step as a standalone Word document
 * Query params: ?module=<0-based-index> (optional, only for steps 10-12)
 */
router.get('/:id/export/word/step/:stepNumber', async (req: Request, res: Response) => {
  try {
    const stepNumber = parseInt(req.params.stepNumber, 10);
    if (isNaN(stepNumber) || stepNumber < 1 || stepNumber > 13) {
      return res.status(400).json({ success: false, error: 'Invalid step number (1-13)' });
    }

    const moduleIndex = parseModuleIndex(req.query.module);
    if (moduleIndex === null) {
      return res.status(400).json({ success: false, error: MODULE_INDEX_MESSAGE });
    }
    if (moduleIndex !== undefined) {
      const refusal = await refuseModuleRequest(req.params.id, stepNumber, moduleIndex);
      if (refusal) return res.status(refusal.status).json({ success: false, error: refusal.error });
    }

    /**
     * A whole-programme Step 10 download is an ARCHIVE of one document per module.
     *
     * Built as a single Word file it needs about 1.9GB of peak memory for this programme,
     * against the 2GB the container has in total — so it did not fail, it exhausted the
     * container and restarted the backend under everyone. Building a module at a time keeps
     * the peak at one module's document and still exports every lesson.
     *
     * Loaded WITHOUT hydration on purpose: the archive fetches each module's lessons as it
     * writes that module, so the programme's 27MB of teaching content is never resident.
     */
    if (stepNumber === 10 && moduleIndex === undefined) {
      const stubWorkflow: any = await CurriculumWorkflow.findById(req.params.id);
      if (!stubWorkflow) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }
      if (!stubWorkflow.step10) {
        return res.status(400).json({ success: false, error: 'Step 10 has no data yet' });
      }

      const programSlugZip =
        stubWorkflow.projectName?.replace(/[^a-zA-Z0-9]/g, '-') || 'curriculum';
      const dateSlugZip = new Date().toISOString().split('T')[0];

      await serveCachedExport(res, {
        workflowId: String(stubWorkflow._id),
        artifact: 'step-10-lesson-plans.zip',
        // Hashed from the stored rows, not the document: the document holds only counts, so
        // a regenerated module with the same number of lessons would otherwise hash the same
        // and the reviewer would keep downloading the previous archive.
        // Everything else each module's document renders from is hashed too: outcome and
        // competency wording (Steps 2 and 3), case titles and the not-required mark (Step 8),
        // and which slide decks exist (Step 11). Leaving any of them out served an archive
        // built before, say, the decks were generated.
        contentHash: hashExportInput({
          step: 10,
          step1: stubWorkflow.step1,
          step2: stubWorkflow.step2,
          step3: stubWorkflow.step3,
          step4: stubWorkflow.step4,
          step8: stubWorkflow.step8,
          decks: step11DeckIds(stubWorkflow.step11),
          plannedLessonCounts: stubWorkflow.step10?.plannedLessonCounts,
          plans: await lessonPlansSignature(String(stubWorkflow._id)),
        }),
        contentType: 'application/zip',
        filename: `${programSlugZip}-Lesson-Plans-${dateSlugZip}.zip`,
        generate: () => generateStep10Zip(String(stubWorkflow._id), stubWorkflow),
      });

      loggingService.info('Step 10 archive export served', {
        workflowId: stubWorkflow._id,
        modules: (stubWorkflow.step10.moduleLessonPlans || []).length,
      });
      return;
    }

    const workflow = await loadWorkflowForExport(req.params.id);
    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    const stepKey = `step${stepNumber}` as keyof typeof workflow;
    if (!workflow[stepKey]) {
      return res.status(400).json({
        success: false,
        error: `Step ${stepNumber} has nothing to download: it has not been generated, or it is recorded as not required for this programme.`,
      });
    }

    // Checked again on the loaded document, in case a module was regenerated between the two
    // reads: outside the array the export used to fall back to the whole step.
    const moduleEntry =
      moduleIndex !== undefined ? moduleEntryAt(workflow, stepNumber, moduleIndex) : undefined;
    if (moduleIndex !== undefined && !moduleEntry) {
      return res.status(404).json({
        success: false,
        error: `Step ${stepNumber} has no module at position ${moduleIndex}`,
      });
    }

    // Build minimal workflow data — always include step1 (program title) + step2 (kscMap)
    const workflowData: any = {
      projectName: workflow.projectName,
      step1: workflow.step1,
      step2: workflow.step2,
    };
    workflowData[`step${stepNumber}`] = workflow[stepKey];
    // Steps 5, 6 and 10 all need the module list from step4: 10 for module-level
    // independent activities, hours and the MLO alignment map, and 5 and 6 to head each
    // group with the module's code and title rather than its raw document id. Without it
    // those headings silently fall back to "mod-m35".
    // 8 belongs here too: its case studies are now grouped under a module heading, and
    // without step4 the heading falls back to the raw id — "Module: mod-m01" instead of
    // "Module: M01: Introduction to Management & Organisations". That is the same fallback
    // that made Steps 5 and 6 print "mod-m35", and the reviewer asked for Step 7's format
    // precisely because it is auditable.
    // 12 checks every module's outcomes against its pack, so without step4 its validation
    // table reported "no modules" and failed for every programme.
    if ([5, 6, 7, 8, 10, 12].includes(stepNumber)) workflowData.step4 = workflow.step4;
    // Step 10 also needs the programme outcomes, so the lesson plan can print what "PLO5"
    // means instead of leaving a lecturer to open Step 3 to find out.
    if (stepNumber === 10) {
      workflowData.step3 = workflow.step3;
      // Step 8 supplies the case study titles, so a lesson names its case instead of citing
      // an identifier a reader cannot resolve.
      workflowData.step8 = workflow.step8;
      // Step 11 holds the decks actually generated; without it no lesson can list its deck.
      workflowData.step11 = workflow.step11;
    }
    // Step 13's validation table checks the exam's PLO coverage against Step 3; without it the
    // row read "Not checked" on every single-step exam export.
    if (stepNumber === 13) workflowData.step3 = workflow.step3;
    // Step 7 prints the institution's assessment rules, which live on the workflow itself.
    if (stepNumber === 7) workflowData.assessmentRules = workflow.assessmentRules;

    const STEP_SLUGS: Record<number, string> = {
      1: 'Program-Foundation',
      2: 'Competency-Framework',
      3: 'Learning-Outcomes',
      4: 'Course-Structure',
      5: 'Academic-Sources',
      6: 'Reading-Lists',
      7: 'Assessment-Package',
      8: 'Case-Studies',
      9: 'Glossary',
      10: 'Lesson-Plans',
      11: 'PowerPoint-Decks',
      12: 'Assignment-Packs',
      13: 'Summative-Exam',
    };

    const stepSlug = STEP_SLUGS[stepNumber] || `Step-${stepNumber}`;
    // Named by the module's code: the index counts stored entries in generation order, so
    // "Module-28" was the name of BBA's M42.
    const moduleSlug = moduleEntry ? `-${moduleDownloadSlugOf(moduleEntry as ModuleLike)}` : '';
    const programSlug = workflow.projectName?.replace(/[^a-zA-Z0-9]/g, '-') || 'curriculum';
    const dateSlug = new Date().toISOString().split('T')[0];
    const filename = `${programSlug}-${stepSlug}${moduleSlug}-${dateSlug}.docx`;

    // One cached object per (step[, module]); the hash covers the step's
    // data plus step1/step2, which generateStepDocument also renders from.
    await serveCachedExport(res, {
      workflowId: String(workflow._id),
      artifact: stepExportArtifact(stepNumber, moduleIndex),
      contentHash: stepExportContentHash(workflow, stepNumber, moduleIndex),
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      filename,
      generate: () =>
        wordExportService.generateStepDocument(
          workflowData,
          stepNumber,
          moduleIndex !== undefined ? { moduleIndex } : undefined
        ),
    });

    loggingService.info('Step Word document export served', {
      workflowId: workflow._id,
      stepNumber,
      moduleIndex,
      filename,
    });
  } catch (error) {
    loggingService.error('Error exporting step Word document', { error });
    res.status(500).json({
      success: false,
      error: 'Failed to export step document',
    });
  }
});

/**
 * GET /api/v3/workflow/:id/export/pdf
 * Export curriculum as PDF document
 */
router.get('/:id/export/pdf', async (req: Request, res: Response) => {
  try {
    const workflow = await loadWorkflowForExport(req.params.id);

    if (!workflow) {
      return res.status(404).json({
        success: false,
        error: 'Workflow not found',
      });
    }

    loggingService.info('Generating PDF export', {
      workflowId: workflow._id,
      projectName: workflow.projectName,
    });

    // First generate Word document (one specialisation's pathway when ?specialisation= names one)
    const data = exportDataFor(workflow, req.query.specialisation);
    if (data.error) return res.status(400).json({ success: false, error: data.error });
    const workflowData = data.render;
    const pathway = data.spec ? `-${data.spec.id}` : '';

    // Generate filename
    const filename = `${workflow.projectName?.replace(/[^a-zA-Z0-9]/g, '-') || 'curriculum'}${pathway}-${new Date().toISOString().split('T')[0]}.pdf`;

    // The PDF and the Word export render from identical workflow data, so
    // they share one content hash — letting the PDF reuse a cached .docx.
    const exportContentHash = hashExportInput(data.content);

    // Cached in S3 — a re-download skips both the Word render (per-section
    // OpenAI calls) and the docx→PDF conversion.
    await serveCachedExport(res, {
      workflowId: String(workflow._id),
      artifact: `curriculum${pathway}.pdf`,
      contentHash: exportContentHash,
      contentType: 'application/pdf',
      filename,
      generate: async () => {
        // Reuse the already-cached Word render if the curriculum hasn't
        // changed since — this skips every per-section OpenAI call and
        // leaves only the fast docx→PDF conversion.
        const cachedDocx = await getCachedExport(
          String(workflow._id),
          `full-word${pathway}.docx`,
          exportContentHash
        );
        const wordBuffer = cachedDocx || (await wordExportService.generateDocument(workflowData));
        // Release the Word renderer's object graph before the PDF render
        // so the two memory peaks don't stack on a small instance.
        // No-op unless the process was started with --expose-gc.
        if (typeof global.gc === 'function') global.gc();
        // docx → HTML (mammoth) → PDF (pdfmake), entirely in-process.
        return docxBufferToPdf(wordBuffer);
      },
    });

    loggingService.info('PDF document export served', {
      workflowId: workflow._id,
      filename,
    });
  } catch (error) {
    loggingService.error('Error exporting PDF document', { error });
    res.status(500).json({
      success: false,
      error: 'Failed to export PDF document.',
      fallback: 'Please try again, or use the Word export instead.',
      detail: error instanceof Error ? error.message : String(error),
    });
  }
});

/**
 * POST /api/v3/workflow/:id/export/scorm
 * Export curriculum as SCORM package
 */
router.post('/:id/export/scorm', async (req: Request, res: Response) => {
  try {
    const workflow = await loadWorkflowForExport(req.params.id);

    if (!workflow) {
      return res.status(404).json({
        success: false,
        error: 'Workflow not found',
      });
    }

    loggingService.info('Generating SCORM package', {
      workflowId: workflow._id,
      projectName: workflow.projectName,
    });

    const filename = `${workflow.projectName?.replace(/[^a-zA-Z0-9]/g, '-') || 'curriculum'}-SCORM-${new Date().toISOString().split('T')[0]}.zip`;

    // Cached in S3 — keyed on the modules (step4) and lesson plans
    // (step10) that the package is built from.
    await serveCachedExport(res, {
      workflowId: String(workflow._id),
      artifact: 'scorm.zip',
      contentHash: hashExportInput({
        projectName: workflow.projectName,
        step4: workflow.step4,
        step10: workflow.step10,
      }),
      contentType: 'application/zip',
      filename,
      generate: async () => {
        const zip = new JSZip();

        // SCORM 1.2 manifest
        const manifest = `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="curriculum_${workflow._id}" version="1.0"
          xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
          xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
          xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd
                              http://www.imsglobal.org/xsd/imsmd_rootv1p2p1 imsmd_rootv1p2p1.xsd
                              http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="curriculum_org">
    <organization identifier="curriculum_org">
      <title>${workflow.projectName || 'Curriculum'}</title>
      ${
        workflow.step4?.modules
          ?.map(
            (module: any, idx: number) => `
      <item identifier="module_${idx + 1}" identifierref="resource_module_${idx + 1}">
        <title>${moduleLabelOf(module)}</title>
      </item>`
          )
          .join('') || ''
      }
    </organization>
  </organizations>
  <resources>
    ${
      workflow.step4?.modules
        ?.map(
          (module: any, idx: number) => `
    <resource identifier="resource_module_${idx + 1}" type="webcontent" adlcp:scormtype="sco" href="module_${idx + 1}/index.html">
      <file href="module_${idx + 1}/index.html"/>
    </resource>`
        )
        .join('') || ''
    }
  </resources>
</manifest>`;

        zip.file('imsmanifest.xml', manifest);

        // Create HTML content for each module
        if (workflow.step4?.modules) {
          for (let i = 0; i < workflow.step4.modules.length; i++) {
            const module = workflow.step4.modules[i];
            const moduleLessonPlan = workflow.step10?.moduleLessonPlans?.find(
              (mlp: any) => mlp.moduleId === module.id
            );

            const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${moduleLabelOf(module)}</title>
  <style>
    body { font-family: Arial, sans-serif; max-width: 1200px; margin: 0 auto; padding: 20px; }
    h1 { color: #1F4788; }
    h2 { color: #4A90E2; margin-top: 30px; }
    .lesson { background: #f5f5f5; padding: 15px; margin: 15px 0; border-radius: 8px; }
    .objective { margin: 10px 0; padding-left: 20px; }
  </style>
</head>
<body>
  <h1>${moduleLabelOf(module)}</h1>
  <p>${module.description || ''}</p>
  
  <h2>Module Learning Outcomes</h2>
  <ul>
    ${module.mlos?.map((mlo: any) => `<li>${mlo.statement} [${mlo.bloomLevel}]</li>`).join('') || ''}
  </ul>
  
  ${
    moduleLessonPlan
      ? `
  <h2>Lessons</h2>
  ${
    moduleLessonPlan.lessons
      ?.map(
        (lesson: any) => `
    <div class="lesson">
      <h3>Lesson ${lesson.lessonNumber}: ${lesson.lessonTitle}</h3>
      <p><strong>Duration:</strong> ${lesson.duration} minutes | <strong>Bloom Level:</strong> ${lesson.bloomLevel}</p>
      <h4>Learning Objectives:</h4>
      <ul>
        ${lesson.objectives?.map((obj: string) => `<li>${obj}</li>`).join('') || ''}
      </ul>
      <h4>Activities:</h4>
      <ul>
        ${lesson.activities?.map((act: any) => `<li><strong>${act.title}</strong> (${act.duration} min): ${act.description}</li>`).join('') || ''}
      </ul>
    </div>
  `
      )
      .join('') || ''
  }
  `
      : ''
  }
  
  <script src="../scorm_api.js"></script>
  <script>
    // SCORM API initialization
    if (typeof API !== 'undefined') {
      API.LMSInitialize("");
      API.LMSSetValue("cmi.core.lesson_status", "completed");
      API.LMSCommit("");
      API.LMSFinish("");
    }
  </script>
</body>
</html>`;

            zip.folder(`module_${i + 1}`)?.file('index.html', html);
          }
        }

        // Add SCORM API wrapper
        const scormAPI = `
var API = {
  LMSInitialize: function(param) { return "true"; },
  LMSFinish: function(param) { return "true"; },
  LMSGetValue: function(element) { return ""; },
  LMSSetValue: function(element, value) { return "true"; },
  LMSCommit: function(param) { return "true"; },
  LMSGetLastError: function() { return "0"; },
  LMSGetErrorString: function(errorCode) { return "No error"; },
  LMSGetDiagnostic: function(errorCode) { return "No error"; }
};`;

        zip.file('scorm_api.js', scormAPI);

        // Generate ZIP buffer
        return zip.generateAsync({ type: 'nodebuffer' });
      },
    });

    loggingService.info('SCORM package exported', {
      workflowId: workflow._id,
      filename,
      moduleCount: workflow.step4?.modules?.length || 0,
    });
  } catch (error) {
    loggingService.error('Error exporting SCORM package', { error });
    res.status(500).json({
      success: false,
      error: 'Failed to export SCORM package',
    });
  }
});

/**
 * DELETE /api/v3/workflow/:id/step10/lesson/:lessonId
 * Remove a lesson from its module. Remaining lessons in that module are
 * renumbered (no gaps), and the module + step-10 summary totals are
 * recomputed.
 */
router.delete(
  '/:id/step10/lesson/:lessonId',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, lessonId } = req.params;

      // Lessons live in their own collection, so the module that owns this one is found by
      // query rather than by walking the workflow document.
      const foundModule = await findPlanByLessonId(id, lessonId);
      if (!foundModule) {
        return res.status(404).json({ success: false, error: 'Lesson not found' });
      }

      // Remove the lesson, then renumber the rest so there are no gaps.
      foundModule.lessons = (foundModule.lessons as any[]).filter(
        (l: any) => l.lessonId !== lessonId
      );
      (foundModule.lessons as any[]).forEach((l: any, idx: number) => {
        l.lessonNumber = idx + 1;
      });

      // Recompute module totals.
      foundModule.totalLessons = foundModule.lessons.length;
      foundModule.totalContactHours = (foundModule.lessons as any[]).reduce(
        (sum: number, l: any) => sum + (l.duration || 0) / 60,
        0
      );
      // Deleting a lesson lowers what this module is expected to hold. Without this the
      // module would read as incomplete for ever and Step 10 would keep regenerating it.
      foundModule.plannedLessonCount = foundModule.lessons.length;

      await saveModulePlan(id, foundModule as any);
      await refreshAggregates(id);

      loggingService.info('Lesson plan deleted', { workflowId: id, lessonId });
      res.json({
        success: true,
        data: { moduleId: foundModule.moduleId, totalLessons: foundModule.totalLessons },
        message: 'Lesson deleted',
      });
    } catch (error) {
      loggingService.error('Error deleting lesson plan', { error });
      res.status(500).json({ success: false, error: 'Failed to delete lesson' });
    }
  }
);

/**
 * PUT /api/v3/workflow/:id/step10/lesson/:lessonId
 * Edit a specific lesson plan
 */
router.put(
  '/:id/step10/lesson/:lessonId',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, lessonId } = req.params;
      const {
        lessonTitle,
        duration,
        objectives,
        activities,
        instructorNotes,
        independentStudy,
        formativeChecks,
      } = req.body;

      loggingService.info('Updating lesson plan', { workflowId: id, lessonId, lessonTitle });

      const foundModule = await findPlanByLessonId(id, lessonId);
      const foundLesson: any = (foundModule?.lessons as any[])?.find(
        (l: any) => l.lessonId === lessonId
      );

      if (!foundModule || !foundLesson) {
        return res.status(404).json({ success: false, error: 'Lesson not found' });
      }

      // Update lesson fields
      if (lessonTitle !== undefined) foundLesson.lessonTitle = lessonTitle;
      if (duration !== undefined) foundLesson.duration = duration;
      if (objectives !== undefined) foundLesson.objectives = objectives;
      if (activities !== undefined) foundLesson.activities = activities;
      if (instructorNotes !== undefined) foundLesson.instructorNotes = instructorNotes;
      if (independentStudy !== undefined) foundLesson.independentStudy = independentStudy;
      if (formativeChecks !== undefined) foundLesson.formativeChecks = formativeChecks;

      // Recalculate module totals if duration changed
      if (duration !== undefined) {
        foundModule.totalContactHours = (foundModule.lessons as any[]).reduce(
          (sum: number, l: any) => sum + (l.duration || 0) / 60,
          0
        );
      }

      await saveModulePlan(id, foundModule as any);
      if (duration !== undefined) await refreshAggregates(id);

      loggingService.info('Lesson plan updated successfully', { lessonId, foundLesson });

      res.json({
        success: true,
        data: foundLesson,
        message: 'Lesson plan updated successfully',
      });
    } catch (error) {
      loggingService.error('Error updating lesson plan', { error });
      res.status(500).json({
        success: false,
        error: 'Failed to update lesson plan',
      });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step10/module/:moduleId/lesson
 * Append a new (manually-written) lesson to a module's lesson plan. Used by
 * the "Add Lesson" button so an SME can fill in a lesson the generator
 * missed. Module + step-10 totals are recomputed.
 */
router.post(
  '/:id/step10/module/:moduleId/lesson',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, moduleId } = req.params;
      const { lessonTitle, duration, objectives } = req.body || {};

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !workflow.step10) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 10 not found' });
      }

      // The stub in the document says which module this is; the lessons come from the store.
      const stub = (workflow.step10.moduleLessonPlans || []).find(
        (m: any) => m.moduleId === moduleId || m.moduleCode === moduleId
      );
      const module = stub ? await loadModulePlan(id, (stub as any).moduleId) : null;
      if (!module) {
        return res.status(404).json({ success: false, error: 'Module not found in Step 10' });
      }
      if (!Array.isArray(module.lessons)) module.lessons = [];

      const dur = Number(duration);
      const newLesson: any = makeBlankLesson(
        module.lessons.length + 1,
        (typeof lessonTitle === 'string' && lessonTitle.trim()) || 'New lesson',
        Number.isFinite(dur) && dur > 0 ? dur : 90
      );
      newLesson.objectives = Array.isArray(objectives)
        ? objectives
        : typeof objectives === 'string' && objectives.trim()
          ? objectives
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean)
          : [];

      (module.lessons as any[]).push(newLesson);
      module.totalLessons = module.lessons.length;
      module.totalContactHours = (module.lessons as any[]).reduce(
        (sum: number, l: any) => sum + (l.duration || 0) / 60,
        0
      );
      // A hand-written lesson raises the module's target too, so adding one to a full module
      // does not leave it looking one short and due for regeneration.
      module.plannedLessonCount = Math.max(module.plannedLessonCount || 0, module.lessons.length);

      await saveModulePlan(id, module as any);
      await refreshAggregates(id);

      loggingService.info('Lesson added', {
        workflowId: id,
        moduleId,
        lessonId: newLesson.lessonId,
      });
      res.status(201).json({ success: true, data: newLesson, message: 'Lesson added' });
    } catch (error) {
      loggingService.error('Error adding lesson', { error });
      res.status(500).json({ success: false, error: 'Failed to add lesson' });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/step10/import
 * Accept an edited Step 10 (Lesson Plans) Word export and apply the editable
 * fields back: per module (matched by code, then title), each lesson matched
 * by lesson number — lesson title, duration and objectives are updated; extra
 * lessons in the file are appended. Other rich lesson content (activities,
 * materials, notes) is preserved, and nothing is deleted. step10 is
 * snapshotted first so the import can be rolled back.
 */
router.post('/:id/step10/import', validateJWT, loadUser, (req: Request, res: Response) => {
  curriculumDocxUpload.single('file')(req, res, async (err: unknown) => {
    if (err) {
      const message = err instanceof Error ? err.message : 'Upload failed';
      return res.status(400).json({ success: false, error: message });
    }
    try {
      const { id } = req.params;
      const fileBuf = (req as Request & { file?: Express.Multer.File }).file?.buffer;
      if (!fileBuf) {
        return res.status(400).json({ success: false, error: 'No DOCX file uploaded' });
      }

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow || !workflow.step10) {
        return res.status(404).json({ success: false, error: 'Workflow or Step 10 not found' });
      }

      const parsed = await step10ImportService.parseDocx(fileBuf);
      if (parsed.modules.length === 0) {
        return res.status(400).json({
          success: false,
          // Surface the parser's diagnostic (what it actually saw) so an
          // edited/re-formatted file is easier to fix.
          error:
            parsed.warnings[0] ||
            'No lesson plans were recognised in that document. Make sure you uploaded a Step 10 (Lesson Plans) Word export.',
        });
      }

      // A per-module export is named like "…Step10-MOD101.docx". If the file's
      // module heading was edited away (parser produced a code-less module),
      // use the code from the filename so it can still be matched.
      const uploadName = (req as Request & { file?: Express.Multer.File }).file?.originalname || '';
      const nameCode = (uploadName.match(
        /Step10-([A-Za-z0-9]+?)(?:-[0-9]{4}-[0-9]{2}-[0-9]{2})?\.docx$/i
      ) ||
        uploadName.match(/\b(MOD\d+|M\d+)\b/i) ||
        [])[1];
      if (nameCode) {
        parsed.modules.forEach((m) => {
          if (!m.moduleCode) m.moduleCode = nameCode;
        });
      }

      await snapshotStep(id, 10);

      const norm = (s: string) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
      // The import edits lesson bodies, which live in their own collection — the workflow
      // document holds counts only. Matching against the stubs would find every module and
      // no lessons inside any of them, so the whole file would read as unmatched.
      const livePlans: any[] = await loadModulePlans(id);
      const touched = new Set<any>();
      const liveByCode = new Map<string, any>();
      const liveByTitle = new Map<string, any>();
      const seenCodes = new Set<string>();
      const dupeCodes = new Set<string>();
      livePlans.forEach((m: any) => {
        const code = m.moduleCode || m.code;
        if (code) {
          // Only the first module wins a duplicated code; the collision is
          // reported below so the SME knows the other wasn't matched by code.
          if (seenCodes.has(String(code))) dupeCodes.add(String(code));
          else liveByCode.set(String(code), m);
          seenCodes.add(String(code));
        }
        if (m.moduleTitle || m.title) liveByTitle.set(norm(m.moduleTitle || m.title), m);
      });

      const summary = {
        modulesMatched: 0,
        modulesUnmatchedInFile: 0,
        lessonsUpdated: 0,
        lessonsAdded: 0,
        warnings: parsed.warnings,
      };
      if (dupeCodes.size > 0) {
        summary.warnings.push(
          `This workflow has more than one module sharing a code (${[...dupeCodes].join(', ')}); matches for those rely on the module title instead.`
        );
      }

      for (const pmod of parsed.modules) {
        let liveMod =
          (pmod.moduleCode && liveByCode.get(pmod.moduleCode)) ||
          liveByTitle.get(norm(pmod.moduleTitle)) ||
          (nameCode ? liveByCode.get(String(nameCode)) : undefined);

        // Tolerant fallback for a per-module re-upload whose heading code/title
        // is stale — e.g. the file was downloaded (or cached) before the module
        // was renamed/renumbered, so its "MODxxx" no longer matches. Recover it
        // by lesson-title overlap, but only when ONE workflow module is a clear
        // winner, so we never silently apply edits to the wrong module.
        if (!liveMod && parsed.modules.length === 1 && (pmod.lessons || []).length > 0) {
          const fileTitles = new Set(
            pmod.lessons.map((l: any) => norm(l.lessonTitle)).filter(Boolean)
          );
          let best: any = null;
          let bestScore = 0;
          let secondScore = 0;
          for (const cand of livePlans) {
            const candLessons = Array.isArray(cand.lessons) ? cand.lessons : [];
            if (candLessons.length === 0 || fileTitles.size === 0) continue;
            const overlap = candLessons.filter((l: any) =>
              fileTitles.has(norm(l.lessonTitle))
            ).length;
            const score = overlap / Math.max(candLessons.length, fileTitles.size);
            if (score > bestScore) {
              secondScore = bestScore;
              bestScore = score;
              best = cand;
            } else if (score > secondScore) {
              secondScore = score;
            }
          }
          if (best && bestScore >= 0.5 && bestScore > secondScore + 0.2) {
            liveMod = best;
            summary.warnings.push(
              `The file's module code "${pmod.moduleCode || pmod.moduleTitle || 'unknown'}" no longer matches a module here, but its lessons match "${best.moduleCode || best.code} — ${best.moduleTitle || best.title}", so the edits were applied there.`
            );
          }
        }

        if (!liveMod) {
          summary.modulesUnmatchedInFile += 1;
          summary.warnings.push(
            `Module "${pmod.moduleCode || pmod.moduleTitle}" in the file did not match any module in this workflow — it may have been renamed or renumbered since the file was downloaded. Please re-download this module and edit the fresh copy.`
          );
          continue;
        }
        // A module heading with no recognised lessons would otherwise touch
        // nothing but risks confusion — warn and skip it.
        if (pmod.lessons.length === 0) {
          summary.warnings.push(
            `Module "${pmod.moduleCode || pmod.moduleTitle}" had no recognised lessons in the file — left unchanged.`
          );
          continue;
        }

        summary.modulesMatched += 1;
        touched.add(liveMod);
        if (!Array.isArray(liveMod.lessons)) liveMod.lessons = [];
        // Match lessons by title FIRST, then by number. Title is stable across
        // a Word edit that deletes/reorders lessons (which shifts numbers), so
        // matching by number alone could update the wrong lesson. Each live
        // lesson is consumed at most once.
        const liveByTitleL = new Map<string, any>();
        const liveByNumber = new Map<number, any>();
        liveMod.lessons.forEach((l: any) => {
          if (l.lessonTitle) liveByTitleL.set(norm(l.lessonTitle), l);
          liveByNumber.set(l.lessonNumber, l);
        });
        const consumed = new Set<any>();
        // Collapse "matched by position, title differs" notes into ONE summary
        // per module — a restructured module can otherwise emit 30+ near-identical
        // warnings that bury the dialog's action button.
        const positional: Array<{ num: number; fileTitle: string; existingTitle: string }> = [];

        for (const pl of pmod.lessons) {
          const byTitle = pl.lessonTitle ? liveByTitleL.get(norm(pl.lessonTitle)) : undefined;
          const byNumber = liveByNumber.get(pl.lessonNumber);
          const titleMatchesNumber =
            byNumber && pl.lessonTitle && norm(byNumber.lessonTitle) === norm(pl.lessonTitle);
          let live: any;
          if (titleMatchesNumber && !consumed.has(byNumber)) {
            // Strongest signal: same position AND same title (the common case,
            // e.g. only duration/objectives edited). No warning.
            live = byNumber;
          } else if (byTitle && !consumed.has(byTitle)) {
            // Title is stable across a delete/reorder that shifts numbers.
            live = byTitle;
          } else if (byNumber && !consumed.has(byNumber)) {
            live = byNumber;
            if (pl.lessonTitle && norm(byNumber.lessonTitle) !== norm(pl.lessonTitle)) {
              positional.push({
                num: pl.lessonNumber,
                fileTitle: pl.lessonTitle,
                existingTitle: byNumber.lessonTitle,
              });
            }
          }
          if (live) {
            consumed.add(live);
            applyParsedLessonFields(live, pl, liveMod.moduleCode || liveMod.code);
            summary.lessonsUpdated += 1;
          } else {
            const newLesson: any = makeBlankLesson(
              pl.lessonNumber || liveMod.lessons.length + 1,
              pl.lessonTitle || 'New lesson',
              pl.duration && pl.duration > 0 ? pl.duration : 90
            );
            applyParsedLessonFields(newLesson, pl, liveMod.moduleCode || liveMod.code);
            liveMod.lessons.push(newLesson);
            summary.lessonsAdded += 1;
          }
        }

        // One summary note per module instead of one per lesson.
        if (positional.length > 0) {
          const eg = positional[0];
          summary.warnings.push(
            `Module ${liveMod.moduleCode || liveMod.code}: ${positional.length} lesson${
              positional.length > 1 ? 's were' : ' was'
            } updated by position because the title${
              positional.length > 1 ? 's differ' : ' differs'
            } from the stored version — please check the order. e.g. lesson ${eg.num}: "${
              eg.fileTitle
            }" replaced "${eg.existingTitle}".`
          );
        }

        // Renumber + recompute the module's totals.
        liveMod.lessons.sort((a: any, b: any) => (a.lessonNumber || 0) - (b.lessonNumber || 0));
        liveMod.lessons.forEach((l: any, i: number) => {
          l.lessonNumber = i + 1;
        });
        liveMod.totalLessons = liveMod.lessons.length;
        liveMod.totalContactHours = liveMod.lessons.reduce(
          (s: number, l: any) => s + (l.duration || 0) / 60,
          0
        );
      }

      // Store every module the import touched, then recompute the summary from the stubs.
      for (const plan of touched) {
        // An imported module's lesson count is what the file says it is, so the module is
        // not left looking short of a target derived from its contact hours.
        plan.plannedLessonCount = (plan.lessons || []).length;
        await saveModulePlan(id, plan);
      }
      await refreshAggregates(id);

      loggingService.info('Step 10 re-import applied', { workflowId: id, summary });
      res.json({ success: true, data: summary });
    } catch (error: any) {
      loggingService.error('Step 10 import failed', { error: error?.message || error });
      res
        .status(500)
        .json({ success: false, error: error?.message || 'Failed to import lesson plans' });
    }
  });
});

/**
 * POST /api/v3/workflow/:id/step10/module/:moduleId/regenerate
 * Wipe an existing module's lesson plans and queue a fresh generation that picks
 * up the latest module title/description/MLOs. Use this after editing a module
 * (e.g. removing "UK" from titles) so the lesson plans reflect the new context.
 */
router.post(
  '/:id/step10/module/:moduleId/regenerate',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, moduleId } = req.params;
      const userId = (req as any).user?.id || (req as any).user?.userId;

      // Snapshot the current step10 so the per-module regenerate is undoable.
      await snapshotStep(id, 10);

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }

      const module = workflow.step10?.moduleLessonPlans?.find((m: any) => m.moduleId === moduleId);
      if (!module) {
        return res.status(404).json({
          success: false,
          error: 'No existing lesson plan for this module — use the standard generate flow',
        });
      }

      const removed = await regenerateStep10Modules(id, [moduleId], userId);
      if (removed === 0) {
        return res.status(500).json({
          success: false,
          error: 'Failed to clear existing lesson plan',
        });
      }

      res.json({
        success: true,
        data: { moduleId, modulesQueued: removed },
        message: 'Module lesson plans cleared and regeneration queued. This will take 2–5 minutes.',
      });
    } catch (error) {
      loggingService.error('Error regenerating module lesson plans', {
        error: error instanceof Error ? error.message : String(error),
      });
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Failed to regenerate module',
      });
    }
  }
);

/**
 * POST /api/v3/workflow/:id/approve
 * Approve workflow and mark as ready for final download
 */
router.post('/:id/approve', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const workflow = await CurriculumWorkflow.findById(req.params.id);
    if (!workflow) {
      return res.status(404).json({
        success: false,
        error: 'Workflow not found',
      });
    }

    if (!workflow.step10) {
      return res.status(400).json({
        success: false,
        error: 'Step 10 must be completed before approval',
      });
    }

    // Update workflow status
    workflow.status = 'approved';
    workflow.updatedAt = new Date();
    await workflow.save();

    loggingService.info('Workflow approved', {
      workflowId: workflow._id,
      projectName: workflow.projectName,
    });

    res.json({
      success: true,
      data: workflow,
      message: 'Workflow approved successfully',
    });
  } catch (error) {
    loggingService.error('Error approving workflow', { error });
    res.status(500).json({
      success: false,
      error: 'Failed to approve workflow',
    });
  }
});

// ============================================================================
// DELETE WORKFLOW
// ============================================================================

/**
 * DELETE /api/v3/workflow/:id
 * Deletes a programme by hiding it: the workflow and its lesson plans are kept, with
 * `deletedAt` set, and every read leaves it out (utils/softDelete). The request must name the
 * programme (`confirmName`, the project name), and only its owner or an administrator may
 * delete it. This used to erase the programme for good, with no sign-in or confirmation.
 */
router.delete('/:id', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const workflowId = req.params.id;
    if (!isValidObjectId(workflowId)) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow) {
      return res.status(404).json({ success: false, error: 'Workflow not found' });
    }

    const user = (req as any).user;
    const userId = String(user?.id || user?.userId || '');
    const isOwner = !!userId && String(workflow.createdBy) === userId;
    if (user?.role !== 'administrator' && !isOwner) {
      return res.status(403).json({
        success: false,
        error: 'Only the programme’s owner or an administrator can delete it',
      });
    }

    const problem = deleteConfirmationProblem(
      { projectName: workflow.projectName, id: workflowId },
      req.body?.confirmName ?? req.query.confirm
    );
    if (problem) {
      return res
        .status(400)
        .json({ success: false, error: problem, code: 'CONFIRM_NAME_REQUIRED' });
    }

    // A generation still running would lose its output and leave the step stuck on restore.
    if (await hasActiveGeneration(workflowId)) {
      return res.status(409).json({
        success: false,
        error: 'A step of this programme is still generating. Delete it once that has finished.',
        code: 'GENERATION_IN_PROGRESS',
      });
    }

    await CurriculumWorkflow.updateOne(
      { _id: workflow._id },
      { $set: { deletedAt: new Date(), deletedBy: userId || 'unknown' } }
    );

    loggingService.info('Workflow deleted (kept for recovery)', {
      workflowId,
      projectName: workflow.projectName,
      deletedBy: userId,
    });

    res.json({
      success: true,
      message: 'Programme deleted. It is kept, and an administrator can restore it.',
    });
  } catch (error) {
    loggingService.error('Error deleting workflow', { error });
    res.status(500).json({
      success: false,
      error: 'Failed to delete workflow',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/restore
 * An administrator brings back a deleted programme.
 */
router.post('/:id/restore', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    if ((req as any).user?.role !== 'administrator') {
      return res
        .status(403)
        .json({ success: false, error: 'Only an administrator can restore a programme' });
    }
    if (!isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, error: 'No deleted programme with that id' });
    }
    const restored = await CurriculumWorkflow.findOneAndUpdate(
      { _id: req.params.id, deletedAt: { $ne: null } },
      { $unset: { deletedAt: 1, deletedBy: 1 } },
      { new: true }
    ).select('projectName');
    if (!restored) {
      return res.status(404).json({ success: false, error: 'No deleted programme with that id' });
    }
    loggingService.info('Workflow restored', { workflowId: req.params.id });
    res.json({
      success: true,
      data: { id: String(restored._id), projectName: restored.projectName },
    });
  } catch (error) {
    loggingService.error('Error restoring workflow', { error });
    res.status(500).json({ success: false, error: 'Failed to restore workflow' });
  }
});

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

function calculateCreditEquivalencies(creditFramework: any) {
  if (!creditFramework) return null;

  const { totalHours } = creditFramework;

  return {
    ukCredits: Math.round(totalHours / 10),
    ects: Math.round(totalHours / 25),
    usSemester: Math.round(totalHours / 45),
    totalHours,
  };
}

/**
 * Typical authoring effort left across the remaining steps.
 *
 * This is an estimate of work, not a countdown — it is keyed to the step you are
 * on, so it holds steady while you work within a step and only drops when you
 * move to the next one. The UI labels it accordingly.
 *
 * It previously stopped at step 9 while the header read "of 14", so it silently
 * omitted lesson plans, decks, assignment packs and the exam — the longest part
 * of the workflow — and reported ~1.8 hours for a programme with far more left.
 */
function calculateRemainingTime(currentStep: number): string {
  const stepTimes: Record<number, number> = {
    1: 20,
    2: 15,
    3: 20,
    4: 30,
    5: 10,
    6: 8,
    7: 20,
    8: 15,
    9: 5,
    10: 15,
    11: 15,
    12: 20,
    13: 10,
    14: 1,
  };

  let remaining = 0;
  for (let i = currentStep; i <= WORKFLOW_TOTAL_STEPS; i++) {
    remaining += stepTimes[i] || 0;
  }

  if (remaining <= 60) {
    return `~${remaining} minutes`;
  }
  return `~${Math.round((remaining / 60) * 10) / 10} hours`;
}

// ============================================================================
// ANALYTICS
// ============================================================================

/**
 * GET /api/v3/workflow/analytics/dashboard
 * Get comprehensive dashboard metrics for admin
 */
router.get('/analytics/dashboard', async (req: Request, res: Response) => {
  try {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    // Total workflows
    const totalWorkflows = await CurriculumWorkflow.countDocuments();

    // Workflows by status
    const workflowsByStatus = await CurriculumWorkflow.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]);

    // Completed workflows (step9_complete or published)
    const completedWorkflows = await CurriculumWorkflow.countDocuments({
      status: { $in: ['step9_complete', 'review_pending', 'published'] },
    });

    // In progress workflows
    const inProgressWorkflows = await CurriculumWorkflow.countDocuments({
      status: { $nin: ['step9_complete', 'review_pending', 'published'] },
    });

    // Published workflows
    const publishedWorkflows = await CurriculumWorkflow.countDocuments({
      status: 'published',
    });

    // Workflows created per day (last 30 days)
    const workflowsPerDay = await CurriculumWorkflow.aggregate([
      { $match: { createdAt: { $gte: thirtyDaysAgo } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    // Step distribution (current step of in-progress workflows)
    const stepDistribution = await CurriculumWorkflow.aggregate([
      { $match: { status: { $nin: ['step9_complete', 'published'] } } },
      { $group: { _id: '$currentStep', count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]);

    // Average completion time (in minutes)
    const completedWithTime = await CurriculumWorkflow.find({
      completedAt: { $exists: true },
      createdAt: { $exists: true },
    });

    let avgCompletionTime = 0;
    if (completedWithTime.length > 0) {
      const totalTime = completedWithTime.reduce((sum, w) => {
        if (w.completedAt && w.createdAt) {
          return sum + (w.completedAt.getTime() - w.createdAt.getTime()) / 60000;
        }
        return sum;
      }, 0);
      avgCompletionTime = Math.round(totalTime / completedWithTime.length);
    }

    // Recent workflows
    const recentWorkflows = await CurriculumWorkflow.find()
      .sort({ createdAt: -1 })
      .limit(10)
      .select('projectName status currentStep createdAt updatedAt');

    // Workflows created this week vs last week
    const thisWeekWorkflows = await CurriculumWorkflow.countDocuments({
      createdAt: { $gte: sevenDaysAgo },
    });

    const twoWeeksAgo = new Date();
    twoWeeksAgo.setDate(twoWeeksAgo.getDate() - 14);
    const lastWeekWorkflows = await CurriculumWorkflow.countDocuments({
      createdAt: { $gte: twoWeeksAgo, $lt: sevenDaysAgo },
    });

    // Calculate growth percentage
    const growthPercentage =
      lastWeekWorkflows > 0
        ? (((thisWeekWorkflows - lastWeekWorkflows) / lastWeekWorkflows) * 100).toFixed(1)
        : thisWeekWorkflows > 0
          ? 100
          : 0;

    const chatPrice = MODEL_PRICES[priceKeyFor(config.openai.chatModel) ?? FALLBACK_PRICE_MODEL];

    // Get REAL API costs from analytics storage (last 30 days)
    const totalApiCost = await analyticsStorageService.getTotalCost(thirtyDaysAgo);
    const totalTokens = await analyticsStorageService.getTotalTokens(thirtyDaysAgo);

    // Calculate average cost per workflow
    const avgCostPerWorkflow = completedWorkflows > 0 ? totalApiCost / completedWorkflows : 0;

    res.json({
      success: true,
      data: {
        overview: {
          totalWorkflows,
          completedWorkflows,
          inProgressWorkflows,
          publishedWorkflows,
          avgCompletionTime,
          thisWeekWorkflows,
          growthPercentage: parseFloat(String(growthPercentage)),
        },
        statusBreakdown: workflowsByStatus.reduce((acc: any, item: any) => {
          acc[item._id] = item.count;
          return acc;
        }, {}),
        workflowsPerDay: workflowsPerDay.map((d: any) => ({
          date: d._id,
          count: d.count,
        })),
        stepDistribution: stepDistribution.map((s: any) => ({
          step: s._id,
          count: s.count,
        })),
        recentWorkflows: recentWorkflows.map((w: any) => ({
          id: w._id,
          name: w.projectName,
          status: w.status,
          currentStep: w.currentStep,
          createdAt: w.createdAt,
          updatedAt: w.updatedAt,
        })),
        costs: {
          totalApiCost: totalApiCost.toFixed(4),
          totalTokens: Math.round(totalTokens),
          avgPerWorkflow: avgCostPerWorkflow.toFixed(4),
          model: config.openai.chatModel,
          // Halfway between the input and output price, per thousand tokens.
          costPer1kTokens: (chatPrice.input + chatPrice.output) / 2 / 1000,
        },
        timestamp: new Date().toISOString(),
      },
    });
  } catch (error) {
    loggingService.error('Error fetching workflow analytics', { error });
    res.status(500).json({
      success: false,
      error: 'Failed to fetch analytics',
    });
  }
});

// ============================================================================
// CANVAS AI EDITING ROUTES
// ============================================================================

/**
 * POST /api/v3/workflow/canvas-edit
 * AI-powered canvas editing - processes user edit requests and generates proposals
 */
router.post('/canvas-edit', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { workflowId, stepNumber, userMessage, editTarget, context } = req.body;

    if (!workflowId || !stepNumber || !userMessage) {
      return res.status(400).json({
        success: false,
        error: 'workflowId, stepNumber, and userMessage are required',
      });
    }

    loggingService.info('Canvas AI edit request', { workflowId, stepNumber, editTarget });

    // Call the AI service to generate edit proposals
    const result = await workflowService.canvasEdit({
      workflowId,
      stepNumber,
      userMessage,
      editTarget,
      context,
    });

    res.json({
      success: true,
      message: result.message,
      proposedChanges: result.proposedChanges,
      suggestions: result.suggestions,
    });
  } catch (error: any) {
    loggingService.error('Canvas AI edit failed', { error });
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to process edit request',
    });
  }
});

/**
 * POST /api/v3/workflow/replace-source
 * Request AI to generate a replacement source for a rejected one
 */
router.post('/replace-source', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { workflowId, rejectedSourceId, moduleId } = req.body;

    if (!workflowId || !rejectedSourceId) {
      return res.status(400).json({
        success: false,
        error: 'workflowId and rejectedSourceId are required',
      });
    }

    loggingService.info('Replacement source request', { workflowId, rejectedSourceId, moduleId });

    // Call the AI service to generate a replacement source
    const result = await workflowService.generateReplacementSource({
      workflowId,
      rejectedSourceId,
      moduleId,
    });

    res.json({
      success: true,
      data: {
        replacementSource: result.replacementSource,
      },
    });
  } catch (error: any) {
    loggingService.error('Replacement source generation failed', { error });
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to generate replacement source',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/prompt-capture  { step, moduleIndex?, variant? }
 *
 * The exact prompts a step would send for this programme, with its knowledge-base passages,
 * occupations and settings expanded, captured without calling the model and without writing
 * anything (workflowService.capturePromptsForStep). For reviewers who need to see what the
 * model is actually given, not the template.
 */
router.post('/:id/prompt-capture', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const step = Number(req.body?.step);
    const moduleIndex =
      req.body?.moduleIndex === undefined ? undefined : Number(req.body.moduleIndex);
    const variant = typeof req.body?.variant === 'string' ? req.body.variant : undefined;
    if (![1, 2, 3, 4, 6, 7].includes(step)) {
      return res
        .status(400)
        .json({ success: false, error: 'step must be one of 1, 2, 3, 4, 6, 7' });
    }
    if (moduleIndex !== undefined && (!Number.isInteger(moduleIndex) || moduleIndex < 0)) {
      return res.status(400).json({ success: false, error: 'moduleIndex must be a whole number' });
    }
    const result = await workflowService.capturePromptsForStep(req.params.id, step, {
      moduleIndex,
      variant,
    });
    res.json({ success: true, data: { step, moduleIndex, variant, ...result } });
  } catch (error: any) {
    loggingService.error('Prompt capture failed', { error: error?.message });
    res.status(500).json({ success: false, error: error?.message || 'Prompt capture failed' });
  }
});

/**
 * POST /api/v3/workflow/upload-framework
 * Upload a custom framework document for a specific workflow
 */
router.post('/upload-framework', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { workflowId, type } = req.body;
    const file = (req as any).file;

    if (!workflowId) {
      return res.status(400).json({
        success: false,
        error: 'workflowId is required',
      });
    }

    loggingService.info('Framework upload request', {
      workflowId,
      type,
      fileName: file?.originalname,
    });

    // This endpoint used to answer "uploaded" and discard the file: nothing stored it, and Step 2
    // never read it, so a faculty member who uploaded the CIPD Profession Map believed the
    // competency framework was built from it (found 18 October 2026). Until uploads are
    // ingested into the programme's knowledge base, it says so instead.
    res.status(501).json({
      success: false,
      error:
        'Uploading framework documents is not available yet: the file would not be used by Step 2. Name the framework in the list instead, or send the document to the team to add to the knowledge base.',
    });
  } catch (error: any) {
    loggingService.error('Framework upload failed', { error });
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to upload framework',
    });
  }
});

/**
 * POST /api/v3/workflow/:id/apply-edit
 * Apply canvas AI edit changes to the workflow
 */
router.post('/:id/apply-edit', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { stepNumber, itemId, sectionId, fieldPath, newContent } = req.body;

    if (!stepNumber || !newContent) {
      return res.status(400).json({
        success: false,
        error: 'stepNumber and newContent are required',
      });
    }
    // An uploaded edited file can change a great deal at once: the step as it was is kept in
    // its version history first, so the upload can be undone (services/editedStepFile).
    if (req.body.snapshotFirst === true) await snapshotStep(id, Number(stepNumber));

    loggingService.info('Applying canvas edit', { workflowId: id, stepNumber, itemId, fieldPath });

    // Find and update the workflow
    const workflow = await CurriculumWorkflow.findById(id);
    if (!workflow) {
      return res.status(404).json({
        success: false,
        error: 'Workflow not found',
      });
    }

    // Apply the edit based on step and target
    const stepKey = `step${stepNumber}` as keyof typeof workflow;
    const stepData = (workflow as any)[stepKey];

    if (!stepData) {
      return res.status(400).json({
        success: false,
        error: `Step ${stepNumber} data not found`,
      });
    }

    // Log the incoming changes for debugging
    loggingService.info('Canvas edit newContent', {
      newContentKeys: Object.keys(newContent || {}),
      newContentPreview: JSON.stringify(newContent).substring(0, 500),
    });

    // =====================================================
    // FLEXIBLE UPDATE SYSTEM - Handle any change to any step
    // =====================================================

    // Module IDs flagged by AI for regeneration (Step 10) — processed after save
    const modulesToRegenerate: string[] = [];

    // Track applied vs rejected updates so the response surfaces "the AI's
    // match criteria didn't find anything" instead of silently returning
    // success when nothing was actually changed.
    let appliedCount = 0;
    const rejected: Array<{
      step: number;
      path?: string;
      action?: string;
      match?: any;
      reason: string;
    }> = [];
    const noteApplied = () => {
      appliedCount += 1;
    };
    const noteRejected = (u: any, reason: string) => {
      rejected.push({
        step: u.step,
        path: u.path,
        action: u.action,
        match: u.match,
        reason,
      });
    };

    // Process the new "updates" array format for flexible editing
    if (newContent.updates && Array.isArray(newContent.updates)) {
      // Step 10's lesson bodies live in their own collection. They are loaded once for the
      // whole batch and written back after it: reloading per update would discard the edits
      // made by the updates before it.
      let step10Plans: any[] | null = null;
      const editedPlans = new Set<any>();

      for (const update of newContent.updates) {
        const targetStep = update.step || stepNumber;
        const targetStepKey = `step${targetStep}`;
        const targetStepData = (workflow as any)[targetStepKey];

        if (!targetStepData) {
          loggingService.warn('Target step not found', { targetStep });
          noteRejected(update, `Step ${targetStep} has not been generated yet`);
          continue;
        }

        loggingService.info('Processing update', {
          step: targetStep,
          path: update.path,
          action: update.action,
        });

        // Step 12 packs are found by module and keyed by delivery variant, which the generic
        // handling below cannot reach: see utils/step12Edit.
        // The packs live in their own collection (services/step12Store): the edit is applied
        // to the stored content, and the changed module's row and stub are rewritten.
        if (targetStep === 12 && update.path === 'moduleAssignmentPacks') {
          const entries: any[] = targetStepData.moduleAssignmentPacks || [];
          const current = hydratePackEntries(entries, await loadPackRows(id));
          const result = applyStep12Edit(current, update);
          if ('problem' in result) {
            noteRejected(update, result.problem);
          } else {
            const next: any[] = [];
            for (let i = 0; i < result.packs.length; i++) {
              next.push(
                result.packs[i] === current[i] ? entries[i] : await savePackRow(id, result.packs[i])
              );
            }
            targetStepData.moduleAssignmentPacks = next;
            workflow.markModified(targetStepKey);
            noteApplied();
          }
          continue;
        }
        if (targetStep === 11) {
          noteRejected(update, 'slides are edited on the PowerPoint step, not from the chat');
          continue;
        }

        // =====================================================
        // STEP 10 SPECIAL HANDLING - Lesson plans use moduleId/lessonId
        // and support flat lookup across modules via globalLessonNumber
        // =====================================================
        if (targetStep === 10) {
          // Matching against the stubs on the workflow would find no lesson to edit and
          // report every change as unmatched.
          if (step10Plans === null) step10Plans = await loadModulePlans(id);
          const moduleLessonPlans: any[] = step10Plans;

          // Action: regenerate one module's lesson plans
          if (update.action === 'regenerate' && update.match?.moduleId) {
            modulesToRegenerate.push(update.match.moduleId);
            noteApplied();
            loggingService.info('Step 10 module flagged for regeneration', {
              moduleId: update.match.moduleId,
            });
            continue;
          }

          // Path: moduleLessonPlans.lessons — update/add/delete a specific lesson
          if (update.path === 'moduleLessonPlans.lessons') {
            const matchCriteria = { ...(update.match || {}) };
            const moduleIdHint = matchCriteria.moduleId;
            delete matchCriteria.moduleId;

            // Locate the lesson across all modules (or just the hinted module)
            const candidateModules = moduleIdHint
              ? moduleLessonPlans.filter((m: any) => m.moduleId === moduleIdHint)
              : moduleLessonPlans;

            // Build a flat globalLessonNumber index so AI can match by global number
            let runningGlobalNumber = 0;
            const lessonIndex: Array<{ module: any; lesson: any; globalLessonNumber: number }> = [];
            moduleLessonPlans.forEach((m: any) => {
              (m.lessons || []).forEach((l: any) => {
                runningGlobalNumber += 1;
                lessonIndex.push({ module: m, lesson: l, globalLessonNumber: runningGlobalNumber });
              });
            });

            const matchesLesson = (lesson: any, mod: any, globalNum: number) => {
              return Object.keys(matchCriteria).every((key) => {
                if (key === 'globalLessonNumber') {
                  return globalNum === Number(matchCriteria[key]);
                }
                if (key === 'lessonNumber') {
                  return lesson.lessonNumber === Number(matchCriteria[key]);
                }
                if (typeof lesson[key] === 'string' && typeof matchCriteria[key] === 'string') {
                  return lesson[key].toLowerCase() === matchCriteria[key].toLowerCase();
                }
                return lesson[key] === matchCriteria[key];
              });
            };

            if (update.action === 'update') {
              const hit = lessonIndex.find(
                ({ lesson, module, globalLessonNumber }) =>
                  (!moduleIdHint || module.moduleId === moduleIdHint) &&
                  matchesLesson(lesson, module, globalLessonNumber)
              );
              if (hit) {
                Object.assign(hit.lesson, update.changes || {});
                editedPlans.add(hit.module);
                noteApplied();
                loggingService.info('Step 10 lesson updated via canvas', {
                  moduleId: hit.module.moduleId,
                  lessonId: hit.lesson.lessonId,
                  changedFields: Object.keys(update.changes || {}),
                });
              } else {
                noteRejected(update, 'no Step 10 lesson matched the supplied criteria');
                loggingService.warn('Step 10 lesson not found for update', {
                  match: update.match,
                });
              }
            } else if (update.action === 'delete') {
              let deleted = false;
              for (const m of candidateModules) {
                const idx = (m.lessons || []).findIndex((l: any, i: number) =>
                  matchesLesson(
                    l,
                    m,
                    lessonIndex.find((x) => x.lesson === l)?.globalLessonNumber ?? -1
                  )
                );
                if (idx !== -1) {
                  m.lessons.splice(idx, 1);
                  m.totalLessons = m.lessons.length;
                  m.totalContactHours = m.lessons.reduce(
                    (sum: number, l: any) => sum + (l.duration || 0) / 60,
                    0
                  );
                  m.plannedLessonCount = m.lessons.length;
                  editedPlans.add(m);
                  deleted = true;
                  break;
                }
              }
              if (deleted) noteApplied();
              else noteRejected(update, 'no Step 10 lesson matched for deletion');
            }
            continue;
          }

          // Path: moduleLessonPlans (top-level module entry edits, e.g. moduleTitle)
          if (update.path === 'moduleLessonPlans' && update.action === 'update' && update.match) {
            const mod = moduleLessonPlans.find((m: any) =>
              Object.keys(update.match).every((k) => m[k] === update.match[k])
            );
            if (mod) {
              Object.assign(mod, update.changes || {});
              editedPlans.add(mod);
              noteApplied();
            } else {
              noteRejected(update, 'no Step 10 module matched the supplied criteria');
            }
            continue;
          }
        }

        // Handle "set" action for direct field updates
        if (update.action === 'set' && update.path && update.value !== undefined) {
          (workflow as any)[targetStepKey][update.path] = update.value;
          workflow.markModified(targetStepKey);
          noteApplied();
          loggingService.info('Field set', {
            step: targetStep,
            path: update.path,
            value: update.value,
          });
        }

        // Handle array operations (update, add, delete)
        else if (
          update.path &&
          targetStepData[update.path] &&
          Array.isArray(targetStepData[update.path])
        ) {
          const arr = targetStepData[update.path];

          if (update.action === 'update' && update.match) {
            // Find item by matching any field
            const itemIdx = arr.findIndex((item: any) => {
              return Object.keys(update.match).every((key) => {
                // Case-insensitive string comparison
                if (typeof item[key] === 'string' && typeof update.match[key] === 'string') {
                  return (
                    item[key].toLowerCase().includes(update.match[key].toLowerCase()) ||
                    update.match[key].toLowerCase().includes(item[key].toLowerCase())
                  );
                }
                return item[key] === update.match[key];
              });
            });

            if (itemIdx !== -1) {
              arr[itemIdx] = { ...arr[itemIdx], ...update.changes };
              workflow.markModified(targetStepKey);
              noteApplied();
              loggingService.info('Item updated in array', {
                step: targetStep,
                path: update.path,
                itemIdx,
                changes: update.changes,
              });
            } else {
              noteRejected(update, 'no item in array matched the supplied criteria');
              loggingService.warn('No matching item found for update', { match: update.match });
            }
          } else if (update.action === 'add' && update.item) {
            // Add new item with unique ID if missing
            if (!update.item.id) {
              update.item.id = `${update.path}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
            }
            arr.push(update.item);
            workflow.markModified(targetStepKey);
            noteApplied();
            loggingService.info('Item added to array', {
              step: targetStep,
              path: update.path,
              item: update.item,
            });
          } else if (update.action === 'delete' && update.match) {
            const itemIdx = arr.findIndex((item: any) => {
              return Object.keys(update.match).every((key) => item[key] === update.match[key]);
            });
            if (itemIdx !== -1) {
              arr.splice(itemIdx, 1);
              workflow.markModified(targetStepKey);
              noteApplied();
              loggingService.info('Item deleted from array', {
                step: targetStep,
                path: update.path,
                itemIdx,
              });
            } else {
              noteRejected(update, 'no item in array matched the supplied criteria');
            }
          } else {
            noteRejected(update, `unsupported action "${update.action}" or missing payload`);
          }
        }

        // Handle NESTED paths like "modules.mlos", "modules.topics", "quizzes.questions"
        else if (update.path && update.path.includes('.')) {
          const pathParts = update.path.split('.');
          const parentArrayName = pathParts[0]; // e.g., "modules"
          const childArrayName = pathParts[1]; // e.g., "mlos", "topics"

          const parentArray = targetStepData[parentArrayName];
          if (parentArray && Array.isArray(parentArray)) {
            // Find the parent item (e.g., module)
            const parentMatch =
              update.match?.moduleId || update.match?.quizId || update.match?.caseId;
            let parentItem: any = null;

            if (parentMatch) {
              parentItem = parentArray.find((item: any) => item.id === parentMatch);
            } else if (update.match) {
              // Try to find by other match criteria
              parentItem = parentArray.find((item: any) => {
                return Object.keys(update.match).some(
                  (key) =>
                    !['moduleId', 'quizId', 'caseId'].includes(key) &&
                    item[key] === update.match[key]
                );
              });
            }

            if (
              parentItem &&
              parentItem[childArrayName] &&
              Array.isArray(parentItem[childArrayName])
            ) {
              const childArray = parentItem[childArrayName];

              if (update.action === 'update' && update.match) {
                // Find the child item by matching
                // Step 4 stores topics as plain strings, which have no `title` to match on, so
                // every topic edit came back "no item matched". A string child is matched as
                // its title.
                const childIdx = childArray.findIndex((rawChild: any) => {
                  const child = typeof rawChild === 'string' ? { title: rawChild } : rawChild;
                  const matchCriteria = { ...update.match };
                  delete matchCriteria.moduleId;
                  delete matchCriteria.quizId;
                  delete matchCriteria.caseId;
                  return Object.keys(matchCriteria).every((key) => {
                    if (typeof child[key] === 'string' && typeof matchCriteria[key] === 'string') {
                      return (
                        child[key].toLowerCase() === matchCriteria[key].toLowerCase() ||
                        child[key].toLowerCase().includes(matchCriteria[key].toLowerCase())
                      );
                    }
                    return child[key] === matchCriteria[key];
                  });
                });

                if (childIdx !== -1) {
                  const current = childArray[childIdx];
                  const renameOnly =
                    Object.keys(update.changes || {}).every((k) => k === 'title') &&
                    typeof update.changes?.title === 'string';
                  // A renamed string topic stays a string; one given other fields (hours, a
                  // description) becomes an object, which every topic reader accepts.
                  childArray[childIdx] =
                    typeof current === 'string'
                      ? renameOnly
                        ? update.changes.title
                        : { title: current, ...update.changes }
                      : { ...current, ...update.changes };
                  workflow.markModified(targetStepKey);
                  noteApplied();
                  loggingService.info('Nested item updated', {
                    step: targetStep,
                    parent: parentArrayName,
                    child: childArrayName,
                    childIdx,
                    changes: update.changes,
                  });
                } else {
                  noteRejected(update, `no ${childArrayName} item matched the supplied criteria`);
                  loggingService.warn('No matching nested item found', { match: update.match });
                }
              } else if (update.action === 'add' && update.item) {
                if (!update.item.id) {
                  update.item.id = `${childArrayName}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
                }
                childArray.push(update.item);
                workflow.markModified(targetStepKey);
                noteApplied();
                loggingService.info('Nested item added', {
                  step: targetStep,
                  parent: parentArrayName,
                  child: childArrayName,
                });
              } else if (update.action === 'delete' && update.match) {
                const matchCriteria = { ...update.match };
                delete matchCriteria.moduleId;
                delete matchCriteria.quizId;
                delete matchCriteria.caseId;
                const childIdx = childArray.findIndex((rawChild: any) => {
                  const child = typeof rawChild === 'string' ? { title: rawChild } : rawChild;
                  return Object.keys(matchCriteria).every(
                    (key) => child[key] === matchCriteria[key]
                  );
                });
                if (childIdx !== -1) {
                  childArray.splice(childIdx, 1);
                  workflow.markModified(targetStepKey);
                  noteApplied();
                  loggingService.info('Nested item deleted', {
                    step: targetStep,
                    parent: parentArrayName,
                    child: childArrayName,
                  });
                } else {
                  noteRejected(update, `no ${childArrayName} item matched for deletion`);
                }
              }
            } else {
              noteRejected(
                update,
                `parent ${parentArrayName} item or child ${childArrayName} array not found`
              );
              loggingService.warn('Parent item or child array not found', {
                parentMatch,
                parentFound: !!parentItem,
                childArrayName,
              });
            }
          }
        }

        // Handle nested object updates (non-array)
        else if (update.path && update.changes) {
          if (targetStepData[update.path]) {
            Object.assign(targetStepData[update.path], update.changes);
          } else {
            targetStepData[update.path] = update.changes;
          }
          workflow.markModified(targetStepKey);
          // This branch saved its change without counting it, so a request made only of such
          // changes was answered "nothing matched" and thrown away.
          noteApplied();
          loggingService.info('Object updated', { step: targetStep, path: update.path });
        } else {
          noteRejected(update, 'the change named nothing that can be edited');
        }
      }

      // Write back every Step 10 module the batch touched, then bring the summary and
      // validation on the workflow back in step with them.
      for (const plan of editedPlans) {
        await saveModulePlan(id, plan);
      }
      if (editedPlans.size > 0) await refreshAggregates(id);
    }

    // =====================================================
    // LEGACY SUPPORT - Handle old format for backwards compatibility
    // =====================================================

    // Handle legacy sources array (direct merge)
    if (newContent.sources && Array.isArray(newContent.sources)) {
      const existingSources = stepData.sources || [];
      newContent.sources.forEach((newSrc: any) => {
        const existingIdx = existingSources.findIndex((s: any) => s.id === newSrc.id);
        if (existingIdx !== -1) {
          existingSources[existingIdx] = { ...existingSources[existingIdx], ...newSrc };
        } else {
          if (!newSrc.id) {
            newSrc.id = `src-ai-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
          }
          existingSources.push(newSrc);
        }
      });
      stepData.sources = existingSources;
      workflow.markModified(`step${stepNumber}`);
    }

    // Handle legacy moduleTitleUpdates
    if (newContent.moduleTitleUpdates && Array.isArray(newContent.moduleTitleUpdates)) {
      const step4Data = (workflow as any).step4;
      if (step4Data?.modules) {
        // A for-of rather than forEach: propagation now awaits a write to the lesson-plan
        // store, and forEach would leave that promise unhandled.
        for (const update of newContent.moduleTitleUpdates) {
          const moduleIdx = step4Data.modules.findIndex(
            (m: any) =>
              m.id === update.moduleId ||
              m.title === update.oldTitle ||
              m.title?.toLowerCase().includes((update.oldTitle || '').toLowerCase())
          );
          if (moduleIdx !== -1) {
            const oldTitle = step4Data.modules[moduleIdx].title;
            const moduleId = step4Data.modules[moduleIdx].id;

            if (update.newTitle) step4Data.modules[moduleIdx].title = update.newTitle;
            if (update.newDescription)
              step4Data.modules[moduleIdx].description = update.newDescription;

            // PROPAGATE TITLE CHANGE TO ALL STEPS
            await propagateModuleTitleChange(workflow, moduleId, oldTitle, update.newTitle);

            loggingService.info('Module title updated and propagated', {
              moduleId,
              oldTitle,
              newTitle: update.newTitle,
            });
          }
        }
        workflow.markModified('step4');
      }
    }

    // =====================================================
    // PROPAGATE CHANGES ACROSS ALL STEPS
    // =====================================================

    // If step 4 modules were updated via the updates array, propagate changes
    if (newContent.updates) {
      for (const update of newContent.updates) {
        if (
          update.step === 4 &&
          update.path === 'modules' &&
          update.action === 'update' &&
          update.changes?.title
        ) {
          // Find the module that was updated
          const step4Data = (workflow as any).step4;
          if (step4Data?.modules) {
            const module = step4Data.modules.find((m: any) => {
              if (update.match) {
                return Object.keys(update.match).some((key) => {
                  if (typeof m[key] === 'string' && typeof update.match[key] === 'string') {
                    return (
                      m[key].toLowerCase().includes(update.match[key].toLowerCase()) ||
                      update.match[key].toLowerCase().includes(m[key].toLowerCase())
                    );
                  }
                  return m[key] === update.match[key];
                });
              }
              return false;
            });

            if (module) {
              const oldTitle = Object.values(update.match)[0] as string;
              await propagateModuleTitleChange(workflow, module.id, oldTitle, update.changes.title);
            }
          }
        }
      }
    }

    // =====================================================
    // RECALCULATE STEP 5 VALIDATION AFTER A SOURCE OR OUTCOME EDIT
    // =====================================================
    // Step 5's checks read its sources and the Step 4 module outcomes they support, so an
    // edit to either step can change them and an edit to any other step cannot. This block
    // used to run after every canvas edit with its own older copy of the rules: a 50%
    // peer-review floor where the screen says 30%, outcome ids read from `mlo.code`, three
    // hand-written issue messages. It overwrote the computed report, so editing a lesson plan
    // could put "AGI Compliant" back on a programme failing two source checks. It now uses the
    // same rebuild as generation and the source editor.
    const editedStep = Number(stepNumber);
    if ((editedStep === 4 || editedStep === 5) && Array.isArray((workflow as any).step5?.sources)) {
      workflowService.rebuildStep5InPlace(workflow as any);
      loggingService.info('Step 5 validation recalculated after an edit', {
        workflowId: id,
        editedStep,
        agiCompliant: (workflow as any).step5?.agiCompliant,
      });
    }

    // If the AI returned an updates array but none of them actually matched
    // anything in the workflow, surface that as a 400. Previously we silently
    // returned success and the user saw an "Applied" status with no real
    // change — the source of "I tell it to edit but it doesn't edit" reports.
    const totalUpdates =
      newContent.updates && Array.isArray(newContent.updates) ? newContent.updates.length : 0;
    if (totalUpdates > 0 && appliedCount === 0) {
      loggingService.warn('Apply-edit produced no changes', {
        workflowId: id,
        rejected,
      });
      // A refusal with a specific reason (a slide edit, a field that cannot be set) says so;
      // the generic advice only fits an edit that matched nothing.
      const reasons = Array.from(
        new Set(rejected.map((r) => r.reason).filter((r) => !/matched/.test(r)))
      );
      return res.status(400).json({
        success: false,
        error: reasons.length
          ? `The change could not be applied: ${reasons.join('; ')}.`
          : "The AI's proposed edit didn't match any item in the workflow. Try rephrasing — include the exact code (e.g. PLO1, MOD202) or the verbatim text you want to change.",
        rejected,
        appliedCount: 0,
        totalUpdates,
      });
    }

    // An AI edit can add, change or remove outcomes and competencies just as the
    // per-item endpoints do, so the same derived state has to be rebuilt here —
    // otherwise the coverage report describes a PLO set that no longer exists
    // and the legacy competency mirror drifts out of sync again.
    syncStep2CompetencyMirror(workflow.step2);
    if (workflow.step3?.outcomes?.length) {
      refreshStep3Coverage(workflow.step3, workflow.step2, workflow.step1);
      workflow.markModified('step3');
    }
    workflow.markModified('step2');

    await workflow.save();

    loggingService.info('Canvas edit saved successfully', {
      workflowId: id,
      stepNumber,
      appliedCount,
      rejectedCount: rejected.length,
    });

    // =====================================================
    // STEP 10 REGENERATION — kick off after save
    // =====================================================
    let regenerationQueued = 0;
    if (modulesToRegenerate.length > 0) {
      try {
        regenerationQueued = await regenerateStep10Modules(
          id,
          modulesToRegenerate,
          (req as any).user?.id || (req as any).user?.userId
        );
      } catch (regenErr: any) {
        loggingService.error('Failed to queue step 10 regeneration after canvas edit', {
          error: regenErr?.message,
          workflowId: id,
          modulesToRegenerate,
        });
      }
    }

    // Build a user-friendly status message that reflects the partial-success case.
    let userMessage = `Applied ${appliedCount} of ${appliedCount} change${appliedCount === 1 ? '' : 's'}.`;
    if (rejected.length > 0 && appliedCount > 0) {
      userMessage = `Applied ${appliedCount} of ${appliedCount + rejected.length} changes. ${rejected.length} could not be applied and were skipped.`;
    } else if (regenerationQueued > 0) {
      userMessage = `Edit applied. ${regenerationQueued} module(s) queued for lesson plan regeneration.`;
    }

    res.json({
      success: true,
      message: userMessage,
      updatedStep: (workflow as any)[`step${stepNumber}`],
      modulesRegenerating: regenerationQueued,
      appliedCount,
      rejectedCount: rejected.length,
      rejected: rejected.length > 0 ? rejected : undefined,
    });
  } catch (error: any) {
    loggingService.error('Apply edit failed', { error });
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to apply edit',
    });
  }
});

// ============================================================================
// GENERIC STEP STATUS ENDPOINT (Steps 1-9)
// ============================================================================

/**
 * GET /api/v3/workflow/:id/step/:stepNumber/status
 * Poll background job status for any step 1-9
 */
router.get(
  '/:id/step/:stepNumber/status',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const { id, stepNumber } = req.params;
      const step = parseInt(stepNumber, 10);

      if (step < 1 || (step > 9 && step !== 13)) {
        return res.status(400).json({
          success: false,
          error: 'Step number must be between 1 and 9, or 13',
        });
      }

      const workflow = await CurriculumWorkflow.findById(id);
      if (!workflow) {
        return res.status(404).json({ success: false, error: 'Workflow not found' });
      }

      const jobStatus = await getStepJobStatus(step, id);
      const stepKey = `step${step}` as string;
      const stepData = (workflow as any)[stepKey];
      const hasData = !!stepData && Object.keys(stepData).length > 0;

      // A step that is still writing must not be reported as finished — but a step whose run
      // has died must not be reported as still running either.
      //
      // Bull job records expire, and once one is gone the job's state falls back to "there is
      // data, therefore it is done". Steps 7, 8 and 9 build up their output module by module
      // over the better part of an hour, so partial data is the normal state for most of a
      // run — and reporting it complete told an author her assessments were ready when 21 of
      // 46 modules had been written.
      //
      // The first version of this fix then let `in_progress` override everything, which
      // created the opposite failure: when a run died — a deploy, a restart, a crash — the
      // step was pinned to "processing" with no job and no data, and the screen showed
      // "Generating..." indefinitely. The second version reported `in_progress` with no job as
      // stalled, but approval marks the next step `in_progress` too, so a step that had only
      // been opened read as failed. Runs are now recorded on their own (stepRunStatus).
      const progress = (workflow.stepProgress || []).find((p: any) => p.step === step);
      const { status: overallStatus, stalled } = stepRunStatus({
        jobState: jobStatus?.state,
        hasData,
        progress,
        queueEnabled: !!stepQueue,
      });

      res.json({
        success: true,
        data: {
          workflowId: id,
          stepNumber: step,
          status: overallStatus,
          hasData,
          // The job's own reported percentage, or null when it has not reported one (Bull's
          // default 0 is "nothing reported yet", not "0% done"). Never an estimate.
          progress:
            typeof jobStatus?.progress === 'number' && jobStatus.progress > 0
              ? Math.min(100, jobStatus.progress)
              : null,
          // Set when the step was left marked in-progress by a run that is no longer
          // running. The work has to be started again; nothing will advance it on its own.
          stalled,
          // An earlier attempt of this run stopped and the queue is trying again: its reason, so
          // the page does not just say "Regenerating…" (services/stepRetry).
          retry: retryNotice(jobStatus),
          stalledReason: stalled
            ? `Step ${step} was left mid-run — its generation stopped without finishing, which usually means the service restarted. ${hasData ? 'Some output was saved.' : 'No output was saved.'} Run the step again to continue.`
            : undefined,
          job: jobStatus
            ? {
                jobId: jobStatus.jobId,
                state: jobStatus.state,
                progress: jobStatus.progress,
                attemptsMade: jobStatus.attemptsMade,
                failedReason: jobStatus.failedReason,
                processedOn: jobStatus.processedOn,
                finishedOn: jobStatus.finishedOn,
              }
            : null,
          stepData:
            overallStatus === 'completed'
              ? {
                  currentStep: workflow.currentStep,
                  workflowStatus: workflow.status,
                }
              : null,
        },
      });
    } catch (error) {
      loggingService.error('Error getting step status', {
        error: error instanceof Error ? error.message : String(error),
        workflowId: req.params.id,
        stepNumber: req.params.stepNumber,
      });
      res.status(500).json({ success: false, error: 'Failed to get step status' });
    }
  }
);

export default router;

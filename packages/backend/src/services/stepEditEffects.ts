/**
 * What else has to change when a step's content is edited: the copies of a module's title, the
 * figures counted from the content, the second copies the screens and Word files read, and the
 * lessons written from it. Shared by the edit forms (workflowRoutes) and the chat
 * (applyEditRoutes).
 */
import { CurriculumWorkflow } from '../models/CurriculumWorkflow';
import { loggingService } from './loggingService';
import { step3CoverageReport } from './outcomeCoverage';
import { countExamItems, refreshExamCounts } from './step13Validation';
import { deleteModulePlan, refreshAggregates, renameStoredModule } from './step10Store';
import { buildStep6Summary, groupCases, groupTerms } from './stepCopies';
import { summativeExamService } from './summativeExamService';
import { workflowService } from './workflowService';

/**
 * Propagate module title changes to all steps that store module info
 * This ensures data consistency across the entire workflow
 */
export async function propagateModuleTitleChange(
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

/**
 * Keep step2.attitudeItems — the legacy mirror of competencyItems — identical to
 * the array it mirrors. The two share ids, so once they diverge the KSC lookup
 * can serve pre-edit wording back under an edited item's id.
 */
export function syncStep2CompetencyMirror(step2: any): void {
  if (!step2) return;
  if (step2.competencyItems?.length) step2.attitudeItems = step2.competencyItems;
  const items = [step2.knowledgeItems, step2.skillItems, step2.competencyItems].flatMap(
    (list) => list || []
  );
  if (!items.length) return;
  step2.totalItems = items.length;
  step2.essentialCount = items.filter((i: any) => i.importance === 'essential').length;
}

/** Bring a step's second copies of its own content back in line with the content, unsaved. */
export function refreshStepCopies(workflow: any, step: 6 | 8 | 9): void {
  const data = workflow[`step${step}`];
  if (step === 6 && Array.isArray(data?.readings)) {
    workflow.step6 = {
      ...data,
      ...buildStep6Summary(data.readings, workflow.step4?.modules || [], {
        failedModules: data.failedModules || [],
        sources: workflow.step5?.sources || [],
      }),
    };
  } else if (step === 8 && Array.isArray(data?.caseStudies)) {
    Object.assign(data, groupCases(data.caseStudies));
  } else if (step === 9 && Array.isArray(data?.terms)) {
    Object.assign(data, groupTerms(data.terms, workflow.step4?.modules || []));
  }
}

const marksOf = (list: any[]) => list.reduce((sum, x) => sum + (Number(x?.marks) || 0), 0);

/**
 * The exam's totals, section table and marking scheme after its questions change. `before` is
 * the exam as it was: a marking-scheme entry is rewritten only when its own question changed.
 */
export function refreshExam(workflow: any, before: any): void {
  const exam = workflow.step13;
  for (const s of exam.sectionB || []) if (s.questions?.length) s.totalMarks = marksOf(s.questions);
  const scenarios = countExamItems(exam).sectionBScenarios ? exam.sectionB : [];
  const marks: Record<string, number> = {
    A: marksOf(exam.sectionA || []),
    B: scenarios.reduce((sum: number, s: any) => sum + (Number(s.totalMarks) || 0), 0),
    C: marksOf(exam.sectionC || []),
  };
  const totalMarks = marks.A + marks.B + marks.C;
  const next = refreshExamCounts(exam);
  next.overview = { ...next.overview, totalMarks };
  for (const row of next.overview.sectionBreakdown || []) {
    const letter = /^\s*section\s+([ABC])\b/i.exec(row?.section || '')?.[1]?.toUpperCase();
    if (letter) row.marks = marks[letter];
  }
  Object.assign(next.summary, {
    totalMarks,
    sectionAMarks: marks.A,
    sectionBMarks: marks.B,
    sectionCMarks: marks.C,
  });

  const schemeFor = (e: any): any =>
    summativeExamService.generateMarkingScheme(e.sectionA || [], e.sectionB, e.sectionC);
  const was = schemeFor(before);
  const now = schemeFor(next);
  const stored = next.markingScheme || {};
  const entries = (section: string, id: string) =>
    now[section]?.map((entry: any) => {
      const find = (list: any[]) => (list || []).find((x) => x?.[id] === entry[id]);
      const held = find(stored[section]);
      return held && JSON.stringify(find(was[section])) === JSON.stringify(entry) ? held : entry;
    });
  next.markingScheme = {
    ...stored,
    sectionA: entries('sectionA', 'questionId'),
    sectionB: entries('sectionB', 'scenarioId'),
    sectionC: entries('sectionC', 'taskId'),
  };
  workflow.step13 = next;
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
export function refreshStep3Coverage(step3: any, step2: any, step1: any): void {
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
 * Remove existing lesson plan entries for the given moduleIds and queue a Step 10 job
 * so the worker (or sync fallback) regenerates them with the latest module data.
 *
 * Returns the number of modules that were actually queued.
 */
export async function regenerateStep10Modules(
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

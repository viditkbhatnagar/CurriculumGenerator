/**
 * Single source of truth for "is step N done?" on the server side. Mirrors
 * the frontend helper at packages/frontend/src/lib/stepGating.ts.
 *
 * History: route gates used to inline `validStatuses` allowlists of
 * snapshot statuses (e.g. ['step9_complete', 'step10_pending', ...]) and
 * 400 if `workflow.status` wasn't in the list. Real workflows drift past
 * those statuses — Athira hit this 2026-05-13 on Fashion Design, where the
 * Step 9→10 gate 400'd ("Step 9 must be approved before proceeding to Step
 * 10") even though stepProgress[9].status was 'completed' and currentStep
 * was 14. Status alone is not authoritative.
 *
 * A step is considered done when ANY of these holds:
 *   - stepProgress[N].status is 'approved' or 'completed'
 *   - workflow.step{N}.approvedAt is set
 *   - workflow.currentStep has advanced past N
 *
 * Independent signals — if one drifts, the others stay correct.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function isStepDone(workflow: any, stepNumber: number): boolean {
  if (!workflow) return false;
  if (stepNumber < 1) return true;

  const sp = workflow.stepProgress?.find((p: any) => p.step === stepNumber);
  if (sp?.status === 'approved' || sp?.status === 'completed') return true;

  const stepDoc = workflow[`step${stepNumber}`];
  if (stepDoc?.approvedAt) return true;

  if ((workflow.currentStep ?? 0) > stepNumber) return true;

  return false;
}

/**
 * Moving a programme's position forward, never back.
 *
 * Every generation set `currentStep = N` and every approval of Steps 10-13 set `N + 1`, so
 * regenerating or re-approving an earlier step moved a finished programme back. Dr. Sherin
 * Thomas approved Step 12 of Applied Fashion Design, went back to rework Steps 7-9, and was
 * left at Step 9 with Step 12 shown in progress; the Step 13 gate (`currentStep < 12`) then
 * refused her summative exam (found 2026-10-06). The position now only moves forward, and a
 * step that is already done is never reopened.
 */
export const LAST_STEP = 14;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Workflowish = any;

function progressOf(workflow: Workflowish, step: number) {
  return (workflow.stepProgress || []).find((p: Workflowish) => p.step === step);
}

/** The programme has reached `step`: move its position there unless it is already further on. */
export function reachStep(workflow: Workflowish, step: number, status = `step${step}_complete`) {
  if (step >= (workflow.currentStep || 1)) {
    workflow.currentStep = Math.min(step, LAST_STEP);
    workflow.status = status;
  }
}

/** A step's content was generated: it is done, and the position does not move back. */
export function recordStepGenerated(workflow: Workflowish, step: number) {
  reachStep(workflow, step);
  clearStaleMark(workflow, step);
  const progress = progressOf(workflow, step);
  if (progress) {
    progress.status = 'completed';
    progress.startedAt = progress.startedAt || new Date();
    progress.completedAt = new Date();
    progress.error = undefined;
    progress.failedAt = undefined;
  }
}

/** A step's generation failed for good: shown as failed, with the reason, never as done. */
export function recordStepFailed(workflow: Workflowish, step: number, message: string) {
  const progress = progressOf(workflow, step);
  if (!progress) return;
  progress.status = 'failed';
  progress.error = message.slice(0, 1000);
  progress.failedAt = new Date();
}

/**
 * A step was approved: it is done, and the next step opens. The next step is only marked in
 * progress if nothing has happened to it yet; one already generated or approved stays so.
 * `opensNext: false` for a step whose approval does not move the position on (Step 13).
 */
export function recordStepApproved(
  workflow: Workflowish,
  step: number,
  { opensNext = true }: { opensNext?: boolean } = {}
) {
  const now = new Date();
  clearStaleMark(workflow, step);
  const progress = progressOf(workflow, step);
  if (progress) {
    progress.status = 'approved';
    progress.completedAt = now;
  } else if (Array.isArray(workflow.stepProgress)) {
    workflow.stepProgress.push({ step, status: 'approved', startedAt: now, completedAt: now });
  }

  const next = step + 1;
  if (!opensNext || next > LAST_STEP) {
    reachStep(workflow, step, `step${step}_complete`);
    return;
  }
  reachStep(workflow, next, `step${next}_pending`);
  const nextProgress = progressOf(workflow, next);
  if (nextProgress && !isStepDone(workflow, next) && nextProgress.status !== 'in_progress') {
    nextProgress.status = 'in_progress';
    nextProgress.startedAt = nextProgress.startedAt || now;
  }
}

/**
 * A generation that produced nothing is a failure. Thrown before anything is saved, so the
 * job fails, the step is marked failed with this message, and earlier content is left as it
 * was; it is never stored as a completed step with nothing in it.
 */
export function refuseEmpty(count: number, step: number, what: string): void {
  if (count > 0) return;
  throw new Error(
    `Step ${step} produced no ${what}. Nothing was saved; generate the step again, and if it keeps failing, report it.`
  );
}

/** The step was approved, not merely generated. */
export function isStepApproved(workflow: Workflowish, step: number): boolean {
  if (!workflow) return false;
  if (progressOf(workflow, step)?.status === 'approved') return true;
  return !!workflow[`step${step}`]?.approvedAt;
}

/** Fields on a step document that are bookkeeping, not generated content. */
const BOOKKEEPING = new Set(['lastError', 'approvedAt', 'approvedBy', 'regenerationStartedAt']);

/** The step has been generated before: it has content, or its progress says it finished. */
export function hasBeenGenerated(workflow: Workflowish, step: number): boolean {
  const status = progressOf(workflow, step)?.status;
  if (status === 'completed' || status === 'approved') return true;
  const doc = workflow?.[`step${step}`];
  if (!doc || typeof doc !== 'object') return false;
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return Object.keys(plain).some((k) => !BOOKKEEPING.has(k) && plain[k] != null);
}

/**
 * Why a step may not be generated yet, or null when it may.
 *
 * Logan Pacey (November 2026 re-tests): "steps moving on without approval". A generated step
 * counted as done, so the next one opened before anyone approved it; her logistics pilot ran
 * all 14 steps with only Step 11 approved. A step's first generation now needs the previous
 * step approved. Regenerating a step that already has content is still allowed, so programmes
 * already further on (the BBA, Athira's) are not locked out of their own steps.
 */
export function generationBlocker(workflow: Workflowish, step: number): string | null {
  if (step <= 1 || step > LAST_STEP) return null;
  if (isStepApproved(workflow, step - 1)) return null;
  if (hasBeenGenerated(workflow, step)) return null;
  return (
    `Step ${step - 1} has not been approved yet. Review and approve Step ${step - 1} ` +
    `before generating Step ${step}.`
  );
}

/** A step generated or approved again is no longer out of date (services/sourcesStaleness). */
function clearStaleMark(workflow: Workflowish, step: number): void {
  if (!workflow?.staleSteps?.[step]) return;
  const next = { ...workflow.staleSteps };
  delete next[step];
  workflow.staleSteps = next;
  workflow.markModified?.('staleSteps');
}

/**
 * A step a programme does not need.
 *
 * Rejin sir, 22 December 2026: "Some certificate courses do not include a final written
 * examination. Therefore, there should be an option to delete specific steps or sections that
 * are not applicable to a particular course." Only Step 8 could be recorded as not required,
 * and a programme with no exam could never be submitted: Step 13 refuses to generate when
 * Step 7 sets no exam, and submission required Step 13 to exist.
 *
 * Steps 1 to 7 and Step 10 cannot be left out: later steps are built from them. Step 8 keeps
 * its own approval route (services/step8Approval).
 */
import { isStepDone, recordStepApproved } from './stepGating';

/** The steps that may be left out, each with what it produces. */
export const OPTIONAL_STEPS: Record<number, string> = {
  9: 'a glossary',
  11: 'slide decks',
  12: 'assignment packs',
  13: 'a final written examination',
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Workflowish = any;

const BOOKKEEPING = new Set(['notRequired', 'setAside', 'approvedAt', 'approvedBy', 'lastError']);

const plainOf = (doc: Workflowish) =>
  doc && typeof doc.toObject === 'function' ? doc.toObject() : doc;

export const isNotRequired = (workflow: Workflowish, step: number): boolean =>
  !!workflow?.[`step${step}`]?.notRequired;

/**
 * For a download: a not-required step is left out, as if it had never been generated.
 * Changes the loaded copy only; the caller never saves it.
 */
export function withoutNotRequired<T>(workflow: T): T {
  const w = workflow as Workflowish;
  const leftOut = Object.keys(OPTIONAL_STEPS)
    .map(Number)
    .filter((step) => isNotRequired(w, step));
  for (const step of leftOut) w[`step${step}`] = undefined;
  // The download's list of open points says these were left out on purpose, not "missing".
  if (leftOut.length) w.stepsNotRequired = leftOut;
  return workflow;
}

/** Why the step may not be left out, or null when it may. */
export function notRequiredProblem(workflow: Workflowish, step: number): string | null {
  if (!OPTIONAL_STEPS[step]) {
    return step === 8
      ? 'Case studies are recorded as not required when Step 8 is approved.'
      : `Step ${step} cannot be left out: later steps are built from it.`;
  }
  if (!isStepDone(workflow, step - 1)) {
    return `Step ${step - 1} has not been approved yet. Approve it before leaving Step ${step} out.`;
  }
  return null;
}

/**
 * Record the step as not required. It counts as done and the next step opens. Content already
 * generated is set aside, not deleted, so exports leave it out and it can be brought back.
 */
export function markNotRequired(workflow: Workflowish, step: number, userId?: string): void {
  if (isNotRequired(workflow, step)) return;
  const key = `step${step}`;
  const plain = plainOf(workflow[key]);
  const hasContent =
    !!plain && Object.keys(plain).some((k) => !BOOKKEEPING.has(k) && plain[k] != null);
  const now = new Date();
  workflow[key] = {
    notRequired: { by: userId, at: now },
    approvedAt: now,
    approvedBy: userId,
    ...(hasContent ? { setAside: plain } : {}),
  };
  workflow.markModified?.(key);
  // Leaving the exam out does not open Step 14, as approving it does not.
  recordStepApproved(workflow, step, { opensNext: step !== 13 });
  workflow.markModified?.('stepProgress');
}

/** Bring the step back: its set-aside content returns, or it waits to be generated. */
export function markRequiredAgain(workflow: Workflowish, step: number): void {
  if (!isNotRequired(workflow, step)) return;
  const key = `step${step}`;
  const restored = plainOf(workflow[key])?.setAside;
  if (typeof workflow.set === 'function') workflow.set(key, restored);
  else workflow[key] = restored;
  workflow.markModified?.(key);
  const progress = (workflow.stepProgress || []).find((p: Workflowish) => p.step === step);
  if (progress) {
    progress.status = restored?.approvedAt ? 'approved' : restored ? 'completed' : 'in_progress';
    if (!restored) progress.completedAt = undefined;
    workflow.markModified?.('stepProgress');
  }
}

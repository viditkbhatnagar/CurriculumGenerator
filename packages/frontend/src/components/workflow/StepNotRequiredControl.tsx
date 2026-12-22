'use client';

import { useState } from 'react';
import { useSetStepNotRequired } from '@/hooks/useWorkflow';
import { CurriculumWorkflow } from '@/types/workflow';

/**
 * Leave out a step the programme does not need, or bring it back.
 *
 * Rejin sir, 22 December 2026: a certificate with no final written examination had no way to
 * drop that step. The server decides which steps may be left out
 * (backend services/stepNotRequired); Step 8 keeps its own control.
 */
const OPTIONAL_STEPS: Record<number, string> = {
  9: 'a glossary',
  11: 'slide decks',
  12: 'assignment packs',
  13: 'a final written examination',
};

type StepMark = { notRequired?: { at?: string }; setAside?: unknown } | undefined;

export default function StepNotRequiredControl({
  workflow,
  stepNumber,
}: {
  workflow: CurriculumWorkflow;
  stepNumber: number;
}) {
  const setNotRequired = useSetStepNotRequired();
  const [error, setError] = useState<string | null>(null);
  const what = OPTIONAL_STEPS[stepNumber];
  if (!what) return null;

  const step = (workflow as unknown as Record<string, StepMark>)[`step${stepNumber}`];
  const leftOut = !!step?.notRequired;
  const hasContent =
    !leftOut && !!step && Object.keys(step).some((k) => k !== 'approvedAt' && k !== 'approvedBy');

  const change = async (notRequired: boolean) => {
    setError(null);
    const question = notRequired
      ? `Record that this programme does not need ${what}? Step ${stepNumber} will count as complete.${
          hasContent
            ? ' What has been generated is set aside and left out of every download; it can be brought back.'
            : ''
        }`
      : `Bring Step ${stepNumber} back into this programme?`;
    if (!window.confirm(question)) return;
    try {
      await setNotRequired.mutateAsync({ id: workflow._id, stepNumber, notRequired });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The step could not be updated.');
    }
  };

  return (
    <section className="mx-6 mt-4 rounded-lg border border-teal-200 bg-teal-50/60 px-4 py-3 text-sm text-teal-800">
      {leftOut ? (
        <p>
          Step {stepNumber} is recorded as <strong>not required</strong> for this programme
          {step?.notRequired?.at
            ? ` (${new Date(step.notRequired.at).toLocaleDateString('en-GB')})`
            : ''}
          . It counts as complete and is left out of every download.{' '}
          <button
            onClick={() => change(false)}
            disabled={setNotRequired.isPending}
            className="underline hover:text-teal-600 disabled:opacity-50"
          >
            Bring this step back
          </button>
        </p>
      ) : (
        <p>
          Does this programme not need {what}?{' '}
          <button
            onClick={() => change(true)}
            disabled={setNotRequired.isPending}
            className="underline hover:text-teal-600 disabled:opacity-50"
          >
            Record Step {stepNumber} as not required
          </button>
        </p>
      )}
      {error && <p className="mt-2 text-red-600">{error}</p>}
    </section>
  );
}

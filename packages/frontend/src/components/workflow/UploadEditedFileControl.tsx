'use client';

import { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { CurriculumWorkflow } from '@/types/workflow';
import { appliedSummary } from '@/components/workflow/CanvasChatbot';

/**
 * Upload an edited copy of this step's file.
 *
 * Rejin sir, 22 December 2026: the upload should be at every stage, not only selected steps.
 * Steps 4 and 10 keep their own upload; the steps listed here share one
 * (backend services/editedStepFile). Nothing changes until the author applies the list shown.
 */
const STEPS = [1, 2, 3, 5, 6, 7, 8, 9, 11, 12, 13, 14];
/** Step 11 takes one lesson's deck, edited in PowerPoint; the other steps a document. */
const DECK_STEP = 11;

type Update = {
  step?: number;
  path?: string;
  action?: string;
  match?: Record<string, unknown>;
  changes?: Record<string, unknown>;
  value?: unknown;
  field?: string;
  item?: Record<string, unknown>;
  /** Written by the server for a slide, where the fields themselves would mean little. */
  summary?: string;
};
type Proposal = { message: string; proposedChanges?: { updates?: Update[] }; changes: number };

const describe = (u: Update): string =>
  u.summary ||
  [
    u.action || 'change',
    u.path,
    u.field,
    u.match ? Object.values(u.match).map(String).join(', ').slice(0, 80) : '',
  ]
    .filter(Boolean)
    .join(' · ') + newWording(u);

/** The new wording of a change, so the author can check it against the edit they made. */
function newWording(u: Update): string {
  const fields = u.changes || u.item;
  const parts = fields
    ? Object.entries(fields).map(
        ([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`
      )
    : u.value !== undefined
      ? [typeof u.value === 'string' ? u.value : JSON.stringify(u.value)]
      : [];
  const text = parts.join('; ');
  return text ? ` → ${text.length > 240 ? `${text.slice(0, 240)}…` : text}` : '';
}

export default function UploadEditedFileControl({
  workflow,
  stepNumber,
  onRefresh,
}: {
  workflow: CurriculumWorkflow;
  stepNumber: number;
  onRefresh: () => Promise<void>;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'reading' | 'applying' | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const step = (workflow as unknown as Record<string, { notRequired?: unknown } | undefined>)[
    `step${stepNumber}`
  ];
  if (!STEPS.includes(stepNumber) || !step || step.notRequired) return null;

  const failure = (err: unknown): string => {
    const e = err as { response?: { data?: { error?: string } }; message?: string };
    return e?.response?.data?.error || e?.message || 'That did not work. Try again.';
  };

  const read = async (file: File) => {
    setNote(null);
    setProposal(null);
    setBusy('reading');
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await api.post(
        `/api/v3/workflow/${workflow._id}/step/${stepNumber}/edited-file`,
        body,
        { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 5 * 60 * 1000 }
      );
      const data: Proposal = res.data.data;
      if (data.changes > 0) setProposal(data);
      else setNote(data.message || 'No difference from the stored step was found in that file.');
    } catch (err) {
      setNote(failure(err));
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const apply = async () => {
    if (!proposal) return;
    setBusy('applying');
    try {
      const res = await api.post(`/api/v3/workflow/${workflow._id}/apply-edit`, {
        stepNumber,
        sectionId: 'workflow',
        fieldPath: 'workflow',
        newContent: proposal.proposedChanges,
        // The step as it was is kept in its version history, so the upload can be undone.
        snapshotFirst: true,
      });
      setNote(appliedSummary(res.data));
      setProposal(null);
      await onRefresh();
    } catch (err) {
      setNote(failure(err));
    } finally {
      setBusy(null);
    }
  };

  const updates = proposal?.proposedChanges?.updates || [];

  return (
    <section className="mx-6 mt-4 rounded-lg border border-teal-200 bg-white px-4 py-3 text-sm text-teal-800">
      <p>
        {stepNumber === DECK_STEP
          ? 'Edited a lesson’s slides in PowerPoint?'
          : 'Edited this step’s file outside the system?'}{' '}
        <button
          onClick={() => fileInput.current?.click()}
          disabled={busy !== null}
          className="underline hover:text-teal-600 disabled:opacity-50"
        >
          {busy === 'reading' ? 'Reading the file…' : 'Upload the edited file'}
        </button>{' '}
        <span className="text-teal-600">
          {stepNumber === DECK_STEP
            ? '(one lesson’s .pptx, as downloaded here; the words of slides and notes are read)'
            : '(Word, PDF or text)'}
        </span>
      </p>
      <input
        ref={fileInput}
        type="file"
        accept={stepNumber === DECK_STEP ? '.pptx' : '.docx,.pdf,.md,.markdown,.txt'}
        className="hidden"
        onChange={(e) => e.target.files?.[0] && read(e.target.files[0])}
      />

      {proposal && (
        <div className="mt-3 rounded-lg bg-teal-50 p-3">
          <p className="font-medium">
            The file differs from the stored step in {proposal.changes} place
            {proposal.changes === 1 ? '' : 's'}. Check the list covers every edit you made.
          </p>
          <p className="mt-1 whitespace-pre-wrap">{proposal.message.replace(/\*\*/g, '')}</p>
          <ul className="mt-2 list-disc pl-5">
            {updates.map((u, i) => (
              <li key={i}>{describe(u)}</li>
            ))}
          </ul>
          <div className="mt-3 flex gap-3">
            <button
              onClick={apply}
              disabled={busy !== null}
              className="rounded-lg bg-teal-600 px-3 py-1.5 text-white hover:bg-teal-500 disabled:opacity-50"
            >
              {busy === 'applying'
                ? 'Applying…'
                : `Apply ${proposal.changes} change${proposal.changes === 1 ? '' : 's'}`}
            </button>
            <button
              onClick={() => setProposal(null)}
              disabled={busy !== null}
              className="rounded-lg border border-teal-300 px-3 py-1.5 hover:bg-teal-50 disabled:opacity-50"
            >
              Discard
            </button>
          </div>
        </div>
      )}
      {note && <p className="mt-2 whitespace-pre-wrap">{note}</p>}
    </section>
  );
}

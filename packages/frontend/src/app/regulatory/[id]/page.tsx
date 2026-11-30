'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  RULE_LABELS,
  RegulatoryDocument,
  checkNow,
  fileUrl,
  getDocument,
  markReviewed,
} from '@/lib/regulatoryApi';

const date = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'not yet';

const KIND_LABEL: Record<string, string> = {
  downloaded: 'Downloaded',
  unchanged: 'Checked: unchanged',
  changed: 'Changed',
  unreachable: 'Could not be reached',
  urgent: 'Flagged for an immediate check',
};

/** One official document: what it says (in English), the original, and every check made. */
export default function RegulatoryDocumentPage() {
  const { id } = useParams<{ id: string }>();
  const [doc, setDoc] = useState<RegulatoryDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () =>
    getDocument(id)
      .then(setDoc)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load the document'));
  useEffect(() => {
    load();
  }, [id]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work');
    } finally {
      setBusy(false);
    }
  };

  if (error) return <main className="p-10 text-red-600">{error}</main>;
  if (!doc) return <main className="p-10 text-slate-500">Loading…</main>;

  return (
    <main className="min-h-screen bg-slate-50">
      <article className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <Link href="/regulatory" className="text-sm text-teal-700 hover:underline">
          ← Regulatory knowledge base
        </Link>
        <p className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-teal-700">
          {doc.jurisdictionName} · {doc.authority}
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-slate-900">{doc.title}</h1>
        {doc.keyRule && <p className="mt-3 text-lg text-slate-800">{doc.keyRule}</p>}

        {doc.checkStatus === 'changed' && (
          <div
            role="status"
            className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-300"
          >
            The published text changed at the last check. Read it against the summary below, then
            mark it reviewed.
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                act(() => markReviewed(doc._id, 'Summary checked against the new text'))
              }
              className="ml-2 rounded-md bg-amber-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
            >
              Mark reviewed
            </button>
          </div>
        )}

        <section
          aria-labelledby="summary"
          className="mt-6 rounded-xl border border-slate-200 bg-white p-5"
        >
          <h2 id="summary" className="text-base font-semibold text-slate-900">
            English summary
          </h2>
          <p className="mt-1 text-xs text-slate-500">{doc.summarySource}</p>
          <p className="mt-3 whitespace-pre-line text-slate-800">
            {doc.summaryEn || 'No summary yet.'}
          </p>
        </section>

        <dl className="mt-6 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-500">Supports</dt>
            <dd className="text-slate-900">
              {doc.rules.map((r) => RULE_LABELS[r] || r).join(', ')}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Language</dt>
            <dd className="text-slate-900">{doc.language.toUpperCase()}</dd>
          </div>
          <div>
            <dt className="text-slate-500">In force / version</dt>
            <dd className="text-slate-900">{doc.versionOrInForce || 'Not stated'}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Downloaded</dt>
            <dd className="text-slate-900">{date(doc.downloadedAt)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Last checked</dt>
            <dd className="text-slate-900">{date(doc.lastCheckedAt)}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Next check</dt>
            <dd className="text-slate-900">{date(doc.nextCheckDue)}</dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-wrap gap-3">
          {doc.file && (
            <a
              href={fileUrl(doc._id)}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
            >
              Open the stored original ({doc.format.toUpperCase()})
            </a>
          )}
          <a
            href={doc.officialUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-800 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700"
          >
            Official page
          </a>
          <button
            type="button"
            disabled={busy}
            onClick={() => act(() => checkNow(doc._id, 'Checked on request'))}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-800 hover:bg-white disabled:opacity-50"
          >
            {busy ? 'Checking…' : 'Check for changes now'}
          </button>
        </div>

        {!!doc.changeLog?.length && (
          <section aria-labelledby="log" className="mt-8">
            <h2 id="log" className="text-base font-semibold text-slate-900">
              Check log
            </h2>
            <ol className="mt-2 space-y-1 text-sm text-slate-700">
              {[...doc.changeLog].reverse().map((c, i) => (
                <li key={`${c.at}-${i}`}>
                  <span className="text-slate-500">{date(c.at)}</span>{' '}
                  {KIND_LABEL[c.kind] || c.kind}
                  {c.detail ? `: ${c.detail}` : ''}
                </li>
              ))}
            </ol>
          </section>
        )}
      </article>
    </main>
  );
}

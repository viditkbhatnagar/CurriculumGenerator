'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  RULE_LABELS,
  RegulatoryDocument,
  RegulatoryJurisdiction,
  listDocuments,
  listJurisdictions,
} from '@/lib/regulatoryApi';

const SYSTEM_LABEL: Record<string, string> = {
  ects: 'ECTS',
  uk_credits: 'UK credits',
  us_semester: 'US credit hours',
};

const STATUS_STYLE: Record<string, string> = {
  current: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  changed: 'bg-amber-50 text-amber-900 ring-amber-300',
  unreachable: 'bg-red-50 text-red-800 ring-red-200',
  pending: 'bg-slate-100 text-slate-700 ring-slate-200',
};

/**
 * Official guidance behind every credit rule: each jurisdiction's authorities, the documents kept
 * from them, and the rules no official source settles (Logan Pacey's spec section 4).
 */
export default function RegulatoryPage() {
  const [jurisdictions, setJurisdictions] = useState<RegulatoryJurisdiction[] | null>(null);
  const [documents, setDocuments] = useState<RegulatoryDocument[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState('');
  const [system, setSystem] = useState('');

  useEffect(() => {
    Promise.all([listJurisdictions(), listDocuments()])
      .then(([j, d]) => {
        setJurisdictions(j);
        setDocuments(d);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load the knowledge base'));
  }, []);

  const shown = useMemo(
    () =>
      (jurisdictions || []).filter(
        (j) => (!system || j.system === system) && (!selected || j.code === selected)
      ),
    [jurisdictions, selected, system]
  );
  const changed = documents.filter((d) => d.checkStatus === 'changed').length;

  return (
    <main className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <header className="mb-8 max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700">
            Regulatory knowledge base
          </p>
          <h1 className="mt-2 text-3xl font-semibold text-slate-900">
            The official guidance behind every credit rule
          </h1>
          <p className="mt-2 text-slate-600">
            {documents.length} documents from {jurisdictions?.length ?? 0} jurisdictions, kept in
            their original language with an English summary. Each is checked again every six months;
            a change is stored and flagged for review. Where no official source exists, the
            generator uses the credit system&apos;s default.
          </p>
          {changed > 0 && (
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-300">
              {changed} document{changed === 1 ? ' has' : 's have'} changed since they were stored
              and need{changed === 1 ? 's' : ''} review.
            </p>
          )}
        </header>

        <div className="mb-6 flex flex-wrap gap-3">
          <label className="text-sm">
            <span className="sr-only">Credit system</span>
            <select
              value={system}
              onChange={(e) => {
                setSystem(e.target.value);
                setSelected('');
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            >
              <option value="">All credit systems</option>
              {Object.entries(SYSTEM_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="sr-only">Jurisdiction</span>
            <select
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            >
              <option value="">All jurisdictions</option>
              {(jurisdictions || [])
                .filter((j) => !system || j.system === system)
                .map((j) => (
                  <option key={j.code} value={j.code}>
                    {j.name}
                  </option>
                ))}
            </select>
          </label>
        </div>

        {error && (
          <p role="alert" className="text-red-600">
            {error}
          </p>
        )}
        {!jurisdictions && !error && <p className="text-slate-500">Loading…</p>}

        <div className="space-y-6">
          {shown.map((j) => {
            const docs = documents.filter((d) => d.jurisdiction === j.code);
            return (
              <section
                key={j.code}
                aria-labelledby={`j-${j.code}`}
                className="rounded-xl border border-slate-200 bg-white p-5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id={`j-${j.code}`} className="text-lg font-semibold text-slate-900">
                    {j.name}
                  </h2>
                  <span className="text-xs text-slate-500">
                    {SYSTEM_LABEL[j.system] || j.system}
                  </span>
                </div>
                <p className="mt-1 text-sm text-slate-600">
                  {j.authorities.map((a, i) => (
                    <span key={a.name}>
                      {i > 0 && ' · '}
                      {a.website ? (
                        <a
                          href={a.website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline underline-offset-2 hover:text-teal-800"
                        >
                          {a.name}
                        </a>
                      ) : (
                        a.name
                      )}
                    </span>
                  ))}
                </p>
                <ul className="mt-4 divide-y divide-slate-100">
                  {docs.map((d) => (
                    <li
                      key={d._id}
                      className="flex flex-wrap items-start justify-between gap-3 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/regulatory/${d._id}`}
                          className="font-medium text-slate-900 hover:text-teal-800 hover:underline"
                        >
                          {d.title}
                        </Link>
                        <p className="mt-0.5 text-sm text-slate-600">{d.keyRule}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          {d.authority} · {d.language.toUpperCase()} ·{' '}
                          {d.rules.map((r) => RULE_LABELS[r] || r).join(', ')}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${STATUS_STYLE[d.checkStatus]}`}
                      >
                        {d.checkStatus === 'current'
                          ? 'Stored'
                          : d.checkStatus === 'changed'
                            ? 'Changed: review'
                            : d.checkStatus === 'unreachable'
                              ? 'Not reachable'
                              : 'Pending'}
                      </span>
                    </li>
                  ))}
                </ul>
                {j.gaps.length > 0 && (
                  <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                    <p className="font-medium">No official source (the system default is used)</p>
                    <ul className="mt-1 list-disc pl-5">
                      {j.gaps.map((g) => (
                        <li key={`${g.rule}-${g.note}`}>
                          {RULE_LABELS[g.rule] || g.rule}: {g.note}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </main>
  );
}

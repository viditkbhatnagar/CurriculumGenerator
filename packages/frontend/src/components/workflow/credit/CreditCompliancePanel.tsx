'use client';

/**
 * Step 4's credit compliance (Logan Pacey's developer spec section 3, 25 November 2026): each
 * alert links to its source and offers its fix, a way to keep the value with a reason, and undo.
 * Only whole credits and the programme total block approval; everything else is a warning.
 */
import { useState } from 'react';
import {
  ComplianceAlert,
  SourceRef,
  hoursLabel,
  sourceHref,
  useCreditSystem,
} from './useCreditSystem';

/** Patterns that are simply the programme's usual split; only the others are worth naming. */
const USUAL = new Set(['standard-taught', 'lecture', 'higher-national']);

interface ModuleLike {
  id: string;
  code?: string;
  lastCreditEdit?: { at: string } | null;
}

function SourceLink({ source }: { source: SourceRef | null }) {
  if (!source) return null;
  if (source.recommended || !source.url) {
    return <span className="text-xs text-teal-600">Basis: {source.title}</span>;
  }
  return (
    <a
      href={sourceHref(source)}
      target="_blank"
      rel="noopener noreferrer"
      className="text-xs text-teal-700 underline underline-offset-2 hover:text-teal-900"
    >
      Source: {source.title}
    </a>
  );
}

export default function CreditCompliancePanel({
  workflowId,
  modules,
  refreshKey,
  onChanged,
}: {
  workflowId: string;
  modules: ModuleLike[];
  refreshKey?: unknown;
  onChanged?: () => void;
}) {
  const credit = useCreditSystem(workflowId, refreshKey);
  const { view } = credit;
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  if (!view) return null;

  if (!view.confirmedAt) {
    return (
      <div
        role="status"
        className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
      >
        <p className="font-semibold">Confirm the credit system first</p>
        <p className="mt-1">
          Step 4 builds each module&apos;s credits and hours from the credit system chosen in Step
          1. Open Step 1, check the Credit system panel and press Save and confirm.
        </p>
      </div>
    );
  }

  if (!modules.length) return null;

  const done = async (p: Promise<unknown>) => {
    const ok = await p;
    if (ok) onChanged?.();
  };
  const codeOf = (id: string | null) => modules.find((m) => m.id === id)?.code || id;
  const open = view.alerts.filter((a) => a.blocking || !a.override);
  const kept = view.alerts.filter((a) => !a.blocking && a.override);
  const sorted = [...open].sort((a, b) => Number(b.blocking) - Number(a.blocking));
  const unusual = Object.entries(view.patterns || {}).filter(([, p]) => p && !USUAL.has(p.id));
  const std = view.standard;

  const renderAlert = (a: ComplianceAlert) => {
    const module = modules.find((m) => m.id === a.moduleId);
    return (
      <li
        key={a.key}
        className={`rounded-lg border p-3 ${a.blocking ? 'border-red-300 bg-red-50' : 'border-amber-200 bg-amber-50/70'}`}
      >
        <p className={`text-sm ${a.blocking ? 'text-red-800' : 'text-amber-900'}`}>
          <span className="font-semibold">{a.blocking ? 'Must fix' : 'Check'}:</span> {a.message}
        </p>
        <div className="mt-1">
          <SourceLink source={a.source} />
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {a.fixes.map((f, i) => (
            <button
              key={f.label}
              type="button"
              disabled={credit.busy}
              onClick={() => done(credit.applyFix(a.key, i))}
              className="rounded-md bg-teal-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-teal-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700 disabled:opacity-50"
            >
              {f.label}
            </button>
          ))}
          {!a.blocking && reasonFor !== a.key && (
            <button
              type="button"
              onClick={() => {
                setReasonFor(a.key);
                setReason('');
              }}
              className="rounded-md border border-amber-400 px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-700"
            >
              Keep with a reason
            </button>
          )}
          {module?.lastCreditEdit && (
            <button
              type="button"
              disabled={credit.busy}
              onClick={() => done(credit.undo(module.id))}
              className="rounded-md border border-teal-300 px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-teal-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700 disabled:opacity-50"
            >
              Undo last change to {codeOf(module.id)}
            </button>
          )}
        </div>
        {reasonFor === a.key && (
          <form
            className="mt-2 flex flex-col gap-2 sm:flex-row"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await credit.keepWithReason(a.key, reason);
              if (ok) {
                setReasonFor(null);
                onChanged?.();
              }
            }}
          >
            <label className="sr-only" htmlFor={`reason-${a.key}`}>
              Reason for keeping this value
            </label>
            <input
              id={`reason-${a.key}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why this value is right for the programme"
              className="flex-1 rounded-md border border-amber-300 bg-white px-2 py-1 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            />
            <button
              type="submit"
              disabled={credit.busy || reason.trim().length < 5}
              className="rounded-md bg-amber-600 px-3 py-1 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
            >
              Save reason
            </button>
          </form>
        )}
      </li>
    );
  };

  return (
    <section
      aria-labelledby="credit-compliance-heading"
      className="mb-6 rounded-xl border border-teal-200 bg-white p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="credit-compliance-heading" className="text-base font-semibold text-teal-900">
          Credits and study hours
        </h3>
        <p className="text-xs text-teal-600">
          {std.systemLabel}
          {std.countryName ? `, ${std.countryName}` : ''}: {hoursLabel(std.hoursPerCredit)} hours
          per credit
        </p>
      </div>

      {/* The last fix applied, undoable whatever happened since (Logan Pacey, 1 December 2026). */}
      {view.lastFix && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-teal-700">
          <span>Last fix: {view.lastFix.label}</span>
          <button
            type="button"
            disabled={credit.busy}
            onClick={() => done(credit.undoFix())}
            className="rounded-md border border-teal-300 px-2 py-0.5 font-medium text-teal-800 hover:bg-teal-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700 disabled:opacity-50"
          >
            Undo
          </button>
        </div>
      )}

      {sorted.length === 0 ? (
        <p className="mt-2 text-sm text-emerald-700">
          Every module meets the standard{kept.length ? ', apart from the values kept below' : ''}.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">{sorted.map(renderAlert)}</ul>
      )}

      {kept.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-medium text-teal-800">
            Kept with a reason ({kept.length}); listed in the export
          </summary>
          <ul className="mt-2 space-y-2">
            {kept.map((a) => (
              <li key={a.key} className="rounded-md border border-teal-100 bg-teal-50/50 p-2">
                <p className="text-teal-900">{a.message}</p>
                <p className="mt-1 text-teal-700">Reason: “{a.override?.reason}”</p>
                <button
                  type="button"
                  onClick={() => done(credit.withdrawReason(a.key))}
                  className="mt-1 text-xs text-teal-700 underline underline-offset-2 hover:text-teal-900"
                >
                  Withdraw reason
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {unusual.length > 0 && (
        <div className="mt-4 text-sm">
          <p className="font-medium text-teal-800">Recognised patterns</p>
          <ul className="mt-1 space-y-1 text-teal-700">
            {unusual.map(([id, p]) => (
              <li key={id}>
                <span className="font-medium">{codeOf(id)}</span>: {p!.explanation}{' '}
                <SourceLink source={p!.source} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {credit.error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {credit.error}
        </p>
      )}
    </section>
  );
}

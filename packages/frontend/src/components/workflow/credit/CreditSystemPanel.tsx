'use client';

/**
 * Step 1's credit-system panel (Logan Pacey's developer spec section 1, 25 November 2026).
 * Faculty choose the credit system (required) and optionally a country; for the US also the term
 * system. Step 4 does not generate modules until this is confirmed. Saving shows what changed,
 * and a delivery-mode change asks before replacing values faculty edited by hand.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  CreditSelection,
  DefaultConflict,
  DeliveryKind,
  ProgrammeType,
  SourceRef,
  convertCredits,
  hoursLabel,
  sourceHref,
  pct,
  useCreditSystem,
} from './useCreditSystem';

const PROGRAMME_TYPES: { value: ProgrammeType; label: string }[] = [
  { value: 'certificate', label: 'Certificate / diploma' },
  { value: 'associate', label: 'Associate / foundation / HNC-HND' },
  { value: 'bachelor', label: "Bachelor's" },
  { value: 'master', label: "Master's / postgraduate" },
  { value: 'executive', label: 'Executive / MBA' },
  { value: 'apprenticeship', label: 'Apprenticeship (UK)' },
];

const MODES: { value: DeliveryKind; label: string }[] = [
  { value: 'in_person', label: 'In person' },
  { value: 'blended', label: 'Blended / hybrid' },
  { value: 'online', label: 'Online' },
];

const FIELD_LABEL: Record<string, string> = {
  onlineSharePercent: 'online share (%)',
  liveHours: 'live hours',
};

function Source({ source }: { source: SourceRef | null | undefined }) {
  if (!source) return null;
  if (source.recommended || !source.url) return <span>{source.title}</span>;
  return (
    <a
      href={sourceHref(source)}
      target="_blank"
      rel="noopener noreferrer"
      className="text-teal-700 underline underline-offset-2 hover:text-teal-900"
    >
      {source.title}
    </a>
  );
}

export default function CreditSystemPanel({
  workflowId,
  refreshKey,
  onSaved,
}: {
  workflowId: string;
  refreshKey?: unknown;
  onSaved?: () => void;
}) {
  const credit = useCreditSystem(workflowId, refreshKey);
  const { view } = credit;
  const [draft, setDraft] = useState<CreditSelection | null>(null);
  const [credits, setCredits] = useState<number>(0);
  const [diff, setDiff] = useState<string[]>([]);
  const [conflicts, setConflicts] = useState<DefaultConflict[]>([]);
  const [conversion, setConversion] = useState<string | null>(null);

  useEffect(() => {
    if (view?.selection) {
      setDraft(view.selection);
      setCredits(view.credits || 0);
    }
  }, [view?.selection, view?.credits]);

  const countries = useMemo(
    () => (view?.options?.countries || []).filter((c) => c.system === draft?.system),
    [view?.options?.countries, draft?.system]
  );
  const chosenCountry = countries.find((c) => c.code === draft?.country);
  const range =
    chosenCountry?.range || (draft?.system === 'ects' && !chosenCountry ? [25, 30] : null);

  if (!view || !draft) {
    return credit.error ? (
      <p className="text-sm text-red-600">Credit system could not be loaded: {credit.error}</p>
    ) : null;
  }

  const set = (patch: Partial<CreditSelection>) => setDraft({ ...draft, ...patch });
  const std = view.standard;
  const dirty =
    JSON.stringify(draft) !== JSON.stringify(view.selection) || credits !== (view.credits || 0);

  const handleSave = async () => {
    const result = await credit.save(draft, credits, true);
    if (!result) return;
    setDiff(result.diff || []);
    setConflicts(result.conflicts || []);
    onSaved?.();
  };

  const handleConflicts = async (replace: boolean) => {
    if (replace) {
      await credit.replaceEdited(conflicts);
      onSaved?.();
    }
    setConflicts([]);
  };

  return (
    <section
      aria-labelledby="credit-system-heading"
      className="mt-8 rounded-xl border border-teal-200 bg-white p-6 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="credit-system-heading" className="text-lg font-semibold text-teal-900">
            Credit system
          </h3>
          <p className="mt-1 text-sm text-teal-600">
            Sets hours per credit, award totals and the default contact share. Step 4 builds modules
            from it.
          </p>
        </div>
        {view.confirmedAt && !dirty ? (
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200">
            Confirmed {new Date(view.confirmedAt).toLocaleDateString()}
          </span>
        ) : (
          <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800 ring-1 ring-amber-200">
            Not confirmed: Step 4 waits for this
          </span>
        )}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
        <label className="block text-sm">
          <span className="font-medium text-teal-800">
            Credit system <span className="text-red-500">*</span>
          </span>
          <select
            value={draft.system}
            onChange={(e) => {
              const next = {
                system: e.target.value as CreditSelection['system'],
                usTerm: e.target.value === 'us_semester' ? ('semester' as const) : null,
              };
              // Converted, not kept: 60 UK credits are 30 ECTS (Logan Pacey, 1 December 2026).
              const converted = convertCredits(credits, draft, next);
              if (converted !== null && converted !== credits) {
                setConversion(
                  `Credits converted from ${credits} to ${converted} (120 UK credits = 60 ECTS = 30 US semester credits). Change the number if your programme differs.`
                );
                setCredits(converted);
              } else {
                setConversion(null);
              }
              set({ ...next, country: null, hoursPerCredit: null });
            }}
            className="mt-1 w-full rounded-lg border border-teal-300 bg-white px-3 py-2 text-teal-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
          >
            {(view.options?.systems || []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>

        {(draft.system === 'ects' || draft.system === 'uk_credits') && (
          <label className="block text-sm">
            <span className="font-medium text-teal-800">
              {draft.system === 'ects' ? 'Country' : 'UK nation'} (optional)
            </span>
            <select
              value={draft.country || ''}
              onChange={(e) => set({ country: e.target.value || null, hoursPerCredit: null })}
              className="mt-1 w-full rounded-lg border border-teal-300 bg-white px-3 py-2 text-teal-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            >
              <option value="">
                None: use the {draft.system === 'ects' ? 'ECTS' : 'UK'} default
              </option>
              {countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                  {c.hoursPerCredit
                    ? ` (${c.hoursPerCredit} h)`
                    : c.range
                      ? ` (${c.range[0]}-${c.range[1]} h)`
                      : ''}
                </option>
              ))}
            </select>
            {chosenCountry?.gap && (
              <span className="mt-1 block text-xs text-amber-700">{chosenCountry.gap}</span>
            )}
          </label>
        )}

        {draft.system === 'us_semester' && (
          <label className="block text-sm">
            <span className="font-medium text-teal-800">
              Term system <span className="text-red-500">*</span>
            </span>
            <select
              value={draft.usTerm || 'semester'}
              onChange={(e) => set({ usTerm: e.target.value as CreditSelection['usTerm'] })}
              className="mt-1 w-full rounded-lg border border-teal-300 bg-white px-3 py-2 text-teal-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            >
              {(view.options?.usTerms || []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label} ({t.hoursPerCredit} h per credit)
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="block text-sm">
          <span className="font-medium text-teal-800">
            Programme type <span className="text-red-500">*</span>
          </span>
          <select
            value={draft.programmeType}
            onChange={(e) => set({ programmeType: e.target.value as ProgrammeType })}
            className="mt-1 w-full rounded-lg border border-teal-300 bg-white px-3 py-2 text-teal-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
          >
            {PROGRAMME_TYPES.filter(
              (t) => t.value !== 'apprenticeship' || draft.system === 'uk_credits'
            ).map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>

        {draft.system !== 'non_credit' && (
          <label className="block text-sm">
            <span className="font-medium text-teal-800">Programme credits</span>
            <input
              type="number"
              min={1}
              step={1}
              value={credits || ''}
              onChange={(e) => {
                setCredits(Math.round(Number(e.target.value)) || 0);
                setConversion(null);
              }}
              className="mt-1 w-full rounded-lg border border-teal-300 bg-white px-3 py-2 text-teal-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            />
          </label>
        )}

        {conversion && (
          <p role="status" className="text-xs text-amber-800 md:col-span-2">
            {conversion}
          </p>
        )}

        {range && range[1] > range[0] && (
          <label className="block text-sm">
            <span className="font-medium text-teal-800">
              Hours per credit ({range[0]}-{range[1]})
            </span>
            <input
              type="number"
              min={range[0]}
              max={range[1]}
              value={draft.hoursPerCredit ?? range[0]}
              onChange={(e) => set({ hoursPerCredit: Number(e.target.value) || null })}
              className="mt-1 w-full rounded-lg border border-teal-300 bg-white px-3 py-2 text-teal-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            />
          </label>
        )}

        <fieldset className="text-sm md:col-span-2">
          <legend className="font-medium text-teal-800">
            Delivery mode <span className="text-red-500">*</span>
          </legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {MODES.map((m) => (
              <label
                key={m.value}
                className={`cursor-pointer rounded-lg border px-3 py-2 transition-colors focus-within:ring-2 focus-within:ring-teal-500 ${
                  draft.deliveryMode === m.value
                    ? 'border-teal-600 bg-teal-50 text-teal-900'
                    : 'border-teal-200 text-teal-700 hover:border-teal-400'
                }`}
              >
                <input
                  type="radio"
                  name="credit-delivery-mode"
                  value={m.value}
                  checked={draft.deliveryMode === m.value}
                  onChange={() => set({ deliveryMode: m.value })}
                  className="sr-only"
                />
                {m.label}
              </label>
            ))}
          </div>
        </fieldset>

        <label className="flex items-center gap-2 text-sm md:col-span-2">
          <input
            type="checkbox"
            checked={draft.internationalStudents}
            onChange={(e) => set({ internationalStudents: e.target.checked })}
            className="h-4 w-4 rounded border-teal-400 text-teal-700 focus-visible:ring-2 focus-visible:ring-teal-500"
          />
          <span className="text-teal-800">
            International students on a study visa (turns on UK Student visa or US F-1 limits)
          </span>
        </label>
      </div>

      {/* The saved standard, each value with the source behind it. */}
      <dl className="mt-6 grid grid-cols-1 gap-x-6 gap-y-3 rounded-lg bg-teal-50/60 p-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-teal-600">Hours per credit</dt>
          <dd className="font-medium text-teal-900">
            {std.hoursPerCredit}{' '}
            <span className="font-normal text-xs">
              (<Source source={std.hoursSource} />)
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-teal-600">Default contact share</dt>
          <dd className="font-medium text-teal-900">
            {pct(std.contactShare)}{' '}
            <span className="font-normal text-xs">
              (usual {pct(std.contactShareRange[0])}-{pct(std.contactShareRange[1])};{' '}
              <Source source={std.contactSource} />)
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-teal-600">Online share for this mode</dt>
          <dd className="font-medium text-teal-900">
            {pct(std.onlineShareRange[0])}-{pct(std.onlineShareRange[1])}{' '}
            <span className="font-normal text-xs">
              (<Source source={std.deliverySource} />)
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-teal-600">Award totals</dt>
          <dd className="text-teal-900">
            {Object.entries(std.awardTotals)
              .map(([k, v]) => `${k} ${Array.isArray(v) ? v.join('-') : v}`)
              .join(' · ') || 'None'}
          </dd>
        </div>
        {std.gaps.length > 0 && (
          <div className="sm:col-span-2 text-amber-800">
            <dt className="font-medium">No official source</dt>
            <dd>{std.gaps.join(' ')}</dd>
          </div>
        )}
      </dl>
      {dirty && (
        <p className="mt-2 text-xs text-teal-600">
          These are the saved values; save to apply your changes.
        </p>
      )}

      {credit.error && (
        <p role="alert" className="mt-4 text-sm text-red-600">
          {credit.error}
        </p>
      )}

      {diff.length > 0 && (
        <div role="status" className="mt-4 rounded-lg border border-teal-200 bg-white p-3 text-sm">
          <p className="font-medium text-teal-900">What changed</p>
          <ul className="mt-1 list-disc pl-5 text-teal-700">
            {diff.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </div>
      )}

      {conflicts.length > 0 && (
        <div
          role="alertdialog"
          aria-labelledby="credit-conflicts"
          className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm"
        >
          <p id="credit-conflicts" className="font-medium text-amber-900">
            You edited these values by hand. Replace them with the new delivery mode&apos;s
            defaults?
          </p>
          <ul className="mt-2 space-y-1 text-amber-900">
            {conflicts.map((c) => (
              <li key={`${c.moduleId}-${c.field}`}>
                {c.code} {FIELD_LABEL[c.field]}: yours {c.current}, new default {c.proposed}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => handleConflicts(true)}
              disabled={credit.busy}
              className="rounded-lg bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-700 disabled:opacity-50"
            >
              Replace with defaults
            </button>
            <button
              type="button"
              onClick={() => handleConflicts(false)}
              className="rounded-lg border border-amber-400 px-3 py-1.5 font-medium text-amber-900 hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-700"
            >
              Keep my values
            </button>
          </div>
        </div>
      )}

      <div className="mt-5 flex justify-end">
        <button
          type="button"
          onClick={handleSave}
          disabled={credit.busy || (!dirty && !!view.confirmedAt)}
          className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-teal-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {credit.busy ? 'Saving…' : view.confirmedAt && !dirty ? 'Confirmed' : 'Save and confirm'}
        </button>
      </div>
    </section>
  );
}

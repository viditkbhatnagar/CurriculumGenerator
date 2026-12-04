/**
 * Module hours and credits under a credit standard: equal whole-credit defaults, rebalancing after
 * faculty change a number, and the recognised pattern the result matches (developer spec sections
 * 2-3, Logan Pacey, 25 November 2026).
 *
 * Pure, so it can be tested.
 */
import { PATTERNS } from './rulesData';
import type { CreditModule, CreditStandard, PatternMatch } from './types';

/** Fields a faculty edit can set; editing one records it so re-applied defaults ask first. */
export const EDITABLE_FIELDS = [
  'credits',
  'totalHours',
  'contactHours',
  'selfStudyHours',
  'onlineSharePercent',
  'liveHours',
] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];

const num = (v: unknown): number | undefined => {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

export const selfStudyOf = (m: CreditModule): number =>
  num(m.selfStudyHours) ??
  num(m.independentHours) ??
  Math.max(0, (m.totalHours || 0) - (m.contactHours || 0));

/**
 * Programme credits shared as equally as whole numbers allow: 60 over 4 is 15 each; 50 over 4 is
 * 13, 13, 12, 12. Always whole, always summing to the total.
 */
export function equalCredits(total: number, count: number): number[] {
  if (count <= 0) return [];
  const whole = Math.max(0, Math.round(total));
  const base = Math.floor(whole / count);
  const extra = whole - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
}

/** Live hours the delivery mode expects for a module. */
export function defaultLiveHours(
  credits: number,
  contactHours: number,
  onlineShare: number,
  standard: CreditStandard
): number {
  const sel = standard.selection.deliveryMode;
  if (sel === 'blended')
    return Math.round(credits * onlineShare * standard.liveHoursPerOnlineCredit);
  if (sel === 'online') return Math.round(contactHours * standard.liveShareOfContact);
  return 0;
}

/** A module's hours, contact split, online share and live hours from its credits. */
export function moduleDefaults(credits: number, standard: CreditStandard) {
  const totalHours = Math.round(credits * standard.hoursPerCredit);
  const contactHours = Math.round(totalHours * standard.contactShare);
  const selfStudyHours = totalHours - contactHours;
  return {
    credits,
    totalHours,
    contactHours,
    selfStudyHours,
    independentHours: selfStudyHours,
    onlineSharePercent: Math.round(standard.onlineShare * 100),
    liveHours: defaultLiveHours(credits, contactHours, standard.onlineShare, standard),
  };
}

const editedOf = (m: CreditModule) => new Set(m.creditEdits || []);

/**
 * Every module set to the standard's defaults. Credits are shared equally unless `keepCredits`
 * (an uploaded programme structure, where faculty already chose them). Values faculty edited by
 * hand are kept.
 */
export function applyCreditDefaults<T extends CreditModule>(
  modules: T[],
  programmeCredits: number,
  standard: CreditStandard,
  {
    keepCredits = false,
    keepHours = false,
  }: {
    keepCredits?: boolean;
    /** An uploaded structure states its own hours: only the delivery defaults are filled in. */
    keepHours?: boolean;
  } = {}
): T[] {
  const nonCredit = standard.selection.system === 'non_credit';
  const shares = equalCredits(programmeCredits, modules.length);
  const out = modules.map((m, i) => {
    const edited = editedOf(m);
    const credits =
      keepCredits || edited.has('credits') ? (num(m.credits) ?? shares[i]) : shares[i];
    if (nonCredit) return m;
    const d = moduleDefaults(credits, standard);
    const out: any = { ...m };
    out.credits = credits;
    if (keepHours && num(m.totalHours)) {
      const contact = num(m.contactHours) ?? d.contactHours;
      if (!edited.has('onlineSharePercent') && m.onlineSharePercent === undefined) {
        out.onlineSharePercent = d.onlineSharePercent;
      }
      if (!edited.has('liveHours') && m.liveHours === undefined) {
        out.liveHours = defaultLiveHours(credits, contact, standard.onlineShare, standard);
      }
      return out as T;
    }
    for (const field of [
      'totalHours',
      'contactHours',
      'onlineSharePercent',
      'liveHours',
    ] as const) {
      if (!edited.has(field)) out[field] = d[field];
    }
    if (!edited.has('selfStudyHours')) {
      out.selfStudyHours = (out.totalHours || 0) - (out.contactHours || 0);
      out.independentHours = out.selfStudyHours;
    }
    return out as T;
  });
  if (nonCredit || keepHours) return out;

  // With a fractional hours per credit (Denmark 27.5, Finland 1,600/60) each module rounds on its
  // own and the modules no longer add up to the programme's hours. The defaulted modules share the
  // rounding so their sum is the exact total (Logan Pacey, 1 December 2026: Finland 1,604 vs 1,602).
  const defaulted = out.map((_, i) => i).filter((i) => !editedOf(modules[i]).has('totalHours'));
  const raw = defaulted.map((i) => (Number(out[i].credits) || 0) * standard.hoursPerCredit);
  const totals = wholeShares(raw, Math.round(raw.reduce((a, b) => a + b, 0)));
  defaulted.forEach((i, k) => {
    (out[i] as any).totalHours = totals[k];
  });
  return out.map((m, i) => settleSplit(m, editedOf(modules[i]), standard));
}

/**
 * Contact plus self-study always equals the total (Logan Pacey, 4 December 2026: after a system
 * change M02 was 200 hours but 45 + 105 = 150). Contact faculty set by hand is kept (capped at the
 * total); otherwise it is the programme's share of whatever total the module has, kept or default,
 * so a kept 150-hour total no longer gets the new default's 120 contact hours. Self-study absorbs
 * the rest, and the live hours follow unless they were set by hand.
 */
export function settleSplit<T extends CreditModule>(
  m: T,
  edited: Set<string>,
  standard: CreditStandard
): T {
  const out: any = { ...m };
  const total = Math.max(0, Number(out.totalHours) || 0);
  const contact = edited.has('contactHours')
    ? Math.min(Math.max(0, Number(out.contactHours) || 0), total)
    : Math.round(total * standard.contactShare);
  out.contactHours = contact;
  out.selfStudyHours = total - contact;
  out.independentHours = out.selfStudyHours;
  if (!edited.has('liveHours')) {
    out.liveHours = defaultLiveHours(
      Number(out.credits) || 0,
      contact,
      (Number(out.onlineSharePercent ?? standard.onlineShare * 100) || 0) / 100,
      standard
    );
  }
  return out as T;
}

/** Whole numbers close to `values` that add up to `target`: largest remainders get the extra units. */
export function wholeShares(values: number[], target: number): number[] {
  const floors = values.map((v) => Math.floor(v));
  let left = target - floors.reduce((a, b) => a + b, 0);
  const order = values
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  const out = [...floors];
  for (let k = 0; left > 0 && order.length; k = (k + 1) % order.length, left -= 1) {
    out[order[k].i] += 1;
  }
  return out;
}

/**
 * A module after faculty change some of its numbers. The changed values are kept and the others
 * recalculated: a contact change moves self-study so the total still matches the credits; a credit
 * change sets the hours from the standard; a total change keeps contact and moves self-study (the
 * hours-vs-credits alert then proposes a credit value).
 */
export function rebalanceModule<T extends CreditModule>(
  module: T,
  edit: Partial<CreditModule>,
  standard: CreditStandard
): T {
  const changed = EDITABLE_FIELDS.filter(
    (f) => edit[f] !== undefined && num(edit[f]) !== num((module as any)[f])
  );
  const out: any = { ...module };
  for (const f of changed) out[f] = num(edit[f]);
  const has = (f: EditableField) => changed.includes(f);

  if (has('credits') && !has('totalHours')) {
    const share =
      (module.totalHours || 0) > 0
        ? (module.contactHours || 0) / module.totalHours!
        : standard.contactShare;
    out.totalHours = Math.round(out.credits * standard.hoursPerCredit);
    if (!has('contactHours')) out.contactHours = Math.round(out.totalHours * share);
  }
  if (has('selfStudyHours') && !has('contactHours') && !has('totalHours')) {
    out.contactHours = Math.max(0, (out.totalHours || 0) - out.selfStudyHours);
  } else if (has('selfStudyHours') && has('contactHours') && !has('totalHours')) {
    out.totalHours = out.contactHours + out.selfStudyHours;
  } else if (!has('selfStudyHours')) {
    out.selfStudyHours = Math.max(0, (out.totalHours || 0) - (out.contactHours || 0));
  }
  out.independentHours = out.selfStudyHours;
  // A new online share (or new credits or contact hours) moves the live hours the mode expects,
  // unless faculty set those by hand (Logan Pacey, 1 December 2026).
  const liveEdited = has('liveHours') || (module.creditEdits || []).includes('liveHours');
  if (!liveEdited && (has('onlineSharePercent') || has('credits') || has('contactHours'))) {
    out.liveHours = defaultLiveHours(
      Number(out.credits) || 0,
      Number(out.contactHours) || 0,
      (Number(out.onlineSharePercent) || 0) / 100,
      standard
    );
  }
  out.creditEdits = [...new Set([...(module.creditEdits || []), ...changed])];
  return out as T;
}

/** The recognised pattern a module's split matches, with the source behind it. */
export function matchPattern(module: CreditModule, standard: CreditStandard): PatternMatch | null {
  const total = module.totalHours || 0;
  if (total <= 0) return null;
  const share = (module.contactHours || 0) / total;
  const sel = standard.selection;
  const fit = PATTERNS.find(
    (p) =>
      p.systems.includes(sel.system) &&
      (!p.usTerm || p.usTerm === sel.usTerm) &&
      (!p.programmeTypes || p.programmeTypes.includes(sel.programmeType)) &&
      (!p.contactShare || (share >= p.contactShare[0] && share < p.contactShare[1]))
  );
  if (!fit) return null;
  return {
    id: fit.id,
    name: fit.name,
    explanation: `${Math.round(share * 100)}% contact matches a ${fit.name.toLowerCase()} pattern (${fit.explanation}).`,
    source: fit.source,
  };
}

export interface DefaultConflict {
  moduleId: string;
  code: string;
  field: 'onlineSharePercent' | 'liveHours';
  current: number;
  proposed: number;
}

/**
 * A delivery-mode change: each module's online share and live hours re-set to the new mode's
 * defaults, except values faculty edited by hand, which come back as conflicts so the page can
 * show the new default beside them and ask before replacing them (spec section 2).
 * `replaceEdited` applies the new defaults to those too.
 */
export function deliveryChangePlan<T extends CreditModule>(
  modules: T[],
  standard: CreditStandard,
  { replaceEdited = false }: { replaceEdited?: boolean } = {}
): { modules: T[]; conflicts: DefaultConflict[] } {
  const conflicts: DefaultConflict[] = [];
  const updated = modules.map((m) => {
    const d = moduleDefaults(Number(m.credits) || 0, standard);
    const out: any = { ...m };
    const edited = editedOf(m);
    for (const field of ['onlineSharePercent', 'liveHours'] as const) {
      const current = num((m as any)[field]);
      if (edited.has(field) && !replaceEdited) {
        if (current !== d[field]) {
          conflicts.push({
            moduleId: m.id,
            code: m.code || m.id,
            field,
            current: current ?? 0,
            proposed: d[field],
          });
        }
        continue;
      }
      out[field] = d[field];
    }
    if (replaceEdited) {
      out.creditEdits = (m.creditEdits || []).filter(
        (f) => f !== 'onlineSharePercent' && f !== 'liveHours'
      );
    }
    return out as T;
  });
  return { modules: updated, conflicts };
}

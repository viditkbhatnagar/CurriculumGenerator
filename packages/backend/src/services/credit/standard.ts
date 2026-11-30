/**
 * The standard a programme is held to: its credit system, narrowed by a country when one is
 * chosen (developer spec sections 1-2, Logan Pacey, 25 November 2026).
 *
 * Every value carries the source it came from (rulesData, built from the EU, UK and US research
 * docs). Where no official source settles a value the system default is used and the gap is
 * reported; nothing is invented.
 *
 * Pure, so it can be tested.
 */
import {
  CONTACT_SHARE,
  COUNTRIES,
  DELIVERY,
  NATIONAL_RULES,
  SYSTEMS,
  UK_INTERNATIONAL_BLENDED_SHARE,
  US_INTERACTION,
  US_TERMS,
  VISA,
} from './rulesData';
import type {
  CreditSelection,
  CreditStandard,
  CreditSystemId,
  DeliveryKind,
  ProgrammeType,
  SourceRef,
  UsTerm,
} from './types';

const PROGRAMME_TYPES: ProgrammeType[] = [
  'certificate',
  'associate',
  'bachelor',
  'master',
  'executive',
  'apprenticeship',
];
const DELIVERY_KINDS: DeliveryKind[] = ['in_person', 'blended', 'online'];

const clamp = (n: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, n));

/** Step 1 stores 'uk' from the form and 'uk_credits' from the API; both are UK credits. */
export function systemIdOf(value: unknown): CreditSystemId {
  const v = String(value || '');
  if (v === 'uk' || v === 'uk_credits') return 'uk_credits';
  if (v === 'ects' || v === 'us_semester' || v === 'non_credit') return v;
  return 'uk_credits';
}

export function countriesFor(system: CreditSystemId) {
  return COUNTRIES.filter((c) => c.system === system);
}

export function countryRule(system: CreditSystemId, code: string | null | undefined) {
  if (!code) return null;
  return COUNTRIES.find((c) => c.system === system && c.code === code) || null;
}

/** The selection with anything that does not apply to its system removed. */
export function normaliseSelection(input: Partial<CreditSelection>): CreditSelection {
  const system = systemIdOf(input.system);
  const country = countryRule(system, input.country) ? (input.country as string) : null;
  const usTerm: UsTerm | null =
    system === 'us_semester'
      ? US_TERMS[input.usTerm as UsTerm]
        ? (input.usTerm as UsTerm)
        : 'semester'
      : null;
  let programmeType: ProgrammeType = PROGRAMME_TYPES.includes(input.programmeType as ProgrammeType)
    ? (input.programmeType as ProgrammeType)
    : 'certificate';
  // Apprenticeships are a UK route; elsewhere the type falls back to certificate.
  if (programmeType === 'apprenticeship' && system !== 'uk_credits') programmeType = 'certificate';
  const deliveryMode: DeliveryKind = DELIVERY_KINDS.includes(input.deliveryMode as DeliveryKind)
    ? (input.deliveryMode as DeliveryKind)
    : 'in_person';
  const hpc = Number(input.hoursPerCredit);
  return {
    system,
    country,
    usTerm,
    programmeType,
    deliveryMode,
    internationalStudents: !!input.internationalStudents,
    hoursPerCredit: Number.isFinite(hpc) && hpc > 0 ? hpc : null,
  };
}

/** Step 1's four delivery modes as the spec's three. */
export function deliveryKindOf(mode: unknown): DeliveryKind {
  const m = String(mode || '');
  if (m === 'in_person' || m === 'face_to_face') return 'in_person';
  if (m.startsWith('online')) return 'online';
  return 'blended';
}

/** The programme type the spec's tables use, from Step 1's academic level and title. */
export function programmeTypeOf(academicLevel: unknown, title: unknown): ProgrammeType {
  const t = String(title || '');
  if (/\b(mba|executive)\b/i.test(t)) return 'executive';
  if (/\bapprenticeship\b/i.test(t)) return 'apprenticeship';
  if (/\b(associate|foundation degree|hnc|hnd|higher national)\b/i.test(t)) return 'associate';
  switch (String(academicLevel || '')) {
    case 'bachelor':
      return 'bachelor';
    case 'master':
    case 'postgraduate-diploma':
      return 'master';
    default:
      return 'certificate';
  }
}

export function resolveStandard(input: Partial<CreditSelection>): CreditStandard {
  const selection = normaliseSelection(input);
  const system = SYSTEMS[selection.system];
  const country = countryRule(selection.system, selection.country);
  const gaps: string[] = [...(country?.gaps || [])];

  // Hours per credit: the US term system, else the country's value or range, else the system's.
  let range: [number, number] = system.hoursPerCreditRange;
  let base = system.hoursPerCredit;
  let hoursSource: SourceRef = system.source;
  if (selection.system === 'us_semester' && selection.usTerm) {
    const term = US_TERMS[selection.usTerm];
    base = term.hoursPerCredit;
    range = [term.hoursPerCredit, term.hoursPerCredit];
    hoursSource = term.source;
  } else if (country && (country.hoursPerCredit != null || country.range)) {
    range = country.range || [country.hoursPerCredit as number, country.hoursPerCredit as number];
    base = country.hoursPerCredit ?? range[0];
    hoursSource = country.source || system.source;
  } else if (country && !gaps.length) {
    gaps.push(
      `${country.name}: no official hours per credit found; the ${system.label} default is used`
    );
  }
  const editable = range[1] > range[0];
  const hoursPerCredit =
    editable && selection.hoursPerCredit ? clamp(selection.hoursPerCredit, range) : base;

  // Award totals: the country's (Scotland's 480-credit honours) over the system's.
  const awardTotals = { ...system.awardTotals, ...(country?.awardTotals || {}) };
  const awardSource = (country?.awardTotals && country.source) || system.awardSource;

  // Contact share for the system and programme type; US clock-hour credits are all class hours.
  const shares = CONTACT_SHARE[selection.system];
  const typeShare = shares.values[selection.programmeType];
  let contactShare = typeShare.share;
  let contactShareRange = typeShare.range;
  if (selection.system === 'us_semester' && selection.usTerm === 'clock') {
    contactShare = US_TERMS.clock.contactShare;
    contactShareRange = [0.8, 1];
  }

  const delivery = DELIVERY[selection.system][selection.deliveryMode];
  const onlineShare =
    selection.system === 'uk_credits' &&
    selection.internationalStudents &&
    selection.deliveryMode === 'blended'
      ? UK_INTERNATIONAL_BLENDED_SHARE
      : delivery.onlineShare;

  const nationalRules = country
    ? NATIONAL_RULES.filter(
        (r) =>
          r.country === country.code &&
          (!r.appliesTo || r.appliesTo.includes(selection.programmeType))
      )
    : [];

  let visa = null;
  if (selection.internationalStudents) {
    if (selection.system === 'uk_credits') visa = VISA.ukvi;
    if (selection.system === 'us_semester') visa = VISA.f1;
  }

  return {
    selection: { ...selection, hoursPerCredit },
    systemLabel: system.label,
    countryName: country?.name || null,
    hoursPerCredit,
    hoursPerCreditRange: range,
    hoursPerCreditEditable: editable,
    hoursSource,
    awardTotals,
    awardSource,
    contactShare,
    contactShareRange,
    contactSource: shares.source,
    onlineShare,
    // The band always includes the default: UK blended with visa students defaults to 20% (inside
    // UKVI's no-approval limit), below the 21-40% band, and every module flagged its own default
    // (found in the live run of 30 November 2026).
    onlineShareRange: [
      Math.min(delivery.onlineShareRange[0], onlineShare),
      Math.max(delivery.onlineShareRange[1], onlineShare),
    ],
    liveHoursPerOnlineCredit: delivery.liveHoursPerOnlineCredit,
    liveShareOfContact: delivery.liveShareOfContact,
    deliverySource: delivery.source,
    nationalRules,
    visa,
    requiresInstructorInteraction:
      selection.system === 'us_semester' && selection.deliveryMode !== 'in_person'
        ? US_INTERACTION
        : null,
    gaps,
  };
}

/** What changed between two standards, worded for the panel ("Hours per credit: 25 → 28"). */
export function standardDiff(before: CreditStandard | null, after: CreditStandard): string[] {
  if (!before) return [];
  const out: string[] = [];
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  if (before.systemLabel !== after.systemLabel) {
    out.push(`Credit system: ${before.systemLabel} → ${after.systemLabel}`);
  }
  if (before.countryName !== after.countryName) {
    out.push(`Country: ${before.countryName || 'none'} → ${after.countryName || 'none'}`);
  }
  if (before.hoursPerCredit !== after.hoursPerCredit) {
    out.push(`Hours per credit: ${before.hoursPerCredit} → ${after.hoursPerCredit}`);
  }
  if (before.contactShare !== after.contactShare) {
    out.push(`Default contact share: ${pct(before.contactShare)} → ${pct(after.contactShare)}`);
  }
  if (before.onlineShare !== after.onlineShare) {
    out.push(`Default online share: ${pct(before.onlineShare)} → ${pct(after.onlineShare)}`);
  }
  if (JSON.stringify(before.awardTotals) !== JSON.stringify(after.awardTotals)) {
    out.push('Award credit totals changed');
  }
  return out;
}

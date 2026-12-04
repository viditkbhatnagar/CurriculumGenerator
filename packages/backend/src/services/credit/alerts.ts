/**
 * Compliance alerts for a programme's modules under its credit standard (developer spec section 3,
 * Logan Pacey, 25 November 2026).
 *
 * Every alert is a warning with a suggested fix and the source behind it, except the two hard
 * rules: credits are whole numbers, and module credits add up to the programme total. Faculty can
 * keep a value with a reason; the override is attached to the alert and goes to the export.
 *
 * Pure, so it can be tested.
 */
import { equalCredits, moduleDefaults, selfStudyOf } from './modules';
import type {
  AlertCheck,
  ComplianceAlert,
  CreditModule,
  CreditOverride,
  CreditStandard,
  SourceRef,
} from './types';

const pct = (n: number) => `${Math.round(n * 100)}%`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const codeOf = (m: CreditModule) => m.code || m.id;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** "15 UK credits", "15 ECTS", "3 US credits". */
const CREDIT_NOUN: Record<string, string> = {
  uk_credits: 'UK credits',
  ects: 'ECTS',
  us_semester: 'US credits',
  non_credit: 'credits',
};

const TYPE_LABEL: Record<string, string> = {
  certificate: 'certificate or diploma',
  associate: 'associate, foundation or HN',
  bachelor: "bachelor's",
  master: "master's",
  executive: 'executive or MBA',
  apprenticeship: 'apprenticeship',
};

export const alertKey = (check: AlertCheck, moduleId: string | null) =>
  `${check}:${moduleId || 'programme'}`;

/**
 * The modules one student takes: every core module and the largest elective track. Counting all
 * five of the BBA's specialisations would put the programme at 276 credits, not 180.
 */
export function studentLoad<T extends CreditModule>(modules: T[]): T[] {
  const core = modules.filter((m) => !m.isElective);
  const tracks = new Map<string, T[]>();
  for (const m of modules) {
    if (!m.isElective) continue;
    const key = m.group || 'electives';
    tracks.set(key, [...(tracks.get(key) || []), m]);
  }
  const largest = [...tracks.values()].sort(
    (a, b) =>
      b.reduce((n, m) => n + (m.credits || 0), 0) - a.reduce((n, m) => n + (m.credits || 0), 0)
  )[0];
  return [...core, ...(largest || [])];
}

interface Input {
  modules: CreditModule[];
  programmeCredits: number;
  standard: CreditStandard;
  overrides?: CreditOverride[];
  /** Equal credits are the default; false for an uploaded structure whose split faculty chose. */
  defaultEqual?: boolean;
}

export function checkCompliance({
  modules,
  programmeCredits,
  standard,
  overrides = [],
  defaultEqual = true,
}: Input): ComplianceAlert[] {
  const alerts: ComplianceAlert[] = [];
  const sel = standard.selection;
  if (sel.system === 'non_credit') return alerts;
  const unit = CREDIT_NOUN[sel.system];
  const add = (a: Omit<ComplianceAlert, 'key'>) =>
    alerts.push({ ...a, key: alertKey(a.check, a.moduleId) });
  const hpc = standard.hoursPerCredit;
  const [lo, hi] = standard.hoursPerCreditRange;

  for (const m of modules) {
    const credits = Number(m.credits) || 0;
    const total = Number(m.totalHours) || 0;
    const contact = Number(m.contactHours) || 0;
    const code = codeOf(m);

    // Hard rule: whole credits.
    if (credits && !Number.isInteger(credits)) {
      const fixed = Math.max(1, Math.round(credits));
      add({
        check: 'wholeCredits',
        moduleId: m.id,
        message: `${code}: credits must be whole numbers (${credits}). Suggested: ${fixed}.`,
        blocking: true,
        fixes: [{ label: `Change to ${fixed} credits`, moduleId: m.id, patch: { credits: fixed } }],
        source: standard.hoursSource,
      });
    }

    // Hours against credits; for US semester credits a shortfall is the 1:2 ratio alert.
    if (credits > 0 && total > 0) {
      const expected = Math.round(credits * hpc);
      const inRange = total >= Math.floor(credits * lo) && total <= Math.ceil(credits * hi);
      if (!inRange) {
        const fitCredits = Math.max(1, Math.round(total / hpc));
        const fixHours = {
          label: `${total < expected ? 'Add' : 'Remove'} ${Math.abs(expected - total)} hours`,
          moduleId: m.id,
          // The programme's default split, unless faculty set this module's contact hours by hand
          // (then the change goes to self-study). Proportional gave 48/102 for 45/105 (Logan Pacey).
          patch: (() => {
            const keepContact = (m.creditEdits || []).includes('contactHours');
            const c = keepContact
              ? Math.min(contact, expected)
              : Math.round(expected * standard.contactShare);
            return { totalHours: expected, contactHours: c, selfStudyHours: expected - c };
          })(),
        };
        const fixCredits = {
          label: `Change to ${fitCredits} credits`,
          moduleId: m.id,
          patch: { credits: fitCredits },
        };
        if (sel.system === 'us_semester' && sel.usTerm === 'semester' && total < expected) {
          add({
            check: 'usRatio',
            moduleId: m.id,
            message: `${code}: a ${credits}-credit module needs about ${expected} hours (${credits * 15} in class, ${credits * 30} out of class); this one has ${total}.`,
            blocking: false,
            fixes: [fixHours, fixCredits],
            source: standard.hoursSource,
          });
        } else {
          add({
            check: 'hoursVsCredits',
            moduleId: m.id,
            message: `${code} has ${total} hours but ${credits} ${unit} needs ${lo === hi ? expected : `${Math.round(credits * lo)}-${Math.round(credits * hi)}`}. ${fixHours.label} or change to ${fitCredits} credits.`,
            blocking: false,
            fixes: [fixHours, fixCredits],
            source: standard.hoursSource,
          });
        }
      }
    }

    // Contact plus self-study must equal the total (Logan Pacey, 4 December 2026: a module showed
    // 200 hours but 45 + 105 = 150, and nothing flagged it).
    const self = selfStudyOf(m);
    if (total > 0 && contact + self !== total) {
      add({
        check: 'hoursSplit',
        moduleId: m.id,
        message: `${code}: contact (${contact}) and self-study (${self}) add up to ${contact + self} hours, but the module has ${total}.`,
        blocking: false,
        fixes: [
          {
            label: `Self-study takes the difference (${Math.max(0, total - contact)} hours)`,
            moduleId: m.id,
            patch: { selfStudyHours: Math.max(0, total - contact) },
          },
          {
            label: `Set the total to ${contact + self} hours`,
            moduleId: m.id,
            patch: { totalHours: contact + self },
          },
        ],
        source: standard.hoursSource,
      });
    }

    // Contact share for the system and programme type.
    if (total > 0) {
      const share = contact / total;
      const [cLo, cHi] = standard.contactShareRange;
      if (share < cLo - 1e-9 || share > cHi + 1e-9) {
        const fixContact = Math.round(total * standard.contactShare);
        add({
          check: 'contactShare',
          moduleId: m.id,
          message: `Contact is ${pct(share)} of ${code}; the usual range for a ${TYPE_LABEL[sel.programmeType]} (${standard.systemLabel}) is ${pct(cLo)}-${pct(cHi)}.`,
          blocking: false,
          fixes: [
            {
              label: `Set contact to ${fixContact} hours (${pct(standard.contactShare)})`,
              moduleId: m.id,
              patch: { contactHours: fixContact, selfStudyHours: total - fixContact },
            },
          ],
          source: standard.contactSource,
        });
      }
    }

    // Online share against the delivery mode.
    const online = m.onlineSharePercent;
    if (online !== undefined && online !== null) {
      const [oLo, oHi] = standard.onlineShareRange;
      const share = Number(online) / 100;
      if (share < oLo - 1e-9 || share > oHi + 1e-9) {
        const fix = Math.round(standard.onlineShare * 100);
        add({
          check: 'onlineShare',
          moduleId: m.id,
          message: `${modeLabel(sel.deliveryMode)} programmes are usually ${pct(oLo)}-${pct(oHi)} online; ${code} is ${Math.round(Number(online))}%.`,
          blocking: false,
          fixes: [
            { label: `Set to ${fix}% online`, moduleId: m.id, patch: { onlineSharePercent: fix } },
          ],
          source: standard.deliverySource,
        });
      }
    }

    // US: online study needs regular and substantive interaction with an instructor.
    if (
      standard.requiresInstructorInteraction &&
      Number(m.onlineSharePercent || 0) > 0 &&
      !(Number(m.liveHours) > 0)
    ) {
      const live = Math.max(1, moduleDefaults(credits || 1, standard).liveHours);
      add({
        check: 'usInteraction',
        moduleId: m.id,
        message: `${code}: without regular instructor interaction, this module counts as correspondence study in the US.`,
        blocking: false,
        fixes: [
          { label: `Schedule ${live} live hours`, moduleId: m.id, patch: { liveHours: live } },
        ],
        source: standard.requiresInstructorInteraction,
      });
    }
  }

  // ── Programme level ──
  const load = studentLoad(modules);
  const loadCredits = round1(load.reduce((n, m) => n + (Number(m.credits) || 0), 0));
  const core = modules.filter((m) => !m.isElective);

  // Hard rule: module credits add up to the programme total.
  if (programmeCredits > 0 && loadCredits !== programmeCredits) {
    const hasTracks = load.length !== core.length;
    const equal = equalCredits(programmeCredits, core.length);
    add({
      check: 'programmeTotal',
      moduleId: null,
      message: `Modules total ${loadCredits} of ${programmeCredits} credits${hasTracks ? ' (core modules plus one specialisation)' : ''}.`,
      blocking: true,
      fixes: hasTracks
        ? []
        : [
            {
              label: `Share ${programmeCredits} credits equally (${[...new Set(equal)].join(' or ')} each)`,
              credits: Object.fromEntries(core.map((m, i) => [m.id, equal[i]])),
            },
          ],
      source: standard.awardSource,
    });
  }

  // Modules differ when the default is equal (more than the one credit a remainder needs).
  if (defaultEqual && core.length > 1) {
    const credits = core.map((m) => Number(m.credits) || 0);
    if (Math.max(...credits) - Math.min(...credits) > 1) {
      const target = programmeCredits || credits.reduce((a, b) => a + b, 0);
      const equal = equalCredits(target, core.length);
      const list = credits.join(', ').replace(/, ([^,]*)$/, ' and $1');
      add({
        check: 'unevenModules',
        moduleId: null,
        message: `Modules are ${list} credits. Keep this split or make them equal?`,
        blocking: false,
        fixes: [
          {
            label: 'Make them equal',
            credits: Object.fromEntries(core.map((m, i) => [m.id, equal[i]])),
          },
        ],
        source: standard.awardSource,
      });
    }
  }

  // National rules for the chosen country.
  const sumTotal = load.reduce((n, m) => n + (Number(m.totalHours) || 0), 0);
  const sumContact = load.reduce((n, m) => n + (Number(m.contactHours) || 0), 0);
  const sumLive = load.reduce((n, m) => n + (Number(m.liveHours) || 0), 0);
  const onlineShare = sumTotal
    ? load.reduce(
        (n, m) => n + (Number(m.totalHours) || 0) * (Number(m.onlineSharePercent) || 0),
        0
      ) /
      sumTotal /
      100
    : 0;
  for (const rule of standard.nationalRules) {
    let message: string | null = null;
    if (rule.kind === 'contactHoursPerPeriod' && programmeCredits > 0) {
      const perPeriod = Math.round((sumContact * rule.credits!) / programmeCredits);
      if (perPeriod < rule.hours!)
        message = `${rule.rule.replace(/\.$/, '')}; this plan has ${perPeriod}.`;
    } else if (rule.kind === 'minContactShare' && sumTotal > 0) {
      const share = sumContact / sumTotal;
      if (share < rule.share!)
        message = `${rule.rule.replace(/\.$/, '')}; this plan has ${pct(share)}.`;
    } else if (
      rule.kind === 'minLiveShare' &&
      rule.modes?.includes(sel.deliveryMode) &&
      sumContact > 0
    ) {
      const share = sumLive / sumContact;
      if (share < rule.share!)
        message = `${rule.rule.replace(/\.$/, '')}; this plan has ${pct(share)} live.`;
    } else if (rule.kind === 'maxOnlineShare' && onlineShare > rule.share!) {
      message = `${rule.rule.replace(/\.$/, '')}; this plan is ${pct(onlineShare)} online.`;
    }
    if (message) {
      add({
        check: 'countryMinimum',
        moduleId: null,
        message,
        blocking: false,
        fixes: [],
        source: rule.source,
      });
      // One key per national rule, so each can be overridden on its own.
      alerts[alerts.length - 1].key = `countryMinimum:${rule.country}:${rule.kind}`;
    }
  }

  // Visa limits: warnings only, never a block, and only when visa students are switched on.
  const visa = standard.visa;
  if (visa?.kind === 'ukvi' && onlineShare > (visa.remoteLimit ?? 0.2) + 1e-9) {
    const over = onlineShare > (visa.remoteUpperLimit ?? 0.4) + 1e-9;
    const limit = Math.round((visa.remoteLimit ?? 0.2) * 100);
    add({
      check: 'visaLimits',
      moduleId: null,
      message: over
        ? `UK Student visa: remote teaching is ${pct(onlineShare)}. Above 40% cannot be offered to visa students.`
        : `UK Student visa: remote teaching is ${pct(onlineShare)}. Over 20% needs UKVI approval for this course.`,
      blocking: false,
      fixes: [
        {
          label: `Set every module to ${limit}% online`,
          modules: Object.fromEntries(
            load
              .filter((m) => Number(m.onlineSharePercent || 0) > limit)
              .map((m) => [m.id, { onlineSharePercent: limit }])
          ),
        },
      ],
      source: visa.source,
    });
  }
  // UK below degree level (RQF 3-5): at least 15 hours a week of daytime classroom study.
  if (
    visa?.kind === 'ukvi' &&
    visa.belowDegreeClassroomHoursPerWeek &&
    (sel.programmeType === 'certificate' || sel.programmeType === 'associate') &&
    sel.deliveryMode !== 'in_person'
  ) {
    add({
      check: 'visaLimits',
      moduleId: null,
      message: `UK Student visa below degree level (RQF 3-5) needs at least ${visa.belowDegreeClassroomHoursPerWeek} hours a week of daytime classroom study; ${modeLabel(sel.deliveryMode).toLowerCase()} delivery may not meet it.`,
      blocking: false,
      fixes: [{ label: 'Switch to in-person delivery', selection: { deliveryMode: 'in_person' } }],
      source: visa.source,
    });
    alerts[alerts.length - 1].key = 'visaLimits:belowDegree';
  }
  // US F-1: only fully online courses count towards the limit; a hybrid course that requires
  // attendance is not limited (Logan Pacey, 1 December 2026: the default hybrid raised it falsely).
  if (visa?.kind === 'f1' && programmeCredits > 0) {
    const fullTime = visa.fullTimeCreditsPerTerm ?? 12;
    const fullyOnline = load.filter((m) => Number(m.onlineSharePercent || 0) >= 100);
    const share = fullyOnline.reduce((n, m) => n + (Number(m.credits) || 0), 0) / programmeCredits;
    const onlineCredits = Math.round(share * fullTime * 10) / 10;
    if (onlineCredits > (visa.onlineCreditsPerTerm ?? 3)) {
      add({
        check: 'visaLimits',
        moduleId: null,
        message: `US F-1: about ${onlineCredits} of a full-time term's ${fullTime} credits are in fully online courses; only ${visa.onlineCreditsPerTerm} count towards full-time study.`,
        blocking: false,
        fixes: [
          {
            label: 'Make the fully online modules hybrid (80% online, attendance required)',
            modules: Object.fromEntries(fullyOnline.map((m) => [m.id, { onlineSharePercent: 80 }])),
          },
        ],
        source: visa.source,
      });
    }
  }

  const byKey = new Map(overrides.map((o) => [o.key, o]));
  return alerts.map((a) => (byKey.has(a.key) ? { ...a, override: byKey.get(a.key) } : a));
}

function modeLabel(mode: string): string {
  return mode === 'in_person' ? 'In-person' : mode === 'online' ? 'Online' : 'Blended';
}

/** Alerts still in force: not overridden. Blocking ones can never be overridden. */
export const openAlerts = (alerts: ComplianceAlert[]) =>
  alerts.filter((a) => a.blocking || !a.override);

/** For the export: overrides with reasons, and warnings nobody answered. */
export function complianceIssues(alerts: ComplianceAlert[]): string[] {
  return alerts.map((a) =>
    a.override
      ? `${a.message} Kept by faculty: "${a.override.reason}".`
      : `${a.blocking ? 'Must fix' : 'Not resolved'}: ${a.message}`
  );
}

export type { SourceRef };
export { selfStudyOf };

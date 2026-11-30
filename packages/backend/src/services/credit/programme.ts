/**
 * The credit standard and compliance of a stored programme.
 *
 * The selection lives on `step1.creditFramework.selection`, with `confirmedAt` once faculty confirm
 * it (Step 4 waits for that). Programmes made before the panel existed have no selection; one is
 * derived from what Step 1 already holds (system, academic level, title, delivery mode) so the
 * panel opens on sensible values, but it still has to be confirmed.
 *
 * Pure, so it can be tested.
 */
import { checkCompliance } from './alerts';
import {
  deliveryKindOf,
  normaliseSelection,
  programmeTypeOf,
  resolveStandard,
  systemIdOf,
} from './standard';
import type {
  ComplianceAlert,
  CreditOverride,
  CreditSelection,
  CreditStandard,
  DeliveryKind,
} from './types';

export function selectionOf(step1: any): CreditSelection {
  const cf = step1?.creditFramework || {};
  const stored = cf.selection || {};
  return normaliseSelection({
    system: stored.system || systemIdOf(cf.system || cf.creditSystem),
    country: stored.country ?? null,
    usTerm: stored.usTerm ?? null,
    programmeType:
      stored.programmeType || programmeTypeOf(step1?.academicLevel, step1?.programTitle),
    deliveryMode: stored.deliveryMode || deliveryKindOf(step1?.delivery?.mode),
    internationalStudents: stored.internationalStudents ?? false,
    hoursPerCredit: stored.hoursPerCredit ?? null,
  });
}

export const creditConfirmedAt = (step1: any): string | null =>
  step1?.creditFramework?.confirmedAt || null;

export const standardOf = (step1: any): CreditStandard => resolveStandard(selectionOf(step1));

export const programmeCreditsOf = (step1: any): number =>
  Number(step1?.creditFramework?.credits) || 0;

/** Step 4's alerts against the programme's standard, with the overrides faculty recorded. */
export function complianceOf(workflow: any): ComplianceAlert[] {
  const modules = workflow?.step4?.modules;
  if (!Array.isArray(modules) || !modules.length) return [];
  return checkCompliance({
    modules,
    programmeCredits: programmeCreditsOf(workflow.step1),
    standard: standardOf(workflow.step1),
    overrides: (workflow.step4.creditOverrides || []) as CreditOverride[],
    // An uploaded programme structure sets the split; equal credits are only the generated default.
    defaultEqual: !workflow.step4.followedBlueprint,
  });
}

/** The Step 1 delivery mode for one of the spec's three, keeping an online sub-mode already set. */
export function step1DeliveryMode(kind: DeliveryKind, current: unknown): string {
  if (kind === 'in_person') return 'in_person';
  if (kind === 'blended') return 'hybrid_blended';
  return String(current || '').startsWith('online') ? String(current) : 'online_facilitated';
}

/** Step 1's credit framework recomputed from a selection and the programme's credits. */
export function creditFrameworkFor(previous: any, selection: CreditSelection, credits: number) {
  const standard = resolveStandard(selection);
  const nonCredit = selection.system === 'non_credit';
  const totalHours = nonCredit
    ? Number(previous?.totalHours) || 120
    : Math.round(credits * standard.hoursPerCredit);
  const contactHoursPercent = Math.round(standard.contactShare * 100);
  const contactHours = Math.round(totalHours * standard.contactShare);
  return {
    standard,
    creditFramework: {
      ...(previous || {}),
      system: selection.system,
      creditSystem: selection.system,
      isCreditAwarding: !nonCredit,
      credits: nonCredit ? undefined : credits,
      totalHours,
      contactHoursPercent,
      contactHours,
      independentHours: totalHours - contactHours,
      customContactPercent: undefined,
      selection: standard.selection,
    },
  };
}

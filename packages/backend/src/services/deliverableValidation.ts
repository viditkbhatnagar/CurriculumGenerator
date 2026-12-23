/**
 * Validation flags for Step 11 (slide decks) and Step 12 (assignment packs).
 *
 * Both steps reported checks that were never run. Step 11's summary set `allMLOsCovered` and
 * `allCitationsValid` to `true` ("Simplified validation"), and approving the step overwrote all
 * four flags with constants, although every deck carries its own computed `validation`. Step
 * 12 set `allMLOsCovered` to `true` and, on the per-module path, `allRubricsComplete` too. The
 * export printed each of them as passed.
 *
 * Every flag below is computed from the stored decks or packs and is false for an empty list.
 *
 * Slide counts follow the one rule in deckRules (Logan Pacey's email of 17 November 2026: the
 * step-level check said 8-15 while the decks were written to 12-18, so 60 of 61 failed).
 *
 * Pure functions only, and no imports beyond deckRules, itself import-free: workflowService cannot be imported by a test (it
 * carries pre-existing type errors that fail the suite), so logic that needs testing has to
 * live outside it.
 */

import { DECK_MAX_SLIDES, DECK_MIN_SLIDES } from './deckRules';

export const MIN_SLIDES_PER_DECK = DECK_MIN_SLIDES;
export const MAX_SLIDES_PER_DECK = DECK_MAX_SLIDES;

export interface DeckLike {
  lessonId?: string;
  slideCount?: number;
  // citationsValid is null when the deck had no verified sources to check against.
  validation?: {
    mlosCovered?: boolean;
    citationsValid?: boolean | null;
    hasFormativeSlide?: boolean;
    // null when the lesson has no case study.
    hasCaseSlide?: boolean | null;
  };
  slides?: { title?: string; speakerNotes?: string }[];
}

export interface Step11ValidationFlags {
  allLessonsHavePPTs: boolean;
  allSlideCountsValid: boolean;
  allMLOsCovered: boolean;
  /** null: no deck's citations could be checked, because no verified sources were supplied. */
  allCitationsValid: boolean | null;
  /** Every deck has a formative-check slide; false for decks that never recorded the check. */
  allDecksHaveFormativeSlide: boolean;
  /** Every deck of a lesson with a case has a case slide; null when no lesson has a case. */
  allCaseLessonsHaveCaseSlide: boolean | null;
  /** No slide is titled "Slide N" or left without notes; null when no stored deck holds slides. */
  allSlidesTitledWithNotes: boolean | null;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const PLACEHOLDER_TITLE = /^slide\s*\d*$/i;

/**
 * A slide's title when the model gave none: taken from what the slide says, never "Slide 12"
 * (20 such titles on the AI programme of December 2026). The lesson title is the last resort.
 */
export function slideTitleFrom(raw: any, lessonTitle: string): string {
  const given = text(raw?.title);
  if (given && !PLACEHOLDER_TITLE.test(given)) return given.substring(0, 80);
  const first = (v: unknown) => (Array.isArray(v) ? text(v[0]?.title ?? v[0]) : text(v));
  const from =
    text(raw?.heading) ||
    text(raw?.term) ||
    first(raw?.steps) ||
    first(raw?.content) ||
    text(raw?.leftTitle) ||
    text(raw?.definition) ||
    text(lessonTitle);
  // The opening clause, cut at a word, without the full stop a sentence would bring.
  const clause = from.split(/[.:;?!]\s/)[0].replace(/[.:;,]+$/, '');
  if (clause.length <= 60) return clause || 'Lesson content';
  return clause.substring(0, 60).replace(/\s+\S*$/, '');
}

/** How many slides are untitled (or titled "Slide N") and how many have no notes. */
export function slideFaults(slides: { title?: string; speakerNotes?: string }[] | undefined) {
  const list = slides || [];
  return {
    untitled: list.filter((s) => !text(s?.title) || PLACEHOLDER_TITLE.test(text(s?.title))).length,
    withoutNotes: list.filter((s) => !text(s?.speakerNotes)).length,
  };
}

/**
 * False if any deck failed or never recorded the check; null if none failed but some were not
 * checked (no verified sources); true only when every deck was checked and passed.
 */
function citationsAcross(list: DeckLike[]): boolean | null {
  if (list.length === 0) return false;
  const results = list.map((d) => d.validation?.citationsValid);
  if (results.some((r) => r === false || r === undefined)) return false;
  return results.every((r) => r === true) ? true : null;
}

/**
 * False if a deck of a lesson with a case lacks the case slide, or never recorded the check; null
 * when no deck's lesson has a case; true when every such deck has one.
 */
function caseSlidesAcross(list: DeckLike[]): boolean | null {
  if (list.length === 0) return false;
  const results = list.map((d) => d.validation?.hasCaseSlide);
  if (results.some((r) => r === false || r === undefined)) return false;
  return results.some((r) => r === true) ? true : null;
}

/** Step 11's totals. */
export function deckSummary(decks: DeckLike[]) {
  const totalSlides = decks.reduce((sum, d) => sum + (d.slideCount || 0), 0);
  return {
    totalPPTDecks: decks.length,
    totalSlides,
    averageSlidesPerLesson: decks.length ? Math.round(totalSlides / decks.length) : 0,
  };
}

/** `lessons`: the ids of the lessons that need a deck, or only how many (step10Completion). */
export function step11ValidationFromDecks(
  decks: DeckLike[],
  lessons: number | string[]
): Step11ValidationFlags {
  const list = decks || [];
  const every = (test: (d: DeckLike) => boolean) => list.length > 0 && list.every(test);
  // Distinct lessons, not deck records: a lesson regenerated twice holds two decks, and
  // counting records let that duplicate stand in for a lesson with no deck at all.
  const withDecks = new Set(list.map((d, i) => d?.lessonId || `deck-${i}`));
  return {
    allLessonsHavePPTs: Array.isArray(lessons)
      ? lessons.length > 0 && lessons.every((id) => withDecks.has(id))
      : lessons > 0 && withDecks.size >= lessons,
    allSlideCountsValid: every(
      (d) =>
        (d.slideCount || 0) >= MIN_SLIDES_PER_DECK && (d.slideCount || 0) <= MAX_SLIDES_PER_DECK
    ),
    allMLOsCovered: every((d) => d.validation?.mlosCovered === true),
    allCitationsValid: citationsAcross(list),
    allDecksHaveFormativeSlide: every((d) => d.validation?.hasFormativeSlide === true),
    allCaseLessonsHaveCaseSlide: caseSlidesAcross(list),
    allSlidesTitledWithNotes: !list.some((d) => Array.isArray(d.slides))
      ? list.length
        ? null
        : false
      : list.every((d) => {
          const faults = slideFaults(d.slides);
          return faults.untitled === 0 && faults.withoutNotes === 0;
        }),
  };
}

export interface PackVariantLike {
  assignmentId?: string;
  answerKey?: unknown[];
  markScheme?: unknown;
  rubric?: { linkedMLOs?: string[] }[];
  assessedOutcomes?: { mloId?: string }[];
}

export interface PackLike {
  moduleId?: string;
  variants?: {
    in_person?: PackVariantLike;
    self_study?: PackVariantLike;
    hybrid?: PackVariantLike;
  };
}

export interface ModuleOutcomesLike {
  id?: string;
  mlos?: { id?: string }[];
}

export interface Step12ValidationFlags {
  allModulesHaveAssignments: boolean;
  allVariantsGenerated: boolean;
  allMLOsCovered: boolean;
  allRubricsComplete: boolean;
}

/** An auto-marked pack is complete with an answer key and mark scheme in place of a rubric. */
function hasMarkScheme(v: PackVariantLike | undefined): boolean {
  return Array.isArray(v?.answerKey) && v!.answerKey!.length > 0 && !!v?.markScheme;
}

function variantsOf(pack: PackLike): (PackVariantLike | undefined)[] {
  const v = pack.variants || {};
  return [v.in_person, v.self_study, v.hybrid];
}

/**
 * A variant whose generation failed is stored as a placeholder so the other variants are not
 * lost. It lists every module outcome as assessed and has an empty rubric and the brief
 * "Generation failed - please retry", so counting it reported outcomes covered, and the
 * variant generated, for work that was never done.
 */
export function isPlaceholderVariant(variant: PackVariantLike | undefined): boolean {
  return /-placeholder$/.test(String(variant?.assignmentId || ''));
}

const generated = (variant: PackVariantLike | undefined): variant is PackVariantLike =>
  !!variant && !isPlaceholderVariant(variant);

export const PACK_VARIANTS = ['in_person', 'self_study', 'hybrid'] as const;
export type PackVariantName = (typeof PACK_VARIANTS)[number];

/** Delivery variants a module's pack still needs: absent, or stored as a failed placeholder. */
export function missingPackVariants(pack: PackLike | undefined): PackVariantName[] {
  return PACK_VARIANTS.filter((name) => !generated(pack?.variants?.[name]));
}

/**
 * A module's Step 12 work is done only when all three variants were generated. Chaining,
 * the status count, approval and the page each used to ask only whether a pack existed, so a
 * module whose three variants had all failed counted as finished and was never retried: on
 * the BBA (16 Oct 2026) 110 of 138 variants were placeholders behind "3 variants generated".
 */
export function isModulePackComplete(pack: PackLike | undefined): boolean {
  return !!pack && missingPackVariants(pack).length === 0;
}

export function completePackModuleIds(packs: PackLike[] | undefined): Set<string> {
  return new Set(
    (packs || [])
      .filter(isModulePackComplete)
      .map((p) => p.moduleId)
      .filter((id): id is string => !!id)
  );
}

/**
 * The next module to generate after the module at `afterIndex`. A module that fails every
 * attempt used to halt the run, because each job took the first incomplete module and only a
 * success chained onward. After a failure the run moves forward without wrapping, so the same
 * module is not retried in a loop; after a success it wraps to modules skipped earlier.
 */
export function nextIncompleteModuleIndex(
  modules: { id?: string }[],
  completeIds: Set<string>,
  afterIndex: number,
  wrap: boolean
): number {
  const incomplete = (i: number) => !!modules[i]?.id && !completeIds.has(modules[i].id as string);
  for (let i = afterIndex + 1; i < modules.length; i++) if (incomplete(i)) return i;
  if (wrap)
    for (let i = 0; i <= Math.min(afterIndex, modules.length - 1); i++) if (incomplete(i)) return i;
  return -1;
}

/**
 * Whether a parsed model reply is a pack a student could use. A reply cut off at the token
 * limit, or one that answers with an outline, parses to an object without a rubric or
 * instructions; storing it as generated is the failure this replaces.
 */
export function isUsableGeneratedPack(parsed: any, opts: { autoMarked?: boolean } = {}): boolean {
  if (!parsed || typeof parsed !== 'object') return false;
  const rubric = Array.isArray(parsed.rubric) ? parsed.rubric : [];
  const steps = Array.isArray(parsed.brief?.stepByStepInstructions)
    ? parsed.brief.stepByStepInstructions
    : [];
  // An auto-marked assessment has no rubric; its marking material is attached after the reply.
  return (opts.autoMarked || rubric.length > 0) && steps.length > 0;
}

/**
 * The stored outcome id a pack's label refers to.
 *
 * The Step 12 prompt listed a module's outcomes as "MLO 1", "MLO 2"... without their ids and
 * then asked for "exact MLO ID", so packs name outcomes by position. Every pack in a sampled
 * eight-module programme did, and its coverage check failed although each outcome was
 * assessed. A positional label resolves to the module's outcome in that position; an id
 * passes through; anything else is returned unchanged and matches nothing.
 */
export function resolveOutcomeLabel(label: string, moduleOutcomeIds: string[]): string {
  const text = String(label || '').trim();
  if (moduleOutcomeIds.includes(text)) return text;
  const positional = /^(?:MLO|LO|Outcome)\s*#?\s*(\d+)$/i.exec(text);
  if (positional) {
    const id = moduleOutcomeIds[Number(positional[1]) - 1];
    if (id) return id;
  }
  return text;
}

/** Outcome ids a pack assesses: named in a rubric criterion or listed as an assessed outcome. */
function outcomesAssessed(pack: PackLike): Set<string> {
  const ids = new Set<string>();
  for (const variant of variantsOf(pack).filter(generated)) {
    for (const criterion of variant?.rubric || []) {
      for (const id of criterion?.linkedMLOs || []) ids.add(id);
    }
    for (const outcome of variant?.assessedOutcomes || []) {
      if (outcome?.mloId) ids.add(outcome.mloId);
    }
  }
  return ids;
}

export function step12ValidationFromPacks(
  packs: PackLike[],
  modules: ModuleOutcomesLike[]
): Step12ValidationFlags {
  const list = packs || [];
  const mods = modules || [];
  const byModule = new Map(list.map((p) => [p.moduleId, p]));
  const every = (test: (p: PackLike) => boolean) => list.length > 0 && list.every(test);

  return {
    allModulesHaveAssignments: mods.length > 0 && mods.every((m) => byModule.has(m.id)),
    allVariantsGenerated: every((p) => variantsOf(p).every(generated)),
    // "All module learning outcomes covered" in the export: every outcome of every module is
    // assessed by that module's pack.
    allMLOsCovered:
      mods.length > 0 &&
      mods.every((m) => {
        const pack = byModule.get(m.id);
        const mlos = (m.mlos || []).map((o) => o?.id).filter((id): id is string => !!id);
        if (!pack || mlos.length === 0) return false;
        const assessed = new Set(
          Array.from(outcomesAssessed(pack)).map((label) => resolveOutcomeLabel(label, mlos))
        );
        return mlos.every((id) => assessed.has(id));
      }),
    allRubricsComplete: every((p) =>
      variantsOf(p).every((v) => (v?.rubric || []).length > 0 || hasMarkScheme(v))
    ),
  };
}

export interface Step12Summary {
  totalModules: number;
  totalAssignmentPacks: number;
  averageCriteriaPerRubric: number;
}

/**
 * Step 12's summary figures, counted from the packs. The module-by-module generator, which
 * production uses, wrote three packs per module and "0 // Simplified" criteria per rubric
 * whatever was generated, and the Word export printed both. Placeholder variants (failed
 * generations) are not packs.
 */
export function step12SummaryFromPacks(packs: PackLike[]): Step12Summary {
  const list = packs || [];
  const real = list.flatMap((p) => variantsOf(p).filter(generated));
  const criteria = real.reduce((n, v) => n + (v.rubric || []).length, 0);
  return {
    totalModules: new Set(list.map((p) => p.moduleId).filter(Boolean)).size,
    totalAssignmentPacks: real.length,
    averageCriteriaPerRubric: real.length ? Math.round((criteria / real.length) * 10) / 10 : 0,
  };
}

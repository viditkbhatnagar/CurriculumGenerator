/**
 * An edited Step 10 Word file, applied to the stored lessons.
 *
 * Rejin sir, 22 December 2026: "The option to upload an edited file should be available at
 * every stage of the workflow." Step 10 has had its own upload since June, and it stopped
 * taking part of what the file holds when the export's headings were reworded in September:
 * lesson objectives, linked outcomes, the case study block and the independent study readings
 * were dropped without a word, and every upload stored the "Slide deck…" and "Case study: …"
 * lines as readings (Sumith, 23 December 2026; 194 such readings were in the live database).
 *
 * Two rules now hold for every upload:
 *
 * 1. What the author did not edit is not touched. The module is printed as the export prints
 *    it today and read by the same reader as the file; only what reads differently in the
 *    file is applied. Whatever the print loses (a "-" for an empty cell, hours worked out from
 *    Step 4, a case named by its title) is lost on both sides, so it never reaches the store.
 * 2. What the author edited and the upload does not take is named in the result.
 */
import { loggingService } from './loggingService';
import {
  ParsedActivity,
  ParsedLesson,
  ParsedStep10Module,
  step10ImportService,
} from './step10ImportService';
import { wordExportService } from './wordExportService';

// Stored steps are free-form documents.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const isObject = (v: unknown): v is Record<string, Json> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const norm = (s: unknown) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
/** The export prints "-" for an empty cell. */
const dash = (s: unknown) => (String(s ?? '').trim() === '-' ? '' : String(s ?? '').trim());

/** What the programme holds that a lesson can cite. */
export interface LessonUploadContext {
  moduleCode?: string;
  /** The stored lesson as the export prints it today, read by the same reader as the file. */
  printed?: ParsedLesson;
  /** The codes of the module's outcomes (Step 4), the programme's (Step 3), and its KSCs (Step 2). */
  mloCodes?: string[];
  ploCodes?: string[];
  kscCodes?: string[];
  /** Case study id to title (Step 8). */
  caseTitles?: Map<string, string>;
  /** Told to the author with the result. */
  note?: (text: string) => void;
}

/**
 * The codes an outcome line links: "M1-LO1 — wording M1-LO2 — wording", or bare codes. Word
 * saves the line breaks between entries as spaces, so an entry is found by its code: a known
 * code, or anything shaped like one, standing before a dash; and a bare code standing before
 * another entry or at the end. A code named inside the wording is not a link.
 */
export function codesIn(
  segment: string,
  known: string[] = [],
  separator: 'dash' | 'colon' = 'dash'
) {
  const isKnown = new Set(known.map((k) => String(k).trim()).filter(Boolean));
  const tokens = String(segment || '')
    .split(/\s+/)
    .filter(Boolean);
  const body = (t: string) => t.replace(/[,;:]+$/, '');
  const codeLike = (t: string) => /^[A-Za-z][\w.-]*\d[\w.-]*$/.test(t);
  const marked = (i: number) =>
    separator === 'colon' ? /:$/.test(tokens[i]) : /^[—–-]+$/.test(tokens[i + 1] || '');
  const bareOnly = tokens.every((t) => isKnown.has(body(t)) || codeLike(body(t)));
  const entry: boolean[] = [];
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const code = body(tokens[i]);
    if (!isKnown.has(code) && !codeLike(code)) entry[i] = false;
    else if (marked(i)) entry[i] = true;
    else entry[i] = (bareOnly || isKnown.has(code)) && (i === tokens.length - 1 || entry[i + 1]);
  }
  const codes = tokens.filter((_, i) => entry[i]).map(body);
  return [...new Set(codes)];
}

/**
 * The file's list as stored items. A line that reads as the export prints it stands for the
 * stored item it prints, which is kept whole and untouched; any other line is made anew, from
 * a stored item left over when `make` finds one that fits.
 */
export function mergedList<T>(
  file: string[],
  printed: string[] | undefined,
  stored: T[] | undefined,
  make: (line: string, spare: T[]) => T
): T[] {
  const old = Array.isArray(stored) ? stored : [];
  const lined = Array.isArray(printed) && printed.length === old.length ? printed : null;
  const taken = old.map(() => false);
  const out: Array<{ value: T } | null> = file.map(() => null);
  if (lined) {
    file.forEach((line, i) => {
      const here = i < lined.length && !taken[i] && lined[i] === line;
      const at = here ? i : lined.findIndex((p, k) => !taken[k] && p === line);
      if (at < 0) return;
      taken[at] = true;
      out[i] = { value: old[at] };
    });
  }
  const spare = lined ? old.filter((_, k) => !taken[k]) : [...old];
  return file.map((line, i) => (out[i] ? out[i]!.value : make(line, spare)));
}

/** "Reading: citation (15 min)", or the citation alone. */
function materialReading(line: string) {
  const text = line.replace(/^Reading:\s*/i, '').trim();
  const timed = text.match(/^(.*?)\s*\((\d+)\s*min(?:ute)?s?\.?\)$/i);
  return { citation: (timed ? timed[1] : text).trim(), minutes: timed ? Number(timed[2]) : null };
}

/** "citation (60 min, intermediate)", or the citation alone. */
function studyReading(line: string) {
  const timed = line.match(/^(.*?)\s*\((\d+)\s*min(?:ute)?s?\.?\s*(?:,\s*([^()]*))?\)$/i);
  const level = timed?.[3]?.trim();
  return {
    citation: (timed ? timed[1] : line).trim(),
    minutes: timed ? Number(timed[2]) : null,
    level: level && !/^n\/a$/i.test(level) ? level : '',
  };
}

const materialKind = (line: string): 'deck' | 'legacyDeck' | 'cases' | 'reading' =>
  /^Slide deck for this lesson\b/i.test(line)
    ? 'deck'
    : /^PPT Deck:/i.test(line)
      ? 'legacyDeck'
      : /^Case (?:study|files?):/i.test(line)
        ? 'cases'
        : 'reading';

/**
 * The case studies a "Case study: title; title" line names, as the references the lesson
 * stores. A title is the lesson's own stored case first, then a case study of Step 8; a name
 * that is neither is kept as written and the author is told.
 */
function casesNamed(lines: string[], stored: string[], ctx: LessonUploadContext, where: string) {
  const titles = ctx.caseTitles || new Map<string, string>();
  const spare = [...stored];
  const resolve = (name: string): string | null => {
    const wanted = norm(name);
    const own = spare.findIndex((ref) => norm(titles.get(String(ref)) || ref) === wanted);
    if (own >= 0) return String(spare.splice(own, 1)[0]);
    for (const [id, title] of titles) {
      if (norm(title) === wanted || norm(id) === wanted) return id;
    }
    return null;
  };
  const refs: string[] = [];
  for (const line of lines) {
    const legacy = /^Case files?:/i.test(line);
    const pieces = line
      .replace(/^Case (?:study|files?):\s*/i, '')
      .split(legacy ? /\s*[,;]\s*/ : /\s*;\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    // A title can hold the "; " that separates titles, so the longest run that is one is taken.
    for (let i = 0; i < pieces.length; ) {
      let found: string | null = null;
      let end = pieces.length;
      for (; end > i && !found; end -= 1) found = resolve(pieces.slice(i, end).join('; '));
      if (found) {
        refs.push(found);
        i = end + 1;
      } else {
        refs.push(pieces[i]);
        if (titles.size) {
          ctx.note?.(
            `${where}: "${pieces[i]}" is not the title of a case study in Step 8. It was saved as written.`
          );
        }
        i += 1;
      }
    }
  }
  return [...new Set(refs)];
}

function applyMaterials(live: Json, pl: ParsedLesson, ctx: LessonUploadContext, where: string) {
  const clean = (list?: string[]) => (list || []).map((l) => String(l).trim()).filter(Boolean);
  const lines = clean(pl.materials);
  const printed = ctx.printed ? clean(ctx.printed.materials) : null;
  if (!lines.length || (printed && same(lines, printed))) return;
  const of = (list: string[], kind: string) => list.filter((l) => materialKind(l) === kind);
  const existing = isObject(live.materials) ? live.materials : {};
  const next: Json = { ...existing };

  // The reference is written when the deck is made in Step 11, and printed only once it exists.
  const deck = of(lines, 'deck');
  if (printed && deck.length && !same(deck, of(printed, 'deck'))) {
    ctx.note?.(
      `${where}: the slide deck reference is set when the deck is made in Step 11. The edit to it was not saved.`
    );
  }
  const legacyDeck = of(lines, 'legacyDeck');
  if (legacyDeck.length && (!printed || !same(legacyDeck, of(printed, 'legacyDeck')))) {
    next.pptDeckRef = legacyDeck[0].replace(/^PPT Deck:\s*/i, '').trim();
  }

  const cases = of(lines, 'cases');
  if (cases.length && (!printed || !same(cases, of(printed, 'cases')))) {
    const stored = Array.isArray(existing.caseFiles) ? existing.caseFiles.map(String) : [];
    next.caseFiles = casesNamed(cases, stored, ctx, where);
  }

  const readings = of(lines, 'reading');
  const printedReadings = printed ? of(printed, 'reading') : undefined;
  if (!printedReadings || !same(readings, printedReadings)) {
    // Nothing is deleted by leaving a block out: a file with no reading lines keeps them.
    if (!readings.length && printedReadings) {
      ctx.note?.(
        `${where}: the file lists no readings under Required Materials. The stored ones were kept, as this upload does not delete.`
      );
    }
    if (readings.length || !printedReadings) {
      next.readingReferences = mergedList<Json>(
        readings,
        printedReadings,
        existing.readingReferences,
        (line, spare) => {
          const { citation, minutes } = materialReading(line);
          const at = spare.findIndex((r) => norm(r?.citation) === norm(citation));
          const prior = at >= 0 ? spare.splice(at, 1)[0] : null;
          return prior
            ? { ...prior, citation, estimatedMinutes: minutes ?? prior.estimatedMinutes ?? 0 }
            : { sourceId: '', citation, estimatedMinutes: minutes ?? 0 };
        }
      );
    }
  }
  if (!same(next, existing) || !isObject(live.materials)) {
    live.materials = {
      ...next,
      pptDeckRef: next.pptDeckRef || '',
      caseFiles: Array.isArray(next.caseFiles) ? next.caseFiles : [],
      readingReferences: Array.isArray(next.readingReferences) ? next.readingReferences : [],
    };
  }
}

function applyActivities(live: Json, pl: ParsedLesson, ctx: LessonUploadContext) {
  const file = pl.activities;
  if (!Array.isArray(file) || !file.length) return;
  const printed = ctx.printed?.activities;
  if (ctx.printed && same(file, printed || [])) return;
  const existing: Json[] = Array.isArray(live.activities) ? live.activities : [];
  const row = (a: ParsedActivity) => JSON.stringify([a.title, a.type, a.duration, a.description]);
  const lined = Array.isArray(printed) && printed.length === existing.length ? printed : null;
  const taken = existing.map(() => false);
  const kept: Array<Json | null> = file.map(() => null);
  // A row that reads as printed is the stored activity it prints: kept whole, moved if moved.
  if (lined) {
    file.forEach((pa, i) => {
      const here = i < lined.length && !taken[i] && row(lined[i]) === row(pa);
      const at = here ? i : lined.findIndex((p, k) => !taken[k] && row(p) === row(pa));
      if (at < 0) return;
      taken[at] = true;
      kept[i] =
        pa.sequenceOrder === lined[at].sequenceOrder
          ? existing[at]
          : { ...existing[at], sequenceOrder: pa.sequenceOrder };
    });
  }
  // Any other row is matched to a stored activity by title first (survives reorder), then by
  // sequence order, so the fields the file does not print follow the edited row.
  const match = (pa: ParsedActivity): Json | null => {
    const title = norm(pa.title);
    let at = title ? existing.findIndex((a, k) => !taken[k] && norm(a?.title) === title) : -1;
    if (at < 0) {
      at = existing.findIndex((a, k) => !taken[k] && a?.sequenceOrder === pa.sequenceOrder);
    }
    if (at < 0) return null;
    taken[at] = true;
    return existing[at];
  };
  live.activities = file.map((pa, i) => {
    if (kept[i]) return kept[i];
    const ex = match(pa) || {};
    const type = dash(pa.type);
    return {
      ...ex,
      activityId: ex.activityId || `${ctx.moduleCode || 'M'}-L${live.lessonNumber}-A${i + 1}`,
      sequenceOrder: pa.sequenceOrder || i + 1,
      title: pa.title,
      type: type || ex.type || 'mini_lecture',
      duration: pa.duration || ex.duration || 0,
      description: dash(pa.description) || ex.description || '',
      involvesAI: type === 'ai_activity' || ex.involvesAI === true,
      teachingMethod: ex.teachingMethod || '',
      resources: ex.resources || [],
      instructorActions: ex.instructorActions || [],
      studentActions: ex.studentActions || [],
    };
  });
}

function applyOutcomeLinks(live: Json, pl: ParsedLesson, ctx: LessonUploadContext, where: string) {
  const kinds = [
    ['mlo', 'linkedMLOs', ctx.mloCodes, 'module outcome', 'Step 4'],
    ['plo', 'linkedPLOs', ctx.ploCodes, 'programme outcome', 'Step 3'],
    ['ksc', 'linkedKSCs', ctx.kscCodes, 'knowledge, skill or competency', 'Step 2'],
  ] as const;
  let reworded = false;
  for (const [key, field, known, name, step] of kinds) {
    const line = pl.alignment?.[key];
    const stored: string[] = Array.isArray(live[field]) ? live[field].map(String) : [];
    if (line === undefined) {
      // The older print: "MLOs: a, b | PLOs: c".
      const legacy = (pl as Json)[field] as string[] | undefined;
      if (legacy?.length && (!ctx.printed || !same(legacy, (ctx.printed as Json)[field]))) {
        live[field] = legacy;
      }
      continue;
    }
    if (ctx.printed && line === ctx.printed.alignment?.[key]) continue;
    const found = codesIn(line, [...(known || []), ...stored]);
    // A code the programme does not hold is a slip of the pen or an old download: not linked.
    const allowed = new Set([...(known || []), ...stored]);
    const codes = known?.length ? found.filter((c) => allowed.has(c)) : found;
    const unknown = found.filter((c) => !codes.includes(c));
    if (unknown.length) {
      ctx.note?.(
        `${where} cites ${unknown.join(', ')}, which is not a ${name} in ${step}. It was not linked.`
      );
    }
    if (!codes.length) {
      if (!unknown.length) {
        ctx.note?.(
          `${where}: no ${name} code could be read from "${line.slice(0, 90)}". The stored links were kept.`
        );
      }
      continue;
    }
    if (same([...codes].sort(), [...stored].sort())) {
      reworded = true;
      continue;
    }
    live[field] = codes;
  }
  if (reworded) {
    ctx.note?.(
      `${where}: the outcome lines differ from the stored ones but name the same outcomes. The wording of an outcome is changed in its own step (Steps 2 to 4), so nothing was saved from those lines.`
    );
  }
}

function applyCaseStudy(live: Json, pl: ParsedLesson, ctx: LessonUploadContext, where: string) {
  const file = pl.caseStudy;
  if (!file) return;
  const printed = ctx.printed?.caseStudy;
  if (ctx.printed && same(file, printed)) return;
  if (!isObject(live.caseStudyActivity)) {
    ctx.note?.(
      `${where}: the file holds a case study block, and this lesson has no case study. A lesson's case study is set up in the app, so the block was not saved.`
    );
    return;
  }
  const edited = (key: 'caseTitle' | 'activityType' | 'duration' | 'learningPurpose') =>
    file[key] !== undefined && file[key] !== '' && (!ctx.printed || file[key] !== printed?.[key]);
  const next = { ...live.caseStudyActivity };
  if (edited('caseTitle')) next.caseTitle = file.caseTitle;
  if (edited('activityType')) next.activityType = file.activityType;
  if (edited('duration')) {
    next.duration = /^\d+(\.\d+)?$/.test(file.duration!) ? Number(file.duration) : file.duration;
  }
  if (edited('learningPurpose')) next.learningPurpose = file.learningPurpose;
  if (!same(next, live.caseStudyActivity)) live.caseStudyActivity = next;
}

function applyIndependentStudy(live: Json, pl: ParsedLesson, ctx: LessonUploadContext) {
  const file = pl.independentStudy;
  if (!file) return;
  const printed = ctx.printed?.independentStudy;
  const existing = isObject(live.independentStudy) ? live.independentStudy : {};
  const next: Json = { ...existing };
  if (
    file.estimatedEffort !== undefined &&
    (!ctx.printed || file.estimatedEffort !== printed?.estimatedEffort)
  ) {
    next.estimatedEffort = file.estimatedEffort;
  }
  for (const key of ['coreReadings', 'supplementaryReadings'] as const) {
    const lines = (file[key] || []).map((l) => l.trim()).filter(Boolean);
    const was = ctx.printed
      ? (printed?.[key] || []).map((l) => l.trim()).filter(Boolean)
      : undefined;
    if (!lines.length || (was && same(lines, was))) continue;
    next[key] = mergedList<Json>(lines, was, existing[key], (line, spare) => {
      const { citation, minutes, level } = studyReading(line);
      const at = spare.findIndex((r) => norm(r?.citation) === norm(citation));
      const prior = at >= 0 ? spare.splice(at, 1)[0] : null;
      return prior
        ? {
            ...prior,
            citation,
            estimatedMinutes: minutes ?? prior.estimatedMinutes ?? 0,
            ...(level ? { complexityLevel: level } : {}),
          }
        : {
            sourceId: '',
            citation,
            estimatedMinutes: minutes ?? 0,
            ...(level ? { complexityLevel: level } : {}),
          };
    });
  }
  if (!same(next, existing)) {
    live.independentStudy = {
      ...next,
      coreReadings: Array.isArray(next.coreReadings) ? next.coreReadings : [],
      supplementaryReadings: Array.isArray(next.supplementaryReadings)
        ? next.supplementaryReadings
        : [],
      estimatedEffort: next.estimatedEffort ?? 0,
    };
  }
}

/**
 * Apply what an uploaded lesson holds onto the stored lesson. With `ctx.printed`, the stored
 * lesson as the export prints it today, only what the file words differently is applied, so
 * an unedited lesson is left exactly as it is; without it (a lesson the file adds) everything
 * the file holds is applied. The activity sequence keeps each activity's fields the file does
 * not print (teaching method, resources, instructor and student actions) by matching on title
 * then sequence order, so editing or reordering the visible columns does not wipe them.
 */
export function applyParsedLessonFields(
  live: Json,
  pl: ParsedLesson,
  ctx: LessonUploadContext = {}
): void {
  const printed = ctx.printed;
  const where = `Lesson ${pl.lessonNumber}`;
  const edited = (key: keyof ParsedLesson) => !printed || !same(pl[key], printed[key]);

  if (pl.lessonTitle && edited('lessonTitle')) live.lessonTitle = pl.lessonTitle;
  if (pl.duration !== null && pl.duration > 0 && edited('duration')) live.duration = pl.duration;
  if (Array.isArray(pl.objectives) && pl.objectives.length > 0 && edited('objectives')) {
    live.objectives = mergedList<Json>(
      pl.objectives,
      printed?.objectives,
      live.objectives,
      (line) => line
    );
  }
  if (pl.bloomLevel && edited('bloomLevel')) live.bloomLevel = pl.bloomLevel;
  applyOutcomeLinks(live, pl, ctx, where);

  if (pl.topicCoverage) {
    const was: Json = printed?.topicCoverage || {};
    const changes = Object.entries(pl.topicCoverage).filter(
      ([key, value]) => !printed || !same(value, was[key])
    );
    if (changes.length) {
      live.topicCoverage = { ...(live.topicCoverage || {}), ...Object.fromEntries(changes) };
    }
  }

  if (pl.independentActivity) {
    const was: Json = printed?.independentActivity || {};
    // The hours are not the lesson's: the export works them out from the module's
    // independent hours in Step 4 and its number of lessons. Saving the printed figure
    // overwrote the lesson with it on every upload.
    const { independentHours, ...cells } = pl.independentActivity;
    if (printed && independentHours !== was.independentHours) {
      ctx.note?.(
        `${where}: independent hours are worked out from the module's independent hours in Step 4 and its number of lessons. The edit to them was not saved.`
      );
    }
    const changes = Object.entries(cells)
      .filter(([key, value]) => !printed || !same(value, was[key]))
      .map(([key, value]) => [key, dash(value)]);
    if (changes.length) {
      live.independentActivity = {
        ...(live.independentActivity || {}),
        ...Object.fromEntries(changes),
      };
    }
  }

  if (pl.instructorNotes) {
    const was = printed?.instructorNotes || {};
    const notes = pl.instructorNotes;
    const set = (key: string, value: Json) => {
      live.instructorNotes = { ...(live.instructorNotes || {}), [key]: value };
    };
    if (
      notes.pedagogicalGuidance &&
      (!printed || notes.pedagogicalGuidance !== was.pedagogicalGuidance)
    ) {
      set('pedagogicalGuidance', notes.pedagogicalGuidance);
    }
    if (
      notes.pacingSuggestions &&
      (!printed || notes.pacingSuggestions !== was.pacingSuggestions)
    ) {
      set('pacingSuggestions', notes.pacingSuggestions);
    }
    if (
      notes.adaptationOptions?.length &&
      (!printed || !same(notes.adaptationOptions, was.adaptationOptions))
    ) {
      set(
        'adaptationOptions',
        mergedList<Json>(
          notes.adaptationOptions,
          was.adaptationOptions,
          live.instructorNotes?.adaptationOptions,
          (line) => line
        )
      );
    }
  }

  applyMaterials(live, pl, ctx, where);
  applyCaseStudy(live, pl, ctx, where);
  applyIndependentStudy(live, pl, ctx);
  applyActivities(live, pl, ctx);
}

/** The parts of a lesson the export prints, by the name an author knows them by. */
const PARTS: Array<[string, (l: ParsedLesson) => unknown]> = [
  ['duration', (l) => l.duration],
  ['Bloom level', (l) => l.bloomLevel],
  ['module outcomes', (l) => l.alignment?.mlo ?? l.linkedMLOs?.length],
  ['programme outcomes', (l) => l.alignment?.plo ?? l.linkedPLOs?.length],
  ['knowledge, skills and competencies', (l) => l.alignment?.ksc ?? l.linkedKSCs?.length],
  ['objectives', (l) => l.objectives?.length],
  ['exact topic', (l) => l.topicCoverage?.exactTopic],
  ['subtopics', (l) => l.topicCoverage?.subtopics?.length],
  ['practical activity', (l) => l.topicCoverage?.practicalActivity],
  ['student evidence', (l) => l.topicCoverage?.studentEvidence],
  ['activity sequence', (l) => l.activities?.length],
  ['required materials', (l) => l.materials?.length],
  ['instructor notes', (l) => l.instructorNotes?.pedagogicalGuidance],
  ['adaptation options', (l) => l.instructorNotes?.adaptationOptions?.length],
  ['case study', (l) => l.caseStudy],
  ['case study type and duration', (l) => l.caseStudy?.activityType ?? l.caseStudy?.duration],
  ['case study purpose', (l) => l.caseStudy?.learningPurpose],
  ['independent study minutes', (l) => l.independentStudy?.estimatedEffort !== undefined],
  ['core readings', (l) => l.independentStudy?.coreReadings?.length],
  ['supplementary readings', (l) => l.independentStudy?.supplementaryReadings?.length],
  ['independent activity block', (l) => l.independentActivity],
];

/** The parts the export prints for a stored lesson that the file leaves out. Nothing is deleted. */
export function partsLeftOut(pl: ParsedLesson, printed?: ParsedLesson): string[] {
  if (!printed) return [];
  return PARTS.filter(([, has]) => has(printed) && !has(pl)).map(([name]) => name);
}

/** Every line of a parsed module the reader takes nothing from. */
export const unreadLines = (mod?: ParsedStep10Module | null): string[] =>
  mod ? [...(mod.unread || []), ...mod.lessons.flatMap((l) => l.unread || [])] : [];

/**
 * One stored module as the export prints it today, read back by the reader of uploaded files:
 * what each stored lesson looks like to that reader. Null when the print does not read back
 * lesson for lesson, in which case the upload applies everything the file holds, as it did
 * before.
 */
export async function printedModule(
  workflow: Json,
  plan: Json
): Promise<{ lessons: ParsedLesson[]; unread: string[] } | null> {
  try {
    const buffer = await wordExportService.generateStepDocument(
      {
        projectName: workflow.projectName,
        step1: workflow.step1,
        step2: workflow.step2,
        step3: workflow.step3,
        step4: workflow.step4,
        step8: workflow.step8,
        step10: { ...(workflow.step10 || {}), moduleLessonPlans: [plan] },
        step11: workflow.step11,
      } as Json,
      10,
      { moduleScoped: true }
    );
    const parsed = await step10ImportService.parseDocx(buffer);
    const lessons = parsed.modules.flatMap((m) => m.lessons);
    if (lessons.length !== (plan.lessons || []).length) return null;
    return { lessons, unread: parsed.modules.flatMap((m) => unreadLines(m)) };
  } catch (error) {
    loggingService.warn('Step 10 upload: the module could not be printed to compare with', {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/** What Steps 2, 3, 4 and 8 hold that a lesson of this module can cite. */
export function lessonUploadContext(workflow: Json, plan: Json) {
  const text = (v: unknown) => String(v ?? '').trim();
  const modules: Json[] = workflow.step4?.modules || [];
  const module =
    modules.find((m) => m?.id && String(m.id) === String(plan.moduleId)) ||
    modules.find((m) => norm(m?.title) && norm(m.title) === norm(plan.moduleTitle || plan.title));
  const kscCodes = ['knowledgeItems', 'skillItems', 'competencyItems'].flatMap((group) =>
    ((workflow.step2?.[group] || []) as Json[]).map((item) => text(item?.id || item?.code))
  );
  const caseTitles = new Map<string, string>();
  for (const cs of (workflow.step8?.caseStudies || []) as Json[]) {
    if (text(cs?.id) && cs?.title) caseTitles.set(text(cs.id), String(cs.title));
  }
  return {
    moduleCode: plan.moduleCode || plan.code,
    mloCodes: ((module?.mlos || []) as Json[]).map((m) => text(m?.code || m?.id)).filter(Boolean),
    ploCodes: ((workflow.step3?.outcomes || []) as Json[])
      .map((o) => text(o?.code || o?.id))
      .filter(Boolean),
    kscCodes: kscCodes.filter(Boolean),
    caseTitles,
  };
}

/**
 * Model fallback for course documents that are prose rather than structure.
 *
 * Athira Hari at India Learns asked on 19 November 2026 to develop ChatGPT-drafted courses
 * here. When a document has no table, headings or list the parser can read, the model is
 * asked to lift out only what the text says, as JSON, and the answer is normalised through
 * the same checks as parsed data. The author reviews everything it returns before use.
 */
import { openaiService } from './openaiService';
import { loggingService } from './loggingService';
import { withUsageContext } from './usageContext';
import { flagsFor } from './courseDocumentParser';
import type { ExtractedCourse, ExtractedModule } from './courseDocumentParser';

/**
 * The document is read in parts of this size and the parts are merged, so all of it is read.
 * Rejin sir, 22 December 2026: "the system appears to process only partial information"; a
 * 534,000-character programme document was cut to its first 40,000 characters (7%).
 */
export const MODEL_PART_CHARS = 100000;
/** ponytail: twelve parts (1.2 million characters); beyond it the rest is not read and the author is told. */
export const MODEL_MAX_PARTS = 12;

const SYSTEM = `You extract the structure of a course document. Return only what the text states.
Never invent, infer or complete anything: if a field is not in the text, use "" for text, null for numbers and [] for lists.
Return JSON: {
 "title": string, "description": string, "purpose": string,
 "level": string (the level wording as written), "credentialType": string (certificate, diploma etc. as written),
 "credits": number|null, "totalHours": number|null, "targetLearners": string,
 "jobRoles": [{"title": string, "description": string, "tasks": [string]}],
 "modules": [{"title": string, "credits": number|null, "contactHours": number|null, "independentHours": number|null, "totalHours": number|null, "topics": [string], "outcomes": [string]}]
}
Copy the wording of the text for every text field: do not summarise, merge or reword.
Keep modules in the order of the text.
A module is a taught unit of the programme (also called a unit or course). A lesson, quiz, assessment, assignment, case study, slide deck, exam section or project stage is not a module: never list one as a module.
A long document is sent in parts. Return only what the part in front of you states; another part may hold the rest.`;

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

/** The model's JSON as an ExtractedCourse, dropping anything of the wrong type. */
export function normaliseModelCourse(raw: unknown): ExtractedCourse {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const modules: ExtractedModule[] = (Array.isArray(r.modules) ? r.modules : [])
    .map(
      (m): Record<string, unknown> =>
        m && typeof m === 'object' ? (m as Record<string, unknown>) : {}
    )
    .filter((m) => str(m.title))
    .map((m, i) => ({
      sequenceOrder: i + 1,
      code: `M${String(i + 1).padStart(2, '0')}`,
      title: str(m.title),
      credits: num(m.credits),
      contactHours: num(m.contactHours),
      independentHours: num(m.independentHours),
      totalHours: num(m.totalHours),
      topics: list(m.topics),
      outcomes: list(m.outcomes),
      group: '',
      isElective: false,
    }));
  const programme = {
    title: str(r.title),
    description: str(r.description),
    purpose: str(r.purpose),
    levelText: str(r.level),
    credentialText: str(r.credentialType),
    credits: num(r.credits),
    totalHours: num(r.totalHours),
    targetLearners: str(r.targetLearners),
    jobRoles: (Array.isArray(r.jobRoles) ? r.jobRoles : [])
      .map(
        (j): Record<string, unknown> =>
          j && typeof j === 'object' ? (j as Record<string, unknown>) : {}
      )
      .filter((j) => str(j.title))
      .map((j) => ({ title: str(j.title), description: str(j.description), tasks: list(j.tasks) })),
  };
  return { programme, modules, flags: flagsFor(programme, modules), method: 'model' };
}

const plain = (t: string): string =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Programme text the model returned that is not in the document word for word. Checked in
 * code: asked to copy, the model still wrote a purpose of its own from the document's aims.
 */
export function notCopied(course: ExtractedCourse, text: string): string[] {
  const doc = plain(text);
  const fields: Array<[string, string]> = [
    ['description', course.programme.description],
    ['purpose', course.programme.purpose],
    ['target learners', course.programme.targetLearners],
  ];
  return fields
    .filter(([, value]) => value && !doc.includes(plain(value).slice(0, 80)))
    .map(
      ([name]) =>
        `The ${name} below is the model's summary of the document, not the document's own words. Check it against the document.`
    );
}

/** The text cut into parts of at most `limit` characters, at line ends where there is one. */
export function splitForModel(text: string, limit = MODEL_PART_CHARS): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    const cut = rest.lastIndexOf('\n', limit);
    const at = cut > limit / 2 ? cut : limit;
    parts.push(rest.slice(0, at));
    rest = rest.slice(at);
  }
  if (rest.trim()) parts.push(rest);
  return parts;
}

// ponytail: titles are matched after dropping "Module 3:" style prefixes and punctuation; two
// differently worded titles for one module stay two modules, which the author sees and merges.
export const titleKey = (title: string): string =>
  title
    .toLowerCase()
    .replace(/^\s*(module|unit|course|week|m|u)\s*\d+\s*[:.\-–]?\s*/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const union = (a: string[], b: string[]): string[] => {
  const seen = new Set(a.map((x) => x.toLowerCase()));
  return [...a, ...b.filter((x) => !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()))];
};

/**
 * Several readings of one document as one course. For each field the first reading that
 * states it wins, so the caller lists the most trusted reading first; lists are joined
 * without repeats, and a module seen in two parts is one module.
 */
export function mergeCourses(readings: ExtractedCourse[]): ExtractedCourse {
  const first = <T>(pick: (c: ExtractedCourse) => T | null | ''): T | null => {
    for (const c of readings) {
      const v = pick(c);
      if (v) return v as T;
    }
    return null;
  };
  const roles = new Map<string, { title: string; description: string; tasks: string[] }>();
  const modules = new Map<string, ExtractedModule>();
  for (const c of readings) {
    for (const r of c.programme.jobRoles) {
      const key = r.title.toLowerCase().trim();
      const had = roles.get(key);
      roles.set(key, {
        title: had?.title || r.title,
        description: had?.description || r.description,
        tasks: union(had?.tasks || [], r.tasks || []),
      });
    }
    for (const m of c.modules) {
      const key = titleKey(m.title) || m.title;
      const had = modules.get(key);
      modules.set(
        key,
        had
          ? {
              ...had,
              credits: had.credits ?? m.credits,
              contactHours: had.contactHours ?? m.contactHours,
              independentHours: had.independentHours ?? m.independentHours,
              totalHours: had.totalHours ?? m.totalHours,
              // The first reading that lists them wins. Joining them made a later part's lesson
              // objectives into module outcomes: a module with two outcomes came back with five.
              // A list the cut between two parts divided is joined before this (joinAcrossCut),
              // and what is left out is named to the author (leftOutFlags).
              topics: had.topics.length ? had.topics : m.topics,
              outcomes: had.outcomes.length ? had.outcomes : m.outcomes,
              group: had.group || m.group,
            }
          : { ...m }
      );
    }
  }
  const programme = {
    title: first((c) => c.programme.title) || '',
    description: first((c) => c.programme.description) || '',
    purpose: first((c) => c.programme.purpose) || '',
    levelText: first((c) => c.programme.levelText) || '',
    credentialText: first((c) => c.programme.credentialText) || '',
    credits: first((c) => c.programme.credits),
    totalHours: first((c) => c.programme.totalHours),
    targetLearners: first((c) => c.programme.targetLearners) || '',
    jobRoles: [...roles.values()],
  };
  const ordered = [...modules.values()].map((m, i) => ({ ...m, sequenceOrder: i + 1 }));
  return {
    programme,
    modules: ordered,
    flags: flagsFor(programme, ordered),
    method: readings.some((c) => c.method === 'model') ? 'model' : 'deterministic',
  };
}

/**
 * A module's list that the cut between two parts divided, made whole: a later part's items are
 * joined to it only when no other module is named between the list's last item and the new one,
 * so objectives met further on in the document stay out. Changes `earlier` in place.
 */
export function joinAcrossCut(
  earlier: ExtractedModule[],
  later: ExtractedModule[],
  before: string,
  after: string
): void {
  const head = ` ${plain(before)} `;
  const tail = ` ${plain(after)} `;
  for (const m of later) {
    const had = earlier.find((e) => titleKey(e.title) === titleKey(m.title));
    if (!had) continue;
    const others = [...earlier, ...later]
      .map((o) => titleKey(o.title))
      .filter((t) => t && t !== titleKey(m.title));
    for (const key of ['topics', 'outcomes'] as const) {
      const last = plain(had[key][had[key].length - 1] || '');
      const from = last ? head.lastIndexOf(` ${last} `) : -1;
      if (from < 0) continue;
      const runsOn = m[key].filter((item) => {
        const to = tail.indexOf(` ${plain(item)} `);
        const between = `${head.slice(from)} ${tail.slice(0, Math.max(to, 0))} `;
        return to >= 0 && !others.some((t) => between.includes(` ${t} `));
      });
      had[key] = union(had[key], runsOn);
    }
  }
}

/** What a reading lists for a module that the course does not carry, as a line for the author. */
export function leftOutFlags(kept: ExtractedModule[], read: ExtractedModule[]): string[] {
  const lines = kept.flatMap((m) => {
    const same = read.filter((r) => titleKey(r.title) === titleKey(m.title));
    const has = plain([...m.topics, ...m.outcomes].join(' | '));
    const out = union(
      [],
      same.flatMap((r) => [...r.topics, ...r.outcomes])
    ).filter((item) => !has.includes(plain(item)));
    if (!out.length) return [];
    const more = out.length > 6 ? `; and ${out.length - 6} more` : '';
    return [`${m.title}: ${out.slice(0, 6).join('; ')}${more}`];
  });
  return lines.length
    ? [
        `The document also lists these further on. They look like lesson or assessment detail, so they were not added to the modules. Add any that belong in Step 4: ${lines.join(' / ')}.`,
      ]
    : [];
}

async function readPart(
  body: string,
  label: string,
  workflowId?: string,
  known: string[] = []
): Promise<ExtractedCourse> {
  const knownBlock = known.length
    ? `MODULES ALREADY FOUND in this document:\n${known.map((t) => `- ${t}`).join('\n')}\nWhere this part states topics, outcomes, credits or hours of one of them, return that module under exactly the title above. Objectives of a single lesson, activity or assessment are not module outcomes: leave them out. Add another module only where this part names one as a module of the programme.\n\n`
    : '';
  const reply = await withUsageContext({ workflowId, step: 'import-course' }, () =>
    openaiService.generateContent(`${knownBlock}DOCUMENT${label}:\n\n${body}`, SYSTEM, {
      responseFormat: 'json_object',
      maxTokens: 12000,
    })
  );
  try {
    return normaliseModelCourse(JSON.parse(reply));
  } catch (error) {
    loggingService.warn('Course document model reply was not JSON', { error });
    throw new Error(
      'The model did not return a readable structure. Try a document with headings or a table.'
    );
  }
}

/** `found` is the modules the document's headings already gave, by title. */
export async function extractWithModel(
  text: string,
  workflowId?: string,
  found: string[] = []
): Promise<ExtractedCourse> {
  const all = splitForModel(text);
  const parts = all.slice(0, MODEL_MAX_PARTS);
  const label = (i: number) => (parts.length > 1 ? ` (part ${i + 1} of ${parts.length})` : '');
  // The first part is read alone, so the later parts can be told which modules exist. Read
  // without that, a part holding only quizzes and case studies returned each as a module:
  // one eight-module programme came back with 31.
  const opening = await readPart(parts[0], label(0), workflowId, found);
  const known = union(
    found,
    opening.modules.map((m) => m.title)
  );
  const later = await Promise.all(
    parts.slice(1).map((body, i) => readPart(body, label(i + 1), workflowId, known))
  );
  // A title first met in a later part with nothing stated under it is a heading, not a module.
  const knownKeys = new Set(known.map(titleKey));
  const bare: string[] = [];
  later.forEach((reading, i) => {
    reading.modules = reading.modules.filter((m) => {
      const isModule =
        knownKeys.has(titleKey(m.title)) ||
        m.topics.length > 0 ||
        m.outcomes.length > 0 ||
        m.credits !== null ||
        m.totalHours !== null ||
        m.contactHours !== null;
      if (!isModule) bare.push(m.title);
      return isModule;
    });
    joinAcrossCut([opening, ...later][i].modules, reading.modules, parts[i], parts[i + 1]);
  });
  const course = mergeCourses([opening, ...later]);
  // Each part numbered its own modules from M01; number them once across the document.
  course.modules = course.modules.map((m, i) => ({
    ...m,
    code: `M${String(i + 1).padStart(2, '0')}`,
  }));
  course.method = 'model';
  const read = parts.reduce((n, p) => n + p.length, 0);
  course.flags.unshift(
    all.length > parts.length
      ? `The document has ${text.length.toLocaleString('en-GB')} characters; the first ${read.toLocaleString('en-GB')} were read.`
      : `The whole document was read: ${text.length.toLocaleString('en-GB')} characters${
          parts.length > 1 ? `, in ${parts.length} parts` : ''
        }.`
  );
  course.flags.push(...notCopied(course, text));
  course.flags.push(
    ...leftOutFlags(
      course.modules,
      later.flatMap((r) => r.modules)
    )
  );
  if (bare.length) {
    course.flags.push(
      `Also named like a module, with nothing stated under it, so not added: ${union([], bare).join('; ')}.`
    );
  }
  course.flags.unshift('This was read by the model from unstructured text. Check every field.');
  return course;
}

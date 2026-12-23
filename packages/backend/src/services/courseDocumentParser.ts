/**
 * Reads a course document's blocks into a programme and its modules, without a model.
 *
 * Athira Hari at India Learns asked on 19 November 2026 to carry courses already drafted in
 * ChatGPT into the curriculum developer. Those drafts are usually well structured: a title,
 * labelled fields, and modules as a table, as "Module 1: ..." headings or as a numbered list.
 * Each of those shapes is read here by rule. Whatever is not in the document stays empty and
 * is listed in `flags`; nothing is guessed. The model is only asked (courseDocumentModel)
 * when no modules could be found at all.
 */
import type { CourseBlock } from './courseDocumentBlocks';

export interface ExtractedModule {
  sequenceOrder: number;
  code: string;
  title: string;
  credits: number | null;
  contactHours: number | null;
  independentHours: number | null;
  totalHours: number | null;
  topics: string[];
  outcomes: string[];
  group: string;
  isElective: boolean;
}

export interface ExtractedProgramme {
  title: string;
  description: string;
  purpose: string;
  /** The level or credential wording as the document gave it. */
  levelText: string;
  credentialText: string;
  credits: number | null;
  totalHours: number | null;
  targetLearners: string;
  jobRoles: Array<{ title: string; description: string; tasks?: string[] }>;
}

export interface ExtractedCourse {
  programme: ExtractedProgramme;
  modules: ExtractedModule[];
  flags: string[];
  method: 'deterministic' | 'model';
}

type SectionKey = 'description' | 'purpose' | 'learners' | 'roles' | 'modules';

const LABELS: Array<[RegExp, keyof ExtractedProgramme | 'modules']> = [
  [
    /^((programme|program|course|qualification)\s+)?(title|name)$|^(programme|program|course)$/i,
    'title',
  ],
  [
    /^((course|programme|program)\s+)?(description|overview|summary|about( the (course|programme|program))?)$/i,
    'description',
  ],
  [/^(purpose|aims?|rationale|goals?|course (aim|purpose)|programme (aim|purpose))$/i, 'purpose'],
  [/^(level|academic level|qualification level|rqf level|eqf level)$/i, 'levelText'],
  [
    /^(credential|credential type|qualification type|award|course type|programme type|type)$/i,
    'credentialText',
  ],
  [/^(total )?(credits?|ects( credits)?)$/i, 'credits'],
  [
    /^(total |programme |course )?(hours|learning hours|total learning hours|notional hours|duration)$/i,
    'totalHours',
  ],
  [
    /^(target (learners?|audience)|audience|who (is it|this is) for|intended learners?|learners?)$/i,
    'targetLearners',
  ],
  [
    /^(job roles?|careers?|career outcomes?|career paths?|target roles?|roles|job opportunities)$/i,
    'jobRoles',
  ],
];

const MODULE_SECTION =
  /^(\d+[.)]\s*)?((course|programme|program)\s+)?(structure|modules?|curriculum|syllabus|course outline|module (list|breakdown|overview)|course content)$/i;
const MODULE_HEADING = /^(module|unit|week|session|part)\s*(\d+|[ivx]+)\b\s*[:.\-–—]?\s*(.*)$/i;
/** "M01: Title" and "Module: M01: Title", as this app's own Word export heads its modules. */
const CODED_HEADING = /^(?:(?:module|unit)\s*[:\-–—]?\s*)?[MU]\s?\d{1,2}\s*[:.\-–—]\s*(?=\S)/i;
const TOTAL_ROW = /^\s*(grand|sub)?[\s-]*totals?\b/i;
/** "6 modules", "12 units": a count standing in a total row's title cell. */
const COUNT_TITLE = /^\s*\d+\s+(modules?|units?|courses?|subjects?|weeks?|sessions?)\s*$/i;

const labelOf = (text: string): { label: string; value: string } | null => {
  const m = /^([A-Za-z][A-Za-z /&-]{1,40}?)\s*[:：]\s*(.*)$/.exec(text);
  return m ? { label: m[1].trim(), value: m[2].trim() } : null;
};

const fieldFor = (label: string): keyof ExtractedProgramme | null => {
  const hit = LABELS.find(([re]) => re.test(label.replace(/^\d+[.)]\s*/, '')));
  return hit && hit[1] !== 'modules' ? hit[1] : null;
};

/**
 * A paragraph holding several labelled fields, as Word makes of consecutive lines pasted from
 * ChatGPT: "Level: Level 5 Diploma Credits: 60 Duration: 600 hours". Cut wherever a known label
 * (up to four words) ends in a colon, so each field is read on its own; otherwise the whole line
 * was taken as the level and the credits and hours were lost.
 */
export function splitLabelled(text: string): string[] {
  const cuts: number[] = [];
  const colon = /[:\uff1a]/g;
  let m: RegExpExecArray | null;
  while ((m = colon.exec(text))) {
    const before = text.slice(0, m.index);
    const starts: number[] = [];
    const word = /\S+/g;
    let w: RegExpExecArray | null;
    while ((w = word.exec(before))) starts.push(w.index);
    for (let k = Math.min(4, starts.length); k >= 1; k -= 1) {
      const start = starts[starts.length - k];
      if (fieldFor(before.slice(start).trim())) {
        if (start > 0) cuts.push(start);
        break;
      }
    }
  }
  if (!cuts.length) return [text];
  const points = [0, ...cuts, text.length];
  return points
    .slice(0, -1)
    .map((p, i) => text.slice(p, points[i + 1]).trim())
    .filter(Boolean);
}

const sectionFor = (heading: string): SectionKey | null => {
  const text = heading
    .replace(/[:：]\s*$/, '')
    .replace(/^\d+[.)]\s*/, '')
    .trim();
  if (MODULE_SECTION.test(text)) return 'modules';
  const field = fieldFor(text);
  if (field === 'description') return 'description';
  if (field === 'purpose') return 'purpose';
  if (field === 'targetLearners') return 'learners';
  if (field === 'jobRoles') return 'roles';
  return null;
};

const toNumber = (text: string): number | null => {
  const m = /(\d+(?:[.,]\d+)?)/.exec(text);
  if (!m) return null;
  const n = Number.parseFloat(m[1].replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Hours only when the text says hours; "6 weeks" is not a total of hours. */
const toHours = (text: string): number | null => {
  const m = /(\d+(?:[.,]\d+)?)\s*(?:contact\s+|learning\s+|notional\s+)?(?:hours?|hrs?|h)\b/i.exec(
    text
  );
  if (m) return Number.parseFloat(m[1].replace(',', '.'));
  return /^\s*\d+(?:[.,]\d+)?\s*$/.test(text) ? toNumber(text) : null;
};

const splitList = (text: string): string[] =>
  text
    .split(/\s*[;•\n]\s*|\s*,\s+(?=[A-Z])/)
    .map((s) => s.trim())
    .filter(Boolean);

/** "Module 3: Pricing (15 credits, 40 hours)" to its title and any figures in it. */
export function parseTitleLine(text: string): {
  title: string;
  credits: number | null;
  hours: number | null;
} {
  const credits = /(\d+(?:\.\d+)?)\s*(?:ects\s*)?credits?\b/i.exec(text);
  const hours = /(\d+(?:\.\d+)?)\s*(?:contact\s+|learning\s+)?(?:hours?|hrs?)\b/i.exec(text);
  let title = text
    .replace(CODED_HEADING, '')
    .replace(/^(module|unit)\s*:\s*(?=\S)/i, '')
    .replace(/\(?\s*\d+(?:\.\d+)?\s*(?:ects\s*)?credits?\s*\)?/gi, '')
    .replace(/\(?\s*\d+(?:\.\d+)?\s*(?:contact\s+|learning\s+)?(?:hours?|hrs?)\s*\)?/gi, '')
    .replace(/^(module|unit)\s*(\d+|[ivx]+)\s*[:.\-–—]?\s*/i, '')
    .replace(/^\d+[.)]\s*/, '')
    .replace(/\(\s*[,;\s]*\)/g, '')
    .replace(/\s*[-–—,:;|]+\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!title) title = text.trim();
  return {
    title,
    credits: credits ? Number.parseFloat(credits[1]) : null,
    hours: hours ? Number.parseFloat(hours[1]) : null,
  };
}

const blankModule = (title: string): ExtractedModule => ({
  sequenceOrder: 0,
  code: '',
  title,
  credits: null,
  contactHours: null,
  independentHours: null,
  totalHours: null,
  topics: [],
  outcomes: [],
  group: '',
  isElective: /\b(elective|optional)\b/i.test(title),
});

// --- Modules as a table -------------------------------------------------------------------

type ColumnKey =
  | 'title'
  | 'code'
  | 'credits'
  | 'contact'
  | 'independent'
  | 'total'
  | 'topics'
  | 'outcomes';

function columnKey(header: string): ColumnKey | null {
  // A sentence is a row of the table, not its header.
  if (header.length > 40) return null;
  const h = header.toLowerCase();
  if (/contact|face|taught|lecture/.test(h) && /hour|hrs|h$/.test(h)) return 'contact';
  if (/independent|self|private/.test(h)) return 'independent';
  if (/credit|ects/.test(h)) return 'credits';
  if (/outcome|objective|\blos?\b/.test(h)) return 'outcomes';
  if (/topic|content|syllabus|key (areas|concepts)/.test(h)) return 'topics';
  if (/total|learning hours|notional|^hours?$|duration/.test(h)) return 'total';
  if (
    /^(module|unit|subject|course|title|module title|module name|unit title|course title|name)$/.test(
      h
    )
  )
    return 'title';
  if (/code|^(no\.?|#|id|sr\.?\s*no\.?)$/.test(h)) return 'code';
  return null;
}

/** What each column of a header row holds. In "Module | Title | Credits" the first is the code. */
function columnsOf(cells: string[]): Map<number, ColumnKey> {
  const mapped = new Map<number, ColumnKey>();
  cells.forEach((cell, i) => {
    const key = columnKey(cell);
    if (!key) return;
    const had = [...mapped].find(([, k]) => k === key)?.[0];
    if (had === undefined) mapped.set(i, key);
    else if (key === 'title' && /title|name/i.test(cell) && !/title|name/i.test(cells[had])) {
      if ([...mapped.values()].includes('code')) mapped.delete(had);
      else mapped.set(had, 'code');
      mapped.set(i, 'title');
    }
  });
  return mapped;
}

/** Columns only a table of something else has: readings, quizzes, terms, lessons, assessments. */
const OTHER_TABLE =
  /author|publisher|isbn|\burl\b|\blinks?\b|citation|\byear\b|definition|meaning|question|answer|options|\blesson|\bsession|\bweek|\bday\b|activit|criteri|rubric|weight|\bmarks?\b|due|deadline/i;

/**
 * `strict` leaves out tables that list something other than modules: a reading list headed
 * "Title | Author | Year" was read as modules, one per book.
 */
function modulesFromTables(blocks: CourseBlock[], strict = false): ExtractedModule[] {
  const modules: ExtractedModule[] = [];
  let columns: Map<number, ColumnKey> | null = null;
  let group = '';
  let lastHeading = '';
  let inTable = false;

  for (const block of blocks) {
    if (block.kind !== 'row') {
      if (block.kind === 'heading') lastHeading = block.text;
      columns = null;
      inTable = false;
      continue;
    }
    const mapped = columnsOf(block.cells);
    const looksLikeHeader =
      block.isHeader ||
      (!columns &&
        [...mapped.values()].includes('title') &&
        // "Title | ..." further down a two-column table of an assignment's details is no header.
        (!strict || !inTable || mapped.size > 1));
    inTable = true;
    if (looksLikeHeader && [...mapped.values()].includes('title')) {
      const keys = [...mapped.values()];
      const shaped = keys.some((k) => ['credits', 'contact', 'independent', 'topics'].includes(k));
      if (strict && !shaped && block.cells.some((c) => OTHER_TABLE.test(c))) {
        columns = new Map();
        continue;
      }
      columns = mapped;
      group = /^(modules?|course structure|structure|curriculum)$/i.test(lastHeading)
        ? ''
        : lastHeading;
      continue;
    }
    if (!columns?.size) continue;

    const cell = (key: ColumnKey): string => {
      for (const [i, k] of columns!) if (k === key) return block.cells[i] ?? '';
      return '';
    };
    const titleRaw = cell('title');
    if (!titleRaw || /^\d+$/.test(titleRaw) || titleRaw.length < 3) continue;
    // A total row: "Total" in any cell (often the code column), or a count as the title.
    if (block.cells.some((c) => TOTAL_ROW.test(c)) || COUNT_TITLE.test(titleRaw)) continue;

    const parsed = parseTitleLine(titleRaw);
    const m = blankModule(parsed.title);
    const codeCell = cell('code');
    if (/^[A-Za-z]{2,}[-\s]?\d+/.test(codeCell)) m.code = codeCell.replace(/\s+/g, '');
    m.credits = toNumber(cell('credits')) ?? parsed.credits;
    m.contactHours = toHours(cell('contact'));
    m.independentHours = toHours(cell('independent'));
    m.totalHours = toHours(cell('total')) ?? parsed.hours;
    m.topics = splitList(cell('topics'));
    m.outcomes = splitList(cell('outcomes'));
    m.group = group;
    modules.push(m);
  }
  return modules;
}

// --- Modules as "Module 1: ..." headings -------------------------------------------------

/** Where a module's next list items go; null inside a list that is neither. */
type Bucket = { current: 'topics' | 'outcomes' | null };

function applyModuleLine(m: ExtractedModule, text: string, bucket: Bucket): boolean {
  const lab = labelOf(text);
  if (!lab) return false;
  const key = lab.label.toLowerCase();
  if (/^(credits?|ects)$/.test(key)) m.credits = toNumber(lab.value);
  else if (/^(contact hours?|contact)$/.test(key)) m.contactHours = toHours(lab.value);
  else if (/^(independent|self[- ]study|independent hours?)/.test(key))
    m.independentHours = toHours(lab.value);
  else if (/^(total |learning )?hours?$|^duration$/.test(key)) {
    // "Hours: 100 (Contact: 40, Independent: 60)"
    const part = (name: RegExp) => toNumber(name.exec(lab.value)?.[1] || '');
    m.totalHours = toHours(lab.value) ?? (/hour/.test(key) ? toNumber(lab.value) : null);
    m.contactHours = m.contactHours ?? part(/contact\s*[:=]?\s*([\d.]+)/i);
    m.independentHours = m.independentHours ?? part(/independent\s*[:=]?\s*([\d.]+)/i);
  } else if (/^(module )?code$/.test(key)) m.code = lab.value.replace(/\s+/g, '');
  else if (/outcomes?|objectives?/.test(key)) {
    bucket.current = 'outcomes';
    m.outcomes.push(...splitList(lab.value));
  } else if (/topics?|content|key (areas|concepts)/.test(key)) {
    bucket.current = 'topics';
    m.topics.push(...splitList(lab.value));
  } else if (!lab.value && OTHER_SECTION.test(key)) bucket.current = null;
  else return false;
  return true;
}

/** Sub-headings of a module whose items are neither its topics nor its outcomes. */
const OTHER_SECTION =
  /lesson|session|week|quiz|test|assess|assign|exam|question|case stud|activit|reading|resource|reference|glossary|key terms|project|rubric|marking|answer|schedule|delivery|teaching/i;

/** "Module: Pricing", unless it only repeats a code ("Module: mod1"). */
const NAMED_HEADING = /^(?:module|unit)\s*:\s*(?!mod[-\s]?\d+$)\S/i;

/** A heading that "Module learning outcomes" stands under names a module, whatever it says. */
function headsModule(blocks: CourseBlock[], at: number): boolean {
  for (let i = at + 1; i < Math.min(blocks.length, at + 9); i += 1) {
    const b = blocks[i];
    if (b.kind === 'heading') return false;
    if (b.kind === 'para' && /^module (learning )?outcomes\s*:?/i.test(b.text)) return true;
  }
  return false;
}

/** "M01: Pricing — Readings" heads that module's readings, not a module of its own. */
const PART_OF_MODULE =
  /\s+[—–-]\s+(?:sources?|readings?|reading list|lessons?|lesson plans?|assessments?|assignments?|quizzes|quiz|slides?|case stud(?:y|ies)|glossary|activities|topics?|outcomes?)\s*$/i;

function modulesFromHeadings(blocks: CourseBlock[]): ExtractedModule[] {
  const modules: ExtractedModule[] = [];
  let current: ExtractedModule | null = null;
  let moduleLevel = 0;
  // The heading level of a lesson plan, quiz or reading list inside the module; 0 outside one.
  // Their items were filed as the module's outcomes, quiz questions included.
  let otherLevel = 0;
  // The outcomes or topics column of a table inside the module.
  let column: { at: number; list: 'topics' | 'outcomes' } | null = null;
  const bucket: Bucket = { current: 'topics' };

  for (const [i, block] of blocks.entries()) {
    if (block.kind === 'heading') {
      const hit =
        MODULE_HEADING.test(block.text) ||
        CODED_HEADING.test(block.text) ||
        NAMED_HEADING.test(block.text) ||
        headsModule(blocks, i);
      if (hit && (!current || block.level <= moduleLevel)) {
        const parsed = parseTitleLine(block.text.replace(PART_OF_MODULE, ''));
        current = blankModule(parsed.title);
        current.credits = parsed.credits;
        current.totalHours = parsed.hours;
        moduleLevel = block.level;
        otherLevel = PART_OF_MODULE.test(block.text) ? block.level : 0;
        bucket.current = 'topics';
        modules.push(current);
        continue;
      }
      if (current && block.level <= moduleLevel) current = null;
      else if (current && !(otherLevel && block.level > otherLevel)) {
        const list = /outcomes?|objectives?/i.test(block.text)
          ? 'outcomes'
          : /topics?|content|key (areas|concepts)/i.test(block.text)
            ? 'topics'
            : null;
        // A second "Learning outcomes" after a lesson plan is a lesson's, not the module's.
        if (list && !(otherLevel && current[list].length)) {
          bucket.current = list;
          otherLevel = 0;
        } else if (OTHER_SECTION.test(block.text)) otherLevel = block.level;
      }
      continue;
    }
    if (!current || otherLevel) continue;
    if (block.kind === 'row') {
      const header: [number, ColumnKey] | undefined = [...columnsOf(block.cells)].find(
        ([, k]) => k === 'outcomes' || k === 'topics'
      );
      const cell: string = (column && block.cells[column.at]) || '';
      if (header && block.cells[header[0]].length < 40)
        column = { at: header[0], list: header[1] as 'topics' | 'outcomes' };
      else if (column && cell) current[column.list].push(cell);
      continue;
    }
    column = null;
    if (block.kind === 'para' || block.kind === 'item') {
      if (applyModuleLine(current, block.text, bucket)) continue;
      if (block.kind === 'para') {
        if (
          /^(topics?|learning outcomes?|outcomes?|objectives?|key topics)\s*:?$/i.test(block.text)
        ) {
          bucket.current = /topic/i.test(block.text) ? 'topics' : 'outcomes';
        }
        continue;
      }
      if (bucket.current) current[bucket.current].push(block.text);
    }
  }
  return modules;
}

// --- Modules as a list --------------------------------------------------------------------

function modulesFromList(blocks: CourseBlock[]): ExtractedModule[] {
  const modules: ExtractedModule[] = [];
  let inSection = false;
  let sectionLevel = 0;
  let current: ExtractedModule | null = null;
  const bucket: Bucket = { current: 'topics' };

  for (const block of blocks) {
    if (block.kind === 'heading') {
      if (sectionFor(block.text) === 'modules') {
        inSection = true;
        sectionLevel = block.level;
      } else if (inSection && block.level <= sectionLevel) inSection = false;
      continue;
    }
    if (!inSection || block.kind !== 'item') continue;
    if (block.depth === 0) {
      const parsed = parseTitleLine(block.text);
      current = blankModule(parsed.title);
      current.credits = parsed.credits;
      current.totalHours = parsed.hours;
      bucket.current = 'topics';
      modules.push(current);
    } else if (current) {
      if (applyModuleLine(current, block.text, bucket)) continue;
      if (bucket.current) current[bucket.current].push(block.text);
    }
  }
  return modules;
}

// --- Programme fields -----------------------------------------------------------------------

const emptyProgramme = (): ExtractedProgramme => ({
  title: '',
  description: '',
  purpose: '',
  levelText: '',
  credentialText: '',
  credits: null,
  totalHours: null,
  targetLearners: '',
  jobRoles: [],
});

const roleFrom = (text: string): { title: string; description: string } => {
  const split = /^(.{3,70}?)\s+[–—-]\s+(.+)$|^(.{3,70}?):\s+(.+)$/.exec(text);
  if (split)
    return { title: (split[1] || split[3]).trim(), description: (split[2] || split[4]).trim() };
  return { title: text.trim(), description: '' };
};

function programmeFrom(blocks: CourseBlock[]): ExtractedProgramme {
  const p = emptyProgramme();
  let section: SectionKey | null = null;
  let sectionLevel = 0;
  const buckets: Record<'description' | 'purpose' | 'learners', string[]> = {
    description: [],
    purpose: [],
    learners: [],
  };

  for (const block of blocks) {
    if (block.kind === 'row') break;
    if (block.kind === 'heading') {
      if (
        MODULE_HEADING.test(block.text) ||
        CODED_HEADING.test(block.text) ||
        NAMED_HEADING.test(block.text)
      )
        break;
      const key = sectionFor(block.text);
      if (key === 'modules') break;
      if (key) {
        section = key;
        sectionLevel = block.level;
      } else if (
        !p.title &&
        // The document's opening line, or its first top heading that is not a numbered section.
        (block === blocks[0] ||
          (block.level === 1 && !/^\d+[.)]\s|^(table of )?contents$|^unresolved/i.test(block.text)))
      ) {
        p.title = block.text
          .replace(/^(course|programme|program)\s*(outline|plan|title|design)?\s*[:\-–—]\s*/i, '')
          .trim();
        section = null;
      } else if (section && block.level <= sectionLevel) section = null;
      continue;
    }

    const pieces = splitLabelled(block.text);
    if (pieces.length > 1) {
      for (const piece of pieces) {
        const one = labelOf(piece);
        const f = one ? fieldFor(one.label) : null;
        if (!one || !f || !one.value) continue;
        if (f === 'title') p.title = p.title || one.value;
        else if (f === 'credits') p.credits = toNumber(one.value);
        else if (f === 'totalHours') p.totalHours = toHours(one.value);
        else if (f === 'levelText' || f === 'credentialText') p[f] = one.value;
      }
      continue;
    }
    const lab = labelOf(block.text);
    const field = lab ? fieldFor(lab.label) : null;
    if (lab && field && lab.value) {
      if (field === 'title') p.title = p.title || lab.value;
      else if (field === 'credits') p.credits = toNumber(lab.value);
      else if (field === 'totalHours') p.totalHours = toHours(lab.value);
      else if (field === 'jobRoles') {
        p.jobRoles.push(...splitList(lab.value).map((t) => roleFrom(t)));
      } else if (field === 'levelText' || field === 'credentialText') p[field] = lab.value;
      else if (field === 'description' || field === 'purpose') buckets[field].push(lab.value);
      else if (field === 'targetLearners') buckets.learners.push(lab.value);
      continue;
    }
    if (!section || section === 'modules') continue;
    if (section === 'roles') {
      if (block.kind === 'item') p.jobRoles.push(roleFrom(block.text));
      else p.jobRoles.push(...splitList(block.text).map((t) => roleFrom(t)));
    } else buckets[section].push(block.text);
  }

  p.description = buckets.description.join('\n\n');
  p.purpose = buckets.purpose.join('\n\n');
  p.targetLearners = buckets.learners.join('; ');
  return p;
}

/** A level as a UK-scale number, only when the document states one. */
export const statedLevel = (text: string): number | null => {
  const m = /\blevel\s*(\d)\b|\brqf\s*(\d)\b|^\s*(\d)\s*$/i.exec(text);
  const n = m ? Number(m[1] || m[2] || m[3]) : NaN;
  return n >= 3 && n <= 8 ? n : null;
};

const wordsOf = (title: string): string[] =>
  title
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3 && !/^(module|unit|introduction)$/.test(w));

/** The same module named twice: one title holds every main word of the other. */
export const sameModule = (a: string, b: string): boolean => {
  const [x, y] = [wordsOf(a), wordsOf(b)].sort((p, q) => p.length - q.length);
  return (
    a.trim().toLowerCase() === b.trim().toLowerCase() ||
    (!!x.length && x.every((w) => y.includes(w)))
  );
};

/**
 * The modules of the table and of the "Module 3: ..." headings together. A document often lists
 * its modules in a table and describes each under a heading; only the table used to be read, so
 * a module in one and not the other was missed (Sumith, 23 December 2026).
 */
function modulesOf(blocks: CourseBlock[]): ExtractedModule[] {
  let table = modulesFromTables(blocks, true);
  const key = (title: string) =>
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const headed: ExtractedModule[] = [];
  for (const m of modulesFromHeadings(
    table.length
      ? blocks.filter((b) => b.kind !== 'heading' || !/^(week|session|part)\b/i.test(b.text))
      : blocks
  )) {
    // "M01: ..." heads the module's outline, then its cases, then its assignments: the first
    // place that lists topics or outcomes is the outline.
    const had = headed.find((x) => key(x.title) === key(m.title));
    if (had) {
      fillModule(had, {
        ...m,
        topics: had.topics.length ? [] : m.topics,
        outcomes: had.outcomes.length ? [] : m.outcomes,
      });
    } else headed.push(m);
  }
  if (!table.length && !headed.length) table = modulesFromTables(blocks);
  if (!table.length) return headed.length ? headed : modulesFromList(blocks);

  const all: ExtractedModule[] = [];
  for (const m of table) {
    // A second table (assessment, timetable) names the same modules again.
    const had = all.find((x) => key(x.title) === key(m.title));
    if (had) fillModule(had, m);
    else all.push(m);
  }
  // Titles worded a little differently are one module only when the two lists run in step:
  // "Marketing" and "Marketing Analytics" are otherwise two modules, and merging would lose one.
  const inStep = headed.length === all.length ? [...all] : [];
  let previous: ExtractedModule | undefined;
  headed.forEach((h, i) => {
    let same = all.find((m) => key(m.title) === key(h.title));
    if (!same && inStep[i] && sameModule(inStep[i].title, h.title)) same = inStep[i];
    if (same) fillModule(same, h);
    else all.splice(previous ? all.indexOf(previous) + 1 : all.length, 0, (same = h));
    previous = same;
  });
  return all;
}

/** What one place in the document says of a module, added where the other left it blank. */
function fillModule(m: ExtractedModule, more: ExtractedModule): void {
  m.code = m.code || more.code;
  m.credits = m.credits ?? more.credits;
  m.contactHours = m.contactHours ?? more.contactHours;
  m.independentHours = m.independentHours ?? more.independentHours;
  m.totalHours = m.totalHours ?? more.totalHours;
  if (more.topics.length > m.topics.length) m.topics = more.topics;
  if (more.outcomes.length > m.outcomes.length) m.outcomes = more.outcomes;
}

/** "Module 7" is named somewhere in the document, and fewer modules than that were found. */
export function missingModuleFlags(blocks: CourseBlock[], modules: ExtractedModule[]): string[] {
  const named = new Set<number>();
  for (const b of blocks) {
    const text = b.kind === 'row' ? b.cells.join(' | ') : b.text;
    for (const m of text.matchAll(/\b(?:module|unit)\s+(\d{1,2})\b/gi)) named.add(Number(m[1]));
  }
  const over = [...named].filter((n) => n > modules.length).sort((a, b) => a - b);
  return over.length
    ? [
        `The document names module ${over.join(', ')}, but ${modules.length} module${modules.length === 1 ? ' was' : 's were'} found. Check that none is missing.`,
      ]
    : [];
}

export function parseCourseBlocks(blocks: CourseBlock[]): ExtractedCourse {
  const programme = programmeFrom(blocks);

  let modules = modulesOf(blocks);
  modules = modules.map((m, i) => ({
    ...m,
    sequenceOrder: i + 1,
    code: m.code || `M${String(i + 1).padStart(2, '0')}`,
  }));

  return { programme, modules, flags: flagsFor(programme, modules), method: 'deterministic' };
}

/** What the document did not say, as sentences for the author. */
export function flagsFor(programme: ExtractedProgramme, modules: ExtractedModule[]): string[] {
  const flags: string[] = [];
  const missing = (value: unknown, text: string) => {
    if (!value || (Array.isArray(value) && !value.length)) flags.push(text);
  };
  missing(programme.title, 'The document does not give a programme title.');
  missing(programme.description, 'No programme description was found; write one in Step 1.');
  missing(programme.purpose, 'No programme purpose or aims were found.');
  missing(
    programme.levelText || programme.credentialText,
    'No level or credential type was stated.'
  );
  missing(
    programme.credits || programme.totalHours,
    'No credits or total hours were stated for the programme.'
  );
  missing(programme.targetLearners, 'No target learners were described.');
  if (programme.jobRoles.length < 2) {
    flags.push(
      'Step 1 needs at least two job roles; the document gave ' + programme.jobRoles.length + '.'
    );
  }
  if (programme.jobRoles.some((r) => !r.description)) {
    flags.push('Job roles have no descriptions in the document; Step 1 needs them.');
  }
  if (!modules.length) {
    flags.push('No modules were found in the document.');
    return flags;
  }
  const noCredits = modules.filter((m) => m.credits === null).length;
  if (noCredits) flags.push(`${noCredits} of ${modules.length} modules have no credit value.`);
  const noHours = modules.filter((m) => m.totalHours === null && m.contactHours === null).length;
  if (noHours) flags.push(`${noHours} of ${modules.length} modules have no hours.`);
  const noOutcomes = modules.filter((m) => !m.outcomes.length).length;
  if (noOutcomes) flags.push(`${noOutcomes} of ${modules.length} modules list no outcomes.`);
  const sum = modules.reduce((s, m) => s + (m.credits || 0), 0);
  if (programme.credits && sum && !modules.some((m) => m.isElective) && sum !== programme.credits) {
    flags.push(`Module credits add to ${sum}, but the programme states ${programme.credits}.`);
  }
  return flags;
}

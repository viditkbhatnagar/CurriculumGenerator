/**
 * Everything in an uploaded course document besides its programme fields and module list:
 * outcomes, competencies, readings, assessments, the final exam, case studies, glossary and
 * lessons, and whatever is left over.
 *
 * Athira Hari, passed on by Sumith on 23 December 2026: the import "must take everything in the
 * document". The model only sorts: it is given numbered lines and answers with line numbers, so
 * the text kept is the document's own, word for word. Anything it copies instead is dropped
 * unless the document contains it. Lines nothing accounts for are kept as notes, so no part of
 * the document disappears without being named (services/courseContentPlacement puts the rest
 * into the steps).
 */
import { openaiService } from './openaiService';
import { loggingService } from './loggingService';
import { withUsageContext } from './usageContext';
import type { CourseBlock } from './courseDocumentBlocks';
import { titleKey } from './courseDocumentModel';

export interface DocQuestion {
  text: string;
  scenario: string;
  options: string[];
  /** Empty unless the document itself states the answer. */
  answer: string;
  explanation: string;
  marks: number | null;
}
export interface DocAssessment {
  /** A module code of the course, or '' when the document ties it to no module. */
  module: string;
  /** The programme's final exam. */
  final: boolean;
  title: string;
  type: string;
  graded: boolean;
  marks: number | null;
  weight: number | null;
  minutes: number | null;
  brief: string;
  criteria: string[];
  answerGuide: string;
  questions: DocQuestion[];
}
export interface DocReading {
  module: string;
  text: string;
  title: string;
  authors: string[];
  year: number | null;
  url: string;
  essential: boolean | null;
}
export interface DocCase {
  module: string;
  title: string;
  text: string;
  questions: string[];
}
export interface DocTerm {
  module: string;
  term: string;
  definition: string;
}
export interface DocLesson {
  module: string;
  title: string;
  minutes: number | null;
  objectives: string[];
  activities: { title: string; text: string; minutes: number | null }[];
  notes: string;
}
export interface DocCompetency {
  kind: 'knowledge' | 'skill' | 'competency';
  text: string;
}
export interface CourseContent {
  aims: string[];
  entryRequirements: string[];
  careers: string[];
  competencies: DocCompetency[];
  programmeOutcomes: string[];
  readings: DocReading[];
  assessments: DocAssessment[];
  cases: DocCase[];
  terms: DocTerm[];
  lessons: DocLesson[];
  /** Lines of the document that fit none of the above, under the heading they came from. */
  notes: { heading: string; text: string }[];
}

export const emptyContent = (): CourseContent => ({
  aims: [],
  entryRequirements: [],
  careers: [],
  competencies: [],
  programmeOutcomes: [],
  readings: [],
  assessments: [],
  cases: [],
  terms: [],
  lessons: [],
  notes: [],
});

const QUESTION = { text: '', scenario: '', options: [''], answer: '', explanation: '', marks: 0 };
/** One item of each kind: a number may be null, and `essential` true, false or null. */
const SHAPE: Record<keyof CourseContent, unknown[]> = {
  aims: [''],
  entryRequirements: [''],
  careers: [''],
  competencies: [{ kind: '', text: '' }],
  programmeOutcomes: [''],
  readings: [{ module: '', text: '', title: '', authors: [''], year: 0, url: '', essential: null }],
  assessments: [
    {
      module: '',
      final: false,
      title: '',
      type: '',
      graded: false,
      marks: 0,
      weight: 0,
      minutes: 0,
      brief: '',
      criteria: [''],
      answerGuide: '',
      questions: [QUESTION],
    },
  ],
  cases: [{ module: '', title: '', text: '', questions: [''] }],
  terms: [{ module: '', term: '', definition: '' }],
  lessons: [
    {
      module: '',
      title: '',
      minutes: 0,
      objectives: [''],
      activities: [{ title: '', text: '', minutes: 0 }],
      notes: '',
    },
  ],
  notes: [{ heading: '', text: '' }],
};

const shaped = (value: unknown, shape: unknown): unknown => {
  if (Array.isArray(shape))
    return Array.isArray(value)
      ? value.filter((v) => v !== null && v !== undefined).map((v) => shaped(v, shape[0]))
      : [];
  if (shape === null) return typeof value === 'boolean' ? value : null;
  if (typeof shape === 'boolean') return value === true;
  if (typeof shape === 'number') return Number(value) > 0 ? Number(value) : null;
  if (typeof shape === 'string') return typeof value === 'string' ? value : '';
  const from = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(shape as object).map(([key, inner]) => [key, shaped(from[key], inner)])
  );
};

/** What the browser sends back, reduced to the fields above with the types above. */
export function cleanContent(raw: unknown): CourseContent {
  const content = shaped(raw, SHAPE) as CourseContent;
  content.competencies = content.competencies.filter((c) =>
    ['knowledge', 'skill', 'competency'].includes(c.kind)
  );
  return content;
}
export const hasContent = (c: CourseContent): boolean =>
  Object.values(c).some((list) => list.length > 0);

// --- The document as numbered lines -----------------------------------------------------------

export interface DocLine {
  text: string;
  /** Heading level, for a heading. */
  heading?: number;
  /** A table row's cells. */
  cells?: string[];
  header?: boolean;
  /** Taken for a heading or a table header by its look: a bold "Open book", "Mode | Open book". */
  guessed?: boolean;
  depth?: number;
}

/** "What is X? A) one B) two Answer: B" as one line each, so each can be pointed at. */
const splitOptions = (text: string): string[] =>
  /(^|\s)\(?A[).]\s/.test(text) && /\s\(?B[).]\s/.test(text)
    ? text.split(/\s+(?=\(?[A-H][).]\s|(?:correct\s+)?answer\s*[:：])/i).filter(Boolean)
    : [text];

export function linesOf(blocks: CourseBlock[]): DocLine[] {
  return blocks.flatMap((b, i): DocLine[] => {
    if (b.kind === 'heading') return [{ text: b.text, heading: b.level, guessed: !!b.bold }];
    if (b.kind === 'row') {
      // Word tables rarely mark their header: the first row, short labels and no figures.
      const guessed =
        !b.isHeader &&
        blocks[i - 1]?.kind !== 'row' &&
        blocks[i + 1]?.kind === 'row' &&
        b.cells.length > 1 &&
        b.cells.every((c) => c.length <= 40 && !/\d/.test(c));
      const header = b.isHeader || guessed;
      return [{ text: b.cells.filter(Boolean).join(' | '), cells: b.cells, header, guessed }];
    }
    return splitOptions(b.text).map((text) =>
      b.kind === 'item' ? { text, depth: b.depth } : { text }
    );
  });
}

const printLine = (l: DocLine, n: number): string => {
  if (l.heading) return `[${n}] ${'#'.repeat(l.heading)} ${l.text}`;
  if (l.cells) return `[${n}] | ${l.cells.join(' | ')} |${l.header ? ' (table header)' : ''}`;
  return `[${n}] ${l.depth === undefined ? '' : `${'  '.repeat(l.depth)}- `}${l.text}`;
};

export const plain = (t: string): string =>
  String(t || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Characters of the document sent in one call. Smaller than the structure reading's parts: each
 * part's answer lists every item in it, and a long answer is where items go missing. */
export const CONTENT_PART_CHARS = 30000;
/** ponytail: 60 parts (1.8 million characters); beyond it the lines are kept as notes and said so. */
export const CONTENT_MAX_PARTS = 60;
const PARTS_AT_ONCE = 8;
/** Less than this left over by the first reading is a policy or a note, not a missed item. */
const SECOND_LOOK_CHARS = 600;
const SECOND_LOOK =
  'These lines were passed over in a first reading of the document; the lines between them are already sorted. Sort the lessons, assessments, questions, cases, readings and terms among them, and leave everything else out.\n';

export interface ContentPart {
  /** First and last line, inclusive. */
  from: number;
  to: number;
  /** The headings the part begins under, outermost first. */
  under: string[];
}

/** Parts of the document cut at a heading where there is one in the part's second half. */
export function splitLines(lines: DocLine[], limit = CONTENT_PART_CHARS): ContentPart[] {
  const parts: ContentPart[] = [];
  let from = 0;
  while (from < lines.length) {
    let size = 0;
    let to = from;
    while (to < lines.length && (to === from || size + lines[to].text.length <= limit)) {
      size += lines[to].text.length + 8;
      to += 1;
    }
    if (to < lines.length) {
      let half = 0;
      let at = from;
      while (at < to && half < size / 2) half += lines[at++].text.length + 8;
      // The most senior heading in the second half, so a module or section stays whole.
      let best = -1;
      for (let i = at; i < to; i += 1)
        if (lines[i].heading && (best < 0 || lines[i].heading! <= lines[best].heading!)) best = i;
      if (best > from) to = best;
    }
    parts.push({ from, to: to - 1, under: headingsAt(lines, from) });
    from = to;
  }
  return parts;
}

/** The heading lines a line sits under, outermost first. */
function headingLinesAt(lines: DocLine[], index: number): number[] {
  const path: number[] = [];
  let level = lines[index]?.heading ?? 99;
  for (let i = index - 1; i >= 0 && level > 1; i -= 1) {
    const h = lines[i].heading;
    if (h && h < level) {
      path.unshift(i);
      level = h;
    }
  }
  return path;
}
const headingsAt = (lines: DocLine[], index: number): string[] =>
  headingLinesAt(lines, index).map((i) => lines[i].text);

// --- Asking the model to sort the lines -------------------------------------------------------

const SYSTEM = `You sort the content of a course document into kinds. You write nothing yourself.

The document is given as numbered lines. POINT to lines instead of copying them:
- "@12" is line 12; "@12-15" is lines 12 to 15; "@14.2" is the second cell of table row 14.
- Point to whole lines. Only where a line also holds something that belongs elsewhere, copy the piece exactly, word for word. A question's text is all of it, with any sentence that leads into it.
Never summarise, reword, correct, translate, complete or add anything. What the document does not say is "", null or []. Never supply an answer, a definition, a mark or a date the document does not give.

Return JSON holding only the kinds this part contains. Every "ref" below is a pointer or an exact piece:
{
 "aims": [ref],                aims or objectives of the whole programme
 "entryRequirements": [ref],
 "careers": [ref],             career or progression routes, not the job roles themselves
 "programmeOutcomes": [ref],   learning outcomes of the whole programme, never those of one module or lesson
 "competencies": [{"kind": "knowledge"|"skill"|"competency", "text": ref}],
 "readings": [{"module": code, "text": ref to the whole reference, "title": "", "authors": [""], "year": number|null, "url": "", "essential": true|false|null}],
 "assessments": [{"module": code, "final": true only for the programme's final exam, "title": ref, "type": "as the document calls it", "graded": true|false|null, "marks": number|null, "weight": percent as a number|null, "minutes": number|null, "brief": [ref] (task, instructions, scenario and conditions), "criteria": [ref] (marking criteria or rubric lines), "answerGuide": [ref] (marking notes or model answers not tied to one question),
   "questions": [{"text": ref, "scenario": [ref], "options": [ref], "answer": "the letter or text as stated", "answerAt": ref to the line that states the answer, "explanation": ref, "marks": number|null}]}],
 "answerKeys": [{"module": code, "title": "the quiz or exam it belongs to", "answers": ["B", "C"], "at": ref}],   only for a key set apart from its questions
 "cases": [{"module": code, "title": ref, "text": [ref], "questions": [ref]}],
 "terms": [{"module": code, "term": "", "definition": ref}],
 "lessons": [{"module": code, "title": ref, "minutes": number|null, "objectives": [ref], "activities": [{"title": "", "text": [ref], "minutes": number|null}], "notes": [ref]}],
 "otherModules": [ref]         titles of modules of this programme that are missing from the module list you are given
}

RULES
- "module" is a code from the module list, taken from the heading, the row or the words around the item. "" when the document does not tie the item to one module.
- Take EVERY item of every kind, however many there are: every question, every reading, every term, every lesson.
- A quiz, test, assignment, project, exam, activity that is assessed, or a row of an assessment table is an assessment. "graded" is true where the document gives marks, a weight or a pass mark or calls it graded, false where it says it is practice or formative, null where it does not say.
- What happens inside a lesson (its tasks, discussion, wrap-up and independent study) belongs to that lesson's activities, not to assessments.
- A scenario that an assessment's questions refer to belongs to those questions, not to cases.
- A lesson is a lesson, session, class or week with its own title or content. A list of a module's topics is not a set of lessons.
- Module titles, credits, hours, topics and module outcomes are already recorded: leave them out.
- Leave out lines that fit no kind. They are kept separately.`;

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v ? [v] : []);
const objects = (v: unknown): Record<string, unknown>[] =>
  list(v).filter((x) => x && typeof x === 'object') as Record<string, unknown>[];

const REF = /^@(\d+)(?:\.(\d+))?(?:\s*-\s*@?(\d+))?$/;
const BARE = /^(?:week|day|session|lesson|class)\s*\d+$/i;
const LETTER = /^\(?([A-Ha-h])[).]?$/;
/** "B) Search engines" or "(b) Search engines" without its letter. */
const withoutLetter = (t: string): string => t.replace(/^\(?[A-Ha-h][).]\s+/, '');

/** Reads the model's pointers back into the document's own text. */
export class LineReader {
  /** Lines whose answer is kept with its question, so their letters are accounted for. */
  readonly answers = new Set<number>();
  /** Lines the model pointed at. */
  readonly pointed = new Set<number>();
  private readonly all: string;
  constructor(private readonly lines: DocLine[]) {
    this.all = ` ${lines.map((l) => plain(l.text)).join(' ')} `;
  }
  /** Is this copied piece in the document? */
  has(piece: string): boolean {
    const p = plain(piece);
    return !!p && this.all.includes(` ${p} `);
  }
  /** One value: a pointer's lines joined, a copied piece the document contains, or ''. */
  text(v: unknown): string {
    return this.each(v).join('\n');
  }
  /** A title; of a table row pointed at whole ("Title | Quiz 1"), the cell that is the title. */
  title(v: unknown): string {
    const [first = ''] = this.each(v);
    if (!first.includes(' | ')) return tidyTitle(first);
    const cells = first.split(' | ').filter((c) => /\p{L}{3}/u.test(c));
    return tidyTitle(cells[cells.length === 2 && cells[0].length < 25 ? 1 : 0] || first);
  }
  /** The numbers of the lines pointed at. */
  numbers(v: unknown): number[] {
    const ref = REF.exec(str(v));
    if (!ref) return [];
    const from = Number(ref[1]);
    const to = Math.min(Number(ref[3] || from), this.lines.length - 1);
    return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  }
  /** A list: one entry per line pointed at, or per copied piece. */
  each(v: unknown): string[] {
    return list(v).flatMap((one): string[] => {
      const s = str(one);
      const ref = REF.exec(s);
      if (!ref) return s && this.has(s) ? [s] : [];
      return this.numbers(s).flatMap((i) => {
        this.pointed.add(i);
        const line = this.lines[i];
        const cell = ref[2] && !ref[3] ? line.cells?.[Number(ref[2]) - 1] : undefined;
        return (cell ?? line.text) || [];
      });
    });
  }
  /**
   * The whole line a copied question came from. Asked for the question, a model dropped its
   * lead-in: "A shot runs too fast and tastes sour. What should you change first?" lost the shot.
   */
  whole(piece: string, options: string[]): string {
    const p = plain(piece);
    if (!p) return piece;
    const on = this.lines.filter((l) => ` ${plain(l.text)} `.includes(` ${p} `));
    const line = on.length === 1 && !on[0].cells ? on[0].text : '';
    return line.length > piece.length &&
      line.length <= piece.length + 600 &&
      !options.some((o) => o && line.includes(o))
      ? line
      : piece;
  }
  /** A number the document contains ("1,000" is read as 1000). */
  number(v: unknown): number | null {
    const n = typeof v === 'number' ? v : Number.parseFloat(str(v));
    if (!Number.isFinite(n) || n <= 0) return null;
    return this.has(String(n)) || this.has(n.toLocaleString('en-GB')) ? n : null;
  }
  /** Minutes, where the document may say hours. */
  minutes(v: unknown): number | null {
    return this.number(v) ?? (typeof v === 'number' && this.number(v / 60) ? v : null);
  }
}

/** "Lesson 1: Milk texturing (60 minutes)" without its number and figures, which are kept apart. */
const tidyTitle = (t: string): string =>
  t
    .replace(
      /\s*\(\s*\d+(?:\.\d+)?\s*(?:marks?|points?|minutes?|mins?|hours?|hrs?|%)\s*\)\s*$/i,
      ''
    )
    .replace(/^(?:lesson|session|class|week|day)\s*\d+\s*[:.–—-]\s*(?=\S)/i, '')
    .replace(/^case\s*study\s*\d*\s*[:.–—-]\s*(?=\S)/i, '')
    .trim() || t;
/** "Objective: Adjust the grind" without the label naming what it already is. */
const unlabelled = (t: string): string =>
  t.replace(
    /^(?:(?:learning\s+)?(?:objectives?|outcomes?)|knowledge|skills?|competenc(?:y|e)|behaviours?|(?:correct\s+|model\s+|sample\s+)?answers?|explanation|rationale)\s*[:：]\s*(?=\S)/i,
    ''
  );

/** "PLO1: Plan a shift" and "1. Plan a shift" without the number the generator gives its own. */
const uncoded = (t: string): string =>
  t.replace(/^(?:(?:[A-Z]\w{0,3}-)?(?:P|M|C)?LO\s*\d+|[KSC]\d+|\d{1,2})\s*[:.)–—-]\s*(?=\S)/i, '');

const GRADED = /assign|exam|test\b|project|summative|report|portfolio|dissertation|capstone|essay/i;

/** The stated answer: only where the line it is said to be on really states it. */
function statedAnswer(q: Record<string, unknown>, options: string[], read: LineReader): string {
  const said = str(q.answer);
  const at = read.text(q.answerAt);
  if (!at) return '';
  const letter = LETTER.exec(said)?.[1]?.toUpperCase();
  let answer = unlabelled(at);
  if (letter && options.length) {
    const on = new RegExp(`(^|[^A-Za-z])${letter}([^A-Za-z]|$)`, 'i').test(at);
    answer = on ? options[letter.charCodeAt(0) - 65] || '' : '';
  } else if (said && !REF.test(said))
    answer = plain(at).includes(plain(withoutLetter(said))) ? said : '';
  if (answer) read.numbers(q.answerAt).forEach((i) => read.answers.add(i));
  return answer;
}

interface AnswerKey {
  module: string;
  title: string;
  answers: string[];
  /** Called once its answers are with their questions; a key no quiz takes stays in the notes. */
  placed?: () => void;
}

/** One part's JSON as content, with every text taken from, or checked against, the document. */
export function readSorted(
  raw: unknown,
  read: LineReader,
  codes: Set<string>
): {
  content: CourseContent;
  answerKeys: AnswerKey[];
  otherModules: string[];
} {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const code = (o: Record<string, unknown>) => {
    const c = str(o.module).toUpperCase();
    return codes.has(c) ? c : '';
  };
  const content = emptyContent();
  content.aims = read.each(r.aims);
  content.entryRequirements = read.each(r.entryRequirements);
  content.careers = read.each(r.careers);
  content.programmeOutcomes = read
    .each(r.programmeOutcomes)
    // "Module learning outcomes addressed: M02-LO3 ..." is a lesson's or an assessment's line.
    .filter((t) => !/\bmodule (learning )?outcomes?\b|\bM(OD)?\d+-?LO\d+/i.test(t))
    .map(uncoded);
  content.competencies = objects(r.competencies).flatMap((o) => {
    const kind = str(o.kind) as DocCompetency['kind'];
    return read.each(o.text).map((line) => ({
      kind: ['knowledge', 'skill', 'competency'].includes(kind) ? kind : 'competency',
      text: unlabelled(uncoded(line)),
    }));
  });
  content.readings = objects(r.readings)
    .map((o) => ({
      module: code(o),
      text: read.text(o.text),
      title: read.text(o.title),
      authors: list(o.authors)
        .map((a) => read.text(a))
        .filter(Boolean),
      year: read.number(o.year),
      url: read.text(o.url),
      essential: typeof o.essential === 'boolean' ? o.essential : null,
    }))
    .filter((x) => x.text || x.title)
    .map((x) => {
      // A row of a reading table is put as a reference; prose references are kept as written.
      const row = x.text.includes(' | ') && x.title;
      const by = x.authors.length ? `${x.authors.join(', ')} ` : '';
      return {
        ...x,
        text: row
          ? `${by}${x.year ? `(${x.year}). ` : by ? '- ' : ''}${x.title}.${x.url ? ` ${x.url}` : ''}`
          : x.text || x.title,
        title: x.title || x.text,
      };
    });
  content.assessments = objects(r.assessments)
    .map((o) => {
      const questions = objects(o.questions)
        .map((q) => {
          const options = read.each(q.options).map(withoutLetter);
          const marks = read.number(q.marks);
          const text = read.whole(read.text(q.text), options);
          const explanation = unlabelled(read.text(q.explanation));
          const answer = withoutLetter(statedAnswer(q, options, read));
          return {
            text: marks ? tidyTitle(text) : text,
            scenario: read.text(q.scenario),
            options,
            // A written question's model answer is its answer, wherever the model put it.
            answer: answer || (options.length ? '' : explanation),
            explanation,
            marks,
          };
        })
        .filter((q) => q.text);
      const a = {
        module: o.final === true ? '' : code(o),
        final: o.final === true,
        title: read.title(o.title).replace(/^exam(?:ination)?(?:\s+title)?\s*:\s*(?=\S)/i, ''),
        type: str(o.type),
        marks: read.number(o.marks),
        weight: read.number(o.weight),
        minutes: read.minutes(o.minutes),
        brief: read.text(o.brief),
        criteria: read.each(o.criteria),
        answerGuide: read.text(o.answerGuide),
        questions,
      };
      return {
        ...a,
        graded:
          typeof o.graded === 'boolean'
            ? o.graded
            : a.final ||
              a.marks !== null ||
              a.weight !== null ||
              GRADED.test(`${a.type} ${a.title}`),
      };
    })
    .filter((a) => a.title || a.brief || a.questions.length)
    .map((a) => ({ ...a, title: a.title || a.type || 'Assessment' }));
  content.cases = objects(r.cases)
    .map((o) => ({
      module: code(o),
      title: read.title(o.title),
      text: read.text(o.text),
      questions: read.each(o.questions),
    }))
    .filter((c) => c.text || c.title);
  content.terms = objects(r.terms)
    .map((o) => ({
      module: code(o),
      term: read.text(o.term).replace(/\s*[:：–—-]\s*$/, ''),
      definition: read.text(o.definition),
    }))
    .filter((t) => t.term && t.term.length <= 120)
    // "Term: definition" pointed at whole keeps the definition only.
    .map((t) => {
      const start = t.definition.toLowerCase().startsWith(t.term.toLowerCase())
        ? /^\s*(?:\([^)]*\)\s*)?[:：–—-]\s*/.exec(t.definition.slice(t.term.length))
        : null;
      return start
        ? { ...t, definition: t.definition.slice(t.term.length + start[0].length).trim() }
        : t;
    });
  content.lessons = objects(r.lessons)
    .map((o) => ({
      module: code(o),
      title: read.title(o.title),
      minutes: read.minutes(o.minutes),
      objectives: read.each(o.objectives).map(unlabelled),
      activities: objects(o.activities)
        .map((a) => ({
          title: read.text(a.title),
          text: read.text(a.text),
          minutes: read.minutes(a.minutes),
        }))
        .filter((a) => a.title || a.text),
      notes: read.text(o.notes),
    }))
    // "Week 3" with nothing in it is a line of a calendar.
    .filter(
      (l) =>
        l.title && (l.objectives.length || l.activities.length || l.notes || !BARE.test(l.title))
    );
  return {
    content,
    answerKeys: objects(r.answerKeys).map((k) => ({
      module: code(k),
      title: str(k.title),
      answers: read.text(k.at) ? list(k.answers).map(str) : [],
      placed: () => read.numbers(k.at).forEach((i) => read.answers.add(i)),
    })),
    otherModules: read.each(r.otherModules),
  };
}

// --- Several parts as one ---------------------------------------------------------------------

const longer = (a: string, b: string): string => (b.length > a.length ? b : a);

/** Items met twice joined into one; `join` says how, `key` '' means it is never joined. */
function byKey<T>(items: T[], key: (x: T) => string, join: (a: T, b: T) => T): T[] {
  const out: T[] = [];
  const at = new Map<string, number>();
  for (const item of items) {
    const k = key(item);
    const seen = k ? at.get(k) : undefined;
    if (seen === undefined) {
      if (k) at.set(k, out.length);
      out.push(item);
    } else out[seen] = join(out[seen], item);
  }
  return out;
}

export function mergeContent(parts: CourseContent[], answerKeys: AnswerKey[] = []): CourseContent {
  const all = <K extends keyof CourseContent>(k: K) =>
    parts.flatMap((p) => p[k] as unknown[]) as CourseContent[K];
  const once = (texts: string[]) => byKey(texts, plain, (a) => a);

  // "Wrap-up and Q&A" with no questions or marks is a part of its lesson, or a case met again.
  const taught = new Set(
    [
      ...all('lessons').flatMap((l) => l.activities.flatMap((x) => [x.title, x.text])),
      ...all('cases').map((c) => c.title),
    ].map(plain)
  );
  const assessments = byKey(
    all('assessments').filter(
      (a) =>
        a.questions.length ||
        a.marks ||
        a.weight ||
        a.criteria.length ||
        ![...taught].some((t) => t.includes(plain(a.title)))
    ),
    // A title such as "Quiz" with no module is not enough to say two are the same.
    (a) =>
      a.module || a.final || plain(a.title).split(' ').length > 2
        ? `${a.module}|${a.final}|${plain(a.title)}`
        : '',
    (a, b) => ({
      ...a,
      graded: a.graded || b.graded,
      type: a.type || b.type,
      marks: a.marks ?? b.marks,
      weight: a.weight ?? b.weight,
      minutes: a.minutes ?? b.minutes,
      brief: once([a.brief, b.brief].filter(Boolean)).join('\n'),
      criteria: once([...a.criteria, ...b.criteria]),
      answerGuide: once([a.answerGuide, b.answerGuide].filter(Boolean)).join('\n'),
      questions: byKey(
        [...a.questions, ...b.questions],
        (q) => plain(`${q.scenario} ${q.text} ${q.options.join(' ')}`),
        (x, y) => ({
          ...x,
          answer: x.answer || y.answer,
          explanation: x.explanation || y.explanation,
        })
      ),
    })
  );
  // A key printed apart from its questions, given to the quiz it names.
  for (const key of answerKeys) {
    const named = assessments.filter(
      (a) => a.questions.length && plain(a.title) === plain(key.title)
    );
    const inModule = assessments.filter(
      (a) => a.questions.length === key.answers.length && !!key.module && a.module === key.module
    );
    const home = named.length === 1 ? named[0] : inModule.length === 1 ? inModule[0] : undefined;
    home?.questions.forEach((q, i) => {
      if (q.answer) return;
      const said = key.answers[i] || '';
      const letter = LETTER.exec(said)?.[1]?.toUpperCase();
      q.answer = letter ? q.options[letter.charCodeAt(0) - 65] || '' : said;
    });
    if (home && key.answers.every((_, i) => home.questions[i]?.answer)) key.placed?.();
  }

  const CALENDAR = /^(week|day|session|class)\s*\d+$/i;
  // "Dough; Proving": a table row or a line that names items which are there on their own.
  const naming = (items: { title: string }[]) => {
    const titles = new Set(items.map((x) => plain(x.title)));
    return (x: { title: string }) =>
      /[;|]/.test(x.title) && x.title.split(/[;|]/).every((t) => titles.has(plain(t)));
  };
  const isRow = naming(all('lessons'));
  const namesCases = naming(all('cases'));
  const planned = (l: DocLesson) =>
    !CALENDAR.test(l.title.trim()) && !isRow(l) && l.objectives.length + l.activities.length > 0;
  const scenarios = ` ${assessments
    .flatMap((a) => [a.brief, ...a.questions.map((q) => q.scenario)])
    .map(plain)
    .join(' | ')} `;

  return {
    aims: once(all('aims')),
    entryRequirements: once(all('entryRequirements')),
    careers: once(all('careers')),
    programmeOutcomes: once(all('programmeOutcomes')),
    competencies: byKey(
      all('competencies'),
      (c) => plain(c.text),
      (a) => a
    ),
    readings: byKey(
      all('readings'),
      // The same item under "Sources" and under "Readings" is one.
      (r) => `${r.module}|${plain(r.title)}`,
      (a, b) => ({
        ...a,
        text: longer(a.text, b.text),
        authors: a.authors.length ? a.authors : b.authors,
        year: a.year ?? b.year,
        url: a.url || b.url,
        essential: a.essential ?? b.essential,
      })
    ),
    assessments,
    cases: byKey(
      // A scenario of an exam question is that question's, not a case of its own.
      all('cases').filter(
        (c) => !namesCases(c) && !scenarios.includes(` ${plain(c.text) || plain(c.title)} `)
      ),
      (c) => (c.title ? `${c.module}|${titleKey(c.title) || plain(c.title)}` : ''),
      (a, b) => ({
        ...a,
        text: once([a.text, b.text].filter(Boolean)).join('\n'),
        questions: once([...a.questions, ...b.questions]),
      })
    ),
    terms: byKey(
      all('terms'),
      (t) => plain(t.term),
      (a, b) => ({
        ...a,
        module: a.module || b.module,
        definition: longer(a.definition, b.definition),
      })
    ),
    lessons: byKey(
      // Where a module has lesson plans, the weekly schedule naming them again is left to the notes.
      all('lessons')
        .filter(
          (l) => planned(l) || !all('lessons').some((x) => x.module === l.module && planned(x))
        )
        .map((l) =>
          CALENDAR.test(l.title) && l.activities[0]
            ? {
                ...l,
                title: `${l.title}: ${l.activities[0].text.split(/[;.\n]/)[0]}`.slice(0, 140),
              }
            : l
        ),
      (l) => `${l.module}|${plain(l.title)}`,
      (a, b) => ({
        ...a,
        minutes: a.minutes ?? b.minutes,
        objectives: once([...a.objectives, ...b.objectives]),
        activities: byKey(
          [...a.activities, ...b.activities],
          (x) => plain(`${x.title} ${x.text}`),
          (x) => x
        ),
        notes: once([a.notes, b.notes].filter(Boolean)).join('\n'),
      })
    ),
    notes: all('notes'),
  };
}

// --- What nothing accounts for ----------------------------------------------------------------

/** Words a line loses when it is kept as a field: "Lesson 1:", "Objective:", "(90 minutes)". */
const FIELD_WORDS =
  /(?:^ ?(?:lesson|session|week|day|class|module|unit|question|case study) \d+)|\b(?:m(?:od)?\d+|(?:plo|mlo|clo|lo) ?\d*|(?:lesson|session|week|day|class|module|unit|question)s?|case|study|objectives?|outcomes?|learning|knowledge|skills?|competenc(?:y|e|ies)|behaviours?|answers?|correct|model|sample|explanation|rationale|marks?|points?|minutes?|mins?|hours?|hrs?|weight|duration|credits?|ects|total|contact|independent|programme|program|course|level|code|title|name)\b/g;
const BARE_LABEL = /^[^.!?]{1,60}[:：]$/;
const ANSWER_LINE = /^(?:(?:correct|model|sample)\s+)?answers?\b/i;
const OPTION_LINE = /^\(?[A-Ha-h][).]\s/;
/** "Pass mark: 40%", an answer option or a percentage: more than the name of a section. */
const SAYS_SOMETHING = /^[^:：]{2,40}[:：]\s*\S|^\(?[A-Ha-h][).]\s|\d\s*%/;
/** The second column's name in a two-column table: such a first row is a header after all. */
const COLUMN_NAME =
  /^(?:values?|details?|status|results?|statements?|definitions?|meanings?|descriptions?|marks?|points?|scores?|weight(?:ing|age)?|notes?|titles?|topics?|hours?|credits?|answers?|outcomes?|information)$/i;
const PAGE_NUMBER = /^(?:page\s*)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?$/i;
/** Up to this length the same words elsewhere are no sign that this line was kept. */
const SHORT = 20;

const strings = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];
const numbersIn = (v: unknown): number[] =>
  typeof v === 'number'
    ? [v, v / 60]
    : v && typeof v === 'object'
      ? Object.values(v).flatMap(numbersIn)
      : [];

/** The lines that neither the structure (`course`) nor the content holds. */
function unheld(
  lines: DocLine[],
  { answers, pointed }: LineReader,
  course: unknown,
  content: CourseContent
): { at: number; text: string }[] {
  const kept = strings([course, content]).flatMap((s) => [s, ...s.split('\n')].map(plain));
  // Longest first: a glossary term taken out of a sentence would hide the whole sentence.
  const pieces = new Set([...kept].filter(Boolean).sort((a, b) => b.length - a.length));
  const all = ` ${[...pieces].join(' | ')} `;
  // ponytail: a figure counts as kept if it is any figure of the course; per item if that hides one.
  const figures = new Set(numbersIn([course, content]).map(String));
  const times = new Map<string, number>();
  for (const l of lines) times.set(plain(l.text), (times.get(plain(l.text)) || 0) + 1);
  const held = (text: string, isAnswer = false, at?: number): boolean => {
    const p = plain(text);
    if (!p || (p.length > SHORT && all.includes(` ${p} `))) return true;
    // "Open book" kept for one quiz does not show that the next quiz's "Open book" was kept.
    if (pieces.has(p))
      return p.length > SHORT || at === undefined || times.get(p) === 1 || pointed.has(at);
    // An option is kept without its letter.
    if (OPTION_LINE.test(text) && pieces.has(plain(withoutLetter(text)))) return true;
    // A line taken in pieces (a question with its options) is held when little of it is left.
    let rest = ` ${p} `;
    for (const piece of pieces)
      if (piece.length >= 4 && rest.includes(` ${piece} `)) rest = rest.replace(` ${piece} `, ' ');
    const taken = rest !== ` ${p} `;
    if (/^\d{1,2}[.)]\s/.test(text)) rest = rest.replace(/^\s*\d{1,2} /, ' ');
    rest = rest
      .replace(FIELD_WORDS, ' ')
      .replace(/\d+/g, (d) => (isAnswer || figures.has(d) ? ' ' : d));
    if (isAnswer) rest = rest.replace(/\b[a-h]\b/g, ' ');
    rest = plain(rest);
    // A figure left over is news: "Hazard Report, due week 6".
    return (
      !rest || (taken && !/\d/.test(rest) && p.length > SHORT && rest.length <= p.length * 0.2)
    );
  };
  const left = lines.map((line, i): string => {
    const [, second = '', third] = line.cells || [];
    if (line.header && (!line.guessed || third !== undefined || COLUMN_NAME.test(second)))
      return '';
    if (line.heading) {
      // A heading names what is under it, unless it says something itself: "Fee: 500 AED".
      const alone = !lines[i + 1] || (lines[i + 1].heading ?? 99) <= line.heading;
      const says = line.guessed
        ? alone || SAYS_SOMETHING.test(line.text)
        : /[:：].*\d/.test(line.text);
      if (!says) return '';
    }
    if (PAGE_NUMBER.test(line.text) || held(line.text, answers.has(i), i)) return '';
    if (!line.cells) return line.text;
    const cells = line.cells.filter((c) => !held(c, answers.has(i)));
    if (!cells.length) return '';
    // "Pass mark | 40%": a value without its label says nothing.
    return line.text.length <= 120 ? line.text : cells.join(' | ');
  });
  const noted = new Set<string>();
  return left.flatMap((text, i) => {
    const again = text.length > SHORT && noted.has(plain(text));
    if (!text || again || BARE_LABEL.test(text)) return [];
    noted.add(plain(text));
    // "Answer: B" goes with its question, and "Bring:" with what it introduces.
    let before = i - 1;
    const isAnswer = ANSWER_LINE.test(text);
    if (isAnswer) while (OPTION_LINE.test(lines[before]?.text)) before -= 1;
    const label = lines[before];
    const wanted = isAnswer ? !left[before] : BARE_LABEL.test(label?.text || '');
    const of = label && !label.heading && !label.cells && wanted ? label.text : '';
    return [{ at: i, text: of ? `${of} ${text}` : text }];
  });
}

/**
 * What the reading passed over, under the heading it came from. Counted in code, so nothing in
 * the document is dropped unseen. What stands under a lesson's own heading is added to that
 * lesson's notes instead.
 */
export function leftOver(
  lines: DocLine[],
  read: LineReader,
  course: unknown,
  content: CourseContent
): { heading: string; text: string }[] {
  const notes: { heading: string; text: string }[] = [];
  const lessons = new Map(content.lessons.map((l) => [plain(l.title), l]));
  for (const { at, text } of unheld(lines, read, course, content)) {
    const path = headingsAt(lines, at);
    const lesson = path.map((h) => lessons.get(plain(tidyTitle(h)))).find(Boolean);
    if (lesson) {
      lesson.notes = [lesson.notes, text].filter(Boolean).join('\n');
      continue;
    }
    const heading = path.join(' > ');
    const last = notes[notes.length - 1];
    if (last && last.heading === heading) last.text += `\n${text}`;
    else notes.push({ heading, text });
  }
  return notes;
}

// --- The whole reading ------------------------------------------------------------------------

export interface ContentReading {
  content: CourseContent;
  otherModules: string[];
  flags: string[];
  lines: DocLine[];
  read: LineReader;
}

export async function readCourseContent(
  blocks: CourseBlock[],
  modules: { code: string; title: string }[],
  workflowId?: string
): Promise<ContentReading> {
  const lines = linesOf(blocks);
  const read = new LineReader(lines);
  const all = splitLines(lines);
  const parts = all.slice(0, CONTENT_MAX_PARTS);
  const codes = new Set(modules.map((m) => m.code.toUpperCase()));
  const moduleList = modules.map((m) => `${m.code} | ${m.title}`).join('\n') || '(none found)';

  const readOne = async (numbers: number[], about: string) => {
    const text = numbers.map((n) => printLine(lines[n], n)).join('\n');
    const prompt = `MODULE LIST (code | title):\n${moduleList}\n\n${about}DOCUMENT LINES:\n${text}`;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const reply = await withUsageContext({ workflowId, step: 'import-content' }, () =>
          openaiService.generateContent(prompt, SYSTEM, {
            responseFormat: 'json_object',
            maxTokens: 32000,
          })
        );
        return readSorted(JSON.parse(reply), read, codes);
      } catch (error) {
        loggingService.warn('Course document: a part of the content could not be read', {
          lines: `${numbers[0]}-${numbers[numbers.length - 1]}`,
          attempt,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return null;
  };
  type Read = Awaited<ReturnType<typeof readOne>>;
  const readAll = async (jobs: { numbers: number[]; about: string }[]): Promise<Read[]> => {
    const results: Read[] = new Array(jobs.length).fill(null);
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(PARTS_AT_ONCE, jobs.length) }, async () => {
        while (next < jobs.length) {
          const i = next++;
          results[i] = await readOne(jobs[i].numbers, jobs[i].about);
        }
      })
    );
    return results;
  };

  const first = await readAll(
    parts.map((part) => ({
      numbers: Array.from({ length: part.to - part.from + 1 }, (_, i) => part.from + i),
      about: part.under.length ? `This part begins under: ${part.under.join(' > ')}\n` : '',
    }))
  );
  const good = first.filter((r): r is NonNullable<Read> => !!r);
  const answerKeys = good.flatMap((r) => r.answerKeys);
  let content = mergeContent(
    good.map((r) => r.content),
    answerKeys
  );

  // One lesson, case or exam section in a long document is easily passed over, so the lines the
  // first reading left are read once more, under their headings. Only whole items count here:
  // loose lines would come back as aims and outcomes they are not.
  const missed = unheld(lines, read, modules, content);
  const passedOver = missed.reduce((n, m) => n + (m.text.length > SHORT ? m.text.length : 0), 0);
  if (good.length && passedOver >= SECOND_LOOK_CHARS) {
    const numbers = [
      ...new Set(missed.flatMap((m) => [...headingLinesAt(lines, m.at), m.at])),
    ].sort((a, b) => a - b);
    const headings = new Set(
      numbers.filter((n) => lines[n].heading).map((n) => plain(tidyTitle(lines[n].text)))
    );
    const jobs: { numbers: number[]; about: string }[] = [];
    let size = Infinity;
    for (const n of numbers) {
      if (size > CONTENT_PART_CHARS) {
        jobs.push({ numbers: [], about: SECOND_LOOK });
        size = 0;
      }
      jobs[jobs.length - 1].numbers.push(n);
      size += lines[n].text.length + 8;
    }
    const second = (await readAll(jobs)).filter((r): r is NonNullable<Read> => !!r);
    const { assessments, cases, terms, readings, lessons } = mergeContent(
      second.map((r) => r.content)
    );
    content = mergeContent(
      [
        ...good.map((r) => r.content),
        {
          ...emptyContent(),
          assessments: assessments
            // "Did I use the course concepts?" is a prompt to the learner, not a missed question.
            .map((a) => ({
              ...a,
              questions: a.questions.filter((q) => q.answer || q.marks || q.options.length),
            }))
            // "Weighting: 100%" is a line about an assignment that is already there.
            .filter((a) => a.questions.length || a.marks || (a.weight && a.weight < 100)),
          cases: cases.filter((c) => c.title && c.text),
          terms: terms.filter((t) => t.definition),
          readings,
          // A lesson passed over whole has its heading here; without one it is a line of another.
          // A module's own heading is not one.
          lessons: lessons.filter(
            (l) =>
              l.activities.length &&
              headings.has(plain(l.title)) &&
              !modules.some((m) => plain(l.title).endsWith(plain(m.title)))
          ),
        },
      ],
      [...answerKeys, ...second.flatMap((r) => r.answerKeys)]
    );
  }

  const flags: string[] = [];
  const failed = first.length - good.length;
  if (failed || all.length > parts.length) {
    const unread = failed + all.length - parts.length;
    flags.push(
      `${unread} of ${all.length} parts of the document could not be sorted into assessments, readings and the rest. Their text is kept under "Other content". Read the document again to retry.`
    );
  }
  const known = new Set(modules.map((m) => titleKey(m.title)));
  const otherModules = byKey(
    good.flatMap((r) => r.otherModules).filter((t) => titleKey(t) && !known.has(titleKey(t))),
    titleKey,
    (a) => a
  );
  return { content, otherModules, flags, lines, read };
}

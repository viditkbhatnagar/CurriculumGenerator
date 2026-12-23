/**
 * Puts what an uploaded course document holds (services/courseContent) into the steps, as each
 * step is generated.
 *
 * Two rules. The document's own items go in word for word, and the model writes only what the
 * document leaves out: `fill` is asked for named fields, and the document's fields are laid over
 * its answer. And nothing is claimed for the document that it does not say: what the model
 * completed is listed on the item (`completedByAi`), next to `fromDocument: true`.
 */
import { openaiService } from './openaiService';
import { loggingService } from './loggingService';
import { PromptCaptured } from './promptCapture';
import { ImportedCourse } from '../models/ImportedCourse';
import { matchScore } from './mloAssignment';
import { derivePloAlignment } from '../utils/ploAlignment';
import { step7SpecifiesExam, withExamAdded } from './step7Authority';
import {
  plain,
  type CourseContent,
  type DocAssessment,
  type DocCase,
  type DocLesson,
} from './courseContent';

type Json = any;

/** Kept on the workflow in memory only, so the step services need no second read. */
const KEY = '__importedContent';

export async function loadImported(workflow: Json): Promise<CourseContent | null> {
  const found: Json = await ImportedCourse.findOne({ workflowId: workflow._id }).lean();
  workflow[KEY] = found?.content || null;
  return workflow[KEY];
}
export const importedOf = (workflow: Json): CourseContent | null => workflow?.[KEY] || null;

// --- Which module an item belongs to ----------------------------------------------------------

const aboutModule = (m: Json): string =>
  [
    m.title,
    ...(m.topics || []).map((t: Json) => (typeof t === 'string' ? t : t?.title || '')),
    ...(m.mlos || []).map((o: Json) => o?.statement || ''),
  ].join(' ');

/**
 * Items by module id. An item of a module the author removed goes with it, unless no item's code
 * is one of the modules' codes, when the modules have been given new codes. One tied to no module
 * goes to the module that shares most words with it, else to the first.
 */
export function byModule<T extends { module: string }>(
  items: T[],
  modules: Json[],
  words: (item: T) => string
): Map<string, T[]> {
  const out = new Map<string, T[]>();
  const homeOf = (code: string) =>
    code ? modules.find((m) => code === m.code || code === m.moduleCode) : undefined;
  const sameCodes = items.some((item) => homeOf(item.module));
  for (const item of items) {
    let home = homeOf(item.module);
    if (!home && item.module && sameCodes) continue;
    if (!home) {
      let best = 0;
      for (const m of modules) {
        const score = matchScore(words(item), { statement: aboutModule(m) } as Json);
        if (score > best) [best, home] = [score, m];
      }
    }
    home = home || modules[0];
    if (home) out.set(home.id, [...(out.get(home.id) || []), item]);
  }
  return out;
}

/** The outcomes whose words the text shares, best first; none when it shares none. */
const outcomesFor = (text: string, module: Json, most = 2): string[] =>
  (module?.mlos || [])
    .map((o: Json) => ({ id: String(o.id), score: matchScore(text, o) }))
    .filter((o: Json) => o.score > 0)
    .sort((a: Json, b: Json) => b.score - a.score)
    .slice(0, most)
    .map((o: Json) => o.id);

const plosOf = (mloIds: string[], modules: Json[]): string[] => [
  ...new Set(
    modules
      .flatMap((m) => m.mlos || [])
      .filter((o: Json) => mloIds.includes(String(o.id)))
      .flatMap((o: Json) => o.linkedPLOs || [])
      .map(String)
  ),
];

// --- What the document leaves out -------------------------------------------------------------

const FILL_SYSTEM = `You complete a record taken from an institution's own course document. The document's text is fixed: never repeat, reword, correct or contradict it. Write only the fields asked for, in the spelling the document uses, specific to its content. Those fields are yours to write, from sound professional practice: give the full answer or guidance, and never say that the document does not state something.
Do not invent laws, regulations, statistics, sources or real organisations. Return only JSON.`;

/** The reply without the blank list entries a model leaves where it had nothing to add. */
const withoutBlanks = (v: Json): Json =>
  Array.isArray(v)
    ? v.filter((x) => x !== '' && x !== null).map(withoutBlanks)
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, withoutBlanks(x)]))
      : v;

/** Asks for the named fields only. {} after two failures: the document's part is kept as it is. */
async function fill(what: string, record: Json, shape: string): Promise<Json> {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const reply = await openaiService.generateContent(
        `${what}\n\nTHE DOCUMENT'S RECORD:\n${JSON.stringify(record, null, 1)}\n\nRETURN:\n${shape}`,
        FILL_SYSTEM,
        { responseFormat: 'json_object', maxTokens: 32000 }
      );
      const parsed = JSON.parse(reply);
      if (parsed && typeof parsed === 'object') return withoutBlanks(parsed);
    } catch (error) {
      if (error instanceof PromptCaptured) break;
      loggingService.warn('Course document: could not complete an item', {
        what: what.slice(0, 120),
        attempt,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return {};
}

const texts = (v: unknown): string[] =>
  (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x).trim()).filter(Boolean);
const positive = (v: unknown): number | null => (Number(v) > 0 ? Number(v) : null);
const outcomeLines = (module: Json): string =>
  (module.mlos || [])
    .map((o: Json) => `${o.id} [${o.bloomLevel || ''}]: ${o.statement}`)
    .join('\n');

// --- Steps 1 to 4 -----------------------------------------------------------------------------

/** The document's aims, entry requirements and routes in place of the ones written for it. */
export function placeFoundation(generated: Json, own: CourseContent | null): Json {
  if (!own) return generated;
  return {
    ...generated,
    ...(own.aims.length ? { programAims: own.aims } : {}),
    ...(own.entryRequirements.length
      ? { entryRequirements: own.entryRequirements.join('\n'), entryRequirementsStated: true }
      : {}),
    ...(own.careers.length ? { careerPathways: own.careers } : {}),
  };
}

const KINDS = [
  ['knowledge', 'knowledgeItems', 'K'],
  ['skill', 'skillItems', 'S'],
  ['competency', 'competencyItems', 'C'],
] as const;

/** The document's competencies first; the model's kept up to the number it wrote. */
export async function placeCompetencies(
  ksc: Json,
  own: CourseContent | null,
  step1: Json
): Promise<Json> {
  if (!own?.competencies.length) return ksc;
  const filled = await fill(
    'Rate each competency for the job roles below: "essential" when the job tasks cannot be done without it, otherwise "desirable". Add one sentence describing it.',
    {
      jobRoles: (step1?.jobRoles || []).map((r: Json) => ({ title: r.title, tasks: r.tasks })),
      competencies: own.competencies.map((c, i) => ({ n: i + 1, ...c })),
    },
    '{"items":[{"n":1,"importance":"essential","description":""}]}'
  );
  const about = new Map<number, Json>((filled.items || []).map((x: Json) => [Number(x?.n), x]));
  const out = { ...ksc };
  for (const [kind, field, letter] of KINDS) {
    const mine = own.competencies
      .map((c, i) => ({ ...c, n: i + 1 }))
      .filter((c) => c.kind === kind);
    if (!mine.length) continue;
    const written: Json[] = ksc[field] || [];
    const known = new Set(mine.map((c) => plain(c.text)));
    const others = written
      .filter((i) => !known.has(plain(i.statement)))
      .sort((a, b) => Number(b.importance === 'essential') - Number(a.importance === 'essential'))
      .slice(0, Math.max(0, written.length - mine.length));
    out[field] = [
      ...mine.map((c) => ({
        type: kind,
        statement: c.text,
        description: String(about.get(c.n)?.description || ''),
        importance: about.get(c.n)?.importance === 'essential' ? 'essential' : 'desirable',
        evidence: 'SME',
        linkedJobTaskIds: [],
        fromDocument: true,
      })),
      ...others,
    ].map((item, i) => ({ ...item, id: `${letter}${i + 1}` }));
  }
  return out;
}

/** Tells Step 3 the programme outcomes are given. */
export function fixedOutcomesBlock(own: CourseContent | null): string {
  if (!own?.programmeOutcomes.length) return '';
  return `\nTHE INSTITUTION'S OWN OUTCOMES, from its course document. Return these ${own.programmeOutcomes.length} FIRST, in this order, each "statement" exactly as written here, with the other fields completed for it. Only then write further outcomes, for what these leave uncovered, up to the number asked for.\n${own.programmeOutcomes.map((o, i) => `${i + 1}. ${o}`).join('\n')}\n`;
}

/** The document's wording put back on the outcomes the model returned for it. */
export function restoreOutcomes(outcomes: Json[], own: CourseContent | null): Json[] {
  const given = own?.programmeOutcomes || [];
  if (!given.length) return outcomes;
  const left = [...outcomes];
  const mine = given.map((statement) => {
    const same = left.findIndex((o) => plain(o?.statement) === plain(statement));
    // Reworded a little, it is the outcome that shares most of its words.
    const scores = left.map((o) => matchScore(statement, o));
    const best = same >= 0 ? same : scores.indexOf(Math.max(...scores, 0));
    const [taken] = best >= 0 && (same >= 0 || scores[best] > 0) ? left.splice(best, 1) : [{}];
    return { ...taken, statement, verb: statement.split(/\s+/)[0], fromDocument: true };
  });
  return [...mine, ...left].map((o, i) => ({
    ...o,
    id: `PLO${i + 1}`,
    code: `PLO${i + 1}`,
    outcomeNumber: i + 1,
  }));
}

/** Openings that cannot be assessed; Step 4 has to give such an outcome another verb. */
const NOT_ASSESSABLE =
  /^(understand|know|learn|appreciate|gain|have|be|become|develop an? (understanding|awareness|appreciation))\b/i;

/**
 * A module's outcomes in the document's wording: put back on the outcome the model reworded, or
 * added where it left one out. One that opens with "Understand" keeps the model's wording.
 */
function restoreModuleOutcomes(m: Json, given: string[]): Json[] {
  const mlos: Json[] = (m.mlos || []).map((o: Json) => ({ ...o }));
  if (!mlos.length) return mlos;
  const verbOf = (s: string) => plain(s).split(' ')[0];
  for (const statement of given) {
    const open = mlos.filter((o) => !o.fromDocument);
    const ranked = open
      .map((o) => ({ o, score: matchScore(statement, o) }))
      .sort((a, b) => b.score - a.score);
    const same =
      ranked.find((r) => r.score > 0 && verbOf(r.o.statement) === verbOf(statement)) ||
      // Two shared subject words: "Build a weekly rota" returned as "Create a weekly rota".
      (ranked[0]?.score >= 2 ? ranked[0] : undefined);
    const assessable = !NOT_ASSESSABLE.test(statement);
    if (same && assessable)
      Object.assign(same.o, {
        statement,
        verb: statement.split(/\s+/)[0],
        fromDocument: true,
      });
    else if (!same && (assessable || !ranked[0]?.score)) {
      const id = `${String(mlos[0].id).replace(/\d+$/, '')}${mlos.length + 1}`;
      mlos.push({
        id,
        code: id,
        statement,
        verb: statement.split(/\s+/)[0],
        bloomLevel: mlos[mlos.length - 1].bloomLevel,
        linkedPLOs: m.linkedPLOs?.length ? [m.linkedPLOs[0]] : mlos[0].linkedPLOs || [],
        competencyLinks: [],
        fromDocument: true,
      });
    }
  }
  return mlos;
}

/** The uploaded outline's outcomes in its own words, and its topics that are no longer named. */
export function restoreOutline(modules: Json[], blueprint: Json[]): Json[] {
  return modules.map((written) => {
    const outline = (blueprint || []).find((b) => String(b.code) === String(written.code));
    const m = outline?.sourceOutcomes?.length
      ? { ...written, mlos: restoreModuleOutcomes(written, outline.sourceOutcomes) }
      : written;
    const given: string[] = outline?.sourceTopics || [];
    const named = plain(aboutModule(m) + ' ' + (m.description || ''));
    const missing = given.filter((t) => {
      const words = plain(t)
        .split(' ')
        .filter((w) => w.length > 3);
      return !named.includes(plain(t)) && words.some((w) => !named.includes(w));
    });
    if (!missing.length) return m;
    const shaped = typeof (m.topics || [])[0] === 'object';
    return {
      ...m,
      topics: [...(m.topics || []), ...missing.map((title) => (shaped ? { title } : title))],
    };
  });
}

// --- Steps 5, 6 and 9 -------------------------------------------------------------------------

const NO_BADGES = {
  peerReviewed: false,
  academicText: false,
  professionalBody: false,
  recent: false,
  seminal: false,
  verifiedAccess: false,
  apaValidated: false,
};

/** The document's readings among a module's sources, in the shape of one added by hand. */
export function placeSources(sources: Json[], modules: Json[], own: CourseContent | null): Json[] {
  if (!own?.readings.length) return sources;
  const out = [...sources];
  const homes = byModule(own.readings, modules, (r) => r.text);
  for (const module of modules)
    (homes.get(module.id) || []).forEach((r, i) => {
      const had = out.find((s) => s.moduleId === module.id && plain(s.title) === plain(r.title));
      if (had) {
        had.fromDocument = true;
        return;
      }
      out.push({
        id: `src-doc-${module.id}-${i + 1}`,
        title: r.title,
        authors: r.authors,
        year: r.year ?? undefined,
        publisher: '',
        citation: r.text,
        url: r.url || undefined,
        // The institution's choice; nobody has checked yet who can open it.
        category: 'institutional',
        type: 'applied',
        accessStatus: 'flagged_for_review',
        complianceBadges: { ...NO_BADGES },
        // The institution's own choice, not checked against the AGI standards.
        agiCompliant: false,
        relevantTopics: [],
        linkedMLOs: outcomesFor(r.text, module),
        moduleId: module.id,
        userAdded: true,
        fromDocument: true,
      });
    });
  return out;
}

const CORE_LIMIT = 6;

/** The document's readings first in each module; the generator's fill up to its usual number. */
export function placeReadings(
  readings: Json[],
  modules: Json[],
  sources: Json[],
  own: CourseContent | null
): Json[] {
  if (!own?.readings.length) return readings;
  const homes = byModule(own.readings, modules, (r) => r.text);
  const known = new Set(modules.map((m) => m.id));
  const out: Json[] = readings.filter((r) => !known.has(r.moduleId));
  for (const module of modules) {
    const written = readings.filter((r) => r.moduleId === module.id);
    const mine = (homes.get(module.id) || []).map((r, i) => {
      const source = sources.find(
        (s) => s.moduleId === module.id && plain(s.title) === plain(r.title)
      );
      return {
        id: `reading-doc-${module.id}-${i + 1}`,
        sourceId: source?.id,
        moduleId: module.id,
        // Where the document does not say which are essential, its order decides.
        category:
          r.essential === false || (r.essential === null && i >= CORE_LIMIT)
            ? 'supplementary'
            : 'core',
        title: r.title,
        authors: r.authors,
        year: r.year ?? undefined,
        citation: r.text,
        url: r.url || undefined,
        linkedMLOs: source?.linkedMLOs || outcomesFor(r.text, module),
        complianceBadges: { ...NO_BADGES },
        agiCompliant: false,
        userAdded: true,
        fromDocument: true,
      };
    });
    const titles = new Set(mine.map((r) => plain(r.title)));
    for (const category of ['core', 'supplementary']) {
      const ofDoc = mine.filter((r) => r.category === category);
      const ofAi = written.filter((r) => r.category === category);
      out.push(
        ...ofDoc,
        ...ofAi
          .filter((r) => !titles.has(plain(r.title)))
          .slice(0, Math.max(0, ofAi.length - ofDoc.length))
      );
    }
  }
  return out;
}

/** The document's terms and definitions, with the generator's for the terms it does not list. */
export async function placeTerms(
  terms: Json[],
  modules: Json[],
  own: CourseContent | null
): Promise<Json[]> {
  if (!own?.terms.length) return terms;
  const homes = byModule(own.terms, modules, (t) => `${t.term} ${t.definition}`);
  const written = new Map(terms.map((t) => [plain(t.term), t]));
  const mine = [...homes.entries()].flatMap(([moduleId, list]) =>
    list.map((t) => ({ ...t, moduleId, had: written.get(plain(t.term)) }))
  );
  const blank = mine.filter((t) => !t.definition && !t.had?.definition);
  const filled = blank.length
    ? await fill(
        'Define each glossary term of this course in 20 to 40 words, without using the term itself.',
        {
          terms: blank.map((t) => ({
            term: t.term,
            module: modules.find((m) => m.id === t.moduleId)?.title,
          })),
        },
        '{"terms":[{"term":"","definition":""}]}'
      )
    : {};
  const defined = new Map<string, string>(
    (filled.terms || []).map((t: Json) => [plain(t?.term), String(t?.definition || '')])
  );
  const taken = new Set(mine.map((t) => plain(t.term)));
  return [
    ...mine.map((t, i) => ({
      id: `term-doc-${i + 1}`,
      category: 'General',
      relatedTerms: [],
      synonyms: [],
      isAcronym: /^[A-Z]{2,6}$/.test(t.term),
      priority: 'must_include',
      usedInAssessment: false,
      ...(t.had || {}),
      term: t.term,
      definition: t.definition || t.had?.definition || defined.get(plain(t.term)) || '',
      sourceModules: [...new Set([...(t.had?.sourceModules || []), t.moduleId])],
      fromDocument: true,
      ...(t.definition ? {} : { completedByAi: ['definition'] }),
    })),
    ...terms.filter((t) => !taken.has(plain(t.term))),
  ].filter((t) => t.definition);
}

// --- Step 7 -----------------------------------------------------------------------------------

/** "Hazards identified correctly | 15" to its name and marks. */
const criterionOf = (line: string): { name: string; marks: number | null } => {
  const m = /^(.*?)[\s|:(–—-]+(\d+(?:\.\d+)?)\s*(?:marks?|points?|%)?\s*\)?\s*$/i.exec(line);
  return m && m[1].trim()
    ? { name: m[1].trim(), marks: Number(m[2]) }
    : { name: line, marks: null };
};

/** A module's assessments in the document: graded ones first, the heaviest of them leading. */
export function documentAssessments(
  own: CourseContent | null,
  modules: Json[],
  moduleId: string
): DocAssessment[] {
  if (!own) return [];
  const homes = byModule(
    own.assessments.filter((a) => !a.final),
    modules,
    (a) => `${a.title} ${a.brief} ${a.questions.map((q) => q.text).join(' ')}`
  );
  const size = (a: DocAssessment) =>
    a.weight ?? a.marks ?? a.questions.reduce((n, q) => n + (q.marks || 0), 0);
  return [...(homes.get(moduleId) || [])].sort(
    (a, b) => Number(b.graded) - Number(a.graded) || size(b) - size(a)
  );
}

/** One of the document's assessments as Step 7 stores it. */
export async function assessmentFromDocument(
  doc: DocAssessment,
  module: Json,
  id: string,
  ploIds: Set<string>
): Promise<Json> {
  const criteria = doc.criteria.map(criterionOf);
  const summed = doc.questions.length && doc.questions.every((q) => q.marks);
  const stated =
    doc.marks ?? (summed ? doc.questions.reduce((n, q) => n + Number(q.marks), 0) : null);
  const filled = await fill(
    `Complete this ${doc.graded ? 'graded assessment' : 'ungraded activity'} of the module "${module.title}".
Module outcomes:\n${outcomeLines(module)}
- "alignedMLOs": the outcomes it really gives evidence of, by id.
- "questions": one entry per question by "n". "answer" only where the record has none: for a question with options, the full text of the correct option; otherwise a model answer.
${
  doc.graded
    ? `- "maxMarks": ${stated ?? 'a sensible total'}. "points" of the questions${doc.questions.length ? ' sum to it' : ''}.
- "marking": one entry per ${criteria.length ? 'criterion of the record, in its order and with its marks where given' : 'component of the work'}; "marks" sum to maxMarks; "indicativeContent" says what a correct response contains; "levels" describes Excellent, Good, Satisfactory and Not yet demonstrated work for that criterion.`
    : '- No marks, grades or rubric: write "feedbackGuidance", "discussionPrompts" and "selfCheckCriteria".'
}`,
    { ...doc, module: module.title, questions: doc.questions.map((q, i) => ({ n: i + 1, ...q })) },
    `{"description":"one sentence","instructions":"","alignedMLOs":[""],"questions":[{"n":1,"answer":"","rationale":"","alignedMLO":"","bloomLevel":"","difficulty":"Easy|Medium|Hard"${doc.graded ? ',"points":0' : ''}}],${
      doc.graded
        ? '"maxMarks":0,"brief":{"context":"","task":"","deliverables":[""],"conditions":"","submissionFormat":""},"marking":[{"criterion":"","marks":0,"indicativeContent":"","levels":[{"level":"","descriptor":""}]}],"markerNotes":""'
        : '"feedbackGuidance":"","discussionPrompts":[""],"selfCheckCriteria":[""]'
    }}`
  );

  const mloIds = new Set((module.mlos || []).map((o: Json) => String(o.id)));
  const words = `${doc.title} ${doc.brief} ${doc.questions.map((q) => q.text).join(' ')}`;
  const aligned = texts(filled.alignedMLOs).filter((x) => mloIds.has(x));
  const alignedMLOs = aligned.length ? aligned : outcomesFor(words, module);
  const about = new Map<number, Json>((filled.questions || []).map((q: Json) => [Number(q?.n), q]));
  const done = new Set<string>();

  const questions = doc.questions.map((q, i) => {
    const more = about.get(i + 1) || {};
    const answer = q.answer || String(more.answer || '');
    const index = q.options.findIndex((o) => plain(o) === plain(answer));
    if (!q.answer && answer) done.add('answers');
    if (!q.explanation && more.rationale) done.add('explanations');
    if (doc.graded && !q.marks) done.add('question marks');
    return {
      questionNumber: i + 1,
      questionText: [q.scenario, q.text].filter(Boolean).join('\n\n'),
      questionType: q.options.length ? 'mcq' : 'short_answer',
      ...(q.options.length ? { options: q.options } : {}),
      correctAnswer: index >= 0 ? q.options[index] : answer,
      ...(index >= 0 ? { correctOptionIndex: index } : {}),
      ...(doc.graded ? { points: q.marks ?? positive(more.points) ?? 1 } : {}),
      alignedMLO: mloIds.has(String(more.alignedMLO)) ? more.alignedMLO : alignedMLOs[0] || null,
      bloomLevel: String(more.bloomLevel || '').toLowerCase(),
      difficulty: more.difficulty || 'Medium',
      rationale: q.explanation || String(more.rationale || ''),
    };
  });

  const weight = doc.weight ? `Weight stated in the course document: ${doc.weight}%.` : '';
  const time = doc.minutes ? `Time stated in the course document: ${doc.minutes} minutes.` : '';
  const assessment: Json = {
    id,
    moduleId: module.id,
    title: doc.title,
    assessmentType: doc.type || (questions.length ? 'Quiz' : 'Assignment'),
    purpose: doc.graded ? 'module_summative' : 'formative',
    graded: doc.graded,
    description: String(filled.description || doc.brief || doc.title),
    instructions: [doc.brief || String(filled.instructions || ''), weight, time]
      .filter(Boolean)
      .join('\n'),
    alignedMLOs,
    alignedPLOs: [],
    assessmentCriteria: criteria.map((c) => c.name),
    questions,
    ...(doc.weight ? { documentWeight: doc.weight } : {}),
    fromDocument: true,
  };
  assessment.alignedPLOs = derivePloAlignment(assessment, module, ploIds);

  if (doc.graded) {
    const points = questions.reduce((n, q: Json) => n + (q.points || 0), 0);
    const maxMarks = stated ?? (questions.length ? points : positive(filled.maxMarks) || 100);
    if (stated === null) done.add('total marks');
    const written: Json[] = Array.isArray(filled.marking) ? filled.marking : [];
    const named = criteria.length
      ? criteria.map((c, i) => ({ ...(written[i] || {}), criterion: c.name, marks: c.marks }))
      : written;
    const marks = shareOut(
      named.map((c) => positive(c.marks)),
      named.map((_, i) => positive(written[i]?.marks)),
      maxMarks
    );
    const brief = filled.brief || {};
    assessment.maxMarks = maxMarks;
    assessment.assessmentCriteria = named.map((c) => String(c.criterion || '')).filter(Boolean);
    assessment.studentBrief = {
      context: String(brief.context || ''),
      task: doc.brief || String(brief.task || ''),
      deliverables: texts(brief.deliverables),
      conditions: [weight, time, String(brief.conditions || '')].filter(Boolean).join(' '),
      submissionFormat: String(brief.submissionFormat || ''),
    };
    assessment.markingGuide = {
      totalMarks: maxMarks,
      markAllocation: named.map((c, i) => ({
        component: String(c.criterion || ''),
        marks: marks[i],
        indicativeContent: String(c.indicativeContent || ''),
      })),
      markerNotes: [doc.answerGuide, String(filled.markerNotes || '')].filter(Boolean).join('\n'),
    };
    assessment.rubric = named.map((c, i) => ({
      criterion: String(c.criterion || ''),
      maxMarks: marks[i],
      levels: (Array.isArray(c.levels) ? c.levels : []).map((l: Json) => ({
        level: String(l?.level || ''),
        descriptor: String(l?.descriptor || ''),
      })),
    }));
    if (written.length) done.add('marking guide').add('rubric');
    if (!doc.brief && brief.task) done.add('brief');
  } else {
    assessment.feedbackGuidance = String(filled.feedbackGuidance || doc.answerGuide || '');
    assessment.discussionPrompts = texts(filled.discussionPrompts);
    assessment.selfCheckCriteria = texts(filled.selfCheckCriteria);
    if (filled.feedbackGuidance) done.add('feedback guidance');
  }
  if (done.size) assessment.completedByAi = [...done];
  return assessment;
}

/**
 * Whole marks that sum to `total`. The document's own marks are kept when they sum to it or
 * leave room for the ones it does not give; otherwise the split follows them in proportion.
 */
export function shareOut(
  own: (number | null)[],
  other: (number | null)[],
  total: number
): number[] {
  if (!own.length) return [];
  if (own.every((m) => m) && own.reduce((n: number, m) => n + (m || 0), 0) === total)
    return own as number[];
  const gaps = own.flatMap((m, i) => (m ? [] : [i]));
  const room = total - own.reduce((n: number, m) => n + (m || 0), 0);
  if (gaps.length && gaps.length < own.length && room >= gaps.length) {
    const rest = shareOut(
      gaps.map(() => null),
      gaps.map((i) => other[i]),
      room
    );
    return own.map((m) => m || (rest.shift() as number));
  }
  const share = own.map((m, i) => m || other[i] || 1);
  const sum = share.reduce((n, m) => n + m, 0);
  const out = share.map((m) => Math.floor((m / sum) * total));
  for (let i = 0, left = total - out.reduce((n, m) => n + m, 0); left > 0; i += 1, left -= 1)
    out[i % out.length] += 1;
  return out;
}

const finals = (own: CourseContent | null): DocAssessment[] =>
  (own?.assessments || [])
    .filter((a) => a.final)
    .sort((a, b) => b.questions.length - a.questions.length);

/**
 * The document's final exam; a final project or portfolio is not one. An exam printed as
 * separate sections or papers is one exam with all their questions.
 */
export function finalExam(own: CourseContent | null): DocAssessment | undefined {
  const [main, ...others] = finals(own).filter(
    (a) => a.questions.length || /\b(exams?|examinations?|tests?)\b/i.test(`${a.title} ${a.type}`)
  );
  const more = others.filter((a) => a.questions.length);
  if (!main || !more.length) return main;
  const asked = new Set<string>();
  const questions = [main, ...more]
    .flatMap((a) => a.questions)
    .filter((q) => {
      const key = plain(`${q.scenario} ${q.text}`);
      return !asked.has(key) && !!asked.add(key);
    });
  // One part's total is not the whole exam's, unless every question says its own marks.
  return { ...main, questions, marks: questions.every((q) => q.marks) ? main.marks : null };
}

const examText = (a: DocAssessment): string =>
  [
    `Title: ${a.title}`,
    a.marks ? `Total marks: ${a.marks}` : '',
    a.weight ? `Weight: ${a.weight}%` : '',
    a.minutes ? `Time: ${a.minutes} minutes` : '',
    a.brief,
    ...a.criteria,
    ...a.questions.map((q, i) => `Question ${i + 1}: ${q.text}`),
  ]
    .filter(Boolean)
    .join('\n');

/** For the prompts that write the programme's final assessment. */
export function finalAssessmentBlock(own: CourseContent | null): string {
  const given = finals(own);
  return given.length
    ? `\nTHE INSTITUTION'S OWN FINAL ASSESSMENT, from its course document. Write this one: keep its title, parts, marks, time and conditions, and add only what it leaves out.\n${given.map(examText).join('\n\n')}\n`
    : '';
}

/**
 * A final exam in the document opens Step 13, as if the programme lead had added it, where the
 * assessment design does not already call for one.
 */
export function openExamFromDocument(workflow: Json): void {
  if (!finalExam(importedOf(workflow)) || step7SpecifiesExam(workflow)) return;
  workflow.step7.userPreferences = withExamAdded(workflow.step7.userPreferences, 'course document');
}

// --- Step 8 -----------------------------------------------------------------------------------

export function documentCases(
  own: CourseContent | null,
  modules: Json[],
  moduleId: string
): DocCase[] {
  if (!own?.cases.length) return [];
  return byModule(own.cases, modules, (c) => `${c.title} ${c.text}`).get(moduleId) || [];
}

/** One of the document's case studies as Step 8 stores it. */
export async function caseFromDocument(
  doc: DocCase,
  module: Json,
  caseNumber: number,
  tier: { tier: number; difficulty: string; level?: Json }
): Promise<Json> {
  const filled = await fill(
    `Complete this case study of the module "${module.title}" for its tutor. Do not add events to the case.
Module outcomes:\n${outcomeLines(module)}`,
    doc,
    '{"linkedMLOs":[""],"organisation":"as named in the case, or empty","protagonistName":"","protagonistRole":"","industryContext":"","assessmentHooks":{"keyFacts":["facts stated in the case"],"misconceptions":[""],"decisionPoints":[""],"terminology":[{"term":"","definition":""}]},"teachingNote":{"synopsis":"","learningObjectives":[""],"assignmentQuestions":[""],"sessionPlan":"","answerGuidance":"key points for each question"},"participationCriteria":"","suggestedTiming":"","estimatedDuration":"","learningApplication":"","prerequisiteKnowledge":""}'
  );
  const mloIds = new Set((module.mlos || []).map((o: Json) => String(o.id)));
  const aligned = texts(filled.linkedMLOs).filter((x) => mloIds.has(x));
  const note = filled.teachingNote || {};
  const { organisation, linkedMLOs, ...rest } = filled;
  void linkedMLOs;
  return {
    ...rest,
    id: `case-${module.id}-${caseNumber}`,
    moduleId: module.id,
    moduleTitle: module.title,
    title: doc.title || `Case study ${caseNumber}`,
    caseType: 'discussion',
    caseNumber,
    difficulty: tier.difficulty,
    tier: tier.tier,
    caseLevel: tier.level,
    scenario: doc.text || doc.title,
    wordCount: doc.text.split(/\s+/).filter(Boolean).length,
    brandName: String(organisation || ''),
    linkedModules: [module.id],
    linkedMLOs: aligned.length ? aligned : outcomesFor(`${doc.title} ${doc.text}`, module),
    linkedTopics: [],
    hasHooks: !!filled.assessmentHooks,
    exhibitList: [],
    discussionPrompts: doc.questions.length ? doc.questions : texts(note.assignmentQuestions),
    // The Word and PDF download prints a case's questions from here.
    questions: doc.questions,
    teachingNote: {
      ...note,
      assignmentQuestions: doc.questions.length ? doc.questions : texts(note.assignmentQuestions),
    },
    fromDocument: true,
    completedByAi: Object.keys(filled).length ? ['teaching note', 'assessment hooks'] : [],
  };
}

// --- Step 10 ----------------------------------------------------------------------------------

export function documentLessons(
  own: CourseContent | null,
  modules: Json[],
  moduleId: string
): DocLesson[] {
  if (!own?.lessons.length) return [];
  return (
    byModule(own.lessons, modules, (l) => `${l.title} ${l.objectives.join(' ')}`).get(moduleId) ||
    []
  );
}

/**
 * How many lessons the module gets: the document's own number where it plans at least half of
 * the module, else the usual number with the document's lessons first.
 */
export const documentLessonCount = (own: number, usual: number): number =>
  own * 2 >= usual ? own : usual;

/** What the lesson writer is told about the document's lessons of this module. */
export function documentLessonBlock(
  lessons: DocLesson[] | undefined,
  lessonNumber: number
): string {
  if (!lessons?.length) return '';
  const mine = lessons[lessonNumber - 1];
  if (!mine)
    return `THE INSTITUTION'S OWN LESSONS of this module are already written: ${lessons.map((l) => `"${l.title}"`).join('; ')}. Teach what they do not.\n\n`;
  return `THIS LESSON IS THE INSTITUTION'S OWN, from its course document. Write the rest of the plan around it: keep its title as "exactTopic", its objectives and its activities in their order, and add only what it leaves out.\n${JSON.stringify(mine, null, 1)}\n\n`;
}

const USES_AI = /\b(ai|artificial intelligence|chatgpt|copilot|gemini|claude)\b/i;

/**
 * The document's activities as the plan stores them, each with the teaching detail the model
 * wrote for that same activity (found by its words). Timed activities are the lesson. Where the
 * document leaves times out, its activities take their places in the written lesson, whose
 * opening and close stay; if one has no place there, they share the lesson's minutes instead.
 */
function lessonActivities(plan: Json, doc: DocLesson): Json[] {
  const written: Json[] = plan.activities || [];
  const free = new Set(written.keys());
  const places = doc.activities.map((a) => {
    const [best] = [...free]
      .map((i) => ({
        i,
        score: matchScore(`${a.title} ${a.text}`, {
          statement: `${written[i].title} ${written[i].description}`,
        } as Json),
      }))
      .sort((x, y) => y.score - x.score || x.i - y.i);
    if (!best || best.score < 2) return -1;
    free.delete(best.i);
    return best.i;
  });
  const stated = doc.activities.map((a) => a.minutes);
  const inPlace = stated.some((m) => !m) && places.every((i) => i >= 0);
  const room = (Number(plan.duration) || 0) - stated.reduce((n: number, m) => n + (m || 0), 0);
  const shared =
    stated.some((m) => !m) && room >= stated.filter((m) => !m).length
      ? shareOut(stated, [], Number(plan.duration))
      : stated;
  const mine = doc.activities.map((a, k) => {
    const base = written[places[k]] || {};
    const text = a.text || a.title;
    const ai = USES_AI.test(`${a.title} ${text}`);
    return {
      teachingMethod: '',
      resources: [],
      instructorActions: [],
      studentActions: [],
      ...base,
      activityId: base.activityId || `${plan.lessonId}-doc-${k + 1}`,
      type: base.type && (ai || base.type !== 'ai_activity') ? base.type : 'practice',
      involvesAI: ai,
      title: a.title || text.split(/[.:]/)[0].slice(0, 80),
      description: text,
      duration: (inPlace ? a.minutes || base.duration : shared[k]) ?? base.duration ?? 0,
      fromDocument: true,
    };
  });
  const all = inPlace
    ? written.map((w, i) => (places.includes(i) ? mine[places.indexOf(i)] : w))
    : mine;
  return all.map((a, i) => ({ ...a, sequenceOrder: i + 1 }));
}

/** The document's title, objectives and activities laid over the written lesson. */
export function restoreLesson(plan: Json, doc: DocLesson | undefined): Json {
  if (!doc) return plan;
  const activities = lessonActivities(plan, doc);
  return {
    ...plan,
    lessonTitle: doc.title,
    objectives: doc.objectives.length ? doc.objectives : plan.objectives,
    activities: activities.length ? activities : plan.activities,
    instructorNotes: {
      ...(plan.instructorNotes || {}),
      ...(doc.notes
        ? {
            pedagogicalGuidance: [doc.notes, plan.instructorNotes?.pedagogicalGuidance]
              .filter(Boolean)
              .join('\n\n'),
          }
        : {}),
    },
    fromDocument: true,
  };
}

// --- Step 13 ----------------------------------------------------------------------------------

/**
 * The document's own final exam as Step 13's sections, or null when it gives no questions (the
 * exam is then written from its description, finalAssessmentBlock). Every question is kept:
 * those with options and short ones in Section A, those with a scenario in B, long ones in C.
 */
export async function examFromDocument(workflow: Json): Promise<Json | null> {
  const exam = finalExam(importedOf(workflow));
  if (!exam?.questions.length) return null;
  const modules: Json[] = workflow.step4?.modules || [];
  const filled = await fill(
    `Complete the final exam of "${workflow.step1?.programTitle || 'this programme'}".
Module outcomes:\n${modules.map(outcomeLines).join('\n')}
"answer" only where the record has none: for a question with options, the full text of the correct option; otherwise a model answer. "marks" only where the record has none${exam.marks ? `; all marks together sum to ${exam.marks}` : ''}. "alignedMLOs": the outcomes the question really tests, by id.`,
    { ...exam, questions: exam.questions.map((q, i) => ({ n: i + 1, ...q })) },
    '{"purpose":"one or two sentences","permittedMaterials":"","questions":[{"n":1,"answer":"","rationale":"","marks":0,"alignedMLOs":[""],"bloomLevel":""}]}'
  );
  const about = new Map<number, Json>((filled.questions || []).map((q: Json) => [Number(q?.n), q]));
  const mloIds = new Set(modules.flatMap((m) => (m.mlos || []).map((o: Json) => String(o.id))));
  const own = exam.questions.map((q) => q.marks);
  const missing = own.some((m) => !m);
  const marks =
    missing && exam.marks
      ? shareOut(
          own,
          exam.questions.map((_, i) => positive(about.get(i + 1)?.marks)),
          exam.marks
        )
      : own.map((m, i) => m ?? positive(about.get(i + 1)?.marks) ?? 1);

  const sectionA: Json[] = [];
  const sectionB: Json[] = [];
  const sectionC: Json[] = [];
  exam.questions.forEach((q, i) => {
    const more = about.get(i + 1) || {};
    const answer = q.answer || String(more.answer || '');
    const linkedMLOs = texts(more.alignedMLOs).filter((x) => mloIds.has(x));
    const links = { linkedMLOs, linkedPLOs: plosOf(linkedMLOs, modules) };
    const byAi = !q.answer && answer ? { completedByAi: ['answer'] } : {};
    if (q.scenario) {
      let home = sectionB.find((s) => s.scenarioText === q.scenario);
      if (!home) {
        home = {
          scenarioId: `B${sectionB.length + 1}`,
          scenarioText: q.scenario,
          workplaceContext: '',
          questions: [],
          totalMarks: 0,
          fromDocument: true,
        };
        sectionB.push(home);
      }
      home.questions.push({
        questionId: `${home.scenarioId}.${home.questions.length + 1}`,
        questionText: [q.text, ...q.options.map((o, k) => `${'ABCDEFGH'[k]}) ${o}`)].join('\n'),
        marks: marks[i],
        modelAnswer: answer,
        ...links,
        ...byAi,
      });
      home.totalMarks += marks[i];
    } else if (!q.options.length && marks[i] >= 10) {
      sectionC.push({
        taskId: `C${sectionC.length + 1}`,
        taskDescription: q.text,
        instructions: [],
        marks: marks[i],
        modelAnswer: answer,
        assessmentCriteria: [],
        ...links,
        ...byAi,
        fromDocument: true,
      });
    } else {
      const index = q.options.findIndex((o) => plain(o) === plain(answer));
      sectionA.push({
        questionId: `A${sectionA.length + 1}`,
        type: q.options.length ? 'mcq' : 'short_answer',
        questionText: q.text,
        ...(q.options.length ? { options: q.options } : {}),
        correctAnswer: index >= 0 ? q.options[index] : answer,
        ...(index >= 0 ? { correctOptionIndex: index } : {}),
        marks: marks[i],
        rationale: q.explanation || String(more.rationale || answer),
        bloomLevel: String(more.bloomLevel || '').toLowerCase(),
        ...links,
        ...byAi,
        fromDocument: true,
      });
    }
  });
  return {
    minutes: exam.minutes,
    sectionA,
    sectionB,
    sectionC,
    overview: {
      examTitle: exam.title,
      credentialName: workflow.step1?.programTitle || '',
      examPurpose:
        [exam.brief, ...exam.criteria].filter(Boolean).join('\n') || String(filled.purpose || ''),
      totalWeighting: exam.weight ?? 100,
      deliveryModes: [workflow.step1?.delivery?.mode].filter(Boolean),
      permittedMaterials: String(filled.permittedMaterials || ''),
      fromDocument: true,
    },
  };
}

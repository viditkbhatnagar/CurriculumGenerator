/**
 * Everything in an uploaded course reaches the course (Athira, through Sumith, 23 December
 * 2026: the import "must take everything in the document"). The model's part is a reply recorded
 * from a real reading of fixtures/fullCourseDocument.md; it holds line numbers, so what is
 * checked here is that the text comes back as the document has it, and where each part lands.
 */
import * as fs from 'fs';
import * as path from 'path';

jest.mock('../services/openaiService', () => ({ openaiService: { generateContent: jest.fn() } }));
jest.mock('../models/ImportedCourse', () => ({ ImportedCourse: { findOne: jest.fn() } }));

import { openaiService } from '../services/openaiService';
import { importCourseDocument } from '../services/courseDocumentImport';
import {
  cleanContent,
  leftOver,
  readCourseContent,
  type CourseContent,
} from '../services/courseContent';
import * as place from '../services/courseContentPlacement';
import { applyAssessmentWeightings } from '../utils/assessmentWeighting';
import { LessonPlanService } from '../services/lessonPlanService';

const FIXTURES = path.join(__dirname, 'fixtures');
const document = fs.readFileSync(path.join(FIXTURES, 'fullCourseDocument.md'));
const replies = JSON.parse(
  fs.readFileSync(path.join(FIXTURES, 'fullCourseDocument.reply.json'), 'utf8')
);
const model = openaiService.generateContent as jest.Mock;

const mlo = (id: string, statement: string) => ({
  id,
  statement,
  bloomLevel: 'apply',
  linkedPLOs: ['PLO1'],
});
const modules = [
  {
    id: 'mod1',
    code: 'M01',
    title: 'Coffee and Counter Service',
    topics: ['Milk texturing'],
    mlos: [
      mlo('M01-LO1', 'Prepare espresso drinks to a written standard'),
      mlo('M01-LO2', 'Resolve a customer complaint at the counter'),
    ],
  },
  {
    id: 'mod2',
    code: 'M02',
    title: 'Food Safety and Stock',
    topics: ['Stock rotation and par levels'],
    mlos: [mlo('M02-LO1', 'Complete a hazard analysis for one menu item')],
  },
  {
    id: 'mod3',
    code: 'M03',
    title: 'Leading a Shift',
    topics: ['Running a pre-shift briefing'],
    mlos: [mlo('M03-LO1', 'Build a weekly rota within a labour budget')],
  },
];

let content: CourseContent;
let blueprint: Array<{ title: string }>;
beforeAll(async () => {
  model.mockImplementation(async (prompt: string) =>
    JSON.stringify(prompt.startsWith('MODULE LIST') ? replies.content : replies.structure)
  );
  const read = await importCourseDocument({ buffer: document, filename: 'course.md' });
  content = read.content;
  blueprint = read.blueprint;
});
beforeEach(() => model.mockReset().mockResolvedValue('{}'));

describe('reading the whole document', () => {
  it('misses no module, including one the course table leaves out', () => {
    expect(blueprint.map((m) => m.title)).toEqual(modules.map((m) => m.title));
  });

  it('takes every kind of content', () => {
    const counts = Object.fromEntries(Object.entries(content).map(([k, v]) => [k, v.length]));
    expect(counts).toMatchObject({
      aims: 2,
      entryRequirements: 1,
      careers: 2,
      competencies: 3,
      programmeOutcomes: 3,
      readings: 2,
      assessments: 3,
      cases: 1,
      terms: 3,
      lessons: 2,
    });
  });

  it('keeps a quiz with its options, and its answers from a separate key', () => {
    const quiz = content.assessments[0];
    expect(quiz.module).toBe('M01');
    expect(quiz.weight).toBe(10);
    expect(quiz.questions.map((q) => q.answer)).toEqual([
      '25 to 30 seconds',
      'Grind finer',
      'A cooked smell and large bubbles',
    ]);
    expect(quiz.questions[0].options).toHaveLength(4);
  });

  it('keeps what fits no step as a note, and loses no line', () => {
    const kept = JSON.stringify(content);
    expect(content.notes.map((n) => n.heading.split(' > ').pop())).toEqual(
      expect.arrayContaining(['Attendance Policy', 'Equipment Needed'])
    );
    for (const part of ['1,840 and labour cost 644', 'week 6', 'Harbour Street', 'closed shoes'])
      expect(kept).toContain(part);
  });

  it('keeps the text of a part the model could not sort', async () => {
    model.mockImplementation(async (prompt: string) => {
      if (prompt.startsWith('MODULE LIST')) throw new Error('timeout');
      return JSON.stringify(replies.structure);
    });
    const read = await importCourseDocument({ buffer: document, filename: 'course.md' });
    expect(read.course.flags.join(' ')).toMatch(/could not be sorted/);
    expect(JSON.stringify(read.content.notes)).toContain('Critical control point');
  });

  it('reads what the first reading passed over once more', async () => {
    const lesson = (title: number, from: number) => ({
      module: 'M01',
      title: `@${title}`,
      objectives: [`@${from}`],
      activities: [{ text: [`@${from + 1}`] }],
    });
    const blocks: any[] = [
      { kind: 'heading', level: 1, text: 'Module 1: Bread' },
      { kind: 'heading', level: 2, text: 'Lesson 1: Dough' },
      { kind: 'para', text: 'Mix a dough by weight' },
      { kind: 'para', text: 'Pairs weigh and mix one batch.' },
      { kind: 'heading', level: 2, text: 'Lesson 2: Proving' },
      { kind: 'para', text: 'Judge when a loaf has proved' },
      {
        kind: 'para',
        text: `Learners press each loaf and note the spring. ${'Repeat. '.repeat(90)}`,
      },
      { kind: 'heading', level: 1, text: 'Outcomes' },
      { kind: 'para', text: 'PLO1 \u2014 Bake a loaf' },
      { kind: 'para', text: 'Dough; Proving' },
      { kind: 'para', text: 'Module learning outcome addressed: M01-LO1 Weigh flour' },
    ];
    model.mockImplementation(async (prompt: string) =>
      JSON.stringify(
        prompt.includes('passed over')
          ? {
              lessons: [lesson(4, 5)],
              aims: ['@5'],
              assessments: [{ title: 'Self-check', questions: [{ text: '@6' }] }],
            }
          : {
              lessons: [
                lesson(1, 2),
                { module: 'M01', title: '@9', activities: [{ text: ['@8'] }] },
              ],
              programmeOutcomes: ['@8', 'Bake a loaf', '@10'],
            }
      )
    );
    const read = await readCourseContent(blocks, [{ code: 'M01', title: 'Bread' }]);
    expect(read.content.lessons.map((l) => [l.title, l.objectives[0]])).toEqual([
      ['Dough', 'Mix a dough by weight'],
      ['Proving', 'Judge when a loaf has proved'],
    ]);
    // The timetable row naming both lessons is not a third one.
    // Loose lines of the second reading are not taken for aims.
    expect(read.content.aims).toEqual([]);
    expect(read.content.assessments).toEqual([]);
    expect(read.content.programmeOutcomes).toEqual(['Bake a loaf']);
    const second = model.mock.calls.map((c) => String(c[0])).filter((t) => t.includes('passed'));
    expect(second).toHaveLength(1);
    expect(second[0]).toContain('[4] ## Lesson 2: Proving');
    expect(second[0]).not.toContain('Pairs weigh');
  });

  describe('short lines (Sumith, 23 December 2026)', () => {
    const para = (text: string): any => ({ kind: 'para', text });
    const row = (...cells: string[]): any => ({ kind: 'row', cells, isHeader: false });
    const blocks: any[] = [
      { kind: 'heading', level: 1, text: 'Module 1: Bread' }, // 0
      para('Fee: 500 AED'),
      { kind: 'heading', level: 2, text: 'Quiz 1' }, // 2
      para('Open book'),
      { kind: 'heading', level: 4, text: 'Pass mark: 40%', bold: true },
      para('What makes dough rise?'), // 5
      para('A) Salt'),
      para('B) Yeast'),
      para('Answer: B'),
      { kind: 'heading', level: 2, text: 'Quiz 2' }, // 9
      para('Open book'),
      para('What browns a crust?'), // 11
      para('A) Heat'),
      para('B) Steam'),
      para('Answer: A'),
      { kind: 'heading', level: 2, text: 'Answer key' }, // 15
      para('1. B 2. A 3. D'),
      { kind: 'heading', level: 2, text: 'Exam' }, // 17
      row('Mode', 'Closed book'),
      row('Resits', '2'),
      para('Quiz 1: What makes dough rise? Hand in by week 6'), // 20
      para('Module: M01: Bread'),
    ];
    const modules = [{ code: 'M01', title: 'Bread' }];
    const notes = async (reply: unknown) => {
      model.mockImplementation(async () => {
        if (!reply) throw new Error('timeout');
        return JSON.stringify(reply);
      });
      const { content: c, lines, read } = await readCourseContent(blocks, modules);
      return leftOver(lines, read, modules, c).flatMap((n) => n.text.split('\n'));
    };
    const quiz = (title: string, brief: string[], at: number, answer: Record<string, string>) => ({
      module: 'M01',
      title,
      brief,
      questions: [{ text: `@${at}`, options: [`@${at + 1}-${at + 2}`], ...answer }],
    });

    it('lists every one of them when the model fails', async () => {
      const texts = blocks.filter((b, i) => b.kind !== 'heading' || i === 4);
      expect(await notes(null)).toEqual(
        texts.slice(0, -1).map((b) => (b.kind === 'row' ? b.cells.join(' | ') : b.text))
      );
    });

    it('lists the ones the model did not place, and not the ones it did', async () => {
      const left = await notes({
        assessments: [
          quiz('Quiz 1', ['@3'], 5, { answer: 'B', answerAt: '@8' }),
          quiz('Quiz 2', [], 11, {}),
        ],
        // A key for three questions belongs to neither quiz.
        answerKeys: [{ module: 'M01', title: 'Final', answers: ['B', 'A', 'D'], at: '@16' }],
      });
      expect(left).toEqual([
        'Fee: 500 AED',
        'Pass mark: 40%',
        'Open book',
        'What browns a crust? Answer: A',
        '1. B 2. A 3. D',
        'Mode | Closed book',
        'Resits | 2',
        'Quiz 1: What makes dough rise? Hand in by week 6',
      ]);
    });
  });

  it('accepts from the browser only the fields it knows', () => {
    expect(cleanContent(JSON.parse(JSON.stringify(content)))).toEqual(content);
    expect(cleanContent({ terms: [{ term: 5, extra: 'x' }], aims: 'no' })).toMatchObject({
      terms: [{ module: '', term: '', definition: '' }],
      aims: [],
    });
  });
});

describe('placing it in the steps', () => {
  it('Step 1: the stated aims and entry requirements replace the written ones', () => {
    const step1 = place.placeFoundation({ programAims: ['AI'], executiveSummary: 'S' }, content);
    expect(step1.programAims).toEqual(content.aims);
    expect(step1).toMatchObject({ executiveSummary: 'S', entryRequirementsStated: true });
    expect(place.placeFoundation({ programAims: ['AI'] }, null)).toEqual({ programAims: ['AI'] });
  });

  it('Step 2: the document competencies come first and the total stays the same', async () => {
    const written = [1, 2, 3].map((n) => ({ id: `K${n}`, statement: `AI ${n}` }));
    const ksc = await place.placeCompetencies({ knowledgeItems: written }, content, {});
    expect(ksc.knowledgeItems.map((k: any) => k.statement)).toEqual([
      'the food safety hazards of a small kitchen',
      'AI 1',
      'AI 2',
    ]);
    expect(ksc.knowledgeItems.map((k: any) => k.id)).toEqual(['K1', 'K2', 'K3']);
  });

  it('Step 3: the document wording is put back on an outcome the model reworded', () => {
    const outcomes = place.restoreOutcomes(
      [
        { statement: 'Lead a team through change', bloomLevel: 'apply' },
        { statement: 'Apply food safety controls at each stage of service', bloomLevel: 'apply' },
        { statement: 'Plan a cafe shift within the labour budget', bloomLevel: 'create' },
        { statement: 'Evaluate weekly trading figures', bloomLevel: 'evaluate' },
      ],
      content
    );
    expect(outcomes.map((o) => o.statement)).toEqual([
      ...content.programmeOutcomes,
      'Lead a team through change',
    ]);
    expect(outcomes[0]).toMatchObject({ id: 'PLO1', bloomLevel: 'create', verb: 'Plan' });
  });

  it('Step 4: a topic the written module dropped is put back', () => {
    const [m] = place.restoreOutline(modules, [
      { code: 'M01', sourceTopics: ['Milk texturing', 'Handling complaints at the counter'] },
    ]);
    expect(m.topics).toEqual(['Milk texturing', 'Handling complaints at the counter']);
  });

  it('Step 4: a module outcome gets its own words back, and one left out is added', () => {
    const written = [
      {
        ...modules[0],
        linkedPLOs: ['PLO1'],
        mlos: [
          mlo('M01-LO1', 'Prepare espresso drinks to a written standard during routine service.'),
          mlo('M01-LO2', 'Describe how milk texture changes with temperature'),
        ],
      },
    ];
    const [m] = place.restoreOutline(written, [
      {
        code: 'M01',
        sourceOutcomes: [
          'Prepare espresso drinks to a written standard',
          'Understand milk texture',
          'Resolve a customer complaint at the counter',
        ],
      },
    ]);
    expect(m.mlos.map((o: any) => [o.id, o.statement])).toEqual([
      ['M01-LO1', 'Prepare espresso drinks to a written standard'],
      // "Understand" cannot be assessed, so the measurable wording stays.
      ['M01-LO2', 'Describe how milk texture changes with temperature'],
      ['M01-LO3', 'Resolve a customer complaint at the counter'],
    ]);
    expect(m.mlos[2].linkedPLOs).toEqual(['PLO1']);
    // Another verb for the same outcome is still a rewording.
    const [rota] = place.restoreOutline(
      [{ code: 'M03', mlos: [mlo('M03-LO1', 'Create a weekly rota within a labour budget')] }],
      [{ code: 'M03', sourceOutcomes: ['Build a weekly rota within a labour budget'] }]
    );
    expect(rota.mlos).toMatchObject([
      { statement: 'Build a weekly rota within a labour budget', verb: 'Build' },
    ]);
  });

  it('Steps 5 and 6: the document readings lead their own module', () => {
    const sources = place.placeSources(
      [{ id: 's1', moduleId: 'mod1', title: 'AI' }],
      modules,
      content
    );
    const readings = place.placeReadings(
      [{ id: 'r1', moduleId: 'mod1', category: 'core', title: 'AI' }],
      modules,
      sources,
      content
    );
    expect(sources).toHaveLength(3);
    expect(readings.map((r) => [r.moduleId, r.title])).toEqual([
      ['mod1', "The Professional Barista's Handbook"],
      ['mod2', 'Safer Food, Better Business for Caterers'],
    ]);
    expect(sources.map((s) => s.id)).toContain(readings[0].sourceId);
  });

  it('Step 9: the document definition wins and other terms stay', async () => {
    const terms = await place.placeTerms(
      [
        { term: 'par level', definition: 'AI definition', relatedTerms: ['Stock'] },
        { term: 'Rota', definition: 'AI' },
      ],
      modules,
      content
    );
    expect(terms.map((t) => t.term)).toEqual(
      expect.arrayContaining(['Par level', 'Extraction', 'Critical control point', 'Rota'])
    );
    expect(terms.find((t) => t.term === 'Par level')).toMatchObject({
      definition: 'the lowest quantity of a stock line you keep before reordering',
      relatedTerms: ['Stock'],
      sourceModules: ['mod2'],
    });
  });

  it('drops the content of a module that was removed, not of modules given new codes', () => {
    const lesson = (module: string) => ({ module, title: 'Milk texturing' });
    const homes = (codes: string[], mods: any[]) => [
      ...place.byModule(codes.map(lesson), mods, (l) => l.title).values(),
    ];
    expect(homes(['M01', 'M09'], modules).flat()).toHaveLength(1);
    expect(homes(['X1', 'X2'], modules).flat()).toHaveLength(2);
  });
});

describe('assessments, cases, lessons and the exam', () => {
  it('Step 7: marks, criteria and questions are the document’s even when the model fails', async () => {
    model.mockRejectedValue(new Error('timeout'));
    const [doc] = place.documentAssessments(content, modules, 'mod2');
    const a = await place.assessmentFromDocument(doc, modules[1], 'form-1', new Set(['PLO1']));
    expect(a).toMatchObject({ purpose: 'module_summative', maxMarks: 40, documentWeight: 40 });
    expect(a.markingGuide.markAllocation.map((c: any) => [c.component, c.marks])).toEqual([
      ['Hazards identified correctly', 15],
      ['Critical control points justified', 15],
      ['Clear monitoring record', 10],
    ]);
    expect(a.studentBrief.task).toContain('1,000-word hazard analysis');

    const [quiz] = place.documentAssessments(content, modules, 'mod1');
    const q = await place.assessmentFromDocument(quiz, modules[0], 'form-2', new Set());
    expect(q.questions[0]).toMatchObject({
      correctAnswer: '25 to 30 seconds',
      correctOptionIndex: 1,
      questionType: 'mcq',
    });
  });

  it('Step 7: marks always sum to the total', () => {
    expect(place.shareOut([15, 15, 10], [], 40)).toEqual([15, 15, 10]);
    expect(place.shareOut([null, null, null], [1, 1, 1], 100)).toEqual([34, 33, 33]);
    // The marks the document gives stay; only the gaps share what is left.
    expect(place.shareOut([10, null, null], [2, 5, 5], 30)).toEqual([10, 10, 10]);
    const module = [
      { moduleId: 'mod1', graded: true, maxMarks: 10, documentWeight: 25 },
      { moduleId: 'mod1', graded: true, maxMarks: 90, documentWeight: 75 },
    ];
    applyAssessmentWeightings(module, []);
    expect(module.map((a: any) => a.weighting)).toEqual([25, 75]);
  });

  it('Step 8: the case and its questions are word for word', async () => {
    const [doc] = place.documentCases(content, modules, 'mod2');
    const c = await place.caseFromDocument(doc, modules[1], 1, { tier: 4, difficulty: 'entry' });
    expect(c.scenario).toBe(content.cases[0].text);
    expect(c.discussionPrompts).toEqual(content.cases[0].questions);
  });

  it('Step 10: the lessons keep their order, minutes and activities', () => {
    const lessons = place.documentLessons(content, modules, 'mod1');
    const blocks = new LessonPlanService().calculateLessonBlocks(
      6,
      modules[0].mlos as any,
      4,
      modules[0].topics,
      lessons
    );
    expect(blocks.slice(0, 2).map((b) => b.duration)).toEqual([90, 60]);
    expect(place.documentLessonBlock(lessons, 1)).toContain('Dialling in the grinder');
    expect(place.documentLessonBlock(lessons, 3)).toContain('already written');
    const plan = place.restoreLesson(
      { lessonTitle: 'AI', activities: [], objectives: [] },
      lessons[0]
    );
    expect(plan.lessonTitle).toBe('Dialling in the grinder');
    expect(plan.activities.map((a: any) => a.duration)).toEqual([20, 50, 20]);
    expect([place.documentLessonCount(12, 14), place.documentLessonCount(2, 14)]).toEqual([12, 14]);
  });

  it('Step 10: an activity with no time keeps its place in the lesson, by its subject', () => {
    const doc: any = {
      module: 'M01',
      title: 'Milk',
      minutes: 60,
      objectives: [],
      notes: '',
      activities: [{ title: '', text: 'Each learner steams six jugs of milk', minutes: null }],
    };
    const written = [
      { activityId: 'a1', type: 'discussion', title: 'Opening', description: 'Aims', duration: 5 },
      {
        activityId: 'a2',
        type: 'ai_activity',
        title: 'Steaming',
        description: 'Learners steam jugs of milk',
        duration: 45,
        resources: ['Jugs'],
      },
      { activityId: 'a3', type: 'discussion', title: 'Close', description: 'Review', duration: 10 },
    ];
    const kept = place.restoreLesson({ lessonId: 'L', duration: 60, activities: written }, doc);
    expect(kept.activities.map((a: any) => [a.duration, !!a.fromDocument])).toEqual([
      [5, false],
      [45, true],
      [10, false],
    ]);
    expect(kept.activities[1]).toMatchObject({
      description: 'Each learner steams six jugs of milk',
      resources: ['Jugs'],
      // The document's activity uses no AI tool, whatever the model labelled it.
      type: 'practice',
      involvesAI: false,
    });
    // Nothing written for it: it takes the lesson's time, not a few borrowed minutes.
    const alone = place.restoreLesson(
      { lessonId: 'L', duration: 60, activities: [written[0]] },
      doc
    );
    expect(alone.activities.map((a: any) => a.duration)).toEqual([60]);
  });

  it('Step 13: the document exam is the exam, with its own marks and answers', async () => {
    const workflow: any = {
      step1: { programTitle: 'Café' },
      step4: { modules },
      step7: { userPreferences: { summativeFormat: 'mixed_format' } },
      __importedContent: content,
    };
    model.mockResolvedValue(
      JSON.stringify({
        questions: [{ n: 2, answer: 'Usage times lead time.', alignedMLOs: ['M02-LO1'] }],
      })
    );
    const exam = await place.examFromDocument(workflow);
    expect(exam.minutes).toBe(90);
    expect(exam.sectionA.map((q: any) => [q.type, q.marks, q.correctAnswer])).toEqual([
      ['mcq', 2, '63 degrees'],
      ['short_answer', 8, 'Usage times lead time.'],
    ]);
    expect(exam.sectionA[1]).toMatchObject({ completedByAi: ['answer'], linkedPLOs: ['PLO1'] });
    expect(exam.sectionC[0]).toMatchObject({ marks: 20 });
    expect(exam.sectionC[0].modelAnswer).toContain('35 per cent');

    // An exam printed as separate sections is one exam.
    const whole = content.assessments.find((x) => x.final)!;
    const [q1, ...rest] = whole.questions;
    const split: any = {
      ...content,
      assessments: [
        { ...whole, questions: rest },
        { ...whole, title: 'Section A', questions: [q1] },
      ],
    };
    expect(place.finalExam(split)!.questions).toHaveLength(whole.questions.length);

    place.openExamFromDocument(workflow);
    expect(workflow.step7.userPreferences.programmeExam).toBe('added');
    expect(place.finalAssessmentBlock(content)).toContain('Time: 90 minutes');
    expect(place.finalAssessmentBlock(null)).toBe('');
  });
});

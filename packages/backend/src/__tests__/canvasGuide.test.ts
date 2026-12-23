import { STEP_GUIDES, editGuide } from '../services/canvasGuide';
import {
  chatContent,
  contentForModules,
  itemsNamed,
  modulesNamed,
  namesOnly,
} from '../services/canvasContext';
import { STEP_FIELDS, applyStepEdit, contentWithin } from '../utils/stepEdit';

jest.mock('../services/loggingService', () => ({
  loggingService: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

/** One of everything the examples name, in the shapes the generator stores. */
const stored: Record<number, any> = {
  1: {
    programTitle: 'Old',
    programAims: ['Aim'],
    creditFramework: { credits: 60 },
    jobRoles: [{ title: 'Baker', description: 'Bakes', tasks: ['Mix'] }],
  },
  2: { competencyItems: [{ id: 'C4', statement: 'Old', description: 'Old' }] },
  3: { outcomes: [{ id: 'p1', code: 'PLO1', statement: 'Old' }] },
  4: {
    modules: [
      { id: 'mod1', title: 'Old', topics: ['Dough'], mlos: [{ code: 'M1-LO1', statement: 'Old' }] },
    ],
  },
  5: { sources: [{ id: 'src-1', linkedMLOs: [] }] },
  6: { readings: [{ id: 'read-1', specificChapters: 'Ch 1' }] },
  7: {
    formativeAssessments: [
      {
        id: 'form-1',
        title: 'Old',
        questions: [
          { questionNumber: 1, questionText: 'One' },
          { questionNumber: 2, questionText: 'Two' },
        ],
      },
    ],
    summativeAssessments: [{ id: 'sum-1', overview: 'Old' }],
    sampleQuestions: { mcq: [{ stem: 'Which flour is strongest?', rationale: 'Old' }] },
  },
  8: { caseStudies: [{ id: 'case-1', scenario: 'Old' }] },
  9: { terms: [{ id: 't1', term: 'ROI', definition: 'Old' }] },
  10: {
    moduleLessonPlans: [
      {
        moduleId: 'mod1',
        lessons: [{ lessonId: 'lesson-mod1-1', lessonTitle: 'Old', instructorNotes: {} }],
      },
    ],
  },
  13: {
    overview: { examTitle: 'Old' },
    accessibilityProvisions: 'Old',
    sectionA: [{ questionId: 'A1', questionText: 'Old', rationale: 'Old' }],
    sectionB: [
      {
        scenarioId: 'B1',
        scenarioText: 'Old',
        questions: [{ questionId: 'B1a', questionText: 'Old' }],
      },
    ],
    sectionC: [{ taskId: 'C1', taskDescription: 'Old' }],
  },
  14: { inputs: {}, generatedSections: { courseDescription: 'Old' } },
};

describe('what the assistant is told', () => {
  it('gives only examples that can be applied', () => {
    for (const [step, guide] of Object.entries(STEP_GUIDES)) {
      expect(STEP_FIELDS[Number(step)]).toBeDefined();
      for (const example of guide.examples) {
        // Regenerating, and lessons counted across the programme, are read by the route itself.
        if (example.action === 'regenerate') continue;
        const update = example.match?.globalLessonNumber
          ? { ...example, match: { lessonId: 'lesson-mod1-1' } }
          : example;
        const data = structuredClone(stored[Number(step)]);
        expect({ update, result: applyStepEdit(Number(step), data, update) }).toEqual({
          update,
          result: { kept: [] },
        });
      }
    }
  });

  it('names the fields that are stored, not the ones that never were', () => {
    const guide = editGuide([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14]);
    for (const field of [
      'formativeAssessments',
      'sampleQuestions',
      'questionText',
      'modelAnswer',
      'contactHoursPercent',
    ])
      expect(guide).toContain(field);
    for (const field of [
      'quizzes',
      'questionBank',
      'finalExam',
      'contactPercent,',
      'moduleReadingLists',
    ])
      expect(guide).not.toContain(field);
  });
});

describe('what the assistant is shown', () => {
  const modules = [
    { id: 'mod1', code: 'M1', title: 'Bread' },
    { id: 'mod10', code: 'M10', title: 'Pastry making' },
  ];
  const readings = (n: number) => ({
    readings: Array.from({ length: n }, (_, i) => ({
      id: `r${i}`,
      moduleId: i % 2 ? 'mod10' : 'mod1',
      title: `Reading ${i}`,
      whyThisReading: 'x'.repeat(200),
    })),
  });

  it('shows the whole step where it fits, not its first five items', () => {
    expect(chatContent(6, readings(40), modules, 'change reading 33')).toEqual(readings(40));
  });

  it('knows a module by code or title, and M1 from M10', () => {
    expect(modulesNamed(modules, 'Shorten M10 lessons').map((m) => m.id)).toEqual(['mod10']);
    expect(modulesNamed(modules, 'See M1-LO2').map((m) => m.id)).toEqual(['mod1']);
    expect(modulesNamed(modules, 'the pastry\nmaking module').map((m) => m.id)).toEqual(['mod10']);
  });

  it('narrows a large step to the modules named, else cuts long texts and marks each cut', () => {
    const big = readings(100);
    const narrowed = chatContent(6, big, modules, 'change M10', 20000);
    expect(narrowed.onlyModules).toEqual(['M10']);
    expect(narrowed.readings).toHaveLength(50);
    const cut = chatContent(6, big, modules, 'change something', 20000);
    expect(cut.readings).toHaveLength(100);
    expect(cut.readings[0].whyThisReading).toMatch(/… \[cut: 200 characters in all\]$/);
    // A text shown cut cannot be written back over the whole one.
    const back = { path: 'readings', match: { id: 'r0' }, changes: cut.readings[0] };
    expect(applyStepEdit(6, structuredClone(big), { ...back, action: 'update' })).toHaveProperty(
      'problem'
    );
  });

  it('finds the items a message names, on any step, and not those that only share a module', () => {
    const exam = {
      sectionA: [
        { questionId: 'A1', questionText: 'One' },
        { questionId: 'A12', questionText: 'Twelve' },
      ],
      sectionB: [{ scenarioId: 'B1', questions: [{ questionId: 'B1b', modelAnswer: 'In full' }] }],
    };
    expect(itemsNamed(13, exam, 'Shorten the model answer of B1b, not A12.')).toEqual([
      { step: 13, path: 'sectionA', item: exam.sectionA[1] },
      { step: 13, path: 'sectionB.questions', item: exam.sectionB[0].questions[0] },
    ]);
    const quizzes = [
      { title: 'Dough quiz', moduleCode: 'M1' },
      { title: 'Oven quiz', moduleCode: 'M1' },
    ];
    expect(itemsNamed(7, quizzes, 'In M1, reword question 2 of the “Dough quiz”')).toHaveLength(1);
  });

  it('lists the other steps by name, within a limit it states', () => {
    const index = namesOnly(6, readings(400), 5000);
    expect(JSON.stringify(index).length).toBeLessThan(5200);
    expect(index.readings.length + index.readingsNotShown).toBe(400);
    expect(contentWithin(6, readings(3), 1e6).cut).toBe(false);
  });

  it('keeps items that belong to no module when narrowing', () => {
    const content = {
      summativeAssessments: [
        { id: 's1', title: 'Final project' },
        { id: 's2', moduleId: 'mod1' },
      ],
    };
    expect(contentForModules(content, [modules[1]]).summativeAssessments).toEqual([
      { id: 's1', title: 'Final project' },
    ]);
  });
});

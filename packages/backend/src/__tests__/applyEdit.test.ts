/**
 * POST /:id/apply-edit, through the real route. Only sign-in, storage and logging are stubbed.
 *
 * Cases A to E are the ones Sumith reproduced on 23 December 2026: the chat answered "Applied
 * 1 of 1 change" while nothing the author could see had changed.
 */
import request from 'supertest';
import express from 'express';

jest.mock('../services/loggingService', () => ({
  loggingService: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../middleware/auth', () => {
  const pass = (req: any, _res: any, next: any) => {
    req.user = { id: 'u1', userId: 'u1', role: 'administrator' };
    next();
  };
  return new Proxy(
    { validateJWT: pass, loadUser: pass },
    { get: (t: any, k) => (k in t ? t[k] : k === '__esModule' ? true : () => pass) }
  );
});
// Its known type errors stop any test that loads it; only Step 5's rebuild is used here.
jest.mock('../services/workflowService', () => ({
  workflowService: { rebuildStep5InPlace: jest.fn() },
}));
jest.mock('../services/step10Store', () => ({
  ...jest.requireActual('../services/step10Store'),
  loadModulePlans: jest.fn(),
  saveModulePlan: jest.fn(),
  refreshAggregates: jest.fn(),
  renameStoredModule: jest.fn(),
}));

import applyEditRoutes from '../routes/applyEditRoutes';
import { CurriculumWorkflow } from '../models/CurriculumWorkflow';
import { loadModulePlans, saveModulePlan } from '../services/step10Store';

const app = express();
app.use(express.json());
app.use('/w', applyEditRoutes);

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

/** A small programme in the shapes the generator really stores. */
const programme = (): any => ({
  _id: '6b2b781d052158442900eded',
  step1: {
    programTitle: 'Diploma in Baking',
    programAims: ['Aim one', 'Aim two'],
    creditFramework: { system: 'uk_credits', credits: 60, totalHours: 600 },
    jobRoles: [
      { title: 'Baker', description: 'Bakes', tasks: ['Mix', 'Shape'] },
      { title: 'Pastry chef', description: 'Makes pastry', tasks: ['Roll'] },
    ],
  },
  step2: {
    knowledgeItems: [{ id: 'K1', statement: 'Flours', source: 'Book' }],
    skillItems: [],
    competencyItems: Array.from({ length: 12 }, (_, i) => ({
      id: `C${i + 1}`,
      statement: `Competency ${i + 1}`,
      importance: 'essential',
    })),
  },
  step4: {
    modules: [
      {
        id: 'mod1',
        code: 'M1',
        title: 'Bread',
        topics: ['Dough', 'Ovens'],
        mlos: [
          { id: 'M1-LO1', code: 'M1-LO1', statement: 'Bake bread' },
          { id: 'M1-LO10', code: 'M1-LO10', statement: 'Cost bread' },
        ],
      },
      { id: 'mod10', code: 'M10', title: 'Pastry', topics: ['Butter'], mlos: [] },
    ],
  },
  step6: {
    readings: [{ id: 'r1', moduleId: 'mod1', title: 'Old reading', specificChapters: 'Ch 1' }],
    moduleReadings: { mod1: [{ id: 'r1', moduleId: 'mod1', title: 'Old reading' }] },
  },
  step7: {
    formativeAssessments: [
      {
        id: 'f1',
        moduleId: 'mod1',
        title: 'Dough quiz',
        questions: [
          {
            questionNumber: 1,
            questionText: 'What is dough?',
            options: ['A', 'B'],
            rationale: 'r',
          },
          {
            questionNumber: 2,
            questionText: 'What is yeast?',
            options: ['A', 'B'],
            rationale: 's',
          },
        ],
      },
    ],
    summativeAssessments: [{ id: 's1', title: 'Final project', components: [] }],
    sampleQuestions: { mcq: [{ stem: 'Which flour?', options: ['x', 'y'], rationale: 'z' }] },
  },
  step8: {
    caseStudies: [
      { id: 'cs1', moduleId: 'mod1', title: 'Old case', caseType: 'practice', scenario: 'a b' },
    ],
    casesByType: { practice: [{ id: 'cs1', title: 'Old case' }] },
  },
  step9: {
    terms: [
      { id: 't1', term: 'Dough', definition: 'old', sourceModules: ['mod1'], category: 'Core' },
    ],
    moduleTermLists: [
      { moduleId: 'mod1', moduleTitle: 'Bread', terms: [{ id: 't1', definition: 'old' }] },
    ],
  },
  step10: { moduleLessonPlans: [{ moduleId: 'mod1' }] },
  step13: {
    overview: { examTitle: 'Exam', totalMarks: 30 },
    sectionA: Array.from({ length: 12 }, (_, i) => ({
      questionId: `A${i + 1}`,
      type: 'mcq',
      questionText: `Question ${i + 1}`,
      correctAnswer: 'A) yes',
      marks: 1,
      rationale: `Because ${i + 1}`,
    })),
    sectionB: [
      {
        scenarioId: 'B1',
        scenarioText: 'A bakery in Leeds',
        totalMarks: 15,
        questions: [
          { questionId: 'B1a', questionText: 'Old a', modelAnswer: 'Answer a', marks: 10 },
          { questionId: 'B1b', questionText: 'Old b', modelAnswer: 'Answer b', marks: 5 },
        ],
      },
    ],
    sectionC: [],
    markingScheme: { sectionA: [], sectionB: [{ scenarioId: 'B1', modelAnswers: [] }] },
  },
});

let doc: any;
let save: jest.Mock;

beforeEach(() => {
  save = jest.fn();
  doc = Object.assign(programme(), { markModified: jest.fn(), save });
  jest
    .spyOn(CurriculumWorkflow, 'findById')
    .mockImplementation((() => Promise.resolve(doc)) as any);
  (loadModulePlans as jest.Mock).mockResolvedValue([
    {
      moduleId: 'mod1',
      lessons: [
        {
          lessonId: 'l1',
          lessonNumber: 1,
          lessonTitle: 'Mixing',
          instructorNotes: { pedagogicalGuidance: 'old', pacingSuggestions: 'keep me' },
        },
      ],
    },
  ]);
  (saveModulePlan as jest.Mock).mockClear();
});
afterEach(() => jest.restoreAllMocks());

const send = async (stepNumber: number, updates: any[]) => {
  const res = await request(app)
    .post('/w/6b2b781d052158442900eded/apply-edit')
    .send({ stepNumber, newContent: { updates } });
  return res;
};

describe('the five cases Sumith reproduced', () => {
  it('A: refuses "quizzes", which Step 7 does not store, and saves no stray field', async () => {
    const res = await send(7, [
      {
        step: 7,
        path: 'quizzes',
        action: 'update',
        match: { id: 'f1' },
        changes: { title: 'New' },
      },
    ]);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/quizzes/);
    expect(doc.step7.quizzes).toBeUndefined();
    expect(save).not.toHaveBeenCalled();
  });

  it('B: lists a dotted path whose list does not exist instead of dropping it', async () => {
    const res = await send(7, [
      {
        step: 7,
        path: 'quizzes.questions',
        action: 'update',
        match: { quizId: 'f1' },
        changes: { stem: 'x' },
      },
      {
        step: 7,
        path: 'formativeAssessments',
        action: 'update',
        match: { id: 'f1' },
        changes: { title: 'New' },
      },
    ]);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ appliedCount: 1, rejectedCount: 1, totalUpdates: 2 });
    expect(res.body.message).toMatch(/1 of 2/);
    expect(res.body.rejected[0].reason).toMatch(/quizzes/);
  });

  it('C: sets a dotted path inside its object, not as a field named with a dot', async () => {
    const res = await send(1, [
      { step: 1, path: 'creditFramework.credits', action: 'set', value: 40 },
    ]);
    expect(res.body.appliedCount).toBe(1);
    expect(doc.step1.creditFramework).toEqual({
      system: 'uk_credits',
      credits: 40,
      totalHours: 600,
    });
    expect(Object.keys(doc.step1)).not.toContain('creditFramework.credits');
  });

  it("D: takes the prompt's own example: one aim, by index", async () => {
    const res = await send(1, [
      { step: 1, path: 'programAims', action: 'update', index: 0, value: 'New aim' },
    ]);
    expect(res.status).toBe(200);
    expect(doc.step1.programAims).toEqual(['New aim', 'Aim two']);
  });

  it('E: keeps the model answer and marks the assistant was not shown', async () => {
    const res = await send(13, [
      {
        step: 13,
        path: 'sectionB',
        action: 'update',
        match: { scenarioId: 'B1' },
        changes: {
          questions: [
            { questionId: 'B1a', questionText: 'New a' },
            { questionId: 'B1b', questionText: 'Old b' },
          ],
        },
      },
    ]);
    expect(res.body.appliedCount).toBe(1);
    expect(doc.step13.sectionB[0].questions).toEqual([
      { questionId: 'B1a', questionText: 'New a', modelAnswer: 'Answer a', marks: 10 },
      { questionId: 'B1b', questionText: 'Old b', modelAnswer: 'Answer b', marks: 5 },
    ]);
  });
});

describe('the item named is the item changed', () => {
  it('does not take A1 for A12, C1 for C12, or M1-LO1 for M1-LO10', async () => {
    await send(13, [
      {
        step: 13,
        path: 'sectionA',
        action: 'update',
        match: { questionId: 'A12' },
        changes: { questionText: 'Twelve' },
      },
    ]);
    expect(doc.step13.sectionA[11].questionText).toBe('Twelve');
    expect(doc.step13.sectionA[0].questionText).toBe('Question 1');

    await send(2, [
      {
        step: 2,
        path: 'competencyItems',
        action: 'update',
        match: { id: 'C12' },
        changes: { statement: 'Twelve' },
      },
    ]);
    expect(doc.step2.competencyItems[0].statement).toBe('Competency 1');
    expect(doc.step2.competencyItems[11].statement).toBe('Twelve');

    await send(4, [
      {
        step: 4,
        path: 'modules.mlos',
        action: 'update',
        match: { moduleId: 'mod1', code: 'M1-LO10' },
        changes: { statement: 'Ten' },
      },
    ]);
    expect(doc.step4.modules[0].mlos.map((m: any) => m.statement)).toEqual(['Bake bread', 'Ten']);
  });

  it('refuses a description that fits several items, and finds one that fits a single item', async () => {
    const vague = await send(7, [
      {
        step: 7,
        path: 'formativeAssessments.questions',
        action: 'update',
        match: { questionText: 'What is' },
        changes: { rationale: 'n' },
      },
    ]);
    expect(vague.status).toBe(400);
    expect(vague.body.error).toMatch(/2 items/);
    const clear = await send(7, [
      {
        step: 7,
        path: 'formativeAssessments.questions',
        action: 'update',
        match: { questionText: 'yeast' },
        changes: { rationale: 'n' },
      },
    ]);
    expect(clear.status).toBe(200);
    expect(doc.step7.formativeAssessments[0].questions[1].rationale).toBe('n');
  });
});

describe('the count matches what changed', () => {
  it('refuses a field the item does not have, and one the system works out itself', async () => {
    const res = await send(7, [
      {
        step: 7,
        path: 'formativeAssessments.questions',
        action: 'update',
        match: { questionNumber: 1 },
        changes: { stem: 'x' },
      },
      { step: 1, path: 'approvedAt', action: 'set', value: '2026-01-01' },
    ]);
    expect(res.status).toBe(400);
    expect(res.body.rejected).toHaveLength(2);
    expect(doc.step7.formativeAssessments[0].questions[0].stem).toBeUndefined();
    expect(doc.step1.approvedAt).toBeUndefined();
  });

  it('does not count a change to what is already stored', async () => {
    const res = await send(1, [
      { step: 1, path: 'programTitle', action: 'set', value: 'Diploma in Baking' },
    ]);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/already/);
  });

  it('refuses a value of the wrong kind', async () => {
    const res = await send(1, [{ step: 1, path: 'programAims', action: 'set', value: 'one aim' }]);
    expect(res.status).toBe(400);
    expect(doc.step1.programAims).toEqual(['Aim one', 'Aim two']);
  });

  it('answers for every update sent, whatever its shape', async () => {
    const res = await send(4, [
      {
        step: 4,
        path: 'modules',
        action: 'update',
        match: { id: 'mod1' },
        changes: { title: 'Breads' },
      },
      { step: 4, path: 'modules', action: 'rename' },
      { step: 10, path: 'moduleLessonPlans.lessons', action: 'rename' },
      {},
      null,
    ]);
    expect(res.status).toBe(200);
    expect(res.body.appliedCount).toBe(1);
    expect(res.body.rejected).toHaveLength(4);
    expect(res.body.message).toMatch(/1 of 5/);
  });
});

describe('lists inside an item', () => {
  it('keeps items left out of a rewritten list and says so; deletes one only when asked', async () => {
    const res = await send(1, [
      {
        step: 1,
        path: 'jobRoles',
        action: 'set',
        value: [{ title: 'Baker', description: 'Bakes daily' }],
      },
    ]);
    expect(doc.step1.jobRoles).toEqual([
      { title: 'Baker', description: 'Bakes daily', tasks: ['Mix', 'Shape'] },
      { title: 'Pastry chef', description: 'Makes pastry', tasks: ['Roll'] },
    ]);
    expect(res.body.message).toMatch(/Pastry chef/);
    await send(13, [
      {
        step: 13,
        path: 'sectionB.questions',
        action: 'delete',
        match: { scenarioId: 'B1', questionId: 'B1b' },
      },
    ]);
    expect(doc.step13.sectionB[0].questions.map((q: any) => q.questionId)).toEqual(['B1a']);
  });

  it('adds an item to the list of the module named', async () => {
    const res = await send(4, [
      {
        step: 4,
        path: 'modules.topics',
        action: 'add',
        match: { moduleId: 'mod10' },
        value: 'Lamination',
      },
      {
        step: 4,
        path: 'modules.mlos',
        action: 'add',
        match: { moduleId: 'mod10' },
        item: { code: 'M10-LO1', statement: 'Laminate' },
      },
    ]);
    expect(res.body.appliedCount).toBe(2);
    expect(doc.step4.modules[1].topics).toEqual(['Butter', 'Lamination']);
    expect(doc.step4.modules[1].mlos[0]).toMatchObject({ code: 'M10-LO1', statement: 'Laminate' });
    expect(doc.step4.modules[1].mlos[0].id).toBeTruthy();
  });

  it("changes one part of a lesson's notes and keeps the rest", async () => {
    const res = await send(10, [
      {
        step: 10,
        path: 'moduleLessonPlans.lessons',
        action: 'update',
        match: { lessonId: 'l1' },
        changes: { instructorNotes: { pedagogicalGuidance: 'new' } },
      },
    ]);
    expect(res.body.appliedCount).toBe(1);
    expect((saveModulePlan as jest.Mock).mock.calls[0][1].lessons[0].instructorNotes).toEqual({
      pedagogicalGuidance: 'new',
      pacingSuggestions: 'keep me',
    });
  });
});

describe('the second copies the screens and Word files read', () => {
  it('follow the edit', async () => {
    await send(6, [
      {
        step: 6,
        path: 'readings',
        action: 'update',
        match: { id: 'r1' },
        changes: { title: 'New reading' },
      },
    ]);
    expect(doc.step6.moduleReadings.mod1[0].title).toBe('New reading');

    await send(8, [
      {
        step: 8,
        path: 'caseStudies',
        action: 'update',
        match: { id: 'cs1' },
        changes: { title: 'New case', scenario: words(9) },
      },
    ]);
    expect(doc.step8.casesByType.practice[0].title).toBe('New case');
    expect(doc.step8.caseStudies[0].wordCount).toBe(9);

    await send(9, [
      {
        step: 9,
        path: 'terms',
        action: 'update',
        match: { term: 'Dough' },
        changes: { definition: 'new' },
      },
    ]);
    expect(doc.step9.moduleTermLists[0].terms[0].definition).toBe('new');

    await send(13, [
      {
        step: 13,
        path: 'sectionB.questions',
        action: 'update',
        match: { questionId: 'B1a' },
        changes: { modelAnswer: 'Better', marks: 12 },
      },
    ]);
    expect(doc.step13.markingScheme.sectionB[0].modelAnswers[0]).toMatchObject({
      modelAnswer: 'Better',
      marks: 12,
    });
    expect(doc.step13.sectionB[0].totalMarks).toBe(17);
    expect(doc.step13.overview.totalMarks).toBe(29);
  });
});

describe('programmes stored in older shapes', () => {
  const question = {
    step: 7,
    path: 'formativeAssessments.questions',
    action: 'update',
    match: { assessmentId: 'f1', questionNumber: 1 },
  };
  // The route puts a new object in place of the item it changes, so each is read when needed.
  const stored = () => doc.step7.formativeAssessments[0].questions[0];
  const reading = () => doc.step6.readings[0];
  const study = () => doc.step8.caseStudies[0];

  it('takes a new answer by its place where the answer is stored as a place, and keeps it a number', async () => {
    Object.assign(stored(), { options: ['Flour', 'Water', 'Salt'], correctAnswer: 0 });

    const byPlace = await send(7, [{ ...question, changes: { correctAnswer: 2 } }]);
    expect(byPlace.body.message).toBe('Applied 1 of 1 change.');
    expect(stored().correctAnswer).toBe(2);

    const byText = await send(7, [{ ...question, changes: { correctAnswer: 'Water' } }]);
    expect(byText.status).toBe(200);
    expect(stored().correctAnswer).toBe(1);
    expect(stored().correctOptionIndex).toBeUndefined();

    const beyond = await send(7, [{ ...question, changes: { correctAnswer: 3 } }]);
    expect(beyond.status).toBe(400);
    expect(beyond.body.error).toMatch(/not one of the question's options/);
    expect(stored().correctAnswer).toBe(1);

    // New options with the answer left alone: the place still names the correct one.
    await send(7, [{ ...question, changes: { options: ['Flour', 'Warm water', 'Salt'] } }]);
    expect(stored()).toMatchObject({ options: ['Flour', 'Warm water', 'Salt'], correctAnswer: 1 });
  });

  it('still refuses a number where the answer is stored as text', async () => {
    Object.assign(stored(), { options: ['Flour', 'Water', 'Salt'], correctAnswer: 'Flour' });
    const res = await send(7, [{ ...question, changes: { correctAnswer: 2 } }]);
    expect(res.status).toBe(400);
    expect(stored().correctAnswer).toBe('Flour');
  });

  it('keeps a text that is stored as a list a list', async () => {
    reading().focusAreas = ['Gluten', 'Hydration'];
    const focus = (focusAreas: unknown) =>
      send(6, [
        {
          step: 6,
          path: 'readings',
          action: 'update',
          match: { id: 'r1' },
          changes: { focusAreas },
        },
      ]);

    expect((await focus(['Gluten', 'Proving'])).status).toBe(200);
    expect(reading().focusAreas).toEqual(['Gluten', 'Proving']);
    expect((await focus('Proving only')).status).toBe(200);
    expect(reading().focusAreas).toEqual(['Proving only']);

    // Where it is stored as text, a list is still refused.
    reading().focusAreas = 'Gluten';
    expect((await focus(['Gluten', 'Proving'])).status).toBe(400);
    expect(reading().focusAreas).toBe('Gluten');
  });

  it('takes objects in a list of texts only where objects are stored', async () => {
    const objectives = (learningObjectives: unknown) =>
      send(8, [
        {
          step: 8,
          path: 'caseStudies',
          action: 'update',
          match: { id: 'cs1' },
          changes: { teachingNote: { learningObjectives } },
        },
      ]);

    study().teachingNote = { learningObjectives: ['Cost a loaf'] };
    expect((await objectives([{ objective: 'Price a loaf' }])).status).toBe(400);
    expect(study().teachingNote.learningObjectives).toEqual(['Cost a loaf']);

    study().teachingNote = { learningObjectives: [{ objective: 'Cost a loaf' }] };
    expect((await objectives([{ objective: 'Price a loaf' }])).status).toBe(200);
    expect(study().teachingNote.learningObjectives).toEqual([{ objective: 'Price a loaf' }]);
  });
});

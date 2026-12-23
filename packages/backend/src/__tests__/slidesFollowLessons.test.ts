/**
 * Slides belong to the lessons Step 10 holds now (Sumith's LMS import, 24 December 2026): five
 * fashion courses had slides of lessons since replaced, or lessons with no slides, and nothing said so.
 */
jest.mock('../services/loggingService', () => ({
  loggingService: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
const rowUpdate = jest.fn();
const workflowUpdate = jest.fn().mockResolvedValue({ matchedCount: 1 });
jest.mock('../models/ModuleLessonPlan', () => ({
  ModuleLessonPlan: {
    findOneAndUpdate: (...args: any[]) => ({ lean: async () => rowUpdate(...args) }),
    deleteMany: jest.fn(),
  },
}));
jest.mock('../models/CurriculumWorkflow', () => ({
  CurriculumWorkflow: {
    updateOne: (...args: any[]) => workflowUpdate(...args),
    findById: () => ({ select: () => ({ lean: async () => null }) }),
  },
}));
jest.mock('../services/contentAuditRunner', () => ({ auditSavedModule: async () => undefined }));

import { step11ValidationFromDecks } from '../services/deliverableValidation';
import { withSlides } from '../services/pptDeckStore';
import { staleIssues } from '../services/sourcesStaleness';
import { lessonsToCover, typedCheck } from '../services/step10Completion';
import { restoreStep10Snapshot, saveModulePlan } from '../services/step10Store';

const ID = '6b03c7994879122203949d5a';
const lesson = (n: number, extra = {}) => ({
  lessonId: `M1-L${n}`,
  lessonTitle: `Lesson ${n}`,
  objectives: [`Objective ${n}`],
  ...extra,
});
const plan = (...lessons: any[]) => ({ moduleId: 'm1', moduleCode: 'M1', lessons });
const marks = () => workflowUpdate.mock.calls.filter(([, u]) => u.$set?.['staleSteps.11']);

beforeEach(() => {
  rowUpdate.mockReset();
  workflowUpdate.mockClear();
});

describe('slides go out of date when their lessons change', () => {
  it('marks Step 11 when a lesson is renamed, re-aimed or added, and only if it holds the module', async () => {
    for (const next of [
      plan(lesson(1, { lessonTitle: 'Another topic' })),
      plan(lesson(1, { objectives: ['Another aim'] })),
      plan(lesson(1), lesson(2)),
    ]) {
      workflowUpdate.mockClear();
      rowUpdate.mockResolvedValue(plan(lesson(1)));
      await saveModulePlan(ID, next);
      expect(marks()).toHaveLength(1);
      expect(marks()[0][0]).toEqual({ _id: ID, 'step11.modulePPTDecks.moduleId': 'm1' });
    }
    expect(staleIssues({ 11: marks()[0][1].$set['staleSteps.11'] })[0]).toMatch(
      /^Step 11 is out of date: Step 10's lesson plans changed on/
    );
  });

  it('leaves Step 11 alone when only notes, timings or the order change', async () => {
    rowUpdate.mockResolvedValue(plan(lesson(1), lesson(2)));
    await saveModulePlan(ID, plan(lesson(2, { duration: 90 }), lesson(1, { instructorNotes: {} })));
    expect(marks()).toHaveLength(0);
  });

  it('marks it when an earlier version of the lessons is put back', async () => {
    rowUpdate.mockResolvedValue(plan(lesson(1)));
    await restoreStep10Snapshot(ID, { moduleLessonPlans: [plan(lesson(9))] });
    expect(marks()).toHaveLength(1);
  });
});

describe('every lesson has a slide deck', () => {
  const step10 = { moduleLessonPlans: [plan(lesson(1), lesson(2))] };
  const decks = (...ids: string[]) => ids.map((lessonId) => ({ lessonId, slideCount: 12 }));
  const passes = (d: any[], s10: any) =>
    step11ValidationFromDecks(d, lessonsToCover(s10)).allLessonsHavePPTs;

  it('is not met by a deck of a lesson that is no longer there', () => {
    expect(passes(decks('M1-L1', 'M1-L2'), step10)).toBe(true);
    expect(passes(decks('M1-L1', 'old-L2'), step10)).toBe(false);
    // Without the lesson bodies there is only the count to go by.
    const stubs = { moduleLessonPlans: [{ moduleId: 'm1', lessons: [], totalLessons: 2 }] };
    expect(lessonsToCover(stubs)).toBe(2);
    expect(passes(decks('M1-L1'), stubs)).toBe(false);
  });

  it('names the lessons without one in the full course', async () => {
    const full = await withSlides({
      _id: ID,
      step10,
      step11: { modulePPTDecks: [{ moduleCode: 'M1', pptDecks: decks('M1-L1', 'old-L2') }] },
    });
    expect(full.step11.lessonsWithoutSlides).toEqual([
      { moduleCode: 'M1', lessonId: 'M1-L2', lessonTitle: 'Lesson 2' },
    ]);
  });
});

describe('typedCheck', () => {
  const l = { lessonId: 'M04-L5', linkedMLOs: ['M04-LO2'] };

  it('gives an edited check the shape readers expect, in its own words', () => {
    expect(typedCheck('Learner presents three looks.', l, 0)).toEqual({
      checkId: 'M04-L5-check-1',
      type: 'discussion_question',
      question: 'Learner presents three looks.',
      linkedMLO: 'M04-LO2',
      duration: 8,
    });
    expect(
      typedCheck(
        {
          timing: '65-80 min',
          checkTitle: 'Stop-check',
          method: 'Tutor looks.',
          criteria: ['A', 'B'],
        },
        l,
        1
      )
    ).toMatchObject({
      checkId: 'M04-L5-check-2',
      type: 'discussion_question',
      question: 'Stop-check: Tutor looks.',
      explanation: 'A; B',
      duration: 15,
    });
  });

  it('leaves a check that has a type exactly as it is', () => {
    const check = { checkId: 'x', type: 'mcq', question: 'Q', duration: 3 };
    expect(typedCheck(check, l, 0)).toBe(check);
  });
});

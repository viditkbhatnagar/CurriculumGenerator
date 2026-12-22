import { caseLengthRepairNote, caseLengthValid, scenarioWords } from '../services/caseStudySpec';
import { fillShortAnswerModelAnswers } from '../services/summativeExamService';
import { lessonShareOfTopic, numberedTitle } from '../services/lessonPlanService';
import {
  applyRewrittenDefinitions,
  definitionRewritePrompt,
  definitionsOutOfRange,
} from '../services/glossaryValidation';
import { topUpReadings } from '../services/readingCuration';
import { MIN_READINGS } from '../services/readingRanges';
import { assessmentIdFor } from '../services/step7Validation';
import {
  slideFaults,
  slideTitleFrom,
  step11ValidationFromDecks,
} from '../services/deliverableValidation';

const words = (n: number) => Array(n).fill('word').join(' ');

// The faults found on the AI programme of December 2026 (report 17), fixed on 22 December so the
// hospital sample does not repeat them.
describe('fixes the sample needs', () => {
  it('a case of the wrong length gets a note that says so', () => {
    const range = { min: 500, max: 800 };
    expect(scenarioWords(words(300))).toBe(300);
    expect(caseLengthValid(300, range)).toBe(false);
    expect(caseLengthRepairNote(300, range)).toMatch(/300 words, which is too short/);
    expect(caseLengthRepairNote(300, range)).toMatch(/500 to 800 words/);
    expect(caseLengthRepairNote(1200, range)).toMatch(/too long/);
  });

  it('a definition outside 20-40 words is replaced only by one inside it', () => {
    const terms = [
      { term: 'Triage', definition: words(12) },
      { term: 'Discharge', definition: words(30) },
      { term: 'Empanelment', definition: words(55) },
    ];
    expect(definitionsOutOfRange(terms).map((t) => t.term)).toEqual(['Triage', 'Empanelment']);
    const { terms: fixed, replaced } = applyRewrittenDefinitions(terms, [
      { term: 'triage', definition: words(28) },
      { term: 'Empanelment', definition: words(60) }, // still too long: not taken
      { term: 'Discharge', definition: words(25) }, // was already in range: left alone
    ]);
    expect(replaced).toBe(1);
    expect(scenarioWords(fixed[0].definition)).toBe(28);
    expect(scenarioWords(fixed[1].definition)).toBe(30);
    expect(scenarioWords(fixed[2].definition)).toBe(55);
  });

  it("a short reading list is topped up from the module's unused sources, and no further", () => {
    const sources = Array.from({ length: 8 }, (_, i) => ({
      id: `s${i}`,
      moduleId: 'm1',
      title: `Source ${i}`,
      linkedMLOs: i === 7 ? ['M1-LO1', 'M1-LO2'] : [],
    }));
    const readings = sources.slice(0, 6).map((s) => ({ sourceId: s.id, category: 'core' }));
    const topped = topUpReadings(readings, sources, MIN_READINGS);
    expect(topped).toHaveLength(7);
    expect(topped[6]).toMatchObject({ sourceId: 's7', category: 'supplementary', addedBy: 'code' });
    expect(topped[6].title).toBe('Source 7');
    // Too few sources: stays short, nothing invented.
    expect(topUpReadings(readings.slice(0, 2), sources.slice(0, 4), MIN_READINGS)).toHaveLength(4);
    expect(topUpReadings(topped, sources, MIN_READINGS)).toBe(topped);
  });

  it('assessment ids are unique within a module and stable across regeneration', () => {
    const ids = [0, 1, 2].map((slot) => assessmentIdFor('mod-m01', slot));
    expect(new Set(ids).size).toBe(3);
    expect(ids[0]).toBe('form-mod-m01-001');
    expect(assessmentIdFor('mod-m01', 0, 1)).toBe('form-mod-m01-001-2');
    expect(assessmentIdFor('mod-m01', 1)).toBe(ids[1]);
  });

  it('a slide is never titled "Slide N", and untitled or note-less slides are counted', () => {
    expect(slideTitleFrom({ title: 'Bed occupancy' }, 'Lesson')).toBe('Bed occupancy');
    expect(
      slideTitleFrom({ content: ['Triage sorts patients by urgency. It is not a queue.'] }, 'L')
    ).toBe('Triage sorts patients by urgency');
    expect(
      slideTitleFrom({ title: 'Slide 12', steps: [{ title: 'Register the patient' }] }, 'L')
    ).toBe('Register the patient');
    expect(slideTitleFrom({}, 'Admissions and discharge')).toBe('Admissions and discharge');
    expect(slideTitleFrom({ content: [words(40)] }, 'L').length).toBeLessThanOrEqual(60);

    const good = { title: 'Bed occupancy', speakerNotes: 'Explain the ratio.' };
    expect(slideFaults([good, { title: 'Slide 3', speakerNotes: '' }])).toEqual({
      untitled: 1,
      withoutNotes: 1,
    });
    const deck = (slides: any[]) => ({ lessonId: 'L1', slideCount: slides.length, slides });
    expect(step11ValidationFromDecks([deck([good])], 1).allSlidesTitledWithNotes).toBe(true);
    expect(
      step11ValidationFromDecks([deck([good, { title: 'Costs', speakerNotes: '' }])], 1)
        .allSlidesTitledWithNotes
    ).toBe(false);
    // A deck stored without its slides was not checked.
    expect(step11ValidationFromDecks([{ lessonId: 'L1' }], 1).allSlidesTitledWithNotes).toBeNull();
  });
});

describe('definitionRewritePrompt', () => {
  it('quotes each definition with its own word count', () => {
    const prompt = definitionRewritePrompt([
      {
        term: 'Cost Containment',
        definition: 'Keeping hospital spending within the agreed budget.',
      },
    ]);
    expect(prompt).toContain('- Cost Containment [7 words]: Keeping hospital spending');
    expect(prompt).toContain('28 to 36 words');
    expect(prompt).toContain('20 to 40 words');
  });
});

describe('lesson titles when a topic is spread over several lessons', () => {
  it('says which part of its topic each lesson is, on the same spread as the assignment', () => {
    // 4 topics over 14 lessons: 4, 3, 4 and 3 lessons.
    const shares = Array.from({ length: 14 }, (_, i) => lessonShareOfTopic(i, 14, 4));
    expect(shares.map((s) => s.of)).toEqual([4, 4, 4, 4, 3, 3, 3, 4, 4, 4, 4, 3, 3, 3]);
    expect(shares.map((s) => s.part)).toEqual([1, 2, 3, 4, 1, 2, 3, 1, 2, 3, 4, 1, 2, 3]);
    expect(lessonShareOfTopic(2, 5, 5)).toEqual({ part: 1, of: 1 });
  });

  it('numbers a repeated topic instead of falling back to an outcome sentence', () => {
    const used = new Set(['Structure of Private Hospitals']);
    expect(numberedTitle('Structure of Private Hospitals', used)).toBe(
      'Structure of Private Hospitals (part 2)'
    );
    used.add('Structure of Private Hospitals (part 2)');
    expect(numberedTitle('Structure of Private Hospitals', used)).toBe(
      'Structure of Private Hospitals (part 3)'
    );
  });
});

describe('fillShortAnswerModelAnswers', () => {
  it('gives a short-answer question its rationale as the model answer, and nothing else', () => {
    const questions: any[] = [
      { type: 'short_answer', rationale: 'Access controls and encryption.' },
      { type: 'short_answer', correctAnswer: 'Stated answer.', rationale: 'Why.' },
      { type: 'mcq', rationale: 'Why B is right.' },
      { type: 'short_answer' },
    ];
    fillShortAnswerModelAnswers(questions);
    expect(questions.map((q) => q.correctAnswer)).toEqual([
      'Access controls and encryption.',
      'Stated answer.',
      undefined,
      undefined,
    ]);
  });
});

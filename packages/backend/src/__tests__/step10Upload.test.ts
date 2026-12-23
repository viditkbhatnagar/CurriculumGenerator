/**
 * An edited Step 10 Word file, read and applied to the stored lessons.
 *
 * The cases are the ones Sumith reproduced on real programmes on 23 December 2026: an upload
 * dropped edits to lesson objectives, linked outcomes, the case study and the independent
 * study readings without a word, and even an unedited file stored the "Slide deck…" and
 * "Case study: …" lines as readings.
 */
import { Document, Packer, Paragraph } from 'docx';
import { step10ImportService, ParsedLesson } from '../services/step10ImportService';
import {
  applyParsedLessonFields,
  codesIn,
  lessonUploadContext,
  partsLeftOut,
  printedModule,
  unreadLines,
} from '../services/step10Upload';
import { wordExportService } from '../services/wordExportService';

jest.mock('../services/loggingService', () => ({
  loggingService: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../services/openaiService', () => ({ openaiService: { generateContent: jest.fn() } }));

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** A lesson in the shapes the generator really stores, with what a print loses on the way. */
const lesson = (n: number): any => ({
  lessonId: `l${n}`,
  lessonNumber: n,
  lessonTitle: `Proving and shaping ${n}`,
  duration: 90,
  // Stored with a capital; the reader lower-cases what it reads.
  bloomLevel: 'Apply',
  linkedMLOs: ['M1-LO1'],
  linkedPLOs: ['PLO1', 'PLO2'],
  linkedKSCs: ['K1', 'S1'],
  objectives: ['Explain how dough proves', 'Shape a loaf by hand'],
  topicCoverage: {
    exactTopic: 'Proving',
    // Printed joined by "; ", so this one reads back as two.
    subtopics: ['First prove; second prove', 'Knocking back'],
    practicalActivity: 'Shape three loaves',
    studentEvidence: 'A shaped loaf',
  },
  activities: [
    {
      activityId: `a${n}1`,
      sequenceOrder: 1,
      title: 'Starter question',
      type: 'starter',
      duration: 10,
      // Printed as "-".
      description: '',
      teachingMethod: 'questioning',
      resources: ['whiteboard'],
      instructorActions: ['ask'],
      studentActions: ['answer'],
    },
    {
      activityId: `a${n}2`,
      sequenceOrder: 2,
      title: 'Shaping practice',
      type: 'practice',
      duration: 80,
      description: 'Learners shape loaves in pairs',
      teachingMethod: 'demonstration',
      resources: ['dough'],
      instructorActions: ['demonstrate'],
      studentActions: ['shape'],
    },
  ],
  materials: {
    pptDeckRef: `M1-L${n}-PPT`,
    caseFiles: ['case-1', 'case-2'],
    readingReferences: [
      { sourceId: 'src1', citation: 'Hamelman, J. (2013). Bread.', estimatedMinutes: 20 },
      // No minutes stored: printed as "(0 min)".
      { sourceId: 'src2', citation: 'A proving worksheet' },
    ],
  },
  instructorNotes: {
    pedagogicalGuidance: 'Keep it practical. Watch the proving time.',
    pacingSuggestions: 'Brisk',
    adaptationOptions: ['Smaller batches for a small class', 'Pair work for shaping'],
    commonMisconceptions: [],
    discussionPrompts: [],
  },
  caseStudyActivity: {
    caseStudyId: 'case-1',
    caseTitle: 'The village bakery',
    activityType: 'practice',
    // Not always a number in real programmes.
    duration: '60–75 minutes',
    learningPurpose: 'Apply proving times to a real bakery',
    linkedMLOs: ['M1-LO1'],
  },
  independentStudy: {
    coreReadings: [
      {
        sourceId: 'src1',
        citation: 'Hamelman, J. (2013). Bread.',
        estimatedMinutes: 60,
        complexityLevel: 'intermediate',
      },
    ],
    supplementaryReadings: [],
    estimatedEffort: 60,
  },
  independentActivity: {
    sourceMaterialMapping: 'Chapter 2',
    independentTask: 'Bake one loaf at home',
    // Printed as "-".
    aiPlatformSupport: '',
    studentEvidence: 'A photograph of the loaf',
  },
  formativeChecks: [],
});

const plan = (): any => ({
  moduleId: 'mod1',
  moduleCode: 'M1',
  moduleTitle: 'Bread',
  totalContactHours: 3,
  totalLessons: 2,
  lessons: [lesson(1), lesson(2)],
});

const programme = (): any => ({
  projectName: 'Baking',
  step1: { programTitle: 'Diploma in Baking' },
  step2: {
    knowledgeItems: [
      { id: 'K1', statement: 'Flours and their uses' },
      { id: 'K2', statement: 'How yeast works' },
    ],
    skillItems: [{ id: 'S1', statement: 'Shaping by hand' }],
    competencyItems: [],
  },
  step3: {
    outcomes: [
      { code: 'PLO1', statement: 'Bake to a commercial standard' },
      { code: 'PLO2', statement: 'Cost a product' },
    ],
  },
  step4: {
    modules: [
      {
        id: 'mod1',
        code: 'M1',
        title: 'Bread',
        description: 'Bread from flour to loaf.',
        selfStudyHours: 20,
        mlos: [
          { code: 'M1-LO1', statement: 'Explain how dough rises', bloomLevel: 'understand' },
          { code: 'M1-LO2', statement: 'Shape a loaf', bloomLevel: 'apply' },
        ],
        independentActivities: ['Read the chapter on yeast'],
        contactActivities: ['Lecture: ovens'],
      },
    ],
  },
  step8: {
    caseStudies: [
      { id: 'case-1', title: 'The village bakery' },
      // A title that holds the "; " the print separates titles with.
      { id: 'case-2', title: 'A sour start; a sweet end' },
    ],
  },
  step10: {},
  step11: { modulePPTDecks: [{ pptDecks: [{ deckId: 'M1-L1-PPT', lessonId: 'l1' }] }] },
});

/** The module as the export prints it, read by the reader of uploaded files. */
async function read(wf: any, module: any): Promise<ParsedLesson[]> {
  const buffer = await wordExportService.generateStepDocument(
    { ...wf, step10: { moduleLessonPlans: [module] } },
    10,
    { moduleScoped: true }
  );
  return (await step10ImportService.parseDocx(buffer)).modules.flatMap((m) => m.lessons);
}

/** Upload `edited` (the module as the author's file words it) onto the stored `module`. */
async function upload(wf: any, module: any, edited: any) {
  const print = await printedModule(wf, module);
  const file = await read(wf, edited);
  const notes: string[] = [];
  const stored = clone(module);
  file.forEach((pl, i) =>
    applyParsedLessonFields(stored.lessons[i], pl, {
      ...lessonUploadContext(wf, module),
      printed: print?.lessons[i],
      note: (text) => notes.push(text),
    })
  );
  return { stored, notes, print };
}

describe('the reader of an uploaded Step 10 file', () => {
  it('reads everything the export prints for a lesson today', async () => {
    const [first] = await read(programme(), plan());
    expect(first).toMatchObject({
      lessonNumber: 1,
      lessonTitle: 'Proving and shaping 1',
      duration: 90,
      bloomLevel: 'apply',
      objectives: ['Explain how dough proves', 'Shape a loaf by hand'],
      caseStudy: {
        caseTitle: 'The village bakery',
        activityType: 'practice',
        duration: '60–75 minutes',
        learningPurpose: 'Apply proving times to a real bakery',
      },
      independentStudy: {
        estimatedEffort: 60,
        coreReadings: ['Hamelman, J. (2013). Bread. (60 min, intermediate)'],
      },
    });
    expect(first.alignment?.mlo).toBe('M1-LO1 — Explain how dough rises');
    expect(first.alignment?.plo).toContain('PLO2 — Cost a product');
    expect(first.alignment?.ksc).toContain('S1 — Shaping by hand');
    expect(first.materials).toEqual([
      'Slide deck for this lesson (reference M1-L1-PPT)',
      'Case study: The village bakery; A sour start; a sweet end',
      'Reading: Hamelman, J. (2013). Bread. (20 min)',
      'Reading: A proving worksheet (0 min)',
    ]);
    // The case study block is not read into the adaptation options, as it was.
    expect(first.instructorNotes?.adaptationOptions).toEqual([
      'Smaller batches for a small class',
      'Pair work for shaping',
    ]);
    expect(first.activities).toHaveLength(2);
  });

  it('still reads the headings the export printed before September 2026', async () => {
    const doc = new Document({
      sections: [
        {
          children: [
            'M1: Bread',
            'Total Contact Hours: 1.5 | Total Lessons: 1',
            'Lesson 1: Proving',
            'Duration: 90 minutes | Bloom Level: apply',
            'MLOs: M1-LO1, M1-LO2 | PLOs: PLO1',
            'Learning Objectives:',
            '• Explain how dough proves',
            'Required Materials:',
            '• PPT Deck: M1-L1-PPT',
            '• Case Files: case-1, case-2',
            '• Reading: Hamelman, J. (2013). Bread. (20 min)',
          ].map((text) => new Paragraph(text)),
        },
      ],
    });
    const parsed = await step10ImportService.parseDocx(await Packer.toBuffer(doc));
    const [old] = parsed.modules[0].lessons;
    expect(old).toMatchObject({
      linkedMLOs: ['M1-LO1', 'M1-LO2'],
      linkedPLOs: ['PLO1'],
      objectives: ['Explain how dough proves'],
    });
    const live = lesson(1);
    applyParsedLessonFields(live, old, lessonUploadContext(programme(), plan()));
    expect(live.linkedMLOs).toEqual(['M1-LO1', 'M1-LO2']);
    expect(live.materials.caseFiles).toEqual(['case-1', 'case-2']);
    expect(live.materials.readingReferences).toEqual([
      { sourceId: 'src1', citation: 'Hamelman, J. (2013). Bread.', estimatedMinutes: 20 },
    ]);
  });

  it('keeps what follows the last lesson out of that lesson', async () => {
    const lessons = await read(programme(), plan());
    const last = lessons[lessons.length - 1];
    const all = JSON.stringify(last);
    // Printed after the lessons from Step 4, under "Independent Activities" and "Contact
    // Activities (Module Summary)".
    expect(all).not.toContain('Read the chapter on yeast');
    expect(all).not.toContain('Lecture: ovens');
  });

  it('reads the minutes out of an outline heading, not into the title', async () => {
    const doc = new Document({
      sections: [
        {
          children: [
            'M1: Bread',
            'Total Contact Hours: 1.5 | Total Lessons: 1',
            'Lesson 1: Proving (90 minutes)',
          ].map((text) => new Paragraph(text)),
        },
      ],
    });
    const parsed = await step10ImportService.parseDocx(await Packer.toBuffer(doc));
    expect(parsed.modules[0].lessons[0]).toMatchObject({ lessonTitle: 'Proving', duration: 90 });
  });
});

describe('an uploaded Step 10 file, applied', () => {
  it('saves nothing from an unedited download', async () => {
    const module = plan();
    const { stored, notes, print } = await upload(programme(), module, module);
    expect(print?.lessons).toHaveLength(2);
    expect(stored).toEqual(module);
    expect(notes).toEqual([]);
  });

  it('saves each edit, and nothing the author did not edit', async () => {
    const module = plan();
    const edited = clone(module);
    const l = edited.lessons[1];
    l.objectives[0] = 'Explain how dough proves, in the learner’s own words';
    l.bloomLevel = 'evaluate';
    l.linkedMLOs = ['M1-LO1', 'M1-LO2'];
    l.linkedPLOs = ['PLO2'];
    l.linkedKSCs = ['K1'];
    l.caseStudyActivity.caseTitle = 'The town bakery';
    l.caseStudyActivity.learningPurpose = 'Apply proving times to a larger bakery';
    l.independentStudy.coreReadings[0].citation = 'Hamelman, J. (2021). Bread, 3rd edition.';
    l.independentStudy.estimatedEffort = 75;
    l.materials.readingReferences[1].citation = 'A corrected proving worksheet';
    l.materials.caseFiles = ['case-2'];
    l.activities[1].description = 'Learners shape loaves on their own';
    l.topicCoverage.exactTopic = 'Proving and shaping';
    l.instructorNotes.adaptationOptions[1] = 'Work in threes for shaping';
    l.independentActivity.independentTask = 'Bake two loaves at home';

    const { stored, notes } = await upload(programme(), module, edited);
    const now = stored.lessons[1];
    expect(now.objectives).toEqual(l.objectives);
    expect(now.bloomLevel).toBe('evaluate');
    expect(now.linkedMLOs).toEqual(['M1-LO1', 'M1-LO2']);
    expect(now.linkedPLOs).toEqual(['PLO2']);
    expect(now.linkedKSCs).toEqual(['K1']);
    expect(now.caseStudyActivity).toEqual(l.caseStudyActivity);
    expect(now.independentStudy.estimatedEffort).toBe(75);
    expect(now.independentStudy.coreReadings).toEqual([
      {
        sourceId: '',
        citation: 'Hamelman, J. (2021). Bread, 3rd edition.',
        estimatedMinutes: 60,
        complexityLevel: 'intermediate',
      },
    ]);
    // The reading left as it was keeps its source; the slide deck and case study lines are
    // not readings.
    expect(now.materials.readingReferences).toEqual([
      { sourceId: 'src1', citation: 'Hamelman, J. (2013). Bread.', estimatedMinutes: 20 },
      { sourceId: '', citation: 'A corrected proving worksheet', estimatedMinutes: 0 },
    ]);
    expect(now.materials.caseFiles).toEqual(['case-2']);
    expect(now.materials.pptDeckRef).toBe('M1-L2-PPT');
    // The row left as it was is the stored activity, whole; the edited one keeps what the
    // file does not print.
    expect(now.activities[0]).toEqual(module.lessons[1].activities[0]);
    expect(now.activities[1]).toMatchObject({
      description: 'Learners shape loaves on their own',
      teachingMethod: 'demonstration',
      resources: ['dough'],
    });
    expect(now.topicCoverage).toEqual({ ...l.topicCoverage });
    expect(now.instructorNotes).toEqual(l.instructorNotes);
    expect(now.independentActivity).toEqual(l.independentActivity);
    expect(stored.lessons[0]).toEqual(module.lessons[0]);
    expect(notes).toEqual([]);
  });

  it('takes a case study by its title, and says when a name is not one', async () => {
    const wf = programme();
    const module = plan();
    const [, file] = await read(wf, module);
    const print = await printedModule(wf, module);
    const notes: string[] = [];
    const live = clone(module.lessons[1]);
    file.materials = [
      'Case study: A sour start; a sweet end; The village bakery; The lost recipe',
      ...(file.materials || []).filter((line) => /^Reading:/.test(line)),
    ];
    applyParsedLessonFields(live, file, {
      ...lessonUploadContext(wf, module),
      printed: print?.lessons[1],
      note: (text) => notes.push(text),
    });
    expect(live.materials.caseFiles).toEqual(['case-2', 'case-1', 'The lost recipe']);
    expect(live.materials.readingReferences).toEqual(module.lessons[1].materials.readingReferences);
    expect(notes.join(' ')).toMatch(/"The lost recipe" is not the title of a case study in Step 8/);
  });

  it('says what it does not take: worked-out hours, wording owned by other steps, unknown codes', async () => {
    const wf = programme();
    const module = plan();
    const print = await printedModule(wf, module);
    const [file] = await read(wf, module);
    const notes: string[] = [];
    const live = clone(module.lessons[0]);
    file.independentActivity!.independentHours = 99;
    file.alignment!.mlo = 'M1-LO1 — Explain how dough rises, and why';
    file.alignment!.plo =
      'PLO1 — Bake to a commercial standard PLO9 — An outcome that is not there';
    file.materials![0] = 'Slide deck for this lesson (reference SOMETHING-ELSE)';
    applyParsedLessonFields(live, file, {
      ...lessonUploadContext(wf, module),
      printed: print?.lessons[0],
      note: (text) => notes.push(text),
    });
    expect(live).toEqual({ ...module.lessons[0], linkedPLOs: ['PLO1'] });
    const told = notes.join('\n');
    expect(told).toMatch(/independent hours are worked out from the module's independent hours/);
    expect(told).toMatch(/name the same outcomes/);
    expect(told).toMatch(/cites PLO9, which is not a programme outcome in Step 3/);
    expect(told).toMatch(/slide deck reference is set when the deck is made in Step 11/);
  });

  it('does not add a case study block to a lesson that has none, and says so', async () => {
    const wf = programme();
    const module = plan();
    const [file] = await read(wf, module);
    delete module.lessons[0].caseStudyActivity;
    const print = await printedModule(wf, module);
    const notes: string[] = [];
    const live = clone(module.lessons[0]);
    applyParsedLessonFields(live, file, {
      ...lessonUploadContext(wf, module),
      printed: print?.lessons[0],
      note: (text) => notes.push(text),
    });
    expect(live).toEqual(module.lessons[0]);
    expect(notes.join(' ')).toMatch(/this lesson has no case study/);
  });

  it('names the parts a file leaves out, which are kept', async () => {
    const wf = programme();
    const module = plan();
    const [printed] = await read(wf, module);
    const cut = clone(module);
    cut.lessons[0].objectives = [];
    delete cut.lessons[0].caseStudyActivity;
    const [file] = await read(wf, cut);
    expect(partsLeftOut(file, printed)).toEqual([
      'objectives',
      'case study',
      'case study type and duration',
      'case study purpose',
    ]);
    const live = clone(module.lessons[0]);
    applyParsedLessonFields(live, file, { ...lessonUploadContext(wf, module), printed });
    expect(live).toEqual(module.lessons[0]);
  });

  it('knows which lines of the file are printed from other steps', async () => {
    const wf = programme();
    const module = plan();
    const print = await printedModule(wf, module);
    const elsewhere = programme();
    elsewhere.step4.modules[0].mlos[1].statement = 'Shape a loaf and a roll';
    const buffer = await wordExportService.generateStepDocument(
      { ...elsewhere, step10: { moduleLessonPlans: [module] } },
      10,
      { moduleScoped: true }
    );
    const [file] = (await step10ImportService.parseDocx(buffer)).modules;
    const asStored = new Set(print!.unread);
    const extra = unreadLines(file).filter((line) => !asStored.has(line));
    expect(extra.length).toBeGreaterThan(0);
    expect(extra.every((line) => line.includes('Shape a loaf and a roll'))).toBe(true);
  });
});

describe('the codes an outcome line links', () => {
  const known = ['M1-LO1', 'M1-LO2', 'PLO1'];
  it('are read whether Word kept the line breaks or not', () => {
    expect(codesIn('M1-LO1 — Explain how dough rises M1-LO2 — Shape a loaf', known)).toEqual([
      'M1-LO1',
      'M1-LO2',
    ]);
    expect(codesIn('M1-LO1, M1-LO2', known)).toEqual(['M1-LO1', 'M1-LO2']);
    expect(codesIn('M1-LO1 — Explain how dough rises M1-LO2', known)).toEqual(['M1-LO1', 'M1-LO2']);
  });
  it('do not include a code named inside the wording', () => {
    expect(codesIn('M1-LO1 — Builds on PLO1 in the bakery — and at home', known)).toEqual([
      'M1-LO1',
    ]);
  });
  it('include a code the programme does not hold when it stands as an entry', () => {
    expect(codesIn('M1-LO9 — Something new M1-LO1 — Explain', known)).toEqual(['M1-LO9', 'M1-LO1']);
  });
  it('are read from a "K1: wording" cell too', () => {
    expect(codesIn('K1: Flours and their uses S1: Shaping by hand', ['K1', 'S1'], 'colon')).toEqual(
      ['K1', 'S1']
    );
    expect(codesIn('-', ['K1'], 'colon')).toEqual([]);
  });
});

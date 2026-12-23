/**
 * An edited Step 4 Word file, read and merged into the stored modules.
 *
 * The cases are the ones Sumith reproduced on real programmes on 23 December 2026: every
 * upload rewrote every module from the file (an unedited one included), an edit to an
 * outcome's "Linked KSCs" cell was dropped without a word, and hours with a decimal were
 * reported as not readable.
 */
import { curriculumImportService, ParsedCurriculum } from '../services/curriculumImportService';
import {
  kscIds,
  kscLinksIn,
  mergeUploadedStep4,
  mergedActivities,
  printedStep4,
} from '../services/step4Upload';
import { wordExportService } from '../services/wordExportService';

jest.mock('../services/loggingService', () => ({
  loggingService: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../services/openaiService', () => ({ openaiService: { generateContent: jest.fn() } }));

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** A module in the shapes the generator really stores, with what a print loses on the way. */
const storedModule = (n: number): any => ({
  id: `mod${n}`,
  code: `M${n}`,
  moduleCode: `M${n}`,
  title: n === 1 ? 'Bread' : 'Pastry',
  description: `Module ${n} from flour to shelf.`,
  sequence: n,
  sequenceOrder: n,
  // Decimals, as real programmes hold.
  totalHours: 45,
  contactHours: 13.5,
  selfStudyHours: 31.5,
  independentHours: 31.5,
  credits: 5,
  isCore: true,
  prerequisites: [],
  mlos: [
    {
      id: `M${n}-LO1`,
      code: `M${n}-LO1`,
      outcomeNumber: 1,
      statement: 'Explain how dough rises',
      bloomLevel: 'understand',
      verb: 'explain',
      linkedPLOs: ['PLO1'],
      competencyLinks: ['K1', 'S1'],
      // Not printed: must survive an upload.
      assessmentCriteria: ['Names the gas', 'Names the yeast'],
    },
    {
      id: `M${n}-LO2`,
      code: `M${n}-LO2`,
      outcomeNumber: 2,
      statement: 'Shape a loaf by hand',
      bloomLevel: 'apply',
      verb: 'shape',
      linkedPLOs: ['PLO1', 'PLO2'],
      // Stored under another of the four names the export reads.
      linkedKSCs: ['S1'],
    },
  ],
  // Plain strings, as generated modules store them.
  topics: ['Flour and water', 'Proving', 'Baking'],
  // Stored as objects, printed as one line each.
  contactActivities: [
    { type: 'Lecture', title: 'Ovens and heat', hours: 2 },
    { type: 'Workshop', title: 'Shaping', hours: 3 },
  ],
  independentActivities: ['Read the chapter on yeast', 'Bake one loaf at home'],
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
    competencyItems: [{ id: 'C1', statement: 'Works to a production plan' }],
  },
  step3: {
    outcomes: [
      { code: 'PLO1', statement: 'Bake to a commercial standard' },
      { code: 'PLO2', statement: 'Cost a product' },
    ],
  },
  step4: { modules: [storedModule(1), storedModule(2)] },
});

/** Step 4 as the export prints it, read by the reader of uploaded files. */
async function read(wf: any): Promise<ParsedCurriculum> {
  const buffer = await wordExportService.generateStepDocument(wf, 4);
  return curriculumImportService.parseDocx(buffer);
}

/** Upload the step as `edit` rewords it onto the stored step. */
async function upload(edit: (wf: any) => void) {
  const wf = programme();
  const print = await printedStep4(wf);
  const worded = programme();
  edit(worded);
  const file = await read(worded);
  const stored = clone(wf.step4.modules);
  return { ...mergeUploadedStep4(stored, file, print, kscIds(wf.step2)), stored, print };
}

describe('the reader of an uploaded Step 4 file', () => {
  it('reads what the export prints for a module today, hours with decimals included', async () => {
    const parsed = await read(programme());
    expect(parsed.modules).toHaveLength(2);
    const [first] = parsed.modules;
    expect(first).toMatchObject({
      moduleCode: 'M1',
      title: 'Bread',
      description: 'Module 1 from flour to shelf.',
      totalHours: 45,
      contactHours: 13.5,
      independentHours: 31.5,
    });
    expect(first.mlos.map((m) => m.code)).toEqual(['M1-LO1', 'M1-LO2']);
    expect(first.mlos[0]).toMatchObject({
      statement: 'Explain how dough rises',
      bloomLevel: 'understand',
      linkedPLOs: ['PLO1'],
    });
    expect(first.mlos[0].linkedKSCs).toContain('K1');
    expect(first.mlos[0].linkedKSCs).toContain('S1');
    expect(first.topics.map((t) => t.title)).toEqual(['Flour and water', 'Proving', 'Baking']);
    expect(first.contactActivities).toHaveLength(2);
    expect(first.independentActivities).toEqual([
      'Read the chapter on yeast',
      'Bake one loaf at home',
    ]);
    expect(parsed.warnings.join(' ')).not.toMatch(/hours/i);
  });
});

describe('an uploaded Step 4 file, merged', () => {
  it('saves nothing from an unedited download', async () => {
    const { modules, summary, nothingChanged, stored, print } = await upload(() => undefined);
    expect(print?.modules).toHaveLength(2);
    expect(nothingChanged).toBe(true);
    expect(modules).toEqual(stored);
    expect(summary).toMatchObject({
      modulesAdded: 0,
      modulesUpdated: 0,
      modulesDeleted: 0,
      modulesUnchanged: 2,
      mlosAdded: 0,
      mlosUpdated: 0,
      mlosDeleted: 0,
      mlosUnchanged: 4,
    });
    expect(summary.warnings).toEqual([]);
  });

  it('saves each edit, and leaves the rest exactly as stored', async () => {
    const { modules, summary, nothingChanged, stored } = await upload((wf) => {
      const m = wf.step4.modules[1];
      m.title = 'Pastry and laminated dough';
      m.description = 'Pastry from butter to shelf.';
      m.mlos[0].statement = 'Explain how laminated dough rises';
      m.mlos[0].bloomLevel = 'analyze';
      m.mlos[0].linkedPLOs = ['PLO2'];
      m.mlos[0].competencyLinks = ['K2', 'C1'];
      m.mlos[1].linkedKSCs = [];
      m.topics = ['Flour and water', 'Laminating', 'Baking'];
      m.contactActivities[1] = { type: 'Workshop', title: 'Folding and turning', hours: 3 };
      m.independentActivities = ['Read the chapter on yeast'];
    });
    expect(nothingChanged).toBe(false);
    // The module the author did not touch is the stored object, whole.
    expect(modules[0]).toEqual(stored[0]);
    expect(summary).toMatchObject({ modulesUnchanged: 1, modulesUpdated: 1, mlosUpdated: 2 });

    const now = modules[1];
    expect(now.id).toBe('mod2');
    expect(now.title).toBe('Pastry and laminated dough');
    expect(now.description).toBe('Pastry from butter to shelf.');
    // Hours the author did not edit are the stored ones.
    expect(now).toMatchObject({ totalHours: 45, contactHours: 13.5, selfStudyHours: 31.5 });
    expect(now.mlos[0]).toMatchObject({
      id: 'M2-LO1',
      statement: 'Explain how laminated dough rises',
      bloomLevel: 'analyze',
      linkedPLOs: ['PLO2'],
      competencyLinks: ['K2', 'C1'],
      assessmentCriteria: ['Names the gas', 'Names the yeast'],
    });
    // Links cleared under the name this outcome stores them by.
    expect(now.mlos[1].linkedKSCs).toEqual([]);
    expect(now.mlos[1].competencyLinks).toBeUndefined();
    // Topics left as they were stay plain strings; the new one is the author's.
    expect(now.topics[0]).toBe('Flour and water');
    expect(now.topics[2]).toBe('Baking');
    expect(now.topics[1]).toMatchObject({ title: 'Laminating' });
    // The activity left as it was keeps the shape it is stored in.
    expect(now.contactActivities[0]).toEqual({
      type: 'Lecture',
      title: 'Ovens and heat',
      hours: 2,
    });
    expect(JSON.stringify(now.contactActivities[1])).toContain('Folding and turning');
    expect(now.independentActivities).toEqual(['Read the chapter on yeast']);
  });

  it('does not link a competency Step 2 does not hold, and says so', async () => {
    const wf = programme();
    const print = await printedStep4(wf);
    const file = await read(wf);
    file.modules[0].mlos[0].linkedKSCs = 'K1: Flours and their uses K9: Something not in Step 2';
    const { modules, summary } = mergeUploadedStep4(
      clone(wf.step4.modules),
      file,
      print,
      kscIds(wf.step2)
    );
    expect(modules[0].mlos[0].competencyLinks).toEqual(['K1']);
    expect(summary.warnings.join(' ')).toMatch(
      /M1-LO1 cites K9, which is not a knowledge, skill or competency in Step 2/
    );
  });

  it('says when a competency cell is reworded but names the same links', async () => {
    const wf = programme();
    const print = await printedStep4(wf);
    const file = await read(wf);
    file.modules[0].mlos[0].linkedKSCs = 'K1: Flours, and what each is for S1: Shaping by hand';
    const { modules, summary } = mergeUploadedStep4(
      clone(wf.step4.modules),
      file,
      print,
      kscIds(wf.step2)
    );
    expect(modules[0].mlos[0].competencyLinks).toEqual(['K1', 'S1']);
    expect(summary.warnings.join(' ')).toMatch(/names the same competencies/);
  });

  it('counts what the file adds and leaves out', async () => {
    const { modules, summary, nothingChanged } = await upload((wf) => {
      wf.step4.modules[0].mlos.pop();
      wf.step4.modules.pop();
      wf.step4.modules.push({ ...storedModule(3), id: 'mod3', title: 'Cakes' });
    });
    expect(nothingChanged).toBe(false);
    expect(modules.map((m: any) => m.code)).toEqual(['M1', 'M3']);
    expect(summary).toMatchObject({ modulesAdded: 1, modulesDeleted: 1, mlosDeleted: 1 });
    expect(modules[1].id).toMatch(/^mod-imported-/);
  });

  it('applies everything the file holds when the step cannot be printed to compare with', async () => {
    const wf = programme();
    const file = await read(wf);
    const { nothingChanged, summary } = mergeUploadedStep4(
      clone(wf.step4.modules),
      file,
      null,
      kscIds(wf.step2)
    );
    expect(nothingChanged).toBe(false);
    expect(summary.modulesUpdated).toBe(2);
  });
});

describe('the competency links a cell holds', () => {
  const known = ['K1', 'K2', 'S1'];
  it('are null when the cell names the links the outcome already has', () => {
    expect(kscLinksIn('S1: Shaping K1: Flours', known, ['K1', 'S1']).links).toBeNull();
  });
  it('are the ids the cell names, bare or with their wording', () => {
    expect(kscLinksIn('K2: How yeast works', known, ['K1']).links).toEqual(['K2']);
    expect(kscLinksIn('K1, K2', known, []).links).toEqual(['K1', 'K2']);
  });
  it('are none for "-"', () => {
    expect(kscLinksIn('-', known, ['K1'])).toEqual({ links: [], unknown: [], unread: false });
    expect(kscLinksIn('-', known, []).links).toBeNull();
  });
  it('leave out an id Step 2 does not hold, and name it', () => {
    expect(kscLinksIn('K1: Flours K7: Unknown', known, [])).toMatchObject({
      links: ['K1'],
      unknown: ['K7'],
    });
  });
  it('are not read from a cell that names no id', () => {
    expect(kscLinksIn('all of them', known, ['K1'])).toMatchObject({ links: null, unread: true });
  });
});

describe('the activities a file lists', () => {
  it('keep the stored activity a line prints, and take any other line as written', () => {
    const stored = [{ type: 'Lecture', title: 'Ovens', hours: 2 }, '', 'A visit to a bakery'];
    const printed = ['Lecture: Ovens (2h)', 'A visit to a bakery'];
    expect(mergedActivities(['A visit to a bakery', 'A tasting'], printed, stored)).toEqual([
      'A visit to a bakery',
      'A tasting',
    ]);
    expect(mergedActivities(['Lecture: Ovens (2h)'], printed, stored)).toEqual([
      { type: 'Lecture', title: 'Ovens', hours: 2 },
    ]);
  });
});

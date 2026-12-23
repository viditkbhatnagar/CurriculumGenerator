import {
  EDITED_FILE_MAX_CHARS,
  compareEditedFile,
  contentToCompare,
  editedFileProblem,
  editedFileRefusal,
  notInFile,
} from '../services/editedStepFile';
import { blocksToText } from '../services/courseDocumentBlocks';
import { blocksFromFile } from '../services/courseDocumentImport';
import { openaiService } from '../services/openaiService';
import { wordExportService } from '../services/wordExportService';

jest.mock('../services/loggingService', () => ({
  loggingService: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../services/openaiService', () => ({ openaiService: { generateContent: jest.fn() } }));
const ask = openaiService.generateContent as jest.Mock;
const reply = (body: unknown) => ask.mockResolvedValueOnce(JSON.stringify(body));

const workflow = () => ({
  _id: '6b2b781d052158442900eded',
  step4: { modules: [{ id: 'mod1', code: 'M1', title: 'Bread' }] },
  step5: {
    sources: Array.from({ length: 30 }, (_, i) => ({
      id: `s${i}`,
      title: `Source ${i}`,
      abstract: `About ${i}`,
    })),
  },
  step7: {
    formativeAssessments: [
      {
        id: 'f1',
        moduleId: 'mod1',
        title: 'Dough quiz',
        questions: [{ questionNumber: 1, questionText: 'What is dough?', rationale: 'Because' }],
      },
    ],
  },
  step9: { terms: [{ id: 't1', term: 'Dough', definition: `${'long '.repeat(60)}end` }] },
  step13: {
    sectionA: [{ questionId: 'A1', questionText: 'Q', rationale: 'The rationale' }],
    sectionB: [
      {
        scenarioId: 'B1',
        scenarioText: `${'word '.repeat(200)}last`,
        questions: [{ questionId: 'B1a', modelAnswer: 'The model answer' }],
      },
    ],
  },
  step14: {
    inputs: { semester: 'Spring' },
    generatedSections: { courseDescription: 'Old', moduleSyllabi: [{ x: 1 }] },
  },
});

describe('an edited copy of a step, uploaded as a file', () => {
  it('is taken at every step that has no upload of its own', () => {
    for (const step of [1, 2, 3, 5, 6, 7, 8, 9, 11, 12, 13, 14])
      expect(editedFileRefusal(step)).toBeNull();
    expect(editedFileRefusal(4)).toMatch(/own upload/);
    expect(editedFileRefusal(10)).toMatch(/own upload/);
    expect(editedFileRefusal(99)).toMatch(/does not take/);
  });

  it('refuses an empty file and one too long to compare, and never cuts one', () => {
    expect(editedFileProblem('  \n ')).toMatch(/No readable text/);
    expect(editedFileProblem('x'.repeat(EDITED_FILE_MAX_CHARS + 1))).toMatch(/characters/);
    expect(editedFileProblem('x'.repeat(EDITED_FILE_MAX_CHARS))).toBeNull();
  });
});

describe('what the file is compared with', () => {
  // The gaps Sumith listed on 23 December 2026, one by one.
  it.each([
    [5, ['Source 29', 'About 29']],
    [7, ['What is dough?', 'Because']],
    [9, ['long end']],
    [13, ['The rationale', 'The model answer', 'word last']],
    [14, ['Spring', 'Old']],
  ])('Step %i: everything stored, in full, and the whole file', async (step, texts) => {
    reply({ message: 'No difference', updates: [] });
    const file = `The edited copy ${'x'.repeat(5000)} END`;
    await compareEditedFile(workflow(), step as number, 'edited.docx', file);
    const [user] = ask.mock.calls[ask.mock.calls.length - 1];
    for (const text of texts as string[]) expect(user).toContain(text);
    expect(user.endsWith(file)).toBe(true);
    // Only this step: another step's content could be mistaken for a difference.
    if (step !== 7) expect(user).not.toContain('What is dough?');
  });

  it('points out the stored items the file no longer names, and not the lists it never prints', () => {
    const content = {
      terms: [
        { id: 't1', term: 'Dough' },
        { id: 't2', term: 'Social enterprise' },
      ],
      sampleQuestions: { mcq: [{ stem: 'Never printed' }] },
    };
    expect(notInFile(content, 'Glossary\nDough\nLength of stay')).toEqual([
      'terms: {"id":"t2","term":"Social enterprise"}',
    ]);
  });

  it('is told which lines differ from the system’s own print, and is not asked when none do', async () => {
    const stored: any = { ...workflow(), projectName: 'Baking', step1: { programTitle: 'Baking' } };
    const print = blocksToText(
      await blocksFromFile(await wordExportService.generateStepDocument(stored, 9), 'g.docx')
    );
    ask.mockClear();
    expect((await compareEditedFile(stored, 9, 'g.docx', print)).updates).toEqual([]);
    expect(ask).not.toHaveBeenCalled();

    reply({ message: '', updates: [] });
    await compareEditedFile(stored, 9, 'g.docx', print.replace(/end$/m, 'end, kneaded twice'));
    const [user] = ask.mock.calls[0];
    expect(user).toMatch(
      /Only in the file:\n.*end, kneaded twice\nOnly in the system's print:\n.*end\n/
    );
  });

  it('does not take a change of spacing for an edit', async () => {
    const definition = `${'long  '.repeat(60)}\nend`;
    reply({
      updates: [{ path: 'terms', action: 'update', match: { id: 't1' }, changes: { definition } }],
    });
    expect((await compareEditedFile(workflow(), 9, 'g.pdf', 'Dough')).updates).toEqual([]);
  });

  it('is narrowed to the modules the file names when the step is very large, or refused', () => {
    const modules = [
      { id: 'mod1', code: 'M1' },
      { id: 'mod2', code: 'M2' },
    ];
    const content = {
      readings: [1, 2].map((n) => ({ id: `r${n}`, moduleId: `mod${n}`, title: 'x'.repeat(500) })),
    };
    const narrowed: any = contentToCompare(content, modules, 'M2: Pastry', 800);
    expect(narrowed.content.readings.map((r: any) => r.id)).toEqual(['r2']);
    expect(contentToCompare(content, modules, 'M1 and M2', 800)).toHaveProperty('problem');
  });
});

describe('the differences offered', () => {
  it('are only those that can be applied; the rest are named with the reason', async () => {
    reply({
      message: 'Two changes found.',
      updates: [
        {
          path: 'terms',
          action: 'update',
          match: { term: 'Dough' },
          changes: { definition: 'New' },
        },
        {
          path: 'terms',
          action: 'update',
          match: { term: 'Yeast' },
          changes: { definition: 'New' },
        },
        {
          path: 'terms',
          action: 'update',
          match: { term: 'Dough' },
          changes: { definition: 'New' },
        },
        {
          step: 4,
          path: 'modules',
          action: 'update',
          match: { id: 'mod1' },
          changes: { title: 'B' },
        },
      ],
    });
    const before = workflow();
    const result = await compareEditedFile(before, 9, 'g.docx', 'Dough: New');
    expect(before).toEqual(workflow());
    expect(result.updates).toHaveLength(1);
    expect(result.updates[0]).toMatchObject({ step: 9, match: { term: 'Dough' } });
    expect(result.message).toMatch(/2 difference\(s\) could not be placed/);
    expect(result.message).toMatch(/Yeast/);
    expect(result.message).toMatch(/Step 4/);
  });

  it('fail plainly when the reply is cut short', async () => {
    ask.mockResolvedValueOnce('{"message": "Half');
    await expect(compareEditedFile(workflow(), 9, 'g.docx', 'x')).rejects.toThrow(/not come back/);
  });
});

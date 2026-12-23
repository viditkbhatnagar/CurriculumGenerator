import {
  EDITED_FILE_MAX_CHARS,
  compareEditedFile,
  contentToCompare,
  editedFileProblem,
  editedFileRefusal,
  linesThatDiffer,
  notInFile,
  partsThatDiffer,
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

  it('refuses an empty file', () => {
    expect(editedFileProblem('  \n ')).toMatch(/No readable text/);
    expect(editedFileProblem('x'.repeat(EDITED_FILE_MAX_CHARS))).toBeNull();
  });

  it('refuses a file too long to show whole that is not a copy of the download, and never cuts one', async () => {
    const own = `${'A document of my own. '.repeat(EDITED_FILE_MAX_CHARS / 20)}`;
    ask.mockClear();
    await expect(compareEditedFile(workflow(), 9, 'own.docx', own)).rejects.toThrow(
      /characters; up to .* unless it is an edited copy/
    );
    expect(ask).not.toHaveBeenCalled();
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

  it('takes a correction of punctuation or capitals alone for an edit', async () => {
    const stored: any = { ...workflow(), projectName: 'Baking', step1: { programTitle: 'Baking' } };
    const print = blocksToText(
      await blocksFromFile(await wordExportService.generateStepDocument(stored, 9), 'g.docx')
    );
    expect(linesThatDiffer(print, print.replace(/long  +long/g, 'long long'))).toEqual({
      gone: [],
      fresh: [],
      partial: false,
    });
    const corrected = print.replace(/long end$/m, 'long, End.');
    expect(corrected).not.toBe(print);
    expect(linesThatDiffer(print, corrected)).toMatchObject({
      fresh: [expect.stringMatching(/long, End\.$/)],
      gone: [expect.stringMatching(/long end$/)],
    });

    ask.mockClear();
    reply({ message: '', updates: [] });
    const result = await compareEditedFile(stored, 9, 'g.docx', corrected);
    expect(result.message).not.toMatch(/same as the stored step/);
    expect(ask.mock.calls[0][0]).toMatch(/Only in the file:\n.*long, End\.\n/);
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

describe('a file too long to show whole', () => {
  // A glossary whose download is longer than one comparison can show and whose stored
  // content is larger than one can be sent: Step 7 in 11 of 26 real programmes, Step 12 in
  // 12 of 15 (Sumith, 23 December 2026).
  const big = (): any => ({
    _id: '6b2b781d052158442900eded',
    projectName: 'Baking',
    step1: { programTitle: 'Baking' },
    step4: { modules: [{ id: 'mod1', code: 'M1', title: 'Bread' }] },
    step9: {
      terms: Array.from({ length: 1100 }, (_, i) => ({
        id: `t${i}`,
        term: `Term ${i}`,
        definition: `Definition number ${i} ${'of some length '.repeat(22)}closing ${i}`,
      })),
    },
  });
  const printOf = async (stored: unknown) =>
    blocksToText(
      await blocksFromFile(await wordExportService.generateStepDocument(stored as any, 9), 'g.docx')
    );

  it('is shown by its differing lines, the lines around them and their headings', () => {
    const letters = (letter: string) =>
      Array.from({ length: 9 }, (_, i) => `${letter} line ${i + 1}`);
    const print = ['# Module 1', '## Lesson 1', ...letters('first'), '# Module 2', '## Lesson 2']
      .concat(letters('second'))
      .join('\n');
    const parts = partsThatDiffer(print, print.replace('second line 5', 'second line 5, edited'));
    expect(parts).toEqual({
      file: [
        '# Module 2',
        '## Lesson 2',
        '[…]',
        'second line 2',
        'second line 3',
        'second line 4',
        'second line 5, edited',
        'second line 6',
        'second line 7',
        'second line 8',
      ].join('\n'),
      print: [
        '# Module 2',
        '## Lesson 2',
        '[…]',
        'second line 2',
        'second line 3',
        'second line 4',
        'second line 5',
        'second line 6',
        'second line 7',
        'second line 8',
      ].join('\n'),
      differing: 2,
    });
    expect(partsThatDiffer(print, 'A document\nof my own\nfrom start to finish')).toBeNull();
  });

  it('keeps the stored items the differing parts print, whatever module they belong to', () => {
    const content = {
      terms: [1, 2, 3].map((n) => ({
        id: `t${n}`,
        term: `Term ${n}`,
        definition: `${'filling '.repeat(50)}the definition that closes entry number ${n}`,
      })),
    };
    const parts = `#### Term 2\n${content.terms[1].definition}, edited\n${content.terms[1].definition}`;
    const narrowed: any = contentToCompare(
      content,
      [{ id: 'mod1', code: 'M1' }],
      parts,
      800,
      parts
    );
    expect(narrowed.content.terms.map((t: any) => t.id)).toEqual(['t2']);
  });

  it('is compared by those parts when it is an edited copy of the download', async () => {
    const stored = big();
    const print = await printOf(stored);
    expect(print.length).toBeGreaterThan(EDITED_FILE_MAX_CHARS);

    // The download itself, however long, is the same as the stored step.
    ask.mockClear();
    expect((await compareEditedFile(stored, 9, 'g.docx', print)).message).toMatch(
      /same as the stored step/
    );
    expect(ask).not.toHaveBeenCalled();

    const definition = `${stored.step9.terms[777].definition}, kneaded twice`;
    const edited = print.replace(/closing 777$/m, 'closing 777, kneaded twice');
    expect(edited).not.toBe(print);
    reply({
      message: 'One definition differs.',
      updates: [
        { path: 'terms', action: 'update', match: { id: 't777' }, changes: { definition } },
      ],
    });
    const result = await compareEditedFile(stored, 9, 'g.docx', edited);
    const [user] = ask.mock.calls[0];
    expect(user).toContain('is too long to show whole');
    expect(user).toContain('#### Term 777');
    expect(user).toContain('closing 777, kneaded twice');
    // The stored part holds the item the edit is in, and is said to be a part.
    expect(user).toContain('only the modules and the items the differing parts fall in');
    expect(user).toContain('"id":"t777"');
    expect(user).not.toContain('"id":"t5"');
    expect(user.length).toBeLessThan(EDITED_FILE_MAX_CHARS);
    // The change is tried on the whole stored step, not on the part shown.
    expect(result.updates).toHaveLength(1);
  });

  it('is refused, not cut, when it differs from the download in too many places', async () => {
    const stored = big();
    const print = await printOf(stored);
    ask.mockClear();
    await expect(
      compareEditedFile(stored, 9, 'g.docx', print.replace(/closing (\d+)$/gm, 'closing $1 now'))
    ).rejects.toThrow(/differs from the stored step in 2,200 lines, too many to compare in one go/);
    expect(ask).not.toHaveBeenCalled();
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

import {
  EDITED_FILE_MAX_CHARS,
  editedFileMessage,
  editedFileProblem,
  editedFileRefusal,
} from '../services/editedStepFile';

describe('an edited copy of a step, uploaded as a file', () => {
  it('is taken at every step that has no upload of its own', () => {
    for (const step of [1, 2, 3, 5, 6, 7, 8, 9, 12, 13]) expect(editedFileRefusal(step)).toBeNull();
  });

  it('points Steps 4 and 10 to their own upload and says slides cannot be uploaded back', () => {
    expect(editedFileRefusal(4)).toMatch(/own upload/);
    expect(editedFileRefusal(10)).toMatch(/own upload/);
    expect(editedFileRefusal(11)).toMatch(/PowerPoint/);
    expect(editedFileRefusal(99)).toMatch(/does not take/);
  });

  it('refuses an empty file and one too long to compare, and never cuts one', () => {
    expect(editedFileProblem('  \n ')).toMatch(/No readable text/);
    expect(editedFileProblem('x'.repeat(EDITED_FILE_MAX_CHARS + 1))).toMatch(/characters/);
    expect(editedFileProblem('x'.repeat(EDITED_FILE_MAX_CHARS))).toBeNull();
  });

  it('sends the whole file and names the step', () => {
    const text = 'Glossary\nAlgorithm: a set of steps.';
    const message = editedFileMessage(9, 'glossary.docx', text);
    expect(message).toContain('Step 9');
    expect(message.endsWith(text)).toBe(true);
  });
});

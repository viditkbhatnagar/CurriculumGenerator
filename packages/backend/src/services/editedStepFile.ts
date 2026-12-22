/**
 * An edited copy of a step, uploaded as a file.
 *
 * Rejin sir, 22 December 2026: "The option to upload an edited file should be available at
 * every stage of the workflow, not only in selected steps." Only Step 4 and Step 10 had one,
 * each with its own reader of its Word layout. The other steps share this route: the file is
 * read in full, the differences from the stored step are listed as the same changes the chat
 * proposes, the author reviews them, and they are applied by the chat's own apply route,
 * which reports how many were applied and which were skipped.
 */

/** The steps that take an edited file here. */
export const EDITED_FILE_STEPS = [1, 2, 3, 5, 6, 7, 8, 9, 12, 13];

/** ponytail: one comparison; a longer file is refused with the reason, not cut. Read it in parts if authors meet this. */
export const EDITED_FILE_MAX_CHARS = 120000;

/** Why this step does not take an edited file here, or null when it does. */
export function editedFileRefusal(step: number): string | null {
  if (EDITED_FILE_STEPS.includes(step)) return null;
  if (step === 4 || step === 10) {
    return `Step ${step} has its own upload for an edited Word file, on the Step ${step} screen.`;
  }
  if (step === 11) {
    return 'Slides are edited in PowerPoint itself; an edited deck cannot be uploaded back yet.';
  }
  return `Step ${step} does not take an edited file.`;
}

/** Why this file cannot be compared, or null when it can. */
export function editedFileProblem(text: string): string | null {
  if (!text.trim()) return 'No readable text was found in that file.';
  if (text.length > EDITED_FILE_MAX_CHARS) {
    return `That file has ${text.length.toLocaleString('en-GB')} characters; up to ${EDITED_FILE_MAX_CHARS.toLocaleString('en-GB')} can be compared at once. Upload the download of this step alone, or of one module.`;
  }
  return null;
}

/** The request put to the chat's edit service: make the stored step match the file. */
export function editedFileMessage(step: number, filename: string, text: string): string {
  return `I edited a copy of Step ${step} outside the system and uploaded it as the file "${filename}". Its full text is below.
Compare it with Step ${step} as stored and make the stored step match the file:
- return one entry in proposedChanges.updates for every difference: text reworded, an item added, an item removed;
- change nothing that the file leaves as it is, and nothing in any other step;
- headings, numbering, page furniture and the check tables printed in the file are not content: ignore them;
- if the file is not a copy of Step ${step}, return no updates and say so in "message".

EDITED FILE:
${text}`;
}

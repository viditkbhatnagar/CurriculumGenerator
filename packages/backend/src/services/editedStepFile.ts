/**
 * An edited copy of a step, uploaded as a file.
 *
 * Rejin sir, 22 December 2026: "The option to upload an edited file should be available at
 * every stage of the workflow, not only in selected steps." Only Step 4 and Step 10 had one,
 * each with its own reader of its Word layout. The other steps share this route: the file is
 * read in full, the differences from the stored step are listed as the same changes the chat
 * proposes, the author reviews them, and they are applied by the chat's own apply route,
 * which reports how many were applied and which were skipped.
 *
 * The file is compared with everything the step stores, not with the short index the chat
 * shows of other steps (Sumith, 23 December 2026), and each difference is tried on a copy of
 * the step before it is offered. Step 11's decks are compared without AI: see editedDeck.
 */
import { Step12Edit, applyStep12Edit } from '../utils/step12Edit';
import { StepUpdate, applyStepEdit } from '../utils/stepEdit';
import {
  COMPARE_CONTENT_CHARS,
  contentForModules,
  modulesNamed,
  storedContent,
} from './canvasContext';
import { CHANGE_FORMAT, editGuide } from './canvasGuide';
import { blocksToText } from './courseDocumentBlocks';
import { blocksFromFile } from './courseDocumentImport';
import { loggingService } from './loggingService';
import { openaiService } from './openaiService';
import { withPacks } from './step12Store';
import { syllabusExportService } from './syllabusExportService';
import { withUsageContext } from './usageContext';
import { wordExportService } from './wordExportService';

// Stored steps are free-form documents.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

/** The steps that take an edited file here. */
export const EDITED_FILE_STEPS = [1, 2, 3, 5, 6, 7, 8, 9, 11, 12, 13, 14];

/** ponytail: one comparison; a longer file is refused with the reason, not cut. Read it in parts if authors meet this. */
export const EDITED_FILE_MAX_CHARS = 120000;

/** Why this step does not take an edited file here, or null when it does. */
export function editedFileRefusal(step: number): string | null {
  if (EDITED_FILE_STEPS.includes(step)) return null;
  if (step === 4 || step === 10) {
    return `Step ${step} has its own upload for an edited Word file, on the Step ${step} screen.`;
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

/**
 * The stored content the file is compared with: the whole step, or when that is too large the
 * modules the file names. Refused with the reason when still too large; never cut.
 */
export function contentToCompare(
  content: Json,
  modules: Json[],
  text: string,
  max = COMPARE_CONTENT_CHARS
): { content: Json } | { problem: string } {
  const fits = (c: Json) => JSON.stringify(c).length <= max;
  if (fits(content)) return { content };
  const named = contentForModules(content, modulesNamed(modules, text));
  if (fits(named)) return { content: named };
  return {
    problem:
      'This step holds too much to compare with one file. Upload a file that covers a few modules only.',
  };
}

const LABELS = ['term', 'questionText', 'scenarioText', 'taskDescription', 'title', 'stem'].concat([
  'statement',
  'criterionName',
]);
const plain = (s: unknown) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * The stored items whose name is nowhere in the file, as lines for the comparison. Asked only
 * to find differences, the model reported a glossary term added and not the one it replaced.
 * A list none of whose items is in the file is one the file does not print, so it is left out.
 */
export function notInFile(content: Json, text: string): string[] {
  const file = ` ${plain(text)} `;
  const lines: string[] = [];
  const walk = (value: Json, path: string) => {
    if (Array.isArray(value)) {
      const named = value.flatMap((item) => {
        const label = item && LABELS.find((k) => typeof item[k] === 'string' && plain(item[k]));
        return label ? [{ item, label, name: plain(item[label]).slice(0, 80).trim() }] : [];
      });
      const gone = named.filter(({ name }) => !file.includes(` ${name}`));
      if (gone.length < named.length) {
        for (const { item, label } of gone)
          lines.push(`${path}: ${JSON.stringify({ id: item.id, [label]: item[label] })}`);
      }
      value.forEach((item) => walk(item, path));
    } else if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) walk(inner, path ? `${path}.${key}` : key);
    }
  };
  walk(content, '');
  return lines;
}

/** The step as the system itself prints it: what the author edited, if they started from it. */
async function printOf(workflow: Json, step: number): Promise<string> {
  try {
    const buffer =
      step === 14
        ? await syllabusExportService.generateSyllabusDocument(workflow)
        : await wordExportService.generateStepDocument(
            step === 12 ? await withPacks(workflow) : workflow,
            step
          );
    return blocksToText(await blocksFromFile(buffer, 'print.docx'));
  } catch (error) {
    // Only a help to the comparison, which has the stored step and the file without it.
    loggingService.warn('Edited file: the step could not be printed to compare with', { error });
    return '';
  }
}

/**
 * The lines that differ between the system's print of the step and the file, or null when the
 * file is not an edited copy of that print (a PDF, whose lines break elsewhere, or a document
 * of the author's own). A line the print adds itself, such as "Proposed for institutional
 * approval", used to be reported as the author's edit.
 */
export function linesThatDiffer(
  print: string,
  text: string
): { gone: string[]; fresh: string[]; partial: boolean } | null {
  const lines = (s: string) =>
    s.split('\n').filter((l) => plain(l) && !/^generated /.test(plain(l)));
  const printed = lines(print);
  const file = lines(text);
  const inPrint = new Set(printed.map(plain));
  const inFile = new Set(file.map(plain));
  const fresh = file.filter((l) => !inPrint.has(plain(l)));
  if (!file.length || fresh.length > file.length / 2) return null;
  const gone = printed.filter((l) => !inFile.has(plain(l)));
  return { gone, fresh, partial: gone.length > printed.length / 2 };
}

export function editedFilePrompts(
  step: number,
  filename: string,
  text: string,
  content: Json,
  print = ''
) {
  const lines = linesThatDiffer(print, text);
  const listed = (list: string[]) => list.join('\n') || '(none)';
  const evidence = lines
    ? `THE LINES THAT DIFFER from the system's own print of this step. Every difference lies in these lines; all the others are as stored.
Only in the file:
${listed(lines.fresh)}
Only in the system's print:
${lines.partial ? '(not listed: the file holds only part of the step. Look for removals within the modules it covers.)' : listed(lines.gone)}`
    : `STORED ITEMS WHOSE NAME IS NOT IN THE FILE. Each was removed (delete it), renamed (update it), or is one this kind of file does not print (leave it):
${listed(notInFile(content, text).slice(0, 100))}`;
  const system = `You compare an edited copy of one step of a curriculum, Step ${step}, with the step as it is stored, and list every difference as a change that makes the stored step match the file. The author made the edits; you only find them. Never improve, correct or complete anything yourself.

RULES
- Return one change for every difference: text reworded, an item added, an item removed.
- Copy new wording from the file exactly, complete and unshortened.
- Leave alone whatever the file leaves as it is. Differences in layout, numbering, capitals used for headings, bullets, line breaks or the order in which fields are printed are not differences.
- Headings, page furniture and the summary, coverage and check tables printed in the file are not content. A field the file does not print has not been changed.
- If the file covers only some of the modules, the others have not been removed.
- An item that took another's place is a delete and an add.
- A difference that fits none of the fields below is not a change: name it in "message".
- If the file is not a copy of this step, return no changes and say so in "message".

HOW A CHANGE IS WRITTEN
${CHANGE_FORMAT}

THE FIELDS OF THIS STEP
${editGuide([step])}

Reply with JSON only:
{ "message": "one or two plain sentences for the author", "updates": [ … ] }`;
  const user = `STEP ${step} AS STORED (complete):
${JSON.stringify(content)}

${evidence}

THE EDITED FILE "${filename}" (complete):
${text}`;
  return { system, user };
}

/** Try the changes, in order, on a copy of the step: those that land, and why the rest do not. */
export function tryChanges(step: number, data: Json, updates: Json[]) {
  let trial = structuredClone(data);
  // Spacing is lost and gained in Word and PDF files, so it is never the author's edit.
  const flat = (v: Json) => JSON.stringify(v).replace(/(\\[nrt]|\s)+/g, '');
  const good: Json[] = [];
  const refused: string[] = [];
  for (const raw of updates) {
    const update: StepUpdate & Step12Edit = { ...raw, step };
    let problem: string | undefined;
    const before = trial;
    trial = structuredClone(trial);
    if (raw?.step && Number(raw.step) !== step) problem = `it belongs to Step ${raw.step}`;
    else if (step === 12) {
      const result = applyStep12Edit(trial.moduleAssignmentPacks || [], update);
      if ('problem' in result) problem = result.problem;
      else trial = { moduleAssignmentPacks: result.packs };
    } else {
      const result = applyStepEdit(step, trial, update);
      if ('problem' in result) problem = result.problem;
    }
    if (!problem && flat(before) === flat(trial)) problem = 'already holds that';
    if (problem) trial = before;
    if (!problem) good.push(update);
    // The file and the store agree there: not a difference, so not a failure to report.
    else if (!/already holds that/.test(problem)) refused.push(problem);
  }
  return { good, refused };
}

const NOT_ITS_OWN: Record<number, string> = {
  14: 'The module pages, outcomes, readings and assessments in this document are printed from their own steps. Edits to those parts are made on those steps and are not taken from this file.',
};

/** The differences between a stored step and an edited copy of it. Saves nothing. */
export async function compareEditedFile(
  workflow: Json,
  step: number,
  filename: string,
  text: string
) {
  const content = await storedContent(workflow, step);
  const compared = contentToCompare(content, workflow.step4?.modules || [], text);
  if ('problem' in compared) throw new Error(compared.problem);
  const print = await printOf(workflow, step);
  const lines = linesThatDiffer(print, text);
  if (lines && !lines.fresh.length && !lines.gone.length) {
    return { message: 'The file is the same as the stored step.', updates: [] };
  }
  const { system, user } = editedFilePrompts(step, filename, text, compared.content, print);
  const reply = await withUsageContext({ workflowId: String(workflow._id), step }, () =>
    openaiService.generateContent(user, system, {
      maxTokens: 128000,
      timeout: 280000,
      maxRetries: 2,
      responseFormat: 'json_object',
    })
  );
  let parsed: Json;
  try {
    parsed = JSON.parse(reply);
  } catch {
    throw new Error('The comparison did not come back complete. Nothing was changed; try again.');
  }
  const updates = Array.isArray(parsed?.updates) ? parsed.updates : [];
  const { good, refused } = tryChanges(step, content, updates);
  const message = [
    String(parsed?.message || ''),
    refused.length
      ? `${refused.length} difference(s) could not be placed and are not in the list: ${[...new Set(refused)].join('; ')}.`
      : '',
    NOT_ITS_OWN[step] || '',
  ];
  return { message: message.filter(Boolean).join('\n'), updates: good };
}

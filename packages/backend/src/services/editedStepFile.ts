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

/**
 * The most of a file one comparison is shown. A longer file is never cut: when it is an edited
 * copy of the system's own print it is compared by the parts of it that differ (see
 * partsThatDiffer), and otherwise it is refused with the reason. Authors met the limit at once:
 * the system's own download is longer than this for Step 7 in 11 of 26 real programmes and for
 * Step 12 in 12 of 15, and Step 7 has no download of one module to fall back on (Sumith,
 * 23 December 2026).
 */
export const EDITED_FILE_MAX_CHARS = 120000;

/** Why this step does not take an edited file here, or null when it does. */
export function editedFileRefusal(step: number): string | null {
  if (EDITED_FILE_STEPS.includes(step)) return null;
  if (step === 4 || step === 10) {
    return `Step ${step} has its own upload for an edited Word file, on the Step ${step} screen.`;
  }
  return `Step ${step} does not take an edited file.`;
}

/** Why this file cannot be read at all, or null when it can. */
export function editedFileProblem(text: string): string | null {
  if (!text.trim()) return 'No readable text was found in that file.';
  return null;
}

/**
 * Why a file longer than one comparison can show cannot be compared by its parts either: it
 * is not an edited copy of the system's download (`differing` undefined), or it differs from
 * it in too many places.
 */
export function tooLongProblem(text: string, differing?: number): string {
  const size = `That file has ${text.length.toLocaleString('en-GB')} characters; up to ${EDITED_FILE_MAX_CHARS.toLocaleString('en-GB')} can be compared at once`;
  return differing === undefined
    ? `${size}, unless it is an edited copy of this step's own download, which is compared by the parts that were changed. Upload the edited download of this step alone, or of one module.`
    : `${size}, and it differs from the stored step in ${differing.toLocaleString('en-GB')} lines, too many to compare in one go. Upload the edits in smaller batches, or the download of one module.`;
}

/**
 * The stored content the file is compared with: the whole step, or when that is too large the
 * modules the file names. Refused with the reason when still too large; never cut.
 *
 * `printed` is the differing parts of a file that is a copy of the system's print. The items
 * those lines print are then kept whatever module they belong to: a glossary term belongs to
 * none the lines name, and narrowed to modules alone, the very term the author had edited was
 * not among what the comparison was shown.
 */
export function contentToCompare(
  content: Json,
  modules: Json[],
  text: string,
  max = COMPARE_CONTENT_CHARS,
  printed?: string
): { content: Json } | { problem: string } {
  const fits = (c: Json) => JSON.stringify(c).length <= max;
  if (fits(content)) return { content };
  const named = contentForModules(content, modulesNamed(modules, text));
  if (printed) {
    // The end of a line is stored wording; its start can be a label the print adds.
    const ends = [
      ...new Set(
        printed
          .split(/\n|\|/)
          .map(plain)
          .filter((l) => l.length >= 25)
          .flatMap((l) => [l.slice(-40), l.slice(-25)])
      ),
    ];
    const prints = (item: Json) => {
      const words = plain(JSON.stringify(item ?? null).replace(/\\[nrt]/g, ' '));
      return ends.some((end) => words.includes(end));
    };
    const withItems = Object.fromEntries(
      Object.entries(content).map(([key, list]) => [
        key,
        Array.isArray(list)
          ? list.filter((item) => (named[key] as Json[]).includes(item) || prints(item))
          : list,
      ])
    );
    if (fits(withItems)) return { content: withItems };
    // Items tied to no module (the terms of a glossary, often) all count as belonging to the
    // modules named. When they are what makes the step too large, only those the parts print
    // are kept: "upload a file that covers a few modules" is no help for a list that has none.
    const untied = contentForModules(content, []);
    const tiedOrPrinted = Object.fromEntries(
      Object.entries(withItems).map(([key, list]) => [
        key,
        Array.isArray(list)
          ? list.filter((item) => !(untied[key] as Json[]).includes(item) || prints(item))
          : list,
      ])
    );
    if (fits(tiedOrPrinted)) return { content: tiedOrPrinted };
  }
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
 *
 * Whether the file is a copy of the print is judged by its words alone. The lines themselves
 * are compared as written, spacing apart: compared by their words, a reference corrected only
 * in its punctuation or capitals came back as "The file is the same as the stored step".
 */
export function linesThatDiffer(
  print: string,
  text: string
): { gone: string[]; fresh: string[]; partial: boolean } | null {
  const lines = (s: string) =>
    s.split('\n').filter((l) => plain(l) && !/^generated /.test(plain(l)));
  const written = (l: string) => l.replace(/\s+/g, ' ').trim();
  const printed = lines(print);
  const file = lines(text);
  const words = new Set(printed.map(plain));
  if (!file.length || file.filter((l) => !words.has(plain(l))).length > file.length / 2)
    return null;
  const inPrint = new Set(printed.map(written));
  const inFile = new Set(file.map(written));
  const fresh = file.filter((l) => !inPrint.has(written(l)));
  const gone = printed.filter((l) => !inFile.has(written(l)));
  return { gone, fresh, partial: gone.length > printed.length / 2 };
}

/**
 * The parts of a file that differ from the system's print, and the same places in the print:
 * each differing line with the lines around it and the headings it stands under, "[…]" where
 * lines are left out. Null when the file is not an edited copy of the print. It is what a
 * comparison is shown of a file too long to show whole: nothing in it is cut, and every line
 * left out is one the file and the print word alike.
 */
export function partsThatDiffer(
  print: string,
  text: string,
  around = 3
): { file: string; print: string; differing: number } | null {
  const differ = linesThatDiffer(print, text);
  if (!differ) return null;
  const written = (l: string) => l.replace(/\s+/g, ' ').trim();
  const part = (source: string, changed: string[]) => {
    const flagged = new Set(changed.map(written));
    const lines = source.split('\n');
    const keep = lines.map(() => false);
    lines.forEach((line, i) => {
      if (!flagged.has(written(line))) return;
      const from = Math.max(0, i - around);
      const to = Math.min(lines.length - 1, i + around);
      for (let k = from; k <= to; k += 1) keep[k] = true;
      // The headings it stands under say which module and which item the line belongs to.
      let level = Infinity;
      for (let k = i - 1; k >= 0 && level > 1; k -= 1) {
        const heading = /^(#+) /.exec(lines[k]);
        if (heading && heading[1].length < level) {
          level = heading[1].length;
          keep[k] = true;
        }
      }
    });
    const out: string[] = [];
    let gap = false;
    lines.forEach((line, i) => {
      if (!keep[i]) gap = true;
      else {
        if (gap && out.length) out.push('[…]');
        out.push(line);
        gap = false;
      }
    });
    return out.join('\n');
  };
  return {
    file: part(text, differ.fresh),
    print: differ.partial ? '' : part(print, differ.gone),
    differing: differ.fresh.length + (differ.partial ? 0 : differ.gone.length),
  };
}

export function editedFilePrompts(
  step: number,
  filename: string,
  text: string,
  content: Json,
  print = '',
  // Given for a file too long, or a step too large, to show whole (see partsThatDiffer).
  parts?: { file: string; print: string; narrowed?: boolean }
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
  const stored = parts?.narrowed
    ? `STEP ${step} AS STORED (only the modules and the items the differing parts fall in; the rest is not shown and has not changed)`
    : `STEP ${step} AS STORED (complete)`;
  const file = parts
    ? `THE EDITED FILE "${filename}" is too long to show whole. THE PARTS OF IT THAT DIFFER from the system's print, each with the lines around it and the headings it stands under. "[…]" stands for lines left out, every one of which is worded exactly as stored:
${parts.file || '(none)'}

THE SAME PLACES IN THE SYSTEM'S PRINT of the stored step:
${parts.print || '(none)'}`
    : `THE EDITED FILE "${filename}" (complete):
${text}`;
  const user = `${stored}:
${JSON.stringify(content)}

${evidence}

${file}`;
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
  const print = await printOf(workflow, step);
  const lines = linesThatDiffer(print, text);
  if (lines && !lines.fresh.length && !lines.gone.length) {
    return { message: 'The file is the same as the stored step.', updates: [] };
  }
  // A file too long to show whole, or a step too large to send whole, is compared by the parts
  // of the file that differ from the system's print, when the file is an edited copy of it.
  const modules = workflow.step4?.modules || [];
  const tooLong = text.length > EDITED_FILE_MAX_CHARS;
  const tooLarge = JSON.stringify(content ?? null).length > COMPARE_CONTENT_CHARS;
  const differing = tooLong || tooLarge ? partsThatDiffer(print, text) : null;
  if (tooLong) {
    if (!differing) throw new Error(tooLongProblem(text));
    if (differing.file.length + differing.print.length > EDITED_FILE_MAX_CHARS) {
      throw new Error(tooLongProblem(text, differing.differing));
    }
  }
  // A step too large is narrowed to the modules the differing parts fall in; without them (a
  // PDF, or a document of the author's own), to the modules the file names.
  const within = differing ? `${differing.file}\n${differing.print}` : text;
  const compared = contentToCompare(
    content,
    modules,
    within,
    COMPARE_CONTENT_CHARS,
    differing ? within : undefined
  );
  if ('problem' in compared) throw new Error(compared.problem);
  const parts =
    differing && (tooLong || tooLarge) ? { ...differing, narrowed: tooLarge } : undefined;
  const { system, user } = editedFilePrompts(step, filename, text, compared.content, print, parts);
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

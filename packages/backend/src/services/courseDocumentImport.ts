/**
 * Reads an uploaded or pasted course document into an extracted course for review.
 *
 * Athira Hari at India Learns asked on 19 November 2026 to develop courses already drafted in
 * ChatGPT here. Word, PDF, markdown and plain text are accepted; structured documents are
 * parsed by rule, and the model is used only when no modules could be found that way.
 */
import * as mammoth from 'mammoth';
import {
  blocksFromHtml,
  blocksFromMarkdown,
  blocksFromPdfText,
  blocksToText,
  type CourseBlock,
} from './courseDocumentBlocks';
import {
  parseCourseBlocks,
  parseTitleLine,
  type ExtractedCourse,
  type ExtractedModule,
  missingModuleFlags,
} from './courseDocumentParser';
import { leftOver, readCourseContent, type CourseContent } from './courseContent';
import { extractWithModel, leftOutFlags, mergeCourses, titleKey } from './courseDocumentModel';
import { loggingService } from './loggingService';
import {
  toBlueprint,
  toStep1Prefill,
  type BlueprintModuleWithOutline,
  type Step1Prefill,
} from './courseDocumentMapping';

export const COURSE_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse = require('pdf-parse/lib/pdf-parse');

export interface CourseImportResult {
  course: ExtractedCourse;
  step1Prefill: Step1Prefill;
  blueprint: BlueprintModuleWithOutline[];
  /** Everything else in the document: assessments, readings, glossary and the rest. */
  content: CourseContent;
  filename: string;
}

export async function blocksFromFile(buffer: Buffer, filename: string): Promise<CourseBlock[]> {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.docx')) {
    const html = (await mammoth.convertToHtml({ buffer })).value;
    return blocksFromHtml(html);
  }
  if (lower.endsWith('.pdf')) {
    const parsed = await pdfParse(buffer);
    return blocksFromPdfText(String(parsed.text || ''));
  }
  if (/\.(md|markdown|txt|text)$/.test(lower)) return blocksFromMarkdown(buffer.toString('utf8'));
  throw new Error('Upload a Word (.docx), PDF, markdown or text file, or paste the text.');
}

/** The rules left blank something Step 1 or Step 4 needs. */
function incomplete(course: ExtractedCourse): boolean {
  const p = course.programme;
  return (
    !p.title ||
    !p.description ||
    !p.purpose ||
    !(p.levelText || p.credentialText) ||
    !(p.credits || p.totalHours) ||
    !p.targetLearners ||
    p.jobRoles.length < 2 ||
    p.jobRoles.some((r) => !r.description || !r.tasks?.length) ||
    course.modules.some((m) => !m.outcomes.length || !m.topics.length)
  );
}

const numbered = (i: number) => `M${String(i + 1).padStart(2, '0')}`;

/**
 * The modules the headings gave, in their own order, with those only the model found put in
 * where the document names them. They used to be dropped without a word (Sumith, 23 December
 * 2026); the author is told which they are and can remove them.
 */
export function withModelsOwn(
  byHeading: ExtractedModule[],
  all: ExtractedModule[],
  text: string
): { modules: ExtractedModule[]; added: string[] } {
  const known = new Set(byHeading.map((m) => titleKey(m.title)));
  const extra = all.filter((m) => !known.has(titleKey(m.title)));
  const at = (m: ExtractedModule) => text.toLowerCase().indexOf(m.title.toLowerCase());
  const modules = byHeading.slice();
  for (const m of extra) {
    const next = at(m) < 0 ? -1 : modules.findIndex((other) => at(other) > at(m));
    modules.splice(next < 0 ? modules.length : next, 0, { ...m, code: '' });
  }
  // Codes the document gives are kept; ones that only count the modules are counted again.
  const counted = byHeading.every((m, i) => m.code === numbered(i));
  const used = new Set(byHeading.map((m) => m.code));
  let free = 0;
  return {
    modules: modules.map((m, i) => {
      let code = counted ? numbered(i) : m.code;
      while (!code) {
        if (!used.has(numbered(free))) code = numbered(free);
        free += 1;
      }
      return { ...m, code, sequenceOrder: i + 1 };
    }),
    added: extra.map((m) => m.title),
  };
}

export async function importCourseDocument(input: {
  buffer?: Buffer;
  filename?: string;
  text?: string;
  workflowId?: string;
}): Promise<CourseImportResult> {
  const filename = input.filename || 'pasted text';
  const blocks = input.buffer
    ? await blocksFromFile(input.buffer, filename)
    : blocksFromMarkdown(String(input.text || ''));
  if (!blocks.length) throw new Error('No readable text was found in that document.');

  let course = parseCourseBlocks(blocks);
  // Both readings go through the whole document; with the modules known they run side by side.
  const byRule = course.modules;
  const early = byRule.length ? readCourseContent(blocks, byRule, input.workflowId) : null;
  if (!course.modules.length) {
    const viaModel = await extractWithModel(blocksToText(blocks), input.workflowId);
    // Keep anything the rules did read about the programme if the model left it blank.
    course = { ...mergeCourses([viaModel, { ...course, modules: [] }]), flags: viaModel.flags };
  } else if (incomplete(course)) {
    // The rules read only what sits under a heading they know. Whatever they left blank is
    // looked for in the whole document; what they did read is kept as it is.
    try {
      const text = blocksToText(blocks);
      const viaModel = await extractWithModel(
        text,
        input.workflowId,
        course.modules.map((m) => m.title)
      );
      const merged = mergeCourses([course, viaModel]);
      // The model fills the blanks of the modules the headings gave, and may add its own.
      const byTitle = new Map(merged.modules.map((m) => [titleKey(m.title), m]));
      const { modules, added } = withModelsOwn(
        course.modules.map((m) => ({ ...(byTitle.get(titleKey(m.title)) || m), code: m.code })),
        merged.modules,
        text
      );
      course = {
        ...merged,
        modules,
        method: 'deterministic',
        flags: [
          'Parts the headings did not label were read by the model from the whole document. Check every field.',
          ...(added.length
            ? [
                `${added.length} module(s) are not under a heading the reader knows and were found by the model: ${added.join('; ')}. Remove any that is not a module of this programme.`,
              ]
            : []),
          ...viaModel.flags.filter((f) => /characters|^Also named/.test(f)),
          ...leftOutFlags(modules, viaModel.modules),
          ...mergeCourses([{ ...merged, modules }]).flags,
        ],
      };
    } catch (error) {
      loggingService.warn('Course document: model reading of the blanks failed', { error });
      course.flags.unshift(
        'Only the parts under recognised headings were read; the rest could not be read just now. Try again, or fill the blanks by hand.'
      );
    }
  }
  const { content, otherModules, flags, lines, read } = await (early ??
    readCourseContent(blocks, course.modules, input.workflowId));
  if (early) {
    // A module the model added in between moves the codes that only count the modules.
    const now = new Map(course.modules.map((m) => [titleKey(m.title), m.code]));
    const code = new Map(byRule.map((m) => [m.code, now.get(titleKey(m.title)) || '']));
    for (const list of ['readings', 'assessments', 'cases', 'terms', 'lessons'] as const)
      for (const item of content[list]) item.module = code.get(item.module) || '';
  }
  if (otherModules.length) {
    const blank = {
      sequenceOrder: 0,
      code: '',
      credits: null,
      contactHours: null,
      independentHours: null,
      totalHours: null,
      topics: [],
      outcomes: [],
      group: '',
      isElective: false,
    };
    const { modules, added } = withModelsOwn(
      course.modules,
      otherModules.map((title) => ({ ...blank, title: parseTitleLine(title).title })),
      blocksToText(blocks)
    );
    // Codes stay as they were: the content read above is tied to its modules by them.
    const codes = new Map(course.modules.map((m) => [titleKey(m.title), m.code]));
    let last = course.modules.length;
    course.modules = modules.map((m) => ({
      ...m,
      code: codes.get(titleKey(m.title)) || numbered(last++),
    }));
    if (added.length) {
      flags.push(
        `${added.length} more module(s) are named in the document: ${added.join('; ')}. Remove any that is not a module of this programme.`
      );
    }
  }
  content.notes = leftOver(lines, read, { ...course, flags: [] }, content);
  course.flags.unshift(...flags, ...missingModuleFlags(blocks, course.modules));
  return {
    course,
    step1Prefill: toStep1Prefill(course),
    blueprint: toBlueprint(course.modules),
    content,
    filename,
  };
}

/**
 * An edited Step 4 Word file, compared with the step as the export prints it today.
 *
 * As for Step 10 (services/step10Upload): the stored step is printed and read back by the
 * reader of uploaded files, and only what the file words differently is saved. Before, every
 * upload rewrote every module from the file, so a module the author had not touched lost
 * what the file does not print: an activity stored as { type, title, hours } came back as
 * the one line it prints as (Sumith, 23 December 2026).
 */
import crypto from 'crypto';
import { topicTitle } from '../utils/topicShape';
import { curriculumImportService, ParsedCurriculum } from './curriculumImportService';
import { loggingService } from './loggingService';
import { codesIn, mergedList } from './step10Upload';
import { wordExportService } from './wordExportService';

// Stored steps are free-form documents.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

/**
 * Step 4 as the export prints it today, read back module for module. Null when the print
 * does not read back that way, in which case the upload applies everything the file holds,
 * as it did before.
 */
export async function printedStep4(workflow: Json): Promise<ParsedCurriculum | null> {
  try {
    const buffer = await wordExportService.generateStepDocument(
      {
        projectName: workflow.projectName,
        step1: workflow.step1,
        step2: workflow.step2,
        step4: workflow.step4,
      } as Json,
      4
    );
    const parsed = await curriculumImportService.parseDocx(buffer);
    return parsed.modules.length === (workflow.step4?.modules || []).length ? parsed : null;
  } catch (error) {
    loggingService.warn('Step 4 upload: the step could not be printed to compare with', {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/** The activities the export prints a line for: it passes over an empty one. */
const printable = (a: Json) =>
  !!a && (typeof a === 'string' ? !!a.trim() : typeof a === 'object' && !!a.type && !!a.title);

/**
 * The file's activity lines as stored activities. A line that reads as the export prints it
 * stands for the stored activity it prints, kept as it is stored; any other line is the
 * author's own wording.
 */
export function mergedActivities(file: string[], printed: string[] | undefined, stored: Json) {
  const old = (Array.isArray(stored) ? stored : []).filter(printable);
  return mergedList<Json>(file, printed, old, (line) => line);
}

/** The ids of the knowledge, skills and competencies Step 2 holds. */
export function kscIds(step2: Json): string[] {
  return ['knowledgeItems', 'skillItems', 'competencyItems']
    .flatMap((group) => ((step2?.[group] || []) as Json[]).map((item) => item?.id || item?.code))
    .map((id) => String(id ?? '').trim())
    .filter(Boolean);
}

/**
 * The competency links a "Linked KSCs" cell holds: "K1: wording… S2: wording…", bare ids, or
 * "-" for none. An id Step 2 does not hold is not linked, and is returned for the author to
 * be told. Null when the cell names the links the outcome already has.
 */
export function kscLinksIn(cell: string, known: string[], stored: string[]) {
  const text = String(cell || '').trim();
  const found = text && text !== '-' ? codesIn(text, [...known, ...stored], 'colon') : [];
  const allowed = new Set([...known, ...stored]);
  const links = known.length ? found.filter((id) => allowed.has(id)) : found;
  const unknown = found.filter((id) => !links.includes(id));
  const unread = !!text && text !== '-' && !found.length;
  const unchanged =
    unread || JSON.stringify([...links].sort()) === JSON.stringify([...stored].sort());
  return { links: unchanged ? null : links, unknown, unread };
}

/**
 * The modules an uploaded Step 4 file leaves the step with, in the file's order, and what was
 * done. Modules match by code, then title, and outcomes by code; what the file leaves out is
 * deleted (strict mode). `print` is the stored step as the export prints it today, read by the
 * same reader as the file (printedStep4): a module, outcome, topic or activity the file words
 * as the print does is kept exactly as it is stored, and when every module is, nothing has
 * changed and nothing should be saved.
 */
export function mergeUploadedStep4(
  storedModules: Json[],
  parsed: ParsedCurriculum,
  print: ParsedCurriculum | null,
  knownKscs: string[]
) {
  const sameRead = (a: unknown, b: unknown) =>
    JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  let reordered = false;
  const liveByCode = new Map<string, Json>();
  // Generated modules store their code under `code` (frontend shape); the
  // typed model calls it `moduleCode`. Match on whichever is present, and
  // keep a normalised-title map as a fallback for code-less headings.
  const norm = (s: string) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const liveByTitle = new Map<string, Json>();
  storedModules.forEach((m: Json) => {
    const code = m.code || m.moduleCode;
    if (code) liveByCode.set(code, m);
    if (m.title) liveByTitle.set(norm(m.title), m);
  });

  const summary = {
    modulesAdded: 0,
    modulesUpdated: 0,
    modulesDeleted: 0,
    mlosAdded: 0,
    mlosUpdated: 0,
    mlosDeleted: 0,
    // Modules and outcomes the file words exactly as they are stored: left as they are.
    modulesUnchanged: 0,
    mlosUnchanged: 0,
    warnings: parsed.warnings,
  };

  const matchedLiveIds = new Set<string>();

  // Rebuild storedModules in upload order so SME reorderings stick.
  const newModules: Json[] = [];
  parsed.modules.forEach((pmod, idx) => {
    const existing =
      (pmod.moduleCode && liveByCode.get(pmod.moduleCode)) || liveByTitle.get(norm(pmod.title));
    const storedAt = existing ? storedModules.indexOf(existing) : -1;
    // The stored module as the export prints it today.
    const pm = print && storedAt >= 0 ? print.modules[storedAt] : undefined;
    if (existing && storedAt !== idx) reordered = true;
    if (existing && pm && sameRead(pmod, pm)) {
      matchedLiveIds.add(existing.id);
      summary.modulesUnchanged += 1;
      summary.mlosUnchanged += pmod.mlos.length;
      newModules.push(
        storedAt === idx ? existing : { ...existing, sequence: idx + 1, sequenceOrder: idx + 1 }
      );
      return;
    }
    const edited = (key: keyof typeof pmod) => !pm || !sameRead(pmod[key], pm[key]);
    const label = pmod.moduleCode || pmod.title;
    const updated: Json = existing
      ? { ...existing }
      : {
          id: `mod-imported-${crypto.randomBytes(6).toString('hex')}`,
          isCore: true,
          prerequisites: [],
          linkedPLOs: [],
          credits: 0,
        };

    if (existing) {
      matchedLiveIds.add(existing.id);
      summary.modulesUpdated += 1;
    } else {
      summary.modulesAdded += 1;
    }

    // Canonical code lives on `code` (what the UI + downstream read); we
    // mirror it to `moduleCode` so the typed model stays consistent too.
    const code = pmod.moduleCode || updated.code || updated.moduleCode || '';
    updated.code = code;
    updated.moduleCode = code;
    if (edited('title')) updated.title = pmod.title || updated.title;
    if (edited('description')) {
      updated.description = pmod.description || updated.description || '';
      if (!pmod.description && pm?.description) {
        summary.warnings.push(
          `Module "${label}": its Description line is not in the file. The stored description was kept.`
        );
      }
    }
    updated.sequence = idx + 1;
    updated.sequenceOrder = idx + 1;
    if (pmod.totalHours !== null && edited('totalHours')) updated.totalHours = pmod.totalHours;
    if (pmod.contactHours !== null && edited('contactHours')) {
      updated.contactHours = pmod.contactHours;
    }
    if (pmod.independentHours !== null && edited('independentHours')) {
      updated.selfStudyHours = pmod.independentHours; // frontend field
      updated.independentHours = pmod.independentHours; // typed-model field
    }

    // MLO merge — match by code (real data uses id === code), preserve id.
    const liveMlos = Array.isArray(updated.mlos) ? updated.mlos : [];
    const liveMloByCode = new Map<string, Json>();
    liveMlos.forEach((m: Json) => {
      if (m.code) liveMloByCode.set(m.code, m);
    });
    const uploadedMloCodes = new Set(pmod.mlos.map((m) => m.code).filter(Boolean) as string[]);

    const printedMloByCode = new Map<string, Json>();
    (pm?.mlos || []).forEach((m) => {
      if (m.code) printedMloByCode.set(m.code, m);
    });

    const newMlos: Json[] = [];
    pmod.mlos.forEach((pmlo, mIdx) => {
      const existingMlo = pmlo.code ? liveMloByCode.get(pmlo.code) : undefined;
      // The stored outcome as the export prints it today.
      const was = existingMlo && pmlo.code ? printedMloByCode.get(pmlo.code) : undefined;
      if (existingMlo && was && sameRead(pmlo, was)) {
        summary.mlosUnchanged += 1;
        newMlos.push(
          liveMlos.indexOf(existingMlo) === mIdx
            ? existingMlo
            : { ...existingMlo, outcomeNumber: mIdx + 1 }
        );
        return;
      }
      const mloCode = pmlo.code || existingMlo?.code || `M${idx + 1}-LO${mIdx + 1}`;
      const newMlo: Json = existingMlo
        ? { ...existingMlo }
        : {
            id: mloCode, // real MLOs use id === code; keep that convention
            competencyLinks: [],
          };
      if (!existingMlo) summary.mlosAdded += 1;
      else summary.mlosUpdated += 1;

      newMlo.code = mloCode;
      newMlo.outcomeNumber = mIdx + 1;
      newMlo.statement = pmlo.statement;
      if (!was || pmlo.bloomLevel !== was.bloomLevel) {
        newMlo.bloomLevel = pmlo.bloomLevel || newMlo.bloomLevel || 'apply';
      }
      if (!was || pmlo.verb !== was.verb) newMlo.verb = pmlo.verb || newMlo.verb || '';
      if (!was || !sameRead(pmlo.linkedPLOs, was.linkedPLOs)) {
        newMlo.linkedPLOs = pmlo.linkedPLOs;
      }
      // The competency links, under the name this outcome stores them by (the export reads
      // the same four). The cell was never read, so an edit to it was dropped without a word.
      if (pmlo.linkedKSCs !== undefined && (!was || pmlo.linkedKSCs !== was.linkedKSCs)) {
        const key =
          ['competencyLinks', 'linkedKSCs', 'linkedKSC', 'kscLinks'].find((k) => newMlo[k]) ||
          'competencyLinks';
        const stored = (Array.isArray(newMlo[key]) ? newMlo[key] : []).map(String);
        const cell = kscLinksIn(pmlo.linkedKSCs, knownKscs, stored);
        if (cell.links) newMlo[key] = cell.links;
        else if (cell.unread) {
          summary.warnings.push(
            `${mloCode}: no competency could be read from its Linked KSCs cell. The stored links were kept.`
          );
        } else if (!cell.unknown.length && was) {
          summary.warnings.push(
            `${mloCode}: its Linked KSCs cell differs from the stored one but names the same competencies. Their wording is changed in Step 2, so nothing was saved from that cell.`
          );
        }
        if (cell.unknown.length) {
          summary.warnings.push(
            `${mloCode} cites ${cell.unknown.join(', ')}, which is not a knowledge, skill or competency in Step 2. It was not linked.`
          );
        }
      }

      newMlos.push(newMlo);
    });
    // Count deletions: live MLOs whose code didn't appear in the upload.
    liveMlos.forEach((m: Json) => {
      if (m.code && !uploadedMloCodes.has(m.code)) summary.mlosDeleted += 1;
    });
    updated.mlos = newMlos;

    // Topics replace wholesale — they have weak identity (sequence numbers
    // shift) and SMEs typically edit the whole list. The export doesn't
    // carry a topic's description/linkedMLOs, so preserve those from the
    // matching existing topic (by title) instead of dropping them.
    const liveTopics: Json[] = Array.isArray(updated.topics) ? updated.topics : [];
    const liveTopicByTitle = new Map<string, Json>();
    liveTopics.forEach((t: Json) => {
      // Stored topics are usually plain strings, which carry no id or description to keep.
      const title = topicTitle(t);
      if (title) liveTopicByTitle.set(norm(title), typeof t === 'string' ? {} : t);
    });
    // A topic line that reads as the export prints it is the stored topic it prints, which
    // is kept as it is stored (usually a plain string).
    const printedTopics = pm && pm.topics.length === liveTopics.length ? pm.topics : null;
    const topicUsed = new Set<number>();
    if (edited('topics'))
      updated.topics = pmod.topics.map((t, tIdx) => {
        if (printedTopics) {
          const here = !topicUsed.has(tIdx) && sameRead(printedTopics[tIdx], t);
          const at = here
            ? tIdx
            : printedTopics.findIndex((p, k) => !topicUsed.has(k) && sameRead(p, t));
          if (at >= 0) {
            topicUsed.add(at);
            return liveTopics[at];
          }
        }
        const prior = liveTopicByTitle.get(norm(t.title));
        return {
          id: prior?.id || `topic-${crypto.randomBytes(4).toString('hex')}`,
          sequence: t.sequence || tIdx + 1,
          title: t.title,
          hours: t.hours,
          description: prior?.description || '',
          ...(prior?.linkedMLOs ? { linkedMLOs: prior.linkedMLOs } : {}),
        };
      });

    // Activities: an edited list replaces the stored one, empties dropped. A line that reads
    // as the export prints it keeps the stored activity it prints, in the shape it is stored.
    for (const key of ['contactActivities', 'independentActivities'] as const) {
      if (!edited(key)) continue;
      const lines = pmod[key].filter((s) => s.trim());
      updated[key] = mergedActivities(lines, pm?.[key], updated[key]);
    }

    newModules.push(updated);
  });

  // Strict-mode deletions: live modules not matched by any uploaded module
  // are removed. The snapshot above lets the SME recover from the modal.
  storedModules.forEach((m: Json) => {
    if (!matchedLiveIds.has(m.id)) summary.modulesDeleted += 1;
  });

  // What the file changes and this upload does not take, said and not passed over.
  if (print) {
    const asStored = new Set(print.unread);
    const extra = [...new Set(parsed.unread.filter((line) => !asStored.has(line)))];
    if (extra.length > 0) {
      const quoted = (line: string) => `"${line.length > 120 ? `${line.slice(0, 120)}…` : line}"`;
      summary.warnings.push(
        `${extra.length} line${extra.length > 1 ? 's' : ''} of the file differ${extra.length > 1 ? '' : 's'} from what the system prints and ${extra.length > 1 ? 'are' : 'is'} not taken by this upload, being worked out by the system or set elsewhere: ${extra
          .slice(0, 5)
          .map(quoted)
          .join('; ')}${extra.length > 5 ? `; and ${extra.length - 5} more` : ''}.`
      );
    }
  }

  // An unedited file saves nothing: no new version, no rewrite of the step.
  const nothingChanged =
    !!print &&
    !reordered &&
    summary.modulesAdded === 0 &&
    summary.modulesDeleted === 0 &&
    summary.modulesUnchanged === parsed.modules.length;
  return { modules: newModules, summary, nothingChanged };
}

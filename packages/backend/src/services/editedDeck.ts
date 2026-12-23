/**
 * An edited PowerPoint deck, uploaded back to Step 11.
 *
 * Read without AI. The stored deck is exported again and both files are read the same way, so
 * whatever differs between the two is what the author changed. Each changed text box is traced
 * to the stored field it was drawn from (a bullet list, a table, a stage of a process) and
 * comes back as a change to that slide for the author to review. Only words are stored for a
 * slide, so pictures, colours and layout stay in the author's file, and the author is told so.
 */
import * as cheerio from 'cheerio';
import JSZip from 'jszip';
import { StepUpdate } from '../utils/stepEdit';
import { xmlSafeDeep } from '../utils/xmlSafe';
import { hydrateModuleDecks } from './pptDeckStore';
import { withoutCIPD } from './pptLessonContent';
import { pptGenerationService } from './pptGenerationService';

// Stored steps are free-form documents.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

interface Box {
  name: string;
  lines: string[];
  rows?: string[][];
}
interface Slide {
  id: string;
  boxes: Box[];
  notes: string;
}
export type DeckChange = StepUpdate & { step: 11; summary: string };
export interface DeckComparison {
  message: string;
  updates: DeckChange[];
}

const tidy = (s: unknown) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const linesOf = (s: unknown) =>
  String(s ?? '')
    .split(/\r?\n/)
    .map(tidy)
    .filter(Boolean);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const textOf = (box: Box) => (box.rows ? box.rows.map((r) => r.join(' | ')) : box.lines);
const quote = (lines: string[]) => {
  const s = lines.join(' / ');
  return s ? `"${s.length > 120 ? `${s.slice(0, 120)}…` : s}"` : 'nothing';
};

// ---------------------------------------------------------------- reading a .pptx

export async function readDeck(buffer: Buffer): Promise<{ title: string; slides: Slide[] }> {
  const zip = await JSZip.loadAsync(buffer).catch(() => null);
  const part = async (path: string) => {
    const xml = await zip?.file(path)?.async('string');
    return xml ? cheerio.load(xml, { xml: true }) : null;
  };
  const targets = async (path: string) => {
    const $ = await part(path.replace(/([^/]+)$/, '_rels/$1.rels'));
    const folder = path.replace(/[^/]+$/, '');
    return new Map(
      ($?.('Relationship').toArray() || []).map((r) => {
        const target = $(r).attr('Target') || '';
        const full = target.startsWith('/')
          ? target.slice(1)
          : new URL(target, `http://x/${folder}`).pathname.slice(1);
        return [$(r).attr('Id'), { path: decodeURIComponent(full), type: $(r).attr('Type') || '' }];
      })
    );
  };
  const show = await part('ppt/presentation.xml');
  if (!show) throw new Error('That file could not be read as a PowerPoint (.pptx) deck.');

  const paragraphs = ($: cheerio.CheerioAPI, el: Json) =>
    $(el)
      .find('a\\:p')
      .toArray()
      .flatMap((p) => {
        const parts = $(p)
          .find('a\\:t, a\\:br')
          .toArray()
          .map((t: Json) => (t.name === 'a:br' ? '\n' : $(t).text()));
        return linesOf(parts.join(''));
      });
  const furniture = ['sldNum', 'dt', 'ftr', 'hdr'];

  const rels = await targets('ppt/presentation.xml');
  const slides: Slide[] = [];
  for (const el of show('p\\:sldId').toArray()) {
    const path = rels.get(show(el).attr('r:id'))?.path;
    const $ = path && (await part(path));
    if (!$) continue;
    const boxes: Box[] = [];
    for (const shape of $('p\\:sp, p\\:graphicFrame').toArray()) {
      if (furniture.includes($(shape).find('p\\:ph').attr('type') || '')) continue;
      const name = $(shape).find('p\\:cNvPr').attr('name') || '';
      const rows = $(shape)
        .find('a\\:tr')
        .toArray()
        .map((tr) =>
          $(tr)
            .find('a\\:tc')
            .toArray()
            .map((tc) => paragraphs($, tc).join('\n'))
        );
      const box = rows.length ? { name, lines: [], rows } : { name, lines: paragraphs($, shape) };
      if (textOf(box).some((l) => l)) boxes.push(box);
    }
    const notesPath = [...(await targets(path)).values()].find((r) =>
      r.type.endsWith('/notesSlide')
    )?.path;
    const $n = notesPath && (await part(notesPath));
    const body = $n && $n('p\\:sp').filter((_, s) => $n(s).find('p\\:ph').attr('type') === 'body');
    slides.push({
      id: show(el).attr('id') || '',
      boxes,
      notes: body ? paragraphs($n, body).join('\n') : '',
    });
  }
  const core = await part('docProps/core.xml');
  return { title: tidy(core?.('dc\\:title').text()), slides };
}

// ---------------------------------------------------------------- which stored deck it is

/** Every line of text a stored deck holds, as it would be read from its file. */
function deckLines(deck: Json): Set<string> {
  const lines = new Set<string>();
  const walk = (v: Json) => {
    if (typeof v === 'string') linesOf(v).forEach((l) => lines.add(l.toLowerCase()));
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(deck.slides);
  return lines;
}

const readable = (mod: Json) =>
  (mod.pptDecks || []).every((d: Json) => (d.slides || []).every((s: Json) => s?.content));

async function findDeck(
  modules: Json[],
  file: { title: string; slides: Slide[] }
): Promise<{ mod: Json; deck: Json } | null> {
  const lines = file.slides.flatMap((s) => s.boxes.flatMap(textOf)).filter((l) => l.length > 15);
  // The title every downloaded deck carries: "M01 - Lesson 3: …". Looked at first, so a large
  // programme's other modules are not fetched; the words decide.
  const [, code, lesson] = /^(\S+) - Lesson (\d+):/.exec(file.title) || [];
  const first = modules.filter((m) => m.moduleCode === code);
  for (const group of [first, modules.filter((m) => !first.includes(m))]) {
    let best: { mod: Json; deck: Json; score: number } | null = null;
    for (const entry of group) {
      const mod = xmlSafeDeep(withoutCIPD(await hydrateModuleDecks(entry)));
      if (!readable(mod)) throw new Error('The stored slides could not be read. Try again later.');
      for (const deck of mod.pptDecks || []) {
        const stored = deckLines(deck);
        const share = lines.filter((l) => stored.has(l.toLowerCase())).length / (lines.length || 1);
        const named = entry.moduleCode === code && deck.lessonNumber === Number(lesson);
        const score = share + (named ? 0.05 : 0);
        if (share >= 0.3 && score > (best?.score ?? 0)) best = { mod, deck, score };
      }
    }
    if (best) return best;
  }
  return null;
}

// ---------------------------------------------------------------- one text box

const LABELS: Record<string, string> = {
  Definition: 'definition',
  Explanation: 'explanation',
  'Business example': 'example',
};

/** The three labelled parts of a key-concept slide, or null when the box is not one. */
function conceptParts(lines: string[]): Record<string, string> | null {
  const parts: Record<string, string> = {};
  let field = '';
  for (const line of lines) {
    const label = Object.keys(LABELS).find((l) => line === l || line.startsWith(`${l} `));
    if (label) {
      field = LABELS[label];
      parts[field] = tidy(line.slice(label.length));
    } else if (field) parts[field] = `${parts[field]}\n${line}`;
    else return null;
  }
  return parts;
}

/** The slide's content with this box's new text in the field it was drawn from, or null. */
function withBox(content: Json, was: Box, now: Box, isTitle: boolean): Json | null {
  if (was.rows) {
    const { headers = [], rows = [] } = content.table || {};
    const stored = [headers, ...rows].map((r) => (r || []).map((c: Json) => linesOf(c).join('\n')));
    if (!same(stored, was.rows) || !now.rows) return null;
    return { ...content, table: { headers: now.rows[0], rows: now.rows.slice(1) } };
  }
  const old = was.lines;
  const next = now.lines;
  if (isTitle) {
    return next.length ? { ...content, title: next.join(' ') } : null;
  }
  for (const key of ['content', 'leftColumn', 'rightColumn']) {
    const list = content[key];
    if (!Array.isArray(list)) continue;
    if (same(list.flatMap(linesOf), old)) return { ...content, [key]: next };
    // The title slide joins its lines with bars, and a process slide its note with spaces.
    if (tidy(list.join(' | ')) === old.join(' '))
      return { ...content, [key]: next.join(' ').split(/\s*\|\s*/) };
    if (tidy(list.join(' ')) === old.join(' ')) return { ...content, [key]: next };
  }
  for (const key of ['content', 'leftTitle', 'rightTitle', 'xAxis', 'yAxis']) {
    if (typeof content[key] === 'string' && same(linesOf(content[key]), old))
      return { ...content, [key]: next.join('\n') };
  }
  for (const key of ['steps', 'quadrants']) {
    const at = (content[key] || []).findIndex((x: Json) =>
      same([...linesOf(x?.title), ...linesOf(x?.text)], old)
    );
    if (at < 0) continue;
    const items = content[key].slice();
    if (next.length) items[at] = { ...items[at], title: next[0], text: next.slice(1).join('\n') };
    else items.splice(at, 1);
    return { ...content, [key]: items };
  }
  const before = conceptParts(old);
  const after = conceptParts(next);
  if (before && after) {
    const stored = Object.values(LABELS).filter((f) => content[f]);
    if (stored.every((f) => same(linesOf(content[f]), linesOf(before[f]))))
      return {
        ...content,
        ...Object.fromEntries(stored.map((f) => [f, after[f] || ''])),
        ...after,
      };
  }
  return null;
}

// ---------------------------------------------------------------- the whole deck

const likeness = (a: Slide, b: Slide) => {
  const lines = new Set(b.boxes.flatMap(textOf));
  const mine = a.boxes.flatMap(textOf);
  return mine.filter((l) => lines.has(l)).length / (mine.length || 1);
};

/** Pairs each stored slide with the uploaded slide it became; -1 when it was taken out. */
function pairSlides(was: Slide[], now: Slide[]): number[] {
  const free = new Set(now.keys());
  const pairs = was.map(() => -1);
  // Certain pairs first, so a rewritten slide does not take the place of an untouched one.
  for (const least of [0.99, 0.5, 0.2]) {
    was.forEach((slide, i) => {
      if (pairs[i] >= 0) return;
      let best = -1;
      let score = least;
      for (const j of free) {
        const s = likeness(slide, now[j]) + (now[j].id === slide.id ? 0.005 : 0);
        if (s > score || (s === score && best < 0)) [best, score] = [j, s];
      }
      if (best >= 0) {
        pairs[i] = best;
        free.delete(best);
      }
    });
  }
  // Rewritten beyond recognition: PowerPoint keeps a slide's own number.
  was.forEach((slide, i) => {
    const j = pairs[i] < 0 ? now.findIndex((n, k) => free.has(k) && n.id === slide.id) : -1;
    if (j >= 0) {
      pairs[i] = j;
      free.delete(j);
    }
  });
  return pairs;
}

function partnerOf(box: Box, was: Slide, now: Slide): Box | undefined {
  const kind = (b: Box) => !!b.rows === !!box.rows;
  const named = now.boxes.filter((b) => b.name === box.name && kind(b));
  if (named.length === 1) return named[0];
  const exact = now.boxes.find((b) => same(textOf(b), textOf(box)));
  if (exact) return exact;
  return now.boxes.length === was.boxes.length ? now.boxes[was.boxes.indexOf(box)] : undefined;
}

/** The changes between a stored deck and an uploaded copy of it. */
export async function compareDecks(mod: Json, deck: Json, uploaded: Slide[]) {
  const was = (await readDeck(await pptGenerationService.exportPPTX(deck))).slides;
  if (was.length !== deck.slides.length) {
    throw new Error(
      'This deck holds a table that runs onto a second slide, so its slides cannot be matched to the file. Edit that table in Step 11 first.'
    );
  }
  const updates: DeckChange[] = [];
  const notTaken: string[] = [];
  const base = { step: 11 as const, path: 'modulePPTDecks.pptDecks.slides' };
  const where = { moduleId: mod.moduleId, deckId: deck.deckId };
  const pairs = pairSlides(was, uploaded);

  deck.slides.forEach((stored: Json, i: number) => {
    const now = uploaded[pairs[i]];
    if (!now) return;
    const notes: string[] = [];
    let content = stored.content;
    const used = new Set<Box>();
    // The first box with the title's words: a column may be headed with the same ones.
    const title = was[i].boxes.find((b) => same(b.lines, linesOf(content.title)));
    for (const box of was[i].boxes) {
      const partner = partnerOf(box, was[i], now);
      if (partner) used.add(partner);
      const next = partner || { ...box, lines: [], rows: box.rows && [] };
      if (same(textOf(box), textOf(next))) continue;
      const changed = withBox(content, box, next, box === title);
      const line = `${quote(textOf(box))} becomes ${quote(textOf(next))}`;
      if (changed) {
        content = changed;
        notes.push(line);
      } else notTaken.push(`slide ${i + 1}: ${line}`);
    }
    for (const box of now.boxes) {
      if (!used.has(box)) notTaken.push(`slide ${i + 1}: a new text box, ${quote(textOf(box))}`);
    }
    const changes: Json = {};
    if (!same(content, stored.content)) {
      changes.content = content;
      if (content.title !== stored.content.title) changes.title = content.title;
    }
    if (tidy(now.notes) !== tidy(was[i].notes)) {
      changes.speakerNotes = now.notes;
      if (content.notes) changes.content = { ...content, notes: now.notes };
      notes.push(`speaker notes become ${quote([now.notes])}`);
    }
    if (notes.length) {
      updates.push({
        ...base,
        action: 'update',
        match: { ...where, slideNumber: stored.slideNumber },
        changes,
        summary: `Slide ${i + 1}: ${notes.join('; ')}`,
      });
    }
  });

  deck.slides.forEach((stored: Json, i: number) => {
    if (pairs[i] >= 0) return;
    updates.push({
      ...base,
      action: 'delete',
      match: { ...where, slideNumber: stored.slideNumber },
      summary: `Slide ${i + 1} is taken out: ${quote([stored.title])}`,
    });
  });
  uploaded.forEach((slide, j) => {
    if (pairs.includes(j)) return;
    const lines = slide.boxes.flatMap(textOf).flatMap(linesOf);
    if (!lines.length) {
      notTaken.push(`slide ${j + 1} of the file, which holds no text`);
      return;
    }
    const [title, ...content] = lines;
    updates.push({
      ...base,
      action: 'add',
      match: where,
      index: j,
      item: {
        slideNumber: j + 1,
        slideType: 'content',
        title,
        content: { type: 'bullets', title, content, notes: slide.notes },
        speakerNotes: slide.notes,
      },
      summary: `A new slide ${j + 1}: ${quote([title])}, written as a title and bullet points`,
    });
  });
  const order = pairs.filter((p) => p >= 0);
  if (order.some((p, i) => i > 0 && p < order[i - 1])) {
    notTaken.push('the new order of the slides');
  }
  return { updates, notTaken };
}

/** Compare an uploaded deck with the one it was made from. Throws with a reason to show. */
export async function compareEditedDeck(workflow: Json, buffer: Buffer): Promise<DeckComparison> {
  const file = await readDeck(buffer);
  if (!file.slides.length) throw new Error('No slides were found in that file.');
  const found = await findDeck(workflow.step11?.modulePPTDecks || [], file);
  if (!found) {
    throw new Error(
      "That file does not match any lesson's stored deck. Download the lesson's deck on this step, edit that file and upload it. Files ending _OUTLINE are not stored decks."
    );
  }
  const { mod, deck } = found;
  const { updates, notTaken } = await compareDecks(mod, deck, file.slides);
  const message = [
    `Compared with ${deck.moduleCode || mod.moduleCode} Lesson ${deck.lessonNumber}: ${deck.lessonTitle}.`,
    updates.length ? '' : 'No difference in the words of the slides or notes was found.',
    notTaken.length ? `Not taken from the file: ${notTaken.join('; ')}.` : '',
    'Only the words are stored: pictures, colours and layout stay in your file.',
  ];
  return { message: message.filter(Boolean).join('\n'), updates };
}

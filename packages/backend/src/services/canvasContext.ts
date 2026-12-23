/**
 * What the assistant is shown of a programme's stored content.
 *
 * It used to be shown the first five sources, five readings, three case titles and ten terms,
 * and for Step 7 only two counts read from fields that do not exist. Asked to compare an edited
 * file with that, it could not see most of what the author had changed (Sumith, 23 December
 * 2026). The step being worked on is now sent in full where it fits.
 */
import { loadModulePlans } from './step10Store';
import { loadPackRows } from './step12Store';
import { hydratePackEntries } from './step12Stubs';
import { STEP12_EDITABLE_FIELDS } from '../utils/step12Edit';
import { IDS, NAMES, contentIndex, contentWithin, editableContent } from '../utils/stepEdit';

// Stored steps are free-form documents.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

/** About 30,000 tokens: what one step may add to a chat message. */
export const CHAT_CONTENT_CHARS = 120000;

/** About 100,000 tokens: the most stored content one uploaded file is compared with. */
export const COMPARE_CONTENT_CHARS = 400000;

/** The lesson plans in programme order, as they are numbered for the assistant and the author. */
export function inProgrammeOrder(plans: Json[], stubs: Json[]): Json[] {
  const place = new Map(stubs.map((s, i) => [s.moduleId, i]));
  const at = (p: Json) => place.get(p.moduleId) ?? stubs.length;
  return plans.slice().sort((a, b) => at(a) - at(b));
}

/** Only what can be edited in a pack; the rest is worked out from the approved assessment. */
const editablePack = (pack: Json) => ({
  moduleId: pack.moduleId,
  moduleCode: pack.moduleCode,
  variants: Object.fromEntries(
    Object.entries(pack.variants || {}).map(([name, v]: [string, Json]) => [
      name,
      Object.fromEntries(
        Object.keys(STEP12_EDITABLE_FIELDS).map((field) => [
          field,
          field.split('.').reduce((o, k) => o?.[k], v),
        ])
      ),
    ])
  ),
});

/** A step's editable content, read from wherever it is stored. */
export async function storedContent(workflow: Json, step: number): Promise<Json> {
  const data = workflow[`step${step}`];
  if (!data) return undefined;
  if (step === 10) {
    const plans = await loadModulePlans(String(workflow._id));
    return editableContent(10, {
      moduleLessonPlans: inProgrammeOrder(plans, data.moduleLessonPlans || []),
    });
  }
  if (step === 12) {
    const rows = await loadPackRows(String(workflow._id));
    return {
      moduleAssignmentPacks: hydratePackEntries(data.moduleAssignmentPacks || [], rows).map(
        editablePack
      ),
    };
  }
  const content = editableContent(step, data);
  // Step 2's attitudeItems is a copy of its competencies, kept for older readers.
  if (step === 2 && content.competencyItems?.length) delete content.attitudeItems;
  return content;
}

/** The modules whose code or title appears in the text. */
export function modulesNamed(modules: Json[], text: string): Json[] {
  const flat = text.toLowerCase().replace(/\s+/g, ' ');
  return modules.filter((m) => {
    const code = String(m.code || m.moduleCode || '').toLowerCase();
    const title = String(m.title || '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
    const coded =
      !!code &&
      new RegExp(`(^|[^a-z0-9])${code.replace(/[^a-z0-9]/g, '\\$&')}($|[^a-z0-9])`).test(flat);
    return coded || (title.length > 5 && flat.includes(title));
  });
}

/** The step's content for these modules only. Items that belong to no module are kept. */
export function contentForModules(content: Json, modules: Json[]): Json {
  const names = new Set(
    modules.flatMap((m) => [m.id, m.code, m.moduleCode]).filter((n) => n !== undefined)
  );
  const belongs = (item: Json): boolean => {
    if (!item || typeof item !== 'object') return true;
    const own = item.moduleId ?? (item.mlos ? item.id : undefined);
    if (own !== undefined && own !== null && own !== '') return names.has(own);
    const several = item.linkedModules || item.sourceModules;
    return !Array.isArray(several) || !several.length || several.some((n) => names.has(n));
  };
  return Object.fromEntries(
    Object.entries(content).map(([k, v]) => [k, Array.isArray(v) ? v.filter(belongs) : v])
  );
}

const words = (s: unknown) =>
  ` ${String(s ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

/**
 * The items a message names by id or by name, in full. Whatever else is shown short, the
 * assistant can then rewrite the item it was asked about, on any step.
 */
export function itemsNamed(
  step: number,
  content: Json,
  message: string,
  max = 40000
): Array<{ step: number; path: string; item: Json }> {
  const said = words(message);
  // A module's code names the module, not every item that belongs to it.
  const ids = IDS.filter((key) => key !== 'moduleCode');
  const found: Array<{ step: number; path: string; item: Json }> = [];
  let room = max;
  const isNamed = (item: Json) =>
    [...ids, ...NAMES, 'questionText'].some((key) => {
      const name = typeof item[key] === 'string' ? words(item[key]) : '  ';
      return name.length > (ids.includes(key) ? 3 : 5) && said.includes(name);
    });
  const walk = (value: Json, path: string) => {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (!item || typeof item !== 'object') continue;
        if (!isNamed(item)) walk(item, path);
        else if ((room -= size(item)) >= 0) found.push({ step, path, item });
      }
    } else if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) walk(inner, path ? `${path}.${key}` : key);
    }
  };
  walk(content, '');
  return found;
}

const size = (v: unknown) => JSON.stringify(v ?? null).length;

/**
 * The step the author is on: in full; else only the modules their message names; else with its
 * long texts cut, each cut marked; else names only.
 */
export function chatContent(
  step: number,
  content: Json,
  modules: Json[],
  message: string,
  max = CHAT_CONTENT_CHARS
): Json {
  if (size(content) <= max) return content;
  const named = modulesNamed(modules, message);
  const narrowed = named.length ? contentForModules(content, named) : content;
  if (step === 12) return size(narrowed) <= max ? narrowed : undefined;
  const shown = contentWithin(step, narrowed, max);
  if (size(shown.content) <= max) {
    return named.length
      ? { onlyModules: named.map((m) => m.code || m.moduleCode || m.title), ...shown.content }
      : shown.content;
  }
  return namesOnly(step, content, max);
}

/** The items of a step by id and name, for the steps the author is not on. */
export function namesOnly(step: number, content: Json, max = 20000): Json {
  const index = contentIndex(step, content);
  // Lists inside an item go first, then the end of the longest lists, saying how many.
  const lists = Object.keys(index).filter((k) => Array.isArray(index[k]));
  if (size(index) > max) {
    for (const k of lists) {
      index[k] = index[k].map((item: Json) =>
        item && typeof item === 'object'
          ? Object.fromEntries(Object.entries(item).filter(([, v]) => typeof v !== 'object'))
          : item
      );
    }
  }
  if (size(index) > max) {
    for (const k of lists) {
      const room = max / lists.length;
      let used = 0;
      const fits = index[k].findIndex((item: Json) => (used += size(item)) > room);
      if (fits < 0) continue;
      index[`${k}NotShown`] = index[k].length - fits;
      index[k] = index[k].slice(0, fits);
    }
  }
  return index;
}

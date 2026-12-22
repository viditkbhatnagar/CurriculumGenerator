/**
 * What Step 4's prompt is told about the checks that code runs on its answer, and which modules
 * are asked for once more when the answer fails them.
 *
 * Rejin sir, 22 December 2026 ("it should be better than whatever you get by straight away
 * prompting into GPT"). On the private-hospital diploma of 21 December, five Step 4 attempts in
 * five were refused by the level-progression check of 2 November (services/step4Progression),
 * a rule the prompt never stated; and every 100-hour module came back with two outcomes, because
 * the only number the prompt gave was "usually 2-5" and the check accepted two for any size.
 * The check itself is unchanged: the model is now told the rule, and a module that still fails
 * is asked for once more. Pure, so it can be tested.
 */
import { MAX_BLOOM_DROP } from './step4Progression';

/** The fewest outcomes a module of this many hours may have. */
export function minOutcomesFor(totalHours: unknown): number {
  const hours = Number(totalHours) || 0;
  if (hours >= 200) return 4;
  if (hours >= 80) return 3;
  return 2;
}

export const OUTCOME_COUNT_RULE =
  'A module of 80 hours or more needs at least 3 outcomes, and one of 200 hours or more at least 4; a smaller module needs at least 2. Each outcome is a distinct assessable capability, not a restatement of another. Between them, the outcomes of a module cover every subject its title names: add an outcome rather than leave a subject of the title without one.';

/** The alignment rule untaughtTopics checks, in the words the model is given. */
export const TOPIC_RULE =
  'Checked by code: every topic of a module is taught by at least one of its outcomes, which names that subject. A module therefore has as many outcomes as it has topics, unless one outcome plainly names two.';

/** The progression rule as progressionAudit applies it, in the words the model is given. */
export const LEVEL_RULE = `LEVEL PROGRESSION, checked by code after you answer (order: remember, understand, apply, analyze, evaluate, create):
- Average the levels of each module's outcomes. No module may average more than ${MAX_BLOOM_DROP} level${MAX_BLOOM_DROP === 1 ? '' : 's'} below the module before it.
- Every module marked "late" must have at least one outcome at the highest level any module in the programme uses. If one module has a "create" outcome, every late module needs one.
- The final module must not average below the first module.
Meet this by giving later modules more demanding outcomes for their own subject, not by lowering earlier modules.`;

const hoursOf = (m: any): number =>
  Number(m?.totalHours) ||
  (Number(m?.contactHours) || 0) + (Number(m?.selfStudyHours ?? m?.independentHours) || 0);

/** Modules with fewer outcomes than their size calls for, each with the sentence to send back. */
export function modulesShortOfOutcomes(modules: any[]): { code: string; problem: string }[] {
  return (modules || [])
    .filter((m) => (m?.mlos || []).length < minOutcomesFor(hoursOf(m)))
    .map((m) => ({
      code: String(m.code || m.id),
      problem: `${m.code || m.id} has ${(m.mlos || []).length} outcome${(m.mlos || []).length === 1 ? '' : 's'}; a module of ${hoursOf(m)} hours needs at least ${minOutcomesFor(hoursOf(m))}`,
    }));
}

/** One line per module: the levels its outcomes use, so a repair can see the whole sequence. */
export function levelSummary(modules: any[]): string {
  return (modules || [])
    .map(
      (m) =>
        `${m.code || m.id}${m.phase ? ` (${m.phase})` : ''}: ${(m.mlos || []).map((o: any) => o?.bloomLevel).join(', ') || 'no outcomes'}`
    )
    .join('\n');
}

const wordsOf = (text: unknown): Set<string> =>
  new Set(
    String(text || '')
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length > 3)
  );

/** The module whose title and topics share most words with a statement; the last when none does. */
// ponytail: word overlap picks the module; a subject expert moves the outcome if it sits better elsewhere.
function closestModule(modules: any[], statement: unknown): string {
  const want = wordsOf(statement);
  const score = (m: any) =>
    [
      ...wordsOf(`${m?.title} ${(m?.topics || []).map((t: any) => t?.title || t).join(' ')}`),
    ].filter((w) => want.has(w)).length;
  const best = modules.reduce((x, y) => (score(y) > score(x) ? y : x), modules[modules.length - 1]);
  return String(best?.code || best?.moduleCode || '');
}

/**
 * The essential Step 2 items no module outcome links, each with the module asked to take it. On
 * the hospital diploma, 2 of 3 attempts after the level fix still left one essential item unlinked
 * although the prompt said every one must be.
 */
export function unlinkedEssentials(
  modules: any[],
  essentialItems: { id: string; statement?: string }[]
): { code: string; problem: string }[] {
  const list = modules || [];
  if (!list.length) return [];
  const carried = new Set(
    list.flatMap((m) =>
      (m?.mlos || []).flatMap((o: any) => [...(o?.competencyLinks || []), ...(o?.linkedKSCs || [])])
    )
  );
  return (essentialItems || [])
    .filter((item) => item?.id && !carried.has(item.id))
    .map((item) => {
      const code = closestModule(list, item.statement);
      return {
        code,
        problem: `No module outcome is linked to essential item ${item.id} ("${item.statement || ''}"): ${code} needs an outcome that teaches it, with ${item.id} in its linkedKSCs`,
      };
    });
}

/** The programme outcomes no module outcome supports, each with the module asked to take it. */
export function unlinkedProgrammeOutcomes(
  modules: any[],
  outcomes: { id?: string; code?: string; statement?: string }[]
): { code: string; problem: string }[] {
  const list = modules || [];
  if (!list.length) return [];
  const carried = new Set(
    list.flatMap((m) => (m?.mlos || []).flatMap((o: any) => (o?.linkedPLOs || []).map(String)))
  );
  return (outcomes || [])
    .map((o) => ({ id: String(o?.code || o?.id || ''), statement: o?.statement }))
    .filter((o) => o.id && !carried.has(o.id))
    .map((o) => {
      const code = closestModule(list, o.statement);
      return {
        code,
        problem: `No module outcome supports programme outcome ${o.id} ("${o.statement || ''}"): ${code} needs an outcome that does, with ${o.id} in its linkedPLOs`,
      };
    });
}

const stemsOf = (text: unknown): Set<string> =>
  new Set([...wordsOf(text)].map((w) => w.slice(0, 5)));

/**
 * A module's topics that none of its outcomes teaches. On the hospital diploma of 22 December each
 * module listed four topics against three outcomes, and human resource management, facility
 * management and performance indicators were taught with no outcome to assess them.
 */
// ponytail: a topic counts as taught when one outcome shares more than half of its words (first five
// letters); a topic-to-outcome link stated in the answer and checked here would replace this.
export function untaughtTopics(modules: any[]): { code: string; problem: string }[] {
  return (modules || []).flatMap((m) => {
    const code = String(m?.code || m?.moduleCode || '');
    const outcomes: Set<string>[] = (m?.mlos || []).map((o: any) => stemsOf(o?.statement));
    return (m?.topics || [])
      .map((t: any) => String(t?.title || t || ''))
      .filter((title: string) => {
        const want = [...stemsOf(title)];
        return (
          want.length > 0 &&
          !outcomes.some((o) => want.filter((w) => o.has(w)).length * 2 > want.length)
        );
      })
      .map((title: string) => ({
        code,
        problem: `No outcome of ${code} teaches its topic "${title}": add an outcome that names that subject, or widen one so that it does. Keep the topic`,
      }));
  });
}

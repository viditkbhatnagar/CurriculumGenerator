/**
 * Steps 6-14 go out of date when Step 5's sources change (Logan Pacey's developer spec section 5,
 * 25 November 2026): "The latest saved Step 5 version is the source list every later step uses.
 * When Step 5 changes, each later step is marked 'Out of date: sources changed' and loses its
 * approval. Later steps are not regenerated automatically."
 *
 * The source list is fingerprinted on every save that touches Step 5 (a model hook), so a
 * regeneration, an edit, an added source or a restored version all count, whichever route made
 * them. A step stops being out of date when it is generated again or approved again after review.
 *
 * Step 11's slides go out of date the same way when the lessons they were made from change
 * (step10Store.writeRow). On two fashion diplomas the lesson plans were replaced in July 2026 and
 * the June slides stayed, under the new lesson titles, until the LMS import showed it (Sumith,
 * 24 December 2026). Step 11 keeps its approval: a reworded objective needs a look, not new slides.
 *
 * Pure, so it can be tested.
 */
import { createHash } from 'crypto';
import { hasBeenGenerated } from './stepGating';

export const FIRST_DEPENDENT_STEP = 6;
export const LAST_STEP = 14;
export const SOURCES_CHANGED = 'Out of date: sources changed';
export const LESSONS_CHANGED = 'Out of date: lesson plans changed';

export interface StaleMark {
  reason: 'sources' | 'lessons';
  message: string;
  at: string;
}

/** A fingerprint of the source list later steps use, or null when Step 5 has none. */
export function sourcesSignature(step5: any): string | null {
  const sources = step5?.sources;
  if (!Array.isArray(sources) || !sources.length) return null;
  const rows = sources
    .map((s: any) =>
      [s?.id, s?.moduleId, s?.title, s?.url || s?.doi, s?.year, (s?.linkedMLOs || []).join(',')]
        .map((v) => String(v ?? ''))
        .join('|')
    )
    .sort();
  return createHash('sha1').update(rows.join('\n')).digest('hex');
}

/**
 * Marks every later step that has content as out of date and removes its approval. Returns the
 * steps marked. Mutates the workflow document it is given (a Mongoose document in the save hook).
 */
export function markStaleAfterSources(workflow: any, at: Date = new Date()): number[] {
  const marked: number[] = [];
  const stale = { ...(workflow.staleSteps || {}) };
  for (let step = FIRST_DEPENDENT_STEP; step <= LAST_STEP; step += 1) {
    if (!hasBeenGenerated(workflow, step)) continue;
    stale[step] = { reason: 'sources', message: SOURCES_CHANGED, at: at.toISOString() };
    const progress = (workflow.stepProgress || []).find((p: any) => p.step === step);
    if (progress?.status === 'approved') progress.status = 'completed';
    const doc = workflow[`step${step}`];
    if (doc && typeof doc === 'object' && (doc.approvedAt || doc.approvedBy)) {
      delete doc.approvedAt;
      delete doc.approvedBy;
      workflow.markModified?.(`step${step}`);
    }
    marked.push(step);
  }
  if (marked.length) {
    workflow.staleSteps = stale;
    workflow.markModified?.('staleSteps');
    workflow.markModified?.('stepProgress');
  }
  return marked;
}

/** What slides are written from: which lessons there are, what each is about and its objectives. */
export function lessonsSignature(lessons: any[] | undefined): string {
  return (lessons || [])
    .map((l) =>
      JSON.stringify([l?.lessonId, l?.lessonTitle, l?.topicCoverage?.exactTopic, l?.objectives])
    )
    .sort()
    .join('\n');
}

/** A step generated or approved again is current. */
export function clearStale(workflow: any, step: number): void {
  if (!workflow?.staleSteps?.[step]) return;
  const next = { ...workflow.staleSteps };
  delete next[step];
  workflow.staleSteps = next;
  workflow.markModified?.('staleSteps');
}

/** Out-of-date steps for the export's Unresolved Issues. */
export function staleIssues(staleSteps: Record<string, StaleMark> | undefined): string[] {
  return Object.entries(staleSteps || {})
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(
      ([step, mark]) =>
        `Step ${step} is out of date: ${
          mark.reason === 'lessons' ? "Step 10's lesson plans" : "Step 5's sources"
        } changed on ${String(mark.at).slice(0, 10)} after it was generated. Regenerate it, or review and approve it again.`
    );
}

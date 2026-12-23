/**
 * Off-document storage for Step 11 PowerPoint slide content.
 *
 * The whole curriculum lives in a single MongoDB document, which is capped at
 * 16MB. A large programme generates hundreds of PPT decks (thousands of slides
 * of titles, bullets and speaker notes) and that bulk pushed the document past
 * the limit, so every save failed — the module never marked complete and
 * generation looped (and Step 12 saves failed too).
 *
 * We therefore keep only lightweight slide STUBS (slideNumber + slideType, for the UI
 * preview) plus the deck metadata in Mongo, and archive the full deck content to S3 (one
 * object per module). Every reader of slide text restores it: `hydrateModuleDecks` for one
 * module, `withSlides` for a whole workflow (the LMS import).
 */
import { PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getS3Client, isS3Configured } from './s3Service';
import config from '../config';
import { loggingService } from './loggingService';

/** S3 key for a module's full PPT decks: one per module, or one per saved edit of it. */
function deckKey(workflowId: string, moduleId: string, edit = ''): string {
  return `ppt-decks/${workflowId}/${encodeURIComponent(String(moduleId))}${edit && `.${edit}`}.json`;
}

/** A slide carries heavy content fields; a stub keeps only what the UI needs. */
function isHeavySlide(s: any): boolean {
  return !!s && (s.content !== undefined || s.speakerNotes !== undefined || s.visualSuggestion);
}

function stubSlide(s: any): any {
  return { slideNumber: s?.slideNumber, slideType: s?.slideType };
}

async function bodyToString(body: any): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array>) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf-8');
}

/**
 * Archive a module's full deck content to S3 and return a copy with each deck's
 * slides reduced to stubs and a `slidesS3Key` marker set. If S3 is not
 * configured the module is returned unchanged (the caller still saves — the doc
 * may be large, but we never silently drop data). Returns the input unchanged if
 * there is no heavy content to offload.
 *
 * `edit` names a separate object, so the one a saved version of Step 11 points to is kept and
 * the edit can be undone.
 */
export async function offloadModuleDecks(
  workflowId: string,
  mod: any,
  edit?: string
): Promise<any> {
  if (!mod || !Array.isArray(mod.pptDecks) || mod.pptDecks.length === 0) return mod;

  const hasHeavy = mod.pptDecks.some((d: any) => (d?.slides || []).some(isHeavySlide));
  if (!hasHeavy) return mod; // already stubbed / nothing to do

  if (!isS3Configured()) {
    loggingService.warn('S3 not configured — Step 11 decks kept inline (document may be large)', {
      workflowId,
      moduleId: mod.moduleId,
    });
    return mod;
  }

  const fullDecks = mod.pptDecks.map((d: any) => ({ deckId: d.deckId, slides: d.slides || [] }));
  const key = deckKey(workflowId, mod.moduleId, edit);
  try {
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: config.s3.bucket,
        Key: key,
        Body: JSON.stringify(fullDecks),
        ContentType: 'application/json',
      })
    );
  } catch (err: any) {
    // Never lose data: if the archive write fails, keep the decks inline.
    loggingService.error('Failed to archive Step 11 decks to S3 — keeping inline', {
      workflowId,
      moduleId: mod.moduleId,
      error: err?.message || String(err),
    });
    return mod;
  }

  return {
    ...mod,
    slidesS3Key: key,
    pptDecks: mod.pptDecks.map((d: any) => ({
      ...d,
      slides: (d.slides || []).map(stubSlide),
    })),
  };
}

/**
 * Restore a module's full slide content from S3. No-op when the module was never
 * offloaded (legacy inline decks) or S3 is unavailable. Falls back to whatever is
 * inline on any S3 error so a reader degrades rather than crashes.
 */
export async function hydrateModuleDecks(mod: any): Promise<any> {
  if (!mod?.slidesS3Key || !isS3Configured()) return mod;
  try {
    const out = await getS3Client().send(
      new GetObjectCommand({ Bucket: config.s3.bucket, Key: mod.slidesS3Key })
    );
    const full: Array<{ deckId: string; slides: any[] }> = JSON.parse(await bodyToString(out.Body));
    const byDeck = new Map(full.map((x) => [x.deckId, x.slides]));
    return {
      ...mod,
      pptDecks: (mod.pptDecks || []).map((d: any) => ({
        ...d,
        slides: byDeck.get(d.deckId) || d.slides || [],
      })),
    };
  } catch (err: any) {
    loggingService.error('Failed to hydrate Step 11 decks from S3', {
      key: mod.slidesS3Key,
      error: err?.message || String(err),
    });
    return mod;
  }
}

/**
 * A plain workflow with every module's slides restored, for a reader that needs the whole
 * course at once. Courses reached the LMS with empty slides from 17 June 2026, when slides
 * moved to S3, until 23 December: the import reads GET /workflow/:id, which sent the stubs.
 *
 * A module whose slides could not be restored is named in `step11.modulesWithoutSlides`, so
 * the reader can tell "not available just now" from "this course has empty slides". A lesson that
 * has no deck at all is named in `step11.lessonsWithoutSlides`.
 */
export async function withSlides(plain: any): Promise<any> {
  const entries: any[] = plain?.step11?.modulePPTDecks || [];
  if (!entries.length) return plain;
  const modulePPTDecks = await Promise.all(entries.map(hydrateModuleDecks));
  const isStub = (s: any) => !!s && !s.title && !isHeavySlide(s);
  const modulesWithoutSlides = modulePPTDecks
    .filter((m) => (m?.pptDecks || []).some((d: any) => (d?.slides || []).some(isStub)))
    .map((m) => m.moduleCode || m.moduleId);
  if (modulesWithoutSlides.length) {
    loggingService.error('Slides missing from a full course response', {
      workflowId: String(plain._id),
      modulesWithoutSlides,
    });
  }
  const withDeck = new Set(modulePPTDecks.flatMap((m) => m?.pptDecks || []).map((d) => d.lessonId));
  const lessonsWithoutSlides = (plain.step10?.moduleLessonPlans || []).flatMap((m: any) =>
    (m?.lessons || [])
      .filter((l: any) => !withDeck.has(l.lessonId))
      .map((l: any) => ({
        moduleCode: m.moduleCode,
        lessonId: l.lessonId,
        lessonTitle: l.lessonTitle,
      }))
  );
  return {
    ...plain,
    step11: { ...plain.step11, modulePPTDecks, modulesWithoutSlides, lessonsWithoutSlides },
  };
}

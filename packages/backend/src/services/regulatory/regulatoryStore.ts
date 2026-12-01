/**
 * Downloading, storing and re-checking the official documents in the regulatory knowledge base
 * (models/RegulatoryDocument; Logan Pacey's spec section 4).
 *
 * The original file is kept as published (S3). A change is detected by fingerprint: a PDF's bytes,
 * or an HTML page's readable text (so a page's changing menus and scripts are not mistaken for a
 * change in the law). A changed document is stored again, its previous file kept in the change log,
 * and marked "changed" until someone reviews it.
 */
import { createHash } from 'crypto';
import * as cheerio from 'cheerio';
import { loggingService } from '../loggingService';
import { findAuthority } from './manifest';
import { isS3Configured, uploadBuffer } from '../s3Service';
import {
  IRegulatoryDocument,
  REFRESH_MONTHS,
  RegulatoryDocument,
  RegulatoryJurisdiction,
  REGULATORY_RULES,
  RegulatoryRule,
} from '../../models/RegulatoryDocument';

const FETCH_TIMEOUT_MS = 120_000;
const MAX_BYTES = 60 * 1024 * 1024;
const USER_AGENT =
  'Mozilla/5.0 (compatible; CurriculumGenerator-RegulatoryKB/1.0; official guidance archive)';

export interface ManifestDocument {
  authority: string;
  title: string;
  url: string;
  aliases?: string[];
  format?: string;
  language?: string;
  versionOrInForce?: string;
  rules?: string[];
  keyRule?: string;
  summaryEn?: string;
}

export interface ManifestJurisdiction {
  code: string;
  name: string;
  system: string;
  authorities?: Array<{ name: string; type: string; website?: string }>;
  documents?: ManifestDocument[];
  gaps?: Array<{ rule: string; note: string }>;
}

// ── Pure helpers ──────────────────────────────────────────────────────────────

export const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

/** The readable text of an HTML page, without scripts, styles, navigation and whitespace noise. */
export function htmlText(html: string): string {
  const $ = cheerio.load(html);
  $('script, style, noscript, nav, header, footer, iframe, svg, form').remove();
  const main = $('main').text() || $('article').text() || $('body').text() || $.root().text();
  return main.replace(/\s+/g, ' ').trim();
}

export function formatOf(contentType: string, url: string): 'pdf' | 'html' | 'other' {
  const ct = contentType.toLowerCase();
  if (ct.includes('pdf') || /\.pdf($|\?)/i.test(url)) return 'pdf';
  if (ct.includes('html') || ct.includes('xml') || ct.startsWith('text/')) return 'html';
  return 'other';
}

/** What a refresh compares: a PDF's bytes, a page's text. */
export function fingerprintOf(body: Buffer, format: string): string {
  return format === 'html' ? sha256(htmlText(body.toString('utf8'))) : sha256(body);
}

export function nextDue(from: Date, months = REFRESH_MONTHS): Date {
  const d = new Date(from);
  d.setMonth(d.getMonth() + months);
  return d;
}

export const validRules = (rules: unknown): RegulatoryRule[] =>
  (Array.isArray(rules) ? rules : []).filter((r): r is RegulatoryRule =>
    (REGULATORY_RULES as readonly string[]).includes(r)
  );

// ── Fetching and storing ──────────────────────────────────────────────────────

const ECFR_VERSIONED =
  /^https:\/\/www\.ecfr\.gov\/api\/versioner\/v1\/full\/(\d{4}-\d{2}-\d{2})\/title-(\d+)\.xml/;

/**
 * eCFR's API serves a regulation as of a date and has no "current"; a refresh of a dated URL would
 * fetch the same frozen text for ever. The date is replaced by the title's latest "up to date as of".
 */
export async function currentUrl(url: string): Promise<string> {
  const m = ECFR_VERSIONED.exec(url);
  if (!m) return url;
  try {
    const res = await fetch('https://www.ecfr.gov/api/versioner/v1/titles.json', {
      headers: { 'User-Agent': USER_AGENT },
    });
    const titles: any[] = (await res.json())?.titles || [];
    const latest = titles.find((t) => String(t.number) === m[2])?.up_to_date_as_of;
    return latest ? url.replace(`/full/${m[1]}/`, `/full/${latest}/`) : url;
  } catch {
    return url;
  }
}

export async function fetchOfficial(url: string): Promise<{ body: Buffer; contentType: string }> {
  url = await currentUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/pdf,text/html,*/*' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > MAX_BYTES) throw new Error(`larger than ${MAX_BYTES / 1024 / 1024} MB`);
    if (!body.length) throw new Error('empty response');
    return { body, contentType: res.headers.get('content-type') || '' };
  } finally {
    clearTimeout(timer);
  }
}

async function storeFile(
  doc: { jurisdiction: string; title: string },
  body: Buffer,
  format: string,
  contentType: string
) {
  if (!isS3Configured()) return null;
  const ext = format === 'pdf' ? '.pdf' : format === 'html' ? '.html' : '';
  const name = `${doc.jurisdiction}-${doc.title}`.replace(/[^\w.-]+/g, '_').slice(0, 120) + ext;
  const stored = await uploadBuffer(body, name, contentType || 'application/octet-stream', {
    collection: 'regulatory',
    jurisdiction: doc.jurisdiction,
    sha256: sha256(body),
  });
  return { key: stored.fileId, mimeType: stored.mimeType, size: stored.size, sha256: sha256(body) };
}

/**
 * Adds or updates a jurisdiction's authorities, gaps and documents from a research manifest, and
 * downloads every document. A document already stored is only re-downloaded when it changed.
 */
export async function ingestJurisdiction(j: ManifestJurisdiction): Promise<{
  stored: number;
  unchanged: number;
  failed: Array<{ url: string; error: string }>;
}> {
  await RegulatoryJurisdiction.updateOne(
    { code: j.code },
    {
      $set: {
        name: j.name,
        system: j.system,
        authorities: j.authorities || [],
        gaps: j.gaps || [],
        reviewedAt: new Date(),
      },
    },
    { upsert: true }
  );
  const result = { stored: 0, unchanged: 0, failed: [] as Array<{ url: string; error: string }> };
  for (const d of j.documents || []) {
    if (!d?.url || !d.title) continue;
    const existing = await RegulatoryDocument.findOne({ jurisdiction: j.code, officialUrl: d.url });
    const meta = {
      jurisdictionName: j.name,
      authority: d.authority,
      authorityType:
        findAuthority(j.authorities, d.authority)?.type || existing?.authorityType || 'ministry',
      title: d.title,
      aliases: d.aliases || [],
      language: d.language || 'en',
      versionOrInForce: d.versionOrInForce,
      rules: validRules(d.rules),
      keyRule: d.keyRule,
      summaryEn: d.summaryEn,
      // Always a condensation or translation of the official text, never the text itself.
      summaryIsTranslation: true,
      summarySource:
        (d.language || 'en') === 'en'
          ? 'English summary of the official text (not the official wording)'
          : `English summary translated from the ${d.language} original (not an official translation)`,
    };
    const doc =
      existing ||
      new RegulatoryDocument({ jurisdiction: j.code, officialUrl: d.url, changeLog: [] });
    Object.assign(doc, meta);
    const outcome = await checkDocument(doc, { first: !existing });
    if (outcome === 'unreachable') {
      result.failed.push({
        url: d.url,
        error: doc.changeLog[doc.changeLog.length - 1]?.detail || '',
      });
    } else if (outcome === 'unchanged') {
      result.unchanged += 1;
    } else {
      result.stored += 1;
    }
  }
  return result;
}

/**
 * Downloads a document and compares it with the stored version. Saves the document. Returns what
 * happened: 'downloaded' (first time), 'changed', 'unchanged' or 'unreachable'.
 */
export async function checkDocument(
  doc: IRegulatoryDocument,
  { first = false }: { first?: boolean } = {}
): Promise<'downloaded' | 'changed' | 'unchanged' | 'unreachable'> {
  const now = new Date();
  doc.lastCheckedAt = now;
  doc.nextCheckDue = nextDue(now);
  try {
    const { body, contentType } = await fetchOfficial(doc.officialUrl);
    const format = formatOf(contentType, doc.officialUrl);
    const fingerprint = fingerprintOf(body, format);
    if (!first && doc.fingerprint && fingerprint === doc.fingerprint && doc.file?.key) {
      doc.changeLog.push({ at: now, kind: 'unchanged', sha256: fingerprint });
      doc.checkStatus = doc.checkStatus === 'changed' ? 'changed' : 'current';
      await doc.save();
      return 'unchanged';
    }
    const file = await storeFile(doc, body, format, contentType);
    const kind = first || !doc.fingerprint ? 'downloaded' : 'changed';
    doc.changeLog.push({
      at: now,
      kind,
      sha256: fingerprint,
      fileKey: file?.key,
      detail:
        kind === 'changed'
          ? `The published text changed; the previous file is ${doc.file?.key || 'not stored'}. Review the summary.`
          : file
            ? undefined
            : 'Storage is not configured; the fingerprint was recorded without a copy.',
    });
    doc.format = format;
    doc.fingerprint = fingerprint;
    if (file) doc.file = file;
    if (kind === 'downloaded') doc.downloadedAt = now;
    doc.checkStatus = kind === 'changed' ? 'changed' : 'current';
    await doc.save();
    return kind;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    doc.changeLog.push({ at: now, kind: 'unreachable', detail });
    // A copy already stored stays valid (its status is kept); never stored means unreachable.
    if (!doc.file?.key) doc.checkStatus = 'unreachable';
    await doc.save();
    loggingService.warn('Regulatory document could not be fetched', {
      url: doc.officialUrl,
      detail,
    });
    return 'unreachable';
  }
}

/** Every document due for its six-monthly check (or flagged urgent), checked now. */
export async function refreshDue(limit = 200) {
  const due = await RegulatoryDocument.find({ nextCheckDue: { $lte: new Date() } }).limit(limit);
  const counts = { checked: 0, changed: 0, unreachable: 0 };
  for (const doc of due) {
    const outcome = await checkDocument(doc);
    counts.checked += 1;
    if (outcome === 'changed') counts.changed += 1;
    if (outcome === 'unreachable') counts.unreachable += 1;
  }
  if (counts.checked) loggingService.info('Regulatory knowledge base refreshed', counts);
  return counts;
}

/**
 * "Straight away when a law is known to change" (spec section 4): makes the matching documents due
 * now, so the next refresh run checks them.
 */
export async function markUrgent(
  filter: { jurisdiction?: string; documentId?: string },
  reason: string
) {
  const query: Record<string, unknown> = {};
  if (filter.documentId) query._id = filter.documentId;
  if (filter.jurisdiction) query.jurisdiction = filter.jurisdiction;
  if (!Object.keys(query).length) return 0;
  const res = await RegulatoryDocument.updateMany(query, {
    $set: { nextCheckDue: new Date() },
    $push: { changeLog: { at: new Date(), kind: 'urgent', detail: reason.slice(0, 500) } },
  });
  return res.modifiedCount;
}

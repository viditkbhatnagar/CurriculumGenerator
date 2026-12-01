/**
 * Loading the committed research manifests (src/data/regulatory/*.json) into the regulatory
 * knowledge base, from the command line (scripts/ingestRegulatoryKb.ts) or the server
 * (POST /api/v3/regulatory/ingest). Each manifest is checked first; nothing loads if one fails.
 */
import fs from 'fs';
import path from 'path';
import { loggingService } from '../loggingService';
import { manifestProblems, ManifestProblem } from './manifest';
import { ingestJurisdiction, ManifestJurisdiction } from './regulatoryStore';
import { clearSourceLinkCache } from './sourceLinks';

const DATA_DIR = path.join(__dirname, '..', '..', 'data', 'regulatory');

export function loadManifests(only: string[] = []): ManifestJurisdiction[] {
  const wanted = new Set(only);
  return fs
    .readdirSync(DATA_DIR)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8')).jurisdictions || [])
    .filter((j: ManifestJurisdiction) => !wanted.size || wanted.has(j.code));
}

export interface IngestReport {
  jurisdictions: Array<{ code: string; stored: number; unchanged: number; failed: number }>;
  failed: Array<{ jurisdiction: string; url: string; error: string }>;
  problems: ManifestProblem[];
}

export async function ingestManifests(
  only: string[] = [],
  log = (_line: string) => {}
): Promise<IngestReport> {
  const jurisdictions = loadManifests(only);
  const report: IngestReport = {
    jurisdictions: [],
    failed: [],
    problems: manifestProblems(jurisdictions),
  };
  if (report.problems.length) return report;
  for (const j of jurisdictions) {
    const r = await ingestJurisdiction(j);
    report.jurisdictions.push({
      code: j.code,
      stored: r.stored,
      unchanged: r.unchanged,
      failed: r.failed.length,
    });
    report.failed.push(...r.failed.map((f) => ({ jurisdiction: j.code, ...f })));
    log(
      `${j.code.padEnd(7)} stored ${r.stored}, unchanged ${r.unchanged}, failed ${r.failed.length}`
    );
  }
  clearSourceLinkCache();
  return report;
}

/** One server-side run at a time; its last report is kept for GET /ingest. */
let running: Promise<IngestReport> | null = null;
let last: { startedAt: string; finishedAt?: string; report?: IngestReport; error?: string } | null =
  null;

export function startIngest(only: string[]): { started: boolean; status: typeof last } {
  if (running) return { started: false, status: last };
  last = { startedAt: new Date().toISOString() };
  running = ingestManifests(only)
    .then((report) => {
      last = { ...last!, finishedAt: new Date().toISOString(), report };
      loggingService.info('Regulatory knowledge base ingested', {
        jurisdictions: report.jurisdictions.length,
        failed: report.failed.length,
      });
      return report;
    })
    .catch((error) => {
      last = {
        ...last!,
        finishedAt: new Date().toISOString(),
        error: String(error?.message || error),
      };
      throw error;
    })
    .finally(() => {
      running = null;
    }) as Promise<IngestReport>;
  running.catch(() => undefined);
  return { started: true, status: last };
}

export const ingestStatus = () => ({ running: !!running, ...(last || {}) });

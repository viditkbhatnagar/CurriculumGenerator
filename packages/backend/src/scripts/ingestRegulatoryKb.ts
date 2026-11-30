/**
 * Loads the regulatory knowledge base from the research manifests in src/data/regulatory/*.json:
 * checks each manifest, records every jurisdiction's authorities and gaps, and downloads every
 * document (original file to S3, metadata and English summary to MongoDB).
 *
 *   npx tsx src/scripts/ingestRegulatoryKb.ts            all manifests
 *   npx tsx src/scripts/ingestRegulatoryKb.ts NL HU      only these jurisdictions
 *
 * Safe to run again: a stored document is only re-downloaded when it changed.
 */
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import config from '../config';
import { ingestJurisdiction, ManifestJurisdiction } from '../services/regulatory/regulatoryStore';
import { manifestProblems } from '../services/regulatory/manifest';

async function main() {
  const only = new Set(process.argv.slice(2));
  const dir = path.join(__dirname, '..', 'data', 'regulatory');
  const jurisdictions: ManifestJurisdiction[] = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).jurisdictions || [])
    .filter((j: ManifestJurisdiction) => !only.size || only.has(j.code));

  const problems = manifestProblems(jurisdictions);
  if (problems.length) {
    console.error('Manifest problems; nothing was loaded:');
    for (const p of problems) console.error(`  ${p.jurisdiction} ${p.url || ''}: ${p.problem}`);
    process.exit(1);
  }

  await mongoose.connect(config.database.mongoUri);
  let stored = 0;
  let unchanged = 0;
  const failed: Array<{ jurisdiction: string; url: string; error: string }> = [];
  for (const j of jurisdictions) {
    const r = await ingestJurisdiction(j);
    stored += r.stored;
    unchanged += r.unchanged;
    failed.push(...r.failed.map((f) => ({ jurisdiction: j.code, ...f })));
    console.log(
      `${j.code.padEnd(7)} stored ${r.stored}, unchanged ${r.unchanged}, failed ${r.failed.length}`
    );
  }
  console.log(
    `\n${jurisdictions.length} jurisdictions: ${stored} stored, ${unchanged} unchanged, ${failed.length} failed`
  );
  for (const f of failed) console.log(`  FAILED ${f.jurisdiction} ${f.url}: ${f.error}`);
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

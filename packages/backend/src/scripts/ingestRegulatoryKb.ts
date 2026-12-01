/**
 * Loads the regulatory knowledge base from the research manifests in src/data/regulatory/*.json
 * (services/regulatory/ingest). The server can do the same: POST /api/v3/regulatory/ingest.
 *
 *   npx tsx src/scripts/ingestRegulatoryKb.ts            all manifests
 *   npx tsx src/scripts/ingestRegulatoryKb.ts NL HU      only these jurisdictions
 *
 * Safe to run again: a stored document is only re-downloaded when it changed.
 */
import mongoose from 'mongoose';
import config from '../config';
import { ingestManifests } from '../services/regulatory/ingest';

async function main() {
  await mongoose.connect(config.database.mongoUri);
  const report = await ingestManifests(process.argv.slice(2), (line) => console.log(line));
  if (report.problems.length) {
    console.error('Manifest problems; nothing was loaded:');
    for (const p of report.problems)
      console.error(`  ${p.jurisdiction} ${p.url || ''}: ${p.problem}`);
    process.exitCode = 1;
  }
  const stored = report.jurisdictions.reduce((n, j) => n + j.stored, 0);
  const unchanged = report.jurisdictions.reduce((n, j) => n + j.unchanged, 0);
  console.log(
    `\n${report.jurisdictions.length} jurisdictions: ${stored} stored, ${unchanged} unchanged, ${report.failed.length} failed`
  );
  for (const f of report.failed) console.log(`  FAILED ${f.jurisdiction} ${f.url}: ${f.error}`);
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

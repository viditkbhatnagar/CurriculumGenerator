/**
 * The ingest manifest gives each stored document its address, publisher and year
 * (scripts/ingestKnowledgeBase --manifest), which Step 5 needs to cite it.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { manifestYear, readManifest } from '../scripts/ingestKnowledgeBase';

describe('ingest manifest', () => {
  it('takes the year from the page date, else from the title', () => {
    expect(manifestYear({ pageUpdated: '2026-12-01' })).toBe(2026);
    expect(manifestYear({ pageUpdated: '2023-01' })).toBe(2023);
    expect(manifestYear({ pageUpdated: 'v2.0', title: 'Occupational standard ST1031' })).toBe(
      undefined
    );
    expect(manifestYear({ title: 'Framework 2018-2025' })).toBe(2018);
  });

  it('maps saved files to address, publisher and year, skipping entries never saved', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kb-')), 'm.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        sources: [
          {
            savedAs: 'Standards/x/NIST.pdf',
            url: 'https://nvlpubs.nist.gov/a.pdf',
            publisher: 'NIST',
            pageUpdated: '2023-01',
          },
          { url: 'https://example.org/held', result: 'held' },
        ],
      })
    );
    const map = readManifest(file);
    expect([...map.entries()]).toEqual([
      [
        'Standards/x/NIST.pdf',
        { url: 'https://nvlpubs.nist.gov/a.pdf', publisher: 'NIST', year: 2023 },
      ],
    ]);
    expect(readManifest(undefined).size).toBe(0);
  });
});

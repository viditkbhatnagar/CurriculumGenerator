import fs from 'fs';
import path from 'path';
import { priceKeyFor } from '../utils/modelPricing';

// Shut down by OpenAI on 11 December 2026 (gpt-5 family) and 14 January 2027 (gpt-4o family).
const ASKS_FOR_RETIRED = /(?:\|\||=|model:)\s*['"](?:gpt-4o(?:-mini)?|gpt-5(?:-mini|-nano)?)['"]/;
const SRC = path.join(__dirname, '..');
// Old names stay in the price table, for the calls already in the cost log.
const SKIP = /__tests__|[\\/](scripts|examples)[\\/]|modelPricing\.ts$/;

const filesIn = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesIn(full) : full.endsWith('.ts') ? [full] : [];
  });

it('no running code asks for a model OpenAI has shut down', () => {
  const found = filesIn(SRC)
    .filter((file) => !SKIP.test(file))
    .filter((file) => ASKS_FOR_RETIRED.test(fs.readFileSync(file, 'utf8')))
    .map((file) => path.relative(SRC, file));
  expect(found).toEqual([]);
});

it('prices the models the live site uses', () => {
  for (const model of ['gpt-6.2-sol', 'gpt-5.6-luna', 'text-embedding-3-large']) {
    expect(priceKeyFor(model)).toBe(model);
  }
});

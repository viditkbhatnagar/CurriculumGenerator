/**
 * Checking a research manifest before it goes into the regulatory knowledge base: official sources
 * only, known rule names, and every document attached to a named authority.
 *
 * Pure, so it can be tested.
 */
import { REGULATORY_RULES } from '../../models/RegulatoryDocument';
import type { ManifestJurisdiction } from './regulatoryStore';

/** Hosts that are never an official source (the spec: never invent a rule; gaps use the default). */
const UNOFFICIAL =
  /(wikipedia\.org|wikiwand|blogspot|medium\.com|linkedin\.com|quora\.com|reddit\.com)/i;

/** The listed authority a document names, by its full name, the acronym in brackets, or either containing the other. */
export function findAuthority<T extends { name: string }>(
  list: T[] | undefined,
  name: string
): T | undefined {
  const n = (name || '').trim().toLowerCase();
  if (!n) return undefined;
  return (list || []).find((a) => {
    const full = a.name.toLowerCase();
    const acronym = /\(([^)]+)\)/.exec(a.name)?.[1]?.toLowerCase();
    const base = (s: string) => s.replace(/\(.*\)/, '').trim();
    return (
      full === n ||
      acronym === n ||
      full.includes(n) ||
      n.includes(full) ||
      (base(full).length > 3 && base(full) === base(n))
    );
  });
}

export interface ManifestProblem {
  jurisdiction: string;
  url?: string;
  problem: string;
}

export function manifestProblems(jurisdictions: ManifestJurisdiction[]): ManifestProblem[] {
  const problems: ManifestProblem[] = [];
  const seen = new Set<string>();
  for (const j of jurisdictions) {
    if (!j.code || !j.name || !j.system) {
      problems.push({ jurisdiction: j.code || '?', problem: 'missing code, name or system' });
      continue;
    }
    if (seen.has(j.code)) problems.push({ jurisdiction: j.code, problem: 'listed twice' });
    seen.add(j.code);
    for (const d of j.documents || []) {
      const at = { jurisdiction: j.code, url: d.url };
      if (!/^https:\/\//i.test(d.url || '')) problems.push({ ...at, problem: 'not an https URL' });
      if (UNOFFICIAL.test(d.url || '')) problems.push({ ...at, problem: 'not an official source' });
      if (!d.title) problems.push({ ...at, problem: 'no title' });
      if (!findAuthority(j.authorities, d.authority)) {
        problems.push({
          ...at,
          problem: `authority "${d.authority}" is not in the jurisdiction's list`,
        });
      }
      const unknown = (d.rules || []).filter(
        (r) => !(REGULATORY_RULES as readonly string[]).includes(r)
      );
      if (unknown.length) problems.push({ ...at, problem: `unknown rules: ${unknown.join(', ')}` });
      if (!(d.rules || []).length) problems.push({ ...at, problem: 'supports no rule' });
    }
  }
  return problems;
}

/**
 * Knowledge-base domain names, as stored and as the prompts ask for them.
 *
 * Every workflow step asks for domains under names the knowledge base never used:
 * 'curriculum-design', 'competency-framework', 'standards', 'accreditations', 'typeOfOutputs',
 * 'Subject Books'. The stored values are the underscored names below. ragEngine then passed
 * only the FIRST requested domain as an exact match, so even with a working vector index every
 * search was filtered down to nothing.
 *
 * Pure, no imports, so it can be tested.
 */

export const KB_DOMAINS = [
  'accreditation_standards',
  'competency_frameworks',
  'curriculum_design',
  'education_standards',
  'output_templates',
  'uk_diploma_programs',
  // Written by the ingestion script and upload route for the "Subject Books" folder. None was
  // stored as of 2026-09-30, so a request for subject books alone finds nothing, which is
  // the honest answer rather than generic curriculum-design passages.
  'subject_knowledge',
  // Instructional-design and LMS standards (WCAG, UNESCO, Mayer and others), added 2026-12-10
  // on Rejin sir's request. No step reads them until the standards layer is designed and
  // approved, so they are opt-in: see OPT_IN_DOMAINS.
  'design_standards',
] as const;

export type KBDomain = (typeof KB_DOMAINS)[number];

/**
 * Domains searched only when a caller names them. A search that names no domains (the Step 2
 * competency evidence check, for one) means "the whole knowledge base as it was", so these are
 * left out of it.
 */
export const OPT_IN_DOMAINS: readonly KBDomain[] = ['design_standards'];

const ALIASES: Record<string, KBDomain[]> = {
  'curriculum-design': ['curriculum_design'],
  'competency-framework': ['competency_frameworks'],
  standards: ['education_standards', 'accreditation_standards'],
  accreditation: ['accreditation_standards'],
  accreditations: ['accreditation_standards'],
  typeofoutputs: ['output_templates'],
  'uk-diploma-programs': ['uk_diploma_programs'],
  'subject-books': ['subject_knowledge'],
  'design-standards': ['design_standards'],
};

const isStoredDomain = (name: string): name is KBDomain =>
  (KB_DOMAINS as readonly string[]).includes(name);

/** Own keys only: "constructor" must not find Object.prototype.constructor. */
const aliasFor = (key: string): KBDomain[] | undefined =>
  Object.prototype.hasOwnProperty.call(ALIASES, key) ? ALIASES[key] : undefined;

/**
 * The stored domains a request refers to. Returns undefined when nothing was requested or
 * nothing requested exists, meaning "search the whole knowledge base": filtering to an empty
 * set would return no context at all, which is the failure this replaces.
 */
export function resolveKBDomains(requested?: string[]): KBDomain[] | undefined {
  if (!requested?.length) return undefined;
  const resolved = new Set<KBDomain>();
  for (const raw of requested) {
    // The list can come from a client (POST /api/rag/search), so anything that is not a
    // string is skipped rather than allowed to throw.
    if (typeof raw !== 'string') continue;
    const name = raw.trim();
    if (isStoredDomain(name)) {
      resolved.add(name);
      continue;
    }
    const key = name.toLowerCase().replace(/[\s_]+/g, '-');
    for (const domain of aliasFor(key) || aliasFor(key.replace(/-/g, '')) || []) {
      resolved.add(domain);
    }
  }
  return resolved.size ? Array.from(resolved) : undefined;
}

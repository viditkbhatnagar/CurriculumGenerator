/**
 * Step 5 and the knowledge base: what it searches for, which of its sources came from it, and
 * which stored documents it adds.
 *
 * What Step 5 searches the knowledge base for, for one module.
 *
 * It used to search for the module title followed by "academic sources textbooks". Measured
 * 2026-12-07 (docs/programme-expansion-audit/07 §9): with 276 passages of Google's search and
 * ads documentation in the knowledge base, that query found unit outlines instead, and every
 * marketing module received 0 passages. The topics are what the sources are for, so search those.
 *
 * Pure, so it can be tested.
 */
export const MAX_MODULE_SOURCE_QUERIES = 6;

export function moduleSourceQueries(module: {
  moduleTitle: string;
  topics?: string[];
  mlos?: { statement: string }[];
}): string[] {
  const clean = (list: (string | undefined)[]) =>
    Array.from(new Set(list.map((t) => (typeof t === 'string' ? t.trim() : '')).filter(Boolean)));
  const topics = clean(module.topics || []);
  if (topics.length) return topics.slice(0, MAX_MODULE_SOURCE_QUERIES);
  const outcomes = clean((module.mlos || []).map((m) => m?.statement));
  if (outcomes.length) return outcomes.slice(0, MAX_MODULE_SOURCE_QUERIES);
  return [module.moduleTitle];
}

const comparableUrl = (url: unknown): string =>
  typeof url === 'string'
    ? url
        .trim()
        .replace(/[?#].*$/, '')
        .replace(/\/+$/, '')
        .replace(/^http:/i, 'https:')
        .toLowerCase()
    : '';

type StoredDocument = {
  url?: string;
  source: string;
  content?: string;
  publisher?: string;
  year?: number;
};

const storedCitation = (c: StoredDocument, year: number | undefined) =>
  `${c.publisher || c.source}. (${year ?? 'n.d.'}). ${c.source}. ${c.url}`;

/**
 * Marks each source whose URL is that of a knowledge-base passage the model was given, so a
 * reading list can tell a stored, approved document from a link the model wrote. Decided here,
 * from the URLs, not by the model. Such a source takes its title, publisher and year from the
 * store: the model wrote the wrong year for two of them (audit doc 11 sections 7-8). Where the
 * store has no year, the model's is kept.
 */
export function markKnowledgeBaseSources<
  T extends { url?: unknown; year?: number; publisher?: string; authors?: string[] },
>(
  sources: T[],
  contexts: StoredDocument[]
): (T & { fromKnowledgeBase?: true; knowledgeBaseTitle?: string })[] {
  const byUrl = new Map<string, StoredDocument>();
  for (const c of contexts) if (comparableUrl(c.url)) byUrl.set(comparableUrl(c.url), c);
  return sources.map((s) => {
    const c = byUrl.get(comparableUrl(s.url));
    if (!c) return s;
    const year = c.year ?? s.year;
    return {
      ...s,
      title: c.source,
      publisher: c.publisher ?? s.publisher,
      authors: c.publisher ? [c.publisher] : s.authors,
      year,
      citation: storedCitation(c, year),
      fromKnowledgeBase: true as const,
      knowledgeBaseTitle: c.source,
    };
  });
}

/** Most stored documents added to one module's sources. */
export const MAX_KB_SOURCES_PER_MODULE = 3;

/**
 * The approved stored documents among a module's passages that its sources do not already cite,
 * as applied sources for a reviewer to keep or remove. Only a document with a URL qualifies: the
 * URL comes from the administrator-approved ingest manifest, so it is known to exist.
 */
export function knowledgeBaseSources(
  contexts: StoredDocument[],
  cited: { url?: unknown }[],
  moduleId: string
) {
  const seen = new Set(cited.map((s) => comparableUrl(s.url)).filter(Boolean));
  const added = [];
  for (const c of contexts) {
    const key = comparableUrl(c.url);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    added.push({
      id: `src-${moduleId}-kb-${added.length + 1}`,
      title: c.source,
      authors: c.publisher ? [c.publisher] : [],
      year: c.year,
      publisher: c.publisher,
      citation: storedCitation(c, c.year),
      url: c.url,
      // The passage that matched: what the document says, for outcome linking and lesson writers.
      abstract: c.content ? c.content.slice(0, 1000) : undefined,
      category: 'institutional',
      type: 'applied',
      accessStatus: 'free_access',
      accessNote: 'Stored in the approved knowledge base',
      complianceBadges: {
        freeAccess: true,
        peerReviewed: false,
        verifiedVia: 'knowledge-base manifest',
      },
      moduleId,
      linkedMLOs: [] as string[],
      fromKnowledgeBase: true as const,
      addedFromKnowledgeBase: true as const,
      reviewNote:
        'Added from the approved knowledge base because its passages matched this module. Confirm it suits the module.',
    });
    if (added.length === MAX_KB_SOURCES_PER_MODULE) break;
  }
  return added;
}

/**
 * Drops a document added by knowledgeBaseSources that outcome linking left serving no outcome,
 * as chaptersServingOutcomes does for textbook chapters. Everything else is kept as it is.
 */
export function knowledgeBaseSourcesServingOutcomes<
  T extends { addedFromKnowledgeBase?: boolean; linkedMLOs?: string[] },
>(sources: T[]): { kept: T[]; dropped: T[] } {
  const unserving = (s: T) => !!s.addedFromKnowledgeBase && !(s.linkedMLOs || []).length;
  return { kept: sources.filter((s) => !unserving(s)), dropped: sources.filter(unserving) };
}

/**
 * Checks the links the model wrote for applied (industry, professional, government) sources
 * before Step 5 saves them (audit item 1b.1). Across the audit runs most of these links did
 * not exist, while the page called the source verified.
 *
 * A link is dropped only on a definite 404 or 410. A refusal (401/403/429), a timeout or a
 * network error says nothing about the page, so the source is kept and marked not checked.
 * Only the URL itself is sent.
 */
export type LinkVerdict = 'reached' | 'not_found' | 'not_checked';

const UA = 'Mozilla/5.0 (curriculum source link check)';

export async function checkLink(url: string, timeoutMs = 10000): Promise<LinkVerdict> {
  try {
    const r = await fetch(url, {
      redirect: 'follow',
      headers: { 'user-agent': UA },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (r.status === 404 || r.status === 410) return 'not_found';
    return r.status >= 200 && r.status < 400 ? 'reached' : 'not_checked';
  } catch {
    return 'not_checked';
  }
}

/** A model-written link: has a URL, is not a looked-up journal article, not a stored document. */
const isModelLink = (s: any) =>
  typeof s?.url === 'string' &&
  /^https?:\/\//i.test(s.url) &&
  !s.fromKnowledgeBase &&
  !s.doi &&
  !s.complianceBadges?.verifiedVia;

/**
 * The sources with every model-written link checked: not-found ones removed, the rest marked
 * `linkCheck`. Returns how many were removed, for the shortfall line.
 */
export async function checkModelLinks(
  sources: any[],
  check: (url: string) => Promise<LinkVerdict> = checkLink
): Promise<{ sources: any[]; removed: number }> {
  const verdicts = await Promise.all(
    sources.map((s) => (isModelLink(s) ? check(s.url) : Promise.resolve(null)))
  );
  const kept: any[] = [];
  verdicts.forEach((v, i) => {
    if (v === 'not_found') return;
    kept.push(v ? { ...sources[i], linkCheck: { verdict: v, at: new Date() } } : sources[i]);
  });
  return { sources: kept, removed: sources.length - kept.length };
}

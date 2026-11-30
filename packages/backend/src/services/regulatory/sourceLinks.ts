/**
 * Links a credit rule's source to the stored document in the regulatory knowledge base, so every
 * alert opens the document behind it (Logan Pacey's spec, acceptance test "every alert opens its
 * knowledge-base source document"). Matched on the official URL.
 */
import { RegulatoryDocument } from '../../models/RegulatoryDocument';

const CACHE_MS = 10 * 60 * 1000;
let cache: { at: number; byUrl: Map<string, string> } | null = null;

/** The same document whatever the scheme, trailing slash, fragment or host case. */
export function urlKey(url: string): string {
  try {
    const u = new URL(url.trim());
    const path = decodeURIComponent(u.pathname).replace(/\/+$/, '');
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${path}${u.search}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

async function index(): Promise<Map<string, string>> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.byUrl;
  const docs = await RegulatoryDocument.find({}, { officialUrl: 1, aliases: 1 }).lean();
  const byUrl = new Map<string, string>();
  for (const d of docs as any[]) {
    for (const u of [d.officialUrl, ...(d.aliases || [])]) byUrl.set(urlKey(u), String(d._id));
  }
  cache = { at: Date.now(), byUrl };
  return byUrl;
}

export function clearSourceLinkCache(): void {
  cache = null;
}

/**
 * Every `source` / `...Source` object (with a url) anywhere in the value gains `kbDocumentId` when
 * the knowledge base holds that document. Returns a new value; the input is not changed.
 */
export async function withKbLinks<T>(value: T): Promise<T> {
  let byUrl: Map<string, string>;
  try {
    byUrl = await index();
  } catch {
    return value;
  }
  if (!byUrl.size) return value;
  const walk = (v: any): any => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object' || v instanceof Date) return v;
    const out: any = {};
    for (const [k, x] of Object.entries(v)) out[k] = walk(x);
    if (typeof out.url === 'string' && typeof out.title === 'string') {
      const id = byUrl.get(urlKey(out.url));
      if (id) out.kbDocumentId = id;
    }
    return out;
  };
  return walk(value);
}

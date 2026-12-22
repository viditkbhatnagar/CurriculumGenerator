import { checkLink, checkModelLinks } from '../services/sourceLinkCheck';

describe('model-written source links (1b.1)', () => {
  const sources = [
    { citation: 'Real body', url: 'https://ok.example/page' },
    { citation: 'Invented page', url: 'https://ok.example/missing' },
    { citation: 'Refuses bots', url: 'https://blocked.example/' },
    { citation: 'Journal', url: 'https://x.example/a', doi: '10.1/x' },
    { citation: 'Stored', url: 'https://x.example/missing', fromKnowledgeBase: true },
    { citation: 'No link' },
  ];
  const verdicts: Record<string, any> = {
    'https://ok.example/page': 'reached',
    'https://ok.example/missing': 'not_found',
    'https://blocked.example/': 'not_checked',
  };

  it('drops only definite not-found links and marks the rest', async () => {
    const seen: string[] = [];
    const { sources: kept, removed } = await checkModelLinks(sources, async (u) => {
      seen.push(u);
      return verdicts[u];
    });
    expect(removed).toBe(1);
    expect(kept.map((s) => s.citation)).toEqual([
      'Real body',
      'Refuses bots',
      'Journal',
      'Stored',
      'No link',
    ]);
    expect(kept[0].linkCheck.verdict).toBe('reached');
    expect(kept[1].linkCheck.verdict).toBe('not_checked');
    expect(kept[2].linkCheck).toBeUndefined();
    expect(kept[3].linkCheck).toBeUndefined();
    expect(seen).toHaveLength(3);
  });

  it('reads 404 as not found, 403 and network errors as not checked', async () => {
    const real = global.fetch;
    const status = (n: number) => jest.fn().mockResolvedValue({ status: n }) as any;
    try {
      global.fetch = status(404);
      expect(await checkLink('https://a.example')).toBe('not_found');
      global.fetch = status(200);
      expect(await checkLink('https://a.example')).toBe('reached');
      global.fetch = status(403);
      expect(await checkLink('https://a.example')).toBe('not_checked');
      global.fetch = jest.fn().mockRejectedValue(new Error('ECONNRESET')) as any;
      expect(await checkLink('https://a.example')).toBe('not_checked');
    } finally {
      global.fetch = real;
    }
  });
});

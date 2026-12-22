import { sourceCompliant } from '../services/step5Validation';
import {
  knowledgeBaseSources,
  knowledgeBaseSourcesServingOutcomes,
  markKnowledgeBaseSources,
  MAX_KB_SOURCES_PER_MODULE,
  moduleSourceQueries,
  MAX_MODULE_SOURCE_QUERIES,
} from '../services/moduleSourceQueries';

describe('moduleSourceQueries', () => {
  it('searches for the module topics, not the title followed by "textbooks"', () => {
    const queries = moduleSourceQueries({
      moduleTitle: 'SEO and AI Integration',
      topics: ['Keyword research', ' Technical SEO audits ', 'Keyword research', ''],
    });
    expect(queries).toEqual(['Keyword research', 'Technical SEO audits']);
  });

  it('caps the number of searches', () => {
    const topics = Array.from({ length: 10 }, (_, i) => `Topic ${i}`);
    expect(moduleSourceQueries({ moduleTitle: 'M', topics })).toHaveLength(
      MAX_MODULE_SOURCE_QUERIES
    );
  });

  it('falls back to outcome statements, then to the title', () => {
    expect(
      moduleSourceQueries({
        moduleTitle: 'M',
        topics: [],
        mlos: [{ statement: 'Audit a campaign' }],
      })
    ).toEqual(['Audit a campaign']);
    expect(moduleSourceQueries({ moduleTitle: 'Analytics', topics: [] })).toEqual(['Analytics']);
  });
});

describe('markKnowledgeBaseSources', () => {
  const contexts = [
    {
      source: 'Google Search Essentials',
      url: 'https://developers.google.com/search/docs/essentials',
    },
    { source: 'Unit outline' },
  ];

  it('marks a source whose URL is a stored document the model was given', () => {
    const [kb, other] = markKnowledgeBaseSources(
      [
        {
          title: 'Search Essentials',
          url: 'http://Developers.google.com/search/docs/essentials/?hl=en#a',
        },
        { title: 'Some report', url: 'https://www.mckinsey.com/x' },
      ],
      contexts
    );
    expect(kb).toMatchObject({
      fromKnowledgeBase: true,
      knowledgeBaseTitle: 'Google Search Essentials',
    });
    expect(other).not.toHaveProperty('fromKnowledgeBase');
  });

  it('marks nothing without a URL on either side', () => {
    const out = markKnowledgeBaseSources([{ title: 'No link' }, { url: '' }], contexts);
    expect(out.some((s) => 'fromKnowledgeBase' in s)).toBe(false);
  });
});

describe('markKnowledgeBaseSources: details from the store', () => {
  it('replaces the title, publisher and year the model wrote with the stored ones', () => {
    const stored = {
      source: 'India NHM National Quality Assurance Standards',
      url: 'https://qps.nhsrcindia.org/nqas.pdf',
      publisher: 'National Health Mission, MoHFW',
      year: 2025,
    };
    const [s] = markKnowledgeBaseSources(
      [{ title: 'NQAS', url: stored.url, year: 2020, publisher: 'Government of India' }],
      [stored]
    );
    expect(s).toMatchObject({
      title: stored.source,
      publisher: stored.publisher,
      authors: [stored.publisher],
      year: 2025,
      citation: `${stored.publisher}. (2025). ${stored.source}. ${stored.url}`,
      fromKnowledgeBase: true,
    });
  });

  it('keeps the year the model wrote when the store has none', () => {
    const [s] = markKnowledgeBaseSources(
      [{ title: 'RKS', url: 'https://a.org/rks.pdf', year: 2021 }],
      [{ source: 'Rogi Kalyan Samiti guidelines', url: 'https://a.org/rks.pdf' }]
    );
    expect(s.year).toBe(2021);
  });
});

describe('knowledgeBaseSources', () => {
  const seo = {
    source: 'Google Search Central SEO Starter Guide',
    url: 'https://developers.google.com/search/docs/fundamentals/seo-starter-guide',
    publisher: 'Google',
    year: 2026,
    content: 'How search works.',
  };

  it('adds each stored document with an address once, as an applied source for review', () => {
    const added = knowledgeBaseSources(
      [seo, { ...seo, content: 'Another passage' }, { source: 'Retail framework', content: 'x' }],
      [],
      'mod4'
    );
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      id: 'src-mod4-kb-1',
      url: seo.url,
      authors: ['Google'],
      year: 2026,
      type: 'applied',
      moduleId: 'mod4',
      fromKnowledgeBase: true,
      addedFromKnowledgeBase: true,
      abstract: 'How search works.',
    });
    expect(added[0].citation).toBe(
      'Google. (2026). Google Search Central SEO Starter Guide. ' + seo.url
    );
    // A complete, recent citation in an approved category meets the source rules.
    expect(sourceCompliant(added[0], 2026)).toBe(true);
  });

  it('skips a document the model already cited, and caps the number added', () => {
    expect(knowledgeBaseSources([seo], [{ url: seo.url + '/' }], 'm')).toEqual([]);
    const many = Array.from({ length: 5 }, (_, i) => ({ ...seo, url: `https://a.org/${i}` }));
    expect(knowledgeBaseSources(many, [], 'm')).toHaveLength(MAX_KB_SOURCES_PER_MODULE);
  });

  it('says when the year is unknown, and the source then fails the citation rule', () => {
    const [s] = knowledgeBaseSources([{ ...seo, year: undefined }], [], 'm');
    expect(s.citation).toContain('(n.d.)');
    expect(sourceCompliant(s, 2026)).toBe(false);
  });
});

describe('knowledgeBaseSourcesServingOutcomes', () => {
  it('drops only an added document that serves no outcome', () => {
    const served = { title: 'IPHS', addedFromKnowledgeBase: true, linkedMLOs: ['M1-LO1'] };
    const unserved = { title: 'NIST', addedFromKnowledgeBase: true, linkedMLOs: [] };
    const modelWritten = { title: 'Report', linkedMLOs: [] };
    const { kept, dropped } = knowledgeBaseSourcesServingOutcomes([served, unserved, modelWritten]);
    expect(kept).toEqual([served, modelWritten]);
    expect(dropped).toEqual([unserved]);
  });
});

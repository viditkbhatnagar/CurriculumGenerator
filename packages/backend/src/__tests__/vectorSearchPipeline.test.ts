const aggregate = jest.fn();
jest.mock('../models/KnowledgeBase', () => ({ KnowledgeBase: { aggregate } }));
jest.mock('../services/embeddingService', () => ({
  embeddingService: { generateQueryEmbedding: async () => [0.1, 0.2] },
}));
jest.mock('../services/cacheService', () => ({
  CacheNamespace: { KNOWLEDGE_BASE: 'kb' },
  cacheService: { get: async () => null, set: async () => undefined },
}));

import { VectorSearchService, vectorSearchPipeline } from '../services/vectorSearchService';

const opts = {
  domains: ['competency_frameworks'],
  minSimilarity: 0.6,
  limit: 4,
  minCredibilityScore: 0,
};
const doc = {
  _id: 'c1',
  content: 'x',
  domain: 'competency_frameworks',
  metadata: {},
  similarityScore: 0.8,
};

describe('vectorSearchPipeline', () => {
  it('filters domains inside $vectorSearch, so the nearest are chosen among them', () => {
    // Filtering after the cut left Step 1 with nothing when the nearest 8 were subject books.
    const [first] = vectorSearchPipeline([0.1], opts, true);
    expect(first.$vectorSearch.filter).toEqual({ domain: { $in: ['competency_frameworks'] } });
  });

  it('leaves the opt-in domains out of a search that names no domains', () => {
    // design_standards is searched only when asked for, so whole-KB searches are unchanged.
    const pipeline = vectorSearchPipeline([0.1], { ...opts, domains: undefined }, true);
    expect(pipeline[0].$vectorSearch.filter).toEqual({ domain: { $nin: ['design_standards'] } });
    expect(pipeline[2].$match.domain).toEqual({ $nin: ['design_standards'] });
    const named = vectorSearchPipeline([0.1], { ...opts, domains: ['design_standards'] }, true);
    expect(named[0].$vectorSearch.filter).toEqual({ domain: { $in: ['design_standards'] } });
  });

  it('has no $vectorSearch filter when pre-filtering is off', () => {
    expect(
      vectorSearchPipeline([0.1], { ...opts, domains: undefined }, false)[0].$vectorSearch.filter
    ).toBeUndefined();
    const pipeline = vectorSearchPipeline([0.1], opts, false);
    expect(pipeline[0].$vectorSearch.filter).toBeUndefined();
    expect(pipeline[2].$match.domain).toEqual({ $in: ['competency_frameworks'] });
  });
});

describe('VectorSearchService.search with an index that has no domain filter field', () => {
  beforeEach(() => aggregate.mockReset());

  it('falls back to filtering after the search, and stops trying the filter', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    aggregate
      .mockRejectedValueOnce(new Error("Path 'domain' needs to be indexed as token"))
      .mockResolvedValue([doc]);
    const service = new VectorSearchService();

    const first = await service.search('q1', {
      domains: ['competency_frameworks'],
      recencyWeight: 0,
    });
    expect(first.map((r) => r.id)).toEqual(['c1']);
    expect(aggregate.mock.calls[0][0][0].$vectorSearch.filter).toBeDefined();
    expect(aggregate.mock.calls[1][0][0].$vectorSearch.filter).toBeUndefined();

    await service.search('q2', { domains: ['competency_frameworks'], recencyWeight: 0 });
    expect(aggregate).toHaveBeenCalledTimes(3);
    expect(aggregate.mock.calls[2][0][0].$vectorSearch.filter).toBeUndefined();
  });

  it('does not hide a failure that has nothing to do with the filter', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    aggregate.mockRejectedValue(new Error('connection lost'));
    await expect(new VectorSearchService().search('q', { recencyWeight: 0 })).rejects.toThrow(
      /connection lost/
    );
    expect(aggregate).toHaveBeenCalledTimes(1);
  });
});

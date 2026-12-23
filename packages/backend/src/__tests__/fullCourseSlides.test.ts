/**
 * The whole course as the LMS reads it: every slide with its title and text, though the
 * workflow document keeps only slide numbers and types. S3 is a Map here.
 */
const bucket = new Map<string, string>();
jest.mock('../services/s3Service', () => ({
  isS3Configured: () => true,
  getS3Client: () => ({
    send: async ({ input }: any) => {
      if (input.Body) return void bucket.set(input.Key, input.Body);
      if (!bucket.has(input.Key)) throw new Error('NoSuchKey');
      return { Body: [Buffer.from(bucket.get(input.Key) as string)] };
    },
  }),
}));
jest.mock('../services/loggingService', () => ({
  loggingService: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { offloadModuleDecks, withSlides } from '../services/pptDeckStore';

const moduleOf = (code: string) => ({
  moduleId: `mod-${code}`,
  moduleCode: code,
  pptDecks: [1, 2].map((n) => ({
    deckId: `${code}-L${n}`,
    lessonNumber: n,
    slideCount: 1,
    slides: [
      {
        slideNumber: 1,
        slideType: 'content',
        title: `${code} lesson ${n}`,
        content: { type: 'bullets', content: ['One point'] },
        speakerNotes: 'Say this',
      },
    ],
  })),
});
const course = async () => ({
  _id: 'w1',
  step11: {
    summary: { totalSlides: 4 },
    modulePPTDecks: [
      await offloadModuleDecks('w1', moduleOf('M01')),
      await offloadModuleDecks('w1', moduleOf('M02')),
    ],
  },
});
const slides = (w: any) =>
  w.step11.modulePPTDecks.flatMap((m: any) => m.pptDecks.flatMap((d: any) => d.slides));

beforeEach(() => bucket.clear());

describe('withSlides', () => {
  it('sends every slide with its title, text and notes', async () => {
    const stored = await course();
    expect(slides(stored)[0]).toEqual({ slideNumber: 1, slideType: 'content' });

    const full = await withSlides(stored);
    expect(full.step11.modulePPTDecks).toEqual([
      expect.objectContaining(moduleOf('M01')),
      expect.objectContaining(moduleOf('M02')),
    ]);
    expect(full.step11.modulesWithoutSlides).toEqual([]);
    expect(full.step11.summary).toEqual({ totalSlides: 4 });
    // The stored document is not changed, so it is never saved with the slides back inside it.
    expect(slides(stored)[0].title).toBeUndefined();
  });

  it('names the modules whose slides could not be read, and still sends the rest', async () => {
    const stored = await course();
    bucket.delete(stored.step11.modulePPTDecks[1].slidesS3Key);
    const full = await withSlides(stored);
    expect(slides(full)[0].title).toBe('M01 lesson 1');
    expect(full.step11.modulesWithoutSlides).toEqual(['M02']);
  });

  it('leaves a course with no slides, or with slides kept inline, as it is', async () => {
    const empty = { _id: 'w1', step4: { modules: [] } };
    expect(await withSlides(empty)).toBe(empty);
    const inline = { _id: 'w1', step11: { modulePPTDecks: [moduleOf('M01')] } };
    expect((await withSlides(inline)).step11).toEqual({
      modulePPTDecks: [moduleOf('M01')],
      modulesWithoutSlides: [],
      lessonsWithoutSlides: [],
    });
  });
});

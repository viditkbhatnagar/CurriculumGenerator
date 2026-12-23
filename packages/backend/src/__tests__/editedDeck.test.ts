/**
 * An edited PowerPoint deck, from the uploaded file to the stored slides. Decks are kept in S3,
 * which is a Map here; sign-in, logging and the workflow document are stubbed.
 */
import express from 'express';
import JSZip from 'jszip';
import request from 'supertest';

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
jest.mock('../middleware/auth', () => {
  const pass = (req: any, _res: any, next: any) => {
    req.user = { id: 'u1', userId: 'u1', role: 'administrator' };
    next();
  };
  return new Proxy(
    { validateJWT: pass, loadUser: pass },
    { get: (t: any, k) => (k in t ? t[k] : k === '__esModule' ? true : () => pass) }
  );
});
jest.mock('../services/workflowService', () => ({ workflowService: {} }));

import { CurriculumWorkflow } from '../models/CurriculumWorkflow';
import applyEditRoutes from '../routes/applyEditRoutes';
import { compareEditedDeck, readDeck } from '../services/editedDeck';
import { hydrateModuleDecks, offloadModuleDecks } from '../services/pptDeckStore';
import { pptGenerationService } from '../services/pptGenerationService';

const app = express();
app.use(express.json());
app.use('/w', applyEditRoutes);
const ID = '6b2b781d052158442900eded';

const slide = (slideNumber: number, title: string, content: string[], notes: string) => ({
  slideNumber,
  slideType: 'content',
  title,
  content: { type: 'bullets', title, content, notes },
  speakerNotes: notes,
});
const deckOf = (n: number, slides: any[]) => ({
  deckId: `M01-L${n}-PPT`,
  moduleCode: 'M01',
  lessonNumber: n,
  lessonTitle: `Lesson ${n}`,
  slideCount: slides.length,
  slides,
});
const lessonOne = () =>
  deckOf(1, [
    slide(1, 'Why flour matters', ['Protein gives strength', 'Ash affects colour'], 'Ask first'),
    slide(2, 'Weighing the dough', ['Use grams and not cups', 'Check the scales'], 'Show scales'),
    slide(3, 'Proving the loaf', ['Warm air speeds it up', 'Cold air adds flavour'], 'Wait here'),
  ]);

let doc: any;
beforeEach(async () => {
  bucket.clear();
  const mod = {
    moduleId: 'mod1',
    moduleCode: 'M01',
    pptDecks: [lessonOne(), deckOf(2, [slide(1, 'Shaping rolls', ['Cup the hand'], '')])],
  };
  doc = {
    _id: ID,
    step11: { modulePPTDecks: [await offloadModuleDecks(ID, mod)] },
    markModified: jest.fn(),
    save: jest.fn(),
  };
  jest
    .spyOn(CurriculumWorkflow, 'findById')
    .mockImplementation((() => Promise.resolve(doc)) as any);
});
afterEach(() => jest.restoreAllMocks());

/** The lesson's download, with the words of its files changed as PowerPoint would save them. */
const download = async (change?: (zip: JSZip) => Promise<void>) => {
  const zip = await JSZip.loadAsync(await pptGenerationService.exportPPTX(lessonOne() as any));
  await change?.(zip);
  return zip.generateAsync({ type: 'nodebuffer' });
};
const reword = (zip: JSZip, path: string, from: string, to: string) =>
  zip
    .file(path)!
    .async('string')
    .then((xml) => {
      expect(xml).toContain(from);
      zip.file(path, xml.replace(from, to));
    });
const apply = (updates: unknown[]) =>
  request(app).post(`/w/${ID}/apply-edit`).send({ stepNumber: 11, newContent: { updates } });
const stored = async () => (await hydrateModuleDecks(doc.step11.modulePPTDecks[0])).pptDecks;

describe('an edited PowerPoint deck', () => {
  it('that was not edited gives no changes', async () => {
    const result = await compareEditedDeck(doc, await download());
    expect(result.updates).toEqual([]);
    expect(result.message).toMatch(/M01 Lesson 1/);
    expect(result.message).toMatch(/No difference/);
  });

  it('changes the words of the slides and notes it changes, and nothing else', async () => {
    const file = await download(async (zip) => {
      await reword(zip, 'ppt/slides/slide2.xml', 'Check the scales', 'Zero the scales first');
      await reword(zip, 'ppt/notesSlides/notesSlide3.xml', 'Wait here', 'Pause here');
    });
    const { updates } = await compareEditedDeck(doc, file);
    expect(updates.map((u) => u.summary)).toEqual([
      expect.stringMatching(/^Slide 2: .*Zero the scales first/),
      expect.stringMatching(/^Slide 3: speaker notes become "Pause here"/),
    ]);

    const before = doc.step11.modulePPTDecks[0].slidesS3Key;
    const res = await apply(updates);
    expect(res.body).toMatchObject({ appliedCount: 2, rejectedCount: 0 });
    const [first, second] = await stored();
    const expected = lessonOne().slides;
    expected[1].content.content[1] = 'Zero the scales first';
    expected[2].speakerNotes = 'Pause here';
    expected[2].content.notes = 'Pause here';
    expect(first.slides).toEqual(expected);
    expect(second.slides).toHaveLength(1);
    // The slides as they were stay under their own key, which the version history points to.
    expect(doc.step11.modulePPTDecks[0].slidesS3Key).not.toBe(before);
    expect(bucket.get(before)).toContain('Check the scales');
    // The document still holds stubs, not the slides.
    expect(JSON.stringify(doc.step11)).not.toContain('Zero the scales');
    // And the lesson's next download carries the edit.
    const again = await readDeck(await pptGenerationService.exportPPTX(first));
    expect(JSON.stringify(again.slides[1].boxes)).toContain('Zero the scales first');
  });

  it('takes out a slide the author deleted, and numbers the rest again', async () => {
    const file = await download((zip) =>
      zip
        .file('ppt/presentation.xml')!
        .async('string')
        .then((xml) => {
          const [, second] = xml.match(/<p:sldId [^>]*>/g)!;
          zip.file('ppt/presentation.xml', xml.replace(second, ''));
        })
    );
    const { updates } = await compareEditedDeck(doc, file);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ action: 'delete', match: { slideNumber: 2 } });
    expect((await apply(updates)).body.appliedCount).toBe(1);
    const [first] = await stored();
    expect(first.slideCount).toBe(2);
    expect(first.slides.map((s: any) => [s.slideNumber, s.title])).toEqual([
      [1, 'Why flour matters'],
      [2, 'Proving the loaf'],
    ]);
  });

  it('puts an added slide where the author put it', async () => {
    const longer = lessonOne();
    longer.slides.splice(1, 0, slide(2, 'Reading a flour label', ['Look for protein'], 'Pass one'));
    const file = await pptGenerationService.exportPPTX(longer as any);
    const { updates } = await compareEditedDeck(doc, file);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ action: 'add', index: 1 });
    expect((await apply(updates)).body.appliedCount).toBe(1);
    const [first] = await stored();
    expect(first.slides.map((s: any) => s.title)).toEqual([
      'Why flour matters',
      'Reading a flour label',
      'Weighing the dough',
      'Proving the loaf',
    ]);
    expect(first.slides[1].content.content).toEqual(['Look for protein']);
  });

  it('is refused when it is another deck, or not a deck', async () => {
    const other = deckOf(1, [slide(1, 'Company accounts', ['A balance sheet lists assets'], '')]);
    await expect(
      compareEditedDeck(doc, await pptGenerationService.exportPPTX(other as any))
    ).rejects.toThrow(/does not match any lesson/);
    await expect(compareEditedDeck(doc, Buffer.from('not a zip'))).rejects.toThrow(/PowerPoint/);
  });

  it('is not written over slides that could not be fetched', async () => {
    const file = await download((zip) =>
      reword(zip, 'ppt/slides/slide2.xml', 'Check the scales', 'Zero the scales first')
    );
    const { updates } = await compareEditedDeck(doc, file);
    bucket.clear();
    await expect(compareEditedDeck(doc, file)).rejects.toThrow(/could not be read/);
    expect((await apply(updates)).status).toBe(400);
    expect(doc.save).not.toHaveBeenCalled();
  });

  it('does not open the slides to the chat, which is not shown them', async () => {
    const res = await apply([
      {
        step: 11,
        path: 'modulePPTDecks',
        action: 'update',
        match: { moduleId: 'mod1' },
        changes: {},
      },
    ]);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/PowerPoint step/);
  });
});

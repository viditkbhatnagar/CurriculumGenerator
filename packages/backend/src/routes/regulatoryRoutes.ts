/**
 * The regulatory knowledge base (models/RegulatoryDocument; Logan Pacey's spec section 4).
 *
 *   GET  /api/v3/regulatory/jurisdictions           authorities, gaps and document counts
 *   GET  /api/v3/regulatory/documents               ?jurisdiction= &rule=
 *   GET  /api/v3/regulatory/documents/:id           metadata, English summary, check log
 *   GET  /api/v3/regulatory/documents/:id/file      the original file as downloaded
 *   POST /api/v3/regulatory/refresh                 check now {documentId|jurisdiction, reason}
 *   POST /api/v3/regulatory/documents/:id/reviewed  a changed document has been reviewed
 */
import { Router, Request, Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { validateJWT, loadUser } from '../middleware/auth';
import { loggingService } from '../services/loggingService';
import { downloadStream, getFileInfo } from '../services/s3Service';
import { RegulatoryDocument, RegulatoryJurisdiction } from '../models/RegulatoryDocument';
import {
  checkDocument,
  fetchOfficial,
  formatOf,
  htmlText,
  markUrgent,
} from '../services/regulatory/regulatoryStore';
import { ingestStatus, startIngest } from '../services/regulatory/ingest';
import { readPdf } from '../knowledge/pdf/readPdf';

const router = Router();

const fail = (res: Response, status: number, error: string) =>
  res.status(status).json({ success: false, error });

const SUMMARY_FIELDS =
  'jurisdiction jurisdictionName authority authorityType title officialUrl format language versionOrInForce rules keyRule downloadedAt lastCheckedAt nextCheckDue checkStatus file.size';

router.get('/jurisdictions', async (_req: Request, res: Response) => {
  try {
    const [jurisdictions, counts] = await Promise.all([
      RegulatoryJurisdiction.find().sort({ code: 1 }).lean(),
      RegulatoryDocument.aggregate([
        {
          $group: {
            _id: '$jurisdiction',
            documents: { $sum: 1 },
            changed: { $sum: { $cond: [{ $eq: ['$checkStatus', 'changed'] }, 1, 0] } },
          },
        },
      ]),
    ]);
    const byCode = new Map(counts.map((c: any) => [c._id, c]));
    res.json({
      success: true,
      data: jurisdictions.map((j: any) => ({
        ...j,
        documents: byCode.get(j.code)?.documents || 0,
        changed: byCode.get(j.code)?.changed || 0,
      })),
    });
  } catch (error) {
    loggingService.error('Error listing regulatory jurisdictions', { error });
    fail(res, 500, 'Failed to list jurisdictions');
  }
});

router.get('/documents', async (req: Request, res: Response) => {
  try {
    const query: Record<string, unknown> = {};
    if (typeof req.query.jurisdiction === 'string') query.jurisdiction = req.query.jurisdiction;
    if (typeof req.query.rule === 'string') query.rules = req.query.rule;
    const docs = await RegulatoryDocument.find(query, SUMMARY_FIELDS)
      .sort({ jurisdiction: 1, authority: 1 })
      .lean();
    res.json({ success: true, data: docs });
  } catch (error) {
    loggingService.error('Error listing regulatory documents', { error });
    fail(res, 500, 'Failed to list documents');
  }
});

router.get('/documents/:id', async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) return fail(res, 404, 'Document not found');
    const doc = await RegulatoryDocument.findById(req.params.id).lean();
    if (!doc) return fail(res, 404, 'Document not found');
    res.json({ success: true, data: doc });
  } catch (error) {
    loggingService.error('Error reading a regulatory document', { error });
    fail(res, 500, 'Failed to read the document');
  }
});

router.get('/documents/:id/file', async (req: Request, res: Response) => {
  try {
    if (!isValidObjectId(req.params.id)) return fail(res, 404, 'Document not found');
    const doc: any = await RegulatoryDocument.findById(req.params.id, 'file title format').lean();
    if (!doc?.file?.key) return fail(res, 404, 'No stored copy of this document');
    const info = await getFileInfo(doc.file.key);
    if (!info) return fail(res, 404, 'The stored copy is missing');
    const ext = doc.format === 'pdf' ? 'pdf' : doc.format === 'html' ? 'html' : 'bin';
    const name = `${doc.title}`.replace(/[^\w.-]+/g, '_').slice(0, 100);
    res.setHeader('Content-Type', info.mimeType || 'application/octet-stream');
    // An archived HTML page is served as a download, never rendered on our origin.
    res.setHeader(
      'Content-Disposition',
      `${doc.format === 'pdf' ? 'inline' : 'attachment'}; filename="${name}.${ext}"`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    (await downloadStream(doc.file.key)).pipe(res);
  } catch (error) {
    loggingService.error('Error streaming a regulatory document', { error });
    if (!res.headersSent) fail(res, 500, 'Failed to open the document');
  }
});

router.post('/refresh', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const documentId = typeof req.body?.documentId === 'string' ? req.body.documentId : undefined;
    const jurisdiction =
      typeof req.body?.jurisdiction === 'string' ? req.body.jurisdiction : undefined;
    const reason = String(req.body?.reason || 'Checked on request').trim();
    if (!documentId && !jurisdiction) return fail(res, 400, 'Give a documentId or a jurisdiction');
    if (documentId && !isValidObjectId(documentId)) return fail(res, 404, 'Document not found');
    await markUrgent({ documentId, jurisdiction }, reason);
    const docs = await RegulatoryDocument.find(documentId ? { _id: documentId } : { jurisdiction });
    const results: Record<string, string> = {};
    for (const doc of docs) results[doc.title] = await checkDocument(doc);
    res.json({ success: true, data: results });
  } catch (error) {
    loggingService.error('Error refreshing regulatory documents', { error });
    fail(res, 500, 'Failed to check the documents');
  }
});

router.post(
  '/documents/:id/reviewed',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      if (!isValidObjectId(req.params.id)) return fail(res, 404, 'Document not found');
      const doc = await RegulatoryDocument.findById(req.params.id);
      if (!doc) return fail(res, 404, 'Document not found');
      const user = (req as any).user;
      doc.checkStatus = 'current';
      doc.changeLog.push({
        at: new Date(),
        kind: 'unchanged',
        detail: `Change reviewed by ${user?.email || user?.name || 'staff'}: ${String(req.body?.note || '').slice(0, 300)}`,
      });
      await doc.save();
      res.json({ success: true, data: doc });
    } catch (error) {
      loggingService.error('Error marking a regulatory document reviewed', { error });
      fail(res, 500, 'Failed to save the review');
    }
  }
);

/**
 * POST /api/v3/regulatory/probe {url, terms[]}: fetches an official document on the server and
 * returns the text around each term, storing nothing, so a proposed source is read and checked
 * before it goes into a manifest.
 */
router.post('/probe', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const url = String(req.body?.url || '');
    const terms: string[] = (Array.isArray(req.body?.terms) ? req.body.terms : [])
      .map((t: unknown) => String(t))
      .filter(Boolean)
      .slice(0, 12);
    if (!/^https:\/\//i.test(url)) return fail(res, 400, 'Give an https URL');
    const { body, contentType } = await fetchOfficial(url);
    const format = formatOf(contentType, url);
    let text = '';
    if (format === 'pdf') {
      const pdf = await readPdf(body);
      text = pdf.pages.map((p) => p.paragraphs.map((x) => x.text).join(' ')).join(' ');
    } else {
      text = htmlText(body.toString('utf8'));
    }
    text = text.replace(/\s+/g, ' ');
    const matches = terms.map((term) => {
      const out: string[] = [];
      let at = text.toLowerCase().indexOf(term.toLowerCase());
      while (at >= 0 && out.length < 3) {
        out.push(text.slice(Math.max(0, at - 200), at + term.length + 250));
        at = text.toLowerCase().indexOf(term.toLowerCase(), at + term.length);
      }
      return { term, matches: out };
    });
    res.json({
      success: true,
      data: { format, size: body.length, chars: text.length, head: text.slice(0, 400), matches },
    });
  } catch (error) {
    fail(res, 502, `Could not read it: ${error instanceof Error ? error.message : String(error)}`);
  }
});

/**
 * POST /api/v3/regulatory/ingest {codes?: string[]} loads the committed research manifests on the
 * server (downloads run from the server, in the background); GET shows the last run's report.
 */
router.post('/ingest', validateJWT, loadUser, (req: Request, res: Response) => {
  const codes = Array.isArray(req.body?.codes)
    ? req.body.codes.filter((c: unknown) => typeof c === 'string')
    : [];
  const { started, status } = startIngest(codes);
  res.status(started ? 202 : 409).json({
    success: started,
    ...(started ? {} : { error: 'An ingestion is already running' }),
    data: status,
  });
});

router.get('/ingest', (_req: Request, res: Response) => {
  res.json({ success: true, data: ingestStatus() });
});

export default router;

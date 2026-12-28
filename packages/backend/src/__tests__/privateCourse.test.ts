import express from 'express';
import request from 'supertest';

const OWNER = '64b000000000000000000001';
const OTHER = '64b000000000000000000002';
const ADMIN = '64b000000000000000000003';
const PRIVATE = '64a000000000000000000001';
const OPEN = '64a000000000000000000002';

jest.mock('../services/passwordAuthService', () => ({
  userFromToken: jest.fn(async (token: string) => {
    const ids: Record<string, string> = { owner: OWNER, other: OTHER, admin: ADMIN };
    return ids[token]
      ? {
          id: ids[token],
          role: token === 'admin' ? 'administrator' : 'faculty',
          email: `${token}@x.y`,
        }
      : null;
  }),
}));
jest.mock('../services/loggingService', () => ({
  loggingService: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../services/step10Store', () => ({
  ...jest.requireActual('../services/step10Store'),
  restoreStep10Snapshot: jest.fn(async (_id: string, s: any) => ({ ...s, stub: true })),
}));
jest.mock('../services/step12Store', () => ({
  ...jest.requireActual('../services/step12Store'),
  restoreStep12Snapshot: jest.fn(async (_id: string, s: any) => ({ ...s, stub: true })),
}));
let viewer: any;
jest.mock('../middleware/auth', () => {
  const pass = (_req: any, _res: any, next: any) => next();
  return {
    validateJWT: pass,
    loadUser: (req: any, _res: any, next: any) => {
      req.user = viewer;
      next();
    },
    requireSignedIn: pass,
    requireRole: () => pass,
  };
});

import { CurriculumWorkflow } from '../models/CurriculumWorkflow';
import { StepFeedback } from '../models/StepFeedback';
import { User } from '../models/User';
import {
  courseIdsIn,
  coursesListedFor,
  HIDE_PRIVATE,
  privateCourseGuard,
} from '../middleware/privateCourse';
import { courseFromFile, importFinishedCourse } from '../services/finishedCourseImport';
import stepFeedbackRoutes from '../routes/stepFeedbackRoutes';
import aguRoutes from '../routes/aguRoutes';

/** A query that ends in `rows`, however it is chained. */
const query = (rows: unknown) => {
  const q: any = {};
  for (const step of ['select', 'sort', 'limit']) q[step] = () => q;
  q.lean = async () => rows;
  q.then = (ok: any, no: any) => Promise.resolve(rows).then(ok, no);
  return q;
};

afterEach(() => jest.restoreAllMocks());

describe('who a private course answers to', () => {
  const app = express();
  app.use(express.json());
  app.use('/api', privateCourseGuard);
  app.use('/api', (_req, res) => {
    res.json({ passed: true });
  });
  beforeEach(() => {
    jest
      .spyOn(CurriculumWorkflow, 'find')
      .mockImplementation(((f: any) =>
        query(f._id.$in.includes(PRIVATE) ? [{ createdBy: OWNER }] : [])) as any);
  });
  const get = (path: string, token?: string) => {
    const r = request(app).get(path);
    return token ? r.set('Authorization', `Bearer ${token}`) : r;
  };

  it('lets its owner through', async () => {
    expect((await get(`/api/v3/workflow/${PRIVATE}`, 'owner')).status).toBe(200);
  });

  it.each([
    ['another account', 'other'],
    ['an administrator', 'admin'],
    ['the LMS token', 'l'.repeat(40)],
    ['no login', undefined],
  ])('answers "not found" to %s', async (_who, token) => {
    for (const path of [
      `/api/v3/workflow/${PRIVATE}`,
      `/api/v3/workflow/${PRIVATE}/export/word`,
      `/api/v3/workflow/%36${PRIVATE.slice(1)}`,
      `/api/v3/ppt/validate/${PRIVATE}`,
      `/api/v3/feedback?workflowId=${PRIVATE}`,
      `/api/v3/feedback?workflowId[$eq]=${PRIVATE}`,
      `/api/v3/feedback?workflowId=x&workflowId=${PRIVATE}`,
      `/api/v3/jobs/step10-${PRIVATE}-module-0`,
    ]) {
      const r = await get(path, token);
      expect([path, r.status, r.body.passed]).toEqual([path, 404, undefined]);
    }
    const post = request(app).post('/api/v3/feedback').send({ workflowId: PRIVATE });
    if (token) post.set('Authorization', `Bearer ${token}`);
    expect((await post).status).toBe(404);
  });

  it('changes nothing for other courses and for addresses without a course', async () => {
    expect((await get(`/api/v3/workflow/${OPEN}`)).status).toBe(200);
    expect((await get('/api/v3/workflow')).status).toBe(200);
  });

  it('refuses when the check itself fails', async () => {
    jest.spyOn(CurriculumWorkflow, 'find').mockImplementation(() => {
      throw new Error('database away');
    });
    expect((await get(`/api/v3/workflow/${PRIVATE}`)).status).toBe(503);
  });

  it('reads ids from the path, the query and the body, and nothing else', () => {
    const req: any = {
      path: `/v3/workflow/${OPEN}/step/4`,
      query: {},
      body: { workflowId: PRIVATE },
    };
    expect(courseIdsIn(req)).toEqual([OPEN, PRIVATE]);
    expect(courseIdsIn({ path: '/v3/%zz', query: {}, body: undefined } as any)).toEqual([]);
  });
});

describe('lists leave private courses out', () => {
  const app = express();
  app.use('/f', stepFeedbackRoutes);
  app.use('/agu', aguRoutes);
  const listed = async (path: string, as: any) => {
    viewer = as;
    const find = jest.spyOn(CurriculumWorkflow, 'find').mockReturnValue(query([]));
    await request(app).get(path);
    return (find.mock.calls as any)[0][0];
  };
  const admin = { id: ADMIN, role: 'administrator' };

  // workflowRoutes cannot be loaded here (old type errors); its lists use these two filters.
  it('the course list', () => {
    expect(coursesListedFor(admin)).toEqual({ $or: [HIDE_PRIVATE, { createdBy: ADMIN }] });
    expect(coursesListedFor({ id: OWNER, role: 'faculty' })).toEqual({ createdBy: OWNER });
  });

  it('the pathways', async () => {
    expect(await listed('/agu/pathways', admin)).toEqual(HIDE_PRIVATE);
  });

  it('the feedback list, unless the course itself was asked for', async () => {
    const row = (workflowId: string) => ({ _id: workflowId, workflowId, comments: 'c' });
    const find = jest.spyOn(CurriculumWorkflow, 'find').mockReturnValue(
      query([
        { _id: PRIVATE, projectName: 'P', privateToOwner: true, deletedAt: new Date() },
        { _id: OPEN, projectName: 'Open', deletedAt: new Date() },
      ])
    );
    jest.spyOn(StepFeedback, 'find').mockReturnValue(query([row(PRIVATE), row(OPEN)]));
    const all = await request(app).get('/f');
    expect(all.body.data).toMatchObject([{ workflowId: OPEN, programme: 'Deleted programme' }]);
    // Without this the query skips deleted programmes, and a private one looks like any other.
    expect((find.mock.calls as any)[0][0]).toHaveProperty('deletedAt');
    jest.spyOn(StepFeedback, 'find').mockReturnValue(query([row(PRIVATE)]));
    const one = await request(app).get(`/f?workflowId=${PRIVATE}`);
    expect(one.body.data).toHaveLength(1);
  });
});

describe('adding a finished course', () => {
  const course = {
    _id: PRIVATE,
    projectName: 'Diploma',
    createdBy: OTHER,
    folderId: OPEN,
    stepVersions: [{ fileId: 'x' }],
    publication: { publishedAt: 'x' },
    step1: { programTitle: 'Diploma' },
    step4: { modules: [{ id: 'm1' }] },
    step10: { moduleLessonPlans: [{ moduleId: 'm1', lessons: [{}] }] },
    step11: { modulePPTDecks: [{ moduleId: 'm1', slidesS3Key: 'other-copy', pptDecks: [] }] },
  };
  const file = JSON.stringify({ success: true, data: course });
  const setUp = (held: unknown, owner: unknown = { _id: OWNER, email: 'owner@x.y' }) => {
    jest.spyOn(User, 'findOne').mockResolvedValue(owner as any);
    jest.spyOn(CurriculumWorkflow, 'findOne').mockReturnValue(query(held));
    const updateOne = jest.spyOn(CurriculumWorkflow, 'updateOne').mockResolvedValue({} as any);
    const replaceOne = jest.spyOn(CurriculumWorkflow, 'replaceOne').mockResolvedValue({} as any);
    return { updateOne, replaceOne };
  };

  it('belongs to the named account, private, without what belongs to the other copy', async () => {
    const { replaceOne, updateOne } = setUp(null);
    const r = await importFinishedCourse(file, ' Owner@X.y ', OTHER);
    expect(r).toEqual({
      id: PRIVATE,
      projectName: 'Diploma',
      ownerEmail: 'owner@x.y',
      replaced: false,
    });
    const saved: any = replaceOne.mock.calls[0][1];
    expect(saved).toMatchObject({ createdBy: OWNER, privateToOwner: true, projectName: 'Diploma' });
    expect(String(saved.importedBy)).toBe(OTHER);
    for (const k of ['folderId', 'stepVersions', 'publication', 'step10', 'step11'])
      expect(saved).not.toHaveProperty(k);
    const later: any = (updateOne.mock.calls as any)[0][1].$set;
    expect(later.step10.stub).toBe(true);
    expect(later.step11.modulePPTDecks[0]).toEqual({ moduleId: 'm1', pptDecks: [] });
  });

  it('is replaced only by the person who added it', async () => {
    const mine = { privateToOwner: true, importedBy: OTHER };
    setUp(mine);
    expect((await importFinishedCourse(file, 'owner@x.y', OTHER)).replaced).toBe(true);
    for (const held of [{ ...mine, importedBy: ADMIN }, { importedBy: OTHER }, {}]) {
      const { replaceOne } = setUp(held);
      replaceOne.mockClear();
      await expect(importFinishedCourse(file, 'owner@x.y', OTHER)).rejects.toMatchObject({
        status: 409,
      });
      expect(replaceOne).not.toHaveBeenCalled();
    }
  });

  it('refuses an unknown account and a file that is not a course', async () => {
    setUp(null, null);
    await expect(importFinishedCourse(file, 'no@x.y', OTHER)).rejects.toMatchObject({
      status: 404,
    });
    for (const bad of ['', '[]', '{"data":{"_id":"1"}}', '{"_id":"' + PRIVATE + '"}'])
      expect(() => courseFromFile(bad)).toThrow('not a course file');
  });
});

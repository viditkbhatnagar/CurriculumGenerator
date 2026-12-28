import express from 'express';
import request from 'supertest';

const LMS = 'l'.repeat(40);

jest.mock('../services/passwordAuthService', () => ({
  userFromToken: jest.fn(async (token: string) =>
    token === 'good'
      ? { id: 'u1', email: 'a@b.c', role: 'faculty', authProviderId: 'local:a' }
      : null
  ),
}));
jest.mock('../services/loggingService', () => ({
  loggingService: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
// Mocked whole: this model has old type errors that stop a test file from loading.
jest.mock('../models/CurriculumProject', () => ({
  CurriculumProject: {
    aggregate: async () => [{ _id: 'p1', user: { email: 'person@x.y' }, projectCount: 1 }],
  },
}));

import { AuditLog } from '../models/AuditLog';
import { User } from '../models/User';
import analyticsRoutes from '../routes/analytics';
import folderRoutes from '../routes/folderRoutes';

const app = express();
app.use('/api/v3/folders', folderRoutes);
app.use('/api/analytics', analyticsRoutes);

describe('addresses that list users and their emails', () => {
  const env = { ...process.env };
  beforeEach(() => {
    // As on the live site: Auth0 unused and REQUIRE_AUTH off, so a visitor is the stand-in admin.
    delete process.env.REQUIRE_AUTH;
    delete process.env.REQUIRE_AUTH_READS;
    process.env.LMS_SERVICE_TOKEN = LMS;
    const person = { _id: 'p1', email: 'person@x.y', role: 'faculty' };
    const found: any = { select: () => found, sort: () => found, limit: async () => [person] };
    jest.spyOn(User, 'find').mockReturnValue(found);
    jest.spyOn(User, 'countDocuments').mockResolvedValue(1 as never);
    jest.spyOn(User, 'aggregate').mockResolvedValue([] as never);
    jest.spyOn(AuditLog, 'aggregate').mockResolvedValue([] as never);
  });
  afterEach(() => {
    process.env = { ...env };
    jest.restoreAllMocks();
  });

  it.each(['/api/v3/folders/users', '/api/analytics/users'])('%s needs a login', async (path) => {
    for (const token of [undefined, 'expired', LMS]) {
      const call = request(app).get(path);
      const res = await (token ? call.set('Authorization', `Bearer ${token}`) : call);
      expect(res.status).toBe(401);
      expect(res.text).not.toContain('person@x.y');
    }
    const signedIn = await request(app).get(path).set('Authorization', 'Bearer good');
    expect(signedIn.status).toBe(200);
    expect(signedIn.text).toContain('person@x.y');
  });
});

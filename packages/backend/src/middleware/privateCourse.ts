import { NextFunction, Request, Response } from 'express';
import { CurriculumWorkflow } from '../models/CurriculumWorkflow';
import { loggingService } from '../services/loggingService';
import { userFromToken } from '../services/passwordAuthService';

/**
 * Private courses: visible to their owner's login and to nobody else.
 *
 * Asked for on 28 December 2026: an account on which the courses built for one person show, and
 * show nowhere else. Ownership alone does not give that: administrators see every course, about 200
 * routes take a course id without checking its owner, and while REQUIRE_AUTH is off a request with
 * no login counts as an administrator. A course with `privateToOwner` set is therefore stopped here,
 * before any router, and left out of every list with HIDE_PRIVATE.
 */

/** Add to any query that lists courses for someone other than their owner. */
export const HIDE_PRIVATE = { privateToOwner: { $ne: true } };

/** What the course list holds: an administrator sees all but other people's private courses. */
export function coursesListedFor(user: { id: string; role: string }): Record<string, unknown> {
  return user.role === 'administrator'
    ? { $or: [HIDE_PRIVATE, { createdBy: user.id }] }
    : { createdBy: user.id };
}

/** Everything in a request that could be a course id, wherever it is in the path, query or body. */
export function courseIdsIn(req: Pick<Request, 'path' | 'query' | 'body'>): string[] {
  let path = req.path;
  try {
    // The router decodes the path before it reads an id, so an id written as %36b2b… counts too.
    path = decodeURIComponent(path);
  } catch {
    // Not decodable: the router refuses it as well.
  }
  const text = `${path} ${JSON.stringify([req.query, req.body])}`;
  return Array.from(new Set(text.match(/[0-9a-f]{24}/gi) || []));
}

/** Mounted on /api ahead of every router. Answers "not found", so a course's existence stays private too. */
export async function privateCourseGuard(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const ids = courseIdsIn(req);
    if (!ids.length) return next();
    const courses = await CurriculumWorkflow.find({
      _id: { $in: ids },
      privateToOwner: true,
      // Matches everything: names deletedAt so that a deleted private course is guarded as well.
      deletedAt: { $nin: [] },
    })
      .select('createdBy')
      .lean();
    if (!courses.length) return next();

    const header = req.headers.authorization;
    const user = header?.startsWith('Bearer ') ? await userFromToken(header.slice(7)) : null;
    if (user && courses.every((c) => String(c.createdBy) === user.id)) return next();
    res.status(404).json({ success: false, error: 'Workflow not found' });
  } catch (error) {
    // Refuse when the check itself fails: passing the request on could show a private course.
    loggingService.error('Private course check failed', { error });
    res.status(503).json({ success: false, error: 'Please try again in a moment' });
  }
}

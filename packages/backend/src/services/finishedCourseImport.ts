import mongoose from 'mongoose';
import { CurriculumWorkflow } from '../models/CurriculumWorkflow';
import { User } from '../models/User';
import { offloadModuleDecks } from './pptDeckStore';
import { restoreStep10Snapshot } from './step10Store';
import { restoreStep12Snapshot } from './step12Store';

/**
 * Adds a course finished on another copy of the generator to someone's account, as a private course
 * (middleware/privateCourse). The file is what GET /api/v3/workflow/:id returns there.
 */

export class FinishedCourseError extends Error {
  constructor(
    message: string,
    readonly status = 400
  ) {
    super(message);
  }
}

/** What is taken from the file. Owner, folder, saved versions and publication belong to this copy. */
const KEPT = [
  'projectName',
  'currentStep',
  'status',
  'stepProgress',
  'createdAt',
  'completedAt',
  'assessmentRules',
  'kbEvidence',
  'staleSteps',
  'step5SourcesSignature',
  'contentAudit',
  'occupationEvidence',
  ...Array.from({ length: 14 }, (_, i) => `step${i + 1}`),
];

/** The course held in the file, or a plain sentence saying why it cannot be used. */
export function courseFromFile(text: string): Record<string, any> {
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new FinishedCourseError('That file is not a course file.');
  }
  const course = parsed?.data ?? parsed;
  const usable =
    /^[0-9a-f]{24}$/i.test(String(course?._id ?? '')) &&
    typeof course.projectName === 'string' &&
    course.step1 &&
    Array.isArray(course.step4?.modules);
  if (!usable) throw new FinishedCourseError('That file is not a course file.');
  return course;
}

export async function importFinishedCourse(
  text: string,
  ownerEmail: string,
  importedBy: string
): Promise<{ id: string; projectName: string; ownerEmail: string; replaced: boolean }> {
  const course = courseFromFile(text);
  const email = String(ownerEmail || '')
    .toLowerCase()
    .trim();
  const owner = email ? await User.findOne({ email }) : null;
  if (!owner) throw new FinishedCourseError(`No account uses ${email || 'that email'}.`, 404);

  const id = String(course._id).toLowerCase();
  // Names deletedAt so that a course its owner deleted is found, and comes back.
  const held: any = await CurriculumWorkflow.findOne({ _id: id, deletedAt: { $nin: [] } })
    .select('privateToOwner importedBy')
    .lean();
  if (held && !(held.privateToOwner && String(held.importedBy) === importedBy)) {
    throw new FinishedCourseError('This course is already here and was not added by you.', 409);
  }

  const kept = Object.fromEntries(KEPT.filter((k) => course[k] != null).map((k) => [k, course[k]]));
  const { step10, step11, step12, ...rest } = kept;
  await CurriculumWorkflow.replaceOne(
    { _id: id },
    {
      ...rest,
      createdBy: owner._id,
      privateToOwner: true,
      importedBy: new mongoose.Types.ObjectId(importedBy),
    } as any,
    { upsert: true }
  );

  // Lessons, slides and assignment packs live outside the course document (16MB limit).
  const later: Record<string, unknown> = {};
  if (step10) later.step10 = await restoreStep10Snapshot(id, step10);
  if (step11) {
    const modulePPTDecks = [];
    for (const mod of step11.modulePPTDecks || []) {
      // A key into the other copy's file store means nothing here.
      const { slidesS3Key: _otherCopy, ...own } = mod;
      modulePPTDecks.push(await offloadModuleDecks(id, own));
    }
    later.step11 = { ...step11, modulePPTDecks };
  }
  if (step12) later.step12 = await restoreStep12Snapshot(id, step12);
  if (Object.keys(later).length) await CurriculumWorkflow.updateOne({ _id: id }, { $set: later });

  return { id, projectName: course.projectName, ownerEmail: owner.email, replaced: !!held };
}

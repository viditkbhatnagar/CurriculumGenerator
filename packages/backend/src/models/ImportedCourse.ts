/**
 * What was taken from an uploaded course document, one per workflow, stored outside the workflow
 * document: a long course's text runs to a megabyte or more, and the workflow already comes near
 * MongoDB's 16 MB limit on a large programme (see ModuleAssignmentPack).
 *
 * The steps read it as they are generated (services/courseContentPlacement), so running a step
 * again puts the document's own items back.
 */
import mongoose, { Schema, Document } from 'mongoose';
import type { CourseContent } from '../services/courseContent';

export interface IImportedCourse extends Document {
  workflowId: mongoose.Types.ObjectId;
  filename: string;
  content: CourseContent;
  createdAt: Date;
  updatedAt: Date;
}

const ImportedCourseSchema = new Schema<IImportedCourse>(
  {
    workflowId: {
      type: Schema.Types.ObjectId,
      ref: 'CurriculumWorkflow',
      required: true,
      unique: true,
    },
    filename: { type: String, default: '' },
    content: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, minimize: false }
);

export const ImportedCourse = mongoose.model<IImportedCourse>(
  'ImportedCourse',
  ImportedCourseSchema,
  'importedcourses'
);

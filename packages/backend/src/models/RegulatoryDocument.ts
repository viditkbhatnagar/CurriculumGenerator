/**
 * The regulatory knowledge base (Logan Pacey's developer spec section 4, 25 November 2026):
 * official guidance from the education authority and quality agency of every EU country, the four
 * UK nations and the US, kept in its original language with an English summary, re-checked every
 * six months, and cited by every credit alert.
 *
 * A document's original file lives in S3; the record holds the metadata the spec asks for
 * (jurisdiction, authority, title, official URL, date downloaded, date in force or version,
 * language, and which rule it supports) and a log of every check.
 */
import mongoose, { Schema, Document } from 'mongoose';

export const REGULATORY_RULES = [
  'hoursPerCredit',
  'awardTotals',
  'contactMinimum',
  'onlineDelivery',
  'visa',
  'apprenticeship',
  'qualityAssurance',
] as const;
export type RegulatoryRule = (typeof REGULATORY_RULES)[number];

/** Six months, as the spec sets the refresh. */
export const REFRESH_MONTHS = 6;

export interface RegulatoryCheck {
  at: Date;
  kind: 'downloaded' | 'unchanged' | 'changed' | 'unreachable' | 'urgent';
  detail?: string;
  sha256?: string;
  fileKey?: string;
}

export interface IRegulatoryDocument extends Document {
  jurisdiction: string;
  jurisdictionName: string;
  authority: string;
  authorityType: string;
  title: string;
  officialUrl: string;
  /** Other addresses of the same document (the readable page for an API URL), for alert links. */
  aliases?: string[];
  format: 'pdf' | 'html' | 'other';
  language: string;
  versionOrInForce?: string;
  rules: RegulatoryRule[];
  keyRule?: string;
  summaryEn?: string;
  /** The summary is a translation or condensation, not the authority's own text. */
  summaryIsTranslation: boolean;
  summarySource?: string;
  file?: { key: string; mimeType: string; size: number; sha256: string };
  /** What is compared on refresh: the file's bytes, or an HTML page's readable text. */
  fingerprint?: string;
  downloadedAt?: Date;
  lastCheckedAt?: Date;
  nextCheckDue?: Date;
  checkStatus: 'pending' | 'current' | 'changed' | 'unreachable';
  changeLog: RegulatoryCheck[];
  createdAt: Date;
  updatedAt: Date;
}

const RegulatoryDocumentSchema = new Schema<IRegulatoryDocument>(
  {
    jurisdiction: { type: String, required: true, index: true },
    jurisdictionName: { type: String, required: true },
    authority: { type: String, required: true },
    authorityType: { type: String, default: 'ministry' },
    title: { type: String, required: true },
    officialUrl: { type: String, required: true },
    aliases: [String],
    format: { type: String, enum: ['pdf', 'html', 'other'], default: 'html' },
    language: { type: String, default: 'en' },
    versionOrInForce: String,
    rules: [{ type: String, enum: REGULATORY_RULES }],
    keyRule: String,
    summaryEn: String,
    summaryIsTranslation: { type: Boolean, default: true },
    summarySource: String,
    file: {
      key: String,
      mimeType: String,
      size: Number,
      sha256: String,
    },
    fingerprint: String,
    downloadedAt: Date,
    lastCheckedAt: Date,
    nextCheckDue: { type: Date, index: true },
    checkStatus: {
      type: String,
      enum: ['pending', 'current', 'changed', 'unreachable'],
      default: 'pending',
    },
    changeLog: [
      {
        _id: false,
        at: Date,
        kind: String,
        detail: String,
        sha256: String,
        fileKey: String,
      },
    ],
  },
  { timestamps: true }
);

RegulatoryDocumentSchema.index({ jurisdiction: 1, officialUrl: 1 }, { unique: true });

export const RegulatoryDocument = mongoose.model<IRegulatoryDocument>(
  'RegulatoryDocument',
  RegulatoryDocumentSchema
);

export interface IRegulatoryJurisdiction extends Document {
  code: string;
  name: string;
  system: string;
  authorities: Array<{ name: string; type: string; website?: string }>;
  /** Rules no official source settles: the generator uses the system default for them. */
  gaps: Array<{ rule: string; note: string }>;
  reviewedAt?: Date;
}

const RegulatoryJurisdictionSchema = new Schema<IRegulatoryJurisdiction>(
  {
    code: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    system: { type: String, required: true },
    // `type` must be spelled as an object: a bare `type: String` here declares the array's type.
    authorities: [{ _id: false, name: String, type: { type: String }, website: String }],
    gaps: [{ _id: false, rule: String, note: String }],
    reviewedAt: Date,
  },
  { timestamps: true }
);

export const RegulatoryJurisdiction = mongoose.model<IRegulatoryJurisdiction>(
  'RegulatoryJurisdiction',
  RegulatoryJurisdictionSchema
);

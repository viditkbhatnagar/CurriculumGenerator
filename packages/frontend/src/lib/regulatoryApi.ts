/**
 * The regulatory knowledge base (backend routes/regulatoryRoutes; Logan Pacey's spec section 4).
 */
import { api } from './api';

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export interface RegulatoryJurisdiction {
  code: string;
  name: string;
  system: string;
  authorities: { name: string; type: string; website?: string }[];
  gaps: { rule: string; note: string }[];
  documents: number;
  changed: number;
  reviewedAt?: string;
}

export interface RegulatoryCheck {
  at: string;
  kind: 'downloaded' | 'unchanged' | 'changed' | 'unreachable' | 'urgent';
  detail?: string;
}

export interface RegulatoryDocument {
  _id: string;
  jurisdiction: string;
  jurisdictionName: string;
  authority: string;
  authorityType: string;
  title: string;
  officialUrl: string;
  format: 'pdf' | 'html' | 'other';
  language: string;
  versionOrInForce?: string;
  rules: string[];
  keyRule?: string;
  summaryEn?: string;
  summaryIsTranslation?: boolean;
  summarySource?: string;
  file?: { size: number };
  downloadedAt?: string;
  lastCheckedAt?: string;
  nextCheckDue?: string;
  checkStatus: 'pending' | 'current' | 'changed' | 'unreachable';
  changeLog?: RegulatoryCheck[];
}

export const RULE_LABELS: Record<string, string> = {
  hoursPerCredit: 'Hours per credit',
  awardTotals: 'Award credit totals',
  contactMinimum: 'Contact and study minimums',
  onlineDelivery: 'Online and distance delivery',
  visa: 'Student visa rules',
  apprenticeship: 'Apprenticeships',
  qualityAssurance: 'Quality assurance',
};

export const listJurisdictions = async () =>
  (await api.get('/api/v3/regulatory/jurisdictions')).data.data as RegulatoryJurisdiction[];
export const listDocuments = async (jurisdiction?: string) =>
  (await api.get('/api/v3/regulatory/documents', { params: { jurisdiction } })).data
    .data as RegulatoryDocument[];
export const getDocument = async (id: string) =>
  (await api.get(`/api/v3/regulatory/documents/${id}`)).data.data as RegulatoryDocument;
export const fileUrl = (id: string) => `${API_BASE_URL}/api/v3/regulatory/documents/${id}/file`;
export const checkNow = async (documentId: string, reason: string) =>
  (await api.post('/api/v3/regulatory/refresh', { documentId, reason })).data.data;
export const markReviewed = async (id: string, note: string) =>
  (await api.post(`/api/v3/regulatory/documents/${id}/reviewed`, { note })).data.data;

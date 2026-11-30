'use client';

/**
 * The credit-system panel's data and actions (backend routes/creditRoutes; Logan Pacey's
 * credit-system spec, 25 November 2026).
 */
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

export type CreditSystemId = 'uk_credits' | 'ects' | 'us_semester' | 'non_credit';
export type ProgrammeType =
  | 'certificate'
  | 'associate'
  | 'bachelor'
  | 'master'
  | 'executive'
  | 'apprenticeship';
export type DeliveryKind = 'in_person' | 'blended' | 'online';

export interface SourceRef {
  title: string;
  url: string;
  authority?: string;
  /** The stored copy in the regulatory knowledge base (/regulatory/:id). */
  kbDocumentId?: string;
}

/** The stored document when the knowledge base holds it, else the official page. */
export const sourceHref = (s: SourceRef) =>
  s.kbDocumentId ? `/regulatory/${s.kbDocumentId}` : s.url;

export interface CreditSelection {
  system: CreditSystemId;
  country: string | null;
  usTerm: 'semester' | 'quarter' | 'clock' | null;
  programmeType: ProgrammeType;
  deliveryMode: DeliveryKind;
  internationalStudents: boolean;
  hoursPerCredit: number | null;
}

export interface CreditStandard {
  selection: CreditSelection;
  systemLabel: string;
  countryName: string | null;
  hoursPerCredit: number;
  hoursPerCreditRange: [number, number];
  hoursPerCreditEditable: boolean;
  hoursSource: SourceRef;
  awardTotals: Record<string, number | [number, number]>;
  awardSource: SourceRef;
  contactShare: number;
  contactShareRange: [number, number];
  contactSource: SourceRef;
  onlineShare: number;
  onlineShareRange: [number, number];
  deliverySource: SourceRef;
  gaps: string[];
}

export interface AlertFix {
  label: string;
  moduleId?: string;
}

export interface ComplianceAlert {
  key: string;
  check: string;
  moduleId: string | null;
  message: string;
  blocking: boolean;
  fixes: AlertFix[];
  source: SourceRef | null;
  override?: { reason: string; by?: string; at: string };
}

export interface PatternMatch {
  id: string;
  name: string;
  explanation: string;
  source: SourceRef | null;
}

export interface DefaultConflict {
  moduleId: string;
  code: string;
  field: 'onlineSharePercent' | 'liveHours';
  current: number;
  proposed: number;
}

export interface CreditSystemView {
  selection: CreditSelection;
  confirmedAt: string | null;
  credits: number;
  standard: CreditStandard;
  alerts: ComplianceAlert[];
  patterns: Record<string, PatternMatch | null>;
  options?: {
    systems: { id: CreditSystemId; label: string }[];
    usTerms: { id: string; label: string; hoursPerCredit: number }[];
    countries: {
      system: CreditSystemId;
      code: string;
      name: string;
      hoursPerCredit: number | null;
      range: [number, number] | null;
      gap: string | null;
    }[];
  };
}

const base = (id: string) => `/api/v3/workflow/${id}`;
const errorOf = (err: any) => err?.response?.data?.error || err?.message || 'Request failed';

/** Loads the panel; `refreshKey` reloads it when the workflow changes elsewhere. */
export function useCreditSystem(workflowId: string, refreshKey?: unknown) {
  const [view, setView] = useState<CreditSystemView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      const res = await api.get(`${base(workflowId)}/credit-system`);
      setView(res.data.data);
      setError(null);
    } catch (err) {
      setError(errorOf(err));
    }
  }, [workflowId]);

  useEffect(() => {
    reload();
  }, [reload, refreshKey]);

  /** Runs an action, keeps the view the server returns, and reports a failure on the panel. */
  const run = useCallback(
    async <T>(action: () => Promise<{ data: { data: T } }>): Promise<T | null> => {
      setBusy(true);
      try {
        const res = await action();
        const data: any = res.data.data;
        setView((prev) => ({
          ...(prev || ({} as CreditSystemView)),
          ...data,
          options: prev?.options,
        }));
        setError(null);
        return data as T;
      } catch (err) {
        setError(errorOf(err));
        return null;
      } finally {
        setBusy(false);
      }
    },
    []
  );

  return {
    view,
    error,
    busy,
    reload,
    save: (selection: Partial<CreditSelection>, credits: number, confirm: boolean) =>
      run<CreditSystemView & { diff: string[]; conflicts: DefaultConflict[] }>(() =>
        api.put(`${base(workflowId)}/credit-system`, { selection, credits, confirm })
      ),
    replaceEdited: (conflicts: DefaultConflict[]) =>
      run(() => api.post(`${base(workflowId)}/credit-system/replace-edited`, { conflicts })),
    applyFix: (key: string, fix: number) =>
      run(() => api.post(`${base(workflowId)}/step4/credit-fix`, { key, fix })),
    keepWithReason: (key: string, reason: string) =>
      run(() => api.post(`${base(workflowId)}/step4/credit-override`, { key, reason })),
    withdrawReason: (key: string) =>
      run(() => api.delete(`${base(workflowId)}/step4/credit-override`, { data: { key } })),
    undo: (moduleId: string) =>
      run(() => api.post(`${base(workflowId)}/step4/module/${moduleId}/credit-undo`)),
  };
}

export const pct = (n: number) => `${Math.round(n * 100)}%`;

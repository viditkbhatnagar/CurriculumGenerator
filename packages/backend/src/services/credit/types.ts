/**
 * Credit systems, the standard a programme is held to, and the compliance alerts.
 *
 * Logan Pacey's developer spec (25 November 2026, "Credit systems, study hours and the regulatory
 * knowledge base"): faculty choose a credit system before Step 4, a country narrows its defaults,
 * modules get equal whole credits with hours derived from the standard, and every edit is checked
 * against it. Alerts warn and suggest a fix; only whole credits and the programme total block.
 */

export type CreditSystemId = 'uk_credits' | 'ects' | 'us_semester' | 'non_credit';
export type UsTerm = 'semester' | 'quarter' | 'clock';
export type ProgrammeType =
  | 'certificate'
  | 'associate'
  | 'bachelor'
  | 'master'
  | 'executive'
  | 'apprenticeship';
export type DeliveryKind = 'in_person' | 'blended' | 'online';

/** Where a value or a rule comes from, so every default and alert can link to it. */
export interface SourceRef {
  title: string;
  url: string;
  authority?: string;
  /** The stored copy in the regulatory knowledge base, when it holds this document. */
  kbDocumentId?: string;
  /** Our recommended default: no official rule sets this value, so there is nothing to link. */
  recommended?: boolean;
}

/** What faculty choose in the Step 1 credit-system panel. */
export interface CreditSelection {
  system: CreditSystemId;
  /** ISO code for an EU country (NL), or ENG / WLS / NIR / SCT for a UK nation. */
  country?: string | null;
  usTerm?: UsTerm | null;
  programmeType: ProgrammeType;
  deliveryMode: DeliveryKind;
  internationalStudents: boolean;
  /** Faculty's choice inside a country's range (ECTS 25-30), when the country allows one. */
  hoursPerCredit?: number | null;
}

export type AwardTotals = Record<string, number | [number, number]>;

/** The rules a programme is checked against, resolved from the selection. */
export interface CreditStandard {
  selection: CreditSelection;
  systemLabel: string;
  countryName: string | null;
  /** Total study hours in one credit. */
  hoursPerCredit: number;
  /** The hours per credit the standard accepts (one value when fixed). */
  hoursPerCreditRange: [number, number];
  /** Faculty may pick within the range. */
  hoursPerCreditEditable: boolean;
  hoursSource: SourceRef;
  awardTotals: AwardTotals;
  awardSource: SourceRef;
  /** Default share of a module's hours that is taught or guided, 0-1. */
  contactShare: number;
  /** Shares outside this range raise the contact-share alert. */
  contactShareRange: [number, number];
  contactSource: SourceRef;
  /** Online share of a module's hours for the delivery mode, 0-1. */
  onlineShare: number;
  onlineShareRange: [number, number];
  /** Live (synchronous) hours expected per credit of online study (blended). */
  liveHoursPerOnlineCredit: number;
  /** Share of contact hours that must be live (online). */
  liveShareOfContact: number;
  deliverySource: SourceRef;
  /** National rules for the chosen country (Hungary: 200 contact hours per full-time semester). */
  nationalRules: NationalRuleRef[];
  /** Visa limits that apply, when international students are on. */
  visa: VisaRule | null;
  /** US: online modules need regular and substantive instructor interaction. */
  requiresInstructorInteraction: SourceRef | null;
  /** Values no official source settles: the system default is used. */
  gaps: string[];
}

/** A national rule as rulesData states it (kept loose here to avoid a cycle). */
export interface NationalRuleRef {
  country: string;
  kind: 'contactHoursPerPeriod' | 'minContactShare' | 'minLiveShare' | 'maxOnlineShare';
  hours?: number;
  credits?: number;
  period?: string;
  share?: number;
  modes?: DeliveryKind[];
  appliesTo?: ProgrammeType[];
  rule: string;
  source: SourceRef;
}

export interface VisaRule {
  kind: 'ukvi' | 'f1';
  /** UK: remote share above this needs approval. */
  remoteLimit?: number;
  /** UK: above this, the course cannot be offered to visa students. */
  remoteUpperLimit?: number;
  /** UK below degree level (RQF 3-5): classroom hours a week required. */
  belowDegreeClassroomHoursPerWeek?: number;
  /** US: online credits a term that count towards full time. */
  onlineCreditsPerTerm?: number;
  fullTimeCreditsPerTerm?: number;
  rule: string;
  source: SourceRef;
}

/** A module as far as hours and credits go (Step 4's stored shape). */
export interface CreditModule {
  id: string;
  code?: string;
  title?: string;
  credits?: number;
  totalHours?: number;
  contactHours?: number;
  selfStudyHours?: number;
  independentHours?: number;
  /** Share of the module delivered online, 0-100. */
  onlineSharePercent?: number;
  liveHours?: number;
  isElective?: boolean;
  group?: string;
  /** Fields faculty have changed by hand, so re-applied defaults ask before replacing them. */
  creditEdits?: string[];
}

export type AlertCheck =
  | 'hoursVsCredits'
  | 'wholeCredits'
  | 'programmeTotal'
  | 'unevenModules'
  | 'contactShare'
  | 'countryMinimum'
  | 'usRatio'
  | 'onlineShare'
  | 'visaLimits'
  | 'usInteraction'
  | 'hoursSplit';

/** A change an alert offers, applied to one module. */
export interface AlertFix {
  label: string;
  moduleId?: string;
  patch?: Partial<CreditModule>;
  /** A change to several modules at once (a visa fix). */
  modules?: Record<string, Partial<CreditModule>>;
  /** A change to the programme's credit-system selection (switch to in-person delivery). */
  selection?: Partial<CreditSelection>;
  /** Every module's credits, for a programme-level fix. */
  credits?: Record<string, number>;
}

export interface ComplianceAlert {
  /** Stable per check and module, so an override can be matched to it. */
  key: string;
  check: AlertCheck;
  moduleId: string | null;
  message: string;
  /** Hard rules only: whole credits and the programme total. */
  blocking: boolean;
  fixes: AlertFix[];
  source: SourceRef | null;
  /** Set when faculty kept their value with a reason. */
  override?: CreditOverride;
}

export interface CreditOverride {
  key: string;
  reason: string;
  by?: string;
  at: string;
}

/** The recognised pattern a module's numbers match, from the knowledge base. */
export interface PatternMatch {
  id: string;
  name: string;
  explanation: string;
  source: SourceRef | null;
}

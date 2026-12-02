/**
 * The values the credit standard is built from, each with the source it came from.
 *
 * Taken from Logan Pacey's developer spec (25 November 2026) and her three research docs (EU, UK,
 * US guidance), extracted 30 November 2026. Defaults the docs label "recommended defaults (agreed
 * 24 Nov)" rather than law cite the research doc itself, so an alert never claims a legal basis it
 * does not have. A country whose only source is secondary carries a gap (countries.ts).
 *
 * When the regulatory knowledge base (spec section 4) exists, these sources become its documents.
 */
import { COUNTRY_ROWS } from './countries';
import type {
  AwardTotals,
  CreditSystemId,
  DeliveryKind,
  ProgrammeType,
  SourceRef,
  UsTerm,
} from './types';

export interface CountryRule {
  system: CreditSystemId;
  code: string;
  name: string;
  hoursPerCredit: number | null;
  range: [number, number] | null;
  awardTotals?: AwardTotals;
  source: SourceRef | null;
  note?: string;
  gaps: string[];
}

// ── Sources ────────────────────────────────────────────────────────────────────

export const RESEARCH = {
  eu: {
    title: 'EU guidance research (recommended defaults, 24 Nov 2026)',
    url: 'https://claude.ai/artifact/7qxCrtcC8ozLUvHHiwfnCp',
  },
  uk: {
    title: 'UK guidance research (recommended defaults, 24 Nov 2026)',
    url: 'https://claude.ai/artifact/4GxKTp2oxghzmfryV3fqhE',
  },
  us: {
    title: 'US guidance research (recommended defaults, 24 Nov 2026)',
    url: 'https://claude.ai/artifact/A7EuFnYGQ1gEvkPXYNxFCg',
  },
} satisfies Record<string, SourceRef>;

/**
 * A default no official rule sets: our recommendation, cited as such and never linked to the research
 * notes faculty cannot open (Logan Pacey, 1 December 2026).
 */
export const RECOMMENDED: SourceRef = {
  title: 'Recommended default: no official rule sets this value',
  url: '',
  recommended: true,
};
const ES_RD_822: SourceRef = {
  title:
    'Real Decreto 822/2021 (Spain): in-person, hybrid (40-60% online) and virtual (80%+) programmes',
  url: 'https://www.boe.es/eli/es/rd/2021/09/28/822',
  authority: 'Ministerio de Universidades (BOE)',
};
const HLC_DISTANCE: SourceRef = {
  title: 'HLC policy INST.G.10.010: approval for distance education (50% or more online)',
  url: 'https://download.hlcommission.org/policy/updates/AdoptedPolicy-DistanceEducation_2023-11_POL.pdf',
  authority: 'HLC',
};

const ECTS_GUIDE: SourceRef = {
  title: "ECTS Users' Guide 2015",
  url: 'https://education.ec.europa.eu/sites/default/files/document-library-docs/ects-users-guide_en.pdf',
  authority: 'European Commission',
};
const QAA_CREDIT: SourceRef = {
  title: 'QAA Higher Education Credit Framework for England (2021)',
  url: 'https://www.qaa.ac.uk/docs/qaa/quality-code/higher-education-credit-framework-for-england.pdf',
  authority: 'QAA',
};
const OFQUAL_TQT: SourceRef = {
  title: 'Ofqual TQT criteria',
  url: 'https://www.gov.uk/government/publications/total-qualification-time-criteria',
  authority: 'Ofqual',
};
const UKVI: SourceRef = {
  title: 'Student sponsor guidance document 2 (version 10/2026, from 8 October 2026)',
  url: 'https://assets.publishing.service.gov.uk/media/69ce5bf2d6a236570a263dac/Student_Sponsor_Guidance_Doc_2_Version_04_2026.pdf',
  authority: 'Home Office / UKVI',
};
const DFE_OTJ: SourceRef = {
  title: 'DfE off-the-job training guidance',
  url: 'https://assets.publishing.service.gov.uk/media/6a71b49c1f66ec7b77ed46c5/off_the_job_training_guide.pdf',
  authority: 'DfE',
};
const CFR_600_2: SourceRef = {
  title: '34 CFR 600.2 (credit hour; distance education)',
  url: 'https://www.ecfr.gov/current/title-34/subtitle-B/chapter-VI/part-600/subpart-A/section-600.2',
  authority: 'US Department of Education',
};
const NECHE: SourceRef = {
  title: 'NECHE policy on credits and degrees',
  url: 'https://www.neche.org/pp111-policy-on-credits-and-degrees-july-2026/',
  authority: 'NECHE',
};
const USCIS_F1: SourceRef = {
  title: 'USCIS Policy Manual, F-1 and M-1 students',
  url: 'https://uscis.gov/es/node/92819',
  authority: 'USCIS',
};
const FSA_CLOCK: SourceRef = {
  title: 'FSA: clock-to-credit hour conversion (GENERAL-21-34)',
  url: 'https://fsapartners.ed.gov/knowledge-center/library/electronic-announcements/2021-05-25/implementation-updated-clock-credit-conversion-regulations-ea-id-general-21-34',
  authority: 'US Department of Education',
};
const HU_ACT: SourceRef = {
  title: 'Hungary Act CCIV/2011 on national higher education',
  url: 'https://www.mab.hu/wp-content/uploads/Nftv_angol_2Sept2016_EMMI-forditas.pdf',
  authority: 'MAB',
};
const FR_MINISTRY: SourceRef = {
  title:
    'Arrêté du 30 juillet 2018 relatif au diplôme national de licence (NOR ESRS1820545A), article 8 and 1; BO n°31 du 30 août 2018 (JO du 7-8-2018)',
  url: 'https://www.enseignementsup-recherche.gouv.fr/sites/default/files/imported_files/documents/BO_MESRI_31_30-8-2018_OK_990982.pdf',
  authority: "Ministère de l'Enseignement supérieur et de la Recherche (MESRI)",
};
const LT_OECD: SourceRef = {
  title: 'OECD: regulation and quality assurance of higher education in Lithuania',
  url: 'https://www.oecd.org/en/publications/ensuring-quality-vocational-and-higher-education-in-lithuania_7a0131cf-en/full-report/regulation-and-external-quality-assurance-of-higher-education-in-lithuania_192be174.html',
  authority: 'OECD',
};
const IT_DM_1835: SourceRef = {
  title: 'Italy DM 1835/2024 (online universities)',
  url: 'https://www.mur.gov.it/sites/default/files/2025-01/Decreto%20Ministeriale%20n.%201835%20del%206-12-2024.pdf',
  authority: 'MUR',
};
const PL_EURYDICE: SourceRef = {
  title: 'Eurydice: the system of education in Poland 2025',
  url: 'https://www.frse.org.pl/brepo/panel_repo_files/2024/12/17/cblhay/the-system-of-education-in-poland-2025-online.pdf',
  authority: 'Eurydice',
};

// ── Systems ────────────────────────────────────────────────────────────────────

export const SYSTEMS: Record<
  CreditSystemId,
  {
    label: string;
    hoursPerCredit: number;
    hoursPerCreditRange: [number, number];
    awardTotals: AwardTotals;
    source: SourceRef;
    awardSource: SourceRef;
  }
> = {
  uk_credits: {
    label: 'UK credits',
    hoursPerCredit: 10,
    hoursPerCreditRange: [10, 10],
    awardTotals: {
      'CertHE / HNC': 120,
      'DipHE / HND / Foundation degree': 240,
      "Bachelor's (honours)": 360,
      PGCert: 60,
      PGDip: 120,
      "Master's": 180,
    },
    source: QAA_CREDIT,
    awardSource: QAA_CREDIT,
  },
  ects: {
    label: 'ECTS',
    hoursPerCredit: 25,
    hoursPerCreditRange: [25, 30],
    awardTotals: { 'Per full-time year': 60, "Bachelor's": [180, 240], "Master's": [60, 120] },
    source: ECTS_GUIDE,
    awardSource: ECTS_GUIDE,
  },
  us_semester: {
    label: 'US credit hours',
    hoursPerCredit: 45,
    hoursPerCreditRange: [45, 45],
    awardTotals: { Associate: 60, "Bachelor's": 120, "Master's": [30, 36] },
    source: CFR_600_2,
    awardSource: NECHE,
  },
  non_credit: {
    label: 'Non-credit',
    hoursPerCredit: 1,
    hoursPerCreditRange: [1, 1],
    awardTotals: {},
    source: RECOMMENDED,
    awardSource: RECOMMENDED,
  },
};

/** Quarter credits are two-thirds of a semester credit; clock-hour credits count class hours. */
export const US_TERMS: Record<
  UsTerm,
  { label: string; hoursPerCredit: number; contactShare: number; source: SourceRef }
> = {
  semester: { label: 'Semester', hoursPerCredit: 45, contactShare: 1 / 3, source: CFR_600_2 },
  quarter: { label: 'Quarter', hoursPerCredit: 30, contactShare: 1 / 3, source: CFR_600_2 },
  clock: { label: 'Clock hours', hoursPerCredit: 30, contactShare: 1, source: FSA_CLOCK },
};

export const COUNTRIES: CountryRule[] = COUNTRY_ROWS;

// ── Contact share by programme type ──────────────────────────────────────────

type ShareTable = Record<
  ProgrammeType,
  { share: number; range: [number, number]; source?: SourceRef }
>;

export const CONTACT_SHARE: Record<CreditSystemId, { values: ShareTable; source: SourceRef }> = {
  uk_credits: {
    values: {
      // Regulated (RQF) and Higher National qualifications: guided learning hours (Ofqual TQT).
      certificate: { share: 0.4, range: [0.3, 0.5] },
      associate: { share: 0.4, range: [0.3, 0.5] },
      // Degrees: no UK rule sets a contact share (OfS judges sufficiency), so a recommendation.
      bachelor: { share: 0.3, range: [0.2, 0.4], source: RECOMMENDED },
      master: { share: 0.2, range: [0.1, 0.3], source: RECOMMENDED },
      executive: { share: 0.15, range: [0.1, 0.3], source: RECOMMENDED },
      // Off-the-job training: a published minimum per standard (at least 187 hours).
      apprenticeship: { share: 0.2, range: [0.2, 1], source: DFE_OTJ },
    },
    source: OFQUAL_TQT,
  },
  ects: {
    values: {
      certificate: { share: 0.35, range: [0.25, 0.45] },
      associate: { share: 0.35, range: [0.25, 0.45] },
      bachelor: { share: 0.3, range: [0.2, 0.4] },
      master: { share: 0.2, range: [0.1, 0.3] },
      executive: { share: 0.15, range: [0.1, 0.3] },
      apprenticeship: { share: 0.35, range: [0.25, 0.45] },
    },
    // No EU rule sets a contact share; national minimums are separate alerts (NATIONAL_RULES).
    source: RECOMMENDED,
  },
  // One class hour to two out of class, at every level (34 CFR 600.2).
  us_semester: {
    values: {
      certificate: { share: 1 / 3, range: [0.25, 0.45] },
      associate: { share: 1 / 3, range: [0.25, 0.45] },
      bachelor: { share: 1 / 3, range: [0.25, 0.45] },
      master: { share: 1 / 3, range: [0.25, 0.45] },
      executive: { share: 1 / 3, range: [0.25, 0.45] },
      apprenticeship: { share: 1 / 3, range: [0.25, 0.45] },
    },
    source: CFR_600_2,
  },
  non_credit: {
    values: {
      certificate: { share: 0.3, range: [0, 1] },
      associate: { share: 0.3, range: [0, 1] },
      bachelor: { share: 0.3, range: [0, 1] },
      master: { share: 0.3, range: [0, 1] },
      executive: { share: 0.3, range: [0, 1] },
      apprenticeship: { share: 0.3, range: [0, 1] },
    },
    source: RECOMMENDED,
  },
};

// ── Delivery modes ───────────────────────────────────────────────────────────

export interface DeliveryRule {
  /** Default online share of a module, 0-1. */
  onlineShare: number;
  onlineShareRange: [number, number];
  /** Live hours per credit of online study (blended). */
  liveHoursPerOnlineCredit: number;
  /** Share of teaching (contact) hours that must be live (online). */
  liveShareOfContact: number;
  source: SourceRef;
}

const inPerson = (source: SourceRef): DeliveryRule => ({
  onlineShare: 0,
  onlineShareRange: [0, 0.2],
  liveHoursPerOnlineCredit: 0,
  liveShareOfContact: 0,
  source,
});

/**
 * The research docs' bands per system. They disagree with each other and with the spec's single
 * 40-60% blended band: UK blended is 21-40% (above 40% is barred for visa students), US hybrid is
 * under 50%. Each system follows its own doc.
 */
export const DELIVERY: Record<CreditSystemId, Record<DeliveryKind, DeliveryRule>> = {
  ects: {
    in_person: inPerson(RECOMMENDED),
    blended: {
      onlineShare: 0.5,
      onlineShareRange: [0.4, 0.6],
      liveHoursPerOnlineCredit: 1,
      liveShareOfContact: 0,
      source: ES_RD_822,
    },
    online: {
      onlineShare: 0.8,
      onlineShareRange: [0.8, 1],
      liveHoursPerOnlineCredit: 0,
      liveShareOfContact: 0.2,
      source: ES_RD_822,
    },
  },
  uk_credits: {
    in_person: inPerson(UKVI),
    blended: {
      onlineShare: 0.3,
      onlineShareRange: [0.21, 0.4],
      liveHoursPerOnlineCredit: 1,
      liveShareOfContact: 0,
      source: UKVI,
    },
    online: {
      onlineShare: 0.8,
      onlineShareRange: [0.41, 1],
      liveHoursPerOnlineCredit: 0,
      liveShareOfContact: 0.2,
      source: UKVI,
    },
  },
  us_semester: {
    in_person: inPerson(RECOMMENDED),
    blended: {
      onlineShare: 0.4,
      onlineShareRange: [0.2, 0.49],
      liveHoursPerOnlineCredit: 1,
      liveShareOfContact: 0,
      source: HLC_DISTANCE,
    },
    online: {
      // Fully online, as US distance education means; F-1 counts only fully online courses.
      onlineShare: 1,
      onlineShareRange: [0.5, 1],
      liveHoursPerOnlineCredit: 0,
      liveShareOfContact: 0.2,
      source: HLC_DISTANCE,
    },
  },
  non_credit: {
    in_person: inPerson(RECOMMENDED),
    blended: {
      onlineShare: 0.5,
      onlineShareRange: [0, 1],
      liveHoursPerOnlineCredit: 0,
      liveShareOfContact: 0,
      source: RECOMMENDED,
    },
    online: {
      onlineShare: 0.8,
      onlineShareRange: [0, 1],
      liveHoursPerOnlineCredit: 0,
      liveShareOfContact: 0,
      source: RECOMMENDED,
    },
  },
};

/** UK blended with visa students: 20% remote keeps inside UKVI's no-approval limit. */
export const UK_INTERNATIONAL_BLENDED_SHARE = 0.2;

// ── National rules that become alerts ────────────────────────────────────────

export type CountryRuleKind =
  | { kind: 'contactHoursPerPeriod'; hours: number; credits: number; period: string }
  | { kind: 'minContactShare'; share: number }
  | { kind: 'minLiveShare'; share: number; modes: DeliveryKind[] }
  | { kind: 'maxOnlineShare'; share: number };

export type NationalRule = CountryRuleKind & {
  country: string;
  appliesTo?: ProgrammeType[];
  rule: string;
  source: SourceRef;
};

export const NATIONAL_RULES: NationalRule[] = [
  {
    country: 'HU',
    kind: 'contactHoursPerPeriod',
    hours: 200,
    credits: 30,
    period: 'full-time semester',
    rule: 'Hungary requires at least 200 contact hours per full-time semester.',
    source: HU_ACT,
  },
  {
    country: 'FR',
    kind: 'contactHoursPerPeriod',
    hours: 1500,
    credits: 180,
    period: '180-ECTS licence',
    appliesTo: ['bachelor'],
    rule: "France requires at least 1,500 hours of teaching and supervision over a 180-ECTS bachelor's (licence).",
    source: FR_MINISTRY,
  },
  {
    country: 'LT',
    kind: 'minContactShare',
    share: 0.2,
    appliesTo: ['bachelor', 'certificate', 'associate'],
    rule: 'Lithuania requires at least 20% contact work in first-cycle programmes.',
    source: LT_OECD,
  },
  {
    country: 'IT',
    kind: 'minLiveShare',
    share: 0.2,
    modes: ['online'],
    rule: 'Italy requires at least 20% synchronous, unrecorded teaching in online programmes (from 2025/26).',
    source: IT_DM_1835,
  },
  {
    country: 'PL',
    kind: 'maxOnlineShare',
    share: 0.75,
    rule: 'Poland allows distance learning for at most 75% of ECTS (academic profile; 50% practical) and no fully online degrees.',
    source: PL_EURYDICE,
  },
];

// ── Visa and US interaction ──────────────────────────────────────────────────

export const VISA = {
  ukvi: {
    kind: 'ukvi' as const,
    remoteLimit: 0.2,
    remoteUpperLimit: 0.4,
    // Below degree level (RQF 3-5): at least 15 hours a week of daytime classroom study.
    belowDegreeClassroomHoursPerWeek: 15,
    rule: 'UK Student visa: remote teaching up to 20% of taught elements; 21-40% only with UKVI approval for the course (degree level and above); above 40% cannot be offered to visa students.',
    source: UKVI,
  },
  f1: {
    kind: 'f1' as const,
    onlineCreditsPerTerm: 3,
    fullTimeCreditsPerTerm: 12,
    rule: 'US F-1: only one online class or 3 credits a term count towards full-time study; the rest must be in person.',
    source: USCIS_F1,
  },
};

export const US_INTERACTION: SourceRef = CFR_600_2;

// ── Recognised patterns ──────────────────────────────────────────────────────

export interface PatternRule {
  id: string;
  name: string;
  systems: CreditSystemId[];
  /** Contact share the pattern covers, 0-1, inclusive of the lower bound. */
  contactShare?: [number, number];
  programmeTypes?: ProgrammeType[];
  usTerm?: UsTerm;
  explanation: string;
  source: SourceRef;
}

const DUNWOODY: SourceRef = {
  title: 'Dunwoody College credit-to-clock-hour policy',
  url: 'https://catalog.dunwoody.edu/catalog-student-handbook/academic-policies/credit-to-clock-hour-policy/credit-to-clock-hour-policy.pdf',
};
const SJVC: SourceRef = {
  title: 'SJVC clock and credit hour policy (WSCUC)',
  url: 'https://static.sjvc.edu/_downloads/WSCUC/Clock%20and%20Credit%20Hour%20Policy%20and%20Procedure%2008.19.pdf',
};
const PEARSON_HN: SourceRef = {
  title: 'Pearson HNC programme specification (Solihull College)',
  url: 'https://www.solihull.ac.uk/wp-content/uploads/2026/03/programme-specification-hnc-mechatronics-for-england.pdf',
};

/** Most specific first: the first that fits a module is the one named. */
export const PATTERNS: PatternRule[] = [
  {
    id: 'clock-hour-vocational',
    name: 'Clock-hour vocational programme',
    systems: ['us_semester'],
    usTerm: 'clock',
    explanation: 'nearly all hours are class hours; 30 clock hours make a semester credit',
    source: FSA_CLOCK,
  },
  {
    id: 'apprenticeship-off-the-job',
    name: 'Apprenticeship off-the-job training',
    systems: ['uk_credits'],
    programmeTypes: ['apprenticeship'],
    explanation:
      'off-the-job training is a fixed number of hours published for the standard (at least 187), not a share of the week',
    source: DFE_OTJ,
  },
  {
    id: 'internship-placement',
    name: 'Internship, placement or practicum',
    systems: ['us_semester', 'ects', 'uk_credits'],
    contactShare: [0.85, 1.01],
    explanation: 'mostly supervised practice with little out-of-class work',
    source: SJVC,
  },
  {
    id: 'lab-studio',
    name: 'Lab, studio or capstone',
    systems: ['us_semester', 'ects', 'uk_credits'],
    contactShare: [0.6, 0.85],
    explanation: 'about 2-3 supervised hours per US credit with little homework',
    source: DUNWOODY,
  },
  {
    id: 'seminar',
    name: 'Seminar',
    systems: ['us_semester', 'ects', 'uk_credits'],
    contactShare: [0.45, 0.6],
    explanation: 'more class time than a lecture course, with discussion-based preparation',
    source: DUNWOODY,
  },
  {
    id: 'higher-national',
    name: 'Higher National / RQF unit',
    systems: ['uk_credits'],
    programmeTypes: ['certificate', 'associate'],
    contactShare: [0.35, 0.45],
    explanation: 'about 40% guided learning (60 guided hours in a 150-hour, 15-credit unit)',
    source: PEARSON_HN,
  },
  {
    id: 'lecture',
    name: 'Lecture / classroom',
    systems: ['us_semester'],
    contactShare: [0.28, 0.4],
    explanation: '15 class hours and 30 out-of-class hours per semester credit',
    source: CFR_600_2,
  },
  {
    id: 'standard-taught',
    name: 'Standard taught module',
    systems: ['ects', 'uk_credits'],
    contactShare: [0.2, 0.45],
    explanation:
      "the usual split of taught or guided hours to independent study for the programme's level",
    source: OFQUAL_TQT,
  },
  {
    id: 'independent-study',
    name: 'Independent study, part-time or executive pattern',
    systems: ['us_semester', 'ects', 'uk_credits'],
    contactShare: [0, 0.2],
    explanation:
      "mostly independent study, as in taught master's, executive and part-time programmes (part-time contact is often 30-50% of full-time)",
    source: HU_ACT,
  },
];

/**
 * Everything the automated checks could not pass, gathered for the front of the curriculum
 * export.
 *
 * The 21 September review (5.11, acceptance criterion 12) found that the export "concealed
 * unresolved defects behind a polished structure": failures were scattered across step
 * tables, some steps had none, and a missing step left only a gap in the section numbering.
 * This lists, in one place:
 * - every check that failed;
 * - every check that could not be run;
 * - every step with no content;
 * - every AI proposal still awaiting institutional approval.
 *
 * Each check is recomputed from the stored content, the same way the screens compute it, so
 * the list cannot disagree with them. Pure, so it can be tested.
 */
import { essentialKscIdsOf, repeatedTopics, step4ValidationReport } from './step4Validation';
import { scopeIssue } from './capabilityScope';
import { missingAssessmentRules } from './assessmentRules';
import { currentDuplicates, evidenceSummary } from './competencyEvidence';
import { step5ValidationReport } from './step5Validation';
import { step6ReportOf } from './step6Validation';
import { step7ValidationOf } from './step7Validation';
import { step13Validation } from './step13Validation';
import { programmeLessonsHeld, validationFromStubs } from './step10Completion';
import { step11ValidationFromDecks, step12ValidationFromPacks } from './deliverableValidation';
import { kbEvidenceGaps } from './kbEvidence';
import { contentAuditIssues } from './contentAuditIssues';
import { occupationEvidenceIssues } from './occupations/occupationIndex';
import { levelOriginOf } from './programmeLevel';
import { courseIssues } from './courseSyllabusChecks';
import { complianceOf, creditConfirmedAt } from './credit/programme';
import { staleIssues } from './sourcesStaleness';

export type IssueKind = 'fail' | 'not_checked' | 'missing' | 'proposal' | 'review';

export interface UnresolvedIssue {
  step: number;
  stepName: string;
  kind: IssueKind;
  issue: string;
}

export const STEP_NAMES: Record<number, string> = {
  1: 'Programme Foundation',
  2: 'Competency Framework',
  3: 'Programme Learning Outcomes',
  4: 'Course Framework & MLOs',
  5: 'Topic-Level Sources',
  6: 'Reading Lists',
  7: 'Assessments',
  8: 'Case Studies',
  9: 'Glossary',
  10: 'Lesson Plans',
  11: 'PowerPoint Decks',
  12: 'Assignment Packs',
  13: 'Summative Exam',
  14: 'Programme Syllabus',
};

/** What each check means, in the words an academic reviewer would use. */
const CHECK_LABELS: Record<number, Record<string, string>> = {
  4: {
    hoursMatch: "Module hours add up to the programme's declared hours",
    contactHoursMatch: 'Contact hours add up to the declared contact hours',
    allPLOsCovered: 'Every programme outcome is taught by a module',
    progressionValid: 'Every prerequisite is a module that comes earlier',
    levelsAssigned: 'Every module has an academic level and year',
    levelsNonDecreasing: 'Module levels never fall from one module to the next',
    capstoneAtTopLevel: "The final module is at the programme's highest level",
    bloomRising: 'Module outcomes rise in Bloom level from early to late modules',
    noCircularDeps: 'No module depends on itself through its prerequisites',
    minMLOsPerModule:
      'Every module has enough learning outcomes for its size (2; 3 from 80 hours; 4 from 200 hours)',
    essentialCompetenciesTaught:
      'Every essential competency from Step 2 is taught by a module outcome',
  },
  5: {
    allSourcesApproved: 'Every source is from an approved category',
    recencyCompliance:
      'Sources are from the last five years, latest-edition textbooks, or justified seminal works',
    moduleRecency:
      'Every module has a source from the last five years, and fast-moving modules a recent textbook',
    minimumSourcesPerTopic: 'Every weekly topic has at least two sources',
    academicAppliedBalance: 'Sources mix academic and applied material',
    peerReviewRatio: 'At least 30% of sources are peer-reviewed',
    completeCitations: 'Every citation names its authors, year and title',
    apaAccuracy: 'Citations follow APA style',
    verifiedAccess: 'Every source can be opened',
    noPaywalled: 'No source is behind a paywall',
    everyMLOSupported: 'Every module outcome has a source',
    traceabilityComplete: 'Every source serves an outcome, and every outcome has a source',
    freeAccessRatio: 'At least 70% of sources are free to read',
  },
  6: {
    coreCountValid: 'Every module has 3 to 6 core readings',
    supplementaryCountValid: 'Every module has 4 to 8 supplementary readings',
    allCoreMapToMLO: 'Every module has core readings, each mapped to an outcome',
    allAGICompliant: 'Every reading cites a source that meets the source rules',
    academicAppliedMix: 'Every module has both academic and applied readings',
    readingTimeWithinBudget: "Reading time fits within each module's independent study hours",
    allAccessible: 'Every reading can be opened',
  },
  7: {
    allFormativesMapped: 'Every assessment states the outcome it assesses',
    allSummativesMapped: 'Every summative assessment is mapped to outcomes',
    weightsSum100: "Each module's assessment weightings add up to 100%",
    sufficientSampleQuestions: 'There are at least 20 sample questions',
    plosCovered: 'Every programme outcome is assessed',
    allModulesCovered: 'Every module has at least one assessment',
    bloomFloorMet: 'Every assessment reaches the Bloom level of its outcomes',
    formativeCountMet: 'Every module has the configured number of formative activities',
    marksConsistent:
      "Every graded assessment's marking guide and rubric add up to its mark total and split it the same way",
  },
  8: {
    hasCaseStudies: 'Case studies were generated',
    allModulesCovered: 'Every module that needs a case study has one',
    noUkLawOutsideUk: 'No UK law is cited for a programme outside the UK',
    allModulesHaveBothCases: 'Every module has both of its case studies',
    allMappedToModule: 'Every case study belongs to a module',
    allMappedToMLO: 'Every case study is mapped to an outcome',
    wordCountValid: 'Every case study is the length set for its level',
    ethicsCompliant: 'Every case study meets the ethics rules',
    hooksComplete: 'Every assessment-ready case has its assessment hooks',
    noAssessmentQuestions: 'Case studies do not carry assessment questions',
  },
  9: {
    hasTerms: 'Glossary terms were generated',
    allAssessmentTermsIncluded: 'Every term used in assessments is defined',
    definitionLengthValid: 'Every definition is 20 to 40 words',
    noCircularDefinitions: 'No term is defined by itself',
    allCrossReferencesValid: 'Every cross-reference points to a defined term',
    ukEnglishConsistent: 'Spelling is consistently UK English',
    allTermsMappedToModule: 'Every term belongs to a module',
    noDuplicateEntries: 'No term appears twice',
  },
  10: {
    allModulesHaveLessonPlans: 'Every module has its full set of lesson plans',
    allLessonDurationsValid: 'Every lesson has a valid duration',
    totalHoursMatch: "Lesson time adds up to each module's contact hours",
    allMLOsCovered: 'Every module outcome is taught in a lesson',
    caseStudiesIntegrated: 'Case studies are used in lessons',
    assessmentsIntegrated: 'Assessments are linked to lessons',
  },
  11: {
    allLessonsHavePPTs: 'Every lesson has a slide deck',
    allSlideCountsValid: 'Every deck has a valid number of slides',
    allMLOsCovered: 'Every module outcome appears in the slides',
    allCitationsValid: "Every slide citation is one of the programme's sources",
    allDecksHaveFormativeSlide: 'Every deck has a formative-check slide',
    allCaseLessonsHaveCaseSlide: 'Every lesson with a case study has case-study slides',
    allSlidesTitledWithNotes: 'Every slide has a title of its own and speaker notes',
  },
  12: {
    allModulesHaveAssignments: 'Every module has an assignment pack',
    allVariantsGenerated: 'Every delivery variant of every pack was generated',
    allMLOsCovered: "Every module outcome is assessed by its module's pack",
    allRubricsComplete: 'Every rubric is complete',
  },
  13: {
    marksAddUp: 'The total, section marks and counts agree with the questions',
    allSectionsPresent: 'Every exam section is present',
    allPLOsCovered: 'Every programme outcome is examined',
    markingSchemeComplete: 'The marking scheme covers every question',
    modelAnswersComplete: 'Every question has a model answer',
  },
};

const fromWords = (key: string) =>
  key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

function fromReport(
  step: number,
  report: Record<string, unknown> | null | undefined
): UnresolvedIssue[] {
  if (!report) return [];
  const labels = CHECK_LABELS[step] || {};
  return Object.entries(report)
    .filter(([key, value]) => key in labels && (value === false || value === null))
    .map(([key, value]) => ({
      step,
      stepName: STEP_NAMES[step],
      kind: value === false ? ('fail' as const) : ('not_checked' as const),
      issue: labels[key] || fromWords(key),
    }));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Workflowish = any;

export function unresolvedIssues(workflow: Workflowish, currentYear: number): UnresolvedIssue[] {
  const w = workflow || {};
  const modules = w.step4?.modules || [];
  const outcomes = w.step3?.outcomes || [];
  const issues: UnresolvedIssue[] = [];
  const add = (step: number, kind: IssueKind, issue: string) =>
    issues.push({ step, stepName: STEP_NAMES[step], kind, issue });

  for (let step = 1; step <= 13; step++) {
    // The approver sees that a step was left out on purpose (services/stepNotRequired).
    if (
      (w.stepsNotRequired || []).includes(step) ||
      (step !== 8 && w[`step${step}`]?.notRequired)
    ) {
      add(step, 'review', 'Recorded as not required for this programme; left out of the downloads');
    } else if (!w[`step${step}`]) add(step, 'missing', 'This step has not been generated');
  }

  // Steps written without a single knowledge-base passage (Rejin's audit, 16 October 2026).
  const moduleLabel = (id: string) => {
    const m = modules.find((x: Workflowish) => x?.id === id);
    return m?.code || m?.moduleCode || id;
  };
  for (const gap of kbEvidenceGaps(w.kbEvidence, moduleLabel)) {
    if (w[`step${gap.step}`]) add(gap.step, 'review', gap.issue);
  }

  // The job roles against national occupation codes (Rejin, 16 October 2026).
  if (w.step1) {
    const hasRoles = (w.step1.jobRoles || []).length > 0;
    for (const { kind, issue } of occupationEvidenceIssues(w.occupationEvidence, hasRoles)) {
      add(1, kind, issue);
    }
  }

  // A Step 1 whose AI content never arrived used to be saved as complete: the BBA was built
  // from August to October with no aims, summary or career pathways (found 18 October 2026).
  if (w.step1 && !(Array.isArray(w.step1.programAims) && w.step1.programAims.length)) {
    add(
      1,
      'missing',
      'Step 1 has no programme aims: the AI did not write them (or the summary and career pathways), so outcomes cannot be mapped to aims. Generate Step 1 again.'
    );
  }

  const scope = w.step1 ? scopeIssue(w.step1) : null;
  if (scope) add(1, scope.kind, scope.issue);
  // A level nobody confirmed (Logan Pacey, 17 November 2026): the pilot's Level 5 came from the
  // credential type and was never stated by the author, yet nothing in the list said so. A
  // workflow saved before the field existed counts as defaulted too (services/programmeLevel).
  if (w.step1 && levelOriginOf(w.step1) !== 'stated') {
    const level = w.step1.programmeLevel;
    add(
      1,
      'proposal',
      typeof level === 'number'
        ? `Programme level ${level} was pre-filled from the credential type and not confirmed in Step 1.`
        : 'The programme level was never set in Step 1, so the level used in Step 4 is a default.'
    );
  }
  if (w.step1?.entryRequirements && w.step1?.entryRequirementsOrigin !== 'institution') {
    add(
      1,
      'proposal',
      'Entry, language and RPL requirements were proposed by the AI and need institutional approval'
    );
  }
  // The evidence behind each competency statement, and statements that may be the same one
  // (the 21 September review, 5.2).
  if (w.step2) {
    const evidence = evidenceSummary(w.step2);
    if (!evidence.checked) {
      add(2, 'not_checked', 'The evidence behind the competency statements has not been checked');
    } else if (evidence.unsupported.length) {
      add(
        2,
        'review',
        `${evidence.unsupported.length} of ${evidence.checked} competency statements have no supporting passage in the knowledge base: ${evidence.unsupported
          .slice(0, 10)
          .join(', ')}${evidence.unsupported.length > 10 ? '…' : ''}`
      );
    }
    for (const pair of currentDuplicates(w.step2)) {
      add(
        2,
        'review',
        `${pair.first} and ${pair.second} may state the same competency: merge them, or make the difference explicit`
      );
    }
  }
  // Essential Step 2 competencies that no programme outcome covers (the 21 September review,
  // 5.3: the coverage figure did not say which competency was missing).
  if (w.step2 && w.step3) {
    const linked = new Set(outcomes.flatMap((o: Workflowish) => o?.linkedKSCs || []));
    const essential = [
      ...(w.step2.knowledgeItems || []),
      ...(w.step2.skillItems || []),
      ...(w.step2.competencyItems || w.step2.attitudeItems || []),
    ].filter((k: Workflowish) => k?.importance === 'essential' && k?.id && !linked.has(k.id));
    if (essential.length) {
      add(
        3,
        'review',
        `${essential.length} essential competency item(s) are not covered by any programme outcome: ${essential
          .slice(0, 8)
          .map((k: Workflowish) => k.id)
          .join(', ')}${essential.length > 8 ? '…' : ''}`
      );
    }
  }
  if (w.step4) {
    issues.push(
      ...fromReport(
        4,
        step4ValidationReport({
          modules,
          ploIds: outcomes.map((o: Workflowish) => o.code || o.id),
          declaredHours: w.step1?.creditFramework?.totalHours || 0,
          declaredContactHours: w.step1?.creditFramework?.contactHours,
          essentialKscIds: essentialKscIdsOf(w.step2),
          step1: w.step1,
        }) as unknown as Record<string, unknown>
      )
    );
  }
  for (const { first, second } of repeatedTopics(modules)) {
    add(
      4,
      'review',
      `"${first.topic}" (${first.module}) and "${second.topic}" (${second.module}) look alike: confirm the second builds on the first rather than repeating it`
    );
  }
  if (w.step5) {
    issues.push(
      ...fromReport(
        5,
        step5ValidationReport(w.step5.sources || [], modules, currentYear) as unknown as Record<
          string,
          unknown
        >
      )
    );
  }
  issues.push(
    ...fromReport(
      6,
      step6ReportOf(w, currentYear)?.validationReport as unknown as Record<string, unknown>
    )
  );
  issues.push(...fromReport(7, step7ValidationOf(w) as unknown as Record<string, unknown> | null));
  // Institutional policy the generator must not write itself (the 21 September review, 5.7).
  const rulesMissing = missingAssessmentRules(w.assessmentRules);
  if (rulesMissing.length) {
    add(7, 'missing', `Assessment rules not stated by the institution: ${rulesMissing.join(', ')}`);
  }
  // A programme recorded as needing no case studies is not short of them.
  if (w.step8 && !w.step8.notRequired) issues.push(...fromReport(8, w.step8.validationReport));
  if (w.step9) issues.push(...fromReport(9, w.step9.validationReport));
  if (w.step10) {
    issues.push(
      ...fromReport(
        10,
        validationFromStubs(modules, w.step10) as unknown as Record<string, unknown>
      )
    );
    // The faults the subject expert found by reading every module (contentAuditIssues).
    const hasLessons = (w.step10.moduleLessonPlans || []).length > 0;
    for (const { kind, issue } of contentAuditIssues(w.contentAudit, hasLessons)) {
      add(10, kind, issue);
    }
  }
  if (w.step11) {
    const decks = (w.step11.modulePPTDecks || []).flatMap((m: Workflowish) => m?.pptDecks || []);
    issues.push(
      ...fromReport(
        11,
        step11ValidationFromDecks(decks, programmeLessonsHeld(w.step10)) as unknown as Record<
          string,
          unknown
        >
      )
    );
  }
  if (w.step12) {
    issues.push(
      ...fromReport(
        12,
        step12ValidationFromPacks(
          w.step12.moduleAssignmentPacks || [],
          modules
        ) as unknown as Record<string, unknown>
      )
    );
  }
  // Step 14 is optional: it needs the cohort's instructor details, so an absent syllabus is not
  // a missing step. One that was started is held to the same standard as the AI's other output.
  if (w.step14) {
    if (!w.step14.generatedSections) {
      add(14, 'missing', 'The syllabus has been started but not generated');
    } else if (!w.step14.approvedAt) {
      add(14, 'proposal', 'The syllabus was generated by the AI and has not been approved');
    }
    // The completeness check stored with each course syllabus (services/courseSyllabusChecks).
    const stored = (w.step14.generatedSections?.moduleSyllabi || [])
      .filter((m: Workflowish) => m?.completeness)
      .map((m: Workflowish) => ({ ...m, ...m.completeness }));
    for (const issue of courseIssues(stored)) add(14, 'fail', issue);
    if (w.step14.generatedSections && !stored.length) {
      add(14, 'not_checked', 'The course syllabi have not been checked: regenerate the syllabus');
    }
  }
  if (w.step13?.sectionA) {
    issues.push(
      ...fromReport(13, step13Validation(w.step13, outcomes) as unknown as Record<string, unknown>)
    );
  }

  // The credit standard (services/credit; Logan Pacey's spec, 25 November 2026): alerts nobody
  // answered, and values faculty kept with their reasons.
  if (w.step1 && modules.length) {
    if (!creditConfirmedAt(w.step1)) {
      add(
        4,
        'not_checked',
        'No credit system has been confirmed in Step 1, so module credits and hours have not been checked against a standard'
      );
    } else {
      for (const a of complianceOf(w)) {
        const source = !a.source
          ? ''
          : a.source.recommended || !a.source.url
            ? ' (basis: recommended default; no official rule sets it)'
            : ` (source: ${a.source.title}, ${a.source.url})`;
        if (a.override) {
          add(4, 'review', `${a.message} Kept by faculty: "${a.override.reason}"${source}`);
        } else {
          add(4, 'fail', `${a.blocking ? 'Must be fixed: ' : ''}${a.message}${source}`);
        }
      }
    }
  }

  // Steps 6-14 out of date since Step 5's sources changed (services/sourcesStaleness).
  const staleSteps = Object.keys(w.staleSteps || {}).sort((a, b) => Number(a) - Number(b));
  const staleTexts = staleIssues(w.staleSteps);
  staleSteps.forEach((step, i) => add(Number(step), 'review', staleTexts[i]));
  return issues;
}

/**
 * The computed checks that failed for one step, in the reviewer's words. Approval of Steps 8 to 13
 * is held on these unless a reason is given (routes/workflowRoutes, services/approvalChecks):
 * until 22 December 2026 those steps were approved on existence alone, with their own checks
 * showing failures (audit of 21 December: Steps 7, 8 and 9 approved with failed checks and no
 * reason asked).
 */
export function failedChecksOf(
  workflow: Workflowish,
  step: number,
  currentYear: number = new Date().getFullYear()
): string[] {
  return unresolvedIssues(workflow, currentYear)
    .filter((i) => i.step === step && i.kind === 'fail')
    .map((i) => i.issue);
}

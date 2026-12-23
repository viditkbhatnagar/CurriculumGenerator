/**
 * The second copies a step keeps of its own content: grouped lists that its screen or its Word
 * file reads instead of the main list. Built here for generation and rebuilt here after an edit,
 * so an edited case, term or question reads the same wherever it is shown. Pure.
 */

import { inheritOutcomeLinks } from './readingCoverage';
import { step6Checks, step6Issues, step6Passed } from './step6Validation';

// Stored steps are free-form documents.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const wordsIn = (text: unknown) =>
  String(text || '')
    .split(/\s+/)
    .filter(Boolean).length;

/**
 * Recompute every Step 6 aggregate from a list of readings.
 *
 * Extracted from processStep6 for the same reason as its Step 5 counterpart: repairing a
 * single module must produce the same totals, summaries and validation verdict a full
 * generation would, with no LLM call. Without it, filling one gap would leave the counts
 * and compliance report describing the reading list as it was before.
 */
export function buildStep6Summary(
  generated: Json[],
  modules: Json[],
  extras: { failedModules?: Json[]; sources?: Json[] } = {}
): Json {
  // A reading the model left unlinked takes the outcomes of the source it cites; without a
  // linked outcome it reaches no lesson (see readingCoverage.inheritOutcomeLinks).
  const readings = inheritOutcomeLinks(generated, extras.sources || [], modules);
  const moduleReadings: Record<string, Json[]> = {};
  for (const reading of readings) {
    const modId = reading.moduleId || 'unassigned';
    if (!moduleReadings[modId]) moduleReadings[modId] = [];
    moduleReadings[modId].push(reading);
  }

  // Module summaries and the validation report, computed from the Step 5 source each
  // reading cites: see step6Validation.
  const { moduleSummaries, validationReport } = step6Checks({
    readings,
    modules,
    sources: extras.sources || [],
    currentYear: new Date().getFullYear(),
  });

  // Overall counts
  const coreCount = readings.filter((r) => r.category === 'core').length;
  const supplementaryCount = readings.filter((r) => r.category === 'supplementary').length;
  const totalCoreMinutes = readings
    .filter((r) => r.category === 'core')
    .reduce((sum, r) => sum + (r.estimatedReadingMinutes || 0), 0);
  const totalSuppMinutes = readings
    .filter((r) => r.category === 'supplementary')
    .reduce((sum, r) => sum + (r.estimatedReadingMinutes || 0), 0);

  const validationIssues = step6Issues(validationReport);

  const isValid = step6Passed(validationReport);

  return {
    readings,
    moduleReadings,
    moduleSummaries,
    totalReadings: readings.length,
    coreCount,
    supplementaryCount,
    totalCoreMinutes,
    totalSupplementaryMinutes: totalSuppMinutes,
    totalReadingMinutes: totalCoreMinutes + totalSuppMinutes,
    validationReport,
    isValid,
    validationIssues,
    // Modules whose reading list could not be generated even after a retry. Recorded so
    // a missing module is something the author is told about rather than something they
    // discover by noticing it absent from an exported document.
    failedModules: extras.failedModules || [],
    validatedAt: new Date(),
  };
}

/** Step 8's cases by module and by type, with each case's word count brought up to date. */
export function groupCases(caseStudies: Json[]) {
  const moduleCoverage: Record<string, Json[]> = {};
  const casesByType: Record<string, Json[]> = {
    practice: [],
    discussion: [],
    assessment_ready: [],
  };
  for (const cs of caseStudies) {
    cs.wordCount = wordsIn(cs.scenario);
    (moduleCoverage[cs.moduleId || 'unassigned'] ??= []).push(cs);
    (casesByType[cs.caseType || 'assessment_ready'] ??= []).push(cs);
  }
  return {
    moduleCoverage,
    casesByType,
    totalCases: caseStudies.length,
    practiceCount: casesByType.practice.length,
    discussionCount: casesByType.discussion.length,
    assessmentReadyCount: casesByType.assessment_ready.length,
  };
}

/** Step 9's terms by category and by module, with each definition's word count brought up to date. */
export function groupTerms(terms: Json[], modules: Json[]) {
  const termsByCategory: Record<string, Json[]> = {};
  for (const term of terms) {
    term.wordCount = wordsIn(term.definition);
    (termsByCategory[term.category || 'General'] ??= []).push(term);
  }
  const moduleTermLists = modules.map((mod) => {
    const own = terms.filter(
      (t) => t.sourceModules?.includes(mod.id) || t.sourceModules?.includes(mod.moduleCode)
    );
    return { moduleId: mod.id, moduleTitle: mod.title, terms: own, termCount: own.length };
  });
  const acronyms = terms.filter((t) => t.isAcronym);
  return {
    totalTerms: terms.length,
    categories: [...new Set(terms.map((t) => t.category).filter(Boolean))],
    termsByCategory,
    moduleTermLists,
    acronyms,
    acronymCount: acronyms.length,
    assessmentTermsCount: terms.filter((t) => t.usedInAssessment || t.priority === 'must_include')
      .length,
    averageDefinitionLength: terms.length
      ? Math.round(terms.reduce((sum, t) => sum + t.wordCount, 0) / terms.length)
      : 0,
  };
}

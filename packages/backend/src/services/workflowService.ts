/**
 * Workflow Service
 * Orchestrates the 9-step AI-Integrated Curriculum Generation Workflow v2.2
 *
 * This service handles:
 * - Step-by-step content generation using OpenAI with Knowledge Base context
 * - SME input validation and quality checks
 * - Progress tracking and state management
 * - AGI Standards enforcement
 * - RAG-enhanced generation from ingested knowledge base documents
 */

import { programmeLevelFromInput } from './programmeLevel';
import { outlineBlock } from './courseDocumentMapping';
import { step7Percent } from './step7Progress';
import { StepStopped, step7TimeLimitMinutes, stopReason } from './stepStop';
import mongoose from 'mongoose';
import { CurriculumWorkflow, ICurriculumWorkflow } from '../models/CurriculumWorkflow';
import { openaiService } from './openaiService';
import { loggingService } from './loggingService';
import { KnowledgeBaseService } from './knowledgeBaseService';
import { getWorkflowBookGrounding, buildBookGroundingBlock } from './bookGroundingService';
import { formatKBContextForPrompt, retrieveKBContext } from './kbRetrieval';
import {
  knowledgeBaseSources,
  knowledgeBaseSourcesServingOutcomes,
  markKnowledgeBaseSources,
  moduleSourceQueries,
} from './moduleSourceQueries';
import { checkModelLinks } from './sourceLinkCheck';
import { occupationPromptBlock } from './occupations/occupationStore';
import { capturePrompts, CapturedPrompt } from './promptCapture';
import { programmeContextBlock, programmeFraming } from './programmeFraming';
import { normaliseBloomLevel } from '../utils/bloomLevels';
import { aimIndex, step3CoverageReport, tidyOutcome } from './outcomeCoverage';
import {
  moduleReadingSummary,
  readingBudgetFor,
  sourceComplexity,
  tidyModuleReadings,
  topUpReadings,
} from './readingCuration';
import {
  deliveryGuidance,
  moduleCountFor,
  progressionGuidance,
  smeConstraintLines,
  StructureOrigin,
  structureStatusLine,
} from './moduleFramework';
import {
  competencyCeiling,
  jobTaskIndex,
  jobTaskPromptLines,
  tidyStep2Output,
} from './competencyFramework';
import { CREDIT_MULTIPLIERS, creditsForHours } from '../utils/credits';
import { applyCreditDefaults } from './credit/modules';
import { deliveryKindOf, systemIdOf } from './credit/standard';
import {
  creditConfirmedAt,
  creditFrameworkFor,
  programmeCreditsOf,
  standardOf,
} from './credit/programme';
import {
  caseLengthValid,
  caseLengthRepairNote,
  scenarioExpansionPrompt,
  scenarioWords,
  caseLevelFor,
  caseSpecFor,
  caseTierGuide,
  CaseSpec,
} from './caseStudySpec';
import { applyAssessmentWeightings, weightingsAreComplete } from '../utils/assessmentWeighting';
import { step7Passed, step7Validation } from './step7Validation';
import { step6Checks, step6Issues, step6Passed } from './step6Validation';
import { inheritOutcomeLinks, unlinkedReadings } from './readingCoverage';
import { checkCompetencyEvidence } from './competencyEvidenceRunner';
import { approvedSummativeFor, step7SpecifiesExam } from './step7Authority';
import config from '../config';
import {
  nextIncompleteModuleIndex,
  completedModuleIds as step10CompletedModuleIds,
  expectedLessonCount,
  summariseFromStubs,
  validationFromStubs,
} from './step10Completion';
import { saveModulePlan, loadModulePlan, withLessons, loadLessonIndex } from './step10Store';
import { reachStep, recordStepGenerated, refuseEmpty } from './stepGating';
import { step12Index } from '../utils/step12Edit';
import {
  loadModulePack,
  loadPackRows,
  offloadLegacyPacks,
  savePackRow,
  withPacks,
} from './step12Store';
import { hydratePackEntries } from './step12Stubs';
import { hasContent, matchBatchContent, returnedModules } from './step4Batch';
import {
  bodyOfKnowledgeBlockFor,
  libraryChapterSources,
  libraryFor,
  moduleConceptsBlock,
  libraryConceptCodesFor,
} from '../knowledge/programmeLibrary';
import {
  step5ValidationReport,
  step5Compliant,
  isFreeAccess,
  MIN_SOURCES_PER_TOPIC,
  topicsBelowSourceFloor,
  topicsCoveredWeakly,
  sourcesPerTopic,
  sourceCompliant,
  isAppliedSource,
} from './step5Validation';
import { deckSourcesFromWorkflow } from './deckRequiredSlides';
import { isFastMovingModule, moduleRecencyProblems, withRecencyNotes } from './sourceRecency';
import { step5ProgressAt } from './step5Progress';
import { moduleVerdict } from './moduleCompliance';
import {
  step11ValidationFromDecks,
  step12SummaryFromPacks,
  step12ValidationFromPacks,
  completePackModuleIds,
  isModulePackComplete,
  isPlaceholderVariant,
  missingPackVariants,
} from './deliverableValidation';
import {
  circularDefinitions,
  filterCrossReferences,
  mergeAcronymEntries,
  usSpellings,
  DEFINITION_WORDS,
  applyRewrittenDefinitions,
  definitionRewritePrompt,
  definitionsOutOfRange,
} from './glossaryValidation';
import { attachTextbookSources } from './glossaryTextbookSources';
import { MIN_READINGS, balanceCoreSupplementary } from './readingRanges';
import { searchConcepts } from '../knowledge/retrieval';
import { visibleConcept } from '../knowledge/bookAccess';
import { chaptersServingOutcomes } from '../knowledge/chapterSources';
import { casesWithAssessmentQuestions } from './caseStudyValidation';
import {
  scenarioProfileFor,
  scenarioDirective,
  ukLawInNonUkCases,
  ukLawRepairNote,
} from './scenarioContext';
import {
  gatherModuleSources,
  deriveSubjectFields,
  buildModuleProfiles,
  citationAuthors,
  SourceLookupUnavailable,
} from './academicSourceService';
import {
  buildModuleSemantics,
  rankByMeaning,
  scoreAgainstMLOs,
  scoreAgainstModules,
  assignOutcomes,
  assignTopics,
  linkSourcesToTopics,
  MLO_SUPPORT_FLOOR,
  type ModuleSemantics,
} from './sourceRelevanceService';

// Initialize RAG Engine and Knowledge Base Service for context retrieval
const knowledgeBaseService = new KnowledgeBaseService();
import {
  Step1ProgramFoundation,
  Step2CompetencyKSA,
  Step3PLOs,
  Step4CourseFramework,
  Step5Sources,
  Step6ReadingLists,
  Step7Assessments,
  Step8CaseStudies,
  Step9Glossary,
  CreditSystem,
  DeliveryMode,
  BloomLevel,
} from '../types/newWorkflow';
import { normaliseTopic } from '../utils/topicShape';
import { levelsFor, ukLevelOf, withModuleLevels } from './moduleLevels';
import { moduleContextBlock } from './moduleContext';
import { caseDifficultyChecks, caseSpecForModule, caseTopicsFor } from './caseDifficulty';
import {
  essentialKscIdsOf,
  step4Progression,
  step4ValidationReport,
  studentHoursOf,
} from './step4Validation';
import {
  LEVEL_RULE,
  OUTCOME_COUNT_RULE,
  levelSummary,
  minOutcomesFor,
  modulesShortOfOutcomes,
  unlinkedEssentials,
  unlinkedProgrammeOutcomes,
  untaughtTopics,
  TOPIC_RULE,
} from './step4Guidance';

// ============================================================================
// CREDIT CALCULATION UTILITIES
// ============================================================================

interface CreditCalculation {
  totalHours: number;
  contactHours: number;
  independentHours: number;
  contactPercent: number;
}

const DEFAULT_CONTACT_PERCENT: Record<string, number> = {
  uk: 30, // Frontend naming
  uk_credits: 30,
  ects: 30,
  us_semester: 33, // Defined ratio, not default
  non_credit: 30,
};

function calculateCredits(
  system: string,
  credits: number | undefined,
  totalHoursInput: number | undefined,
  customContactPercent?: number
): CreditCalculation {
  let totalHours: number;
  let contactPercent: number;

  // Normalize system name
  const normalizedSystem = system || 'uk';

  // Calculate total hours based on credit system
  if (normalizedSystem === 'non_credit') {
    totalHours = totalHoursInput || 120;
  } else {
    const multiplier = CREDIT_MULTIPLIERS[normalizedSystem] || 10;
    totalHours = (credits || 60) * multiplier;
  }

  // Determine contact hours percentage
  if (customContactPercent) {
    contactPercent = customContactPercent;
  } else {
    contactPercent = DEFAULT_CONTACT_PERCENT[normalizedSystem] || 30;
  }

  const contactHours = Math.round(totalHours * (contactPercent / 100));
  const independentHours = totalHours - contactHours;

  return {
    totalHours,
    contactHours,
    independentHours,
    contactPercent,
  };
}

/**
 * How many modules a programme should be built from: the author's number, else credits over a
 * typical module size in the programme's own credit system, else hours (services/moduleFramework).
 * It used to divide every system's credits by 6, which suits ECTS but made a 60-credit UK
 * certificate ten modules and a 36-credit US MBA six.
 */
export function suggestedModuleCount(step1: any, requested?: number): number {
  return moduleCountFor(step1, requested).count;
}

/**
 * Most modules one response can carry in full detail.
 *
 * Eight modules with topics, activities and MLOs came to roughly 27k tokens.
 * Beyond that the response either truncates — leaving unparseable JSON, which
 * fails the job with nothing to show the author — or takes long enough to stall.
 * Larger programmes are outlined first and then detailed in batches.
 */
const SINGLE_CALL_MODULE_LIMIT = 8;

/** Appended to a module's source prompt when its first answer had no applied source. */
const APPLIED_ONLY_INSTRUCTION = `THIS REQUEST IS FOR APPLIED SOURCES ONLY. The module's first list had no applied source, and every module needs at least one. Return 2-3 sources of type "applied": free industry_report, professional_body or government_research publications from real, named organisations that support this module's outcomes, each with its URL. Return no academic sources.`;

// Step 5 used to receive knowledge-base passages and cite none of them: the source mix it asks
// for has no place for a stored document, and the passages carried no URL (programme-expansion
// audit, doc 11). Added only when at least one passage has a URL.
const KB_CITATION_INSTRUCTION = `
=== CITING THE KNOWLEDGE BASE ===
A passage above that shows a URL comes from a document the institution has approved and stored.
If such a document genuinely covers this module, cite it as one of the sources: its title, its
publisher, type "applied", category "government_research" for a government or standards body and
otherwise "industry_report" or "professional_body", accessStatus "free_access", and EXACTLY the
URL shown. It may take the place of an industry/practitioner source or the professional-body
source, and its URL may be used although its domain is not listed below. Never change that URL,
and never cite a passage that does not apply to this module.
`;

// Moved to utils/bloomLevels so pure, testable modules can use them; re-exported for callers.
export { BLOOM_LEVEL_ORDER, normaliseBloomLevel } from '../utils/bloomLevels';

// ============================================================================
// WORKFLOW SERVICE CLASS
// ============================================================================

class WorkflowService {
  // ==========================================================================
  // WORKFLOW MANAGEMENT
  // ==========================================================================

  /**
   * Create a new curriculum workflow
   */
  async createWorkflow(projectName: string, userId: string): Promise<ICurriculumWorkflow> {
    const workflow = new CurriculumWorkflow({
      projectName,
      createdBy: new mongoose.Types.ObjectId(userId),
      currentStep: 1,
      status: 'step1_pending',
    });

    await workflow.save();

    loggingService.info('New curriculum workflow created', {
      workflowId: workflow._id,
      projectName,
      userId,
    });

    return workflow;
  }

  /**
   * Get workflow by ID
   */
  async getWorkflow(workflowId: string): Promise<ICurriculumWorkflow | null> {
    return CurriculumWorkflow.findById(workflowId);
  }

  /**
   * Get workflows for user
   */
  async getUserWorkflows(userId: string): Promise<ICurriculumWorkflow[]> {
    return CurriculumWorkflow.find({ createdBy: new mongoose.Types.ObjectId(userId) }).sort({
      updatedAt: -1,
    });
  }

  // ==========================================================================
  // STEP 1: PROGRAM FOUNDATION
  // ==========================================================================

  /**
   * Process Step 1 SME inputs and generate program foundation
   * Accepts structured input from frontend (per workflow v2.2)
   */
  async processStep1(
    workflowId: string,
    input: {
      // Program Identity
      programTitle: string;
      programDescription: string;
      academicLevel:
        | 'certificate'
        | 'micro-credential'
        | 'diploma'
        | 'bachelor'
        | 'postgraduate-diploma'
        | 'master';
      qualificationType?: string;
      frameworkLevel?: string;
      governingFramework?: string;
      programmeLevel?: number;
      programmeLevelOrigin?: 'stated' | 'default';

      // Credit Framework (v2.2)
      isCreditAwarding?: boolean;
      creditSystem: CreditSystem | string;
      credits?: number;
      totalHours?: number;
      customContactPercent?: number;

      // Target Learner Profile (structured v2.2)
      targetLearnerAgeRange?: string;
      targetLearnerEducationalBackground?: string;
      targetLearnerIndustrySector?: string;
      targetLearnerExperienceLevel?: 'beginner' | 'professional' | 'expert';
      targetLearner?: any; // Legacy: string or object

      // Delivery
      deliveryMode: DeliveryMode | string;
      deliveryDescription?: string;

      // Labour Market
      programPurpose: string;
      jobRoles: any[]; // Array of { title, description, tasks } or strings

      // Declared scope (services/capabilityScope)
      subjectArea?: string;
      scopeAcknowledged?: boolean;
    }
  ): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow) {
      throw new Error('Workflow not found');
    }

    loggingService.info('Processing Step 1: Program Foundation', { workflowId });

    // Normalize credit system name (frontend sends 'uk', backend uses 'uk_credits')
    const normalizedCreditSystem = this.normalizeCreditSystem(input.creditSystem as string);

    // Calculate credit framework
    const creditCalc = calculateCredits(
      normalizedCreditSystem,
      input.credits || 60,
      input.totalHours,
      input.customContactPercent
    );

    // Build target learner profile
    const targetLearnerProfile = this.buildTargetLearnerProfile(input);

    // Normalize job roles
    const normalizedJobRoles = this.normalizeJobRoles(input.jobRoles || []);

    // Calculate completeness score
    const completenessScore = this.calculateStep1Completeness({
      ...input,
      targetLearner: targetLearnerProfile,
      jobRoles: normalizedJobRoles,
    });

    // Generate AI content if completeness is sufficient.
    //
    // A failure here used to be logged and swallowed: the step was saved as complete with no
    // summary, aims or career pathways, and a regeneration that failed wiped the ones already
    // there. The BBA was built from August to October without aims that way (found 18 October
    // 2026). Now the SME's inputs are still saved, the previous generated content is kept, and
    // the step is left incomplete and reported as failed below.
    let generatedContent: any = {};
    let generationError: string | null = null;
    if (completenessScore >= 70) {
      try {
        generatedContent = await this.generateStep1Content(
          { ...input, targetLearner: targetLearnerProfile, jobRoles: normalizedJobRoles },
          creditCalc,
          workflowId
        );
      } catch (err) {
        loggingService.error('Failed to generate Step 1 AI content', { error: err });
        generationError = err instanceof Error ? err.message : String(err);
      }
      if (!generationError && !(generatedContent?.programAims || []).length) {
        generationError = 'The AI returned no programme aims';
      }
      if (generationError) {
        const previous: any = workflow.step1 || {};
        generatedContent = {
          executiveSummary: previous.executiveSummary,
          programAims: previous.programAims,
          entryRequirements: previous.entryRequirements,
          careerPathways: previous.careerPathways,
        };
      }
    }
    const step1Complete = completenessScore >= 70 && !generationError;

    // The credit-system panel's choices (services/credit), read before Step 1 is rewritten.
    const previousFramework: any = (workflow.step1 as any)?.creditFramework;

    // Store step data (with v2.2 structured format)
    workflow.step1 = {
      programTitle: input.programTitle || '',
      programDescription: input.programDescription || '',
      subjectArea: input.subjectArea,
      scopeAcknowledged: input.scopeAcknowledged,
      academicLevel: input.academicLevel || 'certificate',
      creditFramework: {
        system: normalizedCreditSystem as CreditSystem,
        isCreditAwarding: input.isCreditAwarding ?? true,
        creditSystem: normalizedCreditSystem as CreditSystem,
        credits: input.credits,
        totalHours: creditCalc.totalHours,
        contactHoursPercent: creditCalc.contactPercent,
        contactHours: creditCalc.contactHours,
        independentHours: creditCalc.independentHours,
        customContactPercent: input.customContactPercent,
      },
      targetLearner: targetLearnerProfile,
      delivery: {
        mode: (input.deliveryMode || 'hybrid_blended') as DeliveryMode,
        description: input.deliveryDescription || '',
        customContactHoursPercent: input.customContactPercent,
      },
      programPurpose: input.programPurpose || '',
      jobRoles: normalizedJobRoles,
      // What the institution states about the qualification; each prompt prefers these to the
      // title and the form's three-value level (services/programmeFraming).
      ...(input.qualificationType ? { qualificationType: input.qualificationType } : {}),
      ...(input.frameworkLevel ? { frameworkLevel: input.frameworkLevel } : {}),
      ...(input.governingFramework ? { governingFramework: input.governingFramework } : {}),
      // The level set in Step 1 and whether the author stated it (services/programmeLevel).
      ...(programmeLevelFromInput(input) || {}),
      executiveSummary: generatedContent.executiveSummary,
      programAims: generatedContent.programAims,
      entryRequirements: generatedContent.entryRequirements,
      // Generated, never supplied by the institution: the export presents it as a proposal.
      entryRequirementsOrigin: 'proposal',
      careerPathways: generatedContent.careerPathways,
      ...(generationError
        ? { generationError: { message: generationError, at: new Date().toISOString() } }
        : {}),
      completenessScore,
      validatedAt: new Date(),
    };

    // The panel's selection and confirmation survive a Step 1 re-run while the credit system is
    // the same, and the framework is recomputed from that standard rather than the fixed
    // multipliers (Logan Pacey's credit-system spec, 25 November 2026).
    const keptSelection = previousFramework?.selection;
    if (keptSelection && systemIdOf(keptSelection.system) === systemIdOf(normalizedCreditSystem)) {
      const { creditFramework } = creditFrameworkFor(
        (workflow.step1 as any).creditFramework,
        { ...keptSelection, deliveryMode: deliveryKindOf(input.deliveryMode) },
        Number(input.credits) || Number(previousFramework.credits) || 60
      );
      (creditFramework as any).confirmedAt = previousFramework.confirmedAt || null;
      (workflow.step1 as any).creditFramework = creditFramework;
    }

    // Update progress
    let step1Progress = workflow.stepProgress.find((p) => p.step === 1);
    if (!step1Progress) {
      workflow.stepProgress.push({
        step: 1,
        status: 'in_progress',
        startedAt: new Date(),
      });
      step1Progress = workflow.stepProgress.find((p) => p.step === 1);
    }
    if (step1Progress) {
      step1Progress.status = step1Complete ? 'completed' : 'in_progress';
      step1Progress.startedAt = step1Progress.startedAt || new Date();
      if (step1Complete) {
        step1Progress.completedAt = new Date();
      }
    }

    workflow.status = step1Complete ? 'step1_complete' : 'step1_pending';

    // Keep the workflow's display name (shown in the header and the
    // dashboard) in sync with the program title entered in Step 1.
    if (input.programTitle && input.programTitle.trim()) {
      workflow.projectName = input.programTitle.trim();
    }

    await workflow.save();

    loggingService.info('Step 1 processed', {
      workflowId,
      completenessScore,
      status: workflow.status,
    });

    // The inputs are saved; the generation is reported as the failure it is, so the screen
    // shows an error instead of a completed step with nothing in it.
    if (generationError) {
      throw new Error(
        `Your Step 1 details were saved, but the AI could not write the summary, aims, entry requirements and career pathways (${generationError}). Generate Step 1 again.`
      );
    }

    return workflow;
  }

  /**
   * Normalize credit system naming between frontend and backend
   */
  private normalizeCreditSystem(system: string): string {
    const mapping: Record<string, string> = {
      uk: 'uk_credits',
      uk_credits: 'uk_credits',
      ects: 'ects',
      us_semester: 'us_semester',
      non_credit: 'non_credit',
    };
    return mapping[system] || 'uk_credits';
  }

  /**
   * Build target learner profile from frontend input
   * Handles both legacy string format and new structured format
   */
  private buildTargetLearnerProfile(input: any): any {
    // If new structured fields are provided, use them
    if (input.targetLearnerIndustrySector || input.targetLearnerExperienceLevel) {
      return {
        ageRange: input.targetLearnerAgeRange || '',
        educationalBackground: input.targetLearnerEducationalBackground || '',
        industrySector: input.targetLearnerIndustrySector || '',
        experienceLevel: input.targetLearnerExperienceLevel || 'professional',
      };
    }

    // Legacy: if targetLearner is already an object, use it
    if (input.targetLearner && typeof input.targetLearner === 'object') {
      return {
        ageRange: input.targetLearner.ageRange || '',
        educationalBackground: input.targetLearner.educationalBackground || '',
        industrySector: input.targetLearner.industrySector || '',
        experienceLevel: input.targetLearner.experienceLevel || 'professional',
      };
    }

    // Legacy: if targetLearner is a string, convert to object
    if (typeof input.targetLearner === 'string') {
      return {
        ageRange: '',
        educationalBackground: input.targetLearner,
        industrySector: '',
        experienceLevel: 'professional',
      };
    }

    // Default empty profile
    return {
      ageRange: '',
      educationalBackground: '',
      industrySector: '',
      experienceLevel: 'professional',
    };
  }

  /**
   * Normalize job roles array to consistent format
   * Handles both string arrays and object arrays
   */
  private normalizeJobRoles(roles: any[]): any[] {
    if (!Array.isArray(roles)) return [];

    return roles
      .map((role) => {
        if (typeof role === 'string') {
          return {
            title: role,
            description: '',
            tasks: [],
          };
        }
        return {
          title: role.title || '',
          description: role.description || '',
          tasks: Array.isArray(role.tasks) ? role.tasks.filter((t: string) => t?.trim()) : [],
        };
      })
      .filter((role) => role.title?.trim());
  }

  private calculateStep1Completeness(input: any): number {
    let score = 0;
    const weights = {
      programTitle: 10,
      programDescription: 15,
      academicLevel: 5,
      creditSystem: 10,
      targetLearner: 15,
      deliveryMode: 10,
      programPurpose: 15,
      jobRoles: 20,
    };

    if (input.programTitle?.length >= 5) score += weights.programTitle;
    if (input.programDescription?.length >= 50) score += weights.programDescription;
    if (input.academicLevel) score += weights.academicLevel;
    if (input.creditSystem) score += weights.creditSystem;
    // Handle targetLearner as string or object
    if (typeof input.targetLearner === 'string' && input.targetLearner.length >= 20) {
      score += weights.targetLearner;
    } else if (input.targetLearner?.industrySector && input.targetLearner?.experienceLevel) {
      score += weights.targetLearner;
    } else if (input.targetLearner?.educationalBackground?.length >= 10) {
      score += weights.targetLearner;
    }
    if (input.deliveryMode) score += weights.deliveryMode;
    if (input.programPurpose?.length >= 20) score += weights.programPurpose;
    // Handle jobRoles as array of strings or objects
    const jobRolesCount = Array.isArray(input.jobRoles)
      ? input.jobRoles.filter((r: any) => (typeof r === 'string' ? r.trim() : r?.title)).length
      : 0;
    if (jobRolesCount >= 2) score += weights.jobRoles;

    return score;
  }

  private async generateStep1Content(
    input: any,
    creditCalc: CreditCalculation,
    workflowId?: string
  ): Promise<any> {
    // Build target learner info from structured profile
    const targetLearner = input.targetLearner || {};
    const targetLearnerInfo =
      [
        targetLearner.ageRange ? `Age: ${targetLearner.ageRange}` : '',
        targetLearner.educationalBackground
          ? `Education: ${targetLearner.educationalBackground}`
          : '',
        targetLearner.industrySector ? `Industry: ${targetLearner.industrySector}` : '',
        targetLearner.experienceLevel ? `Experience: ${targetLearner.experienceLevel}` : '',
      ]
        .filter(Boolean)
        .join(', ') || 'Working professionals';

    // Build job roles with descriptions and tasks
    const jobRolesInfo = Array.isArray(input.jobRoles)
      ? input.jobRoles
          .map((r: any) => {
            const title = typeof r === 'string' ? r : r.title;
            const description = r.description || '';
            const tasks = Array.isArray(r.tasks) ? r.tasks.filter(Boolean) : [];
            return { title, description, tasks };
          })
          .filter((r: any) => r.title)
      : [];

    const jobRolesDetail = jobRolesInfo
      .map((r: any) => {
        let detail = `- ${r.title}`;
        if (r.description) detail += `\n  Description: ${r.description}`;
        if (r.tasks.length > 0) detail += `\n  Tasks: ${r.tasks.join('; ')}`;
        return detail;
      })
      .join('\n');

    const framing = programmeFraming(input);

    // === RETRIEVE KNOWLEDGE BASE CONTEXT ===
    const kbQueries = [
      `${input.programTitle} curriculum design standards`,
      `${targetLearner.industrySector || 'professional'} ${framing.typeLabel} programme requirements`,
      `${framing.typeLabel} programme learning outcomes`,
      `qualification standards ${input.creditSystem || 'UK Credits'}`,
      ...jobRolesInfo.slice(0, 3).map((r: any) => `${r.title} competency framework`),
    ];

    const kbContexts = await retrieveKBContext(kbQueries, {
      maxResults: 12,
      minSimilarity: 0.6,
      domains: ['curriculum-design', 'accreditation', 'competency-framework', 'standards'],
      stage: 'step1',
      workflowId,
    });

    const kbContextSection = formatKBContextForPrompt(kbContexts);

    // Rejin's audit (17 October 2026): the prompt invited the model to say what accreditation
    // the programme carries and which industry partnerships it has, though neither was ever
    // supplied, and to describe the curriculum's structure before Steps 2-4 had built it.
    const systemPrompt = `You are an experienced curriculum designer drafting the foundation of ${framing.phrase} for the institution to review.

${programmeContextBlock(framing)}

WHAT YOU MAY RELY ON, IN THIS ORDER:
1. What the institution and the subject-matter expert (SME) supplied below. It is authoritative.
2. The knowledge-base passages, each labelled [SOURCE n]. They are authoritative within their own scope.
3. Your own reasoning, only as a proposal, and never for facts about this institution, the programme's recognition, labour-market figures or regulation.
When something is not known, leave it out or write "[To be set by the institution]". Do not invent it.

REQUIREMENTS:
1. UK English spelling (e.g., "organisation", "programme", "behaviour").
2. Aims are strategic, achievable at this programme's type and level, and follow from the purpose the SME stated.
3. Write factually, not as marketing: no superlatives, and no claims about the programme's distinctiveness or market position, which nothing below supports.
4. Do not mention accreditation, recognition, approval, endorsement, awarding or professional bodies, institutional or industry partnerships, placements or guaranteed outcomes. None have been supplied.
5. Career pathways are proposals built from the target job roles. Do not state salaries, demand, employment rates or progression timescales as facts.`;

    const userPrompt = `Draft the programme foundation for ${framing.phrase}: ${input.programTitle}.

${kbContextSection}

=== PROGRAMME SPECIFICATION (supplied by the institution and SME) ===

PROGRAMME TITLE: ${input.programTitle}

CREDIT FRAMEWORK:
- System: ${input.creditSystem || 'UK Credits'}
- Total Programme Hours: ${creditCalc.totalHours} hours
- Contact Hours: ${creditCalc.contactHours} hours (${creditCalc.contactPercent}%)
- Independent Study Hours: ${creditCalc.independentHours} hours

PROGRAMME DESCRIPTION (SME Input):
${input.programDescription || 'Not provided'}

TARGET LEARNER PROFILE:
${targetLearnerInfo}

PROGRAMME PURPOSE (SME Input):
${input.programPurpose || 'Not provided'}

TARGET JOB ROLES AND WORKPLACE TASKS (SME Input):
${jobRolesDetail || 'Not specified'}

=== WHAT TO WRITE ===

1. **EXECUTIVE SUMMARY** (400-700 words)
   A provisional summary for the institution's review. The competency framework, outcomes and
   modules are written in later steps and do not exist yet, so describe intent, not structure:

   a) THE PROGRAMME AND ITS LEARNERS
      - What the programme is and who it is for, from the description and learner profile above.

   b) INTENDED LEARNING AREAS
      - The knowledge and skills the purpose and the target job roles call for.
      - Do not describe modules, their number or their sequence.

   c) CAREER RELEVANCE
      - The job roles the SME named, and the work in them the programme prepares learners for.

2. **PROGRAMME AIMS** (3-5 strategic intentions)
   High-level aims that:
   - State what the programme seeks to achieve overall
   - Follow from the programme purpose supplied above
   - Fit the programme's type and level descriptor
   - Connect to the target job roles
   - Follow the pattern: "To [enable/develop/prepare] [learners] to [achievement] in [context]"

3. **ENTRY REQUIREMENTS** (a proposal for the institution to approve, not institutional policy)

   a) PRIOR LEARNING: the kind of prior qualification and subject knowledge the programme assumes.
   b) PROFESSIONAL EXPERIENCE: the kind of experience that would help, if any.
   c) OTHER: technical skills or software the programme assumes.

   Admission thresholds are the institution's to set, not yours. For minimum grades or
   classifications, minimum years of experience, English-language scores, recognition of prior
   learning (RPL/APEL), credit transfer limits, age requirements and any other university or
   regulatory policy, write "[To be set by the institution]" instead of a value.

4. **CAREER PATHWAYS** (4-6 proposals)
   Built from the target job roles and industry sector:
   - Roles the target job roles lead to directly
   - Roles they may lead to with further experience (no timescales)
   - Related sectors where the skills transfer
   - Professional qualifications a graduate might go on to pursue, without claiming any exemption or recognition

=== OUTPUT FORMAT ===

Return ONLY valid JSON:
{
  "executiveSummary": "Full 400-700 word provisional summary...",
  "programAims": [
    "To develop learners' capability to...",
    "To enable learners to...",
    "To prepare learners for professional practice in..."
  ],
  "entryRequirements": "Structured entry requirements text covering all three parts...",
  "careerPathways": [
    "Pathway 1: [Role] progressing to [Senior Role]",
    "Pathway 2: ...",
    "..."
  ]
}

IMPORTANT:
- Where a knowledge-base passage informs a statement, rely on it; where none does, keep the statement general
- Make everything specific to ${input.programTitle}, not generic
- Match the type, level and descriptor above in language and expectations
- All spelling must be UK English`;

    try {
      const response = await openaiService.generateContent(userPrompt, systemPrompt, {
        maxTokens: 128000, // MAXIMUM
        timeout: 1200000, // 20 minutes
        responseFormat: 'json_object',
      });

      return this.parseJSON(response, 'step1');
    } catch (error) {
      loggingService.error('Error generating Step 1 content', { error });
      // Rethrow rather than returning an empty result. The caller writes what
      // it gets straight onto the workflow, so an empty structure here silently
      // replaced the author's approved content and still reported success — a
      // failed Step 3 regeneration wiped six programme learning outcomes and
      // left a completed progress bar over an empty coverage report. Failing
      // loudly leaves the existing content alone and records the error.
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  // ==========================================================================
  // STEP 2: COMPETENCY & KNOWLEDGE FRAMEWORK (KSC)
  // Knowledge, Skills, Competencies
  // ==========================================================================

  /**
   * Process Step 2: Generate KSC framework
   */
  async processStep2(
    workflowId: string,
    input: {
      benchmarkPrograms?: Array<{
        programName: string;
        institution: string;
        url?: string;
      }>;
      industryFrameworks?: string[];
      institutionalFrameworks?: string[];
    }
  ): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow) {
      throw new Error('Workflow not found');
    }

    if (!workflow.step1) {
      throw new Error('Step 1 must be completed first');
    }

    loggingService.info('Processing Step 2: Competency Framework (KSC)', { workflowId });

    // Generate KSC items using AI
    const kscContent = await this.generateStep2Content(workflow.step1, input, workflowId);

    // Store step data - use competencyItems for new format, but also store as attitudeItems for backward compatibility
    workflow.step2 = {
      benchmarkPrograms: input.benchmarkPrograms || [],
      industryFrameworks: input.industryFrameworks,
      institutionalFrameworks: input.institutionalFrameworks,
      knowledgeItems: kscContent.knowledgeItems || [],
      skillItems: kscContent.skillItems || [],
      competencyItems: kscContent.competencyItems || [],
      // Legacy compatibility
      attitudeItems: kscContent.competencyItems || [],
      benchmarkingReport: kscContent.benchmarkingReport,
      // Areas of the job roles the model found no supplied evidence for (Rejin, 17 Oct 2026:
      // "what happens if the evidence supports only 8 items?" The answer is now: it says so).
      evidenceGaps: kscContent.evidenceGaps || [],
      totalItems:
        (kscContent.knowledgeItems?.length || 0) +
        (kscContent.skillItems?.length || 0) +
        (kscContent.competencyItems?.length || 0),
      essentialCount: [
        ...(kscContent.knowledgeItems || []),
        ...(kscContent.skillItems || []),
        ...(kscContent.competencyItems || []),
      ].filter((item: any) => item.importance === 'essential').length,
      validatedAt: new Date(),
    };

    // Update progress
    const step2Progress = workflow.stepProgress.find((p) => p.step === 2);
    if (step2Progress) {
      step2Progress.status = 'completed';
      step2Progress.startedAt = step2Progress.startedAt || new Date();
      step2Progress.completedAt = new Date();
    }

    reachStep(workflow, 2);

    await workflow.save();

    loggingService.info('Step 2 processed', {
      workflowId,
      totalItems: workflow.step2.totalItems,
      essentialCount: workflow.step2.essentialCount,
    });

    // The evidence behind each statement (services/competencyEvidence). If the search fails the
    // statements stay "not checked", which the screen and the export report; the step stands.
    try {
      await checkCompetencyEvidence(workflowId, { dryRun: false });
      return (await CurriculumWorkflow.findById(workflowId)) || workflow;
    } catch (error) {
      loggingService.warn('Step 2 evidence check failed; statements stay unchecked', {
        workflowId,
        error: error instanceof Error ? error.message : String(error),
      });
      return workflow;
    }
  }

  private async generateStep2Content(step1: any, input: any, workflowId?: string): Promise<any> {
    // Only the names of benchmark programmes reach the model: their curricula are never
    // fetched. The prompt used to call them "programs to analyse" and ask for findings about
    // them (Rejin's audit, 17 October 2026); it now says what they are.
    const benchmarkList =
      input.benchmarkPrograms && input.benchmarkPrograms.length > 0
        ? input.benchmarkPrograms
            .map((b: any) => {
              const parts = [b.programName];
              if (b.institution) parts.push(`(${b.institution})`);
              return `- ${parts.join(' ')}`;
            })
            .join('\n')
        : '- None named';

    const frameworksList =
      input.industryFrameworks && input.industryFrameworks.length > 0
        ? input.industryFrameworks.join(', ')
        : 'None named';

    const framing = programmeFraming(step1);
    const tasks = jobTaskIndex(step1.jobRoles);
    const ceiling = competencyCeiling(step1.creditFramework?.totalHours);

    // Extract target learner info
    const targetLearner = step1.targetLearner || {};
    const industrySector =
      typeof targetLearner === 'string'
        ? 'general industry'
        : targetLearner.industrySector || 'general industry';
    const experienceLevel =
      typeof targetLearner === 'string'
        ? 'professional'
        : targetLearner.experienceLevel || 'professional';

    // === RETRIEVE KNOWLEDGE BASE CONTEXT ===
    const kbQueries = [
      `${step1.programTitle} competency framework`,
      `${industrySector} professional competencies skills knowledge`,
      ...(input.industryFrameworks?.length ? [`${frameworksList} competency standards`] : []),
      `${framing.typeLabel} learning outcomes competencies`,
      ...(step1.jobRoles || [])
        .slice(0, 3)
        .map((r: any) => `${typeof r === 'string' ? r : r.title} job competencies skills`),
    ];

    const kbContexts = await retrieveKBContext(kbQueries, {
      maxResults: 15,
      minSimilarity: 0.55,
      domains: ['competency-framework', 'standards', 'accreditations', 'curriculum-design'],
      stage: 'step2',
      workflowId,
    });

    const kbContextSection = formatKBContextForPrompt(kbContexts);
    // The passages in the order the prompt labels them [SOURCE 1]..[SOURCE n].
    const passageSources = kbContexts.slice(0, 10).map((c) => c.source);
    // The job roles' matched national occupations and their tasks (occupationStore).
    const occupationSection = workflowId ? await occupationPromptBlock(workflowId) : '';
    // What the programme's textbooks teach (knowledge/). Rejin's design, section 7: a skill is
    // textbook theory plus a professional standard plus a workplace task, not the model's idea.
    const library = await bodyOfKnowledgeBlockFor(workflowId, {
      importance: ['core', 'supporting'],
      limit: 160,
      definition: 90,
      heading: 'BODY OF KNOWLEDGE (what the programme textbooks teach)',
      readable: true,
    });
    const librarySection = library.concepts
      ? `${library.block}
Ground the KNOWLEDGE items in the body of knowledge above and name the textbook each draws on in its description, as the short reference in square brackets from the "Taught in" line (e.g. "[Ault et al., Principles of Data Science, ch. 1]"); never write concept codes. Build each SKILL by joining a concept from it with a task of the matched occupations, so the skill has both an academic basis and occupational relevance.
`
      : '';

    const systemPrompt = `You are a competency framework specialist. You build a programme's knowledge, skills and behaviours from the evidence you are given: knowledge-base passages, national occupational standards matched to the job roles, and what the subject-matter expert (SME) supplied. You do not attribute anything to a professional body, standard or framework unless a supplied passage comes from it.

YOUR TASK: Build a Knowledge, Skills and Competencies (KSC) framework that:
1. Rests on the supplied evidence, and says so where it does not
2. Maps to the SME's job tasks, by their ids
3. Supports measurable learning outcomes
4. Fits the programme type and level descriptor given below

DEFINITIONS (in a knowledge-skills-behaviours model, "C" is the behaviours):
- KNOWLEDGE (K): what learners need to UNDERSTAND
  * Concepts, principles, theories, frameworks
  * Example: "Principles of [a concept central to this programme]"

- SKILLS (S): what learners need to be able to DO
  * Applied abilities and technical proficiencies
  * Example: "Analyse [data or situations this programme deals with] to [purpose]"

- COMPETENCIES (C): professional BEHAVIOURS, how learners need to act
  * Professional conduct, ethics, interpersonal qualities
  * Example: "Demonstrate integrity when [a situation the job roles face]"

Use UK English spelling throughout (e.g., "analyse", "behaviour", "organisation").`;

    const userPrompt = `Build the competency framework (KSC) for ${framing.phrase}.

${programmeContextBlock(framing)}

${kbContextSection}${occupationSection}${librarySection}

=== PROGRAMME CONTEXT ===

PROGRAMME TITLE: ${step1.programTitle}
INDUSTRY SECTOR: ${industrySector}
TARGET AUDIENCE: ${experienceLevel} level learners
TOTAL HOURS: ${step1.creditFramework?.totalHours || 'not recorded'}

PROGRAMME PURPOSE:
${step1.programPurpose || 'Not provided'}

BENCHMARK PROGRAMMES NAMED BY THE SME (names only: their curricula, outcomes and modules were not supplied, so you cannot analyse them and must not report findings about them):
${benchmarkList}

PROFESSIONAL FRAMEWORKS NAMED BY THE SME (attribute an item to one only where a [SOURCE n] passage above comes from it):
${frameworksList}

${
  input.institutionalFrameworks && input.institutionalFrameworks.length > 0
    ? `INSTITUTIONAL FRAMEWORKS:\n${input.institutionalFrameworks.join('\n')}`
    : ''
}

TARGET JOB ROLES AND THEIR TASKS (supplied by the SME; link to tasks by id):
${jobTaskPromptLines(step1.jobRoles, tasks)}

=== WHAT TO GENERATE ===

Generate AT MOST ${ceiling} KSC items. This is a ceiling for a programme of this size, not a quota.
Return fewer when the evidence supports fewer. There are no fixed proportions of knowledge, skills
and behaviours: the balance follows from the job roles and the evidence. Do not add items to fill
space. Where a job role or task has no supporting passage or occupational task, say so in
"evidenceGaps" rather than inventing coverage.

KNOWLEDGE ITEMS (K): what learners must UNDERSTAND, such as:
- Theoretical foundations and conceptual frameworks
- Principles and standards of the field
- Regulatory and compliance requirements, only where a [SOURCE n] passage states them. No jurisdiction has been recorded for this programme, so do not name laws, regulations or regulators from your own knowledge.

SKILL ITEMS (S): what learners must be able to DO, such as:
- Practical application of knowledge
- Analysis, problem-solving and decision-making
- Communication
- Tools and technologies, only where a [SOURCE n] passage, an occupational task or the SME names them

COMPETENCY ITEMS (C): professional BEHAVIOURS, such as:
- Professional ethics and integrity
- Collaboration and influence
- Adaptability and continuous learning

FOR EACH ITEM INCLUDE:
1. **id**: K1, K2... S1, S2... C1, C2...
2. **type**: "knowledge" | "skill" | "competency"
3. **statement**: clear and concise (max 50 words)
   - Knowledge: "Understanding of...", "Principles of..."
   - Skills: "Ability to...", "Apply...", "Analyse...", "Evaluate..."
   - Competencies: "Demonstrate...", "Exhibit..."
4. **description**: supporting explanation (30-60 words)
5. **importance**:
   - "essential" if it maps directly to one of the SME's job tasks or an occupational task, or a [SOURCE n] passage treats it as core to practice
   - "desirable" if it enhances but is not critical to performance in the roles
6. **evidence**: what the item rests on, exactly one of:
   - "SOURCE n": the label of the passage above it rests on (only a number that appears above)
   - "OCCUPATION": the occupational standards' tasks above
   - "SME": the SME's job tasks or purpose
   - "GENERAL": your own knowledge, with no supplied source. Say so rather than attribute it.
7. **linkedJobTaskIds**: ids of the SME's tasks this item supports, e.g. ["JT1", "JT4"]; only ids listed above

=== OUTPUT FORMAT ===

Return ONLY valid JSON:
{
  "knowledgeItems": [
    {
      "id": "K1",
      "type": "knowledge",
      "statement": "...",
      "description": "...",
      "importance": "essential",
      "evidence": "SOURCE 2",
      "linkedJobTaskIds": ["JT1"]
    }
  ],
  "skillItems": [
    { "id": "S1", "type": "skill", "statement": "...", "description": "...", "importance": "essential", "evidence": "OCCUPATION", "linkedJobTaskIds": ["JT2", "JT3"] }
  ],
  "competencyItems": [
    { "id": "C1", "type": "competency", "statement": "...", "description": "...", "importance": "essential", "evidence": "SME", "linkedJobTaskIds": ["JT1"] }
  ],
  "evidenceGaps": [
    "Area of the job roles for which no passage or occupational task gave evidence"
  ],
  "benchmarkingReport": {
    "keyFindings": [
      "Findings about how the items cover the job tasks and the supplied evidence (not about the benchmark programmes, which you have not seen)"
    ],
    "coverageAnalysis": "How the items cover the SME's job tasks and the level descriptor, and where the evidence was thin."
  }
}

IMPORTANT:
- Make each item specific to ${step1.programTitle}, not generic
- All items must be assessable and measurable
- Link items only to task ids listed above`;

    try {
      const response = await openaiService.generateContent(userPrompt, systemPrompt, {
        maxTokens: 128000, // MAXIMUM
        timeout: 1200000, // 20 minutes
        responseFormat: 'json_object',
      });

      // Each item's evidence and task links checked against what was supplied; the
      // distribution counted rather than reported (services/competencyFramework).
      const parsed = tidyStep2Output(this.parseJSON(response, 'step2'), {
        passageSources,
        tasks,
        benchmarkPrograms: input.benchmarkPrograms,
      });

      // Ensure backward compatibility by also setting attitudeItems
      if (parsed.competencyItems && !parsed.attitudeItems) {
        parsed.attitudeItems = parsed.competencyItems;
      }

      return parsed;
    } catch (error) {
      loggingService.error('Error generating Step 2 content', { error });
      // Rethrow rather than returning an empty result. The caller writes what
      // it gets straight onto the workflow, so an empty structure here silently
      // replaced the author's approved content and still reported success — a
      // failed Step 3 regeneration wiped six programme learning outcomes and
      // left a completed progress bar over an empty coverage report. Failing
      // loudly leaves the existing content alone and records the error.
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  // ==========================================================================
  // STEP 3: PROGRAM LEARNING OUTCOMES (PLOs)
  // ==========================================================================

  /**
   * Process Step 3: Generate PLOs
   * Per workflow v2.2: Transform competency framework into 4-8 precise,
   * measurable PLOs using Bloom's taxonomy
   */
  async processStep3(
    workflowId: string,
    input: {
      // 4 Required Decisions
      bloomLevels: BloomLevel[];
      priorityCompetencies?: string[];
      outcomeEmphasis: 'technical' | 'professional' | 'strategic' | 'mixed';
      targetCount: number;
      // Optional Advanced Controls
      contextConstraints?: string;
      preferredVerbs?: string[];
      avoidVerbs?: string[];
      stakeholderPriorities?: string;
      exclusions?: string[];
    }
  ): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow) {
      throw new Error('Workflow not found');
    }

    if (!workflow.step1 || !workflow.step2) {
      throw new Error('Steps 1 and 2 must be completed first');
    }

    loggingService.info('Processing Step 3: Program Learning Outcomes', { workflowId });

    // Generate PLOs using AI
    const ploContent = await this.generateStep3Content(
      workflow.step1,
      workflow.step2,
      input,
      workflowId
    );

    // Never trade approved outcomes for nothing. Even with the generator now
    // throwing on failure, a response that parses to an empty list would still
    // overwrite the author's work and mark the step complete, leaving a
    // "0 PLOs / 0% coverage" report where six outcomes used to be.
    if (!(ploContent.outcomes || []).length) {
      const existing = (workflow.step3 as any)?.outcomes?.length || 0;
      throw new Error(
        existing > 0
          ? `Generation returned no outcomes, so the ${existing} existing outcome(s) have been kept. Try again.`
          : 'Generation returned no outcomes. Try again.'
      );
    }

    // Links kept only where they point at aims, competencies and tasks that exist; the Bloom
    // level folded onto the spelling the app keys on ("analyse" -> "analyze"); and every
    // coverage figure counted here rather than taken from the model (services/outcomeCoverage).
    const kscIds = new Set(
      [
        ...((workflow.step2 as any).knowledgeItems || []),
        ...((workflow.step2 as any).skillItems || []),
        ...((workflow.step2 as any).competencyItems || (workflow.step2 as any).attitudeItems || []),
      ].map((i: any) => String(i.id))
    );
    const outcomes = (ploContent.outcomes || []).map((plo: any) =>
      tidyOutcome(plo, {
        kscIds,
        aims: aimIndex((workflow.step1 as any).programAims),
        tasks: jobTaskIndex((workflow.step1 as any).jobRoles),
      })
    );
    const coverageReport = step3CoverageReport(
      outcomes,
      workflow.step2,
      workflow.step1,
      ploContent.deferredToModules
    );
    const bloomDistribution = coverageReport.bloomDistribution;

    // Store step data
    workflow.step3 = {
      // Input selections
      bloomLevels: input.bloomLevels,
      priorityCompetencies: input.priorityCompetencies || [],
      outcomeEmphasis: input.outcomeEmphasis,
      targetCount: input.targetCount,
      // Optional controls
      contextConstraints: input.contextConstraints,
      preferredVerbs: input.preferredVerbs,
      avoidVerbs: input.avoidVerbs,
      stakeholderPriorities: input.stakeholderPriorities,
      exclusions: input.exclusions,
      // Generated content
      outcomes,
      coverageReport,
      bloomDistribution,
      conflicts: Array.isArray(ploContent.conflicts) ? ploContent.conflicts.filter(Boolean) : [],
      countConcern: typeof ploContent.countConcern === 'string' ? ploContent.countConcern : '',
      // Legacy compatibility
      configuration: {
        targetCount: input.targetCount,
        priorityCompetencies: input.priorityCompetencies || [],
        outcomeEmphasis: input.outcomeEmphasis,
        preferredVerbs: input.preferredVerbs,
        avoidVerbs: input.avoidVerbs,
      },
      validatedAt: new Date(),
    };

    // Update progress
    const step3Progress = workflow.stepProgress.find((p) => p.step === 3);
    if (step3Progress) {
      step3Progress.status = 'completed';
      step3Progress.startedAt = step3Progress.startedAt || new Date();
      step3Progress.completedAt = new Date();
    }

    reachStep(workflow, 3);

    await workflow.save();

    loggingService.info('Step 3 processed', {
      workflowId,
      ploCount: workflow.step3.outcomes.length,
    });

    return workflow;
  }

  private async generateStep3Content(
    step1: any,
    step2: any,
    input: any,
    workflowId?: string
  ): Promise<any> {
    // Get competency items (handle both new competencyItems and legacy attitudeItems)
    const competencyItems = step2.competencyItems || step2.attitudeItems || [];
    const knowledgeItems = step2.knowledgeItems || [];
    const skillItems = step2.skillItems || [];

    // Build Essential competencies list
    const essentialItems = [
      ...knowledgeItems
        .filter((k: any) => k.importance === 'essential')
        .map((k: any) => `${k.id}: ${k.statement}`),
      ...skillItems
        .filter((s: any) => s.importance === 'essential')
        .map((s: any) => `${s.id}: ${s.statement}`),
      ...competencyItems
        .filter((c: any) => c.importance === 'essential')
        .map((c: any) => `${c.id}: ${c.statement}`),
    ];

    const allCompetencies = [
      ...knowledgeItems.map((k: any) => `${k.id} (Knowledge): ${k.statement}`),
      ...skillItems.map((s: any) => `${s.id} (Skill): ${s.statement}`),
      ...competencyItems.map((c: any) => `${c.id} (Competency): ${c.statement}`),
    ].join('\n');

    const framing = programmeFraming(step1);
    const aims = aimIndex(step1.programAims);
    const tasks = jobTaskIndex(step1.jobRoles);

    // === RETRIEVE KNOWLEDGE BASE CONTEXT ===
    const kbQueries = [
      `${step1.programTitle} learning outcomes PLO`,
      `${framing.typeLabel} programme outcomes Bloom taxonomy`,
      `${step1.targetLearner?.industrySector || 'professional'} competency-based outcomes`,
      `measurable programme learning outcomes ${framing.typeLabel}`,
      `learning outcome standards and level descriptors`,
    ];

    const kbContexts = await retrieveKBContext(kbQueries, {
      maxResults: 12,
      minSimilarity: 0.55,
      domains: ['curriculum-design', 'standards', 'accreditations'],
      stage: 'step3',
      workflowId,
    });

    const kbContextSection = formatKBContextForPrompt(kbContexts);

    // Emphasis descriptions
    const emphasisDescriptions: Record<string, string> = {
      technical:
        'Focus on technical skills, practical procedures, and applied knowledge. Outcomes should emphasise hands-on abilities and technical proficiency.',
      professional:
        'Focus on professional behaviours, interpersonal skills, and workplace conduct. Outcomes should emphasise soft skills and professional dispositions.',
      strategic:
        'Focus on systems thinking, leadership, and strategic decision-making. Outcomes should emphasise higher-order thinking and organisational impact.',
      mixed:
        'Balanced combination of technical, professional, and strategic outcomes. Ensure representation across all three domains.',
    };

    // Rejin's audit (17 October 2026): a universal "at least one Remember/Understand/Apply
    // outcome, no level over 50%" rule made a master's programme carry a lower-order exit
    // outcome. Programme outcomes are exit capabilities, so the expected profile follows the
    // level; foundations belong to modules and lessons.
    const bloomProfile =
      framing.level && framing.level >= 6
        ? `At this level (EQF ${framing.level}) programme outcomes are exit capabilities and will usually sit at Analyse, Evaluate and Create. A lower-order outcome is not required; foundational knowledge is taught and assessed in modules.`
        : 'At this level a mix is expected: some outcomes may sit at Understand or Apply where the job roles need sound application, and others at Analyse or above where they need judgement.';

    // Rejin's audit (17 October 2026): the aims never reached this step, the outcomes only had
    // to cover 70% of the essential competencies, coverage and validity were the model's own
    // report, every example was about HR, and the programme was called an "accredited
    // vocational education program". Outcomes now carry aim, competency and task ids that code
    // checks (services/outcomeCoverage), and the model reports nothing about its own validity.
    const systemPrompt = `You are a senior learning design specialist writing programme learning outcomes (PLOs): what a learner will be able to do on completing the whole programme.

YOUR TASK: Write precise, measurable PLOs that:
1. Follow the structure: [verb] + [what the learner does] + [the context in which they do it]
2. Aim for 25 words each, and never exceed 30
3. Use the Bloom's levels the SME selected, in a profile suited to the programme's level
4. Each serve at least one programme aim and carry the competencies from Step 2 by id
5. Connect to the SME's job tasks by id
6. Are broad enough to govern a whole programme: module outcomes, written later, will be narrower

These outcomes are the outcome side of constructive alignment. Teaching and assessment are designed in later steps, so do not design them here; say only what kind of evidence would show the outcome has been achieved.

BLOOM'S LEVELS (cognitive domain):
REMEMBER: define, identify, list, recall, recognise, state
UNDERSTAND: describe, explain, interpret, summarise, classify, compare
APPLY: apply, demonstrate, execute, implement, solve, use, calculate
ANALYSE: analyse, differentiate, examine, investigate, distinguish
EVALUATE: evaluate, critique, assess, justify, recommend, appraise
CREATE: create, design, develop, formulate, construct, propose, synthesise

PROFILE FOR THIS PROGRAMME: ${bloomProfile}

BEHAVIOURS: Bloom's taxonomy describes thinking, not conduct. An outcome built on a professional behaviour (a C item) may use a practice verb such as demonstrate, exercise, uphold, collaborate, communicate or lead; give it the outcomeDomain "professional behaviour" and the Bloom level that best describes the judgement involved.

RULES:
- Outcomes must be distinct, not rephrasings of one another
- Outcomes must be measurable
- Do not report whether your outcomes meet these rules: they are checked in code after you answer

Use UK English spelling in the statements. The bloomLevel field is a code: use exactly remember, understand, apply, analyze, evaluate or create.`;

    const userPrompt = `Write exactly ${input.targetCount} Programme Learning Outcomes (PLOs) for ${framing.phrase}.

${programmeContextBlock(framing)}

${kbContextSection}

=== PROGRAMME CONTEXT ===

PROGRAMME TITLE: ${step1.programTitle}
INDUSTRY SECTOR: ${step1.targetLearner?.industrySector || 'general'}

PROGRAMME PURPOSE (SME Input):
${step1.programPurpose || 'Not provided'}

PROGRAMME AIMS (from Step 1; every aim must be served by at least one PLO):
${aims.length ? aims.map((a) => `${a.id}: ${a.text}`).join('\n') : '- No aims recorded'}

=== PLO CONFIGURATION (SME SELECTIONS) ===

OUTCOME EMPHASIS: ${input.outcomeEmphasis}
${emphasisDescriptions[input.outcomeEmphasis] || ''}

BLOOM'S TAXONOMY LEVELS TO USE: ${input.bloomLevels.join(', ')}
${input.preferredVerbs?.length ? `\nPREFERRED VERBS: ${input.preferredVerbs.join(', ')}` : ''}
${input.avoidVerbs?.length ? `\nVERBS TO AVOID: ${input.avoidVerbs.join(', ')}` : ''}
${input.contextConstraints ? `\nCONTEXT CONSTRAINTS: ${input.contextConstraints}` : ''}
${input.stakeholderPriorities ? `\nSTAKEHOLDER PRIORITIES: ${input.stakeholderPriorities}` : ''}
${input.exclusions?.length ? `\nEXCLUSIONS (do not include): ${input.exclusions.join(', ')}` : ''}

If two of these settings conflict with each other, with an essential competency or with the level descriptor (for example an exclusion that removes an essential competency, or a verb both preferred and avoided), do not resolve it silently: follow the SME's setting and record the conflict in "conflicts".

=== COMPETENCY FRAMEWORK FROM STEP 2 ===

ALL COMPETENCIES (KSC):
${allCompetencies}

ESSENTIAL COMPETENCIES (${essentialItems.length} items). Every one must either be carried by at least one PLO (in linkedKSCs), or be listed in "deferredToModules" with a reason, because programme outcomes are broad and some essential items are better taught and assessed at module level:
${essentialItems.join('\n')}

=== JOB TASKS (supplied by the SME at programme setup; link by id) ===

${tasks.length ? tasks.map((t) => `${t.id} (${t.role}): ${t.task}`).join('\n') : '- No job tasks supplied'}

=== FOR EACH PLO ===

1. statement: [verb] + [what the learner does] + [context], aiming for 25 words
2. bloomLevel and verb
3. aimIds: the programme aims it serves, e.g. ["A1"]
4. linkedKSCs: the Step 2 ids it carries, e.g. ["K1", "S2", "C1"]
5. jobTaskIds: the SME's tasks it prepares for, e.g. ["JT2"]
6. outcomeDomain: "cognitive" | "practical" | "interpersonal" | "professional behaviour" | "research"
7. evidenceRequired: the kind of evidence that would show it has been achieved (for example "a written analysis of a real or realistic case", "an observed performance", "a produced artefact"), not an assessment design
8. examSuitable: false if a timed written examination alone could not validly evidence it

If ${input.targetCount} outcomes cannot carry the essential competencies without packing several unrelated capabilities into single outcomes, still write ${input.targetCount}, keep each one coherent, defer the rest to modules, and explain in "countConcern".

=== OUTPUT FORMAT ===

Return ONLY valid JSON:
{
  "outcomes": [
    {
      "id": "PLO1",
      "code": "PLO1",
      "outcomeNumber": 1,
      "statement": "...",
      "bloomLevel": "analyze",
      "verb": "Analyse",
      "aimIds": ["A1"],
      "linkedKSCs": ["K1", "S2"],
      "jobTaskIds": ["JT1"],
      "outcomeDomain": "cognitive",
      "evidenceRequired": "...",
      "examSuitable": true
    }
  ],
  "deferredToModules": [
    { "id": "K7", "reason": "Foundational knowledge taught and assessed within modules" }
  ],
  "conflicts": ["..."],
  "countConcern": ""
}

IMPORTANT:
- Rely on the knowledge-base passages where they bear on an outcome
- Make outcomes specific to ${step1.programTitle}
- Pitch them to the level descriptor above`;

    try {
      const response = await openaiService.generateContent(userPrompt, systemPrompt, {
        maxTokens: 128000, // MAXIMUM
        timeout: 1200000, // 20 minutes
        responseFormat: 'json_object',
      });

      return this.parseJSON(response, 'step3');
    } catch (error) {
      loggingService.error('Error generating Step 3 content', { error });
      // Rethrow rather than returning an empty result. The caller writes what
      // it gets straight onto the workflow, so an empty structure here silently
      // replaced the author's approved content and still reported success — a
      // failed Step 3 regeneration wiped six programme learning outcomes and
      // left a completed progress bar over an empty coverage report. Failing
      // loudly leaves the existing content alone and records the error.
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  // ==========================================================================
  // STEP 4: COURSE FRAMEWORK & MLOs
  // Per workflow v2.2: Organize program into 6-8 modules with precise hours
  // allocation and Module Learning Outcomes
  // ==========================================================================

  /**
   * Propose the module list for a programme with no uploaded structure.
   *
   * Names and credits only — no outcomes, topics or activities. That keeps the
   * response small enough to come back whole for thirty-plus modules, and the
   * detail is then written batch by batch. Hours are computed here from the
   * programme's own credit framework rather than asked for, so they add up.
   */
  private async generateStep4Outline(
    workflow: ICurriculumWorkflow,
    moduleTarget: number
  ): Promise<any[]> {
    const step1: any = workflow.step1;
    const framework = step1?.creditFramework || {};
    const totalHours = framework.totalHours || 120;
    const programmeCredits = framework.credits || 0;
    const contactPercent = framework.contactHoursPercent ?? 30;
    const creditPerModule = programmeCredits
      ? Math.round((programmeCredits / moduleTarget) * 10) / 10
      : null;

    const plosText = ((workflow.step3 as any)?.outcomes || [])
      .map((o: any) => `${o.code || o.id}: ${o.statement} [${o.bloomLevel}]`)
      .join('\n');
    // The job roles' matched national occupations and their tasks (occupationStore).
    const occupationSection = await occupationPromptBlock(String(workflow._id));
    const framing = programmeFraming(step1);
    const countBasis = moduleCountFor(step1, (workflow.step4 as any)?.requestedModuleCount).basis;
    const aims = aimIndex(step1?.programAims);
    const step2: any = workflow.step2 || {};
    const essentialText = [
      ...(step2.knowledgeItems || []),
      ...(step2.skillItems || []),
      ...(step2.competencyItems || step2.attitudeItems || []),
    ]
      .filter((i: any) => i?.importance === 'essential')
      .map((i: any) => `${i.id}: ${i.statement}`)
      .join('\n');
    // The outline decides what the modules are, so it gets the same evidence the single-call
    // path always had (Rejin's audit, 17 October 2026: above eight modules, the architecture was
    // decided without the knowledge-base passages or the competencies).
    const kbContextSection = formatKBContextForPrompt(
      await retrieveKBContext(
        [
          `${step1?.programTitle} course structure modules`,
          `${step1?.programTitle} ${framing.typeLabel} curriculum module structure`,
          `${step1?.targetLearner?.industrySector || step1?.programTitle} programme modules`,
        ],
        {
          maxResults: 12,
          minSimilarity: 0.55,
          domains: ['curriculum-design', 'standards', 'typeOfOutputs'],
          stage: 'step4',
          workflowId: String(workflow._id),
        }
      )
    );
    // What the programme's textbooks teach (knowledge/): modules are drawn as clusters of it,
    // so each module boundary has an evidential reason (Rejin's design, section 9).
    const library = await bodyOfKnowledgeBlockFor(String(workflow._id), {
      importance: ['core', 'supporting', 'advanced'],
      limit: 240,
      // Names and codes only: definitions and sources go to the detail batches. With them the
      // prompt was large enough that GPT-5 at high effort spent its budget before answering.
      definition: 0,
      sources: 0,
      heading: 'BODY OF KNOWLEDGE THE MODULES MUST BE BUILT FROM',
    });

    const systemPrompt = `You are a senior curriculum architect outlining the module structure of ${framing.phrase}.

Return the module list only: titles, credits and sequence. Do not write learning outcomes, topics or activities; those are commissioned separately.

${programmeContextBlock(framing)}

PROGRAMME: ${step1?.programTitle}
${step1?.programDescription || ''}
${programmeCredits ? `Credits: ${programmeCredits}` : ''} | Total hours: ${totalHours}

PROGRAMME AIMS:
${aims.map((a) => `${a.id}: ${a.text}`).join('\n') || '- None recorded'}

PROGRAMME LEARNING OUTCOMES the modules must collectively deliver:
${plosText}

ESSENTIAL COMPETENCIES the modules must between them teach (Step 2):
${essentialText || '- None recorded'}

${smeConstraintLines(workflow.step3)}
${kbContextSection}${occupationSection}${library.block}
Draw module boundaries from coherent bodies of knowledge and practice in the competencies and outcomes, not from a generic template.${
      library.concepts
        ? ' Each module must be a coherent cluster of the concepts in the body of knowledge above, and the modules together must cover its core concepts that the outcomes need. Order modules so a concept is taught after its prerequisites.'
        : ''
    } ${progressionGuidance(framing.level)} Include a capstone, dissertation or project module only if the programme's type, level and purpose call for one; it is not required. Use UK English.`;

    const userPrompt = `Propose exactly ${moduleTarget} modules (${countBasis}).${programmeCredits ? ` Their credits must total ${programmeCredits}; a module's credits may differ from the others' where its weight does (for example a larger project module).` : ''}

Return JSON only:
{ "modules": [ { "code": "M01", "title": "…", "credits": ${creditPerModule ?? 6}, "group": "Year 1"${library.concepts ? ', "concepts": ["K-…"]' : ''} } ] }

- code: sequential, M01 upwards (a provisional code; the institution assigns formal codes)
- title: the module name, no numbering
- credits: this module's credits
- group: the stage or year it belongs to, for progression${
      library.concepts
        ? '\n- concepts: the codes of the body-of-knowledge concepts this module teaches (use only codes listed above)'
        : ''
    }
Return all ${moduleTarget} modules.`;

    // This call decides what the modules are, which everything after it inherits. It was 'low'
    // to save waiting; Rejin's audit asked why the most consequential decision got the least
    // reasoning, and it is one call per programme. GPT-5 counts its reasoning against the token
    // budget: at 16k, with a programme's body of knowledge in the prompt, it answered nothing
    // three times (MAIB trial, 20 Oct 2026). 32k, and a second attempt at medium effort.
    const ask = (reasoningEffort: 'high' | 'medium') =>
      openaiService.generateContent(userPrompt, systemPrompt, {
        maxTokens: 32000,
        timeout: 900000, // 15 minutes
        responseFormat: 'json_object',
        reasoningEffort,
        maxRetries: 2,
      });
    let response: string;
    try {
      response = await ask('high');
    } catch (error) {
      loggingService.warn('Step 4 outline: no answer at high effort; asking again at medium', {
        workflowId: String(workflow._id),
        error: error instanceof Error ? error.message : String(error),
      });
      response = await ask('medium');
    }
    const parsed = this.parseJSON(response, 'step4-outline');
    const proposed: any[] = Array.isArray(parsed?.modules) ? parsed.modules : [];

    return proposed.map((m: any, index: number) => {
      const credits = Number(m.credits) || creditPerModule || null;
      // Derive hours from the programme's own rate so the modules reconcile with
      // Step 1 instead of relying on the model's arithmetic.
      const moduleTotal =
        credits && programmeCredits
          ? Math.round(credits * (totalHours / programmeCredits))
          : Math.round(totalHours / moduleTarget);
      const moduleContact = Math.round(moduleTotal * (contactPercent / 100));
      return {
        sequenceOrder: index + 1,
        code: String(m.code || `M${String(index + 1).padStart(2, '0')}`).trim(),
        title: String(m.title || '').trim() || `Module ${index + 1}`,
        credits,
        contactHours: moduleContact,
        independentHours: moduleTotal - moduleContact,
        totalHours: moduleTotal,
        group: String(m.group || '').trim(),
        isElective: false,
        // Concept codes the module teaches; checked against the library before saving.
        knowledgeObjects: Array.isArray(m.concepts)
          ? m.concepts
              .map((c: any) => String(c).trim())
              .filter((c: string) => /^K-[A-Z]{3}-\d{4}$/.test(c))
          : [],
      };
    });
  }

  /**
   * Generate Step 4 for a module list the faculty has already agreed.
   *
   * The blueprint is authoritative: every module in it appears in the output,
   * with its title, credits and hours untouched. Only the teaching content —
   * description, topics, MLOs, activities — is generated.
   *
   * Modules are detailed in batches. A degree blueprint runs to thirty or more
   * modules, and asking for all of them in one response would exceed the output
   * limit and take long enough to look hung; batching also lets progress be
   * reported as it goes.
   */
  private async processStep4FromBlueprint(
    workflow: ICurriculumWorkflow,
    blueprint: any[],
    origin: StructureOrigin = 'uploaded'
  ): Promise<ICurriculumWorkflow> {
    const BATCH_SIZE = 6;
    const workflowId = String(workflow._id);
    const step1: any = workflow.step1;
    const step3: any = workflow.step3;

    loggingService.info('Step 4: generating against faculty blueprint', {
      workflowId,
      modules: blueprint.length,
      batches: Math.ceil(blueprint.length / BATCH_SIZE),
    });

    const plosText = (step3.outcomes || [])
      .map((o: any) => `${o.code || o.id}: ${o.statement} [${o.bloomLevel}]`)
      .join('\n');
    const competencyItems = (workflow.step2 as any)?.competencyItems?.length
      ? (workflow.step2 as any).competencyItems
      : (workflow.step2 as any)?.attitudeItems || [];
    const allKscItems: any[] = [
      ...((workflow.step2 as any)?.knowledgeItems || []),
      ...((workflow.step2 as any)?.skillItems || []),
      ...competencyItems,
    ];
    const kscText = allKscItems
      // Which items are essential, so the batch can see what must be taught (22 December 2026:
      // this path listed the items without the marker and never saw the SME's job tasks).
      .map(
        (i: any) => `${i.id}${i.importance === 'essential' ? ' [essential]' : ''}: ${i.statement}`
      )
      .join('\n');
    const jobTaskLines = jobTaskPromptLines(step1?.jobRoles, jobTaskIndex(step1?.jobRoles));
    // Where each module sits (early, middle, late). The level check uses it and the prompt never
    // stated it (services/step4Guidance).
    const positionOf = new Map<string, string>(
      withModuleLevels<any>(blueprint, step1).map((m: any) => [String(m.code), String(m.phase)])
    );
    const framing = programmeFraming(step1);
    const aims = aimIndex(step1?.programAims);
    // The job roles' matched national occupations and their tasks (occupationStore). Batches had
    // neither these nor any knowledge-base passages, though the single-call path had both.
    const occupationSection = await occupationPromptBlock(workflowId);

    const detailed: any[] = [];
    // For each module, the request and the builder of its batch, kept for the repair below.
    const repairers = new Map<
      string,
      {
        ask: (mods: any[], effort?: 'medium', note?: string) => Promise<Map<string, any>>;
        build: (module: any, content: any, sequenceOrder: number) => any;
        module: any;
      }
    >();

    for (let start = 0; start < blueprint.length; start += BATCH_SIZE) {
      const batch = blueprint.slice(start, start + BATCH_SIZE);
      const batchNumber = Math.floor(start / BATCH_SIZE) + 1;

      const kbContextSection = formatKBContextForPrompt(
        await retrieveKBContext(
          batch.map((m: any) => `${m.title} ${step1.programTitle} module content`),
          {
            maxResults: 10,
            minSimilarity: 0.55,
            domains: ['curriculum-design', 'standards', 'typeOfOutputs'],
            stage: 'step4',
            workflowId,
          }
        )
      );
      // The concepts the outline assigned to these modules, from the textbook library.
      const library = await moduleConceptsBlock(batch, workflowId);
      // What earlier batches already wrote, so this one neither repeats their topics nor leaves
      // gaps between them (Rejin's audit: batches could not see each other).
      const writtenSoFar = detailed.length
        ? detailed
            .map(
              (m: any) =>
                `${m.code} ${m.title} [outcome levels: ${(m.mlos || []).map((o: any) => o.bloomLevel).join(', ')}]: ${(m.topics || []).slice(0, 8).join('; ')}`
            )
            .join('\n')
        : '';

      const systemPrompt = `You are a senior curriculum architect writing module specifications for ${framing.phrase}.

${structureStatusLine(origin)} Your task is to write the teaching content for each module exactly as listed.

${programmeContextBlock(framing)}

PROGRAMME: ${step1.programTitle}
${step1.programDescription || ''}

PROGRAMME AIMS:
${aims.map((a) => `${a.id}: ${a.text}`).join('\n') || '- None recorded'}

PROGRAMME LEARNING OUTCOMES:
${plosText}

KNOWLEDGE, SKILLS AND COMPETENCIES available to link:
${kscText}
Across the programme, every item marked [essential] must be linked by at least one module outcome.

JOB TASKS the graduate must be able to do (supplied by the SME in Step 1). Between them, the modules' topics and outcomes must prepare the learner for every task:
${jobTaskLines}

${smeConstraintLines(step3)}
${kbContextSection}${occupationSection}${library.block}
${progressionGuidance(framing.level)} Pitch each module to where it sits in the programme.

${LEVEL_RULE}

OUTCOME COUNT, checked by code: ${OUTCOME_COUNT_RULE}

Use UK English in all prose. The bloomLevel field is a fixed key, not prose: use exactly remember | understand | apply | analyze | evaluate | create.`;

      const promptFor = (
        mods: any[],
        note = ''
      ) => `Write the specification for these ${mods.length} modules (batch ${batchNumber} of ${Math.ceil(blueprint.length / BATCH_SIZE)}):

${mods
  .map(
    (m: any) =>
      `${m.code} | ${m.title} | ${m.credits ?? '?'} credits | ${m.contactHours ?? '?'} contact h | ${m.independentHours ?? '?'} independent h | ${m.group}${m.isElective ? ' | ELECTIVE' : ''} | position: ${positionOf.get(String(m.code)) || 'middle'} | at least ${minOutcomesFor(m.totalHours ?? (m.contactHours || 0) + (m.independentHours || 0))} outcomes`
  )
  .join('\n')}
${outlineBlock(mods)}${note}${writtenSoFar ? `\nMODULES ALREADY SPECIFIED (do not repeat their topics; build on them where these modules come later):\n${writtenSoFar}\n` : ''}
For EACH module return:
- code: exactly as given above
- description: 2-3 sentences on the module's focus
- topics: as many as the module's content needs (usually 4-8), each named specifically enough that sources could be searched for it. Between them, the topics of the modules include every subject the programme description names, each placed in the module whose title it belongs under and named in the description's own words
- mlos: as many Module Learning Outcomes as the module's distinct assessable capabilities need (never fewer than the number given on its line above; usually 3-5, more for a larger module). ${TOPIC_RULE} Each outcome has:
    - id: "<code>-LO1", "<code>-LO2", …
    - statement: [verb] + [task] + [context], max 30 words, narrower than the PLOs it serves
    - bloomLevel: remember | understand | apply | analyze | evaluate | create
    - verb: the action verb used
    - linkedPLOs: array of PLO codes this supports
    - linkedKSCs: array of K/S/C ids from the list above
- contactActivities: 3-5 in-class activity descriptions
- independentActivities: 3-5 self-study activity descriptions (say "directed reading", not specific chapters: readings are chosen in Step 6; and "assessment preparation", not a specific assignment: assessment is designed in Step 7)${
        library.block
          ? '\n- topicConcepts: for each topic, the codes of the listed concepts it teaches: [{ "topic": "...", "concepts": ["K-…"] }]'
          : ''
      }

Return JSON: { "modules": [ { "code": "...", "description": "...", "topics": [...], "mlos": [...], "contactActivities": [...], "independentActivities": [...]${library.block ? ', "topicConcepts": [...]' : ''} } ] }`;

      const ask = async (mods: any[], reasoningEffort?: 'medium', note = '') => {
        const response = await openaiService.generateContent(promptFor(mods, note), systemPrompt, {
          maxTokens: 32000,
          timeout: 1200000, // 20 minutes
          responseFormat: 'json_object',
          ...(reasoningEffort ? { reasoningEffort } : {}),
        });
        const parsed = this.parseJSON(response, `step4-blueprint-batch-${batchNumber}`);
        return matchBatchContent(mods, returnedModules(parsed));
      };
      // A batch that gets no answer at all (the budget spent on reasoning) is asked once more
      // at medium effort before the step fails.
      const byCode = await ask(batch).catch((error) => {
        loggingService.warn('Step 4: batch got no answer; asking again at medium effort', {
          workflowId,
          batch: batchNumber,
          error: error instanceof Error ? error.message : String(error),
        });
        return ask(batch, 'medium');
      });
      // A module the reply left empty is asked for once more on its own, with less reasoning,
      // before it is kept as a shell (in the MAIB trial a whole batch of six came back empty).
      const empty = batch.filter((m: any) => !hasContent(byCode.get(m.code)));
      if (empty.length) {
        loggingService.warn('Step 4: modules came back without content; asking again', {
          workflowId,
          batch: batchNumber,
          modules: empty.map((m: any) => m.code),
        });
        try {
          const retry = await ask(empty, 'medium');
          for (const m of empty)
            if (hasContent(retry.get(m.code))) byCode.set(m.code, retry.get(m.code));
        } catch (error) {
          loggingService.warn('Step 4: the second request failed; the modules stay incomplete', {
            workflowId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      // One module as Step 4 stores it, from the blueprint row and what the model wrote for it.
      // A function, so a module asked for again after the checks is built the same way.
      const build = (module: any, content: any, sequenceOrder: number) => {
        return {
          id: `mod-${module.code.toLowerCase()}`,
          code: module.code,
          moduleCode: module.code,
          title: module.title,
          sequenceOrder,
          credits: module.credits ?? undefined,
          totalHours: module.totalHours ?? 0,
          contactHours: module.contactHours ?? 0,
          independentHours: module.independentHours ?? 0,
          description: content.description || '',
          topics: content.topics || [],
          isCore: !module.isElective,
          isElective: !!module.isElective,
          group: module.group,
          prerequisites: [],
          contactActivities: content.contactActivities || [],
          independentActivities: content.independentActivities || [],
          mlos: (content.mlos || []).map((mlo: any, i: number) => ({
            id: mlo.id || `${module.code}-LO${i + 1}`,
            code: mlo.id || `${module.code}-LO${i + 1}`,
            statement: mlo.statement || '',
            bloomLevel: normaliseBloomLevel(mlo.bloomLevel) || 'apply',
            verb: mlo.verb || String(mlo.statement || '').split(' ')[0] || '',
            linkedPLOs: mlo.linkedPLOs || [],
            competencyLinks: mlo.competencyLinks || mlo.linkedKSCs || [],
          })),
          linkedPLOs: [...new Set((content.mlos || []).flatMap((m: any) => m.linkedPLOs || []))],
          // Library concepts the module teaches (knowledge/), and which topic covers which.
          ...(library.known.get(module.code)?.length
            ? {
                knowledgeObjects: library.known.get(module.code),
                topicConcepts: (Array.isArray(content.topicConcepts) ? content.topicConcepts : [])
                  .map((t: any) => ({
                    topic: String(t?.topic || ''),
                    concepts: (Array.isArray(t?.concepts) ? t.concepts : []).filter((c: any) =>
                      library.known.get(module.code)!.includes(String(c))
                    ),
                  }))
                  .filter((t: any) => t.topic),
              }
            : {}),
        };
      };
      for (const module of batch) {
        // Fall back to an empty shell rather than dropping the module — the
        // blueprint is the contract, so a module the model skipped still has to
        // appear and can be regenerated or filled in by hand.
        detailed.push(
          build(module, byCode.get(module.code) || {}, module.sequenceOrder ?? detailed.length + 1)
        );
        repairers.set(String(module.code), { ask, build, module });
      }

      // Persist after each batch so a long run shows progress and an
      // interruption does not throw away the modules already written.
      const fresh = await CurriculumWorkflow.findById(workflowId);
      if (fresh) {
        (fresh as any).step4 = {
          ...((fresh as any).step4 || {}),
          modules: [...detailed],
          // Marks the list as partial. Without it a run that dies part-way
          // leaves a truncated Step 4 that looks finished, and the UI renders
          // the modules written so far as though generation had completed.
          generationInProgress: true,
          generationProgress: {
            modulesCompleted: detailed.length,
            totalModules: blueprint.length,
            batch: batchNumber,
          },
        };
        fresh.markModified('step4');
        await fresh.save();
      }

      loggingService.info('Step 4 blueprint batch complete', {
        workflowId,
        batch: batchNumber,
        modulesSoFar: detailed.length,
        of: blueprint.length,
      });
    }

    // The checks code is about to run on these modules (the level rule of 2 November and the
    // outcome count). Modules that fail are asked for once more, with the failure sentences
    // sent back, and the second answer is kept only if fewer checks fail (22 December 2026: on
    // the hospital diploma five attempts in five were refused, and nothing asked again).
    const failing = (list: any[]) => {
      const leveled = withModuleLevels<any>(list, step1);
      const audit = step4Progression(leveled, step1);
      const short = [
        ...modulesShortOfOutcomes(leveled),
        ...unlinkedEssentials(
          leveled,
          allKscItems.filter((i: any) => i?.importance === 'essential')
        ),
        ...unlinkedProgrammeOutcomes(leveled, step3.outcomes || []),
        ...untaughtTopics(leveled),
      ];
      return {
        leveled,
        codes: new Set<string>([...audit.offenders, ...short.map((x) => x.code)]),
        problems: [...audit.problems, ...short.map((x) => x.problem)],
      };
    };
    // Four rounds at most, ending early when nothing is left or two rounds running cleared
    // nothing. On the hospital diploma a round cleared two or three failures, two rounds left
    // some, and a round that cleared nothing was often followed by one that did.
    let stalled = 0;
    for (let round = 1; round <= 4 && stalled < 2; round += 1) {
      const before = failing(detailed);
      if (!before.codes.size) break;
      loggingService.warn('Step 4: modules failed the computed checks; asking for them again', {
        workflowId,
        modules: [...before.codes],
        problems: before.problems,
      });
      const carried = before.leveled
        .filter((m: any) => before.codes.has(String(m.code)))
        .map((m: any) => {
          const links = (m.mlos || []).flatMap((o: any) => [
            ...(o.linkedPLOs || []),
            ...(o.competencyLinks || o.linkedKSCs || []),
          ]);
          return `${m.code}: ${[...new Set(links)].join(', ')}`;
        })
        .join('\n');
      const note = `\nYOUR EARLIER SPECIFICATION OF THESE MODULES FAILED CHECKS THAT CODE WILL RUN AGAIN:\n- ${before.problems.join('\n- ')}\nThe outcome levels of every module as they stand:\n${levelSummary(before.leveled)}\nThe links each of these modules carries now, every one of which must still be carried after the rewrite:\n${carried}\nRewrite these modules in full so the checks pass. Add an outcome where that is what a check needs: a module may have more outcomes than the minimum on its line. Keep each module's subject and topics.\n`;
      const candidate = [...detailed];
      let remaining = before.problems.length;
      const asks = new Set([...before.codes].map((c) => repairers.get(c)?.ask).filter(Boolean));
      for (const ask of asks) {
        const mods = [...before.codes]
          .map((c) => repairers.get(c))
          .filter((r) => r && r.ask === ask)
          .map((r) => r!.module);
        try {
          const retry = await ask!(mods, 'medium', note);
          for (const module of mods) {
            const at = candidate.findIndex((m) => m.code === module.code);
            if (at >= 0 && hasContent(retry.get(module.code))) {
              // The rewrite keeps the topics of the first answer: asked to add outcomes, the
              // model also replaced topics, which dropped subjects the description names.
              const rebuilt = repairers
                .get(String(module.code))!
                .build(module, retry.get(module.code), candidate[at].sequenceOrder);
              if (candidate[at].topics?.length) rebuilt.topics = candidate[at].topics;
              // Each rewritten module is kept only when it leaves fewer failures: one request
              // rewrites several modules, and some come back worse than they went.
              const trial = [...candidate];
              trial[at] = rebuilt;
              const left = failing(trial).problems.length;
              if (left < remaining) {
                candidate[at] = rebuilt;
                remaining = left;
              }
            }
          }
        } catch (error) {
          loggingService.warn('Step 4: the repair request failed; the first answer is kept', {
            workflowId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      const after = failing(candidate);
      const kept = after.problems.length < before.problems.length;
      if (kept) detailed.splice(0, detailed.length, ...candidate);
      loggingService.info('Step 4: repair request finished', {
        workflowId,
        round,
        kept,
        problemsBefore: before.problems.length,
        problemsAfter: after.problems.length,
      });
      stalled = kept ? 0 : stalled + 1;
    }

    return this.finaliseStep4(workflowId, detailed, origin === 'uploaded' ? blueprint : []);
  }

  /** Write the assembled modules plus the validation/summary block Step 4 exposes. */
  private async finaliseStep4(
    workflowId: string,
    generated: any[],
    blueprint: any[]
  ): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow) throw new Error('Workflow not found');

    const step1: any = workflow.step1;
    // Year, level and position for every module (services/moduleLevels); `phase` mirrors position.
    const leveled: any[] = withModuleLevels<any>(generated, step1);
    // The confirmed credit standard (services/credit): an uploaded structure keeps its own credits
    // and hours and gains the delivery defaults; an outline the model proposed gets equal whole
    // credits and hours from the standard.
    const uploaded = blueprint.length > 0;
    const modules: any[] = creditConfirmedAt(step1)
      ? applyCreditDefaults(leveled, programmeCreditsOf(step1), standardOf(step1), {
          keepCredits: uploaded,
          keepHours: uploaded,
        })
      : leveled;
    const totalContactHours = modules.reduce((s, m) => s + (m.contactHours || 0), 0);
    const totalIndependentHours = modules.reduce((s, m) => s + (m.independentHours || 0), 0);
    const totalHours = totalContactHours + totalIndependentHours;
    const ploIds = new Set(
      ((workflow.step3 as any)?.outcomes || []).map((o: any) => o.code || o.id)
    );
    // Outcomes linked by a module or by any of its MLOs (most programmes link at MLO level).
    const coveredPLOs = new Set(
      modules.flatMap((m) => [
        ...(m.linkedPLOs || []),
        ...(m.mlos || []).flatMap((o: any) => o?.linkedPLOs || []),
      ])
    );
    const declaredHours = step1?.creditFramework?.totalHours || 0;

    // Compare like with like: Step 1's hours describe what one student studies (every core
    // module plus a single elective track), while `modules` holds every track on offer.
    // Checking the all-tracks sum failed a correct five-specialisation BBA by 2,170 hours.
    const studentHours = studentHoursOf(modules);
    // Every check computed from the modules, or null when there is nothing to check against
    // (services/step4Validation). Three of these used to be stored as a constant `true`.
    const validationReport = step4ValidationReport({
      modules,
      ploIds: [...ploIds] as string[],
      declaredHours,
      declaredContactHours: step1?.creditFramework?.contactHours,
      essentialKscIds: essentialKscIdsOf(workflow.step2),
      step1,
    });
    // Approval is blocked only by a computed failure, not by a check that could not run.
    const hoursMatch = validationReport.hoursMatch !== false;

    // A module the model skipped is persisted as a shell so the blueprint stays
    // whole; say which ones rather than letting them pass as finished work.
    const emptyModules = modules
      .filter((m) => !(m.mlos || []).length)
      .map((m) => m.code || m.title);

    (workflow as any).step4 = {
      ...((workflow as any).step4 || {}),
      moduleCount: modules.length,
      modules,
      totalProgramHours: totalHours,
      // What one student actually studies, which is what Step 1 records.
      studentProgramHours: studentHours,
      totalContactHours,
      totalIndependentHours,
      contactHoursPercent: totalHours ? Math.round((totalContactHours / totalHours) * 100) : 0,
      deliveryMode: step1?.delivery?.mode || 'hybrid',
      hoursIntegrity: hoursMatch,
      contactHoursIntegrity: validationReport.contactHoursMatch,
      ploCoveragePercent: ploIds.size
        ? Math.round(([...ploIds].filter((p) => coveredPLOs.has(p)).length / ploIds.size) * 100)
        : 0,
      // Key names must match what Step4View renders, or the indicators read as
      // failures no matter what the numbers say.
      validationReport,
      // Every blueprint module is written, a skipped one as a shell (see above).
      followedBlueprint: blueprint.length ? modules.length === blueprint.length : null,
      blueprintModuleCount: blueprint.length,
      incompleteModules: emptyModules,
      // A fresh generation is not the version anyone approved.
      approvedAt: undefined,
      approvedBy: undefined,
      validatedAt: new Date(),
    };
    delete (workflow as any).step4.generationProgress;
    delete (workflow as any).step4.generationInProgress;

    if (emptyModules.length) {
      loggingService.warn('Step 4 blueprint modules generated without outcomes', {
        workflowId,
        modules: emptyModules,
      });
    }

    recordStepGenerated(workflow, 4);
    workflow.markModified('step4');
    await workflow.save();

    loggingService.info('Step 4 complete from blueprint', {
      workflowId,
      modules: modules.length,
      totalHours,
      declaredHours,
    });
    return workflow;
  }

  /**
   * The exact prompts a step would send for this programme, captured without sending them
   * (services/promptCapture). Runs a step's own prompt-building, retrieval included, and never
   * its process*: Step 1's processor saves the step even when generation fails, which would
   * overwrite the programme. Nothing here writes, and the model is never called.
   *
   * Step 4 has three variants: "batch" (an uploaded module list), "outline" (a programme of
   * more than eight modules, before its batches) and "single" (eight or fewer). Steps 6 and 7
   * capture one module, by index. Step 7's "programme" and "samples" variants capture the
   * optional programme-level summative and one sample-question prompt.
   */
  async capturePromptsForStep(
    workflowId: string,
    step: number,
    opts: { moduleIndex?: number; variant?: string } = {}
  ): Promise<{ prompts: CapturedPrompt[]; error?: string }> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow) throw new Error('Workflow not found');
    const wf: any = workflow;
    const modules: any[] = wf.step4?.modules || [];
    const moduleIndex = Math.max(0, Math.min(modules.length - 1, opts.moduleIndex ?? 0));

    switch (step) {
      case 1:
        return capturePrompts(async () => {
          const s1 = wf.step1 || {};
          const cf = s1.creditFramework || {};
          await this.generateStep1Content(
            { ...s1, creditSystem: cf.system || cf.creditSystem, deliveryMode: s1.delivery?.mode },
            {
              totalHours: cf.totalHours,
              contactHours: cf.contactHours,
              contactPercent: cf.contactHoursPercent,
              independentHours: cf.independentHours,
            } as unknown as CreditCalculation,
            workflowId
          );
        }, 1);
      case 2:
        return capturePrompts(
          () =>
            this.generateStep2Content(
              wf.step1,
              {
                benchmarkPrograms: wf.step2?.benchmarkPrograms,
                industryFrameworks: wf.step2?.industryFrameworks,
                institutionalFrameworks: wf.step2?.institutionalFrameworks,
              },
              workflowId
            ),
          1
        );
      case 3: {
        const s3 = wf.step3 || {};
        return capturePrompts(
          () =>
            this.generateStep3Content(
              wf.step1,
              wf.step2,
              {
                bloomLevels: s3.bloomLevels?.length
                  ? s3.bloomLevels
                  : ['apply', 'analyze', 'evaluate'],
                priorityCompetencies: s3.priorityCompetencies || [],
                outcomeEmphasis: s3.outcomeEmphasis || 'mixed',
                targetCount: s3.targetCount || s3.outcomes?.length || 6,
                contextConstraints: s3.contextConstraints,
                preferredVerbs: s3.preferredVerbs,
                avoidVerbs: s3.avoidVerbs,
                stakeholderPriorities: s3.stakeholderPriorities,
                exclusions: s3.exclusions,
              },
              workflowId
            ),
          1
        );
      }
      case 4: {
        const variant = opts.variant || (wf.step4?.moduleBlueprint?.length ? 'batch' : 'single');
        if (variant === 'batch') {
          const blueprint = wf.step4?.moduleBlueprint || [];
          if (!blueprint.length)
            return { prompts: [], error: 'This programme has no uploaded module list' };
          return capturePrompts(
            () => this.processStep4FromBlueprint(workflow, blueprint, 'uploaded'),
            1
          );
        }
        if (variant === 'outline') {
          return capturePrompts(
            () =>
              this.generateStep4Outline(
                workflow,
                suggestedModuleCount(wf.step1, wf.step4?.requestedModuleCount)
              ),
            1
          );
        }
        return capturePrompts(
          () =>
            this.generateStep4Content(
              wf.step1,
              wf.step2,
              wf.step3,
              wf.step4?.requestedModuleCount,
              workflowId
            ),
          1
        );
      }
      case 6: {
        if (!modules.length) return { prompts: [], error: 'Step 4 has no modules' };
        // One module: a copy of the programme holding only that module, so Step 6's own
        // module loop builds exactly the prompt it would send for it.
        const single = {
          ...wf.toObject(),
          step4: { ...wf.step4, modules: [modules[moduleIndex]] },
        };
        return capturePrompts(() => this.generateStep6Content(single as ICurriculumWorkflow), 1);
      }
      case 7: {
        if (!modules.length) return { prompts: [], error: 'Step 4 has no modules' };
        const prefs = wf.step7?.userPreferences;
        if (!prefs) return { prompts: [], error: 'Step 7 has no saved preferences' };
        // Imported here, as elsewhere in this file, to avoid a circular import.
        const { assessmentGeneratorService } = await import('./assessmentGeneratorService');
        const generator: any = assessmentGeneratorService;
        if (opts.variant === 'programme' || opts.variant === 'samples') {
          const request = generator.buildRequest(workflow, prefs);
          return capturePrompts(
            () =>
              opts.variant === 'programme'
                ? generator.generateSummativeAssessments(request)
                : generator.generateSampleQuestionsByType(request, 'sjt', 3),
            1
          );
        }
        return capturePrompts(
          () =>
            assessmentGeneratorService.generateFormativesForModules(workflow, prefs, [
              modules[moduleIndex].id,
            ]),
          4
        );
      }
      default:
        return {
          prompts: [],
          error: `Prompt capture covers Steps 1, 2, 3, 4, 6 and 7, not ${step}`,
        };
    }
  }

  /**
   * Process Step 4: Generate course framework with modules and MLOs
   */
  async processStep4(workflowId: string): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow) {
      throw new Error('Workflow not found');
    }

    if (!workflow.step1 || !workflow.step2 || !workflow.step3) {
      throw new Error('Steps 1-3 must be completed first');
    }

    loggingService.info('Processing Step 4: Course Framework & MLOs', { workflowId });

    // A blueprint means the faculty has already agreed the module list, titles
    // and credit split. Generation then writes teaching content for exactly
    // those modules rather than proposing a structure of its own.
    const blueprint = (workflow.step4 as any)?.moduleBlueprint;
    if (Array.isArray(blueprint) && blueprint.length > 0) {
      return this.processStep4FromBlueprint(workflow, blueprint);
    }

    // Beyond a handful of modules, asking for the whole framework in one
    // response truncates it and the job dies with nothing to show. Outline the
    // modules first — a small, reliable call — then detail them in batches
    // through the same path an uploaded structure uses.
    const moduleTarget = suggestedModuleCount(
      workflow.step1,
      (workflow.step4 as any)?.requestedModuleCount
    );
    if (moduleTarget > SINGLE_CALL_MODULE_LIMIT) {
      loggingService.info('Step 4: outlining before detailing in batches', {
        workflowId,
        moduleTarget,
      });
      const outline = await this.generateStep4Outline(workflow, moduleTarget);
      if (outline.length > 0) return this.processStep4FromBlueprint(workflow, outline, 'outline');
      loggingService.warn('Step 4 outline came back empty — falling back to a single call', {
        workflowId,
      });
    }

    // Get program hours from Step 1
    const creditFramework = workflow.step1.creditFramework || {};
    const totalProgramHours = creditFramework.totalHours || 120;
    const contactHours = creditFramework.contactHours || Math.round(totalProgramHours * 0.3);
    const independentHours = creditFramework.independentHours || totalProgramHours - contactHours;
    const contactPercent = creditFramework.contactHoursPercent || 30;

    // Generate course framework using AI
    const frameworkContent = await this.generateStep4Content(
      workflow.step1,
      workflow.step2,
      workflow.step3,
      (workflow.step4 as any)?.requestedModuleCount,
      workflowId
    );

    // The textbook concepts each module teaches, so Step 5's chapters and Step 10's passages
    // follow from them. The single-call path never assigned any.
    const conceptCodes: string[][] = [];
    for (const m of frameworkContent.modules || []) {
      conceptCodes.push(
        await libraryConceptCodesFor(String(workflow._id), m).catch((error) => {
          loggingService.warn('Step 4: library concepts could not be assigned to a module', {
            module: m.moduleCode,
            error: error instanceof Error ? error.message : String(error),
          });
          return [] as string[];
        })
      );
    }

    // Process modules and give each its year, level and position (services/moduleLevels)
    const generatedModules = (frameworkContent.modules || []).map((m: any, index: number) => {
      const seq = m.sequenceOrder || index + 1;

      return {
        id: m.id || `mod${seq}`,
        code: m.moduleCode || `MOD${100 + seq}`,
        title: m.title,
        description: m.description || '',
        sequence: seq,
        totalHours: m.totalHours,
        contactHours: m.contactHours,
        selfStudyHours: m.independentHours || m.totalHours - m.contactHours,
        // In the programme's own credit system: this was hours / 10 (UK credits) for every
        // system, so an ECTS or US programme's module credits were wrong (Rejin's audit).
        credits:
          m.credits ||
          creditsForHours(m.totalHours, (workflow.step1 as any)?.creditFramework?.system),
        prerequisites: m.prerequisites || [],
        // The model proposes a sequence; formal prerequisites are the institution's rule.
        prerequisiteStatus: 'proposed',
        linkedPLOs:
          m.linkedPLOs ||
          m.mlos
            ?.flatMap((mlo: any) => mlo.linkedPLOs || [])
            .filter((v: any, i: any, a: any) => a.indexOf(v) === i) ||
          [],
        mlos: (m.mlos || []).map((mlo: any) => ({
          id: mlo.id,
          code: mlo.id,
          statement: mlo.statement,
          // The prompts ask for UK English throughout, so the model returns
          // "analyse" — correct for the statement text, wrong for a key the
          // system matches on. Fold it before storing.
          bloomLevel: normaliseBloomLevel(mlo.bloomLevel) || mlo.bloomLevel,
          verb: mlo.verb || mlo.statement?.split(' ')[0] || '',
          linkedPLOs: mlo.linkedPLOs || [],
          competencyLinks: mlo.competencyLinks || mlo.linkedKSCs || [],
        })),
        topics: m.topics || [],
        contactActivities: m.contactActivities,
        independentActivities: m.independentActivities,
        ...(conceptCodes[index]?.length ? { knowledgeObjects: conceptCodes[index] } : {}),
      };
    });
    const modules: any[] = withModuleLevels<any>(generatedModules, workflow.step1);

    // Guard against duplicate module ids. The model sometimes returns the same
    // "id" for two modules (seen in the wild: MOD102 and MOD103 both "mod2"),
    // which collapses them everywhere keyed by module id — Step 10 then
    // generates a lesson plan for only one of them and the per-module
    // download/view for the duplicate resolves to the wrong module. Keep the
    // first occurrence's id and give any later duplicate (or empty) id a unique,
    // code-derived one.
    const seenModuleIds = new Set<string>();
    modules.forEach((m: any, i: number) => {
      let id = String(m.id || '');
      if (!id || seenModuleIds.has(id)) {
        const base = `mod-${String(m.code || `m${i + 1}`).toLowerCase()}`;
        id = base;
        let n = 2;
        while (seenModuleIds.has(id)) id = `${base}-${n++}`;
        m.id = id;
      }
      seenModuleIds.add(id);
    });

    // Credits and hours come from the confirmed credit standard, not from the model (Logan
    // Pacey's credit-system spec, 25 November 2026): equal whole credits, hours from the hours
    // per credit, one contact split for the programme, and the delivery mode's online share.
    if (creditConfirmedAt(workflow.step1)) {
      const withDefaults = applyCreditDefaults(
        modules,
        programmeCreditsOf(workflow.step1),
        standardOf(workflow.step1)
      );
      modules.splice(0, modules.length, ...withDefaults);
    }

    // Calculate hours totals
    const totalModuleHours = modules.reduce((sum: number, m: any) => sum + (m.totalHours || 0), 0);

    // Build PLO mapping
    const ploMapping: Record<string, string[]> = {};
    for (const mod of modules) {
      for (const mlo of mod.mlos || []) {
        for (const ploId of mlo.linkedPLOs || []) {
          if (!ploMapping[ploId]) ploMapping[ploId] = [];
          ploMapping[ploId].push(mlo.id);
        }
      }
    }

    // Every check computed from the modules (services/step4Validation), the same as the
    // uploaded-structure path and the screen. This path still stored its own: exact hours
    // equality against the all-tracks total, "at least one" outcome per module, and a
    // progression test unrelated to prerequisites.
    const ploIds = (workflow.step3.outcomes || []).map((o: any) => o.code || o.id);
    const validationReport = step4ValidationReport({
      modules,
      ploIds,
      // Only targets Step 1 declares: the totals above fall back to an assumed 120 hours and 30%.
      declaredHours: (creditFramework as { totalHours?: number }).totalHours || 0,
      declaredContactHours: (creditFramework as { contactHours?: number }).contactHours,
      essentialKscIds: essentialKscIdsOf(workflow.step2),
      step1: workflow.step1,
    });
    const allPLOsCovered = validationReport.allPLOsCovered !== false;
    const hoursIntegrity = validationReport.hoursMatch !== false;
    const contactHoursIntegrity = validationReport.contactHoursMatch !== false;

    // Store step data
    (workflow as any).step4 = {
      moduleCount: modules.length,
      contactHoursPercent: contactPercent,
      deliveryMode: workflow.step1.delivery?.mode,
      modules,
      totalProgramHours,
      totalContactHours: contactHours,
      totalIndependentHours: independentHours,
      hoursIntegrity,
      contactHoursIntegrity,
      ploMapping,
      ploCoveragePercent: allPLOsCovered
        ? 100
        : Math.round((Object.keys(ploMapping).length / ploIds.length) * 100),
      validationReport,
      validatedAt: new Date(),
    };

    // Update progress
    const step4Progress = workflow.stepProgress.find((p) => p.step === 4);
    if (step4Progress) {
      step4Progress.status = 'completed';
      step4Progress.startedAt = step4Progress.startedAt || new Date();
      step4Progress.completedAt = new Date();
    }

    reachStep(workflow, 4);

    loggingService.info('Saving Step 4 data to database', {
      workflowId,
      moduleCount: modules.length,
      totalMLOs: modules.reduce((sum: number, m: any) => sum + (m.mlos?.length || 0), 0),
      hoursIntegrity,
      totalModuleHours,
      totalProgramHours,
      validationReport,
    });

    await workflow.save();

    loggingService.info('Step 4 successfully saved to database', {
      workflowId,
      moduleCount: modules.length,
      hoursIntegrity,
      totalModuleHours,
      totalProgramHours,
    });

    return workflow;
  }

  private validateHoursIntegrity(modules: any[], totalHours: number): boolean {
    const sum = modules.reduce((acc, m) => acc + (m.totalHours || 0), 0);
    return sum === totalHours;
  }

  private async generateStep4Content(
    step1: any,
    step2: any,
    step3: any,
    requestedModuleCount?: number,
    workflowId?: string
  ): Promise<any> {
    const creditFramework = step1.creditFramework || {};
    const totalHours = creditFramework.totalHours || 120;
    const contactPercent = creditFramework.contactHoursPercent || 30;
    const contactHours = creditFramework.contactHours || Math.round(totalHours * 0.3);
    const independentHours = totalHours - contactHours;
    const deliveryMode = step1.delivery?.mode || 'hybrid';

    const { count: suggestedModules, basis: countBasis } = moduleCountFor(
      step1,
      requestedModuleCount
    );
    const framing = programmeFraming(step1);
    const aims = aimIndex(step1?.programAims);
    const exampleHours = Math.max(1, Math.round(totalHours / suggestedModules));
    const exampleContact = Math.round((exampleHours * contactPercent) / 100);

    // Build PLO list with details
    const plos = (step3.outcomes || []).map((o: any) => ({
      id: o.id || o.code,
      statement: o.statement,
      bloomLevel: o.bloomLevel,
      linkedKSCs: o.linkedKSCs || [],
    }));

    const plosText = plos
      .map(
        (p: any) => `${p.id}: ${p.statement} [${p.bloomLevel}] → Links: ${p.linkedKSCs.join(', ')}`
      )
      .join('\n');

    // Build competencies
    const competencyItems = step2.competencyItems || step2.attitudeItems || [];
    const knowledgeItems = step2.knowledgeItems || [];
    const skillItems = step2.skillItems || [];

    const competenciesText = [
      'KNOWLEDGE:',
      ...knowledgeItems.map((k: any) => `  ${k.id}: ${k.statement} [${k.importance}]`),
      'SKILLS:',
      ...skillItems.map((s: any) => `  ${s.id}: ${s.statement} [${s.importance}]`),
      'COMPETENCIES:',
      ...competencyItems.map((c: any) => `  ${c.id}: ${c.statement} [${c.importance}]`),
    ].join('\n');

    // === RETRIEVE KNOWLEDGE BASE CONTEXT ===
    // Every query names this programme. Subject-free queries such as
    // "vocational education module learning outcomes" match any curriculum
    // material in the base equally well, so whichever framework happens to be
    // indexed gets pulled in and the model builds modules around it — a general
    // business degree came back with process-mapping and data-governance
    // modules sourced from an operations-management framework.
    const subject = step1.targetLearner?.industrySector || step1.programTitle;
    const kbQueries = [
      `${step1.programTitle} course structure modules`,
      `${step1.programTitle} ${framing.typeLabel} curriculum design module structure`,
      `${subject} training programme modules`,
      `${step1.programTitle} module learning outcomes`,
      `${subject} progressive complexity curriculum design`,
    ];

    const kbContexts = await retrieveKBContext(kbQueries, {
      maxResults: 12,
      minSimilarity: 0.55,
      domains: ['curriculum-design', 'standards', 'typeOfOutputs'],
      stage: 'step4',
      workflowId,
    });

    const kbContextSection = formatKBContextForPrompt(kbContexts);
    // The job roles' matched national occupations and their tasks (occupationStore).
    const occupationSection = workflowId ? await occupationPromptBlock(workflowId) : '';

    // Rejin's audit (17 October 2026): "6-8 modules", "~15 hours per module", the programme's
    // contact ratio copied into every module, fixed Bloom quotas per phase, "Core Reading:
    // Chapter 1-3" and "assignment" before readings and assessments exist, delivery guidance that
    // never matched a stored mode, and an "accredited vocational education programme". The
    // model's own validationSummary was asked for and discarded; checks are computed after.
    const systemPrompt = `You are a senior curriculum architect designing the module framework of ${framing.phrase}.

YOUR TASK: Design a course framework that:
1. Organises the programme into exactly ${suggestedModules} logically sequenced modules (${countBasis})
2. Distributes hours precisely (they MUST total exactly ${totalHours} hours)
3. Ensures every PLO from Step 3 is developed by MLOs, to the PLO's level by the final module that carries it
4. Teaches every essential competency from Step 2 somewhere in the modules
5. Shows progression across the modules
6. Includes learning activities suited to the delivery mode

HOURS:
- Total Programme Hours: ${totalHours}
- Contact Hours across all modules: ${contactHours} (${contactPercent}% of the programme)
- Independent Hours across all modules: ${independentHours}
- Size each module by its curricular weight; modules need not be equal.
- A module's own contact ratio may differ from the programme's where its nature calls for it (a project or dissertation module needs less contact, a lab or studio module more), as long as the programme totals above are met.

PROGRESSION: ${progressionGuidance(framing.level)}

${LEVEL_RULE}
A module is "late" when it falls in the last third of the sequence; the final module always is.

DELIVERY MODE: ${deliveryGuidance(deliveryMode)}

Use UK English spelling throughout (e.g., "programme", "analyse", "behaviour").`;

    const userPrompt = `Design the complete course framework for ${framing.phrase}.

${programmeContextBlock(framing)}

${kbContextSection}${occupationSection}

=== PROGRAMME CONTEXT ===

PROGRAMME TITLE: ${step1.programTitle}
INDUSTRY SECTOR: ${step1.targetLearner?.industrySector || 'general'}

PROGRAMME AIMS (Step 1):
${aims.map((a) => `${a.id}: ${a.text}`).join('\n') || '- None recorded'}

HOURS ALLOCATION (MUST BE EXACT):
- Total Programme Hours: ${totalHours} hours
- Contact Hours: ${contactHours} hours (${contactPercent}%)
- Independent Study Hours: ${independentHours} hours (${100 - contactPercent}%)

${smeConstraintLines(step3)}

=== PROGRAMME LEARNING OUTCOMES (Step 3) ===

${plosText}

=== COMPETENCY FRAMEWORK (Step 2) ===

${competenciesText}

=== GENERATION REQUIREMENTS ===

Create exactly ${suggestedModules} MODULES with the following structure:

**FOR EACH MODULE:**

1. **IDENTIFICATION**
   - id: Unique identifier (e.g., "mod1", "mod2")
   - moduleCode: a provisional code (e.g., "M01"); the institution assigns formal codes
   - title: Descriptive title
   - description: 2-3 sentences explaining module focus

2. **SEQUENCING**
   - sequenceOrder: Position in the programme (1 to ${suggestedModules})
   - prerequisites: ids of modules whose content this one builds on. This is a proposed sequence; formal prerequisites are the institution's decision.

3. **HOURS ALLOCATION** (must be arithmetically exact)
   - totalHours: this module's hours, by its curricular weight
   - contactHours and independentHours: they sum to totalHours; the ratio may differ by module
   - credits: ${
     step1.creditFramework?.system === 'non_credit'
       ? 'omit (the programme is not credit-bearing)'
       : `totalHours / ${standardOf(step1).hoursPerCredit} (${step1.creditFramework?.system || 'uk_credits'} credits)`
   }

   VERIFY: the module totalHours sum to exactly ${totalHours}, and the contactHours to exactly ${contactHours}

4. **MODULE LEARNING OUTCOMES (MLOs)**: as many as the module's distinct assessable capabilities need (usually 2-5; more for a larger module). Checked by code: ${OUTCOME_COUNT_RULE}
   Each MLO must include:
   - id: Unique identifier (e.g., "M1-LO1", "M1-LO2")
   - statement: [verb] + [specific task] + [context] (max 30 words)
   - bloomLevel: remember | understand | apply | analyze | evaluate | create
     (use exactly these spellings: this is a fixed key the system matches on,
      not prose, so "analyze" here even though the statements use UK English)
   - verb: The action verb used
   - linkedPLOs: Array of PLO IDs this MLO supports
   - linkedKSCs: Array of K/S/C IDs from Step 2

   MLOs must be MORE SPECIFIC than PLOs, operationalising them at module level

5. **TOPICS**: as many as the content needs (usually 3-8), each named specifically enough that academic sources could be searched for it ("Introduction" or "Practical Applications" alone is not a topic)
   - id, title, sequence
   - hours: the share of the module's totalHours spent on this topic. Topic hours sum to the module's totalHours; they are a second view of the same workload as the activities, not additional to it.

6. **CONTACT ACTIVITIES** (their hours total the module's contactHours)
   Types: lecture, workshop, seminar, tutorial, lab. Each includes: type, title, hours

7. **INDEPENDENT ACTIVITIES** (their hours total the module's independentHours)
   Types:
   - reading: directed reading (the readings themselves are chosen in Step 6; do not name chapters)
   - practice: self-study exercises
   - research: independent investigation
   - assignment: preparation for the module's assessment (the assessment itself is designed in Step 7)
   - reflection: learning journals, portfolios
   Each includes: type, title, hours

=== OUTPUT FORMAT ===

Return ONLY valid JSON:
{
  "modules": [
    {
      "id": "mod1",
      "moduleCode": "M01",
      "title": "[Module title]",
      "description": "[What the module covers and what learners will be able to do]",
      "sequenceOrder": 1,
      "totalHours": ${exampleHours},
      "contactHours": ${exampleContact},
      "independentHours": ${exampleHours - exampleContact},
      "prerequisites": [],
      "linkedPLOs": ["PLO1", "PLO2"],
      "mlos": [
        {
          "id": "M1-LO1",
          "statement": "[Verb] [specific task] [context]",
          "bloomLevel": "apply",
          "verb": "[Verb]",
          "linkedPLOs": ["PLO1"],
          "linkedKSCs": ["K1", "S1"]
        }
      ],
      "topics": [
        { "id": "t1-1", "title": "[Specific topic]", "sequence": 1, "hours": 0 }
      ],
      "contactActivities": [
        { "type": "lecture", "title": "[Activity]", "hours": 0 }
      ],
      "independentActivities": [
        { "type": "reading", "title": "Directed reading on [topic]", "hours": 0 }
      ]
    }
  ]
}

CRITICAL:
- Sum of all module totalHours MUST equal exactly ${totalHours}, and contactHours exactly ${contactHours}
- Each module's contactHours + independentHours = totalHours
- All ${plos.length} PLOs are developed by at least one MLO, and every essential competency is carried by some MLO
- Nothing listed under EXCLUSIONS appears anywhere`;

    try {
      loggingService.info('Starting Step 4 OpenAI generation', {
        totalHours,
        suggestedModules,
        plosCount: plos.length,
        knowledgeItemsCount: knowledgeItems.length,
        skillItemsCount: skillItems.length,
        competencyItemsCount: competencyItems.length,
        userPromptLength: userPrompt.length,
        systemPromptLength: systemPrompt.length,
      });

      const response = await openaiService.generateContent(userPrompt, systemPrompt, {
        maxTokens: 128000, // MAXIMUM
        timeout: 1800000, // 30 minutes (user said cost is not an issue)
        responseFormat: 'json_object',
      });

      loggingService.info('Received Step 4 OpenAI response', {
        responseLength: response.length,
        responsePreview: response.substring(0, 300),
      });

      const parsed = this.parseJSON(response, 'step4');

      loggingService.info('Successfully parsed Step 4 JSON', {
        moduleCount: parsed.modules?.length || 0,
        hasModules: Array.isArray(parsed.modules),
      });

      if (!parsed.modules || parsed.modules.length === 0) {
        loggingService.error('Step 4 generation returned empty modules array', {
          parsed,
          responsePreview: response.substring(0, 500),
        });
        throw new Error(
          'OpenAI returned empty modules array. Response may not have matched expected JSON format.'
        );
      }

      return parsed;
    } catch (error) {
      loggingService.error('CRITICAL ERROR in Step 4 generation', {
        error,
        errorMessage: error instanceof Error ? error.message : 'Unknown error',
        errorStack: error instanceof Error ? error.stack : undefined,
        errorName: error instanceof Error ? error.name : undefined,
      });
      // DO NOT return empty array - throw the error so it propagates properly
      throw error;
    }
  }

  // ==========================================================================
  // STEPS 5-9: REMAINING STEPS
  // ==========================================================================

  /**
   * Recompute every Step 5 aggregate from a list of sources.
   *
   * Extracted from processStep5 so that adding, editing or deleting a single source
   * recomputes the same numbers a full generation would - with no LLM call and no
   * source lookups. Only processStep5 used to compute these, so any manual change left
   * validationReport, complianceIssues, agiCompliant and adminOverrideRequired
   * describing a source list that no longer existed: a curriculum could show
   * "less than 70% freely accessible" while every remaining source had a free PDF.
   */
  buildStep5Summary(
    sources: any[],
    modules: any[],
    extras: {
      sourceShortfalls?: string[];
      subjectFields?: string[];
      retractionsRemoved?: any[];
    } = {}
  ): any {
    const currentYear = new Date().getFullYear();

    // Calculate statistics
    const totalSources = sources.length;
    const peerReviewedSources = sources.filter(
      (s: any) => s.category === 'peer_reviewed_journal' || s.complianceBadges?.peerReviewed
    );
    const recentSources = sources.filter((s: any) => currentYear - s.year <= 5);
    const academicSources = sources.filter((s: any) => s.type === 'academic');
    const appliedSources = sources.filter(
      (s: any) => s.type === 'applied' || s.type === 'industry'
    );

    // Build sources by module
    const sourcesByModule: Record<string, any[]> = {};
    for (const source of sources) {
      const modId = source.moduleId || 'unassigned';
      if (!sourcesByModule[modId]) sourcesByModule[modId] = [];
      sourcesByModule[modId].push(source);
    }

    // Build module summaries
    const moduleSummaries = modules.map((mod: any) => {
      const modSources = sourcesByModule[mod.id] || [];
      const modPeerReviewed = modSources.filter(
        (s: any) => s.category === 'peer_reviewed_journal' || s.complianceBadges?.peerReviewed
      );
      const modRecent = modSources.filter((s: any) => currentYear - s.year <= 5);
      const modAcademic = modSources.filter((s: any) => s.type === 'academic');
      const modApplied = modSources.filter(
        (s: any) => s.type === 'applied' || s.type === 'industry'
      );
      const modMLOs = mod.mlos?.map((mlo: any) => mlo.id) || [];
      const supportedMLOs = new Set(modSources.flatMap((s: any) => s.linkedMLOs || []));

      // Recency included, so a fast-moving module cannot read Compliant on the five-year rule
      // it has not met (moduleCompliance).
      const verdict = moduleVerdict({
        module: mod,
        sources: modSources,
        currentYear,
        mixOk:
          modPeerReviewed.length / (modSources.length || 1) >= 0.5 &&
          modAcademic.length > 0 &&
          modApplied.length > 0,
      });

      return {
        moduleId: mod.id,
        moduleTitle: mod.title,
        // Shown beside the module so an author sees why a recent textbook is required.
        fastMoving: isFastMovingModule(mod),
        totalSources: modSources.length,
        peerReviewedCount: modPeerReviewed.length,
        peerReviewedPercent:
          modSources.length > 0
            ? Math.round((modPeerReviewed.length / modSources.length) * 100)
            : 0,
        recentCount: modRecent.length,
        seminalCount: modSources.filter((s: any) => s.isSeminal).length,
        academicCount: modAcademic.length,
        appliedCount: modApplied.length,
        totalReadingHours: modSources.reduce(
          (sum: number, s: any) => sum + (s.estimatedReadingHours || 0),
          0
        ),
        allocatedIndependentHours: mod.selfStudyHours || mod.independentHours || 0,
        allMLOsSupported:
          modMLOs.length > 0 && modMLOs.every((mloId: string) => supportedMLOs.has(mloId)),
        // Which outcomes have nothing behind them, and which have nothing SCHOLARLY behind
        // them. The single tick could only say "all covered" or "not all covered", which
        // told an author nothing about what to go and find. Several outcomes ask students
        // to calculate NPV, build an Excel model or map a process with SIPOC - things
        // peer-reviewed journals do not teach - so an outcome carried only by a
        // professional-body guide is a normal state of affairs, not a defect, and the two
        // cases need telling apart.
        uncoveredMLOs: modMLOs.filter((mloId: string) => !supportedMLOs.has(mloId)),
        mlosWithoutAcademicSource: modMLOs.filter(
          (mloId: string) => !modAcademic.some((s: any) => (s.linkedMLOs || []).includes(mloId))
        ),
        agiCompliant: verdict.agiCompliant,
        fastMovingRuleMet: verdict.fastMovingRuleMet,
        recencyIssues: verdict.recencyIssues,
      };
    });

    // Count free access sources ('free_full_text' included: see isFreeAccess).
    const freeAccessSources = sources.filter(isFreeAccess);

    // Every check is computed from the stored sources, fails on an empty list, and reports
    // null when it is not run. Three of these used to be constant `true`: minimum sources per
    // topic, APA accuracy and traceability. See step5Validation.
    const validationReport = step5ValidationReport(sources, modules, currentYear);

    const complianceIssues: string[] = [];
    if (!validationReport.allSourcesApproved)
      complianceIssues.push('Some sources are from prohibited categories');
    if (!validationReport.recencyCompliance)
      complianceIssues.push(
        'Some sources are outdated: not from the last five years, not the latest edition of a textbook, and no seminal justification'
      );
    if (validationReport.moduleRecency === false) {
      for (const p of moduleRecencyProblems(sources, modules, currentYear))
        complianceIssues.push(p.message);
    }
    if (!validationReport.academicAppliedBalance)
      complianceIssues.push('Missing academic/applied source balance');
    if (!validationReport.peerReviewRatio) complianceIssues.push('Academic source ratio below 30%');
    if (!validationReport.everyMLOSupported)
      complianceIssues.push('Not all MLOs have supporting sources');
    if (!validationReport.freeAccessRatio)
      complianceIssues.push('Less than 70% of sources are freely accessible');
    if (validationReport.minimumSourcesPerTopic === false) {
      const below = topicsBelowSourceFloor(sources, modules);
      const totalTopics = modules.reduce((n: number, m: any) => n + (m?.topics || []).length, 0);
      complianceIssues.push(
        `${below.length} of ${totalTopics} weekly topics have fewer than ${MIN_SOURCES_PER_TOPIC} sources: ${below
          .slice(0, 6)
          .map((t) => `${t.topic} (${t.count})`)
          .join(', ')}${below.length > 6 ? '…' : ''}`
      );
    }
    if (!validationReport.traceabilityComplete)
      complianceIssues.push('Some sources serve no outcome, or some outcomes have no source');

    const agiCompliant = step5Compliant(validationReport);
    // Topics that meet the minimum only through links below the relevance floor.
    const weakTopicCoverage = topicsCoveredWeakly(sources, modules);

    return {
      weakTopicCoverage,
      // Each older-but-current textbook carries its note ("latest edition (2019)").
      sources: withRecencyNotes(sources, modules, currentYear),
      sourcesByModule,
      moduleSummaries,
      totalSources,
      totalPeerReviewed: peerReviewedSources.length,
      peerReviewedPercent:
        totalSources > 0 ? Math.round((peerReviewedSources.length / totalSources) * 100) : 0,
      recentSourcesPercent:
        totalSources > 0 ? Math.round((recentSources.length / totalSources) * 100) : 0,
      academicAppliedBalance: academicSources.length > 0 && appliedSources.length > 0,
      // NEW: Free access metrics
      totalFreeAccess: freeAccessSources.length,
      freeAccessPercent:
        totalSources > 0 ? Math.round((freeAccessSources.length / totalSources) * 100) : 0,
      validationReport,
      agiCompliant,
      complianceIssues,
      adminOverrideRequired: !agiCompliant,
      // Modules the source search could not serve. Kept on the document so a gap
      // is something the author can see and act on, not just a log line.
      sourceShortfalls: extras.sourceShortfalls || [],
      subjectFields: extras.subjectFields || [],
      retractionsRemoved: extras.retractionsRemoved || [],
      validatedAt: new Date(),
    };
  }

  /**
   * Rebuild Step 5's aggregates from the sources already stored, and save.
   *
   * Cheap and safe to call after any edit to the source list. Author decisions
   * (approval) are carried across, since recomputing validity is not the same as
   * un-approving what a human signed off.
   */
  async recomputeStep5(workflowId: string): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step5) {
      throw new Error('Step 5 has not been generated for this workflow');
    }
    this.rebuildStep5InPlace(workflow);
    await workflow.save();

    loggingService.info('Step 5 aggregates recomputed', {
      workflowId,
      totalSources: (workflow.step5 as any).totalSources,
      agiCompliant: (workflow.step5 as any).agiCompliant,
    });
    return workflow;
  }

  /**
   * Replace a loaded workflow's Step 5 aggregates with ones rebuilt from its stored sources
   * and Step 4 modules, without saving. For callers that hold the document and save it
   * themselves, such as the canvas edit route, so that there is one set of Step 5 rules.
   */
  rebuildStep5InPlace(workflow: ICurriculumWorkflow): void {
    const previous = workflow.step5 as any;
    // Everything the rebuild does not produce is kept: the approval, an admin override, and
    // anything added later. Keeping only the approval dropped the rest.
    workflow.step5 = {
      ...previous,
      ...this.buildStep5Summary(previous.sources || [], (workflow.step4 as any)?.modules || [], {
        sourceShortfalls: previous.sourceShortfalls || [],
        subjectFields: previous.subjectFields || [],
        retractionsRemoved: previous.retractionsRemoved || [],
      }),
    };
    workflow.markModified('step5');
  }

  /**
   * Process Step 5: Topic-Level Sources (AGI Academic Standards)
   * Per workflow v2.2: Identify, validate, and tag high-quality academic and
   * professional sources with APA 7th edition citations
   */
  async processStep5(
    workflowId: string,
    onProgress?: (pct: number) => void
  ): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step4) {
      throw new Error('Workflow not found or Step 4 not complete');
    }

    loggingService.info('Processing Step 5: Topic-Level Sources (AGI Standards)', { workflowId });

    const sourcesContent = await this.generateStep5Content(workflow, onProgress);

    // Replace model-written journal citations with ones looked up for real.
    //
    // Citations the model composes do not survive checking: sampling ten DOIs
    // from a generated business curriculum found six that did not exist and
    // three that belonged to unrelated papers. Everything downstream — reading
    // lists, lesson plans, assignments, the exam — cites whatever lands here, so
    // the academic half of the list is now searched rather than written. Applied
    // sources (professional bodies, industry reports, government research) stay
    // as generated: those are named organisations with real, checkable pages.
    onProgress?.(step5ProgressAt('matching'));
    const sources = await this.replaceAcademicSourcesWithVerified(
      workflow,
      sourcesContent.sources || []
    );
    onProgress?.(step5ProgressAt('saving'));
    workflow.step5 = this.buildStep5Summary(sources, workflow.step4.modules || [], {
      sourceShortfalls: (workflow as any).__sourceShortfalls || [],
      subjectFields: (workflow as any).__subjectFields || [],
    });

    recordStepGenerated(workflow, 5);

    await workflow.save();

    const summary = workflow.step5 as any;
    loggingService.info('Step 5 processed', {
      workflowId,
      totalSources: summary.totalSources,
      agiCompliant: summary.agiCompliant,
      complianceIssues: (summary.complianceIssues || []).length,
    });

    return workflow;
  }

  /**
   * Process Step 6: Indicative & Additional Reading Lists
   * Per workflow v2.2: Transform AGI-validated sources into structured reading lists
   * with Core (3-6) and Supplementary (4-8) per module
   */
  /**
   * Match a programme's Step 5 sources to its weekly topics, for the rule of two sources per
   * topic (Dr. Sherin Thomas, 2 October 2026). Programmes generated before then have no topic
   * links, so the rule reads "not checked" until this runs.
   *
   * A dry run (the default) scores a copy and saves nothing. It reports the score
   * distribution and the coverage at several floors, so the floor can be set from real data.
   * Otherwise the scores and links are saved and the Step 5 summary rebuilt.
   */
  async linkStep5Topics(
    workflowId: string,
    { dryRun = true, detailModule }: { dryRun?: boolean; detailModule?: string } = {}
  ) {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    const step5 = workflow?.step5 as any;
    if (!workflow || !Array.isArray(step5?.sources)) {
      throw new Error('Workflow or Step 5 sources not found');
    }
    const modules = ((workflow.step4 as any)?.modules || []) as any[];
    const sources: any[] = dryRun ? JSON.parse(JSON.stringify(step5.sources)) : step5.sources;
    const scored = await linkSourcesToTopics(sources, modules);

    const all = sources
      .flatMap((s) => Object.values((s.topicScores || {}) as Record<string, number>))
      .sort((a, b) => a - b);
    const at = (q: number) => (all.length ? all[Math.floor(q * (all.length - 1))] : null);
    const coverage = [0.3, 0.35, 0.4, 0.45, 0.5].map((floor) => {
      const copy = sources.map((s) => ({ ...s }));
      assignTopics(copy, floor);
      const perTopic = sourcesPerTopic(copy, modules);
      return {
        floor,
        topics: perTopic.length,
        topicsWithTwoOrMore: perTopic.filter((t) => t.count >= MIN_SOURCES_PER_TOPIC).length,
        topicsWithNone: perTopic.filter((t) => t.count === 0).length,
        sourcesLinked: copy.filter((s) => (s.linkedTopics || []).length > 0).length,
      };
    });

    if (!dryRun) {
      // `sources` is the stored array, scored in place; the rebuild keeps the approval.
      this.rebuildStep5InPlace(workflow);
      await workflow.save();
    }
    // One module's matches in full, so a reviewer can judge whether the floor is sensible.
    const detailOf = modules.find((m) => m.code === detailModule || m.id === detailModule);
    const detail = detailOf
      ? {
          module: `${detailOf.code} ${detailOf.title}`,
          sources: sources
            .filter((s) => s.moduleId === detailOf.id)
            .map((s) => ({
              title: s.title,
              topics: Object.entries((s.topicScores || {}) as Record<string, number>)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 4),
            })),
        }
      : undefined;
    return {
      dryRun,
      ...scored,
      detail,
      sources: sources.length,
      scores: {
        count: all.length,
        min: at(0),
        p10: at(0.1),
        median: at(0.5),
        p90: at(0.9),
        max: at(1),
      },
      coverage,
    };
  }

  /**
   * Recompute every Step 6 aggregate from a list of readings.
   *
   * Extracted from processStep6 for the same reason as its Step 5 counterpart: repairing a
   * single module must produce the same totals, summaries and validation verdict a full
   * generation would, with no LLM call. Without it, filling one gap would leave the counts
   * and compliance report describing the reading list as it was before.
   */
  buildStep6Summary(
    generated: any[],
    modules: any[],
    extras: { failedModules?: any[]; sources?: any[] } = {}
  ): any {
    // A reading the model left unlinked takes the outcomes of the source it cites; without a
    // linked outcome it reaches no lesson (see readingCoverage.inheritOutcomeLinks).
    const readings = inheritOutcomeLinks(generated, extras.sources || [], modules);
    const moduleReadings: Record<string, any[]> = {};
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
    const coreCount = readings.filter((r: any) => r.category === 'core').length;
    const supplementaryCount = readings.filter((r: any) => r.category === 'supplementary').length;
    const totalCoreMinutes = readings
      .filter((r: any) => r.category === 'core')
      .reduce((sum: number, r: any) => sum + (r.estimatedReadingMinutes || 0), 0);
    const totalSuppMinutes = readings
      .filter((r: any) => r.category === 'supplementary')
      .reduce((sum: number, r: any) => sum + (r.estimatedReadingMinutes || 0), 0);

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

  /**
   * Generate reading lists for modules that have none, and nothing else.
   *
   * A module whose generation failed used to be lost silently, and the only remedy was to
   * regenerate the whole step - rewriting 45 good reading lists to recover one, at the cost
   * of a full run. This fills just the gaps and leaves everything else untouched.
   */
  async generateMissingStep6Modules(workflowId: string): Promise<{
    repaired: string[];
    stillMissing: string[];
  }> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step6) {
      throw new Error('Step 6 has not been generated for this workflow');
    }

    const modules = (workflow.step4 as any)?.modules || [];
    const existing = ((workflow.step6 as any).readings || []) as any[];
    const covered = new Set(existing.map((r) => r.moduleId).filter(Boolean));
    const missing = modules.filter((m: any) => !covered.has(m.id));

    if (missing.length === 0) {
      return { repaired: [], stillMissing: [] };
    }

    loggingService.info('Step 6: filling gaps for modules with no readings', {
      workflowId,
      modules: missing.map((m: any) => m.id),
    });

    const sources = ((workflow.step5 as any)?.sources || []) as any[];
    const programTitle = (workflow.step1 as any)?.programTitle || 'Program';
    const framing = programmeFraming(workflow.step1);

    const repaired: string[] = [];
    const stillMissing: any[] = [];
    const added: any[] = [];

    for (const mod of missing) {
      const modSources = sources.filter((s) => s.moduleId === mod.id);
      if (!modSources.length) {
        stillMissing.push({
          moduleId: mod.id,
          moduleTitle: mod.title,
          message: 'Step 5 found no sources for this module, so no reading list can be built',
        });
        continue;
      }
      try {
        const result = await this.generateReadingsForModule({
          moduleId: mod.id,
          moduleTitle: mod.title,
          independentHours: mod.selfStudyHours || mod.independentHours || 0,
          budget: readingBudgetFor(mod),
          topics: (mod.topics || [])
            .map((t: any) => (typeof t === 'string' ? t : t?.title || ''))
            .filter(Boolean),
          mlos: (mod.mlos || []).map((mlo: any) => ({ id: mlo.id, statement: mlo.statement })),
          sources: modSources,
          programTitle,
          framingPhrase: framing.phrase,
          levelLine: framing.level
            ? `EQF level ${framing.level} (${framing.typeLabel})`
            : `${framing.typeLabel}; level not recorded`,
          moduleContext: moduleContextBlock(workflow, mod),
        });
        added.push(...(result.readings || []));
        repaired.push(mod.id);
      } catch (error) {
        stillMissing.push({
          moduleId: mod.id,
          moduleTitle: mod.title,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }

    const previous = ((workflow.step6 as any).failedModules || []) as any[];
    const remaining = [
      ...previous.filter((f: any) => !repaired.includes(f.moduleId)),
      ...stillMissing.filter((f: any) => !previous.some((p: any) => p.moduleId === f.moduleId)),
    ];

    this.rebuildStep6InPlace(workflow, [...existing, ...added], remaining);
    await workflow.save();

    loggingService.info('Step 6: gap fill complete', {
      workflowId,
      repaired,
      stillMissing: stillMissing.map((f) => f.moduleId),
    });
    return { repaired, stillMissing: stillMissing.map((f) => f.moduleId) };
  }

  /**
   * Rebuild the Step 6 summary from the given readings. Everything the rebuild does not produce
   * is kept: the approval and anything added later (as rebuildStep5InPlace does).
   */
  rebuildStep6InPlace(workflow: ICurriculumWorkflow, readings: any[], failedModules: any[]): void {
    const previous = (workflow.step6 || {}) as any;
    workflow.step6 = {
      ...previous,
      ...this.buildStep6Summary(readings, (workflow.step4 as any)?.modules || [], {
        failedModules,
        sources: (workflow.step5 as any)?.sources || [],
      }),
    };
    workflow.markModified('step6');
  }

  /**
   * Link the stored readings that claim no outcome to the outcomes of the sources they cite
   * (readingCoverage.inheritOutcomeLinks). A dry run unless `dryRun` is false; links already
   * present are never changed, so running it twice changes nothing the second time.
   */
  async linkStep6Readings(workflowId: string, { dryRun = true }: { dryRun?: boolean } = {}) {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    const step6 = workflow?.step6 as any;
    if (!workflow || !Array.isArray(step6?.readings)) {
      throw new Error('Workflow or Step 6 readings not found');
    }
    const before = step6.readings as any[];
    const modules = ((workflow.step4 as any)?.modules || []) as any[];
    const after = inheritOutcomeLinks(before, (workflow.step5 as any)?.sources || [], modules);
    const count = (rs: any[], category: string) =>
      unlinkedReadings(rs.filter((r) => r.category === category)).length;
    const codeOf = new Map(modules.map((m) => [m.id, m.code || m.id]));
    const stillUnlinked = unlinkedReadings(after) as any[];

    if (!dryRun) {
      this.rebuildStep6InPlace(workflow, before, step6.failedModules || []);
      await workflow.save();
    }
    return {
      dryRun,
      readings: before.length,
      linked: after.filter((r: any, i: number) => r !== before[i]).length,
      unlinkedBefore: {
        core: count(before, 'core'),
        supplementary: count(before, 'supplementary'),
      },
      unlinkedAfter: { core: count(after, 'core'), supplementary: count(after, 'supplementary') },
      stillUnlinked: stillUnlinked.map((r) => ({
        module: codeOf.get(r.moduleId) || r.moduleId,
        category: r.category,
        title: r.title,
      })),
    };
  }

  async processStep6(workflowId: string): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step5) {
      throw new Error('Workflow not found or Step 5 not complete');
    }

    const sources = workflow.step5?.sources || [];
    const modules = workflow.step4?.modules || [];

    loggingService.info('Processing Step 6: Reading Lists', {
      workflowId,
      sourcesCount: sources.length,
      modulesCount: modules.length,
      sourcesSample: sources.slice(0, 3).map((s: any) => ({ id: s.id, title: s.title })),
    });

    // If no sources, we can't generate readings - use fallback
    if (sources.length === 0) {
      loggingService.warn('Step 6: No sources available - generating placeholder readings');
    }

    const readingContent = await this.generateStep6Content(workflow);

    loggingService.info('Step 6: Generation complete', {
      readingsCount: readingContent.readings?.length || 0,
      hasFallback: !!readingContent._fallback,
      hasDebugError: !!readingContent._debugError,
    });

    // Process readings
    const readings = readingContent.readings || [];
    // An empty result is a failure, not a finished step: saved, it showed as complete with an
    // empty reading list (the 21 September review, 5.6 and criterion 11).
    refuseEmpty(readings.length, 6, 'reading list');
    // modules already declared above

    // Organize readings by module
    workflow.step6 = this.buildStep6Summary(readings, modules, {
      failedModules: readingContent.failedModules || [],
      sources,
    });

    recordStepGenerated(workflow, 6);

    await workflow.save();

    const step6Summary = workflow.step6 as any;
    loggingService.info('Step 6 processed', {
      workflowId,
      totalReadings: readings.length,
      coreCount: step6Summary.coreCount,
      supplementaryCount: step6Summary.supplementaryCount,
      isValid: step6Summary.isValid,
      failedModules: (step6Summary.failedModules || []).length,
    });

    return workflow;
  }

  /**
   * Process Step 7: Auto-Gradable Assessments (MCQ-First)
   * Per workflow v2.2: Create comprehensive auto-gradable MCQ banks,
   * module quizzes, and final exam blueprint
   */
  /**
   * Process Step 7: Comprehensive Assessment Generation
   * Uses Assessment Generator Contract with chunked generation to avoid timeouts
   */
  /**
   * Regenerate Step 7 formative assessments for named modules only.
   *
   * Two situations need this. When a module's outcomes are edited, its assessments are
   * measuring something the curriculum no longer claims and must be rewritten — but a full
   * Step 7 run is roughly an hour of sequential generation across the whole programme, so
   * rewriting one module should not cost that. And because Step 7 runs over a browser
   * connection rather than a durable job, runs are routinely cut short; this fills in the
   * modules that were never reached without discarding the ones that succeeded.
   *
   * Existing assessments for the named modules are replaced, not appended to.
   */
  /**
   * Recompute everything Step 7 derives from its own stored content.
   *
   * Weightings, the Bloom report and the validation flags are all functions of the
   * assessments already in the document — no model call is involved — but they were only
   * ever written at the end of a generation run. When a run persisted its modules and then
   * failed on the final save (a MongoDB connection refused mid-write, in the case that
   * prompted this), the content was correct and every derived field was left describing the
   * previous state: four assessments with no weighting at all, and `weightsSum100` still
   * reporting true over them.
   *
   * Separated so the arithmetic can be repaired on its own, rather than by regenerating
   * content that is already right.
   */
  async recomputeStep7Derived(workflow: ICurriculumWorkflow): Promise<{
    weightsSum100: boolean;
    bloomFloorMet: boolean;
    assessments: number;
    formativeGaps: number;
  }> {
    const step7 = workflow.step7 as any;
    if (!step7) throw new Error('Step 7 has no data to recompute');

    const all = step7.formativeAssessments || [];
    const summatives = step7.summativeAssessments || [];
    const weightages = step7.userPreferences?.weightages;

    const totals = applyAssessmentWeightings(all, summatives);

    const { auditProgrammeBloom, formativeShortfalls } = await import(
      './assessmentGeneratorService'
    );
    const bloomReport = auditProgrammeBloom(all, ((workflow.step4 as any)?.modules || []) as any[]);
    step7.bloomReport = bloomReport;

    const formativeGaps = formativeShortfalls(
      all,
      ((workflow.step4 as any)?.modules || []) as any[],
      Number(step7.userPreferences?.formativePerModule) || 0
    );

    const sampleQuestions = step7.sampleQuestions || {};
    step7.validation = step7Validation({
      formatives: all,
      summatives,
      sampleQuestionCount: ['mcq', 'sjt', 'caseQuestions', 'essayPrompts', 'practicalTasks'].reduce(
        (n, kind) => n + (sampleQuestions[kind]?.length || 0),
        0
      ),
      mcqSampleCount: sampleQuestions.mcq?.length || 0,
      ploIds: ((workflow.step3?.outcomes || []) as any[]).map((plo) => plo.id || plo.code),
      moduleIds: ((workflow.step4 as any)?.modules || []).map((m: any) => m.id),
      modules: (workflow.step4 as any)?.modules || [],
      weightingsComplete: weightingsAreComplete(totals),
      bloomFloorMet: bloomReport.floorMet,
      formativeGapCount: formativeGaps.length,
    });
    const { weightsSum100 } = step7.validation;
    step7.formativeGaps = formativeGaps;

    workflow.markModified('step7.formativeAssessments');
    workflow.markModified('step7');
    await workflow.save();

    loggingService.info('Step 7 derived fields recomputed', {
      workflowId: String(workflow._id),
      assessments: all.length,
      weightsSum100,
      bloomFloorMet: bloomReport.floorMet,
    });

    return {
      weightsSum100,
      bloomFloorMet: bloomReport.floorMet,
      assessments: all.length,
      formativeGaps: formativeGaps.length,
    };
  }

  async regenerateStep7Modules(
    workflowId: string,
    moduleIds: string[]
  ): Promise<{ regenerated: string[]; failed: { moduleId: string; message: string }[] }> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step7) {
      throw new Error('Step 7 has not been generated for this workflow');
    }
    const preferences = (workflow.step7 as any).userPreferences;
    if (!preferences) {
      throw new Error('Step 7 has no stored assessment preferences to regenerate against');
    }

    const { assessmentGeneratorService } = await import('./assessmentGeneratorService');

    // Persist after every module rather than once at the end. Generating a dozen modules
    // takes long enough that a restart or a dropped connection in the middle is normal, and
    // a single save at the end throws away everything that succeeded.
    const persistModule = async (moduleId: string, generated: any[]): Promise<void> => {
      const fresh = await CurriculumWorkflow.findById(workflowId);
      if (!fresh || !fresh.step7) return;
      const existing = ((fresh.step7 as any).formativeAssessments || []).filter(
        (f: any) => f.moduleId !== moduleId
      );
      (fresh.step7 as any).formativeAssessments = [...existing, ...generated];
      fresh.markModified('step7');
      await fresh.save();
      loggingService.info('Step 7: module assessments saved', {
        workflowId,
        moduleId,
        count: generated.length,
      });
    };

    const { formatives, failed } = await assessmentGeneratorService.generateFormativesForModules(
      workflow,
      preferences,
      moduleIds,
      persistModule
    );

    // Re-read: the per-module saves above are the source of truth now.
    const latest = await CurriculumWorkflow.findById(workflowId);
    if (latest?.step7) {
      (workflow.step7 as any).formativeAssessments =
        (latest.step7 as any).formativeAssessments || [];
    }
    // Record any outcome that promises an artefact the assessments do not collect, so an
    // unassessable outcome is visible on the document rather than only findable by reading
    // every brief.
    const { uncollectedArtefacts } = await import('./assessmentGeneratorService');
    const artefactGaps: string[] = [];
    for (const moduleId of moduleIds) {
      const module = ((workflow.step4 as any)?.modules || []).find((m: any) => m.id === moduleId);
      const forModule = formatives.filter((f: any) => f.moduleId === moduleId);
      if (!module || forModule.length === 0) continue;
      const missing = uncollectedArtefacts(module, forModule as any);
      if (missing.length > 0) {
        artefactGaps.push(
          `"${module.title}" has outcomes requiring a ${missing.join(' and a ')}, but no assessment collects one.`
        );
      }
    }
    if (artefactGaps.length > 0) {
      loggingService.warn('Step 7: outcomes promising an artefact that is never collected', {
        workflowId,
        gaps: artefactGaps,
      });
      (workflow.step7 as any).artefactGaps = [
        ...(((workflow.step7 as any).artefactGaps || []) as string[]).filter(
          (g) => !moduleIds.some((id) => g.includes(id))
        ),
        ...artefactGaps,
      ];
    }

    const regenerated = [...new Set(formatives.map((f: any) => f.moduleId))];

    await this.recomputeStep7Derived(workflow);

    loggingService.info('Step 7 formatives regenerated for named modules', {
      workflowId,
      regenerated,
      failed: failed.map((f) => f.moduleId),
    });
    return { regenerated, failed };
  }

  async processStep7(
    workflowId: string,
    userPreferences: {
      assessmentStructure: string;
      assessmentBalance: string;
      certificationStyles: string[];
      academicTypes: string[];
      summativeFormat: string;
      userDefinedSummativeDescription?: string;
      formativeTypesPerUnit: string[];
      formativePerModule: number;
      weightages: {
        formative?: number;
        summative?: number;
        mcqComponents?: number;
        writtenComponents?: number;
        practicalComponents?: number;
        projectCapstone?: number;
      };
      assessmentMappingStrategy: string;
      higherOrderPloPolicy: string;
      higherOrderPloRules?: string;
      useRealWorldScenarios: boolean;
      alignToWorkplacePerformance: boolean;
      integratedRealWorldSummative: boolean;
      generateSampleQuestions: boolean;
    },
    onProgress?: (pct: number) => void
  ): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step6) {
      throw new Error('Workflow not found or Step 6 not complete');
    }

    loggingService.info('Processing Step 7: Comprehensive Assessment Generation', {
      workflowId,
      structure: userPreferences.assessmentStructure,
      formativePerModule: userPreferences.formativePerModule,
    });

    // Import and use the assessment generator service
    const { assessmentGeneratorService } = await import('./assessmentGeneratorService');

    // Checked between model calls: the author can stop the run, and it stops itself when it
    // has taken twice as long as a programme of this size should (services/stepStop).
    const processingStartedAt = Date.now();
    const limitMinutes = step7TimeLimitMinutes(
      ((workflow.step4 as any)?.modules || []).length,
      Number(userPreferences.formativePerModule) || 1,
      config.openai.step7ModuleConcurrency
    );
    const checkpoint = async () => {
      // A failed read must not fail the module it sits in front of; the time limit still holds.
      let progress: any;
      try {
        const current: any = await CurriculumWorkflow.findById(workflowId, {
          stepProgress: { $elemMatch: { step: 7 } },
        }).lean();
        progress = current?.stepProgress?.[0];
      } catch (error) {
        loggingService.warn('Step 7: could not read a stop request; carrying on', {
          workflowId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      const reason = stopReason({
        step: 7,
        now: Date.now(),
        processingStartedAt,
        limitMinutes,
        runQueuedAt: progress?.runStartedAt,
        stopRequestedAt: progress?.stopRequestedAt,
      });
      if (reason) throw new StepStopped(reason);
    };

    // Generate assessments using chunked strategy
    const assessmentResponse = await assessmentGeneratorService.generateAssessments(
      workflow,
      userPreferences as any, // Type assertion for compatibility
      (progress) => {
        loggingService.info('Assessment Generation Progress', {
          workflowId,
          stage: progress.stage,
          currentModule: progress.currentModule,
          completedSteps: progress.completedSteps,
          totalSteps: progress.totalSteps,
        });
        // The job's percentage, which the page shows: it sat at 0 until the step finished.
        const pct = step7Percent(progress);
        if (pct !== null) onProgress?.(pct);
      },
      checkpoint
    );

    refuseEmpty(assessmentResponse.formativeAssessments.length, 7, 'assessments');

    // Validation
    const totalSampleQuestions =
      assessmentResponse.sampleQuestions.mcq.length +
      assessmentResponse.sampleQuestions.sjt.length +
      assessmentResponse.sampleQuestions.caseQuestions.length +
      assessmentResponse.sampleQuestions.essayPrompts.length +
      assessmentResponse.sampleQuestions.practicalTasks.length;

    // Assign each assessment its percentage weighting from the author's own
    // formative/summative split, then report whether every module sums to 100%.
    //
    // The previous check only inspected the internal component weights of summative
    // assessments, so with no summatives generated it was vacuously true, and it never
    // asked the question that matters: does this module's assessment add up to a whole
    // module mark? Percentages are computed rather than requested — a model told to make
    // numbers sum to 100 nearly does, inconsistently, and exactness is the one property
    // an awarding body checks.
    const weightingTotals = applyAssessmentWeightings(
      assessmentResponse.formativeAssessments as any[],
      assessmentResponse.summativeAssessments as any[]
    );

    const { assessmentGeneratorService: generator } = await import('./assessmentGeneratorService');
    const failedModules = [...generator.failedModules];
    if (failedModules.length > 0) {
      loggingService.error('Step 7: modules with no assessments', {
        workflowId,
        count: failedModules.length,
        modules: failedModules.map((f) => f.moduleId),
      });
    }

    // Whether the assessments actually work at the level their outcomes are written at.
    // Until this existed the Bloom floor was an instruction in a prompt and nothing more:
    // the taxonomy order was consulted in exactly one place in the whole backend, to pick a
    // format, and the author found the gap by reading the exported document.
    const { auditProgrammeBloom, formativeShortfalls } = await import(
      './assessmentGeneratorService'
    );
    const bloomReport = auditProgrammeBloom(
      assessmentResponse.formativeAssessments as any[],
      ((workflow.step4 as any)?.modules || []) as any[]
    );
    const formativeGaps = formativeShortfalls(
      assessmentResponse.formativeAssessments as any[],
      ((workflow.step4 as any)?.modules || []) as any[],
      Number(userPreferences.formativePerModule) || 0
    );
    if (formativeGaps.length > 0) {
      loggingService.warn('Step 7: modules with fewer formative activities than configured', {
        workflowId,
        gaps: formativeGaps,
      });
    }
    if (!bloomReport.floorMet) {
      loggingService.warn('Step 7: assessments below the Bloom level of their outcomes', {
        workflowId,
        shortfalls: bloomReport.shortfalls.length,
        questionsBelowFloor: bloomReport.questionsBelowFloor,
      });
    }

    // A summative whose own components do not add up is a defect too: see step7Validation.
    const validation = step7Validation({
      formatives: assessmentResponse.formativeAssessments as any[],
      summatives: assessmentResponse.summativeAssessments as any[],
      sampleQuestionCount: totalSampleQuestions,
      mcqSampleCount: assessmentResponse.sampleQuestions.mcq.length,
      ploIds: ((workflow.step3?.outcomes || []) as any[]).map((plo) => plo.id || plo.code),
      moduleIds: ((workflow.step4 as any)?.modules || []).map((m: any) => m.id),
      modules: (workflow.step4 as any)?.modules || [],
      weightingsComplete: weightingsAreComplete(weightingTotals),
      bloomFloorMet: bloomReport.floorMet,
      formativeGapCount: formativeGaps.length,
    });

    // Store in workflow
    workflow.step7 = {
      userPreferences: userPreferences as any,
      failedModules,
      sampleFailures: [...generator.sampleFailures],
      formativeAssessments: assessmentResponse.formativeAssessments as any,
      summativeAssessments: assessmentResponse.summativeAssessments as any,
      sampleQuestions: assessmentResponse.sampleQuestions as any,
      lmsPackages: assessmentResponse.lmsPackages,
      validation,
      bloomReport,
      generatedAt: new Date(),
    };

    recordStepGenerated(workflow, 7);

    await workflow.save();

    loggingService.info('Step 7 processed successfully', {
      workflowId,
      formativeCount: assessmentResponse.formativeAssessments.length,
      summativeCount: assessmentResponse.summativeAssessments.length,
      totalSampleQuestions,
      validationPassed: step7Passed(validation),
    });

    return workflow;
  }

  /**
   * Process Step 7 with Streaming (Incremental Database Saves)
   * Saves results to database after each batch and sends callbacks
   */
  async processStep7Streaming(
    workflowId: string,
    userPreferences: any,
    progressCallback?: (progress: any) => void,
    dataCallback?: (data: any) => void
  ): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step6) {
      throw new Error('Workflow not found or Step 6 not complete');
    }

    loggingService.info('[Step 7 Stream] Starting streaming generation', { workflowId });

    // Initialize step7 with empty arrays
    workflow.step7 = {
      userPreferences: userPreferences as any,
      formativeAssessments: [],
      summativeAssessments: [],
      sampleQuestions: {
        mcq: [],
        sjt: [],
        caseQuestions: [],
        essayPrompts: [],
        practicalTasks: [],
      },
      lmsPackages: {},
      validation: {
        allFormativesMapped: false,
        allSummativesMapped: false,
        weightsSum100: false,
        sufficientSampleQuestions: false,
        plosCovered: false,
      },
      generatedAt: new Date(),
    };
    await workflow.save();

    const { assessmentGeneratorService } = await import('./assessmentGeneratorService');

    // Save queue to prevent parallel saves
    let saveInProgress = false;
    const saveQueue: Array<() => void> = [];

    const queueSave = async (): Promise<void> => {
      return new Promise((resolve, reject) => {
        const executeSave = async () => {
          try {
            await workflow.save();
            loggingService.info('[Step 7 Stream] Save completed', {
              formatives: workflow.step7?.formativeAssessments?.length || 0,
              summatives: workflow.step7?.summativeAssessments?.length || 0,
            });
          } catch (err) {
            loggingService.error('[Step 7 Stream] Save FAILED - this is a critical error!', {
              error: err,
              formatives: workflow.step7?.formativeAssessments?.length || 0,
              summatives: workflow.step7?.summativeAssessments?.length || 0,
            });
            // Don't reject - we want to continue generation even if save fails
          } finally {
            saveInProgress = false;

            // Process next save in queue
            const nextSave = saveQueue.shift();
            if (nextSave) {
              saveInProgress = true;
              nextSave();
            }
          }
        };

        if (saveInProgress) {
          // Queue this save and wait
          saveQueue.push(() => {
            executeSave().then(resolve);
          });
        } else {
          // Execute immediately
          saveInProgress = true;
          executeSave().then(resolve);
        }
      });
    };

    // Create custom progress callback that also saves to DB
    const streamProgressCallback = async (progress: any) => {
      if (progressCallback) {
        progressCallback(progress);
      }

      // If we have new data from a completed stage, save it
      if (progress.data) {
        if (progress.stage === 'formative' && progress.data.formatives) {
          // Add formatives from this module
          const beforeCount = workflow.step7!.formativeAssessments.length;
          workflow.step7!.formativeAssessments.push(...progress.data.formatives);
          const afterCount = workflow.step7!.formativeAssessments.length;

          // CRITICAL: Mark as modified for Mongoose to detect nested array changes
          workflow.markModified('step7.formativeAssessments');
          workflow.markModified('step7');

          loggingService.info('[Step 7 Stream] BEFORE SAVE - formatives in memory', {
            moduleId: progress.currentModule,
            justAdded: progress.data.formatives.length,
            beforeCount,
            afterCount,
            workflowId: workflow._id.toString(),
          });

          await queueSave();

          loggingService.info('[Step 7 Stream] AFTER SAVE - queued save for formatives', {
            moduleId: progress.currentModule,
            totalNow: workflow.step7!.formativeAssessments.length,
          });

          // Send data update to frontend
          if (dataCallback) {
            dataCallback({
              type: 'formative_batch',
              moduleId: progress.currentModule,
              formatives: progress.data.formatives,
              totalCount: workflow.step7!.formativeAssessments.length,
            });
          }
        } else if (progress.stage === 'summative' && progress.data.summatives) {
          // Add summatives
          workflow.step7!.summativeAssessments.push(...progress.data.summatives);

          // CRITICAL: Mark as modified for Mongoose
          workflow.markModified('step7.summativeAssessments');
          workflow.markModified('step7');

          await queueSave();
          loggingService.info('[Step 7 Stream] Queued save for summatives', {
            count: progress.data.summatives.length,
          });

          if (dataCallback) {
            dataCallback({
              type: 'summative_batch',
              summatives: progress.data.summatives,
              totalCount: workflow.step7!.summativeAssessments.length,
            });
          }
        } else if (progress.stage === 'samples' && progress.data.samples) {
          // Add samples
          const sampleType = progress.data.sampleType;
          if (sampleType === 'mcq') {
            workflow.step7!.sampleQuestions.mcq = progress.data.samples;
          } else if (sampleType === 'sjt') {
            workflow.step7!.sampleQuestions.sjt = progress.data.samples;
          } else if (sampleType === 'case' || sampleType === 'caseQuestions') {
            workflow.step7!.sampleQuestions.caseQuestions = progress.data.samples;
          } else if (sampleType === 'essay' || sampleType === 'essayPrompts') {
            workflow.step7!.sampleQuestions.essayPrompts = progress.data.samples;
          } else if (sampleType === 'practical' || sampleType === 'practicalTasks') {
            workflow.step7!.sampleQuestions.practicalTasks = progress.data.samples;
          }

          // CRITICAL: Mark as modified for Mongoose
          workflow.markModified('step7.sampleQuestions');
          workflow.markModified('step7');

          await queueSave();
          loggingService.info('[Step 7 Stream] Queued save for samples', {
            type: sampleType,
            count: progress.data.samples.length,
          });

          if (dataCallback) {
            dataCallback({
              type: 'sample_batch',
              sampleType,
              samples: progress.data.samples,
            });
          }
        } else if (progress.stage === 'lms' && progress.data.lmsPackages) {
          // Add LMS packages
          workflow.step7!.lmsPackages = progress.data.lmsPackages;
          await queueSave();
          loggingService.info('[Step 7 Stream] Queued save for LMS packages');

          if (dataCallback) {
            dataCallback({
              type: 'lms_batch',
              lmsPackages: progress.data.lmsPackages,
            });
          }
        }
      }
    };

    // Generate assessments with streaming callback
    const assessmentResponse = await assessmentGeneratorService.generateAssessments(
      workflow,
      userPreferences as any,
      streamProgressCallback
    );

    // DO NOT overwrite incremental saves - they're already in workflow.step7!
    // The streamProgressCallback already added all data incrementally
    // Just add LMS packages which aren't streamed incrementally
    workflow.step7!.lmsPackages = assessmentResponse.lmsPackages;

    loggingService.info('[Step 7 Stream] Using incremental saves (not overwriting)', {
      formatives: workflow.step7!.formativeAssessments.length,
      summatives: workflow.step7!.summativeAssessments.length,
    });

    loggingService.info('[Step 7 Stream] Final data counts', {
      formatives: workflow.step7!.formativeAssessments.length,
      summatives: workflow.step7!.summativeAssessments.length,
      mcq: workflow.step7!.sampleQuestions.mcq.length,
      sjt: workflow.step7!.sampleQuestions.sjt.length,
      cases: workflow.step7!.sampleQuestions.caseQuestions.length,
      essays: workflow.step7!.sampleQuestions.essayPrompts.length,
      practicals: workflow.step7!.sampleQuestions.practicalTasks.length,
    });

    // Final validation using workflow.step7 data (not assessmentResponse)
    const totalSampleQuestions =
      (workflow.step7!.sampleQuestions.mcq?.length || 0) +
      (workflow.step7!.sampleQuestions.sjt?.length || 0) +
      (workflow.step7!.sampleQuestions.caseQuestions?.length || 0) +
      (workflow.step7!.sampleQuestions.essayPrompts?.length || 0) +
      (workflow.step7!.sampleQuestions.practicalTasks?.length || 0);

    // This path never assigned weightings: it started weightsSum100 as true and only looked at
    // summative components, so with no summatives it passed with every weighting unset.
    const weightingTotals = applyAssessmentWeightings(
      workflow.step7!.formativeAssessments as any[],
      workflow.step7!.summativeAssessments as any[]
    );
    workflow.markModified('step7.formativeAssessments');
    workflow.markModified('step7.summativeAssessments');

    const { assessmentGeneratorService: generator } = await import('./assessmentGeneratorService');
    const failedModules = [...generator.failedModules];
    if (failedModules.length > 0) {
      loggingService.error('Step 7: modules with no assessments', {
        workflowId,
        count: failedModules.length,
        modules: failedModules.map((f) => f.moduleId),
      });
    }

    // Whether the assessments actually work at the level their outcomes are written at.
    // Until this existed the Bloom floor was an instruction in a prompt and nothing more:
    // the taxonomy order was consulted in exactly one place in the whole backend, to pick a
    // format, and the author found the gap by reading the exported document.
    const { auditProgrammeBloom, formativeShortfalls } = await import(
      './assessmentGeneratorService'
    );
    const bloomReport = auditProgrammeBloom(
      assessmentResponse.formativeAssessments as any[],
      ((workflow.step4 as any)?.modules || []) as any[]
    );
    const formativeGaps = formativeShortfalls(
      assessmentResponse.formativeAssessments as any[],
      ((workflow.step4 as any)?.modules || []) as any[],
      Number(userPreferences.formativePerModule) || 0
    );
    if (formativeGaps.length > 0) {
      loggingService.warn('Step 7: modules with fewer formative activities than configured', {
        workflowId,
        gaps: formativeGaps,
      });
    }
    if (!bloomReport.floorMet) {
      loggingService.warn('Step 7: assessments below the Bloom level of their outcomes', {
        workflowId,
        shortfalls: bloomReport.shortfalls.length,
        questionsBelowFloor: bloomReport.questionsBelowFloor,
      });
    }

    const validation = step7Validation({
      formatives: workflow.step7!.formativeAssessments as any[],
      summatives: workflow.step7!.summativeAssessments as any[],
      sampleQuestionCount: totalSampleQuestions,
      mcqSampleCount: workflow.step7!.sampleQuestions.mcq?.length || 0,
      ploIds: ((workflow.step3?.outcomes || []) as any[]).map((plo) => plo.id || plo.code),
      moduleIds: ((workflow.step4 as any)?.modules || []).map((m: any) => m.id),
      modules: (workflow.step4 as any)?.modules || [],
      weightingsComplete: weightingsAreComplete(weightingTotals),
      bloomFloorMet: bloomReport.floorMet,
      formativeGapCount: formativeGaps.length,
    });

    // Update validation
    workflow.step7!.validation = validation;
    (workflow.step7 as any).bloomReport = bloomReport;
    (workflow.step7 as any).sampleFailures = [...generator.sampleFailures];
    recordStepGenerated(workflow, 7);

    // Use queued save for final save to prevent parallel save errors
    loggingService.info('[Step 7 Stream] BEFORE FINAL SAVE - data in memory', {
      formatives: workflow.step7?.formativeAssessments?.length || 0,
      summatives: workflow.step7?.summativeAssessments?.length || 0,
    });

    // CRITICAL: Mark step7 as modified before final save
    workflow.markModified('step7');

    await queueSave();

    loggingService.info('[Step 7 Stream] AFTER FINAL SAVE - checking what was saved', {
      formatives: workflow.step7?.formativeAssessments?.length || 0,
      summatives: workflow.step7?.summativeAssessments?.length || 0,
    });

    // Verify data persisted - refetch from DB
    const verifyWorkflow = await CurriculumWorkflow.findById(workflowId);
    loggingService.info('[Step 7 Stream] DATABASE VERIFICATION', {
      workflowId,
      foundInDb: !!verifyWorkflow,
      step7Exists: !!verifyWorkflow?.step7,
      formativesInDb: verifyWorkflow?.step7?.formativeAssessments?.length || 0,
      summativesInDb: verifyWorkflow?.step7?.summativeAssessments?.length || 0,
      currentStep: verifyWorkflow?.currentStep,
      status: verifyWorkflow?.status,
    });

    if (
      (verifyWorkflow?.step7?.formativeAssessments?.length || 0) === 0 &&
      (verifyWorkflow?.step7?.summativeAssessments?.length || 0) === 0
    ) {
      loggingService.error('[Step 7 Stream] ⚠️ CRITICAL: Data was LOST after save!', {
        inMemory: workflow.step7?.formativeAssessments?.length || 0,
        inDatabase: verifyWorkflow?.step7?.formativeAssessments?.length || 0,
      });
    }

    loggingService.info('[Step 7 Stream] Streaming generation complete');

    return workflow;
  }

  /**
   * Process Step 8: Case Studies (Practice, Discussion, or Assessment-Ready)
   * Per workflow v2.2: Generate realistic, industry-relevant scenarios with
   * assessment hooks (NOT assessment questions)
   */
  async processStep8(
    workflowId: string,
    onProgress?: (pct: number) => void
  ): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step7) {
      throw new Error('Workflow not found or Step 7 not complete');
    }

    loggingService.info('Processing Step 8: Case Studies', { workflowId });

    const caseStudyContent = await this.generateStep8Content(workflow, onProgress);

    // Process case studies
    const caseStudies = caseStudyContent.caseStudies || [];
    const debugInfo = caseStudyContent._debugInfo;
    const debugError = caseStudyContent._debugError;

    // Log debug info if case studies are empty
    if (caseStudies.length === 0) {
      loggingService.warn('Step 8: No case studies generated', {
        debugInfo,
        debugError,
        workflowId,
      });
    }
    // Saved, an empty result showed as complete and was later reported as integrated (the 21
    // September review, 5.8). A programme that needs no case studies says so at approval.
    refuseEmpty(caseStudies.length, 8, 'case studies');
    const modules = workflow.step4?.modules || [];

    // Calculate word counts
    for (const cs of caseStudies) {
      cs.wordCount = (cs.scenario || '').split(/\s+/).length;
    }

    // Organize by module
    const moduleCoverage: Record<string, any[]> = {};
    for (const cs of caseStudies) {
      const modId = cs.moduleId || 'unassigned';
      if (!moduleCoverage[modId]) moduleCoverage[modId] = [];
      moduleCoverage[modId].push(cs);
    }

    // Organize by type
    const casesByType: Record<string, any[]> = {
      practice: [],
      discussion: [],
      assessment_ready: [],
    };
    for (const cs of caseStudies) {
      const type = cs.caseType || 'assessment_ready';
      if (!casesByType[type]) casesByType[type] = [];
      casesByType[type].push(cs);
    }

    // Counts
    const practiceCount = casesByType.practice?.length || 0;
    const discussionCount = casesByType.discussion?.length || 0;
    const assessmentReadyCount = casesByType.assessment_ready?.length || 0;

    // Validation report per workflow v2.2
    // Cases citing UK law while set elsewhere. The prompt forbids this by name and the model
    // still does it, so it is measured and reported rather than assumed away.
    const moduleOrder = new Map<string, number>(
      (modules || []).map((m: any, idx: number) => [String(m?.id), idx])
    );
    const ukLawLeaks = ukLawInNonUkCases(caseStudies, scenarioProfileFor, (id: string) =>
      moduleOrder.has(id) ? (moduleOrder.get(id) as number) : -1
    );

    const modulesNeedingCases = (modules || []).map((m: any) => String(m?.id)).filter(Boolean);
    const modulesWithoutCases = modulesNeedingCases.filter(
      (id: string) => !moduleCoverage[id]?.length
    );
    const casesWithQuestions = casesWithAssessmentQuestions(caseStudies);
    const assessmentReadyCases: any[] = casesByType.assessment_ready || [];
    const difficultyChecks = caseDifficultyChecks(caseStudies, modules || []);
    const validationReport = {
      // Every other check below is `caseStudies.every(...)`, and `.every()` over an empty
      // array is true — so a run that produced nothing at all passed every one of them and
      // reported `isValid: true`. This is the check that cannot pass vacuously.
      hasCaseStudies: caseStudies.length > 0,
      // And whether the programme is actually covered. Case studies were generated for the
      // first four modules only, and a 46-module programme reported itself valid with four
      // of them served, because nothing compared the coverage against the module list.
      allModulesCovered: modulesNeedingCases.length > 0 && modulesWithoutCases.length === 0,
      // A scenario set in Milan citing the UK Bribery Act. The prompt forbids it by name and
      // the model does it anyway, so the outcome is measured rather than trusted.
      noUkLawOutsideUk: ukLawLeaks.length === 0,
      // Coverage alone hid a module holding one case where every other module had two: the
      // reviewer spotted it because the document jumped from one company straight to the next.
      allModulesHaveBothCases:
        modulesNeedingCases.length > 0 &&
        modulesNeedingCases.every((id: string) => (moduleCoverage[id]?.length || 0) >= 2),
      allMappedToModule: caseStudies.every(
        (cs: any) => cs.moduleId || cs.linkedModules?.length > 0
      ),
      allMappedToMLO: caseStudies.every((cs: any) => cs.linkedMLOs?.length > 0),
      // Each case against the length set for its level (caseStudySpec); cases written before the
      // level was recorded are held to the old 400-800 words.
      wordCountValid: caseStudies.every((cs: any) =>
        caseLengthValid(cs.wordCount, cs.targetWords || { min: 400, max: 800 })
      ),
      ethicsCompliant: caseStudies.every(
        (cs: any) => cs.ethicsCompliant !== false && cs.noPII !== false
      ),
      // With no assessment-ready cases there are no hooks to check, which is not the same as
      // complete hooks: reported as null (not applicable) instead of the `true` it used to be.
      hooksComplete:
        assessmentReadyCases.length > 0
          ? assessmentReadyCases.every(
              (cs: any) =>
                cs.assessmentHooks &&
                cs.assessmentHooks.keyFacts?.length >= 10 &&
                cs.assessmentHooks.misconceptions?.length >= 5 &&
                cs.assessmentHooks.decisionPoints?.length >= 3
            )
          : null,
      // Was the constant `true`. Measured on the case text: see caseStudyValidation.
      noAssessmentQuestions: casesWithQuestions.length === 0,
      // Level progression in the cases (services/caseDifficulty): difficulty never falls from
      // one module to the next, the final module's cases are among the hardest, and no module's
      // two cases share a topic or a near-identical title. Null where there is nothing to compare.
      caseDifficultyRising: difficultyChecks.difficultyRising,
      capstoneCaseHighest: difficultyChecks.capstoneCaseHighest,
      casesHaveDistinctTopics: difficultyChecks.casesHaveDistinctTopics,
    };

    const modulesWithOneCase = modulesNeedingCases.filter(
      (id: string) => (moduleCoverage[id]?.length || 0) === 1
    );

    const validationIssues: string[] = [];
    if (ukLawLeaks.length > 0) {
      validationIssues.push(
        `${ukLawLeaks.length} case(s) set outside the UK cite UK legislation: ${ukLawLeaks
          .slice(0, 5)
          .map((l) => `${l.organisation} (${l.markers.join(', ')})`)
          .join('; ')}${ukLawLeaks.length > 5 ? '…' : ''}`
      );
    }
    if (modulesWithOneCase.length > 0) {
      validationIssues.push(
        `${modulesWithOneCase.length} module(s) have only one case study instead of two: ${modulesWithOneCase.join(', ')}`
      );
    }
    if (!validationReport.hasCaseStudies)
      validationIssues.push('No case studies were generated for this programme');
    if (!validationReport.allModulesCovered)
      validationIssues.push(
        `${modulesWithoutCases.length} of ${modulesNeedingCases.length} modules have no case study: ${modulesWithoutCases.slice(0, 8).join(', ')}${modulesWithoutCases.length > 8 ? '…' : ''}`
      );
    if (!validationReport.allMappedToModule)
      validationIssues.push('Some cases not mapped to modules');
    if (!validationReport.allMappedToMLO) validationIssues.push('Some cases not mapped to MLOs');
    if (!validationReport.wordCountValid)
      validationIssues.push('Some cases are not the length set for their level');
    if (!validationReport.ethicsCompliant)
      validationIssues.push('Ethics compliance issues detected');
    if (validationReport.hooksComplete === false)
      validationIssues.push('Assessment-Ready cases missing complete hooks');
    validationIssues.push(...difficultyChecks.problems);
    if (casesWithQuestions.length > 0)
      validationIssues.push(
        `${casesWithQuestions.length} case(s) contain question-bank material (lettered options or an answer key), which belongs in assessments: ${casesWithQuestions.slice(0, 5).join('; ')}${casesWithQuestions.length > 5 ? '…' : ''}`
      );

    // `null` is a check that does not apply (no assessment-ready cases), not a failure.
    const isValid = Object.values(validationReport).every((v) => v === true || v === null);

    workflow.step8 = {
      stage: 'complete',
      proposals: [],
      selectedProposals: [],
      caseStudies,
      moduleCoverage,
      casesByType,
      totalCases: caseStudies.length,
      practiceCount,
      discussionCount,
      assessmentReadyCount,
      modulesWithoutCases,
      modulesWithOneCase,
      ukLawLeaks,
      validationReport,
      isValid,
      validationIssues,
      validatedAt: new Date(),
      // Include debug info if case studies are empty
      ...(caseStudies.length === 0 && debugInfo ? { _debugInfo: debugInfo } : {}),
      ...(caseStudies.length === 0 && debugError ? { _debugError: debugError } : {}),
    };

    recordStepGenerated(workflow, 8);

    await workflow.save();

    loggingService.info('Step 8 processed', {
      workflowId,
      totalCases: caseStudies.length,
      practiceCount,
      discussionCount,
      assessmentReadyCount,
      isValid,
    });

    return workflow;
  }

  /**
   * Process Step 9: Glossary (Auto-Generated, No SME Input)
   * Per workflow v2.2: Automatically create comprehensive terminology reference
   * by harvesting key terms from all curriculum content
   */
  async processStep9(workflowId: string): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step8) {
      throw new Error('Workflow not found or Step 8 not complete');
    }

    loggingService.info('Processing Step 9: Glossary (Auto-Generated)', { workflowId });

    const glossaryContent = await this.generateStep9Content(workflow);

    // Process terms
    const terms = glossaryContent.terms || [];
    refuseEmpty(terms.length, 9, 'glossary terms');
    const modules = workflow.step4?.modules || [];

    // Calculate word counts for definitions
    for (const term of terms) {
      term.wordCount = (term.definition || '').split(/\s+/).length;
    }

    // Organize by category
    const categories = [...new Set(terms.map((t: any) => t.category).filter(Boolean))];
    const termsByCategory: Record<string, any[]> = {};
    for (const term of terms) {
      const cat = term.category || 'General';
      if (!termsByCategory[cat]) termsByCategory[cat] = [];
      termsByCategory[cat].push(term);
    }

    // Build module term lists
    const moduleTermLists = modules.map((mod: any) => {
      const moduleTerms = terms.filter(
        (t: any) => t.sourceModules?.includes(mod.id) || t.sourceModules?.includes(mod.moduleCode)
      );
      return {
        moduleId: mod.id,
        moduleTitle: mod.title,
        terms: moduleTerms,
        termCount: moduleTerms.length,
      };
    });

    // Count acronyms
    const acronyms = terms.filter((t: any) => t.isAcronym);

    // Count assessment terms
    const assessmentTerms = terms.filter(
      (t: any) => t.usedInAssessment || t.priority === 'must_include'
    );

    // Calculate average definition length
    const avgDefLength =
      terms.length > 0
        ? Math.round(
            terms.reduce((sum: number, t: any) => sum + (t.wordCount || 0), 0) / terms.length
          )
        : 0;

    // Validation report per workflow v2.2. Three of these were constants ("Assumed") shown as
    // passed for every glossary; two are now measured, and the one with nothing independent
    // to measure against is reported as not checked. See glossaryValidation.
    const circular = circularDefinitions(terms);
    const usSpelt = usSpellings(terms);
    const validationReport = {
      // `.every()` below passes on an empty list, so an empty glossary passed everything.
      hasTerms: terms.length > 0,
      // The generator marks its own terms as assessment terms, so there is no independent
      // list to check them against: null (not checked), never a pass.
      allAssessmentTermsIncluded: null,
      definitionLengthValid: terms.every((t: any) => t.wordCount >= 20 && t.wordCount <= 40),
      noCircularDefinitions: circular.length === 0,
      allCrossReferencesValid: terms.every(
        (t: any) =>
          !t.relatedTerms?.length ||
          t.relatedTerms.every((rt: string) => terms.some((term: any) => term.term === rt))
      ),
      ukEnglishConsistent: usSpelt.length === 0,
      allTermsMappedToModule: terms.every((t: any) => t.sourceModules?.length > 0),
      noDuplicateEntries:
        new Set(terms.map((t: any) => t.term.toLowerCase())).size === terms.length,
    };

    const validationIssues: string[] = [];
    if (!validationReport.definitionLengthValid)
      validationIssues.push('Some definitions not within 20-40 words');
    if (!validationReport.allCrossReferencesValid)
      validationIssues.push('Some cross-references point to non-existent terms');
    if (!validationReport.allTermsMappedToModule)
      validationIssues.push('Some terms not mapped to any module');
    if (!validationReport.noDuplicateEntries)
      validationIssues.push('Duplicate term entries detected');
    if (!validationReport.hasTerms) validationIssues.push('No glossary terms were generated');
    if (circular.length > 0)
      validationIssues.push(
        `${circular.length} definition(s) are circular (they rest on their own term, or two entries define each other):${circular.slice(0, 5).join(', ')}${circular.length > 5 ? '…' : ''}`
      );
    if (usSpelt.length > 0)
      validationIssues.push(
        `${usSpelt.length} definition(s) use US spellings: ${usSpelt
          .slice(0, 5)
          .map((u) => `${u.term} (${u.words.join(', ')})`)
          .join('; ')}${usSpelt.length > 5 ? '…' : ''}`
      );

    // `null` is a check that was not run, which neither passes nor fails the glossary.
    const isValid = Object.values(validationReport).every((v) => v === true || v === null);

    // Determine program type and typical size
    const totalCredits = workflow.step1?.creditSystem?.totalCredits || 0;
    const programType = totalCredits >= 60 ? 'diploma' : 'certificate';
    const typicalSize = programType === 'diploma' ? '50-80 terms' : '30-50 terms';

    workflow.step9 = {
      terms,
      totalTerms: terms.length,
      categories,
      termsByCategory,
      moduleTermLists,
      acronyms,
      acronymCount: acronyms.length,
      assessmentTermsCount: assessmentTerms.length,
      essentialCompetencyTermsCount: terms.filter((t: any) =>
        t.sources?.includes('competency_framework')
      ).length,
      averageDefinitionLength: avgDefLength,
      crossReferencesDropped: glossaryContent.crossReferencesDropped || 0,
      textbookLibraryOn: !!glossaryContent.textbookLibraryOn,
      termsWithTextbookSource: glossaryContent.termsWithTextbookSource || 0,
      validationReport,
      isValid,
      validationIssues,
      generatedAt: new Date(),
      programType,
      typicalSize,
    };

    workflow.completedAt = new Date();
    recordStepGenerated(workflow, 9);

    await workflow.save();

    loggingService.info('Workflow completed', {
      workflowId,
      totalTerms: terms.length,
      isValid,
    });

    return workflow;
  }

  // ==========================================================================
  // STEP 10: LESSON PLANS & PPT GENERATION
  // ==========================================================================

  /**
   * Process Step 10: Lesson Plans & PPT Generation
   * Generate detailed lesson plans for each module using context from all previous 9 steps
   *
   * Requirements:
   * - 1.1: Enable Step 10 after Step 9 completion
   * - 1.2: Use context from all previous 9 steps
   *
   * @param workflowId - ID of the workflow to process
   * @returns Updated workflow with step10 data
   */
  async processStep10(workflowId: string): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step9) {
      throw new Error('Workflow not found or Step 9 not complete');
    }

    loggingService.info('Processing Step 10: Lesson Plans & PPT Generation', { workflowId });

    // Generate Step 10 content (lesson plans and PPTs)
    const step10Content = await this.generateStep10Content(workflow);

    // Store step10 data in workflow
    workflow.step10 = step10Content;

    // Update workflow status
    recordStepGenerated(workflow, 10);

    await workflow.save();

    loggingService.info('Step 10 processed', {
      workflowId,
      totalLessons: step10Content.summary.totalLessons,
      totalContactHours: step10Content.summary.totalContactHours,
      caseStudiesIncluded: step10Content.summary.caseStudiesIncluded,
      formativeChecksIncluded: step10Content.summary.formativeChecksIncluded,
    });

    return workflow;
  }

  /**
   * Process Step 10: Generate lesson plans for the NEXT module only
   * This method generates one module at a time to avoid timeouts
   * @param workflowId - Workflow ID
   * @returns Updated workflow with the new module added to step10
   */
  /**
   * Generate one module's lesson plans.
   *
   * `moduleIndex` names the module to work on, so several modules can be generated at once
   * without two workers choosing the same one. Without it every worker asks for "the next
   * incomplete module" and they all get the same answer.
   *
   * Omitted, or naming a module that is already finished, it falls back to the next
   * incomplete module — which is what the single-worker path and the auto-chain rely on.
   */
  async processStep10NextModule(
    workflowId: string,
    moduleIndex?: number
  ): Promise<ICurriculumWorkflow> {
    // Always fetch fresh workflow data to avoid stale state
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step9) {
      throw new Error('Workflow not found or Step 9 not complete');
    }

    const modules = workflow.step4?.modules || [];
    const totalModules = new Set(modules.map((m: any) => m.id)).size;

    // A module counts as done when it holds every lesson it was planned to hold — not merely
    // when it has an entry. It gets its entry after its FIRST lesson, so under the old test
    // any module interrupted partway through was skipped for ever, and the programme filled
    // up with modules showing a green tick over five lessons of thirty.
    const completedIds = step10CompletedModuleIds(modules, workflow.step10 as any);
    const existingModules = completedIds.size;

    // Resumes a half-finished module before starting an untouched one.
    const nextIncomplete = nextIncompleteModuleIndex(modules, workflow.step10 as any);
    const claimed =
      typeof moduleIndex === 'number' &&
      moduleIndex >= 0 &&
      moduleIndex < modules.length &&
      !completedIds.has(modules[moduleIndex]?.id);
    const expectedModuleIndex = claimed ? moduleIndex : nextIncomplete;

    loggingService.info('Processing Step 10: Next Module - Initial Check', {
      workflowId,
      existingModules,
      totalModules,
      nextModuleIndex: expectedModuleIndex,
    });

    if (expectedModuleIndex === -1) {
      loggingService.info('All modules already generated', {
        workflowId,
        existingModules,
        totalModules,
      });
      return workflow;
    }

    loggingService.info('Processing Step 10: Next Module', {
      workflowId,
      moduleNumber: expectedModuleIndex + 1,
      totalModules,
    });

    // Import services
    const { LessonPlanService } = await import('./lessonPlanService');

    // Save after each lesson, so an interruption costs one lesson rather than a module.
    //
    // The lesson bodies go to their own collection; only a small stub lands in the workflow
    // document. This callback used to write the whole plan into the document, which is what
    // pushed it to 16,776,571 of the 16,777,216 bytes MongoDB allows.
    const moduleForStats = modules[expectedModuleIndex];
    let lastSaveError: Error | null = null;
    const lessonProgressCallback = async (progress: any) => {
      // Write the progress bar's figures first and separately: it is a nicety, and its
      // failure must not stop a module whose lessons are saving perfectly well.
      try {
        await CurriculumWorkflow.updateOne(
          { _id: workflowId },
          {
            $set: {
              'step10.generationProgress': {
                moduleIndex: expectedModuleIndex,
                moduleCode: progress.moduleCode,
                moduleTitle: progress.moduleTitle,
                completedLessons: progress.lessonsGenerated,
                totalLessons: progress.totalLessons,
                currentLesson:
                  progress.lessonsGenerated < progress.totalLessons
                    ? `Lesson ${progress.lessonsGenerated + 1}`
                    : null,
                startedAt: new Date(),
              },
            },
          }
        );
      } catch (_e) {
        // Non-critical
      }

      // A newer regeneration request supersedes this run. Checked on every lesson so an
      // abandoned run stops within a lesson or two rather than finishing and overwriting the
      // work the new request is doing.
      const current = await CurriculumWorkflow.findOne(
        { _id: workflowId },
        { [`step10.regenerationRequestedAt.${module.id}`]: 1 }
      ).lean();
      const latest = (current as any)?.step10?.regenerationRequestedAt?.[module.id] || '';
      if (String(latest) !== String(runToken)) {
        loggingService.info('Abandoning module generation — a newer regeneration was requested', {
          workflowId,
          moduleId: module.id,
          lessonsGenerated: progress.lessons.length,
        });
        throw new Error(
          `Regeneration of ${module.moduleCode} superseded by a newer request; this run is abandoned`
        );
      }

      try {
        await saveModulePlan(
          workflowId,
          {
            moduleId: progress.moduleId,
            moduleCode: progress.moduleCode,
            moduleTitle: progress.moduleTitle,
            moduleDescription: (moduleForStats as any)?.description || '',
            totalContactHours: progress.lessons.reduce(
              (sum: number, l: any) => sum + l.duration / 60,
              0
            ),
            totalLessons: progress.lessons.length,
            plannedLessonCount: progress.plannedLessonCount || progress.totalLessons,
            lessons: progress.lessons,
            pptDecks: [],
          },
          moduleForStats
        );
        lastSaveError = null;
        loggingService.info('Lesson progress saved', {
          workflowId,
          moduleId: progress.moduleId,
          lessonsStored: progress.lessons.length,
          ofPlanned: progress.totalLessons,
        });
      } catch (err) {
        // Rethrow. The previous version logged and continued, so a module whose lessons
        // could not be stored still ran every remaining OpenAI call and still reported
        // itself generated afterwards. Forty minutes of generation, nothing saved, and a
        // green tick over an empty module.
        lastSaveError = err instanceof Error ? err : new Error(String(err));
        loggingService.error('Failed to store lesson plans — stopping module', {
          workflowId,
          moduleId: progress.moduleId,
          lessonsGenerated: progress.lessons.length,
          error: lastSaveError.message,
        });
        throw lastSaveError;
      }
    };

    const lessonPlanService = new LessonPlanService(undefined, lessonProgressCallback);

    // Build context
    const context = this.buildWorkflowContext(workflow);

    // Get the next module to generate
    const nextModuleIndex = expectedModuleIndex;
    const module = context.modules[nextModuleIndex];

    if (!module) {
      loggingService.error('Module not found in context', {
        workflowId,
        nextModuleIndex,
        totalModulesInContext: context.modules.length,
        totalModulesInStep4: totalModules,
        existingModules,
      });
      throw new Error(
        `Module ${nextModuleIndex + 1} not found. Context has ${context.modules.length} modules, Step4 has ${totalModules} modules.`
      );
    }

    loggingService.info('Generating lesson plans for next module', {
      workflowId,
      moduleIndex: nextModuleIndex,
      moduleId: module.id,
      moduleTitle: module.title,
      contactHours: module.contactHours,
    });

    // If this module has an agreed lesson plan, regenerate it at the same size.
    // Re-deriving the count from contact hours would ask for more lessons than
    // the module has material for, and the surplus comes back as filler
    // variants of topics the plan already covers.
    //
    // A per-module regenerate deletes the plan before queueing the job, so the
    // count it was curated to is read back from the record left behind by
    // regenerateStep10Modules.
    //
    // Deliberately NOT the number of lessons currently stored. That was the previous rule,
    // and it turns a module truncated by a failed write into its own target: a module holding
    // five lessons of thirty would be "regenerated" to five lessons, for ever.
    const storedPlan = await loadModulePlan(workflowId, module.id);
    const plannedLessonCount =
      (workflow.step10 as any)?.plannedLessonCounts?.[module.id] ||
      storedPlan?.plannedLessonCount ||
      undefined;

    // Carry on from whatever is already stored for this module rather than starting again.
    const existingLessons = (storedPlan?.lessons || []) as any[];

    /**
     * When this run was asked for, so a later request can overrule it.
     *
     * A job builds its whole context — topics, outcomes, sources, readings — once, here, and
     * then generates for forty minutes against that snapshot. Asking to regenerate the module
     * during those forty minutes used to do nothing at all: the request deleted the stored
     * plan and queued a job, while the RUNNING job carried on writing lessons from its stale
     * context and simply recreated the row that had just been deleted. The reviewer's scope
     * change was applied, the module was regenerated, and the lessons still cited the sources
     * she had removed — with nothing anywhere reporting a problem.
     */
    const runToken = (workflow.step10 as any)?.regenerationRequestedAt?.[module.id] || '';

    // Generate lesson plans for this module (PPTs are generated automatically per lesson)
    const startTime = Date.now();
    const modulePlan = await lessonPlanService.generateModuleLessonPlans(module, context, {
      plannedLessonCount,
      existingLessons,
    });
    const duration = Date.now() - startTime;

    loggingService.info('Lesson plans and PPTs generated for module', {
      workflowId,
      moduleId: module.id,
      lessonsGenerated: modulePlan.totalLessons,
      pptDecksGenerated: modulePlan.pptDecks.length,
      durationMs: duration,
      durationMin: Math.round(duration / 60000),
    });

    // Store the finished module. The lessons go to their own collection and only the stub
    // is mirrored into the workflow, so this write stays a few hundred bytes however many
    // lessons the module holds.
    await saveModulePlan(workflowId, modulePlan as any, module as any);

    // Re-read AFTER storing, so this holds both the stub just written and any module that
    // finished elsewhere during the forty minutes this one took. The copy loaded before
    // generation began is stale by now.
    const freshWorkflow = await CurriculumWorkflow.findById(workflowId);
    if (!freshWorkflow) {
      throw new Error('Workflow not found after generation');
    }
    if (!freshWorkflow.step10) {
      throw new Error('Step 10 was not initialised by the lesson store');
    }

    // Summary and validation are added up from the stubs, which carry each module's figures.
    // Reading them from the lesson bodies would mean loading the whole programme's teaching
    // content — some 26MB — every time one module finishes.
    const summary = summariseFromStubs(freshWorkflow.step10.moduleLessonPlans as any);
    const validation = validationFromStubs(context.modules as any, freshWorkflow.step10 as any);
    freshWorkflow.step10.summary = summary;
    freshWorkflow.step10.validation = validation;
    freshWorkflow.step10.generationProgress = undefined;

    // Written field by field rather than with `save()`.
    //
    // `save()` on a Mongoose document rewrites the whole `step10` object, so two modules
    // finishing at once would each write the module list as it stood when they loaded it, and
    // whichever landed second would erase the other's entry. The lessons would survive in
    // their own collection but the module would vanish from the screen and the export. The
    // module list itself is only ever written by the store's targeted updates.
    const newModulesCount = step10CompletedModuleIds(modules, freshWorkflow.step10 as any).size;
    const set: Record<string, unknown> = {
      'step10.summary': summary,
      'step10.validation': validation,
      'step10.generationProgress': null,
    };
    if (newModulesCount >= totalModules) {
      recordStepGenerated(freshWorkflow, 10);
      set.currentStep = freshWorkflow.currentStep;
      set.status = freshWorkflow.status;
      set.stepProgress = freshWorkflow.stepProgress;
    }
    await CurriculumWorkflow.updateOne({ _id: workflowId }, { $set: set });

    loggingService.info('Next module saved to workflow', {
      workflowId,
      modulesGenerated: newModulesCount,
      totalModules,
      totalLessons: freshWorkflow.step10.summary.totalLessons,
      totalContactHours: freshWorkflow.step10.summary.totalContactHours,
    });

    return freshWorkflow;
  }

  // ==========================================================================
  // STEP 11: PPT GENERATION (Separated from Step 10 for timeout prevention)
  // ==========================================================================

  /**
   * Process Step 11: Generate PPT decks for all modules
   * This is the full processing method that handles all modules at once
   * @param workflowId - Workflow ID
   * @returns Updated workflow with step11 data
   */
  async processStep11(workflowId: string): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step10) {
      throw new Error('Workflow not found or Step 10 not complete');
    }

    loggingService.info('Processing Step 11: PPT Generation', { workflowId });

    // Generate Step 11 content (PPT decks)
    const step11Content = await this.generateStep11Content(workflow);

    // Store step11 data in workflow
    workflow.step11 = step11Content;

    // Update workflow status
    recordStepGenerated(workflow, 11);

    await workflow.save();

    loggingService.info('Step 11 processed', {
      workflowId,
      totalPPTDecks: step11Content.summary.totalPPTDecks,
      totalSlides: step11Content.summary.totalSlides,
    });

    return workflow;
  }

  /**
   * Process Step 11: Generate PPT for the NEXT module only
   * This method generates PPT for one module at a time to avoid timeouts
   * Uses optimistic locking to prevent duplicate generation from race conditions
   * @param workflowId - Workflow ID
   * @returns Updated workflow with the new module PPT added to step11
   */
  async processStep11NextModule(workflowId: string): Promise<ICurriculumWorkflow> {
    // Always fetch fresh workflow data to avoid stale state
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step10) {
      throw new Error('Workflow not found or Step 10 not complete');
    }

    // Slides are built from the lesson bodies, which live outside the document — the stubs
    // in `workflow.step10` carry counts only. Reading them directly would build a deck per
    // module out of nothing.
    const hydrated = await withLessons(workflow);
    const lessonPlans = (hydrated.step10?.moduleLessonPlans || []) as any[];
    const totalModules = new Set(lessonPlans.map((m) => m.moduleId)).size;

    if (totalModules === 0) {
      throw new Error('No lesson plans found in Step 10. Complete Step 10 first.');
    }

    // Use unique moduleId set to find the first ungenerated module
    const completedModuleIds = new Set(
      (workflow.step11?.modulePPTDecks || []).map((m) => m.moduleId)
    );
    const existingModules = completedModuleIds.size;
    const expectedModuleIndex = lessonPlans.findIndex((m) => !completedModuleIds.has(m.moduleId));

    loggingService.info('Processing Step 11: Next Module - Initial Check', {
      workflowId,
      existingModules,
      totalModules,
      nextModuleIndex: expectedModuleIndex,
    });

    if (expectedModuleIndex === -1) {
      loggingService.info('All module PPTs already generated', {
        workflowId,
        existingModules,
        totalModules,
      });
      return workflow;
    }

    // Get the next module to process
    const moduleToProcess = lessonPlans[expectedModuleIndex];

    loggingService.info('Generating PPT for module', {
      workflowId,
      moduleNumber: expectedModuleIndex + 1,
      totalModules,
      moduleCode: moduleToProcess.moduleCode,
      moduleId: moduleToProcess.moduleId,
      lessonsCount: moduleToProcess.lessons?.length || 0,
    });

    // Build context for PPT generation
    const pptContext = {
      programTitle: workflow.step1?.programTitle || 'Program',
      moduleCode: moduleToProcess.moduleCode,
      moduleTitle: moduleToProcess.moduleTitle,
      deliveryMode: workflow.step1?.delivery?.mode || 'online',
      // See the matching note in the module-by-module path below.
      glossaryEntries: (workflow.step9 as any)?.terms || workflow.step9?.entries || [],
      sources: (workflow.step5 as any)?.sources || [],
      ...deckSourcesFromWorkflow(workflow),
    };

    // Import PPT generation service
    const { PPTGenerationService } = await import('./pptGenerationService');
    const pptService = new PPTGenerationService();

    // Generate PPT for each lesson in the module
    const startTime = Date.now();
    const pptDecks: any[] = [];
    const totalLessonsInModule = moduleToProcess.lessons.length;

    // Write initial generation progress so the frontend can show lesson-by-lesson status
    const progressWorkflow = await CurriculumWorkflow.findById(workflowId);
    if (progressWorkflow) {
      if (!progressWorkflow.step11) {
        progressWorkflow.step11 = {
          modulePPTDecks: [],
          validation: {
            allLessonsHavePPTs: false,
            allSlideCountsValid: false,
            allMLOsCovered: false,
            allCitationsValid: false,
          },
          summary: { totalPPTDecks: 0, totalSlides: 0, averageSlidesPerLesson: 0 },
          generatedAt: new Date(),
        };
      }
      progressWorkflow.step11.generationProgress = {
        moduleIndex: expectedModuleIndex,
        moduleCode: moduleToProcess.moduleCode,
        moduleTitle: moduleToProcess.moduleTitle,
        completedLessons: 0,
        totalLessons: totalLessonsInModule,
        currentLesson: moduleToProcess.lessons[0]?.lessonTitle || 'Lesson 1',
        startedAt: new Date(),
      };
      progressWorkflow.markModified('step11');
      await progressWorkflow.save();
    }

    for (let i = 0; i < totalLessonsInModule; i++) {
      const lesson = moduleToProcess.lessons[i];

      try {
        loggingService.info(`Generating PPT for lesson ${i + 1}/${totalLessonsInModule}`, {
          workflowId,
          moduleCode: moduleToProcess.moduleCode,
          lessonId: lesson.lessonId,
        });

        const lessonStartTime = Date.now();
        const pptDeck = await pptService.generateLessonPPT(lesson, pptContext);
        const lessonDuration = Date.now() - lessonStartTime;

        pptDecks.push(pptDeck);

        loggingService.info(`PPT generated for lesson ${i + 1}/${totalLessonsInModule}`, {
          workflowId,
          moduleCode: moduleToProcess.moduleCode,
          lessonId: lesson.lessonId,
          slideCount: pptDeck.slideCount,
          durationMs: lessonDuration,
          durationSec: Math.round(lessonDuration / 1000),
        });

        // Update generation progress in MongoDB so frontend can show lesson-by-lesson status
        try {
          const progressUpdate = await CurriculumWorkflow.findById(workflowId);
          if (progressUpdate?.step11) {
            const nextLesson = moduleToProcess.lessons[i + 1];
            progressUpdate.step11.generationProgress = {
              moduleIndex: expectedModuleIndex,
              moduleCode: moduleToProcess.moduleCode,
              moduleTitle: moduleToProcess.moduleTitle,
              completedLessons: i + 1,
              totalLessons: totalLessonsInModule,
              currentLesson: nextLesson?.lessonTitle || null,
              startedAt: progressUpdate.step11.generationProgress?.startedAt || new Date(),
            };
            progressUpdate.markModified('step11');
            await progressUpdate.save();
          }
        } catch (progressErr) {
          // Non-critical — don't fail generation if progress tracking fails
          loggingService.warn('Failed to update generation progress', {
            error: progressErr instanceof Error ? progressErr.message : String(progressErr),
          });
        }
      } catch (err) {
        loggingService.error(`Failed to generate PPT for lesson ${i + 1}`, {
          workflowId,
          moduleCode: moduleToProcess.moduleCode,
          lessonId: lesson.lessonId,
          error: err instanceof Error ? err.message : String(err),
        });
        // Continue with other lessons even if one fails
      }
    }

    const duration = Date.now() - startTime;
    loggingService.info('Module PPT generation complete', {
      workflowId,
      moduleCode: moduleToProcess.moduleCode,
      pptDecksGenerated: pptDecks.length,
      durationMs: duration,
      durationMin: Math.round(duration / 60000),
    });

    // Create module PPT deck object
    const modulePPTDeck = {
      moduleId: moduleToProcess.moduleId,
      moduleCode: moduleToProcess.moduleCode,
      moduleTitle: moduleToProcess.moduleTitle,
      totalLessons: moduleToProcess.lessons.length,
      pptDecks,
    };

    // Archive the full slide content to S3 and keep only lightweight stubs in the
    // workflow document. The whole curriculum is one MongoDB document (16MB cap);
    // a large programme's decks would otherwise overflow it and every save would
    // fail, looping generation forever. Downloads regenerate from Step 10, so the
    // inline content is not needed for output.
    const { offloadModuleDecks } = await import('./pptDeckStore');
    const storedModuleDeck = await offloadModuleDecks(workflowId, modulePPTDeck);

    // Re-fetch workflow to check for race conditions (another process may have added this module)
    const freshWorkflow = await CurriculumWorkflow.findById(workflowId);
    if (!freshWorkflow) {
      throw new Error('Workflow not found after generation');
    }

    // Check AGAIN if module was already added by another process during our generation
    const alreadyExists = freshWorkflow.step11?.modulePPTDecks?.find(
      (m) => m.moduleId === moduleToProcess.moduleId
    );
    if (alreadyExists) {
      loggingService.warn(
        'Module PPT was added by another process during generation, skipping duplicate',
        {
          workflowId,
          moduleId: moduleToProcess.moduleId,
          moduleCode: moduleToProcess.moduleCode,
        }
      );
      return freshWorkflow;
    }

    // Initialize step11 if it doesn't exist
    if (!freshWorkflow.step11) {
      freshWorkflow.step11 = {
        modulePPTDecks: [],
        validation: {
          allLessonsHavePPTs: false,
          allSlideCountsValid: false,
          allMLOsCovered: false,
          allCitationsValid: false,
        },
        summary: {
          totalPPTDecks: 0,
          totalSlides: 0,
          averageSlidesPerLesson: 0,
        },
        generatedAt: new Date(),
      };
    }

    // Add the new module PPT deck (slide content archived to S3; stubs inline)
    freshWorkflow.step11.modulePPTDecks.push(storedModuleDeck);

    // Clear generation progress — module is done
    freshWorkflow.step11.generationProgress = undefined;

    // Update summary
    const allPPTDecks = freshWorkflow.step11.modulePPTDecks.flatMap((m) => m.pptDecks);
    const totalSlides = allPPTDecks.reduce((sum, deck) => sum + (deck.slideCount || 0), 0);

    freshWorkflow.step11.summary = {
      totalPPTDecks: allPPTDecks.length,
      totalSlides,
      averageSlidesPerLesson:
        allPPTDecks.length > 0 ? Math.round(totalSlides / allPPTDecks.length) : 0,
    };

    // Update validation — use unique moduleId count
    const newCompletedModuleIds = new Set(
      freshWorkflow.step11.modulePPTDecks.map((m) => m.moduleId)
    );
    const newModulesCount = newCompletedModuleIds.size;
    const allLessonsCount = lessonPlans.reduce((sum, m) => sum + m.lessons.length, 0);
    const pptDecksCount = allPPTDecks.length;

    // From each deck's own recorded checks. MLO coverage and citations used to be constant
    // `true` ("Simplified validation"). See deliverableValidation.
    freshWorkflow.step11.validation = step11ValidationFromDecks(allPPTDecks, allLessonsCount);

    // Update workflow status if all modules are complete
    if (newModulesCount >= totalModules) {
      recordStepGenerated(freshWorkflow, 11);
    }

    // Clear any previous error since generation succeeded
    if (freshWorkflow.step11.lastError) {
      freshWorkflow.step11.lastError = undefined;
    }

    // Archive EVERY module's slide content to S3 (idempotent — already-archived
    // modules are skipped), not just the new one. An existing oversized document
    // (e.g. a programme whose earlier modules pushed it near 16MB) is thereby
    // healed in this same save, so generation stops failing/looping.
    freshWorkflow.step11.modulePPTDecks = await Promise.all(
      freshWorkflow.step11.modulePPTDecks.map((m: any) => offloadModuleDecks(workflowId, m))
    );

    // Save workflow
    freshWorkflow.markModified('step11');
    await freshWorkflow.save();

    loggingService.info('Next module PPT saved to workflow', {
      workflowId,
      modulesGenerated: newModulesCount,
      totalModules,
      totalPPTDecks: freshWorkflow.step11.summary.totalPPTDecks,
      totalSlides: freshWorkflow.step11.summary.totalSlides,
    });

    return freshWorkflow;
  }

  /**
   * Generate Step 11 content (all PPT decks) - used for full generation
   * @param workflow - Workflow document
   * @returns Step11PPTGeneration object
   */
  private async generateStep11Content(workflow: ICurriculumWorkflow): Promise<any> {
    // Lesson bodies come from the store; the workflow document holds stubs only.
    const hydrated = await withLessons(workflow);
    const lessonPlans = (hydrated.step10?.moduleLessonPlans || []) as any[];

    if (lessonPlans.length === 0) {
      throw new Error('No lesson plans found in Step 10');
    }

    // Import PPT generation service
    const { PPTGenerationService } = await import('./pptGenerationService');
    const pptService = new PPTGenerationService();

    const modulePPTDecks: any[] = [];
    let totalPPTDecks = 0;
    let totalSlides = 0;

    for (const modulePlan of lessonPlans) {
      const pptContext = {
        programTitle: workflow.step1?.programTitle || 'Program',
        moduleCode: modulePlan.moduleCode,
        moduleTitle: modulePlan.moduleTitle,
        deliveryMode: workflow.step1?.delivery?.mode || 'online',
        // Step 9 stores its glossary as `terms`; `entries` never existed, so every deck was
        // generated with "No glossary entries available" and its glossary check passed empty.
        glossaryEntries: (workflow.step9 as any)?.terms || workflow.step9?.entries || [],
        // The verified Step 5 sources, which the deck's citation check matches against. Never
        // passed before, so that check returned "assume valid" for every deck.
        sources: (workflow.step5 as any)?.sources || [],
        ...deckSourcesFromWorkflow(workflow),
      };

      const pptDecks: any[] = [];

      for (const lesson of modulePlan.lessons) {
        try {
          const pptDeck = await pptService.generateLessonPPT(lesson, pptContext);
          pptDecks.push(pptDeck);
          totalPPTDecks++;
          totalSlides += pptDeck.slideCount || 0;
        } catch (err) {
          loggingService.error('Failed to generate PPT', {
            moduleCode: modulePlan.moduleCode,
            lessonId: lesson.lessonId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      modulePPTDecks.push({
        moduleId: modulePlan.moduleId,
        moduleCode: modulePlan.moduleCode,
        moduleTitle: modulePlan.moduleTitle,
        totalLessons: modulePlan.lessons.length,
        pptDecks,
      });
    }

    return {
      modulePPTDecks,
      validation: step11ValidationFromDecks(
        modulePPTDecks.flatMap((m) => m.pptDecks),
        lessonPlans.reduce((sum, m) => sum + m.lessons.length, 0)
      ),
      summary: {
        totalPPTDecks,
        totalSlides,
        averageSlidesPerLesson: totalPPTDecks > 0 ? Math.round(totalSlides / totalPPTDecks) : 0,
      },
      generatedAt: new Date(),
    };
  }

  // ==========================================================================
  // STEP 12: ASSIGNMENT PACKS
  // ==========================================================================

  /**
   * Process Step 12: Generate Assignment Packs for all modules (full sync)
   */
  async processStep12(workflowId: string): Promise<ICurriculumWorkflow> {
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step11) {
      throw new Error('Workflow not found or Step 11 not complete');
    }

    loggingService.info('Processing Step 12: Assignment Packs (full)', { workflowId });

    const { assignmentPackService } = await import('./assignmentPackService');
    const modules = workflow.step4?.modules || [];
    const context = this.buildStep12Context(workflow);

    const moduleAssignmentPacks: any[] = [];

    for (const mod of modules) {
      const approved = approvedSummativeFor(workflow, mod);
      const moduleContext = {
        moduleId: mod.id,
        // step4.modules[] uses `code`; some legacy/intermediate shapes use `moduleCode`.
        // Fall back across both so assignmentId never resolves to "undefined-<variant>".
        moduleCode: mod.moduleCode || mod.code,
        moduleIndex: modules.indexOf(mod),
        moduleTitle: mod.title,
        mlos: (mod.mlos || []).map((mlo: any) => ({
          id: mlo.id,
          statement: mlo.statement,
          bloomLevel: mlo.bloomLevel,
          linkedPLOs: mlo.linkedPLOs || [],
        })),
        totalHours: mod.totalHours,
        contactHours: mod.contactHours,
        independentHours: mod.independentHours ?? mod.selfStudyHours,
        approvedSummative: approved
          ? {
              title: approved.title,
              assessmentType: approved.assessmentType,
              description: approved.description,
              maxMarks: approved.maxMarks,
              weighting: approved.weighting,
              questions: approved.questions,
              alignedMLOs: approved.alignedMLOs || [],
              studentBrief: approved.studentBrief,
              markingGuide: approved.markingGuide,
              rubric: approved.rubric,
            }
          : undefined,
      };

      const packs = await assignmentPackService.generateModuleAssignmentPacks(
        moduleContext,
        context
      );
      moduleAssignmentPacks.push(packs);
    }

    // Packs are stored in their own collection; the document holds stubs (step12Store).
    const stubs = [];
    for (const pack of moduleAssignmentPacks) stubs.push(await savePackRow(workflowId, pack));

    workflow.step12 = {
      moduleAssignmentPacks: stubs as any,
      validation: step12ValidationFromPacks(moduleAssignmentPacks as any, modules as any),
      summary: step12SummaryFromPacks(moduleAssignmentPacks as any),
      generatedAt: new Date(),
    };

    recordStepGenerated(workflow, 12);

    await workflow.save();

    loggingService.info('Step 12 processed', {
      workflowId,
      totalModules: moduleAssignmentPacks.length,
      totalPacks: moduleAssignmentPacks.length * 3,
    });

    return workflow;
  }

  /**
   * Process Step 12: Generate Assignment Packs for the NEXT module only
   * Module-by-module to prevent timeouts (3 variants per module)
   */
  async processStep12NextModule(
    workflowId: string,
    preferredModuleIndex?: number
  ): Promise<ICurriculumWorkflow> {
    // Packs live in their own collection (services/step12Store); a programme whose packs are
    // still held in full in its document has them moved out before anything is added.
    await offloadLegacyPacks(workflowId);
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step11) {
      throw new Error('Workflow not found or Step 11 not complete');
    }

    const modules = workflow.step4?.modules || [];
    const totalModules = new Set(modules.map((m: any) => m.id)).size;

    if (totalModules === 0) {
      throw new Error('No modules found in Step 4. Complete Step 4 first.');
    }

    // The first module whose three variants are not all generated. A stored pack is not
    // enough: placeholders for failed variants used to count, so they were never retried.
    const completedModuleIds = completePackModuleIds(
      (workflow.step12?.moduleAssignmentPacks || []) as any
    );
    const existingModules = completedModuleIds.size;
    // The module a job or a page button asked for, if it still needs work; otherwise the
    // first incomplete module.
    const preferred =
      typeof preferredModuleIndex === 'number' &&
      modules[preferredModuleIndex] &&
      !completedModuleIds.has(modules[preferredModuleIndex].id)
        ? preferredModuleIndex
        : -1;
    const expectedModuleIndex =
      preferred !== -1 ? preferred : modules.findIndex((m: any) => !completedModuleIds.has(m.id));

    loggingService.info('Processing Step 12: Next Module', {
      workflowId,
      existingModules,
      totalModules,
      nextModuleIndex: expectedModuleIndex,
    });

    if (expectedModuleIndex === -1) {
      loggingService.info('All module assignment packs already generated', {
        workflowId,
        existingModules,
        totalModules,
      });
      return workflow;
    }

    const moduleToProcess = modules[expectedModuleIndex];

    const { assignmentPackService } = await import('./assignmentPackService');
    const context = this.buildStep12Context(workflow);

    // step4.modules[] uses `code`; some legacy/intermediate shapes use `moduleCode`.
    // Imported curricula (moduleId="mod-imported-…") often carry neither, which made
    // assignmentPackService's "moduleCode required" guard throw on every attempt and
    // brick Step 12 permanently. Derive a stable code from the module's sequence so
    // generation can proceed (assignmentId becomes e.g. "M01-in_person").
    const resolvedModuleCode =
      moduleToProcess.moduleCode ||
      (moduleToProcess as any).code ||
      `M${String(
        (moduleToProcess as any).sequence ||
          moduleToProcess.sequenceOrder ||
          expectedModuleIndex + 1
      ).padStart(2, '0')}`;

    // Every Step 12 run in production comes through here — the queue and both routes call
    // this method, not processStep12. Wiring the approved summative into that one and not
    // this one left the change inert on every reachable path.
    const approvedForModule = approvedSummativeFor(workflow, moduleToProcess);

    const moduleContext = {
      moduleId: moduleToProcess.id,
      moduleCode: resolvedModuleCode,
      moduleIndex: expectedModuleIndex,
      moduleTitle: moduleToProcess.title,
      mlos: (moduleToProcess.mlos || []).map((mlo: any) => ({
        id: mlo.id,
        statement: mlo.statement,
        bloomLevel: mlo.bloomLevel,
        linkedPLOs: mlo.linkedPLOs || [],
      })),
      totalHours: moduleToProcess.totalHours,
      contactHours: moduleToProcess.contactHours,
      independentHours: moduleToProcess.independentHours ?? moduleToProcess.selfStudyHours,
      approvedSummative: approvedForModule
        ? {
            title: approvedForModule.title,
            assessmentType: approvedForModule.assessmentType,
            description: approvedForModule.description,
            maxMarks: approvedForModule.maxMarks,
            weighting: approvedForModule.weighting,
            questions: approvedForModule.questions,
            alignedMLOs: approvedForModule.alignedMLOs || [],
            studentBrief: approvedForModule.studentBrief,
            markingGuide: approvedForModule.markingGuide,
            rubric: approvedForModule.rubric,
          }
        : undefined,
    };

    // Keep the variants an earlier run generated; generate only what is missing.
    const existingPack = await loadModulePack(workflowId, moduleToProcess.id);
    const variantsToGenerate = missingPackVariants(existingPack as any);

    // Write initial generation progress so the frontend can show variant-by-variant status
    const variantLabel: Record<string, string> = {
      in_person: 'In-Person',
      self_study: 'Self-Study',
      hybrid: 'Hybrid',
    };
    const variantNames = variantsToGenerate.map((v) => variantLabel[v]);
    try {
      const progressWf = await CurriculumWorkflow.findById(workflowId);
      if (progressWf) {
        if (!progressWf.step12) {
          progressWf.step12 = {
            moduleAssignmentPacks: [],
            validation: {
              allModulesHaveAssignments: false,
              allVariantsGenerated: false,
              allMLOsCovered: false,
              allRubricsComplete: false,
            },
            summary: { totalModules: 0, totalAssignmentPacks: 0, averageCriteriaPerRubric: 0 },
            generatedAt: new Date(),
          };
        }
        progressWf.step12.generationProgress = {
          moduleIndex: expectedModuleIndex,
          moduleCode: resolvedModuleCode,
          moduleTitle: moduleToProcess.title,
          completedVariants: 0,
          totalVariants: variantsToGenerate.length,
          currentVariant: variantNames[0],
          startedAt: new Date(),
        };
        // A new attempt supersedes the last failure; the page shows lastError as current.
        (progressWf.step12 as any).lastError = undefined;
        progressWf.markModified('step12');
        await progressWf.save();
      }
    } catch (_e) {
      // Non-critical
    }

    const startTime = Date.now();
    const packs = await assignmentPackService.generateModuleAssignmentPacks(
      moduleContext,
      context,
      async (completedVariants: number, currentVariant: string | null) => {
        // Progress callback — update MongoDB after each variant
        try {
          const pw = await CurriculumWorkflow.findById(workflowId);
          if (pw?.step12) {
            pw.step12.generationProgress = {
              moduleIndex: expectedModuleIndex,
              moduleCode: resolvedModuleCode,
              moduleTitle: moduleToProcess.title,
              completedVariants,
              totalVariants: variantsToGenerate.length,
              currentVariant,
              startedAt: pw.step12.generationProgress?.startedAt || new Date(),
            };
            pw.markModified('step12');
            await pw.save();
          }
        } catch (_e) {
          // Non-critical
        }
      },
      { variants: variantsToGenerate as any }
    );
    const duration = Date.now() - startTime;

    loggingService.info('Module assignment packs generated', {
      workflowId,
      moduleCode: moduleToProcess.moduleCode,
      durationMs: duration,
    });

    // Re-fetch workflow for race condition safety
    const freshWorkflow = await CurriculumWorkflow.findById(workflowId);
    if (!freshWorkflow) {
      throw new Error('Workflow not found after generation');
    }

    const storedPack: any = await loadModulePack(workflowId, moduleToProcess.id);
    if (isModulePackComplete(storedPack)) {
      loggingService.warn('Module assignment packs completed by another process, skipping', {
        workflowId,
        moduleId: moduleToProcess.id,
      });
      return freshWorkflow;
    }

    // Merge: what is stored now (it may have gained variants meanwhile), overlaid with every
    // variant this run generated. A placeholder never replaces a generated variant.
    const merged: any = {
      moduleId: packs.moduleId,
      moduleCode: packs.moduleCode,
      moduleTitle: packs.moduleTitle,
      variants: { ...(storedPack?.variants || {}) },
    };
    for (const [name, variant] of Object.entries(packs.variants || {})) {
      if (!variant) continue;
      const kept = merged.variants[name];
      if (isPlaceholderVariant(variant as any) && kept && !isPlaceholderVariant(kept)) continue;
      merged.variants[name] = variant;
    }

    // Initialize step12 if needed
    if (!freshWorkflow.step12) {
      freshWorkflow.step12 = {
        moduleAssignmentPacks: [],
        validation: {
          allModulesHaveAssignments: false,
          allVariantsGenerated: false,
          allMLOsCovered: false,
          allRubricsComplete: false,
        },
        summary: {
          totalModules: 0,
          totalAssignmentPacks: 0,
          averageCriteriaPerRubric: 0,
        },
        generatedAt: new Date(),
      };
    }

    // The pack is stored first (this throws if it cannot be), then the document's stub.
    const stub = await savePackRow(workflowId, merged);
    const existingEntries: any[] = freshWorkflow.step12.moduleAssignmentPacks || [];
    const at = existingEntries.findIndex((m: any) => m.moduleId === moduleToProcess.id);
    freshWorkflow.step12.moduleAssignmentPacks = (
      at === -1
        ? [...existingEntries, stub]
        : existingEntries.map((m: any, i: number) => (i === at ? stub : m))
    ) as any;

    // Clear generation progress — this attempt is over
    freshWorkflow.step12.generationProgress = undefined;

    // Modules whose three variants are all generated
    const newModulesCount = completePackModuleIds(
      freshWorkflow.step12.moduleAssignmentPacks as any
    ).size;
    // Summary and validation read pack content, so they are computed from the stored packs.
    const allPacks = hydratePackEntries(
      freshWorkflow.step12.moduleAssignmentPacks as any[],
      await loadPackRows(workflowId)
    );
    // Counted from the packs; this used to be three per module and 0 criteria per rubric.
    freshWorkflow.step12.summary = step12SummaryFromPacks(allPacks as any);

    // Update validation
    // Outcome coverage and rubric completeness used to be constant `true` here.
    freshWorkflow.step12.validation = step12ValidationFromPacks(
      allPacks as any,
      ((freshWorkflow.step4 as any)?.modules || []) as any
    );

    // Mark complete if all modules done
    if (newModulesCount >= totalModules) {
      recordStepGenerated(freshWorkflow, 12);
    }

    freshWorkflow.markModified('step12');
    await freshWorkflow.save();

    loggingService.info('Next module assignment packs saved', {
      workflowId,
      modulesGenerated: newModulesCount,
      totalModules,
    });

    // The variants that did generate are saved above. A variant that failed both attempts
    // fails the job, so the queue retries this module (generating only what is missing) and,
    // once retries run out, records lastError for the page instead of showing "complete".
    const stillMissing = missingPackVariants(merged);
    if (stillMissing.length > 0) {
      throw new Error(
        `${resolvedModuleCode}: the ${stillMissing.join(', ')} variant${
          stillMissing.length > 1 ? 's' : ''
        } did not generate (the model returned no usable pack). The other variants were saved.`
      );
    }

    return freshWorkflow;
  }

  private buildStep12Context(workflow: ICurriculumWorkflow) {
    return {
      programTitle: workflow.step1?.programTitle || 'Program',
      targetMarket: (workflow as any).step7?.userPreferences?.targetMarket,
      programDescription: workflow.step1?.programDescription || '',
      academicLevel: workflow.step1?.academicLevel || 'certificate',
      deliveryMode: workflow.step1?.delivery?.mode || 'online',
      creditFramework: workflow.step1?.creditFramework || {},
      targetLearner: workflow.step1?.targetLearner || 'General',
      plos: (workflow.step3?.outcomes || []).map((o: any) => ({
        id: o.id,
        statement: o.statement,
        bloomLevel: o.bloomLevel,
      })),
      assessmentStrategy: workflow.step7?.userPreferences || {},
      caseStudies: workflow.step8?.caseStudies || [],
      glossaryEntries: workflow.step9?.entries || [],
      assessmentRules: (workflow as any).assessmentRules,
    };
  }

  // ==========================================================================
  // STEP 13: SUMMATIVE EXAM
  // ==========================================================================

  /**
   * Process Step 13: Generate Summative Exam Package
   * Single generation (not module-by-module)
   */
  async processStep13(
    workflowId: string,
    onProgress?: (pct: number) => void
  ): Promise<ICurriculumWorkflow> {
    // Step 7 owns the assessment design; Step 13 renders an exam only where that design
    // actually specifies one. Left ungated it generated a second course-wide summative for
    // every programme, alongside the one Step 7 already holds, with nothing reconciling the
    // two. The route checks this too, so the author gets an immediate answer rather than a
    // queued job failing on a verdict that will never change; this is the backstop for the
    // sync-fallback and worker paths.
    {
      const wf = await CurriculumWorkflow.findById(workflowId);
      if (wf && !step7SpecifiesExam(wf)) {
        throw new Error(
          'Step 7\'s final assessment has no written exam in it, so there is no exam for Step 13 to generate. To add one alongside it, choose "Add a final exam" on the Step 13 screen.'
        );
      }
    }

    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow || !workflow.step12) {
      throw new Error('Workflow not found or Step 12 not complete');
    }

    loggingService.info('Processing Step 13: Summative Exam', { workflowId });

    const { summativeExamService } = await import('./summativeExamService');
    const examResult = await summativeExamService.generateSummativeExam(workflow, onProgress);
    refuseEmpty((examResult as any)?.sectionA?.length || 0, 13, 'exam questions');

    workflow.step13 = examResult;
    // The exam is complete — drop the generation checkpoint so it can't shadow a
    // future regeneration.
    (workflow as any).step13Draft = undefined;
    workflow.markModified('step13Draft');
    recordStepGenerated(workflow, 13);

    await workflow.save();
    // Belt-and-braces: ensure the checkpoint is gone even if the Mixed-field
    // undefined didn't unset cleanly.
    await CurriculumWorkflow.updateOne({ _id: workflowId }, { $unset: { step13Draft: '' } });

    loggingService.info('Step 13 processed', {
      workflowId,
      totalQuestions: examResult.summary.totalQuestions,
      totalMarks: examResult.summary.totalMarks,
      sectionBIncluded: examResult.sectionBIncluded,
    });

    return workflow;
  }

  // ==========================================================================
  // CONTENT GENERATION HELPERS
  // ==========================================================================

  /**
   * Generate Step 5 content using BATCH-WISE generation per module
   * This prevents timeouts by generating sources for one module at a time
   */
  /**
   * Swap generated journal citations for real ones, module by module.
   *
   * Each module is searched against OpenAlex using its title and topics, taking
   * peer-reviewed work with a free full text where possible. The applied and
   * professional sources the model produced are kept — those cite organisations
   * whose pages exist — and only the academic entries, the ones that were being
   * invented, are replaced.
   *
   * A module the search cannot serve keeps its generated sources rather than
   * being left empty, and the shortfall is recorded so it is visible instead of
   * quietly counted as compliant.
   */
  /**
   * Decide which module learning outcome each source supports, by meaning.
   *
   * Step 5 shows a per-module tick for "every outcome has a source behind it", computed
   * as `mlos.every(id => someSource.linkedMLOs.includes(id))`. Two earlier versions of
   * this were unsound in different ways. The first assigned the first two outcomes in
   * array order, so a module with four outcomes could never pass however good its reading
   * list was. The second scored word overlap between the source title and the outcome
   * statement - but an outcome is one sentence, overlap with it is usually zero, and when
   * every score tied at zero the winner was whichever outcome sat at index 0. Measured
   * over the stored links, 265 of 574 had no overlap at all with the outcome they were
   * attached to: the tick was green on the strength of coin flips.
   *
   * Similarity is now computed in embedding space, and a source that resembles no outcome
   * closely enough claims none. The outcome then shows as uncovered, which is the honest
   * result - an awarding body leans on this tick, so a false green is worse than a red.
   *
   * Every per-outcome score is stored on the source, so the floor can be re-derived later
   * without paying for another generation.
   *
   * `alreadyLinked` are sources whose mapping is left alone - applied sources carry the
   * model's own choice - so their coverage counts and is not duplicated.
   */
  private async linkSourcesToMLOs(
    sources: any[],
    mlos: any[],
    semantics: ModuleSemantics | undefined,
    alreadyLinked: any[] = []
  ): Promise<void> {
    const mloIds = mlos.map((m: any) => m.id).filter(Boolean);
    if (mloIds.length === 0 || sources.length === 0) return;

    const scores = await scoreAgainstMLOs(sources, semantics);
    if (scores.size === 0) {
      // No semantic signal available. Leave the mapping empty rather than inventing one:
      // an uncovered outcome is recoverable, a fabricated claim of coverage is not.
      sources.forEach((s: any) => {
        s.linkedMLOs = [];
      });
      loggingService.warn('No outcome scores available; sources left unmapped', {
        sources: sources.length,
      });
      return;
    }

    sources.forEach((source: any) => {
      source.mloScores = scores.get(source) || {};
    });

    // The assignment rule itself lives in the relevance service, so the same code runs
    // here and in an offline repair. That matters because the support floor is a
    // judgement: with the scores stored, changing it re-derives the mapping for free
    // instead of costing another generation.
    const { uncovered } = assignOutcomes(sources, mloIds, alreadyLinked);
    if (uncovered.length > 0) {
      loggingService.info('Outcomes with no source close enough to support them', {
        uncovered,
        floor: MLO_SUPPORT_FLOOR,
      });
    }
  }

  /**
   * Flag applied and industry sources that sit under the wrong module.
   *
   * These are written by the model, not looked up, and it assigns them in one pass over
   * the whole programme - so a CIPD People Analytics factsheet lands under Consumer
   * Behaviour & Marketing Analytics, and Deloitte's Global Marketing Trends under Project
   * Management. Both name real organisations and real reports; the source is fine, the
   * placement is not.
   *
   * They are flagged rather than removed. A module needs at least one applied source to
   * count as compliant, so deleting them would turn a placement problem into a compliance
   * failure and hand the author a worse document. A flag with the better-fitting module
   * named is what a reviewer can actually act on.
   */
  private async flagMisplacedAppliedSources(
    sources: any[],
    modules: any[],
    semantics: Map<string, ModuleSemantics>
  ): Promise<number> {
    const applied = sources.filter((s: any) => s.type === 'applied' || s.type === 'industry');
    if (applied.length === 0 || semantics.size === 0) return 0;

    const scored = await scoreAgainstModules(applied, modules, semantics);
    if (scored.size === 0) return 0;

    /** How much better another module must fit before the placement is called wrong. */
    const REASSIGNMENT_MARGIN = 0.08;

    let flagged = 0;
    for (const source of applied) {
      const perModule = scored.get(source);
      if (!perModule) continue;

      const own = perModule[source.moduleId] ?? 0;
      let bestId = source.moduleId;
      let best = own;
      for (const [moduleId, score] of Object.entries(perModule)) {
        if (score > best) {
          best = score;
          bestId = moduleId;
        }
      }

      source.moduleFitScore = Number(own.toFixed(4));
      if (bestId !== source.moduleId && best - own >= REASSIGNMENT_MARGIN) {
        const better = modules.find((m: any) => m.id === bestId);
        source.complianceBadges = {
          ...(source.complianceBadges || {}),
          relevanceReview: true,
          relevanceNote: `Placed under this module, but reads as a closer fit for "${
            better?.title || bestId
          }". Worth reviewing before use.`,
        };
        flagged += 1;
      }
    }

    if (flagged > 0) {
      loggingService.info('Applied sources flagged as possibly misplaced', {
        flagged,
        of: applied.length,
      });
    }
    return flagged;
  }

  private async replaceAcademicSourcesWithVerified(
    workflow: ICurriculumWorkflow,
    generated: any[]
  ): Promise<any[]> {
    const modules = (workflow.step4 as any)?.modules || [];
    if (modules.length === 0) return generated;

    const currentYear = new Date().getFullYear();
    const shortfalls: string[] = [];
    const output: any[] = [];

    // Confine every search to the subject fields this programme actually belongs
    // to. Without it, searching a module title containing a word like
    // "management", "communication" or "development" returns clinical medicine:
    // those words carry a different meaning in the medical literature, and its
    // open-access papers are cited far more heavily than any business article.
    //
    // Derived from the title alone. Including the programme description put a
    // Business Administration degree entirely inside Psychology: prose like
    // "equips students with the knowledge, skills and professional competencies
    // required to excel" matches the education and psychology literature far
    // better than it matches business, and it drowned out the title.
    const step1 = (workflow.step1 as any) || {};
    const title = String(step1.programTitle || '').trim();
    const subjectFields = await deriveSubjectFields(
      // Only fall back to the description when the title is too short to classify.
      title.length >= 15
        ? title
        : `${title} ${String(step1.programDescription || '').slice(0, 150)}`
    );
    if (subjectFields.length === 0) {
      loggingService.warn('No subject fields derived; source search will be unconstrained', {
        workflowId: String(workflow._id),
      });
    }
    // Recorded on the document so what the search was confined to is inspectable
    // afterwards, without needing the server logs.
    (workflow as any).__subjectFields = subjectFields;

    // Weight each module's vocabulary by how unusual it is across this programme, so a
    // candidate can be judged on the terms that actually identify the module rather than
    // on words every business module shares. Kept as a fallback for when embeddings are
    // unavailable; the semantic pass below is what actually decides.
    const moduleProfiles = buildModuleProfiles(modules);

    // Embed every module and every learning outcome once. This is what stops a keyword
    // collision - "Fundamentals of Financial Accounting" against "fundamental principles
    // of machine learning" - from being read as a match. If it fails, the run continues on
    // the lexical profile rather than aborting: a weaker ordering is still better than
    // losing a generation.
    let semantics = new Map<string, ModuleSemantics>();
    try {
      semantics = await buildModuleSemantics(modules);
    } catch (error) {
      loggingService.warn('Could not build module semantics; falling back to lexical order', {
        error: error instanceof Error ? error.message : String(error),
      });
    }

    // Once the lookup service is out of allowance every further call fails, so
    // stop asking and record honestly which modules went unverified. A throttle that did not
    // clear (lookupDaily false) only costs that module; the next one asks again.
    let lookupUnavailable: string | null = null;
    let lookupDaily = false;

    // Chapters taken from each textbook so far, so one book does not supply most of the programme.
    const chapterBookUse = new Map<string, number>();

    for (const module of modules) {
      const forModule = generated.filter((s: any) => s.moduleId === module.id);
      // Typed "applied" as Step 6 counts them, whatever type the model wrote.
      let applied = forModule
        .filter(isAppliedSource)
        .map((s: any) =>
          s.type === 'industry' || s.type === 'applied' ? s : { ...s, type: 'applied' }
        );
      const mloIds = (module.mlos || []).map((m: any) => m.id).filter(Boolean);

      // Stored documents Step 5 added in code come with no outcome links. Score them against the
      // outcomes, as the looked-up sources are, rather than leave them unlinked.
      const stored = applied.filter((s: any) => s.addedFromKnowledgeBase);
      if (stored.length) {
        await this.linkSourcesToMLOs(
          stored,
          module.mlos || [],
          semantics.get(module.id),
          applied.filter((s: any) => !s.addedFromKnowledgeBase)
        ).catch(() => undefined);
        // One that serves none of the module's outcomes is dropped, as an unused textbook
        // chapter is: on Programme B, 6 of 10 served none (audit doc 11 section 7).
        const { kept, dropped } = knowledgeBaseSourcesServingOutcomes(applied);
        if (dropped.length) {
          loggingService.info(
            'Step 5: knowledge-base documents that serve no outcome were dropped',
            {
              moduleId: module.id,
              documents: dropped.map((s: any) => s.title),
            }
          );
          applied = kept;
        }
      }

      // Textbook chapters from the programme's library (knowledge/), with pages read from the
      // books: the core reading, and independent of the journal lookup below.
      const chapters = await libraryChapterSources(
        String(workflow._id),
        module,
        chapterBookUse
      ).catch((error) => {
        loggingService.warn('Library chapters could not be listed for module', {
          moduleId: module.id,
          error: error instanceof Error ? error.message : String(error),
        });
        return [] as any[];
      });
      for (const c of chapters) {
        if (c.bookId) chapterBookUse.set(c.bookId, (chapterBookUse.get(c.bookId) || 0) + 1);
      }

      let verified: any[] = [];
      try {
        if (lookupUnavailable && lookupDaily) {
          throw new SourceLookupUnavailable(lookupUnavailable, true);
        }
        const topics = [
          ...(module.topics || []),
          ...(module.mlos || []).map((m: any) => m.statement),
        ].filter(Boolean);

        const result = await gatherModuleSources(module.title, topics, {
          target: 6,
          peerReviewedShare: 0.6,
          // Five years, matching the recency rule the compliance check applies. It used
          // to be eight, which guaranteed a standing "some sources are outdated without
          // seminal justification" failure on every curriculum. Measured across five of
          // this programme's modules, tightening it costs nothing: roughly 49 of every 50
          // results are still peer-reviewed with a free full text at either floor.
          // Genuinely foundational older work belongs in a seminal lane that records why
          // it was kept, not in a loosened floor that admits everything.
          fromYear: currentYear - 5,
          requireFullText: true,
          subjectFields,
          profile: moduleProfiles.get(module.id),
          rank: semantics.has(module.id)
            ? async (candidates) =>
                (await rankByMeaning(candidates, semantics.get(module.id))).map((s) => s.source)
            : undefined,
        });
        if (result.shortfall) shortfalls.push(result.shortfall);

        verified = result.sources.map((s, index) => ({
          id: `src-${module.code || module.id}-${index + 1}`,
          title: s.title,
          authors: s.authors,
          year: s.year,
          publisher: s.venue || s.publisher,
          doi: s.doi || undefined,
          citation: `${citationAuthors(s.authors)} (${s.year}). ${s.title}. ${s.venue}.${s.doi ? ` https://doi.org/${s.doi}` : ''}`,
          url: s.pdfUrl || s.url,
          // What the paper says, which the lesson writer is given (services/lessonSources).
          abstract: s.abstract || undefined,
          category: s.isPeerReviewed ? 'peer_reviewed_journal' : 'open_access',
          type: 'academic',
          accessStatus: s.pdfUrl
            ? 'free_full_text'
            : s.isOpenAccess
              ? 'open_access'
              : 'subscription',
          accessNote: s.pdfUrl ? 'Full text freely available' : 'Open access landing page',
          complianceBadges: {
            peerReviewed: s.isPeerReviewed,
            openAccess: s.isOpenAccess,
            fullTextAvailable: !!s.pdfUrl,
            // Recorded so an author can see the claim is checkable, not asserted.
            verifiedVia: 'OpenAlex',
            // Kept so off-topic drift can be audited without re-querying.
            subjectField: s.subjectField,
          },
          moduleId: module.id,
          // Filled in below, once the whole set is known: which outcome a source
          // supports depends on what the other sources cover.
          linkedMLOs: [] as string[],
          relevantTopics: (module.topics || []).slice(0, 3),
          // Not assessed: nothing here reads the paper. This was stamped "intermediate" on
          // every source, and Step 6 then sized reading time from it (Rejin, 17 Oct 2026).
          complexityLevel: undefined,
          estimatedReadingHours: 1.5,
        }));
        // Was hard-set to true. Measured against the same rules the programme-level checks use.
        verified = [...chapters, ...verified].map((v: any) => ({
          ...v,
          agiCompliant: sourceCompliant(v, new Date().getFullYear(), isFastMovingModule(module)),
        }));

        await this.linkSourcesToMLOs(
          verified,
          module.mlos || [],
          semantics.get(module.id),
          applied
        );
        const { kept, dropped } = chaptersServingOutcomes(verified);
        if (dropped.length) {
          loggingService.info('Step 5: textbook chapters that serve no outcome were dropped', {
            moduleId: module.id,
            chapters: dropped.map((c: any) => c.title),
          });
        }
        verified = kept;
      } catch (error) {
        if (error instanceof SourceLookupUnavailable) {
          lookupUnavailable = error.message;
          lookupDaily = lookupDaily || error.daily;
        } else {
          loggingService.warn('Academic source lookup failed for module', {
            moduleId: module.id,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      // The journal lookup failed but the library has chapters for this module: keep those.
      if (verified.length === 0 && chapters.length) {
        verified = chapters.map((v: any) => ({
          ...v,
          agiCompliant: sourceCompliant(v, new Date().getFullYear(), isFastMovingModule(module)),
        }));
        await this.linkSourcesToMLOs(
          verified,
          module.mlos || [],
          semantics.get(module.id),
          applied
        ).catch(() => undefined);
      }

      if (verified.length === 0) {
        // Nothing could be looked up for this module. Its applied sources — named
        // professional bodies and government research — are kept, but the
        // model-written journal citations are dropped rather than shown.
        //
        // Sampling found roughly nine in ten of those DOIs to be wrong: either
        // non-existent or pointing at an unrelated paper. A visible gap is
        // recoverable by re-running the step; a plausible fake citation gets
        // carried into reading lists, lesson plans and the exam, and is only
        // caught if somebody clicks it.
        shortfalls.push(
          lookupUnavailable
            ? `"${module.title}" has no academic sources: ${lookupUnavailable}`
            : `No academic sources could be found for "${module.title}". Its applied sources are kept; re-run the step to try again.`
        );
        output.push(...applied);
      } else {
        output.push(...verified, ...applied);
      }
    }

    // Anything the model attached to no module at all.
    output.push(...generated.filter((s: any) => !s.moduleId));

    // Model-written industry links that do not exist are removed, by the same rule as the
    // journal citations above: a visible gap is recoverable, a plausible fake link is not.
    const linkCheck = await checkModelLinks(output);
    output.splice(0, output.length, ...linkCheck.sources);
    if (linkCheck.removed > 0) {
      shortfalls.push(
        `${linkCheck.removed} industry or professional link(s) did not exist (404/410) and were removed.`
      );
    }

    // Which weekly topics each source covers, for the rule of two sources per topic. If
    // scoring fails the topics stay unlinked and the rule reads "not checked".
    await linkSourcesToTopics(output, modules).catch((error) =>
      loggingService.warn('Could not link sources to topics', {
        error: error instanceof Error ? error.message : String(error),
      })
    );

    const misplaced = await this.flagMisplacedAppliedSources(output, modules, semantics).catch(
      (error) => {
        loggingService.warn('Could not check applied-source placement', {
          error: error instanceof Error ? error.message : String(error),
        });
        return 0;
      }
    );
    if (misplaced > 0) {
      shortfalls.push(
        `${misplaced} professional or industry source(s) read as a better fit for a different module and are flagged for review.`
      );
    }

    const verifiedCount = output.filter((s) => s.complianceBadges?.verifiedVia).length;

    // The allowance ran out part-way, so some modules have no journal sources. Saving that as
    // a normal result is what produced Logan Pacey's 22 sources at 0% peer-reviewed on 21
    // November 2026, with nothing on the page saying why. Fail the run instead: the previous
    // version stays, the page shows the message, and a retry costs little because every
    // lookup already answered is cached (academicLookupCache).
    // A spent daily allowance is not retried by the queue (isDailyLookupLimit); a throttle is.
    if (lookupUnavailable) {
      throw new SourceLookupUnavailable(
        `${lookupUnavailable} Step 5 stopped part-way so that an incomplete set of sources is ` +
          'not saved; the previous version is unchanged. ' +
          (lookupDaily
            ? 'Run it again after the allowance resets (lookups already made are remembered, so ' +
              'the re-run needs far fewer).'
            : 'Lookups already made are remembered, so another run needs far fewer.'),
        lookupDaily
      );
    }

    // Not one module could be served. That is an outage or an exhausted
    // allowance, not a curriculum problem, so fail loudly and leave the author's
    // existing Step 5 untouched instead of replacing it with a stripped list.
    if (verifiedCount === 0) {
      throw new Error(
        lookupUnavailable ||
          'No academic sources could be looked up for any module. The source database did not respond — nothing has been changed; please try again.'
      );
    }

    if (shortfalls.length) {
      (workflow as any).__sourceShortfalls = shortfalls;
      loggingService.warn('Step 5 source shortfalls', { count: shortfalls.length, shortfalls });
    }
    loggingService.info('Step 5 academic sources verified', {
      workflowId: String(workflow._id),
      modules: modules.length,
      verified: output.filter((s) => s.complianceBadges?.verifiedVia).length,
      total: output.length,
    });

    return output;
  }

  private async generateStep5Content(
    workflow: ICurriculumWorkflow,
    onProgress?: (pct: number) => void
  ): Promise<any> {
    const currentYear = new Date().getFullYear();
    const fiveYearsAgo = currentYear - 5;

    const modules = workflow.step4?.modules || [];
    const industrySector = workflow.step1?.targetLearner?.industrySector || 'general';
    const programTitle = workflow.step1?.programTitle || 'Program';
    const academicLevel = workflow.step1?.academicLevel || 'Level 5';
    // Each module's search is recorded afresh (recordKbEvidence); drop the last run's records.
    await CurriculumWorkflow.collection
      .updateOne({ _id: workflow._id as any }, { $unset: { 'kbEvidence.step5': '' } })
      .catch(() => undefined);

    loggingService.info('Step 5: Starting PARALLEL source generation', {
      totalModules: modules.length,
      programTitle,
      academicLevel,
    });

    let modulesDone = 0;
    const reportModuleDone = () => {
      modulesDone += 1;
      onProgress?.(step5ProgressAt('modules', modulesDone, modules.length));
    };

    // One module's sources; null when its request failed, so it can be tried again.
    const sourcesForModule = async (mod: any, i: number): Promise<any[] | null> => {
      const mlos = (mod.mlos || []).map((mlo: any) => ({
        id: mlo.id,
        statement: mlo.statement,
      }));
      const topics = (mod.topics || []).map((t: any) => t.title || t);

      loggingService.info(`Step 5: Starting module ${i + 1}/${modules.length}`, {
        moduleId: mod.id,
        moduleTitle: mod.title,
      });

      try {
        const request = {
          moduleId: mod.id,
          moduleTitle: mod.title,
          mlos,
          topics,
          independentHours: mod.selfStudyHours || mod.independentHours || 10,
          programTitle,
          academicLevel,
          moduleContext: moduleContextBlock(workflow, i),
          industrySector,
          currentYear,
          fiveYearsAgo,
          workflowId: String(workflow._id),
        };
        let moduleSources = await this.generateSourcesForModule(request);

        // Every module needs an applied source (Step 6's academic/applied rule). The prompt asks
        // for one, but on the 3 November 2026 run module 3 got none, so its reading list could
        // not pass. One more call asks for applied sources only, and only those are kept.
        if (!moduleSources.some(isAppliedSource)) {
          const extra = await this.generateSourcesForModule({
            ...request,
            appliedOnly: true,
          }).catch((error) => {
            loggingService.warn(`Step 5: applied-source top-up failed for ${mod.id}`, {
              error: error instanceof Error ? error.message : String(error),
            });
            return [] as any[];
          });
          const applied = extra
            .filter(isAppliedSource)
            .map((s: any, n: number) => ({ ...s, id: `src-${mod.id}-applied-${n + 1}` }));
          loggingService.info(`Step 5: applied-source top-up for ${mod.id}`, {
            added: applied.length,
          });
          moduleSources = [...moduleSources, ...applied];
        }

        loggingService.info(`Step 5: Module ${mod.id} complete`, {
          sourcesGenerated: moduleSources.length,
        });
        reportModuleDone();

        return moduleSources;
      } catch (moduleError) {
        loggingService.error(`Step 5: Error generating sources for module ${mod.id}`, {
          error: moduleError instanceof Error ? moduleError.message : String(moduleError),
        });
        return null;
      }
    };

    // Generate sources for ALL modules in PARALLEL (much faster!)
    const results = await Promise.all(
      modules.map((mod: any, i: number) => sourcesForModule(mod, i))
    );

    // A module whose request failed gets one more try on its own, once the others are done.
    // With four modules at once, one module's request failed in every run on 3-4 November 2026;
    // it then had no model-written sources at all, so no applied source, and failed Step 6.
    for (let i = 0; i < modules.length; i += 1) {
      if (results[i] !== null) continue;
      loggingService.warn(`Step 5: retrying sources for module ${modules[i].id} on its own`);
      results[i] = await sourcesForModule(modules[i], i);
    }

    // Combine all sources
    const allSources: any[] = results.flatMap((r) => r || []);

    loggingService.info('Step 5: PARALLEL generation complete', {
      totalSources: allSources.length,
      modulesProcessed: modules.length,
    });

    return { sources: allSources };
  }

  /**
   * Generate sources for a single module - smaller prompt, no timeout
   */
  private async generateSourcesForModule(moduleInfo: {
    moduleId: string;
    moduleTitle: string;
    mlos: { id: string; statement: string }[];
    topics: string[];
    independentHours: number;
    programTitle: string;
    academicLevel: string;
    /** The module's level, place and what earlier modules taught (services/moduleContext). */
    moduleContext?: string;
    industrySector: string;
    currentYear: number;
    fiveYearsAgo: number;
    workflowId?: string;
    /** Ask only for applied sources: the module's first answer had none. */
    appliedOnly?: boolean;
  }): Promise<any[]> {
    // Retrieve KB context for what this module teaches (services/moduleSourceQueries)
    const kbQueries = moduleSourceQueries(moduleInfo);

    const kbContexts = await retrieveKBContext(kbQueries, {
      maxResults: 8,
      minSimilarity: 0.5,
      // Occupational standards are sources for a module too; Step 5 could not see them.
      domains: ['standards', 'accreditations', 'Subject Books', 'competency-framework'],
      stage: 'step5',
      workflowId: moduleInfo.workflowId,
      moduleId: moduleInfo.moduleId,
    });

    const kbContextSection = formatKBContextForPrompt(kbContexts);

    const systemPrompt = `You are a senior academic librarian and research specialist with expertise in:
- Open access publishing and freely available scholarly resources
- APA 7th Edition citation format
- Source credibility assessment
- Professional body publications (SHRM, PMI, CIPD, ASCM, SFIA)
- Open access repositories (DOAJ, PubMed Central, arXiv, SSRN, Google Scholar)
- Industry research reports and practitioner publications
- Choosing resources that suit the level the programme is studied at

YOUR PRIMARY TASK: Generate HIGH-QUALITY sources that are **FREE TO ACCESS** online.

⚠️ CRITICAL REQUIREMENT: ALL sources MUST be freely accessible without payment.
Users should be able to click the link and read the full content immediately.

=== APPROVED SOURCE CATEGORIES ===

1. **open_access** - FREE peer-reviewed content (PRIORITY - use at least 2)
   ✓ DOAJ journals (doaj.org) - fully open access
   ✓ PubMed Central (ncbi.nlm.nih.gov/pmc) - free biomedical/health
   ✓ arXiv (arxiv.org) - free preprints in sciences
   ✓ SSRN (ssrn.com) - free business/social science papers
   ✓ Google Scholar (scholar.google.com) - link to free PDFs
   ✓ ResearchGate author uploads (researchgate.net)
   ✓ University institutional repositories (.edu domains)
   ✓ ERIC (eric.ed.gov) - free education research

2. **professional_body** - FREE resources from professional organisations
   ✓ SHRM (shrm.org) - free articles, toolkits, research
   ✓ PMI (pmi.org) - free articles and guides
   ✓ CIPD (cipd.org) - free factsheets and reports
   ✓ ASCM (ascm.org) - free resources
   ✓ ACAS (acas.org.uk) - free employment guides
   ✓ Gov.uk publications - all free
   ✓ ILO (ilo.org) - free international labour resources

3. **industry_report** - FREE business/industry publications (PRIORITY - use at least 1)
   ✓ Harvard Business Review (hbr.org) - many free articles
   ✓ McKinsey Insights (mckinsey.com/insights) - all free
   ✓ Deloitte Insights (deloitte.com/insights) - all free
   ✓ PwC publications (pwc.com) - all free
   ✓ BCG Insights (bcg.com) - all free
   ✓ MIT Sloan Management Review (sloanreview.mit.edu) - some free
   ✓ World Economic Forum reports (weforum.org) - all free
   ✓ Gartner free research (gartner.com) - selected free content

4. **government_research** - FREE official publications
   ✓ UK Government (gov.uk) - all free
   ✓ OECD iLibrary (oecd-ilibrary.org) - many free reports
   ✓ World Bank Open Knowledge (openknowledge.worldbank.org) - all free
   ✓ UN publications - most free
   ✓ EU publications (op.europa.eu) - all free

5. **academic_textbook** - Reference textbooks (cite but note access)
   - From reputable publishers (Pearson, McGraw-Hill, Sage, Routledge)
   - Note: Usually requires purchase, include only 1 max per module
   - Provide link to publisher page or free preview if available

**PROHIBITED SOURCES (NEVER use):**
❌ Wikipedia, encyclopaedias, dictionaries
❌ Personal blogs, Medium, LinkedIn articles
❌ Paywalled-only journals (no free version available)
❌ AI-generated or AI-summarised content
❌ Marketing materials, vendor sales collateral
❌ YouTube videos, podcasts, presentation slides
❌ Forum posts, Q&A sites (Quora, Stack Exchange)
❌ Unverifiable or anonymous sources
❌ Sources older than 5 years (unless seminal)

**FREE ACCESS VERIFICATION:**
Before including ANY source, verify it meets ONE of these criteria:
1. Full PDF freely downloadable (open access)
2. Full HTML article freely readable online
3. Official organisation resource page (professional bodies)
4. Government/international organisation publication
5. Author's institutional repository version

**RECENCY REQUIREMENTS:**
- Primary sources: ${moduleInfo.fiveYearsAgo}-${moduleInfo.currentYear} (within 5 years)
- Seminal works: May be older IF foundational and paired with recent source

**BALANCE REQUIREMENTS:**
- Per module: Mix of academic AND practical/applied sources
- At least 2 open access academic sources
- At least 1 industry/practitioner source (HBR, McKinsey, etc.)
- At most 1 professional body resource, and only from a body whose discipline matches the module
- Maximum 1 textbook (since these require purchase)

Use UK English spelling throughout.`;

    const userPrompt = `Generate 5-6 HIGH-QUALITY **FREE TO ACCESS** sources for this specific module.

⚠️ CRITICAL: Every source URL MUST lead to FREE, full-text content. No paywalls!

${kbContextSection}${kbContexts.some((c) => c.url) ? KB_CITATION_INSTRUCTION : ''}

=== PROGRAMME CONTEXT ===

PROGRAMME TITLE: ${moduleInfo.programTitle}
INDUSTRY SECTOR: ${moduleInfo.industrySector}

${moduleInfo.moduleContext || `ACADEMIC LEVEL: ${moduleInfo.academicLevel}`}

=== MODULE DETAILS ===

**MODULE: ${moduleInfo.moduleId} - ${moduleInfo.moduleTitle}**
Independent Study Hours: ${moduleInfo.independentHours} hours

**MODULE LEARNING OUTCOMES (MLOs):**
${moduleInfo.mlos.map((mlo) => `  - ${mlo.id}: ${mlo.statement}`).join('\n')}

**KEY TOPICS:**
${moduleInfo.topics.length > 0 ? moduleInfo.topics.map((t) => `  - ${t}`).join('\n') : '  - General module topics based on title and MLOs'}

=== GENERATION REQUIREMENTS ===

Generate EXACTLY 5-6 sources with this MANDATORY distribution:
- **2-3 Open Access academic sources** (SSRN, PubMed Central, DOAJ, ResearchGate, ERIC)
- **1-2 Industry/Practitioner sources** (McKinsey, HBR, Deloitte, BCG, PwC)
- **1 Professional Body resource — ONLY where a professional body genuinely covers this
  module's subject.** Choose the body for THIS discipline: CIPD or SHRM for people, HR and
  employment; CFA, ACCA or CIMA for finance and accounting; CIM for marketing; ASCM or CIPS
  for operations and supply chain; PMI for project management; BCS for computing; RSS for
  statistics; an equivalent body for any other field. If no professional body genuinely
  covers this module, generate a third open-access academic source instead — do NOT reach
  for an HR body to fill the slot. Prefer bodies with international standing over those
  whose guidance applies to one country only.
- **0-1 Reference textbook** (optional, mark as "requires_purchase")

=== VERIFIED FREE SOURCE DOMAINS ===

Use ONLY these domains for free sources (URLs will actually work):

**Open Access Academic:**
- ssrn.com/abstract/XXXXXXX (Social Science Research Network)
- ncbi.nlm.nih.gov/pmc/articles/PMCXXXXXX (PubMed Central)
- arxiv.org/abs/XXXX.XXXXX (arXiv preprints)
- eric.ed.gov/?id=EJXXXXXX (ERIC education research)
- researchgate.net/publication/XXXXXXXXX (author uploads)
- scholar.google.com (link to free PDF versions)

**Industry/Business (all FREE):**
- mckinsey.com/capabilities/... or mckinsey.com/industries/...
- hbr.org/YYYY/MM/article-title (many free HBR articles)
- deloitte.com/insights/...
- pwc.com/gx/en/... (PwC global publications)
- bcg.com/publications/...
- weforum.org/publications/...

**Professional Bodies (all FREE):**
- shrm.org/topics-tools/... (SHRM resources)
- cipd.org/knowledge/factsheets/... (CIPD factsheets)
- pmi.org/learning/library/... (PMI articles)
- acas.org.uk/... (ACAS guidance)
- gov.uk/government/publications/... (UK Gov)

**FOR EACH SOURCE PROVIDE:**

1. **IDENTIFICATION:**
   - id: "src-${moduleInfo.moduleId}-1", "src-${moduleInfo.moduleId}-2", etc.
   - title: Full title exactly as published
   - authors: ["Surname, Initial."] format

2. **PUBLICATION DETAILS:**
   - year: ${moduleInfo.fiveYearsAgo}-${moduleInfo.currentYear} (within 5 years)
   - publisher: Journal/organisation name
   - doi: If available (format: "10.xxxx/xxxxx")

3. **ACCESS INFORMATION (CRITICAL):**
   - url: Direct URL to FREE full-text content
   - accessStatus: "free_access" | "open_access" | "requires_purchase"
   - accessNote: Brief note on how to access (e.g., "Full PDF available", "Free registration required")

4. **APA 7TH CITATION:**
   *Open Access Article:*
   Author, A. A. (Year). Title. Journal Name. https://doi.org/xxxxx
   
   *Industry Report:*
   Organisation. (Year). Title. https://url
   
   *Professional Body:*
   Organisation. (Year). Title. Retrieved from https://url

5. **CLASSIFICATION:**
   - category: "open_access" | "industry_report" | "professional_body" | "government_research" | "academic_textbook"
   - type: "academic" | "applied" | "industry"
   - complexityLevel: "introductory" | "intermediate" | "advanced"

6. **CURRICULUM MAPPING:**
   - moduleId: "${moduleInfo.moduleId}"
   - linkedMLOs: ["${moduleInfo.mlos[0]?.id || 'M1-LO1'}", "${moduleInfo.mlos[1]?.id || 'M1-LO2'}"]
   - relevantTopics: Array of relevant topic names

7. **COMPLIANCE:**
   - complianceBadges: { freeAccess: true/false, peerReviewed: true/false, recent: true/false }
   - estimatedReadingHours: 0.5-2 hours typical

=== OUTPUT FORMAT ===

Return ONLY valid JSON:
{
  "sources": [
    {
      "id": "src-${moduleInfo.moduleId}-1",
      "title": "The Future of Work: How Organisations Are Adapting",
      "authors": ["McKinsey Global Institute"],
      "year": ${moduleInfo.currentYear - 1},
      "publisher": "McKinsey & Company",
      "citation": "McKinsey Global Institute. (${moduleInfo.currentYear - 1}). The future of work: How organisations are adapting. McKinsey & Company. https://www.mckinsey.com/capabilities/people-and-organizational-performance/our-insights/future-of-work",
      "url": "https://www.mckinsey.com/capabilities/people-and-organizational-performance/our-insights/future-of-work",
      "category": "industry_report",
      "type": "applied",
      "accessStatus": "free_access",
      "accessNote": "Full report freely available online",
      "complianceBadges": {
        "freeAccess": true,
        "peerReviewed": false,
        "recent": true
      },
      "moduleId": "${moduleInfo.moduleId}",
      "linkedMLOs": ["${moduleInfo.mlos[0]?.id || 'M1-LO1'}"],
      "relevantTopics": ["Future of Work", "Organisational Change"],
      "complexityLevel": "intermediate",
      "estimatedReadingHours": 1.5
    },
    {
      "id": "src-${moduleInfo.moduleId}-2",
      "title": "Employee Engagement: A Review of Current Research",
      "authors": ["Saks, A. M."],
      "year": ${moduleInfo.currentYear - 2},
      "publisher": "SSRN Electronic Journal",
      "doi": "10.2139/ssrn.XXXXXXX",
      "citation": "Saks, A. M. (${moduleInfo.currentYear - 2}). Employee engagement: A review of current research. SSRN. https://ssrn.com/abstract=XXXXXXX",
      "url": "https://ssrn.com/abstract=XXXXXXX",
      "category": "open_access",
      "type": "academic",
      "accessStatus": "open_access",
      "accessNote": "Free download from SSRN",
      "complianceBadges": {
        "freeAccess": true,
        "peerReviewed": true,
        "recent": true
      },
      "moduleId": "${moduleInfo.moduleId}",
      "linkedMLOs": ["${moduleInfo.mlos[0]?.id || 'M1-LO1'}", "${moduleInfo.mlos[1]?.id || 'M1-LO2'}"],
      "relevantTopics": ["Employee Engagement"],
      "complexityLevel": "advanced",
      "estimatedReadingHours": 1.0
    },
    {
      "id": "src-${moduleInfo.moduleId}-3",
      "title": "[Guidance published by the professional body for ${moduleInfo.moduleTitle}]",
      "authors": ["[the professional body whose discipline is ${moduleInfo.moduleTitle}]"],
      "year": ${moduleInfo.currentYear},
      "publisher": "[that body's full name]",
      "citation": "[Body]. (${moduleInfo.currentYear}). [Title]. Retrieved from [url]",
      "url": "[the body's own site]",
      "category": "professional_body",
      "type": "applied",
      "accessStatus": "free_access",
      "accessNote": "Free resource, registration may be required",
      "complianceBadges": {
        "freeAccess": true,
        "peerReviewed": false,
        "recent": true
      },
      "moduleId": "${moduleInfo.moduleId}",
      "linkedMLOs": ["${moduleInfo.mlos[1]?.id || 'M1-LO2'}"],
      "relevantTopics": ["[a topic of THIS module]"],
      "complexityLevel": "introductory",
      "estimatedReadingHours": 0.5
    }
  ]
}

=== CRITICAL REQUIREMENTS ===

✓ ALL URLs must lead to FREE content (test by clicking - no paywall!)
✓ Use ONLY the verified domains listed above for free sources, or the URL shown with a knowledge-base passage
✓ Include at least 2 industry/practitioner sources (McKinsey, HBR, Deloitte, etc.); a knowledge-base document cited as above counts as one
✓ Include a professional body resource ONLY if one genuinely covers this module's discipline;
  otherwise substitute a third open-access academic source
✓ Mark any textbooks clearly as "requires_purchase" in accessStatus
✓ Proper APA 7th formatting for all citations
✓ All sources must directly support the MLOs for ${moduleInfo.moduleTitle}
✓ Balance academic rigour with practical application`;

    try {
      const prompt = moduleInfo.appliedOnly
        ? `${userPrompt}\n\n${APPLIED_ONLY_INSTRUCTION}`
        : userPrompt;
      const response = await openaiService.generateContent(prompt, systemPrompt, {
        // Reasoning counts against this budget. At 32,000 the other modules used 22,000-25,000
        // and one module of each run on 3-12 November ran out and returned nothing.
        maxTokens: 64000,
        timeout: 900000, // 15 minutes, for the larger budget
      });

      const parsed = this.parseJSON(response, `step5-${moduleInfo.moduleId}`);

      // Ensure moduleId is set correctly on all sources
      const sources = (parsed.sources || []).map((s: any) => ({
        ...s,
        moduleId: moduleInfo.moduleId,
      }));

      // Which sources are documents the model was given, decided by URL here, not by the model;
      // those take their details from the store.
      const marked = markKnowledgeBaseSources(sources, kbContexts);
      // Approved stored documents found for this module are added here, for review, whether or
      // not the model cited them: shown them with their URLs and told it may cite them, it did
      // not (programme-expansion audit, doc 11 section 5).
      const stored = knowledgeBaseSources(kbContexts, marked, moduleInfo.moduleId);
      // Checked after the store's details are in. The model's own claim used to stand unless it
      // said false.
      return [...marked, ...stored].map((s) => ({
        ...s,
        agiCompliant: sourceCompliant(s, new Date().getFullYear()),
      }));
    } catch (error) {
      loggingService.error(`Error generating sources for module ${moduleInfo.moduleId}`, {
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  /**
   * Generate Step 6 content using BATCH-WISE generation per module
   * This prevents timeouts by generating readings for one module at a time
   */
  private async generateStep6Content(workflow: ICurriculumWorkflow): Promise<any> {
    const modules = workflow.step4?.modules || [];
    const sources = workflow.step5?.sources || [];
    const programTitle = workflow.step1?.programTitle || 'Program';

    // Build source list by module
    const sourcesByModule: Record<string, any[]> = {};
    for (const source of sources) {
      const modId = source.moduleId || 'unassigned';
      if (!sourcesByModule[modId]) sourcesByModule[modId] = [];
      sourcesByModule[modId].push(source);
    }

    loggingService.info('Step 6: Starting PARALLEL BATCH generation', {
      totalModules: modules.length,
      totalSources: sources.length,
    });

    const framing = programmeFraming(workflow.step1);

    // Generate readings for ALL modules in PARALLEL (much faster!)
    const modulePromises = modules.map(async (mod: any, i: number) => {
      // A module with no Step 5 sources used to be given the first ten sources of the whole
      // programme, so its reading list came from other modules' material. It now gets none,
      // and says why, so the gap is fixed in Step 5 rather than hidden here.
      const modSources = sourcesByModule[mod.id] || [];
      if (!modSources.length) {
        return {
          readings: [],
          summary: null,
          failure: {
            moduleId: mod.id,
            moduleTitle: mod.title,
            message: 'Step 5 found no sources for this module, so no reading list can be built',
          },
        };
      }
      const moduleInfo = {
        moduleId: mod.id,
        moduleTitle: mod.title,
        independentHours: mod.selfStudyHours || mod.independentHours || 0,
        budget: readingBudgetFor(mod),
        topics: (mod.topics || [])
          .map((t: any) => (typeof t === 'string' ? t : t?.title || ''))
          .filter(Boolean),
        mlos: (mod.mlos || []).map((mlo: any) => ({ id: mlo.id, statement: mlo.statement })),
        sources: modSources,
        programTitle,
        framingPhrase: framing.phrase,
        levelLine: framing.level
          ? `EQF level ${framing.level} (${framing.typeLabel})`
          : `${framing.typeLabel}; level not recorded`,
        moduleContext: moduleContextBlock(workflow, mod),
      };

      loggingService.info(`Step 6: Starting module ${i + 1}/${modules.length}`, {
        moduleId: mod.id,
        moduleTitle: mod.title,
      });

      try {
        const moduleReadings = await this.generateReadingsForModule(moduleInfo);

        loggingService.info(`Step 6: Module ${mod.id} complete`, {
          readingsGenerated: moduleReadings.readings.length,
        });

        return moduleReadings;
      } catch (firstError) {
        // Retry once before giving up. Most failures here are transient - a truncated JSON
        // response or a rate limit - and a single retry recovers them.
        loggingService.warn(`Step 6: Retrying readings for module ${mod.id}`, {
          error: firstError instanceof Error ? firstError.message : String(firstError),
        });
        try {
          const retried = await this.generateReadingsForModule(moduleInfo);
          loggingService.info(`Step 6: Module ${mod.id} recovered on retry`, {
            readingsGenerated: retried.readings.length,
          });
          return retried;
        } catch (retryError) {
          // Still failed. Returning an empty result used to be the end of it: the module
          // simply vanished from the reading lists, the step reported success, and the
          // author found out by noticing a module missing from the exported document. It
          // now records the failure where they can see it.
          loggingService.error(`Step 6: Gave up on readings for module ${mod.id}`, {
            error: retryError instanceof Error ? retryError.message : String(retryError),
          });
          return {
            readings: [],
            summary: null,
            failure: {
              moduleId: mod.id,
              moduleTitle: mod.title,
              message: retryError instanceof Error ? retryError.message : String(retryError),
            },
          };
        }
      }
    });

    // Wait for ALL modules to complete in parallel
    const results = await Promise.all(modulePromises);

    // Combine results
    const allReadings: any[] = [];
    const moduleSummaries: any[] = [];

    const failures: any[] = [];
    for (const result of results) {
      allReadings.push(...(result.readings || []));
      if (result.summary) {
        moduleSummaries.push(result.summary);
      }
      if ((result as any).failure) failures.push((result as any).failure);
    }

    if (failures.length > 0) {
      loggingService.error('Step 6: modules with no reading list', {
        count: failures.length,
        modules: failures.map((f) => f.moduleId),
      });
    }

    loggingService.info('Step 6: PARALLEL generation complete', {
      totalReadings: allReadings.length,
      modulesProcessed: moduleSummaries.length,
    });

    return {
      readings: allReadings,
      moduleSummaries,
      failedModules: failures,
    };
  }

  /**
   * Generate readings for a single module - FULL DETAILED prompt, batch-wise to prevent timeout
   */
  private async generateReadingsForModule(moduleInfo: {
    moduleId: string;
    moduleTitle: string;
    independentHours: number;
    budget: { minutes: number; basis: string };
    topics: string[];
    mlos: { id: string; statement: string }[];
    sources: any[];
    programTitle: string;
    framingPhrase: string;
    levelLine: string;
    /** The module's level, place and what earlier modules taught (services/moduleContext). */
    moduleContext?: string;
  }): Promise<{ readings: any[]; summary: any }> {
    // Rejin's audit (17 October 2026): chapters and "realistic estimates" of page ranges for
    // sources the model had never seen; 9-14 readings from 5-6 sources; a 50%/65% budget that
    // ignored Step 4's reading hours; an assumed 8-10 week module; "required for assessments"
    // and "distinction-level work" before any assessment or grading scheme existed; module
    // topics never sent; and "Academic: undefined" printed for every source. What the model
    // returns is now held to the Step 5 records in code (services/readingCuration).
    const describe = (s: any) => {
      const badges = s.complianceBadges || {};
      const yesNo = (v: unknown) => (v === true ? 'yes' : v === false ? 'no' : 'not recorded');
      const abstract = typeof s.abstract === 'string' ? s.abstract.trim() : '';
      return [
        `**${s.id}: "${s.title}"**`,
        `- Authors: ${Array.isArray(s.authors) ? s.authors.join(', ') : s.authors || 'Unknown'}`,
        `- Year: ${s.year || 'not recorded'}`,
        `- Category: ${s.category || 'not recorded'}; type: ${s.type || 'not recorded'}`,
        `- Complexity: ${sourceComplexity(s) || 'not assessed'}`,
        `- Peer-reviewed: ${yesNo(badges.peerReviewed)}; free full text: ${yesNo(badges.fullTextAvailable)}${badges.verifiedVia ? `; verified via ${badges.verifiedVia}` : ''}`,
        `- Linked MLOs (Step 5): ${s.linkedMLOs?.join(', ') || 'none'}`,
        `- Relevant topics (Step 5): ${
          (s.relevantTopics || [])
            .map((t: any) => (typeof t === 'string' ? t : t?.title))
            .filter(Boolean)
            .join('; ') || 'none'
        }`,
        Array.isArray(s.chapters) && s.chapters.length
          ? `- Chapters (from the source record): ${s.chapters.map((c: any) => (typeof c === 'string' ? c : c?.title)).join('; ')}`
          : '- Chapters and pages: not known',
        abstract
          ? `- Abstract: ${abstract.slice(0, 500)}${abstract.length > 500 ? '…' : ''}`
          : '- Abstract: not available',
      ].join('\n');
    };

    const systemPrompt = `You are an academic librarian curating the reading list for one module of ${moduleInfo.framingPhrase}. You choose which of the module's verified sources learners should read, and why. You do not have the sources' texts, so you do not state chapters, sections or page numbers unless the source record below lists them.

=== CLASSIFICATION ===

CORE (required): every learner reads these. They directly support specific MLOs (linkedMLOs required).
SUPPLEMENTARY (recommended): they deepen understanding or offer an alternative perspective; optional.

The institution's reading-list rule is 3-6 core and 4-8 supplementary readings a module. Aim for it, using each source at most once: never split one article or report into several readings to make up a count. If the module has fewer sources than that needs, use them all and do not pad; if it has more, leave out the sources that serve the module least. Choose the split between core and supplementary to fit the rule (the split is also checked afterwards).

=== READING TIME ===

Estimate the minutes a learner needs for each reading, at about 200 words a minute adjusted for density. The length of most sources is not recorded, so this is your estimate and will be shown as one. Keep the total within the module's reading budget.

=== SEQUENCE ===

Do not assign weeks: the teaching schedule is set later. Give each reading a relative sequence: "foundation" (read first), "development", or "extension" (read last or optionally).

=== FOR EACH READING STATE ===
- focusAreas: what to concentrate on in the work, in terms of the module's topics
- whyThisReading: how it supports the linked MLOs

Use UK English spelling throughout (e.g., "organisation", "behaviour", "analyse").`;

    const userPrompt = `Curate the reading list for this module.

=== PROGRAMME ===

PROGRAMME: ${moduleInfo.programTitle} (${moduleInfo.levelLine})

${moduleInfo.moduleContext || ''}

=== MODULE: ${moduleInfo.moduleId} - ${moduleInfo.moduleTitle} ===

READING BUDGET: ${moduleInfo.budget.minutes} minutes (${moduleInfo.budget.basis}). Independent study in total: ${moduleInfo.independentHours} hours.

MODULE TOPICS (Step 4):
${moduleInfo.topics.map((t) => `- ${t}`).join('\n') || '- None recorded'}

MODULE LEARNING OUTCOMES (MLOs):
${moduleInfo.mlos.map((mlo) => `- ${mlo.id}: ${mlo.statement}`).join('\n')}

=== THIS MODULE'S VERIFIED SOURCES FROM STEP 5 (${moduleInfo.sources.length}) ===

${moduleInfo.sources.map(describe).join('\n\n')}

=== OUTPUT FORMAT ===

Return ONLY valid JSON:
{
  "readings": [
    {
      "id": "r-${moduleInfo.moduleId}-core-1",
      "sourceId": "${moduleInfo.sources[0]?.id || 'src-1'}",
      "category": "core",
      "focusAreas": "What to concentrate on, in terms of the module's topics",
      "whyThisReading": "How it supports the linked MLOs",
      "complexity": "introductory | intermediate | advanced",
      "estimatedReadingMinutes": 60,
      "sequence": "foundation",
      "linkedMLOs": ["${moduleInfo.mlos[0]?.id || 'M1-LO1'}"],
      "mloRelevance": "high | medium | low"
    }
  ]
}

RULES:
- sourceId must be one of the ids listed above; each at most once
- Every core reading has linkedMLOs
- Do not write titles, authors, citations, chapters, pages or compliance badges: they are taken from the Step 5 records
- Do not refer to assessments or grades: they are designed in later steps`;

    try {
      const response = await openaiService.generateContent(userPrompt, systemPrompt, {
        maxTokens: 32000, // Good size for detailed single-module reading list
        timeout: 600000, // 10 minutes
        responseFormat: 'json_object',
      });

      const parsed = this.parseJSON(response, `step6-${moduleInfo.moduleId}`);
      // Which readings are core is set in code, inside the institution's 3-6 / 4-8 ranges.
      const readings = balanceCoreSupplementary(
        topUpReadings(
          tidyModuleReadings(parsed.readings, moduleInfo.sources),
          moduleInfo.sources,
          MIN_READINGS
        )
      );

      return {
        readings,
        summary: moduleReadingSummary(moduleInfo.moduleId, readings, moduleInfo.budget),
      };
    } catch (error) {
      loggingService.error(`Error generating readings for module ${moduleInfo.moduleId}`, {
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  /**
   * Generate Step 7 content using BATCH-WISE generation
   * - Generate quizzes for each module separately (prevents timeout)
   * - Generate final exam pool separately
   */
  private async generateStep7Content(workflow: ICurriculumWorkflow, blueprint: any): Promise<any> {
    const modules = workflow.step4?.modules || [];
    const questionsPerModule = blueprint.questionsPerQuiz * blueprint.bankMultiplier;
    const finalPoolSize = blueprint.questionsForFinal * blueprint.bankMultiplier;
    const programTitle = workflow.step1?.programTitle || 'Program';
    const academicLevel = workflow.step1?.academicLevel || 'Level 5';
    const industrySector = workflow.step1?.targetLearner?.industrySector || 'general';

    // Get readings and case studies for context
    const readings = workflow.step6?.readings || [];
    const caseStudies = workflow.step8?.caseStudies || [];
    const plos = workflow.step3?.outcomes || [];

    loggingService.info('Step 7: Starting SEQUENTIAL assessment generation', {
      totalModules: modules.length,
      questionsPerModule,
      finalPoolSize,
    });

    // Generate quiz questions SEQUENTIALLY to avoid Render proxy timeout and OpenAI rate limits
    const allQuestions: any[] = [];
    const allClozeQuestions: any[] = [];

    for (let i = 0; i < modules.length; i++) {
      const mod = modules[i];
      const modReadings = readings.filter(
        (r: any) => r.moduleId === mod.id && r.category === 'core'
      );

      loggingService.info(`Step 7: Starting quiz for module ${i + 1}/${modules.length}`, {
        moduleId: mod.id,
        moduleTitle: mod.title,
      });

      try {
        const moduleQuiz = await this.generateModuleQuiz({
          module: mod,
          moduleIndex: i,
          coreReadings: modReadings.slice(0, 3).map((r: any) => r.title),
          questionsPerModule,
          blueprint,
          programTitle,
          academicLevel,
          industrySector,
          moduleContext: moduleContextBlock(workflow, i),
        });

        loggingService.info(`Step 7: Module ${mod.id} quiz complete`, {
          questionsGenerated: moduleQuiz.questions?.length || 0,
        });

        allQuestions.push(...(moduleQuiz.questions || []));
        if (blueprint.enableCloze) {
          allClozeQuestions.push(...(moduleQuiz.clozeQuestions || []));
        }
      } catch (moduleError) {
        loggingService.error(`Step 7: Error generating quiz for module ${mod.id}`, {
          error: moduleError instanceof Error ? moduleError.message : String(moduleError),
        });
        // Continue with next module even if one fails
      }

      // Delay between modules to avoid rate limiting
      if (i < modules.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }

    // Generate final exam pool (can run in parallel with quizzes but we do it after to avoid rate limits)
    loggingService.info('Step 7: Generating final exam pool');
    let finalExamPool: any[] = [];
    try {
      finalExamPool = await this.generateFinalExamPool({
        modules,
        plos,
        existingQuestionIds: allQuestions.map((q: any) => q.id),
        finalPoolSize,
        blueprint,
        programTitle,
        academicLevel,
        industrySector,
      });
      loggingService.info('Step 7: Final exam pool complete', {
        questionsGenerated: finalExamPool.length,
      });
    } catch (finalError) {
      loggingService.error('Step 7: Error generating final exam pool', {
        error: finalError instanceof Error ? finalError.message : String(finalError),
      });
    }

    loggingService.info('Step 7: BATCH-WISE generation complete', {
      totalQuizQuestions: allQuestions.length,
      totalClozeQuestions: allClozeQuestions.length,
      finalExamQuestions: finalExamPool.length,
    });

    return {
      questionBank: allQuestions,
      finalExamPool,
      clozeQuestions: allClozeQuestions,
    };
  }

  /**
   * Generate quiz questions for a single module - FULL DETAILED prompt
   */
  private async generateModuleQuiz(params: {
    module: any;
    moduleIndex: number;
    coreReadings: string[];
    questionsPerModule: number;
    blueprint: any;
    programTitle: string;
    academicLevel: string;
    industrySector: string;
    moduleContext?: string;
  }): Promise<{ questions: any[]; clozeQuestions: any[] }> {
    const {
      module: mod,
      moduleIndex,
      coreReadings,
      questionsPerModule,
      blueprint,
      programTitle,
      academicLevel,
      industrySector,
    } = params;

    const modSettings = blueprint.moduleSettings?.find((s: any) => s.moduleId === mod.id);
    const bloomEmphasis = modSettings?.bloomEmphasis || ['apply', 'analyse'];
    const mlosCovered = modSettings?.mlosCovered || mod.mlos?.map((mlo: any) => mlo.id) || [];

    const systemPrompt = `You are a senior assessment designer specialising in auto-gradable assessments for the programme "${programTitle}". Your expertise includes:
- Multiple Choice Question (MCQ) design principles
- Bloom's Taxonomy alignment in assessment
- Distractor analysis and plausibility
- Item difficulty calibration
- MLO and PLO assessment mapping

=== MCQ DESIGN PRINCIPLES ===

**EFFECTIVE STEM WRITING:**
- Focus on ONE concept per question
- Use clear, precise language (no ambiguity)
- Avoid negative phrasing when possible
- Include all relevant context in the stem
- Pitch complexity to the specified Bloom's level

**OPTION CONSTRUCTION:**
- Exactly 4 options: A, B, C, D
- ONE correct answer (the key)
- THREE plausible distractors
- All options should be:
  * Similar length and grammatical structure
  * Mutually exclusive
  * Ordered logically (alphabetical, numerical, chronological)

**DISTRACTOR QUALITY:**
Effective distractors represent:
- Common misconceptions
- Partially correct answers
- Answers from adjacent topics
- Errors from incomplete understanding
- NOT obviously wrong answers

**RATIONALE REQUIREMENTS (50-100 words):**
Each question must include a comprehensive rationale that:
- Explains WHY the correct answer is correct
- Explains WHY each distractor is plausible but wrong
- Identifies the common error pattern each distractor targets
- Provides learning value for students who answer incorrectly

=== BLOOM'S LEVEL ALIGNMENT ===

**REMEMBER (Easy):**
- Recall of facts, definitions, terminology
- "What is...", "Which term describes...", "Name the..."

**UNDERSTAND (Easy-Medium):**
- Explain concepts, interpret meaning
- "What does this mean...", "Explain why...", "Interpret..."

**APPLY (Medium):**
- Use knowledge in new situations
- "Calculate...", "Apply the concept to...", "Given this scenario..."

**ANALYSE (Medium-Hard):**
- Break down, examine relationships
- "What caused...", "Compare and contrast...", "Identify the relationship..."

**EVALUATE (Hard):**
- Make judgments, critique
- "Which option is most effective...", "Evaluate the approach...", "Critique..."

**CREATE (Hard):**
- Synthesise, design new solutions
- "What combination would...", "Design an approach to...", "Propose..."

=== AUTO-GRADABILITY REQUIREMENTS ===
✓ MCQ with single correct answer only
✓ Optional: Fill-in-blank (Cloze) with defined acceptable answers
✗ NO essays, short answers, or manually graded items
✗ NO "all of the above" or "none of the above"

Use UK English spelling throughout (e.g., "analyse", "organisation", "behaviour").`;

    const userPrompt = `Generate ${questionsPerModule} high-quality MCQ questions for this specific module.

=== PROGRAMME CONTEXT ===

PROGRAMME TITLE: ${programTitle}
ACADEMIC LEVEL: ${academicLevel}
INDUSTRY SECTOR: ${industrySector}
PASS MARK: ${blueprint.passMark}%

${params.moduleContext || ''}

=== MODULE: ${mod.id} - ${mod.title} ===

Module Code: ${mod.moduleCode || `MOD${moduleIndex + 1}`}
Total Hours: ${mod.totalHours || 40}
Bloom's Emphasis: ${bloomEmphasis.join(', ')}
Core Readings: ${coreReadings.join('; ') || 'See Step 6'}

**MODULE LEARNING OUTCOMES (MLOs) TO ASSESS:**
${(mod.mlos || [])
  .filter((mlo: any) => mlosCovered.includes(mlo.id))
  .map((mlo: any) => `- ${mlo.id}: ${mlo.statement} [${mlo.bloomLevel}]`)
  .join('\n')}

**MODULE TOPICS:**
${(mod.topics || []).map((t: any) => `- ${t.id || t}: ${t.title || t}`).join('\n')}

=== QUIZ CONFIGURATION ===

- Questions to generate: ${questionsPerModule}
- Time limit per quiz: ${blueprint.timeLimitMinutes || 30} minutes
- Open book: ${blueprint.openBook ? 'Yes' : 'No'}
- Calculator allowed: ${blueprint.calculatorAllowed ? 'Yes' : 'No'}

=== GENERATION REQUIREMENTS ===

**DISTRIBUTE ${questionsPerModule} QUESTIONS ACROSS:**
- Difficulty: 30% Easy (${Math.round(questionsPerModule * 0.3)}), 50% Medium (${Math.round(questionsPerModule * 0.5)}), 20% Hard (${Math.round(questionsPerModule * 0.2)})
- Bloom's levels: Align with module emphasis (${bloomEmphasis.join(', ')})
- Coverage: ALL MLOs must have at least 1 question

**QUESTION STRUCTURE:**

1. **id**: Unique identifier (format: "q-${mod.id}-001", "q-${mod.id}-002", etc.)
2. **moduleId**: "${mod.id}"
3. **stem**: Clear question stem (one concept, no ambiguity, 20-80 words)
4. **options**: Exactly 4 options:
   [
     {"id": "A", "text": "Option text", "isCorrect": false, "explanation": "Why this is plausible but incorrect"},
     {"id": "B", "text": "Option text", "isCorrect": true, "explanation": "Why this is the correct answer"},
     {"id": "C", "text": "Option text", "isCorrect": false, "explanation": "Why this is plausible but incorrect"},
     {"id": "D", "text": "Option text", "isCorrect": false, "explanation": "Why this is plausible but incorrect"}
   ]
5. **correctOption**: The correct option ID ("A", "B", "C", or "D")
6. **rationale**: Comprehensive 50-100 word explanation
7. **linkedMLO**: MLO being assessed (e.g., "${mod.mlos?.[0]?.id || 'M1-LO1'}")
8. **bloomLevel**: remember | understand | apply | analyse | evaluate | create
9. **difficulty**: easy | medium | hard
10. **topicId**: Relevant topic from module
11. **contentArea**: Subject matter area

${
  blueprint.enableCloze
    ? `
**CLOZE QUESTIONS: Generate ${blueprint.clozeCountPerModule || 5} fill-in-blank questions**

Format:
{
  "id": "cloze-${mod.id}-001",
  "moduleId": "${mod.id}",
  "text": "The process of _____ analysis involves systematically identifying and evaluating _____.",
  "blanks": [
    {"id": "b1", "position": 1, "answer": "stakeholder", "alternatives": ["stakeholder"]},
    {"id": "b2", "position": 2, "answer": "interested parties", "alternatives": ["stakeholders", "key parties"]}
  ],
  "caseInsensitive": true,
  "linkedMLO": "${mod.mlos?.[0]?.id || 'M1-LO1'}",
  "bloomLevel": "remember",
  "difficulty": "easy"
}
`
    : ''
}

=== OUTPUT FORMAT ===

Return ONLY valid JSON:
{
  "questions": [
    {
      "id": "q-${mod.id}-001",
      "moduleId": "${mod.id}",
      "stem": "In strategic workforce planning, which of the following represents the PRIMARY purpose of conducting a skills gap analysis?",
      "options": [
        {
          "id": "A",
          "text": "To reduce headcount in underperforming departments",
          "isCorrect": false,
          "explanation": "This is a cost-cutting measure, not the primary purpose of skills gap analysis."
        },
        {
          "id": "B",
          "text": "To identify discrepancies between current workforce capabilities and future organisational requirements",
          "isCorrect": true,
          "explanation": "This correctly identifies the core purpose of skills gap analysis."
        },
        {
          "id": "C",
          "text": "To benchmark employee salaries against industry standards",
          "isCorrect": false,
          "explanation": "Salary benchmarking is a compensation activity, not skills gap analysis."
        },
        {
          "id": "D",
          "text": "To measure employee satisfaction with training programmes",
          "isCorrect": false,
          "explanation": "This is training evaluation, not gap analysis."
        }
      ],
      "correctOption": "B",
      "rationale": "Skills gap analysis is fundamentally about comparing where the organisation is (current capabilities) with where it needs to be (future requirements). Option B correctly identifies this comparative purpose. The distractors represent common misconceptions.",
      "linkedMLO": "${mod.mlos?.[0]?.id || 'M1-LO1'}",
      "bloomLevel": "understand",
      "difficulty": "medium",
      "topicId": "t1-1",
      "contentArea": "Workforce Planning"
    }
  ]${
    blueprint.enableCloze
      ? `,
  "clozeQuestions": [
    {
      "id": "cloze-${mod.id}-001",
      "moduleId": "${mod.id}",
      "text": "The process of _____ analysis involves systematically identifying key _____.",
      "blanks": [
        {"id": "b1", "position": 1, "answer": "stakeholder", "alternatives": ["stakeholder"]},
        {"id": "b2", "position": 2, "answer": "parties", "alternatives": ["stakeholders", "groups"]}
      ],
      "caseInsensitive": true,
      "linkedMLO": "${mod.mlos?.[0]?.id || 'M1-LO1'}",
      "bloomLevel": "remember",
      "difficulty": "easy"
    }
  ]`
      : ''
  }
}

CRITICAL REQUIREMENTS:
- Questions must be specific to ${mod.title}, not generic
- All distractors must be plausible (represent real misconceptions)
- Rationales must be comprehensive and educational
- Every MLO must have at least one question
- UK English spelling throughout`;

    try {
      const response = await openaiService.generateContent(userPrompt, systemPrompt, {
        maxTokens: 32000, // Good size for single module quiz
        timeout: 600000, // 10 minutes per module — GPT-5.2 high thinking needs more time
      });

      const parsed = this.parseJSON(response, `step7-quiz-${mod.id}`);
      return {
        questions: parsed.questions || [],
        clozeQuestions: parsed.clozeQuestions || [],
      };
    } catch (error) {
      loggingService.error(`Error generating quiz for module ${mod.id}`, {
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  /**
   * Generate final exam pool - FULL DETAILED prompt, separate from module quizzes
   */
  private async generateFinalExamPool(params: {
    modules: any[];
    plos: any[];
    existingQuestionIds: string[];
    finalPoolSize: number;
    blueprint: any;
    programTitle: string;
    academicLevel: string;
    industrySector: string;
  }): Promise<any[]> {
    const {
      modules,
      plos,
      existingQuestionIds,
      finalPoolSize,
      blueprint,
      programTitle,
      academicLevel,
      industrySector,
    } = params;

    const systemPrompt = `You are a senior assessment designer creating a FINAL EXAM question pool.
    
The final exam must:
- Test knowledge integration across multiple modules
- Use higher-order Bloom's levels (analyse, evaluate, create)
- Be MORE challenging than module quizzes
- Have NO OVERLAP with quiz questions

=== MCQ DESIGN FOR FINAL EXAMS ===

**STEM CHARACTERISTICS:**
- Complex scenarios requiring integration of multiple concepts
- Real-world professional situations
- Higher cognitive demand
- 40-100 words typical

**DIFFICULTY DISTRIBUTION:**
- 20% Easy (foundational recall across modules)
- 40% Medium (application and analysis)
- 40% Hard (evaluation and synthesis)

Use UK English spelling throughout.`;

    const userPrompt = `Generate ${finalPoolSize} FINAL EXAM questions for this programme.

=== PROGRAMME CONTEXT ===

PROGRAMME TITLE: ${programTitle}
ACADEMIC LEVEL: ${academicLevel}
INDUSTRY SECTOR: ${industrySector}
FINAL EXAM DURATION: ${blueprint.finalExamMinutes || 90} minutes

=== PROGRAMME LEARNING OUTCOMES (PLOs) ===

${plos.map((plo: any) => `- ${plo.id || plo.code}: ${plo.statement} [${plo.bloomLevel}]`).join('\n')}

=== MODULES COVERED ===

${modules
  .map(
    (mod: any, idx: number) => `
**Module ${idx + 1}: ${mod.id} - ${mod.title}**
MLOs: ${(mod.mlos || []).map((mlo: any) => mlo.id).join(', ')}
Topics: ${(mod.topics || [])
      .slice(0, 3)
      .map((t: any) => t.title || t)
      .join(', ')}
`
  )
  .join('\n')}

=== CRITICAL CONSTRAINTS ===

⚠️ EXISTING QUIZ QUESTION IDs (DO NOT DUPLICATE):
${existingQuestionIds.slice(0, 20).join(', ')}${existingQuestionIds.length > 20 ? '...' : ''}

The final exam pool must:
1. Have ZERO overlap with quiz questions
2. Test integrated knowledge from multiple modules
3. Map to PLOs (not just MLOs)
4. Use higher-order Bloom's levels predominantly

=== GENERATION REQUIREMENTS ===

Generate ${finalPoolSize} questions with:
- **id**: "q-final-001", "q-final-002", etc.
- **moduleId**: Primary module (can reference multiple)
- **linkedPLOs**: Array of PLO IDs tested
- **bloomLevel**: Emphasis on analyse, evaluate, create
- **difficulty**: 20% easy, 40% medium, 40% hard

=== OUTPUT FORMAT ===

Return ONLY valid JSON:
{
  "finalExamPool": [
    {
      "id": "q-final-001",
      "moduleId": "mod3",
      "stem": "An organisation is experiencing high turnover among mid-level managers. Analysis reveals competitive base pay but below-market total rewards. Which intervention would MOST effectively address this issue?",
      "options": [
        {"id": "A", "text": "Increase base salaries by 10%", "isCorrect": false, "explanation": "Base pay is already competitive."},
        {"id": "B", "text": "Implement comprehensive benefits and development programmes", "isCorrect": true, "explanation": "Addresses the actual gap in total rewards."},
        {"id": "C", "text": "Conduct exit interviews with departing managers", "isCorrect": false, "explanation": "Diagnostic, not intervention."},
        {"id": "D", "text": "Revise the performance management system", "isCorrect": false, "explanation": "Doesn't address total rewards gap."}
      ],
      "correctOption": "B",
      "rationale": "This scenario requires analysis of root cause and evaluation of intervention effectiveness. Option B directly addresses the identified gap.",
      "linkedMLO": "M3-LO2",
      "linkedPLOs": ["PLO3", "PLO4"],
      "bloomLevel": "evaluate",
      "difficulty": "hard",
      "contentArea": "Reward Management",
      "integratesModules": ["mod2", "mod3"]
    }
  ]
}

CRITICAL: Questions must require INTEGRATION of knowledge from multiple modules where appropriate.`;

    try {
      const response = await openaiService.generateContent(userPrompt, systemPrompt, {
        maxTokens: 48000, // Larger for comprehensive final exam pool
        timeout: 360000, // 6 minutes for final exam
      });

      const parsed = this.parseJSON(response, 'step7-final-exam');
      return parsed.finalExamPool || [];
    } catch (error) {
      loggingService.error('Error generating final exam pool', {
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  // Note: Steps 5, 6, 7 now use batch-wise generation to prevent timeouts
  // Step 8 and 9 still use single-call generation (can be converted later if needed)

  // Legacy code removed - using batch-wise generation above

  // Step 8 begins below (keeping original implementation for now)
  private async generateStep8ContentLegacyPlaceholder() {
    // Placeholder - will remove this when cleaning up
    return;
  }

  private async _unusedLegacyStep7() {
    // This legacy code has been removed and replaced with batch-wise generation
    return { questionBank: [], finalExamPool: [], clozeQuestions: [] };
  }

  /* LEGACY CODE - COMMENTED OUT (batch-wise generation is now used)
- Multiple Choice Question (MCQ) design principles
- Bloom's Taxonomy alignment in assessment
- Distractor analysis and plausibility
- Item difficulty calibration
- MLO and PLO assessment mapping

=== MCQ DESIGN PRINCIPLES ===

**EFFECTIVE STEM WRITING:**
- Focus on ONE concept per question
- Use clear, precise language (no ambiguity)
- Avoid negative phrasing when possible
- Include all relevant context in the stem
- Pitch complexity to the specified Bloom's level

**OPTION CONSTRUCTION:**
- Exactly 4 options: A, B, C, D
- ONE correct answer (the key)
- THREE plausible distractors
- All options should be:
  * Similar length and grammatical structure
  * Mutually exclusive
  * Ordered logically (alphabetical, numerical, chronological)

**DISTRACTOR QUALITY:**
Effective distractors represent:
- Common misconceptions
- Partially correct answers
- Answers from adjacent topics
- Errors from incomplete understanding
- NOT obviously wrong answers

**RATIONALE REQUIREMENTS (50-100 words):**
Each question must include a comprehensive rationale that:
- Explains WHY the correct answer is correct
- Explains WHY each distractor is plausible but wrong
- Identifies the common error pattern each distractor targets
- Provides learning value for students who answer incorrectly

=== BLOOM'S LEVEL ALIGNMENT ===

**REMEMBER (Easy):**
- Recall of facts, definitions, terminology
- "What is...", "Which term describes...", "Name the..."

**UNDERSTAND (Easy-Medium):**
- Explain concepts, interpret meaning
- "What does this mean...", "Explain why...", "Interpret..."

**APPLY (Medium):**
- Use knowledge in new situations
- "Calculate...", "Apply the concept to...", "Given this scenario..."

**ANALYSE (Medium-Hard):**
- Break down, examine relationships
- "What caused...", "Compare and contrast...", "Identify the relationship..."

**EVALUATE (Hard):**
- Make judgments, critique
- "Which option is most effective...", "Evaluate the approach...", "Critique..."

**CREATE (Hard):**
- Synthesise, design new solutions
- "What combination would...", "Design an approach to...", "Propose..."

=== AUTO-GRADABILITY REQUIREMENTS ===
✓ MCQ with single correct answer only
✓ Optional: Fill-in-blank (Cloze) with defined acceptable answers
✗ NO essays, short answers, or manually graded items
✗ NO "all of the above" or "none of the above"

Use UK English spelling throughout (e.g., "analyse", "organisation", "behaviour").`;

    const userPrompt = `Generate comprehensive auto-gradable assessment question banks for this programme.

${kbContextSection}

=== PROGRAMME CONTEXT ===

PROGRAMME TITLE: ${programTitle}
ACADEMIC LEVEL: ${academicLevel}
INDUSTRY SECTOR: ${industrySector}
PASS MARK: ${blueprint.passMark}%

=== ASSESSMENT BLUEPRINT ===

**QUIZ CONFIGURATION:**
- Questions per quiz: ${blueprint.questionsPerQuiz}
- Bank multiplier: ${blueprint.bankMultiplier}×
- Total questions per module: ${questionsPerModule}
- Time limit per quiz: ${blueprint.timeLimitMinutes || 30} minutes
- Open book: ${blueprint.openBook ? 'Yes' : 'No'}

**FINAL EXAM CONFIGURATION:**
- Questions for final: ${blueprint.questionsForFinal}
- Final exam bank size: ${finalPoolSize}
- Final exam duration: ${blueprint.finalExamMinutes || 90} minutes
- CRITICAL: Final exam pool must be SEPARATE (no overlap with quizzes)

**ADDITIONAL SETTINGS:**
${blueprint.enableCloze ? `- Include ${blueprint.clozeCountPerModule || 5} Cloze questions per module` : '- Cloze questions: Disabled'}
- Calculator allowed: ${blueprint.calculatorAllowed ? 'Yes' : 'No'}
- Randomisation: ${blueprint.randomise ? 'Enabled' : 'Disabled'}

=== PROGRAMME LEARNING OUTCOMES (PLOs) ===

${plos.map((plo: any) => `- ${plo.id || plo.code}: ${plo.statement} [${plo.bloomLevel}]`).join('\n')}

=== MODULES AND MLOs ===

${moduleInfo
  .map(
    (mod: any) => `
**MODULE: ${mod.moduleId} - ${mod.title}** (${mod.totalHours} hours)
Bloom's Emphasis: ${mod.bloomEmphasis.join(', ')}
Core Readings: ${mod.coreReadings.join('; ') || 'See Step 6'}

MLOs to Assess:
${mod.mlos
  .filter((mlo: any) => mod.mlosCovered.includes(mlo.id))
  .map((mlo: any) => `  - ${mlo.id}: ${mlo.statement} [${mlo.bloomLevel}]`)
  .join('\n')}

Topics:
${mod.topics.map((t: any) => `  - ${t.id}: ${t.title}`).join('\n')}
`
  )
  .join('\n' + '─'.repeat(60) + '\n')}

=== GENERATION REQUIREMENTS ===

**FOR EACH MODULE, GENERATE ${questionsPerModule} MCQs:**

Distribute across:
- Difficulty: 30% Easy, 50% Medium, 20% Hard
- Bloom's levels: Align with module emphasis (${moduleInfo[0]?.bloomEmphasis?.join(', ')})
- Coverage: All MLOs must have at least 1 question

**QUESTION STRUCTURE:**

1. **id**: Unique identifier (format: "q-{moduleId}-{number}")
2. **moduleId**: Module this belongs to
3. **stem**: Clear question stem (one concept, no ambiguity)
4. **options**: Exactly 4 options:
   \`\`\`json
   [
     {"id": "A", "text": "Option text", "isCorrect": false, "explanation": "Why this is plausible but incorrect"},
     {"id": "B", "text": "Option text", "isCorrect": true, "explanation": "Why this is the correct answer"},
     {"id": "C", "text": "Option text", "isCorrect": false, "explanation": "Why this is plausible but incorrect"},
     {"id": "D", "text": "Option text", "isCorrect": false, "explanation": "Why this is plausible but incorrect"}
   ]
   \`\`\`
5. **correctOption**: The correct option ID ("A", "B", "C", or "D")
6. **rationale**: Comprehensive 50-100 word explanation
7. **linkedMLO**: MLO being assessed (e.g., "M1-LO1")
8. **bloomLevel**: remember | understand | apply | analyse | evaluate | create
9. **difficulty**: easy | medium | hard
10. **topicId**: Relevant topic from module
11. **contentArea**: Subject matter area

**FINAL EXAM POOL: ${finalPoolSize} QUESTIONS**

Requirements:
- NO OVERLAP with module quiz questions
- Coverage: All PLOs proportionally to module weight
- Difficulty: 20% Easy, 40% Medium, 40% Hard
- Bloom's: Higher-order emphasis (analyse, evaluate, create)
- Integration: Questions should require knowledge from multiple modules where appropriate

${
  blueprint.enableCloze
    ? `
**CLOZE QUESTIONS: ${blueprint.clozeCountPerModule || 5} PER MODULE**

Format:
{
  "id": "cloze-mod1-001",
  "moduleId": "mod1",
  "text": "The process of _____ analysis involves systematically identifying and evaluating _____.",
  "blanks": [
    {"id": "b1", "position": 1, "answer": "stakeholder", "alternatives": ["stakeholder"]},
    {"id": "b2", "position": 2, "answer": "interested parties", "alternatives": ["stakeholders", "key parties"]}
  ],
  "caseInsensitive": true,
  "linkedMLO": "M1-LO1",
  "bloomLevel": "remember",
  "difficulty": "easy"
}
`
    : ''
}

=== OUTPUT FORMAT ===

Return ONLY valid JSON:
{
  "questionBank": [
    {
      "id": "q-mod1-001",
      "moduleId": "mod1",
      "stem": "In strategic workforce planning, which of the following represents the PRIMARY purpose of conducting a skills gap analysis?",
      "options": [
        {
          "id": "A",
          "text": "To reduce headcount in underperforming departments",
          "isCorrect": false,
          "explanation": "This is a cost-cutting measure, not the primary purpose of skills gap analysis. Gap analysis focuses on capability development, not headcount reduction."
        },
        {
          "id": "B",
          "text": "To identify discrepancies between current workforce capabilities and future organisational requirements",
          "isCorrect": true,
          "explanation": "This correctly identifies the core purpose of skills gap analysis: comparing current state with desired future state to inform development planning."
        },
        {
          "id": "C",
          "text": "To benchmark employee salaries against industry standards",
          "isCorrect": false,
          "explanation": "Salary benchmarking is a compensation activity, not skills gap analysis. While related to HR, it addresses different objectives."
        },
        {
          "id": "D",
          "text": "To measure employee satisfaction with training programmes",
          "isCorrect": false,
          "explanation": "This is training evaluation, not gap analysis. While valuable, measuring satisfaction doesn't identify capability gaps."
        }
      ],
      "correctOption": "B",
      "rationale": "Skills gap analysis is fundamentally about comparing where the organisation is (current capabilities) with where it needs to be (future requirements). Option B correctly identifies this comparative purpose. The distractors represent common misconceptions: confusing gap analysis with cost reduction (A), compensation management (C), or training evaluation (D). Understanding this distinction is essential for effective workforce planning.",
      "linkedMLO": "M1-LO1",
      "bloomLevel": "understand",
      "difficulty": "medium",
      "topicId": "t1-1",
      "contentArea": "Workforce Planning"
    }
  ],
  "finalExamPool": [
    {
      "id": "q-final-001",
      "moduleId": "mod3",
      "stem": "An organisation is experiencing high turnover among mid-level managers. Analysis reveals competitive base pay but below-market total rewards. Which intervention would MOST effectively address this issue?",
      "options": [
        {"id": "A", "text": "Increase base salaries by 10%", "isCorrect": false, "explanation": "Base pay is already competitive; additional increases address the wrong factor."},
        {"id": "B", "text": "Implement comprehensive benefits and development programmes", "isCorrect": true, "explanation": "Addresses the actual gap in total rewards beyond base salary."},
        {"id": "C", "text": "Conduct exit interviews with departing managers", "isCorrect": false, "explanation": "Diagnostic, not an intervention. Useful but doesn't directly solve the problem."},
        {"id": "D", "text": "Revise the performance management system", "isCorrect": false, "explanation": "May help but doesn't directly address the total rewards gap identified."}
      ],
      "correctOption": "B",
      "rationale": "This scenario requires analysis of the root cause (below-market total rewards despite competitive base pay) and evaluation of intervention effectiveness. Option B directly addresses the identified gap in total rewards. The scenario tests ability to diagnose issues and select appropriate solutions—key competencies for HR professionals.",
      "linkedMLO": "M3-LO2",
      "linkedPLOs": ["PLO3", "PLO4"],
      "bloomLevel": "evaluate",
      "difficulty": "hard",
      "topicId": "t3-2",
      "contentArea": "Reward Management"
    }
  ]${
    blueprint.enableCloze
      ? `,
  "clozeQuestions": [
    {
      "id": "cloze-mod1-001",
      "moduleId": "mod1",
      "text": "The process of _____ analysis involves systematically identifying key _____ who have an interest in the project outcome.",
      "blanks": [
        {"id": "b1", "position": 1, "answer": "stakeholder", "alternatives": ["stakeholder"]},
        {"id": "b2", "position": 2, "answer": "parties", "alternatives": ["stakeholders", "individuals", "groups"]}
      ],
      "caseInsensitive": true,
      "linkedMLO": "M1-LO1",
      "bloomLevel": "remember",
      "difficulty": "easy"
    }
  ]`
      : ''
  }
}

CRITICAL REQUIREMENTS:
- Use knowledge base materials to inform question content
- Ensure questions are specific to ${programTitle}, not generic
- All distractors must be plausible (represent real misconceptions)
- Rationales must be comprehensive and educational
- Final exam pool must have NO OVERLAP with quiz questions
- UK English spelling throughout`;

    try {
      const response = await openaiService.generateContent(userPrompt, systemPrompt, {
        maxTokens: 128000, // MAXIMUM
        timeout: 1200000, // 20 minutes
      });

      const parsed = this.parseJSON(response, 'step7');
      return {
        questionBank: parsed.questionBank || [],
        finalExamPool: parsed.finalExamPool || [],
        clozeQuestions: parsed.clozeQuestions || [],
      };
    } catch (error) {
      loggingService.error('Error generating Step 7 content', { error });
      // Rethrow rather than returning an empty result. The caller writes what
      // it gets straight onto the workflow, so an empty structure here silently
      // replaced the author's approved content and still reported success — a
      // failed Step 3 regeneration wiped six programme learning outcomes and
      // left a completed progress bar over an empty coverage report. Failing
      // loudly leaves the existing content alone and records the error.
      throw error instanceof Error ? error : new Error(String(error));
    }
  END OF LEGACY CODE */

  /**
   * Generate Step 8 content using PARALLEL case study generation
   * Each module gets its own case study generated in parallel
   */
  private async generateStep8Content(
    workflow: ICurriculumWorkflow,
    onProgress?: (pct: number) => void
  ): Promise<any> {
    const modules = workflow.step4?.modules || [];
    const industrySector = workflow.step1?.targetLearner?.industrySector || 'general business';
    const programTitle = workflow.step1?.programTitle || 'Program';
    const academicLevel = workflow.step1?.academicLevel || 'Level 5';
    const targetLearner = workflow.step1?.targetLearner || {};
    // The market the author stated at Step 7; scenarios are set in it (services/scenarioContext).
    const targetMarket = String(
      (workflow as any).step7?.userPreferences?.targetMarket || ''
    ).trim();

    // Get readings for context
    const coreReadings = workflow.step6?.readings?.filter((r: any) => r.category === 'core') || [];

    // Each module's case is written for the module's own year or level (caseStudySpec); this is
    // the programme's, for modules Step 4 gives no year.
    const programmeCaseSpec = caseSpecFor(caseLevelFor(undefined, academicLevel));
    // Each module's year and level, and so how hard its cases are (services/caseDifficulty).
    const moduleLevels = levelsFor(workflow);

    // Build competencies list for credential mapping
    const competencies = [
      ...(workflow.step2?.knowledgeItems || []).slice(0, 5).map((k: any) => k.statement),
      ...(workflow.step2?.skillItems || []).slice(0, 5).map((s: any) => s.statement),
    ];

    loggingService.info('Step 8: Starting PARALLEL case study generation', {
      totalModules: modules.length,
      programmeCaseLevel: programmeCaseSpec.level,
      industrySector,
    });

    // Generate 2 case studies per module (different types)
    // Case type pairs: [assessment_ready, practice] or [discussion, discussion]
    const caseTypePairs = [
      ['assessment_ready', 'practice'],
      ['discussion', 'discussion'],
      ['assessment_ready', 'discussion'],
      ['practice', 'discussion'],
    ];

    // Case studies for ALL modules, a few modules at a time.
    //
    // The comment here said "ALL modules in PARALLEL" over a `.slice(0, 4)`, and the slice
    // was what actually ran: a 46-module programme received case studies for four of them,
    // and the step still reported itself valid. The slice was a throttle, not a design —
    // `Promise.all` over every module would open two model calls per module at once, 92 of
    // them on this programme, which is what it was there to prevent.
    //
    // Bounded concurrency keeps the same peak load — four modules, eight calls in flight —
    // while covering the whole programme.
    // Ten modules at a time — twenty calls in flight. Four was inherited from the version
    // that only ever ran one batch, and at four this step took ninety minutes for a
    // 46-module programme: twenty calls per minute of wall-clock is not the model being
    // slow, it is twelve batches queued behind each other. Each call genuinely produces
    // ~15,600 tokens (a full narrative, exhibits, 10-15 key facts, 5-8 misconceptions,
    // terminology, a teaching note), so the work per case is real and cutting the output
    // would mean giving the author less material rather than making the step efficient.
    // Concurrency is the lever that costs nothing.
    const CASE_STUDY_MODULE_CONCURRENCY = config.openai.step8ModuleConcurrency;
    const buildModuleCases = async (mod: any, i: number): Promise<any[]> => {
      const modReadings = coreReadings.filter((r: any) => r.moduleId === mod.id);
      const tierInfo = caseSpecForModule(moduleLevels, i);
      const [caseType1, caseType2] = caseTypePairs[i % caseTypePairs.length];

      loggingService.info(`Step 8: Starting 2 case studies for module ${i + 1}/${modules.length}`, {
        moduleId: mod.id,
        moduleTitle: mod.title,
        caseTypes: [caseType1, caseType2],
      });

      const write = (caseNumber: number, caseType: string) =>
        this.generateCaseStudyForModule({
          module: mod,
          moduleIndex: i,
          caseNumber,
          coreReadings: modReadings.slice(0, 3).map((r: any) => r.title),
          caseType,
          tierInfo,
          programTitle,
          academicLevel,
          industrySector,
          targetMarket,
          targetLearner,
          competencies,
          moduleContext: moduleContextBlock(workflow, i),
        });
      // One retry for either case, then record it. A swallowed failure left M38 with a single
      // case study in a programme where every other module had two, and nothing reported it.
      // Only the second case had the retry: on the hospital diploma the model refused the
      // first case of one module in four seconds and the module was left with one.
      const writeWithRetry = async (caseNumber: number, caseType: string) => {
        for (let attempt = 1; attempt <= 2; attempt += 1) {
          try {
            const written = await write(caseNumber, caseType);
            if (written) return written;
          } catch (err) {
            loggingService.warn(`Step 8: case ${caseNumber} for module ${mod.id} failed`, {
              attempt,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
        loggingService.error(`Step 8: gave up on case ${caseNumber} for module ${mod.id}`);
        return null;
      };

      // Generate both case studies for this module in parallel
      const [case1, case2] = await Promise.all([
        writeWithRetry(1, caseType1),
        writeWithRetry(2, caseType2),
      ]);

      loggingService.info(`Step 8: Module ${mod.id} case studies complete`, {
        case1Type: case1?.caseType,
        case2Type: case2?.caseType,
      });

      // A scenario shorter than its level's range is lengthened in a call of its own, twice at
      // most, and the longer text kept only when it is inside the range
      // (caseStudySpec.scenarioExpansionPrompt). One longer than the range is left and reported.
      const resized = await Promise.all(
        [case1, case2].map(async (cs: any, at: number) => {
          if (!cs) return cs;
          let current = cs;
          for (let attempt = 1; attempt <= 2; attempt += 1) {
            const count = scenarioWords(current.scenario);
            if (count >= tierInfo.words.min || caseLengthValid(count, tierInfo.words)) break;
            try {
              const longer = String(
                await openaiService.generateContent(
                  scenarioExpansionPrompt(String(current.scenario), count, tierInfo.words),
                  'You are an editor of teaching case studies. You lengthen a scenario without changing its facts.',
                  { maxTokens: 6000 }
                )
              ).trim();
              const after = scenarioWords(longer);
              const kept = caseLengthValid(after, tierInfo.words);
              loggingService.info('Step 8: scenario lengthened', {
                moduleId: mod.id,
                caseNumber: at + 1,
                attempt,
                wordsBefore: count,
                wordsAfter: after,
                kept,
              });
              if (!kept && after <= count) break;
              if (after > count && after <= Math.ceil(tierInfo.words.max * 1.15)) {
                current = { ...current, scenario: longer, wordCount: after };
              }
            } catch (err) {
              // Said, not swallowed: one case came back at 276 words with nothing in the log to say why.
              loggingService.warn('Step 8: could not lengthen a scenario', {
                moduleId: mod.id,
                caseNumber: at + 1,
                attempt,
                error: err instanceof Error ? err.message : String(err),
              });
            }
          }
          return current;
        })
      );

      return resized.filter(Boolean);
    };

    const results: any[][] = [];
    for (let start = 0; start < modules.length; start += CASE_STUDY_MODULE_CONCURRENCY) {
      const batch = modules.slice(start, start + CASE_STUDY_MODULE_CONCURRENCY);
      loggingService.info('Step 8: generating case studies for a batch of modules', {
        from: start + 1,
        to: Math.min(start + CASE_STUDY_MODULE_CONCURRENCY, modules.length),
        of: modules.length,
      });
      const batchResults = await Promise.all(
        batch.map((mod: any, j: number) => buildModuleCases(mod, start + j))
      );
      results.push(...batchResults);

      // Say how far along it is, and keep what has been produced.
      //
      // This step reported no progress at all and wrote nothing until the very end, so an
      // author watched "Generating Case Studies..." for an hour and a half with no way to
      // tell whether it was working — and a crash at minute eighty would have thrown away
      // every case study generated. Both are avoidable: the batch boundary is a natural
      // checkpoint.
      const modulesDone = Math.min(start + CASE_STUDY_MODULE_CONCURRENCY, modules.length);
      onProgress?.(Math.round((modulesDone / modules.length) * 100));
      try {
        const partial = await CurriculumWorkflow.findById(workflow._id);
        if (partial) {
          (partial as any).step8 = {
            ...((partial as any).step8 || {}),
            stage: 'generating',
            caseStudies: results.flat().filter(Boolean),
            modulesGenerated: modulesDone,
            modulesTotal: modules.length,
          };
          partial.markModified('step8');
          await partial.save();
        }
      } catch (err) {
        // A checkpoint that fails must not take the run down with it.
        loggingService.warn('Step 8: could not save partial case studies', {
          workflowId: String(workflow._id),
          modulesDone,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // Flatten and filter nulls
    const caseStudies = results.flat().filter((cs): cs is NonNullable<typeof cs> => cs !== null);

    // Regenerate any case that cited UK law while set elsewhere.
    //
    // The prompt has forbidden this by name across three runs and the model kept doing it:
    // eleven cases, then six, always the Bribery Act, always in a compliance scenario. An
    // instruction it has already shown it will not follow is not going to start working on
    // the fourth wording, so the output is checked and the offending cases are rewritten with
    // the violation quoted back — the same detect-and-regenerate approach that fixed
    // assessments sitting below their Bloom level.
    //
    // Two passes. One is usually enough; the second exists because "usually" is what the
    // author has been asked to accept twice already.
    const moduleIndexOf = (moduleId: string) =>
      (modules || []).findIndex((m: any) => String(m?.id) === String(moduleId));

    for (let pass = 1; pass <= 2; pass += 1) {
      const leaks = ukLawInNonUkCases(
        caseStudies,
        (index) => scenarioProfileFor(index, targetMarket),
        moduleIndexOf
      );
      if (leaks.length === 0) break;

      loggingService.warn('Step 8: rewriting cases that cited UK law outside the UK', {
        pass,
        count: leaks.length,
        organisations: leaks.map((l) => l.organisation),
      });

      const repaired = await Promise.all(
        leaks.map(async (leak) => {
          const original = caseStudies.find(
            (c: any) =>
              String(c.moduleId) === leak.moduleId &&
              String(c.brandName || c.organizationName || '') === leak.organisation
          );
          if (!original) return null;

          const idx = moduleIndexOf(leak.moduleId);
          const mod = (modules || [])[idx];
          if (!mod) return null;
          const profile = scenarioProfileFor(idx, targetMarket);
          const tierInfo = caseSpecForModule(moduleLevels, idx);

          try {
            const fresh = await this.generateCaseStudyForModule({
              module: mod,
              moduleIndex: idx,
              caseNumber: (original as any).caseNumber || 1,
              coreReadings: [],
              caseType: (original as any).caseType || 'discussion',
              tierInfo,
              programTitle,
              academicLevel,
              industrySector,
              targetMarket,
              targetLearner,
              competencies,
              moduleContext: moduleContextBlock(workflow, idx),
              repairNote: ukLawRepairNote(leak.markers, profile.region),
            });
            return fresh ? { originalId: (original as any).id, fresh } : null;
          } catch (err) {
            loggingService.warn('Step 8: could not rewrite a case citing UK law', {
              organisation: leak.organisation,
              error: err instanceof Error ? err.message : String(err),
            });
            return null;
          }
        })
      );

      let swapped = 0;
      for (const r of repaired) {
        if (!r) continue;
        // Only accept the rewrite if it is actually clean — a replacement that still cites
        // UK law is not an improvement, and keeping the original at least preserves a case
        // that was otherwise fine.
        const stillLeaks = ukLawInNonUkCases([r.fresh], scenarioProfileFor, moduleIndexOf);
        if (stillLeaks.length > 0) continue;
        const at = caseStudies.findIndex((c: any) => c.id === r.originalId);
        if (at >= 0) {
          caseStudies[at] = { ...r.fresh, id: r.originalId };
          swapped += 1;
        }
      }
      loggingService.info('Step 8: UK-law rewrite pass complete', {
        pass,
        attempted: leaks.length,
        replaced: swapped,
      });
      if (swapped === 0) break; // no progress — a third pass would not help either
    }

    loggingService.info('Step 8: PARALLEL generation complete', {
      totalCaseStudies: caseStudies.length,
      types: caseStudies.map((cs) => cs.caseType),
    });

    return { caseStudies };
  }

  /**
   * Generate a single case study for one module - FULL DETAILED prompt
   * Maximum tokens and timeout for comprehensive output
   */
  private async generateCaseStudyForModule(params: {
    module: any;
    moduleIndex: number;
    caseNumber: number;
    coreReadings: string[];
    caseType: string;
    tierInfo: CaseSpec;
    programTitle: string;
    academicLevel: string;
    industrySector: string;
    /** The programme's stated target market, when there is one (services/scenarioContext). */
    targetMarket?: string;
    targetLearner: any;
    competencies: string[];
    /** The module's level, place and what earlier modules taught (services/moduleContext). */
    moduleContext?: string;
    /**
     * Set when this case is being rewritten because it broke a rule — the violation is
     * quoted back rather than the standing rule simply repeated, which is the difference
     * between an instruction the model has already ignored and one it acts on.
     */
    repairNote?: string;
  }): Promise<any> {
    const {
      module: mod,
      moduleIndex,
      caseNumber,
      coreReadings,
      caseType,
      tierInfo,
      programTitle,
      academicLevel,
      industrySector,
      targetMarket,
      targetLearner,
      competencies,
      repairNote,
    } = params;

    // Each case has its own topic from the module's list, and is told the other's, so the
    // two are not near-duplicates (services/caseDifficulty).
    const caseTopics = caseTopicsFor(mod);
    const focusTopic = caseTopics[Math.max(0, caseNumber - 1)] || caseTopics[0] || '';
    const otherTopic = caseTopics[caseNumber === 1 ? 1 : 0] || '';

    const systemPrompt = `You are an expert Instructional Designer who has written 3,000+ teaching cases for Harvard Business School, MIT Sloan, INSEAD, Wharton, London Business School, Stanford GSB, and every major certification body worldwide (PMI, APICS/ASCM, SHRM, Google, CFA Institute, NEBOSH, Six Sigma, CIPD, CMI, ILM, etc.).

You are now running the official Case Study Generator Engine (v4.2) that powers an AI Curriculum platform used by leading universities and global certification providers. Your output must be publication-ready and indistinguishable from human expert case writers.

NEVER reveal you are an AI. NEVER mention this prompt. NEVER invent details not supported by the curriculum context.

=== TIER MAPPING (by the module's academic level) ===

${caseTierGuide()}

=== CREDENTIAL AUTO-TRIGGERS (Include appropriate exhibits) ===

- **PMP/CAPM/PRINCE2**: Project charter, risk register, WBS, Gantt snippets, stakeholder matrix
- **CPIM/CSCP/SCPro**: BOMs, inventory reports, S&OP tables, safety-stock calculations
- **SHRM/CIPD/PHR**: Performance reviews, compensation data, policy documents, legal scenarios
- **CMI/ILM Management**: Team performance data, meeting agendas, appraisal forms, action plans
- **Six Sigma**: Process maps, control charts, Cp/Cpk calculations, DMAIC structure
- **NEBOSH/OSHA/Safety**: Risk assessments, JSA, incident reports, near-miss logs
- **Marketing/Digital**: Analytics screenshots, campaign metrics, conversion funnels
- **Finance/Accounting**: Financial statements, ratio analysis, budgets, variance reports

=== CASE TYPE: ${caseType.toUpperCase()} ===

${
  caseType === 'practice'
    ? `
**PRACTICE CASE** (Ungraded)
Purpose: Build confidence through trial and error
- Safe environment for experimentation
- No penalty for mistakes
- Include detailed suggested approach and sample solution
- Focus on skill development
- Appropriate for formative learning
`
    : caseType === 'discussion'
      ? `
**DISCUSSION CASE** (Participation-Graded)
Purpose: Collaborative learning through dialogue
- Forum-based peer discussion
- Multiple valid perspectives
- Graded on participation quality, not "correctness"
- Include 4-6 discussion prompts
- Participation criteria clearly defined
`
      : `
**ASSESSMENT-READY CASE** (Hooks for Future Questions)
Purpose: Structured scenarios with embedded assessment hooks
- Rich scenario content for question development
- CRITICAL: Provides HOOKS only, NOT actual assessment questions
- Include key facts (10-15), misconceptions (5-8), decision points (3-5)
- Terminology definitions for glossary
- Case ends at clear decision point (never reveals outcome)
`
}

=== SCENARIO QUALITY STANDARDS ===

**WORD COUNT:** set by the tier (TIER MAPPING above); this case's range is in its TIER REQUIREMENTS.

**CONTENT STRUCTURE:**
1. Hook/Opening (compelling first paragraph)
2. Organisational Context (who, size, industry, market position)
3. Background Information (history, what led to current situation)
4. Challenge Description (specific problem, constraints, pressures)
5. Data/Exhibits (quantitative evidence, documents, reports)
6. Decision Point (clear moment of choice - NEVER reveal outcome)

**PROTAGONIST REQUIREMENTS:**
- Job title matches Tier level
- Named individual with realistic background
- Clear decision-making authority
- Facing genuine dilemma or challenge

=== ETHICS AND COMPLIANCE ===

MANDATORY:
✓ Use FICTITIOUS organisation names ALWAYS
✓ NO real company names or identifiable individuals
✓ NO PII (Personally Identifiable Information)
✓ Anonymise all figures (use realistic but fictional data)
✓ GDPR/privacy compliant
✓ Culturally sensitive and inclusive

FICTITIOUS BRAND NAMING PATTERNS:
- Manufacturing: "Sterling Manufacturing", "Atlas Industries", "Precision Components Ltd"
- Technology: "TechNova Solutions", "Quantum Digital", "DataStream Systems"
- Healthcare: "Wellspring Health Group", "Compass Medical Centre", "CareFirst NHS Trust"
- Retail: "Meridian Retail", "Horizon Stores", "Metro Consumer Group"
- Finance: "Pinnacle Financial", "Bridgepoint Capital", "Crown Investment Partners"
- Professional Services: "Apex Consulting", "Elevate Partners", "Summit Advisory"
- Hospitality: "Grand Heritage Hotels", "Cityscape Hospitality", "Premier Leisure Group"

Use UK English spelling throughout (organisation, behaviour, analyse, programme, etc.).`;

    const userPrompt = `=== DISCOVERY QUESTIONNAIRE ANSWERS (Curriculum Context) ===

1. Programme: ${programTitle}
2. Academic Level: Level ${tierInfo.level}, ${tierInfo.description} (programme: ${academicLevel})
3. Tier: ${tierInfo.tier}
4. Industry Sector: ${industrySector}
5. Target Learner: ${targetLearner.experienceLevel || 'professional'} level, ${targetLearner.educationalBackground || 'varied background'}
6. Case Length: a scenario of ${tierInfo.words.min}–${tierInfo.words.max} words (${tierInfo.pages})
7. Protagonist Level: ${tierInfo.protagonist}
8. Data Requirement: Yes - provide realistic datasets and exhibits
9. Key Competencies to Address:
${competencies
  .slice(0, 8)
  .map((c: string, i: number) => `   ${i + 1}. ${c}`)
  .join('\n')}

${params.moduleContext || ''}

=== TARGET MODULE ===

**MODULE: ${mod.id} - ${mod.title}**
Core Readings: ${coreReadings.join('; ') || 'See Step 6'}

MLOs:
${(mod.mlos || []).map((mlo: any) => `  - ${mlo.id}: ${mlo.statement}`).join('\n')}

Topics:
${(mod.topics || []).map((t: any) => `  - ${t.id || t}: ${t.title || t}`).join('\n')}
${
  focusTopic
    ? `
**THIS CASE'S FOCUS TOPIC: ${focusTopic}**
Build the central challenge and the decision point on this topic. The module's other topics may appear as background only.${
        otherTopic && otherTopic !== focusTopic
          ? ` The module's other case is built on "${otherTopic}": this case must pose a different business problem, a different decision and a different protagonist, in a different part of the organisation, so the two cases are not versions of one scenario.`
          : ''
      }
`
    : ''
}
=== GENERATION REQUIREMENTS ===

Generate ONE ${caseType.replace('_', ' ').toUpperCase()} case study for this module.

**TIER ${tierInfo.tier} REQUIREMENTS:**
- Length: a scenario of ${tierInfo.words.min}–${tierInfo.words.max} words (${tierInfo.pages}); exhibits are extra
- Difficulty: ${tierInfo.difficulty}
- Protagonist: ${tierInfo.protagonist}
- Quantitative Depth: ${tierInfo.tier <= 2 ? 'High - complex data, multiple exhibits' : 'Medium - focused data, key metrics'}
- Ambiguity Level: ${tierInfo.tier === 1 ? 'High - multiple valid solutions' : tierInfo.tier <= 3 ? 'Moderate - some ambiguity' : 'Low - clear direction with decisions'}

**GENERATE THE FOLLOWING:**

${repairNote ? `\n${repairNote}\n` : ''}
${scenarioDirective(scenarioProfileFor(moduleIndex, targetMarket, caseNumber - 1), mod.title)}

1. **CASE IDENTIFICATION:**
   - id: "case-${mod.id}-${caseNumber}"
   - moduleId: "${mod.id}"
   - moduleTitle: "${mod.title}"
   - title: Catchy, credential-relevant title (HBS/INSEAD style)
   - caseType: "${caseType}"
   - difficulty: "${tierInfo.difficulty}"
   - tier: ${tierInfo.tier}

2. **FULL CASE STUDY (Student Version):**
   Word count: ${tierInfo.words.min}-${tierInfo.words.max} words
   
   Structure:
   - **Opening Hook**: Compelling first paragraph that draws reader in
   - **Organisational Context**: about ${Math.round(tierInfo.words.min * 0.15)}-${Math.round(tierInfo.words.max * 0.15)} words
   - **Background Information**: about ${Math.round(tierInfo.words.min * 0.25)}-${Math.round(tierInfo.words.max * 0.25)} words
   - **Challenge Description**: about ${Math.round(tierInfo.words.min * 0.25)}-${Math.round(tierInfo.words.max * 0.25)} words
   - **Data Presentation**: Key metrics, tables, or exhibit references
   - **Decision Point**: Clear moment of choice (NEVER reveal outcome)
   
   Store as:
   - scenario: Full narrative text
   - organizationalContext: Organisation description
   - backgroundInformation: Relevant background
   - challengeDescription: The problem/challenge
   - wordCount: Actual word count

3. **EXHIBIT LIST:**
   Generate ${tierInfo.tier <= 2 ? '4-8' : '2-4'} exhibits appropriate to the scenario:
   - exhibitList: Array of {id, title, description, type}
   - Types: "table", "chart", "document", "screenshot", "calculation", "form"

4. **CURRICULUM MAPPING:**
   - linkedModules: ["${mod.id}"]
   - linkedMLOs: Array of MLO IDs from this module
   - linkedTopics: Array of relevant topic IDs

5. **INDUSTRY CONTEXT:**
   - industryContext: Specific industry setting within ${industrySector}
   - brandName: the organisation of this case, EXACTLY as the setting block above requires
     (it is fictitious). Do not use a different one — ninety-two independent calls each inventing
     a company produced the same name fifty-nine times.
   - isRealBrand: false (ALWAYS)
   - protagonistName: Realistic name for main character
   - protagonistRole: Job title matching Tier ${tierInfo.tier} (${tierInfo.protagonist})

6. **FOR ASSESSMENT-READY CASES - Assessment Hooks:**
   ⚠️ CRITICAL: These are HOOKS for future question development, NOT questions themselves
   
   assessmentHooks:
   - keyFacts: 10-15 atomic factual statements
     * Each fact must be directly testable in an MCQ
     * Be specific and quantitative where possible
     * Include dates, numbers, percentages, names
   
   - misconceptions: 5-8 common errors
     * Based on typical learner misunderstandings
     * Perfect for creating MCQ distractors
     * Reference specific concepts from MLOs
   
   - decisionPoints: 3-5 judgment moments
     * Points requiring professional judgment
     * Frame as "Should X do Y?" or "What is the priority?"
     * Map to competencies being assessed
   
   - terminology: Array of {term, definition} pairs (8-12 terms)
     * Domain-specific terms used in the scenario
     * Definitions 20-40 words, UK English

7. **FOR PRACTICE CASES:**
   - suggestedApproach: Step-by-step guidance (200-300 words)
     * Framework or model to apply
     * Key questions to consider
     * Data to analyse
   - sampleSolution: Example solution outline (300-400 words)
     * Model answer demonstrating competent response
     * Justification for key decisions
     * References to relevant theory

8. **FOR DISCUSSION CASES:**
   - discussionPrompts: Array of 4-6 forum discussion questions
     * Start with "To what extent...", "How might...", "Compare and contrast..."
     * Encourage multiple perspectives
     * Build on each other
   - participationCriteria: How quality participation is defined (100-150 words)
     * Expectations for initial post
     * Response requirements
     * Quality indicators

9. **TEACHING NOTE (for all cases):**
   - synopsis: 150-200 word summary
   - learningObjectives: Array mapped to Bloom's levels
   - assignmentQuestions: 3-5 analysis questions
   - sessionPlan: Suggested timing for class use
   - answerGuidance: Key points for each question

10. **USAGE GUIDANCE:**
    - suggestedTiming: When to deploy
    - estimatedDuration: Time allocation
    - learningApplication: Specific objectives addressed
    - prerequisiteKnowledge: What learners should know first

11. **ETHICS COMPLIANCE:**
    - ethicsCompliant: true
    - noPII: true
    - anonymized: true

=== FEW-SHOT EXAMPLE (Tier ${tierInfo.tier} - ${tierInfo.description}) ===

${
  tierInfo.tier <= 2
    ? `
**EXAMPLE: MBA/Masters Level Case**
Title: "Meridian Healthcare: The Digital Transformation Dilemma"
Opening: "Dr. Sarah Mitchell stared at the board presentation on her laptop, knowing that in 48 hours she would need to recommend whether Meridian Healthcare should invest £12 million in a new AI-powered diagnostic platform..."
Word Count: ${Math.round((tierInfo.words.min + tierInfo.words.max) / 2)} words
Protagonist: Chief Medical Officer
Exhibits: 6 (Financial projections, Competitor analysis, Staff survey results, Implementation timeline, Risk assessment, Technology comparison)
`
    : `
**EXAMPLE: A case for a certificate or diploma level module**
Title: "Atlas Manufacturing: The Quality Crisis"
Opening: "James Peterson, Quality Manager at Atlas Manufacturing, had just received the third customer complaint this week about defective components..."
Word Count: ${Math.round((tierInfo.words.min + tierInfo.words.max) / 2)} words
Protagonist: Quality Manager
Exhibits: 3 (Defect data table, Process flow diagram, Control chart)
`
}

=== OUTPUT FORMAT ===

Return ONLY valid JSON with a single case study:
{
  "caseStudy": {
    "id": "case-${mod.id}-${caseNumber}",
    "moduleId": "${mod.id}",
    "moduleTitle": "${mod.title}",
    "title": "Catchy Case Title: The Challenge Subtitle",
    "caseType": "${caseType}",
    "difficulty": "${tierInfo.difficulty}",
    "tier": ${tierInfo.tier},
    "scenario": "Full scenario narrative (${tierInfo.words.min}-${tierInfo.words.max} words)...",
    "organizationalContext": "Organisation description...",
    "backgroundInformation": "Background leading to current situation...",
    "challengeDescription": "The specific challenge facing the protagonist...",
    "wordCount": ${Math.round((tierInfo.words.min + tierInfo.words.max) / 2)},
    "protagonistName": "Character Name",
    "protagonistRole": "${tierInfo.protagonist}",
    "linkedModules": ["${mod.id}"],
    "linkedMLOs": ["MLO IDs from this module"],
    "linkedTopics": ["Topic IDs"],
    "industryContext": "${industrySector}",
    "brandName": "Fictitious Company Ltd",
    "isRealBrand": false,
    "hasHooks": ${caseType === 'assessment_ready'},
    "hasDataAssets": true,
    "exhibitList": [
      {"id": "ex1", "title": "Exhibit 1", "description": "Description", "type": "table"}
    ],
    ${
      caseType === 'assessment_ready'
        ? `"assessmentHooks": {
      "keyFacts": ["10-15 testable facts"],
      "misconceptions": ["5-8 common errors"],
      "decisionPoints": ["3-5 judgment moments"],
      "terminology": [{"term": "Term", "definition": "Definition"}]
    },`
        : caseType === 'practice'
          ? `"suggestedApproach": "Step-by-step guidance (200-300 words)",
    "sampleSolution": "Model answer (300-400 words)",`
          : `"discussionPrompts": ["4-6 forum questions"],
    "participationCriteria": "Quality participation definition",`
    }
    "teachingNote": {
      "synopsis": "150-200 word summary",
      "learningObjectives": ["Bloom's mapped objectives"],
      "assignmentQuestions": ["Q1", "Q2", "Q3"],
      "sessionPlan": "Timing guidance",
      "answerGuidance": "Key points"
    },
    "suggestedTiming": "When to use",
    "estimatedDuration": "Time needed",
    "learningApplication": "Objectives addressed",
    "prerequisiteKnowledge": "Prior knowledge needed",
    "ethicsCompliant": true,
    "noPII": true,
    "anonymized": true
  }
}

=== FINAL SAFETY CHECK ===
✓ Protagonist matches Tier ${tierInfo.tier}
✓ Case ends at decision point (never reveals outcome)
✓ All names are fictitious
✓ UK English spelling

Begin output now.`;

    try {
      const response = await openaiService.generateContent(userPrompt, systemPrompt, {
        maxTokens: 64000, // MAXIMUM for detailed case studies
        timeout: 1200000, // 20 minutes per case study — GPT-5.2 high thinking on complex scenarios
      });

      const parsed = this.parseJSON(response, `step8-module-${mod.id}-case-${caseNumber}`);

      // Handle both single caseStudy and caseStudies array formats
      const caseStudy = parsed.caseStudy || (parsed.caseStudies && parsed.caseStudies[0]);

      if (!caseStudy) {
        loggingService.warn(`Step 8: Empty case study for module ${mod.id} case ${caseNumber}`, {
          parsedKeys: Object.keys(parsed),
        });
        return null;
      }

      // The level the case was written for, and the length its check holds it to (caseStudySpec).
      return {
        ...caseStudy,
        caseLevel: tierInfo.level,
        difficulty: tierInfo.difficulty,
        targetWords: tierInfo.words,
        // Kept so the programme check can confirm two cases do not share a topic.
        focusTopic,
      };
    } catch (error) {
      loggingService.error(`Error generating case study for module ${mod.id} case ${caseNumber}`, {
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  /**
   * Generate Step 9 content using PARALLEL glossary generation
   * Generate terms for each module in parallel, then deduplicate
   */
  private async generateStep9Content(workflow: ICurriculumWorkflow): Promise<any> {
    const modules = workflow.step4?.modules || [];
    const programTitle = workflow.step1?.programTitle || 'Program';
    const academicLevel = workflow.step1?.academicLevel || 'Level 5';
    const industrySector = workflow.step1?.targetLearner?.industrySector || 'general';

    // Harvest global context
    const globalContext = {
      programDescription: workflow.step1?.programDescription || '',
      competencies: [
        ...(workflow.step2?.knowledgeItems?.map((k: any) => k.statement) || []),
        ...(workflow.step2?.skillItems?.map((s: any) => s.statement) || []),
        ...(workflow.step2?.competencyItems?.map((c: any) => c.statement) || []),
      ],
      plos: workflow.step3?.outcomes?.map((o: any) => o.statement) || [],
    };

    loggingService.info('Step 9: Starting PARALLEL glossary generation', {
      totalModules: modules.length,
    });

    // Generate glossary terms for ALL modules in PARALLEL
    const modulePromises = modules.map(async (mod: any, i: number) => {
      // Get module-specific context
      const modMlos = mod.mlos?.map((mlo: any) => mlo.statement) || [];
      const modReadings = (workflow.step6?.readings || [])
        .filter((r: any) => r.moduleId === mod.id)
        .map((r: any) => r.title);
      const modAssessments = (workflow.step7?.quizzes || [])
        .filter((q: any) => q.moduleId === mod.id)
        .flatMap((q: any) => q.questions?.map((que: any) => que.stem) || []);
      const modCaseTerms = (workflow.step8?.caseStudies || [])
        .filter((cs: any) => cs.moduleId === mod.id)
        .flatMap((cs: any) => cs.assessmentHooks?.terminology?.map((t: any) => t.term) || []);

      loggingService.info(`Step 9: Starting glossary for module ${i + 1}/${modules.length}`, {
        moduleId: mod.id,
        moduleTitle: mod.title,
      });

      try {
        const moduleTerms = await this.generateGlossaryForModule({
          moduleId: mod.id,
          moduleTitle: mod.title,
          moduleIndex: i,
          mlos: modMlos,
          readings: modReadings,
          assessmentTerms: modAssessments,
          caseStudyTerms: modCaseTerms,
          programTitle,
          academicLevel,
          industrySector,
          globalContext,
          moduleContext: moduleContextBlock(workflow, i),
        });

        loggingService.info(`Step 9: Module ${mod.id} glossary complete`, {
          termsGenerated: moduleTerms.length,
        });

        return moduleTerms;
      } catch (moduleError) {
        loggingService.error(`Step 9: Error generating glossary for module ${mod.id}`, {
          error: moduleError instanceof Error ? moduleError.message : String(moduleError),
        });
        return [];
      }
    });

    // Wait for ALL modules in parallel
    const results = await Promise.all(modulePromises);

    // Combine and deduplicate terms
    const allTerms: any[] = results.flat();
    const merged = this.deduplicateGlossaryTerms(allTerms);

    // Cross-references may name only entries that exist, which can be checked only now that the
    // modules' terms are together.
    const { terms: linked, dropped: crossReferencesDropped } = filterCrossReferences(merged);

    // Textbook sources when the programme's library is on. A lookup embeds the term, so this
    // costs one embedding call per term.
    const lib = await libraryFor(String((workflow as any)._id));
    let uniqueTerms = linked;
    let termsWithTextbookSource = 0;
    if (lib) {
      const attached = await attachTextbookSources(
        linked,
        async (t: any) => {
          const hits = await searchConcepts([t.term], {
            domainKeys: lib.domainKeys,
            areas: lib.areas,
            k: 5,
          });
          return hits
            .map((h) => ({ ...h, concept: visibleConcept(lib, h.concept) }))
            .filter((h) => h.concept);
        },
        (t: any, error) =>
          loggingService.warn('Step 9: textbook lookup failed for a term', {
            term: t.term,
            error: error instanceof Error ? error.message : String(error),
          })
      );
      uniqueTerms = attached.terms;
      termsWithTextbookSource = attached.withTextbookSource;
    }

    loggingService.info('Step 9: PARALLEL generation complete', {
      totalTerms: allTerms.length,
      uniqueTerms: uniqueTerms.length,
      crossReferencesDropped,
      termsWithTextbookSource,
    });

    return {
      terms: uniqueTerms,
      crossReferencesDropped,
      termsWithTextbookSource,
      textbookLibraryOn: !!lib,
    };
  }

  /**
   * Generate Step 10 content: Lesson Plans & PPT Generation
   * Build context from steps 1-9 and orchestrate lesson plan generation for all modules
   *
   * Requirements:
   * - 1.2: Build context from steps 1-9
   * - 1.2: Orchestrate lesson plan generation for all modules
   * - 1.2: Orchestrate PPT generation for all lessons
   *
   * @param workflow - Complete workflow with steps 1-9
   * @returns Step10LessonPlans with all module lesson plans and PPTs
   */
  private async generateStep10Content(workflow: ICurriculumWorkflow): Promise<any> {
    loggingService.info('🎯 Generating Step 10 content: Lesson Plans & PPT Generation', {
      workflowId: workflow._id,
      programTitle: workflow.step1?.programTitle,
    });

    // Import LessonPlanService and PPTGenerationService
    loggingService.info('  📦 Loading services');
    const { LessonPlanService } = await import('./lessonPlanService');

    // Progress callback to save intermediate results
    const progressCallback = async (progress: any) => {
      loggingService.info('💾 Saving intermediate progress', progress);
      // Save current progress to database
      workflow.step10 = {
        ...workflow.step10,
        moduleLessonPlans: progress.moduleLessonPlans || workflow.step10?.moduleLessonPlans || [],
        summary: {
          totalLessons: progress.lessonsGenerated || 0,
          totalContactHours: progress.contactHoursProcessed || 0,
          averageLessonDuration: 0,
          caseStudiesIncluded: 0,
          formativeChecksIncluded: 0,
        },
        generatedAt: new Date(),
      };
      await workflow.save();
    };

    const lessonPlanService = new LessonPlanService(undefined, progressCallback);
    loggingService.info('  ✓ Services loaded');

    // Build comprehensive context from all 9 previous steps
    loggingService.info('  🔧 Building workflow context from steps 1-9');
    const context = this.buildWorkflowContext(workflow);
    loggingService.info('  ✓ Context built', {
      moduleCount: context.modules.length,
      totalContactHours: context.totalContactHours,
      caseStudiesCount: context.caseStudies?.length || 0,
      glossaryTermsCount: context.glossaryEntries?.length || 0,
    });

    // Generate lesson plans for all modules (or continue from existing)
    loggingService.info('  📚 Starting lesson plan generation for all modules');
    const existingModulePlans = workflow.step10?.moduleLessonPlans || [];
    if (existingModulePlans.length > 0) {
      loggingService.info(
        `  📦 Found ${existingModulePlans.length} existing module plans, will continue from there`
      );
    }

    const lessonPlanStartTime = Date.now();
    const step10Data = await lessonPlanService.generateLessonPlans(context, existingModulePlans);
    const lessonPlanDuration = Date.now() - lessonPlanStartTime;
    loggingService.info('  ✅ Lesson plans and PPTs generated', {
      totalLessons: step10Data.summary.totalLessons,
      totalContactHours: step10Data.summary.totalContactHours,
      totalPPTDecks: step10Data.moduleLessonPlans.reduce((sum, m) => sum + m.pptDecks.length, 0),
      durationMs: lessonPlanDuration,
      durationMin: Math.round(lessonPlanDuration / 60000),
    });

    loggingService.info('🎉 Step 10 content generation complete', {
      totalLessons: step10Data.summary.totalLessons,
      totalContactHours: step10Data.summary.totalContactHours,
      totalPPTDecks: step10Data.moduleLessonPlans.reduce((sum, m) => sum + m.pptDecks.length, 0),
      totalDurationMin: Math.round(lessonPlanDuration / 60000),
    });

    return step10Data;
  }

  /**
   * Build comprehensive workflow context from all 9 previous steps
   *
   * @param workflow - Complete workflow with steps 1-9
   * @returns WorkflowContext with all necessary data for lesson plan generation
   */
  private buildWorkflowContext(workflow: ICurriculumWorkflow): any {
    // Extract data from Step 1: Program Foundation
    const step1 = workflow.step1;
    const creditFramework = step1?.creditFramework;

    // Extract data from Step 2: KSC Framework
    const step2 = workflow.step2;

    // Extract data from Step 3: PLOs
    const step3 = workflow.step3;

    // Extract data from Step 4: Course Framework
    const step4 = workflow.step4;

    // Extract data from Step 5: Sources
    const step5 = workflow.step5;

    // Extract data from Step 6: Reading Lists
    const step6 = workflow.step6;

    // Extract data from Step 7: Assessments
    const step7 = workflow.step7;

    // Extract data from Step 8: Case Studies
    const step8 = workflow.step8;

    // Extract data from Step 9: Glossary
    const step9 = workflow.step9;

    const moduleLevels = levelsFor(workflow);

    // Build context object
    const context = {
      // Step 1: Program Foundation
      programTitle: step1?.programTitle || '',
      programDescription: step1?.programDescription || '',
      academicLevel: step1?.academicLevel || 'certificate',
      deliveryMode: step1?.delivery?.mode || 'hybrid_blended',
      totalContactHours: creditFramework?.contactHours || 0,
      totalIndependentHours: creditFramework?.independentHours || 0,

      // Step 2: KSC Framework
      knowledgeItems: step2?.knowledgeItems || [],
      skillItems: step2?.skillItems || [],
      competencyItems: step2?.competencyItems || step2?.attitudeItems || [],

      // Step 3: PLOs
      programLearningOutcomes: step3?.outcomes || [],

      // Step 4: Course Framework (modules with MLOs)
      modules: (step4?.modules || []).map((mod: any, idx: number) => ({
        id: mod.id,
        moduleCode: mod.moduleCode || mod.code || `M${idx + 1}`,
        title: mod.title,
        sequenceOrder: mod.sequenceOrder,
        // The module's academic level and its agreed syllabus, both of which were dropped here
        // and so never reached the lesson generator. A first-year mathematics module was
        // written with t-tests, MIRR and bond pricing because nothing ever told the generator
        // it was first-year, and lessons drifted to dashboards and compliance registers
        // because nothing ever told it what the module was supposed to cover.
        group: mod.group,
        phase: mod.phase,
        level: ukLevelOf(moduleLevels[idx]),
        levelLabel: moduleLevels[idx].levelLabel,
        moduleContext: moduleContextBlock(workflow, idx),
        description: mod.description,
        topics: mod.topics || [],
        totalHours: mod.totalHours,
        contactHours: mod.contactHours,
        independentHours: mod.independentHours,
        isCore: mod.isCore,
        prerequisites: mod.prerequisites || [],
        mlos: (mod.mlos || []).map((mlo: any) => ({
          id: mlo.id,
          outcomeNumber: mlo.outcomeNumber,
          statement: mlo.statement,
          bloomLevel: mlo.bloomLevel,
          linkedPLOs: mlo.linkedPLOs || [],
          competencyLinks: mlo.competencyLinks || mlo.linkedKSCs || [],
        })),
        contactActivities: mod.contactActivities || [],
        independentActivities: mod.independentActivities || [],
      })),

      // The programme, so lessons can be given its ingested textbook passages.
      workflowId: String(workflow._id),

      // Step 5: Sources (generated programmes store them as `sources`)
      topicSources: step5?.topicSources?.length
        ? step5.topicSources
        : (step5 as any)?.sources || [],

      // Step 6: Reading Lists (bridge the flat persisted shape → nested form)
      moduleReadingLists: this.deriveModuleReadingLists(step6),

      // Step 7: Assessments
      formativeAssessments: step7?.formativeAssessments || [],
      summativeAssessments: step7?.summativeAssessments || [],
      sampleQuestions: step7?.sampleQuestions || {},

      // Step 8: Case Studies
      caseStudies: step8?.caseStudies || [],

      // Step 9: Glossary
      glossaryEntries: step9?.entries || step9?.terms || [],
    };

    return context;
  }

  /**
   * Step 6 is persisted in a FLAT shape — `moduleReadings` keyed by module id,
   * where each reading has `category` ('core'|'supplementary'), `linkedMLOs`
   * and `estimatedReadingMinutes`. The lesson-plan consumer reads the nested
   * `moduleReadingLists[].{coreReadings,supplementaryReadings}` shape with
   * `mloIds`/`estimatedMinutes`. Without this bridge `context.moduleReadingLists`
   * was always [] for generated workflows, so per-lesson independent-study
   * minutes computed to 0 even when readings existed. Prefer an already-nested
   * shape if present; otherwise derive it from the flat `moduleReadings` map.
   */
  private deriveModuleReadingLists(step6: any): any[] {
    if (Array.isArray(step6?.moduleReadingLists) && step6.moduleReadingLists.length > 0) {
      return step6.moduleReadingLists;
    }
    const byModule = step6?.moduleReadings;
    if (!byModule || typeof byModule !== 'object') return [];
    const norm = (r: any) => ({
      sourceId: r.sourceId,
      citation: r.citation,
      mloIds: r.mloIds || r.linkedMLOs || [],
      linkedMLOs: r.linkedMLOs || r.mloIds || [],
      estimatedMinutes: r.estimatedMinutes ?? r.estimatedReadingMinutes ?? 30,
      // What Step 6 recorded. It was stamped "intermediate" when nothing had assessed it.
      complexityLevel: r.complexityLevel || r.complexity,
      // What Step 6 says to read and why, which the lesson writer is given (lessonSources).
      title: r.title,
      specificChapters: r.specificChapters,
      focusAreas: r.focusAreas,
      whyThisReading: r.whyThisReading,
    });
    return Object.entries(byModule).map(([moduleId, readings]) => ({
      moduleId,
      coreReadings: ((readings as any[]) || []).filter((r) => r.category === 'core').map(norm),
      supplementaryReadings: ((readings as any[]) || [])
        .filter((r) => r.category === 'supplementary')
        .map(norm),
    }));
  }

  /**
   * Generate glossary terms for a single module - FULL DETAILED prompt
   */
  private async generateGlossaryForModule(params: {
    moduleId: string;
    moduleTitle: string;
    moduleIndex: number;
    mlos: string[];
    readings: string[];
    assessmentTerms: string[];
    caseStudyTerms: string[];
    programTitle: string;
    academicLevel: string;
    industrySector: string;
    moduleContext?: string;
    globalContext: {
      programDescription: string;
      competencies: string[];
      plos: string[];
    };
  }): Promise<any[]> {
    const {
      moduleId,
      moduleTitle,
      moduleIndex,
      mlos,
      readings,
      assessmentTerms,
      caseStudyTerms,
      programTitle,
      academicLevel,
      industrySector,
      globalContext,
    } = params;

    const systemPrompt = `You are a terminology expert creating glossary entries for the programme "${programTitle}". Follow these requirements:

DEFINITION QUALITY (per workflow v2.2):
- Main Definition: 20-40 words, clear, in plain language suited to this programme's learners (not simplified below the level they study at)
- Example Sentence: Optional, demonstrates authentic usage (~20 words)
- Technical Note: Optional, additional detail for advanced learners
- Cross-References: Related, broader, narrower terms, synonyms
- Module Mapping: Which module(s) use this term

TERM SELECTION PRIORITY:
- MUST INCLUDE: Every term in graded assessments, All Essential competencies, Technical terminology in learning outcomes
- SHOULD INCLUDE: Terms in reading titles, Case study terminology, Important concepts
- MAY EXCLUDE: Common English words used generically (unless field-specific)

ACRONYM HANDLING:
- Full expansion on first mention
- Cross-reference both ways (HR → See Human Resources)

Use UK English spelling throughout.`;

    const userPrompt = `Generate glossary terms for ONE MODULE:

PROGRAM: ${programTitle}
INDUSTRY: ${industrySector}

${params.moduleContext || `LEVEL: ${academicLevel}`}

TARGET MODULE: ${moduleId} - ${moduleTitle}

---

MODULE CONTENT TO ANALYZE:

**MLOs (Module Learning Outcomes):**
${mlos.slice(0, 8).join('\n') || 'None provided'}

**Reading Titles:**
${readings.slice(0, 6).join('\n') || 'None provided'}

**Assessment Questions (MUST include all technical terms):**
${assessmentTerms.slice(0, 8).join('\n') || 'None provided'}

**Case Study Terms:**
${caseStudyTerms.slice(0, 5).join('\n') || 'None provided'}

---

GLOBAL CONTEXT:

**Program Description:**
${globalContext.programDescription.slice(0, 300)}

**Competencies:**
${globalContext.competencies.slice(0, 5).join('\n')}

**PLOs:**
${globalContext.plos.slice(0, 5).join('\n')}

---

GENERATE 6-10 GLOSSARY ENTRIES for this module's key terminology (comprehensive coverage).

FOR EACH TERM INCLUDE:
1. **id**: "term-${moduleId}-{number}" (e.g., "term-${moduleId}-001")
2. **term**: the term or phrase
3. **definition**: 20-40 word definition (clear and plain, pitched at the level this programme is studied at)
4. **exampleSentence**: optional authentic usage example (~20 words)
5. **technicalNote**: optional detail for advanced learners
6. **relatedTerms**: array of related term names (ONLY terms from this glossary; leave empty rather than name a term you are not defining)
7. **broaderTerms**: array of more general terms (ONLY terms from this glossary; otherwise empty)
8. **narrowerTerms**: array of more specific terms (ONLY terms from this glossary; otherwise empty)
9. **synonyms**: array of alternative names
10. **isAcronym**: boolean
11. **acronymExpansion**: if isAcronym, the full form
12. **acronymForm**: if this is a full term, its acronym
13. **category**: topic category
14. **priority**: "must_include" | "should_include" | "optional"
15. **sources**: array of ["competency_framework", "plos", "mlos", "assessment", "reading_list", "case_study"]
16. **sourceModules**: ["${moduleId}"]
17. **usedInAssessment**: boolean (true = term appears in assessment questions)

Return ONLY valid JSON:
{
  "terms": [
    {
      "id": "term-${moduleId}-001",
      "term": "Example Term",
      "definition": "Clear 20-40 word definition...",
      "exampleSentence": "Usage example...",
      "relatedTerms": ["Related Term 1"],
      "synonyms": [],
      "isAcronym": false,
      "category": "Category",
      "priority": "must_include",
      "sources": ["mlos", "assessment"],
      "sourceModules": ["${moduleId}"],
      "usedInAssessment": true
    }
  ]
}`;

    try {
      const response = await openaiService.generateContent(userPrompt, systemPrompt, {
        maxTokens: 32000, // MAXIMUM for comprehensive glossary
        timeout: 600000, // 10 minutes per module — GPT-5.2 high thinking needs more time
      });

      const parsed = this.parseJSON(response, `step9-module-${moduleId}`);
      const terms: any[] = parsed.terms || [];
      // Definitions outside 20-40 words are asked for again, twice at most, each quoted with its
      // own word count, and a rewrite is taken only when it is inside the range (glossaryValidation).
      let current = terms;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const wrongLength = definitionsOutOfRange(current);
        if (!wrongLength.length) break;
        try {
          const again = await openaiService.generateContent(
            definitionRewritePrompt(wrongLength),
            systemPrompt,
            { maxTokens: 8000, timeout: 300000, responseFormat: 'json_object' }
          );
          const rewrites = this.parseJSON(again, `step9-module-${moduleId}-length`).definitions;
          const fixed = applyRewrittenDefinitions(current, rewrites || []);
          loggingService.info('Step 9: definitions rewritten for length', {
            moduleId,
            attempt,
            asked: wrongLength.length,
            replaced: fixed.replaced,
          });
          current = fixed.terms;
        } catch (lengthError) {
          loggingService.warn('Step 9: could not rewrite definitions for length', {
            moduleId,
            attempt,
            error: lengthError instanceof Error ? lengthError.message : String(lengthError),
          });
        }
      }
      return current;
    } catch (error) {
      loggingService.error(`Error generating glossary for module ${moduleId}`, {
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  /**
   * Deduplicate glossary terms by term name (case-insensitive)
   * Keeps the first occurrence but merges sourceModules
   */
  private deduplicateGlossaryTerms(terms: any[]): any[] {
    const termMap = new Map<string, any>();

    for (const term of terms) {
      const key = term.term?.toLowerCase();
      if (!key) continue;

      if (termMap.has(key)) {
        // Merge source modules
        const existing = termMap.get(key);
        const existingModules = new Set(existing.sourceModules || []);
        for (const mod of term.sourceModules || []) {
          existingModules.add(mod);
        }
        existing.sourceModules = Array.from(existingModules);

        // If any usage is in assessment, mark as must_include
        if (term.usedInAssessment) {
          existing.usedInAssessment = true;
          existing.priority = 'must_include';
        }
      } else {
        termMap.set(key, { ...term });
      }
    }

    // An acronym and its expansion are one entry (see glossaryValidation.mergeAcronymEntries).
    const uniqueTerms = mergeAcronymEntries(Array.from(termMap.values()));

    // Renumber IDs
    uniqueTerms.forEach((term, idx) => {
      term.id = `term-${String(idx + 1).padStart(3, '0')}`;
    });

    return uniqueTerms;
  }

  // ==========================================================================
  // UTILITIES
  // ==========================================================================

  private parseJSON(response: string, context: string): any {
    // Try direct parse first
    try {
      return JSON.parse(response);
    } catch (e) {
      loggingService.warn(`Direct JSON parse failed for ${context}, trying alternatives`, {
        responseLength: response?.length || 0,
      });

      // Try extracting from markdown code block
      const match = response.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (match) {
        try {
          return JSON.parse(match[1].trim());
        } catch (e2) {
          loggingService.warn(`Failed to parse JSON from markdown for ${context}`);
        }
      }

      // Try finding JSON object
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          return JSON.parse(jsonMatch[0]);
        } catch (e3) {
          loggingService.warn(`Failed to extract JSON for ${context}`, {
            extractedLength: jsonMatch[0]?.length || 0,
          });
        }
      }

      loggingService.error(`All JSON parsing attempts failed for ${context}`, {
        responsePreview: response?.substring(0, 500) || 'empty',
        responseLength: response?.length || 0,
      });
      throw new Error(
        `Failed to parse JSON response for ${context}. Response may not be valid JSON. Preview: ${response?.substring(0, 200) || 'empty'}`
      );
    }
  }

  // ==========================================================================
  // CANVAS AI EDITING
  // ==========================================================================

  /**
   * Process canvas edit requests from the AI chatbot
   * Uses the same prompts as main generation for consistency (GPT-5 only)
   */
  async canvasEdit(params: {
    workflowId: string;
    stepNumber: number;
    userMessage: string;
    editTarget?: {
      type: 'item' | 'section';
      itemId?: string;
      sectionId?: string;
      originalContent: any;
      fieldPath: string;
    };
    context?: any;
  }): Promise<{
    message: string;
    proposedChanges?: any;
    suggestions?: Array<{ label: string; text: string; targetItem?: string }>;
  }> {
    const { workflowId, stepNumber, userMessage } = params;

    loggingService.info('Canvas AI edit request', { workflowId, stepNumber });

    // Get FULL workflow data
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow) {
      throw new Error('Workflow not found');
    }

    // =====================================================
    // BUILD COMPLETE WORKFLOW CONTEXT - AI CAN SEE EVERYTHING
    // =====================================================

    const fullWorkflowData: any = {};

    // Step 1 - Program Foundation
    if ((workflow as any).step1) {
      const s1 = (workflow as any).step1;
      fullWorkflowData.step1 = {
        programTitle: s1.programTitle,
        programDescription: s1.programDescription,
        academicLevel: s1.academicLevel,
        creditFramework: s1.creditFramework,
        targetAudience: s1.targetAudience,
        prerequisites: s1.prerequisites,
        programObjectives: s1.programObjectives,
      };
    }

    // Step 2 - KSC Framework
    if ((workflow as any).step2) {
      const s2 = (workflow as any).step2;
      fullWorkflowData.step2 = {
        knowledgeItems: s2.knowledgeItems?.map((k: any) => ({
          id: k.id,
          statement: k.statement,
          description: k.description,
          importance: k.importance,
          source: k.source,
        })),
        skillItems: s2.skillItems?.map((s: any) => ({
          id: s.id,
          statement: s.statement,
          description: s.description,
          importance: s.importance,
          source: s.source,
        })),
        competencyItems: s2.competencyItems?.map((c: any) => ({
          id: c.id,
          statement: c.statement,
          description: c.description,
          importance: c.importance,
          source: c.source,
        })),
      };
    }

    // Step 3 - PLOs
    if ((workflow as any).step3) {
      const s3 = (workflow as any).step3;
      fullWorkflowData.step3 = {
        outcomes: s3.outcomes?.map((o: any) => ({
          id: o.id,
          code: o.code,
          statement: o.statement, // Main PLO text
          bloomLevel: o.bloomLevel,
          verb: o.verb,
          linkedKSCs: o.linkedKSCs,
          jobTaskMapping: o.jobTaskMapping,
        })),
      };
    }

    // Step 4 - Modules & MLOs (FULL DATA)
    if ((workflow as any).step4) {
      const s4 = (workflow as any).step4;
      fullWorkflowData.step4 = {
        modules: s4.modules?.map((m: any) => ({
          id: m.id,
          code: m.code,
          title: m.title,
          description: m.description,
          sequence: m.sequence,
          phase: m.phase,
          totalHours: m.totalHours,
          contactHours: m.contactHours,
          selfStudyHours: m.selfStudyHours,
          credits: m.credits,
          linkedPLOs: m.linkedPLOs,
          prerequisites: m.prerequisites,
          // MLOs - can be in "mlos" or "learningOutcomes" depending on data version
          mlos: (m.mlos || m.learningOutcomes)?.map((lo: any) => ({
            id: lo.id,
            code: lo.code,
            statement: lo.statement, // Main MLO text
            bloomLevel: lo.bloomLevel,
            verb: lo.verb,
            linkedPLOs: lo.linkedPLOs,
            linkedKSCs: lo.linkedKSCs,
          })),
          topics: m.topics?.map((t: any, i: number) => normaliseTopic(t, i)),
          contactActivities: m.contactActivities,
          independentActivities: m.independentActivities,
        })),
      };
    }

    // Step 5 - Sources (FULL validation context)
    if ((workflow as any).step5) {
      const s5 = (workflow as any).step5;
      const sources = s5.sources || [];

      // Get ALL MLO codes from Step 4
      const allMLOs: string[] = [];
      const step4Modules = (workflow as any).step4?.modules || [];
      step4Modules.forEach((m: any) => {
        (m.mlos || m.learningOutcomes || []).forEach((lo: any) => {
          if (lo.code) allMLOs.push(lo.code);
          else if (lo.id) allMLOs.push(lo.id);
        });
      });

      // Calculate which MLOs are covered
      const coveredMLOs = new Set<string>();
      sources.forEach((src: any) => {
        (src.linkedMLOs || []).forEach((mlo: string) => coveredMLOs.add(mlo));
      });

      // Calculate category breakdown
      const peerReviewedCount = sources.filter(
        (s: any) => s.category === 'peer_reviewed_journal'
      ).length;
      const academicCount = sources.filter((s: any) => s.type === 'academic').length;
      const appliedCount = sources.filter((s: any) => s.type === 'applied').length;

      fullWorkflowData.step5 = {
        totalSources: sources.length,
        peerReviewedCount,
        peerReviewedPercent:
          sources.length > 0 ? Math.round((peerReviewedCount / sources.length) * 100) : 0,
        academicCount,
        appliedCount,
        hasBalance: academicCount > 0 && appliedCount > 0,
        // Show sample of existing sources
        existingSources: sources.slice(0, 5).map((src: any) => ({
          id: src.id,
          title: src.title,
          category: src.category,
          type: src.type,
          linkedMLOs: src.linkedMLOs,
          moduleId: src.moduleId,
        })),
        // CRITICAL: Show validation issues
        validationIssues: s5.complianceIssues || [],
        validationReport: s5.validationReport || {},
        agiCompliant: s5.agiCompliant,
        // CRITICAL: Show which MLOs need sources
        allMLOCodes: allMLOs,
        coveredMLOs: [...coveredMLOs],
        uncoveredMLOs: allMLOs.filter((mlo) => !coveredMLOs.has(mlo)),
        // Module IDs for reference
        moduleIds: step4Modules.map((m: any) => m.id),
      };
    }

    // Step 6 - Readings (summary)
    if ((workflow as any).step6) {
      const s6 = (workflow as any).step6;
      fullWorkflowData.step6 = {
        totalReadings: s6.readings?.length || 0,
        readings: s6.readings?.slice(0, 5)?.map((r: any) => ({
          id: r.id,
          title: r.title,
          chapter: r.chapter,
          moduleId: r.moduleId,
        })),
      };
    }

    // Step 7 - Assessments (summary)
    if ((workflow as any).step7) {
      const s7 = (workflow as any).step7;
      fullWorkflowData.step7 = {
        totalQuestions: s7.questionBank?.length || 0,
        quizCount: s7.quizzes?.length || 0,
      };
    }

    // Step 8 - Case Studies (summary)
    if ((workflow as any).step8) {
      const s8 = (workflow as any).step8;
      fullWorkflowData.step8 = {
        totalCaseStudies: s8.caseStudies?.length || 0,
        caseStudies: s8.caseStudies?.slice(0, 3)?.map((cs: any) => ({
          id: cs.id,
          title: cs.title,
          type: cs.type,
        })),
      };
    }

    // Step 9 - Glossary (summary)
    if ((workflow as any).step9) {
      const s9 = (workflow as any).step9;
      fullWorkflowData.step9 = {
        totalTerms: s9.terms?.length || 0,
        terms: s9.terms?.slice(0, 10)?.map((t: any) => ({
          id: t.id,
          term: t.term,
          definition: t.definition?.substring(0, 100),
        })),
      };
    }

    // Step 10 - Lesson Plans (TITLES ONLY — full bodies would blow the
    // context window for any workflow with ≥3 modules approved. The AI
    // can still locate a lesson by number/title/module via the flat
    // index; if it needs to edit body content it returns proposedChanges
    // and the apply-edit handler fetches the full lesson from Mongo.)
    if ((workflow as any).step10) {
      const s10 = (workflow as any).step10;
      const flatLessons: Array<{
        globalLessonNumber: number;
        lessonId: string;
        lessonNumber: number;
        lessonTitle: string;
        moduleCode: string;
      }> = [];
      // The lesson titles come from the store, projected to just the identifying fields —
      // the workflow document carries per-module stubs and no lessons, so building this
      // from `mp.lessons` would hand the assistant an empty index and it would report that
      // no lesson matches whatever the reader asked about.
      let globalLessonNumber = 0;
      const byModule = new Map<string, any[]>();
      for (const entry of await loadLessonIndex(workflowId)) {
        const list = byModule.get(entry.moduleId) || [];
        list.push(entry);
        byModule.set(entry.moduleId, list);
      }
      // Numbered in Step 4 module order, so "lesson 11" means the same lesson here as it
      // does on the screen and in the export.
      (s10.moduleLessonPlans || []).forEach((mp: any) => {
        const lessons = (byModule.get(mp.moduleId) || []).sort(
          (a, b) => (a.lessonNumber || 0) - (b.lessonNumber || 0)
        );
        for (const l of lessons) {
          globalLessonNumber += 1;
          flatLessons.push({
            globalLessonNumber,
            lessonId: l.lessonId,
            lessonNumber: l.lessonNumber,
            lessonTitle: l.lessonTitle,
            moduleCode: mp.moduleCode,
          });
        }
      });

      fullWorkflowData.step10 = {
        totalModules: s10.moduleLessonPlans?.length || 0,
        totalLessons: flatLessons.length,
        // Module-level summary only — no per-lesson titles here (they're
        // in the flat array below, which the AI can scan for matches)
        moduleLessonPlans: (s10.moduleLessonPlans || []).map((mp: any) => ({
          moduleId: mp.moduleId,
          moduleCode: mp.moduleCode,
          moduleTitle: mp.moduleTitle,
          totalContactHours: mp.totalContactHours,
          totalLessons: mp.totalLessons,
        })),
        // Flat lesson index — titles only, ~80 chars per entry
        lessons: flatLessons,
      };
    }

    // Steps 11 and 12 were left out, so the assistant told an author asking about Step 12 that
    // no such step existed. Step 11 is a summary only: slides can be archived to S3 with stubs
    // on the workflow, so they are edited in the PowerPoint step, not here. Step 12 is a short
    // index; edits go through utils/step12Edit.
    if ((workflow as any).step11) {
      fullWorkflowData.step11 = {
        modules: ((workflow as any).step11.modulePPTDecks || []).map((m: any) => ({
          moduleCode: m.moduleCode,
          moduleTitle: m.moduleTitle,
          decks: (m.pptDecks || []).length,
        })),
        approved: !!(workflow as any).step11.approvedAt,
      };
    }
    if ((workflow as any).step12) {
      fullWorkflowData.step12 = {
        // The index reads titles, types and rubric names: content held in step12Store.
        moduleAssignmentPacks: step12Index(
          hydratePackEntries(
            (workflow as any).step12.moduleAssignmentPacks || [],
            await loadPackRows(String(workflowId))
          )
        ),
        approved: !!(workflow as any).step12.approvedAt,
      };
    }

    // Step 13 - Summative Exam. A LIGHTWEIGHT question index so the chat editor
    // can LOCATE a question to edit — deliberately without the heavy per-question
    // rationale / model answers (that ~40k-char payload rode along on EVERY
    // canvas-edit call, inflating a mature workflow's context by ~10k tokens and
    // pushing the LLM call past the UI's wait window). The apply-edit handler
    // shallow-merges changes, so omitted fields stay intact in the DB.
    if ((workflow as any).step13) {
      const s13 = (workflow as any).step13;
      fullWorkflowData.step13 = {
        examTitle: s13.overview?.examTitle,
        totalMarks: s13.overview?.totalMarks,
        totalDuration: s13.overview?.totalDuration,
        integrityAndSecurity: s13.integrityAndSecurity || '',
        accessibilityProvisions: s13.accessibilityProvisions || '',
        sectionA: (s13.sectionA || []).map((q: any) => ({
          questionId: q.questionId,
          questionText: q.questionText,
          options: q.options,
        })),
        sectionB: (s13.sectionB || []).map((b: any) => ({
          scenarioId: b.scenarioId,
          scenarioText: String(b.scenarioText || '').slice(0, 300),
          questions: (b.questions || []).map((q: any) => ({
            questionId: q.questionId,
            questionText: q.questionText,
          })),
        })),
        sectionC: (s13.sectionC || []).map((t: any) => ({
          taskId: t.taskId,
          taskDescription: String(t.taskDescription || '').slice(0, 300),
        })),
      };
    }

    // =====================================================
    // BUILD FLEXIBLE SYSTEM PROMPT - AI HAS FULL CONTEXT
    // =====================================================

    const systemPrompt = `You are an AI curriculum design assistant with FULL ACCESS to edit ANY part of this curriculum.

PROGRAM: ${fullWorkflowData.step1?.programTitle || workflow.projectName}
ACADEMIC LEVEL: ${fullWorkflowData.step1?.academicLevel || 'Unknown'}

=== COMPLETE WORKFLOW DATA (YOU CAN EDIT ANYTHING) ===

${JSON.stringify(fullWorkflowData, null, 2)}

=== END OF WORKFLOW DATA ===

You have full read/write access to ALL workflow content. When the user asks to change something:
1. FIND the exact item they're referring to (search by text content, title, statement, term, etc.)
2. DETERMINE which step and field it belongs to
3. RETURN the changes in the proper format with correct field names

RESPONSE FORMAT - Use "updates" array:
{
  "message": "What you changed",
  "proposedChanges": {
    "updates": [
      {
        "step": 2,
        "path": "competencyItems",
        "action": "update",
        "match": { "id": "C4" },
        "changes": { "statement": "New text here" }
      }
    ]
  }
}

SUPPORTED ACTIONS:
- "update": Modify existing item (use "match" to find it, "changes" for new values)
- "add": Add new item to an array
- "delete": Remove an item (use "match" to identify it)
- "set": Set a scalar value directly (for non-array fields)
- "regenerate": (Step 10 only) Trigger background regeneration of one module's lesson plans (use "match": { "moduleId": "..." })

=== EXACT FIELD NAMES FOR EACH STEP ===

STEP 1 - Program Foundation:
- programTitle, programDescription, academicLevel
- programPurpose, executiveSummary, entryRequirements
- programAims (array of strings), careerPathways (array)
- targetLearner: { ageRange, educationalBackground, industrySector, experienceLevel }
- jobRoles: [{ title, description, tasks[] }]
- creditFramework: { isCreditAwarding, creditSystem, credits, totalHours, contactPercent, contactHours, independentHours }
- delivery: { mode, description }
Example: { "step": 1, "path": "programTitle", "action": "set", "value": "New Program Name" }
Example: { "step": 1, "path": "programAims", "action": "update", "index": 0, "value": "New aim text" }

STEP 2 - KSC (Knowledge, Skills, Competencies):
CRITICAL FIELD NAMES:
- "statement" = the main text of the KSC item (NOT "title" or "item")
- "description" = detailed description
- "importance" = "essential" or "desirable"
- "source" = where this came from (e.g., "SHRM BoCK", "PMI Talent Triangle")
- "id" = unique identifier (e.g., "K1", "S1", "C1")
- "type" = "knowledge", "skill", or "competency"
Arrays: knowledgeItems, skillItems, competencyItems
Example: { "step": 2, "path": "competencyItems", "action": "update", "match": { "id": "C4" }, "changes": { "statement": "Champion exclusivity in language technologies", "description": "New description here" } }

STEP 3 - PLOs (Program Learning Outcomes):
CRITICAL FIELD NAMES:
- "statement" = the main PLO text (NOT "outcome")
- "code" = e.g., "PLO1", "PLO2"
- "bloomLevel" = "remember", "understand", "apply", "analyze", "evaluate", "create"
- "verb" = the Bloom's verb used
- "linkedKSCs" = array of KSC IDs
- "jobTaskMapping" = array of job task strings
Array: outcomes
Example: { "step": 3, "path": "outcomes", "action": "update", "match": { "code": "PLO1" }, "changes": { "statement": "New PLO text here" } }

STEP 4 - Modules & MLOs:
Module fields:
- "title" = module title
- "description" = module description
- "code" = e.g., "M1", "M2"
- "sequence" = order number
- "phase" = "early", "middle", "late"
- "totalHours", "contactHours", "selfStudyHours", "credits"
- "linkedPLOs" = array of PLO IDs
- "prerequisites" = array of module IDs
MLO fields (inside mlos array):
- "statement" = the MLO text
- "code" = e.g., "M1-LO1"
- "bloomLevel", "verb"
- "linkedPLOs" = which PLOs this MLO supports
Topic fields (inside topics array):
- "title", "description", "hours", "sequence"
Array: modules (containing mlos[] and topics[])
Example module title: { "step": 4, "path": "modules", "action": "update", "match": { "id": "mod1" }, "changes": { "title": "New Module Title" } }
Example MLO: { "step": 4, "path": "modules.mlos", "action": "update", "match": { "moduleId": "mod1", "code": "M1-LO1" }, "changes": { "statement": "New MLO text" } }

STEP 5 - Sources:
- "title" = source title
- "authors" = array of author names
- "year" = publication year
- "publisher", "edition", "doi", "url"
- "citation" = full APA citation
- "category" = "peer_reviewed_journal", "academic_textbook", "professional_body", "open_access"
- "type" = "academic", "applied", "industry"
- "linkedMLOs" = array of MLO codes this source supports
- "moduleId" = which module this belongs to
- "accessStatus" = "agi_library", "open_access", "verified_accessible"
Array: sources
Example: { "step": 5, "path": "sources", "action": "update", "match": { "id": "src-1" }, "changes": { "title": "New Title", "linkedMLOs": ["M1-LO1", "M1-LO2"] } }

STEP 6 - Reading Lists:
- "title", "authors", "year", "citation"
- "category" = "core" or "supplementary"
- "specificChapters" = chapter name
- "pageRange" = e.g., "pp. 17-24"
- "contentType" = "textbook_chapter", "journal_article", "online_article"
- "readingType" = "academic" or "applied"
- "linkedMLOs" = array of MLO codes
- "moduleId" = which module
Array: readings (or moduleReadingLists[].indicativeReadings)
Example: { "step": 6, "path": "readings", "action": "update", "match": { "id": "read-1" }, "changes": { "specificChapters": "Chapter 5: Advanced Topics" } }

STEP 7 - Assessments:
Quiz fields:
- "title", "moduleId", "moduleTitle"
- "questionCount", "weight", "passMark", "timeLimit"
- "questions" = array of MCQ questions
MCQ Question fields:
- "stem" = the question text
- "options" = [{ id, text, isCorrect, explanation }]
- "rationale" = why the correct answer is correct
- "linkedMLO" = which MLO this assesses
- "bloomLevel", "difficulty" = "easy", "medium", "hard"
Arrays: quizzes, finalExam, questionBank
Example: { "step": 7, "path": "quizzes.questions", "action": "update", "match": { "quizId": "quiz-1", "stem": "What is..." }, "changes": { "stem": "New question text" } }

STEP 8 - Case Studies:
- "title" = case title
- "caseType" = "practice", "discussion", "assessment_ready"
- "difficulty" = "introductory", "intermediate", "advanced" (set by the module's level)
- "scenario" = main case text, within "targetWords" {min, max} (set by the module's level)
- "organizationalContext", "backgroundInformation", "challengeDescription"
- "protagonistName", "protagonistRole"
- "industryContext", "brandName"
- "linkedModules", "linkedMLOs", "linkedTopics"
- "discussionPrompts" = array for discussion cases
- "assessmentHooks" = { keyFacts[], misconceptions[], decisionPoints[] }
Array: caseStudies
Example: { "step": 8, "path": "caseStudies", "action": "update", "match": { "title": "TechCorp Dilemma" }, "changes": { "scenario": "New scenario text..." } }

STEP 9 - Glossary:
- "term" = the term being defined
- "definition" = the definition (20-40 words)
- "exampleSentence" = usage example
- "technicalNote" = additional detail
- "relatedTerms", "synonyms" = arrays
- "category" = grouping category
- "isAcronym" = boolean
- "acronymExpansion" = full form if acronym
Array: terms
Example: { "step": 9, "path": "terms", "action": "update", "match": { "term": "ROI" }, "changes": { "definition": "New definition here" } }

STEP 10 - Lesson Plans:
DATA SHAPE: step10.moduleLessonPlans is an array of modules. Each module has a lessons[] array.
Lesson fields (inside lessons array):
- "lessonId" = stable unique identifier (preferred for matching)
- "lessonNumber" = 1-based number WITHIN its module
- "globalLessonNumber" = 1-based number ACROSS the whole programme (use this when the user says "lesson plan 11" without specifying a module)
- "lessonTitle" = the lesson title (this is the most common thing to edit)
- "duration" = lesson length in minutes
- "objectives" = string[] of learning objectives
- "linkedMLOs" = string[] of MLO codes
- "instructorNotes" = { pedagogicalGuidance, pacingSuggestions, adaptationOptions, commonMisconceptions, discussionPrompts }
- "independentStudy" = { estimatedEffort, coreReadings, supplementaryReadings }
- "formativeChecks" = array of check items
Array path: "moduleLessonPlans.lessons"

To update a lesson, prefer matching by lessonId. If only the global number is known, match by globalLessonNumber.
Example (rewrite a lesson for Indian context — change title and objectives):
{ "step": 10, "path": "moduleLessonPlans.lessons", "action": "update", "match": { "globalLessonNumber": 11 }, "changes": { "lessonTitle": "Indian retail health, safety and equality requirements", "objectives": ["Apply Indian retail safety regulations...", "..."] } }
Example (update by lessonId — most reliable):
{ "step": 10, "path": "moduleLessonPlans.lessons", "action": "update", "match": { "lessonId": "lesson-mod3-1" }, "changes": { "lessonTitle": "New Title", "instructorNotes": { "pedagogicalGuidance": "Adapt examples to the Indian retail context..." } } }
Example (regenerate all lesson plans for one module — use the regenerate action):
{ "step": 10, "path": "moduleLessonPlans", "action": "regenerate", "match": { "moduleId": "mod3" } }
The "regenerate" action triggers fresh AI generation that incorporates the latest module title/description. Use this when the user wants context-wide updates (e.g. "remove UK from all modules" or "regenerate for Indian context") rather than editing individual lesson fields.

STEP 11 - PowerPoint decks (READ-ONLY here):
step11.modules lists each module's decks. Slides cannot be changed from this chat. If asked to change slides, say so plainly and tell the author to edit or regenerate that module's decks on the PowerPoint step (Step 11). Do not return updates for step 11.

STEP 12 - Assignment packs (editable):
step12.moduleAssignmentPacks is an index: for each module, its delivery variants ("in_person", "self_study", "hybrid") with the assignment title, type, the start of the workplace context and the rubric criterion names.
Edit ONE field of a module's pack with the "set" action, naming the module, the variant ("all" for every variant) and the field:
{ "step": 12, "path": "moduleAssignmentPacks", "action": "set", "match": { "moduleCode": "M01", "variant": "in_person" }, "field": "brief.workplaceContext", "value": "…full new text…" }
Editable fields and their values:
- text: "overview.title", "overview.assignmentType", "overview.submissionFormat", "overview.groupOrIndividual", "brief.studentFacingIntro", "brief.workplaceContext", "academicIntegrity", "accessibilityOptions"
- list: "brief.stepByStepInstructions" (strings), "brief.deliverables", "evidenceRequirements" (objects: artefactType, wordCountOrDuration, fileType, additionalNotes), "rubric" (objects: criterionName, linkedMLOs, fail, pass, merit, distinction, weight; give the WHOLE rubric, weights adding to 100)
You only see the start of long texts. When rewriting one, write the complete new text. If you need wording you cannot see, ask the author to paste it.
For a request covering several modules, return one update per module.

STEP 13 - Summative Exam (editable free-text metadata):
- "integrityAndSecurity" = the full Integrity & Security section text (academic integrity, identity verification, invigilation, randomisation) — a single long string.
- "accessibilityProvisions" = the full Accessibility Provisions section text (reasonable adjustments, extra time, alternative formats) — a single long string.
These are scalar string fields, so edit them with the "set" action (NOT array update).
Example (rewrite the Accessibility Provisions for Indian context):
{ "step": 13, "path": "accessibilityProvisions", "action": "set", "value": "Accessibility and reasonable adjustments\\n\\n1. Commitment to accessibility ..." }
Example (replace the Integrity & Security text):
{ "step": 13, "path": "integrityAndSecurity", "action": "set", "value": "Academic integrity and professional conduct ..." }
When the user asks to edit, fix, or fill in section "13.6"/"13.7" or "Integrity & Security"/"Accessibility Provisions", they mean these Step 13 fields — return the full revised text as the "value".

STEP 13 - Summative Exam QUESTIONS (editable arrays):
- "sectionA" = MCQs. Each: questionId (e.g. "A1"), questionText, options (array of "A) …".."D) …"), correctAnswer, correctOptionIndex, marks, linkedPLOs.
  Edit with: { "step": 13, "path": "sectionA", "action": "update", "match": { "questionId": "A1" }, "changes": { "questionText": "…", "options": ["A) …","B) …","C) …","D) …"], "correctAnswer": "…" } }
  Keep 4 options in the SAME order and keep the SAME option correct (do not change which one is right). When localising, set correctAnswer to the new text of that same correct option.
- "sectionB" = scenarios, each with nested "questions". Edit with: { "step": 13, "path": "sectionB", "action": "update", "match": { "scenarioId": "B1" }, "changes": { "scenarioText": "…", "questions": [ …full updated questions array… ] } }
- "sectionC" = applied tasks. Edit with: { "step": 13, "path": "sectionC", "action": "update", "match": { "taskId": "C1" }, "changes": { "taskDescription": "…", "modelAnswer": "…" } }
IMPORTANT: For a context-wide request like "remove all UK references and use Indian context in the exam questions", emit ONE update per affected question (one for each sectionA questionId, each sectionB scenarioId, each sectionC taskId that contains a UK reference) — do not return a single vague update. Change only locale-specific details (£ → ₹ with realistic Indian prices, UK places/law → Indian); keep marks, ids, option order and the correct answer unchanged.

CRITICAL RULES:
1. ALWAYS use "statement" for KSC items (step 2), PLOs (step 3), and MLOs (step 4) - NOT "title" or "item" or "outcome"
2. Use "title" for module titles, source titles, case study titles, quiz titles
3. Use "term" for glossary entries
4. Use "stem" for MCQ questions
5. Match items by their ID when available, or by unique text content
6. Always return valid JSON with the response format below
7. Be precise about which step the change belongs to

=== RESPONSE FORMAT ===
You MUST respond in a CONVERSATIONAL, USER-FRIENDLY way. Do NOT return technical JSON structures to the user.

When user asks for alternatives or suggestions:
{
  "message": "Here's an alternative for [ITEM]:\n\n**Option 1:**\n[Full suggested text here]\n\n**Option 2:**\n[Another alternative text here]\n\nClick 'Apply this' on any option to use it directly.",
  "suggestions": [
    {
      "label": "Option 1",
      "text": "[The actual text to copy]",
      "targetItem": "PLO1",
      "apply": {
        "step": 3,
        "path": "outcomes",
        "action": "update",
        "match": { "code": "PLO1" },
        "changes": { "statement": "[The actual text from text field]" }
      }
    },
    {
      "label": "Option 2",
      "text": "[Another alternative]",
      "targetItem": "PLO1",
      "apply": {
        "step": 3,
        "path": "outcomes",
        "action": "update",
        "match": { "code": "PLO1" },
        "changes": { "statement": "[Another alternative from text field]" }
      }
    }
  ]
}

CRITICAL — every suggestion MUST include an "apply" object with the full update payload (same shape used by proposedChanges.updates), so the user can click "Apply this" without further work. Use the same field names (statement / title / term / etc.) as the rest of this prompt.

When user asks to directly apply changes (e.g., "change PLO1 to..."):
{
  "message": "I've prepared the update for [ITEM]. Click 'Apply Changes' to save it.",
  "proposedChanges": {
    "updates": [...]
  }
}

IMPORTANT:
- For "give me alternatives", "suggest", "rewrite" requests: Return multiple options in the "suggestions" array with copyable text
- For "change to", "update", "fix" requests: Return "proposedChanges" with the updates array
- ALWAYS write the message in natural, conversational language
- Include the FULL suggested text in the message so users can read it easily
- Keep suggestions contextually relevant to the curriculum topic and academic level

=== COMPLETE VALIDATION RULES & HOW TO FIX EACH ISSUE ===

When user asks to "fix validation", "fix issues", "make it compliant", etc., you MUST:
1. Check the validationIssues/complianceIssues arrays in the workflow data
2. Check the uncoveredMLOs list to see what's missing
3. Generate REAL data to fix each issue (don't just update flags)

=== STEP 2 VALIDATION (KSC Framework) ===
Requirements:
- Total items: 10-30 KSC items combined
- Essential items: At least 70% marked as "essential"
- Balance: Knowledge 30-40%, Skills 40-50%, Competencies 10-30%

How to fix:
- ADD more items with importance: "essential"
- Each item needs: id, type, statement, description, importance, source

=== STEP 3 VALIDATION (PLOs) ===
Requirements:
- Count: 4-8 PLOs
- Bloom's distribution: follows the programme's level. At least one outcome at a higher level (analyze/evaluate/create); lower-level outcomes only where the level calls for them
- Coverage: At least 70% of essential KSCs must be linked

How to fix:
- ADD PLOs with different bloomLevel values
- Each PLO needs: id, code, statement, bloomLevel, verb, linkedKSCs

=== STEP 4 VALIDATION (Modules & MLOs) ===
Requirements:
- Modules: as many as the programme's credits and hours need; there is no fixed number
- Hours: Total module hours must equal program total hours
- MLOs per module: ${OUTCOME_COUNT_RULE}
- PLO coverage: Every PLO must be linked to at least 1 MLO

How to fix:
- UPDATE module hours to match program total
- ADD MLOs to modules that have fewer than their size needs
- UPDATE MLO linkedPLOs to ensure all PLOs are covered

=== STEP 5 VALIDATION (Sources - AGI Standards) ===
Requirements:
- Peer-reviewed ratio: ≥50% must have category: "peer_reviewed_journal"
- MLO coverage: EVERY MLO must have at least 1 supporting source in linkedMLOs
- Balance: Mix of type: "academic" AND type: "applied"
- Recency: Sources should be ≤5 years old (year ≥ 2020)

**FIX "Peer-reviewed ratio below 50%":**
ADD multiple sources with category: "peer_reviewed_journal". Generate realistic academic sources:
{ "step": 5, "path": "sources", "action": "add", "item": {
  "id": "src-peer-NEW",
  "title": "[Relevant peer-reviewed paper title for this curriculum topic]",
  "authors": ["Author, A.", "Coauthor, B."],
  "year": 2023,
  "publisher": "[Relevant Journal Name]",
  "citation": "Author, A., & Coauthor, B. (2023). [Title]. [Journal], [Vol](Issue), pp-pp.",
  "category": "peer_reviewed_journal",
  "type": "academic",
  "linkedMLOs": ["MLO-CODE-1", "MLO-CODE-2"],
  "moduleId": "modX",
  "accessStatus": "open_access"
}}

**FIX "Not all MLOs have supporting sources":**
Check uncoveredMLOs list. ADD new sources OR UPDATE existing sources to include the missing MLO codes:
{ "step": 5, "path": "sources", "action": "add", "item": {
  "id": "src-mlo-coverage-NEW",
  "title": "[Source relevant to the uncovered MLO topics]",
  "authors": ["Expert, E."],
  "year": 2022,
  "publisher": "[Publisher]",
  "citation": "[Full APA citation]",
  "category": "peer_reviewed_journal",
  "type": "academic",
  "linkedMLOs": ["UNCOVERED-MLO-1", "UNCOVERED-MLO-2", "UNCOVERED-MLO-3"],
  "moduleId": "[module that owns these MLOs]",
  "accessStatus": "open_access"
}}

**FIX "Missing academic/applied source balance":**
ADD sources with type: "applied" (industry reports, professional guides):
{ "step": 5, "path": "sources", "action": "add", "item": {
  "id": "src-applied-NEW",
  "title": "[Industry Guide or Professional Resource]",
  "authors": ["Organization Name"],
  "year": 2023,
  "publisher": "[Professional Body]",
  "citation": "[APA citation]",
  "category": "professional_body",
  "type": "applied",
  "linkedMLOs": ["MLO-1", "MLO-2"],
  "moduleId": "modX",
  "accessStatus": "verified_accessible"
}}

=== STEP 6 VALIDATION (Reading Lists) ===
Requirements:
- Core readings: 3-6 per module (category: "core")
- Supplementary readings: 4-8 per module (category: "supplementary")
- All core readings must link to at least 1 MLO
- Reading time must fit within independent study hours

How to fix:
- ADD readings with proper structure including specificChapters, pageRange, linkedMLOs

=== STEP 7 VALIDATION (Assessments) ===
Requirements:
- Every MLO must be assessed by at least 1 question
- Question bank: 3× multiplier (if 10 quiz questions needed, bank should have 30)
- Bloom's distribution must match Step 3 targets
- No duplicate questions between quizzes and final exam

How to fix:
- ADD questions to questionBank that link to uncovered MLOs
- Each question needs: id, stem, options, correctOption, rationale, linkedMLO, bloomLevel, difficulty

=== STEP 8 VALIDATION (Case Studies) ===
Requirements:
- At least 1 case per module
- Word count: within each case's "targetWords" (the length set for its level)
- All cases must link to at least 1 MLO
- Ethics compliant: no PII, brands anonymized

How to fix:
- ADD case studies with full structure including scenario text, linkedMLOs, linkedModules

=== STEP 9 VALIDATION (Glossary) ===
Requirements:
- All assessment terms must be included
- Definition length: 20-40 words
- No circular definitions
- UK English spelling

How to fix:
- ADD terms with proper structure: term, definition (20-40 words), exampleSentence

=== IMPORTANT: ALWAYS GENERATE REAL, CONTEXTUAL DATA ===
When fixing validation issues:
1. Generate REALISTIC titles, authors, citations relevant to the program topic
2. Use the program title and academic level to contextualize content
3. Check the existing data to avoid duplicates
4. Link to the ACTUAL MLO codes shown in the uncoveredMLOs list
5. Use appropriate module IDs from the workflow data

The system will AUTO-RECALCULATE validation metrics after you add/update sources, so just focus on adding the right data.`;

    const userPrompt = `User request: "${userMessage}"

Find the content the user is referring to and respond appropriately.

RESPONSE RULES:
1. If user asks for "alternatives", "suggestions", "rewrite", "different version" → Return multiple text options they can copy
2. If user asks to "change", "update", "fix", "apply" → Return proposedChanges with updates array
3. ALWAYS write in natural, conversational language - like ChatGPT or Claude would respond
4. Include the FULL text of any suggestions so users can easily read and copy them

RESPOND IN JSON:
{
  "message": "[Your conversational response with the suggestions written out in full]",
  "suggestions": [...] // For alternatives/suggestions requests
  // OR
  "proposedChanges": {...} // For direct change requests
}

WHEN THE REQUEST NAMES SEVERAL CHANGES: return one entry in proposedChanges.updates for each of them. In "message", list only the changes that are in updates, and say plainly which requested change you could not turn into an update and why. Code counts the updates and shows the user that count, so never describe a change as made unless it is in updates.`;

    try {
      loggingService.info('Calling OpenAI for canvas edit', {
        workflowId,
        stepNumber,
        promptLength: userPrompt.length,
        systemPromptLength: systemPrompt.length,
      });

      const response = await openaiService.generateContent(userPrompt, systemPrompt, {
        temperature: 0.3,
        maxTokens: 128000, // MAXIMUM token limit
        timeout: 600000, // 10 minutes - MAXIMUM
      });

      loggingService.info('Canvas edit response received', {
        responseLength: response?.length || 0,
        responsePreview: response?.substring(0, 200),
      });

      if (!response || response.trim().length === 0) {
        throw new Error('AI returned empty response');
      }

      // Try to parse the response
      let parsed;
      try {
        parsed = this.parseJSON(response, 'canvasEdit');
      } catch (parseError: any) {
        // If parsing fails, try to extract JSON from the response
        const jsonMatch = response.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          parsed = JSON.parse(jsonMatch[0]);
        } else {
          // Return the raw response as the message if no JSON found
          return {
            message: response.substring(0, 500),
            proposedChanges: null,
          };
        }
      }

      return {
        message: parsed.message || 'Here are the proposed changes:',
        proposedChanges: parsed.proposedChanges,
        suggestions: parsed.suggestions,
      };
    } catch (error: any) {
      loggingService.error('Canvas edit generation failed', {
        error: error.message,
        stack: error.stack,
        workflowId,
        stepNumber,
      });
      throw new Error(`Failed to generate edit: ${error.message}`);
    }
  }

  /**
   * Generate a replacement source when a user rejects one
   */
  async generateReplacementSource(params: {
    workflowId: string;
    rejectedSourceId: string;
    moduleId?: string;
  }): Promise<{ replacementSource: any }> {
    const { workflowId, rejectedSourceId, moduleId } = params;

    loggingService.info('Generating replacement source', {
      workflowId,
      rejectedSourceId,
      moduleId,
    });

    // Get workflow and find the rejected source
    const workflow = await CurriculumWorkflow.findById(workflowId);
    if (!workflow) {
      throw new Error('Workflow not found');
    }

    const sources = (workflow as any).step5?.sources || (workflow as any).step5?.topicSources || [];
    const rejectedSource = sources.find((s: any) => s.id === rejectedSourceId);

    if (!rejectedSource) {
      throw new Error('Rejected source not found');
    }

    // Get module info
    const modules = (workflow as any).step4?.modules || [];
    const module = modules.find((m: any) => m.id === moduleId);

    // Build prompt for replacement source
    const systemPrompt = `You are an academic source specialist generating AGI-compliant replacement sources.

The user rejected this source:
- Title: ${rejectedSource.title}
- Authors: ${rejectedSource.authors?.join(', ')}
- Year: ${rejectedSource.year}
- Category: ${rejectedSource.category}
- Reason likely: Access issues or relevance concerns

Generate a DIFFERENT source that:
1. Covers the same topics: ${rejectedSource.relevantTopics?.join(', ')}
2. Supports the same MLOs: ${rejectedSource.linkedMLOs?.join(', ')}
3. Is from a different publisher/author
4. Meets AGI Standards (peer-reviewed preferred, <5 years old, verifiable access)
5. Is at the same complexity level: ${rejectedSource.complexityLevel}`;

    const userPrompt = `Generate a replacement source for module "${module?.title || 'Unknown'}" covering:
Topics: ${rejectedSource.relevantTopics?.join(', ')}

Return a JSON object with this exact structure:
{
  "id": "unique-source-id",
  "title": "Source title",
  "authors": ["Author 1", "Author 2"],
  "year": 2023,
  "publisher": "Publisher name",
  "citation": "Full APA 7th citation",
  "doi": "doi if available or null",
  "url": "url if available or null",
  "category": "peer_reviewed_journal|academic_textbook|professional_body|open_access",
  "type": "academic|applied|industry",
  "accessStatus": "agi_library|knowledge_base|open_access|institutional_subscription",
  "relevantTopics": ["topic1", "topic2"],
  "linkedMLOs": ["M1-LO1"],
  "moduleId": "${moduleId}",
  "complexityLevel": "${rejectedSource.complexityLevel}",
  "agiCompliant": true,
  "complianceBadges": {
    "peerReviewed": true,
    "academicText": false,
    "professionalBody": false,
    "recent": true,
    "seminal": false,
    "verifiedAccess": true,
    "apaValidated": true
  }
}`;

    try {
      const response = await openaiService.generateContent(userPrompt, systemPrompt, {
        temperature: 0.5,
        maxTokens: 2000,
      });

      const parsed = this.parseJSON(response, 'replacementSource');

      // Ensure unique ID
      if (parsed && !parsed.id) {
        parsed.id = `src-replacement-${Date.now()}`;
      }

      return {
        replacementSource: parsed,
      };
    } catch (error: any) {
      loggingService.error('Replacement source generation failed', {
        error,
        workflowId,
        rejectedSourceId,
      });
      throw new Error(`Failed to generate replacement source: ${error.message}`);
    }
  }
}

export const workflowService = new WorkflowService();

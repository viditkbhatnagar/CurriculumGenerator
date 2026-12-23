/**
 * Assessment Generator Contract Types
 * Based on the comprehensive assessment generation schema
 *
 * This implements a full assessment system with:
 * - Formative assessments (per module)
 * - Summative assessments (course/module level) with components
 * - Sample question banks (MCQ, SJT, case, essay, practical)
 * - LMS package structures
 */

import { BloomLevel } from './newWorkflow';
import type { AssessmentRules } from '../services/assessmentRules';

// ============================================================================
// USER PREFERENCES (INPUT)
// ============================================================================

export type AssessmentStructure =
  | 'formative_only'
  | 'summative_only'
  | 'both_formative_and_summative';

export type AssessmentBalance =
  | 'mostly_knowledge_based'
  | 'mostly_applied'
  | 'mostly_scenario_based'
  | 'blended_mix';

export type CertificationStyle =
  | 'SHRM'
  | 'PMI'
  | 'ASCM'
  | 'SCOR'
  | 'CIPS'
  | 'AHLEI'
  | 'CMA'
  | 'None';

export type AcademicType =
  | 'Essays'
  | 'Case-study reports'
  | 'Presentations'
  | 'Portfolios'
  | 'Research papers'
  | 'Short written responses'
  | 'None';

export type SummativeFormat =
  | 'mcq_exam'
  | 'written_assignment'
  | 'case_study_analysis'
  | 'project_capstone'
  | 'mixed_format'
  | 'user_defined';

export type FormativeType =
  | 'Short quizzes'
  | 'MCQ knowledge checks'
  | 'Scenario-based micro-tasks'
  | 'Worksheets / problem sets'
  | 'Short written reflections'
  | 'Mini-case exercises'
  | 'Discussion prompts'
  | 'Practice simulations'
  | 'Coding / technical tasks'
  | 'None';

/**
 * The formative types used when a request names none: the Step 7 form's own starting selection
 * (every type except coding tasks, which an author opts into). The server used to fall back to
 * the two quiz types alone, so a run started without the form graded every module by quiz, the
 * fault Logan reported on 17 November 2026 (audit of 21 December 2026).
 */
export const DEFAULT_FORMATIVE_TYPES: FormativeType[] = [
  'Short quizzes',
  'MCQ knowledge checks',
  'Scenario-based micro-tasks',
  'Worksheets / problem sets',
  'Short written reflections',
  'Mini-case exercises',
  'Discussion prompts',
  'Practice simulations',
];

export type AssessmentMappingStrategy = 'hybrid'; // Currently fixed to hybrid

export type HigherOrderPloPolicy = 'yes' | 'no' | 'partial';

export interface AssessmentWeightages {
  formative?: number;
  summative?: number;
  mcqComponents?: number;
  writtenComponents?: number;
  practicalComponents?: number;
  projectCapstone?: number;
}

export interface AssessmentUserPreferences {
  assessmentStructure: AssessmentStructure;
  assessmentBalance: AssessmentBalance;
  certificationStyles: CertificationStyle[];
  academicTypes: AcademicType[];
  summativeFormat: SummativeFormat;
  userDefinedSummativeDescription?: string;
  formativeTypesPerUnit: FormativeType[];
  formativePerModule: number;
  weightages: AssessmentWeightages;
  assessmentMappingStrategy: AssessmentMappingStrategy;
  higherOrderPloPolicy: HigherOrderPloPolicy;
  higherOrderPloRules?: string;
  useRealWorldScenarios: boolean;
  alignToWorkplacePerformance: boolean;
  integratedRealWorldSummative: boolean;
  generateSampleQuestions: boolean; // Always true
  /**
   * Optional market/region to localise examples, brands, currency, regulatory
   * references and English spelling to (e.g. "India", "Indian fashion retail").
   * When empty the generator stays region-neutral.
   */
  targetMarket?: string;
}

// ============================================================================
// FORMATIVE ASSESSMENTS (OUTPUT)
// ============================================================================

/**
 * What an assessment is FOR, which decides whether it carries marks.
 *
 * OTHM states the distinction plainly: formative assessment is "used during the learning
 * process", "provides feedback on learning-in-process" and is "dialogue-based, UNGRADED";
 * summative assessment is "used at the end of the learning process", "evaluates achievement
 * against learning outcomes and assessment criteria" and is "GRADED Pass / Refer".
 *
 * Step 7 had no field of this kind at all. It generated two graded, weighted, rubric-bearing
 * assessments per module and filed them under `formativeAssessments`, so a programme's
 * subject-matter expert opened the document and found marks, weightings, rubrics and graded
 * deliverables beneath a heading that means the opposite.
 */
export type AssessmentPurpose = 'formative' | 'module_summative';

export interface FormativeAssessment {
  id: string;
  moduleId: string;
  title: string;
  assessmentType: string; // quiz, mini_case, reflection, worksheet, etc.
  /**
   * Formative (ungraded, during learning) or module summative (graded, end of module).
   * Absent on records generated before the distinction existed — treat those as
   * `module_summative`, which is what they are in substance.
   */
  purpose?: AssessmentPurpose;
  /** False for formative activity: no marks, no weighting, no rubric. */
  graded?: boolean;
  description: string;
  instructions: string;
  /**
   * What the tutor says back, and what the learner checks themselves against.
   *
   * The graded half of OTHM's table had a rich representation here and the dialogue half had
   * none, so there was nothing the export could have rendered as formative even if it had
   * been relabelled.
   */
  feedbackGuidance?: string;
  discussionPrompts?: string[];
  selfCheckCriteria?: string[];
  alignedPLOs: string[];
  alignedMLOs: string[];
  /**
   * The Bloom levels of the MLOs this assessment is mapped to.
   *
   * Derived from the curriculum after generation, never taken from the model — it is what
   * the Word export prints as the assessment's Bloom claim, and asked for it directly the
   * model named levels no aligned outcome held.
   */
  targetBloomLevels?: string[];
  assessmentCriteria: string[]; // High-level criteria (not full rubric)
  maxMarks?: number;
  questions?: Array<{
    // Actual questions for the assessment
    questionNumber: number;
    questionText: string;
    questionType: QuestionType;
    options?: string[]; // For MCQ
    correctAnswer?: string | number; // For MCQ (index) or short answer
    points: number;
    /** The id of the single MLO this question evidences — what the Bloom floor is checked against. */
    alignedMLO?: string | null;
    bloomLevel?: string;
    difficulty?: string;
    rationale?: string;
  }>;
}

/**
 * The question types the exporter and the LMS know how to render.
 *
 * Left free, one programme came back with nineteen distinct values including four spellings
 * of short answer, so anything keying on the type saw four types where there was one.
 */
export type QuestionType =
  | 'mcq'
  | 'short_answer'
  | 'scenario'
  | 'calculation'
  | 'practical'
  | 'file_upload';

// ============================================================================
// SUMMATIVE ASSESSMENTS (OUTPUT)
// ============================================================================

export type SummativeScope = 'course_level' | 'module_level';

export type ComponentType =
  | 'mcq_section'
  | 'sjt_section'
  | 'case_section'
  | 'essay_section'
  | 'project_section'
  | 'practical_section'
  | 'presentation_section'
  | 'portfolio_section'
  | 'other';

export interface AssessmentComponent {
  id: string;
  name: string;
  componentType: ComponentType;
  weight: number;
  description: string;
}

export interface PLOAlignment {
  ploId: string;
  componentIds: string[];
}

export type MarkingModelType = 'criteria_only' | 'full_rubric';

export interface AssessmentCriterion {
  name: string;
  description: string;
  weight?: number;
}

export interface RubricLevel {
  levelName: string;
  levelDescriptor: string;
  thresholdMarks?: number;
}

export interface MarkingModel {
  type: MarkingModelType;
  criteria: AssessmentCriterion[];
  rubricLevels?: RubricLevel[];
}

export interface SummativeAssessment {
  id: string;
  scope: SummativeScope;
  moduleId?: string; // Present if scope = module_level
  title: string;
  format: SummativeFormat;
  overview: string;
  alignmentTable: PLOAlignment[];
  components: AssessmentComponent[];
  markingModel: MarkingModel;
}

// ============================================================================
// SAMPLE QUESTIONS (OUTPUT)
// ============================================================================

export interface MCQOption {
  text: string;
  effectivenessRank?: number; // For SJT
  isPreferred?: boolean; // For SJT
}

export interface MCQSampleQuestion {
  stem: string;
  options: string[];
  correctOptionIndex: number;
  rationale?: string;
  alignedPLOs?: string[];
}

export interface SJTSampleQuestion {
  scenario: string;
  options: MCQOption[];
  guidance?: string;
  alignedPLOs?: string[];
}

export interface CaseSampleQuestion {
  caseText: string;
  prompts: string[];
  alignedPLOs?: string[];
}

export interface EssaySamplePrompt {
  promptText: string;
  expectedFocus?: string;
  alignedPLOs?: string[];
}

export interface PracticalSampleTask {
  taskDescription: string;
  evidenceRequired?: string;
  assessmentCriteria?: string[];
  alignedPLOs?: string[];
}

export interface SampleQuestions {
  mcq: MCQSampleQuestion[];
  sjt: SJTSampleQuestion[];
  caseQuestions: CaseSampleQuestion[];
  essayPrompts: EssaySamplePrompt[];
  practicalTasks: PracticalSampleTask[];
}

// ============================================================================
// LMS PACKAGES (OUTPUT)
// ============================================================================

export interface LMSPackages {
  canvas?: Record<string, any>; // Logical representation
  moodle?: Record<string, any>;
  blackboard?: Record<string, any>;
}

// ============================================================================
// ASSESSMENT GENERATION REQUEST
// ============================================================================

export interface AssessmentGenerationRequest {
  programFoundation: any; // From Step 1
  competencyFrameworks: any; // From Step 2
  courseFramework: any; // From Step 3/4
  modules: any[]; // From Step 4
  topicSources: any[]; // From Step 5
  readingLists: any[]; // From Step 6
  userPreferences: AssessmentUserPreferences;
  /** The institution's stated assessment rules (services/assessmentRules). */
  assessmentRules?: AssessmentRules;
  /** Each module's level block, by module id (services/moduleContext). */
  moduleContexts?: Record<string, string>;
  /** What the uploaded course document holds (services/courseContentPlacement). */
  imported?: import('../services/courseContent').CourseContent | null;
  /** Called between model calls; throws StepStopped when the run must stop (services/stepStop). */
  checkpoint?: () => Promise<void>;
}

// ============================================================================
// ASSESSMENT GENERATION RESPONSE
// ============================================================================

export interface AssessmentGenerationResponse {
  formativeAssessments: FormativeAssessment[];
  summativeAssessments: SummativeAssessment[];
  sampleQuestions: SampleQuestions;
  lmsPackages: LMSPackages;
}

// ============================================================================
// STEP 7 WITH NEW CONTRACT
// ============================================================================

export interface Step7AssessmentsNew extends AssessmentGenerationResponse {
  // User preferences that were used
  userPreferences: AssessmentUserPreferences;

  // Validation
  validation: {
    allFormativesMapped: boolean;
    allSummativesMapped: boolean;
    weightsSum100: boolean;
    sufficientSampleQuestions: boolean;
    plosCovered: boolean;
  };

  // Metadata
  generatedAt: Date;
  validatedAt?: Date;
  approvedAt?: Date;
  approvedBy?: string;
}

// ============================================================================
// GENERATION PROGRESS TRACKING
// ============================================================================

export interface AssessmentGenerationProgress {
  stage: 'formative' | 'summative' | 'samples' | 'lms' | 'complete' | 'error';
  currentModule?: string;
  currentType?: string;
  totalSteps: number;
  completedSteps: number;
  estimatedTimeRemaining?: number; // seconds
  error?: string;
  /**
   * Partial results emitted as each module completes, for the Step 7 SSE stream.
   *
   * The streaming callbacks have passed this since streaming was added; the interface never
   * declared it, so the file did not compile under ts-jest and could not be tested at all.
   */
  data?: Record<string, unknown>;
}

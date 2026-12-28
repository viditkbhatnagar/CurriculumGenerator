/**
 * CurriculumWorkflow Model
 * Implements the 13-Step AI-Integrated Curriculum Generator Workflow v2.4
 *
 * Steps:
 * 1. Program Foundation (15-20 min)
 * 2. Competency & Knowledge Framework - KSA (10-15 min)
 * 3. Program Learning Outcomes - PLOs (15-20 min)
 * 4. Course Framework & MLOs (25-30 min)
 * 5. Topic-Level Sources - AGI Standards (10 min)
 * 6. Reading Lists (8 min)
 * 7. Auto-Gradable Assessments - MCQ-First (15-20 min)
 * 8. Case Studies (10-15 min)
 * 9. Glossary - Auto-Generated (5 min)
 * 10. Lesson Plans (15-20 min)
 * 11. PPT Generation (15-20 min)
 * 12. Assignment Packs - 3 delivery variants per module (15-25 min)
 * 13. Summative Exam Package (10-15 min)
 *
 * Total: 3-4 hours of SME time
 */

import { programmeNameFor } from '../utils/programmeName';
import type { AssessmentRules } from '../services/assessmentRules';
import mongoose, { Schema, Document } from 'mongoose';
import { applySoftDeleteFilter, applySoftDeleteToPipeline } from '../utils/softDelete';
import { recordStepApproved } from '../services/stepGating';

// ============================================================================
// STEP 10 INTERFACES - Lesson Plans (Separated from PPT for timeout prevention)
// ============================================================================

export interface ReadingReference {
  sourceId: string;
  citation: string;
  estimatedMinutes: number;
}

export interface ReadingAssignment {
  sourceId: string;
  citation: string;
  estimatedMinutes: number;
  complexityLevel: 'introductory' | 'intermediate' | 'advanced';
}

export interface CharacterBrief {
  characterName: string;
  role: string;
  background: string;
  objectives: string[];
}

export interface LessonActivity {
  activityId: string;
  sequenceOrder: number;
  type:
    | 'mini_lecture'
    | 'discussion'
    | 'demonstration'
    | 'practice'
    | 'role_play'
    | 'case_analysis'
    | 'group_work'
    | 'assessment'
    | 'break'
    | 'ai_activity';
  // Whether this activity has students using a generative AI tool as part of the
  // learning. Set on the AI-themed activity in each lesson and used by exports/UI
  // to surface "Applied AI" content distinctly.
  involvesAI?: boolean;
  title: string;
  description: string;
  duration: number; // minutes
  teachingMethod: string;
  resources: string[];
  instructorActions: string[];
  studentActions: string[];
}

export interface CaseStudyActivity {
  caseStudyId: string;
  caseTitle: string;
  activityType: 'practice' | 'discussion' | 'assessment_ready';
  duration: number;
  learningPurpose: string;
  linkedMLOs: string[];
  linkedPLOs: string[];

  instructorInstructions: string;
  studentOutputExpectations: string[];

  assessmentHooks: {
    keyFacts: string[];
    misconceptions: string[];
    decisionPoints: string[];
  };

  // Role-play components (if applicable)
  rolePlay?: {
    characterBriefs: CharacterBrief[];
    decisionPrompts: string[];
    debriefQuestions: string[];
  };

  isFirstAppearance: boolean;
  previousAppearanceRef?: string;
}

export interface FormativeCheck {
  checkId: string;
  type: 'mcq' | 'quick_poll' | 'discussion_question' | 'reflection';
  question: string;
  options?: string[];
  correctAnswer?: string;
  explanation?: string;
  linkedMLO: string;
  duration: number; // minutes
}

export interface LessonPlan {
  /**
   * The sources the lesson writer was given and told to teach from (services/lessonSources):
   * Step 6 readings by source id, and passages from the programme's ingested textbooks.
   * Absent on lessons written before 16 October 2026 and on template fallbacks.
   */
  groundedIn?: {
    sourceIds: string[];
    bookPassages: number;
    /** Why no textbook passage was given, when bookPassages is 0. */
    passageNote?: string;
    at: Date | string;
  };
  // Metadata
  lessonId: string;
  lessonNumber: number;
  lessonTitle: string;
  duration: number; // minutes (60-180)

  // Learning alignment
  linkedMLOs: string[];
  linkedPLOs: string[];
  linkedKSCs?: string[];
  bloomLevel: string;

  // Objectives
  objectives: string[];

  // Activity sequence
  activities: LessonActivity[];

  // Materials
  materials: {
    pptDeckRef: string;
    caseFiles: string[];
    readingReferences: ReadingReference[];
  };

  // Instructor guidance
  instructorNotes: {
    pedagogicalGuidance: string;
    pacingSuggestions: string;
    adaptationOptions: string[];
    commonMisconceptions: string[];
    discussionPrompts: string[];
  };

  // Independent study
  independentStudy: {
    coreReadings: ReadingAssignment[];
    supplementaryReadings: ReadingAssignment[];
    estimatedEffort: number; // minutes
  };

  // Integrated case study (if applicable)
  caseStudyActivity?: CaseStudyActivity;

  // Faculty-facing topic breakdown (what to teach in this lesson)
  topicCoverage?: {
    exactTopic: string;
    subtopics: string[];
    practicalActivity: string;
    studentEvidence: string;
  };

  // Per-lesson independent (self-study) activity block
  independentActivity?: {
    sourceMaterialMapping: string;
    independentTask: string;
    aiPlatformSupport: string;
    studentEvidence: string;
  };

  // Formative checks
  formativeChecks: FormativeCheck[];
}

export interface PPTDeckReference {
  deckId: string;
  lessonId: string;
  lessonNumber: number;
  slideCount: number;
  pptxPath?: string;
  pdfPath?: string;
  imagesPath?: string;
}

export interface ModuleLessonPlan {
  moduleId: string;
  moduleCode: string;
  moduleTitle: string;
  moduleDescription?: string;
  totalContactHours: number;
  totalLessons: number;

  lessons: LessonPlan[];

  // PPT references
  pptDecks: PPTDeckReference[];
}

export interface Step10LessonPlans {
  // Module lesson plans
  moduleLessonPlans: ModuleLessonPlan[];

  // How many lessons each module was curated to hold, keyed by moduleId. A
  // regenerate deletes the module's plan before the job runs, so this is what
  // the generator sizes itself against instead of deriving a count from
  // contact hours (which pads the difference with filler lessons).
  plannedLessonCounts?: Record<string, number>;

  // Validation results
  validation: {
    allModulesHaveLessonPlans: boolean;
    allLessonDurationsValid: boolean;
    totalHoursMatch: boolean;
    allMLOsCovered: boolean;
    caseStudiesIntegrated: boolean;
    assessmentsIntegrated: boolean;
  };

  // Summary statistics
  summary: {
    totalLessons: number;
    totalContactHours: number;
    averageLessonDuration: number;
    caseStudiesIncluded: number;
    formativeChecksIncluded: number;
  };

  // Metadata
  generatedAt: Date;
  validatedAt?: Date;
  approvedAt?: Date;
  approvedBy?: string;
}

// ============================================================================
// STEP 11 INTERFACES - PPT Generation (Separated from Lesson Plans)
// ============================================================================

export interface PPTSlide {
  slideNumber: number;
  slideType:
    | 'title'
    | 'objectives'
    | 'concepts'
    | 'content'
    | 'case_study'
    | 'formative_check'
    | 'summary'
    | 'independent_study'
    | 'references';
  title: string;
  content: {
    type:
      | 'title'
      | 'content'
      | 'table'
      | 'two_column'
      | 'bullets'
      | 'concept'
      | 'process'
      | 'matrix';
    title: string;
    content?: string | string[];
    table?: {
      headers: string[];
      rows: string[][];
    };
    leftColumn?: string[];
    rightColumn?: string[];
    leftTitle?: string;
    rightTitle?: string;
    definition?: string;
    explanation?: string;
    example?: string;
    steps?: { title: string; text?: string }[];
    quadrants?: { title: string; text?: string }[];
    xAxis?: string;
    yAxis?: string;
    notes?: string;
    /** Ids of the lesson's linked outcomes this slide teaches. */
    mlos?: string[];
  };
  speakerNotes: string;
  visualSuggestion?: string;
}

export interface PPTDeck {
  deckId: string;
  lessonId: string;
  moduleCode: string;
  lessonNumber: number;
  lessonTitle: string;
  slides: PPTSlide[];
  slideCount: number;
  deliveryMode: string;
  generatedAt: Date;
  /** "ai" for slides the model wrote; "outline" for a fallback built from the lesson plan. */
  generatedBy?: 'ai' | 'outline';
  /** Ends with its summary slide and has at least 10 slides (pptLessonContent.deckComplete). */
  complete?: boolean;
  validation: {
    slideCountValid: boolean;
    mlosCovered: boolean;
    citationsValid: boolean;
    glossaryTermsDefined: boolean;
    hasFormativeSlide?: boolean;
    /** null when the lesson has no case study. */
    hasCaseSlide?: boolean | null;
  };
  /** Which linked outcomes the slides teach, computed in code (services/deckRules). */
  mloCoverage?: { checked: boolean; covered: string[]; missing: string[] };
}

export interface ModulePPTDecks {
  moduleId: string;
  moduleCode: string;
  moduleTitle: string;
  totalLessons: number;
  pptDecks: PPTDeck[];
  // When set, the decks' full slide content is archived in S3 at this key and
  // only lightweight slide stubs are kept inline (keeps the workflow document
  // under MongoDB's 16MB limit). See services/pptDeckStore.ts.
  slidesS3Key?: string;
}

export interface Step11PPTGeneration {
  // Module PPT decks
  modulePPTDecks: ModulePPTDecks[];

  // Validation results
  validation: {
    allLessonsHavePPTs: boolean;
    allSlideCountsValid: boolean;
    allMLOsCovered: boolean;
    allCitationsValid: boolean;
    allDecksHaveFormativeSlide?: boolean;
    allCaseLessonsHaveCaseSlide?: boolean | null;
  };

  // Summary statistics
  summary: {
    totalPPTDecks: number;
    totalSlides: number;
    averageSlidesPerLesson: number;
  };

  // Error tracking for failed generation
  lastError?: {
    message: string;
    moduleIndex: number;
    timestamp: Date;
  };

  // Metadata
  generatedAt: Date;
  validatedAt?: Date;
  approvedAt?: Date;
  approvedBy?: string;
}

// ============================================================================
// STEP 12 INTERFACES - Assignment Packs (3 delivery variants per module)
// ============================================================================

export type AssignmentDeliveryVariant = 'in_person' | 'self_study' | 'hybrid';

export interface AssignmentOverview {
  title: string;
  moduleCode: string;
  moduleTitle: string;
  assignmentType: string;
  weighting: number;
  groupOrIndividual: 'individual' | 'group' | 'either';
  submissionFormat: string;
  deliveryVariant: AssignmentDeliveryVariant;
}

export interface AssessedLearningOutcome {
  mloId: string;
  mloStatement: string;
  linkedPLOs: string[];
}

export interface AssignmentBrief {
  studentFacingIntro: string;
  workplaceContext: string;
  stepByStepInstructions: string[];
  deliverables: string[];
}

export interface RubricCriterion {
  criterionName: string;
  linkedMLOs: string[];
  fail: string;
  pass: string;
  merit: string;
  distinction: string;
  weight: number;
  /** Marks for this criterion, derived from the weight and the approved mark total. */
  marks?: number;
}

export interface EvidenceRequirement {
  artefactType: string;
  wordCountOrDuration: string;
  fileType: string;
  additionalNotes?: string;
}

export interface AssignmentPack {
  assignmentId: string;
  deliveryVariant: AssignmentDeliveryVariant;
  overview: AssignmentOverview;
  assessedOutcomes: AssessedLearningOutcome[];
  brief: AssignmentBrief;
  rubric: RubricCriterion[];
  evidenceRequirements: EvidenceRequirement[];
  academicIntegrity: string;
  accessibilityOptions: string;
  /** Auto-marked (answer key, no rubric) or marked against the rubric. Absent on older packs. */
  markingMode?: 'auto_marked' | 'rubric';
  /** The approved Step 7 mark total. */
  maxMarks?: number;
  /** Names of the four rubric bands, lowest to highest (the rubric's fail..distinction slots). */
  bandLabels?: string[];
  /** Auto-marked packs only: the key, taken from the approved Step 7 questions. */
  answerKey?: Array<{
    questionNumber: number;
    question: string;
    correctAnswer: string;
    rationale?: string;
    marks: number;
  }>;
  markScheme?: { maxMarks: number; passMark: number | null };
  /** The form this delivery mode takes; outcomes, marks and criteria are the same in all modes. */
  form?: { label: string; description: string };
  /** Pack-rule checks computed at generation (assignmentPackRules); problems are plain sentences. */
  checks?: { passed: boolean; problems: string[] };
}

export interface ModuleAssignmentPacks {
  moduleId: string;
  moduleCode: string;
  moduleTitle: string;
  variants: {
    in_person: AssignmentPack;
    self_study: AssignmentPack;
    hybrid: AssignmentPack;
  };
}

export interface Step12AssignmentPacks {
  moduleAssignmentPacks: ModuleAssignmentPacks[];

  validation: {
    allModulesHaveAssignments: boolean;
    allVariantsGenerated: boolean;
    allMLOsCovered: boolean;
    allRubricsComplete: boolean;
  };

  summary: {
    totalModules: number;
    totalAssignmentPacks: number;
    averageCriteriaPerRubric: number;
  };

  generatedAt: Date;
  validatedAt?: Date;
  approvedAt?: Date;
  approvedBy?: string;
}

// ============================================================================
// STEP 13 INTERFACES - Summative Exam Package
// ============================================================================

export interface ExamOverview {
  examTitle: string;
  credentialName: string;
  examPurpose: string;
  totalWeighting: number;
  totalDuration: string;
  deliveryModes: string[];
  permittedMaterials: string;
  totalMarks: number;
  sectionBreakdown: Array<{
    section: string;
    marks: number;
    /** Items in this section, in `unit`: questions (A), scenarios (B) or tasks (C). */
    questionCount: number;
    unit?: 'questions' | 'scenarios' | 'tasks';
    /** The count with its unit, e.g. "4 scenarios (8 questions)". */
    countLabel?: string;
    timeAllocation: string;
    plosAssessed: string[];
  }>;
}

export interface SectionAQuestion {
  questionId: string;
  type: 'mcq' | 'short_answer';
  questionText: string;
  options?: string[];
  correctAnswer: string;
  marks: number;
  linkedMLOs: string[];
  linkedPLOs: string[];
  rationale: string;
  bloomLevel: string;
}

export interface SectionBScenario {
  scenarioId: string;
  scenarioText: string;
  workplaceContext: string;
  questions: Array<{
    questionId: string;
    questionText: string;
    marks: number;
    modelAnswer: string;
    linkedMLOs: string[];
    linkedPLOs: string[];
  }>;
  totalMarks: number;
}

export interface SectionCTask {
  taskId: string;
  taskDescription: string;
  instructions: string[];
  marks: number;
  modelAnswer: string;
  assessmentCriteria: string[];
  linkedMLOs: string[];
  linkedPLOs: string[];
}

export interface ExamMarkingScheme {
  sectionA: Array<{
    questionId: string;
    modelAnswer: string;
    markAllocation: string;
    performanceThresholds: {
      fail: string;
      pass: string;
      merit: string;
      distinction: string;
    };
  }>;
  sectionB?: Array<{
    scenarioId: string;
    markAllocation: string;
    modelAnswers: Array<{
      questionId: string;
      modelAnswer: string;
      marks: number;
    }>;
    performanceThresholds: {
      fail: string;
      pass: string;
      merit: string;
      distinction: string;
    };
  }>;
  sectionC?: Array<{
    taskId: string;
    modelAnswer: string;
    markAllocation: string;
    performanceThresholds: {
      fail: string;
      pass: string;
      merit: string;
      distinction: string;
    };
  }>;
}

export interface Step13SummativeExam {
  overview: ExamOverview;

  sectionA: SectionAQuestion[];

  // Section B is CONDITIONAL — only for hybrid/in-person, NOT self-study
  sectionB?: SectionBScenario[];
  sectionBIncluded: boolean;

  sectionC?: SectionCTask[];

  markingScheme: ExamMarkingScheme;

  integrityAndSecurity: string;
  accessibilityProvisions: string;

  validation: {
    // services/step13Validation. Exams stored before 2026-10-01 carry totalMarksCorrect instead
    // of marksAddUp, and no modelAnswersComplete.
    marksAddUp: boolean;
    allSectionsPresent: boolean;
    allPLOsCovered: boolean | null;
    markingSchemeComplete: boolean;
    modelAnswersComplete: boolean;
    /** Summary totals and breakdown counts agree with the exam's own items. */
    countsConsistent?: boolean | null;
  };

  summary: {
    /** Leaf questions: Section A plus the questions inside Section B scenarios. */
    totalQuestions: number;
    totalScenarios?: number;
    totalTasks?: number;
    countLabel?: string;
    totalMarks: number;
    sectionAMarks: number;
    sectionBMarks: number;
    sectionCMarks: number;
    deliveryModeUsed: string;
  };

  generatedAt: Date;
  validatedAt?: Date;
  approvedAt?: Date;
  approvedBy?: string;
}

// ============================================================================
// STEP 14 INTERFACES — Course Syllabus
// ============================================================================

export interface SyllabusInstructor {
  name: string;
  email: string;
  title?: string;
  preferredCommunication?: string;
  expectedResponseTime?: string;
  officeHours?: string;
  officeLocation?: string;
}

export interface SyllabusTaInfo {
  name: string;
  email: string;
  role?: string;
}

export interface SyllabusExamItem {
  name: string;
  date: string;
  weight: number;
  description?: string;
}

export interface Step14SyllabusInputs {
  instructor: SyllabusInstructor;
  taInfo?: SyllabusTaInfo;

  // Schedule basics — minimum needed for week-by-week auto-generation
  courseNumber?: string;
  semester: string; // e.g. "Fall 2026"
  meetingPattern?: string; // e.g. "Tue/Thu 2:00–3:30 PM"
  meetingLocation?: string;
  startDate?: string; // ISO date
  numWeeks?: number; // total course weeks
  sessionsPerWeek?: number;

  examSchedule?: SyllabusExamItem[];

  // Optional overrides — if blank, defaults are used
  policies?: {
    attendance?: string;
    lateWork?: string;
    technologyUse?: string;
    communicationNorms?: string;
    academicIntegrity?: string;
    accessibility?: string;
    // Entered by the institution; the syllabus never writes a scale of its own.
    gradingScale?: string;
  };
}

export interface SyllabusWeekRow {
  week: number;
  sessionNumber: number;
  date?: string;
  moduleCode?: string;
  topics: string[];
  readings: string[];
  dueItems: string[];
}

export interface SyllabusAssignmentItem {
  title: string;
  description: string;
  weight: number;
  dueDate?: string;
  source: 'step12' | 'step13' | 'user'; // for traceability
}

/**
 * One course syllabus per module. The content is built from the stored steps each time a
 * document is written (services/courseSyllabus), so only the index and the completeness
 * result are kept here. Documents generated before 18 November 2026 also hold the old
 * `weeklySchedule` and `assignments`, which nothing reads now.
 */
export interface ModuleSyllabus {
  moduleId: string;
  moduleCode: string;
  moduleTitle: string;
  completeness?: {
    ok: boolean;
    checks: Array<{ key: string; label: string; ok: boolean; detail?: string }>;
  };
}

export interface Step14Syllabus {
  inputs: Step14SyllabusInputs;

  // Generated content
  generatedSections?: {
    // The programme overview: description and the programme outcomes.
    courseDescription: string;
    learningOutcomes: string[];
    // One entry per module with its completeness check (services/courseSyllabusChecks).
    moduleSyllabi?: ModuleSyllabus[];
    // Institution rules the course syllabi could not state because none were entered.
    missingRules?: string[];
    // Written before 18 November 2026; no longer generated or read.
    weeklySchedule?: SyllabusWeekRow[];
    assignments?: SyllabusAssignmentItem[];
    gradingScale?: Array<{ grade: string; range: string }>;
    policies?: Record<string, string>;
  };

  generatedAt?: Date;
  approvedAt?: Date;
  approvedBy?: string;
}

// ============================================================================
// INTERFACES
// ============================================================================

export interface ICurriculumWorkflow extends Document {
  // Identity
  projectName: string;
  createdBy: mongoose.Types.ObjectId;
  folderId?: mongoose.Types.ObjectId | null;

  // Current State
  currentStep: number; // 1-14
  status: string;

  // Step 1: Program Foundation
  step1?: {
    programTitle: string;
    programDescription: string;
    academicLevel:
      | 'certificate'
      | 'micro-credential'
      | 'diploma'
      | 'bachelor'
      | 'postgraduate-diploma'
      | 'master';

    creditFramework: {
      system: 'uk_credits' | 'ects' | 'us_semester' | 'non_credit';
      credits?: number;
      totalHours: number;
      contactHoursPercent: number;
      contactHours: number;
      independentHours: number;
    };

    // Can be string (simple) or object (complex)
    targetLearner:
      | string
      | {
          ageRange: string;
          educationalBackground: string;
          industrySector: string;
          experienceLevel: 'beginner' | 'professional' | 'expert';
        };

    delivery: {
      mode:
        | 'online_self_study'
        | 'online_facilitated'
        | 'hybrid_blended'
        | 'in_person'
        | 'online'
        | 'blended'
        | 'on-campus';
      description: string;
      customContactHoursPercent?: number;
    };

    programPurpose: string;
    // Can be string array (simple) or object array (complex)
    jobRoles:
      | string[]
      | Array<{
          title: string;
          description: string;
          tasks: string[];
        }>;

    // Generated
    executiveSummary?: string;
    programAims?: string[];
    entryRequirements?: string;
    careerPathways?: string[];

    completenessScore: number;
    validatedAt?: Date;
    approvedAt?: Date;
    approvedBy?: mongoose.Types.ObjectId;
  };

  // Step 2: Competency & Knowledge Framework (KSA)
  step2?: {
    benchmarkPrograms: Array<{
      programName: string;
      institution: string;
      url?: string;
      accreditationStatus?: string;
      publicationYear?: number;
    }>;
    industryFrameworks?: string[];
    institutionalFrameworks?: string[];

    knowledgeItems: Array<{
      id: string;
      statement: string;
      description: string;
      importance: 'essential' | 'desirable';
      sourceProgram?: string;
      jobTaskMapping?: string[];
    }>;

    skillItems: Array<{
      id: string;
      statement: string;
      description: string;
      importance: 'essential' | 'desirable';
      sourceProgram?: string;
      jobTaskMapping?: string[];
    }>;

    attitudeItems: Array<{
      id: string;
      statement: string;
      description: string;
      importance: 'essential' | 'desirable';
      sourceProgram?: string;
      jobTaskMapping?: string[];
    }>;

    benchmarkingReport?: {
      programsAnalyzed: string[];
      keyFindings: string[];
      coverageAnalysis: string;
    };

    totalItems: number;
    essentialCount: number;
    validatedAt?: Date;
    approvedAt?: Date;
    approvedBy?: mongoose.Types.ObjectId;
  };

  // Step 3: Program Learning Outcomes (PLOs)
  step3?: {
    bloomLevels: string[];
    priorityCompetencies: string[];
    outcomeEmphasis: 'technical' | 'professional' | 'strategic' | 'mixed';
    targetCount: number;

    contextConstraints?: string;
    preferredVerbs?: string[];
    avoidVerbs?: string[];
    stakeholderPriorities?: string;
    exclusions?: string[];

    outcomes: Array<{
      id: string;
      outcomeNumber: number;
      statement: string;
      bloomLevel: string;
      competencyLinks: string[];
      jobTaskMapping: string[];
      assessmentAlignment?: string;
    }>;

    coverageReport?: {
      competenciesCovered: number;
      coveragePercent: number;
      bloomDistribution: Record<string, number>;
      jobTasksCovered: string[];
    };

    validatedAt?: Date;
    approvedAt?: Date;
    approvedBy?: mongoose.Types.ObjectId;
  };

  // Step 4: Course Framework & Module Learning Outcomes
  step4?: {
    /**
     * The programme structure the faculty defined up front, usually uploaded as
     * a spreadsheet. When present, generation fills in teaching content for
     * exactly these modules instead of inventing its own module list — a
     * 180-ECTS degree is 30 modules, not the 6-8 the free-form path produces.
     */
    moduleBlueprint?: Array<{
      sequenceOrder: number;
      code: string;
      title: string;
      credits: number | null;
      contactHours: number | null;
      independentHours: number | null;
      totalHours: number | null;
      group: string;
      isElective: boolean;
    }>;
    blueprintSource?: { filename: string; uploadedAt: Date; totalCredits: number };
    /** Author-set target for how many modules to propose. */
    requestedModuleCount?: number;
    modules: Array<{
      id: string;
      moduleCode: string;
      title: string;
      sequenceOrder: number;
      totalHours: number;
      contactHours: number;
      independentHours: number;
      isCore: boolean;
      prerequisites: string[];

      mlos: Array<{
        id: string;
        outcomeNumber: number;
        statement: string;
        bloomLevel: string;
        linkedPLOs: string[];
        competencyLinks: string[];
      }>;

      contactActivities?: string[];
      independentActivities?: string[];
    }>;

    totalProgramHours: number;
    totalContactHours: number;
    totalIndependentHours: number;

    ploModuleMapping: Array<{
      ploId: string;
      moduleIds: string[];
    }>;

    hoursIntegrity: boolean;
    validatedAt?: Date;
    approvedAt?: Date;
    approvedBy?: mongoose.Types.ObjectId;
  };

  // Step 5: Topic-Level Sources (AGI Standards)
  step5?: {
    topicSources: Array<{
      id: string;
      topic: string;
      moduleId: string;
      sources: Array<{
        id: string;
        authors: string;
        year: number;
        title: string;
        publisher: string;
        doi?: string;
        url?: string;
        apaCitation: string;
        sourceType: 'peer_reviewed' | 'academic_text' | 'professional_body' | 'open_access';
        isRecent: boolean;
        isSeminal: boolean;
        seminalJustification?: string;
        recentPairing?: string;
        isVerified: boolean;
        isAccessible: boolean;
        apaValidated: boolean;
        mloIds: string[];
        classification: 'academic' | 'applied';
      }>;
    }>;

    validationSummary: {
      totalSources: number;
      peerReviewedCount: number;
      peerReviewedPercent: number;
      recentCount: number;
      seminalCount: number;
      academicCount: number;
      appliedCount: number;
      allTopicsHaveMinSources: boolean;
      allMlosHaveSources: boolean;
      apaAccuracy: number;
    };

    agiCompliant: boolean;
    complianceIssues: string[];
    adminOverrideRequired: boolean;
    adminOverrideJustification?: string;
    adminOverrideApprovedBy?: mongoose.Types.ObjectId;

    validatedAt?: Date;
    approvedAt?: Date;
    approvedBy?: mongoose.Types.ObjectId;
  };

  // Step 6: Reading Lists
  step6?: {
    moduleReadingLists: Array<{
      moduleId: string;
      coreReadings: Array<{
        id: string;
        sourceId: string;
        citation: string;
        estimatedMinutes: number;
        complexityLevel: 'introductory' | 'intermediate' | 'advanced';
        suggestedWeek?: string;
        mloIds: string[];
        assessmentRelevance: 'high' | 'medium' | 'low';
      }>;
      supplementaryReadings: Array<{
        id: string;
        sourceId: string;
        citation: string;
        estimatedMinutes: number;
        complexityLevel: 'introductory' | 'intermediate' | 'advanced';
        suggestedWeek?: string;
        mloIds: string[];
        assessmentRelevance: 'high' | 'medium' | 'low';
      }>;
      totalReadingTime: number;
    }>;

    crossModuleRefs: Array<{
      sourceId: string;
      firstModuleId: string;
      subsequentModuleIds: string[];
    }>;

    allModulesHaveCoreReadings: boolean;
    allCoreMapToMlos: boolean;
    readingTimeWithinBudget: boolean;

    validatedAt?: Date;
    approvedAt?: Date;
    approvedBy?: mongoose.Types.ObjectId;
  };

  // Step 7: Comprehensive Assessment Generation (Assessment Generator Contract)
  step7?: {
    // User Preferences that drove generation
    userPreferences: {
      assessmentStructure: 'formative_only' | 'summative_only' | 'both_formative_and_summative';
      assessmentBalance:
        | 'mostly_knowledge_based'
        | 'mostly_applied'
        | 'mostly_scenario_based'
        | 'blended_mix';
      certificationStyles: string[];
      academicTypes: string[];
      summativeFormat:
        | 'mcq_exam'
        | 'written_assignment'
        | 'case_study_analysis'
        | 'project_capstone'
        | 'mixed_format'
        | 'user_defined';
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
      assessmentMappingStrategy: 'hybrid';
      higherOrderPloPolicy: 'yes' | 'no' | 'partial';
      higherOrderPloRules?: string;
      useRealWorldScenarios: boolean;
      alignToWorkplacePerformance: boolean;
      integratedRealWorldSummative: boolean;
      generateSampleQuestions: boolean;
    };

    // Formative Assessments
    formativeAssessments: Array<{
      id: string;
      moduleId: string;
      title: string;
      assessmentType: string;
      description: string;
      instructions: string;
      alignedPLOs: string[];
      alignedMLOs: string[];
      assessmentCriteria: string[];
      maxMarks?: number;
    }>;

    // Summative Assessments
    summativeAssessments: Array<{
      id: string;
      scope: 'course_level' | 'module_level';
      moduleId?: string;
      title: string;
      format: string;
      overview: string;
      alignmentTable: Array<{
        ploId: string;
        componentIds: string[];
      }>;
      components: Array<{
        id: string;
        name: string;
        componentType: string;
        weight: number;
        description: string;
      }>;
      markingModel: {
        type: 'criteria_only' | 'full_rubric';
        criteria: Array<{
          name: string;
          description: string;
          weight?: number;
        }>;
        rubricLevels?: Array<{
          levelName: string;
          levelDescriptor: string;
          thresholdMarks?: number;
        }>;
      };
    }>;

    // Sample Questions Bank
    sampleQuestions: {
      mcq: Array<{
        stem: string;
        options: string[];
        correctOptionIndex: number;
        rationale?: string;
        alignedPLOs?: string[];
      }>;
      sjt: Array<{
        scenario: string;
        options: Array<{
          text: string;
          effectivenessRank?: number;
          isPreferred?: boolean;
        }>;
        guidance?: string;
        alignedPLOs?: string[];
      }>;
      caseQuestions: Array<{
        caseText: string;
        prompts: string[];
        alignedPLOs?: string[];
      }>;
      essayPrompts: Array<{
        promptText: string;
        expectedFocus?: string;
        alignedPLOs?: string[];
      }>;
      practicalTasks: Array<{
        taskDescription: string;
        evidenceRequired?: string;
        assessmentCriteria?: string[];
        alignedPLOs?: string[];
      }>;
    };

    // LMS Packages (logical structures)
    lmsPackages: {
      canvas?: Record<string, any>;
      moodle?: Record<string, any>;
      blackboard?: Record<string, any>;
    };

    // Validation
    validation: {
      allFormativesMapped: boolean;
      allSummativesMapped: boolean;
      weightsSum100: boolean;
      sufficientSampleQuestions: boolean;
      plosCovered: boolean;
      /** Did every module in step4 actually receive assessments? */
      allModulesCovered?: boolean;
      /** Does every assessment reach the Bloom level its own outcomes are written at? */
      bloomFloorMet?: boolean;
      /** Share (0-1) of formative questions that are well-formed multiple choice. */
      autoGradableShare?: number | null;
      autoGradableMet?: boolean | null;
      summativeFormatsFit?: boolean | null;
      summativeContentFits?: boolean | null;
    };

    /** Sample batches that failed even after a retry, so the screen can say what is missing. */
    sampleFailures?: { type: string; message: string }[];

    /**
     * How the generated assessments sit against the taxonomy.
     *
     * Step 3 has computed a Bloom distribution for its outcomes since it was written; Step 7
     * computed nothing, so an assessment pitched below its outcome was invisible until
     * somebody read the document and checked it by hand.
     */
    bloomReport?: {
      floorMet: boolean;
      distribution: Record<string, number>;
      shortfalls: {
        moduleId: string;
        moduleTitle?: string;
        assessmentId?: string;
        required: string;
        reached: string | null;
      }[];
      questionsBelowFloor: number;
      totalQuestions: number;
    };

    /**
     * Modules whose assessments could not be generated, even after a retry.
     *
     * Recorded because a module missing from a step that reports success is invisible:
     * eleven of forty-six were lost from one run and found only by reading the export.
     */
    failedModules?: { moduleId: string; moduleTitle?: string; message: string }[];

    // Metadata
    generatedAt: Date;
    validatedAt?: Date;
    approvedAt?: Date;
    approvedBy?: mongoose.Types.ObjectId;
  };

  // Step 8: Case Studies
  step8?: {
    caseStudies: Array<{
      id: string;
      type: 'practice' | 'discussion' | 'assessment_ready';
      title: string;
      industryContext: string;
      organizationName: string;
      scenario: string;
      moduleIds: string[];
      mloIds: string[];
      difficultyLevel: 'entry' | 'intermediate' | 'advanced';

      dataAssets?: Array<{
        name: string;
        description: string;
        schema: {
          columns: string[];
          types: string[];
          sampleRow: string[];
        };
        filePath?: string;
      }>;

      hooks?: {
        keyFacts: string[];
        misconceptions: string[];
        decisionPoints: string[];
        terminology: Array<{
          term: string;
          definition: string;
        }>;
      };

      noPII: boolean;
      brandsAnonymized: boolean;
    }>;

    validation: {
      allMapToModules: boolean;
      allMapToMlos: boolean;
      allWithinWordLimit: boolean;
      allEthicsCompliant: boolean;
      hooksProvidedForAssessmentReady: boolean;
    };

    validatedAt?: Date;
    approvedAt?: Date;
    approvedBy?: mongoose.Types.ObjectId;
  };

  // Step 9: Glossary (Auto-Generated)
  step9?: {
    entries: Array<{
      id: string;
      term: string;
      definition: string;
      exampleSentence?: string;
      technicalNote?: string;
      relatedTerms: string[];
      broaderTerms: string[];
      narrowerTerms: string[];
      synonyms: string[];
      moduleIds: string[];
      source: 'assessment' | 'competency' | 'outcome' | 'reading' | 'case_study' | 'description';
    }>;

    totalTerms: number;
    assessmentTermsCount: number;
    competencyTermsCount: number;

    validation: {
      allAssessmentTermsIncluded: boolean;
      allDefinitionsWithinLimit: boolean;
      noCircularDefinitions: boolean;
      allCrossRefsValid: boolean;
      consistentSpelling: boolean;
      allMappedToModules: boolean;
    };

    generatedAt: Date;
  };

  // Step 10: Lesson Plans (No PPT - separated for timeout prevention)
  step10?: Step10LessonPlans;

  // Step 11: PPT Generation (Separate step for timeout prevention)
  step11?: Step11PPTGeneration;

  // Step 12: Assignment Packs (3 delivery variants per module)
  step12?: Step12AssignmentPacks;

  // Step 13: Summative Exam Package
  step13?: Step13SummativeExam;

  // Step 13 generation checkpoint (per-phase resume buffer; cleared on completion)
  step13Draft?: any;

  // Step 14: Course Syllabus (instructor info + schedule + auto-aggregated content)
  step14?: Step14Syllabus;

  // Step Progress Tracking
  stepProgress: Array<{
    step: number;
    status: 'pending' | 'in_progress' | 'completed' | 'approved' | 'failed';
    startedAt?: Date;
    completedAt?: Date;
    error?: string;
    failedAt?: Date;
    runStartedAt?: Date;
    runEndedAt?: Date;
    stopRequestedAt?: Date;
    stopRequestedBy?: string;
    approvedAt?: Date;
    approvedBy?: mongoose.Types.ObjectId;
    reviewTimeMinutes?: number;
  }>;

  // Step version history — pointers to S3/GridFS-stored JSON snapshots
  // taken before each regeneration so a prior version can be restored.
  stepVersions?: Array<{
    step: number;
    fileId: string;
    savedAt: Date;
    sizeBytes?: number;
  }>;

  // Timeline
  createdAt: Date;
  updatedAt: Date;
  completedAt?: Date;

  // Soft delete: a deleted programme is kept and hidden from every find (utils/softDelete).
  deletedAt?: Date | null;
  deletedBy?: string;

  /** Only the owner's login may see it, administrators included (middleware/privateCourse). */
  privateToOwner?: boolean;
  /** Who added a course finished on another copy (services/finishedCourseImport). */
  importedBy?: mongoose.Types.ObjectId;

  // The institution's assessment rules, as it states them (services/assessmentRules).
  assessmentRules?: AssessmentRules;
  /** Passages each step's knowledge-base search gave the model (services/kbEvidence). */
  kbEvidence?: import('../services/kbEvidence').KbEvidence;
  /** Steps 6-14 out of date since Step 5's sources changed (services/sourcesStaleness). */
  staleSteps?: Record<string, import('../services/sourcesStaleness').StaleMark>;
  /** Fingerprint of the Step 5 source list the later steps were last checked against. */
  step5SourcesSignature?: string | null;
  /** Faults found in the stored lessons (services/contentAuditRunner). */
  contentAudit?: import('../services/contentAuditIssues').ContentAudit;
  /** The job roles' matched national occupation codes (services/occupations). */
  occupationEvidence?: import('../services/occupations/occupationIndex').OccupationEvidence;
  /** The textbook library this programme draws on (knowledge/programmeLibrary). */
  knowledgeLibrary?: import('../knowledge/programmeLibrary').ProgrammeLibrary;

  // Approval before publication (services/publication).
  publication?: {
    submittedAt?: Date;
    submittedBy?: string;
    publishedAt?: Date;
    publishedBy?: string;
    returnedAt?: Date;
    returnedBy?: string;
    returnNote?: string;
    acknowledgedIssues?: number;
  };

  // Metrics
  totalTimeSpentMinutes?: number;
  estimatedCompletionDate?: Date;

  // Methods
  advanceStep(approvedStep?: number): Promise<void>;
  approveCurrentStep(userId: string): Promise<void>;
  calculateProgress(): number;
}

// ============================================================================
// SCHEMA
// ============================================================================

const CurriculumWorkflowSchema = new Schema<ICurriculumWorkflow>(
  {
    projectName: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 200,
    },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },

    // Optional dashboard folder — see the Folder model. Nullable: a
    // workflow with no folderId is "unfiled".
    folderId: {
      type: Schema.Types.ObjectId,
      ref: 'Folder',
      default: null,
      index: true,
    },

    currentStep: {
      type: Number,
      min: 1,
      // Step 14 (Course Syllabus) was added after the original 13-step
      // workflow shipped. Schema cap stayed at 13, which silently broke:
      //   - any save of a workflow whose currentStep had been advanced to 14
      //     (e.g. by the step14 approve route which sets currentStep = 14
      //     before save), throwing "Path `currentStep` (14) is more than
      //     maximum allowed value (13)";
      //   - and downstream — saves on workflows in that state failed even
      //     when the edit had nothing to do with currentStep, because
      //     Mongoose validates the whole document on save. Logan hit this
      //     editing Step 4 activities (2026-05-12).
      max: 14,
      default: 1,
      required: true,
      index: true,
    },

    status: {
      type: String,
      enum: [
        'draft',
        'step1_pending',
        'step1_complete',
        'step2_pending',
        'step2_complete',
        'step3_pending',
        'step3_complete',
        'step4_pending',
        'step4_complete',
        'step5_pending',
        'step5_complete',
        'step6_pending',
        'step6_complete',
        'step7_pending',
        'step7_complete',
        'step8_pending',
        'step8_complete',
        'step9_pending',
        'step9_complete',
        'step10_pending',
        'step10_complete',
        'step11_pending',
        'step11_complete',
        'step12_pending',
        'step12_complete',
        'step13_pending',
        'step13_complete',
        'step14_pending',
        'step14_complete',
        'review_pending',
        'published',
      ],
      default: 'draft',
      required: true,
      index: true,
    },

    // Step 1: Program Foundation
    step1: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step 2: Competency & Knowledge Framework (KSA)
    step2: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step 3: Program Learning Outcomes (PLOs)
    step3: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step 4: Course Framework & Module Learning Outcomes
    step4: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step 5: Topic-Level Sources (AGI Standards)
    step5: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step 6: Reading Lists
    step6: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step 7: Auto-Gradable Assessments (MCQ-First)
    step7: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step 8: Case Studies
    step8: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step 9: Glossary (Auto-Generated)
    step9: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step 10: Lesson Plans (No PPT - separated for timeout prevention)
    step10: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step 11: PPT Generation (Separate step for timeout prevention)
    step11: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step 12: Assignment Packs (3 delivery variants per module)
    step12: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step 13: Summative Exam Package
    step13: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step 13 generation checkpoint — holds each completed phase while the exam
    // is being generated so an interrupted run (restart/OOM) can resume instead
    // of losing all work. Cleared once the final step13 is saved.
    step13Draft: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step 14: Course Syllabus (post-Step-13 finalization)
    step14: {
      type: Schema.Types.Mixed,
      default: undefined,
    },

    // Step Progress
    stepProgress: [
      {
        step: { type: Number, required: true },
        status: {
          type: String,
          enum: ['pending', 'in_progress', 'completed', 'approved', 'failed'],
          default: 'pending',
        },
        startedAt: Date,
        completedAt: Date,
        // Set when the step's generation failed for good (stepGating.recordStepFailed).
        error: String,
        failedAt: Date,
        // When a queued run of the step began and ended (services/stepRunStatus). Approval
        // also marks a step in_progress, so status alone cannot say a run is under way.
        runStartedAt: Date,
        runEndedAt: Date,
        // The author asked the running generation to stop (services/stepStop).
        stopRequestedAt: Date,
        stopRequestedBy: String,
        approvedAt: Date,
        approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
        reviewTimeMinutes: Number,
      },
    ],

    // Step version history — small pointers; snapshot JSON lives in S3/GridFS.
    stepVersions: [
      {
        step: { type: Number, required: true },
        fileId: { type: String, required: true },
        savedAt: { type: Date, default: Date.now },
        sizeBytes: Number,
      },
    ],

    completedAt: Date,
    totalTimeSpentMinutes: Number,
    estimatedCompletionDate: Date,

    deletedAt: { type: Date },
    deletedBy: { type: String },

    privateToOwner: { type: Boolean },
    importedBy: { type: Schema.Types.ObjectId, ref: 'User' },

    publication: { type: Schema.Types.Mixed },
    // The institution's assessment rules, as it states them (services/assessmentRules).
    assessmentRules: { type: Schema.Types.Mixed },
    // How many knowledge-base passages each step's search gave the model (services/kbEvidence).
    kbEvidence: { type: Schema.Types.Mixed },
    staleSteps: { type: Schema.Types.Mixed },
    step5SourcesSignature: { type: String },
    // Level, discipline and jurisdiction faults found in the stored lessons (contentAuditRunner).
    contentAudit: { type: Schema.Types.Mixed },
    // The job roles' matched national occupation codes (services/occupations/occupationStore).
    occupationEvidence: { type: Schema.Types.Mixed },
    // Which part of the textbook knowledge library this programme draws on (knowledge/).
    knowledgeLibrary: { type: Schema.Types.Mixed },
  },
  {
    timestamps: true,
    collection: 'curriculumworkflows',
  }
);

// A deleted programme is hidden from every read unless the query is about deletedAt itself
// (the administrators' list of deleted programmes, and restore). See utils/softDelete.
for (const op of ['find', 'findOne', 'findOneAndUpdate', 'countDocuments'] as const) {
  CurriculumWorkflowSchema.pre(op, function () {
    applySoftDeleteFilter(this);
  });
}
CurriculumWorkflowSchema.pre('aggregate', function () {
  applySoftDeleteToPipeline(this.pipeline() as unknown as Record<string, unknown>[]);
});

// ============================================================================
// INDEXES
// ============================================================================

CurriculumWorkflowSchema.index({ createdBy: 1, status: 1 });
CurriculumWorkflowSchema.index({ status: 1, currentStep: 1 });
CurriculumWorkflowSchema.index({ createdAt: -1 });
CurriculumWorkflowSchema.index({ 'step1.programTitle': 'text', projectName: 'text' });

// ============================================================================
// METHODS
// ============================================================================

// Initialize step progress when creating new workflow
CurriculumWorkflowSchema.pre('save', function (next) {
  if (this.isNew && (!this.stepProgress || this.stepProgress.length === 0)) {
    this.stepProgress = [
      { step: 1, status: 'pending' },
      { step: 2, status: 'pending' },
      { step: 3, status: 'pending' },
      { step: 4, status: 'pending' },
      { step: 5, status: 'pending' },
      { step: 6, status: 'pending' },
      { step: 7, status: 'pending' },
      { step: 8, status: 'pending' },
      { step: 9, status: 'pending' },
      { step: 10, status: 'pending' },
      { step: 11, status: 'pending' },
      { step: 12, status: 'pending' },
      { step: 13, status: 'pending' },
    ];
  }

  // Migrate existing workflows that don't have newer steps
  if (this.stepProgress && this.stepProgress.length > 0) {
    const hasStep11 = this.stepProgress.some((p: any) => p.step === 11);
    if (!hasStep11) {
      this.stepProgress.push({ step: 11, status: 'pending' });
    }
    const hasStep12 = this.stepProgress.some((p: any) => p.step === 12);
    if (!hasStep12) {
      this.stepProgress.push({ step: 12, status: 'pending' });
    }
    const hasStep13 = this.stepProgress.some((p: any) => p.step === 13);
    if (!hasStep13) {
      this.stepProgress.push({ step: 13, status: 'pending' });
    }
    const hasStep14 = this.stepProgress.some((p: any) => p.step === 14);
    if (!hasStep14) {
      this.stepProgress.push({ step: 14, status: 'pending' });
    }
  }

  // The programme's name follows its Step 1 title, whichever route changed it.
  const renamed = programmeNameFor(this.projectName, (this as any).step1?.programTitle);
  if (renamed) this.projectName = renamed;

  next();
});

// Keep Step 11 PowerPoint slide content out of the document. The entire
// curriculum is a single MongoDB document (16MB cap); a large programme's decks
// (thousands of slides of bullets and speaker notes) would overflow it, so every
// save failed and generation looped. Whichever code path saves the workflow —
// the module-by-module generator, the full generator, a progress write or a
// future caller — any module still holding full slide content inline is archived
// to S3 here, leaving only lightweight stubs in the document. The .pptx download
// regenerates from Step 10, so the inline content is never needed for output.
// See services/pptDeckStore.ts. Runs only when heavy content is actually present
// (a cheap scan otherwise), and never blocks a save: if S3 is unavailable the
// decks are kept inline so data is preserved.
CurriculumWorkflowSchema.pre('save', async function () {
  try {
    const mods: any[] = (this as any).step11?.modulePPTDecks;
    if (!Array.isArray(mods) || mods.length === 0) return;
    const needsOffload = mods.some(
      (m) =>
        !m?.slidesS3Key &&
        (m?.pptDecks || []).some((d: any) =>
          (d?.slides || []).some(
            (s: any) => s && (s.content !== undefined || s.speakerNotes !== undefined)
          )
        )
    );
    if (!needsOffload) return;
    const { offloadModuleDecks } = await import('../services/pptDeckStore');
    (this as any).step11.modulePPTDecks = await Promise.all(
      mods.map((m) => offloadModuleDecks(String((this as any)._id), m))
    );
    this.markModified('step11');
  } catch {
    // Archiver must never block a save — pptDeckStore keeps decks inline on error.
  }
});

// Steps 6-14 go out of date when Step 5's source list changes, whichever route changed it
// (services/sourcesStaleness). A workflow saved before the fingerprint existed reads its stored
// source list once to compare against.
CurriculumWorkflowSchema.pre('save', async function () {
  if (this.isNew || !this.isModified('step5')) return;
  try {
    const { sourcesSignature, markStaleAfterSources } = await import(
      '../services/sourcesStaleness'
    );
    const doc = this as any;
    const next = sourcesSignature(doc.step5);
    let previous: string | null | undefined = doc.step5SourcesSignature;
    if (previous === undefined) {
      const stored: any = await (this.constructor as any)
        .findById(doc._id)
        .select({ 'step5.sources': 1 })
        .lean();
      previous = sourcesSignature(stored?.step5);
    }
    if (previous && next !== previous) markStaleAfterSources(doc);
    doc.step5SourcesSignature = next;
  } catch {
    // Marking later steps out of date must never block saving Step 5.
  }
});

// Advance to next step. `approvedStep` is the step the caller just
// approved — passed so re-approving an earlier step (the user navigated
// back via the sidebar) doesn't shove the global pointer forward.
CurriculumWorkflowSchema.methods.advanceStep = async function (
  approvedStep?: number
): Promise<void> {
  // Every stepN is free-form (Mixed), so the caller's `stepN.approvedAt = ...` is invisible to
  // Mongoose until the path is marked: approvals of Steps 1-7 and 9 were never saved, and
  // approved steps reloaded as unapproved (found 2026-10-01).
  if (typeof approvedStep === 'number') this.markModified(`step${approvedStep}`);

  // The approved step is done and the next one opens. A programme already further on keeps its
  // position, and a later step that is already done is not reopened (services/stepGating).
  recordStepApproved(this, typeof approvedStep === 'number' ? approvedStep : this.currentStep);
  await this.save();
};

// Approve current step
CurriculumWorkflowSchema.methods.approveCurrentStep = async function (
  userId: string
): Promise<void> {
  const currentProgress = this.stepProgress.find((p: any) => p.step === this.currentStep);
  if (currentProgress) {
    currentProgress.status = 'approved';
    currentProgress.approvedAt = new Date();
    currentProgress.approvedBy = userId;
  }

  // Update step data with approval
  const stepKey = `step${this.currentStep}` as keyof ICurriculumWorkflow;
  if (this[stepKey]) {
    (this[stepKey] as any).approvedAt = new Date();
    (this[stepKey] as any).approvedBy = userId;
  }

  this.status = `step${this.currentStep}_complete`;

  await this.save();
};

// Calculate overall progress
CurriculumWorkflowSchema.methods.calculateProgress = function (): number {
  const completedSteps = this.stepProgress.filter(
    (p: any) => p.status === 'completed' || p.status === 'approved'
  ).length;
  return Math.round((completedSteps / 14) * 100);
};

// Virtual for duration
CurriculumWorkflowSchema.virtual('duration').get(function () {
  if (this.completedAt && this.createdAt) {
    return Math.round((this.completedAt.getTime() - this.createdAt.getTime()) / 60000);
  }
  return null;
});

// ============================================================================
// EXPORT
// ============================================================================

export const CurriculumWorkflow = mongoose.model<ICurriculumWorkflow>(
  'CurriculumWorkflow',
  CurriculumWorkflowSchema
);

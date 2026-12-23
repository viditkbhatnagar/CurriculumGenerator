/**
 * LessonPlanService
 *
 * Service responsible for generating lesson plans for each module in Step 10
 * of the curriculum generation workflow.
 *
 * Implements Requirements:
 * - 1.1: Enable Step 10 after Step 9 completion
 * - 1.2: Use context from all previous 9 steps
 * - 1.3: Divide contact hours into 60-180 minute lesson blocks
 * - 1.4: Ensure sum of lesson durations equals total contact hours
 * - 1.5: Align each lesson with 1-2 MLOs
 * - 1.6: Reflect Bloom's taxonomy progression
 */

import { OpenAIService, openaiService } from './openaiService';
import { loggingService } from './loggingService';
import { plannedLessonCountFor, validationFromPlans } from './step10Completion';
import { documentLessonBlock, restoreLesson } from './courseContentPlacement';
import type { DocLesson } from './courseContent';
import { assignMlosToLessons } from './mloAssignment';
import {
  LessonPlan,
  LessonActivity,
  CaseStudyActivity,
  FormativeCheck,
  ModuleLessonPlan,
  Step10LessonPlans,
  ReadingReference,
  ReadingAssignment,
  CharacterBrief,
} from '../models/CurriculumWorkflow';
import { topicTitle } from '../utils/topicShape';
import { isGraded } from '../utils/assessmentWeighting';
import { BookPassage, lessonSourcesBlock, lessonSourcesFor } from './lessonSources';

// ============================================================================
// INTERFACES
// ============================================================================

/**
 * MLO (Module Learning Outcome) interface for lesson planning
 */
export interface MLO {
  id: string;
  outcomeNumber: number;
  statement: string;
  bloomLevel: string;
  linkedPLOs: string[];
  competencyLinks: string[];
}

/**
 * Module data interface for lesson planning
 */
export interface ModuleData {
  id: string;
  moduleCode: string;
  title: string;
  sequenceOrder: number;
  /** Where the module sits, e.g. "Year 1 – Level 4". What stops Level 6 content in a Level 4 module. */
  group?: string;
  phase?: string;
  /** Step 4's level for the module, on the UK scale, and its label ("RQF Level 4 · Year 1"). */
  level?: number;
  levelLabel?: string;
  /** The module's level, place and what earlier modules taught (services/moduleContext). */
  moduleContext?: string;
  description?: string;
  /** The agreed syllabus. Lessons are planned against this rather than invented around the MLOs. */
  topics?: string[];
  totalHours: number;
  contactHours: number;
  independentHours: number;
  isCore: boolean;
  prerequisites: string[];
  mlos: MLO[];
  contactActivities?: string[];
  independentActivities?: string[];
  /** The uploaded course document's lessons of this module: lesson n of the plan is the nth. */
  documentLessons?: DocLesson[];
}

/** Longest lesson title we will synthesise before trimming on a word boundary. */
const TITLE_MAX_LENGTH = 100;

/** Words a trimmed title should never end on — they leave a dangling phrase. */
const DANGLING_WORD =
  /\s+(?:a|an|the|and|or|of|for|with|to|on|in|at|by|from|into|across|using|through|that|which|their|its|this|these)$/i;

/**
 * Lesson block calculated from contact hours
 */
export interface LessonBlock {
  lessonNumber: number;
  duration: number; // minutes (60-180)
  assignedMLOs: MLO[];
  bloomLevel: string;
  /**
   * How many lessons the module holds in total.
   *
   * Carried on the block so a lesson knows its position in the module, which is what lets the
   * module's agreed topics be shared out across its lessons rather than one topic swallowing
   * the whole module.
   */
  totalLessonsInModule?: number;
}

/**
 * Workflow context containing data from all previous steps
 */
export interface WorkflowContext {
  // Step 1: Program Foundation
  programTitle: string;
  programDescription: string;
  academicLevel: string;
  deliveryMode: string;
  totalContactHours: number;
  totalIndependentHours: number;

  // Step 2: KSC Framework
  knowledgeItems: any[];
  skillItems: any[];
  competencyItems: any[];

  // Step 3: PLOs
  programLearningOutcomes: any[];

  // Step 4: Course Framework
  modules: ModuleData[];

  // The programme, so the lesson writer can be given its ingested textbook passages.
  workflowId?: string;

  // Step 5: Sources
  topicSources: any[];

  // Step 6: Reading Lists
  moduleReadingLists: any[];

  // Step 7: Assessments
  formativeAssessments: any[];
  summativeAssessments: any[];
  sampleQuestions: any;

  // Step 8: Case Studies
  caseStudies: any[];

  // Step 9: Glossary
  glossaryEntries: any[];
}

/**
 * Bloom's Taxonomy levels in order of cognitive complexity
 */
export const BLOOM_LEVELS_ORDER: Record<string, number> = {
  remember: 1,
  understand: 2,
  apply: 3,
  analyze: 4,
  analyse: 4, // UK spelling
  evaluate: 5,
  create: 6,
};

/**
 * Normalize Bloom level string to lowercase for comparison
 */
export function normalizeBloomLevel(level: string): string {
  return level.toLowerCase().trim();
}

/**
 * Get numeric order for a Bloom level (1-6, higher = more complex)
 */
export function getBloomLevelOrder(level: string): number {
  const normalized = normalizeBloomLevel(level);
  return BLOOM_LEVELS_ORDER[normalized] || 1;
}

// ============================================================================
// LESSON PLAN SERVICE CLASS
// ============================================================================

export { isAiUnavailable } from './aiAvailability';
import { isAiUnavailable } from './aiAvailability';

/**
 * Which part of its topic a lesson is, when the module's topics are spread over more lessons
 * than there are topics. Uses the same spread as the topic assignment itself.
 */
export function lessonShareOfTopic(
  lessonIndex: number,
  totalLessons: number,
  topicCount: number
): { part: number; of: number } {
  const topicOf = (i: number) =>
    Math.min(topicCount - 1, Math.floor((i / Math.max(1, totalLessons)) * topicCount));
  const mine = topicOf(lessonIndex);
  let part = 0;
  let of = 0;
  for (let i = 0; i < totalLessons; i += 1) {
    if (topicOf(i) !== mine) continue;
    of += 1;
    if (i <= lessonIndex) part += 1;
  }
  return { part: Math.max(1, part), of: Math.max(1, of) };
}

/** "<title> (part n)", with the first n that no earlier lesson of the module has used. */
export function numberedTitle(title: string, used: Set<string>): string {
  let n = 2;
  while (used.has(`${title} (part ${n})`)) n += 1;
  return `${title} (part ${n})`;
}

export class LessonPlanService {
  private openaiService: OpenAIService;
  private onProgressCallback?: (progress: any) => void;

  constructor(openaiServiceInstance?: OpenAIService, progressCallback?: (progress: any) => void) {
    this.openaiService = openaiServiceInstance || openaiService;
    this.onProgressCallback = progressCallback;
  }

  // ==========================================================================
  // MAIN ENTRY POINT
  // ==========================================================================

  /**
   * Generate lesson plans for all modules in a workflow
   * Main entry point for Step 10 generation
   *
   * @param context - WorkflowContext containing data from steps 1-9
   * @param existingModulePlans - Optional array of already-generated module plans to skip
   * @returns Step10LessonPlans with all module lesson plans
   */
  async generateLessonPlans(
    context: WorkflowContext,
    existingModulePlans?: ModuleLessonPlan[]
  ): Promise<Step10LessonPlans> {
    loggingService.info('🚀 Starting lesson plan generation', {
      moduleCount: context.modules.length,
      totalContactHours: context.totalContactHours,
      programTitle: context.programTitle,
      existingModules: existingModulePlans?.length || 0,
    });

    const moduleLessonPlans: ModuleLessonPlan[] = existingModulePlans || [];
    let totalLessons = existingModulePlans?.reduce((sum, m) => sum + m.totalLessons, 0) || 0;
    let totalContactHours =
      existingModulePlans?.reduce((sum, m) => sum + m.totalContactHours, 0) || 0;
    let caseStudiesIncluded =
      existingModulePlans?.reduce(
        (sum, m) => sum + m.lessons.filter((l) => l.caseStudyActivity).length,
        0
      ) || 0;
    let formativeChecksIncluded =
      existingModulePlans?.reduce(
        (sum, m) => sum + m.lessons.reduce((s, l) => s + (l.formativeChecks?.length || 0), 0),
        0
      ) || 0;

    // Determine which modules still need to be generated
    const startIndex = existingModulePlans?.length || 0;

    if (startIndex > 0) {
      loggingService.info(`📦 Resuming from module ${startIndex + 1}/${context.modules.length}`, {
        alreadyGenerated: startIndex,
        remaining: context.modules.length - startIndex,
      });
    }

    for (let i = startIndex; i < context.modules.length; i++) {
      const module = context.modules[i];
      loggingService.info(`📚 Processing module ${i + 1}/${context.modules.length}`, {
        moduleCode: module.moduleCode,
        moduleTitle: module.title,
        contactHours: module.contactHours,
      });

      const startTime = Date.now();
      const modulePlan = await this.generateModuleLessonPlans(module, context);
      const duration = Date.now() - startTime;

      moduleLessonPlans.push(modulePlan);

      totalLessons += modulePlan.totalLessons;
      totalContactHours += modulePlan.totalContactHours;

      // Count case studies and formative checks
      for (const lesson of modulePlan.lessons) {
        if (lesson.caseStudyActivity) caseStudiesIncluded++;
        formativeChecksIncluded += lesson.formativeChecks.length;
      }

      loggingService.info(`✅ Module ${i + 1}/${context.modules.length} complete`, {
        moduleCode: module.moduleCode,
        lessonsGenerated: modulePlan.totalLessons,
        durationMs: duration,
        durationMin: Math.round(duration / 60000),
      });

      // Return intermediate progress for real-time updates
      // This allows the workflow to be saved incrementally
      if (this.onProgressCallback) {
        this.onProgressCallback({
          modulesCompleted: i + 1,
          totalModules: context.modules.length,
          lessonsGenerated: totalLessons,
          contactHoursProcessed: totalContactHours,
          moduleLessonPlans: [...moduleLessonPlans], // Pass current state
        });
      }
    }

    const averageLessonDuration =
      totalLessons > 0 ? Math.round((totalContactHours * 60) / totalLessons) : 0;

    const step10: Step10LessonPlans = {
      moduleLessonPlans,
      validation: this.validateLessonPlans(moduleLessonPlans, context.modules),
      summary: {
        totalLessons,
        totalContactHours,
        averageLessonDuration,
        caseStudiesIncluded,
        formativeChecksIncluded,
      },
      generatedAt: new Date(),
    };

    loggingService.info('Lesson plan generation complete', {
      totalLessons,
      totalContactHours,
      caseStudiesIncluded,
      formativeChecksIncluded,
    });

    return step10;
  }

  /**
   * Generate lesson plans for a single module
   *
   * @param module - Module data including MLOs and hours
   * @param context - Full workflow context
   * @returns ModuleLessonPlan with all lessons for the module
   */
  /**
   * Generate (or finish generating) one module's lessons.
   *
   * `existingLessons` are lessons already stored for this module, and generation picks up
   * after them. A 30-lesson module takes some 40 minutes, which is longer than a job timeout
   * and far longer than the gap between deploys, so without this every interruption threw
   * away everything and started at lesson one — which is what the reviewer saw as generation
   * reaching 90% and returning to "Generate".
   */
  async generateModuleLessonPlans(
    module: ModuleData,
    context: WorkflowContext,
    options: { plannedLessonCount?: number; existingLessons?: LessonPlan[] } = {}
  ): Promise<ModuleLessonPlan> {
    const existingLessons = options.existingLessons || [];
    loggingService.info('📝 Generating lesson plans for module', {
      moduleCode: module.moduleCode,
      contactHours: module.contactHours,
      mloCount: module.mlos.length,
      plannedLessonCount: options.plannedLessonCount,
      resumingFromLesson: existingLessons.length || undefined,
    });

    // Step 1: Calculate lesson blocks based on contact hours
    loggingService.info('  ⏱️  Step 1: Calculating lesson blocks', {
      moduleCode: module.moduleCode,
      contactHours: module.contactHours,
    });
    const lessonBlocks = this.calculateLessonBlocks(
      module.contactHours,
      module.mlos,
      options.plannedLessonCount,
      // The agreed syllabus, so each lesson can be matched to the outcome it actually delivers
      // rather than handed one by position.
      module.topics,
      module.documentLessons
    );
    loggingService.info('  ✓ Lesson blocks calculated', {
      moduleCode: module.moduleCode,
      blockCount: lessonBlocks.length,
    });

    // Step 2: Apply Bloom's taxonomy progression
    loggingService.info("  🎓 Step 2: Applying Bloom's taxonomy progression", {
      moduleCode: module.moduleCode,
    });
    // The institution's own lessons keep the order it teaches them in.
    const orderedBlocks = module.documentLessons?.length
      ? lessonBlocks
      : this.applyBloomProgression(lessonBlocks);
    loggingService.info('  ✓ Bloom progression applied', {
      moduleCode: module.moduleCode,
    });

    // Step 3: Generate detailed lesson content for each block
    loggingService.info('  🤖 Step 3: Generating AI-enhanced lesson content', {
      moduleCode: module.moduleCode,
      lessonCount: orderedBlocks.length,
    });
    // Lessons already stored for this module are kept as they are. They cost roughly a
    // minute each of model time, and regenerating them would also change teaching content a
    // reviewer may already have read.
    const lessons: LessonPlan[] = [...existingLessons];
    const resumeFrom = Math.min(existingLessons.length, orderedBlocks.length);
    if (resumeFrom > 0) {
      loggingService.info('  ↻ Resuming module from stored lessons', {
        moduleCode: module.moduleCode,
        alreadyGenerated: resumeFrom,
        remaining: orderedBlocks.length - resumeFrom,
      });
    }
    for (let i = resumeFrom; i < orderedBlocks.length; i++) {
      const block = orderedBlocks[i];
      loggingService.info(`    → Generating lesson ${i + 1}/${orderedBlocks.length}`, {
        moduleCode: module.moduleCode,
        lessonNumber: block.lessonNumber,
        duration: block.duration,
        bloomLevel: block.bloomLevel,
      });

      const lessonStartTime = Date.now();
      // Pass the lessons already generated for THIS module so the AI can
      // make each lesson distinct (avoids activities/topics from one lesson
      // being duplicated under another when they share an MLO).
      const lesson = await this.generateLessonContent(block, module, context, lessons);
      const lessonDuration = Date.now() - lessonStartTime;

      lessons.push(lesson);

      loggingService.info(`    ✓ Lesson ${i + 1}/${orderedBlocks.length} generated`, {
        moduleCode: module.moduleCode,
        lessonId: lesson.lessonId,
        activitiesCount: lesson.activities.length,
        durationMs: lessonDuration,
        durationSec: Math.round(lessonDuration / 1000),
      });

      // Call progress callback after each lesson (for real-time updates)
      if (this.onProgressCallback) {
        try {
          await this.onProgressCallback({
            moduleId: module.id,
            moduleCode: module.moduleCode,
            moduleTitle: module.title,
            lessonsGenerated: lessons.length,
            totalLessons: orderedBlocks.length,
            plannedLessonCount: orderedBlocks.length,
            currentLesson: lesson,
            lessons: [...lessons], // Send all lessons generated so far
          });
        } catch (err) {
          // Let it stop the module. This used to warn and carry on, which meant a module
          // whose lessons could not be saved still ran every remaining OpenAI call — forty
          // minutes of generation discarded, and the module reported as complete at the end
          // of it. A callback that cannot store a lesson has nothing to gain from the next
          // twenty-nine.
          loggingService.error('Could not save a generated lesson — abandoning module', {
            moduleCode: module.moduleCode,
            lessonNumber: i + 1,
            ofPlanned: orderedBlocks.length,
            error: err instanceof Error ? err.message : String(err),
          });
          throw err;
        }
      }
    }

    // Step 4: Integrate case studies
    const lessonsWithCases = this.integrateCaseStudies(lessons, context.caseStudies, module.id);

    // Step 5: Integrate formative assessments
    const finalLessons = this.integrateAssessments(
      lessonsWithCases,
      context.formativeAssessments,
      module.id
    );

    // A lesson with no activities is not a lesson, it is a heading. Check before returning, so a
    // module can never be saved — and reported complete — in a state no lecturer could teach from.
    // The queue's own signals cannot catch this: the jobs that wrote 510 empty lessons all
    // finished cleanly and reported 100%.
    const emptyLessons = finalLessons.filter((l) => !(l.activities || []).length);
    if (emptyLessons.length) {
      throw new Error(
        `Refusing to save ${module.moduleCode}: ${emptyLessons.length} of ${finalLessons.length} ` +
          `lessons have no activities (${emptyLessons
            .slice(0, 5)
            .map((l) => l.lessonId)
            .join(', ')}${emptyLessons.length > 5 ? ', …' : ''}). ` +
          'This usually means content generation failed for the whole module.'
      );
    }

    // Note: PPT generation is now handled separately in Step 11 to prevent timeouts
    loggingService.info('  ✅ Module lesson plans complete (PPT will be generated in Step 11)', {
      moduleCode: module.moduleCode,
      lessonCount: finalLessons.length,
    });

    return {
      moduleId: module.id,
      moduleCode: module.moduleCode,
      moduleTitle: module.title,
      // Carry the Step 4 module description through to Step 10 so it survives
      // export and re-upload (step4 stores `description` at runtime even though
      // the typed ModuleData interface omits it).
      moduleDescription: (module as { description?: string }).description || '',
      totalContactHours: module.contactHours,
      totalLessons: finalLessons.length,
      lessons: finalLessons,
      pptDecks: [], // PPT decks will be generated in Step 11
    };
  }

  // ==========================================================================
  // LESSON BLOCK CALCULATION (Requirements 1.3, 1.4, 1.5)
  // ==========================================================================

  /**
   * Calculate lesson blocks based on contact hours
   *
   * Requirements:
   * - 1.3: Each lesson block must be 60-180 minutes
   * - 1.4: Sum of all lesson durations must equal total contact hours
   * - 1.5: Each lesson aligned with 1-2 MLOs
   *
   * When `plannedLessonCount` is supplied it wins outright: the module already
   * has an agreed lesson structure (imported from an SME document, or an
   * existing plan being regenerated), and deriving a fresh count from contact
   * hours would ask the generator for more lessons than there is material for.
   * Asking for the surplus is what produces filler lessons — the same topic
   * re-emitted as "…: Practical Evidence Build", "…: Peer Review Workshop" and
   * so on, purely to fill the quota. Lessons stretch to absorb the hours
   * instead, so the module's contact hours still balance.
   *
   * @param contactHours - Total contact hours for the module
   * @param mlos - Module Learning Outcomes to distribute
   * @param plannedLessonCount - Agreed number of lessons, when the module has one
   * @returns Array of LessonBlock with durations and assigned MLOs
   */
  calculateLessonBlocks(
    contactHours: number,
    mlos: MLO[],
    plannedLessonCount?: number,
    moduleTopics?: string[],
    given: DocLesson[] = []
  ): LessonBlock[] {
    const totalMinutes = contactHours * 60;

    // Minimum and maximum lesson durations in minutes
    const MIN_DURATION = 60;
    const MAX_DURATION = 180;

    // The count comes from step10Completion, which is also what decides whether a module is
    // finished. Two copies of this arithmetic would be two chances for "how many to
    // generate" and "how many mean done" to disagree — and they disagree silently, by
    // leaving a module one lesson short of complete for ever.
    const numLessons = plannedLessonCountFor(
      contactHours,
      plannedLessonCount,
      (moduleTopics || []).map(topicTitle).filter(Boolean).length
    );
    let maxDuration = MAX_DURATION;
    if (plannedLessonCount && plannedLessonCount > 0) {
      // Honour the agreed lesson count even where that makes lessons longer
      // than a normal block — a fixed plan's sessions are what they are.
      maxDuration = Math.max(MAX_DURATION, Math.ceil(totalMinutes / numLessons));
    }

    // Distribute minutes across lessons
    const lessonDurations = this.distributeDurations(
      totalMinutes,
      numLessons,
      MIN_DURATION,
      maxDuration
    );

    // Distribute MLOs across lessons (1-2 per lesson)
    const mloAssignments = this.distributeMLOs(mlos, numLessons);

    /**
     * Outcomes matched to what each lesson actually teaches, replacing the positional rotation.
     *
     * `distributeMLOs` hands lesson n the outcomes at ((n-1) mod N) and (n mod N) whatever the
     * lesson is about, so the lesson on compound interest and annuities was mapped to "Use Excel
     * to clean a small dataset" and the module's own interest outcome went unclaimed. Now that
     * the document prints each outcome's wording beside its lesson, a lecturer sees that
     * mismatch immediately. Matching is on the module's agreed topic for the lesson — the same
     * topic the lesson is written to — so the two cannot disagree.
     *
     * Falls back to the positional spread when the module has no topics to match against.
     */
    const topics = (moduleTopics || []).map(topicTitle).filter(Boolean);
    // Sorted the same way distributeMLOs sorts, so an index means the same thing either way.
    const orderedMLOs = [...mlos].sort(
      (a, b) => getBloomLevelOrder(a.bloomLevel) - getBloomLevelOrder(b.bloomLevel)
    );
    let contentAssignments: number[][] | null = null;
    if ((topics.length > 0 || given.length > 0) && orderedMLOs.length > 1) {
      const lessonTopics = Array.from({ length: numLessons }, (_, i) =>
        given[i]
          ? [given[i].title, ...given[i].objectives].join(' ')
          : topics[Math.min(topics.length - 1, Math.floor((i / numLessons) * topics.length))] || ''
      );
      contentAssignments = assignMlosToLessons(lessonTopics, orderedMLOs);
    }

    // Create lesson blocks
    const blocks: LessonBlock[] = [];
    for (let i = 0; i < numLessons; i++) {
      const assignedMLOs = contentAssignments
        ? contentAssignments[i].map((idx) => orderedMLOs[idx]).filter(Boolean)
        : mloAssignments[i] || [];
      const bloomLevel = this.determinePrimaryBloomLevel(assignedMLOs);

      blocks.push({
        lessonNumber: i + 1,
        duration: given[i]?.minutes || lessonDurations[i],
        assignedMLOs,
        bloomLevel,
        totalLessonsInModule: numLessons,
      });
    }

    return blocks;
  }

  /**
   * Distribute total minutes across lessons ensuring each is within bounds
   *
   * @param totalMinutes - Total minutes to distribute
   * @param numLessons - Number of lessons
   * @param minDuration - Minimum duration per lesson
   * @param maxDuration - Maximum duration per lesson
   * @returns Array of durations that sum to totalMinutes
   */
  private distributeDurations(
    totalMinutes: number,
    numLessons: number,
    minDuration: number,
    maxDuration: number
  ): number[] {
    if (numLessons <= 0) return [];
    if (numLessons === 1) return [totalMinutes];

    const durations: number[] = [];
    let remainingMinutes = totalMinutes;

    for (let i = 0; i < numLessons; i++) {
      const remainingLessons = numLessons - i;

      // Calculate ideal duration for remaining lessons
      const idealDuration = Math.round(remainingMinutes / remainingLessons);

      // Clamp to valid range
      let duration = Math.max(minDuration, Math.min(maxDuration, idealDuration));

      // For the last lesson, use whatever remains
      if (i === numLessons - 1) {
        duration = remainingMinutes;
      }

      durations.push(duration);
      remainingMinutes -= duration;
    }

    return durations;
  }

  /**
   * Distribute MLOs across lessons (1-2 per lesson)
   *
   * Requirements:
   * - Each lesson must have exactly 1-2 MLOs
   * - When there are more lessons than MLOs, MLOs are reused across lessons
   * - When there are more MLOs than can fit (2 per lesson), extra MLOs are distributed
   *   by creating additional lessons or capping at 2 per lesson
   *
   * @param mlos - All MLOs for the module
   * @param numLessons - Number of lessons
   * @returns Array of MLO arrays, one per lesson (each with 1-2 MLOs)
   */
  private distributeMLOs(mlos: MLO[], numLessons: number): MLO[][] {
    if (numLessons <= 0) return [];
    if (mlos.length === 0) {
      // If no MLOs provided, create a default MLO for each lesson
      return Array(numLessons)
        .fill(null)
        .map(() => [
          {
            id: 'default-mlo',
            outcomeNumber: 1,
            statement: 'Understand the key concepts of this lesson',
            bloomLevel: 'understand',
            linkedPLOs: [],
            competencyLinks: [],
          },
        ]);
    }

    const assignments: MLO[][] = Array(numLessons)
      .fill(null)
      .map(() => []);

    // Sort MLOs by Bloom level for better distribution
    const sortedMLOs = [...mlos].sort(
      (a, b) => getBloomLevelOrder(a.bloomLevel) - getBloomLevelOrder(b.bloomLevel)
    );

    // Case 1: More lessons than MLOs - reuse MLOs across lessons
    if (numLessons > sortedMLOs.length) {
      // First, assign one MLO to each lesson (cycling through MLOs)
      for (let i = 0; i < numLessons; i++) {
        const mloIndex = i % sortedMLOs.length;
        assignments[i].push(sortedMLOs[mloIndex]);
      }

      // Optionally add a second MLO to some lessons if we have enough MLOs
      if (sortedMLOs.length >= 2) {
        for (let i = 0; i < numLessons && assignments[i].length < 2; i++) {
          const secondMloIndex = (i + 1) % sortedMLOs.length;
          // Only add if it's different from the first MLO
          if (sortedMLOs[secondMloIndex].id !== assignments[i][0].id) {
            assignments[i].push(sortedMLOs[secondMloIndex]);
          }
        }
      }
    }
    // Case 2: More MLOs than lessons can hold (2 per lesson max)
    else if (sortedMLOs.length > numLessons * 2) {
      // Distribute MLOs evenly, capping at 2 per lesson
      // Some MLOs won't be assigned directly but will be covered by related MLOs
      let mloIndex = 0;
      for (let i = 0; i < numLessons; i++) {
        // Assign up to 2 MLOs per lesson
        assignments[i].push(sortedMLOs[mloIndex++]);
        if (mloIndex < sortedMLOs.length) {
          assignments[i].push(sortedMLOs[mloIndex++]);
        }
      }
    }
    // Case 3: MLOs fit nicely (numLessons <= MLOs <= numLessons * 2)
    else {
      // Distribute MLOs evenly with 1-2 per lesson
      let lessonIndex = 0;
      for (const mlo of sortedMLOs) {
        assignments[lessonIndex].push(mlo);

        // Move to next lesson if current has 2 MLOs, or if we need to spread them out
        if (assignments[lessonIndex].length >= 2) {
          lessonIndex = Math.min(lessonIndex + 1, numLessons - 1);
        } else if (sortedMLOs.length <= numLessons && lessonIndex < numLessons - 1) {
          // Spread out: one MLO per lesson when we have enough lessons
          lessonIndex++;
        }
      }

      // Ensure all lessons have at least 1 MLO by reusing from previous lessons
      for (let i = 0; i < numLessons; i++) {
        if (assignments[i].length === 0) {
          // Find the nearest lesson with MLOs and copy one
          const sourceIndex = i > 0 ? i - 1 : 0;
          if (assignments[sourceIndex].length > 0) {
            assignments[i].push(assignments[sourceIndex][0]);
          }
        }
      }
    }

    return assignments;
  }

  /**
   * Determine the primary Bloom level for a set of MLOs
   */
  private determinePrimaryBloomLevel(mlos: MLO[]): string {
    if (mlos.length === 0) return 'understand';

    /**
     * The PRIMARY outcome's level, not the highest of the pair.
     *
     * Taking the maximum ratcheted every module upward. `distributeMLOs` sorts the outcomes
     * ascending, gives lesson i the outcome at `i % n`, then adds the one at `(i + 1) % n` to
     * EVERY lesson — the `length < 2` guard is always true on entry — so each lesson held a
     * pair (level i, level i+1) and the maximum was always the higher of the two. The module's
     * lowest outcome could therefore never be any lesson's level.
     *
     * Simulated against the real algorithm: a module with outcomes at "understand" and "create"
     * labelled ALL TWENTY of its lessons "create", and a four-outcome module put 14 of 30
     * lessons at "create" and none at "understand". The prompt then states that level twice and
     * asks for activities to match it, which is a large part of why the reviewer found content
     * pitched above the level of the module.
     *
     * The first assigned outcome cycles through all of them evenly, so reading the level from it
     * restores the full spread the module was designed with. The second outcome stays attached
     * to the lesson; it just no longer dictates how hard the lesson is.
     */
    const primary = mlos[0];
    if (primary?.bloomLevel) return primary.bloomLevel;

    let maxLevel = 0;
    let primaryLevel = 'understand';

    for (const mlo of mlos) {
      const level = getBloomLevelOrder(mlo.bloomLevel);
      if (level > maxLevel) {
        maxLevel = level;
        primaryLevel = mlo.bloomLevel;
      }
    }

    return primaryLevel;
  }

  // ==========================================================================
  // BLOOM'S TAXONOMY PROGRESSION (Requirement 1.6)
  // ==========================================================================

  /**
   * Apply Bloom's taxonomy progression to lesson blocks
   * Ensures foundational concepts come first, complex applications later
   *
   * Requirement 1.6: Reflect Bloom's taxonomy level progression
   *
   * @param blocks - Lesson blocks to reorder
   * @returns Reordered blocks with Bloom progression
   */
  applyBloomProgression(blocks: LessonBlock[]): LessonBlock[] {
    if (blocks.length <= 1) return blocks;

    // Sort blocks by Bloom level (lower levels first)
    const sortedBlocks = [...blocks].sort((a, b) => {
      const levelA = getBloomLevelOrder(a.bloomLevel);
      const levelB = getBloomLevelOrder(b.bloomLevel);
      return levelA - levelB;
    });

    // Renumber lessons after sorting
    return sortedBlocks.map((block, index) => ({
      ...block,
      lessonNumber: index + 1,
    }));
  }

  /**
   * Verify that lesson blocks follow Bloom's progression
   * (earlier lessons have equal or lower Bloom levels than later lessons)
   *
   * @param blocks - Lesson blocks to verify
   * @returns true if progression is valid
   */
  verifyBloomProgression(blocks: LessonBlock[]): boolean {
    if (blocks.length <= 1) return true;

    for (let i = 1; i < blocks.length; i++) {
      const prevLevel = getBloomLevelOrder(blocks[i - 1].bloomLevel);
      const currLevel = getBloomLevelOrder(blocks[i].bloomLevel);

      if (currLevel < prevLevel) {
        return false;
      }
    }

    return true;
  }

  // ==========================================================================
  // LESSON CONTENT GENERATION
  // ==========================================================================

  /**
   * Generate detailed lesson content for a lesson block
   *
   * Requirements:
   * - 2.1: Generate lesson objectives from MLOs
   * - 2.2: Generate activity sequence with timings
   * - 2.5: Generate instructor notes with pedagogical guidance
   *
   * @param block - Lesson block with duration and MLOs
   * @param module - Module data
   * @param context - Full workflow context
   * @returns Complete LessonPlan
   */
  async generateLessonContent(
    block: LessonBlock,
    module: ModuleData,
    context: WorkflowContext,
    priorLessons: LessonPlan[] = []
  ): Promise<LessonPlan> {
    const lessonId = `${module.moduleCode}-L${block.lessonNumber}`;

    // Build comprehensive OpenAI prompt with context from all 9 steps
    const aiEnhancedContent = await this.generateAIEnhancedContent(
      block,
      module,
      context,
      priorLessons
    );

    // Title the lesson from what it actually teaches. The MLO-derived title is
    // only a fallback: lessons in a module share MLOs, so deriving the title
    // from the MLO alone gives every one of them the same string.
    const lessonTitle = this.generateLessonTitle(
      block,
      module,
      aiEnhancedContent.topicCoverage?.exactTopic,
      priorLessons
    );

    // `x || fallback` does not fall through on an empty array — `[] || y` is `[]`, because an
    // empty array is truthy. Every fallback below was written against a generator that returns
    // `[]` when the AI call fails, so none of them had ever run: a failed call produced a lesson
    // with no objectives and no activities, and the module still saved and reported success.
    // Test emptiness explicitly so the fallbacks do what they say.
    const objectives = aiEnhancedContent.objectives?.length
      ? aiEnhancedContent.objectives
      : block.assignedMLOs.map(
          (mlo) =>
            `By the end of this lesson, learners will be able to ${mlo.statement.toLowerCase()}`
        );

    // Generate activity sequence with timings (Requirement 2.2)
    const activities = aiEnhancedContent.activities?.length
      ? aiEnhancedContent.activities
      : this.generateActivitySequence(block, module, context);

    // Generate materials list (Requirement 2.4)
    const materials = this.generateMaterialsList(block, module, context);

    // Get linked PLOs
    const linkedPLOs = this.getLinkedPLOs(block.assignedMLOs);

    // Generate instructor notes with pedagogical guidance (Requirement 2.5)
    const instructorNotes = {
      pedagogicalGuidance:
        aiEnhancedContent.pedagogicalGuidance || this.generatePedagogicalGuidance(block, context),
      pacingSuggestions:
        aiEnhancedContent.pacingSuggestions ||
        this.generatePacingSuggestions(block.duration, activities),
      adaptationOptions: aiEnhancedContent.adaptationOptions?.length
        ? aiEnhancedContent.adaptationOptions
        : this.generateAdaptationOptions(context.deliveryMode),
      commonMisconceptions: aiEnhancedContent.commonMisconceptions || [],
      discussionPrompts: aiEnhancedContent.discussionPrompts?.length
        ? aiEnhancedContent.discussionPrompts
        : this.generateDiscussionPrompts(block.assignedMLOs),
    };

    const lessonPlan: LessonPlan = {
      lessonId,
      lessonNumber: block.lessonNumber,
      lessonTitle,
      duration: block.duration,
      linkedMLOs: block.assignedMLOs.map((mlo) => mlo.id),
      linkedPLOs,
      linkedKSCs: this.getLinkedKSCs(block.assignedMLOs),
      bloomLevel: block.bloomLevel,
      objectives,
      activities,
      materials,
      instructorNotes,
      independentStudy: this.generateIndependentStudy(
        block.assignedMLOs,
        context,
        block.lessonNumber
      ),
      // Faculty-facing detail so a tutor taking only this module knows exactly
      // what to teach and what independent work the student does. When the AI
      // call falls back (or omits a field), synthesise per-lesson defaults so
      // Topic Coverage / Independent Activity — and their Student Evidence — are
      // always shown lesson-wise rather than blank.
      ...(aiEnhancedContent.groundedIn ? { groundedIn: aiEnhancedContent.groundedIn } : {}),
      topicCoverage: this.ensureTopicCoverage(aiEnhancedContent.topicCoverage, block, lessonTitle),
      independentActivity: this.ensureIndependentActivity(
        aiEnhancedContent.independentActivity,
        block,
        lessonTitle
      ),
      formativeChecks: [],
    };

    return restoreLesson(lessonPlan, module.documentLessons?.[block.lessonNumber - 1]);
  }

  /** Union of KSC/competency ids the lesson's MLOs link to. */
  private getLinkedKSCs(mlos: MLO[]): string[] {
    const set = new Set<string>();
    for (const mlo of mlos) {
      for (const ksc of mlo.competencyLinks || (mlo as { linkedKSCs?: string[] }).linkedKSCs || [])
        set.add(ksc);
    }
    return Array.from(set);
  }

  /**
   * Guarantee a populated Topic Coverage block (with per-lesson Student
   * Evidence) even when the AI call falls back or omits fields. The AI value is
   * used as-is when present; missing fields get lesson-specific defaults so the
   * export never shows a blank Student Evidence row.
   */
  private ensureTopicCoverage(
    ai: LessonPlan['topicCoverage'] | undefined,
    _block: LessonBlock,
    lessonTitle: string
  ): LessonPlan['topicCoverage'] {
    const tc: any = ai || {};
    const topic = tc.exactTopic || lessonTitle;
    return {
      exactTopic: topic,
      subtopics: Array.isArray(tc.subtopics) ? tc.subtopics : [],
      practicalActivity:
        tc.practicalActivity || `Apply the concepts from "${topic}" in the lesson's activities.`,
      studentEvidence:
        tc.studentEvidence ||
        `Completed activity worksheets and brief notes evidencing understanding of "${topic}".`,
    };
  }

  /** As ensureTopicCoverage, for the per-lesson Independent Activity block. */
  private ensureIndependentActivity(
    ai: LessonPlan['independentActivity'] | undefined,
    _block: LessonBlock,
    lessonTitle: string
  ): LessonPlan['independentActivity'] {
    const ia: any = ai || {};
    return {
      sourceMaterialMapping: ia.sourceMaterialMapping || '',
      independentTask: ia.independentTask || `Independent study task reinforcing "${lessonTitle}".`,
      aiPlatformSupport: ia.aiPlatformSupport || '',
      studentEvidence:
        ia.studentEvidence || `Submitted output from the independent task for "${lessonTitle}".`,
    };
  }

  /**
   * Generate AI-enhanced lesson content using OpenAI with context from all 9 steps
   *
   * @param block - Lesson block with duration and MLOs
   * @param module - Module data
   * @param context - Full workflow context from steps 1-9
   * @returns AI-generated lesson content
   */
  /**
   * What the module's academic level allows, stated plainly enough to constrain the model.
   *
   * Levels are the UK framework the programme is built on: 4 is first year, 6 is final year.
   * The bands name the kind of technique that is reasonable rather than listing every one, so
   * this does not need editing each time a new method appears.
   */
  private buildLevelGuidance(module: ModuleData): string {
    // The level Step 4 records, else the one its blueprint group names ("Year 1 – Level 4").
    const group = String(module.levelLabel || module.group || '');
    const match = group.match(/level\s*([456])/i) || group.match(/year\s*([123])/i);
    const stored = module.level && module.level >= 4 && module.level <= 6 ? module.level : null;
    if (!match && !stored) return '';
    const level =
      stored ??
      (/level/i.test((match as RegExpMatchArray)[0])
        ? Number((match as RegExpMatchArray)[1])
        : Number((match as RegExpMatchArray)[1]) + 3);

    const BANDS: Record<number, string> = {
      4:
        'FIRST YEAR (Level 4), an introductory module. Teach foundations, definitions, simple ' +
        'worked examples and basic tools. Do NOT use postgraduate or specialist techniques: no ' +
        'hypothesis testing, no NPV/IRR/MIRR or equivalent annual annuity, no bond pricing, no ' +
        'regression, no simulation, no segmentation analytics. Arithmetic, percentages, simple ' +
        'ratios and descriptive interpretation are the right level.',
      5:
        'SECOND YEAR (Level 5), an intermediate module. Applied analysis and standard ' +
        'professional methods are appropriate. Avoid advanced modelling: no Monte Carlo, no ' +
        'Bayesian methods, no causal-inference designs, no adjusted present value or real ' +
        'options, no machine-learning algorithms.',
      6:
        'FINAL YEAR (Level 6), an advanced module. Sophisticated methods are appropriate where ' +
        "the module's own topics call for them. This is still a BUSINESS degree: keep the " +
        'emphasis on managerial judgement and interpretation rather than on specialist data ' +
        'science or engineering technique for its own sake.',
    };

    return `ACADEMIC LEVEL — THIS IS A CONSTRAINT, NOT A SUGGESTION:
This module is ${group}. That means ${BANDS[level] || BANDS[5]}
Anything you write that a student at this level could not reasonably be taught is wrong, however
impressive it looks.

`;
  }

  /**
   * The approved topic this lesson covers, chosen by position in the module.
   *
   * Topics are allocated across the module's lessons in order, so a syllabus of eight topics
   * over thirty lessons gives each topic its share instead of letting one take the module over.
   * The reviewer's complaint that a single approved topic — "UK Bribery Act and anti-corruption",
   * one of eight in Business Ethics — produced 398 mentions across the module is exactly what
   * an unallocated topic list does.
   */
  private buildTopicGuidance(block: LessonBlock, module: ModuleData): string {
    // Topics arrive as strings or as {title, hours} objects (after a Step 4 re-upload); keeping
    // strings only dropped a re-uploaded module's whole syllabus from the lesson prompt.
    const topics = (module.topics || []).map(topicTitle).filter(Boolean);
    if (topics.length === 0) return '';

    const total = Math.max(1, block.totalLessonsInModule || topics.length);
    const index = Math.min(
      topics.length - 1,
      Math.floor((((block.lessonNumber || 1) - 1) / total) * topics.length)
    );
    const assigned = topics[index];
    const share = lessonShareOfTopic((block.lessonNumber || 1) - 1, total, topics.length);
    // A module with fewer topics than lessons gives several lessons the same topic. Told only
    // "teach that topic", each of them named the topic itself as its own: module 1 of the
    // hospital diploma (4 topics, 14 lessons) had 8 distinct lesson topics, and 5 titles fell
    // back to a cut-off outcome sentence with a number (22 December 2026).
    const partLine =
      share.of > 1
        ? `\nThis topic is taught over ${share.of} lessons, and this is lesson ${share.part} of those ${share.of}. Teach ONE part of the topic that the other ${share.of - 1} do not teach, in the order a learner needs them. Give "exactTopic" as the topic followed by this lesson's own part, in the form "${assigned}: <the part this lesson teaches>". Never give the topic's name alone.`
        : '';

    return `MODULE SYLLABUS — THE AGREED SCOPE OF THIS MODULE:
${topics.map((t, i) => `  ${i + 1}. ${t}`).join('\n')}

THIS LESSON COVERS TOPIC ${index + 1}: "${assigned}"${partLine}
Teach that topic. Every other topic belongs to its own lessons, and anything not on this list is
outside the module's agreed scope — do not introduce it. In particular, do not reach for building
dashboards, drafting compliance registers or writing stakeholder communication plans unless the
topic above is actually about that; those belong to the modules that own them.

`;
  }

  private async generateAIEnhancedContent(
    block: LessonBlock,
    module: ModuleData,
    context: WorkflowContext,
    priorLessons: LessonPlan[] = []
  ): Promise<{
    objectives: string[];
    activities: LessonActivity[];
    pedagogicalGuidance: string;
    pacingSuggestions: string;
    adaptationOptions: string[];
    commonMisconceptions: string[];
    discussionPrompts: string[];
    topicCoverage?: LessonPlan['topicCoverage'];
    independentActivity?: LessonPlan['independentActivity'];
    groundedIn?: LessonPlan['groundedIn'];
  }> {
    try {
      loggingService.info('      🧠 Calling OpenAI for AI-enhanced content', {
        moduleCode: module.moduleCode,
        lessonNumber: block.lessonNumber,
        duration: block.duration,
        bloomLevel: block.bloomLevel,
      });

      // Build comprehensive context from all 9 steps
      const contextSummary = this.buildContextSummary(block, module, context);

      // Cross-lesson awareness: tell the AI what earlier lessons in THIS module
      // already cover so it makes this lesson distinct (prevents activities /
      // topics from one lesson being repeated under another — the common
      // failure when several lessons share the same MLO).
      const priorContext =
        priorLessons.length > 0
          ? `\nALREADY COVERED BY EARLIER LESSONS IN THIS MODULE — do NOT repeat; this lesson MUST be distinct:\n${priorLessons
              .map(
                (l) =>
                  `- Lesson ${l.lessonNumber} "${l.lessonTitle}": topic = "${
                    l.topicCoverage?.exactTopic ?? l.lessonTitle
                  }"; activities = ${(l.activities || [])
                    .map((a) => (a as { title?: string }).title ?? '')
                    .filter(Boolean)
                    .slice(0, 4)
                    .join('; ')}`
              )
              .join(
                '\n'
              )}\nWhen lessons share a learning outcome, split it into NON-OVERLAPPING subtopics — each lesson teaches a different facet with its own distinct practical activity. Never reuse a subtopic or activity listed above.\n`
          : '';

      /**
       * The module's academic level, and what that means for how hard the content may be.
       *
       * Step 4 records this as "Year 1 - Level 4" and it was dropped before it reached here, so
       * the generator had never been told what year ANY module belonged to. A first-year
       * mathematics module came back with t-tests, MIRR, equivalent annual annuity and bond
       * pricing; a marketing module came back with difference-in-differences and CUPED. The
       * model was not being unreasonable — nothing had told it the level.
       */
      const levelGuidance =
        this.buildLevelGuidance(module) +
        (module.moduleContext ? `${module.moduleContext}\n\n` : '');

      /**
       * The one approved topic this lesson is for, and the full syllabus around it.
       *
       * `module.topics` is the syllabus the reviewer signed off at Step 4, and the generator
       * never saw it: lessons were planned from the MLOs alone and the model invented its own
       * subtopics. Free-running, it converged on whatever is most concrete to write about —
       * building a dashboard, drafting a compliance register, writing a communication plan —
       * so the same few activities filled the back half of almost every module regardless of
       * subject, and single topics swallowed whole modules. Anchoring each lesson to one
       * approved topic is what keeps a module teaching its own syllabus.
       */
      const own = module.documentLessons;
      const topicGuidance = own?.[block.lessonNumber - 1]
        ? documentLessonBlock(own, block.lessonNumber)
        : documentLessonBlock(own, block.lessonNumber) + this.buildTopicGuidance(block, module);

      // The lesson's readings and textbook passages, to teach from (services/lessonSources).
      const mloIds = block.assignedMLOs.map((m) => m.id);
      const sources = lessonSourcesFor(
        mloIds,
        context.moduleReadingLists || [],
        context.topicSources || []
      );
      const { passages, note: passageNote } = await this.bookPassagesFor(
        context.workflowId,
        mloIds,
        {
          citedSourceIds: sources.map((s) => String(s.sourceId || '')),
          topicSources: context.topicSources || [],
          moduleId: module.id,
          focus: [...block.assignedMLOs.map((m) => m.statement), ...(module.topics || [])]
            .filter(Boolean)
            .join(' '),
        }
      );
      const sourcesBlock = lessonSourcesBlock(sources, passages);

      const prompt = `You are an expert curriculum designer creating a detailed lesson plan.

${levelGuidance}${topicGuidance}
CONTEXT FROM PREVIOUS STEPS:
${contextSummary}
${sourcesBlock}

LESSON DETAILS:
- Lesson Number: ${block.lessonNumber}
- Duration: ${block.duration} minutes
- Bloom Level: ${block.bloomLevel}
- Module: ${module.moduleCode} - ${module.title}
- Assigned MLOs: ${block.assignedMLOs.map((mlo) => `"${mlo.statement}"`).join(', ')}
${priorContext}
TASK:
Generate detailed lesson content including:
1. Specific, measurable learning objectives (3-5 objectives)
2. Activity sequence with timings that sum to ${block.duration} minutes
3. Pedagogical guidance for instructors
4. Pacing suggestions
5. Adaptation options for different learner needs
6. Common misconceptions students might have
7. Discussion prompts to engage learners
8. Topic coverage breakdown so a faculty member taking ONLY this module knows
   exactly what to teach: the exact topic, the specific subtopics / skills to
   cover, the practical / AI / case activity, and the student evidence produced.
9. An independent activity block (self-study the student completes OUTSIDE the
   contact session): how the independent hours map to source material, the
   independent task, what AI/platform support is allowed and how the tutor
   validates it, and the student evidence produced.

APPLIED AI INTEGRATION (REQUIRED):
At least ONE activity in the sequence MUST be an "applied AI" activity where students
actively use a generative AI tool (ChatGPT, Copilot, Claude, domain-specific assistants,
etc.) as a learning instrument. Mark these activities with "involvesAI": true and use
the type "ai_activity". The activity should:
  - Be authentic to the module's domain — not bolted on (e.g. for retail compliance,
    use AI to draft policy variants and have students critique; for marketing, use AI
    to generate audience personas and stress-test them).
  - Spell out exactly what the student is asked to do with the tool, what they submit
    or discuss afterwards, and how they would evaluate the AI's output critically.
  - Include the rough prompt or task framing in instructorActions so a non-technical
    instructor can run it.
Do NOT replace lecture-style activities with AI tasks indiscriminately — exactly 1 (or
at most 2) of the activities should be ai_activity, and the rest should remain
varied (lecture, discussion, practice, etc.).

Return your response as a JSON object with the following structure:
{
  "objectives": ["objective 1", "objective 2", ...],
  "activities": [
    {
      "title": "Activity title",
      "description": "Activity description",
      "duration": 30,
      "type": "mini_lecture|discussion|demonstration|practice|role_play|case_analysis|group_work|assessment|break|ai_activity",
      "involvesAI": false,
      "teachingMethod": "method description",
      "resources": ["resource 1", "resource 2"],
      "instructorActions": ["action 1", "action 2"],
      "studentActions": ["action 1", "action 2"]
    }
  ],
  "pedagogicalGuidance": "Detailed guidance for instructors...",
  "pacingSuggestions": "Pacing recommendations...",
  "adaptationOptions": ["option 1", "option 2", ...],
  "commonMisconceptions": ["misconception 1", "misconception 2", ...],
  "discussionPrompts": ["prompt 1", "prompt 2", ...],
  "topicCoverage": {
    "exactTopic": "The single exact topic/skill this lesson teaches",
    "subtopics": ["specific subtopic or skill 1", "subtopic 2", ...],
    "practicalActivity": "The practical / AI / case activity done in this lesson",
    "studentEvidence": "The tangible evidence the student produces (e.g. an annotated sheet)"
  },
  "independentActivity": {
    "sourceMaterialMapping": "Which reading/source/material the independent work draws on",
    "independentTask": "Exactly what the student does on their own outside class",
    "aiPlatformSupport": "Which AI tools/platforms may help and how the tutor validates the output",
    "studentEvidence": "The evidence the student submits from the independent work"
  }
}

Ensure activities are appropriate for ${context.deliveryMode} delivery mode and align with the Bloom level "${block.bloomLevel}".`;

      const aiStartTime = Date.now();
      const content = await this.openaiService.generateContent(
        prompt,
        'You are an expert curriculum designer specializing in creating detailed, pedagogically sound lesson plans.',
        {
          maxTokens: 128000, // GPT-5 supports large token outputs
          timeout: 1200000, // 20 minutes timeout
          responseFormat: 'json_object',
        }
      );
      const aiDuration = Date.now() - aiStartTime;

      loggingService.info('      ✓ OpenAI response received', {
        moduleCode: module.moduleCode,
        lessonNumber: block.lessonNumber,
        responseLength: content?.length || 0,
        durationMs: aiDuration,
        durationSec: Math.round(aiDuration / 1000),
      });

      if (!content) {
        throw new Error('No content generated from OpenAI');
      }

      // Parse JSON response
      loggingService.info('      📋 Parsing JSON response', {
        moduleCode: module.moduleCode,
        lessonNumber: block.lessonNumber,
      });
      const parsed = JSON.parse(content);
      loggingService.info('      ✓ JSON parsed successfully', {
        moduleCode: module.moduleCode,
        lessonNumber: block.lessonNumber,
        objectivesCount: parsed.objectives?.length || 0,
        activitiesCount: parsed.activities?.length || 0,
      });

      // Transform activities to match LessonActivity interface.
      // Coerce involvesAI: explicit boolean OR ai_activity type implies true.
      const activities: LessonActivity[] = parsed.activities.map((act: any, index: number) => ({
        activityId: `${module.moduleCode}-L${block.lessonNumber}-A${index + 1}`,
        sequenceOrder: index + 1,
        type: act.type || 'mini_lecture',
        involvesAI: act.involvesAI === true || act.type === 'ai_activity',
        title: act.title,
        description: act.description,
        duration: act.duration,
        teachingMethod: act.teachingMethod,
        resources: act.resources || [],
        instructorActions: act.instructorActions || [],
        studentActions: act.studentActions || [],
      }));

      return {
        objectives: parsed.objectives,
        activities,
        pedagogicalGuidance: parsed.pedagogicalGuidance,
        pacingSuggestions: parsed.pacingSuggestions,
        adaptationOptions: parsed.adaptationOptions,
        commonMisconceptions: parsed.commonMisconceptions,
        discussionPrompts: parsed.discussionPrompts,
        topicCoverage: parsed.topicCoverage,
        independentActivity: parsed.independentActivity,
        groundedIn: {
          sourceIds: sources.map((s) => s.sourceId || s.citation),
          bookPassages: passages.length,
          ...(passages.length ? {} : { passageNote: passageNote || 'No textbook passages found.' }),
          at: new Date(),
        },
      };
    } catch (error) {
      // An unusable API key is not a per-lesson hiccup, it is an outage: every remaining lesson
      // will fail the same way, and degrading each one to a template would quietly replace a
      // finished module with husks. That is exactly what happened on 21 Sep 2026 — the key stopped
      // working, 17 modules regenerated in 45 seconds each, and all 510 lessons saved empty while
      // the queue reported 100% and zero failures. Fail the lesson so the module fails, the job
      // retries, and the existing plan is left alone.
      if (isAiUnavailable(error)) {
        loggingService.error(
          '🛑 OpenAI is unavailable — failing the module rather than saving a degraded plan',
          {
            error: error instanceof Error ? error.message : String(error),
            moduleCode: module.moduleCode,
            lessonNumber: block.lessonNumber,
          }
        );
        throw error;
      }

      loggingService.error('❌ Failed to generate AI-enhanced content, using fallback', {
        error: error instanceof Error ? error.message : String(error),
        moduleCode: module.moduleCode,
        lessonNumber: block.lessonNumber,
        bloomLevel: block.bloomLevel,
        duration: block.duration,
        stack: error instanceof Error ? error.stack : undefined,
        errorName: error instanceof Error ? error.name : 'Unknown',
      });

      loggingService.warn('⚠️  Using fallback generation methods', {
        moduleCode: module.moduleCode,
        lessonNumber: block.lessonNumber,
      });

      // Return empty object to use fallback methods
      return {
        objectives: [],
        activities: [],
        pedagogicalGuidance: '',
        pacingSuggestions: '',
        adaptationOptions: [],
        commonMisconceptions: [],
        discussionPrompts: [],
      };
    }
  }

  /**
   * Textbook passages for the lesson: first from the programme's knowledge library (the chapters
   * Step 5 chose, read by book and section), then, failing that, from textbooks ingested for the
   * workflow under Step 5.5. Never throws: a lesson is still written without them, and says why.
   */
  private async bookPassagesFor(
    workflowId: string | undefined,
    mloIds: string[],
    lesson: { citedSourceIds: string[]; topicSources: any[]; moduleId?: string; focus: string }
  ): Promise<{ passages: BookPassage[]; note?: string }> {
    if (!workflowId) {
      return { passages: [], note: 'The lesson has no programme to read textbooks for.' };
    }
    let note: string | undefined;
    try {
      const { libraryFor } = await import('../knowledge/programmeLibrary');
      const { libraryPassagesFor, librarySourcesForLesson } = await import(
        '../knowledge/lessonPassages'
      );
      const found = await libraryPassagesFor(
        await libraryFor(workflowId),
        librarySourcesForLesson(
          lesson.topicSources,
          lesson.citedSourceIds,
          mloIds,
          lesson.moduleId
        ),
        lesson.focus
      );
      if (found.passages.length) return { passages: found.passages };
      note = found.note;
    } catch (error) {
      note = `The textbook library could not be read: ${error instanceof Error ? error.message : String(error)}`;
      loggingService.warn('Library passages could not be read for a lesson', { workflowId, note });
    }
    try {
      const { getWorkflowBookGrounding } = await import('./bookGroundingService');
      const nodes = await getWorkflowBookGrounding(workflowId, mloIds, 3);
      return {
        passages: nodes.map((n: any) => ({
          source: String(n.source || 'textbook'),
          content: String(n.content || ''),
        })),
        note,
      };
    } catch {
      return { passages: [], note };
    }
  }

  /**
   * Build comprehensive context summary from all 9 workflow steps
   *
   * @param block - Lesson block
   * @param module - Module data
   * @param context - Full workflow context
   * @returns Formatted context summary string
   */
  private buildContextSummary(
    block: LessonBlock,
    module: ModuleData,
    context: WorkflowContext
  ): string {
    const parts: string[] = [];

    // Step 1: Program Foundation
    parts.push(`PROGRAM: ${context.programTitle}`);
    parts.push(`Academic Level: ${context.academicLevel}`);
    parts.push(`Delivery Mode: ${context.deliveryMode}`);
    parts.push(`Program Description: ${context.programDescription}`);

    // Step 2: KSC Framework (relevant competencies)
    if (block.assignedMLOs.length > 0) {
      const competencyLinks = block.assignedMLOs.flatMap((mlo) => mlo.competencyLinks || []);
      if (competencyLinks.length > 0) {
        const relevantCompetencies = context.competencyItems
          ?.filter((c: any) => competencyLinks.includes(c.id))
          .map((c: any) => c.statement)
          .slice(0, 3);
        if (relevantCompetencies && relevantCompetencies.length > 0) {
          parts.push(`\nRELEVANT COMPETENCIES: ${relevantCompetencies.join('; ')}`);
        }
      }
    }

    // Step 3: PLOs (linked to this lesson's MLOs)
    const linkedPLOIds = this.getLinkedPLOs(block.assignedMLOs);
    if (linkedPLOIds.length > 0) {
      const relevantPLOs = context.programLearningOutcomes
        ?.filter((plo: any) => linkedPLOIds.includes(plo.id))
        .map((plo: any) => plo.statement)
        .slice(0, 3);
      if (relevantPLOs && relevantPLOs.length > 0) {
        parts.push(`\nLINKED PLOs: ${relevantPLOs.join('; ')}`);
      }
    }

    // Step 4: Module context
    parts.push(`\nMODULE: ${module.moduleCode} - ${module.title}`);
    parts.push(
      `Module Hours: ${module.contactHours} contact, ${module.independentHours} independent`
    );
    if (module.prerequisites && module.prerequisites.length > 0) {
      parts.push(`Prerequisites: ${module.prerequisites.join(', ')}`);
    }

    // Steps 5-6: the lesson's readings are given in full, in the SOURCES block (lessonSources).

    // Step 7: Assessment context
    if (context.formativeAssessments && context.formativeAssessments.length > 0) {
      const moduleAssessments = context.formativeAssessments.filter(
        (a: any) => a.moduleId === module.id
      );
      if (moduleAssessments.length > 0) {
        parts.push(
          `\nASSESSMENTS: ${moduleAssessments.length} formative assessments available for this module`
        );
      }
    }

    // Step 8: Case studies
    if (context.caseStudies && context.caseStudies.length > 0) {
      const moduleCases = context.caseStudies.filter((cs: any) =>
        cs.moduleIds?.includes(module.id)
      );
      if (moduleCases.length > 0) {
        parts.push(`\nCASE STUDIES: ${moduleCases.length} case studies available`);
        const caseTitle = moduleCases[0]?.title;
        if (caseTitle) {
          parts.push(`Example: "${caseTitle}"`);
        }
      }
    }

    // Step 9: Glossary terms (relevant to MLOs)
    if (context.glossaryEntries && context.glossaryEntries.length > 0) {
      const mloStatements = block.assignedMLOs.map((mlo) => mlo.statement.toLowerCase()).join(' ');
      const relevantTerms = context.glossaryEntries
        .filter((entry: any) => mloStatements.includes(entry.term.toLowerCase()))
        .slice(0, 5)
        .map((entry: any) => entry.term);
      if (relevantTerms.length > 0) {
        parts.push(`\nKEY TERMS: ${relevantTerms.join(', ')}`);
      }
    }

    return parts.join('\n');
  }

  /**
   * Title a lesson from the topic it actually covers, falling back to its MLOs.
   *
   * Every lesson in a module is assigned 1-2 of that module's MLOs, so an
   * MLO-derived title repeats for every lesson sharing an MLO — a module with
   * three MLOs and seventeen lessons ends up with three distinct titles. The
   * per-lesson topic the generator produces is unique, so prefer it, and never
   * hand back a title this module has already used.
   *
   * @param block - Lesson block with duration and MLOs
   * @param module - Module data
   * @param aiTopic - The lesson's own generated topic, when available
   * @param priorLessons - Lessons already generated for this module
   */
  private generateLessonTitle(
    block: LessonBlock,
    module: ModuleData,
    aiTopic?: string,
    priorLessons: LessonPlan[] = []
  ): string {
    const used = new Set(priorLessons.map((l) => l.lessonTitle));
    const fromTopic = this.titleFromTopic(aiTopic);
    const candidates = [
      fromTopic,
      // The lesson's own topic again, numbered, before any outcome-derived title: a repeated
      // topic used to become "The structure and functions of healthcare systems with an... (9)".
      fromTopic && numberedTitle(fromTopic, used),
      this.titleFromMLO(block, module),
      `${this.titleFromMLO(block, module)} (${block.lessonNumber})`,
    ].filter((t): t is string => Boolean(t));

    return candidates.find((t) => !used.has(t)) ?? candidates[candidates.length - 1];
  }

  /** Condense a generated topic sentence into a readable lesson title. */
  private titleFromTopic(topic?: string): string | null {
    const cleaned = (topic || '').trim().replace(/[.\s]+$/, '');
    if (cleaned.length < 8) return null;
    const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
    if (cleaned.length <= TITLE_MAX_LENGTH) return capitalise(cleaned);

    const head = cleaned.slice(0, TITLE_MAX_LENGTH);
    const atWord = head.slice(0, head.lastIndexOf(' '));
    const boundary = Math.max(
      head.lastIndexOf(', '),
      head.lastIndexOf('; '),
      head.lastIndexOf(': ')
    );
    // Break on a clause only when it costs little, or a list gets cut mid-item.
    const atClause = boundary > 0 ? head.slice(0, boundary) : '';
    let trimmed = atClause.length >= atWord.length * 0.8 ? atClause : atWord;

    // Never leave an unclosed bracket behind.
    const opened = (trimmed.match(/\(/g) || []).length;
    const closed = (trimmed.match(/\)/g) || []).length;
    if (opened > closed) trimmed = trimmed.slice(0, trimmed.lastIndexOf('('));

    let previous: string;
    do {
      previous = trimmed;
      trimmed = trimmed.replace(/[,;:\s]+$/, '').replace(DANGLING_WORD, '');
    } while (trimmed !== previous);
    return capitalise(trimmed);
  }

  /** Legacy fallback: strip the Bloom verb off the first MLO statement. */
  private titleFromMLO(block: LessonBlock, module: ModuleData): string {
    if (block.assignedMLOs.length === 0) {
      return `${module.title} - Lesson ${block.lessonNumber}`;
    }

    const statement = block.assignedMLOs[0].statement;
    const verbPatterns =
      /^(understand|explain|analyse|analyze|apply|evaluate|create|demonstrate|identify|describe|compare|assess)/i;
    const cleanedStatement = statement.replace(verbPatterns, '').trim();

    const title = cleanedStatement.charAt(0).toUpperCase() + cleanedStatement.slice(1);
    return title.length > 60 ? title.substring(0, 57) + '...' : title;
  }

  /**
   * Generate activity sequence for a lesson
   */
  private generateActivitySequence(
    block: LessonBlock,
    module: ModuleData,
    context: WorkflowContext
  ): LessonActivity[] {
    const activities: LessonActivity[] = [];
    let remainingTime = block.duration;
    let sequenceOrder = 1;

    // Opening activity (5-10 min)
    const openingDuration = Math.min(10, Math.floor(remainingTime * 0.1));
    activities.push({
      activityId: `${module.moduleCode}-L${block.lessonNumber}-A${sequenceOrder}`,
      sequenceOrder: sequenceOrder++,
      type: 'mini_lecture',
      title: 'Introduction and Learning Objectives',
      description: 'Review lesson objectives and connect to previous learning',
      duration: openingDuration,
      teachingMethod: 'direct instruction',
      resources: ['PPT slides'],
      instructorActions: ['Present objectives', 'Recap previous lesson', 'Set context'],
      studentActions: ['Listen', 'Ask clarifying questions'],
    });
    remainingTime -= openingDuration;

    // Main content activities (60-70% of remaining time)
    const mainContentTime = Math.floor(remainingTime * 0.65);
    const numMainActivities = Math.max(1, Math.floor(mainContentTime / 30));
    const timePerActivity = Math.floor(mainContentTime / numMainActivities);
    // `timePerActivity` is floored, so N activities can account for less than `mainContentTime`
    // while the full amount is still deducted below — a 180-minute lesson lost 2 minutes that
    // never appeared in any activity. Give the remainder to the first activity so the sequence
    // always adds up to the lesson's length.
    const mainContentRemainder = mainContentTime - timePerActivity * numMainActivities;

    for (let i = 0; i < numMainActivities; i++) {
      const activityType = this.selectActivityType(block.bloomLevel, i, context.deliveryMode);
      activities.push({
        activityId: `${module.moduleCode}-L${block.lessonNumber}-A${sequenceOrder}`,
        sequenceOrder: sequenceOrder++,
        type: activityType,
        title: `Core Content ${i + 1}`,
        description: this.getActivityDescription(activityType, block.assignedMLOs),
        duration: timePerActivity + (i === 0 ? mainContentRemainder : 0),
        teachingMethod: this.getTeachingMethod(activityType, context.deliveryMode),
        resources: this.getActivityResources(activityType),
        instructorActions: this.getInstructorActions(activityType),
        studentActions: this.getStudentActions(activityType),
      });
    }
    remainingTime -= mainContentTime;

    // Practice/Application activity (20-25% of remaining time)
    const practiceTime = Math.floor(remainingTime * 0.7);
    if (practiceTime >= 10) {
      activities.push({
        activityId: `${module.moduleCode}-L${block.lessonNumber}-A${sequenceOrder}`,
        sequenceOrder: sequenceOrder++,
        type: 'practice',
        title: 'Application Exercise',
        description: 'Apply concepts through guided practice',
        duration: practiceTime,
        teachingMethod: 'guided practice',
        resources: ['Worksheet', 'Case materials'],
        instructorActions: ['Facilitate', 'Provide feedback', 'Monitor progress'],
        studentActions: ['Complete exercise', 'Collaborate with peers', 'Ask questions'],
      });
      remainingTime -= practiceTime;
    }

    // Closing activity (remaining time)
    if (remainingTime >= 5) {
      activities.push({
        activityId: `${module.moduleCode}-L${block.lessonNumber}-A${sequenceOrder}`,
        sequenceOrder: sequenceOrder++,
        type: 'discussion',
        title: 'Summary and Reflection',
        description: 'Recap key points and preview next lesson',
        duration: remainingTime,
        teachingMethod: 'discussion',
        resources: ['PPT summary slide'],
        instructorActions: ['Summarize key points', 'Answer questions', 'Preview next lesson'],
        studentActions: ['Reflect on learning', 'Ask questions', 'Note key takeaways'],
      });
    }

    return activities;
  }

  /**
   * Select appropriate activity type based on Bloom level and delivery mode
   */
  private selectActivityType(
    bloomLevel: string,
    activityIndex: number,
    deliveryMode: string
  ): LessonActivity['type'] {
    const level = getBloomLevelOrder(bloomLevel);

    // Lower Bloom levels: more lecture and demonstration
    if (level <= 2) {
      return activityIndex === 0 ? 'mini_lecture' : 'demonstration';
    }

    // Middle Bloom levels: mix of discussion and practice
    if (level <= 4) {
      return activityIndex === 0 ? 'discussion' : 'practice';
    }

    // Higher Bloom levels: case analysis and group work
    return activityIndex === 0 ? 'case_analysis' : 'group_work';
  }

  /**
   * Get teaching method based on activity type and delivery mode
   *
   * Requirement 2.3: Map delivery modes to appropriate teaching methods
   *
   * @param type - Activity type
   * @param deliveryMode - Delivery mode (online self-study, online facilitated, hybrid, in-person)
   * @returns Teaching method appropriate for the delivery mode
   */
  private getTeachingMethod(type: LessonActivity['type'], deliveryMode: string): string {
    const normalizedMode = deliveryMode.toLowerCase();

    // Base methods for each activity type
    const baseMethods: Record<LessonActivity['type'], string> = {
      mini_lecture: 'direct instruction',
      discussion: 'facilitated discussion',
      demonstration: 'modeling',
      practice: 'guided practice',
      role_play: 'experiential learning',
      case_analysis: 'problem-based learning',
      group_work: 'collaborative learning',
      assessment: 'formative assessment',
      break: 'n/a',
      ai_activity:
        'AI-augmented inquiry: students use a generative AI tool to draft, critique, or extend ideas, then evaluate the output against course concepts',
    };

    // Delivery mode adaptations
    if (normalizedMode.includes('online') && normalizedMode.includes('self')) {
      // Online self-study: asynchronous, independent methods
      const selfStudyMethods: Partial<Record<LessonActivity['type'], string>> = {
        mini_lecture: 'video-based instruction with pause points',
        discussion: 'asynchronous forum discussion',
        demonstration: 'recorded demonstration with replay capability',
        practice: 'self-paced practice with automated feedback',
        role_play: 'scenario-based simulation',
        case_analysis: 'guided case analysis with scaffolding',
        group_work: 'peer review and asynchronous collaboration',
        assessment: 'self-assessment with immediate feedback',
      };
      return selfStudyMethods[type] || baseMethods[type];
    }

    if (normalizedMode.includes('online') && normalizedMode.includes('facilitated')) {
      // Online facilitated: synchronous virtual methods
      const onlineFacilitatedMethods: Partial<Record<LessonActivity['type'], string>> = {
        mini_lecture: 'live virtual presentation with Q&A',
        discussion: 'facilitated online discussion with breakout rooms',
        demonstration: 'live screen-share demonstration',
        practice: 'guided practice with virtual support',
        role_play: 'virtual role-play with assigned roles',
        case_analysis: 'collaborative online case analysis',
        group_work: 'breakout room collaborative activities',
        assessment: 'live polling and formative checks',
      };
      return onlineFacilitatedMethods[type] || baseMethods[type];
    }

    if (normalizedMode.includes('hybrid') || normalizedMode.includes('blended')) {
      // Hybrid: mix of online and in-person methods
      const hybridMethods: Partial<Record<LessonActivity['type'], string>> = {
        mini_lecture: 'flipped classroom with pre-recorded content',
        discussion: 'hybrid discussion (in-person + virtual participants)',
        demonstration: 'live demonstration with recording for review',
        practice: 'blended practice (online prep + in-person application)',
        role_play: 'in-person role-play with virtual observers',
        case_analysis: 'collaborative case analysis (online prep + in-person discussion)',
        group_work: 'flexible grouping (in-person and virtual)',
        assessment: 'blended assessment (online quizzes + in-person checks)',
      };
      return hybridMethods[type] || baseMethods[type];
    }

    // In-person: traditional face-to-face methods
    const inPersonMethods: Partial<Record<LessonActivity['type'], string>> = {
      mini_lecture: 'interactive lecture with think-pair-share',
      discussion: 'Socratic dialogue and class discussion',
      demonstration: 'live demonstration with student participation',
      practice: 'hands-on practice with instructor support',
      role_play: 'immersive role-play with peer feedback',
      case_analysis: 'case method teaching with full class discussion',
      group_work: 'small group collaborative activities',
      assessment: 'in-class formative assessment with immediate feedback',
    };
    return inPersonMethods[type] || baseMethods[type];
  }

  /**
   * Get activity description based on type and MLOs
   */
  private getActivityDescription(type: LessonActivity['type'], mlos: MLO[]): string {
    const mloFocus = mlos.length > 0 ? mlos[0].statement : 'key concepts';
    const descriptions: Record<LessonActivity['type'], string> = {
      mini_lecture: `Instructor-led presentation covering ${mloFocus}`,
      discussion: `Facilitated discussion exploring ${mloFocus}`,
      demonstration: `Practical demonstration of ${mloFocus}`,
      practice: `Hands-on practice applying ${mloFocus}`,
      role_play: `Role-play scenario related to ${mloFocus}`,
      case_analysis: `Case study analysis focusing on ${mloFocus}`,
      group_work: `Collaborative group activity on ${mloFocus}`,
      assessment: `Formative assessment checking understanding of ${mloFocus}`,
      ai_activity: `Supervised use of an AI tool to explore ${mloFocus}, with the output checked against the source material`,
      break: 'Short break for refreshment',
    };
    return descriptions[type] || `Activity focusing on ${mloFocus}`;
  }

  private getActivityResources(type: LessonActivity['type']): string[] {
    const resources: Record<LessonActivity['type'], string[]> = {
      mini_lecture: ['PPT slides', 'Whiteboard'],
      discussion: ['Discussion prompts', 'Flip chart'],
      demonstration: ['Demo materials', 'Screen share'],
      practice: ['Worksheet', 'Practice problems'],
      role_play: ['Role cards', 'Scenario brief'],
      case_analysis: ['Case study document', 'Analysis framework'],
      group_work: ['Group activity sheet', 'Collaboration tools'],
      assessment: ['Quiz questions', 'Response system'],
      ai_activity: ['AI platform access', 'Prompt sheet', 'Output verification checklist'],
      break: [],
    };
    return resources[type] || [];
  }

  private getInstructorActions(type: LessonActivity['type']): string[] {
    const actions: Record<LessonActivity['type'], string[]> = {
      mini_lecture: ['Present content', 'Check understanding', 'Answer questions'],
      discussion: ['Pose questions', 'Facilitate dialogue', 'Summarize points'],
      demonstration: ['Model process', 'Explain steps', 'Highlight key points'],
      practice: ['Monitor progress', 'Provide feedback', 'Assist as needed'],
      role_play: ['Set up scenario', 'Observe', 'Debrief'],
      case_analysis: ['Introduce case', 'Guide analysis', 'Facilitate discussion'],
      group_work: ['Form groups', 'Circulate', 'Support collaboration'],
      assessment: ['Administer assessment', 'Review answers', 'Provide feedback'],
      ai_activity: ['Brief the tool and the task', 'Circulate', 'Challenge unverified output'],
      break: ['Monitor time'],
    };
    return actions[type] || [];
  }

  private getStudentActions(type: LessonActivity['type']): string[] {
    const actions: Record<LessonActivity['type'], string[]> = {
      mini_lecture: ['Listen actively', 'Take notes', 'Ask questions'],
      discussion: ['Participate', 'Share perspectives', 'Listen to peers'],
      demonstration: ['Observe', 'Take notes', 'Ask clarifying questions'],
      practice: ['Complete exercises', 'Apply concepts', 'Seek feedback'],
      role_play: ['Assume role', 'Engage in scenario', 'Reflect on experience'],
      case_analysis: ['Read case', 'Analyze situation', 'Propose solutions'],
      group_work: ['Collaborate', 'Contribute ideas', 'Complete group task'],
      assessment: ['Complete assessment', 'Review feedback', 'Identify gaps'],
      ai_activity: [
        'Prompt the tool',
        'Verify the output against the reading',
        'Record what changed',
      ],
      break: ['Rest', 'Refresh'],
    };
    return actions[type] || [];
  }

  // ==========================================================================
  // HELPER METHODS
  // ==========================================================================

  /**
   * Generate materials list for a lesson
   *
   * Requirement 2.4: List required materials including reading references from Steps 5-6
   * and case files from Step 8
   *
   * @param block - Lesson block with MLOs
   * @param module - Module data
   * @param context - Full workflow context
   * @returns Materials object with PPT ref, case files, and reading references
   */
  private generateMaterialsList(
    block: LessonBlock,
    module: ModuleData,
    context: WorkflowContext
  ): LessonPlan['materials'] {
    // Get reading references from Steps 5-6
    const readingReferences = this.getReadingReferences(block.assignedMLOs, context);

    // Get case files from Step 8
    const caseFiles = this.getCaseFilesForLesson(block.assignedMLOs, module.id, context);

    // Generate PPT deck reference placeholder
    const lessonId = `${module.moduleCode}-L${block.lessonNumber}`;
    const pptDeckRef = `${lessonId}-PPT`;

    return {
      pptDeckRef,
      caseFiles,
      readingReferences,
    };
  }

  /**
   * Get case files relevant to this lesson's MLOs
   *
   * @param mlos - Lesson's assigned MLOs
   * @param moduleId - Module ID
   * @param context - Workflow context
   * @returns Array of case file IDs
   */
  private getCaseFilesForLesson(mlos: MLO[], moduleId: string, context: WorkflowContext): string[] {
    if (!context.caseStudies || context.caseStudies.length === 0) {
      return [];
    }

    const mloIds = mlos.map((m) => m.id);
    const caseFiles: string[] = [];

    // Filter case studies for this module
    const moduleCaseStudies = context.caseStudies.filter(
      (cs: any) =>
        cs.moduleIds?.includes(moduleId) ||
        cs.linkedModules?.includes(moduleId) ||
        cs.moduleId === moduleId
    );

    // Find case studies that align with this lesson's MLOs
    for (const caseStudy of moduleCaseStudies) {
      const csMloIds = caseStudy.mloIds || caseStudy.linkedMLOs || [];
      const hasMatchingMLO = csMloIds.some((id: string) => mloIds.includes(id));

      if (hasMatchingMLO) {
        caseFiles.push(caseStudy.id);
      }
    }

    // De-duplicate: a case study linked to several of the lesson's MLOs (or
    // listed under multiple module ids) would otherwise repeat its id, e.g.
    // "case-mod1-1, case-mod1-2, case-mod1-1".
    return Array.from(new Set(caseFiles));
  }

  private getReadingReferences(mlos: MLO[], context: WorkflowContext): ReadingReference[] {
    const references: ReadingReference[] = [];
    // A reading linked to several of the lesson's MLOs (or repeated across
    // module reading lists) must only appear once. Dedupe by sourceId, falling
    // back to the citation text when no sourceId is present.
    const seen = new Set<string>();

    for (const moduleReadings of context.moduleReadingLists) {
      const coreReadings = moduleReadings.coreReadings || [];
      for (const reading of coreReadings) {
        // Check if reading is relevant to any of the lesson's MLOs
        const mloIds = mlos.map((m) => m.id);
        const readingMloIds =
          reading.mloIds || (reading as { linkedMLOs?: string[] }).linkedMLOs || [];
        const isRelevant = readingMloIds.some((id: string) => mloIds.includes(id));

        const key = reading.sourceId || reading.citation;
        if (isRelevant && key && !seen.has(key)) {
          seen.add(key);
          references.push({
            sourceId: reading.sourceId,
            citation: reading.citation,
            estimatedMinutes: reading.estimatedMinutes || 30,
          });
        }
      }
    }

    return references.slice(0, 5); // Limit to 5 references per lesson
  }

  private getLinkedPLOs(mlos: MLO[]): string[] {
    const ploSet = new Set<string>();
    for (const mlo of mlos) {
      for (const plo of mlo.linkedPLOs || []) {
        ploSet.add(plo);
      }
    }
    return Array.from(ploSet);
  }

  private generatePedagogicalGuidance(block: LessonBlock, context: WorkflowContext): string {
    const level = getBloomLevelOrder(block.bloomLevel);

    if (level <= 2) {
      return 'Focus on building foundational understanding. Use clear explanations, examples, and visual aids. Check for comprehension frequently.';
    } else if (level <= 4) {
      return 'Encourage application and analysis. Use case studies and problem-solving activities. Facilitate peer discussion and collaborative learning.';
    } else {
      return 'Challenge learners to evaluate and create. Use complex scenarios requiring critical thinking. Encourage independent analysis and synthesis of ideas.';
    }
  }

  private generatePacingSuggestions(duration: number, activities: LessonActivity[]): string {
    const activityCount = activities.length;
    const avgActivityTime = Math.round(duration / activityCount);

    return (
      `Total lesson time: ${duration} minutes. Average ${avgActivityTime} minutes per activity. ` +
      `Build in 2-3 minute transitions between activities. ` +
      `Monitor engagement and adjust pacing as needed.`
    );
  }

  private generateAdaptationOptions(deliveryMode: string): string[] {
    const baseOptions = [
      'Extend discussion time if learners are highly engaged',
      'Provide additional examples for struggling learners',
      'Offer extension activities for advanced learners',
    ];

    if (deliveryMode.includes('online')) {
      return [
        ...baseOptions,
        'Use breakout rooms for small group discussions',
        'Incorporate polling for engagement checks',
        'Record key segments for asynchronous review',
      ];
    }

    return [
      ...baseOptions,
      'Use think-pair-share for discussions',
      'Incorporate movement activities for energy',
      'Use physical manipulatives where appropriate',
    ];
  }

  private generateDiscussionPrompts(mlos: MLO[]): string[] {
    return mlos.map(
      (mlo) => `How does ${mlo.statement.toLowerCase()} apply to your professional context?`
    );
  }

  /**
   * Generate independent study assignments for a lesson
   *
   * Requirement 2.6: Include Core readings with estimated effort, Supplementary readings,
   * and calculate total independent study time
   *
   * @param mlos - Lesson's assigned MLOs
   * @param context - Workflow context
   * @returns Independent study object with core/supplementary readings and estimated effort
   */
  private generateIndependentStudy(
    mlos: MLO[],
    context: WorkflowContext,
    lessonNumber = 1
  ): LessonPlan['independentStudy'] {
    const coreReadings: ReadingAssignment[] = [];
    const supplementaryReadings: ReadingAssignment[] = [];
    // Each reading must appear once per category — a reading linked to several
    // of the lesson's MLOs (or repeated across reading lists) was otherwise
    // duplicated, inflating the "Independent Study (X minutes)" total.
    const seenCore = new Set<string>();
    const seenSupp = new Set<string>();

    const mloIds = mlos.map((m) => m.id);

    // Extract readings from Step 6 (Reading Lists)
    for (const moduleReadings of context.moduleReadingLists) {
      // Add core readings aligned with this lesson's MLOs
      for (const reading of moduleReadings.coreReadings || []) {
        const readingMloIds =
          reading.mloIds || (reading as { linkedMLOs?: string[] }).linkedMLOs || [];
        const key = reading.sourceId || reading.citation;
        if (readingMloIds.some((id: string) => mloIds.includes(id)) && key && !seenCore.has(key)) {
          seenCore.add(key);
          coreReadings.push({
            sourceId: reading.sourceId,
            citation: reading.citation,
            estimatedMinutes: reading.estimatedMinutes || 30,
            // What Step 6 recorded, or nothing: never an assumed "intermediate".
            complexityLevel: reading.complexityLevel || (reading as any).complexity,
          });
        }
      }

      // Add supplementary readings aligned with this lesson's MLOs
      for (const reading of moduleReadings.supplementaryReadings || []) {
        const readingMloIds =
          reading.mloIds || (reading as { linkedMLOs?: string[] }).linkedMLOs || [];
        const key = reading.sourceId || reading.citation;
        if (readingMloIds.some((id: string) => mloIds.includes(id)) && key && !seenSupp.has(key)) {
          seenSupp.add(key);
          supplementaryReadings.push({
            sourceId: reading.sourceId,
            citation: reading.citation,
            estimatedMinutes: reading.estimatedMinutes || 20,
            // What Step 6 recorded, or nothing: never an assumed "intermediate".
            complexityLevel: reading.complexityLevel || (reading as any).complexity,
          });
        }
      }
    }

    // Vary the readings per lesson so lessons that share MLOs don't all render
    // the identical Independent Study block. Rotate the relevant set by the
    // lesson position; with <=3 relevant readings every lesson necessarily shows
    // the same few (there simply aren't more to spread).
    const rotate = <T>(arr: T[], by: number): T[] =>
      arr.length ? [...arr.slice(by % arr.length), ...arr.slice(0, by % arr.length)] : arr;
    const offset = Math.max(0, lessonNumber - 1);
    const limitedCoreReadings = rotate(coreReadings, offset).slice(0, 3);
    const limitedSupplementaryReadings = rotate(supplementaryReadings, offset).slice(0, 3);

    const totalEffort = limitedCoreReadings.reduce((sum, r) => sum + r.estimatedMinutes, 0);

    return {
      coreReadings: limitedCoreReadings,
      supplementaryReadings: limitedSupplementaryReadings,
      estimatedEffort: totalEffort,
    };
  }

  // ==========================================================================
  // CASE STUDY INTEGRATION
  // ==========================================================================

  /**
   * Integrate case studies into lessons based on MLO alignment
   *
   * Requirements:
   * - 3.1: Match case studies to lessons by MLO alignment
   * - 3.2: Consider difficulty progression for placement
   * - 3.4: Handle multi-module case studies (first vs subsequent appearance)
   *
   * @param lessons - Array of lesson plans to integrate case studies into
   * @param caseStudies - All case studies from Step 8
   * @param moduleId - Current module ID
   * @returns Lessons with integrated case studies
   */
  integrateCaseStudies(lessons: LessonPlan[], caseStudies: any[], moduleId: string): LessonPlan[] {
    // Filter case studies for this module
    // Case studies from Step 8 are stored with `linkedModules` (LLM output),
    // older data uses `moduleIds`/`moduleId` — accept all so the count and the
    // per-lesson case activity aren't silently dropped.
    const moduleCaseStudies = caseStudies.filter(
      (cs) =>
        cs.moduleIds?.includes(moduleId) ||
        cs.linkedModules?.includes(moduleId) ||
        cs.moduleId === moduleId
    );

    if (moduleCaseStudies.length === 0) {
      return lessons;
    }

    // Track which case studies have been used globally (across all modules)
    const globalUsedCaseStudies = new Map<string, string>(); // caseId -> first moduleId

    // Sort case studies by difficulty level for proper progression
    const sortedCaseStudies = this.sortCaseStudiesByDifficulty(moduleCaseStudies);

    // Create a copy of lessons to modify
    const updatedLessons = [...lessons];

    // Track which case studies have been assigned in this module
    const moduleUsedCaseStudies = new Set<string>();

    // Iterate through lessons and assign case studies based on MLO alignment and difficulty
    for (let i = 0; i < updatedLessons.length; i++) {
      const lesson = updatedLessons[i];

      // Find the best matching case study for this lesson
      const matchingCase = this.findBestMatchingCaseStudy(
        lesson,
        sortedCaseStudies,
        moduleUsedCaseStudies,
        i,
        updatedLessons.length
      );

      if (!matchingCase) {
        continue;
      }

      // Mark case study as used in this module
      moduleUsedCaseStudies.add(matchingCase.id);

      // Determine if this is the first appearance of the case study
      const isFirstAppearance = !globalUsedCaseStudies.has(matchingCase.id);
      const previousAppearanceRef = isFirstAppearance
        ? undefined
        : globalUsedCaseStudies.get(matchingCase.id);

      // Track this appearance
      if (isFirstAppearance) {
        globalUsedCaseStudies.set(matchingCase.id, moduleId);
      }

      // Create case study activity
      const caseActivity = this.createCaseStudyActivity(
        matchingCase,
        lesson,
        isFirstAppearance,
        previousAppearanceRef
      );

      // Update lesson with case study
      updatedLessons[i] = {
        ...lesson,
        caseStudyActivity: caseActivity,
        materials: {
          ...lesson.materials,
          caseFiles: [...lesson.materials.caseFiles, matchingCase.id],
        },
      };
    }

    return updatedLessons;
  }

  /**
   * Sort case studies by difficulty level for proper progression
   *
   * Requirement 3.2: Consider difficulty progression for placement
   *
   * @param caseStudies - Case studies to sort
   * @returns Sorted case studies (foundational first, complex later)
   */
  private sortCaseStudiesByDifficulty(caseStudies: any[]): any[] {
    const difficultyOrder: Record<string, number> = {
      foundational: 1,
      basic: 1,
      intermediate: 2,
      moderate: 2,
      advanced: 3,
      complex: 3,
      expert: 4,
    };

    return [...caseStudies].sort((a, b) => {
      const diffA = difficultyOrder[a.difficulty?.toLowerCase()] || 2;
      const diffB = difficultyOrder[b.difficulty?.toLowerCase()] || 2;
      return diffA - diffB;
    });
  }

  /**
   * Find the best matching case study for a lesson
   *
   * Requirement 3.1: Match case studies to lessons by MLO alignment
   * Requirement 3.2: Consider difficulty progression for placement
   *
   * @param lesson - Lesson to find case study for
   * @param sortedCaseStudies - Case studies sorted by difficulty
   * @param usedCaseStudies - Set of already used case study IDs
   * @param lessonIndex - Index of current lesson
   * @param totalLessons - Total number of lessons
   * @returns Best matching case study or undefined
   */
  private findBestMatchingCaseStudy(
    lesson: LessonPlan,
    sortedCaseStudies: any[],
    usedCaseStudies: Set<string>,
    lessonIndex: number,
    totalLessons: number
  ): any | undefined {
    // Calculate expected difficulty level for this lesson position
    const progressRatio = totalLessons > 1 ? lessonIndex / (totalLessons - 1) : 0;
    const expectedDifficultyLevel = Math.floor(progressRatio * 3) + 1; // 1-4 scale

    // Find case studies that match this lesson's MLOs
    const matchingCases = sortedCaseStudies.filter((cs) => {
      // Skip if already used
      if (usedCaseStudies.has(cs.id)) return false;

      // Check MLO alignment
      const csMloIds = cs.mloIds || cs.linkedMLOs || [];
      const hasMLOMatch = lesson.linkedMLOs.some((mloId) => csMloIds.includes(mloId));

      return hasMLOMatch;
    });

    if (matchingCases.length === 0) {
      return undefined;
    }

    // If only one match, return it
    if (matchingCases.length === 1) {
      return matchingCases[0];
    }

    // Find the case study with difficulty closest to expected level
    const difficultyOrder: Record<string, number> = {
      foundational: 1,
      basic: 1,
      intermediate: 2,
      moderate: 2,
      advanced: 3,
      complex: 3,
      expert: 4,
    };

    let bestCase = matchingCases[0];
    let bestDiffDelta = Math.abs(
      (difficultyOrder[bestCase.difficulty?.toLowerCase()] || 2) - expectedDifficultyLevel
    );

    for (const cs of matchingCases.slice(1)) {
      const csDifficulty = difficultyOrder[cs.difficulty?.toLowerCase()] || 2;
      const diffDelta = Math.abs(csDifficulty - expectedDifficultyLevel);

      if (diffDelta < bestDiffDelta) {
        bestCase = cs;
        bestDiffDelta = diffDelta;
      }
    }

    return bestCase;
  }

  /**
   * Create a case study activity for a lesson
   *
   * Requirement 3.4: Handle multi-module case studies (first vs subsequent appearance)
   * Requirement 3.5: Include activity type, duration, learning purpose, instructor instructions,
   *                   student expectations, and assessment hooks
   *
   * @param caseStudy - Case study data from Step 8
   * @param lesson - Lesson plan to integrate into
   * @param isFirstAppearance - Whether this is the first time the case appears
   * @param previousAppearanceRef - Reference to previous module if not first appearance
   * @returns CaseStudyActivity object
   */
  private createCaseStudyActivity(
    caseStudy: any,
    lesson: LessonPlan,
    isFirstAppearance: boolean,
    previousAppearanceRef?: string
  ): CaseStudyActivity {
    // Determine activity type based on case study properties
    const activityType = this.determineCaseActivityType(caseStudy);

    // Calculate duration based on case complexity and activity type
    const duration = this.calculateCaseDuration(caseStudy, activityType);

    // Generate learning purpose
    const learningPurpose = isFirstAppearance
      ? `Apply ${lesson.linkedMLOs.length > 1 ? 'concepts' : 'concept'} to real-world scenario: ${caseStudy.title}`
      : `Continue analysis of ${caseStudy.title} with focus on ${lesson.linkedMLOs.length > 1 ? 'new concepts' : 'new concept'}`;

    // Generate instructor instructions
    const instructorInstructions = this.generateInstructorInstructions(
      caseStudy,
      isFirstAppearance,
      activityType
    );

    // Generate student output expectations
    const studentOutputExpectations = this.generateStudentExpectations(
      caseStudy,
      activityType,
      isFirstAppearance
    );

    // Extract or generate assessment hooks
    const assessmentHooks = {
      keyFacts: caseStudy.keyFacts || this.extractKeyFacts(caseStudy),
      misconceptions: caseStudy.commonMisconceptions || [],
      decisionPoints: caseStudy.decisionPoints || this.extractDecisionPoints(caseStudy),
    };

    // Generate role-play components if applicable (handled in separate method)
    const rolePlay = caseStudy.isRolePlaySuitable
      ? this.generateRolePlayComponents(caseStudy)
      : undefined;

    return {
      caseStudyId: caseStudy.id,
      caseTitle: caseStudy.title,
      activityType,
      duration,
      learningPurpose,
      linkedMLOs: lesson.linkedMLOs,
      linkedPLOs: lesson.linkedPLOs,
      instructorInstructions,
      studentOutputExpectations,
      assessmentHooks,
      rolePlay,
      isFirstAppearance,
      previousAppearanceRef,
    };
  }

  /**
   * Determine the activity type for a case study
   */
  private determineCaseActivityType(caseStudy: any): CaseStudyActivity['activityType'] {
    // Check if case study has explicit type
    if (caseStudy.activityType) {
      return caseStudy.activityType;
    }

    // Determine based on case properties
    if (caseStudy.hasAssessmentQuestions || caseStudy.isAssessmentReady) {
      return 'assessment_ready';
    }

    if (caseStudy.hasDiscussionPrompts || caseStudy.discussionQuestions?.length > 0) {
      return 'discussion';
    }

    // Default to practice
    return 'practice';
  }

  /**
   * Calculate appropriate duration for a case study activity
   */
  private calculateCaseDuration(
    caseStudy: any,
    activityType: CaseStudyActivity['activityType']
  ): number {
    // Use explicit duration if provided
    if (caseStudy.estimatedDuration) {
      return caseStudy.estimatedDuration;
    }

    // Calculate based on complexity and activity type
    const baselineDuration: Record<CaseStudyActivity['activityType'], number> = {
      practice: 30,
      discussion: 40,
      assessment_ready: 45,
    };

    let duration = baselineDuration[activityType];

    // Adjust for complexity
    const complexity = caseStudy.difficulty?.toLowerCase();
    if (complexity === 'advanced' || complexity === 'complex' || complexity === 'expert') {
      duration += 15;
    } else if (complexity === 'foundational' || complexity === 'basic') {
      duration -= 10;
    }

    // Ensure duration is reasonable (15-60 minutes)
    return Math.max(15, Math.min(60, duration));
  }

  /**
   * Generate instructor instructions for case study activity
   */
  private generateInstructorInstructions(
    caseStudy: any,
    isFirstAppearance: boolean,
    activityType: CaseStudyActivity['activityType']
  ): string {
    const orgName = caseStudy.organizationName || 'the organization';

    if (!isFirstAppearance) {
      return (
        `Continue case study analysis of ${caseStudy.title}. ` +
        `Build on previous discussion and focus on new concepts. ` +
        `Reference earlier findings and encourage deeper analysis.`
      );
    }

    const baseInstructions =
      `Introduce case study: ${caseStudy.title}. ` + `Provide context about ${orgName}. `;

    if (activityType === 'discussion') {
      return (
        baseInstructions +
        `Facilitate group discussion using provided prompts. ` +
        `Encourage diverse perspectives and critical thinking. ` +
        `Guide learners to connect case details to theoretical concepts.`
      );
    }

    if (activityType === 'assessment_ready') {
      return (
        baseInstructions +
        `Have learners analyze the case independently or in small groups. ` +
        `Use assessment questions to evaluate understanding. ` +
        `Provide feedback on analysis quality and decision-making.`
      );
    }

    // Practice
    return (
      baseInstructions +
      `Guide learners through case analysis. ` +
      `Encourage application of concepts to the scenario. ` +
      `Monitor progress and provide support as needed.`
    );
  }

  /**
   * Generate student output expectations for case study activity
   */
  private generateStudentExpectations(
    caseStudy: any,
    activityType: CaseStudyActivity['activityType'],
    isFirstAppearance: boolean
  ): string[] {
    const baseExpectations = [
      'Read and understand the case scenario',
      'Identify key issues and challenges',
    ];

    if (!isFirstAppearance) {
      return [
        'Review previous case analysis',
        'Apply new concepts to the case',
        'Develop deeper insights and recommendations',
        'Connect findings across modules',
      ];
    }

    if (activityType === 'discussion') {
      return [
        ...baseExpectations,
        'Participate actively in discussion',
        'Share perspectives and insights',
        'Listen to and build on peer contributions',
        'Connect case to theoretical concepts',
      ];
    }

    if (activityType === 'assessment_ready') {
      return [
        ...baseExpectations,
        'Complete case analysis independently',
        'Answer assessment questions thoroughly',
        'Provide evidence-based recommendations',
        'Demonstrate application of concepts',
      ];
    }

    // Practice
    return [
      ...baseExpectations,
      'Analyze the situation using course concepts',
      'Propose evidence-based solutions',
      'Collaborate with peers (if group activity)',
      'Present findings and recommendations',
    ];
  }

  /**
   * Extract key facts from case study for assessment hooks
   */
  private extractKeyFacts(caseStudy: any): string[] {
    const facts: string[] = [];

    if (caseStudy.organizationName) {
      facts.push(`Organization: ${caseStudy.organizationName}`);
    }

    if (caseStudy.industry) {
      facts.push(`Industry: ${caseStudy.industry}`);
    }

    if (caseStudy.context) {
      facts.push(`Context: ${caseStudy.context}`);
    }

    // Add any explicit key facts
    if (caseStudy.keyFacts && Array.isArray(caseStudy.keyFacts)) {
      facts.push(...caseStudy.keyFacts);
    }

    return facts.slice(0, 5); // Limit to 5 key facts
  }

  /**
   * Extract decision points from case study for assessment hooks
   */
  private extractDecisionPoints(caseStudy: any): string[] {
    const decisionPoints: string[] = [];

    // Check for explicit decision points
    if (caseStudy.decisionPoints && Array.isArray(caseStudy.decisionPoints)) {
      return caseStudy.decisionPoints;
    }

    // Check for discussion questions that imply decisions
    if (caseStudy.discussionQuestions && Array.isArray(caseStudy.discussionQuestions)) {
      const decisionQuestions = caseStudy.discussionQuestions.filter(
        (q: string) =>
          q.toLowerCase().includes('should') ||
          q.toLowerCase().includes('would you') ||
          q.toLowerCase().includes('recommend') ||
          q.toLowerCase().includes('decide')
      );
      decisionPoints.push(...decisionQuestions);
    }

    // Generate generic decision points if none found
    if (decisionPoints.length === 0) {
      decisionPoints.push(
        'What is the primary challenge facing the organization?',
        'What approach would you recommend?',
        'What are the potential risks and benefits of your recommendation?'
      );
    }

    return decisionPoints.slice(0, 5); // Limit to 5 decision points
  }

  /**
   * Generate role-play components for suitable case studies
   *
   * Requirement 3.3: Generate character briefs, decision prompts, and debrief questions
   *
   * @param caseStudy - Case study data
   * @returns Role-play components or undefined
   */
  private generateRolePlayComponents(caseStudy: any): CaseStudyActivity['rolePlay'] {
    // Check if case study already has role-play components
    if (caseStudy.rolePlay) {
      return caseStudy.rolePlay;
    }

    // Generate character briefs
    const characterBriefs = this.generateCharacterBriefs(caseStudy);

    // Generate decision prompts
    const decisionPrompts = this.generateDecisionPrompts(caseStudy);

    // Generate debrief questions
    const debriefQuestions = this.generateDebriefQuestions(caseStudy);

    return {
      characterBriefs,
      decisionPrompts,
      debriefQuestions,
    };
  }

  /**
   * Generate character briefs for role-play
   */
  private generateCharacterBriefs(caseStudy: any): CharacterBrief[] {
    const briefs: CharacterBrief[] = [];

    // Check if case study has stakeholders defined
    if (caseStudy.stakeholders && Array.isArray(caseStudy.stakeholders)) {
      return caseStudy.stakeholders.map((stakeholder: any) => ({
        characterName: stakeholder.name || stakeholder.role,
        role: stakeholder.role,
        background:
          stakeholder.background ||
          `${stakeholder.role} at ${caseStudy.organizationName || 'the organization'}`,
        objectives: stakeholder.objectives || [`Represent the interests of ${stakeholder.role}`],
      }));
    }

    // Generate generic character briefs based on case context
    const orgName = caseStudy.organizationName || 'the organization';

    briefs.push({
      characterName: 'Senior Manager',
      role: 'Decision Maker',
      background: `Senior manager at ${orgName} responsible for strategic decisions`,
      objectives: [
        'Make informed decisions based on available information',
        'Balance stakeholder interests',
        'Ensure organizational success',
      ],
    });

    briefs.push({
      characterName: 'Team Lead',
      role: 'Implementation Lead',
      background: `Team lead responsible for implementing decisions at ${orgName}`,
      objectives: [
        'Understand the rationale behind decisions',
        'Identify implementation challenges',
        'Ensure team buy-in',
      ],
    });

    briefs.push({
      characterName: 'Stakeholder Representative',
      role: 'Stakeholder Advocate',
      background: `Representative of key stakeholders affected by decisions at ${orgName}`,
      objectives: [
        'Advocate for stakeholder interests',
        'Raise concerns and considerations',
        'Ensure stakeholder needs are addressed',
      ],
    });

    return briefs;
  }

  /**
   * Generate decision prompts for role-play
   */
  private generateDecisionPrompts(caseStudy: any): string[] {
    const prompts: string[] = [];

    // Use existing decision points if available
    if (caseStudy.decisionPoints && Array.isArray(caseStudy.decisionPoints)) {
      prompts.push(...caseStudy.decisionPoints);
    }

    // Add generic prompts if needed
    if (prompts.length < 3) {
      const orgName = caseStudy.organizationName || 'the organization';
      prompts.push(
        `What is the most critical decision facing ${orgName}?`,
        `How should the team prioritize competing demands?`,
        `What approach would best balance short-term and long-term goals?`,
        `How can stakeholder concerns be addressed effectively?`
      );
    }

    return prompts.slice(0, 5); // Limit to 5 prompts
  }

  /**
   * Generate structured debrief questions for role-play
   */
  private generateDebriefQuestions(caseStudy: any): string[] {
    return [
      'What were the key challenges you faced in your role?',
      'How did different perspectives influence the decision-making process?',
      'What trade-offs did you have to consider?',
      'How did you balance competing interests and constraints?',
      'What would you do differently if you could replay the scenario?',
      'What insights did you gain about real-world application of concepts?',
      'How can the lessons from this role-play apply to your professional context?',
    ];
  }

  // ==========================================================================
  // ASSESSMENT INTEGRATION
  // ==========================================================================

  /**
   * Integrate formative assessments into lessons based on MLO alignment
   *
   * Requirements:
   * - 4.1: Pull formative assessments from Step 7
   * - 4.2: Align assessments with lesson MLOs
   * - 4.3: Include assessment type and duration
   *
   * @param lessons - Array of lesson plans to integrate assessments into
   * @param formativeAssessments - All formative assessments from Step 7
   * @param moduleId - Current module ID
   * @returns Lessons with integrated formative assessments
   */
  integrateAssessments(
    lessons: LessonPlan[],
    formativeAssessments: any[],
    moduleId: string
  ): LessonPlan[] {
    // Requirement 4.1: Pull formative assessments from Step 7
    // Filter assessments for this module
    const moduleAssessments = formativeAssessments.filter((a) => a.moduleId === moduleId);

    if (moduleAssessments.length === 0) {
      loggingService.info('No formative assessments found for module', { moduleId });
      return lessons;
    }

    loggingService.info('Integrating formative assessments', {
      moduleId,
      assessmentCount: moduleAssessments.length,
      lessonCount: lessons.length,
    });

    return lessons.map((lesson) => {
      // Requirement 4.2: Align assessments with lesson MLOs
      // Find matching assessments based on MLO alignment
      const matchingAssessments = this.findMatchingAssessments(lesson, moduleAssessments);

      if (matchingAssessments.length === 0) {
        loggingService.debug('No matching assessments for lesson', {
          lessonId: lesson.lessonId,
          linkedMLOs: lesson.linkedMLOs,
        });
        return lesson;
      }

      // Requirement 4.3: Include assessment type and duration
      // Convert assessments to formative checks with proper type and duration
      const formativeChecks: FormativeCheck[] = this.createFormativeChecks(
        matchingAssessments,
        lesson
      );

      loggingService.debug('Added formative checks to lesson', {
        lessonId: lesson.lessonId,
        checkCount: formativeChecks.length,
      });

      return {
        ...lesson,
        formativeChecks,
      };
    });
  }

  /**
   * Find assessments that match a lesson's MLOs
   *
   * Requirement 4.2: Align assessments with lesson MLOs
   *
   * @param lesson - Lesson plan to find assessments for
   * @param assessments - Available assessments
   * @returns Array of matching assessments
   */
  private findMatchingAssessments(lesson: LessonPlan, assessments: any[]): any[] {
    const matchingAssessments: Array<{ assessment: any; matchScore: number }> = [];

    for (const assessment of assessments) {
      // A module's graded summative is never a lesson check. It is the module's final
      // assessment, delivered as the Step 12 assignment pack. Sorting ungraded activity first
      // was not enough: wherever a lesson had fewer than three ungraded matches, the graded
      // one filled the slot, and every lesson of the BBA and Applied Fashion Design carried
      // one (Dr Sherin, 12 October 2026).
      if (isGraded(assessment)) continue;
      const assessmentMloIds = assessment.alignedMLOs || assessment.mloIds || [];

      // Calculate match score based on MLO overlap
      const matchingMLOs = lesson.linkedMLOs.filter((mloId) => assessmentMloIds.includes(mloId));

      if (matchingMLOs.length > 0) {
        // Higher score for more MLO matches
        const matchScore = matchingMLOs.length;
        matchingAssessments.push({ assessment, matchScore });
      }
    }

    // Ungraded formative activity first, then by MLO match. Step 7's array now holds both
    // purposes, and an in-lesson check built from a module's GRADED summative would put the
    // final assessment's content into a three-minute warm-up — the check should come from
    // the activity that was designed to be one.
    const isFormative = (a: any) => a?.purpose === 'formative' || a?.graded === false;
    matchingAssessments.sort(
      (a, b) =>
        Number(isFormative(b.assessment)) - Number(isFormative(a.assessment)) ||
        b.matchScore - a.matchScore
    );

    // Return top 3 assessments
    return matchingAssessments.slice(0, 3).map((m) => m.assessment);
  }

  /**
   * Create formative checks from assessments
   *
   * Requirement 4.3: Include assessment type and duration
   *
   * @param assessments - Matching assessments
   * @param lesson - Lesson plan
   * @returns Array of FormativeCheck objects
   */
  private createFormativeChecks(assessments: any[], lesson: LessonPlan): FormativeCheck[] {
    return assessments.map((assessment) => {
      // Map assessment type to FormativeCheck type
      const type = this.mapAssessmentType(assessment.assessmentType || assessment.type);

      // Determine duration based on assessment type and complexity
      const duration = this.calculateAssessmentDuration(assessment, type);

      // Extract question text
      const question = this.extractQuestionText(assessment);

      // Find the best matching MLO for this assessment
      const linkedMLO = this.findBestMatchingMLO(assessment, lesson.linkedMLOs);

      // Build formative check object
      const formativeCheck: FormativeCheck = {
        checkId: assessment.id || `${lesson.lessonId}-FC-${Date.now()}`,
        type,
        question,
        linkedMLO,
        duration,
      };

      // Add optional fields if available
      if (type === 'mcq' && assessment.options) {
        formativeCheck.options = assessment.options;
      }

      if (assessment.correctAnswer) {
        formativeCheck.correctAnswer = assessment.correctAnswer;
      }

      if (assessment.explanation || assessment.feedback) {
        formativeCheck.explanation = assessment.explanation || assessment.feedback;
      }

      return formativeCheck;
    });
  }

  /**
   * Map assessment type string to FormativeCheck type
   *
   * @param type - Assessment type string
   * @returns FormativeCheck type
   */
  private mapAssessmentType(type: string): FormativeCheck['type'] {
    if (!type) return 'mcq';

    const normalizedType = type.toLowerCase().trim();

    const typeMap: Record<string, FormativeCheck['type']> = {
      mcq: 'mcq',
      multiple_choice: 'mcq',
      'multiple choice': 'mcq',
      quiz: 'mcq',
      question: 'mcq',
      poll: 'quick_poll',
      quick_poll: 'quick_poll',
      'quick poll': 'quick_poll',
      polling: 'quick_poll',
      discussion: 'discussion_question',
      discussion_question: 'discussion_question',
      'discussion question': 'discussion_question',
      open_ended: 'discussion_question',
      reflection: 'reflection',
      reflective: 'reflection',
      self_assessment: 'reflection',
    };

    return typeMap[normalizedType] || 'mcq';
  }

  /**
   * Calculate appropriate duration for an assessment
   *
   * Requirement 4.3: Include assessment type and duration
   *
   * @param assessment - Assessment data
   * @param type - FormativeCheck type
   * @returns Duration in minutes
   */
  private calculateAssessmentDuration(assessment: any, type: FormativeCheck['type']): number {
    // Use explicit duration if provided
    if (assessment.duration && typeof assessment.duration === 'number') {
      return Math.max(1, Math.min(15, assessment.duration)); // Clamp to 1-15 minutes
    }

    if (assessment.estimatedMinutes && typeof assessment.estimatedMinutes === 'number') {
      return Math.max(1, Math.min(15, assessment.estimatedMinutes));
    }

    // Default durations based on type
    const defaultDurations: Record<FormativeCheck['type'], number> = {
      mcq: 3, // Quick multiple choice
      quick_poll: 2, // Very quick poll
      discussion_question: 8, // Discussion takes longer
      reflection: 5, // Reflection time
    };

    let duration = defaultDurations[type];

    // Adjust based on complexity if available
    const complexity = assessment.complexity || assessment.difficulty;
    if (complexity) {
      const normalizedComplexity = complexity.toLowerCase();
      if (normalizedComplexity.includes('complex') || normalizedComplexity.includes('advanced')) {
        duration += 2;
      } else if (
        normalizedComplexity.includes('simple') ||
        normalizedComplexity.includes('basic')
      ) {
        duration -= 1;
      }
    }

    // Ensure duration is reasonable (1-15 minutes)
    return Math.max(1, Math.min(15, duration));
  }

  /**
   * Extract question text from assessment object
   *
   * @param assessment - Assessment data
   * @returns Question text
   */
  private extractQuestionText(assessment: any): string {
    // Try various fields that might contain the question
    if (assessment.question) return assessment.question;
    if (assessment.questionText) return assessment.questionText;
    if (assessment.prompt) return assessment.prompt;
    if (assessment.title) return assessment.title;
    if (assessment.description) return assessment.description;

    // Fallback
    return 'Assessment question';
  }

  /**
   * Find the best matching MLO for an assessment
   *
   * @param assessment - Assessment data
   * @param lessonMLOs - Lesson's linked MLO IDs
   * @returns Best matching MLO ID
   */
  private findBestMatchingMLO(assessment: any, lessonMLOs: string[]): string {
    const assessmentMloIds = assessment.alignedMLOs || assessment.mloIds || [];

    // Find first matching MLO
    for (const mloId of assessmentMloIds) {
      if (lessonMLOs.includes(mloId)) {
        return mloId;
      }
    }

    // Fallback to first lesson MLO
    return lessonMLOs[0] || 'unknown-mlo';
  }

  // ==========================================================================
  // VALIDATION
  // ==========================================================================

  /**
   * Validate generated lesson plans.
   *
   * Delegates to step10Completion so the generation path, the approve route and the stubs all
   * apply one rule. The previous copy declared `caseStudiesIntegrated` and
   * `assessmentsIntegrated` as constants and never checked either.
   */
  validateLessonPlans(
    moduleLessonPlans: ModuleLessonPlan[],
    modules: ModuleData[]
  ): Step10LessonPlans['validation'] {
    return validationFromPlans(modules, moduleLessonPlans);
  }
}

// Export singleton instance
export const lessonPlanService = new LessonPlanService();

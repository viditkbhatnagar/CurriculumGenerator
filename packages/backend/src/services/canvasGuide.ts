/**
 * What the assistant is told about each step's fields, and how a change is written.
 *
 * The field lists used to be typed into the prompt by hand and had drifted from what is stored:
 * Step 7 was described as `quizzes`, `finalExam` and `questionBank`, none of which exists, so a
 * change the assistant wrote exactly as told could not be applied (Sumith, 23 December 2026).
 * They are now printed from utils/stepEdit, the list the changes are checked against, and every
 * example below is applied to a small programme by __tests__/canvasGuide.test.ts.
 */
import { StepUpdate, stepFieldGuide } from '../utils/stepEdit';

interface StepGuide {
  name: string;
  notes: string[];
  examples: StepUpdate[];
}

const outcomeCodes =
  '"linkedMLOs" holds module outcome codes (M1-LO1), "linkedPLOs" programme ones';

export const STEP_GUIDES: Record<number, StepGuide> = {
  1: {
    name: 'Program Foundation',
    notes: [],
    examples: [
      { step: 1, path: 'programTitle', action: 'set', value: 'New Program Name' },
      { step: 1, path: 'programAims', action: 'update', index: 0, value: 'New first aim' },
      { step: 1, path: 'programAims', action: 'add', value: 'One more aim' },
      { step: 1, path: 'creditFramework.credits', action: 'set', value: 40 },
      {
        step: 1,
        path: 'jobRoles',
        action: 'update',
        match: { title: 'Baker' },
        changes: { description: 'New description' },
      },
    ],
  },
  2: {
    name: 'KSC (Knowledge, Skills, Competencies)',
    notes: [
      '"statement" is the main text of an item; "id" is K1, S1, C1',
      '"importance" is "essential" or "desirable"; "source" names where the item comes from',
    ],
    examples: [
      {
        step: 2,
        path: 'competencyItems',
        action: 'update',
        match: { id: 'C4' },
        changes: { statement: 'New statement', description: 'New description' },
      },
    ],
  },
  3: {
    name: 'PLOs (Program Learning Outcomes)',
    notes: [
      '"statement" is the outcome; "code" is PLO1, PLO2',
      '"bloomLevel" is "remember", "understand", "apply", "analyze", "evaluate" or "create", and "verb" is the verb used',
      '"linkedKSCs" holds Step 2 ids',
    ],
    examples: [
      {
        step: 3,
        path: 'outcomes',
        action: 'update',
        match: { code: 'PLO1' },
        changes: { statement: 'New outcome text' },
      },
    ],
  },
  4: {
    name: 'Modules & MLOs',
    notes: [
      '"mlos" are the module outcomes, coded M1-LO1; "topics" are texts, or objects with a "title"',
      'name the module with "moduleId" when changing one of its outcomes or topics',
    ],
    examples: [
      {
        step: 4,
        path: 'modules',
        action: 'update',
        match: { id: 'mod1' },
        changes: { title: 'New Module Title' },
      },
      {
        step: 4,
        path: 'modules.mlos',
        action: 'update',
        match: { moduleId: 'mod1', code: 'M1-LO1' },
        changes: { statement: 'New outcome text' },
      },
      {
        step: 4,
        path: 'modules.topics',
        action: 'add',
        match: { moduleId: 'mod1' },
        value: 'New topic',
      },
    ],
  },
  5: {
    name: 'Sources',
    notes: [
      '"category" is "peer_reviewed_journal", "academic_textbook", "professional_body" or "open_access"',
      '"type" is "academic", "applied" or "industry"; "accessStatus" is "agi_library", "open_access" or "verified_accessible"',
      '"citation" is the full APA 7 reference; "linkedMLOs" holds module outcome codes',
    ],
    examples: [
      {
        step: 5,
        path: 'sources',
        action: 'update',
        match: { id: 'src-1' },
        changes: { linkedMLOs: ['M1-LO1', 'M1-LO2'] },
      },
    ],
  },
  6: {
    name: 'Reading Lists',
    notes: [
      '"category" is "core" or "supplementary"; "readingType" is "academic" or "applied"',
      '"specificChapters" is the chapter and "pageRange" the pages, such as "pp. 17-24"',
    ],
    examples: [
      {
        step: 6,
        path: 'readings',
        action: 'update',
        match: { id: 'read-1' },
        changes: { specificChapters: 'Chapter 5: Advanced Topics' },
      },
    ],
  },
  7: {
    name: 'Assessments',
    notes: [
      'a quiz question is inside its formative assessment: its text is "questionText", and "options" is a list of texts',
      '"correctAnswer" is the full text of the correct option, not a letter',
      'name a question by "assessmentId" (its assessment\'s id) and "questionNumber"',
      'sampleQuestions.mcq is a separate list, whose question text is "stem"',
      '"difficulty" is "easy", "medium" or "hard"',
    ],
    examples: [
      {
        step: 7,
        path: 'formativeAssessments',
        action: 'update',
        match: { id: 'form-1' },
        changes: { title: 'New assessment title' },
      },
      {
        step: 7,
        path: 'formativeAssessments.questions',
        action: 'update',
        match: { assessmentId: 'form-1', questionNumber: 2 },
        changes: { questionText: 'New question?', options: ['Yes', 'No'], correctAnswer: 'Yes' },
      },
      {
        step: 7,
        path: 'summativeAssessments',
        action: 'update',
        match: { id: 'sum-1' },
        changes: { overview: 'New overview' },
      },
      {
        step: 7,
        path: 'sampleQuestions.mcq',
        action: 'update',
        match: { stem: 'Which flour is strongest?' },
        changes: { rationale: 'New rationale' },
      },
    ],
  },
  8: {
    name: 'Case Studies',
    notes: [
      '"caseType" is "practice", "discussion" or "assessment_ready"; "difficulty" is "introductory", "intermediate" or "advanced"',
      '"scenario" is the main text of the case, kept to the length it has now unless asked',
    ],
    examples: [
      {
        step: 8,
        path: 'caseStudies',
        action: 'update',
        match: { id: 'case-1' },
        changes: { scenario: 'New scenario text' },
      },
    ],
  },
  9: {
    name: 'Glossary',
    notes: ['"definition" is 20 to 40 words'],
    examples: [
      {
        step: 9,
        path: 'terms',
        action: 'update',
        match: { term: 'ROI' },
        changes: { definition: 'New definition here' },
      },
    ],
  },
  10: {
    name: 'Lesson Plans',
    notes: [
      '"lessonNumber" counts within the module. "globalLessonNumber" counts across the whole programme: use it when the user says "lesson plan 11" without naming a module',
      'match by "lessonId" where you have it; "duration" is in minutes',
      'you see lesson titles only. To rewrite wording you cannot see, ask the author to paste it',
      'the "regenerate" action writes one module\'s lessons again from its latest title and description. Use it for a change to the whole context ("regenerate for the Indian context"), not to edit a field',
    ],
    examples: [
      {
        step: 10,
        path: 'moduleLessonPlans.lessons',
        action: 'update',
        match: { globalLessonNumber: 2 },
        changes: { lessonTitle: 'New Title', objectives: ['New objective'] },
      },
      {
        step: 10,
        path: 'moduleLessonPlans.lessons',
        action: 'update',
        match: { lessonId: 'lesson-mod1-1' },
        changes: { instructorNotes: { pedagogicalGuidance: 'New guidance' } },
      },
      {
        step: 10,
        path: 'moduleLessonPlans',
        action: 'regenerate',
        match: { moduleId: 'mod1' },
      },
    ],
  },
  13: {
    name: 'Summative Exam',
    notes: [
      '"integrityAndSecurity" (section 13.6) and "accessibilityProvisions" (section 13.7) are single long texts: give the whole new text with "set"',
      'sectionA questions are A1, A2…; sectionB scenarios are B1, B2… with their own "questions"; sectionC tasks are C1, C2…',
      'keep the options in the same order and the same option correct unless asked to change it; "correctAnswer" is the full text of that option',
      'a context-wide request ("use Indian context in the exam") is one change for each question, scenario and task it touches; change only the local details and keep marks, ids and the correct answer',
      'marks, totals and the marking scheme are worked out from the questions by the system',
      outcomeCodes,
    ],
    examples: [
      {
        step: 13,
        path: 'accessibilityProvisions',
        action: 'set',
        value: 'Accessibility and reasonable adjustments …',
      },
      { step: 13, path: 'overview.examTitle', action: 'set', value: 'New exam title' },
      {
        step: 13,
        path: 'sectionA',
        action: 'update',
        match: { questionId: 'A1' },
        changes: { questionText: 'New question?', rationale: 'New rationale' },
      },
      {
        step: 13,
        path: 'sectionB',
        action: 'update',
        match: { scenarioId: 'B1' },
        changes: { scenarioText: 'New scenario' },
      },
      {
        step: 13,
        path: 'sectionB.questions',
        action: 'update',
        match: { scenarioId: 'B1', questionId: 'B1a' },
        changes: { questionText: 'New question?', modelAnswer: 'New model answer' },
      },
      {
        step: 13,
        path: 'sectionC',
        action: 'update',
        match: { taskId: 'C1' },
        changes: { taskDescription: 'New task' },
      },
    ],
  },
  14: {
    name: 'Course Specification & Syllabus',
    notes: [
      'only the instructor, timetable and policy details and the course description belong to this step; modules, outcomes, readings and assessments are printed from their own steps',
    ],
    examples: [
      {
        step: 14,
        path: 'generatedSections.courseDescription',
        action: 'set',
        value: 'New course description',
      },
    ],
  },
};

/** Step 12's packs are keyed by delivery variant and edited one field at a time (step12Edit). */
export const STEP12_GUIDE = `STEP 12 - Assignment packs
Each module has up to three delivery variants: "in_person", "self_study", "hybrid".
Edit ONE field of a module's pack with the "set" action, naming the module, the variant ("all" for every variant) and the field:
{ "step": 12, "path": "moduleAssignmentPacks", "action": "set", "match": { "moduleCode": "M01", "variant": "in_person" }, "field": "brief.workplaceContext", "value": "…full new text…" }
Editable fields and their values:
- text: "overview.title", "overview.assignmentType", "overview.submissionFormat", "overview.groupOrIndividual", "brief.studentFacingIntro", "brief.workplaceContext", "academicIntegrity", "accessibilityOptions"
- list: "brief.stepByStepInstructions" (strings), "brief.deliverables", "evidenceRequirements" (objects: artefactType, wordCountOrDuration, fileType, additionalNotes), "rubric" (objects: criterionName, linkedMLOs, fail, pass, merit, distinction, weight; give the WHOLE rubric, weights adding to 100)
When rewriting a long text, write the complete new text.
For a request covering several modules, return one update per module.`;

/** How a change is written, for every step but 12. */
export const CHANGE_FORMAT = `Each change is one object with "step", "path", "action" and what the action needs:
- "update": change one item of a list. "match" names the item, "changes" holds the new values. For a list of plain texts, give "index" (0 is the first) and "value".
- "set": give a field a new "value".
- "add": put a new "item" (or, in a list of plain texts, a "value") at the end of a list.
- "delete": remove the item of a list that "match" names.
A field inside another is reached with a dot: "creditFramework.credits", "modules.mlos", "sectionB.questions". For a list inside an item, "match" names both, for example { "moduleId": "mod1", "code": "M1-LO1" }.
Name an item by its id or code, copied exactly. Use only the field names listed: a change to any other field is refused. Fields left out of "changes" stay as they are, so send only what is new.
Text ending in "… [cut: N characters in all]" is shown to you only in part. Never write such text back: write the complete new text, or ask the author to paste the wording you cannot see.`;

/** The fields and examples of the steps named, in the assistant's words. */
export function editGuide(steps: number[]): string {
  return steps
    .map((step) => {
      if (step === 12) return STEP12_GUIDE;
      const { name, notes, examples } = STEP_GUIDES[step];
      return [
        `STEP ${step} - ${name}`,
        `Fields: ${stepFieldGuide(step)}`,
        ...notes.map((n) => `- ${n}`),
        ...examples.map((e) => `Example: ${JSON.stringify(e)}`),
      ].join('\n');
    })
    .join('\n\n');
}

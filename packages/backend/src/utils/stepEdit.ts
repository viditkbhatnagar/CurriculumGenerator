/**
 * One change to one stored step, for the chat and for an uploaded edited file.
 *
 * Sumith, 23 December 2026: the chat answered "Applied 1 of 1 change" when nothing had
 * changed. The route wrote whatever path it was given, so a wrong field name was saved beside
 * the real one and counted. A change is now placed against STEP_FIELDS, the fields each step
 * really stores, and either lands on exactly one place or is refused with the reason.
 *
 * STEP_FIELDS also writes the field list in the chat's prompt (stepFieldGuide), so what the
 * assistant is told and what is accepted cannot differ. Pure: only `data` is changed, and only
 * when the whole change is good.
 */

type Kind = 'text' | 'number' | 'flag' | 'texts' | 'any';
export interface Shape {
  [name: string]: Field;
}
/** A single value, an object, or a list of items ([Shape]). 'texts' is a list of strings. */
export type Field = Kind | Shape | [Shape];

const KSC: Shape = {
  id: 'text',
  type: 'text',
  statement: 'text',
  description: 'text',
  importance: 'text',
  source: 'text',
  linkedJobTasks: 'texts',
};

const LESSON_READING: Shape = {
  sourceId: 'text',
  citation: 'text',
  estimatedMinutes: 'number',
  complexityLevel: 'text',
};

/**
 * What can be edited in each step, by its stored name. Left out: totals, checks, approvals and
 * verification marks, which the system works out itself.
 */
export const STEP_FIELDS: Record<number, Shape> = {
  1: {
    programTitle: 'text',
    programDescription: 'text',
    subjectArea: 'text',
    academicLevel: 'text',
    programPurpose: 'text',
    executiveSummary: 'text',
    programAims: 'texts',
    entryRequirements: 'text',
    careerPathways: 'texts',
    targetLearner: {
      ageRange: 'text',
      educationalBackground: 'text',
      industrySector: 'text',
      experienceLevel: 'text',
    },
    delivery: { mode: 'text', description: 'text' },
    jobRoles: [{ title: 'text', description: 'text', tasks: 'texts' }],
    creditFramework: {
      system: 'text',
      isCreditAwarding: 'flag',
      creditSystem: 'text',
      credits: 'number',
      totalHours: 'number',
      contactHoursPercent: 'number',
      contactHours: 'number',
      independentHours: 'number',
    },
  },
  2: {
    knowledgeItems: [KSC],
    skillItems: [KSC],
    competencyItems: [KSC],
    attitudeItems: [KSC],
    benchmarkPrograms: [
      {
        programName: 'text',
        institution: 'text',
        url: 'text',
        accreditationStatus: 'text',
        publicationYear: 'number',
      },
    ],
    industryFrameworks: 'texts',
    institutionalFrameworks: 'texts',
  },
  3: {
    outcomes: [
      {
        id: 'text',
        code: 'text',
        outcomeNumber: 'number',
        statement: 'text',
        bloomLevel: 'text',
        verb: 'text',
        linkedKSCs: 'texts',
        competencyLinks: 'texts',
        jobTaskMapping: 'texts',
        outcomeDomain: 'text',
        evidenceRequired: 'text',
        examSuitable: 'flag',
        assessmentAlignment: 'text',
      },
    ],
  },
  4: {
    modules: [
      {
        id: 'text',
        code: 'text',
        moduleCode: 'text',
        title: 'text',
        description: 'text',
        sequence: 'number',
        sequenceOrder: 'number',
        phase: 'text',
        year: 'number',
        group: 'text',
        isCore: 'flag',
        isElective: 'flag',
        credits: 'number',
        totalHours: 'number',
        contactHours: 'number',
        independentHours: 'number',
        selfStudyHours: 'number',
        linkedPLOs: 'texts',
        prerequisites: 'texts',
        mlos: [
          {
            id: 'text',
            code: 'text',
            outcomeNumber: 'number',
            statement: 'text',
            bloomLevel: 'text',
            verb: 'text',
            linkedPLOs: 'texts',
            linkedKSCs: 'texts',
            competencyLinks: 'texts',
          },
        ],
        topics: [
          { id: 'text', title: 'text', description: 'text', sequence: 'number', hours: 'number' },
        ],
        contactActivities: [{ type: 'text', title: 'text', hours: 'number' }],
        independentActivities: [{ type: 'text', title: 'text', hours: 'number' }],
      },
    ],
  },
  5: {
    sources: [
      {
        id: 'text',
        title: 'text',
        authors: 'texts',
        year: 'number',
        publisher: 'text',
        edition: 'text',
        doi: 'text',
        url: 'text',
        citation: 'text',
        abstract: 'text',
        category: 'text',
        type: 'text',
        accessStatus: 'text',
        accessNote: 'text',
        moduleId: 'text',
        linkedMLOs: 'texts',
        linkedTopics: 'texts',
        relevantTopics: 'texts',
        complexityLevel: 'text',
        estimatedReadingHours: 'number',
        reviewNote: 'text',
      },
    ],
  },
  6: {
    readings: [
      {
        id: 'text',
        sourceId: 'text',
        moduleId: 'text',
        category: 'text',
        title: 'text',
        authors: 'texts',
        year: 'number',
        citation: 'text',
        specificChapters: 'text',
        pageRange: 'text',
        focusAreas: 'text',
        whyThisReading: 'text',
        complexity: 'text',
        contentType: 'text',
        readingType: 'text',
        estimatedReadingMinutes: 'number',
        sequence: 'text',
        linkedMLOs: 'texts',
        mloRelevance: 'text',
      },
    ],
  },
  7: {
    formativeAssessments: [
      {
        id: 'text',
        moduleId: 'text',
        title: 'text',
        assessmentType: 'text',
        purpose: 'text',
        description: 'text',
        instructions: 'text',
        alignedMLOs: 'texts',
        alignedPLOs: 'texts',
        assessmentCriteria: 'texts',
        feedbackGuidance: 'text',
        discussionPrompts: 'texts',
        selfCheckCriteria: 'texts',
        graded: 'flag',
        weighting: 'number',
        maxMarks: 'number',
        questions: [
          {
            questionNumber: 'number',
            questionText: 'text',
            questionType: 'text',
            options: 'texts',
            correctAnswer: 'text',
            correctOptionIndex: 'number',
            rationale: 'text',
            alignedMLO: 'text',
            bloomLevel: 'text',
            difficulty: 'text',
            points: 'number',
          },
        ],
        studentBrief: {
          context: 'text',
          task: 'text',
          deliverables: 'texts',
          conditions: 'text',
          submissionFormat: 'text',
        },
        markingGuide: {
          totalMarks: 'number',
          markAllocation: [{ component: 'text', marks: 'number', indicativeContent: 'text' }],
          markerNotes: 'text',
        },
        rubric: [{ criterion: 'text', maxMarks: 'number', levels: 'any' }],
      },
    ],
    summativeAssessments: [
      {
        id: 'text',
        scope: 'text',
        moduleId: 'text',
        title: 'text',
        format: 'text',
        overview: 'text',
        weighting: 'number',
        alignmentTable: [{ ploId: 'text', componentIds: 'texts' }],
        components: [
          {
            id: 'text',
            name: 'text',
            componentType: 'text',
            weight: 'number',
            description: 'text',
          },
        ],
        markingModel: {
          type: 'text',
          criteria: [{ name: 'text', description: 'text', weight: 'number' }],
          rubricLevels: [{ levelName: 'text', levelDescriptor: 'text', thresholdMarks: 'number' }],
        },
      },
    ],
    sampleQuestions: {
      mcq: [
        {
          stem: 'text',
          options: 'texts',
          correctAnswer: 'text',
          correctOptionIndex: 'number',
          rationale: 'text',
          alignedPLOs: 'texts',
        },
      ],
      sjt: [
        {
          scenario: 'text',
          options: [{ text: 'text', effectivenessRank: 'number', isPreferred: 'flag' }],
          guidance: 'text',
          alignedPLOs: 'texts',
        },
      ],
      caseQuestions: [{ caseText: 'text', prompts: 'texts', alignedPLOs: 'texts' }],
      essayPrompts: [{ promptText: 'text', expectedFocus: 'text', alignedPLOs: 'texts' }],
      practicalTasks: [
        {
          taskDescription: 'text',
          evidenceRequired: 'text',
          assessmentCriteria: 'texts',
          alignedPLOs: 'texts',
        },
      ],
    },
  },
  8: {
    caseStudies: [
      {
        id: 'text',
        moduleId: 'text',
        title: 'text',
        caseType: 'text',
        difficulty: 'text',
        focusTopic: 'text',
        scenario: 'text',
        organizationalContext: 'text',
        backgroundInformation: 'text',
        challengeDescription: 'text',
        protagonistName: 'text',
        protagonistRole: 'text',
        industryContext: 'text',
        brandName: 'text',
        isRealBrand: 'flag',
        linkedModules: 'texts',
        linkedMLOs: 'texts',
        linkedTopics: 'texts',
        exhibitList: [{ id: 'text', title: 'text', description: 'text', type: 'text' }],
        assessmentHooks: {
          keyFacts: 'texts',
          misconceptions: 'texts',
          decisionPoints: 'texts',
          terminology: [{ term: 'text', definition: 'text' }],
        },
        teachingNote: {
          synopsis: 'text',
          learningObjectives: 'texts',
          assignmentQuestions: 'texts',
          sessionPlan: 'text',
          answerGuidance: 'text',
        },
        discussionPrompts: 'texts',
        participationCriteria: 'text',
        suggestedApproach: 'text',
        sampleSolution: 'text',
        suggestedTiming: 'text',
        estimatedDuration: 'text',
        learningApplication: 'text',
        prerequisiteKnowledge: 'text',
      },
    ],
  },
  9: {
    terms: [
      {
        id: 'text',
        term: 'text',
        definition: 'text',
        exampleSentence: 'text',
        technicalNote: 'text',
        relatedTerms: 'texts',
        synonyms: 'texts',
        broaderTerms: 'texts',
        narrowerTerms: 'texts',
        category: 'text',
        priority: 'text',
        isAcronym: 'flag',
        acronymForm: 'text',
        acronymExpansion: 'text',
        sourceModules: 'texts',
        usedInAssessment: 'flag',
      },
    ],
  },
  10: {
    moduleLessonPlans: [
      {
        moduleId: 'text',
        moduleCode: 'text',
        moduleTitle: 'text',
        moduleDescription: 'text',
        lessons: [
          {
            lessonId: 'text',
            lessonNumber: 'number',
            lessonTitle: 'text',
            duration: 'number',
            bloomLevel: 'text',
            objectives: 'texts',
            linkedMLOs: 'texts',
            linkedPLOs: 'texts',
            linkedKSCs: 'texts',
            activities: [
              {
                activityId: 'text',
                sequenceOrder: 'number',
                type: 'text',
                title: 'text',
                description: 'text',
                duration: 'number',
                teachingMethod: 'text',
                resources: 'texts',
                instructorActions: 'texts',
                studentActions: 'texts',
              },
            ],
            materials: {
              caseFiles: 'texts',
              readingReferences: [LESSON_READING],
            },
            instructorNotes: {
              pedagogicalGuidance: 'text',
              pacingSuggestions: 'text',
              adaptationOptions: 'texts',
              commonMisconceptions: 'texts',
              discussionPrompts: 'texts',
            },
            independentStudy: {
              coreReadings: [LESSON_READING],
              supplementaryReadings: [LESSON_READING],
              estimatedEffort: 'number',
            },
            independentActivity: {
              sourceMaterialMapping: 'text',
              independentTask: 'text',
              aiPlatformSupport: 'text',
              studentEvidence: 'text',
            },
            topicCoverage: {
              exactTopic: 'text',
              subtopics: 'texts',
              practicalActivity: 'text',
              studentEvidence: 'text',
            },
            formativeChecks: [
              {
                checkId: 'text',
                type: 'text',
                question: 'text',
                linkedMLO: 'text',
                duration: 'number',
              },
            ],
            caseStudyActivity: {
              caseStudyId: 'text',
              caseTitle: 'text',
              activityType: 'text',
              duration: 'any',
              learningPurpose: 'text',
              instructorInstructions: 'text',
              studentOutputExpectations: 'texts',
            },
          },
        ],
      },
    ],
  },
  11: {
    modulePPTDecks: [
      {
        moduleId: 'text',
        moduleCode: 'text',
        pptDecks: [
          {
            deckId: 'text',
            lessonId: 'text',
            lessonNumber: 'number',
            slides: [
              {
                slideNumber: 'number',
                slideType: 'text',
                title: 'text',
                speakerNotes: 'text',
                content: 'any',
              },
            ],
          },
        ],
      },
    ],
  },
  13: {
    overview: {
      examTitle: 'text',
      credentialName: 'text',
      examPurpose: 'text',
      totalDuration: 'text',
      deliveryModes: 'texts',
      permittedMaterials: 'text',
    },
    sectionA: [
      {
        questionId: 'text',
        type: 'text',
        questionText: 'text',
        options: 'texts',
        correctAnswer: 'text',
        correctOptionIndex: 'number',
        rationale: 'text',
        marks: 'number',
        bloomLevel: 'text',
        linkedMLOs: 'texts',
        linkedPLOs: 'texts',
      },
    ],
    sectionB: [
      {
        scenarioId: 'text',
        scenarioText: 'text',
        workplaceContext: 'text',
        questions: [
          {
            questionId: 'text',
            questionText: 'text',
            modelAnswer: 'text',
            marks: 'number',
            linkedMLOs: 'texts',
            linkedPLOs: 'texts',
          },
        ],
      },
    ],
    sectionC: [
      {
        taskId: 'text',
        taskDescription: 'text',
        instructions: 'texts',
        modelAnswer: 'text',
        assessmentCriteria: 'texts',
        marks: 'number',
        linkedMLOs: 'texts',
        linkedPLOs: 'texts',
      },
    ],
    integrityAndSecurity: 'text',
    accessibilityProvisions: 'text',
  },
  14: {
    inputs: {
      instructor: {
        name: 'text',
        email: 'text',
        title: 'text',
        preferredCommunication: 'text',
        expectedResponseTime: 'text',
        officeHours: 'text',
        officeLocation: 'text',
      },
      taInfo: { name: 'text', email: 'text', role: 'text' },
      courseNumber: 'text',
      semester: 'text',
      meetingPattern: 'text',
      meetingLocation: 'text',
      startDate: 'text',
      numWeeks: 'number',
      sessionsPerWeek: 'number',
      examSchedule: [{ name: 'text', date: 'text', weight: 'number', description: 'text' }],
      policies: {
        attendance: 'text',
        lateWork: 'text',
        technologyUse: 'text',
        communicationNorms: 'text',
        academicIntegrity: 'text',
        accessibility: 'text',
        gradingScale: 'text',
      },
    },
    generatedSections: { courseDescription: 'text' },
  },
};

/** Two names stored for one thing, by the age of the programme. An edit to one is an edit to both. */
const PARTNERS: Record<string, string> = {
  independentHours: 'selfStudyHours',
  selfStudyHours: 'independentHours',
  sequence: 'sequenceOrder',
  sequenceOrder: 'sequence',
  code: 'moduleCode',
  moduleCode: 'code',
  linkedKSCs: 'competencyLinks',
  competencyLinks: 'linkedKSCs',
};

/** The fields that identify an item, and those that name it when it has no identifier. */
export const IDS = [
  'id',
  'code',
  'moduleCode',
  'questionId',
  'scenarioId',
  'taskId',
  'lessonId',
].concat(['activityId', 'checkId', 'deckId']);
export const NAMES = ['title', 'term', 'name', 'criterionName', 'criterion', 'programName'].concat([
  'component',
  'levelName',
  'ploId',
  'questionNumber',
  'slideNumber',
  'stem',
  'text',
]);

export interface StepUpdate {
  step?: number;
  path?: string;
  action?: string;
  match?: Record<string, unknown>;
  index?: number;
  changes?: Record<string, unknown>;
  value?: unknown;
  item?: unknown;
}

// Stored steps are free-form documents.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const CUT_MARK = /… \[cut: \d+ characters in all\]/;

class Refused extends Error {}
const refuse = (why: string): never => {
  throw new Refused(why);
};

const has = (o: Json, k: string) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const isObject = (v: Json) =>
  !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);
const isShape = (f: Field): f is Shape => typeof f === 'object' && !Array.isArray(f);
const same = (a: Json, b: Json) => JSON.stringify(a) === JSON.stringify(b);
const low = (v: unknown) => String(v).trim().toLowerCase();
const short = (v: unknown) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 60 ? `${s.slice(0, 60)}…` : s;
};
const namesOf = (shape: Shape) => Object.keys(shape).join(', ');

/** What an item is called, for messages and for finding it again in a rewritten list. */
function labelOf(item: Json): string {
  if (!isObject(item)) return short(item);
  const key = [...IDS, ...NAMES].find((k) => item[k] !== undefined && item[k] !== '');
  return key ? short(String(item[key])) : 'an unnamed item';
}

/** The stored name(s) a field goes by on this item. */
function storedNames(item: Json, key: string, shape: Shape): string[] {
  const partner = PARTNERS[key];
  if (!partner || !has(shape, partner)) return [key];
  const held = [key, partner].filter((k) => has(item, k));
  return held.length ? held : [key];
}

// ---------------------------------------------------------------- values

/**
 * The answer key kept true to the options, or refused when the answer is not one of them.
 *
 * Older programmes keep a quiz answer as the place of the correct option, counted from 0, with
 * no correctOptionIndex beside it: 1,630 questions in 15 programmes on 23 December 2026. A new
 * answer given the same way was refused as "not one of the question's options". There the
 * answer is taken by its place and stays a number, which is what those programmes' screens and
 * Word files read.
 */
function settleAnswer(item: Json, given: Json, stored?: Json): Json {
  const options = item.options;
  if (!Array.isArray(options) || !options.length || !options.every((o) => typeof o === 'string'))
    return item;
  if (!has(given, 'options') && !has(given, 'correctAnswer') && !has(given, 'correctOptionIndex'))
    return item;
  const bare = (s: string) => low(s.replace(/^\s*[A-H][).:]\s*/, ''));
  const labelled = options.every((o: string) => /^\s*[A-H][).:]\s/.test(o));
  const byPlace = typeof stored?.correctAnswer === 'number' && !has(item, 'correctOptionIndex');
  let at = Number(item.correctOptionIndex);
  if (has(given, 'correctAnswer')) {
    const answer = String(item.correctAnswer);
    const letter = /^\s*([A-H])[).:]?\s*$/.exec(answer);
    at = letter
      ? letter[1].charCodeAt(0) - 65
      : options.findIndex((o: string) => bare(o) === bare(answer));
    if (byPlace && Number.isInteger(given.correctAnswer)) at = given.correctAnswer;
    if (at < 0 || at >= options.length)
      refuse(`the correct answer "${short(answer)}" is not one of the question's options`);
    if (byPlace) return { ...item, correctAnswer: at };
  }
  if (!Number.isInteger(at) || at < 0 || at >= options.length) return item;
  const text = options[at];
  return {
    ...item,
    correctAnswer: labelled ? text.replace(/^\s*[A-H][).:]\s*/, '') : text,
    correctOptionIndex: at,
  };
}

/** `incoming` laid over `stored`, checked against the field. Nothing stored is changed. */
function merged(stored: Json, incoming: Json, field: Field, label: string, kept: string[]): Json {
  if (field === 'any') return incoming;
  if (incoming === null && field === 'number') return null;
  if (field === 'text') {
    // The assistant is shown long texts cut (contentWithin); one written back cut would be lost.
    if (CUT_MARK.test(typeof incoming === 'string' ? incoming : JSON.stringify(incoming ?? '')))
      return refuse(`the new ${label} is only the part of the text the assistant was shown`);
    // Some texts are kept as a list on older programmes: a reading's focus areas in 15 of
    // them, a teaching note's answer guidance in 8. The assistant is shown the list and sent
    // one back, which was refused as "takes text". What is stored as a list stays a list.
    if (Array.isArray(stored)) {
      if (Array.isArray(incoming)) return incoming;
      if (typeof incoming === 'string' && stored.every((x) => typeof x === 'string'))
        return [incoming];
    }
    if (typeof incoming === 'string') return incoming;
    if (typeof incoming === 'number') return String(incoming);
    if (isObject(stored) && isObject(incoming)) return { ...stored, ...incoming };
    return refuse(`${label} takes text`);
  }
  if (field === 'number') {
    const n = typeof incoming === 'string' && incoming.trim() ? Number(incoming) : incoming;
    return typeof n === 'number' && Number.isFinite(n) ? n : refuse(`${label} takes a number`);
  }
  if (field === 'flag') {
    if (typeof incoming === 'boolean') return incoming;
    if (incoming === 'true' || incoming === 'false') return incoming === 'true';
    return refuse(`${label} takes true or false`);
  }
  if (field === 'texts') {
    if (!Array.isArray(incoming)) return refuse(`${label} takes a list of texts`);
    // A few older programmes hold objects in such a list (a teaching note's learning
    // objectives); theirs is taken in the shape it has.
    const objects = Array.isArray(stored) && stored.some(isObject);
    return incoming.map((x) =>
      typeof x === 'string' || typeof x === 'number'
        ? String(x)
        : objects && isObject(x)
          ? x
          : refuse(`${label} takes a list of texts`)
    );
  }
  return isShape(field)
    ? mergedObject(stored, incoming, field, label, kept)
    : mergedList(stored, incoming, field[0], label, kept);
}

function mergedObject(stored: Json, incoming: Json, shape: Shape, label: string, kept: string[]) {
  // Topics and activities are stored as plain strings on some programmes and as items on others.
  if (typeof incoming === 'string') {
    if (isObject(stored) && has(shape, 'title')) return { ...stored, title: incoming };
    if (typeof stored === 'string' || has(shape, 'title')) return incoming;
  }
  if (!isObject(incoming)) return refuse(`${label} takes an object with ${namesOf(shape)}`);
  if (typeof stored === 'string') {
    if (!has(shape, 'title')) stored = {};
    else if (same(Object.keys(incoming), ['title']) && typeof incoming.title === 'string')
      return incoming.title;
    else stored = { title: stored };
  }
  // { "creditFramework.credits": 40 } is a change to credits inside creditFramework.
  const given: Json = {};
  for (const [key, value] of Object.entries(incoming)) {
    const [head, ...rest] = key.split('.');
    if (!rest.length) given[key] = value;
    else given[head] = { ...(given[head] || {}), [rest.join('.')]: value };
  }
  const result: Json = { ...(stored || {}) };
  for (const [key, value] of Object.entries(given)) {
    if (!has(shape, key))
      refuse(`${label} has no editable field "${key}"; it has ${namesOf(shape)}`);
    for (const name of storedNames(stored, key, shape))
      result[name] = merged(stored?.[name], value, shape[name], `${label}.${key}`, kept);
  }
  return settleAnswer(result, given, stored);
}

/** Do these two describe the same item? By identifier when both have one, otherwise by name. */
function sameItem(a: Json, b: Json): boolean {
  if (!isObject(a) || !isObject(b)) {
    const text = (x: Json) => low(isObject(x) ? (x.title ?? '') : x);
    return text(a) === text(b);
  }
  for (const keys of [IDS, NAMES]) {
    const shared = keys.filter((k) => has(a, k) && has(b, k));
    if (shared.length) return low(a[shared[0]]) === low(b[shared[0]]);
  }
  return false;
}

/**
 * A rewritten list laid over the stored one, item by item, so the fields the writer was not
 * shown are kept. An item left out of the new list is kept too, and named to the author:
 * removing one takes a "delete".
 */
function mergedList(stored: Json, incoming: Json, shape: Shape, label: string, kept: string[]) {
  if (!Array.isArray(incoming)) return refuse(`${label} takes a list`);
  const old: Json[] = Array.isArray(stored) ? stored : [];
  const partner = incoming.map((x) => old.findIndex((o) => sameItem(o, x)));
  // A renamed item without an identifier is paired by its place when nothing else can be it.
  if (incoming.length === old.length)
    partner.forEach((p, i) => {
      if (p === -1 && !partner.includes(i)) partner[i] = i;
    });
  if (new Set(partner.filter((p) => p >= 0)).size !== partner.filter((p) => p >= 0).length)
    refuse(`two items of the new ${label} list are the same item`);
  const fresh = incoming.map((x, i) =>
    merged(old[partner[i]], x, shape, `${label} item "${labelOf(x)}"`, kept)
  );
  const left = old.map((_, i) => i).filter((i) => !partner.includes(i));
  if (!left.length) return fresh;
  kept.push(...left.map((i) => labelOf(old[i])));
  const next = old.slice();
  partner.forEach((p, i) => {
    if (p >= 0) next[p] = fresh[i];
  });
  return [...next, ...fresh.filter((_, i) => partner[i] === -1)];
}

// ---------------------------------------------------------------- places

/** One place a path leads to: holder[key], and the items passed on the way, outermost first. */
interface Place {
  holder: Json;
  key: string | number;
  field: Field;
  line: Json[];
  attach?: () => void;
}

const valueAt = (p: Place) => p.holder[p.key];

function placesFor(data: Json, step: number, path: string): Place[] {
  const parts = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);
  let places: Place[] = [{ holder: { data }, key: 'data', field: STEP_FIELDS[step], line: [] }];
  let soFar = `Step ${step}`;
  for (const part of parts) {
    const field = places[0].field;
    const list = Array.isArray(field) || field === 'texts';
    if (list && /^\d+$/.test(part)) {
      const inner = Array.isArray(field) ? field[0] : 'text';
      places = places
        .filter((p) => Array.isArray(valueAt(p)) && Number(part) < valueAt(p).length)
        .map((p) => {
          const items = valueAt(p);
          return {
            holder: items,
            key: Number(part),
            field: inner as Field,
            line: [...p.line, items[Number(part)]],
          };
        });
    } else {
      const shape = Array.isArray(field) ? field[0] : field;
      if (!isShape(shape) || !has(shape, part))
        refuse(
          `${soFar} has no editable field "${part}"${isShape(shape) ? `; it has ${namesOf(shape)}` : ''}`
        );
      const inside = (shape as Shape)[part];
      places = places.flatMap((p): Place[] => {
        const value = valueAt(p);
        if (Array.isArray(field))
          return (Array.isArray(value) ? value : [])
            .filter(isObject)
            .map((item: Json) => placeIn(item, part, inside, shape as Shape, [...p.line, item]));
        const holder = value ?? {};
        if (!isObject(holder)) return [];
        const place = placeIn(holder, part, inside, shape as Shape, p.line);
        if (value == null)
          place.attach = () => {
            p.holder[p.key] = holder;
            p.attach?.();
          };
        return [place];
      });
    }
    soFar = soFar.startsWith('Step') ? part : `${soFar}.${part}`;
    if (!places.length) refuse(`nothing is stored at ${soFar} to change`);
  }
  return places;
}

const placeIn = (holder: Json, key: string, field: Field, shape: Shape, line: Json[]): Place => ({
  holder,
  key: storedNames(holder, key, shape)[0],
  field,
  line,
});

const isIdKey = (key: string) => /(^|[a-z])(id|code)$/i.test(key);

/** Does this item, or one it sits in, answer to every part of the description? */
function answers(line: Json[], match: Record<string, unknown>, exact: boolean): boolean {
  return Object.entries(match).every(([key, wanted]) =>
    line.some((node) => {
      if (!isObject(node)) {
        if (isIdKey(key)) return false;
        return textFits(String(node), wanted, exact);
      }
      if (isIdKey(key))
        // An identifier is compared whole. "A1" is inside "A12", and an edit meant for
        // question A12 used to land on question A1.
        return [key, ...IDS].some((k) => has(node, k) && low(node[k]) === low(wanted));
      if (!has(node, key)) return false;
      const value = node[key];
      if (typeof value === 'number') return value === Number(wanted);
      if (typeof value === 'string') return textFits(value, wanted, exact);
      return same(value, wanted);
    })
  );
}

function textFits(value: string, wanted: unknown, exact: boolean): boolean {
  const a = low(value);
  const b = low(wanted);
  if (a === b) return true;
  return !exact && a.length > 3 && b.length > 3 && (a.includes(b) || b.includes(a));
}

/** The one candidate the change names; anything else is refused. */
function pick<T extends { line: Json[] }>(
  candidates: T[],
  match: Record<string, unknown> | undefined,
  where: string,
  exactOnly = false
): T {
  if (!match || !isObject(match) || !Object.keys(match).length)
    return candidates.length === 1 ? candidates[0] : refuse(`say which item of ${where} to change`);
  for (const exact of exactOnly ? [true] : [true, false]) {
    const hits = candidates.filter((c) => answers(c.line, match, exact));
    if (hits.length === 1) return hits[0];
    if (hits.length > 1)
      refuse(`${hits.length} items of ${where} match ${short(match)}; name one by its code or id`);
  }
  return refuse(`no item of ${where} matched ${short(match)}`);
}

// ---------------------------------------------------------------- one change

export type EditResult = { problem: string } | { kept: string[] };

/** Apply one change to a step's stored data, or say why it cannot be. */
export function applyStepEdit(step: number, data: Json, update: StepUpdate): EditResult {
  try {
    if (!STEP_FIELDS[step]) refuse(`Step ${step} cannot be edited here`);
    if (!isObject(update)) refuse('the change is empty');
    let path = String(update.path || '');
    // Step 2's attitudeItems is a copy of competencyItems, rewritten from it on every save.
    if (step === 2 && data.competencyItems?.length)
      path = path.replace(/^attitudeItems/, 'competencyItems');
    const { match, index } = update;
    const action =
      update.action ||
      (update.item !== undefined
        ? 'add'
        : update.changes
          ? 'update'
          : update.value !== undefined
            ? 'set'
            : '');
    if (!path && !update.changes) refuse('the change named nothing that can be edited');

    const where = path || `Step ${step}`;
    const places = placesFor(data, step, path);
    const isList = Array.isArray(places[0].field) || places[0].field === 'texts';
    const itemField: Field = Array.isArray(places[0].field) ? places[0].field[0] : 'text';
    const kept: string[] = [];
    const commit = (place: Place, next: Json) => {
      if (same(valueAt(place), next)) refuse(`${where} already holds that, so nothing changed`);
      place.holder[place.key] = next;
      place.attach?.();
    };

    /** The item of a list the change names, by its place or its description. */
    const itemPlace = (exactOnly = false): Place => {
      const candidates = places.flatMap((p) =>
        (Array.isArray(valueAt(p)) ? valueAt(p) : []).map(
          (item: Json, i: number): Place => ({
            holder: valueAt(p),
            key: i,
            field: itemField,
            line: [...p.line, item],
          })
        )
      );
      if (index === undefined) return pick(candidates, match, where, exactOnly);
      const place = places.length === 1 ? places[0] : pick(places, match, where, exactOnly);
      const items = valueAt(place) || [];
      if (!Number.isInteger(index) || index < 0 || index >= items.length)
        refuse(`${where} has no item number ${index}; it has ${items.length}`);
      return { holder: items, key: index, field: itemField, line: [...place.line, items[index]] };
    };

    if (action === 'add') {
      if (!isList) refuse(`${where} is not a list, so nothing can be added to it`);
      const place = places.length === 1 ? places[0] : pick(places, match, where);
      const payload = update.item ?? update.value ?? update.changes;
      if (payload === undefined || payload === '') refuse('the change holds nothing to add');
      const items: Json[] = valueAt(place) || [];
      let item = merged(undefined, payload, itemField, `new item of ${where}`, kept);
      if (isShape(itemField) && has(itemField, 'id') && isObject(item)) {
        const taken = !item.id || items.some((x) => low(x?.id) === low(item.id));
        const named = item.code && !items.some((x) => low(x?.id) === low(item.code));
        if (taken)
          item = {
            ...item,
            id: named
              ? item.code
              : `${path.split('.').pop()}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          };
      }
      if (
        items.some((x) =>
          isObject(item) ? !!item.code && low(x?.code) === low(item.code) : same(x, item)
        )
      )
        refuse(`${where} already has "${labelOf(isObject(item) ? { code: item.code } : item)}"`);
      const at = Number.isInteger(index) && index >= 0 ? index : items.length;
      commit(place, [...items.slice(0, at), item, ...items.slice(at)]);
      return { kept };
    }

    if (action === 'delete' || action === 'remove') {
      if (!isList) refuse(`${where} is not a list, so nothing can be deleted from it`);
      const target = itemPlace(true);
      target.holder.splice(target.key as number, 1);
      return { kept };
    }

    if (action !== 'update' && action !== 'set')
      refuse(`"${action}" is not something that can be done to ${where}`);
    const payload = update.changes ?? update.value ?? update.item;
    if (payload === undefined) refuse('the change holds no new value');

    // A change to one item of the list, or to the whole list or value the path names.
    const wholeList = isList && Array.isArray(payload);
    const target =
      isList && (index !== undefined || (match && !wholeList) || !wholeList)
        ? wholeList && index === undefined
          ? pick(places, match, where)
          : itemPlace()
        : places.length === 1
          ? places[0]
          : pick(places, match, where);
    if (isObject(payload) && !Object.keys(payload).length) refuse('the change holds no new value');
    commit(target, merged(valueAt(target), payload, target.field, where, kept));
    return { kept };
  } catch (error) {
    if (error instanceof Refused) return { problem: error.message };
    throw error;
  }
}

// ---------------------------------------------------------------- what the assistant is told

const outline = (field: Field, indent: string): string => {
  if (field === 'texts') return 'list of texts';
  if (field === 'flag') return 'true or false';
  if (typeof field === 'string') return field;
  const [shape, open] = Array.isArray(field) ? [field[0], 'list of '] : [field, ''];
  const inner = `${indent}  `;
  const simple = Object.entries(shape).filter(([, f]) => typeof f === 'string');
  const nested = Object.entries(shape).filter(([, f]) => typeof f !== 'string');
  const lines = [
    ...(simple.length
      ? [simple.map(([k, f]) => (f === 'text' ? k : `${k} (${outline(f, '')})`)).join(', ')]
      : []),
    ...nested.map(([k, f]) => `${k}: ${outline(f, inner)}`),
  ];
  return `${open}{\n${lines.map((l) => inner + l).join('\n')}\n${indent}}`;
};

/** Every editable field of a step, by its stored name, for the chat's prompt. */
export const stepFieldGuide = (step: number): string => outline(STEP_FIELDS[step], '');

/** The step's stored content, cut down to the fields that can be edited. */
export function editableContent(step: number, data: Json): Json {
  const keep = (value: Json, field: Field): Json => {
    if (value === undefined || value === null || typeof field === 'string') return value;
    if (Array.isArray(field))
      return Array.isArray(value) ? value.map((x) => keep(x, field[0])) : value;
    if (!isObject(value)) return value;
    return Object.fromEntries(
      Object.entries(field)
        .filter(([k]) => value[k] !== undefined && value[k] !== null)
        .map(([k, f]) => [k, keep(value[k], f)])
    );
  };
  return keep(data, STEP_FIELDS[step]);
}

/** Identifiers and names only, so a change can still name an item whose text is not shown. */
export function contentIndex(step: number, data: Json): Json {
  const brief = (value: Json, field: Field): Json => {
    if (!Array.isArray(field) && !isShape(field)) return undefined;
    if (Array.isArray(field))
      return (Array.isArray(value) ? value : []).map((x) =>
        typeof x === 'string' ? x.slice(0, 80) : brief(x, field[0])
      );
    const out: Json = {};
    for (const [k, f] of Object.entries(field)) {
      const v = value?.[k];
      if (v === undefined || v === null || v === '') continue;
      if (typeof f !== 'string') {
        const inner = brief(v, f);
        if (Array.isArray(inner) ? inner.length : Object.keys(inner || {}).length) out[k] = inner;
      } else if ([...IDS, 'moduleId'].includes(k)) out[k] = v;
      else if ([...NAMES, 'questionText', 'taskDescription', 'promptText'].includes(k))
        out[k] = typeof v === 'string' ? v.slice(0, 80) : v;
    }
    return out;
  };
  return brief(data, STEP_FIELDS[step]);
}

/** The step's content with its long texts cut until it fits, each cut marked where it falls. */
export function contentWithin(
  step: number,
  data: Json,
  maxChars: number
): { content: Json; cut: boolean } {
  const whole = editableContent(step, data);
  if (JSON.stringify(whole).length <= maxChars) return { content: whole, cut: false };
  let content = whole;
  for (const limit of [1200, 600, 300, 150, 80]) {
    const clip = (v: Json): Json =>
      typeof v === 'string'
        ? v.length > limit
          ? `${v.slice(0, limit)}… [cut: ${v.length} characters in all]`
          : v
        : Array.isArray(v)
          ? v.map(clip)
          : isObject(v)
            ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clip(x)]))
            : v;
    content = clip(whole);
    if (JSON.stringify(content).length <= maxChars) break;
  }
  return { content, cut: true };
}

'use client';

import ApprovalOverridePanel from './ApprovalOverridePanel';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useSubmitStep10, useApproveStep10 } from '@/hooks/useWorkflow';
import { useStep10Status } from '@/hooks/useStep10Status';
import { useQueryClient } from '@tanstack/react-query';
import { useStep10Module } from '@/hooks/useStep10Module';
import { isModuleComplete, lessonsHeld } from '@/lib/step10Completion';
import { api } from '@/lib/api';
import { CurriculumWorkflow, LessonPlan } from '@/types/workflow';
import { isStepDone } from '@/lib/stepGating';
import { orderByStep4 } from '@/lib/moduleOrder';
import { stepEstimateRange } from '@/contexts/GenerationContext';
import { EditTarget } from './EditWithAIButton';
import StepDownloadButton from './StepDownloadButton';
import FacultyGuideDownloadButton from './FacultyGuideDownloadButton';
import { toast } from '@/stores/toastStore';
import { formatAuthorList } from '@/lib/citation';
import { validationFrame } from '@/lib/validationFrame';

interface Props {
  workflow: CurriculumWorkflow;
  onComplete: () => void;
  onRefresh: () => void;
  onOpenCanvas?: (target: EditTarget) => void;
}

// Lesson Plan Edit Modal Component
function LessonPlanEditModal({
  lesson,
  onSave,
  onCancel,
  isSaving,
}: {
  lesson: LessonPlan;
  onSave: (updatedLesson: LessonPlan) => void;
  onCancel: () => void;
  isSaving: boolean;
}) {
  const [lessonTitle, setLessonTitle] = useState(lesson.lessonTitle || '');
  const [duration, setDuration] = useState(lesson.duration || 90);
  const [objectives, setObjectives] = useState<string[]>(lesson.objectives || []);
  const [pedagogicalGuidance, setPedagogicalGuidance] = useState(
    lesson.instructorNotes?.pedagogicalGuidance || ''
  );
  const [pacingSuggestions, setPacingSuggestions] = useState(
    lesson.instructorNotes?.pacingSuggestions || ''
  );
  const [adaptationOptions, setAdaptationOptions] = useState<string[]>(
    lesson.instructorNotes?.adaptationOptions || []
  );
  const [estimatedEffort, setEstimatedEffort] = useState(
    lesson.independentStudy?.estimatedEffort || 120
  );
  const [objectiveInput, setObjectiveInput] = useState('');
  const [adaptationInput, setAdaptationInput] = useState('');

  const handleSave = () => {
    onSave({
      ...lesson,
      lessonTitle,
      duration,
      objectives,
      instructorNotes: {
        ...lesson.instructorNotes,
        pedagogicalGuidance,
        pacingSuggestions,
        adaptationOptions,
      },
      independentStudy: {
        ...lesson.independentStudy,
        estimatedEffort,
      },
    });
  };

  const addObjective = () => {
    if (objectiveInput.trim()) {
      setObjectives([...objectives, objectiveInput.trim()]);
      setObjectiveInput('');
    }
  };

  const removeObjective = (index: number) => {
    setObjectives(objectives.filter((_, i) => i !== index));
  };

  const addAdaptation = () => {
    if (adaptationInput.trim()) {
      setAdaptationOptions([...adaptationOptions, adaptationInput.trim()]);
      setAdaptationInput('');
    }
  };

  const removeAdaptation = (index: number) => {
    setAdaptationOptions(adaptationOptions.filter((_, i) => i !== index));
  };

  return (
    <div className="fixed inset-0 bg-teal-900/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl border border-teal-200 w-full max-w-4xl max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-teal-200">
          <h3 className="text-lg font-semibold text-teal-800 flex items-center gap-2">
            Edit <span className="text-teal-600">Lesson Plan</span>
          </h3>
        </div>

        <div className="p-6 space-y-5">
          {/* Lesson Title */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">Lesson Title</label>
            <input
              type="text"
              value={lessonTitle}
              onChange={(e) => setLessonTitle(e.target.value)}
              className="w-full px-4 py-3 bg-teal-50/50 border border-slate-600 rounded-lg text-teal-800 placeholder-slate-500 focus:outline-none focus:border-teal-500"
              placeholder="Enter lesson title..."
            />
          </div>

          {/* Duration */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">
              Duration (minutes)
            </label>
            <input
              type="number"
              value={duration}
              onChange={(e) => setDuration(parseInt(e.target.value) || 90)}
              min="30"
              max="180"
              className="w-full px-4 py-3 bg-teal-50/50 border border-slate-600 rounded-lg text-teal-800 placeholder-slate-500 focus:outline-none focus:border-teal-500"
              placeholder="90"
            />
          </div>

          {/* Learning Objectives */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">
              Learning Objectives
            </label>
            <div className="flex gap-2 mb-2">
              <input
                type="text"
                value={objectiveInput}
                onChange={(e) => setObjectiveInput(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && (e.preventDefault(), addObjective())}
                className="flex-1 px-4 py-2 bg-teal-50/50 border border-slate-600 rounded-lg text-teal-800 placeholder-slate-500 focus:outline-none focus:border-teal-500"
                placeholder="Add a learning objective..."
              />
              <button
                type="button"
                onClick={addObjective}
                className="px-4 py-2 bg-teal-500/20 text-teal-600 rounded-lg hover:bg-teal-500/30 transition-colors"
              >
                Add
              </button>
            </div>
            {objectives.length > 0 && (
              <div className="space-y-2">
                {objectives.map((objective, i) => (
                  <div key={i} className="flex items-start gap-2 p-2 bg-teal-50/50 rounded">
                    <span className="text-sm text-teal-700 flex-1">{objective}</span>
                    <button
                      type="button"
                      onClick={() => removeObjective(i)}
                      className="text-teal-500 hover:text-red-400"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Pedagogical Guidance */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">
              Pedagogical Guidance
            </label>
            <textarea
              value={pedagogicalGuidance}
              onChange={(e) => setPedagogicalGuidance(e.target.value)}
              rows={3}
              className="w-full px-4 py-3 bg-teal-50/50 border border-slate-600 rounded-lg text-teal-800 placeholder-slate-500 focus:outline-none focus:border-teal-500 resize-none"
              placeholder="Teaching approach and methodology guidance..."
            />
          </div>

          {/* Pacing Suggestions */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">
              Pacing Suggestions
            </label>
            <textarea
              value={pacingSuggestions}
              onChange={(e) => setPacingSuggestions(e.target.value)}
              rows={2}
              className="w-full px-4 py-3 bg-teal-50/50 border border-slate-600 rounded-lg text-teal-800 placeholder-slate-500 focus:outline-none focus:border-teal-500 resize-none"
              placeholder="Timing and pacing recommendations..."
            />
          </div>

          {/* Adaptation Options */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">
              Adaptation Options
            </label>
            <div className="flex gap-2 mb-2">
              <input
                type="text"
                value={adaptationInput}
                onChange={(e) => setAdaptationInput(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && (e.preventDefault(), addAdaptation())}
                className="flex-1 px-4 py-2 bg-teal-50/50 border border-slate-600 rounded-lg text-teal-800 placeholder-slate-500 focus:outline-none focus:border-teal-500"
                placeholder="Add an adaptation option..."
              />
              <button
                type="button"
                onClick={addAdaptation}
                className="px-4 py-2 bg-teal-500/20 text-teal-600 rounded-lg hover:bg-teal-500/30 transition-colors"
              >
                Add
              </button>
            </div>
            {adaptationOptions.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {adaptationOptions.map((option, i) => (
                  <span
                    key={i}
                    className="px-3 py-1 bg-teal-100 text-teal-700 rounded-full text-sm flex items-center gap-2"
                  >
                    {option}
                    <button
                      type="button"
                      onClick={() => removeAdaptation(i)}
                      className="text-teal-500 hover:text-red-400"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Independent Study Effort */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">
              Independent Study Effort (minutes)
            </label>
            <input
              type="number"
              value={estimatedEffort}
              onChange={(e) => setEstimatedEffort(parseInt(e.target.value) || 120)}
              min="30"
              max="300"
              className="w-full px-4 py-3 bg-teal-50/50 border border-slate-600 rounded-lg text-teal-800 placeholder-slate-500 focus:outline-none focus:border-teal-500"
              placeholder="120"
            />
          </div>
        </div>

        <div className="p-6 border-t border-teal-200 flex justify-end gap-3">
          <button
            onClick={onCancel}
            disabled={isSaving}
            className="px-5 py-2.5 text-teal-600 hover:text-teal-800 transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={isSaving || !lessonTitle.trim()}
            className="px-5 py-2.5 bg-gradient-to-r from-teal-500 to-teal-600 hover:from-cyan-400 hover:to-blue-500 text-teal-800 font-medium rounded-lg transition-all disabled:opacity-50 flex items-center gap-2"
          >
            {isSaving ? (
              <>
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                Saving...
              </>
            ) : (
              'Save Changes'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// Progress Panel Component - Shows detailed job status
function GenerationProgressPanel({
  status,
  isExpanded,
  onToggle,
  error,
  onRetry,
  retryCount,
  maxRetries,
}: {
  status: any;
  isExpanded: boolean;
  onToggle: () => void;
  error: string | null;
  onRetry: () => void;
  retryCount: number;
  maxRetries: number;
}) {
  if (!status) return null;

  const progressPercentage =
    status.totalModules > 0 ? Math.round((status.modulesGenerated / status.totalModules) * 100) : 0;

  const isGenerating = status.status === 'in_progress' || (status.jobs?.active ?? 0) > 0;
  const hasFailed = status.status === 'failed' || (status.jobs?.failed ?? 0) > 0;

  return (
    <div
      className={`rounded-xl border transition-all ${
        hasFailed
          ? 'bg-red-500/10 border-red-500/30'
          : isGenerating
            ? 'bg-teal-500/10 border-teal-500/30'
            : 'bg-emerald-500/10 border-emerald-500/30'
      }`}
    >
      {/* Simple Progress Bar (Always Visible) */}
      <div className="p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-3">
            {isGenerating ? (
              <div className="w-8 h-8 rounded-full bg-teal-500/20 flex items-center justify-center">
                <div className="w-5 h-5 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : hasFailed ? (
              <div className="w-8 h-8 rounded-full bg-red-500/20 flex items-center justify-center">
                <svg
                  className="w-5 h-5 text-red-400"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </div>
            ) : (
              <div className="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center">
                <svg
                  className="w-5 h-5 text-emerald-400"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M5 13l4 4L19 7"
                  />
                </svg>
              </div>
            )}
            <div>
              <p
                className={`font-medium ${hasFailed ? 'text-red-400' : isGenerating ? 'text-teal-600' : 'text-emerald-400'}`}
              >
                {hasFailed
                  ? 'Generation Failed'
                  : isGenerating
                    ? 'Generating...'
                    : 'Generation Complete'}
              </p>
              <p className="text-xs text-teal-600">
                {status.modulesGenerated} of {status.totalModules} modules complete
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`text-lg font-bold ${hasFailed ? 'text-red-400' : isGenerating ? 'text-teal-600' : 'text-emerald-400'}`}
            >
              {progressPercentage}%
            </span>
            <button
              onClick={onToggle}
              className="p-1 hover:bg-white/10 rounded transition-colors"
              title={isExpanded ? 'Collapse details' : 'Expand details'}
            >
              <svg
                className={`w-5 h-5 text-teal-600 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 9l-7 7-7-7"
                />
              </svg>
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="relative h-2 bg-teal-100 rounded-full overflow-hidden">
          <div
            className={`absolute inset-y-0 left-0 transition-all duration-500 ${
              hasFailed
                ? 'bg-red-500'
                : isGenerating
                  ? 'bg-gradient-to-r from-cyan-500 to-blue-500'
                  : 'bg-emerald-500'
            }`}
            style={{ width: `${progressPercentage}%` }}
          />
          {isGenerating && (
            <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent animate-shimmer" />
          )}
        </div>

        {/* Error Message */}
        {error && (
          <div className="mt-3 flex items-center justify-between bg-red-500/10 rounded-lg p-3">
            <p className="text-sm text-red-400">{error}</p>
            <button
              onClick={onRetry}
              className="px-3 py-1 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded text-sm font-medium transition-colors"
            >
              Retry
            </button>
          </div>
        )}

        {/* Retry indicator */}
        {retryCount > 0 && retryCount <= maxRetries && !error && (
          <p className="text-xs text-amber-400 mt-2">
            Connection issue. Retrying... ({retryCount}/{maxRetries})
          </p>
        )}
      </div>

      {/* Detailed Status (Expandable) */}
      {isExpanded && status.jobs && (
        <div className="px-4 pb-4 border-t border-teal-200/50 pt-4">
          <div className="grid grid-cols-4 gap-3 mb-4">
            <div className="bg-white/50 rounded-lg p-3 text-center">
              <p className="text-2xl font-bold text-teal-800">{status.jobs.total}</p>
              <p className="text-xs text-teal-500">Total Jobs</p>
            </div>
            <div className="bg-white/50 rounded-lg p-3 text-center">
              <p className="text-2xl font-bold text-teal-600">{status.jobs.active}</p>
              <p className="text-xs text-teal-500">Active</p>
            </div>
            <div className="bg-white/50 rounded-lg p-3 text-center">
              <p className="text-2xl font-bold text-emerald-400">{status.jobs.completed}</p>
              <p className="text-xs text-teal-500">Completed</p>
            </div>
            <div className="bg-white/50 rounded-lg p-3 text-center">
              <p className="text-2xl font-bold text-red-400">{status.jobs.failed}</p>
              <p className="text-xs text-teal-500">Failed</p>
            </div>
          </div>

          {/* Job Details */}
          {status.jobs.details && status.jobs.details.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-teal-600 font-medium mb-2">Job Details:</p>
              {status.jobs.details.map((job: any) => (
                <div
                  key={job.jobId}
                  className={`flex items-center justify-between p-2 rounded text-xs ${
                    job.state === 'active'
                      ? 'bg-teal-500/10 text-teal-600'
                      : job.state === 'completed'
                        ? 'bg-emerald-500/10 text-emerald-400'
                        : job.state === 'failed'
                          ? 'bg-red-500/10 text-red-400'
                          : 'bg-white/50 text-teal-600'
                  }`}
                >
                  <span>Module {job.moduleIndex + 1}</span>
                  <span className="capitalize">{job.state}</span>
                </div>
              ))}
            </div>
          )}

          {/* Estimated Time */}
          {isGenerating && (
            <p className="text-xs text-teal-600 mt-3 text-center">
              Estimated time remaining: ~{(status.totalModules - status.modulesGenerated) * 5}{' '}
              minutes
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default function Step10View({ workflow, onComplete, onRefresh }: Props) {
  const submitStep10 = useSubmitStep10();
  const approveStep10 = useApproveStep10();
  const [error, setError] = useState<string | null>(null);
  // What the step's own checks found when approval was refused (ApprovalOverridePanel).
  const [overrideIssues, setOverrideIssues] = useState<string[] | null>(null);
  const [selectedModule, setSelectedModule] = useState<string | null>(null);
  const [selectedLesson, setSelectedLesson] = useState<string | null>(null);
  const [generatingModuleId, setGeneratingModuleId] = useState<string | null>(null);
  const [isProgressExpanded, setIsProgressExpanded] = useState(false);

  // Edit state for lesson plans
  const [editingLesson, setEditingLesson] = useState<LessonPlan | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Lessons are cached per module, so refetching the workflow alone would leave an edited or
  // regenerated module showing the version fetched before the change.
  const queryClient = useQueryClient();
  const refreshLessons = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['workflow', workflow._id, 'step10'] }),
    [queryClient, workflow._id]
  );

  // Track if we've already shown completion notification
  const hasShownCompletionRef = useRef(false);

  // Module Details panel — referenced so "View Details" can scroll to it
  const moduleDetailsRef = useRef<HTMLDivElement | null>(null);

  const handleViewDetails = (moduleId: string) => {
    setSelectedModule(moduleId);
    setSelectedLesson(null);
    // Defer to next tick so React can render the Module Details panel before we scroll.
    requestAnimationFrame(() => {
      moduleDetailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  // Use the Step 10 status hook for polling
  const {
    status: step10Status,
    loading: statusLoading,
    error: statusError,
    isPolling,
    isGenerationActive,
    startPolling,
    stopPolling: _stopPolling,
    retry: retryPolling,
    retryCount,
    maxRetries,
    refresh: refreshStatus,
  } = useStep10Status(workflow._id, {
    pollInterval: 10000,
    maxRetries: 3,
    autoStart: true,
    onComplete: () => {
      if (!hasShownCompletionRef.current) {
        hasShownCompletionRef.current = true;
        toast.success(
          'All Modules Generated!',
          'All lesson plans have been generated successfully.'
        );
        onRefresh();
      }
    },
    onModuleComplete: async () => {
      // Refresh workflow data after each individual module completes
      // Clear generating state so UI unlocks the next module
      setGeneratingModuleId(null);
      await refreshLessons();
      await onRefresh();
    },
    onFailed: (errorMsg) => {
      toast.error(
        'Generation Failed',
        errorMsg || 'An error occurred during generation. Please try again.'
      );
      setGeneratingModuleId(null);
    },
  });

  // Detect ongoing generation on mount
  useEffect(() => {
    const detectOngoingGeneration = async () => {
      if (step10Status?.status === 'in_progress' || (step10Status?.jobs?.active ?? 0) > 0) {
        // Find which module is being generated
        const activeJob = step10Status?.jobs?.details?.find(
          (j: any) => j.state === 'active' || j.state === 'waiting'
        );
        if (activeJob) {
          const moduleIndex = activeJob.moduleIndex;
          const module = workflow.step4?.modules?.[moduleIndex];
          if (module) {
            setGeneratingModuleId(module.id);
            toast.info(
              'Generation in Progress',
              `Module ${moduleIndex + 1} is currently being generated...`
            );
          }
        }
      }
    };

    detectOngoingGeneration();
  }, [step10Status, workflow.step4?.modules]);

  // Sync generation state with backend status
  useEffect(() => {
    if (step10Status && generatingModuleId) {
      const isActive =
        step10Status.status === 'in_progress' || (step10Status.jobs?.active ?? 0) > 0;

      if (!isActive) {
        // Only clear generating state once the workflow data actually has the module
        const hasModuleData = workflow.step10?.moduleLessonPlans?.some(
          (m) => m.moduleId === generatingModuleId
        );
        if (hasModuleData || step10Status.status === 'failed') {
          setGeneratingModuleId(null);
        }
      }
    }
  }, [step10Status, generatingModuleId, workflow.step10?.moduleLessonPlans]);

  // Handle module generation
  const handleGenerateModule = useCallback(
    async (moduleId: string, moduleIndex: number) => {
      setError(null);
      setGeneratingModuleId(moduleId);
      hasShownCompletionRef.current = false;

      try {
        console.log('[Step10] Starting generation for module:', moduleId, 'index:', moduleIndex);

        // Call the API to start generation
        await submitStep10.mutateAsync(workflow._id);

        // Start polling to track progress (don't mark as complete immediately!)
        startPolling();

        toast.info(
          'Generation Started',
          `Module ${moduleIndex + 1} generation has started. This usually takes ${stepEstimateRange(10).replace(' per module', '')}.`
        );
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : 'Failed to start generation';
        console.error('[Step10] Failed to start generation:', err);
        setError(errorMessage);
        setGeneratingModuleId(null);
        toast.error('Generation Failed', errorMessage);
      }
    },
    [workflow._id, submitStep10, startPolling]
  );

  // Legacy handleGenerate for the main button — find the first ungenerated module
  const handleGenerate = useCallback(async () => {
    const modules = workflow.step4?.modules || [];
    const plans = workflow.step10?.moduleLessonPlans || [];
    const byId = new Map(plans.map((m: any) => [m.moduleId, m]));
    const byCode = new Map(
      plans.filter((m: any) => m.moduleCode).map((m: any) => [m.moduleCode, m])
    );
    // The first module that is not FINISHED, so a module left half-written by an interruption
    // is returned to rather than skipped for ever.
    const nextModuleIndex = modules.findIndex(
      (m) =>
        !isModuleComplete(
          m,
          byId.get(m.id) || byCode.get(m.code),
          workflow.step10?.plannedLessonCounts
        )
    );

    if (nextModuleIndex === -1) {
      setError('No more modules to generate');
      return;
    }

    await handleGenerateModule(modules[nextModuleIndex].id, nextModuleIndex);
  }, [workflow.step4?.modules, workflow.step10?.moduleLessonPlans, handleGenerateModule]);

  // Handle editing a lesson plan
  const handleEditLesson = (lesson: LessonPlan) => {
    setEditingLesson(lesson);
  };

  // Handle saving edited lesson plan
  // "Add Lesson" — manually append a lesson to a module that's missing some.
  const [addLessonFor, setAddLessonFor] = useState<{
    moduleId: string;
    moduleCode: string;
  } | null>(null);
  const [isAddingLesson, setIsAddingLesson] = useState(false);

  const handleAddLesson = async (title: string, durationMin: number) => {
    if (!addLessonFor) return;
    setIsAddingLesson(true);
    setError(null);
    try {
      await api.post(
        `/api/v3/workflow/${workflow._id}/step10/module/${addLessonFor.moduleId}/lesson`,
        {
          lessonTitle: title.trim() || 'New lesson',
          duration: durationMin,
        }
      );
      setAddLessonFor(null);
      toast.success('Lesson added', 'You can now open the module to edit its details.');
      await refreshLessons();
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to add lesson';
      setError(msg);
      toast.error('Add failed', msg);
    } finally {
      setIsAddingLesson(false);
    }
  };

  const handleSaveLesson = async (updatedLesson: LessonPlan) => {
    setIsSavingEdit(true);
    setError(null);

    console.log('[Step10] Saving lesson plan:', {
      workflowId: workflow._id,
      lessonId: updatedLesson.lessonId,
      lessonTitle: updatedLesson.lessonTitle,
    });

    try {
      const payload = {
        lessonTitle: updatedLesson.lessonTitle,
        duration: updatedLesson.duration,
        objectives: updatedLesson.objectives,
        instructorNotes: updatedLesson.instructorNotes,
        independentStudy: updatedLesson.independentStudy,
      };

      console.log('[Step10] Sending PUT request with payload:', payload);

      const response = await api.put(
        `/api/v3/workflow/${workflow._id}/step10/lesson/${updatedLesson.lessonId}`,
        payload
      );

      console.log('[Step10] ✅ Save response:', response.data);

      // Close modal first
      setEditingLesson(null);

      toast.success('Lesson Plan Saved', 'Your changes have been saved successfully.');

      // Force refresh the workflow data
      console.log('[Step10] Refreshing workflow data...');
      await refreshLessons();
      await onRefresh();
      console.log('[Step10] ✅ Refresh complete');
    } catch (err) {
      console.error('[Step10] ❌ Error saving lesson plan:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to save lesson plan';
      setError(errorMessage);
      toast.error('Save Failed', errorMessage);
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Handle canceling edit
  const handleCancelEdit = () => {
    setEditingLesson(null);
  };

  // Handle deleting a lesson plan — confirmed inline.
  const handleDeleteLesson = async (lesson: LessonPlan) => {
    if (
      !confirm(
        `Delete "Lesson ${lesson.lessonNumber}: ${lesson.lessonTitle}"?\n\n` +
          'Remaining lessons in the module will be renumbered.'
      )
    ) {
      return;
    }
    setError(null);
    try {
      await api.delete(`/api/v3/workflow/${workflow._id}/step10/lesson/${lesson.lessonId}`);
      toast.success('Lesson deleted', 'The lesson has been removed.');
      await refreshLessons();
      await onRefresh();
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to delete lesson';
      setError(errorMessage);
      toast.error('Delete failed', errorMessage);
    }
  };

  // Regenerate one module's lesson plans (e.g. after editing the module title in Step 4)
  const [regeneratingModuleId, setRegeneratingModuleId] = useState<string | null>(null);
  const handleRegenerateModule = async (moduleId: string, moduleTitle: string) => {
    if (
      !confirm(
        `Regenerate lesson plans for "${moduleTitle}"?\n\nThis will replace the existing lesson plans for this module with fresh AI-generated ones. The current version is saved to Version history (clock icon at the top of this step) so you can restore it any time. It usually takes ${stepEstimateRange(10).replace(' per module', '')}.\n\nContinue?`
      )
    ) {
      return;
    }

    setError(null);
    setRegeneratingModuleId(moduleId);
    try {
      const response = await api.post(
        `/api/v3/workflow/${workflow._id}/step10/module/${moduleId}/regenerate`
      );

      if (!response.data?.success) {
        throw new Error(response.data?.error || 'Failed to start regeneration');
      }

      toast.info(
        'Regeneration Started',
        `The module lesson plans are being regenerated. This usually takes ${stepEstimateRange(10).replace(' per module', '')}.`
      );

      // Reflect the in-progress state immediately and start polling
      setGeneratingModuleId(moduleId);
      hasShownCompletionRef.current = false;
      startPolling();
      await refreshLessons();
      await onRefresh();
    } catch (err: any) {
      const message = err?.response?.data?.error || err?.message || 'Failed to regenerate module';
      setError(message);
      toast.error('Regeneration Failed', message);
    } finally {
      setRegeneratingModuleId(null);
    }
  };

  // Handle approving Step 10
  const handleApprove = async (overrideReason?: string) => {
    setError(null);
    try {
      await approveStep10.mutateAsync({ id: workflow._id, overrideReason });
      setOverrideIssues(null);
      toast.success('Step 10 Approved!', 'Proceeding to PowerPoint generation...');
      onComplete();
    } catch (err: any) {
      // The step failed its own checks: show them, with a way to approve with a reason.
      if (err?.code === 'OVERRIDE_REQUIRED') {
        setOverrideIssues(err.details || []);
        return;
      }
      console.error('Failed to approve Step 10:', err);
      setError(err.message || 'Failed to approve Step 10');
      toast.error('Approval Failed', err.message || 'Failed to approve Step 10');
    }
  };

  const hasStep10Data = workflow.step10 && (workflow.step10.moduleLessonPlans?.length ?? 0) > 0;
  const validation = workflow.step10?.validation;
  // Decks Step 11 actually generated, by deck id and lesson id. Every lesson carries a
  // pptDeckRef from the moment it is planned, so the reference alone does not mean a deck exists.
  const generatedDeckIds = new Set<string>(
    (workflow.step11?.modulePPTDecks || []).flatMap((module) =>
      (module?.pptDecks || []).flatMap(
        (deck) => [deck?.deckId, deck?.lessonId].filter(Boolean) as string[]
      )
    )
  );
  // The panel's colour follows its worst check; case studies count only when they are required.
  const validationPanel = validationFrame(
    validation
      ? [
          validation.allModulesHaveLessonPlans,
          validation.allLessonDurationsValid,
          validation.totalHoursMatch,
          validation.allMLOsCovered,
          ...((workflow.step8 as { notRequired?: unknown } | undefined)?.notRequired
            ? []
            : [validation.caseStudiesIntegrated]),
          validation.assessmentsIntegrated,
        ]
      : []
  );
  const isApproved = !!workflow.step10?.approvedAt;

  // Step 9 done — drift-tolerant gate (status alone breaks once workflow
  // advances past 'step10_*'). See packages/frontend/src/lib/stepGating.ts.
  const isStep9Approved = isStepDone(workflow, 9);

  // Build a lookup of completed modules — handles duplicates and supports
  // matching by moduleId OR moduleCode (fallback for ID mismatches)
  const completedModuleSet = new Set<string>();
  const completedByCode = new Map<string, any>();
  const planByModuleId = new Map<string, any>();
  (workflow.step10?.moduleLessonPlans || []).forEach((mp: any) => {
    if (mp.moduleId) {
      completedModuleSet.add(mp.moduleId);
      planByModuleId.set(mp.moduleId, mp);
    }
    if (mp.moduleCode) completedByCode.set(mp.moduleCode, mp);
  });

  const totalModules = workflow.step4?.modules?.length || 0;
  // Count unique modules that match a step4 module (by id or code)
  const completedFromWorkflow = (workflow.step4?.modules || []).filter((m) =>
    isModuleComplete(
      m,
      planByModuleId.get(m.id) || completedByCode.get(m.code),
      workflow.step10?.plannedLessonCounts
    )
  ).length;
  // Use the higher of workflow state vs polling status to avoid stale-state locking
  const completedModules = Math.max(completedFromWorkflow, step10Status?.modulesGenerated ?? 0);
  const _isIncomplete = hasStep10Data && completedModules < totalModules;
  const isAllModulesComplete = hasStep10Data && completedModules >= totalModules;

  // Determine if currently generating — only true when a job is actually running
  const isCurrentlyGenerating =
    generatingModuleId !== null ||
    submitStep10.isPending ||
    step10Status?.status === 'in_progress' ||
    (step10Status?.jobs?.active ?? 0) > 0;

  // Auto-select first module if none selected
  useEffect(() => {
    if (hasStep10Data && !selectedModule && workflow.step10?.moduleLessonPlans?.length) {
      setSelectedModule(workflow.step10.moduleLessonPlans[0].moduleId);
    }
  }, [hasStep10Data, selectedModule, workflow.step10]);

  // The workflow response carries stubs — module name, hours, lesson count — so the lessons
  // for whichever module is open are fetched on their own. Loading all 46 modules' lessons to
  // show one of them is 26MB the reader never looks at.
  const { data: loadedModule, isLoading: isLoadingModule } = useStep10Module(
    workflow._id,
    selectedModule
  );

  const currentModuleStub = workflow.step10?.moduleLessonPlans?.find(
    (m) => m.moduleId === selectedModule
  );
  // The stub keeps the card headings visible while the lessons are still arriving.
  const currentModule = loadedModule || currentModuleStub;

  const currentLesson = currentModule?.lessons?.find((l) => l.lessonId === selectedLesson);

  // Lesson plans are stored in generation order, so a module generated later
  // (e.g. a re-generated MOD103) would otherwise list after MOD108. Present the
  // "Select Module to View" picker in Step 4 module order. Display-only —
  // selection/downloads key off moduleId, so ordering can't misroute them.
  const orderedLessonPlans = orderByStep4(
    workflow.step10?.moduleLessonPlans,
    workflow.step4?.modules
  );

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {!hasStep10Data && !isCurrentlyGenerating ? (
        // Pre-Generation View
        <div className="space-y-6">
          {/* Step 9 Approval Warning */}
          {!isStep9Approved && (
            <div className="bg-gradient-to-r from-red-500/20 to-orange-500/20 border border-red-500/30 rounded-xl p-6">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-red-500/20 flex items-center justify-center flex-shrink-0">
                  <svg
                    className="w-6 h-6 text-red-400"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                    />
                  </svg>
                </div>
                <div className="flex-1">
                  <h3 className="text-lg font-semibold text-red-400 mb-1">
                    Step 9 Approval Required
                  </h3>
                  <p className="text-teal-700 text-sm">
                    You must approve Step 9 (Glossary) before proceeding to Step 10. Please go back
                    to Step 9 and click the "Approve" button.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* About This Step */}
          <div className="bg-gradient-to-br from-cyan-500/10 to-blue-500/10 border border-teal-500/30 rounded-xl p-5">
            <h3 className="text-teal-600 font-semibold mb-3 flex items-center gap-2">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                />
              </svg>
              Step 10: Lesson Plans Generation
            </h3>
            <p className="text-sm text-teal-700 mb-4">
              Generate detailed lesson plans for each module with activity sequences, materials, and
              instructor notes. PowerPoint decks will be generated in Step 11 after approval.
            </p>

            {/* What Will Be Generated */}
            <div className="bg-teal-50/50 rounded-lg p-4 mb-4">
              <p className="text-teal-600 font-medium mb-3">What Will Be Generated:</p>
              <div className="bg-white/50 rounded p-3">
                <p className="text-teal-600 font-medium mb-2">📚 Lesson Plans</p>
                <ul className="text-teal-600 space-y-1">
                  <li>• Lesson objectives from MLOs</li>
                  <li>• Activity sequences with timings</li>
                  <li>• Teaching methods & materials</li>
                  <li>• Instructor notes & guidance</li>
                  <li>• Independent study assignments</li>
                  <li>• Formative checks & case study integration</li>
                </ul>
              </div>
              <div className="mt-3 bg-orange-500/10 border border-orange-500/30 rounded p-3">
                <p className="text-orange-400 font-medium mb-1 text-xs">📊 PPT Generation</p>
                <p className="text-teal-600 text-xs">
                  PowerPoint slide decks will be generated in Step 11 after you approve these lesson
                  plans.
                </p>
              </div>
            </div>

            {/* Context Sources */}
            <div className="bg-teal-50/50 rounded-lg p-4">
              <p className="text-teal-600 font-medium mb-3">
                Using Context From All Previous Steps:
              </p>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs">
                <span className="px-2 py-1 bg-white rounded text-teal-700">
                  Step 1: Program Foundation
                </span>
                <span className="px-2 py-1 bg-white rounded text-teal-700">
                  Step 2: Competencies
                </span>
                <span className="px-2 py-1 bg-white rounded text-teal-700">Step 3: PLOs</span>
                <span className="px-2 py-1 bg-white rounded text-teal-700">
                  Step 4: Modules & MLOs
                </span>
                <span className="px-2 py-1 bg-white rounded text-teal-700">
                  Steps 5-6: Sources & Readings
                </span>
                <span className="px-2 py-1 bg-white rounded text-teal-700">
                  Step 7: Assessments
                </span>
                <span className="px-2 py-1 bg-white rounded text-teal-700">
                  Step 8: Case Studies
                </span>
                <span className="px-2 py-1 bg-white rounded text-teal-700">Step 9: Glossary</span>
              </div>
            </div>
          </div>

          {/* Error Display */}
          {error && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4">
              <p className="text-red-400">{error}</p>
            </div>
          )}

          {/* Generate Button */}
          <button
            onClick={handleGenerate}
            disabled={isCurrentlyGenerating || !isStep9Approved}
            className="w-full py-4 bg-gradient-to-r from-teal-500 to-teal-600 hover:from-cyan-400 hover:to-blue-500 text-teal-800 font-medium rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isCurrentlyGenerating ? (
              <span className="flex items-center justify-center gap-2">
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                Generating Lesson Plans...
              </span>
            ) : !isStep9Approved ? (
              '🔒 Approve Step 9 First'
            ) : (
              '📚 Generate Lesson Plans'
            )}
          </button>
        </div>
      ) : (
        // Display Generated Lesson Plans
        <div className="space-y-6">
          {/* Generation Progress Panel - Show when generating or has status */}
          {(isCurrentlyGenerating || step10Status) && step10Status && (
            <GenerationProgressPanel
              status={step10Status}
              isExpanded={isProgressExpanded}
              onToggle={() => setIsProgressExpanded(!isProgressExpanded)}
              error={statusError}
              onRetry={retryPolling}
              retryCount={retryCount}
              maxRetries={maxRetries}
            />
          )}

          {/* Module Generation List - Show all modules with individual controls */}
          <div className="bg-teal-50/50 rounded-lg p-6 border border-teal-200">
            <h3 className="text-xl font-bold text-teal-800 mb-4">Module Generation Progress</h3>
            <p className="text-sm text-teal-600 mb-4">
              Generate lesson plans for each module. Usually {stepEstimateRange(10)}.
            </p>

            {/* Generate All Button */}
            {!isAllModulesComplete && !isCurrentlyGenerating && (
              <button
                onClick={handleGenerate}
                disabled={submitStep10.isPending}
                className="w-full mb-6 py-3 bg-gradient-to-r from-teal-500 to-teal-600 hover:from-cyan-400 hover:to-blue-500 text-white font-medium rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M13 10V3L4 14h7v7l9-11h-7z"
                  />
                </svg>
                Generate All Remaining Modules ({totalModules - completedModules} modules)
              </button>
            )}
            {isCurrentlyGenerating && (
              <div className="w-full mb-6 py-3 bg-teal-500/10 border border-teal-500/30 text-teal-600 font-medium rounded-lg flex items-center justify-center gap-2">
                <div className="w-5 h-5 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
                Auto-generating all modules sequentially... ({completedModules}/{totalModules}{' '}
                complete)
              </div>
            )}

            <div className="space-y-4">
              {workflow.step4?.modules?.map((module, index) => {
                const modulePlan =
                  workflow.step10?.moduleLessonPlans?.find((m) => m.moduleId === module.id) ||
                  completedByCode.get(module.code);
                // The per-module Word export is indexed by position in
                // step10.moduleLessonPlans (NOT the Step 4 module index) —
                // lesson plans are generated incrementally so the two arrays
                // can diverge in order/length.
                const lessonPlanIndex =
                  workflow.step10?.moduleLessonPlans?.findIndex(
                    (m) =>
                      m.moduleId === module.id || (!!module.code && m.moduleCode === module.code)
                  ) ?? -1;
                // A module is complete only when a lesson plan actually exists
                // for it (matched by its own id or code). The old positional
                // "index < completedModules" check falsely marked a missing
                // middle module (e.g. an un-generated MOD103) as complete, which
                // hid that it needs generating and pointed its download/view at a
                // neighbouring module's plan.
                // ...and only when it holds every lesson it was planned to hold. Presence
                // alone put a tick over modules holding one lesson of thirty, which is how
                // six truncated modules passed as generated. See lib/step10Completion.
                const isComplete = isModuleComplete(
                  module,
                  modulePlan,
                  workflow.step10?.plannedLessonCounts
                );
                const isThisModuleGenerating =
                  generatingModuleId === module.id ||
                  step10Status?.jobs?.details?.some(
                    (j: any) =>
                      j.moduleIndex === index && (j.state === 'active' || j.state === 'waiting')
                  );
                // Module can generate if: not complete, nothing generating, and it's the next in sequence
                // Use <= to allow generating any module up to the completed count (handles gap-filling)
                const canGenerate =
                  !isComplete && !isCurrentlyGenerating && index <= completedModules;

                return (
                  <div
                    key={module.id}
                    className={`rounded-lg border p-4 transition-all ${
                      isComplete
                        ? 'bg-emerald-500/10 border-emerald-500/30'
                        : isThisModuleGenerating
                          ? 'bg-teal-500/10 border-teal-500/30'
                          : canGenerate
                            ? 'bg-white/50 border-slate-600'
                            : 'bg-white/30 border-teal-200/50 opacity-60'
                    }`}
                  >
                    <div className="flex items-start gap-4">
                      {/* Status Icon */}
                      <div className="flex-shrink-0 mt-1">
                        {isComplete ? (
                          <div className="w-10 h-10 rounded-full bg-emerald-500/20 flex items-center justify-center">
                            <svg
                              className="w-6 h-6 text-emerald-400"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M5 13l4 4L19 7"
                              />
                            </svg>
                          </div>
                        ) : isThisModuleGenerating ? (
                          <div className="w-10 h-10 rounded-full bg-teal-500/20 flex items-center justify-center">
                            <div className="w-6 h-6 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
                          </div>
                        ) : canGenerate ? (
                          <div className="w-10 h-10 rounded-full bg-amber-500/20 flex items-center justify-center">
                            <span className="text-xl">📚</span>
                          </div>
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-teal-100/50 flex items-center justify-center">
                            <svg
                              className="w-6 h-6 text-teal-500"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                              />
                            </svg>
                          </div>
                        )}
                      </div>

                      {/* Module Info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-4 mb-2">
                          <div className="flex-1">
                            <h4 className="text-teal-800 font-semibold text-lg mb-1">
                              Module {index + 1}: {module.code}
                            </h4>
                            <p className="text-teal-600 text-sm mb-2">{module.title}</p>
                            {(() => {
                              // Expected hours come from Step 4; generated hours
                              // and the live lesson count come from the plan that
                              // was actually produced. Remaining = expected − generated.
                              const expected = Math.round((module.contactHours || 0) * 10) / 10;
                              const generated = modulePlan
                                ? Math.round((modulePlan.totalContactHours || 0) * 10) / 10
                                : 0;
                              const remaining = Math.round((expected - generated) * 10) / 10;
                              // `lessonsHeld`, not `lessons?.length ?? totalLessons`. An empty
                              // array's length is 0, which is not nullish, so `??` never falls
                              // through — and the workflow is now fetched with ?lessons=stubs,
                              // so `lessons` is ALWAYS empty. Every module card read "0 lessons".
                              const liveLessons = lessonsHeld(modulePlan);
                              return (
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                                  <span className="text-teal-600">
                                    Expected: <span className="font-semibold">{expected}h</span>
                                  </span>
                                  <span className="text-teal-300">•</span>
                                  <span className="text-emerald-500">
                                    Generated: <span className="font-semibold">{generated}h</span>
                                  </span>
                                  <span className="text-teal-300">•</span>
                                  <span
                                    className={
                                      Math.abs(remaining) < 0.5
                                        ? 'text-emerald-500'
                                        : remaining > 0
                                          ? 'text-amber-600'
                                          : 'text-rose-500'
                                    }
                                  >
                                    Remaining: <span className="font-semibold">{remaining}h</span>
                                  </span>
                                  {modulePlan && (
                                    <>
                                      <span className="text-teal-300">•</span>
                                      <span className="text-teal-500">
                                        {liveLessons} lesson{liveLessons === 1 ? '' : 's'}
                                      </span>
                                    </>
                                  )}
                                </div>
                              );
                            })()}
                          </div>

                          {/* Action Button */}
                          <div className="flex-shrink-0">
                            {isComplete ? (
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => handleViewDetails(module.id)}
                                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors text-sm font-semibold shadow-sm"
                                >
                                  View Details
                                </button>
                                {modulePlan && (
                                  <button
                                    onClick={() =>
                                      setAddLessonFor({
                                        moduleId: modulePlan.moduleId || module.id,
                                        moduleCode: module.code,
                                      })
                                    }
                                    className="px-3 py-2 bg-white border border-teal-400 text-teal-700 hover:bg-teal-50 rounded-lg transition-colors text-sm font-medium flex items-center gap-1"
                                    title="Manually add a lesson to this module"
                                  >
                                    <svg
                                      className="w-4 h-4"
                                      fill="none"
                                      viewBox="0 0 24 24"
                                      stroke="currentColor"
                                    >
                                      <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth={2}
                                        d="M12 4v16m8-8H4"
                                      />
                                    </svg>
                                    Add Lesson
                                  </button>
                                )}
                                {lessonPlanIndex >= 0 && (
                                  <StepDownloadButton
                                    workflowId={workflow._id}
                                    stepNumber={10}
                                    programName={
                                      workflow.projectName || workflow.step1?.programTitle || ''
                                    }
                                    moduleIndex={lessonPlanIndex}
                                    moduleCode={module.code}
                                    variant="icon"
                                  />
                                )}
                              </div>
                            ) : isThisModuleGenerating ? (
                              <div className="px-4 py-2 bg-teal-500/20 text-teal-600 rounded-lg text-sm font-medium flex items-center gap-2">
                                <div className="w-4 h-4 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
                                Generating...
                              </div>
                            ) : canGenerate ? (
                              <button
                                onClick={() => handleGenerateModule(module.id, index)}
                                disabled={isCurrentlyGenerating}
                                className="px-4 py-2 bg-gradient-to-r from-teal-500 to-teal-600 hover:from-cyan-400 hover:to-blue-500 text-teal-800 rounded-lg transition-all text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                Generate Now
                              </button>
                            ) : (
                              <div className="px-4 py-2 bg-teal-100/50 text-teal-500 rounded-lg text-sm font-medium">
                                Locked
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Progress indicator for generating module */}
                        {isThisModuleGenerating &&
                          (() => {
                            const progress = (workflow.step10 as any)?.generationProgress;
                            const isThisModule =
                              progress &&
                              (progress.moduleCode === module.code ||
                                progress.moduleIndex === index);
                            const completed = isThisModule ? progress.completedLessons || 0 : 0;
                            const total = isThisModule
                              ? progress.totalLessons || module.totalHours || 0
                              : 0;
                            const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
                            return (
                              <div className="mt-3 bg-white/50 rounded-lg p-4">
                                <div className="flex items-center justify-between text-sm mb-2">
                                  <div className="flex items-center gap-2 text-teal-600 font-medium">
                                    <div className="w-4 h-4 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
                                    {isThisModule && completed > 0
                                      ? `Lesson ${completed}/${total} complete`
                                      : 'Generating lesson plans...'}
                                  </div>
                                  {isThisModule && total > 0 && (
                                    <span className="text-teal-600 font-medium">{pct}%</span>
                                  )}
                                </div>
                                <div className="w-full bg-teal-100 rounded-full h-2.5 mb-2">
                                  <div
                                    className="bg-gradient-to-r from-cyan-400 to-teal-500 h-2.5 rounded-full transition-all duration-700"
                                    style={{
                                      width: `${isThisModule && total > 0 ? Math.max(pct, 3) : 3}%`,
                                    }}
                                  />
                                </div>
                                {isThisModule && progress.currentLesson ? (
                                  <p className="text-xs text-teal-500">
                                    Now generating:{' '}
                                    <span className="text-teal-700 font-medium">
                                      {progress.currentLesson}
                                    </span>
                                  </p>
                                ) : (
                                  <p className="text-xs text-teal-500">
                                    Each module usually takes{' '}
                                    {stepEstimateRange(10).replace(' per module', '')}. You can
                                    leave this page and come back later.
                                  </p>
                                )}
                              </div>
                            );
                          })()}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Manual Refresh Button */}
            <div className="mt-6 pt-6 border-t border-teal-200">
              <button
                onClick={() => {
                  refreshStatus();
                  onRefresh();
                }}
                disabled={statusLoading}
                className="w-full py-3 bg-teal-100 hover:bg-teal-200 text-teal-800 rounded-lg transition-all text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {statusLoading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Refreshing...
                  </>
                ) : (
                  <>
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                      />
                    </svg>
                    Refresh Status
                  </>
                )}
              </button>
              <p className="text-xs text-teal-500 text-center mt-2">
                {isPolling ? 'Auto-refreshing every 10 seconds' : 'Click to check for updates'}
              </p>
            </div>
          </div>

          {/* Completion Banner */}
          {isAllModulesComplete && (
            <div
              className={`border rounded-xl p-6 text-center ${
                isApproved
                  ? 'bg-gradient-to-r from-emerald-500/20 to-green-500/20 border-emerald-500/30'
                  : 'bg-gradient-to-r from-cyan-500/20 to-blue-500/20 border-teal-500/30'
              }`}
            >
              <div
                className={`w-16 h-16 mx-auto mb-4 rounded-full flex items-center justify-center ${
                  isApproved ? 'bg-emerald-500/20' : 'bg-teal-500/20'
                }`}
              >
                {isApproved ? (
                  <svg
                    className="w-8 h-8 text-emerald-400"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M5 13l4 4L19 7"
                    />
                  </svg>
                ) : (
                  <svg
                    className="w-8 h-8 text-teal-600"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                )}
              </div>

              {isApproved ? (
                <>
                  <h3 className="text-xl font-bold text-emerald-400 mb-2">✅ Step 10 Approved!</h3>
                  <p className="text-teal-700 mb-4">
                    All lesson plans have been approved. Proceed to Step 11 to generate PowerPoint
                    slide decks for each lesson.
                  </p>
                  <p className="text-emerald-400 text-sm animate-pulse">
                    → Navigate to Step 11 to generate PPT decks
                  </p>
                </>
              ) : (
                <>
                  <h3 className="text-xl font-bold text-teal-600 mb-2">🎉 All Modules Complete!</h3>
                  <p className="text-teal-700 mb-4">
                    All lesson plans have been generated. Review the content and approve to proceed
                    to Step 11 for PowerPoint generation.
                  </p>
                  <button
                    onClick={() => handleApprove()}
                    disabled={approveStep10.isPending}
                    className="px-8 py-3 bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500 text-teal-800 font-medium rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 mx-auto"
                  >
                    {approveStep10.isPending ? (
                      <>
                        <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Approving...
                      </>
                    ) : (
                      <>
                        <svg
                          className="w-5 h-5"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M5 13l4 4L19 7"
                          />
                        </svg>
                        Approve & Continue
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          )}

          {/* Overall Stats */}
          <div className="grid grid-cols-4 gap-4">
            <div className="bg-teal-50/50 rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-teal-800">
                {workflow.step10?.summary?.totalLessons || 0}
              </p>
              <p className="text-xs text-teal-500 mt-1">Total Lessons</p>
            </div>
            <div className="bg-teal-50/50 rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-teal-600">
                {workflow.step10?.summary?.totalContactHours || 0}h
              </p>
              <p className="text-xs text-teal-500 mt-1">Contact Hours</p>
            </div>
            <div className="bg-teal-50/50 rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-purple-400">
                {workflow.step10?.summary?.caseStudiesIncluded || 0}
              </p>
              <p className="text-xs text-teal-500 mt-1">Case Studies</p>
            </div>
            <div className="bg-teal-50/50 rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-amber-400">
                {workflow.step10?.summary?.formativeChecksIncluded || 0}
              </p>
              <p className="text-xs text-teal-500 mt-1">Formative Checks</p>
            </div>
          </div>

          {/* Validation Report */}
          {validation && (
            <div className={`rounded-lg p-4 border ${validationPanel.frame}`}>
              <h4 className={`font-medium mb-3 ${validationPanel.heading}`}>
                {validationPanel.title}
              </h4>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs">
                <span
                  className={
                    validation.allModulesHaveLessonPlans ? 'text-emerald-400' : 'text-red-400'
                  }
                >
                  {validation.allModulesHaveLessonPlans ? '✓' : '✗'} All Modules Have Lessons
                </span>
                <span
                  className={
                    validation.allLessonDurationsValid ? 'text-emerald-400' : 'text-red-400'
                  }
                >
                  {validation.allLessonDurationsValid ? '✓' : '✗'} Lesson Durations Valid
                </span>
                <span className={validation.totalHoursMatch ? 'text-emerald-400' : 'text-red-400'}>
                  {validation.totalHoursMatch ? '✓' : '✗'} Total Hours Match
                </span>
                <span className={validation.allMLOsCovered ? 'text-emerald-400' : 'text-red-400'}>
                  {validation.allMLOsCovered ? '✓' : '✗'} All MLOs Covered
                </span>
                {(workflow.step8 as { notRequired?: unknown } | undefined)?.notRequired ? (
                  <span className="text-teal-500">– Case studies not required</span>
                ) : (
                  <span
                    className={
                      validation.caseStudiesIntegrated ? 'text-emerald-400' : 'text-red-400'
                    }
                  >
                    {validation.caseStudiesIntegrated ? '✓' : '✗'} Case Studies Integrated
                  </span>
                )}
                <span
                  className={validation.assessmentsIntegrated ? 'text-emerald-400' : 'text-red-400'}
                >
                  {validation.assessmentsIntegrated ? '✓' : '✗'} Assessments Integrated
                </span>
              </div>
            </div>
          )}

          {/* Module Selection */}
          {hasStep10Data && (
            <div className="bg-teal-50/50 rounded-lg p-4 border border-teal-200">
              <h4 className="text-teal-800 font-medium mb-3">Select Module to View</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {orderedLessonPlans.map((module) => (
                  <button
                    key={module.moduleId}
                    onClick={() => handleViewDetails(module.moduleId)}
                    className={`p-4 rounded-lg border text-left transition-all ${
                      selectedModule === module.moduleId
                        ? 'bg-teal-500/20 border-teal-500 text-teal-600'
                        : 'bg-white border-teal-200 text-teal-700 hover:border-slate-600'
                    }`}
                  >
                    <div className="font-medium mb-1">{module.moduleCode}</div>
                    <div className="text-sm opacity-80 mb-2">{module.moduleTitle}</div>
                    <div className="flex items-center gap-3 text-xs">
                      <span>{module.totalLessons} lessons</span>
                      <span>•</span>
                      <span>{module.totalContactHours}h</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Module Details */}
          {currentModule && (
            <div ref={moduleDetailsRef} className="space-y-4 scroll-mt-4">
              <div className="bg-teal-50/50 rounded-lg p-5 border border-teal-200">
                <div className="flex items-start justify-between gap-3 mb-2">
                  <h3 className="text-xl font-bold text-teal-800">
                    {currentModule.moduleCode}: {currentModule.moduleTitle}
                  </h3>
                  <button
                    onClick={() =>
                      handleRegenerateModule(currentModule.moduleId, currentModule.moduleTitle)
                    }
                    disabled={
                      regeneratingModuleId === currentModule.moduleId ||
                      generatingModuleId === currentModule.moduleId ||
                      isCurrentlyGenerating
                    }
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-100 hover:bg-amber-200 disabled:opacity-50 disabled:cursor-not-allowed text-amber-800 rounded-lg transition-colors text-sm font-medium border border-amber-300"
                    title="Regenerate this module's lesson plans (use after editing the module title or description)"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                      />
                    </svg>
                    {regeneratingModuleId === currentModule.moduleId
                      ? 'Starting...'
                      : 'Regenerate Module'}
                  </button>
                </div>
                <div className="flex items-center gap-4 text-sm text-teal-600">
                  <span>{currentModule.totalLessons} Lessons</span>
                  <span>•</span>
                  <span>{currentModule.totalContactHours} Contact Hours</span>
                </div>
              </div>

              {/* Lesson List */}
              <div className="bg-teal-50/50 rounded-lg p-5 border border-teal-200">
                <h4 className="text-teal-800 font-medium mb-4">Lessons</h4>
                {/* The lessons for this module are fetched on their own, so the pane says so
                    instead of showing an empty module while they are on their way. */}
                {isLoadingModule && (currentModule.lessons?.length ?? 0) === 0 ? (
                  <div className="flex items-center gap-3 py-6 text-sm text-teal-600">
                    <div className="w-4 h-4 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
                    Loading lessons...
                  </div>
                ) : (
                  <div className="space-y-3">
                    {(currentModule.lessons || []).map((lesson) => (
                      <div
                        key={lesson.lessonId}
                        className={`w-full p-4 rounded-lg border transition-all ${
                          selectedLesson === lesson.lessonId
                            ? 'bg-teal-500/20 border-teal-500'
                            : 'bg-white border-teal-200 hover:border-slate-600'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <button
                            onClick={() => setSelectedLesson(lesson.lessonId)}
                            className="flex-1 text-left"
                          >
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-teal-800 font-medium">
                                Lesson {lesson.lessonNumber}: {lesson.lessonTitle}
                              </span>
                              <span className="text-xs px-2 py-0.5 bg-purple-500/20 text-purple-400 rounded">
                                {lesson.bloomLevel}
                              </span>
                            </div>
                            <div className="text-sm text-teal-600 mb-2">
                              {lesson.duration} minutes • {lesson.activities?.length || 0}{' '}
                              activities
                            </div>
                            <div className="flex flex-wrap gap-2 text-xs">
                              {lesson.linkedMLOs?.map((mlo) => (
                                <span
                                  key={mlo}
                                  className="px-2 py-0.5 bg-teal-100 rounded text-teal-700"
                                >
                                  {mlo}
                                </span>
                              ))}
                            </div>
                          </button>
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => handleEditLesson(lesson)}
                              className="px-3 py-1.5 bg-teal-500/20 hover:bg-teal-500/30 text-teal-600 rounded-lg transition-colors text-sm font-medium flex items-center gap-1"
                              title="Edit lesson"
                            >
                              <svg
                                className="w-3 h-3"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                                />
                              </svg>
                              Edit
                            </button>
                            <button
                              onClick={() => handleDeleteLesson(lesson)}
                              className="px-3 py-1.5 bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 rounded-lg transition-colors text-sm font-medium flex items-center gap-1"
                              title="Delete lesson"
                            >
                              <svg
                                className="w-3 h-3"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                />
                              </svg>
                              Delete
                            </button>
                            <svg
                              className={`w-5 h-5 text-teal-600 transition-transform ${
                                selectedLesson === lesson.lessonId ? 'rotate-90' : ''
                              }`}
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M9 5l7 7-7 7"
                              />
                            </svg>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* PowerPoint Decks for Module */}
              {currentModule.pptDecks && currentModule.pptDecks.length > 0 && (
                <div className="bg-gradient-to-br from-orange-500/10 to-red-500/10 border border-orange-500/30 rounded-xl p-5">
                  <h4 className="text-orange-400 font-medium mb-4 flex items-center gap-2">
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"
                      />
                    </svg>
                    PowerPoint Decks ({currentModule.pptDecks.length})
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {currentModule.pptDecks.map((deck) => {
                      const lesson = currentModule.lessons.find(
                        (l) => l.lessonId === deck.lessonId
                      );
                      return (
                        <div key={deck.deckId} className="bg-teal-50/50 rounded-lg p-4">
                          <div className="flex items-start justify-between mb-3">
                            <div>
                              <p className="text-teal-800 font-medium text-sm">
                                Lesson {lesson?.lessonNumber || '?'}
                              </p>
                              <p className="text-xs text-teal-600">{deck.slideCount} slides</p>
                            </div>
                            <span className="text-xl">📊</span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {deck.pptxPath && (
                              <a
                                href={deck.pptxPath}
                                download
                                className="flex items-center gap-1 px-2 py-1 bg-orange-500/20 hover:bg-orange-500/30 text-orange-400 rounded text-xs transition-colors"
                                title="Download PPTX (Editable)"
                              >
                                <svg
                                  className="w-3 h-3"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3 3m0 0l-3-3m3 3V8"
                                  />
                                </svg>
                                PPTX
                              </a>
                            )}
                            {deck.pdfPath && (
                              <a
                                href={deck.pdfPath}
                                download
                                className="flex items-center gap-1 px-2 py-1 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded text-xs transition-colors"
                                title="Download PDF (Read-only)"
                              >
                                <svg
                                  className="w-3 h-3"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3 3m0 0l-3-3m3 3V8"
                                  />
                                </svg>
                                PDF
                              </a>
                            )}
                            {deck.imagesPath && (
                              <a
                                href={deck.imagesPath}
                                download
                                className="flex items-center gap-1 px-2 py-1 bg-purple-500/20 hover:bg-purple-500/30 text-purple-400 rounded text-xs transition-colors"
                                title="Download Images (LMS Compatible)"
                              >
                                <svg
                                  className="w-3 h-3"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                                  />
                                </svg>
                                IMG
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Lesson Details */}
          {currentLesson && (
            <div className="space-y-4">
              <div className="bg-gradient-to-br from-cyan-500/10 to-blue-500/10 border border-teal-500/30 rounded-xl p-6">
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1">
                    <h3 className="text-2xl font-bold text-teal-800 mb-3">
                      Lesson {currentLesson.lessonNumber}: {currentLesson.lessonTitle}
                    </h3>
                    <div className="flex items-center gap-4 text-sm text-teal-700 mb-4">
                      <span>⏱️ {currentLesson.duration} minutes</span>
                      <span>•</span>
                      <span>📊 {currentLesson.bloomLevel}</span>
                      <span>•</span>
                      <span>🎯 {currentLesson.linkedMLOs?.length || 0} MLOs</span>
                    </div>
                  </div>
                  <button
                    onClick={() => handleEditLesson(currentLesson)}
                    className="px-4 py-2 bg-teal-500/20 hover:bg-teal-500/30 text-teal-600 rounded-lg transition-colors text-sm font-medium flex items-center gap-2"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                      />
                    </svg>
                    Edit Lesson
                  </button>
                </div>

                {/* Objectives */}
                <div className="bg-teal-50/50 rounded-lg p-4 mb-4">
                  <h4 className="text-teal-600 font-medium mb-2">Learning Objectives</h4>
                  <ul className="space-y-1 text-sm text-teal-700">
                    {currentLesson.objectives?.map((obj, i) => (
                      <li key={i}>• {obj}</li>
                    ))}
                  </ul>
                </div>

                {/* Activity Sequence */}
                {currentLesson.activities && currentLesson.activities.length > 0 && (
                  <div className="bg-teal-50/50 rounded-lg p-4">
                    <h4 className="text-teal-600 font-medium mb-3">Activity Sequence</h4>
                    <div className="space-y-3">
                      {currentLesson.activities.map((activity) => (
                        <div key={activity.activityId} className="bg-white/50 rounded p-3">
                          <div className="flex items-start justify-between gap-3 mb-2">
                            <div className="flex-1">
                              <div className="flex items-center gap-2 mb-1">
                                <span className="text-teal-800 font-medium">{activity.title}</span>
                                <span className="text-xs px-2 py-0.5 bg-amber-500/20 text-amber-400 rounded">
                                  {activity.type?.replace('_', ' ')}
                                </span>
                              </div>
                              <p className="text-sm text-teal-600">{activity.description}</p>
                            </div>
                            <span className="text-sm text-teal-600 font-medium whitespace-nowrap">
                              {activity.duration} min
                            </span>
                          </div>
                          {activity.teachingMethod && (
                            <div className="text-xs text-teal-500">
                              Method: {activity.teachingMethod}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Materials */}
              {currentLesson.materials && (
                <div className="bg-teal-50/50 rounded-lg p-5 border border-teal-200">
                  <h4 className="text-teal-800 font-medium mb-3">Required Materials</h4>
                  <div className="space-y-3">
                    {currentLesson.materials.pptDeckRef &&
                      (generatedDeckIds.has(currentLesson.materials.pptDeckRef) ||
                        generatedDeckIds.has(currentLesson.lessonId)) && (
                        <div className="flex items-center gap-2 text-sm">
                          <span className="text-orange-400">📊</span>
                          <span className="text-teal-700">
                            PowerPoint: {currentLesson.materials.pptDeckRef}
                          </span>
                        </div>
                      )}
                    {currentLesson.materials.caseFiles &&
                      currentLesson.materials.caseFiles.length > 0 && (
                        <div>
                          <p className="text-sm text-teal-600 mb-1">Case Files:</p>
                          <div className="flex flex-wrap gap-2">
                            {currentLesson.materials.caseFiles.map((file, i) => (
                              <span
                                key={i}
                                className="text-xs px-2 py-1 bg-white rounded text-teal-700"
                              >
                                {file}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    {currentLesson.materials.readingReferences &&
                      currentLesson.materials.readingReferences.length > 0 && (
                        <div>
                          <p className="text-sm text-teal-600 mb-1">Reading References:</p>
                          <div className="space-y-1">
                            {currentLesson.materials.readingReferences.map((ref, i) => (
                              <div key={i} className="text-xs text-teal-700">
                                • {formatAuthorList(ref.authors)} ({ref.year}). {ref.title}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                  </div>
                </div>
              )}

              {/* Instructor Notes */}
              {currentLesson.instructorNotes && (
                <div className="bg-teal-50/50 rounded-lg p-5 border border-teal-200">
                  <h4 className="text-teal-800 font-medium mb-3">Instructor Notes</h4>
                  <div className="space-y-3 text-sm">
                    {currentLesson.instructorNotes.pedagogicalGuidance && (
                      <div>
                        <p className="text-teal-600 font-medium mb-1">Pedagogical Guidance:</p>
                        <p className="text-teal-700">
                          {currentLesson.instructorNotes.pedagogicalGuidance}
                        </p>
                      </div>
                    )}
                    {currentLesson.instructorNotes.pacingSuggestions && (
                      <div>
                        <p className="text-teal-600 font-medium mb-1">Pacing Suggestions:</p>
                        <p className="text-teal-700">
                          {currentLesson.instructorNotes.pacingSuggestions}
                        </p>
                      </div>
                    )}
                    {currentLesson.instructorNotes.adaptationOptions &&
                      currentLesson.instructorNotes.adaptationOptions.length > 0 && (
                        <div>
                          <p className="text-teal-600 font-medium mb-1">Adaptation Options:</p>
                          <ul className="text-teal-700 space-y-1">
                            {currentLesson.instructorNotes.adaptationOptions.map((opt, i) => (
                              <li key={i}>• {opt}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                  </div>
                </div>
              )}

              {/* Independent Study */}
              {currentLesson.independentStudy && (
                <div className="bg-teal-50/50 rounded-lg p-5 border border-teal-200">
                  <h4 className="text-teal-800 font-medium mb-3">Independent Study</h4>
                  <div className="space-y-3">
                    {currentLesson.independentStudy.coreReadings &&
                      currentLesson.independentStudy.coreReadings.length > 0 && (
                        <div>
                          <p className="text-sm text-teal-600 font-medium mb-2">Core Readings:</p>
                          <div className="space-y-2">
                            {currentLesson.independentStudy.coreReadings.map((reading, i) => (
                              <div key={i} className="text-xs bg-white/50 rounded p-2">
                                <p className="text-teal-700 mb-1">{reading.citation}</p>
                                <p className="text-teal-500">
                                  Est. {reading.estimatedMinutes} minutes
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    {currentLesson.independentStudy.supplementaryReadings &&
                      currentLesson.independentStudy.supplementaryReadings.length > 0 && (
                        <div>
                          <p className="text-sm text-teal-600 font-medium mb-2">
                            Supplementary Readings:
                          </p>
                          <div className="space-y-2">
                            {currentLesson.independentStudy.supplementaryReadings.map(
                              (reading, i) => (
                                <div key={i} className="text-xs bg-white/50 rounded p-2">
                                  <p className="text-teal-700 mb-1">{reading.citation}</p>
                                  <p className="text-teal-500">
                                    Est. {reading.estimatedMinutes} minutes
                                  </p>
                                </div>
                              )
                            )}
                          </div>
                        </div>
                      )}
                    <div className="text-sm text-teal-600">
                      Total estimated effort: {currentLesson.independentStudy.estimatedEffort}{' '}
                      minutes
                    </div>
                  </div>
                </div>
              )}

              {/* Case Study Activity */}
              {currentLesson.caseStudyActivity && (
                <div className="bg-purple-500/10 border border-purple-500/30 rounded-lg p-5">
                  <h4 className="text-purple-400 font-medium mb-3">Case Study Activity</h4>
                  <div className="space-y-3 text-sm">
                    <div>
                      <p className="text-teal-800 font-medium">
                        {currentLesson.caseStudyActivity.caseTitle}
                      </p>
                      <p className="text-teal-600 text-xs mt-1">
                        {currentLesson.caseStudyActivity.activityType} •{' '}
                        {currentLesson.caseStudyActivity.duration} min
                      </p>
                    </div>
                    <div>
                      <p className="text-purple-400 font-medium mb-1">Learning Purpose:</p>
                      <p className="text-teal-700">
                        {currentLesson.caseStudyActivity.learningPurpose}
                      </p>
                    </div>
                    <div>
                      <p className="text-purple-400 font-medium mb-1">Instructor Instructions:</p>
                      <p className="text-teal-700">
                        {currentLesson.caseStudyActivity.instructorInstructions}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Formative Checks */}
              {currentLesson.formativeChecks && currentLesson.formativeChecks.length > 0 && (
                <div className="bg-teal-50/50 rounded-lg p-5 border border-teal-200">
                  <h4 className="text-teal-800 font-medium mb-3">Formative Checks</h4>
                  <div className="space-y-3">
                    {currentLesson.formativeChecks.map((check) => (
                      <div key={check.checkId} className="bg-white/50 rounded p-3">
                        <div className="flex items-start justify-between gap-3 mb-2">
                          <p className="text-sm text-teal-800 flex-1">{check.question}</p>
                          <span className="text-xs px-2 py-0.5 bg-amber-500/20 text-amber-400 rounded whitespace-nowrap">
                            {check.type}
                          </span>
                        </div>
                        {check.options && (
                          <div className="space-y-1 text-xs text-teal-600 mb-2">
                            {check.options.map((opt, i) => (
                              <div
                                key={i}
                                className={opt === check.correctAnswer ? 'text-emerald-400' : ''}
                              >
                                {String.fromCharCode(65 + i)}. {opt}
                                {opt === check.correctAnswer && ' ✓'}
                              </div>
                            ))}
                          </div>
                        )}
                        {check.explanation && (
                          <p className="text-xs text-teal-500 mt-2">💡 {check.explanation}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Error Display */}
          {error && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4">
              <p className="text-red-400">{error}</p>
            </div>
          )}

          {overrideIssues && (
            <ApprovalOverridePanel
              stepNumber={10}
              issues={overrideIssues}
              busy={approveStep10.isPending}
              onApprove={(reason) => handleApprove(reason)}
              onCancel={() => setOverrideIssues(null)}
            />
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-between pt-6 border-t border-teal-200">
            <button
              onClick={handleGenerate}
              disabled={submitStep10.isPending || isAllModulesComplete || isCurrentlyGenerating}
              className="px-4 py-2 text-teal-600 hover:text-teal-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isAllModulesComplete
                ? 'All Modules Generated'
                : isCurrentlyGenerating
                  ? 'Generating...'
                  : `Generate All Remaining (${totalModules - completedModules} modules)`}
            </button>

            {isAllModulesComplete && !isApproved && (
              <button
                onClick={() => handleApprove()}
                disabled={approveStep10.isPending}
                className="px-6 py-2.5 bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500 text-teal-800 font-medium rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {approveStep10.isPending ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Approving...
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M5 13l4 4L19 7"
                      />
                    </svg>
                    Approve Step 10
                  </>
                )}
              </button>
            )}

            {isApproved && (
              <span className="px-4 py-2 bg-emerald-500/20 text-emerald-400 rounded-lg text-sm font-medium flex items-center gap-2">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M5 13l4 4L19 7"
                  />
                </svg>
                Approved
              </span>
            )}

            {!!workflow.step10 && (
              <StepDownloadButton
                workflowId={workflow._id}
                stepNumber={10}
                programName={workflow.projectName || workflow.step1?.programTitle || ''}
              />
            )}
            {!!workflow.step10 && (
              <FacultyGuideDownloadButton
                workflowId={workflow._id}
                programName={workflow.projectName || workflow.step1?.programTitle || ''}
              />
            )}
            {!!workflow.step10 && (
              <Step10ReuploadButton workflowId={workflow._id} onApplied={() => onRefresh()} />
            )}
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editingLesson && (
        <LessonPlanEditModal
          lesson={editingLesson}
          onSave={handleSaveLesson}
          onCancel={handleCancelEdit}
          isSaving={isSavingEdit}
        />
      )}

      {/* Add Lesson Modal */}
      {addLessonFor && (
        <AddLessonModal
          moduleCode={addLessonFor.moduleCode}
          isSaving={isAddingLesson}
          onCancel={() => setAddLessonFor(null)}
          onSave={handleAddLesson}
        />
      )}
    </div>
  );
}

// Small modal to manually add a lesson (title + duration). Full lesson detail
// is then editable via the normal lesson editor.
function AddLessonModal({
  moduleCode,
  isSaving,
  onCancel,
  onSave,
}: {
  moduleCode: string;
  isSaving: boolean;
  onCancel: () => void;
  onSave: (title: string, durationMin: number) => void;
}) {
  const [title, setTitle] = useState('');
  const [duration, setDuration] = useState(90);
  return (
    <div className="fixed inset-0 bg-teal-900/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl border border-teal-200 w-full max-w-md p-6 space-y-4">
        <h3 className="text-lg font-semibold text-teal-800">
          Add lesson to <span className="text-cyan-500">{moduleCode}</span>
        </h3>
        <div>
          <label className="block text-sm font-medium text-teal-700 mb-1">Lesson title</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Introduction to fabric sourcing"
            className="w-full px-3 py-2 border border-teal-300 rounded-lg text-teal-800 focus:outline-none focus:border-teal-500"
            autoFocus
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-teal-700 mb-1">Duration (minutes)</label>
          <input
            type="number"
            min={15}
            max={300}
            step={15}
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value) || 90)}
            className="w-32 px-3 py-2 border border-teal-300 rounded-lg text-teal-800 focus:outline-none focus:border-teal-500"
          />
        </div>
        <p className="text-xs text-teal-500">
          The lesson is added with these basics — open the module and use the lesson editor to fill
          in objectives, activities and notes.
        </p>
        <div className="flex justify-end gap-3 pt-1">
          <button
            onClick={onCancel}
            disabled={isSaving}
            className="px-4 py-2 text-teal-700 hover:text-teal-900 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={() => onSave(title, duration)}
            disabled={isSaving || !title.trim()}
            className="px-5 py-2 bg-gradient-to-r from-teal-500 to-cyan-500 text-white rounded-lg font-medium hover:from-teal-400 hover:to-cyan-400 disabled:opacity-50 flex items-center gap-2"
          >
            {isSaving ? (
              <>
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                Adding…
              </>
            ) : (
              'Add Lesson'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// Upload an edited Step 10 Word export. The backend matches modules by code and
// lessons by number, updates lesson title / duration / objectives, appends any
// extra lessons, and preserves all other lesson content (nothing is deleted).
function Step10ReuploadButton({
  workflowId,
  onApplied,
}: {
  workflowId: string;
  onApplied: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [result, setResult] = useState<{
    modulesMatched: number;
    modulesUnmatchedInFile: number;
    lessonsUpdated: number;
    lessonsAdded: number;
    lessonsUnchanged?: number;
    warnings?: string[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apply = async () => {
    if (!pendingFile) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', pendingFile);
      const response = await api.post(`/api/v3/workflow/${workflowId}/step10/import`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120000,
      });
      setResult(response.data?.data);
      setPendingFile(null);
      onApplied();
    } catch (err: any) {
      setError(err?.response?.data?.error || err?.message || 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        onClick={() => fileInput.current?.click()}
        disabled={busy}
        className="px-4 py-2 bg-white border border-purple-400 text-purple-700 hover:bg-purple-50 rounded-lg font-medium flex items-center gap-2 disabled:opacity-50"
        title="Upload an edited Step 10 lesson-plan Word file"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
          />
        </svg>
        Upload edited lesson plans
      </button>
      <input
        ref={fileInput}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) setPendingFile(f);
          if (fileInput.current) fileInput.current.value = '';
        }}
      />

      {pendingFile && !busy && !result && (
        <div className="fixed inset-0 bg-teal-900/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl border border-teal-200 w-full max-w-lg max-h-[85vh] flex flex-col">
            <h3 className="text-lg font-semibold text-teal-800 px-6 pt-6 pb-3">
              Apply edited lesson plans?
            </h3>
            <div className="px-6 space-y-4 overflow-y-auto">
              <p className="text-sm text-teal-700">
                <span className="font-medium">{pendingFile.name}</span> will be compared with the
                stored lessons (matched by module code and lesson number). Only what you edited is
                saved: a lesson&apos;s title, duration, Bloom level, linked outcomes, objectives,
                topic coverage, activities, materials, case study, independent study readings,
                instructor notes and independent-activity block. New lessons are added. Lessons you
                did not edit are left as they are, and nothing is deleted.
              </p>
              <p className="text-xs text-teal-600 bg-teal-50 border border-teal-200 rounded p-3">
                If anything changes, the current Step 10 is saved to{' '}
                <strong>Version history</strong> first, so this can be undone from the clock icon at
                the top of the step. Anything in the file that cannot be saved here is listed
                afterwards under Notes.
              </p>
              {error && (
                <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">
                  {error}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-3 px-6 py-4 mt-2 border-t border-teal-100">
              <button
                onClick={() => {
                  setPendingFile(null);
                  setError(null);
                }}
                className="px-4 py-2 text-teal-700 hover:text-teal-900"
              >
                Cancel
              </button>
              <button
                onClick={apply}
                className="px-5 py-2 bg-gradient-to-r from-purple-500 to-cyan-500 text-white rounded-lg font-medium hover:from-purple-400 hover:to-cyan-400"
              >
                Apply changes
              </button>
            </div>
          </div>
        </div>
      )}

      {busy && (
        <div className="fixed inset-0 bg-teal-900/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl border border-teal-200 p-6 flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
            <span className="text-teal-700">Applying lesson-plan edits…</span>
          </div>
        </div>
      )}

      {result && (
        <div className="fixed inset-0 bg-teal-900/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl border border-teal-200 w-full max-w-lg max-h-[85vh] flex flex-col">
            <h3 className="text-lg font-semibold text-teal-800 px-6 pt-6 pb-3">
              {result.lessonsUpdated + result.lessonsAdded > 0
                ? 'Lesson plans updated'
                : 'No changes saved'}
            </h3>
            <div className="px-6 space-y-4 overflow-y-auto">
              <ul className="text-sm text-teal-700 space-y-1">
                <li>
                  <strong>Modules matched</strong>: {result.modulesMatched}
                  {result.modulesUnmatchedInFile > 0
                    ? ` (${result.modulesUnmatchedInFile} in the file did not match)`
                    : ''}
                </li>
                <li>
                  <strong>Lessons</strong>: {result.lessonsUpdated} updated, {result.lessonsAdded}{' '}
                  added
                  {typeof result.lessonsUnchanged === 'number'
                    ? `, ${result.lessonsUnchanged} unchanged`
                    : ''}
                </li>
              </ul>
              {result.warnings && result.warnings.length > 0 && (
                <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-3">
                  <p className="font-medium mb-1">Notes:</p>
                  <ul className="list-disc ml-4 space-y-0.5 max-h-56 overflow-y-auto pr-1">
                    {result.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <div className="flex justify-end px-6 py-4 mt-2 border-t border-teal-100">
              <button
                onClick={() => setResult(null)}
                className="px-5 py-2 bg-teal-500 hover:bg-teal-400 text-white rounded-lg font-medium"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

'use client';

import ApprovalOverridePanel from './ApprovalOverridePanel';
import { useState, useEffect, useRef } from 'react';
import {
  useSubmitStep12,
  useSubmitStep12NextModule,
  useApproveStep12,
  useStep12Status,
} from '@/hooks/useWorkflow';
import {
  CurriculumWorkflow,
  ModuleAssignmentPacks,
  AssignmentPack,
  AssignmentDeliveryVariant,
} from '@/types/workflow';
import {
  useGeneration,
  STEP_ESTIMATED_DURATIONS,
  stepEstimateRange,
} from '@/contexts/GenerationContext';
import StepDownloadButton from './StepDownloadButton';
import { isStepDone } from '@/lib/stepGating';
import { orderByStep4 } from '@/lib/moduleOrder';
import { isModulePackComplete, isPlaceholderVariant, missingPackVariants } from '@/lib/step12Packs';

interface Props {
  workflow: CurriculumWorkflow;
  onComplete: () => void;
  onRefresh: () => void;
}

const VARIANT_LABELS: Record<AssignmentDeliveryVariant, string> = {
  in_person: 'In-Person',
  self_study: 'Self-Study',
  hybrid: 'Hybrid',
};

const VARIANT_COLORS: Record<AssignmentDeliveryVariant, string> = {
  in_person: 'from-blue-500 to-indigo-600',
  self_study: 'from-emerald-500 to-teal-600',
  hybrid: 'from-purple-500 to-violet-600',
};

export default function Step12View({ workflow, onComplete, onRefresh }: Props) {
  const submitStep12 = useSubmitStep12();
  const submitNextModule = useSubmitStep12NextModule();
  const approveStep12 = useApproveStep12();
  const [error, setError] = useState<string | null>(null);
  // What the step's own checks found when approval was refused (ApprovalOverridePanel).
  const [overrideIssues, setOverrideIssues] = useState<string[] | null>(null);
  const [selectedModule, setSelectedModule] = useState<string | null>(null);
  const [activeVariant, setActiveVariant] = useState<AssignmentDeliveryVariant>('in_person');
  const [isAutoGenerating, setIsAutoGenerating] = useState(false);
  // Replacing every module's packs is asked twice: the first press only arms the button.
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  // The pack detail renders below the 46-module list, so choosing a module changed nothing
  // the reviewer could see. "View Packs" now brings the detail into view.
  const detailRef = useRef<HTMLDivElement | null>(null);
  const [scrollRequest, setScrollRequest] = useState(0);
  const openPacks = (moduleId: string) => {
    setSelectedModule(moduleId);
    setActiveVariant('in_person');
    setExpandedSections({ brief: true });
    setScrollRequest((n) => n + 1);
  };
  useEffect(() => {
    if (scrollRequest === 0) return;
    detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [scrollRequest]);
  const { startGeneration, completeGeneration, failGeneration, isGenerating } = useGeneration();

  // Compute completed count for polling decision (before hook call). A module is complete
  // only when all three variants generated; a stored placeholder is a failure.
  const _completePacks = (workflow.step12?.moduleAssignmentPacks || []).filter(
    isModulePackComplete
  );
  const _completedModuleIdSet = new Set(_completePacks.map((m) => m.moduleId));
  const _completedByCode12 = new Map<string, ModuleAssignmentPacks>();
  _completePacks.forEach((m) => {
    if (m.moduleCode) _completedByCode12.set(m.moduleCode, m);
  });
  const _modules = workflow.step4?.modules || [];
  const _totalMods = _modules.length;
  const _completedMods = _modules.filter(
    (m) => _completedModuleIdSet.has(m.id) || _completedByCode12.has(m.code)
  ).length;

  const shouldPollStatus = isAutoGenerating || (_completedMods > 0 && _completedMods < _totalMods);
  const { data: statusData, refetch: refetchStatus } = useStep12Status(
    workflow._id,
    shouldPollStatus
  );

  const isCurrentlyGenerating =
    isAutoGenerating || submitStep12.isPending || submitNextModule.isPending;

  // Grace period for stale error handling after clicking Generate/Retry
  const generationStartedAtRef = useRef(0);

  // The module being generated: the backend's progress record names it; before that is
  // written, the first incomplete module.
  const progressIndex = (workflow.step12 as any)?.generationProgress?.moduleIndex;
  const currentlyGeneratingModuleId = isCurrentlyGenerating
    ? typeof progressIndex === 'number' && _modules[progressIndex]
      ? _modules[progressIndex].id
      : (_modules.find((m) => !_completedModuleIdSet.has(m.id) && !_completedByCode12.has(m.code))
          ?.id ?? null)
    : null;

  // Re-expose these for JSX usage below
  const completedModuleIdSet = _completedModuleIdSet;
  const completedByCode12 = _completedByCode12;

  // 1. Auto-detect active backend jobs on mount (recover from page refresh)
  const mountCheckedRef = useRef(false);
  useEffect(() => {
    if (mountCheckedRef.current || !statusData || isAutoGenerating) return;
    mountCheckedRef.current = true;
    const backendBusy =
      (statusData as any)?.queueStatus?.state === 'active' ||
      (statusData as any)?.queueStatus?.state === 'waiting';
    if (backendBusy && _completedMods < _totalMods) {
      setIsAutoGenerating(true);
      startGeneration(
        workflow._id,
        12,
        (_totalMods - _completedMods) * STEP_ESTIMATED_DURATIONS[12]
      );
    }
  }, [statusData]); // eslint-disable-line

  // 2. Monitor completion, errors, and auto-continue while generating
  const prevCompletedRef = useRef(_completedMods);
  useEffect(() => {
    const modules = workflow.step4?.modules || [];
    const totalModules = modules.length;
    const completePacks = (workflow.step12?.moduleAssignmentPacks || []).filter(
      isModulePackComplete
    );
    const completedIds = new Set(completePacks.map((m) => m.moduleId));
    const completedCodes = new Map<string, boolean>();
    completePacks.forEach((m) => {
      if (m.moduleCode) completedCodes.set(m.moduleCode, true);
    });
    const completedFromWf = modules.filter(
      (m) => completedIds.has(m.id) || completedCodes.has(m.code)
    ).length;
    const completedModules = Math.max(completedFromWf, (statusData as any)?.modulesGenerated ?? 0);
    const allComplete = completedModules >= totalModules && totalModules > 0;

    if (!isAutoGenerating) {
      prevCompletedRef.current = completedModules;
      return;
    }

    // All done. Not in the first seconds of a run: the status poll can still report the
    // packs a full regeneration has just cleared, which would end the run as it starts.
    if (allComplete && Date.now() - generationStartedAtRef.current > 20000) {
      setIsAutoGenerating(false);
      completeGeneration(workflow._id, 12);
      prevCompletedRef.current = completedModules;
      return;
    }

    // Error check — only stop if backend isn't retrying and past grace period
    const isWithinGracePeriod = Date.now() - generationStartedAtRef.current < 15000;
    if ((workflow.step12 as any)?.lastError && !isWithinGracePeriod) {
      const backendBusy =
        (statusData as any)?.queueStatus?.state === 'active' ||
        (statusData as any)?.queueStatus?.state === 'waiting';
      if (!backendBusy) {
        setIsAutoGenerating(false);
        setError(
          `Assignment pack generation failed: ${(workflow.step12 as any).lastError.message}`
        );
        failGeneration(workflow._id, 12, (workflow.step12 as any).lastError.message);
        prevCompletedRef.current = completedModules;
        return;
      }
    }

    // Progress detected — auto-continue if backend has no active jobs
    if (completedModules > prevCompletedRef.current) {
      prevCompletedRef.current = completedModules;
      const backendBusy =
        (statusData as any)?.queueStatus?.state === 'active' ||
        (statusData as any)?.queueStatus?.state === 'waiting';
      if (!backendBusy && completedModules < totalModules) {
        // Auto-trigger next module
        submitNextModule.mutateAsync(workflow._id).catch((err) => {
          console.error('Auto-continuation failed:', err);
        });
      }
    }
  }, [workflow.step12, statusData, isAutoGenerating]); // eslint-disable-line

  // 3. Poll workflow data while generating
  useEffect(() => {
    if (!isAutoGenerating) return;
    const interval = setInterval(() => {
      onRefresh();
      refetchStatus();
    }, 10000);
    return () => clearInterval(interval);
  }, [isAutoGenerating, onRefresh, refetchStatus]);

  // 4. Clear stale GenerationContext state from previous sessions
  useEffect(() => {
    if (
      !isGenerating(workflow._id, 12) ||
      isAutoGenerating ||
      submitStep12.isPending ||
      submitNextModule.isPending
    )
      return;
    if (!statusData) return;
    const backendBusy =
      (statusData as any)?.queueStatus?.state === 'active' ||
      (statusData as any)?.queueStatus?.state === 'waiting';
    if (!backendBusy) {
      completeGeneration(workflow._id, 12);
    }
  }, [statusData]); // eslint-disable-line

  const handleGenerate = async (moduleIndex?: number) => {
    if (isAutoGenerating || submitNextModule.isPending || submitStep12.isPending) return;
    setError(null);
    setIsAutoGenerating(true);
    generationStartedAtRef.current = Date.now();
    const remaining = _totalMods - _completedMods;
    startGeneration(workflow._id, 12, remaining * STEP_ESTIMATED_DURATIONS[12]);

    try {
      // The full-run route snapshots Step 12 first; it is only for a step with no packs at
      // all. Retrying failed variants keeps what generated, so it needs no snapshot.
      if (!(workflow.step12?.moduleAssignmentPacks || []).length) {
        await submitStep12.mutateAsync(workflow._id);
      } else {
        await submitNextModule.mutateAsync({ id: workflow._id, moduleIndex });
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Failed to generate assignment packs';
      console.error('Failed to generate assignment packs:', err);
      setIsAutoGenerating(false);
      failGeneration(workflow._id, 12, errorMessage);
      setError(errorMessage);
    }
  };

  /**
   * Replace every module's packs. Once all modules had packs the page offered only View Packs
   * and Approve, so packs written before later fixes could not be renewed (Logan Pacey, AGU,
   * 21 November 2026). The server snapshots the current packs before clearing them.
   */
  const handleRegenerateAll = async () => {
    if (isAutoGenerating || submitStep12.isPending) return;
    setConfirmRegenerate(false);
    setError(null);
    setIsAutoGenerating(true);
    generationStartedAtRef.current = Date.now();
    startGeneration(workflow._id, 12, _totalMods * STEP_ESTIMATED_DURATIONS[12]);
    try {
      await submitStep12.mutateAsync({ id: workflow._id, regenerate: true });
      onRefresh();
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Failed to regenerate assignment packs';
      setIsAutoGenerating(false);
      failGeneration(workflow._id, 12, errorMessage);
      setError(errorMessage);
    }
  };

  const handleApprove = async (overrideReason?: string) => {
    setError(null);
    try {
      await approveStep12.mutateAsync({ id: workflow._id, overrideReason });
      setOverrideIssues(null);
      onComplete();
    } catch (err: any) {
      // The step failed its own checks: show them, with a way to approve with a reason.
      if (err?.code === 'OVERRIDE_REQUIRED') {
        setOverrideIssues(err.details || []);
        return;
      }
      console.error('Failed to approve Step 12:', err);
      setError(err.message || 'Failed to approve Step 12');
    }
  };

  const toggleSection = (key: string) => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const hasStep12Data = !!workflow.step12 && workflow.step12.moduleAssignmentPacks?.length > 0;
  const isApproved = !!workflow.step12?.approvedAt;
  const totalModules = workflow.step4?.modules?.length || 0;
  // Use the higher of workflow state vs polling status to avoid stale-state locking
  const completedModules = Math.max(_completedMods, (statusData as any)?.modulesGenerated ?? 0);
  const lastError = (workflow.step12 as any)?.lastError as
    | { message?: string; timestamp?: string }
    | undefined;
  const isAllModulesComplete = hasStep12Data && completedModules >= totalModules;

  // Step 11 done — drift-tolerant gate. See packages/frontend/src/lib/stepGating.ts.
  const isStep11Approved = isStepDone(workflow, 11);

  // Auto-select first module
  useEffect(() => {
    if (hasStep12Data && !selectedModule && workflow.step12?.moduleAssignmentPacks?.length) {
      setSelectedModule(workflow.step12.moduleAssignmentPacks[0].moduleId);
    }
  }, [hasStep12Data, selectedModule, workflow.step12]);

  const currentModulePacks: ModuleAssignmentPacks | undefined =
    workflow.step12?.moduleAssignmentPacks?.find((m) => m.moduleId === selectedModule);

  const currentPack: AssignmentPack | undefined = currentModulePacks?.variants?.[activeVariant];

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {!hasStep12Data && !isCurrentlyGenerating ? (
        // Pre-Generation View
        <div className="space-y-6">
          {!isStep11Approved && (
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
                    Step 11 Approval Required
                  </h3>
                  <p className="text-teal-700 text-sm">
                    You must approve Step 11 (PPT Generation) before generating Assignment Packs.
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="bg-gradient-to-br from-blue-500/10 to-indigo-500/10 border border-blue-500/30 rounded-xl p-5">
            <h3 className="text-blue-400 font-semibold mb-3 flex items-center gap-2">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
                />
              </svg>
              Step 12: Assignment Packs
            </h3>
            <p className="text-sm text-teal-700 mb-4">
              Generate complete assignment packs for each module, tailored to all three delivery
              modes. Each pack includes assignment briefs, rubrics or answer keys (by assessment
              type), evidence requirements, and marking guides.
            </p>

            <div className="bg-teal-50/50 rounded-lg p-4 mb-4">
              <p className="text-teal-600 font-medium mb-3">What Will Be Generated:</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="bg-white/50 rounded p-3">
                  <p className="text-blue-500 font-medium mb-2">In-Person</p>
                  <ul className="text-teal-600 space-y-1">
                    <li>- Group work & presentations</li>
                    <li>- Lab practicals</li>
                    <li>- Physical submissions</li>
                  </ul>
                </div>
                <div className="bg-white/50 rounded p-3">
                  <p className="text-emerald-500 font-medium mb-2">Self-Study</p>
                  <ul className="text-teal-600 space-y-1">
                    <li>- Individual digital work</li>
                    <li>- Online portfolios</li>
                    <li>- Recorded presentations</li>
                  </ul>
                </div>
                <div className="bg-white/50 rounded p-3">
                  <p className="text-purple-500 font-medium mb-2">Hybrid</p>
                  <ul className="text-teal-600 space-y-1">
                    <li>- Flexible mix of modes</li>
                    <li>- Physical + digital options</li>
                    <li>- Adaptable format</li>
                  </ul>
                </div>
              </div>
            </div>

            <div className="bg-teal-50/50 rounded-lg p-4">
              <p className="text-teal-600 font-medium mb-3">Each Pack Includes:</p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
                <span className="px-2 py-1 bg-white rounded text-teal-700">Assignment Brief</span>
                <span className="px-2 py-1 bg-white rounded text-teal-700">Rubric (4 levels)</span>
                <span className="px-2 py-1 bg-white rounded text-teal-700">
                  Evidence Requirements
                </span>
                <span className="px-2 py-1 bg-white rounded text-teal-700">Academic Integrity</span>
              </div>
            </div>
          </div>

          {error && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4">
              <p className="text-red-400">{error}</p>
            </div>
          )}

          <button
            onClick={() => handleGenerate()}
            disabled={isCurrentlyGenerating || !isStep11Approved}
            className="w-full py-4 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-400 hover:to-indigo-500 text-white font-medium rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isCurrentlyGenerating ? (
              <span className="flex items-center justify-center gap-2">
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                Generating Assignment Packs...
              </span>
            ) : !isStep11Approved ? (
              'Approve Step 11 First'
            ) : (
              'Generate Assignment Packs'
            )}
          </button>
        </div>
      ) : (
        // Display Generated Assignment Packs
        <div className="space-y-6">
          {/* Module Generation Progress */}
          <div className="bg-teal-50/50 rounded-lg p-6 border border-teal-200">
            <h3 className="text-xl font-bold text-teal-800 mb-4">
              Assignment Pack Generation Progress
            </h3>
            <p className="text-sm text-teal-600 mb-4">
              Each module generates 3 assignment pack variants (In-Person, Self-Study, Hybrid).
              Usually {stepEstimateRange(12)}.
            </p>

            {lastError?.message && !isCurrentlyGenerating && !isAllModulesComplete && (
              <div className="mb-4 bg-red-500/10 border border-red-500/30 rounded-lg p-4 text-sm text-red-600">
                The last generation attempt failed: {lastError.message}
              </div>
            )}

            {/* Generate All Button */}
            {!isAllModulesComplete && !isCurrentlyGenerating && (
              <button
                onClick={() => handleGenerate()}
                disabled={submitNextModule.isPending}
                className="w-full mb-6 py-3 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-400 hover:to-indigo-500 text-white font-medium rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M13 10V3L4 14h7v7l9-11h-7z"
                  />
                </svg>
                Generate All Remaining Packs ({totalModules - completedModules} module
                {totalModules - completedModules === 1 ? '' : 's'})
              </button>
            )}
            {isCurrentlyGenerating && (
              <div className="w-full mb-6 py-3 bg-blue-500/10 border border-blue-500/30 text-blue-600 font-medium rounded-lg flex items-center justify-center gap-2">
                <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                Auto-generating all modules sequentially... ({completedModules}/{totalModules}{' '}
                complete)
              </div>
            )}

            <div className="space-y-4">
              {workflow.step4?.modules?.map((module, index) => {
                const modulePacks =
                  workflow.step12?.moduleAssignmentPacks?.find((m) => m.moduleId === module.id) ||
                  completedByCode12.get(module.code);
                const isComplete =
                  completedModuleIdSet.has(module.id) || completedByCode12.has(module.code);
                // Some variants generated, some failed: viewable, and offered for regeneration.
                const failedVariants = modulePacks ? missingPackVariants(modulePacks) : [];
                const isPartial = !isComplete && !!modulePacks && failedVariants.length < 3;
                const isFailed = !isComplete && !!modulePacks && failedVariants.length === 3;
                const isGeneratingThis = currentlyGeneratingModuleId === module.id;
                const canGenerate = !isComplete && !isCurrentlyGenerating;

                return (
                  <div
                    key={`module-${index}-${module.id}`}
                    className={`rounded-lg border p-4 transition-all ${
                      isComplete
                        ? 'bg-emerald-500/10 border-emerald-500/30'
                        : isGeneratingThis
                          ? 'bg-blue-500/10 border-blue-500/30'
                          : canGenerate
                            ? 'bg-white/50 border-slate-600'
                            : 'bg-white/30 border-teal-200/50 opacity-60'
                    }`}
                  >
                    <div className="flex items-start gap-4">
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
                        ) : isGeneratingThis ? (
                          <div className="w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center">
                            <div className="w-6 h-6 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                          </div>
                        ) : canGenerate ? (
                          <div className="w-10 h-10 rounded-full bg-amber-500/20 flex items-center justify-center">
                            <span className="text-sm font-bold text-amber-500">{index + 1}</span>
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

                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-4 mb-2">
                          <div className="flex-1">
                            <h4 className="text-teal-800 font-semibold text-lg mb-1">
                              Module {index + 1}: {module.code}
                            </h4>
                            <p className="text-teal-600 text-sm mb-2">{module.title}</p>
                            {isComplete && (
                              <div className="flex items-center gap-3 text-xs text-teal-500">
                                <span className="text-emerald-500">3 variants generated</span>
                                <span>-</span>
                                <span>In-Person / Self-Study / Hybrid</span>
                              </div>
                            )}
                            {(isPartial || isFailed) && !isGeneratingThis && (
                              <div className="text-xs text-amber-600">
                                {isFailed
                                  ? 'Generation failed for all three variants'
                                  : `${3 - failedVariants.length} of 3 variants generated; failed: ${failedVariants
                                      .map((v) => VARIANT_LABELS[v])
                                      .join(', ')}`}
                              </div>
                            )}
                          </div>

                          <div className="flex-shrink-0">
                            {isComplete ? (
                              <button
                                onClick={() => openPacks(modulePacks?.moduleId || module.id)}
                                className="px-4 py-2 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-600 rounded-lg transition-colors text-sm font-medium"
                              >
                                View Packs
                              </button>
                            ) : isGeneratingThis ? (
                              <div className="px-4 py-2 bg-blue-500/20 text-blue-400 rounded-lg text-sm font-medium">
                                Generating...
                              </div>
                            ) : canGenerate ? (
                              <div className="flex gap-2">
                                {isPartial && (
                                  <button
                                    onClick={() => openPacks(modulePacks?.moduleId || module.id)}
                                    className="px-4 py-2 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-600 rounded-lg transition-colors text-sm font-medium"
                                  >
                                    View Packs
                                  </button>
                                )}
                                <button
                                  onClick={() => handleGenerate(index)}
                                  className="px-4 py-2 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-400 hover:to-indigo-500 text-white rounded-lg transition-all text-sm font-medium"
                                >
                                  {modulePacks ? 'Regenerate Failed' : 'Generate Now'}
                                </button>
                              </div>
                            ) : (
                              <div className="px-4 py-2 bg-teal-100/50 text-teal-500 rounded-lg text-sm font-medium">
                                Locked
                              </div>
                            )}
                          </div>
                        </div>

                        {isGeneratingThis &&
                          (() => {
                            const progress = (workflow.step12 as any)?.generationProgress;
                            const isThisModule = progress && progress.moduleCode === module.code;
                            const completed = isThisModule ? progress.completedVariants || 0 : 0;
                            const total = isThisModule ? progress.totalVariants || 3 : 3;
                            const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
                            return (
                              <div className="mt-3 bg-white/50 rounded-lg p-4">
                                <div className="flex items-center justify-between text-sm mb-2">
                                  <div className="flex items-center gap-2 text-blue-500 font-medium">
                                    <div className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                                    {isThisModule && completed > 0
                                      ? `Variant ${completed}/${total} complete`
                                      : 'Generating 3 assignment pack variants...'}
                                  </div>
                                  {isThisModule && (
                                    <span className="text-teal-600 font-medium">{pct}%</span>
                                  )}
                                </div>
                                <div className="w-full bg-teal-100 rounded-full h-2.5 mb-2">
                                  <div
                                    className="bg-gradient-to-r from-blue-400 to-indigo-500 h-2.5 rounded-full transition-all duration-700"
                                    style={{ width: `${isThisModule ? Math.max(pct, 3) : 3}%` }}
                                  />
                                </div>
                                {isThisModule && progress.currentVariant ? (
                                  <p className="text-xs text-teal-500">
                                    Now generating:{' '}
                                    <span className="text-teal-700 font-medium">
                                      {progress.currentVariant}
                                    </span>{' '}
                                    variant
                                  </p>
                                ) : (
                                  <p className="text-xs text-teal-500">
                                    Each module usually takes{' '}
                                    {stepEstimateRange(12).replace(' per module', '')}. You can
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

            {/* Refresh Button */}
            <div className="mt-6 pt-6 border-t border-teal-200">
              <button
                onClick={() => {
                  onRefresh();
                  refetchStatus();
                }}
                className="w-full py-3 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-400 hover:to-indigo-500 text-white rounded-lg transition-all text-sm font-medium flex items-center justify-center gap-2"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                  />
                </svg>
                Refresh to Check Progress
              </button>
            </div>
          </div>

          {/* Completion Banner */}
          {isAllModulesComplete && (
            <div
              className={`border rounded-xl p-6 text-center ${
                isApproved
                  ? 'bg-gradient-to-r from-emerald-500/20 to-green-500/20 border-emerald-500/30'
                  : 'bg-gradient-to-r from-blue-500/20 to-indigo-500/20 border-blue-500/30'
              }`}
            >
              <div
                className={`w-16 h-16 mx-auto mb-4 rounded-full flex items-center justify-center ${isApproved ? 'bg-emerald-500/20' : 'bg-blue-500/20'}`}
              >
                <svg
                  className={`w-8 h-8 ${isApproved ? 'text-emerald-400' : 'text-blue-400'}`}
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
              {isApproved ? (
                <>
                  <h3 className="text-xl font-bold text-emerald-400 mb-2">Step 12 Approved!</h3>
                  <p className="text-teal-700 mb-4">
                    All assignment packs have been approved. Proceed to Step 13.
                  </p>
                </>
              ) : (
                <>
                  <h3 className="text-xl font-bold text-blue-400 mb-2">
                    All Assignment Packs Generated!
                  </h3>
                  <p className="text-teal-700 mb-4">
                    All modules have assignment packs for all 3 delivery modes. Review and approve
                    to continue.
                  </p>
                  <button
                    onClick={() => handleApprove()}
                    disabled={approveStep12.isPending}
                    className="px-8 py-3 bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500 text-white font-medium rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 mx-auto"
                  >
                    {approveStep12.isPending ? (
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
                        Approve & Continue to Step 13
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          )}

          {/* Stats */}
          <div className="grid grid-cols-3 gap-4">
            <div className="bg-teal-50/50 rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-teal-800">
                {completedModules}/{totalModules}
              </p>
              <p className="text-xs text-teal-500 mt-1">Modules Complete</p>
            </div>
            <div className="bg-teal-50/50 rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-blue-500">{completedModules * 3}</p>
              <p className="text-xs text-teal-500 mt-1">Total Assignment Packs</p>
            </div>
            <div className="bg-teal-50/50 rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-purple-500">3</p>
              <p className="text-xs text-teal-500 mt-1">Delivery Variants</p>
            </div>
          </div>

          {/* Module Selection */}
          {hasStep12Data && (
            <div className="bg-teal-50/50 rounded-lg p-4 border border-teal-200">
              <h4 className="text-teal-800 font-medium mb-3">
                Select Module to View Assignment Packs
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {orderByStep4(workflow.step12?.moduleAssignmentPacks, workflow.step4?.modules).map(
                  (module, index) => (
                    <button
                      key={`select-${index}-${module.moduleId}`}
                      onClick={() => openPacks(module.moduleId)}
                      className={`p-4 rounded-lg border text-left transition-all ${
                        selectedModule === module.moduleId
                          ? 'bg-blue-500/20 border-blue-500 text-blue-500'
                          : 'bg-white border-teal-200 text-teal-700 hover:border-slate-600'
                      }`}
                    >
                      <div className="font-medium mb-1">{module.moduleCode}</div>
                      <div className="text-sm opacity-80 mb-2">{module.moduleTitle}</div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="px-1.5 py-0.5 bg-blue-100 text-blue-600 rounded">
                          In-Person
                        </span>
                        <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-600 rounded">
                          Self-Study
                        </span>
                        <span className="px-1.5 py-0.5 bg-purple-100 text-purple-600 rounded">
                          Hybrid
                        </span>
                      </div>
                    </button>
                  )
                )}
              </div>
            </div>
          )}

          {/* Assignment Pack Detail View */}
          {currentModulePacks && (
            <div ref={detailRef} className="space-y-4 scroll-mt-4">
              <div className="bg-teal-50/50 rounded-lg p-5 border border-teal-200">
                <h3 className="text-xl font-bold text-teal-800 mb-2">
                  {currentModulePacks.moduleCode}: {currentModulePacks.moduleTitle}
                </h3>

                {/* Variant Tabs */}
                <div className="flex gap-2 mt-4">
                  {(['in_person', 'self_study', 'hybrid'] as AssignmentDeliveryVariant[]).map(
                    (variant) => (
                      <button
                        key={variant}
                        onClick={() => setActiveVariant(variant)}
                        className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                          activeVariant === variant
                            ? `bg-gradient-to-r ${VARIANT_COLORS[variant]} text-white`
                            : 'bg-white border border-teal-200 text-teal-700 hover:bg-teal-50'
                        }`}
                      >
                        {VARIANT_LABELS[variant]}
                        {isPlaceholderVariant(currentModulePacks.variants?.[variant]) && (
                          <span className="ml-1 text-xs opacity-80">(failed)</span>
                        )}
                      </button>
                    )
                  )}
                </div>
              </div>

              {currentPack && isPlaceholderVariant(currentPack) && (
                <div className="bg-amber-50 border border-amber-300 rounded-xl p-5 text-sm text-amber-800">
                  The {VARIANT_LABELS[activeVariant]} pack for {currentModulePacks.moduleCode} did
                  not generate, so there is nothing to review here yet. Use &ldquo;Regenerate
                  Failed&rdquo; on the module to generate it again; the variants that did generate
                  are kept.
                </div>
              )}

              {/* Active Variant Content */}
              {currentPack && !isPlaceholderVariant(currentPack) && (
                <div className="bg-white rounded-xl border border-teal-200/50 overflow-hidden">
                  {/* Overview */}
                  <div className="p-5 border-b border-teal-100">
                    <h4 className="text-lg font-semibold text-teal-800 mb-3">
                      {currentPack.overview?.title || 'Assignment Pack'}
                    </h4>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
                      <div>
                        <span className="text-teal-500">Type:</span>{' '}
                        <span className="text-teal-800">
                          {currentPack.overview?.assignmentType}
                        </span>
                      </div>
                      <div>
                        <span className="text-teal-500">Weighting:</span>{' '}
                        <span className="text-teal-800">{currentPack.overview?.weighting}</span>
                      </div>
                      <div>
                        <span className="text-teal-500">Format:</span>{' '}
                        <span className="text-teal-800">
                          {currentPack.overview?.groupOrIndividual}
                        </span>
                      </div>
                      <div>
                        <span className="text-teal-500">Submission:</span>{' '}
                        <span className="text-teal-800">
                          {currentPack.overview?.submissionFormat}
                        </span>
                      </div>
                      <div>
                        <span className="text-teal-500">Variant:</span>{' '}
                        <span className="text-teal-800 font-medium">
                          {VARIANT_LABELS[activeVariant]}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Assessed Outcomes */}
                  <div className="border-b border-teal-100">
                    <button
                      onClick={() => toggleSection('outcomes')}
                      className="w-full p-5 flex items-center justify-between hover:bg-teal-50/50 transition-colors"
                    >
                      <h4 className="font-semibold text-teal-800">
                        Assessed Learning Outcomes ({currentPack.assessedOutcomes?.length || 0})
                      </h4>
                      <svg
                        className={`w-5 h-5 text-teal-500 transition-transform ${expandedSections['outcomes'] ? 'rotate-180' : ''}`}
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
                    {expandedSections['outcomes'] && (
                      <div className="px-5 pb-5 space-y-2">
                        {currentPack.assessedOutcomes?.map((outcome, i) => (
                          <div key={i} className="bg-teal-50/50 rounded-lg p-3">
                            <p className="text-sm text-teal-800 font-medium">{outcome.mloId}</p>
                            <p className="text-sm text-teal-600">{outcome.mloStatement}</p>
                            {outcome.linkedPLOs?.length > 0 && (
                              <div className="flex gap-1 mt-1">
                                {outcome.linkedPLOs.map((plo, j) => (
                                  <span
                                    key={j}
                                    className="px-1.5 py-0.5 bg-white text-xs text-teal-500 rounded"
                                  >
                                    {plo}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Assignment Brief */}
                  <div className="border-b border-teal-100">
                    <button
                      onClick={() => toggleSection('brief')}
                      className="w-full p-5 flex items-center justify-between hover:bg-teal-50/50 transition-colors"
                    >
                      <h4 className="font-semibold text-teal-800">Assignment Brief</h4>
                      <svg
                        className={`w-5 h-5 text-teal-500 transition-transform ${expandedSections['brief'] ? 'rotate-180' : ''}`}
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
                    {expandedSections['brief'] && currentPack.brief && (
                      <div className="px-5 pb-5 space-y-4">
                        <div>
                          <p className="text-xs text-teal-500 uppercase tracking-wide mb-1">
                            Student Introduction
                          </p>
                          <p className="text-sm text-teal-700">
                            {currentPack.brief.studentFacingIntro}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-teal-500 uppercase tracking-wide mb-1">
                            Workplace Context
                          </p>
                          <p className="text-sm text-teal-700">
                            {currentPack.brief.workplaceContext}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-teal-500 uppercase tracking-wide mb-1">
                            Instructions
                          </p>
                          <ol className="list-decimal list-inside space-y-1">
                            {currentPack.brief.stepByStepInstructions?.map((inst, i) => (
                              <li key={i} className="text-sm text-teal-700">
                                {inst}
                              </li>
                            ))}
                          </ol>
                        </div>
                        <div>
                          <p className="text-xs text-teal-500 uppercase tracking-wide mb-1">
                            Deliverables
                          </p>
                          <ul className="list-disc list-inside space-y-1">
                            {currentPack.brief.deliverables?.map((d, i) => (
                              <li key={i} className="text-sm text-teal-700">
                                {d}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Pack-rule check failures, computed in code at generation */}
                  {currentPack.checks && !currentPack.checks.passed && (
                    <div
                      role="alert"
                      className="px-5 py-3 border-b border-red-200 bg-red-50 text-sm text-red-700"
                    >
                      <p className="font-semibold mb-1">This pack fails its checks</p>
                      <ul className="list-disc list-inside">
                        {currentPack.checks.problems.map((problem, i) => (
                          <li key={i}>{problem}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Form of this delivery mode */}
                  {currentPack.form && (
                    <div className="px-5 py-3 border-b border-teal-100 bg-teal-50/40 text-sm text-teal-700">
                      <span className="font-semibold">{currentPack.form.label}.</span>{' '}
                      {currentPack.form.description}
                    </div>
                  )}

                  {/* Answer key: an auto-marked pack is marked against this, not a rubric */}
                  {currentPack.markingMode === 'auto_marked' && (
                    <div className="p-5 border-b border-teal-100">
                      <h4 className="font-semibold text-teal-800 mb-2">
                        Answer key ({currentPack.answerKey?.length || 0} questions,{' '}
                        {currentPack.markScheme?.maxMarks ?? currentPack.maxMarks ?? '?'} marks
                        {currentPack.markScheme?.passMark != null
                          ? `, pass mark ${currentPack.markScheme.passMark}`
                          : ', pass mark per the institution'}
                        )
                      </h4>
                      <ol className="list-decimal list-inside space-y-1 text-sm text-teal-700">
                        {currentPack.answerKey?.map((k) => (
                          <li key={k.questionNumber}>
                            {k.question} <strong>{k.correctAnswer}</strong> ({k.marks})
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {/* Rubric */}
                  {currentPack.markingMode !== 'auto_marked' && (
                    <div className="border-b border-teal-100">
                      <button
                        onClick={() => toggleSection('rubric')}
                        className="w-full p-5 flex items-center justify-between hover:bg-teal-50/50 transition-colors"
                      >
                        <h4 className="font-semibold text-teal-800">
                          Rubric ({currentPack.rubric?.length || 0} criteria)
                        </h4>
                        <svg
                          className={`w-5 h-5 text-teal-500 transition-transform ${expandedSections['rubric'] ? 'rotate-180' : ''}`}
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
                      {expandedSections['rubric'] && currentPack.rubric && (
                        <div className="px-5 pb-5 overflow-x-auto">
                          <table className="w-full text-sm border-collapse">
                            <thead>
                              <tr className="bg-teal-50">
                                <th className="p-2 text-left text-teal-700 font-medium border border-teal-200">
                                  Criterion
                                </th>
                                <th className="p-2 text-left text-red-500 font-medium border border-teal-200">
                                  {currentPack.bandLabels?.[0] ?? 'Fail'}
                                </th>
                                <th className="p-2 text-left text-amber-600 font-medium border border-teal-200">
                                  {currentPack.bandLabels?.[1] ?? 'Pass'}
                                </th>
                                <th className="p-2 text-left text-blue-600 font-medium border border-teal-200">
                                  {currentPack.bandLabels?.[2] ?? 'Merit'}
                                </th>
                                <th className="p-2 text-left text-emerald-600 font-medium border border-teal-200">
                                  {currentPack.bandLabels?.[3] ?? 'Distinction'}
                                </th>
                                <th className="p-2 text-center text-teal-700 font-medium border border-teal-200 w-16">
                                  Weight
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {currentPack.rubric.map((criterion, i) => (
                                <tr key={i} className="hover:bg-teal-50/30">
                                  <td className="p-2 border border-teal-200 font-medium text-teal-800">
                                    {criterion.criterionName}
                                    {criterion.linkedMLOs?.length > 0 && (
                                      <div className="flex gap-1 mt-1">
                                        {criterion.linkedMLOs.map((mlo, j) => (
                                          <span
                                            key={j}
                                            className="px-1 py-0.5 bg-teal-100 text-xs text-teal-500 rounded"
                                          >
                                            {mlo}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </td>
                                  <td className="p-2 border border-teal-200 text-xs text-teal-600">
                                    {criterion.fail}
                                  </td>
                                  <td className="p-2 border border-teal-200 text-xs text-teal-600">
                                    {criterion.pass}
                                  </td>
                                  <td className="p-2 border border-teal-200 text-xs text-teal-600">
                                    {criterion.merit}
                                  </td>
                                  <td className="p-2 border border-teal-200 text-xs text-teal-600">
                                    {criterion.distinction}
                                  </td>
                                  <td className="p-2 border border-teal-200 text-center text-teal-700 font-medium">
                                    {criterion.weight}%
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Evidence Requirements */}
                  <div className="border-b border-teal-100">
                    <button
                      onClick={() => toggleSection('evidence')}
                      className="w-full p-5 flex items-center justify-between hover:bg-teal-50/50 transition-colors"
                    >
                      <h4 className="font-semibold text-teal-800">Evidence Requirements</h4>
                      <svg
                        className={`w-5 h-5 text-teal-500 transition-transform ${expandedSections['evidence'] ? 'rotate-180' : ''}`}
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
                    {expandedSections['evidence'] && currentPack.evidenceRequirements && (
                      <div className="px-5 pb-5">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {currentPack.evidenceRequirements.map((ev, i) => (
                            <div key={i} className="bg-teal-50/50 rounded-lg p-3">
                              <p className="text-sm font-medium text-teal-800">{ev.artefactType}</p>
                              <p className="text-xs text-teal-600 mt-1">{ev.wordCountOrDuration}</p>
                              <p className="text-xs text-teal-500">{ev.fileType}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Academic Integrity & Accessibility */}
                  <div className="p-5 space-y-4">
                    {currentPack.academicIntegrity && (
                      <div>
                        <p className="text-xs text-teal-500 uppercase tracking-wide mb-1">
                          Academic Integrity
                        </p>
                        <p className="text-sm text-teal-700">{currentPack.academicIntegrity}</p>
                      </div>
                    )}
                    {currentPack.accessibilityOptions && (
                      <div>
                        <p className="text-xs text-teal-500 uppercase tracking-wide mb-1">
                          Accessibility Options
                        </p>
                        <p className="text-sm text-teal-700">{currentPack.accessibilityOptions}</p>
                      </div>
                    )}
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
              stepNumber={12}
              issues={overrideIssues}
              busy={approveStep12.isPending}
              onApprove={(reason) => handleApprove(reason)}
              onCancel={() => setOverrideIssues(null)}
            />
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-between pt-6 border-t border-teal-200">
            <button
              onClick={() => handleGenerate()}
              disabled={submitNextModule.isPending || isAllModulesComplete}
              className="px-4 py-2 text-teal-600 hover:text-teal-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isAllModulesComplete
                ? 'All Packs Generated'
                : isCurrentlyGenerating
                  ? 'Generating...'
                  : `Generate All Remaining (${totalModules - completedModules} modules)`}
            </button>

            {isAllModulesComplete && !isCurrentlyGenerating && (
              <div className="flex items-center gap-2">
                {confirmRegenerate ? (
                  <>
                    <span className="text-sm text-amber-700">
                      Replace all {totalModules} modules&apos; packs? The current ones are saved as
                      a version you can restore.
                    </span>
                    <button
                      onClick={handleRegenerateAll}
                      disabled={submitStep12.isPending}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-sm font-medium disabled:opacity-50"
                    >
                      Yes, regenerate
                    </button>
                    <button
                      onClick={() => setConfirmRegenerate(false)}
                      className="px-3 py-2 text-sm text-teal-600 hover:text-teal-800"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => setConfirmRegenerate(true)}
                    className="px-4 py-2 border border-amber-400 text-amber-700 hover:bg-amber-50 rounded-lg text-sm font-medium transition-colors"
                  >
                    Regenerate all packs
                  </button>
                )}
              </div>
            )}

            {isAllModulesComplete && !isApproved && (
              <button
                onClick={() => handleApprove()}
                disabled={approveStep12.isPending}
                className="px-6 py-2.5 bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500 text-white font-medium rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {approveStep12.isPending ? (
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
                    Approve Step 12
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

            {!!workflow.step12 && (
              <StepDownloadButton
                workflowId={workflow._id}
                stepNumber={12}
                programName={workflow.projectName || workflow.step1?.programTitle || ''}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

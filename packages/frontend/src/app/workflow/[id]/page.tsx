'use client';

import { TOTAL_STEPS } from '@/types/workflow';
import { useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useWorkflow, useWorkflowProgress, useCompleteWorkflow } from '@/hooks/useWorkflow';
import { api } from '@/lib/api';
import {
  WorkflowStep,
  STEP_NAMES,
  STEP_DESCRIPTIONS,
  ESTIMATED_TIMES,
  StepStatus,
} from '@/types/workflow';

// Step components
import Step1Form from '@/components/workflow/Step1Form';
import Step2Form from '@/components/workflow/Step2Form';
import Step3Form from '@/components/workflow/Step3Form';
import Step4View from '@/components/workflow/Step4View';
import Step5View from '@/components/workflow/Step5View';
import Step6View from '@/components/workflow/Step6View';
import Step7Form from '@/components/workflow/Step7Form';
import StepFeedbackPanel from '@/components/workflow/StepFeedbackPanel';
import Step8View from '@/components/workflow/Step8View';
import Step9View from '@/components/workflow/Step9View';
import Step10View from '@/components/workflow/Step10View';
import Step11View from '@/components/workflow/Step11View';
import Step12View from '@/components/workflow/Step12View';
import Step13View from '@/components/workflow/Step13View';
import Step14View from '@/components/workflow/Step14View';
import FinalReviewView from '@/components/workflow/FinalReviewView';
import StepVersionHistory from '@/components/workflow/StepVersionHistory';
import StepNotRequiredControl from '@/components/workflow/StepNotRequiredControl';
import UploadEditedFileControl from '@/components/workflow/UploadEditedFileControl';
import CanvasChatbot from '@/components/workflow/CanvasChatbot';
import { EditTarget } from '@/components/workflow/EditWithAIButton';
import UserMenu from '@/components/auth/UserMenu';
import { generationBlocker, isStepDone } from '@/lib/stepGating';

// Step icons
const STEP_ICONS: Record<WorkflowStep, React.ReactNode> = {
  1: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
      />
    </svg>
  ),
  2: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"
      />
    </svg>
  ),
  3: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M13 10V3L4 14h7v7l9-11h-7z"
      />
    </svg>
  ),
  4: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M4 6h16M4 12h16M4 18h16"
      />
    </svg>
  ),
  5: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
      />
    </svg>
  ),
  6: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
      />
    </svg>
  ),
  7: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
      />
    </svg>
  ),
  8: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
      />
    </svg>
  ),
  9: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"
      />
    </svg>
  ),
  10: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
      />
    </svg>
  ),
  11: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"
      />
    </svg>
  ),
  12: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
      />
    </svg>
  ),
  13: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
      />
    </svg>
  ),
  14: (
    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2zM9 7h6M9 11h6M9 15h4"
      />
    </svg>
  ),
};

function getStepStatusColor(status?: StepStatus, isCurrent: boolean = false): string {
  if (status === 'approved' || status === 'completed') {
    return 'bg-teal-500 text-white border-teal-500';
  }
  if (status === 'failed') {
    return 'bg-red-500 text-white border-red-500';
  }
  if (isCurrent) {
    return 'bg-teal-600 text-white border-teal-600';
  }
  if (status === 'in_progress') {
    return 'bg-amber-500 text-white border-amber-500';
  }
  return 'bg-teal-100 text-teal-400 border-teal-200';
}

export default function WorkflowDetailPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const id = params.id as string;

  // All hooks MUST be declared before any conditional returns
  const [activeStep, setActiveStep] = useState<WorkflowStep | null>(null);
  const [showCompletionModal, setShowCompletionModal] = useState(false);
  const [showFinalReview, setShowFinalReview] = useState(false);

  // Canvas chatbot state - GLOBAL for entire workflow
  const [isCanvasOpen, setIsCanvasOpen] = useState(false);
  const [canvasEditTarget, setCanvasEditTarget] = useState<EditTarget | undefined>(undefined);

  const { data: workflow, isLoading, error, refetch } = useWorkflow(id);
  const { data: progress } = useWorkflowProgress(id);
  const completeWorkflow = useCompleteWorkflow();

  // Handle opening canvas chatbot - can be opened from anywhere
  const handleOpenCanvas = useCallback((target?: EditTarget) => {
    setCanvasEditTarget(target);
    setIsCanvasOpen(true);
  }, []);

  // Handle applying changes from canvas - FORCE UI UPDATE
  const handleApplyCanvasChanges = useCallback(
    async (target: EditTarget, newContent: any) => {
      console.log('Applying canvas changes:', { target, newContent });

      // Apply changes via API
      const response = await api.post(`/api/v3/workflow/${id}/apply-edit`, {
        stepNumber: target.stepNumber,
        itemId: target.itemId,
        sectionId: target.sectionId,
        fieldPath: target.fieldPath,
        newContent,
      });

      console.log('Apply edit response:', response.data);

      if (!response.data.success) {
        throw new Error(response.data.error || 'Failed to apply changes');
      }

      // FORCE INVALIDATE ALL CACHED DATA for this workflow
      await queryClient.invalidateQueries({ queryKey: ['workflow', id] });
      await queryClient.invalidateQueries({ queryKey: ['workflow', id, 'progress'] });

      // Also refetch to ensure fresh data
      await refetch();
      // The chat shows this: how many changes were applied and which were skipped, and why.
      return response.data;
    },
    [id, refetch, queryClient]
  );

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-teal-50 via-white to-sage-50 flex items-center justify-center">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-teal-400 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-teal-600">Loading workflow...</p>
        </div>
      </div>
    );
  }

  if (error || !workflow) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-teal-50 via-white to-sage-50 flex items-center justify-center">
        <div className="text-center text-rose-500">
          <p>Failed to load workflow</p>
          <button
            onClick={() => router.push('/workflow')}
            className="mt-4 px-4 py-2 bg-teal-100 hover:bg-teal-200 rounded-lg text-teal-700"
          >
            Back to Workflows
          </button>
        </div>
      </div>
    );
  }

  // The first step not yet done. The stored position can lag behind the steps (re-running an
  // earlier step used to move it back), so it is read from the steps themselves: Applied
  // Fashion Design showed "Step 9 of 14" and opened on the Glossary with Steps 1-12 done.
  const nextStep = (Array.from({ length: TOTAL_STEPS }, (_, i) => i + 1).find(
    (step) => !isStepDone(workflow, step)
  ) ?? TOTAL_STEPS) as WorkflowStep;
  // The programme's title from Step 1, which the documents use; the stored name can be older.
  const programmeName = workflow.step1?.programTitle?.trim() || workflow.projectName;

  // Open on the first step not yet done, unless the author has picked one.
  const currentStep = activeStep || nextStep;

  // If showing final review, render that instead
  if (showFinalReview) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-teal-50 via-white to-sage-50">
        {/* Header */}
        <header className="border-b border-teal-200/50 backdrop-blur-sm bg-white/80 sticky top-0 z-10">
          <div className="max-w-7xl mx-auto px-6 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <button
                  onClick={() => setShowFinalReview(false)}
                  className="p-2 hover:bg-teal-50 rounded-lg transition-colors"
                >
                  <svg
                    className="w-5 h-5 text-teal-600"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M15 19l-7-7 7-7"
                    />
                  </svg>
                </button>
                <div>
                  <h1 className="text-xl font-bold text-teal-800">Final Review & Download</h1>
                  <p className="text-teal-600 text-sm">{programmeName}</p>
                </div>
              </div>
              <button
                onClick={() => router.push('/workflow')}
                className="px-4 py-2 bg-teal-100 hover:bg-teal-200 text-teal-700 rounded-lg transition-colors"
              >
                Back to Workflows
              </button>
            </div>
          </div>
        </header>

        {/* Final Review Content */}
        <FinalReviewView workflow={workflow} onChanged={() => refetch()} />
      </div>
    );
  }

  const handleStepComplete = () => {
    refetch();
    // If we just completed a step, move to next
    if (currentStep < 14) {
      setActiveStep((currentStep + 1) as WorkflowStep);
    }
  };

  const handleCompleteWorkflow = async () => {
    try {
      await completeWorkflow.mutateAsync(id);
      await refetch();
      setShowFinalReview(true);
    } catch (err) {
      console.error('Failed to complete workflow:', err);
      alert('Failed to complete workflow. Please try again.');
    }
  };

  // Wrapper for refetch to match expected type signature - FORCE CACHE INVALIDATION
  const handleRefresh = async (): Promise<void> => {
    // Invalidate cache first to ensure fresh data
    await queryClient.invalidateQueries({ queryKey: ['workflow', id] });
    await refetch();
  };

  // Render step content
  const renderStepContent = () => {
    const stepProps = {
      workflow,
      onComplete: handleStepComplete,
      onRefresh: handleRefresh,
      onOpenCanvas: handleOpenCanvas,
    };

    switch (currentStep) {
      case 1:
        return <Step1Form {...stepProps} />;
      case 2:
        return <Step2Form {...stepProps} />;
      case 3:
        return <Step3Form {...stepProps} />;
      case 4:
        return <Step4View {...stepProps} />;
      case 5:
        return <Step5View {...stepProps} />;
      case 6:
        return <Step6View {...stepProps} />;
      case 7:
        return <Step7Form {...stepProps} />;
      case 8:
        return <Step8View {...stepProps} />;
      case 9:
        return <Step9View {...stepProps} />;
      case 10:
        return <Step10View {...stepProps} />;
      case 11:
        return <Step11View {...stepProps} />;
      case 12:
        return <Step12View {...stepProps} />;
      case 13:
        return <Step13View {...stepProps} />;
      case 14:
        return (
          <Step14View
            workflow={workflow}
            onComplete={handleStepComplete}
            onRefresh={handleRefresh}
          />
        );
      default:
        return null;
    }
  };

  const isStepAccessible = (step: WorkflowStep): boolean => {
    if (step <= workflow.currentStep) return true;
    // Otherwise, the previous step must be done. Delegates to the shared
    // drift-tolerant helper so this gate stays in sync with every other
    // step-gating check (Step{N}View buttons, the backend lesson-plan /
    // PPT gates, etc.) — see packages/frontend/src/lib/stepGating.ts.
    return isStepDone(workflow, step - 1);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-teal-50 via-white to-sage-50">
      {/* Header */}
      <header className="border-b border-teal-200/50 backdrop-blur-sm bg-white/80 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <button
                onClick={() => router.push('/workflow')}
                className="p-2 hover:bg-teal-50 rounded-lg transition-colors"
              >
                <svg
                  className="w-5 h-5 text-teal-600"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M15 19l-7-7 7-7"
                  />
                </svg>
              </button>
              <div>
                <h1 className="text-xl font-bold text-teal-800">{programmeName}</h1>
                {/* Read twice as a wait time — "it shows 2 hrs" — when it is the
                    authoring effort for the steps still to do. Name it plainly:
                    it describes the person's remaining work, not a generation. */}
                <p
                  className="text-teal-600 text-sm"
                  title="How long the remaining steps typically take a person to complete. Nothing is running — this is not a wait time or a countdown."
                >
                  Step {nextStep} of {TOTAL_STEPS} •{' '}
                  {progress?.estimatedTimeRemaining || '~2.5 hours'} of your time to finish the
                  remaining steps
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              {/* A submitted or published curriculum opens its approval page; a finished one is
                  submitted for the super admin's approval (backend services/publication). */}
              {workflow.status === 'review_pending' || workflow.status === 'published' ? (
                <button
                  onClick={() => setShowFinalReview(true)}
                  className="px-5 py-2.5 bg-gradient-to-r from-teal-500 to-teal-600 hover:from-teal-400 hover:to-teal-500 text-white font-medium rounded-lg transition-all shadow-lg shadow-teal-500/20"
                >
                  {workflow.status === 'published' ? 'Published' : 'Approval'}
                </button>
              ) : (
                workflow.step13 &&
                isStepDone(workflow, 12) && (
                  <button
                    onClick={handleCompleteWorkflow}
                    disabled={completeWorkflow.isPending}
                    className="px-5 py-2.5 bg-gradient-to-r from-teal-500 to-teal-600 hover:from-teal-400 hover:to-teal-500 text-white font-medium rounded-lg transition-all shadow-lg shadow-teal-500/20"
                  >
                    {completeWorkflow.isPending ? 'Submitting...' : 'Submit for approval'}
                  </button>
                )
              )}
              {workflow.currentStep >= 9 && workflow.step9 && (
                <button
                  onClick={() => router.push(`/workflow/${id}/ppt`)}
                  className="px-4 py-2 bg-gradient-to-r from-orange-500 to-red-600 hover:from-orange-400 hover:to-red-500 text-white rounded-lg transition-all flex items-center gap-2"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"
                    />
                  </svg>
                  PowerPoints
                </button>
              )}
              <button
                onClick={() => router.push(`/workflow/${id}/export`)}
                className="px-4 py-2 bg-white hover:bg-teal-50 text-teal-700 border border-teal-200 rounded-lg transition-colors"
              >
                Export
              </button>
              <UserMenu />
            </div>
          </div>

          {/* Progress bar */}
          <div className="mt-4">
            <div className="h-1 bg-teal-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-teal-400 to-teal-500 transition-all duration-500"
                style={{ width: `${Math.min(progress?.progressPercent || 0, 100)}%` }}
              />
            </div>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-6 py-6 flex gap-6">
        {/* Sidebar - Step Navigation */}
        <aside className="w-72 flex-shrink-0">
          <div className="bg-white rounded-xl border border-teal-200/50 overflow-hidden sticky top-28 shadow-sm">
            <div className="p-4 border-b border-teal-100 bg-teal-50/50">
              <h2 className="font-semibold text-teal-800">Workflow Steps</h2>
            </div>
            <div className="relative">
              <nav className="p-2 max-h-[calc(100vh-200px)] overflow-y-auto scrollbar-thin scrollbar-track-teal-50 scrollbar-thumb-teal-200 hover:scrollbar-thumb-teal-300">
                {([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as WorkflowStep[]).map((step) => {
                  const stepProgress = workflow.stepProgress.find((p) => p.step === step);
                  // Ticked when the step is done by any of its signals. Progress records alone
                  // drifted: an approved Step 12 showed "in progress" after Step 11 was
                  // re-approved, so the approval looked lost.
                  const stepStatus = isStepDone(workflow, step)
                    ? stepProgress?.status === 'approved'
                      ? 'approved'
                      : 'completed'
                    : stepProgress?.status;
                  const isAccessible = isStepAccessible(step);
                  const isCurrent = workflow.currentStep === step;
                  const isActive = currentStep === step;

                  return (
                    <button
                      key={step}
                      onClick={() => isAccessible && setActiveStep(step)}
                      disabled={!isAccessible}
                      className={`w-full flex items-center gap-3 p-3 rounded-lg transition-all mb-1 ${
                        isActive
                          ? 'bg-teal-100 border border-teal-300'
                          : isAccessible
                            ? 'hover:bg-teal-50/70'
                            : 'opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center border-2 ${getStepStatusColor(
                          stepStatus,
                          isCurrent
                        )}`}
                      >
                        {stepStatus === 'approved' || stepStatus === 'completed' ? (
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
                              d="M5 13l4 4L19 7"
                            />
                          </svg>
                        ) : (
                          <span className="text-sm font-medium">{step}</span>
                        )}
                      </div>
                      <div className="flex-1 text-left">
                        <p
                          className={`text-sm font-medium ${
                            isActive
                              ? 'text-teal-700'
                              : isAccessible
                                ? 'text-teal-800'
                                : 'text-teal-400'
                          }`}
                        >
                          {STEP_NAMES[step]}
                        </p>
                        <p className="text-xs text-teal-500">{ESTIMATED_TIMES[step]}</p>
                      </div>
                      {(stepProgress?.status === 'approved' ||
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        !!(workflow as any)[`step${step}`]?.approvedAt) && (
                        <span className="text-teal-500 text-xs font-medium">Approved</span>
                      )}
                    </button>
                  );
                })}
              </nav>
              {/* Scroll indicator gradient */}
              <div className="absolute bottom-0 left-0 right-0 h-6 bg-gradient-to-t from-white to-transparent pointer-events-none" />
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 min-w-0">
          {/* Step Header */}
          <div className="bg-white rounded-xl border border-teal-200/50 p-6 mb-6 shadow-sm">
            <div className="flex items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-teal-100 to-teal-50 flex items-center justify-center text-teal-600 shrink-0">
                  {STEP_ICONS[currentStep]}
                </div>
                <div className="min-w-0">
                  <h2 className="text-xl font-bold text-teal-800">
                    Step {currentStep}: {STEP_NAMES[currentStep]}
                  </h2>
                  <p className="text-teal-600">{STEP_DESCRIPTIONS[currentStep]}</p>
                </div>
              </div>
              {/* Version history — snapshots are taken before each
                  regeneration of every step, so a prior version can be restored. */}
              <StepVersionHistory
                workflowId={workflow._id}
                stepNumber={currentStep}
                onRestored={handleRefresh}
              />
            </div>
          </div>

          {/* A failed generation is shown as failed, with its reason, never as done. */}
          {(() => {
            const failed = workflow.stepProgress.find(
              (p) => p.step === currentStep && p.status === 'failed'
            );
            return failed ? (
              <div
                role="alert"
                className="mb-6 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800"
              >
                <p className="font-semibold">The last generation of this step failed.</p>
                <p className="mt-1">{failed.error || 'No reason was recorded.'}</p>
                <p className="mt-1 text-red-700">
                  Nothing from that attempt was saved. Generate the step again; if it keeps failing,
                  report it.
                </p>
              </div>
            ) : null;
          })()}

          {/* Steps 6-14 go out of date when Step 5's sources change (Logan Pacey's spec,
              25 November 2026), and Step 11 when lesson plans do; nothing regenerates on its
              own. */}
          {(() => {
            const mark = (workflow as any).staleSteps?.[currentStep];
            return mark ? (
              <div
                role="status"
                className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
              >
                <p className="font-semibold">{mark.message}</p>
                <p className="mt-1">
                  {mark.reason === 'lessons'
                    ? `Step 10's lesson plans changed on ${new Date(mark.at).toLocaleDateString()}, after these slides were made.`
                    : `Step 5's sources changed on ${new Date(mark.at).toLocaleDateString()}, after this step was made, so its approval was removed.`}{' '}
                  Regenerate it, or review it and approve it again. Nothing has been changed for
                  you.
                </p>
              </div>
            ) : null;
          })()}

          {/* A step's first generation waits for the previous step's approval (Logan Pacey,
              November 2026: steps moved on without approval). */}
          {(() => {
            const blocker = generationBlocker(workflow, currentStep);
            return blocker ? (
              <div
                role="status"
                className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
              >
                <p className="font-semibold">Approval needed first</p>
                <p className="mt-1">{blocker}</p>
                <button
                  type="button"
                  onClick={() => setActiveStep((currentStep - 1) as WorkflowStep)}
                  className="mt-2 font-medium text-teal-700 underline underline-offset-2 hover:text-teal-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600"
                >
                  Go to Step {currentStep - 1}
                </button>
              </div>
            ) : null;
          })()}

          {/* Step Content */}
          <div className="bg-white rounded-xl border border-teal-200/50 shadow-sm">
            {/* Drawn here, above every state of the step's own view, so it can always be reached. */}
            <StepNotRequiredControl workflow={workflow} stepNumber={currentStep} />
            <UploadEditedFileControl
              workflow={workflow}
              stepNumber={currentStep}
              onRefresh={handleRefresh}
            />
            {/* A step left out has nothing to show; Step 8 draws its own not-required state. */}
            {currentStep !== 8 &&
            (workflow as unknown as Record<string, { notRequired?: unknown } | undefined>)[
              `step${currentStep}`
            ]?.notRequired ? (
              <div className="h-4" />
            ) : (
              renderStepContent()
            )}
          </div>

          {/* Reviewer feedback on this step (Rejin, 21 October 2026) */}
          <StepFeedbackPanel workflowId={workflow._id} step={currentStep} />
        </main>
      </div>

      {/* Canvas AI Chatbot Side Panel */}
      {workflow && (
        <CanvasChatbot
          workflow={workflow}
          isOpen={isCanvasOpen}
          onClose={() => {
            setIsCanvasOpen(false);
            setCanvasEditTarget(undefined);
          }}
          currentStep={currentStep}
          editTarget={canvasEditTarget}
          onApplyChanges={handleApplyCanvasChanges}
          onRefresh={handleRefresh}
        />
      )}

      {/* Floating Edit with AI Button */}
      {workflow && !isCanvasOpen && (
        <button
          onClick={() => setIsCanvasOpen(true)}
          className="fixed right-6 bottom-6 px-4 py-3 bg-gradient-to-r from-teal-500 to-teal-600 hover:from-teal-400 hover:to-teal-500 text-white font-medium rounded-xl shadow-lg shadow-teal-500/30 flex items-center gap-2 transition-all z-40"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
            />
          </svg>
          Edit with VB
        </button>
      )}

      {/* Completion Modal */}
      {showCompletionModal && (
        <div className="fixed inset-0 bg-teal-900/40 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-8 w-full max-w-md border border-teal-200 shadow-xl text-center">
            <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-gradient-to-br from-teal-100 to-teal-50 flex items-center justify-center">
              <svg
                className="w-10 h-10 text-teal-500"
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
            <h2 className="text-2xl font-bold text-teal-800 mb-2">🎉 Curriculum Complete!</h2>
            <p className="text-teal-600 mb-6">
              Your curriculum has been successfully generated and is ready for export or PowerPoint
              generation.
            </p>
            <div className="flex flex-col gap-3">
              <div className="flex gap-3">
                <button
                  onClick={() => setShowCompletionModal(false)}
                  className="flex-1 px-4 py-3 bg-teal-100 hover:bg-teal-200 text-teal-700 rounded-lg transition-colors"
                >
                  Continue Editing
                </button>
                <button
                  onClick={() => router.push(`/workflow/${id}/export`)}
                  className="flex-1 px-4 py-3 bg-gradient-to-r from-teal-500 to-teal-600 hover:from-teal-400 hover:to-teal-500 text-white font-medium rounded-lg transition-all"
                >
                  Export Document
                </button>
              </div>
              <button
                onClick={() => router.push(`/workflow/${id}/ppt`)}
                className="w-full px-4 py-3 bg-gradient-to-r from-orange-500 to-red-600 hover:from-orange-400 hover:to-red-500 text-white font-medium rounded-lg transition-all flex items-center justify-center gap-2"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"
                  />
                </svg>
                Generate PowerPoints
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

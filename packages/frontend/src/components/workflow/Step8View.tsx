'use client';

import ApprovalOverridePanel from './ApprovalOverridePanel';
import { useState, useEffect } from 'react';
import { useSubmitStep8, useApproveStep8 } from '@/hooks/useWorkflow';
import { api } from '@/lib/api';
import {
  CurriculumWorkflow,
  CaseStudy,
  CaseProposal,
  CaseType,
  CaseDifficulty,
} from '@/types/workflow';
import {
  useGeneration,
  GenerationProgressBar,
  formatStepEstimate,
} from '@/contexts/GenerationContext';
import { useStepStatus } from '@/hooks/useStepStatus';
import { EditTarget } from './EditWithAIButton';
import StepDownloadButton from './StepDownloadButton';

interface Props {
  workflow: CurriculumWorkflow;
  onComplete: () => void;
  onRefresh: () => void;
  onOpenCanvas?: (target: EditTarget) => void;
}

// Case type colors and labels
const CASE_TYPE_COLORS: Record<CaseType, string> = {
  practice: 'bg-green-500/20 text-green-400 border-green-500/30',
  discussion: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  assessment_ready: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
};

const CASE_TYPE_LABELS: Record<CaseType, string> = {
  practice: 'Practice',
  discussion: 'Discussion',
  assessment_ready: 'Assessment-Ready',
};

const _CASE_TYPE_DESCRIPTIONS: Record<CaseType, string> = {
  practice: 'Ungraded learning activity - build confidence, allow trial and error',
  discussion: 'Forum prompt - graded on participation, encourage perspective-sharing',
  assessment_ready: 'Structured scenario with hooks for future question development',
};

// Difficulty colors
const DIFFICULTY_COLORS: Record<CaseDifficulty, string> = {
  entry: 'bg-green-500/20 text-green-400',
  intermediate: 'bg-amber-500/20 text-amber-400',
  advanced: 'bg-red-500/20 text-red-400',
};

// Case Proposal Card (Stage 1) - kept for future two-stage implementation
function _ProposalCard({
  proposal,
  isSelected,
  onToggle,
}: {
  proposal: CaseProposal;
  isSelected: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      onClick={onToggle}
      className={`rounded-lg p-4 border cursor-pointer transition-all ${
        isSelected
          ? 'bg-cyan-500/10 border-cyan-500'
          : 'bg-teal-50/50 border-teal-200 hover:border-teal-300'
      }`}
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <h4 className="text-teal-800 font-medium">{proposal.title}</h4>
        <div className="flex items-center gap-2">
          <span className={`text-xs px-2 py-0.5 rounded ${CASE_TYPE_COLORS[proposal.caseType]}`}>
            {CASE_TYPE_LABELS[proposal.caseType]}
          </span>
          <span className={`text-xs px-2 py-0.5 rounded ${DIFFICULTY_COLORS[proposal.difficulty]}`}>
            {proposal.difficulty}
          </span>
        </div>
      </div>
      <p className="text-sm text-teal-700 mb-2">{proposal.abstract}</p>
      <p className="text-xs text-teal-500">{proposal.mappingSummary}</p>
      {isSelected && (
        <div className="mt-2 pt-2 border-t border-cyan-500/30">
          <span className="text-xs text-cyan-400">✓ Selected for development</span>
        </div>
      )}
    </div>
  );
}

// Case Study Edit Modal Component
function CaseStudyEditModal({
  caseStudy,
  onSave,
  onCancel,
  isSaving,
  error,
}: {
  caseStudy: CaseStudy;
  onSave: (updatedCaseStudy: CaseStudy) => void;
  onCancel: () => void;
  isSaving: boolean;
  error?: string | null;
}) {
  const [title, setTitle] = useState(caseStudy.title || '');
  const [caseType, setCaseType] = useState<CaseType>(caseStudy.caseType || 'practice');
  const [difficulty, setDifficulty] = useState<CaseDifficulty>(
    caseStudy.difficulty || 'intermediate'
  );
  const [scenario, setScenario] = useState(caseStudy.scenario || '');
  const [organizationalContext, setOrganizationalContext] = useState(
    caseStudy.organizationalContext || ''
  );
  const [backgroundInformation, setBackgroundInformation] = useState(
    caseStudy.backgroundInformation || ''
  );
  const [challengeDescription, setChallengeDescription] = useState(
    caseStudy.challengeDescription || ''
  );
  const [industryContext, setIndustryContext] = useState(caseStudy.industryContext || '');
  const [brandName, setBrandName] = useState(caseStudy.brandName || '');
  const [linkedMLOs, setLinkedMLOs] = useState<string[]>(caseStudy.linkedMLOs || []);
  const [suggestedTiming, setSuggestedTiming] = useState(caseStudy.suggestedTiming || '');
  const [estimatedDuration, setEstimatedDuration] = useState(caseStudy.estimatedDuration || '');
  const [learningApplication, setLearningApplication] = useState(
    caseStudy.learningApplication || ''
  );
  const [suggestedApproach, setSuggestedApproach] = useState(caseStudy.suggestedApproach || '');
  const [discussionPrompts, setDiscussionPrompts] = useState<string[]>(
    caseStudy.discussionPrompts || []
  );
  const [ethicsCompliant, setEthicsCompliant] = useState(caseStudy.ethicsCompliant ?? true);
  const [noPII, setNoPII] = useState(caseStudy.noPII ?? true);
  const [mloInput, setMloInput] = useState('');
  const [promptInput, setPromptInput] = useState('');

  const wordCount = scenario.split(/\s+/).filter(Boolean).length;

  const handleSave = () => {
    onSave({
      ...caseStudy,
      title,
      caseType,
      difficulty,
      scenario,
      wordCount,
      organizationalContext,
      backgroundInformation,
      challengeDescription,
      industryContext,
      brandName,
      linkedMLOs,
      suggestedTiming,
      estimatedDuration,
      learningApplication,
      suggestedApproach,
      discussionPrompts,
      ethicsCompliant,
      noPII,
    });
  };

  const addMLO = () => {
    if (mloInput.trim()) {
      setLinkedMLOs([...linkedMLOs, mloInput.trim()]);
      setMloInput('');
    }
  };

  const removeMLO = (index: number) => {
    setLinkedMLOs(linkedMLOs.filter((_, i) => i !== index));
  };

  const addPrompt = () => {
    if (promptInput.trim()) {
      setDiscussionPrompts([...discussionPrompts, promptInput.trim()]);
      setPromptInput('');
    }
  };

  const removePrompt = (index: number) => {
    setDiscussionPrompts(discussionPrompts.filter((_, i) => i !== index));
  };

  return (
    <div className="fixed inset-0 bg-teal-900/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl border border-teal-200 w-full max-w-4xl max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-teal-200">
          <h3 className="text-lg font-semibold text-teal-800 flex items-center gap-2">
            Edit <span className="text-purple-400">Case Study</span>
          </h3>
        </div>

        <div className="p-6 space-y-5">
          {/* Title */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500"
              placeholder="Enter case study title..."
            />
          </div>

          {/* Case Type and Difficulty */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-teal-700 mb-2">Case Type</label>
              <select
                value={caseType}
                onChange={(e) => setCaseType(e.target.value as CaseType)}
                className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 focus:outline-none focus:border-teal-500"
              >
                <option value="practice">Practice</option>
                <option value="discussion">Discussion</option>
                <option value="assessment_ready">Assessment-Ready</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-teal-700 mb-2">Difficulty</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as CaseDifficulty)}
                className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 focus:outline-none focus:border-teal-500"
              >
                <option value="entry">Entry</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>
          </div>

          {/* Organizational Context */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">
              Organizational Context
            </label>
            <textarea
              value={organizationalContext}
              onChange={(e) => setOrganizationalContext(e.target.value)}
              rows={2}
              className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500 resize-none"
              placeholder="Brief organizational context..."
            />
          </div>

          {/* Challenge Description */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">
              Challenge Description
            </label>
            <textarea
              value={challengeDescription}
              onChange={(e) => setChallengeDescription(e.target.value)}
              rows={3}
              className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500 resize-none"
              placeholder="Main challenge or problem..."
            />
          </div>

          {/* Full Scenario */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">
              Full Scenario
              <span
                className={`ml-2 text-xs ${wordCount >= 400 && wordCount <= 800 ? 'text-emerald-400' : 'text-amber-400'}`}
              >
                ({wordCount}/400-800 words)
              </span>
            </label>
            <textarea
              value={scenario}
              onChange={(e) => setScenario(e.target.value)}
              rows={8}
              className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500 resize-none"
              placeholder="Full case study scenario..."
            />
          </div>

          {/* Background Information */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">
              Background Information
            </label>
            <textarea
              value={backgroundInformation}
              onChange={(e) => setBackgroundInformation(e.target.value)}
              rows={3}
              className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500 resize-none"
              placeholder="Additional background context..."
            />
          </div>

          {/* Industry Context and Brand Name */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-teal-700 mb-2">
                Industry Context
              </label>
              <input
                type="text"
                value={industryContext}
                onChange={(e) => setIndustryContext(e.target.value)}
                className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500"
                placeholder="e.g., Healthcare, Technology"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-teal-700 mb-2">Brand Name</label>
              <input
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500"
                placeholder="Organization name"
              />
            </div>
          </div>

          {/* Linked MLOs */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">Linked MLOs</label>
            <div className="flex gap-2 mb-2">
              <input
                type="text"
                value={mloInput}
                onChange={(e) => setMloInput(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && (e.preventDefault(), addMLO())}
                className="flex-1 px-4 py-2 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500"
                placeholder="Add an MLO..."
              />
              <button
                type="button"
                onClick={addMLO}
                className="px-4 py-2 bg-purple-500/20 text-purple-400 rounded-lg hover:bg-purple-500/30 transition-colors"
              >
                Add
              </button>
            </div>
            {linkedMLOs.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {linkedMLOs.map((mlo, i) => (
                  <span
                    key={i}
                    className="px-3 py-1 bg-teal-100 text-teal-700 rounded-full text-sm flex items-center gap-2"
                  >
                    {mlo}
                    <button
                      type="button"
                      onClick={() => removeMLO(i)}
                      className="text-teal-500 hover:text-red-400"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Timing and Duration */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-teal-700 mb-2">
                Suggested Timing
              </label>
              <input
                type="text"
                value={suggestedTiming}
                onChange={(e) => setSuggestedTiming(e.target.value)}
                className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500"
                placeholder="e.g., After Module 5 core readings"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-teal-700 mb-2">
                Estimated Duration
              </label>
              <input
                type="text"
                value={estimatedDuration}
                onChange={(e) => setEstimatedDuration(e.target.value)}
                className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500"
                placeholder="e.g., 90 min individual + 30 min group"
              />
            </div>
          </div>

          {/* Learning Application */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">
              Learning Application
            </label>
            <textarea
              value={learningApplication}
              onChange={(e) => setLearningApplication(e.target.value)}
              rows={2}
              className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500 resize-none"
              placeholder="How this case applies learning..."
            />
          </div>

          {/* Practice Case: Suggested Approach */}
          {caseType === 'practice' && (
            <div>
              <label className="block text-sm font-medium text-teal-700 mb-2">
                Suggested Approach
              </label>
              <textarea
                value={suggestedApproach}
                onChange={(e) => setSuggestedApproach(e.target.value)}
                rows={3}
                className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500 resize-none"
                placeholder="Suggested approach for learners..."
              />
            </div>
          )}

          {/* Discussion Case: Prompts */}
          {caseType === 'discussion' && (
            <div>
              <label className="block text-sm font-medium text-teal-700 mb-2">
                Discussion Prompts
              </label>
              <div className="flex gap-2 mb-2">
                <input
                  type="text"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && (e.preventDefault(), addPrompt())}
                  className="flex-1 px-4 py-2 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500"
                  placeholder="Add a discussion prompt..."
                />
                <button
                  type="button"
                  onClick={addPrompt}
                  className="px-4 py-2 bg-purple-500/20 text-purple-400 rounded-lg hover:bg-purple-500/30 transition-colors"
                >
                  Add
                </button>
              </div>
              {discussionPrompts.length > 0 && (
                <div className="space-y-2">
                  {discussionPrompts.map((prompt, i) => (
                    <div key={i} className="flex items-start gap-2 p-2 bg-white rounded">
                      <span className="text-sm text-teal-700 flex-1">{prompt}</span>
                      <button
                        type="button"
                        onClick={() => removePrompt(i)}
                        className="text-teal-500 hover:text-red-400"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Ethics Compliance */}
          <div className="grid grid-cols-2 gap-4">
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                id="ethicsCompliant"
                checked={ethicsCompliant}
                onChange={(e) => setEthicsCompliant(e.target.checked)}
                className="w-4 h-4 text-purple-600 bg-teal-50 border-teal-300 rounded focus:ring-purple-500"
              />
              <label htmlFor="ethicsCompliant" className="text-sm text-teal-700">
                Ethics Compliant
              </label>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                id="noPII"
                checked={noPII}
                onChange={(e) => setNoPII(e.target.checked)}
                className="w-4 h-4 text-purple-600 bg-teal-50 border-teal-300 rounded focus:ring-purple-500"
              />
              <label htmlFor="noPII" className="text-sm text-teal-700">
                No PII (Personally Identifiable Information)
              </label>
            </div>
          </div>
        </div>

        {/* Error Display */}
        {error && (
          <div className="px-6 pb-4">
            <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4">
              <p className="text-red-400 text-sm">{error}</p>
            </div>
          </div>
        )}

        <div className="p-6 border-t border-teal-200 flex justify-end gap-3">
          <button
            onClick={onCancel}
            disabled={isSaving}
            className="px-5 py-2.5 text-teal-600 hover:text-teal-600 transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={isSaving || !title.trim()}
            className="px-5 py-2.5 bg-gradient-to-r from-purple-500 to-pink-600 hover:from-purple-400 hover:to-pink-500 text-teal-800 font-medium rounded-lg transition-all disabled:opacity-50 flex items-center gap-2"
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

// Full Case Study Card (Stage 2)
function CaseStudyCard({
  caseStudy,
  onEdit,
}: {
  caseStudy: CaseStudy;
  onEdit?: (caseStudy: CaseStudy) => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="bg-white rounded-lg border border-teal-200 overflow-hidden">
      {/* Header */}
      <div className="p-4">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="flex-1">
            <h4 className="text-teal-800 font-medium">{caseStudy.title}</h4>
            <p className="text-sm text-teal-600">{caseStudy.moduleTitle || caseStudy.moduleId}</p>
          </div>
          <div className="flex items-start gap-2">
            <div className="flex flex-col items-end gap-1">
              <span
                className={`text-xs px-2 py-1 rounded border ${CASE_TYPE_COLORS[caseStudy.caseType]}`}
              >
                {CASE_TYPE_LABELS[caseStudy.caseType]}
              </span>
              <span
                className={`text-xs px-2 py-0.5 rounded ${DIFFICULTY_COLORS[caseStudy.difficulty]}`}
              >
                {caseStudy.difficulty}
              </span>
            </div>
            {onEdit && (
              <button
                onClick={() => onEdit(caseStudy)}
                className="px-3 py-1.5 bg-purple-500/20 hover:bg-purple-500/30 text-purple-400 rounded-lg transition-colors text-sm font-medium flex items-center gap-1"
                title="Edit case study"
              >
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                  />
                </svg>
                Edit
              </button>
            )}
          </div>
        </div>

        {/* Organizational Context */}
        <div className="bg-teal-50 rounded-lg p-3 mb-3">
          <p className="text-xs text-teal-500 mb-1">Organizational Context</p>
          <p className="text-sm text-teal-700">{caseStudy.organizationalContext}</p>
        </div>

        {/* Challenge */}
        <div className="mb-3">
          <p className="text-xs text-teal-500 mb-1">Challenge</p>
          <p className="text-sm text-teal-800">{caseStudy.challengeDescription}</p>
        </div>

        {/* Word count indicator */}
        <div className="flex items-center gap-4 text-xs">
          <span
            className={`${caseStudy.wordCount >= 400 && caseStudy.wordCount <= 800 ? 'text-emerald-400' : 'text-amber-400'}`}
          >
            {caseStudy.wordCount} words
          </span>
          <span className="text-teal-500">{caseStudy.industryContext}</span>
          {caseStudy.hasDataAssets && <span className="text-cyan-400">📊 Data Assets</span>}
          {caseStudy.hasHooks && <span className="text-purple-400">🎯 Assessment Hooks</span>}
        </div>
      </div>

      {/* Expand Button */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full px-4 py-2 flex items-center justify-between text-xs text-teal-600 hover:bg-teal-50/30 transition-colors border-t border-teal-200/50"
      >
        <span>
          MLOs: {caseStudy.linkedMLOs?.join(', ')} |
          {caseStudy.suggestedTiming && ` ${caseStudy.suggestedTiming}`}
        </span>
        <svg
          className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* Expanded Content */}
      {expanded && (
        <div className="px-4 pb-4 space-y-4 border-t border-teal-200/50">
          {/* Full Scenario */}
          <div className="pt-3">
            <p className="text-xs text-teal-500 mb-2">Full Scenario</p>
            <p className="text-sm text-teal-700 whitespace-pre-line">{caseStudy.scenario}</p>
          </div>

          {/* Background */}
          {caseStudy.backgroundInformation && (
            <div>
              <p className="text-xs text-teal-500 mb-1">Background Information</p>
              <p className="text-sm text-teal-600">{caseStudy.backgroundInformation}</p>
            </div>
          )}

          {/* Data Assets */}
          {caseStudy.dataAssets && caseStudy.dataAssets.length > 0 && (
            <div>
              <p className="text-xs text-cyan-400 mb-2">📊 Data Assets</p>
              {caseStudy.dataAssets.map((asset, i) => (
                <div key={i} className="bg-teal-50 rounded p-2 mb-2">
                  <p className="text-sm text-teal-800 font-medium">{asset.name}</p>
                  <p className="text-xs text-teal-600 mb-2">{asset.description}</p>
                  <div className="flex flex-wrap gap-1">
                    {asset.columns.map((col) => (
                      <span key={col.name} className="text-xs px-2 py-0.5 bg-teal-100 rounded">
                        {col.name}: {col.type}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Assessment Hooks (Assessment-Ready cases) */}
          {caseStudy.assessmentHooks && (
            <div className="bg-purple-500/10 rounded-lg p-3 border border-purple-500/20">
              <p className="text-xs text-purple-400 font-medium mb-3">🎯 Assessment Hooks</p>

              {/* Key Facts */}
              {caseStudy.assessmentHooks.keyFacts?.length > 0 && (
                <div className="mb-3">
                  <p className="text-xs text-teal-600 mb-1">
                    Key Facts ({caseStudy.assessmentHooks.keyFacts.length}/10-15)
                  </p>
                  <ul className="text-xs text-teal-700 space-y-1">
                    {caseStudy.assessmentHooks.keyFacts.slice(0, 5).map((fact, i) => (
                      <li key={i}>• {fact}</li>
                    ))}
                    {caseStudy.assessmentHooks.keyFacts.length > 5 && (
                      <li className="text-teal-500">
                        +{caseStudy.assessmentHooks.keyFacts.length - 5} more...
                      </li>
                    )}
                  </ul>
                </div>
              )}

              {/* Misconceptions */}
              {caseStudy.assessmentHooks.misconceptions?.length > 0 && (
                <div className="mb-3">
                  <p className="text-xs text-teal-600 mb-1">
                    Common Misconceptions ({caseStudy.assessmentHooks.misconceptions.length}/5-8)
                  </p>
                  <ul className="text-xs text-amber-400/80 space-y-1">
                    {caseStudy.assessmentHooks.misconceptions.slice(0, 3).map((m, i) => (
                      <li key={i}>⚠ {m}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Decision Points */}
              {caseStudy.assessmentHooks.decisionPoints?.length > 0 && (
                <div className="mb-3">
                  <p className="text-xs text-teal-600 mb-1">
                    Decision Points ({caseStudy.assessmentHooks.decisionPoints.length}/3-5)
                  </p>
                  <ul className="text-xs text-cyan-400/80 space-y-1">
                    {caseStudy.assessmentHooks.decisionPoints.map((dp, i) => (
                      <li key={i}>→ {dp}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Terminology */}
              {caseStudy.assessmentHooks.terminology?.length > 0 && (
                <div>
                  <p className="text-xs text-teal-600 mb-1">Terminology</p>
                  <div className="flex flex-wrap gap-1">
                    {caseStudy.assessmentHooks.terminology.map((t, i) => (
                      <span
                        key={i}
                        className="text-xs px-2 py-0.5 bg-teal-100 rounded"
                        title={t.definition}
                      >
                        {t.term}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Practice Case: Suggested Approach */}
          {caseStudy.caseType === 'practice' && caseStudy.suggestedApproach && (
            <div className="bg-green-500/10 rounded-lg p-3 border border-green-500/20">
              <p className="text-xs text-green-400 font-medium mb-1">Suggested Approach</p>
              <p className="text-sm text-teal-700">{caseStudy.suggestedApproach}</p>
            </div>
          )}

          {/* Discussion Case: Prompts */}
          {caseStudy.caseType === 'discussion' && caseStudy.discussionPrompts && (
            <div className="bg-blue-500/10 rounded-lg p-3 border border-blue-500/20">
              <p className="text-xs text-blue-400 font-medium mb-1">Discussion Prompts</p>
              <ul className="text-sm text-teal-700 space-y-1">
                {caseStudy.discussionPrompts.map((prompt, i) => (
                  <li key={i}>• {prompt}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Learning Application */}
          {caseStudy.learningApplication && (
            <div>
              <p className="text-xs text-teal-500 mb-1">Learning Application</p>
              <p className="text-sm text-teal-600">{caseStudy.learningApplication}</p>
            </div>
          )}

          {/* Usage Guidance */}
          <div className="pt-2 border-t border-teal-200/50 flex gap-4 text-xs text-teal-500">
            {caseStudy.estimatedDuration && <span>⏱ {caseStudy.estimatedDuration}</span>}
            <span className={caseStudy.ethicsCompliant ? 'text-emerald-400' : 'text-red-400'}>
              {caseStudy.ethicsCompliant ? '✓ Ethics Compliant' : '⚠ Ethics Review Needed'}
            </span>
            {caseStudy.noPII && <span className="text-emerald-400">✓ No PII</span>}
          </div>

          {/* Edit Button */}
          {onEdit && (
            <div className="pt-2 border-t border-teal-200/50">
              <button
                onClick={() => onEdit(caseStudy)}
                className="w-full px-4 py-2 bg-purple-500/20 text-purple-400 hover:bg-purple-500/30 rounded-lg transition-colors text-sm font-medium"
              >
                ✏️ Edit Case Study
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Step8View({ workflow, onComplete, onRefresh }: Props) {
  const submitStep8 = useSubmitStep8();
  const approveStep8 = useApproveStep8();
  const [error, setError] = useState<string | null>(null);
  // What the step's own checks found when approval was refused (ApprovalOverridePanel).
  const [overrideIssues, setOverrideIssues] = useState<string[] | null>(null);
  const [_selectedProposals, _setSelectedProposals] = useState<string[]>([]);
  const [filterType, setFilterType] = useState<CaseType | 'all'>('all');
  const { startGeneration, completeGeneration, failGeneration, isGenerating } = useGeneration();

  // Background job polling for Step 8
  const {
    status: stepStatus,
    startPolling,
    isPolling,
    isGenerationActive: isQueueActive,
  } = useStepStatus(workflow._id, 8, {
    pollInterval: 10000,
    autoStart: true,
    onComplete: () => {
      completeGeneration(workflow._id, 8);
      onRefresh();
    },
    onFailed: (err) => {
      failGeneration(workflow._id, 8, err);
      setError(err);
    },
  });

  // Edit state for case studies
  const [editingCaseStudy, setEditingCaseStudy] = useState<CaseStudy | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const isCurrentlyGenerating =
    isGenerating(workflow._id, 8) || submitStep8.isPending || isPolling || isQueueActive;

  // Check for completion when data appears
  useEffect(() => {
    if (
      (workflow.step8?.caseStudies?.length ?? 0) > 0 ||
      (workflow.step8?.proposals?.length ?? 0) > 0
    ) {
      completeGeneration(workflow._id, 8);
    }
  }, [workflow.step8, workflow._id, completeGeneration]);

  const handleGenerateProposals = async () => {
    if (
      workflow.step8?.caseStudies?.length &&
      !window.confirm(
        'Regenerate the case studies?\n\nThis replaces the current case studies with a fresh AI generation. The current version is saved to Version history (clock icon at the top of this step) so you can restore it any time.\n\nContinue?'
      )
    ) {
      return;
    }
    setError(null);
    startGeneration(workflow._id, 8);
    try {
      const response = await submitStep8.mutateAsync(workflow._id);
      if ((response as any)?.data?.jobId) {
        startPolling();
      } else {
        completeGeneration(workflow._id, 8);
        onRefresh();
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to generate case studies';
      console.error('Failed to generate case studies:', err);
      failGeneration(workflow._id, 8, errorMessage);
      setError(errorMessage);
    }
  };

  const handleApprove = async (notRequired = false, overrideReason?: string) => {
    setError(null);
    try {
      await approveStep8.mutateAsync({ id: workflow._id, notRequired, overrideReason });
      setOverrideIssues(null);
      onComplete();
    } catch (caught) {
      const err = caught as { code?: string; details?: string[] };
      // The step failed its own checks: show them, with a way to approve with a reason.
      if (err?.code === 'OVERRIDE_REQUIRED') {
        setOverrideIssues(err.details || []);
        return;
      }
      const errorMessage =
        caught instanceof Error ? caught.message : 'Failed to approve Step 8';
      console.error('Failed to approve Step 8:', caught);
      setError(errorMessage);
    }
  };

  // Handle editing a case study
  const handleEditCaseStudy = (caseStudy: CaseStudy) => {
    setEditingCaseStudy(caseStudy);
  };

  // Handle saving edited case study
  const handleSaveCaseStudy = async (updatedCaseStudy: CaseStudy) => {
    setIsSavingEdit(true);
    setError(null);

    console.log('[Step8] Saving case study:', {
      workflowId: workflow._id,
      caseStudyId: updatedCaseStudy.id,
      title: updatedCaseStudy.title,
    });

    try {
      const payload = {
        title: updatedCaseStudy.title,
        caseType: updatedCaseStudy.caseType,
        difficulty: updatedCaseStudy.difficulty,
        scenario: updatedCaseStudy.scenario,
        organizationalContext: updatedCaseStudy.organizationalContext,
        backgroundInformation: updatedCaseStudy.backgroundInformation,
        challengeDescription: updatedCaseStudy.challengeDescription,
        industryContext: updatedCaseStudy.industryContext,
        brandName: updatedCaseStudy.brandName,
        linkedMLOs: updatedCaseStudy.linkedMLOs,
        suggestedTiming: updatedCaseStudy.suggestedTiming,
        estimatedDuration: updatedCaseStudy.estimatedDuration,
        learningApplication: updatedCaseStudy.learningApplication,
        suggestedApproach: updatedCaseStudy.suggestedApproach,
        discussionPrompts: updatedCaseStudy.discussionPrompts,
        ethicsCompliant: updatedCaseStudy.ethicsCompliant,
        noPII: updatedCaseStudy.noPII,
      };

      console.log(
        '[Step8] Sending PUT request to:',
        `/api/v3/workflow/${workflow._id}/step8/case/${updatedCaseStudy.id}`
      );
      console.log('[Step8] Payload:', payload);

      const response = await api.put(
        `/api/v3/workflow/${workflow._id}/step8/case/${updatedCaseStudy.id}`,
        payload
      );

      console.log('[Step8] ✅ Save successful:', response.data);

      // Close modal
      setEditingCaseStudy(null);

      // Force refresh the workflow data
      console.log('[Step8] Refreshing workflow data...');
      await onRefresh();
      console.log('[Step8] ✅ Refresh complete');
    } catch (err: any) {
      console.error('[Step8] ❌ Failed to save case study:', err);
      console.error('[Step8] Error details:', {
        message: err.message,
        response: err.response?.data,
        status: err.response?.status,
      });

      // The error message comes from the axios interceptor
      const errorMessage = err.message || 'Failed to save changes';
      setError(errorMessage);

      // Don't close modal on error so user can see the error and try again
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Handle canceling case study edit
  const handleCancelCaseStudyEdit = () => {
    setEditingCaseStudy(null);
  };

  const hasStep8Data =
    workflow.step8 &&
    (workflow.step8.caseStudies?.length > 0 || workflow.step8.proposals?.length > 0);
  const isApproved = !!workflow.step8?.approvedAt;
  const validation = workflow.step8?.validationReport;

  // The server refuses to approve a Step 8 with no case studies unless the author records that
  // the programme does not require them. Shown in both views: a generation that produced
  // nothing leaves the page in its pre-generation view, where this control never rendered, so
  // the one remedy the server offers could not be reached.
  const notRequiredControl =
    !isApproved && !isCurrentlyGenerating && (workflow.step8?.caseStudies?.length ?? 0) === 0 ? (
      <div className="text-center space-y-2">
        <p className="text-xs text-amber-500">
          {workflow.step8
            ? 'The last generation produced no case studies, so Step 8 cannot be approved as complete. Generate them again, or record that this programme does not require case studies.'
            : 'If this programme does not use case studies, record that instead of generating them.'}
        </p>
        <button
          onClick={() => {
            if (
              window.confirm(
                'Approve Step 8 with no case studies? This is recorded as "case studies not required" for this programme.'
              )
            ) {
              handleApprove(true);
            }
          }}
          disabled={approveStep8.isPending}
          className="text-xs text-teal-600 underline hover:text-teal-700 disabled:opacity-50"
        >
          Case studies are not required for this programme
        </button>
      </div>
    ) : null;

  // Filter cases by type
  const displayedCases =
    filterType === 'all'
      ? workflow.step8?.caseStudies || []
      : workflow.step8?.casesByType?.[filterType] || [];

  return (
    <div className="p-6 max-w-5xl mx-auto">
      {/* Show generating state even when navigating back */}
      {isCurrentlyGenerating && !hasStep8Data && (
        <div className="mb-6 bg-gradient-to-br from-purple-500/10 to-pink-500/10 border border-purple-500/30 rounded-xl p-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-8 h-8 border-3 border-purple-500 border-t-transparent rounded-full animate-spin" />
            <div>
              <h3 className="text-lg font-semibold text-teal-800">Generating Case Studies...</h3>
              <p className="text-sm text-teal-600">
                {`This may take ${formatStepEstimate(8)}.`} You can navigate away and come back.
              </p>
            </div>
          </div>
          <GenerationProgressBar
            workflowId={workflow._id}
            step={8}
            queueStatus={stepStatus?.status}
          />
        </div>
      )}

      {!hasStep8Data && !isCurrentlyGenerating ? (
        // Pre-Generation View
        <div className="space-y-6">
          {/* About This Step */}
          <div className="bg-gradient-to-br from-purple-500/10 to-pink-500/10 border border-purple-500/30 rounded-xl p-5">
            <h3 className="text-purple-400 font-semibold mb-3 flex items-center gap-2">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
                />
              </svg>
              Step 8: Case Studies (Practice, Discussion, or Assessment-Ready)
            </h3>
            <p className="text-sm text-teal-700 mb-4">
              Generate realistic, industry-relevant scenarios with optional data assets and
              <strong className="text-purple-400"> assessment hooks</strong>.
              <strong className="text-amber-400">
                {' '}
                This step does NOT generate assessment questions
              </strong>{' '}
              - only hooks for future question development.
            </p>

            {/* Three Case Types */}
            <div className="grid md:grid-cols-3 gap-4 text-sm">
              <div className="bg-green-500/10 rounded-lg p-3 border border-green-500/20">
                <p className="text-green-400 font-medium mb-2">📚 Practice Cases</p>
                <ul className="text-xs text-teal-600 space-y-1">
                  <li>• Ungraded learning activities</li>
                  <li>• Build confidence</li>
                  <li>• Include suggested approaches</li>
                </ul>
              </div>
              <div className="bg-blue-500/10 rounded-lg p-3 border border-blue-500/20">
                <p className="text-blue-400 font-medium mb-2">💬 Discussion Cases</p>
                <ul className="text-xs text-teal-600 space-y-1">
                  <li>• Forum prompts</li>
                  <li>• Graded on participation</li>
                  <li>• Encourage perspective-sharing</li>
                </ul>
              </div>
              <div className="bg-purple-500/10 rounded-lg p-3 border border-purple-500/20">
                <p className="text-purple-400 font-medium mb-2">🎯 Assessment-Ready</p>
                <ul className="text-xs text-teal-600 space-y-1">
                  <li>• Structured scenarios with hooks</li>
                  <li>• Key facts, misconceptions</li>
                  <li>• Decision points, terminology</li>
                </ul>
              </div>
            </div>

            {/* Two-Stage Process */}
            <div className="mt-4 bg-white rounded-lg p-3">
              <p className="text-teal-600 font-medium mb-2">Two-Stage Process</p>
              <div className="flex items-center gap-4 text-xs">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-cyan-500/20 text-cyan-400 flex items-center justify-center">
                    1
                  </span>
                  <span className="text-teal-700">Generate Proposals (1-3 per module)</span>
                </div>
                <span className="text-teal-300">→</span>
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-cyan-500/20 text-cyan-400 flex items-center justify-center">
                    2
                  </span>
                  <span className="text-teal-700">Develop Selected Cases (400-800 words)</span>
                </div>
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
            onClick={handleGenerateProposals}
            disabled={isCurrentlyGenerating}
            className="w-full py-4 bg-gradient-to-r from-purple-500 to-pink-600 hover:from-purple-400 hover:to-pink-500 text-teal-800 font-medium rounded-lg transition-all disabled:opacity-50"
          >
            {isCurrentlyGenerating ? (
              <span className="flex items-center justify-center gap-2">
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                Generating Case Studies...
              </span>
            ) : (
              'Generate Case Studies'
            )}
          </button>
          {notRequiredControl}
        </div>
      ) : (
        // Display Generated Content
        <div className="space-y-6">
          {/* Overall Stats */}
          <div className="grid grid-cols-5 gap-4">
            <div className="bg-white rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-teal-800">{workflow.step8?.totalCases || 0}</p>
              <p className="text-xs text-teal-500 mt-1">Total Cases</p>
            </div>
            <div className="bg-white rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-green-400">
                {workflow.step8?.practiceCount || 0}
              </p>
              <p className="text-xs text-teal-500 mt-1">Practice</p>
            </div>
            <div className="bg-white rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-blue-400">
                {workflow.step8?.discussionCount || 0}
              </p>
              <p className="text-xs text-teal-500 mt-1">Discussion</p>
            </div>
            <div className="bg-white rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-purple-400">
                {workflow.step8?.assessmentReadyCount || 0}
              </p>
              <p className="text-xs text-teal-500 mt-1">Assessment-Ready</p>
            </div>
            <div className="bg-white rounded-xl p-4 border border-teal-200 text-center">
              <p
                className={`text-3xl font-bold ${workflow.step8?.isValid ? 'text-emerald-400' : 'text-red-400'}`}
              >
                {workflow.step8?.isValid ? '✓' : '✗'}
              </p>
              <p className="text-xs text-teal-500 mt-1">Valid</p>
            </div>
          </div>

          {/* Validation Report */}
          {validation && (
            <div
              className={`rounded-lg p-4 border ${workflow.step8?.isValid ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-amber-500/10 border-amber-500/30'}`}
            >
              <h4
                className={`font-medium mb-3 ${workflow.step8?.isValid ? 'text-emerald-400' : 'text-amber-400'}`}
              >
                Validation Report
              </h4>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs">
                <span
                  className={validation.allMappedToModule ? 'text-emerald-400' : 'text-red-400'}
                >
                  {validation.allMappedToModule ? '✓' : '✗'} Mapped to Module
                </span>
                <span className={validation.allMappedToMLO ? 'text-emerald-400' : 'text-red-400'}>
                  {validation.allMappedToMLO ? '✓' : '✗'} Mapped to MLO
                </span>
                <span className={validation.wordCountValid ? 'text-emerald-400' : 'text-red-400'}>
                  {validation.wordCountValid ? '✓' : '✗'} Word Count (400-800)
                </span>
                <span className={validation.ethicsCompliant ? 'text-emerald-400' : 'text-red-400'}>
                  {validation.ethicsCompliant ? '✓' : '✗'} Ethics Compliant
                </span>
                {validation.hooksComplete === null ? (
                  <span className="text-slate-400">— Hooks (no assessment-ready cases)</span>
                ) : (
                  <span className={validation.hooksComplete ? 'text-emerald-400' : 'text-red-400'}>
                    {validation.hooksComplete ? '✓' : '✗'} Hooks Complete
                  </span>
                )}
                <span
                  className={validation.noAssessmentQuestions ? 'text-emerald-400' : 'text-red-400'}
                >
                  {validation.noAssessmentQuestions ? '✓' : '✗'} No Assessment Qs
                </span>
              </div>

              {/* Validation Issues */}
              {workflow.step8?.validationIssues && workflow.step8.validationIssues.length > 0 && (
                <div className="mt-3 pt-3 border-t border-teal-200/50">
                  <p className="text-amber-400 text-sm font-medium mb-1">Issues:</p>
                  <ul className="text-xs text-teal-600 space-y-1">
                    {workflow.step8.validationIssues.map((issue, i) => (
                      <li key={i}>• {issue}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Type Filter */}
          <div className="flex gap-2 flex-wrap">
            {(['all', 'practice', 'discussion', 'assessment_ready'] as const).map((type) => (
              <button
                key={type}
                onClick={() => setFilterType(type)}
                className={`px-3 py-1.5 rounded-lg text-sm transition-colors ${
                  filterType === type
                    ? type === 'all'
                      ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500'
                      : `${CASE_TYPE_COLORS[type]} border`
                    : 'bg-white text-teal-600 border border-teal-200 hover:border-teal-300'
                }`}
              >
                {type === 'all' ? 'All Cases' : CASE_TYPE_LABELS[type]}
              </button>
            ))}
          </div>

          {/* Case Studies */}
          <div>
            <h3 className="text-lg font-semibold text-teal-800 mb-4">
              Case Studies ({displayedCases.length})
            </h3>
            <div className="space-y-4">
              {displayedCases.map((caseStudy) => (
                <CaseStudyCard
                  key={caseStudy.id}
                  caseStudy={caseStudy}
                  onEdit={handleEditCaseStudy}
                />
              ))}
            </div>
          </div>

          {/* Error Display */}
          {error && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4">
              <p className="text-red-400">{error}</p>
            </div>
          )}

          {overrideIssues && (
            <ApprovalOverridePanel
              stepNumber={8}
              issues={overrideIssues}
              busy={approveStep8.isPending}
              onApprove={(reason) => handleApprove(false, reason)}
              onCancel={() => setOverrideIssues(null)}
            />
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-between pt-6 border-t border-teal-200">
            <button
              onClick={handleGenerateProposals}
              disabled={submitStep8.isPending}
              className="px-4 py-2 text-teal-600 hover:text-teal-700 transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {submitStep8.isPending ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
                  Regenerating…
                </>
              ) : (
                'Regenerate'
              )}
            </button>
            <div className="flex gap-3">
              {!isApproved && (
                <button
                  onClick={() => handleApprove()}
                  disabled={approveStep8.isPending}
                  className="px-6 py-2.5 bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500 text-teal-800 font-medium rounded-lg transition-all disabled:opacity-50"
                >
                  {approveStep8.isPending ? 'Approving...' : 'Approve & Continue →'}
                </button>
              )}
              {isApproved && (
                <span className="px-4 py-2.5 bg-emerald-500/20 text-emerald-400 rounded-lg flex items-center gap-2">
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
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
              {!!workflow.step8 && (
                <StepDownloadButton
                  workflowId={workflow._id}
                  stepNumber={8}
                  programName={workflow.projectName || workflow.step1?.programTitle || ''}
                />
              )}
            </div>
          </div>

          {notRequiredControl}
          {!workflow.step8?.isValid &&
            !isApproved &&
            (workflow.step8?.caseStudies?.length ?? 0) > 0 && (
              <p className="text-xs text-amber-400 text-center">
                Some validation checks have not passed. Review them before approving.
              </p>
            )}
        </div>
      )}

      {/* Case Study Edit Modal */}
      {editingCaseStudy && (
        <CaseStudyEditModal
          caseStudy={editingCaseStudy}
          onSave={handleSaveCaseStudy}
          onCancel={handleCancelCaseStudyEdit}
          isSaving={isSavingEdit}
          error={error}
        />
      )}
    </div>
  );
}

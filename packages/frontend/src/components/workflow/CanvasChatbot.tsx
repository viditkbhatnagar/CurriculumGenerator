'use client';

import { useState, useRef, useEffect } from 'react';
import { useStep10LessonIndex } from '@/hooks/useStep10Module';
import { CurriculumWorkflow } from '@/types/workflow';
import { api } from '@/lib/api';
import axios from 'axios';
import { formatAuthorList } from '@/lib/citation';

/**
 * The assistant reads the whole programme in one AI call, which can take minutes on a large
 * programme. The app-wide 60-second limit cut such requests off, and every failure was shown
 * as "Sorry, I encountered an error" with no reason.
 */
const ASSISTANT_TIMEOUT_MS = 5 * 60 * 1000;

function assistantError(error: unknown, doing: string): string {
  if (axios.isAxiosError(error)) {
    if (error.code === 'ECONNABORTED') {
      return `Sorry, ${doing} took longer than five minutes and was stopped. Try a narrower request, for example one module or one step at a time.`;
    }
    const reason = (error.response?.data as { error?: string } | undefined)?.error;
    if (reason) return `Sorry, ${doing} failed: ${reason}`;
    if (!error.response) return `Sorry, ${doing} failed: the server could not be reached.`;
  }
  return `Sorry, ${doing} failed. Please try again.`;
}

// Canvas mode types
type EditTarget = {
  type: 'item' | 'section';
  stepNumber: number;
  itemId?: string;
  sectionId?: string;
  originalContent: any;
  fieldPath: string;
};

type CanvasMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  editTarget?: EditTarget;
  proposedChanges?: any;
  suggestions?: Array<{
    label: string;
    text: string;
    targetItem?: string;
  }>;
  status?: 'pending' | 'applied' | 'rejected';
};

/**
 * What the server did with a proposal, in its own count. The chat used to say "Changes applied
 * and saved!" whatever the server answered, including when it had skipped some of them.
 */
export function appliedSummary(result: any): string {
  const skipped: any[] = Array.isArray(result?.rejected) ? result.rejected : [];
  const head = result?.message || 'Changes applied and saved.';
  if (!skipped.length) return `✅ ${head} The page shows the latest data.`;
  const lines = skipped.map(
    (r) => `• Not applied (Step ${r.step ?? '?'}${r.path ? `, ${r.path}` : ''}): ${r.reason}`
  );
  return `⚠️ ${head}\n${lines.join('\n')}\nAsk again for the ones that were skipped, naming the exact item.`;
}

// Global chat history (not per step)
type ChatHistory = CanvasMessage[];

interface CanvasChatbotProps {
  workflow: CurriculumWorkflow;
  isOpen: boolean;
  onClose: () => void;
  currentStep: number; // For context but chatbot works on ALL steps
  editTarget?: EditTarget;
  /** Resolves with the server's answer: message, appliedCount and the changes it skipped. */
  onApplyChanges: (target: EditTarget, newContent: any) => Promise<any>;
  onRefresh: () => Promise<void>;
}

// Selected item type for tracking which item user clicked on
type SelectedItem = {
  id: string;
  type: string; // 'knowledge' | 'skill' | 'competency' | 'plo' | 'mlo' | 'source' | 'reading' | 'question' | 'term' | 'case'
  stepNumber: number;
  label: string; // Display label like "K1" or "PLO1"
  statement: string; // The content of the item
};

// Component to render step data in a readable format
function StepDataViewer({
  workflow,
  stepNumber,
  selectedItem,
  onSelectItem,
}: {
  workflow: CurriculumWorkflow;
  stepNumber: number;
  selectedItem: SelectedItem | null;
  onSelectItem: (item: SelectedItem | null) => void;
}) {
  const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set());

  // Only Step 10 lists lessons, so the index is fetched only when that step is on screen.
  const { data: lessonIndex } = useStep10LessonIndex(workflow._id, stepNumber === 10);

  const toggleItem = (id: string) => {
    setExpandedItems((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Helper to check if an item is selected
  const isItemSelected = (id: string) => selectedItem?.id === id;

  // Render Step 2 KSC items
  const renderStep2KSC = () => {
    const step2Data = workflow.step2 as any;
    const knowledgeItems = step2Data?.knowledgeItems || [];
    const skillItems = step2Data?.skillItems || [];
    const competencyItems = step2Data?.competencyItems || step2Data?.attitudeItems || [];

    if (knowledgeItems.length === 0 && skillItems.length === 0 && competencyItems.length === 0) {
      return <p className="text-slate-500 text-sm">No KSC items generated yet.</p>;
    }

    const renderKSCItem = (item: any, type: 'knowledge' | 'skill' | 'competency', idx: number) => {
      const typeColors = {
        knowledge: 'text-teal-700 bg-teal-100',
        skill: 'text-emerald-700 bg-emerald-100',
        competency: 'text-amber-700 bg-amber-100',
      };
      const typeLabels = { knowledge: 'K', skill: 'S', competency: 'C' };
      const itemId = item.id || `${typeLabels[type]}${idx + 1}`;
      const isSelected = isItemSelected(itemId);

      return (
        <button
          key={itemId}
          onClick={() =>
            onSelectItem(
              isSelected
                ? null
                : {
                    id: itemId,
                    type,
                    stepNumber: 2,
                    label: `${typeLabels[type]}${idx + 1}`,
                    statement: item.statement,
                  }
            )
          }
          className={`w-full text-left bg-white rounded-lg p-3 border transition-all ${
            isSelected
              ? 'border-teal-500 ring-2 ring-teal-200 bg-teal-50'
              : 'border-teal-200 hover:border-teal-300'
          }`}
        >
          <div className="flex items-start gap-2">
            <span className={`text-xs px-2 py-1 rounded font-medium ${typeColors[type]}`}>
              {typeLabels[type]}
            </span>
            <div className="flex-1">
              <p className="text-sm text-teal-800">{item.statement}</p>
              {item.description && (
                <p className="text-xs text-teal-600 mt-1 line-clamp-2">{item.description}</p>
              )}
            </div>
            {isSelected && (
              <span className="text-xs text-teal-700 bg-teal-100 px-2 py-0.5 rounded">
                Selected
              </span>
            )}
          </div>
        </button>
      );
    };

    return (
      <div className="space-y-4">
        {knowledgeItems.length > 0 && (
          <div>
            <h4 className="text-xs font-medium text-teal-700 mb-2 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-teal-500" />
              Knowledge ({knowledgeItems.length})
            </h4>
            <div className="space-y-2">
              {knowledgeItems.map((item: any, idx: number) =>
                renderKSCItem(item, 'knowledge', idx)
              )}
            </div>
          </div>
        )}
        {skillItems.length > 0 && (
          <div>
            <h4 className="text-xs font-medium text-emerald-700 mb-2 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Skills ({skillItems.length})
            </h4>
            <div className="space-y-2">
              {skillItems.map((item: any, idx: number) => renderKSCItem(item, 'skill', idx))}
            </div>
          </div>
        )}
        {competencyItems.length > 0 && (
          <div>
            <h4 className="text-xs font-medium text-amber-700 mb-2 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Competencies ({competencyItems.length})
            </h4>
            <div className="space-y-2">
              {competencyItems.map((item: any, idx: number) =>
                renderKSCItem(item, 'competency', idx)
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderStep3PLOs = () => {
    const plos = (workflow.step3 as any)?.outcomes || [];
    if (plos.length === 0) return <p className="text-teal-500 text-sm">No PLOs generated yet.</p>;

    return (
      <div className="space-y-2">
        {plos.map((plo: any, idx: number) => {
          const ploId = plo.id || `PLO${idx + 1}`;
          const isSelected = isItemSelected(ploId);
          return (
            <button
              key={ploId}
              onClick={() =>
                onSelectItem(
                  isSelected
                    ? null
                    : {
                        id: ploId,
                        type: 'plo',
                        stepNumber: 3,
                        label: plo.code || `PLO${idx + 1}`,
                        statement: plo.statement,
                      }
                )
              }
              className={`w-full text-left bg-white rounded-lg p-3 border transition-all ${
                isSelected
                  ? 'border-teal-500 ring-2 ring-teal-200 bg-teal-50'
                  : 'border-teal-200 hover:border-teal-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1">
                  <span className="text-xs font-mono text-teal-600">
                    {plo.code || `PLO${idx + 1}`}
                  </span>
                  <p className="text-sm text-teal-800 mt-1">{plo.statement}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs px-2 py-0.5 bg-teal-100 rounded text-teal-600">
                    {plo.bloomLevel}
                  </span>
                  {isSelected && (
                    <span className="text-xs text-teal-700 bg-teal-100 px-2 py-0.5 rounded">
                      Selected
                    </span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    );
  };

  const renderStep4Modules = () => {
    const modules = (workflow.step4 as any)?.modules || [];
    if (modules.length === 0)
      return <p className="text-teal-500 text-sm">No modules generated yet.</p>;

    return (
      <div className="space-y-2">
        {modules.map((mod: any, idx: number) => (
          <div key={mod.id || idx} className="bg-white rounded-lg border border-teal-200">
            <button
              onClick={() => toggleItem(mod.id)}
              className="w-full p-3 flex items-center justify-between text-left"
            >
              <div>
                <span className="text-xs font-mono text-teal-600">
                  {mod.code || `Module ${idx + 1}`}
                </span>
                <p className="text-sm text-teal-800 font-medium">{mod.title}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-teal-500">{mod.totalHours}h</span>
                <svg
                  className={`w-4 h-4 text-teal-500 transition-transform ${expandedItems.has(mod.id) ? 'rotate-180' : ''}`}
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
              </div>
            </button>
            {expandedItems.has(mod.id) && (
              <div className="px-3 pb-3 pt-0 border-t border-teal-100">
                <p className="text-xs text-teal-600 mt-2">{mod.description}</p>
                {mod.mlos?.length > 0 && (
                  <div className="mt-2">
                    <p className="text-xs text-teal-500">MLOs:</p>
                    {mod.mlos.map((mlo: any, mloIdx: number) => (
                      <p key={mloIdx} className="text-xs text-teal-700 mt-1">
                        • {mlo.statement}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  };

  const renderStep5Sources = () => {
    const sources = (workflow.step5 as any)?.sources || (workflow.step5 as any)?.topicSources || [];
    if (sources.length === 0)
      return <p className="text-teal-500 text-sm">No sources generated yet.</p>;

    return (
      <div className="space-y-2">
        {sources.slice(0, 10).map((source: any, idx: number) => (
          <div key={source.id || idx} className="bg-white rounded-lg p-3 border border-teal-200">
            <p className="text-sm text-teal-800 font-medium">{source.title}</p>
            <p className="text-xs text-teal-600 mt-1">
              {formatAuthorList(source.authors)} ({source.year})
            </p>
            <div className="flex gap-2 mt-2">
              <span
                className={`text-xs px-2 py-0.5 rounded ${source.category === 'peer_reviewed_journal' ? 'bg-purple-100 text-purple-700' : 'bg-teal-100 text-teal-600'}`}
              >
                {source.category?.replace(/_/g, ' ')}
              </span>
            </div>
          </div>
        ))}
        {sources.length > 10 && (
          <p className="text-xs text-teal-500 text-center">+ {sources.length - 10} more sources</p>
        )}
      </div>
    );
  };

  const renderStep6Readings = () => {
    const readings = (workflow.step6 as any)?.readings || [];
    if (readings.length === 0)
      return <p className="text-teal-500 text-sm">No readings generated yet.</p>;

    return (
      <div className="space-y-2">
        {readings.slice(0, 10).map((reading: any, idx: number) => (
          <div key={reading.id || idx} className="bg-white rounded-lg p-3 border border-teal-200">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span
                  className={`text-xs px-2 py-0.5 rounded ${reading.category === 'core' ? 'bg-teal-100 text-teal-700' : 'bg-gray-100 text-gray-600'}`}
                >
                  {reading.category}
                </span>
                <p className="text-sm text-teal-800 mt-1">{reading.title}</p>
              </div>
              <span className="text-xs text-teal-500">{reading.estimatedReadingMinutes}min</span>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderStep7Quizzes = () => {
    const quizzes = (workflow.step7 as any)?.quizzes || [];
    const totalQuestions = (workflow.step7 as any)?.totalQuestions || 0;

    if (quizzes.length === 0 && totalQuestions === 0) {
      return <p className="text-teal-500 text-sm">No assessments generated yet.</p>;
    }

    return (
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <div className="bg-white rounded-lg p-3 border border-teal-200 text-center">
            <p className="text-xl font-bold text-teal-600">{quizzes.length}</p>
            <p className="text-xs text-teal-500">Quizzes</p>
          </div>
          <div className="bg-white rounded-lg p-3 border border-teal-200 text-center">
            <p className="text-xl font-bold text-emerald-600">{totalQuestions}</p>
            <p className="text-xs text-teal-500">Questions</p>
          </div>
        </div>
        {quizzes.map((quiz: any, idx: number) => (
          <div key={quiz.id || idx} className="bg-white rounded-lg p-3 border border-teal-200">
            <p className="text-sm text-teal-800 font-medium">
              {quiz.moduleTitle || `Module ${idx + 1} Quiz`}
            </p>
            <p className="text-xs text-teal-600 mt-1">
              {quiz.questionCount || quiz.questions?.length || 0} questions
            </p>
          </div>
        ))}
      </div>
    );
  };

  const renderStep9Glossary = () => {
    const terms = (workflow.step9 as any)?.terms || [];
    if (terms.length === 0)
      return <p className="text-teal-500 text-sm">No glossary generated yet.</p>;

    return (
      <div className="space-y-2">
        {terms.slice(0, 15).map((term: any, idx: number) => (
          <div key={term.id || idx} className="bg-white rounded-lg p-2 border border-teal-200">
            <p className="text-sm text-teal-700 font-medium">{term.term}</p>
            <p className="text-xs text-teal-600 mt-0.5 line-clamp-2">{term.definition}</p>
          </div>
        ))}
        {terms.length > 15 && (
          <p className="text-xs text-teal-500 text-center">+ {terms.length - 15} more terms</p>
        )}
      </div>
    );
  };

  const renderStep10Lessons = () => {
    const moduleLessonPlans = (workflow.step10 as any)?.moduleLessonPlans || [];
    if (moduleLessonPlans.length === 0) {
      return <p className="text-teal-500 text-sm">No lesson plans generated yet.</p>;
    }

    // Lesson titles come from the index endpoint: the workflow response carries per-module
    // stubs, so reading `mp.lessons` here would draw every module heading with nothing
    // underneath it.
    const lessonsByModule = new Map<string, any[]>();
    for (const entry of lessonIndex || []) {
      const list = lessonsByModule.get(entry.moduleId) || [];
      list.push(entry);
      lessonsByModule.set(entry.moduleId, list);
    }

    // Build flat global numbering so a chat reference like "lesson 11" matches the
    // numbering the AI receives in its system prompt.
    let globalLessonNumber = 0;
    return (
      <div className="space-y-3">
        {moduleLessonPlans.map((mp: any, modIdx: number) => (
          <div
            key={mp.moduleId || modIdx}
            className="bg-white rounded-lg p-3 border border-teal-200"
          >
            <p className="text-sm font-medium text-teal-800">
              {mp.moduleCode}: {mp.moduleTitle}
            </p>
            <p className="text-xs text-teal-500 mb-2">
              {mp.totalLessons} lessons • {mp.totalContactHours}h
            </p>
            <div className="space-y-1">
              {(lessonsByModule.get(mp.moduleId) || [])
                .slice()
                .sort((a: any, b: any) => (a.lessonNumber || 0) - (b.lessonNumber || 0))
                .map((lesson: any) => {
                  globalLessonNumber += 1;
                  return (
                    <div
                      key={lesson.lessonId}
                      className="flex items-baseline gap-2 text-xs text-teal-700"
                    >
                      <span className="font-mono text-teal-500 w-6 text-right">
                        #{globalLessonNumber}
                      </span>
                      <span className="line-clamp-1">
                        L{lesson.lessonNumber}: {lesson.lessonTitle}
                      </span>
                    </div>
                  );
                })}
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderContent = () => {
    switch (stepNumber) {
      case 2:
        return renderStep2KSC();
      case 3:
        return renderStep3PLOs();
      case 4:
        return renderStep4Modules();
      case 5:
        return renderStep5Sources();
      case 6:
        return renderStep6Readings();
      case 7:
        return renderStep7Quizzes();
      case 9:
        return renderStep9Glossary();
      case 10:
        return renderStep10Lessons();
      default:
        return <p className="text-teal-500 text-sm">Select an item to edit from the main view.</p>;
    }
  };

  return <div className="overflow-y-auto max-h-[50vh]">{renderContent()}</div>;
}

// Message bubble component
function MessageBubble({
  message,
  onApply,
  onReject,
  onApplySuggestion,
}: {
  message: CanvasMessage;
  onApply?: () => void;
  onReject?: () => void;
  /** Applies a single suggestion's `apply` payload — the same shape used by
   *  proposedChanges. Pass-through to the parent's apply handler. */
  onApplySuggestion?: (suggestion: any, idx: number) => Promise<void> | void;
}) {
  const [showDiff, setShowDiff] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [applyingIndex, setApplyingIndex] = useState<number | null>(null);
  const [appliedIndex, setAppliedIndex] = useState<number | null>(null);
  const isUser = message.role === 'user';

  const handleCopy = async (text: string, index: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndex(index);
      setTimeout(() => setCopiedIndex(null), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  // Parse markdown-style formatting in message
  const formatMessage = (content: string) => {
    // Split by double newlines to create paragraphs
    const parts = content.split(/\n\n/);
    return parts.map((part, idx) => {
      // Handle bold text with **
      const formatted = part.split(/(\*\*[^*]+\*\*)/).map((segment, segIdx) => {
        if (segment.startsWith('**') && segment.endsWith('**')) {
          return (
            <strong key={segIdx} className="text-teal-700 font-semibold">
              {segment.slice(2, -2)}
            </strong>
          );
        }
        return segment;
      });
      return (
        <p key={idx} className={idx > 0 ? 'mt-3' : ''}>
          {formatted}
        </p>
      );
    });
  };

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-4 py-3 ${
          isUser
            ? 'bg-gradient-to-r from-teal-500 to-teal-600 text-white'
            : 'bg-white border border-teal-200 text-teal-800 shadow-sm'
        }`}
      >
        <div className="text-sm whitespace-pre-wrap">{formatMessage(message.content)}</div>

        {/* Suggestions with Copy Buttons */}
        {message.suggestions && message.suggestions.length > 0 && (
          <div className="mt-4 space-y-3">
            {message.suggestions.map((suggestion: any, idx) => (
              <div key={idx} className="bg-teal-50 rounded-lg p-3 border border-teal-200">
                <div className="flex items-center justify-between mb-2 gap-2">
                  <span className="text-xs font-medium text-teal-700">
                    {suggestion.label}
                    {suggestion.targetItem && (
                      <span className="text-teal-500 ml-1">({suggestion.targetItem})</span>
                    )}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {suggestion.apply && onApplySuggestion && appliedIndex !== idx && (
                      <button
                        onClick={async () => {
                          setApplyingIndex(idx);
                          try {
                            await onApplySuggestion(suggestion, idx);
                            setAppliedIndex(idx);
                          } finally {
                            setApplyingIndex(null);
                          }
                        }}
                        disabled={applyingIndex !== null}
                        className="flex items-center gap-1 px-2 py-1 rounded text-xs bg-emerald-500 hover:bg-emerald-600 text-white font-medium transition-all disabled:opacity-50"
                      >
                        {applyingIndex === idx ? 'Applying…' : '✓ Apply this'}
                      </button>
                    )}
                    {appliedIndex === idx && (
                      <span className="px-2 py-1 rounded text-xs bg-emerald-100 text-emerald-700 font-medium border border-emerald-300">
                        Applied
                      </span>
                    )}
                    <button
                      onClick={() => handleCopy(suggestion.text, idx)}
                      className={`flex items-center gap-1 px-2 py-1 rounded text-xs transition-all ${
                        copiedIndex === idx
                          ? 'bg-teal-200 text-teal-700'
                          : 'bg-teal-100 text-teal-600 hover:bg-teal-200'
                      }`}
                    >
                      {copiedIndex === idx ? (
                        <>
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
                              d="M5 13l4 4L19 7"
                            />
                          </svg>
                          Copied!
                        </>
                      ) : (
                        <>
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
                              d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                            />
                          </svg>
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <p className="text-sm text-teal-700 leading-relaxed">{suggestion.text}</p>
              </div>
            ))}
            <p className="text-xs text-teal-500 mt-2">
              💡 Click "Apply this" to use a suggestion directly, or Copy to paste it elsewhere.
            </p>
          </div>
        )}

        {/* Proposed Changes with Diff View */}
        {message.proposedChanges && message.status === 'pending' && (
          <div className="mt-3 pt-3 border-t border-teal-200">
            {Array.isArray(message.proposedChanges.updates) && (
              <p className="text-xs text-teal-700 mb-2">
                This proposal makes {message.proposedChanges.updates.length} change
                {message.proposedChanges.updates.length === 1 ? '' : 's'}. Check that it covers
                everything you asked for before applying.
              </p>
            )}
            <button
              onClick={() => setShowDiff(!showDiff)}
              className="text-xs text-teal-600 hover:text-teal-700 mb-2 flex items-center gap-1"
            >
              {showDiff ? '▼' : '▶'} {showDiff ? 'Hide' : 'Show'} Changes
            </button>

            {showDiff && (
              <div className="bg-teal-50 rounded-lg p-4 mb-3 border border-teal-200">
                <h4 className="text-xs font-semibold text-teal-600 uppercase tracking-wider mb-3">
                  Proposed Changes Preview
                </h4>

                {/* Render proposed changes in a readable format */}
                {(() => {
                  const changes = message.proposedChanges;
                  if (!changes)
                    return <p className="text-teal-500 text-sm">No changes to preview</p>;

                  // If it's sources, render them nicely
                  if (changes.sources && Array.isArray(changes.sources)) {
                    return (
                      <div className="space-y-3">
                        <p className="text-xs text-teal-700 font-medium">
                          📚 {changes.sources.length} New/Updated Sources:
                        </p>
                        {changes.sources.slice(0, 5).map((src: any, idx: number) => (
                          <div key={idx} className="bg-white border border-teal-200 rounded-lg p-3">
                            <p className="text-sm font-medium text-teal-700">{src.title}</p>
                            <p className="text-xs text-teal-600 mt-1">
                              {formatAuthorList(src.authors)} ({src.year})
                            </p>
                            {src.category && (
                              <span className="inline-block mt-2 px-2 py-0.5 bg-teal-100 rounded text-xs text-teal-600">
                                {src.category.replace(/_/g, ' ')}
                              </span>
                            )}
                            {src.linkedMLOs && src.linkedMLOs.length > 0 && (
                              <p className="text-xs text-teal-500 mt-1">
                                MLOs: {src.linkedMLOs.join(', ')}
                              </p>
                            )}
                          </div>
                        ))}
                        {changes.sources.length > 5 && (
                          <p className="text-xs text-teal-500">
                            + {changes.sources.length - 5} more sources
                          </p>
                        )}
                      </div>
                    );
                  }

                  // If it's readings, render them nicely
                  if (changes.readings && Array.isArray(changes.readings)) {
                    return (
                      <div className="space-y-3">
                        <p className="text-xs text-teal-700 font-medium">
                          📖 {changes.readings.length} New/Updated Readings:
                        </p>
                        {changes.readings.slice(0, 5).map((reading: any, idx: number) => (
                          <div key={idx} className="bg-white border border-teal-200 rounded-lg p-3">
                            <p className="text-sm font-medium text-teal-700">{reading.title}</p>
                            {reading.chapter && (
                              <p className="text-xs text-teal-600">Chapter: {reading.chapter}</p>
                            )}
                            {reading.pages && (
                              <p className="text-xs text-teal-600">Pages: {reading.pages}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  }

                  // For other content, show formatted JSON
                  return (
                    <pre className="text-xs text-teal-700 bg-white p-3 rounded overflow-auto max-h-48 whitespace-pre-wrap border border-teal-200">
                      {JSON.stringify(changes, null, 2)}
                    </pre>
                  );
                })()}
              </div>
            )}

            <div className="flex gap-2">
              <button
                onClick={onApply}
                className="flex-1 px-3 py-1.5 bg-teal-100 border border-teal-300 text-teal-700 rounded-lg text-xs hover:bg-teal-200 transition-colors"
              >
                ✓ Apply Changes
              </button>
              <button
                onClick={onReject}
                className="px-3 py-1.5 bg-rose-50 border border-rose-200 text-rose-600 rounded-lg text-xs hover:bg-rose-100 transition-colors"
              >
                ✗ Discard
              </button>
            </div>
          </div>
        )}

        {message.status === 'applied' && (
          <div className="mt-2 text-xs text-teal-600 flex items-center gap-1">
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M5 13l4 4L19 7"
              />
            </svg>
            Changes applied
          </div>
        )}

        <p className="text-[10px] mt-2 opacity-60">{message.timestamp.toLocaleTimeString()}</p>
      </div>
    </div>
  );
}

export default function CanvasChatbot({
  workflow,
  isOpen,
  onClose,
  currentStep,
  editTarget,
  onApplyChanges,
  onRefresh,
}: CanvasChatbotProps) {
  // GLOBAL chat history - persists across steps
  const [chatHistory, setChatHistory] = useState<ChatHistory>([]);
  const [inputValue, setInputValue] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [_isApplying, setIsApplying] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Selected item for editing - user clicks an item in Generated Content tab
  const [selectedItem, setSelectedItem] = useState<SelectedItem | null>(null);

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory, isTyping]);

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [isOpen]);

  // Set initial context when editTarget changes
  useEffect(() => {
    if (editTarget && isOpen) {
      const contextMessage = getContextMessage(editTarget);
      setInputValue(contextMessage);
    }
  }, [editTarget, isOpen]);

  const getContextMessage = (target: EditTarget): string => {
    if (target.type === 'item') {
      return `Edit this ${target.fieldPath}: `;
    }
    return `Edit the ${target.sectionId} section: `;
  };

  const handleSend = async () => {
    if (!inputValue.trim() || isTyping) return;

    // Build message with selected item context if available
    let messageWithContext = inputValue;
    if (selectedItem && !inputValue.toLowerCase().includes(selectedItem.label.toLowerCase())) {
      // Prepend the selected item context to the message
      messageWithContext = `[Editing ${selectedItem.label}: "${selectedItem.statement.substring(0, 100)}${selectedItem.statement.length > 100 ? '...' : ''}"]\n\n${inputValue}`;
    }

    const userMessage: CanvasMessage = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: inputValue, // Show original message to user
      timestamp: new Date(),
      editTarget,
    };

    // Add user message to GLOBAL history
    setChatHistory((prev) => [...prev, userMessage]);

    setInputValue('');
    setIsTyping(true);

    try {
      // Create edit target from selected item or use existing editTarget
      const effectiveEditTarget = selectedItem
        ? {
            type: 'item' as const,
            stepNumber: selectedItem.stepNumber,
            itemId: selectedItem.id,
            sectionId: selectedItem.type,
            originalContent: { statement: selectedItem.statement },
            fieldPath: selectedItem.type,
          }
        : editTarget || {
            type: 'section' as const,
            stepNumber: currentStep,
            sectionId: 'workflow',
            originalContent: null, // Backend will get full workflow
            fieldPath: 'workflow',
          };

      // Call Canvas AI API - it has full workflow context on backend
      const response = await api.post(
        '/api/v3/workflow/canvas-edit',
        {
          workflowId: workflow._id,
          stepNumber: selectedItem?.stepNumber || currentStep, // Use selected item's step
          userMessage: messageWithContext, // Send message with context to AI
          editTarget: effectiveEditTarget,
          context: {
            programTitle: workflow.step1?.programTitle,
            academicLevel: workflow.step1?.academicLevel,
            selectedItem: selectedItem, // Pass selected item for additional context
          },
        },
        { timeout: ASSISTANT_TIMEOUT_MS }
      );

      const data = response.data;
      const proposedChanges = data.proposedChanges || data.data?.proposedChanges;
      const suggestions = data.suggestions || data.data?.suggestions;

      const assistantMessage: CanvasMessage = {
        id: `msg-${Date.now()}-ai`,
        role: 'assistant',
        content: data.message || data.data?.message || 'Here are the proposed changes:',
        timestamp: new Date(),
        editTarget: effectiveEditTarget,
        proposedChanges,
        suggestions,
        status: proposedChanges ? 'pending' : undefined,
      };

      setChatHistory((prev) => [...prev, assistantMessage]);
    } catch (error) {
      console.error('Canvas AI error:', error);

      const errorMessage: CanvasMessage = {
        id: `msg-${Date.now()}-error`,
        role: 'assistant',
        content: assistantError(error, 'working on that request'),
        timestamp: new Date(),
      };

      setChatHistory((prev) => [...prev, errorMessage]);
    } finally {
      setIsTyping(false);
    }
  };

  const handleApplyChanges = async (messageId: string) => {
    const message = chatHistory.find((m) => m.id === messageId);

    if (message?.editTarget && message.proposedChanges) {
      setIsApplying(true);
      try {
        // Show loading state
        setChatHistory((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, status: 'applying' as any } : m))
        );

        // Apply the changes
        const result = await onApplyChanges(message.editTarget, message.proposedChanges);

        // Update message status to applied
        setChatHistory((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, status: 'applied' as const } : m))
        );

        // Refresh the data to update UI dynamically
        await onRefresh();

        // Add success feedback message
        const successMsg: CanvasMessage = {
          id: `msg-${Date.now()}-success`,
          role: 'assistant',
          content: appliedSummary(result),
          timestamp: new Date(),
        };
        setChatHistory((prev) => [...prev, successMsg]);
      } catch (error) {
        console.error('Failed to apply changes:', error);

        // Revert status and show error
        setChatHistory((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, status: 'pending' as const } : m))
        );

        const errorMsg: CanvasMessage = {
          id: `msg-${Date.now()}-error`,
          role: 'assistant',
          content: `❌ ${assistantError(error, 'applying the changes')}`,
          timestamp: new Date(),
        };
        setChatHistory((prev) => [...prev, errorMsg]);
      } finally {
        setIsApplying(false);
      }
    }
  };

  const handleRejectChanges = (messageId: string) => {
    setChatHistory((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, status: 'rejected' as const } : m))
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const _getStepData = (wf: CurriculumWorkflow, step: number) => {
    switch (step) {
      case 2:
        return wf.step2;
      case 3:
        return wf.step3;
      case 4:
        return wf.step4;
      case 5:
        return wf.step5;
      case 6:
        return wf.step6;
      case 7:
        return wf.step7;
      case 8:
        return wf.step8;
      case 9:
        return wf.step9;
      default:
        return null;
    }
  };

  const getStepName = (step: number) => {
    const names: Record<number, string> = {
      2: 'KSC Framework',
      3: 'PLOs',
      4: 'Modules & MLOs',
      5: 'Academic Sources',
      6: 'Reading Lists',
      7: 'Assessments',
      8: 'Case Studies',
      9: 'Glossary',
    };
    return names[step] || `Step ${step}`;
  };

  const [activeTab, setActiveTab] = useState<'content' | 'chat'>('content');

  if (!isOpen) return null;

  return (
    <div
      className="fixed right-0 top-0 h-full w-[480px] bg-white/95 backdrop-blur-xl border-l border-teal-200 shadow-2xl z-50 flex flex-col transform transition-transform duration-300"
      style={{ transform: isOpen ? 'translateX(0)' : 'translateX(100%)' }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-teal-200 bg-gradient-to-r from-teal-50 to-teal-100/50">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-teal-500 to-teal-600 flex items-center justify-center">
            <svg
              className="w-4 h-4 text-white"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
              />
            </svg>
          </div>
          <div>
            <h2 className="text-teal-800 font-semibold text-sm">Curriculum AI Assistant</h2>
            <p className="text-xs text-teal-600">Edit anything in your workflow</p>
          </div>
        </div>
        <button onClick={onClose} className="p-2 hover:bg-teal-100 rounded-lg transition-colors">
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
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        </button>
      </div>

      {/* Tab Navigation */}
      <div className="flex border-b border-teal-200 bg-white">
        <button
          onClick={() => setActiveTab('content')}
          className={`flex-1 px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === 'content'
              ? 'text-teal-700 border-b-2 border-teal-500 bg-teal-50'
              : 'text-teal-500 hover:text-teal-700'
          }`}
        >
          📄 Generated Content
        </button>
        <button
          onClick={() => setActiveTab('chat')}
          className={`flex-1 px-4 py-2.5 text-sm font-medium transition-colors ${
            activeTab === 'chat'
              ? 'text-teal-700 border-b-2 border-teal-500 bg-teal-50'
              : 'text-teal-500 hover:text-teal-700'
          }`}
        >
          💬 Chat ({chatHistory.length})
        </button>
      </div>

      {/* Edit Target Context */}
      {editTarget && (
        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200">
          <div className="flex items-center gap-2">
            <span className="text-xs text-amber-600">
              {editTarget.type === 'item' ? '📝 Editing item:' : '📁 Editing section:'}
            </span>
            <span className="text-xs text-amber-800 font-mono truncate">
              {editTarget.fieldPath || editTarget.sectionId}
            </span>
          </div>
        </div>
      )}

      {/* Content Tab */}
      {activeTab === 'content' && (
        <div className="flex-1 overflow-y-auto px-4 py-4 bg-teal-50/30">
          <div className="mb-4">
            <h3 className="text-sm font-medium text-teal-800 mb-2">
              Current {getStepName(currentStep)}
            </h3>
            <p className="text-xs text-teal-600 mb-4">
              Review the generated content below. Click an item to edit it, or switch to Chat tab to
              request changes.
            </p>
          </div>
          <StepDataViewer
            workflow={workflow}
            stepNumber={currentStep}
            selectedItem={selectedItem}
            onSelectItem={setSelectedItem}
          />

          {/* Selected item indicator */}
          {selectedItem && (
            <div className="mt-4 p-3 bg-teal-100 border border-teal-300 rounded-lg">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-teal-700">✓ Selected for editing:</span>
                <button
                  onClick={() => setSelectedItem(null)}
                  className="text-xs text-teal-500 hover:text-teal-700"
                >
                  Clear
                </button>
              </div>
              <p className="text-sm text-teal-800 font-medium">{selectedItem.label}</p>
              <p className="text-xs text-teal-600 mt-1 line-clamp-2">{selectedItem.statement}</p>
            </div>
          )}

          {/* Switch to chat prompt */}
          <div className="mt-6 p-4 bg-gradient-to-br from-teal-100 to-teal-50 rounded-xl border border-teal-200">
            <p className="text-sm text-teal-800 font-medium mb-2">
              {selectedItem ? `Ready to edit ${selectedItem.label}` : 'Want to make changes?'}
            </p>
            <p className="text-xs text-teal-600 mb-3">
              {selectedItem
                ? `Click the button below to edit "${selectedItem.label}" with AI assistance.`
                : 'Click on an item above to select it, then switch to Chat to make changes.'}
            </p>
            <button
              onClick={() => setActiveTab('chat')}
              className="w-full px-4 py-2 bg-gradient-to-r from-teal-500 to-teal-600 text-white text-sm font-medium rounded-lg hover:from-teal-400 hover:to-teal-500 transition-all"
            >
              {selectedItem ? `Edit ${selectedItem.label} →` : 'Start Editing →'}
            </button>
          </div>
        </div>
      )}

      {/* Chat Tab */}
      {activeTab === 'chat' && (
        <>
          {/* Messages Area */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-teal-50/30">
            {chatHistory.length === 0 ? (
              <div className="text-center text-teal-600 mt-4">
                <div className="w-14 h-14 mx-auto mb-3 rounded-full bg-teal-100 flex items-center justify-center">
                  <svg
                    className="w-7 h-7 text-teal-600"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.5}
                      d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                    />
                  </svg>
                </div>
                <p className="text-sm font-medium text-teal-700 mb-2">Canvas Editor</p>
                <p className="text-xs text-teal-600 max-w-[280px] mx-auto mb-4">
                  Describe the changes you want to make. I'll generate updated content and show you
                  a diff before applying.
                </p>

                {/* Selected Item Context for Chat */}
                {selectedItem && (
                  <div className="mb-4 p-3 bg-teal-100 border border-teal-300 rounded-lg text-left">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-medium text-teal-700">
                        Editing: {selectedItem.label}
                      </span>
                      <button
                        onClick={() => setSelectedItem(null)}
                        className="text-xs text-teal-500 hover:text-teal-700"
                      >
                        Clear selection
                      </button>
                    </div>
                    <p className="text-xs text-teal-700 line-clamp-2">{selectedItem.statement}</p>
                  </div>
                )}

                {/* Quick Actions */}
                <div className="space-y-2 text-left">
                  <p className="text-xs text-teal-600 mb-2">
                    {selectedItem
                      ? `Quick actions for ${selectedItem.label}:`
                      : 'Quick actions (select an item first for better results):'}
                  </p>
                  <button
                    onClick={() =>
                      setInputValue(
                        selectedItem
                          ? `Make ${selectedItem.label} more concise and professional`
                          : 'Make this more concise and professional'
                      )
                    }
                    className={`w-full text-left px-3 py-2 bg-white border rounded-lg text-xs transition-colors ${
                      selectedItem
                        ? 'border-teal-300 text-teal-700 hover:border-teal-500 hover:bg-teal-50'
                        : 'border-teal-200 text-teal-600 hover:border-teal-400 hover:text-teal-700'
                    }`}
                  >
                    ✨ Make more concise
                  </button>
                  <button
                    onClick={() =>
                      setInputValue(
                        selectedItem
                          ? `Add more detail and examples to ${selectedItem.label}`
                          : 'Add more detail and examples'
                      )
                    }
                    className={`w-full text-left px-3 py-2 bg-white border rounded-lg text-xs transition-colors ${
                      selectedItem
                        ? 'border-teal-300 text-teal-700 hover:border-teal-500 hover:bg-teal-50'
                        : 'border-teal-200 text-teal-600 hover:border-teal-400 hover:text-teal-700'
                    }`}
                  >
                    📝 Add more detail
                  </button>
                  <button
                    onClick={() =>
                      setInputValue(
                        selectedItem
                          ? `Align ${selectedItem.label} better with industry standards`
                          : 'Align this better with industry standards'
                      )
                    }
                    className={`w-full text-left px-3 py-2 bg-white border rounded-lg text-xs transition-colors ${
                      selectedItem
                        ? 'border-teal-300 text-teal-700 hover:border-teal-500 hover:bg-teal-50'
                        : 'border-teal-200 text-teal-600 hover:border-teal-400 hover:text-teal-700'
                    }`}
                  >
                    🎯 Align with standards
                  </button>
                  <button
                    onClick={() =>
                      setInputValue(
                        selectedItem
                          ? `Regenerate ${selectedItem.label} with higher quality`
                          : 'Regenerate all items in this step with better quality'
                      )
                    }
                    className={`w-full text-left px-3 py-2 bg-white border rounded-lg text-xs transition-colors ${
                      selectedItem
                        ? 'border-teal-300 text-teal-700 hover:border-teal-500 hover:bg-teal-50'
                        : 'border-teal-200 text-teal-600 hover:border-teal-400 hover:text-teal-700'
                    }`}
                  >
                    🔄 Regenerate with better quality
                  </button>
                </div>
              </div>
            ) : (
              chatHistory.map((msg) => (
                <MessageBubble
                  key={msg.id}
                  message={msg}
                  onApply={msg.status === 'pending' ? () => handleApplyChanges(msg.id) : undefined}
                  onReject={
                    msg.status === 'pending' ? () => handleRejectChanges(msg.id) : undefined
                  }
                  onApplySuggestion={async (suggestion) => {
                    // Wrap the suggestion's apply payload in the same shape
                    // the proposedChanges path uses, then route through the
                    // existing apply-edit endpoint.
                    if (!suggestion?.apply || !msg.editTarget) return;
                    await onApplyChanges(msg.editTarget, {
                      updates: [suggestion.apply],
                    });
                    await onRefresh();
                  }}
                />
              ))
            )}

            {isTyping && (
              <div className="flex justify-start">
                <div className="bg-teal-100 border border-teal-200 rounded-2xl px-4 py-3">
                  <div className="flex space-x-1">
                    <div
                      className="w-2 h-2 bg-teal-500 rounded-full animate-bounce"
                      style={{ animationDelay: '0ms' }}
                    />
                    <div
                      className="w-2 h-2 bg-teal-500 rounded-full animate-bounce"
                      style={{ animationDelay: '150ms' }}
                    />
                    <div
                      className="w-2 h-2 bg-teal-500 rounded-full animate-bounce"
                      style={{ animationDelay: '300ms' }}
                    />
                  </div>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Input Area - Only in Chat Tab */}
          <div className="border-t border-teal-200 p-4 bg-white">
            <div className="relative">
              <textarea
                ref={inputRef}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  selectedItem
                    ? `Describe how to edit ${selectedItem.label}...`
                    : 'Describe the changes you want (tip: select an item first)...'
                }
                rows={3}
                className="w-full px-4 py-3 pr-12 bg-teal-50 border border-teal-200 rounded-xl text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500 resize-none text-sm"
              />
              <button
                onClick={handleSend}
                disabled={!inputValue.trim() || isTyping}
                className="absolute right-3 bottom-3 p-2 bg-gradient-to-r from-teal-500 to-teal-600 rounded-lg text-white disabled:opacity-50 hover:from-teal-400 hover:to-teal-500 transition-all"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
                  />
                </svg>
              </button>
            </div>
            <p className="text-[10px] text-teal-500 mt-2 text-center">
              Enter to send • Shift+Enter for new line • Chat history is session-only
            </p>
          </div>
        </>
      )}
    </div>
  );
}

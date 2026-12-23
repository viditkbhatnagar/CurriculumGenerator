'use client';

import { useState, useEffect, useRef } from 'react';
import ModuleConceptsList from './ModuleConceptsList';
import ReadableRefs from './ReadableRefs';
import { useSubmitStep4, useApproveStep4 } from '@/hooks/useWorkflow';
import ApprovalOverridePanel from './ApprovalOverridePanel';
import { api } from '@/lib/api';
import { useStepStatus } from '@/hooks/useStepStatus';
import {
  useGeneration,
  GenerationProgressBar,
  formatStepEstimate,
} from '@/contexts/GenerationContext';
import {
  CurriculumWorkflow,
  Module,
  MLO,
  PLO,
  BloomLevel,
  BLOOM_LEVELS,
  ModulePhase,
  ModuleLevelInfo,
  independentHoursOf,
  topicView,
} from '@/types/workflow';
import EditWithAIButton, { EditTarget } from './EditWithAIButton';
import StepDownloadButton from './StepDownloadButton';
import BloomVerbPicker from './BloomVerbPicker';
import StepVersionHistory from './StepVersionHistory';
import StaleStepNotice, { explainStepFailure } from './StaleStepNotice';
import ModuleBlueprintPanel from './ModuleBlueprintPanel';
import CreditCompliancePanel from './credit/CreditCompliancePanel';
import ModuleCountControl from './ModuleCountControl';
import { downloadFile } from '@/lib/download';
import FastMovingBadge from './FastMovingBadge';

interface Props {
  workflow: CurriculumWorkflow;
  onComplete: () => void;
  onRefresh: () => void;
  onOpenCanvas?: (target: EditTarget) => void;
}

// Bloom's level colors
const BLOOM_COLORS: Record<BloomLevel, string> = {
  remember: 'bg-red-500/20 text-red-400',
  understand: 'bg-orange-500/20 text-orange-400',
  apply: 'bg-yellow-500/20 text-yellow-400',
  analyze: 'bg-green-500/20 text-green-400',
  evaluate: 'bg-blue-500/20 text-blue-400',
  create: 'bg-purple-500/20 text-purple-400',
};

// Phase colors
const PHASE_COLORS: Record<ModulePhase, string> = {
  early: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  middle: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30',
  late: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
};

const PHASE_LABELS: Record<ModulePhase, string> = {
  early: 'Foundation',
  middle: 'Application',
  late: 'Synthesis',
};

// Module Edit Modal Component
function ModuleEditModal({
  module,
  levelInfo,
  onSave,
  onCancel,
  isSaving,
}: {
  module: Module;
  levelInfo?: ModuleLevelInfo;
  onSave: (updatedModule: Partial<Module>) => void;
  onCancel: () => void;
  isSaving: boolean;
}) {
  const [title, setTitle] = useState(module.title || '');
  const [description, setDescription] = useState(module.description || '');
  const [totalHours, setTotalHours] = useState(module.totalHours || 0);
  const [contactHours, setContactHours] = useState(module.contactHours || 0);
  const [selfStudyHours, setSelfStudyHours] = useState(independentHoursOf(module));
  const [credits, setCredits] = useState(module.credits || 0);
  const [onlineShare, setOnlineShare] = useState<number | ''>(
    (module as any).onlineSharePercent ?? ''
  );
  const [liveHours, setLiveHours] = useState<number | ''>((module as any).liveHours ?? '');
  const [year, setYear] = useState<number>(levelInfo?.year ?? 1);
  const [level, setLevel] = useState<number>(levelInfo?.level ?? 4);

  const handleSave = () => {
    onSave({
      title,
      description,
      totalHours,
      contactHours,
      selfStudyHours,
      credits,
      // Sent only when set: the delivery defaults the credit system gives (services/credit).
      ...(onlineShare !== '' ? { onlineSharePercent: Number(onlineShare) } : {}),
      ...(liveHours !== '' ? { liveHours: Number(liveHours) } : {}),
      // Sent only when changed: setting either marks the level as the author's own.
      ...(levelInfo && (year !== levelInfo.year || level !== levelInfo.level)
        ? { year, level }
        : {}),
    });
  };

  // Auto-calculate self-study hours
  const handleContactHoursChange = (value: number) => {
    setContactHours(value);
    setSelfStudyHours(totalHours - value);
  };

  const handleTotalHoursChange = (value: number) => {
    setTotalHours(value);
    setSelfStudyHours(value - contactHours);
  };

  return (
    <div className="fixed inset-0 bg-teal-900/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl border border-teal-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-teal-200">
          <h3 className="text-lg font-semibold text-teal-800 flex items-center gap-2">
            Edit Module <span className="text-green-400">{module.code}</span>
          </h3>
        </div>

        <div className="p-6 space-y-5">
          {/* Title */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">Module Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500"
              placeholder="Enter module title..."
            />
          </div>

          {/* Description */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">Description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500 resize-none"
              placeholder="Enter module description..."
            />
          </div>

          {/* Year and level */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">
              Year and academic level
            </label>
            <div className="grid grid-cols-2 gap-4">
              <label className="text-xs text-teal-600">
                Year
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={year}
                  onChange={(e) => setYear(parseInt(e.target.value) || 1)}
                  className="mt-1 w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 focus:outline-none focus:border-teal-500"
                />
              </label>
              <label className="text-xs text-teal-600">
                Level ({levelInfo?.levelFramework || 'RQF'})
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={level}
                  onChange={(e) => setLevel(parseInt(e.target.value) || 1)}
                  className="mt-1 w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 focus:outline-none focus:border-teal-500"
                />
              </label>
            </div>
            <p className="text-xs text-teal-500 mt-1">
              Currently {levelInfo?.levelLabel || 'not set'}
              {levelInfo ? ` (${levelInfo.levelOrigin})` : ''}. Every later step pitches this
              module's content at its level.
            </p>
          </div>

          {/* Hours */}
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium text-teal-700 mb-2">Total Hours</label>
              <input
                type="number"
                value={totalHours}
                onChange={(e) => handleTotalHoursChange(parseInt(e.target.value) || 0)}
                className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 focus:outline-none focus:border-teal-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-teal-700 mb-2">Contact Hours</label>
              <input
                type="number"
                value={contactHours}
                onChange={(e) => handleContactHoursChange(parseInt(e.target.value) || 0)}
                className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 focus:outline-none focus:border-teal-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-teal-700 mb-2">
                Self-Study Hours
              </label>
              <input
                type="number"
                value={selfStudyHours}
                onChange={(e) => setSelfStudyHours(parseInt(e.target.value) || 0)}
                className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>

          {/* Credits */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">Credits</label>
            <input
              type="number"
              value={credits}
              onChange={(e) => setCredits(parseInt(e.target.value) || 0)}
              className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 focus:outline-none focus:border-teal-500"
            />
            <p className="mt-1 text-xs text-teal-500">
              Whole numbers only. After saving, the other hours are rebalanced and checked against
              the credit system; see Credits and study hours above the modules.
            </p>
          </div>

          {/* Delivery (credit system defaults, Logan Pacey's spec, 25 November 2026) */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="module-online-share"
                className="block text-sm font-medium text-teal-700 mb-2"
              >
                Online share (%)
              </label>
              <input
                id="module-online-share"
                type="number"
                min={0}
                max={100}
                value={onlineShare}
                onChange={(e) =>
                  setOnlineShare(e.target.value === '' ? '' : Number(e.target.value))
                }
                className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 focus:outline-none focus:border-teal-500"
              />
            </div>
            <div>
              <label
                htmlFor="module-live-hours"
                className="block text-sm font-medium text-teal-700 mb-2"
              >
                Live (synchronous) hours
              </label>
              <input
                id="module-live-hours"
                type="number"
                min={0}
                value={liveHours}
                onChange={(e) => setLiveHours(e.target.value === '' ? '' : Number(e.target.value))}
                className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>
        </div>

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
            className="px-5 py-2.5 bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-400 hover:to-emerald-500 text-teal-800 font-medium rounded-lg transition-all disabled:opacity-50 flex items-center gap-2"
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

// MLO Edit Modal Component
function MLOEditModal({
  mlo,
  moduleCode,
  availablePLOs,
  isNew,
  onSave,
  onCancel,
  isSaving,
}: {
  mlo: MLO;
  moduleCode: string;
  availablePLOs: PLO[];
  isNew?: boolean;
  onSave: (updatedMlo: Partial<MLO>) => void;
  onCancel: () => void;
  isSaving: boolean;
}) {
  const [statement, setStatement] = useState(mlo.statement || '');
  const [code, setCode] = useState(mlo.code || '');
  const [bloomLevel, setBloomLevel] = useState<BloomLevel>(mlo.bloomLevel || 'apply');
  const [verb, setVerb] = useState(mlo.verb || '');
  const [linkedPLOs, setLinkedPLOs] = useState<string[]>(mlo.linkedPLOs || []);

  const togglePLO = (code: string) => {
    setLinkedPLOs((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleSave = () => {
    onSave({
      statement,
      code,
      bloomLevel,
      verb,
      linkedPLOs,
    });
  };

  return (
    <div className="fixed inset-0 bg-teal-900/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl border border-teal-200 w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-teal-200">
          <h3 className="text-lg font-semibold text-teal-800 flex items-center gap-2">
            {isNew ? 'Add MLO' : 'Edit MLO'}{' '}
            <span className="text-cyan-400">{code || mlo.code}</span>
            <span className="text-teal-500 text-sm">in {moduleCode}</span>
          </h3>
        </div>

        <div className="p-6 space-y-5">
          {/* Code */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">MLO Code</label>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500"
              placeholder="e.g., MLO1.1"
            />
          </div>

          {/* Statement */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">MLO Statement</label>
            <textarea
              value={statement}
              onChange={(e) => setStatement(e.target.value)}
              rows={3}
              className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500 resize-none"
              placeholder="Enter the MLO statement..."
            />
          </div>

          {/* Bloom's Level */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">
              Bloom's Taxonomy Level
            </label>
            <div className="grid grid-cols-3 gap-2">
              {BLOOM_LEVELS.map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setBloomLevel(level)}
                  className={`py-2 px-3 rounded-lg border text-sm capitalize transition-all ${
                    bloomLevel === level
                      ? BLOOM_COLORS[level]
                      : 'bg-white border-teal-300 text-teal-600 hover:border-teal-400'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>

          {/* Verb */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">Bloom's Verb</label>
            <BloomVerbPicker bloomLevel={bloomLevel} value={verb} onChange={setVerb} />
          </div>

          {/* Linked PLOs (multi-select) */}
          <div>
            <label className="block text-sm font-medium text-teal-700 mb-2">
              Linked PLOs
              <span className="ml-2 text-xs font-normal text-teal-500">
                Click to toggle. At least one PLO should be linked.
              </span>
            </label>
            {availablePLOs.length === 0 ? (
              <p className="text-sm text-teal-500 italic">
                No PLOs defined yet — complete Step 3 first.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {availablePLOs.map((plo) => {
                  const isLinked = linkedPLOs.includes(plo.code);
                  return (
                    <button
                      key={plo.id || plo.code}
                      type="button"
                      onClick={() => togglePLO(plo.code)}
                      title={plo.statement}
                      className={`px-3 py-1.5 rounded-full text-sm font-medium transition-all border ${
                        isLinked
                          ? 'bg-teal-500 text-white border-teal-500 shadow-sm'
                          : 'bg-white text-teal-600 border-teal-300 hover:border-teal-500 hover:bg-teal-50'
                      }`}
                    >
                      {plo.code}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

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
            disabled={isSaving || !statement.trim()}
            className="px-5 py-2.5 bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-teal-800 font-medium rounded-lg transition-all disabled:opacity-50 flex items-center gap-2"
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

// Activity Edit Modal — single free-text input. Mirrors ModuleEditModal /
// MLOEditModal in structure so SMEs see a consistent edit experience.
function ActivityEditModal({
  initialValue,
  kind,
  moduleCode,
  onSave,
  onCancel,
  isSaving,
}: {
  initialValue: string;
  kind: 'contact' | 'independent';
  moduleCode: string;
  onSave: (value: string) => void;
  onCancel: () => void;
  isSaving: boolean;
}) {
  const [value, setValue] = useState(initialValue);
  const trimmed = value.trim();
  const isValid = trimmed.length > 0 && trimmed.length <= 500;
  const charLabel =
    trimmed.length > 500 ? `${trimmed.length}/500 — too long` : `${trimmed.length}/500`;
  const accent =
    kind === 'contact'
      ? 'from-blue-500 to-cyan-600 hover:from-blue-400 hover:to-cyan-500'
      : 'from-orange-500 to-amber-600 hover:from-orange-400 hover:to-amber-500';
  const title = kind === 'contact' ? 'contact activity' : 'independent activity';

  return (
    <div className="fixed inset-0 bg-teal-900/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl border border-teal-200 w-full max-w-2xl">
        <div className="p-6 border-b border-teal-200">
          <h3 className="text-lg font-semibold text-teal-800 flex items-center gap-2">
            {initialValue ? 'Edit' : 'Add'} {title}
            <span className="text-teal-500 text-sm">in {moduleCode}</span>
          </h3>
        </div>

        <div className="p-6 space-y-3">
          <label className="block text-sm font-medium text-teal-700">Activity</label>
          <textarea
            value={value}
            onChange={(e) => setValue(e.target.value)}
            rows={4}
            autoFocus
            className="w-full px-4 py-3 bg-white border border-teal-300 rounded-lg text-teal-800 placeholder-teal-400 focus:outline-none focus:border-teal-500 resize-none"
            placeholder={
              kind === 'contact'
                ? 'e.g. Lecture: Programme orientation and the fashion retail landscape (4h)'
                : 'e.g. Reading: Selected chapters from Levy & Weitz, Retailing Management (8h)'
            }
            aria-label={`${title} text`}
          />
          <p
            className={`text-xs ${trimmed.length > 500 ? 'text-red-500' : 'text-teal-500'}`}
            aria-live="polite"
          >
            {charLabel}. Free-text — write the activity exactly as it should appear in the exported
            syllabus.
          </p>
        </div>

        <div className="p-6 border-t border-teal-200 flex justify-end gap-3">
          <button
            onClick={onCancel}
            disabled={isSaving}
            className="px-5 py-2.5 text-teal-600 hover:text-teal-700 transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={() => isValid && onSave(trimmed)}
            disabled={isSaving || !isValid}
            className={`px-5 py-2.5 bg-gradient-to-r ${accent} text-white font-medium rounded-lg transition-all disabled:opacity-50 flex items-center gap-2`}
          >
            {isSaving ? (
              <>
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                Saving…
              </>
            ) : initialValue ? (
              'Save changes'
            ) : (
              'Add activity'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// Defensive formatter: legacy data has objects { type, title, hours };
// new data is plain strings. Mirrors the Word export logic.
function formatActivityRow(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (raw && typeof raw === 'object') {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = raw as any;
    const type = typeof r.type === 'string' ? r.type : '';
    const title = typeof r.title === 'string' ? r.title : '';
    const hours = typeof r.hours === 'number' ? `${r.hours}h` : '';
    const typeCap = type ? type[0].toUpperCase() + type.slice(1) : '';
    const head = [typeCap, title].filter(Boolean).join(': ');
    return hours ? `${head} (${hours})` : head;
  }
  return '';
}

// Collapsible list of free-text activity strings for a module. Renders
// rows with up/down reorder, edit, delete; an "Add activity" button at
// the bottom; and an empty state when no activities exist yet.
function ActivitiesSection({
  kind,
  items,
  moduleCode,
  onAdd,
  onEdit,
  onDelete,
  onReorder,
}: {
  kind: 'contact' | 'independent';
  // Accept the raw data shape — legacy workflows may have object items.
  items: unknown[];
  moduleCode: string;
  onAdd: () => void;
  onEdit: (index: number) => void;
  onDelete: (index: number) => void;
  onReorder: (from: number, to: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const label = kind === 'contact' ? 'Contact activities' : 'Independent activities';
  // Distinct visual treatment — blue for contact, orange for independent.
  // Stakeholders confuse the two when they're both teal.
  const headerColor = kind === 'contact' ? 'text-blue-700' : 'text-orange-700';
  const dotBg = kind === 'contact' ? 'bg-blue-100 text-blue-700' : 'bg-orange-100 text-orange-700';
  const addBtn =
    kind === 'contact'
      ? 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200'
      : 'bg-orange-50 hover:bg-orange-100 text-orange-700 border-orange-200';
  const count = items.length;

  return (
    <div className="rounded-lg border border-teal-200 bg-white overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full px-4 py-3 flex items-center justify-between hover:bg-teal-50/40 transition-colors"
      >
        <div className="flex items-center gap-3">
          <span className={`text-sm font-medium ${headerColor}`}>{label}</span>
          <span
            className={`inline-flex items-center justify-center min-w-[1.5rem] h-5 px-2 rounded-full text-[11px] font-semibold ${dotBg}`}
          >
            {count}
          </span>
          <span className="text-xs text-teal-500">{count === 1 ? 'item' : 'items'}</span>
        </div>
        <svg
          className={`w-4 h-4 text-teal-500 transition-transform ${expanded ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {expanded && (
        <div className="border-t border-teal-200 p-3 space-y-2 bg-teal-50/20">
          {count === 0 ? (
            <p className="text-xs text-teal-600 py-3 px-2 leading-relaxed">
              No {kind === 'contact' ? 'contact' : 'independent'} activities yet — AI generation is
              still in progress, or click <span className="font-semibold">Add activity</span> to
              start.
            </p>
          ) : (
            items.map((activity, idx) => {
              const text = formatActivityRow(activity);
              return (
                <div
                  key={`${idx}-${text.slice(0, 16)}`}
                  className="group flex items-start gap-2 bg-white rounded-md border border-teal-200/70 px-3 py-2"
                >
                  <div className="flex flex-col gap-0.5 pt-0.5">
                    <button
                      onClick={() => idx > 0 && onReorder(idx, idx - 1)}
                      disabled={idx === 0}
                      aria-label="Move up"
                      className="w-5 h-5 rounded text-teal-500 hover:bg-teal-100 disabled:opacity-30 disabled:hover:bg-transparent flex items-center justify-center"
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
                          strokeWidth={2.5}
                          d="M5 15l7-7 7 7"
                        />
                      </svg>
                    </button>
                    <button
                      onClick={() => idx < items.length - 1 && onReorder(idx, idx + 1)}
                      disabled={idx === items.length - 1}
                      aria-label="Move down"
                      className="w-5 h-5 rounded text-teal-500 hover:bg-teal-100 disabled:opacity-30 disabled:hover:bg-transparent flex items-center justify-center"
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
                          strokeWidth={2.5}
                          d="M19 9l-7 7-7-7"
                        />
                      </svg>
                    </button>
                  </div>
                  <p className="flex-1 text-sm text-teal-800 leading-snug break-words">{text}</p>
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={() => onEdit(idx)}
                      aria-label="Edit activity"
                      className="p-1.5 rounded text-cyan-600 hover:bg-cyan-50"
                    >
                      <svg
                        className="w-3.5 h-3.5"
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
                    </button>
                    <button
                      onClick={() => onDelete(idx)}
                      aria-label="Delete activity"
                      className="p-1.5 rounded text-rose-600 hover:bg-rose-50"
                    >
                      <svg
                        className="w-3.5 h-3.5"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M1 7h22M9 7V4a2 2 0 012-2h2a2 2 0 012 2v3"
                        />
                      </svg>
                    </button>
                  </div>
                </div>
              );
            })
          )}

          {count < 50 && (
            <button
              onClick={onAdd}
              className={`w-full mt-1 py-2 border border-dashed rounded-md text-xs font-medium flex items-center justify-center gap-1.5 ${addBtn}`}
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2.5}
                  d="M12 5v14M5 12h14"
                />
              </svg>
              Add activity
            </button>
          )}
          {count >= 50 && (
            <p className="text-[11px] text-teal-500 text-center py-1">
              Maximum 50 activities per module reached.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// MLO Card Component
function MLOCard({ mlo, onEdit }: { mlo: MLO; onEdit?: (mlo: MLO) => void }) {
  return (
    <div className="bg-teal-50 rounded-lg p-3 border border-teal-200/50 group">
      <div className="flex items-start justify-between gap-2 mb-1">
        <span className="text-xs font-mono text-teal-500">{mlo.code}</span>
        <div className="flex items-center gap-2">
          <span
            className={`text-xs px-2 py-0.5 rounded capitalize ${BLOOM_COLORS[mlo.bloomLevel]}`}
          >
            {mlo.bloomLevel}
          </span>
          {onEdit && (
            <button
              onClick={() => onEdit(mlo)}
              className="px-2 py-1 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-400 rounded transition-colors text-xs font-medium flex items-center gap-1"
              title="Edit MLO"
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
      <p className="text-sm text-teal-700">{mlo.statement}</p>
      {mlo.linkedPLOs && mlo.linkedPLOs.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-teal-500 mt-2">
          <span>→</span>
          {mlo.linkedPLOs.map((plo) => (
            <span key={plo} className="px-1.5 py-0.5 bg-teal-100 rounded">
              {plo}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// Module Card Component
function ModuleCard({
  module,
  levelInfo,
  fastMoving,
  workflowId,
  totalProgramHours,
  contactPercent,
  onEdit,
  onEditModule,
  onEditMlo,
  onAddMloManual,
  onSuggestMlo,
  isSuggestingMlo,
  onAddActivity,
  onEditActivity,
  onDeleteActivity,
  onReorderActivity,
}: {
  module: Module;
  levelInfo?: ModuleLevelInfo;
  /** On a fast-moving subject: Step 5 needs a recent textbook (backend, response only). */
  fastMoving?: boolean;
  workflowId: string;
  totalProgramHours: number;
  contactPercent: number;
  onEdit?: (target: EditTarget) => void;
  onEditModule?: (module: Module) => void;
  onEditMlo?: (mlo: MLO, moduleId: string, moduleCode: string) => void;
  onAddMloManual?: (moduleId: string, moduleCode: string) => void;
  onSuggestMlo?: (moduleId: string, moduleCode: string) => void;
  isSuggestingMlo?: boolean;
  onAddActivity?: (moduleId: string, moduleCode: string, kind: 'contact' | 'independent') => void;
  onEditActivity?: (
    moduleId: string,
    moduleCode: string,
    kind: 'contact' | 'independent',
    index: number
  ) => void;
  onDeleteActivity?: (moduleId: string, kind: 'contact' | 'independent', index: number) => void;
  onReorderActivity?: (
    moduleId: string,
    kind: 'contact' | 'independent',
    from: number,
    to: number
  ) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const hoursPercent =
    totalProgramHours > 0 ? Math.round((module.totalHours / totalProgramHours) * 100) : 0;

  return (
    <div className="bg-white rounded-xl border border-teal-200 overflow-hidden group">
      {/* Header */}
      <div className="p-4 border-b border-teal-200/50">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex flex-col items-center">
              <span className="text-2xl font-bold text-teal-800">{module.sequence}</span>
              <span
                className={`text-xs px-2 py-0.5 rounded border ${PHASE_COLORS[levelInfo?.position || module.phase || 'middle']}`}
              >
                {PHASE_LABELS[levelInfo?.position || module.phase || 'middle']}
              </span>
              {levelInfo && (
                <span
                  className="mt-1 text-[11px] text-teal-700 text-center"
                  title={`Level ${levelInfo.levelOrigin === 'author' ? 'set by the author' : levelInfo.levelOrigin === 'blueprint' ? 'from the programme blueprint' : 'derived from the programme level and credits'}`}
                >
                  {levelInfo.levelLabel}
                </span>
              )}
            </div>
            <div>
              <span className="text-xs font-mono text-teal-500">{module.code}</span>
              <h4 className="text-teal-800 font-semibold text-lg">{module.title}</h4>
              {fastMoving && <FastMovingBadge className="mt-1" />}
              <p className="text-sm text-teal-600 mt-1">
                <ReadableRefs text={module.description} workflowId={workflowId} />
              </p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="flex items-start gap-2 justify-end mb-1">
              {onEditModule && (
                <button
                  onClick={() => onEditModule(module)}
                  className="px-3 py-1.5 bg-green-500/20 hover:bg-green-500/30 text-green-400 rounded-lg transition-colors text-sm font-medium flex items-center gap-1"
                  title="Edit module"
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
              {onEdit && (
                <EditWithAIButton
                  target={{
                    type: 'item',
                    stepNumber: 4,
                    itemId: module.id,
                    originalContent: module,
                    fieldPath: `Module ${module.sequence}: ${module.title}`,
                  }}
                  onEdit={onEdit}
                  size="sm"
                  variant="icon"
                  className="opacity-0 group-hover:opacity-100 transition-opacity"
                />
              )}
            </div>
            <p className="text-cyan-400 font-bold text-xl">{module.totalHours}h</p>
            <p className="text-xs text-teal-500">{hoursPercent}% of program</p>
            {module.credits > 0 && (
              <p className="text-xs text-teal-500 mt-1">{module.credits} credits</p>
            )}
          </div>
        </div>
      </div>

      {/* Hours Breakdown */}
      <div className="px-4 py-3 bg-teal-50/30 border-b border-teal-200/50">
        <div className="grid grid-cols-3 gap-4 text-center">
          <div>
            <p className="text-lg font-semibold text-teal-800">{module.totalHours}h</p>
            <p className="text-xs text-teal-500">Total Hours</p>
          </div>
          <div>
            <p className="text-lg font-semibold text-emerald-400">{module.contactHours}h</p>
            <p className="text-xs text-teal-500">Contact ({contactPercent}%)</p>
          </div>
          <div>
            <p className="text-lg font-semibold text-amber-400">{independentHoursOf(module)}h</p>
            <p className="text-xs text-teal-500">Independent ({100 - contactPercent}%)</p>
          </div>
        </div>

        {/* Hours bar */}
        <div className="flex h-2 rounded-full overflow-hidden mt-3">
          <div
            className="bg-emerald-500"
            style={{ width: `${contactPercent}%` }}
            title={`Contact: ${module.contactHours}h`}
          />
          <div
            className="bg-amber-500"
            style={{ width: `${100 - contactPercent}%` }}
            title={`Independent: ${independentHoursOf(module)}h`}
          />
        </div>
      </div>

      {/* Prerequisites */}
      {module.prerequisites && module.prerequisites.length > 0 && (
        <div className="px-4 py-2 bg-white/20 border-b border-teal-200/50 text-xs">
          <span className="text-teal-500">Prerequisites: </span>
          {module.prerequisites.map((prereq, i) => (
            <span key={prereq}>
              <span className="text-cyan-400">{prereq}</span>
              {i < module.prerequisites.length - 1 && ', '}
            </span>
          ))}
        </div>
      )}

      {/* Expand/Collapse */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full px-4 py-2 flex items-center justify-between text-sm text-teal-600 hover:bg-teal-50/30 transition-colors"
      >
        <span>
          {module.mlos?.length || 0} MLOs • {module.topics?.length || 0} Topics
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
        <div className="p-4 space-y-4 border-t border-teal-200/50">
          {/* MLOs */}
          {(module.mlos?.length > 0 || onAddMloManual || onSuggestMlo) && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <h5 className="text-sm font-medium text-teal-700">
                  Module Learning Outcomes ({module.mlos?.length || 0})
                </h5>
                <div className="flex items-center gap-2">
                  {onAddMloManual && (
                    <button
                      onClick={() => onAddMloManual(module.id, module.code)}
                      disabled={isSuggestingMlo}
                      className="px-2.5 py-1 text-xs font-medium rounded border border-teal-300 text-teal-700 hover:bg-teal-50 disabled:opacity-50 flex items-center gap-1"
                      title="Add a new MLO and write its statement yourself"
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
                          d="M12 4v16m8-8H4"
                        />
                      </svg>
                      Add MLO
                    </button>
                  )}
                  {onSuggestMlo && (
                    <button
                      onClick={() => onSuggestMlo(module.id, module.code)}
                      disabled={isSuggestingMlo}
                      className="px-2.5 py-1 text-xs font-medium rounded bg-gradient-to-r from-purple-500 to-cyan-500 text-white hover:from-purple-400 hover:to-cyan-400 disabled:opacity-50 flex items-center gap-1"
                      title="Ask AI to draft the next MLO based on this module's context"
                    >
                      {isSuggestingMlo ? (
                        <>
                          <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          Thinking...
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
                              d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
                            />
                          </svg>
                          Suggest with AI
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
              {module.mlos?.length > 0 ? (
                <div className="space-y-2">
                  {module.mlos.map((mlo) => (
                    <MLOCard
                      key={mlo.id}
                      mlo={mlo}
                      onEdit={onEditMlo ? (m) => onEditMlo(m, module.id, module.code) : undefined}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-xs text-teal-500 italic">
                  No MLOs yet. Add one manually or let AI draft the first.
                </p>
              )}
            </div>
          )}

          {/* Activities — contact + independent. Editable post-generation;
              the Word export reads these arrays so post-edit data flows
              through immediately on the next download. */}
          {(onAddActivity || onEditActivity || onDeleteActivity || onReorderActivity) && (
            <div className="space-y-2">
              <ActivitiesSection
                kind="contact"
                items={module.contactActivities || []}
                moduleCode={module.code}
                onAdd={() => onAddActivity && onAddActivity(module.id, module.code, 'contact')}
                onEdit={(idx) =>
                  onEditActivity && onEditActivity(module.id, module.code, 'contact', idx)
                }
                onDelete={(idx) => onDeleteActivity && onDeleteActivity(module.id, 'contact', idx)}
                onReorder={(from, to) =>
                  onReorderActivity && onReorderActivity(module.id, 'contact', from, to)
                }
              />
              <ActivitiesSection
                kind="independent"
                items={module.independentActivities || []}
                moduleCode={module.code}
                onAdd={() => onAddActivity && onAddActivity(module.id, module.code, 'independent')}
                onEdit={(idx) =>
                  onEditActivity && onEditActivity(module.id, module.code, 'independent', idx)
                }
                onDelete={(idx) =>
                  onDeleteActivity && onDeleteActivity(module.id, 'independent', idx)
                }
                onReorder={(from, to) =>
                  onReorderActivity && onReorderActivity(module.id, 'independent', from, to)
                }
              />
            </div>
          )}

          {/* Topics */}
          {module.topics && module.topics.length > 0 && (
            <div>
              <h5 className="text-sm font-medium text-teal-700 mb-2">
                Topics ({module.topics.length})
              </h5>
              <div className="grid gap-2">
                {module.topics.map((raw, i) => {
                  const topic = topicView(raw, i);
                  return (
                    <div
                      key={topic.key}
                      className="flex items-center justify-between p-2 bg-teal-50 rounded-lg"
                    >
                      <div>
                        <span className="text-xs text-teal-500 mr-2">#{topic.sequence}</span>
                        <span className="text-sm text-teal-800">
                          <ReadableRefs text={topic.title} workflowId={workflowId} />
                        </span>
                      </div>
                      {topic.hours !== undefined && (
                        <span className="text-xs text-teal-600">{topic.hours}h</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Textbook-library concepts the module was built from */}
          {(module as any).knowledgeObjects?.length > 0 && (
            <ModuleConceptsList codes={(module as any).knowledgeObjects} workflowId={workflowId} />
          )}

          {/* PLO Coverage */}
          {module.linkedPLOs && module.linkedPLOs.length > 0 && (
            <div className="pt-2 border-t border-teal-200/50">
              <p className="text-xs text-teal-500">
                Addresses PLOs: {module.linkedPLOs.join(', ')}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Programme-level Course Specification (MCAST format) — two-format download.
// Doc is small + cheap to render (no LLM calls), so we generate on demand
// rather than going through the cached-export path the full curriculum uses.
function CourseSpecificationDownload({
  workflowId,
  programName,
}: {
  workflowId: string;
  programName: string;
}) {
  const [busy, setBusy] = useState<'docx' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const safeBase =
    (programName || 'course').replace(/[^a-zA-Z0-9]+/g, '_').substring(0, 60) || 'course';

  const download = async (kind: 'docx' | 'pdf') => {
    setError(null);
    setBusy(kind);
    try {
      await downloadFile(
        `/api/v3/workflow/${workflowId}/course-specification/export.${kind}`,
        `${safeBase}_course_specification.${kind}`,
        { timeout: 180000 }
      );
    } catch (err: any) {
      setError(err?.message || 'Download failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <button
        onClick={() => download('docx')}
        disabled={busy !== null}
        className="px-4 py-2.5 bg-white border border-teal-400 text-teal-700 hover:bg-teal-50 rounded-lg font-medium flex items-center gap-2 disabled:opacity-50"
        title="Download the MCAST-format Course Specification as Word"
      >
        {busy === 'docx' ? (
          <div className="w-4 h-4 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
        ) : (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
            />
          </svg>
        )}
        Course Spec (DOCX)
      </button>
      <button
        onClick={() => download('pdf')}
        disabled={busy !== null}
        className="px-4 py-2.5 bg-white border border-teal-400 text-teal-700 hover:bg-teal-50 rounded-lg font-medium flex items-center gap-2 disabled:opacity-50"
        title="Download the MCAST-format Course Specification as PDF"
      >
        {busy === 'pdf' ? (
          <div className="w-4 h-4 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
        ) : (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
            />
          </svg>
        )}
        Course Spec (PDF)
      </button>
      {error && <span className="text-xs text-red-500">{error}</span>}
    </div>
  );
}

// Re-upload an edited copy of the full curriculum Word export. The backend
// matches by moduleCode + MLO code, deletes anything missing from the file,
// and snapshots the current step4 to version history first so a bad import
// can be rolled back from the existing history modal.
function CurriculumReimportButton({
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
    modulesAdded: number;
    modulesUpdated: number;
    modulesDeleted: number;
    mlosAdded: number;
    mlosUpdated: number;
    mlosDeleted: number;
    modulesUnchanged?: number;
    mlosUnchanged?: number;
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
      const response = await api.post(`/api/v3/workflow/${workflowId}/step4/import`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120000,
      });
      const data = response.data?.data;
      setResult(data);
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
        className="px-4 py-2.5 bg-white border border-purple-400 text-purple-700 hover:bg-purple-50 rounded-lg font-medium flex items-center gap-2 disabled:opacity-50"
        title="Upload an edited copy of the full curriculum Word export"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
          />
        </svg>
        Upload edited Word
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

      {/* Confirm dialog: only what the file words differently is saved. */}
      {pendingFile && !busy && !result && (
        <div className="fixed inset-0 bg-teal-900/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl border border-teal-200 w-full max-w-lg p-6 space-y-4">
            <h3 className="text-lg font-semibold text-teal-800">Apply edited curriculum?</h3>
            <p className="text-sm text-teal-700">
              <span className="font-medium">{pendingFile.name}</span> will be compared with the
              stored Step 4. Only what you edited is saved: modules, MLOs, topics and activities you
              did not edit are left as they are. Modules and MLOs missing from the file will be
              deleted.
            </p>
            <p className="text-xs text-teal-600 bg-teal-50 border border-teal-200 rounded p-3">
              If anything changes, the current Step 4 is saved to <strong>Version history</strong>{' '}
              first, so this can be undone from the clock icon at the top of the step.
            </p>
            {error && (
              <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-3 pt-2">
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

      {/* Busy state */}
      {busy && (
        <div className="fixed inset-0 bg-teal-900/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl border border-teal-200 p-6 flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
            <span className="text-teal-700">Applying changes…</span>
          </div>
        </div>
      )}

      {/* Summary toast after a successful apply */}
      {result && (
        <div className="fixed inset-0 bg-teal-900/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl border border-teal-200 w-full max-w-lg p-6 space-y-4">
            <h3 className="text-lg font-semibold text-teal-800">
              {result.modulesAdded +
                result.modulesUpdated +
                result.modulesDeleted +
                result.mlosAdded +
                result.mlosUpdated +
                result.mlosDeleted >
              0
                ? 'Curriculum updated'
                : 'No changes saved'}
            </h3>
            <ul className="text-sm text-teal-700 space-y-1">
              <li>
                <strong>Modules</strong>: {result.modulesAdded} added, {result.modulesUpdated}{' '}
                updated, {result.modulesDeleted} deleted
                {typeof result.modulesUnchanged === 'number'
                  ? `, ${result.modulesUnchanged} unchanged`
                  : ''}
              </li>
              <li>
                <strong>MLOs</strong>: {result.mlosAdded} added, {result.mlosUpdated} updated,{' '}
                {result.mlosDeleted} deleted
                {typeof result.mlosUnchanged === 'number'
                  ? `, ${result.mlosUnchanged} unchanged`
                  : ''}
              </li>
            </ul>
            {result.warnings && result.warnings.length > 0 && (
              <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-3">
                <p className="font-medium mb-1">Notes:</p>
                <ul className="list-disc ml-4 space-y-0.5">
                  {result.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex justify-end">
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

export default function Step4View({ workflow, onComplete, onRefresh, onOpenCanvas }: Props) {
  const submitStep4 = useSubmitStep4();
  const approveStep4 = useApproveStep4();
  const [error, setError] = useState<string | null>(null);
  const [overrideIssues, setOverrideIssues] = useState<string[] | null>(null);

  const { startGeneration, completeGeneration, failGeneration, isGenerating } = useGeneration();

  // Background job polling for Step 4
  const {
    status: stepStatus,
    startPolling,
    isPolling,
    isGenerationActive: isQueueActive,
  } = useStepStatus(workflow._id, 4, {
    pollInterval: 10000,
    autoStart: true,
    onComplete: () => {
      completeGeneration(workflow._id, 4);
      onRefresh();
    },
    onFailed: (err) => {
      failGeneration(workflow._id, 4, err);
      setError(err);
    },
  });

  // Edit state for modules and MLOs
  const [editingModule, setEditingModule] = useState<Module | null>(null);
  const [editingMlo, setEditingMlo] = useState<MLO | null>(null);
  const [editingMloModuleId, setEditingMloModuleId] = useState<string>('');
  const [editingMloModuleCode, setEditingMloModuleCode] = useState<string>('');
  const [editingMloIsNew, setEditingMloIsNew] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [suggestingMloModuleId, setSuggestingMloModuleId] = useState<string>('');

  // Activity edit state — single in-flight modal at a time (consistent
  // with module/MLO editors above). `index === null` ⇒ creating a new
  // row; a number ⇒ editing an existing row at that index.
  const [activityEdit, setActivityEdit] = useState<{
    moduleId: string;
    moduleCode: string;
    kind: 'contact' | 'independent';
    index: number | null;
    initialValue: string;
  } | null>(null);
  const [isSavingActivity, setIsSavingActivity] = useState(false);
  const [activityToast, setActivityToast] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Auto-dismiss the toast after 3.5s so it doesn't linger.
  useEffect(() => {
    if (!activityToast) return;
    const t = setTimeout(() => setActivityToast(null), 3500);
    return () => clearTimeout(t);
  }, [activityToast]);

  const isCurrentlyGenerating =
    isGenerating(workflow._id, 4) || submitStep4.isPending || isPolling || isQueueActive;

  // Check for completion when data appears
  useEffect(() => {
    if (workflow.step4 && workflow.step4.modules?.length > 0) {
      completeGeneration(workflow._id, 4);
    }
  }, [workflow.step4, workflow._id, completeGeneration]);

  const handleGenerate = async () => {
    // Guard manual edits — regenerating replaces every module, MLO and
    // activity in this step with a fresh AI generation. The current
    // version is auto-saved to Version history so this can be undone,
    // but the user should opt in explicitly.
    const hasContent = (workflow.step4?.modules?.length ?? 0) > 0;
    if (
      hasContent &&
      !window.confirm(
        'Regenerate the course framework?\n\n' +
          'This will replace every module, MLO and activity below with a new AI-generated version. ' +
          'Your current version is automatically saved to Version history (clock icon at the top of this step) ' +
          'so you can restore it any time.\n\n' +
          'Continue?'
      )
    ) {
      return;
    }
    setError(null);
    try {
      startGeneration(workflow._id, 4);
      const response = await submitStep4.mutateAsync(workflow._id);
      if ((response as any)?.data?.jobId) {
        startPolling();
      } else {
        completeGeneration(workflow._id, 4);
        onRefresh();
      }
    } catch (err: any) {
      console.error('Failed to generate course framework:', err);
      failGeneration(workflow._id, 4, err.message || 'Failed to generate course framework');
      setError(err.message || 'Failed to generate course framework');
    }
  };

  const handleApprove = async (overrideReason?: string) => {
    setError(null);
    try {
      await approveStep4.mutateAsync({ id: workflow._id, overrideReason });
      setOverrideIssues(null);
      onComplete();
    } catch (err: any) {
      // Level progression failed: show which checks, with a way to approve with a reason.
      if (err?.code === 'OVERRIDE_REQUIRED') {
        setOverrideIssues(err.details || []);
        return;
      }
      console.error('Failed to approve Step 4:', err);
      setError(err.message || 'Failed to approve Step 4');
    }
  };

  // Handle editing a module
  const handleEditModule = (module: Module) => {
    setEditingModule(module);
  };

  // Handle saving edited module
  const handleSaveModule = async (updates: Partial<Module>) => {
    if (!editingModule) return;

    setIsSavingEdit(true);
    setError(null);

    console.log('Saving module:', editingModule.id, updates);

    try {
      const response = await api.put(
        `/api/v3/workflow/${workflow._id}/step4/module/${editingModule.id}`,
        updates
      );
      console.log('Save response:', response.data);

      setEditingModule(null);
      await onRefresh();
    } catch (err: any) {
      console.error('Failed to save module:', err);
      setError(err.response?.data?.error || err.message || 'Failed to save changes');
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Handle editing an MLO
  const handleEditMlo = (mlo: MLO, moduleId: string, moduleCode: string) => {
    setEditingMlo(mlo);
    setEditingMloModuleId(moduleId);
    setEditingMloModuleCode(moduleCode);
    setEditingMloIsNew(false);
  };

  // Open the modal with a blank draft so the SME can hand-write a new MLO.
  // The next code (Mn-Lxx) is computed from the module's sequence + existing
  // MLO count so the SME doesn't have to guess the next code by hand.
  const openMloDraft = (moduleId: string, moduleCode: string, draft: Partial<MLO>) => {
    const module = workflow.step4?.modules.find((m) => m.id === moduleId);
    const nextNumber = (module?.mlos?.length || 0) + 1;
    const sequence = module?.sequence || 1;
    const fallbackCode = `M${sequence}-L${String(nextNumber).padStart(2, '0')}`;

    setEditingMlo({
      id: '',
      code: draft.code || fallbackCode,
      statement: draft.statement || '',
      bloomLevel: (draft.bloomLevel as any) || 'apply',
      verb: draft.verb || '',
      linkedPLOs: draft.linkedPLOs || [],
    } as MLO);
    setEditingMloModuleId(moduleId);
    setEditingMloModuleCode(moduleCode);
    setEditingMloIsNew(true);
  };

  const handleAddMloManual = (moduleId: string, moduleCode: string) => {
    openMloDraft(moduleId, moduleCode, {});
  };

  const handleSuggestMlo = async (moduleId: string, moduleCode: string) => {
    setError(null);
    setSuggestingMloModuleId(moduleId);
    try {
      const response = await api.post(
        `/api/v3/workflow/${workflow._id}/step4/module/${moduleId}/suggest-mlo`
      );
      const draft = response.data?.data || {};
      openMloDraft(moduleId, moduleCode, draft);
    } catch (err: any) {
      console.error('Failed to suggest MLO:', err);
      setError(err.response?.data?.error || err.message || 'AI could not draft an MLO right now');
    } finally {
      setSuggestingMloModuleId('');
    }
  };

  // Handle saving edited MLO (or creating a new one when editingMloIsNew)
  const handleSaveMlo = async (updates: Partial<MLO>) => {
    if (!editingMlo || !editingMloModuleId) return;

    setIsSavingEdit(true);
    setError(null);

    try {
      if (editingMloIsNew) {
        await api.post(
          `/api/v3/workflow/${workflow._id}/step4/module/${editingMloModuleId}/mlo`,
          updates
        );
      } else {
        await api.put(
          `/api/v3/workflow/${workflow._id}/step4/module/${editingMloModuleId}/mlo/${editingMlo.id}`,
          updates
        );
      }

      setEditingMlo(null);
      setEditingMloModuleId('');
      setEditingMloModuleCode('');
      setEditingMloIsNew(false);
      await onRefresh();
    } catch (err: any) {
      console.error('Failed to save MLO:', err);
      setError(err.response?.data?.error || err.message || 'Failed to save changes');
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Handle canceling edits
  const handleCancelModuleEdit = () => {
    setEditingModule(null);
  };

  const handleCancelMloEdit = () => {
    setEditingMlo(null);
    setEditingMloModuleId('');
    setEditingMloModuleCode('');
    setEditingMloIsNew(false);
  };

  // ──────────────────────────────────────────────────────────────────
  // Activities (contact + independent) — edit / add / delete / reorder.
  // All four mutators share one persistence path: rebuild the module's
  // activity array locally, then PATCH the module with the updated
  // array. The existing PUT module route now accepts the arrays.
  // ──────────────────────────────────────────────────────────────────

  const getModule = (moduleId: string): Module | undefined =>
    workflow.step4?.modules?.find((m) => m.id === moduleId);

  // Some legacy workflows have activities stored as { type, title, hours }
  // objects rather than plain strings — the AI generator used to emit
  // structured objects. The Word export already normalises both shapes;
  // the editor does the same so SMEs can edit either, and saving always
  // persists a string (matching the new contract).
  const formatActivity = (raw: unknown): string => {
    if (typeof raw === 'string') return raw;
    if (raw && typeof raw === 'object') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const r = raw as any;
      const type = typeof r.type === 'string' ? r.type : '';
      const title = typeof r.title === 'string' ? r.title : '';
      const hours = typeof r.hours === 'number' ? `${r.hours}h` : '';
      const typeCap = type ? type[0].toUpperCase() + type.slice(1) : '';
      const head = [typeCap, title].filter(Boolean).join(': ');
      return hours ? `${head} (${hours})` : head;
    }
    return '';
  };

  const getArray = (mod: Module, kind: 'contact' | 'independent'): string[] => {
    const src = kind === 'contact' ? mod.contactActivities : mod.independentActivities;
    if (!Array.isArray(src)) return [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (src as any[]).map(formatActivity).filter((s: string) => s.length > 0);
  };

  const persistActivities = async (
    moduleId: string,
    kind: 'contact' | 'independent',
    nextArr: string[],
    actionLabel: string
  ) => {
    setIsSavingActivity(true);
    setError(null);
    try {
      const body =
        kind === 'contact' ? { contactActivities: nextArr } : { independentActivities: nextArr };
      await api.put(`/api/v3/workflow/${workflow._id}/step4/module/${moduleId}`, body);
      await onRefresh();
      setActivityToast({ type: 'success', text: actionLabel });
      return true;
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || 'Failed to save activity changes';
      setError(msg);
      setActivityToast({ type: 'error', text: msg });
      return false;
    } finally {
      setIsSavingActivity(false);
    }
  };

  const handleAddActivity = (
    moduleId: string,
    moduleCode: string,
    kind: 'contact' | 'independent'
  ) => {
    setActivityEdit({ moduleId, moduleCode, kind, index: null, initialValue: '' });
  };

  const handleEditActivity = (
    moduleId: string,
    moduleCode: string,
    kind: 'contact' | 'independent',
    index: number
  ) => {
    const mod = getModule(moduleId);
    if (!mod) return;
    const arr = getArray(mod, kind);
    if (index < 0 || index >= arr.length) return;
    setActivityEdit({ moduleId, moduleCode, kind, index, initialValue: arr[index] });
  };

  const handleSaveActivity = async (value: string) => {
    if (!activityEdit) return;
    const mod = getModule(activityEdit.moduleId);
    if (!mod) return;
    const arr = getArray(mod, activityEdit.kind);
    if (activityEdit.index === null) {
      arr.push(value);
    } else {
      arr[activityEdit.index] = value;
    }
    const ok = await persistActivities(
      activityEdit.moduleId,
      activityEdit.kind,
      arr,
      activityEdit.index === null ? 'Activity added' : 'Activity updated'
    );
    if (ok) setActivityEdit(null);
  };

  const handleDeleteActivity = async (
    moduleId: string,
    kind: 'contact' | 'independent',
    index: number
  ) => {
    const mod = getModule(moduleId);
    if (!mod) return;
    const arr = getArray(mod, kind);
    if (index < 0 || index >= arr.length) return;
    if (!confirm(`Delete this ${kind} activity? This cannot be undone in-app.`)) return;
    arr.splice(index, 1);
    await persistActivities(moduleId, kind, arr, 'Activity removed');
  };

  const handleReorderActivity = async (
    moduleId: string,
    kind: 'contact' | 'independent',
    from: number,
    to: number
  ) => {
    const mod = getModule(moduleId);
    if (!mod) return;
    const arr = getArray(mod, kind);
    if (from === to || from < 0 || to < 0 || from >= arr.length || to >= arr.length) return;
    const [moved] = arr.splice(from, 1);
    arr.splice(to, 0, moved);
    await persistActivities(moduleId, kind, arr, 'Order updated');
  };

  const hasStep4Data = workflow.step4 && workflow.step4.modules?.length > 0;
  const isApproved = !!workflow.step4?.approvedAt;

  // Get contact hours percent from Step 1 or default to 30%
  const contactPercent =
    (workflow.step4 as any)?.contactHoursPercent || (workflow.step1 as any)?.contactPercent || 30;

  // Calculate totals
  const totalModuleHours = workflow.step4?.modules?.reduce((sum, m) => sum + m.totalHours, 0) || 0;
  // With a confirmed credit system the credit rules decide (Logan Pacey's spec): only whole credits
  // and the programme total block approval, and they are shown in Credits and study hours. Module
  // hours that differ from the programme's are a warning faculty can keep with a reason, so the
  // old Hours Integrity check no longer blocks (Logan's re-test, 1 December 2026).
  const creditConfirmed = !!(workflow.step1 as any)?.creditFramework?.confirmedAt;
  const hoursBlockApproval = !creditConfirmed && !workflow.step4?.hoursIntegrity;
  const totalModuleContactHours =
    workflow.step4?.modules?.reduce((sum, m) => sum + m.contactHours, 0) || 0;
  const totalMLOs =
    workflow.step4?.modules?.reduce((sum, m) => sum + (m.mlos?.length || 0), 0) || 0;

  // Validation
  const validation = (workflow.step4 as any)?.validationReport;
  const progressionProblems: string[] = (workflow.step4 as any)?.progressionProblems || [];

  return (
    <div className="p-6 max-w-5xl mx-auto">
      {/* A regeneration that failed leaves the previous framework on screen. Say
          so, or it reads as the button having done nothing at all. */}
      {(workflow.step4 as any)?.lastError && !isCurrentlyGenerating && (
        <div className="mb-6 rounded-xl border border-red-300 bg-red-50 p-4" role="alert">
          <p className="font-semibold text-red-800">The last regeneration did not finish</p>
          <p className="mt-1 text-sm text-red-700">
            {explainStepFailure((workflow.step4 as any).lastError.message)}
          </p>
          <p className="mt-2 text-xs text-red-600">
            Nothing has been lost — what you see below is the previous version.
            {(workflow.step4 as any).lastError.failedAt
              ? ` Failed ${new Date((workflow.step4 as any).lastError.failedAt).toLocaleString()}.`
              : ''}
          </p>
          <p className="mt-1 text-xs text-red-500">
            Technical detail: {(workflow.step4 as any).lastError.message}
          </p>
        </div>
      )}

      {hasStep4Data && (
        <StaleStepNotice
          generatedAt={(workflow.step4 as any)?.validatedAt}
          upstream={[
            { label: 'Step 1', changedAt: (workflow.step1 as any)?.validatedAt },
            { label: 'Step 2', changedAt: (workflow.step2 as any)?.validatedAt },
            { label: 'Step 3', changedAt: (workflow.step3 as any)?.validatedAt },
          ]}
          action="Regenerate the course framework"
        />
      )}

      {isCurrentlyGenerating && !hasStep4Data && (
        <div className="mb-6 bg-gradient-to-br from-green-500/10 to-emerald-500/10 border border-green-500/30 rounded-xl p-6">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-8 h-8 border-[3px] border-green-500 border-t-transparent rounded-full animate-spin" />
            <div>
              <h3 className="text-lg font-semibold text-teal-800">
                Generating Course Framework...
              </h3>
              <p className="text-sm text-teal-600">
                {`This may take ${formatStepEstimate(4)}.`} You can navigate away and come back.
              </p>
            </div>
          </div>
          <GenerationProgressBar
            workflowId={workflow._id}
            step={4}
            queueStatus={stepStatus?.status}
          />
        </div>
      )}

      {/* Credits and hours against the confirmed credit system (services/credit). */}
      <CreditCompliancePanel
        workflowId={workflow._id}
        modules={((workflow.step4?.modules || []) as any[]).map((m) => ({
          id: m.id,
          code: m.code || m.moduleCode,
          lastCreditEdit: m.lastCreditEdit,
        }))}
        refreshKey={(workflow as any).updatedAt}
        onChanged={onRefresh}
      />

      {!hasStep4Data && !isCurrentlyGenerating ? (
        // Generation Form
        <div className="space-y-6">
          <ModuleBlueprintPanel
            workflowId={workflow._id}
            saved={(workflow.step4 as any)?.moduleBlueprint}
            savedSource={(workflow.step4 as any)?.blueprintSource}
            creditFramework={(workflow.step1 as any)?.creditFramework}
            onSaved={onRefresh}
            disabled={isCurrentlyGenerating}
          />

          {/* About This Step */}
          <div className="bg-gradient-to-br from-green-500/10 to-emerald-500/10 border border-green-500/30 rounded-xl p-5">
            <h3 className="text-green-400 font-semibold mb-3 flex items-center gap-2">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 6h16M4 10h16M4 14h16M4 18h16"
                />
              </svg>
              Step 4: Course Framework & Module Learning Outcomes
            </h3>
            <p className="text-sm text-teal-700 mb-4">
              The AI will organize your program into{' '}
              <strong className="text-green-300">6-8 modules</strong> with clear sequencing, precise
              hours allocation, and specific Module Learning Outcomes (MLOs) that build toward your
              Program Learning Outcomes.
            </p>

            {/* Key Points */}
            <div className="grid md:grid-cols-2 gap-4 text-sm">
              <div className="bg-white rounded-lg p-3">
                <p className="text-teal-600 font-medium mb-2">Module Count</p>
                <p className="text-teal-800">6-8 modules using 15-hour guideline</p>
                <p className="text-xs text-teal-500 mt-1">Hours are distributed proportionally</p>
              </div>
              <div className="bg-white rounded-lg p-3">
                <p className="text-teal-600 font-medium mb-2">Hours Breakdown</p>
                <p className="text-teal-800">
                  {contactPercent}% Contact / {100 - contactPercent}% Independent
                </p>
                <p className="text-xs text-teal-500 mt-1">Based on your Step 1 settings</p>
              </div>
              <div className="bg-white rounded-lg p-3">
                <p className="text-teal-600 font-medium mb-2">Progressive Complexity</p>
                <ul className="text-xs text-teal-600 space-y-1">
                  <li>
                    <span className="text-amber-400">Early (1-2):</span> ≥60% Understand/Apply
                  </li>
                  <li>
                    <span className="text-cyan-400">Middle (3-5):</span> Apply/Analyze focus
                  </li>
                  <li>
                    <span className="text-purple-400">Late (6-8):</span> ≥30%
                    Analyze/Evaluate/Create
                  </li>
                </ul>
              </div>
              <div className="bg-white rounded-lg p-3">
                <p className="text-teal-600 font-medium mb-2">Hours Integrity</p>
                <p className="text-teal-800">Σ module hours = program hours</p>
                <p className="text-xs text-red-400 mt-1">No tolerance - must match exactly</p>
              </div>
            </div>
          </div>

          {/* Program Summary from previous steps */}
          <div className="bg-teal-50/50 rounded-lg p-4 border border-teal-200">
            <h4 className="text-sm font-medium text-teal-600 mb-3">From Previous Steps</h4>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div>
                <p className="text-2xl font-bold text-teal-800">
                  {/* Step 1 keeps the hours in creditFramework. The two fields read here before
                      never exist, so every programme showed the 120 fallback (Logan Pacey: 120
                      hours for a 600-hour programme). */}
                  {workflow.step1?.creditFramework?.totalHours ||
                    workflow.step4?.totalProgramHours ||
                    totalModuleHours ||
                    '—'}
                  h
                </p>
                <p className="text-xs text-teal-500">Total Program Hours</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-emerald-400">
                  {workflow.step3?.outcomes?.length || 0}
                </p>
                <p className="text-xs text-teal-500">PLOs to Address</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-cyan-400">
                  {(workflow.step1 as any)?.deliveryMode || 'Hybrid'}
                </p>
                <p className="text-xs text-teal-500">Delivery Mode</p>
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
            disabled={submitStep4.isPending}
            className="w-full py-4 bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-400 hover:to-emerald-500 text-teal-800 font-medium rounded-lg transition-all disabled:opacity-50"
          >
            {submitStep4.isPending ? (
              <span className="flex items-center justify-center gap-2">
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                Generating Course Framework...
              </span>
            ) : (
              'Generate Course Framework & MLOs'
            )}
          </button>
        </div>
      ) : (
        // Display Generated Framework
        <div className="space-y-6">
          {/* Summary Stats */}
          <div className="grid grid-cols-5 gap-4">
            <div className="bg-white rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-teal-800">
                {workflow.step4?.modules?.length || 0}
              </p>
              <p className="text-xs text-teal-500 mt-1">Modules</p>
            </div>
            <div className="bg-white rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-cyan-400">{totalModuleHours}h</p>
              <p className="text-xs text-teal-500 mt-1">Total Hours</p>
            </div>
            <div className="bg-white rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-emerald-400">{totalModuleContactHours}h</p>
              <p className="text-xs text-teal-500 mt-1">Contact Hours</p>
            </div>
            <div className="bg-white rounded-xl p-4 border border-teal-200 text-center">
              <p className="text-3xl font-bold text-purple-400">{totalMLOs}</p>
              <p className="text-xs text-teal-500 mt-1">Total MLOs</p>
            </div>
            <div className="bg-white rounded-xl p-4 border border-teal-200 text-center">
              <p
                className={`text-3xl font-bold ${workflow.step4?.hoursIntegrity ? 'text-emerald-400' : 'text-red-400'}`}
              >
                {workflow.step4?.hoursIntegrity ? '✓' : '✗'}
              </p>
              <p className="text-xs text-teal-500 mt-1">Hours Integrity</p>
            </div>
          </div>

          {/* Hours Integrity Warning */}
          {hoursBlockApproval && (
            <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4">
              <p className="text-red-400 font-medium">⚠ Hours Integrity Failed</p>
              <p className="text-sm text-teal-600 mt-1">
                Module hours ({totalModuleHours}h) do not match program hours (
                {workflow.step4?.totalProgramHours}h). Approval is blocked until this is resolved.
              </p>
            </div>
          )}
          {creditConfirmed && !workflow.step4?.hoursIntegrity && (
            <div className="bg-amber-50 border border-amber-300 rounded-lg p-4">
              <p className="text-amber-900 font-medium">
                Module hours differ from the programme total
              </p>
              <p className="text-sm text-amber-800 mt-1">
                Module hours ({totalModuleHours}h) and programme hours (
                {workflow.step4?.totalProgramHours}h) differ. This is a warning, not a block: see
                Credits and study hours above to fix it or keep the values with a reason.
              </p>
            </div>
          )}

          {/* Validation Report */}
          {validation && (
            <div className="bg-teal-50/50 rounded-lg p-4 border border-teal-200">
              <h4 className="text-sm font-medium text-teal-600 mb-3">Validation Report</h4>
              <div className="grid grid-cols-3 md:grid-cols-5 gap-3 text-xs">
                {(
                  [
                    ['hoursMatch', 'Hours Match', 'fail'],
                    ['contactHoursMatch', 'Contact Hours', 'fail'],
                    ['allPLOsCovered', 'PLO Coverage', 'warn'],
                    ['progressionValid', 'Prerequisite Order', 'warn'],
                    ['levelsAssigned', 'Levels Set', 'fail'],
                    ['levelsNonDecreasing', 'Levels Rise', 'fail'],
                    ['capstoneAtTopLevel', 'Capstone Level', 'fail'],
                    ['bloomRising', 'Bloom Rises', 'fail'],
                    ['noCircularDeps', 'No Circular Deps', 'fail'],
                    ['minMLOsPerModule', 'Min MLOs', 'warn'],
                    ['essentialCompetenciesTaught', 'Essential KSCs', 'warn'],
                  ] as const
                ).map(([key, label, failure]) => {
                  // true passed, false failed, null not checked (nothing to check against).
                  const value = validation[key] as boolean | null | undefined;
                  const unchecked = value === null || value === undefined;
                  const style = unchecked
                    ? 'text-slate-400'
                    : value
                      ? 'text-emerald-400'
                      : failure === 'fail'
                        ? 'text-red-400'
                        : 'text-amber-400';
                  const mark = unchecked ? '—' : value ? '✓' : failure === 'fail' ? '✗' : '⚠';
                  return (
                    <div
                      key={key}
                      className={`flex items-center gap-1 ${style}`}
                      title={
                        unchecked
                          ? 'Not checked: there is nothing to check this against'
                          : undefined
                      }
                    >
                      {mark} {label}
                      {unchecked ? ' (not checked)' : ''}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Modules List */}
          <div>
            <h3 className="text-lg font-semibold text-teal-800 mb-4">
              Modules ({workflow.step4?.modules?.length || 0})
            </h3>
            {/* A defaulted level is never silent (Logan Pacey, 12 November 2026). Each module's
                level can still be edited below. */}
            {workflow.step4?.programmeLevel?.note && (
              <p
                role="status"
                className="mb-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2"
              >
                {workflow.step4.programmeLevel.note}. Confirm it in Step 1, or edit a module's level
                below.
              </p>
            )}
            <div className="space-y-4">
              {workflow.step4?.modules?.map((module, moduleIndex) => (
                <ModuleCard
                  key={module.id}
                  module={module}
                  levelInfo={workflow.step4?.moduleLevels?.[moduleIndex]}
                  fastMoving={(workflow.step4?.fastMovingModuleIds || []).includes(module.id)}
                  workflowId={workflow._id}
                  totalProgramHours={workflow.step4?.totalProgramHours || totalModuleHours}
                  contactPercent={contactPercent}
                  onEdit={onOpenCanvas}
                  onEditModule={handleEditModule}
                  onEditMlo={handleEditMlo}
                  onAddMloManual={handleAddMloManual}
                  onSuggestMlo={handleSuggestMlo}
                  isSuggestingMlo={suggestingMloModuleId === module.id}
                  onAddActivity={handleAddActivity}
                  onEditActivity={handleEditActivity}
                  onDeleteActivity={handleDeleteActivity}
                  onReorderActivity={handleReorderActivity}
                />
              ))}
            </div>
          </div>

          {/* The structure panel and module-count control belong here too, not
              only on the empty-state form. Once a framework exists the form is
              never shown again, so an author who wanted to upload their approved
              structure or change the module count had no way to reach either —
              the only visible control was "Export", which downloads. */}
          <div className="pt-6 border-t border-teal-200">
            <ModuleBlueprintPanel
              workflowId={workflow._id}
              saved={(workflow.step4 as any)?.moduleBlueprint}
              savedSource={(workflow.step4 as any)?.blueprintSource}
              creditFramework={(workflow.step1 as any)?.creditFramework}
              onSaved={onRefresh}
              disabled={isCurrentlyGenerating}
            />
            <ModuleCountControl
              workflowId={workflow._id}
              currentCount={workflow.step4?.modules?.length ?? 0}
              creditFramework={(workflow.step1 as any)?.creditFramework}
              hasBlueprint={!!(workflow.step4 as any)?.moduleBlueprint?.length}
              onSaved={onRefresh}
              disabled={isCurrentlyGenerating}
            />
          </div>

          {/* Errors sit beside the buttons that cause them: above the module list, a refused
              approval ("At least 6 modules are required") was off-screen and seen only in the
              browser console (Logan's test run, 28 October 2026). */}
          {error && (
            <div
              role="alert"
              className="bg-red-500/10 border border-red-500/30 rounded-lg p-4 mt-6"
            >
              <p className="text-red-600">{error}</p>
            </div>
          )}

          {/* The refused approval and the reason box. The state was set and the panel imported,
              but it was never shown, so a refused Step 4 looked like a dead button (audit of
              21 December 2026). */}
          {overrideIssues && (
            <ApprovalOverridePanel
              stepNumber={4}
              issues={overrideIssues}
              busy={approveStep4.isPending}
              onApprove={(reason) => handleApprove(reason)}
              onCancel={() => setOverrideIssues(null)}
            />
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-between pt-6 border-t border-teal-200">
            <div className="flex items-center gap-3">
              <button
                onClick={handleGenerate}
                disabled={submitStep4.isPending}
                className="px-4 py-2 text-teal-600 hover:text-teal-700 transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {submitStep4.isPending ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
                    Regenerating…
                  </>
                ) : (
                  'Regenerate'
                )}
              </button>
              {/* Inline Version-history so manual edits can be restored
                  even if the user already clicked Regenerate. */}
              <StepVersionHistory workflowId={workflow._id} stepNumber={4} onRestored={onRefresh} />
            </div>
            <div className="flex gap-3">
              {!isApproved && (
                <button
                  onClick={() => handleApprove()}
                  disabled={approveStep4.isPending || hoursBlockApproval}
                  className="px-6 py-2.5 bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500 text-teal-800 font-medium rounded-lg transition-all disabled:opacity-50"
                >
                  {approveStep4.isPending ? 'Approving...' : 'Approve & Continue →'}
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
              {!!workflow.step4 && (
                <StepDownloadButton
                  workflowId={workflow._id}
                  stepNumber={4}
                  programName={workflow.projectName || workflow.step1?.programTitle || ''}
                />
              )}
              {!!workflow.step4 && (
                <CourseSpecificationDownload
                  workflowId={workflow._id}
                  programName={workflow.projectName || workflow.step1?.programTitle || 'course'}
                />
              )}
              {!!workflow.step4 && (
                <CurriculumReimportButton workflowId={workflow._id} onApplied={() => onRefresh()} />
              )}
            </div>
          </div>

          {hoursBlockApproval && !isApproved && (
            <p className="text-xs text-red-400 text-center">
              Hours integrity must be valid before approval. Module hours must exactly match program
              hours.
            </p>
          )}
        </div>
      )}

      {/* Module Edit Modal */}
      {editingModule && (
        <ModuleEditModal
          module={editingModule}
          onSave={handleSaveModule}
          onCancel={handleCancelModuleEdit}
          isSaving={isSavingEdit}
        />
      )}

      {/* MLO Edit Modal */}
      {editingMlo && (
        <MLOEditModal
          mlo={editingMlo}
          moduleCode={editingMloModuleCode}
          availablePLOs={workflow.step3?.outcomes || []}
          isNew={editingMloIsNew}
          onSave={handleSaveMlo}
          onCancel={handleCancelMloEdit}
          isSaving={isSavingEdit}
        />
      )}

      {/* Activity Edit Modal */}
      {activityEdit && (
        <ActivityEditModal
          initialValue={activityEdit.initialValue}
          kind={activityEdit.kind}
          moduleCode={activityEdit.moduleCode}
          onSave={handleSaveActivity}
          onCancel={() => setActivityEdit(null)}
          isSaving={isSavingActivity}
        />
      )}

      {/* Activity save toast */}
      {activityToast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-6 right-6 z-[60] px-4 py-3 rounded-lg shadow-lg border text-sm font-medium ${
            activityToast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {activityToast.text}
        </div>
      )}
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckSquare,
  Copy,
  FileCode2,
  GitBranch,
  GripVertical,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Search,
  SkipForward,
  SlidersHorizontal,
  Square,
  Trash2,
} from 'lucide-react';
import type { ApiRequest, ChainStepDefinition, Collection } from '../../types/api';
import { hasActiveStepCondition, hasActiveStepRetry } from '../../lib/chainControlFlow';
import { isSensitiveVariableName } from '../../lib/chainExtractor';
import {
  applyChainStepOverride,
  collectStepReferencedVariables,
  hasActiveChainStepOverride,
  resolveLiveChainStepRequest,
} from '../../lib/chainOverrides';
import { makeChainStepId, reorderChainSteps } from '../../lib/perfLaunch';
import { flattenCollectionRequests } from '../../lib/requestDiff';
import { MethodBadge } from '../MethodBadge';

interface ChainStepPipelinePanelProps {
  steps: ChainStepDefinition[];
  selectedStepId: string | null;
  collections: Collection[];
  openRequestDrafts?: ApiRequest[];
  isRunning?: boolean;
  hasSnapshotForStep?: (stepId: string) => boolean;
  onSelectStep: (stepId: string | null) => void;
  onChangeSteps: (next: ChainStepDefinition[]) => void;
  onRunUpToStep?: (stepId: string) => void;
  onRunFromStep?: (stepId: string) => void;
}

export const ChainStepPipelinePanel: React.FC<ChainStepPipelinePanelProps> = ({
  steps,
  selectedStepId,
  collections,
  openRequestDrafts,
  isRunning = false,
  hasSnapshotForStep,
  onSelectStep,
  onChangeSteps,
  onRunUpToStep,
  onRunFromStep,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [draggedStepId, setDraggedStepId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ stepId: string; position: 'before' | 'after' } | null>(null);

  const catalog = useMemo(() => {
    const entries: Array<{
      collectionId: string;
      collectionName: string;
      itemId: string;
      name: string;
      method: ApiRequest['method'];
      path: string;
    }> = [];
    for (const col of collections || []) {
      if (col.isPartial) continue;
      for (const req of flattenCollectionRequests(col.items || [])) {
        entries.push({
          collectionId: col.id,
          collectionName: col.name,
          itemId: req.id,
          name: req.name,
          method: req.request.method,
          path: req.path,
        });
      }
    }
    return entries;
  }, [collections]);

  const filteredCatalog = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter((entry) =>
      `${entry.collectionName} ${entry.path} ${entry.name} ${entry.method}`.toLowerCase().includes(q)
    );
  }, [catalog, pickerQuery]);

  // Compute live resolution + variable flow across steps
  const stepMetaList = useMemo(() => {
    const upstreamVars = new Set<string>();
    return (steps || []).map((step) => {
      const live = resolveLiveChainStepRequest(step, collections, openRequestDrafts);
      const effectiveReq = live.found && live.request ? applyChainStepOverride(live.request, step.override) : null;
      const referenced = effectiveReq ? collectStepReferencedVariables(effectiveReq) : [];
      const consumedFromUpstream = referenced.filter((v) => upstreamVars.has(v));
      const produced = (step.extractors || [])
        .filter((e) => e.enabled && e.targetVar.trim())
        .map((e) => ({
          key: e.targetVar.trim(),
          isSecret: Boolean(e.isSecret || isSensitiveVariableName(e.targetVar)),
        }));
      if (step.enabled) {
        for (const p of produced) upstreamVars.add(p.key);
      }
      const hasScripts = Boolean(
        live.request?.preRequestScript?.trim() || live.request?.postResponseScript?.trim()
      );
      return {
        step,
        live,
        consumedFromUpstream,
        produced,
        hasScripts,
        hasOverride: hasActiveChainStepOverride(step.override),
      };
    });
  }, [steps, collections, openRequestDrafts]);

  const enabledCount = steps.filter((s) => s.enabled).length;

  const handleAddStep = (entry: (typeof catalog)[number]) => {
    const newStep: ChainStepDefinition = {
      stepId: makeChainStepId(),
      enabled: true,
      collectionId: entry.collectionId,
      itemId: entry.itemId,
      fallbackName: entry.name,
      fallbackMethod: entry.method,
      fallbackPath: `${entry.collectionName} / ${entry.path}`,
      onError: 'stop',
      extractors: [],
    };
    onChangeSteps([...steps, newStep]);
    onSelectStep(newStep.stepId);
    setPickerOpen(false);
    setPickerQuery('');
  };

  const handleDuplicateStep = (step: ChainStepDefinition) => {
    const idx = steps.findIndex((s) => s.stepId === step.stepId);
    const clone: ChainStepDefinition = {
      ...step,
      stepId: makeChainStepId(),
      extractors: (step.extractors || []).map((e) => ({
        ...e,
        id: `ext_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      })),
      ...(step.override ? { override: { ...step.override } } : {}),
      ...(step.condition
        ? {
            condition: {
              ...step.condition,
              rules: (step.condition.rules || []).map((r) => ({
                ...r,
                id: `cond_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              })),
            },
          }
        : {}),
      ...(step.retry
        ? {
            retry: {
              ...step.retry,
              ...(step.retry.pollUntil ? { pollUntil: { ...step.retry.pollUntil } } : {}),
              ...(step.retry.failIf ? { failIf: { ...step.retry.failIf } } : {}),
            },
          }
        : {}),
    };
    const next = [...steps];
    next.splice(idx + 1, 0, clone);
    onChangeSteps(next);
    onSelectStep(clone.stepId);
  };

  const handleDeleteStep = (stepId: string) => {
    const next = steps.filter((s) => s.stepId !== stepId);
    onChangeSteps(next);
    if (selectedStepId === stepId) {
      onSelectStep(next[0]?.stepId || null);
    }
  };

  const handleToggleStep = (stepId: string) => {
    onChangeSteps(steps.map((s) => (s.stepId === stepId ? { ...s, enabled: !s.enabled } : s)));
  };

  const handleMoveStep = (stepId: string, dir: -1 | 1) => {
    const idx = steps.findIndex((s) => s.stepId === stepId);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= steps.length) return;
    const next = [...steps];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    onChangeSteps(next);
  };

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2.5">
        <div>
          <div className="text-xs font-semibold text-tx-primary">
            Chain Pipeline ({enabledCount}/{steps.length} enabled)
          </div>
          <div className="text-[10px] text-tx-muted">
            Click a step to configure extractors &amp; overrides. Drag to reorder.
          </div>
        </div>
        <button
          type="button"
          onClick={() => setPickerOpen((prev) => !prev)}
          className="inline-flex h-7 items-center gap-1 rounded-lg bg-violet-600 px-2.5 text-[11px] font-semibold text-white hover:bg-violet-500 transition shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Step</span>
        </button>
      </div>

      {/* Cross-Collection Request Picker */}
      {pickerOpen && (
        <div className="mb-3 rounded-xl border border-violet-500/35 bg-card p-2.5 shadow-sm">
          <div className="relative mb-2 flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-tx-muted" />
            <input
              type="text"
              autoFocus
              value={pickerQuery}
              onChange={(e) => setPickerQuery(e.target.value)}
              placeholder="Search requests across all collections..."
              className="h-8 w-full rounded-lg border border-line-strong bg-element pl-8 pr-2.5 text-xs text-tx-primary focus:border-violet-500 focus:outline-none"
            />
          </div>
          <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
            {filteredCatalog.length === 0 ? (
              <div className="py-4 text-center text-[11px] text-tx-muted">
                {catalog.length === 0
                  ? 'No requests available in loaded collections yet.'
                  : 'No matching requests found.'}
              </div>
            ) : (
              filteredCatalog.map((entry) => (
                <button
                  key={`${entry.collectionId}:${entry.itemId}`}
                  type="button"
                  onClick={() => handleAddStep(entry)}
                  className="flex w-full items-center gap-2 rounded-lg border border-transparent px-2 py-1.5 text-left text-xs hover:border-line hover:bg-hover transition"
                >
                  <MethodBadge method={entry.method} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-tx-primary">{entry.name}</div>
                    <div className="truncate text-[10px] text-tx-faint">
                      {entry.collectionName} / {entry.path}
                    </div>
                  </div>
                  <Plus className="h-3.5 w-3.5 shrink-0 text-violet-500" />
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Steps List */}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
        {stepMetaList.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line-strong bg-card/50 px-4 py-10 text-center">
            <p className="text-xs font-semibold text-tx-secondary">No steps in this chain yet</p>
            <p className="mt-1 text-[11px] text-tx-muted">
              Click <strong>+ Add Step</strong> to compose requests from any collection or folder.
            </p>
          </div>
        ) : (
          stepMetaList.map(({ step, live, consumedFromUpstream, produced, hasScripts, hasOverride }, idx) => {
            const isSelected = selectedStepId === step.stepId;
            const isBeingDragged = draggedStepId === step.stepId;
            const dropPos = dropTarget?.stepId === step.stepId ? dropTarget.position : null;
            const hasSnap = hasSnapshotForStep?.(step.stepId) ?? false;

            return (
              <React.Fragment key={step.stepId}>
                <div
                  draggable
                  onClick={() => onSelectStep(step.stepId)}
                  onDragStart={(e) => {
                    setDraggedStepId(step.stepId);
                    e.dataTransfer.effectAllowed = 'move';
                    try {
                      e.dataTransfer.setData('application/x-airrest-chain-step', step.stepId);
                    } catch {
                      // WebView fallback
                    }
                  }}
                  onDragEnd={() => {
                    setDraggedStepId(null);
                    setDropTarget(null);
                  }}
                  onDragOver={(e) => {
                    if (!draggedStepId || draggedStepId === step.stepId) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    const rect = e.currentTarget.getBoundingClientRect();
                    const position: 'before' | 'after' =
                      e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                    if (dropTarget?.stepId !== step.stepId || dropTarget.position !== position) {
                      setDropTarget({ stepId: step.stepId, position });
                    }
                  }}
                  onDrop={(e) => {
                    if (!draggedStepId || draggedStepId === step.stepId) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const position: 'before' | 'after' =
                      dropTarget?.stepId === step.stepId
                        ? dropTarget.position
                        : e.clientY < rect.top + rect.height / 2
                          ? 'before'
                          : 'after';
                    const reordered = reorderChainSteps(steps, draggedStepId, step.stepId, position);
                    if (reordered !== steps) onChangeSteps(reordered);
                    setDraggedStepId(null);
                    setDropTarget(null);
                  }}
                  className={`group relative cursor-pointer rounded-xl border p-2.5 text-xs transition select-none ${
                    isBeingDragged
                      ? 'border-violet-500/50 bg-element opacity-40'
                      : isSelected
                        ? 'border-violet-500 bg-violet-500/10 text-tx-primary shadow-xs'
                        : step.enabled
                          ? 'border-line bg-card text-tx-primary hover:border-line-strong'
                          : 'border-transparent bg-element/40 text-tx-muted opacity-70'
                  }`}
                >
                  {dropPos === 'before' && (
                    <div className="pointer-events-none absolute top-0 left-0 right-0 z-20 h-0.5 bg-violet-400" />
                  )}
                  {dropPos === 'after' && (
                    <div className="pointer-events-none absolute bottom-0 left-0 right-0 z-20 h-0.5 bg-violet-400" />
                  )}

                  <div className="flex items-center gap-1.5">
                    <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-tx-faint opacity-60 group-hover:opacity-100" />
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-violet-500/15 font-mono text-[10px] font-bold text-violet-600 dark:text-violet-300">
                      {idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleStep(step.stepId);
                      }}
                      className="shrink-0 text-violet-500 hover:text-violet-400"
                      title={step.enabled ? 'Disable step' : 'Enable step'}
                    >
                      {step.enabled ? (
                        <CheckSquare className="h-3.5 w-3.5" />
                      ) : (
                        <Square className="h-3.5 w-3.5 text-tx-faint" />
                      )}
                    </button>
                    <MethodBadge method={live.request?.method || step.fallbackMethod} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold" title={live.livePath}>
                        {live.liveName}
                      </div>
                      <div className="truncate text-[10px] text-tx-faint">{live.livePath}</div>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5 opacity-60 group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveStep(step.stepId, -1);
                        }}
                        className="rounded p-0.5 text-tx-muted hover:bg-hover hover:text-tx-primary"
                        title="Move up"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveStep(step.stepId, 1);
                        }}
                        className="rounded p-0.5 text-tx-muted hover:bg-hover hover:text-tx-primary"
                        title="Move down"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDuplicateStep(step);
                        }}
                        className="rounded p-0.5 text-tx-muted hover:bg-hover hover:text-tx-primary"
                        title="Duplicate step"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteStep(step.stepId);
                        }}
                        className="rounded p-0.5 text-tx-muted hover:bg-hover hover:text-rose-500"
                        title="Remove step"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {/* Badges Row */}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-6">
                    {!live.found && (
                      <span
                        className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-300"
                        title={live.missingReason}
                      >
                        <AlertTriangle className="h-2.5 w-2.5" />
                        Source deleted
                      </span>
                    )}
                    {hasScripts && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-600 dark:text-sky-300">
                        <FileCode2 className="h-2.5 w-2.5" />
                        JS
                      </span>
                    )}
                    {hasOverride && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                        <SlidersHorizontal className="h-2.5 w-2.5" />
                        Override
                      </span>
                    )}
                    {step.expectedStatus && (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                        HTTP {step.expectedStatus}
                      </span>
                    )}
                    {hasActiveStepCondition(step.condition) && step.condition && (
                      <span
                        className="inline-flex items-center gap-0.5 rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 dark:text-indigo-300"
                        title={`Conditional (${step.condition.mode === 'skip_if' ? 'Skip If' : 'Run If'} ${step.condition.combinator.toUpperCase()} • ${step.condition.onNotRun === 'stop_cleanly' ? 'Early Exit' : 'Skip & Continue'})`}
                      >
                        <GitBranch className="h-2.5 w-2.5" />
                        <span>
                          {step.condition.mode === 'skip_if' ? 'SKIP IF' : 'IF'}
                          {step.condition.onNotRun === 'stop_cleanly' ? ' • Exit' : ''}
                        </span>
                      </span>
                    )}
                    {hasActiveStepRetry(step.retry) && step.retry && (
                      <span
                        className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300"
                        title={
                          step.retry.mode === 'poll_until'
                            ? `Poll up to ${step.retry.maxAttempts} attempts (${step.retry.backoff} ${step.retry.intervalMs}ms)`
                            : `Retry on error up to ${step.retry.maxAttempts} attempts (${step.retry.backoff} ${step.retry.intervalMs}ms)`
                        }
                      >
                        <RefreshCw className="h-2.5 w-2.5" />
                        <span>
                          {step.retry.mode === 'poll_until' ? 'Poll' : 'Retry'} {step.retry.maxAttempts}x
                        </span>
                      </span>
                    )}
                    {step.onError === 'continue' && (
                      <span className="rounded bg-element px-1.5 py-0.5 text-[10px] text-tx-muted">
                        Continue on error
                      </span>
                    )}
                    {consumedFromUpstream.map((v) => (
                      <span
                        key={`in-${v}`}
                        className="rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] text-sky-700 dark:text-sky-300"
                        title={`Consumes {{${v}}} extracted by an earlier step`}
                      >
                        uses {'{{'}
                        {v}
                        {'}}'}
                      </span>
                    ))}
                  </div>

                  {/* Quick Partial-Run Actions */}
                  {step.enabled && (onRunUpToStep || onRunFromStep) && (
                    <div className="mt-2 flex items-center gap-1.5 pl-6 opacity-80 group-hover:opacity-100">
                      {onRunUpToStep && (
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRunUpToStep(step.stepId);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-line bg-element px-1.5 py-0.5 text-[10px] font-medium text-tx-secondary hover:border-violet-500/50 hover:text-violet-600 dark:hover:text-violet-300 disabled:opacity-40 transition"
                          title="Run steps 1 through this step"
                        >
                          <Play className="h-2.5 w-2.5" />
                          <span>Run up to here</span>
                        </button>
                      )}
                      {onRunFromStep && idx > 0 && (
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRunFromStep(step.stepId);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-line bg-element px-1.5 py-0.5 text-[10px] font-medium text-tx-secondary hover:border-violet-500/50 hover:text-violet-600 dark:hover:text-violet-300 disabled:opacity-40 transition"
                          title={
                            hasSnap
                              ? 'Run from this step onward using cached variables from last session run'
                              : 'Run from this step onward (no prior session snapshot; uses active environment & initial chain vars)'
                          }
                        >
                          <SkipForward className="h-2.5 w-2.5" />
                          <span>Run from here{hasSnap ? ' • cached vars' : ''}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Flow Connector Showing Extracted Variables */}
                {idx < stepMetaList.length - 1 && (
                  <div className="flex items-center gap-1.5 pl-6 py-0.5">
                    <div className="h-4 w-0.5 bg-violet-500/35" />
                    {produced.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1">
                        <ArrowRight className="h-3 w-3 text-violet-500" />
                        {produced.map((p) => (
                          <span
                            key={`out-${step.stepId}-${p.key}`}
                            className="inline-flex items-center gap-0.5 rounded-full border border-violet-500/35 bg-violet-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-violet-700 dark:text-violet-300"
                          >
                            {p.isSecret && <Lock className="h-2.5 w-2.5 text-amber-500" />}
                            <span>
                              {'{{'}
                              {p.key}
                              {'}}'}
                            </span>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-[10px] text-tx-faint">next step</span>
                    )}
                  </div>
                )}
              </React.Fragment>
            );
          })
        )}
      </div>
    </div>
  );
};

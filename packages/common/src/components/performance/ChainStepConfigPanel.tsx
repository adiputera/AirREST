import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  GitBranch,
  Info,
  Lock,
  Plus,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AuthConfig,
  BodyType,
  ChainConditionOperator,
  ChainConditionRule,
  ChainExtractorSource,
  ChainResponseMatchRule,
  ChainRetryBackoffStrategy,
  ChainRetryMode,
  ChainStepConditionConfig,
  ChainedRunnerConfig,
  ChainStepDefinition,
  ChainStepOverride,
  ChainStepRetryConfig,
  ChainVariableExtractor,
  KeyValuePair,
  PerformanceDataFileMeta,
} from '../../types/api';
import { hasActiveStepCondition, hasActiveStepRetry } from '../../lib/chainControlFlow';
import { isSensitiveVariableName } from '../../lib/chainExtractor';
import { hasActiveChainStepOverride } from '../../lib/chainOverrides';
import { getPlatformPerformanceLimits } from '../../lib/loadProfileMath';
import { NumericIntegerInput } from './NumericIntegerInput';

export interface ChainConditionVariableOption {
  name: string;
  source: 'extractor' | 'data_file' | 'chain_initial' | 'environment';
  sourceLabel: string;
  isSecret?: boolean;
}

interface ChainStepConfigPanelProps {
  selectedStep: ChainStepDefinition | null;
  selectedStepLiveName?: string;
  config: ChainedRunnerConfig;
  dataFile?: PerformanceDataFileMeta;
  activeEnvironmentName?: string | null;
  availableConditionVariables?: ChainConditionVariableOption[];
  platformId: 'desktop' | 'extension' | 'android' | 'web';
  onUpdateStep: (stepId: string, updater: (prev: ChainStepDefinition) => ChainStepDefinition) => void;
  onChangeConfig: (next: ChainedRunnerConfig) => void;
  onValidationChange?: (error: string | null) => void;
}

const EXTRACTOR_SOURCES: Array<{ value: ChainExtractorSource; label: string; placeholder: string }> = [
  { value: 'body_json', label: 'JSON Path', placeholder: 'e.g. data.access_token or items[0].id' },
  { value: 'header', label: 'Response Header', placeholder: 'e.g. x-request-id or set-cookie' },
  { value: 'status', label: 'HTTP Status', placeholder: '(auto: status code)' },
  { value: 'regex', label: 'Regex', placeholder: 'e.g. "token":"([^"]+)"' },
];

const CONDITION_OPERATORS: Array<{ value: ChainConditionOperator; label: string; needsValue: boolean }> = [
  { value: 'equals', label: '== equals', needsValue: true },
  { value: 'not_equals', label: '!= not equals', needsValue: true },
  { value: 'contains', label: 'contains', needsValue: true },
  { value: 'not_contains', label: 'not contains', needsValue: true },
  { value: 'exists', label: 'exists (non-empty)', needsValue: false },
  { value: 'not_exists', label: 'not exists / empty', needsValue: false },
  { value: 'gt', label: '> greater than', needsValue: true },
  { value: 'gte', label: '>= at least', needsValue: true },
  { value: 'lt', label: '< less than', needsValue: true },
  { value: 'lte', label: '<= at most', needsValue: true },
  { value: 'matches_regex', label: 'matches regex', needsValue: true },
];

function createDefaultConditionConfig(): ChainStepConditionConfig {
  return {
    enabled: false,
    mode: 'run_if',
    combinator: 'all',
    onNotRun: 'skip_continue',
    rules: [],
  };
}

function createDefaultRetryConfig(): ChainStepRetryConfig {
  return {
    enabled: false,
    mode: 'on_error',
    maxAttempts: 3,
    intervalMs: 1000,
    backoff: 'fixed',
    maxIntervalMs: 30_000,
    pollUntil: {
      source: 'body_json',
      expression: 'status',
      operator: 'equals',
      expectedValue: 'COMPLETED',
    },
    failIf: {
      enabled: false,
      source: 'body_json',
      expression: 'status',
      operator: 'equals',
      expectedValue: 'FAILED',
    },
  };
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

const VARIABLE_SOURCE_BADGE_STYLES: Record<ChainConditionVariableOption['source'], string> = {
  extractor: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25',
  data_file: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25',
  chain_initial: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25',
  environment: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
};

const ConditionInfoButton: React.FC = () => {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const isOpen = hovered || pinned;

  useEffect(() => {
    if (!pinned) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPinned(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinned(false);
        setHovered(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [pinned]);

  return (
    <div
      ref={containerRef}
      className="relative inline-flex items-center"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setPinned((prev) => !prev);
        }}
        onFocus={() => setHovered(true)}
        onBlur={(e) => {
          if (!containerRef.current?.contains(e.relatedTarget as Node | null)) {
            setHovered(false);
          }
        }}
        aria-label="How step conditions and variables work"
        aria-expanded={isOpen}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-tx-muted hover:bg-indigo-500/15 hover:text-indigo-600 dark:hover:text-indigo-300 focus:outline-none focus:ring-1 focus:ring-indigo-500/50 transition"
      >
        <Info className="h-3.5 w-3.5" />
      </button>

      {isOpen && (
        <div
          role="tooltip"
          className="absolute left-0 top-full z-50 w-80 sm:w-96 pt-1.5"
        >
          <div className="space-y-2 rounded-lg border border-line-strong bg-surface p-3 text-[11px] leading-relaxed text-tx-secondary shadow-xl">
            <div className="font-semibold text-tx-primary">
              How Step Conditions &amp; Variables Work
            </div>
            <p className="text-tx-muted">
              Rules are evaluated <strong className="text-tx-primary">before</strong> this step runs to decide
              whether to execute it, skip it, or stop the chain cleanly.
            </p>

            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-tx-muted">
                Variable Sources (Priority Order)
              </div>
              <ol className="list-decimal space-y-0.5 pl-4 text-[11px]">
                <li>
                  <span className="font-semibold text-violet-600 dark:text-violet-300">Response Extractors</span>{' '}
                  from earlier steps in this chain
                </li>
                <li>
                  <span className="font-semibold text-tx-primary">Pre/Post JS Scripts</span> (
                  <code className="font-mono text-[10px]">pm.variables.set</code> /{' '}
                  <code className="font-mono text-[10px]">pm.environment.set</code>)
                </li>
                <li>
                  <span className="font-semibold text-sky-600 dark:text-sky-300">Data File</span> columns (CSV / JSON)
                </li>
                <li>
                  <span className="font-semibold text-amber-600 dark:text-amber-300">Chain Initial Variables</span>
                </li>
                <li>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-300">Active Environment</span>{' '}
                  variables
                </li>
              </ol>
            </div>

            <div className="rounded-md border border-line bg-element/70 p-2 font-mono text-[10px] text-tx-secondary space-y-0.5">
              <div className="font-sans text-[10px] font-semibold text-tx-primary">Example:</div>
              <div>Step 1 Extractor: data.status &rarr; orderStatus</div>
              <div>Step 2 Rule: Run if orderStatus == UNPAID</div>
            </div>

            <p className="text-[10px] text-tx-muted">
              Tip: Pick an available variable from the dropdown or type any custom script variable name.
              The <strong className="text-tx-primary">Expected Value</strong> field also supports{' '}
              <code className="font-mono">{'{{otherVar}}'}</code>.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

interface ConditionVariableComboboxProps {
  value: string;
  options: ChainConditionVariableOption[];
  onChange: (next: string) => void;
  className?: string;
}

const ConditionVariableCombobox: React.FC<ConditionVariableComboboxProps> = ({
  value,
  options,
  onChange,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const filteredOptions = useMemo(() => {
    const query = value.trim().toLowerCase().replace(/^\{\{|\}\}$/g, '').trim();
    if (showAll || !query) return options;
    const exactMatch = options.some((o) => o.name.toLowerCase() === query);
    if (exactMatch) return options;
    return options.filter(
      (o) => o.name.toLowerCase().includes(query) || o.sourceLabel.toLowerCase().includes(query)
    );
  }, [options, value, showAll]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [filteredOptions.length, open]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setShowAll(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  const handleSelect = (name: string) => {
    onChange(name);
    setOpen(false);
    setShowAll(false);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="flex h-7 items-center rounded border border-line-strong bg-card focus-within:border-indigo-500">
        <input
          ref={inputRef}
          type="text"
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setShowAll(false);
            setOpen(true);
            onChange(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              setShowAll(false);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (!open) {
                setOpen(true);
              } else if (filteredOptions.length > 0) {
                setHighlightedIndex((prev) => (prev + 1) % filteredOptions.length);
              }
            } else if (e.key === 'ArrowUp' && open && filteredOptions.length > 0) {
              e.preventDefault();
              setHighlightedIndex((prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length);
            } else if (e.key === 'Enter' && open && filteredOptions[highlightedIndex]) {
              e.preventDefault();
              handleSelect(filteredOptions[highlightedIndex].name);
            }
          }}
          placeholder={options.length > 0 ? 'Pick or type variable' : 'variable (e.g. orderStatus)'}
          className="h-full min-w-0 flex-1 bg-transparent px-2 font-mono text-[11px] text-tx-primary focus:outline-none"
        />
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={(e) => {
            e.preventDefault();
            if (open) {
              setOpen(false);
              setShowAll(false);
            } else {
              setShowAll(true);
              setOpen(true);
              inputRef.current?.focus();
            }
          }}
          title={
            options.length > 0
              ? `Choose from ${options.length} available variable${options.length === 1 ? '' : 's'}`
              : 'Show available variables'
          }
          className="flex h-full items-center px-1 text-tx-muted hover:text-tx-primary transition"
        >
          <ChevronDown className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {open && (
        <div className="absolute left-0 top-full z-40 mt-1 w-72 sm:w-80 overflow-hidden rounded-lg border border-line-strong bg-surface shadow-xl">
          {filteredOptions.length > 0 ? (
            <ul className="max-h-48 overflow-y-auto py-1">
              {filteredOptions.map((opt, idx) => (
                <li key={`${opt.source}:${opt.name}`}>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelect(opt.name);
                    }}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] transition ${
                      idx === highlightedIndex ? 'bg-hover text-tx-primary' : 'text-tx-secondary hover:bg-hover'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5 font-mono font-medium text-tx-primary">
                      {opt.isSecret && <Lock className="h-3 w-3 shrink-0 text-amber-500" />}
                      <span className="truncate">{opt.name}</span>
                    </span>
                    <span
                      className={`max-w-[52%] shrink-0 truncate rounded border px-1.5 py-0.5 text-[9px] font-semibold ${VARIABLE_SOURCE_BADGE_STYLES[opt.source]}`}
                      title={opt.sourceLabel}
                    >
                      {opt.sourceLabel}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-2.5 py-2 text-[11px] text-tx-muted">
              {options.length === 0 ? (
                <>
                  No variables detected for this step yet. Add a{' '}
                  <strong className="text-tx-primary">Response Extractor</strong> on an earlier step, set{' '}
                  <strong className="text-tx-primary">Chain Initial Variables</strong>, or type a custom variable name.
                </>
              ) : (
                <>
                  No match for <code className="font-mono text-tx-primary">{value.trim()}</code>. Keep typing to use a
                  custom variable (e.g. from <code className="font-mono">pm.variables.set</code>).
                </>
              )}
            </div>
          )}
          <div className="border-t border-line bg-element/60 px-2.5 py-1 text-[10px] text-tx-muted">
            Also accepts custom variables set by Pre/Post JS scripts.
          </div>
        </div>
      )}
    </div>
  );
};

export const ChainStepConfigPanel: React.FC<ChainStepConfigPanelProps> = ({
  selectedStep,
  selectedStepLiveName,
  config,
  dataFile,
  activeEnvironmentName,
  availableConditionVariables = [],
  platformId,
  onUpdateStep,
  onChangeConfig,
  onValidationChange,
}) => {
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [conditionOpen, setConditionOpen] = useState(false);
  const [retryOpen, setRetryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [iterationsError, setIterationsError] = useState<string | null>(null);
  const limits = getPlatformPerformanceLimits(platformId);

  const handleIterationsError = (err: string | null) => {
    setIterationsError(err);
    onValidationChange?.(err);
  };

  const stepCondition = selectedStep?.condition || createDefaultConditionConfig();
  const stepRetry = selectedStep?.retry || createDefaultRetryConfig();

  const updateStepCondition = (patch: Partial<ChainStepConditionConfig>) => {
    if (!selectedStep) return;
    onUpdateStep(selectedStep.stepId, (prev) => ({
      ...prev,
      condition: { ...(prev.condition || createDefaultConditionConfig()), ...patch },
    }));
  };

  const addConditionRule = () => {
    const newRule: ChainConditionRule = {
      id: makeId('cond'),
      variable: '',
      operator: 'equals',
      expectedValue: '',
    };
    updateStepCondition({ enabled: true, rules: [...(stepCondition.rules || []), newRule] });
  };

  const updateConditionRule = (ruleId: string, patch: Partial<ChainConditionRule>) => {
    updateStepCondition({
      rules: (stepCondition.rules || []).map((r) => (r.id === ruleId ? { ...r, ...patch } : r)),
    });
  };

  const removeConditionRule = (ruleId: string) => {
    updateStepCondition({
      rules: (stepCondition.rules || []).filter((r) => r.id !== ruleId),
    });
  };

  const updateStepRetry = (patch: Partial<ChainStepRetryConfig>) => {
    if (!selectedStep) return;
    onUpdateStep(selectedStep.stepId, (prev) => ({
      ...prev,
      retry: { ...(prev.retry || createDefaultRetryConfig()), ...patch },
    }));
  };

  const updatePollUntil = (patch: Partial<ChainResponseMatchRule>) => {
    updateStepRetry({
      pollUntil: {
        ...(stepRetry.pollUntil || createDefaultRetryConfig().pollUntil!),
        ...patch,
      },
    });
  };

  const updateFailIf = (patch: Partial<ChainResponseMatchRule & { enabled: boolean }>) => {
    updateStepRetry({
      failIf: {
        ...(stepRetry.failIf || createDefaultRetryConfig().failIf!),
        ...patch,
      },
    });
  };

  const handleAddExtractor = () => {
    if (!selectedStep) return;
    const newExt: ChainVariableExtractor = {
      id: makeId('ext'),
      enabled: true,
      source: 'body_json',
      expression: '',
      targetVar: '',
      required: true,
      isSecret: false,
      saveToEnvironment: false,
    };
    onUpdateStep(selectedStep.stepId, (prev) => ({
      ...prev,
      extractors: [...(prev.extractors || []), newExt],
    }));
  };

  const handleUpdateExtractor = (extId: string, patch: Partial<ChainVariableExtractor>) => {
    if (!selectedStep) return;
    onUpdateStep(selectedStep.stepId, (prev) => ({
      ...prev,
      extractors: (prev.extractors || []).map((e) => (e.id === extId ? { ...e, ...patch } : e)),
    }));
  };

  const handleDeleteExtractor = (extId: string) => {
    if (!selectedStep) return;
    onUpdateStep(selectedStep.stepId, (prev) => ({
      ...prev,
      extractors: (prev.extractors || []).filter((e) => e.id !== extId),
    }));
  };

  const updateStepOverride = (patch: Partial<ChainStepOverride>) => {
    if (!selectedStep) return;
    onUpdateStep(selectedStep.stepId, (prev) => {
      const merged: ChainStepOverride = { ...(prev.override || {}), ...patch };
      return {
        ...prev,
        override: hasActiveChainStepOverride(merged) ? merged : undefined,
      };
    });
  };

  const addOverrideKv = (field: 'headers' | 'params') => {
    if (!selectedStep) return;
    const current = selectedStep.override?.[field] || [];
    updateStepOverride({
      [field]: [...current, { id: makeId(field), key: '', value: '', enabled: true }],
    });
  };

  const updateOverrideKv = (field: 'headers' | 'params', rowId: string, patch: Partial<KeyValuePair>) => {
    if (!selectedStep) return;
    const current = selectedStep.override?.[field] || [];
    updateStepOverride({
      [field]: current.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
    });
  };

  const removeOverrideKv = (field: 'headers' | 'params', rowId: string) => {
    if (!selectedStep) return;
    const current = (selectedStep.override?.[field] || []).filter((r) => r.id !== rowId);
    updateStepOverride({
      [field]: current.length > 0 ? current : undefined,
    });
  };

  const initialVars = config.initialVariables || [];
  const addInitialVar = () => {
    onChangeConfig({
      ...config,
      initialVariables: [...initialVars, { id: makeId('iv'), key: '', value: '', enabled: true }],
    });
  };

  const updateInitialVar = (id: string, patch: Partial<KeyValuePair>) => {
    onChangeConfig({
      ...config,
      initialVariables: initialVars.map((v) => (v.id === id ? { ...v, ...patch } : v)),
    });
  };

  const removeInitialVar = (id: string) => {
    onChangeConfig({
      ...config,
      initialVariables: initialVars.filter((v) => v.id !== id),
    });
  };

  const hasOverrides = hasActiveChainStepOverride(selectedStep?.override);

  return (
    <div className="space-y-4">
      {/* Selected Step Inspector */}
      {selectedStep ? (
        <div className="space-y-3 rounded-xl border border-violet-500/30 bg-card p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-violet-600 dark:text-violet-300">
                Selected Step Configuration
              </div>
              <h3 className="truncate text-sm font-bold text-tx-primary">
                {selectedStepLiveName || selectedStep.fallbackName}
              </h3>
            </div>
            <button
              type="button"
              onClick={handleAddExtractor}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-violet-500/35 bg-violet-500/10 px-2.5 text-[11px] font-semibold text-violet-700 dark:text-violet-300 hover:bg-violet-500/20 transition"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Extractor</span>
            </button>
          </div>

          {/* Declarative Extractors */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-tx-primary">
                <Sparkles className="h-3.5 w-3.5 text-violet-500" />
                <span>Response Extractors ({selectedStep.extractors?.length || 0})</span>
              </span>
              <span className="text-[10px] text-tx-muted">
                Extracted values are available as <code className="font-mono">{'{{var}}'}</code> in downstream steps
              </span>
            </div>

            {!selectedStep.extractors?.length ? (
              <div className="rounded-lg border border-dashed border-line-strong bg-element/40 px-3 py-2.5 text-[11px] text-tx-muted">
                No extractors yet. Click <strong>+ Add Extractor</strong> (or run the step and use the{' '}
                <strong>One-Click JSON Path Picker</strong> in the response view).
              </div>
            ) : (
              <div className="space-y-2">
                {selectedStep.extractors.map((ext) => {
                  const srcMeta =
                    EXTRACTOR_SOURCES.find((s) => s.value === ext.source) || EXTRACTOR_SOURCES[0];
                  return (
                    <div
                      key={ext.id}
                      className="space-y-2 rounded-lg border border-line bg-element/40 p-2.5 text-xs"
                    >
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                        <div className="flex items-center gap-1.5 sm:col-span-3">
                          <input
                            type="checkbox"
                            checked={ext.enabled}
                            onChange={(e) => handleUpdateExtractor(ext.id, { enabled: e.target.checked })}
                            className="h-3.5 w-3.5 shrink-0 accent-violet-500"
                            title="Enable extractor"
                          />
                          <select
                            value={ext.source}
                            onChange={(e) =>
                              handleUpdateExtractor(ext.id, {
                                source: e.target.value as ChainExtractorSource,
                              })
                            }
                            className="h-7 min-w-0 flex-1 rounded-md border border-line-strong bg-card px-1.5 text-[11px] text-tx-primary focus:border-violet-500 focus:outline-none"
                          >
                            {EXTRACTOR_SOURCES.map((s) => (
                              <option key={s.value} value={s.value}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-5">
                          <input
                            type="text"
                            disabled={ext.source === 'status'}
                            value={ext.source === 'status' ? 'http.status' : ext.expression}
                            onChange={(e) => handleUpdateExtractor(ext.id, { expression: e.target.value })}
                            placeholder={srcMeta.placeholder}
                            className="h-7 w-full rounded-md border border-line-strong bg-card px-2 font-mono text-[11px] text-tx-primary disabled:opacity-60 focus:border-violet-500 focus:outline-none"
                          />
                        </div>

                        <div className="flex items-center gap-1 sm:col-span-4">
                          <div className="flex h-7 min-w-0 flex-1 items-center rounded-md border border-line-strong bg-card px-1.5">
                            <span className="font-mono text-[10px] text-tx-faint">{'{{'}</span>
                            <input
                              type="text"
                              value={ext.targetVar}
                              onChange={(e) => {
                                const nextVar = e.target.value;
                                handleUpdateExtractor(ext.id, {
                                  targetVar: nextVar,
                                  ...(isSensitiveVariableName(nextVar) ? { isSecret: true } : {}),
                                });
                              }}
                              placeholder="token"
                              className="min-w-0 flex-1 bg-transparent px-0.5 font-mono text-[11px] text-tx-primary focus:outline-none"
                            />
                            <span className="font-mono text-[10px] text-tx-faint">{'}}'}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteExtractor(ext.id)}
                            className="rounded p-1 text-tx-muted hover:bg-hover hover:text-rose-500"
                            title="Delete extractor"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 pl-5 text-[11px] text-tx-secondary">
                        <label className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={ext.required}
                            onChange={(e) => handleUpdateExtractor(ext.id, { required: e.target.checked })}
                            className="h-3.5 w-3.5 accent-violet-500"
                          />
                          <span>Required (fail if missing)</span>
                        </label>
                        <label className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={ext.isSecret}
                            onChange={(e) => handleUpdateExtractor(ext.id, { isSecret: e.target.checked })}
                            className="h-3.5 w-3.5 accent-violet-500"
                          />
                          <Lock className="h-3 w-3 text-amber-500" />
                          <span>Secret (mask in logs/export)</span>
                        </label>
                        <label className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(ext.saveToEnvironment)}
                            onChange={(e) =>
                              handleUpdateExtractor(ext.id, { saveToEnvironment: e.target.checked })
                            }
                            className="h-3.5 w-3.5 accent-violet-500"
                          />
                          <span>Save to Active Env</span>
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Step Validation & Error Handling */}
          <div className="grid grid-cols-1 gap-2.5 border-t border-line pt-3 sm:grid-cols-3 text-xs">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-tx-muted">Expected HTTP Status</label>
              <input
                type="text"
                value={selectedStep.expectedStatus || ''}
                onChange={(e) =>
                  onUpdateStep(selectedStep.stepId, (prev) => ({
                    ...prev,
                    expectedStatus: e.target.value || undefined,
                  }))
                }
                placeholder="e.g. 200 or 2xx"
                className="h-8 w-full rounded-lg border border-line-strong bg-element px-2 font-mono text-xs text-tx-primary focus:border-violet-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-tx-muted">On Step Error</label>
              <select
                value={selectedStep.onError || 'stop'}
                onChange={(e) =>
                  onUpdateStep(selectedStep.stepId, (prev) => ({
                    ...prev,
                    onError: e.target.value === 'continue' ? 'continue' : 'stop',
                  }))
                }
                className="h-8 w-full rounded-lg border border-line-strong bg-element px-2 text-xs text-tx-primary focus:border-violet-500 focus:outline-none"
              >
                <option value="stop">Stop chain (fail-fast)</option>
                <option value="continue">Continue to next step</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-tx-muted">Delay after step (ms)</label>
              <NumericIntegerInput
                key={`${selectedStep.stepId}-delayAfterMs`}
                value={selectedStep.delayAfterMs ?? 0}
                min={0}
                max={60000}
                emptyFallback={0}
                blurFallback={0}
                onCommit={(val) => {
                  onUpdateStep(selectedStep.stepId, (prev) => ({
                    ...prev,
                    delayAfterMs: val > 0 ? val : undefined,
                  }));
                }}
                className="h-8 w-full rounded-lg border border-line-strong bg-element px-2 font-mono text-xs text-tx-primary focus:border-violet-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Per-Step Input Overrides */}
          <div className="rounded-lg border border-line bg-element/30">
            <button
              type="button"
              onClick={() => setOverrideOpen((p) => !p)}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold text-tx-secondary hover:bg-hover rounded-lg transition"
            >
              <span className="flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5 text-amber-500" />
                <span>Per-Step Input Overrides</span>
                {hasOverrides && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                    Active
                  </span>
                )}
              </span>
              {overrideOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>

            {overrideOpen && (
              <div className="space-y-3 border-t border-line p-3 text-xs">
                <div className="flex items-center justify-between gap-2 text-[11px] text-tx-muted">
                  <span>Overrides apply only to this chain step; the original collection request is untouched.</span>
                  {hasOverrides && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateStep(selectedStep.stepId, (prev) => ({ ...prev, override: undefined }))
                      }
                      className="shrink-0 text-rose-500 hover:underline"
                    >
                      Clear all
                    </button>
                  )}
                </div>

                {/* URL Override */}
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-tx-muted">URL Override</label>
                  <input
                    type="text"
                    value={selectedStep.override?.url || ''}
                    onChange={(e) =>
                      updateStepOverride({ url: e.target.value.trim() ? e.target.value : undefined })
                    }
                    placeholder="Leave empty to inherit request URL (supports {{vars}})"
                    className="h-8 w-full rounded-md border border-line-strong bg-card px-2 font-mono text-[11px] text-tx-primary focus:border-violet-500 focus:outline-none"
                  />
                </div>

                {/* Auth Override */}
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-tx-muted">Auth Override</label>
                  <select
                    value={selectedStep.override?.auth ? selectedStep.override.auth.type : '__inherit__'}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === '__inherit__') {
                        updateStepOverride({ auth: undefined });
                      } else {
                        updateStepOverride({ auth: { type: v as AuthConfig['type'] } });
                      }
                    }}
                    className="h-8 w-full rounded-md border border-line-strong bg-card px-2 text-xs text-tx-primary focus:border-violet-500 focus:outline-none"
                  >
                    <option value="__inherit__">Inherit from source request</option>
                    <option value="none">No Auth</option>
                    <option value="bearer">Bearer Token</option>
                    <option value="apikey">API Key</option>
                    <option value="basic">Basic Auth</option>
                  </select>

                  {selectedStep.override?.auth?.type === 'bearer' && (
                    <input
                      type="text"
                      value={selectedStep.override.auth.bearerToken || ''}
                      onChange={(e) =>
                        updateStepOverride({
                          auth: { ...selectedStep.override!.auth!, bearerToken: e.target.value },
                        })
                      }
                      placeholder="e.g. {{token}}"
                      className="h-8 w-full rounded-md border border-line-strong bg-card px-2 font-mono text-[11px] text-tx-primary focus:border-violet-500 focus:outline-none"
                    />
                  )}
                  {selectedStep.override?.auth?.type === 'apikey' && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={selectedStep.override.auth.apiKeyKey || ''}
                        onChange={(e) =>
                          updateStepOverride({
                            auth: {
                              ...selectedStep.override!.auth!,
                              apiKeyKey: e.target.value,
                              apiKeyIn: selectedStep.override!.auth!.apiKeyIn || 'header',
                            },
                          })
                        }
                        placeholder="Header/Query Key (e.g. X-API-Key)"
                        className="h-8 rounded-md border border-line-strong bg-card px-2 font-mono text-[11px] text-tx-primary"
                      />
                      <input
                        type="text"
                        value={selectedStep.override.auth.apiKeyValue || ''}
                        onChange={(e) =>
                          updateStepOverride({
                            auth: {
                              ...selectedStep.override!.auth!,
                              apiKeyValue: e.target.value,
                              apiKeyIn: selectedStep.override!.auth!.apiKeyIn || 'header',
                            },
                          })
                        }
                        placeholder="Value (e.g. {{apiKey}})"
                        className="h-8 rounded-md border border-line-strong bg-card px-2 font-mono text-[11px] text-tx-primary"
                      />
                    </div>
                  )}
                  {selectedStep.override?.auth?.type === 'basic' && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={selectedStep.override.auth.basicUsername || ''}
                        onChange={(e) =>
                          updateStepOverride({
                            auth: { ...selectedStep.override!.auth!, basicUsername: e.target.value },
                          })
                        }
                        placeholder="Username"
                        className="h-8 rounded-md border border-line-strong bg-card px-2 font-mono text-[11px] text-tx-primary"
                      />
                      <input
                        type="text"
                        value={selectedStep.override.auth.basicPassword || ''}
                        onChange={(e) =>
                          updateStepOverride({
                            auth: { ...selectedStep.override!.auth!, basicPassword: e.target.value },
                          })
                        }
                        placeholder="Password"
                        className="h-8 rounded-md border border-line-strong bg-card px-2 font-mono text-[11px] text-tx-primary"
                      />
                    </div>
                  )}
                </div>

                {/* Headers Override */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-tx-muted">Header Overrides</span>
                    <button
                      type="button"
                      onClick={() => addOverrideKv('headers')}
                      className="inline-flex items-center gap-0.5 text-[11px] font-medium text-violet-600 dark:text-violet-300 hover:underline"
                    >
                      <Plus className="h-3 w-3" /> Add header
                    </button>
                  </div>
                  {(selectedStep.override?.headers || []).map((row) => (
                    <div key={row.id} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={row.enabled}
                        onChange={(e) => updateOverrideKv('headers', row.id, { enabled: e.target.checked })}
                        className="h-3.5 w-3.5 accent-violet-500"
                      />
                      <input
                        type="text"
                        value={row.key}
                        onChange={(e) => updateOverrideKv('headers', row.id, { key: e.target.value })}
                        placeholder="Header name"
                        className="h-7 w-1/3 rounded border border-line-strong bg-card px-2 font-mono text-[11px]"
                      />
                      <input
                        type="text"
                        value={row.value}
                        onChange={(e) => updateOverrideKv('headers', row.id, { value: e.target.value })}
                        placeholder="Value (e.g. Bearer {{token}})"
                        className="h-7 flex-1 rounded border border-line-strong bg-card px-2 font-mono text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={() => removeOverrideKv('headers', row.id)}
                        className="rounded p-1 text-tx-muted hover:text-rose-500"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Query Params Override */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-tx-muted">Query Param Overrides</span>
                    <button
                      type="button"
                      onClick={() => addOverrideKv('params')}
                      className="inline-flex items-center gap-0.5 text-[11px] font-medium text-violet-600 dark:text-violet-300 hover:underline"
                    >
                      <Plus className="h-3 w-3" /> Add param
                    </button>
                  </div>
                  {(selectedStep.override?.params || []).map((row) => (
                    <div key={row.id} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={row.enabled}
                        onChange={(e) => updateOverrideKv('params', row.id, { enabled: e.target.checked })}
                        className="h-3.5 w-3.5 accent-violet-500"
                      />
                      <input
                        type="text"
                        value={row.key}
                        onChange={(e) => updateOverrideKv('params', row.id, { key: e.target.value })}
                        placeholder="Param key"
                        className="h-7 w-1/3 rounded border border-line-strong bg-card px-2 font-mono text-[11px]"
                      />
                      <input
                        type="text"
                        value={row.value}
                        onChange={(e) => updateOverrideKv('params', row.id, { value: e.target.value })}
                        placeholder="Value (e.g. {{orderId}})"
                        className="h-7 flex-1 rounded border border-line-strong bg-card px-2 font-mono text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={() => removeOverrideKv('params', row.id)}
                        className="rounded p-1 text-tx-muted hover:text-rose-500"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Body Content Override */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-tx-muted">Body Override</span>
                    <select
                      value={selectedStep.override?.bodyType || '__inherit__'}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === '__inherit__') {
                          updateStepOverride({ bodyType: undefined, bodyContent: undefined });
                        } else {
                          updateStepOverride({
                            bodyType: v as BodyType,
                            bodyContent: selectedStep.override?.bodyContent ?? '',
                          });
                        }
                      }}
                      className="h-7 rounded border border-line-strong bg-card px-2 text-[11px]"
                    >
                      <option value="__inherit__">Inherit from source request</option>
                      <option value="json">JSON</option>
                      <option value="raw">Raw Text</option>
                      <option value="xml">XML</option>
                      <option value="none">None</option>
                    </select>
                  </div>
                  {selectedStep.override?.bodyType && selectedStep.override.bodyType !== 'none' && (
                    <textarea
                      rows={4}
                      value={selectedStep.override.bodyContent || ''}
                      onChange={(e) => updateStepOverride({ bodyContent: e.target.value })}
                      placeholder='{"orderId": "{{orderId}}"}'
                      className="w-full rounded-md border border-line-strong bg-card p-2 font-mono text-[11px] text-tx-primary focus:border-violet-500 focus:outline-none"
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Conditional Execution (Run If / Skip If) */}
          <div className="rounded-lg border border-line bg-element/30">
            <button
              type="button"
              onClick={() => setConditionOpen((p) => !p)}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold text-tx-secondary hover:bg-hover rounded-lg transition"
            >
              <span className="flex items-center gap-1.5">
                <GitBranch className="h-3.5 w-3.5 text-indigo-500" />
                <span>Conditional Execution (Run If / Skip If)</span>
                {hasActiveStepCondition(selectedStep.condition) && (
                  <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                    {stepCondition.mode === 'skip_if' ? 'Skip If' : 'Run If'}
                  </span>
                )}
              </span>
              {conditionOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>

            {conditionOpen && (
              <div className="space-y-3 border-t border-line p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor={`chain-step-cond-enable-${selectedStep.stepId}`}
                      className="font-medium text-tx-primary cursor-pointer"
                    >
                      Enable step condition
                    </label>
                    <ConditionInfoButton />
                  </div>
                  <input
                    id={`chain-step-cond-enable-${selectedStep.stepId}`}
                    type="checkbox"
                    checked={stepCondition.enabled}
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      updateStepCondition({
                        enabled,
                        ...(enabled && stepCondition.rules.length === 0
                          ? {
                              rules: [
                                { id: makeId('cond'), variable: '', operator: 'equals', expectedValue: '' },
                              ],
                            }
                          : {}),
                      });
                    }}
                    className="h-4 w-4 accent-indigo-500 cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">Condition Mode</label>
                    <select
                      value={stepCondition.mode}
                      onChange={(e) =>
                        updateStepCondition({ mode: e.target.value === 'skip_if' ? 'skip_if' : 'run_if' })
                      }
                      className="h-7 w-full rounded border border-line-strong bg-card px-2 text-[11px]"
                    >
                      <option value="run_if">Run step if</option>
                      <option value="skip_if">Skip step if</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">Match Rules</label>
                    <select
                      value={stepCondition.combinator}
                      onChange={(e) =>
                        updateStepCondition({ combinator: e.target.value === 'any' ? 'any' : 'all' })
                      }
                      className="h-7 w-full rounded border border-line-strong bg-card px-2 text-[11px]"
                    >
                      <option value="all">ALL rules (AND)</option>
                      <option value="any">ANY rule (OR)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">When Not Run</label>
                    <select
                      value={stepCondition.onNotRun}
                      onChange={(e) =>
                        updateStepCondition({
                          onNotRun: e.target.value === 'stop_cleanly' ? 'stop_cleanly' : 'skip_continue',
                        })
                      }
                      className="h-7 w-full rounded border border-line-strong bg-card px-2 text-[11px]"
                    >
                      <option value="skip_continue">Skip step &amp; continue</option>
                      <option value="stop_cleanly">Stop chain cleanly (Early Exit)</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-tx-muted">Rules</span>
                      {availableConditionVariables.length > 0 && (
                        <span className="rounded bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-300">
                          {availableConditionVariables.length} var
                          {availableConditionVariables.length === 1 ? '' : 's'} available
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={addConditionRule}
                      className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300 hover:underline"
                    >
                      <Plus className="h-3 w-3" /> Add Rule
                    </button>
                  </div>

                  {(stepCondition.rules || []).map((rule) => {
                    const opMeta =
                      CONDITION_OPERATORS.find((o) => o.value === rule.operator) || CONDITION_OPERATORS[0];
                    return (
                      <div key={rule.id} className="grid grid-cols-1 gap-1.5 sm:grid-cols-12 items-center">
                        <ConditionVariableCombobox
                          value={rule.variable}
                          options={availableConditionVariables}
                          onChange={(nextVar) => updateConditionRule(rule.id, { variable: nextVar })}
                          className="sm:col-span-4"
                        />
                        <select
                          value={rule.operator}
                          onChange={(e) =>
                            updateConditionRule(rule.id, {
                              operator: e.target.value as ChainConditionOperator,
                            })
                          }
                          className="h-7 rounded border border-line-strong bg-card px-1.5 text-[11px] sm:col-span-4"
                        >
                          {CONDITION_OPERATORS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        <div className="flex items-center gap-1 sm:col-span-4">
                          {opMeta.needsValue ? (
                            <input
                              type="text"
                              value={rule.expectedValue ?? ''}
                              onChange={(e) =>
                                updateConditionRule(rule.id, { expectedValue: e.target.value })
                              }
                              placeholder="value or {{var}}"
                              className="h-7 min-w-0 flex-1 rounded border border-line-strong bg-card px-2 font-mono text-[11px]"
                            />
                          ) : (
                            <span className="flex-1 text-[10px] italic text-tx-faint px-1">no value needed</span>
                          )}
                          <button
                            type="button"
                            onClick={() => removeConditionRule(rule.id)}
                            className="rounded p-1 text-tx-muted hover:text-rose-500"
                            title="Remove rule"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Retry & Polling */}
          <div className="rounded-lg border border-line bg-element/30">
            <button
              type="button"
              onClick={() => setRetryOpen((p) => !p)}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold text-tx-secondary hover:bg-hover rounded-lg transition"
            >
              <span className="flex items-center gap-1.5">
                <RefreshCw className="h-3.5 w-3.5 text-amber-500" />
                <span>Retry &amp; Async Polling</span>
                {hasActiveStepRetry(selectedStep.retry) && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                    {stepRetry.mode === 'poll_until' ? 'Poll' : 'Retry'} {stepRetry.maxAttempts}x
                  </span>
                )}
              </span>
              {retryOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>

            {retryOpen && (
              <div className="space-y-3 border-t border-line p-3 text-xs">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <div>
                    <div className="font-medium text-tx-primary">Enable retry / polling for this step</div>
                    <div className="text-[10px] text-tx-muted">
                      Pre-request script refreshes per attempt; Post-response script &amp; pm.test() run on final attempt.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={stepRetry.enabled}
                    onChange={(e) => updateStepRetry({ enabled: e.target.checked })}
                    className="h-4 w-4 shrink-0 accent-amber-500"
                  />
                </label>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">Mode</label>
                    <select
                      value={stepRetry.mode}
                      onChange={(e) =>
                        updateStepRetry({ mode: e.target.value as ChainRetryMode })
                      }
                      className="h-7 w-full rounded border border-line-strong bg-card px-2 text-[11px]"
                    >
                      <option value="on_error">Retry on Error / Status Mismatch</option>
                      <option value="poll_until">Poll Until Response Matches</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">Backoff Strategy</label>
                    <select
                      value={stepRetry.backoff}
                      onChange={(e) =>
                        updateStepRetry({ backoff: e.target.value as ChainRetryBackoffStrategy })
                      }
                      className="h-7 w-full rounded border border-line-strong bg-card px-2 text-[11px]"
                    >
                      <option value="fixed">Fixed Interval</option>
                      <option value="exponential">Exponential Backoff (2x)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">Max Attempts</label>
                    <NumericIntegerInput
                      key={`${selectedStep.stepId}-maxAttempts`}
                      value={stepRetry.maxAttempts}
                      min={1}
                      max={100}
                      blurFallback={stepRetry.maxAttempts || 1}
                      onCommit={(maxAttempts) => updateStepRetry({ maxAttempts })}
                      className="h-7 w-full rounded border border-line-strong bg-card px-2 font-mono text-[11px]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">Interval (ms)</label>
                    <NumericIntegerInput
                      key={`${selectedStep.stepId}-intervalMs`}
                      value={stepRetry.intervalMs}
                      min={0}
                      max={60000}
                      emptyFallback={0}
                      blurFallback={0}
                      onCommit={(intervalMs) => updateStepRetry({ intervalMs })}
                      className="h-7 w-full rounded border border-line-strong bg-card px-2 font-mono text-[11px]"
                    />
                  </div>
                  {stepRetry.backoff === 'exponential' && (
                    <div>
                      <label className="mb-1 block text-[10px] font-medium text-tx-muted">Max Cap (ms)</label>
                      <NumericIntegerInput
                        key={`${selectedStep.stepId}-maxIntervalMs`}
                        value={stepRetry.maxIntervalMs ?? 30_000}
                        min={0}
                        max={60000}
                        emptyFallback={0}
                        blurFallback={stepRetry.maxIntervalMs ?? 30_000}
                        onCommit={(maxIntervalMs) => updateStepRetry({ maxIntervalMs })}
                        className="h-7 w-full rounded border border-line-strong bg-card px-2 font-mono text-[11px]"
                      />
                    </div>
                  )}
                  <div>
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">Max Wait (sec)</label>
                    <NumericIntegerInput
                      key={`${selectedStep.stepId}-maxDurationSec`}
                      value={stepRetry.maxDurationSec ?? 0}
                      min={0}
                      max={3600}
                      emptyFallback={0}
                      blurFallback={0}
                      onCommit={(v) => updateStepRetry({ maxDurationSec: v > 0 ? v : undefined })}
                      placeholder="0 = none"
                      className="h-7 w-full rounded border border-line-strong bg-card px-2 font-mono text-[11px]"
                    />
                  </div>
                </div>

                {stepRetry.mode === 'poll_until' && (() => {
                  const pollRule = stepRetry.pollUntil || createDefaultRetryConfig().pollUntil!;
                  const failRule = stepRetry.failIf || createDefaultRetryConfig().failIf!;
                  const pollOpMeta =
                    CONDITION_OPERATORS.find((o) => o.value === pollRule.operator) || CONDITION_OPERATORS[0];
                  const failOpMeta =
                    CONDITION_OPERATORS.find((o) => o.value === failRule.operator) || CONDITION_OPERATORS[0];
                  return (
                    <div className="space-y-2.5 border-t border-line pt-2.5">
                      <div className="space-y-1">
                        <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          Poll Until Response Matches
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-12">
                          <select
                            value={pollRule.source}
                            onChange={(e) =>
                              updatePollUntil({ source: e.target.value as ChainExtractorSource })
                            }
                            className="h-7 rounded border border-line-strong bg-card px-1.5 text-[11px] sm:col-span-3"
                          >
                            {EXTRACTOR_SOURCES.map((s) => (
                              <option key={s.value} value={s.value}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            disabled={pollRule.source === 'status'}
                            value={pollRule.source === 'status' ? 'http.status' : pollRule.expression}
                            onChange={(e) => updatePollUntil({ expression: e.target.value })}
                            placeholder="e.g. data.status"
                            className="h-7 rounded border border-line-strong bg-card px-2 font-mono text-[11px] disabled:opacity-60 sm:col-span-3"
                          />
                          <select
                            value={pollRule.operator}
                            onChange={(e) =>
                              updatePollUntil({ operator: e.target.value as ChainConditionOperator })
                            }
                            className="h-7 rounded border border-line-strong bg-card px-1.5 text-[11px] sm:col-span-3"
                          >
                            {CONDITION_OPERATORS.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            disabled={!pollOpMeta.needsValue}
                            value={pollRule.expectedValue ?? ''}
                            onChange={(e) => updatePollUntil({ expectedValue: e.target.value })}
                            placeholder="e.g. COMPLETED"
                            className="h-7 rounded border border-line-strong bg-card px-2 font-mono text-[11px] disabled:opacity-50 sm:col-span-3"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(failRule.enabled)}
                            onChange={(e) => updateFailIf({ enabled: e.target.checked })}
                            className="h-3.5 w-3.5 accent-rose-500"
                          />
                          <span>Stop &amp; Fail Early If</span>
                        </label>
                        {failRule.enabled && (
                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-12">
                            <select
                              value={failRule.source}
                              onChange={(e) =>
                                updateFailIf({ source: e.target.value as ChainExtractorSource })
                              }
                              className="h-7 rounded border border-line-strong bg-card px-1.5 text-[11px] sm:col-span-3"
                            >
                              {EXTRACTOR_SOURCES.map((s) => (
                                <option key={s.value} value={s.value}>
                                  {s.label}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              disabled={failRule.source === 'status'}
                              value={failRule.source === 'status' ? 'http.status' : failRule.expression}
                              onChange={(e) => updateFailIf({ expression: e.target.value })}
                              placeholder="e.g. data.status"
                              className="h-7 rounded border border-line-strong bg-card px-2 font-mono text-[11px] disabled:opacity-60 sm:col-span-3"
                            />
                            <select
                              value={failRule.operator}
                              onChange={(e) =>
                                updateFailIf({ operator: e.target.value as ChainConditionOperator })
                              }
                              className="h-7 rounded border border-line-strong bg-card px-1.5 text-[11px] sm:col-span-3"
                            >
                              {CONDITION_OPERATORS.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              disabled={!failOpMeta.needsValue}
                              value={failRule.expectedValue ?? ''}
                              onChange={(e) => updateFailIf({ expectedValue: e.target.value })}
                              placeholder="e.g. FAILED"
                              className="h-7 rounded border border-line-strong bg-card px-2 font-mono text-[11px] disabled:opacity-50 sm:col-span-3"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-line bg-card/50 p-4 text-center text-xs text-tx-muted">
          Select a step on the left to configure its Response Extractors, Validation, and Overrides.
        </div>
      )}

      {/* Chain Initial Variables & Global Settings */}
      <div className="rounded-xl border border-line bg-card">
        <button
          type="button"
          onClick={() => setSettingsOpen((p) => !p)}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-tx-primary hover:bg-hover rounded-xl transition"
        >
          <span>Chain Initial Variables &amp; Run Options</span>
          {settingsOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>

        {settingsOpen && (
          <div className="space-y-3 border-t border-line p-3.5 text-xs">
            {/* Initial Chain Variables */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-tx-primary">Chain Initial Variables</div>
                  <div className="text-[10px] text-tx-muted">
                    Scoped only to this chain (overrides Active Environment defaults).
                  </div>
                </div>
                <button
                  type="button"
                  onClick={addInitialVar}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-violet-600 dark:text-violet-300 hover:underline"
                >
                  <Plus className="h-3 w-3" /> Add Variable
                </button>
              </div>
              {initialVars.map((v) => (
                <div key={v.id} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={v.enabled}
                    onChange={(e) => updateInitialVar(v.id, { enabled: e.target.checked })}
                    className="h-3.5 w-3.5 accent-violet-500"
                  />
                  <input
                    type="text"
                    value={v.key}
                    onChange={(e) => updateInitialVar(v.id, { key: e.target.value })}
                    placeholder="key"
                    className="h-7 w-1/3 rounded border border-line-strong bg-element px-2 font-mono text-[11px]"
                  />
                  <input
                    type={isSensitiveVariableName(v.key) ? 'password' : 'text'}
                    value={v.value}
                    onChange={(e) => updateInitialVar(v.id, { value: e.target.value })}
                    placeholder="initial value"
                    className="h-7 flex-1 rounded border border-line-strong bg-element px-2 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => removeInitialVar(v.id)}
                    className="rounded p-1 text-tx-muted hover:text-rose-500"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>

            {/* Iterations & Delay */}
            <div className="grid grid-cols-1 gap-3 border-t border-line pt-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-tx-muted">
                  <span>Iterations</span>
                  {dataFile && (
                    <span className="rounded bg-violet-500/10 px-1.5 py-0.5 font-mono text-[10px] text-violet-600 dark:text-violet-300">
                      Dataset: {dataFile.rowCount} rows
                    </span>
                  )}
                </label>
                <NumericIntegerInput
                  value={config.iterations}
                  min={1}
                  max={10000}
                  required
                  fieldLabel="Iterations"
                  placeholder="1 - 10,000"
                  onCommit={(iterations) =>
                    onChangeConfig({
                      ...config,
                      iterations,
                    })
                  }
                  onErrorChange={handleIterationsError}
                  className={`h-8 w-full rounded-lg border bg-element px-2.5 font-mono text-xs text-tx-primary focus:outline-none ${
                    iterationsError
                      ? 'border-rose-500 focus:border-rose-500'
                      : 'border-line-strong focus:border-violet-500'
                  }`}
                />
                {iterationsError && <p className="mt-1 text-[11px] text-rose-500">{iterationsError}</p>}
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-tx-muted">
                  Global delay between steps (ms)
                </label>
                <NumericIntegerInput
                  value={config.delayMs}
                  min={0}
                  max={60000}
                  emptyFallback={0}
                  blurFallback={0}
                  onCommit={(delayMs) =>
                    onChangeConfig({
                      ...config,
                      delayMs,
                    })
                  }
                  className="h-8 w-full rounded-lg border border-line-strong bg-element px-2.5 font-mono text-xs text-tx-primary focus:border-violet-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Checkboxes */}
            <div className="space-y-2.5 border-t border-line pt-3">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="font-semibold text-tx-primary">Persist responses for session</div>
                  <div className="text-[11px] text-tx-muted">
                    Keep request &amp; response bodies in RAM for inspection &amp; One-Click JSON Path Picking (never saved to disk).
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={config.persistResponses}
                  onChange={(e) => onChangeConfig({ ...config, persistResponses: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-violet-500"
                />
              </label>

              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="font-semibold text-tx-primary">Fail on HTTP 4xx/5xx</div>
                  <div className="text-[11px] text-tx-muted">
                    Treat HTTP 4xx/5xx as failed steps when no explicit Expected HTTP Status is set (recommended for fail-fast chains).
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={config.failOnHttpError}
                  onChange={(e) => onChangeConfig({ ...config, failOnHttpError: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-violet-500"
                />
              </label>

              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="font-semibold text-tx-primary">Save extracted variables to Active Environment</div>
                  <div className="text-[11px] text-tx-muted">
                    {activeEnvironmentName
                      ? `Commit extracted & script variables to "${activeEnvironmentName}" currentValue on completion (skipped if stopped manually).`
                      : 'Select an Active Environment first to persist extracted variables.'}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={config.keepVariableValues}
                  onChange={(e) => onChangeConfig({ ...config, keepVariableValues: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-violet-500"
                />
              </label>
            </div>

            {/* Advanced Network Settings */}
            <div className="border-t border-line pt-2">
              <button
                type="button"
                onClick={() => setAdvancedOpen((p) => !p)}
                className="flex w-full items-center justify-between py-1 text-left text-xs font-medium text-tx-secondary hover:text-tx-primary"
              >
                <span className="flex items-center gap-1.5">
                  <Settings2 className="h-3.5 w-3.5 text-tx-muted" />
                  <span>Advanced Network Settings</span>
                </span>
                {advancedOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
              {advancedOpen && (
                <div className="mt-2 space-y-2.5 pl-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-tx-secondary">Request timeout (ms)</span>
                    <NumericIntegerInput
                      value={config.requestTimeoutMs}
                      min={500}
                      max={300000}
                      blurFallback={config.requestTimeoutMs || 60000}
                      onCommit={(requestTimeoutMs) =>
                        onChangeConfig({
                          ...config,
                          requestTimeoutMs,
                        })
                      }
                      className="h-7 w-28 rounded border border-line-strong bg-element px-2 font-mono text-xs"
                    />
                  </div>
                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <span className="text-tx-secondary">Follow HTTP redirects</span>
                    <input
                      type="checkbox"
                      checked={config.followRedirects}
                      onChange={(e) => onChangeConfig({ ...config, followRedirects: e.target.checked })}
                      className="h-4 w-4 accent-violet-500"
                    />
                  </label>
                  <label
                    className={`flex items-center justify-between gap-3 ${
                      limits.supportsIgnoreSslErrors ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <span className="text-tx-secondary">Ignore SSL certificate errors</span>
                    <input
                      type="checkbox"
                      disabled={!limits.supportsIgnoreSslErrors}
                      checked={limits.supportsIgnoreSslErrors && config.ignoreSslErrors}
                      onChange={(e) => onChangeConfig({ ...config, ignoreSslErrors: e.target.checked })}
                      className="h-4 w-4 accent-violet-500"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

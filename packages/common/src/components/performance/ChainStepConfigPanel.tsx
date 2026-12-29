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
import { t } from '../../i18n';
import { tRich } from '../../i18n/rich';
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
  platformId: 'desktop' | 'extension' | 'android' | 'ios' | 'web';
  onUpdateStep: (stepId: string, updater: (prev: ChainStepDefinition) => ChainStepDefinition) => void;
  onChangeConfig: (next: ChainedRunnerConfig) => void;
  onValidationChange?: (error: string | null) => void;
}

type ExtractorSourceLabelKey =
  | 'runner.chainConfig.sourceBodyJsonLabel'
  | 'runner.chainConfig.sourceHeaderLabel'
  | 'runner.chainConfig.sourceStatusLabel'
  | 'runner.chainConfig.sourceRegexLabel';
type ExtractorSourcePlaceholderKey =
  | 'runner.chainConfig.sourceBodyJsonPlaceholder'
  | 'runner.chainConfig.sourceHeaderPlaceholder'
  | 'runner.chainConfig.sourceStatusPlaceholder'
  | 'runner.chainConfig.sourceRegexPlaceholder';

const EXTRACTOR_SOURCES: Array<{
  value: ChainExtractorSource;
  labelKey: ExtractorSourceLabelKey;
  placeholderKey: ExtractorSourcePlaceholderKey;
}> = [
  { value: 'body_json', labelKey: 'runner.chainConfig.sourceBodyJsonLabel', placeholderKey: 'runner.chainConfig.sourceBodyJsonPlaceholder' },
  { value: 'header', labelKey: 'runner.chainConfig.sourceHeaderLabel', placeholderKey: 'runner.chainConfig.sourceHeaderPlaceholder' },
  { value: 'status', labelKey: 'runner.chainConfig.sourceStatusLabel', placeholderKey: 'runner.chainConfig.sourceStatusPlaceholder' },
  { value: 'regex', labelKey: 'runner.chainConfig.sourceRegexLabel', placeholderKey: 'runner.chainConfig.sourceRegexPlaceholder' },
];

type ConditionOperatorLabelKey =
  | 'runner.chainConfig.opEquals'
  | 'runner.chainConfig.opNotEquals'
  | 'runner.chainConfig.opContains'
  | 'runner.chainConfig.opNotContains'
  | 'runner.chainConfig.opExists'
  | 'runner.chainConfig.opNotExists'
  | 'runner.chainConfig.opGt'
  | 'runner.chainConfig.opGte'
  | 'runner.chainConfig.opLt'
  | 'runner.chainConfig.opLte'
  | 'runner.chainConfig.opMatchesRegex';

const CONDITION_OPERATORS: Array<{ value: ChainConditionOperator; labelKey: ConditionOperatorLabelKey; needsValue: boolean }> = [
  { value: 'equals', labelKey: 'runner.chainConfig.opEquals', needsValue: true },
  { value: 'not_equals', labelKey: 'runner.chainConfig.opNotEquals', needsValue: true },
  { value: 'contains', labelKey: 'runner.chainConfig.opContains', needsValue: true },
  { value: 'not_contains', labelKey: 'runner.chainConfig.opNotContains', needsValue: true },
  { value: 'exists', labelKey: 'runner.chainConfig.opExists', needsValue: false },
  { value: 'not_exists', labelKey: 'runner.chainConfig.opNotExists', needsValue: false },
  { value: 'gt', labelKey: 'runner.chainConfig.opGt', needsValue: true },
  { value: 'gte', labelKey: 'runner.chainConfig.opGte', needsValue: true },
  { value: 'lt', labelKey: 'runner.chainConfig.opLt', needsValue: true },
  { value: 'lte', labelKey: 'runner.chainConfig.opLte', needsValue: true },
  { value: 'matches_regex', labelKey: 'runner.chainConfig.opMatchesRegex', needsValue: true },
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
        aria-label={t('runner.chainConfig.condInfoAriaLabel')}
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
              {t('runner.chainConfig.condInfoTitle')}
            </div>
            <p className="text-tx-muted">
              {tRich('runner.chainConfig.condInfoIntro', undefined, {
                strongBefore: (text) => <strong className="text-tx-primary">{text}</strong>,
              })}
            </p>

            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-tx-muted">
                {t('runner.chainConfig.condInfoPriorityHeading')}
              </div>
              <ol className="list-decimal space-y-0.5 pl-4 text-[11px]">
                <li>
                  {tRich('runner.chainConfig.condInfoSource1', undefined, {
                    label: (text) => <span className="font-semibold text-violet-600 dark:text-violet-300">{text}</span>,
                  })}
                </li>
                <li>
                  {tRich('runner.chainConfig.condInfoSource2', undefined, {
                    label: (text) => <span className="font-semibold text-tx-primary">{text}</span>,
                    code1: (text) => <code className="font-mono text-[10px]">{text}</code>,
                    code2: (text) => <code className="font-mono text-[10px]">{text}</code>,
                  })}
                </li>
                <li>
                  {tRich('runner.chainConfig.condInfoSource3', undefined, {
                    label: (text) => <span className="font-semibold text-sky-600 dark:text-sky-300">{text}</span>,
                  })}
                </li>
                <li>
                  {tRich('runner.chainConfig.condInfoSource4', undefined, {
                    label: (text) => <span className="font-semibold text-amber-600 dark:text-amber-300">{text}</span>,
                  })}
                </li>
                <li>
                  {tRich('runner.chainConfig.condInfoSource5', undefined, {
                    label: (text) => <span className="font-semibold text-emerald-600 dark:text-emerald-300">{text}</span>,
                  })}
                </li>
              </ol>
            </div>

            <div className="rounded-md border border-line bg-element/70 p-2 font-mono text-[10px] text-tx-secondary space-y-0.5">
              <div className="font-sans text-[10px] font-semibold text-tx-primary">{t('runner.chainConfig.condInfoExampleTitle')}</div>
              <div>{t('runner.chainConfig.condInfoExample1')}</div>
              <div>{t('runner.chainConfig.condInfoExample2')}</div>
            </div>

            <p className="text-[10px] text-tx-muted">
              {tRich('runner.chainConfig.condInfoTip', undefined, {
                expected: (text) => <strong className="text-tx-primary">{text}</strong>,
                otherVar: (text) => <code className="font-mono">{text}</code>,
              })}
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
          placeholder={options.length > 0 ? t('runner.chainConfig.varPickPlaceholder') : t('runner.chainConfig.varCustomPlaceholder')}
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
              ? t('runner.chainConfig.varChooseCountTitle', {
                  count: options.length,
                  noun: options.length === 1 ? t('runner.chainConfig.varSingular') : t('runner.chainConfig.varPlural'),
                })
              : t('runner.chainConfig.varShowAvailableTitle')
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
              {options.length === 0
                ? tRich('runner.chainConfig.varNoneDetected', undefined, {
                    ext: (text) => <strong className="text-tx-primary">{text}</strong>,
                    init: (text) => <strong className="text-tx-primary">{text}</strong>,
                  })
                : tRich(
                    'runner.chainConfig.varNoMatch',
                    { query: value.trim() },
                    {
                      q: (text) => <code className="font-mono text-tx-primary">{text}</code>,
                      pmCode: (text) => <code className="font-mono">{text}</code>,
                    },
                  )}
            </div>
          )}
          <div className="border-t border-line bg-element/60 px-2.5 py-1 text-[10px] text-tx-muted">
            {t('runner.chainConfig.varCustomFooter')}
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
                {t('runner.chainConfig.selectedStepHeading')}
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
              <span>{t('runner.jsonPath.addExtractor')}</span>
            </button>
          </div>

          {/* Declarative Extractors */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-tx-primary">
                <Sparkles className="h-3.5 w-3.5 text-violet-500" />
                <span>{t('runner.chainConfig.extractorsHeading', { count: selectedStep.extractors?.length || 0 })}</span>
              </span>
              <span className="text-[10px] text-tx-muted">
                {tRich('runner.chainConfig.extractorsDownstreamHint', undefined, {
                  varCode: (text) => <code className="font-mono">{text}</code>,
                })}
              </span>
            </div>

            {!selectedStep.extractors?.length ? (
              <div className="rounded-lg border border-dashed border-line-strong bg-element/40 px-3 py-2.5 text-[11px] text-tx-muted">
                {tRich('runner.chainConfig.extractorsEmpty', undefined, {
                  addBold: (text) => <strong>{text}</strong>,
                  pickerBold: (text) => <strong>{text}</strong>,
                })}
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
                            title={t('runner.chainConfig.enableExtractorTitle')}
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
                                {t(s.labelKey)}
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
                            placeholder={t(srcMeta.placeholderKey)}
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
                              placeholder={t('runner.chainConfig.tokenPlaceholder')}
                              className="min-w-0 flex-1 bg-transparent px-0.5 font-mono text-[11px] text-tx-primary focus:outline-none"
                            />
                            <span className="font-mono text-[10px] text-tx-faint">{'}}'}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteExtractor(ext.id)}
                            className="rounded p-1 text-tx-muted hover:bg-hover hover:text-rose-500"
                            title={t('runner.chainConfig.deleteExtractorTitle')}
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
                          <span>{t('runner.chainConfig.requiredFailIfMissing')}</span>
                        </label>
                        <label className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={ext.isSecret}
                            onChange={(e) => handleUpdateExtractor(ext.id, { isSecret: e.target.checked })}
                            className="h-3.5 w-3.5 accent-violet-500"
                          />
                          <Lock className="h-3 w-3 text-amber-500" />
                          <span>{t('runner.chainConfig.secretMaskLogs')}</span>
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
                          <span>{t('runner.chainConfig.saveToActiveEnv')}</span>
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
              <label className="mb-1 block text-[11px] font-medium text-tx-muted">{t('runner.chainConfig.expectedHttpStatusLabel')}</label>
              <input
                type="text"
                value={selectedStep.expectedStatus || ''}
                onChange={(e) =>
                  onUpdateStep(selectedStep.stepId, (prev) => ({
                    ...prev,
                    expectedStatus: e.target.value || undefined,
                  }))
                }
                placeholder={t('runner.chainConfig.expectedHttpStatusPlaceholder')}
                className="h-8 w-full rounded-lg border border-line-strong bg-element px-2 font-mono text-xs text-tx-primary focus:border-violet-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-tx-muted">{t('runner.chainConfig.onStepErrorLabel')}</label>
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
                <option value="stop">{t('runner.chainConfig.onErrorStop')}</option>
                <option value="continue">{t('runner.chainConfig.onErrorContinue')}</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-tx-muted">{t('runner.chainConfig.delayAfterStepLabel')}</label>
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
                <span>{t('runner.chainConfig.overridesHeading')}</span>
                {hasOverrides && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                    {t('runner.chainConfig.activeBadge')}
                  </span>
                )}
              </span>
              {overrideOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>

            {overrideOpen && (
              <div className="space-y-3 border-t border-line p-3 text-xs">
                <div className="flex items-center justify-between gap-2 text-[11px] text-tx-muted">
                  <span>{t('runner.chainConfig.overridesHelp')}</span>
                  {hasOverrides && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateStep(selectedStep.stepId, (prev) => ({ ...prev, override: undefined }))
                      }
                      className="shrink-0 text-rose-500 hover:underline"
                    >
                      {t('runner.chainConfig.clearAll')}
                    </button>
                  )}
                </div>

                {/* URL Override */}
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-tx-muted">{t('runner.chainConfig.urlOverrideLabel')}</label>
                  <input
                    type="text"
                    value={selectedStep.override?.url || ''}
                    onChange={(e) =>
                      updateStepOverride({ url: e.target.value.trim() ? e.target.value : undefined })
                    }
                    placeholder={t('runner.chainConfig.urlOverridePlaceholder')}
                    className="h-8 w-full rounded-md border border-line-strong bg-card px-2 font-mono text-[11px] text-tx-primary focus:border-violet-500 focus:outline-none"
                  />
                </div>

                {/* Auth Override */}
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-tx-muted">{t('runner.chainConfig.authOverrideLabel')}</label>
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
                    <option value="__inherit__">{t('runner.chainConfig.inheritSourceRequest')}</option>
                    <option value="none">{t('runner.chainConfig.authNone')}</option>
                    <option value="bearer">{t('runner.chainConfig.authBearer')}</option>
                    <option value="apikey">{t('runner.chainConfig.authApiKey')}</option>
                    <option value="basic">{t('runner.chainConfig.authBasic')}</option>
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
                      placeholder={t('runner.chainConfig.bearerPlaceholder')}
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
                        placeholder={t('runner.chainConfig.apiKeyNamePlaceholder')}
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
                        placeholder={t('runner.chainConfig.apiKeyValuePlaceholder')}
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
                        placeholder={t('runner.chainConfig.usernamePlaceholder')}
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
                        placeholder={t('runner.chainConfig.passwordPlaceholder')}
                        className="h-8 rounded-md border border-line-strong bg-card px-2 font-mono text-[11px] text-tx-primary"
                      />
                    </div>
                  )}
                </div>

                {/* Headers Override */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-tx-muted">{t('runner.chainConfig.headerOverridesLabel')}</span>
                    <button
                      type="button"
                      onClick={() => addOverrideKv('headers')}
                      className="inline-flex items-center gap-0.5 text-[11px] font-medium text-violet-600 dark:text-violet-300 hover:underline"
                    >
                      <Plus className="h-3 w-3" /> {t('runner.chainConfig.addHeader')}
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
                        placeholder={t('runner.chainConfig.headerNamePlaceholder')}
                        className="h-7 w-1/3 rounded border border-line-strong bg-card px-2 font-mono text-[11px]"
                      />
                      <input
                        type="text"
                        value={row.value}
                        onChange={(e) => updateOverrideKv('headers', row.id, { value: e.target.value })}
                        placeholder={t('runner.chainConfig.headerValuePlaceholder')}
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
                    <span className="text-[11px] font-medium text-tx-muted">{t('runner.chainConfig.queryParamOverridesLabel')}</span>
                    <button
                      type="button"
                      onClick={() => addOverrideKv('params')}
                      className="inline-flex items-center gap-0.5 text-[11px] font-medium text-violet-600 dark:text-violet-300 hover:underline"
                    >
                      <Plus className="h-3 w-3" /> {t('runner.chainConfig.addParam')}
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
                        placeholder={t('runner.chainConfig.paramKeyPlaceholder')}
                        className="h-7 w-1/3 rounded border border-line-strong bg-card px-2 font-mono text-[11px]"
                      />
                      <input
                        type="text"
                        value={row.value}
                        onChange={(e) => updateOverrideKv('params', row.id, { value: e.target.value })}
                        placeholder={t('runner.chainConfig.paramValuePlaceholder')}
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
                    <span className="text-[11px] font-medium text-tx-muted">{t('runner.chainConfig.bodyOverrideLabel')}</span>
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
                      <option value="__inherit__">{t('runner.chainConfig.inheritSourceRequest')}</option>
                      <option value="json">{t('runner.chainConfig.bodyJson')}</option>
                      <option value="raw">{t('runner.chainConfig.bodyRaw')}</option>
                      <option value="xml">{t('runner.chainConfig.bodyXml')}</option>
                      <option value="none">{t('runner.chainConfig.bodyNone')}</option>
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
                <span>{t('runner.chainConfig.condExecutionHeading')}</span>
                {hasActiveStepCondition(selectedStep.condition) && (
                  <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                    {stepCondition.mode === 'skip_if' ? t('runner.chainPipeline.conditionSkipIf') : t('runner.chainPipeline.conditionRunIf')}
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
                      {t('runner.chainConfig.enableStepCondition')}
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
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">{t('runner.chainConfig.conditionModeLabel')}</label>
                    <select
                      value={stepCondition.mode}
                      onChange={(e) =>
                        updateStepCondition({ mode: e.target.value === 'skip_if' ? 'skip_if' : 'run_if' })
                      }
                      className="h-7 w-full rounded border border-line-strong bg-card px-2 text-[11px]"
                    >
                      <option value="run_if">{t('runner.chainConfig.modeRunIf')}</option>
                      <option value="skip_if">{t('runner.chainConfig.modeSkipIf')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">{t('runner.chainConfig.matchRulesLabel')}</label>
                    <select
                      value={stepCondition.combinator}
                      onChange={(e) =>
                        updateStepCondition({ combinator: e.target.value === 'any' ? 'any' : 'all' })
                      }
                      className="h-7 w-full rounded border border-line-strong bg-card px-2 text-[11px]"
                    >
                      <option value="all">{t('runner.chainConfig.combinatorAll')}</option>
                      <option value="any">{t('runner.chainConfig.combinatorAny')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">{t('runner.chainConfig.whenNotRunLabel')}</label>
                    <select
                      value={stepCondition.onNotRun}
                      onChange={(e) =>
                        updateStepCondition({
                          onNotRun: e.target.value === 'stop_cleanly' ? 'stop_cleanly' : 'skip_continue',
                        })
                      }
                      className="h-7 w-full rounded border border-line-strong bg-card px-2 text-[11px]"
                    >
                      <option value="skip_continue">{t('runner.chainConfig.actionSkipContinue')}</option>
                      <option value="stop_cleanly">{t('runner.chainConfig.actionStopCleanly')}</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-tx-muted">{t('runner.chainConfig.rulesLabel')}</span>
                      {availableConditionVariables.length > 0 && (
                        <span className="rounded bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-300">
                          {t('runner.chainConfig.varsAvailableCount', {
                            count: availableConditionVariables.length,
                            noun:
                              availableConditionVariables.length === 1
                                ? t('runner.chainConfig.varShortSingular')
                                : t('runner.chainConfig.varShortPlural'),
                          })}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={addConditionRule}
                      className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300 hover:underline"
                    >
                      <Plus className="h-3 w-3" /> {t('runner.chainConfig.addRuleShort')}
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
                              {t(o.labelKey)}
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
                              placeholder={t('runner.chainConfig.expectedValuePlaceholder')}
                              className="h-7 min-w-0 flex-1 rounded border border-line-strong bg-card px-2 font-mono text-[11px]"
                            />
                          ) : (
                            <span className="flex-1 text-[10px] italic text-tx-faint px-1">{t('runner.chainConfig.noValueNeeded')}</span>
                          )}
                          <button
                            type="button"
                            onClick={() => removeConditionRule(rule.id)}
                            className="rounded p-1 text-tx-muted hover:text-rose-500"
                            title={t('runner.chainConfig.removeRuleTitle')}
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
                <span>{t('runner.chainConfig.retryHeading')}</span>
                {hasActiveStepRetry(selectedStep.retry) && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                    {stepRetry.mode === 'poll_until'
                      ? t('runner.chainPipeline.pollBadge', { attempts: stepRetry.maxAttempts })
                      : t('runner.chainPipeline.retryBadge', { attempts: stepRetry.maxAttempts })}
                  </span>
                )}
              </span>
              {retryOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>

            {retryOpen && (
              <div className="space-y-3 border-t border-line p-3 text-xs">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <div>
                    <div className="font-medium text-tx-primary">{t('runner.chainConfig.enableRetryLabel')}</div>
                    <div className="text-[10px] text-tx-muted">
                      {t('runner.chainConfig.enableRetryHelp')}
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
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">{t('runner.chainConfig.retryModeLabel')}</label>
                    <select
                      value={stepRetry.mode}
                      onChange={(e) =>
                        updateStepRetry({ mode: e.target.value as ChainRetryMode })
                      }
                      className="h-7 w-full rounded border border-line-strong bg-card px-2 text-[11px]"
                    >
                      <option value="on_error">{t('runner.chainConfig.retryModeOnError')}</option>
                      <option value="poll_until">{t('runner.chainConfig.retryModePollUntil')}</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">{t('runner.chainConfig.backoffLabel')}</label>
                    <select
                      value={stepRetry.backoff}
                      onChange={(e) =>
                        updateStepRetry({ backoff: e.target.value as ChainRetryBackoffStrategy })
                      }
                      className="h-7 w-full rounded border border-line-strong bg-card px-2 text-[11px]"
                    >
                      <option value="fixed">{t('runner.chainConfig.backoffFixed')}</option>
                      <option value="exponential">{t('runner.chainConfig.backoffExponential')}</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">{t('runner.chainConfig.maxAttemptsLabel')}</label>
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
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">{t('runner.chainConfig.intervalMsLabel')}</label>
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
                      <label className="mb-1 block text-[10px] font-medium text-tx-muted">{t('runner.chainConfig.maxCapMsLabel')}</label>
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
                    <label className="mb-1 block text-[10px] font-medium text-tx-muted">{t('runner.chainConfig.maxWaitSecLabel')}</label>
                    <NumericIntegerInput
                      key={`${selectedStep.stepId}-maxDurationSec`}
                      value={stepRetry.maxDurationSec ?? 0}
                      min={0}
                      max={3600}
                      emptyFallback={0}
                      blurFallback={0}
                      onCommit={(v) => updateStepRetry({ maxDurationSec: v > 0 ? v : undefined })}
                      placeholder={t('runner.chainConfig.maxWaitPlaceholder')}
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
                          {t('runner.chainConfig.retryModePollUntil')}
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
                                {t(s.labelKey)}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            disabled={pollRule.source === 'status'}
                            value={pollRule.source === 'status' ? 'http.status' : pollRule.expression}
                            onChange={(e) => updatePollUntil({ expression: e.target.value })}
                            placeholder={t('runner.chainConfig.pollExprPlaceholder')}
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
                                {t(o.labelKey)}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            disabled={!pollOpMeta.needsValue}
                            value={pollRule.expectedValue ?? ''}
                            onChange={(e) => updatePollUntil({ expectedValue: e.target.value })}
                            placeholder={t('runner.chainConfig.pollExpectedPlaceholder')}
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
                          <span>{t('runner.chainConfig.stopFailEarlyIf')}</span>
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
                                  {t(s.labelKey)}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              disabled={failRule.source === 'status'}
                              value={failRule.source === 'status' ? 'http.status' : failRule.expression}
                              onChange={(e) => updateFailIf({ expression: e.target.value })}
                              placeholder={t('runner.chainConfig.pollExprPlaceholder')}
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
                                  {t(o.labelKey)}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              disabled={!failOpMeta.needsValue}
                              value={failRule.expectedValue ?? ''}
                              onChange={(e) => updateFailIf({ expectedValue: e.target.value })}
                              placeholder={t('runner.chainConfig.failIfExpectedPlaceholder')}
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
          {t('runner.chainConfig.selectStepPrompt')}
        </div>
      )}

      {/* Chain Initial Variables & Global Settings */}
      <div className="rounded-xl border border-line bg-card">
        <button
          type="button"
          onClick={() => setSettingsOpen((p) => !p)}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-tx-primary hover:bg-hover rounded-xl transition"
        >
          <span>{t('runner.chainConfig.globalSettingsHeading')}</span>
          {settingsOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>

        {settingsOpen && (
          <div className="space-y-3 border-t border-line p-3.5 text-xs">
            {/* Initial Chain Variables */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-tx-primary">{t('runner.chainConfig.initialVarsTitle')}</div>
                  <div className="text-[10px] text-tx-muted">
                    {t('runner.chainConfig.initialVarsHelp')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={addInitialVar}
                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-violet-600 dark:text-violet-300 hover:underline"
                >
                  <Plus className="h-3 w-3" /> {t('runner.chainConfig.addVariable')}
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
                    placeholder={t('runner.chainConfig.keyPlaceholder')}
                    className="h-7 w-1/3 rounded border border-line-strong bg-element px-2 font-mono text-[11px]"
                  />
                  <input
                    type={isSensitiveVariableName(v.key) ? 'password' : 'text'}
                    value={v.value}
                    onChange={(e) => updateInitialVar(v.id, { value: e.target.value })}
                    placeholder={t('runner.chainConfig.initialValuePlaceholder')}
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
                  <span>{t('runner.functional.iterationsLabel')}</span>
                  {dataFile && (
                    <span className="rounded bg-violet-500/10 px-1.5 py-0.5 font-mono text-[10px] text-violet-600 dark:text-violet-300">
                      {t('runner.functional.datasetRowsBadge', { rowCount: dataFile.rowCount })}
                    </span>
                  )}
                </label>
                <NumericIntegerInput
                  value={config.iterations}
                  min={1}
                  max={10000}
                  required
                  fieldLabel={t('runner.functional.iterationsLabel')}
                  placeholder={t('runner.functional.iterationsPlaceholder')}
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
                  {t('runner.chainConfig.globalDelayLabel')}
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
                  <div className="font-semibold text-tx-primary">{t('runner.chainConfig.persistResponsesTitle')}</div>
                  <div className="text-[11px] text-tx-muted">
                    {t('runner.chainConfig.persistResponsesHelp')}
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
                  <div className="font-semibold text-tx-primary">{t('runner.functional.failOnHttpErrorLabel')}</div>
                  <div className="text-[11px] text-tx-muted">
                    {t('runner.chainConfig.failOnHttpHelp')}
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
                  <div className="font-semibold text-tx-primary">{t('runner.chainConfig.saveExtractedTitle')}</div>
                  <div className="text-[11px] text-tx-muted">
                    {activeEnvironmentName
                      ? t('runner.chainConfig.saveExtractedHelpActive', { envName: activeEnvironmentName })
                      : t('runner.chainConfig.saveExtractedHelpEmpty')}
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
                  <span>{t('runner.network.title')}</span>
                </span>
                {advancedOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
              {advancedOpen && (
                <div className="mt-2 space-y-2.5 pl-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-tx-secondary">{t('runner.network.timeoutLabel')}</span>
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
                    <span className="text-tx-secondary">{t('runner.network.followRedirectsLabel')}</span>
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
                    <span className="text-tx-secondary">{t('runner.network.ignoreSslLabel')}</span>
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

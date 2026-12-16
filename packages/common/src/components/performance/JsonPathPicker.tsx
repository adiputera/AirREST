import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Lock, Plus, Sparkles } from 'lucide-react';
import { t } from '../../i18n';
import type { ChainVariableExtractor } from '../../types/api';
import {
  formatJsonPathSegments,
  isSensitiveVariableName,
  suggestVarNameFromJsonPath,
} from '../../lib/chainExtractor';

interface JsonPathPickerProps {
  rawJson: string;
  onAddExtractor: (extractor: Omit<ChainVariableExtractor, 'id'>) => void;
}

const MAX_RENDERED_NODES = 1500;

function formatPrimitivePreview(value: unknown): string {
  if (typeof value === 'string') {
    const truncated = value.length > 80 ? `${value.slice(0, 80)}…` : value;
    return `"${truncated}"`;
  }
  if (value === null) return 'null';
  return String(value);
}

export const JsonPathPicker: React.FC<JsonPathPickerProps> = ({ rawJson, onAddExtractor }) => {
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [selectedPreview, setSelectedPreview] = useState<string>('');
  const [targetVar, setTargetVar] = useState<string>('');
  const [required, setRequired] = useState(true);
  const [isSecret, setIsSecret] = useState(false);
  const [saveToEnvironment, setSaveToEnvironment] = useState(false);
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);
  const [collapsedPaths, setCollapsedPaths] = useState<Record<string, boolean>>({});

  const parsed = useMemo(() => {
    const trimmed = (rawJson || '').trim();
    if (!trimmed) return { ok: false as const, error: t('runner.jsonPath.emptyBody') };
    try {
      const value = JSON.parse(trimmed);
      return { ok: true as const, value };
    } catch {
      return { ok: false as const, error: t('runner.jsonPath.invalidJson') };
    }
  }, [rawJson]);

  const handleSelectNode = (segments: Array<string | number>, value: unknown) => {
    const path = formatJsonPathSegments(segments);
    const suggested = suggestVarNameFromJsonPath(path);
    setSelectedPath(path);
    setSelectedPreview(
      typeof value === 'object' && value !== null
        ? Array.isArray(value)
          ? `[Array(${value.length})]`
          : `{Object(${Object.keys(value).length})}`
        : formatPrimitivePreview(value)
    );
    setTargetVar(suggested);
    setIsSecret(isSensitiveVariableName(suggested));
    setAddedFeedback(null);
  };

  const handleConfirmAdd = () => {
    if (!selectedPath || !targetVar.trim()) return;
    onAddExtractor({
      enabled: true,
      source: 'body_json',
      expression: selectedPath,
      targetVar: targetVar.trim(),
      required,
      isSecret,
      ...(saveToEnvironment ? { saveToEnvironment: true } : {}),
    });
    setAddedFeedback(
      t('runner.jsonPath.addedFeedback', {
        token: `{{${targetVar.trim()}}}`,
        path: selectedPath,
      }),
    );
  };

  if (!parsed.ok) {
    return (
      <div className="rounded-lg border border-line bg-element/40 p-3 text-xs text-tx-muted">
        {parsed.error}
      </div>
    );
  }

  let renderedCount = 0;
  let truncatedTree = false;

  const renderNode = (
    value: unknown,
    segments: Array<string | number>,
    label?: string | number,
    depth = 0
  ): React.ReactNode => {
    if (renderedCount >= MAX_RENDERED_NODES) {
      truncatedTree = true;
      return null;
    }
    renderedCount += 1;

    const pathKey = formatJsonPathSegments(segments);
    const isSelected = selectedPath === pathKey;
    const isObj = typeof value === 'object' && value !== null;
    const isArr = Array.isArray(value);

    if (!isObj) {
      const valueColor =
        typeof value === 'string'
          ? 'text-emerald-600 dark:text-emerald-300'
          : typeof value === 'number'
            ? 'text-sky-600 dark:text-sky-300'
            : typeof value === 'boolean'
              ? 'text-amber-600 dark:text-amber-300'
              : 'text-tx-faint';
      return (
        <div
          key={pathKey}
          style={{ paddingLeft: `${depth * 14}px` }}
          onClick={() => handleSelectNode(segments, value)}
          className={`group flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-0.5 font-mono text-[11px] transition ${
            isSelected
              ? 'bg-violet-500/20 text-tx-primary ring-1 ring-violet-500/40'
              : 'hover:bg-hover'
          }`}
          title={t('runner.jsonPath.extractNodeTitle', { path: pathKey })}
        >
          {label !== undefined && (
            <span className="text-violet-600 dark:text-violet-300 shrink-0">
              {typeof label === 'number' ? `[${label}]` : `"${label}"`}:
            </span>
          )}
          <span className={`truncate ${valueColor}`}>{formatPrimitivePreview(value)}</span>
          <span className="ml-auto hidden shrink-0 rounded bg-violet-500/15 px-1.5 py-0.2 text-[9px] font-semibold text-violet-600 dark:text-violet-300 group-hover:inline-flex items-center gap-0.5">
            <Sparkles className="h-2.5 w-2.5" />
            {t('runner.jsonPath.extract')}
          </span>
        </div>
      );
    }

    const entries: Array<[string | number, unknown]> = isArr
      ? (value as unknown[]).map((v, i) => [i, v])
      : Object.entries(value as Record<string, unknown>);
    const isCollapsed = collapsedPaths[pathKey] ?? depth >= 3;

    return (
      <div key={pathKey}>
        <div
          style={{ paddingLeft: `${depth * 14}px` }}
          className={`group flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11px] transition ${
            isSelected
              ? 'bg-violet-500/20 text-tx-primary ring-1 ring-violet-500/40'
              : 'hover:bg-hover'
          }`}
        >
          <button
            type="button"
            onClick={() => setCollapsedPaths((prev) => ({ ...prev, [pathKey]: !isCollapsed }))}
            className="text-tx-muted hover:text-tx-primary shrink-0"
          >
            {isCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={() => handleSelectNode(segments, value)}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            title={t('runner.jsonPath.extractNodeTitle', { path: pathKey })}
          >
            {label !== undefined && (
              <span className="text-violet-600 dark:text-violet-300 shrink-0">
                {typeof label === 'number' ? `[${label}]` : `"${label}"`}:
              </span>
            )}
            <span className="text-tx-muted">
              {isArr ? `[${entries.length}]` : `{${entries.length}}`}
            </span>
          </button>
        </div>
        {!isCollapsed &&
          entries.map(([k, childVal]) => renderNode(childVal, [...segments, k], k, depth + 1))}
      </div>
    );
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 rounded-lg border border-violet-500/25 bg-violet-500/5 px-2.5 py-1.5 text-[11px] text-violet-700 dark:text-violet-300">
        <span className="flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>{t('runner.jsonPath.bannerHint')}</span>
        </span>
      </div>

      {selectedPath && (
        <div className="space-y-2 rounded-lg border border-violet-500/40 bg-card p-2.5 text-xs shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-tx-muted">{t('runner.jsonPath.selectedPathLabel')}</div>
              <div className="truncate font-mono text-[11px] font-semibold text-violet-600 dark:text-violet-300">
                {selectedPath}
              </div>
            </div>
            <div className="truncate max-w-[200px] rounded bg-element px-1.5 py-0.5 font-mono text-[10px] text-tx-muted">
              {selectedPreview}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex min-w-[160px] flex-1 items-center gap-1 rounded-md border border-line-strong bg-element px-2 py-1">
              <span className="font-mono text-[11px] text-tx-faint">{'{{'}</span>
              <input
                type="text"
                value={targetVar}
                onChange={(e) => {
                  const next = e.target.value;
                  setTargetVar(next);
                  if (isSensitiveVariableName(next)) setIsSecret(true);
                }}
                placeholder={t('runner.jsonPath.varPlaceholder')}
                className="min-w-0 flex-1 bg-transparent font-mono text-[11px] text-tx-primary focus:outline-none"
              />
              <span className="font-mono text-[11px] text-tx-faint">{'}}'}</span>
            </div>

            <label className="inline-flex items-center gap-1 text-[11px] text-tx-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={required}
                onChange={(e) => setRequired(e.target.checked)}
                className="h-3.5 w-3.5 accent-violet-500"
              />
              <span>{t('runner.jsonPath.required')}</span>
            </label>

            <label className="inline-flex items-center gap-1 text-[11px] text-tx-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={isSecret}
                onChange={(e) => setIsSecret(e.target.checked)}
                className="h-3.5 w-3.5 accent-violet-500"
              />
              <Lock className="h-3 w-3 text-amber-500" />
              <span>{t('runner.jsonPath.secret')}</span>
            </label>

            <label className="inline-flex items-center gap-1 text-[11px] text-tx-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={saveToEnvironment}
                onChange={(e) => setSaveToEnvironment(e.target.checked)}
                className="h-3.5 w-3.5 accent-violet-500"
              />
              <span>{t('runner.jsonPath.saveToEnv')}</span>
            </label>

            <button
              type="button"
              disabled={!targetVar.trim()}
              onClick={handleConfirmAdd}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-violet-600 px-2.5 text-[11px] font-semibold text-white hover:bg-violet-500 disabled:opacity-45 transition"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('runner.jsonPath.addExtractor')}</span>
            </button>
          </div>

          {addedFeedback && (
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              <span>{addedFeedback}</span>
            </div>
          )}
        </div>
      )}

      <div className="max-h-96 overflow-auto rounded-lg border border-line bg-element/40 p-2">
        {renderNode(parsed.value, [])}
        {truncatedTree && (
          <div className="mt-2 rounded bg-amber-500/10 px-2 py-1 text-[10px] text-amber-700 dark:text-amber-300">
            {t('runner.jsonPath.truncatedTree', { maxNodes: MAX_RENDERED_NODES })}
          </div>
        )}
      </div>
    </div>
  );
};

import React from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { t } from '../../i18n';
import { tryPrettyBody } from './reportFormatHelpers';

export interface StepTestAssertionResult {
  name: string;
  passed: boolean;
  error?: string;
}

interface StepTestsInspectorPanelProps {
  scriptErrorText?: string;
  testResults: StepTestAssertionResult[];
  emptyMessage: React.ReactNode;
  variant?: 'functional' | 'chained';
}

/** Shared step assertion & script error list used across Functional and Chained report inspectors. */
export const StepTestsInspectorPanel: React.FC<StepTestsInspectorPanelProps> = ({
  scriptErrorText,
  testResults,
  emptyMessage,
  variant = 'functional',
}) => {
  if (variant === 'chained') {
    return (
      <div className="space-y-2 rounded-xl border border-line bg-card p-3">
        {scriptErrorText && (
          <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-2 font-mono text-[11px] text-rose-600 dark:text-rose-300">
            {scriptErrorText}
          </div>
        )}
        {testResults.length === 0 ? (
          <div className="text-[11px] text-tx-muted">{emptyMessage}</div>
        ) : (
          testResults.map((item, idx) => (
            <div
              key={`${item.name}-${idx}`}
              className="flex items-start gap-2 rounded-lg border border-line bg-element/40 px-2.5 py-1.5"
            >
              {item.passed ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
              ) : (
                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
              )}
              <div className="min-w-0 flex-1">
                <div className="font-medium text-tx-primary">{item.name}</div>
                {item.error && <div className="font-mono text-[10px] text-rose-500">{item.error}</div>}
              </div>
            </div>
          ))
        )}
      </div>
    );
  }

  return (
    <>
      {scriptErrorText && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 font-mono text-[11px] text-rose-600 dark:text-rose-300">
          {scriptErrorText}
        </div>
      )}
      {testResults.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line p-5 text-center text-tx-muted">
          {emptyMessage}
        </div>
      ) : (
        <div className="space-y-2">
          {testResults.map((item, idx) => (
            <div
              key={idx}
              className={`rounded-lg border p-2.5 ${
                item.passed
                  ? 'border-emerald-500/25 bg-emerald-500/5'
                  : 'border-rose-500/30 bg-rose-500/5'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-tx-primary">{item.name}</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    item.passed
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {item.passed ? t('runner.reports.step.passBadge') : t('runner.reports.step.failBadge')}
                </span>
              </div>
              {!item.passed && item.error && (
                <div className="mt-1 font-mono text-[11px] text-rose-600 dark:text-rose-300">
                  {item.error}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
};

interface StepHeadersMapProps {
  title: string;
  headers: Record<string, string>;
  formatValue?: (headerKey: string, value: string) => string;
  layout?: 'table' | 'list';
}

/** Shared key/value header table or compact list for step request/response inspection. */
export const StepHeadersBlock: React.FC<StepHeadersMapProps> = ({
  title,
  headers,
  formatValue,
  layout = 'table',
}) => {
  const entries = Object.entries(headers || {});
  if (layout === 'list') {
    return (
      <div className="rounded-xl border border-line bg-card p-3">
        <div className="mb-1.5 font-semibold text-tx-primary">{title}</div>
        <div className="space-y-1 font-mono text-[11px]">
          {entries.map(([k, v]) => (
            <div key={k} className="flex gap-2">
              <span className="font-semibold text-tx-secondary">{k}:</span>
              <span className="break-all text-tx-muted">
                {formatValue ? formatValue(k, v) : v}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold text-tx-muted">{title}</div>
      <div className="overflow-x-auto rounded-lg border border-line bg-card">
        <table className="w-full text-left font-mono text-[11px]">
          <tbody className="divide-y divide-line">
            {entries.map(([k, v]) => (
              <tr key={k}>
                <td className="px-2 py-1 text-sky-500">{k}</td>
                <td className="px-2 py-1 text-tx-secondary break-all">
                  {formatValue ? formatValue(k, v) : v}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

interface StepBodyBlockProps {
  title: string;
  body: string;
  truncated?: boolean;
  variant?: 'table' | 'card';
}

/** Shared formatted request/response body `<pre>` block. */
export const StepBodyBlock: React.FC<StepBodyBlockProps> = ({
  title,
  body,
  truncated,
  variant = 'table',
}) => {
  if (variant === 'card') {
    return (
      <div className="rounded-xl border border-line bg-card p-3">
        <div className="mb-1.5 font-semibold text-tx-primary">{title}</div>
        <pre className="max-h-72 overflow-auto font-mono text-[11px] text-tx-primary whitespace-pre-wrap break-words">
          {tryPrettyBody(body)}
        </pre>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-tx-muted">
        <span>{title}</span>
        {truncated && <span className="text-amber-500">{t('runner.reports.step.truncatedCap')}</span>}
      </div>
      <pre className="max-h-96 overflow-auto rounded-lg border border-line bg-card p-2.5 font-mono text-[11px] text-tx-primary whitespace-pre-wrap break-all">
        {tryPrettyBody(body) || t('runner.reports.step.emptyBody')}
      </pre>
    </div>
  );
};

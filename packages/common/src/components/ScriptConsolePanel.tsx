import React, { useState } from 'react';
import { Check, Copy, Terminal } from 'lucide-react';
import type { ScriptConsoleEntry, ScriptConsoleLevel } from '../types/platform';
import { t } from '../i18n';

export interface ScriptConsolePanelProps {
  logs?: ScriptConsoleEntry[];
  compact?: boolean;
}

const LEVEL_STYLES: Record<ScriptConsoleLevel, string> = {
  log: 'border-line bg-element text-tx-secondary',
  info: 'border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-300',
  warn: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  error: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300',
  debug: 'border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-300',
};

function formatConsoleTimestamp(ts: number): string {
  try {
    const d = new Date(ts);
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const pad3 = (n: number) => String(n).padStart(3, '0');
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}.${pad3(d.getMilliseconds())}`;
  } catch {
    return '--:--:--';
  }
}

export const ScriptConsolePanel: React.FC<ScriptConsolePanelProps> = ({ logs, compact = false }) => {
  const [copied, setCopied] = useState(false);

  if (!logs || logs.length === 0) {
    return null;
  }

  const handleCopyAll = async () => {
    const text = logs
      .map((entry) => {
        const ts = formatConsoleTimestamp(entry.timestamp);
        const stage = entry.stage ? `[${entry.stage}] ` : '';
        return `${ts} ${stage}[${entry.level.toUpperCase()}] ${entry.message}`;
      })
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable in restricted test/browser contexts
    }
  };

  return (
    <div className={`rounded-xl border border-line bg-card shadow-sm ${compact ? 'p-3 space-y-2' : 'p-4 space-y-2.5'} text-xs`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Terminal className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
          <span className="font-semibold text-tx-primary">
            {t('response.console.heading', { count: logs.length })}
          </span>
          <span className="text-[11px] text-tx-muted">
            {t('response.console.sessionOnly')}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopyAll}
          className="flex items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1 text-[11px] text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
          title={t('response.console.copyTitle')}
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-500" />
              <span className="text-emerald-600 dark:text-emerald-400">{t('response.console.copied')}</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3 text-tx-muted" />
              <span>{t('response.console.copy')}</span>
            </>
          )}
        </button>
      </div>

      <div className="max-h-72 overflow-y-auto divide-y divide-line rounded-lg border border-line bg-surface/50 font-mono text-[11px]">
        {logs.map((entry, idx) => (
          <div key={`${entry.timestamp}_${idx}`} className="flex items-start gap-2 px-3 py-1.5 hover:bg-hover/40 transition">
            <span className="shrink-0 text-[10px] text-tx-faint pt-0.5 select-none">
              {formatConsoleTimestamp(entry.timestamp)}
            </span>
            {entry.stage && (
              <span className="shrink-0 rounded bg-element px-1.5 py-0.5 text-[10px] font-semibold uppercase text-tx-muted">
                {entry.stage === 'pre-request'
                  ? t('response.console.stagePre')
                  : t('response.console.stagePost')}
              </span>
            )}
            <span
              className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${LEVEL_STYLES[entry.level] || LEVEL_STYLES.log}`}
            >
              {entry.level}
            </span>
            <pre className="min-w-0 flex-1 whitespace-pre-wrap break-all text-tx-primary leading-relaxed">
              {entry.message}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
};

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, Copy, Eye, FolderOpen, RefreshCw, X } from 'lucide-react';
import { t } from '../../i18n';
import { tRich } from '../../i18n/rich';
import { useBackHandler } from '../../lib/backNavigation';
import { formatDateTimeOrFallback } from '../../lib/dateFormat';

export type ReportResolveChoice =
  | 'attach'
  | 'session'
  | 'open_existing'
  | 'save_copy'
  | 'replace'
  | 'cancel';

export type ReportResolvePrompt =
  | {
      type: 'name_match';
      kind: 'performance' | 'functional' | 'chained';
      reportTitle: string;
      targetType: 'collection' | 'folder' | 'request' | 'chain';
      collectionName: string;
      displayLabel: string;
      filename?: string;
    }
  | {
      type: 'duplicate_id';
      kind: 'performance' | 'functional' | 'chained';
      reportTitle: string;
      displayLabel: string;
      existingStartedAt?: number;
      incomingStartedAt?: number;
      filename?: string;
    };

interface ReportImportResolveModalProps {
  prompt: ReportResolvePrompt | null;
  onResolve: (choice: ReportResolveChoice) => void;
}

export const ReportImportResolveModal: React.FC<ReportImportResolveModalProps> = ({
  prompt,
  onResolve,
}) => {
  useBackHandler(Boolean(prompt), () => onResolve('cancel'), 45);

  useEffect(() => {
    if (!prompt) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onResolve('cancel');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [prompt, onResolve]);

  if (!prompt || typeof document === 'undefined') return null;

  const kindLabel =
    prompt.kind === 'functional'
      ? t('runner.tab.kindFunctional')
      : prompt.kind === 'chained'
        ? t('runner.tab.kindChained')
        : t('runner.tab.kindPerformance');

  const targetTypeLabel =
    prompt.type === 'name_match'
      ? prompt.targetType === 'chain'
        ? t('runner.reports.resolveModal.targetChain')
        : prompt.targetType === 'folder'
          ? t('runner.reports.resolveModal.targetFolder')
          : prompt.targetType === 'request'
            ? t('runner.reports.resolveModal.targetRequest')
            : t('runner.reports.resolveModal.targetCollection')
      : '';

  return createPortal(
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onResolve('cancel');
        }
      }}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
      data-modal="true"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-line bg-surface p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-line pb-3.5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-500 dark:text-amber-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-tx-primary">
                {prompt.type === 'name_match'
                  ? prompt.targetType === 'chain'
                    ? t('runner.reports.resolveModal.nameMatchChainTitle')
                    : t('runner.reports.resolveModal.nameMatchCollectionTitle')
                  : t('runner.reports.resolveModal.duplicateIdTitle')}
              </h3>
              <p className="mt-0.5 text-xs text-tx-muted">
                {tRich(
                  'runner.reports.resolveModal.subtitle',
                  { kind: kindLabel, title: prompt.reportTitle },
                  { title: (text) => <span className="font-medium text-tx-secondary">{text}</span> },
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onResolve('cancel')}
            className="rounded-lg p-1 text-tx-muted hover:bg-hover hover:text-tx-primary transition"
            aria-label={t('runner.reports.resolveModal.cancelAria')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {prompt.type === 'name_match' ? (
          <div className="mt-4 space-y-3 text-xs text-tx-secondary">
            <p className="leading-relaxed">
              {tRich(
                'runner.reports.resolveModal.nameMatchBody',
                {
                  targetType: targetTypeLabel,
                  source: prompt.filename || t('runner.reports.resolveModal.thisReport'),
                },
                {
                  file: (text) =>
                    prompt.filename ? <code className="font-mono text-tx-primary">{text}</code> : text,
                },
              )}
            </p>
            <div className="rounded-xl border border-line bg-card px-3.5 py-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-tx-muted">
                {t('runner.reports.resolveModal.matchedLabel', { targetType: targetTypeLabel })}
              </div>
              <div className="mt-0.5 font-semibold text-tx-primary">{prompt.displayLabel}</div>
            </div>
            <p className="text-[11px] text-tx-muted leading-relaxed">
              {t('runner.reports.resolveModal.nameMatchHint', { targetType: targetTypeLabel })}
            </p>

            <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => onResolve('cancel')}
                className="rounded-xl px-3.5 py-2 text-xs font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition"
              >
                {t('common.actions.cancel')}
              </button>
              <button
                type="button"
                onClick={() => onResolve('session')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 transition"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{t('runner.reports.resolveModal.openSessionOnly')}</span>
              </button>
              <button
                type="button"
                onClick={() => onResolve('attach')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-sm"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{t('runner.reports.resolveModal.attachAndSave')}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-3 text-xs text-tx-secondary">
            <p className="leading-relaxed">
              {tRich(
                'runner.reports.resolveModal.duplicateBody',
                { label: prompt.displayLabel },
                { target: (text) => <span className="font-semibold text-tx-primary">{text}</span> },
              )}
            </p>
            {(prompt.existingStartedAt || prompt.incomingStartedAt) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-line bg-card p-3 text-[11px]">
                <div>
                  <span className="text-tx-muted">{t('runner.reports.resolveModal.existingRun')}</span>
                  <div className="mt-0.5 font-medium text-tx-primary">
                    {prompt.existingStartedAt
                      ? formatDateTimeOrFallback(prompt.existingStartedAt, t('runner.reports.resolveModal.savedFallback'))
                      : t('runner.reports.resolveModal.savedFallback')}
                  </div>
                </div>
                <div>
                  <span className="text-tx-muted">{t('runner.reports.resolveModal.incomingFile')}</span>
                  <div className="mt-0.5 font-medium text-tx-primary">
                    {prompt.incomingStartedAt
                      ? formatDateTimeOrFallback(prompt.incomingStartedAt, t('runner.reports.resolveModal.importedFallback'))
                      : t('runner.reports.resolveModal.importedFallback')}
                  </div>
                </div>
              </div>
            )}

            <div className="pt-2 flex flex-col-reverse sm:flex-row sm:flex-wrap sm:items-center sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => onResolve('cancel')}
                className="rounded-xl px-3.5 py-2 text-xs font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition"
              >
                {t('common.actions.cancel')}
              </button>
              <button
                type="button"
                onClick={() => onResolve('open_existing')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
              >
                <FolderOpen className="h-3.5 w-3.5 text-sky-500" />
                <span>{t('runner.reports.resolveModal.openExisting')}</span>
              </button>
              <button
                type="button"
                onClick={() => onResolve('save_copy')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-sky-600 dark:text-sky-300 hover:bg-sky-500/20 transition"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{t('runner.reports.resolveModal.saveCopy')}</span>
              </button>
              <button
                type="button"
                onClick={() => onResolve('replace')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-500 transition shadow-sm"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t('runner.reports.resolveModal.replace')}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

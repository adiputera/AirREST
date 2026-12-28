/**
 * Pure renderer for the expanded full-screen response inspection modal.
 * Preserves parent positional hook ordering inside ResponseViewer.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  Clock,
  Code2,
  Cookie,
  Copy,
  Download,
  FileDown,
  FileText,
  FlaskConical,
  HardDrive,
  Minimize2,
} from 'lucide-react';
import { t } from '../../i18n';
import { tRich } from '../../i18n/rich';
import type { ApiResponse } from '../../types/api';
import { CodeEditor, type CodeEditorHandle } from '../editor/CodeEditor';
import { ScriptConsolePanel } from '../ScriptConsolePanel';
import {
  renderResponseCookiesTable,
  renderResponseHeadersTable,
  renderResponseTestsPanel,
  type ParsedSetCookieRow,
} from './ResponseTabPanels';

/**
 * Props for `renderResponseExpandedModal`.
 */
export interface ResponseExpandedModalProps {
  activeResponse: ApiResponse;
  effectiveActiveTab: 'body' | 'headers' | 'cookies' | 'scripts' | 'tests';
  setActiveTab: (tab: 'body' | 'headers' | 'cookies' | 'scripts' | 'tests') => void;
  hasCookiesTab: boolean;
  hasScriptsActivity: boolean;
  parsedSetCookies: ParsedSetCookieRow[];
  isJson: boolean;
  viewMode: 'pretty' | 'raw';
  setViewMode: (mode: 'pretty' | 'raw') => void;
  prettyJson: string;
  responseLanguage: 'json' | 'xml' | 'text';
  copied: boolean;
  downloadError: string | null;
  onDismissDownloadError: () => void;
  isSyntheticError: boolean;
  exampleEligible: boolean;
  saveExampleDisabledReason: string | null;
  isSavingExample: boolean;
  modalResponseEditorRef: React.RefObject<CodeEditorHandle | null>;
  getStatusBadge: (status: number, statusText: string) => React.ReactNode;
  formatBytes: (bytes: number) => string;
  resolveSafeImagePreviewSrc: (response: ApiResponse) => string | null;
  onCopy: () => void;
  onOpenSaveExample: () => void;
  onDownload: () => void;
  onClose: () => void;
}

/**
 * Renders the full-screen expanded response viewer modal overlay.
 *
 * @param props Active response data, tab/view state, helper callbacks, and close handler.
 * @return React node for the expanded modal dialog.
 */
export function renderResponseExpandedModal({
  activeResponse,
  effectiveActiveTab,
  setActiveTab,
  hasCookiesTab,
  hasScriptsActivity,
  parsedSetCookies,
  isJson,
  viewMode,
  setViewMode,
  prettyJson,
  responseLanguage,
  copied,
  downloadError,
  onDismissDownloadError,
  isSyntheticError,
  exampleEligible,
  saveExampleDisabledReason,
  isSavingExample,
  modalResponseEditorRef,
  getStatusBadge,
  formatBytes,
  resolveSafeImagePreviewSrc,
  onCopy,
  onOpenSaveExample,
  onDownload,
  onClose,
}: ResponseExpandedModalProps): React.ReactNode {
  return (
    <div
      data-modal="true"
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 md:p-6 animate-in fade-in duration-150"
    >
      <div className="flex flex-col w-full max-w-6xl h-[92vh] max-h-[960px] rounded-2xl border border-line bg-surface shadow-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3 bg-element/40 shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-bold uppercase tracking-wider text-tx-primary">{t('response.header.title')}</span>
            {getStatusBadge(activeResponse.status, activeResponse.statusText)}

            <div className="flex items-center gap-1 whitespace-nowrap font-mono text-xs text-tx-muted">
              <Clock className="h-3.5 w-3.5 text-tx-faint" />
              <span>{t('response.tests.durationMs', { ms: activeResponse.timeMs })}</span>
            </div>

            <div className="flex items-center gap-1 whitespace-nowrap font-mono text-xs text-tx-muted">
              <HardDrive className="h-3.5 w-3.5 text-tx-faint" />
              <span>{formatBytes(activeResponse.sizeBytes)}</span>
            </div>

            <div className="flex items-center gap-3 ml-2 border-l border-line pl-3 text-xs">
              <button
                type="button"
                onClick={() => setActiveTab('body')}
                className={`flex items-center gap-1 pb-0.5 border-b-2 font-medium transition ${
                  effectiveActiveTab === 'body'
                    ? 'border-sky-500 text-tx-primary font-semibold'
                    : 'border-transparent text-tx-muted hover:text-tx-secondary'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>{t('response.tabs.body')}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('headers')}
                className={`flex items-center gap-1 pb-0.5 border-b-2 font-medium transition ${
                  effectiveActiveTab === 'headers'
                    ? 'border-sky-500 text-tx-primary font-semibold'
                    : 'border-transparent text-tx-muted hover:text-tx-secondary'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>{t('response.tabs.headers')}</span>
                <span className="rounded-full bg-element px-1 text-[10px] text-tx-muted">
                  {Object.keys(activeResponse.headers || {}).length}
                </span>
              </button>
              {hasCookiesTab && (
                <button
                  type="button"
                  onClick={() => setActiveTab('cookies')}
                  className={`flex items-center gap-1 pb-0.5 border-b-2 font-medium transition ${
                    effectiveActiveTab === 'cookies'
                      ? 'border-sky-500 text-tx-primary font-semibold'
                      : 'border-transparent text-tx-muted hover:text-tx-secondary'
                  }`}
                >
                  <Cookie className="h-3.5 w-3.5" />
                  <span>{t('response.tabs.cookies')}</span>
                  <span className="rounded-full bg-element px-1 text-[10px] text-tx-muted">
                    {parsedSetCookies.length}
                  </span>
                </button>
              )}
              {hasScriptsActivity && (
                <button
                  type="button"
                  onClick={() => setActiveTab('scripts')}
                  className={`flex items-center gap-1 pb-0.5 border-b-2 font-medium transition ${
                    effectiveActiveTab === 'scripts'
                      ? 'border-sky-500 text-tx-primary font-semibold'
                      : 'border-transparent text-tx-muted hover:text-tx-secondary'
                  }`}
                >
                  <span>{t('response.tabs.scripts')}</span>
                </button>
              )}
              {activeResponse.testResults && activeResponse.testResults.length > 0 && (() => {
                const passed = activeResponse.testResults.filter((result) => result.passed).length;
                const total = activeResponse.testResults.length;
                const allPassed = passed === total;
                return (
                  <button
                    type="button"
                    onClick={() => setActiveTab('tests')}
                    className={`flex items-center gap-1 pb-0.5 border-b-2 font-medium transition ${
                      effectiveActiveTab === 'tests'
                        ? 'border-sky-500 text-tx-primary font-semibold'
                        : 'border-transparent text-tx-muted hover:text-tx-secondary'
                    }`}
                  >
                    <FlaskConical className="h-3.5 w-3.5" />
                    <span>{t('response.tabs.testResults')}</span>
                    <span
                      className={`rounded-full px-1 text-[10px] font-semibold ${
                        allPassed
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {passed}/{total}
                    </span>
                  </button>
                );
              })()}
            </div>

            {effectiveActiveTab === 'body' && isJson && (
              <div className="flex rounded-lg border border-line bg-element p-0.5 text-xs ml-1">
                <button
                  type="button"
                  onClick={() => setViewMode('pretty')}
                  className={`rounded px-2 py-0.5 transition ${
                    viewMode === 'pretty'
                      ? 'bg-card text-sky-600 dark:text-sky-400 font-semibold shadow-sm'
                      : 'text-tx-muted hover:text-tx-primary'
                  }`}
                >
                  {t('response.example.viewPretty')}
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('raw')}
                  className={`rounded px-2 py-0.5 transition ${
                    viewMode === 'raw'
                      ? 'bg-card text-sky-600 dark:text-sky-400 font-semibold shadow-sm'
                      : 'text-tx-muted hover:text-tx-primary'
                  }`}
                >
                  {t('response.example.viewRaw')}
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCopy}
              className="flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer"
              title={t('response.header.copyTitle')}
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400" />
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{t('response.console.copied')}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-tx-muted" />
                  <span>{t('response.console.copy')}</span>
                </>
              )}
            </button>

            {exampleEligible && (
              <button
                type="button"
                onClick={onOpenSaveExample}
                disabled={Boolean(saveExampleDisabledReason) || isSavingExample}
                className="flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-card disabled:hover:text-tx-secondary"
                title={saveExampleDisabledReason || t('response.exampleSave.title')}
              >
                <BookmarkPlus className="h-3.5 w-3.5 text-sky-500 dark:text-sky-400" />
                <span>{t('response.exampleSave.button')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onDownload}
              disabled={isSyntheticError}
              className="flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-card disabled:hover:text-tx-secondary"
              title={isSyntheticError ? t('response.download.disabledTitle') : t('response.download.title')}
            >
              <Download className="h-3.5 w-3.5 text-tx-muted" />
              <span>{t('response.download.button')}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold text-tx-primary hover:bg-hover transition cursor-pointer ml-1"
              title={t('response.modal.minimizeTitle')}
            >
              <Minimize2 className="h-3.5 w-3.5 text-tx-muted" />
              <span>{t('response.modal.minimizeButton')}</span>
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 p-5 overflow-auto bg-app">
          {downloadError && (
            <div className="mb-4 flex items-center justify-between rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-500 dark:text-rose-400" />
                <span>{downloadError}</span>
              </div>
              <button
                type="button"
                onClick={onDismissDownloadError}
                className="text-rose-500 dark:text-rose-400 hover:text-tx-primary transition"
              >
                ✕
              </button>
            </div>
          )}
          {effectiveActiveTab === 'body' ? (
            (() => {
              const modalImageSrc = resolveSafeImagePreviewSrc(activeResponse);
              if (modalImageSrc) {
                return (
                  <div className="flex min-h-[400px] h-full items-center justify-center overflow-auto rounded-xl border border-line bg-card/60 p-6">
                    <img
                      src={modalImageSrc}
                      alt={t('response.image.alt')}
                      className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
                    />
                  </div>
                );
              }
              if (activeResponse.isBinary) {
                return (
                  <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-line bg-card/40 p-8 text-center">
                    <FileDown className="h-10 w-10 text-amber-500" />
                    <p className="mt-3 text-sm font-semibold">
                      {t('response.binary.modalSummary', { size: formatBytes(activeResponse.sizeBytes) })}
                    </p>
                    <button
                      type="button"
                      onClick={onDownload}
                      className="mt-4 flex items-center gap-2 rounded-xl bg-sky-500 px-4 py-2 font-semibold text-xs text-white"
                    >
                      <Download className="h-4 w-4" />
                      <span>{t('response.binary.downloadFile')}</span>
                    </button>
                  </div>
                );
              }
              return (
                <CodeEditor
                  ref={modalResponseEditorRef}
                  value={viewMode === 'pretty' ? prettyJson : activeResponse.data}
                  readOnly={true}
                  language={responseLanguage}
                  height="100%"
                  className="h-full w-full"
                />
              );
            })()
          ) : effectiveActiveTab === 'scripts' ? (
            <div className="space-y-3 overflow-y-auto h-full pr-1">
              {activeResponse.scriptError && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-200">
                  {activeResponse.scriptError}
                </div>
              )}
              <ScriptConsolePanel logs={activeResponse.scriptLogs} />
            </div>
          ) : effectiveActiveTab === 'cookies' ? (
            renderResponseCookiesTable(parsedSetCookies, 'overflow-x-auto rounded-xl border border-line bg-surface')
          ) : effectiveActiveTab === 'tests' ? (
            renderResponseTestsPanel(activeResponse.testResults, 'space-y-2 overflow-y-auto h-full pr-1')
          ) : (
            renderResponseHeadersTable(activeResponse.headers, 'overflow-hidden rounded-xl border border-line bg-surface')
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line px-5 py-2.5 bg-element/30 text-xs text-tx-muted shrink-0">
          <span className="text-[11px]">
            {tRich('response.modal.footerHint', undefined, {
              kbd: (chunks) => (
                <kbd className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-[10px] text-tx-primary">
                  {chunks}
                </kbd>
              ),
              b: (chunks) => <b>{chunks}</b>,
            })}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-sky-500 hover:bg-sky-600 text-white font-medium px-4 py-1 text-xs transition shadow-sm cursor-pointer"
          >
            {t('response.example.collapse')}
          </button>
        </div>
      </div>
    </div>
  );
}

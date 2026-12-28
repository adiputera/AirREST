/**
 * Primary import source selection view supporting file dropzone, raw JSON paste,
 * and cURL command import tabs inside ImportModal.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileJson,
  Loader2,
  Terminal,
  Upload,
  X,
} from 'lucide-react';
import { t } from '../../i18n';
import { handleCodeEditorKeyDown } from '../../lib/editorHelper';

/**
 * Props for `ImportSourceInputStep`.
 */
export interface ImportSourceInputStepProps {
  activeImportTab: 'postman' | 'curl';
  onTabChange: (tab: 'postman' | 'curl') => void;
  jsonText: string;
  onJsonTextChange: (value: string) => void;
  curlText: string;
  onCurlTextChange: (value: string) => void;
  isImporting: boolean;
  errorMsg: string | null;
  successMsg: string | null;
  onChooseFileClick: (e?: React.MouseEvent) => void;
  onFileDrop: (e: React.DragEvent) => void;
  onClose: () => void;
  onImportPostman: () => void;
  onImportCurl: () => void;
}

/**
 * Renders the default Postman/file and cURL input tabs of ImportModal.
 *
 * @param props Active tab, editor contents, status messages, and action callbacks.
 * @return Import source input view element.
 */
export const ImportSourceInputStep: React.FC<ImportSourceInputStepProps> = ({
  activeImportTab,
  onTabChange,
  jsonText,
  onJsonTextChange: setJsonText,
  curlText,
  onCurlTextChange: setCurlText,
  isImporting,
  errorMsg,
  successMsg,
  onChooseFileClick: handleChooseFileClick,
  onFileDrop: handleFileDrop,
  onClose: handleModalClose,
  onImportPostman: handleImportPostman,
  onImportCurl: handleImportCurl,
}) => {
  return (
          <div>
            {/* Header */}
            <div className="flex items-center justify-between border-b border-line pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/10 text-sky-500 dark:text-sky-400 border border-sky-500/20">
                  <Upload className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-tx-primary">{t('import.main.title')}</h2>
                  <p className="text-xs text-tx-muted">{t('import.main.subtitle')}</p>
                </div>
              </div>
              <button
                onClick={handleModalClose}
                className="rounded-lg p-1.5 text-tx-muted hover:bg-hover hover:text-tx-primary transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Tab Selection */}
            <div className="mt-4 flex border-b border-line gap-4 text-xs font-medium text-tx-muted">
              <button
                onClick={() => onTabChange('postman')}
                className={`flex items-center gap-2 pb-2.5 transition border-b-2 ${
                  activeImportTab === 'postman'
                    ? 'border-sky-500 text-tx-primary font-semibold'
                    : 'border-transparent hover:text-tx-secondary'
                }`}
              >
                <FileJson className="h-4 w-4 text-sky-500 dark:text-sky-400" />
                <span>{t('import.main.tabFiles')}</span>
              </button>

              <button
                onClick={() => onTabChange('curl')}
                className={`flex items-center gap-2 pb-2.5 transition border-b-2 ${
                  activeImportTab === 'curl'
                    ? 'border-sky-500 text-tx-primary font-semibold'
                    : 'border-transparent hover:text-tx-secondary'
                }`}
              >
                <Terminal className="h-4 w-4 text-amber-500 dark:text-amber-400" />
                <span>{t('import.main.tabCurl')}</span>
              </button>
            </div>

            {/* Tab 1: Postman Collection or Environment */}
            {activeImportTab === 'postman' && (
              <div className="mt-4 space-y-4">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={handleChooseFileClick}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleChooseFileClick();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onDragEnter={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onDrop={handleFileDrop}
                  className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line bg-card/60 p-4 text-center transition hover:border-sky-500/50 hover:bg-hover focus:outline-none focus:ring-1 focus:ring-sky-500"
                >
                  <div className="flex items-center gap-2">
                      <FileJson className="h-5 w-5 text-sky-500 dark:text-sky-400" />
                    <span className="text-xs font-medium text-tx-secondary">
                      {t('import.main.dropzoneTitle')}
                    </span>
                  </div>
                  <span className="text-[11px] text-tx-faint">
                    {t('import.main.dropzoneSubtitle')}
                  </span>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-tx-secondary">
                    {t('import.main.pasteJsonLabel')}
                  </label>
                  <textarea
                    value={jsonText}
                    onChange={(e) => setJsonText(e.target.value)}
                    onKeyDown={(e) =>
                      handleCodeEditorKeyDown(e, {
                        onChange: (val) => setJsonText(val),
                      })
                    }
                    placeholder={t('import.main.pasteJsonPlaceholder')}
                    className="h-44 w-full rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition resize-none"
                  />
                </div>
              </div>
            )}

            {/* Tab 2: cURL Command */}
            {activeImportTab === 'curl' && (
              <div className="mt-4 space-y-4">
                <label className="block text-xs font-medium text-tx-secondary">
                  {t('import.main.pasteCurlLabel')}
                </label>

                <textarea
                  value={curlText}
                  onChange={(e) => setCurlText(e.target.value)}
                  onKeyDown={(e) =>
                    handleCodeEditorKeyDown(e, {
                      onChange: (val) => setCurlText(val),
                    })
                  }
                  placeholder={`curl -X POST "https://api.example.com/v1/resource" \\\n  -H "Authorization: Bearer token" \\\n  -d '{"name": "value"}'`}
                  className="h-52 w-full rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 transition resize-none"
                />
              </div>
            )}

            {/* Alerts */}
            {errorMsg && (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-600 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* Action buttons */}
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                onClick={handleModalClose}
                className="rounded-xl px-4 py-2 text-xs font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition"
              >
                {t('common.actions.cancel')}
              </button>
              {activeImportTab === 'postman' ? (
                <button
                  onClick={handleImportPostman}
                  disabled={isImporting}
                  className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 py-2 text-xs font-semibold text-white shadow-lg shadow-sky-500/20 hover:from-sky-400 hover:to-blue-500 active:scale-95 transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isImporting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      {t('import.batch.importingAndSyncing')}
                    </>
                  ) : (
                    <>
                      <Upload className="h-3.5 w-3.5" />
                      {t('import.main.importJsonButton')}
                    </>
                  )}
                </button>
              ) : (
                <button
                  onClick={handleImportCurl}
                  className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 px-5 py-2 text-xs font-semibold text-white shadow-lg shadow-amber-500/20 hover:from-amber-400 hover:to-orange-500 active:scale-95 transition"
                >
                  <Terminal className="h-3.5 w-3.5" />
                  {t('import.main.importToTabButton')}
                </button>
              )}
            </div>
          </div>
  );
};

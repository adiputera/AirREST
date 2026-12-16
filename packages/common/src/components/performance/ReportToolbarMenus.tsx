import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Database,
  Download,
  FileCode2,
  FileText,
  FlaskConical,
  History,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { t } from '../../i18n';
import type { MergedReportHistoryItem } from '../../types/api';
import {
  CloudReportHistoryDropdownContent,
  type CloudReportViewSyncProps,
} from './CloudReportSyncControls';

interface ReportHistoryMenuProps<T extends { id: string; startedAt: number; title: string }> {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  buttonLabel: string;
  historyIconClass?: string;
  buttonClassName?: string;
  dropdownWidthClass?: string;
  dropdownBgClass?: string;
  backdropZClass?: string;
  menuZClass?: string;
  dropdownTitle: string;
  accentBgClass: string;
  cloudSync?: CloudReportViewSyncProps<T>;
  recentReports: T[];
  activeReportId: string;
  onSelectHistoryReport: (item: T) => void;
  onDeleteHistoryReport: (reportId: string) => void;
  onImportReportFile?: () => void;
  importLabel?: string;
  importButtonClassName?: string;
  renderCloudTitle?: (item: MergedReportHistoryItem<T>) => React.ReactNode;
  renderCloudSubtitle: (item: MergedReportHistoryItem<T>) => React.ReactNode;
  renderLocalRows?: (args: { close: () => void }) => React.ReactNode;
  localSectionHeading?: string;
  emptyLocalMessage?: string;
  extraCloudSection?: {
    showAll: boolean;
    onToggleShowAll: () => void;
    items: MergedReportHistoryItem<T>[];
    isLoading?: boolean;
  };
  renderLocalRowBody: (item: T) => React.ReactNode;
  localRowActiveClass?: string;
  deleteButtonTitle?: string;
}

/** Shared run/report history dropdown supporting cloud merge items, local fallback list, and file import. */
export function ReportHistoryMenu<T extends { id: string; startedAt: number; title: string }>({
  open,
  onToggle,
  onClose,
  buttonLabel,
  historyIconClass = 'h-3.5 w-3.5',
  buttonClassName = 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition',
  dropdownWidthClass = 'w-80',
  dropdownBgClass = 'bg-surface',
  backdropZClass = 'z-20',
  menuZClass = 'z-30',
  dropdownTitle,
  accentBgClass,
  cloudSync,
  recentReports,
  activeReportId,
  onSelectHistoryReport,
  onDeleteHistoryReport,
  onImportReportFile,
  importLabel = t('runner.reports.menus.importLabelDefault'),
  importButtonClassName = 'mb-1.5 flex w-full items-center gap-2 rounded-lg border border-dashed border-sky-500/35 bg-sky-500/5 px-2.5 py-2 text-left text-xs font-medium text-sky-600 dark:text-sky-300 hover:bg-sky-500/15 transition',
  renderCloudTitle,
  renderCloudSubtitle,
  localSectionHeading,
  emptyLocalMessage = t('runner.reports.menus.emptyLocalDefault'),
  extraCloudSection,
  renderLocalRowBody,
  localRowActiveClass = 'bg-sky-500/15 text-tx-primary',
  deleteButtonTitle = t('runner.reports.menus.deleteButtonDefault'),
}: ReportHistoryMenuProps<T>) {
  return (
    <div className="relative">
      <button type="button" onClick={onToggle} className={buttonClassName}>
        <History className={historyIconClass} />
        <span>{buttonLabel}</span>
        <ChevronDown className="h-3 w-3 opacity-70" />
      </button>

      {open && (
        <>
          <div className={`fixed inset-0 ${backdropZClass}`} onClick={onClose} />
          <div
            className={`absolute right-0 top-full mt-1.5 ${menuZClass} ${dropdownWidthClass} max-h-80 overflow-y-auto rounded-xl border border-line ${dropdownBgClass} p-1.5 shadow-2xl`}
          >
            {onImportReportFile && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onImportReportFile();
                }}
                className={importButtonClassName}
              >
                <Upload className="h-3.5 w-3.5 shrink-0" />
                <span>{importLabel}</span>
              </button>
            )}

            {cloudSync ? (
              <CloudReportHistoryDropdownContent
                title={dropdownTitle}
                items={cloudSync.historyItems}
                activeReportId={activeReportId}
                accentBgClass={accentBgClass}
                cloudMode={cloudSync.cloudFeatureVisible && cloudSync.cloudMode}
                isLoadingCloud={cloudSync.isLoadingCloudHistory}
                loadingReportId={cloudSync.loadingCloudReportId}
                cloudError={cloudSync.cloudHistoryError}
                onRefreshCloud={cloudSync.onRefreshCloudHistory}
                onSelectItem={(item) => {
                  if (item.localReport) {
                    onClose();
                  }
                  cloudSync.onSelectHistoryItem(item);
                }}
                onDeleteItem={(item) => cloudSync.onDeleteHistoryItem(item)}
                canDeleteItem={cloudSync.canDeleteHistoryItem}
                renderTitle={renderCloudTitle}
                renderSubtitle={renderCloudSubtitle}
                extraCloudSection={extraCloudSection}
              />
            ) : (
              <>
                {localSectionHeading && (
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-tx-muted">
                    {localSectionHeading}
                  </div>
                )}
                {recentReports.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-tx-muted">
                    {emptyLocalMessage}
                  </div>
                ) : (
                  recentReports.map((item) => {
                    const isActive = item.id === activeReportId;
                    return (
                      <div
                        key={item.id}
                        className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition ${
                          isActive ? localRowActiveClass : 'hover:bg-hover text-tx-secondary'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectHistoryReport(item);
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          {renderLocalRowBody(item)}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteHistoryReport(item.id);
                          }}
                          className="rounded p-1 text-tx-muted hover:bg-rose-500/15 hover:text-rose-500"
                          title={deleteButtonTitle}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

interface ReportExportMenuProps {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  downloadIconClass?: string;
  menuWidthClass?: string;
  backdropZClass?: string;
  menuZClass?: string;
  onShareReport?: () => void;
  onExportHtml: () => void;
  htmlLabel?: string;
  onExportJson: () => void;
  jsonLabel?: string;
  jsonIcon?: 'download' | 'database';
  onExportJunitXml?: () => void;
  onExportMarkdown?: () => void;
  markdownLabel?: string;
  onCopyMarkdown?: () => void | Promise<void>;
  extraExportItems?: React.ReactNode;
}

/** Shared export menu supporting Share bundle, HTML, JSON, optional JUnit/Markdown/Copy, and extra format slots. */
export const ReportExportMenu: React.FC<ReportExportMenuProps> = ({
  open,
  onToggle,
  onClose,
  downloadIconClass = 'h-3.5 w-3.5',
  menuWidthClass = 'w-60',
  backdropZClass = 'z-20',
  menuZClass = 'z-30',
  onShareReport,
  onExportHtml,
  htmlLabel = t('runner.reports.menus.htmlReportDefault'),
  onExportJson,
  jsonLabel = t('runner.reports.menus.jsonResultsDefault'),
  jsonIcon = 'database',
  onExportJunitXml,
  onExportMarkdown,
  markdownLabel = t('runner.reports.menus.markdownDefault'),
  onCopyMarkdown,
  extraExportItems,
}) => {
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);

  return (
    <div className="flex items-center gap-1.5">
      {copiedMarkdown && (
        <span className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">
          <Check className="h-3.5 w-3.5" />
          <span>{t('runner.reports.menus.markdownCopied')}</span>
        </span>
      )}
      <div className="relative">
        <button
          type="button"
          onClick={onToggle}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
        >
          <Download className={downloadIconClass} />
          <span>{t('runner.reports.menus.exportButton')}</span>
          <ChevronDown className="h-3 w-3 opacity-70" />
        </button>

        {open && (
          <>
            <div className={`fixed inset-0 ${backdropZClass}`} onClick={onClose} />
            <div
              className={`absolute right-0 top-full mt-1.5 ${menuZClass} ${menuWidthClass} rounded-xl border border-line bg-surface p-1.5 shadow-2xl space-y-0.5 text-xs`}
            >
              {onShareReport && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onShareReport();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-medium text-sky-600 dark:text-sky-300 hover:bg-sky-500/10"
                >
                  <Share2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('runner.reports.menus.shareBundle')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onExportHtml();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-tx-secondary hover:bg-hover hover:text-tx-primary"
              >
                <FileCode2 className="h-3.5 w-3.5 text-sky-500" />
                <span>{htmlLabel}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onExportJson();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-tx-secondary hover:bg-hover hover:text-tx-primary"
              >
                {jsonIcon === 'download' ? (
                  <Download className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Database className="h-3.5 w-3.5 text-amber-500" />
                )}
                <span>{jsonLabel}</span>
              </button>
              {extraExportItems}
              {onExportJunitXml && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onExportJunitXml();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-tx-secondary hover:bg-hover hover:text-tx-primary"
                >
                  <FlaskConical className="h-3.5 w-3.5 text-emerald-500" />
                  <span>{t('runner.reports.menus.junitXml')}</span>
                </button>
              )}
              {onExportMarkdown && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onExportMarkdown();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-tx-secondary hover:bg-hover hover:text-tx-primary"
                >
                  <FileText className="h-3.5 w-3.5 text-violet-500" />
                  <span>{markdownLabel}</span>
                </button>
              )}
              {onCopyMarkdown && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    void Promise.resolve(onCopyMarkdown()).then(() => {
                      setCopiedMarkdown(true);
                      setTimeout(() => setCopiedMarkdown(false), 2000);
                    });
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-tx-secondary hover:bg-hover hover:text-tx-primary"
                >
                  <Copy className="h-3.5 w-3.5 text-violet-500" />
                  <span>{t('runner.reports.menus.copyMarkdown')}</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

interface ReportSyncErrorBannerProps {
  syncError?: string | null;
  onDismiss?: () => void;
  className?: string;
}

/** Shared dismissible cloud report sync error banner. */
export const ReportSyncErrorBanner: React.FC<ReportSyncErrorBannerProps> = ({
  syncError,
  onDismiss,
  className = 'mx-4 mt-3 flex items-center justify-between gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300 shrink-0',
}) => {
  if (!syncError) return null;
  return (
    <div className={className}>
      <span>{syncError}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="rounded p-0.5 hover:bg-rose-500/20"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};

interface ReportCommittedVarsBannersProps {
  updatedEnvVars?: string[];
  updatedCollectionVars?: string[];
  formatTemplateNames?: boolean;
  envLabel: string;
  collectionLabel: string;
  className?: string;
}

/** Shared banner strip displaying committed environment/collection variable updates after a run. */
export const ReportCommittedVarsBanners: React.FC<ReportCommittedVarsBannersProps> = ({
  updatedEnvVars,
  updatedCollectionVars,
  formatTemplateNames = false,
  envLabel,
  collectionLabel,
  className = 'flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs',
}) => {
  const formatList = (items: string[]) =>
    formatTemplateNames ? items.map((k) => `{{${k}}}`).join(', ') : items.join(', ');

  return (
    <>
      {updatedEnvVars && updatedEnvVars.length > 0 && (
        <div
          className={`${className} border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300`}
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>
            {envLabel}:{' '}
            <span className={formatTemplateNames ? 'font-mono font-semibold' : 'font-semibold'}>
              {formatList(updatedEnvVars)}
            </span>
          </span>
        </div>
      )}
      {updatedCollectionVars && updatedCollectionVars.length > 0 && (
        <div
          className={`${className} border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300`}
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>
            {collectionLabel}:{' '}
            <span className={formatTemplateNames ? 'font-mono font-semibold' : 'font-semibold'}>
              {formatList(updatedCollectionVars)}
            </span>
          </span>
        </div>
      )}
    </>
  );
};

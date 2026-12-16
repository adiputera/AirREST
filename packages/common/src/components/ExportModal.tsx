import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  FileJson,
  Info,
  X,
} from 'lucide-react';
import type { ApiRequest, Collection, CollectionItem, Environment } from '../types/api';
import type { PlatformAdapter } from '../types/platform';
import { exportPostmanCollection, exportPostmanEnvironment } from '../lib/postman';
import {
  exportCollectionAsHttp,
  exportFolderAsHttp,
  exportRequestAsHttp,
} from '../lib/httpFile';
import { exportHttpClientEnvironments } from '../lib/httpEnv';
import { resolveEffectiveFolderAuth, resolveEffectiveRequestAuth } from '../lib/authHeaders';
import { useApiStore } from '../store/useApiStore';
import { usePlatformAdapter } from '../context';
import { useBackHandler } from '../lib/backNavigation';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';

export type ExportModalTarget =
  | { kind: 'collection'; collection: Collection }
  | { kind: 'folder'; folder: CollectionItem; collection?: Collection }
  | { kind: 'request'; request: ApiRequest; itemName?: string }
  | { kind: 'environment'; environment: Environment; allEnvironments?: Environment[] };

export interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  target: ExportModalTarget | null;
}

type CollectionExportFormat = 'postman' | 'http';
type EnvironmentExportFormat = 'postman-env' | 'http-env';
type HttpFileExtension = 'http' | 'rest';

const MAX_PREVIEW_CHARS = 150_000;

function sanitizeSlug(rawName: string | undefined, fallback: string): string {
  const cleaned = String(rawName ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

async function saveTextWithAdapter(
  adapter: PlatformAdapter | null | undefined,
  filename: string,
  content: string,
  filters: Array<{ name: string; extensions: string[] }>,
  mimeType: string
): Promise<void> {
  if (adapter?.saveFile) {
    await adapter.saveFile(filename, content, {
      filters,
      mimeType,
    });
    return;
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Modal dialog for exporting Collections, Folders, Requests, or Environments
 * to Postman JSON, `.http`/`.rest` scripts, or `http-client.env.json`.
 */
export const ExportModal: React.FC<ExportModalProps> = ({ isOpen, onClose, target }) => {
  const runtimeAdapter = usePlatformAdapter();
  const collections = useApiStore((state) => state.collections);

  const [collectionFormat, setCollectionFormat] = useState<CollectionExportFormat>('postman');
  const [envFormat, setEnvFormat] = useState<EnvironmentExportFormat>('postman-env');
  const [httpExtension, setHttpExtension] = useState<HttpFileExtension>('http');
  const [includeVariables, setIncludeVariables] = useState(true);
  const [includeFolders, setIncludeFolders] = useState(true);
  const [includeDescriptions, setIncludeDescriptions] = useState(false);
  const [exportAllEnvs, setExportAllEnvs] = useState(false);
  const [redactSecrets, setRedactSecrets] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useBackHandler(isOpen && Boolean(target), onClose, 25);

  useEffect(() => {
    if (!isOpen || !target) return;
    setCopied(false);
    setErrorMsg(null);
    setIsSaving(false);
    setRedactSecrets(false);
    if (target.kind === 'collection') {
      setCollectionFormat('postman');
    } else if (target.kind === 'environment') {
      setEnvFormat('postman-env');
      setExportAllEnvs(false);
    }
  }, [isOpen, target]);

  useEffect(() => {
    if (!isOpen || !target) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, target, onClose]);

  const generated = useMemo<{
    content: string;
    filename: string;
    mimeType: string;
    filters: Array<{ name: string; extensions: string[] }>;
    isHttpFormat: boolean;
    error: string | null;
  }>(() => {
    if (!target) {
      return {
        content: '',
        filename: 'export.txt',
        mimeType: 'text/plain',
        filters: [],
        isHttpFormat: false,
        error: null,
      };
    }

    try {
      if (target.kind === 'collection') {
        const slug = sanitizeSlug(target.collection.name, 'collection');
        if (collectionFormat === 'postman') {
          const json = exportPostmanCollection(target.collection, { redactSecrets });
          return {
            content: json,
            filename: `${slug}-postman-v2.1.json`,
            mimeType: 'application/json',
            filters: [{ name: 'Postman Collection', extensions: ['json'] }],
            isHttpFormat: false,
            error: null,
          };
        }
        const httpText = exportCollectionAsHttp(target.collection, {
          includeVariables,
          includeFolders,
          includeDescriptions,
          redactSecrets,
        });
        return {
          content: httpText,
          filename: `${slug}.${httpExtension}`,
          mimeType: 'text/plain',
          filters: [{ name: 'HTTP Client File', extensions: [httpExtension, 'http', 'rest'] }],
          isHttpFormat: true,
          error: null,
        };
      }

      if (target.kind === 'folder') {
        const slug = sanitizeSlug(target.folder.name, 'folder');
        const resolvedFolderAuth = target.collection
          ? resolveEffectiveFolderAuth(target.folder, target.collection).effectiveAuth
          : undefined;
        const httpText = exportFolderAsHttp(target.folder, {
          includeVariables,
          includeFolders,
          includeDescriptions,
          collectionVariables: target.collection?.variables,
          inheritedAuth: resolvedFolderAuth,
          redactSecrets,
        });
        return {
          content: httpText,
          filename: `${slug}.${httpExtension}`,
          mimeType: 'text/plain',
          filters: [{ name: 'HTTP Client File', extensions: [httpExtension, 'http', 'rest'] }],
          isHttpFormat: true,
          error: null,
        };
      }

      if (target.kind === 'request') {
        const reqName = target.itemName || target.request.name;
        const slug = sanitizeSlug(reqName, 'request');
        const resolvedReqAuth = resolveEffectiveRequestAuth(target.request, collections).effectiveAuth;
        const httpText = exportRequestAsHttp(
          { ...target.request, name: reqName },
          { includeDescriptions, includeSeparator: false, inheritedAuth: resolvedReqAuth, redactSecrets }
        );
        return {
          content: httpText,
          filename: `${slug}.${httpExtension}`,
          mimeType: 'text/plain',
          filters: [{ name: 'HTTP Client File', extensions: [httpExtension, 'http', 'rest'] }],
          isHttpFormat: true,
          error: null,
        };
      }

      // kind === 'environment'
      const slug = sanitizeSlug(target.environment.name, 'environment');
      if (envFormat === 'postman-env') {
        const json = exportPostmanEnvironment(target.environment, { redactSecrets });
        return {
          content: json,
          filename: `${slug}-postman-environment.json`,
          mimeType: 'application/json',
          filters: [{ name: 'Postman Environment', extensions: ['json'] }],
          isHttpFormat: false,
          error: null,
        };
      }

      const envList =
        exportAllEnvs && target.allEnvironments && target.allEnvironments.length > 0
          ? target.allEnvironments
          : [target.environment];
      const httpEnvJson = exportHttpClientEnvironments(envList, { redactSecrets });
      return {
        content: httpEnvJson,
        filename: 'http-client.env.json',
        mimeType: 'application/json',
        filters: [{ name: 'HTTP Client Environment', extensions: ['json'] }],
        isHttpFormat: true,
        error: null,
      };
    } catch (err) {
      return {
        content: '',
        filename: 'export.txt',
        mimeType: 'text/plain',
        filters: [],
        isHttpFormat: false,
        error: err instanceof Error ? err.message : t('export.errors.previewFailed'),
      };
    }
  }, [
    target,
    collections,
    collectionFormat,
    envFormat,
    httpExtension,
    includeVariables,
    includeFolders,
    includeDescriptions,
    exportAllEnvs,
    redactSecrets,
  ]);

  if (!isOpen || !target) return null;

  const targetTitle =
    target.kind === 'collection'
      ? t('export.titles.collection', { name: target.collection.name })
      : target.kind === 'folder'
      ? t('export.titles.folder', { name: target.folder.name })
      : target.kind === 'request'
      ? t('export.titles.request', { name: target.itemName || target.request.name })
      : t('export.titles.environment', { name: target.environment.name });

  const previewText =
    generated.content.length > MAX_PREVIEW_CHARS
      ? `${generated.content.slice(0, MAX_PREVIEW_CHARS)}\n\n${t('export.previewTruncated')}`
      : generated.content;

  const hasCollectionVars =
    (target.kind === 'collection' && (target.collection.variables?.length || 0) > 0) ||
    (target.kind === 'folder' && (target.collection?.variables?.length || 0) > 0);

  const handleCopy = async () => {
    if (!generated.content || generated.error) return;
    try {
      await navigator.clipboard.writeText(generated.content);
      setCopied(true);
      setErrorMsg(null);
      setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('export.errors.clipboardFailed'));
    }
  };

  const handleSave = async () => {
    if (generated.error || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      await saveTextWithAdapter(
        runtimeAdapter,
        generated.filename,
        generated.content,
        generated.filters,
        generated.mimeType
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('export.errors.saveFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      data-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex w-full max-w-2xl max-h-[85vh] flex-col rounded-xl border border-line bg-card text-tx-primary shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-500 dark:text-sky-400">
              {generated.isHttpFormat ? (
                <FileCode2 className="h-4 w-4" />
              ) : (
                <FileJson className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-tx-primary">{targetTitle}</h2>
              <p className="text-[11px] text-tx-muted font-mono truncate">{generated.filename}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('export.closeAriaLabel')}
            className="rounded-lg p-1.5 text-tx-muted hover:bg-hover hover:text-tx-primary transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Format & Options */}
        <div className="border-b border-line bg-panel/40 px-5 py-3 space-y-3">
          {target.kind === 'collection' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-tx-secondary mr-1">{t('export.formatLabel')}</span>
              <button
                type="button"
                onClick={() => setCollectionFormat('postman')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition border ${
                  collectionFormat === 'postman'
                    ? 'border-sky-500 bg-sky-500/15 text-sky-500 dark:text-sky-300'
                    : 'border-line bg-panel text-tx-secondary hover:bg-hover'
                }`}
              >
                {t('export.formatPostmanCollection')}
              </button>
              <button
                type="button"
                onClick={() => setCollectionFormat('http')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition border ${
                  collectionFormat === 'http'
                    ? 'border-sky-500 bg-sky-500/15 text-sky-500 dark:text-sky-300'
                    : 'border-line bg-panel text-tx-secondary hover:bg-hover'
                }`}
              >
                {t('export.formatHttpFile')}
              </button>
            </div>
          )}

          {target.kind === 'environment' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-tx-secondary mr-1">{t('export.formatLabel')}</span>
              <button
                type="button"
                onClick={() => setEnvFormat('postman-env')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition border ${
                  envFormat === 'postman-env'
                    ? 'border-sky-500 bg-sky-500/15 text-sky-500 dark:text-sky-300'
                    : 'border-line bg-panel text-tx-secondary hover:bg-hover'
                }`}
              >
                {t('export.formatPostmanEnv')}
              </button>
              <button
                type="button"
                onClick={() => setEnvFormat('http-env')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition border ${
                  envFormat === 'http-env'
                    ? 'border-sky-500 bg-sky-500/15 text-sky-500 dark:text-sky-300'
                    : 'border-line bg-panel text-tx-secondary hover:bg-hover'
                }`}
              >
                {t('export.formatHttpEnv')}
              </button>
            </div>
          )}

          {(target.kind === 'folder' ||
            target.kind === 'request' ||
            (target.kind === 'collection' && collectionFormat === 'http')) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-tx-secondary">{t('export.extensionLabel')}</span>
                {(['http', 'rest'] as const).map((ext) => (
                  <button
                    key={ext}
                    type="button"
                    onClick={() => setHttpExtension(ext)}
                    className={`rounded px-2 py-0.5 font-mono text-[11px] border transition ${
                      httpExtension === ext
                        ? 'border-sky-500 bg-sky-500/15 text-sky-500 dark:text-sky-300'
                        : 'border-line bg-panel text-tx-muted hover:text-tx-primary'
                    }`}
                  >
                    .{ext}
                  </button>
                ))}
              </div>

              {(target.kind === 'collection' || target.kind === 'folder') && (
                <>
                  <label className="inline-flex items-center gap-1.5 text-tx-secondary cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeVariables}
                      onChange={(e) => setIncludeVariables(e.target.checked)}
                      disabled={target.kind === 'folder' && !hasCollectionVars}
                      className="rounded border-line-strong text-sky-500 focus:ring-sky-500"
                    />
                    <span>{t('export.includeVariables')}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-tx-secondary cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeFolders}
                      onChange={(e) => setIncludeFolders(e.target.checked)}
                      className="rounded border-line-strong text-sky-500 focus:ring-sky-500"
                    />
                    <span>{t('export.folderHeaders')}</span>
                  </label>
                </>
              )}

              <label className="inline-flex items-center gap-1.5 text-tx-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeDescriptions}
                  onChange={(e) => setIncludeDescriptions(e.target.checked)}
                  className="rounded border-line-strong text-sky-500 focus:ring-sky-500"
                />
                <span>{t('export.includeDescriptions')}</span>
              </label>
            </div>
          )}

          {target.kind === 'environment' &&
            envFormat === 'http-env' &&
            target.allEnvironments &&
            target.allEnvironments.length > 1 && (
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-1.5 text-tx-secondary cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={exportAllEnvs}
                    onChange={(e) => setExportAllEnvs(e.target.checked)}
                    className="rounded border-line-strong text-sky-500 focus:ring-sky-500"
                  />
                  <span>
                    {tRich(
                      'export.includeAllEnvs',
                      { count: target.allEnvironments.length },
                      { code: (content) => <code className="font-mono text-[11px]">{content}</code> },
                    )}
                  </span>
                </label>
              </div>
            )}

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5 text-tx-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={redactSecrets}
                onChange={(e) => setRedactSecrets(e.target.checked)}
                className="rounded border-line-strong text-sky-500 focus:ring-sky-500"
              />
              <span>
                {tRich('export.redactSecrets', undefined, {
                  code: (content) => <code className="font-mono text-[11px]">{content}</code>,
                })}
              </span>
            </label>
          </div>

          {((target.kind === 'environment' && envFormat === 'http-env') ||
            ((target.kind === 'collection' || target.kind === 'folder') &&
              (target.kind === 'folder' || collectionFormat === 'http') &&
              includeVariables &&
              hasCollectionVars)) && (
            <div className="flex items-start gap-2 rounded-lg border border-sky-500/20 bg-sky-500/5 px-3 py-2 text-[11px] text-sky-700 dark:text-sky-300">
              <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>
                {tRich('export.securitySafeguard', undefined, {
                  strong: (content) => <strong>{content}</strong>,
                  code: (content) => <code className="font-mono">{content}</code>,
                })}
              </span>
            </div>
          )}
        </div>

        {/* Preview */}
        <div className="flex-1 min-h-0 p-5 overflow-hidden flex flex-col gap-2">
          <div className="flex items-center justify-between text-[11px] text-tx-muted">
            <span>{t('export.previewHeading')}</span>
            <span className="font-mono">
              {t('export.previewStats', {
                lines: generated.content.split('\n').length,
                kb: (generated.content.length / 1024).toFixed(1),
              })}
            </span>
          </div>

          {(errorMsg || generated.error) && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500 dark:text-rose-300">
              {errorMsg || generated.error}
            </div>
          )}

          <pre className="flex-1 min-h-[200px] max-h-[42vh] overflow-auto rounded-lg border border-line bg-panel p-3.5 text-xs font-mono text-tx-primary whitespace-pre-wrap break-all select-all">
            {previewText || t('export.emptyPreview')}
          </pre>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-line bg-panel/40 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line bg-panel px-3.5 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
          >
            {t('common.actions.cancel')}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            disabled={!generated.content || Boolean(generated.error)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-3.5 py-1.5 text-xs font-medium text-tx-primary hover:bg-hover disabled:opacity-50 transition"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                <span>{t('auth.shared.copied')}</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-sky-500" />
                <span>{t('auth.shared.copy')}</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || Boolean(generated.error)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-50 transition"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isSaving ? t('export.saving') : t('export.saveFile')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

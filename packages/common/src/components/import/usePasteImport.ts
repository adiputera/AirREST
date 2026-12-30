/**
 * Clipboard/textarea paste import hook for ImportModal.
 * Routes pasted content through the shared `importHandlers` registry so batch
 * file review and direct paste stay in complete format parity.
 *
 * @author Yusuf F. Adiputera
 */

import type React from 'react';
import { t } from '../../i18n';
import {
  DEFAULT_IMPORT_FORMAT_HANDLERS,
  resolveImportFormatHandler,
} from '../../lib/importHandlers';
import {
  MAX_IMPORT_FILE_BYTES,
  captureImportTarget,
  getImportUtf8ByteLength,
  type ImportTargetBinding,
} from '../../lib/importBatch';
import { hasScopePermission } from '../../lib/jwt';
import { parseShareableReportJson } from '../../lib/reportShare';
import {
  compareCollections,
  compareEnvironments,
  type CollectionDiffSummary,
  type EnvironmentDiffSummary,
} from '../../lib/requestDiff';
import type { Collection, Environment } from '../../types/api';
import type { OpenedFileResult } from '../../types/platform';

/**
 * Conflict modal payload passed back to ImportModal when a pasted item collides with an existing record.
 */
export type PasteImportConflict =
  | {
      type: 'collection';
      existingCol: Collection;
      incomingCol: Collection;
      diff: CollectionDiffSummary;
    }
  | {
      type: 'environment';
      existingEnv: Environment;
      incomingEnv: Environment;
      diff: EnvironmentDiffSummary;
    };

/**
 * Minimal store shape required by `usePasteImport`.
 */
export interface PasteImportStoreState {
  collections: Collection[];
  environments: Environment[];
  workspaceMode: 'offline' | 'cloud';
  activeOfflineWorkspaceId?: string;
  isSwitchingWorkspace?: boolean;
  getCloudSessionGeneration?: () => number;
  cloudConfig: {
    apiUrl?: string;
    token?: string;
    user?: { id?: string; role?: string } | null;
    activeScope?: { id?: string; type?: 'workspace' | 'project' | 'offline_workspace'; role?: string } | null;
  };
}

/**
 * Minimal report importer interface required by `usePasteImport`.
 */
export interface PasteReportImporter {
  importParsedReport?: (
    parsed: ReturnType<typeof parseShareableReportJson>,
    meta: { filename: string }
  ) => Promise<{ ok: boolean; cancelled?: boolean; message?: string; error?: string }>;
  importReportContent: (
    rawContent: string,
    meta: { filename: string }
  ) => Promise<{ ok: boolean; cancelled?: boolean; message?: string; error?: string }>;
}

/**
 * Dependencies injected into `usePasteImport`.
 */
export interface UsePasteImportParams {
  jsonText: string;
  setJsonText: (value: string) => void;
  activeStore: { getState: () => PasteImportStoreState };
  reportImporter: PasteReportImporter;
  addCollection: (col: Collection, options?: { target?: ImportTargetBinding }) => void | Promise<unknown>;
  addEnvironment: (env: Environment, options?: { target?: ImportTargetBinding }) => void | Promise<unknown>;
  openFilesIntoReview: (files: OpenedFileResult[], mode: 'replace' | 'append') => void;
  setConflict: (conflict: PasteImportConflict | null) => void;
  setIsImporting: (importing: boolean) => void;
  setErrorMsg: (msg: string | null) => void;
  setSuccessMsg: (msg: string | null) => void;
  handleModalClose: () => void;
  importRunIdRef: React.MutableRefObject<number>;
  activeTargetRef: React.MutableRefObject<ImportTargetBinding | null>;
  batchImportedIdsRef: React.MutableRefObject<Set<string>>;
  closeTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  isMountedRef: React.MutableRefObject<boolean>;
  isOpenRef: React.MutableRefObject<boolean>;
  clearCloseTimer: () => void;
  invalidateActiveRun: () => void;
  isRunCurrent: (runId: number, target: ImportTargetBinding | null) => boolean;
}

/**
 * Generates a lightweight unique ID for transient paste-parsed items.
 *
 * @return Generated ID string.
 */
function generatePasteItemId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `paste-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Determines a virtual filename hint for pasted text so handlers behave accurately.
 *
 * @param handlerId Resolved handler ID.
 * @param text Raw pasted text.
 * @return Virtual filename string.
 */
function virtualFilenameForPaste(handlerId: string, text: string): string {
  const trimmed = text.trim();
  if (handlerId === 'airrest-report') return 'pasted.airrest-report.json';
  if (handlerId === 'http-env') return 'http-client.env.json';
  if (handlerId === 'http') return 'pasted.http';
  if (handlerId === 'openapi') return trimmed.startsWith('{') ? 'pasted.openapi.json' : 'pasted.openapi.yaml';
  return 'pasted.json';
}

/**
 * Provides the unified paste-import action backed by the shared format handler registry.
 *
 * @param params Store accessors, refs, and modal callbacks.
 * @return Object exposing `handleImportPastedContent`.
 */
export function usePasteImport({
  jsonText,
  setJsonText,
  activeStore,
  reportImporter,
  addCollection,
  addEnvironment,
  openFilesIntoReview,
  setConflict,
  setIsImporting,
  setErrorMsg,
  setSuccessMsg,
  handleModalClose,
  importRunIdRef,
  activeTargetRef,
  batchImportedIdsRef,
  closeTimerRef,
  isMountedRef,
  isOpenRef,
  clearCloseTimer,
  invalidateActiveRun,
  isRunCurrent,
}: UsePasteImportParams) {
  const handleImportPastedContent = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!jsonText.trim()) {
      setErrorMsg(t('import.errors.pasteOrSelectFirst'));
      return;
    }
    if (getImportUtf8ByteLength(jsonText) > MAX_IMPORT_FILE_BYTES) {
      setErrorMsg(t('import.errors.maxSizeExceeded'));
      return;
    }

    const runId = ++importRunIdRef.current;
    const target = captureImportTarget(activeStore.getState());
    activeTargetRef.current = target;

    setIsImporting(true);
    batchImportedIdsRef.current = new Set();

    try {
      const liveState = activeStore.getState();
      const trimmed = jsonText.trim();
      const probeFilename = trimmed.startsWith('{') ? 'pasted.json' : 'pasted';
      const handler = resolveImportFormatHandler(
        { filename: probeFilename, content: jsonText },
        DEFAULT_IMPORT_FORMAT_HANDLERS
      );

      if (!handler) {
        invalidateActiveRun();
        setErrorMsg(t('import.errors.unrecognizedFormat'));
        return;
      }

      const virtualFilename = virtualFilenameForPaste(handler.id, jsonText);

      // Delegate AirREST reports directly to the interactive report importer flow.
      if (handler.id === 'airrest-report') {
        const parsedReport = parseShareableReportJson(jsonText);
        const reportRes = typeof reportImporter.importParsedReport === 'function'
          ? await reportImporter.importParsedReport(parsedReport, { filename: virtualFilename })
          : await reportImporter.importReportContent(jsonText, { filename: virtualFilename });
        if (!isRunCurrent(runId, target)) return;
        if (reportRes.cancelled) return;
        if (!reportRes.ok) {
          setErrorMsg(reportRes.error || t('import.errors.reportJsonFailed'));
          return;
        }
        setSuccessMsg(reportRes.message || t('import.success.reportImported'));
        clearCloseTimer();
        closeTimerRef.current = setTimeout(() => {
          if (!isRunCurrent(runId, target)) return;
          setJsonText('');
          handleModalClose();
        }, 900);
        return;
      }

      const canWriteCollection = hasScopePermission(
        liveState.cloudConfig.activeScope,
        'collection:write',
        liveState.workspaceMode,
        liveState.cloudConfig.user?.role
      );
      const canWriteEnvironment = hasScopePermission(
        liveState.cloudConfig.activeScope,
        'env:write',
        liveState.workspaceMode,
        liveState.cloudConfig.user?.role
      );

      const seenCollectionNames = new Set(
        liveState.collections.map((c) => String(c.name ?? '').trim().toLowerCase()).filter(Boolean)
      );
      const seenEnvironmentNames = new Set(
        liveState.environments.map((e) => String(e.name ?? '').trim().toLowerCase()).filter(Boolean)
      );

      // Parse with write flags enabled to accurately detect multi-item payloads before permission gates.
      const items = handler.parseToBatchItems(
        { filename: virtualFilename, content: jsonText },
        {
          canWriteCollection: true,
          canWriteEnvironment: true,
          seenCollectionNames,
          seenEnvironmentNames,
          generateId: generatePasteItemId,
        }
      );

      if (items.length === 0) {
        invalidateActiveRun();
        setErrorMsg(t('import.errors.unrecognizedFormat'));
        return;
      }

      // Multi-item payloads (e.g., multi-env http-client.env.json or multi-server OpenAPI 3.x specs)
      // open directly in the batch review checklist so users can pick what to import.
      if (items.length > 1) {
        invalidateActiveRun();
        openFilesIntoReview([{ filename: virtualFilename, content: jsonText }], 'replace');
        return;
      }

      const single = items[0];

      if (single.type === 'environment' && single.parsedEnvironment) {
        if (!canWriteEnvironment) {
          setErrorMsg(t('import.errors.noEnvWritePerm'));
          return;
        }
        const incomingEnv = single.parsedEnvironment;
        const existingEnv = liveState.environments.find(
          (e) =>
            String(e.name ?? '').trim().toLowerCase() ===
            String(incomingEnv.name ?? '').trim().toLowerCase()
        );
        if (existingEnv) {
          const diff = compareEnvironments(existingEnv, incomingEnv);
          setConflict({
            type: 'environment',
            existingEnv,
            incomingEnv,
            diff,
          });
          return;
        }
        await addEnvironment(incomingEnv, { target });
        if (!isRunCurrent(runId, target)) return;
        setSuccessMsg(
          handler.id === 'http-env'
            ? t('import.success.httpEnvImported', { name: incomingEnv.name })
            : t('import.success.postmanEnvImported', { name: incomingEnv.name })
        );
        clearCloseTimer();
        closeTimerRef.current = setTimeout(() => {
          if (!isRunCurrent(runId, target)) return;
          setJsonText('');
          handleModalClose();
        }, 900);
        return;
      }

      if (single.type === 'collection' && single.parsedCollection) {
        if (!canWriteCollection) {
          setErrorMsg(t('import.errors.noColWritePerm'));
          return;
        }
        const incomingCol = single.parsedCollection;
        if (handler.id === 'http' && (incomingCol.items?.length ?? 0) === 0) {
          invalidateActiveRun();
          setErrorMsg(t('import.errors.noHttpRequestsFound'));
          return;
        }
        const existingCol = liveState.collections.find(
          (c) =>
            String(c.name ?? '').trim().toLowerCase() ===
            String(incomingCol.name ?? '').trim().toLowerCase()
        );
        if (existingCol) {
          const diff = compareCollections(existingCol, incomingCol);
          setConflict({
            type: 'collection',
            existingCol,
            incomingCol,
            diff,
          });
          return;
        }
        await addCollection(incomingCol, { target });
        if (!isRunCurrent(runId, target)) return;

        const notes: string[] = [];
        if (single.skippedExamplesCount && single.skippedExamplesCount > 0) {
          notes.push(
            t('import.notes.skippedExamples', {
              count: single.skippedExamplesCount,
              noun:
                single.skippedExamplesCount === 1
                  ? t('import.notes.exampleSingular')
                  : t('import.notes.examplePlural'),
              reason:
                single.skippedExamplesReasons && single.skippedExamplesReasons.length > 0
                  ? `: ${single.skippedExamplesReasons[0]}`
                  : '',
            })
          );
        }
        if (single.importWarnings && single.importWarnings.length > 0) {
          const warnLabel =
            single.importWarnings.length === 1
              ? t('import.batch.warningSingle', { count: single.importWarnings.length })
              : t('import.batch.warningPlural', { count: single.importWarnings.length });
          notes.push(`${warnLabel}: ${single.importWarnings[0]}`);
        }
        const notesSuffix = notes.length > 0 ? ` (${notes.join('; ')})` : '';

        if (handler.id === 'http') {
          const count = incomingCol.items?.length ?? 0;
          setSuccessMsg(
            t('import.success.httpCollectionImported', {
              name: incomingCol.name,
              count,
              warnNote: notesSuffix,
            })
          );
        } else if (handler.id === 'openapi') {
          setSuccessMsg(
            t('import.success.openApiCollectionImported', {
              name: incomingCol.name,
              notes: notesSuffix,
            })
          );
        } else {
          setSuccessMsg(
            t('import.success.postmanCollectionImported', {
              name: incomingCol.name,
              notes: notesSuffix,
            })
          );
        }

        clearCloseTimer();
        closeTimerRef.current = setTimeout(() => {
          if (!isRunCurrent(runId, target)) return;
          setJsonText('');
          handleModalClose();
        }, 900);
        return;
      }

      invalidateActiveRun();
      setErrorMsg(t('import.errors.unrecognizedFormat'));
    } catch (err: unknown) {
      if (!isRunCurrent(runId, target)) return;
      setErrorMsg(err instanceof Error ? err.message : t('import.errors.postmanParseFailed'));
    } finally {
      if (importRunIdRef.current === runId && isMountedRef.current && isOpenRef.current) {
        setIsImporting(false);
      }
    }
  };

  return { handleImportPastedContent };
}

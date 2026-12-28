import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useApiStore } from '../store/useApiStore';
import { useStoreContext } from '../store/storeContext';
import { parseCurlCommand } from '../lib/curl';
import {
  importPostmanCollectionWithSummary,
  importPostmanEnvironment,
  detectPostmanJsonType,
} from '../lib/postman';
import {
  ImportBatchItem,
  ImportBatchItemOutcome,
  ImportBatchStats,
  ImportTargetBinding,
  captureImportTarget,
  getImportTargetKey,
  isImportTargetMatching,
  parseImportBatchFiles,
  recomputeBatchConflicts,
  toggleImportBatchItem,
  toggleAllImportBatchItems,
  getImportBatchSelectionSummary,
  formatBatchImportSummary,
  isImportCandidateFile,
  readBrowserFiles,
  MAX_IMPORT_FILE_BYTES,
  getImportUtf8ByteLength,
} from '../lib/importBatch';
import { isStrictHttpFileText, parseHttpFile } from '../lib/httpFile';
import { isHttpClientEnvJson, importHttpClientEnvironments } from '../lib/httpEnv';
import {
  compareCollections,
  generateCopyCollectionName,
  cloneCollectionWithNewIds,
  CollectionDiffSummary,
  compareEnvironments,
  generateCopyEnvironmentName,
  cloneEnvironmentWithNewIds,
  EnvironmentDiffSummary,
} from '../lib/requestDiff';
import { Collection, Environment } from '../types/api';
import { OpenedFileResult } from '../types/platform';
import { canModifyCollection, canModifyEnvironment, hasScopePermission } from '../lib/jwt';
import { usePlatformAdapter } from '../context';
import { useBackHandler } from '../lib/backNavigation';
import {
  queueInitialRequestEditorSection,
  resolveInitialCurlSection,
} from './requestEditorSectionState';
import { parseShareableReportJson } from '../lib/reportShare';
import { ReportImportResolveModal } from './performance/ReportImportResolveModal';
import { useReportImporter } from './performance/useReportImporter';
import { useImportFileIngestion } from './import/useImportFileIngestion';
import { EnvironmentConflictStep } from './import/EnvironmentConflictStep';
import { CollectionConflictStep } from './import/CollectionConflictStep';
import { BatchImportChecklistStep } from './import/BatchImportChecklistStep';
import { ImportSourceInputStep } from './import/ImportSourceInputStep';
import { t } from '../i18n';

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialFiles?: OpenedFileResult[] | null;
}

export const ImportModal: React.FC<ImportModalProps> = ({ isOpen, onClose, initialFiles }) => {
  const runtimeAdapter = usePlatformAdapter();
  const contextStore = useStoreContext();
  const activeStore = contextStore || useApiStore;
  const reportImporter = useReportImporter();
  const [activeImportTab, setActiveImportTab] = useState<'postman' | 'curl'>('postman');
  const [jsonText, setJsonText] = useState('');
  const [curlText, setCurlText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const collections = activeStore((state) => state.collections);
  const addCollection = activeStore((state) => state.addCollection);
  const replaceCollection = activeStore((state) => state.replaceCollection);
  const environments = activeStore((state) => state.environments);
  const addEnvironment = activeStore((state) => state.addEnvironment);
  const replaceEnvironment = activeStore((state) => state.replaceEnvironment);
  const createTab = activeStore((state) => state.createTab);
  const workspaceMode = activeStore((state) => state.workspaceMode);
  const cloudConfig = activeStore((state) => state.cloudConfig);

  const [conflict, setConflict] = useState<
    | {
        type: 'collection';
        existingCol: Collection;
        incomingCol: Collection;
        diff: CollectionDiffSummary;
        batchItemId?: string;
      }
    | {
        type: 'environment';
        existingEnv: Environment;
        incomingEnv: Environment;
        diff: EnvironmentDiffSummary;
        batchItemId?: string;
      }
    | null
  >(null);
  const [isResolvingConflict, setIsResolvingConflict] = useState(false);
  const [batchItems, setBatchItems] = useState<ImportBatchItem[] | null>(null);
  const [batchQueue, setBatchQueue] = useState<ImportBatchItem[]>([]);
  const [batchStats, setBatchStats] = useState<ImportBatchStats | null>(null);
  const [isBatchConflict, setIsBatchConflict] = useState(false);
  const [openedFromInitialFiles, setOpenedFromInitialFiles] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const masterCheckboxRef = useRef<HTMLInputElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const batchImportedIdsRef = useRef<Set<string>>(new Set());
  const isMountedRef = useRef(true);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const importRunIdRef = useRef(0);
  const modalOpenGenRef = useRef(0);
  const activeTargetRef = useRef<ImportTargetBinding | null>(null);
  const retryCopyDraftRef = useRef<{
    targetKey: string;
    batchItemId?: string;
    id: string;
    name: string;
  } | null>(null);
  const isImportingRef = useRef(isImporting);
  isImportingRef.current = isImporting;
  const isResolvingConflictRef = useRef(isResolvingConflict);
  isResolvingConflictRef.current = isResolvingConflict;

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const cancelReportPromptRef = useRef(reportImporter.cancelPendingPrompt);
  cancelReportPromptRef.current = reportImporter.cancelPendingPrompt;

  const invalidateActiveRun = useCallback(() => {
    importRunIdRef.current += 1;
    activeTargetRef.current = null;
    clearCloseTimer();
    cancelReportPromptRef.current?.();
  }, [clearCloseTimer]);

  const isRunCurrent = useCallback(
    (runId: number, target: ImportTargetBinding | null): boolean => {
      if (!target || !isMountedRef.current || !isOpenRef.current) return false;
      if (importRunIdRef.current !== runId) return false;
      return isImportTargetMatching(activeStore.getState(), target);
    },
    [activeStore]
  );

  const resetModalState = useCallback(() => {
    modalOpenGenRef.current += 1;
    invalidateActiveRun();
    batchImportedIdsRef.current.clear();
    retryCopyDraftRef.current = null;
    setConflict(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsImporting(false);
    setIsResolvingConflict(false);
    setBatchItems(null);
    setBatchQueue([]);
    setBatchStats(null);
    setIsBatchConflict(false);
    setOpenedFromInitialFiles(false);
  }, [invalidateActiveRun]);

  const handleModalClose = useCallback(() => {
    resetModalState();
    onClose();
  }, [resetModalState, onClose]);

  const openFilesIntoReview = useCallback(
    (files: OpenedFileResult[], mode: 'replace' | 'append') => {
      if (files.length === 0 || !isMountedRef.current || !isOpenRef.current) return;
      if (isImportingRef.current || isResolvingConflictRef.current) return;
      const liveState = activeStore.getState();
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

      setBatchItems((prev) => {
        const existingBatch = mode === 'append' && prev ? prev : [];
        const parsed = parseImportBatchFiles(files, {
          existingCollections: liveState.collections,
          existingEnvironments: liveState.environments,
          canWriteCollection,
          canWriteEnvironment,
          existingBatchItems: existingBatch,
        });
        const combined = mode === 'append' ? [...existingBatch, ...parsed] : parsed;
        const targetKey = getImportTargetKey(captureImportTarget(liveState));
        return recomputeBatchConflicts(combined, liveState.collections, liveState.environments, targetKey);
      });
      setActiveImportTab('postman');
      setErrorMsg(null);
      setSuccessMsg(null);
    },
    [activeStore]
  );

  useEffect(() => {
    if (!isOpen) {
      resetModalState();
      return;
    }
    if (initialFiles && initialFiles.length > 0) {
      setOpenedFromInitialFiles(true);
      openFilesIntoReview(initialFiles, 'replace');
    }
  }, [isOpen, initialFiles, openFilesIntoReview, resetModalState]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      invalidateActiveRun();
    };
  }, [invalidateActiveRun]);

  const activeOfflineWorkspaceId = activeStore((state) => state.activeOfflineWorkspaceId);
  useEffect(() => {
    if (!isOpen) return;
    if (activeTargetRef.current && !isImportTargetMatching(activeStore.getState(), activeTargetRef.current)) {
      invalidateActiveRun();
      setIsImporting(false);
      setIsResolvingConflict(false);
      setConflict(null);
      setBatchQueue([]);
      setBatchStats(null);
      setIsBatchConflict(false);
      setErrorMsg(t('import.errors.workspaceChanged'));
    }
  }, [
    isOpen,
    workspaceMode,
    activeOfflineWorkspaceId,
    cloudConfig.activeScope?.id,
    cloudConfig.activeScope?.type,
    cloudConfig.user?.id,
    cloudConfig.apiUrl,
    activeStore,
    invalidateActiveRun,
  ]);

  useEffect(() => {
    if (!isOpen || !batchItems || isImporting || isResolvingConflict) return;
    const liveState = activeStore.getState();
    const targetKey = getImportTargetKey(captureImportTarget(liveState));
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
    setBatchItems((prev) => {
      if (!prev) return prev;
      const next = recomputeBatchConflicts(prev, collections, environments, targetKey, {
        canWriteCollection,
        canWriteEnvironment,
      });
      const changed = next.some((item, idx) => item !== prev[idx]);
      return changed ? next : prev;
    });
  }, [
    isOpen,
    batchItems,
    isImporting,
    isResolvingConflict,
    collections,
    environments,
    workspaceMode,
    activeOfflineWorkspaceId,
    cloudConfig.activeScope,
    cloudConfig.user?.role,
    activeStore,
  ]);

  useEffect(() => {
    if (!masterCheckboxRef.current || !batchItems) return;
    const summary = getImportBatchSelectionSummary(batchItems);
    masterCheckboxRef.current.indeterminate =
      summary.selected > 0 && summary.selected < summary.selectable;
  }, [batchItems]);

  useEffect(() => {
    if (!isOpen || conflict || activeImportTab !== 'postman') return;

    const handleModalFilePaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented) return;
      const pastedFiles = Array.from(event.clipboardData?.files || []).filter(isImportCandidateFile);
      if (pastedFiles.length === 0) return;

      event.preventDefault();
      event.stopPropagation();
      if (isImportingRef.current || isResolvingConflictRef.current) return;
      const openGen = modalOpenGenRef.current;
      void readBrowserFiles(pastedFiles).then((opened) => {
        if (
          !isMountedRef.current ||
          !isOpenRef.current ||
          modalOpenGenRef.current !== openGen ||
          isImportingRef.current ||
          isResolvingConflictRef.current
        ) {
          return;
        }
        if (opened.length > 0) {
          openFilesIntoReview(opened, batchItems ? 'append' : 'replace');
        }
      });
    };

    window.addEventListener('paste', handleModalFilePaste, true);
    return () => {
      window.removeEventListener('paste', handleModalFilePaste, true);
    };
  }, [isOpen, conflict, activeImportTab, batchItems, openFilesIntoReview]);

  useBackHandler(isOpen, () => {
    if (isImporting || isResolvingConflict) return;
    if (conflict) {
      invalidateActiveRun();
      retryCopyDraftRef.current = null;
      setConflict(null);
      setBatchQueue([]);
      setBatchStats(null);
      setIsBatchConflict(false);
      setErrorMsg(null);
      return;
    }
    if (batchItems !== null) {
      if (openedFromInitialFiles) {
        handleModalClose();
      } else {
        setBatchItems(null);
        setErrorMsg(null);
        setSuccessMsg(null);
      }
      return;
    }
    handleModalClose();
  }, 20);


  const { handleFileUpload, handleFileDrop, handleChooseFileClick } = useImportFileIngestion({
    runtimeAdapter,
    hasExistingBatch: Boolean(batchItems),
    isMountedRef,
    isOpenRef,
    modalOpenGenRef,
    isImportingRef,
    isResolvingConflictRef,
    fileInputRef,
    openFilesIntoReview,
    setErrorMsg,
    setSuccessMsg,
  });

  if (!isOpen) return null;


  const markBatchItemOutcome = (
    itemId: string,
    outcome: ImportBatchItemOutcome,
    extra?: { error?: string; retryCollectionId?: string; retryEnvironmentId?: string; retryTargetKey?: string }
  ) => {
    setBatchItems((prev) => {
      if (!prev) return prev;
      const liveState = activeStore.getState();
      const targetKey = getImportTargetKey(captureImportTarget(liveState));
      const updated = prev.map((item) => {
        if (item.id !== itemId) return item;
        if (outcome === 'imported' || outcome === 'skipped') {
          return {
            ...item,
            outcome,
            checked: false,
            disabled: true,
            hasConflict: false,
            error: undefined,
            retryCollectionId: undefined,
            retryEnvironmentId: undefined,
            retryTargetKey: undefined,
          };
        }
        return {
          ...item,
          outcome: 'failed' as const,
          checked: true,
          disabled: false,
          error: extra?.error,
          retryCollectionId: extra?.retryCollectionId,
          retryEnvironmentId: extra?.retryEnvironmentId,
          retryTargetKey: extra?.retryTargetKey,
        };
      });
      return recomputeBatchConflicts(updated, liveState.collections, liveState.environments, targetKey);
    });
  };

  const finishBatchRun = (
    stats: ImportBatchStats,
    runId: number,
    target: ImportTargetBinding
  ) => {
    if (!isRunCurrent(runId, target)) return;
    setBatchQueue([]);
    setBatchStats(null);
    setIsBatchConflict(false);
    setIsImporting(false);
    activeTargetRef.current = null;

    const summary = formatBatchImportSummary(stats);
    if (stats.failed.length > 0) {
      const failDetails = stats.failed.map((f) => `${f.name}: ${f.error}`).join(' | ');
      setErrorMsg(`${summary} ${failDetails}`);
      if (
        stats.collectionsImported > 0 ||
        stats.environmentsImported > 0 ||
        (stats.reportsImported ?? 0) > 0
      ) {
        setSuccessMsg(summary);
      }
      return;
    }

    setSuccessMsg(summary);
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      if (!isRunCurrent(runId, target)) return;
      handleModalClose();
    }, 900);
  };

  const processBatchQueue = async (
    queue: ImportBatchItem[],
    initialStats: ImportBatchStats,
    runId: number,
    target: ImportTargetBinding
  ) => {
    const currentStats: ImportBatchStats = {
      collectionsImported: initialStats.collectionsImported,
      environmentsImported: initialStats.environmentsImported,
      reportsImported: initialStats.reportsImported ?? 0,
      skipped: initialStats.skipped,
      failed: [...initialStats.failed],
    };
    const targetKey = getImportTargetKey(target);

    for (let i = 0; i < queue.length; i++) {
      if (!isRunCurrent(runId, target)) return;
      const item = queue[i];
      if (item.outcome === 'imported' || item.outcome === 'skipped') {
        continue;
      }
      const remaining = queue.slice(i + 1);
      const liveState = activeStore.getState();

      if (item.type === 'environment' && item.parsedEnvironment) {
        if (
          !hasScopePermission(
            liveState.cloudConfig.activeScope,
            'env:write',
            liveState.workspaceMode,
            liveState.cloudConfig.user?.role
          )
        ) {
          const permErr = t('import.errors.noEnvWritePerm');
          markBatchItemOutcome(item.id, 'failed', { error: permErr, retryTargetKey: targetKey });
          currentStats.failed.push({
            name: item.name,
            error: permErr,
          });
          continue;
        }

        const incomingEnv = cloneEnvironmentWithNewIds(
          item.parsedEnvironment,
          item.parsedEnvironment.name
        );
        const isExplicitEnvRetry = Boolean(
          item.outcome === 'failed' &&
            item.retryEnvironmentId &&
            item.retryTargetKey === targetKey &&
            liveState.environments.some(
              (e) => e.id === item.retryEnvironmentId && e._syncStatus === 'pending'
            )
        );
        if (isExplicitEnvRetry && item.retryEnvironmentId) {
          incomingEnv.id = item.retryEnvironmentId;
        }

        const existingEnv = liveState.environments.find(
          (e) =>
            String(e.name ?? '').trim().toLowerCase() ===
              String(incomingEnv.name ?? '').trim().toLowerCase() &&
            !(isExplicitEnvRetry && e.id === item.retryEnvironmentId)
        );

        if (existingEnv) {
          const diff = compareEnvironments(existingEnv, incomingEnv);
          if (!isRunCurrent(runId, target)) return;
          setBatchQueue(remaining);
          setBatchStats(currentStats);
          setIsBatchConflict(true);
          setConflict({
            type: 'environment',
            existingEnv,
            incomingEnv,
            diff,
            batchItemId: item.id,
          });
          return;
        }

        try {
          await addEnvironment(incomingEnv, { target, isRetry: isExplicitEnvRetry });
          if (!isRunCurrent(runId, target)) return;
          markBatchItemOutcome(item.id, 'imported');
          currentStats.environmentsImported += 1;
        } catch (err: unknown) {
          if (!isRunCurrent(runId, target)) return;
          const errMsg = err instanceof Error ? err.message : t('import.errors.envImportFailed');
          const postState = activeStore.getState();
          const hasLocalEnvDraft = postState.environments.some(
            (e) => e.id === incomingEnv.id && e._syncStatus === 'pending'
          );
          markBatchItemOutcome(item.id, 'failed', {
            error: errMsg,
            retryEnvironmentId: hasLocalEnvDraft ? incomingEnv.id : undefined,
            retryTargetKey: hasLocalEnvDraft ? targetKey : undefined,
          });
          currentStats.failed.push({
            name: item.name,
            error: errMsg,
          });
        }
      } else if (item.type === 'collection' && item.parsedCollection) {
        if (
          !hasScopePermission(
            liveState.cloudConfig.activeScope,
            'collection:write',
            liveState.workspaceMode,
            liveState.cloudConfig.user?.role
          )
        ) {
          const permErr = t('import.errors.noColWritePerm');
          markBatchItemOutcome(item.id, 'failed', { error: permErr, retryTargetKey: targetKey });
          currentStats.failed.push({
            name: item.name,
            error: permErr,
          });
          continue;
        }

        const incomingCol = cloneCollectionWithNewIds(
          item.parsedCollection,
          item.parsedCollection.name
        );
        const isExplicitColRetry = Boolean(
          item.outcome === 'failed' &&
            item.retryCollectionId &&
            item.retryTargetKey === targetKey &&
            liveState.collections.some(
              (c) => c.id === item.retryCollectionId && c._syncStatus === 'pending'
            )
        );
        if (isExplicitColRetry && item.retryCollectionId) {
          incomingCol.id = item.retryCollectionId;
        }

        const existingCol = liveState.collections.find(
          (c) =>
            String(c.name ?? '').trim().toLowerCase() ===
              String(incomingCol.name ?? '').trim().toLowerCase() &&
            !(isExplicitColRetry && c.id === item.retryCollectionId)
        );

        if (existingCol) {
          const diff = compareCollections(existingCol, incomingCol);
          if (!isRunCurrent(runId, target)) return;
          setBatchQueue(remaining);
          setBatchStats(currentStats);
          setIsBatchConflict(true);
          setConflict({
            type: 'collection',
            existingCol,
            incomingCol,
            diff,
            batchItemId: item.id,
          });
          return;
        }

        try {
          await addCollection(incomingCol, { target, isRetry: isExplicitColRetry });
          if (!isRunCurrent(runId, target)) return;
          batchImportedIdsRef.current.add(incomingCol.id);
          markBatchItemOutcome(item.id, 'imported');
          currentStats.collectionsImported += 1;
        } catch (err: unknown) {
          if (!isRunCurrent(runId, target)) return;
          const errMsg = err instanceof Error ? err.message : t('import.errors.colImportFailed');
          const postState = activeStore.getState();
          const hasPendingDraft = postState.collections.some(
            (c) => c.id === incomingCol.id && c._syncStatus === 'pending'
          );
          markBatchItemOutcome(item.id, 'failed', {
            error: errMsg,
            retryCollectionId: hasPendingDraft ? incomingCol.id : undefined,
            retryTargetKey: hasPendingDraft ? targetKey : undefined,
          });
          currentStats.failed.push({
            name: item.name,
            error: errMsg,
          });
        }
      } else if (
        (item.type === 'performance_report' ||
          item.type === 'functional_report' ||
          item.type === 'chained_report') &&
        (item.parsedPerfReport || item.parsedFuncReport || item.parsedChainedReport)
      ) {
        try {
          const kind =
            item.type === 'performance_report'
              ? ('performance' as const)
              : item.type === 'chained_report'
                ? ('chained' as const)
                : ('functional' as const);
          const parsedInput = {
            kind,
            perfReport: item.parsedPerfReport,
            funcReport: item.parsedFuncReport,
            chainedReport: item.parsedChainedReport,
            sourceMeta: item.reportSourceMeta,
          };
          const outcome = typeof reportImporter.importParsedReport === 'function'
            ? await reportImporter.importParsedReport(parsedInput, {
              filename: item.filename,
            })
            : await reportImporter.importReportContent(
              JSON.stringify(item.parsedPerfReport || item.parsedFuncReport || item.parsedChainedReport),
              { filename: item.filename }
            );
          if (!isRunCurrent(runId, target)) return;
          if (outcome.cancelled) {
            markBatchItemOutcome(item.id, 'skipped');
            currentStats.skipped += 1;
          } else if (!outcome.ok) {
            const errMsg = outcome.error || t('import.errors.reportImportFailed');
            markBatchItemOutcome(item.id, 'failed', { error: errMsg, retryTargetKey: targetKey });
            currentStats.failed.push({
              name: item.name,
              error: errMsg,
            });
          } else {
            markBatchItemOutcome(item.id, 'imported');
            currentStats.reportsImported = (currentStats.reportsImported ?? 0) + 1;
          }
        } catch (err: unknown) {
          if (!isRunCurrent(runId, target)) return;
          const errMsg = err instanceof Error ? err.message : t('import.errors.reportImportFailed');
          markBatchItemOutcome(item.id, 'failed', { error: errMsg, retryTargetKey: targetKey });
          currentStats.failed.push({
            name: item.name,
            error: errMsg,
          });
        }
      }
    }

    finishBatchRun(currentStats, runId, target);
  };

  const handleImportBatch = async () => {
    if (!batchItems) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const selectedItems = batchItems.filter(
      (item) =>
        item.checked &&
        !item.disabled &&
        item.type !== 'invalid' &&
        item.outcome !== 'imported' &&
        item.outcome !== 'skipped'
    );
    if (selectedItems.length === 0) {
      setErrorMsg(t('import.errors.selectAtLeastOneFile'));
      return;
    }

    // Always process collections and environments before reports so attached report matching works inside mixed batches
    const isReportType = (kind: string) =>
      kind === 'performance_report' || kind === 'functional_report' || kind === 'chained_report';
    const orderedItems = [...selectedItems].sort((a, b) => {
      const aRank = isReportType(a.type) ? 1 : 0;
      const bRank = isReportType(b.type) ? 1 : 0;
      return aRank - bRank;
    });

    const runId = ++importRunIdRef.current;
    const target = captureImportTarget(activeStore.getState());
    activeTargetRef.current = target;

    setIsImporting(true);
    batchImportedIdsRef.current = new Set();
    try {
      await processBatchQueue(
        orderedItems,
        {
          collectionsImported: 0,
          environmentsImported: 0,
          reportsImported: 0,
          skipped: 0,
          failed: [],
        },
        runId,
        target
      );
    } finally {
      if (importRunIdRef.current === runId && isMountedRef.current && isOpenRef.current) {
        setIsImporting(false);
      }
    }
  };

  const handleImportPostman = async () => {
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
      const detected = detectPostmanJsonType(jsonText);

      if (detected === 'unknown') {
        const parsedReport = parseShareableReportJson(jsonText);
        if (!parsedReport.error && parsedReport.kind) {
          const reportRes = typeof reportImporter.importParsedReport === 'function'
            ? await reportImporter.importParsedReport(parsedReport, {
              filename: 'pasted.airrest-report.json',
            })
            : await reportImporter.importReportContent(jsonText, {
              filename: 'pasted.airrest-report.json',
            });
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

        if (isHttpClientEnvJson(jsonText)) {
          const parsedEnvs = importHttpClientEnvironments(jsonText, { filename: 'http-client.env.json' });
          if (parsedEnvs.length > 1) {
            invalidateActiveRun();
            openFilesIntoReview([{ filename: 'http-client.env.json', content: jsonText }], 'replace');
            return;
          }
          if (parsedEnvs.length === 1) {
            if (
              !hasScopePermission(
                liveState.cloudConfig.activeScope,
                'env:write',
                liveState.workspaceMode,
                liveState.cloudConfig.user?.role
              )
            ) {
              setErrorMsg(t('import.errors.noEnvWritePerm'));
              return;
            }
            const incomingEnv = parsedEnvs[0];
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
            setSuccessMsg(t('import.success.httpEnvImported', { name: incomingEnv.name }));
            clearCloseTimer();
            closeTimerRef.current = setTimeout(() => {
              if (!isRunCurrent(runId, target)) return;
              setJsonText('');
              handleModalClose();
            }, 900);
            return;
          }
        }

        if (!jsonText.trim().startsWith('{') && isStrictHttpFileText(jsonText)) {
          if (
            !hasScopePermission(
              liveState.cloudConfig.activeScope,
              'collection:write',
              liveState.workspaceMode,
              liveState.cloudConfig.user?.role
            )
          ) {
            setErrorMsg(t('import.errors.noColWritePerm'));
            return;
          }
          const { collection: incomingCol, requestCount, warnings } = parseHttpFile(jsonText, {
            filename: 'pasted.http',
          });
          if (requestCount === 0) {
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
          const warnNote =
            warnings.length > 0
              ? ` (${warnings.length === 1
                  ? t('import.batch.warningSingle', { count: warnings.length })
                  : t('import.batch.warningPlural', { count: warnings.length })}: ${warnings[0]})`
              : '';
          setSuccessMsg(
            t('import.success.httpCollectionImported', {
              name: incomingCol.name,
              count: requestCount,
              warnNote,
            }),
          );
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
        return;
      }

      if (detected === 'environment') {
        if (
          !hasScopePermission(
            liveState.cloudConfig.activeScope,
            'env:write',
            liveState.workspaceMode,
            liveState.cloudConfig.user?.role
          )
        ) {
          setErrorMsg(t('import.errors.noEnvWritePerm'));
          return;
        }

        const incomingEnv = importPostmanEnvironment(jsonText);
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
        setSuccessMsg(t('import.success.postmanEnvImported', { name: incomingEnv.name }));
        clearCloseTimer();
        closeTimerRef.current = setTimeout(() => {
          if (!isRunCurrent(runId, target)) return;
          setJsonText('');
          handleModalClose();
        }, 900);
      } else {
        if (
          !hasScopePermission(
            liveState.cloudConfig.activeScope,
            'collection:write',
            liveState.workspaceMode,
            liveState.cloudConfig.user?.role
          )
        ) {
          setErrorMsg(t('import.errors.noColWritePerm'));
          return;
        }

        const { collection: incomingCol, exampleImportSummary, authImportSummary } = importPostmanCollectionWithSummary(jsonText);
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
        if (exampleImportSummary.skipped > 0) {
          notes.push(
            t('import.notes.skippedExamples', {
              count: exampleImportSummary.skipped,
              noun:
                exampleImportSummary.skipped === 1
                  ? t('import.notes.exampleSingular')
                  : t('import.notes.examplePlural'),
              reason:
                exampleImportSummary.skippedReasons.length > 0
                  ? `: ${exampleImportSummary.skippedReasons[0]}`
                  : '',
            }),
          );
        }
        if (authImportSummary.unsupportedCount > 0) {
          notes.push(
            t('import.notes.unsupportedAuth', {
              count: authImportSummary.unsupportedCount,
              noun:
                authImportSummary.unsupportedCount === 1
                  ? t('import.notes.itemSingular')
                  : t('import.notes.itemPlural'),
              types: authImportSummary.unsupportedTypes.join(', '),
            }),
          );
        }
        const notesSuffix = notes.length > 0 ? ` (${notes.join('; ')})` : '';
        setSuccessMsg(
          t('import.success.postmanCollectionImported', {
            name: incomingCol.name,
            notes: notesSuffix,
          }),
        );
        clearCloseTimer();
        closeTimerRef.current = setTimeout(() => {
          if (!isRunCurrent(runId, target)) return;
          setJsonText('');
          handleModalClose();
        }, 900);
      }
    } catch (err: unknown) {
      if (!isRunCurrent(runId, target)) return;
      setErrorMsg(err instanceof Error ? err.message : t('import.errors.postmanParseFailed'));
    } finally {
      if (importRunIdRef.current === runId && isMountedRef.current && isOpenRef.current) {
        setIsImporting(false);
      }
    }
  };

  const handleBackFromConflict = () => {
    invalidateActiveRun();
    retryCopyDraftRef.current = null;
    setConflict(null);
    setErrorMsg(null);
    if (isBatchConflict) {
      setBatchQueue([]);
      setBatchStats(null);
      setIsBatchConflict(false);
      setIsImporting(false);
    }
  };

  const advanceBatchAfterConflict = async (
    outcome: 'collection' | 'environment' | 'skipped',
    runId: number,
    target: ImportTargetBinding
  ) => {
    if (!isRunCurrent(runId, target)) return;
    const baseStats = batchStats || {
      collectionsImported: 0,
      environmentsImported: 0,
      skipped: 0,
      failed: [],
    };
    const nextStats: ImportBatchStats = {
      collectionsImported:
        baseStats.collectionsImported + (outcome === 'collection' ? 1 : 0),
      environmentsImported:
        baseStats.environmentsImported + (outcome === 'environment' ? 1 : 0),
      reportsImported: baseStats.reportsImported ?? 0,
      skipped: baseStats.skipped + (outcome === 'skipped' ? 1 : 0),
      failed: [...baseStats.failed],
    };
    const remaining = batchQueue;
    setConflict(null);
    if (remaining.length > 0) {
      await processBatchQueue(remaining, nextStats, runId, target);
    } else {
      finishBatchRun(nextStats, runId, target);
    }
  };

  const handleSkipConflict = async () => {
    if (!conflict || !isBatchConflict) return;
    retryCopyDraftRef.current = null;
    const runId = importRunIdRef.current;
    const target = activeTargetRef.current;
    if (!isRunCurrent(runId, target) || !target) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsResolvingConflict(true);
    try {
      if (conflict.batchItemId) {
        markBatchItemOutcome(conflict.batchItemId, 'skipped');
      }
      await advanceBatchAfterConflict('skipped', runId, target);
    } finally {
      if (importRunIdRef.current === runId && isMountedRef.current && isOpenRef.current) {
        setIsResolvingConflict(false);
      }
    }
  };

  const handleImportAsCopy = async () => {
    if (!conflict) return;
    const runId = isBatchConflict ? importRunIdRef.current : ++importRunIdRef.current;
    const target = isBatchConflict
      ? activeTargetRef.current
      : captureImportTarget(activeStore.getState());
    if (!isBatchConflict) {
      activeTargetRef.current = target;
    }
    if (!isRunCurrent(runId, target) || !target) return;

    setIsResolvingConflict(true);
    setErrorMsg(null);
    try {
      const liveState = activeStore.getState();
      const targetKey = getImportTargetKey(target);
      const importedType: 'collection' | 'environment' = conflict.type;
      if (conflict.type === 'collection') {
        if (!hasScopePermission(liveState.cloudConfig.activeScope, 'collection:write', liveState.workspaceMode, liveState.cloudConfig.user?.role)) {
          setErrorMsg(t('import.errors.noCopyColPerm'));
          return;
        }

        const existingCopyDraft =
          retryCopyDraftRef.current &&
          retryCopyDraftRef.current.targetKey === targetKey &&
          retryCopyDraftRef.current.batchItemId === conflict.batchItemId &&
          liveState.collections.some(
            (c) => c.id === retryCopyDraftRef.current?.id && c._syncStatus === 'pending'
          )
            ? retryCopyDraftRef.current
            : null;

        const copyName = existingCopyDraft
          ? existingCopyDraft.name
          : generateCopyCollectionName(conflict.incomingCol.name, liveState.collections.map((c) => c.name));
        const copyCol = cloneCollectionWithNewIds(conflict.incomingCol, copyName);
        if (existingCopyDraft) {
          copyCol.id = existingCopyDraft.id;
        }
        retryCopyDraftRef.current = {
          targetKey,
          batchItemId: conflict.batchItemId,
          id: copyCol.id,
          name: copyName,
        };

        await addCollection(copyCol, { target, isRetry: Boolean(existingCopyDraft) });
        if (!isRunCurrent(runId, target)) return;
        retryCopyDraftRef.current = null;
        batchImportedIdsRef.current.add(copyCol.id);
        if (!isBatchConflict) {
          setSuccessMsg(t('import.success.colImportedAsCopy', { name: copyName }));
        }
      } else {
        if (!hasScopePermission(liveState.cloudConfig.activeScope, 'env:write', liveState.workspaceMode, liveState.cloudConfig.user?.role)) {
          setErrorMsg(t('import.errors.noCopyEnvPerm'));
          return;
        }

        const existingCopyDraft =
          retryCopyDraftRef.current &&
          retryCopyDraftRef.current.targetKey === targetKey &&
          retryCopyDraftRef.current.batchItemId === conflict.batchItemId &&
          liveState.environments.some(
            (e) => e.id === retryCopyDraftRef.current?.id && e._syncStatus === 'pending'
          )
            ? retryCopyDraftRef.current
            : null;

        const copyName = existingCopyDraft
          ? existingCopyDraft.name
          : generateCopyEnvironmentName(conflict.incomingEnv.name, liveState.environments.map((e) => e.name));
        const copyEnv = cloneEnvironmentWithNewIds(conflict.incomingEnv, copyName);
        if (existingCopyDraft) {
          copyEnv.id = existingCopyDraft.id;
        }
        retryCopyDraftRef.current = {
          targetKey,
          batchItemId: conflict.batchItemId,
          id: copyEnv.id,
          name: copyName,
        };

        await addEnvironment(copyEnv, { target, isRetry: Boolean(existingCopyDraft) });
        if (!isRunCurrent(runId, target)) return;
        retryCopyDraftRef.current = null;
        if (!isBatchConflict) {
          setSuccessMsg(t('import.success.envImportedAsCopy', { name: copyName }));
        }
      }

      if (isBatchConflict) {
        if (conflict.batchItemId) {
          markBatchItemOutcome(conflict.batchItemId, 'imported');
        }
        await advanceBatchAfterConflict(importedType, runId, target);
        return;
      }

      clearCloseTimer();
      closeTimerRef.current = setTimeout(() => {
        if (!isRunCurrent(runId, target)) return;
        setJsonText('');
        handleModalClose();
      }, 900);
    } catch (err: unknown) {
      if (!isRunCurrent(runId, target)) return;
      setErrorMsg(
        err instanceof Error
          ? err.message
          : t('import.errors.copyFailed', { type: conflict.type }),
      );
    } finally {
      if (importRunIdRef.current === runId && isMountedRef.current && isOpenRef.current) {
        setIsResolvingConflict(false);
      }
    }
  };

  const handleReplace = async () => {
    if (!conflict) return;
    retryCopyDraftRef.current = null;
    const runId = isBatchConflict ? importRunIdRef.current : ++importRunIdRef.current;
    const target = isBatchConflict
      ? activeTargetRef.current
      : captureImportTarget(activeStore.getState());
    if (!isBatchConflict) {
      activeTargetRef.current = target;
    }
    if (!isRunCurrent(runId, target) || !target) return;

    setIsResolvingConflict(true);
    setErrorMsg(null);
    try {
      const liveState = activeStore.getState();
      const importedType: 'collection' | 'environment' = conflict.type;
      if (conflict.type === 'collection') {
        if (!canModifyCollection(conflict.existingCol.minRole, liveState.cloudConfig.activeScope, liveState.workspaceMode, liveState.cloudConfig.user?.role)) {
          setErrorMsg(t('import.errors.replaceColReadOnly'));
          return;
        }

        await replaceCollection(conflict.existingCol.id, conflict.incomingCol, { target });
        if (!isRunCurrent(runId, target)) return;
        batchImportedIdsRef.current.add(conflict.existingCol.id);
        if (!isBatchConflict) {
          setSuccessMsg(t('import.success.colReplaced', { name: conflict.existingCol.name }));
        }
      } else {
        if (!hasScopePermission(liveState.cloudConfig.activeScope, 'env:write', liveState.workspaceMode, liveState.cloudConfig.user?.role) ||
            !canModifyEnvironment(conflict.existingEnv.minRole, liveState.cloudConfig.activeScope, liveState.workspaceMode, liveState.cloudConfig.user?.role)) {
          setErrorMsg(t('import.errors.replaceEnvReadOnly'));
          return;
        }

        await replaceEnvironment(conflict.existingEnv.id, conflict.incomingEnv, { target });
        if (!isRunCurrent(runId, target)) return;
        if (!isBatchConflict) {
          setSuccessMsg(t('import.success.envReplaced', { name: conflict.existingEnv.name }));
        }
      }

      if (isBatchConflict) {
        if (conflict.batchItemId) {
          markBatchItemOutcome(conflict.batchItemId, 'imported');
        }
        await advanceBatchAfterConflict(importedType, runId, target);
        return;
      }

      clearCloseTimer();
      closeTimerRef.current = setTimeout(() => {
        if (!isRunCurrent(runId, target)) return;
        setJsonText('');
        handleModalClose();
      }, 900);
    } catch (err: unknown) {
      if (!isRunCurrent(runId, target)) return;
      if (conflict?.type === 'environment' && activeStore.getState().environmentOccConflict) {
        // Yield cleanly to the dedicated EnvironmentOccModal instead of stacking modals
        handleModalClose();
        return;
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : t('import.errors.replaceFailed', { type: conflict.type }),
      );
    } finally {
      if (importRunIdRef.current === runId && isMountedRef.current && isOpenRef.current) {
        setIsResolvingConflict(false);
      }
    }
  };

  const handleImportCurl = () => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!curlText.trim()) {
      setErrorMsg(t('import.errors.pasteCurlFirst'));
      return;
    }

    try {
      const parsedReq = parseCurlCommand(curlText);
      if (!parsedReq.url) {
        setErrorMsg(t('import.errors.curlInvalidUrl'));
        return;
      }

      const targetSection = resolveInitialCurlSection(parsedReq);
      createTab(parsedReq);
      const newTabId = activeStore.getState().activeTabId;
      if (newTabId) {
        queueInitialRequestEditorSection(newTabId, targetSection);
      }
      const runId = ++importRunIdRef.current;
      const target = captureImportTarget(activeStore.getState());
      activeTargetRef.current = target;

      setSuccessMsg(t('import.success.curlImported'));
      clearCloseTimer();
      closeTimerRef.current = setTimeout(() => {
        if (!isRunCurrent(runId, target)) return;
        setCurlText('');
        handleModalClose();
      }, 700);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t('import.errors.curlParseFailed'));
    }
  };

  const batchSummary = batchItems ? getImportBatchSelectionSummary(batchItems) : null;

  return (
    <div
      data-modal="true"
      role="dialog"
      aria-modal="true"
      onDragOver={(e) => {
        if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files')) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onDrop={(e) => {
        const files = Array.from(e.dataTransfer?.files || []);
        if (files.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        if (!conflict && activeImportTab === 'postman' && !isImporting && !isResolvingConflict) {
          void handleFileDrop(e);
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
    >
      <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-line bg-surface p-4 shadow-2xl md:p-6">
        {/* Hidden File Input placed outside clickable triggers to prevent recursive bubbling */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".json,.http,.rest,application/json,text/plain"
          onChange={handleFileUpload}
          onClick={(e) => e.stopPropagation()}
          className="hidden"
        />

        {conflict ? (
          conflict.type === 'environment' ? (
            <EnvironmentConflictStep
              conflict={conflict}
              environments={environments}
              isBatchConflict={isBatchConflict}
              batchQueueLength={batchQueue.length}
              isResolvingConflict={isResolvingConflict}
              errorMsg={errorMsg}
              successMsg={successMsg}
              onClose={handleModalClose}
              onBack={handleBackFromConflict}
              onSkip={handleSkipConflict}
              onImportAsCopy={handleImportAsCopy}
              onReplace={handleReplace}
            />
          ) : (
            <CollectionConflictStep
              conflict={conflict}
              collections={collections}
              isBatchConflict={isBatchConflict}
              batchQueueLength={batchQueue.length}
              isResolvingConflict={isResolvingConflict}
              errorMsg={errorMsg}
              successMsg={successMsg}
              onClose={handleModalClose}
              onBack={handleBackFromConflict}
              onSkip={handleSkipConflict}
              onImportAsCopy={handleImportAsCopy}
              onReplace={handleReplace}
            />
          )
        ) : batchItems !== null && batchSummary !== null ? (
          <BatchImportChecklistStep
            batchItems={batchItems}
            batchSummary={batchSummary}
            masterCheckboxRef={masterCheckboxRef}
            openedFromInitialFiles={openedFromInitialFiles}
            isImporting={isImporting}
            errorMsg={errorMsg}
            successMsg={successMsg}
            onFileDrop={handleFileDrop}
            onChooseFileClick={handleChooseFileClick}
            onToggleAll={(checked) =>
              setBatchItems((prev) => {
                if (!prev) return prev;
                const liveState = activeStore.getState();
                const targetKey = getImportTargetKey(captureImportTarget(liveState));
                return recomputeBatchConflicts(
                  toggleAllImportBatchItems(prev, checked),
                  liveState.collections,
                  liveState.environments,
                  targetKey,
                );
              })
            }
            onToggleItem={(itemId) =>
              setBatchItems((prev) => {
                if (!prev) return prev;
                const liveState = activeStore.getState();
                const targetKey = getImportTargetKey(captureImportTarget(liveState));
                return recomputeBatchConflicts(
                  toggleImportBatchItem(prev, itemId),
                  liveState.collections,
                  liveState.environments,
                  targetKey,
                );
              })
            }
            onBackOrCancel={() => {
              if (openedFromInitialFiles) {
                handleModalClose();
              } else {
                setBatchItems(null);
                setErrorMsg(null);
                setSuccessMsg(null);
              }
            }}
            onClose={handleModalClose}
            onImportBatch={handleImportBatch}
          />
        ) : (
          <ImportSourceInputStep
            activeImportTab={activeImportTab}
            onTabChange={(nextTab) => {
              setActiveImportTab(nextTab);
              setErrorMsg(null);
              setSuccessMsg(null);
            }}
            jsonText={jsonText}
            onJsonTextChange={setJsonText}
            curlText={curlText}
            onCurlTextChange={setCurlText}
            isImporting={isImporting}
            errorMsg={errorMsg}
            successMsg={successMsg}
            onChooseFileClick={handleChooseFileClick}
            onFileDrop={handleFileDrop}
            onClose={handleModalClose}
            onImportPostman={handleImportPostman}
            onImportCurl={handleImportCurl}
          />
        )}
      </div>
      <ReportImportResolveModal
        prompt={reportImporter.resolvePrompt}
        onResolve={reportImporter.handleResolveChoice}
      />
    </div>
  );
};

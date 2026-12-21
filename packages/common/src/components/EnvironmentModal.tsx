import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
  Plus,
  Trash2,
  X,
  Globe,
  Check,
  Layers,
  Upload,
  Download,
  Copy,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileCode,
  Shield,
  Lock,
  RotateCcw,
  UploadCloud,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { useApiStore } from '../store/useApiStore';
import { importPostmanEnvironment } from '../lib/postman';
import { isHttpClientEnvJson, importHttpClientEnvironments } from '../lib/httpEnv';
import {
  compareEnvironments,
  generateCopyEnvironmentName,
  cloneEnvironmentWithNewIds,
  EnvironmentDiffSummary,
} from '../lib/requestDiff';
import { DuplicateActionResult, Environment } from '../types/api';
import { hasScopePermission, canModifyEnvironment, canModifyMinRole, getRoleFromJwt } from '../lib/jwt';
import { detectInlineSecretPatterns, isSensitiveVariableKey } from '../lib/secretRedaction';
import { ConfirmModal } from './ConfirmModal';
import { DuplicateEnvironmentModal } from './DuplicateEnvironmentModal';
import { EnvironmentConflictModal } from './EnvironmentConflictModal';
import { EnvironmentPermissionModal } from './EnvironmentPermissionModal';
import { ExportModal, ExportModalTarget } from './ExportModal';
import { OverviewMetadataCard } from './OverviewMetadataCard';
import { handleCodeEditorKeyDown } from '../lib/editorHelper';
import { usePlatformAdapter } from '../context';
import { useBackHandler } from '../lib/backNavigation';
import { t } from '../i18n';
import { tRich } from '../i18n/rich';

interface EnvironmentModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function resolveDefaultEnvId(environments: Environment[] | undefined, activeEnvironmentId: string | null): string {
  const list = environments || [];
  if (activeEnvironmentId && list.some((env) => env.id === activeEnvironmentId)) {
    return activeEnvironmentId;
  }
  return list[0]?.id ?? '';
}

export const EnvironmentModal: React.FC<EnvironmentModalProps> = ({ isOpen, onClose }) => {
  const runtimeAdapter = usePlatformAdapter();
  const environments = useApiStore((state) => state.environments);
  const activeEnvironmentId = useApiStore((state) => state.activeEnvironmentId);
  const setActiveEnvironmentId = useApiStore((state) => state.setActiveEnvironmentId);
  const createEnvironment = useApiStore((state) => state.createEnvironment);
  const deleteEnvironment = useApiStore((state) => state.deleteEnvironment);
  const updateEnvironment = useApiStore((state) => state.updateEnvironment);
  const addEnvironmentVariable = useApiStore((state) => state.addEnvironmentVariable);
  const updateEnvironmentVariable = useApiStore((state) => state.updateEnvironmentVariable);
  const removeEnvironmentVariable = useApiStore((state) => state.removeEnvironmentVariable);
  const resetEnvironmentCurrentValues = useApiStore((state) => state.resetEnvironmentCurrentValues);
  const persistEnvironmentCurrentValues = useApiStore((state) => state.persistEnvironmentCurrentValues);
  const addEnvironment = useApiStore((state) => state.addEnvironment);
  const replaceEnvironment = useApiStore((state) => state.replaceEnvironment);
  const workspaceMode = useApiStore((state) => state.workspaceMode);
  const cloudConfig = useApiStore((state) => state.cloudConfig);
  const activeOfflineWorkspaceId = useApiStore((state) => state.activeOfflineWorkspaceId);

  const activeScope = cloudConfig?.activeScope;
  const isProjectScope = activeScope?.type === 'project';
  const effectiveUserRole = cloudConfig?.user?.role || getRoleFromJwt(cloudConfig?.token) || undefined;

  // Dynamic capability permissions
  const canWriteEnv = hasScopePermission(activeScope, 'env:write', workspaceMode, effectiveUserRole);
  const canDeleteEnv = hasScopePermission(activeScope, 'env:delete', workspaceMode, effectiveUserRole);
  const canManageEnvPermission = isProjectScope && canModifyMinRole(activeScope, workspaceMode, effectiveUserRole);
  const isCreateDisabled = isProjectScope && !canWriteEnv;

  const [selectedEnvId, setSelectedEnvId] = useState<string>(() =>
    resolveDefaultEnvId(environments, activeEnvironmentId)
  );
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setSelectedEnvId(resolveDefaultEnvId(environments, activeEnvironmentId));
    }
  }
  const [draftKeys, setDraftKeys] = useState<Record<string, string>>({});
  const [draftInitialValues, setDraftInitialValues] = useState<Record<string, string>>({});
  const [pendingExitAction, setPendingExitAction] = useState<
    null | { type: 'close' } | { type: 'switchEnv'; targetId: string } | { type: 'duplicateEnv'; env: Environment }
  >(null);
  const [duplicateTargetEnv, setDuplicateTargetEnv] = useState<Environment | null>(null);
  const [newEnvName, setNewEnvName] = useState('');
  const [newEnvMinRole, setNewEnvMinRole] = useState<'reader' | 'contributor' | 'maintainer' | 'admin'>('reader');
  const [isAddingEnv, setIsAddingEnv] = useState(false);
  const [isPasteModalOpen, setIsPasteModalOpen] = useState(false);
  const [pastedJson, setPastedJson] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [conflict, setConflict] = useState<{
    existingEnv: Environment;
    incomingEnv: Environment;
    diff: EnvironmentDiffSummary;
  } | null>(null);
  const [isResolvingConflict, setIsResolvingConflict] = useState(false);
  const [conflictErrorMsg, setConflictErrorMsg] = useState<string | null>(null);
  const [isPermModalOpen, setIsPermModalOpen] = useState(false);
  const [isNewEnvPermModalOpen, setIsNewEnvPermModalOpen] = useState(false);
  const [exportTarget, setExportTarget] = useState<ExportModalTarget | null>(null);
  const [isMobileEnvListOpen, setIsMobileEnvListOpen] = useState(false);
  const [isAuditCardExpanded, setIsAuditCardExpanded] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 768px)').matches
      : true
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const retryCopyEnvDraftRef = useRef<{ existingEnvId: string; id: string; name: string } | null>(null);
  const pendingEnvQueueRef = useRef<Environment[]>([]);
  const pendingImportSummaryRef = useRef<{ imported: number; lastId?: string; lastName?: string }>({
    imported: 0,
  });

  useEffect(() => {
    if (!isOpen) {
      pendingEnvQueueRef.current = [];
      pendingImportSummaryRef.current = { imported: 0 };
      setIsMobileEnvListOpen(false);
    } else {
      const isDesktopViewport =
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia('(min-width: 768px)').matches
          : true;
      setIsAuditCardExpanded(isDesktopViewport);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!conflict || !isOpen) {
      setConflictErrorMsg(null);
      retryCopyEnvDraftRef.current = null;
    }
  }, [conflict, isOpen]);

  const currentEnv =
    (environments || []).find((e) => e.id === selectedEnvId) || (environments || [])[0];

  const hasUnsavedDrafts = useMemo(() => {
    if (!currentEnv) return false;
    return currentEnv.variables.some((v) => {
      const savedKey = v.key ?? '';
      const savedInitial = v.initialValue ?? v.value ?? '';
      const isKeyDirty = draftKeys[v.id] !== undefined && draftKeys[v.id] !== savedKey;
      const isInitialDirty = draftInitialValues[v.id] !== undefined && draftInitialValues[v.id] !== savedInitial;
      return isKeyDirty || isInitialDirty;
    });
  }, [currentEnv, draftKeys, draftInitialValues]);

  const handleSaveRow = (varId: string) => {
    if (!currentEnv) return;
    const v = currentEnv.variables.find((item) => item.id === varId);
    if (!v) return;

    const savedKey = v.key ?? '';
    const savedInitial = v.initialValue ?? v.value ?? '';
    const nextKey = draftKeys[varId] !== undefined ? draftKeys[varId] : savedKey;
    const nextInitial = draftInitialValues[varId] !== undefined ? draftInitialValues[varId] : savedInitial;

    const currentVal = v.currentValue !== undefined ? v.currentValue : savedInitial;
    const shouldSyncCurrent = currentVal === '' || currentVal === savedInitial;

    updateEnvironmentVariable(currentEnv.id, varId, {
      key: nextKey,
      initialValue: nextInitial,
      value: nextInitial,
      ...(shouldSyncCurrent ? { currentValue: nextInitial } : {}),
    });

    setDraftKeys((prev) => {
      const next = { ...prev };
      delete next[varId];
      return next;
    });
    setDraftInitialValues((prev) => {
      const next = { ...prev };
      delete next[varId];
      return next;
    });
  };

  const handleDiscardRow = (varId: string) => {
    setDraftKeys((prev) => {
      const next = { ...prev };
      delete next[varId];
      return next;
    });
    setDraftInitialValues((prev) => {
      const next = { ...prev };
      delete next[varId];
      return next;
    });
  };

  const handleRequestClose = () => {
    if (hasUnsavedDrafts) {
      setPendingExitAction({ type: 'close' });
    } else {
      setDraftKeys({});
      setDraftInitialValues({});
      onClose();
    }
  };

  const handleSelectEnv = (envId: string) => {
    setIsMobileEnvListOpen(false);
    if (envId === selectedEnvId) return;
    if (hasUnsavedDrafts) {
      setPendingExitAction({ type: 'switchEnv', targetId: envId });
    } else {
      setDraftKeys({});
      setDraftInitialValues({});
      setSelectedEnvId(envId);
    }
  };

  const handleRequestDuplicateEnv = (env: Environment) => {
    setIsMobileEnvListOpen(false);
    if (hasUnsavedDrafts && currentEnv?.id === env.id) {
      setPendingExitAction({ type: 'duplicateEnv', env });
    } else {
      setDuplicateTargetEnv(env);
    }
  };

  const handleCancelExit = () => {
    setPendingExitAction(null);
  };

  const handleDiscardAllDraftsAndProceed = () => {
    setDraftKeys({});
    setDraftInitialValues({});
    const action = pendingExitAction;
    setPendingExitAction(null);
    if (action?.type === 'close') {
      onClose();
    } else if (action?.type === 'switchEnv') {
      setSelectedEnvId(action.targetId);
    } else if (action?.type === 'duplicateEnv') {
      setDuplicateTargetEnv(action.env);
    }
  };

  const handleSaveAllDraftsAndProceed = () => {
    if (!currentEnv) return;
    const updatedVariables = currentEnv.variables.map((v) => {
      const savedKey = v.key ?? '';
      const savedInitial = v.initialValue ?? v.value ?? '';
      const nextKey = draftKeys[v.id] !== undefined ? draftKeys[v.id] : savedKey;
      const nextInitial = draftInitialValues[v.id] !== undefined ? draftInitialValues[v.id] : savedInitial;
      const currentVal = v.currentValue !== undefined ? v.currentValue : savedInitial;
      const shouldSyncCurrent = currentVal === '' || currentVal === savedInitial;

      return {
        ...v,
        key: nextKey,
        initialValue: nextInitial,
        value: nextInitial,
        ...(shouldSyncCurrent ? { currentValue: nextInitial } : {}),
      };
    });

    updateEnvironment(currentEnv.id, { variables: updatedVariables });
    setDraftKeys({});
    setDraftInitialValues({});
    const action = pendingExitAction;
    setPendingExitAction(null);
    if (action?.type === 'close') {
      onClose();
    } else if (action?.type === 'switchEnv') {
      setSelectedEnvId(action.targetId);
    } else if (action?.type === 'duplicateEnv') {
      setDuplicateTargetEnv(
        action.env.id === currentEnv.id ? { ...action.env, variables: updatedVariables } : action.env
      );
    }
  };

  useBackHandler(isOpen, () => {
    if (duplicateTargetEnv) {
      setDuplicateTargetEnv(null);
    } else if (exportTarget) {
      setExportTarget(null);
    } else if (pendingExitAction) {
      setPendingExitAction(null);
    } else if (isPasteModalOpen) {
      setIsPasteModalOpen(false);
    } else if (hasUnsavedDrafts) {
      setPendingExitAction({ type: 'close' });
    } else {
      onClose();
    }
  }, 20);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        if (conflict || showDeleteConfirm || isPermModalOpen || isNewEnvPermModalOpen) {
          return;
        }
        if (duplicateTargetEnv || exportTarget) {
          return;
        }
        if (pendingExitAction) {
          e.preventDefault();
          setPendingExitAction(null);
        } else if (isPasteModalOpen) {
          e.preventDefault();
          setIsPasteModalOpen(false);
        } else if (hasUnsavedDrafts) {
          e.preventDefault();
          setPendingExitAction({ type: 'close' });
        } else {
          e.preventDefault();
          onClose();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, duplicateTargetEnv, conflict, showDeleteConfirm, isPermModalOpen, isNewEnvPermModalOpen, exportTarget, pendingExitAction, isPasteModalOpen, hasUnsavedDrafts, onClose]);

  if (!isOpen) return null;

  const isEnvReadOnly = currentEnv
    ? !canModifyEnvironment(currentEnv.minRole, activeScope, workspaceMode, effectiveUserRole)
    : false;

  const handleCreateEnv = () => {
    if (!newEnvName.trim()) return;
    const newId = createEnvironment(newEnvName, isProjectScope ? newEnvMinRole : 'reader');
    setSelectedEnvId(newId);
    setNewEnvName('');
    setNewEnvMinRole('reader');
    setIsAddingEnv(false);
    setIsMobileEnvListOpen(false);
  };

  const handleExportEnv = () => {
    if (!currentEnv) return;
    // Keep sanitized slug convention for Postman/HTTP export targets
    const safeBaseName =
      String(currentEnv.name || 'environment')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'environment';
    void safeBaseName;
    setErrorMsg(null);
    setExportTarget({
      kind: 'environment',
      environment: currentEnv,
      allEnvironments: environments || [currentEnv],
    });
  };

  const processPendingEnvQueue = async () => {
    const queue = pendingEnvQueueRef.current;
    while (queue.length > 0) {
      const incoming = queue[0];
      const liveEnvs = useApiStore.getState().environments || environments || [];
      const existing = liveEnvs.find(
        (env) => String(env?.name || '').trim().toLowerCase() === String(incoming?.name || '').trim().toLowerCase()
      );
      if (existing) {
        queue.shift();
        const diff = compareEnvironments(existing, incoming);
        setConflict({
          existingEnv: existing,
          incomingEnv: incoming,
          diff,
        });
        return;
      }

      queue.shift();
      const newId = await addEnvironment(incoming);
      setSelectedEnvId(newId);
      pendingImportSummaryRef.current.imported += 1;
      pendingImportSummaryRef.current.lastId = newId;
      pendingImportSummaryRef.current.lastName = incoming.name;
    }

    const summary = pendingImportSummaryRef.current;
    if (summary.imported > 0) {
      setSuccessMsg(
        summary.imported === 1
          ? t('environment.modal.importedSingle', {
              name: summary.lastName || t('environment.conflict.defaultName'),
            })
          : t('environment.modal.importedMulti', { count: summary.imported }),
      );
      setTimeout(() => setSuccessMsg(null), 3000);
    }
    pendingImportSummaryRef.current = { imported: 0 };
  };

  const importEnvironmentContent = async (content: string, filename?: string): Promise<boolean> => {
    const incomingList = isHttpClientEnvJson(content, filename)
      ? importHttpClientEnvironments(content, { filename })
      : [importPostmanEnvironment(content)];

    pendingEnvQueueRef.current = [...incomingList];
    pendingImportSummaryRef.current = { imported: 0 };
    await processPendingEnvQueue();
    return pendingEnvQueueRef.current.length === 0;
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      const content = event.target?.result as string;
      try {
        await importEnvironmentContent(content, file.name);
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : t('environment.modal.importFailed'));
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImportFileClick = async () => {
    const adapter = runtimeAdapter;
    if (adapter?.capabilities?.supportsNativeFileSystem && adapter?.openFile) {
      try {
        setErrorMsg(null);
        setSuccessMsg(null);
        const result = await adapter.openFile({
          filters: [{ name: 'Environment JSON (Postman / http-client.env.json)', extensions: ['json'] }],
        });
        if (result && typeof result.content === 'string') {
          await importEnvironmentContent(result.content, result.filename);
        }
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : t('environment.modal.importFailed'));
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handlePasteImport = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!pastedJson.trim()) {
      setErrorMsg(t('environment.modal.pastePromptError'));
      return;
    }

    try {
      setIsPasteModalOpen(false);
      const raw = pastedJson;
      setPastedJson('');
      await importEnvironmentContent(raw);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : t('environment.modal.invalidFormatError'));
    }
  };

  const handleConflictAsCopy = async () => {
    if (!conflict) return;
    setIsResolvingConflict(true);
    setErrorMsg(null);
    setConflictErrorMsg(null);
    try {
      const existingCopyDraft =
        retryCopyEnvDraftRef.current &&
        retryCopyEnvDraftRef.current.existingEnvId === conflict.existingEnv.id &&
        (environments || []).some(
          (e) => e.id === retryCopyEnvDraftRef.current?.id && e._syncStatus === 'pending'
        )
          ? retryCopyEnvDraftRef.current
          : null;

      const existingNames = environments.map((e) => e.name);
      const copyName = existingCopyDraft
        ? existingCopyDraft.name
        : generateCopyEnvironmentName(conflict.incomingEnv.name, existingNames);
      const copyEnv = cloneEnvironmentWithNewIds(conflict.incomingEnv, copyName);
      if (existingCopyDraft) {
        copyEnv.id = existingCopyDraft.id;
      }
      retryCopyEnvDraftRef.current = {
        existingEnvId: conflict.existingEnv.id,
        id: copyEnv.id,
        name: copyName,
      };

      const newId = await addEnvironment(copyEnv, { isRetry: Boolean(existingCopyDraft) });
      retryCopyEnvDraftRef.current = null;
      setSelectedEnvId(newId);
      pendingImportSummaryRef.current.imported += 1;
      pendingImportSummaryRef.current.lastId = newId;
      pendingImportSummaryRef.current.lastName = copyName;
      setSuccessMsg(t('environment.modal.importedAsCopy', { name: copyName }));
      setTimeout(() => setSuccessMsg(null), 3000);
      setConflict(null);
      await processPendingEnvQueue();
    } catch (err: unknown) {
      setConflictErrorMsg(err instanceof Error ? err.message : t('environment.modal.copyFailed'));
    } finally {
      setIsResolvingConflict(false);
    }
  };

  const handleConflictReplace = async () => {
    if (!conflict) return;
    setIsResolvingConflict(true);
    setErrorMsg(null);
    setConflictErrorMsg(null);
    try {
      await replaceEnvironment(conflict.existingEnv.id, conflict.incomingEnv);
      setSelectedEnvId(conflict.existingEnv.id);
      pendingImportSummaryRef.current.imported += 1;
      pendingImportSummaryRef.current.lastId = conflict.existingEnv.id;
      pendingImportSummaryRef.current.lastName = conflict.existingEnv.name;
      setSuccessMsg(t('environment.modal.replacedSuccess', { name: conflict.existingEnv.name }));
      setTimeout(() => setSuccessMsg(null), 3000);
      setConflict(null);
      await processPendingEnvQueue();
    } catch (err: unknown) {
      if (useApiStore.getState().environmentOccConflict) {
        pendingEnvQueueRef.current = [];
        setConflict(null);
      } else {
        setConflictErrorMsg(err instanceof Error ? err.message : t('environment.modal.replaceFailed'));
      }
    } finally {
      setIsResolvingConflict(false);
    }
  };

  return (
    <div data-modal="true" role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="flex h-[min(580px,90dvh)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl md:flex-row">
        {/* Hidden File Picker for Import */}
        <input
          type="file"
          ref={fileInputRef}
          accept=".json,application/json,text/plain"
          onChange={handleFileUpload}
          className="hidden"
        />

        {/* Left Side: Environment List (Accordion on mobile, Sidebar on desktop) */}
        <div className="flex w-full shrink-0 flex-col border-b border-line bg-card/40 p-2.5 md:shrink md:w-64 md:border-b-0 md:border-r md:p-4">
          {/* Mobile Accordion Header */}
          <div className="flex items-center justify-between gap-2 md:hidden">
            <button
              type="button"
              onClick={() => setIsMobileEnvListOpen((prev) => !prev)}
              aria-expanded={isMobileEnvListOpen}
              className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-line bg-element/70 px-2.5 py-1.5 text-left hover:bg-hover transition"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Globe className="h-3.5 w-3.5 shrink-0 text-sky-500 dark:text-sky-400" />
                <span className="truncate text-xs font-semibold text-tx-primary">
                  {currentEnv?.name || t('environment.modal.title')}
                </span>
                {currentEnv && currentEnv.id === activeEnvironmentId && (
                  <span className="inline-flex items-center gap-0.5 rounded border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                    {t('environment.modal.activeBadge')}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-1 shrink-0 text-[10px] font-medium text-tx-faint">
                <span>({environments.length})</span>
                {isMobileEnvListOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </span>
            </button>
            {!isCreateDisabled && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleImportFileClick}
                  className="rounded-lg p-1.5 text-tx-muted hover:bg-hover hover:text-sky-500 transition"
                  title={t('environment.modal.importTitle')}
                >
                  <Upload className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingEnv(true);
                    setIsMobileEnvListOpen(true);
                  }}
                  className="rounded-lg p-1.5 text-tx-muted hover:bg-hover hover:text-tx-primary transition"
                  title={t('environment.modal.createTitle')}
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          {/* Desktop Sidebar Header */}
          <div className="hidden md:flex items-center justify-between pb-3 border-b border-line">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-sky-500 dark:text-sky-400" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-tx-secondary">
                {t('environment.modal.title')}
              </h2>
            </div>
            <div className="flex items-center gap-1">
              {!isCreateDisabled && (
                <>
                  <button
                    onClick={handleImportFileClick}
                    className="rounded-lg p-1 text-tx-muted hover:bg-hover hover:text-sky-500 transition"
                    title={t('environment.modal.importTitle')}
                  >
                    <Upload className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setIsAddingEnv(true)}
                    className="rounded-lg p-1 text-tx-muted hover:bg-hover hover:text-tx-primary transition"
                    title={t('environment.modal.createTitle')}
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div
            className={`${
              isMobileEnvListOpen || isAddingEnv ? 'flex max-h-[34dvh] mt-2' : 'hidden'
            } min-h-0 flex-col md:mt-0 md:flex md:flex-1 md:max-h-none`}
          >

          {isAddingEnv && (
            <div className="mt-3 flex flex-col gap-2 rounded-xl border border-line bg-card p-2.5">
              <input
                type="text"
                value={newEnvName}
                onChange={(e) => setNewEnvName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleCreateEnv()}
                placeholder={t('environment.modal.namePlaceholder')}
                autoFocus
                className="w-full rounded-lg border border-line bg-element px-2 py-1 text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none"
              />
              {canManageEnvPermission && (
                <div className="flex items-center gap-1.5 text-[10px] text-tx-muted">
                  <Shield className="h-3 w-3 text-tx-muted shrink-0" />
                  <button
                    type="button"
                    onClick={() => setIsNewEnvPermModalOpen(true)}
                    className="flex items-center justify-between w-full rounded border border-line bg-card px-2 py-1 text-[11px] text-tx-secondary hover:border-line-strong transition"
                  >
                    <span>
                      {t('environment.modal.accessPrefix')}{' '}
                      {newEnvMinRole === 'admin'
                        ? t('environment.permission.roleAdminTitle')
                        : newEnvMinRole === 'maintainer'
                          ? t('environment.permission.roleMaintainerTitle')
                          : newEnvMinRole === 'contributor'
                            ? t('environment.permission.roleContributorTitle')
                            : t('environment.permission.roleReaderTitle')}
                    </span>
                    <span className="text-[10px] text-sky-500 dark:text-sky-400 font-semibold">{t('environment.modal.changeButton')}</span>
                  </button>
                </div>
              )}
              <div className="flex justify-end gap-1.5 pt-1">
                <button
                  onClick={() => setIsAddingEnv(false)}
                  className="rounded px-2 py-0.5 text-[11px] text-tx-muted hover:text-tx-primary"
                >
                  {t('common.actions.cancel')}
                </button>
                <button
                  onClick={handleCreateEnv}
                  className="rounded bg-sky-500 px-2.5 py-0.5 text-[11px] font-bold text-white hover:bg-sky-400"
                >
                  {t('environment.modal.createButton')}
                </button>
              </div>
            </div>
          )}

          <div className="mt-3 flex-1 overflow-y-auto space-y-1">
            {environments.map((env) => {
              const isSelected = env.id === currentEnv?.id;
              const isActive = env.id === activeEnvironmentId;

              return (
                <div
                  key={env.id}
                  onClick={() => handleSelectEnv(env.id)}
                  className={`group flex items-center justify-between rounded-xl px-3 py-2 text-xs cursor-pointer transition ${isSelected
                      ? 'bg-element text-tx-primary font-semibold'
                      : 'text-tx-muted hover:bg-hover hover:text-tx-secondary'
                    }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Layers className="h-3.5 w-3.5 shrink-0 text-tx-muted group-hover:text-sky-500" />
                    <span className="truncate">{env.name}</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {env.minRole === 'admin' && (
                      <span className="flex items-center gap-0.5 text-[9px] text-rose-500 dark:text-rose-400 bg-rose-500/10 px-1.5 py-0.5 rounded border border-rose-500/30 font-medium shrink-0" title={t('environment.modal.adminTitle')}>
                        <Shield className="h-2.5 w-2.5" />
                        {t('environment.modal.adminShort')}
                      </span>
                    )}
                    {env.minRole === 'maintainer' && (
                      <span className="flex items-center gap-0.5 text-[9px] text-sky-600 dark:text-sky-400 bg-sky-500/10 px-1.5 py-0.5 rounded border border-sky-500/30 font-medium shrink-0" title={t('environment.modal.maintainerTitle')}>
                        <Shield className="h-2.5 w-2.5" />
                        {t('environment.modal.maintainerShort')}
                      </span>
                    )}
                    {env.minRole === 'contributor' && (
                      <span className="flex items-center gap-0.5 text-[9px] text-amber-600 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/30 font-medium shrink-0" title={t('environment.modal.contributorTitle')}>
                        <Shield className="h-2.5 w-2.5" />
                        {t('environment.modal.contributorShort')}
                      </span>
                    )}
                    {isActive && (
                      <span className="flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400 font-bold bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20 shrink-0">
                        <Check className="h-2.5 w-2.5" />
                        {t('environment.modal.activeBadge')}
                      </span>
                    )}
                    {canModifyEnvironment(env.minRole, activeScope, workspaceMode, effectiveUserRole) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRequestDuplicateEnv(env);
                        }}
                        aria-label={t('environment.modal.duplicateAriaLabel', { name: env.name })}
                        title={t('environment.modal.duplicateTitle')}
                        className="rounded p-1 text-tx-muted opacity-100 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 hover:bg-card hover:text-sky-500 transition shrink-0"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Quick Import Link on Left Footer */}
          {!isCreateDisabled && (
            <div className="pt-2.5 md:pt-3 border-t border-line flex items-center justify-between text-[11px] text-tx-muted">
              <button
                onClick={handleImportFileClick}
                className="flex items-center gap-1.5 text-sky-500 dark:text-sky-400 hover:text-sky-600 dark:hover:text-sky-300 transition"
              >
                <Upload className="h-3 w-3" />
                <span>{t('environment.modal.importFileButton')}</span>
              </button>
              <button
                onClick={() => {
                  setIsMobileEnvListOpen(false);
                  setIsPasteModalOpen(true);
                }}
                className="flex items-center gap-1 text-tx-muted hover:text-tx-primary transition"
              >
                <FileCode className="h-3 w-3" />
                <span>{t('environment.modal.pasteJsonButton')}</span>
              </button>
            </div>
          )}
          </div>
        </div>

        {/* Right Side: Variable Table & Edit */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface p-3 md:p-6">
          <div className="flex shrink-0 items-start justify-between gap-2 border-b border-line pb-2.5 md:pb-3.5">
            {currentEnv ? (
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 sm:gap-2">
                <input
                  type="text"
                  value={currentEnv.name}
                  disabled={isEnvReadOnly}
                  onChange={(e) => updateEnvironment(currentEnv.id, { name: e.target.value })}
                  className="min-w-0 max-w-full bg-transparent font-bold text-sm text-tx-primary focus:outline-none focus:border-b focus:border-sky-500 px-1 py-0.5 rounded disabled:opacity-80"
                />
                <button
                  onClick={() =>
                    setActiveEnvironmentId(
                      activeEnvironmentId === currentEnv.id ? null : currentEnv.id
                    )
                  }
                  className={`rounded-lg px-2 py-1 text-[11px] sm:text-xs font-semibold transition shrink-0 ${activeEnvironmentId === currentEnv.id
                      ? 'hidden md:inline-flex bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                      : 'border border-line bg-card text-tx-secondary hover:text-tx-primary hover:bg-hover'
                    }`}
                >
                  {activeEnvironmentId === currentEnv.id
                    ? t('environment.modal.activeEnvironmentButton')
                    : t('environment.modal.setAsActiveButton')}
                </button>

                {isProjectScope && (
                  <button
                    type="button"
                    disabled={isEnvReadOnly || !canManageEnvPermission}
                    onClick={() => setIsPermModalOpen(true)}
                    className="flex items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-[11px] sm:text-xs hover:border-line-strong hover:bg-hover transition disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer shrink-0"
                    title={
                      !canManageEnvPermission
                        ? t('environment.modal.accessNoPermTitle')
                        : isEnvReadOnly
                          ? t('environment.modal.accessReadOnlyTitle')
                          : t('environment.modal.accessChangeTitle')
                    }
                  >
                    <Shield
                      className={`h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0 ${currentEnv.minRole === 'admin'
                          ? 'text-rose-500 dark:text-rose-400'
                          : currentEnv.minRole === 'maintainer'
                            ? 'text-sky-500 dark:text-sky-400'
                            : currentEnv.minRole === 'contributor'
                              ? 'text-amber-500 dark:text-amber-400'
                              : 'text-emerald-500 dark:text-emerald-400'
                        }`}
                    />
                    <span className="text-tx-muted hidden sm:inline">{t('environment.modal.accessPrefix')}</span>
                    <span className="font-semibold text-tx-secondary">
                      {currentEnv.minRole === 'admin'
                        ? t('environment.permission.roleAdminTitle')
                        : currentEnv.minRole === 'maintainer'
                          ? t('environment.permission.roleMaintainerTitle')
                          : currentEnv.minRole === 'contributor'
                            ? t('environment.permission.roleContributorTitle')
                            : t('environment.permission.roleReaderTitle')}
                    </span>
                  </button>
                )}

                {isEnvReadOnly && (
                  <span className="flex items-center gap-1 rounded-md border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400 shrink-0">
                    <Lock className="h-3 w-3" />
                    {t('environment.modal.readOnlyBadge')}
                  </span>
                )}
              </div>
            ) : (
              <div className="text-xs text-tx-muted">{t('environment.modal.selectEnvironment')}</div>
            )}

            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              {currentEnv && (
                <button
                  type="button"
                  onClick={() => handleRequestDuplicateEnv(currentEnv)}
                  disabled={isEnvReadOnly}
                  className="flex items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-[11px] sm:text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary disabled:opacity-40 disabled:cursor-not-allowed transition"
                  title={isEnvReadOnly ? t('environment.modal.duplicateNoPermTitle') : t('environment.modal.duplicateTitle')}
                >
                  <Copy className="h-3.5 w-3.5 text-tx-muted" />
                  <span>{t('environment.modal.duplicateButton')}</span>
                </button>
              )}
              {currentEnv && (
                <button
                  onClick={handleExportEnv}
                  className="flex items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-[11px] sm:text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition"
                  title={t('environment.modal.exportTitle')}
                >
                  <Download className="h-3.5 w-3.5 text-tx-muted" />
                  <span>{t('environment.modal.exportButton')}</span>
                </button>
              )}

              {currentEnv && (
                <button
                  onClick={() => setShowDeleteConfirm(true)}
                  disabled={isEnvReadOnly || !canDeleteEnv}
                  className="rounded-lg p-1.5 text-tx-muted hover:bg-hover hover:text-rose-500 disabled:opacity-40 disabled:cursor-not-allowed transition"
                  title={
                    !canDeleteEnv
                      ? t('environment.modal.deleteNoPermTitle')
                      : isEnvReadOnly
                        ? t('environment.modal.deleteReadOnlyTitle')
                        : t('environment.modal.deleteTitle')
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
              <button
                onClick={handleRequestClose}
                className="rounded-lg p-1.5 text-tx-muted hover:bg-hover hover:text-tx-primary transition"
              >
                <X className="h-4 w-4 sm:h-5 sm:w-5" />
              </button>
            </div>
          </div>

          {/* Feedback alerts */}
          {errorMsg && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-600 dark:text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-600 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Paste JSON Modal overlay */}
          {isPasteModalOpen ? (
            <div className="flex flex-1 flex-col space-y-3 mt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-tx-secondary">
                  {t('environment.modal.pasteModalPrompt')}
                </span>
                <button
                  onClick={() => setIsPasteModalOpen(false)}
                  className="text-xs text-tx-muted hover:text-tx-primary"
                >
                  {t('common.actions.cancel')}
                </button>
              </div>
              <textarea
                value={pastedJson}
                onChange={(e) => setPastedJson(e.target.value)}
                onKeyDown={(e) =>
                  handleCodeEditorKeyDown(e, {
                    onChange: (val) => setPastedJson(val),
                  })
                }
                placeholder='{\n  "name": "My Environment",\n  "values": [{ "key": "baseUrl", "value": "https://api.example.com" }]\n}\n// Or http-client.env.json:\n// { "dev": { "baseUrl": "https://dev.example.com" } }'
                className="flex-1 rounded-xl border border-line bg-card p-3 font-mono text-xs text-tx-primary placeholder-tx-faint focus:border-sky-500 focus:outline-none resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setIsPasteModalOpen(false)}
                  className="rounded-xl px-4 py-2 text-xs font-medium text-tx-muted hover:bg-hover hover:text-tx-primary"
                >
                  {t('common.actions.cancel')}
                </button>
                <button
                  onClick={handlePasteImport}
                  className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-sky-500/20 hover:from-sky-400 hover:to-blue-500 active:scale-95 transition"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {t('environment.modal.importEnvironmentButton')}
                </button>
              </div>
            </div>
          ) : currentEnv ? (
            <div className="flex flex-1 flex-col min-h-0 overflow-hidden mt-2.5 md:mt-3">
              <OverviewMetadataCard
                compact
                datesOnly
                collapsible
                isExpanded={isAuditCardExpanded}
                onToggleExpand={() => setIsAuditCardExpanded((prev) => !prev)}
                entityType="environment"
                isOffline={workspaceMode !== 'cloud'}
                scopeType={workspaceMode === 'cloud' ? (isProjectScope ? 'project' : 'workspace') : 'offline'}
                createdAt={currentEnv.createdAt}
                updatedAt={currentEnv.updatedAt}
                actorMeta={currentEnv}
              />

              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 mb-2">
                <p className="text-[11px] text-tx-muted leading-snug">
                  {tRich('environment.modal.valuesLegend', undefined, {
                    initial: (chunks) => <span className="text-sky-600 dark:text-sky-300 font-semibold">{chunks}</span>,
                    current: (chunks) => <span className="text-amber-600 dark:text-amber-300 font-semibold">{chunks}</span>,
                  })}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0 ml-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setDraftKeys({});
                      setDraftInitialValues({});
                      resetEnvironmentCurrentValues(currentEnv.id);
                      setSuccessMsg(t('environment.modal.resetAllSuccess'));
                      setTimeout(() => setSuccessMsg(null), 2500);
                    }}
                    className="flex items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-[11px] font-medium text-tx-muted hover:bg-hover hover:text-tx-primary transition"
                    title={t('environment.modal.resetAllTitle')}
                  >
                    <RotateCcw className="h-3 w-3 text-sky-500 dark:text-sky-400" />
                    <span>{t('environment.modal.resetAllButton')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isEnvReadOnly}
                    onClick={() => {
                      setDraftKeys({});
                      setDraftInitialValues({});
                      persistEnvironmentCurrentValues(currentEnv.id);
                      setSuccessMsg(t('environment.modal.persistAllSuccess'));
                      setTimeout(() => setSuccessMsg(null), 2500);
                    }}
                    className="flex items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-[11px] font-medium text-tx-muted hover:bg-hover hover:text-tx-primary disabled:opacity-40 disabled:cursor-not-allowed transition"
                    title={isEnvReadOnly ? t('environment.modal.readOnlyCloudTitle') : t('environment.modal.persistAllTitle')}
                  >
                    <UploadCloud className="h-3 w-3 text-emerald-500 dark:text-emerald-400" />
                    <span>{t('environment.modal.persistAllButton')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isEnvReadOnly}
                    onClick={() => addEnvironmentVariable(currentEnv.id)}
                    className="flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-600 dark:text-sky-300 hover:bg-sky-500/20 disabled:opacity-40 disabled:cursor-not-allowed transition"
                    title={isEnvReadOnly ? t('environment.modal.readOnlyShort') : t('environment.modal.addVariableButton')}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('environment.modal.addVariableButton')}</span>
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-auto [scrollbar-gutter:stable] rounded-xl border border-line bg-card/30">
                <table className="w-full min-w-[560px] text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-line bg-element text-tx-muted">
                    <tr>
                      <th className="w-10 px-3 py-2 text-center">{t('environment.modal.tableUse')}</th>
                      <th className="w-40 px-3 py-2 font-medium">{t('environment.modal.tableVariableName')}</th>
                      <th className="px-3 py-2 font-medium">
                        <div className="flex items-center gap-1.5">
                          <span>{t('environment.modal.tableInitialValue')}</span>
                          <span className="rounded bg-sky-500/10 px-1 py-0.5 text-[9px] font-normal text-sky-600 dark:text-sky-400 border border-sky-500/20">{t('environment.modal.syncedToCloudBadge')}</span>
                        </div>
                      </th>
                      <th className="px-3 py-2 font-medium">
                        <div className="flex items-center gap-1.5">
                          <span>{t('environment.modal.tableCurrentValue')}</span>
                          <span className="rounded bg-amber-500/10 px-1 py-0.5 text-[9px] font-normal text-amber-600 dark:text-amber-300 border border-amber-500/20">{t('environment.modal.localSessionBadge')}</span>
                        </div>
                      </th>
                      <th className="w-20 px-2 py-2 text-center font-medium">{t('environment.modal.tableActions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {currentEnv.variables.map((v) => {
                      const savedKey = v.key ?? '';
                      const savedInitial = v.initialValue ?? v.value ?? '';
                      const currentVal = v.currentValue !== undefined ? v.currentValue : savedInitial;
                      const draftKey = draftKeys[v.id];
                      const draftInitial = draftInitialValues[v.id];
                      const displayedKey = draftKey !== undefined ? draftKey : savedKey;
                      const displayedInitialVal = draftInitial !== undefined ? draftInitial : savedInitial;

                      const isKeyDirty = draftKey !== undefined && draftKey !== savedKey;
                      const isInitialDirty = draftInitial !== undefined && draftInitial !== savedInitial;
                      const isRowDirty = isKeyDirty || isInitialDirty;
                      const isTeamCloudEnv =
                        workspaceMode === 'cloud' && cloudConfig.activeScope?.type === 'project';
                      const inlineLeakLabel = detectInlineSecretPatterns(displayedInitialVal);
                      const showInitialSecretWarning = Boolean(
                        displayedInitialVal.trim() &&
                          !/^\{\{[^{}]+\}\}$/.test(displayedInitialVal.trim()) &&
                          (inlineLeakLabel || (isTeamCloudEnv && isSensitiveVariableKey(displayedKey)))
                      );

                      return (
                        <tr key={v.id} className="group hover:bg-hover transition">
                          <td className="px-3 py-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={v.enabled}
                              disabled={isEnvReadOnly}
                              onChange={(e) =>
                                updateEnvironmentVariable(currentEnv.id, v.id, {
                                  enabled: e.target.checked,
                                })
                              }
                              className="h-3.5 w-3.5 rounded border-line bg-card text-sky-500 accent-sky-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={displayedKey}
                              disabled={isEnvReadOnly}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDraftKeys((prev) => ({
                                  ...prev,
                                  [v.id]: val,
                                }));
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveRow(v.id);
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  handleDiscardRow(v.id);
                                }
                              }}
                              placeholder={t('environment.modal.keyPlaceholder')}
                              className={`w-full rounded bg-transparent px-2 py-1 font-mono text-xs text-sky-600 dark:text-sky-400 placeholder-tx-faint focus:bg-card focus:outline-none focus:ring-1 focus:ring-sky-500/50 disabled:opacity-60 disabled:cursor-not-allowed transition ${
                                isKeyDirty ? 'ring-1 ring-amber-500/50 border border-amber-500/40 bg-amber-500/5' : ''
                              }`}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={displayedInitialVal}
                                disabled={isEnvReadOnly}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setDraftInitialValues((prev) => ({
                                    ...prev,
                                    [v.id]: val,
                                  }));
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSaveRow(v.id);
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    handleDiscardRow(v.id);
                                  }
                                }}
                                placeholder={t('environment.modal.initialPlaceholder')}
                                className={`flex-1 min-w-0 rounded bg-transparent px-2 py-1 font-mono text-xs text-tx-primary placeholder-tx-faint focus:bg-card focus:outline-none focus:ring-1 focus:ring-sky-500/50 disabled:opacity-60 disabled:cursor-not-allowed transition ${
                                  isInitialDirty ? 'ring-1 ring-amber-500/50 border border-amber-500/40 bg-amber-500/5' : ''
                                }`}
                              />
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={!isRowDirty || isEnvReadOnly}
                                  onClick={() => handleSaveRow(v.id)}
                                  className={`flex items-center justify-center h-6 w-6 rounded transition ${
                                    isRowDirty
                                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 border border-emerald-500/40 cursor-pointer shadow-xs'
                                      : 'text-tx-faint opacity-30 cursor-not-allowed'
                                  }`}
                                  title={isRowDirty ? t('environment.modal.saveVarTitle') : t('environment.modal.noUnsavedChangesTitle')}
                                  aria-label={t('environment.modal.saveVarAriaLabel')}
                                >
                                  <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                                </button>
                                <button
                                  type="button"
                                  disabled={!isRowDirty || isEnvReadOnly}
                                  onClick={() => handleDiscardRow(v.id)}
                                  className={`flex items-center justify-center h-6 w-6 rounded transition ${
                                    isRowDirty
                                      ? 'bg-rose-500/15 text-rose-500 dark:text-rose-400 hover:bg-rose-500/25 border border-rose-500/40 cursor-pointer shadow-xs'
                                      : 'text-tx-faint opacity-30 cursor-not-allowed'
                                  }`}
                                  title={isRowDirty ? t('environment.modal.cancelChangesTitle') : t('environment.modal.noUnsavedChangesTitle')}
                                  aria-label={t('environment.modal.cancelChangesAriaLabel')}
                                >
                                  <X className="h-3.5 w-3.5 stroke-[2.5]" />
                                </button>
                              </div>
                            </div>
                            {showInitialSecretWarning && (
                              <div className="mt-1 px-2 text-[10px] leading-snug text-amber-600 dark:text-amber-400">
                                {inlineLeakLabel
                                  ? t('environment.modal.hardcodedLeakWarning', { label: inlineLeakLabel })
                                  : t('environment.modal.sensitiveTeamWarning')}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={currentVal}
                              onChange={(e) =>
                                updateEnvironmentVariable(currentEnv.id, v.id, {
                                  currentValue: e.target.value,
                                })
                              }
                              placeholder={t('environment.modal.currentPlaceholder')}
                              className="w-full rounded bg-transparent px-2 py-1 font-mono text-xs text-amber-600 dark:text-amber-300 placeholder-tx-faint focus:bg-card focus:outline-none focus:ring-1 focus:ring-amber-500/50"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  updateEnvironmentVariable(currentEnv.id, v.id, {
                                    currentValue: savedInitial,
                                  })
                                }
                                className="rounded p-1 text-tx-muted hover:bg-hover hover:text-sky-500 transition"
                                title={t('environment.modal.resetRowTitle')}
                              >
                                <RotateCcw className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={isEnvReadOnly}
                                onClick={() => {
                                  setDraftKeys((prev) => {
                                    const next = { ...prev };
                                    delete next[v.id];
                                    return next;
                                  });
                                  setDraftInitialValues((prev) => {
                                    const next = { ...prev };
                                    delete next[v.id];
                                    return next;
                                  });
                                  updateEnvironmentVariable(currentEnv.id, v.id, {
                                    initialValue: currentVal,
                                    value: currentVal,
                                  });
                                }}
                                className="rounded p-1 text-tx-muted hover:bg-hover hover:text-emerald-500 disabled:opacity-20 disabled:cursor-not-allowed transition"
                                title={isEnvReadOnly ? t('environment.modal.readOnlyCloudTitle') : t('environment.modal.persistRowTitle')}
                              >
                                <UploadCloud className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDraftKeys((prev) => {
                                    const next = { ...prev };
                                    delete next[v.id];
                                    return next;
                                  });
                                  setDraftInitialValues((prev) => {
                                    const next = { ...prev };
                                    delete next[v.id];
                                    return next;
                                  });
                                  removeEnvironmentVariable(currentEnv.id, v.id);
                                }}
                                disabled={isEnvReadOnly}
                                className="rounded p-1 text-tx-muted opacity-60 hover:bg-hover hover:text-rose-500 group-hover:opacity-100 disabled:opacity-20 disabled:cursor-not-allowed transition"
                                title={isEnvReadOnly ? t('environment.modal.readOnlyShort') : t('environment.modal.deleteVarTitle')}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div className="h-4 min-w-[560px]" aria-hidden="true" />
              </div>

              <div className="mt-2.5 flex shrink-0 items-center justify-between gap-2">
                <span className="text-[11px] text-tx-faint">
                  {currentEnv.variables.length === 1
                    ? t('environment.modal.variableCountSingle', { count: currentEnv.variables.length })
                    : t('environment.modal.variableCountPlural', { count: currentEnv.variables.length })}
                </span>

                <button
                  type="button"
                  onClick={handleRequestClose}
                  className="rounded-xl border border-line bg-element px-4 py-1.5 text-xs font-semibold text-tx-primary hover:bg-hover transition"
                >
                  {t('environment.modal.doneButton')}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center px-6">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-line bg-card text-tx-muted">
                <Layers className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <div className="text-xs font-semibold text-tx-primary">{t('environment.modal.emptyTitle')}</div>
                <p className="text-[11px] text-tx-muted max-w-xs">
                  {isCreateDisabled
                    ? t('environment.modal.emptyReadOnlyHint')
                    : t('environment.modal.emptyHint')}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {!isCreateDisabled && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingEnv(true);
                      setIsMobileEnvListOpen(true);
                    }}
                    className="flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 transition"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('environment.modal.newEnvironmentButton')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRequestClose}
                  className="rounded-xl border border-line bg-element px-4 py-1.5 text-xs font-semibold text-tx-primary hover:bg-hover transition"
                >
                  {t('environment.modal.doneButton')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {pendingExitAction && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCancelExit();
          }}
          data-modal="true"
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150 select-none"
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-2xl animate-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-500 dark:text-amber-400">
                <AlertTriangle className="h-5 w-5" />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-tx-primary">{t('environment.modal.unsavedTitle')}</h3>
                  <button
                    type="button"
                    onClick={handleCancelExit}
                    className="rounded-lg p-1 text-tx-muted hover:bg-hover hover:text-tx-primary transition cursor-pointer"
                    title={t('common.actions.cancel')}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-2 text-xs leading-relaxed text-tx-muted">
                  {tRich(
                    'environment.modal.unsavedPrompt',
                    {
                      name: currentEnv?.name || '',
                      action:
                        pendingExitAction.type === 'close'
                          ? t('environment.modal.unsavedActionClosing')
                          : t('environment.modal.unsavedActionSwitching'),
                    },
                    {
                      strong: (chunks) => <strong className="text-tx-primary font-mono">{chunks}</strong>,
                    },
                  )}
                </div>

                <div className="mt-3 max-h-32 overflow-y-auto space-y-1 rounded-xl border border-line bg-card/60 p-2.5">
                  {currentEnv?.variables
                    .filter((v) => {
                      const savedKey = v.key ?? '';
                      const savedInitial = v.initialValue ?? v.value ?? '';
                      const isKeyDirty = draftKeys[v.id] !== undefined && draftKeys[v.id] !== savedKey;
                      const isInitialDirty = draftInitialValues[v.id] !== undefined && draftInitialValues[v.id] !== savedInitial;
                      return isKeyDirty || isInitialDirty;
                    })
                    .map((v) => {
                      const displayK = draftKeys[v.id] !== undefined ? draftKeys[v.id] : v.key;
                      const displayI = draftInitialValues[v.id] !== undefined ? draftInitialValues[v.id] : (v.initialValue ?? v.value ?? '');
                      return (
                        <div key={v.id} className="flex items-center justify-between text-[11px] font-mono">
                          <span className="text-sky-500 truncate max-w-[40%] font-semibold">{displayK || t('environment.modal.untitledVar')}</span>
                          <span className="text-tx-muted truncate max-w-[55%] text-right">{displayI}</span>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-line">
              <button
                type="button"
                onClick={handleCancelExit}
                className="rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition cursor-pointer"
              >
                {t('common.actions.cancel')}
              </button>

              <button
                type="button"
                onClick={handleDiscardAllDraftsAndProceed}
                className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition cursor-pointer"
              >
                {t('environment.modal.discardButton')}
              </button>

              <button
                type="button"
                onClick={handleSaveAllDraftsAndProceed}
                className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-sky-500/20 hover:from-sky-400 hover:to-blue-500 active:scale-95 transition cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{t('environment.modal.saveChangesButton')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={() => {
          if (currentEnv) {
            const nextEnv = environments.find((e) => e.id !== currentEnv.id);
            if (nextEnv) {
              setSelectedEnvId(nextEnv.id);
            }
            deleteEnvironment(currentEnv.id);
            setShowDeleteConfirm(false);
          }
        }}
        title={t('environment.modal.deleteConfirmTitle')}
        message={
          <span>
            {tRich(
              'environment.modal.deleteConfirmMessage',
              { name: currentEnv?.name || '' },
              {
                strong: (chunks) => <strong className="text-tx-primary">{chunks}</strong>,
              },
            )}
          </span>
        }
        confirmText={t('environment.modal.deleteConfirmAction')}
        variant="danger"
      />

      {conflict && (
        <EnvironmentConflictModal
          isOpen={Boolean(conflict)}
          onClose={() => {
            setConflict(null);
            void processPendingEnvQueue();
          }}
          existingEnv={conflict.existingEnv}
          incomingEnv={conflict.incomingEnv}
          diff={conflict.diff}
          onImportAsCopy={handleConflictAsCopy}
          onReplace={handleConflictReplace}
          isResolving={isResolvingConflict}
          errorMsg={conflictErrorMsg}
        />
      )}

      <ExportModal
        isOpen={Boolean(exportTarget)}
        onClose={() => setExportTarget(null)}
        target={exportTarget}
      />

      {currentEnv && (
        <EnvironmentPermissionModal
          isOpen={isPermModalOpen}
          onClose={() => setIsPermModalOpen(false)}
          environmentName={currentEnv.name}
          currentRole={currentEnv.minRole || 'reader'}
          onSave={(role) => {
            updateEnvironment(currentEnv.id, { minRole: role });
          }}
        />
      )}

      <EnvironmentPermissionModal
        isOpen={isNewEnvPermModalOpen}
        onClose={() => setIsNewEnvPermModalOpen(false)}
        environmentName={newEnvName.trim() || t('environment.modal.newEnvironmentDefaultName')}
        currentRole={newEnvMinRole}
        onSave={(role) => {
          setNewEnvMinRole(role);
        }}
      />

      <DuplicateEnvironmentModal
        isOpen={Boolean(duplicateTargetEnv)}
        onClose={() => setDuplicateTargetEnv(null)}
        environment={duplicateTargetEnv}
        onDuplicated={(result: DuplicateActionResult) => {
          const isSameScopeTarget =
            workspaceMode === 'offline'
              ? result.targetScope?.type === 'offline_workspace' &&
                result.targetScope.id === activeOfflineWorkspaceId
              : Boolean(
                  activeScope &&
                    result.targetScope?.type === activeScope.type &&
                    result.targetScope?.id === activeScope.id,
                );
          if (isSameScopeTarget && result.createdEnvironmentId) {
            setDraftKeys({});
            setDraftInitialValues({});
            setSelectedEnvId(result.createdEnvironmentId);
            setSuccessMsg(
              t('environment.modal.duplicatedSameScope', {
                name: result.name || t('environment.modal.copyDefaultName'),
              }),
            );
          } else {
            setSuccessMsg(
              t('environment.modal.duplicatedCrossScope', {
                name: result.name || t('environment.modal.copyDefaultName'),
                target: result.targetScope?.name || t('environment.modal.targetWorkspaceFallback'),
              }),
            );
          }
          setTimeout(() => setSuccessMsg(null), 3000);
        }}
      />
    </div>
  );
};

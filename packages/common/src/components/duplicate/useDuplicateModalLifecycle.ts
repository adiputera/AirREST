import { useState, useEffect, useRef, useCallback } from 'react';
import { DuplicateActionResult } from '../../types/api';
import { useBackHandler } from '../../lib/backNavigation';
import { t } from '../../i18n';

export interface DuplicateRecoveryNotice {
  kind: 'committed_partial' | 'deleted' | 'uncertain' | 'rejected';
  message: string;
}

interface UseDuplicateModalLifecycleOptions {
  isOpen: boolean;
  hasEntity: boolean;
  modalContextKey: string;
  returnFocusTo?: HTMLElement | null;
  backPriority?: number;
  onClose: () => void;
}

interface ReconcileOutcomeOptions {
  result: DuplicateActionResult;
  entityName: string;
  deletedEntityLabel: string;
  fallbackError: string;
  isResume: boolean;
  detailsUnavailableTargetWord?: string;
  onCommitted?: (result: DuplicateActionResult) => void;
}

/** Manages modal dialog focus/Escape lifecycle, stale async context guards, and duplicate outcome reconciliation. */
export function useDuplicateModalLifecycle({
  isOpen,
  hasEntity,
  modalContextKey,
  returnFocusTo,
  backPriority = 20,
  onClose,
}: UseDuplicateModalLifecycleOptions) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resumingOpId, setResumingOpId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<DuplicateRecoveryNotice | null>(null);
  const [reconcilePending, setReconcilePending] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const pendingOpIdRef = useRef<string | null>(null);
  const contextGenRef = useRef(0);
  const prevContextKeyRef = useRef(modalContextKey);

  if (prevContextKeyRef.current !== modalContextKey) {
    prevContextKeyRef.current = modalContextKey;
    contextGenRef.current += 1;
  }

  const isBusy = isSubmitting || resumingOpId !== null;

  const resetFeedbackState = useCallback((clearOpId = true) => {
    if (clearOpId) {
      pendingOpIdRef.current = null;
    }
    setReconcilePending(false);
    setErrorMsg(null);
    setRecoveryNotice(null);
  }, []);

  const resetAllOnScopeChange = useCallback(() => {
    setIsSubmitting(false);
    setResumingOpId(null);
    pendingOpIdRef.current = null;
    setReconcilePending(false);
    setErrorMsg(null);
    setRecoveryNotice(null);
  }, []);

  const handleClose = useCallback(() => {
    if (isSubmitting || resumingOpId !== null) return;
    pendingOpIdRef.current = null;
    setReconcilePending(false);
    setErrorMsg(null);
    setRecoveryNotice(null);
    onClose();
  }, [isSubmitting, resumingOpId, onClose]);

  useBackHandler(isOpen && hasEntity, handleClose, backPriority);

  useEffect(() => {
    if (isOpen && hasEntity) {
      previousFocusRef.current = returnFocusTo || (document.activeElement as HTMLElement | null);
      setTimeout(() => {
        dialogRef.current?.focus();
      }, 0);
      return;
    }
    if (!isOpen && previousFocusRef.current) {
      previousFocusRef.current.focus?.();
      previousFocusRef.current = null;
    }
  }, [isOpen, hasEntity, returnFocusTo]);

  useEffect(() => {
    if (!isOpen || !hasEntity) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting && resumingOpId === null) {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, hasEntity, isSubmitting, resumingOpId, handleClose]);

  const reconcileDuplicateOutcome = ({
    result,
    entityName,
    deletedEntityLabel,
    fallbackError,
    isResume,
    detailsUnavailableTargetWord = t('collections.duplicate.detailsWordDefault'),
    onCommitted,
  }: ReconcileOutcomeOptions) => {
    if (result.success) {
      if (!isResume) {
        pendingOpIdRef.current = null;
        setReconcilePending(false);
      }
      if (result.deletedOnServer) {
        const prefix = isResume
          ? t('collections.duplicate.prefixPendingDuplicate')
          : t('collections.duplicate.prefixDuplicate');
        setRecoveryNotice({
          kind: 'deleted',
          message: t('collections.duplicate.deletedOnServer', {
            prefix,
            entityLabel: deletedEntityLabel,
          }),
        });
        return;
      }
      if (result.detailsUnavailable) {
        setRecoveryNotice({
          kind: 'committed_partial',
          message: t('collections.duplicate.committedPartial', {
            name: result.name || entityName,
            targetWord: detailsUnavailableTargetWord,
            detail: result.detailsError || t('collections.duplicate.refreshSyncLater'),
          }),
        });
        return;
      }
      onCommitted?.(result);
      onClose();
      return;
    }

    if (isResume) {
      if (result.reconcilePending) {
        setRecoveryNotice({
          kind: 'uncertain',
          message: result.error || t('collections.duplicate.uncertainStatus'),
        });
      } else {
        setRecoveryNotice({
          kind: 'rejected',
          message: result.error || t('collections.duplicate.rejectedOnServer'),
        });
      }
      return;
    }

    if (result.reconcilePending) {
      setReconcilePending(true);
      setErrorMsg(result.error || t('collections.duplicate.uncertainNetworkError'));
    } else {
      pendingOpIdRef.current = null;
      setReconcilePending(false);
      setErrorMsg(result.error || fallbackError);
    }
  };

  return {
    isSubmitting,
    setIsSubmitting,
    resumingOpId,
    setResumingOpId,
    isBusy,
    errorMsg,
    setErrorMsg,
    recoveryNotice,
    setRecoveryNotice,
    reconcilePending,
    setReconcilePending,
    dialogRef,
    pendingOpIdRef,
    contextGenRef,
    resetFeedbackState,
    resetAllOnScopeChange,
    handleClose,
    reconcileDuplicateOutcome,
  };
}

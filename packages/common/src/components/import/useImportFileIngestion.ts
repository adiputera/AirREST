/**
 * File upload, drag-and-drop, and native file picker handlers for ImportModal.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import { t } from '../../i18n';
import { readBrowserFiles } from '../../lib/importBatch';
import type { OpenedFileResult, PlatformAdapter } from '../../types/platform';

/**
 * Parameters required by `useImportFileIngestion`.
 */
export interface UseImportFileIngestionParams {
  runtimeAdapter: PlatformAdapter | null | undefined;
  hasExistingBatch: boolean;
  isMountedRef: React.MutableRefObject<boolean>;
  isOpenRef: React.MutableRefObject<boolean>;
  modalOpenGenRef: React.MutableRefObject<number>;
  isImportingRef: React.MutableRefObject<boolean>;
  isResolvingConflictRef: React.MutableRefObject<boolean>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  openFilesIntoReview: (files: OpenedFileResult[], mode: 'replace' | 'append') => void;
  setErrorMsg: (msg: string | null) => void;
  setSuccessMsg: (msg: string | null) => void;
}

/**
 * Provides file upload, dropzone, and native open-file handlers guarded against stale modal lifetimes.
 *
 * @param params Modal lifecycle refs, adapter, and callbacks.
 * @return Handlers for file input change, drop events, and open-file button clicks.
 */
export function useImportFileIngestion({
  runtimeAdapter,
  hasExistingBatch,
  isMountedRef,
  isOpenRef,
  modalOpenGenRef,
  isImportingRef,
  isResolvingConflictRef,
  fileInputRef,
  openFilesIntoReview,
  setErrorMsg,
  setSuccessMsg,
}: UseImportFileIngestionParams) {
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0 || isImportingRef.current || isResolvingConflictRef.current) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const openGen = modalOpenGenRef.current;
    const opened = await readBrowserFiles(files, { requireJsonExtension: false });
    if (
      !isMountedRef.current ||
      !isOpenRef.current ||
      modalOpenGenRef.current !== openGen ||
      isImportingRef.current ||
      isResolvingConflictRef.current
    ) {
      return;
    }
    openFilesIntoReview(opened, hasExistingBatch ? 'append' : 'replace');
  };

  const handleFileDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isImportingRef.current || isResolvingConflictRef.current) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length === 0) return;

    const openGen = modalOpenGenRef.current;
    const opened = await readBrowserFiles(files, { allowedExtensions: ['json', 'http', 'rest', 'yaml', 'yml'] });
    if (
      !isMountedRef.current ||
      !isOpenRef.current ||
      modalOpenGenRef.current !== openGen ||
      isImportingRef.current ||
      isResolvingConflictRef.current
    ) {
      return;
    }
    openFilesIntoReview(opened, hasExistingBatch ? 'append' : 'replace');
  };

  const handleChooseFileClick = async (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (isImportingRef.current || isResolvingConflictRef.current) return;
    const adapter = runtimeAdapter;
    const openGen = modalOpenGenRef.current;
    if (adapter?.capabilities?.supportsNativeFileSystem && adapter?.openFiles) {
      try {
        setErrorMsg(null);
        setSuccessMsg(null);
        const results = await adapter.openFiles({
          filters: [{ name: 'Import Files', extensions: ['json', 'http', 'rest', 'yaml', 'yml'] }],
        });
        if (
          !isMountedRef.current ||
          !isOpenRef.current ||
          modalOpenGenRef.current !== openGen ||
          isImportingRef.current ||
          isResolvingConflictRef.current
        ) {
          return;
        }
        if (results && results.length > 0) {
          openFilesIntoReview(results, hasExistingBatch ? 'append' : 'replace');
        }
      } catch (err) {
        if (!isMountedRef.current || !isOpenRef.current || modalOpenGenRef.current !== openGen) return;
        setErrorMsg(err instanceof Error ? err.message : t('import.errors.openFilesDialog'));
      }
      return;
    }
    if (adapter?.capabilities?.supportsNativeFileSystem && adapter?.openFile) {
      try {
        setErrorMsg(null);
        setSuccessMsg(null);
        const result = await adapter.openFile({
          filters: [{ name: 'Import Files', extensions: ['json', 'http', 'rest', 'yaml', 'yml'] }],
        });
        if (
          !isMountedRef.current ||
          !isOpenRef.current ||
          modalOpenGenRef.current !== openGen ||
          isImportingRef.current ||
          isResolvingConflictRef.current
        ) {
          return;
        }
        if (result && typeof result.content === 'string') {
          openFilesIntoReview([result], hasExistingBatch ? 'append' : 'replace');
        }
      } catch (err) {
        if (!isMountedRef.current || !isOpenRef.current || modalOpenGenRef.current !== openGen) return;
        setErrorMsg(err instanceof Error ? err.message : t('import.errors.openFileDialog'));
      }
      return;
    }

    fileInputRef.current?.click();
  };

  return {
    handleFileUpload,
    handleFileDrop,
    handleChooseFileClick,
  };
}

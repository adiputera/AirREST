/**
 * Pure renderer for the Save Response as Example name prompt modal.
 * Preserves parent positional hook ordering inside ResponseViewer.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import { BookmarkPlus, Loader2, X } from 'lucide-react';
import { t } from '../../i18n';
import { MAX_SAVED_EXAMPLE_NAME_RUNES } from '../../lib/examples';

/**
 * Props for `renderSaveResponseExampleModal`.
 */
export interface SaveResponseExampleModalProps {
  isOpen: boolean;
  exampleNameInput: string;
  exampleSaveError: string | null;
  isSavingExample: boolean;
  onNameChange: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}

/**
 * Renders the modal prompting the user for a saved example name.
 *
 * @param props Modal visibility, draft name, error message, loading flag, and callbacks.
 * @return React node representing the modal or null when closed.
 */
export function renderSaveResponseExampleModal({
  isOpen,
  exampleNameInput,
  exampleSaveError,
  isSavingExample,
  onNameChange,
  onClose,
  onConfirm,
}: SaveResponseExampleModalProps): React.ReactNode {
  if (!isOpen) return null;

  return (
    <div
      data-modal="true"
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-line pb-3">
          <div className="flex items-center gap-2">
            <BookmarkPlus className="h-4 w-4 text-sky-500" />
            <h3 className="text-sm font-semibold text-tx-primary">{t('response.exampleModal.title')}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-tx-muted hover:bg-hover hover:text-tx-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4 space-y-3">
          <label className="block text-xs font-medium text-tx-secondary">
            {t('response.exampleModal.nameLabel')}
          </label>
          <input
            type="text"
            autoFocus
            maxLength={MAX_SAVED_EXAMPLE_NAME_RUNES}
            value={exampleNameInput}
            onChange={(e) => onNameChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !isSavingExample) {
                onConfirm();
              } else if (e.key === 'Escape') {
                onClose();
              }
            }}
            placeholder={t('response.exampleModal.namePlaceholder')}
            className="w-full rounded-lg border border-line bg-card px-3 py-2 text-xs text-tx-primary focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
          />
          {exampleSaveError && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
              {exampleSaveError}
            </div>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover transition"
          >
            {t('common.actions.cancel')}
          </button>
          <button
            type="button"
            disabled={isSavingExample}
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-600 transition disabled:opacity-50"
          >
            {isSavingExample && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{t('response.exampleModal.saveButton')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

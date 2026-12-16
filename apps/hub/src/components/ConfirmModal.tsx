import React from 'react';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { HubModal } from './HubModal';

interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'warning' | 'info';
  isLoading?: boolean;
  error?: string | null;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = t('common.actions.confirm'),
  cancelText = t('common.actions.cancel'),
  variant = 'danger',
  isLoading = false,
  error = null,
}) => {
  const isDanger = variant === 'danger';
  const isWarning = variant === 'warning';

  const confirmBtnStyle = isDanger
    ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/20'
    : isWarning
    ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-amber-600/20'
    : 'bg-sky-600 hover:bg-sky-500 text-white shadow-sky-600/20';

  const iconBg = isDanger
    ? 'bg-rose-500/10 text-rose-400 border-rose-500/20'
    : isWarning
    ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
    : 'bg-sky-500/10 text-sky-400 border-sky-500/20';

  return (
    <HubModal
      isOpen={isOpen}
      onClose={onClose}
      disableBackdropClose={isLoading}
      disableCloseButton={isLoading}
      error={error}
      header={
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${iconBg}`}>
              <AlertTriangle className="h-4.5 w-4.5" />
            </div>
            <h3 className="text-base font-bold text-zinc-100">{title}</h3>
          </div>
          <button
            type="button"
            disabled={isLoading}
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800 transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      }
    >
      <div className="text-xs leading-relaxed text-zinc-400 mb-6">{message}</div>

      <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-zinc-900">
        <button
          type="button"
          disabled={isLoading}
          onClick={onClose}
          className="rounded-xl border border-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200 transition disabled:opacity-50"
        >
          {cancelText}
        </button>
        <button
          type="button"
          disabled={isLoading}
          onClick={onConfirm}
          className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold shadow-md transition disabled:opacity-50 ${confirmBtnStyle}`}
        >
          {isLoading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{t('hub.common.processing')}</span>
            </>
          ) : (
            confirmText
          )}
        </button>
      </div>
    </HubModal>
  );
};

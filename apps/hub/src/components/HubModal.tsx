import React from 'react';
import { AlertCircle, X } from 'lucide-react';

export interface HubModalProps {
  isOpen?: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  icon?: React.ReactNode;
  header?: React.ReactNode;
  maxWidthClass?: string;
  bodyClassName?: string;
  disableBackdropClose?: boolean;
  disableCloseButton?: boolean;
  error?: string | null;
  onDismissError?: () => void;
  children: React.ReactNode;
}

export function renderHubModal({
  isOpen = true,
  onClose,
  title,
  icon,
  header,
  maxWidthClass = 'max-w-md',
  bodyClassName = 'p-5 sm:p-6 max-h-[90dvh] overflow-y-auto',
  disableBackdropClose = false,
  disableCloseButton = false,
  error,
  onDismissError,
  children,
}: HubModalProps): React.ReactNode {
  if (!isOpen) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !disableBackdropClose) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-150"
    >
      <div
        className={`w-full ${maxWidthClass} rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl ${bodyClassName}`}
      >
        {header ?? (
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-zinc-100 flex items-center gap-2">
              {icon}
              <span>{title}</span>
            </h3>
            <button
              type="button"
              disabled={disableCloseButton}
              onClick={onClose}
              className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300 shrink-0">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
            <span className="flex-1 whitespace-pre-line">{error}</span>
            {onDismissError && (
              <button
                type="button"
                onClick={onDismissError}
                className="text-rose-400 hover:text-rose-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {children}
      </div>
    </div>
  );
}

export const HubModal: React.FC<HubModalProps> = (props) => renderHubModal(props);

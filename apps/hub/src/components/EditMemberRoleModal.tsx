import React from 'react';
import { AlertCircle, Loader2, Shield } from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { renderHubModal } from './HubModal';

export interface RoleOption<TRole extends string = string> {
  value: TRole;
  label: string;
}

export interface EditMemberRoleModalProps<TRole extends string = string> {
  isOpen: boolean;
  title: string;
  roleLabel: string;
  memberName: string;
  memberEmail?: string;
  currentRole: string;
  selectedRole: TRole;
  roleOptions: readonly RoleOption<TRole>[];
  isSelfTarget: boolean;
  selfDemoteConfirmed: boolean;
  selfDemoteWarning: string;
  isUpdating: boolean;
  error?: string | null;
  onSelectRole: (role: TRole) => void;
  onSelfDemoteConfirmChange: (checked: boolean) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function renderEditMemberRoleModal<TRole extends string = string>({
  isOpen,
  title,
  roleLabel,
  memberName,
  memberEmail,
  currentRole,
  selectedRole,
  roleOptions,
  isSelfTarget,
  selfDemoteConfirmed,
  selfDemoteWarning,
  isUpdating,
  error,
  onSelectRole,
  onSelfDemoteConfirmChange,
  onClose,
  onSubmit,
}: EditMemberRoleModalProps<TRole>): React.ReactNode {
  const showSelfDemoteWarning = isSelfTarget && selectedRole !== currentRole;

  return renderHubModal({
    isOpen,
    onClose,
    maxWidthClass: 'max-w-sm',
    disableBackdropClose: isUpdating,
    title,
    icon: <Shield className="h-4 w-4 text-sky-400" />,
    children: (
      <>
        <div className="mb-4 rounded-lg bg-zinc-900/60 border border-zinc-800/80 p-3 text-xs">
          <div className="font-semibold text-zinc-200">{memberName}</div>
          <div className="text-zinc-400 text-[11px] truncate">{memberEmail}</div>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
            <span className="flex-1">{error}</span>
          </div>
        )}

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-zinc-300 mb-1">{roleLabel}</label>
            <select
              value={selectedRole}
              onChange={(e) => onSelectRole(e.target.value as TRole)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
            >
              {roleOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          {showSelfDemoteWarning && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                <span>{selfDemoteWarning}</span>
              </div>
              <label className="flex items-center gap-2 cursor-pointer select-none text-[11px] font-medium">
                <input
                  type="checkbox"
                  checked={selfDemoteConfirmed}
                  onChange={(e) => onSelfDemoteConfirmChange(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-amber-500/50 bg-zinc-900 text-amber-500 focus:ring-amber-500"
                />
                <span>{t('hub.editRole.selfDemoteConfirm')}</span>
              </label>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900"
            >
              {t('common.actions.cancel')}
            </button>
            <button
              type="submit"
              disabled={isUpdating || (showSelfDemoteWarning && !selfDemoteConfirmed)}
              className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
            >
              {isUpdating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('account.actions.saveChanges')}
            </button>
          </div>
        </form>
      </>
    ),
  });
}

export const EditMemberRoleModal: React.FC<EditMemberRoleModalProps> = (props) =>
  renderEditMemberRoleModal(props);

/**
 * Renderer for the Change Permission modal shared by collections and environments.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import { Loader2, Shield } from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { tRich } from '@airrest/common/i18n/rich';
import { ProjectRole } from '../../types';
import { renderHubModal } from '../../components/HubModal';

/**
 * Target resource metadata edited in the permission modal.
 */
export interface PermissionModalTarget {
  type: 'collection' | 'environment';
  id: string;
  name: string;
  currentRole: ProjectRole;
  version: number;
}

/**
 * Props for rendering the permission editor modal.
 */
export interface CollectionPermissionModalProps {
  item: PermissionModalTarget | null;
  selectedPermRole: ProjectRole;
  canEditProject: boolean;
  isUpdatingPerm: boolean;
  onSelectRole: (role: ProjectRole) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

/**
 * Renders the modal allowing project maintainers/admins to update resource min_role.
 *
 * @param props Modal target, draft role, loading state, and callbacks.
 * @return React node representing the modal or null when closed.
 */
export function renderCollectionPermissionModal({
  item,
  selectedPermRole,
  canEditProject,
  isUpdatingPerm,
  onSelectRole,
  onClose,
  onSubmit,
}: CollectionPermissionModalProps): React.ReactNode {
  return renderHubModal({
    isOpen: !!item,
    onClose,
    disableBackdropClose: isUpdatingPerm,
    title:
      item?.type === 'collection'
        ? t('hub.projects.changePermTitleCollection')
        : t('hub.projects.changePermTitleEnvironment'),
    icon: <Shield className="h-5 w-5 text-sky-400" />,
    children: item && (
      <>
        <p className="text-xs text-zinc-400 mb-4">
          {tRich(
            'hub.projects.changePermPrompt',
            { name: item.name },
            { target: (content) => <strong className="text-zinc-200">{content}</strong> },
          )}
        </p>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-2">
            {[
              {
                role: 'reader' as ProjectRole,
                title: t('hub.projects.permReaderTitle'),
                desc: t('hub.projects.permReaderDesc'),
                badgeClass: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
              },
              {
                role: 'contributor' as ProjectRole,
                title: t('hub.projects.minRoleContributor'),
                desc: t('hub.projects.permContributorDesc'),
                badgeClass: 'bg-sky-500/10 text-sky-400 border border-sky-500/20',
              },
              {
                role: 'maintainer' as ProjectRole,
                title: t('hub.projects.minRoleMaintainer'),
                desc: t('hub.projects.permMaintainerDesc'),
                badgeClass: 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
              },
              {
                role: 'admin' as ProjectRole,
                title: t('hub.projects.minRoleAdminOnly'),
                desc: t('hub.projects.permAdminDesc'),
                badgeClass: 'bg-rose-500/10 text-rose-400 border border-rose-500/20',
                disabled: !canEditProject,
              },
            ].map((opt) => {
              const isSelected = selectedPermRole === opt.role;
              return (
                <label
                  key={opt.role}
                  onClick={() => {
                    if (!opt.disabled) onSelectRole(opt.role);
                  }}
                  className={`flex items-start gap-3 p-3 rounded-xl border transition ${
                    opt.disabled
                      ? 'opacity-40 cursor-not-allowed border-zinc-900 bg-zinc-950'
                      : isSelected
                        ? 'border-sky-500/60 bg-sky-950/20 shadow-sm cursor-pointer'
                        : 'border-zinc-800 bg-zinc-900/40 hover:bg-zinc-900 hover:border-zinc-700 cursor-pointer'
                  }`}
                >
                  <input
                    type="radio"
                    name="permMinRole"
                    value={opt.role}
                    disabled={opt.disabled}
                    checked={isSelected}
                    onChange={() => onSelectRole(opt.role)}
                    className="mt-0.5 text-sky-500 focus:ring-sky-500"
                  />
                  <div className="flex-1">
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-xs font-semibold text-zinc-200">{opt.title}</span>
                      <span className={`rounded px-1.5 py-0.2 text-[9px] font-bold uppercase ${opt.badgeClass}`}>
                        {opt.role}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400">{opt.desc}</p>
                    {opt.disabled && (
                      <p className="text-[10px] text-amber-400/80 mt-1">{t('hub.projects.requiresProjectAdmin')}</p>
                    )}
                  </div>
                </label>
              );
            })}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 transition"
            >
              {t('common.actions.cancel')}
            </button>
            <button
              type="submit"
              disabled={isUpdatingPerm}
              className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
            >
              {isUpdatingPerm ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('hub.projects.savePermissionButton')}
            </button>
          </div>
        </form>
      </>
    ),
  });
}

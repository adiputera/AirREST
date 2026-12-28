/**
 * Renderer for the cross-project Move Collection modal.
 *
 * @author Yusuf F. Adiputera
 */

import React from 'react';
import { FolderInput, Loader2, X } from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { tRich } from '@airrest/common/i18n/rich';
import { Project, ProjectRole, Team } from '../../types';
import { renderHubModal } from '../../components/HubModal';

/**
 * Target collection selected for cross-project relocation.
 */
export interface MoveCollectionTarget {
  id: string;
  name: string;
  min_role?: ProjectRole;
}

/**
 * Props for rendering the Move Collection modal.
 */
export interface MoveCollectionModalProps {
  item: MoveCollectionTarget | null;
  activeTeam?: Team;
  eligibleTargetProjects: Project[];
  targetMoveProjectId: string;
  isMovingCol: boolean;
  error: string | null;
  onTargetProjectChange: (projectId: string) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

/**
 * Renders the modal used to move a collection to another eligible project.
 *
 * @param props Modal target, destination options, error, and callbacks.
 * @return React node representing the modal or null when closed.
 */
export function renderMoveCollectionModal({
  item,
  activeTeam,
  eligibleTargetProjects,
  targetMoveProjectId,
  isMovingCol,
  error,
  onTargetProjectChange,
  onClose,
  onSubmit,
}: MoveCollectionModalProps): React.ReactNode {
  return renderHubModal({
    isOpen: !!item,
    onClose,
    disableBackdropClose: isMovingCol,
    error,
    header: (
      <div className="flex items-center justify-between pb-4 border-b border-zinc-800/80 mb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-400">
            <FolderInput className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-zinc-100">{t('hub.projects.moveModalTitle')}</h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              {tRich(
                'hub.projects.moveModalSubtitle',
                { name: item?.name || '' },
                { target: (content) => <span className="font-semibold text-zinc-200">{content}</span> },
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-zinc-500 hover:text-zinc-300 hover:bg-zinc-900 transition"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    ),
    children: (
      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
            {t('hub.projects.destinationProjectLabel', { teamName: activeTeam?.name || '' })}
          </label>
          {eligibleTargetProjects.length === 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 text-center">
              <p className="text-xs text-zinc-400 leading-relaxed">
                {t('hub.projects.noEligibleDestinations')}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <select
                value={targetMoveProjectId}
                onChange={(e) => onTargetProjectChange(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-200 focus:border-sky-500 focus:outline-none cursor-pointer"
              >
                <option value="" disabled>{t('hub.projects.selectDestinationPlaceholder')}</option>
                {eligibleTargetProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.user_role ? `(${p.user_role.toUpperCase()})` : ''}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-zinc-500">
                {t('hub.projects.moveModalHint')}
              </p>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-zinc-800/80">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 transition"
          >
            {t('common.actions.cancel')}
          </button>
          <button
            type="submit"
            disabled={isMovingCol || eligibleTargetProjects.length === 0 || !targetMoveProjectId}
            className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
          >
            {isMovingCol ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('hub.projects.moveModalTitle')}
          </button>
        </div>
      </form>
    ),
  });
}

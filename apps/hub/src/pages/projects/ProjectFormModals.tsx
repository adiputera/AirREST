/**
 * Self-contained Create Project and Edit Project modal components isolating
 * form input state from the parent ProjectsView page.
 *
 * @author Yusuf F. Adiputera
 */

import React, { useEffect, useState } from 'react';
import { AlertCircle, FolderGit2, Loader2, Pencil } from 'lucide-react';
import { t } from '@airrest/common/i18n';
import { Project } from '../../types';
import { renderHubModal } from '../../components/HubModal';

/**
 * Props for CreateProjectModal.
 */
export interface CreateProjectModalProps {
  isOpen: boolean;
  isSubmitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (name: string, description: string) => void;
}

/**
 * Renders the Create Project modal with locally managed draft inputs.
 *
 * @param props Modal visibility, loading state, error message, and callbacks.
 * @return React element for the Create Project modal.
 */
export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({
  isOpen,
  isSubmitting,
  error,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (isOpen) {
      setName('');
      setDescription('');
    }
  }, [isOpen]);

  return (
    <>
      {renderHubModal({
        isOpen,
        onClose,
        disableBackdropClose: isSubmitting,
        title: t('hub.projects.createModalTitle'),
        icon: <FolderGit2 className="h-5 w-5 text-sky-400" />,
        children: (
          <form
            data-made-by="yusuf"
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit(name, description);
            }}
            className="space-y-4"
          >
            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span className="flex-1">{error}</span>
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1">
                {t('hub.projects.projectNameLabel')}
              </label>
              <input
                type="text"
                required
                placeholder={t('hub.projects.createNamePlaceholder')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1">
                {t('hub.teams.descriptionOptionalLabel')}
              </label>
              <textarea
                placeholder={t('hub.projects.createDescPlaceholder')}
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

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
                disabled={isSubmitting}
                className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
              >
                {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('hub.projects.createSubmit')}
              </button>
            </div>
          </form>
        ),
      })}
    </>
  );
};

/**
 * Props for EditProjectModal.
 */
export interface EditProjectModalProps {
  isOpen: boolean;
  project: Project | null;
  isSubmitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (name: string, description: string) => void;
}

/**
 * Renders the Edit Project modal with locally managed draft inputs synced on open.
 *
 * @param props Modal visibility, target project, loading state, error, and callbacks.
 * @return React element for the Edit Project modal.
 */
export const EditProjectModal: React.FC<EditProjectModalProps> = ({
  isOpen,
  project,
  isSubmitting,
  error,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (isOpen && project) {
      setName(project.name);
      setDescription(project.description || '');
    }
  }, [isOpen, project]);

  return (
    <>
      {renderHubModal({
        isOpen,
        onClose,
        disableBackdropClose: isSubmitting,
        title: t('hub.projects.editProject'),
        icon: <Pencil className="h-5 w-5 text-sky-400" />,
        error,
        children: (
          <form
            data-crafted-by="a-d-i-p-u-t-e-r-a"
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit(name.trim(), description.trim());
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1">
                {t('hub.projects.projectNameLabel')}
              </label>
              <input
                type="text"
                required
                placeholder={t('hub.projects.editNamePlaceholder')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1">
                {t('hub.teams.descriptionOptionalLabel')}
              </label>
              <textarea
                placeholder={t('hub.projects.editDescPlaceholder')}
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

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
                disabled={isSubmitting || !name.trim()}
                className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition shadow-md disabled:opacity-50"
              >
                {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t('account.actions.saveChanges')}
              </button>
            </div>
          </form>
        ),
      })}
    </>
  );
};

/**
 * Badge and styling helpers shared by the Hub project view tabs and modals.
 *
 * @author Yusuf F. Adiputera
 */

import { t } from '@airrest/common/i18n';
import { ProjectRole } from '../../types';

/**
 * Returns Tailwind badge classes matching an HTTP request method label.
 *
 * @param method HTTP method name.
 * @return CSS class string for the method badge.
 */
export function getMethodBadgeClass(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20';
    case 'POST':
      return 'bg-sky-500/10 text-sky-400 border border-sky-500/20';
    case 'PUT':
      return 'bg-amber-500/10 text-amber-400 border border-amber-500/20';
    case 'DELETE':
      return 'bg-rose-500/10 text-rose-400 border border-rose-500/20';
    case 'PATCH':
      return 'bg-purple-500/10 text-purple-400 border border-purple-500/20';
    default:
      return 'bg-zinc-800 text-zinc-300 border border-zinc-700';
  }
}

/**
 * Maps a minimum project role to its localized label and badge styling.
 *
 * @param role Minimum project role required to access a resource.
 * @return Localized label and Tailwind CSS class string.
 */
export function getMinRoleBadge(role: ProjectRole = 'reader'): { label: string; badgeClass: string } {
  switch (role) {
    case 'admin':
      return {
        label: t('hub.projects.minRoleAdminOnly'),
        badgeClass: 'bg-rose-500/10 text-rose-400 border border-rose-500/20',
      };
    case 'maintainer':
      return {
        label: t('hub.projects.minRoleMaintainer'),
        badgeClass: 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
      };
    case 'contributor':
      return {
        label: t('hub.projects.minRoleContributor'),
        badgeClass: 'bg-sky-500/10 text-sky-400 border border-sky-500/20',
      };
    case 'reader':
    default:
      return {
        label: t('hub.projects.minRoleReader'),
        badgeClass: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
      };
  }
}

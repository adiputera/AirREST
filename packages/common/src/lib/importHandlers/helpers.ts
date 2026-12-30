/**
 * Shared normalization and counting helpers used by import format handlers.
 *
 * @author Yusuf F. Adiputera
 */

import type { CollectionItem, Environment } from '../../types/api';

/**
 * Normalizes a collection or environment name for case-insensitive conflict detection.
 *
 * @param name Raw display name.
 * @return Trimmed lowercase key.
 */
export function normalizeImportName(name: string): string {
  return String(name || '').trim().toLowerCase();
}

/**
 * Recursively counts request items inside a collection tree.
 *
 * @param items Root or folder child items.
 * @return Total number of requests.
 */
export function countCollectionRequests(items: CollectionItem[]): number {
  let count = 0;
  for (const item of items) {
    if (item.type === 'folder') {
      count += countCollectionRequests(item.items || []);
    } else if (item.type === 'request') {
      count += 1;
    }
  }
  return count;
}

/**
 * Counts non-empty environment variables inside an environment definition.
 *
 * @param env Target environment.
 * @return Number of keyed variables.
 */
export function countEnvironmentVariables(env: Environment): number {
  return (env.variables || []).filter((v) => String(v?.key ?? '').trim() !== '').length;
}

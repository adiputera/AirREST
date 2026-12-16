import { ProjectRole } from '../types';

export type ProjectRoleLabelKey =
  | 'hub.roles.projectReader'
  | 'hub.roles.projectContributor'
  | 'hub.roles.projectMaintainer'
  | 'hub.roles.projectAdmin';

export const PROJECT_ROLE_OPTIONS: Array<{ value: ProjectRole; labelKey: ProjectRoleLabelKey }> = [
  { value: 'reader', labelKey: 'hub.roles.projectReader' },
  { value: 'contributor', labelKey: 'hub.roles.projectContributor' },
  { value: 'maintainer', labelKey: 'hub.roles.projectMaintainer' },
  { value: 'admin', labelKey: 'hub.roles.projectAdmin' },
];

export async function mapConcurrent<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results: R[] = new Array(items.length);
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const i = index++;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

export function toErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg) return msg;
  }
  return fallback;
}

export function getErrorStatus(err: unknown): number | undefined {
  if (err && typeof err === 'object' && 'status' in err) {
    const status = (err as { status?: unknown }).status;
    if (typeof status === 'number') return status;
  }
  return undefined;
}

export function getErrorCode(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return undefined;
}

export function getConflictVersion(err: unknown, fallbackVersion: number): number | null {
  if (getErrorStatus(err) !== 409) return null;
  if (!err || typeof err !== 'object' || !('data' in err)) return null;
  const data = (err as { data?: unknown }).data;
  if (!data) return null;
  if (typeof data === 'object' && 'version' in data) {
    const version = (data as { version?: unknown }).version;
    if (typeof version === 'number' && Number.isFinite(version)) return version;
  }
  return fallbackVersion;
}

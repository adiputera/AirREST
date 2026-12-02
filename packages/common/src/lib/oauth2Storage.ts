import type { StoredOAuth2Token } from '../types/api';
import { registerOAuth2TokensCleanup } from './examples';
import { makeScopedStorageKey } from './perfStorage';

const OAUTH2_DB_NAME = 'airrest-oauth2-tokens';
const OAUTH2_STORE_NAME = 'oauth2_tokens_scoped';
const OAUTH2_DB_VERSION = 1;
export const DEFAULT_EXPIRY_BUFFER_MS = 30_000;

interface StoredOAuth2TokenRecord {
  storageKey: string;
  id: string;
  scopeKey: string;
  updatedAt: number;
  token: StoredOAuth2Token;
}

const memoryFallback = new Map<string, StoredOAuth2TokenRecord>();
let dbPromise: Promise<IDBDatabase> | null = null;

function openOAuth2Db(): Promise<IDBDatabase> | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open(OAUTH2_DB_NAME, OAUTH2_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(OAUTH2_STORE_NAME)) {
            const store = db.createObjectStore(OAUTH2_STORE_NAME, { keyPath: 'storageKey' });
            store.createIndex('scopeKey', 'scopeKey', { unique: false });
            store.createIndex('id', 'id', { unique: false });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onclose = () => {
            dbPromise = null;
          };
          db.onversionchange = () => {
            db.close();
            dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => {
          dbPromise = null;
          reject(req.error || new Error('Failed to open OAuth2 tokens database.'));
        };
      } catch (err) {
        dbPromise = null;
        reject(err);
      }
    });
  }
  return dbPromise;
}

function txPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

function makeTokenId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `oauth2_${crypto.randomUUID()}`;
  }
  return `oauth2_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Checks whether a stored OAuth 2.0 token is expired (using an optional clock-skew buffer).
 */
export function isOAuth2TokenExpired(
  token: Pick<StoredOAuth2Token, 'expiresAt'> | null | undefined,
  bufferMs: number = DEFAULT_EXPIRY_BUFFER_MS,
  now: number = Date.now(),
): boolean {
  if (!token || typeof token.expiresAt !== 'number' || !Number.isFinite(token.expiresAt)) {
    return false;
  }
  return token.expiresAt - Math.max(0, bufferMs) <= now;
}

/**
 * Saves or updates a local OAuth 2.0 token scoped strictly to `scopeKey` (never synced to Cloud).
 */
export async function saveOAuth2Token(
  scopeKey: string,
  token: Omit<StoredOAuth2Token, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    createdAt?: number;
    updatedAt?: number;
  },
): Promise<StoredOAuth2Token> {
  const now = Date.now();
  const id = token.id?.trim() || makeTokenId();
  const normalized: StoredOAuth2Token = {
    ...token,
    id,
    name: String(token.name || 'OAuth 2.0 Token').trim() || 'OAuth 2.0 Token',
    accessToken: String(token.accessToken ?? ''),
    createdAt: typeof token.createdAt === 'number' && Number.isFinite(token.createdAt) ? token.createdAt : now,
    updatedAt: typeof token.updatedAt === 'number' && Number.isFinite(token.updatedAt) ? token.updatedAt : now,
  };
  const storageKey = makeScopedStorageKey(scopeKey, id);
  const record: StoredOAuth2TokenRecord = {
    storageKey,
    id,
    scopeKey,
    updatedAt: normalized.updatedAt,
    token: normalized,
  };

  const pendingDb = openOAuth2Db();
  if (!pendingDb) {
    memoryFallback.set(storageKey, record);
    return normalized;
  }

  const db = await pendingDb;
  if (!db.objectStoreNames.contains(OAUTH2_STORE_NAME)) return normalized;
  const tx = db.transaction(OAUTH2_STORE_NAME, 'readwrite');
  await txPromise(tx.objectStore(OAUTH2_STORE_NAME).put(record));
  return normalized;
}

/**
 * Lists all locally stored OAuth 2.0 tokens for `scopeKey`, newest updated first.
 */
export async function listOAuth2Tokens(scopeKey: string): Promise<StoredOAuth2Token[]> {
  if (!scopeKey) return [];
  const pendingDb = openOAuth2Db();
  if (!pendingDb) {
    return Array.from(memoryFallback.values())
      .filter((r) => r.scopeKey === scopeKey)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((r) => r.token);
  }

  const db = await pendingDb;
  if (!db.objectStoreNames.contains(OAUTH2_STORE_NAME)) return [];
  const tx = db.transaction(OAUTH2_STORE_NAME, 'readonly');
  const store = tx.objectStore(OAUTH2_STORE_NAME);
  if (typeof store.index !== 'function') return [];
  const rows = (await txPromise(store.index('scopeKey').getAll(scopeKey))) as StoredOAuth2TokenRecord[];
  return rows.sort((a, b) => b.updatedAt - a.updatedAt).map((r) => r.token);
}

/**
 * Reads a single locally stored OAuth 2.0 token by ID within `scopeKey`.
 */
export async function getOAuth2Token(scopeKey: string, tokenId: string): Promise<StoredOAuth2Token | null> {
  if (!scopeKey || !tokenId) return null;
  const storageKey = makeScopedStorageKey(scopeKey, tokenId);
  const pendingDb = openOAuth2Db();
  if (!pendingDb) {
    return memoryFallback.get(storageKey)?.token || null;
  }

  const db = await pendingDb;
  if (!db.objectStoreNames.contains(OAUTH2_STORE_NAME)) return null;
  const tx = db.transaction(OAUTH2_STORE_NAME, 'readonly');
  const rec = (await txPromise(tx.objectStore(OAUTH2_STORE_NAME).get(storageKey))) as
    | StoredOAuth2TokenRecord
    | undefined;
  return rec?.token || null;
}

/**
 * Deletes a locally stored OAuth 2.0 token by ID within `scopeKey`.
 */
export async function deleteOAuth2Token(scopeKey: string, tokenId: string): Promise<void> {
  if (!scopeKey || !tokenId) return;
  const storageKey = makeScopedStorageKey(scopeKey, tokenId);
  const pendingDb = openOAuth2Db();
  if (!pendingDb) {
    memoryFallback.delete(storageKey);
    return;
  }

  const db = await pendingDb;
  if (!db.objectStoreNames.contains(OAUTH2_STORE_NAME)) return;
  const tx = db.transaction(OAUTH2_STORE_NAME, 'readwrite');
  await txPromise(tx.objectStore(OAUTH2_STORE_NAME).delete(storageKey));
}

/**
 * Removes all expired tokens in `scopeKey` (tokens with finite expiresAt <= now) and returns removed count.
 */
export async function deleteExpiredOAuth2Tokens(scopeKey: string, now: number = Date.now()): Promise<number> {
  const all = await listOAuth2Tokens(scopeKey);
  const expired = all.filter((t) => typeof t.expiresAt === 'number' && Number.isFinite(t.expiresAt) && t.expiresAt <= now);
  for (const tok of expired) {
    await deleteOAuth2Token(scopeKey, tok.id);
  }
  return expired.length;
}

async function deleteTokensMatchingScopePrefix(predicate: (scopeKey: string) => boolean): Promise<void> {
  const pendingDb = openOAuth2Db();
  if (!pendingDb) {
    for (const [key, rec] of memoryFallback.entries()) {
      if (predicate(rec.scopeKey)) memoryFallback.delete(key);
    }
    return;
  }
  try {
    const db = await pendingDb;
    if (!db.objectStoreNames.contains(OAUTH2_STORE_NAME)) return;
    const tx = db.transaction(OAUTH2_STORE_NAME, 'readwrite');
    const store = tx.objectStore(OAUTH2_STORE_NAME);
    const all = (await txPromise(store.getAll())) as StoredOAuth2TokenRecord[];
    for (const rec of all) {
      if (rec && predicate(rec.scopeKey)) {
        await txPromise(store.delete(rec.storageKey));
      }
    }
  } catch {
    // Ignore cleanup failures in restricted IndexedDB environments
  }
}

export async function clearOfflineWorkspaceOAuth2Tokens(offlineWorkspaceId: string): Promise<void> {
  const target = `offline:${offlineWorkspaceId || 'default'}`;
  await deleteTokensMatchingScopePrefix((scopeKey) => scopeKey === target);
}

export async function clearCloudUserOAuth2Tokens(
  userId?: string | null,
  cloudApiUrl?: string | null,
): Promise<void> {
  if (!userId) return;
  const normalizedOrigin = (cloudApiUrl || '').trim().replace(/\/+$/, '').toLowerCase();
  const expectedPrefix = normalizedOrigin ? `cloud:${normalizedOrigin}:${userId}:` : `cloud:${userId}:`;
  await deleteTokensMatchingScopePrefix((scopeKey) => scopeKey.startsWith(expectedPrefix));
}

export function clearMemoryOAuth2TokensForTests(): void {
  memoryFallback.clear();
}

registerOAuth2TokensCleanup({
  offline: clearOfflineWorkspaceOAuth2Tokens,
  cloud: clearCloudUserOAuth2Tokens,
});

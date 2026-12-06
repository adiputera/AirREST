import type {
  ChainConditionOperator,
  ChainConditionRule,
  ChainExtractorSource,
  ChainResponseMatchRule,
  ChainStepConditionConfig,
  ChainedRunnerConfig,
  ChainStepDefinition,
  ChainStepOverride,
  ChainStepRetryConfig,
  ChainVariableExtractor,
  HttpMethod,
  KeyValuePair,
  SavedChain,
} from '../types/api';
import { normalizeItemAuth } from './authHeaders';
import { isSensitiveVariableName } from './chainExtractor';
import { registerOfflineChainsCleanup, sanitizeJsonValue } from './examples';
import { makeScopedStorageKey } from './perfStorage';

const CHAINS_DB_NAME = 'airrest-chains';
const CHAINS_STORE_NAME = 'saved_chains_scoped';
const CHAINS_DB_VERSION = 1;

export const AIRREST_CHAIN_FORMAT = 'airrest-chain';
export const AIRREST_CHAIN_FORMAT_VERSION = 1;
export const MAX_IMPORTED_CHAIN_BYTES = 4 * 1024 * 1024; // 4 MiB

interface StoredChainRecord {
  storageKey: string;
  id: string;
  scopeKey: string;
  updatedAt: number;
  chain: SavedChain;
}

const chainsMemoryFallback = new Map<string, StoredChainRecord>();
let chainsDbPromise: Promise<IDBDatabase> | null = null;

function openChainsDb(): Promise<IDBDatabase> | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!chainsDbPromise) {
    chainsDbPromise = new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open(CHAINS_DB_NAME, CHAINS_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(CHAINS_STORE_NAME)) {
            const store = db.createObjectStore(CHAINS_STORE_NAME, { keyPath: 'storageKey' });
            store.createIndex('scopeKey', 'scopeKey', { unique: false });
            store.createIndex('id', 'id', { unique: false });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onclose = () => {
            chainsDbPromise = null;
          };
          db.onversionchange = () => {
            db.close();
            chainsDbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => {
          chainsDbPromise = null;
          reject(req.error || new Error('Failed to open saved chains database.'));
        };
      } catch (err) {
        chainsDbPromise = null;
        reject(err);
      }
    });
  }
  return chainsDbPromise;
}

function txPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

function makeChainId(prefix = 'chain'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function saveSavedChain(scopeKey: string, chain: SavedChain): Promise<SavedChain> {
  const normalized: SavedChain = {
    ...chain,
    name: String(chain.name || 'Untitled Chain').trim() || 'Untitled Chain',
    version: Math.max(1, Math.round(chain.version || 1)),
    createdAt: typeof chain.createdAt === 'number' && Number.isFinite(chain.createdAt) ? chain.createdAt : Date.now(),
    updatedAt: Date.now(),
  };
  const storageKey = makeScopedStorageKey(scopeKey, normalized.id);
  const record: StoredChainRecord = {
    storageKey,
    id: normalized.id,
    scopeKey,
    updatedAt: normalized.updatedAt,
    chain: normalized,
  };

  const dbPromise = openChainsDb();
  if (!dbPromise) {
    chainsMemoryFallback.set(storageKey, record);
    return normalized;
  }

  const db = await dbPromise;
  if (!db.objectStoreNames.contains(CHAINS_STORE_NAME)) return normalized;
  const tx = db.transaction(CHAINS_STORE_NAME, 'readwrite');
  await txPromise(tx.objectStore(CHAINS_STORE_NAME).put(record));
  return normalized;
}

export async function listSavedChains(scopeKey: string): Promise<SavedChain[]> {
  const dbPromise = openChainsDb();
  if (!dbPromise) {
    return Array.from(chainsMemoryFallback.values())
      .filter((r) => r.scopeKey === scopeKey)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((r) => r.chain);
  }

  const db = await dbPromise;
  if (!db.objectStoreNames.contains(CHAINS_STORE_NAME)) return [];
  const tx = db.transaction(CHAINS_STORE_NAME, 'readonly');
  const store = tx.objectStore(CHAINS_STORE_NAME);
  if (typeof store.index !== 'function') return [];
  const rows = (await txPromise(store.index('scopeKey').getAll(scopeKey))) as StoredChainRecord[];
  return rows.sort((a, b) => b.updatedAt - a.updatedAt).map((r) => r.chain);
}

export async function getSavedChainById(chainId: string, scopeKey: string): Promise<SavedChain | null> {
  const storageKey = makeScopedStorageKey(scopeKey, chainId);
  const dbPromise = openChainsDb();
  if (!dbPromise) {
    return chainsMemoryFallback.get(storageKey)?.chain || null;
  }

  const db = await dbPromise;
  if (!db.objectStoreNames.contains(CHAINS_STORE_NAME)) return null;
  const tx = db.transaction(CHAINS_STORE_NAME, 'readonly');
  const rec = (await txPromise(tx.objectStore(CHAINS_STORE_NAME).get(storageKey))) as
    | StoredChainRecord
    | undefined;
  return rec?.chain || null;
}

export async function deleteSavedChain(chainId: string, scopeKey: string): Promise<void> {
  const storageKey = makeScopedStorageKey(scopeKey, chainId);
  const dbPromise = openChainsDb();
  if (!dbPromise) {
    chainsMemoryFallback.delete(storageKey);
    return;
  }

  const db = await dbPromise;
  if (!db.objectStoreNames.contains(CHAINS_STORE_NAME)) return;
  const tx = db.transaction(CHAINS_STORE_NAME, 'readwrite');
  await txPromise(tx.objectStore(CHAINS_STORE_NAME).delete(storageKey));
}

export async function clearOfflineWorkspaceChains(offlineWorkspaceId: string): Promise<void> {
  const targetPrefix = `offline:${offlineWorkspaceId || 'default'}`;
  const dbPromise = openChainsDb();
  if (!dbPromise) {
    for (const [key, rec] of chainsMemoryFallback.entries()) {
      if (rec.scopeKey === targetPrefix) chainsMemoryFallback.delete(key);
    }
    return;
  }
  try {
    const db = await dbPromise;
    if (!db.objectStoreNames.contains(CHAINS_STORE_NAME)) return;
    const tx = db.transaction(CHAINS_STORE_NAME, 'readwrite');
    const store = tx.objectStore(CHAINS_STORE_NAME);
    if (typeof store.getAll !== 'function') return;
    const all = (await txPromise(store.getAll())) as StoredChainRecord[];
    for (const rec of all) {
      if (rec.scopeKey === targetPrefix) {
        await txPromise(store.delete(rec.storageKey));
      }
    }
  } catch {
    // Ignore cleanup errors in restricted IndexedDB environments
  }
}

registerOfflineChainsCleanup(clearOfflineWorkspaceChains);

export function exportSavedChainJson(chain: SavedChain, options?: { stripSensitiveInitialValues?: boolean }): string {
  const stripSecrets = options?.stripSensitiveInitialValues !== false;
  const safeChain: SavedChain = {
    ...chain,
    config: {
      ...chain.config,
      initialVariables: (chain.config?.initialVariables || []).map((v) =>
        stripSecrets && isSensitiveVariableName(v.key) ? { ...v, value: '' } : { ...v }
      ),
    },
  };
  return JSON.stringify(
    {
      format: AIRREST_CHAIN_FORMAT,
      formatVersion: AIRREST_CHAIN_FORMAT_VERSION,
      exportedAt: new Date().toISOString(),
      chain: safeChain,
    },
    null,
    2
  );
}

const VALID_HTTP_METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const VALID_EXTRACTOR_SOURCES = new Set<ChainExtractorSource>(['body_json', 'header', 'status', 'regex']);
const VALID_CONDITION_OPERATORS = new Set<ChainConditionOperator>([
  'exists',
  'not_exists',
  'equals',
  'not_equals',
  'contains',
  'not_contains',
  'gt',
  'gte',
  'lt',
  'lte',
  'matches_regex',
]);

function normalizeResponseMatchRule(raw: unknown): ChainResponseMatchRule | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const src = String(obj.source || 'body_json') as ChainExtractorSource;
  const op = String(obj.operator || 'equals') as ChainConditionOperator;
  return {
    source: VALID_EXTRACTOR_SOURCES.has(src) ? src : 'body_json',
    expression: String(obj.expression ?? ''),
    operator: VALID_CONDITION_OPERATORS.has(op) ? op : 'equals',
    ...(obj.expectedValue !== undefined ? { expectedValue: String(obj.expectedValue) } : {}),
  };
}

function normalizeStepCondition(raw: unknown): ChainStepConditionConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const rawRules = Array.isArray(obj.rules) ? obj.rules : [];
  const rules: ChainConditionRule[] = [];
  for (const r of rawRules) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
    const ro = r as Record<string, unknown>;
    const op = String(ro.operator || 'equals') as ChainConditionOperator;
    rules.push({
      id: makeChainId('cond'),
      variable: String(ro.variable ?? ''),
      operator: VALID_CONDITION_OPERATORS.has(op) ? op : 'equals',
      ...(ro.expectedValue !== undefined ? { expectedValue: String(ro.expectedValue) } : {}),
    });
  }
  return {
    enabled: Boolean(obj.enabled),
    mode: obj.mode === 'skip_if' ? 'skip_if' : 'run_if',
    combinator: obj.combinator === 'any' ? 'any' : 'all',
    onNotRun: obj.onNotRun === 'stop_cleanly' ? 'stop_cleanly' : 'skip_continue',
    rules,
  };
}

function normalizeStepRetry(raw: unknown): ChainStepRetryConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const pollUntil = normalizeResponseMatchRule(obj.pollUntil);
  let failIf: (ChainResponseMatchRule & { enabled: boolean }) | undefined;
  if (obj.failIf && typeof obj.failIf === 'object' && !Array.isArray(obj.failIf)) {
    const base = normalizeResponseMatchRule(obj.failIf);
    if (base) {
      failIf = { ...base, enabled: Boolean((obj.failIf as Record<string, unknown>).enabled) };
    }
  }
  return {
    enabled: Boolean(obj.enabled),
    mode: obj.mode === 'poll_until' ? 'poll_until' : 'on_error',
    maxAttempts: Math.max(1, Math.min(100, Math.round(Number(obj.maxAttempts) || 3))),
    intervalMs: Math.max(0, Math.min(60_000, Math.round(Number(obj.intervalMs) || 1000))),
    backoff: obj.backoff === 'exponential' ? 'exponential' : 'fixed',
    ...(typeof obj.maxIntervalMs === 'number' && Number.isFinite(obj.maxIntervalMs)
      ? { maxIntervalMs: Math.max(0, Math.min(60_000, Math.round(obj.maxIntervalMs))) }
      : {}),
    ...(typeof obj.maxDurationSec === 'number' && Number.isFinite(obj.maxDurationSec) && obj.maxDurationSec > 0
      ? { maxDurationSec: Math.max(1, Math.min(3600, Math.round(obj.maxDurationSec))) }
      : {}),
    ...(pollUntil ? { pollUntil } : {}),
    ...(failIf ? { failIf } : {}),
  };
}

const VALID_BODY_TYPES = new Set(['none', 'json', 'form-data', 'x-www-form-urlencoded', 'raw', 'binary', 'graphql']);
const VALID_RAW_TYPES = new Set(['text', 'json', 'xml', 'html', 'javascript']);

function normalizeKeyValueArray(raw: unknown, prefix: string): KeyValuePair[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: KeyValuePair[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    out.push({
      id: typeof obj.id === 'string' && obj.id ? obj.id : makeChainId(`${prefix}_${i}`),
      key: typeof obj.key === 'string' ? obj.key : String(obj.key ?? ''),
      value: typeof obj.value === 'string' ? obj.value : String(obj.value ?? ''),
      enabled: obj.enabled !== false,
    });
  }
  return out;
}

function normalizeStepOverride(raw: unknown): ChainStepOverride | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const override: ChainStepOverride = {};
  if (typeof obj.url === 'string') override.url = obj.url;
  const params = normalizeKeyValueArray(obj.params, 'ovr_p');
  if (params) override.params = params;
  const pathVariables = normalizeKeyValueArray(obj.pathVariables, 'ovr_pv');
  if (pathVariables) override.pathVariables = pathVariables;
  const headers = normalizeKeyValueArray(obj.headers, 'ovr_h');
  if (headers) override.headers = headers;
  if (obj.auth && typeof obj.auth === 'object' && !Array.isArray(obj.auth)) {
    override.auth = normalizeItemAuth(obj.auth as ChainStepOverride['auth'], 'none');
  }
  if (typeof obj.bodyType === 'string' && VALID_BODY_TYPES.has(obj.bodyType)) {
    override.bodyType = obj.bodyType as ChainStepOverride['bodyType'];
  }
  if (typeof obj.rawType === 'string' && VALID_RAW_TYPES.has(obj.rawType)) {
    override.rawType = obj.rawType as ChainStepOverride['rawType'];
  }
  if (typeof obj.bodyContent === 'string') override.bodyContent = obj.bodyContent;
  if (typeof obj.graphqlQuery === 'string') override.graphqlQuery = obj.graphqlQuery;
  if (typeof obj.graphqlVariables === 'string') override.graphqlVariables = obj.graphqlVariables;
  const bodyUrlEncoded = normalizeKeyValueArray(obj.bodyUrlEncoded, 'ovr_u');
  if (bodyUrlEncoded) override.bodyUrlEncoded = bodyUrlEncoded;
  return Object.keys(override).length > 0 ? override : undefined;
}

export function parseImportedChainJson(
  rawJson: string
): { ok: true; chain: SavedChain } | { ok: false; error: string } {
  if (typeof rawJson !== 'string' || !rawJson.trim()) {
    return { ok: false, error: 'Chain JSON file is empty.' };
  }
  if (new TextEncoder().encode(rawJson).byteLength > MAX_IMPORTED_CHAIN_BYTES) {
    return { ok: false, error: 'Chain JSON file exceeds the 4 MiB limit.' };
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = sanitizeJsonValue(JSON.parse(rawJson));
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON file.',
    };
  }

  if (!parsedRaw || typeof parsedRaw !== 'object' || Array.isArray(parsedRaw)) {
    return { ok: false, error: 'Invalid AirREST Chain file structure.' };
  }

  const envelope = parsedRaw as Record<string, unknown>;
  const rawChain =
    envelope.format === AIRREST_CHAIN_FORMAT && envelope.chain && typeof envelope.chain === 'object'
      ? (envelope.chain as Record<string, unknown>)
      : envelope;

  if (!Array.isArray(rawChain.steps)) {
    return { ok: false, error: 'Invalid AirREST Chain JSON: missing "steps" array.' };
  }

  const now = Date.now();
  const normalizedSteps: ChainStepDefinition[] = [];
  for (const s of rawChain.steps) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) continue;
    const stepObj = s as Record<string, unknown>;
    const methodRaw = String(stepObj.fallbackMethod || 'GET').toUpperCase() as HttpMethod;
    const extractorsRaw = Array.isArray(stepObj.extractors) ? stepObj.extractors : [];
    const extractors: ChainVariableExtractor[] = [];
    for (const ex of extractorsRaw) {
      if (!ex || typeof ex !== 'object' || Array.isArray(ex)) continue;
      const exObj = ex as Record<string, unknown>;
      const src = String(exObj.source || 'body_json') as ChainExtractorSource;
      extractors.push({
        id: makeChainId('ext'),
        enabled: exObj.enabled !== false,
        source: VALID_EXTRACTOR_SOURCES.has(src) ? src : 'body_json',
        expression: String(exObj.expression ?? ''),
        targetVar: String(exObj.targetVar ?? ''),
        required: exObj.required !== false,
        isSecret: Boolean(exObj.isSecret),
        ...(exObj.saveToEnvironment !== undefined ? { saveToEnvironment: Boolean(exObj.saveToEnvironment) } : {}),
      });
    }

    normalizedSteps.push({
      stepId: makeChainId('step'),
      enabled: stepObj.enabled !== false,
      collectionId: String(stepObj.collectionId ?? ''),
      itemId: String(stepObj.itemId ?? ''),
      fallbackName: String(stepObj.fallbackName ?? 'Unnamed Step'),
      fallbackMethod: VALID_HTTP_METHODS.has(methodRaw) ? methodRaw : 'GET',
      fallbackPath: String(stepObj.fallbackPath ?? ''),
      ...(typeof stepObj.expectedStatus === 'string' && stepObj.expectedStatus.trim()
        ? { expectedStatus: stepObj.expectedStatus.trim() }
        : {}),
      onError: stepObj.onError === 'continue' ? 'continue' : 'stop',
      ...(typeof stepObj.delayAfterMs === 'number' && Number.isFinite(stepObj.delayAfterMs) && stepObj.delayAfterMs > 0
        ? { delayAfterMs: Math.min(60_000, Math.round(stepObj.delayAfterMs)) }
        : {}),
      extractors,
      ...(normalizeStepOverride(stepObj.override) ? { override: normalizeStepOverride(stepObj.override) } : {}),
      ...(normalizeStepCondition(stepObj.condition) ? { condition: normalizeStepCondition(stepObj.condition) } : {}),
      ...(normalizeStepRetry(stepObj.retry) ? { retry: normalizeStepRetry(stepObj.retry) } : {}),
    });
  }

  const rawCfg = (rawChain.config && typeof rawChain.config === 'object' ? rawChain.config : {}) as Record<
    string,
    unknown
  >;
  const rawInitVars = Array.isArray(rawCfg.initialVariables) ? rawCfg.initialVariables : [];
  const config: ChainedRunnerConfig = {
    iterations: Math.max(1, Math.min(10_000, Math.round(Number(rawCfg.iterations) || 1))),
    delayMs: Math.max(0, Math.min(60_000, Math.round(Number(rawCfg.delayMs) || 0))),
    persistResponses: rawCfg.persistResponses !== false,
    keepVariableValues: Boolean(rawCfg.keepVariableValues),
    failOnHttpError: rawCfg.failOnHttpError !== false,
    requestTimeoutMs: Math.max(500, Math.min(300_000, Math.round(Number(rawCfg.requestTimeoutMs) || 60_000))),
    followRedirects: rawCfg.followRedirects !== false,
    ignoreSslErrors: Boolean(rawCfg.ignoreSslErrors),
    initialVariables: rawInitVars
      .filter((v): v is Record<string, unknown> => Boolean(v && typeof v === 'object'))
      .map((v, idx) => ({
        id: makeChainId(`iv_${idx}`),
        key: String(v.key ?? ''),
        value: String(v.value ?? ''),
        enabled: v.enabled !== false,
      })),
  };

  const chain: SavedChain = {
    id: makeChainId('chain'),
    name: String(rawChain.name || 'Imported Chain').trim() || 'Imported Chain',
    ...(typeof rawChain.description === 'string' && rawChain.description.trim()
      ? { description: rawChain.description.trim() }
      : {}),
    version: 1,
    steps: normalizedSteps,
    config,
    createdAt: now,
    updatedAt: now,
  };

  return { ok: true, chain };
}

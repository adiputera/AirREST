import type { FunctionalCapturedExchange } from '../types/api';
import { registerChainedSessionCleanup } from './examples';

export const MAX_CHAINED_CAPTURED_STEPS = 500;
export const MAX_CHAINED_BODY_BYTES = 128 * 1024; // 128 KiB per request or response body
export const MAX_CHAINED_SESSION_BYTES = 16 * 1024 * 1024; // 16 MiB total budget per run
export const MAX_CHAINED_RUNS_PER_TAB = 3;

interface ChainedRunCaptureBucket {
  tabId: string;
  totalBytes: number;
  capturedCount: number;
  exchanges: Map<string, FunctionalCapturedExchange>;
  /** Session-only unmasked secrets keyed by stepResultId -> (varName -> rawValue). */
  stepSecrets: Map<string, Record<string, string>>;
}

export interface ChainedVariableSnapshot {
  env: Record<string, string>;
  vars: Record<string, string>;
  chainVars: Record<string, string>;
  secretKeys: string[];
}

interface ChainedSnapshotBucket {
  tabId: string;
  /** Variable state captured immediately BEFORE executing a given stepId (iteration 1). */
  beforeStep: Map<string, ChainedVariableSnapshot>;
  /** Variable state captured immediately AFTER executing a given stepId (iteration 1). */
  afterStep: Map<string, ChainedVariableSnapshot>;
  finalSnapshot?: ChainedVariableSnapshot;
}

const chainedCaptures = new Map<string, ChainedRunCaptureBucket>();
const chainedSnapshots = new Map<string, ChainedSnapshotBucket>();

function pruneOldRunsForTab<T extends { tabId: string }>(
  store: Map<string, T>,
  tabId: string,
  keepRunId: string
): void {
  if (!tabId) return;
  const matchingKeys: string[] = [];
  for (const [id, bucket] of store.entries()) {
    if (bucket.tabId === tabId) matchingKeys.push(id);
  }
  while (matchingKeys.length > MAX_CHAINED_RUNS_PER_TAB) {
    const oldestIdx = matchingKeys.findIndex((id) => id !== keepRunId);
    if (oldestIdx < 0) break;
    const [evicted] = matchingKeys.splice(oldestIdx, 1);
    store.delete(evicted);
  }
}

function utf8ByteLength(str: string): number {
  return new TextEncoder().encode(str).length;
}

function truncateToUtf8ByteLimit(
  value: string,
  maxBytes: number
): { text: string; truncated: boolean; bytes: number } {
  const totalBytes = utf8ByteLength(value);
  if (totalBytes <= maxBytes) {
    return { text: value, truncated: false, bytes: totalBytes };
  }
  const suffix = '\n... (truncated at 128 KiB session capture limit)';
  const suffixBytes = utf8ByteLength(suffix);
  const target = Math.max(0, maxBytes - suffixBytes);
  const encoder = new TextEncoder();
  const encoded = encoder.encode(value).slice(0, target);
  const text = new TextDecoder('utf-8', { fatal: false }).decode(encoded) + suffix;
  return { text, truncated: true, bytes: utf8ByteLength(text) };
}

function cloneSnapshot(snap: ChainedVariableSnapshot): ChainedVariableSnapshot {
  return {
    env: { ...snap.env },
    vars: { ...snap.vars },
    chainVars: { ...snap.chainVars },
    secretKeys: [...snap.secretKeys],
  };
}

export function captureChainedExchange(
  runId: string,
  tabId: string,
  stepResultId: string,
  exchange: FunctionalCapturedExchange
): { captured: boolean; reason?: 'step_limit' | 'memory_budget' } {
  let bucket = chainedCaptures.get(runId);
  if (!bucket) {
    bucket = {
      tabId,
      totalBytes: 0,
      capturedCount: 0,
      exchanges: new Map(),
      stepSecrets: new Map(),
    };
    chainedCaptures.set(runId, bucket);
    pruneOldRunsForTab(chainedCaptures, tabId, runId);
  }

  if (bucket.capturedCount >= MAX_CHAINED_CAPTURED_STEPS) {
    return { captured: false, reason: 'step_limit' };
  }

  const reqBodyRes =
    typeof exchange.requestBody === 'string' && exchange.requestBody.length > 0
      ? truncateToUtf8ByteLimit(exchange.requestBody, MAX_CHAINED_BODY_BYTES)
      : null;
  const respBodyRes = truncateToUtf8ByteLimit(exchange.responseBody || '', MAX_CHAINED_BODY_BYTES);

  const overheadBytes =
    utf8ByteLength(JSON.stringify(exchange.requestHeaders || {})) +
    utf8ByteLength(JSON.stringify(exchange.responseHeaders || {})) +
    (exchange.dataRow ? utf8ByteLength(JSON.stringify(exchange.dataRow)) : 0) +
    utf8ByteLength(exchange.requestUrl || '');

  const entryBytes = (reqBodyRes?.bytes ?? 0) + respBodyRes.bytes + overheadBytes;

  if (bucket.totalBytes + entryBytes > MAX_CHAINED_SESSION_BYTES) {
    return { captured: false, reason: 'memory_budget' };
  }

  bucket.exchanges.set(stepResultId, {
    requestMethod: exchange.requestMethod,
    requestUrl: exchange.requestUrl,
    requestHeaders: { ...exchange.requestHeaders },
    ...(reqBodyRes ? { requestBody: reqBodyRes.text, requestBodyTruncated: reqBodyRes.truncated } : {}),
    responseHeaders: { ...exchange.responseHeaders },
    responseBody: respBodyRes.text,
    responseBodyTruncated: respBodyRes.truncated,
    ...(exchange.dataRow ? { dataRow: { ...exchange.dataRow } } : {}),
    ...(exchange.scriptLogs && exchange.scriptLogs.length > 0 ? { scriptLogs: [...exchange.scriptLogs] } : {}),
  });
  bucket.capturedCount += 1;
  bucket.totalBytes += entryBytes;
  return { captured: true };
}

export function getChainedCapturedExchange(
  runId: string,
  stepResultId: string
): FunctionalCapturedExchange | undefined {
  return chainedCaptures.get(runId)?.exchanges.get(stepResultId);
}

export function saveChainedStepSecrets(
  runId: string,
  tabId: string,
  stepResultId: string,
  secrets: Record<string, string>
): void {
  if (!runId || !stepResultId || Object.keys(secrets).length === 0) return;
  let bucket = chainedCaptures.get(runId);
  if (!bucket) {
    bucket = {
      tabId,
      totalBytes: 0,
      capturedCount: 0,
      exchanges: new Map(),
      stepSecrets: new Map(),
    };
    chainedCaptures.set(runId, bucket);
    pruneOldRunsForTab(chainedCaptures, tabId, runId);
  }
  const existing = bucket.stepSecrets.get(stepResultId) || {};
  const nextSecrets = { ...existing, ...secrets };
  const addedBytes = utf8ByteLength(JSON.stringify(secrets));
  if (bucket.totalBytes + addedBytes <= MAX_CHAINED_SESSION_BYTES) {
    bucket.totalBytes += addedBytes;
    bucket.stepSecrets.set(stepResultId, nextSecrets);
  }
}

export function getChainedSessionSecret(
  runId: string,
  stepResultId: string,
  key: string
): string | undefined {
  return chainedCaptures.get(runId)?.stepSecrets.get(stepResultId)?.[key];
}

export function saveChainedStepVarSnapshot(
  runId: string,
  tabId: string,
  phase: 'before' | 'after',
  stepId: string,
  snapshot: ChainedVariableSnapshot
): void {
  if (!runId || !stepId) return;
  let bucket = chainedSnapshots.get(runId);
  if (!bucket) {
    bucket = {
      tabId,
      beforeStep: new Map(),
      afterStep: new Map(),
    };
    chainedSnapshots.set(runId, bucket);
    pruneOldRunsForTab(chainedSnapshots, tabId, runId);
  }
  const cloned = cloneSnapshot(snapshot);
  if (phase === 'before') {
    bucket.beforeStep.set(stepId, cloned);
  } else {
    bucket.afterStep.set(stepId, cloned);
    bucket.finalSnapshot = cloneSnapshot(snapshot);
  }
}

/**
 * Retrieves the best session variable snapshot to hydrate before running from `anchorStepId`.
 * Prefers the exact `beforeStep` snapshot of `anchorStepId`, falling back to `afterStep` of the
 * immediately preceding step or the run's `finalSnapshot`.
 */
export function getChainedPreStepSnapshot(
  runId: string,
  anchorStepId: string,
  orderedStepIds?: string[]
): ChainedVariableSnapshot | undefined {
  const bucket = chainedSnapshots.get(runId);
  if (!bucket) return undefined;

  const exact = bucket.beforeStep.get(anchorStepId);
  if (exact) return cloneSnapshot(exact);

  if (orderedStepIds && orderedStepIds.length > 0) {
    const idx = orderedStepIds.indexOf(anchorStepId);
    for (let i = idx - 1; i >= 0; i--) {
      const afterPrev = bucket.afterStep.get(orderedStepIds[i]);
      if (afterPrev) return cloneSnapshot(afterPrev);
    }
  }

  return bucket.finalSnapshot ? cloneSnapshot(bucket.finalSnapshot) : undefined;
}

export function hasChainedSnapshotForStep(
  runId: string | null | undefined,
  anchorStepId: string,
  orderedStepIds?: string[]
): boolean {
  if (!runId) return false;
  return Boolean(getChainedPreStepSnapshot(runId, anchorStepId, orderedStepIds));
}

export function clearChainedSessionForTab(tabId: string): void {
  for (const [runId, bucket] of chainedCaptures.entries()) {
    if (bucket.tabId === tabId) chainedCaptures.delete(runId);
  }
  for (const [runId, bucket] of chainedSnapshots.entries()) {
    if (bucket.tabId === tabId) chainedSnapshots.delete(runId);
  }
}

export function clearAllChainedSessions(): void {
  chainedCaptures.clear();
  chainedSnapshots.clear();
}

registerChainedSessionCleanup((tabId?: string) => {
  if (tabId) clearChainedSessionForTab(tabId);
  else clearAllChainedSessions();
});

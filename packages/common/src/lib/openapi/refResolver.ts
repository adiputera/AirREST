/**
 * Local JSON Pointer (`$ref`) resolver with cycle detection and prototype-pollution guards
 * for Swagger 2.0 and OpenAPI 3.0 / 3.1 documents.
 *
 * @author Yusuf F. Adiputera
 */

import { isRecord, type OpenApiDocument } from './types';

const FORBIDDEN_POINTER_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Options controlling local `$ref` resolution.
 */
export interface ResolveRefOptions {
  /** Maximum chained `$ref` hops allowed (default 16). */
  maxDepth?: number;
  /** Optional warning sink receiving diagnostics for external or broken `$ref`s. */
  warnings?: Set<string>;
  /** Currently active `$ref` stack used to break circular references safely. */
  activeRefs?: Set<string>;
}

/**
 * Decodes a single RFC 6901 JSON Pointer segment (`~1` -> `/`, `~0` -> `~`).
 *
 * @param segment Raw pointer segment.
 * @return Decoded object key.
 */
export function decodeJsonPointerSegment(segment: string): string {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // Keep raw segment if percent-encoding is malformed.
  }
  return decoded.replace(/~1/g, '/').replace(/~0/g, '~');
}

/**
 * Looks up a local JSON Pointer (`#/...`) inside the root specification document.
 *
 * @param rootDoc Root OpenAPI / Swagger document.
 * @param ref Local JSON Pointer string beginning with `#/`.
 * @return Referenced target value, or `undefined` when unresolved or unsafe.
 */
export function lookupLocalPointer(rootDoc: OpenApiDocument, ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined;
  const rawSegments = ref.slice(2).split('/');
  let current: unknown = rootDoc;

  for (const rawSeg of rawSegments) {
    const key = decodeJsonPointerSegment(rawSeg);
    if (FORBIDDEN_POINTER_SEGMENTS.has(key)) {
      return undefined;
    }
    if (Array.isArray(current)) {
      const idx = Number(key);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) return undefined;
      current = current[idx];
    } else if (isRecord(current)) {
      if (!Object.prototype.hasOwnProperty.call(current, key)) return undefined;
      current = current[key];
    } else {
      return undefined;
    }
  }

  return current;
}

/**
 * Resolves an object that may contain a local `$ref` pointer, following chained references
 * while guarding against cycles and recording warnings for external or missing references.
 *
 * @param rootDoc Root OpenAPI / Swagger document.
 * @param value Candidate object or primitive.
 * @param options Optional depth limit, cycle stack, and warning collector.
 * @return Resolved value, and the chain of `$ref` strings traversed (if any).
 */
export function resolveLocalRefDetailed(
  rootDoc: OpenApiDocument,
  value: unknown,
  options: ResolveRefOptions = {}
): { resolved: unknown; refChain: string[]; circular: boolean } {
  const maxDepth = options.maxDepth ?? 16;
  const activeRefs = options.activeRefs ?? new Set<string>();
  const refChain: string[] = [];
  let current = value;

  for (let depth = 0; depth < maxDepth; depth++) {
    if (!isRecord(current) || typeof current.$ref !== 'string') {
      return { resolved: current, refChain, circular: false };
    }

    const ref = current.$ref.trim();
    if (!ref.startsWith('#/')) {
      options.warnings?.add(`External $ref "${ref}" is not supported and was skipped.`);
      return { resolved: undefined, refChain, circular: false };
    }

    if (activeRefs.has(ref) || refChain.includes(ref)) {
      return { resolved: undefined, refChain, circular: true };
    }

    const target = lookupLocalPointer(rootDoc, ref);
    if (target === undefined) {
      options.warnings?.add(`Unresolved $ref "${ref}" was skipped.`);
      return { resolved: undefined, refChain, circular: false };
    }

    refChain.push(ref);
    // OpenAPI 3.1 allows sibling keywords alongside `$ref` (e.g., description/example/default).
    const siblingKeys = Object.keys(current).filter((k) => k !== '$ref');
    if (siblingKeys.length > 0 && isRecord(target)) {
      const merged: Record<string, unknown> = { ...target };
      for (const k of siblingKeys) {
        if (!FORBIDDEN_POINTER_SEGMENTS.has(k)) {
          merged[k] = current[k];
        }
      }
      current = merged;
    } else {
      current = target;
    }
  }

  options.warnings?.add(`$ref resolution exceeded maximum depth (${maxDepth}).`);
  return { resolved: undefined, refChain, circular: true };
}

/**
 * Convenience wrapper returning only the resolved value from `resolveLocalRefDetailed`.
 *
 * @param rootDoc Root OpenAPI / Swagger document.
 * @param value Candidate object or primitive.
 * @param options Optional depth limit, cycle stack, and warning collector.
 * @return Resolved value or `undefined` if unresolved/circular.
 */
export function resolveLocalRef(
  rootDoc: OpenApiDocument,
  value: unknown,
  options: ResolveRefOptions = {}
): unknown {
  return resolveLocalRefDetailed(rootDoc, value, options).resolved;
}

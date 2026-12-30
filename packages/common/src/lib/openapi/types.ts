/**
 * Shared types and overridable option contracts for the Swagger 2.0 and
 * OpenAPI 3.0 / 3.1 importer module.
 *
 * @author Yusuf F. Adiputera
 */

import type { Collection, Environment } from '../../types/api';

export type OpenApiSpecVersion = 'swagger-2.0' | 'openapi-3.0' | 'openapi-3.1';

/**
 * Generic parsed OpenAPI / Swagger document object.
 */
export type OpenApiDocument = Record<string, unknown>;

/**
 * Result returned by OpenAPI / Swagger format detection.
 */
export interface OpenApiDetectionResult {
  isOpenApi: boolean;
  version?: OpenApiSpecVersion;
  document?: OpenApiDocument;
  error?: string;
}

/**
 * Metadata extracted for a single resolved OpenAPI / Swagger server URL.
 */
export interface ResolvedOpenApiServer {
  url: string;
  description?: string;
  variables: Record<string, string>;
}

/**
 * Overridable options for importing a Swagger / OpenAPI specification.
 */
export interface OpenApiImportOptions {
  /** Source filename used as fallback collection title and YAML/JSON hint. */
  filename?: string;
  /** Override ID generation for deterministic testing. */
  idGenerator?: () => string;
  /** Override current timestamp (ms since epoch) for deterministic testing. */
  now?: () => number;
  /** Maximum depth when resolving `$ref` pointers (default 16). */
  maxRefDepth?: number;
  /** Maximum recursion depth when synthesizing request body samples (default 8). */
  maxSchemaDepth?: number;
}

/**
 * Normalized output produced by importing a Swagger 2.0 or OpenAPI 3.x document.
 */
export interface OpenApiImportResult {
  specVersion: OpenApiSpecVersion;
  collection: Collection;
  /** Opt-in per-server environments emitted when OpenAPI 3.x declares more than one server. */
  environments: Environment[];
  requestCount: number;
  warnings: string[];
  skippedExamplesCount: number;
  skippedExamplesReasons: string[];
}

/**
 * Checks whether a value is a non-null, non-array plain object record.
 *
 * @param value Value to inspect.
 * @return True when value is a plain object record.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

/**
 * Generates a unique identifier usable in browsers, extensions, native WebViews, and Node VM tests.
 *
 * @return Random identifier string.
 */
export function defaultGenerateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `oa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

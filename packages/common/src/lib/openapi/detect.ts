/**
 * Format detection and safe JSON/YAML parsing utilities for Swagger 2.0
 * and OpenAPI 3.0 / 3.1 specifications.
 *
 * @author Yusuf F. Adiputera
 */

import { JSON_SCHEMA, load as loadYaml } from 'js-yaml';
import { sanitizeJsonValue } from '../examples';
import { isRecord, type OpenApiDetectionResult, type OpenApiDocument, type OpenApiSpecVersion } from './types';

const OPENAPI_3_VERSION_REGEX = /^3\.[01](?:\.\d+)?(?:-[A-Za-z0-9.]+)?$/;
const YAML_VERSION_HEADER_REGEX = /(?:^|\n)\s*["']?(?:swagger|openapi)["']?\s*:/;

/**
 * Checks whether a File-like object represents a YAML document (`.yaml` / `.yml`).
 *
 * @param file File metadata containing optional name and MIME type.
 * @return True when the file looks like YAML.
 */
export function isYamlCandidateFile(
  file: { name?: string; type?: string } | null | undefined
): boolean {
  if (!file) return false;
  const name = String(file.name || '').trim().toLowerCase();
  const mime = String(file.type || '').trim().toLowerCase().split(';')[0];
  return (
    name.endsWith('.yaml') ||
    name.endsWith('.yml') ||
    mime === 'application/yaml' ||
    mime === 'application/x-yaml' ||
    mime === 'text/yaml' ||
    mime === 'text/x-yaml'
  );
}

/**
 * Parses a raw JSON or YAML specification string into a sanitized plain object.
 * Uses `js-yaml`'s safe `JSON_SCHEMA` to disallow executable custom tags and date coercion.
 *
 * @param content Raw specification text.
 * @param filename Optional filename used as a format hint.
 * @return Parsed plain object document, or `null` when content cannot be parsed as an object.
 */
export function parseSpecDocument(content: string, filename?: string): OpenApiDocument | null {
  if (typeof content !== 'string') return null;
  const trimmed = content.trim();
  if (!trimmed) return null;

  const isYamlHint = isYamlCandidateFile({ name: filename });
  let parsed: unknown;

  if (!isYamlHint && trimmed.startsWith('{')) {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return null;
    }
  } else {
    try {
      parsed = loadYaml(trimmed, {
        schema: JSON_SCHEMA,
        filename,
        maxDepth: 64,
        maxTotalMergeKeys: 5000,
      });
    } catch {
      return null;
    }
  }

  if (!isRecord(parsed)) return null;
  return sanitizeJsonValue(parsed);
}

/**
 * Determines the Swagger / OpenAPI specification version of a parsed document object.
 * Explicitly rejects Postman collections to prevent format collisions.
 *
 * @param doc Parsed root document object.
 * @return Detected spec version, or `undefined` if not a valid Swagger/OpenAPI spec.
 */
export function classifyOpenApiDocument(doc: OpenApiDocument): OpenApiSpecVersion | undefined {
  // Never confuse a Postman collection with an OpenAPI document.
  const info = isRecord(doc.info) ? doc.info : null;
  if (
    Array.isArray(doc.item) ||
    (info &&
      (typeof info._postman_id === 'string' ||
        (typeof info.schema === 'string' && info.schema.toLowerCase().includes('collection'))))
  ) {
    return undefined;
  }

  const hasPathsOrWebhooks = isRecord(doc.paths) || isRecord(doc.webhooks);
  const hasInfo = isRecord(doc.info);

  if (doc.swagger === '2.0' && (isRecord(doc.paths) || hasInfo)) {
    return 'swagger-2.0';
  }

  if (typeof doc.openapi === 'string') {
    const versionStr = doc.openapi.trim();
    if (OPENAPI_3_VERSION_REGEX.test(versionStr) && (hasPathsOrWebhooks || hasInfo)) {
      return versionStr.startsWith('3.1') ? 'openapi-3.1' : 'openapi-3.0';
    }
  }

  return undefined;
}

/**
 * Detects whether raw JSON or YAML text is a Swagger 2.0 or OpenAPI 3.0 / 3.1 specification.
 *
 * @param content Raw file or pasted text.
 * @param filename Optional source filename.
 * @return Detection result with spec version and parsed document when matched.
 */
export function detectOpenApiSpec(content: string, filename?: string): OpenApiDetectionResult {
  if (typeof content !== 'string' || !content.trim()) {
    return { isOpenApi: false };
  }

  const trimmed = content.trim();
  const isYamlHint = isYamlCandidateFile({ name: filename });
  const looksJson = trimmed.startsWith('{');

  // Cheap pre-filter so non-OpenAPI text/JSON doesn't trigger expensive YAML parsing.
  if (!looksJson && !isYamlHint && !YAML_VERSION_HEADER_REGEX.test(trimmed.slice(0, 4000))) {
    return { isOpenApi: false };
  }

  const doc = parseSpecDocument(trimmed, filename);
  if (!doc) {
    return { isOpenApi: false };
  }

  const version = classifyOpenApiDocument(doc);
  if (!version) {
    return { isOpenApi: false };
  }

  return {
    isOpenApi: true,
    version,
    document: doc,
  };
}

/**
 * Strictly checks whether raw clipboard text represents a Swagger 2.0 or OpenAPI 3.x document.
 * Requires both `info` (with string `title` or `version`) and `paths` (or `webhooks` in 3.1)
 * to avoid false positives during global Ctrl+V / Cmd+V paste.
 *
 * @param rawText Clipboard text.
 * @return True when text is unambiguously a Swagger/OpenAPI spec.
 */
export function isStrictOpenApiSpecText(rawText: string): boolean {
  if (typeof rawText !== 'string') return false;
  const trimmed = rawText.trim();
  if (!trimmed) return false;

  const looksJson = trimmed.startsWith('{') && trimmed.endsWith('}');
  if (!looksJson && !YAML_VERSION_HEADER_REGEX.test(trimmed.slice(0, 4000))) {
    return false;
  }

  const detection = detectOpenApiSpec(trimmed);
  if (!detection.isOpenApi || !detection.document) return false;

  const doc = detection.document;
  const info = isRecord(doc.info) ? doc.info : null;
  if (!info || (typeof info.title !== 'string' && typeof info.version !== 'string')) {
    return false;
  }

  return isRecord(doc.paths) || (detection.version === 'openapi-3.1' && isRecord(doc.webhooks));
}

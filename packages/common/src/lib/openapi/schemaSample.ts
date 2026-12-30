/**
 * Request body sample payload generator for Swagger 2.0 and OpenAPI 3.0 / 3.1 schemas.
 * Supports local `$ref` expansion, `allOf`/`oneOf`/`anyOf`, enums, formats, and cycle guards.
 *
 * @author Yusuf F. Adiputera
 */

import { resolveLocalRefDetailed } from './refResolver';
import { isRecord, type OpenApiDocument } from './types';

/**
 * Options controlling schema sample generation.
 */
export interface SchemaSampleOptions {
  /** Maximum recursion depth for nested schemas (default 8). */
  maxDepth?: number;
  /** Maximum `$ref` hops per lookup (default 16). */
  maxRefDepth?: number;
  /** Optional warning collector for unresolved/external `$ref`s. */
  warnings?: Set<string>;
}

/**
 * Resolves the primary JSON Schema type string from a Swagger 2.0 / OAS 3.0 / OAS 3.1 schema.
 * Handles OAS 3.1 type arrays such as `["string", "null"]`.
 *
 * @param schema Resolved schema object.
 * @return Normalized primary type string, or `undefined` if unspecified.
 */
function resolvePrimarySchemaType(schema: Record<string, unknown>): string | undefined {
  if (typeof schema.type === 'string') {
    return schema.type;
  }
  if (Array.isArray(schema.type)) {
    const nonNull = schema.type.find((entry) => typeof entry === 'string' && entry !== 'null');
    if (typeof nonNull === 'string') return nonNull;
    if (schema.type.includes('null')) return 'null';
  }
  if (isRecord(schema.properties)) return 'object';
  if (schema.items !== undefined) return 'array';
  return undefined;
}

/**
 * Synthesizes a representative string sample based on OpenAPI `format` hints.
 *
 * @param format Optional OpenAPI string format.
 * @return Sample string value.
 */
function sampleStringForFormat(format?: string): string {
  switch (format) {
    case 'email':
      return 'user@example.com';
    case 'uuid':
      return '00000000-0000-4000-8000-000000000000';
    case 'date':
      return '2026-01-01';
    case 'date-time':
      return '2026-01-01T00:00:00Z';
    case 'time':
      return '12:00:00Z';
    case 'uri':
    case 'url':
      return 'https://example.com';
    case 'hostname':
      return 'api.example.com';
    case 'ipv4':
      return '127.0.0.1';
    case 'ipv6':
      return '::1';
    case 'binary':
    case 'byte':
      return '';
    case 'password':
      return 'string';
    default:
      return 'string';
  }
}

/**
 * Recursively synthesizes a sample value from a Swagger 2.0 / OpenAPI 3.x schema object.
 * Uses a branch-scoped `$ref` stack so sibling properties referencing the same schema both expand.
 *
 * @param rootDoc Root OpenAPI / Swagger document.
 * @param rawSchema Raw schema node (may contain `$ref`).
 * @param options Sampling depth and warning options.
 * @param depth Current recursion depth.
 * @param activeRefs Active `$ref` ancestor set for cycle termination.
 * @return Synthesized sample value suitable for JSON serialization.
 */
export function generateSampleFromSchema(
  rootDoc: OpenApiDocument,
  rawSchema: unknown,
  options: SchemaSampleOptions = {},
  depth = 0,
  activeRefs: Set<string> = new Set<string>()
): unknown {
  const maxDepth = options.maxDepth ?? 8;
  if (depth > maxDepth || !isRecord(rawSchema)) {
    return undefined;
  }

  const { resolved, refChain, circular } = resolveLocalRefDetailed(rootDoc, rawSchema, {
    maxDepth: options.maxRefDepth ?? 16,
    warnings: options.warnings,
    activeRefs,
  });

  if (circular || !isRecord(resolved)) {
    return circular ? {} : undefined;
  }

  const nextActiveRefs = new Set(activeRefs);
  for (const ref of refChain) {
    nextActiveRefs.add(ref);
  }

  if (Object.prototype.hasOwnProperty.call(resolved, 'example') && resolved.example !== undefined) {
    return resolved.example;
  }
  if (Array.isArray(resolved.examples) && resolved.examples.length > 0 && resolved.examples[0] !== undefined) {
    return resolved.examples[0];
  }
  if (Object.prototype.hasOwnProperty.call(resolved, 'default') && resolved.default !== undefined) {
    return resolved.default;
  }
  if (Object.prototype.hasOwnProperty.call(resolved, 'const') && resolved.const !== undefined) {
    return resolved.const;
  }
  if (Array.isArray(resolved.enum) && resolved.enum.length > 0) {
    return resolved.enum[0];
  }

  if (Array.isArray(resolved.allOf) && resolved.allOf.length > 0) {
    const merged: Record<string, unknown> = {};
    let hasObject = false;
    let fallback: unknown;
    for (const part of resolved.allOf) {
      const sample = generateSampleFromSchema(rootDoc, part, options, depth + 1, nextActiveRefs);
      if (isRecord(sample)) {
        Object.assign(merged, sample);
        hasObject = true;
      } else if (fallback === undefined && sample !== undefined) {
        fallback = sample;
      }
    }
    if (hasObject) return merged;
    if (fallback !== undefined) return fallback;
  }

  const unionBranches = Array.isArray(resolved.oneOf)
    ? resolved.oneOf
    : Array.isArray(resolved.anyOf)
      ? resolved.anyOf
      : null;
  if (unionBranches && unionBranches.length > 0) {
    for (const branch of unionBranches) {
      const branchResolved = resolveLocalRefDetailed(rootDoc, branch, {
        maxDepth: options.maxRefDepth ?? 16,
        activeRefs: nextActiveRefs,
      }).resolved;
      if (isRecord(branchResolved) && branchResolved.type === 'null') {
        continue;
      }
      const sample = generateSampleFromSchema(rootDoc, branch, options, depth + 1, nextActiveRefs);
      if (sample !== undefined) return sample;
    }
  }

  const schemaType = resolvePrimarySchemaType(resolved);

  switch (schemaType) {
    case 'null':
      return null;
    case 'boolean':
      return true;
    case 'integer': {
      if (typeof resolved.minimum === 'number') return Math.trunc(resolved.minimum);
      if (typeof resolved.exclusiveMinimum === 'number') return Math.trunc(resolved.exclusiveMinimum) + 1;
      return 0;
    }
    case 'number': {
      if (typeof resolved.minimum === 'number') return resolved.minimum;
      if (typeof resolved.exclusiveMinimum === 'number') return resolved.exclusiveMinimum + 0.5;
      return 0;
    }
    case 'string':
      return sampleStringForFormat(typeof resolved.format === 'string' ? resolved.format : undefined);
    case 'array': {
      if (depth >= maxDepth) return [];
      const itemSchema = Array.isArray(resolved.prefixItems) && resolved.prefixItems.length > 0
        ? resolved.prefixItems[0]
        : resolved.items;
      if (itemSchema === undefined || itemSchema === false) return [];
      const itemSample = generateSampleFromSchema(rootDoc, itemSchema, options, depth + 1, nextActiveRefs);
      return itemSample === undefined ? [] : [itemSample];
    }
    case 'object': {
      if (depth >= maxDepth) return {};
      const out: Record<string, unknown> = {};
      if (isRecord(resolved.properties)) {
        for (const [propName, propSchema] of Object.entries(resolved.properties)) {
          if (isRecord(propSchema) && propSchema.readOnly === true) {
            continue;
          }
          const propSample = generateSampleFromSchema(rootDoc, propSchema, options, depth + 1, nextActiveRefs);
          out[propName] = propSample === undefined ? null : propSample;
        }
        return out;
      }
      if (isRecord(resolved.additionalProperties)) {
        const valSample = generateSampleFromSchema(
          rootDoc,
          resolved.additionalProperties,
          options,
          depth + 1,
          nextActiveRefs
        );
        out.additionalProp1 = valSample === undefined ? {} : valSample;
      }
      return out;
    }
    default:
      return undefined;
  }
}

/**
 * Escapes text content for inclusion inside an XML element body.
 *
 * @param raw Raw string value.
 * @return XML-escaped string.
 */
function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Sanitizes a string into a safe XML tag name.
 *
 * @param name Candidate tag name.
 * @return Valid XML element tag name.
 */
function sanitizeXmlTag(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_.-]/g, '_');
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `item_${cleaned}`;
}

/**
 * Converts a synthesized sample value into a simple formatted XML body string.
 *
 * @param rootTag Root element tag name.
 * @param value Sample value produced by `generateSampleFromSchema`.
 * @param indent Current indentation depth.
 * @return XML snippet string.
 */
export function jsonValueToXmlSample(rootTag: string, value: unknown, indent = 0): string {
  const pad = '  '.repeat(indent);
  const tag = sanitizeXmlTag(rootTag || 'root');

  if (value === null || value === undefined) {
    return `${pad}<${tag} />`;
  }
  if (typeof value !== 'object') {
    return `${pad}<${tag}>${escapeXml(String(value))}</${tag}>`;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return `${pad}<${tag} />`;
    return value.map((item) => jsonValueToXmlSample(tag, item, indent)).join('\n');
  }

  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) {
    return `${pad}<${tag} />`;
  }
  const children = entries
    .map(([k, v]) => jsonValueToXmlSample(k, v, indent + 1))
    .join('\n');
  return `${pad}<${tag}>\n${children}\n${pad}</${tag}>`;
}

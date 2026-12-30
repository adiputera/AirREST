/**
 * Converts explicit Swagger 2.0 and OpenAPI 3.x response examples into AirREST
 * `SavedExample` records without synthesizing payloads from response schemas.
 *
 * @author Yusuf F. Adiputera
 */

import type { SavedExample, SavedExampleHeader } from '../../types/api';
import {
  MAX_SAVED_EXAMPLES_PER_ITEM,
  MAX_SAVED_EXAMPLES_TOTAL_BYTES_PER_ITEM,
  MAX_SAVED_EXAMPLE_BYTES,
  evaluateExamplePayloadEligibility,
  getExampleUtf8ByteLength,
  resolveHttpReasonPhrase,
  validateSavedExampleName,
} from '../examples';
import { resolveLocalRef } from './refResolver';
import { isRecord, type OpenApiDocument, type OpenApiSpecVersion } from './types';

/**
 * Summary returned when extracting explicit response examples for an operation.
 */
export interface ResponseExamplesExtractionResult {
  examples: SavedExample[];
  skippedCount: number;
  skippedReasons: string[];
}

/**
 * Formats an explicit example value into a text body suitable for `SavedExample`.
 *
 * @param value Raw example value.
 * @param mediaType Declared response MIME media type.
 * @return Serialized text body.
 */
function serializeExampleBody(value: unknown, mediaType: string): string {
  if (typeof value === 'string') return value;
  const lower = mediaType.toLowerCase();
  if (lower.includes('json')) {
    return JSON.stringify(value, null, 2);
  }
  return JSON.stringify(value, null, 2);
}

/**
 * Extracts explicit response examples for a single OpenAPI/Swagger operation.
 * Strictly ignores schema-only responses without explicit `example` / `examples`.
 *
 * @param rootDoc Root specification document.
 * @param version Detected spec version.
 * @param rawResponses Operation `responses` map.
 * @param produces Optional Swagger 2.0 `produces` media types.
 * @param idGenerator Unique ID generator function.
 * @param warnings Warning sink for external/unresolved `$ref`s.
 * @return Validated `SavedExample` list and skip diagnostics.
 */
export function extractExplicitResponseExamples(
  rootDoc: OpenApiDocument,
  version: OpenApiSpecVersion,
  rawResponses: unknown,
  produces: string[],
  idGenerator: () => string,
  warnings: Set<string>
): ResponseExamplesExtractionResult {
  const examples: SavedExample[] = [];
  const skippedReasons = new Set<string>();
  let skippedCount = 0;
  let totalBytes = 0;

  if (!isRecord(rawResponses)) {
    return { examples, skippedCount, skippedReasons: [] };
  }

  const recordSkip = (reason: string) => {
    skippedCount += 1;
    if (skippedReasons.size < 5) {
      skippedReasons.add(reason);
    }
  };

  const tryPushExample = (
    statusCode: number,
    name: string,
    mediaType: string,
    rawValue: unknown
  ) => {
    if (examples.length >= MAX_SAVED_EXAMPLES_PER_ITEM) {
      recordSkip(`Exceeded maximum of ${MAX_SAVED_EXAMPLES_PER_ITEM} saved examples per request.`);
      return;
    }

    const body = serializeExampleBody(rawValue, mediaType);
    const bodyBytes = getExampleUtf8ByteLength(body);
    if (bodyBytes > MAX_SAVED_EXAMPLE_BYTES) {
      recordSkip(`Example exceeds the ${MAX_SAVED_EXAMPLE_BYTES / 1024} KiB size limit.`);
      return;
    }
    if (totalBytes + bodyBytes > MAX_SAVED_EXAMPLES_TOTAL_BYTES_PER_ITEM) {
      recordSkip(`Total examples exceeded the ${MAX_SAVED_EXAMPLES_TOTAL_BYTES_PER_ITEM / (1024 * 1024)} MiB per-request limit.`);
      return;
    }

    const nameCheck = validateSavedExampleName(name);
    const finalName = nameCheck.valid
      ? nameCheck.name
      : `${statusCode} ${resolveHttpReasonPhrase(statusCode)}`.slice(0, 150);

    const headers: SavedExampleHeader[] = [{ key: 'Content-Type', value: mediaType }];
    const eligibility = evaluateExamplePayloadEligibility({
      code: statusCode,
      body,
      contentTypeHeader: mediaType,
      headers,
    });

    if (!eligibility.eligible) {
      recordSkip(eligibility.reason);
      return;
    }

    totalBytes += bodyBytes;
    examples.push({
      id: idGenerator(),
      revision: 1,
      name: finalName,
      status: resolveHttpReasonPhrase(statusCode),
      code: statusCode,
      header: headers,
      body,
      _postman_previewlanguage: eligibility.previewLanguage,
    });
  };

  for (const [statusKey, rawResp] of Object.entries(rawResponses)) {
    // Only numeric HTTP status codes (skip "default", "2XX", etc.).
    if (!/^\d{3}$/.test(statusKey)) continue;
    const statusCode = Number(statusKey);
    if (statusCode < 100 || statusCode > 599) continue;

    const resp = resolveLocalRef(rootDoc, rawResp, { warnings });
    if (!isRecord(resp)) continue;

    const defaultTitle = `${statusCode} ${resolveHttpReasonPhrase(statusCode)}`;

    if (version === 'swagger-2.0') {
      let foundExplicit = false;
      if (isRecord(resp.examples)) {
        for (const [mediaType, exampleValue] of Object.entries(resp.examples)) {
          foundExplicit = true;
          const label = Object.keys(resp.examples).length > 1
            ? `${defaultTitle} (${mediaType})`
            : defaultTitle;
          tryPushExample(statusCode, label, mediaType, exampleValue);
        }
      }
      if (!foundExplicit && isRecord(resp.schema)) {
        const resolvedSchema = resolveLocalRef(rootDoc, resp.schema, { warnings });
        if (isRecord(resolvedSchema) && Object.prototype.hasOwnProperty.call(resolvedSchema, 'example') && resolvedSchema.example !== undefined) {
          const mediaType = produces[0] || 'application/json';
          tryPushExample(statusCode, defaultTitle, mediaType, resolvedSchema.example);
        }
      }
      continue;
    }

    // OpenAPI 3.0 / 3.1
    if (!isRecord(resp.content)) continue;
    for (const [mediaType, rawMediaObj] of Object.entries(resp.content)) {
      if (!isRecord(rawMediaObj)) continue;

      if (Object.prototype.hasOwnProperty.call(rawMediaObj, 'example') && rawMediaObj.example !== undefined) {
        const label = Object.keys(resp.content).length > 1
          ? `${defaultTitle} (${mediaType})`
          : defaultTitle;
        tryPushExample(statusCode, label, mediaType, rawMediaObj.example);
      }

      if (isRecord(rawMediaObj.examples)) {
        for (const [exKey, rawExObj] of Object.entries(rawMediaObj.examples)) {
          const resolvedEx = resolveLocalRef(rootDoc, rawExObj, { warnings });
          if (!isRecord(resolvedEx)) continue;
          if (Object.prototype.hasOwnProperty.call(resolvedEx, 'value') && resolvedEx.value !== undefined) {
            const summary = typeof resolvedEx.summary === 'string' && resolvedEx.summary.trim()
              ? resolvedEx.summary.trim()
              : exKey;
            tryPushExample(statusCode, `${statusCode} ${summary}`, mediaType, resolvedEx.value);
          } else if (typeof resolvedEx.externalValue === 'string') {
            recordSkip(`External response example "${resolvedEx.externalValue}" is not supported.`);
          }
        }
      }
    }
  }

  return {
    examples,
    skippedCount,
    skippedReasons: Array.from(skippedReasons),
  };
}

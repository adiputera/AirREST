/**
 * Orchestrates conversion of Swagger 2.0 and OpenAPI 3.0 / 3.1 documents
 * (JSON or YAML) into AirREST `Collection` and opt-in `Environment` objects.
 *
 * @author Yusuf F. Adiputera
 */

import type {
  ApiRequest,
  BodyType,
  Collection,
  CollectionItem,
  Environment,
  EnvironmentVariable,
  FormDataItem,
  HttpMethod,
  KeyValuePair,
  RawType,
} from '../../types/api';
import { resolveSecurityRequirement } from './authMapper';
import { detectOpenApiSpec } from './detect';
import { resolveLocalRef } from './refResolver';
import { extractExplicitResponseExamples } from './responseExamples';
import { generateSampleFromSchema, jsonValueToXmlSample } from './schemaSample';
import {
  defaultGenerateId,
  isRecord,
  type OpenApiDocument,
  type OpenApiImportOptions,
  type OpenApiImportResult,
  type OpenApiSpecVersion,
  type ResolvedOpenApiServer,
} from './types';

const SUPPORTED_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

/**
 * Strips directory paths and common spec extensions to build a fallback collection title.
 *
 * @param filename Optional source filename.
 * @return Clean title fallback.
 */
function deriveTitleFromFilename(filename?: string): string {
  if (!filename) return 'Imported OpenAPI Collection';
  const base = filename.split(/[\\/]/).pop() || filename;
  const stripped = base.replace(/\.(?:ya?ml|json)$/i, '').trim();
  return stripped || 'Imported OpenAPI Collection';
}

/**
 * Ensures a URL variable has no trailing slash so `{{baseUrl}}/path` joins cleanly.
 *
 * @param rawUrl Candidate base URL.
 * @return Normalized base URL without trailing slash.
 */
function trimTrailingSlash(rawUrl: string): string {
  return rawUrl.replace(/\/+$/, '');
}

/**
 * Resolves a Swagger 2.0 document's base URL from `schemes`, `host`, and `basePath`.
 *
 * @param doc Swagger 2.0 root document.
 * @param warnings Warning sink.
 * @return Single resolved server descriptor.
 */
function deriveSwagger2Server(doc: OpenApiDocument, warnings: Set<string>): ResolvedOpenApiServer {
  const schemes = Array.isArray(doc.schemes)
    ? doc.schemes.filter((s): s is string => typeof s === 'string' && s.trim() !== '')
    : [];
  const scheme = schemes.find((s) => s.toLowerCase() === 'https') || schemes[0] || 'https';
  const rawHost = typeof doc.host === 'string' ? doc.host.trim() : '';
  const rawBasePath = typeof doc.basePath === 'string' ? doc.basePath.trim() : '';

  if (!rawHost) {
    warnings.add('Swagger 2.0 spec omits "host"; defaulted baseUrl to https://api.example.com.');
    const pathPart = rawBasePath && rawBasePath !== '/'
      ? rawBasePath.startsWith('/') ? rawBasePath : `/${rawBasePath}`
      : '';
    return {
      url: trimTrailingSlash(`https://api.example.com${pathPart}`),
      variables: {},
    };
  }

  const normalizedPath = rawBasePath && rawBasePath !== '/'
    ? rawBasePath.startsWith('/') ? rawBasePath : `/${rawBasePath}`
    : '';
  return {
    url: trimTrailingSlash(`${scheme}://${rawHost}${normalizedPath}`),
    variables: {},
  };
}

/**
 * Resolves OpenAPI 3.x `servers[]` entries including default server variable substitutions.
 *
 * @param doc OpenAPI 3.x root document.
 * @param warnings Warning sink.
 * @return List of resolved servers (always contains at least 1 fallback entry).
 */
function deriveOpenApi3Servers(doc: OpenApiDocument, warnings: Set<string>): ResolvedOpenApiServer[] {
  const rawServers = Array.isArray(doc.servers) ? doc.servers : [];
  const resolved: ResolvedOpenApiServer[] = [];

  for (const rawServer of rawServers) {
    if (!isRecord(rawServer) || typeof rawServer.url !== 'string' || !rawServer.url.trim()) {
      continue;
    }

    const variables: Record<string, string> = {};
    let resolvedUrl = rawServer.url.trim();

    if (isRecord(rawServer.variables)) {
      for (const [varName, rawVar] of Object.entries(rawServer.variables)) {
        if (!isRecord(rawVar)) continue;
        const defaultVal = typeof rawVar.default === 'string'
          ? rawVar.default
          : Array.isArray(rawVar.enum) && typeof rawVar.enum[0] === 'string'
            ? rawVar.enum[0]
            : '';
        variables[varName] = defaultVal;
        resolvedUrl = resolvedUrl.replaceAll(`{${varName}}`, defaultVal);
      }
    }

    if (resolvedUrl.startsWith('/')) {
      warnings.add(`Relative server URL "${rawServer.url}" was kept as-is; update {{baseUrl}} with your host.`);
    }

    resolved.push({
      url: trimTrailingSlash(resolvedUrl) || resolvedUrl,
      description: typeof rawServer.description === 'string' && rawServer.description.trim()
        ? rawServer.description.trim()
        : undefined,
      variables,
    });
  }

  if (resolved.length === 0) {
    warnings.add('OpenAPI spec omits "servers"; defaulted baseUrl to https://api.example.com.');
    resolved.push({ url: 'https://api.example.com', variables: {} });
  }

  return resolved;
}

/**
 * Extracts a safe string representation for an OpenAPI parameter sample value.
 *
 * @param rootDoc Root document.
 * @param param Resolved parameter object.
 * @return Initial string value (or empty string if none).
 */
function extractParamValue(rootDoc: OpenApiDocument, param: Record<string, unknown>): string {
  const pickScalar = (val: unknown): string | undefined => {
    if (val === undefined || val === null) return undefined;
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      return String(val);
    }
    return undefined;
  };

  const direct =
    pickScalar(param.example) ??
    pickScalar(param.default) ??
    (Array.isArray(param.enum) ? pickScalar(param.enum[0]) : undefined);
  if (direct !== undefined) return direct;

  if (isRecord(param.examples)) {
    for (const rawEx of Object.values(param.examples)) {
      const resolvedEx = resolveLocalRef(rootDoc, rawEx);
      if (isRecord(resolvedEx)) {
        const exVal = pickScalar(resolvedEx.value);
        if (exVal !== undefined) return exVal;
      }
    }
  }

  if (isRecord(param.schema)) {
    const schema = resolveLocalRef(rootDoc, param.schema);
    if (isRecord(schema)) {
      return (
        pickScalar(schema.example) ??
        (Array.isArray(schema.examples) ? pickScalar(schema.examples[0]) : undefined) ??
        pickScalar(schema.default) ??
        pickScalar(schema.const) ??
        (Array.isArray(schema.enum) ? pickScalar(schema.enum[0]) : undefined) ??
        ''
      );
    }
  }

  return '';
}

/**
 * Converts OpenAPI path templates (`/users/{user-id}`) into AirREST `:param` notation
 * while normalizing unsupported characters for `parsePathVariablesFromUrl`.
 *
 * @param rawPath Raw OpenAPI path string.
 * @param warnings Warning sink for normalized parameter names.
 * @return Converted path and map of original param name -> normalized key.
 */
function normalizeOpenApiPath(
  rawPath: string,
  warnings: Set<string>
): { path: string; paramNameMap: Map<string, string> } {
  const paramNameMap = new Map<string, string>();
  const normalizedPath = rawPath.replace(/\{([^{}]+)\}/g, (_match, rawName: string) => {
    const trimmed = rawName.trim();
    if (/^[a-zA-Z0-9_]+$/.test(trimmed)) {
      paramNameMap.set(trimmed, trimmed);
      return `:${trimmed}`;
    }
    const safeName = trimmed.replace(/[^a-zA-Z0-9_]/g, '_').replace(/_+/g, '_') || 'param';
    paramNameMap.set(trimmed, safeName);
    warnings.add(`Path parameter "{${trimmed}}" was normalized to ":${safeName}" for compatibility.`);
    return `:${safeName}`;
  });
  return { path: normalizedPath, paramNameMap };
}

/**
 * Selects the preferred request body media type from an OpenAPI 3.x `content` map.
 *
 * @param contentKeys Media type keys present on `requestBody.content`.
 * @return Selected media type key.
 */
function pickPreferredMediaType(contentKeys: string[]): string {
  const lowerMap = new Map(contentKeys.map((k) => [k.toLowerCase().split(';')[0].trim(), k]));
  const exactOrder = [
    'application/json',
    'application/x-www-form-urlencoded',
    'multipart/form-data',
    'application/xml',
    'text/xml',
    'application/octet-stream',
    'text/plain',
    'text/html',
  ];

  for (const preferred of exactOrder) {
    const match = lowerMap.get(preferred);
    if (match) return match;
  }

  const plusJson = contentKeys.find((k) => k.toLowerCase().split(';')[0].trim().endsWith('+json'));
  if (plusJson) return plusJson;

  const plusXml = contentKeys.find((k) => k.toLowerCase().split(';')[0].trim().endsWith('+xml'));
  if (plusXml) return plusXml;

  return contentKeys[0];
}

/**
 * Picks an explicit request body example value from an OpenAPI media type object.
 *
 * @param rootDoc Root document.
 * @param mediaObj Media type object (`content[mt]`).
 * @param warnings Warning sink.
 * @return Explicit example wrapper indicating whether one was found.
 */
function extractExplicitMediaExample(
  rootDoc: OpenApiDocument,
  mediaObj: Record<string, unknown>,
  warnings: Set<string>
): { found: boolean; value: unknown } {
  if (Object.prototype.hasOwnProperty.call(mediaObj, 'example') && mediaObj.example !== undefined) {
    return { found: true, value: mediaObj.example };
  }
  if (isRecord(mediaObj.examples)) {
    for (const rawEx of Object.values(mediaObj.examples)) {
      const resolvedEx = resolveLocalRef(rootDoc, rawEx, { warnings });
      if (isRecord(resolvedEx) && Object.prototype.hasOwnProperty.call(resolvedEx, 'value') && resolvedEx.value !== undefined) {
        return { found: true, value: resolvedEx.value };
      }
    }
  }
  return { found: false, value: undefined };
}

/**
 * Checks whether a headers array already contains a header name (case-insensitive).
 *
 * @param headers Header list.
 * @param name Target header name.
 * @return True if present.
 */
function hasHeader(headers: KeyValuePair[], name: string): boolean {
  const lower = name.toLowerCase();
  return headers.some((h) => h.key.trim().toLowerCase() === lower);
}

/**
 * Result of building request body configuration for an operation.
 */
interface BuiltRequestBody {
  bodyType: BodyType;
  rawType?: RawType;
  bodyContent: string;
  bodyFormData?: FormDataItem[];
  bodyUrlEncoded?: KeyValuePair[];
  defaultContentType?: string;
}

/**
 * Builds request body configuration from an OpenAPI 3.x `requestBody` object.
 * Prioritizes explicit examples and falls back to schema sample generation.
 */
function buildOpenApi3RequestBody(
  rootDoc: OpenApiDocument,
  rawRequestBody: unknown,
  idGenerator: () => string,
  maxSchemaDepth: number,
  maxRefDepth: number,
  warnings: Set<string>
): BuiltRequestBody {
  const empty: BuiltRequestBody = { bodyType: 'none', bodyContent: '' };
  const requestBody = resolveLocalRef(rootDoc, rawRequestBody, { maxDepth: maxRefDepth, warnings });
  if (!isRecord(requestBody) || !isRecord(requestBody.content)) {
    return empty;
  }

  const contentKeys = Object.keys(requestBody.content);
  if (contentKeys.length === 0) return empty;

  const mediaType = pickPreferredMediaType(contentKeys);
  const rawMediaObj = requestBody.content[mediaType];
  if (!isRecord(rawMediaObj)) return empty;

  const mimeBase = mediaType.toLowerCase().split(';')[0].trim();
  const explicitEx = extractExplicitMediaExample(rootDoc, rawMediaObj, warnings);
  const schema = rawMediaObj.schema;
  const sampleValue = explicitEx.found
    ? explicitEx.value
    : schema
      ? generateSampleFromSchema(rootDoc, schema, {
          maxDepth: maxSchemaDepth,
          maxRefDepth,
          warnings,
        })
      : undefined;

  if (mimeBase === 'application/json' || mimeBase.endsWith('+json')) {
    const bodyContent = sampleValue === undefined
      ? ''
      : typeof sampleValue === 'string'
        ? sampleValue
        : JSON.stringify(sampleValue, null, 2);
    return {
      bodyType: 'json',
      bodyContent,
      defaultContentType: mediaType,
    };
  }

  if (mimeBase === 'application/xml' || mimeBase === 'text/xml' || mimeBase.endsWith('+xml')) {
    let bodyContent = '';
    if (typeof sampleValue === 'string') {
      bodyContent = sampleValue;
    } else if (sampleValue !== undefined) {
      const resolvedSchema = resolveLocalRef(rootDoc, schema, { maxDepth: maxRefDepth, warnings });
      const xmlObj = isRecord(resolvedSchema) && isRecord(resolvedSchema.xml) ? resolvedSchema.xml : null;
      const rootTag = typeof xmlObj?.name === 'string' && xmlObj.name.trim() ? xmlObj.name.trim() : 'root';
      bodyContent = jsonValueToXmlSample(rootTag, sampleValue);
    }
    return {
      bodyType: 'xml',
      bodyContent,
      defaultContentType: mediaType,
    };
  }

  if (mimeBase === 'application/x-www-form-urlencoded') {
    const rows: KeyValuePair[] = [];
    const resolvedSchema = resolveLocalRef(rootDoc, schema, { maxDepth: maxRefDepth, warnings });
    const requiredSet = new Set<string>(
      isRecord(resolvedSchema) && Array.isArray(resolvedSchema.required)
        ? resolvedSchema.required.filter((r): r is string => typeof r === 'string')
        : []
    );

    if (isRecord(sampleValue)) {
      for (const [key, val] of Object.entries(sampleValue)) {
        rows.push({
          id: idGenerator(),
          key,
          value: val === undefined || val === null ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val),
          enabled: requiredSet.size === 0 ? true : requiredSet.has(key),
        });
      }
    }
    return {
      bodyType: 'x-www-form-urlencoded',
      bodyContent: '',
      bodyUrlEncoded: rows,
      defaultContentType: 'application/x-www-form-urlencoded',
    };
  }

  if (mimeBase === 'multipart/form-data') {
    const rows: FormDataItem[] = [];
    const resolvedSchema = resolveLocalRef(rootDoc, schema, { maxDepth: maxRefDepth, warnings });
    const props = isRecord(resolvedSchema) && isRecord(resolvedSchema.properties) ? resolvedSchema.properties : {};
    const requiredSet = new Set<string>(
      isRecord(resolvedSchema) && Array.isArray(resolvedSchema.required)
        ? resolvedSchema.required.filter((r): r is string => typeof r === 'string')
        : []
    );

    const sampleRecord = isRecord(sampleValue) ? sampleValue : {};
    const propNames = Array.from(new Set([...Object.keys(props), ...Object.keys(sampleRecord)]));

    for (const key of propNames) {
      const propSchema = resolveLocalRef(rootDoc, props[key], { maxDepth: maxRefDepth, warnings });
      const isFile = isRecord(propSchema) && propSchema.type === 'string' && propSchema.format === 'binary';
      const val = sampleRecord[key];
      rows.push({
        id: idGenerator(),
        key,
        type: isFile ? 'file' : 'text',
        value: isFile ? '' : val === undefined || val === null ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val),
        enabled: requiredSet.size === 0 ? true : requiredSet.has(key),
      });
    }
    return {
      bodyType: 'form-data',
      bodyContent: '',
      bodyFormData: rows,
    };
  }

  if (mimeBase === 'application/octet-stream') {
    return {
      bodyType: 'binary',
      bodyContent: '',
      defaultContentType: mediaType,
    };
  }

  const rawType: RawType = mimeBase === 'text/html' ? 'html' : 'text';
  const bodyContent = sampleValue === undefined
    ? ''
    : typeof sampleValue === 'string'
      ? sampleValue
      : JSON.stringify(sampleValue, null, 2);

  return {
    bodyType: 'raw',
    rawType,
    bodyContent,
    defaultContentType: mediaType,
  };
}

/**
 * Builds request body configuration from Swagger 2.0 `in: "body"` or `in: "formData"` parameters.
 */
function buildSwagger2RequestBody(
  rootDoc: OpenApiDocument,
  bodyParam: Record<string, unknown> | null,
  formParams: Record<string, unknown>[],
  consumes: string[],
  idGenerator: () => string,
  maxSchemaDepth: number,
  maxRefDepth: number,
  warnings: Set<string>
): BuiltRequestBody {
  if (formParams.length > 0) {
    const hasFile = formParams.some((p) => String(p.type || '').toLowerCase() === 'file');
    const prefersMultipart = hasFile || consumes.some((c) => c.toLowerCase().includes('multipart/form-data'));

    if (prefersMultipart) {
      const rows: FormDataItem[] = formParams.map((p) => {
        const isFile = String(p.type || '').toLowerCase() === 'file';
        return {
          id: idGenerator(),
          key: typeof p.name === 'string' ? p.name : '',
          type: isFile ? 'file' : 'text',
          value: isFile ? '' : extractParamValue(rootDoc, p),
          enabled: Boolean(p.required),
        };
      });
      return {
        bodyType: 'form-data',
        bodyContent: '',
        bodyFormData: rows,
      };
    }

    const rows: KeyValuePair[] = formParams.map((p) => ({
      id: idGenerator(),
      key: typeof p.name === 'string' ? p.name : '',
      value: extractParamValue(rootDoc, p),
      enabled: Boolean(p.required),
      description: typeof p.description === 'string' && p.description.trim() ? p.description.trim() : undefined,
    }));
    return {
      bodyType: 'x-www-form-urlencoded',
      bodyContent: '',
      bodyUrlEncoded: rows,
      defaultContentType: 'application/x-www-form-urlencoded',
    };
  }

  if (!bodyParam) {
    return { bodyType: 'none', bodyContent: '' };
  }

  const mediaType = consumes.length > 0 ? pickPreferredMediaType(consumes) : 'application/json';
  const mimeBase = mediaType.toLowerCase().split(';')[0].trim();
  const sampleValue = bodyParam.schema
    ? generateSampleFromSchema(rootDoc, bodyParam.schema, {
        maxDepth: maxSchemaDepth,
        maxRefDepth,
        warnings,
      })
    : undefined;

  if (mimeBase === 'application/xml' || mimeBase === 'text/xml' || mimeBase.endsWith('+xml')) {
    let bodyContent = '';
    if (typeof sampleValue === 'string') {
      bodyContent = sampleValue;
    } else if (sampleValue !== undefined) {
      bodyContent = jsonValueToXmlSample('root', sampleValue);
    }
    return { bodyType: 'xml', bodyContent, defaultContentType: mediaType };
  }

  if (mimeBase === 'application/json' || mimeBase.endsWith('+json')) {
    return {
      bodyType: 'json',
      bodyContent: sampleValue === undefined ? '' : typeof sampleValue === 'string' ? sampleValue : JSON.stringify(sampleValue, null, 2),
      defaultContentType: mediaType,
    };
  }

  return {
    bodyType: 'raw',
    rawType: mimeBase === 'text/html' ? 'html' : 'text',
    bodyContent: sampleValue === undefined ? '' : typeof sampleValue === 'string' ? sampleValue : JSON.stringify(sampleValue, null, 2),
    defaultContentType: mediaType,
  };
}

/**
 * Converts a parsed Swagger 2.0 or OpenAPI 3.x document object into an `OpenApiImportResult`.
 *
 * @param doc Sanitized root specification object.
 * @param version Detected specification version.
 * @param options Optional filename, ID generator, clock, and depth limits.
 * @return Normalized collection, optional server environments, counts, and warnings.
 */
export function convertOpenApiDocument(
  doc: OpenApiDocument,
  version: OpenApiSpecVersion,
  options: OpenApiImportOptions = {}
): OpenApiImportResult {
  const idGen = options.idGenerator ?? defaultGenerateId;
  const nowMs = (options.now ?? Date.now)();
  const maxRefDepth = options.maxRefDepth ?? 16;
  const maxSchemaDepth = options.maxSchemaDepth ?? 8;
  const warnings = new Set<string>();
  const skippedExampleReasons = new Set<string>();
  let skippedExamplesCount = 0;

  const info = isRecord(doc.info) ? doc.info : {};
  const collectionName =
    typeof info.title === 'string' && info.title.trim()
      ? info.title.trim()
      : deriveTitleFromFilename(options.filename);
  const collectionDescription =
    typeof info.description === 'string' && info.description.trim()
      ? info.description.trim()
      : undefined;

  const servers: ResolvedOpenApiServer[] = version === 'swagger-2.0'
    ? [deriveSwagger2Server(doc, warnings)]
    : deriveOpenApi3Servers(doc, warnings);

  const primaryServer = servers[0];
  const collectionVariables: EnvironmentVariable[] = [
    {
      id: idGen(),
      key: 'baseUrl',
      value: primaryServer.url,
      initialValue: primaryServer.url,
      currentValue: primaryServer.url,
      enabled: true,
    },
    ...Object.entries(primaryServer.variables).map(([key, val]) => ({
      id: idGen(),
      key,
      value: val,
      initialValue: val,
      currentValue: val,
      enabled: true,
    })),
  ];

  // Emit opt-in per-server environments only when OpenAPI 3.x defines more than one server.
  const environments: Environment[] = [];
  if (version !== 'swagger-2.0' && servers.length > 1) {
    const usedEnvNames = new Set<string>();
    servers.forEach((srv, idx) => {
      const label = srv.description || `Server ${idx + 1}`;
      let envName = `${collectionName} - ${label}`;
      if (usedEnvNames.has(envName.toLowerCase())) {
        envName = `${envName} (${idx + 1})`;
      }
      usedEnvNames.add(envName.toLowerCase());

      environments.push({
        id: idGen(),
        name: envName,
        variables: [
          {
            id: idGen(),
            key: 'baseUrl',
            value: srv.url,
            initialValue: srv.url,
            currentValue: srv.url,
            enabled: true,
          },
          ...Object.entries(srv.variables).map(([key, val]) => ({
            id: idGen(),
            key,
            value: val,
            initialValue: val,
            currentValue: val,
            enabled: true,
          })),
        ],
        createdAt: nowMs,
        updatedAt: nowMs,
      });
    });
  }

  const rootAuth = resolveSecurityRequirement(doc, version, doc.security, false, warnings);
  const rootConsumes = Array.isArray(doc.consumes)
    ? doc.consumes.filter((c): c is string => typeof c === 'string')
    : [];
  const rootProduces = Array.isArray(doc.produces)
    ? doc.produces.filter((p): p is string => typeof p === 'string')
    : [];

  // Preserve declared root tag order and descriptions.
  const folderMap = new Map<string, CollectionItem>();
  const folderOrder: CollectionItem[] = [];
  const ensureFolder = (tagName: string, description?: string): CollectionItem => {
    const key = tagName.trim();
    const existing = folderMap.get(key);
    if (existing) {
      if (!existing.description && description) {
        existing.description = description;
      }
      return existing;
    }
    const folder: CollectionItem = {
      id: idGen(),
      name: key,
      description,
      type: 'folder',
      items: [],
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    folderMap.set(key, folder);
    folderOrder.push(folder);
    return folder;
  };

  if (Array.isArray(doc.tags)) {
    for (const rawTag of doc.tags) {
      if (!isRecord(rawTag) || typeof rawTag.name !== 'string' || !rawTag.name.trim()) continue;
      const tagDesc = typeof rawTag.description === 'string' && rawTag.description.trim()
        ? rawTag.description.trim()
        : undefined;
      ensureFolder(rawTag.name, tagDesc);
    }
  }

  const rootItems: CollectionItem[] = [];
  let requestCount = 0;

  const pathsObj = isRecord(doc.paths) ? doc.paths : {};
  for (const [rawPath, rawPathItem] of Object.entries(pathsObj)) {
    const pathItem = resolveLocalRef(doc, rawPathItem, { maxDepth: maxRefDepth, warnings });
    if (!isRecord(pathItem)) continue;

    const pathParamsRaw = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];
    const { path: normalizedPath, paramNameMap } = normalizeOpenApiPath(rawPath, warnings);

    for (const method of SUPPORTED_METHODS) {
      const lowerMethod = method.toLowerCase();
      const rawOp = pathItem[lowerMethod];
      if (!isRecord(rawOp)) continue;

      requestCount += 1;

      const summary = typeof rawOp.summary === 'string' ? rawOp.summary.trim() : '';
      const operationId = typeof rawOp.operationId === 'string' ? rawOp.operationId.trim() : '';
      const requestName = summary || operationId || `${method} ${rawPath}`;

      const rawDesc = typeof rawOp.description === 'string' ? rawOp.description.trim() : '';
      const isDeprecated = rawOp.deprecated === true;
      const description = isDeprecated
        ? rawDesc
          ? `[Deprecated]\n\n${rawDesc}`
          : '[Deprecated]'
        : rawDesc || undefined;

      // Merge path-level and operation-level parameters (operation overrides path-level by `in:name`).
      const mergedParams = new Map<string, Record<string, unknown>>();
      const opParamsRaw = Array.isArray(rawOp.parameters) ? rawOp.parameters : [];
      for (const rawParam of [...pathParamsRaw, ...opParamsRaw]) {
        const param = resolveLocalRef(doc, rawParam, { maxDepth: maxRefDepth, warnings });
        if (!isRecord(param) || typeof param.name !== 'string' || typeof param.in !== 'string') continue;
        mergedParams.set(`${param.in.toLowerCase()}:${param.name}`, param);
      }

      const queryParams: KeyValuePair[] = [];
      const headers: KeyValuePair[] = [];
      const pathVariables: KeyValuePair[] = [];
      const cookiePairs: string[] = [];
      let swaggerBodyParam: Record<string, unknown> | null = null;
      const swaggerFormParams: Record<string, unknown>[] = [];

      for (const param of mergedParams.values()) {
        const location = String(param.in).toLowerCase();
        const paramName = String(param.name);
        const paramDesc = typeof param.description === 'string' && param.description.trim()
          ? param.description.trim()
          : undefined;
        const required = Boolean(param.required);

        if (location === 'path') {
          const normalizedKey = paramNameMap.get(paramName) ?? paramName;
          pathVariables.push({
            id: idGen(),
            key: normalizedKey,
            value: extractParamValue(doc, param),
            enabled: true,
            description: paramDesc,
          });
        } else if (location === 'query') {
          queryParams.push({
            id: idGen(),
            key: paramName,
            value: extractParamValue(doc, param),
            enabled: required,
            description: paramDesc,
          });
        } else if (location === 'header') {
          headers.push({
            id: idGen(),
            key: paramName,
            value: extractParamValue(doc, param),
            enabled: required,
            description: paramDesc,
          });
        } else if (location === 'cookie') {
          const val = extractParamValue(doc, param);
          if (required || val) {
            cookiePairs.push(`${paramName}=${val}`);
          }
        } else if (location === 'body' && version === 'swagger-2.0') {
          swaggerBodyParam = param;
        } else if (location === 'formdata' && version === 'swagger-2.0') {
          swaggerFormParams.push(param);
        }
      }

      if (cookiePairs.length > 0 && !hasHeader(headers, 'Cookie')) {
        headers.push({
          id: idGen(),
          key: 'Cookie',
          value: cookiePairs.join('; '),
          enabled: true,
        });
      }

      // Ensure every `:pathVar` in the URL has a matching entry in `pathVariables`.
      for (const normalizedKey of paramNameMap.values()) {
        if (!pathVariables.some((pv) => pv.key === normalizedKey)) {
          pathVariables.push({
            id: idGen(),
            key: normalizedKey,
            value: '',
            enabled: true,
          });
        }
      }

      const opConsumes = Array.isArray(rawOp.consumes)
        ? rawOp.consumes.filter((c): c is string => typeof c === 'string')
        : rootConsumes;
      const opProduces = Array.isArray(rawOp.produces)
        ? rawOp.produces.filter((p): p is string => typeof p === 'string')
        : rootProduces;

      const builtBody = version === 'swagger-2.0'
        ? buildSwagger2RequestBody(doc, swaggerBodyParam, swaggerFormParams, opConsumes, idGen, maxSchemaDepth, maxRefDepth, warnings)
        : buildOpenApi3RequestBody(doc, rawOp.requestBody, idGen, maxSchemaDepth, maxRefDepth, warnings);

      if (builtBody.defaultContentType && !hasHeader(headers, 'Content-Type')) {
        headers.push({
          id: idGen(),
          key: 'Content-Type',
          value: builtBody.defaultContentType,
          enabled: true,
        });
      }

      const opAuth = resolveSecurityRequirement(doc, version, rawOp.security, true, warnings);
      const urlPath = normalizedPath.startsWith('/') ? normalizedPath : `/${normalizedPath}`;
      const requestUrl = `{{baseUrl}}${urlPath}`;

      const apiRequest: ApiRequest = {
        id: idGen(),
        name: requestName,
        description,
        method,
        url: requestUrl,
        params: queryParams,
        ...(pathVariables.length > 0 ? { pathVariables } : {}),
        headers,
        auth: opAuth,
        bodyType: builtBody.bodyType,
        ...(builtBody.rawType ? { rawType: builtBody.rawType } : {}),
        bodyContent: builtBody.bodyContent,
        ...(builtBody.bodyFormData ? { bodyFormData: builtBody.bodyFormData } : {}),
        ...(builtBody.bodyUrlEncoded ? { bodyUrlEncoded: builtBody.bodyUrlEncoded } : {}),
        createdAt: nowMs,
        updatedAt: nowMs,
      };

      const {
        examples,
        skippedCount: opSkipped,
        skippedReasons: opReasons,
      } = extractExplicitResponseExamples(doc, version, rawOp.responses, opProduces, idGen, warnings);

      if (opSkipped > 0) {
        skippedExamplesCount += opSkipped;
        for (const r of opReasons) {
          if (skippedExampleReasons.size < 5) skippedExampleReasons.add(r);
        }
      }

      const item: CollectionItem = {
        id: idGen(),
        name: requestName,
        description,
        type: 'request',
        request: apiRequest,
        ...(examples.length > 0 ? { examples, examplesLoaded: true, exampleCount: examples.length } : {}),
        createdAt: nowMs,
        updatedAt: nowMs,
      };

      const tags = Array.isArray(rawOp.tags)
        ? rawOp.tags.filter((t): t is string => typeof t === 'string' && t.trim() !== '')
        : [];
      if (tags.length > 0) {
        ensureFolder(tags[0]).items!.push(item);
      } else {
        rootItems.push(item);
      }
    }
  }

  // Only include folders that actually contain imported requests.
  const populatedFolders = folderOrder.filter((folder) => (folder.items?.length ?? 0) > 0);
  const collection: Collection = {
    id: idGen(),
    name: collectionName,
    description: collectionDescription,
    variables: collectionVariables,
    ...(rootAuth.type !== 'none' ? { auth: rootAuth } : {}),
    items: [...populatedFolders, ...rootItems],
    createdAt: nowMs,
    updatedAt: nowMs,
  };

  return {
    specVersion: version,
    collection,
    environments,
    requestCount,
    warnings: Array.from(warnings),
    skippedExamplesCount,
    skippedExamplesReasons: Array.from(skippedExampleReasons),
  };
}

/**
 * Parses raw JSON or YAML Swagger 2.0 / OpenAPI 3.x text into an `OpenApiImportResult`.
 * Throws a descriptive error if the text is not a valid Swagger/OpenAPI specification.
 *
 * @param content Raw JSON or YAML specification content.
 * @param options Optional filename, ID generator, clock, and depth limits.
 * @return Normalized import result.
 */
export function importOpenApiSpec(
  content: string,
  options: OpenApiImportOptions = {}
): OpenApiImportResult {
  const detection = detectOpenApiSpec(content, options.filename);
  if (!detection.isOpenApi || !detection.version || !detection.document) {
    throw new Error('Invalid or unsupported Swagger / OpenAPI specification. Expected Swagger 2.0 or OpenAPI 3.0 / 3.1 (JSON or YAML).');
  }
  return convertOpenApiDocument(detection.document, detection.version, options);
}

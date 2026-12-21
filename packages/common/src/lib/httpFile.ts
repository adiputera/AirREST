import type {
  AuthConfig,
  BodyType,
  Collection,
  CollectionItem,
  EnvironmentVariable,
  FormDataItem,
  HttpMethod,
  KeyValuePair,
  RawType,
} from '../types/api';
import {
  decodeBasicCredentials,
  normalizeCollectionAuth,
  resolveBodyContentTypeHeader,
  resolveEffectiveAuthHeader,
  resolveEffectiveAuthQueryParam,
  withEffectiveAuth,
} from './authHeaders';
import {
  REDACTED_PLACEHOLDER,
  detectInlineSecretPatterns,
  isSensitiveVariableKey,
  redactAuthConfig,
  redactExportUrlSecrets,
  redactHeaderValue,
} from './secretRedaction';
import { parsePathVariablesFromUrl, parseQueryParamsFromUrl } from './urlParams';

const MAX_HTTP_FILE_REQUESTS = 5000;
const MAX_HTTP_FOLDER_DEPTH = 32;
const MAX_HTTP_DESCRIPTION_BYTES = 64 * 1024;

const HTTP_METHODS: readonly HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const REQUEST_LINE_REGEX = /^(?:(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+)?(\S+?)(?:\s+HTTP\/\d+(?:\.\d+)?)?\s*$/i;
const VAR_DECL_REGEX = /^\s*@([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/;
const COMMENT_VAR_DECL_REGEX = /^\s*(?:#|\/\/)\s*@([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/;
const HEADER_LINE_REGEX = /^([!#$%&'*+\-.^_`|~0-9A-Za-z]+)\s*:\s*(.*)$/;
const QUERY_CONT_REGEX = /^\s*[?&]([^=\s]+)(?:=(.*))?$/;
const BOUNDARY_VALUE_REGEX = /boundary=(?:"([^"]+)"|([^;\s]+))/i;

export interface HttpFileParseOptions {
  filename?: string;
  collectionName?: string;
  generateId?: () => string;
  now?: () => number;
}

export interface HttpFileParseResult {
  collection: Collection;
  requestCount: number;
  variableCount: number;
  warnings: string[];
}

export interface HttpFileExportOptions {
  includeVariables?: boolean;
  includeFolders?: boolean;
  includeDescriptions?: boolean;
  folderPathPrefix?: string;
  redactSecrets?: boolean;
}

function defaultGenerateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function deriveCollectionNameFromFilename(filename?: string): string {
  const raw = String(filename || '').trim();
  if (!raw || raw === 'pasted.http') return 'Imported HTTP Collection';
  const base = raw.split(/[/\\]/).pop() || raw;
  const stripped = base.replace(/\.(http|rest)$/i, '').trim();
  return stripped || 'Imported HTTP Collection';
}

function truncateUtf8(str: string, maxBytes: number): string {
  if (!str) return '';
  if (typeof TextEncoder === 'undefined') {
    return str.slice(0, maxBytes);
  }
  const encoder = new TextEncoder();
  if (encoder.encode(str).byteLength <= maxBytes) return str;
  let end = str.length;
  while (end > 0 && encoder.encode(str.slice(0, end)).byteLength > maxBytes) {
    end = Math.floor(end * 0.9);
  }
  return str.slice(0, end);
}

function normalizeDynamicVariables(
  text: string,
  normalizedTracker: Set<string>,
): string {
  if (!text || !text.includes('{{$')) return text;
  let out = text;
  if (out.includes('{{$uuid}}')) {
    out = out.replaceAll('{{$uuid}}', '{{$guid}}');
    normalizedTracker.add('Normalized JetBrains {{$uuid}} to {{$guid}}.');
  }
  if (/\{\{\$random\.integer(?:\([^)]*\))?\}\}/i.test(out)) {
    out = out.replace(/\{\{\$random\.integer(?:\([^)]*\))?\}\}/gi, '{{$randomInt}}');
    normalizedTracker.add('Normalized JetBrains {{$random.integer}} to {{$randomInt}}.');
  }
  return out;
}

function isRequestLineCandidate(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//') || trimmed.startsWith('@')) {
    return false;
  }
  const match = REQUEST_LINE_REGEX.exec(trimmed);
  if (!match) return false;
  const methodPart = match[1];
  const urlPart = match[2];
  if (methodPart) {
    return HTTP_METHODS.includes(methodPart.toUpperCase() as HttpMethod) &&
      (/^(https?:\/\/|wss?:\/\/|\{\{[^}]+\}\}|\/)/i.test(urlPart) || /^localhost(?::\d+)?(?:\/|$)/i.test(urlPart));
  }
  // Method omitted: require an explicit URL scheme or template root (avoid matching random lines)
  return /^(https?:\/\/|\{\{[^}]+\}\}\/?)/i.test(urlPart);
}

/**
 * Checks whether a File-like object has a `.http` or `.rest` filename extension.
 */
export function isHttpCandidateFile(file: { name?: string; type?: string } | null | undefined): boolean {
  if (!file) return false;
  const name = String(file.name || '').trim().toLowerCase();
  return name.endsWith('.http') || name.endsWith('.rest');
}

/**
 * Strictly inspects raw pasted text to determine whether it is `.http` / `.rest` format
 * without false-triggering on JSON, cURL commands, URLs, or normal prose.
 */
export function isStrictHttpFileText(rawText: string): boolean {
  if (typeof rawText !== 'string') return false;
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return false;
  if (cleaned.startsWith('{') || cleaned.startsWith('[') || /^curl\s+/i.test(cleaned)) {
    return false;
  }

  const lines = cleaned.replace(/\r\n?/g, '\n').split('\n');
  let hasSeparator = false;
  let hasVarDecl = false;
  let requestLineCount = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^###(?:\s|$)/.test(trimmed)) {
      hasSeparator = true;
      continue;
    }
    if (VAR_DECL_REGEX.test(line)) {
      hasVarDecl = true;
      continue;
    }
    if (isRequestLineCandidate(line)) {
      requestLineCount += 1;
    }
  }

  if (requestLineCount === 0) return false;
  if (hasSeparator || hasVarDecl) return true;

  // For single-request snippet without ### or @var: require explicit HTTP method on the first non-comment line
  const firstMeaningful = lines.find((l) => {
    const t = l.trim();
    return t !== '' && !t.startsWith('#') && !t.startsWith('//');
  });
  if (!firstMeaningful) return false;
  const match = REQUEST_LINE_REGEX.exec(firstMeaningful.trim());
  return Boolean(match && match[1]);
}

/**
 * Returns true if the `.http` text represents a standalone single-request snippet
 * (no `###` multi-request delimiters and no `@variable = value` declarations).
 */
export function isSingleHttpRequestSnippet(rawText: string): boolean {
  if (!isStrictHttpFileText(rawText)) return false;
  const lines = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  let reqCount = 0;
  for (const line of lines) {
    if (/^\s*###(?:\s|$)/.test(line) || VAR_DECL_REGEX.test(line)) {
      return false;
    }
    if (isRequestLineCandidate(line)) {
      reqCount += 1;
      if (reqCount > 1) return false;
    }
  }
  return reqCount === 1;
}

function parseUrlEncodedBody(bodyText: string, genId: () => string): KeyValuePair[] {
  const trimmed = bodyText.trim();
  if (!trimmed) return [];
  const flattened = trimmed
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('&')
    .replace(/&&+/g, '&');
  return flattened
    .split('&')
    .filter((segment) => segment !== '')
    .map((segment) => {
      const eqIdx = segment.indexOf('=');
      if (eqIdx < 0) {
        return { id: genId(), key: safeDecodeFormPart(segment), value: '', enabled: true };
      }
      const rawKey = segment.slice(0, eqIdx);
      const rawVal = segment.slice(eqIdx + 1);
      return {
        id: genId(),
        key: safeDecodeFormPart(rawKey),
        value: safeDecodeFormPart(rawVal),
        enabled: true,
      };
    });
}

function safeDecodeFormPart(raw: string): string {
  // Keep {{template}} tokens verbatim while decoding percent-escaped ASCII characters
  if (raw.includes('{{')) return raw.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' '));
  } catch {
    return raw;
  }
}

function extractFilenameFromFileRef(refText: string): string {
  const cleaned = refText.trim().replace(/^["']|["']$/g, '');
  const parts = cleaned.split(/[/\\]/);
  return parts[parts.length - 1] || 'attachment.bin';
}

function parseMultipartFormData(
  bodyText: string,
  contentTypeHeader: string,
  genId: () => string,
  warnings: Set<string>,
): FormDataItem[] {
  const boundaryMatch = BOUNDARY_VALUE_REGEX.exec(contentTypeHeader);
  let boundary = boundaryMatch ? (boundaryMatch[1] || boundaryMatch[2] || '').trim() : '';

  if (!boundary) {
    const firstPartLine = bodyText.split('\n').find((l) => l.trim().startsWith('--'));
    if (firstPartLine) {
      boundary = firstPartLine.trim().slice(2).replace(/--$/, '').trim();
    }
  }

  if (!boundary) return [];

  const delimiter = `--${boundary}`;
  const rawParts = bodyText.split(delimiter);
  const items: FormDataItem[] = [];

  for (const part of rawParts) {
    const trimmed = part.trim();
    if (!trimmed || trimmed === '--') continue;

    const splitIdx = part.search(/\r?\n\r?\n/);
    const headerBlock = splitIdx >= 0 ? part.slice(0, splitIdx) : part;
    const contentBlock = splitIdx >= 0 ? part.slice(splitIdx).replace(/^\r?\n\r?\n/, '').replace(/\r?\n$/, '') : '';

    const dispLine = headerBlock
      .split(/\r?\n/)
      .find((l) => /^content-disposition\s*:/i.test(l.trim()));
    if (!dispLine) continue;

    const nameMatch = /\bname="([^"]*)"/i.exec(dispLine);
    const key = nameMatch ? nameMatch[1] : '';
    const filenameMatch = /\bfilename="([^"]*)"/i.exec(dispLine);

    if (filenameMatch) {
      const fileRefMatch = /^\s*<\s+(.+)$/.exec(contentBlock.trim());
      const resolvedName = fileRefMatch
        ? extractFilenameFromFileRef(fileRefMatch[1])
        : extractFilenameFromFileRef(filenameMatch[1]);
      items.push({
        id: genId(),
        key,
        type: 'file',
        value: resolvedName,
        fileName: resolvedName,
        needsReselection: true,
        enabled: true,
      });
      warnings.add(`Multipart file field "${key || resolvedName}" requires manual file re-selection.`);
    } else if (/^\s*<\s+(.+)$/.test(contentBlock.trim())) {
      const refFile = extractFilenameFromFileRef(contentBlock.trim().replace(/^<\s+/, ''));
      items.push({
        id: genId(),
        key,
        type: 'file',
        value: refFile,
        fileName: refFile,
        needsReselection: true,
        enabled: true,
      });
      warnings.add(`Multipart file field "${key || refFile}" requires manual file re-selection.`);
    } else {
      items.push({
        id: genId(),
        key,
        type: 'text',
        value: contentBlock,
        enabled: true,
      });
    }
  }

  return items;
}

function parseGraphQLBody(bodyText: string): { query: string; variables: string } {
  const trimmed = bodyText.trim();
  if (!trimmed) return { query: '', variables: '' };

  // JSON GraphQL format: { "query": "...", "variables": { ... } }
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { query?: unknown; variables?: unknown };
      if (parsed && typeof parsed === 'object' && typeof parsed.query === 'string') {
        const varsStr =
          parsed.variables && typeof parsed.variables === 'object'
            ? JSON.stringify(parsed.variables, null, 2)
            : typeof parsed.variables === 'string'
              ? parsed.variables
              : '';
        return { query: parsed.query, variables: varsStr };
      }
    } catch {
      // fall through to blank-line GraphQL block syntax
    }
  }

  // VS Code REST Client X-REQUEST-TYPE: GraphQL separates query and trailing JSON variables by a blank line
  const parts = trimmed.split(/\n\s*\n/);
  if (parts.length >= 2) {
    const lastPart = parts[parts.length - 1].trim();
    if (lastPart.startsWith('{') && lastPart.endsWith('}')) {
      return {
        query: parts.slice(0, -1).join('\n\n').trim(),
        variables: lastPart,
      };
    }
  }

  return { query: trimmed, variables: '' };
}

function extractInlineScriptBlocks(
  lines: string[],
  startIndex: number,
  warnings: Set<string>,
): { preScript: string; postScript: string; bodyLines: string[] } {
  const bodyLines: string[] = [];
  const preScripts: string[] = [];
  const postScripts: string[] = [];

  let i = startIndex;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    const preOpen = /^<\s+\{%(.*)$/.exec(trimmed);
    const postOpen = /^>\s+\{%(.*)$/.exec(trimmed);

    if (preOpen || postOpen) {
      const isPre = Boolean(preOpen);
      const inlineRest = (preOpen ? preOpen[1] : postOpen![1]) || '';
      const closeInSameLine = inlineRest.indexOf('%}');
      let scriptContent: string;
      if (closeInSameLine >= 0) {
        scriptContent = inlineRest.slice(0, closeInSameLine).trim();
      } else {
        const collected: string[] = [];
        if (inlineRest.trim()) collected.push(inlineRest);
        i += 1;
        while (i < lines.length) {
          const inner = lines[i];
          const closeIdx = inner.indexOf('%}');
          if (closeIdx >= 0) {
            const beforeClose = inner.slice(0, closeIdx);
            if (beforeClose.trim()) collected.push(beforeClose);
            break;
          }
          collected.push(inner);
          i += 1;
        }
        scriptContent = collected.join('\n').trim();
      }
      if (scriptContent) {
        if (/\bclient\.(global|test|assert|log)\b/.test(scriptContent)) {
          warnings.add('Imported script uses JetBrains client.* API; review or adapt to pm.* syntax before running.');
        }
        if (isPre) preScripts.push(scriptContent);
        else postScripts.push(scriptContent);
      }
      i += 1;
      continue;
    }

    if (/^>\s+\S/.test(trimmed) && !/^>>!?\s/.test(trimmed)) {
      warnings.add(`External response handler "${trimmed.slice(1).trim()}" cannot be read automatically from disk and was skipped.`);
      i += 1;
      continue;
    }

    if (/^>>!?\s+\S/.test(trimmed)) {
      warnings.add(`Response file redirect "${trimmed}" was ignored.`);
      i += 1;
      continue;
    }

    bodyLines.push(line);
    i += 1;
  }

  return {
    preScript: preScripts.join('\n\n'),
    postScript: postScripts.join('\n\n'),
    bodyLines,
  };
}

function parseSingleRequestBlock(
  blockLines: string[],
  defaultTitle: string,
  varEntries: Map<string, EnvironmentVariable>,
  genId: () => string,
  nowMs: number,
  warnings: Set<string>,
): { request: CollectionItem['request']; folderPath: string; itemDescription: string } | null {
  let explicitName = '';
  let folderPath = '';
  const commentLines: string[] = [];

  let cursor = 0;
  // Consume preamble: comments, directives, and @var declarations before the request line
  while (cursor < blockLines.length) {
    const line = blockLines[cursor];
    const trimmed = line.trim();

    if (trimmed === '') {
      cursor += 1;
      continue;
    }

    const nameMatch = /^(?:#|\/\/)\s*@name\s+(.+)$/i.exec(trimmed);
    if (nameMatch) {
      explicitName = nameMatch[1].trim();
      cursor += 1;
      continue;
    }

    const folderMatch = /^(?:#|\/\/)\s*@folder\s+(.+)$/i.exec(trimmed);
    if (folderMatch) {
      folderPath = folderMatch[1].trim();
      cursor += 1;
      continue;
    }

    if (/^(?:#|\/\/)\s*@(no-redirect|no-cookie-jar|no-log|timeout|note|collection)\b/i.test(trimmed)) {
      cursor += 1;
      continue;
    }

    const varMatch = VAR_DECL_REGEX.exec(line);
    if (varMatch) {
      const key = varMatch[1].trim();
      const rawVal = varMatch[2].trim();
      if (key) {
        const existing = varEntries.get(key);
        varEntries.set(key, {
          id: existing?.id || genId(),
          key,
          value: rawVal,
          initialValue: rawVal,
          currentValue: rawVal,
          enabled: true,
        });
      }
      cursor += 1;
      continue;
    }

    const commentVarMatch = COMMENT_VAR_DECL_REGEX.exec(line);
    if (commentVarMatch && commentVarMatch[1]) {
      const key = commentVarMatch[1].trim();
      const rawVal = commentVarMatch[2].trim();
      if (!varEntries.has(key)) {
        varEntries.set(key, {
          id: genId(),
          key,
          value: rawVal,
          initialValue: rawVal,
          currentValue: rawVal,
          enabled: false,
        });
      }
      cursor += 1;
      continue;
    }

    if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
      const cleanedComment = trimmed.replace(/^(?:#+|\/\/)\s?/, '');
      commentLines.push(cleanedComment);
      cursor += 1;
      continue;
    }

    break;
  }

  // Extract inline pre-request script blocks placed before request line (< {% ... %})
  const preambleScripts: string[] = [];
  while (cursor < blockLines.length && /^<\s+\{%/.test(blockLines[cursor].trim())) {
    const res = extractInlineScriptBlocks([blockLines[cursor], ...blockLines.slice(cursor + 1, cursor + 1)], 0, warnings);
    if (res.preScript) preambleScripts.push(res.preScript);
    cursor += 1;
  }

  if (cursor >= blockLines.length) {
    return null;
  }

  // Locate request line
  while (cursor < blockLines.length && !isRequestLineCandidate(blockLines[cursor])) {
    const l = blockLines[cursor].trim();
    if (!l || l.startsWith('#') || l.startsWith('//')) {
      cursor += 1;
      continue;
    }
    break;
  }

  if (cursor >= blockLines.length || !isRequestLineCandidate(blockLines[cursor])) {
    return null;
  }

  const reqLineMatch = REQUEST_LINE_REGEX.exec(blockLines[cursor].trim());
  if (!reqLineMatch) return null;

  const method: HttpMethod = ((reqLineMatch[1] || 'GET').toUpperCase() as HttpMethod);
  let rawUrl = normalizeDynamicVariables(reqLineMatch[2].trim(), warnings);
  cursor += 1;

  // Check for JetBrains response-reference chained variables like {{login.response.body.token}}
  const checkChainedRef = (s: string) => {
    if (/\{\{[A-Za-z0-9_-]+\.(response|request)\./.test(s)) {
      warnings.add('Chained .http response variable syntax ({{name.response...}}) is not evaluated automatically; consider replacing with a Collection Variable and pm.collectionVariables.set().');
    }
  };
  checkChainedRef(rawUrl);

  // Consume multiline query continuations immediately following URL
  while (cursor < blockLines.length) {
    const contLine = blockLines[cursor];
    if (contLine.trim() === '') break;
    if (/^\s*(?:#|\/\/)/.test(contLine)) {
      cursor += 1;
      continue;
    }
    const qMatch = QUERY_CONT_REGEX.exec(contLine);
    if (!qMatch) break;
    const keyPart = normalizeDynamicVariables(qMatch[1], warnings);
    const valPart = qMatch[2] !== undefined ? normalizeDynamicVariables(qMatch[2].trim(), warnings) : '';
    const pair = qMatch[2] !== undefined ? `${keyPart}=${valPart}` : keyPart;
    rawUrl += rawUrl.includes('?') ? `&${pair}` : `?${pair}`;
    checkChainedRef(pair);
    cursor += 1;
  }

  // Consume headers until blank line or script/body terminator
  const parsedHeaders: KeyValuePair[] = [];
  while (cursor < blockLines.length) {
    const line = blockLines[cursor];
    const trimmed = line.trim();
    if (trimmed === '') {
      cursor += 1;
      break;
    }
    if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
      cursor += 1;
      continue;
    }
    if (/^(?:<|>)\s+\{%/.test(trimmed) || /^<[@ ]/.test(trimmed)) {
      break;
    }
    const hMatch = HEADER_LINE_REGEX.exec(trimmed);
    if (hMatch) {
      const hKey = normalizeDynamicVariables(hMatch[1].trim(), warnings);
      const hVal = normalizeDynamicVariables(hMatch[2].trim(), warnings);
      checkChainedRef(hVal);
      parsedHeaders.push({
        id: genId(),
        key: hKey,
        value: hVal,
        enabled: true,
      });
      cursor += 1;
      continue;
    }
    // Non-header text immediately following without blank line: treat remainder as body
    break;
  }

  const remainingLines = blockLines.slice(cursor);
  const { preScript, postScript, bodyLines } = extractInlineScriptBlocks(remainingLines, 0, warnings);
  const rawBodyText = normalizeDynamicVariables(bodyLines.join('\n').trimEnd(), warnings);
  checkChainedRef(rawBodyText);

  // Determine AuthConfig from Authorization header
  let auth: AuthConfig = { type: 'none' };
  const effectiveHeaders: KeyValuePair[] = [];
  let contentTypeVal = '';
  let requestTypeHeaderVal = '';

  for (const h of parsedHeaders) {
    const lowerKey = h.key.toLowerCase();
    if (lowerKey === 'content-type') {
      contentTypeVal = h.value;
    }
    if (lowerKey === 'x-request-type') {
      requestTypeHeaderVal = h.value;
    }

    if (lowerKey === 'authorization' && auth.type === 'none') {
      const val = h.value.trim();
      if (/^bearer\s+/i.test(val)) {
        auth = { type: 'bearer', bearerToken: val.replace(/^bearer\s+/i, '').trim() };
        continue;
      }
      if (/^basic\s+/i.test(val)) {
        const rest = val.replace(/^basic\s+/i, '').trim();
        const spaceParts = rest.split(/\s+/);
        if (spaceParts.length >= 2) {
          auth = { type: 'basic', basicUsername: spaceParts[0], basicPassword: spaceParts.slice(1).join(' ') };
          continue;
        }
        if (!rest.includes('{{')) {
          const decoded = decodeBasicCredentials(rest);
          if (decoded) {
            auth = { type: 'basic', basicUsername: decoded.username, basicPassword: decoded.password };
            continue;
          }
        }
      }
    }

    effectiveHeaders.push(h);
  }

  // Classify and parse body
  let bodyType: BodyType = 'none';
  let rawType: RawType = 'text';
  let bodyContent = '';
  let graphqlQuery = '';
  let graphqlVariables = '';
  let bodyUrlEncoded: KeyValuePair[] | undefined;
  let bodyFormData: FormDataItem[] | undefined;
  let bodyBinaryFile: CollectionItem['request'] extends infer R
    ? R extends { bodyBinaryFile?: infer B }
      ? B
      : undefined
    : undefined;

  const trimmedBody = rawBodyText.trim();
  const binaryRefMatch = /^<@?\s+(.+)$/.exec(trimmedBody);
  const lowerCt = contentTypeVal.toLowerCase();

  if (binaryRefMatch && !trimmedBody.includes('\n')) {
    const fileName = extractFilenameFromFileRef(binaryRefMatch[1]);
    bodyType = 'binary';
    bodyBinaryFile = {
      name: fileName,
      size: 0,
      type: contentTypeVal || 'application/octet-stream',
      needsReselection: true,
    };
    warnings.add(`External body file reference "< ${binaryRefMatch[1].trim()}" requires manual file selection before sending.`);
  } else if (trimmedBody) {
    if (requestTypeHeaderVal.toLowerCase() === 'graphql' || lowerCt.includes('application/graphql')) {
      bodyType = 'graphql';
      const gql = parseGraphQLBody(rawBodyText);
      graphqlQuery = gql.query;
      graphqlVariables = gql.variables;
    } else if (lowerCt.includes('multipart/form-data')) {
      bodyType = 'form-data';
      bodyFormData = parseMultipartFormData(rawBodyText, contentTypeVal, genId, warnings);
    } else if (lowerCt.includes('application/x-www-form-urlencoded')) {
      bodyType = 'x-www-form-urlencoded';
      bodyUrlEncoded = parseUrlEncodedBody(rawBodyText, genId);
    } else if (lowerCt.includes('json') || ((trimmedBody.startsWith('{') || trimmedBody.startsWith('[')) && !lowerCt.includes('xml') && !lowerCt.includes('html'))) {
      bodyType = 'json';
      rawType = 'json';
      bodyContent = trimmedBody;
    } else if (lowerCt.includes('xml') || (trimmedBody.startsWith('<') && !trimmedBody.toLowerCase().startsWith('<!doctype html') && !trimmedBody.toLowerCase().startsWith('<html'))) {
      bodyType = 'xml';
      rawType = 'xml';
      bodyContent = trimmedBody;
    } else if (lowerCt.includes('html') || trimmedBody.toLowerCase().startsWith('<!doctype html') || trimmedBody.toLowerCase().startsWith('<html')) {
      bodyType = 'raw';
      rawType = 'html';
      bodyContent = trimmedBody;
    } else {
      bodyType = 'raw';
      rawType = 'text';
      bodyContent = trimmedBody;
    }
  }

  const finalHeaders =
    effectiveHeaders.length > 0
      ? effectiveHeaders
      : [{ id: genId(), key: '', value: '', enabled: true }];

  const params = parseQueryParamsFromUrl(rawUrl, []);
  const pathVariables = parsePathVariablesFromUrl(rawUrl, []);
  const reqId = genId();
  const reqName = explicitName || defaultTitle || `${method} ${rawUrl}`;
  const mergedPreScript = [...preambleScripts, preScript].filter(Boolean).join('\n\n');
  const description = truncateUtf8(commentLines.join('\n').trim(), MAX_HTTP_DESCRIPTION_BYTES);

  return {
    folderPath,
    itemDescription: description,
    request: {
      id: reqId,
      name: reqName,
      ...(description ? { description } : {}),
      method,
      url: rawUrl,
      params: params.length > 0 ? params : [{ id: genId(), key: '', value: '', enabled: true }],
      ...(pathVariables.length > 0 ? { pathVariables } : {}),
      headers: finalHeaders,
      auth,
      bodyType,
      rawType,
      bodyContent,
      ...(bodyType === 'graphql' ? { graphqlQuery, graphqlVariables } : {}),
      ...(bodyUrlEncoded ? { bodyUrlEncoded } : {}),
      ...(bodyFormData ? { bodyFormData } : {}),
      ...(bodyBinaryFile ? { bodyBinaryFile } : {}),
      ...(mergedPreScript ? { preRequestScript: mergedPreScript } : {}),
      ...(postScript ? { postResponseScript: postScript } : {}),
      createdAt: nowMs,
      updatedAt: nowMs,
    },
  };
}

function insertIntoFolderTree(
  rootItems: CollectionItem[],
  folderPath: string,
  requestItem: CollectionItem,
  genId: () => string,
): void {
  const segments = folderPath
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_HTTP_FOLDER_DEPTH);

  if (segments.length === 0) {
    rootItems.push(requestItem);
    return;
  }

  let currentList = rootItems;
  for (const segment of segments) {
    let folder = currentList.find(
      (item) => item.type === 'folder' && item.name.trim().toLowerCase() === segment.toLowerCase(),
    );
    if (!folder) {
      folder = {
        id: genId(),
        name: segment,
        type: 'folder',
        items: [],
      };
      currentList.push(folder);
    }
    if (!Array.isArray(folder.items)) {
      folder.items = [];
    }
    currentList = folder.items;
  }
  currentList.push(requestItem);
}

/**
 * Parses a `.http` or `.rest` document into an AirREST Collection (including Collection Variables and nested folders).
 */
export function parseHttpFile(
  content: string,
  options: HttpFileParseOptions = {},
): HttpFileParseResult {
  const genId = options.generateId || defaultGenerateId;
  const nowMs = (options.now || Date.now)();
  const cleaned = String(content || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!cleaned.trim()) {
    throw new Error('HTTP file is empty.');
  }

  const lines = cleaned.split('\n');
  const warnings = new Set<string>();
  const varEntries = new Map<string, EnvironmentVariable>();

  let collectionName = options.collectionName || deriveCollectionNameFromFilename(options.filename);
  const collectionDescLines: string[] = [];

  // Split blocks on `###` separator lines
  const blocks: Array<{ title: string; lines: string[]; isPreambleOnly?: boolean }> = [];
  let currentLines: string[] = [];
  let currentTitle = '';
  let sawFirstSeparator = false;

  for (const line of lines) {
    const sepMatch = /^###(.*)$/.exec(line.trim());
    if (sepMatch) {
      if (!sawFirstSeparator) {
        if (currentLines.length > 0) {
          blocks.push({ title: '', lines: currentLines, isPreambleOnly: !currentLines.some(isRequestLineCandidate) });
        }
        sawFirstSeparator = true;
      } else {
        blocks.push({ title: currentTitle, lines: currentLines });
      }
      currentTitle = sepMatch[1].trim();
      currentLines = [];
    } else {
      currentLines.push(line);
    }
  }
  if (currentLines.length > 0 || currentTitle) {
    blocks.push({
      title: currentTitle,
      lines: currentLines,
      isPreambleOnly: !sawFirstSeparator && !currentLines.some(isRequestLineCandidate),
    });
  }

  const rootItems: CollectionItem[] = [];
  let requestCount = 0;

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const block = blocks[bIdx];
    const hasRequestCandidate = block.lines.some(isRequestLineCandidate);

    if (block.isPreambleOnly || (!hasRequestCandidate && bIdx === 0 && blocks.length > 1)) {
      for (const line of block.lines) {
        const colNameMatch = /^(?:#|\/\/)\s*@collection\s+(.+)$/i.exec(line.trim());
        if (colNameMatch && !options.collectionName) {
          collectionName = colNameMatch[1].trim();
          continue;
        }
        const varMatch = VAR_DECL_REGEX.exec(line);
        if (varMatch && varMatch[1]) {
          const key = varMatch[1].trim();
          const val = varMatch[2].trim();
          varEntries.set(key, {
            id: genId(),
            key,
            value: val,
            initialValue: val,
            currentValue: val,
            enabled: true,
          });
          continue;
        }
        const commentVarMatch = COMMENT_VAR_DECL_REGEX.exec(line);
        if (commentVarMatch && commentVarMatch[1]) {
          const key = commentVarMatch[1].trim();
          const val = commentVarMatch[2].trim();
          if (!varEntries.has(key)) {
            varEntries.set(key, {
              id: genId(),
              key,
              value: val,
              initialValue: val,
              currentValue: val,
              enabled: false,
            });
          }
          continue;
        }
        const t = line.trim();
        if (t.startsWith('#') || t.startsWith('//')) {
          collectionDescLines.push(t.replace(/^(?:#+|\/\/)\s?/, ''));
        }
      }
      continue;
    }

    // Also allow @collection directive inside any early block when no explicit name was given
    for (const line of block.lines) {
      const colNameMatch = /^(?:#|\/\/)\s*@collection\s+(.+)$/i.exec(line.trim());
      if (colNameMatch && !options.collectionName) {
        collectionName = colNameMatch[1].trim();
        break;
      }
    }

    const parsedBlock = parseSingleRequestBlock(
      block.lines,
      block.title || `Request ${requestCount + 1}`,
      varEntries,
      genId,
      nowMs,
      warnings,
    );

    if (!parsedBlock || !parsedBlock.request) {
      continue;
    }

    requestCount += 1;
    if (requestCount > MAX_HTTP_FILE_REQUESTS) {
      throw new Error(`HTTP file exceeds maximum allowed limit of ${MAX_HTTP_FILE_REQUESTS} requests.`);
    }

    const item: CollectionItem = {
      id: parsedBlock.request.id,
      name: parsedBlock.request.name,
      ...(parsedBlock.itemDescription ? { description: parsedBlock.itemDescription } : {}),
      type: 'request',
      request: parsedBlock.request,
    };

    if (parsedBlock.folderPath) {
      insertIntoFolderTree(rootItems, parsedBlock.folderPath, item, genId);
    } else {
      rootItems.push(item);
    }
  }

  if (requestCount === 0) {
    throw new Error('No valid HTTP requests found in file.');
  }

  const variables = Array.from(varEntries.values());
  const colDescription = truncateUtf8(collectionDescLines.join('\n').trim(), MAX_HTTP_DESCRIPTION_BYTES);

  return {
    collection: {
      id: genId(),
      name: collectionName,
      ...(colDescription ? { description: colDescription } : {}),
      items: rootItems,
      ...(variables.length > 0 ? { variables } : {}),
      createdAt: nowMs,
      updatedAt: nowMs,
    },
    requestCount,
    variableCount: variables.length,
    warnings: Array.from(warnings),
  };
}

function appendCommentLines(out: string[], text?: string, prefix = '# '): void {
  const cleaned = String(text || '').trim();
  if (!cleaned) return;
  for (const line of cleaned.replace(/\r\n?/g, '\n').split('\n')) {
    out.push(line.trim() ? `${prefix}${line}` : '#');
  }
}

function serializeRequestBlock(
  request: NonNullable<CollectionItem['request']>,
  options: {
    folderPath?: string;
    includeDescriptions: boolean;
    includeSeparator: boolean;
    redactSecrets?: boolean;
  },
): string {
  const redactSecrets = options.redactSecrets === true;
  const effectiveReqAuth = redactSecrets ? redactAuthConfig(request.auth) : request.auth;
  const lines: string[] = [];

  if (options.includeSeparator) {
    lines.push(`### ${request.name || 'Untitled Request'}`);
  }
  if (options.folderPath) {
    lines.push(`# @folder ${options.folderPath}`);
  }
  if (options.includeDescriptions && request.description?.trim()) {
    appendCommentLines(lines, request.description);
  }
  if (request.auth?.type === 'awsv4') {
    const cfg = request.auth.awsv4 || {};
    const region = String(cfg.region ?? '').trim() || 'auto';
    const service = String(cfg.service ?? '').trim() || 'auto';
    const loc = cfg.addAuthDataToQuery ? 'query' : 'header';
    lines.push(`# @auth awsv4 (region=${region}, service=${service}, in=${loc}) - signature computed at runtime`);
  } else if (request.auth?.type === 'jwt') {
    const cfg = request.auth.jwt || {};
    const alg = String(cfg.algorithm ?? '').trim() || 'HS256';
    const loc = cfg.addTokenTo === 'query' ? 'query' : 'header';
    lines.push(`# @auth jwt (alg=${alg}, in=${loc}) - token signed at runtime`);
  } else if (request.auth?.type === 'digest') {
    const cfg = request.auth.digest || {};
    const alg = String(cfg.algorithm ?? '').trim() || 'auto';
    const qop = String(cfg.qop ?? '').trim() || 'auto';
    lines.push(`# @auth digest (alg=${alg}, qop=${qop}) - challenge-response computed at runtime`);
  } else if (request.auth?.type === 'oauth1') {
    const cfg = request.auth.oauth1 || {};
    const method = String(cfg.signatureMethod ?? '').trim() || 'HMAC-SHA1';
    const loc = cfg.addParamsToHeader === false ? 'query/body' : 'header';
    lines.push(`# @auth oauth1 (method=${method}, in=${loc}) - signature computed at runtime`);
  } else if (request.auth?.type === 'hawk') {
    const cfg = request.auth.hawk || {};
    const alg = String(cfg.algorithm ?? '').trim() || 'sha256';
    lines.push(`# @auth hawk (alg=${alg}) - MAC computed at runtime`);
  } else if (request.auth?.type === 'edgegrid') {
    lines.push('# @auth edgegrid (EG1-HMAC-SHA256) - signature computed at runtime');
  } else if (request.auth?.type === 'asap') {
    const cfg = request.auth.asap || {};
    const alg = String(cfg.algorithm ?? '').trim() || 'RS256';
    lines.push(`# @auth asap (alg=${alg}) - JWT assertion signed at runtime`);
  } else if (request.auth?.type === 'ntlm') {
    lines.push('# @auth ntlm - NTLMSSP handshake handled by Desktop runtime');
  }

  let effectiveUrl = String(request.url || '').trim() || 'https://example.com';
  // Inject API key or manual/variable OAuth 2.0 query auth if present and not already appended
  const extraSensitiveQueryKeys: string[] = [];
  const authQueryParam = resolveEffectiveAuthQueryParam(effectiveReqAuth);
  if (authQueryParam) {
    extraSensitiveQueryKeys.push(authQueryParam.key);
    if (!effectiveUrl.includes(`${authQueryParam.key}=`)) {
      effectiveUrl += (effectiveUrl.includes('?') ? '&' : '?') + `${authQueryParam.key}=${authQueryParam.value}`;
    }
  }
  if (redactSecrets) {
    effectiveUrl = redactExportUrlSecrets(effectiveUrl, extraSensitiveQueryKeys);
  }

  lines.push(`${(request.method || 'GET').toUpperCase()} ${effectiveUrl}`);

  const emittedHeaders = new Set<string>();
  const addHeaderLine = (key: string, val: string) => {
    lines.push(`${key}: ${val}`);
    emittedHeaders.add(key.toLowerCase());
  };

  // Auth header (resolved safely preserving {{variables}})
  const authHeader = resolveEffectiveAuthHeader(effectiveReqAuth);
  if (authHeader) {
    const val = redactSecrets
      ? redactHeaderValue(authHeader.key, authHeader.value, [authHeader.key])
      : authHeader.value;
    addHeaderLine(authHeader.key, val);
  }

  // Manual enabled headers (skipping duplicates colliding with Auth header)
  for (const h of request.headers || []) {
    if (!h || h.enabled === false) continue;
    const k = String(h.key || '').trim();
    if (!k) continue;
    if (emittedHeaders.has(k.toLowerCase())) continue;
    const rawVal = String(h.value ?? '');
    addHeaderLine(k, redactSecrets ? redactHeaderValue(k, rawVal) : rawVal);
  }

  // GraphQL directive header & default Content-Type when omitted
  if (request.bodyType === 'graphql' && !emittedHeaders.has('x-request-type')) {
    addHeaderLine('X-REQUEST-TYPE', 'GraphQL');
  }

  const boundary = '----AirRESTFormBoundary';
  const defaultContentType = resolveBodyContentTypeHeader(request);
  if (defaultContentType) {
    if (request.bodyType === 'form-data') {
      if (!emittedHeaders.has('content-type')) {
        addHeaderLine('Content-Type', `multipart/form-data; boundary=${boundary}`);
      }
    } else if (!emittedHeaders.has('content-type')) {
      addHeaderLine(defaultContentType.key, defaultContentType.value);
    }
  }

  if (request.preRequestScript?.trim()) {
    lines.push('< {%');
    lines.push(request.preRequestScript.trim());
    lines.push('%}');
  }

  // Body emission
  if (request.bodyType === 'binary' && request.bodyBinaryFile?.name) {
    lines.push('');
    lines.push(`< ./${request.bodyBinaryFile.name}`);
  } else if (request.bodyType === 'graphql') {
    const query = (request.graphqlQuery || request.bodyContent || '').trim();
    const vars = (request.graphqlVariables || '').trim();
    if (query || vars) {
      lines.push('');
      if (query) lines.push(query);
      if (vars) {
        lines.push('');
        lines.push(vars);
      }
    }
  } else if (request.bodyType === 'x-www-form-urlencoded') {
    const enabledRows = (request.bodyUrlEncoded || []).filter((r) => r && r.enabled !== false && r.key.trim());
    if (enabledRows.length > 0) {
      lines.push('');
      lines.push(enabledRows.map((r) => `${r.key.trim()}=${r.value ?? ''}`).join('&'));
    }
  } else if (request.bodyType === 'form-data') {
    const enabledFields = (request.bodyFormData || []).filter((f) => f && f.enabled !== false && f.key.trim());
    if (enabledFields.length > 0) {
      lines.push('');
      for (const field of enabledFields) {
        lines.push(`--${boundary}`);
        if (field.type === 'file') {
          const fname = field.fileName || field.value || 'attachment.bin';
          lines.push(`Content-Disposition: form-data; name="${field.key.trim()}"; filename="${fname}"`);
          lines.push('Content-Type: application/octet-stream');
          lines.push('');
          lines.push(`< ./${fname}`);
        } else {
          lines.push(`Content-Disposition: form-data; name="${field.key.trim()}"`);
          lines.push('');
          lines.push(String(field.value ?? ''));
        }
      }
      lines.push(`--${boundary}--`);
    }
  } else if (request.bodyType !== 'none' && request.bodyContent?.trim()) {
    lines.push('');
    lines.push(request.bodyContent.trimEnd());
  }

  if (request.postResponseScript?.trim()) {
    lines.push('');
    lines.push('> {%');
    lines.push(request.postResponseScript.trim());
    lines.push('%}');
  }

  return lines.join('\n');
}

function resolveChildAuthForExport(
  childAuth: AuthConfig | undefined,
  inheritedAuth: AuthConfig,
): AuthConfig {
  if (!childAuth || childAuth.type === 'inherit') {
    return inheritedAuth;
  }
  return normalizeCollectionAuth(childAuth);
}

function collectExportBlocksFromItems(
  items: readonly CollectionItem[],
  parentFolderPath: string,
  includeFolders: boolean,
  includeDescriptions: boolean,
  blocksOut: string[],
  inheritedAuth: AuthConfig = { type: 'none' },
  redactSecrets: boolean = false,
): void {
  for (const item of items) {
    if (!item) continue;
    if (item.type === 'folder') {
      const nextPath = parentFolderPath ? `${parentFolderPath} / ${item.name}` : item.name;
      const folderEffectiveAuth = resolveChildAuthForExport(item.auth, inheritedAuth);
      collectExportBlocksFromItems(
        item.items || [],
        nextPath,
        includeFolders,
        includeDescriptions,
        blocksOut,
        folderEffectiveAuth,
        redactSecrets,
      );
    } else if (item.type === 'request' && item.request) {
      const effectiveAuth =
        item.request.auth?.type === 'inherit'
          ? inheritedAuth
          : normalizeCollectionAuth(item.request.auth);
      blocksOut.push(
        serializeRequestBlock(withEffectiveAuth(item.request, effectiveAuth), {
          folderPath: includeFolders && parentFolderPath ? parentFolderPath : undefined,
          includeDescriptions,
          includeSeparator: true,
          redactSecrets,
        }),
      );
    }
  }
}

/**
 * Exports an entire Collection to `.http` / `.rest` format.
 * Only exports shared `Initial Value` for collection variables; never exports local `Current Value`.
 */
export function exportCollectionAsHttp(
  collection: Collection,
  options: HttpFileExportOptions = {},
): string {
  const includeVariables = options.includeVariables !== false;
  const includeFolders = options.includeFolders !== false;
  const includeDescriptions = options.includeDescriptions !== false;
  const redactSecrets = options.redactSecrets === true;

  const preamble: string[] = [];
  if (collection.name?.trim()) {
    preamble.push(`# @collection ${collection.name.trim()}`);
  }
  if (includeDescriptions && collection.description?.trim()) {
    appendCommentLines(preamble, collection.description);
  }

  if (includeVariables && Array.isArray(collection.variables) && collection.variables.length > 0) {
    const varLines: string[] = [];
    for (const v of collection.variables) {
      if (!v) continue;
      const key = String(v.key ?? '').trim();
      if (!key) continue;
      // SECURITY INVARIANT: Export only Initial Value, NEVER Current Value
      let initVal = String(v.initialValue ?? v.value ?? '');
      if (redactSecrets && initVal && (isSensitiveVariableKey(key) || detectInlineSecretPatterns(initVal))) {
        initVal = REDACTED_PLACEHOLDER;
      }
      if (v.enabled === false) {
        varLines.push(`# @${key} = ${initVal}`);
      } else {
        varLines.push(`@${key} = ${initVal}`);
      }
    }
    if (varLines.length > 0) {
      if (preamble.length > 0) preamble.push('');
      preamble.push(...varLines);
    }
  }

  const requestBlocks: string[] = [];
  const rootAuth = normalizeCollectionAuth(collection.auth);
  collectExportBlocksFromItems(
    collection.items || [],
    options.folderPathPrefix || '',
    includeFolders,
    includeDescriptions,
    requestBlocks,
    rootAuth,
    redactSecrets,
  );

  const sections: string[] = [];
  if (preamble.length > 0) sections.push(preamble.join('\n'));
  sections.push(...requestBlocks);
  return `${sections.join('\n\n')}\n`;
}

/**
 * Exports a single Folder subtree (and optional parent Collection Variables/Auth) to `.http` / `.rest` format.
 */
export function exportFolderAsHttp(
  folder: CollectionItem,
  options: HttpFileExportOptions & {
    collectionVariables?: readonly EnvironmentVariable[];
    inheritedAuth?: AuthConfig;
  } = {},
): string {
  const effectiveFolderAuth = resolveChildAuthForExport(
    folder.auth,
    normalizeCollectionAuth(options.inheritedAuth),
  );
  const wrappedCollection: Collection = {
    id: folder.id,
    name: folder.name,
    description: folder.description,
    auth: effectiveFolderAuth,
    items: folder.items || [],
    variables: options.collectionVariables ? [...options.collectionVariables] : undefined,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  return exportCollectionAsHttp(wrappedCollection, options);
}

/**
 * Exports a single ApiRequest as a clean `.http` / `.rest` request block.
 */
export function exportRequestAsHttp(
  request: NonNullable<CollectionItem['request']>,
  options: { includeDescriptions?: boolean; includeSeparator?: boolean; inheritedAuth?: AuthConfig; redactSecrets?: boolean } = {},
): string {
  const effectiveAuth =
    request.auth?.type === 'inherit'
      ? normalizeCollectionAuth(options.inheritedAuth)
      : normalizeCollectionAuth(request.auth);
  return `${serializeRequestBlock(withEffectiveAuth(request, effectiveAuth), {
    includeDescriptions: options.includeDescriptions !== false,
    includeSeparator: options.includeSeparator === true,
    redactSecrets: options.redactSecrets === true,
  })}\n`;
}

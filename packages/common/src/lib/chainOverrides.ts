import type {
  ApiRequest,
  ChainStepDefinition,
  ChainStepOverride,
  Collection,
  KeyValuePair,
} from '../types/api';
import { flattenCollectionRequests } from './requestDiff';
import { normalizeItemAuth, resolveEffectiveRequestAuth, withEffectiveAuth } from './authHeaders';

export interface ResolvedChainStepRequest {
  found: boolean;
  request?: ApiRequest;
  liveName: string;
  livePath: string;
  missingReason?: string;
}

export function resolveLiveChainStepRequest(
  step: ChainStepDefinition,
  collections: Collection[],
  openDrafts?: ApiRequest[]
): ResolvedChainStepRequest {
  const primaryCol = step.collectionId
    ? (collections || []).find((c) => c.id === step.collectionId)
    : undefined;

  const searchCols: Collection[] = [];
  if (primaryCol && !primaryCol.isPartial) searchCols.push(primaryCol);
  for (const col of collections || []) {
    if (!col.isPartial && col.id !== primaryCol?.id) {
      searchCols.push(col);
    }
  }

  for (const col of searchCols) {
    const flat = flattenCollectionRequests(col.items || []);
    const match = flat.find((e) => e.id === step.itemId || e.request.id === step.itemId);
    if (match) {
      const resolvedAuth = resolveEffectiveRequestAuth(match.request, [col], col.id);
      return {
        found: true,
        request: withEffectiveAuth(match.request, resolvedAuth.effectiveAuth),
        liveName: match.name || step.fallbackName,
        livePath: `${col.name} / ${match.path}`,
      };
    }
  }

  // Support unsaved/open tab requests when launched from a standalone request tab
  if (!step.collectionId && openDrafts?.length) {
    const draft = openDrafts.find((d) => d.id === step.itemId);
    if (draft) {
      return {
        found: true,
        request: draft,
        liveName: draft.name?.trim() || step.fallbackName,
        livePath: draft.url?.trim() || step.fallbackPath,
      };
    }
  }

  if (primaryCol?.isPartial) {
    return {
      found: false,
      liveName: step.fallbackName,
      livePath: step.fallbackPath,
      missingReason: `Collection "${primaryCol.name}" is still loading or only partially cached.`,
    };
  }

  return {
    found: false,
    liveName: step.fallbackName,
    livePath: step.fallbackPath,
    missingReason: `Source request "${step.fallbackName}" was deleted or is no longer in this workspace.`,
  };
}

function mergeKeyValueOverrides(
  baseList: KeyValuePair[] | undefined,
  overrideList: KeyValuePair[],
  caseInsensitive: boolean
): KeyValuePair[] {
  const normalize = (k: string) => (caseInsensitive ? k.trim().toLowerCase() : k.trim());
  const overrideMap = new Map<string, KeyValuePair[]>();
  for (const item of overrideList) {
    const norm = normalize(item.key || '');
    if (!norm) continue;
    const arr = overrideMap.get(norm) || [];
    arr.push({ ...item });
    overrideMap.set(norm, arr);
  }

  const out: KeyValuePair[] = [];
  const consumed = new Set<string>();
  for (const baseItem of baseList || []) {
    const norm = normalize(baseItem.key || '');
    if (norm && overrideMap.has(norm)) {
      if (!consumed.has(norm)) {
        consumed.add(norm);
        out.push(...overrideMap.get(norm)!);
      }
      continue;
    }
    out.push({ ...baseItem });
  }

  for (const item of overrideList) {
    const norm = normalize(item.key || '');
    if (!norm || !consumed.has(norm)) {
      out.push({ ...item });
    }
  }

  return out;
}

export function hasActiveChainStepOverride(override?: ChainStepOverride): boolean {
  if (!override) return false;
  return Boolean(
    (override.url !== undefined && override.url.trim() !== '') ||
      (override.params && override.params.length > 0) ||
      (override.pathVariables && override.pathVariables.length > 0) ||
      (override.headers && override.headers.length > 0) ||
      override.auth !== undefined ||
      override.bodyType !== undefined ||
      override.bodyContent !== undefined ||
      override.graphqlQuery !== undefined ||
      override.graphqlVariables !== undefined ||
      (override.bodyUrlEncoded && override.bodyUrlEncoded.length > 0)
  );
}

/**
 * Returns a new ApiRequest with step-local overrides applied without mutating the source request.
 */
export function applyChainStepOverride(baseRequest: ApiRequest, override?: ChainStepOverride): ApiRequest {
  if (!override || !hasActiveChainStepOverride(override)) {
    return {
      ...baseRequest,
      params: (baseRequest.params || []).map((p) => ({ ...p })),
      pathVariables: (baseRequest.pathVariables || []).map((p) => ({ ...p })),
      headers: (baseRequest.headers || []).map((h) => ({ ...h })),
      auth: normalizeItemAuth(baseRequest.auth, 'none'),
      bodyUrlEncoded: baseRequest.bodyUrlEncoded?.map((u) => ({ ...u })),
      bodyFormData: baseRequest.bodyFormData?.map((f) => ({ ...f })),
    };
  }

  return {
    ...baseRequest,
    url: override.url !== undefined && override.url.trim() !== '' ? override.url : baseRequest.url,
    params:
      override.params && override.params.length > 0
        ? mergeKeyValueOverrides(baseRequest.params, override.params, false)
        : (baseRequest.params || []).map((p) => ({ ...p })),
    pathVariables:
      override.pathVariables && override.pathVariables.length > 0
        ? mergeKeyValueOverrides(baseRequest.pathVariables, override.pathVariables, false)
        : (baseRequest.pathVariables || []).map((p) => ({ ...p })),
    headers:
      override.headers && override.headers.length > 0
        ? mergeKeyValueOverrides(baseRequest.headers, override.headers, true)
        : (baseRequest.headers || []).map((h) => ({ ...h })),
    auth: normalizeItemAuth(override.auth !== undefined ? override.auth : baseRequest.auth, 'none'),
    bodyType: override.bodyType !== undefined ? override.bodyType : baseRequest.bodyType,
    rawType: override.rawType !== undefined ? override.rawType : baseRequest.rawType,
    bodyContent: override.bodyContent !== undefined ? override.bodyContent : baseRequest.bodyContent,
    graphqlQuery: override.graphqlQuery !== undefined ? override.graphqlQuery : baseRequest.graphqlQuery,
    graphqlVariables: override.graphqlVariables !== undefined ? override.graphqlVariables : baseRequest.graphqlVariables,
    bodyUrlEncoded:
      override.bodyUrlEncoded && override.bodyUrlEncoded.length > 0
        ? mergeKeyValueOverrides(baseRequest.bodyUrlEncoded, override.bodyUrlEncoded, false)
        : baseRequest.bodyUrlEncoded?.map((u) => ({ ...u })),
    bodyFormData: baseRequest.bodyFormData?.map((f) => ({ ...f })),
  };
}

const BUILTIN_DYNAMIC_VARS = new Set(['$guid', '$timestamp', '$isoTimestamp', '$randomInt']);

function scanTemplatePlaceholders(text: string | undefined, sink: Set<string>): void {
  if (!text || !text.includes('{{')) return;
  const regex = /\{\{([^{}]+)\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const varName = match[1].trim();
    if (varName && !BUILTIN_DYNAMIC_VARS.has(varName)) {
      sink.add(varName);
    }
  }
}

/**
 * Collects all distinct {{variable}} placeholders referenced by a request.
 */
export function collectStepReferencedVariables(request: ApiRequest): string[] {
  const vars = new Set<string>();
  scanTemplatePlaceholders(request.url, vars);

  for (const pv of request.pathVariables || []) {
    if (pv?.enabled !== false) scanTemplatePlaceholders(pv.value, vars);
  }
  for (const p of request.params || []) {
    if (p?.enabled) {
      scanTemplatePlaceholders(p.key, vars);
      scanTemplatePlaceholders(p.value, vars);
    }
  }
  for (const h of request.headers || []) {
    if (h?.enabled) {
      scanTemplatePlaceholders(h.key, vars);
      scanTemplatePlaceholders(h.value, vars);
    }
  }

  if (request.auth) {
    scanTemplatePlaceholders(request.auth.bearerToken, vars);
    scanTemplatePlaceholders(request.auth.basicUsername, vars);
    scanTemplatePlaceholders(request.auth.basicPassword, vars);
    scanTemplatePlaceholders(request.auth.apiKeyKey, vars);
    scanTemplatePlaceholders(request.auth.apiKeyValue, vars);
    if (request.auth.oauth2) {
      const o = request.auth.oauth2;
      for (const field of [
        o.authUrl,
        o.accessTokenUrl,
        o.callbackUrl,
        o.clientId,
        o.clientSecret,
        o.scope,
        o.state,
        o.username,
        o.password,
        o.refreshToken,
        o.codeVerifier,
        o.accessToken,
        o.headerPrefix,
        o.queryParamKey,
      ]) {
        scanTemplatePlaceholders(field, vars);
      }
      for (const param of o.extraParams || []) {
        if (param && param.enabled !== false) {
          scanTemplatePlaceholders(param.key, vars);
          scanTemplatePlaceholders(param.value, vars);
        }
      }
    }
    if (request.auth.awsv4) {
      const a = request.auth.awsv4;
      for (const field of [a.accessKey, a.secretKey, a.region, a.service, a.sessionToken]) {
        scanTemplatePlaceholders(field, vars);
      }
    }
    if (request.auth.jwt) {
      const j = request.auth.jwt;
      for (const field of [
        j.algorithm,
        j.secret,
        j.privateKey,
        j.payload,
        j.headers,
        j.headerName,
        j.headerPrefix,
        j.queryParamKey,
      ]) {
        scanTemplatePlaceholders(field, vars);
      }
    }
    if (request.auth.digest) {
      const d = request.auth.digest;
      for (const field of [
        d.username,
        d.password,
        d.realm,
        d.nonce,
        d.algorithm,
        d.qop,
        d.nonceCount,
        d.clientNonce,
        d.opaque,
      ]) {
        scanTemplatePlaceholders(field, vars);
      }
    }
    if (request.auth.oauth1) {
      const o1 = request.auth.oauth1;
      for (const field of [
        o1.signatureMethod,
        o1.consumerKey,
        o1.consumerSecret,
        o1.token,
        o1.tokenSecret,
        o1.privateKey,
        o1.callback,
        o1.verifier,
        o1.timestamp,
        o1.nonce,
        o1.version,
        o1.realm,
      ]) {
        scanTemplatePlaceholders(field, vars);
      }
    }
    if (request.auth.hawk) {
      const h = request.auth.hawk;
      for (const field of [h.authId, h.authKey, h.user, h.nonce, h.timestamp, h.ext, h.app, h.dlg]) {
        scanTemplatePlaceholders(field, vars);
      }
    }
    if (request.auth.edgegrid) {
      const eg = request.auth.edgegrid;
      for (const field of [
        eg.accessToken,
        eg.clientToken,
        eg.clientSecret,
        eg.nonce,
        eg.timestamp,
        eg.baseURL,
        eg.headersToSign,
      ]) {
        scanTemplatePlaceholders(field, vars);
      }
    }
    if (request.auth.asap) {
      const a = request.auth.asap;
      for (const field of [a.issuer, a.audience, a.subject, a.kid, a.privateKey, a.privateKeyPassphrase, a.claims]) {
        scanTemplatePlaceholders(field, vars);
      }
    }
    if (request.auth.ntlm) {
      const n = request.auth.ntlm;
      for (const field of [n.username, n.password, n.domain, n.workstation]) {
        scanTemplatePlaceholders(field, vars);
      }
    }
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    if (
      request.bodyType === 'json' ||
      request.bodyType === 'xml' ||
      request.bodyType === 'raw'
    ) {
      scanTemplatePlaceholders(request.bodyContent, vars);
    } else if (request.bodyType === 'graphql') {
      scanTemplatePlaceholders(request.graphqlQuery || request.bodyContent, vars);
      scanTemplatePlaceholders(request.graphqlVariables, vars);
    } else if (request.bodyType === 'x-www-form-urlencoded') {
      const activeUrlEncoded = (request.bodyUrlEncoded || []).filter((u) => u?.enabled);
      if (activeUrlEncoded.length > 0) {
        for (const u of activeUrlEncoded) {
          scanTemplatePlaceholders(u.key, vars);
          scanTemplatePlaceholders(u.value, vars);
        }
      } else {
        scanTemplatePlaceholders(request.bodyContent, vars);
      }
    } else if (request.bodyType === 'form-data') {
      for (const f of request.bodyFormData || []) {
        if (!f?.enabled) continue;
        scanTemplatePlaceholders(f.key, vars);
        if (f.type !== 'file') {
          scanTemplatePlaceholders(f.value, vars);
        }
      }
    }
  }

  return Array.from(vars);
}

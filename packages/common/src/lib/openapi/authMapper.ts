/**
 * Maps Swagger 2.0 `securityDefinitions` and OpenAPI 3.x `components.securitySchemes`
 * plus `security` requirements into AirREST `AuthConfig` objects.
 *
 * @author Yusuf F. Adiputera
 */

import type { AuthConfig, OAuth2GrantType } from '../../types/api';
import { resolveLocalRef } from './refResolver';
import { isRecord, type OpenApiDocument, type OpenApiSpecVersion } from './types';

/**
 * Extracts the root security scheme map for either Swagger 2.0 or OpenAPI 3.x.
 *
 * @param rootDoc Root specification document.
 * @param version Detected spec version.
 * @return Dictionary of scheme name to raw scheme definition.
 */
export function extractSecuritySchemes(
  rootDoc: OpenApiDocument,
  version: OpenApiSpecVersion
): Record<string, unknown> {
  if (version === 'swagger-2.0') {
    return isRecord(rootDoc.securityDefinitions) ? rootDoc.securityDefinitions : {};
  }
  const components = isRecord(rootDoc.components) ? rootDoc.components : null;
  return components && isRecord(components.securitySchemes) ? components.securitySchemes : {};
}

/**
 * Maps a Swagger 2.0 `flow` string to an AirREST `OAuth2GrantType`.
 *
 * @param flow Swagger 2.0 OAuth2 flow name.
 * @return Matching OAuth2GrantType.
 */
function mapSwagger2OAuth2Flow(flow: string): OAuth2GrantType {
  switch (flow) {
    case 'implicit':
      return 'implicit';
    case 'password':
      return 'password_credentials';
    case 'application':
      return 'client_credentials';
    case 'accessCode':
    default:
      return 'authorization_code';
  }
}

/**
 * Maps a single Swagger 2.0 or OpenAPI 3.x security scheme definition into `AuthConfig`.
 *
 * @param rootDoc Root specification document.
 * @param rawScheme Security scheme definition (may contain `$ref`).
 * @param schemeName Name of the scheme for diagnostic warnings.
 * @param requestedScopes Optional scope list from the `security` requirement object.
 * @param warnings Warning sink for unsupported auth features.
 * @return Mapped `AuthConfig`, or `null` when scheme type is unsupported.
 */
function mapSingleSecurityScheme(
  rootDoc: OpenApiDocument,
  rawScheme: unknown,
  schemeName: string,
  requestedScopes: string[],
  warnings: Set<string>
): AuthConfig | null {
  const scheme = resolveLocalRef(rootDoc, rawScheme, { warnings });
  if (!isRecord(scheme) || typeof scheme.type !== 'string') {
    return null;
  }

  const type = scheme.type.toLowerCase();

  if (type === 'basic') {
    return { type: 'basic', basicUsername: '', basicPassword: '' };
  }

  if (type === 'http') {
    const httpScheme = typeof scheme.scheme === 'string' ? scheme.scheme.toLowerCase() : '';
    if (httpScheme === 'bearer') {
      return { type: 'bearer', bearerToken: '' };
    }
    if (httpScheme === 'basic') {
      return { type: 'basic', basicUsername: '', basicPassword: '' };
    }
    if (httpScheme === 'digest') {
      return { type: 'digest', digest: { username: '', password: '' } };
    }
    warnings.add(`Security scheme "${schemeName}" uses unsupported HTTP auth scheme "${scheme.scheme}" and defaulted to No Auth.`);
    return null;
  }

  if (type === 'apikey') {
    const location = typeof scheme.in === 'string' ? scheme.in.toLowerCase() : '';
    const keyName = typeof scheme.name === 'string' ? scheme.name : '';
    if (location === 'header' || location === 'query') {
      return {
        type: 'apikey',
        apiKeyKey: keyName,
        apiKeyValue: '',
        apiKeyIn: location,
      };
    }
    warnings.add(`Security scheme "${schemeName}" uses API key in "${scheme.in}" which is unsupported and defaulted to No Auth.`);
    return null;
  }

  if (type === 'oauth2') {
    // Swagger 2.0 format
    if (typeof scheme.flow === 'string') {
      const scopeKeys = requestedScopes.length > 0
        ? requestedScopes
        : isRecord(scheme.scopes)
          ? Object.keys(scheme.scopes)
          : [];
      return {
        type: 'oauth2',
        oauth2: {
          grantType: mapSwagger2OAuth2Flow(scheme.flow),
          authUrl: typeof scheme.authorizationUrl === 'string' ? scheme.authorizationUrl : '',
          accessTokenUrl: typeof scheme.tokenUrl === 'string' ? scheme.tokenUrl : '',
          scope: scopeKeys.join(' '),
        },
      };
    }

    // OpenAPI 3.x format
    if (isRecord(scheme.flows)) {
      const flows = scheme.flows;
      const flowOrder: Array<{ key: string; grantType: OAuth2GrantType }> = [
        { key: 'authorizationCode', grantType: 'authorization_code' },
        { key: 'clientCredentials', grantType: 'client_credentials' },
        { key: 'password', grantType: 'password_credentials' },
        { key: 'implicit', grantType: 'implicit' },
      ];
      for (const candidate of flowOrder) {
        const flowObj = flows[candidate.key];
        if (!isRecord(flowObj)) continue;
        const scopeKeys = requestedScopes.length > 0
          ? requestedScopes
          : isRecord(flowObj.scopes)
            ? Object.keys(flowObj.scopes)
            : [];
        return {
          type: 'oauth2',
          oauth2: {
            grantType: candidate.grantType,
            authUrl: typeof flowObj.authorizationUrl === 'string' ? flowObj.authorizationUrl : '',
            accessTokenUrl: typeof flowObj.tokenUrl === 'string' ? flowObj.tokenUrl : '',
            scope: scopeKeys.join(' '),
          },
        };
      }
    }

    warnings.add(`Security scheme "${schemeName}" uses an OAuth2 flow without supported configuration and defaulted to No Auth.`);
    return null;
  }

  warnings.add(`Security scheme "${schemeName}" uses unsupported type "${scheme.type}" and defaulted to No Auth.`);
  return null;
}

/**
 * Resolves a Swagger / OpenAPI `security` requirement array into an `AuthConfig`.
 *
 * @param rootDoc Root specification document.
 * @param version Detected spec version.
 * @param securityRequirement Raw `security` array from root doc or operation.
 * @param isOperationLevel True when resolving an operation-level override.
 * @param warnings Warning sink for unsupported auth schemes.
 * @return Resolved `AuthConfig`.
 */
export function resolveSecurityRequirement(
  rootDoc: OpenApiDocument,
  version: OpenApiSpecVersion,
  securityRequirement: unknown,
  isOperationLevel: boolean,
  warnings: Set<string>
): AuthConfig {
  if (securityRequirement === undefined) {
    return isOperationLevel ? { type: 'inherit' } : { type: 'none' };
  }

  if (!Array.isArray(securityRequirement) || securityRequirement.length === 0) {
    return { type: 'none' };
  }

  const schemes = extractSecuritySchemes(rootDoc, version);

  // If `{}` appears in security requirements, auth is optional — pick a concrete scheme if available, else none.
  for (const requirement of securityRequirement) {
    if (!isRecord(requirement)) continue;
    const keys = Object.keys(requirement);
    if (keys.length === 0) continue;

    const firstSchemeName = keys[0];
    if (!Object.prototype.hasOwnProperty.call(schemes, firstSchemeName)) {
      warnings.add(`Referenced security scheme "${firstSchemeName}" was not found and defaulted to No Auth.`);
      continue;
    }

    const rawScopes = requirement[firstSchemeName];
    const requestedScopes = Array.isArray(rawScopes)
      ? rawScopes.filter((s): s is string => typeof s === 'string')
      : [];

    const mapped = mapSingleSecurityScheme(rootDoc, schemes[firstSchemeName], firstSchemeName, requestedScopes, warnings);
    if (mapped) {
      return mapped;
    }
  }

  return { type: 'none' };
}

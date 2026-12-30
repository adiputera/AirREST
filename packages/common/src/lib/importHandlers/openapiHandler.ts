/**
 * Import format handler for Swagger 2.0 and OpenAPI 3.0 / 3.1 specifications
 * in JSON and YAML formats.
 *
 * @author Yusuf F. Adiputera
 */

import { detectOpenApiSpec, importOpenApiSpec } from '../openapi';
import { countEnvironmentVariables, normalizeImportName } from './helpers';
import type { ImportBatchItem, ImportFormatHandler, ImportHandlerContext, ImportHandlerInput } from './types';

/**
 * Checks whether raw input is a valid Swagger 2.0 or OpenAPI 3.0 / 3.1 specification.
 *
 * @param input Raw filename and content.
 * @return True when OpenAPI/Swagger detection succeeds.
 */
function canHandleOpenApi(input: ImportHandlerInput): boolean {
  return detectOpenApiSpec(input.content, input.filename).isOpenApi;
}

/**
 * Converts a Swagger 2.0 or OpenAPI 3.x spec into a collection checklist item plus
 * opt-in (unchecked by default) per-server environment items when `servers.length > 1`.
 *
 * @param input Raw filename and content.
 * @param ctx Handler execution context.
 * @return Array containing the collection item and optional server environment items.
 */
function parseOpenApiToBatchItems(
  input: ImportHandlerInput,
  ctx: ImportHandlerContext
): ImportBatchItem[] {
  const result = importOpenApiSpec(input.content, { filename: input.filename });
  const parsedCol = result.collection;
  const normalizedCol = normalizeImportName(parsedCol.name);
  const hasColConflict = normalizedCol !== '' && ctx.seenCollectionNames.has(normalizedCol);
  if (normalizedCol) ctx.seenCollectionNames.add(normalizedCol);

  const canWriteCol = ctx.canWriteCollection;
  const specLabel = result.specVersion === 'swagger-2.0'
    ? 'Swagger 2.0'
    : result.specVersion === 'openapi-3.1'
      ? 'OpenAPI 3.1'
      : 'OpenAPI 3.0';
  const reqCount = result.requestCount;
  const varCount = (parsedCol.variables || []).length;
  const countLabel =
    varCount > 0
      ? `${reqCount} ${reqCount === 1 ? 'request' : 'requests'} • ${varCount} ${varCount === 1 ? 'var' : 'vars'} • ${specLabel}`
      : `${reqCount} ${reqCount === 1 ? 'request' : 'requests'} • ${specLabel}`;

  const items: ImportBatchItem[] = [
    {
      id: ctx.generateId(),
      filename: input.filename,
      name: parsedCol.name,
      type: 'collection',
      sourceFormat: 'openapi',
      checked: canWriteCol,
      disabled: !canWriteCol,
      hasConflict: hasColConflict,
      itemCountLabel: countLabel,
      ...(result.skippedExamplesCount > 0
        ? {
            skippedExamplesCount: result.skippedExamplesCount,
            skippedExamplesReasons: result.skippedExamplesReasons,
          }
        : {}),
      ...(result.warnings.length > 0 ? { importWarnings: result.warnings } : {}),
      error: canWriteCol
        ? undefined
        : 'Insufficient permission to import collections into this scope (requires collection:write).',
      parsedCollection: parsedCol,
    },
  ];

  // Opt-in server environments emitted when OpenAPI 3.x defines more than one server.
  const canWriteEnv = ctx.canWriteEnvironment;
  for (const env of result.environments) {
    const normalizedEnv = normalizeImportName(env.name);
    const hasEnvConflict = normalizedEnv !== '' && ctx.seenEnvironmentNames.has(normalizedEnv);
    if (normalizedEnv) ctx.seenEnvironmentNames.add(normalizedEnv);
    const envVarCount = countEnvironmentVariables(env);

    items.push({
      id: ctx.generateId(),
      filename: input.filename,
      name: env.name,
      type: 'environment',
      sourceFormat: 'openapi',
      checked: false, // Opt-in by default per user preference.
      disabled: !canWriteEnv,
      hasConflict: hasEnvConflict,
      itemCountLabel: `${envVarCount} ${envVarCount === 1 ? 'variable' : 'variables'} • server env`,
      error: canWriteEnv
        ? undefined
        : 'Insufficient permission to import environments into this scope (requires env:write).',
      parsedEnvironment: env,
    });
  }

  return items;
}

export const openApiImportHandler: ImportFormatHandler = {
  id: 'openapi',
  canHandle: canHandleOpenApi,
  parseToBatchItems: parseOpenApiToBatchItems,
};

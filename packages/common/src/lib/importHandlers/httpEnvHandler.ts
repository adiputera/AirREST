/**
 * Import format handler for JetBrains / VS Code `http-client.env.json` and
 * `http-client.private.env.json` environment files.
 *
 * @author Yusuf F. Adiputera
 */

import {
  importHttpClientEnvironments,
  isHttpClientEnvJson,
  isPrivateHttpEnvFilename,
} from '../httpEnv';
import { countEnvironmentVariables, normalizeImportName } from './helpers';
import type { ImportBatchItem, ImportFormatHandler, ImportHandlerContext, ImportHandlerInput } from './types';

/**
 * Checks whether raw JSON text matches the `http-client.env.json` structure.
 *
 * @param input Raw filename and content.
 * @return True when recognized as HTTP client env JSON.
 */
function canHandleHttpEnv(input: ImportHandlerInput): boolean {
  return isHttpClientEnvJson(input.content, input.filename);
}

/**
 * Expands an `http-client.env.json` file into one batch item per named environment.
 *
 * @param input Raw filename and content.
 * @param ctx Handler execution context.
 * @return Array of environment batch items.
 */
function parseHttpEnvToBatchItems(
  input: ImportHandlerInput,
  ctx: ImportHandlerContext
): ImportBatchItem[] {
  const parsedEnvs = importHttpClientEnvironments(input.content, { filename: input.filename });
  const isPrivate = isPrivateHttpEnvFilename(input.filename);
  const canWrite = ctx.canWriteEnvironment;

  return parsedEnvs.map((parsedEnv): ImportBatchItem => {
    const normalized = normalizeImportName(parsedEnv.name);
    const hasConflict = normalized !== '' && ctx.seenEnvironmentNames.has(normalized);
    if (normalized) ctx.seenEnvironmentNames.add(normalized);
    const varCount = countEnvironmentVariables(parsedEnv);

    return {
      id: ctx.generateId(),
      filename: input.filename,
      name: parsedEnv.name,
      type: 'environment',
      sourceFormat: 'http-env',
      checked: canWrite,
      disabled: !canWrite,
      hasConflict,
      itemCountLabel: `${varCount} ${varCount === 1 ? 'variable' : 'variables'}${isPrivate ? ' • private' : ''}`,
      ...(isPrivate
        ? {
            importWarnings: [
              'Private HTTP env values were placed into Current Value only (local-only, never pushed to cloud).',
            ],
          }
        : {}),
      error: canWrite
        ? undefined
        : 'Insufficient permission to import environments into this scope (requires env:write).',
      parsedEnvironment: parsedEnv,
    };
  });
}

export const httpEnvImportHandler: ImportFormatHandler = {
  id: 'http-env',
  canHandle: canHandleHttpEnv,
  parseToBatchItems: parseHttpEnvToBatchItems,
};

/**
 * Import format handler for Postman Collection (v2.0/v2.1) and Postman Environment JSON.
 *
 * @author Yusuf F. Adiputera
 */

import {
  detectPostmanJsonType,
  importPostmanCollectionWithSummary,
  importPostmanEnvironment,
} from '../postman';
import {
  countCollectionRequests,
  countEnvironmentVariables,
  normalizeImportName,
} from './helpers';
import type { ImportBatchItem, ImportFormatHandler, ImportHandlerContext, ImportHandlerInput } from './types';

/**
 * Checks whether raw JSON text is a Postman Collection or Environment.
 *
 * @param input Raw filename and content.
 * @return True when Postman detection returns `'collection'` or `'environment'`.
 */
function canHandlePostman(input: ImportHandlerInput): boolean {
  return detectPostmanJsonType(input.content) !== 'unknown';
}

/**
 * Parses a Postman Collection or Environment JSON into a normalized batch item.
 *
 * @param input Raw filename and content.
 * @param ctx Handler execution context.
 * @return Single-element batch item array.
 */
function parsePostmanToBatchItems(
  input: ImportHandlerInput,
  ctx: ImportHandlerContext
): ImportBatchItem[] {
  const detected = detectPostmanJsonType(input.content);

  if (detected === 'environment') {
    const parsedEnv = importPostmanEnvironment(input.content);
    const normalized = normalizeImportName(parsedEnv.name);
    const hasConflict = normalized !== '' && ctx.seenEnvironmentNames.has(normalized);
    if (normalized) ctx.seenEnvironmentNames.add(normalized);

    const varCount = countEnvironmentVariables(parsedEnv);
    const canWrite = ctx.canWriteEnvironment;

    return [
      {
        id: ctx.generateId(),
        filename: input.filename,
        name: parsedEnv.name,
        type: 'environment',
        sourceFormat: 'postman',
        checked: canWrite,
        disabled: !canWrite,
        hasConflict,
        itemCountLabel: `${varCount} ${varCount === 1 ? 'variable' : 'variables'}`,
        error: canWrite
          ? undefined
          : 'Insufficient permission to import environments into this scope (requires env:write).',
        parsedEnvironment: parsedEnv,
      },
    ];
  }

  const { collection: parsedCol, exampleImportSummary, authImportSummary } =
    importPostmanCollectionWithSummary(input.content);
  const normalized = normalizeImportName(parsedCol.name);
  const hasConflict = normalized !== '' && ctx.seenCollectionNames.has(normalized);
  if (normalized) ctx.seenCollectionNames.add(normalized);

  const reqCount = countCollectionRequests(parsedCol.items || []);
  const canWrite = ctx.canWriteCollection;
  const authWarnings: string[] = [];
  if (authImportSummary.unsupportedCount > 0) {
    const typesLabel = authImportSummary.unsupportedTypes.join(', ');
    authWarnings.push(
      `${authImportSummary.unsupportedCount} item${authImportSummary.unsupportedCount === 1 ? '' : 's'} used unsupported Postman auth (${typesLabel}) and defaulted to No Auth.`
    );
  }

  return [
    {
      id: ctx.generateId(),
      filename: input.filename,
      name: parsedCol.name,
      type: 'collection',
      sourceFormat: 'postman',
      checked: canWrite,
      disabled: !canWrite,
      hasConflict,
      itemCountLabel: `${reqCount} ${reqCount === 1 ? 'request' : 'requests'}`,
      ...(exampleImportSummary.skipped > 0
        ? {
            skippedExamplesCount: exampleImportSummary.skipped,
            skippedExamplesReasons: exampleImportSummary.skippedReasons,
          }
        : {}),
      ...(authWarnings.length > 0 ? { importWarnings: authWarnings } : {}),
      error: canWrite
        ? undefined
        : 'Insufficient permission to import collections into this scope (requires collection:write).',
      parsedCollection: parsedCol,
    },
  ];
}

export const postmanImportHandler: ImportFormatHandler = {
  id: 'postman',
  canHandle: canHandlePostman,
  parseToBatchItems: parsePostmanToBatchItems,
};

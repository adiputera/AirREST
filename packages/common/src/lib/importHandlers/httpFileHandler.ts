/**
 * Import format handler for VS Code REST Client and JetBrains HTTP Client
 * `.http` / `.rest` request files.
 *
 * @author Yusuf F. Adiputera
 */

import { isHttpCandidateFile, isStrictHttpFileText, parseHttpFile } from '../httpFile';
import { isStrictOpenApiSpecText, isYamlCandidateFile } from '../openapi';
import { normalizeImportName } from './helpers';
import type { ImportBatchItem, ImportFormatHandler, ImportHandlerContext, ImportHandlerInput } from './types';

/**
 * Determines whether the input should be parsed as an `.http` / `.rest` file.
 *
 * @param input Raw filename and content.
 * @return True for `.http`/`.rest` files or strict non-JSON/non-OpenAPI HTTP snippet text.
 */
function canHandleHttpFile(input: ImportHandlerInput): boolean {
  const trimmed = input.content.trim();
  if (isHttpCandidateFile({ name: input.filename })) {
    return true;
  }
  if (isYamlCandidateFile({ name: input.filename })) {
    return false;
  }
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return false;
  }
  if (isStrictOpenApiSpecText(input.content)) {
    return false;
  }
  return isStrictHttpFileText(input.content);
}

/**
 * Parses an `.http` / `.rest` file into a collection batch item.
 *
 * @param input Raw filename and content.
 * @param ctx Handler execution context.
 * @return Single-element batch item array.
 */
function parseHttpFileToBatchItems(
  input: ImportHandlerInput,
  ctx: ImportHandlerContext
): ImportBatchItem[] {
  const parsedHttp = parseHttpFile(input.content, { filename: input.filename });
  const parsedCol = parsedHttp.collection;
  const normalized = normalizeImportName(parsedCol.name);
  const hasConflict = normalized !== '' && ctx.seenCollectionNames.has(normalized);
  if (normalized) ctx.seenCollectionNames.add(normalized);

  const reqCount = parsedHttp.requestCount;
  const varCount = parsedHttp.variableCount;
  const canWrite = ctx.canWriteCollection;
  const countLabel =
    varCount > 0
      ? `${reqCount} ${reqCount === 1 ? 'request' : 'requests'} • ${varCount} ${varCount === 1 ? 'var' : 'vars'}`
      : `${reqCount} ${reqCount === 1 ? 'request' : 'requests'}`;

  return [
    {
      id: ctx.generateId(),
      filename: input.filename,
      name: parsedCol.name,
      type: 'collection',
      sourceFormat: 'http',
      checked: canWrite,
      disabled: !canWrite,
      hasConflict,
      itemCountLabel: countLabel,
      ...(parsedHttp.warnings.length > 0 ? { importWarnings: parsedHttp.warnings } : {}),
      error: canWrite
        ? undefined
        : 'Insufficient permission to import collections into this scope (requires collection:write).',
      parsedCollection: parsedCol,
    },
  ];
}

export const httpFileImportHandler: ImportFormatHandler = {
  id: 'http',
  canHandle: canHandleHttpFile,
  parseToBatchItems: parseHttpFileToBatchItems,
};

/**
 * Default ordered registry and resolver for AirREST import format handlers.
 * Callers and tests may pass a custom handler list to override or extend formats.
 *
 * @author Yusuf F. Adiputera
 */

import { httpEnvImportHandler } from './httpEnvHandler';
import { httpFileImportHandler } from './httpFileHandler';
import { openApiImportHandler } from './openapiHandler';
import { postmanImportHandler } from './postmanHandler';
import { reportImportHandler } from './reportHandler';
import type { ImportFormatHandler, ImportHandlerInput } from './types';

/**
 * Default ordered list of built-in import format handlers.
 * Specific formats (`http`, `openapi`, `postman`, `airrest-report`) precede the
 * broader `http-env` dictionary heuristic to prevent false positives.
 */
export const DEFAULT_IMPORT_FORMAT_HANDLERS: readonly ImportFormatHandler[] = [
  httpFileImportHandler,
  openApiImportHandler,
  postmanImportHandler,
  reportImportHandler,
  httpEnvImportHandler,
];

/**
 * Returns the first registered handler able to parse the given input payload.
 *
 * @param input Raw filename and content payload.
 * @param handlers Optional custom handler registry override.
 * @return Matching `ImportFormatHandler`, or `null` when format is unrecognized.
 */
export function resolveImportFormatHandler(
  input: ImportHandlerInput,
  handlers: readonly ImportFormatHandler[] = DEFAULT_IMPORT_FORMAT_HANDLERS
): ImportFormatHandler | null {
  for (const handler of handlers) {
    if (handler.canHandle(input)) {
      return handler;
    }
  }
  return null;
}

/**
 * Generic contracts for per-format import handlers shared by batch file review
 * and clipboard paste import workflows.
 *
 * @author Yusuf F. Adiputera
 */

import type {
  ChainedRunReport,
  Collection,
  Environment,
  FunctionalRunReport,
  PerformanceRunReport,
} from '../../types/api';
import type { AirRESTReportSourceMeta } from '../reportShare';

export type ImportSourceFormat =
  | 'postman'
  | 'http'
  | 'http-env'
  | 'openapi'
  | 'airrest-report';

export type ImportBatchItemType =
  | 'collection'
  | 'environment'
  | 'performance_report'
  | 'functional_report'
  | 'chained_report'
  | 'invalid';

export type ImportBatchItemOutcome = 'imported' | 'skipped' | 'failed';

/**
 * Normalized checklist entry emitted by every import format handler.
 */
export interface ImportBatchItem {
  id: string;
  filename: string;
  name: string;
  type: ImportBatchItemType;
  sourceFormat?: ImportSourceFormat;
  checked: boolean;
  disabled: boolean;
  hasConflict: boolean;
  itemCountLabel?: string;
  importWarnings?: string[];
  skippedExamplesCount?: number;
  skippedExamplesReasons?: string[];
  error?: string;
  outcome?: ImportBatchItemOutcome;
  retryCollectionId?: string;
  retryEnvironmentId?: string;
  retryTargetKey?: string;
  parsedCollection?: Collection;
  parsedEnvironment?: Environment;
  parsedPerfReport?: PerformanceRunReport;
  parsedFuncReport?: FunctionalRunReport;
  parsedChainedReport?: ChainedRunReport;
  reportSourceMeta?: AirRESTReportSourceMeta;
}

/**
 * Raw source payload passed to an `ImportFormatHandler`.
 */
export interface ImportHandlerInput {
  filename: string;
  content: string;
}

/**
 * Runtime context supplied to handlers when converting raw inputs into batch items.
 */
export interface ImportHandlerContext {
  canWriteCollection: boolean;
  canWriteEnvironment: boolean;
  seenCollectionNames: Set<string>;
  seenEnvironmentNames: Set<string>;
  generateId: () => string;
}

/**
 * Strategy contract implemented by each supported import format.
 */
export interface ImportFormatHandler {
  readonly id: ImportSourceFormat;
  /**
   * Returns true if this handler recognizes the given file or pasted text.
   *
   * @param input Raw filename and content payload.
   * @return True when this handler should parse the input.
   */
  canHandle(input: ImportHandlerInput): boolean;
  /**
   * Parses raw input into one or more normalized `ImportBatchItem` entries.
   *
   * @param input Raw filename and content payload.
   * @param ctx Permission flags, duplicate tracking sets, and ID generator.
   * @return Parsed batch items.
   */
  parseToBatchItems(input: ImportHandlerInput, ctx: ImportHandlerContext): ImportBatchItem[];
}

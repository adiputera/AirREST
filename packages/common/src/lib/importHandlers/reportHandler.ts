/**
 * Import format handler for shareable AirREST Performance, Functional, and Chained
 * run report JSON files.
 *
 * @author Yusuf F. Adiputera
 */

import { parseShareableReportJson } from '../reportShare';
import type { ImportBatchItem, ImportFormatHandler, ImportHandlerContext, ImportHandlerInput } from './types';

/**
 * Checks whether raw JSON text matches a valid AirREST shareable report bundle.
 *
 * @param input Raw filename and content.
 * @return True when report parsing succeeds without error.
 */
function canHandleReport(input: ImportHandlerInput): boolean {
  const trimmed = input.content.trim();
  if (!trimmed.startsWith('{')) return false;
  const parsed = parseShareableReportJson(input.content);
  return Boolean(!parsed.error && (parsed.perfReport || parsed.funcReport || parsed.chainedReport));
}

/**
 * Parses an AirREST report JSON into a normalized report batch item.
 *
 * @param input Raw filename and content.
 * @param ctx Handler execution context.
 * @return Single-element batch item array (or empty array if invalid).
 */
function parseReportToBatchItems(
  input: ImportHandlerInput,
  ctx: ImportHandlerContext
): ImportBatchItem[] {
  const parsedReport = parseShareableReportJson(input.content);
  if (!parsedReport.error && parsedReport.perfReport) {
    const perfReport = parsedReport.perfReport;
    return [
      {
        id: ctx.generateId(),
        filename: input.filename,
        name: perfReport.title || 'Performance Report',
        type: 'performance_report',
        sourceFormat: 'airrest-report',
        checked: true,
        disabled: false,
        hasConflict: false,
        itemCountLabel: `${perfReport.summary.totalRequests} reqs • Performance`,
        parsedPerfReport: perfReport,
        reportSourceMeta: parsedReport.sourceMeta,
      },
    ];
  }
  if (!parsedReport.error && parsedReport.funcReport) {
    const funcReport = parsedReport.funcReport;
    return [
      {
        id: ctx.generateId(),
        filename: input.filename,
        name: funcReport.title || 'Functional Report',
        type: 'functional_report',
        sourceFormat: 'airrest-report',
        checked: true,
        disabled: false,
        hasConflict: false,
        itemCountLabel: `${funcReport.totalTests} tests • Functional`,
        parsedFuncReport: funcReport,
        reportSourceMeta: parsedReport.sourceMeta,
      },
    ];
  }
  if (!parsedReport.error && parsedReport.chainedReport) {
    const chainedReport = parsedReport.chainedReport;
    return [
      {
        id: ctx.generateId(),
        filename: input.filename,
        name: chainedReport.title || 'Chained Report',
        type: 'chained_report',
        sourceFormat: 'airrest-report',
        checked: true,
        disabled: false,
        hasConflict: false,
        itemCountLabel: `${chainedReport.totalStepsExecuted} steps • Chained`,
        parsedChainedReport: chainedReport,
        reportSourceMeta: parsedReport.sourceMeta,
      },
    ];
  }
  return [];
}

export const reportImportHandler: ImportFormatHandler = {
  id: 'airrest-report',
  canHandle: canHandleReport,
  parseToBatchItems: parseReportToBatchItems,
};

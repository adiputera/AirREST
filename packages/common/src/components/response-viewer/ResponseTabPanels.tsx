import React from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import type { ApiResponse } from '../../types/api';
import type { CookieEntry } from '../../types/platform';

export interface ParsedSetCookieRow {
  id: string;
  raw: string;
  entry: CookieEntry | null;
}

export function renderResponseTestsPanel(
  testResults: ApiResponse['testResults'],
  containerClassName: string,
): React.ReactNode {
  return (
    <div className={containerClassName}>
      {testResults && testResults.length > 0 ? (
        testResults.map((t, idx) => (
          <div
            key={`${t.name}-${idx}`}
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              t.passed
                ? 'border-emerald-500/25 bg-emerald-500/5'
                : 'border-rose-500/30 bg-rose-500/5'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {t.passed ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0 text-rose-500" />
                )}
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    t.passed
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {t.passed ? 'PASS' : 'FAIL'}
                </span>
                <span className="font-medium text-tx-primary break-words">{t.name}</span>
              </div>
              {typeof t.durationMs === 'number' && (
                <span className="shrink-0 font-mono text-[10px] text-tx-muted">
                  {t.durationMs} ms
                </span>
              )}
            </div>
            {!t.passed && t.error && (
              <div className="mt-1.5 rounded-lg bg-rose-500/10 px-2.5 py-1.5 font-mono text-[11px] text-rose-600 dark:text-rose-300 break-words">
                {t.error}
              </div>
            )}
          </div>
        ))
      ) : (
        <div className="rounded-xl border border-dashed border-line p-6 text-center text-xs text-tx-muted">
          No test assertions recorded for this response.
        </div>
      )}
    </div>
  );
}

export function renderResponseCookiesTable(
  parsedSetCookies: ParsedSetCookieRow[],
  containerClassName: string,
): React.ReactNode {
  return (
    <div className={containerClassName}>
      <table className="w-full min-w-[680px] text-left text-xs font-mono">
        <thead className="border-b border-line bg-element text-tx-muted">
          <tr>
            <th className="px-3 py-2 font-semibold">Name</th>
            <th className="px-3 py-2 font-semibold">Value</th>
            <th className="px-3 py-2 font-semibold">Domain</th>
            <th className="px-3 py-2 font-semibold">Path</th>
            <th className="px-3 py-2 font-semibold">Expires / Max-Age</th>
            <th className="px-3 py-2 font-semibold text-center">HttpOnly</th>
            <th className="px-3 py-2 font-semibold text-center">Secure</th>
            <th className="px-3 py-2 font-semibold">SameSite</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {parsedSetCookies.map(({ id, raw, entry }) =>
            entry ? (
              <tr key={id} className="hover:bg-hover transition">
                <td className="px-3 py-2 text-sky-600 dark:text-sky-400 font-medium break-all">{entry.name}</td>
                <td className="px-3 py-2 text-tx-primary break-all max-w-[220px]">{entry.value}</td>
                <td className="px-3 py-2 text-tx-secondary">{entry.domain}</td>
                <td className="px-3 py-2 text-tx-secondary">{entry.path}</td>
                <td className="px-3 py-2 text-tx-muted">
                  {entry.expires
                    ? new Date(entry.expires).toISOString()
                    : typeof entry.maxAge === 'number'
                      ? `${entry.maxAge}s`
                      : 'Session'}
                </td>
                <td className="px-3 py-2 text-center text-tx-secondary">{entry.httpOnly ? 'Yes' : '-'}</td>
                <td className="px-3 py-2 text-center text-tx-secondary">{entry.secure ? 'Yes' : '-'}</td>
                <td className="px-3 py-2 text-tx-secondary">{entry.sameSite || '-'}</td>
              </tr>
            ) : (
              <tr key={id} className="hover:bg-hover transition">
                <td colSpan={8} className="px-3 py-2 text-tx-muted break-all">
                  {raw}
                </td>
              </tr>
            )
          )}
        </tbody>
      </table>
    </div>
  );
}

export function renderResponseHeadersTable(
  headers: Record<string, string> | undefined,
  containerClassName: string,
): React.ReactNode {
  return (
    <div className={containerClassName}>
      <table className="w-full text-left text-xs font-mono">
        <thead className="border-b border-line bg-element text-tx-muted">
          <tr>
            <th className="px-4 py-2 font-semibold">Header Key</th>
            <th className="px-4 py-2 font-semibold">Header Value</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {Object.entries(headers || {}).map(([key, value]) => (
            <tr key={key} className="hover:bg-hover transition">
              <td className="px-4 py-2 text-sky-600 dark:text-sky-400 font-medium">{key}</td>
              <td className="px-4 py-2 text-tx-secondary break-all">{String(value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

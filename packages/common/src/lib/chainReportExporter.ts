import type { ChainedRunReport, ChainedStepResult } from '../types/api';
import { sanitizeChainedReportForStorageOrExport } from './chainExtractor';

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeIsoTimestamp(ms: number): string {
  const clamped = typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 ? ms : 0;
  try {
    return new Date(clamped).toISOString();
  } catch {
    return new Date(0).toISOString();
  }
}

export function exportChainedReportJson(report: ChainedRunReport): string {
  const safe = sanitizeChainedReportForStorageOrExport(report);
  return JSON.stringify(safe, null, 2);
}

export function exportChainedReportHtml(report: ChainedRunReport): string {
  const safe = sanitizeChainedReportForStorageOrExport(report);
  const startedLabel = safeIsoTimestamp(safe.startedAt);
  const byIter = new Map<number, ChainedStepResult[]>();
  for (const step of safe.steps || []) {
    const arr = byIter.get(step.iteration) || [];
    arr.push(step);
    byIter.set(step.iteration, arr);
  }

  const iterSections = Array.from(byIter.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([iterNum, steps]) => {
      const cards = steps
        .map((step) => {
          const badgeClass =
            step.status === 'passed'
              ? 'pass'
              : step.status === 'warning'
                ? 'warn'
                : step.status === 'skipped'
                  ? 'skip'
                  : 'fail';
          const inputsHtml =
            step.resolvedInputs.length > 0
              ? `<div class="kv-section"><strong>Inputs:</strong> ${step.resolvedInputs
                  .map(
                    (i) =>
                      `<span class="chip ${i.unresolved ? 'chip-warn' : ''}">${escapeHtml(i.key)}=${escapeHtml(
                        i.unresolved ? '(unresolved)' : i.value
                      )}</span>`
                  )
                  .join(' ')}</div>`
              : '';
          const outputsHtml =
            step.extractedOutputs.length > 0
              ? `<div class="kv-section"><strong>Extracted:</strong> ${step.extractedOutputs
                  .map(
                    (o) =>
                      `<span class="chip ${o.matched ? 'chip-out' : 'chip-fail'}">${escapeHtml(o.key)}${
                        o.matched ? `=${escapeHtml(o.value)}` : ` (failed: ${escapeHtml(o.error || 'missing')})`
                      }</span>`
                  )
                  .join(' ')}</div>`
              : '';
          const skippedHtml =
            step.status === 'skipped' && step.skippedReason
              ? `<div class="info-box">${escapeHtml(step.skippedReason)}</div>`
              : '';
          const attemptsPill =
            (step.attempts ?? 1) > 1
              ? `<span class="chip chip-att">${step.attempts} attempts${
                  step.totalAttemptDurationMs ? ` (${(step.totalAttemptDurationMs / 1000).toFixed(2)}s)` : ''
                }</span>`
              : '';
          const attemptsTableHtml =
            step.attemptHistory && step.attemptHistory.length > 1
              ? `<div class="kv-section" style="display:block;"><strong>Attempt History:</strong>
                <table class="att-table"><thead><tr><th>#</th><th>Outcome</th><th>HTTP</th><th>Time</th><th>Reason</th></tr></thead><tbody>
                ${step.attemptHistory
                  .map(
                    (a) =>
                      `<tr><td>${a.attempt}</td><td>${escapeHtml(a.outcome)}</td><td>${a.httpStatus || '-'}</td><td>${a.timeMs}ms</td><td>${escapeHtml(a.reason || '-')}</td></tr>`
                  )
                  .join('')}
                </tbody></table></div>`
              : '';
          const errorHtml =
            step.errorMessage || step.scriptError
              ? `<div class="err-box">${escapeHtml(step.errorMessage || step.scriptError)}</div>`
              : '';
          return `
          <div class="step-card">
            <div class="step-head">
              <span class="badge ${badgeClass}">${escapeHtml(step.status.toUpperCase())}</span>
              <span class="method">${escapeHtml(step.method)}</span>
              <strong>${escapeHtml(step.name)}</strong>
              ${attemptsPill}
              <span class="meta">HTTP ${step.httpStatus || '-'} &bull; ${step.timeMs} ms</span>
            </div>
            <div class="url">${escapeHtml(step.url)}</div>
            ${skippedHtml}
            ${inputsHtml}
            ${outputsHtml}
            ${attemptsTableHtml}
            ${errorHtml}
          </div>`;
        })
        .join('\n');

      return `<section><h2>Iteration ${iterNum}</h2>${cards}</section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>AirREST Chained Run Report — ${escapeHtml(safe.title)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #e2e8f0; margin: 0; padding: 24px; }
  .wrap { max-width: 1024px; margin: 0 auto; }
  h1 { font-size: 20px; margin: 0 0 6px; }
  h2 { font-size: 14px; color: #cbd5e1; margin: 20px 0 10px; border-bottom: 1px solid #334155; padding-bottom: 6px; }
  .sub { font-size: 12px; color: #94a3b8; margin-bottom: 16px; }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; margin-bottom: 18px; }
  .stat { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 12px; }
  .stat .label { font-size: 11px; color: #94a3b8; text-transform: uppercase; }
  .stat .val { font-size: 18px; font-weight: 700; margin-top: 4px; }
  .step-card { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 12px; margin-bottom: 10px; }
  .step-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 13px; }
  .meta { margin-left: auto; font-family: monospace; font-size: 12px; color: #94a3b8; }
  .url { font-family: monospace; font-size: 11px; color: #94a3b8; margin-top: 4px; word-break: break-all; }
  .badge { font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px; }
  .badge.pass { background: #064e3b; color: #6ee7b7; }
  .badge.warn { background: #78350f; color: #fcd34d; }
  .badge.fail { background: #7f1d1d; color: #fca5a5; }
  .badge.skip { background: #334155; color: #cbd5e1; }
  .method { font-family: monospace; font-size: 11px; font-weight: 700; color: #a78bfa; }
  .kv-section { margin-top: 8px; font-size: 12px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .chip { font-family: monospace; font-size: 11px; background: #0f172a; border: 1px solid #334155; border-radius: 6px; padding: 2px 6px; }
  .chip-out { border-color: #7c3aed; color: #ddd6fe; }
  .chip-warn { border-color: #d97706; color: #fde68a; }
  .chip-fail { border-color: #dc2626; color: #fecaca; }
  .chip-att { border-color: #0284c7; color: #bae6fd; }
  .err-box { margin-top: 8px; font-family: monospace; font-size: 11px; color: #fca5a5; background: #450a0a; border: 1px solid #7f1d1d; border-radius: 6px; padding: 6px 8px; }
  .info-box { margin-top: 8px; font-family: monospace; font-size: 11px; color: #bae6fd; background: #0c4a6e; border: 1px solid #0369a1; border-radius: 6px; padding: 6px 8px; }
  .att-table { width: 100%; border-collapse: collapse; margin-top: 6px; font-family: monospace; font-size: 11px; }
  .att-table th, .att-table td { border: 1px solid #334155; padding: 4px 6px; text-align: left; }
  .att-table th { background: #0f172a; color: #94a3b8; }
</style>
</head>
<body>
  <div class="wrap">
    <h1>${escapeHtml(safe.title)} — Chained Run Report</h1>
    <div class="sub">Status: ${escapeHtml(safe.status.toUpperCase())} &bull; Started: ${escapeHtml(startedLabel)} &bull; Duration: ${(safe.durationMs / 1000).toFixed(2)}s &bull; Secrets automatically redacted</div>
    <div class="stats">
      <div class="stat"><div class="label">Steps Passed</div><div class="val">${safe.stepsPassed}/${safe.totalStepsExecuted}</div></div>
      <div class="stat"><div class="label">Failed / Error</div><div class="val">${safe.stepsFailed + safe.stepsErrored}</div></div>
      <div class="stat"><div class="label">Skipped</div><div class="val">${safe.stepsSkipped}</div></div>
      <div class="stat"><div class="label">Avg Latency</div><div class="val">${safe.avgResponseTimeMs} ms</div></div>
    </div>
    ${safe.earlyExitReason ? `<div class="info-box" style="margin-bottom:14px;">Early Exit: ${escapeHtml(safe.earlyExitReason)}</div>` : ''}
    ${safe.stopReason ? `<div class="err-box" style="margin-bottom:14px;">Stop Reason: ${escapeHtml(safe.stopReason)}</div>` : ''}
    ${iterSections}
  </div>
</body>
</html>`;
}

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
          const testsHtml =
            (step.testResults || []).length > 0
              ? `<div class="kv-section" style="display:block;"><strong>Tests (${step.testsPassed}/${step.testsPassed + step.testsFailed}):</strong><ul class="tests-list">${step.testResults
                  .map(
                    (t) =>
                      `<li class="${t.passed ? 'test-pass' : 'test-fail'}"><strong>${
                        t.passed ? 'PASS' : 'FAIL'
                      }</strong> ${escapeHtml(t.name)}${
                        t.error ? `<div class="err-box" style="margin-top:4px;">${escapeHtml(t.error)}</div>` : ''
                      }</li>`
                  )
                  .join('')}</ul></div>`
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
            ${testsHtml}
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
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';" />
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
  .tests-list { margin: 6px 0 0; padding-left: 16px; }
  .test-pass { color: #34d399; margin-bottom: 2px; }
  .test-fail { color: #fb7185; margin-bottom: 4px; }
  @media print {
    @page { margin: 12mm; }
    body { background: #ffffff; color: #0f172a; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    h1, .stat .val { color: #0f172a; }
    h2 { color: #0f172a; border-bottom-color: #cbd5e1; }
    .sub, .stat .label, .meta, .url, .att-table th { color: #475569; }
    .stat, .step-card { background: #ffffff; border-color: #cbd5e1; break-inside: avoid; }
    .chip, .att-table th { background: #f8fafc; border-color: #cbd5e1; color: #0f172a; }
    .att-table td { border-color: #cbd5e1; }
    .method { color: #6d28d9; }
    .test-pass { color: #047857; }
    .test-fail { color: #be123c; }
    .err-box { background: #fff1f2; color: #9f1239; border-color: #fecdd3; }
    .info-box { background: #f0f9ff; color: #075985; border-color: #bae6fd; }
  }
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

function stripInvalidXmlChars(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < raw.length) {
        const low = raw.charCodeAt(i + 1);
        if (low >= 0xdc00 && low <= 0xdfff) {
          out += raw[i] + raw[i + 1];
          i += 1;
        }
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    }
    if (
      code === 0x9 ||
      code === 0xa ||
      code === 0xd ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd)
    ) {
      out += raw[i];
    }
  }
  return out;
}

function escapeXml(raw: unknown): string {
  return stripInvalidXmlChars(String(raw ?? ''))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function mdCell(raw: unknown): string {
  return String(raw ?? '')
    .replaceAll('|', '\\|')
    .replace(/\r?\n+/g, ' ')
    .trim();
}

const MAX_MARKDOWN_FAILURE_ROWS = 20;

export function exportChainedReportJunitXml(report: ChainedRunReport): string {
  const safe = sanitizeChainedReportForStorageOrExport(report);
  const byIter = new Map<number, ChainedStepResult[]>();
  for (const step of safe.steps || []) {
    const arr = byIter.get(step.iteration) || [];
    arr.push(step);
    byIter.set(step.iteration, arr);
  }

  let totalTests = 0;
  let totalFailures = 0;
  let totalErrors = 0;
  let totalSkipped = 0;
  const suiteXmlBlocks: string[] = [];

  for (const [iterNum, steps] of Array.from(byIter.entries()).sort((a, b) => a[0] - b[0])) {
    let suiteTests = 0;
    let suiteFailures = 0;
    let suiteErrors = 0;
    let suiteSkipped = 0;
    let suiteTimeSec = 0;
    const cases: string[] = [];

    for (const step of steps) {
      const classname = `${step.method} ${step.name}`;
      const stepTimeSec = (step.totalAttemptDurationMs ?? step.timeMs ?? 0) / 1000;
      suiteTimeSec += stepTimeSec;
      const tests = step.testResults || [];
      const failedExtractors = (step.extractedOutputs || [])
        .filter((o) => !o.matched)
        .map((o) => `${o.key}: ${o.error || 'missing'}`);

      if (step.status === 'skipped') {
        suiteTests += 1;
        suiteSkipped += 1;
        cases.push(
          `    <testcase classname="${escapeXml(classname)}" name="${escapeXml(step.name)}" time="0"><skipped message="${escapeXml(step.skippedReason || step.errorMessage || 'Skipped')}" /></testcase>`
        );
        continue;
      }

      if (tests.length === 0) {
        suiteTests += 1;
        if (step.status === 'error') {
          suiteErrors += 1;
          const msg = step.scriptError || step.errorMessage || 'Step execution error';
          cases.push(
            `    <testcase classname="${escapeXml(classname)}" name="${escapeXml(step.name)}" time="${stepTimeSec.toFixed(3)}"><error message="${escapeXml(msg)}">${escapeXml(msg)}</error></testcase>`
          );
        } else if (step.status === 'failed') {
          suiteFailures += 1;
          const msg =
            step.errorMessage ||
            (failedExtractors.length > 0
              ? `Extractor failure: ${failedExtractors.join('; ')}`
              : `HTTP ${step.httpStatus || 0} ${step.statusText || 'Step failed'}`.trim());
          cases.push(
            `    <testcase classname="${escapeXml(classname)}" name="${escapeXml(`${step.name} (${step.httpStatus || 0})`)}" time="${stepTimeSec.toFixed(3)}"><failure message="${escapeXml(msg)}">${escapeXml(msg)}</failure></testcase>`
          );
        } else {
          cases.push(
            `    <testcase classname="${escapeXml(classname)}" name="${escapeXml(`${step.name} (${step.httpStatus || 0})`)}" time="${stepTimeSec.toFixed(3)}" />`
          );
        }
        continue;
      }

      for (const t of tests) {
        suiteTests += 1;
        const tTime = ((t.durationMs ?? 0) / 1000).toFixed(3);
        if (t.passed) {
          cases.push(
            `    <testcase classname="${escapeXml(classname)}" name="${escapeXml(t.name)}" time="${tTime}" />`
          );
        } else {
          suiteFailures += 1;
          const msg = t.error || 'Assertion failed';
          cases.push(
            `    <testcase classname="${escapeXml(classname)}" name="${escapeXml(t.name)}" time="${tTime}"><failure message="${escapeXml(msg)}">${escapeXml(msg)}</failure></testcase>`
          );
        }
      }

      if (step.status === 'error') {
        suiteTests += 1;
        suiteErrors += 1;
        const msg = step.scriptError || step.errorMessage || 'Script/request error';
        cases.push(
          `    <testcase classname="${escapeXml(classname)}" name="${escapeXml(`${step.name} (step error)`)}" time="${stepTimeSec.toFixed(3)}"><error message="${escapeXml(msg)}">${escapeXml(msg)}</error></testcase>`
        );
      } else if (step.status === 'failed' && (failedExtractors.length > 0 || step.errorMessage)) {
        const anyFailedTest = tests.some((t) => !t.passed);
        if (!anyFailedTest || failedExtractors.length > 0) {
          suiteTests += 1;
          suiteFailures += 1;
          const msg =
            failedExtractors.length > 0
              ? `Extractor failure: ${failedExtractors.join('; ')}`
              : step.errorMessage || 'Step failed';
          cases.push(
            `    <testcase classname="${escapeXml(classname)}" name="${escapeXml(`${step.name} (${failedExtractors.length > 0 ? 'extractor' : 'step'})`)}" time="${stepTimeSec.toFixed(3)}"><failure message="${escapeXml(msg)}">${escapeXml(msg)}</failure></testcase>`
          );
        }
      }
    }

    totalTests += suiteTests;
    totalFailures += suiteFailures;
    totalErrors += suiteErrors;
    totalSkipped += suiteSkipped;

    suiteXmlBlocks.push(
      `  <testsuite name="${escapeXml(`${safe.title} - Iteration ${iterNum}`)}" tests="${suiteTests}" failures="${suiteFailures}" errors="${suiteErrors}" skipped="${suiteSkipped}" time="${suiteTimeSec.toFixed(3)}" timestamp="${escapeXml(safeIsoTimestamp(safe.startedAt))}">\n${cases.join('\n')}\n  </testsuite>`
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="${escapeXml(safe.title)}" tests="${totalTests}" failures="${totalFailures}" errors="${totalErrors}" skipped="${totalSkipped}" time="${((Number(safe.durationMs) || 0) / 1000).toFixed(3)}">\n${suiteXmlBlocks.join('\n')}\n</testsuites>\n`;
}

/**
 * Generates a concise, PR/Slack-ready Markdown summary for a ChainedRunReport.
 */
export function exportChainedReportMarkdown(report: ChainedRunReport): string {
  const safe = sanitizeChainedReportForStorageOrExport(report);
  const overallPassed =
    safe.stepsErrored === 0 && safe.stepsFailed === 0 && safe.testsFailed === 0;
  const durationSec = ((Number(safe.durationMs) || 0) / 1000).toFixed(2);
  const failedSteps = (safe.steps || []).filter(
    (s) => s.status === 'failed' || s.status === 'error'
  );

  const lines: string[] = [
    `## AirREST Chained Run Report: ${safe.title}`,
    '',
    `- **Outcome**: \`${overallPassed ? 'ALL PASSED' : 'FAILURES DETECTED'}\` (Status: \`${String(safe.status).toUpperCase()}\`)`,
    `- **Started**: \`${safeIsoTimestamp(safe.startedAt)}\` | **Duration**: \`${durationSec}s\` | **Iterations**: \`${safe.completedIterations}/${safe.plannedIterations}\``,
  ];
  if (safe.earlyExitReason) {
    lines.push(`- **Early Exit**: ${safe.earlyExitReason}`);
  }
  if (safe.stopReason) {
    lines.push(`- **Stop Reason**: ${safe.stopReason}`);
  }

  lines.push(
    '',
    '### Summary',
    '',
    '| Metric | Value |',
    '| --- | ---: |',
    `| Steps Executed | ${safe.totalStepsExecuted} |`,
    `| Passed / Warned / Failed / Errored / Skipped | ${safe.stepsPassed} / ${safe.stepsWarned} / ${safe.stepsFailed} / ${safe.stepsErrored} / ${safe.stepsSkipped} |`,
    `| Assertions Passed / Failed | ${safe.testsPassed} / ${safe.testsFailed} |`,
    `| Avg Response Time | ${safe.avgResponseTimeMs} ms |`
  );

  if (failedSteps.length === 0) {
    lines.push('', 'No failed or errored steps.');
  } else {
    lines.push('', '### Failed & Errored Steps', '', '| Iter | Step | Outcome | HTTP | Details |', '| ---: | --- | --- | ---: | --- |');
    for (const step of failedSteps.slice(0, MAX_MARKDOWN_FAILURE_ROWS)) {
      const failedExtractors = (step.extractedOutputs || [])
        .filter((o) => !o.matched)
        .map((o) => `${o.key}: ${o.error || 'missing'}`);
      const failedTests = (step.testResults || [])
        .filter((t) => !t.passed)
        .map((t) => (t.error ? `${t.name}: ${t.error}` : t.name));
      const detail =
        step.scriptError ||
        step.errorMessage ||
        (failedExtractors.length > 0
          ? `Extractors: ${failedExtractors.join('; ')}`
          : failedTests.length > 0
            ? failedTests.join('; ')
            : step.statusText || step.status);
      lines.push(
        `| ${step.iteration} | \`${mdCell(step.method)}\` ${mdCell(step.name)} | ${String(step.status).toUpperCase()} | ${step.httpStatus > 0 ? step.httpStatus : '-'} | ${mdCell(detail)} |`
      );
    }
    if (failedSteps.length > MAX_MARKDOWN_FAILURE_ROWS) {
      lines.push('', `_...and ${failedSteps.length - MAX_MARKDOWN_FAILURE_ROWS} more failed/errored steps._`);
    }
  }

  return `${lines.join('\n')}\n`;
}

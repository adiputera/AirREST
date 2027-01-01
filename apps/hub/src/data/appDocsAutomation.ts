/**
 * AirREST documentation section: Automation & Testing.
 */

import type { DocSection } from '../types/docs';

export const APP_DOCS_AUTOMATION_SECTIONS: readonly DocSection[] = [
  {
    id: 'automation-testing',
    title: 'Automation & Testing',
    items: [
      {
        id: 'scripting',
        title: 'Pre-request & Test Scripts',
        summary:
          'Run JavaScript before sending a request or after receiving a response to generate values, chain tokens, and assert API behavior.',
        description: [
          'Scripts run inside an isolated sandbox supporting the pm.* API, legacy postman.* helpers, and built-in CryptoJS utilities. If a pre-request script throws an error or times out, HTTP dispatch is aborted safely.',
          'Post-response scripts can assert status codes and payloads with pm.test() and pm.expect(), log to the session console, and save extracted values back into your active environment or collection variables.',
        ],
        details: [
          {
            title: 'Supported script APIs',
            items: [
              {
                label: 'Variables',
                detail:
                  'pm.environment (get/set/unset/has/toObject), pm.collectionVariables (get/set/unset/has/clear/toObject), pm.variables (get/set/has/replaceIn/toObject), and pm.iterationData (get/has/toObject/unset/clear).',
              },
              {
                label: 'Request inspection & mutation',
                detail:
                  'pm.request.method, pm.request.url & url.query, pm.request.headers, pm.request.body, and pm.request.auth (use/update/clear for ephemeral per-run overrides).',
              },
              {
                label: 'Response & assertions',
                detail:
                  'pm.response.code, status, headers, json(), text(), to.have.status(code), pm.test(name, fn), and pm.expect(actual).',
              },
              {
                label: 'Sub-requests, cookies & flow',
                detail:
                  'pm.sendRequest(req, cb) (callback or await), pm.cookies & pm.cookies.jar(), pm.response.cookies, pm.info, pm.execution.skipRequest(), and pm.execution.setNextRequest().',
              },
              {
                label: 'Crypto & console',
                detail:
                  'Built-in CryptoJS (AES, DES, TripleDES, SHA256, SHA512, MD5, HMAC, Utf8/Hex/Base64/Latin1), console.log/info/warn/error/debug, and legacy postman.* helpers.',
              },
            ],
          },
          {
            title: 'Execution limits',
            items: [
              {
                label: 'Timeouts',
                detail:
                  '2,000 ms script turn timeout; async scripts using pm.sendRequest() allow up to 15 seconds total (10 seconds per sub-request, max 5 http/https sub-requests per script).',
              },
              {
                label: 'Payload bounds',
                detail:
                  'Up to 256 KiB script source, 1 MiB serialized variables, 2 MiB response body passed into scripts, and 100 console entries (64 KiB) per script.',
              },
            ],
          },
        ],
        howToUse: [
          'Open a request’s Pre-request tab to run code before dispatch, or Tests / Post-response to assert results after receiving a response.',
          'Use the one-click snippet buttons (Save Auth Token to Env, Set Env from JSON, Status 200 Check) to insert starter scripts.',
          'Click Send and open Test Results or Scripts in the Response Inspector to review assertions, console logs, sub-request traces, and updated variables.',
        ],
        example: {
          label: 'Example post-response script',
          code: 'pm.test("Status is 200", () => {\n  pm.response.to.have.status(200);\n});\n\nconst data = pm.response.json();\nif (data.token) {\n  pm.environment.set("token", data.token);\n}',
        },
        tips: [
          'Updating variables via pm.environment.set() or pm.collectionVariables.set() modifies local Current Values without overwriting shared Initial Values.',
          'Console output is session-only and never included in history, saved examples, or exports.',
        ],
      },
      {
        id: 'response-inspector',
        title: 'Response Inspector',
        summary:
          'Inspect formatted bodies, headers, cookies, images, binary downloads, test results, and connection diagnostics.',
        description: [
          'Every response displays its HTTP status code, elapsed round-trip time (ms), and payload size. If a request fails due to a network issue or an untrusted self-signed HTTPS certificate, AirREST shows clear troubleshooting guidance and a Retry button.',
        ],
        details: [
          {
            title: 'Supported preview formats & tabs',
            items: [
              {
                label: 'Text & structured views',
                detail:
                  'Pretty and Raw views for JSON, XML, HTML, CSV, and plain text with syntax highlighting and Collapse / Expand code folding.',
              },
              {
                label: 'Images & binary files',
                detail:
                  'Inline image preview for webp, png, jpeg, gif, svg, and avif (with dimensions), plus a Binary File Card with one-click download and automatic filename/extension detection.',
              },
              {
                label: 'Inspector tabs',
                detail:
                  'Body, Headers, Cookies (appears automatically when Set-Cookie headers are present), Test Results, and Scripts / Console.',
              },
              {
                label: 'Memory limits',
                detail:
                  '10 MiB max streamed response per request and a 128 MiB in-memory raw-body budget across open tabs and history (responses clear on app restart).',
              },
            ],
          },
        ],
        howToUse: [
          'After clicking Send, switch between Body, Headers, Cookies, Test Results, and Scripts.',
          'Toggle Pretty or Raw in the Body viewer and use Collapse / Expand to fold large JSON or XML payloads.',
          'Click Copy to copy the body, Save as Example to attach it to the request, or Download to save binary or text responses.',
          'Click Maximize to inspect large payloads in a full-screen dialog.',
        ],
      },
      {
        id: 'functional-runner',
        title: 'Functional Collection Runner',
        summary:
          'Execute all requests in a collection, folder, or single request sequentially with iterations, CSV/JSON data files, and test reports.',
        description: [
          'The Functional Runner runs checked requests in order across one or more iterations. You can attach a CSV or JSON data file so each iteration binds different row values via {{column}} or pm.iterationData, set delays between steps, and branch with postman.setNextRequest() or pm.execution.setNextRequest().',
        ],
        details: [
          {
            title: 'Supported data files, options & exports',
            items: [
              {
                label: 'Data file formats',
                detail:
                  'CSV (.csv) and JSON array (.json) files; iteration count syncs automatically to the dataset rows and wraps sequentially if you run more iterations.',
              },
              {
                label: 'Run controls',
                detail:
                  'Iterations (1 to 10,000), Delay between requests (ms), Keep variable values, Fail on HTTP 4xx/5xx (off by default), Persist responses for a session, and Stop run on error (Never, On request or script error, or On any failed test).',
              },
              {
                label: 'Post-run actions & exports',
                detail:
                  'Re-run Failed steps (reusing chained variables and failed rows), plus Export as HTML, JSON, Markdown (.md / Copy Summary), JUnit XML (.xml), or Share (.airrest-report.json).',
              },
            ],
          },
        ],
        howToUse: [
          'Open the 3-dots menu on a collection or folder and choose Run Collection / Run Folder (or click Run on a request), then select Functional mode.',
          'Check the requests you want to execute and drag them to adjust execution order.',
          'Set Iterations, Delay (ms), Stop run on error, and optionally attach a CSV or JSON Data File.',
          'Optionally enable Persist responses for a session, Keep variable values, or Fail on HTTP 4xx/5xx.',
          'Click Start Run, inspect step assertions and console drawers, and use Re-run Failed or Export when finished.',
        ],
        tips: [
          'Manual Stop skips saving variable changes from Keep variable values so partial runs do not leave unexpected environment state.',
        ],
      },
      {
        id: 'chained-runner',
        title: 'Chained Runner (Multi-Step Pipelines)',
        summary:
          'Combine requests from any collection into reusable pipelines with visual response extractors, per-step overrides, conditions, retries, and polling.',
        description: [
          'Chained Runner lets you build multi-step workflows across multiple collections and save them under the Chains tab in the sidebar.',
          'Steps can pass values downstream using visual extractors without writing JavaScript, override individual request fields without modifying the source request, skip or exit early on conditions, and retry or poll until an endpoint reaches the expected state.',
        ],
        details: [
          {
            title: 'Supported step capabilities & exports',
            items: [
              {
                label: 'Response Extractors',
                detail:
                  'Extract values into {{variables}} from JSON Path (with interactive picker), Response Header, HTTP Status, or Regex.',
              },
              {
                label: 'Condition operators',
                detail:
                  'Run If or Skip If (with Skip & Continue or Early Exit) using ==, !=, contains, not contains, exists, not exists, >, >=, <, and <=.',
              },
              {
                label: 'Reliability & partial runs',
                detail:
                  'Per-step Request Overrides, Retry, Polling (with backoff interval), Continue on error, Run up to here, and Run from here (reusing cached session variables).',
              },
              {
                label: 'Data files & exports',
                detail:
                  'Supports Chain Initial Variables and CSV/JSON Data Files; exports as HTML, JSON, Markdown (.md / Copy Summary), JUnit XML (.xml), or Share (.airrest-report.json).',
              },
            ],
          },
        ],
        howToUse: [
          'Open the Chains tab in the sidebar to load a saved chain, or create a new chain and click Add Step to pick requests from any collection.',
          'Select any step to add Request Overrides, Response Extractors, Conditions (Run If / Skip If), or Retry / Polling rules.',
          'Optionally configure Chain Initial Variables or attach a CSV/JSON Data File.',
          'Click Run Chain to execute all enabled steps, or use Run up to here / Run from here on an individual step.',
          'Save the chain to reuse later, or export / share the finished report.',
        ],
        tips: [
          'Each step automatically displays badges showing which extracted {{variables}} it consumes from earlier steps.',
        ],
      },
      {
        id: 'performance-runner',
        title: 'Performance & Stress Runner',
        platformNote: 'High concurrency (up to 10,000 VUs): Desktop only',
        summary:
          'Benchmark APIs with Load Test profiles or Stress Test step-ups, live latency percentiles, SLA thresholds, and baseline comparisons.',
        description: [
          'Performance mode includes Load Test (shaping virtual users over time) and Stress Test (stepping up virtual users to locate Breaking Point, Saturation, and optional Recovery behavior).',
          'Mark authentication requests as Pre-run Setup (1x) so login runs once before load starts without skewing metrics, with optional periodic or HTTP 401 token refresh.',
        ],
        details: [
          {
            title: 'Supported profiles, limits & exports',
            items: [
              {
                label: 'Load Test profiles',
                detail:
                  'Fixed, Ramp up, Spike, Peak, and draggable Staircase (Stepping) profiles (up to 12 visual steps), with configurable Virtual Users, Base Load, Duration, and Think Time.',
              },
              {
                label: 'Stress Test controls',
                detail:
                  'Start VUs, Step +VUs, Hold / Step, Max VUs (up to 60 steps / 3,600s max), optional cool-down Recovery phase, and rolling-window auto-stop on error rate or P95 latency.',
              },
              {
                label: 'Platform VU ceilings',
                detail:
                  'Desktop: up to 10,000 VUs on pure HTTP tests. Browser runtimes: max 30 VUs (smoke checks). Mobile (Android/iOS): max 15 VUs (smoke preview only).',
              },
              {
                label: 'Data files & SLA rules',
                detail:
                  'CSV and JSON data files with Sequential, Random, or Per-VU Partition modes, plus Pass test if SLA thresholds and side-by-side baseline comparison.',
              },
              {
                label: 'Export formats',
                detail:
                  'Standalone Interactive HTML (.html), JSON (.json), CSV Summary (.csv), CSV 1s Time-Series (.csv), Markdown (.md / Copy Summary), and Share (.airrest-report.json).',
              },
            ],
          },
        ],
        howToUse: [
          'Open a collection, folder, or request in the Runner and switch to Performance mode.',
          'Pick Load Test or Stress Test, then set Virtual Users, duration (or step-up parameters), and optional Think Time.',
          'Optionally mark a login request as Pre-run Setup (1x), attach a CSV/JSON data file, or add SLA thresholds under Pass test if.',
          'Click Start Test to watch live Req/s, Max Req/s, Avg, P90, P95, P99, and error rate charts.',
          'Review the Errors tab, compare against a past run or imported baseline, and export when complete.',
        ],
        tips: [
          'Use AirREST Desktop for real load or stress benchmarks; mobile and browser runtimes are intended for quick smoke previews only.',
          'Only run load or stress tests against systems you own or have permission to benchmark.',
        ],
      },
      {
        id: 'reports-sharing',
        title: 'Reports & Sharing',
        summary:
          'Export standalone reports, copy Markdown summaries, print to PDF, share redacted .airrest-report.json bundles, or sync reports to Cloud.',
        description: [
          'Finished Functional, Chained, and Performance runs are stored in local workspace history (up to 25 performance runs per workspace). Sensitive URL credentials and secret query parameters are redacted automatically before saving or sharing.',
          'In Cloud Mode, you can manually click Sync to Cloud on any finished run so teammates can review reports and compare baselines without bloating automatic sync pulls.',
        ],
        details: [
          {
            title: 'Supported report formats & cloud rules',
            items: [
              {
                label: 'Standalone HTML (.html)',
                detail:
                  'Interactive single-file report for Functional, Chained, and Performance runs with light-mode print styles for Print → Save as PDF.',
              },
              {
                label: 'JSON, CSV, Markdown & JUnit XML',
                detail:
                  'JSON and Markdown (.md + clipboard summary) across all runners; JUnit XML (.xml) for Functional & Chained CI pipelines; CSV Summary and CSV 1s Time-Series for Performance.',
              },
              {
                label: 'Shareable bundle (.airrest-report.json)',
                detail:
                  'Redacted portable file that imports via Import or the Runner’s Runs menu. Opens in a Session-Only read-only tab if no matching collection/chain exists locally, with an Attach option.',
              },
              {
                label: 'Cloud Report Sync limits',
                detail:
                  'Sanitized summary only (zero raw request/response bodies), up to 4 MiB JSON (2 MiB compressed), default retention of 50 reports per scope per kind, respecting project RBAC and collection min_role.',
              },
            ],
          },
        ],
        howToUse: [
          'Open a finished run inside the Runner or select a previous run from Runs History.',
          'Open the Export menu to save HTML, JSON, CSV, JUnit XML, or Markdown, or click Copy Markdown Summary.',
          'Choose Share (.airrest-report.json) to send a portable redacted report file to a teammate.',
          'To open a shared report file, import it via Import or the Runner’s Runs menu.',
          'In Cloud Mode, click Sync to Cloud on a finished run to publish a sanitized summary to your active workspace or team project.',
        ],
      },
    ],
  },
];

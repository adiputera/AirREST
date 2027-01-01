/**
 * AirREST documentation sections: Getting Started and Building Requests.
 */

import type { DocSection } from '../types/docs';

export const APP_DOCS_CORE_SECTIONS: readonly DocSection[] = [
  {
    id: 'getting-started',
    title: 'Getting Started',
    items: [
      {
        id: 'overview',
        title: 'Overview & Platforms',
        summary:
          'AirREST is an API client for building, organizing, testing, and sharing HTTP requests across desktop, mobile, and browser runtimes.',
        description: [
          'You can use AirREST completely offline on your own device, or sign in to a self-hosted AirREST Hub backend to synchronize collections, environments, and reports with your team.',
          'Each runtime shares the same core studio interface while exposing platform-appropriate network and security capabilities.',
        ],
        details: [
          {
            title: 'Supported platforms',
            items: [
              {
                label: 'Desktop App (Windows, macOS, Linux)',
                detail:
                  'Full offline and cloud studio with mTLS client certificates, custom HTTP/HTTPS proxy rules, NTLM auth, per-request redirect and TLS controls, high-concurrency load/stress testing (up to 10,000 VUs), OS credential storage, and automatic updates. Distributed as .exe/.msi, .dmg/.app.tar.gz, and .AppImage/.deb/.rpm.',
              },
              {
                label: 'Android App',
                detail:
                  'Offline and cloud workspaces, local request defaults (redirects and TLS bypass), encrypted device credential storage, smoke-level runner checks (up to 15 VUs), and in-app APK update checks.',
              },
              {
                label: 'iOS App (Self-build only)',
                detail:
                  'Native mobile client with offline and cloud workspaces, local credential protection, and native in-app browser authentication callbacks. Must be built and installed from source with Xcode on macOS (direct web sideloading is not supported on iOS).',
              },
              {
                label: 'Browser Extension (Full & Offline editions)',
                detail:
                  'Lightweight browser studio available in Full (Cloud + Offline) and 100% Offline editions with direct HTTP/HTTPS request sending and smoke-level runner checks (up to 30 VUs).',
              },
            ],
          },
        ],
        howToUse: [
          'Install the Desktop app or Android APK from the Hub landing page, install the mobile build, or load the Browser Extension in your browser.',
          'Launch AirREST and choose whether to start in an Offline Workspace or sign in to Cloud Sync Mode.',
          'Create a new request tab, enter an endpoint URL such as https://httpbin.org/get, and click Send.',
          'Save useful requests into a Collection so you can organize them, reuse them later, or run them as a suite.',
        ],
        tips: [
          'No account is required for Offline Mode — your collections, environments, chains, and history remain on your device.',
          'On the Hub landing page, pick the platform tab matching your operating system and use the SHA-256 copy control to verify downloaded installers.',
        ],
      },
      {
        id: 'workspaces-sync',
        title: 'Workspaces, Cloud Sync & Session Lock',
        summary:
          'Keep unrelated API projects separate with isolated offline workspaces, personal cloud workspaces, and shared team projects.',
        description: [
          'Each workspace keeps its own collections, environments, saved chains, open tabs, and request history so switching projects never mixes up your work.',
          'In Cloud Sync Mode, changes pull automatically when you launch AirREST and use version checks to prevent accidental overwrites. If two teammates edit the same item or environment concurrently, AirREST opens a side-by-side comparison so you can decide what to keep. If an open request, folder, or collection is deleted remotely, the open tab stays available with a Deleted badge so you can re-save your edits elsewhere.',
        ],
        details: [
          {
            title: 'Workspace types',
            items: [
              {
                label: 'Offline Workspaces',
                detail:
                  'Stored locally on your device. Create, rename, clone, or delete workspaces anytime (the default offline workspace cannot be deleted).',
              },
              {
                label: 'Personal Cloud Workspaces',
                detail:
                  'Private workspaces synced to your account so your own collections and environments follow you across devices.',
              },
              {
                label: 'Team Projects',
                detail:
                  'Shared cloud workspaces managed in AirREST Hub with project role badges (Admin, Maintainer, Contributor, or Reader) and optional minimum-role restrictions per collection and environment.',
              },
            ],
          },
          {
            title: 'Cloud session & offline lock behavior',
            items: [
              {
                label: 'Session renewal',
                detail:
                  'Access sessions renew automatically while your rolling refresh session remains valid (default 1-hour access token and 7-day rolling refresh token).',
              },
              {
                label: 'Soft Lock (Cloud Workspace Lock)',
                detail:
                  'Triggered when the offline grace window expires (default 60 minutes), startup verification fails while required, or a system clock rollback is detected. Displays a countdown before cached cloud data clears and warns if unsaved edits or pending sync changes exist.',
              },
              {
                label: 'Hard Wipe & Revocation',
                detail:
                  'If the offline hard-wipe window expires (default 24 hours) or your account/session is revoked, cached cloud data and tokens are cleared while offline workspaces remain untouched.',
              },
            ],
          },
        ],
        howToUse: [
          'Open the Scope Switcher in the top header to switch between Offline Workspaces, Personal Cloud Workspaces, and Team Projects.',
          'To create, rename, clone, or delete a workspace, open the Scope Switcher menu and choose the corresponding action.',
          'In Cloud Mode, click the Sync button in the header whenever you want to pull updates immediately.',
          'If the Cloud Workspace Lock screen appears while offline, reconnect and click Verify to resume, switch to an Offline Workspace while Cloud stays locked, or choose Sign Out & Clear Cloud Cache.',
          'To edit your profile, change your password, or sign out, open the user menu on the right side of the header.',
        ],
        tips: [
          'If an imported collection times out before finishing cloud sync, it stays marked as pending in the sidebar with a one-click retry action.',
        ],
      },
    ],
  },
  {
    id: 'building-requests',
    title: 'Building Requests',
    items: [
      {
        id: 'request-builder',
        title: 'Request Builder & Tabs',
        summary:
          'Build and send HTTP requests across multiple tabs with live URL syncing, undo/redo history, and unsaved-change protection.',
        description: [
          'Each request tab remembers its last active section, maintains up to 50 in-memory undo/redo snapshots, and caches its latest response while the tab remains open during your session.',
          'Query parameters typed into the URL bar stay synchronized in both directions with the Params table, and path placeholders like :userId appear automatically as editable Path Variables. Tabs with unsaved edits show a dot indicator and prompt before closing.',
        ],
        details: [
          {
            title: 'Supported HTTP methods & editor tabs',
            items: [
              {
                label: 'HTTP methods',
                detail: 'GET, POST, PUT, PATCH, DELETE, HEAD, and OPTIONS.',
              },
              {
                label: 'Request tabs',
                detail:
                  'Overview (Markdown description & metadata), Params (Query Params & Path Variables), Headers (with standard HTTP header autocomplete), Auth, Body, Pre-request, Tests / Post-response, and Settings.',
              },
              {
                label: 'Bulk Edit format',
                detail:
                  'Available on Query Params, Headers, and x-www-form-urlencoded bodies using key: value lines (prefix any line with // to keep it disabled).',
              },
              {
                label: 'Safety limits',
                detail:
                  'Default 300,000 ms (5-minute) request timeout (configurable from 0 to 600,000 ms), 10 MiB streamed response limit, and on-demand Cancel for in-flight requests.',
              },
            ],
          },
          {
            title: 'Save & conflict rules',
            items: [
              {
                label: 'Save vs Save As',
                detail:
                  'Save updates the source request in place. Save As saves a standalone copy into the same or another collection/folder without altering the original.',
              },
              {
                label: 'Method + name conflict check',
                detail:
                  'Same name with different HTTP methods (for example GET token and POST token) can coexist. Saving an identical method and name prompts you to Save Copy or Replace.',
              },
            ],
          },
        ],
        howToUse: [
          'Click the + button in the tab bar to open a new request tab.',
          'Select an HTTP method and enter your target URL (for example https://api.example.com/users/:id?active=true).',
          'Use the Params and Headers tabs to add or toggle values, or switch to Bulk Edit to paste multiple lines at once.',
          'Press Ctrl + Enter (Cmd + Enter on macOS) or click Send to run the request, and click Cancel to abort a running request.',
          'Press Ctrl + S (Cmd + S on macOS) to save to a collection, or use Save As to save a copy elsewhere.',
        ],
        tips: [
          'Right-click a tab to duplicate it, close other tabs, close tabs to the right, or close all tabs; middle-click closes a tab immediately.',
          'Drag the horizontal divider between the Request and Response panels to resize them, double-click to reset, or collapse the Request section to expand the Response panel.',
        ],
      },
      {
        id: 'body-payload',
        title: 'Request Body & Payload Builder',
        summary:
          'Send JSON, XML, GraphQL, form-data, URL-encoded forms, plain text, or binary file uploads using raw code editing or a visual tree builder.',
        description: [
          'Raw mode provides line numbers, code folding, Beautify formatting, and Tab / Shift + Tab indentation. JSON mode also allows single-line (//) and block (/* */) comments while editing — comments and resulting trailing commas are stripped automatically before sending or exporting.',
          'For JSON and XML payloads, you can switch freely between Builder (a structured visual tree), Result Preview, and Raw without losing template variables like {{userId}}.',
        ],
        details: [
          {
            title: 'Supported request body formats',
            items: [
              {
                label: 'none',
                detail: 'Sends no request body.',
              },
              {
                label: 'raw (JSON / XML / Text / HTML)',
                detail:
                  'Code editor with syntax highlighting, code folding, Beautify JSON / Beautify XML, and automatic Content-Type preview.',
              },
              {
                label: 'JSON & XML Payload Builder',
                detail:
                  'Visual tree supporting Object or List roots, nested objects/lists, and typed fields: string, number, boolean, date (ISO-8601, Date Only YYYY-MM-DD, or Unix timestamp), list, object, null, plus XML attribute toggling and automatic entity escaping.',
              },
              {
                label: 'graphql',
                detail:
                  'Split-pane editor for GraphQL Query/Mutation and JSON Variables with Prettify Query and Beautify Variables actions (automatically sends JSON over POST).',
              },
              {
                label: 'x-www-form-urlencoded',
                detail:
                  'Key-value table and Bulk Edit mode (key: value or key=value) with automatic URL encoding.',
              },
              {
                label: 'multipart/form-data',
                detail:
                  'Mix text fields and file attachments with an optional per-field Content-Type column (Auto by default, useful for JSON metadata parts alongside files).',
              },
              {
                label: 'binary',
                detail:
                  'Attach a single raw file (images, PDFs, archives, or binary payloads) with filename, size, and MIME type display.',
              },
            ],
          },
        ],
        howToUse: [
          'Open the Body tab inside a request and choose the format your endpoint expects.',
          'For JSON or XML, type directly in Raw mode or switch to Builder to assemble fields visually and check Result Preview.',
          'Press Ctrl + / (Cmd + / on macOS) in JSON to comment or uncomment lines without deleting them.',
          'For multipart uploads, switch row types between Text and File and optionally set a per-row Content-Type.',
          'Click the maximize button on the editor toolbar to work in a full-screen dialog for large payloads.',
        ],
        tips: [
          'If you add a manual Content-Type header alongside multipart/form-data, AirREST displays a precedence warning because multipart requests normally generate their own boundary header.',
        ],
      },
      {
        id: 'curl-import',
        title: 'cURL Import & Quick Copy',
        summary:
          'Turn terminal or browser DevTools cURL commands into editable request tabs in one paste, or copy any request back out as cURL or .http.',
        description: [
          'Pasting a cURL command opens a brand-new request tab without modifying your current tab and automatically focuses the most relevant editor section (Body, Params, Headers, or Auth).',
          'You can also export any request as a shell-ready cURL command or a .http snippet with resolved variables and an optional Redact toggle.',
        ],
        details: [
          {
            title: 'Supported cURL syntax & flags',
            items: [
              {
                label: 'Methods & URLs',
                detail:
                  '-X / --request, -I / --head, -G / --get, query parameters, :param path variables, and multi-line \\ or ^ continuations.',
              },
              {
                label: 'Headers, Cookies & Metadata',
                detail:
                  '-H / --header, -b / --cookie, -A / --user-agent, -e / --referer, plus ANSI-C $\'...\' strings and escaped quotes.',
              },
              {
                label: 'Payloads & Forms',
                detail:
                  '-d / --data, --data-raw, --data-binary, --data-urlencode, --data-ascii, --json, and -F / --form (including ;type= per-field Content-Type).',
              },
              {
                label: 'Authentication flags',
                detail:
                  '--oauth2-bearer, -u / --user (Basic Auth), --digest -u (Digest Auth), and --ntlm -u (NTLM Auth).',
              },
            ],
          },
        ],
        howToUse: [
          'Copy a cURL command from your terminal, API docs, or browser DevTools (Copy as cURL).',
          'Paste it into the URL bar, press Ctrl + V (Cmd + V on macOS) anywhere in AirREST, or open Import → cURL.',
          'Review the populated method, URL, headers, auth, and body, then click Send.',
          'To share a request, click Copy as cURL or Copy as .http in the request toolbar, and enable Redact to replace credentials with <REDACTED>.',
        ],
        example: {
          label: 'Sample cURL command',
          code: 'curl -X POST "https://httpbin.org/post" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"name":"tester"}\'',
        },
      },
      {
        id: 'overview-docs',
        title: 'Overview & Markdown Notes',
        summary:
          'Document collections, folders, and individual requests with formatted Markdown descriptions and audit timestamps.',
        description: [
          'Clicking any collection or folder in the sidebar opens a dedicated tab with an Overview view and a Requests list. Individual requests include an Overview tab at the left end of the editor bar.',
          'Overview panels show creation and last-modified timestamps (with actor names and emails in Cloud Mode), version number, access scope or minimum role, and a Markdown editor with a formatting toolbar.',
        ],
        details: [
          {
            title: 'Supported Markdown formatting',
            items: [
              {
                label: 'Structure & text',
                detail:
                  'Headings (H1–H3), paragraphs, bold, italic, strikethrough, blockquotes, horizontal rules, bullet lists, numbered lists, and task checklists.',
              },
              {
                label: 'Code, tables & links',
                detail:
                  'Inline code, fenced code blocks (with one-click copy), tables, and safe http:, https:, and mailto: links (raw HTML and external images are blocked for safety).',
              },
            ],
          },
        ],
        howToUse: [
          'Click a collection or folder name in the sidebar to open its Overview tab, or open the Overview tab inside any request.',
          'Click Edit on the description panel and write Markdown using the formatting toolbar or plain syntax.',
          'Switch to Preview to verify formatting before saving.',
          'Click Save on collections or folders (or press Ctrl + S / Cmd + S on requests).',
        ],
        tips: [
          'Descriptions round-trip cleanly when importing or exporting Postman v2.1 collections.',
          'Use the Requests subtab inside a collection or folder tab to filter child endpoints or quickly add new requests and folders.',
        ],
      },
    ],
  },
];

/**
 * AirREST documentation sections: Organizing & Variables and Auth & Security.
 */

import type { DocSection } from '../types/docs';

export const APP_DOCS_ORGANIZING_SECTIONS: readonly DocSection[] = [
  {
    id: 'organizing-variables',
    title: 'Organizing & Variables',
    items: [
      {
        id: 'collections',
        title: 'Collections & Folders',
        summary:
          'Organize requests into nested folders, rename items inline, search across your workspace, and configure collection minimum-role access.',
        description: [
          'The Collections tab in the sidebar displays your collections, nested folders, requests, and saved examples. Collections start collapsed and automatically expand only the path containing your active saved request so large projects stay easy to navigate.',
          'In Team Projects, Project Maintainers and Admins can set a minimum role on each collection so sensitive APIs are only accessible to authorized team members.',
        ],
        details: [
          {
            title: 'Structure, permissions & limits',
            items: [
              {
                label: 'Collection & folder actions',
                detail:
                  'Create requests and nested subfolders, inline rename, expand/collapse all, run in Functional or Performance mode, export, move, duplicate, set permissions, and delete.',
              },
              {
                label: 'Minimum role access (Team Projects)',
                detail:
                  'Restrict a collection to Reader (All Members), Contributor+, Maintainer+, or Admin Only via the collection 3-dots menu or AirREST Hub.',
              },
              {
                label: 'Name & nesting limits',
                detail: 'Up to 150 characters per item name and up to 32 folder nesting levels.',
              },
            ],
          },
        ],
        howToUse: [
          'Click + New Collection in the sidebar to create a collection.',
          'Open the 3-dots menu on any collection, folder, or request to add items, expand/collapse all, rename, set permissions, or run it.',
          'Double-click a collection, folder, or request name to rename it inline (Enter to save, Escape to cancel).',
          'Type in the sidebar search box to filter across collection names, folders, request names, HTTP methods, and URLs.',
          'In a Team Project, open a collection’s 3-dots menu and select Permission to change its minimum role.',
        ],
        tips: [
          'Drag the right border of the sidebar on desktop screens to resize it; double-click the handle to restore the default width.',
        ],
      },
      {
        id: 'move-reorder',
        title: 'Move & Reorder',
        summary:
          'Reorder requests and folders with drag-and-drop inside a collection, or move collections, folders, and requests cleanly across targets.',
        description: [
          'AirREST separates quick intra-collection drag-and-drop reordering from explicit Move dialogs so you never accidentally drop items into the wrong collection or create circular folder loops.',
          'In Cloud Mode, moving folders or requests across collections runs atomically on the server while keeping open tabs, unsaved edits, cached responses, and undo history intact.',
        ],
        details: [
          {
            title: 'Supported move & reorder operations',
            items: [
              {
                label: 'Drag-and-drop (same collection)',
                detail:
                  'Drag requests or folders up/down to reorder siblings (blue drop line indicator) or drop them directly onto a folder to nest them inside. Cross-collection drops and dropping a folder into its own descendants are blocked.',
              },
              {
                label: 'Move Request / Move Folder',
                detail:
                  'Relocates an individual request or an entire folder (with all nested subfolders and requests) to the root or any target subfolder of the same or another collection in the active workspace.',
              },
              {
                label: 'Move Collection',
                detail:
                  'Relocates an entire collection between Offline Workspaces, from an Offline Workspace into a Personal or Team Cloud Project, or across eligible Cloud Projects and Teams.',
              },
              {
                label: 'Feature Policy & permissions',
                detail:
                  'Moving cloud collections requires write access on source and target scopes and requires the global Move Collection toggle to be enabled in Hub Feature Policy.',
              },
            ],
          },
        ],
        howToUse: [
          'To reorder within the same collection, drag any request or folder to a new position or directly over a target folder.',
          'To move a request or folder across folders or collections, open its 3-dots menu, choose Move Request or Move Folder, select the target collection and folder, and confirm.',
          'To move an entire collection to another workspace or project, open the collection’s 3-dots menu (or open Hub → Projects → Collections), choose Move Collection, pick the destination, and confirm.',
        ],
        tips: [
          'If Move Collection is disabled in Cloud Mode, check with your administrator whether the Move Collection control is turned off in Hub Feature Policy or whether your project role lacks write permission.',
        ],
      },
      {
        id: 'duplicate-items',
        title: 'Duplicate Collections, Items & Environments',
        summary:
          'Clone collections, folders, requests, or environments with fresh IDs inside the same workspace, across workspaces, or into a new collection.',
        description: [
          'Duplicating creates an independent copy with fresh IDs so you can experiment safely or seed a new project from an existing template without modifying the source.',
          'In Cloud Mode, duplicate operations are idempotent. If a network interruption occurs before the server response returns, AirREST shows a Pending Duplicate Needs Recovery banner so you can resume and reconcile without creating unintended extra copies.',
        ],
        details: [
          {
            title: 'Supported duplicate targets & safety rules',
            items: [
              {
                label: 'Duplicate Collection',
                detail:
                  'Copy to the same or another Offline Workspace, from Offline to Personal/Team Cloud (local binary/form-data file attachments are stripped with a warning), from Personal Cloud to Personal/Team Cloud, or across authorized Team Projects. Target minimum role is clamped automatically if your role in the destination project is lower.',
              },
              {
                label: 'Duplicate Folder / Duplicate Request',
                detail:
                  'Copy a request or an entire nested folder tree to the root or any subfolder of any writable collection in the active workspace, or create a brand-new destination collection inline inside the modal.',
              },
              {
                label: 'Duplicate Environment',
                detail:
                  'Copy an environment within the active workspace or across eligible workspaces and team projects (100-character name limit). Resets Current Values to Initial Values so personal local secrets are not copied.',
              },
              {
                label: 'Pending Duplicate Recovery',
                detail:
                  'If a cloud duplicate request loses connectivity mid-flight, reopen the modal and click Resume Pending Duplicate to verify whether the copy was created before retrying.',
              },
            ],
          },
        ],
        howToUse: [
          'To duplicate a collection, folder, or request, open its 3-dots menu in the sidebar and choose Duplicate.',
          'Enter the new name (or keep the generated copy name), pick the destination workspace, project, collection, or folder, and confirm.',
          'When duplicating a folder or request, optionally choose to create a new destination collection inline.',
          'To duplicate an environment, open Manage Environments from the header dropdown, select the environment, click Duplicate, pick the destination, and confirm.',
        ],
        tips: [
          'Duplicating requires write permission on both the source and the selected destination.',
        ],
      },
      {
        id: 'delete-recovery',
        title: 'Delete & Recovery',
        summary:
          'Remove collections, folders, requests, environments, chains, or workspaces safely with confirmation prompts, deleted-tab recovery, and Cloud soft-delete protection.',
        description: [
          'Destructive removals prompt for confirmation before deleting. In Cloud Mode, deleted teams, projects, workspaces, collections, requests, folders, and environments are soft-deleted first rather than purged immediately, allowing administrators to inspect them in Hub Trash.',
          'If a teammate deletes a synced request, folder, or collection while you have one of its requests open, AirREST keeps your tab open with a Deleted badge so your local edits and cached response are preserved and can be saved into another collection.',
        ],
        details: [
          {
            title: 'Deletion behavior & safeguards',
            items: [
              {
                label: 'Collections, Folders & Requests',
                detail:
                  'Deleted from the item’s 3-dots menu after confirmation. In Cloud Mode, deleting collections also respects the global Delete Collection toggle in Hub Feature Policy.',
              },
              {
                label: 'Deleted Request Tab Recovery',
                detail:
                  'When an open synced request (or its parent folder/collection) is removed remotely, the tab stays open with a Deleted badge so you can use Save As to keep your work.',
              },
              {
                label: 'Environments, Saved Examples & Chains',
                detail:
                  'Environments are deleted inside Manage Environments; Saved Examples from the sidebar or example viewer; Saved Chains from the Chains sidebar tab.',
              },
              {
                label: 'Workspaces',
                detail:
                  'Offline and Personal Cloud workspaces can be deleted from the Scope Switcher menu (the default offline workspace is protected and cannot be deleted).',
              },
              {
                label: 'Cloud Soft-Delete & Trash',
                detail:
                  'Soft-deleted cloud records appear in AirREST Hub → Trash and remain protected until they pass the configured Offline Safety Floor and retention policy.',
              },
            ],
          },
        ],
        howToUse: [
          'Open the 3-dots menu on a collection, folder, or request and click Delete, then confirm in the dialog.',
          'If an open tab shows a Deleted badge after a cloud sync, click Save As to save your local draft into another collection, or close the tab to discard it.',
          'To permanently purge aged soft-deleted cloud records, Superadmins can use AirREST Hub → Trash.',
        ],
        tips: [
          'If Delete is disabled on cloud collections, your administrator may have turned off Delete Collection in Hub Feature Policy or your role may be read-only.',
        ],
      },
      {
        id: 'history',
        title: 'Request History',
        summary:
          'Review previously sent requests with their HTTP method, status code, URL, and duration, and reopen any entry in one click.',
        description: [
          'Every request you dispatch is automatically recorded in the History tab of the sidebar. History is isolated per workspace so offline work, personal cloud workspaces, and team projects never mix entries.',
          'Clicking an entry reopens the request along with its captured response, making it easy to revisit ad-hoc requests or save them into a collection.',
        ],
        howToUse: [
          'Switch to the History tab in the sidebar.',
          'Use the sidebar search box to filter past requests by name, HTTP method, or URL.',
          'Click any history item to open it in a request tab.',
          'Click Clear All at the top of the History panel to clear history for the current workspace.',
        ],
        tips: [
          'To keep a request from History permanently, press Ctrl + S (Cmd + S on macOS) or click Save to store it inside a collection.',
        ],
      },
      {
        id: 'saved-examples',
        title: 'Saved Examples',
        summary:
          'Capture real HTTP responses next to a request as named, read-only examples that round-trip with Postman collections.',
        description: [
          'Saved Examples store both the received response (status, headers, and body) and an immutable snapshot of the request that produced it, keeping {{variable}} placeholders intact and removing JSON comments.',
          'They are useful for documenting expected payloads, error responses, and sample outputs directly alongside an endpoint.',
        ],
        details: [
          {
            title: 'Supported response types & limits',
            items: [
              {
                label: 'Eligible content types',
                detail: 'JSON, XML, XHTML, and HTML responses (HTML is always displayed safely as source code, never executed).',
              },
              {
                label: 'Size & count limits',
                detail:
                  'Example names up to 150 characters, up to 512 KiB per example, and up to 50 examples (or 2 MiB combined) per request.',
              },
              {
                label: 'Interoperability',
                detail:
                  'Imports and exports cleanly with Postman v2.0 / v2.1 collections and imports explicit response examples from Swagger / OpenAPI specs.',
              },
            ],
          },
        ],
        howToUse: [
          'Send a request that returns an eligible JSON, XML, XHTML, or HTML response.',
          'In the response toolbar, click Save as Example and enter a descriptive name.',
          'Expand the request in the sidebar to see its saved examples and click any example to open it in the read-only viewer.',
          'Use the example viewer or sidebar menu to rename or delete an example.',
        ],
      },
      {
        id: 'import-export',
        title: 'Import & Export',
        summary:
          'Import and export Postman collections and environments, Swagger / OpenAPI specs, .http files, cURL commands, and AirREST reports.',
        description: [
          'AirREST detects the format automatically when you select files, drag-and-drop them into the Import dialog, or paste raw text. You can import multiple files in a single mixed batch and review them in a checklist before confirming.',
          'If an imported collection or environment shares a name with an existing one, AirREST displays a visual difference breakdown (added, modified, and removed items) and lets you choose Import as Copy or Replace.',
        ],
        details: [
          {
            title: 'Supported import file types & formats',
            items: [
              {
                label: 'Accepted file extensions',
                detail: '.json, .yaml, .yml, .http, and .rest (plus raw pasted text or cURL commands).',
              },
              {
                label: 'Postman Collections (.json)',
                detail:
                  'Postman Collection v2.0 and v2.1 — preserves folders, descriptions, params, headers, auth (including inheritance), bodies, scripts, collection variables, and Saved Examples.',
              },
              {
                label: 'Postman Environments (.json)',
                detail:
                  'Standard Postman Environment files with variable diff previews when replacing an existing environment.',
              },
              {
                label: 'Swagger 2.0 & OpenAPI 3.0 / 3.1 (.json, .yaml, .yml)',
                detail:
                  'Creates {{baseUrl}} collection variables, tag-based folders with descriptions, :pathVar parameters, query/header rows, auth mappings, [Deprecated] notes, schema-generated request samples, explicit response Saved Examples, and opt-in per-server environments.',
              },
              {
                label: 'HTTP Client Files (.http, .rest)',
                detail:
                  'VS Code REST Client and JetBrains HTTP Client request files.',
              },
              {
                label: 'HTTP Client Environments (.json)',
                detail:
                  'http-client.env.json and http-client.private.env.json environment files.',
              },
              {
                label: 'AirREST Shared Reports (.airrest-report.json, .json)',
                detail:
                  'Portable Functional, Chained, and Performance report bundles exported from AirREST without altering existing collections or environments.',
              },
              {
                label: 'cURL commands (paste)',
                detail:
                  'Imported via Import → cURL, pasting into the URL bar, or pressing Ctrl + V / Cmd + V anywhere in AirREST.',
              },
            ],
          },
          {
            title: 'Supported export formats by target',
            items: [
              {
                label: 'Collection',
                detail:
                  'Postman Collection v2.1 (.json) or HTTP Client (.http / .rest, with toggles for variables, folder comments, and descriptions).',
              },
              {
                label: 'Folder or Single Request',
                detail:
                  'HTTP Client (.http / .rest), plus one-click Copy as cURL and Copy as .http in the request toolbar.',
              },
              {
                label: 'Environment',
                detail:
                  'Postman Environment (.json) or HTTP Client Environment (http-client.env.json — export a single environment or all environments in the workspace).',
              },
              {
                label: 'Saved Chain',
                detail: 'Chain JSON export from the Chains tab in the sidebar.',
              },
              {
                label: 'Runner Reports',
                detail:
                  'Standalone HTML (.html), JSON (.json), Markdown (.md), JUnit XML (.xml), CSV Summary & 1s Time-Series (.csv for Performance), and Shareable Bundle (.airrest-report.json).',
              },
            ],
          },
          {
            title: 'Import limits & privacy rules',
            items: [
              {
                label: 'File & batch limits',
                detail:
                  'Up to 50 files per batch, up to 16 MiB per file (or pasted text), and up to 64 MiB total per batch.',
              },
              {
                label: 'Secret protection & Feature Policy',
                detail:
                  'Exports always write shared Initial Values only (never local Current Values). Enable Redact Secrets to replace literal credentials with <REDACTED>. In Cloud Mode, exporting collections requires Export Collection to be enabled in Hub Feature Policy.',
              },
            ],
          },
        ],
        howToUse: [
          'Click Import in the sidebar or header, then choose one or more files, drag-and-drop them into the dialog, or paste raw JSON, YAML, .http, or cURL content.',
          'For multi-file batches or multi-server OpenAPI specs, review the checklist and select which items or server environments to import.',
          'If a duplicate name is detected, inspect the diff breakdown and choose Import as Copy or Replace.',
          'To export, open the 3-dots menu on a collection, folder, or request (or open Manage Environments) and select Export.',
          'Choose the target format, optionally toggle Redact Secrets, then copy the output or save it to disk.',
        ],
        tips: [
          'In Cloud Mode, imported collections automatically sync to the server. If a network timeout happens, the collection remains saved locally with a retry button.',
        ],
      },
      {
        id: 'environments-variables',
        title: 'Environments & Variables',
        summary:
          'Reuse URLs, IDs, and tokens across requests with environment variables, collection variables, conflict resolution, and 22 built-in dynamic tokens.',
        description: [
          'Variables use {{name}} syntax inside URLs, query parameters, path variables, headers, auth fields, request bodies, and scripts. Typing {{ opens an autocomplete menu listing active environment variables, collection variables, and dynamic tokens with live value previews.',
          'Every variable separates its Initial Value (shared on cloud sync and export) from its Current Value (kept locally for your session so personal tokens are not leaked). Row edits are buffered locally with Save/Discard controls, and concurrent Cloud edits trigger a side-by-side version conflict modal so you can pull server values or resubmit your draft.',
        ],
        details: [
          {
            title: 'Variable scopes & precedence (lowest to highest)',
            items: [
              {
                label: '1. Collection Variables',
                detail:
                  'Defined inside a collection’s Variables subtab and available to all requests in that collection.',
              },
              {
                label: '2. Environment Variables',
                detail:
                  'Defined in the active environment (such as Local, Staging, or Production); overrides Collection Variables with the same name.',
              },
              {
                label: '3. Iteration Data (Data Files)',
                detail:
                  'Values loaded from CSV or JSON files during Functional, Chained, or Performance runs.',
              },
              {
                label: '4. Local Script Variables',
                detail:
                  'Ephemeral values set via pm.variables.set() during execution; takes highest priority.',
              },
            ],
          },
          {
            title: 'Built-in dynamic variables (22 tokens)',
            items: [
              {
                label: 'IDs & timestamps',
                detail: '{{$guid}} (or {{$randomUUID}}), {{$timestamp}}, {{$isoTimestamp}}, {{$randomDatePast}}.',
              },
              {
                label: 'Numbers, booleans & strings',
                detail:
                  '{{$randomInt}}, {{$randomBoolean}}, {{$randomAlphaNumeric}}, {{$randomWord}}, {{$randomWords}}, {{$randomPrice}}.',
              },
              {
                label: 'People & contact',
                detail:
                  '{{$randomFirstName}}, {{$randomLastName}}, {{$randomFullName}}, {{$randomUserName}}, {{$randomEmail}}, {{$randomPhoneNumber}}.',
              },
              {
                label: 'Web, network, location & color',
                detail:
                  '{{$randomUrl}}, {{$randomIP}}, {{$randomIPv6}}, {{$randomCity}}, {{$randomCountry}}, {{$randomColor}}, {{$randomHexColor}}.',
              },
            ],
          },
        ],
        howToUse: [
          'Open the Environment selector in the top header and click Manage Environments to create, rename, duplicate, import, export, or delete environments.',
          'Add variable rows with an Initial Value and optionally a local Current Value, then click the check icon (or press Enter) to save each row, or click discard (Escape) to revert.',
          'To add collection-scoped variables, click a collection in the sidebar and open its Variables subtab.',
          'Use {{variableName}} or built-in tokens like {{$guid}} anywhere in your request, and check the resolved URL preview below the address bar before clicking Send.',
          'If a Cloud conflict dialog opens while saving an environment, compare the server truth against your local draft and choose whether to pull server changes or push your updated draft.',
        ],
        tips: [
          'In team projects, Project Maintainers and Admins can restrict environment visibility by minimum role (All Members, Contributor+, Maintainer+, or Admin Only).',
        ],
      },
    ],
  },
  {
    id: 'auth-security',
    title: 'Auth & Security',
    items: [
      {
        id: 'authentication',
        title: 'Authentication',
        summary:
          'Configure authentication once on a collection or folder and inherit it across requests, with pre-flight health checks and secret leak warnings.',
        description: [
          'Active auth headers and API Key query parameters appear automatically as read-only preview rows inside Headers and Params. If you manually add a header or query parameter with the same key, AirREST highlights the override with a warning.',
          'A non-blocking Pre-Flight Auth Health & JWT Inspector flags unresolved {{variable}} placeholders and decodes JWT claims (alg, iss, sub, aud, kid, exp, nbf) before you send.',
        ],
        details: [
          {
            title: 'Supported authentication schemes',
            items: [
              {
                label: 'No Auth & Inherit from parent',
                detail:
                  'Inherit dynamically walks Request → Folder → Parent Folder → Collection so credentials only need to be configured once.',
              },
              {
                label: 'Bearer Token, Basic Auth & API Key',
                detail:
                  'Standard token, Base64 username/password, and custom header or query-parameter API key schemes with {{variable}} support and revealable masking.',
              },
              {
                label: 'OAuth 2.0',
                detail:
                  'Supports Authorization Code (with PKCE S256/plain), Authorization Code, Implicit, Client Credentials, Password Credentials, Refresh Token, Device Authorization (RFC 8628), JWT Bearer Assertion (RFC 7523), OIDC Discovery auto-fill, local Manage Tokens storage, Manual Callback Paste fallback, and automatic pre-flight / HTTP 401 refresh.',
              },
              {
                label: 'OAuth 1.0',
                detail:
                  'RFC 5849 signing with HMAC-SHA1/256/512, RSA-SHA1/256/512 (PEM), and PLAINTEXT, placed in Request Headers or URL/Form parameters.',
              },
              {
                label: 'AWS Signature v4',
                detail:
                  'Header or Query presigned signing with automatic *.amazonaws.com region/service inference, S3 URI handling, and session token support.',
              },
              {
                label: 'JWT Bearer',
                detail:
                  '13 algorithms (HS256/384/512, RS256/384/512, ES256/384/512, PS256/384/512, EdDSA), encrypted or unencrypted PEM keys, custom JOSE headers, auto-claims (iat/exp/jti), and Header or Query placement.',
              },
              {
                label: 'Digest Auth',
                detail:
                  'MD5, MD5-sess, SHA-256, SHA-256-sess, SHA-512-256, and SHA-512-256-sess with Auto strongest-challenge negotiation and automatic HTTP 401 nonce handling.',
              },
              {
                label: 'Hawk, Akamai EdgeGrid & Atlassian ASAP',
                detail:
                  'Hawk (sha256/sha1), EdgeGrid (EG1-HMAC-SHA256), and Atlassian ASAP JWT assertions (RS*/ES*/PS*/EdDSA including encrypted PEM passphrases).',
              },
              {
                label: 'NTLM (Desktop only)',
                detail:
                  'NTLMv2 handshake supporting username, password, domain, and workstation on AirREST Desktop.',
              },
            ],
          },
        ],
        howToUse: [
          'Open the Auth tab on a request, or the Authorization tab on a collection or folder to share credentials across nested items.',
          'Choose an authentication type and fill in your credentials — prefer {{variable}} placeholders over hardcoded secrets.',
          'For OAuth 2.0, enter endpoints manually or click Discover with an Issuer URL to auto-fill OIDC settings, fetch a token, and manage saved tokens in Manage Tokens.',
          'Leave child requests set to Inherit from parent so updating credentials in one place applies to the entire folder or collection.',
        ],
        tips: [
          'Sensitive auth variable previews remain masked until you click Show.',
          'When a response returns HTTP 401 with a WWW-Authenticate header (Bearer, Basic, or Digest), AirREST offers a one-click shortcut to pre-configure the matching Auth tab.',
        ],
      },
      {
        id: 'cookies-network',
        title: 'Cookies, Proxy & Certificates',
        platformNote: 'Redirects & Ignore SSL: Native app only · Proxy & mTLS: Desktop only',
        summary:
          'Inspect session cookies, configure per-request or global network defaults, and set up custom proxies or mTLS client certificates.',
        description: [
          'AirREST includes a per-domain Cookie Manager to view, add, edit, and clear cookies across platforms, plus a per-request Send cookies option and a contextual Cookies tab in the Response Inspector whenever Set-Cookie headers are received.',
          'Native apps (Desktop, Android, and iOS) let you control redirect following and local TLS verification and store cloud credentials inside the operating system credential vault. Desktop additionally supports custom HTTP/HTTPS proxies and domain-scoped mTLS client certificates.',
        ],
        details: [
          {
            title: 'Supported network, proxy & certificate options',
            items: [
              {
                label: 'Request Timeout (All platforms)',
                detail:
                  'Set per request or in Settings → Request Defaults from 0 (no timeout) up to 600,000 ms (default 300,000 ms). Precedence: Per-Request > Global Default > Built-in Default.',
              },
              {
                label: 'Follow Redirects (Native app only)',
                detail:
                  'Choose Inherit, On, or Off per request (or globally in Request Defaults). Browser runtimes preserve synced values while following standard browser redirect handling.',
              },
              {
                label: 'Ignore SSL Certificate Errors (Native app only)',
                detail:
                  'Local-only toggle per request or globally for self-signed/staging servers. Never synced to Cloud or exported, and never weakens Cloud Sync traffic.',
              },
              {
                label: 'Custom Proxy (Desktop only)',
                detail:
                  'HTTP or HTTPS proxy host and port, optional Basic Authentication (password stored in the OS keyring), and NO_PROXY host bypass patterns (for example localhost, 127.0.0.1, *.internal). Cloud Sync stays isolated.',
              },
              {
                label: 'Client Certificates / mTLS (Desktop only)',
                detail:
                  'Domain-scoped rules (exact host or *.domain wildcard, optional port) using local PEM files: CRT/PEM certificate, unencrypted PEM private key (PKCS#8, PKCS#1 RSA, or SEC1), and optional custom CA PEM bundle. Convert .pfx/.p12 files to PEM before adding.',
              },
            ],
          },
        ],
        howToUse: [
          'Open Manage Cookies from the header/toolbar (or inside Settings) to inspect, add, edit, or delete cookies per domain.',
          'To customize timeout, redirects, or local TLS verification for a single request, open the request’s Settings tab.',
          'To set defaults for all single requests, open Settings → Request Defaults.',
          'On Desktop, open Settings → Proxy to configure a proxy and bypass list, or Settings → Certificates (mTLS) to attach local PEM files to a host pattern.',
        ],
        tips: [
          'Runner tabs (Functional, Chained, and Performance) have their own Network Settings panel that governs batch runs independently of single-request defaults.',
        ],
      },
    ],
  },
];

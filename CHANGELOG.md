# Changelog

All notable changes to AirREST will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.31.0] - 2026-12-30

### Added
- **Swagger 2.0 & OpenAPI 3.0 / 3.1 Import (Extension, Desktop & Android)**: Added support for importing Swagger 2.0 and OpenAPI 3.0 / 3.1 specifications in both JSON (`.json`) and YAML (`.yaml`, `.yml`) formats via file picker, drag-and-drop, and direct paste. Automatically maps `{{baseUrl}}` collection variables, tag-based folders with descriptions, normalized path variables, required/optional query and header parameters, authorization schemes, `[Deprecated]` endpoint notes, request body samples generated from schemas (prioritizing explicit examples), and Saved Examples strictly from explicit response examples. Multi-server OpenAPI 3.x specs also offer opt-in per-server environments in the batch import checklist.

## [1.30.0] - 2026-12-30

### Added
- **In-App Authentication Callback Support (iOS)**: Added native in-app browser authentication support on iOS.

### Changed
- **Mobile Capability & Command Scoping (iOS & Android)**: Scoped desktop-only performance runner and local OAuth loopback commands strictly to desktop builds so mobile builds only expose supported platform capabilities.

## [1.29.0] - 2026-12-29

### Fixed
- **Cloud Lock Server Visibility with Locked Backend URL (Extension, Desktop & Android)**: Hid the **Server** URL row on the Cloud Workspace soft-lock overlay when custom server URL editing is disabled (`allowCustomUrl: false`).
- **Desktop Update Banner Layering & Heading Casing (Desktop)**: Kept the floating update download banner above all modals, overlays, and autocomplete popups so automatic download progress and update actions remain visible while dialogs are open, and preserved proper `AirREST Update` / `AirREST Updated` casing instead of forcing uppercase. Android keeps the update banner behind modal overlays.
- **Self-Hosted Android APK Matching (Android)**: Matched self-hosted update downloads by device platform metadata instead of requiring a fixed `airrest-` filename prefix, so custom-named `.apk` installers open directly in the browser while preserving safe filename checks and strict official GitHub release validation.

## [1.27.0] - 2026-12-27

### Added
- **Self-Hosted Release Distribution & Auto-Updater Endpoints (Backend & CI)**: Added pluggable self-hosted release feeds supporting public storage and Azure Blob signed downloads, Tauri Desktop updater manifests, download counters, cached checksum/ETag integrity verification with safe redirects, and transactional release publishing with rollback, notes editing, and deletion controls.
- **Dedicated Release Publisher Authentication (Backend & CI)**: Added support for authenticating automated release publishing separately from user login sessions via either a static release token or short-lived `HS256`/`EdDSA` JWT credentials, complete with configurable issuer, audience, and TTL validation and automatic fresh token minting on retries.
- **Public Download Landing Page & Admin Release Management (Hub)**: Added an optional public download landing page (enabled via `VITE_ENABLE_LANDING_PAGE=true`) with automatic OS detection, per-platform installer cards, SHA-256 copy buttons, and formatted release notes, alongside a **Releases** admin view for activating/rolling back versions, viewing download counts, verifying artifact integrity, editing release notes, and deleting inactive releases.

## [1.26.0] - 2026-12-25

### Added
- **Trash Management Portal & Offline-Safe Cleanup (Hub & Backend)**: Added a new **Trash** section in Hub displaying soft-deleted records across 6 separate tabs (**Teams**, **Projects**, **Workspaces**, **Collections**, **Collection Items**, and **Environments**) with server-side pagination, name/ID search, eligibility filters, parent/scope context, and deleted-parent badges. **Superadmin** accounts can preview eligible counts before running **Clean by Policy** (all retention targets including expired receipts and aged audit logs) or dynamic **Clean All (> 24h / > 7d)** (only the 6 Trash tables older than the active offline session window, preserving deactivated users, receipts, and audit logs), with automatic multi-batch progress and a **Stop** control. **Auditor** accounts receive read-only visibility into Trash.
- **Configurable Data Retention Policy (Hub & Backend)**: Added **Soft-Deleted Data Retention**, **Operation Receipt Retention**, and **Security Audit Log Retention** controls to Hub **Feature Policy** (falling back to environment defaults until overridden in the database and applied automatically to both Hub and scheduled cleanup runs). Saves and cleanup overrides are validated against the active offline session safety floor (using the hard-wipe duration when enabled, or the refresh-token lifetime otherwise) to prevent premature deletion of offline sync tombstones.
- **Extensible Server Capabilities Foundation (Extension, Desktop, Android, Hub & Backend)**: Expanded the feature policy response to support an open map of server-advertised boolean capabilities (preserving **Saved Examples** by default and allowing self-hosted or custom servers to advertise additional features). Clients fail closed whenever a capability is omitted, disabled, or unavailable so features targeting newer or customized backends stay hidden automatically.

## [1.24.0] - 2026-12-21

### Added
- **Cloud Lock Cache-Clear Countdown, Unsynced/Unsaved Warning & Sign-Out Confirmation (Extension, Desktop & Android)**: Updated the Cloud Workspace lock screen to show an adaptive countdown and exact expiry date/time before cached cloud data is cleared (rounded cleanly, pausing while hidden, refreshing immediately when waking or refocusing, and automatically clearing and opening sign-in as soon as time runs out; hidden when system clock rollback is detected), added a non-numeric warning banner whenever any cloud workspace or cached scope has pending sync changes or unsaved edits/drafts, and added a confirmation dialog on **Sign Out & Clear Cloud Cache** (with an extra data-loss warning when pending or unsaved changes exist).

### Fixed
- **Manage Environments Opens on Active Environment (Extension, Desktop & Android)**: Ensured opening **Manage Environments** always selects and displays the currently active environment (falling back to the first available environment when none is active or the previous selection no longer exists), instead of keeping a stale selection from an earlier visit or before switching environments.

## [1.23.0] - 2026-12-21

### Changed
- **Runtime, Toolchain & Dependency Upgrades (Extension, Desktop, Android, Hub & Backend)**: Upgraded project runtimes and CI/container baselines to **Node.js 26 LTS**, **Go 1.27**, and **Rust 1.100** (stable), and updated dependencies across the web workspace, native desktop/Android application, and Go backend—including React 19.3.1, Vite 8.4, Tailwind CSS 4.3, Zustand 5.1, CodeMirror 6, Lucide icons, TypeScript 6.0, ESLint 10, QuickJS 0.32, Tauri 2.13 (and plugins), `reqwest` 0.13, `keyring` 4.2, and updated Go web/database/JWT/crypto modules.
- **Code Quality & Security Hardening (Extension, Desktop, Hub & Backend)**: Eliminated all reported npm security advisories (including critical vulnerabilities in the development server and Windows command spawning), tightened compatibility for TypeScript 6 and ESLint 10 (including preserving original error causes on wrapped exceptions and removing redundant variable initializations), updated native HTTP transport test coverage for the latest plugin IPC format, and explicitly declared tooling packages previously resolved transitively.

## [1.22.0] - 2026-12-16

### Added
- **Inline Desktop Update Actions in Settings (Desktop)**: Added live update controls directly inside the **Settings → Updates** tab so users no longer need to close the Settings dialog to act on an update. When an update is available (with **Automatic Updates** disabled), downloading, viewing the changelog, deferring (**Later**), or skipping the version (**Skip this version**) can be triggered right in the modal; active downloads show a live progress bar; ready updates provide **Restart Now** and **View changelog** actions; and download or restart errors expose inline retry and release-page actions synchronized with the floating update banner.
- **Android Updates Tab in Settings (Android)**: Added an **Updates** tab to **Settings** on Android with a manual **Check for Updates** control and, when a newer release is available, inline **Download APK** and **Release page** buttons synchronized with the Android update banner.

### Changed
- **UI Copy Simplification & Centralized Copy Catalog (Extension, Desktop, Android & Hub)**: Simplified the in-flight response loading message to `"Dispatching request..."`, replaced internal runtime/library/single-browser terminology across request settings, global settings, cookie manager, authentication/Digest CORS notices, and runner/report views with clear browser-neutral and user-facing wording (including `"Native app only"` labels for redirect inspection and TLS bypass), and expanded the centralized type-safe copy catalog across settings, update notifications, studio navigation, mode selection, sidebar/tab/collection/description views, request/payload editors, response/example/console inspectors, account/workspace management, authentication panels, import/export flows, environment/collection CRUD and conflict recovery, functional/chained/performance runner setup and report views, and Admin Hub portal views (sign-in, teams, projects, users, feature policy, audit logs, and account settings) to simplify future wording updates and localization.

## [1.21.2] - 2026-12-14

### Changed
- **Extension Bundle Hygiene & Workspace Cleanup (Extension, Desktop & Hub)**: Relocated unreferenced master branding images out of packaged app public assets, consolidated shared client styling across the extension and native builds, and removed unused dependencies and dead internal symbols.
- **Backend Service & Query Optimization Cleanup (Backend)**: Removed unused legacy endpoints/wrappers, consolidated shared RBAC and SQL query/retry helpers across collections, environments, duplication, sync, and validation, and eliminated redundant role lookups and parent-item queries during item reordering while preserving 100% API contract parity.
- **Script Sandbox Unification & Native Engine Cleanup (Extension, Desktop & Android)**: Consolidated the shared Postman-compatible script sandbox runtime across browser extension and desktop workers, streamlined native desktop transport and script worker execution, unified shared native authentication utilities, and modularized the native desktop performance runner while preserving full execution parity.
- **Workspace Studio & Hub UI Consolidation (Extension, Desktop & Hub)**: Unified shared error recovery, cloud API session transport, duplication flows, runner report inspectors, and Hub administration dialogs while modularizing workspace navigation, request/response editing, performance execution, and state management with full behavioral parity.
- **Type Safety Hardening & Runtime Store Cleanup (Extension, Desktop & Hub)**: Strengthened cloud synchronization, API transport, and Hub administration typing, modularized shared domain type definitions, and retired legacy global store and callback fallback shims while enforcing scoped runtime ownership.

### Fixed
- **Native HTTP Request Cleanup (Desktop & Android)**: Guaranteed automatic active-request deregistration when native HTTP or NTLM authentication requests exit early or encounter handshake errors, preventing leaked in-flight request entries.

## [1.21.1] - 2026-12-14

### Added
- **Mobile Sidebar Settings & Account Row (Android, Desktop & Extension)**: Reorganized the compact/mobile sidebar top area into two rows—giving the Workspace Switcher full width on the top row alongside the close button, and placing a **Settings** button alongside the truncated Account menu on the second row—making **Settings** and **Manage Cookies** accessible on narrow screens and Android devices, while hiding Desktop-only **Certificates (mTLS)** and **Proxy** tabs on Android.

### Fixed
- **Desktop Updater Ready Dismissal & Check Button Repaint (Desktop)**: Preserved downloaded updates across **Later** dismissals so they remain ready for restart or window-close installation, prevented startup checks from colliding with manual **Check for Updates** requests, and stabilized the **Check for Updates** button width and disabled styling to eliminate repaint ghosting while checking.

## [1.21.0] - 2026-12-14

### Added
- **Desktop Auto-Update Toggle & Manual Update Check (Desktop)**: Added a Desktop-only **Updates** tab in local **Settings** with an **Automatic Updates** switch (enabled by default, saved locally on the device) and an on-demand **Check for Updates** action with inline status feedback. When Automatic Updates is disabled, AirREST Desktop still checks for new releases at startup without downloading automatically and prompts with **Download**, **Later** (for the current session), and **Skip this version** (persistent per version, bypassed on manual checks).

## [1.20.1] - 2026-12-13

### Added
- **Per-Request & Global Network Settings (Extension, Desktop & Backend)**: Added a **Settings** tab in the Request Editor for Single Request execution supporting configurable request timeouts (`0` for no timeout up to `600,000` ms, defaulting to `300,000` ms) across all platforms, **Follow Redirects** inheritance/override (`Inherit`, `On`, `Off`) on Desktop (with a clear **Desktop only** notice in Browser Extensions while preserving synced values), and strictly device-local **Ignore SSL Certificate Errors** toggling on Desktop (never synced to Cloud or exported), alongside a **Request Defaults** tab in global **Settings** for local default timeout, default redirect behavior, and global TLS bypass (`Per-Request > Global Default > Built-in Default`), backed by Cloud Sync validation and API contract updates while keeping Runner Network Settings authoritative during batch runs.
- **Per-Field `Content-Type` for Multipart `form-data` (Extension, Desktop & Backend)**: Added an optional per-part **Content-Type** column (`Auto` by default) for both text and file `form-data` rows across Single Request execution, signed/deterministic multipart requests (AWS SigV4, OAuth 1.0, Digest, Hawk, EdgeGrid), Native Desktop Performance Runner, Postman v2.1 import/export, Copy/Import cURL (`;type=...`), and Cloud Sync validation.
- **Script Console Capture, Extended `pm` Scripting, & Typed JSON Iteration Data (Extension & Desktop)**: Added live session-only `console.log`/`info`/`warn`/`error`/`debug` capture in Pre-request and Post-response scripts (bounded per execution, shown in the Response **Scripts** tab and Functional/Chained Runner step **Console** drawers, and excluded from history, examples, and exports), ephemeral `pm.request.method` and `pm.request.body` mutations, frozen `pm.info` execution metadata, `pm.execution.skipRequest()` (cleanly skipping HTTP dispatch across Single Request and Runners), and native JSON primitive/object/array type preservation in `pm.iterationData`.
- **Expanded Dynamic Variables & Editor/Response Quick Wins (Extension & Desktop)**: Expanded zero-dependency built-in dynamic variables to 22 tokens (including `$randomFirstName`, `$randomLastName`, `$randomFullName`, `$randomUserName`, `$randomUrl`, `$randomIP`, `$randomIPv6`, `$randomColor`, `$randomHexColor`, `$randomCountry`, `$randomCity`, `$randomPhoneNumber`, `$randomWord`, `$randomWords`, `$randomPrice`, and `$randomDatePast`) with autocomplete previews across Single Request, scripts, and Performance Runner; added a contextual `Cookies` tab in the Response Viewer for inspecting parsed `Set-Cookie` attributes; and added **Bulk Edit / Key-Value Edit** toggles (`key: value` with `//` comment support) for Request Headers and Query Params.

### Fixed
- **Access Manager Role & Membership Isolation (Backend & Hub)**: Stopped reporting synthetic team or project `admin` roles for unassigned or lower-privileged `access_manager` accounts across team and project endpoints, populated explicit `user_role` consistently on single-team detail responses, blocked unassigned `access_manager` accounts from removing self or peer `access_manager` team and project memberships (while keeping `auditor` assignment and removal allowed), and aligned Hub **Teams** and **Projects** management views with an **Access Management Only** badge and disabled peer-UAM member controls.
- **Last-Superadmin Concurrency Protection (Backend)**: Strengthened transactional row-level locking during user deactivation and system role updates to prevent concurrent requests from removing or demoting the last active `superadmin` account.
- **Expired Refresh Token Cache Wipe & Policy Warning (Backend, Hub, Extension & Desktop)**: Consistently wiped local cloud caches and credentials when a password session's rolling refresh token expires (skipping redundant refresh requests when already expired locally and generalizing the session-expired notice), exposed server refresh token lifetime metadata on feature policy responses, and added a non-blocking Hub warning when offline hard-wipe hours exceed the configured refresh token lifetime.

## [1.20.0] - 2026-12-09

### Added
- **Server-Driven Offline Session Security Policy (Backend & Hub)**: Added configurable offline session controls (`offline_grace_minutes` defaulting to `60`, `offline_hard_wipe_hours` defaulting to `24`, and `require_online_on_startup` defaulting to `false`) configured via environment variables and overridable at runtime from the **Feature Policy** admin page in Hub, backed by extensible key-value policy storage with optimistic concurrency and audit logging.
- **2-Stage Offline Cloud Lock & Cache Wipe (Extension, Desktop & Hub)**:
  - **Soft Lock & Offline Fallback (Extension & Desktop)**: Automatically covers Cloud Workspaces with a full lock overlay when the offline grace window expires, startup online verification fails, or a system clock rollback is detected—allowing users to verify their connection/VPN to resume, switch to an Offline Workspace while Cloud remains locked, or explicitly sign out and clear cached cloud data.
  - **Hard Wipe & Revocation Purge (Extension & Desktop)**: Immediately clears session tokens and purges locally archived cloud caches when exceeding the offline hard-wipe window or when the backend rejects a revoked/deactivated session.
  - **Direct Logout Enforcement (Hub)**: Immediately signs out Hub admin sessions to the login screen when offline grace expires, startup verification fails while offline, or system clock rollback is detected.
- **Resolved Security Audit Logs & Entity Filters (Backend & Hub)**: Resolved `actor`, `target`, and `scope` names/emails (including soft-deleted entities and metadata snapshot fallbacks for purged records) into structured nested objects on the security audit log endpoint, added an audit log filter-options endpoint scoped strictly to target types, actions, actors, teams, and projects present in recorded audit logs, and upgraded the Hub **Security Audit Logs** view with data-backed dropdown filters, readable actor/target/scope cells, status badges, and formatted detail chips.

## [1.19.4] - 2026-12-09

### Changed
- **Small App & Toolbar Icons (Extension & Desktop)**: Updated small browser toolbar and desktop utility icons (`<= 64px`) across both Full and Offline editions to use the simplified `{...}` cloud mark for clearer legibility at compact sizes, while retaining the full `{ AirREST }` logo on large sizes and desktop/mobile app launchers.
- **Android Adaptive Launcher Icon**: Centered and scaled the `{ AirREST }` cloud foreground within Android's adaptive icon safe zone on a matching sky-blue background so the left and right edges of the cloud are no longer clipped on squircle, rounded-square, or circular launchers.
- **macOS App Bundle Icon**: Updated the macOS `.icns` app icon to use Apple's standard `824×824` squircle silhouette inside the `1024×1024` canvas (`{ AirREST }` at `>= 128px` and `{...}` at `<= 64px`) so installed `.app` builds render cleanly in the Dock without triggering macOS's gray squircle containment border.

## [1.19.3] - 2026-12-08

### Added
- **Per-Menu Hub Navigation & Dedicated Feature Policy Page (Hub)**: Added direct URL routing for sign-in and each workspace section (`/login`, `/teams`, `/projects`, `/users`, `/feature-policy`, and `/audit`) with browser history, refresh, and subpath deployment support, moved **Global Feature Controls** into its own **Feature Policy** sidebar page with unchanged role-based access rules, and introduced extension points for custom landing pages, login flows, routes, and workspace tabs.
- **Self-Hosted Update Sources & Locked Backend URL Support (Hub, Desktop & Android)**: Added build-time configuration support for custom Desktop and Android release feeds, allowlisted HTTPS release page links, native authentication provider extensions, and optional locking of custom server URL inputs (`allowCustomUrl: false`) across Hub and native/cloud sign-in dialogs while keeping default GitHub Releases updates and customizable server URLs unchanged.

## [1.19.2] - 2026-12-08

### Fixed
- **Mobile Request & Response Studio Layout (Extension & Desktop)**:
  - **Mobile Request Toolbar Overflow Menu**: Moved secondary request actions (`Run`, `Load Test`, `Copy as cURL`, `Copy as .http`, and the `Redact secrets` toggle) into a compact `•••` overflow menu on narrow screens while keeping request name editing, collection badge, `Save`, `Undo`, and `Redo` directly accessible without overlapping controls.
  - **Response Viewer Subtabs & Single Fold Toggle**: Combined **Collapse All** and **Expand All** into a single **Collapse** / **Expand** toggle button in the Response Viewer body toolbar, renamed the response pop-out modal trigger/close actions to **Maximize** and **Minimize** to distinguish them from body folding, and enabled clean wrapping across response action and subtab controls so buttons no longer clip or wrap awkwardly on mobile viewports.
  - **Stress Test & Android Guardrail Banner (Extension, Desktop & Android)**: Added the setup heading and moved the platform VU cap / engine ceiling banner to the top of the **Stress Test** setup panel to match the **Load Test** layout, and clarified in the **Android Smoke Mode** notice that mobile runs are meant only for previewing rather than real performance testing.

## [1.19.1] - 2026-12-07

### Fixed
- **CI Quality Verification (Test Suite)**: Resolved a missing module dependency stub in the authorization inheritance test suite so frontend CI verification runs cleanly.

## [1.19.0] - 2026-12-07

### Added
- **OIDC Discovery Auto-Fill for OAuth 2.0 (Extension & Desktop)**: Added a one-click **Discover** helper inside OAuth 2.0 configuration that fetches `/.well-known/openid-configuration` from an Issuer or discovery URL, populates empty Authorization, Token, Device Authorization, PKCE (`S256`/`plain`), and default OIDC scope fields safely (prompting before overwriting differing existing values), and renders discovered `scopes_supported` as quick-toggle chips.
- **Pre-Flight Auth Health & Compact JWT Inspector (Extension & Desktop)**: Added a non-blocking **Pre-Flight Auth Health & JWT Inspector** card across Request, Folder, and Collection authorization views (plus an **Auth** tab attention dot on requests) to surface unresolved `{{variable}}` placeholders, manual header or query parameter overrides, and decoded JWT token metadata (`alg`, `iss`, `sub`, `aud`, `kid`, `exp`/`nbf` validity and remaining TTL).
- **One-Click Auth Setup from `401 WWW-Authenticate` (Extension & Desktop)**: Added contextual quick-configure actions on HTTP `401` responses advertising `Bearer`, `Basic`, or `Digest` challenges (pre-filling Digest `realm`, `algorithm`, `qop`, `nonce`, and `opaque` parameters) and jumping directly to the Request **Auth** tab.
- **Redact Secrets Toggle & Inline Secret Leak Guard (Extension & Desktop)**: Added opt-in **Redact** / **Redact Secrets** toggles (defaulting to off) across **Copy as cURL**, **Copy as `.http`**, and the **Export** dialog (Postman JSON, `.http`/`.rest`, and Environment exports) to replace literal credentials and sensitive URL/header/variable values with `<REDACTED>` while preserving `{{variable}}` templates, alongside non-blocking inline warnings when hardcoded secrets are detected in Request, Collection, or Environment initial values.
- **Stress Test Sub-Mode under Performance Runner (Extension & Desktop)**: Added a dedicated **Stress Test** sub-mode alongside **Load Test** in the **Performance** runner to ramp virtual users in configurable steps up to `10,000` VUs on Desktop (or the active browser/web platform cap) with an explicit virtual user ceiling notice, strict step/duration validation (`60` steps / `3,600s` max), optional 1-step recovery phase, rolling-window auto-stop criteria (`2–30s`, default `5s`) for sustained error rate or P95 latency breaches, and a 3-status **Stress Test Analysis** breakdown across the UI, HTML, and Markdown reports.

### Fixed
- **Linux `.deb` Auto-Updater Signature & Error Feedback (Desktop)**: Re-signed Linux `.deb` release packages after header normalization so in-app auto-updates validate cleanly on Debian/Ubuntu installs, and updated the desktop update banner to show retry and manual release download actions instead of silently disappearing if downloading or verifying an update fails.

## [1.18.0] - 2026-12-06

### Added
- **Chained Report Sharing & Import (`.airrest-report.json`, Extension & Desktop)**: Added sanitized share-bundle export and multi-file/paste import for **Chained Run** reports with 3-tier **Saved Chain** (`chain`) and Collection/Folder/Request source resolution, temporary read-only `Session-Only` previews when matching sources are absent, and one-click **Attach to Chain / Collection** binding into local history.
- **Chained JUnit XML, Markdown Summaries, & PDF Print Styling (Extension & Desktop)**:
  - Added CI-ready **JUnit XML** export for **Chained Run** reports mapping iteration test suites, individual `pm.test()` testcases, extractor/HTTP failures, step errors, and skipped steps cleanly.
  - Added both **Copy Markdown Summary** (clipboard) and **Markdown Report (`.md`)** export across **Performance** (including optional baseline delta comparison), **Functional**, and **Chained** reports with concise KPI tables and capped failure summaries ready for PRs, Slack, or Jira.
  - Added print-friendly light-mode `@media print` stylesheets across all exported HTML reports so **Print → Save as PDF** renders cleanly without breaking cards or tables.

### Fixed
- **Chained Runner Reliability & Exports (Extension & Desktop)**: Made Chain Initial Variables available inside pre-request scripts and cookie jar URL resolution, honored `pm.variables.unset(...)` cleanly within a run iteration, and isolated temporary script variables between iterations so CSV/JSON Data File rows and initial values are never overwritten on subsequent passes. Expanded variable scanning to cover OAuth 1.0, Hawk, Akamai EdgeGrid, Atlassian ASAP, and NTLM authorization fields, normalized imported chain overrides, checked Collection and Data File variables during Extension host-permission preflight, bounded in-memory response capture pools per runner tab, added strict Data File and attachment preflight validation, and hardened exported HTML reports with a Content-Security-Policy header and per-step test assertion tables.
- **Performance Runner Accuracy & Auth Continuity (Extension & Desktop)**: Enforced fail-fast handling when Pre-run Setup OAuth 2.0 token refreshes fail while keeping runtime `401` token refresh active in JavaScript/Hybrid mode (with an explicit notice when paired with Native Desktop runs), fixed Desktop Native mTLS client-certificate host matching on schemeless or templated URLs, made multipart form-data request signing deterministic across Native redirects, aligned Per-VU Data File partitioning with effective VU limits, removed duplicate initial-second throughput buckets, eliminated `AbortSignal` listener accumulation under high concurrency, and included collection variables in Extension host-permission preflight.
- **Functional Runner & Runner Studio Lifecycle (Extension & Desktop)**: Marked bypassed requests accurately as skipped when `Stop run on error` halts after forward `setNextRequest` jumps, capped per-tab in-memory response capture pools, cleaned up `— Chain` tab/report suffixes cleanly when sharing or switching runner modes, preserved unsaved Chain step configurations when re-opening runner tabs, ensured manually stopped runs still save to their origin workspace history after switching workspaces or projects, enabled returning to Chain Setup from read-only cloud Chain reports, and skipped redundant tab updates when synced collection requests are unchanged.

### Security
- **Runner URL & Persisted Report Secret Redaction (Extension & Desktop)**: Redacted sensitive query parameters and embedded URL credentials at record time across Performance error samples, Functional step logs, and skipped Chained steps, and sanitized Performance and Functional reports automatically before persisting them to IndexedDB.

## [1.17.1] - 2026-12-04

### Changed
- **Team Membership Management (Backend)**: Removed the last Team Admin protection restriction so callers with Team Admin or global team management permissions can demote or remove a team's sole Team Admin (allowing superadmins and access managers to reassign Team Admins at any time), and synchronized API specifications accordingly.

### Fixed
- **CI Quality Verification (Frontend & Backend)**: Resolved missing module bindings and variable interpolation stubs in store lifecycle tests, and fixed sub-millisecond timestamp comparison in the backend user activity integration suite.

## [1.17.0] - 2026-12-04

### Added
- **JWT Bearer Parity (`EdDSA` & Encrypted PEM, Extension, Desktop, Hub & Backend)**: Added `EdDSA` (Ed25519) signing, password-protected PEM private key decryption (`PKCS#8 PBES2` and legacy AES-CBC passphrases across JWT Bearer, Atlassian ASAP, and OAuth 2.0 JWT Bearer assertions), and full Postman v2.1 round-trip support for auto-claims (`iat`, `jti`, expiration) and passphrases.
- **Hawk & Akamai EdgeGrid Authorization *(Beta)* (Extension, Desktop, Hub & Backend)**: Added pure client-side **Hawk** (`sha256`/`sha1`, optional payload hash, `ext`, `app`, `dlg`) and **Akamai EdgeGrid** (`EG1-HMAC-SHA256`, custom headers, max-body hashing) authentication with Header previews, live-signed **Copy as cURL**, secret-safe `.http` export, `pm.request.auth` scripting, Postman v2.1 round-trip, native Rust Performance Runner signing, and Cloud Sync validation.
- **Atlassian ASAP Authorization *(Beta)* (Extension, Desktop, Hub & Backend)**: Added first-class **Atlassian ASAP** (`iss`, `aud`, `sub`, `kid`, custom JSON claims, expiry, encrypted PEM passphrase, and `RS*`/`ES*`/`PS*`/`EdDSA` signing) with lossless Postman `asap` round-trip, live-signed cURL export, `pm.request.auth` scripting, Performance Runner pre-signing, and Cloud Sync validation.
- **NTLM Authentication *(Beta)* (Desktop Native & Cross-Platform Import)**: Added pure-Rust NTLMv2 (`Type 1 -> Type 2 -> Type 3` HTTP/1.1 keep-alive handshake supporting username, password, domain, and workstation) in the Desktop native transport, `--ntlm` cURL import/export, Postman v2.1 round-trip, Desktop hybrid Performance Runner fallback, and an explicit Browser/Extension limitation notice.
- **User Login & Token Refresh Activity Tracking (Hub & Backend)**: Tracked each user's most recent credential login and rolling token refresh timestamps independently of profile modification history, exposed them exclusively in the admin user directory endpoint, and added **Last Login** and **Last Token Refresh** columns with sorting controls to the Hub Active Users directory.

## [1.16.0] - 2026-12-04

### Added
- **Domain-Scoped Client Certificates (mTLS, Desktop)**: Configure local PEM client certificates, unencrypted private keys, and optional custom CA bundles per host and optional port across single requests, runners, and native performance tests, with live file validation and an explicit browser notice in Extension/Web editions.
- **Custom HTTP/HTTPS Proxy & Authentication (Desktop)**: Configure local `http://` or `https://` proxy servers, `NO_PROXY` host bypass rules, and proxy basic authentication (with passwords stored in the OS Keyring) across single requests, collection runners, and performance tests while keeping cloud sync isolated.
- **Cookie Manager & `pm.cookies` Jar Integration (Desktop, Extension & Web)**: Added an interactive per-domain Cookie Manager modal, per-request **Send cookies** toggle, automatic `Set-Cookie` capture and cookie jar persistence (backed by `chrome.cookies` in the Chrome Extension and an RFC 6265 local jar on Desktop/Web), plus full writable `pm.cookies` and `pm.cookies.jar()` scripting APIs in Pre-request and Test scripts.

## [1.15.0] - 2026-12-04

### Added
- **OAuth 1.0 Authorization *(Beta)* (Extension, Desktop, Hub & Backend)**:
  - Added full RFC 5849 **OAuth 1.0** signing across Collections, Folders, and Requests (participating in **Authorization Inheritance**): supports `HMAC-SHA1`, `HMAC-SHA256`, `HMAC-SHA512`, `RSA-SHA1`, `RSA-SHA256`, `RSA-SHA512` (unencrypted PKCS#8 / PKCS#1 PEM), and `PLAINTEXT`.
  - Supports both **Request Headers** (`Authorization: OAuth ...` with optional `realm` and signature encoding toggle) and **Request URL / Form Body** (`oauth_*` query parameters or `application/x-www-form-urlencoded` body parameters), plus `oauth_body_hash`, custom `timestamp`/`nonce`/`callback`/`verifier`/`version`, empty-parameter signing toggle, read-only Header/Params previews with override warnings, live-signed **Copy as cURL**, secret-safe `.http` / Saved Examples, Postman v2.1 `oauth1` round-trip import/export, `pm.request.auth` scripting support, Native Rust Performance Runner signing (`HMAC-*` & `PLAINTEXT`), and Cloud Sync validation.
- **OAuth 2.0 Device Authorization & JWT Bearer Grants (Extension, Desktop, Hub & Backend)**:
  - Added **Device Authorization Grant (RFC 8628)** (`device_code`) with an inline verification card in the OAuth 2.0 panel showing the `user_code` (with 1-click Copy), **Open Verification Page** shortcut, expiration countdown, automatic polling with `slow_down` backoff, and `AbortSignal` cancellation.
  - Added **JWT Bearer Assertion Grant (RFC 7523)** (`jwt_bearer`) supporting both **Auto-Sign Assertion** (reusing the JWT signer across `HS*`/`RS*`/`ES*`/`PS*` with automatic pre-flight & `401` token refresh) and **Raw / Variable Assertion** modes, along with Postman v2.1 round-trip import/export and Cloud Sync validation.

## [1.14.0] - 2026-12-04

### Added
- **Dynamic Scripting Auth & Async Sub-Requests (`pm.sendRequest`, `pm.request.auth`, `pm.cookies`) (Extension & Desktop)**:
  - Added `pm.sendRequest(request, callback)` (supporting both Postman callback style and `await pm.sendRequest(...)`) across both the Extension and Desktop sandboxes and all runners (Single Request, Functional Runner, Chained Runner, and Performance Runner pre-run setup), enabling pre-request auto-login and dynamic token exchange workflows.
  - Enforced runtime guardrails on `pm.sendRequest`: up to `5` sub-requests per script, `http://`/`https://` protocol allowlist, separate `2s` CPU-turn and `15s` total async wall-clock timeouts (`10s` per sub-request), cancellation propagation, host-permission enforcement on Extension, and complete isolation from AirREST Cloud session credentials.
  - Added `pm.request.auth` inspection and ephemeral per-execution mutation (`type`, `parameters()`, `toObject()`, `use(type, params)`, `update(params)`, `clear()`, and scheme accessors) across all 8 active auth schemes (`none`, `bearer`, `basic`, `apikey`, `oauth2`, `awsv4`, `jwt`, `digest`) without modifying saved collection or request definitions.
  - Added read-only `pm.cookies` and `pm.response.cookies` (`has`, `get`, `one`, `all`, `toObject`, `each`) for inspecting `Set-Cookie` response headers and request `Cookie` headers, plus `pm.variables.has(key)` and `pm.variables.replaceIn(template)`.
  - Surfaced a sanitized **Scripts** trace panel in the Response Viewer summarizing `pm.sendRequest` sub-requests (stage, method, redacted URL, HTTP status, duration, and errors without exposing secret headers or bodies) alongside a notice whenever a pre-request script overrides `pm.request.auth`.

## [1.13.0] - 2026-12-04

### Added
- **`auditor` System Role (Read-Only Security & Compliance) (Hub & Backend)**:
  - Introduced the **`auditor`** system role with dedicated read-only capabilities (`audit:read`, `feature_policy:read`, `users:read_all`, `teams:read_all`, `projects:read_all`) to inspect **Security Audit Logs**, **Global Feature Controls** (read-only), and the **Users**, **Teams**, and **Projects** directories in AirREST Hub without any mutation privileges or universal workspace data access.
  - Enforced strict audit independence by restricting `auditor` account provisioning, profile updates, password resets, role changes, and deactivation/reactivation exclusively to `superadmin`, while displaying a clean read-only compliance view for unassigned project collections and environments.
- **Last Team Admin Protection (Backend & Hub)**:
  - Prevented demoting or removing the last active Team Admin in a team across all callers (requiring a replacement Team Admin to be promoted first) so teams cannot become orphaned without an administrator.
- **1-Step Team & Project Member Assignment (Hub)**:
  - Streamlined team onboarding in AirREST Hub so Team Admins can optionally assign new Team Members directly to one or more team projects during the **Add Team Members** flow, choosing between **Per Project** role selection (default) and a **Same Role** toggle.
  - Added an inline **Assign Projects** workflow for existing Team Members (with **Per Project** and **Same Role** modes) and an **All Projects** badge for Team Admins, while keeping backend team-and-project permission boundaries intact.

### Changed
- **Team Admin Metadata Editing Policy (Backend & Hub)**: Allowed any Team Admin (including standard `user` accounts promoted to Team Admin) to edit their team's name and description while keeping team creation and deletion restricted to accounts holding the corresponding system permissions.
- **Delegated `admin` Separation-of-Duties Clarity (Hub)**: Clarified in the User Administration Console that profile edits and password resets for provisioned accounts remain managed by Access Managers or Superadmins.
- **Default Member List Ordering (Hub & Backend)**: Sorted Team Members and Project Members lists by role hierarchy (`superadmin` and `admin` first, followed by `maintainer`, `contributor`, `reader`, or `member`) and alphabetically by display name.

### Fixed
- **Environment Minimum Role Gate (Extension & Desktop)**: Restricted setting and changing Environment minimum role restrictions (`min_role`) in Cloud Mode strictly to Project `maintainer` and `admin` roles, preventing `contributor` accounts from making local access-level changes that fail server-side authorization during background sync.

## [1.12.1] - 2026-12-03

### Changed
- **Shortened Default Cloud Session Token Lifetimes (Backend & Contracts)**: Reduced default access token lifetime from `72` hours to `1` hour and rolling refresh token lifetime from `30` days to `7` days (while remaining configurable via environment variables).
- **Proactive Cloud Token Refresh (Extension, Desktop & Hub)**: Cloud clients now proactively refresh expired or near-expiry (`< 2 minutes`) access tokens before issuing authenticated requests while preserving reactive `401` retry fallback and keeping sessions active across temporary network or server errors as long as the refresh token remains valid.
- **Uniform Fail-Closed Feature Policy & Clear Lock Messaging (Extension, Desktop & Hub)**: Cleared stale cached feature policies whenever policy verification fails across both AirREST Hub and Cloud workspaces (locking Move, Delete, and Export actions immediately) and updated UI messages to distinguish server-verification failures from administrator-disabled policies.

### Security
- **Offline & Startup Refresh Token Expiry Guard (Extension, Desktop & Hub)**: Automatically evicts expired 7-day sessions at startup, on window focus, and upon network failures without waiting for request timeouts—preserving offline work and archiving pending cloud workspace data while opening the sign-in screen with an explicit session-expired notice.

## [1.12.0] - 2026-12-03

### Added
- **`admin` & `access_manager` (UAM) System Roles and Team/Workspace Isolation (Hub, Extension, Desktop & Backend)**:
  - Introduced the **`admin`** system role between `user` and `superadmin` with delegated, scoped user read/provision capabilities (viewing only themselves, accounts they created, and active co-team members, and provisioning standard `user` accounts while profile updates, password resets, and deactivations stay restricted to Access Managers and Superadmins).
  - Enabled `admin` accounts to create new teams (automatically becoming Team Admin) and edit or delete teams where they hold Team Admin status, while remaining strictly isolated from teams and projects they are not assigned to—unless explicitly invited—and restricted from platform-wide settings (`Global Feature Controls`, `Security Audit Logs`, and `Retention Cleanup`).
  - Introduced the **`access_manager`** (User & Access Management / UAM) system role for user, team, and project access administration across AirREST Hub (including profile updates, password resets, deactivation/reactivation, and role changes on non-`superadmin` accounts, plus team/project administration across the Hub) without granting universal workspace data access in AirREST Extension or Desktop unless explicitly assigned (`Access Management Only` notice in Hub for unassigned project collections/environments, explicit-role gating on assigned Hub projects, and workspace-scoped team/project discovery in the client).
- **System Capabilities, Role Management & Security Audit Trail**:
  - Added granular computed capability permissions on authenticated user profiles (`users:*`, `teams:*`, `projects:*`, `workspace:bypass`, `system:settings`) separating Hub administrative authority from universal workspace data access.
  - Added **Change Role** management in AirREST Hub for `superadmin` and `access_manager` accounts with anti-self-modification, strict `superadmin`-only protection for root accounts, and automatic session revocation on role changes.
  - Added an append-only security audit log recording user lifecycle mutations, team and project CRUD, membership changes, feature-policy updates, non-dry-run retention cleanups, collection moves, and collection/environment `min_role` changes—consolidated with a dedicated **Audit Logs** sidebar section in AirREST Hub (`superadmin` only) supporting action, target-type, and scope filtering plus configurable audit-log retention cleanup.
- **AirREST Hub User Directory Controls & Compact Editing**:
  - Consolidated user profile editing, password resets, and role updates into a single tabbed **Edit User** modal and hid raw User IDs from the directory table for a cleaner, less crowded action layout.
  - Added client-side pagination (`10`, `20`, `30`, `40`, or `50` rows per page), multi-column sorting (header toggles and sort selector across user name, email, role, and timestamps), and a collapsible multi-condition **Advanced Filters** builder (`role` equals/not equals; `name` and `email` contains/equals/starts with).
- **AirREST Hub Self-Service Account Menu (Edit Profile & Change Password)**:
  - Replaced the standalone sign-out button in the top-right Hub navbar with a user dropdown menu offering **Edit Profile**, **Change Password**, and **Sign Out**, backed by a tabbed account settings modal for updating your display name or changing your password (with current-password verification and session token rotation).

### Changed
- **AirREST Hub Login Server Endpoint Visibility**: Expanded the **Server Endpoint** configuration input by default on the AirREST Hub sign-in screen to match the Extension and Desktop login modal.

### Security
- Removed legacy client and backend role-alias handling that treated `'admin'` as a universal workspace bypass, ensuring both `admin` and `access_manager` accounts obey normal team, project, and personal workspace isolation rules across AirREST Extension, Desktop, and Hub.
- Hardened `access_manager` and team/project boundaries so `access_manager` cannot create, inspect via minimal directory search, modify, reset passwords, deactivate, promote, or demote `superadmin` accounts, cannot self-assign or assign peer `access_manager` accounts without explicit Team/Project Admin membership, enforces parent-team membership across all project member assignments, minimizes `/api/v1/users/search` responses, and scopes `min_role` mutations on create to `maintainer`/`admin`.
- Updated AirREST Hub team and project member assignment modals to exclude the signed-in user from search/selection lists and display membership and deletion errors inline inside modals instead of browser alert dialogs.

## [1.11.0] - 2026-12-03

### Added
- **JWT Bearer Signer Authorization *(Beta)***:
  - Added dynamic **JWT Bearer** signing across Collections, Folders, and Requests (participating in **Authorization Inheritance**), supporting `HS256`/`HS384`/`HS512` (plain or Base64-encoded secrets) and `RS256`/`RS384`/`RS512`, `ES256`/`ES384`/`ES512`, and `PS256`/`PS384`/`PS512` (unencrypted PKCS#8, PKCS#1 RSA, and SEC1 EC PEM private keys).
  - Added JSON payload and custom JOSE header (`kid`, `typ`) configuration with `{{variable}}` and dynamic token interpolation, optional auto-claims (`iat`, `exp` TTL, `jti`), customizable **Request Header** (header name & prefix) or **URL Query Parameter** placement, inline JSON validation, a one-click **Generate Preview JWT** action, and a **Beta** indicator notice matching OAuth 2.0 and AWS Signature v4.
  - Integrated JWT Bearer with read-only Header and Query Params previews and override warnings, live-signed **Copy as cURL**, secret-safe `.http` annotations and Saved Examples snapshots, Postman v2.1 `jwt` import/export round-trip, Desktop Native Performance Runner (`HS*` per-iteration native signing and per-run pre-signing for asymmetric algorithms), and Cloud Sync validation.
- **Digest Authentication *(Beta)***:
  - Added HTTP **Digest Auth** (RFC 7616 / RFC 2617) across Collections, Folders, and Requests (participating in **Authorization Inheritance**), supporting `MD5`, `MD5-sess`, `SHA-256`, `SHA-256-sess`, `SHA-512-256`, and `SHA-512-256-sess` with `Auto` strongest-challenge negotiation, `auth`, `auth-int` (with entity-body hashing), and legacy RFC 2069 compatibility.
  - Added automatic `401 WWW-Authenticate` challenge-response with bounded in-memory session nonce caching (`nc` auto-increment, `stale=true` re-challenge, manual nonce cache bypass, and an option to disable automatic 401 retries) plus a Response Inspector handshake summary and Web CORS diagnostic hint.
  - Integrated Digest Auth with read-only Header previews and override warnings, `--digest -u` **Copy as cURL** export & import, secret-safe `.http` annotations, Postman v2.1 `digest` round-trip import/export, Native Desktop Performance Runner high-concurrency challenge-response & shared nonce cache, and Cloud Sync validation.
- **Unified Version (`1.11.0`)**: Synchronized the unified version across all app manifests, packages, and release metadata.

## [1.10.0] - 2026-12-02

### Added
- **End-to-End AWS Signature v4 (`awsv4`) Authorization *(Beta)* (`awsSigV4.ts`, `AwsV4ConfigPanel.tsx`, `aws_sigv4.rs`)**:
  - Extended `AuthConfig` & `CollectionAuthConfig` (`packages/common/src/types/api.ts`) with `'awsv4'` (`accessKey`, `secretKey`, `region`, `service`, `sessionToken`, `addAuthDataToQuery`, `expires`), integrated seamlessly with Collection/Folder/Request Auth Inheritance and Postman v2.1 `type: "awsv4"` import/export round-trip (`postman.ts`).
  - Implemented pure TypeScript SigV4 signing engine (`packages/common/src/lib/awsSigV4.ts` via Web Crypto HMAC-SHA256 / SHA-256) supporting both **Header mode** (`Authorization: AWS4-HMAC-SHA256 ...`, `X-Amz-Date`, `X-Amz-Content-Sha256`, optional `X-Amz-Security-Token`) and **URL Query mode** (`addAuthDataToQuery`, generating presigned `X-Amz-Algorithm`, `X-Amz-Credential`, `X-Amz-Date`, `X-Amz-Expires`, `X-Amz-SignedHeaders`, optional `X-Amz-Security-Token`, and `X-Amz-Signature`).
  - Added smart AWS hostname auto-inference (`inferAwsRegionAndService` for `*.amazonaws.com` hosts with `us-east-1` / `execute-api` fallbacks), S3-specific handling (`service === 's3'`: single-encoded canonical URI paths, required `x-amz-content-sha256` in Header mode, and `UNSIGNED-PAYLOAD` in Query presign mode vs. double-encoded URIs for other AWS services), a safe minimal `SignedHeaders` set (`host`, `x-amz-*`, `content-type`) avoiding volatile browser-mutated headers, and deterministic `multipart/form-data` byte serialization (`buildDeterministicMultipartBody`) & `binary` attachment payload hashing across `fetcher.ts` (`prepareRequestAsync`).
  - Implemented native Rust SigV4 signing (`apps/native/src-tauri/src/aws_sigv4.rs`, `perf_runner.rs`) with `sha2`, `hmac`, `hex`, and zero-dependency UTC date formatting so every request in the Native Desktop Performance Runner receives fresh per-iteration `X-Amz-Date` and deterministic payload hashes (plus cross-origin redirect stripping for `x-amz-*` headers).
  - Built `<AwsV4ConfigPanel />` with masked `SecretKey` & `Session Token` inputs (`VariableInput`) and collapsible Advanced Configuration, added multi-row read-only `From Auth` / `Auth · Inherited` header & query parameter previews in `RequestEditor.tsx` (`authPreviews`), added live-signed **Copy as cURL** (`generateCurlCommandAsync`) and safe `.http` export annotations & materialized Saved Examples snapshots without leaking `secretKey`, and added a subtle **Beta** notice badge below the `Type:` selector in `AuthConfigFields.tsx` for both `OAuth 2.0` and `AWS Signature`.
  - Added Go backend `ValidateAwsV4Config` validation (`item_validation.go`), synchronized OpenAPI/API contract specs (`openapi.yaml`, `openapi.json`, `API_CONTRACT.md`), and added comprehensive unit tests in `scripts/awsv4-auth.test.mjs` (`npm run test:awsv4`).
  - Added a zero-dependency in-memory mock OAuth 2.0 + AWS Signature v4 verification server in `scripts/mock-auth-server.mjs` (`npm run mock:auth`, listening on `http://127.0.0.1:8787` with `/oauth/authorize`, `/oauth/callback`, `/oauth/token`, `/api/oauth/*`, and `/aws/*` routes) for manual end-to-end flow testing.
- **Unified Version (`1.10.0`)**: Bumped unified version manifests (`package.json`, `package-lock.json`, `apps/extension`, `apps/hub`, `apps/native`, `@airrest/common`, `Cargo.toml`, `README.md`, and `packages/common/src/lib/postman.ts`) to `1.10.0`.

## [1.9.0] - 2026-12-02

### Added
- **End-to-End OAuth 2.0 Authorization Suite (`oauth2Client.ts`, `oauth2Storage.ts`, `OAuth2ConfigPanel.tsx`, `oauth_loopback.rs`)**:
  - Extended `AuthConfig` and `CollectionAuthConfig` (`packages/common/src/types/api.ts`) with full `'oauth2'` support (`OAuth2Config`, `OAuth2ExtraParam`, `StoredOAuth2Token`) integrated seamlessly with Collection/Folder/Request Auth Inheritance and Postman v2.1 import/export round-trip (`postman.ts`).
  - Added pure OAuth 2.0 engine (`packages/common/src/lib/oauth2Client.ts`) supporting all 6 grant types (`authorization_code_with_pkce` with RFC 7636 `S256`/`plain` code challenge, `authorization_code`, `implicit` via URL `#fragment` response capture, `client_credentials`, `password_credentials`, `refresh_token`), CSPRNG state verification, URL/callback/fragment parsing, Basic Header vs Body client authentication, `access_token` vs `id_token` selection, custom Header Prefix (including empty raw prefix) or URL Query Parameter attachment (`addTokenTo: 'query'`), JSON + `application/x-www-form-urlencoded` token responses, collapsible `extraParams` (`auth`/`token`/`refresh`), 30s pre-flight auto-refresh with concurrent refresh deduplication, and 1 automatic retry on HTTP `401` across `sendRequest`, Functional Runner, and Chained Runner (plus pre-run refresh & materialization for JS and Native Rust Performance Runners).
  - Implemented strict local token security isolation (`packages/common/src/lib/oauth2Storage.ts`, IndexedDB `airrest-oauth2-tokens` keyed per workspace/cloud scope): generated runtime tokens never sync to Cloud (`sanitizeAuthConfigForUpstream` strips `selectedTokenId` across `cloudApi.ts`, `oauth2Client.ts`, and `duplicate.ts`), never persist into Zustand localStorage, and never leak into Postman / `.http` exports, with automatic offline workspace and cloud account cleanup hooks.
  - Added platform interactive browser flows: MV3 Chrome Extension popup window + `tabId`-scoped `chrome.webRequest` / `tabs.onUpdated` redirect & `#fragment` capture in `apps/extension/public/service-worker.js` & `chromeAdapter.ts` (zero new manifest permissions), Desktop Tauri `#[cfg(desktop)]` ephemeral RFC 8252 loopback HTTP listener (`apps/native/src-tauri/src/oauth_loopback.rs` with CSP/X-Frame-Options static completion HTML, hash-verified CSP `#fragment` relay for Implicit grant, Rust unit tests, and cancellation hooks in `lib.rs`/`build.rs`/`desktop.json`), and Manual Callback Paste fallback (`OAuth2ManualCallbackModal.tsx`) for Android/Web or custom redirect URIs.
  - Built `<OAuth2ConfigPanel />`, `<OAuth2ManageTokensModal />`, and `<OAuth2ManualCallbackModal />` inside `<AuthConfigFields />` and wired OAuth 2.0 header/query previews, duplicate override warnings, and Copy as cURL support into `RequestEditor.tsx` & `ContainerTabView.tsx`; updated Go validation (`item_validation.go`), OpenAPI/API contract docs (`openapi.yaml`, `openapi.json`, `API_CONTRACT.md`), and added `scripts/oauth2-auth.test.mjs` (`npm run test:oauth2`).
- **End-to-End Authorization Inheritance (`Collection → Folder → Subfolder → Request`)**:
  - Extended `AuthConfig['type']` (`packages/common/src/types/api.ts`) with `'inherit'` alongside `'none' | 'bearer' | 'basic' | 'apikey'`, and added `auth?: AuthConfig` on both `Collection` (concrete types only) and folder `CollectionItem` nodes (supporting `'inherit'`, explicit `'none'` to block parent auth, or concrete auth overrides).
  - Added pure inheritance resolution helpers in `packages/common/src/lib/authHeaders.ts` (`resolveEffectiveRequestAuth`, `resolveEffectiveFolderAuth`, `resolveInheritedAuthFromChain`, `findItemAncestorChain`, `normalizeCollectionAuth`, `normalizeItemAuth`, `areAuthConfigsEqual`, and `withEffectiveAuth`), resolving dynamically up nested ancestor folders to the owning collection while keeping legacy folders (`auth: undefined`) transparent and legacy saved requests (`auth: { type: 'none' }`) untouched.
  - Defaulted newly created folders (`createFolder`) and requests inside collections (`createRequestInCollection`) to `{ type: 'inherit' }` while keeping scratch/unsaved tabs at `{ type: 'none' }`, and added `updateCollectionAuth`, `updateFolderAuth`, `containerAuthDrafts`, `setContainerAuthDraft`, and `initialSection` navigation support in `openCollectionTab` / `openFolderTab`.
  - Built reusable `<AuthConfigFields />` (`packages/common/src/components/AuthConfigFields.tsx`) and added an **Authorization** inner tab to `ContainerTabView.tsx` for both Collections and Folders with explicit draft + **Save Authorization** / **Discard** controls, read-only guards, and parent source jump links; updated `RequestEditor.tsx` with an inheritance source banner (e.g., *"Inherited from Collection ..."* + **`Open Collection/Folder Auth`** button), disabled `'inherit'` with guidance on scratch/unsaved tabs, and `Auth · Inherited` preview badges.
- **API Key Query Parameter Preview & Duplicate Override Warnings (`authHeaders.ts`, `RequestEditor.tsx`)**:
  - Added `deriveAuthQueryPreview`, `formatOverriddenQueryParamWarning`, and `analyzeQueryParamsForEditor` in `packages/common/src/lib/authHeaders.ts`.
  - Wired read-only `From Auth` / `Auth · Inherited` query parameter preview rows, quick navigation (`Edit in Auth` / `Open Collection/Folder Auth`), duplicate manual query parameter override warnings, and effective count badges into the **Params** tab in `RequestEditor.tsx`.
- **Full-Stack Go Backend Collection & Folder Auth Storage (`020_add_collection_auth.sql`)**:
  - Added PostgreSQL migration `backend/core/repository/migrations/020_add_collection_auth.sql` adding `collections.auth JSONB NOT NULL DEFAULT '{"type":"none"}'::jsonb`.
  - Added `ValidateCollectionAuthConfig` (rejecting `'inherit'` on root collections with HTTP `400`) while extending `ValidateCollectionItem` / `ValidateImportItem` to allow `'inherit'` on both folders and requests, preserved `existing.Auth` when omitted on partial `UpdateCollection` / `UpdateItem` requests, and wired `collections.auth` across `collection_repo.go`, `sync_service.go`, `collection_examples_repo.go`, and `duplicate.go`.
  - Synchronized `backend/openapi.yaml` (`CollectionAuthConfig` + updated `AuthConfig`), `backend/openapi.json`, `backend/API_CONTRACT.md`, `backend/airrest_api_collection.json`, and `scripts/api-contract-parity.test.mjs`.
- **Automated Test Coverage (`scripts/auth-inheritance.test.mjs`)**:
  - Added unit and integration tests covering multi-level auth inheritance resolution, API Key query param preview & collision warnings, Postman v2.1 round-trip & unsupported auth warnings, cURL/`.http` exports, diff/clone/duplicate/cloudSyncTransformer preservation, and Performance/Functional/Chained runner resolution, plus Go backend validation tests in `backend/core/service/item_validation_test.go`.
- **Unified Version (`1.9.0`)**: Bumped unified version manifests (`package.json`, `package-lock.json`, `apps/extension`, `apps/hub`, `apps/native`, `@airrest/common`, `Cargo.toml`, `README.md`, and `packages/common/src/lib/postman.ts`) to `1.9.0`.

### Changed
- **Postman v2.1 Import/Export Parity (`packages/common/src/lib/postman.ts`, `importBatch.ts`, `ImportModal.tsx`)**:
  - Preserved collection-level and folder-level `auth` on import instead of flattening credentials onto every child request, importing child items without explicit auth as `{ type: 'inherit' }`.
  - Added `parsePostmanAuthDetailed` and `authImportSummary` so unsupported Postman auth schemes (e.g., `awsv4`, `digest`, `ntlm`, `hawk`, `oauth1`) safely default to `{ type: 'none' }` (never inheriting unintended parent credentials) and display a concise warning in `ImportModal` (both single-file and multi-file batch imports).
  - Updated `exportPostmanCollection` to export root collection & folder `auth`, omit `auth` (`undefined`) for `'inherit'`, and emit explicit `{ type: 'noauth' }` for `'none'`.
- **Execution, History, Saved Examples, Exports & Runners (`requestTabsSlice.ts`, `curl.ts`, `httpFile.ts`, `ExportModal.tsx`, `perfLaunch.ts`, `chainOverrides.ts`)**:
  - Resolved effective inherited auth before dispatching in `sendRequest` (storing concrete resolved auth in `HistoryItem` and `capturedRequest` / Saved Examples so snapshots replay standalone), when generating cURL / `.http` exports (collection, folder, and single request), and inside Performance, Functional, and Chained runners prior to dispatch and step overrides.
  - Preserved `collection.auth` and folder `item.auth` across `requestDiff.ts`, `duplicate.ts`, `cloudSyncTransformer.ts`, `cloudApi.ts`, and `cloudSyncCollections.ts`.

## [1.8.0] - 2026-12-01

### Added
- **`Overview` Tab, Environment Audit Metadata & Standardized Date Display (`OverviewMetadataCard.tsx`, `EnvironmentModal.tsx`, `overviewMetadata.ts`, `dateFormat.ts`, `ContainerTabView.tsx`, `RequestEditor.tsx`, `TabBar.tsx`)**:
  - Replaced the `Description` tab label with **`Overview`** in `ContainerTabView.tsx` (Collections & Folders) and `RequestEditor.tsx` (Requests) while retaining the internal `'description'` section key for backward compatibility with persisted UI state and tests, and added a collapsible 2-column **Created** & **Last modified** card (`datesOnly` + `collapsible` on `OverviewMetadataCard`, expanded by default on desktop and collapsed on mobile), a mobile Environment selector accordion, a more compact header, horizontally scrollable variable table, and a top-right `+ Add Variable` toolbar button in `EnvironmentModal.tsx`.
  - Added `<OverviewMetadataCard />` showing **Created** and **Last modified** timestamps (standardized `D MMM YYYY HH:mm:ss` local format with English month abbreviations, e.g. `1 Dec 2026 14:00:21`, via `formatDateTimeDisplay` across Extension, Native App, Report Views/Exporters, and Hub with ISO-8601 hover tooltips), **Scope** (`Team Project` / `Personal Workspace` / `Local Offline`), **Version** (including Cloud folders), and **Min Role** (inherited on Folders & Requests). In Cloud mode, displays creator/modifier identity as `Name [email]` or `Name [email] (inactive)` for deactivated accounts, while cleanly omitting actor labels for legacy items (`created_by = NULL`) and Offline mode.
  - Extended `CollectionItem`, `Collection`, `ApiRequest`, and `Environment` types (`packages/common/src/types/api.ts`), `cloudSyncTransformer.ts` (including folder `createdAt`, `updatedAt`, and `version`), `requestDiff.ts` (`findSavedRequestInCollections` returning `savedItem`), `storeHelpers.ts`, `environmentSlice.ts` (keeping local session-only `Current Value` / `Reset All` / script updates separate from server `Last modified` metadata in Cloud mode), and `collectionCrudMoveSlice.ts` to map and maintain audit metadata across local edits and cloud sync.
- **Full-Stack Audit Trail, User Soft Delete & Reactivation (`015_user_soft_delete_and_audit_trail.sql`, `user_repo.go`, `collection_repo.go`, `environment_repo.go`, `sync_service.go`, `admin_handler.go`)**:
  - Added PostgreSQL migration `backend/core/repository/migrations/015_user_soft_delete_and_audit_trail.sql` adding `created_by`, `last_modified_by`, `deleted_at`, and `deleted_by` to `users` (replacing the global email unique constraint with partial unique index `idx_users_active_email WHERE deleted_at IS NULL`), `deleted_by` to `collections`, and `created_by` + `deleted_by` to `collection_items` and `environments`.
  - Updated `UserRepository.Delete` to soft-delete accounts (revoking sessions via `token_version + 1` and clearing `team_members` / `project_members` while preserving personal `workspaces` and original `created_by` / `last_modified_by` audit references), filtered active-user queries (`GetByEmail`, `GetByID`, `CountSuperadmins`, `SearchUsers`, `UpdateProfile`, `UpdatePassword`, and member listings) with `deleted_at IS NULL`, and added `POST /api/v1/admin/users/{userId}/reactivate` plus `GET /api/v1/admin/users?status=active|inactive|all`.
  - Added `LEFT JOIN users` resolution (`created_by_name`, `created_by_email`, `created_by_inactive`, `last_modified_by_*`, `deleted_by_*`) across collection, item, environment, example, and `/api/v1/sync/pull` queries, and synchronized `backend/openapi.yaml`, `backend/openapi.json`, `backend/API_CONTRACT.md`, `backend/airrest_api_collection.json`, and `scripts/api-contract-parity.test.mjs`.
- **Hub Superadmin Active / Inactive User Directory & Reactivate (`apps/hub/src/pages/SuperadminView.tsx`, `apps/hub/src/lib/api.ts`)**:
  - Split the Superadmin directory into **Active Users** and **Inactive Users** tabs with live counts, updated deactivation controls from **Delete** to **Deactivate**, displayed `Deactivated At` and `Deactivated By` in the inactive directory, and added **Reactivate** with `409 Conflict` email-collision feedback.
- **Team & Project Audit Trail, Soft Delete & Partial Indexes (`016_team_project_audit_and_soft_delete.sql`, `team_repo.go`, `project_repo.go`, `TeamsView.tsx`, `ProjectsView.tsx`)**:
  - Added PostgreSQL migration `backend/core/repository/migrations/016_team_project_audit_and_soft_delete.sql` adding `last_modified_by`, `deleted_at`, and `deleted_by` to `teams` and `projects`, adding composite active partial indexes (`WHERE deleted_at IS NULL`) across `teams`, `projects`, `collections`, `collection_items`, and `environments` (while preserving full `idx_*_sync` indexes for delta pull tombstones), and replacing `idx_users_deleted_at` with targeted active/inactive user partial indexes.
  - Updated `TeamRepository` and `ProjectRepository` with `LEFT JOIN users` actor metadata resolution (`created_by_*`, `last_modified_by_*`, `deleted_by_*`), transactional soft delete (cascading active Team soft deletes to child Projects), `deleted_at IS NULL` guards across Team/Project membership, `CollectionService.CheckPermission`, `ReportService.checkScopeAccess`, and `authorizeImportScope` (including Superadmins), and synchronized `backend/openapi.yaml`, `backend/openapi.json`, `backend/API_CONTRACT.md`, `backend/README.md`, and `scripts/api-contract-parity.test.mjs`.
  - Updated Hub `Team`, `Project`, `Collection`, and `Environment` TypeScript interfaces (`apps/hub/src/types/index.ts`), added compact **Created** and **Last modified** audit banners (using `@airrest/common/date` `1 Dec 2026 14:00:21` formatting, `Name [email]`, and `(inactive)` badges via `apps/hub/src/lib/audit.ts`) across `TeamsView`, `ProjectsView` (Projects, Project Collections level, and Project Environments), and `SuperadminView`, and updated non-destructive delete modal copy.
- **Duplicate Environment (`DuplicateEnvironmentModal.tsx`, `EnvironmentModal.tsx`, `duplicate.ts`, `duplicateSlice.ts`, `017_environment_duplicate_operations.sql`)**:
  - Added **Duplicate Environment** actions in `EnvironmentModal.tsx` (row quick-action & header toolbar) opening `DuplicateEnvironmentModal.tsx` with the active workspace/scope pre-selected for 1-click same-scope copying as well as cross-scope target selection (`Offline → Offline`, `Offline → Personal/Team Cloud`, `Personal → Personal/Team Cloud`, and `Project → Project` with `env:write` permission filtering, blocking `Project → Personal` and `Cloud → Offline`).
  - Added `resolveDuplicateEnvironmentName` (appending `" copy"` in the same container and enforcing the `100`-character environment name limit), `duplicateEnvironmentData` (regenerating environment & variable UUIDs and always resetting local session `Current Value` to `Initial Value` so local secrets never carry over), unsaved variable draft confirmation before opening the modal, and automatic same-scope selection inside `EnvironmentModal` without altering `activeEnvironmentId`.
  - Fixed `EnvironmentModal.tsx` hiding the Delete Environment button when a workspace or team project contained only a single environment (such as right after duplicating into an empty project), added an empty-workspace state when the last environment is removed, and added JWT-role fallback for superadmin/admin permission resolution.
  - Added PostgreSQL migration `backend/core/repository/migrations/017_environment_duplicate_operations.sql` and atomic idempotent endpoints `POST /api/v1/environments/{id}/duplicate` and `POST /api/v1/environments/import-duplicate` (with `env:write` + source `min_role` enforcement, `min_role` clamping on project targets, 1.2s debounced edit flushing prior to cloud duplication, `PendingDuplicateRecovery` support, and full parity across `backend/openapi.yaml`, `backend/openapi.json`, `backend/API_CONTRACT.md`, `backend/airrest_api_collection.json`, and `scripts/api-contract-parity.test.mjs`).
- **Scheduled Retention Cleanup Endpoint (`POST /api/v1/admin/retention/cleanup`, `019_retention_cleanup_indexes.sql`, `retention_repo.go`, `retention_service.go`, `retention_handler.go`)**:
  - Added PostgreSQL migration `backend/core/repository/migrations/019_retention_cleanup_indexes.sql` adding partial indexes (`WHERE deleted_at IS NOT NULL`) across `teams`, `projects`, `workspaces`, `collections`, `collection_items`, and `environments`.
  - Added `POST /api/v1/admin/retention/cleanup` protected by `RequireSuperadminOrCronSecret` (supporting Superadmin Bearer JWT or optional high-entropy `CRON_SECRET` via `X-Cron-Secret` header), serialized with transaction-scoped `pg_try_advisory_xact_lock`, `SET LOCAL lock_timeout = '5s'`, `SET LOCAL statement_timeout = '30s'`, and a `240s` bounded CTE batch loop (`containerLimit <= 100`, default `batch_size = 500`) that purges soft-deleted entities older than `RETENTION_DAYS` (`90` default, excluding `users`, default workspaces, and active `run_reports`) plus expired idempotency receipts older than `RECEIPT_RETENTION_DAYS` (`30` default), with `dry_run` inspection and structured `slog` audit logging.
  - Added configuration (`RETENTION_DAYS`, `RECEIPT_RETENTION_DAYS`, `CRON_SECRET`) in `config.go` and `.env.example`, unit and PostgreSQL integration tests in `retention_handler_test.go`, `config_test.go`, and `security_integration_test.go`, AKS `CronJob` documentation in `backend/README.md`, and synchronized `backend/openapi.yaml`, `backend/openapi.json`, `backend/API_CONTRACT.md`, `backend/airrest_api_collection.json`, and `scripts/api-contract-parity.test.mjs`.
- **Unified Version (`1.8.0`)**: Bumped unified version manifests (`package.json`, `package-lock.json`, `apps/extension`, `apps/hub`, `apps/native`, `@airrest/common`, `Cargo.toml`, Android `tauri.properties`, `README.md`, and `postman.ts`) to `1.8.0`.

### Changed
- **Personal Workspace Soft Delete & Cascading Tombstones (`018_workspace_soft_delete.sql`, `workspace_repo.go`, `workspace_service.go`)**:
  - Added PostgreSQL migration `backend/core/repository/migrations/018_workspace_soft_delete.sql` adding `last_modified_by`, `deleted_at`, and `deleted_by` to `workspaces` along with partial index `idx_workspaces_active_owner (owner_id, is_default DESC, created_at ASC) WHERE deleted_at IS NULL`.
  - Replaced `DELETE FROM workspaces` in `WorkspaceRepository.Delete` with a transactional soft delete (`deleted_at`, `deleted_by`, `last_modified_by` recording the acting `user.ID`) that atomically cascades tombstones (`deleted_at`, `deleted_by`, `last_modified_by`, `version + 1`) to active `collections`, `collection_items`, and `environments` within the workspace while preserving `run_reports` rows behind workspace access checks.
  - Filtered `deleted_at IS NULL` across `WorkspaceRepository.ListByOwner`, `GetByID`, `Update`, `authorizeImportScope`, `authorizeScopeWithPermissionInTx` (`duplicate.go`), and `UserRepository.Reactivate`, enforced `404 Not Found` checks for Superadmins on deleted/missing workspaces in `CollectionService.CheckPermission` and `ReportService.checkScopeAccess`, mapped not-found scope errors to `404` in `writeSyncError` (`sync_handler.go`), updated `security_integration_test.go` (`team_members` setup, `/api/v1/items`, and `kind=functional` report query assertions) plus unit tests in `report_handler_test.go` and `sync_handler_test.go`, and synchronized `backend/openapi.yaml`, `backend/openapi.json`, `backend/API_CONTRACT.md`, `backend/README.md`, and `scripts/api-contract-parity.test.mjs`.

## [1.7.0] - 2026-11-30

### Added
- **Manual Cloud Sync for Performance, Functional & Chained Run Reports (`014_cloud_reports.sql`, `report_service.go`, `report_handler.go`, `cloudReports.ts`, `CloudReportSyncControls.tsx`)**:
  - **PostgreSQL Schema, Retention & Limits (`backend/core/repository/migrations/014_cloud_reports.sql`, `backend/config/config.go`)**: Added the `run_reports` table separating lightweight indexed metadata + `summary_json` from `report_json`, configurable via `MAX_CLOUD_REPORTS_PER_SCOPE` (default `50` per workspace/project per kind with advisory-locked oldest-first auto-pruning), `MAX_CLOUD_REPORT_BYTES` (`4 MiB`), and `MAX_CLOUD_REPORT_GZIP_BYTES` (`2 MiB`).
  - **REST API, RBAC, `min_role` Isolation & Collection Lifecycle (`backend/core/service/report_service.go`, `backend/core/repository/postgres/collection_repo.go`)**: Added `/api/v1/reports` (`GET` list metadata, `PUT` idempotent gzip-enabled upload returning `201`/`200` or `409` on cross-user collision, `GET /{id}` lazy detail hydration, `DELETE /{id}`), enforcing workspace ownership or project RBAC (`reader` read-only, `contributor+` upload, uploader or `maintainer`/`admin` delete) and server-derived `min_role` across both single-collection reports and multi-collection Chained runs (including retroactive `min_role` upgrades). Soft-deleting a collection deletes its bound reports; moving a collection within the same scope class (`Project → Project`, `Private → Private`) moves & prunes bound reports while `Private → Project` moves leave private snapshots detached in the origin workspace. Synchronized `backend/openapi.yaml`, `backend/openapi.json`, `backend/API_CONTRACT.md`, `backend/airrest_api_collection.json`, and `scripts/api-contract-parity.test.mjs`.
  - **Sanitized Client Sync, Lazy Runs History & Cloud-First Delete (`packages/common/src/lib/cloudReports.ts`, `chainExtractor.ts`, `cloudApi.ts`, `perfStorage.ts`, `PerformanceTabView.tsx`)**: Closed inline-secret and `user:pass@host` URL redaction parity gaps in `sanitizeChainedReportForStorageOrExport`; added explicit **`Sync to Cloud`** / **`Synced`** header controls (strictly disabled in Offline Edition, offline mode, `running` state, session-only imports, and project `reader` role) with `4 MiB` / `2 MiB` gzip size guards; merged `Local` / `Synced` / `Cloud` history items into existing **Runs History**, **Last Report (N)**, Performance **Compare** baselines, and an **"All Cloud Chain Reports in Scope"** section with lazy detail loading, stale local `Synced` reconciliation on server prune/delete, and cloud-first delete confirmation with retry / delete-local-only recovery.
- **Chained Run & Saved Chains (`Chains` Sidebar Tab, `Chained` Runner Mode, `chainedRunner.ts`, `chainExtractor.ts`, `chainOverrides.ts`, `chainSessionStore.ts`, `chainStorage.ts`, `chainReportExporter.ts`)**:
  - **Dedicated `Chains` Tab & 3rd Runner Mode**: Added a `Chains` tab to the Sidebar (`Collections | Chains | History`) for creating, renaming, duplicating, deleting, and importing/exporting (`.airrest-chain.json`) reusable API request chains locally per workspace/scope in IndexedDB (`airrest-chains`), alongside a `Chained` mode in the Runner tab (`Functional | Chained | Performance`) and `Chained Run` actions in Collection/Folder context menus with **Save Chain / Save as Chain**.
  - **Cross-Collection & Repeatable Steps with Per-Step Overrides**: Decoupled `stepId` from `itemId` so chains can compose live request references across multiple collections/folders and reuse the same request multiple times in a single workflow, with optional non-mutating per-step overrides for URL, query params, headers, auth, and body plus clear warnings if a source request is deleted.
  - **No-Code Declarative Response Extractors & One-Click JSON Path Picker (`JsonPathPicker.tsx`)**: Extract values between steps using JSON Path (`$.data.access_token`, `items[0].id`, quoted bracket keys), case-insensitive Response Headers, HTTP Status, or bounded Regex—with prototype-pollution guards, `Required` fail-fast flags, `Secret` masking, opt-in per-extractor `Save to Active Environment`, full Pre/Post JS script support, and interactive one-click JSON field picking directly from captured step responses.
  - **Fail-Fast Orchestration, Partial Run & Variable Flow Inspector (`ChainStepPipelinePanel.tsx`, `ChainStepConfigPanel.tsx`, `ChainedReportView.tsx`)**: Added visual variable flow connectors (`→ {{token}}`) between pipeline cards, per-step `Expected HTTP Status` (`200`, `2xx`, `200,201`, ranges) and `onError` (`stop` / `continue`), isolated Chain Initial Variables, optional Iterations + CSV/JSON Data File support, **Partial Run** (**Run up to here** and **Run from here** reusing cached session snapshots), and a dedicated Chained Report view with Resolved Inputs / Extracted Outputs traces.
  - **Per-Step Conditional Execution (`Run If` / `Skip If`) & Retry / Async Polling (`chainControlFlow.ts`)**: Added a multi-rule visual condition builder (`ALL`/`ANY`, `Run step if` / `Skip step if`, operators `exists`, `not_exists`, `equals`, `not_equals`, `contains`, `not_contains`, `gt`/`gte`/`lt`/`lte`, and bounded `matches_regex` with `{{var}}` interpolation) with a searchable available-variable picker (badged by upstream extractor step, Data File, Chain Initial, or Active Environment without exposing secret values), an inline hoverable `(i)` info tooltip explaining variable precedence and examples, and support for both **Skip step & continue** and **Stop chain cleanly (Early Exit)**; added dual-mode per-step **Retry & Polling** (`Retry on Error / Status Mismatch` and `Poll Until Response Matches` on JSON Path / Header / Status / Regex with optional **Stop & Fail Early If**, Fixed or Exponential `2x` backoff, optional Max Wait duration, and abortable delays) running `preRequestScript` fresh per attempt while running `postResponseScript` and `pm.test()` once on the final attempt, with an **`Attempts (N)`** inspector tab and HTML/JSON attempt history.
  - **Scoped History, Export & Secret Redaction (`perfStorage.ts` v4)**: Upgraded `airrest-perf-runs` IndexedDB to v4 with `chained_reports_scoped`, added sanitized JSON and XSS-safe HTML report exports, and enforced automatic masking/redaction (`[REDACTED]`) for explicit secret extractors and sensitive variable/query-param names across persisted history and exports while keeping raw bodies and temporary secret reveal strictly session-only in RAM.
- **Multi-Level Markdown Descriptions & Collection/Folder Workspace Tabs (`ContainerTabView.tsx`, `MarkdownDescriptionPanel.tsx`, `SafeMarkdown.tsx`, `markdownRenderer.ts`, `markdownToolbar.ts`, `012_add_item_description.sql`)**:
  - **Collection & Folder Tabs (`Description | Requests`)**: Clicking a Collection or Folder row in the Sidebar now opens a session-only tab in `TabBar` (auto-expanding the item if collapsed while chevron buttons independently toggle expand/collapse) with clickable folder breadcrumbs, inline renaming, item counts, read-only `reader` role guards, and two inner tabs—**`Description`** (default active) and **`Requests`** (hierarchical searchable tree with description snippets, subfolder expand/open, and quick `+ Add Request` / `+ Add Folder` actions).
  - **Request `Description` Inner Tab**: Added a leftmost **`Description`** tab in `RequestEditor` (`Description | Params | Headers | Auth | Body | Pre-request | Tests / Post-response`) while preserving **`Params`** as the default active section, featuring clickable Collection/Folder location breadcrumbs and live-bound Markdown documentation integrated with `isRequestModified`, `Ctrl+S`, Undo/Redo, and unsaved close prompts.
  - **XSS-Safe Zero-Dependency Markdown Renderer, Formatting Toolbar & Strict Backend Rejection**: Added a pure React AST GFM renderer (`zero dangerouslySetInnerHTML`, no raw HTML evaluation, no external `<img>` rendering, strict `http:`/`https:`/`mailto:` URL allowlist with `rel="noopener noreferrer nofollow"`) paired with a Preview/Edit Markdown formatting toolbar (`H1`–`H3`, Bold/Italic/Strikethrough, Inline Code, Code Block, Safe Link popover, Bullet/Numbered/Task lists, Blockquote, Table, Horizontal Rule, `Ctrl+B`/`Ctrl+I`/`Ctrl+K`/`Ctrl+S`), explicit Save/Cancel + dirty tab-close confirmation on Collection/Folder tabs, and strict backend + client validation (`ValidateDescription` in `backend/core/service/item_validation.go` rejecting dangerous HTML/script tags, inline `on*=` event handlers, executable `javascript:`/`vbscript:`/`data:` URIs, NUL bytes, invalid UTF-8, and >64 KiB payloads with `HTTP 400`).
  - **Full-Stack Persistence, Postman v2.1 & API Contract Sync**: Added `description` to `ApiRequest` and `CollectionItem`, PostgreSQL migration `backend/core/repository/migrations/012_add_item_description.sql`, Go repository/service/sync/duplicate support, Postman v2.1 import/export round-trip (`info.description`, folder `item.description`, and request `item.request.description` with fallback), and synchronized `backend/openapi.yaml`, `backend/openapi.json`, `backend/API_CONTRACT.md`, and `backend/airrest_api_collection.json`.
- **Collection Variables & `pm.collectionVariables` Full-Stack Support (`013_add_collection_variables.sql`, `variables.ts`, `ContainerTabView.tsx`, `scriptProtocol.ts`)**:
  - **Dual-Value Schema & PostgreSQL/Go Cloud Sync**: Added `variables JSONB NOT NULL DEFAULT '[]'::jsonb` to `collections` via migration `backend/core/repository/migrations/013_add_collection_variables.sql`, Go domain/handler/service/repository/sync/duplicate support with `ValidateVariablesArray`, and API contract parity across `backend/openapi.yaml`, `backend/openapi.json`, `backend/API_CONTRACT.md`, and `backend/airrest_api_collection.json`. Shared `Initial Value` syncs upstream while local `Current Value` is stripped from cloud writes and preserved across cloud delta pulls and `loadCollectionDetails`.
  - **Dedicated Collection `Variables` Tab (`ContainerTabView.tsx`) & RBAC**: Added a **`Variables`** inner tab on Collection workspace tabs (`Description | Requests | Variables`) with `Initial Value`, `Current Value`, enable toggles, `+ Add Variable`, `Reset All`, `Persist All`, row-level Save/Discard/Reset/Persist actions, and role-aware gating (`reader` can edit local `Current Value` and reset values without mutating shared `Initial Value`s).
  - **Postman v2.1 Round-Trip & Import Conflict Diff (`postman.ts`, `requestDiff.ts`, `ImportModal.tsx`)**: Added import/export support for Postman Collection `variable[]` arrays (exporting shared `Initial Value` and `disabled` flags without exposing local `Current Value`), UUID cloning in `cloneCollectionWithNewIds` and `duplicateCollectionTree`, and variable diff counts in `compareCollections` and `ImportModal`.
  - **Script Sandbox (`pm.collectionVariables`), Precedence & Runner Persistence**: Added `pm.collectionVariables` (`get`, `set`, `unset`, `has`, `clear`, `toObject`) across Extension (`sandbox.html`) and Desktop Native (`quickjs.worker.ts`) sandboxes isolated from `pm.environment`; implemented full interpolation & `pm.variables.get()` precedence (`Collection < Environment < Iteration Data < Local Script Variables`) across single requests, Pre-run Setup / VU loops in Performance Runner, Functional Runner, and Chained Runner (`'collection'` trace source); committed post-run/post-response mutations back to owning collection `currentValue` with `updatedCollectionVars` alert banners in `ResponseViewer`, `FunctionalReportView`, and `ChainedReportView`; and upgraded variable autocomplete (`getVariableSuggestions`, `AutocompletePortal`), hover tooltips (scope & override attribution), `Copy as cURL`, and `RequestEditor` script snippets.
- **`.http` / `.rest` & `http-client.env.json` Import / Export (`httpFile.ts`, `httpEnv.ts`, `ExportModal.tsx`)**:
  - **Zero-Dependency `.http` / `.rest` Parser & Exporter (`packages/common/src/lib/httpFile.ts`)**: Added VS Code REST Client & JetBrains HTTP Client interoperability supporting `###` request separators, `# @name` / `# @folder` / description comments, `@var = val` collection variables (mapping JetBrains `{{$uuid}}` / `{{$random.integer}}` to `{{$guid}}` / `{{$randomInt}}`), `:param` & `?query` extraction, URL-encoded & multipart form-data (`needsReselection` file stubs with warnings, zero automatic disk reads), GraphQL (`X-REQUEST-TYPE: GraphQL`), `< {% %}` / `> {% %}` inline scripts, and round-trip export (`exportCollectionAsHttp`, `exportFolderAsHttp`, `exportRequestAsHttp`) that reconstructs `Authorization`, `Content-Type`, and `@var` headers while strictly exporting `Initial Value`s only (never leaking `Current Value`s).
  - **JetBrains `http-client.env.json` & `.private.env.json` Support (`packages/common/src/lib/httpEnv.ts`)**: Added multi-environment import/export (including `$shared` inheritance), routing `*.private.env.json` values strictly into local-only `Current Value` (`initialValue: ''`), and exporting strictly `Initial Value`s in `http-client.env.json`.
  - **Unified Export Modal, Global Paste/Drop, Adapters & Studio Integration (`ExportModal.tsx`, `ImportModal.tsx`, `EnvironmentModal.tsx`, `Sidebar.tsx`, `RequestEditor.tsx`, `App.tsx`)**: Added `<ExportModal />` with live preview, Copy, and Save for Collections (`Postman v2.1 .json` vs `.http` / `.rest`), Folders (`.http` / `.rest`), Requests (`.http` / `.rest`), and Environments (`Postman Environment .json` vs `http-client.env.json` current/all); added global `Ctrl+V` instant New Request tab for standalone `.http` snippets vs `ImportModal` checklist & conflict dialog (`Skip` / `Import as Copy` / `Replace`) for multi-request/`@var` `.http` and `http-client.env.json` payloads; added 1-click `.http` copy button beside `cURL` in `RequestEditor.tsx`; updated `EnvironmentModal.tsx` multi-env conflict resolution queue; and enabled `.http`/`.rest` file pickers and Android SAF `text/plain` MIME mappings across `chromeAdapter.ts`, `tauriAdapter.ts`, and `importBatch.ts`.
- **Unified Version (`1.7.0`)**: Bumped unified version manifests (`package.json`, `package-lock.json`, `apps/extension`, `apps/hub`, `apps/native`, `@airrest/common`, `Cargo.toml`, Android `tauri.properties`, `README.md`, and `postman.ts`) to `1.7.0`.

### Fixed
- **Functional Runner & Report Title Synchronization (`perfLaunch.ts`, `PerformanceTabView.tsx`, `FunctionalReportView.tsx`)**: Updated runner tab titles to reflect the active mode (`— Functional`, `— Chain`, `— Performance`) both on launch and when switching modes inside the Runner tab, removed the redundant trailing `Functional` badge in `FunctionalReportView.tsx`, and normalized legacy `— Performance` / `— Runner` functional report headers.

## [1.6.3] - 2026-11-29

### Fixed
- **Performance Pre-run Setup (1x) Request Reordering (`RunSequencePanel`, `perfLaunch.ts`, `perfRunner.ts`)**: Added drag-and-drop and Move Up / Move Down arrow controls directly inside the **Pre-run Setup Requests** list (`RunSequencePanel.tsx`) and updated both UI display and runtime setup execution (`perfRunner.ts`) to follow the explicit `setupItemIds` order via `resolveOrderedSetupItems`, `moveSetupItemId`, and `reorderSetupItemIds` rather than being locked to the full collection sequence order.
- **Unified Version (`1.6.3`)**: Bumped unified version manifests (`package.json`, `package-lock.json`, `apps/extension`, `apps/hub`, `apps/native`, `@airrest/common`, `Cargo.toml`, Android `tauri.properties`, `README.md`, and `postman.ts`) to `1.6.3`.

## [1.6.2] - 2026-11-28

### Fixed
- **Desktop Native Performance Runner Command Registration (`apps/native/src-tauri/src/lib.rs`)**: Fixed `performance run failed: command start_performance_run not found` on Desktop by removing the trailing `.invoke_handler(tauri::generate_handler![])` call in `run()` that overwrote the `#[cfg(desktop)]` command handler (`start_performance_run`, `stop_performance_run`, `update_performance_variables`, `check_performance_capacity`), replacing it with a single mutually exclusive `register_app_invoke_handler(builder)` call prior to `.run(...)`, and adding a cross-layer contract regression test in `scripts/performance-testing.test.mjs`.
- **Unified Version (`1.6.2`)**: Bumped unified version manifests (`package.json`, `package-lock.json`, `apps/extension`, `apps/hub`, `apps/native`, `@airrest/common`, `Cargo.toml`, Android `tauri.properties`, `README.md`, and `postman.ts`) to `1.6.2`.

## [1.6.1] - 2026-11-28

### Changed
- **Modular Zustand Store Architecture (`packages/common/src/store/`)**:
  - Split the monolithic `useApiStore.ts` (`525.8 KB` / `11,769` lines) into cohesive, type-safe modules—[storeTypes.ts](packages/common/src/store/storeTypes.ts), [storeHelpers.ts](packages/common/src/store/storeHelpers.ts), [sliceContext.ts](packages/common/src/store/sliceContext.ts), [environmentSlice.ts](packages/common/src/store/slices/environmentSlice.ts), [requestTabsSlice.ts](packages/common/src/store/slices/requestTabsSlice.ts), [examplesAndPerformanceSlice.ts](packages/common/src/store/slices/examplesAndPerformanceSlice.ts), [collectionCrudMoveSlice.ts](packages/common/src/store/slices/collectionCrudMoveSlice.ts), [duplicateSlice.ts](packages/common/src/store/slices/duplicateSlice.ts), and [cloudAuthWorkspaceSlice.ts](packages/common/src/store/slices/cloudAuthWorkspaceSlice.ts)—reducing `useApiStore.ts` to a ~45 KB orchestrator while preserving full public API exports, per-store instance isolation, and zero runtime behavioral changes.
  - Updated VM test loaders and static contract assertions (`desktop-transport-lifecycle.test.mjs`, `tab-response-cache.test.mjs`, `extension-request-lifecycle.test.mjs`, `auth-header-state.test.mjs`, `collection-sync-retry.test.mjs`, `native-credential-storage.test.mjs`, `request-undo.test.mjs`, `move-folder.test.mjs`, `environment-draft-sync.test.mjs`, `collection-permission.test.mjs`, `report-share-import.test.mjs`) to resolve and verify the modular slice layout.
- **Unified Version (`1.6.1`)**: Bumped unified version manifests (`package.json`, `package-lock.json`, `apps/extension`, `apps/hub`, `apps/native`, `@airrest/common`, `Cargo.toml`, Android `tauri.properties`, `README.md`, and `postman.ts`) to `1.6.1`.

## [1.6.0] - 2026-11-27

### Added
- **File-Based Report Share & Smart Import (`.airrest-report.json`, `reportShare.ts`, `useReportImporter.ts`, `ReportImportResolveModal`, `SessionOnlyReportBanner`)**:
  - **Shareable `.airrest-report.json` Bundle with Auto Secret Redaction**: Both `PerformanceReportView` and `FunctionalReportView` now provide **Share (.airrest-report.json)** inside their **Export** menu—packaging `format: 'airrest-report-v1'` with source provenance (`sourceType`, `sourceId`, `sourceCollectionId`, `sourceCollectionName`, `sourceName`) and automatically redacting sensitive query parameters (`token`, `api_key`, `secret`, `password`, etc.) and URL authority credentials while preserving `{{template}}` placeholders and keeping zero report bytes in Cloud sync.
  - **Strict Validation, Mixed-Batch Support & Zero Workspace Mutation**: Import works through `ImportModal` (file picker, checklist preview sorting Collections/Environments before `Perf Report`/`Func Report` items, and direct JSON paste), window drag-and-drop, global `Ctrl+V`/`⌘+V` paste, and **Import Report** inside both runner `Runs (N)` menus (available even when `N === 0`) without mutating Collections or Environments.
  - **3-Tier Collection Matching, Cloud Partial Hydration & Session-Only Warning Mode**: Automatically hydrates Cloud `isPartial` collections via `loadCollectionDetails`, matches reports cleanly via exact `sourceId` (Tier 1), name-match confirmation (`Attach & Save to History` vs `Open Session-Only`, Tier 2), or temporary **Session-Only Read-Only** mode (Tier 3—never saved to IndexedDB, auto-cleared on tab close / workspace switch / logout, flagged with a `Session` badge in `TabBar` and an amber warning banner with **Attach to Collection...**, and keeping `Compare` / `Export` active while locking re-runs), plus `Open Existing` / `Save as Copy` / `Replace` resolution on duplicate report IDs and `Imported` badges on headers and run history items.
- **Performance & Functional Runner Edge-Case Hardening**:
  - **Auto-Sync on Run & Fail-Fast Pre-flight (`perfLaunch.ts`, `PerformanceTabView.tsx`)**: Automatically synchronizes edited Collection/Folder/Request definitions (URL, headers, params, body, auth, scripts) when clicking **Run** while preserving tab-level request ordering, selections, and `setupItemIds` (pruning deleted items cleanly); fails fast before execution when an attached CSV/JSON Data File's in-memory rows or a binary/form-data `File` attachment handle was cleared across reload.
  - **HTTP `3xx` Redirect Warning Mode (`perfRunner.ts`, `perf_runner.rs`, `functionalRunner.ts`, `PerformanceReportView`, `FunctionalReportView`)**: When **Follow HTTP redirects** is disabled, `300–399` responses are tracked as amber **Warnings** (`warningCount` in JS & Rust Performance engines without inflating `errorRatePct`; `'warning'` step status, `requestsWarned`, and `Warning` filter pill in Functional Runner) while keeping normal redirect following when enabled.
  - **Functional Runner HTTP `4xx`/`5xx`, `Keep variable values`, `Re-run Failed`, & High-Scale Safety**: Added an opt-in **Fail on HTTP 4xx/5xx** toggle (default `OFF`, matching Postman behavior while keeping prominent `4xx`/`5xx` status badges and emitting JUnit XML `<failure>` entries when enabled); skipped committing `Keep variable values` mutations when the user manually clicks **Stop** while retaining commits on normal finish or `stopOnError`; saved volatile per-run `runEnv` snapshots and `failedIterations` so **Re-run Failed** preserves chained tokens and re-executes only failed Data File iterations; prevented `setNextRequest()` + `stopOnError` from marking already-executed steps as skipped; and upgraded Functional Runner to `O(1)` incremental metrics, `200 ms` throttled live updates, and a `5,000`-step retention cap prioritizing `failed`/`error`/`warning` steps while keeping summary counters exact.
  - **Performance SLA Zero-Sample Handling, Token Refresh Cap, Lifecycle Locks & Scoped IndexedDB v3 (`perfThresholds.ts`, `perfStorage.ts`, `useApiStore.ts`)**: Skipped live auto-stop ticks for sample-dependent latency/error rules when `0` requests completed and marked zero-sample final SLA rules as `Not Evaluated` (`inconclusiveCount`, failing overall SLA when a run completes `0` requests); clamped Token Refresh to `effectiveNetwork` and paused retries after `3` consecutive failures; added cross-runner engine locking and ensured workspace switches / tab closes stop active Functional runs; and migrated `perfStorage.ts` to IndexedDB v3 composite scope-isolated keys (`${scopeKey}::${report.id}`) with automatic v2 migration so importing the same report ID across different workspaces never overwrites records.

### Changed
- **Dynamic Header Version Badge (`Header.tsx`, `appVersion.ts`, `apps/extension/vite.config.ts`)**: Replaced the static platform label pill (`Extension` / `Desktop App` / `Android App` / `Offline Edition`) next to the header logo with a dynamic `v<version>` badge resolved automatically from build-time `__AIRREST_VERSION__` (`package.json`), Chrome manifest runtime metadata, and `@airrest/common` fallback—keeping platform/edition info in the hover tooltip and staying automatically in sync on every version bump.
- **CI Quality & Tag-Scoped Release Pipelines (`.github/workflows/ci.yml`, `.github/workflows/desktop-release.yml`)**: Added a PostgreSQL 16 service container (`AIRREST_TEST_DATABASE_URL`), native Rust checks (`cargo check && cargo test`), `npm run test:api-contract-parity`, and `npm run build:all` to `ci.yml`; scoped `desktop-release.yml` jobs by tag prefix (`desktop-v*` vs `android-v*` vs `v*`), added Linux `.deb` `ar` header normalization (`scripts/fix-linux-deb.mjs`), and unified all release jobs on Node `22`.

### Fixed
- **Extension Sandbox Isolation, Batch File Guards & Studio State Safety (`sandbox.html`, `scriptRunner.ts`, `chromeAdapter.ts`, `ResponseViewer.tsx`, `examples.ts`, `postman.ts`, `useApiStore.ts`)**:
  - Isolated each browser extension script execution into a disposable per-run `<iframe>` backed by `MessageChannel` replies, null-prototype maps, and a 2 MiB output cap; enforced 50-file / 64 MiB batch caps via shared `readBrowserFiles` in `chromeAdapter.openFile` and `openFiles`.
  - Restricted tracked blob URL previews to non-SVG images, rendering SVG responses safely as opaque `data:image/svg+xml;base64,...` URIs without `Open in New Tab`; guarded prototype keys in `interpolateVariables`.
  - Enforced strict `ownerKey` and `collectionId` scoping on `PendingExampleIntent` overlays/saves, preserved hydrated `item_version` and target-only reverts on example errors, excluded `isPartial` collections from pending cloud retention and renames, aligned `CollectionItem.id === ApiRequest.id` during Postman import while supporting shorthand URL requests, object descriptions, and `formdata` file sources/names, and preserved `tabOrder`, descendant example tabs, and in-flight response blob cleanup across moves, cancels, and new requests.
- **Runner Scoped Storage, CSV/XML Escaping & Report Bounds (`perfStorage.ts`, `perfRunner.ts`, `functionalRunner.ts`, `functionalSessionStore.ts`, `perfDataFile.ts`, `perfLaunch.ts`, `reportShare.ts`, `useReportImporter.ts`, `PerformanceTabView.tsx`)**:
  - Included normalized `cloudApiUrl` in `buildPerfScopeKey`, added offline workspace cleanup hooks, pruned deleted/closed runner reports and session data caches cleanly, prevented `openPerformanceTestTab` from overwriting active running tabs, passed `forceNewId` on session-only imports, hydrated `isPartial` cloud collections on attach, and filtered `Runs (N)` defaults strictly by `sourceId`.
  - Persisted `pm.environment.unset` mutations via direct snapshot replacement in `perfRunner.ts`, preserved chained local variables on `Re-run Failed`, isolated `401` refresh cooldowns, handled filtered/unknown `setNextRequest()` targets per iteration, enforced 16 MiB caps on report/baseline file reads, stripped illegal XML 1.0 control characters in JUnit exports, hardened CSV quote/empty-row/duplicate-header parsing, and retained collection-level `setupItemIds` when resyncing folder/request runner tabs.
- **Native Desktop, Android & AirREST Hub Security/RBAC Hardening (`Cargo.toml`, `lib.rs`, `perf_runner.rs`, `tauriAdapter.ts`, `AndroidManifest.xml`, `NativeCredentialPlugin.kt`, `file_paths.xml`, `apps/hub/src/`)**:
  - Disabled the shared `tauri-plugin-http` cookie jar (`default-features = false`) and cleaned legacy `.cookies` cache files on startup; replaced automatic redirects with custom redirect loops in Rust (`perf_runner.rs`) and JS (`tauriAdapter.ts`) that strip standard auth/cookie and custom API Key headers on cross-origin hops or `https` → `http` downgrades; set `android:allowBackup="false"`, handled `AEADBadTagException` gracefully on keystore reads, and tightened `file_paths.xml`.
  - Registered live token lookups in `apps/hub/src/lib/api.ts` for concurrent rolling refreshes, keyed `useEffect` data loads cleanly, filtered Move Collection target projects by `col.min_role`, distinguished `FEATURE_DISABLED` from `403` RBAC errors, excluded deleted/unsorted collection items, masked environment variable values by default, filtered `superadmin` accounts from team invite search, and added self-demotion confirmation warnings.
- **Go Backend Reliability, Locking, Limits & Error Hygiene (`backend/`)**:
  - Distinguished `ErrUserNotFound` (`401`) from transient database/timeout errors (`500`/`503`) on `RefreshToken` and `Login`; separated `/health` probes from `RequestLimits` worker slots with isolated short-deadline/small-body auth limits; used `context.WithoutCancel(ctx)` for serverless cold-start initialization and aligned `WriteTimeout` (`310s`) above `RequestTimeout`.
  - Ordered collection locks and added retry handling (`40P01`/`40001`), `ValidateName`, item ID deduplication, and `type`/`sort_order` updates on `ImportBatch`; rejected nested `Items` on non-folder `ValidateImportItem` payloads; preserved immutable fields and rejected deleted/invalid environments, types, and `min_role`; remapped colliding foreign item IDs in `ReplaceCollectionAtomic` and included latest server data in `409` responses; standardized handler error mapping and `?since=`/`uuid` query validation (`400`); enforced `8..72` UTF-8 byte password and length validation with transactional user/team/project creation; and enforced the `5,000`-item collection cap across `CreateItem`, `DuplicateItem`, and `MoveItem`.
- **Cloud Duplicate / Move / Replace Compatibility with Postgres Connection Poolers (`duplicate.go`, `item_move.go`, `collection_examples_repo.go`, `handler/duplicate.go`)**: Fixed `POST /api/v1/items/{id}/duplicate` (as well as `POST /api/v1/items/{id}/move` and item soft-delete during `POST /api/v1/collections/{id}/replace`) returning `500 SERVER_ERROR` when running behind Postgres poolers (Neon, Supabase, PgBouncer) with `pgx.QueryExecModeSimpleProtocol` enabled. Replaced untyped `[]uuid.UUID` `ANY($N)` arguments (which have no `OID 0` text encode plan in `pgx/v5`) with `[]string` + `ANY($N::text[]::uuid[])` so queries work across Simple Protocol, Extended Text, and Extended Binary modes, and added `slog.Error` logging for unexpected duplicate handler failures.
- **Duplicate Persistence Flush & New Collection Pre-Validation (`useApiStore.ts`, `DuplicateItemModal.tsx`)**: Switched duplicate and offline collection creation durability flushes from `persistNativeCredentialState()` (which strictly requires both IndexedDB and `localStorage` via `setItemInAllPersistenceCopies` and could fail with `QuotaExceededError` once state exceeds ~5 MiB) to `persistStoreState()` (`appStorage.setItem`, IndexedDB-tolerant), keeping `setItemInAllPersistenceCopies` strictly for legacy plaintext credential cleanup. Also updated `DuplicateItemModal` to lazy-load partial source collections and pre-validate pending sync / move reconciliation state before creating an inline New Collection so failed source readiness checks never leave behind an orphan empty collection.
- **Workspace-Scoped Pending Duplicate Recovery (`PendingDuplicateRecovery`, `DuplicateCollectionModal`, `DuplicateItemModal`, `duplicate.ts`, `useApiStore`)**: Recorded origin scope metadata (`sourceScope`, `targetScope`, `sourceOfflineWorkspaceId`) on `PendingDuplicateIntent` entries and scoped `getOwnedPendingDuplicateIntents` + `PendingDuplicateRecovery` to the active workspace (`workspaceMode`, `cloudConfig.activeScope`, `activeOfflineWorkspaceId`). Unfinished cloud duplicate intents remain durably persisted for recovery when returning to their originating or target workspace, no longer leak into unrelated cloud workspaces/projects or offline workspaces, and clear transient recovery outcome notices cleanly across workspace switches.
- **Validation Remediation Hardening (`vite.config.ts`, `useApiStore.ts`, `sandbox.html`, `reportShare.ts`, `perfComparison.ts`, `functionalRunner.ts`, `ProjectsView.tsx`, `backend/`)**:
  - Unified workspace React dependencies on `19.3.0` and added `resolve.dedupe: ['react', 'react-dom']` across Hub, Extension, and Native Vite configs to eliminate duplicate-React dispatcher startup crashes.
  - Updated `importEnvironmentFromJson` (`useApiStore.ts`) to match `createEnvironment` (`_syncStatus: 'pending'`, `_pendingCreate`, `pendingEnvCreatePromises`, `envIdAliasMap`, live token reads, and concurrent edit tracking), ensured environment mutators and non-409 sync errors preserve `_syncStatus: 'pending'`, and pruned open example tabs during offline-to-cloud `moveCollection`.
  - Snapshotted clean harness intrinsics (`Object.keys`, `Object.defineProperty`, `Object.create`, `JSON.stringify`, `TextEncoder`, `MessagePort.prototype.postMessage`) inside `sandbox.html` prior to user script execution.
  - Added `code`, `cookie`, and `pass` redaction in `reportShare.ts`, normalized imported `failedItemIds`, `failedIterations`, and `PerformanceRunReport.errorGroups`, preserved `runVars` on `functionalRunner.ts` error fallback snapshots, and excluded soft-deleted request items from `ProjectsView` request counts.
  - Fixed `WorkspaceService.Get`/`Delete`/`Update` (`ErrForbidden`, `ErrCannotDeleteDefaultWorkspace`, `ValidateName`), `CollectionService.CreateCollection` (`newValidationError` on `min_role`), and `EnvironmentService.Create`/`Update` (`ValidateName`, `min_role`, array-of-objects `variables` validation), and updated CORS `Allow Credentials` documentation across `openapi.yaml`, `openapi.json`, `API_CONTRACT.md`, and `CHROMEWEBSTORE.md` Offline Edition text.

## [1.5.0] - 2026-11-26

### Added
- **Cross-Platform Performance & Load Testing (`PerformanceTabView`, `LoadProfileEditor`, `RunSequencePanel`, `PerformanceReportView`)**:
  - **Studio Entry Points & Dedicated Tab Lifecycle**: Launch `PerformanceTab` from any Collection or Folder 3-dots menu in `Sidebar` or directly from the `Load Test` toolbar button in `RequestEditor` (including unsaved/ad-hoc or cURL-pasted requests), integrated seamlessly with `TabBar` ordering, active-run indicators, middle-click/keyboard close shortcuts (`Alt+W` / `Ctrl+W` / `⌘+W`), and automatic cancellation on workspace switches or logout.
  - **Interactive Draggable Load Profile Graph**: Pure SVG + Pointer Capture traffic curve editor supporting **Fixed**, **Ramp up**, **Spike**, **Peak**, and **Staircase (Stepping)** profiles with draggable time-phase markers, 2D interactive **Staircase** editing (configurable **Steps** count capped at `12` with `5s` minimum step duration, horizontally scrollable timeline viewport, draggable per-step VU plateaus and horizontal step boundaries), Virtual Users, Base Load, Duration (`secs`/`mins`), Think Time / Delay (`ms`), and Advanced Network Settings (`Request timeout`, `Follow redirects`, and `Ignore SSL errors` on Desktop/Android).
  - **Execution Modes (`Sequential` vs `Pre-run Setup 1x`)**: Choose between per-VU sequential runs or marking `1+` authentication/setup requests (pulling from the parent collection when testing a single folder or request) to execute 1x before load begins—automatically excluded from load metrics, fail-fast on HTTP/network/script errors, and isolated in run-local variable snapshots without mutating stored Environments.
  - **Desktop Native Rust Load Engine (`apps/native/src-tauri/src/perf_runner.rs`) & Hybrid Script Pool**: High-concurrency Tokio + `reqwest` connection-pooled HTTP runner supporting up to **10,000 Virtual Users** on Desktop (with Unix `RLIMIT_NOFILE` inspection/boosting, `1 Hz` tick streaming, stream-and-discard response counting, and tiered resource usage warnings), plus a 4-worker `ReusableQuickJsWorkerPool` (`tauriPerfScriptExecutor`) when in-loop scripts are enabled.
  - **Bounded JS Engine for Extension & Android**: Shared VU scheduler (`packages/common/src/lib/perfRunner.ts`) with platform guardrails (`max 30 VUs` on Browser Extension with HTTP/1.1 socket notices; `max 15 VUs` on Android) and deterministic fixed-memory log-linear bucket histograms (`PerfHistogram` in TypeScript and `perf_histogram.rs` in Rust).
  - **Live & Post-Run Report, Scoped History & Standalone Export**: Summary KPIs (`Total requests`, `Req/s`, `Max Req/s` with peak `HH:MM:SS` timestamp subcaption, `Avg`, `P90`, `P95`, `P99`, `Error rate %`), interactive multi-axis time-series SVG chart (`Requests/s`, selectable latency metric, `Error rate %`, `Virtual users`) with `Filter by requests` and hover crosshair tooltip, per-endpoint breakdown table (including `Req/s` and `Max Req/s`), grouped `Errors` tab (up to 50 sampled error responses), scoped IndexedDB report history (`perfStorage.ts`, auto-pruned to 25 runs per workspace/scope and cleared on cloud logout), and unified **Export** dropdown (**Standalone Interactive HTML**, **JSON**, **CSV — Endpoint Summary**, **CSV — Time-Series 1s**) (`perfReportExporter.ts`).
  - **Data-Driven Load Files (`CSV` / `JSON`) & `pm.iterationData` (`DataFilePanel`, `perfDataFile.ts`)**: Upload `.csv` (RFC 4180 + BOM) or `.json` datasets in session memory (capped at 50,000 rows / 10 MB on Desktop and 10,000 rows / 2 MB on Extension/Android) with 5-row preview, `Sequential` (round-robin), `Random`, and `Per-VU Partitioned` read modes with automatic wrap-around, `{{column}}` template substitution (`VU runtime > Data Row > Environment`), and `pm.iterationData` (`.get`, `.has`, `.toObject`) support in both the Extension iframe sandbox (`sandbox.html`) and Desktop QuickJS worker (`quickjsRunner.ts`).
  - **SLA Thresholds (`Pass test if`) & Auto-Stop Early (`ThresholdRulesEditor`, `perfThresholds.ts`)**: Build overall or per-endpoint rules across `Avg`, `P90`, `P95`, `P99`, `Error Rate (%)`, `Req/s`, and `Max Req/s` (`<`, `<=`, `>`, `>=`) with automatic **`PASSED` / `FAILED`** badges in Report and HTML exports, plus optional per-rule **Auto-stop** guarded by configurable warm-up grace periods (default `10s`) and sustained breach streaks (`3` ticks).
  - **Run Comparison (`Compare`, `perfComparison.ts`)**: Compare any completed run against IndexedDB workspace history (filtered to the same source by default with an all-workspace toggle) or an imported local `.json` report file, rendering color-coded KPI delta badges, elapsed-second-aligned dashed baseline overlay curves in the chart, per-endpoint delta columns (`New`/`Removed` indicators), and optional compare parity inside HTML exports.
  - **Live Token / Setup Refresh (`Pre-run Setup 1x`) & Dynamic Timeout Sync**: Configure periodic interval refresh and optional reactive **HTTP 401 recovery** (with a single-flight `>=15s` cooldown and atomic variable hot-swap via `update_performance_variables` on Rust Desktop & JS engines) without pausing Virtual Users, retaining previous tokens and surfacing warnings if refresh fails; Performance request timeouts now default dynamically to `min(60,000 ms, test duration)` (`Auto` mode tracking duration edits) and clamp to `<= test duration` across UI, JS Engine, and Rust Engine.
- **Unified Functional Collection Runner & `pm.test()` Assertion Engine (`functionalRunner.ts`, `FunctionalConfigPanel`, `FunctionalReportView`)**:
  - **Unified Runner Tab (`Functional` | `Performance`) & Studio Entry Points**: Switch cleanly between sequential **Functional** runs and concurrent **Performance** load tests in the same Runner tab while keeping request selection, drag-and-drop sequence reordering (`RunSequencePanel`), and uploaded CSV/JSON Data Files intact; launch directly in Functional mode via **Run Collection** / **Run Folder** (`Sidebar`) or **Run** (`RequestEditor`).
  - **Structured `pm.test()`, Legacy `tests[]`, Expanded `pm.expect()` Chai Subset & `ResponseViewer` Parity**: Upgraded both Extension iframe (`sandbox.html`) and Desktop QuickJS (`quickjsRunner.ts`) sandboxes to collect non-aborting `testResults[]` arrays, capture legacy `tests["..."]` booleans, add chainable `pm.expect(...)` matchers (`.eql`, `.include`, `.have.property`, `.have.lengthOf`, `.be.a/.an`, `.above/.below/.least/.most`, `.match`, `.oneOf`, `.not`, `.ok/.true/.false/.null/.undefined/.empty`), expand `pm.response.to.have` (`header`, `jsonBody`, `body`, `status`), support `postman.setNextRequest()` / `pm.execution.setNextRequest()`, and render a **Test Results** tab inside single-request `ResponseViewer`.
  - **Sequential Execution Flow, Data Files, Error Policies & Session Inspector**: Execute selected requests in strict sequence with `Iterations` (auto-synced to uploaded CSV/JSON row count), abortable `Delay (ms)`, `Data File` binding (`{{col}}` + `pm.iterationData`), `Keep variable values` (writes `pm.environment.set/unset` mutations back to active environment `currentValue`), `Stop run on error` (`Never` / `On request or script error` / `On any failed test`), `setNextRequest()` branching with infinite-loop guard, and bounded **Persist responses for a session** in-memory capture (`500` steps max, `128 KiB`/body max, `16 MiB` total budget; never written to disk) inspected via the clickable Request/Response/Tests/Data Row drawer.
  - **Functional Report, Scoped History, Re-run Failed & Multi-Format Export**: Live KPI progress (`Iterations`, `Executed`, `Tests Passed`, `Tests Failed`, `Req Errors`, `Avg Latency`), status (`All`/`Passed`/`Failed`/`Error`/`Skipped`) & iteration filters, **`Re-run Failed`** / **`Run Again`** controls, scoped IndexedDB history (`functional_reports` v2 store, max 25 runs without body payloads, cleared on cloud logout), and unified **Export** dropdown (**HTML Report**, **JSON Results**, **JUnit XML**).

### Fixed
- **Platform-Aware Request Shortcut Labels (`tabBarShortcuts.ts`, `RequestEditor`, `EmptyStudioView`)**: Replaced the hardcoded `⌘+Enter` send hint in `RequestEditor` (as well as `Save`, `Undo`, `Redo`, and `EmptyStudioView` cURL paste hints) with `getRequestShortcutLabels()` backed by `isApplePlatform()`, displaying `Ctrl+Enter` / `Ctrl+S` / `Ctrl+Z` / `Ctrl+Y` / `Ctrl+V` on Linux and Windows and `⌘+Enter` / `⌘+S` / `⌘+Z` / `⌘+Shift+Z` / `⌘+V` on Apple platforms.

## [1.4.1] - 2026-11-26

### Changed
- **Android Sideload Update via External Browser (Removed `REQUEST_INSTALL_PACKAGES`)**:
  - Removed `<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />` from `apps/native/src-tauri/gen/android/app/src/main/AndroidManifest.xml` (and the `apk_updates` staging entry from `file_paths.xml`) so sideloaded builds no longer trigger Play Protect / Android "dangerous application" install permission flags.
  - Replaced the in-app `DownloadManager` + `FileProvider` APK installer in `AndroidUpdatePlugin.kt` and `UpdatePolicy.kt` with explicit external-browser handoff commands (`download` and `browse`) using `Intent(Intent.ACTION_VIEW, uri)` + `CATEGORY_BROWSABLE` + `FLAG_ACTIVITY_NEW_TASK` + `https://` browser `selector` (preventing Custom Tabs / WebView / GitHub app interception), plus best-effort startup cleanup of legacy staged update files.
  - Updated `apps/native/src-tauri/build.rs`, `apps/native/src-tauri/capabilities/android.json`, `apps/native/src/androidUpdater.ts`, `apps/native/src/components/AndroidUpdateBanner.tsx`, `UpdatePolicyTest.kt`, and `scripts/android-update-banner.test.mjs` so **Download APK** opens the ABI-matched release `.apk` directly in the device's external browser (with release-page fallback and a **Release page** action) while keeping desktop auto-updates completely isolated.

### Fixed
- **Saved Examples Dedicated Tabs & Unified Request Snapshot Viewer**:
  - **Dedicated Session-Only Example Tabs (`TabBar`, `useApiStore`)**: Opening a Saved Example now creates and activates its own dedicated session-only tab (`openExampleTabs`, `tabOrder`) in `TabBar` (displaying a `<BookOpen>` badge, HTTP status code pill, example name, middle-click/close button, `Alt+W`/`Ctrl+W` close shortcut, and context menu with `Open Parent Request` and `Close` / `Close Others` / `Close to the Right` / `Close All` support) instead of leaving the previously active request tab highlighted. Closing an example tab activates the adjacent visual tab (request or example), while switching back to a request tab keeps open example tabs intact.
  - **Request Snapshot Layout Parity & Tabbed Headers (`SavedExampleViewer`)**: Redesigned the `Request Snapshot` view to match `Example Response` with a compact captured target bar, dedicated `Body` and `Headers (N)` subtabs (expanding the headers table to full scrollable viewport height for long header lists and mobile viewports), full-height `CodeEditor` body rendering without dead space below, syntax highlighting for JSON/XML snapshots, `Pretty`/`Raw` toggle, `Collapse`/`Expand` folding, and `Copy` support for both request and response bodies.
  - **Auto-Added Headers & JSON Comment Stripping (`examples.ts`, `SavedExampleViewer`)**: Updated `buildOriginalRequestSnapshot` to strip JSON/JSONC comments (`//`, `/* */`) and trailing commas via `compileEffectiveJsonPayload` (matching outbound request payloads while preserving `{{variable}}` templates and string URLs) and include auto-derived `Content-Type` and Auth headers (`Authorization` / header API key, with `multipart/form-data` overriding manual `Content-Type`), plus `resolveSnapshotDisplayHeaders` and `resolveSnapshotBody` fallback inference so previously saved examples also display auto-added headers and clean syntax-highlighted bodies.

## [1.4.0] - 2026-11-25

### Added
- **Multi-File Import with Checklist Preview, Global Paste & Drag-and-Drop**:
  - **Multi-File Selection & Review Checklist**: Selecting or dropping multiple `.json` files in `ImportModal` (via `<input type="file" multiple>`, drag-and-drop, in-modal file paste, `chromeAdapter.openFiles`, or `tauriAdapter.openFiles` on Desktop & Android with 16 MiB per-file validation) opens a **Review Files to Import** checklist preview showing each file's parsed name, type badge (`Collection`, `Environment`, or `Invalid`), request/variable count, and `Already exists` conflict status. Users can toggle individual items or `Select All`, append more files via `Add Files`, and import only checked items (`Import Selected (N)`).
  - **Sequential Conflict Resolution**: Checked items without name conflicts import immediately, while conflicting checked items step sequentially through the existing Collection/Environment diff dialog with `Skip`, `Import as Copy`, and `Replace` actions.
  - **Global Paste & Window Drag-and-Drop Catch-All**: Pressing `Ctrl+V` / `⌘+V` anywhere in the app with copied `.json` files or valid Postman Collection/Environment JSON text (outside editable inputs and code editors, while preserving cURL paste priority and modal guards), or dragging `.json` files onto the application window (preserving internal sidebar drag-and-drop and Request Body binary dropzones), automatically opens `ImportModal` directly in the checklist preview.
- **Instant cURL Paste in URL Bar & Anywhere in the Application**:
  - **Paste cURL in URL Bar**: Pasting a cURL command into the request URL Bar intercepts the paste before mutating the current tab's URL or undo history, parses the cURL command, and opens it directly in a new active request tab. Normal URLs and `{{variable}}` templates continue to paste into the active URL input as usual.
  - **Global cURL Paste (`Ctrl+V` / `⌘+V` Anywhere)**: Pressing `Ctrl+V` / `⌘+V` anywhere while AirREST is open (including on the 0-tabs `No Requests Open` empty studio view, Sidebar, Tab Bar, or Response Viewer, while respecting active modal dialogs) automatically detects valid cURL commands in the clipboard, opens them as a new request tab, selects and expands the most relevant initial configuration tab (`Body`, `Params`, `Headers`, or `Auth`), and displays a confirmation toast.
  - **Enhanced Shell Tokenizer & cURL Flag Parser**: Upgraded `parseCurlCommand` with a strict `isCurlCommand` / `tryParseCurlCommand` detector and shell state-machine tokenizer (`tokenizeCurlCommand`) supporting Chrome DevTools ANSI-C `$'...'` strings, escaped double quotes (`\"`), concatenated bash single quotes (`'\\''`), multiline `\` and `^` continuations, attached short flags (`-XPOST`, `-H...`), `--flag=value` syntax, `-I`/`--head`, `-G`/`--get` query conversion, `--data-ascii`, `--oauth2-bearer`, `-e`/`--referer`, non-URL path option skipping (`-o`, `--cacert`, etc.), automatic `:param` Path Variable extraction, and raw `{{variable}}` query parameter preservation.
- **Close Active Request Tab Keyboard Shortcut**:
  - Added <kbd>Alt+W</kbd> / <kbd>Option+W</kbd> across all platforms (Extension, Hub, and Native) and <kbd>Ctrl+W</kbd> / <kbd>⌘+W</kbd> on Native Desktop to close the active request tab—including when only 1 tab is open (returning to the `EmptyStudioView`).
  - Routes through the existing `TabBar` unsaved-changes confirmation flow (`handleRequestCloseTab`), skips repeat/prevented events and `AltGraph`, and stays disabled while blocking modals or workspace switches are active.
- **Postman-Compatible Saved Examples (`item.response[]`)**:
  - **Save as Example from Response Viewer**: Added eligible HTTP response saving directly from desktop and mobile Response Viewer actions (`Save as Example`, with configurable name up to 150 Unicode runes and standard RFC reason-phrase fallback when `statusText` is empty over HTTP/2+), binding each example's `originalRequest` snapshot to the exact pre-script request state at execution start (preserving `{{variables}}` templates and redacting local `File`/`Blob` handles to `src`) and routing unsaved or `deletedFromCollection` tabs cleanly via `SaveToCollectionModal`.
  - **Strict Format & Transport Validation**: Enforced strict MIME/content validation (`application/json`, `text/json`, `*+json`, `application/xml`, `text/xml`, `*+xml` excluding `image/svg+xml`, `text/html`, and strict `application/xhtml+xml`), strict UTF-8 / charset decoding validation (`hasDecodingError`), NUL/BOM-only/binary rejection, and capacity caps (`512 KiB` per example, `50` examples / `2 MiB` total per request item) across both TypeScript client helpers (`packages/common/src/lib/examples.ts`) and Go backend validation (`backend/core/service/example_validation.go`, with non-leaking validation errors and `OptionalRawJSON` field presence/null distinction).
  - **Sidebar Tree & Read-Only Example Viewer**: Rendered expandable Saved Example subtrees only on requests with `example_count > 0` (locking drag/drop on child examples and preserving pre-search manual toggle state), added `<SavedExampleViewer />` accessible even with 0 open tabs (strictly rendering HTML examples as read-only code in `CodeEditor` without `<iframe>` or `dangerouslySetInnerHTML`, blocking `Ctrl+Enter`/`Ctrl+S` shortcuts while closing on `Ctrl+W`/Close), and added inline example rename/delete with confirmation modals.
  - **Postman Import/Export & Cloud Sync Architecture**: Added Postman v2.0/v2.1 `item.response[]` import/export round-tripping via `importPostmanCollectionWithSummary` (reporting skipped folder/corrupt example counts in `ImportModal` and stripping internal fields on export while preventing partial/unloaded cloud exports without full hydration), added migration `010_saved_examples.sql` (`examples JSONB`, idempotent `collection_item_op_receipts`), paginated summary/full example hydration (`GET /api/v1/collections/{id}/examples`), atomic collection replace (`POST /api/v1/collections/{id}/replace` with gzip support), per-op OCC example mutations (`PATCH /api/v1/items/{id}/examples`), summary projections across collection/delta/reorder endpoints, `capabilities.saved_examples` feature policy gating, and durable offline-queued `pendingExampleIntents` replay & rollback protection.

### Fixed
- **Offline Import Persistence, Storage Locking & Batch Duplicate Conflict Prompts**:
  - Restored unauthenticated `cloud` workspace state on reload back to the active `offline` workspace when offline workspaces are enabled and no recoverable cloud session exists (after archiving any unowned cloud cache), preventing imported collections and environments from being quarantined and cleared on reload.
  - Guarded background Zustand storage writes while initial async IndexedDB hydration is still in flight, added an in-process FIFO lock queue in `appStorage` for contexts without `navigator.locks`, kept `offlineScopeCache` synchronized in-memory across `addCollection`, `replaceCollection`, `addEnvironment`, and `replaceEnvironment`, and ensured duplicate collection files within the same multi-file batch always prompt for conflict resolution (`Skip`, `Import as Copy`, or `Replace`).
- **Duplicate Rollback Integrity, Atomic Intent Updates & Durable Recovery UI**:
  - Replaced whole-snapshot offline rollbacks in `duplicateCollection`, `duplicateCollectionItem`, and `createCollectionAsync` with entity-ID-based removal (`removeItemFromCollectionTree` / collection ID filtering) against the latest target workspace state (active or cached), preserving concurrent renames, edits, reveals, and workspace switches (`A -> B`, `A -> B -> A`).
  - Updated `pendingDuplicateIntents` finalizers, error handlers, and persistence-failure rollbacks in `useApiStore` to apply atomic per-operation functional updates (`withoutPendingDuplicateIntent` / `withReconcileRequiredIntent`) so concurrent duplicate operations across different collections never erase or resurrect one another, bound offline-to-cloud and cloud duplicate operations to `beginAsyncOperation()` / `cloudSessionGeneration` before pre-upload persistence flushes (aborting cleanly with zero uploads on ABA session switches), retained `reconcile_required` intents on `401` replay errors, and surfaced `detailsUnavailable` when post-commit detail fetches fail.
  - Added owner-scoped durable duplicate recovery UI via `PendingDuplicateRecovery` in `Sidebar` and dedicated recovery panels inside `DuplicateCollectionModal` and `DuplicateItemModal`, keeping `Resume Pending Duplicate` (using the original operation ID and payload, even after modal close/reload or local source deletion) separate from creating a new copy and distinguishing `Uncertain`, `Committed`, `Committed (Details Unavailable)`, `Deleted / Expired`, and `Rejected` states, while guarding delayed recovery callbacks across session/account transitions and protecting active in-flight duplicate operations (`activeDuplicateOperationIds`) from premature `Dismiss` or concurrent `Resume` (preserving post-restart recovery of persisted `pending` intents).
  - Updated `scripts/tab-response-cache.test.mjs` to load the production `urlParams` parser so `T-SEMI-PERSIST-8` validates real query parameter and path variable extraction.
- **Import Scope Binding, Pending Draft Protection, cURL Parsing, Modal Guards & Autocomplete Hardening**:
  - Bound multi-file and single-file imports in `ImportModal` and `useApiStore` (`addCollection`, `replaceCollection`, `addEnvironment`, `replaceEnvironment`) to the captured target workspace/scope and session generation with cancellable run IDs, halting remaining items on modal close, unmount, or scope/session changes and reconciling in-flight responses only to their origin scope snapshot.
  - Treated name collisions with local `_syncStatus: 'pending'` collections as conflicts (`Skip`, `Import as Copy`, `Replace`), tracked per-item batch outcomes so partial retries do not re-run succeeded items, restricted UUID reuse to explicit retries of the same failed item and target scope, and checked the origin scope on the server before re-uploading failed cloud collection/environment imports.
  - Fixed `parseCurlCommand`, `urlParams`, and `prepareRequest` to tokenize options and operands sequentially (preserving literal option-like bodies such as `-d '-debug'` and `--data-raw '--header=value'`), preserve argument order and per-argument encoding across mixed `-d` and `--data-urlencode` flags, strip URL `#fragment` segments, and decode percent-encoded/plus query and form components once without double-encoding while keeping `{{variable}}` templates intact.
  - Standardized `data-modal="true"` and `role="dialog"` across blocking modals (`MoveRequestModal`, `MoveFolderModal`, `MoveCollectionModal`, `ChangePasswordModal`, `EditProfileModal`, `CollectionPermissionModal`, `EnvironmentPermissionModal`, `EnvironmentOccModal`, `EnvironmentConflictModal`, `ModeSelectorModal`, `TabBar` unsaved confirmation, `ResponseViewer` expanded modal, `DuplicateCollectionModal`, `DuplicateItemModal`, and `EnvironmentModal` exit dialog) and unified `App.tsx` global paste/drop guards on `hasOpenBlockingModal()`.
  - Fixed mid-token variable autocomplete in `detectInputAutocompleteContext`, `applyAutocompleteSuggestion`, and `CodeEditor` so selecting a variable replaces only `[replaceFrom, replaceTo]` without duplicating suffixes or consuming surrounding JSON braces, and masked environment variable values in `VariableInput` / `AutocompletePortal` while password auth inputs (`Bearer Token`, `Basic Auth Password`, `API Key Value`) are hidden (updating live when toggling Show/Hide).
  - Updated the macOS Tauri native menu in `apps/native/src-tauri/src/lib.rs` to route <kbd>⌘W</kbd> (`close_active_tab`) to `TabBar`'s active-tab close & unsaved-changes confirmation flow while preserving the Edit menu and moving Close Window to <kbd>⌘⇧W</kbd>, and set `dragDropEnabled: false` in `apps/native/src-tauri/tauri.conf.json` so HTML5 file drag-and-drop works on Windows WebView2.
  - Fixed cross-realm VM assertions in `scripts/multi-file-import.test.mjs` and `scripts/tauri-file-adapter.test.mjs` and wired `scripts/autocomplete.test.mjs` into `npm run test:all`.
- **Re-Audit P1 Hardening (Moves, Autocomplete, cURL/Collection Export & Multi-File Import)**:
  - Fixed `moveRequest`, `moveFolder`, and concurrent collection mutations in `useApiStore` to re-compute extraction and insertion inside functional `set((state) => ...)` commits against the latest store state, guard all collection mutators (`renameCollection`, `createFolder`, `createRequestInCollection`, `deleteCollectionItem`, `renameCollectionItem`, `saveRequestToCollection`, `replaceCollection`, `deleteCollection`, `reorderItem`) against `movingCollections`, `duplicatingCollections`, `_needsMoveReconciliation`, and `isPartial`, reject moves involving `isPartial` collections, and lazy-load partial collections in `MoveRequestModal` and `MoveFolderModal`.
  - Hardened `moveCollection` (Offline → Cloud and Cloud → Cloud) to capture async operations and session generations before `await refreshFeaturePolicy()`, respect `movingCollections` / `activePullOperation` / `_needsMoveReconciliation` / pending draft guards, drain `collectionSaveSyncQueues`, commit via functional state updates, and invalidate `scopeCache[targetKey]` (`lastSyncedAt: 0`) rather than inserting unversioned `_origin: 'cloud'` stubs.
  - Added pessimistic `FOR UPDATE` locking and source workspace/project/`min_role` drift validation (`409` conflict / `404` not found) to `CollectionRepository.MoveCollection`, `CollectionService.MoveCollection`, and `CollectionHandler.Move`, and synchronized `backend/openapi.yaml`, `backend/openapi.json`, and `backend/API_CONTRACT.md`.
  - Cleared stale `acContext` on external value updates (Undo, Redo, tab switch) and disabled/read-only transitions across `VariableInput`, `VariableTextarea`, and `CodeEditor`, and rewrote `detectInputAutocompleteContext` brace counting in `packages/common/src/lib/autocomplete.ts` to ignore braces inside JSON string literals and restrict trailing replacement ranges to variable identifier characters without consuming outer JSON braces.
  - Hardened `generateCurlCommand` with `quoteCurlShellArg` (switching to single-quoted `'...'` escaping whenever shell-active characters `"`, `$`, `` ` ``, `\`, `!`, or newlines appear) and `appendOrReplaceQueryParamsInUrl` (preserving `{{baseUrl}}`, `localhost:8080`, schemeless URLs, and `#fragment` segments), and updated `Sidebar.tsx` to resolve unpruned `collections`/`items` and hydrate `isPartial` collections before exporting or duplicating during active search filters.
  - Prevented silent JWT refreshes (`cloudToken` rotation) from cancelling active `ImportModal` batches (`importBatch.ts`, `ImportModal.tsx`, `useApiStore.ts`), added global window/modal backdrop `dragover`/`drop` interception in `App.tsx` and `ImportModal.tsx` so dropping non-`.json` or outside-dropzone files never navigates WebViews away from AirREST, and added `_syncStatus` tracking for cloud environments so failed creates trigger conflict protection without name-only mismatched retries and Replace on pending cloud drafts executes `createScopeEnvironment` instead of `PUT` 404.
- **Re-Audit P2 Hardening (Move UI/OCC/Backend, Autocomplete Interactions, cURL/Paste, Multi-File Import Edge Cases)**:
  - **Move Modals, Store Sync & Backend Move (`M7`–`M11`)**: Hid Offline Workspace targets in `MoveCollectionModal` whenever source `workspaceMode !== 'offline'`, filtered target cloud projects by `collection.minRole` via `canModifyCollection`, surfaced fetch failures with a retry state instead of falling back to `"No Other Workspaces Available"`, closed Move modals on `Escape`/backdrop clicks and `workspaceKey` switches, protected submit callbacks across unmount/context changes, coalesced concurrent `refreshFeaturePolicy()` fetches (refreshing expired TTL on Cloud→Cloud move submit), incremented moved collection `version` & invalidated `scopeCache[scopeKey]` in `commitItemMove`, validated Offline→Offline destination existence before moving + flushed persistence, enforced `MaxImportDepth (32)` in backend `MoveItem`, unified `SoftDeleteItem` lock ordering (`collections` before `collection_items`), mapped `MoveCollection` `400`/`403`/`404`/`409`/`500` errors in `CollectionHandler.Move` without raw DB error leakage, and synchronized `400`/`500` responses in `backend/openapi.yaml` and `backend/openapi.json`.
  - **Autocomplete Interactions & Value Safety (`A3`–`A6`)**: Enabled `stopPropagation: true` on `CodeEditor` autocomplete keymaps with `e.defaultPrevented` guard in `PayloadBuilder`, prevented `Shift+Tab`, `Ctrl/Cmd/Alt+Enter`, and un-navigated `Tab` in `header-name` mode from overwriting custom headers or trapping focus, switched duplicate environment variable suggestions to last-win (`null` `currentValue` fallback + safe `String(...)` coercion), suppressed autocomplete on non-empty selections, added `PageUp`/`PageDown` cursor tracking in `VariableTextarea`, added `tabIndex={-1}` / touch scroll guards in `AutocompletePortal`, and dismissed portals scrolled outside the viewport.
  - **cURL Parser/Exporter, Async Copy & Paste Scoping (`C4`–`C7`)**: Emitted `-F key=@filename` in `generateCurlCommand` for file `form-data` entries restored without `File` blobs, made `RequestEditor` `Copy cURL` async (`await navigator.clipboard.writeText` with `execCommand('copy')` fallback and explicit error feedback instead of fake `"Copied!"`), updated `parseCurlCommand` & `fetcher.ts` so non-JSON/XML `-d key=value` defaults to `x-www-form-urlencoded`, multiple `-b` flags merge cleanly into a single `Cookie` header, and `--json` defers default headers until after explicit `-H` parsing, and prevented `App.tsx` global cURL capture from hijacking pastes inside editable/multiline fields while keeping config panels expanded on paste.
  - **Multi-File Import D&D, UTF-8 Size, Android SAF & Sync (`I4`–`I9`)**: Stopped `Sidebar.tsx` internal tree drag handlers from swallowing external OS `.json` file drops, enforced UTF-8 byte-length `16 MiB` limits (`getUtf8ByteLength`) across `importBatch.ts`, `tauriAdapter.ts`, and single-file `ImportModal` pastes, stripped Android SAF `content://<authority>/` before extracting filenames in `tauriAdapter.ts`, guarded async file picker/reader callbacks against modal close, active imports, and blocking overlays, threw cancellation errors on same-scope aborted imports and missing `env:write` permissions, updated `alignCollectionItemIds` & cloud `replaceCollection` to preserve folder IDs, delete removed folders, and keep `minRole`, reused copy draft IDs on `Import as Copy` retries, and unwound `ImportModal` cleanly into `EnvironmentOccModal` on HTTP 409 conflicts.
  - **P3 Hardening & Accessibility (`M12`, `A7`, `C8`–`C9`, `I10`)**: Turned same-location `moveRequest`/`moveFolder` into instant zero-call no-ops and added `reorderItem` error rollback (`400`/`403`/`404`/`409`) and `pending` cloud retry tagging; added dynamic ARIA combobox attributes to `CodeEditor` and guarded `autocompleteMode !== 'none'` in `VariableInput`; cleared stale `pendingDuplicateIntents` and `scopeCache` entries when scope switches during post-commit duplicate fetches, passed `isOfflineOnly` cleanly in `DuplicateItemModal`, locked `DuplicateCollectionModal` close/destination controls during active `Resume` recovery, and resolved `activeTabId` through `useStoreContext()` in `RequestEditor`; recomputed import checklist conflict/permission badges reactively across workspace/role changes, invalidated active batch runs on Android hardware Back from conflict modals, reconciled live state on rapid `A -> B -> A` batch uploads, coerced non-string single-file Postman names safely, and required `_postman_variable_scope` or non-empty `values` in `isStrictPostmanImportJson`.
- **Re-Audit Round 2 P1 Hardening (Global Drop, Cloud Env Retry, Move Modal Lifecycle & Queued Mutators)**:
  - Fixed `App.tsx` global window drag-and-drop (`evaluateWindowFileDrop` in `importBatch.ts`) so calling `event.preventDefault()` to stop browser/WebView navigation no longer trips `if (event.defaultPrevented) return` and drops OS `.json` files silently.
  - Added explicit `_pendingCreate` tracking on `Environment` (`types/api.ts` and `useApiStore.ts`) so retrying `replaceEnvironment` after a failed cloud `updateScopeEnvironment` (or after `overwriteEnvironmentOccConflict`, which now resets `_syncStatus: 'synced'`) continues calling `updateScopeEnvironment` instead of `createScopeEnvironment` and duplicating environments on the server.
  - Stabilized `MoveCollectionModal` `loadTargets` dependencies on primitive session/scope fields (`targetsLoadGenRef` separated from `contextGenRef`, plus disabling target rows and `Retry` while `isSubmitting`) so silent JWT refreshes during submit never freeze `"Moving..."` indefinitely; and reset `isLoadingDetails` in `MoveFolderModal`/`MoveRequestModal` effect cleanups and early-return branches when switching from partial to full collections or closing mid-fetch.
  - Serialized all cloud collection mutators (`createCollection`, `renameCollection`, `createFolder`, `createRequestInCollection`, `deleteCollectionItem`, `renameCollectionItem`, and `reorderItem`) onto `collectionSaveSyncQueues` and `collectionSaveSyncRevisions` via `enqueueCollectionSyncTask`, ensuring `commitItemMove` and `moveCollection` drain in-flight collection writes before moving items or collections.
- **Re-Audit Round 2 P2 Hardening (Move Sync, Autocomplete Touch/IME/Selection, Copy cURL/Duplicate/Env Conflicts, Batch ID Alignment & Tab-Close Shortcuts)**:
  - Marked `_needsMoveReconciliation` before Cloud → Cloud `moveCollection` (clearing it only on definite `400`/`403`/`404`/`409` rejections so lost replies cannot fork duplicates), incremented `col.version` and invalidated `scopeCache` on successful `reorderItem`, and tracked `pendingReorderBaseSnapshots` so stale `reorderItem` 4xx rollbacks cannot clobber newer item edits.
  - Updated `alignCollectionItemIds` (`requestDiff.ts`) to track `matchedRequestIds` (preferring exact ID, then path + HTTP method, then path-only) so duplicate-named requests inside a folder keep distinct UUIDs during `replaceCollection`.
  - Fixed `CodeEditor` blur `relatedTarget` handling against `#${listboxId}` and cleared `acContext` when `computeCmAnchorRect` returns `null`, added `onBlur` / outside `pointerdown` dismissal (`onDismiss`) to `AutocompletePortal` after touch-scrolling, guarded `VariableInput` and `VariableTextarea` `onKeyDown` against active IME composition (`isComposing` / `keyCode === 229`), and dismissed open autocomplete on non-empty `onSelect` ranges (`Ctrl+A` / drag selection).
  - Emitted `--form-string` for `@`/`<`/`;`-containing `form-data` text fields and `--data-raw` for `raw`/`xml` bodies in `generateCurlCommand` (fixing `curl` file-read hazards and round-trip type corruption), reset `isSubmitting` cleanly when closing or switching owner in `DuplicateCollectionModal`/`DuplicateItemModal`, surfaced `EnvironmentModal` conflict errors directly inside `EnvironmentConflictModal` with retry draft reuse (`retryCopyEnvDraftRef`), and unwound 409 OCC errors cleanly.
  - Consumed `Ctrl+W`/`Cmd+W` unconditionally on native desktop even when blocked by modals or 0 open tabs (`TabBar.tsx`), throttled rapid macOS native `airrest:close-active-tab` repeats (`180ms`), blurred active editors/inputs before opening the Unsaved Changes modal (preventing `AutocompletePortal` from floating above `z-50` and focusing the Cancel button), and scoped macOS `Option+W` (`∑`) fallback in `tabBarShortcuts.ts` so AZERTY `Cmd+Z`/`Option+Z` and Dvorak `Option+,` do not close tabs.
- **Re-Audit Round 2 P3 Hardening (Autocomplete Ergonomics, Safe Export/Path Params, Batch Caps & Native/Backend Tests)**:
  - Fixed padded brace completion in `autocomplete.ts` (`{{ var }}`) without leaving trailing braces, prioritized built-in dynamic variables (`$guid`, `$timestamp`, etc.) over colliding environment variable keys, added `Ctrl+Space` manual trigger to `VariableTextarea` and `CodeEditor` (plus `Mod-Enter`/`Ctrl-Enter` dismissal without blocking request execution in `CodeEditor`), and clamped `AutocompletePortal` `maxWidth` against narrow viewports.
  - Preserved literal `$` sequences (`$100`, `$2b$10$...`) in `substitutePathVariables`, sanitized exported environment filenames in `EnvironmentModal.tsx`, disabled `DuplicateItemModal` close/target controls while `resumingOpId !== null`, and isolated `Escape` handling between `EnvironmentConflictModal` and nested dialogs in `EnvironmentModal`.
  - Added 50-file / 64 MiB aggregate batch limits across `importBatch.ts` (`readBrowserFiles`) and `tauriAdapter.ts` (`openFiles`), removed the false-positive `Array.isArray(parsed.items)` branch from `detectPostmanJsonType` while rejecting `unknown` single-file JSON pastes, and invalidated active runs unconditionally when backing out of `ImportModal` conflicts.
  - Scoped `apps/native/src/main.tsx` `airrest:close-active-tab` registration exclusively to Apple desktop with `beforeunload`/`import.meta.hot` unlisten cleanup (`T-R5`), added unit tests for `isApplePlatform()` (`T-R6`), extracted & tested `writeMoveCollectionError` and `exceedsItemMoveDepth` (`maxItemMoveDepth = 32`) in `backend/core/handler` and `backend/core/repository/postgres`, and synchronized `backend/openapi.yaml`, `backend/openapi.json`, and `backend/API_CONTRACT.md`.

## [1.3.13] - 2026-11-24

### Added
- **HTTP Header Name & Environment Variable (`{{...}}`) Autocomplete**:
  - **Header Key Autocomplete**: Typing in any **Headers** table key input (or the **Auth -> API Key** key name when `Add to: Header` is active) opens a floating suggestion menu of common HTTP request headers (e.g., typing `Au` suggests `Authorization`; typing `Ac` suggests `Accept`, `Accept-Encoding`, `Accept-Language`; typing `Key` suggests `X-API-Key`, `Idempotency-Key`) ranked by prefix, hyphen-segment boundary, and usage priority with category badges and descriptions.
  - **Instant Variable (`{{`) Autocomplete**: Typing `{{` across single-line and multi-line request inputs—including the URL bar, Query Params, Path Variables, Headers (keys and values), Auth credential inputs (Bearer Token, Basic Auth username/password, API Key), Form-Data keys/text values, URL-Encoded fields (table and Bulk Edit), Visual Payload Builder tree nodes, Raw JSON/XML (`CodeEditor`), GraphQL queries/variables, and raw text/HTML bodies—immediately opens an interactive variable picker listing enabled variables from the active environment (with resolved value previews and scope badges), fallback variables from other workspace environments, and built-in dynamic variables (`{{$guid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`), auto-closing `}}` without duplicating existing closing braces.
- **Collection, Folder & Request Duplication**: Added `Duplicate Collection`, `Duplicate Folder`, and `Duplicate Request` across offline workspaces and cloud scopes (`offline -> offline`, `offline -> cloud`, `personal cloud -> personal/project cloud`, and `project cloud -> project cloud`) from the 3-dots sidebar menus (gated by write permissions on both source and target, preserving source items and generating fresh UUIDs).
  - Folder and request duplication support placing copies at any existing writable collection root, inside any target subfolder (including duplicating a folder snapshot into itself or a descendant), or into a brand-new collection created inline (`createCollectionAsync`), appending literal ` copy` inside the same container/collection while keeping names unchanged across containers and for nested descendants.
  - Added backend duplicate endpoints (`POST /api/v1/collections/{id}/duplicate`, `POST /api/v1/collections/import-duplicate`, `POST /api/v1/items/{id}/duplicate`) backed by the PostgreSQL `duplicate_operations` idempotency ledger (`009_duplicate_operations.sql`), gzip import support, 150-rune UTF-8 validation, 32-level nesting limits, `min_role` clamping when the user's target project role is lower than the source `min_role`, and attachment metadata sanitization on offline-to-cloud uploads.
  - Added crash-safe durable duplicate intents, lazy partial target folder loading, automatic reveal/expansion of newly created copies, and retry/reconciliation handling across both the Chrome extension and native apps.
- **JSON Comment Support Across Execution, cURL & Visual Payload Builder**: Added full end-to-end JSONC (`//` and `/* */`) comment support for JSON, raw JSON, and GraphQL JSON variables:
  - Outbound HTTP requests (`prepareRequest`), `Result Preview`, and `Copy as cURL` (`generateCurlCommand`) now strip single-line/block comments and trailing commas without altering string contents (such as URLs or escaped backslashes), while `parseCurlCommand` detects JSON bodies with leading or inline comments.
  - Bidirectional Raw <-> Visual Payload Builder sync (`jsonToTree` and `treeToJson`) now preserves single-line, multi-line, block-commented properties, and commented array items as disabled nodes (`enabled: false`) in-place instead of dropping them, and renders commented nodes and their nested descendants with theme-aware grayed-out styling, `//` indicators, muted type/date badges, and strikethrough text across both Light and Dark modes.
  - Raw JSON editor (`CodeEditor`) now applies full-line and multi-line comment syntax highlighting (`.cm-jsonc-comment`, italic muted slate `#94a3b8` in Dark Mode and `#64748b` in Light Mode) over `//` and `/* */` JSON comments without affecting comment-like URLs inside strings.

### Fixed
- **JSON Beautifier Comment Line Placement**: Standalone commented lines following a property without a trailing comma stay on their own line during `Beautify JSON`, and `stripJsonComments` now tracks escaped backslashes accurately before closing quotes.
- **Lint Checks**: Excluded local debugging documents and scripts under `docs/` from ESLint. Resolved shared response-viewer and store lint errors by documenting intentional control-character sanitization and declaring the store binding with `const`.

## [1.3.12] - 2026-11-20

### Changed
- **New Request Tab Button Placement**: The `+` button in the request tab bar now sits directly next to the rightmost open tab when tabs fit, pins to the right edge when the tab strip overflows, and aligns to the left edge when no request tabs are open.
- **Sidebar Collection Expansion**: Workspaces now start with collections and folders collapsed, opening only the collection and ancestor folders containing the active saved request. Switching requests reveals the selected request's path, while unrelated folders stay collapsed. Manual expansion choices remain intact during edits and background refreshes when the active path is unchanged.

### Fixed
- **Byte-Preserving Response Downloads & Filename Handling**: All successfully fetched HTTP responses (including 0-byte, text, CSV, legacy-encoded, BOM-bearing, mislabeled binary, and Office Open XML payloads) now retain their original in-memory response bytes up to the 10 MiB limit (bounded by a 128 MiB LRU raw-body budget across tabs and history) so downloads always save bit-identical bytes without depending on preview decoding or `Content-Type` accuracy. `detectMediaType` now prioritizes explicit text MIME types over loose magic-byte sniffing, `HEAD`/`204`/`205`/`304` responses with large `Content-Length` headers no longer trigger false `ResponseTooLargeError` failures, `Content-Disposition` parsing supports RFC 6266/5987 `filename*` precedence, charsets/language tags, quoted escapes, and filename sanitization, MIME-to-extension fallback covers `.gz`, `.tar`, `.csv`, `.xml`, and Office formats without `.bin`/`.tar.gz` collisions, Android SAF avoids `.txt` coercion on non-text filenames, browser downloads use neutral MIME types with a 60-second object-URL revocation window, synthetic `status === 0` errors disable downloads, expanded modal download errors remain visible, native `tauri-plugin-http` enables `deflate` and `brotli` alongside `gzip`, and store lifecycle cleanup prevents premature revocation or leaks across tab, workspace, session, and disposal transitions. XML, JSON, and CSV response previews remain available.
- **Auth Variable Privacy**: Variable names and resolved values beneath Bearer Token, Basic Auth password, and API Key value inputs now remain hidden until Show is clicked. Hide also dismisses variable tooltips.
- **Cloud Request and Folder Moves**: Moving between collections now uses an atomic backend operation that preserves item IDs, rather than importing copies. Moves wait for queued saves, retain open tabs, unsaved edits, responses, and undo history, and leave the local tree unchanged on failure. Invalid target folders are rejected before modifying local data. Saving a moved request updates the existing item. Interrupted moves retain a local refresh marker so stale collection snapshots cannot recreate requests during retry or restart.
- **Batch Tab Close Unsaved Changes Guard**: `Close All Tabs`, `Close Other Tabs`, and `Close Tabs to the Right` now check every targeted tab for unsaved changes, closing unmodified tabs immediately and presenting the Unsaved Changes confirmation dialog sequentially (`1 of N`) for each modified tab so users can Save, discard (`Close Tab`), `Discard All` remaining unsaved tabs in one click, or Cancel without losing edits.
- **Mobile & Split-Pane Response Viewer Layout**: Fixed vertical clipping in `ResponseViewer` where the Sparkles icon above `Ready to Test APIs` (and loading indicator) could be pushed above the top scroll boundary when the request editor is expanded on mobile or when the desktop split pane is resized short. On mobile, the request action bar, URL bar, and `Resolved` URL preview stay pinned beneath the tab bar while request subtabs/panels and the response pane scroll below them without clipping quick-start URLs; on desktop, the response body editor fills the available split-pane height cleanly to prevent nested double vertical scrollbars.

### Added
- **Atomic Item Move API**: `POST /api/v1/items/{id}/move` moves requests and folder descendants within one scope with write access checks on both collections. Client 1.3.12 cloud moves require the updated backend; import-copy behavior is unchanged.

## [1.3.11] - 2026-11-17

### Added
- **Native Credential Vaults**: Desktop cloud credentials are now stored in the operating system credential vault (Windows Credential Manager, macOS Keychain, or the Linux secret service). Android encrypts the credential record with an AES-GCM key held in Android Keystore before persisting it in private app storage.

### Changed
- **Native Session Migration**: Native applications migrate a legacy persisted cloud session into protected storage after successful vault access, then redact its access token, refresh token, and expiry from both persisted state copies. The migration can be retried safely after an interruption. Browser-extension persistence remains unchanged.

### Fixed
- **Request Tab Overflow Navigation**: Opening or selecting a request now reveals its tab in an overflowing tab strip. The strip scrolls horizontally, keeps the new-request control reachable, and shows interactive left/right counts for tabs outside the viewport. On compact screens those controls use short `N+` labels so the active tab remains visible. Overflow measurement recovers in StrictMode, preserves a visible active tab through resizing without overriding manual scrolling, and handles vertical mouse-wheel input without passive-listener errors.
- **Request Editor Navigation**: Each open request now remembers its last selected Params, Headers, Auth, Body, Pre-request, or Tests section for the current application session, including when Save As assigns the request a new ID.
- **Credential Storage Failures**: Sign-in, token refresh, and sign-out (across both the User Menu and Scope Switcher, as well as 401/revoked-scope eviction) now use unified vault-deletion and retryable error handling instead of silently persisting or leaving behind session credentials.
- **Native Credential Recovery**: Desktop and Android now share the same vault command contract; Android lets Keystore create the required encryption IV. Native startup waits for coordinated vault recovery while preserving verified active workspace scopes and pending cached work, evicts rotated credentials on a final 401 even while vault writes are pending, retains the two-copy cleanup journal across token rotation, account switches, and sign-out until both persistence copies are clean, serializes startup migration with all other vault mutations, and ensures a delayed provider sign-out cannot remove another account's credential.

## [1.3.10] - 2026-11-13

### Added
- **Desktop Update Changelog & Completion Notice**: The desktop update toast now offers `View changelog`, opening the exact GitHub Release for the available version. After that version is installed and launched, the same toast position confirms `AirREST updated` with its version, `View changelog`, and a persisted `Dismiss` action. Release metadata is recorded before the macOS, Windows, or Linux installer can replace the running app, so an unsuccessful installation never reports success.
- **Read-Only Auth & Body Header Previews in Headers Tab**:
  - Active headers derived from the **Auth** tab (Bearer Token, Basic Auth, API Key in Header, inherited collection/folder Auth) now appear in the **Headers** editor as a non-editable `From Auth` row with an `Edit in Auth` shortcut and revealable password masking across all Auth credential types (scoped per request and Auth type so reveal state never leaks across requests).
  - Effective body `Content-Type` headers derived from the **Body** tab (`json`, `graphql`, `xml`, `raw`, `x-www-form-urlencoded`, `binary`, and runtime-managed `form-data` boundaries on non-`GET`/`HEAD` requests) now appear as a read-only `From Body` row (`text` unmasked) with an `Edit in Body` shortcut. Manual `Content-Type` headers remain allowed to override non-`form-data` bodies (marking `From Body (Overridden)` without doubling the header counter).
- **Duplicate & Managed Header Override Warnings**:
  - Manual headers colliding (case-insensitively) with the header generated by the **Auth** tab, or manual `Content-Type` headers paired with `form-data` bodies whose boundary header is managed automatically by the runtime, display an amber warning icon (`AlertTriangle`) opening a tap/hover/focus-triggered, Escape/outside-tap-dismissible tooltip.

### Fixed
- **Desktop Update Retry & CI Coverage**: After a Linux update has already been installed, a failed relaunch can now retry the relaunch without attempting to install the consumed update package again. Desktop updater CI now includes persistent release metadata, version-confirmation, and dismissal coverage.
- **Case-Insensitive Auth & Body Content-Type Precedence & cURL Parity**: Extracted shared resolution helpers in `packages/common/src/lib/authHeaders.ts` and updated `prepareRequest` (`fetcher.ts`) and `generateCurlCommand` (`curl.ts`) so Auth headers always override colliding manual headers regardless of casing or whitespace, default `Content-Type` headers emit consistently across GraphQL/JSON/XML/raw/`x-www-form-urlencoded` requests unless manually overridden, `form-data` omits conflicting manual/case-variant `Content-Type` headers across both live requests and cURL export, and whitespace-only Auth tokens/Basic pairs no longer emit empty `Authorization` headers or `-u ":"` flags.

---

## [1.3.9] - 2026-11-11

### Added
- **Script Sandbox `pm.request` Object**: Added full support for `pm.request` inside pre-request and test scripts across desktop QuickJS and extension sandboxes, enabling inspecting `pm.request.url` (with PropertyList query operations `.get()`, `.upsert()`, `.add()`, `.remove()`, `.has()`, `.all()`), `pm.request.headers`, `pm.request.method`, and `pm.request.body`, with mutations propagated to in-flight requests.
- **Script Sandbox `CryptoJS` Support**: Embedded standalone minified `CryptoJS` into the scripting sandbox for both browser extension and desktop QuickJS (with on-demand loading), supporting AES (CBC/ECB), DES, TripleDES, SHA256, SHA512, MD5, and HMAC algorithms out-of-the-box.

### Fixed
- **Request Save Targeting**: Saving a non-active tab now updates only that source tab and its intended collection item. Failed target validation keeps the tab open, and replacing a request already open elsewhere is rejected to prevent identity collisions.
- **Cloud Save Ordering**: Consecutive saves to the same cloud collection are queued and revision-checked. A late acknowledgement can no longer mark a newer unsynced save as successful.
- **Request Body Editor**: Ctrl/Cmd+Z and redo now use one request history, JSON body comments toggle with Ctrl/Cmd+/, and Beautify preserves comments, templates, string contents, and large numeric values.
- **JSON Beautify Layout**: Trailing comments such as `"a": 1, // note` stay on the property they describe, and objects or arrays that contain only comments keep the surrounding indentation intact.
- **Undo After First Save**: The first edit after saving a new request is recorded as its own undo step instead of merging into the pre-save typing group.
- **Tab Close Focus**: Closing a tab that has unsaved changes immediately switches active focus to that tab, so the editor displays its contents while the confirmation prompt is open.

## [1.3.8] - 2026-11-10

### Added
- **Deleted Request Tabs**: Open requests whose request, folder, or collection is removed during cloud sync now show a Deleted badge and recovery guidance. Local edits and responses remain available; Save lets users choose a collection and save the request again. The marker survives reload and Undo/Redo, clears after saving, and is not applied when collection details fail to load.

### Fixed
- **Runtime Login Isolation**: Password sign-in now uses its runtime's cloud transport, including cancellation, instead of sharing the legacy global transport across application instances.
- **Deployment and Account Isolation**: Switching servers or identities clears old credentials unless a new sign-in explicitly supplies them, and cannot reopen another account's cache as an unauthenticated user.
- **Cloud Cache Keys**: Invalid deployment URLs and URLs that still contain credentials or query data are not used as cache-owner keys; their snapshots remain available for recovery.
- **Invalid Provider Sessions**: Sign-in rejects sessions without a user ID or supported access token before discovering scopes or opening cached cloud data.
- **Session Expiry Race**: A delayed session-expiry message no longer overwrites the state of a newly signed-in account or a disposed runtime.
- **Feature Policy Refresh**: Token rotation no longer leaves feature permissions loading indefinitely, and requests from an earlier session are cancelled and ignored.
- **Sign-in Scope Isolation**: Workspace discovery uses the active runtime's cloud client. Closing sign-in cancels pending work, and late results cannot replace a session changed in the meantime.
- **Sign-in Completion Isolation**: A replaced session cannot finish an earlier sign-in or use its local-import prompt after the initial cloud synchronization completes.
- **Account and Destination Isolation**: Account changes and collection destination discovery use the runtime cloud client; late account results are ignored after a session change.
- **Runtime Auth Notifications**: Session-expiry prompts are scoped to the affected runtime rather than opening sign-in in every runtime.
- **Legacy Auth Callback Isolation**: Runtime-owned sessions no longer subscribe to legacy global cloud callbacks, preventing requests from another client from changing their tokens or signing them out. Injected legacy stores may explicitly enable the compatibility bridge.
- **Runtime File and Permission Isolation**: Import, export, response downloads, and host permission prompts use the adapter belonging to their application runtime, including when multiple runtimes share a page.
- **Custom Provider Session Expiry**: A final unauthorized response from a custom auth provider now expires only the associated current bearer session, while late responses from an earlier session are ignored.
- **Refresh Session Isolation**: A cloud client invalidates pending refreshes on account changes, including when consecutive sessions happen to use the same refresh token.
- **Cloud Cache Ownership**: Cloud workspace snapshots and pending changes are archived by server and user during sign-out or account changes, then restored only for the matching account. Legacy snapshots without a known owner are retained separately.
- **Legacy Cloud Cache Hydration**: Cloud data without proven ownership is quarantined when storage loads, with pending changes retained for recovery and a fresh sign-in required.
- **Cloud Cache Recovery**: Preserved legacy snapshots without a verified owner remain quarantined locally and are never assigned to a cloud account or uploaded automatically.
- **Cloud Cache Archive Migration**: Legacy unversioned archive data now migrates to the current archive format during hydration, while malformed entries remain unavailable and newer formats continue to be retained as opaque recovery data.
- **Cloud Cache Format Downgrades**: Archives in an unrecognized newer format are retained across restarts as opaque recovery data without being opened or assigned to an account.
- **Product Workspace Boundaries**: Cloud-only runtimes reject offline workspace actions and clear the active view on sign-out; offline-only runtimes reject cloud scope changes. Previously stored offline data remains intact when opening the cloud-only profile.
- **Offline-only Cloud Commands**: The offline profile rejects cloud configuration and workspace commands even when credentials from another profile remain in storage; its runtime cloud client cannot fall back to direct network access.
- **Cloud-only Revoked Projects**: Losing project or team access returns the cloud-only profile to sign-in while preserving pending work, rather than leaving the revoked project visible.
- **Cloud-only Sign-in**: The required sign-in dialog remains open until a cloud session is established; Full edition sign-in remains dismissible.
- **Cloud Workspace Actions**: A newly created workspace is selectable before the first scope refresh, and late create, rename, or delete results cannot change a replacement session.
- **Complete Desktop Update Manifest**: Desktop builds remain parallel, while one final job generates and publishes `latest.json` from signed release assets for both macOS architectures, Linux, and Windows. Missing assets or signatures stop publication; overlapping release runs are serialized to prevent manifest replacement races.

### Changed
- **Cloud Transport Credentials**: Custom auth providers can request browser credentials through transports that explicitly support them; unsupported transports reject these requests instead of silently dropping the setting.
- **Provider Client Preparation**: Cloud client identity lookup and resource methods can accept a missing bearer token for providers that authorize requests themselves, while retaining isolated runtime transports.
- **Provider Session Persistence Preparation**: Provider-session workspace data is archived by owner when saved, while its active view and authentication marker are withheld until the provider can verify a new session.
- **Provider Session Support**: A provider can sign in without a bearer token when it authorizes requests itself; identity is verified before and after scope discovery, and the store and interface recognize the resulting in-memory session. A final unauthorized response expires that runtime's provider session.
- **Provider Scope Verification**: Reauthentication preserves the previous scope's pending changes, refreshes the accessible scope list, and prevents opening other cached scopes before they have been verified for that session.
- **Authentication Contract Clarification**: The API guides and collection distinguish the default bearer backend from optional cookie-backed providers that require a separately configured proxy or authenticator.
- **Revoked Scope Handling**: When a provider loses access to its active workspace or project, cached changes are preserved while the revoked scope is closed. A failed project-list request does not by itself imply revocation.
- **Pending Cloud Retry**: A recently synced workspace with pending changes no longer skips synchronization when reopened or restored after sign-in.
- **Authentication Boundaries**: Cloud providers may supply request authorization and sign-out without using password refresh; backend authentication now selects a replaceable authenticator while the password adapter preserves JWT validation, database roles, and session revocation checks.
- **Backend Auth Composition**: Applications can supply an authenticator factory at startup through `app.NewWithOptions`; the existing `app.New` continues to select password authentication.
- **Validated Product Policy**: Runtime composition rejects malformed or inconsistent workspace policies and uses immutable edition presets.
- **Store Policy Consistency**: Stores created directly validate and retain an immutable edition policy; injecting a tagged store into a runtime with a different policy is rejected. Legacy untagged injected stores remain supported.
- **Runtime Composition API**: The stable runtime entry point exports the store factory and its types for explicitly composed product profiles, while keeping the existing store exports available.
- **Shared Refresh Protocol**: Hub and Studio use the same password-token refresh protocol while retaining independent sessions, request deduplication, and auth callbacks.
- **Product Policy Foundation**: Centralized edition capabilities in an immutable policy injected into each application runtime and store. Shared UI now consumes that runtime policy instead of build-global edition checks, preserving existing Full and Offline behavior while preparing an online-only product edition for future authentication and workspace work.
- **Authentication Provider Foundation**: Added an injectable authentication provider contract with the existing password login as its default implementation. Login and account controls now follow provider capabilities, allowing a future identity provider to replace the sign-in flow without altering shared Studio workflows.
- **Cloud Client Foundation**: Added an isolated cloud transport and refresh lifecycle factory. Runtime-owned store reads and mutations now use that client, while legacy named exports remain as a compatibility bridge for existing consumers.
- **Store Lifecycle Foundation**: Moved per-store async cancellation and stale-result guards into a dedicated coordinator, preserving existing session and scope invalidation behavior while reducing coupling in the store facade.
- **Workspace Cache Foundation**: Extracted shared scope-cache keys, tab restoration, and freshness evaluation from the store while retaining the existing persisted workspace cache format.
- **Workspace Lifecycle Foundation**: Extracted resource snapshot and restoration helpers used by scope switching and logout, preserving collection, environment, tab, history, and sync-cache behavior.
- **Cloud Session Foundation**: Extracted cloud session-boundary decisions for normalized server URLs, identities, and initial credentials so future authentication providers can reuse the same reset semantics.
- **Cloud Scope Transition Foundation**: Moved cloud scope-switch planning into a pure workspace module that snapshots the source cache, restores the target resources, and evaluates cache freshness before the store performs UI updates or synchronization.
- **Workspace Mode Transition Foundation**: Moved offline/cloud mode-switch cache planning and resource restoration into a pure workspace module, preserving the existing identified-workspace and default-workspace behavior.
- **Cloud Delta State Foundation**: Moved cloud-sync result planning into a pure workspace module that preserves local environment current values, selects the active environment, and writes the per-scope cache snapshot after data has been fetched.
- **Workspace Persistence Foundation**: Moved workspace cache serialization and rehydration normalization into a pure module while preserving attachment-safe storage and the existing persisted format.
- **Cloud Sync Collection Foundation**: Moved unchanged-cache reuse, partial collection fallback, and retention of pending local collections into a pure workspace helper while preserving existing cloud-sync behavior.
- **Cloud Collection Sync Foundation**: Moved pending-upload and metadata/detail reconciliation orchestration behind injected workspace callbacks, leaving the store responsible for UI state, cancellation, and error presentation.
- **Workspace Sync Service**: Moved the cloud upload/reconcile/environment-load lifecycle into a stateless workspace service with injected I/O, so the store remains a compatibility facade for state, cancellation, and UI updates.
- **Distribution Configuration**: Added the validated `@airrest/common/configuration` composition contract for backend, authentication provider, workspace policy, and update sources. Native, extension, and Hub startup now reject malformed build configuration before use, while signing material remains in native tooling and CI secrets.
- **Stable Application Imports**: Application shells now consume explicit runtime, UI, platform, and configuration entry points; the broad package-root export remains a documented compatibility surface for existing consumers.

## [1.3.7] - 2026-11-10

### Added
- **Folder Move Feature**:
  - **Move Folder Action**: Added a **Move Folder** action item with an accessible `FolderInput` icon to the folder three-dots context menu in the collection sidebar, enabling developers to easily reorganize entire folders.
  - **Interactive MoveFolderModal Component**: Created `MoveFolderModal` (`packages/common/src/components/MoveFolderModal.tsx`) with target collection selection, target folder dropdown, current path breadcrumb, and item count badge.
  - **Self-Move & Circular Nesting Prevention**: Protected folder hierarchies against circular references by automatically excluding the folder itself and all its descendant subfolders from the target folder selection list in the UI, and verifying ancestry via `isDescendantOf` in the store reducer.
  - **Cross-Collection & Intra-Collection Relocation**: Supported moving folders into other folders or to the collection root (`targetFolderId: null`), both within the same collection and across different collections in the active scope.
  - **Role-Based Access Control & Cloud Sync**: Enforced source and target collection edit permissions (`canModifyCollection`), and automatically synchronized folder relocation across connected devices via `batchImportToScope` in cloud workspace mode.
  - **Helper Utilities & Automated Verification**: Introduced `findSavedFolderInCollections` in `packages/common/src/lib/requestDiff.ts`, exported through `@airrest/common`, and added full test coverage in `scripts/move-folder.test.mjs`.

## [1.3.6] - 2026-11-06

### Changed
- **Android Update Checks**: Reduced the persisted release-check cooldown from six hours to four hours; reopening the app within that window continues to use the cached release.

### Fixed
- **Request Editor Responsive Resizing**:
  - Resolved an issue where dragging the studio horizontal request/response split resizer downwards left unused dead space below request editors.
  - Configured `RequestEditor` root and subtab panels with `flex-1 min-h-0 flex flex-col`.
  - Updated `PayloadBuilder` embedded raw CodeMirror editor (`height="100%"` with `className="flex-1 min-h-0"`), preview view, and tree list container to expand flexibly within available vertical height.
  - Updated Pre-request Script, Tests / Post-response Script, GraphQL Query, and Raw body textareas to use `flex-1 min-h-[140px]` so they expand smoothly with the panel resizer.
  - Added regression test suite in `scripts/studio-split-resizer.test.mjs` verifying flex layout and height expansion across all request subtab editors.

## [1.3.5] - 2026-11-06

### Fixed
- **Native HTTP Origin**: Desktop and Android API requests and cloud requests now suppress the Tauri HTTP plugin's automatic WebView `Origin` header, preventing server-side CORS rejection of native requests. Explicitly configured `Origin` headers remain supported, with existing TLS and redirect policies preserved.
- Added native transport regression coverage through the installed HTTP plugin's JavaScript serialization and IPC boundary.

### Documentation
- Added official Chrome Web Store install links and badge to `README.md` and build guides.

## [1.3.4] - 2026-11-04

### Fixed
- **Sandbox Reserved-Parameter Diagnostics**: Post-response scripts that redeclare injected sandbox parameters, such as `response`, now explain the collision and suggest a safe local name (`responseJson`) in both extension and desktop execution engines.
- **Audit Contract and Quality Gates**:
  - Synchronized the required environment-update `base_version` contract across the API guide, OpenAPI YAML/JSON, and Postman collection; added root and health checks plus the collection-reorder alias to the collection.
  - Added API/Postman parity, extension-sandbox, and version-bumper regression tests, and included every shipped test file in `test:all`.
  - Restored the lint gate to zero errors, made the release version bumper handle prerelease badges, synchronized the lockfile with workspace version 1.3.4, and added push/PR CI checks for TypeScript, lint, Node tests, and Go tests.
- **Desktop Auto-Updater Floating Toast Layout**:
  - Scoped the root child container flex styling in `apps/native/src/index.css` to `#root > div:not(.fixed)`, preventing fixed-position overlays, modals, and toasts from being forced into `height: 100%` and `flex: 1 1 0%`.
  - Migrated `DesktopUpdateBanner` root element from `div` to semantic `<aside role="status" aria-live="polite">` with explicit `!h-auto !flex-none` constraints, ensuring the banner maintains its compact toast dimensions in the bottom-right corner during background downloads and install prompts without stretching across the viewport.
  - Added regression test `T-UPDATER-7` in `scripts/desktop-updater.test.mjs` validating banner semantic structure, dimension boundary constraints, and CSS rule isolation.

## [1.3.3] - 2026-11-03

### Added
- **Native Android APK Updates**:
  - Download APKs directly from the update banner through Android DownloadManager, with native ABI selection, background downloads, persisted status, cancellation, and retry.
  - Separate download completion from APK verification; check release size/checksum when supplied, package/version, and signing key before enabling **Install APK**.
  - Open Android installation settings when permission is needed, then let the user launch the installer; retain the release page as a manual fallback.
  - Restore cached release notifications during the six-hour check cooldown and recover pending downloads after restarting AirREST.
  - Add updater lifecycle regression tests and JVM tests for Android release selection and completion policy.
- **Per-Tab Request Undo (`Ctrl+Z` / `Cmd+Z`) and Redo (`Ctrl+Y` / `Ctrl+Shift+Z`) with Mobile Action Button**:
  - **In-Memory Per-Tab History Stack**: Implemented bounded 50-snapshot in-memory undo/redo stacks in `packages/common/src/store/useApiStore.ts` tracking active request modifications across request body, headers, parameters, authentication, and configurations without localStorage bloat.
  - **Discrete & Coalesced Change Tracking**: Accidental bulk changes (such as pasting wrong payloads into the request body or Beautify formatting) capture immediate discrete snapshots so a single Undo reverts the entire paste; continuous character typing is coalesced with a 500ms debounce window.
  - **Global Keyboard Shortcuts & Modal Isolation**: Registered `Ctrl+Z` / `Cmd+Z` (Undo) and `Ctrl+Y` / `Ctrl+Shift+Z` / `Cmd+Shift+Z` (Redo) in `RequestEditor`, isolated from external dialogs while supporting editing inside the Expanded Payload Editor modal (`data-payload-modal="true"`).
  - **Mobile-Friendly Header Action Buttons**: Added a compact Undo button (`Undo2`) in the top-right header action bar (beside cURL) with reactive disable states, and an auto-surfacing Redo button (`Redo2`) when forward history is available for mobile and narrow-screen devices.
  - **Two-Way Controlled Editor Synchronization**: Synchronized `PayloadBuilder` raw textarea and tree builder state on undo/redo dispatch with internal update flags preventing redundant parsing or lost cursor states.
  - **Resilient JSON Formatting & Relaxed Syntax Recovery**: Enhanced `beautifyJson` and `sanitizeRelaxedJson` in `packages/common/src/lib/formatters.ts` and `payloadReverseParser.ts` to automatically repair common relaxed syntax issues (single-quoted keys, unquoted keys, trailing commas, Python booleans/None, missing inter-line commas) while safely preserving string literals, URLs, and comments via a dedicated character scanner.
  - **Debounced Real-Time Syntax Validation**: Integrated a lightweight 500ms debounced syntax validator in `PayloadBuilder` that validates syntax directly without heavy AST regeneration or input lag, automatically hides the error banner as soon as syntax is fixed, and eliminates state disparities on undo/redo.
  - **Line Numbers & Code Folding (`(-)` / `(+)`) on Request Body and Response Viewer via CodeMirror 6**:
    - **Modular CodeEditor Component**: Built a reusable, lightweight CodeMirror 6 editor (`packages/common/src/components/editor/CodeEditor.tsx`) with line numbers gutter, code folding gutter (`foldGutter`) with clear minus `(−)` and plus `(+)` markers, tab indentation (2 spaces), syntax highlighting, and history integration.
    - **Request Body Code Folding**: Integrated `CodeEditor` into `PayloadBuilder` Raw mode with real-time 500ms debounced validation, undo/redo synchronization, and **Collapse All** / **Expand All** toolbar controls for collapsible JSON objects and arrays.
    - **Response Viewer Code Folding**: Upgraded `ResponseViewer` body inspector to `CodeEditor` (read-only mode), enabling developers to fold/unfold large nested JSON objects/arrays with dedicated **Collapse All** and **Expand All** action buttons in the response header.
    - **Data Integrity Preservation**: Code folding is purely visual; payloads sent over HTTP or copied/downloaded remain 100% complete without corruption.
  - **Automated Verification**: Added dedicated test suite in `scripts/request-undo.test.mjs` and `scripts/code-editor-folding.test.mjs` verifying static contract integrity, in-memory stack state transitions, JSON format recovery, line numbers, and fold gutter operations.
- **Seamless Request Section Collapse with Full Response Elevation**:
  - Automatically shrinks the top Request pane height to `auto` when the configuration section (Params, Headers, Auth, Body, Scripts) is collapsed via the **Collapse** button or subtab toggle.
  - Elevates the Response Viewer upward to immediately fill the vacated viewport space without leaving dead blank areas.
  - Dynamically hides the split-pane resizer when collapsed and cleanly restores the previous user-defined `requestPaneHeight` when expanding.
  - Cleaned up subtab divider borders to eliminate duplicate lines when collapsed.
- **Desktop Sidebar Drag-to-Resize with LocalStorage Persistence**:
  - **Horizontal Drag-to-Resize Handle**: Added an accessible vertical separator handle (`role="separator"`) along the right border of the collection sidebar on desktop screens with a hover/active visual indicator (`sky-500`) and live width tooltip badge (`px`).
  - **Fluid Dynamic Boundaries & Window Clamping**: Bounded sidebar width safely between `220px` (minimum) and up to `55%` of viewport width (max `800px`), preventing layout collapse while preserving editor space. Added automatic window resize clamping.
  - **State Persistence & Double-Click Reset**: Stored width preference in `localStorage` under `airrest:sidebar_width` across app reloads and browser sessions; double-clicking the resizer handle instantly resets width to default (`288px`).
  - **Keyboard & Touch Accessibility**: Supported keyboard adjustment (`ArrowLeft`, `ArrowRight`, `Home`, `Enter`, `Space`) and touch events for full accessibility compliance.
  - **Layout Anti-Crush**: Added `md:shrink-0` to the sidebar workspace container to prevent flex crushing on narrow desktop viewports.
  - **Automated Regression Suite**: Added `scripts/sidebar-resizable.test.mjs` asserting width clamping bounds, storage key contracts, ARIA semantics, and layout preservation rules.
- **Studio Request vs Response Split-Pane Resizer & Persistence**:
  - **Global Workspace Split-Pane Divider**: Replaced the sequential single-scroll column with an interactive horizontal split-pane dividing the entire Request panel (Params, Headers, Auth, Body, Scripts) from the Response panel.
  - **Universal Subtab Coverage**: Resizer is universally present across all active request subtabs, allowing developers to resize the request area freely whether editing query parameters, headers, authentication, raw/builder body, or test scripts.
  - **Independent Dual-Pane Scrolling**: Request parameters and bodies scroll cleanly within the upper pane without pushing the Response status bar off the screen; Response headers and body inspector scroll independently in the lower pane.
  - **Safe Clamping Boundaries**: Request pane height is safely clamped between `150px` (ensuring URL bar and subtabs remain visible) and `containerHeight - 140px` (preserving adequate response inspection room).
  - **State Persistence & Double-Click Reset**: Stored height preference in `localStorage` under `airrest:request_pane_height`; double-clicking the divider restores a balanced default view. Full keyboard navigation via <kbd>ArrowUp</kbd> / <kbd>ArrowDown</kbd> / <kbd>Home</kbd> / <kbd>Enter</kbd>.
  - **Automated Verification**: Added dedicated test suite `scripts/studio-split-resizer.test.mjs`.

## [1.3.2] - 2026-11-03

### Fixed
- **Repository Audit Remediations & Security Hardening**:
  - **Backend OCC Concurrency Enforcement**: Hardened `UpdateEnvironment` in `backend/core/service/environment_service.go` to reject update requests without or with invalid `base_version` (`baseVersion <= 0`) with `409 Conflict`, aligning with `backend/API_CONTRACT.md`; updated `backend/openapi.yaml` and `backend/openapi.json`.
  - **PostgreSQL Error Sanitization**: Sanitized raw PostgreSQL driver errors in `backend/core/middleware/auth.go` and `backend/core/handler/admin_handler.go` to avoid exposing database internals in HTTP 500 error responses.
  - **Versioned Migration Tracking**: Added `schema_migrations` tracking table to `backend/core/repository/postgres/db.go` so executed SQL migrations run once per version rather than re-executing across application pool initializations.
  - **Postman API Test Collection Parity & Fixes**: Fixed path array parameter corruption in `backend/airrest_api_collection.json` sync pull item; updated disabled registration assertion to expect 403 `REGISTRATION_DISABLED`; expanded collection to cover all backend routes including Environments, Workspaces, Teams, Projects, and Collection operations.
  - **Extension Sandbox Origin Hardening**: Restricted localhost origin acceptance in `apps/extension/public/sandbox.html` to development/HTTP environments so packaged production builds accept messages exclusively from extension origins.
  - **Tooling, Types & Linter Alignment**: Expanded `eslint.config.mjs` to lint `apps/extension/public/service-worker.js`; added missing `VITE_AIRREST_EDITION` to `apps/extension/src/vite-env.d.ts`; updated version bump script `scripts/bump-desktop-version.mjs` to maintain `apps/hub/package.json`, `README.md` version badge, and Postman export version metadata in sync.
  - **Handler Unit Testing**: Implemented table-driven handler unit test suites across `auth_handler_test.go`, `environment_handler_test.go`, `workspace_handler_test.go`, `sync_handler_test.go`, `user_handler_test.go`, `team_handler_test.go`, and `project_handler_test.go`.
- **Serverless Cold-Start Migration Races & Startup Diagnostics**:
  - **Concurrency-Safe Boot Migrations**: `backend/core/repository/postgres/db.go` now applies each migration in its own transaction guarded by a transaction-scoped advisory lock (`pg_advisory_xact_lock`, pooler-safe) and re-checks `schema_migrations` after acquiring it, eliminating `schema_migrations_pkey` duplicate-key failures when multiple instances cold-start against the same database. Tracking-table creation is serialized as well, and recording uses `ON CONFLICT DO NOTHING`.
  - **Fail-Fast DDL Locks**: Migrations set `lock_timeout = 5s` and `statement_timeout = 60s` so DDL waiting behind live traffic aborts and retries instead of queueing production queries behind an `ACCESS EXCLUSIVE` lock request.
  - **Migration-Aware Initialization Deadline**: Added `config.InitTimeout()`; serverless (`backend/api/index.go`) and standalone (`backend/cmd/server/main.go`) startup use 20 seconds when `SKIP_MIGRATIONS=true` and 120 seconds when boot migrations may run (previously a fixed 20 s caused `context deadline exceeded` on large migrations).
  - **Idempotent Superadmin Bootstrap**: `BootstrapSuperadmin` treats a concurrent creation by another instance as success instead of failing initialization.
  - **Startup Failure Reasons**: The `503 SERVICE_UNAVAILABLE` initialization envelope now includes an additive `reason` (`INITIALIZING`, `CONFIG_INVALID`, `DATABASE_UNAVAILABLE`, `MIGRATION_FAILED`, `BOOTSTRAP_FAILED`, `INITIALIZATION_FAILED`) with client-safe messages; backoff responses report the last failure stage. `code` is unchanged. Synchronized `backend/openapi.yaml`, `backend/openapi.json`, and `backend/API_CONTRACT.md`.
  - **Tests & Docs**: Added integration tests for concurrent migrations, lock-timeout fail-fast, and concurrent superadmin bootstrap, plus unit tests for startup failure reasons; documented the Vercel Preview-runs-migrations / Production-skips-migrations release flow in `backend/README.md`.
  - **Handler Test Build Fix**: Corrected stale `service.NewSyncService` and `service.NewWorkspaceService` constructor calls in `backend/core/handler/sync_handler_test.go` and `workspace_handler_test.go` so the `core/handler` test package compiles and `go vet ./...` passes.

## [1.3.1] - 2026-11-02

### Added
- **Explicit Save & Discard Controls for Environment Variables (Name & Initial Value)**:
  - Replaced eager keystroke cloud pushes with local draft buffering (`draftKeys`, `draftInitialValues`) in `EnvironmentModal`.
  - Added inline Save ($\checkmark$ / <kbd>Enter</kbd>) and Discard ($\times$ / <kbd>Esc</kbd>) action buttons on every variable row, lighting up dynamically whenever variable name or initial value differs from its saved state.
  - Added visual dirty state indicators with amber boundary styling on modified variable name and initial value inputs.
  - Introduced an **Unsaved Variable Changes Confirmation Dialog** with **Save Changes**, **Discard**, and **Cancel** options, safeguarding against accidental loss of edits when clicking Done, the close button, pressing <kbd>Esc</kbd>, Android back navigation, or switching environments in the sidebar list.
  - Retained instant local reflection for Current Value without cloud push.
  - Added automated unit test suite in `scripts/environment-draft-sync.test.mjs`.

### Changed
- **Extended Request and Cloud Synchronization Deadlines to 5 Minutes (300s)**:
  - Extended backend request execution deadline (`RequestTimeout`) in `backend/core/middleware/limits.go` from 120 seconds (2 minutes) to 300 seconds (5 minutes) matching Vercel Hobby serverless maximum execution limits.
  - Configured explicit `maxDuration: 300` in `backend/vercel.json` for the serverless function handler (`api/index.go`).
  - Extended shared client cloud sync request deadline (`getDefaultCloudSignal`) in `packages/common/src/lib/cloudApi.ts` from 120,000ms to 300,000ms (5 minutes).
  - Extended desktop transport fallback timeout in `apps/native/src/adapters/tauriAdapter.ts` (`combineSignals`) from 120,000ms to 300,000ms (5 minutes).
  - Extended client test request execution deadline (`REQUEST_TIMEOUT_MS`) in `packages/common/src/lib/fetcher.ts` from 120 seconds to 300 seconds (5 minutes).
  - Synchronized API contract specifications and documentation in `backend/API_CONTRACT.md`, `backend/openapi.yaml`, and `backend/openapi.json`.

### Fixed
- **Collection Import Error Handling & Cloud Push Retry**:
  - Prevented premature closing of `ImportModal` when batch upload (`POST /api/v1/sync/import-batch`) times out or encounters network errors; `addCollection`, `replaceCollection`, and `addEnvironment` now propagate errors so `ImportModal` remains open with the error message and preserves user input.
  - Added `_syncStatus: 'pending'` tracking for un-synced and pending collections in cloud workspace scopes.
  - Fixed sync retry flow in `pullCloudDelta`: clicking the Sync/Retry button in `ScopeSwitcher` now proactively attempts re-uploading un-synced collections via `batchImportToScope` before pulling delta changes, preventing data loss.
  - Protected un-synced and pending collections from being wiped out or overwritten by server pulls in `pullCloudDelta`.
  - Avoided false conflict modal triggers when re-attempting imports of failed/pending collections in `ImportModal`.
  - Added visual pending sync indicator in `Sidebar` collection headers with one-click retry trigger.
  - Added unit test suite in `scripts/collection-sync-retry.test.mjs`.
- **Android APK Update Browser Redirect**:
  - Redirected APK download flow in `AndroidUpdateBanner` to open the GitHub Release web page (`html_url`) in the external browser rather than directly streaming the binary `.apk` URL into in-app webviews / Chrome Custom Tabs.
  - Resolved download stalls (freezing at 100%) caused by in-app browser sandbox limitations and missing package installation hand-offs.
  - Added regression test assertion in `scripts/android-update-banner.test.mjs`.
- **Optimistic Concurrency Control (OCC) Cloud Sync Concurrency**:
  - Increased `scheduleEnvironmentCloudSync` debounce timeout from `300ms` to `1200ms` in `useApiStore.ts`.
  - Added in-flight request lock (`envSyncInFlight`) and queued sync serialization (`envSyncQueued`) to prevent overlapping sync requests from dispatching stale `base_version` payloads that triggered 409 conflict popups while editing.

## [1.3.0] - 2026-11-02

### Added
- **Theme Switcher & Semantic Color Palette (Dark, Light, & System)**:
  - Added theme switching support across desktop, web, and extension clients with options for `System`, `Light`, and `Dark` modes.
  - Implemented `DesktopThemeToggle` and integrated theme controls into header and user profile menus.
  - Added dynamic system preference resolution (`theme.ts`) that listens to OS color scheme changes (`prefers-color-scheme`) and persists user choices.
  - Migrated UI components to theme tokens (`bg-surface`, `bg-card`, `border-line`, `text-tx-primary`, `text-tx-secondary`, `text-tx-muted`, `hover:bg-hover`).
  - Added unit test suite for theme persistence and DOM resolution in `scripts/theme-resolution.test.mjs`.
- **Visual Payload Builder for JSON & XML**:
  - Interactive tree-based form builder (`PayloadBuilder.tsx`, `PayloadNodeRow.tsx`, `PayloadTypeBadge.tsx`, `DateConfigPopover.tsx`) supporting nested objects, lists, and primitives (`string`, `number`, `boolean`, `date`, `null`).
  - Date preset formatting popover supporting ISO-8601, Date Only (`YYYY-MM-DD`), and Unix timestamp configurations.
  - XML attribute toggling (`[Attr]`) and automated XML entity escaping.
  - Responsive 3-way segmented control (`[ 💻 Raw ]`, `[ 📝 Builder ]`, `[ 👁️ Result Preview ]`) defaulting cleanly to Raw editor mode to preserve user comments and formatting.
  - Bidirectional compilation (`payloadCompiler.ts`) and two-way reverse parsing (`payloadReverseParser.ts`) converting existing raw JSON and XML structures into editable node trees.
  - Added unit test suite in `scripts/payload-builder.test.mjs`.
- **Automatic Startup Cloud Delta Sync**:
  - Added automatic non-blocking background delta synchronization (`pullCloudDelta`) in `App.tsx` on initial startup and rehydration for active cloud sessions, ensuring team collections and environments are always up to date without requiring manual sync button clicks.
- **Full-Screen Expand Modals & Draggable Height Resizing for Payload & Response**:
  - Added a 4-arrow Expand button (`Maximize2`) in both the Request Payload toolbar (`PayloadBuilder.tsx`) and the Response Viewer (`ResponseViewer.tsx`) to open a spacious, distraction-free modal pop-up dialog (`h-[92vh] max-w-6xl`) for inspecting and editing large JSON/XML structures.
  - Integrated `Beautify JSON` / `Beautify XML`, one-click `Copy`, byte size indicators, segmented view controls (`Raw`, `Builder`, `Preview`), and `Esc` shortcut / back navigation handlers directly inside the modal.
  - Added tactile draggable height resize handles (`GripHorizontal`) at the bottom of the payload editor and response viewer with mouse/touch drag support, persistence in `localStorage` (`airrest:payload_editor_height`, `airrest:response_editor_height`), and double-click to reset.
- **Unsaved Changes Confirmation Dialog on Tab Close**:
  - Added an interactive confirmation modal when closing tabs with unsaved modifications (`isRequestModified`), preventing accidental loss of in-flight changes.
  - Features three choices: **Save** (saves directly to the source collection or prompts `SaveToCollectionModal` for new requests before closing), **Close Tab** (discards unsaved modifications and closes), and **Cancel** (keeps the tab open).
  - Fully integrated with keyboard navigation (<kbd>Esc</kbd>) and platform back navigation handlers.

### Changed
- Unified Path Variables empty state placeholder to use `:variable` matching the section header hint.
- Replaced hardcoded `Extension v1.1` header badge with uniform `Extension` badge across extension and shared layout components.
- Localized Android update banner notification messages to English for consistent global client experience.
- Extended cloud API request deadline and client transport fallback timeouts from 30 seconds to 120 seconds (2 minutes) across backend limits middleware (`RequestTimeout`), shared cloud client (`getDefaultCloudSignal`), and desktop transport adapter (`tauriAdapter.ts`) to accommodate large collection batch imports.
- Extended client test request execution deadline (`REQUEST_TIMEOUT_MS`) from 30 seconds to 120 seconds (2 minutes) in `fetcher.ts` to accommodate long-running target APIs and reporting tasks.
- Hardened native desktop and cloud transport lifecycle with explicit connect timeouts (15s) and request fallback timeouts (120s) in `tauriAdapter.ts` and `cloudApi.ts`.
- Bounded QuickJS sandbox memory footprint in `quickjsRunner.ts` by directly injecting payload handles via `context.newString` instead of double-JSON template stringification, and added promise cache reset on failure.
- Cleaned up desktop boilerplate files (`App.css`, `react.svg`) and declared missing `zustand` dependency in `apps/native/package.json`.
- Migrated 10 test suites in `scripts/*.test.mjs` to target `@airrest/common` shared packages, decoupling extension test specifications from dead duplicate source files.
- Purged 44 obsolete, unreferenced duplicate source files from `apps/extension/src/{components,lib,store,types}` and transitioned Chrome extension to thin platform adapter architecture over `@airrest/common`.

### Fixed
- Fixed JSX duplicate button and closing wrapper elements in `SaveToCollectionModal.tsx`.
- Updated test runner mock resolution in `payload-builder.test.mjs`.
- Updated responsive header and sidebar layout assertions in `scope-switcher-placement.test.mjs` to validate semantic theme tokens.
- Fixed Content Security Policy (CSP) inline script violation in Chrome Extension MV3 by initializing themes via synchronous JS module execution (`initEarlyTheme`).
- Resolved mobile Environment selector opening issues by replacing native `<select>` with an interactive accessible popover dropdown.
- Resolved offside HTTP method dropdown positioning on mobile/narrow viewports by replacing native `<select>` with a custom accessible popover dropdown anchored directly to the request bar.
- Fixed saved request payloads failing to load into Payload Builder: added sanitization for unquoted template variables (`{{variable}}`), comments, and trailing commas in `payloadReverseParser.ts`, synchronized incoming tab/storage payload updates in `PayloadBuilder.tsx`, and removed dummy fallback data.
- Enhanced Light Mode contrast and text readability across `ScopeSwitcher`, `VariableInput`, `UserMenu`, and `RequestEditor`: replaced low-contrast orange/sky text (`amber-400`, `sky-400`) on white backgrounds with WCAG-compliant adaptive classes (`amber-700 dark:text-amber-400`, `sky-700 dark:text-sky-400`), fixed workspace item gray-on-white text, and aligned container and divider borders with semantic tokens.
- Hardened Chrome extension sandbox security (`apps/extension/public/manifest.json` and `sandbox.html`): added explicit CSP header and meta directives (`default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'`), enforced `sandbox="allow-scripts"` on iframe injection, and isolated global prototype variables to prevent prototype pollution.
- Enhanced Chromium network error diagnostics: exported `getChromiumNetworkError` in common fetcher, integrated error classification into `chromeAdapter`, and enforced 30s TTL and bounded LRU ordering in background service worker.
- Added `AbortSignal` and timeout lifecycle support to common sandbox script runner, cleanly terminating runaway and timed-out scripts.
- Fixed useless regex character escape in `payloadReverseParser.ts`.
- Fixed potential native Tauri memory leaks and unhandled Rust ResourceTable entries by explicitly cancelling response body streams on 401 retries and silent token refresh in `cloudApi.ts`.
- Enforced 16 MiB file size safety limit prior to reading files in `tauriAdapter.openFile` and aligned capabilities in `default.json` (`fs:allow-stat`).
- Enforced 25 MiB outbound attachment limits for form-data and binary payloads in `fetcher.ts`.
- Enforced 2 MiB response data bounds in `scriptProtocol.ts` to prevent sandbox payload amplification.
- Fixed native webview teardown and worker leak by invoking `runtime.dispose()` on window `beforeunload` in `apps/native/src/main.tsx`.
- Fixed early theme hydration (`initEarlyTheme`) to unwrap `StorageEnvelope.data` so persisted Light/Dark themes apply before initial render without FOUC.
- Preserved cloud workspace session and cached scopes on transient network failures during `fetchScopes()`.
- Fixed tab response race conditions when switching or closing tabs during in-flight requests, prevented deleted workspaces from re-entering scope caches, and added safe 1000ms revocation delay for blob downloads.
- Suppressed top-level SVG blob navigation (`Open in New Tab`) and validated HTTP(S) schemes on diagnostic links in `ResponseViewer.tsx`.
- Hardened desktop and Android release workflows (`.github/workflows/desktop-release.yml`), synchronized Android `versionCode` formula (`major * 1000000 + minor * 1000 + patch`), and improved `AndroidUpdateBanner` architecture detection (`x86_64`), APK asset validation, and flex/safe-area layout.
- Enforced global feature policy (`collection.move` and `collection.delete`) in AirREST Hub (`ProjectsView.tsx`) with fail-closed validation and automatic refresh on `403 FEATURE_DISABLED`.
- Enforced backend RBAC requiring `maintainer` or `admin` role to modify `min_role` on collections and environments (`CanModifyMinRole`), and included required `name` field in `apiUpdateCollectionPermission`.
- Added automatic OCC `409 Conflict` version recovery in Hub permission and feature policy modals, bounded parallel collection detail fetching (concurrency limit 4) with retry indicator (`detailsLoadFailed`), preselected single target project in Move Collection modal, and wrapped Hub root in `ErrorBoundary`.

## [1.2.1] - 2026-11-01

### Changed
- Rebuild 1.2.0

## [1.2.0] - 2026-11-01

### Added
- **User Profile Display Name Editing (Frontend, Hub, & Backend)**:
  - **Extension & Desktop Client**: Added "Edit Profile" option in the user avatar dropdown menu ([`UserMenu.tsx`](packages/common/src/components/UserMenu.tsx)) and created [`EditProfileModal.tsx`](packages/common/src/components/EditProfileModal.tsx) to update user display names via `PUT /api/v1/auth/profile`, with email displayed as an immutable read-only field.
  - **AirREST Hub (Superadmin Management)**: Added "Edit" action button in the Superadmin user provisioning table ([`SuperadminView.tsx`](hub/src/pages/SuperadminView.tsx)) allowing superadministrators to edit user display names via a dedicated modal, with instant store synchronization for the currently active session.
  - **Backend API & Contract**: Added `PUT /api/v1/admin/users/:userId` endpoint in [`admin_handler.go`](backend/core/handler/admin_handler.go) and [`app.go`](backend/core/app/app.go) with non-empty validation and unit tests ([`admin_handler_test.go`](backend/core/handler/admin_handler_test.go)). Synchronized OpenAPI 3.1 specifications (`openapi.yaml`, `openapi.json`), API contract guide (`API_CONTRACT.md`), and Postman collection (`airrest_api_collection.json`).
- **Resource Permission Management in Frontend (Desktop & Extension)**:
  - Added "Permission" option to the collection 3-dots menu in the Sidebar within project scopes for Maintainers and Admins.
  - Implemented `CollectionPermissionModal` to configure minimum project role requirements (`All Members (Reader+)`, `Contributor+`, `Maintainer+`, and `Admin Only`) with role escalation safeguards.
  - Connected frontend client store to `PUT /api/v1/collections/:id` via `updateScopeCollectionPermission`.
  - Replaced plain native select dropdowns in [`EnvironmentModal.tsx`](packages/common/src/components/EnvironmentModal.tsx) with [`EnvironmentPermissionModal.tsx`](packages/common/src/components/EnvironmentPermissionModal.tsx), offering rich descriptions and role badges when configuring environment access.
- **Android Mobile Platform Support (Tauri 2)**:
  - First-class Android client build pipeline supporting ARM64 (`aarch64-linux-android`) for physical devices and x86_64 for emulators and Chromebooks.
  - Custom branded adaptive and round app launcher icons (`res/mipmap-anydpi-v26/ic_launcher.xml` and `ic_launcher_round.xml`) matching AirREST slate dark UI palette (`#0f172a`).
  - Mobile UX optimizations: collapsible drawer sidebar, compact responsive header, touch-friendly tab actions, and Android Safe Area system insets integration.
  - Native Back navigation handler hierarchy (`backNavigation.ts`) prioritizing modal/dialog dismissal before drawer collapse and application exit.
  - Android Content URI file handling (`extractFilename`) for seamless collection import and binary/text response exports.
  - 16 KiB ELF alignment and zip alignment compatibility across all native binaries for Android 15+.
  - Automated Release pipeline in GitHub Actions with dual-mode APK signing (production repository secrets with fail-safe CI fallback).
- **Responsive & Mobile View Layout (Chrome Extension & Web)**:
  - Upgraded shared UI in `@airrest/common` to smoothly adapt to narrow viewports and Chrome Side Panel mode (`chrome.sidePanel`).
  - Automatically switches sidebar to a collapsible touch-friendly drawer on screens narrower than 768px, ensuring comfortable API testing on split-screen desktop layouts and mobile devices.
  - Responsive tab and panel navigation preventing interface overflow on compact widths.
- **Unified Cross-Platform Versioning**:
  - Aligned release versioning across Chrome Extension, Desktop (macOS, Windows, Linux), and Android to `1.2.0`.

## [1.1.9] - 2026-10-31

### Added
- **Dynamic URL Path Variables Support (`:param` and `{param}`)**:
  - Added native detection, extraction, and bidirectional synchronization between URL template path variables (e.g. `https://api.example.com/users/:id/posts/{postId}`) and a dedicated **Path Variables** table in the Params tab.
  - Live replacement of path parameters with their configured values during HTTP/HTTPS request dispatching and cURL command generation.
  - Full Postman v2.1 import and export parity, preserving path parameter keys, values, and descriptions.
  - Backend item domain model update, JSON schema validation, and PostgreSQL migration (`008_add_path_variables.sql`) ensuring seamless cloud workspace synchronization.
- **Collapsible Request Editor Panels**:
  - Added collapsible accordion controls across request editor panels (Headers, Params, Body, Auth, Scripts, Settings) to optimize workspace real estate on compact screens.

### Fixed
- **Hub Form State Lifecycle & Sticky Role Reset**:
  - Resolved an issue where modal forms across AirREST Hub retained previous state, entries, or elevated roles when reopening modals or provisioning consecutive entities.
  - **Superadmin View**: Provision User modal now resets role back to default (`'user'`), clears name, email, password, resets `showNewPassword` to `false`, and clears error messages on modal open, close, cancel, and submission. Reset password and delete user modals also reset state on dismiss.
  - **Teams View**: Add Team Member modal resets role back to default (`'member'`), clears member search query, search results, selected invitees, and error messages on open, close, cancel, and submission. Create team, edit team, and edit member role modals now clean up state on dismiss.
  - **Projects View**: Assign Member modal resets role back to default (`'contributor'`), clears member filter query, selected member IDs, and errors on open, close, cancel, and submission. Create project, edit project, move collection modal (resets target destination project ID), and item permissions modal now reset state on dismiss.
- **Password Visibility & Login Form Security Lifecycle**:
  - Resolved an issue in Hub `LoginView` and Extension/Desktop `CloudAuthModal` where the "see password" visibility toggle (`showPassword`) and entered password remained cached when reopening modals or returning to login screens.
  - Forms now automatically clear entered passwords, reset `showPassword` to `false`, and dismiss error banners upon modal close, backdrop dismiss, cancel, page mount, and successful login.
  - Configured server API endpoint URLs are explicitly retained across sessions so users never have to re-enter their self-hosted server address.
- **Sidebar Action Menu Dropdown Placement**:
  - Fixed action dropdown placement and boundary detection in the collection tree sidebar, preventing menus from clipping or overflowing outside the viewport.

### Changed
- **Desktop Release Metadata**:
  - Bumped the desktop application to `v0.1.4` across its package (`apps/desktop/package.json`), Tauri (`apps/desktop/src-tauri/tauri.conf.json`), and Cargo (`apps/desktop/src-tauri/Cargo.toml`) metadata.

## [1.1.8] - 2026-10-30

### Added
- **Hub-managed Collection Feature Controls**:
  - Added global controls for moving, deleting, and exporting cloud collections: `collection.move`, `collection.delete`, and `collection.export`.
  - Added a Superadmin Feature Controls panel with revision-aware saves, plus backend policy storage, audit records, and optimistic-concurrency protection.
  - Enforced move and delete policy server-side, including sync deletions, so older clients cannot bypass a disabled control.
  - Refreshed client policy on login, scope changes, manual Sync Online, every 30 minutes, and immediately after a `FEATURE_DISABLED` response.

### Changed
- **Collection Move Direction**:
  - Personal offline or cloud collections can move into eligible team projects.
  - Collections in a project cannot move into a personal cloud or offline workspace; the backend enforces the cloud restriction and the client omits personal targets.
- **Desktop Release Metadata**:
  - Bumped the desktop application to `v0.1.3` across its package, Tauri, and Cargo metadata.

## [1.1.7] - 2026-10-30

### Added
- **Universal Collection & Request Search in Sidebar**:
  - Upgraded sidebar collection search into an all-in-one universal search filtering across collections, folders, request names, HTTP methods (e.g. `GET`, `POST`), and URL endpoints.
  - Added multi-token query parsing (`split(/\s+/)`), supporting composite queries such as `GET /users`, `POST login`, or specific endpoint paths.
  - Automatically expands matching collections and folders recursively when search terms match.
  - Added quick-clear button (`X`) and `Escape` keyboard shortcut to reset search immediately.
  - Updated placeholder to `"Search collections or requests..."` in [`Sidebar.tsx`](packages/common/src/components/Sidebar.tsx) across `@airrest/common` and extension.
  - Added unit test suite `test:sidebar-search` in [`scripts/sidebar-search.test.mjs`](scripts/sidebar-search.test.mjs).
- **Collection Indicator & Visual Context in Editor & Tabs**:
  - Added a collection badge indicator with folder icon next to the active request name in [`RequestEditor.tsx`](packages/common/src/components/RequestEditor.tsx).
  - Enhanced tab hover tooltips in [`TabBar.tsx`](packages/common/src/components/TabBar.tsx) to display the request's parent collection: `${name} (${collection.name})`.
- **In-Memory Tab Response Persistence**:
  - Maintained runtime response cache (`tabResponses: Record<string, ApiResponse>`) mapped per tab ID in `useApiStore.ts`.
  - Switching between tabs automatically restores each tab's executed response without re-sending the request.
  - Closing a tab cleans up its cached response and automatically revokes binary `blobUrl` handles.
  - Omitted `tabResponses` and `activeResponse` from `partialize` so responses remain session-only and never leak into persistent storage.
  - Supported passing historical responses directly into tabs via `openRequestInTab(request, response)` when clicking History entries in [`Sidebar.tsx`](packages/common/src/components/Sidebar.tsx).
  - Added unit test suite `test:tab-response-cache` in [`scripts/tab-response-cache.test.mjs`](scripts/tab-response-cache.test.mjs).
- **Zero-Tabs Empty State Studio**:
  - Allowed closing all open tabs via `closeTab` and `closeAllTabs`, transitioning to `tabs: []` instead of forcing a reset tab.
  - Built [`EmptyStudioView.tsx`](packages/common/src/components/EmptyStudioView.tsx) displaying a clean, branded empty state when no tabs are open with quick actions to create a new tab or jump to collections/history.
  - Added null-safe guards in [`RequestEditor.tsx`](packages/common/src/components/RequestEditor.tsx) and updated [`App.tsx`](packages/common/src/App.tsx) to switch between the active editor and the empty state.
  - Added automated tests `T-SEMI-PERSIST-6`, `T-SEMI-PERSIST-7`, and `T-SEMI-PERSIST-8` in [`scripts/tab-response-cache.test.mjs`](scripts/tab-response-cache.test.mjs).
- **Tauri Desktop Client Auto-Updater & Linux Packaging**:
  - Integrated `@tauri-apps/plugin-updater` with in-app banner notification (`DesktopUpdateBanner.tsx`), background download staging, and clean restart prompt.
  - Added automated test suite `T-UPDATER-1` through `T-UPDATER-6` in [`scripts/desktop-updater.test.mjs`](scripts/desktop-updater.test.mjs).
  - Bumped desktop app release to `v0.1.2` across `apps/desktop/package.json`, `tauri.conf.json`, and `Cargo.toml`.

### Fixed
- **Multi-Tab Request Isolation & Tab Overwrite Elimination**:
  - Resolved an issue where opening requests with identical names, methods, or URLs from different collections (e.g. `get token` from Collection A and `get token` from Collection B) reused the existing tab instead of opening a new tab.
  - Replaced ambiguous name/method/URL matching in `openRequestInTab` with strict unique ID tab matching (`targetId ? state.tabs.find(t => t.id === targetId) : undefined`).
  - Added `isTargetDifferentCollection` guard in [`SaveToCollectionModal.tsx`](packages/common/src/components/SaveToCollectionModal.tsx) to ensure saving a request to a different collection generates a new UUID, preventing cross-collection item ID collisions.
  - Added `ensureUniqueCollectionItemIds` during storage hydration in `useApiStore.ts` to automatically de-duplicate any legacy colliding item IDs across collections.
  - Added automated regression test `T-TAB-ISOLATION` in [`scripts/desktop-transport-lifecycle.test.mjs`](scripts/desktop-transport-lifecycle.test.mjs).

## [1.1.6] - 2026-10-30

### Added
- **Request Name & HTTP Method Duplicate Guard & Conflict Resolution**:
  - Implemented intra-collection duplicate detection enforcing uniqueness on `(HTTP method, request name)` (case-insensitive for both method and trimmed name).
  - Distinct HTTP methods with the same name (e.g. `POST token` and `GET token`) are allowed to coexist naturally within the same collection without prompt.
  - When saving or saving-as a request that collides with an existing request's method and name in the target collection, a conflict dialog is displayed (*"Request already exists: replace or save copy?"*).
  - Provides two distinct resolution actions:
    - **Save Copy**: Auto-generates a non-conflicting incremented copy name (e.g. `token (Copy)` or `token (Copy 2)`) using `generateCopyRequestName`, assigns a fresh UUID, and preserves the existing request intact.
    - **Replace**: In-place overwrites the existing conflicting request's payload while maintaining its ID and folder hierarchy.
    - **Back**: Returns to the modal form allowing the user to modify the name or destination.
  - Integrated duplicate collision detection in [`SaveToCollectionModal.tsx`](packages/common/src/components/SaveToCollectionModal.tsx) and [`RequestEditor.tsx`](packages/common/src/components/RequestEditor.tsx) across `packages/common` and `extension`.
  - Added automated test suite `T-SAVE-CONFLICT-DETECTION` in [`scripts/desktop-transport-lifecycle.test.mjs`](scripts/desktop-transport-lifecycle.test.mjs).
- **Multiple Online Personal Workspaces UI & Full Management**:
  - Implemented complete UI workflows for creating, renaming, and deleting multiple Online Personal Workspaces in [`ScopeSwitcher.tsx`](packages/common/src/components/ScopeSwitcher.tsx) across `@airrest/common` and the Chrome Extension.
  - Added inline workspace creation (`+ New`) with keyboard shortcuts (`Enter` to submit, `Escape` to cancel) and auto-focus input fields.
  - Added contextual actions menu per personal workspace with inline rename support and delete protection.
  - Guarded default workspaces against deletion with an explicit `Default` pill badge, while non-default personal workspaces prompt a styled confirmation modal ([`ConfirmModal.tsx`](packages/common/src/components/ConfirmModal.tsx)) before deletion.
  - Added `createCloudWorkspace`, `updateCloudWorkspace`, and `deleteCloudWorkspace` API transport methods and integrated store actions in `useApiStore.ts`.
- **Monorepo Migration & Shared Core Architecture**:
  - Re-architected the repository into a clean monorepo structure with `@airrest/common` (`packages/common/`), Chrome Extension (`extension/`), Hub Web Portal (`hub/`), and Desktop Client (`apps/desktop/`).
  - Extracted shared domain models, Zustand state store, universal UI components, cURL/Postman transformers, and runtime factory into private ESM package `@airrest/common`.
  - Added extensible `PlatformAdapter` contract decoupling UI and store layers from host platform APIs (`TestTransport`, `CloudTransport`, `ScriptExecutor`, native file system, and origin permission checks).
- **Tauri v2 Desktop Application & Sandbox Hardening (`apps/desktop/`)**:
  - Implemented standalone desktop client powered by Tauri v2 with Rust backend shell.
  - Native HTTP transport via `@tauri-apps/plugin-http` with opt-in SSL verification bypass for local testing and full custom `Cookie`, `User-Agent`, and `Host` headers.
  - Web Worker offloaded WebAssembly scripting engine (`quickjs.worker.ts` + `quickjsRunner.ts`), executing guest scripts off the main thread with 64 MiB heap and 512 KiB stack boundaries.
  - Strict boundary validation via `scriptProtocol.ts`: 256 KiB script limit, 1 MiB serialized UTF-8 input/output bounds, prototype pollution guards (`__proto__`, `constructor`, `prototype`), and captured immutable primitives.

### Fixed
- **Save As Duplicate Creation & Independence**:
  - Resolved an issue where using **Save As** to save a request into another collection triggered a `moveRequest`, removing the original request from the source collection instead of duplicating it.
  - Resolved an issue where saving a copy to the same collection overwritten the existing request due to `item.name === cleanReq.name` matching in `saveRequestToCollection`.
  - Added explicit `isSaveAs` mode to [`SaveToCollectionModal.tsx`](packages/common/src/components/SaveToCollectionModal.tsx) and [`RequestEditor.tsx`](packages/common/src/components/RequestEditor.tsx), ensuring **Save As** always generates a new UUID and preserves the original item in the source collection.
  - Removed name-based item matching in `saveRequestToCollection` across [`packages/common/src/store/useApiStore.ts`](packages/common/src/store/useApiStore.ts) and [`extension/src/store/useApiStore.ts`](extension/src/store/useApiStore.ts), allowing multiple requests with the same name to coexist safely with distinct IDs.
  - Synchronized `activeTabId` in `updateActiveRequest` when `id` changes so that the active tab points to the new duplicated request without desynchronizing editor state.
  - Added automated test suite `T-SAVE-AS-DUPLICATE` in [`scripts/desktop-transport-lifecycle.test.mjs`](scripts/desktop-transport-lifecycle.test.mjs).
- **Reader Scope Save As & Read-Only Enforcement**:
  - Fixed an issue where the **Save As** button remained visible in [`RequestEditor.tsx`](packages/common/src/components/RequestEditor.tsx) when the user had a `reader` role in project scope, causing an `insufficient permission` error upon attempting to save.
  - Guarded the **Save As** button and `handleSave` in `RequestEditor` with `canWriteScope` (`hasScopePermission(activeScope, 'collection:write')`), ensuring read-only project scopes display the locked `Read-only` badge without offering `Save As` or allowing `Ctrl+S`/`Cmd+S` saves.
  - In [`SaveToCollectionModal.tsx`](packages/common/src/components/SaveToCollectionModal.tsx), disabled collection creation and saving when the scope lacks `collection:write`, marked restricted collections as `(Read-only)` in the dropdown, and ensured saving a copy does not trigger relocation (`moveRequest`) on read-only source collections.
  - Added unit test in [`security-client.test.mjs`](scripts/security-client.test.mjs) verifying reader capability boundaries in cloud project scopes.
- **Empty Scope & Null Delta Response Resilience**:
  - Resolved a cloud sync failure where switching to an empty workspace/project scope, or logging in as a user without assigned teams or collections, caused the sync button to change permanently to **Retry** with repeating failures despite receiving HTTP 200 success from the backend.
  - Updated `fetchScopeCollections` in [`cloudApi.ts`](packages/common/src/lib/cloudApi.ts) to gracefully treat `null` or missing response payloads as empty arrays (`[]`) instead of throwing validation exceptions.
  - Hardened backend JSON serialization in [`response.go`](backend/pkg/response/response.go) using reflection to automatically normalize `nil` slices into empty slices (`[]any{}`), ensuring list endpoints consistently serialize `"data": []` rather than `"data": null`.
  - Initialized slice buffers with `make([]*Type, 0)` across all PostgreSQL repositories (`collection_repo.go`, `environment_repo.go`, `project_repo.go`, `team_repo.go`, `user_repo.go`, `workspace_repo.go`) and added fallback guards across all service list handlers.
  - Added unit test suite in [`response_test.go`](backend/pkg/response/response_test.go) verifying nil-slice array marshaling.
- **Scope Switcher Team Projects Auto-Loading**:
  - Fixed an issue in [`ScopeSwitcher.tsx`](packages/common/src/components/ScopeSwitcher.tsx) and [`useApiStore.ts`](packages/common/src/store/useApiStore.ts) where expanding a team accordion in the desktop app failed to auto-load projects from the backend.
  - Corrected `fetchScopes` to prevent un-fetched teams from polluting `scopesCache.teamProjects` with empty arrays (`[]`), ensuring un-fetched teams remain `undefined` until loaded.
  - Added robust loaded state tracking (`fetchedTeamsRef`) so that expanding a team triggers `fetchProjectsForTeam(teamId, true)` whenever its projects have not yet been populated.
  - Added auto-fetch logic when the active scope is an un-fetched project team upon opening the Scope Switcher.
  - Enhanced the team accordion UI to display a dedicated spinner while loading, an interactive "Click to load projects" fallback if unloaded, and project counts once loaded.
- **File Picker & Import Dialog Flow**:
  - Resolved an issue in [`ImportModal.tsx`](packages/common/src/components/ImportModal.tsx) where clicking the file chooser button in non-desktop environments (Chrome extension, web) failed to open the file selection dialog due to unconditional native dialog interception.
  - Guarded native dialog invocation against `adapter?.capabilities?.supportsNativeFileSystem`, falling back to standard HTML file inputs for browser and extension runtimes.
  - Added drag-and-drop support (`onDragOver`, `onDragEnter`, `onDrop`) to the Postman import dropzone.
  - Implemented DOM-based file input fallback in `chromeAdapter.openFile` and unified native/web import flows in [`EnvironmentModal.tsx`](packages/common/src/components/EnvironmentModal.tsx).

### Changed
- **Standardized Default Workspace Naming**:
  - Standardized the naming convention of default private workspaces to `Default Workspace` across all roles (including superadmin bootstrap and standard user registration in `auth_service.go`), replacing ambiguous role-based titles (`Superadmin Workspace`, `My Workspace`).
  - Added database migration `006_standardize_default_workspaces.sql` migrating existing legacy private workspace names to `Default Workspace`.
  - Updated API contract documentation in [`API_CONTRACT.md`](backend/API_CONTRACT.md) and project documentation in [`README.md`](README.md).
- **Collection Transfer Compression**:
  - Cloud collection import and sync push now gzip eligible JSON payloads, with separate encoded and decoded size budgets; identity remains available when it is the smaller valid representation.
  - Collection list, detail, and delta pull responses support negotiated gzip with bounded identity, gzip, and decoded serialization sizes.
  - Malformed gzip payloads and requests containing more than one JSON document are rejected before collection mutations; successful collection responses are parsed with a decoded-size cap.
  - Enabled gzip support in the desktop HTTP transport and added browser/client, backend, and PostgreSQL integration coverage for compressed collection transfer.

### Added
- **Multiple Online Personal Workspaces UI & Full Management**:
  - Implemented complete UI workflows for creating, renaming, and deleting multiple Online Personal Workspaces in [`ScopeSwitcher.tsx`](packages/common/src/components/ScopeSwitcher.tsx) across `@airrest/common` and the Chrome Extension.
  - Added inline workspace creation (`+ New`) with keyboard shortcuts (`Enter` to submit, `Escape` to cancel) and auto-focus input fields.
  - Added contextual actions menu per personal workspace with inline rename support and delete protection.
  - Guarded default workspaces against deletion with an explicit `Default` pill badge, while non-default personal workspaces prompt a styled confirmation modal ([`ConfirmModal.tsx`](packages/common/src/components/ConfirmModal.tsx)) before deletion.
  - Added `createCloudWorkspace`, `updateCloudWorkspace`, and `deleteCloudWorkspace` API transport methods and integrated store actions in `useApiStore.ts`.
- **Monorepo Migration & Shared Core Architecture**:
  - Re-architected the repository into a clean monorepo structure with `@airrest/common` (`packages/common/`), Chrome Extension (`extension/`), Hub Web Portal (`hub/`), and Desktop Client (`apps/desktop/`).
  - Extracted shared domain models, Zustand state store, universal UI components, cURL/Postman transformers, and runtime factory into private ESM package `@airrest/common`.
  - Added extensible `PlatformAdapter` contract decoupling UI and store layers from host platform APIs (`TestTransport`, `CloudTransport`, `ScriptExecutor`, native file system, and origin permission checks).
- **Tauri v2 Desktop Application & Sandbox Hardening (`apps/desktop/`)**:
  - Implemented standalone desktop client powered by Tauri v2 with Rust backend shell.
  - Native HTTP transport via `@tauri-apps/plugin-http` with opt-in SSL verification bypass for local testing and full custom `Cookie`, `User-Agent`, and `Host` headers.
  - Web Worker offloaded WebAssembly scripting engine (`quickjs.worker.ts` + `quickjsRunner.ts`), executing guest scripts off the main thread with 64 MiB heap and 512 KiB stack boundaries.
  - Strict boundary validation via `scriptProtocol.ts`: 256 KiB script limit, 1 MiB serialized UTF-8 input/output bounds, prototype pollution guards (`__proto__`, `constructor`, `prototype`), and captured immutable primitives.
  - Safe `console.log/info/warn/error/debug` stubs ensuring snippet compatibility without host leakage.
  - Release CSP hardening in `tauri.conf.json` (`script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob;`).
  - Native file system integration via `@tauri-apps/plugin-dialog` and `@tauri-apps/plugin-fs` with byte-for-byte binary parity and user cancellation differentiation.
  - Cloud redirect protection (`maxRedirections: 0`, `redirect: 'manual'`) preventing credential forwarding on HTTP 3xx responses.
  - State isolation through `createApiStore` store factory and `StoreContext` provider.
- **Automated Monorepo Testing & Gated Spikes**:
  - Added Gate P0.1 & P0.2 test suite (`scripts/desktop-transport-lifecycle.test.mjs`) verifying native transport, header echo, 10 MiB bounded streaming, cancellation, and runtime isolation.
  - Added Gate P0.3 test suite (`scripts/desktop-quickjs-sandbox.test.mjs`) directly importing production runner modules and testing memory bounds, prototype defense, and interruption.
  - Added `npm run test:all` consolidating 72 unit and integration tests across extension, hub, and desktop.

---

## [1.1.5] - 2026-10-28

### Changed
- **Chrome Web Store Permissions Alignment**:
  - Removed unused `storage` permission from `extension/public/manifest.json` in accordance with the Chrome Web Store minimal permissions policy (Purple Potassium review guidance).
  - All local collections, environments, tabs, and execution history continue to persist securely and durably via IndexedDB (`airrest-db`) with `unlimitedStorage` quota protection.

---

## [1.1.4] - 2026-10-27

### Added
- **Request Lifecycle Safeguards & Cancellation**:
  - Added dedicated **Scripts** tab in `ResponseViewer` that automatically activates upon pre-request script errors with clear feedback (`Pre-request Script Failed — Request not sent`), immediately halting HTTP execution.
  - Implemented request cancellation via `AbortController` and an interactive **Cancel** button in `RequestEditor` for terminating inflight requests.
  - Added 30-second execution deadlines/timeouts and streamed response body capping (rejecting payloads over 10 MiB) to prevent browser memory exhaustion.
- **Environment OCC Side-by-Side Conflict Resolution**:
  - Added interactive `EnvironmentOccModal` triggered upon HTTP 409 conflicts, displaying remote server version versus local draft side-by-side.
  - Enables users to pull remote truth or resubmit the local draft using the server's latest version.
- **Revisioned Storage Snapshots & Multi-Window Sync**:
  - Implemented `StorageSnapshotEnvelope` with monotonically increasing revisions, timestamps, writer IDs, and deletion tombstones across IndexedDB and localStorage snapshots.
  - Integrated Web Locks (`navigator.locks`) to serialize commits across concurrent extension windows.
  - Added multi-window broadcast coordination showing an in-app reload banner to refresh state rather than silently overwriting active drafts.
- **Progressive Host Permission Diagnostics & Recovery**:
  - Added origin checks (`chrome.permissions.contains`) for HTTP(S) endpoints before dispatch.
  - Displays user-initiated "Request Host Permission" prompt (`chrome.permissions.request`) and origin guidance when browser site access is restricted by the user.
- **Binary Response & Blob URL Lifecycle Management**:
  - Added `blobManager.ts` to track and safely release binary object URLs (`URL.revokeObjectURL`) upon request completion, history eviction, history deletion, and offline workspace deletion.
  - Stripped transient blob URLs from persisted history records to prevent dead reference accumulation in local storage.
- **Collection Detail Retry Mechanism**:
  - Flagged partial collection download failures with a retryable state in `useApiStore.ts`, keeping access restrictions intact and rendering an explicit retry badge in the sidebar.

### Fixed
- **Item Payload Validation on All Backend Write Paths**:
  - Centralized structural item validation (`backend/core/service/item_validation.go`) across `POST /api/v1/items`, `PUT /api/v1/items/{id}`, sync push mutations, and batch imports.
  - Strictly rejects malformed arrays, null entries, non-string keys, invalid auth types, and invalid item types with sanitized, leak-free error responses.
  - Hardened extension transformer (`cloudSyncTransformer.ts`) and key-value editors against malformed legacy cloud data.
- **Atomic Item Mutations & Parent Collection Version Invalidation**:
  - Wrapped item mutations (`CreateItem`, `UpdateItem`, `SoftDeleteItem`, `BatchReorderItems`) and parent collection version bump (`version = version + 1`, `updated_at = NOW()`) inside a single PostgreSQL database transaction.
  - Enforced top-down lock acquisition order (`collections` followed by `collection_items` in deterministic ID order) to prevent deadlocks, guaranteeing multi-client cache invalidation.
- **Active Collection Invariant & Hierarchy Cycle Prevention**:
  - Enforced active collection checks across all item creation, updates, and reordering operations.
  - Added cycle detection (`isDescendantOf`), cross-collection parent prevention, and validated that item parents must be of `type: 'folder'`.
- **Recursive Subtree Soft-Delete & Atomic Collection Deletion**:
  - Soft-deleting a folder recursively tombstones all descendant subfolders and request items within the collection in a single transaction.
  - Soft-deleting a collection atomically soft-deletes all contained items without swallowing errors.
- **OCC Server Truth Synchronization**:
  - Collection OCC conflict responses (`HTTP 409`) re-fetch and return the latest server database entity in `data`, matching `API_CONTRACT.md` specifications and allowing clients to perform clean merges.
- **Delta Move Timestamp Invalidation**:
  - Moving a collection between workspaces or projects atomically updates child items' `updated_at` timestamps, allowing destination scope incremental delta pulls (`GET /api/v1/sync/pull?since=...`) to retrieve all moved items.
- **Attachment Serialization Recovery**:
  - Persisted multipart form-data and binary file attachments now store clean metadata with a `needsReselection` flag instead of serializing empty `{}` objects.
  - Blocks dispatch if an enabled file attachment requires user reselection, preventing corrupt payload transmissions.
- **Workspace & Tab Session Ownership Isolation**:
  - Inflight requests and background cloud sync pulls carry session IDs and scope checks; results returning after a workspace switch or logout are safely discarded to prevent cross-scope data contamination.
- **API Contract & Collection Parity**:
  - Synchronized `backend/openapi.yaml`, `backend/openapi.json`, `backend/API_CONTRACT.md`, and `backend/airrest_api_collection.json` with 100% schema and type parity.

---

## [1.1.3] - 2026-10-26

### Added
- **Seamless Password Change Re-authentication**:
  - Updated `ChangePasswordModal` to consume newly issued session tokens (`token`, `refresh_token`, `expires_at`) from `changeUserPassword`, immediately updating `cloudConfig` to keep the active session valid without abrupt logouts.
  - Added user-facing guidance clarifying that changing passwords signs out other active devices.
- **Global Authentication Invalidation & Re-login Event Handling**:
  - Added `airrest:auth-required` custom window event dispatching in `registerAuthEvictedCallback` upon session revocation or token eviction.
  - Wired `UserMenu` to listen for `airrest:auth-required` to prompt the login modal cleanly and dismiss any open credential modals.
  - Hardened background token refresh listener (`registerTokenRefreshCallback`) to prevent token overwrite race conditions by validating `previousRefreshToken`.
- **Granular Collection Move Permission Verification**:
  - Aligned `MoveCollectionModal` target project capability checks to strictly evaluate `collection:move` rather than `collection:write`, ensuring full parity with backend RBAC security enforcement.
- **Client-Side Payload Limits & Import Safeguards**:
  - Added hard client-side request body threshold check (4 MiB) in `fetchWithAuth` to proactively protect against gateway payload overflows (`HTTP 413 Payload Too Large`).
  - Added structural validation in `batchImportToScope`: maximum 100 collections per import, maximum 5,000 collection items, and maximum 32 folder nesting depth.
  - Implemented sequential collection-by-collection cloud import in `importLocalCollectionsToCloud` with real-time progress indicators (`Importing collection X of Y...`) and partial-failure recovery.
- **Hub Multi-Select Batch Member Addition & Assignment**:
  - Added multi-select checkbox workflows with live search, select-all/deselect-all, and chips management in AirREST Hub for adding team members and assigning project members.
  - Enhanced backend `ListProjectMembers` to automatically include parent team superadministrators as permanent project admins, with dedicated UI badges.

---

## [1.1.2] - 2026-10-25

### Added
- **RBAC Authority & Scope Enforcement in Chrome Extension**:
  - Implemented client-side authority verification using scope rank hierarchy (`Superadmin`/`Admin` [Rank 4] > `Maintainer` [Rank 3] > `Contributor` [Rank 2] > `Reader` [Rank 1]).
  - Read-only protection for `reader` role in Project scope: suppresses collection/environment creation and import actions.
  - Granular collection `minRole` compliance checking across optimistic store actions and UI components.
  - Added dedicated read-only indicator badge and lock icons in `RequestEditor`, `Sidebar`, and collection headers.
  - In `RequestEditor`, replaced the direct *Save* action with a **Read-only** indicator when the active request belongs to a read-only collection, while keeping **Save As** active so users can save a copy to personal or offline workspaces.
  - In `Sidebar`, disabled drag-and-drop reordering, inline renaming, and destructive actions (delete/move) for read-only collections and items.
  - In `MoveCollectionModal` and `MoveRequestModal`, blocked moving items out of or into read-only scopes/collections with informative alert banners.
- **Progressive Capability-Based Permissions (Jalur A)**:
  - Transitioned client authorization from rigid integer rank comparisons to a granular capability permission model (`permissions: string[]`).
  - Backend computes and serializes permissions (`collection:read`, `collection:write`, `collection:delete`, `collection:move`, `env:read`, `env:write`, `env:delete`, `*`) on `Project` and `ProjectMember` objects without modifying the PostgreSQL database schema.
  - Added declarative `hasScopePermission(scope, permission, workspaceMode, userRole)` helper in the Extension with seamless fallback to `DEFAULT_ROLE_PERMISSIONS` and offline scope bypass.
  - Synchronized `backend/openapi.yaml`, `backend/openapi.json`, and `backend/API_CONTRACT.md` documentation.

### Fixed
- **Value Checking & Crash Prevention**:
  - **JWT Base64url Padding**: Added automatic base64 padding (`base64.length % 4`) in `jwt.ts` before decoding with `atob()`, preventing `DOMException` failures on unpadded base64url JWTs (~50% of tokens).
  - **Form-Data File Deserialization**: Added `instanceof Blob` validation in `fetcher.ts` before calling `formData.append()`, preventing fatal crashes on deserialized empty `{}` file attachments from history or IndexedDB.
  - **Unicode Basic Auth**: Wrapped Basic Auth `btoa` encoding in UTF-8 escaping in `fetcher.ts` to prevent crashes on non-ASCII username/password credentials.
  - **Gateway HTML Error Handling**: Implemented safe JSON parsing fallback (`safeJson`) across all endpoints in `cloudApi.ts`, preventing unhandled `SyntaxError` crashes when reverse proxies or gateways return HTML error pages (502 Bad Gateway / 503 / 504).
  - **Sandbox Prototype Pollution Guard**: Hardened sandbox script execution in `sandbox.html` against prototype pollution on `pm.environment.set` and `pm.variables.set` (`__proto__`, `prototype`, `constructor`), and guarded message `targetOrigin`.
  - **Safe URL & Parameter Extraction**: Guarded `indexOf` and `substring` in `urlParams.ts`, and protected `new URL(url).pathname` in `ResponseViewer.tsx` from crashing on parameterized or malformed sample URLs.
  - **Formatter & Postman Value Guards**: Added string type guards prior to `.trim()` across XML, JSON, and GraphQL formatters in `formatters.ts`, and sanitized key/value pairs in `postman.ts`.
  - **Request Diff & Tree Helper Null Safety**: Added guards against undefined collection items in `requestDiff.ts` and `treeHelper.ts` to ensure render stability during rapid tab switching.
  - **VariableInput Safe Value**: Handled undefined/null values in `VariableInput.tsx` to prevent `Cannot read properties of undefined (reading 'length')`.
  - **Service Worker Messaging Resilience**: Corrected asynchronous message response handling in `service-worker.js` and wrapped window/tab update handlers in `try/catch`.
- **Extension Code Audit & Authority Hardening**:
  - **Authority Signature Synchronization**: Unified all `canModifyCollection` calls across `useApiStore.ts`, `RequestEditor.tsx`, `MoveRequestModal.tsx`, `MoveCollectionModal.tsx`, and `SaveToCollectionModal.tsx` to pass the full authority context (`activeScope`, `workspaceMode`, `userRole`), ensuring granular capability checks (`collection:write`) are always enforced.
  - **Environment Modification Safeguards**: Added mandatory `env:write` permission checks before optimistic mutations in `addEnvironmentVariable`, `updateEnvironmentVariable`, `removeEnvironmentVariable`, `addEnvironment`, and `replaceEnvironment` to prevent 403 desyncs.
  - **Import & Conflict Authority Enforcement**: Enforced `collection:write` and `env:write` capability checks in `ImportModal.tsx`, `importEnvironmentFromJson`, `importAnyPostmanJson`, and `importCollectionFromJson` before importing, cloning as copy, or replacing existing collections/environments.
  - **Collection Move to Offline Guard**: Protected `moveCollection` when moving out of a cloud project into an offline workspace by requiring `collection:move` and syncing deletion to the cloud project.
  - **Fetcher & cURL Null Safety**: Guarded `params`, `headers`, `auth`, and `url` against undefined or null properties in `prepareRequest`, `executeApiRequest`, and `generateCurlCommand`.
  - **React Crash Prevention**: Added null-safe fallbacks for `currentTab.params`, `currentTab.headers`, `currentTab.auth`, and `currentTab.bodyUrlEncoded` in `RequestEditor.tsx`, `ResponseViewer.tsx` (headers mapping), `VariableInput.tsx` (env variables loop), `KeyValueEditor.tsx` (items loop), and `postman.ts` (collection items and env values export).
  - **Sandbox Timeout & Document Guard**: Added document availability check and an interval timeout limit to `getSandboxIframe()` in `scriptRunner.ts` to prevent infinite background loops.
- **Second Audit Pass Hardening & Error Boundary**:
  - **Global & Panel-Level React Error Boundaries**: Added dedicated [`ErrorBoundary.tsx`](extension/src/components/ErrorBoundary.tsx) component with dark-mode styling, error isolation, "Try Again" state reset, "Reload AirREST" action, and collapsible technical call stack traces. Wrapped `Header`, `Sidebar`, and the studio panel in [`App.tsx`](extension/src/App.tsx) to prevent single-component errors from bricking the extension.
  - **Sidebar Search Crash Elimination**: Guarded `item.name`, `item.request?.url`, and `item.request?.method` in `filterCollectionItems` and `filteredHistory` in [`Sidebar.tsx`](extension/src/components/Sidebar.tsx). Replaced unhandled `col.items.length` and recursive traversal iterations with null-safe array fallbacks `(col.items || [])`.
  - **ScopeSwitcher Search Robustness**: Added string fallbacks for `w.name`, `p.name`, `team.name`, and `proj.name` in [`ScopeSwitcher.tsx`](extension/src/components/ScopeSwitcher.tsx) to prevent crash hazards during scope filtering.
  - **100% Dynamic Capability Permissions Transition**: Fully eliminated static integer `userRank` and `ROLE_RANK` lookups across all extension components and Zustand store mutations (`useApiStore.ts`, `Sidebar.tsx`, `RequestEditor.tsx`, `EnvironmentModal.tsx`, `MoveRequestModal.tsx`, `MoveCollectionModal.tsx`, `SaveToCollectionModal.tsx`, `ImportModal.tsx`, `Header.tsx`). Replaced with purely capability-driven helpers [`canModifyCollection`](extension/src/lib/jwt.ts#L137-L184) and [`canModifyEnvironment`](extension/src/lib/jwt.ts#L186-L213) that evaluate `collection:write`, `env:write`, `collection:delete`, and `*` dynamically against active scope capabilities.
  - **Profile & Modal Value Hardening**: Guarded against double-space name parsing in [`UserMenu.tsx`](extension/src/components/UserMenu.tsx) avatar fallback and null-guarded incoming environment comparisons in [`EnvironmentModal.tsx`](extension/src/components/EnvironmentModal.tsx).

---

## [1.1.1] - 2026-10-22

### Added
- **Superadmin User Deprovisioning & Deletion**:
  - Added `DELETE /api/v1/admin/users/{userId}` backend endpoint with `RequireSuperadmin` authorization.
  - Implemented safe atomic database transaction in PostgreSQL: reassigns created teams, projects, and collections to the executing superadmin, clears last modified metadata, and cascades removal of private workspaces and team/project memberships.
  - Added guardrails preventing self-deletion and preventing deletion of the last superadmin on the platform.
  - Added **Delete User** action button and interactive confirmation modal in AirREST Hub's Superadmin Console (`SuperadminView.tsx`).
- **Resilient Client Auth Eviction & Auto-Recovery**:
  - Implemented client-side auth eviction callbacks (`registerAuthEvictedCallback` in Extension, `registerHubAuthEvicted` in Hub).
  - When an account is deleted or refresh token is rejected with HTTP 401/403, the client automatically evicts stale credentials, safely switches to the local offline workspace, and displays an informative notification.
  - Network-resilience guard: Transient network disconnects, offline state, or 5xx server errors do NOT evict user sessions, allowing automatic sync retry once reconnected.
- **User Profile Menu & In-App Change Password**:
  - Added interactive user menu in the top navigation bar. When unauthenticated, it persistently displays a **Sign In** action to open cloud login; when authenticated, it displays the user profile avatar, name, email, and role badge.
  - Added **Change Password** modal (`ChangePasswordModal.tsx`) communicating with `PUT /api/v1/auth/password` with validation (minimum 8 characters, password matching, and current password verification).
  - Added **Sign Out** action with confirmation dialog to safely disconnect credentials and clear cached cloud session data.
- **Collection, Folder & Request In-Place Renaming & 3-Dots Menu**:
  - Replaced crowded collection action buttons with a consolidated 3-dots (`MoreVertical`) options menu.
  - Added in-place inline renaming for collections, folders, and requests in the sidebar with keyboard shortcuts (`Enter` to save, `Escape` to cancel) and confirmation buttons.
  - Added double-click shortcut directly on collection, folder, and request labels to quickly initiate renaming.
  - Automatically synchronizes tab headers and open request titles when renamed from the sidebar.

### Changed
- **UI Customization & Component Polish**:
  - Refined dropdown menus, header actions, and trigger buttons across ScopeSwitcher, Workspace Switcher, and Sidebar navigation.
  - Improved button padding, hover states, border accents, and active scope indicators for a cleaner, modern aesthetic.
- **Serverless Cloud Sync Payload Optimization**:
  - Transitioned cloud pull synchronization to lightweight collection metadata listing followed by 1-by-1 collection detail fetching (`fetchScopeCollections` + `fetchCollectionById`).
  - Completely prevents Vercel serverless `FUNCTION_RESPONSE_PAYLOAD_TOO_LARGE` (4.5 MB response payload limit) errors for workspaces with extensive request trees.

---

## [1.1.0] - 2026-10-21

### Added
- **Request Relocation (Move Request Modal)**:
  - Added an interactive modal (`MoveRequestModal`) to relocate individual requests across collections and nested subfolders.
  - Quick-action move icon on request item hover in the sidebar tree.
  - Current location badge and hierarchical folder breadcrumbs to simplify target selection.
  - Smart re-saving in `SaveToCollectionModal`: updating an already-saved request to a new location moves the item instead of creating duplicate records.
- **Drag-and-Drop Sidebar Tree Reordering**:
  - Reorder requests and nested folders within any collection using native HTML5 Drag and Drop.
  - Sibling positioning indicators (`before` and `after`) with active blue indicator lines.
  - Folder nesting indicator (`inside`) with distinct hover highlights and an empty-folder drop target.
  - **Cross-Collection Boundary Guard**: Dragging across collection boundaries displays a `not-allowed` cursor and prevents accidental drops.
  - **Circular Hierarchy Guard**: Prevents moving a parent folder into itself or any of its descendants with immediate `not-allowed` feedback.
- **Database Concurrency Resilience**:
  - Top-down transaction lock acquisition (`collections` $\rightarrow$ `collection_items`) in PostgreSQL `BatchReorderItems` to prevent deadlock conflicts.
  - Deterministic item ID sorting prior to batch execution to ensure uniform row-lock acquisition.
  - Automatic transaction retry up to 3 times with exponential backoff for transient deadlock/serialization errors (`SQLSTATE 40P01` / `40001`).
- **Client Auto-Recovery & Concurrency Resilience**:
  - Automatic single-retry mechanism in frontend for transient cloud reorder sync failures.
  - Self-clearing error banner upon subsequent successful synchronization operations.
  - **Environment OCC Sync Resilience**: Implemented version tracking (`version`) on frontend `Environment` models and added 300ms debouncing for variable edits to eliminate false self-conflicts during repeated edits.
  - Automatic recovery and single-retry with latest remote version upon receiving HTTP 409 Conflict.
  - Added backend fallback in `EnvironmentService.Update` defaulting `base_version` to `existing.Version` when omitted or non-positive.

### Changed
- **Smart Workspace Caching**:
  - Extended workspace scopes and project list cache TTL from 1 hour to 12 hours (`SCOPE_CACHE_TTL_MS` & `SCOPES_LIST_CACHE_TTL_MS`), optimizing background network traffic for daily fetch schedules.
  - Preserved instant manual refresh via the Scope Switcher "Sync Now" button.

---

## [1.0.0] - 2026-10-21

### Added
- **Multi-Offline Workspaces**:
  - Isolated offline workspaces with dedicated tabs, collections, environments, and histories.
  - Workspace management modal with search, creation, editing, cloning/duplication, and deletion.
- **Postman Compatibility**:
  - Full import and export compatibility with Postman Collection format v2.1.0 and Environment JSON files.
- **Dual Architecture Editions**:
  - **Full Edition**: Dual-mode supporting both offline storage and self-hosted cloud synchronization (Go backend & AirREST Hub).
  - **Offline Edition**: 100% air-gapped, local-only edition featuring emerald branding and zero network calls to external cloud backends.
- **In-Browser HTTP Engine**:
  - Direct request dispatching without CORS restrictions via Chrome Extension permissions.
  - Full HTTP method support: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`.
  - Body support: JSON (with format & syntax validation), GraphQL (queries & variables), XML, URL-encoded, Form-Data (file attachments), and raw binary.
  - URL parameter and header tables with dynamic variable interpolation (`{{variable}}`, `{{$guid}}`, `{{$timestamp}}`).
- **Sandboxed Test & Pre-Request Scripting**:
  - Isolated script execution in an iframe sandbox with Postman-compatible `pm.*` API assertions (`pm.test`, `pm.expect`, `pm.environment`, `pm.variables`).
- **Cloud Synchronization & Team Workspaces**:
  - Team projects with Role-Based Access Control (`Admin`, `Maintainer`, `Contributor`, `Reader`).
  - Optimistic Concurrency Control (OCC) with version-checked updates.
  - Rolling 30-day refresh tokens for persistent authenticated sessions.

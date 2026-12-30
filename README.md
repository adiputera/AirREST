<p align="center">
  <img src="assets/branding/logo.png" alt="AirREST Logo" width="280" />
</p>

# AirREST

> A fast, lightweight, and modern API testing studio packaged as a **Google Chrome Extension (Manifest V3)**, **Desktop Application (macOS, Windows, Linux)**, **Android App**, and standalone web client with optional cloud team synchronization. Built with **React 19**, **Vite**, **Tailwind CSS v4**, **Tauri v2**, **Zustand**, and a **Go + PostgreSQL** backend.

[![GitHub Repository](https://img.shields.io/badge/GitHub-adiputera%2FAirREST-181717?logo=github)](https://github.com/adiputera/AirREST)
[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install-4285F4?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/airrest-rest-client/kpajbolnoepgalhoinilfdfpcmgbdlld)
[![Version](https://img.shields.io/badge/Version-1.31.0-blue.svg)](CHANGELOG.md)
[![Manifest V3](https://img.shields.io/badge/Chrome%20Extension-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8D8?logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-38B2AC?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Go](https://img.shields.io/badge/Go-1.27-00ADD8?logo=go&logoColor=white)](https://go.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981.svg)](LICENSE)

---

## 🌟 Overview

AirREST is a complete API testing studio that runs directly inside Google Chrome as a Manifest V3 extension, as cross-platform native applications on Desktop (macOS, Windows, Linux) and Android via Tauri v2, accompanied by a dedicated team portal (AirREST Hub) and Go synchronization backend. It allows dispatching direct HTTP and HTTPS requests from the browser without CORS restrictions, managing nested collections, sharing environments, and collaborating across teams with role-based access control.

### Core Highlights
- ⚡ **Direct In-Browser Dispatching**: Chrome host permissions enable unrestricted HTTP and HTTPS requests directly from the client without CORS or mixed-content limitations.
- 📱 **Cross-Platform Native Studio**: Native client apps for macOS, Windows, Linux, and Android with local storage, isolated QuickJS runtime, and in-app desktop auto-updater.
- 💾 **Dual Storage Modes**: Works in 100% Offline Mode with local storage, or connects to Cloud Sync Mode for multi-device backup and team collaboration.
- 🗂️ **Multi Workspaces & Cloud Scopes**: Create, rename, clone, and switch between multiple isolated Offline Workspaces as well as multiple Online Personal Workspaces and Team Projects with per-scope tab/history isolation.
- 📁 **Postman v2.1 Native Compatibility**: Full import and export support for Postman Collections and Environments with duplicate resolution and diff inspector.
- 🔐 **Local Transport & Cookie Controls**: Desktop Settings modal for domain-scoped **mTLS Client Certificates** (local PEM files) and **Custom HTTP/HTTPS Proxy** (with `NO_PROXY` bypass and OS Keyring password storage), plus a cross-platform interactive **Cookie Manager** (`chrome.cookies` in Extension, RFC 6265 local jar on Desktop/Web).
- 📜 **Sandboxed Scripting Engine**: Pre-request automation and post-response test scripting (`pm.*` & legacy `postman.*`) running inside an isolated sandbox with automated token chaining.
- 🏢 **AirREST Hub**: Dedicated web portal for managing teams, project permissions, and user administration.

---

## ✨ Features

### 1. 📑 Request Builder & Multi-Tab Workspace
- **Multi-Tab Interface & Overflow Navigation**: Open and manage concurrent request tabs with color-coded HTTP method badges. When tabs overflow the strip, smooth horizontal scrolling with interactive left/right overflow count controls keeps the active tab reachable, while the `+` button adapts dynamically (adjacent to the rightmost tab, pinned right on overflow, or left-aligned when empty).
- **Tab Management**: Context menu with options for New Request Tab, Duplicate Tab, Close Tab, Close Other Tabs, Close Tabs to the Right, and Close All Tabs, plus middle-click closing.
- **HTTP Methods**: Full support for `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, and `OPTIONS`.
- **Bidirectional URL, Query & Path Variable Sync**: Editing query parameters in the URL input updates the key-value table automatically, and edits within the table update the URL query string in real time. Supports multi-value keys, templated variables (`{{var}}`), parameter toggling, 1-click **Bulk Edit** (`key: value` with `//` comment-disabled lines) for both **Query Params** and **Headers**, and URL **Path Variables** (`:param` segments) with variable interpolation.
- **Per-Request Section Memory & Network Settings**: Remembers the last active configuration tab (`Overview`, `Params`, `Headers`, `Auth`, `Body`, `Pre-request`, `Tests`, `Settings`) for each open request during the session, including after `Save As`. The per-request **Settings** tab and global **Settings → Request Defaults** tab provide Single-Request controls (`Per-Request > Global Default > Built-in Default`) for custom request timeouts (`0` for no timeout up to `600,000` ms, defaulting to `300,000` ms) across all platforms, Desktop-only **Follow Redirects** (`Inherit` / `On` / `Off`, with a Browser Extension notice preserving synced values), and strictly device-local Desktop **Ignore SSL Certificate Errors** toggling (never synced to Cloud or exported), while Runner Network Settings remain authoritative during batch runs.
- **Unsaved Modifications Tracker & Safe Close**: Visual indicator dot (`●`) marks tabs with unsaved edits. Closing a dirty tab—individually or via **Close Other Tabs**, **Close Tabs to the Right**, or **Close All Tabs**—closes clean tabs immediately and prompts sequentially (`1 of N`) with an interactive confirmation dialog (**Save**, **Close Tab** to discard, **Discard All** when multiple unsaved tabs remain, or **Cancel**) for each modified tab to prevent accidental data loss. Pressing <kbd>Ctrl + S</kbd> / <kbd>Cmd + S</kbd> saves updates directly into the source collection item.
- **Per-Tab Undo & Redo History**: Revert accidental edits or mispasted request bodies at any time with <kbd>Ctrl + Z</kbd> / <kbd>Cmd + Z</kbd> (Undo) and <kbd>Ctrl + Y</kbd> / <kbd>Cmd + Shift + Z</kbd> (Redo), or via the compact mobile-friendly Undo button in the top-right action bar. In-memory per-tab history tracks up to 50 snapshots across body edits, parameters, headers, and configurations.
- **Request Safety & Cancellation**: Inflight requests can be cancelled on demand via the **Cancel** button using native `AbortController`. Built-in 5-minute (300-second) execution deadlines and a 10 MiB streamed response body limit protect against memory overflow and hung connections.
- **Keyboard Shortcuts**: Quick dispatch with <kbd>Ctrl + Enter</kbd> / <kbd>Cmd + Enter</kbd>, quick save with <kbd>Ctrl + S</kbd> / <kbd>Cmd + S</kbd>, instant undo/redo with <kbd>Ctrl + Z</kbd> / <kbd>Cmd + Z</kbd>, and close active request tab (including the last open tab, with unsaved-changes confirmation) via <kbd>Alt + W</kbd> / <kbd>Option + W</kbd> across all platforms or <kbd>Ctrl + W</kbd> / <kbd>Cmd + W</kbd> on Desktop.
- **Studio Request vs Response Split-Pane Resizer & Persistence**:
  - Horizontal drag-to-resize divider separating the entire Request panel (Params, Headers, Auth, Body, Scripts) from the Response panel on desktop screens.
  - Independent scrolling: Request configuration scrolls inside the upper pane without pushing the Response header off the screen.
  - Safe fluid clamping: Bounded safely between `150px` (minimum Request height) and leaving at least `140px` for the Response panel.
  - Automatic persistence to `localStorage` under `airrest:request_pane_height`.
  - Double-click reset to restore a balanced view, with full keyboard accessibility (<kbd>ArrowUp</kbd> / <kbd>ArrowDown</kbd> / <kbd>Home</kbd> / <kbd>Enter</kbd>).
  - **Adaptive Section Collapse**: Collapsing the request configuration section immediately shrinks the top pane to `auto` and elevates the Response panel to fill all remaining viewport height with zero dead space. Expanding instantly restores the saved split-pane height.

### 2. 📝 Flexible Request Body Formats
- **Visual Payload Builder (`JSON` & `XML`)**: Form-based tree builder with type safety (`string`, `number`, `boolean`, `date` with ISO-8601/Unix formats, `list`, `object`, `null`), flexible Root (`Object` vs `List`), recursive nested objects and lists, XML attribute toggling (`[Attr]`), auto-escape for XML entities, theme-aware grayed-out (`//`) visual state for commented-out/disabled JSON fields across Light and Dark modes, and a mobile-friendly 3-way segmented control (`[ 📝 Builder ]` <-> `[ 👁️ Result Preview ]` <-> `[ 💻 Raw ]`) with seamless two-way reverse parsing from raw JSONC/XML payloads.
- **CodeMirror 6 Code Editor & Folding**: Mode Raw in Request Body and Response Viewer features **line numbers (1, 2, 3...)**, interactive **code folding (`(-)` / `(+)`)** for objects and arrays/lists, and 1-click **Collapse All** / **Expand All** actions without corrupting raw payload data.
- **JSON & JSONC Comments**: Code editor with <kbd>Ctrl + /</kbd> / <kbd>Cmd + /</kbd> line-comment toggling, 1-click **Beautify JSON** formatting (preserving comments, templates, and string contents), relaxed syntax auto-recovery, debounced 500ms real-time validation, and **Tab / Shift+Tab keyboard indentation** support (2-space indents, multi-line block indent/outdent, and native Undo/Redo preservation). Single-line (`//`) and block (`/* */`) comments plus resulting trailing commas are automatically stripped from outbound HTTP requests, GraphQL variables, `Result Preview`, and exported cURL commands while remaining intact in the Raw editor and synced as disabled grayed-out nodes in the Visual Payload Builder.
- **GraphQL (`bodyType = 'graphql'`)**: Split-pane interface for GraphQL Query/Mutation and JSON Variables, complete with **Prettify Query** and **Beautify Variables** actions, plus Tab indentation support. Sets `Content-Type: application/json` and `POST` method automatically.
- **XML (`bodyType = 'xml'`)**: Dedicated editor with 1-click **Beautify XML** formatting and Tab indentation.
- **Raw Payloads**: Text, JSON, XML, or HTML editing with automatic `Content-Type` header handling and Tab indentation.
- **URL-Encoded Form Data (`x-www-form-urlencoded`)**: Interactive key-value table and a 1-click **Bulk Edit Mode** (`key: value` or `key=value`) with automatic encoding.
- **Multipart Form-Data (`multipart/form-data`)**: Key-value form supporting text fields, file attachments, and optional per-field `Content-Type` overrides (e.g., `application/json` parts alongside binary uploads) with boundary negotiation and `;type=` cURL round-trip support.
- **Binary Upload (`bodyType = 'binary'`)**: Drag-and-drop dropzone for raw files (images, PDFs, archives, firmware) displaying file name, size, and MIME type.

### 3. 📁 Postman v2.1 Collection Support & Management
- **Full Schema Interoperability**: Imports and exports collections following the Postman Collection v2.1.0 schema, alongside **Swagger 2.0 / OpenAPI 3.0 & 3.1** (`.json`, `.yaml`, `.yml`) import support, VS Code REST Client & JetBrains HTTP Client **`.http` / `.rest`** files, and **`http-client.env.json` / `.private.env.json`** environments.
- **Swagger 2.0 & OpenAPI 3.x Import**: Import Swagger 2.0 and OpenAPI 3.0 / 3.1 specs (JSON or YAML) via file picker, drag-and-drop, or paste—automatically creating `{{baseUrl}}` collection variables, tag-based folders, `:pathVar` parameters, required/optional query and header rows, authorization mappings, `[Deprecated]` markers, schema-synthesized request body samples (preferring explicit examples), explicit-only response Saved Examples, and opt-in per-server environments for multi-server specs.
- **Unified Export Modal & `.http` Quick Copy (`ExportModal.tsx`, `RequestEditor.tsx`)**: Export any **Collection** (`Postman v2.1 .json` or `.http` / `.rest`), **Folder** (`.http` / `.rest`), **Request** (`.http` / `.rest`), or **Environment** (`Postman Environment .json` or `http-client.env.json` single/all) with live preview, clipboard copy, and native/browser file save—strictly writing `Initial Value`s only and never leaking local `Current Value` secrets—plus a 1-click **`.http`** copy button beside **`cURL`** in the Request toolbar.
- **Hierarchy Preservation**: Retains nested folders, headers, query parameters, authorization settings, request payloads, and pre-request/test scripts.
- **Flexible Import Methods**: Import files via drag-and-drop or direct JSON text paste.
- **Duplicate Name Resolution**: Detects matching collection names during import and offers **Import as Copy** (with new UUIDs) or **Replace** (updates existing items in place).
- **Difference Inspector**: Visual breakdown highlighting added, modified, or removed endpoints prior to replacing.
- **Clean Export**: Decomposes URLs into canonical Postman v2.1 components (`protocol`, `host`, `port`, `path`) and filters blank placeholder rows for clean compatibility with Postman desktop and web clients.
- **Postman-Compatible Saved Examples (`item.response[]`)**: Save eligible JSON, XML, XHTML, and HTML HTTP responses as named examples (up to 150 characters, 512 KiB per example, 50 examples / 2 MiB per request) with immutable `originalRequest` snapshots preserving `{{variables}}`, stripping JSON/JSONC comments, and capturing auto-derived `Content-Type` and Auth headers. Expand examples directly beneath request items in the sidebar, open them in dedicated session-only tabs in `TabBar`, and inspect/rename/delete them in the read-only `<SavedExampleViewer />` (featuring unified full-height `Body` and `Headers` subtabs for both `Example Response` and `Request Snapshot` with syntax highlighting, `Pretty`/`Raw`, and code folding, rendering HTML strictly as source code in `CodeEditor` without iframe/script execution, even with 0 open request tabs), round-trip cleanly during Postman v2.0/v2.1 import and export, and sync lazily in Cloud mode via paginated hydration, atomic collection replace (`POST /api/v1/collections/{id}/replace`), and idempotent per-operation OCC updates (`PATCH /api/v1/items/{id}/examples`).
- **Multi-Level Overview Tabs, Audit Metadata & Markdown Descriptions**:
  - **Collection & Folder Tabs (`ContainerTabView.tsx`)**: Clicking any Collection or Folder row in the Sidebar opens a dedicated session-only tab in `TabBar` (auto-expanding the node if collapsed, while clicking the chevron independently toggles expand/collapse). Each tab features clickable ancestor breadcrumbs, inline renaming, child counts, and two inner tabs: **`Overview`** (default active, displaying `OverviewMetadataCard` with `Created`, `Last modified`, `Version`, and `Min Role / Scope` above `MarkdownDescriptionPanel`) and **`Requests`** (hierarchical child tree with search/filter, description snippets, one-click navigation, and quick `+ Add Request` / `+ Add Folder` actions).
  - **Request `Overview` Inner Tab**: Adds an `Overview` tab at the leftmost position of `RequestEditor` (`Overview | Params | Headers | Auth | Body | Pre-request | Tests / Post-response | Settings`) while keeping **`Params`** as the default active tab, displaying clickable Collection/Folder breadcrumbs, `OverviewMetadataCard` (`Created` & `Last modified` timestamps + cloud actor `Name [email]` or `Name [email] (inactive)`, `Version`, and inherited `Min Role / Scope`), and Markdown documentation wired directly into Request dirty tracking, `Ctrl+S`, and Undo/Redo.
  - **XSS-Safe Markdown Editor & Formatting Toolbar (`markdownRenderer.ts`, `markdownToolbar.ts`, `SafeMarkdown.tsx`, `MarkdownDescriptionPanel.tsx`)**: Zero-dependency pure React AST GFM renderer (headings, bold/italic/strikethrough, lists/task lists, tables, blockquotes, fenced code blocks with copy button, and strictly allowlisted `http:`/`https:`/`mailto:` links; zero `dangerouslySetInnerHTML`, zero raw HTML or external `<img>` rendering) paired with a Preview/Edit formatting toolbar (`H1`–`H3`, Bold/Italic/Strike, Code/Code Block, Safe Link popover, Lists, Quote, Table, HR, and keyboard shortcuts), explicit Save/Cancel with unsaved tab-close guards on Collections/Folders, Postman v2.1 round-trip import/export, PostgreSQL `collection_items.description` cloud sync (`012_add_item_description.sql`), and strict backend/client XSS & dangerous-HTML rejection (`HTTP 400`).
- **Collection Relocation (Move Collection)**: Move collections seamlessly across scopes:
  - Between different **Offline Workspaces**.
  - Between an **Offline Workspace** and a **Cloud Project** (Personal or Team).
  - Across different **Cloud Projects** or **Teams**.
- **Request & Folder Relocation (Move Request / Move Folder)**: Move individual requests or entire folders (with all nested subfolders and requests) across folders or different collections within the active scope:
  - Move between nested subfolders within the same collection or across collections to the root or any target subfolder.
  - Interactive **Move Request** and **Move Folder** modals with current location breadcrumbs, hierarchical folder selectors, and circular-nesting prevention (`isDescendantOf`).
  - **Atomic Cloud Item Move**: In Cloud mode, cross-collection and folder moves dispatch `POST /api/v1/items/{id}/move` atomically while preserving item IDs, open tabs, unsaved edits, responses, and undo history.
- **Collection, Folder & Request Duplication (`Duplicate Collection` / `Duplicate Folder` / `Duplicate Request`)**: Duplicate entire collections, folders with nested descendants, or individual requests with fresh IDs and repeatable copies:
  - Target any existing writable collection's root or any subfolder in the active workspace (including self/descendant snapshots without recursion bugs), or create a new target collection inline directly from the **Duplicate Folder / Duplicate Request** modal.
  - Scope destinations for **Duplicate Collection**: Offline -> Offline workspace, Offline -> Personal/Team Cloud project (with local attachment sanitization), Personal Cloud -> Personal/Team Cloud project, and Project Cloud -> Project Cloud (same or cross-team when authorized), automatically clamping `minRole` if the user's target project role is lower.
  - Requires write permissions on both source and target collections, validates 150-character Unicode rune limits and 32-level nesting depth, and uses idempotent Cloud duplicate endpoints (`POST /api/v1/collections/{id}/duplicate`, `POST /api/v1/collections/import-duplicate`, `POST /api/v1/items/{id}/duplicate`).
- **Request Saving, Save As & Duplicate Conflict Guard**:
  - **Save & Save As**: Save requests directly or create standalone duplicates across collections or within the same collection using **Save As**, preserving original requests in source collections.
  - **HTTP Method & Name Collision Guard**: Allows distinct HTTP methods with the same name (e.g. `POST token` and `GET token`) to coexist in the same collection without prompt, while guarding against identical method+name collisions (e.g. `POST token` and `POST token`).
  - **Interactive Conflict Dialog**: When a collision is detected, prompts the user with *"Request already exists, replace or save copy?"* with actions for **Save Copy** (generates incremented copy name such as `token (Copy)` with a new UUID) or **Replace** (overwrites the existing request in-place while keeping its ID and folder location).
- **Drag-and-Drop Tree Reordering**: Organize requests and nested folders seamlessly within any collection:
  - Drag items up or down to reorder siblings with dynamic blue drop line indicators (`before` / `after`).
  - Drop requests or folders directly into a target folder with folder highlighting (`inside`).
  - **Cross-Collection Safety Guard**: Hovering over a different collection displays a `not-allowed` pointer and disables dropping to prevent unintended cross-collection movements (use Move Request modal instead).
  - **Circular Dependency Guard**: Dropping a folder into itself or any of its nested children is strictly blocked with a `not-allowed` pointer.
  - Automatic synchronization: Updates positions in local storage and dispatches batch reordering (`PUT /api/v1/collections/{id}/reorder`) in Cloud mode.
- **Auto-Sync on Import & Proactive Retry**: Importing collections in Cloud mode automatically syncs all endpoints and folders directly to the backend. Import modals stay open on timeout/network failures to preserve draft data, while un-synced collections display a pending badge (`_syncStatus: 'pending'`) in the sidebar with a 1-click retry trigger.
- **Unified Collection & Request Search**: Real-time multi-token search across collections, folders, request names, HTTP methods (e.g. GET, POST), and URL endpoints with quick-clear button and automatic tree expansion.
- **Hierarchical Tree Navigation**:
  - **Focused Active-Path Expansion**: Workspaces start with collections and folders collapsed, automatically expanding only the collection and ancestor folders containing the active saved request while keeping manual expansion choices intact during edits and background refreshes.
  - **Expand All & Collapse All**: Quick actions in each collection and folder dropdown menu to recursively expand all nested items or collapse them back cleanly.
- **Deleted Request Tabs Recovery**: If an open request, its parent folder, or its collection is removed during cloud synchronization, the tab remains open with a `Deleted` badge and recovery guidance so local edits and responses are preserved and can be re-saved to another collection.
- **Multi-Tab Request Isolation & Collection Association**: Requests from different collections (even with identical names or endpoints) open in separate dedicated tabs without colliding or overwriting, complete with collection badges in the editor header and collection names in tab tooltips.
- **In-Memory Tab Response Persistence**: Executed request responses are cached per-tab in runtime memory throughout the active session. Switching between tabs preserves each tab's latest response viewer state without re-executing. Closing a tab purges its response and releases binary blob memory, and responses are omitted from persistent storage so tabs start fresh upon relaunch.
- **Zero-Tabs Empty State Studio**: Tabs can be closed completely (`closeTab`, `closeAllTabs`), leaving 0 tabs open. When no tabs are open, the studio renders an elegant empty state with quick actions to create a new request or browse collections and history.
- **Consolidated 3-Dots Action Menu & In-Place Renaming**:
  - Replaced cluttered action icon buttons with a clean, unified 3-dots (`MoreVertical`) dropdown menu on collections, folders, and requests.
  - In-place inline renaming for collections, folders, and requests with keyboard shortcuts (`Enter` to save, `Escape` to cancel) and `<Check>`/`<X>` action buttons.
  - Double-click on any collection, folder, or request name directly in the sidebar tree to instantly initiate inline renaming.
  - Automatically synchronizes active open tabs when a request is renamed from the sidebar.
- **Confirmation Modals**: Dialog prompts require explicit confirmation before deleting collections.
- **Resizable Desktop Sidebar & LocalStorage Persistence**:
  - Horizontal drag-to-resize separator handle on desktop screens with live px badge and hover/active sky-blue highlights.
  - Fluid width boundaries clamped safely between `220px` (minimum) and up to `55%` of viewport width (max `800px`), preventing editor layout collapse.
  - Automatic persistence to `localStorage` under `airrest:sidebar_width` across page reloads and desktop sessions.
  - Quick double-click reset to restore the default width (`288px`).
  - Full keyboard accessibility (<kbd>ArrowLeft</kbd> / <kbd>ArrowRight</kbd> to adjust, <kbd>Home</kbd> / <kbd>Enter</kbd> to reset) with ARIA separator role.

### 4. 🌍 Environment, Collection Variables & Dynamic Templating
- **Collection-Level Variables & Precedence**: Define collection-scoped variables in any Collection tab's **Variables** subtab (`Initial Value` synced upstream & exported vs. local-session `Current Value`), round-tripped via Postman Collection v2.1 `variable[]` arrays and resolved with Postman-standard precedence (`Collection < Environment < Iteration Data < Local Script Variables`).
- **Environment Switcher & Duplicate Environment**: Quick-switch between environments (e.g., Localhost, Development, Staging, Production) from the header dropdown, or duplicate environments within the active workspace or across eligible workspaces and team projects (`DuplicateEnvironmentModal` inside `EnvironmentModal`) with `100`-character name validation, fresh variable UUIDs, `Current Value` reset to `Initial Value` to prevent secret leakage, automatic `minRole` clamping, and idempotent Cloud endpoints (`POST /api/v1/environments/{id}/duplicate` and `POST /api/v1/environments/import-duplicate`).
- **Postman Environment Import & Export**: Import and export standard Postman environment files with duplicate resolution and a visual variable differences breakdown (`+Added`, `~Modified`, `-Removed`, `Same`).
- **Variable Interpolation & Instant `{{` Autocomplete**: Use `{{variableName}}` across request URLs, headers, query parameters, path variables, authentication fields, form-data, visual payload builder fields, raw JSON/XML CodeMirror editors, and GraphQL/text bodies. Typing `{{` immediately opens a floating autocomplete dropdown listing active environment variables (with live resolved value previews and scope badges), fallback workspace variables, and 22 built-in dynamic variables (`{{$guid}}`, `{{$randomEmail}}`, `{{$randomFirstName}}`, etc.) with automatic `}}` closing.
- **Common HTTP Header Name Autocomplete**: Typing in Header Key inputs (or Auth API Key header names) suggests standard and frequently used HTTP headers (e.g., typing `Au` suggests `Authorization`; typing `Key` suggests `X-API-Key` and `Idempotency-Key`) with category badges and descriptions.
- **Syntax Highlighting & Tooltips**: Color-coded variable tags in editors (amber for resolved, rose for unresolved) with hover tooltips displaying resolved values and source environment.
- **Live Resolved URL Preview**: Displays the evaluated URL directly under the address bar before sending.
- **Built-in Dynamic Variables (Zero-Dependency, 22 Tokens)**: Supports `{{$guid}}` / `{{$randomUUID}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`, `{{$randomBoolean}}`, `{{$randomAlphaNumeric}}`, `{{$randomEmail}}`, `{{$randomUserName}}`, `{{$randomFirstName}}`, `{{$randomLastName}}`, `{{$randomFullName}}`, `{{$randomUrl}}`, `{{$randomIP}}`, `{{$randomIPv6}}`, `{{$randomColor}}`, `{{$randomHexColor}}`, `{{$randomCountry}}`, `{{$randomCity}}`, `{{$randomPhoneNumber}}`, `{{$randomWord}}`, `{{$randomWords}}`, `{{$randomPrice}}`, and `{{$randomDatePast}}` across requests, scripts (`pm.variables.replaceIn()`), and Performance Runner.
- **Role-Based Environment Access**: Configure environment visibility in team projects using minimum-role settings (`All Members`, `Contributor+`, `Maintainer+`, or `Admin Only`).
- **Draft Buffering & Row-Level Save/Discard Controls**: Buffers environment variable name and initial value edits locally before dispatching cloud pushes, complete with amber dirty indicators, row-level Save ($\checkmark$ / <kbd>Enter</kbd>) and Discard ($\times$ / <kbd>Esc</kbd>) actions, and an interactive confirmation dialog on close or environment switch to prevent accidental data loss.
- **Visual OCC Conflict Resolution**: Dedicated interactive modal for HTTP 409 conflicts displaying server truth versus local draft side-by-side, enabling selective pull or draft resubmission with updated base version.

### 5. 🔐 Authorization Suite
- **Supported Auth Types**:
  - **Inherit from parent**: Dynamically inherits credentials up the `Request → Folder → Parent Folder → Collection` hierarchy (default for new folders and collection requests) with source badges and one-click **Open Collection/Folder Auth** navigation.
  - **Bearer Token**: Token field with dynamic variable support (e.g. `{{token}}`).
  - **Basic Auth**: Auto-encoded Base64 username and password.
  - **API Key**: Configurable key/value pairs passed via Headers or Query Parameters.
  - **OAuth 2.0 *(Beta)***: Full Postman-compatible OAuth 2.0 client supporting `Authorization Code (with PKCE)` (`S256`/`plain`), `Authorization Code`, `Implicit`, `Client Credentials`, `Password Credentials`, `Refresh Token`, **Device Authorization (RFC 8628)** (`device_code` with inline verification code card & `slow_down`-aware polling), and **JWT Bearer Assertion (RFC 7523)** (`jwt_bearer` with dynamic Auto-Sign across `HS*`/`RS*`/`ES*`/`PS*`/`EdDSA`, optional encrypted PEM passphrase, or Raw Assertion), **OIDC Discovery Auto-Fill** (`/.well-known/openid-configuration` with conflict confirmation and clickable `scopes_supported` chips), popup/loopback browser callback & `#fragment` capture (plus Manual Callback Paste fallback), custom Header Prefix / Query Param attachment, `Access Token` vs `ID Token` selection, Basic vs Body client authentication, collapsible extra `Auth`/`Token`/`Refresh` parameters, per-workspace local token storage (`Manage Tokens`, never uploaded to Cloud or exported raw), and automatic 30s pre-flight refresh with single HTTP `401` retry. Safely defaults unsupported Postman auth types (e.g. `kerberos`) to **No Auth** with import warnings.
  - **OAuth 1.0 *(Beta)***: Full RFC 5849 request signing supporting `HMAC-SHA1`, `HMAC-SHA256`, `HMAC-SHA512`, `RSA-SHA1`, `RSA-SHA256`, `RSA-SHA512` (PKCS#8/PKCS#1 PEM), and `PLAINTEXT`, Request Header (`Authorization: OAuth ...`) vs URL Query/Form-Body parameter placement, `oauth_body_hash`, `realm`, empty-parameter & signature-encoding toggles, read-only Header/Params previews, live-signed **Copy as cURL**, secret-safe `.http` / Saved Examples, Postman v2.1 `oauth1` round-trip import/export, Native Rust Performance Runner signing (`HMAC-*` & `PLAINTEXT`), and Cloud Sync validation.
  - **AWS Signature v4 *(Beta)***: Full Postman-compatible `awsv4` signing (`AccessKey`, masked `SecretKey` & optional `Session Token`, collapsible `Region`/`Service Name`, and **Header** vs **URL Query** presigned modes with `X-Amz-Expires`), automatic `*.amazonaws.com` region/service inference, S3 single-encoded URI & Query `UNSIGNED-PAYLOAD` handling, deterministic `form-data`/`binary` SHA-256 hashing, multi-row Header & Params previews, live-signed `Copy as cURL` without exposing `SecretKey`, native Rust Performance Runner live signing, and Cloud Sync support.
  - **JWT Bearer *(Beta)***: Full Postman-compatible `jwt` signing across all 13 algorithms (`HS256`/`HS384`/`HS512` with plain or Base64-encoded secrets, `RS256`/`RS384`/`RS512`, `ES256`/`ES384`/`ES512`, `PS256`/`PS384`/`PS512`, and `EdDSA` with unencrypted or passphrase-protected PKCS#8, PKCS#1 RSA, or SEC1 EC PEM private keys), JSON payload & custom JOSE header (`kid`, `typ`) editors with `{{variable}}` and dynamic `$timestamp`/`$guid` interpolation, optional auto-claims (`iat`, `exp` TTL, `jti`), **Header** (customizable header name & prefix, defaulting to `Authorization` + `Bearer`) vs **Query Parameter** placement, one-click **Generate Preview JWT**, live-signed `Copy as cURL`, redacted `.http` / Saved Examples snapshots, Postman round-trip for auto-claims & passphrase, native Rust per-iteration `HS*` signing (and per-run asymmetric pre-signing) in Performance Runner, and Cloud Sync support.
  - **Digest Auth *(Beta)***: Full RFC 7616 / RFC 2617 HTTP Digest Authentication supporting `MD5`, `MD5-sess`, `SHA-256`, `SHA-256-sess`, `SHA-512-256`, and `SHA-512-256-sess` (with `Auto` strongest-challenge negotiation), `auth`, `auth-int` (body hashing), and legacy RFC 2069 modes, automatic `401 WWW-Authenticate` challenge-response with in-memory session nonce caching (`nc` auto-increment & `stale=true` re-challenge), Response Inspector handshake summary (plus Web CORS hint when `WWW-Authenticate` is blocked), `--digest -u` cURL import/export, Postman v2.1 `digest` round-trip, Native Rust Performance Runner support, and Cloud Sync validation.
  - **Hawk Auth *(Beta)***: Pure Web Crypto **Hawk** (`sha256`/`sha1`, optional payload `hash`, `ext`, `app`, `dlg`, timestamp & nonce controls) with Header previews, live-signed **Copy as cURL**, secret-safe `.http` snapshots, `pm.request.auth`, Postman v2.1 round-trip, native Rust Performance Runner signing, and Cloud Sync validation.
  - **Akamai EdgeGrid *(Beta)***: Pure Web Crypto `EG1-HMAC-SHA256` signing (`accessToken`, `clientToken`, `clientSecret`, `headersToSign`, `baseURL`, `maxBody`) with Header previews, live-signed **Copy as cURL**, `pm.request.auth`, Postman v2.1 round-trip, native Rust Performance Runner signing, and Cloud Sync validation.
  - **Atlassian ASAP *(Beta)***: First-class ASAP JWT assertion signing (`iss`, `aud`, `sub`, `kid`, custom JSON `claims`, expiry, encrypted PEM passphrase, and `RS*`/`ES*`/`PS*`/`EdDSA` keys) with lossless Postman `asap` round-trip, live-signed **Copy as cURL**, `pm.request.auth`, Performance Runner pre-signing, and Cloud Sync validation.
  - **NTLM Auth *(Beta)***: Full NTLMv2 (`Type 1 -> Type 2 -> Type 3` HTTP/1.1 keep-alive handshake with username, password, domain, and workstation) in AirREST Desktop native transport (`--ntlm -u` cURL import/export, Postman v2.1 round-trip, Desktop hybrid JS Performance Runner fallback, and explicit Browser/Extension limitation notice).
- **Collection & Folder Authorization Tabs**: Dedicated **Authorization** tab inside Collection and Folder views with explicit **Save** / **Discard** drafts, folder-level overrides or explicit `No Auth` inheritance blocking, full Postman v2.1 import/export parity (without flattening), and Cloud synchronization.
- **Auth Variable Privacy & Pre-Flight Health Diagnostics**: Variable names and resolved values displayed beneath Bearer Token, Basic Auth password, and API Key value fields remain hidden until **Show** is clicked (and clicking **Hide** dismisses active variable tooltips). A non-blocking **Pre-Flight Auth Health & JWT Inspector** card (plus an **Auth** tab indicator dot) highlights unresolved `{{variable}}` placeholders, manual header/query overrides, and decoded JWT `exp`/`nbf`/`iss`/`aud`/`sub` claims, while HTTP `401` responses with `WWW-Authenticate` (`Bearer`, `Basic`, `Digest`) offer 1-click auth pre-configuration.
- **Secret Leak Guard & Export/Copy Redaction**: Inline non-blocking warnings flag hardcoded literal secrets across Request, Collection, and Environment initial values (preserving `{{variable}}` templates), and opt-in **Redact** / **Redact Secrets** toggles replace credentials with `<REDACTED>` when copying cURL / `.http` snippets or exporting Postman JSON, `.http`, and Environment files.
- **Read-Only Headers & Query Params Previews & Override Warnings**: Active Auth-generated headers (direct or inherited) appear in the **Headers** tab as read-only `From Auth` / `Auth · Inherited` rows, and API Key Query Parameters appear in the **Params** tab as read-only `From Auth` / `Auth · Inherited` rows (with quick-navigation shortcuts and revealable masking), while Body-derived `Content-Type` headers appear as unmasked read-only `From Body` rows. Manual headers or query parameters matching active Auth keys (or manual `Content-Type` headers paired with `form-data` payloads) trigger an amber warning tooltip indicating precedence across Send, runners, `.http`, and cURL export.

### 6. 💻 cURL Integration
- **Copy as cURL**: Generates shell-ready cURL commands with resolved variables, query parameters, headers, and request bodies.
- **Instant cURL Paste Anywhere (URL Bar & Global Window)**: Paste a raw cURL command directly into the **URL Bar** or press <kbd>Ctrl + V</kbd> / <kbd>Cmd + V</kbd> anywhere while AirREST is open (including on the `No Requests Open` empty studio state, Sidebar, or Response Viewer) to automatically parse and open it as a brand-new request tab without altering your current open request tab.
- **Import from cURL**: Parses cURL commands from terminals, documentation, or browser DevTools (`Copy as cURL (bash)` including ANSI-C `$'...'` strings, escaped double quotes `\"`, bash `'\\''` single-quote concatenation, multiline `\` and `^` continuations, `-X`, `-H`, `-d`, `--data-raw`, `--data-binary`, `--data-urlencode`, `--data-ascii`, `--json`, `-F`, `-u`, `--digest`, `--ntlm`, `--oauth2-bearer`, `-b`, `-A`, `-e`, `-I`/`--head`, `-G`/`--get`, path variables `:param`, and query parameters) and auto-focuses the most relevant configuration tab (`Body`, `Params`, `Headers`, or `Auth`).

### 7. 📜 Sandboxed Scripting Engine (`pm.*` & `postman.*`)

AirREST provides a complete JavaScript scripting engine designed for **Pre-Request Automation**, **Response Assertions & Tests**, and **Automated Environment Chaining** (e.g., automatically capturing authentication tokens and passing them to subsequent requests).

#### 🛡️ Architecture & Security
Scripts are executed in a sandboxed, isolated environment tailored to each runtime:
- **Chrome Extension Sandbox (`sandbox.html`)**: Uses a dedicated Manifest V3 sandbox iframe communicating strictly through asynchronous `window.postMessage` with zero direct DOM or `chrome.*` API access (script-level `pm.cookies` / `pm.cookies.jar()` mutations flow through validated host bridge messages backed by the extension's `"cookies"` permission).
- **Native Desktop & Android Sandbox (`quickjs-emscripten`)**: Executes scripts inside a fresh, isolated QuickJS WebAssembly runtime bounded to a `64 MiB` heap and `512 KiB` stack, with on-demand `CryptoJS` loading.
- **Timeout & Bounds Protection**: Script execution is bounded by a strict **2000ms timeout guard** along with payload size limits (`256 KiB` script source, `1 MiB` serialized env/vars, `2 MiB` response data) to prevent infinite loops or frozen tabs.

#### 🔄 Script Execution Lifecycle
```
[User clicks Send]
        │
        ▼
1. Pre-Request Script Execution (sandbox)
        │ ── Evaluates dynamic values (signatures, timestamps, hashes)
        │ ── Updates environment via pm.environment.set()
        ▼
2. Variable Interpolation & Request Preparation
        │ ── Resolves {{variables}} in URL, headers, auth, and payload
        ▼
3. HTTP / HTTPS Dispatch (via Chrome host permissions)
        │ ── Unrestricted in-browser dispatch (zero CORS limitations)
        ▼
4. Post-Response Script / Tests Execution (sandbox)
        │ ── Validates status codes, headers, and payload structures
        │ ── Extracts tokens/IDs and updates active environment
        ▼
[Response Viewer & Test Feedback Rendered]
```

- **Pre-Request Failure Guard**: If a pre-request script throws an unhandled error or times out, HTTP dispatch is automatically aborted, protecting remote endpoints and switching directly to the dedicated **Scripts** tab in the response pane with informative diagnostics.

#### 📚 Script API Reference

##### Environment & Variable Management (`pm.environment`, `pm.collectionVariables` & `pm.variables`)
| API Method | Description |
|---|---|
| `pm.environment.get(key)` | Retrieves the string value of a variable from the active environment. |
| `pm.environment.set(key, value)` | Sets a variable in the active environment. **Automatically persisted to storage** and available as `{{key}}` in all subsequent requests. |
| `pm.environment.unset(key)` | Removes a variable from the active environment. |
| `pm.environment.has(key)` | Returns `true` if the variable exists in the active environment. |
| `pm.environment.toObject()` | Returns a copy of all active environment variables as a key-value object. |
| `pm.collectionVariables.get(key)` | Retrieves the string value of a variable from the owning collection. |
| `pm.collectionVariables.set(key, value)` | Updates the owning collection variable's local `Current Value` without altering its shared `Initial Value`. |
| `pm.collectionVariables.unset(key)` / `.has(key)` / `.clear()` / `.toObject()` | Removes, checks, clears, or snapshots owning collection variables in local session state. |
| `pm.variables.get(key)` | Retrieves a runtime variable using standard precedence: `Local > Iteration Data > Environment > Collection`. |
| `pm.variables.set(key, value)` | Sets a temporary runtime variable scoped to the current execution. |
| `pm.variables.has(key)` / `.replaceIn(template)` | Checks variable existence across scopes or interpolates `{{var}}` placeholders in strings. |
| `pm.variables.toObject()` | Returns a copy of all runtime variables as a key-value object. |

##### Response Inspection (`pm.response`)
*Available in the Tests / Post-response script tab:*
| Property / Method | Description |
|---|---|
| `pm.response.code` | HTTP status code as a number (e.g., `200`, `201`, `404`). |
| `pm.response.status` | HTTP status message string (e.g., `'OK'`, `'Created'`). |
| `pm.response.headers` | Object containing all received response headers. |
| `pm.response.json()` | Parses and returns the response body as a JavaScript JSON object. |
| `pm.response.text()` | Returns the response body as a raw string. |
| `pm.response.to.have.status(code)` | Asserts that the response HTTP status code strictly equals `code`. Throws an error on mismatch. |

##### Assertions & Testing (`pm.test` & `pm.expect`)
| Syntax | Description |
|---|---|
| `pm.test(testName, fn)` | Defines an assertion block. If `fn` throws an error, the test fails and reports the error message. |
| `pm.expect(actual).to.be(expected)` | Asserts strict equality (`===`) between `actual` and `expected`. |
| `pm.expect(actual).to.equal(expected)` | Asserts loose equality (`==`) between `actual` and `expected`. |

##### Request Inspection & Mutation (`pm.request`) & Cryptography (`CryptoJS`)
*Available in Pre-request and Tests scripts across both Extension and Native QuickJS sandboxes:*
| API | Description |
|---|---|
| `pm.request.method` / `pm.request.url` | Reads or mutates the in-flight HTTP method (within standard REST methods) and inspects/mutates the parsed URL (`protocol`, `host`, `path`, `toString()`, `getQueryString()`). |
| `pm.request.url.query` | PropertyList supporting `.get()`, `.set()`, `.upsert()`, `.add()`, `.remove()`, `.has()`, `.all()`, `.count()`, `.clear()`, and `.toObject()` with mutations applied to the in-flight request. |
| `pm.request.headers` | PropertyList supporting `.get()`, `.set()`, `.upsert()`, `.add()`, `.remove()`, `.has()`, `.all()`, `.count()`, `.clear()`, and `.toObject()` for dynamic header injection. |
| `pm.request.body` | Inspects and mutates the ephemeral request body (`mode`, mutable `raw`, `.update(value)`, `urlencoded` PropertyList `.add/set/upsert/remove/clear`, and `formdata.all()`). |
| `pm.request.auth` | Inspects effective auth (`type`, `parameters()`, `toObject()`, scheme getters) and applies ephemeral per-run overrides via `.use(type, params)`, `.update(params)`, and `.clear()` across all supported auth schemes. |
| `pm.info` & `pm.execution` | Exposes read-only execution metadata (`pm.info.eventName`, `requestName`, `requestId`, `iteration`, `iterationCount`) and `pm.execution.skipRequest()` to skip the HTTP dispatch step cleanly without throwing an error. |
| `pm.iterationData` | Accesses current CSV or JSON data row values (`get`, `has`, `toObject`, `unset`, `clear`), preserving native JSON primitives, objects, and arrays. |
| `console.*` | Session-only `console.log`/`info`/`warn`/`error`/`debug` capture (bounded to 100 entries / 64 KiB per script) displayed in the Response **Scripts** tab and Runner step **Console** drawers, excluded from history and exports. |
| `pm.sendRequest(req, cb)` | Executes guarded async HTTP sub-requests (callback or `await`, max 5/script, `http`/`https` only, 15s async / 10s sub-request timeout) with sanitized trace summaries in the Response Viewer. |
| `pm.cookies` / `pm.cookies.jar()` / `pm.response.cookies` | Inspects request/response cookies (`has`, `get`, `one`, `all`, `toObject`, `each`) and mutates the local Cookie Jar (`set`, `unset`, `clear`, `pm.cookies.jar().get/getAll/set/unset/clear`). |
| `CryptoJS` | Built-in `CryptoJS` library supporting AES (CBC/ECB), DES, TripleDES, SHA256, SHA512, MD5, HMAC, and encoders (`Utf8`, `Hex`, `Base64`, `Latin1`). |

##### Postman Legacy API Compatibility
AirREST also provides backward compatibility for legacy Postman scripts:
- `postman.setEnvironmentVariable(key, value)` / `postman.getEnvironmentVariable(key)` / `postman.clearEnvironmentVariable(key)`
- `postman.setGlobalVariable(key, value)` / `postman.getGlobalVariable(key)` / `postman.clearGlobalVariable(key)`
- Global convenience objects: `responseBody`, `responseCode` (`{ code, name }`), `responseTime`, `responseHeaders`, and `tests`

#### 💡 Practical Scripting Examples

##### Example 1: Automatic Authentication Token Chaining (Post-Response Script)
Extract a JWT or Bearer token from a login response and save it directly into the active environment so that downstream requests automatically authenticate using `{{token}}`:
```javascript
// Parse response JSON payload
const res = pm.response.json();

// Extract token from common response structures
const token = res.token || res.access_token || res.data?.token || res.id_token;

if (token) {
  pm.environment.set("token", token);
  console.log("Token successfully saved as {{token}}");
} else {
  throw new Error("Authentication token not found in response payload");
}
```

##### Example 2: Status Code and JSON Schema Validation (Post-Response Script)
```javascript
// Test 1: Check HTTP status code
pm.test("Status is 200 OK", function () {
  pm.response.to.have.status(200);
});

// Test 2: Validate payload contents
pm.test("Response contains valid user details", function () {
  const data = pm.response.json();
  pm.expect(data.status).to.be("success");
  pm.expect(typeof data.user.id).to.be("string");
  
  // Persist user ID for subsequent requests
  pm.environment.set("userId", data.user.id);
});
```

##### Example 3: Inspect & Mutate In-Flight Request (Pre-Request Script)
```javascript
// Read incoming query parameters or headers
const password = pm.request.url.query.get("password");

// Dynamically inject or upsert query parameters or headers
pm.request.url.query.upsert({ key: "encryptedPassword", value: "cipher_hex_value" });
pm.request.headers.upsert({ key: "X-Trace-Id", value: "trace_" + Date.now() });

// Or store into environment variables
pm.environment.set("lastRequestTimestamp", new Date().toISOString());
```

##### Example 4: AES / SHA256 Cryptography with Built-in CryptoJS (Pre-Request Script)
```javascript
// Extract plain password and encrypt with AES CBC
const plainPassword = pm.request.url.query.get("password");
const key = CryptoJS.enc.Utf8.parse("41927327183612631268126389127654");
const iv = CryptoJS.enc.Utf8.parse("KHGTDBCGEKSATGFV");

const encrypted = CryptoJS.AES.encrypt(
  CryptoJS.enc.Utf8.parse(plainPassword),
  key,
  { iv: iv, mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7 }
);

// Inject encrypted password hex into query parameters
pm.request.url.query.upsert({
  key: "encryptedPassword",
  value: encrypted.ciphertext.toString(CryptoJS.enc.Hex)
});
```

#### 🎨 Scripting UI & Developer Experience
- **Dedicated Script Tabs**: Separate tabs for **Pre-request Script** and **Tests (Post-response)** in the Request Editor.
- **1-Click Snippet Helpers**: Insert battle-tested code snippets instantly with buttons:
  - `+ Save Auth Token to Env`
  - `+ Set Env from JSON`
  - `+ Status 200 Check`
- **Tab & Keyboard Indentation**: Full code editor support for `Tab` (2-space indent), `Shift+Tab` (outdent), and native Undo/Redo preservation.
- **Active Script Indicators**: Tabs display badge indicators when a script is configured.
- **Visual Response Feedback**:
  - 🟢 **Alert Banners**: Displays real-time confirmation when environment variables (`Environment Variables Updated: {{token}}`) or collection variables (`Collection Variables Updated: {{token}}`) are updated.
  - 🔴 **Red Alert Banner**: Displays clear error messages when assertions fail or scripts encounter runtime errors.

### 8. 📊 Response Inspector
- **Execution Metrics**: Shows HTTP status code, round-trip latency (`ms`), and payload byte size.
- **Format Views**:
  - **Pretty / Raw View**: Formatted JSON, XML, and CSV previews with syntax highlighting, code folding, and raw text toggle.
  - **Image Preview**: Renders images (`webp`, `png`, `jpeg`, `gif`, `svg`, `avif`) with dimensions, transparency background, and full-screen view.
  - **Binary File Card**: Displays details for non-image binary downloads with a 1-click native file download button.
  - **Headers & Contextual Cookies Tables**: Structured view of response headers, plus an auto-appearing **Cookies** tab whenever `Set-Cookie` headers are present with parsed attributes (`Domain`, `Path`, `Expires / Max-Age`, `HttpOnly`, `Secure`, `SameSite`).
  - **Scripts & Console Diagnostics**: Displays test pass/fail results, `pm.sendRequest` sub-request traces, skipped-by-script banners, and session-only `console.*` output.
- **Intelligent Connection & SSL Diagnostics**: Automatically diagnoses network failures (`status === 0`). For HTTPS endpoints with untrusted or self-signed certificates, renders a dedicated helper card with a 1-click **Open URL in New Tab** shortcut, step-by-step guidance (*Advanced -> Proceed to unsafe*), and an instant **Retry Request** button.
- **Export & Memory Management**: 1-click response body copy and bit-exact file download from retained in-memory response bytes (bounded by a 128 MiB LRU raw-body budget across tabs and history, with RFC 6266/5987 `Content-Disposition` filename resolution, path sanitization, automatic MIME-to-extension fallback, and `gzip`/`deflate`/`brotli` decompression support in native HTTP).

### 9. 🕒 History & Persistent Storage
- **Dispatched Request Log**: Automatically records requests with status codes and execution timestamps.
- **IndexedDB Storage**: Uses IndexedDB with the `unlimitedStorage` permission to support large collections and environments without 5MB storage limits.
- **Local Persistence**: Restores open tabs, unsaved modifications, and active configuration across browser reloads.

### 10. 👥 Multi Workspaces, Teams & Cloud Synchronization
- **Multi Workspaces (Offline & Online Personal)**:
  - Create and manage multiple isolated offline workspaces as well as online personal cloud workspaces.
  - Rename, duplicate/clone, or delete workspaces safely (default workspace is guarded against deletion).
  - Each workspace maintains its own isolated tabs, collections, environments, and history.
- **Scope Switcher**: Seamlessly switch between Offline Workspaces and Cloud Workspaces (Personal & Team Projects) with RBAC role badges (`Admin`, `Maintainer`, `Contributor`, `Reader`).
- **Scoped Data Isolation**: Separate tabs, history, and active environments per workspace scope.
- **Smart Client Caching & Auto-Sync**: 12-hour cache enables instant project switching without redundant network fetches. Automatic background delta synchronization (`pullCloudDelta`) runs on app launch and rehydration so team collections stay up to date seamlessly.
- **Manual Sync**: Dedicated sync button to trigger immediate synchronization with the cloud backend.
- **Rolling Refresh Tokens & Session Guard**: 1-hour access JWTs with proactive background renewal and 7-day rolling refresh tokens keep active sessions connected across temporary network outages while automatically signing out expired 7-day sessions at startup, focus, or network failure. Password changes revoke existing sessions and return replacement tokens to the device making the change; administrator resets revoke all target-user sessions. Refresh tokens are not single-use.
- **Native Credential Vaults**: Native Desktop clients persist cloud credentials in the OS credential vault (Windows Credential Manager, macOS Keychain, or Linux Secret Service), while Android encrypts credential records with an AES-GCM key backed by Android Keystore.
- **In-App Native Updates**: Desktop clients check signed GitHub releases via Tauri's updater with a `View changelog` link and post-install confirmation toast, plus a device-local **Settings → Updates** tab to toggle **Automatic Updates** on or off (defaulting to on, prompting with **Download**, **Later**, or **Skip this version** when off), run manual **Check for Updates** scans, monitor live download progress, and trigger **Download**, **Restart Now**, **View changelog**, **Later**, **Skip this version**, or retry actions directly inside the Settings dialog. Android clients check release metadata for APK updates and provide an **Updates** tab in **Settings** with manual **Check for Updates**, **Download APK**, and **Release page** actions alongside the release notification banner.
- **Optimistic Concurrency Control (OCC)**: Version-checked updates handle concurrent modifications cleanly.
- **User Menu & Account Controls**: An interactive user menu is displayed on the right of the top navigation bar. When unauthenticated, it serves as a direct **Sign In** action to connect your cloud account; when logged in, it displays user details, role badge, an in-app **Change Password** modal (`PUT /api/v1/auth/password`), and a secure **Sign Out** option that clears cloud session tokens and cached workspaces.

### 11. 🏢 AirREST Hub Management Portal
- **Dedicated Dashboard**: Independent web application (`apps/hub/`) for team and project management.
- **Team Management**: Create and configure teams, invite members simultaneously with multi-select search checkboxes, and assign roles.
- **Project Administration**: Manage projects and assign members in batch with granular RBAC permissions (`Admin`, `Maintainer`, `Contributor`, `Reader`).
- **Resource Permissions**: Configure minimum role requirements per collection and environment.
- **User & System Role Administration**: Capability-gated directory and user management supporting `superadmin`, `access_manager` (full UAM across non-root/non-auditor users, teams, and projects without universal workspace data access), `auditor` (full read-only compliance visibility over security audit logs, global feature controls, and user/team/project directories without mutation or workspace data access), `admin` (can provision standard `user` accounts and create/manage their own teams while remaining isolated from unassigned teams/projects), and `user` roles—including Active & Inactive user tabs, client-side pagination (`10`/`20`/`30`/`40`/`50` rows per page), multi-column sorting, collapsible multi-condition advanced filtering (`role`, `name`, `email`), account provisioning, consolidated tabbed editing (profile, password reset, and system role promotion/demotion with session revocation), deactivation (soft delete preserving audit history), reactivation, and global feature controls.
- **Authorization & RBAC Matrix**: Complete breakdown of system roles, capabilities, team/project roles, and resource `min_role` visibility rules in [AUTHORIZATION_MATRIX.md](AUTHORIZATION_MATRIX.md).

### 12. 🎨 Theme Mode Customization (Dark / Light / System)
- **Theme Switcher**: Instant switching between **System Default**, **Dark Mode**, and **Light Mode** via the dedicated header action toggle and user account menu.
- **Adaptive UI Design**: High-contrast dark theme alongside an elegant light theme across all editor tabs, modals, tables, and sidebars using semantic CSS variables.
- **Automated OS Preference Sync**: Automatically detects and synchronizes with OS/browser color scheme changes (`prefers-color-scheme`).

### 13. 🌳 Visual Payload Builder (JSON & XML)
- **Interactive Tree Construction**: Visually assemble complex nested payloads (objects, arrays/lists, strings, numbers, booleans, dates, null) without manual JSON syntax wrangling.
- **Format Presets & Date Pickers**: Configure dynamic dates into ISO-8601, Date Only (`YYYY-MM-DD`), or Unix timestamp formats with a single click.
- **XML Attribute Support**: Toggle attributes (`[Attr]`) and automatic XML entity escaping for XML requests.
- **Seamless 3-Way Mode Switching**: Defaults cleanly to **Raw Editor** for full fidelity (preserving custom comments, whitespace, and template tokens), with 1-click toggling to **Builder** and **Result Preview**.
- **Template Variables & Sanitization**: Retains unquoted Postman/AirREST template syntax (e.g. `{{userId}}`, `{{token}}`), comments, and trailing commas during reverse parsing without corrupting saved data.
- **Draggable Height Resizing**: Tactile inline drag handles (`GripHorizontal`) allow smoothly expanding or shrinking both the Payload editor and Response viewer height (140px to 800px / 1000px), with `localStorage` persistence and double-click to reset.
- **Full-Screen 4-Arrow Expand Modal (`⤢`)**: Dedicated 4-arrow Expand button (`Maximize2`) in both Payload and Response toolbars opens a spacious, distraction-free modal dialog (`h-[92vh] max-w-6xl`) with integrated Beautify, Copy, and keyboard shortcuts (<kbd>Esc</kbd>) for seamless editing and review of large payloads.

### 14. 🔥 Collection Runner (`Functional` & `Performance / Load Testing`)
- **Unified Studio Runner & Flexible Entry Points**: Launch any **Collection**, **Folder**, or single **Request** in **`Functional`** mode (`Run Collection`, `Run Folder`, or **Run** in `RequestEditor`) or **`Performance`** mode (`Performance Test` / **Load Test**), and toggle between modes seamlessly inside the same tab while preserving drag-and-drop request ordering and loaded Data Files.
- **Functional Collection Runner & `pm.test()` Assertion Engine**: Run checked requests sequentially (auto-synced with live Collection edits on Run and guarded by fail-fast Data File / attachment pre-flight checks) across configurable `Iterations` (auto-synced to uploaded CSV/JSON Data File rows) with abortable step `Delay (ms)`, `Keep variable values` (persists `pm.environment.set/unset` mutations back to active environment `currentValue` on finish or stop-on-error, skipped on manual Stop), opt-in `Fail on HTTP 4xx/5xx` (default off, matching Postman behavior), amber `Warning` status for HTTP `3xx` responses when `Follow HTTP redirects` is disabled, `Stop run on error` policies (`Never`, `On request or script error`, `On any failed test`), `postman.setNextRequest()` / `pm.execution.setNextRequest()` branching with loop protection, structured non-aborting `pm.test()` + expanded `pm.expect()` Chai assertions (also displayed in single-request `ResponseViewer` **Test Results** tab), bounded in-memory `Persist responses for a session` inspection drawer (`500` steps / `128 KiB` per body / `16 MiB` total budget), `5,000`-step prioritized high-scale retention with `O(1)` exact counters, session-backed **`Re-run Failed`** (reusing chained variables and failed Data File iterations), scope-isolated IndexedDB v3 history, and **HTML**, **JSON**, and **JUnit XML** exports.
- **Interactive Draggable Load Profile Graph & Stress Test Sub-Mode**: Inside **`Performance`**, switch cleanly between **`Load Test`** (configure **Fixed**, **Ramp up**, **Spike**, **Peak**, and 2D draggable **Staircase (Stepping)** profiles up to `12` visual steps, Virtual Users, Base Load, Test Duration, and Think Time) and **`Stress Test`** (step-up scheduling via `Start VUs`, `Step +VUs`, `Hold / Step`, `Max VUs` up to `10,000` VUs on Desktop with strict validation up to `60` engine steps, optional cool-down recovery phase, rolling-window auto-stop on error rate or P95 latency, and 3-status **Breaking Point / Saturation / Recovery** analysis with per-VU step breakdowns across UI, HTML, and Markdown exports), paired with shared Advanced Network options (`Request timeout`, `Follow redirects`, and `Ignore SSL errors` on Desktop/Android).
- **Execution Modes (`Sequential` vs `Pre-run Setup 1x`) & Live Token Refresh**: Run all selected requests sequentially per Virtual User, or mark `1+` setup/authentication requests (e.g., `POST get token`) to execute once before load starts—automatically excluded from load metrics, fail-fast on errors, isolated in run-local memory, and optionally refreshed periodically or on `HTTP 401` responses with single-flight cooldowns without pausing Virtual Users.
- **Data-Driven Load (`CSV` / `JSON`)**: Bind rows per VU iteration using `Sequential`, `Random`, or `Per-VU Partition` modes (with preview and `{{column}}` / `pm.iterationData` script parity across sandboxes).
- **SLA Thresholds & Run Comparison**: Configure `Pass test if` rules (with `PASSED`/`FAILED` badges and warm-up-guarded Auto-stop), compare runs side-by-side against IndexedDB history or imported `.json` baselines (KPI deltas + dashed chart overlays + endpoint deltas), and export via the unified **Export** dropdown (**Standalone Interactive HTML**, **JSON**, **CSV Summary**, and **CSV 1s Time-Series**).
- **Cross-Platform Hybrid Engine**:
  - **Desktop (Tauri + Rust)**: Native Tokio + `reqwest` connection-pooled HTTP load engine supporting up to **10,000 Virtual Users** on pure HTTP requests (with automatic OS file descriptor limit checking/boosting and resource usage warnings), plus a **Reusable QuickJS Worker Pool** when in-loop JS scripts are enabled.
  - **Browser Extension & Android**: Bounded JS VU scheduler (`max 30 VUs` on Extension with HTTP/1.1 browser socket guidance; `max 15 VUs` on Android) using stream-and-discard response reading.
- **Live & Post-Run Multi-Axis Report, History & Export**: Real-time `1 Hz` streaming KPIs (`Total requests`, `Req/s`, `Max Req/s` with peak `HH:MM:SS` subcaption, `Avg`, `P90`, `P95`, `P99`, `Error rate %`), interactive multi-axis time-series SVG chart with request filter and latency metric selector, per-endpoint breakdown table (including `Max Req/s`), grouped `Errors` tab (with up to 50 captured response snippets), scoped IndexedDB run history (auto-pruned to 25 runs per workspace), and **Export Standalone Interactive HTML** & **JSON**.
- **File-Based Report Share & Smart Import (`.airrest-report.json`)**: Export shareable Performance or Functional run bundles (`Share (.airrest-report.json)`) with automatic URL credential and query-secret redaction while keeping `{{variable}}` placeholders intact and zero automatic report bloat in Cloud databases; import shared `.airrest-report.json` or report `.json` files via `ImportModal` (mixed batches with Postman files, drag-and-drop, global paste) or the runner `Runs (N)` menu without mutating existing Collections or Environments, featuring Cloud partial-collection hydration, 3-tier Collection/Folder/Request matching (`exact_id`, `name_match` prompt, or temporary `Session-Only` read-only tabs with an `Attach to Collection...` warning banner), and duplicate-ID conflict resolution (`Open Existing`, `Save as Copy`, `Replace`).
- **Manual Cloud Report Sync (Performance, Functional & Chained)**: In Cloud Mode (Full Edition), click **`Sync to Cloud`** on any finished (`completed`, `stopped`, or `failed`) or collection-attached imported report to upload a sanitized snapshot (secrets redacted, zero raw request/response bodies, gzip-compressed up to `4 MiB` JSON / `2 MiB` gzip) to the active Personal Workspace or Team Project (`PUT /api/v1/reports`) without touching `/api/v1/sync/pull`. Teammates browse merged `Local` / `Synced` / `Cloud` entries in **Runs History** and **Last Report (N)** with lazy detail fetching (`GET /api/v1/reports/{id}`), an **"All Cloud Chain Reports in Scope"** toggle for Chained runs, Cloud baseline comparison for Performance runs, strict project RBAC & collection `min_role` enforcement (`reader` view-only, `contributor+` upload, uploader or `maintainer`/`admin` delete with cloud-first removal), transactional Collection delete/move lifecycle rules, and configurable oldest-first retention (`MAX_CLOUD_REPORTS_PER_SCOPE=50` per scope per report kind).

---

## 🚀 Getting Started

> [!TIP]
> For complete build configurations, multi-platform releases, Android SDK/NDK setup, code signing, deployment guides, and test matrices, see the dedicated [BUILD.md](BUILD.md).

### 1. Chrome Extension (Manifest V3)

#### Install via Chrome Web Store (Recommended)

Get AirREST directly from the official Chrome Web Store:

[![Available in the Chrome Web Store](https://img.shields.io/badge/Chrome_Web_Store-Install_AirREST-4285F4?logo=googlechrome&logoColor=white&style=for-the-badge)](https://chromewebstore.google.com/detail/airrest-rest-client/kpajbolnoepgalhoinilfdfpcmgbdlld)

👉 **[Install AirREST from Chrome Web Store](https://chromewebstore.google.com/detail/airrest-rest-client/kpajbolnoepgalhoinilfdfpcmgbdlld)**

#### Build & Install from Source (Developer Mode)

```bash
# Clone repository & install dependencies
git clone https://github.com/adiputera/AirREST.git
cd AirREST
npm install

# Build Full Edition (Cloud + Offline)
npm run build
# Output: apps/extension/dist/

# Or build 100% Offline Edition
npm run build:offline
# Output: apps/extension/dist-offline/
```

**Load into Google Chrome:**
1. Navigate to `chrome://extensions/` and enable **Developer mode**.
2. Click **Load unpacked** and select `apps/extension/dist/` (or `apps/extension/dist-offline/`).

### 2. Desktop, Android & iOS Native Studio (Tauri v2)

```bash
# Run Desktop studio in development mode
npm run dev:desktop

# Build native desktop installers (.dmg, .deb, .rpm, .AppImage, .msi, .exe)
npm run build:desktop

# Run Android app on connected device or emulator
npm run dev:android

# Build ARM64 Android release APK
npm run build:android

# Initialize and build iOS app manually (macOS + Xcode only; no GitHub release workflow)
npm run ios:init
npm run dev:ios
npm run build:ios
```

See [BUILD.md](BUILD.md#3b-ios-application-tauri-v2) for full iOS prerequisites, simulator builds, code signing, Keychain, and ATS setup.

### 3. AirREST Hub Web Portal (Optional)

```bash
# Start Hub management portal locally (http://localhost:5173)
npm run dev:hub

# Build production bundle (apps/hub/dist/)
npm run build:hub

# Build and run Hub container image (from repository root)
docker build -f apps/hub/Dockerfile -t airrest-hub .
docker run -d -p 3000:80 airrest-hub
```

Deploying to Vercel: Import repository into Vercel, set **Root Directory** to `apps/hub`, Framework Preset to **Vite**, and click **Deploy**.

### 4. Cloud Synchronization Backend (Go + PostgreSQL)

```bash
cd backend
cp .env.example .env

# Start local PostgreSQL database
docker compose up -d postgres

# Start Go server (http://localhost:8080)
go run cmd/server/main.go
```

The backend automatically applies database migrations and provisions the bootstrap Superadmin account.

#### 📜 Re-implementing the Backend in Other Languages
AirREST is completely backend-agnostic! If you prefer implementing the backend in Python, Node.js/TypeScript, Java, C#, or Rust, refer to the formal API contract:
- **OpenAPI 3.1.0 Contract**: [`backend/openapi.yaml`](backend/openapi.yaml) & [`backend/openapi.json`](backend/openapi.json)
- **Re-Implementation Guide**: [`backend/API_CONTRACT.md`](backend/API_CONTRACT.md)
- **Test Collection**: [`backend/airrest_api_collection.json`](backend/airrest_api_collection.json)

---

## ⚙️ Configuration Overview

### Backend (`backend/.env`)
| Variable | Required | Default / Example | Description |
|---|---|---|---|
| `PORT` | Optional | `8080` | Port for HTTP server to listen on. |
| `DATABASE_URL` | **Yes** | `postgres://airrest:secret@localhost:5432/airrest_db?sslmode=disable` | PostgreSQL connection string. |
| `JWT_SECRET` | **Yes** | Generated 32+ character hex string | HS256 JWT signing key. |
| `SUPERADMIN_EMAIL` | First startup | User-supplied email | Bootstrap Superadmin email. |
| `SUPERADMIN_PASSWORD` | First startup | User-supplied password (12–72 bytes) | Bootstrap Superadmin password. |
| `SKIP_MIGRATIONS` | Optional | `false` | Skips boot schema migrations when set to `true`. |
| `SESSION_OFFLINE_GRACE_MINUTES` | Optional | `60` | Default offline grace window in minutes before Soft Lock (`0` = strict; overridden by Hub DB policy). |
| `SESSION_OFFLINE_HARD_WIPE_HOURS` | Optional | `24` | Default offline hours before Hard Wipe & cache purge (`0` = disabled; overridden by Hub DB policy). |
| `SESSION_REQUIRE_ONLINE_ON_STARTUP` | Optional | `false` | Require online verification on startup before unlocking cloud workspace (overridden by Hub DB policy). |

### Hub Portal (`apps/hub/.env`)
| Variable | Required | Default | Description |
|---|---|---|---|
| `VITE_API_URL` | Optional | `http://localhost:8080` | Backend API URL for the Hub web client. |

*See [BUILD.md](BUILD.md#6-environment-variables-reference) for the complete configuration reference.*

---

## 🛠 Essential Scripts

| Command | Target / Description |
|---|---|
| `npm run dev` | Runs Vite dev server for Chrome Extension |
| `npm run build` | Builds Full Chrome Extension (`apps/extension/dist/`) |
| `npm run build:offline` | Builds Offline Chrome Extension (`apps/extension/dist-offline/`) |
| `npm run build:all-extensions` | Builds both Chrome Extension editions |
| `npm run dev:desktop` | Runs Tauri v2 Desktop client in development mode |
| `npm run build:desktop` | Compiles native desktop binary/installer |
| `npm run dev:android` | Runs Android app in dev mode on device/emulator |
| `npm run build:android` | Builds ARM64 release APK for Android |
| `npm run dev:hub` | Runs Vite dev server for AirREST Hub |
| `npm run build:hub` | Builds production bundle for AirREST Hub (`apps/hub/dist/`) |
| `npm run build:all` | Compiles Extension, Offline Extension, and Hub |
| `npm run typecheck` | Validates TypeScript types across common, extension, hub, and native |
| `npm run lint` | Runs ESLint validation across the repository |
| `npm run test:all` | **Runs the entire automated regression test suite** (51 test scripts covering 62 test suites) |
| `npm run test:desktop` | Runs native desktop & Android test suites |
| `npm run test:hub` | Runs frontend Hub regression test suite |
| `npm run test:security-clients` | Runs security client regression tests for extension & hub |
| `npm run mock:auth` | Starts local in-memory mock OAuth 2.0 + AWS SigV4 verification server (`http://127.0.0.1:8787`) |
| `npm run mock:stress` | Starts local Stress Test mock server (`http://127.0.0.1:8788`) with configurable saturation & breaking-point thresholds (pair with `scripts/fixtures/stress-test-sample-collection.json`) |

*For backend tests and individual test suites, see [BUILD.md](BUILD.md#7-complete-scripts--testing-reference).*

### Backend (Go & Docker)

| Command | Description |
|---|---|
| `cd backend && docker compose up -d postgres` | Starts the local PostgreSQL container |
| `cd backend && go run cmd/server/main.go` | Starts the Go REST API server on `:8080` |
| `cd backend && go test -v ./...` | Runs the backend test suite |
| `cd backend && docker compose down` | Stops the PostgreSQL container |

---

## 📦 Project Structure

```
├── .github/
│   └── workflows/
│       ├── android-build.yml     # Android APK & AAB build workflow
│       ├── ci.yml                # Lint, typecheck, extension/hub/backend CI
│       └── desktop-release.yml   # Multi-OS Tauri v2 build & GitHub Release workflow
├── .gitignore                    # Ignore rules (.env, build outputs, dependencies)
├── AUTHORIZATION_MATRIX.md       # Role, capability, and resource RBAC permission matrix
├── BUILD.md                      # Comprehensive multi-target build, release & testing guide
├── CHANGELOG.md                  # Release notes & version history
├── CHROMEWEBSTORE.md             # Chrome Web Store release notes & listing details
├── LICENSE                       # MIT License
├── package.json                  # Root npm workspace configuration (workspaces: ["packages/*", "apps/*"])
├── package-lock.json
├── eslint.config.mjs             # Monorepo ESLint configuration
├── tsconfig.json                 # Workspace root TypeScript configuration
├── packages/
│   └── common/                   # Shared Universal Core Engine (@airrest/common)
│       ├── src/
│       │   ├── auth/             # Auth provider contracts & password provider
│       │   ├── components/       # UI components (Header, RequestEditor, ResponseViewer, Modals)
│       │   ├── lib/              # Business logic (cURL, fetcher, postman, scriptRunner, cloudApi)
│       │   ├── public/           # Public package entry points (runtime, configuration, ui, platform)
│       │   ├── store/            # Zustand persistent store with multi-workspace support
│       │   ├── types/            # Domain interfaces and PlatformAdapter contracts
│       │   ├── workspace/        # Pure workspace cache, sync, and transition modules
│       │   ├── context.tsx       # AirrestProvider & useAirrestRuntime
│       │   ├── distributionConfig.ts # Validated runtime/edition/update source config
│       │   ├── index.ts          # Package public exports
│       │   ├── productPolicy.ts  # Edition capability policies
│       │   ├── runtime.ts        # Runtime factory (createAirrestRuntime)
│       │   ├── styles.css        # Semantic CSS variable tokens
│       │   └── App.tsx           # Shared application studio UI
│       └── package.json          # Shared package configuration
│
├── apps/
│   ├── native/                   # Tauri v2 Shell for Desktop & Android (React 19 + Rust Core)
│   │   ├── src/                  # Native renderer frontend
│   │   │   ├── adapters/         # Tauri platform & vault adapters (tauriAdapter.ts)
│   │   │   ├── components/       # Native update banners (DesktopUpdateBanner, AndroidUpdateBanner)
│   │   │   └── scripts/          # Isolated QuickJS WASM script runner & worker
│   │   ├── src-tauri/            # Tauri backend shell (Cargo.toml, capabilities, tauri.conf.json, gen/android)
│   │   └── package.json          # Native app dependencies (@tauri-apps/api, plugins, quickjs-emscripten)
│   │
│   ├── extension/                # Chrome Extension (Manifest V3 + React 19 + Tailwind CSS v4)
│   │   ├── dist/                 # Compiled full edition
│   │   ├── dist-offline/         # Compiled offline-only edition
│   │   ├── public/               # Static extension assets (manifest.json, sandbox.html, service-worker.js, icons)
│   │   ├── src/                  # Thin platform adapter entrypoint
│   │   │   ├── adapters/         # Chrome host & sandbox bridge (chromeAdapter.ts)
│   │   │   ├── App.tsx           # Extension root wrapper
│   │   │   ├── index.css         # Tailwind CSS v4 theme stylesheets
│   │   │   ├── main.tsx          # React DOM entrypoint
│   │   │   └── vite-env.d.ts     # Extension environment types
│   │   ├── index.html            # Extension window HTML
│   │   ├── package.json          # Extension dependencies & scripts
│   │   ├── tsconfig.json         # Extension TypeScript configuration
│   │   └── vite.config.ts        # Extension Vite bundler configuration
│   │
│   └── hub/                      # AirREST Hub web portal (Vite + React 19 + Tailwind CSS v4)
│       ├── src/                  # Hub pages (Teams, Projects, Users, Feature Policy, Audit Logs) & extension slots
│       ├── dist/                 # Hub build output
│       ├── Dockerfile            # Production Nginx container build (build from repo root)
│       ├── nginx.conf            # SPA routing, security headers & /healthz config
│       ├── package.json          # Hub dependencies
│       ├── vercel.json           # Hub Vercel routing configuration
│       └── vite.config.ts        # Hub Vite configuration
│
└── backend/                      # Go REST synchronization service (Chi + PostgreSQL + pgx)
    ├── api/                      # Vercel Serverless Function entrypoint (index.go)
    ├── cmd/server/               # Standalone server entrypoint (main.go)
    ├── config/                   # Configuration loader
    ├── core/                     # Application wiring, domain models, handlers, middleware, repositories, services
    │   ├── app/                  # Application composition (New / NewWithOptions)
    │   ├── domain/               # Core data models (User, Team, Project, Collection, Item)
    │   ├── handler/              # HTTP REST handlers (Auth, Sync, Workspace, Admin)
    │   ├── middleware/           # JWT auth, CORS, and logging middleware
    │   ├── repository/           # PostgreSQL queries & migrations
    │   └── service/              # Business logic & Optimistic Concurrency Control
    ├── pkg/                      # Shared packages (hasher, response, token)
    ├── .dockerignore             # Excludes local .env, .vercel, and precompiled binaries
    ├── .env.example              # Sanitized configuration template
    ├── docker-compose.yml        # PostgreSQL & API container setup
    ├── Dockerfile                # Production container build
    ├── vercel.json               # Vercel serverless rewrite configuration
    ├── openapi.yaml              # Complete OpenAPI 3.1.0 API contract (YAML)
    ├── openapi.json              # Complete OpenAPI 3.1.0 API contract (JSON)
    ├── API_CONTRACT.md           # Backend re-implementation & protocol specification
    ├── airrest_api_collection.json # Ready-to-use Postman/AirREST test collection
    └── README.md                 # Backend documentation & API reference
```

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).

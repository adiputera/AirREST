
## Personal Project & Privacy Sanitization

This repository is a **personal project**, not a corporate/company project.

1. **Zero Corporate Mentions**: Never introduce, suggest, or keep employer names, company names, internal corporate domains (e.g., private corporate intranets, `*.corp.*`, internal VPN hosts), or company-internal infrastructure names in any code, comments, sample datasets, export metadata, or documentation (`README.md`).
2. **Generic Sample Data**: Always use neutral, standard conventions for demo/sample URLs, headers, and query parameters (e.g., `https://httpbin.org/get?user=tester&tag=api`, `localhost`, RFC 2606 `example.com`, or `jsonplaceholder.typicode.com`).
3. **Neutral Branding**: In export headers, application titles, and Postman export metadata (e.g., `_postman_exported_using`), strictly use neutral project names (e.g., `AirREST`), avoiding any employer or company prefixes.
4. **Relative Paths Only (No Absolute Machine Paths)**: Never write absolute local filesystem paths or `file://` URIs (e.g., `/home/<user>/...`, `/Users/<user>/...`, `C:\Users\...`, or `file:///...`) in any repository files, changelogs (`CHANGELOG.md`, `CHROMEWEBSTORE.md`, `apps/hub/CHANGELOG.md`, `backend/CHANGELOG.md`), documentation (`README.md`, `docs/`), code comments, or test fixtures. Always use paths relative to the project/repository root (e.g., `packages/common/src/App.tsx`, `backend/openapi.yaml`).

## API Contract Maintenance & Synchronization

Whenever there are modifications, additions, or deprecations to backend REST endpoints, request/response payload schemas, query parameters, authentication mechanisms, error envelopes, or role-based access controls (RBAC):

1. **Mandatory Contract Synchronization**: You MUST update all existing API contract documents to keep them in 100% sync with the backend implementation and frontend expectations:
   - `backend/openapi.yaml`: Update the OpenAPI 3.1.0 YAML specification with new/modified routes, parameters, schemas, and response envelopes.
   - `backend/openapi.json`: Re-generate or synchronize the JSON equivalent of the OpenAPI specification.
   - `backend/API_CONTRACT.md`: Update the re-implementation guide, architectural protocols, OCC rules, and frontend expected value tables.
   - `backend/airrest_api_collection.json`: Update the Postman / AirREST test collection if endpoint paths, headers, or request bodies change.
2. **Type & Value Parity**: Ensure that field names, data types (e.g., boolean vs string), and strict enum values (e.g., roles, item types, methods) match across the OpenAPI specs, markdown guide, backend code, and frontend client handlers.
3. **Syntax Validation**: Always validate the YAML/JSON syntax of `backend/openapi.yaml` and `backend/openapi.json` after making updates to ensure machine-readability.

## Mandatory Audit & Scan Documentation

Whenever asked to perform a code audit, security scan, reliability scan, or architectural review:

1. **Always Create Documentation in `docs/`**: In addition to summarizing in chat, you MUST automatically create or update structured markdown documentation in the `docs/` directory (using `docs/audits/` for findings and `docs/plans/` for remediation & verification plans, or a combined document in `docs/` if appropriate):
   - **Findings**: Categorized list of issues with severity/priority levels (`P1`/`P2`/`P3`), root-cause analysis, impact, and exact file/line references.
   - **Remediation / Fix Plan**: Actionable, step-by-step work packages and checklists detailing how to fix each finding without breaking existing contracts.
   - **Verification Guide**: Concrete test matrix (automated test scenarios, expected assertions, target test files), exact CLI verification commands, and manual verification steps.
2. **Local-Only & Strictly Ignored (`docs/`)**: The `docs/` directory is intentionally ignored in `.gitignore` and must remain strictly local:
   - **Never Stage, Commit, or Push**: NEVER add, commit, or push any files or directories inside `docs/` to Git.
   - **Never Modify `.gitignore` to Un-ignore Docs**: NEVER alter `.gitignore` to whitelist or track `docs/` (e.g., never add `!docs/*` or `!docs/*.md`). The `docs/` folder is deliberately ignored by design.

## Mandatory Changelog & Version Maintenance

Whenever changes, features, refactors, or bug fixes are made to the codebase:

1. **Unified Semantic Versioning (`MAJOR.MINOR.PATCH`)**:
   - This repository uses a **single unified version** across all apps, shared packages, native manifests, and release metadata, adhering to [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html) (`X.Y.Z` or `X.Y.Z-prerelease.N`, without a leading `v` in manifest files).
   - **Never bump version files manually in isolation.** Always use the official repository version-bumper script:
     ```bash
     npm run version:desktop -- <version>
     # or: npm run version:native -- <version>
     ```
   - `scripts/bump-desktop-version.mjs` atomically synchronizes all unified version targets:
     - `package.json` (root)
     - `apps/extension/package.json` & `apps/extension/public/manifest.json`
     - `apps/hub/package.json`
     - `apps/native/package.json`, `apps/native/src-tauri/tauri.conf.json`, & `apps/native/src-tauri/Cargo.toml`
     - `apps/native/src-tauri/gen/android/app/tauri.properties` (if Android is initialized; computes `tauri.android.versionCode` as `major * 1000000 + minor * 1000 + patch`)
     - `apps/native/src-tauri/gen/apple/project.yml` & `apps/native/src-tauri/gen/apple/*_iOS/Info.plist` (if iOS is initialized; generically discovers `*_iOS/Info.plist` directories and updates `CFBundleShortVersionString` and `CFBundleVersion`)
     - `packages/common/package.json` & `packages/common/src/lib/postman.ts` (`_postman_exported_using: 'AirREST/<version>'`)
     - `README.md` (Version shield badge)
   - After running the script, keep workspace versions in `package-lock.json` synchronized (e.g., via `npm install --package-lock-only`) and verify with `npm run test:version-bumper` and `npm run test:release-notes`.

2. **Separate Changelog Synchronization (By Product Surface)**:
   - **Feature-Focused & Concise Style (All Changelogs)**:
     - Write entries from the target audience's **feature and behavior perspective** (end users for app changelogs, Hub admins/operators for `apps/hub/CHANGELOG.md`, server operators/integrators for `backend/CHANGELOG.md`)—explain what capability was added, improved, or fixed rather than low-level implementation details.
     - **Do not list changed files or code internals**: Never enumerate modified filenames/paths (e.g., `RequestEditor.tsx`, `aws_sigv4.rs`, migration files, test files), internal function/component/type names, or step-by-step architectural/code-level breakdowns. `CHANGELOG.md` is extracted directly for app release notes and must stay clean and readable.
     - Keep entries concise by summarizing cohesive features and visible behavior rather than exhaustive technical sub-bullets; mention platform scope (e.g., `Extension`, `Desktop`, `Android`) only when helpful to clarify where a feature applies, and avoid listing bumped manifest/package files individually.
     - **Update Only Affected Changelogs**: Only add entries to the changelog file(s) matching the surface(s) actually changed—do **not** duplicate entries across surfaces or add empty version sections to unaffected changelogs. If `apps/hub/CHANGELOG.md` or `backend/CHANGELOG.md` does not exist yet, create it on the first change affecting that surface using [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format.
   - `CHANGELOG.md` (**App Only — End-User Perspective**): Scoped strictly to the **AirREST client apps** (`apps/extension`, `apps/native`, and app-facing modules in `packages/common`), **not** the entire repository. Because this file is extracted directly for Desktop/Android release notes and displayed to end users, **strictly exclude** backend-only, CI/release-infra-only, and Hub-only changes. If a backend change directly enables a user-facing app capability, describe only the visible app behavior/impact here (and keep backend/API/admin details in their respective changelogs). Follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) (`## [<version>] - YYYY-MM-DD` with `Added`, `Changed`, `Fixed`, etc.).
   - `CHROMEWEBSTORE.md` (**Browser Extension Only**): Update **ONLY** for changes affecting the browser extension (`apps/extension` and extension-facing shared modules). Update `> Last Updated: YYYY-MM-DD` and strictly exclude backend, hub, or desktop/Android-only changes. `CHROMEWEBSTORE.md` maintains **two separate release-note sections** for the two extension editions, so update both when applicable:
     - **Full Edition (Online & Offline)** (`npm run build:full` → `dist/`, top release-notes block under `# Chrome Web Store Listings — AirREST`): Add/append the `> <version>: ...` entry covering all extension-facing changes (both local and cloud/online features).
     - **Offline Edition (100% Offline & Local-Only)** (`npm run build:offline` → `dist-offline/`, under `# 2. Offline Edition (100% Offline & Local-Only)` → `### Release Notes`): Add/append the `> <version>: ...` entry **only** with changes that apply to the 100% offline/local-only edition; strictly exclude cloud-only or online-only features (such as cloud sync, cloud auth/accounts, or cloud project/team operations).
   - `apps/hub/CHANGELOG.md` (**Admin Hub Only**): Update **ONLY** for changes affecting the Admin Hub web portal (`apps/hub` and Hub-specific features/views, such as admin dashboards, policy/trash/release management UIs, and the public download landing page), written from an admin/operator perspective using [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) (`## [<version>] - YYYY-MM-DD`).
   - `backend/CHANGELOG.md` (**Backend API & Server Only**): Update **ONLY** for changes affecting the backend service (`backend/`, REST endpoints, authentication/authorization, retention/cleanup jobs, release distribution feeds, database migrations, and server config/CI), written from a server operator/integrator perspective using [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) (`## [<version>] - YYYY-MM-DD`).

3. **Git Commit and Tag Decision Rules**:
   - **Uncommitted Version**: If the latest version bump in `package.json`/`apps/extension/public/manifest.json` is still uncommitted in the working tree, append the new changes under that version's section in the applicable changelog file(s) (`CHANGELOG.md`, `CHROMEWEBSTORE.md`, `apps/hub/CHANGELOG.md`, `backend/CHANGELOG.md`) without bumping again.
   - **Committed Version & Tag Equality**: If the latest version has already been committed:
     - Compare `HEAD` against the latest Git tag (e.g., `git describe --tags --abbrev=0` and `git rev-list <latest-tag>..HEAD --count`).
     - **If `HEAD` == Latest Tag (`0` commits ahead)**: The previous release is finalized. Bump the version number using `npm run version:desktop -- <new-version>` (choosing `PATCH` for bug fixes/refactors, `MINOR` for backward-compatible features, `MAJOR` for breaking changes) and initialize a new version entry in the applicable changelog file(s) (`CHANGELOG.md`, `CHROMEWEBSTORE.md`, `apps/hub/CHANGELOG.md`, `backend/CHANGELOG.md`).
     - **If `HEAD` is Ahead of Latest Tag (`> 0` commits ahead)**: There are un-tagged commits ahead of the last release tag (for example, when `package.json` was already bumped in an earlier un-tagged commit). **Explicitly ask the user for confirmation** whether the version needs to be bumped again or if the new changes should be added to the current unreleased version before updating.
   - **Tagging Convention**: Release tags use `v<version>` for unified releases (or `desktop-v<version>` / `android-v<version>` when triggering target-specific workflows in `.github/workflows/desktop-release.yml`, whose notes are extracted from the app-scoped `CHANGELOG.md` by `scripts/extract-release-notes.mjs`). Never create or push Git tags unless explicitly requested by the user.

## Native Rust Build & Cargo Cache Hygiene

Whenever you run Rust/Tauri builds, checks, or unit tests in `apps/native/src-tauri` (`cargo test`, `cargo check`, `cargo build`, `npm run build:native`, etc.):

1. **Always Clear Stale Cargo Artifacts Afterward**: After finishing your Rust verification or build tasks (and before running a fresh build after a version bump), clear stale `airrest-desktop` Cargo incremental/target artifacts to prevent multi-gigabyte cache buildup and `No space left on device` errors:
   ```bash
   cargo clean -p airrest-desktop --manifest-path apps/native/src-tauri/Cargo.toml
   ```
2. **Full Target Clean When Needed**: If disk space remains tight or release/debug target directories grow excessively large, run `cargo clean --manifest-path apps/native/src-tauri/Cargo.toml` (only after any needed installer/binary outputs have been collected).

## Code Modularity, Granularity & Dead Code Prevention

1. **Monitor File LOC & Proactively Suggest Splits**: During every audit, implementation plan (`/plan`), or feature change, inspect the line count (LOC) of files you plan to edit:
   - Treat **`~800–1,000 LOC`** as a soft ceiling for React components, store slices, core TypeScript libraries, Go services/repositories, and Rust modules.
   - If a file already exceeds this range or would grow into a multi-concern monolith, **explicitly suggest and plan a modular split** before piling on more code rather than continuing to bloat a single file.
2. **Granular Modularity & SOLID Design Principles (No "Kitchen-Sink" Monoliths)**:
   - Actively apply **SOLID** principles across frontend components, store slices, TypeScript libraries, Go services/repositories, and Rust modules:
     - **Single Responsibility (SRP)**: Keep UI panels, tree nodes, hooks, Zustand domain slices, pure utilities, and transport/DTO mappers focused on one cohesive concern in dedicated subdirectories/files instead of monolithic catch-all files.
     - **Open/Closed & Liskov Substitution (OCP / LSP)**: Prefer composable hooks, render callbacks, strategy mappings, and shared parameterized helpers over branching monoliths, ensuring substituted implementations preserve contract invariants.
     - **Interface Segregation & Dependency Inversion (ISP / DIP)**: Keep contracts (`PlatformAdapter`, `AuthProvider`, Go repository interfaces, slice/transport options) narrow and client-specific, and inject transports, storage, and clients via abstractions rather than coupling modules to global singletons.
   - Extract shared UI chrome, lifecycle hooks, error-narrowing helpers, and API client boilerplate rather than duplicating flows across views or apps.
3. **Overridability & Generic Interface Separation**:
   - Whenever creating a new file, module, class, or method, design it to be **easily overridable** rather than hard-coding concrete dependencies or behavior.
   - Separate **generic interfaces/contracts** from **specific implementations**: define minimal, reusable, domain-agnostic interfaces (TypeScript interfaces/types, Go interfaces, Rust traits) independently from concrete implementations, which are allowed to be specific to a platform, provider, or use case.
   - Prefer dependency injection, configurable strategy/handler hooks, or swappable implementations so callers and tests can override behavior cleanly without modifying core logic.
4. **Zero Dead Code & Clean Refactors**:
   - Never leave behind unused exports, unused store actions/fields, orphan files, stale build artifacts, no-op guards, unused `@typescript-eslint/no-unused-vars` imports after splitting files, or redundant npm dependencies.
   - When replacing or retiring an implementation/shim, check callers across `packages/`, `apps/`, `backend/`, and `scripts/*.test.mjs` and remove dead code cleanly in the same task (preserving intentional `@airrest/common/*` public subpaths and active test harnesses).

## Script Sandbox Synchronization

`packages/common/src/lib/scriptSandboxRuntime.ts` is the canonical source for the shared Postman/`pm.*` sandbox runtime consumed by both desktop/Android QuickJS (`apps/native/src/scripts/quickjsRunner.ts`) and the browser extension (`apps/extension/public/sandbox.html`).

1. **Never Hand-Edit Synced Sandbox Code**: Do not manually edit the generated runtime block inside `apps/extension/public/sandbox.html`.
2. **Sync & Verify After Changes**: Whenever `packages/common/src/lib/scriptSandboxRuntime.ts` changes, regenerate and verify before finishing:
   ```bash
   node scripts/sync-extension-sandbox.mjs
   node scripts/sync-extension-sandbox.mjs --check
   ```

## Frontend, Asset & Test Harness Invariants

1. **Node VM Test Loaders (`scripts/*.test.mjs`)**: Many suites execute TypeScript via `ts.transpileModule` inside `vm.runInNewContext` with handwritten relative `require()` maps:
   - Whenever splitting, renaming, or extracting modules in `packages/common` or `apps/hub`, update matching `require` / loader stubs across `scripts/*.test.mjs` atomically and preserve public `@airrest/common/*` subpaths.
   - Preserve default `React` imports in components compiled under classic-JSX VM tests, keep browserless fallbacks (such as `typeof TextEncoder !== 'undefined'`), and avoid introducing hooks inside sub-renderers called conditionally or inside mock-`useState` VDOM harnesses (keep `useState` top-level or use pure `renderXxx(...)` helpers).
   - Check and update source-regex assertions (`fs.readFileSync`) in `scripts/*.test.mjs` when moving UI or store logic between files without relaxing behavioral checks.
2. **Master Branding Assets vs. Runtime Public Assets**: Keep unreferenced master logo/branding images under `assets/branding/` rather than deleting them or placing them inside packaged `apps/*/public/` directories (which must only contain assets referenced by builds or manifests).
3. **Post-Refactor Hygiene & Full Verification**: After decomposing files, prune leftover unused imports (`@typescript-eslint/no-unused-vars`) in modified/split files and run the full verification gate:
   ```bash
   npm run typecheck && npm run lint && node scripts/sync-extension-sandbox.mjs --check && npm run test:all && npm run build:all && npm run --prefix apps/native build
   ```

## User-Facing UI Copy & Plain Language

Whenever writing or updating user-visible UI text (labels, loading indicators, badges, notices, tooltips, empty states, and error messages) across `packages/common/` and `apps/`:

1. **Explain Behavior Without Internal Jargon**: Communicate clearly what the app is doing, what is supported, or why a limitation exists in plain user-facing language. Never expose internal engine names, worker/threading mechanics, storage engines, or library/API internals (avoid terms such as `Hybrid Engine`, `Native Rust Engine`, `JS Worker Pool`, `fast-path`, `bounded JS sandbox`, `rustls-tls`, `IndexedDB`, or `fetch()`).
2. **Keep It Purposeful & Concise**: Prefer short, clear phrasing that tells the user what they need to know (e.g., `"Dispatching request..."`, `"not saved across reloads"`) while retaining genuinely useful guidance (such as supported certificate formats or actionable next steps).
3. **Use Accurate Platform Labels**: Ensure platform badges and notices reflect actual runtime capabilities—use `Native app only` when supported on both Desktop and Android, reserve `Desktop only` / `Android only` for single-platform features, and say `Browser runtimes` in shared UI instead of assuming a single browser extension brand.
4. **Centralized UI Copy Catalog**: Place reusable user-facing UI messages in domain files under `packages/common/src/i18n/locales/en/` and consume them via `t()` (or `tRich()` with allowlisted tags/slots, never `dangerouslySetInnerHTML`) from `@airrest/common/i18n`. Update matching `i18n` stubs in `scripts/*.test.mjs` when migrating components.

## Backend Go Verification & Migration Hygiene

Whenever modifying Go code or SQL queries under `backend/`:

1. **Docker PostgreSQL Integration Tests**: Backend DB integration tests require `AIRREST_TEST_DATABASE_URL` pointing to a PostgreSQL test database (check running Docker containers if unset in shell).
2. **Full Go & Contract Verification**: Verify changes with:
   ```bash
   cd backend && go mod tidy -diff && go vet ./... && go test -count=1 ./...
   ```
   and run `npm run test:api-contract-parity` from the repository root.
3. **Immutable Historical Migrations**: Never modify or delete existing SQL migrations in `backend/core/repository/migrations/`—always add new sequential migrations when schema changes are required.






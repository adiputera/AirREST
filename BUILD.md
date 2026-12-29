# AirREST Build & Deployment Guide

> Comprehensive guide for building, packaging, running, and deploying AirREST across all supported target platforms: **Google Chrome Extension (Manifest V3)**, **Desktop Application (macOS, Windows, Linux)**, **Android Application (APK & AAB)**, **iOS Application (Xcode / IPA — manual local build)**, **AirREST Hub Portal**, and the **Go Synchronization Backend**.

---

## 📋 Table of Contents

- [Prerequisites](#-prerequisites)
- [1. Chrome Extension (Manifest V3)](#1-chrome-extension-manifest-v3)
  - [Build Targets](#build-targets)
  - [Building from Source](#building-from-source)
  - [Loading into Google Chrome](#loading-into-google-chrome)
  - [Local Development Server](#local-development-server)
- [2. Desktop Application (Tauri v2)](#2-desktop-application-tauri-v2)
  - [Development Mode](#development-mode)
  - [Building Native Installers](#building-native-installers)
  - [Desktop Auto-Updater & Code Signing](#desktop-auto-updater--code-signing)
  - [Automated Multi-OS Releases (GitHub Actions)](#automated-multi-os-releases-github-actions)
- [3. Android Application (Tauri v2)](#3-android-application-tauri-v2)
  - [Prerequisites & Environment Setup](#prerequisites--environment-setup)
  - [Android Development & Emulation](#android-development--emulation)
  - [Building Release APK & App Bundle (AAB)](#building-release-apk--app-bundle-aab)
  - [Release Signing & Versioning](#release-signing--versioning)
- [3b. iOS Application (Tauri v2)](#3b-ios-application-tauri-v2)
  - [iOS Prerequisites (macOS Only)](#ios-prerequisites-macos-only)
  - [Initializing the Xcode Project](#initializing-the-xcode-project)
  - [iOS Development & Simulator Builds](#ios-development--simulator-builds)
  - [Building Release Archive & IPA](#building-release-archive--ipa)
  - [Code Signing, Keychain, & App Transport Security](#code-signing-keychain--app-transport-security)
  - [Versioning & Distribution Notes](#versioning--distribution-notes)
- [4. AirREST Hub Management Portal](#4-airrest-hub-management-portal)
  - [Local Development](#local-development)
  - [Production Bundle](#production-bundle)
  - [Deploying to Vercel](#deploying-to-vercel)
- [5. Cloud Synchronization Backend (Go + PostgreSQL)](#5-cloud-synchronization-backend-go--postgresql)
  - [Local Development with Docker](#local-development-with-docker)
  - [Deploying to Vercel Serverless](#deploying-to-vercel-serverless)
  - [Database Migrations & Concurrency Safety](#database-migrations--concurrency-safety)
- [6. Environment Variables Reference](#6-environment-variables-reference)
  - [Backend Configuration (`backend/.env`)](#backend-configuration-backendenv)
  - [Hub Configuration (`apps/hub/.env`)](#hub-configuration-appshubenv)
  - [Native Desktop & Android Build Variables & Injection](#native-desktop--android-build-variables--injection)
- [7. Complete Scripts & Testing Reference](#7-complete-scripts--testing-reference)
  - [Workspace Root Scripts](#workspace-root-scripts)
  - [Automated Regression Test Matrix](#automated-regression-test-matrix)
  - [Backend Go Test Suite](#backend-go-test-suite)

---

## 🛠 Prerequisites

Before building AirREST, ensure your system has the following tools installed:

| Tool | Minimum Version | Required For |
|---|---|---|
| **Node.js** | `>= 20.0.0` | Extension, Hub, Native frontend, common package |
| **npm** | `>= 10.0.0` | Workspace dependency management |
| **Rust & Cargo** | `>= 1.77.0` | Tauri v2 Desktop, Android, and iOS targets |
| **Go** | `>= 1.22` (1.26 recommended) | Backend synchronization service |
| **Docker & Compose** | Latest | Local PostgreSQL database instance |
| **Android SDK / NDK** | API 36 / NDK 27 | Android APK & AAB builds |
| **Xcode & Command Line Tools** | macOS + Xcode 15+ (iOS 15.0+ deployment target) | iOS Simulator & IPA builds (manual local build only) |

---

## 1. Chrome Extension (Manifest V3)

The browser extension runs directly inside Chromium-based browsers (Google Chrome, Microsoft Edge, Brave, Arc, Opera) using Manifest V3 host permissions.

> [!TIP]
> If you prefer installing without building from source, install AirREST directly from the official [Chrome Web Store](https://chromewebstore.google.com/detail/airrest-rest-client/kpajbolnoepgalhoinilfdfpcmgbdlld).

### Build Targets

AirREST supports two distinct extension editions:

| Edition | Build Command | Output Directory | Description |
|---|---|---|---|
| **Offline Only** | `npm run build:offline` | `apps/extension/dist-offline/` | 100% offline mode with minimal permissions and local storage only. |
| **Full (Cloud + Offline)** | `npm run build` | `apps/extension/dist/` | Dual-mode edition with local storage and cloud team synchronization. |
| **Both Editions** | `npm run build:all-extensions` | `apps/extension/dist/` & `apps/extension/dist-offline/` | Builds both distribution packages simultaneously. |

### Building from Source

```bash
# Clone the repository
git clone https://github.com/adiputera/AirREST.git
cd AirREST

# Install all monorepo dependencies
npm install

# Build the Full extension
npm run build

# Or build the Offline-only edition
npm run build:offline
```

### Loading into Google Chrome

1. Open Google Chrome and navigate to `chrome://extensions/`.
2. Enable **Developer mode** using the toggle switch in the top-right corner.
3. Click the **Load unpacked** button.
4. Select the build output directory:
   - For Full edition: Select `apps/extension/dist/`.
   - For Offline edition: Select `apps/extension/dist-offline/`.
5. Pin the **AirREST** extension to your toolbar.

### Local Development Server

```bash
# Start Vite development server for Extension
npm run dev

# Or development server in offline mode
npm run dev:offline
```

---

## 2. Desktop Application (Tauri v2)

AirREST Desktop packages the studio as a lightweight native application powered by Tauri v2 with React 19 and a Rust core.

### Development Mode

```bash
# Run desktop client in development mode
npm run dev:desktop
# (Alias for npm run dev:native)
```

### Building Native Installers

```bash
# Compile native binary/installer for your current OS
npm run build:desktop
# (Alias for npm run build:native, outputs to apps/native/src-tauri/target/release/bundle/)
```

Supported installer packages generated per operating system:
- **macOS**: `.dmg` disk image and `.app` bundle (Apple Silicon `aarch64` and Intel `x86_64`).
- **Linux**: `.deb` (Debian/Ubuntu), `.rpm` (Fedora/RHEL), and `.AppImage`.
- **Windows**: `.msi` (WiX) and `.exe` (NSIS).

### Desktop Auto-Updater & Code Signing

The desktop auto-updater plugin (`@tauri-apps/plugin-updater`) is conditionally compiled when a public signature key is supplied. To build desktop releases with auto-update capabilities enabled:

```bash
TAURI_UPDATER_PUBLIC_KEY="<your-public-key-here>" npm run build:desktop
```

If omitted, updater checks log an informational warning and remain inactive without crashing the application. Releases are cryptographically signed using repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_UPDATER_PUBLIC_KEY`.

For a product variant, configure the desktop updater endpoint in the native Tauri build configuration and use the matching public key in CI. The endpoint is public distribution metadata; signing private keys and tenant credentials must remain in CI secrets and never in client configuration.

### Automated Multi-OS Releases (GitHub Actions)

The repository includes a cross-platform release workflow (`.github/workflows/desktop-release.yml`):
1. **Version Bump**: Run `npm run version:desktop -- <version>` (e.g. `npm run version:desktop -- 1.3.2`) to synchronize version strings across `package.json`, `tauri.conf.json`, `Cargo.toml`, and `apps/hub/package.json`.
2. **Git Tag Trigger**: Push a version tag matching `desktop-v*` or `v*`:
   ```bash
   git tag desktop-v1.3.2
   git push origin desktop-v1.3.2
   ```
3. **Manual Trigger**: Run the **Release AirREST (Desktop & Android)** workflow from the GitHub Actions tab (`workflow_dispatch`).
4. **Parallel Builds and Updater Publication**: Android and all four desktop targets build in parallel. Desktop jobs upload signed installers without writing `latest.json`. Once every desktop job succeeds, `publish-updater` generates one complete manifest from the release assets and their `.sig` files. Missing targets or invalid signatures fail the job before upload. Releases without updater signing configured skip this job. Workflow runs are serialized to prevent simultaneous releases from replacing the same manifest.

To repair an existing release without rebuilding installers (Node.js 22+):

```bash
node scripts/generate-updater-manifest.mjs --repo OWNER/REPO --tag v1.3.6 --output /tmp/latest.json
# After reviewing the manifest, upload with an authenticated GitHub CLI:
gh release upload v1.3.6 /tmp/latest.json --clobber --repo OWNER/REPO
```

The generator reads public releases without authentication. For a private or draft release, provide `GITHUB_TOKEN` or `GH_TOKEN` with repository contents read access. Upload requires contents write access. All four desktop targets and their original signatures must be present; Android assets are handled by the Android updater separately.

---

## 3. Android Application (Tauri v2)

The Android target shares the universal React application in `packages/common` with mobile-adapted popovers, native file picker dialogs, back-button handling, and an isolated QuickJS WebAssembly engine.

### Prerequisites & Environment Setup

1. Install Rust Android targets:
   ```bash
   rustup target add aarch64-linux-android x86_64-linux-android
   ```
2. Install Android Studio, Android SDK (API 36), Build Tools, and NDK (version 27 or later).
3. Export required environment variables in your shell profile:
   ```bash
   export ANDROID_HOME="$HOME/Android/Sdk"
   export NDK_HOME="$ANDROID_HOME/ndk/<version>"
   export JAVA_HOME="/path/to/jdk-17"
   export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
   ```

### Android Development & Emulation

```bash
# Launch Android dev server on a connected device or running emulator
npm run dev:android

# Build a debug APK for the x86_64 Android Emulator
npm run build:android:emulator
```

> [!TIP]
> When testing requests against a backend running on your development host machine, the Android Emulator uses `10.0.2.2` as the host loopback alias instead of `localhost`.

### Building Release APK & App Bundle (AAB)

```bash
# Build ARM64 Release APK (outputs to apps/native/src-tauri/gen/android/app/build/outputs/apk/)
npm run build:android

# Build ARM64 Android App Bundle (AAB) for Google Play distribution
npm run build:android:bundle
```

### Release Signing & Versioning

Supply all four environment variables to sign release APKs and AABs during Gradle builds:
- `AIRREST_ANDROID_KEYSTORE_PATH` (absolute path to `.jks` or `.keystore` file)
- `AIRREST_ANDROID_KEYSTORE_PASSWORD`
- `AIRREST_ANDROID_KEY_ALIAS`
- `AIRREST_ANDROID_KEY_PASSWORD`

With the variables exported, build signed artifacts from the repository root:
```bash
npm run --prefix apps/native tauri -- android build --apk --aab --target aarch64 --ci
```

Tauri automatically derives `versionCode` from `tauri.conf.json` using the formula `major * 1000000 + minor * 1000 + patch` (e.g., `1.3.2` becomes `1003002`).

---

## 3b. iOS Application (Tauri v2)

The iOS target shares the universal React application in `packages/common` with mobile-adapted layouts, native file pickers, an isolated QuickJS WebAssembly script engine, and Apple Protected Data Keychain storage (`apple-native-keyring-store`). Desktop-only features (mTLS client certificates, custom HTTP proxy, NTLM, OAuth loopback server, and desktop/Android updaters) are automatically disabled on iOS.

> [!NOTE]
> iOS builds are intentionally **not** wired into GitHub Actions releases yet. Build and sign iOS artifacts manually on a macOS machine with Xcode.

### iOS Prerequisites (macOS Only)

1. A Mac running macOS with **Xcode** (15 or later) and Xcode Command Line Tools installed:
   ```bash
   xcode-select --install
   sudo xcodebuild -license accept
   ```
2. Install the iOS Simulator runtime in Xcode (**Settings -> Components / Platforms -> iOS**).
3. Install **CocoaPods** (required by Tauri's generated Xcode workspace if prompted) and **ios-deploy** (optional, for physical device deploys):
   ```bash
   brew install cocoapods
   ```
4. Install the Rust iOS targets via `rustup`:
   ```bash
   # Physical devices (iPhone / iPad)
   rustup target add aarch64-apple-ios

   # Apple Silicon Mac Simulator (M1/M2/M3/M4)
   rustup target add aarch64-apple-ios-sim

   # Intel Mac Simulator (optional)
   rustup target add x86_64-apple-ios
   ```
5. Install monorepo dependencies:
   ```bash
   npm install
   ```

### Initializing the Xcode Project

`apps/native/src-tauri/gen/apple/` is **not** pre-generated in the repository (Tauri's `ios` CLI subcommand is only available on macOS). Generate the Xcode project once on your Mac:

```bash
# Set your 10-character Apple Developer Team ID (required for device signing)
export APPLE_DEVELOPMENT_TEAM="YOUR_TEAM_ID"

npm run ios:init
```

This creates `apps/native/src-tauri/gen/apple/` using the existing iOS app icons in `apps/native/src-tauri/icons/ios/`, bundle identifier `id.adiputera.airrest`, and `bundle.iOS.minimumSystemVersion: "15.0"` from `apps/native/src-tauri/tauri.conf.json`.

> [!TIP]
> Avoid committing `APPLE_DEVELOPMENT_TEAM` or personal signing certificates to `apps/native/src-tauri/tauri.conf.json`. Keep `developmentTeam` in the `APPLE_DEVELOPMENT_TEAM` environment variable or select your team locally inside Xcode. Build caches (`build/`, `DerivedData/`, `Externals/`, `xcuserdata/`, `*.ipa`, `*.xcarchive`) are already ignored in `.gitignore`.

### iOS Development & Simulator Builds

```bash
# Run on a connected iPhone/iPad or booted iOS Simulator with hot reload
npm run dev:ios

# Or explicitly target a simulator (Apple Silicon Mac)
npm run --prefix apps/native tauri -- ios dev --target aarch64-sim

# Build a debug app for the Apple Silicon iOS Simulator
npm run build:ios:sim

# Intel Mac Simulator debug build
npm run --prefix apps/native tauri -- ios build --debug --target x86_64
```

When testing against a backend running on your Mac from the iOS Simulator, `localhost` points to your Mac directly. On a physical device, use a LAN/reachable HTTPS URL.

### Building Release Archive & IPA

To build a release `.ipa` for a physical device:

```bash
export APPLE_DEVELOPMENT_TEAM="YOUR_TEAM_ID"

# Build ARM64 release (produces .ipa / archive under apps/native/src-tauri/gen/apple/build/)
npm run build:ios

# Optional: specify an explicit Xcode export method
npm run --prefix apps/native tauri -- ios build --target aarch64 --export-method app-store-connect
# Supported export methods: app-store-connect, release-testing, debugging
```

Alternatively, open the generated project directly in Xcode to archive, configure provisioning profiles, and distribute via TestFlight / App Store Connect / Ad-Hoc:

```bash
npm run --prefix apps/native tauri -- ios dev --open
# Or open apps/native/src-tauri/gen/apple/airrest.xcodeproj (or .xcworkspace) directly
```

To lock the iOS build to a self-hosted backend API URL (same injection variables as Desktop/Android):

```bash
export AIRREST_API_URL="https://api.example.com"
export AIRREST_ALLOW_CUSTOM_URL="false"
export APPLE_DEVELOPMENT_TEAM="YOUR_TEAM_ID"

npm run build:ios
```

### Code Signing, Keychain, & App Transport Security

- **Protected Credential Storage (Keychain)**: On iOS, AirREST stores cloud credentials using Apple's **Protected Data Keychain** via `apple-native-keyring-store` (`protected` feature). The app **must** be code-signed with a valid provisioning profile / development team; unsigned runs can fail with Keychain entitlement error `-34018`.
- **App Transport Security (ATS) for Plain `http://` APIs**: By default, iOS blocks plain `http://` requests (ATS). The repository includes `apps/native/src-tauri/Info.ios.plist` with `NSAllowsArbitraryLoads` enabled so AirREST can test non-HTTPS local, staging, and internal HTTP endpoints (Tauri merges `Info.ios.plist` automatically into the generated Xcode project). For App Store submissions, Apple requires justification for `NSAllowsArbitraryLoads`—if you only need local network HTTP testing, replace it with `NSAllowsLocalNetworking`.
- **File Import / Export**: AirREST uses the native iOS document picker via `tauri-plugin-dialog` and `tauri-plugin-fs` to import and export collections, environments, and reports through the Files app.

### Versioning & Distribution Notes

- **App Version**: `CFBundleShortVersionString` is synchronized from `apps/native/src-tauri/tauri.conf.json` (`version`).
- **Build Number (`CFBundleVersion`)**: For repeated TestFlight or App Store uploads of the same version, set `bundle.iOS.bundleVersion` in `apps/native/src-tauri/tauri.conf.json` (or increment the build number inside Xcode) before archiving.
- **Updates**: In-app self-updating is disabled on iOS; distribute updates via TestFlight, the App Store, or MDM/Ad-Hoc provisioning.
- **No Automated Release**: `.github/workflows/desktop-release.yml` only builds Desktop and Android artifacts. All iOS builds, signing, and distribution are performed manually.

---

## 4. AirREST Hub Management Portal

AirREST Hub is the companion web portal (`apps/hub/`) for team collaboration, member role delegation, and project administration.

### Local Development

```bash
# Start Hub dev server (http://localhost:5173)
npm run dev:hub

# Or from within apps/hub directory
cd apps/hub
npm run dev
```

### Production Bundle & Docker

```bash
# Build Hub for production (apps/hub/dist/)
npm run build:hub

# Or build the Nginx container image from repository root with optional overrides
docker build -f apps/hub/Dockerfile \
  --build-arg VITE_API_URL=https://api.example.com \
  --build-arg VITE_ALLOW_CUSTOM_URL=false \
  --build-arg VITE_BASE_PATH=/hub/ \
  -t airrest-hub:latest .
```

### Deploying to Vercel

1. In the [Vercel Dashboard](https://vercel.com/dashboard), import the repository.
2. In Project Settings:
   - **Root Directory**: Set to **`apps/hub`** *(not `hub`)*.
   - **Framework Preset**: **Vite**.
   - **Build Command**: `vite build` (auto-detected).
   - **Output Directory**: `dist` (auto-detected).
3. *(Optional)* Add Environment Variable:
   - `VITE_API_URL`: Your deployed backend URL (e.g. `https://api.yourdomain.com`). If omitted, defaults to `http://localhost:8080`.
4. SPA routing rewrites are pre-configured in `apps/hub/vercel.json`. Click **Deploy**.

---

## 5. Cloud Synchronization Backend (Go + PostgreSQL)

The backend provides cloud persistence, hierarchical RBAC, and Optimistic Concurrency Control (OCC) using Go and PostgreSQL.

### Local Development with Docker

```bash
cd backend

# Copy sample configuration
cp .env.example .env

# Generate a strong 32-byte JWT secret
openssl rand -hex 32

# Configure JWT_SECRET, SUPERADMIN_EMAIL, and SUPERADMIN_PASSWORD in backend/.env

# Start local PostgreSQL database
docker compose up -d postgres

# Start Go backend server (listens on :8080)
go run cmd/server/main.go
```

The server automatically applies database migrations from embedded SQL files and provisions the bootstrap Superadmin account on first launch.

### Deploying to Vercel Serverless

The Go backend natively runs as a Vercel Serverless Function via `@vercel/go`:
1. In the [Vercel Dashboard](https://vercel.com/dashboard), click **Add New...** -> **Project** and import this repository.
2. In Project Settings:
   - **Root Directory**: Set to **`backend`**.
   - **Framework Preset**: Auto-detected as **Other** or **Go**.
3. Configure Environment Variables:
   - `DATABASE_URL`: Cloud PostgreSQL connection string (with pooled connection and `?sslmode=require`).
   - `JWT_SECRET`: High-entropy signing key (minimum 32 characters).
   - `SUPERADMIN_EMAIL`: Initial Superadmin email.
   - `SUPERADMIN_PASSWORD`: Strong password (12–72 bytes).
   - `SKIP_MIGRATIONS`: Recommended `true` for Production (see migration strategy below).
4. Click **Deploy**. Incoming requests `/(.*)` are routed to `api/index.go` via `backend/vercel.json`.

### Database Migrations & Concurrency Safety

* **Transaction-Scoped Advisory Lock**: Boot migrations acquire `pg_advisory_xact_lock` per version, eliminating race conditions during simultaneous serverless cold starts.
* **Fail-Fast DDL**: Migrations use `lock_timeout = 5s` and `statement_timeout = 60s` to prevent blocking production queries.
* **Initialization Deadlines**: Serverless startup allows 20 seconds when `SKIP_MIGRATIONS=true`, and 120 seconds when migrations run.

---

## 6. Environment Variables Reference

### Backend Configuration (`backend/.env`)

| Variable | Required | Default / Example | Purpose |
|---|---|---|---|
| `PORT` | Optional | `8080` | Port for the HTTP server to listen on. |
| `DATABASE_URL` | **Yes** | `postgres://airrest:secret@localhost:5432/airrest_db?sslmode=disable` | PostgreSQL connection string. |
| `JWT_SECRET` | **Yes** | Generated 32+ character hex string | High-entropy signing key for HS256 JWT tokens. |
| `JWT_EXPIRATION_HOURS` | Optional | `72` | Access token lifespan in hours. |
| `JWT_REFRESH_EXPIRATION_DAYS` | Optional | `30` | Rolling refresh token lifespan in days. |
| `SUPERADMIN_EMAIL` | First startup | User-supplied email | Email for initial Superadmin account. |
| `SUPERADMIN_PASSWORD` | First startup | User-supplied password (12–72 bytes) | Password for initial Superadmin account. |
| `SUPERADMIN_NAME` | Optional | `Super Administrator` | Display name for initial Superadmin account. |
| `DB_MAX_CONNS` | Optional | `25` (Docker) / `4` (Vercel) | Maximum concurrent connections in `pgxpool`. |
| `DB_MIN_CONNS` | Optional | `2` (Docker) / `1` (Vercel) | Minimum idle connections in `pgxpool`. |
| `SKIP_MIGRATIONS` | Optional | `false` | Skips database migrations on startup when set to `true`. |
| `ALLOWED_ORIGINS` | Optional | `http://localhost:*,http://127.0.0.1:*,https://*` | Comma-separated CORS origin patterns. Automatically enables `CORS_ALLOW_CREDENTIALS` unless explicitly set to `false`. |
| `CORS_ALLOW_CREDENTIALS` | Optional | `false` | Explicitly toggles `Access-Control-Allow-Credentials` (`true`/`1` or `false`/`0`). |
| `MAX_CLOUD_REPORTS_PER_SCOPE` | Optional | `50` | Maximum stored cloud reports per workspace/project per kind (`1..500`). |
| `MAX_CLOUD_REPORT_BYTES` | Optional | `4194304` (4 MiB) | Maximum uncompressed report JSON payload size in bytes (`65536..16777216`). |
| `MAX_CLOUD_REPORT_GZIP_BYTES` | Optional | `2097152` (2 MiB) | Maximum gzip-compressed report upload request size in bytes (`32768..4194304`). |
| `RETENTION_DAYS` | Optional | `90` | Days after soft delete before scheduled permanent purge (`1..3650`). |
| `RECEIPT_RETENTION_DAYS` | Optional | `30` | Days before pruning expired idempotency receipts (`1..3650`). |
| `AUDIT_LOG_RETENTION_DAYS` | Optional | `365` | Days before pruning old security audit logs (`1..3650`). |
| `CRON_SECRET` | Optional | — | Shared 32+ character secret required in `X-Cron-Secret` when calling retention cleanup endpoints. |

### Hub Configuration (`apps/hub/.env`)

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `VITE_API_URL` | Optional | `http://localhost:8080` | Backend API URL for the Hub web management client. |
| `VITE_ALLOW_CUSTOM_URL` | Optional | `true` | Allows users to edit/switch the backend API URL in Login/Navbar. Set to `false` to lock Hub to `VITE_API_URL`. |
| `VITE_BASE_PATH` | Optional | `/` | Base URL path when hosting Hub under a subpath ingress (e.g., `/hub/`). |

### Native Desktop & Android Build Variables & Injection

`apps/native/` compiles frontend Vite defines, Rust compile-time macros, Tauri bundle settings, and Android Gradle `BuildConfig` fields. All overrides are **optional**—omitting them produces the standard upstream GitHub Releases build with customizable backend URLs enabled.

#### 1. Shared Frontend & Distribution Composition (`apps/native/vite.config.ts`)

Injected into the WebView bundle at `npm run build` / `tauri build` time via process environment variables:

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `AIRREST_API_URL` | Optional | — | Fixed or prefilled backend API URL (`https://...`, or `http://localhost:*` in local dev; no credentials, query, or fragment). |
| `AIRREST_ALLOW_CUSTOM_URL` | Optional | `true` | Set to `false` to lock Cloud Sign-In to `AIRREST_API_URL` and hide the server URL editor. Requires `AIRREST_API_URL` when `false`. |
| `AIRREST_ANDROID_RELEASE_REPOSITORY` | Optional | `adiputera/AirREST` *(when `AIRREST_ANDROID_UPDATE_ENDPOINT` is unset)* | GitHub `owner/repository` source for Android update checks. |
| `AIRREST_ANDROID_UPDATE_ENDPOINT` | Optional | — | Self-hosted HTTPS JSON endpoint for Android update checks (takes precedence over `AIRREST_ANDROID_RELEASE_REPOSITORY` when set). |
| `AIRREST_RELEASE_PAGE_URL` | Optional | — | Self-hosted HTTPS release/landing page URL whose origin is added to the Desktop post-install changelog URL allowlist. |

#### 2. Desktop Updater & Signing Variables

| Variable | Required | Default | Injected Into | Purpose |
|---|---|---|---|---|
| `TAURI_UPDATER_PUBLIC_KEY` | For auto-updates | — | `tauri.conf.json` + Rust (`option_env!`) | Base64-encoded minisign public key used to verify Desktop update bundles. |
| `TAURI_UPDATER_ENDPOINT` | Optional | GitHub Releases `latest.json` | `tauri.conf.json` (via `configure-tauri-updater.mjs`) | Comma-separated HTTPS endpoint(s) for Desktop updater manifests; supports Tauri placeholders (`{{target}}`, `{{arch}}`, `{{current_version}}`). |
| `TAURI_SIGNING_PRIVATE_KEY` | For signed updates | — | Tauri CLI (`tauri build` / `signer sign`) | Private minisign key used during release builds to sign Desktop installers and `.sig` files. |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Optional | `""` | Tauri CLI | Passphrase for `TAURI_SIGNING_PRIVATE_KEY` (if encrypted). |

#### 3. Android Signing & Native Allowlist Variables (`apps/native/src-tauri/gen/android/app/build.gradle.kts`)

| Variable | Required | Default | Injected Into | Purpose |
|---|---|---|---|---|
| `AIRREST_ANDROID_ALLOWED_RELEASE_ORIGINS` | Self-hosted Android | `""` *(GitHub mode)* | Android `BuildConfig` | Comma-separated bare HTTPS origins (e.g., `https://hub.example.com`) allowed when opening release pages externally. Must be paired with `AIRREST_ANDROID_ALLOWED_DOWNLOAD_ORIGINS`. |
| `AIRREST_ANDROID_ALLOWED_DOWNLOAD_ORIGINS` | Self-hosted Android | `""` *(GitHub mode)* | Android `BuildConfig` | Comma-separated bare HTTPS origins (e.g., `https://storage.example.com`) allowed for direct `.apk` downloads. Must be paired with `AIRREST_ANDROID_ALLOWED_RELEASE_ORIGINS`. |
| `AIRREST_ANDROID_KEYSTORE_PATH` | Release signing | — | Android Gradle `signingConfigs` | Path to `.jks` / `.keystore` file. |
| `AIRREST_ANDROID_KEYSTORE_PASSWORD` | Release signing | — | Android Gradle `signingConfigs` | Keystore password. |
| `AIRREST_ANDROID_KEY_ALIAS` | Release signing | — | Android Gradle `signingConfigs` | Signing key alias. |
| `AIRREST_ANDROID_KEY_PASSWORD` | Release signing | — | Android Gradle `signingConfigs` | Signing key password. |

#### How to Inject Native Build Variables

All variables are read from the shell/CI process environment—no source files need to be committed with environment-specific URLs or secrets.

**A. Upstream / Default Desktop Build (GitHub Releases):**
```bash
export TAURI_UPDATER_PUBLIC_KEY="<base64-minisign-pubkey>"
export TAURI_SIGNING_PRIVATE_KEY="<minisign-private-key>"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""

node scripts/configure-tauri-updater.mjs
npm run build:desktop
```

**B. Self-Hosted / Locked-Backend Desktop Build:**
```bash
export AIRREST_API_URL="https://api.example.com"
export AIRREST_ALLOW_CUSTOM_URL="false"
export AIRREST_RELEASE_PAGE_URL="https://hub.example.com"
export TAURI_UPDATER_PUBLIC_KEY="<base64-minisign-pubkey>"
export TAURI_UPDATER_ENDPOINT="https://hub.example.com/api/v1/releases/desktop/latest.json"
export TAURI_SIGNING_PRIVATE_KEY="<minisign-private-key>"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""

# Writes bundle.createUpdaterArtifacts=true, plugins.updater.pubkey, and endpoints into tauri.conf.json
node scripts/configure-tauri-updater.mjs
npm run build:desktop
```
> [!TIP]
> `scripts/configure-tauri-updater.mjs` also accepts CLI flags (`--pubkey`, `--endpoints`, `--config <path>`) and preserves Tauri v2 template tokens (`{{target}}`, `{{arch}}`, `{{current_version}}`) verbatim without URL-encoding braces. In local working trees, avoid committing modified `apps/native/src-tauri/tauri.conf.json` endpoints/pubkeys back to upstream.

**C. Self-Hosted / Locked-Backend Android Release Build:**
```bash
export AIRREST_API_URL="https://api.example.com"
export AIRREST_ALLOW_CUSTOM_URL="false"
export AIRREST_ANDROID_UPDATE_ENDPOINT="https://hub.example.com/api/v1/releases/latest"
export AIRREST_ANDROID_ALLOWED_RELEASE_ORIGINS="https://hub.example.com"
export AIRREST_ANDROID_ALLOWED_DOWNLOAD_ORIGINS="https://storage.example.com"
export AIRREST_ANDROID_KEYSTORE_PATH="/path/to/release.keystore"
export AIRREST_ANDROID_KEYSTORE_PASSWORD="<keystore-password>"
export AIRREST_ANDROID_KEY_ALIAS="<key-alias>"
export AIRREST_ANDROID_KEY_PASSWORD="<key-password>"

npm run --prefix apps/native tauri -- android build --apk --target aarch64 --ci
```

Product variants should use `@airrest/common/configuration` to validate backend URL, auth provider ID, workspace edition, and update source at their composition root. Backend URLs must be HTTPS outside loopback development; credentials, query data, and fragments are rejected.

---

## 7. Complete Scripts & Testing Reference

### Workspace Root Scripts

| Command | Target / Description |
|---|---|
| `npm run dev` | Runs Vite dev server for Chrome Extension |
| `npm run dev:offline` | Runs Vite dev server in offline-only mode |
| `npm run build` | Builds Full Chrome Extension (`apps/extension/dist/`) |
| `npm run build:offline` | Builds Offline Chrome Extension (`apps/extension/dist-offline/`) |
| `npm run build:all-extensions` | Compiles both Chrome Extension editions |
| `npm run dev:desktop` | Runs Tauri v2 Desktop client in development mode |
| `npm run build:desktop` | Compiles Tauri v2 native desktop installers |
| `npm run dev:android` | Runs Android app in development mode on device/emulator |
| `npm run build:android` | Builds ARM64 release APK |
| `npm run build:android:bundle` | Builds ARM64 release Android App Bundle (AAB) |
| `npm run build:android:emulator` | Builds debug APK for x86_64 emulator |
| `npm run ios:init` | Initializes the iOS Xcode project in `apps/native/src-tauri/gen/apple/` (macOS only) |
| `npm run dev:ios` | Runs iOS app in development mode on simulator/device (macOS only) |
| `npm run build:ios` | Builds ARM64 iOS release app / IPA (macOS only, manual signing) |
| `npm run build:ios:sim` | Builds debug iOS app for Apple Silicon Simulator (macOS only) |
| `npm run dev:hub` | Runs Vite dev server for AirREST Hub |
| `npm run build:hub` | Builds production bundle for AirREST Hub (`apps/hub/dist/`) |
| `npm run build:all` | Compiles Extension, Offline Extension, and Hub |
| `npm run typecheck` | Validates TypeScript types across `packages/common`, `apps/extension`, `apps/hub`, and `apps/native` |
| `npm run lint` | Runs ESLint validation across all monorepo packages |
| `npm run test:all` | **Executes full automated regression test suite** (19 suites) |

### Automated Regression Test Matrix

Individual regression test suites can be executed independently:

```bash
# Security & Client Policies
npm run test:security-clients
npm run test:feature-policy

# Chrome Extension Specifics
npm run test:extension-lifecycle
npm run test:extension-storage
npm run test:extension-fetcher

# Native & Android Targets
npm run test:desktop-sandbox
npm run test:desktop-transport
npm run test:desktop-updater
npm run test:tauri-files
npm run test:android-back
npm run test:android-update
npm run test:tauri-http-scope

# Shared UI & Core Logic
npm run test:theme
npm run test:payload-builder
npm run test:tab-response-cache
npm run test:sidebar-search
npm run test:sidebar-dropdown-placement
npm run test:scope-switcher-placement
npm run test:path-variables
npm run test:request-collapse
npm run test:collection-permission
npm run test:collection-sync-retry
npm run test:environment-draft-sync
npm run test:cloud-compression
npm run test:hub
```

### Backend Go Test Suite

```bash
cd backend

# Run all unit tests
go test -v ./...

# Run integration tests against a disposable PostgreSQL instance
docker run --rm -d --name airrest-test-db \
  -e POSTGRES_HOST_AUTH_METHOD=trust \
  -e POSTGRES_DB=airrest_test \
  -p 127.0.0.1:55432:5432 postgres:16-alpine

AIRREST_TEST_DATABASE_URL='postgres://postgres@127.0.0.1:55432/airrest_test?sslmode=disable' \
  go test -race -count=1 ./...

docker stop airrest-test-db
```

# AirREST Backend Synchronization Service

> High-performance, lightweight Go backend for team collaboration, multi-workspace data synchronization, and fine-grained Role-Based Access Control (RBAC) in AirREST.

---

## 🚀 Overview

The AirREST Go backend provides cloud persistence and synchronization for AirREST while adhering to a lean, stateless REST architecture:
- **Zero WebSockets Overhead**: Synchronizes through 4 explicit triggers (app launch, item creation, manual save, and sync button).
- **Optimistic Concurrency Control (OCC)**: Validates `base_version` and returns `409 Conflict` with the latest remote version when concurrent edits occur.
- **Tombstone Deltas**: Soft deletes (`deleted_at`) ensure deleted requests never reappear as zombie items upon synchronization.
- **Hierarchical RBAC**: Strict separation between system-wide **Superadmin**, **Access Manager (UAM)**, **Auditor (Read-Only Compliance)**, **Admin**, and **User** roles, **Team Admin** / **Member** roles, and project-level **Project Admin**, **Maintainer**, **Contributor**, and **Reader** roles.
- **Project Isolation**: Team members only see and access projects to which they are explicitly assigned; unassigned projects remain completely invisible.

---

## 📜 API Contract & Multi-Language Re-Implementation

AirREST defines an explicit, technology-agnostic **API Contract** so anyone can re-implement the backend service in any programming language or framework (e.g. Node.js/TypeScript, Python, Java, C#, Rust, PHP) with 100% plug-and-play compatibility with both the Chrome Extension and Web Hub:

- **OpenAPI 3.1.0 Contract**: [`openapi.yaml`](openapi.yaml) and [`openapi.json`](openapi.json)
- **Detailed Re-Implementation Guide**: [`API_CONTRACT.md`](API_CONTRACT.md) (Complete guide on Envelope pattern, OCC, Tombstones, Silent Rolling Refresh, RBAC, and CORS)
- **Test Collection**: [`airrest_api_collection.json`](airrest_api_collection.json) (Postman / AirREST importable collection)
- **Code Generation**: Easily scaffold server interfaces via `@openapitools/openapi-generator-cli` for Spring Boot, FastAPI, NestJS, ASP.NET Core, Axum, etc.

---

## 🛠️ Tech Stack

- **Language**: Go 1.26
- **Routing**: [go-chi/chi/v5](https://github.com/go-chi/chi)
- **Database**: PostgreSQL 16 with [pgx/v5](https://github.com/jackc/pgx) connection pool
- **Authentication**: JWT (`golang-jwt/jwt/v5`) + `golang.org/x/crypto/bcrypt`
- **Migrations**: Embedded SQL schema migrations (`embed.FS`)

---

## ⚙️ Environment Variables & Security

> [!CAUTION]
> **Never commit `.env` or production secrets to Git!**
> Active `.env` files are ignored by git via `.gitignore` (`.env`, `.env.*`, `*.env`). Only sanitized template files like `.env.example` are tracked in version control. Always configure production secrets via your hosting provider's dashboard (e.g. Vercel Project Settings) or secure environment injection.

To configure local development, copy `.env.example` to `.env`:

```bash
cp .env.example .env
openssl rand -hex 32
```

Set `JWT_SECRET` to the generated value and supply your own bootstrap email/password before starting. Missing, obvious weak, and example signing keys are rejected. If a superadministrator already exists, bootstrap credentials may be omitted; startup does not reset existing accounts.

### Configuration Reference

| Variable | Required | Default / Example | Purpose |
|---|---|---|---|
| `PORT` | Optional | `8080` | Port for the HTTP server to listen on. |
| `DATABASE_URL` | **Yes** | `postgres://airrest:airrest_secret_password@localhost:5432/airrest_db?sslmode=disable` | PostgreSQL connection string. For Vercel Serverless, use a pooled connection string with `?sslmode=require`. |
| `JWT_SECRET` | **Yes** | No default; generate with `openssl rand -hex 32` | High-entropy signing key (minimum 32 characters) for HS256 JWT tokens. |
| `JWT_EXPIRATION_HOURS` | Optional | `1` | Access token lifespan in hours. |
| `JWT_REFRESH_EXPIRATION_DAYS` | Optional | `7` | Rolling refresh token lifespan in days. |
| `SESSION_OFFLINE_GRACE_MINUTES` | Optional | `60` | Default offline grace window in minutes before Soft Lock (`0` = strict; overridden once saved in Hub). |
| `SESSION_OFFLINE_HARD_WIPE_HOURS` | Optional | `24` | Default offline window in hours before Hard Wipe & cache purge (`0` = disabled; overridden once saved in Hub). |
| `SESSION_REQUIRE_ONLINE_ON_STARTUP` | Optional | `false` | Default startup policy requiring online verification before unlocking cloud workspace (overridden once saved in Hub). |
| `SUPERADMIN_EMAIL` | First startup | User-supplied email | Email for bootstrap Superadmin account created on first launch. |
| `SUPERADMIN_PASSWORD` | First startup | User-supplied unique password (12–72 bytes) | Password for bootstrap Superadmin account. |
| `SUPERADMIN_NAME` | Optional | `Super Administrator` | Display name for bootstrap Superadmin account. |
| `DB_MAX_CONNS` | Optional | `25` (Docker) / `4` (Vercel) | Maximum connections in `pgxpool`. |
| `DB_MIN_CONNS` | Optional | `2` (Docker) / `1` (Vercel) | Minimum idle connections in `pgxpool`. |
| `SKIP_MIGRATIONS` | Optional | `false` | Skip automatic boot schema migrations. Recommended `true` for Vercel **Production** (see [Migration Strategy on Vercel](#4-migration-strategy-on-vercel)). Also selects the initialization deadline: 20 s when skipped, 120 s when migrations may run. |
| `RELEASE_STORAGE_PROVIDER` | Release distribution | `auto` | Storage provider: `auto`, `none`, `public`, `azure_blob`, or a custom provider registered via `app.Options.ReleaseStorageRegistry`. |
| `RELEASE_STORAGE_BASE_URL` | Release distribution | Empty | Public HTTPS base URL for release artifacts (legacy alias: `AZURE_BLOB_BASE_URL`). |
| `RELEASE_STORAGE_CONTAINER` | Release distribution | Empty | Optional container name used to derive base URL for providers such as `azure_blob` (legacy alias: `AZURE_STORAGE_CONTAINER`). |
| `RELEASE_STORAGE_CONNECTION_STRING` | Release distribution | Empty | Optional provider connection string enabling 302 signed redirects (legacy alias: `BLOB_CONNECTION_STRING`). |
| `RELEASE_STORAGE_SIGNED_URL_TTL_MINUTES` | Release distribution | `15` | Signed download URL lifetime in minutes (`1..1440`; legacy alias: `RELEASE_STORAGE_SAS_TTL_MINUTES`). |
| `RELEASE_INTEGRITY_CHECK_ENABLED` | Release distribution | `true` | Enables ETag/SHA-256 verification for integrity-capable storage providers. |
| `RELEASE_INTEGRITY_CACHE_TTL_SECONDS` | Release distribution | `60` | In-memory cache TTL in seconds (`0..3600`) for download `HEAD`/`ETag` checks. |
| `RELEASE_INTEGRITY_HEAD_TIMEOUT_MS` | Release distribution | `3000` | Timeout in milliseconds (`250..30000`) for storage `HEAD` integrity probes. |
| `RELEASE_INTEGRITY_FOLLOW_REDIRECTS` | Release distribution | `false` | Allows HTTPS-only, SSRF-guarded redirects during integrity probes for non-private `public` providers (e.g., GitHub Releases). Private providers (`azure_blob`) always remain no-redirect. |
| `RELEASE_INTEGRITY_MAX_REDIRECTS` | Release distribution | `3` | Maximum redirect hops (`1..10`) followed when `RELEASE_INTEGRITY_FOLLOW_REDIRECTS=true`. |
| `RELEASE_DOWNLOAD_BASE_URL` | Release distribution | Request origin | Optional explicit public HTTPS API origin (e.g. `https://api.example.com`) used when emitting `/api/v1/releases/download/...` links in `/latest`, `desktop/latest.json`, and admin responses across all storage providers (`public`, `azure_blob`, and custom). |
| `RELEASE_PUBLIC_PAGE_URL` | Release distribution | Empty | Public Hub landing page URL returned in `release_url` for self-hosted release feeds. |
| `RELEASE_PUBLISHER_AUTH_MODE` | Release CI | `auto` | Auth mode for `X-Release-Token` on `POST /api/v1/internal/releases`: `auto` (prioritizes JWT over static token with a warning if both are set), `static`, `jwt`, or `disabled` (Superadmin Bearer JWT only). |
| `RELEASE_PUBLISHER_TOKEN` | Release CI | Empty | Optional high-entropy static secret accepted via `X-Release-Token` in `static` / `auto` mode. |
| `RELEASE_PUBLISHER_JWT_ALG` | Release CI | Empty | Short-lived JWT signing algorithm for `X-Release-Token`: `HS256` or `EdDSA` (`Ed25519`). |
| `RELEASE_PUBLISHER_JWT_SECRET` | Release CI | Empty | Required for `HS256`. High-entropy 32+ char secret strictly separate from login `JWT_SECRET`. |
| `RELEASE_PUBLISHER_JWT_PUBLIC_KEY` | Release CI | Empty | Required for `EdDSA`. Accepts PEM SPKI (literal newlines or `\n`-escaped), base64 SPKI DER, or base64 raw 32-byte Ed25519 public key. |
| `RELEASE_PUBLISHER_JWT_ISSUER` | Release CI | `airrest-release-ci` | Required JWT `iss` claim for release publisher tokens. |
| `RELEASE_PUBLISHER_JWT_AUDIENCE` | Release CI | `airrest-release-publisher` | Required JWT `aud` claim for release publisher tokens. |
| `RELEASE_PUBLISHER_JWT_MAX_TTL_SECONDS` | Release CI | `300` | Maximum allowed JWT lifetime (`exp - iat`) in seconds (`60..900`, `30s` clock skew tolerated). |


---

## 🐳 Quick Start with Docker

### 1. Start PostgreSQL
```bash
cd backend
docker compose up -d postgres
```

### 2. Run the Go Backend
```bash
go run cmd/server/main.go
```
The server will automatically apply all database migrations and bootstrap the initial Superadmin account if one does not already exist.

---

## ▲ Deploying to Vercel

The AirREST backend natively supports Vercel Serverless Functions via the `@vercel/go` runtime:

### 1. Vercel Project Configuration
1. In the [Vercel Dashboard](https://vercel.com/dashboard), click **Add New...** -> **Project** and import this repository.
2. In the **Configure Project** settings:
   - **Root Directory**: Click *Edit* and choose **`backend`**.
   - **Framework Preset**: Auto-detected as **Other** or **Go**.
3. Under **Environment Variables**, add:
   - `DATABASE_URL`: Cloud PostgreSQL connection string (see database recommendations below).
   - `JWT_SECRET`: Random 32+ character secret key.
   - `SUPERADMIN_EMAIL`: Initial Superadmin email (e.g. `admin@example.com`).
   - `SUPERADMIN_PASSWORD`: Strong password for the Superadmin account.
   - `SUPERADMIN_NAME`: Display name for the Superadmin.
4. Click **Deploy**.

### 2. How It Works on Vercel
- **Entrypoint**: `api/index.go` exports `func Handler(w http.ResponseWriter, r *http.Request)`.
- **Routing**: `vercel.json` rewrites all incoming traffic `/(.*)` to `/api/index.go`.
- **Serverless-Tuned Pooling**: When running on Vercel (`VERCEL=1`), `pgxpool` automatically switches to serverless-optimized bounds (`MaxConns: 4`, `MinConns: 1`) to maintain efficient PostgreSQL connection usage.
- **Cold-Start Lazy Init**: Database connections and router setup initialize on demand. Successful initialization is reused. Failed attempts retry after exponential backoff (1, 2, 4, 8, 16, then 30 seconds); requests during initialization/backoff receive `503` and `Retry-After: 1` with a `reason` field (`CONFIG_INVALID`, `DATABASE_UNAVAILABLE`, `MIGRATION_FAILED`, `BOOTSTRAP_FAILED`, ...). Attempts have a 20-second deadline, or 120 seconds when boot migrations are enabled. The raw cause is logged as `failed to initialize backend`.
- **Migrations Run Lazily**: Boot migrations execute on the first request that cold-starts an instance, not during build or deploy.

### 3. Recommended Cloud PostgreSQL
Because serverless functions scale dynamically, use a serverless-friendly PostgreSQL provider with transaction connection pooling:
- **Neon Serverless Postgres** (Native pooling, fast cold starts)
- **Supabase** (Use the Transaction Pooler connection string on port `6543`)
- **AWS Aurora Serverless / RDS with RDS Proxy**

### 4. Migration Strategy on Vercel
Boot migrations are concurrency-safe: each version runs in its own transaction guarded by a transaction-scoped advisory lock (`pg_advisory_xact_lock`, compatible with transaction poolers) and is re-checked in `schema_migrations` before it runs, so simultaneous cold starts apply each version exactly once. DDL uses `lock_timeout = 5s` and `statement_timeout = 60s`, so a migration blocked by live traffic fails fast and is retried instead of stalling production queries.

Recommended setup when Preview and Production share one database:

| Environment variable | Production | Preview |
|---|---|---|
| `SKIP_MIGRATIONS` | `true` | unset |
| `DATABASE_URL` | Pooled connection (e.g. port `6543`) | Direct connection (port `5432`), scoped to the release branch only |

Scope the Preview `DATABASE_URL` to the release branch (Vercel → Settings → Environment Variables → Preview → specific branch) so experimental branches cannot migrate the shared database.

Release flow:
1. Push or merge to the release branch; Vercel builds a Preview deployment.
2. Trigger a cold start: `curl https://<preview-deployment-url>/api/v1/health`.
3. Check the logs for `all database migrations up to date` (or a `MIGRATION_FAILED` reason in the 503 body).
4. Promote the deployment to Production.

> **Write backward-compatible migrations.** The schema changes before Production code is promoted, so the currently running release must keep working: add tables or nullable/defaulted columns freely; postpone renames and drops to a later release.

---

## 🧪 Running Tests

```bash
cd backend
go test -v ./...
```

Database integration suites (security, concurrent migrations, concurrent superadmin bootstrap) run when `AIRREST_TEST_DATABASE_URL` points to a disposable localhost database ending in `_test`; see [Disposable PostgreSQL regression suite](#disposable-postgresql-regression-suite).

---

## 📡 REST API Reference

### Health & Auth
- `GET /api/v1/health` — Service healthcheck
- `POST /api/v1/auth/register` — Register a new user account (returns 1-hour access token & 7-day rolling refresh token)
- `POST /api/v1/auth/login` — Authenticate and receive signed 1-hour access token & 7-day rolling refresh token
- `POST /api/v1/auth/refresh` — Exchange valid refresh token for a fresh access token and renewed rolling refresh token
- `GET /api/v1/auth/me` — Get authenticated user profile (`Bearer <token>`)
- `PUT /api/v1/auth/profile` — Update user display name and avatar URL
- `PUT /api/v1/auth/password` — Change user password (verifies current password)

### User Directory & Search
- `GET /api/v1/users/search?email=...` — Search registered users by email or name (for team/project member assignment)

### Private Workspaces
- `GET /api/v1/workspaces` — List user's private workspaces
- `POST /api/v1/workspaces` — Create a new private workspace
- `GET /api/v1/workspaces/{id}` — Get workspace details
- `PUT /api/v1/workspaces/{id}` — Update workspace name/description
- `DELETE /api/v1/workspaces/{id}` — Soft-delete private workspace and cascade tombstones to active collections, items, and environments (default workspace protected)

### Teams (`teams:create/delete` & Team Admin)
- `GET /api/v1/teams` — List accessible teams (`scope=management` default; `scope=workspace` for App/Extension)
- `POST /api/v1/teams` — Create team (*requires `teams:create`: `admin`, `access_manager`, or `superadmin`*)
- `GET /api/v1/teams/{id}` — Get team details
- `PUT /api/v1/teams/{id}` — Update team metadata (*requires `teams:manage_all` or Team Admin*)
- `DELETE /api/v1/teams/{id}` — Soft delete team and cascade soft-delete child projects (*requires `teams:manage_all`, or `teams:delete` + Team Admin*)
- `GET /api/v1/teams/{id}/members` — List team members
- `POST /api/v1/teams/{id}/members` — Add/update team member role (*Team Admin or `teams:manage_all`*)
- `DELETE /api/v1/teams/{id}/members/{userId}` — Remove member from team (*Team Admin or `teams:manage_all`*)

### Projects & Project Isolation
- `GET /api/v1/teams/{teamId}/projects` — List projects visible to user (unassigned projects are hidden)
- `POST /api/v1/teams/{teamId}/projects` — Create project in team (*Team Admin or `projects:manage_all`*)
- `GET /api/v1/projects/{id}` — Get project details
- `PUT /api/v1/projects/{id}` — Update project (*Project Admin, Team Admin, or `projects:manage_all`*)
- `DELETE /api/v1/projects/{id}` — Soft delete project (*Project Admin, Team Admin, or `projects:manage_all`*)
- `GET /api/v1/projects/{id}/members` — List assigned project members
- `POST /api/v1/projects/{id}/members` — Assign user to project with role (`admin`, `maintainer`, `contributor`, `reader`)
- `DELETE /api/v1/projects/{id}/members/{userId}` — Unassign member from project

- `GET /api/v1/collections?workspace_id={id}&project_id={id}&include_items={bool}` — List collections (returns lightweight metadata by default; full collection items fetched 1-by-1 via `/api/v1/collections/{id}` to prevent serverless payload limits)
- `POST /api/v1/collections` — Create collection (supports `min_role: 'admin' | 'maintainer' | 'contributor' | 'reader'`)
- `GET /api/v1/collections/{id}` — Get collection and active items (enforces `min_role` RBAC)
- `PUT /api/v1/collections/{id}` — Update collection (supports `base_version` OCC and `min_role`)
- `POST /api/v1/collections/{id}/move` — Move collection between projects in the same team or between workspace and project (requires `maintainer+` role and `collection:move` in source & target)
- `PUT /api/v1/collections/{id}/reorder` — Batch reorder and reparent folders and requests inside a collection
- `DELETE /api/v1/collections/{id}` — Soft delete collection (tombstone)
- `POST /api/v1/items` — Create request or folder item
- `GET /api/v1/items/{id}` — Get item details
- `PUT /api/v1/items/{id}` — Update item (returns `409 Conflict` + remote object if stale)
- `DELETE /api/v1/items/{id}` — Soft delete item (tombstone)

### Environments & Secrets
- `GET /api/v1/environments?workspace_id={id}&project_id={id}` — List scoped environments (automatically filtered by the caller's project role)
- `POST /api/v1/environments` — Create environment (supports `min_role: 'admin' | 'maintainer' | 'contributor' | 'reader'`)
- `GET /api/v1/environments/{id}` — Get environment details (enforces `min_role` RBAC)
- `PUT /api/v1/environments/{id}` — Update environment (supports `base_version` OCC and `min_role`)
- `DELETE /api/v1/environments/{id}` — Soft delete environment (tombstone)

### Stateless Delta & Batch Synchronization
- `GET /api/v1/sync/pull?workspace_id={id}&project_id={id}&since={timestamp}` — Pull additions, modifications, and tombstones
- `POST /api/v1/sync/push` — Batch push offline mutations with per-item OCC conflict reporting
- `POST /api/v1/sync/import-batch` — Claim and import existing offline LocalStorage collections into user's private workspace

### Superadmin, Compliance & Access Administration
- `GET /api/v1/admin/audit-logs?action=...&target_type=...&actor_id=...&target_id=...&team_id=...&project_id=...&before=...&limit=50` — List append-only administrative, membership, team/project CRUD, feature-policy, retention-cleanup, and resource boundary audit logs with resolved nested `actor`, `target`, and `scope` entities (*requires `audit:read`: `auditor` or `superadmin`*)
- `GET /api/v1/admin/audit-logs/filters` — List target type, action, actor, team, and project filter options derived from existing audit log entries (including soft-deleted entities) (*requires `audit:read`: `auditor` or `superadmin`*)
- `GET /api/v1/admin/feature-policy` — Read global feature controls (*requires `feature_policy:read`: `auditor` or `superadmin`*)
- `PUT /api/v1/admin/feature-policy` — Update global feature controls (*requires `system:settings`: `superadmin` only*)
- `GET /api/v1/admin/users?status=active|inactive|all` — List registered users filtered by account status (`active` default; `superadmin`, `access_manager`, and `auditor` see full directory; `admin` scoped to self, `created_by = self`, and active co-team members), including `last_login_at` and `last_token_refresh_at` activity timestamps
- `POST /api/v1/admin/users` — Provision new user (`admin` limited to `user`; `access_manager` limited to `user`/`admin`/`access_manager`; `superadmin` unlimited including `auditor` and `superadmin`)
- `PUT /api/v1/admin/users/{userId}` — Update user display name / avatar URL (`access_manager` non-`superadmin`/non-`auditor`, or `superadmin`)
- `PUT /api/v1/admin/users/{userId}/password` — Reset / change user password directly (`access_manager` non-`superadmin`/non-`auditor`, or `superadmin`)
- `PUT /api/v1/admin/users/{userId}/role` — Change user system role (`access_manager` non-`superadmin`/non-`auditor`, or `superadmin`)
- `DELETE /api/v1/admin/users/{userId}` — Deactivate (soft-delete) user account, revoke active sessions & team/project memberships, and preserve personal workspaces & historical audit metadata (`access_manager` non-`superadmin`/non-`auditor`, or `superadmin`)
- `POST /api/v1/admin/users/{userId}/reactivate` — Restore a deactivated user account (`409 Conflict` if an active account already uses the email; `access_manager` non-`superadmin`/non-`auditor`, or `superadmin`)
- `POST /api/v1/admin/retention/cleanup` — Purge soft-deleted entities (`teams`, `projects`, non-default `workspaces`, `collections`, `collection_items`, `environments`) older than `RETENTION_DAYS` (`90` default), expired idempotency receipts older than `RECEIPT_RETENTION_DAYS` (`30` default), and aged `security_audit_logs` older than `AUDIT_LOG_RETENTION_DAYS` (`365` default), excluding `users`. Accepts Superadmin Bearer JWT or optional `X-Cron-Secret` header (`CRON_SECRET`), and supports `{ "dry_run": true, "batch_size": 500 }`.

### Scheduled Retention Cleanup (AKS CronJob Example)

Configure optional environment variables on the backend:
- `RETENTION_DAYS=90` (`1..3650`, default `90`)
- `RECEIPT_RETENTION_DAYS=30` (`1..3650`, default `30`)
- `AUDIT_LOG_RETENTION_DAYS=365` (`1..3650`, default `365`)
- `CRON_SECRET` (optional 32+ char high-entropy secret for `X-Cron-Secret` server-to-server invocation)

Example Kubernetes / AKS `CronJob` using Superadmin login -> Bearer token -> cleanup (or replace the login step with `-H "X-Cron-Secret: $CRON_SECRET"` when `CRON_SECRET` is configured):

```yaml
apiVersion: batch/v1
kind: CronJob
metadata:
  name: airrest-retention-cleanup
spec:
  schedule: "0 2 * * *"
  concurrencyPolicy: Forbid
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: OnFailure
          containers:
            - name: retention-cleanup
              image: curlimages/curl:8.10.1
              env:
                - name: API_BASE_URL
                  value: "https://airrest-api.example.com"
                - name: CRON_ADMIN_EMAIL
                  valueFrom:
                    secretKeyRef:
                      name: airrest-cron-secret
                      key: email
                - name: CRON_ADMIN_PASSWORD
                  valueFrom:
                    secretKeyRef:
                      name: airrest-cron-secret
                      key: password
              command:
                - /bin/sh
                - -ec
                - |
                  TOKEN=$(curl -fsS -X POST "${API_BASE_URL}/api/v1/auth/login" \
                    -H "Content-Type: application/json" \
                    -d "{\"email\":\"${CRON_ADMIN_EMAIL}\",\"password\":\"${CRON_ADMIN_PASSWORD}\"}" \
                    | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
                  test -n "$TOKEN"
                  curl -fsS -X POST "${API_BASE_URL}/api/v1/admin/retention/cleanup" \
                    -H "Authorization: Bearer ${TOKEN}" \
                    -H "Content-Type: application/json" \
                    -d '{"dry_run":false}'
```

---

## 📦 Quick Test in AirREST / Postman

A pre-configured collection is included: `backend/airrest_api_collection.json`.
1. Open AirREST (or Postman).
2. Click **Import** and select `backend/airrest_api_collection.json`.
3. Set your environment variable `baseUrl` to `http://localhost:8080`.
4. Run `Superadmin Login` — the authentication token will be automatically saved to your active environment!


## Security upgrade and limits

- Apply `005_user_token_version.sql` before starting the updated backend when `SKIP_MIGRATIONS=true`. Automatic migrations otherwise apply it on startup. Existing sessions must sign in again after deployment.
- Apply `006_standardize_default_workspaces.sql` to standardize legacy default private workspaces (`Superadmin Workspace`, `My Workspace`, `Personal Workspace`) to `Default Workspace` when `SKIP_MIGRATIONS=true`. Automatic migrations apply it on startup.
- Apply `029_app_releases.sql` and `030_release_asset_download_count.sql` before starting the updated backend when `SKIP_MIGRATIONS=true` if you use self-hosted Desktop & Android release feeds (`GET /api/v1/releases/latest`, `GET /api/v1/releases/desktop/latest.json`, `GET /api/v1/releases/download/{version}/{fileName}`, `POST /api/v1/internal/releases`, and `/api/v1/admin/releases*`). Automatic migrations apply them on startup.
- **Release publisher key generation (`scripts/publish-release.mjs` & backend):**
  - Separate `HS256` secret (never reuse `JWT_SECRET`):
    ```bash
    openssl rand -hex 32
    ```
  - Asymmetric `EdDSA` (`Ed25519`) keypair (keep private key in CI only, put public key in backend `RELEASE_PUBLISHER_JWT_PUBLIC_KEY`):
    ```bash
    openssl genpkey -algorithm ED25519 -out release-publisher.key
    openssl pkey -in release-publisher.key -pubout -out release-publisher.pub
    ```
- Password updates atomically increment `users.token_version`. Access and refresh tokens with an old or missing version return `401`; self-service password changes return replacement tokens for the current device, while administrator resets revoke every target-user session. Requests authenticated before a reset may finish.
- If old default credentials were used, rotate both the signing key and administrator password. Startup validation does not repair existing credentials.
- Requests are limited to 4 MiB, 16 concurrent handlers per instance, and 300 seconds (5 minutes). Oversize requests return `413`; saturation returns `503 SERVER_BUSY` with `Retry-After: 1`; expiration returns `503 REQUEST_TIMEOUT`. Proxy limits may be smaller.
- Sync push accepts at most 500 total mutations. Import accepts at most 100 collections, 5,000 total items, and 32 item levels. Limit failures return `413 BATCH_LIMIT_EXCEEDED` before any writes. The extension imports multiple selected collections as separate atomic requests and reports partial progress; split or flatten an individual oversized collection before importing it.
- Contributors may author and remove requests/folders, but cannot delete collections/environments or move collections. Moves require `collection:move` on both project scopes, ownership for private scopes, and the collection's `min_role` in each project.

### Disposable PostgreSQL regression suite

Use a new local database whose name ends in `_test`, never an application database. For example:

```bash
docker run --rm -d --name airrest-security-tests -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=airrest_audit_test -p 127.0.0.1:55432:5432 postgres:16-alpine
AIRREST_TEST_DATABASE_URL='postgres://postgres@127.0.0.1:55432/airrest_audit_test?sslmode=disable' go test -race -count=1 ./...
docker stop airrest-security-tests
```

The suite creates and removes a unique schema and uses a one-connection application pool. Without `AIRREST_TEST_DATABASE_URL`, integration tests explicitly skip; unit tests still run.

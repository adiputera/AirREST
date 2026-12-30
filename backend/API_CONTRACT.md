# AirREST Backend API Contract & Re-Implementation Guide

> **Formal Specification & Interoperability Contract** for implementing a fully compatible AirREST Cloud Backend in any programming language or framework (Go, Node.js/TypeScript, Python, Java, C#, Rust, PHP, etc.).

---

## 🎯 Purpose & Scope

This specification defines the complete contract required for a backend service to integrate seamlessly with:
1. **AirREST Chrome Extension** (Manifest V3 DevTools & Popup REST client)
2. **AirREST Hub** (Team & Workspace web administration portal)

If you reimplement this backend in another tech stack (e.g., Python/FastAPI, TypeScript/NestJS, Java/Spring Boot, C#/ASP.NET Core, Rust/Axum, PHP/Laravel), **as long as your service satisfies this contract, both the Chrome Extension and Hub will work with zero code changes.**

### Available Contract Files

| File | Format | Description |
|---|---|---|
| [openapi.yaml](openapi.yaml) | YAML (OpenAPI 3.1.0) | Standard machine-readable OpenAPI 3.1.0 specification. |
| [openapi.json](openapi.json) | JSON (OpenAPI 3.1.0) | JSON equivalent for tools, linters, and code generators. |
| [airrest_api_collection.json](airrest_api_collection.json) | Postman v2.1 | Pre-configured request collection for testing and QA. |

---

## 🏛️ Core Architectural Protocols

### 1. Unified Response Envelope
Every response from the backend (both success and error) MUST follow the Envelope structure.

#### Success Response (HTTP 200 / 201)
```json
{
  "success": true,
  "data": { ... }
}
```
*Note: In the client codebase (`cloudApi.ts`), `unwrapData(json)` specifically checks for `json.data`. Always nest your payload inside `"data"`. For list and collection endpoints, empty results MUST return an empty array `"data": []`, never `"data": null`.*

#### Error Response (HTTP 400, 401, 403, 404, 500)
```json
{
  "success": false,
  "error": "Descriptive human-readable error message",
  "code": "ERROR_CODE_STRING"
}
```

#### Optimistic Concurrency Conflict (HTTP 409 Conflict)
```json
{
  "success": false,
  "error": "conflict: item has been modified by another user",
  "code": "CONFLICT",
  "data": { ...latest_server_version_of_entity... }
}
```

---

### 2. CORS Configuration
Cloud requests from the packaged Chrome Extension are issued by an extension page with declared host permissions; the script sandbox only executes local scripts and does not call this API. AirREST Hub remains a Web SPA and is subject to browser CORS.

The bundled backend config accepts the following web origins by default:
- **Allowed Origins**: `http://localhost:*`, `http://127.0.0.1:*`, and `https://*` (overridable via `ALLOWED_ORIGINS`).
- **Allowed Methods**: `GET, POST, PUT, PATCH, DELETE, OPTIONS`
- **Allowed Headers**: `Accept, Authorization, Content-Type, Content-Encoding, X-CSRF-Token`
- **Exposed Headers**: `Link`
- **Allow Credentials**: `false` by default (automatically `true` when `ALLOWED_ORIGINS` is configured with explicit origins, or overridden via `CORS_ALLOW_CREDENTIALS`)
- **Preflight Max Age**: `300` seconds (5 minutes)

Deployments that expose the API to other web origins must configure and test those origins deliberately. Do not add the sandbox's opaque `null` origin: it is not a cloud transport context.

---

### 3. Authentication & Silent Rolling Refresh

The default backend and this contract use bearer JWTs. A custom Studio auth provider may instead authenticate through a separately configured cookie-backed proxy or replacement authenticator. That deployment must provide its own cookie, CSRF, and session lifecycle; the default backend and this collection do not implement cookie authentication. For a tokenless provider, Studio verifies the returned identity through `/api/v1/auth/me` before opening its owner-specific cache.

Backend hosts can select a request authenticator with `app.NewWithOptions` and `AuthenticatorFactory`; `app.New` retains the default password/JWT implementation. Replacement authenticators return a local application user, and the existing resource authorization rules remain in force.

1. **Bearer JWT Token**:
   - Headers: `Authorization: Bearer <access_token>`
   - Algorithm: `HS256`
   - Payload claims must include:
     - `user_id`: User UUID
     - `email`: User email string
     - `role`: System role (`superadmin`, `access_manager`, `admin`, `auditor`, or `user`)
     - `token_type`: `access` for access JWTs, `refresh` for refresh JWTs
     - `token_version`: Nonnegative int64 matching the user database record; missing claims are invalid
     - `iss`: `airrest-api`
     - `iat`: Issued-at timestamp (included in issued tokens)
     - `exp`: Required Unix expiration timestamp (access default: 1 hour)

2. **Rolling Refresh Token**:
   - Returned upon login / refresh as `refresh_token`: an HS256 JWT with `token_type: refresh`, issuer `airrest-api`, user identity, session version, and a 7-day expiration.
   - Refresh tokens are not stored in the database and are not single-use. Renewal issues a new token pair without invalidating the previous refresh JWT.

3. **Silent Refresh Protocol**:
   - Clients proactively refresh expired or near-expiry (`< 2 minutes` remaining) access tokens when a refresh token is present, and fall back to calling refresh immediately when encountering an HTTP `401 Unauthorized` response on any authenticated call:
     ```http
     POST /api/v1/auth/refresh
     Content-Type: application/json

     {
       "refresh_token": "..."
     }
     ```
   - If valid, the server returns a new access token and a renewed rolling refresh token:
     ```json
     {
       "success": true,
       "data": {
         "user": { ... },
         "token": "new-access-token",
         "refresh_token": "new-rolling-refresh-token",
         "expires_at": "2026-10-25T09:00:00Z"
       }
     }
     ```
   - The client then automatically retries the initial failed request with the new token. Rejected refresh (401/403) or a rejected retry clears tokens and returns to sign-in. Temporary network/5xx failures do not sign users out while the refresh token remains valid; if a JWT refresh token is locally expired (`exp <= now`), clients evict immediately without waiting for network recovery.

4. **Account-wide session revocation**:
   - Add `users.token_version BIGINT NOT NULL DEFAULT 0`; keep this internal field out of user response JSON.
   - Include the current version in every issued access/refresh JWT. Authentication already loads the user and compares the version; refresh performs the same check before renewal.
   - Both self-service changes and administrator resets update the password and increment `token_version` atomically. Old access tokens return `401 SESSION_REVOKED`; old refresh tokens return `401 INVALID_REFRESH_TOKEN`. Missing-version access JWTs return `401 TOKEN_EXPIRED` under the existing invalid-token envelope.
   - Use the version from the same user snapshot whose password/token was validated. Never reread a newer version to stamp tokens authenticated using old credentials. Self-service password writes compare the validated version to prevent overwriting a concurrent reset (`400 INVALID_CURRENT_PASSWORD`).
   - A successful self-service password change returns a replacement access/refresh pair for the current device. The frontend atomically replaces its stored tokens. Every previously issued pair, including pairs on other devices, is revoked. Administrator resets do not issue a pair and revoke every target-device session. Profile edits do not revoke sessions. Requests authenticated before a reset may finish.
   - Legacy sessions require login after deployment. Apply migration `005_user_token_version.sql` explicitly if automatic migrations are disabled. Individual-device logout and refresh replay detection are not provided by account-wide versioning.
   - Default private workspaces are standardized to `Default Workspace` across all roles (migration `006_standardize_default_workspaces.sql`). Automatic migrations apply it on startup.

---

### 4. Optimistic Concurrency Control (OCC)

Data collisions are resolved using an explicit monotonic `version` counter (int64):
1. Entities subject to OCC: `collections`, `collection_items`, `environments`.
2. When creating an entity, initial `version` is set to `1`.
3. When updating via `PUT /api/v1/collections/{id}`, `PUT /api/v1/items/{id}`, or `PUT /api/v1/environments/{id}`, the client provides:
   ```json
   {
     "base_version": 1,
     ...fields to update...
   }
   ```
4. **Server Check**:
   - If current DB version == `base_version`:
     - Apply update.
     - Increment version to `version + 1`.
     - Update `updated_at = NOW()`.
     - Return HTTP `200 OK` with the updated object.
   - If current DB version != `base_version`:
     - Abort write.
     - Return HTTP `409 Conflict` with `code: "CONFLICT"` and `"data"` containing the current DB entity.
4. **Item-Collection Atomic Versioning**:
   - Creating, updating, or soft-deleting a `CollectionItem` (`POST /api/v1/items`, `PUT /api/v1/items/{id}`, `DELETE /api/v1/items/{id}`) and batch reordering atomically increments `collection.version` (`version = version + 1`) and updates `collection.updated_at = NOW()` in the parent collection.
   - This invalidates frontend smart caches (`useApiStore.ts`) so subsequent pulls fetch the refreshed item details.

---

### 5. Tombstone Soft-Deletes & Subtree Cascading

When a user deletes a collection, folder, item, or environment:
1. **Never physically remove the row immediately (`DELETE FROM ...`)**.
2. Instead, set `deleted_at = NOW()` and `updated_at = NOW()`.
3. **Recursive Folder Subtree Soft-Delete**:
   - Soft-deleting a folder (`type === 'folder'`) recursively soft-deletes all descendant items and subfolders within that collection atomically in a single transaction.
   - Descendant items receive individual tombstones (`deleted_at = NOW()`, `version = version + 1`), ensuring offline delta pulls purge them cleanly.
4. **Collection Deletion Atomicity**:
   - Soft-deleting a collection atomically soft-deletes all contained items in the same database transaction.
   - Deleted collections cannot receive new items, accept updates, or serve items via active REST endpoints.
5. When clients call `GET /api/v1/sync/pull?since=<timestamp>`:
   - The server queries `WHERE updated_at > $since` (including soft-deleted rows where `deleted_at IS NOT NULL`).
   - The client inspects `deleted_at`: if non-null, the client purges the item from its local IndexedDB / LocalStorage cache.
   - When a collection is moved to a new workspace or project, all contained active items have their `updated_at` updated to ensure the target scope's incremental delta pull retrieves them.
   - This ensures deleted items never reappear when another offline device reconnects.

---

### 6. Hierarchical RBAC & Project Isolation Matrix

#### System Roles & Capabilities
- **`superadmin`**: Unrestricted access across all teams, projects, workspaces, feature controls, security audit logs, Trash management, retention cleanup, and administrative routes. Holds all capabilities including `users:manage_all`, `users:read_all`, `teams:manage_all`, `teams:read_all`, `projects:manage_all`, `projects:read_all`, `audit:read`, `trash:read`, `feature_policy:read`, `workspace:bypass`, and `system:settings`.
- **`access_manager`**: Full User & Access Management (UAM) role for non-root/non-auditor accounts. Holds `users:*` (including `users:read_all` and `users:manage_all` to update profiles, reset passwords, deactivate/reactivate, and change global roles for `user`/`admin`/`access_manager` targets — **strictly blocked from creating, modifying, resetting, deactivating, reactivating, promoting to, or demoting `superadmin` or `auditor` accounts (`403`)**), `teams:*` (`teams:read_all`, `teams:manage_all`), and `projects:*` (`projects:read_all`, `projects:manage_all`) across Hub, while holding **`audit:read = false`**, **`feature_policy:read = false`**, **`workspace:bypass = false`**, and **`system:settings = false`**. Creating teams/projects as `access_manager` leaves `user_role = null` (no auto-membership); unassigned `access_manager` callers cannot self-assign or assign peer `access_manager` accounts without explicit Team/Project Admin membership (`403`); workspace data access in App/Extension (`?scope=workspace`) and assigned Hub projects remains strictly bounded by explicit membership.
- **`auditor`**: Read-only security & compliance role. Holds `users:read`, `users:read_all`, `teams:read_all`, `projects:read_all`, `audit:read`, `trash:read`, and `feature_policy:read` to inspect the system user directory, teams/projects & their member rosters, Trash (read-only), Global Feature Controls (read-only), and Security Audit Logs without any mutation capability (`403` on writes) and with **`workspace:bypass = false`** and **`system:settings = false`**. Unassigned `auditor` calls return `user_role = null` on teams/projects and `403` on collection/environment/report workspace endpoints unless explicitly assigned as a member. Only `superadmin` may create, modify, reset password, deactivate, reactivate, or assign the `auditor` role.
- **`admin`**: Minimalist delegated team & user administrator. Holds `users:read` (directory scoped strictly to self, `created_by = self`, and active co-team members) and `users:create` (`user` role only), plus `teams:create/update/delete` and `projects:create/update/delete` for owned/assigned teams and projects (note: `projects:create/update/delete` are reserved system-level capabilities while project endpoints enforce Team/Project Admin). Does **not** hold `users:update`, `users:delete`, `users:manage_all`, `teams:manage_all`, `projects:manage_all`, `audit:read`, `feature_policy:read`, `workspace:bypass`, or `system:settings`.
- **`user`**: Standard authenticated account. Team Admins (even with system role `user`) may update their team's metadata (`UpdateTeam`) and Team/Project Admins can create/update/delete projects within their explicit Team/Project Admin scope.

Computed `User.permissions` capability array:
- `users:read`, `users:read_all`, `users:create`, `users:update`, `users:delete`, `users:manage_all`
- `teams:create`, `teams:update`, `teams:delete`, `teams:read_all`, `teams:manage_all`
- `projects:create`, `projects:update`, `projects:delete`, `projects:read_all`, `projects:manage_all`
- `audit:read`, `trash:read`, `feature_policy:read`, `workspace:bypass`, `system:settings`

#### Team Roles
- **`admin`** (Team Admin): Can update team metadata (regardless of system role), manage team members, and create/update/delete projects in the team.
- **`member`**: Can view team & team projects they are explicitly assigned to.

#### Project Roles (Hierarchical)
Hierarchy: `admin` > `maintainer` > `contributor` > `reader`

| Action | Admin | Maintainer | Contributor | Reader |
|---|:---:|:---:|:---:|:---:|
| Manage Project Settings & Delete Project | ✅ | ❌ | ❌ | ❌ |
| Assign / Remove Project Members | ✅ | ❌ | ❌ | ❌ |
| Create / Edit Resources (`min_role: admin`) | ✅ | ❌ | ❌ | ❌ |
| Create / Edit Resources (`min_role: maintainer`) | ✅ | ✅ | ❌ | ❌ |
| Create / Edit Resources (`min_role: contributor`) | ✅ | ✅ | ✅ | ❌ |
| View / Execute Resources (`min_role: reader`) | ✅ | ✅ | ✅ | ✅ |
| Delete Collection / Environment Containers | ✅ | ✅ | ❌ | ❌ |
| Move Collections | ✅ | ✅ | ❌ | ❌ |

Every operation also requires scope access and the resource’s `min_role`. Moves require `collection:move` and `min_role` access in both project scopes; private scopes require ownership. A collection may move from an offline or personal workspace into a project, but a project collection may not move into a personal workspace. Project-to-project moves remain within the same team. Superadministrators retain their universal bypass except for this scope-direction rule, and have immutable root privileges: their roles cannot be modified, downgraded, or removed from teams and projects. Request/folder deletion uses `collection:write`, so contributors may remove items in accessible collections; it does not grant container deletion.

#### Granular Capability-Based Permissions (`permissions: string[]`)
Starting in API v1.1.2+, `Project` and `ProjectMember` objects include a computed `permissions` string array. This decouples client capability checks from hardcoded integer rank comparisons while remaining 100% backward-compatible with database schemas and older client caches.

| Role | Computed Capabilities (`permissions`) | Description |
|---|---|---|
| **`admin`** | `["*"]` | Wildcard grant: unrestricted access to all collection and environment operations within the project. |
| **`maintainer`** | `["collection:read", "collection:write", "collection:delete", "collection:move", "env:read", "env:write", "env:delete"]` | Full operational control over collections, requests, folders, and environments including deletion and moving. |
| **`contributor`** | `["collection:read", "collection:write", "env:read", "env:write"]` | Standard authoring capabilities: create and edit collections/requests/environments, but cannot delete or move containers. |
| **`reader`** | `["collection:read", "env:read"]` | Read-only access: view requests and environments, execute API calls, but all save/mutation operations are blocked. |

##### Client Evaluation Protocol & Backward Compatibility Fallback
1. **Offline & Workspace Modes**: Offline workspaces and personal cloud workspaces always evaluate all capability checks as `true`.
2. **Superadmin Universal Bypass**: Authenticated superadmins always evaluate all permissions as `true`.
3. **Array Evaluation**: If `scope.permissions` is populated, access is granted if `scope.permissions.includes('*') || scope.permissions.includes(requiredPermission)`.
4. **Fallback Mechanism**: If `scope.permissions` is absent (e.g. from a stale cached scope or offline store), the client seamlessly computes capabilities from `DEFAULT_ROLE_PERMISSIONS[scope.role || 'reader']`.

#### Strict Project Isolation
- When a user calls `GET /api/v1/teams/{teamId}/projects`:
  - Superadmin sees all projects.
  - Team Admin sees all projects in their team.
  - Standard users **only receive projects where they have an active row in `project_members`**.
  - Unassigned projects are completely invisible.

---

### 7. Explicit Frontend Data Contracts & Value Expectations

#### ⚠️ Common Misconceptions: Status vs. Message vs. Error

| Field | Data Type | Expected Values | Where Used & How Handled by Frontend |
|---|---|---|---|
| **HTTP Status Code** | `number` | `200`, `201`, `400`, `401`, `403`, `404`, `409`, `500` | Frontend checks `res.ok` (`status >= 200 && status < 300`). Status `401` triggers silent token refresh; `409` triggers OCC conflict resolution. |
| **`success`** | **`boolean`** | **`true`** or **`false`** *(NOT string `"success"` / `"failed"`!)* | Indicates top-level envelope result. Every valid API response sets `success: true` on success and `success: false` on error. |
| **`message`** | **`string`** | Descriptive English sentence (e.g., `"workspace deleted successfully"`) | Used only for informational confirmations in action endpoints (delete, move, import). **FE does not check `if (message === 'success')`**. If present on error (`json.message`), FE displays it as an alert/toast. |
| **`error`** | **`string`** | Human-readable error description (e.g., `"invalid email or password"`) | Extracted by FE helper `extractError(json)`: checks `json.error`, then `json.error.message`, then `json.message`, fallback to generic text. |
| **`code`** | **`string`** | Machine-readable uppercase string (e.g., `"CONFLICT"`, `"INVALID_CREDENTIALS"`) | Identifies error category programmatically. |
| **`data`** | `object \| array` | Entity payload or conflict data | Extracted by FE helper `unwrapData(json)`: if `'data' in json`, returns `json.data`; otherwise returns `json`. On `409 Conflict`, `data` contains the current remote entity. |

#### 🏷️ Strict Enumerations Expected by Frontend

The Frontend UI, store reducers, and routing logic explicitly switch on the following enum values:

| Field Name | Context | Expected Enum Values | Frontend Usage |
|---|---|---|---|
| **`role`** | System User (`User`) | `'superadmin'`, `'access_manager'`, `'admin'`, `'auditor'`, `'user'` | Evaluated via `user.permissions` (`hasSystemCapability`) with role fallback. `users:read` unlocks the Hub Users tab (`admin`, `auditor`, `access_manager`, `superadmin`); `users:manage_all` unlocks full UAM & role changes (`access_manager`, `superadmin`); `audit:read` unlocks Audit Logs (`auditor`, `superadmin`); `feature_policy:read` unlocks read-only Feature Controls (`auditor`, `superadmin`); `system:settings` unlocks Feature Policy mutations (`superadmin` only); `workspace:bypass` grants universal App bypass (`superadmin` only). |
| **`user_role`** | Team Member (`Team`, `TeamMember`) | `'admin'`, `'member'` | `team.user_role === 'admin'` unlocks team settings, member invite modal, and project creation. |
| **`user_role` / `min_role`** | Project & Collection (`Project`, `Collection`, `Environment`) | `'admin'`, `'maintainer'`, `'contributor'`, `'reader'` | Evaluated hierarchically (`admin > maintainer > contributor > reader`). Restricts viewing, executing, editing, and moving collections/environments. |
| **`type`** | Collection Item (`CollectionItem`) | `'folder'`, `'request'` | Controls sidebar tree rendering (directory folder with toggle chevron vs. clickable HTTP request tab). |
| **`method`** | HTTP Method (`CollectionItem`, `ApiRequest`) | `'GET'`, `'POST'`, `'PUT'`, `'PATCH'`, `'DELETE'`, `'HEAD'`, `'OPTIONS'` | Displayed as colored method pill badges in the UI. |
| **`body_type`** | Request Body Type | `'none'`, `'json'`, `'xml'`, `'raw'`, `'x-www-form-urlencoded'`, `'form-data'`, `'binary'`, `'graphql'` | Switches active editor panel in Request Editor tab. |
| **`raw_type`** | Raw Body Subtype | `'text'`, `'json'`, `'xml'`, `'html'` | Configures Monaco syntax highlighting mode for raw payload editor. |
| **`auth.type`** | Auth Configuration (`Collection`, `CollectionItem`) | Collection: `'none'`, `'bearer'`, `'basic'`, `'apikey'`, `'oauth2'`; Folder/Request: `'inherit'`, `'none'`, `'bearer'`, `'basic'`, `'apikey'`, `'oauth2'` | Switches authorization configuration fields; `'inherit'` resolves dynamically up ancestor folders to the parent collection. Generated OAuth 2.0 runtime tokens remain strictly local and are never uploaded. |
| **`token_version`** | Access and refresh JWTs (internal) | Nonnegative integer (int64), required | Compared to `users.token_version`; never exposed in User JSON. |
| **`action`** | Sync Push Changeset (`SyncPushRequest`) | `'create'`, `'update'`, `'delete'` | Informs backend whether to insert, update with OCC, or set tombstone. |
| **`type`** | Sync Conflict (`SyncConflictReport`) | `'collection'`, `'item'`, `'environment'` | Maps conflict report to corresponding entity table for user resolution. |
| **`version` / `base_version`** | Concurrency Counter | `integer` (int64 >= 1) | Monotonically increasing number used for Optimistic Locking. |
| **`deleted_at`** | Tombstone Marker | `string` (ISO 8601) or `null` | Non-null indicates soft-deleted entity; FE immediately purges it from local storage. |

#### 🧩 Boolean & Structural Field Checks

In addition to enums, the Frontend relies on specific primitive types and relational values:

| Field Name | Context | Expected Type & Value | Frontend Logic & Behavior |
|---|---|---|---|
| **`is_default`** | `Workspace` | `boolean` (`true` \| `false`) | Frontend checks `if (workspace.is_default)`. If `true`, the UI disables the "Delete Workspace" button and guards against accidental deletion of the primary workspace. |
| **`enabled`** | `KeyValuePair`, `EnvironmentVariable` | `boolean` (`true` \| `false`) | During request dispatch (`fetcher.ts`), FE filters `items.filter(item => item.enabled)`. Disabled params, headers, and environment variables are excluded from the HTTP request. |
| **`parent_id`** | `CollectionItem` | `string` (UUID) or `null` | Used by `buildItemTree()` in `cloudSyncTransformer.ts`. Items with `parent_id === null` (or omitted) are rendered as root items in the collection. Items with a folder UUID are nested inside that folder. |
| **`sort_order`** | `CollectionItem`, `ReorderItemPosition` | `integer` (>= 0) | Frontend tree rendering sorts items ascending: `.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))`. |
| **`token` & `refresh_token`** | Auth response | Non-empty `string` | Frontend checks `if (data.token && data.refresh_token)`. If either is missing, the login/refresh callback is rejected and user session is cleared. |
| **`collections` & `items` & `environments`** | Sync Delta (`GET /api/v1/sync/pull`) | `Array` (must not be `null`) | Frontend does `for (const bc of delta.collections || [])` and `for (const item of delta.items || [])`. Return empty array `[]` instead of `null` if no records exist. |

---

## 📡 Complete REST Endpoints Specification

### 1. Health & System
- `GET /` — Root metadata ping: `{ "service": "AirREST Cloud API", "status": "running", "serverless": bool, "time": "..." }`
- `GET /health` — Service healthcheck: `{ "status": "healthy", "service": "AirREST Cloud API", "serverless": bool, "time": "..." }`
- `GET /api/v1/health` — API v1 healthcheck: identical envelope as `/health`.

### 2. Authentication & Profile
- `POST /api/v1/auth/register` — Register a new account.
  - Payload: `{ "email": string, "password": string, "name": string }`
  - Note: Can return 403 Forbidden with `code: "REGISTRATION_DISABLED"` if self-registration is closed.
- `POST /api/v1/auth/login` — Log in with email and password.
  - Payload: `{ "email": string, "password": string }`
  - Response: `{ "user": User, "token": string, "refresh_token": string, "expires_at": string }`
- `POST /api/v1/auth/refresh` — Renew access token.
  - Payload: `{ "refresh_token": string }`
  - Response: `{ "user": User, "token": string, "refresh_token": string, "expires_at": string }`
- `GET /api/v1/auth/me` *(Auth)* — Return current user profile.
- `PUT /api/v1/auth/profile` *(Auth)* — Update current user's name and avatar URL.
  - Payload: `{ "name": string, "avatar_url"?: string }`
- `PUT /api/v1/auth/password` *(Auth)* — Change password with current password verification.
  - Payload: `{ "current_password": string, "new_password": string }`
  - Response: `{ "user": User, "token": string, "refresh_token": string, "expires_at": string }`; replace the current device tokens with this pair. Existing tokens are revoked.

### 3. User Directory
- `GET /api/v1/users/search?email=...` or `?q=...` *(Auth)* — Query active non-`superadmin` users by email or name (minimum 2 non-wildcard characters). Returns minimal DTO (`{ id, email, name, avatar_url }`) for team and project member invitations.

### 4. Workspaces (Private Workspaces)
- `GET /api/v1/workspaces` *(Auth)* — List user's private workspaces.
- `POST /api/v1/workspaces` *(Auth)* — Create private workspace.
  - Payload: `{ "name": string, "description"?: string }`
- `GET /api/v1/workspaces/{id}` *(Auth)* — Get workspace details.
- `PUT /api/v1/workspaces/{id}` *(Auth)* — Update workspace name/description.
- `DELETE /api/v1/workspaces/{id}` *(Auth)* — Soft delete workspace (tombstone `deleted_at`/`deleted_by`, cascades soft delete to active collections, collection items, and environments while preserving `run_reports` rows behind workspace access checks; fails with `400` if workspace `is_default: true`).

### 5. Teams & Membership
- `GET /api/v1/teams?scope=management|workspace` *(Auth)* — List accessible teams (`scope=management` default returns all teams for `teams:manage_all` or read-only for `teams:read_all`, with `user_role: null` when unassigned unless `workspace:bypass`; `scope=workspace` returns only teams with explicit membership unless `workspace:bypass`).
- `POST /api/v1/teams` *(Auth, `teams:create`)* — Create team (`admin`, `access_manager`, or `superadmin`). Creator becomes Team Admin (except `access_manager`, who manages without auto-membership).
  - Payload: `{ "name": string, "description"?: string }`
- `GET /api/v1/teams/{id}` *(Auth)* — Get team details including caller's `user_role` (`null` for unassigned `access_manager` / `auditor`, `"admin"` for `workspace:bypass`, or explicit member role).
- `PUT /api/v1/teams/{id}` *(Auth, `teams:manage_all` or Team Admin)* — Update team metadata.
- `DELETE /api/v1/teams/{id}` *(Auth, `teams:manage_all` or `teams:delete` + Team Admin)* — Soft delete team (tombstone) and cascade soft-delete active child projects.
- `GET /api/v1/teams/{id}/members` *(Auth)* — List team members with populated user profiles and resolved audit metadata (`created_by*`, `last_modified_by*`, `created_at`, `updated_at`).
- `POST /api/v1/teams/{id}/members` *(Auth, Team Admin or `teams:manage_all`)* — Add/update member (all callers cannot mutate `superadmin` members; unassigned `access_manager` cannot assign self or peer `access_manager` unless already Team Admin; preserves `created_by`/`created_at` on conflict and updates `last_modified_by`/`updated_at` only when `role` actually changes; audit-logged).
  - Payload: `{ "user_id": UUID, "role": "admin" | "member" }`
- `DELETE /api/v1/teams/{id}/members/{userId}` *(Auth, Team Admin or `teams:manage_all`)* — Remove member (all callers cannot remove `superadmin` members; unassigned `access_manager` cannot remove self or peer `access_manager` unless already Team Admin).

### 6. Projects & Isolation
- `GET /api/v1/teams/{teamId}/projects?scope=management|workspace` *(Auth)* — List projects (`scope=management` default returns all projects for `projects:manage_all` / `projects:read_all` with `user_role: null` & `permissions: []` when unassigned, or all team projects with `admin` for explicit Team Admin / `workspace:bypass`; `scope=workspace` returns only assigned projects or Team Admin projects unless `workspace:bypass`).
- `POST /api/v1/teams/{teamId}/projects` *(Auth, Team Admin)* — Create project.
  - Payload: `{ "name": string, "description"?: string }`
- `GET /api/v1/projects/{id}` *(Auth)* — Get project details and caller's `user_role` / `permissions` (`null` / `[]` for unassigned `access_manager` or `auditor` unless explicit Team Admin or `workspace:bypass`).
- `PUT /api/v1/projects/{id}` *(Auth, Project Admin)* — Update project name/description.
- `DELETE /api/v1/projects/{id}` *(Auth, Project Admin)* — Soft delete project (tombstone; blocks access to child scopes while preserving historical audit trail).
- `GET /api/v1/projects/{id}/members` *(Auth)* — List assigned members with populated user profiles and resolved audit metadata (`created_by*`, `last_modified_by*`, `created_at`, `updated_at`; automatically includes parent team superadmin as a permanent project admin).
- `POST /api/v1/projects/{id}/members` *(Auth, Project Admin or `projects:manage_all`)* — Assign an active parent-team member with role (parent-team membership required for all callers; all callers cannot mutate `superadmin` members; unassigned `access_manager` cannot assign self or peer `access_manager` unless already Project Admin; preserves `created_by`/`created_at` on conflict and updates `last_modified_by`/`updated_at` only when `role` actually changes; audit-logged).
  - Payload: `{ "user_id": UUID, "role": "admin" | "maintainer" | "contributor" | "reader" }`
- `DELETE /api/v1/projects/{id}/members/{userId}` *(Auth, Project Admin or `projects:manage_all`)* — Unassign member (all callers cannot remove `superadmin` members; unassigned `access_manager` cannot unassign self or peer `access_manager` unless already Project Admin).

### 7. Collections & Collection Items
- `GET /api/v1/collections?workspace_id={id}&project_id={id}&include_items={bool}` *(Auth)* — List collections (filtered by `min_role`). Defaults to lightweight collection metadata (`include_items=false`) without items to prevent serverless payload overflows (`FUNCTION_RESPONSE_PAYLOAD_TOO_LARGE`). Clients fetch each collection's items 1-by-1 via `GET /api/v1/collections/{id}`. Collection list/detail JSON may be gzip encoded when the client accepts it; responses set `Vary: Accept-Encoding` and `Cache-Control: private, no-store`. Identity responses are capped at 4 MiB, gzip responses at 3,000,000 bytes, and decoded serialization at 16 MiB. An accepted-but-oversized response returns `413 RESPONSE_PAYLOAD_TOO_LARGE`; excluding both identity and gzip returns `406 NOT_ACCEPTABLE`.
- `POST /api/v1/collections` *(Auth)* — Create collection.
  - Payload: `{ "workspace_id"?: UUID, "project_id"?: UUID, "name": string, "description"?: string, "variables"?: EnvironmentVariable[], "min_role"?: ProjectRole }`
- `GET /api/v1/collections/{id}` *(Auth)* — Get collection with flat `items` array ordered by `sort_order` (hierarchy reconstructed via `parent_id`); response may be gzip encoded as above.
- `PUT /api/v1/collections/{id}` *(Auth)* — Update collection metadata (`name`, `description`, `variables`, `min_role`; enforces `base_version` OCC). Omitting `variables` preserves existing server variables for backward compatibility.
  - Payload: `{ "name"?: string, "description"?: string, "variables"?: EnvironmentVariable[], "min_role"?: ProjectRole, "base_version": int64 }`
- `DELETE /api/v1/collections/{id}` *(Auth)* — Soft delete collection (tombstone). Requires both existing RBAC/min-role checks and global `collection.delete`; a disabled feature returns `403 FEATURE_DISABLED`.
- `POST /api/v1/collections/{id}/move` *(Auth)* — Move collection across scopes. Personal/offline sources may move into a project; a project collection cannot move into a personal workspace. Requires both existing RBAC/min-role checks and global `collection.move`; a disabled feature returns `403 FEATURE_DISABLED`. Locks the source collection `FOR UPDATE` and verifies expected source scope/min-role consistency (`404` if missing, `409` on concurrent move/conflict).
  - Payload: `{ "target_workspace_id"?: UUID, "target_project_id"?: UUID }`
- `POST /api/v1/collections/{id}/duplicate` *(Auth)* — Atomically duplicate a collection into a target workspace or project (`201`). Requires `collection:write` and `min_role` access on source, plus `collection:write` on target. Supports `personal → personal`, `personal → project`, and `project → project` (including cross-team); `project → personal` is forbidden (`403`). Clamps `min_role` to `targetRole` when `targetRole < source.min_role`. Does not depend on `collection:move` or `collection.move` feature policy.
  - Payload: `{ "operation_id": UUID, "target_workspace_id"?: UUID, "target_project_id"?: UUID }`
- `POST /api/v1/collections/import-duplicate` *(Auth)* — Idempotent offline-to-cloud collection duplicate upload (`201`, `min_role = 'reader'`). Accepts identity JSON up to 4 MiB or one `Content-Encoding: gzip` member up to 3,000,000 bytes and 16 MiB decoded.
  - Payload: `{ "operation_id": UUID, "target_workspace_id"?: UUID, "target_project_id"?: UUID, "collection": { "name": string, "description"?: string, "variables"?: EnvironmentVariable[], "items": ImportItemRequest[] } }`
- `PUT /api/v1/collections/{id}/reorder` *(Auth)* — Batch reorder items and folder parentage (also accessible via contract alias `PUT /api/v1/collections/{id}/items/reorder`; response supports gzip negotiation).
  - Payload: `{ "items": [{ "id": UUID, "parent_id": UUID|null, "sort_order": int }] }`
- `POST /api/v1/items` *(Auth)* — Create request or folder item.
  - Payload: `CollectionItemWriteInput` (`collection_id`, `type`, `name` required; server generates `id`, `version`, `created_at`, `updated_at`).
- `GET /api/v1/items/{id}` *(Auth)* — Get item details (response supports gzip negotiation).
- `PUT /api/v1/items/{id}` *(Auth)* — Update item (enforces `base_version` OCC).
  - Payload: `{ "item": CollectionItemWriteInput, "base_version": int64 }`
- `PATCH /api/v1/items/{id}/examples` *(Auth)* — Mutate a single saved example with receipt idempotency and OCC (response supports gzip negotiation).
- `POST /api/v1/items/{id}/duplicate` *(Auth)* — Atomically duplicate a request or folder subtree into the collection root or a target folder (`target_parent_id`) within the same workspace/project (`201`). Requires `collection:write` and `min_role` on both collections.
  - Payload: `{ "operation_id": UUID, "source_collection_id": UUID, "target_collection_id": UUID, "target_parent_id"?: UUID|null }`
- `DELETE /api/v1/items/{id}` *(Auth)* — Soft delete item (tombstone).

### 8. Environments & Variables
- `GET /api/v1/environments?workspace_id={id}&project_id={id}` *(Auth)* — List scoped environments.
- `POST /api/v1/environments` *(Auth)* — Create environment.
  - Payload: `{ "workspace_id"?: UUID, "project_id"?: UUID, "name": string, "variables": EnvironmentVariable[], "min_role"?: ProjectRole }`
- `POST /api/v1/environments/{id}/duplicate` *(Auth)* — Atomically duplicate an environment into a target workspace or project (`201`). Requires `env:write` and `min_role` access on source, plus `env:write` on target. Supports `personal → personal`, `personal → project`, and `project → project` (including cross-team); `project → personal` is forbidden (`403`). Clamps `min_role` to `targetRole` when `targetRole < source.min_role`. Appends literal `" copy"` when source and target share the same workspace/project (`<= 100` Unicode runes), regenerates variable UUIDs, and resets/strips local `currentValue`.
  - Payload: `{ "operation_id": UUID, "target_workspace_id"?: UUID, "target_project_id"?: UUID }`
- `POST /api/v1/environments/import-duplicate` *(Auth)* — Idempotent offline-to-cloud environment duplicate upload (`201`, `min_role = 'reader'`). Accepts identity JSON up to 4 MiB or one `Content-Encoding: gzip` member up to 3,000,000 bytes and 16 MiB decoded.
  - Payload: `{ "operation_id": UUID, "target_workspace_id"?: UUID, "target_project_id"?: UUID, "environment": { "name": string, "variables"?: EnvironmentVariable[] } }`
- `GET /api/v1/environments/{id}` *(Auth)* — Get environment details.
- `PUT /api/v1/environments/{id}` *(Auth)* — Update environment (enforces `base_version` OCC).
  - Payload: `{ "name"?: string, "variables"?: EnvironmentVariable[], "min_role"?: ProjectRole, "base_version": int64 }` (`base_version` must be at least `1`).
- `DELETE /api/v1/environments/{id}` *(Auth)* — Soft delete environment (tombstone).
- **Initial Value vs. Current Value Protocol**:
  - The `variables` stored in backend environments and collections represent the shared **Initial Value** (`value` / `initial_value`).
  - The client tracks a session-local **Current Value** (`currentValue`). Variable interpolation prioritizes `currentValue` and follows Postman precedence (`Collection < Environment < Iteration Data < Local`). Dynamic script execution (`pm.environment.set()`, `pm.collectionVariables.set()`) and token extractions mutate `currentValue` locally and do NOT push to the upstream backend.
  - Changes to upstream only occur when the user manually modifies an Initial Value or performs "Persist All" via the Environment Modal or Collection Variables tab.

### 9. Stateless Delta Sync & Batch Operations
- `GET /api/v1/sync/pull?workspace_id={id}&since={timestamp}` (or `project_id`, never both) *(Auth)*
  - Returns all collections, items, and environments updated after `since`. Includes rows with `deleted_at != null` (tombstones).
  - Response: `{ "collections": Collection[], "items": CollectionItem[], "environments": Environment[], "server_time": string }`
  - Response may be gzip encoded when the client accepts it. Identity is capped at 4 MiB, gzip at 3,000,000 bytes, and decoded serialization at 16 MiB. An accepted-but-oversized response returns `413 RESPONSE_PAYLOAD_TOO_LARGE`; excluding both identity and gzip returns `406 NOT_ACCEPTABLE`.
- `POST /api/v1/sync/push` *(Auth)*
  - Applies up to 500 total offline mutations across all three arrays; exactly one scope is required. This is not an atomic transaction across mutations. Denied create/delete mutations are absent from `applied_ids`; update failures are reported in `conflicts`. A collection delete blocked by feature policy is returned in `conflicts` with `code: "FEATURE_DISABLED"` or `"FEATURE_POLICY_UNAVAILABLE"`.
  - Evaluates OCC per mutation and returns conflict reports for stale entities without aborting valid ones.
  - Accepts identity JSON up to 4 MiB or one `Content-Encoding: gzip` member up to 3,000,000 bytes and 16 MiB after decoding. The body must contain exactly one JSON document. Unsupported content encoding returns `415 UNSUPPORTED_CONTENT_ENCODING`; malformed gzip or trailing JSON returns `400 BAD_REQUEST` before any mutation.
  - Response: `{ "applied_ids": UUID[], "conflicts": SyncConflictReport[], "server_time": string }`, bounded below 4 MiB. If needed, optional conflict `server_data` is omitted while `applied_ids`, conflict ID/type, and message remain available.
- `POST /api/v1/sync/import-batch` *(Auth)*
  - Claims offline LocalStorage collection tree and imports into cloud workspace/project.
  - Exactly one scope is required. The full request is atomic. Scope ownership, project/team memberships, and existing collection rows are locked in the same transaction/connection as writes.
  - Existing same-scope collections must be active and satisfy `min_role`; violations return `403 FORBIDDEN` and roll back all writes. Cross-scope IDs are remapped to fresh IDs without modifying the original resources.
  - Authorized imports increment existing versions without `base_version` OCC. A concurrent new-ID collision returns `409 CONFLICT`; retry the complete import. Existing item IDs in authorized active collections can be restored; deleted collections cannot be imported into.
  - Limits: 100 collections, 5,000 total nested items, 32 item levels, and an identity body of 4 MiB or one gzip member of 3,000,000 bytes/16 MiB decoded. The body must contain exactly one JSON document. Byte limit failures return `413 PAYLOAD_TOO_LARGE`; structural limit failures return `413 BATCH_LIMIT_EXCEEDED`, before writes. The extension submits multiple selected collections as separate atomic requests and reports partial progress; split or flatten an individual oversized collection before importing it.
  - Payload: `{ "workspace_id"?: UUID, "project_id"?: UUID, "collections": ImportCollectionRequest[] }`
  - Clients do not retry mutations after `415`, timeout, connection failure, or `413`; the server response is returned to the caller.

### Request limits and availability

All routes enforce a 4 MiB (4,194,304-byte) request body limit, including chunked bodies and bodies without `Content-Length`. `POST /api/v1/sync/push` and `POST /api/v1/sync/import-batch` additionally accept one gzip member: maximum 3,000,000 encoded bytes and 16 MiB decoded JSON. Oversize bodies return `413 PAYLOAD_TOO_LARGE`. At most 16 handlers run concurrently per instance; excess requests receive `503 SERVER_BUSY` and `Retry-After: 1`. A 300-second (5-minute) request deadline propagates to database work and returns `503 REQUEST_TIMEOUT`. These errors use the standard flat error envelope. Hosting/proxy limits can be smaller.

Sync failures do not return successful partial deltas. Role lookup and row iteration errors are propagated; result sets close before another connection is needed. Invalid scope returns 400; authorization returns 403; concurrent import collision returns 409; batch limits return 413; other sync/database failures return 500.

Serverless initialization permits one attempt at a time per instance, with a 20-second deadline when `SKIP_MIGRATIONS=true` and a 120-second deadline when boot migrations may run. Failed attempts retry after 1, 2, 4, 8, 16, then 30 seconds; successful initialization is reused. Requests during initialization/backoff receive `503` and `Retry-After: 1`. The nested startup error envelope is preserved as the exception to flat errors. `code` is always `SERVICE_UNAVAILABLE`; the additive `reason` field identifies the failing stage (during backoff it reports the last failure). Raw errors are written to server logs only (`failed to initialize backend`).

```json
{"success":false,"error":{"code":"SERVICE_UNAVAILABLE","reason":"DATABASE_UNAVAILABLE","message":"Failed to initialize database connection"}}
```

| `reason` | `message` | Typical cause |
|---|---|---|
| `INITIALIZING` | `Service is initializing, retry shortly` | Another request on the same instance is initializing |
| `CONFIG_INVALID` | `Server configuration is invalid` | Missing/weak `JWT_SECRET` |
| `DATABASE_UNAVAILABLE` | `Failed to initialize database connection` | Invalid `DATABASE_URL`, unreachable host, auth/SSL failure |
| `MIGRATION_FAILED` | `Database migration failed` | SQL error, `lock_timeout` (5 s) or `statement_timeout` (60 s) exceeded |
| `BOOTSTRAP_FAILED` | `Initial administrator bootstrap failed` | No superadmin exists and `SUPERADMIN_EMAIL`/`SUPERADMIN_PASSWORD` are invalid |
| `INITIALIZATION_FAILED` | `Service initialization failed` | Unclassified failure |

Boot migrations are tracked in `schema_migrations`. Each version is applied inside its own transaction that first takes a transaction-scoped advisory lock (`pg_advisory_xact_lock`, safe behind transaction poolers) and re-checks `schema_migrations`, so concurrent cold starts apply each version exactly once. Concurrent superadmin bootstrap is likewise idempotent.

### 10. Admin Management (Capability-Gated)
- `GET /api/v1/admin/audit-logs?action=...&target_type=...&actor_id=...&target_id=...&team_id=...&project_id=...&before=...&limit=50` *(Auth, `audit:read` — `auditor` or `superadmin`)* — List append-only administrative, membership, team/project CRUD, `system.feature_policy_update`, `system.retention_cleanup`, and collection/environment security boundary audit events newest-first (`limit` `1..200`, default `50`). Each item returns resolved nested `actor` (`{ id?, email, name?, role, inactive? }`), `target` (`{ type, id?, name?, email?, deleted? }`), `scope` (`{ team?: { id, name?, deleted? }, project?: { id, name?, deleted? } }`), and `metadata` (with `LEFT JOIN` resolution including soft-deleted rows and snapshot metadata fallback for retention-purged records).
- `GET /api/v1/admin/audit-logs/filters` *(Auth, `audit:read` — `auditor` or `superadmin`)* — List filter options (`{ target_types, actions, actors, teams, projects }`) derived from existing entries in `security_audit_logs` (including soft-deleted entities with `inactive: true` / `deleted: true` and metadata snapshot fallbacks).
- `GET /api/v1/admin/users?status=active|inactive|all` *(Auth, `users:read`)* — List registered users (`AdminUser[]`) filtered by status (`active` default, `inactive`, or `all`). `superadmin`, `access_manager` (`users:manage_all`), and `auditor` (`users:read_all`) receive the full directory; `admin` is scoped to self, `created_by = self`, and active co-team members. Each entry includes resolved audit actor metadata (`created_by_name`, `created_by_email`, `created_by_inactive`, `last_modified_by_name`, `last_modified_by_email`, `last_modified_by_inactive`, `deleted_by_name`, `deleted_by_email`, `deleted_by_inactive`) plus optional `last_login_at` and `last_token_refresh_at` timestamps (omitted from `/auth/me`, `/auth/login`, and `/auth/refresh` responses).
- `GET /api/v1/admin/users/{userId}/memberships` *(Auth, `users:read`)* — Retrieve active team and project memberships (`UserMembershipsSummary`) for the target user filtered to the caller's visibility scope, plus server-computed hidden counters (`hidden_teams_count`, `hidden_teams_projects_count`, `hidden_projects_count`, and per-team `hidden_projects_count`). `superadmin`, `auditor`, and `access_manager` receive all active memberships (read-only) with zero hidden counts. Scoped `admin` callers may only inspect users within their `ListScopedForAdmin` scope (`403` otherwise); hidden team/project IDs and names are never exposed in the response.
- `POST /api/v1/admin/users` *(Auth, `users:create`)* — Provision new user with role (`superadmin`, `access_manager`, `admin`, `auditor`, or `user`). `admin` may only create `user` accounts; `access_manager` may create `user`/`admin`/`access_manager` (`403 FORBIDDEN` for `superadmin` and `auditor`); only `superadmin` may create `superadmin` or `auditor`; audit-logged.
  - Payload: `{ "email": string, "password": string, "name": string, "role": SystemRole }`
- `PUT /api/v1/admin/users/{userId}` *(Auth, `users:update` — `access_manager` or `superadmin`)* — Update user profile details (display name and optional avatar URL). Non-`superadmin` callers cannot target `superadmin` or `auditor` accounts (`403 FORBIDDEN`); audit-logged.
  - Payload: `{ "name": string, "avatar_url"?: string }`
  - Response: `User`
- `PUT /api/v1/admin/users/{userId}/password` *(Auth, `users:update` — `access_manager` or `superadmin`)* — Reset user password directly and revoke target sessions. Non-`superadmin` callers cannot target `superadmin` or `auditor` accounts (`403 FORBIDDEN`); audit-logged.
  - Payload: `{ "password": string }`
- `PUT /api/v1/admin/users/{userId}/role` *(Auth, `users:manage_all` — `access_manager` or `superadmin`)* — Change another active user's global system role (`superadmin`, `access_manager`, `admin`, `auditor`, or `user`) and atomically increment `token_version` when the role changes (revoking active sessions). Prevents changing own role, demoting the last active `superadmin`, or promoting/demoting `superadmin` or `auditor` by `access_manager` (`403 FORBIDDEN`); audit-logged.
  - Payload: `{ "role": SystemRole }`
  - Response: `User`
- `DELETE /api/v1/admin/users/{userId}` *(Auth, `users:delete` — `access_manager` or `superadmin`)* — Deactivate (soft-delete) user account, revoke active sessions and team/project memberships, and preserve personal workspaces and historical audit trail references. Non-`superadmin` callers cannot target `superadmin` or `auditor` accounts (`403 FORBIDDEN`); audit-logged.
- `POST /api/v1/admin/users/{userId}/reactivate` *(Auth, `users:delete` — `access_manager` or `superadmin`)* — Restore a deactivated user account (returns `409 Conflict` if an active account already uses the same email). Non-`superadmin` callers cannot target `superadmin` or `auditor` accounts (`403 FORBIDDEN`); audit-logged.
- `POST /api/v1/admin/retention/cleanup` *(Auth, Superadmin or `X-Cron-Secret`)* — Permanently purge soft-deleted `teams`, `projects`, non-default `workspaces`, `collections`, `collection_items`, and `environments` older than `retention_days` (default resolved from `retention_policy.soft_delete_days` in `feature_policies`, falling back to `RETENTION_DAYS=90`, `1..3650`; must satisfy `retention_days * 24 >= effective_floor_hours`), expired idempotency receipts (`duplicate_operations`, `item_example_operations`, `collection_replace_operations`) older than `receipt_retention_days` (default from DB/env `30`, `1..3650`), and aged `security_audit_logs` entries older than `audit_log_retention_days` (default from DB/env `365`, `1..3650`). Never deletes `users` or active `run_reports`. Non-dry-run execution records a new `system.retention_cleanup` audit event.
  - Optional Payload (empty body allowed; unknown fields rejected with `400`): `{ "retention_days"?: int, "receipt_retention_days"?: int, "audit_log_retention_days"?: int, "batch_size"?: int (1..5000, default 500), "dry_run"?: boolean }`
  - Response: `{ "mode"?: "policy" | "all", "dry_run": boolean, "retention_days": int, "receipt_retention_days": int, "audit_log_retention_days": int, "effective_floor_hours": int, "batch_size": int, "cutoff_at": string, "receipt_cutoff_at": string, "audit_log_cutoff_at": string, "batches_executed": int, "has_more": boolean, "duration_ms": int64, "counts": RetentionCounts }` (`409 Conflict` if another cleanup batch holds the PostgreSQL advisory lock).
- `GET /api/v1/admin/trash/summary` *(Auth, `trash:read` — `auditor` or `superadmin`)* — Return flat soft-deleted counts across the 6 Trash tables (`teams`, `projects`, non-default `workspaces`, `collections`, `collection_items`, `environments`), policy/floor eligibility totals, protected count, active `retention_policy`, `effective_floor_hours`, and computed cutoffs.
- `GET /api/v1/admin/trash/{entity}?q=&status=all|eligible_policy|eligible_floor|protected&limit=50&offset=0` *(Auth, `trash:read` — `auditor` or `superadmin`)* — List paginated soft-deleted rows (`limit` `1..100`, default `50`) for one Trash table with parent/scope context, `parent_deleted` flag, `deleted_by` actor metadata, and retention eligibility flags.
- `POST /api/v1/admin/trash/cleanup` *(Auth, `system:settings` — `superadmin` only)* — Execute bounded cleanup for `mode: "policy"` (all 10 retention targets using live `retention_policy`) or `mode: "all"` (only the 6 Trash tables older than `effective_floor_hours`, preserving `users`, receipts, and `security_audit_logs`). Supports `dry_run: true` preview and records a `system.retention_cleanup` audit event on non-dry-run execution.
  - Payload: `{ "mode": "policy" | "all", "batch_size"?: int (1..5000, default 500), "dry_run"?: boolean }`
  - Response: `RetentionCleanupResult` (`409 Conflict` if another cleanup batch holds the PostgreSQL advisory lock).

### 11. Global Feature Controls

The backend stores one global policy per installation. It has no team/project/user override and affects all cloud workspaces and projects. The flags are permanent operational controls owned by the superadmin:

| Key | Applies to | Enforcement |
|---|---|---|
| `collection.move` | Cloud collection move API | Backend plus supported client UI |
| `collection.delete` | Direct cloud delete and sync delete mutation | Backend plus supported client UI |
| `collection.export` | Export in supported cloud clients | Client only; it cannot revoke data already received by a client |

- `GET /api/v1/feature-policy` *(Auth)* — Returns `{ revision, flags, session_policy, updated_at, updated_by?, capabilities }` with `Cache-Control: private, no-store`. Cloud clients fail closed for controlled UI actions and server-advertised capabilities if this snapshot cannot be loaded, is older than 30 minutes, or omits a capability key.
- `GET /api/v1/admin/feature-policy` *(Auth, `feature_policy:read` — `auditor` or `superadmin`)* — Reads the same global policy (including `retention_policy` and `capabilities`) for Hub administration and compliance review.
- `PUT /api/v1/admin/feature-policy` *(Auth, `system:settings` — Superadmin only)* — Atomically updates all three boolean flags with `{ "base_revision": int64, "flags": FeatureFlags, "session_policy"?: SessionPolicyInput }`. `session_policy` is optional for backward compatibility, but when provided must include `offline_grace_minutes` (`0..43200`), `offline_hard_wipe_hours` (`0..720`, and when `> 0` must satisfy `offline_hard_wipe_hours * 60 >= offline_grace_minutes`), and `require_online_on_startup`. A stale revision returns `409 CONFLICT`; unknown, omitted, non-boolean, or invalid values return `400 BAD_REQUEST`.

#### Extensible Server Capabilities (`capabilities`)
`GET /api/v1/feature-policy` and `GET /api/v1/admin/feature-policy` include an extensible `capabilities` map (`Record<string, boolean>`). By default this backend advertises `{ "saved_examples": true }`. Custom server assemblies may override or extend the map to advertise optional features (for example, `share`) without changing the envelope schema. Clients must fail closed: treat any omitted, non-boolean, stale, or `false` key as unsupported and hide the corresponding UI/action.

#### Offline Session Security Policy (`session_policy`)
Global feature policies are persisted in the singleton `feature_policies.policies` JSONB key-value store:
- **Env Default -> Database Override Precedence**: When `session.*` keys are absent from `feature_policies.policies`, the backend resolves `session_policy` from environment variables (`SESSION_OFFLINE_GRACE_MINUTES=60`, `SESSION_OFFLINE_HARD_WIPE_HOURS=24`, `SESSION_REQUIRE_ONLINE_ON_STARTUP=false`) with `source: "env"`. Once updated via `PUT /api/v1/admin/feature-policy`, the persisted JSONB values take precedence with `source: "database"`. Responses also include read-only `refresh_expiration_days` reflecting `JWT_REFRESH_EXPIRATION_DAYS` so Hub can show a non-blocking warning if `offline_hard_wipe_hours > refresh_expiration_days * 24`.
- **2-Stage Client Enforcement**:
  - **Stage 1 (Soft Lock)**: Triggered when `now - lastOnlineVerifiedAt >= offline_grace_minutes * 60s` (or `offline_grace_minutes === 0` with an expired access token or network unavailability), when `require_online_on_startup` is `true` and startup online verification fails, or on system clock rollback (`> 60s`). Extension/Desktop cover the Cloud Workspace with a full lock overlay (retaining the refresh token for VPN reconnect auto-resume and allowing switching to Offline Workspace). Hub logs out directly to `/login`.
  - **Stage 2 (Hard Wipe)**: Triggered when `offline_hard_wipe_hours > 0` and `now - lastOnlineVerifiedAt >= offline_hard_wipe_hours * 3600s`, when a password session's rolling `refresh_token` expires, on `401` (`SESSION_REVOKED`/`UNAUTHORIZED`), or via the Lock Overlay's **Sign Out & Clear Cloud Cache** action. Immediately clears session tokens and purges all local cloud caches including `cloudCacheArchives`.

Supported cloud clients fetch on login/session/server change, every cloud scope switch, and manual Sync Online; they also refresh after 30 minutes while active and immediately after `FEATURE_DISABLED`. They must not retry a denied mutation automatically. The backend is authoritative for move/delete on every request; `403 FORBIDDEN` from RBAC does not imply a policy refresh.

### 12. Cloud Run Reports (Performance, Functional & Chained)

Cloud clients (Full Edition only) allow users to **manually** upload sanitized test run reports (`completed`, `stopped`, or `failed` — never `running` and never raw request/response bodies) into a Personal Workspace or Team Project without adding report payloads to `/api/v1/sync/pull`:

- `GET /api/v1/reports?workspace_id={id}&kind={kind}&source_id=...&chain_id=...&include_all=true|false` *(or `project_id`, never both; Auth)*
  - Returns lightweight `CloudReportMeta[]` sorted newest-first (`started_at DESC, created_at DESC`), omitting heavy `report_json` payloads.
  - Project callers see only reports whose effective `min_role` (highest `min_role` across `run_reports.min_role` and live active `collections.min_role` for `source_collection_id` and `referenced_collection_ids`) is met by their project role. Supports `Content-Encoding: gzip` response compression.
- `PUT /api/v1/reports` *(Auth, accepts identity JSON or `Content-Encoding: gzip`)*
  - Idempotently uploads a sanitized run report (`performance`, `functional`, or `chained`).
  - Limits: default `MAX_CLOUD_REPORT_BYTES = 4 MiB` uncompressed (`MAX_CLOUD_REPORT_GZIP_BYTES = 2 MiB` gzipped); oversized requests return `413 PAYLOAD_TOO_LARGE`.
  - RBAC: Personal Workspace owner or Project `contributor+` (`reader` returns `403 FORBIDDEN`) who also satisfies `min_role` on every referenced collection in the target scope (cross-scope collection references return `403 FORBIDDEN`).
  - Idempotency & Conflict: `(scope, report_kind, client_report_id)` uploaded by the same user returns `200 OK` with the existing metadata; colliding with another user returns `409 CONFLICT`.
  - Retention: automatically prunes oldest reports beyond `MAX_CLOUD_REPORTS_PER_SCOPE` (default `50` per scope per `report_kind`).
- `GET /api/v1/reports/{id}` *(Auth, gzip-enabled)*
  - Lazy-loads `CloudReportDetail` (metadata + `report_json`) for any authorized scope member meeting the report's effective `min_role`.
- `DELETE /api/v1/reports/{id}` *(Auth)*
  - Deletes a cloud report. Workspace owners and superadmins can delete in their scope; in Team Projects, `reader` is forbidden, `contributor` can delete only their own uploads (`created_by == me`), and `maintainer` / `admin` can delete any accessible report (`role >= min_role`).
- **Collection Lifecycle**:
  - Soft-deleting a collection deletes its bound `run_reports` in the same transaction.
  - Moving a collection within the same scope class (`Project → Project` or `Private → Private`) moves its bound `run_reports` and enforces destination retention; moving `Private → Project` leaves existing personal reports in the origin Private Workspace (`source_collection_id = NULL`) so private runs do not leak to teams.

### 13. Self-Hosted Release Distribution & Auto-Updater

Release storage is abstracted behind the pluggable `releasestorage.Provider` interface (`RELEASE_STORAGE_PROVIDER`: `auto`, `none`, `public`, `azure_blob`, or a custom provider registered via `app.Options.ReleaseStorageRegistry`).

- `GET /api/v1/releases/latest` *(Public)* — Returns `{ "release": PublicRelease | null }` with download URLs routed through `/api/v1/releases/download/v{version}/{fileName}` whenever a backend base URL is configured/derived (for `public`, `azure_blob`, and custom providers alike, falling back to direct storage URL only if no base URL is available) for all `is_download_visible = true` assets of the active release.
- `GET /api/v1/releases/desktop/latest.json` *(Public)* — Returns the unwrapped Tauri v2 updater JSON (`{ version, notes, pub_date, release_url?, platforms }`) or HTTP `204 No Content` when no active desktop updater release is configured. Bare platform keys resolve deterministically (`nsis > msi`, `appimage > deb > rpm`, `app`) alongside `<platform>-<installer>` aliases.
- `GET /api/v1/releases/download/{version}/{fileName}` *(Public)* — Validates the asset against the currently active release, increments the asset's `download_count` best-effort (never blocking redirect delivery on counter-update failures), and responds with HTTP `302 Found` (`Cache-Control: no-store`, `Referrer-Policy: no-referrer`) redirecting to a freshly generated short-lived signed download URL when a private storage provider (such as `azure_blob`) is active, or to the configured public/custom storage URL otherwise. Returns `404 NOT_FOUND` for inactive/unknown versions or assets. When `RELEASE_INTEGRITY_CHECK_ENABLED` is active with a provider supporting integrity checks (built-in `public` and `azure_blob`, or custom providers implementing `releasestorage.IntegrityCapable`), performs a cached lightweight `HEAD` check (default TTL `60s`, timeout `3000ms`): returns `409 RELEASE_INTEGRITY_MISMATCH` (`Cache-Control: no-store`) and queues lazy background SHA-256 re-verification if `verification_status` is `mismatch`, the object returns `404`, or `ETag`/`Content-Length` drifted; fails open (`302 Found` + warning log) for `pending`/legacy/`error` assets or transient storage `HEAD` failures. Custom providers that do not implement `IntegrityCapable` skip integrity probing.
- `POST /api/v1/internal/releases` *(`X-Release-Token` or `system:settings`)* — Transactional SemVer release upsert with configurable `mode` (`"upsert"` default, or `"replace"`; invalid values return `400 BAD_REQUEST`) and `activate` (defaults to `true`). In `"upsert"` mode, merges submitted assets by `(release_id, platform, installer_type)` without deleting untouched assets for other platforms and preserves existing `notes` when incoming `notes` is empty. In `"replace"` mode, removes any existing assets for the version that are omitted from `assets` and overwrites `notes` directly. In both modes, re-publishing an existing `(platform, installer_type)` updates its row in place and preserves `download_count` when `sha256` is unchanged (resets to `0` when `sha256` changes). Accepts either a configured `X-Release-Token` credential (controlled by `RELEASE_PUBLISHER_AUTH_MODE`: `auto`, `static`, `jwt`, or `disabled`; in `jwt` mode validates a pinned `HS256` secret separate from login `JWT_SECRET` or `EdDSA` Ed25519 public key with required `iat`, `exp`, `iss`, `aud`, and `exp - iat <= RELEASE_PUBLISHER_JWT_MAX_TTL_SECONDS`, default `300s`, `30s` clock skew; failures return `401` with no Bearer fallback) or a Superadmin Bearer JWT (`system:settings`) when `X-Release-Token` is omitted. Audit logs record the JWT `sub` claim (fallback `ci@system`), `auth_mode` (`static` | `jwt_hs256` | `jwt_eddsa`), `mode`, total `asset_count`, and `upserted_asset_count`. Validates relative `storage_path`, 64-char hex `sha256`, and Ed25519 minisign `.sig` headers for desktop updater artifacts. With an integrity-capable storage provider and integrity checking enabled, runs synchronous lightweight `HEAD` checks per submitted asset (existence, `Content-Length == size_bytes`, captures `verified_etag`) before committing (`400 BAD_REQUEST` on missing/size mismatch, `503` on storage outage), then streams full SHA-256 verification asynchronously in the background only for the submitted assets.
- `GET /api/v1/admin/releases` *(`system:settings`)* — Lists all registered releases newest-first with aggregated version `total_download_count`, per-asset `download_count`, and integrity verification fields (`verified_etag`, `verification_status`: `'pending' | 'verified' | 'mismatch' | 'error'`, `verified_at`, `verification_error`, `last_checked_at`).
- `POST /api/v1/admin/releases/{releaseId}/activate` *(`system:settings`)* — Atomically activates/rolls back to the target release.
- `POST /api/v1/admin/releases/{releaseId}/verify` *(`system:settings`)* — Synchronously streams SHA-256 verification for all assets of the release from an integrity-capable release storage provider, persists updated verification metadata, invalidates the download `HEAD` cache, records `system.release_verify`, and returns the updated `AppRelease`. Returns `503 RELEASE_VERIFICATION_UNAVAILABLE` when no release storage provider is configured or the provider does not support integrity checks.
- `PATCH /api/v1/admin/releases/{releaseId}` *(`system:settings`)* — Updates release `notes`.
- `PATCH /api/v1/admin/releases/{releaseId}/assets/{assetId}` *(`system:settings`)* — Updates `{ "is_download_visible": boolean }` for a single asset belonging to the release to show or hide it in the public download section without affecting auto-updater manifests (`latest.json`) or updater artifact downloads. Returns the updated `AppRelease`, `400 BAD_REQUEST` if `is_download_visible` is missing/invalid, or `404 NOT_FOUND` if the release/asset pair does not exist.
- `DELETE /api/v1/admin/releases/{releaseId}` *(`system:settings`)* — Deletes an inactive or draft release; returns `409 CONFLICT` if `is_active` is `true`.

---

## 💾 Data Models & JSON Schemas

### 1. User
```typescript
interface User {
  id: string; // UUID
  email: string;
  name: string;
  avatar_url?: string | null;
  role: 'superadmin' | 'access_manager' | 'admin' | 'auditor' | 'user';
  permissions: string[];
  created_by?: string | null;
  last_modified_by?: string | null;
  created_at: string; // ISO 8601 / RFC 3339
  updated_at: string;
  deleted_at?: string | null;
  deleted_by?: string | null;
  deleted_by_name?: string | null;
  deleted_by_email?: string | null;
}

interface AdminUser extends User {
  last_login_at?: string | null; // Updated on POST /auth/login (best-effort, does not mutate updated_at)
  last_token_refresh_at?: string | null; // Updated on POST /auth/refresh (best-effort, does not mutate updated_at)
}
```

### 2. Collection
```typescript
interface OAuth2Config {
  grantType?: 'authorization_code' | 'authorization_code_with_pkce' | 'implicit' | 'client_credentials' | 'password_credentials' | 'refresh_token' | 'device_code' | 'jwt_bearer';
  selectedTokenId?: string;
  tokenName?: string;
  accessToken?: string;
  headerPrefix?: string;
  addTokenTo?: 'header' | 'query';
  queryParamKey?: string;
  tokenSource?: 'access_token' | 'id_token';
  authUrl?: string;
  accessTokenUrl?: string;
  deviceAuthUrl?: string;
  callbackUrl?: string;
  clientId?: string;
  clientSecret?: string;
  scope?: string;
  state?: string;
  username?: string;
  password?: string;
  refreshToken?: string;
  pkceMethod?: 'S256' | 'plain';
  codeVerifier?: string;
  clientAuthentication?: 'header' | 'body';
  autoRefresh?: boolean;
  jwtAssertionMode?: 'sign' | 'raw';
  jwtAssertion?: string;
  jwtAssertionAlgorithm?: 'HS256' | 'HS384' | 'HS512' | 'RS256' | 'RS384' | 'RS512' | 'ES256' | 'ES384' | 'ES512' | 'PS256' | 'PS384' | 'PS512' | 'EdDSA';
  jwtAssertionSecret?: string;
  jwtAssertionSecretBase64?: boolean;
  jwtAssertionPrivateKey?: string;
  jwtAssertionPrivateKeyPassphrase?: string;
  jwtAssertionPayload?: string;
  jwtAssertionHeaders?: string;
  jwtAssertionExpiresInSeconds?: number;
  extraParams?: Array<{
    id: string;
    key: string;
    value: string;
    enabled: boolean;
    sendIn?: 'auth' | 'token' | 'refresh';
  }>;
}

interface OAuth1Config {
  signatureMethod?: 'HMAC-SHA1' | 'HMAC-SHA256' | 'HMAC-SHA512' | 'RSA-SHA1' | 'RSA-SHA256' | 'RSA-SHA512' | 'PLAINTEXT';
  consumerKey?: string;
  consumerSecret?: string;
  token?: string;
  tokenSecret?: string;
  privateKey?: string;
  callback?: string;
  verifier?: string;
  timestamp?: string;
  nonce?: string;
  version?: string;
  realm?: string;
  addParamsToHeader?: boolean;
  addEmptyParamsToSign?: boolean;
  includeBodyHash?: boolean;
  encodeSignature?: boolean;
}

interface AwsV4Config {
  accessKey?: string;
  secretKey?: string;
  region?: string;
  service?: string;
  sessionToken?: string;
  addAuthDataToQuery?: boolean;
  expires?: number; // integer 1..604800
}

interface DigestAuthConfig {
  username?: string;
  password?: string;
  realm?: string;
  nonce?: string;
  algorithm?: 'MD5' | 'MD5-sess' | 'SHA-256' | 'SHA-256-sess' | 'SHA-512-256' | 'SHA-512-256-sess';
  qop?: 'auth' | 'auth-int';
  nonceCount?: string;
  clientNonce?: string;
  opaque?: string;
  disableRetryRequest?: boolean;
}

interface HawkConfig {
  authId?: string;
  authKey?: string;
  algorithm?: 'sha256' | 'sha1';
  user?: string;
  nonce?: string;
  timestamp?: string;
  ext?: string;
  app?: string;
  dlg?: string;
  includePayloadHash?: boolean;
}

interface EdgeGridConfig {
  accessToken?: string;
  clientToken?: string;
  clientSecret?: string;
  nonce?: string;
  timestamp?: string;
  baseURL?: string;
  headersToSign?: string;
  maxBody?: number; // integer 1..10485760
}

interface AsapConfig {
  algorithm?: 'RS256' | 'RS384' | 'RS512' | 'ES256' | 'ES384' | 'ES512' | 'PS256' | 'PS384' | 'PS512' | 'EdDSA';
  issuer?: string;
  audience?: string;
  subject?: string;
  kid?: string;
  privateKey?: string;
  privateKeyPassphrase?: string;
  claims?: string;
  expiresInSeconds?: number; // integer 1..3600
}

interface NtlmConfig {
  username?: string;
  password?: string;
  domain?: string;
  workstation?: string;
}

interface Collection {
  id: string; // UUID
  workspace_id?: string | null;
  project_id?: string | null;
  name: string;
  description?: string | null;
  variables?: EnvironmentVariable[];
  auth?: {
    type: 'none' | 'bearer' | 'basic' | 'apikey' | 'oauth2' | 'oauth1' | 'awsv4' | 'jwt' | 'digest' | 'hawk' | 'edgegrid' | 'asap' | 'ntlm'; // Root collection auth (cannot use 'inherit'); omitting auth on update preserves existing server auth
    bearerToken?: string;
    basicUsername?: string;
    basicPassword?: string;
    apiKeyKey?: string;
    apiKeyValue?: string;
    apiKeyIn?: 'header' | 'query';
    oauth2?: OAuth2Config;
    oauth1?: OAuth1Config;
    awsv4?: AwsV4Config;
    jwt?: JwtConfig;
    digest?: DigestAuthConfig;
    hawk?: HawkConfig;
    edgegrid?: EdgeGridConfig;
    asap?: AsapConfig;
    ntlm?: NtlmConfig;
  };
  min_role: 'admin' | 'maintainer' | 'contributor' | 'reader';
  version: number; // int64 OCC counter
  created_by: string; // UUID
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  last_modified_by?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null; // Tombstone
  deleted_by?: string | null;
  deleted_by_name?: string | null;
  deleted_by_email?: string | null;
  deleted_by_inactive?: boolean;
  items?: CollectionItem[];
}
```

### 3. CollectionItem (Folders & Requests)
```typescript
interface CollectionItem {
  id: string; // UUID
  collection_id: string; // UUID
  parent_id?: string | null; // UUID of parent folder or null if root
  type: 'folder' | 'request';
  name: string;
  description?: string | null; // Optional Markdown description (max 65536 bytes, valid UTF-8, dangerous HTML/script tags & executable URIs rejected with HTTP 400)
  sort_order: number;
  method?: string; // 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | etc.
  url?: string;
  params?: Array<{ id: string; key: string; value: string; enabled: boolean; description?: string }>;
  path_variables?: Array<{ id: string; key: string; value: string; enabled: boolean; description?: string }>;
  headers?: Array<{ id: string; key: string; value: string; enabled: boolean; description?: string }>;
  auth?: {
    type: 'inherit' | 'none' | 'bearer' | 'basic' | 'apikey' | 'oauth2' | 'oauth1' | 'awsv4' | 'jwt' | 'digest' | 'hawk' | 'edgegrid' | 'asap' | 'ntlm'; // Supported on both 'folder' and 'request' items; omitting auth on update preserves existing server auth
    bearerToken?: string;
    basicUsername?: string;
    basicPassword?: string;
    apiKeyKey?: string;
    apiKeyValue?: string;
    apiKeyIn?: 'header' | 'query';
    oauth2?: OAuth2Config;
    oauth1?: OAuth1Config;
    awsv4?: AwsV4Config;
    jwt?: JwtConfig;
    digest?: DigestAuthConfig;
    hawk?: HawkConfig;
    edgegrid?: EdgeGridConfig;
    asap?: AsapConfig;
    ntlm?: NtlmConfig;
  };
  body_type?: 'none' | 'json' | 'xml' | 'raw' | 'x-www-form-urlencoded' | 'form-data' | 'binary' | 'graphql';
  raw_type?: 'text' | 'json' | 'xml' | 'html';
  body_content?: string;
  graphql_query?: string | null;
  graphql_variables?: string | null;
  body_form_data?: Array<{
    id?: string;
    key?: string;
    type?: 'text' | 'file';
    value?: string;
    contentType?: string; // Optional per-part MIME Content-Type (max 255 chars, no control chars)
    description?: string;
    enabled?: boolean;
    fileName?: string;
    fileSize?: number;
    fileType?: string;
    needsReselection?: boolean;
  }>;
  pre_request_script?: string | null;
  post_response_script?: string | null;
  settings?: {
    followRedirects?: boolean; // Default true (Desktop Single Request mode)
    timeoutMs?: number; // 0 = no timeout, 1..600000 = custom ms (rejects unknown keys such as ignoreSslErrors)
  } | null;
  version: number; // int64 OCC counter
  created_by?: string | null;
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  last_modified_by?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null; // Tombstone
  deleted_by?: string | null;
  deleted_by_name?: string | null;
  deleted_by_email?: string | null;
  deleted_by_inactive?: boolean;
  items?: CollectionItem[]; // Present on nested import payloads only; GET /collections/{id} returns a flat array linked via parent_id
}
```

### 4. Environment
```typescript
interface Environment {
  id: string; // UUID
  workspace_id?: string | null;
  project_id?: string | null;
  name: string;
  variables: Array<{
    id: string;
    key: string;
    value: string;
    enabled: boolean;
  }>;
  min_role: 'admin' | 'maintainer' | 'contributor' | 'reader';
  version: number; // int64 OCC counter
  created_by?: string | null;
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  last_modified_by?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null; // Tombstone
  deleted_by?: string | null;
  deleted_by_name?: string | null;
  deleted_by_email?: string | null;
  deleted_by_inactive?: boolean;
}
```

### 5. CloudRunReportMeta & Detail
```typescript
interface CloudReportMeta {
  id: string; // Server UUID
  client_report_id: string;
  workspace_id?: string | null;
  project_id?: string | null;
  report_kind: 'performance' | 'functional' | 'chained';
  source_type: 'collection' | 'folder' | 'request' | 'chain';
  source_id: string;
  source_collection_id?: string | null;
  chain_id?: string | null;
  title: string;
  status: 'completed' | 'stopped' | 'failed';
  imported: boolean;
  min_role: 'admin' | 'maintainer' | 'contributor' | 'reader';
  started_at: string; // RFC 3339
  duration_ms: number;
  payload_bytes: number;
  summary_json: Record<string, unknown>;
  created_by: string; // UUID
  created_by_name: string;
  created_at: string; // RFC 3339
}

interface CloudReportDetail extends CloudReportMeta {
  report_json: Record<string, unknown>; // Full sanitized Performance/Functional/Chained report
}
```

### 6. Team & Project
```typescript
interface Team {
  id: string; // UUID
  name: string;
  description?: string | null;
  created_by: string; // UUID
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  last_modified_by?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
  created_at: string; // RFC 3339
  updated_at: string; // RFC 3339
  deleted_at?: string | null; // Tombstone
  deleted_by?: string | null;
  deleted_by_name?: string | null;
  deleted_by_email?: string | null;
  deleted_by_inactive?: boolean;
  user_role?: 'admin' | 'member';
}

interface Project {
  id: string; // UUID
  team_id: string; // UUID
  name: string;
  description?: string | null;
  created_by: string; // UUID
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_inactive?: boolean;
  last_modified_by?: string | null;
  last_modified_by_name?: string | null;
  last_modified_by_email?: string | null;
  last_modified_by_inactive?: boolean;
  created_at: string; // RFC 3339
  updated_at: string; // RFC 3339
  deleted_at?: string | null; // Tombstone
  deleted_by?: string | null;
  deleted_by_name?: string | null;
  deleted_by_email?: string | null;
  deleted_by_inactive?: boolean;
  user_role?: 'admin' | 'maintainer' | 'contributor' | 'reader';
  permissions?: string[];
}
```

---

## ⚡ Verification & Testing Workflow

When testing your new backend against the AirREST Chrome Extension and Hub:

1. **Verify CORS**:
   Open Chrome DevTools Console from any webpage and run:
   ```javascript
   fetch('http://localhost:8080/api/v1/health')
     .then(r => r.json())
     .then(console.log);
   ```
   Must resolve `{ success: true, data: { status: "healthy", ... } }` without CORS errors.

2. **Verify Postman / AirREST Collection**:
   Import `backend/airrest_api_collection.json`. Set `baseUrl` to your server's address. Run:
   - `Superadmin Login` -> should extract JWT token to environment.
   - `List Private Workspaces` -> should return default workspace.
   - `Create Team` -> should succeed.
   - `Pull Delta` -> should return collections, items, environments, and server_time.

3. **Verify in Chrome Extension**:
   - Open AirREST Extension settings.
   - Set **Cloud API URL** to your backend URL.
   - Log in with your Superadmin account.
   - Trigger manual sync or import a collection.
   - Check that collections and environments appear in the sidebar.

4. **Verify in AirREST Hub**:
   - Open AirREST Hub (`npm run dev:hub`).
   - Log in using your backend URL.
   - Manage teams, projects, and member permissions.

---

## 🛠️ Code Generation from OpenAPI Contract

You can automatically scaffold server stubs in any language using [OpenAPI Generator](https://openapi-generator.tech):

### Java (Spring Boot)
```bash
npx @openapitools/openapi-generator-cli generate \
  -i backend/openapi.yaml \
  -g spring \
  -o backend-java \
  --additional-properties=basePackage=id.adiputera.airrest,interfaceOnly=true,useSpringBoot3=true
```

### Python (FastAPI)
```bash
npx @openapitools/openapi-generator-cli generate \
  -i backend/openapi.yaml \
  -g python-fastapi \
  -o backend-python
```

### TypeScript (NestJS / Express)
```bash
npx @openapitools/openapi-generator-cli generate \
  -i backend/openapi.yaml \
  -g typescript-nestjs \
  -o backend-nestjs
```

### C# (ASP.NET Core)
```bash
npx @openapitools/openapi-generator-cli generate \
  -i backend/openapi.yaml \
  -g aspnetcore \
  -o backend-csharp
```

### Rust (Axum)
```bash
npx @openapitools/openapi-generator-cli generate \
  -i backend/openapi.yaml \
  -g rust-axum \
  -o backend-rust
```

### Atomic request/folder move (1.3.12)

`POST /api/v1/items/{id}/move` moves an existing item within the same workspace or project. The authenticated user requires `collection:write` and must meet `min_role` on **both** collections. This is item authoring, not the `collection:move` permission for moving collection containers between scopes.

```json
{
  "source_collection_id": "11111111-1111-4111-8111-111111111111",
  "target_collection_id": "22222222-2222-4222-8222-222222222222",
  "target_parent_id": null
}
```

Both collection IDs are required nonzero UUID strings. `target_parent_id` is an optional UUID string or null; omitted/null selects the target root. The parent must be an active folder in the destination; cycles, cross-scope moves, and moves resulting in total nesting depth > `32` (`maxItemMoveDepth`) are rejected with `400`. Requests and all folder descendants retain their IDs and payloads. The root is appended to the destination siblings; child ordering is preserved. Item versions and both collection versions/timestamps advance in one transaction so subsequent cloud pulls see the change.

The source collection is the location precondition; this endpoint does not accept `base_version`. A changed source location or collection access snapshot returns `409 CONFLICT`. Repeating an identical cross-collection move already at the requested destination returns success. Other responses: `200` standard success envelope with `data.message = "item moved successfully"`; `400 BAD_REQUEST` for malformed/invalid destinations; `401 UNAUTHORIZED`; `403 FORBIDDEN` for denied access; `404 NOT_FOUND` for missing/deleted items or collections; `500 SERVER_ERROR` for transaction failure. Global body limits and admission/deadline handling can return `413`/`503`.

The frontend waits for both collections' queued saves, blocks further saves in those collections while moving, and commits its local tree only after server success. Open tab IDs, response caches, unsaved edits, and undo history stay unchanged. Failed or cancelled moves retain the local source tree and report an error. A workspace sync in progress must finish before a move starts. Before sending a move, both local collection snapshots persist `_needsMoveReconciliation`. Success or a definite 400/403/404 rejection clears it. A lost reply, cancellation, conflict, or server failure leaves it set: saves/import uploads are blocked and the cache is considered stale until cloud detail refresh reconciles the location, even after restart or a failed detail fetch. This marker is local metadata and is never sent in API/Postman payloads. Repeating the same cross-collection move is idempotent.

**Do not implement moves using `/sync/import-batch`.** Import intentionally creates a fresh ID when an incoming item ID belongs to another collection and does not delete omitted source items. Import semantics remain unchanged. Deploy a backend supporting the move endpoint before using cloud moves from client 1.3.12; older backends return an error without a local move or an import fallback.

### Atomic collection & item duplicate (1.3.13)

Three idempotent create-only endpoints implement Duplicate with transaction-scoped `FOR SHARE` / `FOR UPDATE` authorization (`pgx.Tx`), fresh server-generated UUIDs, Unicode rune name validation (`<= 150` runes for root final name and all descendants), `5000` item / `32` combined depth bounds, and `FormDataItem` attachment metadata preservation (`fileName`, `fileSize`, `fileType`, `needsReselection`):

1. **`POST /api/v1/collections/{id}/duplicate`**:
   - Clones a cloud collection and all active items (`deleted_at IS NULL`) to `target_workspace_id` or `target_project_id`.
   - Naming: appends literal `" copy"` when source and target share the same workspace/project ID; keeps source name across different workspaces/projects.
   - Access: requires `collection:write` + `min_role` on source and `collection:write` on target (supports `personal → personal`, `personal → project`, and `project → project` across teams; blocks `project → personal` with `403`). If `targetRole < source.min_role` on a project destination, `min_role` is clamped to `targetRole` to prevent self-lockout.
2. **`POST /api/v1/collections/import-duplicate`**:
   - Uploads an offline collection into a cloud workspace/project with `min_role = 'reader'`.
   - Accepts identity JSON up to `4 MiB` or gzip-compressed JSON up to `3,000,000` wire bytes / `16 MiB` decoded.
3. **`POST /api/v1/items/{id}/duplicate`**:
   - Clones a request or folder subtree into `target_collection_id` (root or `target_parent_id` folder) within the same workspace/project, appending at `MAX(sort_order) + 1`.
   - Naming: appends literal `" copy"` to the duplicated root only when `target_collection_id == source_collection_id`; descendant names stay unchanged.
   - Snapshot-first cloning safely supports duplicating a folder into itself or its own descendants as long as `targetParentDepth + subtreeDepth <= 32`.

All three endpoints reserve `(actor_id, operation_id)` in `duplicate_operations` with a canonical SHA-256 payload fingerprint and return HTTP `201` with a compact receipt (`status: "committed" | "committed_deleted" | "expired_committed"`). Replaying the same `operation_id` with an identical payload revalidates current actor access and returns the live receipt without creating a second copy (and without resurrecting deleted copies); reusing `operation_id` with a different fingerprint returns `409 CONFLICT`. Clients hydrate active collections via `GET /api/v1/collections/{id}` or delta pull instead of relying on unbounded inline response snapshots.

### Atomic environment duplicate (1.8.0)

Two idempotent create-only endpoints extend `duplicate_operations` (`kind IN ('environment', 'import_duplicate_env')`) with transaction-scoped `FOR SHARE` / `FOR UPDATE` authorization (`env:write` + source `min_role` check), fresh server-generated UUIDs for the environment and every variable row, `<= 100` Unicode rune name validation, `<= 5000` variables limit, and removal of client-local `currentValue` overrides:

1. **`POST /api/v1/environments/{id}/duplicate`**:
   - Clones a cloud environment to `target_workspace_id` or `target_project_id`.
   - Naming: appends literal `" copy"` when source and target share the same workspace/project ID; keeps source name across different workspaces/projects.
   - Access: requires `env:write` + `min_role` on source and `env:write` on target (supports `personal → personal`, `personal → project`, and `project → project`; blocks `project → personal` with `403`). If `targetRole < source.min_role` on a project destination, `min_role` is clamped to `targetRole` to prevent self-lockout.
2. **`POST /api/v1/environments/import-duplicate`**:
   - Uploads an offline environment into a cloud workspace/project with `min_role = 'reader'`.
   - Accepts identity JSON up to `4 MiB` or gzip-compressed JSON up to `3,000,000` wire bytes / `16 MiB` decoded.

Both endpoints return `201` with `DuplicateEnvironmentReceipt` (`operation_id`, `status`, `environment_id`, `workspace_id`, `project_id`, `name`, `min_role`, `version`, `updated_at`, `variable_count`). Clients hydrate the newly created environment via `GET /api/v1/environments/{id}` when it belongs to the active scope, resetting local `currentValue` to `initialValue` so session secrets do not leak into copies.

### Saved Examples, Summary Projection, Per-Op Patch & Atomic Collection Replace (1.4.0)

Request items (`type === "request"`) persist Postman-compatible `examples` (`JSONB NOT NULL DEFAULT '[]'::jsonb`; folders are enforced to `examples = '[]'::jsonb`):

1. **Format, Size & Validation Rules**:
   - Limits: max **512 KiB** per serialized example, max **50** examples per item, max **2 MiB** UTF-8 total `examples` JSON per item, max **150** Unicode runes for `name` (trimmed non-empty), `100 <= code <= 599`, unique `id` per parent item, `revision >= 1`.
   - Formats: `json`, `xml`, or `html` (`application/*` or `text/*` MIME allowlist; textual SVG allowed under `application/xml` or `text/xml`, `image/svg+xml` and other `image/*`/`model/*` rejected; NUL bytes `\u0000`, BOM-only payloads, and invalid UTF-8 rejected; strict JSON / XML well-formedness / HTML checks without leaking payload bytes in validation errors).
2. **`OptionalRawJSON` Semantics (`UpdateItem`, `ImportBatch`, `SyncPush`)**:
   - `examples` **absent**: preserves existing server `examples` (`ImportBatch` keeps `collection_items.examples` intact; regular tab saves omit `examples`).
   - `examples: null`: rejected with `400 BAD_REQUEST`.
   - `examples: []`: clears all examples on the item (under OCC `base_version` for `UpdateItem`).
3. **Summary Projection vs Full Hydration**:
   - `GET /api/v1/collections/{id}`, `PUT /api/v1/collections/{id}/reorder` (`/items/reorder`, both gzip-enabled), and `GET /api/v1/sync/pull` NEVER return inline example bodies: they project `example_count`, `example_summaries` (`id`, `revision`, `name`, `code`, `status`, `_postman_previewlanguage`, `body_size_bytes`), and `examples_loaded` (`false` when count > 0, `true` when 0) within a safe ~2.5 MiB raw response budget (setting `example_summaries_truncated: true` if omitted to stay under transfer limits).
   - `GET /api/v1/items/{id}` (gzip-enabled, returns `403 FORBIDDEN` vs `404 NOT_FOUND` strictly) returns full `examples` with `examples_loaded: true`.
   - `GET /api/v1/collections/{id}/examples?cursor=&limit=&include_body=false|true` (gzip-enabled, RepeatableRead snapshot) paginates collection items with `collection_version` consistency for full Postman export / bulk hydration.
4. **Per-Operation Mutation (`PATCH /api/v1/items/{id}/examples`)**:
   - Payload: `{ operation_id, op: "add" | "rename" | "delete", base_version, example?, example_id?, base_example_revision?, name? }` (gzip-enabled response).
   - Executes in one transaction (`item_example_operations` receipt `(actor_id, operation_id)` -> `collections` lock -> `collection_items` lock). Updates only `examples`, `version`, `updated_at`, `last_modified_by` without touching `parent_id`, `sort_order`, or request columns. Replaying same `operation_id` + matching fingerprint returns cached receipt without spurious `409`; `rename` increments `example.revision`.
5. **Atomic Collection Replace (`POST /api/v1/collections/{id}/replace`)**:
   - Accepts identity or gzip JSON (`DecodeGzipRequest` + `RequireSingleJSONDocument`), `{ operation_id, base_version, collection }`. Soft-deletes omitted items, upserts aligned items + examples, bumps `version`, and records a durable receipt in `collection_replace_operations` inside one ACID transaction.
6. **Feature Capability & Batch Receipt**:
   - `GET /api/v1/feature-policy` includes `capabilities.saved_examples: true` by default within its extensible `capabilities` map (`Record<string, boolean>`).
   - `POST /api/v1/sync/import-batch` returns `imported_examples` and `item_versions`.


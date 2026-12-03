# AirREST Authorization & RBAC Matrix

AirREST enforces a **two-layer authorization model** separating platform/access administration from workspace and project data access:

1. **System Roles & Capabilities** (`superadmin`, `access_manager`, `admin`, `user`): Govern account administration, team/project lifecycle management, global settings, and whether a principal bypasses explicit workspace/project membership.
2. **Team, Project & Resource RBAC** (`TeamRole`, `ProjectRole`, and `min_role`): Govern access to teams, projects, collections, folders, requests, saved examples, environments, sync operations, and cloud run reports.

---

## 1. System Roles & Capabilities (`User.permissions`)

Every authenticated user receives a deterministic `permissions` array derived from their `role`:

| Capability | `superadmin` | `access_manager` (UAM) | `admin` | `user` | Purpose |
|---|:---:|:---:|:---:|:---:|---|
| `users:read` | ✅ | ✅ | ✅ (scoped) | ❌ | Open Hub **Users** console (`admin` sees self, `created_by = self`, and active co-team members) |
| `users:create` | ✅ | ✅ | ✅ (`user` only) | ❌ | Provision new accounts |
| `users:update` | ✅ | ✅ | ❌ | ❌ | Edit profile metadata and reset passwords (non-`superadmin` for `access_manager`) |
| `users:delete` | ✅ | ✅ | ❌ | ❌ | Soft-deactivate and reactivate accounts (non-`superadmin` for `access_manager`) |
| `users:manage_all` | ✅ | ✅ (non-`superadmin`) | ❌ | ❌ | Manage non-`superadmin` accounts (`admin`/`access_manager`/`user`) and change system roles (`PUT /api/v1/admin/users/{userId}/role`) |
| `teams:create` | ✅ | ✅ | ✅ | ❌ | Create new teams |
| `teams:update` | ✅ | ✅ | ✅ (Team Admin) | ❌ | Update team name/description |
| `teams:delete` | ✅ | ✅ | ✅ (Team Admin) | ❌ | Soft-delete teams |
| `teams:manage_all` | ✅ | ✅ | ❌ | ❌ | Discover and administer **all** teams in Hub without explicit team membership (except self/peer `access_manager` assignment) |
| `projects:create` | ✅ | ✅ | ✅ (Team Admin; also Team Admin `user`) | ❌ | Create projects inside a team (all Team Admins can create projects in their team) |
| `projects:update` | ✅ | ✅ | ✅ (Team Admin / Project Admin; also Team/Project Admin `user`) | ❌ | Update project name/description |
| `projects:delete` | ✅ | ✅ | ✅ (Team Admin / Project Admin; also Team/Project Admin `user`) | ❌ | Soft-delete projects |
| `projects:manage_all` | ✅ | ✅ | ❌ | ❌ | Discover and administer **all** projects & memberships in Hub without explicit membership (parent-team & UAM guards apply) |
| `workspace:bypass` | ✅ | ❌ | ❌ | ❌ | Universal read/write bypass across personal workspaces, teams, and projects |
| `system:settings` | ✅ | ❌ | ❌ | ❌ | Read/update **Global Feature Controls** (`/admin/feature-policy`), view security audit logs (`/admin/audit-logs`), and trigger retention cleanup |

> [!IMPORTANT]
> **`access_manager` vs `superadmin`**: `access_manager` can administer non-`superadmin` users (`user`, `admin`, `access_manager`) and all teams/projects in AirREST Hub, **but cannot create, view/modify/reset/deactivate/reactivate/promote/demote `superadmin` accounts, assign themselves or peer `access_manager` accounts into teams/projects unless already an explicit Team/Project Admin, and does not hold `workspace:bypass` or `system:settings`**. In Extension/Desktop (`?scope=workspace`), an `access_manager` only sees workspaces, teams, and projects where they have explicit membership. In Hub, unassigned project **Collections** and **Environments** display an **Access Management Only** state unless explicitly assigned, and an assigned `access_manager` only exercises data/metadata capabilities matching their explicit `ProjectRole`.

---

## 2. User & System Administration Matrix (Hub & `/api/v1/admin/*`)

| Operation | `superadmin` | `access_manager` | `admin` | `user` | Endpoint & Notes |
|---|:---:|:---:|:---:|:---:|---|
| List Users (Active & Inactive) | ✅ (All) | ✅ (All) | ✅ (Scoped) | ❌ | `GET /api/v1/admin/users` (`admin` sees self, users with `created_by = self`, and active co-team members) |
| Search Users (Team/Project Invite) | ✅ | ✅ | ✅ | ✅ | `GET /api/v1/users/search?q=...` (excludes `superadmin`; returns minimal `{ id, email, name, avatar_url }`) |
| Provision `user` Account | ✅ | ✅ | ✅ | ❌ | `POST /api/v1/admin/users` (audit-logged) |
| Provision `admin` / `access_manager` Account | ✅ | ✅ | ❌ | ❌ | `POST /api/v1/admin/users` (requires `users:manage_all`, audit-logged) |
| Provision `superadmin` Account | ✅ | ❌ | ❌ | ❌ | `POST /api/v1/admin/users` (strictly `superadmin` only) |
| Edit Profile / Reset Password (`user`, `admin`, `access_manager` target) | ✅ | ✅ | ❌ | ❌ | `PUT /api/v1/admin/users/{userId}`, `PUT .../password` (password reset revokes target sessions & audit-logged) |
| Edit Profile / Reset Password (`superadmin` target) | ✅ | ❌ | ❌ | ❌ | Strictly `superadmin` only (`403 FORBIDDEN` for `access_manager`/`admin`) |
| Deactivate / Reactivate (`user`, `admin`, `access_manager` target) | ✅ | ✅ | ❌ | ❌ | `DELETE /api/v1/admin/users/{userId}`, `POST .../reactivate` (audit-logged) |
| Deactivate / Reactivate (`superadmin` target) | ✅ | ❌ | ❌ | ❌ | Self-deactivation, deleting the last active `superadmin`, and touching `superadmin` without root privileges are blocked |
| Change System Role (to/from non-`superadmin`) | ✅ | ✅ | ❌ | ❌ | `PUT /api/v1/admin/users/{userId}/role` (anti-self-change, revokes target sessions, audit-logged) |
| Promote to / Demote `superadmin` | ✅ | ❌ | ❌ | ❌ | `PUT /api/v1/admin/users/{userId}/role` (last-`superadmin` guard, strictly `superadmin` only) |
| View Security Audit Logs | ✅ | ❌ | ❌ | ❌ | `GET /api/v1/admin/audit-logs` (supports `action`, `target_type`, `actor_id`, `target_id`, `team_id`, `project_id`, `before`, `limit`; requires `system:settings`) |
| View & Update Global Feature Controls | ✅ | ❌ | ❌ | ❌ | `GET/PUT /api/v1/admin/feature-policy` (requires `system:settings`) |
| Trigger Retention Cleanup | ✅ (or Cron) | ❌ | ❌ | ❌ | `POST /api/v1/admin/retention/cleanup` (`superadmin` JWT or `X-Cron-Secret`) |

---

## 3. Team & Project Management Matrix (Hub vs Workspace Scopes)

Management views in Hub use default `?scope=management`, while workspace clients (Extension & Desktop) use `?scope=workspace`.

| Operation | `superadmin` | `access_manager` | `admin` (Team Admin) | `user` (Team Admin) | `admin` / `user` (Team Member) | Non-Member (`admin`/`user`) |
|---|---|---|---|---|---|---|
| List Teams in Hub (`scope=management`) | All teams | All teams | Only member teams | Only member teams | Only member teams | None |
| List Teams in Extension/Desktop (`scope=workspace`) | All teams | Only member teams | Only member teams | Only member teams | Only member teams | None |
| Create Team (`POST /api/v1/teams`) | ✅ (joins as Team Admin) | ✅ (no auto-membership) | ✅ (joins as Team Admin) | ❌ | ✅ (`admin`) / ❌ (`user`) | ✅ (`admin`) / ❌ (`user`) |
| Edit / Delete Team (`PUT/DELETE /api/v1/teams/{id}`) | ✅ | ✅ | ✅ | ❌ (lacks `teams:update/delete`) | ❌ | ❌ |
| List / Add / Remove Team Members | ✅ | ✅ (blocks self/peer `access_manager` unless Team Admin) | ✅ | ✅ | ❌ (list only; cannot mutate) | ❌ |
| List Projects in Hub (`scope=management`) | All projects | All projects | All team projects | All team projects | Only assigned projects | ❌ |
| List Projects in Extension/Desktop (`scope=workspace`) | All projects | Only assigned projects | All team projects | All team projects | Only assigned projects | ❌ |
| Create Project (`POST /api/v1/teams/{id}/projects`) | ✅ | ✅ (no auto-membership) | ✅ (becomes Project Admin) | ✅ (becomes Project Admin) | ❌ | ❌ |
| Edit / Delete Project (`PUT/DELETE /api/v1/projects/{id}`) | ✅ | ✅ | ✅ | ✅ | ✅ (Project Admin only) | ❌ |
| Assign / Remove Project Members | ✅ | ✅ (blocks self/peer `access_manager` unless Project Admin) | ✅ | ✅ | ✅ (Project Admin only) | ❌ |
| Configure Collection / Environment `min_role` in Hub | ✅ | ❌ (unless assigned `admin`/`maintainer`) | ✅ | ✅ | ✅ (Project `admin` / `maintainer` only) | ❌ |

Notes:
- **Superadmin Protection**: Non-`superadmin` callers (including `access_manager`, Team Admins, and Project Admins) cannot modify or remove a `superadmin` member's team or project membership; any `superadmin` member of a parent team is automatically represented as a `Project Admin` in its projects.
- **Anti-Self-Elevation (`access_manager`)**: Unassigned `access_manager` accounts (without explicit Team Admin / Project Admin membership) cannot assign themselves or another `access_manager` to a team or project (`403 FORBIDDEN`) to preserve UAM vs workspace-data separation.
- **Parent-Team Membership Invariant**: Assigning any user to a project (`POST /api/v1/projects/{id}/members`) strictly requires active membership in that project's parent team for **all** callers (including `superadmin` and `access_manager`).

---

## 4. Workspace & Project Data Matrix (`ProjectRole`)

When accessing project data (`collections`, `items`, `environments`, `reports`, `sync`), a `Team Admin` automatically resolves to `ProjectRole = admin`, and `superadmin` bypasses membership checks via `workspace:bypass`. An unassigned `access_manager` receives **Access Management Only** (`Forbidden` on data endpoints).

| Role | Effective Permissions | Read Data (`min_role` OK) | Create / Edit Items & Envs | Modify `min_role` | Duplicate Resources | Move Collection | Delete Collection / Env | Sync Cloud Reports |
|---|---|---|---|---|---|---|---|---|
| `superadmin` (`workspace:bypass`) | `*` (all scopes) | ✅ (all `min_role`) | ✅ | ✅ | ✅ | ✅ (policy gated) | ✅ (policy gated) | ✅ (list/get/upsert/delete all) |
| **Project `admin`** | `*` | ✅ (all `min_role`) | ✅ | ✅ (any `min_role`) | ✅ | ✅ (policy gated) | ✅ (policy gated) | ✅ (list/get/upsert/delete all accessible) |
| **Project `maintainer`** | `collection:read/write/delete/move`, `env:read/write/delete` | ✅ (`maintainer` & below) | ✅ | ✅ (up to `maintainer`) | ✅ | ✅ (policy gated) | ✅ (policy gated) | ✅ (list/get/upsert; delete any accessible) |
| **Project `contributor`** | `collection:read/write`, `env:read/write` | ✅ (`contributor` & below) | ✅ | ❌ | ✅ | ❌ | ❌ | ✅ (list/get/upsert; delete own only) |
| **Project `reader`** | `collection:read`, `env:read` | ✅ (`reader` only) | ❌ | ❌ | ❌ | ❌ | ❌ | Read-only (`list`/`get` `reader` reports only) |
| Unassigned `access_manager` | Hub management only | ❌ (`Access Management Only`) | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |

Notes:
- **Global Feature Policy Gates**: `collection.delete` and `collection.move` can be disabled globally by `superadmin` (`system:settings`). When disabled, the backend rejects matching delete/move requests regardless of project role.
- **Personal Cloud Workspaces**: Accessible strictly by the workspace `owner_id` (unless the actor holds `workspace:bypass`).

---

## 5. Resource Minimum Role (`min_role`) Visibility Matrix

Every project collection, environment, and synced cloud report carries a `min_role` threshold (`reader` < `contributor` < `maintainer` < `admin`). Access requires `rank(userEffectiveProjectRole) >= rank(resource.min_role)` (unless holding `workspace:bypass`):

| User Effective Project Role | `min_role = reader` | `min_role = contributor` | `min_role = maintainer` | `min_role = admin` |
|---|:---:|:---:|:---:|:---:|
| **`superadmin` (`workspace:bypass`)** | ✅ | ✅ | ✅ | ✅ |
| **Project `admin` (or Team Admin)** | ✅ | ✅ | ✅ | ✅ |
| **Project `maintainer`** | ✅ | ✅ | ✅ | ❌ |
| **Project `contributor`** | ✅ | ✅ | ❌ | ❌ |
| **Project `reader`** | ✅ | ❌ | ❌ | ❌ |

> [!NOTE]
> For **Chained Cloud Reports**, the backend automatically derives `min_role` as the **highest** `min_role` across all referenced collections in that chain, so `reader` or `contributor` accounts cannot view chain reports touching higher-privilege collections.

---

## 6. Source Implementation References

- Backend capabilities & system roles: [`backend/core/domain/user.go`](backend/core/domain/user.go), [`backend/core/service/auth_service.go`](backend/core/service/auth_service.go)
- Router middleware capability gates: [`backend/core/app/app.go`](backend/core/app/app.go)
- Team & Project scoping (`?scope=management|workspace`): [`backend/core/service/team_service.go`](backend/core/service/team_service.go), [`backend/core/service/project_service.go`](backend/core/service/project_service.go)
- Resource `min_role` & Cloud Reports RBAC: [`backend/core/service/collection_service.go`](backend/core/service/collection_service.go), [`backend/core/service/environment_service.go`](backend/core/service/environment_service.go), [`backend/core/service/report_service.go`](backend/core/service/report_service.go)
- Hub capability guards & UI permissions: [`apps/hub/src/lib/permissions.ts`](apps/hub/src/lib/permissions.ts)
- API & endpoint contract reference: [`backend/API_CONTRACT.md`](backend/API_CONTRACT.md)

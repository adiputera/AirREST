# Changelog — AirREST Backend API

All notable changes to the AirREST backend service and REST API are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.30.0] - 2026-12-30

### Added
- **Release publish reconciliation `mode` (`upsert` | `replace`)**: `POST /api/v1/internal/releases` (and the release publisher CLI via `--mode`) now accepts an optional `mode` field defaulting to `upsert`. In `upsert` mode, publishing a subset of platforms merges submitted assets into the existing release without removing untouched platforms and preserves existing release notes when omitted/empty. In `replace` mode, existing assets omitted from the payload are removed and notes are overwritten directly. Invalid values return `400 BAD_REQUEST`.

### Changed
- **Scoped integrity checks and in-place asset updates on publish**: Both publish modes update matching `(platform, installer_type)` assets in place—preserving `download_count` when `sha256` is unchanged and resetting it when `sha256` changes—and run `HEAD` and background SHA-256 verification only for the assets submitted in the request.

## [1.29.0] - 2026-12-29

### Added
- **Release asset visibility endpoint**: Added `PATCH /api/v1/admin/releases/{releaseId}/assets/{assetId}` (`system:settings`) to show or hide individual release assets from the public download feed (`is_download_visible`) with security audit logging, without affecting desktop auto-updater manifests or updater downloads.

### Changed
- **All release assets visible by default on publish**: Automated release publishing now marks macOS `.app.tar.gz` bundles as visible alongside `.dmg` installers by default, leaving per-asset hiding under administrator control in the Hub.

## [1.28.0] - 2026-12-28

### Added
- **User memberships inspection endpoint**: Added `GET /api/v1/admin/users/{userId}/memberships` (`users:read`) returning a target user's active team and project memberships filtered to the caller's visibility scope. Global viewers (`superadmin`, `auditor`, `access_manager`) receive all active memberships read-only, while scoped `admin` callers receive only permitted entries plus server-computed hidden counts (`hidden_teams_count`, `hidden_teams_projects_count`, `hidden_projects_count`, and per-team `hidden_projects_count`) without exposing hidden resource identifiers.
- **Resolved audit actor metadata on admin user listings**: `GET /api/v1/admin/users` now joins and returns creator, last modifier, and deleter display names, emails, and inactive flags (`created_by_*`, `last_modified_by_*`, `deleted_by_inactive`).
- **Team and project member audit trail**: Added migration `031_member_audit_trail.sql` adding `created_by` and `last_modified_by` to `team_members` and `project_members` (backfilled from initial parent creators first, then `security_audit_logs`). Upserts preserve `created_by`/`created_at` and update `last_modified_by`/`updated_at` only when a member's role changes, and member/membership responses now return resolved `created_by_*` and `last_modified_by_*` actor metadata.

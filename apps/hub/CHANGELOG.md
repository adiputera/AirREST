# Changelog — AirREST Admin Hub

All notable changes to the AirREST Admin Hub web portal are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.29.0] - 2026-12-29

### Added
- **Download page visibility toggle**: Added a **Download Page** (`Shown` / `Hidden`) toggle with confirmation dialog per installer asset inside the **Releases** management view so administrators can control which builds appear in the public download section without affecting auto-updates.

### Changed
- **Uniform installer cards**: Removed the `Recommended` badge and primary highlight styling from the first installer option on the landing page so all available downloads have equal visual weight.
- **Dynamic install hints**: Landing page install instructions now detect which artifacts are actually available for each OS (Windows `.exe`/`.msi`, macOS `.dmg` and `.app.tar.gz` extraction guidance, Linux `.AppImage`/`.deb`/`.rpm`) instead of mentioning missing package formats.

### Fixed
- **Landing page mobile download layout**: Prevented horizontal overflow on narrow screens, kept all four OS tabs visible side-by-side without clipped scrolling, wrapped long installer filenames cleanly, moved the SHA-256 copy control onto its own touch-friendly row, and sized mobile download, refresh, and fallback controls for comfortable tapping.

## [1.28.0] - 2026-12-28

### Added
- **Expandable user directory rows**: Click any user row (or its chevron toggle) in the Users directory to expand multiple rows simultaneously and inspect full user metadata including User ID (with one-click copy), last login and last token refresh timestamps, creator and last-modifier audit details (with inactive badges), and deactivation metadata on the Inactive Users tab.
- **Teams & Projects membership modal**: Open a read-only hierarchical view of a user's active team and project memberships grouped by team directly from the expanded user row. Scoped admins see only permitted teams and projects alongside server-computed counts for hidden items, and the action is disabled with an explanatory tooltip for inactive users.
- **User Audit Logs modal**: Inspect security audit events for a user in a compact two-tab modal (**As Actor** and **As Target**) with refresh and **Load more** pagination, visible only to accounts holding audit read access.
- **Quick search by user ID**: The Users directory search box now matches user IDs (case-insensitive substring) in addition to names and email addresses.
- **Expandable member audit details**: Click any member row in Teams, Projects, or inside the Users **Teams & Projects** modal to expand multiple entries simultaneously and inspect **Added** and **Last Modified** timestamps and actor details (including inactive actor badges).
- **Landing page feature showcase**: Added a detailed overview of AirREST app capabilities and platform highlights below the Release Notes section.

### Changed
- **Unified landing page downloader**: Replaced the separate hero download card and lower platform list with a single OS-tabbed downloader card featuring keyboard-accessible tabs, availability indicators, recommended installer badges, and SHA-256 copy controls.

### Fixed
- **Missing OS download fallback**: When a detected operating system has no build in the active release, the landing page now keeps that platform tab active and displays an explicit unavailable notice with quick links to available platforms instead of silently offering Windows installers.

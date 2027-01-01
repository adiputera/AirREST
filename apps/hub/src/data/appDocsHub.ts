/**
 * AirREST documentation section: App & Administration (Settings, Shortcuts, and AirREST Hub).
 */

import type { DocSection } from '../types/docs';

export const APP_DOCS_HUB_SECTIONS: readonly DocSection[] = [
  {
    id: 'app-administration',
    title: 'App & Administration',
    items: [
      {
        id: 'settings-updates',
        title: 'Settings, Themes & Updates',
        summary:
          'Switch between Light, Dark, and System themes, configure local request defaults, and manage Desktop or Android app updates.',
        description: [
          'AirREST follows your operating system theme by default or lets you lock Dark or Light mode from the header toggle or user menu.',
          'Desktop clients support automatic background updates via Settings → Updates (with Automatic Updates toggle, manual Check for Updates, live progress, Later, Skip this version, and Restart Now). Android clients check for newer APK releases inside Settings → Updates.',
        ],
        details: [
          {
            title: 'Settings modal tabs',
            items: [
              {
                label: 'Certificates (mTLS) — Desktop only',
                detail: 'Configure domain-scoped local PEM client certificates and custom CA bundles.',
              },
              {
                label: 'Proxy — Desktop only',
                detail: 'Configure custom HTTP/HTTPS proxy servers, credentials, and NO_PROXY bypass rules.',
              },
              {
                label: 'Request Defaults — All platforms',
                detail:
                  'Set local default timeout across all platforms plus default Follow Redirects and global Ignore SSL on native apps.',
              },
              {
                label: 'Updates — Desktop & Android',
                detail:
                  'Toggle automatic updates on Desktop, run manual update checks, inspect release notes, and download or install updates.',
              },
            ],
          },
        ],
        howToUse: [
          'Click the theme toggle in the header (or inside the user menu) to switch between System, Dark, and Light modes.',
          'Open Settings from the header (or mobile sidebar) to adjust Request Defaults, Manage Cookies, Proxy, Certificates, or Updates.',
          'On Desktop, open Settings → Updates to toggle Automatic Updates, run Check for Updates, or click Restart Now once downloaded.',
          'On Android, open Settings → Updates to check for a newer APK and open the download.',
        ],
      },
      {
        id: 'keyboard-shortcuts',
        title: 'Keyboard Shortcuts',
        summary:
          'Speed up daily request building, editing, saving, and tab navigation with built-in keyboard shortcuts.',
        description: [
          'Shortcuts use Ctrl on Windows/Linux and Cmd on macOS. Alt + W (Option + W on macOS) works across every platform, including browsers where Ctrl + W closes the browser tab.',
        ],
        details: [
          {
            title: 'Shortcut reference',
            items: [
              { label: 'Ctrl / Cmd + Enter', detail: 'Send the active request.' },
              { label: 'Ctrl / Cmd + S', detail: 'Save the active request (or open Save To Collection).' },
              {
                label: 'Ctrl / Cmd + Z and Ctrl + Y / Cmd + Shift + Z',
                detail: 'Undo and Redo edits inside the active request tab (up to 50 snapshots).',
              },
              {
                label: 'Alt / Option + W (or Ctrl / Cmd + W on Desktop)',
                detail: 'Close the active tab (prompts if unsaved changes exist).',
              },
              { label: 'Ctrl / Cmd + /', detail: 'Toggle // line comments inside JSON request bodies.' },
              { label: 'Tab / Shift + Tab', detail: 'Indent or outdent lines in Raw, XML, GraphQL, and Script editors.' },
              { label: 'Ctrl / Cmd + V (anywhere)', detail: 'Import a copied cURL command directly into a new request tab.' },
              {
                label: 'Enter / Escape',
                detail: 'Confirm or cancel inline renames and environment row edits; Escape closes open modals and drawers.',
              },
              {
                label: 'Arrow keys / Home / Enter (on dividers)',
                detail: 'Resize the desktop sidebar or Request/Response split pane, or reset to the default layout.',
              },
            ],
          },
        ],
        howToUse: [
          'Use Ctrl + Enter (Cmd + Enter) to send requests and Ctrl + S (Cmd + S) to save without leaving the keyboard.',
          'Copy any cURL snippet and press Ctrl + V (Cmd + V) anywhere in AirREST to test it immediately in a new tab.',
          'Press Alt + W (Option + W) to close tabs quickly while keeping unsaved-change protection active.',
        ],
      },
      {
        id: 'roles-permissions',
        title: 'Roles & Permissions',
        summary:
          'Understand how Project roles, Resource minimum roles, Team roles, and System roles control what you can view and change in AirREST and AirREST Hub.',
        description: [
          'AirREST uses a two-layer permission model: System roles control platform and account administration in AirREST Hub, while Team roles, Project roles, and per-resource minimum roles control who can view, edit, move, duplicate, or delete API data inside Team Projects.',
          'In the AirREST client app (Desktop, Mobile, and Browser Extension), your access inside a Team Project depends on your Project role (or Team Admin status). Personal Cloud Workspaces are accessible only to their owner (and Superadmins), and Offline Workspaces have no role restrictions.',
        ],
        details: [
          {
            title: 'Project roles (inside the AirREST app)',
            items: [
              {
                label: 'Admin (and Team Admin)',
                detail:
                  'Full access inside the project: read and edit all collections, folders, requests, saved examples, and environments regardless of minimum role; set any minimum role; duplicate, move, and delete collections/environments (subject to Hub Feature Policy); upload and delete any Cloud Report; edit/delete the project and manage project members.',
              },
              {
                label: 'Maintainer',
                detail:
                  'Read and edit collections and environments with minimum role Maintainer or lower; change minimum roles up to Maintainer; duplicate, move, and delete collections/environments (subject to Hub Feature Policy); upload and delete accessible Cloud Reports. Cannot view Admin Only resources or manage project members.',
              },
              {
                label: 'Contributor',
                detail:
                  'Read, create, edit, and duplicate collections, requests, and environments with minimum role Contributor or lower; upload Cloud Reports and delete only their own uploaded reports. Cannot move or delete collections/environments or change minimum roles.',
              },
              {
                label: 'Reader',
                detail:
                  'Read-only access to collections, requests, environments, and Cloud Reports with minimum role Reader (All Members). Can run requests and view reports locally, but cannot create, edit, duplicate, move, delete, or upload Cloud Reports.',
              },
            ],
          },
          {
            title: 'Resource minimum role (Collection, Environment & Reports)',
            items: [
              {
                label: 'Hierarchy (Reader < Contributor < Maintainer < Admin)',
                detail:
                  'Every project collection, environment, and synced Cloud Report has a minimum role threshold. You can access a resource only if your effective project role is equal to or higher than its minimum role (Superadmins bypass this check).',
              },
              {
                label: 'Chained Cloud Reports',
                detail:
                  'Automatically inherit the highest minimum role across all collections referenced by the chain so lower-privilege members cannot inspect reports touching restricted collections.',
              },
            ],
          },
          {
            title: 'Team roles',
            items: [
              {
                label: 'Team Admin',
                detail:
                  'Automatically has Project Admin access to every project in the team, can edit the team name/description, create/edit/delete team projects, and add or remove team and project members.',
              },
              {
                label: 'Team Member',
                detail:
                  'Can view the team member list and only sees projects they are explicitly assigned to, using the Project role assigned per project.',
              },
            ],
          },
          {
            title: 'System roles (Platform & Hub governance)',
            items: [
              {
                label: 'Superadmin',
                detail:
                  'Root system administrator with full access across Users, Teams, Projects, Feature Policy, Audit Logs, Trash cleanup, Releases, and universal workspace access.',
              },
              {
                label: 'Access Manager (UAM)',
                detail:
                  'Manages non-superadmin and non-auditor user accounts, plus all teams and projects in Hub. Does not automatically have access to unassigned project API data inside the AirREST app (shows Access Management Only in Hub unless explicitly assigned a Project role).',
              },
              {
                label: 'Auditor',
                detail:
                  'Read-only compliance access to Users, Teams, Projects, Security Audit Logs, Feature Policy, and Trash in Hub with zero mutation privileges. Inside the AirREST app, only sees projects where explicitly assigned.',
              },
              {
                label: 'Admin (delegated)',
                detail:
                  'Can create new teams (becoming Team Admin), delete teams where they are Team Admin, and provision standard User accounts, while staying isolated from unassigned teams and projects.',
              },
              {
                label: 'User',
                detail:
                  'Standard account role. Uses Offline Workspaces, Personal Cloud Workspaces, and any Team Projects assigned to them (can also manage a team or project if granted Team Admin or Project Admin).',
              },
            ],
          },
        ],
        howToUse: [
          'In the AirREST app, open the Scope Switcher in the top header to check your active role badge (Admin, Maintainer, Contributor, or Reader) next to each Team Project.',
          'To restrict a collection or environment inside a Team Project, Project Maintainers or Admins can open its 3-dots menu → Permission (or Manage Environments → Permission) and choose Reader, Contributor+, Maintainer+, or Admin Only.',
          'To assign or change Team and Project roles, Team Admins, Project Admins, Access Managers, or Superadmins can open AirREST Hub → Teams or Projects.',
          'To change a user’s System role, Superadmins or Access Managers can open AirREST Hub → Users → Edit User → Role.',
        ],
        tips: [
          'Adding a user to a project requires that user to already be an active member of the project’s parent team.',
          'Global Feature Policy toggles (Move Collection, Delete Collection, Export Collection) override project roles when disabled by a Superadmin.',
        ],
      },
      {
        id: 'hub-admin',
        title: 'Hub: Teams, Projects & Users',
        summary:
          'Manage teams, projects, member roles, minimum-role resource access, and the user directory inside the AirREST Hub portal.',
        description: [
          'AirREST Hub is the web portal for managing teams, project memberships, resource minimum roles, and user accounts. See Roles & Permissions for the full breakdown of System, Team, and Project roles.',
        ],
        details: [
          {
            title: 'Directory & membership tools',
            items: [
              {
                label: 'Teams',
                detail:
                  'Create, edit, and delete teams; invite multiple members at once with optional 1-step project assignment (Per Project or Same Role modes); inspect expandable member audit details.',
              },
              {
                label: 'Projects',
                detail:
                  'Create, edit, and delete projects; assign members in batch; inspect collections and environments; configure minimum-role access; move collections between projects.',
              },
              {
                label: 'Users',
                detail:
                  'Active and Inactive tabs, search by name, email, or User ID, multi-condition filters, sorting, pagination (10–50 rows), expandable rows (metadata, Teams & Projects memberships modal, User Audit Logs modal), provisioning, password reset, role updates, and deactivation/reactivation.',
              },
            ],
          },
        ],
        howToUse: [
          'Sign in to AirREST Hub from the landing page (or go to /login). Use the top-right user menu to edit your profile, change your password, or sign out.',
          'Open Teams to create teams, add multiple members at once, and assign projects in one step.',
          'Open Projects to manage project members, move collections, and set minimum-role access per collection and environment.',
          'Open Users (if authorized) to search, filter, expand user rows for memberships/audit logs, provision accounts, reset passwords, change roles, or deactivate/reactivate users.',
        ],
      },
      {
        id: 'hub-feature-policy',
        title: 'Hub: Feature Policy & Retention',
        summary:
          'Configure global client feature flags, offline session security windows, and server data retention periods from one revision-checked page.',
        description: [
          'Feature Policy lets Superadmins govern cloud client capabilities, offline security limits, and cleanup retention across the entire deployment without restarting the server (Auditors have read-only access).',
          'Clients enforce feature flags fail-closed: if the server policy cannot be verified, protected actions (Move, Delete, and Export on cloud collections) lock automatically until verification succeeds.',
        ],
        details: [
          {
            title: 'Global Feature Controls',
            items: [
              {
                label: 'Move Collection',
                detail: 'Allows or blocks moving cloud collections between eligible scopes across clients and Hub.',
              },
              {
                label: 'Delete Collection',
                detail: 'Allows or blocks deleting cloud collections (including sync deletions).',
              },
              {
                label: 'Export Collection',
                detail: 'Allows or blocks exporting cloud collections in supported clients.',
              },
            ],
          },
          {
            title: 'Offline Session Security',
            items: [
              {
                label: 'Offline Grace Period (minutes)',
                detail:
                  'How long a cloud session can remain offline before AirREST applies Soft Lock (default 60 minutes; set 0 for strict immediate verification).',
              },
              {
                label: 'Offline Hard Wipe After (hours)',
                detail:
                  'How long a session can stay offline before cached cloud data and tokens are wiped automatically (default 24 hours; set 0 to disable; must not be shorter than the grace period).',
              },
              {
                label: 'Require Online on Startup',
                detail:
                  'Forces online verification on app launch before unlocking cloud workspaces.',
              },
            ],
          },
          {
            title: 'Data Retention Policy',
            items: [
              {
                label: 'Soft-Deleted Data Retention (days)',
                detail:
                  'Days before soft-deleted Trash records become eligible for policy cleanup. Must meet or exceed the active Offline Safety Floor (hard-wipe window, or refresh-token lifetime when hard wipe is disabled) so offline clients do not receive ghost items.',
              },
              {
                label: 'Operation Receipt Retention (days)',
                detail: 'How long idempotency receipts are retained before policy cleanup.',
              },
              {
                label: 'Security Audit Log Retention (days)',
                detail: 'How long security audit log entries are retained before policy cleanup.',
              },
            ],
          },
        ],
        howToUse: [
          'Open Feature Policy from the Hub sidebar (Superadmin to edit, Auditor for read-only view).',
          'Toggle Global Feature Controls (Move Collection, Delete Collection, Export Collection) as needed.',
          'Adjust Offline Session Security values and Data Retention Policy days (each section shows whether it uses Environment Default or Database Override).',
          'Click Save controls — if another administrator updated the policy first, Hub refreshes the latest revision so you can review and save safely.',
        ],
        tips: [
          'Hub warns you if Offline Hard Wipe After exceeds the server refresh-token lifetime, and blocks saving a Soft-Deleted Data Retention period shorter than the Offline Safety Floor.',
        ],
      },
      {
        id: 'hub-trash-audit-releases',
        title: 'Hub: Trash, Audit Logs & Releases',
        summary:
          'Manage soft-deleted cloud records in Trash, review Security Audit Logs, and publish, verify, hide, or roll back Desktop and Android releases.',
        description: [
          'Hub provides dedicated administrative views for post-deletion cleanup, compliance auditing, and self-hosted Desktop & Android installer distribution.',
        ],
        details: [
          {
            title: 'Trash management',
            items: [
              {
                label: '6 Soft-Deleted Tabs',
                detail:
                  'Teams, Projects, Workspaces, Collections, Collection Items, and Environments — with search by name/ID, parent/scope context, Parent deleted badges, and eligibility filters (All, Eligible by policy, Eligible > safety floor, Protected).',
              },
              {
                label: 'Clean by Policy (Superadmin)',
                detail:
                  'Permanently purges all records older than the configured retention policy, including expired operation receipts and aged audit logs.',
              },
              {
                label: 'Clean All (> window) (Superadmin)',
                detail:
                  'Purges only the 6 Trash tables older than the active Offline Safety Floor (preserving deactivated users, receipts, and audit logs), with live multi-batch progress and a Stop control.',
              },
            ],
          },
          {
            title: 'Security Audit Logs',
            items: [
              {
                label: 'Tracked events & filters',
                detail:
                  'Append-only log of user lifecycle changes, role updates, team/project/membership changes, feature-policy edits, collection moves, min_role updates, and cleanups — filterable by action, target type, actor, team, and project (Superadmin and Auditor).',
              },
            ],
          },
          {
            title: 'Releases (Self-hosted distribution)',
            items: [
              {
                label: 'Release controls (Superadmin)',
                detail:
                  'Activate or roll back the active Desktop & Android release, view per-artifact download counts, run Verify Integrity (SHA-256 & ETag check against storage), edit release notes, delete inactive release metadata, and toggle Download Page visibility (Shown / Hidden) per asset without affecting Desktop auto-updates.',
              },
            ],
          },
        ],
        howToUse: [
          'Open Trash to review soft-deleted records across all 6 tabs; Superadmins can preview counts and run Clean by Policy or Clean All (> window).',
          'Open Audit Logs to filter security events by actor, action, target type, team, or project.',
          'Open Releases to inspect published versions, verify artifact integrity, toggle an asset’s Download Page visibility (Shown/Hidden), edit release notes, or click Activate / Rollback.',
        ],
        tips: [
          'Desktop auto-updater enforces forward-only version checks: after a rollback, users already on a newer installed version stay there until a higher version is published.',
        ],
      },
    ],
  },
];

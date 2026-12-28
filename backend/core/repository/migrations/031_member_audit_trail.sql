-- 031_member_audit_trail.sql:
-- Track added-by (created_by) and modified-by (last_modified_by) actors on team_members and project_members.
-- Backfills initial creator rows first, then falls back to security_audit_logs for historical records.

ALTER TABLE team_members
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS last_modified_by UUID REFERENCES users(id);

ALTER TABLE project_members
    ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id),
    ADD COLUMN IF NOT EXISTS last_modified_by UUID REFERENCES users(id);

-- Step 1: Backfill initial creator rows auto-inserted by CreateWithAdmin before scanning audit logs,
-- so later role updates by another admin cannot overwrite created_by.
UPDATE team_members tm
SET created_by = t.created_by
FROM teams t
WHERE tm.team_id = t.id
  AND tm.created_by IS NULL
  AND tm.user_id = t.created_by
  AND ABS(EXTRACT(EPOCH FROM (tm.created_at - t.created_at))) < 5;

UPDATE project_members pm
SET created_by = p.created_by
FROM projects p
WHERE pm.project_id = p.id
  AND pm.created_by IS NULL
  AND pm.user_id = p.created_by
  AND ABS(EXTRACT(EPOCH FROM (pm.created_at - p.created_at))) < 5;

-- Step 2: Backfill remaining created_by (earliest matching event) and last_modified_by (latest matching event)
-- from security_audit_logs using valid user references within the current membership lifecycle window.
WITH earliest_team_add AS (
    SELECT DISTINCT ON (tm.id)
        tm.id AS member_id,
        sal.actor_id
    FROM team_members tm
    JOIN security_audit_logs sal
      ON sal.action = 'team.member_add'
     AND sal.target_type = 'team_member'
     AND sal.scope_team_id = tm.team_id
     AND sal.target_id = tm.user_id
     AND sal.occurred_at >= tm.created_at - INTERVAL '5 seconds'
    JOIN users u ON u.id = sal.actor_id
    WHERE tm.created_by IS NULL
    ORDER BY tm.id, sal.occurred_at ASC, sal.id ASC
)
UPDATE team_members tm
SET created_by = ea.actor_id
FROM earliest_team_add ea
WHERE tm.id = ea.member_id
  AND tm.created_by IS NULL;

WITH latest_team_mod AS (
    SELECT DISTINCT ON (tm.id)
        tm.id AS member_id,
        sal.actor_id
    FROM team_members tm
    JOIN security_audit_logs sal
      ON sal.action = 'team.member_add'
     AND sal.target_type = 'team_member'
     AND sal.scope_team_id = tm.team_id
     AND sal.target_id = tm.user_id
     AND sal.occurred_at >= tm.created_at - INTERVAL '5 seconds'
    JOIN users u ON u.id = sal.actor_id
    WHERE tm.last_modified_by IS NULL
    ORDER BY tm.id, sal.occurred_at DESC, sal.id DESC
)
UPDATE team_members tm
SET last_modified_by = lm.actor_id
FROM latest_team_mod lm
WHERE tm.id = lm.member_id
  AND tm.last_modified_by IS NULL;

WITH earliest_project_add AS (
    SELECT DISTINCT ON (pm.id)
        pm.id AS member_id,
        sal.actor_id
    FROM project_members pm
    JOIN security_audit_logs sal
      ON sal.action = 'project.member_add'
     AND sal.target_type = 'project_member'
     AND sal.scope_project_id = pm.project_id
     AND sal.target_id = pm.user_id
     AND sal.occurred_at >= pm.created_at - INTERVAL '5 seconds'
    JOIN users u ON u.id = sal.actor_id
    WHERE pm.created_by IS NULL
    ORDER BY pm.id, sal.occurred_at ASC, sal.id ASC
)
UPDATE project_members pm
SET created_by = ea.actor_id
FROM earliest_project_add ea
WHERE pm.id = ea.member_id
  AND pm.created_by IS NULL;

WITH latest_project_mod AS (
    SELECT DISTINCT ON (pm.id)
        pm.id AS member_id,
        sal.actor_id
    FROM project_members pm
    JOIN security_audit_logs sal
      ON sal.action = 'project.member_add'
     AND sal.target_type = 'project_member'
     AND sal.scope_project_id = pm.project_id
     AND sal.target_id = pm.user_id
     AND sal.occurred_at >= pm.created_at - INTERVAL '5 seconds'
    JOIN users u ON u.id = sal.actor_id
    WHERE pm.last_modified_by IS NULL
    ORDER BY pm.id, sal.occurred_at DESC, sal.id DESC
)
UPDATE project_members pm
SET last_modified_by = lm.actor_id
FROM latest_project_mod lm
WHERE pm.id = lm.member_id
  AND pm.last_modified_by IS NULL;

-- Step 3: Default last_modified_by to created_by where still null.
UPDATE team_members
SET last_modified_by = created_by
WHERE created_by IS NOT NULL
  AND last_modified_by IS NULL;

UPDATE project_members
SET last_modified_by = created_by
WHERE created_by IS NOT NULL
  AND last_modified_by IS NULL;

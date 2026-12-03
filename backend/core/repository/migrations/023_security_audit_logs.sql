-- Append-only security audit log for administrative user and team/project membership changes
CREATE TABLE IF NOT EXISTS security_audit_logs (
    id UUID PRIMARY KEY,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actor_id UUID,
    actor_email VARCHAR(255) NOT NULL DEFAULT '',
    actor_role VARCHAR(20) NOT NULL DEFAULT '',
    action VARCHAR(64) NOT NULL,
    target_type VARCHAR(32) NOT NULL,
    target_id UUID,
    scope_team_id UUID,
    scope_project_id UUID,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_security_audit_logs_occurred_at
    ON security_audit_logs (occurred_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_security_audit_logs_actor
    ON security_audit_logs (actor_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_audit_logs_action
    ON security_audit_logs (action, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_security_audit_logs_target
    ON security_audit_logs (target_id, occurred_at DESC);

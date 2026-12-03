-- Additional indexes for scoped and target-type queries on security_audit_logs
CREATE INDEX IF NOT EXISTS idx_security_audit_logs_team
    ON security_audit_logs (scope_team_id, occurred_at DESC, id DESC)
    WHERE scope_team_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_security_audit_logs_project
    ON security_audit_logs (scope_project_id, occurred_at DESC, id DESC)
    WHERE scope_project_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_security_audit_logs_target_type
    ON security_audit_logs (target_type, occurred_at DESC, id DESC);

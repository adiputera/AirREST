-- Add 'auditor' (read-only compliance) system role
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
CHECK (role IN ('superadmin', 'access_manager', 'admin', 'auditor', 'user'));

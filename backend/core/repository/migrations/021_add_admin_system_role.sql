-- Add 'admin' system role between 'user' and 'superadmin'
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
CHECK (role IN ('superadmin', 'admin', 'user'));

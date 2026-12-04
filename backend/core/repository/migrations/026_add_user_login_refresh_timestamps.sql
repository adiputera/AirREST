-- Track user credential login and rolling token refresh timestamps independently of profile updated_at
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_token_refresh_at TIMESTAMPTZ;

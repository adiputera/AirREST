CREATE TABLE IF NOT EXISTS feature_policies (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    policies JSONB NOT NULL DEFAULT '{"collection.move":true,"collection.delete":true,"collection.export":true}'::jsonb,
    revision BIGINT NOT NULL DEFAULT 1 CHECK (revision > 0),
    updated_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO feature_policies (singleton)
VALUES (TRUE)
ON CONFLICT (singleton) DO NOTHING;

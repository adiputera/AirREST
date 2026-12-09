ALTER TABLE feature_policies
    ADD COLUMN IF NOT EXISTS policies JSONB NOT NULL DEFAULT '{"collection.move":true,"collection.delete":true,"collection.export":true}'::jsonb;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'feature_policies'
          AND column_name = 'collection_move_enabled'
    ) THEN
        UPDATE feature_policies
        SET policies = jsonb_build_object(
                'collection.move', collection_move_enabled,
                'collection.delete', collection_delete_enabled,
                'collection.export', collection_export_enabled
            ) || policies
        WHERE singleton = TRUE;

        ALTER TABLE feature_policies
            DROP COLUMN IF EXISTS collection_move_enabled,
            DROP COLUMN IF EXISTS collection_delete_enabled,
            DROP COLUMN IF EXISTS collection_export_enabled;
    END IF;
END $$;

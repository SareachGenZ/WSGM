BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_user_db' OR current_user <> 'user_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;
CREATE TABLE "PlatformSettings" (
  id UUID PRIMARY KEY CHECK (id = '9c332fa1-541c-4c00-b892-773c8b0f2358'),
  locale TEXT NOT NULL CHECK (locale IN ('en','km')),
  theme TEXT NOT NULL CHECK (theme IN ('light','dark','system')),
  timezone TEXT NOT NULL CHECK (length(timezone) BETWEEN 1 AND 64),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0)
);
INSERT INTO "PlatformSettings" (id, locale, theme, timezone)
VALUES ('9c332fa1-541c-4c00-b892-773c8b0f2358', 'en', 'system', 'Asia/Phnom_Penh');
REVOKE INSERT, DELETE, UPDATE ON "PlatformSettings" FROM user_app;
GRANT UPDATE (locale, theme, timezone, version) ON "PlatformSettings" TO user_app;
COMMIT;

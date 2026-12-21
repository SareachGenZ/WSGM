BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_reporting_db' OR current_user <> 'reporting_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;
ALTER TABLE "ReportJob" ADD COLUMN "fileId" UUID,
  ADD CHECK ("fileId" IS NULL OR (status IN ('SUCCEEDED','EXPIRED') AND "expiresAt" IS NOT NULL));
COMMIT;

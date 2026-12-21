BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_file_db' OR current_user <> 'file_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;
ALTER TABLE "FileObject"
  ADD COLUMN "generatedReport" BOOLEAN NOT NULL DEFAULT false,
  DROP CONSTRAINT "FileObject_mimeType_check",
  ADD CONSTRAINT "FileObject_media_check" CHECK (
    (NOT "generatedReport" AND "mimeType" IN ('image/jpeg','image/png','image/webp','application/pdf'))
    OR ("generatedReport" AND "ownerType" = 'REPORT' AND "expiresAt" IS NOT NULL
      AND "mimeType" IN ('text/csv','application/pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))
  );
COMMIT;

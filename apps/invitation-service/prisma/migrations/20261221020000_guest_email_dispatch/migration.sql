BEGIN;
DO $$
BEGIN
  IF current_database() <> 'wgms_invitation_db' OR current_user <> 'invitation_migrator' THEN
    RAISE EXCEPTION 'Unexpected migration database or identity';
  END IF;
END $$;

-- Legacy queue entries have no due date and must never be dispatched implicitly.
ALTER TABLE "InvitationDelivery"
  ADD COLUMN "actorId" UUID,
  ADD COLUMN "correlationId" TEXT,
  ADD COLUMN "guestVersion" INTEGER,
  ADD COLUMN "nextAttemptAt" TIMESTAMPTZ(3),
  ADD COLUMN "leaseId" UUID,
  ADD COLUMN "leaseUntil" TIMESTAMPTZ(3),
  ADD COLUMN "tries" INTEGER NOT NULL DEFAULT 0 CHECK ("tries" BETWEEN 0 AND 6),
  ADD COLUMN "payloadHash" TEXT,
  ADD COLUMN "failureCode" TEXT;
CREATE INDEX "InvitationDelivery_status_nextAttemptAt_idx" ON "InvitationDelivery" ("status","nextAttemptAt");
COMMIT;

ALTER TABLE "MenuImport"
  ADD COLUMN "sourceFile" BYTEA,
  ADD COLUMN "processingLeaseId" UUID,
  ADD COLUMN "processingLeaseUntil" TIMESTAMP(3),
  ADD COLUMN "processingAttempts" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "MenuImport_status_processingLeaseUntil_idx"
  ON "MenuImport"("status", "processingLeaseUntil");

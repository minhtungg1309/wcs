ALTER TABLE "jobs"
  ADD COLUMN IF NOT EXISTS "outbound_batch_id" TEXT,
  ADD COLUMN IF NOT EXISTS "outbound_batch_position" INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS "jobs_outbound_batch_id_outbound_batch_position_key"
  ON "jobs" ("outbound_batch_id", "outbound_batch_position");

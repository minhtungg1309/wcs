ALTER TABLE "trays"
ADD COLUMN IF NOT EXISTS "handoff_location_id" VARCHAR(255);

CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "trays_handoff_location_id_key"
ON "trays" ("handoff_location_id");

DO $$ BEGIN
  ALTER TABLE "trays"
    ADD CONSTRAINT "trays_handoff_location_id_fkey"
    FOREIGN KEY ("handoff_location_id") REFERENCES "locations" ("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Irreversible contract. Restore legacy structures from the pre-contract backup if rollback is required.
-- Run only after deploying the direct-tower application and taking a backup.
-- No CASCADE: any unexpected dependency must abort this migration.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM warehouses WHERE NOT is_deleted AND map_view <> 'ELEVATION') THEN
    RAISE EXCEPTION 'A warehouse still uses a non-tower layout; legacy tables must be retained.';
  END IF;
  IF EXISTS (SELECT 1 FROM nodes WHERE tower_floor_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM zones WHERE tower_floor_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Legacy floor references remain. Backfill direct ownership first.';
  END IF;
  IF EXISTS (SELECT 1 FROM nodes WHERE NOT is_deleted AND tower_id IS NULL AND buffer_area_id IS NULL)
     OR EXISTS (SELECT 1 FROM zones WHERE NOT is_deleted AND tower_id IS NULL AND buffer_area_id IS NULL) THEN
    RAISE EXCEPTION 'Active map records have no direct owner.';
  END IF;
END $$;
ALTER TABLE nodes DROP COLUMN tower_floor_id;
ALTER TABLE zones DROP COLUMN tower_floor_id;
DROP TABLE tower_floors;
DROP TABLE warehouse_floors;
DROP TABLE tower_map_legacy_links;
ALTER TABLE warehouses ALTER COLUMN map_view SET DEFAULT 'ELEVATION';
COMMIT;

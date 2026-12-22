BEGIN;

LOCK TABLE buffer_areas, zones, nodes, locations IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM buffer_areas)
    OR EXISTS (SELECT 1 FROM zones WHERE buffer_area_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM nodes WHERE buffer_area_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM locations WHERE buffer_area_id IS NOT NULL)
  THEN
    RAISE EXCEPTION 'Migrate existing buffer area data before dropping buffer_areas';
  END IF;
END $$;

ALTER TABLE zones DROP COLUMN buffer_area_id;
ALTER TABLE nodes DROP COLUMN buffer_area_id;
ALTER TABLE locations DROP COLUMN buffer_area_id;
DROP TABLE buffer_areas;

COMMIT;

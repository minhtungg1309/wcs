BEGIN;

LOCK TABLE warehouses, towers, zones IN ACCESS EXCLUSIVE MODE;

ALTER TABLE towers ADD CONSTRAINT towers_warehouse_id_id_key UNIQUE (warehouse_id, id);

INSERT INTO zones (
  id, code, name, warehouse_id, tower_id, zone_scope, floor_kind,
  floor_x, floor_y, floor_width, floor_depth, rotation, is_deleted
)
SELECT gen_random_uuid()::text, code, name, warehouse_id, id, 'FLOOR', 'TOWER',
  floor_x, floor_y, floor_width, floor_depth, rotation, is_deleted
FROM towers WHERE floor_x IS NOT NULL;

CREATE UNIQUE INDEX zones_live_floor_tower_key ON zones (tower_id)
WHERE zone_scope = 'FLOOR' AND floor_kind = 'TOWER' AND NOT is_deleted;

ALTER TABLE zones ADD CONSTRAINT zones_floor_tower_owner_check CHECK (
  zone_scope <> 'FLOOR' OR is_deleted OR (
    warehouse_id IS NOT NULL AND (
      (floor_kind IS NOT DISTINCT FROM 'TOWER' AND tower_id IS NOT NULL)
      OR (floor_kind IS DISTINCT FROM 'TOWER' AND tower_id IS NULL)
    )
  )
);

ALTER TABLE zones ADD CONSTRAINT zones_warehouse_tower_fkey
  FOREIGN KEY (warehouse_id, tower_id) REFERENCES towers(warehouse_id, id)
  DEFERRABLE INITIALLY DEFERRED;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM towers t WHERE t.floor_x IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM zones z WHERE z.warehouse_id = t.warehouse_id AND z.tower_id = t.id
        AND z.zone_scope = 'FLOOR' AND z.floor_kind = 'TOWER' AND z.is_deleted = t.is_deleted
        AND ROW(z.floor_x, z.floor_y, z.floor_width, z.floor_depth, z.rotation)
          IS NOT DISTINCT FROM ROW(t.floor_x, t.floor_y, t.floor_width, t.floor_depth, t.rotation)
    )
  ) THEN RAISE EXCEPTION 'Tower footprint migration verification failed'; END IF;
END $$;

ALTER TABLE towers DROP COLUMN floor_x, DROP COLUMN floor_y,
  DROP COLUMN floor_width, DROP COLUMN floor_depth, DROP COLUMN rotation;

COMMIT;

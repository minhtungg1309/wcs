-- Backfill any legacy floor zone cells into nodes before dropping warehouse_floor_zone_cells.
INSERT INTO nodes (
  id, warehouse_id, node_type, code, name, x, y, z, zone_id, is_storage, is_deleted
)
SELECT
  gen_random_uuid()::text,
  z.warehouse_id,
  'FLOOR',
  gen_random_uuid()::text,
  'Vị trí ' || c.x || ', ' || c.y,
  c.x,
  c.y,
  0,
  z.id,
  false,
  false
FROM warehouse_floor_zone_cells c
JOIN zones z ON z.id = c.zone_id
WHERE z.is_deleted = false
  AND z.zone_scope = 'FLOOR'
  AND NOT EXISTS (
    SELECT 1 FROM nodes n
    WHERE n.warehouse_id = z.warehouse_id
      AND n.node_type = 'FLOOR'
      AND n.x = c.x
      AND n.y = c.y
      AND n.is_deleted = false
  );

DROP TABLE IF EXISTS warehouse_floor_zone_cells;

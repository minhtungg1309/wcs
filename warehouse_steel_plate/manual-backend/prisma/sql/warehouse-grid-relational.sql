BEGIN;

LOCK TABLE warehouses, warehouse_floor_maps, warehouse_floors, towers, zones, nodes IN ACCESS EXCLUSIVE MODE;

CREATE TABLE warehouse_elevations (
  warehouse_id TEXT PRIMARY KEY REFERENCES warehouses(id) ON DELETE CASCADE ON UPDATE CASCADE,
  rows INTEGER NOT NULL CHECK (rows > 0),
  columns INTEGER NOT NULL CHECK (columns > 0)
);

INSERT INTO warehouse_elevations (warehouse_id, rows, columns)
SELECT id, COALESCE(row, 1), COALESCE("column", 1) FROM warehouses;

ALTER TABLE towers ADD COLUMN floor_width INTEGER, ADD COLUMN floor_depth INTEGER;
ALTER TABLE zones ADD COLUMN floor_kind VARCHAR(32), ADD COLUMN floor_x INTEGER,
  ADD COLUMN floor_y INTEGER, ADD COLUMN floor_width INTEGER, ADD COLUMN floor_depth INTEGER,
  ADD COLUMN rotation INTEGER;
CREATE INDEX zones_warehouse_id_zone_scope_idx ON zones(warehouse_id, zone_scope);
CREATE INDEX nodes_warehouse_id_node_type_idx ON nodes(warehouse_id, node_type);

CREATE TABLE warehouse_floor_zone_cells (
  zone_id TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE ON UPDATE CASCADE,
  x INTEGER NOT NULL CHECK (x > 0),
  y INTEGER NOT NULL CHECK (y > 0),
  PRIMARY KEY (zone_id, x, y)
);

CREATE TEMP TABLE floor_source ON COMMIT DROP AS
SELECT warehouse_id, version,
  CASE WHEN jsonb_typeof(layout) = 'string' THEN (layout #>> '{}')::jsonb ELSE layout END AS layout
FROM warehouse_floor_maps;

-- Empty legacy placeholders have no geometry. Keep their version and use the editor defaults.
UPDATE floor_source
SET layout = '{"rows":18,"columns":24,"cellSize":1,"placements":[],"nodes":[]}'::jsonb
WHERE layout = '{}'::jsonb;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM floor_source
    WHERE jsonb_typeof(layout) IS DISTINCT FROM 'object'
       OR jsonb_typeof(layout->'placements') IS DISTINCT FROM 'array'
       OR (layout ? 'nodes' AND jsonb_typeof(layout->'nodes') IS DISTINCT FROM 'array')
       OR layout->>'rows' IS NULL OR layout->>'columns' IS NULL OR layout->>'cellSize' IS NULL
  ) THEN RAISE EXCEPTION 'Unrecognized legacy floor layout'; END IF;
END $$;

CREATE TEMP TABLE floor_placements ON COMMIT DROP AS
SELECT f.warehouse_id, item
FROM floor_source f CROSS JOIN LATERAL jsonb_array_elements(f.layout->'placements') item;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM floor_placements p LEFT JOIN towers t
      ON t.id = p.item->>'towerId' AND t.warehouse_id = p.warehouse_id AND NOT t.is_deleted
    WHERE p.item->>'kind' = 'TOWER' AND (t.id IS NULL OR p.item ? 'cells')
  ) OR EXISTS (
    SELECT 1 FROM floor_placements WHERE item->>'kind' = 'TOWER'
    GROUP BY warehouse_id, item->>'towerId' HAVING count(*) > 1
  ) THEN RAISE EXCEPTION 'Invalid legacy tower footprint'; END IF;
END $$;

INSERT INTO warehouse_floors (warehouse_id, rows, columns, cell_size, version)
SELECT warehouse_id, (layout->>'rows')::int, (layout->>'columns')::int, (layout->>'cellSize')::numeric, version
FROM floor_source
ON CONFLICT (warehouse_id) DO UPDATE SET rows = EXCLUDED.rows, columns = EXCLUDED.columns,
  cell_size = EXCLUDED.cell_size, version = EXCLUDED.version;

UPDATE towers t SET floor_x = (p.item->>'x')::int, floor_y = (p.item->>'y')::int,
  floor_width = (p.item->>'width')::int, floor_depth = (p.item->>'depth')::int,
  rotation = (p.item->>'rotation')::int
FROM floor_placements p WHERE p.item->>'kind' = 'TOWER' AND t.id = p.item->>'towerId';

INSERT INTO zones (id, code, name, warehouse_id, zone_scope, floor_kind, zone_type_id,
  floor_x, floor_y, floor_width, floor_depth, rotation)
SELECT item->>'id', item->>'id', item->>'name', warehouse_id, 'FLOOR', item->>'kind', item->>'zoneTypeId',
  (item->>'x')::int, (item->>'y')::int, (item->>'width')::int, (item->>'depth')::int, (item->>'rotation')::int
FROM floor_placements WHERE item->>'kind' <> 'TOWER';

INSERT INTO warehouse_floor_zone_cells (zone_id, x, y)
SELECT item->>'id', (cell->>'x')::int, (cell->>'y')::int
FROM floor_placements CROSS JOIN LATERAL jsonb_array_elements(item->'cells') cell
WHERE item->>'kind' <> 'TOWER';

CREATE TEMP TABLE floor_points ON COMMIT DROP AS
SELECT f.warehouse_id, item, gen_random_uuid()::text AS id,
  concat(
    CASE WHEN (item#>>'{directions,up}')::boolean THEN '1' ELSE '0' END,
    CASE WHEN (item#>>'{directions,right}')::boolean THEN '1' ELSE '0' END,
    CASE WHEN (item#>>'{directions,down}')::boolean THEN '1' ELSE '0' END,
    CASE WHEN (item#>>'{directions,left}')::boolean THEN '1' ELSE '0' END
  ) AS mask
FROM floor_source f CROSS JOIN LATERAL jsonb_array_elements(f.layout->'nodes') item;

INSERT INTO direction_groups (id, code, name, neighbor_mask)
SELECT gen_random_uuid()::text, 'FLOOR-' || mask || '-' || gen_random_uuid()::text, mask, mask
FROM (SELECT DISTINCT mask FROM floor_points) masks
WHERE NOT EXISTS (SELECT 1 FROM direction_groups g WHERE g.neighbor_mask = masks.mask AND NOT g.is_deleted);

INSERT INTO nodes (id, code, name, warehouse_id, node_type, point_type, x, y, z, is_storage, direction_group_id)
SELECT p.id, p.id, item->>'name', p.warehouse_id, 'FLOOR', item->>'kind',
  (item->>'x')::int, (item->>'y')::int, 0, false,
  (SELECT id FROM direction_groups g WHERE g.neighbor_mask = p.mask AND NOT g.is_deleted ORDER BY id LIMIT 1)
FROM floor_points p;

DO $$
BEGIN
  IF (SELECT count(*) FROM warehouse_elevations) <> (SELECT count(*) FROM warehouses)
    OR EXISTS (
      SELECT 1 FROM floor_source s LEFT JOIN warehouse_floors f USING (warehouse_id)
      WHERE f.version IS DISTINCT FROM s.version
         OR f.rows IS DISTINCT FROM (s.layout->>'rows')::int
         OR f.columns IS DISTINCT FROM (s.layout->>'columns')::int
    )
    OR EXISTS (SELECT 1 FROM floor_points p LEFT JOIN nodes n USING (id) WHERE n.id IS NULL)
    OR EXISTS (
      SELECT 1 FROM floor_placements p LEFT JOIN zones z ON z.id = p.item->>'id'
      WHERE p.item->>'kind' <> 'TOWER' AND z.id IS NULL
    )
  THEN RAISE EXCEPTION 'Warehouse grid migration verification failed'; END IF;
END $$;

ALTER TABLE warehouses DROP COLUMN row, DROP COLUMN "column", DROP COLUMN map_view, DROP COLUMN IF EXISTS default_view;
ALTER TABLE warehouse_floors DROP COLUMN IF EXISTS layout_meta;
ALTER TABLE towers DROP COLUMN IF EXISTS total_levels, DROP COLUMN IF EXISTS columns_per_bay;
DROP TABLE warehouse_floor_maps;

COMMIT;

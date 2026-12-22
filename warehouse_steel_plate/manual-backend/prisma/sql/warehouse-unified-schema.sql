-- Unified 2D Warehouse Schema Migration & Backfill
-- Chuẩn hóa phân tách TOWER (tower_id IS NOT NULL) vs FLOOR (tower_id IS NULL)
-- và hỗ trợ Location lưu trữ tạm trên mặt sàn (location_scope = 'FLOOR', location_type = 'TEMPORARY').

BEGIN;

-- 1. Thêm các cột mới (nullable tạm thời để backfill an toàn)
ALTER TABLE warehouse_elevations
  ADD COLUMN IF NOT EXISTS cell_size DECIMAL(5, 2) NOT NULL DEFAULT 1.0,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE locations
  ADD COLUMN IF NOT EXISTS warehouse_id VARCHAR(255),
  ADD COLUMN IF NOT EXISTS location_scope VARCHAR(32) NOT NULL DEFAULT 'TOWER';

-- 2. Chuyển đổi dữ liệu __SHARED_FLOOR__ / tower_type = 'FLOOR' cũ về tower_id = NULL + scope/type = 'FLOOR'
UPDATE zones z
SET zone_scope = 'FLOOR',
    warehouse_id = COALESCE(z.warehouse_id, t.warehouse_id),
    tower_id = NULL
FROM towers t
WHERE z.tower_id = t.id
  AND (t.code = '__SHARED_FLOOR__' OR t.tower_type = 'FLOOR');

UPDATE nodes n
SET node_type = 'FLOOR',
    warehouse_id = COALESCE(n.warehouse_id, t.warehouse_id),
    tower_id = NULL
FROM towers t
WHERE n.tower_id = t.id
  AND (t.code = '__SHARED_FLOOR__' OR t.tower_type = 'FLOOR');

UPDATE locations l
SET location_scope = 'FLOOR',
    location_type = 'TEMPORARY',
    warehouse_id = COALESCE(l.warehouse_id, t.warehouse_id),
    tower_id = NULL,
    side_code = NULL,
    level_number = NULL
FROM towers t
WHERE l.tower_id = t.id
  AND (t.code = '__SHARED_FLOOR__' OR t.tower_type = 'FLOOR');

DELETE FROM towers
WHERE code = '__SHARED_FLOOR__' OR tower_type = 'FLOOR';

-- 3. Backfill warehouse_id cho zones, nodes, locations còn thiếu
UPDATE zones z
SET warehouse_id = t.warehouse_id
FROM towers t
WHERE z.warehouse_id IS NULL AND z.tower_id = t.id;

UPDATE nodes n
SET warehouse_id = COALESCE(t.warehouse_id, z.warehouse_id)
FROM towers t
FULL OUTER JOIN zones z ON z.id = n.zone_id
WHERE n.warehouse_id IS NULL
  AND (n.tower_id = t.id OR n.zone_id = z.id);

UPDATE locations l
SET warehouse_id = COALESCE(n.warehouse_id, z.warehouse_id, t.warehouse_id),
    location_scope = CASE WHEN l.tower_id IS NULL THEN 'FLOOR' ELSE 'TOWER' END
FROM nodes n
LEFT JOIN zones z ON z.id = n.zone_id
LEFT JOIN towers t ON t.id = n.tower_id
WHERE l.node_id = n.id
  AND l.warehouse_id IS NULL;

-- 4. Đồng bộ lại point_type cho các node chưa có point_type
UPDATE nodes n
SET point_type = CASE
  WHEN zt.code = 'STORAGE' THEN 'STORAGE'
  WHEN zt.code = 'LIFTER' THEN 'LIFTER'
  WHEN zt.code IN ('INBOUND', 'OUTBOUND') THEN 'HANDOFF'
  WHEN zt.code IN ('WAITING', 'BUFFER', 'CHARGING') THEN 'WAIT'
  WHEN zt.code = 'MOVING' THEN 'ROUTE'
  ELSE n.point_type
END
FROM zones z
JOIN zone_types zt ON zt.id = z.zone_type_id
WHERE n.zone_id = z.id AND n.point_type IS NULL;

-- 5. Dọn bảng & cột cũ không còn sử dụng
DROP TABLE IF EXISTS warehouse_floors;

ALTER TABLE warehouses
  DROP COLUMN IF EXISTS number_floor;

ALTER TABLE towers
  DROP COLUMN IF EXISTS tower_type;

ALTER TABLE zones
  DROP COLUMN IF EXISTS material_id,
  DROP COLUMN IF EXISTS category_id,
  DROP COLUMN IF EXISTS floor_kind,
  DROP COLUMN IF EXISTS floor_x,
  DROP COLUMN IF EXISTS floor_y,
  DROP COLUMN IF EXISTS floor_width,
  DROP COLUMN IF EXISTS floor_depth,
  DROP COLUMN IF EXISTS rotation,
  DROP COLUMN IF EXISTS inbound_direction_x,
  DROP COLUMN IF EXISTS inbound_direction_y;

ALTER TABLE nodes
  DROP COLUMN IF EXISTS z;

-- 6. Siết NOT NULL & Foreign Keys
ALTER TABLE zones
  ALTER COLUMN warehouse_id SET NOT NULL,
  ALTER COLUMN zone_type_id SET NOT NULL;

ALTER TABLE nodes
  ALTER COLUMN warehouse_id SET NOT NULL;

ALTER TABLE locations
  ALTER COLUMN warehouse_id SET NOT NULL,
  ALTER COLUMN location_type SET NOT NULL;

-- 7. Ràng buộc CHECK ép cứng phân tách TOWER vs FLOOR
ALTER TABLE warehouse_elevations
  DROP CONSTRAINT IF EXISTS chk_elevation_positive,
  ADD CONSTRAINT chk_elevation_positive CHECK (rows >= 1 AND columns >= 1 AND cell_size > 0);

ALTER TABLE zones
  DROP CONSTRAINT IF EXISTS chk_zones_scope_tower,
  ADD CONSTRAINT chk_zones_scope_tower CHECK (
    (zone_scope = 'TOWER' AND tower_id IS NOT NULL) OR
    (zone_scope = 'FLOOR' AND tower_id IS NULL)
  );

ALTER TABLE nodes
  DROP CONSTRAINT IF EXISTS chk_nodes_xy_positive,
  ADD CONSTRAINT chk_nodes_xy_positive CHECK (x >= 1 AND y >= 1),
  DROP CONSTRAINT IF EXISTS chk_nodes_type_tower,
  ADD CONSTRAINT chk_nodes_type_tower CHECK (
    (node_type = 'TOWER' AND tower_id IS NOT NULL) OR
    (node_type = 'FLOOR' AND tower_id IS NULL)
  );

ALTER TABLE locations
  DROP CONSTRAINT IF EXISTS chk_locations_scope_tower,
  ADD CONSTRAINT chk_locations_scope_tower CHECK (
    (location_scope = 'TOWER' AND tower_id IS NOT NULL AND side_code IS NOT NULL AND level_number >= 1) OR
    (location_scope = 'FLOOR' AND tower_id IS NULL)
  );

-- 8. Partial Unique Indexes cho soft-delete (WHERE NOT is_deleted)
CREATE UNIQUE INDEX IF NOT EXISTS uq_towers_warehouse_code_live
  ON towers (warehouse_id, code) WHERE NOT is_deleted;

CREATE UNIQUE INDEX IF NOT EXISTS uq_zones_warehouse_code_live
  ON zones (warehouse_id, code) WHERE NOT is_deleted;

CREATE UNIQUE INDEX IF NOT EXISTS uq_nodes_warehouse_xy_live
  ON nodes (warehouse_id, x, y) WHERE NOT is_deleted;

CREATE UNIQUE INDEX IF NOT EXISTS uq_locations_node_id
  ON locations (node_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_locations_warehouse_code_live
  ON locations (warehouse_id, code) WHERE NOT is_deleted;

CREATE UNIQUE INDEX IF NOT EXISTS uq_locations_tower_address_live
  ON locations (tower_id, side_code, level_number)
  WHERE NOT is_deleted AND location_scope = 'TOWER';

COMMIT;

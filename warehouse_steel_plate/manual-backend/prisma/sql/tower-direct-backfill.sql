-- Backfill direct ownership; no ID, tray, movement, or history is recreated.
BEGIN;
UPDATE zones z SET tower_id = tf.tower_id FROM tower_floors tf WHERE z.tower_floor_id = tf.id AND z.tower_id IS NULL;
UPDATE nodes n SET tower_id = tf.tower_id FROM tower_floors tf WHERE n.tower_floor_id = tf.id AND n.tower_id IS NULL;
UPDATE locations l SET tower_id = n.tower_id FROM nodes n WHERE l.node_id = n.id AND l.tower_id IS NULL;
-- Only vertical maps use the established y value as tray level. Never rank rows.
UPDATE nodes n SET level_number = n.y FROM towers t JOIN warehouses w ON w.id=t.warehouse_id
WHERE n.tower_id=t.id AND w.map_view='ELEVATION' AND n.level_number IS NULL AND n.y > 0;
UPDATE nodes n SET is_storage = EXISTS (SELECT 1 FROM zones z JOIN zone_types zt ON zt.id=z.zone_type_id WHERE z.id=n.zone_id AND zt.code='STORAGE')
FROM towers t JOIN warehouses w ON w.id=t.warehouse_id WHERE n.tower_id=t.id AND w.map_view='ELEVATION';
-- Default side codes are assigned by storage column, preserving any explicit codes.
WITH columns AS (
 SELECT DISTINCT n.tower_id, n.x FROM nodes n JOIN zones z ON z.id=n.zone_id
 JOIN zone_types zt ON zt.id=z.zone_type_id JOIN towers t ON t.id=n.tower_id JOIN warehouses w ON w.id=t.warehouse_id
 WHERE w.map_view='ELEVATION' AND zt.code='STORAGE' AND NOT n.is_deleted
), ranked AS (SELECT tower_id,x,DENSE_RANK() OVER (PARTITION BY tower_id ORDER BY x)::int AS side FROM columns)
UPDATE nodes n SET side_code=CASE WHEN r.side <= 26 THEN CHR(64+r.side) ELSE 'S'||r.side::text END
FROM ranked r WHERE n.tower_id=r.tower_id AND n.x=r.x AND n.side_code IS NULL
AND EXISTS (SELECT 1 FROM zones z JOIN zone_types zt ON zt.id=z.zone_type_id WHERE z.id=n.zone_id AND zt.code='STORAGE');
UPDATE locations l SET side_code=COALESCE(l.side_code,n.side_code), level_number=COALESCE(l.level_number,n.level_number)
FROM nodes n WHERE l.node_id=n.id;
UPDATE locations l SET location_type=zt.code FROM zones z JOIN zone_types zt ON zt.id=z.zone_type_id
WHERE l.zone_id=z.id AND l.tower_id IS NOT NULL AND l.location_type IS NULL;
UPDATE warehouses w SET total_position=(SELECT COUNT(*) FROM locations l JOIN towers t ON t.id=l.tower_id
WHERE t.warehouse_id=w.id AND NOT t.is_deleted AND NOT l.is_deleted AND l.location_type='STORAGE') WHERE w.map_view='ELEVATION';
INSERT INTO tower_map_legacy_links(entity_kind,entity_id,tower_floor_id)
SELECT 'zone',z.id,z.tower_floor_id FROM zones z JOIN towers t ON t.id=z.tower_id JOIN warehouses w ON w.id=t.warehouse_id
WHERE w.map_view='ELEVATION' AND z.tower_floor_id IS NOT NULL ON CONFLICT DO NOTHING;
INSERT INTO tower_map_legacy_links(entity_kind,entity_id,tower_floor_id)
SELECT 'node',n.id,n.tower_floor_id FROM nodes n JOIN towers t ON t.id=n.tower_id JOIN warehouses w ON w.id=t.warehouse_id
WHERE w.map_view='ELEVATION' AND n.tower_floor_id IS NOT NULL ON CONFLICT DO NOTHING;
UPDATE zones z SET tower_floor_id=NULL FROM towers t JOIN warehouses w ON w.id=t.warehouse_id WHERE z.tower_id=t.id AND w.map_view='ELEVATION';
UPDATE nodes n SET tower_floor_id=NULL FROM towers t JOIN warehouses w ON w.id=t.warehouse_id WHERE n.tower_id=t.id AND w.map_view='ELEVATION';
COMMIT;

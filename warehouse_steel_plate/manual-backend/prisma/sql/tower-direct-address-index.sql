-- Separate from backfill transactions. Fail visibly if legacy addresses conflict.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS nodes_live_tower_address_key
ON nodes(tower_id, side_code, level_number)
WHERE NOT is_deleted AND is_storage AND tower_id IS NOT NULL AND side_code IS NOT NULL AND level_number IS NOT NULL;

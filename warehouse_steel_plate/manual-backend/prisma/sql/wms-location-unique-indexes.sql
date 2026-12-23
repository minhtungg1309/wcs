-- Optional non-destructive partial unique indexes for WMS operational data integrity.
-- Safe to run once before production deployment (does not alter tables or columns).

CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_towers_warehouse_code_live
    ON towers (warehouse_id, code)
    WHERE NOT is_deleted;

CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_locations_warehouse_code_live
    ON locations (warehouse_id, code)
    WHERE NOT is_deleted;

CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS uq_locations_warehouse_wcs_id_live
    ON locations (warehouse_id, wcs_location_id)
    WHERE NOT is_deleted AND wcs_location_id IS NOT NULL;

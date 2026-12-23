-- =============================================================================
-- WAREHOUSE WCS (Go) — Migration 000007: Protect PUBLISHED maps & devices
-- Prevent deleting an OperationalArea from silently cascading into stations,
-- location_bindings, or devices (including PUBLISHED/RETIRED map versions).
-- =============================================================================

ALTER TABLE wcs.sub_maps
    DROP CONSTRAINT IF EXISTS sub_maps_area_id_fkey,
    ADD CONSTRAINT sub_maps_area_id_fkey
        FOREIGN KEY (area_id) REFERENCES wcs.operational_areas(id) ON DELETE SET NULL;

ALTER TABLE wcs.stations
    DROP CONSTRAINT IF EXISTS stations_area_id_fkey,
    ADD CONSTRAINT stations_area_id_fkey
        FOREIGN KEY (area_id) REFERENCES wcs.operational_areas(id) ON DELETE RESTRICT;

ALTER TABLE wcs.location_bindings
    DROP CONSTRAINT IF EXISTS location_bindings_area_id_fkey,
    ADD CONSTRAINT location_bindings_area_id_fkey
        FOREIGN KEY (area_id) REFERENCES wcs.operational_areas(id) ON DELETE RESTRICT;

ALTER TABLE wcs.devices
    DROP CONSTRAINT IF EXISTS devices_area_id_fkey,
    ADD CONSTRAINT devices_area_id_fkey
        FOREIGN KEY (area_id) REFERENCES wcs.operational_areas(id) ON DELETE RESTRICT;

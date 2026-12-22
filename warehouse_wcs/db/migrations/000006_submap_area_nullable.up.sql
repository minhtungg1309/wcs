-- =============================================================================
-- WAREHOUSE WCS (Go) — Migration 000006: Make sub_maps.area_id nullable
-- A SubMap represents a unified top-down floor plane across multiple
-- OperationalAreas (e.g. Tower M1 + Tower M2 + Floor AMR on L01).
-- Area ownership lives on location_bindings.area_id, stations.area_id, devices.area_id.
-- =============================================================================

ALTER TABLE wcs.sub_maps
    ALTER COLUMN area_id DROP NOT NULL;

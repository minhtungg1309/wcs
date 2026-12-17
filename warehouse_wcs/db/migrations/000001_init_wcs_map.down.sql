-- =============================================================================
-- WAREHOUSE WCS (Go) — Migration 000001 DOWN: Drop Map, Catalog & Binding (12 Tables)
-- =============================================================================

DROP TABLE IF EXISTS wcs.binding_access_points CASCADE;
DROP TABLE IF EXISTS wcs.location_bindings CASCADE;
DROP TABLE IF EXISTS wcs.location_catalog CASCADE;
DROP TABLE IF EXISTS wcs.traffic_zones CASCADE;
DROP TABLE IF EXISTS wcs.topology_links CASCADE;
DROP TABLE IF EXISTS wcs.stations CASCADE;
DROP TABLE IF EXISTS wcs.edges CASCADE;
DROP TABLE IF EXISTS wcs.nodes CASCADE;
DROP TABLE IF EXISTS wcs.sub_maps CASCADE;
DROP TABLE IF EXISTS wcs.map_versions CASCADE;
DROP TABLE IF EXISTS wcs.operational_areas CASCADE;
DROP TABLE IF EXISTS wcs.sites CASCADE;

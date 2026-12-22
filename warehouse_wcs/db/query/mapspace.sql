-- =============================================================================
-- MAP, CATALOG & LOCATION BINDING QUERIES (12 Tables)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. SITES
-- -----------------------------------------------------------------------------

-- name: UpsertSite :one
INSERT INTO wcs.sites (id, external_site_id, site_code, name, environment, mode, status)
VALUES ($1, $2, $3, $4, $5, $6, $7)
ON CONFLICT (site_code) DO UPDATE
SET external_site_id = COALESCE(EXCLUDED.external_site_id, wcs.sites.external_site_id),
    name             = EXCLUDED.name,
    environment      = EXCLUDED.environment,
    mode             = EXCLUDED.mode,
    status           = EXCLUDED.status,
    updated_at       = NOW()
RETURNING *;

-- name: GetSiteByID :one
SELECT * FROM wcs.sites WHERE id = $1 LIMIT 1;

-- name: GetSiteByCode :one
SELECT * FROM wcs.sites WHERE site_code = $1 LIMIT 1;

-- name: ListSites :many
SELECT * FROM wcs.sites ORDER BY site_code ASC;

-- name: DeleteSite :exec
DELETE FROM wcs.sites WHERE id = $1;

-- -----------------------------------------------------------------------------
-- 2. OPERATIONAL AREAS
-- -----------------------------------------------------------------------------

-- name: UpsertOperationalArea :one
INSERT INTO wcs.operational_areas (id, site_id, code, name, area_type, dispatch_owner, workflow_strategy, attributes)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
ON CONFLICT (site_id, code) DO UPDATE
SET name              = EXCLUDED.name,
    area_type         = EXCLUDED.area_type,
    dispatch_owner    = EXCLUDED.dispatch_owner,
    workflow_strategy = EXCLUDED.workflow_strategy,
    attributes        = EXCLUDED.attributes
RETURNING *;

-- name: GetOperationalAreaByID :one
SELECT * FROM wcs.operational_areas WHERE id = $1 LIMIT 1;

-- name: ListOperationalAreasBySite :many
SELECT * FROM wcs.operational_areas WHERE site_id = $1 ORDER BY code ASC;

-- name: DeleteOperationalArea :exec
DELETE FROM wcs.operational_areas WHERE id = $1 AND site_id = $2;

-- -----------------------------------------------------------------------------
-- 3. MAP VERSIONS
-- -----------------------------------------------------------------------------

-- name: CreateMapVersion :one
INSERT INTO wcs.map_versions (id, site_id, revision, catalog_revision, status, published_at)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;

-- name: GetMapVersionByID :one
SELECT * FROM wcs.map_versions WHERE id = $1 LIMIT 1;

-- name: GetMaxMapRevision :one
SELECT COALESCE(MAX(revision), 0)::bigint AS max_revision
FROM wcs.map_versions
WHERE site_id = $1;

-- name: GetPublishedMapVersion :one
SELECT * FROM wcs.map_versions
WHERE site_id = $1 AND status = 'PUBLISHED'
ORDER BY revision DESC
LIMIT 1;

-- name: ListMapVersionsBySite :many
SELECT * FROM wcs.map_versions WHERE site_id = $1 ORDER BY revision DESC;

-- name: RetirePublishedMapVersions :exec
UPDATE wcs.map_versions
SET status = 'RETIRED'
WHERE site_id = $1 AND status = 'PUBLISHED';

-- name: MarkMapVersionPublished :one
UPDATE wcs.map_versions
SET status = 'PUBLISHED', published_at = NOW()
WHERE id = $1 AND site_id = $2
RETURNING *;

-- -----------------------------------------------------------------------------
-- 4. SUB MAPS
-- -----------------------------------------------------------------------------

-- name: UpsertSubMap :one
INSERT INTO wcs.sub_maps (
    id, site_id, area_id, map_version_id, code, floor_no,
    coordinate_system, width_mm, height_mm, origin_x_mm, origin_y_mm,
    background_url, attributes, is_active
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
ON CONFLICT (site_id, code, map_version_id) DO UPDATE
SET area_id           = EXCLUDED.area_id,
    floor_no          = EXCLUDED.floor_no,
    coordinate_system = EXCLUDED.coordinate_system,
    width_mm          = EXCLUDED.width_mm,
    height_mm         = EXCLUDED.height_mm,
    origin_x_mm       = EXCLUDED.origin_x_mm,
    origin_y_mm       = EXCLUDED.origin_y_mm,
    background_url    = EXCLUDED.background_url,
    attributes        = EXCLUDED.attributes,
    is_active         = EXCLUDED.is_active
RETURNING *;

-- name: GetSubMapByID :one
SELECT * FROM wcs.sub_maps WHERE id = $1 LIMIT 1;

-- name: ListSubMapsByVersion :many
SELECT * FROM wcs.sub_maps
WHERE map_version_id = $1
ORDER BY floor_no ASC, code ASC;

-- name: DeleteSubMap :exec
DELETE FROM wcs.sub_maps WHERE id = $1;

-- -----------------------------------------------------------------------------
-- 5. NODES & EDGES
-- -----------------------------------------------------------------------------

-- name: UpsertNode :one
INSERT INTO wcs.nodes (
    id, sub_map_id, code, x, y, z, heading_deg,
    point_type, required_capabilities, attributes, is_enabled
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
ON CONFLICT (sub_map_id, code) DO UPDATE
SET x                     = EXCLUDED.x,
    y                     = EXCLUDED.y,
    z                     = EXCLUDED.z,
    heading_deg           = EXCLUDED.heading_deg,
    point_type            = EXCLUDED.point_type,
    required_capabilities = EXCLUDED.required_capabilities,
    attributes            = EXCLUDED.attributes,
    is_enabled            = EXCLUDED.is_enabled
RETURNING *;

-- name: ListNodesByVersion :many
SELECT n.*
FROM wcs.nodes n
JOIN wcs.sub_maps sm ON sm.id = n.sub_map_id
WHERE sm.map_version_id = $1
ORDER BY sm.floor_no ASC, n.code ASC;

-- name: DeleteNodesBySubMap :exec
DELETE FROM wcs.nodes WHERE sub_map_id = $1;

-- name: DeleteNodeByID :exec
DELETE FROM wcs.nodes WHERE id = $1;

-- name: UpsertEdge :one
INSERT INTO wcs.edges (
    id, sub_map_id, from_node_id, to_node_id, edge_type,
    distance_mm, cost_weight, max_velocity_mms, limit_weight_kg,
    required_capabilities, control_points, attributes, is_enabled
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
ON CONFLICT (sub_map_id, from_node_id, to_node_id) DO UPDATE
SET edge_type             = EXCLUDED.edge_type,
    distance_mm           = EXCLUDED.distance_mm,
    cost_weight           = EXCLUDED.cost_weight,
    max_velocity_mms      = EXCLUDED.max_velocity_mms,
    limit_weight_kg       = EXCLUDED.limit_weight_kg,
    required_capabilities = EXCLUDED.required_capabilities,
    control_points        = EXCLUDED.control_points,
    attributes            = EXCLUDED.attributes,
    is_enabled            = EXCLUDED.is_enabled
RETURNING *;

-- name: ListEdgesByVersion :many
SELECT e.*
FROM wcs.edges e
JOIN wcs.sub_maps sm ON sm.id = e.sub_map_id
WHERE sm.map_version_id = $1
ORDER BY e.id ASC;

-- name: DeleteEdgesBySubMap :exec
DELETE FROM wcs.edges WHERE sub_map_id = $1;

-- -----------------------------------------------------------------------------
-- 6. STATIONS, TOPOLOGY LINKS & TRAFFIC ZONES
-- -----------------------------------------------------------------------------

-- name: UpsertStation :one
INSERT INTO wcs.stations (
    id, site_id, area_id, map_version_id, sub_map_id, node_id,
    code, station_type, carry_mode, capacity, attributes, status
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
ON CONFLICT (map_version_id, code) DO UPDATE
SET area_id      = EXCLUDED.area_id,
    sub_map_id   = EXCLUDED.sub_map_id,
    node_id      = EXCLUDED.node_id,
    station_type = EXCLUDED.station_type,
    carry_mode   = EXCLUDED.carry_mode,
    capacity     = EXCLUDED.capacity,
    attributes   = EXCLUDED.attributes,
    status       = EXCLUDED.status
RETURNING *;

-- name: ListStationsByVersion :many
SELECT * FROM wcs.stations WHERE map_version_id = $1 ORDER BY code ASC;

-- name: DeleteStationsBySubMap :exec
DELETE FROM wcs.stations WHERE sub_map_id = $1;

-- name: DeleteStationByID :exec
DELETE FROM wcs.stations WHERE id = $1;

-- name: UpsertTopologyLink :one
INSERT INTO wcs.topology_links (
    id, map_version_id, from_station_id, to_station_id, link_type,
    required_capabilities, travel_cost_ms, bidirectional, attributes, is_enabled
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
ON CONFLICT (map_version_id, from_station_id, to_station_id, link_type) DO UPDATE
SET required_capabilities = EXCLUDED.required_capabilities,
    travel_cost_ms        = EXCLUDED.travel_cost_ms,
    bidirectional         = EXCLUDED.bidirectional,
    attributes            = EXCLUDED.attributes,
    is_enabled            = EXCLUDED.is_enabled
RETURNING *;

-- name: ListTopologyLinksByVersion :many
SELECT * FROM wcs.topology_links WHERE map_version_id = $1 ORDER BY id ASC;

-- name: DeleteTopologyLink :exec
DELETE FROM wcs.topology_links WHERE id = $1;

-- name: UpsertTrafficZone :one
INSERT INTO wcs.traffic_zones (
    id, map_version_id, sub_map_id, code, zone_type,
    max_devices, node_codes, geometry, is_locked
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
ON CONFLICT (map_version_id, code) DO UPDATE
SET sub_map_id  = EXCLUDED.sub_map_id,
    zone_type   = EXCLUDED.zone_type,
    max_devices = EXCLUDED.max_devices,
    node_codes  = EXCLUDED.node_codes,
    geometry    = EXCLUDED.geometry,
    is_locked   = EXCLUDED.is_locked
RETURNING *;

-- name: GetTrafficZoneByID :one
SELECT * FROM wcs.traffic_zones WHERE id = $1 LIMIT 1;

-- name: ListTrafficZonesByVersion :many
SELECT * FROM wcs.traffic_zones WHERE map_version_id = $1 ORDER BY code ASC;

-- name: DeleteTrafficZone :exec
DELETE FROM wcs.traffic_zones WHERE id = $1;

-- -----------------------------------------------------------------------------
-- 7. LOCATION CATALOG, BINDINGS & ACCESS POINTS
-- -----------------------------------------------------------------------------

-- name: UpsertLocationCatalog :one
INSERT INTO wcs.location_catalog (
    id, site_id, external_location_id, location_code, location_type,
    wms_enabled, catalog_revision, metadata, synced_at
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
ON CONFLICT (site_id, external_location_id) DO UPDATE
SET location_code    = EXCLUDED.location_code,
    location_type    = EXCLUDED.location_type,
    wms_enabled      = EXCLUDED.wms_enabled,
    catalog_revision = EXCLUDED.catalog_revision,
    metadata         = EXCLUDED.metadata,
    synced_at        = NOW()
RETURNING *;

-- name: ListLocationCatalogBySite :many
SELECT * FROM wcs.location_catalog WHERE site_id = $1 ORDER BY location_code ASC;

-- name: UpsertLocationBinding :one
INSERT INTO wcs.location_bindings (
    id, site_id, map_version_id, catalog_id, external_location_id,
    location_code, location_type, binding_type, physical_slot_ref,
    area_id, lane_code, depth_index, device_address, max_weight_kg, is_enabled
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
ON CONFLICT (map_version_id, location_code) DO UPDATE
SET catalog_id           = COALESCE(EXCLUDED.catalog_id, wcs.location_bindings.catalog_id),
    external_location_id = COALESCE(EXCLUDED.external_location_id, wcs.location_bindings.external_location_id),
    location_type        = EXCLUDED.location_type,
    binding_type         = EXCLUDED.binding_type,
    physical_slot_ref    = EXCLUDED.physical_slot_ref,
    area_id              = EXCLUDED.area_id,
    lane_code            = EXCLUDED.lane_code,
    depth_index          = EXCLUDED.depth_index,
    device_address       = EXCLUDED.device_address,
    max_weight_kg        = EXCLUDED.max_weight_kg,
    is_enabled           = EXCLUDED.is_enabled,
    updated_at           = NOW()
RETURNING *;

-- name: ListLocationBindingsByVersion :many
SELECT * FROM wcs.location_bindings
WHERE map_version_id = $1
ORDER BY location_code ASC;

-- name: DeleteLocationBindingsBySubMap :exec
DELETE FROM wcs.location_bindings lb
WHERE lb.id IN (
    SELECT bap.binding_id
    FROM wcs.binding_access_points bap
    WHERE bap.sub_map_id = $1
);

-- name: DeleteLocationBindingByID :exec
DELETE FROM wcs.location_bindings WHERE id = $1;

-- name: InsertBindingAccessPoint :one
INSERT INTO wcs.binding_access_points (
    id, binding_id, sub_map_id, access_node_id, station_id,
    operation, approach_dir, device_class, required_capabilities, priority, is_enabled
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
RETURNING *;

-- name: ListBindingAccessPointsByVersion :many
SELECT bap.*
FROM wcs.binding_access_points bap
JOIN wcs.location_bindings lb ON lb.id = bap.binding_id
WHERE lb.map_version_id = $1
ORDER BY bap.binding_id ASC, bap.priority ASC;

-- name: DeleteBindingAccessPointsBySubMap :exec
DELETE FROM wcs.binding_access_points WHERE sub_map_id = $1;

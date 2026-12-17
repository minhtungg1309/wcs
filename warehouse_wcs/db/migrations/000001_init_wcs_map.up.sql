-- =============================================================================
-- WAREHOUSE WCS (Go) — Migration 000001: Map, Catalog & Location Binding (12 Tables)
-- Aligned 100% with Domain 1 of docs/02_DATABASE_ERD.dbml
-- Supports WCS-first standalone map setup (external IDs nullable) & WMS pairing
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS wcs;
SET search_path TO wcs, public;

-- 1. SITES (Multi-warehouse root; standalone via site_code, paired via external_site_id)
CREATE TABLE wcs.sites (
    id               UUID PRIMARY KEY,
    external_site_id VARCHAR(128) UNIQUE,
    site_code        VARCHAR(100) NOT NULL UNIQUE,
    name             VARCHAR(255) NOT NULL,
    environment      VARCHAR(24)  NOT NULL DEFAULT 'SIMULATION'
        CHECK (environment IN ('SIMULATION', 'PRODUCTION')),
    mode             VARCHAR(32)  NOT NULL DEFAULT 'SIMULATION'
        CHECK (mode IN ('SIMULATION', 'AUTO', 'MAINTENANCE')),
    status           VARCHAR(32)  NOT NULL DEFAULT 'ACTIVE',
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 2. OPERATIONAL AREAS (Technology zone + single dispatch authority per area)
CREATE TABLE wcs.operational_areas (
    id                UUID PRIMARY KEY,
    site_id           UUID         NOT NULL REFERENCES wcs.sites(id) ON DELETE CASCADE,
    code              VARCHAR(64)  NOT NULL,
    name              VARCHAR(255) NOT NULL,
    area_type         VARCHAR(32)  NOT NULL
        CHECK (area_type IN ('DIRECT_STORAGE', 'SHUTTLE_GRID', 'FREE_SPACE', 'CONVEYOR_NETWORK', 'HYBRID')),
    dispatch_owner    VARCHAR(24)  NOT NULL DEFAULT 'WCS'
        CHECK (dispatch_owner IN ('WCS', 'VENDOR')),
    workflow_strategy VARCHAR(64),
    attributes        JSONB        NOT NULL DEFAULT '{}'::jsonb,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (site_id, code)
);

-- 3. MAP VERSIONS (Draft -> Validate -> Published -> Retired lifecycle)
CREATE TABLE wcs.map_versions (
    id               UUID PRIMARY KEY,
    site_id          UUID        NOT NULL REFERENCES wcs.sites(id) ON DELETE CASCADE,
    revision         BIGINT      NOT NULL,
    catalog_revision BIGINT      NOT NULL DEFAULT 0,
    status           VARCHAR(16) NOT NULL DEFAULT 'DRAFT'
        CHECK (status IN ('DRAFT', 'PUBLISHED', 'RETIRED')),
    published_at     TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (site_id, revision)
);

CREATE UNIQUE INDEX one_published_map_per_site
    ON wcs.map_versions (site_id)
    WHERE status = 'PUBLISHED';

-- 4. SUB MAPS (Top-down layered floor/area maps)
CREATE TABLE wcs.sub_maps (
    id                UUID PRIMARY KEY,
    site_id           UUID        NOT NULL REFERENCES wcs.sites(id) ON DELETE CASCADE,
    area_id           UUID        NOT NULL REFERENCES wcs.operational_areas(id) ON DELETE CASCADE,
    map_version_id    UUID        NOT NULL REFERENCES wcs.map_versions(id) ON DELETE CASCADE,
    code              VARCHAR(64) NOT NULL,
    floor_no          INT         NOT NULL DEFAULT 1,
    coordinate_system VARCHAR(24) NOT NULL DEFAULT 'GRID_MM'
        CHECK (coordinate_system IN ('SLOT_ADDRESS', 'LINEAR_1D', 'GRID_MM', 'CONTINUOUS_MM')),
    width_mm          INT         NOT NULL DEFAULT 0,
    height_mm         INT         NOT NULL DEFAULT 0,
    origin_x_mm       INT         NOT NULL DEFAULT 0,
    origin_y_mm       INT         NOT NULL DEFAULT 0,
    background_url    VARCHAR(512),
    attributes        JSONB       NOT NULL DEFAULT '{}'::jsonb,
    is_active         BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (site_id, code, map_version_id)
);

-- 5. NODES (Spatial graph vertices per sub_map)
CREATE TABLE wcs.nodes (
    id                    UUID PRIMARY KEY,
    sub_map_id            UUID        NOT NULL REFERENCES wcs.sub_maps(id) ON DELETE CASCADE,
    code                  VARCHAR(64) NOT NULL,
    x                     INT         NOT NULL,
    y                     INT         NOT NULL,
    z                     INT         NOT NULL DEFAULT 0,
    heading_deg           SMALLINT    NOT NULL DEFAULT 0,
    point_type            VARCHAR(32) NOT NULL
        CHECK (point_type IN ('STORAGE', 'ROUTE', 'TURN', 'WAIT', 'CHARGE', 'TRANSFER', 'HANDOFF', 'PARK')),
    required_capabilities TEXT[]      NOT NULL DEFAULT '{}'::text[],
    attributes            JSONB       NOT NULL DEFAULT '{}'::jsonb,
    is_enabled            BOOLEAN     NOT NULL DEFAULT TRUE,
    UNIQUE (sub_map_id, code)
);

-- 6. EDGES (Directed travel segments replacing legacy Direction_group)
CREATE TABLE wcs.edges (
    id                    UUID PRIMARY KEY,
    sub_map_id            UUID           NOT NULL REFERENCES wcs.sub_maps(id) ON DELETE CASCADE,
    from_node_id          UUID           NOT NULL REFERENCES wcs.nodes(id) ON DELETE CASCADE,
    to_node_id            UUID           NOT NULL REFERENCES wcs.nodes(id) ON DELETE CASCADE,
    edge_type             VARCHAR(16)    NOT NULL DEFAULT 'LINE'
        CHECK (edge_type IN ('LINE', 'BEZIER', 'ARC')),
    distance_mm           INT            NOT NULL,
    cost_weight           INT            NOT NULL DEFAULT 100,
    max_velocity_mms      INT,
    limit_weight_kg       NUMERIC(10, 2),
    required_capabilities TEXT[]         NOT NULL DEFAULT '{}'::text[],
    control_points        JSONB,
    attributes            JSONB          NOT NULL DEFAULT '{}'::jsonb,
    is_enabled            BOOLEAN        NOT NULL DEFAULT TRUE,
    UNIQUE (sub_map_id, from_node_id, to_node_id)
);

-- 7. STATIONS (Handoff ports, buffers, elevator/conveyor ports, charge stations)
CREATE TABLE wcs.stations (
    id             UUID PRIMARY KEY,
    site_id        UUID        NOT NULL REFERENCES wcs.sites(id) ON DELETE CASCADE,
    area_id        UUID        NOT NULL REFERENCES wcs.operational_areas(id) ON DELETE CASCADE,
    map_version_id UUID        NOT NULL REFERENCES wcs.map_versions(id) ON DELETE CASCADE,
    sub_map_id     UUID        REFERENCES wcs.sub_maps(id) ON DELETE SET NULL,
    node_id        UUID        REFERENCES wcs.nodes(id) ON DELETE SET NULL,
    code           VARCHAR(64) NOT NULL,
    station_type   VARCHAR(32) NOT NULL
        CHECK (station_type IN ('HANDOFF', 'BUFFER', 'ELEVATOR_PORT', 'CONVEYOR_PORT', 'CHARGE', 'WORKSTATION')),
    carry_mode     VARCHAR(24) NOT NULL DEFAULT 'CARRY_LOAD'
        CHECK (carry_mode IN ('CARRY_DEVICE', 'CARRY_LOAD')),
    capacity       INT         NOT NULL DEFAULT 1,
    attributes     JSONB       NOT NULL DEFAULT '{}'::jsonb,
    status         VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    UNIQUE (map_version_id, code)
);

-- 8. TOPOLOGY LINKS (Cross-floor / cross-area bridges between stations)
CREATE TABLE wcs.topology_links (
    id                    UUID PRIMARY KEY,
    map_version_id        UUID        NOT NULL REFERENCES wcs.map_versions(id) ON DELETE CASCADE,
    from_station_id       UUID        NOT NULL REFERENCES wcs.stations(id) ON DELETE CASCADE,
    to_station_id         UUID        NOT NULL REFERENCES wcs.stations(id) ON DELETE CASCADE,
    link_type             VARCHAR(32) NOT NULL
        CHECK (link_type IN ('VERTICAL_ELEVATOR', 'CONVEYOR_BRIDGE', 'AREA_GATE', 'RAMP')),
    required_capabilities TEXT[]      NOT NULL DEFAULT '{}'::text[],
    travel_cost_ms        INT         NOT NULL DEFAULT 5000,
    bidirectional         BOOLEAN     NOT NULL DEFAULT TRUE,
    attributes            JSONB       NOT NULL DEFAULT '{}'::jsonb,
    is_enabled            BOOLEAN     NOT NULL DEFAULT TRUE,
    UNIQUE (map_version_id, from_station_id, to_station_id, link_type)
);

-- 9. TRAFFIC ZONES (Capacity limits, safety interlocks, exclusive/no-entry zones)
CREATE TABLE wcs.traffic_zones (
    id             UUID PRIMARY KEY,
    map_version_id UUID        NOT NULL REFERENCES wcs.map_versions(id) ON DELETE CASCADE,
    sub_map_id     UUID        REFERENCES wcs.sub_maps(id) ON DELETE SET NULL,
    code           VARCHAR(64) NOT NULL,
    zone_type      VARCHAR(32) NOT NULL
        CHECK (zone_type IN ('CAPACITY_LIMIT', 'SAFETY_INTERLOCK', 'EXCLUSIVE', 'NO_ENTRY')),
    max_devices    INT         NOT NULL DEFAULT 1,
    node_codes     TEXT[]      NOT NULL DEFAULT '{}'::text[],
    geometry       JSONB       NOT NULL DEFAULT '{}'::jsonb,
    is_locked      BOOLEAN     NOT NULL DEFAULT FALSE,
    UNIQUE (map_version_id, code)
);

-- 10. LOCATION CATALOG (Read-only WMS location mirror populated when pairing with WMS)
CREATE TABLE wcs.location_catalog (
    id                   UUID PRIMARY KEY,
    site_id              UUID         NOT NULL REFERENCES wcs.sites(id) ON DELETE CASCADE,
    external_location_id VARCHAR(128) NOT NULL,
    location_code        VARCHAR(128) NOT NULL,
    location_type        VARCHAR(24)  NOT NULL
        CHECK (location_type IN ('STORAGE', 'BUFFER', 'HANDOFF', 'FLOOR')),
    wms_enabled          BOOLEAN      NOT NULL DEFAULT TRUE,
    catalog_revision     BIGINT       NOT NULL DEFAULT 0,
    metadata             JSONB        NOT NULL DEFAULT '{}'::jsonb,
    synced_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (site_id, external_location_id),
    UNIQUE (site_id, id, external_location_id)
);

CREATE INDEX idx_location_catalog_code
    ON wcs.location_catalog (site_id, location_code);

-- 11. LOCATION BINDINGS (Physical slot identity in WCS; WMS external fields nullable until paired)
CREATE TABLE wcs.location_bindings (
    id                   UUID PRIMARY KEY,
    site_id              UUID           NOT NULL REFERENCES wcs.sites(id) ON DELETE CASCADE,
    map_version_id       UUID           NOT NULL REFERENCES wcs.map_versions(id) ON DELETE CASCADE,
    catalog_id           UUID,
    external_location_id VARCHAR(128),
    location_code        VARCHAR(128)   NOT NULL,
    location_type        VARCHAR(24)    NOT NULL DEFAULT 'STORAGE'
        CHECK (location_type IN ('STORAGE', 'BUFFER', 'HANDOFF', 'FLOOR')),
    binding_type         VARCHAR(24)    NOT NULL
        CHECK (binding_type IN ('DIRECT_ADDRESS', 'GRAPH_NODE', 'STATION', 'LANE_SLOT')),
    physical_slot_ref    VARCHAR(128)   NOT NULL,
    area_id              UUID           NOT NULL REFERENCES wcs.operational_areas(id) ON DELETE CASCADE,
    lane_code            VARCHAR(64),
    depth_index          SMALLINT       NOT NULL DEFAULT 1,
    device_address       JSONB          NOT NULL DEFAULT '{}'::jsonb,
    max_weight_kg        NUMERIC(10, 2),
    is_enabled           BOOLEAN        NOT NULL DEFAULT TRUE,
    updated_at           TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    UNIQUE (map_version_id, external_location_id),
    UNIQUE (map_version_id, location_code),
    UNIQUE (map_version_id, physical_slot_ref),
    CHECK ((catalog_id IS NULL) = (external_location_id IS NULL)),
    FOREIGN KEY (site_id, catalog_id, external_location_id)
        REFERENCES wcs.location_catalog (site_id, id, external_location_id)
        ON DELETE RESTRICT
);

CREATE INDEX idx_location_bindings_lane
    ON wcs.location_bindings (map_version_id, lane_code, depth_index);

-- 12. BINDING ACCESS POINTS (1-N device entry points per physical slot)
CREATE TABLE wcs.binding_access_points (
    id                    UUID PRIMARY KEY,
    binding_id            UUID        NOT NULL REFERENCES wcs.location_bindings(id) ON DELETE CASCADE,
    sub_map_id            UUID        REFERENCES wcs.sub_maps(id) ON DELETE SET NULL,
    access_node_id        UUID        REFERENCES wcs.nodes(id) ON DELETE SET NULL,
    station_id            UUID        REFERENCES wcs.stations(id) ON DELETE SET NULL,
    operation             VARCHAR(16) NOT NULL DEFAULT 'BOTH'
        CHECK (operation IN ('PICK', 'PLACE', 'BOTH')),
    approach_dir          SMALLINT    NOT NULL DEFAULT 0,
    device_class          VARCHAR(32),
    required_capabilities TEXT[]      NOT NULL DEFAULT '{}'::text[],
    priority              SMALLINT    NOT NULL DEFAULT 1,
    is_enabled            BOOLEAN     NOT NULL DEFAULT TRUE,
    CHECK (access_node_id IS NOT NULL OR station_id IS NOT NULL)
);

CREATE INDEX idx_binding_access_points_binding
    ON wcs.binding_access_points (binding_id, priority);

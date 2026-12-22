-- =============================================================================
-- WAREHOUSE WCS (Go) — Migration 000002: Devices, Runtime, Execution & Outbox
-- Aligned with Domains 2 & 3 of docs/02_DATABASE_ERD.dbml
-- =============================================================================

SET search_path TO wcs, public;

-- 1. DEVICES
CREATE TABLE wcs.devices (
    id            UUID PRIMARY KEY,
    site_id       UUID         NOT NULL REFERENCES wcs.sites(id) ON DELETE CASCADE,
    area_id       UUID         NOT NULL REFERENCES wcs.operational_areas(id) ON DELETE CASCADE,
    sn            VARCHAR(64)  NOT NULL UNIQUE,
    name          VARCHAR(128) NOT NULL,
    device_class  VARCHAR(32)  NOT NULL
        CHECK (device_class IN ('CARRIER', 'LIFTER', 'CONVEYOR', 'STATION_IO', 'SUB_GATEWAY')),
    control_mode  VARCHAR(24)  NOT NULL DEFAULT 'DIRECT'
        CHECK (control_mode IN ('DIRECT', 'FLEET_MANAGER')),
    connect_type  VARCHAR(16)  NOT NULL DEFAULT 'CLIENT'
        CHECK (connect_type IN ('SERVER', 'CLIENT')),
    vendor        VARCHAR(64)  NOT NULL DEFAULT 'GENERIC',
    model         VARCHAR(64)  NOT NULL DEFAULT 'GENERIC',
    transport     VARCHAR(32)  NOT NULL DEFAULT 'SIM'
        CHECK (transport IN ('SIM', 'TCP', 'MQTT', 'MODBUS_TCP', 'S7', 'OPC_UA', 'HTTP')),
    driver        VARCHAR(64)  NOT NULL DEFAULT 'virtual_tower',
    endpoint      VARCHAR(255),
    mode          VARCHAR(16)  NOT NULL DEFAULT 'SIM'
        CHECK (mode IN ('SIM', 'REAL')),
    capabilities  TEXT[]       NOT NULL DEFAULT '{}'::text[],
    max_weight_kg NUMERIC(10, 2),
    config        JSONB        NOT NULL DEFAULT '{}'::jsonb,
    is_enabled    BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_devices_site ON wcs.devices (site_id);

-- 2. DEVICE RUNTIME (1-1 live state per device)
CREATE TABLE wcs.device_runtime (
    device_id          UUID PRIMARY KEY REFERENCES wcs.devices(id) ON DELETE CASCADE,
    online_state       VARCHAR(16) NOT NULL DEFAULT 'ONLINE'
        CHECK (online_state IN ('ONLINE', 'OFFLINE')),
    op_state           VARCHAR(24) NOT NULL DEFAULT 'IDLE'
        CHECK (op_state IN ('IDLE', 'BUSY', 'CHARGING', 'ERROR', 'PAUSED')),
    online_ill_type    SMALLINT    NOT NULL DEFAULT 0,
    manual_lock        BOOLEAN     NOT NULL DEFAULT FALSE,
    rescue_mode        BOOLEAN     NOT NULL DEFAULT FALSE,
    current_sub_map_id UUID        REFERENCES wcs.sub_maps(id) ON DELETE SET NULL,
    current_node_id    UUID        REFERENCES wcs.nodes(id) ON DELETE SET NULL,
    current_station_id UUID        REFERENCES wcs.stations(id) ON DELETE SET NULL,
    x                  INT         NOT NULL DEFAULT 0,
    y                  INT         NOT NULL DEFAULT 0,
    z                  INT         NOT NULL DEFAULT 0,
    heading_deg        SMALLINT    NOT NULL DEFAULT 0,
    battery_pct        SMALLINT    NOT NULL DEFAULT 100,
    has_load           BOOLEAN     NOT NULL DEFAULT FALSE,
    error_code         VARCHAR(64),
    raw_state          JSONB       NOT NULL DEFAULT '{}'::jsonb,
    last_heartbeat_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. EXECUTION JOBS
CREATE TABLE wcs.execution_jobs (
    id                    UUID PRIMARY KEY,
    site_id               UUID         NOT NULL REFERENCES wcs.sites(id) ON DELETE CASCADE,
    contract_version      SMALLINT     NOT NULL DEFAULT 1,
    external_job_id       VARCHAR(128) NOT NULL,
    external_execution_id VARCHAR(128) NOT NULL UNIQUE,
    execution_attempt     INT          NOT NULL DEFAULT 1,
    environment           VARCHAR(24)  NOT NULL DEFAULT 'SIMULATION'
        CHECK (environment IN ('SIMULATION', 'PRODUCTION')),
    planning_mode         VARCHAR(24)  NOT NULL DEFAULT 'GOAL_BASED'
        CHECK (planning_mode IN ('GOAL_BASED', 'EXPLICIT_PLAN')),
    operation_type        VARCHAR(32)  NOT NULL DEFAULT 'TRANSFER'
        CHECK (operation_type IN ('INBOUND', 'OUTBOUND', 'RELOCATE', 'TRANSFER', 'RETURN')),
    map_version_id        UUID         NOT NULL REFERENCES wcs.map_versions(id) ON DELETE RESTRICT,
    last_sequence         BIGINT       NOT NULL DEFAULT 0,
    plan_hash             VARCHAR(64)  NOT NULL DEFAULT '',
    load_unit_code        VARCHAR(255) NOT NULL,
    load_unit_type        VARCHAR(32)  NOT NULL DEFAULT 'LOAD',
    load_attributes       JSONB        NOT NULL DEFAULT '{}'::jsonb,
    external_payload      JSONB        NOT NULL DEFAULT '{}'::jsonb,
    from_location_ref     VARCHAR(128) NOT NULL,
    to_location_ref       VARCHAR(128) NOT NULL,
    workflow_code         VARCHAR(64)  NOT NULL DEFAULT 'default_v1',
    workflow_version      VARCHAR(16)  NOT NULL DEFAULT 'v1',
    priority              INT          NOT NULL DEFAULT 5,
    status                VARCHAR(28)  NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'ACCEPTED', 'RUNNING', 'PAUSED', 'CANCELLING', 'COMPLETED', 'FAILED', 'CANCELLED', 'REJECTED')),
    error_code            VARCHAR(64),
    error_message         TEXT,
    created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    finished_at           TIMESTAMPTZ,
    UNIQUE (site_id, external_job_id, execution_attempt)
);

CREATE INDEX idx_execution_jobs_site_status ON wcs.execution_jobs (site_id, status, created_at DESC);

-- 4. EXECUTION MOVEMENTS
CREATE TABLE wcs.execution_movements (
    id                   UUID PRIMARY KEY,
    job_id               UUID         NOT NULL REFERENCES wcs.execution_jobs(id) ON DELETE CASCADE,
    external_movement_id VARCHAR(128) NOT NULL,
    movement_no          INT          NOT NULL,
    movement_type        VARCHAR(32)  NOT NULL DEFAULT 'TRANSFER',
    load_unit_code       VARCHAR(255) NOT NULL,
    from_binding_id      UUID         NOT NULL REFERENCES wcs.location_bindings(id) ON DELETE RESTRICT,
    to_binding_id        UUID         NOT NULL REFERENCES wcs.location_bindings(id) ON DELETE RESTRICT,
    assigned_device_id   UUID         REFERENCES wcs.devices(id) ON DELETE SET NULL,
    status               VARCHAR(24)  NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'RUNNING', 'PICKED', 'COMPLETED', 'FAILED', 'CANCELLED')),
    picked_at            TIMESTAMPTZ,
    placed_at            TIMESTAMPTZ,
    UNIQUE (job_id, external_movement_id),
    UNIQUE (job_id, movement_no)
);

-- 5. LOAD UNIT RUNTIME (Current physical holder of every load unit / tray / pallet)
CREATE TABLE wcs.load_unit_runtime (
    site_id              UUID         NOT NULL REFERENCES wcs.sites(id) ON DELETE CASCADE,
    load_unit_code       VARCHAR(255) NOT NULL,
    load_unit_type       VARCHAR(32)  NOT NULL DEFAULT 'LOAD',
    holder_type          VARCHAR(24)  NOT NULL DEFAULT 'LOCATION'
        CHECK (holder_type IN ('LOCATION', 'DEVICE', 'STATION', 'UNKNOWN')),
    physical_slot_ref    VARCHAR(128),
    external_location_id VARCHAR(128),
    location_code        VARCHAR(128),
    device_id            UUID         REFERENCES wcs.devices(id) ON DELETE SET NULL,
    station_id           UUID         REFERENCES wcs.stations(id) ON DELETE SET NULL,
    active_job_id        UUID         REFERENCES wcs.execution_jobs(id) ON DELETE SET NULL,
    attributes           JSONB        NOT NULL DEFAULT '{}'::jsonb,
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    PRIMARY KEY (site_id, load_unit_code)
);

-- 6. WCS OUTBOX (Canonical event stream for REST polling & Kafka publisher)
CREATE TABLE wcs.wcs_outbox (
    id             UUID PRIMARY KEY,
    site_id        UUID         NOT NULL REFERENCES wcs.sites(id) ON DELETE CASCADE,
    job_id         UUID         NOT NULL REFERENCES wcs.execution_jobs(id) ON DELETE CASCADE,
    execution_id   VARCHAR(128) NOT NULL,
    sequence       BIGINT       NOT NULL,
    event_type     VARCHAR(64)  NOT NULL,
    envelope       JSONB        NOT NULL,
    published      BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (execution_id, sequence)
);

CREATE INDEX idx_wcs_outbox_exec_seq ON wcs.wcs_outbox (execution_id, sequence);

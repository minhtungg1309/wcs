-- =============================================================================
-- WAREHOUSE WCS (Go) — Migration 000004: Workflow Definitions & Execution Steps
-- =============================================================================

SET search_path TO wcs, public;

CREATE TABLE wcs.workflow_definitions (
    id             UUID PRIMARY KEY,
    site_id        UUID         NOT NULL REFERENCES wcs.sites(id) ON DELETE CASCADE,
    code           VARCHAR(64)  NOT NULL,
    version        VARCHAR(16)  NOT NULL DEFAULT 'v1',
    name           VARCHAR(128) NOT NULL,
    description    TEXT         NOT NULL DEFAULT '',
    operation_type VARCHAR(32)  NOT NULL DEFAULT 'ANY'
        CHECK (operation_type IN ('ANY', 'INBOUND', 'OUTBOUND', 'RELOCATE', 'TRANSFER', 'RETURN')),
    is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (site_id, code, version)
);

CREATE INDEX idx_workflow_defs_site ON wcs.workflow_definitions (site_id, is_active);

CREATE TABLE wcs.workflow_steps (
    id            UUID PRIMARY KEY,
    workflow_id   UUID         NOT NULL REFERENCES wcs.workflow_definitions(id) ON DELETE CASCADE,
    step_no       INT          NOT NULL,
    step_code     VARCHAR(64)  NOT NULL,
    name          VARCHAR(128) NOT NULL,
    action_type   VARCHAR(32)  NOT NULL
        CHECK (action_type IN ('MOVE', 'PICK', 'PLACE', 'WAIT_SIGNAL', 'LOCK_RESOURCE', 'RELEASE_RESOURCE', 'STATION_IO')),
    device_class  VARCHAR(32)  NOT NULL DEFAULT 'AUTO'
        CHECK (device_class IN ('AUTO', 'LIFTER', 'CARRIER', 'CONVEYOR', 'STATION_IO', 'SUB_GATEWAY')),
    target_source VARCHAR(32)  NOT NULL DEFAULT 'FROM'
        CHECK (target_source IN ('FROM', 'TO', 'CUSTOM')),
    timeout_ms    INT          NOT NULL DEFAULT 30000,
    retry_max     INT          NOT NULL DEFAULT 0,
    on_fail       VARCHAR(16)  NOT NULL DEFAULT 'FAIL'
        CHECK (on_fail IN ('FAIL', 'RETRY', 'SKIP')),
    params        JSONB        NOT NULL DEFAULT '{}'::jsonb,
    UNIQUE (workflow_id, step_no)
);

CREATE INDEX idx_workflow_steps_wf ON wcs.workflow_steps (workflow_id, step_no ASC);

CREATE TABLE wcs.execution_steps (
    id            UUID PRIMARY KEY,
    job_id        UUID         NOT NULL REFERENCES wcs.execution_jobs(id) ON DELETE CASCADE,
    movement_id   UUID         NOT NULL REFERENCES wcs.execution_movements(id) ON DELETE CASCADE,
    workflow_id   UUID         REFERENCES wcs.workflow_definitions(id) ON DELETE SET NULL,
    step_no       INT          NOT NULL,
    step_code     VARCHAR(64)  NOT NULL,
    name          VARCHAR(128) NOT NULL,
    action_type   VARCHAR(32)  NOT NULL,
    device_id     UUID         REFERENCES wcs.devices(id) ON DELETE SET NULL,
    command_id    UUID         REFERENCES wcs.commands(id) ON DELETE SET NULL,
    status        VARCHAR(24)  NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'RUNNING', 'DONE', 'FAILED', 'SKIPPED')),
    attempt       INT          NOT NULL DEFAULT 0,
    max_attempts  INT          NOT NULL DEFAULT 1,
    error_message TEXT,
    started_at    TIMESTAMPTZ,
    finished_at   TIMESTAMPTZ,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_exec_steps_job ON wcs.execution_steps (job_id, movement_id, step_no ASC);

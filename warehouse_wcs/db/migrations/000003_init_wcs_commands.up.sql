-- =============================================================================
-- WAREHOUSE WCS (Go) — Migration 000003: Hardware Commands Audit & Dispatch
-- Tracks every atomic command (PICK / PLACE / MOVE_LEVEL) dispatched via DeviceAdapter
-- =============================================================================

SET search_path TO wcs, public;

CREATE TABLE wcs.commands (
    id               UUID PRIMARY KEY,
    site_id          UUID         NOT NULL REFERENCES wcs.sites(id) ON DELETE CASCADE,
    job_id           UUID         NOT NULL REFERENCES wcs.execution_jobs(id) ON DELETE CASCADE,
    movement_id      UUID         NOT NULL REFERENCES wcs.execution_movements(id) ON DELETE CASCADE,
    device_id        UUID         NOT NULL REFERENCES wcs.devices(id) ON DELETE RESTRICT,
    idempotency_key  VARCHAR(160) NOT NULL UNIQUE,
    action_type      VARCHAR(32)  NOT NULL
        CHECK (action_type IN ('MOVE_LEVEL', 'PICK', 'PLACE', 'TRANSFER', 'ABORT')),
    target_slot_ref  VARCHAR(128) NOT NULL,
    target_address   JSONB        NOT NULL DEFAULT '{}'::jsonb,
    timeout_ms       INT          NOT NULL DEFAULT 30000,
    retry_count      INT          NOT NULL DEFAULT 0,
    status           VARCHAR(24)  NOT NULL DEFAULT 'SENT'
        CHECK (status IN ('PENDING', 'SENT', 'ACKED', 'DONE', 'FAILED', 'TIMEOUT', 'CANCELLED')),
    error_code       VARCHAR(64),
    error_message    TEXT,
    response_payload JSONB        NOT NULL DEFAULT '{}'::jsonb,
    sent_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    acked_at         TIMESTAMPTZ,
    finished_at      TIMESTAMPTZ
);

CREATE INDEX idx_commands_job ON wcs.commands (job_id, sent_at ASC);
CREATE INDEX idx_commands_device ON wcs.commands (device_id, status);

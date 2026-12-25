-- =============================================================================
-- WAREHOUSE WCS (Go) — Migration 000008: PENDING_VERIFICATION & DISPATCH_TASK
-- =============================================================================

SET search_path TO wcs, public;

-- 1. Allow PENDING_VERIFICATION on wcs.execution_jobs.status
ALTER TABLE wcs.execution_jobs
    DROP CONSTRAINT IF EXISTS execution_jobs_status_check;

ALTER TABLE wcs.execution_jobs
    ADD CONSTRAINT execution_jobs_status_check
    CHECK (status IN (
        'PENDING', 'ACCEPTED', 'RUNNING', 'PAUSED', 'CANCELLING',
        'COMPLETED', 'FAILED', 'CANCELLED', 'REJECTED', 'PENDING_VERIFICATION'
    ));

-- 2. Allow PENDING_VERIFICATION on wcs.execution_movements.status
ALTER TABLE wcs.execution_movements
    ALTER COLUMN status TYPE VARCHAR(28);

ALTER TABLE wcs.execution_movements
    DROP CONSTRAINT IF EXISTS execution_movements_status_check;

ALTER TABLE wcs.execution_movements
    ADD CONSTRAINT execution_movements_status_check
    CHECK (status IN (
        'PENDING', 'RUNNING', 'PICKED', 'COMPLETED', 'FAILED', 'CANCELLED', 'PENDING_VERIFICATION'
    ));

-- 3. Allow DISPATCH_TASK on wcs.workflow_steps.action_type
ALTER TABLE wcs.workflow_steps
    DROP CONSTRAINT IF EXISTS workflow_steps_action_type_check;

ALTER TABLE wcs.workflow_steps
    ADD CONSTRAINT workflow_steps_action_type_check
    CHECK (action_type IN (
        'MOVE', 'PICK', 'PLACE', 'WAIT_SIGNAL', 'LOCK_RESOURCE',
        'RELEASE_RESOURCE', 'STATION_IO', 'DISPATCH_TASK'
    ));

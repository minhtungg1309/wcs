-- =============================================================================
-- WAREHOUSE WCS (Go) — Down Migration 000008: Guard & restore constraints
-- =============================================================================

SET search_path TO wcs, public;

DO $$
DECLARE
    cnt_jobs BIGINT;
    cnt_moves BIGINT;
    cnt_wf_steps BIGINT;
    cnt_exec_steps BIGINT;
BEGIN
    SELECT COUNT(*) INTO cnt_jobs FROM wcs.execution_jobs WHERE status = 'PENDING_VERIFICATION';
    SELECT COUNT(*) INTO cnt_moves FROM wcs.execution_movements WHERE status = 'PENDING_VERIFICATION';
    SELECT COUNT(*) INTO cnt_wf_steps FROM wcs.workflow_steps WHERE action_type = 'DISPATCH_TASK';
    SELECT COUNT(*) INTO cnt_exec_steps FROM wcs.execution_steps WHERE action_type = 'DISPATCH_TASK';

    IF cnt_jobs > 0 OR cnt_moves > 0 OR cnt_wf_steps > 0 OR cnt_exec_steps > 0 THEN
        RAISE EXCEPTION
            'Cannot downgrade migration 000008: rows still reference new values (execution_jobs PENDING_VERIFICATION=%, execution_movements PENDING_VERIFICATION=%, workflow_steps DISPATCH_TASK=%, execution_steps DISPATCH_TASK=%)',
            cnt_jobs, cnt_moves, cnt_wf_steps, cnt_exec_steps;
    END IF;
END $$;

ALTER TABLE wcs.execution_jobs
    DROP CONSTRAINT IF EXISTS execution_jobs_status_check;

ALTER TABLE wcs.execution_jobs
    ADD CONSTRAINT execution_jobs_status_check
    CHECK (status IN (
        'PENDING', 'ACCEPTED', 'RUNNING', 'PAUSED', 'CANCELLING',
        'COMPLETED', 'FAILED', 'CANCELLED', 'REJECTED'
    ));

ALTER TABLE wcs.execution_movements
    DROP CONSTRAINT IF EXISTS execution_movements_status_check;

ALTER TABLE wcs.execution_movements
    ADD CONSTRAINT execution_movements_status_check
    CHECK (status IN (
        'PENDING', 'RUNNING', 'PICKED', 'COMPLETED', 'FAILED', 'CANCELLED'
    ));

ALTER TABLE wcs.workflow_steps
    DROP CONSTRAINT IF EXISTS workflow_steps_action_type_check;

ALTER TABLE wcs.workflow_steps
    ADD CONSTRAINT workflow_steps_action_type_check
    CHECK (action_type IN (
        'MOVE', 'PICK', 'PLACE', 'WAIT_SIGNAL', 'LOCK_RESOURCE',
        'RELEASE_RESOURCE', 'STATION_IO'
    ));

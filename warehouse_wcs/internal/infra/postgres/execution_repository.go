package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/ports"
)

var _ ports.ExecutionRepository = (*ExecutionRepository)(nil)

type pgQuerier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

type ExecutionRepository struct {
	pool *pgxpool.Pool
}

func NewExecutionRepository(pool *pgxpool.Pool) *ExecutionRepository {
	return &ExecutionRepository{pool: pool}
}

func (r *ExecutionRepository) conn(ctx context.Context) pgQuerier {
	if tx, ok := txFromContext(ctx); ok {
		return tx
	}
	return r.pool
}

func jsonBytesOrEmpty(raw json.RawMessage) []byte {
	if len(raw) == 0 {
		return []byte("{}")
	}
	return raw
}

// =============================================================================
// DEVICES & RUNTIME
// =============================================================================

func (r *ExecutionRepository) ListDevicesBySite(ctx context.Context, siteID uuid.UUID) ([]domain.DeviceWithRuntime, error) {
	const q = `
		SELECT
			d.id, d.site_id, d.area_id, d.sn, d.name, d.device_class, d.control_mode, d.connect_type,
			d.vendor, d.model, d.transport, d.driver, d.endpoint, d.mode, d.capabilities,
			d.max_weight_kg::double precision, d.config, d.is_enabled, d.created_at, d.updated_at,
			rt.device_id, rt.online_state, rt.op_state, rt.online_ill_type, rt.manual_lock, rt.rescue_mode,
			rt.current_sub_map_id, rt.current_node_id, rt.current_station_id,
			rt.x, rt.y, rt.z, rt.heading_deg, rt.battery_pct, rt.has_load, rt.error_code,
			rt.raw_state, rt.last_heartbeat_at, rt.updated_at
		FROM wcs.devices d
		LEFT JOIN wcs.device_runtime rt ON rt.device_id = d.id
		WHERE d.site_id = $1
		ORDER BY d.sn ASC
	`
	rows, err := r.conn(ctx).Query(ctx, q, siteID)
	if err != nil {
		return nil, mapPGError(err)
	}
	defer rows.Close()

	out := make([]domain.DeviceWithRuntime, 0)
	for rows.Next() {
		var d domain.Device
		var rtDeviceID *uuid.UUID
		var onlineState, opState *string
		var illType, headingDeg, batteryPct *int16
		var manualLock, rescueMode, hasLoad *bool
		var curSubMapID, curNodeID, curStationID *uuid.UUID
		var x, y, z *int
		var errCode *string
		var rawState []byte
		var lastHB, rtUpdated *time.Time

		if err := rows.Scan(
			&d.ID, &d.SiteID, &d.AreaID, &d.SN, &d.Name, &d.DeviceClass, &d.ControlMode, &d.ConnectType,
			&d.Vendor, &d.Model, &d.Transport, &d.Driver, &d.Endpoint, &d.Mode, &d.Capabilities,
			&d.MaxWeightKG, &d.Config, &d.IsEnabled, &d.CreatedAt, &d.UpdatedAt,
			&rtDeviceID, &onlineState, &opState, &illType, &manualLock, &rescueMode,
			&curSubMapID, &curNodeID, &curStationID,
			&x, &y, &z, &headingDeg, &batteryPct, &hasLoad, &errCode,
			&rawState, &lastHB, &rtUpdated,
		); err != nil {
			return nil, mapPGError(err)
		}

		item := domain.DeviceWithRuntime{Device: d}
		if rtDeviceID != nil {
			rt := &domain.DeviceRuntime{
				DeviceID:         *rtDeviceID,
				CurrentSubMapID:  curSubMapID,
				CurrentNodeID:    curNodeID,
				CurrentStationID: curStationID,
				ErrorCode:        errCode,
				RawState:         rawState,
			}
			if onlineState != nil {
				rt.OnlineState = *onlineState
			}
			if opState != nil {
				rt.OpState = *opState
			}
			if illType != nil {
				rt.OnlineIllType = *illType
			}
			if manualLock != nil {
				rt.ManualLock = *manualLock
			}
			if rescueMode != nil {
				rt.RescueMode = *rescueMode
			}
			if x != nil {
				rt.X = *x
			}
			if y != nil {
				rt.Y = *y
			}
			if z != nil {
				rt.Z = *z
			}
			if headingDeg != nil {
				rt.HeadingDeg = *headingDeg
			}
			if batteryPct != nil {
				rt.BatteryPct = *batteryPct
			}
			if hasLoad != nil {
				rt.HasLoad = *hasLoad
			}
			if lastHB != nil {
				rt.LastHeartbeatAt = *lastHB
			}
			if rtUpdated != nil {
				rt.UpdatedAt = *rtUpdated
			}
			item.Runtime = rt
		}
		out = append(out, item)
	}
	return out, mapPGError(rows.Err())
}

func (r *ExecutionRepository) UpsertDevice(ctx context.Context, d domain.Device) (domain.Device, error) {
	const q = `
		INSERT INTO wcs.devices (
			id, site_id, area_id, sn, name, device_class, control_mode, connect_type,
			vendor, model, transport, driver, endpoint, mode, capabilities, max_weight_kg, config, is_enabled
		) VALUES (
			$1, $2, $3, $4, $5, $6, $7, $8,
			$9, $10, $11, $12, $13, $14, $15, $16, $17, $18
		)
		ON CONFLICT (sn) DO UPDATE SET
			area_id       = EXCLUDED.area_id,
			name          = EXCLUDED.name,
			device_class  = EXCLUDED.device_class,
			control_mode  = EXCLUDED.control_mode,
			connect_type  = EXCLUDED.connect_type,
			vendor        = EXCLUDED.vendor,
			model         = EXCLUDED.model,
			transport     = EXCLUDED.transport,
			driver        = EXCLUDED.driver,
			endpoint      = EXCLUDED.endpoint,
			mode          = EXCLUDED.mode,
			capabilities  = EXCLUDED.capabilities,
			max_weight_kg = EXCLUDED.max_weight_kg,
			config        = EXCLUDED.config,
			is_enabled    = EXCLUDED.is_enabled,
			updated_at    = NOW()
        WHERE wcs.devices.site_id = EXCLUDED.site_id
		RETURNING
			id, site_id, area_id, sn, name, device_class, control_mode, connect_type,
			vendor, model, transport, driver, endpoint, mode, capabilities,
			max_weight_kg::double precision, config, is_enabled, created_at, updated_at
	`
	caps := d.Capabilities
	if caps == nil {
		caps = []string{}
	}
	var out domain.Device
	err := r.conn(ctx).QueryRow(ctx, q,
		d.ID, d.SiteID, d.AreaID, d.SN, d.Name, string(d.DeviceClass), d.ControlMode, d.ConnectType,
		d.Vendor, d.Model, d.Transport, d.Driver, d.Endpoint, d.Mode, caps, d.MaxWeightKG, jsonBytesOrEmpty(d.Config), d.IsEnabled,
	).Scan(
		&out.ID, &out.SiteID, &out.AreaID, &out.SN, &out.Name, &out.DeviceClass, &out.ControlMode, &out.ConnectType,
		&out.Vendor, &out.Model, &out.Transport, &out.Driver, &out.Endpoint, &out.Mode, &out.Capabilities,
		&out.MaxWeightKG, &out.Config, &out.IsEnabled, &out.CreatedAt, &out.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, fmt.Errorf("%w: SN belongs to another site", domain.ErrConflict)
	}
	return out, mapPGError(err)
}

func (r *ExecutionRepository) DeleteDevice(ctx context.Context, siteID, deviceID uuid.UUID) error {
	_, err := r.conn(ctx).Exec(ctx, `DELETE FROM wcs.devices WHERE id = $1 AND site_id = $2`, deviceID, siteID)
	return mapPGError(err)
}

func (r *ExecutionRepository) UpsertDeviceRuntime(ctx context.Context, rt domain.DeviceRuntime) error {
	const q = `
		INSERT INTO wcs.device_runtime (
			device_id, online_state, op_state, online_ill_type, manual_lock, rescue_mode,
			current_sub_map_id, current_node_id, current_station_id,
			x, y, z, heading_deg, battery_pct, has_load, error_code, raw_state, last_heartbeat_at, updated_at
		) VALUES (
			$1, $2, $3, $4, $5, $6,
			$7, $8, $9,
			$10, $11, $12, $13, $14, $15, $16, $17, NOW(), NOW()
		)
		ON CONFLICT (device_id) DO UPDATE SET
			online_state       = EXCLUDED.online_state,
			op_state           = EXCLUDED.op_state,
			online_ill_type    = EXCLUDED.online_ill_type,
			manual_lock        = EXCLUDED.manual_lock,
			rescue_mode        = EXCLUDED.rescue_mode,
			current_sub_map_id = EXCLUDED.current_sub_map_id,
			current_node_id    = EXCLUDED.current_node_id,
			current_station_id = EXCLUDED.current_station_id,
			x                  = EXCLUDED.x,
			y                  = EXCLUDED.y,
			z                  = EXCLUDED.z,
			heading_deg        = EXCLUDED.heading_deg,
			battery_pct        = EXCLUDED.battery_pct,
			has_load           = EXCLUDED.has_load,
			error_code         = EXCLUDED.error_code,
			raw_state          = EXCLUDED.raw_state,
			last_heartbeat_at  = NOW(),
			updated_at         = NOW()
	`
	_, err := r.conn(ctx).Exec(ctx, q,
		rt.DeviceID, rt.OnlineState, rt.OpState, rt.OnlineIllType, rt.ManualLock, rt.RescueMode,
		rt.CurrentSubMapID, rt.CurrentNodeID, rt.CurrentStationID,
		rt.X, rt.Y, rt.Z, rt.HeadingDeg, rt.BatteryPct, rt.HasLoad, rt.ErrorCode, jsonBytesOrEmpty(rt.RawState),
	)
	return mapPGError(err)
}

// =============================================================================
// LOAD UNIT RUNTIME
// =============================================================================

func (r *ExecutionRepository) ListLoadUnitsBySite(ctx context.Context, siteID uuid.UUID) ([]domain.LoadUnitRuntime, error) {
	const q = `
		SELECT site_id, load_unit_code, load_unit_type, holder_type, physical_slot_ref,
		       external_location_id, location_code, device_id, station_id, active_job_id,
		       attributes, updated_at
		FROM wcs.load_unit_runtime
		WHERE site_id = $1
		ORDER BY updated_at DESC
	`
	rows, err := r.conn(ctx).Query(ctx, q, siteID)
	if err != nil {
		return nil, mapPGError(err)
	}
	defer rows.Close()

	out := make([]domain.LoadUnitRuntime, 0)
	for rows.Next() {
		var lu domain.LoadUnitRuntime
		if err := rows.Scan(
			&lu.SiteID, &lu.LoadUnitCode, &lu.LoadUnitType, &lu.HolderType, &lu.PhysicalSlotRef,
			&lu.ExternalLocationID, &lu.LocationCode, &lu.DeviceID, &lu.StationID, &lu.ActiveJobID,
			&lu.Attributes, &lu.UpdatedAt,
		); err != nil {
			return nil, mapPGError(err)
		}
		out = append(out, lu)
	}
	return out, mapPGError(rows.Err())
}

func (r *ExecutionRepository) UpsertLoadUnitRuntime(ctx context.Context, lu domain.LoadUnitRuntime) error {
	const q = `
		INSERT INTO wcs.load_unit_runtime (
			site_id, load_unit_code, load_unit_type, holder_type, physical_slot_ref,
			external_location_id, location_code, device_id, station_id, active_job_id,
			attributes, updated_at
		) VALUES (
			$1, $2, $3, $4, $5,
			$6, $7, $8, $9, $10,
			$11, NOW()
		)
		ON CONFLICT (site_id, load_unit_code) DO UPDATE SET
			load_unit_type       = EXCLUDED.load_unit_type,
			holder_type          = EXCLUDED.holder_type,
			physical_slot_ref    = EXCLUDED.physical_slot_ref,
			external_location_id = EXCLUDED.external_location_id,
			location_code        = EXCLUDED.location_code,
			device_id            = EXCLUDED.device_id,
			station_id           = EXCLUDED.station_id,
			active_job_id        = EXCLUDED.active_job_id,
			attributes           = EXCLUDED.attributes,
			updated_at           = NOW()
	`
	_, err := r.conn(ctx).Exec(ctx, q,
		lu.SiteID, lu.LoadUnitCode, lu.LoadUnitType, lu.HolderType, lu.PhysicalSlotRef,
		lu.ExternalLocationID, lu.LocationCode, lu.DeviceID, lu.StationID, lu.ActiveJobID,
		jsonBytesOrEmpty(lu.Attributes),
	)
	return mapPGError(err)
}

// =============================================================================
// EXECUTION JOBS & MOVEMENTS
// =============================================================================

func (r *ExecutionRepository) CreateExecutionJob(ctx context.Context, job domain.ExecutionJob) (domain.ExecutionJob, error) {
	const q = `
		INSERT INTO wcs.execution_jobs (
			id, site_id, contract_version, external_job_id, external_execution_id, execution_attempt,
			environment, planning_mode, operation_type, map_version_id, last_sequence, plan_hash,
			load_unit_code, load_unit_type, load_attributes, external_payload,
			from_location_ref, to_location_ref, workflow_code, workflow_version, priority, status
		) VALUES (
			$1, $2, $3, $4, $5, $6,
			$7, $8, $9, $10, $11, $12,
			$13, $14, $15, $16,
			$17, $18, $19, $20, $21, $22
		)
		RETURNING
			id, site_id, contract_version, external_job_id, external_execution_id, execution_attempt,
			environment, planning_mode, operation_type, map_version_id, last_sequence, plan_hash,
			load_unit_code, load_unit_type, load_attributes, external_payload,
			from_location_ref, to_location_ref, workflow_code, workflow_version, priority, status,
			error_code, error_message, created_at, updated_at, finished_at
	`
	var out domain.ExecutionJob
	err := r.conn(ctx).QueryRow(ctx, q,
		job.ID, job.SiteID, job.ContractVersion, job.ExternalJobID, job.ExternalExecutionID, job.ExecutionAttempt,
		job.Environment, job.PlanningMode, job.OperationType, job.MapVersionID, job.LastSequence, job.PlanHash,
		job.LoadUnitCode, job.LoadUnitType, jsonBytesOrEmpty(job.LoadAttributes), jsonBytesOrEmpty(job.ExternalPayload),
		job.FromLocationRef, job.ToLocationRef, job.WorkflowCode, job.WorkflowVersion, job.Priority, string(job.Status),
	).Scan(
		&out.ID, &out.SiteID, &out.ContractVersion, &out.ExternalJobID, &out.ExternalExecutionID, &out.ExecutionAttempt,
		&out.Environment, &out.PlanningMode, &out.OperationType, &out.MapVersionID, &out.LastSequence, &out.PlanHash,
		&out.LoadUnitCode, &out.LoadUnitType, &out.LoadAttributes, &out.ExternalPayload,
		&out.FromLocationRef, &out.ToLocationRef, &out.WorkflowCode, &out.WorkflowVersion, &out.Priority, &out.Status,
		&out.ErrorCode, &out.ErrorMessage, &out.CreatedAt, &out.UpdatedAt, &out.FinishedAt,
	)
	return out, mapPGError(err)
}

func scanExecutionJob(row pgx.Row) (domain.ExecutionJob, error) {
	var out domain.ExecutionJob
	err := row.Scan(
		&out.ID, &out.SiteID, &out.ContractVersion, &out.ExternalJobID, &out.ExternalExecutionID, &out.ExecutionAttempt,
		&out.Environment, &out.PlanningMode, &out.OperationType, &out.MapVersionID, &out.LastSequence, &out.PlanHash,
		&out.LoadUnitCode, &out.LoadUnitType, &out.LoadAttributes, &out.ExternalPayload,
		&out.FromLocationRef, &out.ToLocationRef, &out.WorkflowCode, &out.WorkflowVersion, &out.Priority, &out.Status,
		&out.ErrorCode, &out.ErrorMessage, &out.CreatedAt, &out.UpdatedAt, &out.FinishedAt,
	)
	return out, mapPGError(err)
}

const selectJobCols = `
	id, site_id, contract_version, external_job_id, external_execution_id, execution_attempt,
	environment, planning_mode, operation_type, map_version_id, last_sequence, plan_hash,
	load_unit_code, load_unit_type, load_attributes, external_payload,
	from_location_ref, to_location_ref, workflow_code, workflow_version, priority, status,
	error_code, error_message, created_at, updated_at, finished_at
`

func (r *ExecutionRepository) GetExecutionJobByID(ctx context.Context, id uuid.UUID) (domain.ExecutionJob, error) {
	return scanExecutionJob(r.conn(ctx).QueryRow(ctx, `SELECT `+selectJobCols+` FROM wcs.execution_jobs WHERE id = $1`, id))
}

func (r *ExecutionRepository) GetExecutionJobByExternalID(ctx context.Context, externalExecID string) (domain.ExecutionJob, error) {
	return scanExecutionJob(r.conn(ctx).QueryRow(ctx, `SELECT `+selectJobCols+` FROM wcs.execution_jobs WHERE external_execution_id = $1`, externalExecID))
}

func (r *ExecutionRepository) ListExecutionJobsBySite(ctx context.Context, siteID uuid.UUID, limit int) ([]domain.ExecutionJob, error) {
	if limit <= 0 {
		limit = 50
	}
	rows, err := r.conn(ctx).Query(ctx, `SELECT `+selectJobCols+` FROM wcs.execution_jobs WHERE site_id = $1 ORDER BY created_at DESC LIMIT $2`, siteID, limit)
	if err != nil {
		return nil, mapPGError(err)
	}
	defer rows.Close()

	out := make([]domain.ExecutionJob, 0)
	for rows.Next() {
		var job domain.ExecutionJob
		if err := rows.Scan(
			&job.ID, &job.SiteID, &job.ContractVersion, &job.ExternalJobID, &job.ExternalExecutionID, &job.ExecutionAttempt,
			&job.Environment, &job.PlanningMode, &job.OperationType, &job.MapVersionID, &job.LastSequence, &job.PlanHash,
			&job.LoadUnitCode, &job.LoadUnitType, &job.LoadAttributes, &job.ExternalPayload,
			&job.FromLocationRef, &job.ToLocationRef, &job.WorkflowCode, &job.WorkflowVersion, &job.Priority, &job.Status,
			&job.ErrorCode, &job.ErrorMessage, &job.CreatedAt, &job.UpdatedAt, &job.FinishedAt,
		); err != nil {
			return nil, mapPGError(err)
		}
		out = append(out, job)
	}
	return out, mapPGError(rows.Err())
}

func (r *ExecutionRepository) ListExecutionJobsByStatuses(ctx context.Context, statuses []domain.ExecutionStatus, limit int) ([]domain.ExecutionJob, error) {
	if len(statuses) == 0 {
		return []domain.ExecutionJob{}, nil
	}
	if limit <= 0 {
		limit = 100
	}
	rawStatuses := make([]string, len(statuses))
	for i, s := range statuses {
		rawStatuses[i] = string(s)
	}
	rows, err := r.conn(ctx).Query(ctx,
		`SELECT `+selectJobCols+` FROM wcs.execution_jobs WHERE status = ANY($1) ORDER BY created_at ASC LIMIT $2`,
		rawStatuses, limit,
	)
	if err != nil {
		return nil, mapPGError(err)
	}
	defer rows.Close()

	out := make([]domain.ExecutionJob, 0)
	for rows.Next() {
		var job domain.ExecutionJob
		if err := rows.Scan(
			&job.ID, &job.SiteID, &job.ContractVersion, &job.ExternalJobID, &job.ExternalExecutionID, &job.ExecutionAttempt,
			&job.Environment, &job.PlanningMode, &job.OperationType, &job.MapVersionID, &job.LastSequence, &job.PlanHash,
			&job.LoadUnitCode, &job.LoadUnitType, &job.LoadAttributes, &job.ExternalPayload,
			&job.FromLocationRef, &job.ToLocationRef, &job.WorkflowCode, &job.WorkflowVersion, &job.Priority, &job.Status,
			&job.ErrorCode, &job.ErrorMessage, &job.CreatedAt, &job.UpdatedAt, &job.FinishedAt,
		); err != nil {
			return nil, mapPGError(err)
		}
		out = append(out, job)
	}
	return out, mapPGError(rows.Err())
}

func (r *ExecutionRepository) UpdateExecutionJobStatus(ctx context.Context, id uuid.UUID, status domain.ExecutionStatus, errCode, errMsg *string, finished bool) error {
	if finished {
		_, err := r.conn(ctx).Exec(ctx,
			`UPDATE wcs.execution_jobs SET status = $2, error_code = $3, error_message = $4, updated_at = NOW(), finished_at = NOW() WHERE id = $1`,
			id, string(status), errCode, errMsg,
		)
		return mapPGError(err)
	}
	_, err := r.conn(ctx).Exec(ctx,
		`UPDATE wcs.execution_jobs SET status = $2, error_code = $3, error_message = $4, updated_at = NOW() WHERE id = $1`,
		id, string(status), errCode, errMsg,
	)
	return mapPGError(err)
}

func (r *ExecutionRepository) IncrementJobSequence(ctx context.Context, id uuid.UUID) (int64, error) {
	var seq int64
	err := r.conn(ctx).QueryRow(ctx,
		`UPDATE wcs.execution_jobs SET last_sequence = last_sequence + 1, updated_at = NOW() WHERE id = $1 RETURNING last_sequence`,
		id,
	).Scan(&seq)
	return seq, mapPGError(err)
}

func (r *ExecutionRepository) InsertExecutionMovement(ctx context.Context, m domain.ExecutionMovement) (domain.ExecutionMovement, error) {
	const q = `
		INSERT INTO wcs.execution_movements (
			id, job_id, external_movement_id, movement_no, movement_type, load_unit_code,
			from_binding_id, to_binding_id, assigned_device_id, status
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		RETURNING id, job_id, external_movement_id, movement_no, movement_type, load_unit_code,
		          from_binding_id, to_binding_id, assigned_device_id, status, picked_at, placed_at
	`
	var out domain.ExecutionMovement
	err := r.conn(ctx).QueryRow(ctx, q,
		m.ID, m.JobID, m.ExternalMovementID, m.MovementNo, m.MovementType, m.LoadUnitCode,
		m.FromBindingID, m.ToBindingID, m.AssignedDeviceID, m.Status,
	).Scan(
		&out.ID, &out.JobID, &out.ExternalMovementID, &out.MovementNo, &out.MovementType, &out.LoadUnitCode,
		&out.FromBindingID, &out.ToBindingID, &out.AssignedDeviceID, &out.Status, &out.PickedAt, &out.PlacedAt,
	)
	return out, mapPGError(err)
}

func (r *ExecutionRepository) ListMovementsByJob(ctx context.Context, jobID uuid.UUID) ([]domain.ExecutionMovement, error) {
	const q = `
		SELECT id, job_id, external_movement_id, movement_no, movement_type, load_unit_code,
		       from_binding_id, to_binding_id, assigned_device_id, status, picked_at, placed_at
		FROM wcs.execution_movements
		WHERE job_id = $1
		ORDER BY movement_no ASC
	`
	rows, err := r.conn(ctx).Query(ctx, q, jobID)
	if err != nil {
		return nil, mapPGError(err)
	}
	defer rows.Close()

	out := make([]domain.ExecutionMovement, 0)
	for rows.Next() {
		var m domain.ExecutionMovement
		if err := rows.Scan(
			&m.ID, &m.JobID, &m.ExternalMovementID, &m.MovementNo, &m.MovementType, &m.LoadUnitCode,
			&m.FromBindingID, &m.ToBindingID, &m.AssignedDeviceID, &m.Status, &m.PickedAt, &m.PlacedAt,
		); err != nil {
			return nil, mapPGError(err)
		}
		out = append(out, m)
	}
	return out, mapPGError(rows.Err())
}

func (r *ExecutionRepository) UpdateMovementStatus(ctx context.Context, id uuid.UUID, status string, assignedDeviceID *uuid.UUID, markPicked, markPlaced bool) error {
	const q = `
		UPDATE wcs.execution_movements
		SET status = $2,
		    assigned_device_id = COALESCE($3, assigned_device_id),
		    picked_at = CASE WHEN $4 THEN NOW() ELSE picked_at END,
		    placed_at = CASE WHEN $5 THEN NOW() ELSE placed_at END
		WHERE id = $1
	`
	_, err := r.conn(ctx).Exec(ctx, q, id, status, assignedDeviceID, markPicked, markPlaced)
	return mapPGError(err)
}

func (r *ExecutionRepository) TransitionMovementStatus(ctx context.Context, id uuid.UUID, fromStatus, toStatus string, assignedDeviceID *uuid.UUID, markPicked, markPlaced bool) (bool, error) {
	const q = `
		UPDATE wcs.execution_movements
		SET status = $3,
		    assigned_device_id = COALESCE($4, assigned_device_id),
		    picked_at = CASE WHEN $5 THEN NOW() ELSE picked_at END,
		    placed_at = CASE WHEN $6 THEN NOW() ELSE placed_at END
		WHERE id = $1 AND status = $2
	`
	tag, err := r.conn(ctx).Exec(ctx, q, id, fromStatus, toStatus, assignedDeviceID, markPicked, markPlaced)
	if err != nil {
		return false, mapPGError(err)
	}
	return tag.RowsAffected() == 1, nil
}

// =============================================================================
// HARDWARE COMMANDS
// =============================================================================

func (r *ExecutionRepository) InsertCommand(ctx context.Context, cmd domain.Command) (domain.Command, error) {
	const q = `
		INSERT INTO wcs.commands (
			id, site_id, job_id, movement_id, device_id, idempotency_key,
			action_type, target_slot_ref, target_address, timeout_ms, retry_count, status, response_payload
		) VALUES (
			$1, $2, $3, $4, $5, $6,
			$7, $8, $9, $10, $11, $12, $13
		)
		RETURNING
			id, site_id, job_id, movement_id, device_id, idempotency_key,
			action_type, target_slot_ref, target_address, timeout_ms, retry_count, status,
			error_code, error_message, response_payload, sent_at, acked_at, finished_at
	`
	var out domain.Command
	err := r.conn(ctx).QueryRow(ctx, q,
		cmd.ID, cmd.SiteID, cmd.JobID, cmd.MovementID, cmd.DeviceID, cmd.IdempotencyKey,
		cmd.ActionType, cmd.TargetSlotRef, jsonBytesOrEmpty(cmd.TargetAddress), cmd.TimeoutMS, cmd.RetryCount,
		string(cmd.Status), jsonBytesOrEmpty(cmd.ResponsePayload),
	).Scan(
		&out.ID, &out.SiteID, &out.JobID, &out.MovementID, &out.DeviceID, &out.IdempotencyKey,
		&out.ActionType, &out.TargetSlotRef, &out.TargetAddress, &out.TimeoutMS, &out.RetryCount, &out.Status,
		&out.ErrorCode, &out.ErrorMessage, &out.ResponsePayload, &out.SentAt, &out.AckedAt, &out.FinishedAt,
	)
	return out, mapPGError(err)
}

func (r *ExecutionRepository) UpdateCommandStatus(ctx context.Context, id uuid.UUID, status domain.CommandStatus, errCode, errMsg *string, respPayload []byte, markAcked, markFinished bool) error {
	const q = `
		UPDATE wcs.commands
		SET status = $2,
		    error_code = COALESCE($3, error_code),
		    error_message = COALESCE($4, error_message),
		    response_payload = COALESCE($5::jsonb, response_payload),
		    acked_at = CASE WHEN $6 THEN NOW() ELSE acked_at END,
		    finished_at = CASE WHEN $7 THEN NOW() ELSE finished_at END
		WHERE id = $1
	`
	var respArg any
	if len(respPayload) > 0 {
		respArg = respPayload
	}
	_, err := r.conn(ctx).Exec(ctx, q, id, string(status), errCode, errMsg, respArg, markAcked, markFinished)
	return mapPGError(err)
}

func (r *ExecutionRepository) ListCommandsByJob(ctx context.Context, jobID uuid.UUID) ([]domain.Command, error) {
	const q = `
		SELECT
			id, site_id, job_id, movement_id, device_id, idempotency_key,
			action_type, target_slot_ref, target_address, timeout_ms, retry_count, status,
			error_code, error_message, response_payload, sent_at, acked_at, finished_at
		FROM wcs.commands
		WHERE job_id = $1
		ORDER BY sent_at ASC
	`
	rows, err := r.conn(ctx).Query(ctx, q, jobID)
	if err != nil {
		return nil, mapPGError(err)
	}
	defer rows.Close()

	out := make([]domain.Command, 0)
	for rows.Next() {
		var c domain.Command
		if err := rows.Scan(
			&c.ID, &c.SiteID, &c.JobID, &c.MovementID, &c.DeviceID, &c.IdempotencyKey,
			&c.ActionType, &c.TargetSlotRef, &c.TargetAddress, &c.TimeoutMS, &c.RetryCount, &c.Status,
			&c.ErrorCode, &c.ErrorMessage, &c.ResponsePayload, &c.SentAt, &c.AckedAt, &c.FinishedAt,
		); err != nil {
			return nil, mapPGError(err)
		}
		out = append(out, c)
	}
	return out, mapPGError(rows.Err())
}

// =============================================================================
// OUTBOX EVENTS
// =============================================================================

func (r *ExecutionRepository) InsertOutboxEvent(ctx context.Context, evt domain.OutboxEvent) error {
	const q = `
		INSERT INTO wcs.wcs_outbox (id, site_id, job_id, execution_id, sequence, event_type, envelope, published)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
	`
	_, err := r.conn(ctx).Exec(ctx, q,
		evt.ID, evt.SiteID, evt.JobID, evt.ExecutionID, evt.Sequence, evt.EventType, jsonBytesOrEmpty(evt.Envelope), evt.Published,
	)
	return mapPGError(err)
}

func (r *ExecutionRepository) ListOutboxEventsByExecution(ctx context.Context, externalExecID string, afterSequence int64) ([]domain.OutboxEvent, error) {
	const q = `
		SELECT id, site_id, job_id, execution_id, sequence, event_type, envelope, published, created_at
		FROM wcs.wcs_outbox
		WHERE execution_id = $1 AND sequence > $2
		ORDER BY sequence ASC
	`
	rows, err := r.conn(ctx).Query(ctx, q, externalExecID, afterSequence)
	if err != nil {
		return nil, mapPGError(err)
	}
	defer rows.Close()

	out := make([]domain.OutboxEvent, 0)
	for rows.Next() {
		var e domain.OutboxEvent
		if err := rows.Scan(
			&e.ID, &e.SiteID, &e.JobID, &e.ExecutionID, &e.Sequence, &e.EventType, &e.Envelope, &e.Published, &e.CreatedAt,
		); err != nil {
			return nil, mapPGError(err)
		}
		out = append(out, e)
	}
	return out, mapPGError(rows.Err())
}

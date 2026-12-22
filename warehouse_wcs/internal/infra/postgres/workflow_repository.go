package postgres

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"warehouse_wcs/internal/domain"
)

type WorkflowRepository struct {
	pool *pgxpool.Pool
}

func NewWorkflowRepository(pool *pgxpool.Pool) *WorkflowRepository {
	return &WorkflowRepository{pool: pool}
}

func (r *WorkflowRepository) conn(ctx context.Context) pgQuerier {
	if tx, ok := txFromContext(ctx); ok {
		return tx
	}
	return r.pool
}

func (r *WorkflowRepository) ListWorkflowsBySite(ctx context.Context, siteID uuid.UUID) ([]domain.WorkflowWithSteps, error) {
	q := r.conn(ctx)
	rows, err := q.Query(ctx, `
		SELECT id, site_id, code, version, name, description, operation_type, is_active, created_at, updated_at
		FROM wcs.workflow_definitions
		WHERE site_id = $1
		ORDER BY code ASC, version DESC
	`, siteID)
	if err != nil {
		return nil, fmt.Errorf("list workflows: %w", err)
	}
	defer rows.Close()

	var defs []domain.WorkflowDefinition
	for rows.Next() {
		var d domain.WorkflowDefinition
		if err := rows.Scan(
			&d.ID, &d.SiteID, &d.Code, &d.Version, &d.Name, &d.Description,
			&d.OperationType, &d.IsActive, &d.CreatedAt, &d.UpdatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan workflow: %w", err)
		}
		defs = append(defs, d)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	out := make([]domain.WorkflowWithSteps, 0, len(defs))
	for _, d := range defs {
		steps, err := r.listStepsByWorkflow(ctx, d.ID)
		if err != nil {
			return nil, err
		}
		out = append(out, domain.WorkflowWithSteps{
			Workflow: d,
			Steps:    steps,
		})
	}
	return out, nil
}

func (r *WorkflowRepository) GetWorkflowByCode(ctx context.Context, siteID uuid.UUID, code string) (domain.WorkflowWithSteps, error) {
	q := r.conn(ctx)
	var d domain.WorkflowDefinition
	err := q.QueryRow(ctx, `
		SELECT id, site_id, code, version, name, description, operation_type, is_active, created_at, updated_at
		FROM wcs.workflow_definitions
		WHERE site_id = $1 AND code = $2 AND is_active = TRUE
		ORDER BY updated_at DESC
		LIMIT 1
	`, siteID, code).Scan(
		&d.ID, &d.SiteID, &d.Code, &d.Version, &d.Name, &d.Description,
		&d.OperationType, &d.IsActive, &d.CreatedAt, &d.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.WorkflowWithSteps{}, domain.ErrNotFound
	}
	if err != nil {
		return domain.WorkflowWithSteps{}, fmt.Errorf("get workflow by code: %w", err)
	}
	steps, err := r.listStepsByWorkflow(ctx, d.ID)
	if err != nil {
		return domain.WorkflowWithSteps{}, err
	}
	return domain.WorkflowWithSteps{Workflow: d, Steps: steps}, nil
}

func (r *WorkflowRepository) listStepsByWorkflow(ctx context.Context, workflowID uuid.UUID) ([]domain.WorkflowStep, error) {
	q := r.conn(ctx)
	rows, err := q.Query(ctx, `
		SELECT id, workflow_id, step_no, step_code, name, action_type, device_class,
		       target_source, timeout_ms, retry_max, on_fail, params
		FROM wcs.workflow_steps
		WHERE workflow_id = $1
		ORDER BY step_no ASC
	`, workflowID)
	if err != nil {
		return nil, fmt.Errorf("list workflow steps: %w", err)
	}
	defer rows.Close()

	steps := make([]domain.WorkflowStep, 0)
	for rows.Next() {
		var s domain.WorkflowStep
		if err := rows.Scan(
			&s.ID, &s.WorkflowID, &s.StepNo, &s.StepCode, &s.Name, &s.ActionType,
			&s.DeviceClass, &s.TargetSource, &s.TimeoutMS, &s.RetryMax, &s.OnFail, &s.Params,
		); err != nil {
			return nil, fmt.Errorf("scan workflow step: %w", err)
		}
		steps = append(steps, s)
	}
	return steps, rows.Err()
}

func (r *WorkflowRepository) UpsertWorkflowWithSteps(ctx context.Context, wf domain.WorkflowDefinition, steps []domain.WorkflowStep) (domain.WorkflowWithSteps, error) {
	q := r.conn(ctx)
	if wf.ID == uuid.Nil {
		wf.ID = uuid.New()
	}
	if wf.Version == "" {
		wf.Version = "v1"
	}
	if wf.OperationType == "" {
		wf.OperationType = "ANY"
	}

	var saved domain.WorkflowDefinition
	err := q.QueryRow(ctx, `
		INSERT INTO wcs.workflow_definitions (
			id, site_id, code, version, name, description, operation_type, is_active, updated_at
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
		ON CONFLICT (site_id, code, version) DO UPDATE SET
			name = EXCLUDED.name,
			description = EXCLUDED.description,
			operation_type = EXCLUDED.operation_type,
			is_active = EXCLUDED.is_active,
			updated_at = NOW()
		RETURNING id, site_id, code, version, name, description, operation_type, is_active, created_at, updated_at
	`,
		wf.ID, wf.SiteID, wf.Code, wf.Version, wf.Name, wf.Description, wf.OperationType, wf.IsActive,
	).Scan(
		&saved.ID, &saved.SiteID, &saved.Code, &saved.Version, &saved.Name,
		&saved.Description, &saved.OperationType, &saved.IsActive, &saved.CreatedAt, &saved.UpdatedAt,
	)
	if err != nil {
		return domain.WorkflowWithSteps{}, fmt.Errorf("upsert workflow: %w", err)
	}

	if _, err := q.Exec(ctx, `DELETE FROM wcs.workflow_steps WHERE workflow_id = $1`, saved.ID); err != nil {
		return domain.WorkflowWithSteps{}, fmt.Errorf("clear workflow steps: %w", err)
	}

	savedSteps := make([]domain.WorkflowStep, 0, len(steps))
	for i, s := range steps {
		if s.ID == uuid.Nil {
			s.ID = uuid.New()
		}
		s.WorkflowID = saved.ID
		if s.StepNo <= 0 {
			s.StepNo = i + 1
		}
		if s.DeviceClass == "" {
			s.DeviceClass = "AUTO"
		}
		if s.TargetSource == "" {
			s.TargetSource = "FROM"
		}
		if s.TimeoutMS <= 0 {
			s.TimeoutMS = 30000
		}
		if s.OnFail == "" {
			s.OnFail = domain.OnFailFail
		}
		params := s.Params
		if len(params) == 0 {
			params = []byte("{}")
		}
		_, err := q.Exec(ctx, `
			INSERT INTO wcs.workflow_steps (
				id, workflow_id, step_no, step_code, name, action_type, device_class,
				target_source, timeout_ms, retry_max, on_fail, params
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
		`,
			s.ID, saved.ID, s.StepNo, s.StepCode, s.Name, string(s.ActionType), s.DeviceClass,
			s.TargetSource, s.TimeoutMS, s.RetryMax, string(s.OnFail), params,
		)
		if err != nil {
			return domain.WorkflowWithSteps{}, fmt.Errorf("insert workflow step %d: %w", s.StepNo, err)
		}
		s.Params = params
		savedSteps = append(savedSteps, s)
	}

	return domain.WorkflowWithSteps{Workflow: saved, Steps: savedSteps}, nil
}

func (r *WorkflowRepository) DeleteWorkflow(ctx context.Context, siteID, workflowID uuid.UUID) error {
	q := r.conn(ctx)
	tag, err := q.Exec(ctx, `DELETE FROM wcs.workflow_definitions WHERE site_id = $1 AND id = $2`, siteID, workflowID)
	if err != nil {
		return fmt.Errorf("delete workflow: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return domain.ErrNotFound
	}
	return nil
}

func (r *WorkflowRepository) CreateExecutionSteps(ctx context.Context, steps []domain.ExecutionStep) ([]domain.ExecutionStep, error) {
	q := r.conn(ctx)
	out := make([]domain.ExecutionStep, 0, len(steps))
	for _, s := range steps {
		if s.ID == uuid.Nil {
			s.ID = uuid.New()
		}
		if s.Status == "" {
			s.Status = domain.StepStatusPending
		}
		if s.MaxAttempts <= 0 {
			s.MaxAttempts = 1
		}
		var saved domain.ExecutionStep
		err := q.QueryRow(ctx, `
			INSERT INTO wcs.execution_steps (
				id, job_id, movement_id, workflow_id, step_no, step_code, name, action_type,
				device_id, command_id, status, attempt, max_attempts, error_message, started_at, finished_at
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
			RETURNING id, job_id, movement_id, workflow_id, step_no, step_code, name, action_type,
			          device_id, command_id, status, attempt, max_attempts, error_message, started_at, finished_at, created_at
		`,
			s.ID, s.JobID, s.MovementID, s.WorkflowID, s.StepNo, s.StepCode, s.Name, string(s.ActionType),
			s.DeviceID, s.CommandID, string(s.Status), s.Attempt, s.MaxAttempts, s.ErrorMessage, s.StartedAt, s.FinishedAt,
		).Scan(
			&saved.ID, &saved.JobID, &saved.MovementID, &saved.WorkflowID, &saved.StepNo, &saved.StepCode,
			&saved.Name, &saved.ActionType, &saved.DeviceID, &saved.CommandID, &saved.Status,
			&saved.Attempt, &saved.MaxAttempts, &saved.ErrorMessage, &saved.StartedAt, &saved.FinishedAt, &saved.CreatedAt,
		)
		if err != nil {
			return nil, fmt.Errorf("create execution step: %w", err)
		}
		out = append(out, saved)
	}
	return out, nil
}

func (r *WorkflowRepository) ListExecutionStepsByJob(ctx context.Context, jobID uuid.UUID) ([]domain.ExecutionStep, error) {
	q := r.conn(ctx)
	rows, err := q.Query(ctx, `
		SELECT id, job_id, movement_id, workflow_id, step_no, step_code, name, action_type,
		       device_id, command_id, status, attempt, max_attempts, error_message, started_at, finished_at, created_at
		FROM wcs.execution_steps
		WHERE job_id = $1
		ORDER BY created_at ASC, step_no ASC
	`, jobID)
	if err != nil {
		return nil, fmt.Errorf("list execution steps: %w", err)
	}
	defer rows.Close()

	out := make([]domain.ExecutionStep, 0)
	for rows.Next() {
		var s domain.ExecutionStep
		if err := rows.Scan(
			&s.ID, &s.JobID, &s.MovementID, &s.WorkflowID, &s.StepNo, &s.StepCode,
			&s.Name, &s.ActionType, &s.DeviceID, &s.CommandID, &s.Status,
			&s.Attempt, &s.MaxAttempts, &s.ErrorMessage, &s.StartedAt, &s.FinishedAt, &s.CreatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan execution step: %w", err)
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func (r *WorkflowRepository) GetExecutionStepByID(ctx context.Context, stepID uuid.UUID) (domain.ExecutionStep, error) {
	q := r.conn(ctx)
	var s domain.ExecutionStep
	err := q.QueryRow(ctx, `
		SELECT id, job_id, movement_id, workflow_id, step_no, step_code, name, action_type,
		       device_id, command_id, status, attempt, max_attempts, error_message, started_at, finished_at, created_at
		FROM wcs.execution_steps
		WHERE id = $1
	`, stepID).Scan(
		&s.ID, &s.JobID, &s.MovementID, &s.WorkflowID, &s.StepNo, &s.StepCode,
		&s.Name, &s.ActionType, &s.DeviceID, &s.CommandID, &s.Status,
		&s.Attempt, &s.MaxAttempts, &s.ErrorMessage, &s.StartedAt, &s.FinishedAt, &s.CreatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.ExecutionStep{}, domain.ErrNotFound
	}
	if err != nil {
		return domain.ExecutionStep{}, fmt.Errorf("get execution step: %w", err)
	}
	return s, nil
}

func (r *WorkflowRepository) UpdateExecutionStep(ctx context.Context, s domain.ExecutionStep) error {
	q := r.conn(ctx)
	_, err := q.Exec(ctx, `
		UPDATE wcs.execution_steps
		SET device_id = $2,
		    command_id = $3,
		    status = $4,
		    attempt = $5,
		    error_message = $6,
		    started_at = $7,
		    finished_at = $8
		WHERE id = $1
	`,
		s.ID, s.DeviceID, s.CommandID, string(s.Status), s.Attempt,
		s.ErrorMessage, s.StartedAt, s.FinishedAt,
	)
	if err != nil {
		return fmt.Errorf("update execution step: %w", err)
	}
	return nil
}

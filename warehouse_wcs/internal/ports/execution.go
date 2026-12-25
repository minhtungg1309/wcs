package ports

import (
	"context"

	"github.com/google/uuid"

	"warehouse_wcs/internal/domain"
)

type DeviceRepository interface {
	// Devices & Runtime
	ListDevicesBySite(ctx context.Context, siteID uuid.UUID) ([]domain.DeviceWithRuntime, error)
	UpsertDevice(ctx context.Context, d domain.Device) (domain.Device, error)
	DeleteDevice(ctx context.Context, siteID, deviceID uuid.UUID) error
	UpsertDeviceRuntime(ctx context.Context, rt domain.DeviceRuntime) error
}

type ExecutionRepository interface {
	DeviceRepository

	// Load Unit Runtime
	ListLoadUnitsBySite(ctx context.Context, siteID uuid.UUID) ([]domain.LoadUnitRuntime, error)
	UpsertLoadUnitRuntime(ctx context.Context, lu domain.LoadUnitRuntime) error

	// Execution Jobs & Movements
	CreateExecutionJob(ctx context.Context, job domain.ExecutionJob) (domain.ExecutionJob, error)
	GetExecutionJobByID(ctx context.Context, id uuid.UUID) (domain.ExecutionJob, error)
	GetExecutionJobByExternalID(ctx context.Context, externalExecID string) (domain.ExecutionJob, error)
	ListExecutionJobsBySite(ctx context.Context, siteID uuid.UUID, limit int) ([]domain.ExecutionJob, error)
	ListExecutionJobsByStatuses(ctx context.Context, statuses []domain.ExecutionStatus, limit int) ([]domain.ExecutionJob, error)
	UpdateExecutionJobStatus(ctx context.Context, id uuid.UUID, status domain.ExecutionStatus, errCode, errMsg *string, finished bool) error
	IncrementJobSequence(ctx context.Context, id uuid.UUID) (int64, error)

	InsertExecutionMovement(ctx context.Context, m domain.ExecutionMovement) (domain.ExecutionMovement, error)
	ListMovementsByJob(ctx context.Context, jobID uuid.UUID) ([]domain.ExecutionMovement, error)
	UpdateMovementStatus(ctx context.Context, id uuid.UUID, status string, assignedDeviceID *uuid.UUID, markPicked, markPlaced bool) error
	TransitionMovementStatus(ctx context.Context, id uuid.UUID, fromStatus, toStatus string, assignedDeviceID *uuid.UUID, markPicked, markPlaced bool) (bool, error)

	// Hardware Commands
	InsertCommand(ctx context.Context, cmd domain.Command) (domain.Command, error)
	UpdateCommandStatus(ctx context.Context, id uuid.UUID, status domain.CommandStatus, errCode, errMsg *string, respPayload []byte, markAcked, markFinished bool) error
	ListCommandsByJob(ctx context.Context, jobID uuid.UUID) ([]domain.Command, error)

	// Outbox Events
	InsertOutboxEvent(ctx context.Context, evt domain.OutboxEvent) error
	ListOutboxEventsByExecution(ctx context.Context, externalExecID string, afterSequence int64) ([]domain.OutboxEvent, error)
}

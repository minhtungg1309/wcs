package ports

import (
	"context"

	"github.com/google/uuid"

	"warehouse_wcs/internal/domain"
)

type WorkflowRepository interface {
	ListWorkflowsBySite(ctx context.Context, siteID uuid.UUID) ([]domain.WorkflowWithSteps, error)
	GetWorkflowByCode(ctx context.Context, siteID uuid.UUID, code string) (domain.WorkflowWithSteps, error)
	UpsertWorkflowWithSteps(ctx context.Context, wf domain.WorkflowDefinition, steps []domain.WorkflowStep) (domain.WorkflowWithSteps, error)
	DeleteWorkflow(ctx context.Context, siteID, workflowID uuid.UUID) error

	CreateExecutionSteps(ctx context.Context, steps []domain.ExecutionStep) ([]domain.ExecutionStep, error)
	ListExecutionStepsByJob(ctx context.Context, jobID uuid.UUID) ([]domain.ExecutionStep, error)
	GetExecutionStepByID(ctx context.Context, stepID uuid.UUID) (domain.ExecutionStep, error)
	UpdateExecutionStep(ctx context.Context, step domain.ExecutionStep) error
}

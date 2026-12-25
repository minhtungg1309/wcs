package domain

import (
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

type StepActionType string

const (
	StepActionMove            StepActionType = "MOVE"
	StepActionPick            StepActionType = "PICK"
	StepActionPlace           StepActionType = "PLACE"
	StepActionWaitSignal      StepActionType = "WAIT_SIGNAL"
	StepActionLockResource    StepActionType = "LOCK_RESOURCE"
	StepActionReleaseResource StepActionType = "RELEASE_RESOURCE"
	StepActionStationIO       StepActionType = "STATION_IO"
	StepActionDispatchTask    StepActionType = "DISPATCH_TASK"
)

type StepStatus string

const (
	StepStatusPending StepStatus = "PENDING"
	StepStatusRunning StepStatus = "RUNNING"
	StepStatusDone    StepStatus = "DONE"
	StepStatusFailed  StepStatus = "FAILED"
	StepStatusSkipped StepStatus = "SKIPPED"
)

type OnFailPolicy string

const (
	OnFailFail  OnFailPolicy = "FAIL"
	OnFailRetry OnFailPolicy = "RETRY"
	OnFailSkip  OnFailPolicy = "SKIP"
)

type WorkflowDefinition struct {
	ID            uuid.UUID `json:"id"`
	SiteID        uuid.UUID `json:"site_id"`
	Code          string    `json:"code"`
	Version       string    `json:"version"`
	Name          string    `json:"name"`
	Description   string    `json:"description"`
	OperationType string    `json:"operation_type"`
	IsActive      bool      `json:"is_active"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
}

type WorkflowStep struct {
	ID           uuid.UUID       `json:"id"`
	WorkflowID   uuid.UUID       `json:"workflow_id"`
	StepNo       int             `json:"step_no"`
	StepCode     string          `json:"step_code"`
	Name         string          `json:"name"`
	ActionType   StepActionType  `json:"action_type"`
	DeviceClass  string          `json:"device_class"`
	TargetSource string          `json:"target_source"`
	TimeoutMS    int             `json:"timeout_ms"`
	RetryMax     int             `json:"retry_max"`
	OnFail       OnFailPolicy    `json:"on_fail"`
	Params       json.RawMessage `json:"params,omitempty" swaggertype:"object"`
}

type WorkflowWithSteps struct {
	Workflow WorkflowDefinition `json:"workflow"`
	Steps    []WorkflowStep     `json:"steps"`
}

type ExecutionStep struct {
	ID           uuid.UUID      `json:"id"`
	JobID        uuid.UUID      `json:"job_id"`
	MovementID   uuid.UUID      `json:"movement_id"`
	WorkflowID   *uuid.UUID     `json:"workflow_id,omitempty"`
	StepNo       int            `json:"step_no"`
	StepCode     string         `json:"step_code"`
	Name         string         `json:"name"`
	ActionType   StepActionType `json:"action_type"`
	DeviceID     *uuid.UUID     `json:"device_id,omitempty"`
	CommandID    *uuid.UUID     `json:"command_id,omitempty"`
	Status       StepStatus     `json:"status"`
	Attempt      int            `json:"attempt"`
	MaxAttempts  int            `json:"max_attempts"`
	ErrorMessage *string        `json:"error_message,omitempty"`
	StartedAt    *time.Time     `json:"started_at,omitempty"`
	FinishedAt   *time.Time     `json:"finished_at,omitempty"`
	CreatedAt    time.Time      `json:"created_at"`
}

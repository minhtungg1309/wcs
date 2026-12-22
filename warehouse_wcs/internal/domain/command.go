package domain

import (
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

type CommandStatus string

const (
	CmdStatusPending   CommandStatus = "PENDING"
	CmdStatusSent      CommandStatus = "SENT"
	CmdStatusAcked     CommandStatus = "ACKED"
	CmdStatusDone      CommandStatus = "DONE"
	CmdStatusFailed    CommandStatus = "FAILED"
	CmdStatusTimeout   CommandStatus = "TIMEOUT"
	CmdStatusCancelled CommandStatus = "CANCELLED"
)

type Command struct {
	ID              uuid.UUID       `json:"id"`
	SiteID          uuid.UUID       `json:"site_id"`
	JobID           uuid.UUID       `json:"job_id"`
	MovementID      uuid.UUID       `json:"movement_id"`
	DeviceID        uuid.UUID       `json:"device_id"`
	IdempotencyKey  string          `json:"idempotency_key"`
	ActionType      string          `json:"action_type"` // MOVE_LEVEL | PICK | PLACE | TRANSFER | ABORT
	TargetSlotRef   string          `json:"target_slot_ref"`
	TargetAddress   json.RawMessage `json:"target_address" swaggertype:"object"`
	TimeoutMS       int             `json:"timeout_ms"`
	RetryCount      int             `json:"retry_count"`
	Status          CommandStatus   `json:"status"`
	ErrorCode       *string         `json:"error_code,omitempty"`
	ErrorMessage    *string         `json:"error_message,omitempty"`
	ResponsePayload json.RawMessage `json:"response_payload" swaggertype:"object"`
	SentAt          time.Time       `json:"sent_at"`
	AckedAt         *time.Time      `json:"acked_at,omitempty"`
	FinishedAt      *time.Time      `json:"finished_at,omitempty"`
}

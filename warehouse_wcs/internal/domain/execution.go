package domain

import (
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

type DeviceClass string

const (
	DeviceClassCarrier    DeviceClass = "CARRIER"
	DeviceClassLifter     DeviceClass = "LIFTER"
	DeviceClassConveyor   DeviceClass = "CONVEYOR"
	DeviceClassStationIO  DeviceClass = "STATION_IO"
	DeviceClassSubGateway DeviceClass = "SUB_GATEWAY"
)

type Device struct {
	ID          uuid.UUID       `json:"id"`
	SiteID      uuid.UUID       `json:"site_id"`
	AreaID      uuid.UUID       `json:"area_id"`
	SN          string          `json:"sn"`
	Name        string          `json:"name"`
	DeviceClass DeviceClass     `json:"device_class"`
	ControlMode string          `json:"control_mode"`
	ConnectType string          `json:"connect_type"`
	Vendor      string          `json:"vendor"`
	Model       string          `json:"model"`
	Transport   string          `json:"transport"`
	Driver      string          `json:"driver"`
	Endpoint    *string         `json:"endpoint,omitempty"`
	Mode        string          `json:"mode"`
	Capabilities []string       `json:"capabilities"`
	MaxWeightKG *float64        `json:"max_weight_kg,omitempty"`
	Config      json.RawMessage `json:"config" swaggertype:"object"`
	IsEnabled   bool            `json:"is_enabled"`
	CreatedAt   time.Time       `json:"created_at"`
	UpdatedAt   time.Time       `json:"updated_at"`
}

type DeviceRuntime struct {
	DeviceID        uuid.UUID       `json:"device_id"`
	OnlineState     string          `json:"online_state"`
	OpState         string          `json:"op_state"`
	OnlineIllType   int16           `json:"online_ill_type"`
	ManualLock      bool            `json:"manual_lock"`
	RescueMode      bool            `json:"rescue_mode"`
	CurrentSubMapID *uuid.UUID      `json:"current_sub_map_id,omitempty"`
	CurrentNodeID   *uuid.UUID      `json:"current_node_id,omitempty"`
	CurrentStationID *uuid.UUID     `json:"current_station_id,omitempty"`
	X               int             `json:"x"`
	Y               int             `json:"y"`
	Z               int             `json:"z"`
	HeadingDeg      int16           `json:"heading_deg"`
	BatteryPct      int16           `json:"battery_pct"`
	HasLoad         bool            `json:"has_load"`
	ErrorCode       *string         `json:"error_code,omitempty"`
	RawState        json.RawMessage `json:"raw_state" swaggertype:"object"`
	LastHeartbeatAt time.Time       `json:"last_heartbeat_at"`
	UpdatedAt       time.Time       `json:"updated_at"`
}

type DeviceWithRuntime struct {
	Device  Device         `json:"device"`
	Runtime *DeviceRuntime `json:"runtime,omitempty"`
}

type LoadUnitRuntime struct {
	SiteID             uuid.UUID       `json:"site_id"`
	LoadUnitCode       string          `json:"load_unit_code"`
	LoadUnitType       string          `json:"load_unit_type"`
	HolderType         string          `json:"holder_type"`
	PhysicalSlotRef    *string         `json:"physical_slot_ref,omitempty"`
	ExternalLocationID *string         `json:"external_location_id,omitempty"`
	LocationCode       *string         `json:"location_code,omitempty"`
	DeviceID           *uuid.UUID      `json:"device_id,omitempty"`
	StationID          *uuid.UUID      `json:"station_id,omitempty"`
	ActiveJobID        *uuid.UUID      `json:"active_job_id,omitempty"`
	Attributes         json.RawMessage `json:"attributes" swaggertype:"object"`
	UpdatedAt          time.Time       `json:"updated_at"`
}

type ExecutionStatus string

const (
	ExecStatusPending    ExecutionStatus = "PENDING"
	ExecStatusAccepted   ExecutionStatus = "ACCEPTED"
	ExecStatusRunning    ExecutionStatus = "RUNNING"
	ExecStatusPaused     ExecutionStatus = "PAUSED"
	ExecStatusCancelling ExecutionStatus = "CANCELLING"
	ExecStatusCompleted           ExecutionStatus = "COMPLETED"
	ExecStatusFailed              ExecutionStatus = "FAILED"
	ExecStatusCancelled           ExecutionStatus = "CANCELLED"
	ExecStatusRejected            ExecutionStatus = "REJECTED"
	ExecStatusPendingVerification ExecutionStatus = "PENDING_VERIFICATION"
)

type ExecutionJob struct {
	ID                  uuid.UUID       `json:"id"`
	SiteID              uuid.UUID       `json:"site_id"`
	ContractVersion     int16           `json:"contract_version"`
	ExternalJobID       string          `json:"external_job_id"`
	ExternalExecutionID string          `json:"external_execution_id"`
	ExecutionAttempt    int             `json:"execution_attempt"`
	Environment         string          `json:"environment"`
	PlanningMode        string          `json:"planning_mode"`
	OperationType       string          `json:"operation_type"`
	MapVersionID        uuid.UUID       `json:"map_version_id"`
	LastSequence        int64           `json:"last_sequence"`
	PlanHash            string          `json:"plan_hash"`
	LoadUnitCode        string          `json:"load_unit_code"`
	LoadUnitType        string          `json:"load_unit_type"`
	LoadAttributes      json.RawMessage `json:"load_attributes" swaggertype:"object"`
	ExternalPayload     json.RawMessage `json:"external_payload" swaggertype:"object"`
	FromLocationRef     string          `json:"from_location_ref"`
	ToLocationRef       string          `json:"to_location_ref"`
	WorkflowCode        string          `json:"workflow_code"`
	WorkflowVersion     string          `json:"workflow_version"`
	Priority            int             `json:"priority"`
	Status              ExecutionStatus `json:"status"`
	ErrorCode           *string         `json:"error_code,omitempty"`
	ErrorMessage        *string         `json:"error_message,omitempty"`
	CreatedAt           time.Time       `json:"created_at"`
	UpdatedAt           time.Time       `json:"updated_at"`
	FinishedAt          *time.Time      `json:"finished_at,omitempty"`
}

type ExecutionMovement struct {
	ID                 uuid.UUID  `json:"id"`
	JobID              uuid.UUID  `json:"job_id"`
	ExternalMovementID string     `json:"external_movement_id"`
	MovementNo         int        `json:"movement_no"`
	MovementType       string     `json:"movement_type"`
	LoadUnitCode       string     `json:"load_unit_code"`
	FromBindingID      uuid.UUID  `json:"from_binding_id"`
	ToBindingID        uuid.UUID  `json:"to_binding_id"`
	AssignedDeviceID   *uuid.UUID `json:"assigned_device_id,omitempty"`
	Status             string     `json:"status"`
	PickedAt           *time.Time `json:"picked_at,omitempty"`
	PlacedAt           *time.Time `json:"placed_at,omitempty"`
}

type OutboxEvent struct {
	ID          uuid.UUID       `json:"id"`
	SiteID      uuid.UUID       `json:"site_id"`
	JobID       uuid.UUID       `json:"job_id"`
	ExecutionID string          `json:"execution_id"`
	Sequence    int64           `json:"sequence"`
	EventType   string          `json:"event_type"`
	Envelope    json.RawMessage `json:"envelope" swaggertype:"object"`
	Published   bool            `json:"published"`
	CreatedAt   time.Time       `json:"created_at"`
}

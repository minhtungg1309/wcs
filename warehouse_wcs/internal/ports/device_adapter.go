package ports

import (
	"context"
	"github.com/google/uuid"
	"time"

	"warehouse_wcs/internal/domain"
)

// CommandAck is returned immediately when the device/PLC acknowledges receipt of a command.
type CommandAck struct {
	CommandID  string
	Accepted   bool
	ReasonCode string
	AckedAt    time.Time
}

// DeviceProgress is emitted during command execution (e.g. lifter passing each level).
type DeviceProgress struct {
	DeviceSN     string
	CurrentLevel int
	X, Y, Z      int
	HasLoad      bool
	OpState      string
	Completed    bool
	ObservedAt   time.Time
}

// CommandReceipt is the final hardware completion evidence for an executed command.
type CommandReceipt struct {
	CommandID    string
	DeviceSN     string
	Status       domain.CommandStatus // DONE | FAILED | TIMEOUT | CANCELLED
	CurrentLevel int
	HasLoad      bool
	LoadCode     string
	ErrorCode    string
	ErrorMessage string
	ObservedAt   time.Time
}

// DeviceSnapshot represents the hardware's own live state reported via QueryState.
type DeviceSnapshot struct {
	DeviceSN       string
	Online         bool
	OpState        string
	CurrentLevel   int
	X, Y, Z        int
	Station        string
	LoadKnown      bool
	BatteryPct     *float64
	HasLoad        bool
	LoadCode       string
	ActiveCmdID    string
	LastDoneCmdID  string
	ErrorCode      string
	LastObservedAt time.Time
}

// DeviceAdapter transports WCS commands to an external gateway.
type DeviceAdapter interface {
	DriverName() string
	Mode() string // SIM | REAL
	ExecuteCommand(
		ctx context.Context,
		dev domain.Device,
		cmd domain.Command,
		loadCode string,
		onAck func(CommandAck),
		onProgress func(DeviceProgress),
	) (CommandReceipt, error)
	CancelCommand(ctx context.Context, dev domain.Device, cmdID string) error
	QueryState(ctx context.Context, dev domain.Device) (DeviceSnapshot, error)
}

// DeviceAdapterResolver selects the adapter for a device and execution environment.
type DeviceAdapterResolver interface {
	Resolve(dev domain.Device, jobEnvironment string) (DeviceAdapter, error)
}

// DeviceValidator validates connection configuration without dispatching commands.
type DeviceValidator interface{ ValidateDevice(dev domain.Device) error }

// CommandValidator allows preflight of device-specific commands at the Gateway.
type CommandValidator interface {
	ValidateCommand(ctx context.Context, dev domain.Device, cmd domain.Command, loadCode string) error
}

// TaskReconciler allows WCS to query a vendor/fleet adapter by command/idempotency key
// after a disconnect or timeout before deciding whether to complete, fail, or hold for verification.
type TaskReconciler interface {
	ReconcileCommand(ctx context.Context, dev domain.Device, cmd domain.Command) (CommandReceipt, bool, error)
}

// DeviceSelector is the application port used by execution to select an eligible device.
type DeviceSelector interface {
	ListDevices(ctx context.Context, siteID uuid.UUID) ([]domain.DeviceWithRuntime, error)
	Select(ctx context.Context, siteID, areaID uuid.UUID, jobEnvironment string, preferCarrier bool, stationCodes ...string) (domain.Device, DeviceAdapter, error)
}

// TwoEndDeviceSelector optionally extends DeviceSelector to match a device that can serve
// both the pick (from) and place (to) endpoints of a movement without hardcoding device IDs.
type TwoEndDeviceSelector interface {
	SelectForEndpoints(ctx context.Context, siteID, areaID uuid.UUID, jobEnvironment string, preferCarrier bool, fromStations, toStations []string) (domain.Device, DeviceAdapter, error)
}

// DeviceStateReader returns fresh read-only observations from Gateway cache.
type DeviceStateReader interface {
	Read(ctx context.Context, devices []domain.Device) map[string]DeviceSnapshot
}

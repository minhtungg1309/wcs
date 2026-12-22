package domain

import "encoding/json"

// Mode represents the strict isolation boundary between simulated and real hardware.
type Mode string

const (
	ModeSim  Mode = "SIM"
	ModeReal Mode = "REAL"
)

// DeviceDefinition is the persisted registry record of a device owned by a Gateway.
type DeviceDefinition struct {
	SN               string
	Driver           string
	Config           json.RawMessage
	PhysicalIdentity string
}

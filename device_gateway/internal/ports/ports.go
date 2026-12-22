package ports

import (
	"context"

	pb "wcs_contracts/device/v1"
)

// Driver is the hardware-adapter contract implemented by each physical or
// virtual device driver (SEER TCP, Shuttle MQTT, PLC, Virtual Tower/AMR).
type Driver interface {
	DeviceClass() string
	Validate(*pb.Command) error
	Execute(context.Context, *pb.Command, func(*pb.CommandEvent)) (*pb.CommandEvent, bool)
	QueryState(context.Context) (*pb.DeviceState, error)
	Cancel(context.Context) error
}

// Journal reserves a device and persists command receipts before releasing it.
// A nil receipt from Begin authorizes exactly one hardware dispatch.
type Journal interface {
	Active(context.Context, string) (string, error)
	Begin(context.Context, *pb.Command, string) (*pb.CommandEvent, error)
	Acknowledge(context.Context, *pb.Command, string, *pb.CommandEvent) error
	Finish(context.Context, *pb.Command, string, *pb.CommandEvent, bool) error
	RegisterSimulation(context.Context, string, string, []byte) error
}

// VirtualDriverFactory provisions simulated drivers on SIM gateways.
type VirtualDriverFactory func(sn, profile string, configJSON []byte) (Driver, error)

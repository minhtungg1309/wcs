package gateway_test

import (
	"context"
	"path/filepath"
	"testing"

	"device_gateway/internal/gateway"
	"device_simulator/virtual"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "wcs_contracts/device/v1"
)

func TestVirtualRegistrationAndRouting(t *testing.T) {
	dir := t.TempDir()
	service, err := gateway.New(nil, dir, "SIM")
	if err != nil {
		t.Fatal(err)
	}
	factory := func(sn, profile string, raw []byte) (gateway.Driver, error) {
		return virtual.NewPersistent(sn, profile, raw, filepath.Join(dir, sn+".virtual.json"))
	}
	service.EnableVirtualDevices(factory)
	c := client(t, service)
	ctx := context.Background()
	for _, device := range []struct{ sn, profile string }{{"TOWER-01", "virtual_tower"}, {"AMR-01", "virtual_amr"}} {
		req := &pb.SimulationRegistration{DeviceSn: device.sn, Mode: "SIM", Profile: device.profile, ConfigJson: []byte(`{"level_travel_ms":10,"pick_place_ms":10,"velocity_mms":10000}`)}
		if _, err := c.RegisterSimulation(ctx, req); err != nil {
			t.Fatal(err)
		}
		if _, err := c.RegisterSimulation(ctx, req); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := c.RegisterSimulation(ctx, &pb.SimulationRegistration{DeviceSn: "TOWER-01", Mode: "SIM", Profile: "virtual_amr"}); status.Code(err) != codes.AlreadyExists {
		t.Fatalf("conflicting SN registration: %v", err)
	}
	cmd := &pb.Command{DeviceSn: "TOWER-01", Mode: "SIM", DeviceClass: "CARRIER", CommandId: "wrong", IdempotencyKey: "wrong", Action: "PICK", TimeoutMs: 2000, TargetAddressJson: []byte(`{"level":3}`)}
	if _, err := c.ValidateCommand(ctx, cmd); status.Code(err) != codes.InvalidArgument {
		t.Fatalf("wrong class: %v", err)
	}
	cmd.DeviceClass = "LIFTER"
	cmd.CommandId = "pick"
	cmd.IdempotencyKey = "same-key"
	cmd.LoadCode = "TRAY"
	if _, err := c.ValidateCommand(ctx, cmd); err != nil {
		t.Fatal(err)
	}
	receipt, err := execute(t, c, cmd)
	if err != nil || receipt.GetStatus() != "DONE" || receipt.GetState().GetCurrentLevel() != 3 || !receipt.GetState().GetHasLoad() {
		t.Fatalf("tower pick: %v %v", receipt, err)
	}
	cmd.DeviceSn = "AMR-01"
	cmd.DeviceClass = "CARRIER"
	cmd.LoadCode = "PALLET"
	cmd.TargetAddressJson = []byte(`{"x":100,"y":200}`)
	receipt, err = execute(t, c, cmd)
	if err != nil || receipt.GetStatus() != "DONE" || receipt.GetState().GetDeviceSn() != "AMR-01" || receipt.GetState().GetXMm() != 100 {
		t.Fatalf("AMR pick: %v %v", receipt, err)
	}
	tower, err := c.QueryState(ctx, &pb.DeviceRequest{DeviceSn: "TOWER-01", Mode: "SIM"})
	if err != nil || tower.GetLoadCode() != "TRAY" {
		t.Fatalf("tower isolation: %v %v", tower, err)
	}
	service, err = gateway.New(nil, dir, "SIM")
	if err != nil {
		t.Fatal(err)
	}
	service.EnableVirtualDevices(factory)
	restored := client(t, service)
	state, err := restored.RegisterSimulation(ctx, &pb.SimulationRegistration{DeviceSn: "TOWER-01", Mode: "SIM", Profile: "virtual_tower", ConfigJson: []byte(`{"level_travel_ms":10,"pick_place_ms":10,"velocity_mms":10000}`)})
	if err != nil || state.GetLoadCode() != "TRAY" || state.GetCurrentLevel() != 3 {
		t.Fatalf("virtual physical state after restart: %v %v", state, err)
	}
	if _, err := c.QueryState(ctx, &pb.DeviceRequest{DeviceSn: "TOWER-01", Mode: "REAL"}); status.Code(err) != codes.FailedPrecondition {
		t.Fatalf("mode isolation: %v", err)
	}
}

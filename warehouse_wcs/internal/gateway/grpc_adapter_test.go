package gateway

import (
	"context"
	"encoding/json"
	"net"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"google.golang.org/grpc"
	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/ports"
	pb "wcs_contracts/device/v1"
)

type gatewayStub struct {
	pb.UnimplementedDeviceGatewayServer
	requests chan *pb.Command
}

func (s *gatewayStub) Execute(cmd *pb.Command, stream pb.DeviceGateway_ExecuteServer) error {
	s.requests <- cmd
	if err := stream.Send(&pb.CommandEvent{CommandId: cmd.CommandId, Status: "ACKED"}); err != nil {
		return err
	}
	return stream.Send(&pb.CommandEvent{CommandId: cmd.CommandId, Status: "DONE", State: &pb.DeviceState{DeviceSn: cmd.DeviceSn, Online: true, OpState: "IDLE", XMm: 1250, YMm: 2500, HasLoad: true, LoadKnown: true, LoadCode: cmd.LoadCode}})
}
func TestGRPCAdapter(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	srv := grpc.NewServer()
	stub := &gatewayStub{requests: make(chan *pb.Command, 1)}
	pb.RegisterDeviceGatewayServer(srv, stub)
	go srv.Serve(listener)
	defer srv.Stop()
	endpoint := listener.Addr().String()
	dev := domain.Device{SN: "AMR-01", Endpoint: &endpoint, Mode: "REAL", Driver: "gateway_grpc", DeviceClass: domain.DeviceClassCarrier}
	adapter := NewGRPCAdapter("REAL", "")
	reg := NewRegistry()
	reg.Register(adapter)
	if _, err := reg.Resolve(dev, "SIMULATION"); err == nil {
		t.Fatal("REAL adapter resolved for SIMULATION")
	}
	selected, err := reg.Resolve(dev, "PRODUCTION")
	if err != nil {
		t.Fatal(err)
	}
	cmd := domain.Command{ID: uuid.New(), IdempotencyKey: "test", ActionType: "PICK", TargetAddress: json.RawMessage(`{"station_id":"LM02"}`), TimeoutMS: 2000}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	acked := false
	var progress ports.DeviceProgress
	receipt, err := selected.ExecuteCommand(ctx, dev, cmd, "LU-TEST", func(ack ports.CommandAck) { acked = ack.Accepted }, func(p ports.DeviceProgress) { progress = p })
	if err != nil || !acked || receipt.Status != domain.CmdStatusDone || receipt.LoadCode != "LU-TEST" || progress.X != 1250 || progress.Y != 2500 {
		t.Fatalf("receipt %v acked %v progress %v error %v", receipt, acked, progress, err)
	}
	request := <-stub.requests
	if request.CommandId != cmd.ID.String() || string(request.TargetAddressJson) != string(cmd.TargetAddress) {
		t.Fatalf("unexpected request %v", request)
	}
}

// Run against the standalone SEER TCP simulator and SIM Gateway.
func TestSEERLiveSimulator(t *testing.T) {
	endpoint := os.Getenv("WCS_SEER_SIM_ENDPOINT")
	if endpoint == "" {
		t.Skip("set WCS_SEER_SIM_ENDPOINT for standalone simulator integration")
	}
	adapter := NewGRPCAdapter("SIM", "")
	dev := domain.Device{SN: "AMR-01", Endpoint: &endpoint, Mode: "SIM", Driver: "gateway_grpc", DeviceClass: domain.DeviceClassCarrier}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	for _, step := range []struct {
		action, station string
		hasLoad         bool
	}{{"PICK", "LM02", true}, {"PLACE", "LM03", false}} {
		id := uuid.New()
		address, _ := json.Marshal(map[string]string{"station_id": step.station})
		cmd := domain.Command{ID: id, IdempotencyKey: id.String(), ActionType: step.action, TargetAddress: address, TimeoutMS: 5000}
		receipt, err := adapter.ExecuteCommand(ctx, dev, cmd, "LU-TEST", nil, nil)
		if err != nil || receipt.Status != domain.CmdStatusDone || receipt.HasLoad != step.hasLoad {
			t.Fatalf("%s: %v %v", step.action, receipt, err)
		}
	}
	state, err := adapter.QueryState(ctx, dev)
	if err != nil || !state.Online || state.HasLoad || state.Station != "LM03" {
		t.Fatalf("final state: %v %v", state, err)
	}
}

// Run against a SIM Gateway allowing virtual registrations.
func TestVirtualGatewayLive(t *testing.T) {
	endpoint := os.Getenv("WCS_VIRTUAL_GATEWAY_ENDPOINT")
	if endpoint == "" {
		t.Skip("set WCS_VIRTUAL_GATEWAY_ENDPOINT for standalone virtual Gateway")
	}
	adapter := NewGRPCAdapter("SIM", endpoint)
	reg := NewRegistry()
	reg.Register(adapter)
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	for _, item := range []struct {
		driver, profile string
		class           domain.DeviceClass
		target          string
		level           int
	}{
		{"gateway_grpc", "virtual_tower", domain.DeviceClassLifter, `{"level":3}`, 3},
		{"gateway_grpc", "virtual_amr", domain.DeviceClassCarrier, `{"x":100,"y":200}`, 1},
	} {
		settings, _ := json.Marshal(map[string]any{"simulation_profile": item.profile, "level_travel_ms": 10, "pick_place_ms": 10, "velocity_mms": 10000})
		dev := domain.Device{SN: "TEST-" + uuid.NewString(), Mode: "SIM", Driver: item.driver, DeviceClass: item.class, Config: settings}
		selected, err := reg.Resolve(dev, "SIMULATION")
		if err != nil {
			t.Fatal(err)
		}
		for _, action := range []string{"PICK", "PLACE"} {
			id := uuid.New()
			cmd := domain.Command{ID: id, IdempotencyKey: id.String(), ActionType: action, TargetAddress: json.RawMessage(item.target), TimeoutMS: 2000}
			if err := selected.(ports.CommandValidator).ValidateCommand(ctx, dev, cmd, "LOAD-01"); err != nil {
				t.Fatal(err)
			}
			receipt, err := selected.ExecuteCommand(ctx, dev, cmd, "LOAD-01", nil, nil)
			if err != nil || receipt.Status != domain.CmdStatusDone || receipt.CurrentLevel != item.level || receipt.HasLoad != (action == "PICK") {
				t.Fatalf("%s %s: %v %v", item.driver, action, receipt, err)
			}
		}
		state, err := selected.QueryState(ctx, dev)
		if err != nil || !state.Online || state.HasLoad {
			t.Fatalf("state %v %v", state, err)
		}
	}
}

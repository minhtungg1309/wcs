package gateway

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"strings"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/ports"
	pb "wcs_contracts/device/v1"
)

// GRPCAdapter transports canonical commands to the Gateway. The Gateway owns
// all physical driver selection by device SN.
type GRPCAdapter struct {
	mode               string
	simulationEndpoint string
}

func NewGRPCAdapter(mode, simulationEndpoint string) *GRPCAdapter {
	return &GRPCAdapter{mode: mode, simulationEndpoint: simulationEndpoint}
}
func (a *GRPCAdapter) DriverName() string { return "gateway_grpc" }
func (a *GRPCAdapter) Mode() string       { return a.mode }

func virtualProfile(dev domain.Device) string {
	if dev.Mode != "SIM" || dev.Driver != "gateway_grpc" {
		return ""
	}
	var cfg struct {
		SimulationProfile string `json:"simulation_profile"`
	}
	if json.Unmarshal(dev.Config, &cfg) == nil {
		return cfg.SimulationProfile
	}
	return ""
}

func (a *GRPCAdapter) endpoint(dev domain.Device) (string, error) {
	endpoint := ""
	if dev.Endpoint != nil {
		endpoint = strings.TrimSpace(*dev.Endpoint)
	}
	if endpoint == "" && virtualProfile(dev) != "" {
		endpoint = a.simulationEndpoint
	}
	if endpoint == "" {
		return "", fmt.Errorf("device %s requires gateway host:port", dev.SN)
	}
	if _, _, err := net.SplitHostPort(endpoint); err != nil {
		return "", fmt.Errorf("gateway endpoint must be host:port")
	}
	return endpoint, nil
}
func (a *GRPCAdapter) ValidateDevice(dev domain.Device) error {
	profile := virtualProfile(dev)
	if (profile == "virtual_tower" && dev.DeviceClass != domain.DeviceClassLifter) || (profile == "virtual_amr" && dev.DeviceClass != domain.DeviceClassCarrier) || (profile != "" && profile != "virtual_tower" && profile != "virtual_amr") {
		return fmt.Errorf("simulation profile and device class mismatch")
	}
	if dev.Mode != a.mode {
		return fmt.Errorf("device mode mismatch")
	}
	_, err := a.endpoint(dev)
	return err
}
func (a *GRPCAdapter) client(ctx context.Context, dev domain.Device) (*grpc.ClientConn, pb.DeviceGatewayClient, error) {
	if err := a.ValidateDevice(dev); err != nil {
		return nil, nil, err
	}
	endpoint, _ := a.endpoint(dev)
	conn, err := grpc.NewClient(endpoint, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		return nil, nil, err
	}
	client := pb.NewDeviceGatewayClient(conn)
	if profile := virtualProfile(dev); profile != "" {
		registrationCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		settings := map[string]any{}
		if len(dev.Config) > 0 && json.Unmarshal(dev.Config, &settings) != nil {
			conn.Close()
			return nil, nil, fmt.Errorf("invalid simulation configuration")
		}
		delete(settings, "simulation_profile")
		raw, _ := json.Marshal(settings)
		_, err = client.RegisterSimulation(registrationCtx, &pb.SimulationRegistration{DeviceSn: dev.SN, Mode: a.mode, Profile: profile, ConfigJson: raw})
		if err != nil {
			conn.Close()
			return nil, nil, err
		}
	}
	return conn, client, nil
}
func (a *GRPCAdapter) request(dev domain.Device, cmd domain.Command, load string) *pb.Command {
	return &pb.Command{DeviceSn: dev.SN, Mode: a.mode, DeviceClass: string(dev.DeviceClass), CommandId: cmd.ID.String(), IdempotencyKey: cmd.IdempotencyKey, Action: cmd.ActionType, TargetAddressJson: cmd.TargetAddress, LoadCode: load, TimeoutMs: int32(cmd.TimeoutMS)}
}
func (a *GRPCAdapter) ValidateCommand(ctx context.Context, dev domain.Device, cmd domain.Command, load string) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	conn, client, err := a.client(ctx, dev)
	if err != nil {
		return err
	}
	defer conn.Close()
	_, err = client.ValidateCommand(ctx, a.request(dev, cmd, load))
	return err
}
func (a *GRPCAdapter) ExecuteCommand(ctx context.Context, dev domain.Device, cmd domain.Command, load string, onAck func(ports.CommandAck), onProgress func(ports.DeviceProgress)) (ports.CommandReceipt, error) {
	conn, client, err := a.client(ctx, dev)
	if err != nil {
		return ports.CommandReceipt{}, err
	}
	defer conn.Close()
	ctx, cancel := context.WithTimeout(ctx, time.Duration(cmd.TimeoutMS+5000)*time.Millisecond)
	defer cancel()
	stream, err := client.Execute(ctx, a.request(dev, cmd, load))
	if err != nil {
		return ports.CommandReceipt{}, err
	}
	for {
		event, err := stream.Recv()
		if err == io.EOF {
			return ports.CommandReceipt{}, fmt.Errorf("gateway stream closed without terminal receipt")
		}
		if err != nil {
			return ports.CommandReceipt{}, err
		}
		if event.CommandId != cmd.ID.String() {
			return ports.CommandReceipt{}, fmt.Errorf("gateway command id mismatch")
		}
		state := event.State
		if state != nil && state.DeviceSn != dev.SN {
			return ports.CommandReceipt{}, fmt.Errorf("gateway device identity mismatch")
		}
		now := time.Now().UTC()
		if event.Status == "ACKED" && onAck != nil {
			onAck(ports.CommandAck{CommandID: event.CommandId, Accepted: true, AckedAt: now})
		}
		if state != nil && onProgress != nil {
			onProgress(ports.DeviceProgress{DeviceSN: dev.SN, CurrentLevel: int(state.CurrentLevel), X: int(state.XMm), Y: int(state.YMm), Z: int(state.ZMm), HasLoad: state.HasLoad, OpState: state.OpState, ObservedAt: now, Completed: event.Status == "DONE"})
		}
		switch event.Status {
		case "ACKED", "RUNNING":
			continue
		case "DONE", "FAILED", "TIMEOUT", "CANCELLED":
			receipt := ports.CommandReceipt{CommandID: event.CommandId, DeviceSN: dev.SN, Status: domain.CommandStatus(event.Status), ErrorCode: event.ErrorCode, ErrorMessage: event.ErrorMessage, ObservedAt: now}
			if state != nil {
				receipt.CurrentLevel = int(state.CurrentLevel)
				receipt.HasLoad = state.HasLoad
				receipt.LoadCode = state.LoadCode
			}
			return receipt, nil
		default:
			return ports.CommandReceipt{}, fmt.Errorf("unknown gateway status %q", event.Status)
		}
	}
}
func (a *GRPCAdapter) CancelCommand(ctx context.Context, dev domain.Device, cmdID string) error {
	conn, client, err := a.client(ctx, dev)
	if err != nil {
		return err
	}
	defer conn.Close()
	state, err := client.Cancel(ctx, &pb.CancelRequest{DeviceSn: dev.SN, Mode: a.mode, CommandId: cmdID})
	if err == nil && state.DeviceSn != dev.SN {
		return fmt.Errorf("gateway device identity mismatch")
	}
	return err
}
func (a *GRPCAdapter) QueryState(ctx context.Context, dev domain.Device) (ports.DeviceSnapshot, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	conn, client, err := a.client(ctx, dev)
	if err != nil {
		return ports.DeviceSnapshot{}, err
	}
	defer conn.Close()
	state, err := client.QueryState(ctx, &pb.DeviceRequest{DeviceSn: dev.SN, Mode: a.mode})
	if err != nil {
		return ports.DeviceSnapshot{}, err
	}
	if state.DeviceSn != dev.SN || (state.DeviceClass != "" && state.DeviceClass != string(dev.DeviceClass) && dev.DeviceClass != "") {
		return ports.DeviceSnapshot{}, fmt.Errorf("gateway device identity mismatch")
	}
	return ports.DeviceSnapshot{DeviceSN: dev.SN, Online: state.Online, OpState: state.OpState, CurrentLevel: int(state.CurrentLevel), X: int(state.XMm), Y: int(state.YMm), Z: int(state.ZMm), Station: state.Station, LoadKnown: state.LoadKnown, BatteryPct: state.BatteryPct, HasLoad: state.HasLoad, LoadCode: state.LoadCode, ActiveCmdID: state.ActiveCommandId, LastDoneCmdID: state.LastDoneCommandId, LastObservedAt: time.Now().UTC()}, nil
}

var _ ports.DeviceAdapter = (*GRPCAdapter)(nil)
var _ ports.CommandValidator = (*GRPCAdapter)(nil)

package gateway_test

import (
	"context"
	"io"
	"net"
	"testing"
	"time"

	"device_gateway/internal/gateway"
	"device_gateway/internal/infra/drivers/seer"
	sim "device_simulator/seer"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/status"
	pb "wcs_contracts/device/v1"
)

func listener(t *testing.T) net.Listener {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { l.Close() })
	return l
}
func client(t *testing.T, service *gateway.Server) pb.DeviceGatewayClient {
	t.Helper()
	l := listener(t)
	s := grpc.NewServer()
	pb.RegisterDeviceGatewayServer(s, service)
	go s.Serve(l)
	t.Cleanup(s.Stop)
	conn, err := grpc.NewClient(l.Addr().String(), grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	return pb.NewDeviceGatewayClient(conn)
}
func execute(t *testing.T, c pb.DeviceGatewayClient, cmd *pb.Command) (*pb.CommandEvent, error) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	stream, err := c.Execute(ctx, cmd)
	if err != nil {
		return nil, err
	}
	var last *pb.CommandEvent
	for {
		event, err := stream.Recv()
		if err == io.EOF {
			return last, nil
		}
		if err != nil {
			return nil, err
		}
		last = event
	}
}
func TestSEERGateway(t *testing.T) {
	robot := sim.New()
	st, nav := listener(t), listener(t)
	go robot.Serve(st)
	go robot.Serve(nav)
	_, stPort, _ := net.SplitHostPort(st.Addr().String())
	_, navPort, _ := net.SplitHostPort(nav.Addr().String())
	driver, err := seer.New(seer.Config{SN: "AMR-01", Host: "127.0.0.1", StatusPort: stPort, NavigationPort: navPort, PickOperation: "SIM_PICK", PlaceOperation: "SIM_PLACE"})
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	drivers := map[string]gateway.Driver{"AMR-01": driver}
	service, err := gateway.New(drivers, dir, "SIM")
	if err != nil {
		t.Fatal(err)
	}
	c := client(t, service)
	cmd := &pb.Command{DeviceSn: "AMR-01", Mode: "SIM", CommandId: "cmd-pick", IdempotencyKey: "pick", Action: "PICK", TargetAddressJson: []byte(`{"station_id":"LM02"}`), LoadCode: "LU-TEST", TimeoutMs: 4000}
	receipt, err := execute(t, c, cmd)
	if err != nil || receipt.GetStatus() != "DONE" || !receipt.GetState().GetHasLoad() {
		t.Fatalf("pick: %v %v", receipt, err)
	}
	receipt, err = execute(t, c, cmd)
	if err != nil || receipt.GetStatus() != "DONE" || robot.Dispatches() != 1 {
		t.Fatalf("idempotency: %v %v, count %d", receipt, err, robot.Dispatches())
	}
	service, err = gateway.New(drivers, dir, "SIM")
	if err != nil {
		t.Fatal(err)
	}
	c = client(t, service)
	receipt, err = execute(t, c, cmd)
	if err != nil || receipt.GetStatus() != "DONE" || robot.Dispatches() != 1 {
		t.Fatalf("restart replay: %v %v count %d", receipt, err, robot.Dispatches())
	}
	cmd = &pb.Command{DeviceSn: "AMR-01", Mode: "SIM", CommandId: "cmd-place", IdempotencyKey: "place", Action: "PLACE", TargetAddressJson: []byte(`{"station_id":"LM03"}`), LoadCode: "LU-TEST", TimeoutMs: 4000}
	receipt, err = execute(t, c, cmd)
	if err != nil || receipt.GetStatus() != "DONE" || receipt.GetState().GetHasLoad() {
		t.Fatalf("place: %v %v", receipt, err)
	}
	cmd = &pb.Command{DeviceSn: "AMR-01", Mode: "SIM", CommandId: "cmd-timeout", IdempotencyKey: "timeout", Action: "MOVE", TargetStation: "LM04", TimeoutMs: 100}
	receipt, err = execute(t, c, cmd)
	if err != nil || receipt.GetStatus() != "TIMEOUT" {
		t.Fatalf("timeout: %v %v", receipt, err)
	}
	service, err = gateway.New(drivers, dir, "SIM")
	if err != nil {
		t.Fatal(err)
	}
	c = client(t, service)
	cmd = &pb.Command{DeviceSn: "AMR-01", Mode: "SIM", CommandId: "cmd-next", IdempotencyKey: "next", Action: "MOVE", TargetStation: "LM05", TimeoutMs: 4000}
	_, err = execute(t, c, cmd)
	if status.Code(err) != codes.FailedPrecondition {
		t.Fatalf("uncertain command should lock after restart: %v", err)
	}
}

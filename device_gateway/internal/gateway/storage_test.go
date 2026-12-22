package gateway_test

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"sync/atomic"
	"testing"
	"time"

	"device_gateway/internal/gateway"
	"device_gateway/internal/infra/postgres"
	"device_gateway/internal/infra/telemetry"
	"device_simulator/virtual"
	"github.com/jackc/pgx/v5"
	"github.com/redis/go-redis/v9"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "wcs_contracts/device/v1"
)

func TestPostgresRedisGateway(t *testing.T) {
	dsn := os.Getenv("GATEWAY_TEST_DSN")
	if dsn == "" {
		t.Skip("set GATEWAY_TEST_DSN to an isolated database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	id := fmt.Sprintf("storage-test-%d", time.Now().UnixNano())
	sn := id + "-tower"
	open := func() *postgres.Store {
		store, err := postgres.Open(ctx, dsn, id, "SIM", "")
		if err != nil {
			t.Fatal(err)
		}
		if err = store.Migrate(ctx); err != nil {
			t.Fatal(err)
		}
		if err = store.Claim(ctx); err != nil {
			t.Fatal(err)
		}
		return store
	}
	store := open()
	config := []byte(`{"level_travel_ms":10,"pick_place_ms":10}`)
	makeService := func(store *postgres.Store) *gateway.Server {
		service, err := gateway.NewWithJournal(ctx, nil, store, "SIM")
		if err != nil {
			t.Fatal(err)
		}
		service.EnableVirtualDevices(func(sn, profile string, raw []byte) (gateway.Driver, error) {
			saved, err := store.LoadSnapshot(ctx, sn)
			if err != nil {
				return nil, err
			}
			return virtual.NewWithSnapshot(sn, profile, raw, saved, func(snapshot []byte) error { return store.SaveSnapshot(ctx, sn, snapshot) })
		})
		return service
	}
	service := makeService(store)
	var cache, reader *redis.Client
	if addr := os.Getenv("GATEWAY_TEST_REDIS_ADDR"); addr != "" {
		cache = redis.NewClient(&redis.Options{Addr: addr, Username: "gateway_state_writer", AuthEmptyPassword: true})
		reader = redis.NewClient(&redis.Options{Addr: addr, Username: "wcs_state_reader", AuthEmptyPassword: true})
		defer cache.Close()
		defer reader.Close()
	}
	writer := telemetry.New(store, cache, id, "SIM")
	observeCtx, stopObserve := context.WithCancel(ctx)
	writer.Run(observeCtx)
	service.RunTelemetry(observeCtx, 300*time.Millisecond, writer.Observe)
	c := client(t, service)
	req := &pb.SimulationRegistration{DeviceSn: sn, Mode: "SIM", Profile: "virtual_tower", ConfigJson: config}
	if _, err := c.RegisterSimulation(ctx, req); err != nil {
		t.Fatal(err)
	}
	cmd := &pb.Command{DeviceSn: sn, Mode: "SIM", DeviceClass: "LIFTER", CommandId: "pick-001", IdempotencyKey: "pick-001", Action: "PICK", LoadCode: "TRAY-01", TimeoutMs: 3000, TargetAddressJson: []byte(`{"level":3}`)}
	receipt, err := execute(t, c, cmd)
	if err != nil || receipt.GetStatus() != "DONE" || !receipt.GetState().GetHasLoad() {
		t.Fatalf("pick: %v %v", receipt, err)
	}
	db, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close(ctx)
	var acked, finished bool
	if err := db.QueryRow(ctx, "SELECT ack IS NOT NULL,receipt IS NOT NULL FROM gateway.commands WHERE gateway_id=$1 AND sn=$2", id, sn).Scan(&acked, &finished); err != nil || !acked || !finished {
		t.Fatalf("journal ACK/receipt: %v %v %v", acked, finished, err)
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		var samples int
		if err := db.QueryRow(ctx, "SELECT count(*) FROM telemetry.device_samples WHERE gateway_id=$1 AND sn=$2", id, sn).Scan(&samples); err != nil {
			t.Fatal(err)
		}
		cached := cache == nil
		if cache != nil {
			raw, err := reader.Get(ctx, "gw:state:SIM:"+sn).Result()
			if err == nil {
				var event struct {
					State *pb.DeviceState `json:"state"`
				}
				if json.Unmarshal([]byte(raw), &event) == nil && event.State.GetHasLoad() {
					cached = true
				}
			}
		}
		if samples > 0 && cached {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("asynchronous telemetry not persisted: samples=%d cached=%v", samples, cached)
		}
		time.Sleep(100 * time.Millisecond)
	}
	stopObserve()
	store.Close()
	store = open()
	defer store.Close()
	c = client(t, makeService(store))
	state, err := c.RegisterSimulation(ctx, req)
	if err != nil || !state.GetHasLoad() || state.GetCurrentLevel() != 3 {
		t.Fatalf("restored state: %v %v", state, err)
	}
	receipt, err = execute(t, c, cmd)
	if err != nil || receipt.GetStatus() != "DONE" {
		t.Fatalf("replay: %v %v", receipt, err)
	}
	var count int
	if err := db.QueryRow(ctx, "SELECT count(*) FROM gateway.commands WHERE gateway_id=$1 AND sn=$2", id, sn).Scan(&count); err != nil || count != 1 {
		t.Fatalf("duplicate command: %d %v", count, err)
	}
}

type unavailableJournal struct{ offline atomic.Bool }

func (j *unavailableJournal) Active(context.Context, string) (string, error) { return "", nil }
func (j *unavailableJournal) RegisterSimulation(context.Context, string, string, []byte) error {
	return nil
}
func (j *unavailableJournal) Begin(context.Context, *pb.Command, string) (*pb.CommandEvent, error) {
	if j.offline.Load() {
		return nil, status.Error(codes.Unavailable, "database unavailable")
	}
	return nil, nil
}
func (j *unavailableJournal) Acknowledge(context.Context, *pb.Command, string, *pb.CommandEvent) error {
	return nil
}
func (j *unavailableJournal) Finish(context.Context, *pb.Command, string, *pb.CommandEvent, bool) error {
	return fmt.Errorf("database unavailable")
}

type cancelDriver struct {
	sn        string
	started   chan struct{}
	cancelled atomic.Bool
}

func (d *cancelDriver) DeviceClass() string        { return "CARRIER" }
func (d *cancelDriver) Validate(*pb.Command) error { return nil }
func (d *cancelDriver) QueryState(context.Context) (*pb.DeviceState, error) {
	return &pb.DeviceState{DeviceSn: d.sn, Online: true}, nil
}
func (d *cancelDriver) Cancel(context.Context) error { d.cancelled.Store(true); return nil }
func (d *cancelDriver) Execute(ctx context.Context, cmd *pb.Command, emit func(*pb.CommandEvent)) (*pb.CommandEvent, bool) {
	close(d.started)
	<-ctx.Done()
	return &pb.CommandEvent{CommandId: cmd.CommandId, Status: "TIMEOUT"}, true
}
func TestCancelWithoutDatabase(t *testing.T) {
	journal := &unavailableJournal{}
	driver := &cancelDriver{sn: "A", started: make(chan struct{})}
	service, err := gateway.NewWithJournal(context.Background(), map[string]gateway.Driver{"A": driver, "B": &cancelDriver{sn: "B", started: make(chan struct{})}}, journal, "REAL")
	if err != nil {
		t.Fatal(err)
	}
	c := client(t, service)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	cmd := &pb.Command{DeviceSn: "A", Mode: "REAL", CommandId: "active", IdempotencyKey: "active", TimeoutMs: 4000, Action: "MOVE"}
	stream, err := c.Execute(ctx, cmd)
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-driver.started:
	case <-ctx.Done():
		t.Fatal("command not dispatched")
	}
	journal.offline.Store(true)
	if _, err := c.Cancel(ctx, &pb.CancelRequest{DeviceSn: "A", Mode: "REAL", CommandId: "active"}); err != nil {
		t.Fatal(err)
	}
	if !driver.cancelled.Load() {
		t.Fatal("Cancel did not reach driver")
	}
	if _, err := stream.Recv(); status.Code(err) != codes.Unavailable {
		t.Fatalf("expected journal unavailable: %v", err)
	}
	cmd.DeviceSn = "B"
	cmd.CommandId = "new"
	cmd.IdempotencyKey = "new"
	if _, err := execute(t, c, cmd); status.Code(err) != codes.Unavailable {
		t.Fatalf("new command dispatched without database: %v", err)
	}
}

package gateway

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	"device_gateway/internal/ports"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "wcs_contracts/device/v1"
)

// Driver is the hardware-adapter port implemented by each device driver.
type Driver = ports.Driver

type device struct {
	driver       Driver
	mu           sync.Mutex
	active       string
	cancel       context.CancelFunc
	registration string
}

type Server struct {
	pb.UnimplementedDeviceGatewayServer
	devices           map[string]*device
	registryMu        sync.RWMutex
	registrationMu    sync.Mutex
	simulationFactory func(string, string, []byte) (Driver, error)
	journal           Journal
	observer          func(*pb.DeviceState)
	mode              string
}

func New(drivers map[string]Driver, journal, mode string) (*Server, error) {
	if err := os.MkdirAll(journal, 0700); err != nil {
		return nil, err
	}
	return NewWithJournal(context.Background(), drivers, fileJournal{dir: journal}, mode)
}
func NewWithJournal(ctx context.Context, drivers map[string]Driver, journal Journal, mode string) (*Server, error) {
	if mode != "REAL" && mode != "SIM" {
		return nil, fmt.Errorf("gateway mode must be REAL or SIM")
	}
	s := &Server{devices: make(map[string]*device), journal: journal, mode: mode}
	for sn, driver := range drivers {
		active, err := journal.Active(ctx, sn)
		if err != nil {
			return nil, err
		}
		s.devices[sn] = &device{driver: driver, active: active}
	}
	return s, nil
}
func key(value string) string { sum := sha256.Sum256([]byte(value)); return hex.EncodeToString(sum[:]) }

type record struct {
	CommandID   string           `json:"command_id"`
	Fingerprint string           `json:"fingerprint"`
	Event       *pb.CommandEvent `json:"event"`
}

// EnableVirtualDevices allows only SIM clients to provision a virtual device
// through the injected factory. Physical device registrations remain local.
func (s *Server) EnableVirtualDevices(factory func(string, string, []byte) (Driver, error)) {
	s.registryMu.Lock()
	defer s.registryMu.Unlock()
	s.simulationFactory = factory
}

func (s *Server) RegisterSimulation(ctx context.Context, req *pb.SimulationRegistration) (*pb.DeviceState, error) {
	if s.mode != "SIM" || req.Mode != "SIM" {
		return nil, status.Error(codes.FailedPrecondition, "simulation registration requires SIM gateway")
	}
	if req.DeviceSn == "" {
		return nil, status.Error(codes.InvalidArgument, "device SN required")
	}
	if req.Profile != "virtual_tower" && req.Profile != "virtual_amr" {
		return nil, status.Error(codes.InvalidArgument, "unknown simulation profile")
	}
	var config any = map[string]any{}
	if len(req.ConfigJson) > 0 && string(req.ConfigJson) != "null" {
		if err := json.Unmarshal(req.ConfigJson, &config); err != nil {
			return nil, status.Error(codes.InvalidArgument, err.Error())
		}
	}
	canonical, _ := json.Marshal(config)
	fingerprint := key(req.Profile + "\x00" + string(canonical))
	// Serialize provisioning without blocking lookups or Cancel on devices
	// already registered while the database is unavailable.
	s.registrationMu.Lock()
	defer s.registrationMu.Unlock()
	s.registryMu.RLock()
	factory := s.simulationFactory
	existing := s.devices[req.DeviceSn]
	s.registryMu.RUnlock()
	if factory == nil {
		return nil, status.Error(codes.FailedPrecondition, "virtual device registration disabled")
	}
	if existing != nil {
		if existing.registration != fingerprint {
			return nil, status.Error(codes.AlreadyExists, "device SN belongs to a different registration")
		}
		return s.QueryState(ctx, &pb.DeviceRequest{DeviceSn: req.DeviceSn, Mode: "SIM"})
	}
	if err := s.journal.RegisterSimulation(ctx, req.DeviceSn, req.Profile, canonical); err != nil {
		return nil, err
	}
	driver, err := factory(req.DeviceSn, req.Profile, canonical)
	if err != nil {
		return nil, status.Error(codes.InvalidArgument, err.Error())
	}
	active, err := s.journal.Active(ctx, req.DeviceSn)
	if err != nil {
		return nil, status.Error(codes.Unavailable, err.Error())
	}
	entry := &device{driver: driver, registration: fingerprint, active: active}
	s.registryMu.Lock()
	s.devices[req.DeviceSn] = entry
	s.registryMu.Unlock()

	return s.QueryState(ctx, &pb.DeviceRequest{DeviceSn: req.DeviceSn, Mode: "SIM"})
}
func (s *Server) validate(cmd *pb.Command) (*device, error) {
	if cmd.Mode != s.mode {
		return nil, status.Error(codes.FailedPrecondition, "gateway mode mismatch")
	}
	if cmd.TimeoutMs <= 0 || cmd.TimeoutMs > 300000 {
		return nil, status.Error(codes.InvalidArgument, "timeout 1..300000ms required")
	}
	d, err := s.lookup(cmd.DeviceSn)
	if err != nil {
		return nil, err
	}
	if cmd.DeviceClass != "" && cmd.DeviceClass != d.driver.DeviceClass() {
		return nil, status.Error(codes.InvalidArgument, "device class mismatch")
	}
	if err := d.driver.Validate(cmd); err != nil {
		return nil, status.Error(codes.InvalidArgument, err.Error())
	}
	return d, nil
}
func (s *Server) ValidateCommand(_ context.Context, cmd *pb.Command) (*pb.ValidationResult, error) {
	if _, err := s.validate(cmd); err != nil {
		return nil, err
	}
	return &pb.ValidationResult{}, nil
}
func (s *Server) lookup(sn string) (*device, error) {
	s.registryMu.RLock()
	defer s.registryMu.RUnlock()
	d, ok := s.devices[sn]
	if !ok {
		return nil, status.Error(codes.NotFound, "device not registered in gateway")
	}
	return d, nil
}
func (s *Server) Execute(cmd *pb.Command, stream pb.DeviceGateway_ExecuteServer) error {
	if cmd.CommandId == "" || cmd.IdempotencyKey == "" {
		return status.Error(codes.InvalidArgument, "command id and idempotency key required")
	}
	d, err := s.validate(cmd)
	if err != nil {
		return err
	}

	raw, _ := json.Marshal(cmd)
	fingerprint := key(string(raw))
	// Reserve in PostgreSQL before touching hardware. An active device must
	// remain cancellable even while database operations are slow.
	dbCtx, dbCancel := context.WithTimeout(stream.Context(), 3*time.Second)
	receipt, err := s.journal.Begin(dbCtx, cmd, fingerprint)
	dbCancel()
	if err != nil {
		if status.Code(err) != codes.Unknown {
			return err
		}
		return status.Error(codes.Unavailable, "command journal unavailable: "+err.Error())
	}
	if receipt != nil {
		return stream.Send(receipt)
	}
	d.mu.Lock()
	d.active = cmd.CommandId
	ctx, cancel := context.WithTimeout(stream.Context(), time.Duration(cmd.TimeoutMs)*time.Millisecond)
	d.cancel = cancel
	d.mu.Unlock()
	defer cancel()

	validEvent := func(event *pb.CommandEvent) bool {
		return event != nil && event.CommandId == cmd.CommandId && (event.State == nil || event.State.DeviceSn == cmd.DeviceSn)
	}
	var eventMu sync.Mutex
	accepting := true
	routeMismatch := false
	event, uncertain := d.driver.Execute(ctx, cmd, func(event *pb.CommandEvent) {
		eventMu.Lock()
		defer eventMu.Unlock()
		if !accepting {
			return
		}
		if !validEvent(event) {
			routeMismatch = true
			cancel()
			return
		}
		if event.Status == "ACKED" {
			ackCtx, ackCancel := context.WithTimeout(context.Background(), 2*time.Second)
			err := s.journal.Acknowledge(ackCtx, cmd, fingerprint, event)
			ackCancel()
			if err != nil {
				log.Printf("command %s ACK journal unavailable: %v", cmd.CommandId, err)
				return
			}
		}
		if event.State != nil {
			event.State.DeviceClass = d.driver.DeviceClass()
			event.State.ActiveCommandId = cmd.CommandId
			s.observe(event.State)
		}
		if stream.Send(event) != nil {
			cancel()
		}
	})
	eventMu.Lock()
	accepting = false
	if routeMismatch || !validEvent(event) {
		uncertain = true
		event = &pb.CommandEvent{CommandId: cmd.CommandId, Status: "TIMEOUT", ErrorCode: "DRIVER_IDENTITY_MISMATCH", ErrorMessage: "driver event identity did not match command device"}
	}
	if uncertain {
		event.Status = "TIMEOUT"
	}
	if event.State != nil {
		event.State.DeviceClass = d.driver.DeviceClass()
	}
	eventMu.Unlock()

	persistCtx, persistCancel := context.WithTimeout(context.Background(), 3*time.Second)
	err = s.journal.Finish(persistCtx, cmd, fingerprint, event, uncertain)
	persistCancel()
	d.mu.Lock()
	d.cancel = nil
	if err == nil && !uncertain {
		d.active = ""
	}
	active := d.active
	d.mu.Unlock()
	if event.State != nil {
		event.State.ActiveCommandId = active
		s.observe(event.State)
	}
	if err != nil {
		return status.Error(codes.Unavailable, "cannot persist command receipt; device remains locked")
	}

	return stream.Send(event)
}
func writeReceipt(path string, data []byte) error {
	f, err := os.CreateTemp(filepath.Dir(path), "receipt-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(data)
	if err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), path)
}
func (s *Server) QueryState(ctx context.Context, req *pb.DeviceRequest) (*pb.DeviceState, error) {
	if req.Mode != s.mode {
		return nil, status.Error(codes.FailedPrecondition, "gateway mode mismatch")
	}
	d, err := s.lookup(req.DeviceSn)
	if err != nil {
		return nil, err
	}
	state, err := d.driver.QueryState(ctx)
	if err != nil {
		return nil, status.Error(codes.Unavailable, err.Error())
	}
	d.mu.Lock()
	state.ActiveCommandId = d.active
	state.DeviceClass = d.driver.DeviceClass()
	d.mu.Unlock()
	s.observe(state)
	return state, nil
}
func (s *Server) Cancel(ctx context.Context, req *pb.CancelRequest) (*pb.DeviceState, error) {
	if req.Mode != s.mode {
		return nil, status.Error(codes.FailedPrecondition, "gateway mode mismatch")
	}
	d, err := s.lookup(req.DeviceSn)
	if err != nil {
		return nil, err
	}
	d.mu.Lock()
	if req.CommandId == "" || d.active != req.CommandId {
		d.mu.Unlock()
		return nil, status.Error(codes.FailedPrecondition, "command is not active")
	}
	if d.cancel != nil {
		d.cancel()
	}
	err = d.driver.Cancel(ctx)
	d.mu.Unlock()
	if err != nil {
		return nil, status.Error(codes.Unavailable, fmt.Sprint(err))
	}
	return s.QueryState(ctx, &pb.DeviceRequest{DeviceSn: req.DeviceSn, Mode: req.Mode})
}

// RunTelemetry polls idle devices and publishes observations through a
// non-blocking observer. Each device has at most one outstanding poll.
func (s *Server) RunTelemetry(ctx context.Context, interval time.Duration, observer func(*pb.DeviceState)) {
	s.observer = observer
	go func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		var pending sync.Map
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				s.registryMu.RLock()
				for sn, entry := range s.devices {
					entry.mu.Lock()
					running := entry.cancel != nil
					entry.mu.Unlock()
					if running {
						continue
					}
					if _, busy := pending.LoadOrStore(sn, struct{}{}); busy {
						continue
					}
					go func(sn string, device *device) {
						defer pending.Delete(sn)
						pollCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
						defer cancel()
						_, err := s.QueryState(pollCtx, &pb.DeviceRequest{DeviceSn: sn, Mode: s.mode})
						if err != nil {
							s.observe(&pb.DeviceState{DeviceSn: sn, DeviceClass: device.driver.DeviceClass(), Online: false, OpState: "UNKNOWN"})
						}
					}(sn, entry)
				}
				s.registryMu.RUnlock()
			}
		}
	}()
}
func (s *Server) observe(state *pb.DeviceState) {
	if s.observer != nil {
		s.observer(state)
	}
}

package virtual

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sync"
	"time"

	"google.golang.org/protobuf/proto"
	pb "wcs_contracts/device/v1"
)

type Config struct {
	LevelTravelMS int `json:"level_travel_ms"`
	PickPlaceMS   int `json:"pick_place_ms"`
	VelocityMMS   int `json:"velocity_mms"`
}
type waypoint struct {
	X int32 `json:"x"`
	Y int32 `json:"y"`
	Z int32 `json:"z"`
}
type target struct {
	waypoint
	Level int32      `json:"level"`
	Path  []waypoint `json:"path"`
}
type Driver struct {
	mu           sync.Mutex
	profile      string
	cfg          Config
	state        *pb.DeviceState
	cancel       context.CancelFunc
	statePath    string
	saveSnapshot func([]byte) error
}

func New(sn, profile string, raw []byte) (*Driver, error) {
	if sn == "" || (profile != "virtual_tower" && profile != "virtual_amr") {
		return nil, fmt.Errorf("invalid virtual device registration")
	}
	cfg := Config{LevelTravelMS: 400, PickPlaceMS: 800, VelocityMMS: 2000}
	if profile == "virtual_amr" {
		cfg.PickPlaceMS = 600
	}
	if len(raw) > 0 && string(raw) != "null" {
		if err := json.Unmarshal(raw, &cfg); err != nil {
			return nil, err
		}
	}
	if cfg.LevelTravelMS <= 0 {
		cfg.LevelTravelMS = 400
	}
	if cfg.PickPlaceMS <= 0 {
		if profile == "virtual_amr" {
			cfg.PickPlaceMS = 600
		} else {
			cfg.PickPlaceMS = 800
		}
	}
	if cfg.VelocityMMS <= 0 {
		cfg.VelocityMMS = 2000
	}
	return &Driver{profile: profile, cfg: cfg, state: &pb.DeviceState{DeviceSn: sn, Online: true, OpState: "IDLE", CurrentLevel: 1, LoadKnown: true}}, nil
}

type snapshot struct {
	Profile string          `json:"profile"`
	State   *pb.DeviceState `json:"state"`
}

// NewPersistent keeps virtual physical state across Gateway restarts.
func NewPersistent(sn, profile string, raw []byte, path string) (*Driver, error) {
	d, err := New(sn, profile, raw)
	if err != nil {
		return nil, err
	}
	d.statePath = path
	data, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return d, d.persistLocked()
	}
	if err != nil {
		return nil, err
	}
	var saved snapshot
	if err := json.Unmarshal(data, &saved); err != nil {
		return nil, err
	}
	if saved.Profile != profile || saved.State == nil || saved.State.DeviceSn != sn {
		return nil, fmt.Errorf("simulation snapshot identity mismatch")
	}
	d.state = saved.State
	return d, nil
}

// NewWithSnapshot restores/persists simulated physical state via a caller-owned store.
func NewWithSnapshot(sn, profile string, raw, savedRaw []byte, save func([]byte) error) (*Driver, error) {
	d, err := New(sn, profile, raw)
	if err != nil {
		return nil, err
	}
	d.saveSnapshot = save
	if len(savedRaw) == 0 {
		return d, d.persistLocked()
	}
	var saved snapshot
	if err := json.Unmarshal(savedRaw, &saved); err != nil {
		return nil, err
	}
	if saved.Profile != profile || saved.State == nil || saved.State.DeviceSn != sn {
		return nil, fmt.Errorf("simulation snapshot identity mismatch")
	}
	d.state = saved.State
	return d, nil
}
func (d *Driver) persistLocked() error {
	if d.statePath == "" && d.saveSnapshot == nil {
		return nil
	}
	raw, err := json.Marshal(snapshot{Profile: d.profile, State: d.state})
	if err != nil {
		return err
	}
	if d.saveSnapshot != nil {
		return d.saveSnapshot(raw)
	}
	file, err := os.CreateTemp(filepath.Dir(d.statePath), "virtual-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, err = file.Write(raw)
	if err == nil {
		err = file.Sync()
	}
	closeErr := file.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(file.Name(), d.statePath)
}
func (d *Driver) Validate(cmd *pb.Command) error {
	if cmd.DeviceSn != d.state.DeviceSn || cmd.Mode != "SIM" {
		return fmt.Errorf("virtual device identity or mode mismatch")
	}
	switch cmd.Action {
	case "MOVE", "MOVE_LEVEL", "PICK", "PLACE":
	default:
		return fmt.Errorf("unsupported virtual command %q", cmd.Action)
	}
	var t target
	if len(cmd.TargetAddressJson) > 0 && json.Unmarshal(cmd.TargetAddressJson, &t) != nil {
		return fmt.Errorf("invalid virtual target address")
	}
	return nil
}
func (d *Driver) QueryState(context.Context) (*pb.DeviceState, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	return proto.Clone(d.state).(*pb.DeviceState), nil
}
func (d *Driver) Cancel(context.Context) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.cancel != nil {
		d.cancel()
	}
	return nil
}
func (d *Driver) Execute(ctx context.Context, cmd *pb.Command, emit func(*pb.CommandEvent)) (*pb.CommandEvent, bool) {
	if err := d.Validate(cmd); err != nil {
		return &pb.CommandEvent{CommandId: cmd.CommandId, Status: "FAILED", ErrorCode: "INVALID_COMMAND", ErrorMessage: err.Error()}, false
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	d.mu.Lock()
	rejected := func(code, message string) (*pb.CommandEvent, bool) {
		state := proto.Clone(d.state).(*pb.DeviceState)
		d.mu.Unlock()
		return &pb.CommandEvent{CommandId: cmd.CommandId, Status: "FAILED", ErrorCode: code, ErrorMessage: message, State: state}, false
	}
	if d.state.OpState == "BUSY" {
		return rejected("DEVICE_BUSY", "virtual device is busy")
	}
	if cmd.Action == "PICK" && d.state.HasLoad {
		code := "AMR_ALREADY_LOADED"
		if d.profile == "virtual_tower" {
			code = "LIFTER_ALREADY_LOADED"
		}
		return rejected(code, "device already carries a load")
	}
	if cmd.Action == "PLACE" && !d.state.HasLoad {
		code := "AMR_EMPTY"
		if d.profile == "virtual_tower" {
			code = "LIFTER_EMPTY"
		}
		return rejected(code, "device has no load")
	}
	if cmd.Action == "PLACE" && d.state.LoadCode != cmd.LoadCode {
		return rejected("LOAD_MISMATCH", "device holds a different load")
	}
	d.state.OpState = "BUSY"
	d.state.ActiveCommandId = cmd.CommandId
	d.cancel = cancel
	if err := d.persistLocked(); err != nil {
		d.mu.Unlock()
		return &pb.CommandEvent{CommandId: cmd.CommandId, Status: "TIMEOUT", ErrorCode: "SIM_STATE_PERSIST_FAILED", ErrorMessage: err.Error()}, true
	}
	d.mu.Unlock()
	publish := func(status string) {
		state, _ := d.QueryState(ctx)
		emit(&pb.CommandEvent{CommandId: cmd.CommandId, Status: status, State: state})
	}
	publish("ACKED")
	var t target
	_ = json.Unmarshal(cmd.TargetAddressJson, &t)
	err := d.travel(ctx, t, publish)
	if err == nil && (cmd.Action == "PICK" || cmd.Action == "PLACE") {
		err = wait(ctx, time.Duration(d.cfg.PickPlaceMS)*time.Millisecond)
	}
	d.mu.Lock()
	if err == nil {
		err = ctx.Err()
	}
	event := &pb.CommandEvent{CommandId: cmd.CommandId, Status: "DONE"}
	if err != nil {
		event.Status = "CANCELLED"
		event.ErrorCode = "COMMAND_CANCELLED"
		event.ErrorMessage = err.Error()
		if err == context.DeadlineExceeded {
			event.Status = "TIMEOUT"
			event.ErrorCode = "COMMAND_TIMEOUT"
		}
	} else {
		switch cmd.Action {
		case "PICK":
			d.state.HasLoad = true
			d.state.LoadCode = cmd.LoadCode
		case "PLACE":
			d.state.HasLoad = false
			d.state.LoadCode = ""
		}
		d.state.LastDoneCommandId = cmd.CommandId
	}
	d.state.OpState = "IDLE"
	d.state.ActiveCommandId = ""
	d.cancel = nil
	event.State = proto.Clone(d.state).(*pb.DeviceState)
	persistErr := d.persistLocked()
	d.mu.Unlock()
	if persistErr != nil {
		event.Status = "TIMEOUT"
		event.ErrorCode = "SIM_STATE_PERSIST_FAILED"
		event.ErrorMessage = persistErr.Error()
		return event, true
	}
	return event, false
}
func (d *Driver) travel(ctx context.Context, t target, publish func(string)) error {
	if d.profile == "virtual_tower" {
		if t.Level <= 0 {
			t.Level = 1
		}
		for {
			d.mu.Lock()
			level := d.state.CurrentLevel
			d.mu.Unlock()
			if level == t.Level {
				return nil
			}
			if err := wait(ctx, time.Duration(d.cfg.LevelTravelMS)*time.Millisecond); err != nil {
				return err
			}
			if level < t.Level {
				level++
			} else {
				level--
			}
			d.mu.Lock()
			d.state.CurrentLevel = level
			d.state.ZMm = (level - 1) * 1000
			d.mu.Unlock()
			publish("RUNNING")
		}
	}
	path := t.Path
	if len(path) == 0 {
		path = []waypoint{t.waypoint}
	}
	for _, wp := range path {
		d.mu.Lock()
		x, y := d.state.XMm, d.state.YMm
		d.mu.Unlock()
		duration := int(math.Round(math.Hypot(float64(wp.X-x), float64(wp.Y-y)) / float64(d.cfg.VelocityMMS) * 1000))
		if duration < 220 {
			duration = 220
		}
		if err := wait(ctx, time.Duration(duration)*time.Millisecond); err != nil {
			return err
		}
		d.mu.Lock()
		d.state.XMm = wp.X
		d.state.YMm = wp.Y
		d.state.ZMm = wp.Z
		d.mu.Unlock()
		publish("RUNNING")
	}
	return nil
}
func wait(ctx context.Context, d time.Duration) error {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

func (d *Driver) DeviceClass() string {
	if d.profile == "virtual_tower" {
		return "LIFTER"
	}
	return "CARRIER"
}

package seer

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net"
	"strings"
	"sync"
	"time"

	pb "wcs_contracts/device/v1"
)

type Config struct {
	SN             string `json:"sn"`
	Host           string `json:"host"`
	StatusPort     string `json:"status_port"`
	NavigationPort string `json:"navigation_port"`
	PickOperation  string `json:"pick_operation"`
	PlaceOperation string `json:"place_operation"`
}

type Driver struct {
	cfg              Config
	navMu            sync.Mutex
	statusClient     *wireClient
	navigationClient *wireClient
}

func New(cfg Config) (*Driver, error) {
	if strings.TrimSpace(cfg.SN) == "" || net.ParseIP(cfg.Host) == nil {
		return nil, fmt.Errorf("SEER requires sn and robot IP")
	}
	if cfg.StatusPort == "" {
		cfg.StatusPort = "19204"
	}
	if cfg.NavigationPort == "" {
		cfg.NavigationPort = "19206"
	}
	return &Driver{cfg: cfg, statusClient: newWireClient(net.JoinHostPort(cfg.Host, cfg.StatusPort)), navigationClient: newWireClient(net.JoinHostPort(cfg.Host, cfg.NavigationPort))}, nil
}

type result struct {
	RetCode *int   `json:"ret_code"`
	ErrMsg  string `json:"err_msg"`
}

func (r result) check() error {
	if r.RetCode == nil {
		return fmt.Errorf("SEER response missing ret_code")
	}
	if *r.RetCode != 0 {
		return fmt.Errorf("SEER error %d: %s", *r.RetCode, r.ErrMsg)
	}
	return nil
}

type location struct {
	result
	X       float64 `json:"x"`
	Y       float64 `json:"y"`
	Station string  `json:"current_station"`
}
type navigation struct {
	result
	Status     int `json:"task_status"`
	Containers []struct {
		HasGoods *bool  `json:"has_goods"`
		GoodsID  string `json:"goods_id"`
	} `json:"containers"`
}

func (d *Driver) status(ctx context.Context, req, res uint16, body, out any) error {
	err := d.statusClient.Exchange(ctx, req, res, body, out)
	if err != nil && ctx.Err() == nil {
		// Status operations are read-only. A stale socket can be reopened.
		return d.statusClient.Exchange(ctx, req, res, body, out)
	}
	return err
}
func (d *Driver) navigation(ctx context.Context, req, res uint16, body, out any) error {
	d.navMu.Lock()
	defer d.navMu.Unlock()
	if err := ctx.Err(); err != nil {
		return err
	}
	return d.navigationClient.Exchange(ctx, req, res, body, out)
}
func (d *Driver) QueryState(ctx context.Context) (*pb.DeviceState, error) {
	state := &pb.DeviceState{DeviceSn: d.cfg.SN, OpState: "UNKNOWN"}
	var loc location
	if err := d.status(ctx, 1004, 11004, nil, &loc); err != nil {
		return state, err
	}
	if err := loc.check(); err != nil {
		return state, err
	}
	var nav navigation
	if err := d.status(ctx, 1020, 11020, map[string]bool{"simple": false}, &nav); err != nil {
		return state, err
	}
	if err := nav.check(); err != nil {
		return state, err
	}
	state.Online = true
	state.XMm = int32(math.Round(loc.X * 1000))
	state.YMm = int32(math.Round(loc.Y * 1000))
	state.Station = loc.Station
	switch nav.Status {
	case 0, 4, 6:
		state.OpState = "IDLE"
	case 1, 2:
		state.OpState = "BUSY"
	case 3:
		state.OpState = "PAUSED"
	case 5:
		state.OpState = "ERROR"
	}
	state.LoadKnown = len(nav.Containers) > 0
	for _, c := range nav.Containers {
		if c.HasGoods == nil {
			state.LoadKnown = false
			continue
		}
		if *c.HasGoods {
			state.HasLoad = true
			state.LoadCode = c.GoodsID
		}
	}
	var battery struct {
		result
		Level *float64 `json:"battery_level"`
	}
	batteryCtx, cancel := context.WithTimeout(ctx, 250*time.Millisecond)
	if err := d.status(batteryCtx, 1007, 11007, nil, &battery); err == nil && battery.check() == nil && battery.Level != nil && *battery.Level >= 0 && *battery.Level <= 1 {
		pct := *battery.Level * 100
		state.BatteryPct = &pct
	}
	cancel()
	return state, nil
}

func station(cmd *pb.Command) string {
	if len(cmd.TargetAddressJson) == 0 {
		return strings.TrimSpace(cmd.TargetStation)
	}
	var address struct {
		StationID string `json:"station_id"`
	}
	if json.Unmarshal(cmd.TargetAddressJson, &address) != nil {
		return ""
	}
	return strings.TrimSpace(address.StationID)
}
func (d *Driver) Validate(cmd *pb.Command) error {
	if station(cmd) == "" {
		return fmt.Errorf("target station is required")
	}
	switch cmd.Action {
	case "MOVE_LEVEL", "MOVE":
	case "PICK":
		if d.cfg.PickOperation == "" || d.cfg.PlaceOperation == "" || cmd.LoadCode == "" {
			return fmt.Errorf("SEER pick/place operations and load code must be configured")
		}
	case "PLACE":
		if d.cfg.PickOperation == "" || d.cfg.PlaceOperation == "" || cmd.LoadCode == "" {
			return fmt.Errorf("SEER pick/place operations and load code must be configured")
		}
	default:
		return fmt.Errorf("unsupported SEER action %q", cmd.Action)
	}
	return nil
}

type moveTask struct {
	ID        string `json:"id"`
	SourceID  string `json:"source_id"`
	TaskID    string `json:"task_id"`
	Operation string `json:"operation,omitempty"`
}
type taskStatus struct {
	result
	Package struct {
		Tasks []struct {
			ID     string `json:"task_id"`
			Status int    `json:"status"`
		} `json:"task_status_list"`
	} `json:"task_status_package"`
}

func (d *Driver) Execute(ctx context.Context, cmd *pb.Command, emit func(*pb.CommandEvent)) (*pb.CommandEvent, bool) {
	event := &pb.CommandEvent{CommandId: cmd.CommandId, Status: "FAILED"}
	fail := func(code string, err error, uncertain bool) (*pb.CommandEvent, bool) {
		event.ErrorCode = code
		event.ErrorMessage = err.Error()
		if uncertain {
			event.Status = "TIMEOUT"
		}
		return event, uncertain
	}
	if err := d.Validate(cmd); err != nil {
		return fail("INVALID_COMMAND", err, false)
	}
	target := station(cmd)
	state, err := d.QueryState(ctx)
	if err != nil {
		return fail("STATE_UNAVAILABLE", err, false)
	}
	if state.OpState != "IDLE" || state.Station == "" {
		return fail("ROBOT_NOT_READY", fmt.Errorf("robot state %s at station %q", state.OpState, state.Station), false)
	}
	operation := ""
	switch cmd.Action {
	case "PICK":
		if !state.LoadKnown || state.HasLoad {
			return fail("LOAD_STATE_INVALID", fmt.Errorf("empty container must be confirmed before pick"), false)
		}
		operation = d.cfg.PickOperation
	case "PLACE":
		if !state.LoadKnown || !state.HasLoad || state.LoadCode != cmd.LoadCode {
			return fail("LOAD_STATE_INVALID", fmt.Errorf("robot must report requested load before place"), false)
		}
		operation = d.cfg.PlaceOperation
	}
	if operation == "" && state.Station == target {
		event.Status = "DONE"
		event.State = state
		return event, false
	}
	task := moveTask{ID: target, SourceID: state.Station, TaskID: cmd.CommandId, Operation: operation}
	var ack result
	if err := d.navigation(ctx, 3066, 13066, map[string]any{"move_task_list": []moveTask{task}}, &ack); err != nil {
		return fail("DISPATCH_UNCERTAIN", err, true)
	}
	if ack.RetCode == nil {
		return fail("DISPATCH_UNCERTAIN", fmt.Errorf("missing SEER acknowledgement"), true)
	}
	if err := ack.check(); err != nil {
		return fail("ROBOT_REJECTED", err, false)
	}
	emit(&pb.CommandEvent{CommandId: cmd.CommandId, Status: "ACKED", State: state})
	ticker := time.NewTicker(250 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return fail("EXECUTION_UNCERTAIN", ctx.Err(), true)
		case <-ticker.C:
		}
		var tasks taskStatus
		if err := d.status(ctx, 1110, 11110, map[string]any{"task_ids": []string{cmd.CommandId}}, &tasks); err != nil {
			return fail("TASK_QUERY_UNCERTAIN", err, true)
		}
		if err := tasks.check(); err != nil {
			return fail("TASK_QUERY_UNCERTAIN", err, true)
		}
		for _, task := range tasks.Package.Tasks {
			if task.ID != cmd.CommandId {
				continue
			}
			switch task.Status {
			case 4:
				state, err = d.QueryState(ctx)
				if err != nil {
					return fail("COMPLETION_UNCERTAIN", err, true)
				}
				if state.Station != target || state.OpState != "IDLE" {
					return fail("COMPLETION_UNCERTAIN", fmt.Errorf("robot did not confirm idle at target station"), true)
				}
				if cmd.Action == "PICK" && (!state.LoadKnown || !state.HasLoad || state.LoadCode != cmd.LoadCode) {
					return fail("LOAD_UNCONFIRMED", fmt.Errorf("pick load not confirmed"), true)
				}
				if cmd.Action == "PLACE" && (!state.LoadKnown || state.HasLoad) {
					return fail("LOAD_UNCONFIRMED", fmt.Errorf("place load not confirmed"), true)
				}
				event.Status = "DONE"
				event.State = state
				return event, false
			case 5, 6, 7:
				return fail("TASK_STOPPED", fmt.Errorf("SEER task status %d requires inspection", task.Status), true)
			}
		}
		if state, err := d.QueryState(ctx); err == nil {
			emit(&pb.CommandEvent{CommandId: cmd.CommandId, Status: "RUNNING", State: state})
		}
	}
}
func (d *Driver) Cancel(ctx context.Context) error {
	var res result
	if err := d.navigation(ctx, 3003, 13003, nil, &res); err != nil {
		return err
	}
	return res.check()
}

func (d *Driver) DeviceClass() string { return "CARRIER" }

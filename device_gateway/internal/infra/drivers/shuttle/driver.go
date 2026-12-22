package shuttle

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"device_gateway/internal/infra/protocol/mqtt"
	pb "wcs_contracts/device/v1"
)

// Config configures a Shuttle MQTT driver connected either to the Python
// shuttle_simulator.py (SIM) or a real 4-way Shuttle MQTT broker (REAL).
type Config struct {
	SN           string `json:"sn"`
	ShuttleCode  string `json:"shuttle_code"`
	Broker       string `json:"broker"`
	Username     string `json:"username,omitempty"`
	Password     string `json:"password,omitempty"`
	CellMM       int    `json:"cell_mm,omitempty"`
	DefaultFloor int    `json:"default_floor,omitempty"`
}

type informationPayload struct {
	No                string   `json:"no"`
	ShuttleMode       int      `json:"shuttleMode"`
	CurrentStep       int      `json:"currentStep"`
	BatteryPercentage *float64 `json:"batteryPercentage"`
	ShuttleStatus     int      `json:"shuttleStatus"`
	ErrorCode         string   `json:"errorCode"`
	CommandComplete   int      `json:"commandComplete"`
	QRCode            string   `json:"qrCode"`
	PackageStatus     int      `json:"packageStatus"`
	MissionCompleted  int      `json:"missionCompleted"`
}

type completePayload struct {
	ID     int64  `json:"id"`
	Status int    `json:"status"`
	QRCode string `json:"qrCode"`
}

type reportPayload struct {
	ID int64 `json:"id"`
}

type targetAddress struct {
	QRCode string `json:"qr_code"`
	Col    *int   `json:"col"`
	Row    *int   `json:"row"`
	Floor  *int   `json:"floor"`
	X      *int   `json:"x"`
	Y      *int   `json:"y"`
	Z      *int   `json:"z"`
	Path   []struct {
		Code string `json:"code"`
		X    int    `json:"x"`
		Y    int    `json:"y"`
		Z    int    `json:"z"`
	} `json:"path"`
}

var qrRegex = regexp.MustCompile(`^(\d*)X(\d+)Y(\d+)$`)

// Driver implements gateway.Driver for MQTT-based 4-way Shuttles.
type Driver struct {
	cfg    Config
	code   string
	client *mqtt.Client

	execMu    sync.Mutex
	missionID atomic.Int64
	runSent   atomic.Bool

	stateMu    sync.RWMutex
	lastInfo   *informationPayload
	lastInfoAt time.Time
	loadCode   string

	activeMu     sync.Mutex
	activeID     int64
	ackCh        chan struct{}
	doneCh       chan completePayload
	progressFunc func(*pb.DeviceState)
}

func New(cfg Config) (*Driver, error) {
	if strings.TrimSpace(cfg.SN) == "" {
		return nil, fmt.Errorf("shuttle driver requires sn")
	}
	if strings.TrimSpace(cfg.Broker) == "" {
		return nil, fmt.Errorf("shuttle driver %s requires broker host:port", cfg.SN)
	}
	code := strings.TrimSpace(cfg.ShuttleCode)
	if code == "" {
		code = strings.TrimSpace(cfg.SN)
	}
	if cfg.CellMM <= 0 {
		cfg.CellMM = 1200
	}
	if cfg.DefaultFloor <= 0 {
		cfg.DefaultFloor = 1
	}

	clientID := fmt.Sprintf("wcs_gw_%s_%d", code, time.Now().UnixNano()%100000)
	c := mqtt.NewClient(cfg.Broker, clientID, cfg.Username, cfg.Password)

	d := &Driver{
		cfg:    cfg,
		code:   code,
		client: c,
	}
	d.missionID.Store(time.Now().Unix() % 100000)

	_ = c.Subscribe("shuttle/information/"+code, d.onInformation)
	_ = c.Subscribe("shuttle/report/"+code, d.onReport)
	_ = c.Subscribe("shuttle/completeMission/"+code, d.onComplete)

	// Best-effort initial connect; Execute/QueryState will reconnect if broker starts later.
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	_ = c.Connect(ctx)
	cancel()

	return d, nil
}

func (d *Driver) DeviceClass() string { return "CARRIER" }

func (d *Driver) Close() error { return d.client.Close() }

func (d *Driver) ensureConnected(ctx context.Context) error {
	return d.client.Connect(ctx)
}

func (d *Driver) onInformation(_ string, payload []byte) {
	var info informationPayload
	if err := json.Unmarshal(payload, &info); err != nil {
		return
	}
	d.stateMu.Lock()
	d.lastInfo = &info
	d.lastInfoAt = time.Now().UTC()
	state := d.buildStateLocked()
	d.stateMu.Unlock()

	d.activeMu.Lock()
	fn := d.progressFunc
	d.activeMu.Unlock()
	if fn != nil {
		fn(state)
	}
}

func (d *Driver) onReport(_ string, payload []byte) {
	var rep reportPayload
	if err := json.Unmarshal(payload, &rep); err != nil {
		return
	}
	d.activeMu.Lock()
	defer d.activeMu.Unlock()
	if d.activeID != 0 && (rep.ID == d.activeID || rep.ID == 0) && d.ackCh != nil {
		select {
		case d.ackCh <- struct{}{}:
		default:
		}
	}
}

func (d *Driver) onComplete(_ string, payload []byte) {
	var comp completePayload
	if err := json.Unmarshal(payload, &comp); err != nil {
		return
	}
	d.activeMu.Lock()
	defer d.activeMu.Unlock()
	if d.activeID != 0 && (comp.ID == d.activeID || comp.ID == 0) && d.doneCh != nil {
		select {
		case d.doneCh <- comp:
		default:
		}
	}
}

func (d *Driver) buildStateLocked() *pb.DeviceState {
	st := &pb.DeviceState{
		DeviceSn:     d.cfg.SN,
		DeviceClass:  "CARRIER",
		Online:       false,
		OpState:      "IDLE",
		CurrentLevel: int32(d.cfg.DefaultFloor),
	}
	if d.lastInfo == nil {
		return st
	}
	info := d.lastInfo
	st.Online = time.Since(d.lastInfoAt) < 10*time.Second
	if info.BatteryPercentage != nil && *info.BatteryPercentage >= 0 && *info.BatteryPercentage <= 100 {
		battery := *info.BatteryPercentage
		st.BatteryPct = &battery
	}
	st.Station = info.QRCode
	st.LoadKnown = true
	st.HasLoad = info.PackageStatus == 1
	if st.HasLoad {
		st.LoadCode = d.loadCode
	}
	if floor, col, row, ok := parseQR(info.QRCode, d.cfg.DefaultFloor); ok {
		st.CurrentLevel = int32(floor)
		st.XMm = int32(col * d.cfg.CellMM)
		st.YMm = int32(row * d.cfg.CellMM)
		st.ZMm = int32((floor - 1) * 1000)
	}
	switch info.ShuttleStatus {
	case 1:
		st.OpState = "ERROR"
	case 8:
		st.OpState = "IDLE"
	default:
		st.OpState = "BUSY"
	}
	return st
}

func (d *Driver) Validate(cmd *pb.Command) error {
	switch cmd.Action {
	case "PICK", "PLACE", "MOVE_LEVEL", "TRANSFER":
	default:
		return fmt.Errorf("unsupported shuttle action %q", cmd.Action)
	}
	if len(cmd.TargetAddressJson) == 0 {
		return fmt.Errorf("shuttle command requires target_address_json")
	}
	var addr targetAddress
	if err := json.Unmarshal(cmd.TargetAddressJson, &addr); err != nil {
		return fmt.Errorf("invalid target_address_json: %w", err)
	}
	if addr.QRCode != "" {
		if _, _, _, ok := parseQR(addr.QRCode, d.cfg.DefaultFloor); !ok {
			return fmt.Errorf("invalid shuttle qr_code %q (expected e.g. 1X0029Y0022)", addr.QRCode)
		}
		return nil
	}
	if len(addr.Path) > 0 || (addr.Col != nil && addr.Row != nil) || (addr.X != nil && addr.Y != nil) {
		return nil
	}
	return fmt.Errorf("shuttle target requires qr_code, path, (col,row), or (x,y)")
}

func (d *Driver) QueryState(ctx context.Context) (*pb.DeviceState, error) {
	if err := d.ensureConnected(ctx); err != nil {
		return nil, err
	}
	d.stateMu.RLock()
	defer d.stateMu.RUnlock()
	return d.buildStateLocked(), nil
}

func (d *Driver) Cancel(ctx context.Context) error {
	if err := d.ensureConnected(ctx); err != nil {
		return err
	}
	d.runSent.Store(false)
	return d.client.Publish("shuttle/run/"+d.code, []byte(`{"status":0}`))
}

func (d *Driver) Execute(ctx context.Context, cmd *pb.Command, emit func(*pb.CommandEvent)) (*pb.CommandEvent, bool) {
	d.execMu.Lock()
	defer d.execMu.Unlock()

	fail := func(code string, err error, uncertain bool) (*pb.CommandEvent, bool) {
		d.stateMu.RLock()
		st := d.buildStateLocked()
		d.stateMu.RUnlock()
		return &pb.CommandEvent{
			CommandId:    cmd.CommandId,
			Status:       "FAILED",
			ErrorCode:    code,
			ErrorMessage: err.Error(),
			State:        st,
		}, uncertain
	}

	if err := d.Validate(cmd); err != nil {
		return fail("INVALID_COMMAND", err, false)
	}
	if err := d.ensureConnected(ctx); err != nil {
		return fail("MQTT_CONNECT_FAILED", err, false)
	}

	// Ensure shuttle/run/{code} status=1 has been sent so shuttle_simulator accepts missions
	if !d.runSent.Load() {
		if err := d.client.Publish("shuttle/run/"+d.code, []byte(`{"status":1}`)); err != nil {
			return fail("MQTT_RUN_FAILED", err, false)
		}
		d.runSent.Store(true)
		select {
		case <-ctx.Done():
			return fail("CANCELLED", ctx.Err(), false)
		case <-time.After(150 * time.Millisecond):
		}
	}

	steps, err := d.buildMissionSteps(cmd)
	if err != nil {
		return fail("MISSION_BUILD_FAILED", err, false)
	}

	mID := d.missionID.Add(1)
	payload := map[string]any{
		"id":        mID,
		"code":      d.code,
		"totalStep": len(steps),
	}
	for i, s := range steps {
		payload[fmt.Sprintf("step%d", i+1)] = s
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return fail("MARSHAL_FAILED", err, false)
	}

	ackCh := make(chan struct{}, 1)
	doneCh := make(chan completePayload, 1)

	d.activeMu.Lock()
	d.activeID = mID
	d.ackCh = ackCh
	d.doneCh = doneCh
	d.progressFunc = func(st *pb.DeviceState) {
		if emit != nil {
			emit(&pb.CommandEvent{CommandId: cmd.CommandId, Status: "RUNNING", State: st})
		}
	}
	d.activeMu.Unlock()

	defer func() {
		d.activeMu.Lock()
		d.activeID = 0
		d.ackCh = nil
		d.doneCh = nil
		d.progressFunc = nil
		d.activeMu.Unlock()
	}()

	if err := d.client.Publish("shuttle/sendMission/"+d.code, raw); err != nil {
		return fail("MQTT_PUBLISH_FAILED", err, false)
	}

	// Wait briefly for ACK on shuttle/report/{code}
	acked := false
	select {
	case <-ackCh:
		acked = true
		if emit != nil {
			d.stateMu.RLock()
			st := d.buildStateLocked()
			d.stateMu.RUnlock()
			emit(&pb.CommandEvent{CommandId: cmd.CommandId, Status: "ACKED", State: st})
		}
	case <-time.After(3 * time.Second):
		// Simulator may still proceed; keep waiting for completeMission
	case <-ctx.Done():
		return fail("EXECUTION_UNCERTAIN", ctx.Err(), true)
	}
	if !acked && emit != nil {
		d.stateMu.RLock()
		st := d.buildStateLocked()
		d.stateMu.RUnlock()
		emit(&pb.CommandEvent{CommandId: cmd.CommandId, Status: "ACKED", State: st})
	}

	// Wait for shuttle/completeMission/{code}
	for {
		select {
		case <-ctx.Done():
			return fail("EXECUTION_UNCERTAIN", ctx.Err(), true)
		case comp := <-doneCh:
			d.stateMu.Lock()
			if comp.Status == 1 {
				if cmd.Action == "PICK" {
					d.loadCode = cmd.LoadCode
				} else if cmd.Action == "PLACE" {
					d.loadCode = ""
				}
			}
			st := d.buildStateLocked()
			if comp.QRCode != "" {
				st.Station = comp.QRCode
				if f, col, row, ok := parseQR(comp.QRCode, d.cfg.DefaultFloor); ok {
					st.CurrentLevel = int32(f)
					st.XMm = int32(col * d.cfg.CellMM)
					st.YMm = int32(row * d.cfg.CellMM)
				}
			}
			d.stateMu.Unlock()

			if comp.Status != 1 {
				return fail("SHUTTLE_REJECTED", fmt.Errorf("shuttle returned status=%d at %s", comp.Status, comp.QRCode), false)
			}
			return &pb.CommandEvent{
				CommandId: cmd.CommandId,
				Status:    "DONE",
				State:     st,
			}, false
		}
	}
}

func (d *Driver) buildMissionSteps(cmd *pb.Command) ([]string, error) {
	var addr targetAddress
	if err := json.Unmarshal(cmd.TargetAddressJson, &addr); err != nil {
		return nil, err
	}

	finalTask := 15 // STOP
	switch cmd.Action {
	case "PICK":
		finalTask = 11
	case "PLACE":
		finalTask = 12
	}

	curFloor := d.cfg.DefaultFloor
	curCol, curRow := 0, 0
	hasCur := false
	d.stateMu.RLock()
	if d.lastInfo != nil {
		if f, c, r, ok := parseQR(d.lastInfo.QRCode, d.cfg.DefaultFloor); ok {
			curFloor, curCol, curRow, hasCur = f, c, r, true
		}
	}
	d.stateMu.RUnlock()

	// Case 1: Explicit A* path from WCS
	if len(addr.Path) > 0 {
		steps := make([]string, 0, len(addr.Path))
		prevCol, prevRow := curCol, curRow
		for i, n := range addr.Path {
			f, col, row, ok := parseQR(n.Code, curFloor)
			if !ok {
				f = curFloor
				if n.Z > 0 {
					f = int(math.Round(float64(n.Z)/1000.0)) + 1
				}
				col = int(math.Round(float64(n.X) / float64(d.cfg.CellMM)))
				row = int(math.Round(float64(n.Y) / float64(d.cfg.CellMM)))
			}
			dir := directionBetween(prevCol, prevRow, col, row)
			task := 10
			if i == len(addr.Path)-1 {
				task = finalTask
			}
			steps = append(steps, fmt.Sprintf("%s>%d:%d", formatQR(f, col, row), dir, task))
			prevCol, prevRow = col, row
		}
		return steps, nil
	}

	// Case 2: Target QR / (col,row) / (x,y) -> generate L-shaped path from current QR
	var targetFloor, targetCol, targetRow int
	switch {
	case addr.QRCode != "":
		var ok bool
		targetFloor, targetCol, targetRow, ok = parseQR(addr.QRCode, curFloor)
		if !ok {
			return nil, fmt.Errorf("invalid qr_code %q", addr.QRCode)
		}
	case addr.Col != nil && addr.Row != nil:
		targetCol = *addr.Col
		targetRow = *addr.Row
		targetFloor = curFloor
		if addr.Floor != nil && *addr.Floor > 0 {
			targetFloor = *addr.Floor
		}
	case addr.X != nil && addr.Y != nil:
		targetCol = int(math.Round(float64(*addr.X) / float64(d.cfg.CellMM)))
		targetRow = int(math.Round(float64(*addr.Y) / float64(d.cfg.CellMM)))
		targetFloor = curFloor
		if addr.Z != nil && *addr.Z > 0 {
			targetFloor = int(math.Round(float64(*addr.Z)/1000.0)) + 1
		}
	default:
		return nil, fmt.Errorf("no target coordinates provided")
	}

	if !hasCur || (curCol == targetCol && curRow == targetRow) {
		return []string{fmt.Sprintf("%s>1:%d", formatQR(targetFloor, targetCol, targetRow), finalTask)}, nil
	}

	steps := make([]string, 0)
	c, r := curCol, curRow
	for r != targetRow {
		nextR := r + 1
		dir := 1
		if r > targetRow {
			nextR = r - 1
			dir = 3
		}
		r = nextR
		steps = append(steps, fmt.Sprintf("%s>%d:10", formatQR(targetFloor, c, r), dir))
	}
	for c != targetCol {
		nextC := c + 1
		dir := 2
		if c > targetCol {
			nextC = c - 1
			dir = 4
		}
		c = nextC
		steps = append(steps, fmt.Sprintf("%s>%d:10", formatQR(targetFloor, c, r), dir))
	}
	if len(steps) > 0 {
		last := steps[len(steps)-1]
		idx := strings.LastIndex(last, ":")
		steps[len(steps)-1] = fmt.Sprintf("%s:%d", last[:idx], finalTask)
	}
	return steps, nil
}

func formatQR(floor, col, row int) string {
	if floor <= 0 {
		return fmt.Sprintf("X%04dY%04d", col, row)
	}
	return fmt.Sprintf("%dX%04dY%04d", floor, col, row)
}

func parseQR(code string, fallbackFloor int) (floor, col, row int, ok bool) {
	m := qrRegex.FindStringSubmatch(strings.TrimSpace(code))
	if len(m) != 4 {
		return 0, 0, 0, false
	}
	floor = fallbackFloor
	if m[1] != "" {
		if f, err := strconv.Atoi(m[1]); err == nil && f > 0 {
			floor = f
		}
	}
	c, err1 := strconv.Atoi(m[2])
	r, err2 := strconv.Atoi(m[3])
	if err1 != nil || err2 != nil {
		return 0, 0, 0, false
	}
	return floor, c, r, true
}

func directionBetween(x1, y1, x2, y2 int) int {
	dx, dy := x2-x1, y2-y1
	if math.Abs(float64(dx)) >= math.Abs(float64(dy)) {
		if dx < 0 {
			return 4 // Left
		}
		return 2 // Right
	}
	if dy < 0 {
		return 3 // Back
	}
	return 1 // Forward
}

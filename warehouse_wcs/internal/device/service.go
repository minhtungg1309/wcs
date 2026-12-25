package device

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/ports"
)

// Service owns WCS device registration, transport resolution and selection.
type Service struct {
	execRepo ports.DeviceRepository
	mapRepo  ports.MapRepository
	txMgr    ports.TxManager
	adapters ports.DeviceAdapterResolver
	states   ports.DeviceStateReader
}

func NewService(execRepo ports.DeviceRepository, mapRepo ports.MapRepository, txMgr ports.TxManager, adapters ports.DeviceAdapterResolver, states ports.DeviceStateReader) *Service {
	return &Service{execRepo: execRepo, mapRepo: mapRepo, txMgr: txMgr, adapters: adapters, states: states}
}

// =============================================================================
// DEVICES
// =============================================================================

type UpsertDeviceInput struct {
	AreaID       uuid.UUID          `json:"area_id" binding:"required"`
	SN           string             `json:"sn" binding:"required"`
	Name         string             `json:"name" binding:"required"`
	DeviceClass  domain.DeviceClass `json:"device_class" binding:"required"`
	ControlMode  string             `json:"control_mode"`
	ConnectType  string             `json:"connect_type"`
	Vendor       string             `json:"vendor"`
	Model        string             `json:"model"`
	Transport    string             `json:"transport"`
	Driver       string             `json:"driver"`
	Endpoint     *string            `json:"endpoint,omitempty"`
	Mode         string             `json:"mode"`
	Capabilities []string           `json:"capabilities,omitempty"`
	MaxWeightKG  *float64           `json:"max_weight_kg,omitempty"`
	Config       json.RawMessage    `json:"config,omitempty" swaggertype:"object"`
	IsEnabled    *bool              `json:"is_enabled,omitempty"`
}

func (s *Service) ListDevices(ctx context.Context, siteID uuid.UUID) ([]domain.DeviceWithRuntime, error) {
	entries, err := s.execRepo.ListDevicesBySite(ctx, siteID)
	if err != nil || s.states == nil {
		return entries, err
	}
	devices := make([]domain.Device, 0, len(entries))
	for _, entry := range entries {
		devices = append(devices, entry.Device)
	}
	states := s.states.Read(ctx, devices)
	for i := range entries {
		entry := &entries[i]
		snap, ok := states[entry.Device.SN]
		if !ok {
			if entry.Runtime != nil && time.Since(entry.Runtime.LastHeartbeatAt) > 5*time.Second {
				entry.Runtime.OnlineState = "OFFLINE"
			}
			continue
		}
		if entry.Runtime == nil {
			entry.Runtime = &domain.DeviceRuntime{DeviceID: entry.Device.ID}
		}
		rt := entry.Runtime
		rt.OnlineState = "OFFLINE"
		if snap.Online {
			rt.OnlineState = "ONLINE"
		}
		if snap.OpState != "" {
			rt.OpState = snap.OpState
		}
		rt.X, rt.Y, rt.Z = snap.X, snap.Y, snap.Z
		if snap.LoadKnown {
			rt.HasLoad = snap.HasLoad
		}
		if snap.BatteryPct != nil {
			rt.BatteryPct = int16(*snap.BatteryPct)
		}
		rt.LastHeartbeatAt = snap.LastObservedAt
		rt.RawState, _ = json.Marshal(map[string]any{"station": snap.Station, "current_level": snap.CurrentLevel, "load_code": snap.LoadCode, "active_cmd_id": snap.ActiveCmdID, "last_done_cmd": snap.LastDoneCmdID})
	}
	return entries, nil
}

func (s *Service) UpsertDevice(ctx context.Context, siteID uuid.UUID, in UpsertDeviceInput) (domain.DeviceWithRuntime, error) {
	sn := strings.TrimSpace(in.SN)
	name := strings.TrimSpace(in.Name)
	if sn == "" || name == "" {
		return domain.DeviceWithRuntime{}, fmt.Errorf("%w: sn and name are required", domain.ErrInvalidInput)
	}
	area, err := s.mapRepo.GetOperationalAreaByID(ctx, in.AreaID)
	if err != nil {
		return domain.DeviceWithRuntime{}, err
	}
	if area.SiteID != siteID {
		return domain.DeviceWithRuntime{}, fmt.Errorf("%w: area does not belong to site", domain.ErrInvalidInput)
	}

	ctrl := in.ControlMode
	if ctrl == "" {
		ctrl = "DIRECT"
	}
	connType := in.ConnectType
	if connType == "" {
		connType = "CLIENT"
	}
	vendor := in.Vendor
	if vendor == "" {
		vendor = "GENERIC"
	}
	model := in.Model
	if model == "" {
		model = "GENERIC"
	}
	mode := in.Mode
	if mode == "" {
		mode = "SIM"
	}
	if mode != "SIM" && mode != "REAL" {
		return domain.DeviceWithRuntime{}, fmt.Errorf("%w: invalid device mode", domain.ErrInvalidInput)
	}
	transport := in.Transport
	if transport == "" {
		if mode == "SIM" {
			transport = "SIM"
		} else {
			transport = "TCP"
		}
	}
	driver := in.Driver
	if driver == "" {
		driver = "gateway_grpc"
		if mode == "SIM" && (in.Endpoint == nil || strings.TrimSpace(*in.Endpoint) == "") {
			settings := map[string]any{}
			if len(in.Config) > 0 && json.Unmarshal(in.Config, &settings) != nil {
				return domain.DeviceWithRuntime{}, fmt.Errorf("%w: invalid device config", domain.ErrInvalidInput)
			}
			if settings == nil {
				settings = map[string]any{}
			}
			switch in.DeviceClass {
			case domain.DeviceClassCarrier:
				settings["simulation_profile"] = "virtual_amr"
			case domain.DeviceClassLifter:
				settings["simulation_profile"] = "virtual_tower"
			default:
				return domain.DeviceWithRuntime{}, fmt.Errorf("%w: no default simulation profile for class %s", domain.ErrInvalidInput, in.DeviceClass)
			}
			in.Config, _ = json.Marshal(settings)
		}
	}
	enabled := true
	if in.IsEnabled != nil {
		enabled = *in.IsEnabled
	}

	definition := domain.Device{
		ID:           uuid.New(),
		SiteID:       siteID,
		AreaID:       in.AreaID,
		SN:           sn,
		Name:         name,
		DeviceClass:  in.DeviceClass,
		ControlMode:  ctrl,
		ConnectType:  connType,
		Vendor:       vendor,
		Model:        model,
		Transport:    transport,
		Driver:       driver,
		Endpoint:     in.Endpoint,
		Mode:         mode,
		Capabilities: in.Capabilities,
		MaxWeightKG:  in.MaxWeightKG,
		Config:       in.Config,
		IsEnabled:    enabled,
	}
	environment := "PRODUCTION"
	if mode == "SIM" {
		environment = "SIMULATION"
	}
	if _, err := s.adapters.Resolve(definition, environment); err != nil {
		return domain.DeviceWithRuntime{}, err
	}
	var saved domain.Device
	var rt domain.DeviceRuntime
	err = s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		var err error
		saved, err = s.execRepo.UpsertDevice(txCtx, definition)
		if err != nil {
			return err
		}
		entries, err := s.execRepo.ListDevicesBySite(txCtx, siteID)
		if err != nil {
			return err
		}
		for _, entry := range entries {
			if entry.Device.ID == saved.ID && entry.Runtime != nil {
				rt = *entry.Runtime
				return nil
			}
		}
		rt = domain.DeviceRuntime{
			DeviceID:    saved.ID,
			OnlineState: "OFFLINE",
			OpState:     "IDLE",
			BatteryPct:  0,
			RawState:    json.RawMessage(`{}`),
		}
		return s.execRepo.UpsertDeviceRuntime(txCtx, rt)
	})
	if err != nil {
		return domain.DeviceWithRuntime{}, err
	}
	return domain.DeviceWithRuntime{Device: saved, Runtime: &rt}, nil
}

// QueryDeviceState reads observed state from the selected device adapter.
func (s *Service) QueryDeviceState(ctx context.Context, siteID, deviceID uuid.UUID) (ports.DeviceSnapshot, error) {
	devices, err := s.execRepo.ListDevicesBySite(ctx, siteID)
	if err != nil {
		return ports.DeviceSnapshot{}, err
	}
	for _, entry := range devices {
		dev := entry.Device
		if dev.ID != deviceID {
			continue
		}
		if s.states != nil {
			if snap, ok := s.states.Read(ctx, []domain.Device{dev})[dev.SN]; ok {
				return snap, nil
			}
		}
		environment := "PRODUCTION"
		if dev.Mode == "SIM" {
			environment = "SIMULATION"
		}
		adapter, err := s.adapters.Resolve(dev, environment)
		if err != nil {
			return ports.DeviceSnapshot{}, err
		}
		return adapter.QueryState(ctx, dev)

	}
	return ports.DeviceSnapshot{}, domain.ErrNotFound
}

func (s *Service) DeleteDevice(ctx context.Context, siteID, deviceID uuid.UUID) error {
	return s.execRepo.DeleteDevice(ctx, siteID, deviceID)
}

func deviceServedStations(dev domain.Device) []string {
	if len(dev.Config) == 0 {
		return nil
	}
	var cfg struct {
		ServedStationCodes []string `json:"served_station_codes"`
		StationCodes       []string `json:"station_codes"`
		StationCode        string   `json:"station_code"`
		HomeStationCode    string   `json:"home_station_code"`
	}
	if err := json.Unmarshal(dev.Config, &cfg); err != nil {
		return nil
	}
	seen := make(map[string]struct{})
	var out []string
	add := func(s string) {
		s = strings.TrimSpace(s)
		if s == "" {
			return
		}
		if _, ok := seen[s]; !ok {
			seen[s] = struct{}{}
			out = append(out, s)
		}
	}
	for _, c := range cfg.ServedStationCodes {
		add(c)
	}
	for _, c := range cfg.StationCodes {
		add(c)
	}
	add(cfg.StationCode)
	add(cfg.HomeStationCode)
	return out
}

func deviceServesAnyStation(dev domain.Device, stationSet map[string]struct{}) bool {
	if len(stationSet) == 0 {
		return false
	}
	for _, code := range deviceServedStations(dev) {
		if _, ok := stationSet[code]; ok {
			return true
		}
	}
	return false
}

func (s *Service) SelectForEndpoints(ctx context.Context, siteID, areaID uuid.UUID, jobEnv string, preferCarrier bool, fromStations, toStations []string) (domain.Device, ports.DeviceAdapter, error) {
	if len(fromStations) == 0 || len(toStations) == 0 {
		merged := append(append([]string(nil), fromStations...), toStations...)
		return s.Select(ctx, siteID, areaID, jobEnv, preferCarrier, merged...)
	}

	expectedMode := "REAL"
	if jobEnv == "SIMULATION" {
		expectedMode = "SIM"
	}
	desiredClass := domain.DeviceClassLifter
	if preferCarrier {
		desiredClass = domain.DeviceClassCarrier
	}

	devs, err := s.execRepo.ListDevicesBySite(ctx, siteID)
	if err != nil {
		return domain.Device{}, nil, err
	}

	fromSet := make(map[string]struct{}, len(fromStations))
	for _, c := range fromStations {
		if c = strings.TrimSpace(c); c != "" {
			fromSet[c] = struct{}{}
		}
	}
	toSet := make(map[string]struct{}, len(toStations))
	for _, c := range toStations {
		if c = strings.TrimSpace(c); c != "" {
			toSet[c] = struct{}{}
		}
	}

	// Pass 1: Match device of desiredClass serving BOTH pick and place endpoints.
	// Pass 2: Match any device class explicitly configured to serve BOTH endpoints (e.g. mixed shuttle/AMR handoff).
	for _, matchClass := range []bool{true, false} {
		var matchedAny bool
		for _, entry := range devs {
			dev := entry.Device
			if dev.Mode != expectedMode {
				continue
			}
			if matchClass && dev.DeviceClass != desiredClass {
				continue
			}
			if !deviceServesAnyStation(dev, fromSet) || !deviceServesAnyStation(dev, toSet) {
				continue
			}
			matchedAny = true
			if !dev.IsEnabled {
				continue
			}
			if adapter, err := s.adapters.Resolve(dev, jobEnv); err == nil {
				return dev, adapter, nil
			}
		}
		if matchedAny {
			return domain.Device{}, nil, fmt.Errorf("no enabled device/adapter serving both from=%v and to=%v", fromStations, toStations)
		}
	}

	// Fallback to legacy single-list selection (e.g. devices without per-station config)
	return s.Select(ctx, siteID, areaID, jobEnv, preferCarrier, fromStations...)
}

func (s *Service) Select(ctx context.Context, siteID, areaID uuid.UUID, jobEnv string, preferCarrier bool, stationCodes ...string) (domain.Device, ports.DeviceAdapter, error) {
	expectedMode := "REAL"
	if jobEnv == "SIMULATION" {
		expectedMode = "SIM"
	}
	desiredClass := domain.DeviceClassLifter
	if preferCarrier {
		desiredClass = domain.DeviceClassCarrier
	}

	devs, err := s.execRepo.ListDevicesBySite(ctx, siteID)
	if err != nil {
		return domain.Device{}, nil, err
	}

	// Priority 1: Match device explicitly bound to any candidate station/shaft (e.g. C2 -> Lifter M1, J2 -> Lifter M2),
	// independent of operational area so multiple lifters can share one floor/area map.
	if len(stationCodes) > 0 {
		stationSet := make(map[string]struct{}, len(stationCodes))
		for _, code := range stationCodes {
			code = strings.TrimSpace(code)
			if code != "" {
				stationSet[code] = struct{}{}
			}
		}
		var stationMatched bool
		for _, entry := range devs {
			dev := entry.Device
			if dev.Mode != expectedMode || dev.DeviceClass != desiredClass {
				continue
			}
			if !deviceServesAnyStation(dev, stationSet) {
				continue
			}
			stationMatched = true
			if !dev.IsEnabled {
				continue
			}
			if adapter, err := s.adapters.Resolve(dev, jobEnv); err == nil {
				return dev, adapter, nil
			}
		}
		if stationMatched {
			return domain.Device{}, nil, fmt.Errorf("no valid Gateway connection for %s serving stations %v", desiredClass, stationCodes)
		}
	}

	// Priority 2: Fallback to area-level selection (legacy / unmapped devices).
	var matching bool
	for _, entry := range devs {
		dev := entry.Device
		if dev.Mode != expectedMode || dev.AreaID != areaID || dev.DeviceClass != desiredClass {
			continue
		}
		matching = true
		if !dev.IsEnabled {
			continue
		}
		if adapter, err := s.adapters.Resolve(dev, jobEnv); err == nil {
			return dev, adapter, nil
		}
	}
	if matching {
		return domain.Device{}, nil, fmt.Errorf("no valid Gateway connection for eligible %s in area %s", desiredClass, areaID)
	}

	if jobEnv != "SIMULATION" {
		return domain.Device{}, nil, fmt.Errorf("no enabled REAL device registered for area %s", areaID)
	}

	site, err := s.mapRepo.GetSiteByID(ctx, siteID)
	if err != nil {
		return domain.Device{}, nil, err
	}

	in := UpsertDeviceInput{
		AreaID:       areaID,
		SN:           "SIM-LIFTER-" + areaID.String(),
		Name:         fmt.Sprintf("Virtual Tower Lifter (%s)", site.SiteCode),
		DeviceClass:  domain.DeviceClassLifter,
		Transport:    "SIM",
		Driver:       "gateway_grpc",
		Mode:         "SIM",
		Capabilities: []string{"PICK", "PLACE", "DOUBLE_DEEP"},
		Config:       json.RawMessage(`{"simulation_profile":"virtual_tower","level_travel_ms":400,"pick_place_ms":800,"ack_timeout_ms":3000,"exec_timeout_ms":30000}`),
	}
	if preferCarrier {
		in = UpsertDeviceInput{
			AreaID:       areaID,
			SN:           "SIM-AMR-" + areaID.String(),
			Name:         fmt.Sprintf("Virtual Floor AMR (%s)", site.SiteCode),
			DeviceClass:  domain.DeviceClassCarrier,
			Transport:    "SIM",
			Driver:       "gateway_grpc",
			Mode:         "SIM",
			Capabilities: []string{"PICK", "PLACE", "FLOOR_AMR"},
			Config:       json.RawMessage(`{"simulation_profile":"virtual_amr","velocity_mms":2000,"pick_place_ms":600,"exec_timeout_ms":60000}`),
		}
	}

	created, err := s.UpsertDevice(ctx, siteID, in)
	if err != nil {
		return domain.Device{}, nil, err
	}
	adapter, err := s.adapters.Resolve(created.Device, jobEnv)
	if err != nil {
		return domain.Device{}, nil, err
	}
	return created.Device, adapter, nil
}

package httpadapter_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.uber.org/zap"

	"warehouse_wcs/internal/device"
	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/engine"
	"warehouse_wcs/internal/execution"
	"warehouse_wcs/internal/infra/postgres"
	httpadapter "warehouse_wcs/internal/integration/http"
	"warehouse_wcs/internal/mapspace"
	"warehouse_wcs/internal/ports"
)

// =============================================================================
// INDEPENDENT PER-DEVICE ADAPTER LEDGER FOR TWO-DEVICE HANDOFF TESTS
// =============================================================================

type handoffCmdLog struct {
	DeviceSN     string
	ActionType   string
	LocationCode string
	StationCode  string
	CommandID    string
	LoadCode     string
}

type simHandoffDeviceAdapter struct {
	mu                sync.Mutex
	sn                string
	logs              []handoffCmdLog
	byIdem            map[string]domain.CommandStatus
	disconnectAction  string        // e.g. "PLACE" or "PICK" -> drop after ACK once
	disconnectedOnce  bool
	holdAction        string        // e.g. "PICK" -> signal holdStartedCh and wait on holdReleaseCh
	holdStartedCh     chan struct{}
	holdReleaseCh     chan struct{}
	failAction        string
	failCode          string
	failMsg           string
}

func newSimHandoffDeviceAdapter(sn string) *simHandoffDeviceAdapter {
	return &simHandoffDeviceAdapter{
		sn:     sn,
		byIdem: make(map[string]domain.CommandStatus),
	}
}

func (a *simHandoffDeviceAdapter) DriverName() string { return "handoff_sim_" + a.sn }
func (a *simHandoffDeviceAdapter) Mode() string       { return "SIM" }
func (a *simHandoffDeviceAdapter) CancelCommand(_ context.Context, _ domain.Device, _ string) error {
	return nil
}
func (a *simHandoffDeviceAdapter) QueryState(_ context.Context, dev domain.Device) (ports.DeviceSnapshot, error) {
	return ports.DeviceSnapshot{DeviceSN: dev.SN, Online: true, OpState: "IDLE"}, nil
}

func (a *simHandoffDeviceAdapter) Logs() []handoffCmdLog {
	a.mu.Lock()
	defer a.mu.Unlock()
	out := make([]handoffCmdLog, len(a.logs))
	copy(out, a.logs)
	return out
}

func (a *simHandoffDeviceAdapter) CountAction(action string) int {
	a.mu.Lock()
	defer a.mu.Unlock()
	n := 0
	for _, l := range a.logs {
		if l.ActionType == action {
			n++
		}
	}
	return n
}

func (a *simHandoffDeviceAdapter) CountLoadAction(loadCode, action string) int {
	a.mu.Lock()
	defer a.mu.Unlock()
	n := 0
	for _, l := range a.logs {
		if l.LoadCode == loadCode && l.ActionType == action {
			n++
		}
	}
	return n
}

func (a *simHandoffDeviceAdapter) ExecuteCommand(
	_ context.Context,
	dev domain.Device,
	cmd domain.Command,
	loadCode string,
	onAck func(ports.CommandAck),
	_ func(ports.DeviceProgress),
) (ports.CommandReceipt, error) {
	var addr map[string]any
	_ = json.Unmarshal(cmd.TargetAddress, &addr)
	locCode, _ := addr["location_code"].(string)
	stCode, _ := addr["station_code"].(string)

	a.mu.Lock()
	a.logs = append(a.logs, handoffCmdLog{
		DeviceSN:     dev.SN,
		ActionType:   cmd.ActionType,
		LocationCode: locCode,
		StationCode:  stCode,
		CommandID:    cmd.ID.String(),
		LoadCode:     loadCode,
	})
	a.byIdem[cmd.IdempotencyKey] = domain.CmdStatusDone
	shouldDisconnect := a.disconnectAction == cmd.ActionType && !a.disconnectedOnce
	if shouldDisconnect {
		a.disconnectedOnce = true
	}
	shouldFail := a.failAction == cmd.ActionType
	failCode, failMsg := a.failCode, a.failMsg
	var startCh, relCh chan struct{}
	if a.holdAction == cmd.ActionType && a.holdReleaseCh != nil {
		startCh = a.holdStartedCh
		relCh = a.holdReleaseCh
		a.holdStartedCh = nil
		a.holdReleaseCh = nil
	}
	a.mu.Unlock()

	if shouldFail {
		return ports.CommandReceipt{
			CommandID:    cmd.ID.String(),
			DeviceSN:     dev.SN,
			Status:       domain.CmdStatusFailed,
			ErrorCode:    failCode,
			ErrorMessage: failMsg,
			ObservedAt:   time.Now().UTC(),
		}, nil
	}
	if onAck != nil {
		onAck(ports.CommandAck{CommandID: cmd.ID.String(), Accepted: true, AckedAt: time.Now().UTC()})
	}
	if startCh != nil {
		close(startCh)
	}
	if relCh != nil {
		<-relCh
	}
	if shouldDisconnect {
		return ports.CommandReceipt{}, fmt.Errorf("connection dropped after %s accepted %s on %s", dev.SN, cmd.ActionType, locCode)
	}
	return ports.CommandReceipt{
		CommandID:    cmd.ID.String(),
		DeviceSN:     dev.SN,
		Status:       domain.CmdStatusDone,
		CurrentLevel: 1,
		LoadCode:     loadCode,
		ObservedAt:   time.Now().UTC(),
	}, nil
}

type multiDeviceAdapterResolver struct {
	bySN map[string]ports.DeviceAdapter
}

func (r multiDeviceAdapterResolver) Resolve(dev domain.Device, _ string) (ports.DeviceAdapter, error) {
	if a, ok := r.bySN[dev.SN]; ok {
		return a, nil
	}
	return nil, fmt.Errorf("no adapter registered for device %s", dev.SN)
}

// =============================================================================
// TWO-DEVICE BUFFER HANDOFF TEST HARNESS (REAL POSTGRESQL + REAL HTTP API)
// =============================================================================

type handoffTestHarness struct {
	t          *testing.T
	pool       *pgxpool.Pool
	siteID     uuid.UUID
	areaID     uuid.UUID
	versionID  uuid.UUID
	devA       domain.Device
	devB       domain.Device
	adapterA   *simHandoffDeviceAdapter
	adapterB   *simHandoffDeviceAdapter
	execSvc    *execution.Service
	httpServer *httptest.Server
	execRepo   *postgres.ExecutionRepository
}

func newHandoffHarness(t *testing.T, pool *pgxpool.Pool) *handoffTestHarness {
	t.Helper()
	ctx := context.Background()
	txMgr := postgres.NewTxManager(pool)
	mapRepo := postgres.NewMapRepository(pool)
	execRepo := postgres.NewExecutionRepository(pool)
	wfRepo := postgres.NewWorkflowRepository(pool)
	leaseMgr := postgres.NewLeaseManager(pool)
	mapSvc := mapspace.NewService(mapRepo, txMgr)
	mapCache := engine.NewMapCache(mapSvc)

	suffix := uuid.NewString()[:8]
	snA := "DEV-A-" + suffix
	snB := "DEV-B-" + suffix
	adapterA := newSimHandoffDeviceAdapter(snA)
	adapterB := newSimHandoffDeviceAdapter(snB)
	resolver := multiDeviceAdapterResolver{
		bySN: map[string]ports.DeviceAdapter{
			snA: adapterA,
			snB: adapterB,
		},
	}

	deviceSvc := device.NewService(execRepo, mapRepo, txMgr, resolver, nil)
	execSvc := execution.NewService(execRepo, wfRepo, mapRepo, txMgr, resolver, deviceSvc, mapCache, leaseMgr, zap.NewNop())

	site, err := mapSvc.UpsertSite(ctx, mapspace.UpsertSiteInput{
		SiteCode:    "HANDOFF-" + suffix,
		Name:        "Two-Device Buffer Handoff Site " + suffix,
		Environment: domain.SiteEnvSimulation,
		Mode:        domain.SiteModeSimulation,
	})
	if err != nil {
		t.Fatalf("UpsertSite: %v", err)
	}

	area, err := mapSvc.UpsertOperationalArea(ctx, site.ID, mapspace.UpsertAreaInput{
		Code:          "HANDOFF-ZONE",
		Name:          "Buffer Handoff Area",
		AreaType:      domain.AreaTypeFreeSpace,
		DispatchOwner: domain.DispatchOwnerWCS, // step-by-step LOCK -> PICK -> PLACE -> RELEASE
	})
	if err != nil {
		t.Fatalf("UpsertOperationalArea: %v", err)
	}

	mv, _ := mapSvc.CreateDraftMapVersion(ctx, site.ID)
	sm, _ := mapSvc.UpsertSubMap(ctx, mv.ID, mapspace.UpsertSubMapInput{
		AreaID:           &area.ID,
		Code:             "F1",
		FloorNo:          1,
		CoordinateSystem: domain.CoordContinuousMM,
		WidthMM:          20000,
		HeightMM:         15000,
	})

	carrierClass := string(domain.DeviceClassCarrier)
	if err := mapSvc.SaveSubMapLayout(ctx, sm.ID, mapspace.SaveSubMapLayoutInput{
		Nodes: []mapspace.LayoutNodeInput{
			{Code: "N-A01", X: 1000, Y: 1000, Z: 0, PointType: "STORAGE"},
			{Code: "N-A02", X: 1000, Y: 3000, Z: 0, PointType: "STORAGE"},
			{Code: "N-BUF01", X: 5000, Y: 2000, Z: 0, PointType: "WAIT"},
			{Code: "N-PACK02", X: 9000, Y: 1000, Z: 0, PointType: "HANDOFF"},
			{Code: "N-PACK03", X: 9000, Y: 3000, Z: 0, PointType: "HANDOFF"},
		},
		Stations: []mapspace.LayoutStationInput{
			{Code: "ST-A01", AreaID: &area.ID, NodeCode: "N-A01", StationType: "WORKSTATION"},
			{Code: "ST-A02", AreaID: &area.ID, NodeCode: "N-A02", StationType: "WORKSTATION"},
			{Code: "ST-BUFFER-01", AreaID: &area.ID, NodeCode: "N-BUF01", StationType: "BUFFER"},
			{Code: "ST-PACK-02", AreaID: &area.ID, NodeCode: "N-PACK02", StationType: "HANDOFF"},
			{Code: "ST-PACK-03", AreaID: &area.ID, NodeCode: "N-PACK03", StationType: "HANDOFF"},
		},
		Bindings: []mapspace.LayoutBindingInput{
			{
				LocationCode: "A01", AreaID: &area.ID, LocationType: domain.LocationTypeStorage,
				BindingType: domain.BindingStation, PhysicalSlotRef: "SLOT:A01",
				AccessPoints: []mapspace.LayoutAccessPointInput{{AccessNodeCode: "N-A01", StationCode: "ST-A01", Operation: "BOTH", DeviceClass: &carrierClass, Priority: 1}},
			},
			{
				LocationCode: "A02", AreaID: &area.ID, LocationType: domain.LocationTypeStorage,
				BindingType: domain.BindingStation, PhysicalSlotRef: "SLOT:A02",
				AccessPoints: []mapspace.LayoutAccessPointInput{{AccessNodeCode: "N-A02", StationCode: "ST-A02", Operation: "BOTH", DeviceClass: &carrierClass, Priority: 1}},
			},
			{
				LocationCode: "BUFFER-01", AreaID: &area.ID, LocationType: domain.LocationTypeBuffer,
				BindingType: domain.BindingStation, PhysicalSlotRef: "SLOT:BUFFER-01",
				AccessPoints: []mapspace.LayoutAccessPointInput{{AccessNodeCode: "N-BUF01", StationCode: "ST-BUFFER-01", Operation: "BOTH", DeviceClass: &carrierClass, Priority: 1}},
			},
			{
				LocationCode: "PACK-02", AreaID: &area.ID, LocationType: domain.LocationTypeHandoff,
				BindingType: domain.BindingStation, PhysicalSlotRef: "SLOT:PACK-02",
				AccessPoints: []mapspace.LayoutAccessPointInput{{AccessNodeCode: "N-PACK02", StationCode: "ST-PACK-02", Operation: "BOTH", DeviceClass: &carrierClass, Priority: 1}},
			},
			{
				LocationCode: "PACK-03", AreaID: &area.ID, LocationType: domain.LocationTypeHandoff,
				BindingType: domain.BindingStation, PhysicalSlotRef: "SLOT:PACK-03",
				AccessPoints: []mapspace.LayoutAccessPointInput{{AccessNodeCode: "N-PACK03", StationCode: "ST-PACK-03", Operation: "BOTH", DeviceClass: &carrierClass, Priority: 1}},
			},
		},
	}); err != nil {
		t.Fatalf("SaveSubMapLayout: %v", err)
	}
	if _, _, err := mapSvc.PublishMapVersion(ctx, site.ID, mv.ID); err != nil {
		t.Fatalf("PublishMapVersion: %v", err)
	}

	// Register Device A (serves A01, A02, BUFFER-01) and Device B (serves BUFFER-01, PACK-02, PACK-03)
	dA, err := deviceSvc.UpsertDevice(ctx, site.ID, device.UpsertDeviceInput{
		AreaID:      area.ID,
		SN:          snA,
		Name:        "Device A (Zone 1 -> Buffer)",
		DeviceClass: domain.DeviceClassCarrier,
		Driver:      adapterA.DriverName(),
		Mode:        "SIM",
		Config:      json.RawMessage(`{"served_station_codes":["ST-A01","ST-A02","ST-BUFFER-01"]}`),
	})
	if err != nil {
		t.Fatalf("UpsertDevice A: %v", err)
	}
	dB, err := deviceSvc.UpsertDevice(ctx, site.ID, device.UpsertDeviceInput{
		AreaID:      area.ID,
		SN:          snB,
		Name:        "Device B (Buffer -> Pack)",
		DeviceClass: domain.DeviceClassCarrier,
		Driver:      adapterB.DriverName(),
		Mode:        "SIM",
		Config:      json.RawMessage(`{"served_station_codes":["ST-BUFFER-01","ST-PACK-02","ST-PACK-03"]}`),
	})
	if err != nil {
		t.Fatalf("UpsertDevice B: %v", err)
	}

	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), "DELETE FROM wcs.resource_leases WHERE resource_key LIKE $1 OR resource_key LIKE $2 OR resource_key IN ($3, $4)",
			"load:"+site.ID.String()+":%",
			"buffer:"+site.ID.String()+":%",
			"device:"+dA.Device.ID.String(),
			"device:"+dB.Device.ID.String(),
		)
		_ = mapSvc.DeleteSite(context.Background(), site.ID)
	})

	// Seed pallets P01 at A01 and P02 at A02
	slot1, loc1 := "SLOT:A01", "A01"
	slot2, loc2 := "SLOT:A02", "A02"
	_ = execRepo.UpsertLoadUnitRuntime(ctx, domain.LoadUnitRuntime{
		SiteID: site.ID, LoadUnitCode: "P01", LoadUnitType: "PALLET", HolderType: "LOCATION", PhysicalSlotRef: &slot1, LocationCode: &loc1,
	})
	_ = execRepo.UpsertLoadUnitRuntime(ctx, domain.LoadUnitRuntime{
		SiteID: site.ID, LoadUnitCode: "P02", LoadUnitType: "PALLET", HolderType: "LOCATION", PhysicalSlotRef: &slot2, LocationCode: &loc2,
	})

	api := httpadapter.NewServer(mapSvc, execSvc, deviceSvc, zap.NewNop(), httpadapter.Options{Mode: "release"})
	ts := httptest.NewServer(api.Routes())
	t.Cleanup(ts.Close)

	return &handoffTestHarness{
		t:          t,
		pool:       pool,
		siteID:     site.ID,
		areaID:     area.ID,
		versionID:  mv.ID,
		devA:       dA.Device,
		devB:       dB.Device,
		adapterA:   adapterA,
		adapterB:   adapterB,
		execSvc:    execSvc,
		httpServer: ts,
		execRepo:   execRepo,
	}
}

func (h *handoffTestHarness) restartWCS() (*execution.Service, *httptest.Server) {
	txMgr := postgres.NewTxManager(h.pool)
	mapRepo := postgres.NewMapRepository(h.pool)
	execRepo := postgres.NewExecutionRepository(h.pool)
	wfRepo := postgres.NewWorkflowRepository(h.pool)
	leaseMgr := postgres.NewLeaseManager(h.pool)
	mapSvc := mapspace.NewService(mapRepo, txMgr)
	mapCache := engine.NewMapCache(mapSvc)
	resolver := multiDeviceAdapterResolver{
		bySN: map[string]ports.DeviceAdapter{
			h.devA.SN: h.adapterA,
			h.devB.SN: h.adapterB,
		},
	}
	deviceSvc := device.NewService(execRepo, mapRepo, txMgr, resolver, nil)
	execSvc := execution.NewService(execRepo, wfRepo, mapRepo, txMgr, resolver, deviceSvc, mapCache, leaseMgr, zap.NewNop())
	api := httpadapter.NewServer(mapSvc, execSvc, deviceSvc, zap.NewNop(), httpadapter.Options{Mode: "release"})
	ts := httptest.NewServer(api.Routes())
	h.t.Cleanup(ts.Close)
	return execSvc, ts
}

// =============================================================================
// FIRST TEST (PER PLAN): HOLD A's PLACE -> B GETS 0 COMMANDS -> VERIFY DONE -> B RUNS PICK+PLACE ONCE
// =============================================================================

func TestPG_Handoff_HoldAPlace_ThenVerifyDone_BRunsPickAndPlaceOnce(t *testing.T) {
	pool := openTestPG(t)
	h := newHandoffHarness(t, pool)
	h.adapterA.disconnectAction = "PLACE" // drop response right after A accepts PLACE at BUFFER-01

	execID := "EXEC-HO-HOLD-A-" + uuid.NewString()[:8]
	createTwoLegPalletTask(t, h.httpServer.URL, h.siteID, execID)

	// Wait until M1 enters PENDING_VERIFICATION (A's PLACE outcome uncertain)
	det := pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusPendingVerification)
	if det.PendingVerification == nil || det.PendingVerification.ExternalMovementID != "M1" {
		t.Fatalf("expected M1 pending verification, got %+v", det.PendingVerification)
	}
	// While A's PLACE is unverified, B MUST receive 0 commands!
	if len(h.adapterB.Logs()) != 0 {
		t.Fatalf("expected Device B to receive 0 commands while A's PLACE is unverified, got %+v", h.adapterB.Logs())
	}
	if h.adapterA.CountAction("PICK") != 1 || h.adapterA.CountAction("PLACE") != 1 {
		t.Fatalf("expected A PICK=1 PLACE=1, got %+v", h.adapterA.Logs())
	}

	// Verify A's PLACE as COMPLETED -> B must receive exactly 1 PICK from BUFFER-01 and 1 PLACE at PACK-02
	st, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/executions/%s/movements/M1/verify", h.httpServer.URL, execID), execution.VerifyMovementInput{
		Outcome: "COMPLETED",
		Source:  "OPERATOR",
		Note:    "A placed P01 onto BUFFER-01",
	})
	if st != http.StatusOK {
		t.Fatalf("verify M1 HTTP %d", st)
	}

	finalDet := pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusCompleted)
	if finalDet.Movements[0].Status != "COMPLETED" || finalDet.Movements[1].Status != "COMPLETED" {
		t.Fatalf("expected both movements COMPLETED, got %+v", finalDet.Movements)
	}
	if h.adapterA.CountAction("PICK") != 1 || h.adapterA.CountAction("PLACE") != 1 {
		t.Fatalf("A must not receive extra commands, got %+v", h.adapterA.Logs())
	}
	bLogs := h.adapterB.Logs()
	if h.adapterB.CountAction("PICK") != 1 || h.adapterB.CountAction("PLACE") != 1 {
		t.Fatalf("expected B to receive exactly 1 PICK and 1 PLACE, got %+v", bLogs)
	}
	// Verify B picked from BUFFER-01 and placed at PACK-02
	for _, l := range bLogs {
		if l.ActionType == "PICK" && l.LocationCode != "BUFFER-01" {
			t.Fatalf("expected B PICK at BUFFER-01, got %+v", l)
		}
		if l.ActionType == "PLACE" && l.LocationCode != "PACK-02" {
			t.Fatalf("expected B PLACE at PACK-02, got %+v", l)
		}
	}
	if loc := getPalletLocation(t, h.httpServer.URL, h.siteID, "P01"); loc != "PACK-02" {
		t.Fatalf("expected P01 at PACK-02, got %q", loc)
	}
}

// =============================================================================
// VALIDATION: INVALID HANDOFF CHAIN REJECTED BEFORE ANY ADAPTER COMMAND
// =============================================================================

func TestPG_Handoff_Validation_RejectsInvalidChainAndAllowsIndependentMovements(t *testing.T) {
	pool := openTestPG(t)
	h := newHandoffHarness(t, pool)

	// 1. Same pallet P01 but M2 starts from A02 instead of BUFFER-01 -> 400 Bad Request
	st1, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/sites/%s/executions", h.httpServer.URL, h.siteID), execution.CreateExecutionInput{
		ExecutionID:  "EXEC-BAD-BUF-" + uuid.NewString()[:6],
		PlanningMode: "EXPLICIT_PLAN",
		LoadUnitCode: "P01",
		Movements: []execution.MovementPlanInput{
			{MovementID: "M1", LoadUnitCode: "P01", FromLocationID: "A01", ToLocationID: "BUFFER-01"},
			{MovementID: "M2", LoadUnitCode: "P01", FromLocationID: "A02", ToLocationID: "PACK-02"},
		},
	})
	if st1 != http.StatusBadRequest {
		t.Fatalf("expected 400 for mismatched buffer binding, got %d", st1)
	}

	// 2. Buffer handoff at BUFFER-01 but different pallet code (P01 vs P02) -> 400 Bad Request
	st2, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/sites/%s/executions", h.httpServer.URL, h.siteID), execution.CreateExecutionInput{
		ExecutionID:  "EXEC-BAD-PALLET-" + uuid.NewString()[:6],
		PlanningMode: "EXPLICIT_PLAN",
		LoadUnitCode: "P01",
		Movements: []execution.MovementPlanInput{
			{MovementID: "M1", LoadUnitCode: "P01", FromLocationID: "A01", ToLocationID: "BUFFER-01"},
			{MovementID: "M2", LoadUnitCode: "P02", FromLocationID: "BUFFER-01", ToLocationID: "PACK-02"},
		},
	})
	if st2 != http.StatusBadRequest {
		t.Fatalf("expected 400 for pallet mismatch at buffer, got %d", st2)
	}

	// Zero commands sent to either adapter
	if len(h.adapterA.Logs()) != 0 || len(h.adapterB.Logs()) != 0 {
		t.Fatalf("invalid payloads must not dispatch any adapter command")
	}

	// 3. Independent movements (different pallets, not chaining through buffer) -> 201 Created
	indExecID := "EXEC-IND-" + uuid.NewString()[:6]
	st3, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/sites/%s/executions", h.httpServer.URL, h.siteID), execution.CreateExecutionInput{
		ExecutionID:  indExecID,
		PlanningMode: "EXPLICIT_PLAN",
		LoadUnitCode: "P01",
		Movements: []execution.MovementPlanInput{
			{MovementID: "M1", LoadUnitCode: "P01", FromLocationID: "A01", ToLocationID: "A02"},
			{MovementID: "M2", LoadUnitCode: "P02", FromLocationID: "PACK-02", ToLocationID: "PACK-03"},
		},
	})
	if st3 != http.StatusCreated {
		t.Fatalf("expected 201 for independent movements, got %d", st3)
	}
	pollExecutionStatus(t, h.httpServer.URL, indExecID, domain.ExecStatusCompleted)
}

// =============================================================================
// HAPPY PATH: A (A01 -> BUFFER-01) THEN B (BUFFER-01 -> PACK-02)
// =============================================================================

func TestPG_Handoff_HappyPath_TwoDevices(t *testing.T) {
	pool := openTestPG(t)
	h := newHandoffHarness(t, pool)

	execID := "EXEC-HO-OK-" + uuid.NewString()[:8]
	createTwoLegPalletTask(t, h.httpServer.URL, h.siteID, execID)
	finalDet := pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusCompleted)

	if *finalDet.Movements[0].AssignedDeviceID != h.devA.ID {
		t.Fatalf("expected M1 assigned to Device A (%s), got %v", h.devA.ID, finalDet.Movements[0].AssignedDeviceID)
	}
	if *finalDet.Movements[1].AssignedDeviceID != h.devB.ID {
		t.Fatalf("expected M2 assigned to Device B (%s), got %v", h.devB.ID, finalDet.Movements[1].AssignedDeviceID)
	}
	if h.adapterA.CountAction("PICK") != 1 || h.adapterA.CountAction("PLACE") != 1 {
		t.Fatalf("expected A PICK=1 PLACE=1, got %+v", h.adapterA.Logs())
	}
	if h.adapterB.CountAction("PICK") != 1 || h.adapterB.CountAction("PLACE") != 1 {
		t.Fatalf("expected B PICK=1 PLACE=1, got %+v", h.adapterB.Logs())
	}
	if loc := getPalletLocation(t, h.httpServer.URL, h.siteID, "P01"); loc != "PACK-02" {
		t.Fatalf("expected P01 at PACK-02, got %q", loc)
	}
	var heldBuf int
	_ = pool.QueryRow(context.Background(), "SELECT COUNT(*) FROM wcs.resource_leases WHERE resource_key = $1", "buffer:"+h.siteID.String()+":SLOT:BUFFER-01").Scan(&heldBuf)
	if heldBuf != 0 {
		t.Fatalf("expected buffer lease released after handoff completion, got %d", heldBuf)
	}
}

// =============================================================================
// BUFFER CONTENTION: TWO JOBS COMPETING FOR BUFFER-01 SERIALIZE CLEANLY
// =============================================================================

func TestPG_Handoff_BufferContention_SecondJobWaitsUntilBPicksFirstPallet(t *testing.T) {
	pool := openTestPG(t)
	h := newHandoffHarness(t, pool)

	// Hold B's PICK on Job 1 so P01 occupies BUFFER-01 while Job 2 requests BUFFER-01
	releaseCh := make(chan struct{})
	h.adapterB.holdAction = "PICK"
	h.adapterB.holdStartedCh = make(chan struct{})
	h.adapterB.holdReleaseCh = releaseCh

	exec1 := "EXEC-CONT-1-" + uuid.NewString()[:6]
	exec2 := "EXEC-CONT-2-" + uuid.NewString()[:6]

	createTwoLegPalletTask(t, h.httpServer.URL, h.siteID, exec1)
	select {
	case <-h.adapterB.holdStartedCh:
	case <-time.After(3 * time.Second):
		t.Fatalf("Job 1 never reached B PICK at BUFFER-01")
	}

	// Submit Job 2 (P02: A02 -> BUFFER-01 -> PACK-03) while Job 1 still holds BUFFER-01
	st2, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/sites/%s/executions", h.httpServer.URL, h.siteID), execution.CreateExecutionInput{
		ExecutionID:  exec2,
		PlanningMode: "EXPLICIT_PLAN",
		LoadUnitCode: "P02",
		LoadUnitType: "PALLET",
		Movements: []execution.MovementPlanInput{
			{MovementID: "M1", Type: "TRANSFER", LoadUnitCode: "P02", FromLocationID: "A02", ToLocationID: "BUFFER-01"},
			{MovementID: "M2", Type: "TRANSFER", LoadUnitCode: "P02", FromLocationID: "BUFFER-01", ToLocationID: "PACK-03"},
		},
	})
	if st2 != http.StatusCreated {
		t.Fatalf("CreateExecution Job 2 HTTP %d", st2)
	}
	time.Sleep(150 * time.Millisecond)

	// Job 2 must NOT have sent PICK for P02 yet while Job 1 owns BUFFER-01!
	if h.adapterA.CountLoadAction("P02", "PICK") != 0 {
		t.Fatalf("Job 2 must wait for BUFFER-01 before A receives PICK for P02")
	}

	// Release Job 1's B PICK -> BUFFER-01 vacated & released -> Job 2 proceeds and completes!
	close(releaseCh)

	pollExecutionStatus(t, h.httpServer.URL, exec1, domain.ExecStatusCompleted)
	pollExecutionStatus(t, h.httpServer.URL, exec2, domain.ExecStatusCompleted)

	if loc1 := getPalletLocation(t, h.httpServer.URL, h.siteID, "P01"); loc1 != "PACK-02" {
		t.Fatalf("expected P01 at PACK-02, got %q", loc1)
	}
	if loc2 := getPalletLocation(t, h.httpServer.URL, h.siteID, "P02"); loc2 != "PACK-03" {
		t.Fatalf("expected P02 at PACK-03, got %q", loc2)
	}
}

// =============================================================================
// RECOVERY AT HANDOFF POINTS: RESTART AT BUFFER + B PICK DISCONNECT + DUPLICATE VERIFY
// =============================================================================

func TestPG_Handoff_RestartAfterAPlaces_AndBPickDisconnectRecovery(t *testing.T) {
	pool := openTestPG(t)
	ctx := context.Background()

	t.Run("restart_after_P01_at_BUFFER01_before_B_starts", func(t *testing.T) {
		h := newHandoffHarness(t, pool)
		h.adapterA.disconnectAction = "PLACE"
		h.execSvc.SetAutoResume(false) // simulate WCS stop right after confirming P01 at BUFFER-01

		execID := "EXEC-HO-RST-" + uuid.NewString()[:6]
		createTwoLegPalletTask(t, h.httpServer.URL, h.siteID, execID)
		pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusPendingVerification)

		st, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/executions/%s/movements/M1/verify", h.httpServer.URL, execID), execution.VerifyMovementInput{
			Outcome: "COMPLETED", Source: "OPERATOR", Note: "P01 confirmed at BUFFER-01",
		})
		if st != http.StatusOK {
			t.Fatalf("verify M1 HTTP %d", st)
		}
		if loc := getPalletLocation(t, h.httpServer.URL, h.siteID, "P01"); loc != "BUFFER-01" {
			t.Fatalf("expected P01 at BUFFER-01 before restart, got %q", loc)
		}

		// Restart WCS -> must preserve map_version_id and continue from M2 on Device B
		svc2, ts2 := h.restartWCS()
		if _, err := svc2.RecoverInterruptedExecutions(ctx); err != nil {
			t.Fatalf("RecoverInterruptedExecutions: %v", err)
		}
		finalDet := pollExecutionStatus(t, ts2.URL, execID, domain.ExecStatusCompleted)
		if finalDet.Job.MapVersionID != h.versionID {
			t.Fatalf("map_version_id changed across restart")
		}
		if h.adapterA.CountAction("PICK") != 1 || h.adapterB.CountAction("PICK") != 1 || h.adapterB.CountAction("PLACE") != 1 {
			t.Fatalf("unexpected counts A=%+v B=%+v", h.adapterA.Logs(), h.adapterB.Logs())
		}
	})

	t.Run("B_PICK_disconnect_keeps_buffer_then_verify_resumes_PLACE_on_same_B", func(t *testing.T) {
		h := newHandoffHarness(t, pool)
		h.adapterB.disconnectAction = "PICK" // B receives PICK at BUFFER-01, then WCS loses response

		execID := "EXEC-HO-BPICK-" + uuid.NewString()[:6]
		createTwoLegPalletTask(t, h.httpServer.URL, h.siteID, execID)
		det := pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusPendingVerification)
		if det.PendingVerification == nil || det.PendingVerification.ExternalMovementID != "M2" {
			t.Fatalf("expected M2 pending verification, got %+v", det.PendingVerification)
		}
		// Buffer reservation must STILL be held for this job while B's PICK is unverified
		var bufOwner string
		if err := pool.QueryRow(ctx, "SELECT owner_id FROM wcs.resource_leases WHERE resource_key = $1", "buffer:"+h.siteID.String()+":SLOT:BUFFER-01").Scan(&bufOwner); err != nil || bufOwner != execID {
			t.Fatalf("expected buffer still held by %s, got owner=%q err=%v", execID, bufOwner, err)
		}

		// Fire two concurrent verifications for B's PICK -> only one succeeds, duplicate gets 409 Conflict
		var wg sync.WaitGroup
		codes := make([]int, 2)
		for i := 0; i < 2; i++ {
			wg.Add(1)
			go func(idx int) {
				defer wg.Done()
				c, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/executions/%s/movements/M2/verify", h.httpServer.URL, execID), execution.VerifyMovementInput{
					Outcome: "COMPLETED", Source: fmt.Sprintf("OP-%d", idx+1), Note: "B confirmed PICK of P01",
				})
				codes[idx] = c
			}(i)
		}
		wg.Wait()
		okC, confC := 0, 0
		for _, c := range codes {
			if c == http.StatusOK {
				okC++
			} else if c == http.StatusConflict {
				confC++
			}
		}
		if okC != 1 || confC != 1 {
			t.Fatalf("expected one 200 and one 409 for duplicate B PICK verify, got %v", codes)
		}

		// B continues PLACE at PACK-02 using the SAME Device B; no extra PICK sent!
		finalDet := pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusCompleted)
		if *finalDet.Movements[1].AssignedDeviceID != h.devB.ID {
			t.Fatalf("expected M2 completed by same Device B")
		}
		if h.adapterB.CountAction("PICK") != 1 || h.adapterB.CountAction("PLACE") != 1 {
			t.Fatalf("expected B PICK=1 PLACE=1 (no duplicate), got %+v", h.adapterB.Logs())
		}
		if loc := getPalletLocation(t, h.httpServer.URL, h.siteID, "P01"); loc != "PACK-02" {
			t.Fatalf("expected P01 at PACK-02, got %q", loc)
		}
	})
}

// =============================================================================
// CANCEL WHILE P01 AT BUFFER -> RETAINS LOCATION & BUFFER OCCUPANCY
// =============================================================================

func TestPG_Handoff_CancelWhilePalletAtBuffer_RetainsOccupancy(t *testing.T) {
	pool := openTestPG(t)
	ctx := context.Background()
	h := newHandoffHarness(t, pool)

	// Hold B's PICK so P01 is confirmed at BUFFER-01 when cancel is requested
	releaseCh := make(chan struct{})
	h.adapterB.holdAction = "PICK"
	h.adapterB.holdStartedCh = make(chan struct{})
	h.adapterB.holdReleaseCh = releaseCh
	defer close(releaseCh)

	execID := "EXEC-HO-CANCEL-" + uuid.NewString()[:6]
	createTwoLegPalletTask(t, h.httpServer.URL, h.siteID, execID)

	select {
	case <-h.adapterB.holdStartedCh:
	case <-time.After(3 * time.Second):
		t.Fatalf("never reached B PICK while P01 at BUFFER-01")
	}

	st, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/executions/%s/cancel", h.httpServer.URL, execID), nil)
	if st != http.StatusOK {
		t.Fatalf("cancel HTTP %d", st)
	}

	// Verify P01 stays at BUFFER-01 in load_unit_runtime and buffer lease is retained in RECONCILIATION
	if loc := getPalletLocation(t, h.httpServer.URL, h.siteID, "P01"); loc != "BUFFER-01" {
		t.Fatalf("expected P01 to remain at BUFFER-01 after cancel, got %q", loc)
	}
	var leaseStatus string
	if err := pool.QueryRow(ctx, "SELECT status FROM wcs.resource_leases WHERE resource_key = $1 AND owner_id = $2", "buffer:"+h.siteID.String()+":SLOT:BUFFER-01", execID).Scan(&leaseStatus); err != nil {
		t.Fatalf("expected buffer occupancy lease retained in PostgreSQL: %v", err)
	}
	if leaseStatus != "RECONCILIATION" {
		t.Fatalf("expected buffer lease status RECONCILIATION after cancel, got %q", leaseStatus)
	}
}

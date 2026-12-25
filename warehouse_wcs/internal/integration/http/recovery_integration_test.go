package httpadapter_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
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

const defaultTestDSN = "postgres://wcs:wcs_dev_password@localhost:5435/warehouse_wcs?sslmode=disable&search_path=wcs,public"

func openTestPG(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := os.Getenv("WCS_TEST_DSN")
	if dsn == "" {
		dsn = defaultTestDSN
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Skipf("skipping PostgreSQL integration test: %v", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		t.Skipf("skipping PostgreSQL integration test (DB unreachable): %v", err)
	}
	t.Cleanup(pool.Close)
	return pool
}

// =============================================================================
// SIMULATED VENDOR AMR ADAPTER WITH INDEPENDENT TASK LEDGER
// =============================================================================

type vendorTaskRecord struct {
	TaskID          string
	IdempotencyKey  string
	FromStationCode string
	ToStationCode   string
	Status          domain.CommandStatus
}

type simRecoveryAMRAdapter struct {
	mu                     sync.Mutex
	tasks                  []vendorTaskRecord
	byIdem                 map[string]*vendorTaskRecord
	disconnectOnFirst      bool
	failOnFirst            bool
	failCode               string
	failMsg                string
	firstDisconnected      bool
	reconcileStatusOnFirst domain.CommandStatus // e.g., ACKED (in progress) -> DONE
	directReturnOnFirst    domain.CommandStatus // e.g., ACKED or SENT returned directly from ExecuteCommand
	firstAcceptedCh        chan struct{}        // closed right after first command is ACKed
	blockFirstCh           chan struct{}        // if non-nil, ExecuteCommand blocks on first call to simulate WCS crash mid-flight
}

func newSimRecoveryAMRAdapter() *simRecoveryAMRAdapter {
	return &simRecoveryAMRAdapter{
		byIdem: make(map[string]*vendorTaskRecord),
	}
}

func (a *simRecoveryAMRAdapter) DriverName() string { return "vendor_amr_recovery_sim" }
func (a *simRecoveryAMRAdapter) Mode() string       { return "SIM" }
func (a *simRecoveryAMRAdapter) CancelCommand(_ context.Context, _ domain.Device, _ string) error {
	return nil
}
func (a *simRecoveryAMRAdapter) QueryState(_ context.Context, dev domain.Device) (ports.DeviceSnapshot, error) {
	return ports.DeviceSnapshot{DeviceSN: dev.SN, Online: true, OpState: "IDLE"}, nil
}

func (a *simRecoveryAMRAdapter) TaskCount() int {
	a.mu.Lock()
	defer a.mu.Unlock()
	return len(a.tasks)
}

func (a *simRecoveryAMRAdapter) TasksSnapshot() []vendorTaskRecord {
	a.mu.Lock()
	defer a.mu.Unlock()
	out := make([]vendorTaskRecord, len(a.tasks))
	copy(out, a.tasks)
	return out
}

func (a *simRecoveryAMRAdapter) SetReconcileStatus(idemKey string, status domain.CommandStatus) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if rec, ok := a.byIdem[idemKey]; ok {
		rec.Status = status
	}
}

func (a *simRecoveryAMRAdapter) ExecuteCommand(
	_ context.Context,
	dev domain.Device,
	cmd domain.Command,
	loadCode string,
	onAck func(ports.CommandAck),
	_ func(ports.DeviceProgress),
) (ports.CommandReceipt, error) {
	var addr map[string]any
	_ = json.Unmarshal(cmd.TargetAddress, &addr)
	fromSt, _ := addr["from_station_code"].(string)
	toSt, _ := addr["to_station_code"].(string)

	a.mu.Lock()
	taskID := fmt.Sprintf("VND-TASK-%03d", len(a.tasks)+1)
	rec := &vendorTaskRecord{
		TaskID:          taskID,
		IdempotencyKey:  cmd.IdempotencyKey,
		FromStationCode: fromSt,
		ToStationCode:   toSt,
		Status:          domain.CmdStatusDone,
	}
	a.tasks = append(a.tasks, *rec)
	a.byIdem[cmd.IdempotencyKey] = &a.tasks[len(a.tasks)-1]
	isFirst := len(a.tasks) == 1
	disconnect := isFirst && a.disconnectOnFirst && !a.firstDisconnected
	failFirst := isFirst && a.failOnFirst
	failCode, failMsg := a.failCode, a.failMsg
	directStatus := domain.CommandStatus("")
	if isFirst && a.directReturnOnFirst != "" {
		directStatus = a.directReturnOnFirst
	}
	var acceptedCh, blockCh chan struct{}
	if isFirst {
		acceptedCh = a.firstAcceptedCh
		blockCh = a.blockFirstCh
		a.firstAcceptedCh = nil
	}
	if disconnect || directStatus != "" || blockCh != nil {
		if disconnect {
			a.firstDisconnected = true
		}
		if a.reconcileStatusOnFirst != "" {
			a.byIdem[cmd.IdempotencyKey].Status = a.reconcileStatusOnFirst
		} else if directStatus != "" {
			a.byIdem[cmd.IdempotencyKey].Status = directStatus
		}
	}
	if failFirst {
		a.byIdem[cmd.IdempotencyKey].Status = domain.CmdStatusFailed
	}
	a.mu.Unlock()

	if failFirst {
		return ports.CommandReceipt{
			CommandID:    taskID,
			DeviceSN:     dev.SN,
			Status:       domain.CmdStatusFailed,
			ErrorCode:    failCode,
			ErrorMessage: failMsg,
			ObservedAt:   time.Now().UTC(),
		}, nil
	}

	if onAck != nil && directStatus != domain.CmdStatusSent {
		onAck(ports.CommandAck{CommandID: taskID, Accepted: true, AckedAt: time.Now().UTC()})
	}
	if acceptedCh != nil {
		close(acceptedCh)
	}
	if blockCh != nil {
		<-blockCh
		// Simulate abrupt process stop (goroutine exits without returning a receipt)
		return ports.CommandReceipt{}, context.Canceled
	}
	if directStatus != "" {
		return ports.CommandReceipt{
			CommandID:  taskID,
			DeviceSN:   dev.SN,
			Status:     directStatus,
			LoadCode:   loadCode,
			ObservedAt: time.Now().UTC(),
		}, nil
	}

	if disconnect {
		return ports.CommandReceipt{}, fmt.Errorf("tcp connection dropped after vendor accepted %s", taskID)
	}

	return ports.CommandReceipt{
		CommandID:  taskID,
		DeviceSN:   dev.SN,
		Status:     domain.CmdStatusDone,
		LoadCode:   loadCode,
		ObservedAt: time.Now().UTC(),
	}, nil
}

// Reconcilable wrapper implementing ports.TaskReconciler
type reconcilableRecoveryAdapter struct {
	*simRecoveryAMRAdapter
}

func (r *reconcilableRecoveryAdapter) ReconcileCommand(_ context.Context, dev domain.Device, cmd domain.Command) (ports.CommandReceipt, bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	rec, ok := r.byIdem[cmd.IdempotencyKey]
	if !ok {
		return ports.CommandReceipt{}, false, nil
	}
	return ports.CommandReceipt{
		CommandID:  rec.TaskID,
		DeviceSN:   dev.SN,
		Status:     rec.Status,
		ObservedAt: time.Now().UTC(),
	}, true, nil
}

type singleAdapterResolver struct {
	adapter ports.DeviceAdapter
}

func (r singleAdapterResolver) Resolve(_ domain.Device, _ string) (ports.DeviceAdapter, error) {
	return r.adapter, nil
}

// =============================================================================
// TEST HARNESS (REAL POSTGRESQL + REAL HTTP API)
// =============================================================================

type recoveryTestHarness struct {
	t          *testing.T
	pool       *pgxpool.Pool
	siteID     uuid.UUID
	areaID     uuid.UUID
	versionID  uuid.UUID
	deviceSN   string
	adapter    *simRecoveryAMRAdapter
	httpServer *httptest.Server
	execSvc    *execution.Service
	mapSvc     *mapspace.Service
	deviceSvc  *device.Service
}

func newRecoveryHarness(t *testing.T, pool *pgxpool.Pool, reconcilable bool) *recoveryTestHarness {
	t.Helper()
	ctx := context.Background()
	txMgr := postgres.NewTxManager(pool)
	mapRepo := postgres.NewMapRepository(pool)
	execRepo := postgres.NewExecutionRepository(pool)
	wfRepo := postgres.NewWorkflowRepository(pool)
	leaseMgr := postgres.NewLeaseManager(pool)
	mapSvc := mapspace.NewService(mapRepo, txMgr)
	mapCache := engine.NewMapCache(mapSvc)

	baseAdapter := newSimRecoveryAMRAdapter()
	var activeAdapter ports.DeviceAdapter = baseAdapter
	if reconcilable {
		activeAdapter = &reconcilableRecoveryAdapter{simRecoveryAMRAdapter: baseAdapter}
	}
	resolver := singleAdapterResolver{adapter: activeAdapter}
	deviceSvc := device.NewService(execRepo, mapRepo, txMgr, resolver, nil)
	execSvc := execution.NewService(execRepo, wfRepo, mapRepo, txMgr, resolver, deviceSvc, mapCache, leaseMgr, zap.NewNop())

	suffix := uuid.NewString()[:8]
	site, err := mapSvc.UpsertSite(ctx, mapspace.UpsertSiteInput{
		SiteCode:    "AMR-REC-" + suffix,
		Name:        "AMR Recovery Test Site " + suffix,
		Environment: domain.SiteEnvSimulation,
		Mode:        domain.SiteModeSimulation,
	})
	if err != nil {
		t.Fatalf("UpsertSite: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), "DELETE FROM wcs.resource_leases WHERE resource_key LIKE $1", "load:"+site.ID.String()+":%")
		_ = mapSvc.DeleteSite(context.Background(), site.ID)
	})

	area, err := mapSvc.UpsertOperationalArea(ctx, site.ID, mapspace.UpsertAreaInput{
		Code:          "AMR-VENDOR",
		Name:          "AMR Vendor Area",
		AreaType:      domain.AreaTypeFreeSpace,
		DispatchOwner: domain.DispatchOwnerVendor,
	})
	if err != nil {
		t.Fatalf("UpsertOperationalArea: %v", err)
	}

	mv, err := mapSvc.CreateDraftMapVersion(ctx, site.ID)
	if err != nil {
		t.Fatalf("CreateDraftMapVersion: %v", err)
	}

	sm, err := mapSvc.UpsertSubMap(ctx, mv.ID, mapspace.UpsertSubMapInput{
		AreaID:           &area.ID,
		Code:             "F1",
		FloorNo:          1,
		CoordinateSystem: domain.CoordContinuousMM,
		WidthMM:          20000,
		HeightMM:         15000,
	})
	if err != nil {
		t.Fatalf("UpsertSubMap: %v", err)
	}

	carrierClass := string(domain.DeviceClassCarrier)
	if err := mapSvc.SaveSubMapLayout(ctx, sm.ID, mapspace.SaveSubMapLayoutInput{
		Nodes: []mapspace.LayoutNodeInput{
			{Code: "N-A01", X: 1200, Y: 1500, Z: 0, HeadingDeg: 0, PointType: "HANDOFF"},
			{Code: "N-BUF01", X: 5400, Y: 1500, Z: 0, HeadingDeg: 90, PointType: "WAIT"},
			{Code: "N-PACK02", X: 9600, Y: 1500, Z: 0, HeadingDeg: 180, PointType: "HANDOFF"},
		},
		Stations: []mapspace.LayoutStationInput{
			{Code: "ST-A01", AreaID: &area.ID, NodeCode: "N-A01", StationType: "WORKSTATION"},
			{Code: "ST-BUFFER-01", AreaID: &area.ID, NodeCode: "N-BUF01", StationType: "BUFFER"},
			{Code: "ST-PACK-02", AreaID: &area.ID, NodeCode: "N-PACK02", StationType: "WORKSTATION"},
		},
		Bindings: []mapspace.LayoutBindingInput{
			{
				LocationCode: "A01", AreaID: &area.ID, LocationType: domain.LocationTypeStorage,
				BindingType: domain.BindingStation, PhysicalSlotRef: "AMR:A01",
				AccessPoints: []mapspace.LayoutAccessPointInput{
					{AccessNodeCode: "N-A01", StationCode: "ST-A01", Operation: "BOTH", DeviceClass: &carrierClass, Priority: 1},
				},
			},
			{
				LocationCode: "BUFFER-01", AreaID: &area.ID, LocationType: domain.LocationTypeBuffer,
				BindingType: domain.BindingStation, PhysicalSlotRef: "AMR:BUFFER-01",
				AccessPoints: []mapspace.LayoutAccessPointInput{
					{AccessNodeCode: "N-BUF01", StationCode: "ST-BUFFER-01", Operation: "BOTH", DeviceClass: &carrierClass, Priority: 1},
				},
			},
			{
				LocationCode: "PACK-02", AreaID: &area.ID, LocationType: domain.LocationTypeHandoff,
				BindingType: domain.BindingStation, PhysicalSlotRef: "AMR:PACK-02",
				AccessPoints: []mapspace.LayoutAccessPointInput{
					{AccessNodeCode: "N-PACK02", StationCode: "ST-PACK-02", Operation: "BOTH", DeviceClass: &carrierClass, Priority: 1},
				},
			},
		},
	}); err != nil {
		t.Fatalf("SaveSubMapLayout: %v", err)
	}

	if _, _, err := mapSvc.PublishMapVersion(ctx, site.ID, mv.ID); err != nil {
		t.Fatalf("PublishMapVersion: %v", err)
	}

	devSN := "AMR-FLEET-" + suffix
	if _, err := deviceSvc.UpsertDevice(ctx, site.ID, device.UpsertDeviceInput{
		AreaID:      area.ID,
		SN:          devSN,
		Name:        "AMR Fleet Adapter",
		DeviceClass: domain.DeviceClassCarrier,
		Driver:      activeAdapter.DriverName(),
		Mode:        "SIM",
	}); err != nil {
		t.Fatalf("UpsertDevice: %v", err)
	}

	// Seed pallet P01 initially at A01
	slotA01 := "AMR:A01"
	locA01 := "A01"
	_ = execRepo.UpsertLoadUnitRuntime(ctx, domain.LoadUnitRuntime{
		SiteID:          site.ID,
		LoadUnitCode:    "P01",
		LoadUnitType:    "PALLET",
		HolderType:      "LOCATION",
		PhysicalSlotRef: &slotA01,
		LocationCode:    &locA01,
	})

	api := httpadapter.NewServer(mapSvc, execSvc, deviceSvc, zap.NewNop(), httpadapter.Options{Mode: "release"})
	ts := httptest.NewServer(api.Routes())
	t.Cleanup(ts.Close)

	return &recoveryTestHarness{
		t:          t,
		pool:       pool,
		siteID:     site.ID,
		areaID:     area.ID,
		versionID:  mv.ID,
		deviceSN:   devSN,
		adapter:    baseAdapter,
		httpServer: ts,
		execSvc:    execSvc,
		mapSvc:     mapSvc,
		deviceSvc:  deviceSvc,
	}
}

// Simulates a full WCS process restart using the exact same PostgreSQL DB & adapter.
func (h *recoveryTestHarness) restartWCS(reconcilable bool) (*execution.Service, *httptest.Server) {
	txMgr := postgres.NewTxManager(h.pool)
	mapRepo := postgres.NewMapRepository(h.pool)
	execRepo := postgres.NewExecutionRepository(h.pool)
	wfRepo := postgres.NewWorkflowRepository(h.pool)
	leaseMgr := postgres.NewLeaseManager(h.pool)
	mapSvc := mapspace.NewService(mapRepo, txMgr)
	mapCache := engine.NewMapCache(mapSvc)

	var activeAdapter ports.DeviceAdapter = h.adapter
	if reconcilable {
		activeAdapter = &reconcilableRecoveryAdapter{simRecoveryAMRAdapter: h.adapter}
	}
	resolver := singleAdapterResolver{adapter: activeAdapter}
	deviceSvc := device.NewService(execRepo, mapRepo, txMgr, resolver, nil)
	execSvc := execution.NewService(execRepo, wfRepo, mapRepo, txMgr, resolver, deviceSvc, mapCache, leaseMgr, zap.NewNop())

	api := httpadapter.NewServer(mapSvc, execSvc, deviceSvc, zap.NewNop(), httpadapter.Options{Mode: "release"})
	ts := httptest.NewServer(api.Routes())
	h.t.Cleanup(ts.Close)
	return execSvc, ts
}

type apiEnvelope struct {
	Data json.RawMessage `json:"data"`
}

func doJSON(t *testing.T, method, url string, body any) (int, json.RawMessage) {
	t.Helper()
	var r io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal request: %v", err)
		}
		r = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, url, r)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, url, err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	var env apiEnvelope
	_ = json.Unmarshal(raw, &env)
	return resp.StatusCode, env.Data
}

func createTwoLegPalletTask(t *testing.T, baseURL string, siteID uuid.UUID, execID string) execution.ExecutionDetail {
	t.Helper()
	status, data := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/sites/%s/executions", baseURL, siteID), execution.CreateExecutionInput{
		ExecutionID:  execID,
		PlanningMode: "EXPLICIT_PLAN",
		LoadUnitCode: "P01",
		LoadUnitType: "PALLET",
		Movements: []execution.MovementPlanInput{
			{MovementID: "M1", Type: "TRANSFER", LoadUnitCode: "P01", FromLocationID: "A01", ToLocationID: "BUFFER-01"},
			{MovementID: "M2", Type: "TRANSFER", LoadUnitCode: "P01", FromLocationID: "BUFFER-01", ToLocationID: "PACK-02"},
		},
	})
	if status != http.StatusCreated {
		t.Fatalf("CreateExecution HTTP %d: %s", status, string(data))
	}
	var det execution.ExecutionDetail
	if err := json.Unmarshal(data, &det); err != nil {
		t.Fatalf("unmarshal create detail: %v", err)
	}
	return det
}

func pollExecutionStatus(t *testing.T, baseURL, execID string, want ...domain.ExecutionStatus) execution.ExecutionDetail {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		status, data := doJSON(t, http.MethodGet, fmt.Sprintf("%s/api/v1/wcs/executions/%s", baseURL, execID), nil)
		if status == http.StatusOK {
			var det execution.ExecutionDetail
			if json.Unmarshal(data, &det) == nil {
				for _, w := range want {
					if det.Job.Status == w {
						return det
					}
				}
			}
		}
		time.Sleep(15 * time.Millisecond)
	}
	_, data := doJSON(t, http.MethodGet, fmt.Sprintf("%s/api/v1/wcs/executions/%s", baseURL, execID), nil)
	t.Fatalf("timed out waiting for %s to reach %v (last=%s)", execID, want, string(data))
	return execution.ExecutionDetail{}
}

func getPalletLocation(t *testing.T, baseURL string, siteID uuid.UUID, loadCode string) string {
	t.Helper()
	status, data := doJSON(t, http.MethodGet, fmt.Sprintf("%s/api/v1/wcs/sites/%s/runtime", baseURL, siteID), nil)
	if status != http.StatusOK {
		t.Fatalf("GET runtime HTTP %d", status)
	}
	var snap execution.SiteRuntimeSnapshot
	if err := json.Unmarshal(data, &snap); err != nil {
		t.Fatalf("unmarshal runtime: %v", err)
	}
	for _, lu := range snap.LoadUnits {
		if lu.LoadUnitCode == loadCode && lu.LocationCode != nil {
			return *lu.LocationCode
		}
	}
	return ""
}

// =============================================================================
// MIGRATION 000008 DOWNGRADE GUARD CHECK ON REAL POSTGRESQL
// =============================================================================

func TestPG_Migration000008_DowngradeGuardRejectsActivePendingVerification(t *testing.T) {
	pool := openTestPG(t)
	h := newRecoveryHarness(t, pool, false)
	h.adapter.disconnectOnFirst = true

	execID := "EXEC-MIG-GUARD-" + uuid.NewString()[:8]
	createTwoLegPalletTask(t, h.httpServer.URL, h.siteID, execID)
	pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusPendingVerification)

	downSQL, err := os.ReadFile(filepath.Join("..", "..", "..", "db", "migrations", "000008_pending_verification_and_dispatch_task.down.sql"))
	if err != nil {
		t.Fatalf("read down migration: %v", err)
	}

	ctx := context.Background()
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatalf("begin tx: %v", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	_, err = tx.Exec(ctx, string(downSQL))
	if err == nil {
		t.Fatalf("expected down migration to fail while PENDING_VERIFICATION row exists")
	}
	if !strings.Contains(err.Error(), "Cannot downgrade migration 000008") {
		t.Fatalf("unexpected downgrade error: %v", err)
	}
}

// =============================================================================
// SCENARIO 1: TWO MOVEMENTS SUCCEED (A01 -> BUFFER-01 -> PACK-02)
// =============================================================================

func TestPG_Recovery_TwoMovementsSuccess(t *testing.T) {
	pool := openTestPG(t)
	h := newRecoveryHarness(t, pool, true)

	execID := "EXEC-2LEG-OK-" + uuid.NewString()[:8]
	createTwoLegPalletTask(t, h.httpServer.URL, h.siteID, execID)
	det := pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusCompleted)

	if len(det.Movements) != 2 || det.Movements[0].Status != "COMPLETED" || det.Movements[1].Status != "COMPLETED" {
		t.Fatalf("expected both movements COMPLETED, got %+v", det.Movements)
	}
	tasks := h.adapter.TasksSnapshot()
	if len(tasks) != 2 {
		t.Fatalf("expected 2 physical tasks, got %d", len(tasks))
	}
	if tasks[0].FromStationCode != "ST-A01" || tasks[0].ToStationCode != "ST-BUFFER-01" {
		t.Fatalf("M1 stations mismatch: %+v", tasks[0])
	}
	if tasks[1].FromStationCode != "ST-BUFFER-01" || tasks[1].ToStationCode != "ST-PACK-02" {
		t.Fatalf("M2 stations mismatch: %+v", tasks[1])
	}
	if loc := getPalletLocation(t, h.httpServer.URL, h.siteID, "P01"); loc != "PACK-02" {
		t.Fatalf("expected P01 at PACK-02, got %q", loc)
	}
}

// =============================================================================
// SCENARIO 2: DISCONNECT -> RECONCILE IN-PROGRESS (M2 WAITS) -> RECONCILE DONE -> M2 RUNS
// =============================================================================

func TestPG_Recovery_DisconnectThenReconcileInProgressThenDone(t *testing.T) {
	pool := openTestPG(t)
	h := newRecoveryHarness(t, pool, true)
	h.adapter.disconnectOnFirst = true
	h.adapter.reconcileStatusOnFirst = domain.CmdStatusAcked // still running on vendor side

	execID := "EXEC-RECON-" + uuid.NewString()[:8]
	createTwoLegPalletTask(t, h.httpServer.URL, h.siteID, execID)
	det := pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusPendingVerification)

	if det.PendingVerification == nil || det.PendingVerification.ExternalMovementID != "M1" || det.PendingVerification.VendorTaskID != "VND-TASK-001" {
		t.Fatalf("unexpected pending_verification summary: %+v", det.PendingVerification)
	}
	if det.Movements[0].Status != "PENDING_VERIFICATION" || det.Movements[1].Status != "PENDING" {
		t.Fatalf("unexpected movement statuses: M1=%s M2=%s", det.Movements[0].Status, det.Movements[1].Status)
	}

	// Reconcile while vendor still reports running -> M2 must NOT start
	status, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/executions/%s/reconcile", h.httpServer.URL, execID), nil)
	if status != http.StatusOK {
		t.Fatalf("reconcile HTTP %d", status)
	}
	if h.adapter.TaskCount() != 1 {
		t.Fatalf("M2 must not start while M1 is still running, task count=%d", h.adapter.TaskCount())
	}

	// Vendor finishes M1 at BUFFER-01 -> reconcile now completes M1 and starts M2 -> PACK-02
	h.adapter.SetReconcileStatus(det.PendingVerification.IdempotencyKey, domain.CmdStatusDone)
	status, _ = doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/executions/%s/reconcile", h.httpServer.URL, execID), nil)
	if status != http.StatusOK {
		t.Fatalf("second reconcile HTTP %d", status)
	}

	finalDet := pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusCompleted)
	if finalDet.Movements[0].Status != "COMPLETED" || finalDet.Movements[1].Status != "COMPLETED" {
		t.Fatalf("expected both movements COMPLETED, got %+v", finalDet.Movements)
	}
	if h.adapter.TaskCount() != 2 {
		t.Fatalf("expected exactly 2 tasks (1 per leg), got %d", h.adapter.TaskCount())
	}
	if loc := getPalletLocation(t, h.httpServer.URL, h.siteID, "P01"); loc != "PACK-02" {
		t.Fatalf("expected P01 at PACK-02, got %q", loc)
	}
}

// =============================================================================
// SCENARIO 3: NO RECONCILER -> RESTART WCS -> HTTP VERIFY -> CRASH BEFORE M2 -> RESTART RECOVERY
// =============================================================================

func TestPG_Recovery_NoReconciler_Restart_HTTPVerify_AndCrashRecovery(t *testing.T) {
	pool := openTestPG(t)
	h := newRecoveryHarness(t, pool, false) // no TaskReconciler
	h.adapter.disconnectOnFirst = true

	execID := "EXEC-RESTART-" + uuid.NewString()[:8]
	createTwoLegPalletTask(t, h.httpServer.URL, h.siteID, execID)
	pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusPendingVerification)

	// Restart WCS #1 while PENDING_VERIFICATION
	svc2, ts2 := h.restartWCS(false)
	svc2.SetAutoResume(false) // simulate crash right after verifying M1, before M2 starts

	if _, err := svc2.RecoverInterruptedExecutions(context.Background()); err != nil {
		t.Fatalf("RecoverInterruptedExecutions #1: %v", err)
	}
	if h.adapter.TaskCount() != 1 {
		t.Fatalf("restart must not resend M1 while unverified, got %d tasks", h.adapter.TaskCount())
	}

	// Operator reports UNKNOWN (insufficient evidence) -> stays PENDING_VERIFICATION
	stUnknown, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/executions/%s/movements/M1/verify", ts2.URL, execID), execution.VerifyMovementInput{
		Outcome: "UNKNOWN",
		Source:  "OPERATOR",
		Note:    "still checking camera",
	})
	if stUnknown != http.StatusOK {
		t.Fatalf("UNKNOWN verify HTTP %d", stUnknown)
	}
	afterUnknown := pollExecutionStatus(t, ts2.URL, execID, domain.ExecStatusPendingVerification)
	if afterUnknown.Movements[0].Status != "PENDING_VERIFICATION" {
		t.Fatalf("expected M1 to stay PENDING_VERIFICATION")
	}

	// Operator confirms M1 arrived at BUFFER-01 -> M1=COMPLETED, Job=RUNNING, M2=PENDING (auto-resume disabled -> simulates crash!)
	stVerify, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/executions/%s/movements/M1/verify", ts2.URL, execID), execution.VerifyMovementInput{
		Outcome: "COMPLETED",
		Source:  "OPERATOR",
		Note:    "pallet P01 confirmed at BUFFER-01",
	})
	if stVerify != http.StatusOK {
		t.Fatalf("COMPLETED verify HTTP %d", stVerify)
	}
	if loc := getPalletLocation(t, ts2.URL, h.siteID, "P01"); loc != "BUFFER-01" {
		t.Fatalf("expected P01 at BUFFER-01 right after M1 verification, got %q", loc)
	}

	// Restart WCS #2 -> RecoverInterruptedExecutions finds RUNNING job with M2=PENDING and finishes it!
	svc3, ts3 := h.restartWCS(false)
	recovered, err := svc3.RecoverInterruptedExecutions(context.Background())
	if err != nil || recovered == 0 {
		t.Fatalf("RecoverInterruptedExecutions #2: recovered=%d err=%v", recovered, err)
	}

	finalDet := pollExecutionStatus(t, ts3.URL, execID, domain.ExecStatusCompleted)
	if finalDet.Movements[0].Status != "COMPLETED" || finalDet.Movements[1].Status != "COMPLETED" {
		t.Fatalf("expected both movements COMPLETED after crash recovery, got %+v", finalDet.Movements)
	}
	if h.adapter.TaskCount() != 2 {
		t.Fatalf("expected exactly 2 tasks total (1 for M1, 1 for M2), got %d", h.adapter.TaskCount())
	}
	if loc := getPalletLocation(t, ts3.URL, h.siteID, "P01"); loc != "PACK-02" {
		t.Fatalf("expected P01 at PACK-02, got %q", loc)
	}
}

// =============================================================================
// SCENARIO 4: VENDOR CONFIRMS FAILURE -> M2 NOT SENT, PALLET KEEPS LAST LOCATION
// =============================================================================

func TestPG_Recovery_VendorConfirmedFailure(t *testing.T) {
	pool := openTestPG(t)
	h := newRecoveryHarness(t, pool, true)
	h.adapter.failOnFirst = true
	h.adapter.failCode = "STATION_BUSY"
	h.adapter.failMsg = "BUFFER-01 occupied"

	execID := "EXEC-FAIL-" + uuid.NewString()[:8]
	createTwoLegPalletTask(t, h.httpServer.URL, h.siteID, execID)
	det := pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusFailed)

	if det.Job.ErrorCode == nil || *det.Job.ErrorCode != "STATION_BUSY" {
		t.Fatalf("expected ErrorCode=STATION_BUSY, got %v", det.Job.ErrorCode)
	}
	if det.Movements[1].Status != "PENDING" {
		t.Fatalf("expected M2 to remain PENDING, got %s", det.Movements[1].Status)
	}
	if h.adapter.TaskCount() != 1 {
		t.Fatalf("expected only 1 task sent (M2 not dispatched), got %d", h.adapter.TaskCount())
	}
	if loc := getPalletLocation(t, h.httpServer.URL, h.siteID, "P01"); loc != "A01" {
		t.Fatalf("expected P01 to stay at A01, got %q", loc)
	}
}

// =============================================================================
// SCENARIO 5: CONCURRENT VERIFICATIONS & CONFLICTING LATE VENDOR CALLBACK
// =============================================================================

func TestPG_Recovery_ConcurrentVerifyAndConflictingLateCallback(t *testing.T) {
	pool := openTestPG(t)
	h := newRecoveryHarness(t, pool, false)
	h.adapter.disconnectOnFirst = true

	execID := "EXEC-CONC-" + uuid.NewString()[:8]
	createTwoLegPalletTask(t, h.httpServer.URL, h.siteID, execID)
	pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusPendingVerification)

	// Fire two concurrent COMPLETED verifications
	var wg sync.WaitGroup
	codes := make([]int, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			code, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/executions/%s/movements/M1/verify", h.httpServer.URL, execID), execution.VerifyMovementInput{
				Outcome: "COMPLETED",
				Source:  fmt.Sprintf("OPERATOR-%d", idx+1),
				Note:    "confirmed at BUFFER-01",
			})
			codes[idx] = code
		}(i)
	}
	wg.Wait()

	okCount, conflictCount := 0, 0
	for _, c := range codes {
		if c == http.StatusOK {
			okCount++
		} else if c == http.StatusConflict {
			conflictCount++
		}
	}
	if okCount != 1 || conflictCount != 1 {
		t.Fatalf("expected exactly one 200 and one 409 for concurrent verify, got %v", codes)
	}

	// Simulate conflicting late FAILED callback from vendor -> must return 409 and record conflict event
	lateCode, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/executions/%s/movements/M1/verify", h.httpServer.URL, execID), execution.VerifyMovementInput{
		Outcome: "FAILED",
		Source:  "VENDOR_LATE_CALLBACK",
		Note:    "late timeout notice",
	})
	if lateCode != http.StatusConflict {
		t.Fatalf("expected 409 Conflict on conflicting late callback, got %d", lateCode)
	}

	finalDet := pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusCompleted)
	if h.adapter.TaskCount() != 2 {
		t.Fatalf("expected exactly 2 tasks total (M1=1, M2=1), got %d", h.adapter.TaskCount())
	}

	var verifiedCount, completedCount, conflictEvtCount int
	for _, ev := range finalDet.Events {
		switch ev.EventType {
		case "movement.verified":
			verifiedCount++
		case "execution.completed":
			completedCount++
		case "movement.verification_conflict":
			conflictEvtCount++
		}
	}
	if verifiedCount != 1 || completedCount != 1 || conflictEvtCount != 1 {
		t.Fatalf("expected 1 movement.verified, 1 execution.completed, 1 conflict event; got verified=%d completed=%d conflict=%d", verifiedCount, completedCount, conflictEvtCount)
	}
}

// =============================================================================
// ITEM 1: RESTART WHILE MOVEMENT IS RUNNING (INTERMEDIATE LEG & LAST LEG)
// =============================================================================

func TestPG_Item1_RestartWhileRunning_IntermediateLegAndLastLeg(t *testing.T) {
	pool := openTestPG(t)

	t.Run("intermediate_leg_RUNNING_with_reconciler", func(t *testing.T) {
		h := newRecoveryHarness(t, pool, true)
		h.adapter.firstAcceptedCh = make(chan struct{})
		h.adapter.blockFirstCh = make(chan struct{})
		h.adapter.reconcileStatusOnFirst = domain.CmdStatusAcked // still running when WCS restarts

		execID := "EXEC-RUN-M1-" + uuid.NewString()[:8]
		createTwoLegPalletTask(t, h.httpServer.URL, h.siteID, execID)

		// Wait until adapter has accepted M1 (DB now has Job=RUNNING, M1=RUNNING, 1 command ACKED)
		select {
		case <-h.adapter.firstAcceptedCh:
		case <-time.After(3 * time.Second):
			t.Fatalf("adapter never accepted M1")
		}
		// Give onAck callback a brief moment to persist ACKED to PostgreSQL
		time.Sleep(50 * time.Millisecond)

		// Simulate WCS crash & restart into a brand-new Service instance (original goroutine stays frozen)
		svcRestarted, tsRestarted := h.restartWCS(true)
		defer close(h.adapter.blockFirstCh)

		recovered, err := svcRestarted.RecoverInterruptedExecutions(context.Background())
		if err != nil || recovered == 0 {
			t.Fatalf("RecoverInterruptedExecutions: recovered=%d err=%v", recovered, err)
		}

		// While vendor still reports ACKED, M1 must be PENDING_VERIFICATION and M2 must NOT start
		det := pollExecutionStatus(t, tsRestarted.URL, execID, domain.ExecStatusPendingVerification)
		if det.Movements[0].Status != "PENDING_VERIFICATION" || det.Movements[1].Status != "PENDING" {
			t.Fatalf("expected M1=PENDING_VERIFICATION M2=PENDING, got M1=%s M2=%s", det.Movements[0].Status, det.Movements[1].Status)
		}
		if h.adapter.TaskCount() != 1 {
			t.Fatalf("expected exactly 1 task for M1, got %d", h.adapter.TaskCount())
		}

		// Vendor finishes M1 at BUFFER-01 -> reconcile now completes M1 and runs M2 -> PACK-02
		h.adapter.SetReconcileStatus(det.PendingVerification.IdempotencyKey, domain.CmdStatusDone)
		st, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/executions/%s/reconcile", tsRestarted.URL, execID), nil)
		if st != http.StatusOK {
			t.Fatalf("reconcile HTTP %d", st)
		}

		finalDet := pollExecutionStatus(t, tsRestarted.URL, execID, domain.ExecStatusCompleted)
		if finalDet.Movements[0].Status != "COMPLETED" || finalDet.Movements[1].Status != "COMPLETED" {
			t.Fatalf("expected both movements COMPLETED, got %+v", finalDet.Movements)
		}
		if h.adapter.TaskCount() != 2 {
			t.Fatalf("expected exactly 2 tasks (M1=1, M2=1), got %d", h.adapter.TaskCount())
		}
		if loc := getPalletLocation(t, tsRestarted.URL, h.siteID, "P01"); loc != "PACK-02" {
			t.Fatalf("expected P01 at PACK-02, got %q", loc)
		}
	})

	t.Run("last_leg_RUNNING_no_reconciler_then_HTTP_verify", func(t *testing.T) {
		h := newRecoveryHarness(t, pool, false) // no reconciler
		h.adapter.firstAcceptedCh = make(chan struct{})
		h.adapter.blockFirstCh = make(chan struct{})

		execID := "EXEC-RUN-LAST-" + uuid.NewString()[:8]
		st, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/sites/%s/executions", h.httpServer.URL, h.siteID), execution.CreateExecutionInput{
			ExecutionID:    execID,
			PlanningMode:   "GOAL_BASED",
			LoadUnitCode:   "P01",
			LoadUnitType:   "PALLET",
			FromLocationID: "A01",
			ToLocationID:   "PACK-02",
		})
		if st != http.StatusCreated {
			t.Fatalf("CreateExecution HTTP %d", st)
		}

		select {
		case <-h.adapter.firstAcceptedCh:
		case <-time.After(3 * time.Second):
			t.Fatalf("adapter never accepted last leg")
		}
		time.Sleep(50 * time.Millisecond)

		svcRestarted, tsRestarted := h.restartWCS(false)
		defer close(h.adapter.blockFirstCh)

		if _, err := svcRestarted.RecoverInterruptedExecutions(context.Background()); err != nil {
			t.Fatalf("RecoverInterruptedExecutions: %v", err)
		}

		det := pollExecutionStatus(t, tsRestarted.URL, execID, domain.ExecStatusPendingVerification)
		if det.PendingVerification == nil || det.PendingVerification.ReasonCode != "INTERRUPTED_WHILE_RUNNING" {
			t.Fatalf("expected INTERRUPTED_WHILE_RUNNING, got %+v", det.PendingVerification)
		}
		if h.adapter.TaskCount() != 1 {
			t.Fatalf("last leg must not be resent, got %d tasks", h.adapter.TaskCount())
		}

		// Operator verifies last leg arrived at PACK-02 -> job closes COMPLETED directly
		verifyCode, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/executions/%s/movements/M1/verify", tsRestarted.URL, execID), execution.VerifyMovementInput{
			Outcome: "COMPLETED",
			Source:  "OPERATOR",
			Note:    "confirmed P01 arrived at PACK-02",
		})
		if verifyCode != http.StatusOK {
			t.Fatalf("verify HTTP %d", verifyCode)
		}
		finalDet := pollExecutionStatus(t, tsRestarted.URL, execID, domain.ExecStatusCompleted)
		if finalDet.Movements[0].Status != "COMPLETED" || h.adapter.TaskCount() != 1 {
			t.Fatalf("expected single completed leg with 1 task, got status=%s tasks=%d", finalDet.Movements[0].Status, h.adapter.TaskCount())
		}
		if loc := getPalletLocation(t, tsRestarted.URL, h.siteID, "P01"); loc != "PACK-02" {
			t.Fatalf("expected P01 at PACK-02, got %q", loc)
		}
	})

	t.Run("last_leg_RUNNING_reconciled_DONE_on_restart", func(t *testing.T) {
		h := newRecoveryHarness(t, pool, true)
		h.adapter.firstAcceptedCh = make(chan struct{})
		h.adapter.blockFirstCh = make(chan struct{})
		h.adapter.reconcileStatusOnFirst = domain.CmdStatusDone // vendor already finished while WCS was down

		execID := "EXEC-RUN-LAST-DONE-" + uuid.NewString()[:8]
		st, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/sites/%s/executions", h.httpServer.URL, h.siteID), execution.CreateExecutionInput{
			ExecutionID:    execID,
			PlanningMode:   "GOAL_BASED",
			LoadUnitCode:   "P01",
			LoadUnitType:   "PALLET",
			FromLocationID: "A01",
			ToLocationID:   "PACK-02",
		})
		if st != http.StatusCreated {
			t.Fatalf("CreateExecution HTTP %d", st)
		}

		select {
		case <-h.adapter.firstAcceptedCh:
		case <-time.After(3 * time.Second):
			t.Fatalf("adapter never accepted last leg")
		}
		time.Sleep(50 * time.Millisecond)

		svcRestarted, tsRestarted := h.restartWCS(true)
		defer close(h.adapter.blockFirstCh)

		if _, err := svcRestarted.RecoverInterruptedExecutions(context.Background()); err != nil {
			t.Fatalf("RecoverInterruptedExecutions: %v", err)
		}

		finalDet := pollExecutionStatus(t, tsRestarted.URL, execID, domain.ExecStatusCompleted)
		if finalDet.Movements[0].Status != "COMPLETED" || h.adapter.TaskCount() != 1 {
			t.Fatalf("expected reconciled last leg COMPLETED with 1 task, got status=%s tasks=%d", finalDet.Movements[0].Status, h.adapter.TaskCount())
		}
		if loc := getPalletLocation(t, tsRestarted.URL, h.siteID, "P01"); loc != "PACK-02" {
			t.Fatalf("expected P01 at PACK-02, got %q", loc)
		}
	})
}

// =============================================================================
// ITEM 2: DIRECT ACKED / SENT RECEIPTS FROM ADAPTER
// =============================================================================

func TestPG_Item2_DirectAckedAndSentReceipts_WaitThenApplyDoneOnce(t *testing.T) {
	pool := openTestPG(t)

	for _, directStatus := range []domain.CommandStatus{domain.CmdStatusAcked, domain.CmdStatusSent} {
		t.Run("direct_"+string(directStatus), func(t *testing.T) {
			h := newRecoveryHarness(t, pool, true)
			h.adapter.directReturnOnFirst = directStatus

			execID := fmt.Sprintf("EXEC-DIRECT-%s-%s", directStatus, uuid.NewString()[:6])
			createTwoLegPalletTask(t, h.httpServer.URL, h.siteID, execID)

			det := pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusPendingVerification)
			if det.Job.Status == domain.ExecStatusFailed {
				t.Fatalf("direct %s must not fail the job", directStatus)
			}
			if det.PendingVerification == nil || det.PendingVerification.ReasonCode != "AWAITING_VENDOR_COMPLETION" {
				t.Fatalf("expected AWAITING_VENDOR_COMPLETION, got %+v", det.PendingVerification)
			}
			if det.Commands[0].Status != directStatus {
				t.Fatalf("expected command status %s, got %s", directStatus, det.Commands[0].Status)
			}
			// Pallet stays at last confirmed location A01 while M1 is in flight
			if loc := getPalletLocation(t, h.httpServer.URL, h.siteID, "P01"); loc != "A01" {
				t.Fatalf("expected P01 to remain at A01 while %s, got %q", directStatus, loc)
			}
			if h.adapter.TaskCount() != 1 {
				t.Fatalf("expected only M1 dispatched while awaiting completion, got %d", h.adapter.TaskCount())
			}

			// Now vendor reports DONE -> reconcile updates BUFFER-01 once, runs M2 -> PACK-02
			h.adapter.SetReconcileStatus(det.PendingVerification.IdempotencyKey, domain.CmdStatusDone)
			st, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/executions/%s/reconcile", h.httpServer.URL, execID), nil)
			if st != http.StatusOK {
				t.Fatalf("reconcile HTTP %d", st)
			}

			finalDet := pollExecutionStatus(t, h.httpServer.URL, execID, domain.ExecStatusCompleted)
			if h.adapter.TaskCount() != 2 {
				t.Fatalf("expected exactly 2 tasks, got %d", h.adapter.TaskCount())
			}
			placedM1 := 0
			for _, ev := range finalDet.Events {
				if ev.EventType == "movement.placed" && strings.Contains(string(ev.Envelope), `"movement_id":"M1"`) {
					placedM1++
				}
			}
			if placedM1 != 1 {
				t.Fatalf("expected M1 destination updated exactly once, got %d movement.placed events", placedM1)
			}
			if loc := getPalletLocation(t, h.httpServer.URL, h.siteID, "P01"); loc != "PACK-02" {
				t.Fatalf("expected P01 at PACK-02, got %q", loc)
			}
		})
	}
}

// =============================================================================
// ITEM 3: LEASE RELEASE FAILURE -> RETRY RELEASES & RESUMES WITHOUT DUPLICATE
// =============================================================================

type flakyReleaseLeaseManager struct {
	base        ports.ResourceLeaseManager
	mu          sync.Mutex
	failRelease bool
}

func (m *flakyReleaseLeaseManager) ResumeVerifiedLease(ctx context.Context, key, owner string) error {
	return m.base.ResumeVerifiedLease(ctx, key, owner)
}
func (f *flakyReleaseLeaseManager) AcquireWithWait(ctx context.Context, key, owner string) error {
	return f.base.AcquireWithWait(ctx, key, owner)
}
func (f *flakyReleaseLeaseManager) Hold(ctx context.Context, key, owner, reason string) error {
	return f.base.Hold(ctx, key, owner, reason)
}
func (f *flakyReleaseLeaseManager) Release(ctx context.Context, key, owner string) error {
	f.mu.Lock()
	shouldFail := f.failRelease
	f.mu.Unlock()
	if shouldFail {
		return fmt.Errorf("simulated lease release failure for %s", key)
	}
	return f.base.Release(ctx, key, owner)
}

func TestPG_Item3_LeaseReleaseFailure_RetryReleasesAndResumesM2(t *testing.T) {
	pool := openTestPG(t)
	ctx := context.Background()

	// Build harness with a flakyReleaseLeaseManager wrapping real PostgreSQL LeaseManager
	h := newRecoveryHarness(t, pool, true)
	realLease := postgres.NewLeaseManager(pool)
	flakyLease := &flakyReleaseLeaseManager{base: realLease, failRelease: true}

	txMgr := postgres.NewTxManager(pool)
	mapRepo := postgres.NewMapRepository(pool)
	execRepo := postgres.NewExecutionRepository(pool)
	wfRepo := postgres.NewWorkflowRepository(pool)
	mapSvc := mapspace.NewService(mapRepo, txMgr)
	mapCache := engine.NewMapCache(mapSvc)
	resolver := singleAdapterResolver{adapter: &reconcilableRecoveryAdapter{simRecoveryAMRAdapter: h.adapter}}
	deviceSvc := device.NewService(execRepo, mapRepo, txMgr, resolver, nil)
	execSvc := execution.NewService(execRepo, wfRepo, mapRepo, txMgr, resolver, deviceSvc, mapCache, flakyLease, zap.NewNop())

	api := httpadapter.NewServer(mapSvc, execSvc, deviceSvc, zap.NewNop(), httpadapter.Options{Mode: "release"})
	ts := httptest.NewServer(api.Routes())
	defer ts.Close()

	execID := "EXEC-LEASE-FAIL-" + uuid.NewString()[:8]
	createTwoLegPalletTask(t, ts.URL, h.siteID, execID)

	// Wait until M1 completes and resource.release_pending is logged (M2 must NOT start!)
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		det, err := execSvc.GetExecutionDetail(ctx, execID)
		if err == nil && len(det.Movements) == 2 && det.Movements[0].Status == "COMPLETED" {
			hasPendingRelease := false
			for _, ev := range det.Events {
				if ev.EventType == "resource.release_pending" {
					hasPendingRelease = true
					break
				}
			}
			if hasPendingRelease {
				break
			}
		}
		time.Sleep(15 * time.Millisecond)
	}

	// Verify M1=COMPLETED, M2=PENDING, TaskCount=1, and leases are still held in PostgreSQL
	detBefore, _ := execSvc.GetExecutionDetail(ctx, execID)
	if detBefore.Movements[0].Status != "COMPLETED" || detBefore.Movements[1].Status != "PENDING" {
		t.Fatalf("expected M1=COMPLETED M2=PENDING while release failing, got M1=%s M2=%s", detBefore.Movements[0].Status, detBefore.Movements[1].Status)
	}
	if h.adapter.TaskCount() != 1 {
		t.Fatalf("M2 must not start while lease release failed, got %d tasks", h.adapter.TaskCount())
	}
	var heldCount int
	if err := pool.QueryRow(ctx, "SELECT COUNT(*) FROM wcs.resource_leases WHERE owner_id = $1", execID).Scan(&heldCount); err != nil {
		t.Fatalf("query resource_leases: %v", err)
	}
	if heldCount == 0 {
		t.Fatalf("expected leases to remain held in PostgreSQL when Release failed")
	}

	// Retry recovery while Release is STILL failing -> must stay paused, never resend M1
	if _, err := execSvc.RecoverInterruptedExecutions(ctx); err != nil {
		t.Fatalf("RecoverInterruptedExecutions while failing: %v", err)
	}
	if h.adapter.TaskCount() != 1 {
		t.Fatalf("expected M1 not resent and M2 still waiting, got %d tasks", h.adapter.TaskCount())
	}

	// Now lease release recovers -> RecoverInterruptedExecutions releases leases and resumes M2!
	flakyLease.mu.Lock()
	flakyLease.failRelease = false
	flakyLease.mu.Unlock()

	recovered, err := execSvc.RecoverInterruptedExecutions(ctx)
	if err != nil || recovered == 0 {
		t.Fatalf("RecoverInterruptedExecutions after recovery: recovered=%d err=%v", recovered, err)
	}

	finalDet := pollExecutionStatus(t, ts.URL, execID, domain.ExecStatusCompleted)
	if finalDet.Movements[0].Status != "COMPLETED" || finalDet.Movements[1].Status != "COMPLETED" {
		t.Fatalf("expected both movements COMPLETED, got %+v", finalDet.Movements)
	}
	if h.adapter.TaskCount() != 2 {
		t.Fatalf("expected exactly 2 tasks (M1 never resent, M2 ran once), got %d", h.adapter.TaskCount())
	}
	if err := pool.QueryRow(ctx, "SELECT COUNT(*) FROM wcs.resource_leases WHERE owner_id = $1", execID).Scan(&heldCount); err != nil {
		t.Fatalf("query resource_leases after completion: %v", err)
	}
	if heldCount != 0 {
		t.Fatalf("expected all leases released in PostgreSQL after completion, got %d remaining", heldCount)
	}
	if loc := getPalletLocation(t, ts.URL, h.siteID, "P01"); loc != "PACK-02" {
		t.Fatalf("expected P01 at PACK-02, got %q", loc)
	}
}

// =============================================================================
// P1 #1: SHUTTLE RESTART RIGHT AFTER PICK DONE -> MUST STAY PICKED, RUN PLACE ONCE
// =============================================================================

type simShuttleRecoveryAdapter struct {
	mu               sync.Mutex
	commandsByDevice map[string][]string
	counts           map[string]int // ActionType -> count
	byIdem           map[string]domain.CommandStatus
	pickAccepted     chan struct{}
	blockAfterAck    chan struct{}
}

func newSimShuttleRecoveryAdapter() *simShuttleRecoveryAdapter {
	return &simShuttleRecoveryAdapter{
		commandsByDevice: make(map[string][]string), counts: make(map[string]int),
		byIdem: make(map[string]domain.CommandStatus),
	}
}

func (a *simShuttleRecoveryAdapter) DriverName() string { return "shuttle_recovery_sim" }
func (a *simShuttleRecoveryAdapter) Mode() string       { return "SIM" }
func (a *simShuttleRecoveryAdapter) CancelCommand(_ context.Context, _ domain.Device, _ string) error {
	return nil
}
func (a *simShuttleRecoveryAdapter) QueryState(_ context.Context, dev domain.Device) (ports.DeviceSnapshot, error) {
	return ports.DeviceSnapshot{DeviceSN: dev.SN, Online: true, OpState: "IDLE"}, nil
}
func (a *simShuttleRecoveryAdapter) Count(action string) int {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.counts[action]
}
func (a *simShuttleRecoveryAdapter) ExecuteCommand(
	_ context.Context,
	dev domain.Device,
	cmd domain.Command,
	loadCode string,
	onAck func(ports.CommandAck),
	_ func(ports.DeviceProgress),
) (ports.CommandReceipt, error) {
	a.mu.Lock()
	a.counts[cmd.ActionType]++
	a.commandsByDevice[dev.SN] = append(a.commandsByDevice[dev.SN], cmd.ActionType)
	a.byIdem[cmd.IdempotencyKey] = domain.CmdStatusDone
	isPick := cmd.ActionType == "PICK"
	pickCh := a.pickAccepted
	blockCh := a.blockAfterAck
	if isPick {
		a.pickAccepted = nil
	}
	a.mu.Unlock()

	if onAck != nil {
		onAck(ports.CommandAck{CommandID: cmd.ID.String(), Accepted: true, AckedAt: time.Now().UTC()})
	}
	if isPick && pickCh != nil {
		close(pickCh)
	}
	if isPick && blockCh != nil {
		// Device finished PICK physically (reconciler will report DONE), but WCS stopped before receiving response
		<-blockCh
		return ports.CommandReceipt{}, context.Canceled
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
func (a *simShuttleRecoveryAdapter) ReconcileCommand(_ context.Context, dev domain.Device, cmd domain.Command) (ports.CommandReceipt, bool, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	st, ok := a.byIdem[cmd.IdempotencyKey]
	if !ok {
		return ports.CommandReceipt{}, false, nil
	}
	return ports.CommandReceipt{
		CommandID:    cmd.ID.String(),
		DeviceSN:     dev.SN,
		Status:       st,
		CurrentLevel: 2,
		ObservedAt:   time.Now().UTC(),
	}, true, nil
}

func TestPG_P1_ShuttleRestartAfterPickDone_StaysPickedThenRunsPlaceOnce(t *testing.T) {
	runShuttlePickRecovery(t, false)
}

func TestPG_ShuttleDelayedPickDoneKeepsAssignedDevice(t *testing.T) {
	runShuttlePickRecovery(t, true)
}

func runShuttlePickRecovery(t *testing.T, delayed bool) {
	pool := openTestPG(t)
	ctx := context.Background()

	txMgr := postgres.NewTxManager(pool)
	mapRepo := postgres.NewMapRepository(pool)
	execRepo := postgres.NewExecutionRepository(pool)
	wfRepo := postgres.NewWorkflowRepository(pool)
	leaseMgr := postgres.NewLeaseManager(pool)
	mapSvc := mapspace.NewService(mapRepo, txMgr)
	mapCache := engine.NewMapCache(mapSvc)

	adapter := newSimShuttleRecoveryAdapter()
	pickAccepted := make(chan struct{})
	adapter.pickAccepted = pickAccepted
	adapter.blockAfterAck = make(chan struct{})
	resolver := singleAdapterResolver{adapter: adapter}
	deviceSvc := device.NewService(execRepo, mapRepo, txMgr, resolver, nil)
	execSvc := execution.NewService(execRepo, wfRepo, mapRepo, txMgr, resolver, deviceSvc, mapCache, leaseMgr, zap.NewNop())

	suffix := uuid.NewString()[:8]
	site, err := mapSvc.UpsertSite(ctx, mapspace.UpsertSiteInput{
		SiteCode:    "SH-P1-" + suffix,
		Name:        "Shuttle P1 Recovery Site",
		Environment: domain.SiteEnvSimulation,
		Mode:        domain.SiteModeSimulation,
	})
	if err != nil {
		t.Fatalf("UpsertSite: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), "DELETE FROM wcs.resource_leases WHERE resource_key LIKE $1", "load:"+site.ID.String()+":%")
		_ = mapSvc.DeleteSite(context.Background(), site.ID)
	})

	area, err := mapSvc.UpsertOperationalArea(ctx, site.ID, mapspace.UpsertAreaInput{
		Code:          "SHUTTLE-A1",
		Name:          "Shuttle Area",
		AreaType:      domain.AreaTypeShuttleGrid,
		DispatchOwner: domain.DispatchOwnerWCS,
	})
	if err != nil {
		t.Fatalf("UpsertOperationalArea: %v", err)
	}

	mv, _ := mapSvc.CreateDraftMapVersion(ctx, site.ID)
	sm, _ := mapSvc.UpsertSubMap(ctx, mv.ID, mapspace.UpsertSubMapInput{
		AreaID:           &area.ID,
		Code:             "L01",
		FloorNo:          1,
		CoordinateSystem: domain.CoordGridMM,
	})
	if err := mapSvc.SaveSubMapLayout(ctx, sm.ID, mapspace.SaveSubMapLayoutInput{
		Nodes: []mapspace.LayoutNodeInput{
			{Code: "N-A01", X: 0, Y: 0, Z: 0, PointType: "STORAGE"},
			{Code: "N-OUT", X: 1200, Y: 0, Z: 0, PointType: "HANDOFF"},
		},
		Stations: []mapspace.LayoutStationInput{
			{Code: "ST-OUT-01", AreaID: &area.ID, NodeCode: "N-OUT", StationType: "HANDOFF"},
		},
		Bindings: []mapspace.LayoutBindingInput{
			{
				LocationCode: "A01", AreaID: &area.ID, LocationType: domain.LocationTypeStorage,
				BindingType: domain.BindingGraphNode, PhysicalSlotRef: "SH:A01", AccessNodeCode: "N-A01",
				DeviceAddress: json.RawMessage(`{"level":2}`),
			},
			{
				LocationCode: "OUT-01", AreaID: &area.ID, LocationType: domain.LocationTypeHandoff,
				BindingType: domain.BindingStation, PhysicalSlotRef: "SH:OUT-01", AccessNodeCode: "N-OUT", StationCode: "ST-OUT-01",
				DeviceAddress: json.RawMessage(`{"level":1}`),
			},
		},
	}); err != nil {
		t.Fatalf("SaveSubMapLayout: %v", err)
	}
	if _, _, err := mapSvc.PublishMapVersion(ctx, site.ID, mv.ID); err != nil {
		t.Fatalf("PublishMapVersion: %v", err)
	}

	dev, err := deviceSvc.UpsertDevice(ctx, site.ID, device.UpsertDeviceInput{
		AreaID:      area.ID,
		SN:          "SH-LIFT-" + suffix,
		Name:        "Shuttle Lifter",
		DeviceClass: domain.DeviceClassLifter,
		Driver:      adapter.DriverName(),
		Mode:        "SIM",
	})
	if err != nil {
		t.Fatalf("UpsertDevice: %v", err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), "DELETE FROM wcs.resource_leases WHERE resource_key = $1", "device:"+dev.Device.ID.String())
	})

	// Seed pallet P01 at A01
	slotA01, locA01 := "SH:A01", "A01"
	_ = execRepo.UpsertLoadUnitRuntime(ctx, domain.LoadUnitRuntime{
		SiteID: site.ID, LoadUnitCode: "P01", LoadUnitType: "PALLET",
		HolderType: "LOCATION", PhysicalSlotRef: &slotA01, LocationCode: &locA01,
	})

	api1 := httpadapter.NewServer(mapSvc, execSvc, deviceSvc, zap.NewNop(), httpadapter.Options{Mode: "release"})
	ts1 := httptest.NewServer(api1.Routes())
	defer ts1.Close()

	execID := "EXEC-SH-PICK-" + suffix
	st, _ := doJSON(t, http.MethodPost, fmt.Sprintf("%s/api/v1/wcs/sites/%s/executions", ts1.URL, site.ID), execution.CreateExecutionInput{
		ExecutionID:    execID,
		PlanningMode:   "GOAL_BASED",
		LoadUnitCode:   "P01",
		LoadUnitType:   "PALLET",
		FromLocationID: "A01",
		ToLocationID:   "OUT-01",
	})
	if st != http.StatusCreated {
		t.Fatalf("CreateExecution HTTP %d", st)
	}

	// Wait until PICK is accepted (and physically DONE on device while WCS freezes)
	select {
	case <-pickAccepted:
	case <-time.After(3 * time.Second):
		t.Fatalf("shuttle adapter never received PICK")
	}
	time.Sleep(50 * time.Millisecond)

	// Simulate WCS restart #1 with auto-resume OFF so we can inspect the exact post-PICK state
	execSvc2 := execution.NewService(execRepo, wfRepo, mapRepo, txMgr, resolver, deviceSvc, engine.NewMapCache(mapSvc), leaseMgr, zap.NewNop())
	execSvc2.SetAutoResume(false)
	defer close(adapter.blockAfterAck)

	var alternateSN string
	if delayed {
		alternateSN = "SH-ALT-" + suffix
		_, err := deviceSvc.UpsertDevice(ctx, site.ID, device.UpsertDeviceInput{
			AreaID: area.ID, SN: alternateSN, Name: "Station-bound alternate shuttle", DeviceClass: domain.DeviceClassLifter,
			Driver: adapter.DriverName(), Mode: "SIM", Config: json.RawMessage(`{"served_station_codes":["ST-OUT-01"]}`),
		})
		if err != nil {
			t.Fatal(err)
		}
		preferred, _, err := deviceSvc.Select(ctx, site.ID, area.ID, "SIMULATION", false, "ST-OUT-01")
		if err != nil || preferred.SN != alternateSN {
			t.Fatalf("expected alternate shuttle to win fresh selection, got %s: %v", preferred.SN, err)
		}
		adapter.mu.Lock()
		for key := range adapter.byIdem {
			adapter.byIdem[key] = domain.CmdStatusAcked
		}
		adapter.mu.Unlock()
	}

	if _, err := execSvc2.RecoverInterruptedExecutions(ctx); err != nil {
		t.Fatalf("RecoverInterruptedExecutions #1: %v", err)
	}

	if delayed {
		waiting, err := execSvc2.GetExecutionDetail(ctx, execID)
		if err != nil || waiting.Job.Status != domain.ExecStatusPendingVerification {
			t.Fatalf("expected pending verification after ACK: %v %v", waiting.Job.Status, err)
		}
		adapter.mu.Lock()
		for key := range adapter.byIdem {
			adapter.byIdem[key] = domain.CmdStatusDone
		}
		adapter.mu.Unlock()
		if _, err := execSvc2.ReconcileExecution(ctx, execID); err != nil {
			t.Fatal(err)
		}
	}
	detMid, err := execSvc2.GetExecutionDetail(ctx, execID)
	if err != nil {
		t.Fatalf("GetExecutionDetail: %v", err)
	}
	if detMid.Movements[0].Status != "PICKED" {
		t.Fatalf("expected movement status PICKED (NOT COMPLETED) after PICK DONE reconciliation, got %s", detMid.Movements[0].Status)
	}
	if detMid.Job.Status != domain.ExecStatusRunning {
		t.Fatalf("expected job still RUNNING before PLACE, got %s", detMid.Job.Status)
	}
	// Verify pallet P01 is held by DEVICE (NOT at OUT-01 yet!)
	lus, _ := execRepo.ListLoadUnitsBySite(ctx, site.ID)
	if len(lus) != 1 || lus[0].HolderType != "DEVICE" {
		t.Fatalf("expected P01 HolderType=DEVICE after PICK DONE, got %+v", lus)
	}
	if adapter.Count("PICK") != 1 || adapter.Count("PLACE") != 0 {
		t.Fatalf("expected PICK=1 PLACE=0 before resume, got PICK=%d PLACE=%d", adapter.Count("PICK"), adapter.Count("PLACE"))
	}

	// Now enable resume and let recovery finish the remaining PLACE -> RELEASE steps
	execSvc3 := execution.NewService(execRepo, wfRepo, mapRepo, txMgr, resolver, deviceSvc, engine.NewMapCache(mapSvc), leaseMgr, zap.NewNop())
	api3 := httpadapter.NewServer(mapSvc, execSvc3, deviceSvc, zap.NewNop(), httpadapter.Options{Mode: "release"})
	ts3 := httptest.NewServer(api3.Routes())
	defer ts3.Close()

	if delayed {
		_, err := pool.Exec(ctx, "UPDATE wcs.devices SET is_enabled=false WHERE id=$1", dev.Device.ID)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := execSvc3.RecoverInterruptedExecutions(ctx); err != nil {
			t.Fatal(err)
		}
		time.Sleep(100 * time.Millisecond)
		waiting, err := execSvc3.GetExecutionDetail(ctx, execID)
		if err != nil || waiting.Movements[0].Status != "PICKED" || adapter.Count("PLACE") != 0 {
			t.Fatalf("movement must wait for the carrying shuttle: %v", err)
		}
		if _, err := pool.Exec(ctx, "UPDATE wcs.devices SET is_enabled=true WHERE id=$1", dev.Device.ID); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := execSvc3.RecoverInterruptedExecutions(ctx); err != nil {
		t.Fatalf("RecoverInterruptedExecutions #2: %v", err)
	}

	finalDet := pollExecutionStatus(t, ts3.URL, execID, domain.ExecStatusCompleted)
	if finalDet.Movements[0].Status != "COMPLETED" {
		t.Fatalf("expected movement COMPLETED after PLACE, got %s", finalDet.Movements[0].Status)
	}
	if adapter.Count("PICK") != 1 || adapter.Count("PLACE") != 1 {
		t.Fatalf("expected PICK=1 (never resent) and PLACE=1 (exactly once), got PICK=%d PLACE=%d", adapter.Count("PICK"), adapter.Count("PLACE"))
	}
	if delayed {
		adapter.mu.Lock()
		defer adapter.mu.Unlock()
		if len(adapter.commandsByDevice[alternateSN]) != 0 {
			t.Fatalf("alternate shuttle received %v", adapter.commandsByDevice[alternateSN])
		}
		var places int
		for _, action := range adapter.commandsByDevice[dev.Device.SN] {
			if action == "PLACE" {
				places++
			}
		}
		if places != 1 {
			t.Fatalf("carrying shuttle received %d PLACE commands", places)
		}
	}
	if loc := getPalletLocation(t, ts3.URL, site.ID, "P01"); loc != "OUT-01" {
		t.Fatalf("expected P01 at OUT-01 after PLACE, got %q", loc)
	}
}

// =============================================================================
// P1 #2: LEASE RELEASE FAILURE ON LAST LEG -> PERIODIC WORKER RETRIES & CLOSES ONCE
// =============================================================================

type failOnNthReleaseLeaseManager struct {
	base           ports.ResourceLeaseManager
	mu             sync.Mutex
	failAfterCount int // fail Release once successful release count >= failAfterCount
	successCount   int
	failing        bool
}

func (m *failOnNthReleaseLeaseManager) ResumeVerifiedLease(ctx context.Context, key, owner string) error {
	return m.base.ResumeVerifiedLease(ctx, key, owner)
}
func (f *failOnNthReleaseLeaseManager) AcquireWithWait(ctx context.Context, key, owner string) error {
	return f.base.AcquireWithWait(ctx, key, owner)
}
func (f *failOnNthReleaseLeaseManager) Hold(ctx context.Context, key, owner, reason string) error {
	return f.base.Hold(ctx, key, owner, reason)
}
func (f *failOnNthReleaseLeaseManager) Release(ctx context.Context, key, owner string) error {
	f.mu.Lock()
	if f.failing && f.successCount >= f.failAfterCount {
		f.mu.Unlock()
		return fmt.Errorf("simulated last-leg lease release failure for %s", key)
	}
	f.mu.Unlock()
	if err := f.base.Release(ctx, key, owner); err != nil {
		return err
	}
	f.mu.Lock()
	f.successCount++
	f.mu.Unlock()
	return nil
}

func TestPG_P1_LeaseReleaseFailureOnLastLeg_PeriodicWorkerFinalizesOnce(t *testing.T) {
	pool := openTestPG(t)
	ctx := context.Background()

	h := newRecoveryHarness(t, pool, true)
	realLease := postgres.NewLeaseManager(pool)
	// M1 releases 2 leases (device + load) -> fail on M2 (after 2 successful releases)
	flakyLease := &failOnNthReleaseLeaseManager{base: realLease, failAfterCount: 2, failing: true}

	txMgr := postgres.NewTxManager(pool)
	mapRepo := postgres.NewMapRepository(pool)
	execRepo := postgres.NewExecutionRepository(pool)
	wfRepo := postgres.NewWorkflowRepository(pool)
	mapSvc := mapspace.NewService(mapRepo, txMgr)
	mapCache := engine.NewMapCache(mapSvc)
	resolver := singleAdapterResolver{adapter: &reconcilableRecoveryAdapter{simRecoveryAMRAdapter: h.adapter}}
	deviceSvc := device.NewService(execRepo, mapRepo, txMgr, resolver, nil)
	execSvc := execution.NewService(execRepo, wfRepo, mapRepo, txMgr, resolver, deviceSvc, mapCache, flakyLease, zap.NewNop())

	// Start periodic recovery worker in the same running process (no restart needed!)
	workerCtx, stopWorker := context.WithCancel(ctx)
	defer stopWorker()
	go execSvc.StartRecoveryWorker(workerCtx, 50*time.Millisecond)

	api := httpadapter.NewServer(mapSvc, execSvc, deviceSvc, zap.NewNop(), httpadapter.Options{Mode: "release"})
	ts := httptest.NewServer(api.Routes())
	defer ts.Close()

	execID := "EXEC-LAST-LEASE-" + uuid.NewString()[:8]
	createTwoLegPalletTask(t, ts.URL, h.siteID, execID)

	// Wait until BOTH M1 and M2 are COMPLETED and resource.release_pending is recorded on M2
	deadline := time.Now().Add(4 * time.Second)
	for time.Now().Before(deadline) {
		det, err := execSvc.GetExecutionDetail(ctx, execID)
		if err == nil && len(det.Movements) == 2 && det.Movements[0].Status == "COMPLETED" && det.Movements[1].Status == "COMPLETED" {
			for _, ev := range det.Events {
				if ev.EventType == "resource.release_pending" {
					goto verifiedPending
				}
			}
		}
		time.Sleep(15 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for M2 COMPLETED + resource.release_pending")

verifiedPending:
	// Job must still be RUNNING while lease release on last leg is failing, and no extra tasks sent
	detMid, _ := execSvc.GetExecutionDetail(ctx, execID)
	if detMid.Job.Status != domain.ExecStatusRunning {
		t.Fatalf("expected job still RUNNING while last-leg release failing, got %s", detMid.Job.Status)
	}
	if h.adapter.TaskCount() != 2 {
		t.Fatalf("expected exactly 2 tasks (no duplicate), got %d", h.adapter.TaskCount())
	}

	// Make lease release succeed -> periodic worker must release leases and close job COMPLETED once!
	flakyLease.mu.Lock()
	flakyLease.failing = false
	flakyLease.mu.Unlock()

	finalDet := pollExecutionStatus(t, ts.URL, execID, domain.ExecStatusCompleted)
	if h.adapter.TaskCount() != 2 {
		t.Fatalf("expected still exactly 2 tasks (never resent), got %d", h.adapter.TaskCount())
	}
	completedEvents := 0
	for _, ev := range finalDet.Events {
		if ev.EventType == "execution.completed" {
			completedEvents++
		}
	}
	if completedEvents != 1 {
		t.Fatalf("expected exactly 1 execution.completed event, got %d", completedEvents)
	}
	var heldCount int
	if err := pool.QueryRow(ctx, "SELECT COUNT(*) FROM wcs.resource_leases WHERE owner_id = $1", execID).Scan(&heldCount); err != nil {
		t.Fatalf("query resource_leases: %v", err)
	}
	if heldCount != 0 {
		t.Fatalf("expected 0 remaining leases in PostgreSQL, got %d", heldCount)
	}
}

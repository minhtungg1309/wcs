package execution

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"go.uber.org/zap"

	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/engine"
	"warehouse_wcs/internal/mapspace"
	"warehouse_wcs/internal/ports"
)

// =============================================================================
// IN-MEMORY TEST FAKES
// =============================================================================

type noopTxMgr struct{}

func (noopTxMgr) WithTx(ctx context.Context, fn func(ctx context.Context) error) error {
	return fn(ctx)
}

type memLeaseMgr struct {
	mu   sync.Mutex
	held map[string]string
}

func newMemLeaseMgr() *memLeaseMgr { return &memLeaseMgr{held: make(map[string]string)} }
func (m *memLeaseMgr) ResumeVerifiedLease(ctx context.Context, key, owner string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.held[key] != owner {
		return fmt.Errorf("lease owner mismatch")
	}
	return nil
}
func (m *memLeaseMgr) AcquireWithWait(_ context.Context, key, owner string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.held[key] = owner
	return nil
}
func (m *memLeaseMgr) Release(_ context.Context, key, _ string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.held, key)
	return nil
}
func (m *memLeaseMgr) Hold(_ context.Context, key, owner, _ string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.held[key] = "HOLD:" + owner
	return nil
}

type memExecRepo struct {
	mu       sync.Mutex
	devices  map[uuid.UUID][]domain.DeviceWithRuntime
	jobs     map[uuid.UUID]domain.ExecutionJob
	moves    map[uuid.UUID][]domain.ExecutionMovement
	cmds     map[uuid.UUID][]domain.Command
	events   map[string][]domain.OutboxEvent
	loadUnit map[string]domain.LoadUnitRuntime
}

func newMemExecRepo() *memExecRepo {
	return &memExecRepo{
		devices:  make(map[uuid.UUID][]domain.DeviceWithRuntime),
		jobs:     make(map[uuid.UUID]domain.ExecutionJob),
		moves:    make(map[uuid.UUID][]domain.ExecutionMovement),
		cmds:     make(map[uuid.UUID][]domain.Command),
		events:   make(map[string][]domain.OutboxEvent),
		loadUnit: make(map[string]domain.LoadUnitRuntime),
	}
}

func (r *memExecRepo) ListDevicesBySite(_ context.Context, siteID uuid.UUID) ([]domain.DeviceWithRuntime, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]domain.DeviceWithRuntime(nil), r.devices[siteID]...), nil
}
func (r *memExecRepo) UpsertDevice(_ context.Context, d domain.Device) (domain.Device, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.devices[d.SiteID] = append(r.devices[d.SiteID], domain.DeviceWithRuntime{Device: d})
	return d, nil
}
func (r *memExecRepo) DeleteDevice(_ context.Context, _, _ uuid.UUID) error { return nil }
func (r *memExecRepo) UpsertDeviceRuntime(_ context.Context, _ domain.DeviceRuntime) error {
	return nil
}
func (r *memExecRepo) ListLoadUnitsBySite(_ context.Context, _ uuid.UUID) ([]domain.LoadUnitRuntime, error) {
	return nil, nil
}
func (r *memExecRepo) UpsertLoadUnitRuntime(_ context.Context, lu domain.LoadUnitRuntime) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.loadUnit[lu.LoadUnitCode] = lu
	return nil
}
func (r *memExecRepo) CreateExecutionJob(_ context.Context, job domain.ExecutionJob) (domain.ExecutionJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.jobs[job.ID] = job
	return job, nil
}
func (r *memExecRepo) GetExecutionJobByID(_ context.Context, id uuid.UUID) (domain.ExecutionJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	j, ok := r.jobs[id]
	if !ok {
		return domain.ExecutionJob{}, domain.ErrNotFound
	}
	return j, nil
}
func (r *memExecRepo) GetExecutionJobByExternalID(_ context.Context, extID string) (domain.ExecutionJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, j := range r.jobs {
		if j.ExternalExecutionID == extID {
			return j, nil
		}
	}
	return domain.ExecutionJob{}, domain.ErrNotFound
}
func (r *memExecRepo) ListExecutionJobsBySite(_ context.Context, siteID uuid.UUID, _ int) ([]domain.ExecutionJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []domain.ExecutionJob
	for _, j := range r.jobs {
		if j.SiteID == siteID {
			out = append(out, j)
		}
	}
	return out, nil
}
func (r *memExecRepo) ListExecutionJobsByStatuses(_ context.Context, statuses []domain.ExecutionStatus, _ int) ([]domain.ExecutionJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	want := make(map[domain.ExecutionStatus]bool, len(statuses))
	for _, s := range statuses {
		want[s] = true
	}
	var out []domain.ExecutionJob
	for _, j := range r.jobs {
		if want[j.Status] {
			out = append(out, j)
		}
	}
	return out, nil
}
func (r *memExecRepo) UpdateExecutionJobStatus(_ context.Context, id uuid.UUID, status domain.ExecutionStatus, errCode, errMsg *string, finished bool) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	j := r.jobs[id]
	j.Status = status
	j.ErrorCode = errCode
	j.ErrorMessage = errMsg
	if finished {
		now := time.Now().UTC()
		j.FinishedAt = &now
	}
	r.jobs[id] = j
	return nil
}
func (r *memExecRepo) IncrementJobSequence(_ context.Context, id uuid.UUID) (int64, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	j := r.jobs[id]
	j.LastSequence++
	r.jobs[id] = j
	return j.LastSequence, nil
}
func (r *memExecRepo) InsertExecutionMovement(_ context.Context, m domain.ExecutionMovement) (domain.ExecutionMovement, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.moves[m.JobID] = append(r.moves[m.JobID], m)
	return m, nil
}
func (r *memExecRepo) ListMovementsByJob(_ context.Context, jobID uuid.UUID) ([]domain.ExecutionMovement, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]domain.ExecutionMovement(nil), r.moves[jobID]...), nil
}
func (r *memExecRepo) UpdateMovementStatus(_ context.Context, id uuid.UUID, status string, devID *uuid.UUID, markPicked, markPlaced bool) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now().UTC()
	for jobID, list := range r.moves {
		for i := range list {
			if list[i].ID == id {
				list[i].Status = status
				list[i].AssignedDeviceID = devID
				if markPicked {
					list[i].PickedAt = &now
				}
				if markPlaced {
					list[i].PlacedAt = &now
				}
				r.moves[jobID] = list
				return nil
			}
		}
	}
	return nil
}
func (r *memExecRepo) TransitionMovementStatus(_ context.Context, id uuid.UUID, fromStatus, toStatus string, devID *uuid.UUID, markPicked, markPlaced bool) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now().UTC()
	for jobID, list := range r.moves {
		for i := range list {
			if list[i].ID == id {
				if list[i].Status != fromStatus {
					return false, nil
				}
				list[i].Status = toStatus
				if devID != nil {
					list[i].AssignedDeviceID = devID
				}
				if markPicked {
					list[i].PickedAt = &now
				}
				if markPlaced {
					list[i].PlacedAt = &now
				}
				r.moves[jobID] = list
				return true, nil
			}
		}
	}
	return false, nil
}
func (r *memExecRepo) InsertCommand(_ context.Context, cmd domain.Command) (domain.Command, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.cmds[cmd.JobID] = append(r.cmds[cmd.JobID], cmd)
	return cmd, nil
}
func (r *memExecRepo) UpdateCommandStatus(_ context.Context, id uuid.UUID, status domain.CommandStatus, errCode, errMsg *string, resp []byte, markAcked, markFinished bool) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now().UTC()
	for jobID, list := range r.cmds {
		for i := range list {
			if list[i].ID == id {
				list[i].Status = status
				list[i].ErrorCode = errCode
				list[i].ErrorMessage = errMsg
				if len(resp) > 0 {
					list[i].ResponsePayload = resp
				}
				if markAcked {
					list[i].AckedAt = &now
				}
				if markFinished {
					list[i].FinishedAt = &now
				}
				r.cmds[jobID] = list
				return nil
			}
		}
	}
	return nil
}
func (r *memExecRepo) ListCommandsByJob(_ context.Context, jobID uuid.UUID) ([]domain.Command, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]domain.Command(nil), r.cmds[jobID]...), nil
}
func (r *memExecRepo) InsertOutboxEvent(_ context.Context, evt domain.OutboxEvent) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.events[evt.ExecutionID] = append(r.events[evt.ExecutionID], evt)
	return nil
}
func (r *memExecRepo) ListOutboxEventsByExecution(_ context.Context, externalExecID string, afterSeq int64) ([]domain.OutboxEvent, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []domain.OutboxEvent
	for _, e := range r.events[externalExecID] {
		if e.Sequence > afterSeq {
			out = append(out, e)
		}
	}
	return out, nil
}

type memMapRepo struct {
	ports.MapRepository
	mu        sync.RWMutex
	sites     map[uuid.UUID]domain.Site
	areas     map[uuid.UUID][]domain.OperationalArea
	versions  map[uuid.UUID]domain.MapVersion
	published map[uuid.UUID]uuid.UUID
	snapshots map[uuid.UUID]mapspace.MapSnapshot
}

func newMemMapRepo() *memMapRepo {
	return &memMapRepo{
		sites:     make(map[uuid.UUID]domain.Site),
		areas:     make(map[uuid.UUID][]domain.OperationalArea),
		versions:  make(map[uuid.UUID]domain.MapVersion),
		published: make(map[uuid.UUID]uuid.UUID),
		snapshots: make(map[uuid.UUID]mapspace.MapSnapshot),
	}
}

func (m *memMapRepo) putPublishedSnapshot(snap mapspace.MapSnapshot) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sites[snap.Site.ID] = snap.Site
	m.areas[snap.Site.ID] = snap.Areas
	snap.Version.Status = domain.MapVersionPublished
	m.versions[snap.Version.ID] = snap.Version
	m.published[snap.Site.ID] = snap.Version.ID
	m.snapshots[snap.Version.ID] = snap
}

func (m *memMapRepo) GetSiteByID(_ context.Context, id uuid.UUID) (domain.Site, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	s, ok := m.sites[id]
	if !ok {
		return domain.Site{}, domain.ErrNotFound
	}
	return s, nil
}
func (m *memMapRepo) ListOperationalAreas(_ context.Context, siteID uuid.UUID) ([]domain.OperationalArea, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return append([]domain.OperationalArea(nil), m.areas[siteID]...), nil
}
func (m *memMapRepo) GetMapVersionByID(_ context.Context, id uuid.UUID) (domain.MapVersion, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	mv, ok := m.versions[id]
	if !ok {
		return domain.MapVersion{}, domain.ErrNotFound
	}
	return mv, nil
}
func (m *memMapRepo) GetPublishedMapVersion(_ context.Context, siteID uuid.UUID) (domain.MapVersion, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	vid, ok := m.published[siteID]
	if !ok {
		return domain.MapVersion{}, domain.ErrNotFound
	}
	return m.versions[vid], nil
}
func (m *memMapRepo) ListSubMapsByVersion(_ context.Context, vid uuid.UUID) ([]domain.SubMap, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.snapshots[vid].SubMaps, nil
}
func (m *memMapRepo) ListNodesByVersion(_ context.Context, vid uuid.UUID) ([]domain.Node, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.snapshots[vid].Nodes, nil
}
func (m *memMapRepo) ListEdgesByVersion(_ context.Context, vid uuid.UUID) ([]domain.Edge, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.snapshots[vid].Edges, nil
}
func (m *memMapRepo) ListStationsByVersion(_ context.Context, vid uuid.UUID) ([]domain.Station, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.snapshots[vid].Stations, nil
}
func (m *memMapRepo) ListTopologyLinksByVersion(_ context.Context, vid uuid.UUID) ([]domain.TopologyLink, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.snapshots[vid].TopologyLinks, nil
}
func (m *memMapRepo) ListTrafficZonesByVersion(_ context.Context, vid uuid.UUID) ([]domain.TrafficZone, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.snapshots[vid].TrafficZones, nil
}
func (m *memMapRepo) ListLocationBindingsByVersion(_ context.Context, vid uuid.UUID) ([]domain.LocationBinding, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.snapshots[vid].Bindings, nil
}
func (m *memMapRepo) ListBindingAccessPointsByVersion(_ context.Context, vid uuid.UUID) ([]domain.BindingAccessPoint, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.snapshots[vid].AccessPoints, nil
}
func (m *memMapRepo) ListLocationCatalogBySite(_ context.Context, _ uuid.UUID) ([]domain.LocationCatalog, error) {
	return nil, nil
}

// Simulated Vendor AMR Fleet Adapter (optionally implements TaskReconciler)
type simVendorAMRAdapter struct {
	mu              sync.Mutex
	calls           []domain.Command
	busyDest        bool
	disconnectAfter bool
	acceptedByIdem  map[string]string // idemKey -> vendorTaskID
	startedCh       chan struct{}     // optional barrier for mid-flight tests
	releaseCh       chan struct{}
}

func newSimVendorAMRAdapter() *simVendorAMRAdapter {
	return &simVendorAMRAdapter{
		acceptedByIdem: make(map[string]string),
	}
}

func (a *simVendorAMRAdapter) DriverName() string { return "vendor_amr_sim" }
func (a *simVendorAMRAdapter) Mode() string       { return "SIM" }
func (a *simVendorAMRAdapter) CancelCommand(_ context.Context, _ domain.Device, _ string) error {
	return nil
}
func (a *simVendorAMRAdapter) QueryState(_ context.Context, dev domain.Device) (ports.DeviceSnapshot, error) {
	return ports.DeviceSnapshot{DeviceSN: dev.SN, Online: true, OpState: "IDLE"}, nil
}
func (a *simVendorAMRAdapter) ExecuteCommand(_ context.Context, dev domain.Device, cmd domain.Command, loadCode string, onAck func(ports.CommandAck), _ func(ports.DeviceProgress)) (ports.CommandReceipt, error) {
	a.mu.Lock()
	a.calls = append(a.calls, cmd)
	busy := a.busyDest
	disconnect := a.disconnectAfter
	startedCh := a.startedCh
	releaseCh := a.releaseCh
	a.startedCh = nil // fire barrier once
	taskID := fmt.Sprintf("VENDOR-TASK-%d", len(a.calls))
	if !busy {
		a.acceptedByIdem[cmd.IdempotencyKey] = taskID
	}
	a.mu.Unlock()

	if onAck != nil && !busy {
		onAck(ports.CommandAck{CommandID: taskID, Accepted: true, AckedAt: time.Now().UTC()})
	}
	if startedCh != nil {
		close(startedCh)
	}
	if releaseCh != nil {
		<-releaseCh
	}
	if busy {
		return ports.CommandReceipt{
			CommandID:    cmd.ID.String(),
			DeviceSN:     dev.SN,
			Status:       domain.CmdStatusFailed,
			ErrorCode:    "STATION_BUSY",
			ErrorMessage: "destination station is currently occupied",
			ObservedAt:   time.Now().UTC(),
		}, nil
	}
	if disconnect {
		return ports.CommandReceipt{}, fmt.Errorf("connection reset by vendor fleet API after task %s accepted", taskID)
	}
	return ports.CommandReceipt{
		CommandID:  taskID,
		DeviceSN:   dev.SN,
		Status:     domain.CmdStatusDone,
		LoadCode:   loadCode,
		ObservedAt: time.Now().UTC(),
	}, nil
}

// Reconcilable wrapper around simVendorAMRAdapter
type reconcilableVendorAMRAdapter struct {
	*simVendorAMRAdapter
}

func (r *reconcilableVendorAMRAdapter) ReconcileCommand(_ context.Context, dev domain.Device, cmd domain.Command) (ports.CommandReceipt, bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	taskID, ok := r.acceptedByIdem[cmd.IdempotencyKey]
	if !ok {
		return ports.CommandReceipt{}, false, nil
	}
	return ports.CommandReceipt{
		CommandID:  taskID,
		DeviceSN:   dev.SN,
		Status:     domain.CmdStatusDone,
		ObservedAt: time.Now().UTC(),
	}, true, nil
}

// Simulated Shuttle Lifter Adapter
type simShuttleAdapter struct {
	mu    sync.Mutex
	calls []domain.Command
}

func (a *simShuttleAdapter) DriverName() string { return "shuttle_sim" }
func (a *simShuttleAdapter) Mode() string       { return "SIM" }
func (a *simShuttleAdapter) CancelCommand(_ context.Context, _ domain.Device, _ string) error {
	return nil
}
func (a *simShuttleAdapter) QueryState(_ context.Context, dev domain.Device) (ports.DeviceSnapshot, error) {
	return ports.DeviceSnapshot{DeviceSN: dev.SN, Online: true, OpState: "IDLE"}, nil
}
func (a *simShuttleAdapter) ExecuteCommand(_ context.Context, dev domain.Device, cmd domain.Command, loadCode string, onAck func(ports.CommandAck), _ func(ports.DeviceProgress)) (ports.CommandReceipt, error) {
	a.mu.Lock()
	a.calls = append(a.calls, cmd)
	a.mu.Unlock()
	if onAck != nil {
		onAck(ports.CommandAck{CommandID: cmd.ID.String(), Accepted: true, AckedAt: time.Now().UTC()})
	}
	return ports.CommandReceipt{
		CommandID:    cmd.ID.String(),
		DeviceSN:     dev.SN,
		Status:       domain.CmdStatusDone,
		CurrentLevel: 2,
		LoadCode:     loadCode,
		ObservedAt:   time.Now().UTC(),
	}, nil
}

type staticDeviceSelector struct {
	byArea map[uuid.UUID]struct {
		dev     domain.Device
		adapter ports.DeviceAdapter
	}
}

func (s *staticDeviceSelector) ListDevices(_ context.Context, _ uuid.UUID) ([]domain.DeviceWithRuntime, error) {
	return nil, nil
}
func (s *staticDeviceSelector) Select(_ context.Context, _, areaID uuid.UUID, _ string, _ bool, _ ...string) (domain.Device, ports.DeviceAdapter, error) {
	entry, ok := s.byArea[areaID]
	if !ok {
		return domain.Device{}, nil, fmt.Errorf("no device registered for area %s", areaID)
	}
	return entry.dev, entry.adapter, nil
}

func waitForJobTerminal(t *testing.T, svc *Service, jobID string, wantStatuses ...domain.ExecutionStatus) ExecutionDetail {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		det, err := svc.GetExecutionDetail(context.Background(), jobID)
		if err == nil {
			for _, st := range wantStatuses {
				if det.Job.Status == st {
					return det
				}
			}
		}
		time.Sleep(10 * time.Millisecond)
	}
	det, _ := svc.GetExecutionDetail(context.Background(), jobID)
	t.Fatalf("timed out waiting for job %s to reach %v (current status=%s, err=%v)", jobID, wantStatuses, det.Job.Status, det.Job.ErrorMessage)
	return ExecutionDetail{}
}

// Helper to build an AMR site snapshot (A01 with 2 faces + PACK-02)
func buildAMRSiteSnapshot(siteID, areaID, versionID uuid.UUID, revision int64, a01PickStationCode string) mapspace.MapSnapshot {
	smID := uuid.New()
	nFront := uuid.New()
	nBack := uuid.New()
	nPack := uuid.New()
	stPick := uuid.New()
	stPlace := uuid.New()
	stPack := uuid.New()
	bA01 := uuid.New()
	bPack := uuid.New()
	carrierClass := string(domain.DeviceClassCarrier)

	return mapspace.MapSnapshot{
		Site: domain.Site{ID: siteID, SiteCode: "SITE-AMR", Name: "AMR Site", Environment: domain.SiteEnvSimulation, Mode: domain.SiteModeSimulation},
		Version: domain.MapVersion{
			ID:       versionID,
			SiteID:   siteID,
			Revision: revision,
			Status:   domain.MapVersionPublished,
		},
		Areas: []domain.OperationalArea{
			{ID: areaID, SiteID: siteID, Code: "AMR-FLEET", Name: "AMR Fleet Area", AreaType: domain.AreaTypeFreeSpace, DispatchOwner: domain.DispatchOwnerVendor},
		},
		SubMaps: []domain.SubMap{
			{ID: smID, SiteID: siteID, AreaID: &areaID, MapVersionID: versionID, Code: "AMR-F1", FloorNo: 1, CoordinateSystem: domain.CoordContinuousMM},
		},
		Nodes: []domain.Node{
			{ID: nFront, SubMapID: smID, Code: "N-A01-FRONT", X: 1350, Y: 2475, Z: 320, HeadingDeg: 90, PointType: "HANDOFF", IsEnabled: true},
			{ID: nBack, SubMapID: smID, Code: "N-A01-BACK", X: 1580, Y: 2510, Z: 320, HeadingDeg: 270, PointType: "HANDOFF", IsEnabled: true},
			{ID: nPack, SubMapID: smID, Code: "N-PACK-02", X: 8420, Y: 3150, Z: 320, HeadingDeg: 180, PointType: "HANDOFF", IsEnabled: true},
		},
		Stations: []domain.Station{
			{ID: stPick, SiteID: siteID, AreaID: areaID, MapVersionID: versionID, SubMapID: &smID, NodeID: &nFront, Code: a01PickStationCode, StationType: "WORKSTATION"},
			{ID: stPlace, SiteID: siteID, AreaID: areaID, MapVersionID: versionID, SubMapID: &smID, NodeID: &nBack, Code: "ST-A01-PLACE", StationType: "WORKSTATION"},
			{ID: stPack, SiteID: siteID, AreaID: areaID, MapVersionID: versionID, SubMapID: &smID, NodeID: &nPack, Code: "ST-PACK-02", StationType: "WORKSTATION"},
		},
		Bindings: []domain.LocationBinding{
			{ID: bA01, SiteID: siteID, MapVersionID: versionID, AreaID: areaID, LocationCode: "A01", LocationType: domain.LocationTypeStorage, BindingType: domain.BindingStation, PhysicalSlotRef: "AMR:A01", IsEnabled: true},
			{ID: bPack, SiteID: siteID, MapVersionID: versionID, AreaID: areaID, LocationCode: "PACK-02", LocationType: domain.LocationTypeHandoff, BindingType: domain.BindingStation, PhysicalSlotRef: "AMR:PACK-02", IsEnabled: true},
		},
		AccessPoints: []domain.BindingAccessPoint{
			// A01: front face PICK, back face PLACE
			{ID: uuid.New(), BindingID: bA01, SubMapID: &smID, AccessNodeID: &nFront, StationID: &stPick, Operation: "PICK", ApproachDir: 90, DeviceClass: &carrierClass, Priority: 1, IsEnabled: true},
			{ID: uuid.New(), BindingID: bA01, SubMapID: &smID, AccessNodeID: &nBack, StationID: &stPlace, Operation: "PLACE", ApproachDir: 270, DeviceClass: &carrierClass, Priority: 2, IsEnabled: true},
			// PACK-02: station for PLACE
			{ID: uuid.New(), BindingID: bPack, SubMapID: &smID, AccessNodeID: &nPack, StationID: &stPack, Operation: "PLACE", ApproachDir: 180, DeviceClass: &carrierClass, Priority: 1, IsEnabled: true},
		},
	}
}

// Helper to build a 2-floor Shuttle site snapshot (also using WMS location A01!)
func buildShuttleSiteSnapshot(siteID, areaID, versionID uuid.UUID) mapspace.MapSnapshot {
	sm1 := uuid.New()
	sm2 := uuid.New()
	nLift1 := uuid.New()
	nLift2 := uuid.New()
	nSlotA01 := uuid.New()
	nOut1 := uuid.New()
	stLift1 := uuid.New()
	stLift2 := uuid.New()
	stOut1 := uuid.New()
	bA01 := uuid.New()
	bOut := uuid.New()

	return mapspace.MapSnapshot{
		Site:    domain.Site{ID: siteID, SiteCode: "SITE-SHUTTLE", Name: "Shuttle 2F Site", Environment: domain.SiteEnvSimulation, Mode: domain.SiteModeSimulation},
		Version: domain.MapVersion{ID: versionID, SiteID: siteID, Revision: 1, Status: domain.MapVersionPublished},
		Areas: []domain.OperationalArea{
			{ID: areaID, SiteID: siteID, Code: "SHUTTLE-MAIN", Name: "Shuttle Area", AreaType: domain.AreaTypeShuttleGrid, DispatchOwner: domain.DispatchOwnerWCS},
		},
		SubMaps: []domain.SubMap{
			{ID: sm1, SiteID: siteID, AreaID: &areaID, MapVersionID: versionID, Code: "L01", FloorNo: 1, CoordinateSystem: domain.CoordGridMM},
			{ID: sm2, SiteID: siteID, AreaID: &areaID, MapVersionID: versionID, Code: "L02", FloorNo: 2, CoordinateSystem: domain.CoordGridMM},
		},
		Nodes: []domain.Node{
			{ID: nLift1, SubMapID: sm1, Code: "N01", X: 0, Y: 0, Z: 0, PointType: "TRANSFER", IsEnabled: true},
			{ID: nOut1, SubMapID: sm1, Code: "OUT-1", X: 1200, Y: 0, Z: 0, PointType: "HANDOFF", IsEnabled: true},
			{ID: nLift2, SubMapID: sm2, Code: "N01", X: 0, Y: 0, Z: 1000, PointType: "TRANSFER", IsEnabled: true},
			{ID: nSlotA01, SubMapID: sm2, Code: "A01-NODE", X: 1200, Y: 0, Z: 1000, PointType: "STORAGE", IsEnabled: true},
		},
		Edges: []domain.Edge{
			{ID: uuid.New(), SubMapID: sm1, FromNodeID: nLift1, ToNodeID: nOut1, IsEnabled: true},
			{ID: uuid.New(), SubMapID: sm1, FromNodeID: nOut1, ToNodeID: nLift1, IsEnabled: true},
			{ID: uuid.New(), SubMapID: sm2, FromNodeID: nSlotA01, ToNodeID: nLift2, IsEnabled: true},
			{ID: uuid.New(), SubMapID: sm2, FromNodeID: nLift2, ToNodeID: nSlotA01, IsEnabled: true},
		},
		Stations: []domain.Station{
			{ID: stLift1, SiteID: siteID, AreaID: areaID, MapVersionID: versionID, SubMapID: &sm1, NodeID: &nLift1, Code: "ST-SH-LIFT-L01", StationType: "ELEVATOR_PORT"},
			{ID: stLift2, SiteID: siteID, AreaID: areaID, MapVersionID: versionID, SubMapID: &sm2, NodeID: &nLift2, Code: "ST-SH-LIFT-L02", StationType: "ELEVATOR_PORT"},
			{ID: stOut1, SiteID: siteID, AreaID: areaID, MapVersionID: versionID, SubMapID: &sm1, NodeID: &nOut1, Code: "ST-SH-OUT-01", StationType: "HANDOFF"},
		},
		TopologyLinks: []domain.TopologyLink{
			{ID: uuid.New(), MapVersionID: versionID, FromStationID: stLift1, ToStationID: stLift2, LinkType: "VERTICAL_ELEVATOR", Bidirectional: true, IsEnabled: true},
		},
		Bindings: []domain.LocationBinding{
			{ID: bA01, SiteID: siteID, MapVersionID: versionID, AreaID: areaID, LocationCode: "A01", LocationType: domain.LocationTypeStorage, BindingType: domain.BindingGraphNode, PhysicalSlotRef: "SH:L02:A01", DeviceAddress: json.RawMessage(`{"level":2}`), IsEnabled: true},
			{ID: bOut, SiteID: siteID, MapVersionID: versionID, AreaID: areaID, LocationCode: "OUT-01", LocationType: domain.LocationTypeHandoff, BindingType: domain.BindingStation, PhysicalSlotRef: "SH:L01:OUT-01", DeviceAddress: json.RawMessage(`{"level":1}`), IsEnabled: true},
		},
		AccessPoints: []domain.BindingAccessPoint{
			{ID: uuid.New(), BindingID: bA01, SubMapID: &sm2, AccessNodeID: &nSlotA01, StationID: &stLift2, Operation: "BOTH", Priority: 1, IsEnabled: true},
			{ID: uuid.New(), BindingID: bOut, SubMapID: &sm1, AccessNodeID: &nOut1, StationID: &stOut1, Operation: "BOTH", Priority: 1, IsEnabled: true},
		},
	}
}

// =============================================================================
// PHASE 3 TESTS — AMR VENDOR STATION DISPATCH & RECONCILIATION
// =============================================================================

func TestPhase3_AMRVendorStationDispatch_A01ToPack02(t *testing.T) {
	siteID, areaID, mvID := uuid.New(), uuid.New(), uuid.New()
	mapRepo := newMemMapRepo()
	mapRepo.putPublishedSnapshot(buildAMRSiteSnapshot(siteID, areaID, mvID, 1, "ST-A01-PICK"))

	mapSvc := mapspace.NewService(mapRepo, noopTxMgr{})
	cache := engine.NewMapCache(mapSvc)
	execRepo := newMemExecRepo()
	adapter := newSimVendorAMRAdapter()
	selector := &staticDeviceSelector{
		byArea: map[uuid.UUID]struct {
			dev     domain.Device
			adapter ports.DeviceAdapter
		}{
			areaID: {
				dev:     domain.Device{ID: uuid.New(), SiteID: siteID, AreaID: areaID, SN: "AMR-FLEET-01", DeviceClass: domain.DeviceClassCarrier, Mode: "SIM", IsEnabled: true},
				adapter: adapter,
			},
		},
	}

	svc := NewService(execRepo, nil, mapRepo, noopTxMgr{}, nil, selector, cache, newMemLeaseMgr(), zap.NewNop())

	created, err := svc.CreateExecution(context.Background(), siteID, CreateExecutionInput{
		ExecutionID:    "EXEC-AMR-01",
		LoadUnitCode:   "TRAY-001",
		FromLocationID: "A01",
		ToLocationID:   "PACK-02",
	})
	if err != nil {
		t.Fatalf("CreateExecution failed: %v", err)
	}

	det := waitForJobTerminal(t, svc, created.Job.ID.String(), domain.ExecStatusCompleted, domain.ExecStatusFailed)
	if det.Job.Status != domain.ExecStatusCompleted {
		t.Fatalf("want COMPLETED, got %s (err=%v)", det.Job.Status, det.Job.ErrorMessage)
	}
	if len(det.Commands) != 1 {
		t.Fatalf("expected 1 vendor TRANSFER command, got %d", len(det.Commands))
	}
	var payload map[string]any
	if err := json.Unmarshal(det.Commands[0].TargetAddress, &payload); err != nil {
		t.Fatalf("unmarshal TargetAddress: %v", err)
	}
	if payload["from_station_code"] != "ST-A01-PICK" || payload["to_station_code"] != "ST-PACK-02" {
		t.Fatalf("unexpected stations in vendor request: %+v", payload)
	}
	if payload["map_version_id"] != mvID.String() {
		t.Fatalf("expected map_version_id=%s, got %v", mvID, payload["map_version_id"])
	}
}

func TestPhase3_AMRVendorStationBusy_NoDuplicateTask(t *testing.T) {
	siteID, areaID, mvID := uuid.New(), uuid.New(), uuid.New()
	mapRepo := newMemMapRepo()
	mapRepo.putPublishedSnapshot(buildAMRSiteSnapshot(siteID, areaID, mvID, 1, "ST-A01-PICK"))

	mapSvc := mapspace.NewService(mapRepo, noopTxMgr{})
	cache := engine.NewMapCache(mapSvc)
	execRepo := newMemExecRepo()
	adapter := newSimVendorAMRAdapter()
	adapter.busyDest = true
	selector := &staticDeviceSelector{
		byArea: map[uuid.UUID]struct {
			dev     domain.Device
			adapter ports.DeviceAdapter
		}{
			areaID: {
				dev:     domain.Device{ID: uuid.New(), SiteID: siteID, AreaID: areaID, SN: "AMR-FLEET-01", DeviceClass: domain.DeviceClassCarrier, Mode: "SIM", IsEnabled: true},
				adapter: adapter,
			},
		},
	}

	svc := NewService(execRepo, nil, mapRepo, noopTxMgr{}, nil, selector, cache, newMemLeaseMgr(), zap.NewNop())

	created, err := svc.CreateExecution(context.Background(), siteID, CreateExecutionInput{
		ExecutionID:    "EXEC-AMR-BUSY",
		LoadUnitCode:   "TRAY-002",
		FromLocationID: "A01",
		ToLocationID:   "PACK-02",
	})
	if err != nil {
		t.Fatalf("CreateExecution failed: %v", err)
	}

	det := waitForJobTerminal(t, svc, created.Job.ID.String(), domain.ExecStatusFailed)
	if det.Job.ErrorCode == nil || *det.Job.ErrorCode != "STATION_BUSY" {
		t.Fatalf("expected ErrorCode=STATION_BUSY, got %v", det.Job.ErrorCode)
	}
	if len(adapter.calls) != 1 {
		t.Fatalf("expected exactly 1 call (no duplicate task), got %d", len(adapter.calls))
	}
}

func TestPhase3_AMRVendorDisconnect_ReconciledWithoutDuplicate(t *testing.T) {
	siteID, areaID, mvID := uuid.New(), uuid.New(), uuid.New()
	mapRepo := newMemMapRepo()
	mapRepo.putPublishedSnapshot(buildAMRSiteSnapshot(siteID, areaID, mvID, 1, "ST-A01-PICK"))

	mapSvc := mapspace.NewService(mapRepo, noopTxMgr{})
	cache := engine.NewMapCache(mapSvc)
	execRepo := newMemExecRepo()
	base := newSimVendorAMRAdapter()
	base.disconnectAfter = true
	adapter := &reconcilableVendorAMRAdapter{simVendorAMRAdapter: base}
	selector := &staticDeviceSelector{
		byArea: map[uuid.UUID]struct {
			dev     domain.Device
			adapter ports.DeviceAdapter
		}{
			areaID: {
				dev:     domain.Device{ID: uuid.New(), SiteID: siteID, AreaID: areaID, SN: "AMR-FLEET-01", DeviceClass: domain.DeviceClassCarrier, Mode: "SIM", IsEnabled: true},
				adapter: adapter,
			},
		},
	}

	svc := NewService(execRepo, nil, mapRepo, noopTxMgr{}, nil, selector, cache, newMemLeaseMgr(), zap.NewNop())
	created, err := svc.CreateExecution(context.Background(), siteID, CreateExecutionInput{
		ExecutionID:    "EXEC-AMR-RECONCILE",
		LoadUnitCode:   "TRAY-003",
		FromLocationID: "A01",
		ToLocationID:   "PACK-02",
	})
	if err != nil {
		t.Fatalf("CreateExecution failed: %v", err)
	}

	det := waitForJobTerminal(t, svc, created.Job.ID.String(), domain.ExecStatusCompleted, domain.ExecStatusFailed, domain.ExecStatusPendingVerification)
	if det.Job.Status != domain.ExecStatusCompleted {
		t.Fatalf("expected reconciled job to COMPLETE, got %s", det.Job.Status)
	}
	if len(base.calls) != 1 {
		t.Fatalf("expected 1 ExecuteCommand call (no duplicate task), got %d", len(base.calls))
	}
}

func TestPhase3_AMRVendorDisconnect_NoReconciler_HoldsPendingVerification(t *testing.T) {
	siteID, areaID, mvID := uuid.New(), uuid.New(), uuid.New()
	mapRepo := newMemMapRepo()
	mapRepo.putPublishedSnapshot(buildAMRSiteSnapshot(siteID, areaID, mvID, 1, "ST-A01-PICK"))

	mapSvc := mapspace.NewService(mapRepo, noopTxMgr{})
	cache := engine.NewMapCache(mapSvc)
	execRepo := newMemExecRepo()
	adapter := newSimVendorAMRAdapter() // does NOT implement TaskReconciler
	adapter.disconnectAfter = true
	selector := &staticDeviceSelector{
		byArea: map[uuid.UUID]struct {
			dev     domain.Device
			adapter ports.DeviceAdapter
		}{
			areaID: {
				dev:     domain.Device{ID: uuid.New(), SiteID: siteID, AreaID: areaID, SN: "AMR-FLEET-01", DeviceClass: domain.DeviceClassCarrier, Mode: "SIM", IsEnabled: true},
				adapter: adapter,
			},
		},
	}

	svc := NewService(execRepo, nil, mapRepo, noopTxMgr{}, nil, selector, cache, newMemLeaseMgr(), zap.NewNop())
	created, err := svc.CreateExecution(context.Background(), siteID, CreateExecutionInput{
		ExecutionID:    "EXEC-AMR-VERIFY",
		LoadUnitCode:   "TRAY-004",
		FromLocationID: "A01",
		ToLocationID:   "PACK-02",
	})
	if err != nil {
		t.Fatalf("CreateExecution failed: %v", err)
	}

	det := waitForJobTerminal(t, svc, created.Job.ID.String(), domain.ExecStatusPendingVerification, domain.ExecStatusFailed)
	if det.Job.Status != domain.ExecStatusPendingVerification {
		t.Fatalf("expected PENDING_VERIFICATION, got %s", det.Job.Status)
	}
	if len(adapter.calls) != 1 {
		t.Fatalf("expected 1 ExecuteCommand call (no duplicate task), got %d", len(adapter.calls))
	}

	// Operator verifies externally and closes job as COMPLETED
	closed, err := svc.ResolvePendingVerification(context.Background(), created.Job.ID.String(), domain.ExecStatusCompleted, "verified on vendor console")
	if err != nil {
		t.Fatalf("ResolvePendingVerification failed: %v", err)
	}
	if closed.Status != domain.ExecStatusCompleted {
		t.Fatalf("expected COMPLETED after verification, got %s", closed.Status)
	}
}

// =============================================================================
// PHASE 4 TEST — CONCURRENT TWO SITES (SHUTTLE + AMR) & LIVE MAP PUBLISH
// =============================================================================

func TestPhase4_ConcurrentTwoSites_ShuttleAndAMR_WithLiveMapPublish(t *testing.T) {
	ctx := context.Background()
	mapRepo := newMemMapRepo()

	// Step 1: Create 2-floor Shuttle site and Continuous-MM AMR site, both using WMS code A01
	shuttleSiteID, shuttleAreaID, shuttleMv1 := uuid.New(), uuid.New(), uuid.New()
	amrSiteID, amrAreaID, amrMv1 := uuid.New(), uuid.New(), uuid.New()

	mapRepo.putPublishedSnapshot(buildShuttleSiteSnapshot(shuttleSiteID, shuttleAreaID, shuttleMv1))
	mapRepo.putPublishedSnapshot(buildAMRSiteSnapshot(amrSiteID, amrAreaID, amrMv1, 1, "ST-A01-V1"))

	mapSvc := mapspace.NewService(mapRepo, noopTxMgr{})
	cache := engine.NewMapCache(mapSvc)
	execRepo := newMemExecRepo()

	shuttleAdapter := &simShuttleAdapter{}
	amrAdapter := newSimVendorAMRAdapter()
	amrAdapter.startedCh = make(chan struct{})
	amrAdapter.releaseCh = make(chan struct{})

	selector := &staticDeviceSelector{
		byArea: map[uuid.UUID]struct {
			dev     domain.Device
			adapter ports.DeviceAdapter
		}{
			shuttleAreaID: {
				dev:     domain.Device{ID: uuid.New(), SiteID: shuttleSiteID, AreaID: shuttleAreaID, SN: "SH-LIFT-01", DeviceClass: domain.DeviceClassLifter, Mode: "SIM", IsEnabled: true},
				adapter: shuttleAdapter,
			},
			amrAreaID: {
				dev:     domain.Device{ID: uuid.New(), SiteID: amrSiteID, AreaID: amrAreaID, SN: "AMR-FLEET-01", DeviceClass: domain.DeviceClassCarrier, Mode: "SIM", IsEnabled: true},
				adapter: amrAdapter,
			},
		},
	}

	svc := NewService(execRepo, nil, mapRepo, noopTxMgr{}, nil, selector, cache, newMemLeaseMgr(), zap.NewNop())

	// Step 2: Send commands concurrently to both sites (both from WMS A01)
	amrJob1, err := svc.CreateExecution(ctx, amrSiteID, CreateExecutionInput{
		ExecutionID:    "EXEC-P4-AMR-1",
		LoadUnitCode:   "LU-AMR-1",
		FromLocationID: "A01",
		ToLocationID:   "PACK-02",
	})
	if err != nil {
		t.Fatalf("AMR job 1 failed: %v", err)
	}
	shJob1, err := svc.CreateExecution(ctx, shuttleSiteID, CreateExecutionInput{
		ExecutionID:    "EXEC-P4-SH-1",
		LoadUnitCode:   "LU-SH-1",
		FromLocationID: "A01",
		ToLocationID:   "OUT-01",
	})
	if err != nil {
		t.Fatalf("Shuttle job 1 failed: %v", err)
	}

	// Wait until AMR job 1 is actively in flight inside the vendor adapter
	select {
	case <-amrAdapter.startedCh:
	case <-time.After(2 * time.Second):
		t.Fatalf("AMR job 1 never reached vendor adapter")
	}

	// Step 3: While AMR job 1 is running, publish Map Version 2 for AMR site with renamed station ST-A01-V2
	amrMv2 := uuid.New()
	mapRepo.putPublishedSnapshot(buildAMRSiteSnapshot(amrSiteID, amrAreaID, amrMv2, 2, "ST-A01-V2"))

	// Allow AMR job 1 to finish and immediately dispatch AMR job 2 + Shuttle job 2
	close(amrAdapter.releaseCh)

	amrJob2, err := svc.CreateExecution(ctx, amrSiteID, CreateExecutionInput{
		ExecutionID:    "EXEC-P4-AMR-2",
		LoadUnitCode:   "LU-AMR-2",
		FromLocationID: "A01",
		ToLocationID:   "PACK-02",
	})
	if err != nil {
		t.Fatalf("AMR job 2 failed: %v", err)
	}
	shJob2, err := svc.CreateExecution(ctx, shuttleSiteID, CreateExecutionInput{
		ExecutionID:    "EXEC-P4-SH-2",
		LoadUnitCode:   "LU-SH-2",
		FromLocationID: "A01",
		ToLocationID:   "OUT-01",
	})
	if err != nil {
		t.Fatalf("Shuttle job 2 failed: %v", err)
	}

	// Step 4: Verify all 4 jobs completed and audit trail matches site, map_version, WMS code, access_point, station, and result
	detAMR1 := waitForJobTerminal(t, svc, amrJob1.Job.ID.String(), domain.ExecStatusCompleted)
	detAMR2 := waitForJobTerminal(t, svc, amrJob2.Job.ID.String(), domain.ExecStatusCompleted)
	detSH1 := waitForJobTerminal(t, svc, shJob1.Job.ID.String(), domain.ExecStatusCompleted)
	detSH2 := waitForJobTerminal(t, svc, shJob2.Job.ID.String(), domain.ExecStatusCompleted)

	// AMR job 1 kept Map Version 1 & station ST-A01-V1
	if detAMR1.Job.MapVersionID != amrMv1 {
		t.Fatalf("AMR job 1 map_version_id=%s, want v1=%s", detAMR1.Job.MapVersionID, amrMv1)
	}
	var p1 map[string]any
	_ = json.Unmarshal(detAMR1.Commands[0].TargetAddress, &p1)
	if p1["from_station_code"] != "ST-A01-V1" || p1["to_station_code"] != "ST-PACK-02" || p1["from_access_point_id"] == "" {
		t.Fatalf("AMR job 1 audit mismatch: %+v", p1)
	}

	// AMR job 2 used Map Version 2 & new station ST-A01-V2
	if detAMR2.Job.MapVersionID != amrMv2 {
		t.Fatalf("AMR job 2 map_version_id=%s, want v2=%s", detAMR2.Job.MapVersionID, amrMv2)
	}
	var p2 map[string]any
	_ = json.Unmarshal(detAMR2.Commands[0].TargetAddress, &p2)
	if p2["from_station_code"] != "ST-A01-V2" || p2["to_station_code"] != "ST-PACK-02" || p2["from_access_point_id"] == "" {
		t.Fatalf("AMR job 2 audit mismatch: %+v", p2)
	}

	// Both Shuttle jobs stayed on Shuttle site's map version and targeted elevator port ST-SH-LIFT-L02 for A01 PICK
	for name, detSH := range map[string]ExecutionDetail{"SH1": detSH1, "SH2": detSH2} {
		if detSH.Job.SiteID != shuttleSiteID || detSH.Job.MapVersionID != shuttleMv1 {
			t.Fatalf("%s site/map mismatch: site=%s mv=%s", name, detSH.Job.SiteID, detSH.Job.MapVersionID)
		}
		foundPick := false
		for _, c := range detSH.Commands {
			if c.ActionType == "PICK" {
				var sp map[string]any
				_ = json.Unmarshal(c.TargetAddress, &sp)
				if sp["station_code"] == "ST-SH-LIFT-L02" && sp["location_code"] == "A01" && sp["access_point_id"] != "" {
					foundPick = true
				}
			}
		}
		if !foundPick {
			t.Fatalf("%s expected PICK command with station_code=ST-SH-LIFT-L02 and location_code=A01", name)
		}
	}
}

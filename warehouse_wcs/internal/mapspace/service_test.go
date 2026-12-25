package mapspace

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/google/uuid"

	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/ports"
)

type fakeTxManager struct{}

func (fakeTxManager) WithTx(ctx context.Context, fn func(txCtx context.Context) error) error {
	return fn(ctx)
}

type memMapRepo struct {
	sites    map[uuid.UUID]domain.Site
	areas    map[uuid.UUID]domain.OperationalArea
	versions map[uuid.UUID]domain.MapVersion
	subMaps  map[uuid.UUID]domain.SubMap
	nodes    map[uuid.UUID]domain.Node
	edges    map[uuid.UUID]domain.Edge
	stations map[uuid.UUID]domain.Station
	links    map[uuid.UUID]domain.TopologyLink
	zones    map[uuid.UUID]domain.TrafficZone
	catalogs map[uuid.UUID]domain.LocationCatalog
	bindings map[uuid.UUID]domain.LocationBinding
	aps      map[uuid.UUID]domain.BindingAccessPoint
}

func newMemMapRepo() *memMapRepo {
	return &memMapRepo{
		sites:    make(map[uuid.UUID]domain.Site),
		areas:    make(map[uuid.UUID]domain.OperationalArea),
		versions: make(map[uuid.UUID]domain.MapVersion),
		subMaps:  make(map[uuid.UUID]domain.SubMap),
		nodes:    make(map[uuid.UUID]domain.Node),
		edges:    make(map[uuid.UUID]domain.Edge),
		stations: make(map[uuid.UUID]domain.Station),
		links:    make(map[uuid.UUID]domain.TopologyLink),
		zones:    make(map[uuid.UUID]domain.TrafficZone),
		catalogs: make(map[uuid.UUID]domain.LocationCatalog),
		bindings: make(map[uuid.UUID]domain.LocationBinding),
		aps:      make(map[uuid.UUID]domain.BindingAccessPoint),
	}
}

var _ ports.MapRepository = (*memMapRepo)(nil)

func (m *memMapRepo) UpsertSite(_ context.Context, s domain.Site) (domain.Site, error) {
	m.sites[s.ID] = s
	return s, nil
}
func (m *memMapRepo) GetSiteByID(_ context.Context, id uuid.UUID) (domain.Site, error) {
	s, ok := m.sites[id]
	if !ok {
		return domain.Site{}, domain.ErrNotFound
	}
	return s, nil
}
func (m *memMapRepo) GetSiteByCode(_ context.Context, code string) (domain.Site, error) {
	for _, s := range m.sites {
		if s.SiteCode == code {
			return s, nil
		}
	}
	return domain.Site{}, domain.ErrNotFound
}
func (m *memMapRepo) ListSites(_ context.Context) ([]domain.Site, error) { return nil, nil }
func (m *memMapRepo) DeleteSite(_ context.Context, id uuid.UUID) error   { delete(m.sites, id); return nil }

func (m *memMapRepo) UpsertOperationalArea(_ context.Context, a domain.OperationalArea) (domain.OperationalArea, error) {
	m.areas[a.ID] = a
	return a, nil
}
func (m *memMapRepo) GetOperationalAreaByID(_ context.Context, id uuid.UUID) (domain.OperationalArea, error) {
	a, ok := m.areas[id]
	if !ok {
		return domain.OperationalArea{}, domain.ErrNotFound
	}
	return a, nil
}
func (m *memMapRepo) ListOperationalAreas(_ context.Context, siteID uuid.UUID) ([]domain.OperationalArea, error) {
	var out []domain.OperationalArea
	for _, a := range m.areas {
		if a.SiteID == siteID {
			out = append(out, a)
		}
	}
	return out, nil
}
func (m *memMapRepo) CountOperationalAreaReferences(_ context.Context, areaID uuid.UUID) (int64, error) {
	var total int64
	for _, st := range m.stations {
		if st.AreaID == areaID {
			total++
		}
	}
	for _, b := range m.bindings {
		if b.AreaID == areaID {
			total++
		}
	}
	return total, nil
}
func (m *memMapRepo) DeleteOperationalArea(_ context.Context, _, areaID uuid.UUID) error {
	delete(m.areas, areaID)
	return nil
}

func (m *memMapRepo) CreateMapVersion(_ context.Context, mv domain.MapVersion) (domain.MapVersion, error) {
	m.versions[mv.ID] = mv
	return mv, nil
}
func (m *memMapRepo) GetMapVersionByID(_ context.Context, id uuid.UUID) (domain.MapVersion, error) {
	mv, ok := m.versions[id]
	if !ok {
		return domain.MapVersion{}, domain.ErrNotFound
	}
	return mv, nil
}
func (m *memMapRepo) GetMaxMapRevision(_ context.Context, siteID uuid.UUID) (int64, error) {
	var maxRev int64
	for _, mv := range m.versions {
		if mv.SiteID == siteID && mv.Revision > maxRev {
			maxRev = mv.Revision
		}
	}
	return maxRev, nil
}
func (m *memMapRepo) GetPublishedMapVersion(_ context.Context, siteID uuid.UUID) (domain.MapVersion, error) {
	for _, mv := range m.versions {
		if mv.SiteID == siteID && mv.Status == domain.MapVersionPublished {
			return mv, nil
		}
	}
	return domain.MapVersion{}, domain.ErrNotFound
}
func (m *memMapRepo) ListMapVersionsBySite(_ context.Context, siteID uuid.UUID) ([]domain.MapVersion, error) {
	var out []domain.MapVersion
	for _, mv := range m.versions {
		if mv.SiteID == siteID {
			out = append(out, mv)
		}
	}
	return out, nil
}
func (m *memMapRepo) RetirePublishedMapVersions(_ context.Context, siteID uuid.UUID) error {
	for id, mv := range m.versions {
		if mv.SiteID == siteID && mv.Status == domain.MapVersionPublished {
			mv.Status = domain.MapVersionRetired
			m.versions[id] = mv
		}
	}
	return nil
}
func (m *memMapRepo) MarkMapVersionPublished(_ context.Context, _, versionID uuid.UUID) (domain.MapVersion, error) {
	mv := m.versions[versionID]
	mv.Status = domain.MapVersionPublished
	m.versions[versionID] = mv
	return mv, nil
}

func (m *memMapRepo) UpsertSubMap(_ context.Context, sm domain.SubMap) (domain.SubMap, error) {
	for id, ex := range m.subMaps {
		if ex.SiteID == sm.SiteID && ex.MapVersionID == sm.MapVersionID && ex.Code == sm.Code {
			sm.ID = id
			m.subMaps[id] = sm
			return sm, nil
		}
	}
	m.subMaps[sm.ID] = sm
	return sm, nil
}
func (m *memMapRepo) GetSubMapByID(_ context.Context, id uuid.UUID) (domain.SubMap, error) {
	sm, ok := m.subMaps[id]
	if !ok {
		return domain.SubMap{}, domain.ErrNotFound
	}
	return sm, nil
}
func (m *memMapRepo) ListSubMapsByVersion(_ context.Context, mvID uuid.UUID) ([]domain.SubMap, error) {
	var out []domain.SubMap
	for _, sm := range m.subMaps {
		if sm.MapVersionID == mvID {
			out = append(out, sm)
		}
	}
	return out, nil
}
func (m *memMapRepo) DeleteSubMap(_ context.Context, id uuid.UUID) error { delete(m.subMaps, id); return nil }

func (m *memMapRepo) UpsertNode(_ context.Context, n domain.Node) (domain.Node, error) {
	for id, ex := range m.nodes {
		if ex.SubMapID == n.SubMapID && ex.Code == n.Code {
			n.ID = id
			m.nodes[id] = n
			return n, nil
		}
	}
	m.nodes[n.ID] = n
	return n, nil
}
func (m *memMapRepo) ListNodesByVersion(_ context.Context, mvID uuid.UUID) ([]domain.Node, error) {
	var out []domain.Node
	for _, n := range m.nodes {
		if sm, ok := m.subMaps[n.SubMapID]; ok && sm.MapVersionID == mvID {
			out = append(out, n)
		}
	}
	return out, nil
}
func (m *memMapRepo) DeleteNodeByID(_ context.Context, id uuid.UUID) error { delete(m.nodes, id); return nil }
func (m *memMapRepo) DeleteNodesBySubMap(_ context.Context, smID uuid.UUID) error {
	for id, n := range m.nodes {
		if n.SubMapID == smID {
			delete(m.nodes, id)
		}
	}
	return nil
}

func (m *memMapRepo) UpsertEdge(_ context.Context, e domain.Edge) (domain.Edge, error) {
	m.edges[e.ID] = e
	return e, nil
}
func (m *memMapRepo) ListEdgesByVersion(_ context.Context, mvID uuid.UUID) ([]domain.Edge, error) {
	var out []domain.Edge
	for _, e := range m.edges {
		if sm, ok := m.subMaps[e.SubMapID]; ok && sm.MapVersionID == mvID {
			out = append(out, e)
		}
	}
	return out, nil
}
func (m *memMapRepo) DeleteEdgesBySubMap(_ context.Context, smID uuid.UUID) error {
	for id, e := range m.edges {
		if e.SubMapID == smID {
			delete(m.edges, id)
		}
	}
	return nil
}

func (m *memMapRepo) UpsertStation(_ context.Context, st domain.Station) (domain.Station, error) {
	for id, ex := range m.stations {
		if ex.MapVersionID == st.MapVersionID && ex.Code == st.Code {
			st.ID = id
			m.stations[id] = st
			return st, nil
		}
	}
	m.stations[st.ID] = st
	return st, nil
}
func (m *memMapRepo) ListStationsByVersion(_ context.Context, mvID uuid.UUID) ([]domain.Station, error) {
	var out []domain.Station
	for _, st := range m.stations {
		if st.MapVersionID == mvID {
			out = append(out, st)
		}
	}
	return out, nil
}
func (m *memMapRepo) DeleteStationByID(_ context.Context, id uuid.UUID) error {
	delete(m.stations, id)
	// Simulate ON DELETE CASCADE on topology_links
	for lid, l := range m.links {
		if l.FromStationID == id || l.ToStationID == id {
			delete(m.links, lid)
		}
	}
	return nil
}
func (m *memMapRepo) DeleteStationsBySubMap(_ context.Context, smID uuid.UUID) error {
	for id, st := range m.stations {
		if st.SubMapID != nil && *st.SubMapID == smID {
			_ = m.DeleteStationByID(context.Background(), id)
		}
	}
	return nil
}

func (m *memMapRepo) UpsertTopologyLink(_ context.Context, l domain.TopologyLink) (domain.TopologyLink, error) {
	m.links[l.ID] = l
	return l, nil
}
func (m *memMapRepo) GetTopologyLinkByID(_ context.Context, id uuid.UUID) (domain.TopologyLink, error) {
	l, ok := m.links[id]
	if !ok {
		return domain.TopologyLink{}, domain.ErrNotFound
	}
	return l, nil
}
func (m *memMapRepo) ListTopologyLinksByVersion(_ context.Context, mvID uuid.UUID) ([]domain.TopologyLink, error) {
	var out []domain.TopologyLink
	for _, l := range m.links {
		if l.MapVersionID == mvID {
			out = append(out, l)
		}
	}
	return out, nil
}
func (m *memMapRepo) DeleteTopologyLink(_ context.Context, id uuid.UUID) error {
	delete(m.links, id)
	return nil
}

func (m *memMapRepo) UpsertTrafficZone(_ context.Context, tz domain.TrafficZone) (domain.TrafficZone, error) {
	for id, ex := range m.zones {
		if ex.MapVersionID == tz.MapVersionID && ex.Code == tz.Code {
			tz.ID = id
			m.zones[id] = tz
			return tz, nil
		}
	}
	m.zones[tz.ID] = tz
	return tz, nil
}
func (m *memMapRepo) GetTrafficZoneByID(_ context.Context, id uuid.UUID) (domain.TrafficZone, error) {
	tz, ok := m.zones[id]
	if !ok {
		return domain.TrafficZone{}, domain.ErrNotFound
	}
	return tz, nil
}
func (m *memMapRepo) SetTrafficZoneLock(_ context.Context, id uuid.UUID, locked bool) (domain.TrafficZone, error) {
	tz, ok := m.zones[id]
	if !ok {
		return domain.TrafficZone{}, domain.ErrNotFound
	}
	tz.IsLocked = locked
	m.zones[id] = tz
	return tz, nil
}
func (m *memMapRepo) ListTrafficZonesByVersion(_ context.Context, mvID uuid.UUID) ([]domain.TrafficZone, error) {
	var out []domain.TrafficZone
	for _, tz := range m.zones {
		if tz.MapVersionID == mvID {
			out = append(out, tz)
		}
	}
	return out, nil
}
func (m *memMapRepo) DeleteTrafficZone(_ context.Context, id uuid.UUID) error {
	delete(m.zones, id)
	return nil
}

func (m *memMapRepo) UpsertLocationCatalog(_ context.Context, cat domain.LocationCatalog) (domain.LocationCatalog, error) {
	for id, ex := range m.catalogs {
		if ex.SiteID == cat.SiteID && ex.ExternalLocationID == cat.ExternalLocationID {
			cat.ID = id
			m.catalogs[id] = cat
			return cat, nil
		}
	}
	m.catalogs[cat.ID] = cat
	return cat, nil
}
func (m *memMapRepo) ListLocationCatalogBySite(_ context.Context, siteID uuid.UUID) ([]domain.LocationCatalog, error) {
	var out []domain.LocationCatalog
	for _, cat := range m.catalogs {
		if cat.SiteID == siteID {
			out = append(out, cat)
		}
	}
	return out, nil
}
func (m *memMapRepo) PairLocationBindingsByCatalog(_ context.Context, siteID, catalogID uuid.UUID, externalLocationID, locationCode string, physicalSlotRef *string) (int64, error) {
	var n int64
	for id, b := range m.bindings {
		if b.SiteID != siteID {
			continue
		}
		mv, ok := m.versions[b.MapVersionID]
		if !ok || mv.Status != domain.MapVersionDraft {
			continue
		}
		if (physicalSlotRef != nil && *physicalSlotRef != "" && b.PhysicalSlotRef == *physicalSlotRef) || b.LocationCode == locationCode {
			cid := catalogID
			eid := externalLocationID
			b.CatalogID = &cid
			b.ExternalLocationID = &eid
			m.bindings[id] = b
			n++
		}
	}
	return n, nil
}
func (m *memMapRepo) UpsertLocationBinding(_ context.Context, b domain.LocationBinding) (domain.LocationBinding, error) {
	for id, ex := range m.bindings {
		if ex.MapVersionID == b.MapVersionID && ex.LocationCode == b.LocationCode {
			b.ID = id
			// Simulate COALESCE preserving existing WMS pairing
			if b.CatalogID == nil {
				b.CatalogID = ex.CatalogID
			}
			if b.ExternalLocationID == nil {
				b.ExternalLocationID = ex.ExternalLocationID
			}
			m.bindings[id] = b
			return b, nil
		}
	}
	m.bindings[b.ID] = b
	return b, nil
}
func (m *memMapRepo) ListLocationBindingsByVersion(_ context.Context, mvID uuid.UUID) ([]domain.LocationBinding, error) {
	var out []domain.LocationBinding
	for _, b := range m.bindings {
		if b.MapVersionID == mvID {
			out = append(out, b)
		}
	}
	return out, nil
}
func (m *memMapRepo) DeleteLocationBindingByID(_ context.Context, id uuid.UUID) error {
	delete(m.bindings, id)
	return nil
}
func (m *memMapRepo) DeleteLocationBindingsBySubMap(_ context.Context, smID uuid.UUID) error {
	for _, ap := range m.aps {
		if ap.SubMapID != nil && *ap.SubMapID == smID {
			delete(m.bindings, ap.BindingID)
		}
	}
	return nil
}

func (m *memMapRepo) InsertBindingAccessPoint(_ context.Context, ap domain.BindingAccessPoint) (domain.BindingAccessPoint, error) {
	m.aps[ap.ID] = ap
	return ap, nil
}
func (m *memMapRepo) ListBindingAccessPointsByVersion(_ context.Context, mvID uuid.UUID) ([]domain.BindingAccessPoint, error) {
	var out []domain.BindingAccessPoint
	for _, ap := range m.aps {
		if b, ok := m.bindings[ap.BindingID]; ok && b.MapVersionID == mvID {
			out = append(out, ap)
		}
	}
	return out, nil
}
func (m *memMapRepo) DeleteBindingAccessPointsBySubMap(_ context.Context, smID uuid.UUID) error {
	for id, ap := range m.aps {
		if ap.SubMapID != nil && *ap.SubMapID == smID {
			delete(m.aps, id)
		}
	}
	return nil
}

func TestSaveSubMapLayout_DiffPreservesLinksAndWMSPairing(t *testing.T) {
	ctx := context.Background()
	repo := newMemMapRepo()
	svc := NewService(repo, fakeTxManager{})

	site, _ := repo.UpsertSite(ctx, domain.Site{ID: uuid.New(), SiteCode: "S1", Name: "Site 1"})
	area, _ := repo.UpsertOperationalArea(ctx, domain.OperationalArea{ID: uuid.New(), SiteID: site.ID, Code: "A1", Name: "Area 1", AreaType: domain.AreaTypeShuttleGrid})
	mv, _ := svc.CreateDraftMapVersion(ctx, site.ID)
	areaID := area.ID
	sm1, _ := svc.UpsertSubMap(ctx, mv.ID, UpsertSubMapInput{AreaID: &areaID, Code: "F1", FloorNo: 1})
	sm2, _ := svc.UpsertSubMap(ctx, mv.ID, UpsertSubMapInput{AreaID: &areaID, Code: "F2", FloorNo: 2})

	// Initial save on F1 and F2
	if err := svc.SaveSubMapLayout(ctx, sm1.ID, SaveSubMapLayoutInput{
		Nodes: []LayoutNodeInput{
			{Code: "N1", X: 0, Y: 0, PointType: "TRANSFER"},
			{Code: "N2", X: 1200, Y: 0, PointType: "STORAGE"},
		},
		Edges: []LayoutEdgeInput{
			{FromNodeCode: "N1", ToNodeCode: "N2", EdgeType: "BEZIER", ControlPoints: json.RawMessage(`[[600,300]]`)},
		},
		Stations: []LayoutStationInput{
			{Code: "LIFT-F1", NodeCode: "N1", StationType: "ELEVATOR_PORT"},
		},
		Bindings: []LayoutBindingInput{
			{LocationCode: "LOC-1", LocationType: domain.LocationTypeStorage, BindingType: domain.BindingGraphNode, PhysicalSlotRef: "SLOT-1", AccessNodeCode: "N2"},
		},
	}); err != nil {
		t.Fatalf("save F1 failed: %v", err)
	}

	if err := svc.SaveSubMapLayout(ctx, sm2.ID, SaveSubMapLayoutInput{
		Nodes:    []LayoutNodeInput{{Code: "N21", X: 0, Y: 0, PointType: "TRANSFER"}},
		Stations: []LayoutStationInput{{Code: "LIFT-F2", NodeCode: "N21", StationType: "ELEVATOR_PORT"}},
	}); err != nil {
		t.Fatalf("save F2 failed: %v", err)
	}

	// Simulate WMS pairing on LOC-1 and topology link between LIFT-F1 and LIFT-F2
	var lift1, lift2 domain.Station
	for _, st := range repo.stations {
		if st.Code == "LIFT-F1" {
			lift1 = st
		} else if st.Code == "LIFT-F2" {
			lift2 = st
		}
	}
	if _, err := svc.UpsertTopologyLink(ctx, mv.ID, UpsertTopologyLinkInput{
		FromStationID: lift1.ID,
		ToStationID:   lift2.ID,
		LinkType:      "VERTICAL_ELEVATOR",
	}); err != nil {
		t.Fatalf("upsert topology link failed: %v", err)
	}

	catID := uuid.New()
	extID := "WMS-EXT-001"
	for id, b := range repo.bindings {
		if b.LocationCode == "LOC-1" {
			b.CatalogID = &catID
			b.ExternalLocationID = &extID
			repo.bindings[id] = b
		}
	}

	// Re-save F1 adding N3, keeping LIFT-F1 and LOC-1
	if err := svc.SaveSubMapLayout(ctx, sm1.ID, SaveSubMapLayoutInput{
		Nodes: []LayoutNodeInput{
			{Code: "N1", X: 0, Y: 0, PointType: "TRANSFER"},
			{Code: "N2", X: 1200, Y: 0, PointType: "STORAGE"},
			{Code: "N3", X: 2400, Y: 0, PointType: "ROUTE"},
		},
		Edges: []LayoutEdgeInput{
			{FromNodeCode: "N1", ToNodeCode: "N2", EdgeType: "BEZIER", ControlPoints: json.RawMessage(`[[600,300]]`)},
			{FromNodeCode: "N2", ToNodeCode: "N3", EdgeType: "LINE"},
		},
		Stations: []LayoutStationInput{
			{Code: "LIFT-F1", NodeCode: "N1", StationType: "ELEVATOR_PORT"},
		},
		Bindings: []LayoutBindingInput{
			{LocationCode: "LOC-1", LocationType: domain.LocationTypeStorage, BindingType: domain.BindingGraphNode, PhysicalSlotRef: "SLOT-1", AccessNodeCode: "N2"},
		},
	}); err != nil {
		t.Fatalf("second save F1 failed: %v", err)
	}

	// Verify topology_link survived!
	if len(repo.links) != 1 {
		t.Fatalf("expected topology_link to be preserved, got %d links", len(repo.links))
	}
	// Verify WMS pairing on LOC-1 survived!
	for _, b := range repo.bindings {
		if b.LocationCode == "LOC-1" {
			if b.CatalogID == nil || *b.CatalogID != catID || b.ExternalLocationID == nil || *b.ExternalLocationID != extID {
				t.Fatalf("expected WMS pairing preserved on LOC-1, got catalog=%v ext=%v", b.CatalogID, b.ExternalLocationID)
			}
		}
	}
	// Verify ControlPoints saved on BEZIER edge
	foundBezier := false
	for _, e := range repo.edges {
		if e.EdgeType == "BEZIER" && string(e.ControlPoints) == `[[600,300]]` {
			foundBezier = true
		}
	}
	if !foundBezier {
		t.Fatalf("expected BEZIER edge control_points to be persisted")
	}
}

func TestTrafficZones_CloneDraft_And_GraphValidation(t *testing.T) {
	ctx := context.Background()
	repo := newMemMapRepo()
	svc := NewService(repo, fakeTxManager{})

	site, _ := repo.UpsertSite(ctx, domain.Site{ID: uuid.New(), SiteCode: "S1", Name: "Site 1"})
	area, _ := repo.UpsertOperationalArea(ctx, domain.OperationalArea{ID: uuid.New(), SiteID: site.ID, Code: "A1", Name: "Area 1", AreaType: domain.AreaTypeShuttleGrid})
	mv, _ := svc.CreateDraftMapVersion(ctx, site.ID)
	areaID := area.ID
	sm, _ := svc.UpsertSubMap(ctx, mv.ID, UpsertSubMapInput{AreaID: &areaID, Code: "F1", FloorNo: 1})

	_ = svc.SaveSubMapLayout(ctx, sm.ID, SaveSubMapLayoutInput{
		Nodes: []LayoutNodeInput{
			{Code: "N1", X: 0, Y: 0, PointType: "ROUTE"},
			{Code: "N2", X: 1200, Y: 0, PointType: "STORAGE"},
		},
		Edges: []LayoutEdgeInput{
			{FromNodeCode: "N1", ToNodeCode: "N2"},
			{FromNodeCode: "N2", ToNodeCode: "N1"},
		},
		Bindings: []LayoutBindingInput{
			{LocationCode: "LOC-1", LocationType: domain.LocationTypeStorage, BindingType: domain.BindingGraphNode, PhysicalSlotRef: "SLOT-1", AccessNodeCode: "N2"},
		},
	})

	// Add invalid traffic zone referencing missing node -> ValidateMapVersion should fail
	tz, err := svc.UpsertTrafficZone(ctx, mv.ID, UpsertTrafficZoneInput{
		SubMapID:   &sm.ID,
		Code:       "TZ-1",
		ZoneType:   "CAPACITY_LIMIT",
		MaxDevices: 1,
		NodeCodes:  []string{"N1", "MISSING-NODE"},
	})
	if err != nil {
		t.Fatalf("upsert traffic zone failed: %v", err)
	}

	rep, err := svc.ValidateMapVersion(ctx, mv.ID)
	if err != nil {
		t.Fatalf("validate failed: %v", err)
	}
	if rep.Ready {
		t.Fatalf("expected validation error for missing node in traffic zone")
	}

	// Fix traffic zone -> should pass validation and publish
	if _, err := svc.UpsertTrafficZone(ctx, mv.ID, UpsertTrafficZoneInput{
		SubMapID:   &sm.ID,
		Code:       tz.Code,
		ZoneType:   "CAPACITY_LIMIT",
		MaxDevices: 1,
		NodeCodes:  []string{"N1"},
	}); err != nil {
		t.Fatalf("update traffic zone failed: %v", err)
	}

	pub, rep2, err := svc.PublishMapVersion(ctx, site.ID, mv.ID)
	if err != nil || !rep2.Ready {
		t.Fatalf("expected publish to succeed, err=%v errors=%v", err, rep2.Errors)
	}

	// Clone published version into revision 2 DRAFT
	cloned, err := svc.CloneDraftMapVersion(ctx, site.ID, pub.ID)
	if err != nil {
		t.Fatalf("clone draft failed: %v", err)
	}
	if cloned.Revision != 2 || cloned.Status != domain.MapVersionDraft {
		t.Fatalf("unexpected cloned version: rev=%d status=%s", cloned.Revision, cloned.Status)
	}
	snap, err := svc.GetVersionSnapshot(ctx, cloned.ID)
	if err != nil {
		t.Fatalf("snapshot cloned failed: %v", err)
	}
	if len(snap.SubMaps) != 1 || len(snap.Nodes) != 2 || len(snap.Edges) != 2 || len(snap.TrafficZones) != 1 || len(snap.Bindings) != 1 || len(snap.AccessPoints) != 1 {
		t.Fatalf("cloned snapshot incomplete: submaps=%d nodes=%d edges=%d zones=%d bindings=%d aps=%d",
			len(snap.SubMaps), len(snap.Nodes), len(snap.Edges), len(snap.TrafficZones), len(snap.Bindings), len(snap.AccessPoints))
	}

	// Runtime lock/unlock on PUBLISHED traffic zone must succeed
	lockedTZ, err := svc.SetTrafficZoneLock(ctx, tz.ID, true)
	if err != nil || !lockedTZ.IsLocked {
		t.Fatalf("expected runtime lock on PUBLISHED traffic zone to succeed, err=%v", err)
	}
}

func TestMapGuards_MultiArea_AreaDelete_TrafficZoneRules_And_DoubleDeepValidation(t *testing.T) {
	ctx := context.Background()
	repo := newMemMapRepo()
	svc := NewService(repo, fakeTxManager{})

	site, _ := repo.UpsertSite(ctx, domain.Site{ID: uuid.New(), SiteCode: "S-GUARD", Name: "Guard Site"})
	towerArea, _ := svc.UpsertOperationalArea(ctx, site.ID, UpsertAreaInput{
		Code: "TOWER-M1", Name: "Tower M1", AreaType: domain.AreaTypeDirectStorage,
	})
	mv, _ := svc.CreateDraftMapVersion(ctx, site.ID)

	// Unified multi-area floor (AreaID == nil)
	sm, err := svc.UpsertSubMap(ctx, mv.ID, UpsertSubMapInput{AreaID: nil, Code: "L01", FloorNo: 1})
	if err != nil {
		t.Fatalf("upsert unified submap failed: %v", err)
	}

	// Missing area_id on multi-area sub_map must be rejected (no silent siteAreas[0] fallback)
	err = svc.SaveSubMapLayout(ctx, sm.ID, SaveSubMapLayoutInput{
		Nodes: []LayoutNodeInput{{Code: "N-NOAREA", X: 0, Y: 0, PointType: "STORAGE"}},
		Bindings: []LayoutBindingInput{{
			LocationCode: "LOC-NOAREA", LocationType: domain.LocationTypeStorage, BindingType: domain.BindingGraphNode,
			PhysicalSlotRef: "REF-NOAREA", AccessNodeCode: "N-NOAREA",
		}},
	})
	if err == nil {
		t.Fatalf("expected error when area_id is missing on multi-area sub_map")
	}

	// Valid double-deep lane missing depth=1 should fail ValidateMapVersion
	lane := "M1-A-L01"
	areaID := towerArea.ID
	err = svc.SaveSubMapLayout(ctx, sm.ID, SaveSubMapLayoutInput{
		Nodes: []LayoutNodeInput{{Code: "M1-A-L01-D2", X: 0, Y: 0, PointType: "STORAGE"}},
		Bindings: []LayoutBindingInput{{
			LocationCode: "M1-A-L01-D2", AreaID: &areaID, LocationType: domain.LocationTypeStorage,
			BindingType: domain.BindingLaneSlot, PhysicalSlotRef: "M1:A:L01:D2", AccessNodeCode: "M1-A-L01-D2",
			LaneCode: &lane, DepthIndex: 2, DeviceAddress: json.RawMessage(`{"tower":"M1","side":"A","level":1,"depth":2}`),
		}},
	})
	if err != nil {
		t.Fatalf("save layout failed: %v", err)
	}
	rep, err := svc.ValidateMapVersion(ctx, mv.ID)
	if err != nil {
		t.Fatalf("validate failed: %v", err)
	}
	if rep.Ready {
		t.Fatalf("expected validation failure for depth=2 without depth=1")
	}

	// Deleting OperationalArea while referenced by binding must be blocked
	if err := svc.DeleteOperationalArea(ctx, site.ID, towerArea.ID); err == nil {
		t.Fatalf("expected DeleteOperationalArea to fail while referenced")
	}

	// NO_ENTRY traffic zone must force max_devices = 0
	noEntry, err := svc.UpsertTrafficZone(ctx, mv.ID, UpsertTrafficZoneInput{
		SubMapID: &sm.ID, Code: "NO-GO", ZoneType: domain.TrafficZoneNoEntry, MaxDevices: 5, NodeCodes: []string{"M1-A-L01-D2"},
	})
	if err != nil {
		t.Fatalf("upsert NO_ENTRY traffic zone failed: %v", err)
	}
	if noEntry.MaxDevices != 0 {
		t.Fatalf("expected NO_ENTRY max_devices=0, got %d", noEntry.MaxDevices)
	}
}

func TestSyncLocationCatalog_DoesNotMutatePublishedVersion_AndExportFallsBackToCatalog(t *testing.T) {
	ctx := context.Background()
	repo := newMemMapRepo()
	svc := NewService(repo, fakeTxManager{})

	site, err := svc.UpsertSite(ctx, UpsertSiteInput{SiteCode: "SITE-IMMUTABLE", Name: "Immutable Site"})
	if err != nil {
		t.Fatalf("upsert site failed: %v", err)
	}
	area, err := svc.UpsertOperationalArea(ctx, site.ID, UpsertAreaInput{
		Code: "TOWER-M1", Name: "Tower M1", AreaType: domain.AreaTypeDirectStorage, DispatchOwner: domain.DispatchOwnerWCS,
	})
	if err != nil {
		t.Fatalf("upsert area failed: %v", err)
	}
	mv, err := svc.CreateDraftMapVersion(ctx, site.ID)
	if err != nil {
		t.Fatalf("create version failed: %v", err)
	}
	sm, err := svc.UpsertSubMap(ctx, mv.ID, UpsertSubMapInput{AreaID: &area.ID, Code: "L01", FloorNo: 1})
	if err != nil {
		t.Fatalf("upsert submap failed: %v", err)
	}
	err = svc.SaveSubMapLayout(ctx, sm.ID, SaveSubMapLayoutInput{
		Nodes: []LayoutNodeInput{{Code: "N1", X: 0, Y: 0, PointType: "STORAGE"}},
		Bindings: []LayoutBindingInput{{
			LocationCode: "M1-A-L01-D1", AreaID: &area.ID, LocationType: domain.LocationTypeStorage,
			BindingType: domain.BindingGraphNode, PhysicalSlotRef: "M1:A:L01:D1", AccessNodeCode: "N1",
			DepthIndex: 1, DeviceAddress: json.RawMessage(`{"side":"A","level":1}`),
		}},
	})
	if err != nil {
		t.Fatalf("save layout failed: %v", err)
	}
	if _, _, err := svc.PublishMapVersion(ctx, site.ID, mv.ID); err != nil {
		t.Fatalf("publish failed: %v", err)
	}

	// Sync WMS catalog AFTER publish: PUBLISHED binding must NOT be mutated, but ExportMapForWMS resolves via catalog
	res, err := svc.SyncLocationCatalog(ctx, site.ID, SyncLocationCatalogInput{
		CatalogRevision: 1,
		Items: []SyncLocationCatalogItem{{
			ExternalLocationID: "wms-loc-uuid-123",
			LocationCode:       "M1-A-L01-D1",
			LocationType:       domain.LocationTypeStorage,
		}},
	})
	if err != nil {
		t.Fatalf("sync catalog failed: %v", err)
	}
	if res.BindingsPaired != 0 {
		t.Fatalf("expected 0 published bindings mutated, got %d", res.BindingsPaired)
	}

	// Verify stored PUBLISHED binding remained untouched (ExternalLocationID == nil)
	storedBindings, _ := repo.ListLocationBindingsByVersion(ctx, mv.ID)
	if len(storedBindings) != 1 || storedBindings[0].ExternalLocationID != nil {
		t.Fatalf("expected published binding to stay immutable with nil ExternalLocationID")
	}

	// Verify ExportMapForWMS still returns ExternalLocationID via wcs.location_catalog fallback
	exported, err := svc.ExportMapForWMS(ctx, site.ID, &mv.ID)
	if err != nil {
		t.Fatalf("export failed: %v", err)
	}
	if len(exported.Locations) != 1 || exported.Locations[0].ExternalLocationID == nil || *exported.Locations[0].ExternalLocationID != "wms-loc-uuid-123" {
		t.Fatalf("expected ExportMapForWMS to resolve external_location_id via catalog, got %+v", exported.Locations)
	}
}

func TestSaveSubMapLayout_ContinuousMM_PreservesExactCoordsAndMultiAccessPoints(t *testing.T) {
	ctx := context.Background()
	repo := newMemMapRepo()
	svc := NewService(repo, fakeTxManager{})

	site, err := svc.UpsertSite(ctx, UpsertSiteInput{SiteCode: "SITE-AMR", Name: "AMR Continuous Site"})
	if err != nil {
		t.Fatalf("upsert site failed: %v", err)
	}
	area, err := svc.UpsertOperationalArea(ctx, site.ID, UpsertAreaInput{
		Code: "AMR-ZONE-1", Name: "AMR Zone 1", AreaType: domain.AreaTypeFreeSpace, DispatchOwner: domain.DispatchOwnerVendor,
	})
	if err != nil {
		t.Fatalf("upsert area failed: %v", err)
	}
	mv, err := svc.CreateDraftMapVersion(ctx, site.ID)
	if err != nil {
		t.Fatalf("create version failed: %v", err)
	}
	sm, err := svc.UpsertSubMap(ctx, mv.ID, UpsertSubMapInput{
		AreaID:           &area.ID,
		Code:             "AMR-F1",
		FloorNo:          1,
		CoordinateSystem: domain.CoordContinuousMM,
		WidthMM:          20000,
		HeightMM:         15000,
	})
	if err != nil {
		t.Fatalf("upsert submap failed: %v", err)
	}

	carrierClass := "CARRIER"
	initialLayout := SaveSubMapLayoutInput{
		Nodes: []LayoutNodeInput{
			{Code: "N-A01-FRONT", X: 1350, Y: 2475, Z: 320, HeadingDeg: 90, PointType: "HANDOFF"},
			{Code: "N-A01-BACK", X: 1580, Y: 2510, Z: 320, HeadingDeg: 270, PointType: "HANDOFF"},
		},
		Stations: []LayoutStationInput{
			{Code: "ST-A01-PICK", AreaID: &area.ID, NodeCode: "N-A01-FRONT", StationType: "WORKSTATION"},
			{Code: "ST-A01-PLACE", AreaID: &area.ID, NodeCode: "N-A01-BACK", StationType: "WORKSTATION"},
		},
		Bindings: []LayoutBindingInput{
			{
				LocationCode:    "A01",
				AreaID:          &area.ID,
				LocationType:    domain.LocationTypeStorage,
				BindingType:     domain.BindingStation,
				PhysicalSlotRef: "AMR:A01",
				AccessPoints: []LayoutAccessPointInput{
					{AccessNodeCode: "N-A01-FRONT", StationCode: "ST-A01-PICK", Operation: "PICK", ApproachDir: 90, DeviceClass: &carrierClass, Priority: 1},
					{AccessNodeCode: "N-A01-BACK", StationCode: "ST-A01-PLACE", Operation: "PLACE", ApproachDir: 270, DeviceClass: &carrierClass, Priority: 2},
				},
			},
		},
	}
	if err := svc.SaveSubMapLayout(ctx, sm.ID, initialLayout); err != nil {
		t.Fatalf("initial SaveSubMapLayout failed: %v", err)
	}

	// Rename station ST-A01-PICK -> ST-A01-PICK-V2 while keeping exact coordinates and multi-AP metadata
	renamedLayout := initialLayout
	renamedLayout.Stations = []LayoutStationInput{
		{Code: "ST-A01-PICK-V2", AreaID: &area.ID, NodeCode: "N-A01-FRONT", StationType: "WORKSTATION"},
		{Code: "ST-A01-PLACE", AreaID: &area.ID, NodeCode: "N-A01-BACK", StationType: "WORKSTATION"},
	}
	renamedLayout.Bindings[0].AccessPoints[0].StationCode = "ST-A01-PICK-V2"

	if err := svc.SaveSubMapLayout(ctx, sm.ID, renamedLayout); err != nil {
		t.Fatalf("renamed SaveSubMapLayout failed: %v", err)
	}

	snap, err := svc.GetVersionSnapshot(ctx, mv.ID)
	if err != nil {
		t.Fatalf("GetVersionSnapshot failed: %v", err)
	}
	if len(snap.Nodes) != 2 {
		t.Fatalf("expected 2 nodes, got %d", len(snap.Nodes))
	}
	nodeByCode := make(map[string]domain.Node)
	for _, n := range snap.Nodes {
		nodeByCode[n.Code] = n
	}
	front := nodeByCode["N-A01-FRONT"]
	if front.X != 1350 || front.Y != 2475 || front.Z != 320 || front.HeadingDeg != 90 {
		t.Fatalf("expected exact off-grid coords (1350,2475,320,90), got (%d,%d,%d,%d)", front.X, front.Y, front.Z, front.HeadingDeg)
	}
	if len(snap.AccessPoints) != 2 {
		t.Fatalf("expected 2 access points preserved, got %d", len(snap.AccessPoints))
	}
	ops := map[string]int16{}
	for _, ap := range snap.AccessPoints {
		ops[ap.Operation] = ap.ApproachDir
	}
	if ops["PICK"] != 90 || ops["PLACE"] != 270 {
		t.Fatalf("expected PICK@90 and PLACE@270, got %+v", ops)
	}
}

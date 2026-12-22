package device

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/google/uuid"

	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/engine"
	"warehouse_wcs/internal/mapspace"
	"warehouse_wcs/internal/ports"
)

type fakeDeviceRepo struct {
	devices []domain.DeviceWithRuntime
}

func (f *fakeDeviceRepo) ListDevicesBySite(_ context.Context, _ uuid.UUID) ([]domain.DeviceWithRuntime, error) {
	return f.devices, nil
}
func (f *fakeDeviceRepo) UpsertDevice(_ context.Context, d domain.Device) (domain.Device, error) {
	return d, nil
}
func (f *fakeDeviceRepo) DeleteDevice(_ context.Context, _, _ uuid.UUID) error { return nil }
func (f *fakeDeviceRepo) UpsertDeviceRuntime(_ context.Context, _ domain.DeviceRuntime) error {
	return nil
}

type fakeAdapterResolver struct{}

func (fakeAdapterResolver) Resolve(_ domain.Device, _ string) (ports.DeviceAdapter, error) {
	return nil, nil
}

func TestSelectLifterByServedStationInSharedArea(t *testing.T) {
	siteID := uuid.New()
	sharedAreaID := uuid.New()
	subMapL01 := uuid.New()
	subMapL02 := uuid.New()

	// Nodes on L01: C2 (M1 lifter), D2 (M1 handoff), J2 (M2 lifter), K2 (M2 handoff)
	nodeC2 := uuid.New()
	nodeD2 := uuid.New()
	nodeJ2 := uuid.New()
	nodeK2 := uuid.New()
	nodeM1L2Slot := uuid.New()
	nodeM2L2Slot := uuid.New()

	// Stations
	stM1L1 := uuid.New()
	stM1L2 := uuid.New()
	stM1Handoff := uuid.New()
	stM2L1 := uuid.New()
	stM2L2 := uuid.New()
	stM2Handoff := uuid.New()

	// Location bindings (all sharing the exact same OperationalArea!)
	bM1StorageL2 := uuid.New()
	bM1Handoff := uuid.New()
	bM2StorageL2 := uuid.New()
	bM2Handoff := uuid.New()

	snap := mapspace.MapSnapshot{
		SubMaps: []domain.SubMap{
			{ID: subMapL01, SiteID: siteID, Code: "L01", FloorNo: 1},
			{ID: subMapL02, SiteID: siteID, Code: "L02", FloorNo: 2},
		},
		Nodes: []domain.Node{
			{ID: nodeC2, SubMapID: subMapL01, Code: "C2", X: 3000, Y: 2000, IsEnabled: true},
			{ID: nodeD2, SubMapID: subMapL01, Code: "D2", X: 4000, Y: 2000, IsEnabled: true},
			{ID: nodeJ2, SubMapID: subMapL01, Code: "J2", X: 10000, Y: 2000, IsEnabled: true},
			{ID: nodeK2, SubMapID: subMapL01, Code: "K2", X: 11000, Y: 2000, IsEnabled: true},
			{ID: nodeM1L2Slot, SubMapID: subMapL02, Code: "-1-13", X: 1000, Y: 2000, IsEnabled: true},
			{ID: nodeM2L2Slot, SubMapID: subMapL02, Code: "-8-13", X: 8000, Y: 2000, IsEnabled: true},
		},
		Edges: []domain.Edge{
			{ID: uuid.New(), SubMapID: subMapL01, FromNodeID: nodeC2, ToNodeID: nodeD2, IsEnabled: true},
			{ID: uuid.New(), SubMapID: subMapL01, FromNodeID: nodeJ2, ToNodeID: nodeK2, IsEnabled: true},
		},
		Stations: []domain.Station{
			{ID: stM1L1, SiteID: siteID, AreaID: sharedAreaID, SubMapID: &subMapL01, NodeID: &nodeC2, Code: "ST-M1-LIFTER-L01", StationType: "ELEVATOR_PORT"},
			{ID: stM1L2, SiteID: siteID, AreaID: sharedAreaID, SubMapID: &subMapL02, Code: "ST-M1-LIFTER-L02", StationType: "ELEVATOR_PORT"},
			{ID: stM1Handoff, SiteID: siteID, AreaID: sharedAreaID, SubMapID: &subMapL01, NodeID: &nodeD2, Code: "ST-M1-HANDOFF-01", StationType: "HANDOFF"},
			{ID: stM2L1, SiteID: siteID, AreaID: sharedAreaID, SubMapID: &subMapL01, NodeID: &nodeJ2, Code: "ST-M2-LIFTER-L01", StationType: "ELEVATOR_PORT"},
			{ID: stM2L2, SiteID: siteID, AreaID: sharedAreaID, SubMapID: &subMapL02, Code: "ST-M2-LIFTER-L02", StationType: "ELEVATOR_PORT"},
			{ID: stM2Handoff, SiteID: siteID, AreaID: sharedAreaID, SubMapID: &subMapL01, NodeID: &nodeK2, Code: "ST-M2-HANDOFF-01", StationType: "HANDOFF"},
		},
		TopologyLinks: []domain.TopologyLink{
			{ID: uuid.New(), FromStationID: stM1L1, ToStationID: stM1L2, LinkType: "VERTICAL_ELEVATOR", IsEnabled: true},
			{ID: uuid.New(), FromStationID: stM2L1, ToStationID: stM2L2, LinkType: "VERTICAL_ELEVATOR", IsEnabled: true},
		},
		Bindings: []domain.LocationBinding{
			{ID: bM1StorageL2, SiteID: siteID, AreaID: sharedAreaID, LocationCode: "-1-13", LocationType: domain.LocationTypeStorage, IsEnabled: true},
			{ID: bM1Handoff, SiteID: siteID, AreaID: sharedAreaID, LocationCode: "-4-12", LocationType: domain.LocationTypeHandoff, IsEnabled: true},
			{ID: bM2StorageL2, SiteID: siteID, AreaID: sharedAreaID, LocationCode: "-8-13", LocationType: domain.LocationTypeStorage, IsEnabled: true},
			{ID: bM2Handoff, SiteID: siteID, AreaID: sharedAreaID, LocationCode: "-11-12", LocationType: domain.LocationTypeHandoff, IsEnabled: true},
		},
		AccessPoints: []domain.BindingAccessPoint{
			{ID: uuid.New(), BindingID: bM1StorageL2, SubMapID: &subMapL02, AccessNodeID: &nodeM1L2Slot, StationID: &stM1L2, IsEnabled: true},
			{ID: uuid.New(), BindingID: bM1Handoff, SubMapID: &subMapL01, AccessNodeID: &nodeD2, StationID: &stM1Handoff, IsEnabled: true},
			{ID: uuid.New(), BindingID: bM2StorageL2, SubMapID: &subMapL02, AccessNodeID: &nodeM2L2Slot, StationID: &stM2L2, IsEnabled: true},
			{ID: uuid.New(), BindingID: bM2Handoff, SubMapID: &subMapL01, AccessNodeID: &nodeK2, StationID: &stM2Handoff, IsEnabled: true},
		},
	}

	cm := engine.BuildCachedMap(snap)

	repo := &fakeDeviceRepo{
		devices: []domain.DeviceWithRuntime{
			{
				Device: domain.Device{
					ID:          uuid.New(),
					SiteID:      siteID,
					AreaID:      sharedAreaID,
					SN:          "LIFTER-M1",
					Name:        "Tower 1 Lifter (C2)",
					DeviceClass: domain.DeviceClassLifter,
					Mode:        "REAL",
					IsEnabled:   true,
					Config:      json.RawMessage(`{"served_station_codes":["ST-M1-LIFTER-L01"]}`),
				},
			},
			{
				Device: domain.Device{
					ID:          uuid.New(),
					SiteID:      siteID,
					AreaID:      sharedAreaID,
					SN:          "LIFTER-M2",
					Name:        "Tower 2 Lifter (J2)",
					DeviceClass: domain.DeviceClassLifter,
					Mode:        "REAL",
					IsEnabled:   true,
					Config:      json.RawMessage(`{"served_station_codes":["ST-M2-LIFTER-L01"]}`),
				},
			},
		},
	}

	svc := NewService(repo, nil, nil, fakeAdapterResolver{}, nil)
	ctx := context.Background()

	cases := []struct {
		name      string
		bindingID uuid.UUID
		wantSN    string
	}{
		{name: "M1 L02 storage resolves via vertical shaft to C2 -> LIFTER-M1", bindingID: bM1StorageL2, wantSN: "LIFTER-M1"},
		{name: "M1 L01 handoff D2 resolves via floor edge to C2 -> LIFTER-M1", bindingID: bM1Handoff, wantSN: "LIFTER-M1"},
		{name: "M2 L02 storage resolves via vertical shaft to J2 -> LIFTER-M2", bindingID: bM2StorageL2, wantSN: "LIFTER-M2"},
		{name: "M2 L01 handoff K2 resolves via floor edge to J2 -> LIFTER-M2", bindingID: bM2Handoff, wantSN: "LIFTER-M2"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			stationCodes := cm.ResolveServedStationCodes(tc.bindingID)
			if len(stationCodes) == 0 {
				t.Fatalf("expected non-empty station codes for %s", tc.name)
			}
			dev, _, err := svc.Select(ctx, siteID, sharedAreaID, "PRODUCTION", false, stationCodes...)
			if err != nil {
				t.Fatalf("Select failed: %v", err)
			}
			if dev.SN != tc.wantSN {
				t.Fatalf("got device %q, want %q (stationCodes=%v)", dev.SN, tc.wantSN, stationCodes)
			}
		})
	}
}

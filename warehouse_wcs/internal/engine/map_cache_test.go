package engine

import (
	"strings"
	"testing"

	"github.com/google/uuid"

	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/mapspace"
)

func strPtr(s string) *string { return &s }

func TestBlockedNodeIDs_DuplicateNodeCodesAcrossSubMaps(t *testing.T) {
	siteID := uuid.New()
	sm1 := uuid.New()
	sm2 := uuid.New()
	n1 := uuid.New()
	n2 := uuid.New()

	// Case 1: SubMap-scoped TrafficZone on Floor 1 must ONLY block N01 on Floor 1.
	snapScoped := mapspace.MapSnapshot{
		SubMaps: []domain.SubMap{
			{ID: sm1, SiteID: siteID, Code: "L01", FloorNo: 1},
			{ID: sm2, SiteID: siteID, Code: "L02", FloorNo: 2},
		},
		Nodes: []domain.Node{
			{ID: n1, SubMapID: sm1, Code: "N01", X: 1000, Y: 1000, IsEnabled: true},
			{ID: n2, SubMapID: sm2, Code: "N01", X: 1000, Y: 1000, IsEnabled: true},
		},
		TrafficZones: []domain.TrafficZone{
			{
				ID:        uuid.New(),
				SubMapID:  &sm1,
				Code:      "TZ-L01-LOCK",
				ZoneType:  domain.TrafficZoneNoEntry,
				NodeCodes: []string{"N01"},
				IsLocked:  true,
			},
		},
	}

	cmScoped := BuildCachedMap(snapScoped)
	if got, ok := cmScoped.FindNode(sm1, "N01"); !ok || got.ID != n1 {
		t.Fatalf("FindNode(sm1, N01) = (%v, %v), want %s", got.ID, ok, n1)
	}
	if got, ok := cmScoped.FindNode(sm2, "N01"); !ok || got.ID != n2 {
		t.Fatalf("FindNode(sm2, N01) = (%v, %v), want %s", got.ID, ok, n2)
	}

	blocked := cmScoped.BlockedNodeIDs()
	if !blocked[n1] {
		t.Fatalf("expected Floor 1 N01 (%s) to be blocked", n1)
	}
	if blocked[n2] {
		t.Fatalf("expected Floor 2 N01 (%s) NOT to be blocked by Floor 1 zone", n2)
	}

	// Case 2: Version-scoped TrafficZone (SubMapID == nil) deterministically blocks all matching N01 nodes.
	snapVersion := snapScoped
	snapVersion.TrafficZones = []domain.TrafficZone{
		{
			ID:        uuid.New(),
			SubMapID:  nil,
			Code:      "TZ-ALL-N01",
			ZoneType:  domain.TrafficZoneNoEntry,
			NodeCodes: []string{"N01"},
			IsLocked:  true,
		},
	}
	cmVersion := BuildCachedMap(snapVersion)
	blockedAll := cmVersion.BlockedNodeIDs()
	if !blockedAll[n1] || !blockedAll[n2] {
		t.Fatalf("expected version-level zone to block both N01 nodes, got n1=%v n2=%v", blockedAll[n1], blockedAll[n2])
	}
}

func TestSelectAccessPoint_MultiFaceFilterPriorityAndLegacy(t *testing.T) {
	siteID := uuid.New()
	areaID := uuid.New()
	smID := uuid.New()
	bA01 := uuid.New()
	bLegacy := uuid.New()
	bTie := uuid.New()

	stFront := uuid.New()
	stBack := uuid.New()
	stDisabled := uuid.New()
	stForkOnly := uuid.New()

	apFront := uuid.New()
	apBack := uuid.New()
	apDisabled := uuid.New()
	apForkOnly := uuid.New()
	apLegacy := uuid.New()

	// Deterministic UUIDs for tie-breaking check
	apTieLow := uuid.MustParse("00000000-0000-0000-0000-000000000001")
	apTieHigh := uuid.MustParse("00000000-0000-0000-0000-000000000002")

	snap := mapspace.MapSnapshot{
		SubMaps: []domain.SubMap{{ID: smID, SiteID: siteID, Code: "AMR-F1", FloorNo: 1}},
		Stations: []domain.Station{
			{ID: stFront, SiteID: siteID, AreaID: areaID, SubMapID: &smID, Code: "ST-A01-FRONT", StationType: "WORKSTATION"},
			{ID: stBack, SiteID: siteID, AreaID: areaID, SubMapID: &smID, Code: "ST-A01-BACK", StationType: "WORKSTATION"},
			{ID: stDisabled, SiteID: siteID, AreaID: areaID, SubMapID: &smID, Code: "ST-A01-DISABLED", StationType: "WORKSTATION"},
			{ID: stForkOnly, SiteID: siteID, AreaID: areaID, SubMapID: &smID, Code: "ST-A01-FORK", StationType: "WORKSTATION"},
		},
		Bindings: []domain.LocationBinding{
			{ID: bA01, SiteID: siteID, AreaID: areaID, LocationCode: "A01", LocationType: domain.LocationTypeStorage, IsEnabled: true},
			{ID: bLegacy, SiteID: siteID, AreaID: areaID, LocationCode: "LEGACY-01", LocationType: domain.LocationTypeStorage, IsEnabled: true},
			{ID: bTie, SiteID: siteID, AreaID: areaID, LocationCode: "TIE-01", LocationType: domain.LocationTypeStorage, IsEnabled: true},
		},
		AccessPoints: []domain.BindingAccessPoint{
			// Disabled higher-priority point must be skipped
			{ID: apDisabled, BindingID: bA01, SubMapID: &smID, StationID: &stDisabled, Operation: "PICK", Priority: 1, IsEnabled: false},
			// Front face for PICK
			{ID: apFront, BindingID: bA01, SubMapID: &smID, StationID: &stFront, Operation: "PICK", DeviceClass: strPtr("CARRIER"), Priority: 2, IsEnabled: true},
			// Back face for PLACE
			{ID: apBack, BindingID: bA01, SubMapID: &smID, StationID: &stBack, Operation: "PLACE", DeviceClass: strPtr("CARRIER"), Priority: 2, IsEnabled: true},
			// Fork-only PICK with higher priority than apFront
			{ID: apForkOnly, BindingID: bA01, SubMapID: &smID, StationID: &stForkOnly, Operation: "PICK", DeviceClass: strPtr("CARRIER"), RequiredCapabilities: []string{"FORK_LIFT"}, Priority: 1, IsEnabled: true},
			// Legacy single access point with empty operation/class/caps
			{ID: apLegacy, BindingID: bLegacy, SubMapID: &smID, StationID: &stFront, Operation: "", Priority: 0, IsEnabled: true},
			// Tie-breaking: inserted in reverse ID order, same priority
			{ID: apTieHigh, BindingID: bTie, SubMapID: &smID, StationID: &stBack, Operation: "BOTH", Priority: 1, IsEnabled: true},
			{ID: apTieLow, BindingID: bTie, SubMapID: &smID, StationID: &stFront, Operation: "BOTH", Priority: 1, IsEnabled: true},
		},
	}

	cm := BuildCachedMap(snap)

	// 1. Standard CARRIER (no FORK_LIFT) PICKs from front, skips disabled and fork-only
	gotPick, err := cm.SelectAccessPoint(bA01, AccessPointQuery{
		Operation:           "PICK",
		DeviceClass:         "CARRIER",
		DeviceCapabilities:  []string{"JACK_UP"},
		EnforceCapabilities: true,
	})
	if err != nil {
		t.Fatalf("PICK failed: %v", err)
	}
	if gotPick.ID != apFront || *gotPick.StationID != stFront {
		t.Fatalf("got PICK ap=%s, want front=%s", gotPick.ID, apFront)
	}

	// 2. CARRIER with FORK_LIFT gets higher-priority fork-only point
	gotForkPick, err := cm.SelectAccessPoint(bA01, AccessPointQuery{
		Operation:           "PICK",
		DeviceClass:         "CARRIER",
		DeviceCapabilities:  []string{"FORK_LIFT"},
		EnforceCapabilities: true,
	})
	if err != nil {
		t.Fatalf("FORK PICK failed: %v", err)
	}
	if gotForkPick.ID != apForkOnly {
		t.Fatalf("got FORK PICK ap=%s, want %s", gotForkPick.ID, apForkOnly)
	}

	// 3. CARRIER PLACEs at back face
	gotPlace, err := cm.SelectAccessPoint(bA01, AccessPointQuery{
		Operation:           "PLACE",
		DeviceClass:         "CARRIER",
		EnforceCapabilities: true,
	})
	if err != nil {
		t.Fatalf("PLACE failed: %v", err)
	}
	if gotPlace.ID != apBack || *gotPlace.StationID != stBack {
		t.Fatalf("got PLACE ap=%s, want back=%s", gotPlace.ID, apBack)
	}

	// 4. Wrong DeviceClass returns a clear reason
	_, err = cm.SelectAccessPoint(bA01, AccessPointQuery{
		Operation:   "PICK",
		DeviceClass: "LIFTER",
	})
	if err == nil || !strings.Contains(err.Error(), "device_class mismatch") {
		t.Fatalf("expected device_class mismatch error, got: %v", err)
	}

	// 5. Legacy map with 1 valid access point works for both PICK and PLACE
	for _, op := range []string{"PICK", "PLACE"} {
		gotLegacy, err := cm.SelectAccessPoint(bLegacy, AccessPointQuery{
			Operation:           op,
			DeviceClass:         "LIFTER",
			EnforceCapabilities: true,
		})
		if err != nil || gotLegacy.ID != apLegacy {
			t.Fatalf("legacy %s failed: ap=%v err=%v", op, gotLegacy.ID, err)
		}
	}

	// 6. Stable tie-breaking on equal priority
	gotTie, err := cm.SelectAccessPoint(bTie, AccessPointQuery{Operation: "PICK"})
	if err != nil || gotTie.ID != apTieLow {
		t.Fatalf("expected deterministic tie-break to %s, got %s (err=%v)", apTieLow, gotTie.ID, err)
	}
}

func TestResolveServedStationCodes_DirectionalAndAreaStrategy(t *testing.T) {
	siteID := uuid.New()
	shuttleAreaID := uuid.New()
	amrAreaID := uuid.New()
	sm1 := uuid.New()
	sm2 := uuid.New()

	nElevator := uuid.New()
	nOneWayDest := uuid.New()
	nAmrSpot := uuid.New()

	stElevL1 := uuid.New()
	stElevL2 := uuid.New()
	stOneWayFrom := uuid.New()
	stOneWayTo := uuid.New()
	stAmr := uuid.New()

	bOneWayDest := uuid.New()
	bShaftL1 := uuid.New()
	bShaftL2 := uuid.New()
	bLinkFrom := uuid.New()
	bLinkTo := uuid.New()
	bAmr := uuid.New()

	snap := mapspace.MapSnapshot{
		Areas: []domain.OperationalArea{
			{ID: shuttleAreaID, SiteID: siteID, Code: "SHUTTLE", AreaType: domain.AreaTypeShuttleGrid, DispatchOwner: domain.DispatchOwnerWCS},
			{ID: amrAreaID, SiteID: siteID, Code: "AMR-ZONE", AreaType: domain.AreaTypeFreeSpace, DispatchOwner: domain.DispatchOwnerVendor},
		},
		SubMaps: []domain.SubMap{
			{ID: sm1, SiteID: siteID, Code: "L01", FloorNo: 1},
			{ID: sm2, SiteID: siteID, Code: "L02", FloorNo: 2},
		},
		Nodes: []domain.Node{
			{ID: nElevator, SubMapID: sm1, Code: "ELEV-1", IsEnabled: true},
			{ID: nOneWayDest, SubMapID: sm1, Code: "DEST-1", IsEnabled: true},
			{ID: nAmrSpot, SubMapID: sm1, Code: "AMR-1", IsEnabled: true},
		},
		Edges: []domain.Edge{
			// One-way edge: nElevator -> nOneWayDest
			{ID: uuid.New(), SubMapID: sm1, FromNodeID: nElevator, ToNodeID: nOneWayDest, IsEnabled: true},
			// Edge from AMR spot to elevator (must NOT be traversed by AMR VENDOR area)
			{ID: uuid.New(), SubMapID: sm1, FromNodeID: nAmrSpot, ToNodeID: nElevator, IsEnabled: true},
		},
		Stations: []domain.Station{
			{ID: stElevL1, SiteID: siteID, AreaID: shuttleAreaID, SubMapID: &sm1, NodeID: &nElevator, Code: "ST-ELEV-L1", StationType: "ELEVATOR_PORT"},
			{ID: stElevL2, SiteID: siteID, AreaID: shuttleAreaID, SubMapID: &sm2, Code: "ST-ELEV-L2", StationType: "ELEVATOR_PORT"},
			{ID: stOneWayFrom, SiteID: siteID, AreaID: shuttleAreaID, SubMapID: &sm1, Code: "ST-CONV-IN", StationType: "CONVEYOR_PORT"},
			{ID: stOneWayTo, SiteID: siteID, AreaID: shuttleAreaID, SubMapID: &sm1, Code: "ST-CONV-OUT", StationType: "CONVEYOR_PORT"},
			{ID: stAmr, SiteID: siteID, AreaID: amrAreaID, SubMapID: &sm1, NodeID: &nAmrSpot, Code: "ST-AMR-A01", StationType: "WORKSTATION"},
		},
		TopologyLinks: []domain.TopologyLink{
			// Bidirectional elevator shaft
			{ID: uuid.New(), FromStationID: stElevL1, ToStationID: stElevL2, LinkType: "VERTICAL_ELEVATOR", Bidirectional: true, IsEnabled: true},
			// One-way conveyor link: ST-CONV-IN -> ST-CONV-OUT
			{ID: uuid.New(), FromStationID: stOneWayFrom, ToStationID: stOneWayTo, LinkType: "CONVEYOR", Bidirectional: false, IsEnabled: true},
		},
		Bindings: []domain.LocationBinding{
			{ID: bOneWayDest, SiteID: siteID, AreaID: shuttleAreaID, LocationCode: "SLOT-OW", IsEnabled: true},
			{ID: bShaftL1, SiteID: siteID, AreaID: shuttleAreaID, LocationCode: "SLOT-L1", IsEnabled: true},
			{ID: bShaftL2, SiteID: siteID, AreaID: shuttleAreaID, LocationCode: "SLOT-L2", IsEnabled: true},
			{ID: bLinkFrom, SiteID: siteID, AreaID: shuttleAreaID, LocationCode: "CONV-IN", IsEnabled: true},
			{ID: bLinkTo, SiteID: siteID, AreaID: shuttleAreaID, LocationCode: "CONV-OUT", IsEnabled: true},
			{ID: bAmr, SiteID: siteID, AreaID: amrAreaID, LocationCode: "AMR-A01", IsEnabled: true},
		},
		AccessPoints: []domain.BindingAccessPoint{
			{ID: uuid.New(), BindingID: bOneWayDest, SubMapID: &sm1, AccessNodeID: &nOneWayDest, Operation: "BOTH", IsEnabled: true},
			{ID: uuid.New(), BindingID: bShaftL1, SubMapID: &sm1, StationID: &stElevL1, Operation: "BOTH", IsEnabled: true},
			{ID: uuid.New(), BindingID: bShaftL2, SubMapID: &sm2, StationID: &stElevL2, Operation: "BOTH", IsEnabled: true},
			{ID: uuid.New(), BindingID: bLinkFrom, SubMapID: &sm1, StationID: &stOneWayFrom, Operation: "BOTH", IsEnabled: true},
			{ID: uuid.New(), BindingID: bLinkTo, SubMapID: &sm1, StationID: &stOneWayTo, Operation: "BOTH", IsEnabled: true},
			{ID: uuid.New(), BindingID: bAmr, SubMapID: &sm1, AccessNodeID: &nAmrSpot, StationID: &stAmr, Operation: "BOTH", IsEnabled: true},
		},
	}

	cm := BuildCachedMap(snap)

	contains := func(list []string, target string) bool {
		for _, v := range list {
			if v == target {
				return true
			}
		}
		return false
	}

	// 1. One-way floor edge (nElevator -> nOneWayDest):
	// PLACE at nOneWayDest can be reached from nElevator (via InEdges) -> finds ST-ELEV-L1
	placeCodes := cm.ResolveServedStationCodesForOperation(bOneWayDest, AccessPointQuery{Operation: "PLACE"})
	if !contains(placeCodes, "ST-ELEV-L1") {
		t.Fatalf("expected PLACE at one-way dest to reach ST-ELEV-L1, got %v", placeCodes)
	}
	// PICK from nOneWayDest has no outgoing edge -> must NOT reach ST-ELEV-L1
	pickCodes := cm.ResolveServedStationCodesForOperation(bOneWayDest, AccessPointQuery{Operation: "PICK"})
	if contains(pickCodes, "ST-ELEV-L1") {
		t.Fatalf("expected PICK from one-way dest NOT to reach ST-ELEV-L1, got %v", pickCodes)
	}

	// 2. One-way TopologyLink (ST-CONV-IN -> ST-CONV-OUT):
	// PICK from CONV-IN follows OutLinks -> reaches ST-CONV-OUT
	if codes := cm.ResolveServedStationCodesForOperation(bLinkFrom, AccessPointQuery{Operation: "PICK"}); !contains(codes, "ST-CONV-OUT") {
		t.Fatalf("expected PICK at CONV-IN to reach ST-CONV-OUT, got %v", codes)
	}
	// PICK from CONV-OUT cannot go backwards -> must NOT reach ST-CONV-IN
	if codes := cm.ResolveServedStationCodesForOperation(bLinkTo, AccessPointQuery{Operation: "PICK"}); contains(codes, "ST-CONV-IN") {
		t.Fatalf("expected PICK at CONV-OUT NOT to reach ST-CONV-IN, got %v", codes)
	}
	// PLACE at CONV-OUT follows InLinks -> reaches ST-CONV-IN
	if codes := cm.ResolveServedStationCodesForOperation(bLinkTo, AccessPointQuery{Operation: "PLACE"}); !contains(codes, "ST-CONV-IN") {
		t.Fatalf("expected PLACE at CONV-OUT to reach ST-CONV-IN, got %v", codes)
	}

	// 3. Bidirectional elevator shaft works in both directions
	if codes := cm.ResolveServedStationCodesForOperation(bShaftL2, AccessPointQuery{Operation: "PICK"}); !contains(codes, "ST-ELEV-L1") {
		t.Fatalf("expected bidirectional shaft PICK at L2 to reach ST-ELEV-L1, got %v", codes)
	}
	if codes := cm.ResolveServedStationCodesForOperation(bShaftL1, AccessPointQuery{Operation: "PLACE"}); !contains(codes, "ST-ELEV-L2") {
		t.Fatalf("expected bidirectional shaft PLACE at L1 to reach ST-ELEV-L2, got %v", codes)
	}

	// 4. AMR VENDOR area must NOT search for ELEVATOR_PORT via floor edges
	amrCodes := cm.ResolveServedStationCodesForOperation(bAmr, AccessPointQuery{Operation: "PICK"})
	if !contains(amrCodes, "ST-AMR-A01") || contains(amrCodes, "ST-ELEV-L1") {
		t.Fatalf("expected AMR VENDOR area to return only ST-AMR-A01 without elevator ports, got %v", amrCodes)
	}
}

package engine

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"sync"

	"github.com/google/uuid"

	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/mapspace"
)

// SubMapNodeKey uniquely identifies a node code within a specific sub_map.
type SubMapNodeKey struct {
	SubMapID uuid.UUID
	Code     string
}

// AccessPointQuery specifies filtering criteria when selecting an access point for a binding.
type AccessPointQuery struct {
	Operation           string
	DeviceClass         string
	DeviceCapabilities  []string
	EnforceCapabilities bool
}

// CachedMap holds pre-indexed spatial graph & binding lookups in RAM
// so pathfinding and dispatch require zero DB I/O on the hot path.
type CachedMap struct {
	Snapshot              mapspace.MapSnapshot
	AreaByID              map[uuid.UUID]domain.OperationalArea
	NodeByID              map[uuid.UUID]domain.Node
	NodeBySubMapCode      map[SubMapNodeKey]domain.Node
	NodesByCode           map[string][]domain.Node
	OutEdges              map[uuid.UUID][]domain.Edge
	InEdges               map[uuid.UUID][]domain.Edge
	SubMapByID            map[uuid.UUID]domain.SubMap
	SubMapsByFloor        map[int][]domain.SubMap
	StationByID           map[uuid.UUID]domain.Station
	StationByNodeID       map[uuid.UUID]domain.Station
	StationOutLinks       map[uuid.UUID][]uuid.UUID
	StationInLinks        map[uuid.UUID][]uuid.UUID
	BindingByID           map[uuid.UUID]domain.LocationBinding
	AccessPointsByBinding map[uuid.UUID][]domain.BindingAccessPoint
	TrafficZones          []domain.TrafficZone
}

type MapCache struct {
	mu      sync.RWMutex
	byVerID map[uuid.UUID]*CachedMap
	mapSvc  *mapspace.Service
}

func NewMapCache(mapSvc *mapspace.Service) *MapCache {
	return &MapCache{
		byVerID: make(map[uuid.UUID]*CachedMap),
		mapSvc:  mapSvc,
	}
}

func (c *MapCache) GetOrLoad(ctx context.Context, versionID uuid.UUID) (*CachedMap, error) {
	c.mu.RLock()
	if cm, ok := c.byVerID[versionID]; ok {
		c.mu.RUnlock()
		return cm, nil
	}
	c.mu.RUnlock()

	return c.Reload(ctx, versionID)
}

func (c *MapCache) Reload(ctx context.Context, versionID uuid.UUID) (*CachedMap, error) {
	snap, err := c.mapSvc.GetVersionSnapshot(ctx, versionID)
	if err != nil {
		return nil, err
	}
	cm := BuildCachedMap(snap)
	c.mu.Lock()
	c.byVerID[versionID] = cm
	c.mu.Unlock()
	return cm, nil
}

func (c *MapCache) Invalidate(versionID uuid.UUID) {
	c.mu.Lock()
	delete(c.byVerID, versionID)
	c.mu.Unlock()
}

func BuildCachedMap(snap mapspace.MapSnapshot) *CachedMap {
	cm := &CachedMap{
		Snapshot:              snap,
		AreaByID:              make(map[uuid.UUID]domain.OperationalArea, len(snap.Areas)),
		NodeByID:              make(map[uuid.UUID]domain.Node, len(snap.Nodes)),
		NodeBySubMapCode:      make(map[SubMapNodeKey]domain.Node, len(snap.Nodes)),
		NodesByCode:           make(map[string][]domain.Node, len(snap.Nodes)),
		OutEdges:              make(map[uuid.UUID][]domain.Edge, len(snap.Nodes)),
		InEdges:               make(map[uuid.UUID][]domain.Edge, len(snap.Nodes)),
		SubMapByID:            make(map[uuid.UUID]domain.SubMap, len(snap.SubMaps)),
		SubMapsByFloor:        make(map[int][]domain.SubMap),
		StationByID:           make(map[uuid.UUID]domain.Station, len(snap.Stations)),
		StationByNodeID:       make(map[uuid.UUID]domain.Station, len(snap.Stations)),
		StationOutLinks:       make(map[uuid.UUID][]uuid.UUID, len(snap.TopologyLinks)),
		StationInLinks:        make(map[uuid.UUID][]uuid.UUID, len(snap.TopologyLinks)),
		BindingByID:           make(map[uuid.UUID]domain.LocationBinding, len(snap.Bindings)),
		AccessPointsByBinding: make(map[uuid.UUID][]domain.BindingAccessPoint, len(snap.Bindings)),
		TrafficZones:          snap.TrafficZones,
	}
	for _, a := range snap.Areas {
		cm.AreaByID[a.ID] = a
	}
	for _, sm := range snap.SubMaps {
		cm.SubMapByID[sm.ID] = sm
		cm.SubMapsByFloor[sm.FloorNo] = append(cm.SubMapsByFloor[sm.FloorNo], sm)
	}
	for _, n := range snap.Nodes {
		cm.NodeByID[n.ID] = n
		cm.NodeBySubMapCode[SubMapNodeKey{SubMapID: n.SubMapID, Code: n.Code}] = n
		cm.NodesByCode[n.Code] = append(cm.NodesByCode[n.Code], n)
	}
	for code, nodes := range cm.NodesByCode {
		sort.Slice(nodes, func(i, j int) bool {
			smI := cm.SubMapByID[nodes[i].SubMapID]
			smJ := cm.SubMapByID[nodes[j].SubMapID]
			if smI.FloorNo != smJ.FloorNo {
				return smI.FloorNo < smJ.FloorNo
			}
			if smI.Code != smJ.Code {
				return smI.Code < smJ.Code
			}
			return nodes[i].ID.String() < nodes[j].ID.String()
		})
		cm.NodesByCode[code] = nodes
	}
	for _, e := range snap.Edges {
		if !e.IsEnabled {
			continue
		}
		cm.OutEdges[e.FromNodeID] = append(cm.OutEdges[e.FromNodeID], e)
		cm.InEdges[e.ToNodeID] = append(cm.InEdges[e.ToNodeID], e)
	}
	for _, st := range snap.Stations {
		cm.StationByID[st.ID] = st
		if st.NodeID != nil {
			cm.StationByNodeID[*st.NodeID] = st
		}
	}
	for _, tl := range snap.TopologyLinks {
		if !tl.IsEnabled {
			continue
		}
		cm.StationOutLinks[tl.FromStationID] = append(cm.StationOutLinks[tl.FromStationID], tl.ToStationID)
		cm.StationInLinks[tl.ToStationID] = append(cm.StationInLinks[tl.ToStationID], tl.FromStationID)
		if tl.Bidirectional {
			cm.StationOutLinks[tl.ToStationID] = append(cm.StationOutLinks[tl.ToStationID], tl.FromStationID)
			cm.StationInLinks[tl.FromStationID] = append(cm.StationInLinks[tl.FromStationID], tl.ToStationID)
		}
	}
	for _, b := range snap.Bindings {
		cm.BindingByID[b.ID] = b
	}
	for _, ap := range snap.AccessPoints {
		cm.AccessPointsByBinding[ap.BindingID] = append(cm.AccessPointsByBinding[ap.BindingID], ap)
	}
	for bindingID, aps := range cm.AccessPointsByBinding {
		sort.Slice(aps, func(i, j int) bool {
			if aps[i].Priority != aps[j].Priority {
				return aps[i].Priority < aps[j].Priority
			}
			return aps[i].ID.String() < aps[j].ID.String()
		})
		cm.AccessPointsByBinding[bindingID] = aps
	}
	return cm
}

// FindNode looks up a node by sub_map ID and node code.
func (cm *CachedMap) FindNode(subMapID uuid.UUID, code string) (domain.Node, bool) {
	if cm == nil {
		return domain.Node{}, false
	}
	n, ok := cm.NodeBySubMapCode[SubMapNodeKey{SubMapID: subMapID, Code: code}]
	return n, ok
}

// SelectAccessPoint filters a binding's access points by enabled state, operation,
// device class, and required capabilities, then selects the highest-priority
// candidate with deterministic tie-breaking (Priority ASC, ID ASC).
func (cm *CachedMap) SelectAccessPoint(bindingID uuid.UUID, q AccessPointQuery) (domain.BindingAccessPoint, error) {
	if cm == nil {
		return domain.BindingAccessPoint{}, fmt.Errorf("cached map is nil")
	}
	aps := cm.AccessPointsByBinding[bindingID]
	if len(aps) == 0 {
		return domain.BindingAccessPoint{}, fmt.Errorf("no access points configured for binding %s", bindingID)
	}

	wantOp := strings.ToUpper(strings.TrimSpace(q.Operation))
	wantClass := strings.ToUpper(strings.TrimSpace(q.DeviceClass))
	capSet := make(map[string]struct{}, len(q.DeviceCapabilities))
	for _, c := range q.DeviceCapabilities {
		norm := strings.ToUpper(strings.TrimSpace(c))
		if norm != "" {
			capSet[norm] = struct{}{}
		}
	}
	checkCaps := q.EnforceCapabilities || len(capSet) > 0

	var (
		disabledCount   int
		opMismatch      int
		classMismatch   int
		capMismatch     int
		missingCapsSeen []string
	)

	for _, ap := range aps {
		if !ap.IsEnabled {
			disabledCount++
			continue
		}
		apOp := strings.ToUpper(strings.TrimSpace(ap.Operation))
		if apOp == "" {
			apOp = "BOTH"
		}
		if wantOp != "" && wantOp != "BOTH" && apOp != "BOTH" && apOp != wantOp {
			opMismatch++
			continue
		}
		if wantClass != "" && ap.DeviceClass != nil {
			apClass := strings.ToUpper(strings.TrimSpace(*ap.DeviceClass))
			if apClass != "" && apClass != wantClass {
				classMismatch++
				continue
			}
		}
		if checkCaps && len(ap.RequiredCapabilities) > 0 {
			missing := false
			for _, req := range ap.RequiredCapabilities {
				normReq := strings.ToUpper(strings.TrimSpace(req))
				if normReq == "" {
					continue
				}
				if _, ok := capSet[normReq]; !ok {
					missing = true
					missingCapsSeen = append(missingCapsSeen, req)
				}
			}
			if missing {
				capMismatch++
				continue
			}
		}
		return ap, nil
	}

	reasons := make([]string, 0, 4)
	if disabledCount > 0 {
		reasons = append(reasons, fmt.Sprintf("%d disabled", disabledCount))
	}
	if opMismatch > 0 {
		reasons = append(reasons, fmt.Sprintf("%d operation mismatch (want %s)", opMismatch, wantOp))
	}
	if classMismatch > 0 {
		reasons = append(reasons, fmt.Sprintf("%d device_class mismatch (want %s)", classMismatch, wantClass))
	}
	if capMismatch > 0 {
		reasons = append(reasons, fmt.Sprintf("%d missing capabilities %v", capMismatch, missingCapsSeen))
	}
	return domain.BindingAccessPoint{}, fmt.Errorf("no eligible access point for binding %s (%s)", bindingID, strings.Join(reasons, "; "))
}

// shouldSearchElevatorPort checks whether the binding's operational area strategy
// uses elevator-port graph traversal.
func (cm *CachedMap) shouldSearchElevatorPort(bindingID uuid.UUID) bool {
	b, ok := cm.BindingByID[bindingID]
	if !ok {
		return true
	}
	area, hasArea := cm.AreaByID[b.AreaID]
	if !hasArea {
		// Backward compatibility when AreaByID is not populated in legacy snapshots.
		return true
	}
	if area.DispatchOwner == domain.DispatchOwnerVendor {
		return false
	}
	if area.WorkflowStrategy != nil {
		strat := strings.ToUpper(strings.TrimSpace(*area.WorkflowStrategy))
		if strings.Contains(strat, "VENDOR") || strings.Contains(strat, "AMR_STATION") {
			return false
		}
		if strings.Contains(strat, "ELEVATOR") || strings.Contains(strat, "LIFTER") || strings.Contains(strat, "SHUTTLE") {
			return true
		}
	}
	switch area.AreaType {
	case domain.AreaTypeFreeSpace, domain.AreaTypeConveyorNetwork:
		return false
	default:
		return true
	}
}

// ResolveServedStationCodes returns the station codes serving a location binding
// without restricting by operation direction (backward-compatible default).
func (cm *CachedMap) ResolveServedStationCodes(bindingID uuid.UUID) []string {
	return cm.ResolveServedStationCodesForOperation(bindingID, AccessPointQuery{})
}

// ResolveServedStationCodesForOperation returns the station codes serving a location binding
// for the requested operation direction and device criteria:
// 1. Direct station on the selected access point + stations reachable via directional topology_links.
// 2. If the area strategy uses elevators and the access point is not itself an ELEVATOR_PORT,
//    BFS along directional floor edges (OutEdges for PICK, InEdges for PLACE, both when unspecified)
//    to the nearest ELEVATOR_PORT and include its reachable shaft stations.
func (cm *CachedMap) ResolveServedStationCodesForOperation(bindingID uuid.UUID, q AccessPointQuery) []string {
	if cm == nil {
		return nil
	}
	ap, err := cm.SelectAccessPoint(bindingID, q)
	if err != nil {
		return nil
	}

	op := strings.ToUpper(strings.TrimSpace(q.Operation))
	nextStationIDs := func(stID uuid.UUID) []uuid.UUID {
		switch op {
		case "PICK":
			return cm.StationOutLinks[stID]
		case "PLACE":
			return cm.StationInLinks[stID]
		default:
			out := cm.StationOutLinks[stID]
			in := cm.StationInLinks[stID]
			merged := make([]uuid.UUID, 0, len(out)+len(in))
			merged = append(merged, out...)
			merged = append(merged, in...)
			return merged
		}
	}
	nextNodeIDs := func(nodeID uuid.UUID) []uuid.UUID {
		switch op {
		case "PICK":
			edges := cm.OutEdges[nodeID]
			res := make([]uuid.UUID, 0, len(edges))
			for _, e := range edges {
				res = append(res, e.ToNodeID)
			}
			return res
		case "PLACE":
			edges := cm.InEdges[nodeID]
			res := make([]uuid.UUID, 0, len(edges))
			for _, e := range edges {
				res = append(res, e.FromNodeID)
			}
			return res
		default:
			out := cm.OutEdges[nodeID]
			in := cm.InEdges[nodeID]
			res := make([]uuid.UUID, 0, len(out)+len(in))
			for _, e := range out {
				res = append(res, e.ToNodeID)
			}
			for _, e := range in {
				res = append(res, e.FromNodeID)
			}
			return res
		}
	}

	seenCode := make(map[string]struct{})
	var result []string
	addCode := func(code string) {
		if code == "" {
			return
		}
		if _, exists := seenCode[code]; !exists {
			seenCode[code] = struct{}{}
			result = append(result, code)
		}
	}

	expandStationShaft := func(startID uuid.UUID) {
		visited := map[uuid.UUID]bool{startID: true}
		queue := []uuid.UUID{startID}
		for len(queue) > 0 {
			cur := queue[0]
			queue = queue[1:]
			if st, exists := cm.StationByID[cur]; exists {
				addCode(st.Code)
			}
			for _, nxt := range nextStationIDs(cur) {
				if !visited[nxt] {
					visited[nxt] = true
					queue = append(queue, nxt)
				}
			}
		}
	}

	hasElevatorStation := false
	if ap.StationID != nil {
		if st, exists := cm.StationByID[*ap.StationID]; exists {
			expandStationShaft(st.ID)
			if st.StationType == "ELEVATOR_PORT" {
				hasElevatorStation = true
			}
		}
	}

	if !hasElevatorStation && ap.AccessNodeID != nil && cm.shouldSearchElevatorPort(bindingID) {
		visited := map[uuid.UUID]bool{*ap.AccessNodeID: true}
		queue := []uuid.UUID{*ap.AccessNodeID}
		for len(queue) > 0 {
			cur := queue[0]
			queue = queue[1:]
			if st, exists := cm.StationByNodeID[cur]; exists && st.StationType == "ELEVATOR_PORT" {
				expandStationShaft(st.ID)
				break
			}
			for _, nxt := range nextNodeIDs(cur) {
				if !visited[nxt] {
					visited[nxt] = true
					queue = append(queue, nxt)
				}
			}
		}
	}

	return result
}

// ResolveSubMapForFloor picks the best sub_map for a given floor number,
// preferring one matching preferredAreaID (or a unified multi-area sub_map with AreaID == nil).
func (cm *CachedMap) ResolveSubMapForFloor(floorNo int, preferredAreaID *uuid.UUID) (domain.SubMap, bool) {
	if cm == nil {
		return domain.SubMap{}, false
	}
	candidates := cm.SubMapsByFloor[floorNo]
	if len(candidates) == 0 {
		return domain.SubMap{}, false
	}
	if preferredAreaID != nil && *preferredAreaID != uuid.Nil {
		for _, sm := range candidates {
			if sm.AreaID != nil && *sm.AreaID == *preferredAreaID {
				return sm, true
			}
		}
	}
	for _, sm := range candidates {
		if sm.AreaID == nil {
			return sm, true
		}
	}
	return candidates[0], true
}

// BlockedNodeIDs returns node IDs that are currently blocked by NO_ENTRY or locked TrafficZones.
// - SubMap-scoped TrafficZones (SubMapID != nil) only block matching node codes on that SubMap.
// - Version-scoped TrafficZones (SubMapID == nil) deterministically block all matching node codes across all SubMaps.
func (cm *CachedMap) BlockedNodeIDs() map[uuid.UUID]bool {
	blocked := make(map[uuid.UUID]bool)
	if cm == nil {
		return blocked
	}
	for _, tz := range cm.TrafficZones {
		if !tz.IsLocked && tz.ZoneType != domain.TrafficZoneNoEntry {
			continue
		}
		for _, code := range tz.NodeCodes {
			if tz.SubMapID != nil {
				if n, ok := cm.NodeBySubMapCode[SubMapNodeKey{SubMapID: *tz.SubMapID, Code: code}]; ok {
					blocked[n.ID] = true
				}
				continue
			}
			for _, n := range cm.NodesByCode[code] {
				blocked[n.ID] = true
			}
		}
	}
	return blocked
}

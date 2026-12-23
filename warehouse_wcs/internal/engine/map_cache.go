package engine

import (
	"context"
	"sync"

	"github.com/google/uuid"

	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/mapspace"
)

// CachedMap holds pre-indexed spatial graph & binding lookups in RAM
// so pathfinding and dispatch require zero DB I/O on the hot path.
type CachedMap struct {
	Snapshot         mapspace.MapSnapshot
	NodeByID         map[uuid.UUID]domain.Node
	NodeByCode       map[string]domain.Node
	OutEdges         map[uuid.UUID][]domain.Edge
	UndirectedEdges  map[uuid.UUID][]uuid.UUID
	SubMapByID       map[uuid.UUID]domain.SubMap
	SubMapsByFloor   map[int][]domain.SubMap
	StationByID      map[uuid.UUID]domain.Station
	StationByNodeID  map[uuid.UUID]domain.Station
	StationLinks     map[uuid.UUID][]uuid.UUID
	BindingByID      map[uuid.UUID]domain.LocationBinding
	APByBinding      map[uuid.UUID]domain.BindingAccessPoint
	TrafficZones     []domain.TrafficZone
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
		Snapshot:        snap,
		NodeByID:        make(map[uuid.UUID]domain.Node, len(snap.Nodes)),
		NodeByCode:      make(map[string]domain.Node, len(snap.Nodes)),
		OutEdges:        make(map[uuid.UUID][]domain.Edge, len(snap.Nodes)),
		UndirectedEdges: make(map[uuid.UUID][]uuid.UUID, len(snap.Nodes)),
		SubMapByID:      make(map[uuid.UUID]domain.SubMap, len(snap.SubMaps)),
		SubMapsByFloor:  make(map[int][]domain.SubMap),
		StationByID:     make(map[uuid.UUID]domain.Station, len(snap.Stations)),
		StationByNodeID: make(map[uuid.UUID]domain.Station, len(snap.Stations)),
		StationLinks:    make(map[uuid.UUID][]uuid.UUID, len(snap.TopologyLinks)),
		BindingByID:     make(map[uuid.UUID]domain.LocationBinding, len(snap.Bindings)),
		APByBinding:     make(map[uuid.UUID]domain.BindingAccessPoint, len(snap.AccessPoints)),
		TrafficZones:    snap.TrafficZones,
	}
	for _, sm := range snap.SubMaps {
		cm.SubMapByID[sm.ID] = sm
		cm.SubMapsByFloor[sm.FloorNo] = append(cm.SubMapsByFloor[sm.FloorNo], sm)
	}
	for _, n := range snap.Nodes {
		cm.NodeByID[n.ID] = n
		cm.NodeByCode[n.Code] = n
	}
	for _, e := range snap.Edges {
		if !e.IsEnabled {
			continue
		}
		cm.OutEdges[e.FromNodeID] = append(cm.OutEdges[e.FromNodeID], e)
		cm.UndirectedEdges[e.FromNodeID] = append(cm.UndirectedEdges[e.FromNodeID], e.ToNodeID)
		cm.UndirectedEdges[e.ToNodeID] = append(cm.UndirectedEdges[e.ToNodeID], e.FromNodeID)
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
		cm.StationLinks[tl.FromStationID] = append(cm.StationLinks[tl.FromStationID], tl.ToStationID)
		cm.StationLinks[tl.ToStationID] = append(cm.StationLinks[tl.ToStationID], tl.FromStationID)
	}
	for _, b := range snap.Bindings {
		cm.BindingByID[b.ID] = b
	}
	for _, ap := range snap.AccessPoints {
		if _, exists := cm.APByBinding[ap.BindingID]; !exists {
			cm.APByBinding[ap.BindingID] = ap
		}
	}
	return cm
}

// ResolveServedStationCodes returns the station codes serving a location binding:
// 1. Direct station on the binding's access point + any stations connected via topology_links (e.g. an entire vertical elevator shaft L01..L06).
// 2. If the access point is a non-elevator station (e.g. BUFFER/HANDOFF on L01) or node-only, BFS along floor edges to the nearest ELEVATOR_PORT and include its shaft stations.
func (cm *CachedMap) ResolveServedStationCodes(bindingID uuid.UUID) []string {
	if cm == nil {
		return nil
	}
	ap, ok := cm.APByBinding[bindingID]
	if !ok {
		return nil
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
			for _, nxt := range cm.StationLinks[cur] {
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

	if !hasElevatorStation && ap.AccessNodeID != nil {
		visited := map[uuid.UUID]bool{*ap.AccessNodeID: true}
		queue := []uuid.UUID{*ap.AccessNodeID}
		for len(queue) > 0 {
			cur := queue[0]
			queue = queue[1:]
			if st, exists := cm.StationByNodeID[cur]; exists && st.StationType == "ELEVATOR_PORT" {
				expandStationShaft(st.ID)
				break
			}
			for _, nxt := range cm.UndirectedEdges[cur] {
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
			if n, ok := cm.NodeByCode[code]; ok {
				if tz.SubMapID == nil || *tz.SubMapID == n.SubMapID {
					blocked[n.ID] = true
				}
			}
		}
	}
	return blocked
}

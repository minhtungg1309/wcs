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
	Snapshot    mapspace.MapSnapshot
	NodeByID    map[uuid.UUID]domain.Node
	NodeByCode  map[string]domain.Node
	OutEdges    map[uuid.UUID][]domain.Edge
	SubMapByID  map[uuid.UUID]domain.SubMap
	SubMapFloor map[int]domain.SubMap
	BindingByID map[uuid.UUID]domain.LocationBinding
	APByBinding map[uuid.UUID]domain.BindingAccessPoint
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
		Snapshot:    snap,
		NodeByID:    make(map[uuid.UUID]domain.Node, len(snap.Nodes)),
		NodeByCode:  make(map[string]domain.Node, len(snap.Nodes)),
		OutEdges:    make(map[uuid.UUID][]domain.Edge, len(snap.Nodes)),
		SubMapByID:  make(map[uuid.UUID]domain.SubMap, len(snap.SubMaps)),
		SubMapFloor: make(map[int]domain.SubMap, len(snap.SubMaps)),
		BindingByID: make(map[uuid.UUID]domain.LocationBinding, len(snap.Bindings)),
		APByBinding: make(map[uuid.UUID]domain.BindingAccessPoint, len(snap.AccessPoints)),
	}
	for _, sm := range snap.SubMaps {
		cm.SubMapByID[sm.ID] = sm
		cm.SubMapFloor[sm.FloorNo] = sm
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

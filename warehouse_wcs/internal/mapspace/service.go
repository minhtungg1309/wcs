package mapspace

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"strings"

	"github.com/google/uuid"

	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/ports"
)

// Service orchestrates map configuration, validation, publishing, and location bindings.
type Service struct {
	repo  ports.MapRepository
	txMgr ports.TxManager
}

func NewService(repo ports.MapRepository, txMgr ports.TxManager) *Service {
	return &Service{
		repo:  repo,
		txMgr: txMgr,
	}
}

// -----------------------------------------------------------------------------
// SITES & AREAS
// -----------------------------------------------------------------------------

type UpsertSiteInput struct {
	ExternalSiteID *string                `json:"external_site_id,omitempty"`
	SiteCode       string                 `json:"site_code" binding:"required"`
	Name           string                 `json:"name" binding:"required"`
	Environment    domain.SiteEnvironment `json:"environment"`
	Mode           domain.SiteMode        `json:"mode"`
	Status         string                 `json:"status"`
}

func (s *Service) ListSites(ctx context.Context) ([]domain.Site, error) {
	return s.repo.ListSites(ctx)
}

func (s *Service) GetSiteByID(ctx context.Context, siteID uuid.UUID) (domain.Site, error) {
	return s.repo.GetSiteByID(ctx, siteID)
}

func (s *Service) UpsertSite(ctx context.Context, in UpsertSiteInput) (domain.Site, error) {
	code := strings.TrimSpace(in.SiteCode)
	name := strings.TrimSpace(in.Name)
	if code == "" || name == "" {
		return domain.Site{}, fmt.Errorf("%w: site_code and name are required", domain.ErrInvalidInput)
	}
	env := in.Environment
	if env == "" {
		env = domain.SiteEnvSimulation
	}
	mode := in.Mode
	if mode == "" {
		mode = domain.SiteModeSimulation
	}
	status := strings.TrimSpace(in.Status)
	if status == "" {
		status = "ACTIVE"
	}
	return s.repo.UpsertSite(ctx, domain.Site{
		ID:             uuid.New(),
		ExternalSiteID: in.ExternalSiteID,
		SiteCode:       code,
		Name:           name,
		Environment:    env,
		Mode:           mode,
		Status:         status,
	})
}

func (s *Service) DeleteSite(ctx context.Context, siteID uuid.UUID) error {
	return s.repo.DeleteSite(ctx, siteID)
}

type UpsertAreaInput struct {
	Code             string               `json:"code" binding:"required"`
	Name             string               `json:"name" binding:"required"`
	AreaType         domain.AreaType      `json:"area_type" binding:"required"`
	DispatchOwner    domain.DispatchOwner `json:"dispatch_owner"`
	WorkflowStrategy *string              `json:"workflow_strategy,omitempty"`
	Attributes       json.RawMessage      `json:"attributes,omitempty" swaggertype:"object"`
}

func (s *Service) ListOperationalAreas(ctx context.Context, siteID uuid.UUID) ([]domain.OperationalArea, error) {
	return s.repo.ListOperationalAreas(ctx, siteID)
}

func (s *Service) UpsertOperationalArea(ctx context.Context, siteID uuid.UUID, in UpsertAreaInput) (domain.OperationalArea, error) {
	code := strings.TrimSpace(in.Code)
	name := strings.TrimSpace(in.Name)
	if code == "" || name == "" {
		return domain.OperationalArea{}, fmt.Errorf("%w: area code and name are required", domain.ErrInvalidInput)
	}
	if !in.AreaType.IsValid() {
		return domain.OperationalArea{}, fmt.Errorf("%w: invalid area_type %q", domain.ErrInvalidInput, in.AreaType)
	}
	owner := in.DispatchOwner
	if owner == "" {
		owner = domain.DispatchOwnerWCS
	}
	if owner != domain.DispatchOwnerWCS && owner != domain.DispatchOwnerVendor {
		return domain.OperationalArea{}, fmt.Errorf("%w: invalid dispatch_owner %q", domain.ErrInvalidInput, owner)
	}
	return s.repo.UpsertOperationalArea(ctx, domain.OperationalArea{
		ID:               uuid.New(),
		SiteID:           siteID,
		Code:             code,
		Name:             name,
		AreaType:         in.AreaType,
		DispatchOwner:    owner,
		WorkflowStrategy: in.WorkflowStrategy,
		Attributes:       in.Attributes,
	})
}

func (s *Service) DeleteOperationalArea(ctx context.Context, siteID, areaID uuid.UUID) error {
	area, err := s.repo.GetOperationalAreaByID(ctx, areaID)
	if err != nil {
		return err
	}
	if area.SiteID != siteID {
		return fmt.Errorf("%w: area does not belong to site", domain.ErrInvalidInput)
	}
	refs, err := s.repo.CountOperationalAreaReferences(ctx, areaID)
	if err != nil {
		return err
	}
	if refs > 0 {
		return fmt.Errorf("%w: cannot delete operational area %s while referenced by %d stations/bindings/devices", domain.ErrConflict, area.Code, refs)
	}
	return s.repo.DeleteOperationalArea(ctx, siteID, areaID)
}

// -----------------------------------------------------------------------------
// MAP VERSIONS, VALIDATE, PUBLISH & SNAPSHOT
// -----------------------------------------------------------------------------

func (s *Service) ListMapVersions(ctx context.Context, siteID uuid.UUID) ([]domain.MapVersion, error) {
	return s.repo.ListMapVersionsBySite(ctx, siteID)
}

func (s *Service) CreateDraftMapVersion(ctx context.Context, siteID uuid.UUID) (domain.MapVersion, error) {
	var created domain.MapVersion
	err := s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		if _, err := s.repo.GetSiteByID(txCtx, siteID); err != nil {
			return err
		}
		maxRev, err := s.repo.GetMaxMapRevision(txCtx, siteID)
		if err != nil {
			return err
		}
		mv, err := s.repo.CreateMapVersion(txCtx, domain.MapVersion{
			ID:       uuid.New(),
			SiteID:   siteID,
			Revision: maxRev + 1,
			Status:   domain.MapVersionDraft,
		})
		if err != nil {
			return err
		}
		created = mv
		return nil
	})
	return created, err
}

// CloneDraftMapVersion creates a new DRAFT map version cloned from an existing version of the same site.
// All sub_maps, nodes, edges, stations, topology_links, traffic_zones, location_bindings (preserving WMS pairing),
// and binding_access_points are deep-copied with newly generated UUIDs.
func (s *Service) CloneDraftMapVersion(ctx context.Context, siteID, sourceVersionID uuid.UUID) (domain.MapVersion, error) {
	var created domain.MapVersion
	err := s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		if _, err := s.repo.GetSiteByID(txCtx, siteID); err != nil {
			return err
		}
		srcMV, err := s.repo.GetMapVersionByID(txCtx, sourceVersionID)
		if err != nil {
			return err
		}
		if srcMV.SiteID != siteID {
			return fmt.Errorf("%w: source map version does not belong to site", domain.ErrInvalidInput)
		}

		maxRev, err := s.repo.GetMaxMapRevision(txCtx, siteID)
		if err != nil {
			return err
		}
		newMV, err := s.repo.CreateMapVersion(txCtx, domain.MapVersion{
			ID:              uuid.New(),
			SiteID:          siteID,
			Revision:        maxRev + 1,
			CatalogRevision: srcMV.CatalogRevision,
			Status:          domain.MapVersionDraft,
		})
		if err != nil {
			return err
		}

		subMaps, err := s.repo.ListSubMapsByVersion(txCtx, sourceVersionID)
		if err != nil {
			return err
		}
		nodes, err := s.repo.ListNodesByVersion(txCtx, sourceVersionID)
		if err != nil {
			return err
		}
		edges, err := s.repo.ListEdgesByVersion(txCtx, sourceVersionID)
		if err != nil {
			return err
		}
		stations, err := s.repo.ListStationsByVersion(txCtx, sourceVersionID)
		if err != nil {
			return err
		}
		links, err := s.repo.ListTopologyLinksByVersion(txCtx, sourceVersionID)
		if err != nil {
			return err
		}
		zones, err := s.repo.ListTrafficZonesByVersion(txCtx, sourceVersionID)
		if err != nil {
			return err
		}
		bindings, err := s.repo.ListLocationBindingsByVersion(txCtx, sourceVersionID)
		if err != nil {
			return err
		}
		aps, err := s.repo.ListBindingAccessPointsByVersion(txCtx, sourceVersionID)
		if err != nil {
			return err
		}

		subMapIDMap := make(map[uuid.UUID]uuid.UUID, len(subMaps))
		for _, sm := range subMaps {
			newID := uuid.New()
			saved, err := s.repo.UpsertSubMap(txCtx, domain.SubMap{
				ID:               newID,
				SiteID:           sm.SiteID,
				AreaID:           sm.AreaID,
				MapVersionID:     newMV.ID,
				Code:             sm.Code,
				FloorNo:          sm.FloorNo,
				CoordinateSystem: sm.CoordinateSystem,
				WidthMM:          sm.WidthMM,
				HeightMM:         sm.HeightMM,
				OriginXMM:        sm.OriginXMM,
				OriginYMM:        sm.OriginYMM,
				BackgroundURL:    sm.BackgroundURL,
				Attributes:       sm.Attributes,
				IsActive:         sm.IsActive,
			})
			if err != nil {
				return err
			}
			subMapIDMap[sm.ID] = saved.ID
		}

		nodeIDMap := make(map[uuid.UUID]uuid.UUID, len(nodes))
		for _, n := range nodes {
			newSubMapID, ok := subMapIDMap[n.SubMapID]
			if !ok {
				continue
			}
			saved, err := s.repo.UpsertNode(txCtx, domain.Node{
				ID:                   uuid.New(),
				SubMapID:             newSubMapID,
				Code:                 n.Code,
				X:                    n.X,
				Y:                    n.Y,
				Z:                    n.Z,
				HeadingDeg:           n.HeadingDeg,
				PointType:            n.PointType,
				RequiredCapabilities: n.RequiredCapabilities,
				Attributes:           n.Attributes,
				IsEnabled:            n.IsEnabled,
			})
			if err != nil {
				return err
			}
			nodeIDMap[n.ID] = saved.ID
		}

		for _, e := range edges {
			newSubMapID, ok0 := subMapIDMap[e.SubMapID]
			newFromID, ok1 := nodeIDMap[e.FromNodeID]
			newToID, ok2 := nodeIDMap[e.ToNodeID]
			if !ok0 || !ok1 || !ok2 {
				continue
			}
			if _, err := s.repo.UpsertEdge(txCtx, domain.Edge{
				ID:                   uuid.New(),
				SubMapID:             newSubMapID,
				FromNodeID:           newFromID,
				ToNodeID:             newToID,
				EdgeType:             e.EdgeType,
				DistanceMM:           e.DistanceMM,
				CostWeight:           e.CostWeight,
				MaxVelocityMMS:       e.MaxVelocityMMS,
				LimitWeightKG:        e.LimitWeightKG,
				RequiredCapabilities: e.RequiredCapabilities,
				ControlPoints:        e.ControlPoints,
				Attributes:           e.Attributes,
				IsEnabled:            e.IsEnabled,
			}); err != nil {
				return err
			}
		}

		stationIDMap := make(map[uuid.UUID]uuid.UUID, len(stations))
		for _, st := range stations {
			var newSubMapID *uuid.UUID
			if st.SubMapID != nil {
				if mapped, ok := subMapIDMap[*st.SubMapID]; ok {
					newSubMapID = &mapped
				}
			}
			var newNodeID *uuid.UUID
			if st.NodeID != nil {
				if mapped, ok := nodeIDMap[*st.NodeID]; ok {
					newNodeID = &mapped
				}
			}
			saved, err := s.repo.UpsertStation(txCtx, domain.Station{
				ID:           uuid.New(),
				SiteID:       st.SiteID,
				AreaID:       st.AreaID,
				MapVersionID: newMV.ID,
				SubMapID:     newSubMapID,
				NodeID:       newNodeID,
				Code:         st.Code,
				StationType:  st.StationType,
				CarryMode:    st.CarryMode,
				Capacity:     st.Capacity,
				Attributes:   st.Attributes,
				Status:       st.Status,
			})
			if err != nil {
				return err
			}
			stationIDMap[st.ID] = saved.ID
		}

		for _, l := range links {
			newFrom, ok1 := stationIDMap[l.FromStationID]
			newTo, ok2 := stationIDMap[l.ToStationID]
			if !ok1 || !ok2 {
				continue
			}
			if _, err := s.repo.UpsertTopologyLink(txCtx, domain.TopologyLink{
				ID:                   uuid.New(),
				MapVersionID:         newMV.ID,
				FromStationID:        newFrom,
				ToStationID:          newTo,
				LinkType:             l.LinkType,
				RequiredCapabilities: l.RequiredCapabilities,
				TravelCostMS:         l.TravelCostMS,
				Bidirectional:        l.Bidirectional,
				Attributes:           l.Attributes,
				IsEnabled:            l.IsEnabled,
			}); err != nil {
				return err
			}
		}

		for _, tz := range zones {
			var newSubMapID *uuid.UUID
			if tz.SubMapID != nil {
				if mapped, ok := subMapIDMap[*tz.SubMapID]; ok {
					newSubMapID = &mapped
				}
			}
			if _, err := s.repo.UpsertTrafficZone(txCtx, domain.TrafficZone{
				ID:           uuid.New(),
				MapVersionID: newMV.ID,
				SubMapID:     newSubMapID,
				Code:         tz.Code,
				ZoneType:     tz.ZoneType,
				MaxDevices:   tz.MaxDevices,
				NodeCodes:    tz.NodeCodes,
				Geometry:     tz.Geometry,
				IsLocked:     tz.IsLocked,
			}); err != nil {
				return err
			}
		}

		bindingIDMap := make(map[uuid.UUID]uuid.UUID, len(bindings))
		for _, b := range bindings {
			saved, err := s.repo.UpsertLocationBinding(txCtx, domain.LocationBinding{
				ID:                 uuid.New(),
				SiteID:             b.SiteID,
				MapVersionID:       newMV.ID,
				CatalogID:          b.CatalogID,
				ExternalLocationID: b.ExternalLocationID,
				LocationCode:       b.LocationCode,
				LocationType:       b.LocationType,
				BindingType:        b.BindingType,
				PhysicalSlotRef:    b.PhysicalSlotRef,
				AreaID:             b.AreaID,
				LaneCode:           b.LaneCode,
				DepthIndex:         b.DepthIndex,
				DeviceAddress:      b.DeviceAddress,
				MaxWeightKG:        b.MaxWeightKG,
				IsEnabled:          b.IsEnabled,
			})
			if err != nil {
				return err
			}
			bindingIDMap[b.ID] = saved.ID
		}

		for _, ap := range aps {
			newBindingID, ok := bindingIDMap[ap.BindingID]
			if !ok {
				continue
			}
			var newSubMapID *uuid.UUID
			if ap.SubMapID != nil {
				if mapped, ok := subMapIDMap[*ap.SubMapID]; ok {
					newSubMapID = &mapped
				}
			}
			var newAccessNodeID *uuid.UUID
			if ap.AccessNodeID != nil {
				if mapped, ok := nodeIDMap[*ap.AccessNodeID]; ok {
					newAccessNodeID = &mapped
				}
			}
			var newStationID *uuid.UUID
			if ap.StationID != nil {
				if mapped, ok := stationIDMap[*ap.StationID]; ok {
					newStationID = &mapped
				}
			}
			if newAccessNodeID == nil && newStationID == nil {
				continue
			}
			if _, err := s.repo.InsertBindingAccessPoint(txCtx, domain.BindingAccessPoint{
				ID:                   uuid.New(),
				BindingID:            newBindingID,
				SubMapID:             newSubMapID,
				AccessNodeID:         newAccessNodeID,
				StationID:            newStationID,
				Operation:            ap.Operation,
				ApproachDir:          ap.ApproachDir,
				DeviceClass:          ap.DeviceClass,
				RequiredCapabilities: ap.RequiredCapabilities,
				Priority:             ap.Priority,
				IsEnabled:            ap.IsEnabled,
			}); err != nil {
				return err
			}
		}

		created = newMV
		return nil
	})
	return created, err
}

type MapSnapshot struct {
	Site          domain.Site                 `json:"site"`
	Version       domain.MapVersion           `json:"version"`
	Areas         []domain.OperationalArea    `json:"areas"`
	SubMaps       []domain.SubMap             `json:"sub_maps"`
	Nodes         []domain.Node               `json:"nodes"`
	Edges         []domain.Edge               `json:"edges"`
	Stations      []domain.Station            `json:"stations"`
	TopologyLinks []domain.TopologyLink       `json:"topology_links"`
	TrafficZones  []domain.TrafficZone        `json:"traffic_zones"`
	Bindings      []domain.LocationBinding    `json:"bindings"`
	AccessPoints  []domain.BindingAccessPoint `json:"access_points"`
}

func (s *Service) GetVersionSnapshot(ctx context.Context, versionID uuid.UUID) (MapSnapshot, error) {
	mv, err := s.repo.GetMapVersionByID(ctx, versionID)
	if err != nil {
		return MapSnapshot{}, err
	}
	site, err := s.repo.GetSiteByID(ctx, mv.SiteID)
	if err != nil {
		return MapSnapshot{}, err
	}
	areas, err := s.repo.ListOperationalAreas(ctx, mv.SiteID)
	if err != nil {
		return MapSnapshot{}, err
	}
	subMaps, err := s.repo.ListSubMapsByVersion(ctx, versionID)
	if err != nil {
		return MapSnapshot{}, err
	}
	nodes, err := s.repo.ListNodesByVersion(ctx, versionID)
	if err != nil {
		return MapSnapshot{}, err
	}
	edges, err := s.repo.ListEdgesByVersion(ctx, versionID)
	if err != nil {
		return MapSnapshot{}, err
	}
	stations, err := s.repo.ListStationsByVersion(ctx, versionID)
	if err != nil {
		return MapSnapshot{}, err
	}
	links, err := s.repo.ListTopologyLinksByVersion(ctx, versionID)
	if err != nil {
		return MapSnapshot{}, err
	}
	zones, err := s.repo.ListTrafficZonesByVersion(ctx, versionID)
	if err != nil {
		return MapSnapshot{}, err
	}
	bindings, err := s.repo.ListLocationBindingsByVersion(ctx, versionID)
	if err != nil {
		return MapSnapshot{}, err
	}
	aps, err := s.repo.ListBindingAccessPointsByVersion(ctx, versionID)
	if err != nil {
		return MapSnapshot{}, err
	}
	return MapSnapshot{
		Site:          site,
		Version:       mv,
		Areas:         areas,
		SubMaps:       subMaps,
		Nodes:         nodes,
		Edges:         edges,
		Stations:      stations,
		TopologyLinks: links,
		TrafficZones:  zones,
		Bindings:      bindings,
		AccessPoints:  aps,
	}, nil
}

type ValidationReport struct {
	Ready    bool           `json:"ready"`
	Errors   []string       `json:"errors"`
	Warnings []string       `json:"warnings"`
	Summary  map[string]int `json:"summary"`
}

func (s *Service) ValidateMapVersion(ctx context.Context, versionID uuid.UUID) (ValidationReport, error) {
	snap, err := s.GetVersionSnapshot(ctx, versionID)
	if err != nil {
		return ValidationReport{}, err
	}
	report := ValidationReport{
		Ready:    true,
		Errors:   []string{},
		Warnings: []string{},
		Summary: map[string]int{
			"sub_maps":      len(snap.SubMaps),
			"nodes":         len(snap.Nodes),
			"edges":         len(snap.Edges),
			"stations":      len(snap.Stations),
			"traffic_zones": len(snap.TrafficZones),
			"bindings":      len(snap.Bindings),
			"links":         len(snap.TopologyLinks),
			"storage":       0,
			"buffer":        0,
			"handoff":       0,
			"floor":         0,
			"unpaired":      0,
		},
	}

	if len(snap.SubMaps) == 0 {
		report.Errors = append(report.Errors, "Chưa có lớp/tầng bản đồ (sub_maps) nào.")
	}
	if len(snap.Bindings) == 0 {
		report.Errors = append(report.Errors, "Chưa có ô vị trí (location_bindings) nào.")
	}

	subMapByID := make(map[uuid.UUID]domain.SubMap, len(snap.SubMaps))
	for _, sm := range snap.SubMaps {
		subMapByID[sm.ID] = sm
	}
	areaByID := make(map[uuid.UUID]domain.OperationalArea, len(snap.Areas))
	for _, a := range snap.Areas {
		areaByID[a.ID] = a
	}

	// 1. Node coordinate collision check & lookup indices
	type coordKey struct {
		subMapID uuid.UUID
		x, y, z  int
	}
	nodeByID := make(map[uuid.UUID]domain.Node, len(snap.Nodes))
	nodeCodesGlobal := make(map[string]bool, len(snap.Nodes))
	nodeCodesBySubMap := make(map[uuid.UUID]map[string]bool, len(snap.SubMaps))
	seenCoord := make(map[coordKey]string, len(snap.Nodes))
	for _, n := range snap.Nodes {
		nodeByID[n.ID] = n
		nodeCodesGlobal[n.Code] = true
		if nodeCodesBySubMap[n.SubMapID] == nil {
			nodeCodesBySubMap[n.SubMapID] = make(map[string]bool)
		}
		nodeCodesBySubMap[n.SubMapID][n.Code] = true

		ck := coordKey{subMapID: n.SubMapID, x: n.X, y: n.Y, z: n.Z}
		if prevCode, dup := seenCoord[ck]; dup {
			smCode := subMapByID[n.SubMapID].Code
			report.Errors = append(report.Errors, fmt.Sprintf("Trùng tọa độ (%d,%d,%d) trên tầng %s giữa node %s và %s.", n.X, n.Y, n.Z, smCode, prevCode, n.Code))
		} else {
			seenCoord[ck] = n.Code
		}
	}

	// 2. Station & TopologyLink integrity checks
	stationByID := make(map[uuid.UUID]domain.Station, len(snap.Stations))
	directStorageNodes := make(map[uuid.UUID]bool)
	for _, st := range snap.Stations {
		stationByID[st.ID] = st
		area, areaOK := areaByID[st.AreaID]
		if !areaOK {
			report.Errors = append(report.Errors, fmt.Sprintf("Trạm %s tham chiếu area_id không thuộc site.", st.Code))
		} else if area.AreaType == domain.AreaTypeDirectStorage && st.NodeID != nil {
			directStorageNodes[*st.NodeID] = true
		}
	}
	for _, l := range snap.TopologyLinks {
		if l.FromStationID == l.ToStationID {
			report.Errors = append(report.Errors, fmt.Sprintf("Topology link %s tự nối vào chính nó.", l.ID.String()))
			continue
		}
		if _, ok := stationByID[l.FromStationID]; !ok {
			report.Errors = append(report.Errors, fmt.Sprintf("Topology link %s tham chiếu from_station_id không tồn tại.", l.ID.String()))
		}
		if _, ok := stationByID[l.ToStationID]; !ok {
			report.Errors = append(report.Errors, fmt.Sprintf("Topology link %s tham chiếu to_station_id không tồn tại.", l.ID.String()))
		}
	}

	// 3. TrafficZone node_codes & sub_map integrity checks
	for _, tz := range snap.TrafficZones {
		if tz.SubMapID != nil {
			if _, ok := subMapByID[*tz.SubMapID]; !ok {
				report.Errors = append(report.Errors, fmt.Sprintf("TrafficZone %s tham chiếu sub_map_id không thuộc map version.", tz.Code))
				continue
			}
		}
		for _, nc := range tz.NodeCodes {
			if tz.SubMapID != nil {
				if !nodeCodesBySubMap[*tz.SubMapID][nc] {
					report.Errors = append(report.Errors, fmt.Sprintf("TrafficZone %s tham chiếu node %s không tồn tại trên sub_map được gán.", tz.Code, nc))
				}
			} else if !nodeCodesGlobal[nc] {
				report.Errors = append(report.Errors, fmt.Sprintf("TrafficZone %s tham chiếu node %s không tồn tại trong map version.", tz.Code, nc))
			}
		}
	}

	// 4. Binding, access point & double-deep lane checks
	apByBinding := make(map[uuid.UUID][]domain.BindingAccessPoint, len(snap.AccessPoints))
	for _, ap := range snap.AccessPoints {
		apByBinding[ap.BindingID] = append(apByBinding[ap.BindingID], ap)
	}

	type laneDepthKey struct {
		areaID uuid.UUID
		lane   string
		depth  int16
	}
	seenLaneDepth := make(map[laneDepthKey]string)
	laneDepths := make(map[string]map[int16]bool)

	for _, b := range snap.Bindings {
		switch b.LocationType {
		case domain.LocationTypeStorage:
			report.Summary["storage"]++
		case domain.LocationTypeBuffer:
			report.Summary["buffer"]++
		case domain.LocationTypeHandoff:
			report.Summary["handoff"]++
		case domain.LocationTypeFloor:
			report.Summary["floor"]++
		}
		if b.ExternalLocationID == nil {
			report.Summary["unpaired"]++
		}

		area, areaOK := areaByID[b.AreaID]
		if !areaOK {
			report.Errors = append(report.Errors, fmt.Sprintf("Ô %s tham chiếu area_id không thuộc site.", b.LocationCode))
		}

		aps := apByBinding[b.ID]
		if len(aps) == 0 {
			report.Errors = append(report.Errors, fmt.Sprintf("Ô %s chưa có điểm tiếp cận (binding_access_points).", b.LocationCode))
		}
		if areaOK && area.AreaType == domain.AreaTypeDirectStorage {
			for _, ap := range aps {
				if ap.AccessNodeID != nil {
					directStorageNodes[*ap.AccessNodeID] = true
				}
			}
			// For DIRECT_STORAGE storage slots, require side & level (level may come from device_address or sub_map.floor_no)
			if b.LocationType == domain.LocationTypeStorage {
				var side string
				var hasLevel bool
				if len(b.DeviceAddress) > 0 {
					var addr map[string]any
					if json.Unmarshal(b.DeviceAddress, &addr) == nil {
						if sVal, ok := addr["side"].(string); ok {
							side = strings.TrimSpace(sVal)
						}
						if _, ok := addr["level"].(float64); ok {
							hasLevel = true
						}
					}
				}
				if !hasLevel {
					for _, ap := range aps {
						if ap.SubMapID != nil {
							if sm, ok := subMapByID[*ap.SubMapID]; ok && sm.FloorNo > 0 {
								hasLevel = true
								break
							}
						}
					}
				}
				if side == "" {
					report.Warnings = append(report.Warnings, fmt.Sprintf("Ô tháp %s chưa khai báo bên kệ (side) trong device_address.", b.LocationCode))
				}
				if !hasLevel {
					report.Errors = append(report.Errors, fmt.Sprintf("Ô tháp %s chưa xác định được tầng (level).", b.LocationCode))
				}
			}
		}

		if b.LaneCode != nil && strings.TrimSpace(*b.LaneCode) != "" {
			lane := strings.TrimSpace(*b.LaneCode)
			ldk := laneDepthKey{areaID: b.AreaID, lane: lane, depth: b.DepthIndex}
			if prev, dup := seenLaneDepth[ldk]; dup {
				report.Errors = append(report.Errors, fmt.Sprintf("Trùng vị trí làn (%s, depth=%d) giữa %s và %s.", lane, b.DepthIndex, prev, b.LocationCode))
			} else {
				seenLaneDepth[ldk] = b.LocationCode
			}
			laneMapKey := b.AreaID.String() + "|" + lane
			if laneDepths[laneMapKey] == nil {
				laneDepths[laneMapKey] = make(map[int16]bool)
			}
			laneDepths[laneMapKey][b.DepthIndex] = true
		}
	}

	for laneMapKey, depths := range laneDepths {
		for d := range depths {
			if d > 1 && !depths[1] {
				parts := strings.SplitN(laneMapKey, "|", 2)
				report.Errors = append(report.Errors, fmt.Sprintf("Làn %s có ô sâu depth=%d nhưng thiếu ô ngoài depth=1.", parts[1], d))
				break
			}
		}
	}

	// 5. Graph connectivity & dead-end warnings (for graph-based sub_maps that have edges)
	inDeg := make(map[uuid.UUID]int, len(snap.Nodes))
	outDeg := make(map[uuid.UUID]int, len(snap.Nodes))
	adj := make(map[uuid.UUID][]uuid.UUID, len(snap.Nodes))
	subMapHasEdges := make(map[uuid.UUID]bool, len(snap.SubMaps))
	for _, e := range snap.Edges {
		if !e.IsEnabled {
			continue
		}
		subMapHasEdges[e.SubMapID] = true
		outDeg[e.FromNodeID]++
		inDeg[e.ToNodeID]++
		adj[e.FromNodeID] = append(adj[e.FromNodeID], e.ToNodeID)
	}
	for _, l := range snap.TopologyLinks {
		if !l.IsEnabled {
			continue
		}
		fromSt, ok1 := stationByID[l.FromStationID]
		toSt, ok2 := stationByID[l.ToStationID]
		if ok1 && ok2 && fromSt.NodeID != nil && toSt.NodeID != nil {
			adj[*fromSt.NodeID] = append(adj[*fromSt.NodeID], *toSt.NodeID)
			outDeg[*fromSt.NodeID]++
			inDeg[*toSt.NodeID]++
			if l.Bidirectional {
				adj[*toSt.NodeID] = append(adj[*toSt.NodeID], *fromSt.NodeID)
				outDeg[*toSt.NodeID]++
				inDeg[*fromSt.NodeID]++
			}
		}
	}

	isolatedCount := 0
	deadEndCount := 0
	for _, n := range snap.Nodes {
		if !n.IsEnabled || !subMapHasEdges[n.SubMapID] {
			continue
		}
		sm := subMapByID[n.SubMapID]
		if directStorageNodes[n.ID] || (sm.AreaID != nil && areaByID[*sm.AreaID].AreaType == domain.AreaTypeDirectStorage) {
			continue
		}
		if inDeg[n.ID] == 0 && outDeg[n.ID] == 0 {
			isolatedCount++
		} else if inDeg[n.ID] > 0 && outDeg[n.ID] == 0 && n.PointType != "STORAGE" && n.PointType != "PARK" && n.PointType != "CHARGE" {
			deadEndCount++
		}
	}
	if isolatedCount > 0 {
		report.Warnings = append(report.Warnings, fmt.Sprintf("Có %d node cô lập (không có cạnh kết nối) trên các tầng đồ thị.", isolatedCount))
	}
	if deadEndCount > 0 {
		report.Warnings = append(report.Warnings, fmt.Sprintf("Có %d node đường cụt (chỉ có đường vào, không có đường ra).", deadEndCount))
	}

	if report.Summary["unpaired"] > 0 {
		report.Warnings = append(report.Warnings, fmt.Sprintf("Có %d ô chưa ghép ID từ WMS (chạy độc lập WCS/SIM bình thường).", report.Summary["unpaired"]))
	}

	report.Ready = len(report.Errors) == 0
	return report, nil
}

func (s *Service) PublishMapVersion(ctx context.Context, siteID, versionID uuid.UUID) (domain.MapVersion, ValidationReport, error) {
	report, err := s.ValidateMapVersion(ctx, versionID)
	if err != nil {
		return domain.MapVersion{}, ValidationReport{}, err
	}
	if !report.Ready {
		return domain.MapVersion{}, report, fmt.Errorf("%w: map version validation failed", domain.ErrInvalidInput)
	}

	var published domain.MapVersion
	err = s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		mv, err := s.repo.GetMapVersionByID(txCtx, versionID)
		if err != nil {
			return err
		}
		if mv.SiteID != siteID {
			return fmt.Errorf("%w: map version does not belong to site", domain.ErrInvalidInput)
		}
		if err := s.repo.RetirePublishedMapVersions(txCtx, siteID); err != nil {
			return err
		}
		p, err := s.repo.MarkMapVersionPublished(txCtx, siteID, versionID)
		if err != nil {
			return err
		}
		published = p
		return nil
	})
	return published, report, err
}

// -----------------------------------------------------------------------------
// SUB MAPS & ATOMIC FLOOR LAYOUT SAVE
// -----------------------------------------------------------------------------

type UpsertSubMapInput struct {
	AreaID           *uuid.UUID              `json:"area_id,omitempty"`
	Code             string                  `json:"code" binding:"required"`
	FloorNo          int                     `json:"floor_no"`
	CoordinateSystem domain.CoordinateSystem `json:"coordinate_system"`
	WidthMM          int                     `json:"width_mm"`
	HeightMM         int                     `json:"height_mm"`
	OriginXMM        int                     `json:"origin_x_mm"`
	OriginYMM        int                     `json:"origin_y_mm"`
	BackgroundURL    *string                 `json:"background_url,omitempty"`
	Attributes       json.RawMessage         `json:"attributes,omitempty" swaggertype:"object"`
}

func (s *Service) UpsertSubMap(ctx context.Context, versionID uuid.UUID, in UpsertSubMapInput) (domain.SubMap, error) {
	mv, err := s.repo.GetMapVersionByID(ctx, versionID)
	if err != nil {
		return domain.SubMap{}, err
	}
	if mv.Status != domain.MapVersionDraft {
		return domain.SubMap{}, fmt.Errorf("%w: only DRAFT map version can be modified", domain.ErrConflict)
	}
	coord := in.CoordinateSystem
	if coord == "" {
		coord = domain.CoordGridMM
	}
	floorNo := in.FloorNo
	if floorNo <= 0 {
		floorNo = 1
	}
	return s.repo.UpsertSubMap(ctx, domain.SubMap{
		ID:               uuid.New(),
		SiteID:           mv.SiteID,
		AreaID:           in.AreaID,
		MapVersionID:     versionID,
		Code:             strings.TrimSpace(in.Code),
		FloorNo:          floorNo,
		CoordinateSystem: coord,
		WidthMM:          in.WidthMM,
		HeightMM:         in.HeightMM,
		OriginXMM:        in.OriginXMM,
		OriginYMM:        in.OriginYMM,
		BackgroundURL:    in.BackgroundURL,
		Attributes:       in.Attributes,
		IsActive:         true,
	})
}

func (s *Service) DeleteSubMap(ctx context.Context, subMapID uuid.UUID) error {
	sm, err := s.repo.GetSubMapByID(ctx, subMapID)
	if err != nil {
		return err
	}
	mv, err := s.repo.GetMapVersionByID(ctx, sm.MapVersionID)
	if err != nil {
		return err
	}
	if mv.Status != domain.MapVersionDraft {
		return fmt.Errorf("%w: only DRAFT map version can be modified", domain.ErrConflict)
	}
	return s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		if err := s.repo.DeleteLocationBindingsBySubMap(txCtx, subMapID); err != nil {
			return err
		}
		if err := s.repo.DeleteStationsBySubMap(txCtx, subMapID); err != nil {
			return err
		}
		return s.repo.DeleteSubMap(txCtx, subMapID)
	})
}

type LayoutNodeInput struct {
	Code                 string          `json:"code" binding:"required"`
	X                    int             `json:"x"`
	Y                    int             `json:"y"`
	Z                    int             `json:"z"`
	HeadingDeg           int16           `json:"heading_deg"`
	PointType            string          `json:"point_type" binding:"required"`
	RequiredCapabilities []string        `json:"required_capabilities,omitempty"`
	Attributes           json.RawMessage `json:"attributes,omitempty" swaggertype:"object"`
	IsEnabled            *bool           `json:"is_enabled,omitempty"`
}

type LayoutEdgeInput struct {
	FromNodeCode         string          `json:"from_node_code" binding:"required"`
	ToNodeCode           string          `json:"to_node_code" binding:"required"`
	EdgeType             string          `json:"edge_type"`
	DistanceMM           int             `json:"distance_mm"`
	CostWeight           int             `json:"cost_weight"`
	MaxVelocityMMS       *int            `json:"max_velocity_mms,omitempty"`
	LimitWeightKG        *float64        `json:"limit_weight_kg,omitempty"`
	RequiredCapabilities []string        `json:"required_capabilities,omitempty"`
	ControlPoints        json.RawMessage `json:"control_points,omitempty" swaggertype:"object"`
	Attributes           json.RawMessage `json:"attributes,omitempty" swaggertype:"object"`
	IsEnabled            *bool           `json:"is_enabled,omitempty"`
}

type LayoutStationInput struct {
	Code        string          `json:"code" binding:"required"`
	AreaID      *uuid.UUID      `json:"area_id,omitempty"`
	NodeCode    string          `json:"node_code,omitempty"`
	StationType string          `json:"station_type" binding:"required"`
	CarryMode   string          `json:"carry_mode"`
	Capacity    int             `json:"capacity"`
	Attributes  json.RawMessage `json:"attributes,omitempty" swaggertype:"object"`
	Status      string          `json:"status,omitempty"`
}

type LayoutAccessPointInput struct {
	AccessNodeCode       string   `json:"access_node_code,omitempty"`
	StationCode          string   `json:"station_code,omitempty"`
	Operation            string   `json:"operation,omitempty"`
	ApproachDir          int16    `json:"approach_dir,omitempty"`
	DeviceClass          *string  `json:"device_class,omitempty"`
	RequiredCapabilities []string `json:"required_capabilities,omitempty"`
	Priority             int16    `json:"priority,omitempty"`
	IsEnabled            *bool    `json:"is_enabled,omitempty"`
}

type LayoutBindingInput struct {
	LocationCode    string                   `json:"location_code" binding:"required"`
	AreaID          *uuid.UUID               `json:"area_id,omitempty"`
	LocationType    domain.LocationType      `json:"location_type" binding:"required"`
	BindingType     domain.BindingType       `json:"binding_type" binding:"required"`
	PhysicalSlotRef string                   `json:"physical_slot_ref" binding:"required"`
	AccessNodeCode  string                   `json:"access_node_code,omitempty"`
	StationCode     string                   `json:"station_code,omitempty"`
	AccessPoints    []LayoutAccessPointInput `json:"access_points,omitempty"`
	LaneCode        *string                  `json:"lane_code,omitempty"`
	DepthIndex      int16                    `json:"depth_index"`
	DeviceAddress   json.RawMessage          `json:"device_address,omitempty" swaggertype:"object"`
	MaxWeightKG     *float64                 `json:"max_weight_kg,omitempty"`
	IsEnabled       *bool                    `json:"is_enabled,omitempty"`
}

type SaveSubMapLayoutInput struct {
	Nodes    []LayoutNodeInput    `json:"nodes"`
	Edges    []LayoutEdgeInput    `json:"edges"`
	Stations []LayoutStationInput `json:"stations"`
	Bindings []LayoutBindingInput `json:"bindings"`
}

func (s *Service) SaveSubMapLayout(ctx context.Context, subMapID uuid.UUID, in SaveSubMapLayoutInput) error {
	sm, err := s.repo.GetSubMapByID(ctx, subMapID)
	if err != nil {
		return err
	}
	mv, err := s.repo.GetMapVersionByID(ctx, sm.MapVersionID)
	if err != nil {
		return err
	}
	if mv.Status != domain.MapVersionDraft {
		return fmt.Errorf("%w: only DRAFT map version can be modified", domain.ErrConflict)
	}

	return s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		// Load site areas so stations & bindings on a multi-area floor keep their own AreaID
		// (explicit area_id validated against site -> device_address.tower match -> existing record AreaID -> sm.AreaID).
		// On a unified multi-area sub_map (sm.AreaID == nil), never silently guess siteAreas[0].
		siteAreas, err := s.repo.ListOperationalAreas(txCtx, sm.SiteID)
		if err != nil {
			return err
		}
		validAreaIDs := make(map[uuid.UUID]bool, len(siteAreas))
		areaByCodeOrTower := make(map[string]uuid.UUID, len(siteAreas)*2)
		var subMapAreaID uuid.UUID
		if sm.AreaID != nil {
			subMapAreaID = *sm.AreaID
		}
		for _, a := range siteAreas {
			validAreaIDs[a.ID] = true
			areaByCodeOrTower[strings.ToUpper(strings.TrimSpace(a.Code))] = a.ID
			if strings.HasPrefix(strings.ToUpper(a.Code), "TOWER-") {
				areaByCodeOrTower[strings.TrimPrefix(strings.ToUpper(a.Code), "TOWER-")] = a.ID
			}
			if len(a.Attributes) > 0 {
				var attr map[string]any
				if json.Unmarshal(a.Attributes, &attr) == nil {
					if tc, ok := attr["tower_code"].(string); ok && strings.TrimSpace(tc) != "" {
						areaByCodeOrTower[strings.ToUpper(strings.TrimSpace(tc))] = a.ID
					}
				}
			}
		}
		resolveAreaID := func(explicit *uuid.UUID, rawMeta json.RawMessage, existing *uuid.UUID) (uuid.UUID, error) {
			if explicit != nil && *explicit != uuid.Nil {
				if !validAreaIDs[*explicit] {
					return uuid.Nil, fmt.Errorf("%w: area_id %s does not belong to site", domain.ErrInvalidInput, explicit.String())
				}
				return *explicit, nil
			}
			if len(rawMeta) > 0 {
				var m map[string]any
				if json.Unmarshal(rawMeta, &m) == nil {
					if tc, ok := m["tower"].(string); ok && strings.TrimSpace(tc) != "" {
						if aid, found := areaByCodeOrTower[strings.ToUpper(strings.TrimSpace(tc))]; found {
							return aid, nil
						}
					}
				}
			}
			if existing != nil && *existing != uuid.Nil && validAreaIDs[*existing] {
				return *existing, nil
			}
			if subMapAreaID != uuid.Nil && validAreaIDs[subMapAreaID] {
				return subMapAreaID, nil
			}
			return uuid.Nil, fmt.Errorf("%w: area_id is required for station/binding on multi-area sub_map %s", domain.ErrInvalidInput, sm.Code)
		}

		// Load existing floor records so untouched nodes, stations (and their topology_links),
		// and location_bindings (and their WMS catalog_id/external_location_id pairing) keep their UUIDs.
		allNodes, err := s.repo.ListNodesByVersion(txCtx, sm.MapVersionID)
		if err != nil {
			return err
		}
		existingNodesByCode := make(map[string]domain.Node)
		for _, n := range allNodes {
			if n.SubMapID == subMapID {
				existingNodesByCode[n.Code] = n
			}
		}

		allStations, err := s.repo.ListStationsByVersion(txCtx, sm.MapVersionID)
		if err != nil {
			return err
		}
		existingStationsByCode := make(map[string]domain.Station)
		for _, st := range allStations {
			if st.SubMapID != nil && *st.SubMapID == subMapID {
				existingStationsByCode[st.Code] = st
			}
		}

		allAPs, err := s.repo.ListBindingAccessPointsByVersion(txCtx, sm.MapVersionID)
		if err != nil {
			return err
		}
		bindingSubMapCounts := make(map[uuid.UUID]int)
		bindingOnThisSubMap := make(map[uuid.UUID]bool)
		for _, ap := range allAPs {
			bindingSubMapCounts[ap.BindingID]++
			if ap.SubMapID != nil && *ap.SubMapID == subMapID {
				bindingOnThisSubMap[ap.BindingID] = true
			}
		}

		allBindings, err := s.repo.ListLocationBindingsByVersion(txCtx, sm.MapVersionID)
		if err != nil {
			return err
		}
		existingSubMapBindingsByCode := make(map[string]domain.LocationBinding)
		for _, b := range allBindings {
			if bindingOnThisSubMap[b.ID] {
				existingSubMapBindingsByCode[b.LocationCode] = b
			}
		}

		// 1. Upsert nodes (preserves existing node UUIDs via ON CONFLICT (sub_map_id, code))
		incomingNodeCodes := make(map[string]bool, len(in.Nodes))
		nodeByCode := make(map[string]domain.Node, len(in.Nodes))
		for _, n := range in.Nodes {
			code := strings.TrimSpace(n.Code)
			enabled := true
			if n.IsEnabled != nil {
				enabled = *n.IsEnabled
			}
			saved, err := s.repo.UpsertNode(txCtx, domain.Node{
				ID:                   uuid.New(),
				SubMapID:             subMapID,
				Code:                 code,
				X:                    n.X,
				Y:                    n.Y,
				Z:                    n.Z,
				HeadingDeg:           n.HeadingDeg,
				PointType:            n.PointType,
				RequiredCapabilities: n.RequiredCapabilities,
				Attributes:           n.Attributes,
				IsEnabled:            enabled,
			})
			if err != nil {
				return err
			}
			incomingNodeCodes[saved.Code] = true
			nodeByCode[saved.Code] = saved
		}

		// 2. Replace edges on this sub_map (no external FK references edges.id)
		if err := s.repo.DeleteEdgesBySubMap(txCtx, subMapID); err != nil {
			return err
		}
		for _, e := range in.Edges {
			fromN, ok1 := nodeByCode[e.FromNodeCode]
			toN, ok2 := nodeByCode[e.ToNodeCode]
			if !ok1 || !ok2 {
				return fmt.Errorf("%w: edge references unknown node (%s -> %s)", domain.ErrInvalidInput, e.FromNodeCode, e.ToNodeCode)
			}
			edgeType := e.EdgeType
			if edgeType == "" {
				edgeType = "LINE"
			}
			dist := e.DistanceMM
			if dist <= 0 {
				dx := float64(toN.X - fromN.X)
				dy := float64(toN.Y - fromN.Y)
				dist = int(math.Round(math.Hypot(dx, dy)))
				if dist <= 0 {
					dist = 1000
				}
			}
			cost := e.CostWeight
			if cost <= 0 {
				cost = 100
			}
			edgeEnabled := true
			if e.IsEnabled != nil {
				edgeEnabled = *e.IsEnabled
			}
			if _, err := s.repo.UpsertEdge(txCtx, domain.Edge{
				ID:                   uuid.New(),
				SubMapID:             subMapID,
				FromNodeID:           fromN.ID,
				ToNodeID:             toN.ID,
				EdgeType:             edgeType,
				DistanceMM:           dist,
				CostWeight:           cost,
				MaxVelocityMMS:       e.MaxVelocityMMS,
				LimitWeightKG:        e.LimitWeightKG,
				RequiredCapabilities: e.RequiredCapabilities,
				ControlPoints:        e.ControlPoints,
				Attributes:           e.Attributes,
				IsEnabled:            edgeEnabled,
			}); err != nil {
				return err
			}
		}

		// 3. Upsert stations (preserves existing station UUIDs so topology_links stay intact!)
		incomingStationCodes := make(map[string]bool, len(in.Stations))
		stationByCode := make(map[string]domain.Station, len(in.Stations))
		for _, st := range in.Stations {
			code := strings.TrimSpace(st.Code)
			var nodeIDPtr *uuid.UUID
			if st.NodeCode != "" {
				if n, ok := nodeByCode[st.NodeCode]; ok {
					id := n.ID
					nodeIDPtr = &id
				}
			}
			carry := st.CarryMode
			if carry == "" {
				carry = "CARRY_LOAD"
			}
			capVal := st.Capacity
			if capVal <= 0 {
				capVal = 1
			}
			status := strings.TrimSpace(st.Status)
			if status == "" {
				status = "ACTIVE"
			}
			var existingStArea *uuid.UUID
			if prevSt, ok := existingStationsByCode[code]; ok {
				aid := prevSt.AreaID
				existingStArea = &aid
			}
			stAreaID, err := resolveAreaID(st.AreaID, st.Attributes, existingStArea)
			if err != nil {
				return err
			}
			smID := subMapID
			saved, err := s.repo.UpsertStation(txCtx, domain.Station{
				ID:           uuid.New(),
				SiteID:       sm.SiteID,
				AreaID:       stAreaID,
				MapVersionID: sm.MapVersionID,
				SubMapID:     &smID,
				NodeID:       nodeIDPtr,
				Code:         code,
				StationType:  st.StationType,
				CarryMode:    carry,
				Capacity:     capVal,
				Attributes:   st.Attributes,
				Status:       status,
			})
			if err != nil {
				return err
			}
			incomingStationCodes[saved.Code] = true
			stationByCode[saved.Code] = saved
		}

		// 4. Replace binding access points on this sub_map, then remove stale bindings exclusive to this sub_map
		if err := s.repo.DeleteBindingAccessPointsBySubMap(txCtx, subMapID); err != nil {
			return err
		}

		incomingBindingCodes := make(map[string]bool, len(in.Bindings))
		incomingBindingPhys := make(map[string]bool, len(in.Bindings))
		for _, b := range in.Bindings {
			incomingBindingCodes[strings.TrimSpace(b.LocationCode)] = true
			if p := strings.TrimSpace(b.PhysicalSlotRef); p != "" {
				incomingBindingPhys[p] = true
			}
		}
		for code, oldB := range existingSubMapBindingsByCode {
			stillPresent := incomingBindingCodes[code] || (oldB.PhysicalSlotRef != "" && incomingBindingPhys[oldB.PhysicalSlotRef])
			if !stillPresent && bindingSubMapCounts[oldB.ID] <= 1 {
				if err := s.repo.DeleteLocationBindingByID(txCtx, oldB.ID); err != nil {
					return err
				}
			}
		}

		// 5. Upsert location_bindings (preserves existing binding UUID + WMS catalog_id/external_location_id!)
		for _, b := range in.Bindings {
			depth := b.DepthIndex
			if depth <= 0 {
				depth = 1
			}
			bindingEnabled := true
			if b.IsEnabled != nil {
				bindingEnabled = *b.IsEnabled
			}
			var existingBArea *uuid.UUID
			if prevB, ok := existingSubMapBindingsByCode[strings.TrimSpace(b.LocationCode)]; ok {
				aid := prevB.AreaID
				existingBArea = &aid
			}
			bAreaID, err := resolveAreaID(b.AreaID, b.DeviceAddress, existingBArea)
			if err != nil {
				return err
			}
			savedB, err := s.repo.UpsertLocationBinding(txCtx, domain.LocationBinding{
				ID:              uuid.New(),
				SiteID:          sm.SiteID,
				MapVersionID:    sm.MapVersionID,
				LocationCode:    strings.TrimSpace(b.LocationCode),
				LocationType:    b.LocationType,
				BindingType:     b.BindingType,
				PhysicalSlotRef: strings.TrimSpace(b.PhysicalSlotRef),
				AreaID:          bAreaID,
				LaneCode:        b.LaneCode,
				DepthIndex:      depth,
				DeviceAddress:   b.DeviceAddress,
				MaxWeightKG:     b.MaxWeightKG,
				IsEnabled:       bindingEnabled,
			})
			if err != nil {
				return err
			}

			apInputs := b.AccessPoints
			if len(apInputs) == 0 {
				apInputs = []LayoutAccessPointInput{{
					AccessNodeCode: b.AccessNodeCode,
					StationCode:    b.StationCode,
					Operation:      "BOTH",
					Priority:       1,
				}}
			}

			smID := subMapID
			for idx, apIn := range apInputs {
				var accessNodeID *uuid.UUID
				if apIn.AccessNodeCode != "" {
					if n, ok := nodeByCode[apIn.AccessNodeCode]; ok {
						id := n.ID
						accessNodeID = &id
					}
				}
				var stationID *uuid.UUID
				if apIn.StationCode != "" {
					if st, ok := stationByCode[apIn.StationCode]; ok {
						id := st.ID
						stationID = &id
					}
				}
				if accessNodeID == nil && stationID == nil {
					return fmt.Errorf("%w: binding %s requires access_node_code or station_code", domain.ErrInvalidInput, b.LocationCode)
				}
				op := strings.TrimSpace(apIn.Operation)
				if op == "" {
					op = "BOTH"
				}
				prio := apIn.Priority
				if prio <= 0 {
					prio = int16(idx + 1)
				}
				apEnabled := true
				if apIn.IsEnabled != nil {
					apEnabled = *apIn.IsEnabled
				}
				if _, err := s.repo.InsertBindingAccessPoint(txCtx, domain.BindingAccessPoint{
					ID:                   uuid.New(),
					BindingID:            savedB.ID,
					SubMapID:             &smID,
					AccessNodeID:         accessNodeID,
					StationID:            stationID,
					Operation:            op,
					ApproachDir:          apIn.ApproachDir,
					DeviceClass:          apIn.DeviceClass,
					RequiredCapabilities: apIn.RequiredCapabilities,
					Priority:             prio,
					IsEnabled:            apEnabled,
				}); err != nil {
					return err
				}
			}
		}

		// 6. Delete only removed stations and removed nodes on this sub_map
		for code, oldSt := range existingStationsByCode {
			if !incomingStationCodes[code] {
				if err := s.repo.DeleteStationByID(txCtx, oldSt.ID); err != nil {
					return err
				}
			}
		}
		for code, oldN := range existingNodesByCode {
			if !incomingNodeCodes[code] {
				if err := s.repo.DeleteNodeByID(txCtx, oldN.ID); err != nil {
					return err
				}
			}
		}

		return nil
	})
}

// -----------------------------------------------------------------------------
// TOPOLOGY LINKS
// -----------------------------------------------------------------------------

type UpsertTopologyLinkInput struct {
	FromStationID uuid.UUID `json:"from_station_id" binding:"required"`
	ToStationID   uuid.UUID `json:"to_station_id" binding:"required"`
	LinkType      string    `json:"link_type" binding:"required"`
	TravelCostMS  int       `json:"travel_cost_ms"`
	Bidirectional *bool     `json:"bidirectional,omitempty"`
}

func (s *Service) UpsertTopologyLink(ctx context.Context, versionID uuid.UUID, in UpsertTopologyLinkInput) (domain.TopologyLink, error) {
	mv, err := s.repo.GetMapVersionByID(ctx, versionID)
	if err != nil {
		return domain.TopologyLink{}, err
	}
	if mv.Status != domain.MapVersionDraft {
		return domain.TopologyLink{}, fmt.Errorf("%w: only DRAFT map version can be modified", domain.ErrConflict)
	}
	if in.FromStationID == in.ToStationID {
		return domain.TopologyLink{}, fmt.Errorf("%w: from_station_id and to_station_id must differ", domain.ErrInvalidInput)
	}
	stations, err := s.repo.ListStationsByVersion(ctx, versionID)
	if err != nil {
		return domain.TopologyLink{}, err
	}
	validStations := make(map[uuid.UUID]bool, len(stations))
	for _, st := range stations {
		validStations[st.ID] = true
	}
	if !validStations[in.FromStationID] || !validStations[in.ToStationID] {
		return domain.TopologyLink{}, fmt.Errorf("%w: both stations must belong to map version %s", domain.ErrInvalidInput, versionID)
	}
	bi := true
	if in.Bidirectional != nil {
		bi = *in.Bidirectional
	}
	cost := in.TravelCostMS
	if cost <= 0 {
		cost = 5000
	}
	return s.repo.UpsertTopologyLink(ctx, domain.TopologyLink{
		ID:            uuid.New(),
		MapVersionID:  versionID,
		FromStationID: in.FromStationID,
		ToStationID:   in.ToStationID,
		LinkType:      in.LinkType,
		TravelCostMS:  cost,
		Bidirectional: bi,
		IsEnabled:     true,
	})
}

func (s *Service) DeleteTopologyLink(ctx context.Context, linkID uuid.UUID) error {
	link, err := s.repo.GetTopologyLinkByID(ctx, linkID)
	if err != nil {
		return err
	}
	mv, err := s.repo.GetMapVersionByID(ctx, link.MapVersionID)
	if err != nil {
		return err
	}
	if mv.Status != domain.MapVersionDraft {
		return fmt.Errorf("%w: only DRAFT map version can be modified", domain.ErrConflict)
	}
	return s.repo.DeleteTopologyLink(ctx, linkID)
}

// -----------------------------------------------------------------------------
// TRAFFIC ZONES (Capacity limits, safety interlocks, exclusive/no-entry zones)
// -----------------------------------------------------------------------------

type UpsertTrafficZoneInput struct {
	SubMapID   *uuid.UUID             `json:"sub_map_id,omitempty"`
	Code       string                 `json:"code" binding:"required"`
	ZoneType   domain.TrafficZoneType `json:"zone_type" binding:"required"`
	MaxDevices int                    `json:"max_devices"`
	NodeCodes  []string               `json:"node_codes"`
	Geometry   json.RawMessage        `json:"geometry,omitempty" swaggertype:"object"`
	IsLocked   bool                   `json:"is_locked"`
}

func (s *Service) ListTrafficZones(ctx context.Context, versionID uuid.UUID) ([]domain.TrafficZone, error) {
	return s.repo.ListTrafficZonesByVersion(ctx, versionID)
}

func (s *Service) UpsertTrafficZone(ctx context.Context, versionID uuid.UUID, in UpsertTrafficZoneInput) (domain.TrafficZone, error) {
	mv, err := s.repo.GetMapVersionByID(ctx, versionID)
	if err != nil {
		return domain.TrafficZone{}, err
	}
	if mv.Status != domain.MapVersionDraft {
		return domain.TrafficZone{}, fmt.Errorf("%w: only DRAFT map version can be modified", domain.ErrConflict)
	}
	code := strings.TrimSpace(in.Code)
	zoneType := domain.TrafficZoneType(strings.ToUpper(strings.TrimSpace(string(in.ZoneType))))
	if code == "" || !zoneType.IsValid() {
		return domain.TrafficZone{}, fmt.Errorf("%w: valid traffic zone code and zone_type are required", domain.ErrInvalidInput)
	}
	if in.SubMapID != nil {
		sm, err := s.repo.GetSubMapByID(ctx, *in.SubMapID)
		if err != nil {
			return domain.TrafficZone{}, fmt.Errorf("%w: sub_map_id not found", domain.ErrInvalidInput)
		}
		if sm.MapVersionID != versionID {
			return domain.TrafficZone{}, fmt.Errorf("%w: sub_map_id does not belong to map version", domain.ErrInvalidInput)
		}
	}
	maxDev := in.MaxDevices
	switch zoneType {
	case domain.TrafficZoneNoEntry:
		maxDev = 0
	case domain.TrafficZoneExclusive:
		maxDev = 1
	default:
		if maxDev <= 0 {
			maxDev = 1
		}
	}
	return s.repo.UpsertTrafficZone(ctx, domain.TrafficZone{
		ID:           uuid.New(),
		MapVersionID: versionID,
		SubMapID:     in.SubMapID,
		Code:         code,
		ZoneType:     zoneType,
		MaxDevices:   maxDev,
		NodeCodes:    in.NodeCodes,
		Geometry:     in.Geometry,
		IsLocked:     in.IsLocked,
	})
}

// SetTrafficZoneLock toggles runtime lock (like safety interlock / maintenance lock)
// on both DRAFT and PUBLISHED map versions without modifying map geometry.
func (s *Service) SetTrafficZoneLock(ctx context.Context, zoneID uuid.UUID, locked bool) (domain.TrafficZone, error) {
	tz, err := s.repo.GetTrafficZoneByID(ctx, zoneID)
	if err != nil {
		return domain.TrafficZone{}, err
	}
	mv, err := s.repo.GetMapVersionByID(ctx, tz.MapVersionID)
	if err != nil {
		return domain.TrafficZone{}, err
	}
	if mv.Status == domain.MapVersionRetired {
		return domain.TrafficZone{}, fmt.Errorf("%w: cannot lock/unlock traffic zone on RETIRED map version", domain.ErrConflict)
	}
	return s.repo.SetTrafficZoneLock(ctx, zoneID, locked)
}

func (s *Service) DeleteTrafficZone(ctx context.Context, zoneID uuid.UUID) error {
	tz, err := s.repo.GetTrafficZoneByID(ctx, zoneID)
	if err != nil {
		return err
	}
	mv, err := s.repo.GetMapVersionByID(ctx, tz.MapVersionID)
	if err != nil {
		return err
	}
	if mv.Status != domain.MapVersionDraft {
		return fmt.Errorf("%w: only DRAFT map version can be modified", domain.ErrConflict)
	}
	return s.repo.DeleteTrafficZone(ctx, zoneID)
}

// -----------------------------------------------------------------------------
// EXPORT LOCATIONS FOR WMS
// -----------------------------------------------------------------------------

type ExportLocationItem struct {
	LocationCode    string              `json:"location_code"`
	LocationType    domain.LocationType `json:"location_type"`
	BindingType     domain.BindingType  `json:"binding_type"`
	PhysicalSlotRef string              `json:"physical_slot_ref"`
	LaneCode        *string             `json:"lane_code,omitempty"`
	DepthIndex      int16               `json:"depth_index"`
	DeviceAddress   json.RawMessage     `json:"device_address" swaggertype:"object"`
	IsEnabled       bool                `json:"is_enabled"`
}

type ExportLocationsResult struct {
	SiteCode    string               `json:"site_code"`
	MapRevision int64                `json:"map_revision"`
	Total       int                  `json:"total"`
	Locations   []ExportLocationItem `json:"locations"`
}

func (s *Service) ExportLocations(ctx context.Context, siteID uuid.UUID, versionID *uuid.UUID) (ExportLocationsResult, error) {
	site, err := s.repo.GetSiteByID(ctx, siteID)
	if err != nil {
		return ExportLocationsResult{}, err
	}
	var mv domain.MapVersion
	if versionID != nil {
		mv, err = s.repo.GetMapVersionByID(ctx, *versionID)
	} else {
		mv, err = s.repo.GetPublishedMapVersion(ctx, siteID)
	}
	if err != nil {
		return ExportLocationsResult{}, err
	}
	bindings, err := s.repo.ListLocationBindingsByVersion(ctx, mv.ID)
	if err != nil {
		return ExportLocationsResult{}, err
	}
	items := make([]ExportLocationItem, 0, len(bindings))
	for _, b := range bindings {
		items = append(items, ExportLocationItem{
			LocationCode:    b.LocationCode,
			LocationType:    b.LocationType,
			BindingType:     b.BindingType,
			PhysicalSlotRef: b.PhysicalSlotRef,
			LaneCode:        b.LaneCode,
			DepthIndex:      b.DepthIndex,
			DeviceAddress:   b.DeviceAddress,
			IsEnabled:       b.IsEnabled,
		})
	}
	return ExportLocationsResult{
		SiteCode:    site.SiteCode,
		MapRevision: mv.Revision,
		Total:       len(items),
		Locations:   items,
	}, nil
}

// -----------------------------------------------------------------------------
// STRUCTURED MAP EXPORT & LOCATION CATALOG SYNC FOR WMS
// -----------------------------------------------------------------------------

type ExportMapArea struct {
	ID        uuid.UUID       `json:"id"`
	Code      string          `json:"code"`
	Name      string          `json:"name"`
	Type      string          `json:"type"`
	TowerCode string          `json:"tower_code,omitempty"`
	Attributes json.RawMessage `json:"attributes,omitempty" swaggertype:"object"`
}

type ExportMapLocation struct {
	ID                 uuid.UUID           `json:"id"`
	PhysicalSlotRef    string              `json:"physical_slot_ref"`
	ExternalLocationID *string             `json:"external_location_id,omitempty"`
	AreaID             uuid.UUID           `json:"area_id"`
	Code               string              `json:"code"`
	Type               domain.LocationType `json:"type"`
	BindingType        domain.BindingType  `json:"binding_type"`
	Side               string              `json:"side,omitempty"`
	Level              *int                `json:"level,omitempty"`
	Depth              int16               `json:"depth"`
	LaneCode           *string             `json:"lane_code,omitempty"`
	HandoffDirection   string              `json:"handoff_direction,omitempty"`
	IsEnabled          bool                `json:"is_enabled"`
	DeviceAddress      json.RawMessage     `json:"device_address,omitempty" swaggertype:"object"`
}

type ExportMapResult struct {
	SiteID         uuid.UUID           `json:"site_id"`
	SiteCode       string              `json:"site_code"`
	SiteName       string              `json:"site_name"`
	ExternalSiteID *string             `json:"external_site_id,omitempty"`
	MapVersionID   uuid.UUID           `json:"map_version_id"`
	MapRevision    int64               `json:"map_revision"`
	Areas          []ExportMapArea     `json:"areas"`
	Locations      []ExportMapLocation `json:"locations"`
}

func (s *Service) ExportMapForWMS(ctx context.Context, siteID uuid.UUID, versionID *uuid.UUID) (ExportMapResult, error) {
	site, err := s.repo.GetSiteByID(ctx, siteID)
	if err != nil {
		return ExportMapResult{}, err
	}
	var mv domain.MapVersion
	if versionID != nil {
		mv, err = s.repo.GetMapVersionByID(ctx, *versionID)
	} else {
		mv, err = s.repo.GetPublishedMapVersion(ctx, siteID)
	}
	if err != nil {
		return ExportMapResult{}, err
	}
	areas, err := s.repo.ListOperationalAreas(ctx, siteID)
	if err != nil {
		return ExportMapResult{}, err
	}
	bindings, err := s.repo.ListLocationBindingsByVersion(ctx, mv.ID)
	if err != nil {
		return ExportMapResult{}, err
	}
	subMaps, err := s.repo.ListSubMapsByVersion(ctx, mv.ID)
	if err != nil {
		return ExportMapResult{}, err
	}
	accessPoints, err := s.repo.ListBindingAccessPointsByVersion(ctx, mv.ID)
	if err != nil {
		return ExportMapResult{}, err
	}
	subMapFloorByID := make(map[uuid.UUID]int, len(subMaps))
	for _, sm := range subMaps {
		subMapFloorByID[sm.ID] = sm.FloorNo
	}
	floorByBindingID := make(map[uuid.UUID]int, len(accessPoints))
	for _, ap := range accessPoints {
		if _, exists := floorByBindingID[ap.BindingID]; !exists && ap.SubMapID != nil {
			if fl, ok := subMapFloorByID[*ap.SubMapID]; ok && fl > 0 {
				floorByBindingID[ap.BindingID] = fl
			}
		}
	}

	outAreas := make([]ExportMapArea, 0, len(areas))
	for _, a := range areas {
		towerCode := ""
		if len(a.Attributes) > 0 {
			var attrMap map[string]any
			if err := json.Unmarshal(a.Attributes, &attrMap); err == nil {
				if tc, ok := attrMap["tower_code"].(string); ok {
					towerCode = tc
				}
			}
		}
		if towerCode == "" {
			if strings.HasPrefix(strings.ToUpper(a.Code), "TOWER-") {
				towerCode = strings.TrimPrefix(strings.ToUpper(a.Code), "TOWER-")
			} else {
				towerCode = a.Code
			}
		}
		areaType := "TOWER"
		if a.AreaType != domain.AreaTypeDirectStorage {
			areaType = string(a.AreaType)
		}
		outAreas = append(outAreas, ExportMapArea{
			ID:         a.ID,
			Code:       a.Code,
			Name:       a.Name,
			Type:       areaType,
			TowerCode:  towerCode,
			Attributes: a.Attributes,
		})
	}

	catalogByCode := make(map[string]string)
	if catalogs, catErr := s.repo.ListLocationCatalogBySite(ctx, siteID); catErr == nil {
		for _, cat := range catalogs {
			if cat.ExternalLocationID != "" && cat.LocationCode != "" {
				catalogByCode[strings.ToUpper(strings.TrimSpace(cat.LocationCode))] = cat.ExternalLocationID
			}
		}
	}

	outLocs := make([]ExportMapLocation, 0, len(bindings))
	for _, b := range bindings {
		extLocID := b.ExternalLocationID
		if extLocID == nil || *extLocID == "" {
			if mappedID, ok := catalogByCode[strings.ToUpper(strings.TrimSpace(b.LocationCode))]; ok {
				idCopy := mappedID
				extLocID = &idCopy
			}
		}
		var side string
		var levelPtr *int
		var handoffDir string
		if len(b.DeviceAddress) > 0 {
			var addr map[string]any
			if err := json.Unmarshal(b.DeviceAddress, &addr); err == nil {
				if v, ok := addr["side"].(string); ok {
					side = v
				}
				if v, ok := addr["level"].(float64); ok {
					lv := int(v)
					levelPtr = &lv
				}
				if v, ok := addr["handoff_direction"].(string); ok {
					handoffDir = v
				} else if zt, ok := addr["zone_type"].(string); ok && b.LocationType == domain.LocationTypeHandoff {
					handoffDir = strings.ToUpper(strings.TrimSpace(zt))
				}
			}
		}
		if levelPtr == nil {
			if fl, ok := floorByBindingID[b.ID]; ok && fl > 0 {
				lv := fl
				levelPtr = &lv
			}
		}
		if b.LocationType == domain.LocationTypeHandoff && handoffDir == "" {
			handoffDir = "INOUT"
		}
		outLocs = append(outLocs, ExportMapLocation{
			ID:                 b.ID,
			PhysicalSlotRef:    b.PhysicalSlotRef,
			ExternalLocationID: extLocID,
			AreaID:             b.AreaID,
			Code:               b.LocationCode,
			Type:               b.LocationType,
			BindingType:        b.BindingType,
			Side:               side,
			Level:              levelPtr,
			Depth:              b.DepthIndex,
			LaneCode:           b.LaneCode,
			HandoffDirection:   handoffDir,
			IsEnabled:          b.IsEnabled,
			DeviceAddress:      b.DeviceAddress,
		})
	}

	return ExportMapResult{
		SiteID:         site.ID,
		SiteCode:       site.SiteCode,
		SiteName:       site.Name,
		ExternalSiteID: site.ExternalSiteID,
		MapVersionID:   mv.ID,
		MapRevision:    mv.Revision,
		Areas:          outAreas,
		Locations:      outLocs,
	}, nil
}

type SyncLocationCatalogItem struct {
	ExternalLocationID string              `json:"external_location_id" binding:"required"`
	LocationCode       string              `json:"location_code" binding:"required"`
	PhysicalSlotRef    *string             `json:"physical_slot_ref,omitempty"`
	LocationType       domain.LocationType `json:"location_type"`
	WMSEnabled         *bool               `json:"wms_enabled,omitempty"`
	Metadata           json.RawMessage     `json:"metadata,omitempty" swaggertype:"object"`
}

type SyncLocationCatalogInput struct {
	CatalogRevision int64                     `json:"catalog_revision"`
	Items           []SyncLocationCatalogItem `json:"items"`
}

type SyncLocationCatalogResult struct {
	SiteID         uuid.UUID `json:"site_id"`
	CatalogSynced  int       `json:"catalog_synced"`
	BindingsPaired int64     `json:"bindings_paired"`
}

func (s *Service) SyncLocationCatalog(ctx context.Context, siteID uuid.UUID, in SyncLocationCatalogInput) (SyncLocationCatalogResult, error) {
	if _, err := s.repo.GetSiteByID(ctx, siteID); err != nil {
		return SyncLocationCatalogResult{}, err
	}

	res := SyncLocationCatalogResult{SiteID: siteID}
	err := s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		for _, item := range in.Items {
			extID := strings.TrimSpace(item.ExternalLocationID)
			code := strings.TrimSpace(item.LocationCode)
			if extID == "" || code == "" {
				continue
			}
			locType := item.LocationType
			if locType == "" {
				locType = domain.LocationTypeStorage
			}
			enabled := true
			if item.WMSEnabled != nil {
				enabled = *item.WMSEnabled
			}
			cat, err := s.repo.UpsertLocationCatalog(txCtx, domain.LocationCatalog{
				ID:                 uuid.New(),
				SiteID:             siteID,
				ExternalLocationID: extID,
				LocationCode:       code,
				LocationType:       locType,
				WMSEnabled:         enabled,
				CatalogRevision:    in.CatalogRevision,
				Metadata:           item.Metadata,
			})
			if err != nil {
				return err
			}
			res.CatalogSynced++
			paired, err := s.repo.PairLocationBindingsByCatalog(txCtx, siteID, cat.ID, extID, code, item.PhysicalSlotRef)
			if err != nil {
				return err
			}
			res.BindingsPaired += paired
		}
		return nil
	})
	if err != nil {
		return SyncLocationCatalogResult{}, err
	}
	return res, nil
}

// -----------------------------------------------------------------------------
// QUICK TEMPLATE SEED: STEEL PLATE TOWER M1 (10 TOP-DOWN GRID LAYERS + FLOOR)
// -----------------------------------------------------------------------------

func (s *Service) SeedSteelPlateM1Template(ctx context.Context, versionID uuid.UUID) (MapSnapshot, error) {
	mv, err := s.repo.GetMapVersionByID(ctx, versionID)
	if err != nil {
		return MapSnapshot{}, err
	}
	if mv.Status != domain.MapVersionDraft {
		return MapSnapshot{}, fmt.Errorf("%w: only DRAFT map version can be seeded", domain.ErrConflict)
	}

	err = s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		strat := "tower_m1_v1"
		towerArea, err := s.repo.UpsertOperationalArea(txCtx, domain.OperationalArea{
			ID:               uuid.New(),
			SiteID:           mv.SiteID,
			Code:             "TOWER-M1",
			Name:             "Tháp Thép Tấm M1 (Double-Deep 10 tầng)",
			AreaType:         domain.AreaTypeDirectStorage,
			DispatchOwner:    domain.DispatchOwnerWCS,
			WorkflowStrategy: &strat,
			Attributes:       json.RawMessage(`{"tower_code":"M1"}`),
		})
		if err != nil {
			return err
		}
		floorArea, err := s.repo.UpsertOperationalArea(txCtx, domain.OperationalArea{
			ID:            uuid.New(),
			SiteID:        mv.SiteID,
			Code:          "FLOOR-AMR",
			Name:          "Mặt sàn AMR / Xe nâng",
			AreaType:      domain.AreaTypeFreeSpace,
			DispatchOwner: domain.DispatchOwnerWCS,
		})
		if err != nil {
			return err
		}

		// Create 10 unified top-down GRID_MM floor slices (L01..L10, AreaID=nil so multiple areas share each floor)
		lifterStations := make([]domain.Station, 0, 10)
		for level := 1; level <= 10; level++ {
			smCode := fmt.Sprintf("L%02d", level)
			attrs := fmt.Sprintf(`{"cols":9,"rows":5,"cell_mm":1200,"label":"Tầng %02d%s"}`,
				level, func() string {
					if level == 1 {
						return " · Mặt sàn & Cổng"
					}
					return ""
				}())

			sm, err := s.repo.UpsertSubMap(txCtx, domain.SubMap{
				ID:               uuid.New(),
				SiteID:           mv.SiteID,
				AreaID:           nil,
				MapVersionID:     versionID,
				Code:             smCode,
				FloorNo:          level,
				CoordinateSystem: domain.CoordGridMM,
				WidthMM:          10800,
				HeightMM:         6000,
				Attributes:       json.RawMessage(attrs),
				IsActive:         true,
			})
			if err != nil {
				return err
			}

			// Clean existing layer data if re-seeding
			_ = s.repo.DeleteLocationBindingsBySubMap(txCtx, sm.ID)
			_ = s.repo.DeleteBindingAccessPointsBySubMap(txCtx, sm.ID)
			_ = s.repo.DeleteStationsBySubMap(txCtx, sm.ID)
			_ = s.repo.DeleteEdgesBySubMap(txCtx, sm.ID)
			_ = s.repo.DeleteNodesBySubMap(txCtx, sm.ID)

			zMM := (level - 1) * 1000
			// Center Lifter shaft at col=2, row=1 (x=2400, y=1200)
			lifterNode, err := s.repo.UpsertNode(txCtx, domain.Node{
				ID:        uuid.New(),
				SubMapID:  sm.ID,
				Code:      fmt.Sprintf("L%02d-LIFTER", level),
				X:         2400,
				Y:         1200,
				Z:         zMM,
				PointType: "TRANSFER",
				IsEnabled: true,
			})
			if err != nil {
				return err
			}
			smID := sm.ID
			lnID := lifterNode.ID
			lifterSt, err := s.repo.UpsertStation(txCtx, domain.Station{
				ID:           uuid.New(),
				SiteID:       mv.SiteID,
				AreaID:       towerArea.ID,
				MapVersionID: versionID,
				SubMapID:     &smID,
				NodeID:       &lnID,
				Code:         fmt.Sprintf("ST-M1-LIFTER-L%02d", level),
				StationType:  "ELEVATOR_PORT",
				CarryMode:    "CARRY_LOAD",
				Capacity:     1,
				Status:       "ACTIVE",
			})
			if err != nil {
				return err
			}
			lifterStations = append(lifterStations, lifterSt)

			// 4 Double-deep storage slots: Side A (cols 1=D1, 0=D2) and Side B (cols 3=D1, 4=D2) at row=1
			slots := []struct {
				side  string
				depth int16
				x     int
			}{
				{"A", 2, 0},
				{"A", 1, 1200},
				{"B", 1, 3600},
				{"B", 2, 4800},
			}
			for _, sl := range slots {
				locCode := fmt.Sprintf("M1-%s-L%02d-D%d", sl.side, level, sl.depth)
				lane := fmt.Sprintf("M1-%s-L%02d", sl.side, level)
				phys := fmt.Sprintf("M1:%s:L%02d:D%d", sl.side, level, sl.depth)
				addr := fmt.Sprintf(`{"tower":"M1","side":"%s","level":%d,"depth":%d}`, sl.side, level, sl.depth)

				slotNode, err := s.repo.UpsertNode(txCtx, domain.Node{
					ID:        uuid.New(),
					SubMapID:  sm.ID,
					Code:      locCode,
					X:         sl.x,
					Y:         1200,
					Z:         zMM,
					PointType: "STORAGE",
					IsEnabled: true,
				})
				if err != nil {
					return err
				}
				b, err := s.repo.UpsertLocationBinding(txCtx, domain.LocationBinding{
					ID:              uuid.New(),
					SiteID:          mv.SiteID,
					MapVersionID:    versionID,
					LocationCode:    locCode,
					LocationType:    domain.LocationTypeStorage,
					BindingType:     domain.BindingLaneSlot,
					PhysicalSlotRef: phys,
					AreaID:          towerArea.ID,
					LaneCode:        &lane,
					DepthIndex:      sl.depth,
					DeviceAddress:   json.RawMessage(addr),
					IsEnabled:       true,
				})
				if err != nil {
					return err
				}
				snID := slotNode.ID
				stID := lifterSt.ID
				if _, err := s.repo.InsertBindingAccessPoint(txCtx, domain.BindingAccessPoint{
					ID:           uuid.New(),
					BindingID:    b.ID,
					SubMapID:     &smID,
					AccessNodeID: &snID,
					StationID:    &stID,
					Operation:    "BOTH",
					Priority:     1,
					IsEnabled:    true,
				}); err != nil {
					return err
				}
			}

			// Floor 1 extras: Buffer (col=2,row=0), Handoff port (col=2,row=2), AMR route + 4 Floor staging slots
			if level == 1 {
				bufNode, err := s.repo.UpsertNode(txCtx, domain.Node{
					ID: uuid.New(), SubMapID: sm.ID, Code: "M1-BUFFER-01", X: 2400, Y: 0, Z: 0, PointType: "WAIT", IsEnabled: true,
				})
				if err != nil {
					return err
				}
				bnID := bufNode.ID
				bufSt, err := s.repo.UpsertStation(txCtx, domain.Station{
					ID: uuid.New(), SiteID: mv.SiteID, AreaID: towerArea.ID, MapVersionID: versionID, SubMapID: &smID, NodeID: &bnID,
					Code: "ST-M1-BUFFER-01", StationType: "BUFFER", CarryMode: "CARRY_LOAD", Capacity: 1, Status: "ACTIVE",
				})
				if err != nil {
					return err
				}
				bufB, err := s.repo.UpsertLocationBinding(txCtx, domain.LocationBinding{
					ID: uuid.New(), SiteID: mv.SiteID, MapVersionID: versionID, LocationCode: "M1-BUFFER-01",
					LocationType: domain.LocationTypeBuffer, BindingType: domain.BindingStation, PhysicalSlotRef: "M1:BUF:01",
					AreaID: towerArea.ID, DepthIndex: 1, DeviceAddress: json.RawMessage(`{"tower":"M1","slot":"BUFFER_01"}`), IsEnabled: true,
				})
				if err != nil {
					return err
				}
				bstID := bufSt.ID
				if _, err := s.repo.InsertBindingAccessPoint(txCtx, domain.BindingAccessPoint{
					ID: uuid.New(), BindingID: bufB.ID, SubMapID: &smID, AccessNodeID: &bnID, StationID: &bstID, Operation: "BOTH", Priority: 1, IsEnabled: true,
				}); err != nil {
					return err
				}

				outNode, err := s.repo.UpsertNode(txCtx, domain.Node{
					ID: uuid.New(), SubMapID: sm.ID, Code: "M1-HANDOFF-01", X: 2400, Y: 2400, Z: 0, PointType: "HANDOFF", IsEnabled: true,
				})
				if err != nil {
					return err
				}
				onID := outNode.ID
				outSt, err := s.repo.UpsertStation(txCtx, domain.Station{
					ID: uuid.New(), SiteID: mv.SiteID, AreaID: towerArea.ID, MapVersionID: versionID, SubMapID: &smID, NodeID: &onID,
					Code: "ST-M1-HANDOFF-01", StationType: "HANDOFF", CarryMode: "CARRY_LOAD", Capacity: 1, Status: "ACTIVE",
				})
				if err != nil {
					return err
				}
				outB, err := s.repo.UpsertLocationBinding(txCtx, domain.LocationBinding{
					ID: uuid.New(), SiteID: mv.SiteID, MapVersionID: versionID, LocationCode: "M1-HANDOFF-01",
					LocationType: domain.LocationTypeHandoff, BindingType: domain.BindingStation, PhysicalSlotRef: "M1:OUT:01",
					AreaID: towerArea.ID, DepthIndex: 1, DeviceAddress: json.RawMessage(`{"tower":"M1","slot":"HANDOFF_01"}`), IsEnabled: true,
				})
				if err != nil {
					return err
				}
				ostID := outSt.ID
				if _, err := s.repo.InsertBindingAccessPoint(txCtx, domain.BindingAccessPoint{
					ID: uuid.New(), BindingID: outB.ID, SubMapID: &smID, AccessNodeID: &onID, StationID: &ostID, Operation: "BOTH", Priority: 1, IsEnabled: true,
				}); err != nil {
					return err
				}

				// Route corridor from Handoff -> Floor staging slots (cols 3..6, row 2 -> floor slots at cols 6..7, rows 1..3)
				prevNode := outNode
				var junctionNode domain.Node
				for col := 3; col <= 5; col++ {
					rn, err := s.repo.UpsertNode(txCtx, domain.Node{
						ID: uuid.New(), SubMapID: sm.ID, Code: fmt.Sprintf("R-01-%02d", col), X: col * 1200, Y: 2400, Z: 0, PointType: "ROUTE", IsEnabled: true,
					})
					if err != nil {
						return err
					}
					if _, err := s.repo.UpsertEdge(txCtx, domain.Edge{
						ID: uuid.New(), SubMapID: sm.ID, FromNodeID: prevNode.ID, ToNodeID: rn.ID, EdgeType: "LINE", DistanceMM: 1200, CostWeight: 100, IsEnabled: true,
					}); err != nil {
						return err
					}
					prevNode = rn
					if col == 5 {
						junctionNode = rn
					}
				}

				floorSlots := []struct {
					code string
					x, y int
				}{
					{"F-A-01", 7200, 1200},
					{"F-A-02", 7200, 2400},
					{"F-A-03", 7200, 3600},
					{"F-A-04", 8400, 2400},
				}
				for _, fs := range floorSlots {
					fn, err := s.repo.UpsertNode(txCtx, domain.Node{
						ID: uuid.New(), SubMapID: sm.ID, Code: fs.code, X: fs.x, Y: fs.y, Z: 0, PointType: "STORAGE", IsEnabled: true,
					})
					if err != nil {
						return err
					}
					if _, err := s.repo.UpsertEdge(txCtx, domain.Edge{
						ID: uuid.New(), SubMapID: sm.ID, FromNodeID: junctionNode.ID, ToNodeID: fn.ID, EdgeType: "LINE", DistanceMM: 1200, CostWeight: 100, IsEnabled: true,
					}); err != nil {
						return err
					}
					fb, err := s.repo.UpsertLocationBinding(txCtx, domain.LocationBinding{
						ID: uuid.New(), SiteID: mv.SiteID, MapVersionID: versionID, LocationCode: fs.code,
						LocationType: domain.LocationTypeFloor, BindingType: domain.BindingGraphNode, PhysicalSlotRef: "FLOOR:" + fs.code,
						AreaID: floorArea.ID, DepthIndex: 1, DeviceAddress: json.RawMessage(fmt.Sprintf(`{"zone":"FLOOR-A","node":"%s"}`, fs.code)), IsEnabled: true,
					})
					if err != nil {
						return err
					}
					fnID := fn.ID
					if _, err := s.repo.InsertBindingAccessPoint(txCtx, domain.BindingAccessPoint{
						ID: uuid.New(), BindingID: fb.ID, SubMapID: &smID, AccessNodeID: &fnID, Operation: "BOTH", Priority: 1, IsEnabled: true,
					}); err != nil {
						return err
					}
				}
			}
		}

		// Connect vertical elevator shaft across levels 1 -> 10
		for i := 0; i < len(lifterStations)-1; i++ {
			if _, err := s.repo.UpsertTopologyLink(txCtx, domain.TopologyLink{
				ID:            uuid.New(),
				MapVersionID:  versionID,
				FromStationID: lifterStations[i].ID,
				ToStationID:   lifterStations[i+1].ID,
				LinkType:      "VERTICAL_ELEVATOR",
				TravelCostMS:  400,
				Bidirectional: true,
				IsEnabled:     true,
			}); err != nil {
				return err
			}
		}

		return nil
	})
	if err != nil {
		return MapSnapshot{}, err
	}
	return s.GetVersionSnapshot(ctx, versionID)
}

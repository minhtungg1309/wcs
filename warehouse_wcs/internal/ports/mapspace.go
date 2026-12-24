package ports

import (
	"context"

	"github.com/google/uuid"

	"warehouse_wcs/internal/domain"
)

// MapRepository defines persistence operations for the Map, Catalog & Location Binding domain.
type MapRepository interface {
	// Sites
	UpsertSite(ctx context.Context, site domain.Site) (domain.Site, error)
	GetSiteByID(ctx context.Context, id uuid.UUID) (domain.Site, error)
	GetSiteByCode(ctx context.Context, siteCode string) (domain.Site, error)
	ListSites(ctx context.Context) ([]domain.Site, error)
	DeleteSite(ctx context.Context, id uuid.UUID) error

	// Operational Areas
	UpsertOperationalArea(ctx context.Context, area domain.OperationalArea) (domain.OperationalArea, error)
	GetOperationalAreaByID(ctx context.Context, id uuid.UUID) (domain.OperationalArea, error)
	ListOperationalAreas(ctx context.Context, siteID uuid.UUID) ([]domain.OperationalArea, error)
	CountOperationalAreaReferences(ctx context.Context, areaID uuid.UUID) (int64, error)
	DeleteOperationalArea(ctx context.Context, siteID, areaID uuid.UUID) error

	// Map Versions
	CreateMapVersion(ctx context.Context, mv domain.MapVersion) (domain.MapVersion, error)
	GetMapVersionByID(ctx context.Context, id uuid.UUID) (domain.MapVersion, error)
	GetMaxMapRevision(ctx context.Context, siteID uuid.UUID) (int64, error)
	GetPublishedMapVersion(ctx context.Context, siteID uuid.UUID) (domain.MapVersion, error)
	ListMapVersionsBySite(ctx context.Context, siteID uuid.UUID) ([]domain.MapVersion, error)
	RetirePublishedMapVersions(ctx context.Context, siteID uuid.UUID) error
	MarkMapVersionPublished(ctx context.Context, siteID, versionID uuid.UUID) (domain.MapVersion, error)

	// SubMaps
	UpsertSubMap(ctx context.Context, sm domain.SubMap) (domain.SubMap, error)
	GetSubMapByID(ctx context.Context, id uuid.UUID) (domain.SubMap, error)
	ListSubMapsByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.SubMap, error)
	DeleteSubMap(ctx context.Context, id uuid.UUID) error

	// Nodes & Edges
	UpsertNode(ctx context.Context, n domain.Node) (domain.Node, error)
	ListNodesByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.Node, error)
	DeleteNodeByID(ctx context.Context, id uuid.UUID) error
	DeleteNodesBySubMap(ctx context.Context, subMapID uuid.UUID) error
	UpsertEdge(ctx context.Context, e domain.Edge) (domain.Edge, error)
	ListEdgesByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.Edge, error)
	DeleteEdgesBySubMap(ctx context.Context, subMapID uuid.UUID) error

	// Stations, Topology Links & Traffic Zones
	UpsertStation(ctx context.Context, st domain.Station) (domain.Station, error)
	ListStationsByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.Station, error)
	DeleteStationByID(ctx context.Context, id uuid.UUID) error
	DeleteStationsBySubMap(ctx context.Context, subMapID uuid.UUID) error
	UpsertTopologyLink(ctx context.Context, link domain.TopologyLink) (domain.TopologyLink, error)
	GetTopologyLinkByID(ctx context.Context, id uuid.UUID) (domain.TopologyLink, error)
	ListTopologyLinksByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.TopologyLink, error)
	DeleteTopologyLink(ctx context.Context, id uuid.UUID) error
	UpsertTrafficZone(ctx context.Context, tz domain.TrafficZone) (domain.TrafficZone, error)
	GetTrafficZoneByID(ctx context.Context, id uuid.UUID) (domain.TrafficZone, error)
	SetTrafficZoneLock(ctx context.Context, id uuid.UUID, locked bool) (domain.TrafficZone, error)
	ListTrafficZonesByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.TrafficZone, error)
	DeleteTrafficZone(ctx context.Context, id uuid.UUID) error

	// Location Catalog & Bindings
	UpsertLocationCatalog(ctx context.Context, cat domain.LocationCatalog) (domain.LocationCatalog, error)
	ListLocationCatalogBySite(ctx context.Context, siteID uuid.UUID) ([]domain.LocationCatalog, error)
	PairLocationBindingsByCatalog(ctx context.Context, siteID, catalogID uuid.UUID, externalLocationID, locationCode string, physicalSlotRef *string) (int64, error)
	UpsertLocationBinding(ctx context.Context, b domain.LocationBinding) (domain.LocationBinding, error)
	ListLocationBindingsByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.LocationBinding, error)
	DeleteLocationBindingByID(ctx context.Context, id uuid.UUID) error
	DeleteLocationBindingsBySubMap(ctx context.Context, subMapID uuid.UUID) error
	InsertBindingAccessPoint(ctx context.Context, ap domain.BindingAccessPoint) (domain.BindingAccessPoint, error)
	ListBindingAccessPointsByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.BindingAccessPoint, error)
	DeleteBindingAccessPointsBySubMap(ctx context.Context, subMapID uuid.UUID) error
}

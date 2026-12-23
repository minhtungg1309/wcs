package domain

import (
	"encoding/json"
	"time"

	"github.com/google/uuid"
)

type SiteEnvironment string

const (
	SiteEnvSimulation SiteEnvironment = "SIMULATION"
	SiteEnvProduction SiteEnvironment = "PRODUCTION"
)

type SiteMode string

const (
	SiteModeSimulation  SiteMode = "SIMULATION"
	SiteModeAuto        SiteMode = "AUTO"
	SiteModeMaintenance SiteMode = "MAINTENANCE"
)

type AreaType string

const (
	AreaTypeDirectStorage   AreaType = "DIRECT_STORAGE"
	AreaTypeShuttleGrid     AreaType = "SHUTTLE_GRID"
	AreaTypeFreeSpace       AreaType = "FREE_SPACE"
	AreaTypeConveyorNetwork AreaType = "CONVEYOR_NETWORK"
	AreaTypeHybrid          AreaType = "HYBRID"
)

type DispatchOwner string

const (
	DispatchOwnerWCS    DispatchOwner = "WCS"
	DispatchOwnerVendor DispatchOwner = "VENDOR"
)

type MapVersionStatus string

const (
	MapVersionDraft     MapVersionStatus = "DRAFT"
	MapVersionPublished MapVersionStatus = "PUBLISHED"
	MapVersionRetired   MapVersionStatus = "RETIRED"
)

type CoordinateSystem string

const (
	CoordSlotAddress  CoordinateSystem = "SLOT_ADDRESS"
	CoordLinear1D     CoordinateSystem = "LINEAR_1D"
	CoordGridMM       CoordinateSystem = "GRID_MM"
	CoordContinuousMM CoordinateSystem = "CONTINUOUS_MM"
)

type LocationType string

const (
	LocationTypeStorage LocationType = "STORAGE"
	LocationTypeBuffer  LocationType = "BUFFER"
	LocationTypeHandoff LocationType = "HANDOFF"
	LocationTypeFloor   LocationType = "FLOOR"
)

type BindingType string

const (
	BindingDirectAddress BindingType = "DIRECT_ADDRESS"
	BindingGraphNode     BindingType = "GRAPH_NODE"
	BindingStation       BindingType = "STATION"
	BindingLaneSlot      BindingType = "LANE_SLOT"
)

type TrafficZoneType string

const (
	TrafficZoneCapacityLimit   TrafficZoneType = "CAPACITY_LIMIT"
	TrafficZoneSafetyInterlock TrafficZoneType = "SAFETY_INTERLOCK"
	TrafficZoneExclusive       TrafficZoneType = "EXCLUSIVE"
	TrafficZoneNoEntry         TrafficZoneType = "NO_ENTRY"
)

func (t TrafficZoneType) IsValid() bool {
	switch t {
	case TrafficZoneCapacityLimit, TrafficZoneSafetyInterlock, TrafficZoneExclusive, TrafficZoneNoEntry:
		return true
	default:
		return false
	}
}

func (t AreaType) IsValid() bool {
	switch t {
	case AreaTypeDirectStorage, AreaTypeShuttleGrid, AreaTypeFreeSpace, AreaTypeConveyorNetwork, AreaTypeHybrid:
		return true
	default:
		return false
	}
}

type Site struct {
	ID             uuid.UUID
	ExternalSiteID *string
	SiteCode       string
	Name           string
	Environment    SiteEnvironment
	Mode           SiteMode
	Status         string
	CreatedAt      time.Time
	UpdatedAt      time.Time
}

type OperationalArea struct {
	ID               uuid.UUID
	SiteID           uuid.UUID
	Code             string
	Name             string
	AreaType         AreaType
	DispatchOwner    DispatchOwner
	WorkflowStrategy *string
	Attributes       json.RawMessage `swaggertype:"object"`
	CreatedAt        time.Time
}

type MapVersion struct {
	ID              uuid.UUID
	SiteID          uuid.UUID
	Revision        int64
	CatalogRevision int64
	Status          MapVersionStatus
	PublishedAt     *time.Time
	CreatedAt       time.Time
}

type SubMap struct {
	ID               uuid.UUID
	SiteID           uuid.UUID
	AreaID           *uuid.UUID
	MapVersionID     uuid.UUID
	Code             string
	FloorNo          int
	CoordinateSystem CoordinateSystem
	WidthMM          int
	HeightMM         int
	OriginXMM        int
	OriginYMM        int
	BackgroundURL    *string
	Attributes       json.RawMessage `swaggertype:"object"`
	IsActive         bool
	CreatedAt        time.Time
}

type Node struct {
	ID                   uuid.UUID
	SubMapID             uuid.UUID
	Code                 string
	X, Y, Z              int
	HeadingDeg           int16
	PointType            string
	RequiredCapabilities []string
	Attributes           json.RawMessage `swaggertype:"object"`
	IsEnabled            bool
}

type Edge struct {
	ID                   uuid.UUID
	SubMapID             uuid.UUID
	FromNodeID           uuid.UUID
	ToNodeID             uuid.UUID
	EdgeType             string
	DistanceMM           int
	CostWeight           int
	MaxVelocityMMS       *int
	LimitWeightKG        *float64
	RequiredCapabilities []string
	ControlPoints        json.RawMessage `swaggertype:"object"`
	Attributes           json.RawMessage `swaggertype:"object"`
	IsEnabled            bool
}

type Station struct {
	ID           uuid.UUID
	SiteID       uuid.UUID
	AreaID       uuid.UUID
	MapVersionID uuid.UUID
	SubMapID     *uuid.UUID
	NodeID       *uuid.UUID
	Code         string
	StationType  string
	CarryMode    string
	Capacity     int
	Attributes   json.RawMessage `swaggertype:"object"`
	Status       string
}

type TopologyLink struct {
	ID                   uuid.UUID
	MapVersionID         uuid.UUID
	FromStationID        uuid.UUID
	ToStationID          uuid.UUID
	LinkType             string
	RequiredCapabilities []string
	TravelCostMS         int
	Bidirectional        bool
	Attributes           json.RawMessage `swaggertype:"object"`
	IsEnabled            bool
}

type TrafficZone struct {
	ID           uuid.UUID
	MapVersionID uuid.UUID
	SubMapID     *uuid.UUID
	Code         string
	ZoneType     TrafficZoneType
	MaxDevices   int
	NodeCodes    []string
	Geometry     json.RawMessage `swaggertype:"object"`
	IsLocked     bool
}

type LocationCatalog struct {
	ID                 uuid.UUID
	SiteID             uuid.UUID
	ExternalLocationID string
	LocationCode       string
	LocationType       LocationType
	WMSEnabled         bool
	CatalogRevision    int64
	Metadata           json.RawMessage `swaggertype:"object"`
	SyncedAt           time.Time
}

type LocationBinding struct {
	ID                 uuid.UUID
	SiteID             uuid.UUID
	MapVersionID       uuid.UUID
	CatalogID          *uuid.UUID
	ExternalLocationID *string
	LocationCode       string
	LocationType       LocationType
	BindingType        BindingType
	PhysicalSlotRef    string
	AreaID             uuid.UUID
	LaneCode           *string
	DepthIndex         int16
	DeviceAddress      json.RawMessage `swaggertype:"object"`
	MaxWeightKG        *float64
	IsEnabled          bool
	UpdatedAt          time.Time
}

type BindingAccessPoint struct {
	ID                   uuid.UUID
	BindingID            uuid.UUID
	SubMapID             *uuid.UUID
	AccessNodeID         *uuid.UUID
	StationID            *uuid.UUID
	Operation            string
	ApproachDir          int16
	DeviceClass          *string
	RequiredCapabilities []string
	Priority             int16
	IsEnabled            bool
}

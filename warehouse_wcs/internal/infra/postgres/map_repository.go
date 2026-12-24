package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/infra/sqlcdb"
	"warehouse_wcs/internal/ports"
)

var _ ports.MapRepository = (*MapRepository)(nil)

type MapRepository struct {
	pool *pgxpool.Pool
	q    *sqlcdb.Queries
}

func NewMapRepository(pool *pgxpool.Pool) *MapRepository {
	return &MapRepository{pool: pool, q: sqlcdb.New(pool)}
}

func mapPGError(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.ErrNotFound
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		switch pgErr.Code {
		case "23505":
			return fmt.Errorf("%w: %s", domain.ErrConflict, pgErr.Detail)
		case "23503", "23514":
			return fmt.Errorf("%w: %s", domain.ErrInvalidInput, pgErr.Message)
		}
	}
	return err
}

// -----------------------------------------------------------------------------
// SITES
// -----------------------------------------------------------------------------

func (r *MapRepository) UpsertSite(ctx context.Context, site domain.Site) (domain.Site, error) {
	row, err := queriesFor(ctx, r.q).UpsertSite(ctx, sqlcdb.UpsertSiteParams{
		ID:             site.ID,
		ExternalSiteID: toPGText(site.ExternalSiteID),
		SiteCode:       site.SiteCode,
		Name:           site.Name,
		Environment:    string(site.Environment),
		Mode:           string(site.Mode),
		Status:         site.Status,
	})
	if err != nil {
		return domain.Site{}, mapPGError(err)
	}
	return toDomainSite(row), nil
}

func (r *MapRepository) GetSiteByID(ctx context.Context, id uuid.UUID) (domain.Site, error) {
	row, err := queriesFor(ctx, r.q).GetSiteByID(ctx, id)
	if err != nil {
		return domain.Site{}, mapPGError(err)
	}
	return toDomainSite(row), nil
}

func (r *MapRepository) GetSiteByCode(ctx context.Context, siteCode string) (domain.Site, error) {
	row, err := queriesFor(ctx, r.q).GetSiteByCode(ctx, siteCode)
	if err != nil {
		return domain.Site{}, mapPGError(err)
	}
	return toDomainSite(row), nil
}

func (r *MapRepository) ListSites(ctx context.Context) ([]domain.Site, error) {
	rows, err := queriesFor(ctx, r.q).ListSites(ctx)
	if err != nil {
		return nil, mapPGError(err)
	}
	out := make([]domain.Site, 0, len(rows))
	for _, row := range rows {
		out = append(out, toDomainSite(row))
	}
	return out, nil
}

func (r *MapRepository) DeleteSite(ctx context.Context, id uuid.UUID) error {
	return mapPGError(queriesFor(ctx, r.q).DeleteSite(ctx, id))
}

// -----------------------------------------------------------------------------
// OPERATIONAL AREAS
// -----------------------------------------------------------------------------

func (r *MapRepository) UpsertOperationalArea(ctx context.Context, area domain.OperationalArea) (domain.OperationalArea, error) {
	row, err := queriesFor(ctx, r.q).UpsertOperationalArea(ctx, sqlcdb.UpsertOperationalAreaParams{
		ID:               area.ID,
		SiteID:           area.SiteID,
		Code:             area.Code,
		Name:             area.Name,
		AreaType:         string(area.AreaType),
		DispatchOwner:    string(area.DispatchOwner),
		WorkflowStrategy: toPGText(area.WorkflowStrategy),
		Attributes:       jsonOrEmpty(area.Attributes),
	})
	if err != nil {
		return domain.OperationalArea{}, mapPGError(err)
	}
	return toDomainArea(row), nil
}

func (r *MapRepository) GetOperationalAreaByID(ctx context.Context, id uuid.UUID) (domain.OperationalArea, error) {
	row, err := queriesFor(ctx, r.q).GetOperationalAreaByID(ctx, id)
	if err != nil {
		return domain.OperationalArea{}, mapPGError(err)
	}
	return toDomainArea(row), nil
}

func (r *MapRepository) ListOperationalAreas(ctx context.Context, siteID uuid.UUID) ([]domain.OperationalArea, error) {
	rows, err := queriesFor(ctx, r.q).ListOperationalAreasBySite(ctx, siteID)
	if err != nil {
		return nil, mapPGError(err)
	}
	out := make([]domain.OperationalArea, 0, len(rows))
	for _, row := range rows {
		out = append(out, toDomainArea(row))
	}
	return out, nil
}

func (r *MapRepository) CountOperationalAreaReferences(ctx context.Context, areaID uuid.UUID) (int64, error) {
	const query = `
SELECT (
	(SELECT COUNT(*) FROM wcs.stations WHERE area_id = $1) +
	(SELECT COUNT(*) FROM wcs.location_bindings WHERE area_id = $1) +
	(SELECT COUNT(*) FROM wcs.devices WHERE area_id = $1)
)`
	var total int64
	var row pgx.Row
	if tx, ok := txFromContext(ctx); ok {
		row = tx.QueryRow(ctx, query, areaID)
	} else {
		row = r.pool.QueryRow(ctx, query, areaID)
	}
	if err := row.Scan(&total); err != nil {
		return 0, mapPGError(err)
	}
	return total, nil
}

func (r *MapRepository) DeleteOperationalArea(ctx context.Context, siteID, areaID uuid.UUID) error {
	return mapPGError(queriesFor(ctx, r.q).DeleteOperationalArea(ctx, sqlcdb.DeleteOperationalAreaParams{
		ID:     areaID,
		SiteID: siteID,
	}))
}

// -----------------------------------------------------------------------------
// MAP VERSIONS
// -----------------------------------------------------------------------------

func (r *MapRepository) CreateMapVersion(ctx context.Context, mv domain.MapVersion) (domain.MapVersion, error) {
	row, err := queriesFor(ctx, r.q).CreateMapVersion(ctx, sqlcdb.CreateMapVersionParams{
		ID:              mv.ID,
		SiteID:          mv.SiteID,
		Revision:        mv.Revision,
		CatalogRevision: mv.CatalogRevision,
		Status:          string(mv.Status),
		PublishedAt:     toPGTimestamptz(mv.PublishedAt),
	})
	if err != nil {
		return domain.MapVersion{}, mapPGError(err)
	}
	return toDomainMapVersion(row), nil
}

func (r *MapRepository) GetMapVersionByID(ctx context.Context, id uuid.UUID) (domain.MapVersion, error) {
	row, err := queriesFor(ctx, r.q).GetMapVersionByID(ctx, id)
	if err != nil {
		return domain.MapVersion{}, mapPGError(err)
	}
	return toDomainMapVersion(row), nil
}

func (r *MapRepository) GetMaxMapRevision(ctx context.Context, siteID uuid.UUID) (int64, error) {
	v, err := queriesFor(ctx, r.q).GetMaxMapRevision(ctx, siteID)
	return v, mapPGError(err)
}

func (r *MapRepository) GetPublishedMapVersion(ctx context.Context, siteID uuid.UUID) (domain.MapVersion, error) {
	row, err := queriesFor(ctx, r.q).GetPublishedMapVersion(ctx, siteID)
	if err != nil {
		return domain.MapVersion{}, mapPGError(err)
	}
	return toDomainMapVersion(row), nil
}

func (r *MapRepository) ListMapVersionsBySite(ctx context.Context, siteID uuid.UUID) ([]domain.MapVersion, error) {
	rows, err := queriesFor(ctx, r.q).ListMapVersionsBySite(ctx, siteID)
	if err != nil {
		return nil, mapPGError(err)
	}
	out := make([]domain.MapVersion, 0, len(rows))
	for _, row := range rows {
		out = append(out, toDomainMapVersion(row))
	}
	return out, nil
}

func (r *MapRepository) RetirePublishedMapVersions(ctx context.Context, siteID uuid.UUID) error {
	return mapPGError(queriesFor(ctx, r.q).RetirePublishedMapVersions(ctx, siteID))
}

func (r *MapRepository) MarkMapVersionPublished(ctx context.Context, siteID, versionID uuid.UUID) (domain.MapVersion, error) {
	row, err := queriesFor(ctx, r.q).MarkMapVersionPublished(ctx, sqlcdb.MarkMapVersionPublishedParams{
		ID:     versionID,
		SiteID: siteID,
	})
	if err != nil {
		return domain.MapVersion{}, mapPGError(err)
	}
	return toDomainMapVersion(row), nil
}

// -----------------------------------------------------------------------------
// SUB MAPS
// -----------------------------------------------------------------------------

func (r *MapRepository) UpsertSubMap(ctx context.Context, sm domain.SubMap) (domain.SubMap, error) {
	row, err := queriesFor(ctx, r.q).UpsertSubMap(ctx, sqlcdb.UpsertSubMapParams{
		ID:               sm.ID,
		SiteID:           sm.SiteID,
		AreaID:           toNullUUID(sm.AreaID),
		MapVersionID:     sm.MapVersionID,
		Code:             sm.Code,
		FloorNo:          int32(sm.FloorNo),
		CoordinateSystem: string(sm.CoordinateSystem),
		WidthMm:          int32(sm.WidthMM),
		HeightMm:         int32(sm.HeightMM),
		OriginXMm:        int32(sm.OriginXMM),
		OriginYMm:        int32(sm.OriginYMM),
		BackgroundUrl:    toPGText(sm.BackgroundURL),
		Attributes:       jsonOrEmpty(sm.Attributes),
		IsActive:         sm.IsActive,
	})
	if err != nil {
		return domain.SubMap{}, mapPGError(err)
	}
	return toDomainSubMap(row), nil
}

func (r *MapRepository) GetSubMapByID(ctx context.Context, id uuid.UUID) (domain.SubMap, error) {
	row, err := queriesFor(ctx, r.q).GetSubMapByID(ctx, id)
	if err != nil {
		return domain.SubMap{}, mapPGError(err)
	}
	return toDomainSubMap(row), nil
}

func (r *MapRepository) ListSubMapsByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.SubMap, error) {
	rows, err := queriesFor(ctx, r.q).ListSubMapsByVersion(ctx, mapVersionID)
	if err != nil {
		return nil, mapPGError(err)
	}
	out := make([]domain.SubMap, 0, len(rows))
	for _, row := range rows {
		out = append(out, toDomainSubMap(row))
	}
	return out, nil
}

func (r *MapRepository) DeleteSubMap(ctx context.Context, id uuid.UUID) error {
	return mapPGError(queriesFor(ctx, r.q).DeleteSubMap(ctx, id))
}

// -----------------------------------------------------------------------------
// NODES & EDGES
// -----------------------------------------------------------------------------

func (r *MapRepository) UpsertNode(ctx context.Context, n domain.Node) (domain.Node, error) {
	row, err := queriesFor(ctx, r.q).UpsertNode(ctx, sqlcdb.UpsertNodeParams{
		ID:                   n.ID,
		SubMapID:             n.SubMapID,
		Code:                 n.Code,
		X:                    int32(n.X),
		Y:                    int32(n.Y),
		Z:                    int32(n.Z),
		HeadingDeg:           n.HeadingDeg,
		PointType:            n.PointType,
		RequiredCapabilities: nonNilStrings(n.RequiredCapabilities),
		Attributes:           jsonOrEmpty(n.Attributes),
		IsEnabled:            n.IsEnabled,
	})
	if err != nil {
		return domain.Node{}, mapPGError(err)
	}
	return toDomainNode(row), nil
}

func (r *MapRepository) ListNodesByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.Node, error) {
	rows, err := queriesFor(ctx, r.q).ListNodesByVersion(ctx, mapVersionID)
	if err != nil {
		return nil, mapPGError(err)
	}
	out := make([]domain.Node, 0, len(rows))
	for _, row := range rows {
		out = append(out, toDomainNode(row))
	}
	return out, nil
}

func (r *MapRepository) DeleteNodeByID(ctx context.Context, id uuid.UUID) error {
	return mapPGError(queriesFor(ctx, r.q).DeleteNodeByID(ctx, id))
}

func (r *MapRepository) DeleteNodesBySubMap(ctx context.Context, subMapID uuid.UUID) error {
	return mapPGError(queriesFor(ctx, r.q).DeleteNodesBySubMap(ctx, subMapID))
}

func (r *MapRepository) UpsertEdge(ctx context.Context, e domain.Edge) (domain.Edge, error) {
	row, err := queriesFor(ctx, r.q).UpsertEdge(ctx, sqlcdb.UpsertEdgeParams{
		ID:                   e.ID,
		SubMapID:             e.SubMapID,
		FromNodeID:           e.FromNodeID,
		ToNodeID:             e.ToNodeID,
		EdgeType:             e.EdgeType,
		DistanceMm:           int32(e.DistanceMM),
		CostWeight:           int32(e.CostWeight),
		MaxVelocityMms:       toPGInt4(e.MaxVelocityMMS),
		LimitWeightKg:        toPGNumeric(e.LimitWeightKG),
		RequiredCapabilities: nonNilStrings(e.RequiredCapabilities),
		ControlPoints:        e.ControlPoints,
		Attributes:           jsonOrEmpty(e.Attributes),
		IsEnabled:            e.IsEnabled,
	})
	if err != nil {
		return domain.Edge{}, mapPGError(err)
	}
	return toDomainEdge(row), nil
}

func (r *MapRepository) ListEdgesByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.Edge, error) {
	rows, err := queriesFor(ctx, r.q).ListEdgesByVersion(ctx, mapVersionID)
	if err != nil {
		return nil, mapPGError(err)
	}
	out := make([]domain.Edge, 0, len(rows))
	for _, row := range rows {
		out = append(out, toDomainEdge(row))
	}
	return out, nil
}

func (r *MapRepository) DeleteEdgesBySubMap(ctx context.Context, subMapID uuid.UUID) error {
	return mapPGError(queriesFor(ctx, r.q).DeleteEdgesBySubMap(ctx, subMapID))
}

// -----------------------------------------------------------------------------
// STATIONS, TOPOLOGY LINKS & TRAFFIC ZONES
// -----------------------------------------------------------------------------

func (r *MapRepository) UpsertStation(ctx context.Context, st domain.Station) (domain.Station, error) {
	row, err := queriesFor(ctx, r.q).UpsertStation(ctx, sqlcdb.UpsertStationParams{
		ID:           st.ID,
		SiteID:       st.SiteID,
		AreaID:       st.AreaID,
		MapVersionID: st.MapVersionID,
		SubMapID:     toNullUUID(st.SubMapID),
		NodeID:       toNullUUID(st.NodeID),
		Code:         st.Code,
		StationType:  st.StationType,
		CarryMode:    st.CarryMode,
		Capacity:     int32(st.Capacity),
		Attributes:   jsonOrEmpty(st.Attributes),
		Status:       st.Status,
	})
	if err != nil {
		return domain.Station{}, mapPGError(err)
	}
	return toDomainStation(row), nil
}

func (r *MapRepository) ListStationsByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.Station, error) {
	rows, err := queriesFor(ctx, r.q).ListStationsByVersion(ctx, mapVersionID)
	if err != nil {
		return nil, mapPGError(err)
	}
	out := make([]domain.Station, 0, len(rows))
	for _, row := range rows {
		out = append(out, toDomainStation(row))
	}
	return out, nil
}

func (r *MapRepository) DeleteStationByID(ctx context.Context, id uuid.UUID) error {
	return mapPGError(queriesFor(ctx, r.q).DeleteStationByID(ctx, id))
}

func (r *MapRepository) DeleteStationsBySubMap(ctx context.Context, subMapID uuid.UUID) error {
	return mapPGError(queriesFor(ctx, r.q).DeleteStationsBySubMap(ctx, toNullUUID(&subMapID)))
}

func (r *MapRepository) UpsertTopologyLink(ctx context.Context, link domain.TopologyLink) (domain.TopologyLink, error) {
	row, err := queriesFor(ctx, r.q).UpsertTopologyLink(ctx, sqlcdb.UpsertTopologyLinkParams{
		ID:                   link.ID,
		MapVersionID:         link.MapVersionID,
		FromStationID:        link.FromStationID,
		ToStationID:          link.ToStationID,
		LinkType:             link.LinkType,
		RequiredCapabilities: nonNilStrings(link.RequiredCapabilities),
		TravelCostMs:         int32(link.TravelCostMS),
		Bidirectional:        link.Bidirectional,
		Attributes:           jsonOrEmpty(link.Attributes),
		IsEnabled:            link.IsEnabled,
	})
	if err != nil {
		return domain.TopologyLink{}, mapPGError(err)
	}
	return toDomainTopologyLink(row), nil
}

func (r *MapRepository) ListTopologyLinksByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.TopologyLink, error) {
	rows, err := queriesFor(ctx, r.q).ListTopologyLinksByVersion(ctx, mapVersionID)
	if err != nil {
		return nil, mapPGError(err)
	}
	out := make([]domain.TopologyLink, 0, len(rows))
	for _, row := range rows {
		out = append(out, toDomainTopologyLink(row))
	}
	return out, nil
}

func (r *MapRepository) GetTopologyLinkByID(ctx context.Context, id uuid.UUID) (domain.TopologyLink, error) {
	const query = `
SELECT id, map_version_id, from_station_id, to_station_id, link_type,
       required_capabilities, travel_cost_ms, bidirectional, attributes, is_enabled
FROM wcs.topology_links
WHERE id = $1
LIMIT 1`
	var row pgx.Row
	if tx, ok := txFromContext(ctx); ok {
		row = tx.QueryRow(ctx, query, id)
	} else {
		row = r.pool.QueryRow(ctx, query, id)
	}
	var out domain.TopologyLink
	if err := row.Scan(
		&out.ID, &out.MapVersionID, &out.FromStationID, &out.ToStationID, &out.LinkType,
		&out.RequiredCapabilities, &out.TravelCostMS, &out.Bidirectional, &out.Attributes, &out.IsEnabled,
	); err != nil {
		return domain.TopologyLink{}, mapPGError(err)
	}
	return out, nil
}

func (r *MapRepository) DeleteTopologyLink(ctx context.Context, id uuid.UUID) error {
	return mapPGError(queriesFor(ctx, r.q).DeleteTopologyLink(ctx, id))
}

func (r *MapRepository) UpsertTrafficZone(ctx context.Context, tz domain.TrafficZone) (domain.TrafficZone, error) {
	row, err := queriesFor(ctx, r.q).UpsertTrafficZone(ctx, sqlcdb.UpsertTrafficZoneParams{
		ID:           tz.ID,
		MapVersionID: tz.MapVersionID,
		SubMapID:     toNullUUID(tz.SubMapID),
		Code:         tz.Code,
		ZoneType:     string(tz.ZoneType),
		MaxDevices:   int32(tz.MaxDevices),
		NodeCodes:    nonNilStrings(tz.NodeCodes),
		Geometry:     jsonOrEmpty(tz.Geometry),
		IsLocked:     tz.IsLocked,
	})
	if err != nil {
		return domain.TrafficZone{}, mapPGError(err)
	}
	return toDomainTrafficZone(row), nil
}

func (r *MapRepository) GetTrafficZoneByID(ctx context.Context, id uuid.UUID) (domain.TrafficZone, error) {
	row, err := queriesFor(ctx, r.q).GetTrafficZoneByID(ctx, id)
	if err != nil {
		return domain.TrafficZone{}, mapPGError(err)
	}
	return toDomainTrafficZone(row), nil
}

func (r *MapRepository) SetTrafficZoneLock(ctx context.Context, id uuid.UUID, locked bool) (domain.TrafficZone, error) {
	const query = `
UPDATE wcs.traffic_zones
SET is_locked = $2
WHERE id = $1
RETURNING id, map_version_id, sub_map_id, code, zone_type, max_devices, node_codes, geometry, is_locked`
	var row pgx.Row
	if tx, ok := txFromContext(ctx); ok {
		row = tx.QueryRow(ctx, query, id, locked)
	} else {
		row = r.pool.QueryRow(ctx, query, id, locked)
	}
	var out sqlcdb.WcsTrafficZone
	if err := row.Scan(
		&out.ID, &out.MapVersionID, &out.SubMapID, &out.Code, &out.ZoneType,
		&out.MaxDevices, &out.NodeCodes, &out.Geometry, &out.IsLocked,
	); err != nil {
		return domain.TrafficZone{}, mapPGError(err)
	}
	return toDomainTrafficZone(out), nil
}

func (r *MapRepository) ListTrafficZonesByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.TrafficZone, error) {
	rows, err := queriesFor(ctx, r.q).ListTrafficZonesByVersion(ctx, mapVersionID)
	if err != nil {
		return nil, mapPGError(err)
	}
	out := make([]domain.TrafficZone, 0, len(rows))
	for _, row := range rows {
		out = append(out, toDomainTrafficZone(row))
	}
	return out, nil
}

func (r *MapRepository) DeleteTrafficZone(ctx context.Context, id uuid.UUID) error {
	return mapPGError(queriesFor(ctx, r.q).DeleteTrafficZone(ctx, id))
}

// -----------------------------------------------------------------------------
// LOCATION BINDINGS & ACCESS POINTS
// -----------------------------------------------------------------------------

// -----------------------------------------------------------------------------
// LOCATION CATALOG & BINDINGS
// -----------------------------------------------------------------------------

func (r *MapRepository) UpsertLocationCatalog(ctx context.Context, cat domain.LocationCatalog) (domain.LocationCatalog, error) {
	if cat.ID == uuid.Nil {
		cat.ID = uuid.New()
	}
	const query = `
INSERT INTO wcs.location_catalog (
	id, site_id, external_location_id, location_code, location_type, wms_enabled, catalog_revision, metadata, synced_at
) VALUES (
	$1, $2, $3, $4, $5, $6, $7, $8, NOW()
)
ON CONFLICT (site_id, external_location_id) DO UPDATE SET
	location_code    = EXCLUDED.location_code,
	location_type    = EXCLUDED.location_type,
	wms_enabled      = EXCLUDED.wms_enabled,
	catalog_revision = EXCLUDED.catalog_revision,
	metadata         = EXCLUDED.metadata,
	synced_at        = NOW()
RETURNING id, site_id, external_location_id, location_code, location_type, wms_enabled, catalog_revision, metadata, synced_at`

	var row pgx.Row
	if tx, ok := txFromContext(ctx); ok {
		row = tx.QueryRow(ctx, query, cat.ID, cat.SiteID, cat.ExternalLocationID, cat.LocationCode, string(cat.LocationType), cat.WMSEnabled, cat.CatalogRevision, jsonOrEmpty(cat.Metadata))
	} else {
		row = r.pool.QueryRow(ctx, query, cat.ID, cat.SiteID, cat.ExternalLocationID, cat.LocationCode, string(cat.LocationType), cat.WMSEnabled, cat.CatalogRevision, jsonOrEmpty(cat.Metadata))
	}

	var out domain.LocationCatalog
	var locType string
	var meta []byte
	if err := row.Scan(&out.ID, &out.SiteID, &out.ExternalLocationID, &out.LocationCode, &locType, &out.WMSEnabled, &out.CatalogRevision, &meta, &out.SyncedAt); err != nil {
		return domain.LocationCatalog{}, mapPGError(err)
	}
	out.LocationType = domain.LocationType(locType)
	out.Metadata = meta
	return out, nil
}

func (r *MapRepository) ListLocationCatalogBySite(ctx context.Context, siteID uuid.UUID) ([]domain.LocationCatalog, error) {
	const query = `
SELECT id, site_id, external_location_id, location_code, location_type, wms_enabled, catalog_revision, metadata, synced_at
FROM wcs.location_catalog
WHERE site_id = $1
ORDER BY location_code ASC`

	var (
		rows pgx.Rows
		err  error
	)
	if tx, ok := txFromContext(ctx); ok {
		rows, err = tx.Query(ctx, query, siteID)
	} else {
		rows, err = r.pool.Query(ctx, query, siteID)
	}
	if err != nil {
		return nil, mapPGError(err)
	}
	defer rows.Close()

	var out []domain.LocationCatalog
	for rows.Next() {
		var item domain.LocationCatalog
		var locType string
		var meta []byte
		if err := rows.Scan(
			&item.ID,
			&item.SiteID,
			&item.ExternalLocationID,
			&item.LocationCode,
			&locType,
			&item.WMSEnabled,
			&item.CatalogRevision,
			&meta,
			&item.SyncedAt,
		); err != nil {
			return nil, mapPGError(err)
		}
		item.LocationType = domain.LocationType(locType)
		item.Metadata = meta
		out = append(out, item)
	}
	return out, rows.Err()
}

func (r *MapRepository) PairLocationBindingsByCatalog(ctx context.Context, siteID, catalogID uuid.UUID, externalLocationID, locationCode string, physicalSlotRef *string) (int64, error) {
	// Only mutate DRAFT map versions; PUBLISHED and RETIRED versions are strictly immutable.
	// Runtime and ExportMapForWMS resolve latest WMS external_location_id via wcs.location_catalog.
	const clearStale = `
UPDATE wcs.location_bindings lb
SET catalog_id = NULL, external_location_id = NULL, updated_at = NOW()
FROM wcs.map_versions mv
WHERE lb.map_version_id = mv.id
  AND mv.status = 'DRAFT'
  AND lb.site_id = $1
  AND lb.external_location_id = $2
  AND lb.location_code <> $3
  AND ($4::text IS NULL OR lb.physical_slot_ref <> $4::text)`

	const pairSQL = `
UPDATE wcs.location_bindings lb
SET catalog_id = $2,
    external_location_id = $3,
    updated_at = NOW()
FROM wcs.map_versions mv
WHERE lb.map_version_id = mv.id
  AND lb.site_id = $1
  AND mv.status = 'DRAFT'
  AND (
    ($5::text IS NOT NULL AND $5::text <> '' AND lb.physical_slot_ref = $5::text)
    OR lb.location_code = $4
  )`

	var physArg any
	if physicalSlotRef != nil && *physicalSlotRef != "" {
		physArg = *physicalSlotRef
	}

	if tx, ok := txFromContext(ctx); ok {
		if _, err := tx.Exec(ctx, clearStale, siteID, externalLocationID, locationCode, physArg); err != nil {
			return 0, mapPGError(err)
		}
		tag, err := tx.Exec(ctx, pairSQL, siteID, catalogID, externalLocationID, locationCode, physArg)
		if err != nil {
			return 0, mapPGError(err)
		}
		return tag.RowsAffected(), nil
	}
	if _, err := r.pool.Exec(ctx, clearStale, siteID, externalLocationID, locationCode, physArg); err != nil {
		return 0, mapPGError(err)
	}
	tag, err := r.pool.Exec(ctx, pairSQL, siteID, catalogID, externalLocationID, locationCode, physArg)
	if err != nil {
		return 0, mapPGError(err)
	}
	return tag.RowsAffected(), nil
}

func (r *MapRepository) UpsertLocationBinding(ctx context.Context, b domain.LocationBinding) (domain.LocationBinding, error) {
	// If a binding with the same (map_version_id, physical_slot_ref) exists (e.g., user renamed location_code
	// on a DRAFT), update it in place first so UUID and WMS pairing are preserved without unique violation.
	const updateByPhys = `
UPDATE wcs.location_bindings
SET catalog_id           = COALESCE($3, catalog_id),
    external_location_id = COALESCE($4, external_location_id),
    location_code        = $5,
    location_type        = $6,
    binding_type         = $7,
    area_id              = $8,
    lane_code            = $9,
    depth_index          = $10,
    device_address       = $11,
    max_weight_kg        = $12,
    is_enabled           = $13,
    updated_at           = NOW()
WHERE map_version_id = $1
  AND physical_slot_ref = $2
RETURNING id, site_id, map_version_id, catalog_id, external_location_id,
          location_code, location_type, binding_type, physical_slot_ref,
          area_id, lane_code, depth_index, device_address, max_weight_kg, is_enabled, updated_at`

	var updRow pgx.Row
	if tx, ok := txFromContext(ctx); ok {
		updRow = tx.QueryRow(ctx, updateByPhys,
			b.MapVersionID, b.PhysicalSlotRef, toNullUUID(b.CatalogID), toPGText(b.ExternalLocationID),
			b.LocationCode, string(b.LocationType), string(b.BindingType), b.AreaID,
			toPGText(b.LaneCode), b.DepthIndex, jsonOrEmpty(b.DeviceAddress), toPGNumeric(b.MaxWeightKG), b.IsEnabled,
		)
	} else {
		updRow = r.pool.QueryRow(ctx, updateByPhys,
			b.MapVersionID, b.PhysicalSlotRef, toNullUUID(b.CatalogID), toPGText(b.ExternalLocationID),
			b.LocationCode, string(b.LocationType), string(b.BindingType), b.AreaID,
			toPGText(b.LaneCode), b.DepthIndex, jsonOrEmpty(b.DeviceAddress), toPGNumeric(b.MaxWeightKG), b.IsEnabled,
		)
	}
	var updated sqlcdb.WcsLocationBinding
	if err := updRow.Scan(
		&updated.ID, &updated.SiteID, &updated.MapVersionID, &updated.CatalogID, &updated.ExternalLocationID,
		&updated.LocationCode, &updated.LocationType, &updated.BindingType, &updated.PhysicalSlotRef,
		&updated.AreaID, &updated.LaneCode, &updated.DepthIndex, &updated.DeviceAddress, &updated.MaxWeightKg,
		&updated.IsEnabled, &updated.UpdatedAt,
	); err == nil {
		return toDomainLocationBinding(updated), nil
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return domain.LocationBinding{}, mapPGError(err)
	}

	row, err := queriesFor(ctx, r.q).UpsertLocationBinding(ctx, sqlcdb.UpsertLocationBindingParams{
		ID:                 b.ID,
		SiteID:             b.SiteID,
		MapVersionID:       b.MapVersionID,
		CatalogID:          toNullUUID(b.CatalogID),
		ExternalLocationID: toPGText(b.ExternalLocationID),
		LocationCode:       b.LocationCode,
		LocationType:       string(b.LocationType),
		BindingType:        string(b.BindingType),
		PhysicalSlotRef:    b.PhysicalSlotRef,
		AreaID:             b.AreaID,
		LaneCode:           toPGText(b.LaneCode),
		DepthIndex:         b.DepthIndex,
		DeviceAddress:      jsonOrEmpty(b.DeviceAddress),
		MaxWeightKg:        toPGNumeric(b.MaxWeightKG),
		IsEnabled:          b.IsEnabled,
	})
	if err != nil {
		return domain.LocationBinding{}, mapPGError(err)
	}
	return toDomainLocationBinding(row), nil
}

func (r *MapRepository) ListLocationBindingsByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.LocationBinding, error) {
	rows, err := queriesFor(ctx, r.q).ListLocationBindingsByVersion(ctx, mapVersionID)
	if err != nil {
		return nil, mapPGError(err)
	}
	out := make([]domain.LocationBinding, 0, len(rows))
	for _, row := range rows {
		out = append(out, toDomainLocationBinding(row))
	}
	return out, nil
}

func (r *MapRepository) DeleteLocationBindingByID(ctx context.Context, id uuid.UUID) error {
	return mapPGError(queriesFor(ctx, r.q).DeleteLocationBindingByID(ctx, id))
}

func (r *MapRepository) DeleteLocationBindingsBySubMap(ctx context.Context, subMapID uuid.UUID) error {
	// Only delete bindings exclusive to this sub_map (no access points on any other sub_map).
	const query = `
DELETE FROM wcs.location_bindings lb
WHERE EXISTS (
    SELECT 1 FROM wcs.binding_access_points bap
    WHERE bap.binding_id = lb.id AND bap.sub_map_id = $1
)
AND NOT EXISTS (
    SELECT 1 FROM wcs.binding_access_points bap2
    WHERE bap2.binding_id = lb.id AND (bap2.sub_map_id IS NULL OR bap2.sub_map_id <> $1)
)`
	if tx, ok := txFromContext(ctx); ok {
		_, err := tx.Exec(ctx, query, subMapID)
		return mapPGError(err)
	}
	_, err := r.pool.Exec(ctx, query, subMapID)
	return mapPGError(err)
}

func (r *MapRepository) InsertBindingAccessPoint(ctx context.Context, ap domain.BindingAccessPoint) (domain.BindingAccessPoint, error) {
	row, err := queriesFor(ctx, r.q).InsertBindingAccessPoint(ctx, sqlcdb.InsertBindingAccessPointParams{
		ID:                   ap.ID,
		BindingID:            ap.BindingID,
		SubMapID:             toNullUUID(ap.SubMapID),
		AccessNodeID:         toNullUUID(ap.AccessNodeID),
		StationID:            toNullUUID(ap.StationID),
		Operation:            ap.Operation,
		ApproachDir:          ap.ApproachDir,
		DeviceClass:          toPGText(ap.DeviceClass),
		RequiredCapabilities: nonNilStrings(ap.RequiredCapabilities),
		Priority:             ap.Priority,
		IsEnabled:            ap.IsEnabled,
	})
	if err != nil {
		return domain.BindingAccessPoint{}, mapPGError(err)
	}
	return toDomainAccessPoint(row), nil
}

func (r *MapRepository) ListBindingAccessPointsByVersion(ctx context.Context, mapVersionID uuid.UUID) ([]domain.BindingAccessPoint, error) {
	rows, err := queriesFor(ctx, r.q).ListBindingAccessPointsByVersion(ctx, mapVersionID)
	if err != nil {
		return nil, mapPGError(err)
	}
	out := make([]domain.BindingAccessPoint, 0, len(rows))
	for _, row := range rows {
		out = append(out, toDomainAccessPoint(row))
	}
	return out, nil
}

func (r *MapRepository) DeleteBindingAccessPointsBySubMap(ctx context.Context, subMapID uuid.UUID) error {
	return mapPGError(queriesFor(ctx, r.q).DeleteBindingAccessPointsBySubMap(ctx, toNullUUID(&subMapID)))
}

// -----------------------------------------------------------------------------
// MAPPERS
// -----------------------------------------------------------------------------

func toDomainSite(row sqlcdb.WcsSite) domain.Site {
	return domain.Site{
		ID:             row.ID,
		ExternalSiteID: textPtr(row.ExternalSiteID),
		SiteCode:       row.SiteCode,
		Name:           row.Name,
		Environment:    domain.SiteEnvironment(row.Environment),
		Mode:           domain.SiteMode(row.Mode),
		Status:         row.Status,
		CreatedAt:      row.CreatedAt.Time,
		UpdatedAt:      row.UpdatedAt.Time,
	}
}

func toDomainArea(row sqlcdb.WcsOperationalArea) domain.OperationalArea {
	return domain.OperationalArea{
		ID:               row.ID,
		SiteID:           row.SiteID,
		Code:             row.Code,
		Name:             row.Name,
		AreaType:         domain.AreaType(row.AreaType),
		DispatchOwner:    domain.DispatchOwner(row.DispatchOwner),
		WorkflowStrategy: textPtr(row.WorkflowStrategy),
		Attributes:       row.Attributes,
		CreatedAt:        row.CreatedAt.Time,
	}
}

func toDomainMapVersion(row sqlcdb.WcsMapVersion) domain.MapVersion {
	return domain.MapVersion{
		ID:              row.ID,
		SiteID:          row.SiteID,
		Revision:        row.Revision,
		CatalogRevision: row.CatalogRevision,
		Status:          domain.MapVersionStatus(row.Status),
		PublishedAt:     timePtr(row.PublishedAt),
		CreatedAt:       row.CreatedAt.Time,
	}
}

func toDomainSubMap(row sqlcdb.WcsSubMap) domain.SubMap {
	return domain.SubMap{
		ID:               row.ID,
		SiteID:           row.SiteID,
		AreaID:           nullUUIDPtr(row.AreaID),
		MapVersionID:     row.MapVersionID,
		Code:             row.Code,
		FloorNo:          int(row.FloorNo),
		CoordinateSystem: domain.CoordinateSystem(row.CoordinateSystem),
		WidthMM:          int(row.WidthMm),
		HeightMM:         int(row.HeightMm),
		OriginXMM:        int(row.OriginXMm),
		OriginYMM:        int(row.OriginYMm),
		BackgroundURL:    textPtr(row.BackgroundUrl),
		Attributes:       row.Attributes,
		IsActive:         row.IsActive,
		CreatedAt:        row.CreatedAt.Time,
	}
}

func toDomainNode(row sqlcdb.WcsNode) domain.Node {
	return domain.Node{
		ID:                   row.ID,
		SubMapID:             row.SubMapID,
		Code:                 row.Code,
		X:                    int(row.X),
		Y:                    int(row.Y),
		Z:                    int(row.Z),
		HeadingDeg:           row.HeadingDeg,
		PointType:            row.PointType,
		RequiredCapabilities: row.RequiredCapabilities,
		Attributes:           row.Attributes,
		IsEnabled:            row.IsEnabled,
	}
}

func toDomainEdge(row sqlcdb.WcsEdge) domain.Edge {
	return domain.Edge{
		ID:                   row.ID,
		SubMapID:             row.SubMapID,
		FromNodeID:           row.FromNodeID,
		ToNodeID:             row.ToNodeID,
		EdgeType:             row.EdgeType,
		DistanceMM:           int(row.DistanceMm),
		CostWeight:           int(row.CostWeight),
		MaxVelocityMMS:       int4Ptr(row.MaxVelocityMms),
		LimitWeightKG:        numericPtr(row.LimitWeightKg),
		RequiredCapabilities: row.RequiredCapabilities,
		ControlPoints:        row.ControlPoints,
		Attributes:           row.Attributes,
		IsEnabled:            row.IsEnabled,
	}
}

func toDomainStation(row sqlcdb.WcsStation) domain.Station {
	return domain.Station{
		ID:           row.ID,
		SiteID:       row.SiteID,
		AreaID:       row.AreaID,
		MapVersionID: row.MapVersionID,
		SubMapID:     nullUUIDPtr(row.SubMapID),
		NodeID:       nullUUIDPtr(row.NodeID),
		Code:         row.Code,
		StationType:  row.StationType,
		CarryMode:    row.CarryMode,
		Capacity:     int(row.Capacity),
		Attributes:   row.Attributes,
		Status:       row.Status,
	}
}

func toDomainTopologyLink(row sqlcdb.WcsTopologyLink) domain.TopologyLink {
	return domain.TopologyLink{
		ID:                   row.ID,
		MapVersionID:         row.MapVersionID,
		FromStationID:        row.FromStationID,
		ToStationID:          row.ToStationID,
		LinkType:             row.LinkType,
		RequiredCapabilities: row.RequiredCapabilities,
		TravelCostMS:         int(row.TravelCostMs),
		Bidirectional:        row.Bidirectional,
		Attributes:           row.Attributes,
		IsEnabled:            row.IsEnabled,
	}
}

func toDomainTrafficZone(row sqlcdb.WcsTrafficZone) domain.TrafficZone {
	return domain.TrafficZone{
		ID:           row.ID,
		MapVersionID: row.MapVersionID,
		SubMapID:     nullUUIDPtr(row.SubMapID),
		Code:         row.Code,
		ZoneType:     domain.TrafficZoneType(row.ZoneType),
		MaxDevices:   int(row.MaxDevices),
		NodeCodes:    row.NodeCodes,
		Geometry:     row.Geometry,
		IsLocked:     row.IsLocked,
	}
}

func toDomainLocationBinding(row sqlcdb.WcsLocationBinding) domain.LocationBinding {
	return domain.LocationBinding{
		ID:                 row.ID,
		SiteID:             row.SiteID,
		MapVersionID:       row.MapVersionID,
		CatalogID:          nullUUIDPtr(row.CatalogID),
		ExternalLocationID: textPtr(row.ExternalLocationID),
		LocationCode:       row.LocationCode,
		LocationType:       domain.LocationType(row.LocationType),
		BindingType:        domain.BindingType(row.BindingType),
		PhysicalSlotRef:    row.PhysicalSlotRef,
		AreaID:             row.AreaID,
		LaneCode:           textPtr(row.LaneCode),
		DepthIndex:         row.DepthIndex,
		DeviceAddress:      row.DeviceAddress,
		MaxWeightKG:        numericPtr(row.MaxWeightKg),
		IsEnabled:          row.IsEnabled,
		UpdatedAt:          row.UpdatedAt.Time,
	}
}

func toDomainAccessPoint(row sqlcdb.WcsBindingAccessPoint) domain.BindingAccessPoint {
	return domain.BindingAccessPoint{
		ID:                   row.ID,
		BindingID:            row.BindingID,
		SubMapID:             nullUUIDPtr(row.SubMapID),
		AccessNodeID:         nullUUIDPtr(row.AccessNodeID),
		StationID:            nullUUIDPtr(row.StationID),
		Operation:            row.Operation,
		ApproachDir:          row.ApproachDir,
		DeviceClass:          textPtr(row.DeviceClass),
		RequiredCapabilities: row.RequiredCapabilities,
		Priority:             row.Priority,
		IsEnabled:            row.IsEnabled,
	}
}

func textPtr(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	s := t.String
	return &s
}

func toPGText(s *string) pgtype.Text {
	if s == nil || *s == "" {
		return pgtype.Text{Valid: false}
	}
	return pgtype.Text{String: *s, Valid: true}
}

func timePtr(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	v := t.Time
	return &v
}

func toPGTimestamptz(t *time.Time) pgtype.Timestamptz {
	if t == nil {
		return pgtype.Timestamptz{Valid: false}
	}
	return pgtype.Timestamptz{Time: *t, Valid: true}
}

func nullUUIDPtr(u uuid.NullUUID) *uuid.UUID {
	if !u.Valid {
		return nil
	}
	v := u.UUID
	return &v
}

func toNullUUID(u *uuid.UUID) uuid.NullUUID {
	if u == nil {
		return uuid.NullUUID{Valid: false}
	}
	return uuid.NullUUID{UUID: *u, Valid: true}
}

func int4Ptr(v pgtype.Int4) *int {
	if !v.Valid {
		return nil
	}
	i := int(v.Int32)
	return &i
}

func toPGInt4(v *int) pgtype.Int4 {
	if v == nil {
		return pgtype.Int4{Valid: false}
	}
	return pgtype.Int4{Int32: int32(*v), Valid: true}
}

func numericPtr(n pgtype.Numeric) *float64 {
	if !n.Valid {
		return nil
	}
	f, err := n.Float64Value()
	if err != nil || !f.Valid {
		return nil
	}
	v := f.Float64
	return &v
}

func toPGNumeric(f *float64) pgtype.Numeric {
	if f == nil {
		return pgtype.Numeric{Valid: false}
	}
	var n pgtype.Numeric
	_ = n.Scan(fmt.Sprintf("%.2f", *f))
	return n
}

func jsonOrEmpty(raw json.RawMessage) []byte {
	if len(raw) == 0 {
		return []byte("{}")
	}
	return raw
}

func nonNilStrings(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

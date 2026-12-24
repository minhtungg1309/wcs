package httpadapter

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"go.uber.org/zap"

	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/integration/http/response"
	"warehouse_wcs/internal/mapspace"
)

func parseUUIDParam(c *gin.Context, name string) (uuid.UUID, bool) {
	raw := c.Param(name)
	id, err := uuid.Parse(raw)
	if err != nil {
		response.Error(c, http.StatusBadRequest, "invalid uuid parameter: "+name)
		return uuid.Nil, false
	}
	return id, true
}

// handleUpsertSite godoc
// @Summary      Create or update site
// @Description  Create or update a warehouse site in WCS (standalone via site_code; external_site_id optional)
// @Tags         Map · Sites
// @Accept       json
// @Produce      json
// @Param        body body mapspace.UpsertSiteInput true "Site payload"
// @Success      200 {object} response.Envelope
// @Failure      400 {object} response.Envelope
// @Router       /sites [post]
func (s *Server) handleUpsertSite(c *gin.Context) {
	var in mapspace.UpsertSiteInput
	if err := c.ShouldBindJSON(&in); err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	site, err := s.mapSvc.UpsertSite(c.Request.Context(), in)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, site)
}

// handleDeleteSite godoc
// @Summary      Delete site
// @Tags         Map · Sites
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Success      200 {object} response.Envelope
// @Router       /sites/{site_id} [delete]
func (s *Server) handleDeleteSite(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	if err := s.mapSvc.DeleteSite(c.Request.Context(), siteID); err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"deleted": true})
}

// handleListAreas godoc
// @Summary      List operational areas of a site
// @Tags         Map · Areas
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Success      200 {object} response.Envelope
// @Router       /sites/{site_id}/areas [get]
func (s *Server) handleListAreas(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	areas, err := s.mapSvc.ListOperationalAreas(c.Request.Context(), siteID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"areas": areas})
}

// handleUpsertArea godoc
// @Summary      Create or update operational area
// @Tags         Map · Areas
// @Accept       json
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Param        body body mapspace.UpsertAreaInput true "Area payload"
// @Success      200 {object} response.Envelope
// @Router       /sites/{site_id}/areas [post]
func (s *Server) handleUpsertArea(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	var in mapspace.UpsertAreaInput
	if err := c.ShouldBindJSON(&in); err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	area, err := s.mapSvc.UpsertOperationalArea(c.Request.Context(), siteID, in)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, area)
}

// handleDeleteArea godoc
// @Summary      Delete operational area
// @Tags         Map · Areas
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Param        area_id path string true "Area UUID"
// @Success      200 {object} response.Envelope
// @Router       /sites/{site_id}/areas/{area_id} [delete]
func (s *Server) handleDeleteArea(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	areaID, ok := parseUUIDParam(c, "area_id")
	if !ok {
		return
	}
	if err := s.mapSvc.DeleteOperationalArea(c.Request.Context(), siteID, areaID); err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"deleted": true})
}

// handleListMapVersions godoc
// @Summary      List map versions of a site
// @Tags         Map · Versions
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Success      200 {object} response.Envelope
// @Router       /sites/{site_id}/map-versions [get]
func (s *Server) handleListMapVersions(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	versions, err := s.mapSvc.ListMapVersions(c.Request.Context(), siteID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"versions": versions})
}

type createDraftMapVersionRequest struct {
	CloneFromVersionID *uuid.UUID `json:"clone_from_version_id,omitempty"`
}

// handleCreateDraftMapVersion godoc
// @Summary      Create new DRAFT map version (optionally cloned from an existing version)
// @Tags         Map · Versions
// @Accept       json
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Param        body body createDraftMapVersionRequest false "Optional clone source"
// @Success      201 {object} response.Envelope
// @Router       /sites/{site_id}/map-versions [post]
func (s *Server) handleCreateDraftMapVersion(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	var req createDraftMapVersionRequest
	if c.Request.ContentLength > 0 {
		if err := c.ShouldBindJSON(&req); err != nil {
			response.Error(c, http.StatusBadRequest, err.Error())
			return
		}
	}
	if req.CloneFromVersionID != nil {
		mv, err := s.mapSvc.CloneDraftMapVersion(c.Request.Context(), siteID, *req.CloneFromVersionID)
		if err != nil {
			response.DomainError(c, err)
			return
		}
		response.Created(c, mv)
		return
	}
	mv, err := s.mapSvc.CreateDraftMapVersion(c.Request.Context(), siteID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.Created(c, mv)
}

// handleGetVersionSnapshot godoc
// @Summary      Get full snapshot of a map version
// @Description  Returns site, version, areas, sub_maps, nodes, edges, stations, topology_links, bindings and access points
// @Tags         Map · Versions
// @Produce      json
// @Param        version_id path string true "MapVersion UUID"
// @Success      200 {object} response.Envelope
// @Router       /map-versions/{version_id}/snapshot [get]
func (s *Server) handleGetVersionSnapshot(c *gin.Context) {
	versionID, ok := parseUUIDParam(c, "version_id")
	if !ok {
		return
	}
	snap, err := s.mapSvc.GetVersionSnapshot(c.Request.Context(), versionID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, snap)
}

// handleValidateMapVersion godoc
// @Summary      Validate map version readiness
// @Tags         Map · Versions
// @Produce      json
// @Param        version_id path string true "MapVersion UUID"
// @Success      200 {object} response.Envelope
// @Router       /map-versions/{version_id}/validate [post]
func (s *Server) handleValidateMapVersion(c *gin.Context) {
	versionID, ok := parseUUIDParam(c, "version_id")
	if !ok {
		return
	}
	report, err := s.mapSvc.ValidateMapVersion(c.Request.Context(), versionID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, report)
}

// handlePublishMapVersion godoc
// @Summary      Publish map version (atomically retires previous published version)
// @Tags         Map · Versions
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Param        version_id path string true "MapVersion UUID"
// @Success      200 {object} response.Envelope
// @Failure      400 {object} response.Envelope
// @Router       /sites/{site_id}/map-versions/{version_id}/publish [post]
func (s *Server) handlePublishMapVersion(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	versionID, ok := parseUUIDParam(c, "version_id")
	if !ok {
		return
	}
	mv, report, err := s.mapSvc.PublishMapVersion(c.Request.Context(), siteID, versionID)
	if err != nil {
		c.JSON(http.StatusBadRequest, response.Envelope{
			Code:    http.StatusBadRequest,
			Message: err.Error(),
			Data:    report,
		})
		return
	}
	if s.opts.WMSWebhookURL != "" {
		go s.notifyMapPublished(siteID, mv)
	}
	response.OK(c, gin.H{"version": mv, "validation": report})
}

func (s *Server) notifyMapPublished(siteID uuid.UUID, mv domain.MapVersion) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	site, err := s.mapSvc.GetSiteByID(ctx, siteID)
	if err != nil {
		s.log.Warn("webhook map.published: failed to load site", zap.Error(err))
		return
	}
	payload := map[string]any{
		"event":            "map.published",
		"site_id":          site.ID.String(),
		"site_code":        site.SiteCode,
		"external_site_id": site.ExternalSiteID,
		"map_version_id":   mv.ID.String(),
		"map_revision":     mv.Revision,
		"published_at":     mv.PublishedAt,
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.opts.WMSWebhookURL, bytes.NewReader(body))
	if err != nil {
		return
	}
	req.Header.Set("Content-Type", "application/json")
	if s.opts.WMSWebhookSecret != "" {
		mac := hmac.New(sha256.New, []byte(s.opts.WMSWebhookSecret))
		mac.Write(body)
		req.Header.Set("X-WCS-Signature", "sha256="+hex.EncodeToString(mac.Sum(nil)))
	}
	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		s.log.Warn("webhook map.published: delivery failed (WMS may be offline)",
			zap.String("url", s.opts.WMSWebhookURL),
			zap.String("site_code", site.SiteCode),
			zap.Int64("map_revision", mv.Revision),
			zap.Error(err),
		)
		return
	}
	defer resp.Body.Close()
	s.log.Info("webhook map.published delivered",
		zap.String("url", s.opts.WMSWebhookURL),
		zap.String("site_code", site.SiteCode),
		zap.Int64("map_revision", mv.Revision),
		zap.Int("status_code", resp.StatusCode),
	)
}

// handleSeedTowerM1 godoc
// @Summary      Seed Steel Plate Tower M1 10-floor top-down grid template into DRAFT version
// @Tags         Map · Versions
// @Produce      json
// @Param        version_id path string true "MapVersion UUID (must be DRAFT)"
// @Success      200 {object} response.Envelope
// @Router       /map-versions/{version_id}/seed-tower-m1 [post]
func (s *Server) handleSeedTowerM1(c *gin.Context) {
	versionID, ok := parseUUIDParam(c, "version_id")
	if !ok {
		return
	}
	snap, err := s.mapSvc.SeedSteelPlateM1Template(c.Request.Context(), versionID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, snap)
}

// handleUpsertSubMap godoc
// @Summary      Create or update floor sub-map in DRAFT version
// @Tags         Map · SubMaps
// @Accept       json
// @Produce      json
// @Param        version_id path string true "MapVersion UUID"
// @Param        body body mapspace.UpsertSubMapInput true "SubMap payload"
// @Success      200 {object} response.Envelope
// @Router       /map-versions/{version_id}/sub-maps [post]
func (s *Server) handleUpsertSubMap(c *gin.Context) {
	versionID, ok := parseUUIDParam(c, "version_id")
	if !ok {
		return
	}
	var in mapspace.UpsertSubMapInput
	if err := c.ShouldBindJSON(&in); err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	sm, err := s.mapSvc.UpsertSubMap(c.Request.Context(), versionID, in)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, sm)
}

// handleDeleteSubMap godoc
// @Summary      Delete floor sub-map from DRAFT version
// @Tags         Map · SubMaps
// @Produce      json
// @Param        sub_map_id path string true "SubMap UUID"
// @Success      200 {object} response.Envelope
// @Router       /sub-maps/{sub_map_id} [delete]
func (s *Server) handleDeleteSubMap(c *gin.Context) {
	subMapID, ok := parseUUIDParam(c, "sub_map_id")
	if !ok {
		return
	}
	if err := s.mapSvc.DeleteSubMap(c.Request.Context(), subMapID); err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"deleted": true})
}

// handleSaveSubMapLayout godoc
// @Summary      Atomically save nodes, edges, stations and location bindings of a floor sub-map
// @Tags         Map · SubMaps
// @Accept       json
// @Produce      json
// @Param        sub_map_id path string true "SubMap UUID"
// @Param        body body mapspace.SaveSubMapLayoutInput true "Floor layout payload"
// @Success      200 {object} response.Envelope
// @Router       /sub-maps/{sub_map_id}/layout [put]
func (s *Server) handleSaveSubMapLayout(c *gin.Context) {
	subMapID, ok := parseUUIDParam(c, "sub_map_id")
	if !ok {
		return
	}
	var in mapspace.SaveSubMapLayoutInput
	if err := c.ShouldBindJSON(&in); err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.mapSvc.SaveSubMapLayout(c.Request.Context(), subMapID, in); err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"saved": true})
}

// handleUpsertTopologyLink godoc
// @Summary      Create or update cross-floor / cross-area topology link
// @Tags         Map · Topology
// @Accept       json
// @Produce      json
// @Param        version_id path string true "MapVersion UUID"
// @Param        body body mapspace.UpsertTopologyLinkInput true "TopologyLink payload"
// @Success      200 {object} response.Envelope
// @Router       /map-versions/{version_id}/topology-links [post]
func (s *Server) handleUpsertTopologyLink(c *gin.Context) {
	versionID, ok := parseUUIDParam(c, "version_id")
	if !ok {
		return
	}
	var in mapspace.UpsertTopologyLinkInput
	if err := c.ShouldBindJSON(&in); err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	link, err := s.mapSvc.UpsertTopologyLink(c.Request.Context(), versionID, in)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, link)
}

// handleDeleteTopologyLink godoc
// @Summary      Delete topology link
// @Tags         Map · Topology
// @Produce      json
// @Param        link_id path string true "TopologyLink UUID"
// @Success      200 {object} response.Envelope
// @Router       /topology-links/{link_id} [delete]
func (s *Server) handleDeleteTopologyLink(c *gin.Context) {
	linkID, ok := parseUUIDParam(c, "link_id")
	if !ok {
		return
	}
	if err := s.mapSvc.DeleteTopologyLink(c.Request.Context(), linkID); err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"deleted": true})
}

// handleListTrafficZones godoc
// @Summary      List traffic zones in a map version
// @Tags         Map · Traffic Zones
// @Produce      json
// @Param        version_id path string true "MapVersion UUID"
// @Success      200 {object} response.Envelope
// @Router       /map-versions/{version_id}/traffic-zones [get]
func (s *Server) handleListTrafficZones(c *gin.Context) {
	versionID, ok := parseUUIDParam(c, "version_id")
	if !ok {
		return
	}
	zones, err := s.mapSvc.ListTrafficZones(c.Request.Context(), versionID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"traffic_zones": zones})
}

// handleUpsertTrafficZone godoc
// @Summary      Create or update traffic zone in DRAFT map version
// @Tags         Map · Traffic Zones
// @Accept       json
// @Produce      json
// @Param        version_id path string true "MapVersion UUID"
// @Param        body body mapspace.UpsertTrafficZoneInput true "TrafficZone payload"
// @Success      200 {object} response.Envelope
// @Router       /map-versions/{version_id}/traffic-zones [post]
func (s *Server) handleUpsertTrafficZone(c *gin.Context) {
	versionID, ok := parseUUIDParam(c, "version_id")
	if !ok {
		return
	}
	var in mapspace.UpsertTrafficZoneInput
	if err := c.ShouldBindJSON(&in); err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	tz, err := s.mapSvc.UpsertTrafficZone(c.Request.Context(), versionID, in)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, tz)
}

// handleSetTrafficZoneLock godoc
// @Summary      Toggle runtime is_locked on a traffic zone (allowed on DRAFT and PUBLISHED versions)
// @Tags         Map · Traffic Zones
// @Accept       json
// @Produce      json
// @Param        zone_id path string true "TrafficZone UUID"
// @Success      200 {object} response.Envelope
// @Router       /traffic-zones/{zone_id}/lock [patch]
func (s *Server) handleSetTrafficZoneLock(c *gin.Context) {
	zoneID, ok := parseUUIDParam(c, "zone_id")
	if !ok {
		return
	}
	var body struct {
		IsLocked bool `json:"is_locked"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	tz, err := s.mapSvc.SetTrafficZoneLock(c.Request.Context(), zoneID, body.IsLocked)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, tz)
}

// handleDeleteTrafficZone godoc
// @Summary      Delete traffic zone from DRAFT map version
// @Tags         Map · Traffic Zones
// @Produce      json
// @Param        zone_id path string true "TrafficZone UUID"
// @Success      200 {object} response.Envelope
// @Router       /traffic-zones/{zone_id} [delete]
func (s *Server) handleDeleteTrafficZone(c *gin.Context) {
	zoneID, ok := parseUUIDParam(c, "zone_id")
	if !ok {
		return
	}
	if err := s.mapSvc.DeleteTrafficZone(c.Request.Context(), zoneID); err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"deleted": true})
}

// handleExportLocations godoc
// @Summary      Export location catalog from WCS map for WMS consumption
// @Tags         Map · Locations
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Param        version_id query string false "Optional MapVersion UUID (defaults to PUBLISHED)"
// @Success      200 {object} response.Envelope
// @Router       /sites/{site_id}/locations/export [get]
func (s *Server) handleExportLocations(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	var verPtr *uuid.UUID
	if raw := c.Query("version_id"); raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			response.Error(c, http.StatusBadRequest, "invalid version_id query parameter")
			return
		}
		verPtr = &id
	}
	res, err := s.mapSvc.ExportLocations(c.Request.Context(), siteID, verPtr)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, res)
}

// handleExportMap godoc
// @Summary      Export structured map (areas + locations) for WMS consumption
// @Tags         Map · Locations
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Param        version_id query string false "Optional MapVersion UUID (defaults to PUBLISHED)"
// @Success      200 {object} response.Envelope
// @Router       /sites/{site_id}/map/export [get]
func (s *Server) handleExportMap(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	var verPtr *uuid.UUID
	if raw := c.Query("version_id"); raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			response.Error(c, http.StatusBadRequest, "invalid version_id query parameter")
			return
		}
		verPtr = &id
	}
	res, err := s.mapSvc.ExportMapForWMS(c.Request.Context(), siteID, verPtr)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, res)
}

// handleSyncLocationCatalog godoc
// @Summary      Sync WMS location catalog and pair external_location_id onto WCS bindings
// @Tags         Map · Locations
// @Accept       json
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Param        body body mapspace.SyncLocationCatalogInput true "WMS catalog items"
// @Success      200 {object} response.Envelope
// @Router       /sites/{site_id}/location-catalog/sync [post]
func (s *Server) handleSyncLocationCatalog(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	var in mapspace.SyncLocationCatalogInput
	if err := c.ShouldBindJSON(&in); err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	res, err := s.mapSvc.SyncLocationCatalog(c.Request.Context(), siteID, in)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, res)
}

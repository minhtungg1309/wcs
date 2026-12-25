package httpadapter

import (
	"net/http"

	"github.com/gin-gonic/gin"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
	"go.uber.org/zap"

	_ "warehouse_wcs/docs/swagger"
	"warehouse_wcs/internal/device"
	"warehouse_wcs/internal/execution"
	"warehouse_wcs/internal/integration/http/middleware"
	"warehouse_wcs/internal/integration/http/response"
	"warehouse_wcs/internal/mapspace"
)

type Options struct {
	Mode             string
	EnableSwagger    bool
	WMSWebhookURL    string
	WMSWebhookSecret string
}

type Server struct {
	mapSvc    *mapspace.Service
	execSvc   *execution.Service
	deviceSvc *device.Service
	log       *zap.Logger
	opts      Options
}

func NewServer(mapSvc *mapspace.Service, execSvc *execution.Service, deviceSvc *device.Service, log *zap.Logger, opts Options) *Server {
	return &Server{
		mapSvc:    mapSvc,
		execSvc:   execSvc,
		deviceSvc: deviceSvc,
		log:       log,
		opts:      opts,
	}
}

func (s *Server) Routes() http.Handler {
	if s.opts.Mode == "release" {
		gin.SetMode(gin.ReleaseMode)
	} else {
		gin.SetMode(gin.DebugMode)
		gin.ForceConsoleColor()
	}

	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(middleware.RequestID())
	r.Use(middleware.CORS())
	r.Use(middleware.RequestLogger(s.log))

	r.GET("/healthz", s.handleHealthz)
	if s.opts.EnableSwagger {
		r.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))
	}

	v1 := r.Group("/api/v1/wcs")
	{
		// Sites
		v1.GET("/sites", s.handleListSites)
		v1.POST("/sites", s.handleUpsertSite)
		v1.DELETE("/sites/:site_id", s.handleDeleteSite)

		// Operational Areas
		v1.GET("/sites/:site_id/areas", s.handleListAreas)
		v1.POST("/sites/:site_id/areas", s.handleUpsertArea)
		v1.DELETE("/sites/:site_id/areas/:area_id", s.handleDeleteArea)

		// Map Versions
		v1.GET("/sites/:site_id/map-versions", s.handleListMapVersions)
		v1.POST("/sites/:site_id/map-versions", s.handleCreateDraftMapVersion)
		v1.POST("/sites/:site_id/map-versions/:version_id/publish", s.handlePublishMapVersion)
		v1.GET("/map-versions/:version_id/snapshot", s.handleGetVersionSnapshot)
		v1.POST("/map-versions/:version_id/validate", s.handleValidateMapVersion)
		v1.POST("/map-versions/:version_id/seed-tower-m1", s.handleSeedTowerM1)

		// SubMaps & Floor Layouts
		v1.POST("/map-versions/:version_id/sub-maps", s.handleUpsertSubMap)
		v1.DELETE("/sub-maps/:sub_map_id", s.handleDeleteSubMap)
		v1.PUT("/sub-maps/:sub_map_id/layout", s.handleSaveSubMapLayout)

		// Topology Links
		v1.POST("/map-versions/:version_id/topology-links", s.handleUpsertTopologyLink)
		v1.DELETE("/topology-links/:link_id", s.handleDeleteTopologyLink)

		// Traffic Zones
		v1.GET("/map-versions/:version_id/traffic-zones", s.handleListTrafficZones)
		v1.POST("/map-versions/:version_id/traffic-zones", s.handleUpsertTrafficZone)
		v1.PATCH("/traffic-zones/:zone_id/lock", s.handleSetTrafficZoneLock)
		v1.DELETE("/traffic-zones/:zone_id", s.handleDeleteTrafficZone)

		// Export Locations & Map for WMS + Location Catalog Pairing
		v1.GET("/sites/:site_id/locations/export", s.handleExportLocations)
		v1.GET("/sites/:site_id/map/export", s.handleExportMap)
		v1.POST("/sites/:site_id/location-catalog/sync", s.handleSyncLocationCatalog)

		// Devices & Runtime
		v1.GET("/sites/:site_id/devices", s.handleListDevices)
		v1.GET("/sites/:site_id/devices/:device_id/state", s.handleQueryDeviceState)
		v1.POST("/sites/:site_id/devices/:device_id/move", s.handleManualMoveDevice)
		v1.POST("/sites/:site_id/devices", s.handleUpsertDevice)
		v1.DELETE("/sites/:site_id/devices/:device_id", s.handleDeleteDevice)
		v1.GET("/sites/:site_id/runtime", s.handleGetSiteRuntime)

		// Execution Jobs & Simulator
		v1.GET("/sites/:site_id/executions", s.handleListExecutions)
		v1.POST("/sites/:site_id/executions", s.handleCreateExecution)
		v1.GET("/executions/:execution_id", s.handleGetExecution)
		v1.GET("/executions/:execution_id/events", s.handleListExecutionEvents)
		v1.POST("/executions/:execution_id/cancel", s.handleCancelExecution)
		v1.POST("/executions/:execution_id/reconcile", s.handleReconcileExecution)
		v1.POST("/executions/:execution_id/movements/:movement_id/verify", s.handleVerifyMovement)
		v1.POST("/executions/:execution_id/steps/:step_id/retry", s.handleRetryExecutionStep)

		// Workflows & Workflow Steps
		v1.GET("/sites/:site_id/workflows", s.handleListWorkflows)
		v1.POST("/sites/:site_id/workflows", s.handleUpsertWorkflow)
		v1.POST("/sites/:site_id/workflows/seed-defaults", s.handleSeedDefaultWorkflows)
		v1.DELETE("/sites/:site_id/workflows/:workflow_id", s.handleDeleteWorkflow)
	}

	return r
}

// handleHealthz godoc
// @Summary      Health check
// @Description  Check WCS server liveness
// @Tags         System
// @Produce      json
// @Success      200 {object} response.Envelope
// @Router       /healthz [get]
func (s *Server) handleHealthz(c *gin.Context) {
	response.OK(c, gin.H{"status": "ok"})
}

// handleListSites godoc
// @Summary      List sites
// @Description  List all configured warehouse sites in WCS
// @Tags         Map · Sites
// @Produce      json
// @Success      200 {object} response.Envelope
// @Failure      500 {object} response.Envelope
// @Router       /sites [get]
func (s *Server) handleListSites(c *gin.Context) {
	sites, err := s.mapSvc.ListSites(c.Request.Context())
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"sites": sites})
}

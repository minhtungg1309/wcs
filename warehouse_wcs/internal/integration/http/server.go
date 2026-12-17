package httpadapter

import (
	"net/http"

	"github.com/gin-gonic/gin"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
	"go.uber.org/zap"

	_ "warehouse_wcs/docs/swagger"
	"warehouse_wcs/internal/integration/http/middleware"
	"warehouse_wcs/internal/integration/http/response"
	"warehouse_wcs/internal/mapspace"
)

type Options struct {
	Mode          string
	EnableSwagger bool
}

type Server struct {
	mapSvc *mapspace.Service
	log    *zap.Logger
	opts   Options
}

func NewServer(mapSvc *mapspace.Service, log *zap.Logger, opts Options) *Server {
	return &Server{
		mapSvc: mapSvc,
		log:    log,
		opts:   opts,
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

		// Export Locations for WMS
		v1.GET("/sites/:site_id/locations/export", s.handleExportLocations)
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

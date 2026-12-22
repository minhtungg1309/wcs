package httpadapter

import (
	"github.com/gin-gonic/gin"
	"net/http"
	"warehouse_wcs/internal/device"
	"warehouse_wcs/internal/execution"
	"warehouse_wcs/internal/integration/http/response"
)

// handleListDevices godoc
// @Summary      List devices & live runtime of a site
// @Tags         Devices
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Success      200 {object} response.Envelope
// @Router       /sites/{site_id}/devices [get]
func (s *Server) handleListDevices(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	devs, err := s.deviceSvc.ListDevices(c.Request.Context(), siteID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"devices": devs})
}

// handleUpsertDevice godoc
// @Summary      Create or update a device (auto-initializes runtime)
// @Tags         Devices
// @Accept       json
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Param        body body device.UpsertDeviceInput true "Device payload"
// @Success      200 {object} response.Envelope
// @Router       /sites/{site_id}/devices [post]
func (s *Server) handleUpsertDevice(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	var in device.UpsertDeviceInput
	if err := c.ShouldBindJSON(&in); err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	dev, err := s.deviceSvc.UpsertDevice(c.Request.Context(), siteID, in)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, dev)
}

// handleDeleteDevice godoc
// @Summary      Delete a device
// @Tags         Devices
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Param        device_id path string true "Device UUID"
// @Success      200 {object} response.Envelope
// @Router       /sites/{site_id}/devices/{device_id} [delete]
func (s *Server) handleDeleteDevice(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	deviceID, ok := parseUUIDParam(c, "device_id")
	if !ok {
		return
	}
	if err := s.deviceSvc.DeleteDevice(c.Request.Context(), siteID, deviceID); err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"deleted": true})
}

func (s *Server) handleQueryDeviceState(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	deviceID, ok := parseUUIDParam(c, "device_id")
	if !ok {
		return
	}
	state, err := s.deviceSvc.QueryDeviceState(c.Request.Context(), siteID, deviceID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, state)
}

func (s *Server) handleManualMoveDevice(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	deviceID, ok := parseUUIDParam(c, "device_id")
	if !ok {
		return
	}
	var in execution.ManualMoveDeviceInput
	if err := c.ShouldBindJSON(&in); err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	res, err := s.execSvc.ManualMoveDevice(c.Request.Context(), siteID, deviceID, in)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, res)
}

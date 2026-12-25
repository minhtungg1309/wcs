package httpadapter

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"

	"warehouse_wcs/internal/execution"
	"warehouse_wcs/internal/integration/http/response"
)

// handleListExecutions godoc
// @Summary      List recent execution jobs of a site
// @Tags         Execution
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Param        limit query int false "Max results (default 50)"
// @Success      200 {object} response.Envelope
// @Router       /sites/{site_id}/executions [get]
func (s *Server) handleListExecutions(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	limit := 50
	if raw := c.Query("limit"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 && n <= 200 {
			limit = n
		}
	}
	jobs, err := s.execSvc.ListExecutions(c.Request.Context(), siteID, limit)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"executions": jobs})
}

// handleCreateExecution godoc
// @Summary      Create execution job (GOAL_BASED or EXPLICIT_PLAN; auto-runs in SIMULATION mode)
// @Tags         Execution
// @Accept       json
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Param        body body execution.CreateExecutionInput true "Execution request"
// @Success      201 {object} response.Envelope
// @Router       /sites/{site_id}/executions [post]
func (s *Server) handleCreateExecution(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	var in execution.CreateExecutionInput
	if err := c.ShouldBindJSON(&in); err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	detail, err := s.execSvc.CreateExecution(c.Request.Context(), siteID, in)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.Created(c, detail)
}

// handleGetExecution godoc
// @Summary      Get execution job details, movements, and outbox events
// @Tags         Execution
// @Produce      json
// @Param        execution_id path string true "Execution UUID or external_execution_id"
// @Success      200 {object} response.Envelope
// @Router       /executions/{execution_id} [get]
func (s *Server) handleGetExecution(c *gin.Context) {
	execID := c.Param("execution_id")
	detail, err := s.execSvc.GetExecutionDetail(c.Request.Context(), execID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, detail)
}

// handleListExecutionEvents godoc
// @Summary      Poll outbox events for an execution after a sequence number
// @Tags         Execution
// @Produce      json
// @Param        execution_id path string true "Execution UUID or external_execution_id"
// @Param        after_sequence query int false "Return events with sequence > after_sequence"
// @Success      200 {object} response.Envelope
// @Router       /executions/{execution_id}/events [get]
func (s *Server) handleListExecutionEvents(c *gin.Context) {
	execID := c.Param("execution_id")
	var afterSeq int64
	if raw := c.Query("after_sequence"); raw != "" {
		if n, err := strconv.ParseInt(raw, 10, 64); err == nil && n >= 0 {
			afterSeq = n
		}
	}
	events, err := s.execSvc.ListExecutionEvents(c.Request.Context(), execID, afterSeq)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"events": events})
}

// handleCancelExecution godoc
// @Summary      Request cancellation of a running execution job
// @Tags         Execution
// @Produce      json
// @Param        execution_id path string true "Execution UUID or external_execution_id"
// @Success      200 {object} response.Envelope
// @Router       /executions/{execution_id}/cancel [post]
func (s *Server) handleCancelExecution(c *gin.Context) {
	execID := c.Param("execution_id")
	job, err := s.execSvc.CancelExecution(c.Request.Context(), execID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, job)
}

// handleGetSiteRuntime godoc
// @Summary      Get live runtime snapshot (devices, load units, recent jobs) for monitoring
// @Tags         Runtime
// @Produce      json
// @Param        site_id path string true "Site UUID"
// @Success      200 {object} response.Envelope
// @Router       /sites/{site_id}/runtime [get]
func (s *Server) handleGetSiteRuntime(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	snap, err := s.execSvc.GetSiteRuntime(c.Request.Context(), siteID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, snap)
}

// =============================================================================
// WORKFLOWS & EXECUTION STEPS
// =============================================================================

func (s *Server) handleListWorkflows(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	wfs, err := s.execSvc.ListWorkflows(c.Request.Context(), siteID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"workflows": wfs})
}

func (s *Server) handleUpsertWorkflow(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	var in execution.UpsertWorkflowInput
	if err := c.ShouldBindJSON(&in); err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	wf, err := s.execSvc.UpsertWorkflow(c.Request.Context(), siteID, in)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, wf)
}

func (s *Server) handleSeedDefaultWorkflows(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	wfs, err := s.execSvc.SeedDefaultWorkflows(c.Request.Context(), siteID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"workflows": wfs})
}

func (s *Server) handleDeleteWorkflow(c *gin.Context) {
	siteID, ok := parseUUIDParam(c, "site_id")
	if !ok {
		return
	}
	wfID, ok := parseUUIDParam(c, "workflow_id")
	if !ok {
		return
	}
	if err := s.execSvc.DeleteWorkflow(c.Request.Context(), siteID, wfID); err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, gin.H{"deleted": true})
}

func (s *Server) handleRetryExecutionStep(c *gin.Context) {
	execID := c.Param("execution_id")
	stepID, ok := parseUUIDParam(c, "step_id")
	if !ok {
		return
	}
	detail, err := s.execSvc.RetryExecutionStep(c.Request.Context(), execID, stepID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, detail)
}

func (s *Server) handleVerifyMovement(c *gin.Context) {
	execID := c.Param("execution_id")
	movementID := c.Param("movement_id")
	var in execution.VerifyMovementInput
	if err := c.ShouldBindJSON(&in); err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	detail, err := s.execSvc.VerifyMovement(c.Request.Context(), execID, movementID, in)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, detail)
}

func (s *Server) handleReconcileExecution(c *gin.Context) {
	execID := c.Param("execution_id")
	detail, err := s.execSvc.ReconcileExecution(c.Request.Context(), execID)
	if err != nil {
		response.DomainError(c, err)
		return
	}
	response.OK(c, detail)
}

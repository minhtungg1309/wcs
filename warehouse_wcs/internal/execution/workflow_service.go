package execution

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"warehouse_wcs/internal/domain"
)

type UpsertWorkflowStepInput struct {
	StepNo       int                   `json:"step_no"`
	StepCode     string                `json:"step_code" binding:"required"`
	Name         string                `json:"name" binding:"required"`
	ActionType   domain.StepActionType `json:"action_type" binding:"required"`
	DeviceClass  string                `json:"device_class"`
	TargetSource string                `json:"target_source"`
	TimeoutMS    int                   `json:"timeout_ms"`
	RetryMax     int                   `json:"retry_max"`
	OnFail       domain.OnFailPolicy   `json:"on_fail"`
	Params       json.RawMessage       `json:"params,omitempty" swaggertype:"object"`
}

type UpsertWorkflowInput struct {
	Code          string                    `json:"code" binding:"required"`
	Version       string                    `json:"version"`
	Name          string                    `json:"name" binding:"required"`
	Description   string                    `json:"description"`
	OperationType string                    `json:"operation_type"`
	IsActive      *bool                     `json:"is_active,omitempty"`
	Steps         []UpsertWorkflowStepInput `json:"steps" binding:"required"`
}

func (s *Service) ListWorkflows(ctx context.Context, siteID uuid.UUID) ([]domain.WorkflowWithSteps, error) {
	return s.wfRepo.ListWorkflowsBySite(ctx, siteID)
}

func (s *Service) UpsertWorkflow(ctx context.Context, siteID uuid.UUID, in UpsertWorkflowInput) (domain.WorkflowWithSteps, error) {
	code := strings.TrimSpace(in.Code)
	name := strings.TrimSpace(in.Name)
	if code == "" || name == "" {
		return domain.WorkflowWithSteps{}, fmt.Errorf("%w: code and name are required", domain.ErrInvalidInput)
	}
	if len(in.Steps) == 0 {
		return domain.WorkflowWithSteps{}, fmt.Errorf("%w: at least one workflow step is required", domain.ErrInvalidInput)
	}
	isActive := true
	if in.IsActive != nil {
		isActive = *in.IsActive
	}
	ver := strings.TrimSpace(in.Version)
	if ver == "" {
		ver = "v1"
	}
	opType := strings.TrimSpace(in.OperationType)
	if opType == "" {
		opType = "ANY"
	}

	steps := make([]domain.WorkflowStep, 0, len(in.Steps))
	for i, st := range in.Steps {
		stepNo := st.StepNo
		if stepNo <= 0 {
			stepNo = i + 1
		}
		steps = append(steps, domain.WorkflowStep{
			ID:           uuid.New(),
			StepNo:       stepNo,
			StepCode:     strings.TrimSpace(st.StepCode),
			Name:         strings.TrimSpace(st.Name),
			ActionType:   st.ActionType,
			DeviceClass:  st.DeviceClass,
			TargetSource: st.TargetSource,
			TimeoutMS:    st.TimeoutMS,
			RetryMax:     st.RetryMax,
			OnFail:       st.OnFail,
			Params:       st.Params,
		})
	}

	var saved domain.WorkflowWithSteps
	err := s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		var err error
		saved, err = s.wfRepo.UpsertWorkflowWithSteps(txCtx, domain.WorkflowDefinition{
			SiteID:        siteID,
			Code:          code,
			Version:       ver,
			Name:          name,
			Description:   strings.TrimSpace(in.Description),
			OperationType: opType,
			IsActive:      isActive,
		}, steps)
		return err
	})
	return saved, err
}

func (s *Service) DeleteWorkflow(ctx context.Context, siteID, workflowID uuid.UUID) error {
	return s.wfRepo.DeleteWorkflow(ctx, siteID, workflowID)
}

// SeedDefaultWorkflows creates ready-to-use workflows for a site:
// 1. tower_simple_v1 (Lock -> Pick -> Place -> Release)
// 2. tower_safety_v1 (Lock -> Check Door Signal -> Pick -> Place -> Release)
// 3. amr_floor_transfer_v1 (Lock -> Wait Handoff Ready -> Pick -> Place -> Release)
func (s *Service) SeedDefaultWorkflows(ctx context.Context, siteID uuid.UUID) ([]domain.WorkflowWithSteps, error) {
	defaults := []UpsertWorkflowInput{
		{
			Code:          "seer_pick_place_v1",
			Version:       "v1",
			Name:          "SEER AMR Pick and Place",
			Description:   "SEER station-based transfer with confirmed robot load state.",
			OperationType: "TRANSFER",
			Steps: []UpsertWorkflowStepInput{
				{StepNo: 1, StepCode: "LOCK_DEVICE", Name: "Lock AMR", ActionType: domain.StepActionLockResource, DeviceClass: "CARRIER", TargetSource: "FROM", TimeoutMS: 60000, OnFail: domain.OnFailFail},
				{StepNo: 2, StepCode: "PICK_LOAD", Name: "Pick at source station", ActionType: domain.StepActionPick, DeviceClass: "CARRIER", TargetSource: "FROM", TimeoutMS: 60000, OnFail: domain.OnFailFail},
				{StepNo: 3, StepCode: "PLACE_LOAD", Name: "Place at destination station", ActionType: domain.StepActionPlace, DeviceClass: "CARRIER", TargetSource: "TO", TimeoutMS: 60000, OnFail: domain.OnFailFail},
				{StepNo: 4, StepCode: "RELEASE_DEVICE", Name: "Release AMR", ActionType: domain.StepActionReleaseResource, DeviceClass: "CARRIER", TargetSource: "TO", TimeoutMS: 5000, OnFail: domain.OnFailFail},
			},
		},
		{
			Code:          "tower_simple_v1",
			Version:       "v1",
			Name:          "Tháp thép tấm tiêu chuẩn",
			Description:   "Quy trình chuẩn 4 bước: Khóa thiết bị → Gắp khay → Đặt khay → Mở khóa.",
			OperationType: "ANY",
			Steps: []UpsertWorkflowStepInput{
				{StepNo: 1, StepCode: "LOCK_DEVICE", Name: "Khóa độc quyền Lifter", ActionType: domain.StepActionLockResource, DeviceClass: "LIFTER", TargetSource: "FROM", TimeoutMS: 60000, RetryMax: 1, OnFail: domain.OnFailFail},
				{StepNo: 2, StepCode: "PICK_TRAY", Name: "Lifter di chuyển & gắp khay nguồn", ActionType: domain.StepActionPick, DeviceClass: "LIFTER", TargetSource: "FROM", TimeoutMS: 30000, RetryMax: 1, OnFail: domain.OnFailRetry},
				{StepNo: 3, StepCode: "PLACE_TRAY", Name: "Lifter di chuyển & đặt khay đích", ActionType: domain.StepActionPlace, DeviceClass: "LIFTER", TargetSource: "TO", TimeoutMS: 30000, RetryMax: 1, OnFail: domain.OnFailRetry},
				{StepNo: 4, StepCode: "RELEASE_DEVICE", Name: "Giải phóng khóa Lifter", ActionType: domain.StepActionReleaseResource, DeviceClass: "LIFTER", TargetSource: "TO", TimeoutMS: 5000, RetryMax: 0, OnFail: domain.OnFailSkip},
			},
		},
		{
			Code:          "tower_safety_v1",
			Version:       "v1",
			Name:          "Tháp thép tấm (Kiểm tra cửa an toàn & cảm biến)",
			Description:   "Kiểm tra tín hiệu cửa an toàn + cảm biến ô trống trước khi gắp/đặt khay.",
			OperationType: "OUTBOUND",
			Steps: []UpsertWorkflowStepInput{
				{StepNo: 1, StepCode: "LOCK_DEVICE", Name: "Khóa Lifter & Cổng xuất", ActionType: domain.StepActionLockResource, DeviceClass: "LIFTER", TargetSource: "FROM", TimeoutMS: 60000, RetryMax: 1, OnFail: domain.OnFailFail},
				{StepNo: 2, StepCode: "CHECK_SAFETY_DOOR", Name: "Chờ tín hiệu cửa an toàn đóng", ActionType: domain.StepActionWaitSignal, DeviceClass: "STATION_IO", TargetSource: "FROM", TimeoutMS: 10000, RetryMax: 1, OnFail: domain.OnFailFail, Params: json.RawMessage(`{"signal":"DOOR_CLOSED","wait_ms":250}`)},
				{StepNo: 3, StepCode: "PICK_TRAY", Name: "Lifter gắp khay tại tầng nguồn", ActionType: domain.StepActionPick, DeviceClass: "LIFTER", TargetSource: "FROM", TimeoutMS: 30000, RetryMax: 1, OnFail: domain.OnFailRetry},
				{StepNo: 4, StepCode: "CHECK_TARGET_CLEAR", Name: "Kiểm tra cảm biến cổng đích trống", ActionType: domain.StepActionStationIO, DeviceClass: "STATION_IO", TargetSource: "TO", TimeoutMS: 10000, RetryMax: 1, OnFail: domain.OnFailFail, Params: json.RawMessage(`{"io":"TARGET_CLEAR","wait_ms":200}`)},
				{StepNo: 5, StepCode: "PLACE_TRAY", Name: "Lifter đặt khay vào cổng đích", ActionType: domain.StepActionPlace, DeviceClass: "LIFTER", TargetSource: "TO", TimeoutMS: 30000, RetryMax: 1, OnFail: domain.OnFailRetry},
				{StepNo: 6, StepCode: "RELEASE_DEVICE", Name: "Giải phóng khóa thiết bị", ActionType: domain.StepActionReleaseResource, DeviceClass: "LIFTER", TargetSource: "TO", TimeoutMS: 5000, RetryMax: 0, OnFail: domain.OnFailSkip},
			},
		},
		{
			Code:          "amr_floor_transfer_v1",
			Version:       "v1",
			Name:          "Dây chuyền Tháp → Cổng Handoff → Xe AMR Mặt sàn",
			Description:   "Tự chọn Lifter cho chặng Tháp và Xe AMR (A*) cho chặng Mặt sàn, có đồng bộ cổng bàn giao.",
			OperationType: "TRANSFER",
			Steps: []UpsertWorkflowStepInput{
				{StepNo: 1, StepCode: "LOCK_DEVICE", Name: "Khóa thiết bị theo khu vực chặng", ActionType: domain.StepActionLockResource, DeviceClass: "AUTO", TargetSource: "FROM", TimeoutMS: 60000, RetryMax: 1, OnFail: domain.OnFailFail},
				{StepNo: 2, StepCode: "WAIT_HANDOFF_SYNC", Name: "Đồng bộ cảm biến bàn giao Handoff", ActionType: domain.StepActionWaitSignal, DeviceClass: "AUTO", TargetSource: "FROM", TimeoutMS: 15000, RetryMax: 1, OnFail: domain.OnFailRetry, Params: json.RawMessage(`{"signal":"HANDOFF_READY","wait_ms":250}`)},
				{StepNo: 3, StepCode: "PICK_LOAD", Name: "Di chuyển (A* / Lifter) & nhận hàng", ActionType: domain.StepActionPick, DeviceClass: "AUTO", TargetSource: "FROM", TimeoutMS: 45000, RetryMax: 1, OnFail: domain.OnFailRetry},
				{StepNo: 4, StepCode: "PLACE_LOAD", Name: "Di chuyển (A* / Lifter) & trả hàng", ActionType: domain.StepActionPlace, DeviceClass: "AUTO", TargetSource: "TO", TimeoutMS: 45000, RetryMax: 1, OnFail: domain.OnFailRetry},
				{StepNo: 5, StepCode: "RELEASE_DEVICE", Name: "Mở khóa thiết bị & báo hoàn tất chặng", ActionType: domain.StepActionReleaseResource, DeviceClass: "AUTO", TargetSource: "TO", TimeoutMS: 5000, RetryMax: 0, OnFail: domain.OnFailSkip},
			},
		},
	}

	out := make([]domain.WorkflowWithSteps, 0, len(defaults))
	for _, d := range defaults {
		saved, err := s.UpsertWorkflow(ctx, siteID, d)
		if err != nil {
			return nil, err
		}
		out = append(out, saved)
	}
	return out, nil
}

// resolveWorkflowSteps loads the workflow definition by code or returns the built-in default 4-step pipeline.
func (s *Service) resolveWorkflowSteps(ctx context.Context, siteID uuid.UUID, workflowCode string) (*uuid.UUID, []domain.WorkflowStep) {
	if s.wfRepo != nil && strings.TrimSpace(workflowCode) != "" {
		wf, err := s.wfRepo.GetWorkflowByCode(ctx, siteID, strings.TrimSpace(workflowCode))
		if err == nil && len(wf.Steps) > 0 {
			id := wf.Workflow.ID
			return &id, wf.Steps
		}
	}
	return nil, []domain.WorkflowStep{
		{StepNo: 1, StepCode: "LOCK_DEVICE", Name: "Khóa thiết bị", ActionType: domain.StepActionLockResource, DeviceClass: "AUTO", TargetSource: "FROM", TimeoutMS: 60000, RetryMax: 0, OnFail: domain.OnFailFail},
		{StepNo: 2, StepCode: "PICK_LOAD", Name: "Di chuyển & gắp hàng", ActionType: domain.StepActionPick, DeviceClass: "AUTO", TargetSource: "FROM", TimeoutMS: 30000, RetryMax: 0, OnFail: domain.OnFailFail},
		{StepNo: 3, StepCode: "PLACE_LOAD", Name: "Di chuyển & đặt hàng", ActionType: domain.StepActionPlace, DeviceClass: "AUTO", TargetSource: "TO", TimeoutMS: 30000, RetryMax: 0, OnFail: domain.OnFailFail},
		{StepNo: 4, StepCode: "RELEASE_DEVICE", Name: "Giải phóng thiết bị", ActionType: domain.StepActionReleaseResource, DeviceClass: "AUTO", TargetSource: "TO", TimeoutMS: 5000, RetryMax: 0, OnFail: domain.OnFailSkip},
	}
}

// RetryExecutionStep resets a FAILED execution step to PENDING and re-runs the job's remaining movements.
func (s *Service) RetryExecutionStep(ctx context.Context, execIDOrExternal string, stepID uuid.UUID) (ExecutionDetail, error) {
	detail, err := s.GetExecutionDetail(ctx, execIDOrExternal)
	if err != nil {
		return ExecutionDetail{}, err
	}
	step, err := s.wfRepo.GetExecutionStepByID(ctx, stepID)
	if err != nil {
		return ExecutionDetail{}, err
	}
	if step.JobID != detail.Job.ID {
		return ExecutionDetail{}, fmt.Errorf("%w: step does not belong to execution", domain.ErrInvalidInput)
	}
	if step.Status != domain.StepStatusFailed {
		return ExecutionDetail{}, fmt.Errorf("%w: only FAILED steps can be retried (current: %s)", domain.ErrConflict, step.Status)
	}

	// The legacy retry runner replays entire movements. Commands in incomplete
	// movements need reconciliation before replay, independent of device model.
	for _, movement := range detail.Movements {
		if movement.Status == "COMPLETED" {
			continue
		}
		for _, command := range detail.Commands {
			if command.MovementID == movement.ID {
				return ExecutionDetail{}, fmt.Errorf("%w: movement has dispatched commands; reconcile before retry", domain.ErrConflict)
			}
		}
	}

	step.Status = domain.StepStatusPending
	step.ErrorMessage = nil
	step.FinishedAt = nil
	if err := s.wfRepo.UpdateExecutionStep(ctx, step); err != nil {
		return ExecutionDetail{}, err
	}

	// Re-open the job and resume incomplete movements asynchronously
	var pendingMoves []domain.ExecutionMovement
	for _, m := range detail.Movements {
		if m.Status != "COMPLETED" {
			pendingMoves = append(pendingMoves, m)
		}
	}
	if len(pendingMoves) == 0 {
		return ExecutionDetail{}, fmt.Errorf("%w: no pending movements to retry", domain.ErrConflict)
	}

	_ = s.execRepo.UpdateExecutionJobStatus(ctx, detail.Job.ID, domain.ExecStatusRunning, nil, nil, false)
	go s.runExecution(detail.Job, pendingMoves, detail.Job.MapVersionID)

	return s.GetExecutionDetail(ctx, detail.Job.ID.String())
}

func parseWaitMS(raw json.RawMessage, fallback time.Duration) time.Duration {
	if len(raw) == 0 {
		return fallback
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		return fallback
	}
	if v, ok := m["wait_ms"].(float64); ok && v > 0 {
		return time.Duration(v) * time.Millisecond
	}
	return fallback
}

func defaultWorkflowCode(code string) string {
	c := strings.TrimSpace(code)
	if c == "" {
		return "tower_simple_v1"
	}
	return c
}

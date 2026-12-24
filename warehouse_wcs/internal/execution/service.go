package execution

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"go.uber.org/zap"

	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/engine"
	"warehouse_wcs/internal/ports"
)

type Service struct {
	execRepo   ports.ExecutionRepository
	wfRepo     ports.WorkflowRepository
	mapRepo    ports.MapRepository
	txMgr      ports.TxManager
	adapters   ports.DeviceAdapterResolver
	devices    ports.DeviceSelector
	mapCache   *engine.MapCache
	worldState ports.ResourceLeaseManager
	log        *zap.Logger
}

func NewService(
	execRepo ports.ExecutionRepository,
	wfRepo ports.WorkflowRepository,
	mapRepo ports.MapRepository,
	txMgr ports.TxManager,
	adapters ports.DeviceAdapterResolver,
	devices ports.DeviceSelector,
	mapCache *engine.MapCache,
	worldState ports.ResourceLeaseManager,
	log *zap.Logger,
) *Service {
	return &Service{
		execRepo:   execRepo,
		wfRepo:     wfRepo,
		mapRepo:    mapRepo,
		txMgr:      txMgr,
		adapters:   adapters,
		devices:    devices,
		mapCache:   mapCache,
		worldState: worldState,
		log:        log,
	}
}

// =============================================================================
// EXECUTION ENGINE & SIMULATOR
// =============================================================================

type MovementPlanInput struct {
	MovementID     string `json:"movement_id"`
	Type           string `json:"type"`
	LoadUnitCode   string `json:"load_unit_code"`
	FromLocationID string `json:"from_location_id" binding:"required"`
	ToLocationID   string `json:"to_location_id" binding:"required"`
}

type CreateExecutionInput struct {
	JobID            string              `json:"job_id"`
	ExecutionID      string              `json:"execution_id"`
	ExecutionAttempt int                 `json:"execution_attempt"`
	Environment      string              `json:"environment"`
	PlanningMode     string              `json:"planning_mode"`
	OperationType    string              `json:"operation_type"`
	MapVersionID     *uuid.UUID          `json:"map_version_id,omitempty"`
	Priority         int                 `json:"priority"`
	LoadUnitCode     string              `json:"load_unit_code" binding:"required"`
	LoadUnitType     string              `json:"load_unit_type"`
	LoadAttributes   json.RawMessage     `json:"load_attributes,omitempty" swaggertype:"object"`
	ExternalPayload  json.RawMessage     `json:"external_payload,omitempty" swaggertype:"object"`
	FromLocationID   string              `json:"from_location_id"`
	ToLocationID     string              `json:"to_location_id"`
	WorkflowCode     string              `json:"workflow_code,omitempty"`
	Movements        []MovementPlanInput `json:"movements,omitempty"`
	StepDelayMS      int                 `json:"step_delay_ms,omitempty"`
}

type ExecutionDetail struct {
	Job       domain.ExecutionJob        `json:"job"`
	Movements []domain.ExecutionMovement `json:"movements"`
	Steps     []domain.ExecutionStep     `json:"steps"`
	Commands  []domain.Command           `json:"commands"`
	Events    []domain.OutboxEvent       `json:"events"`
}

type SiteRuntimeSnapshot struct {
	SiteID     uuid.UUID                  `json:"site_id"`
	Devices    []domain.DeviceWithRuntime `json:"devices"`
	LoadUnits  []domain.LoadUnitRuntime   `json:"load_units"`
	RecentJobs []domain.ExecutionJob      `json:"recent_jobs"`
}

func resolveBinding(bindings []domain.LocationBinding, ref string) (domain.LocationBinding, bool) {
	needle := strings.TrimSpace(ref)
	for _, b := range bindings {
		if !b.IsEnabled {
			continue
		}
		if b.LocationCode == needle || b.PhysicalSlotRef == needle {
			return b, true
		}
		if b.ExternalLocationID != nil && *b.ExternalLocationID == needle {
			return b, true
		}
	}
	return domain.LocationBinding{}, false
}

func (s *Service) CreateExecution(ctx context.Context, siteID uuid.UUID, in CreateExecutionInput) (ExecutionDetail, error) {
	site, err := s.mapRepo.GetSiteByID(ctx, siteID)
	if err != nil {
		return ExecutionDetail{}, err
	}

	var mv domain.MapVersion
	if in.MapVersionID != nil {
		mv, err = s.mapRepo.GetMapVersionByID(ctx, *in.MapVersionID)
	} else {
		mv, err = s.mapRepo.GetPublishedMapVersion(ctx, siteID)
	}
	if err != nil {
		return ExecutionDetail{}, fmt.Errorf("%w: no published map version found for site (publish a map version first)", domain.ErrInvalidInput)
	}

	bindings, err := s.mapRepo.ListLocationBindingsByVersion(ctx, mv.ID)
	if err != nil {
		return ExecutionDetail{}, err
	}
	if catalogs, catErr := s.mapRepo.ListLocationCatalogBySite(ctx, siteID); catErr == nil && len(catalogs) > 0 {
		catByCode := make(map[string]string, len(catalogs))
		for _, cat := range catalogs {
			if cat.ExternalLocationID != "" && cat.LocationCode != "" {
				catByCode[strings.ToUpper(strings.TrimSpace(cat.LocationCode))] = cat.ExternalLocationID
			}
		}
		for i := range bindings {
			if bindings[i].ExternalLocationID == nil || *bindings[i].ExternalLocationID == "" {
				if extID, ok := catByCode[strings.ToUpper(strings.TrimSpace(bindings[i].LocationCode))]; ok {
					idCopy := extID
					bindings[i].ExternalLocationID = &idCopy
				}
			}
		}
	}

	loadCode := strings.TrimSpace(in.LoadUnitCode)
	if loadCode == "" {
		return ExecutionDetail{}, fmt.Errorf("%w: load_unit_code is required", domain.ErrInvalidInput)
	}
	loadType := in.LoadUnitType
	if loadType == "" {
		loadType = "TRAY"
	}

	planMode := in.PlanningMode
	if planMode == "" {
		if len(in.Movements) > 0 {
			planMode = "EXPLICIT_PLAN"
		} else {
			planMode = "GOAL_BASED"
		}
	}
	opType := in.OperationType
	if opType == "" {
		opType = "TRANSFER"
	}
	env := in.Environment
	if env == "" {
		env = string(site.Environment)
	}
	jobID := strings.TrimSpace(in.JobID)
	if jobID == "" {
		jobID = "JOB-" + uuid.NewString()[:8]
	}
	execID := strings.TrimSpace(in.ExecutionID)
	if execID == "" {
		execID = "EXEC-" + uuid.NewString()[:8]
	}
	attempt := in.ExecutionAttempt
	if attempt <= 0 {
		attempt = 1
	}
	priority := in.Priority
	if priority <= 0 {
		priority = 5
	}

	type resolvedMove struct {
		extID    string
		moveType string
		loadCode string
		fromB    domain.LocationBinding
		toB      domain.LocationBinding
	}

	var planMoves []resolvedMove
	if planMode == "EXPLICIT_PLAN" {
		if len(in.Movements) == 0 {
			return ExecutionDetail{}, fmt.Errorf("%w: EXPLICIT_PLAN requires at least one movement", domain.ErrInvalidInput)
		}
		for i, m := range in.Movements {
			fb, ok1 := resolveBinding(bindings, m.FromLocationID)
			tb, ok2 := resolveBinding(bindings, m.ToLocationID)
			if !ok1 {
				return ExecutionDetail{}, fmt.Errorf("%w: unknown from_location_id %q", domain.ErrInvalidInput, m.FromLocationID)
			}
			if !ok2 {
				return ExecutionDetail{}, fmt.Errorf("%w: unknown to_location_id %q", domain.ErrInvalidInput, m.ToLocationID)
			}
			mID := strings.TrimSpace(m.MovementID)
			if mID == "" {
				mID = fmt.Sprintf("M%d", i+1)
			}
			mType := m.Type
			if mType == "" {
				mType = opType
			}
			lu := strings.TrimSpace(m.LoadUnitCode)
			if lu == "" {
				lu = loadCode
			}
			planMoves = append(planMoves, resolvedMove{
				extID:    mID,
				moveType: mType,
				loadCode: lu,
				fromB:    fb,
				toB:      tb,
			})
		}
	} else {
		fb, ok1 := resolveBinding(bindings, in.FromLocationID)
		tb, ok2 := resolveBinding(bindings, in.ToLocationID)
		if !ok1 {
			return ExecutionDetail{}, fmt.Errorf("%w: unknown from_location_id %q", domain.ErrInvalidInput, in.FromLocationID)
		}
		if !ok2 {
			return ExecutionDetail{}, fmt.Errorf("%w: unknown to_location_id %q", domain.ErrInvalidInput, in.ToLocationID)
		}
		planMoves = []resolvedMove{{
			extID:    "M1",
			moveType: opType,
			loadCode: loadCode,
			fromB:    fb,
			toB:      tb,
		}}
	}

	fromRef := planMoves[0].fromB.LocationCode
	toRef := planMoves[len(planMoves)-1].toB.LocationCode
	hashBytes := sha256.Sum256([]byte(fmt.Sprintf("%s:%s:%s:%d", execID, fromRef, toRef, len(planMoves))))
	planHash := hex.EncodeToString(hashBytes[:16])

	var createdJob domain.ExecutionJob
	var createdMoves []domain.ExecutionMovement
	var acceptedEvt domain.OutboxEvent

	err = s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		var err error
		createdJob, err = s.execRepo.CreateExecutionJob(txCtx, domain.ExecutionJob{
			ID:                  uuid.New(),
			SiteID:              siteID,
			ContractVersion:     1,
			ExternalJobID:       jobID,
			ExternalExecutionID: execID,
			ExecutionAttempt:    attempt,
			Environment:         env,
			PlanningMode:        planMode,
			OperationType:       opType,
			MapVersionID:        mv.ID,
			LastSequence:        0,
			PlanHash:            planHash,
			LoadUnitCode:        loadCode,
			LoadUnitType:        loadType,
			LoadAttributes:      in.LoadAttributes,
			ExternalPayload:     in.ExternalPayload,
			FromLocationRef:     fromRef,
			ToLocationRef:       toRef,
			WorkflowCode:        defaultWorkflowCode(in.WorkflowCode),
			WorkflowVersion:     "v1",
			Priority:            priority,
			Status:              domain.ExecStatusAccepted,
		})
		if err != nil {
			return err
		}

		for i, pm := range planMoves {
			savedM, err := s.execRepo.InsertExecutionMovement(txCtx, domain.ExecutionMovement{
				ID:                 uuid.New(),
				JobID:              createdJob.ID,
				ExternalMovementID: pm.extID,
				MovementNo:         i + 1,
				MovementType:       pm.moveType,
				LoadUnitCode:       pm.loadCode,
				FromBindingID:      pm.fromB.ID,
				ToBindingID:        pm.toB.ID,
				Status:             "PENDING",
			})
			if err != nil {
				return err
			}
			createdMoves = append(createdMoves, savedM)
		}

		acceptedEvt, err = s.appendEventTx(txCtx, createdJob, "execution.accepted", map[string]any{
			"workflow_code":    createdJob.WorkflowCode,
			"workflow_version": createdJob.WorkflowVersion,
			"map_revision":     mv.Revision,
			"movements":        createdMoves,
		})
		return err
	})
	if err != nil {
		return ExecutionDetail{}, err
	}

	// Dispatch execution asynchronously through registered DeviceAdapter (SIM or REAL)
	go s.runExecution(createdJob, createdMoves, mv.ID)

	return ExecutionDetail{
		Job:       createdJob,
		Movements: createdMoves,
		Steps:     []domain.ExecutionStep{},
		Commands:  []domain.Command{},
		Events:    []domain.OutboxEvent{acceptedEvt},
	}, nil
}

func (s *Service) appendEventTx(ctx context.Context, job domain.ExecutionJob, eventType string, payload map[string]any) (domain.OutboxEvent, error) {
	seq, err := s.execRepo.IncrementJobSequence(ctx, job.ID)
	if err != nil {
		return domain.OutboxEvent{}, err
	}
	if len(job.ExternalPayload) > 0 && string(job.ExternalPayload) != "{}" {
		var ext any
		if json.Unmarshal(job.ExternalPayload, &ext) == nil {
			payload["external_payload"] = ext
		}
	}
	envMap := map[string]any{
		"contract_version": 1,
		"event_id":         uuid.NewString(),
		"event_type":       eventType,
		"occurred_at":      time.Now().UTC().Format(time.RFC3339),
		"sequence":         seq,
		"site_id":          job.SiteID.String(),
		"job_id":           job.ExternalJobID,
		"execution_id":     job.ExternalExecutionID,
		"payload":          payload,
	}
	raw, err := json.Marshal(envMap)
	if err != nil {
		return domain.OutboxEvent{}, err
	}
	evt := domain.OutboxEvent{
		ID:          uuid.New(),
		SiteID:      job.SiteID,
		JobID:       job.ID,
		ExecutionID: job.ExternalExecutionID,
		Sequence:    seq,
		EventType:   eventType,
		Envelope:    raw,
		Published:   false,
	}
	if err := s.execRepo.InsertOutboxEvent(ctx, evt); err != nil {
		return domain.OutboxEvent{}, err
	}
	return evt, nil
}

func (s *Service) runExecution(job domain.ExecutionJob, moves []domain.ExecutionMovement, mapVersionID uuid.UUID) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()

	if len(moves) == 0 {
		return
	}

	// Read pre-indexed map graph & bindings from RAM MapCache (0 DB queries on cache hit)
	cm, err := s.mapCache.GetOrLoad(ctx, mapVersionID)
	if err != nil {
		s.log.Error("mapCache load failed", zap.Error(err))
		code := "MAP_CACHE_ERROR"
		msg := err.Error()
		_ = s.execRepo.UpdateExecutionJobStatus(ctx, job.ID, domain.ExecStatusFailed, &code, &msg, true)
		return
	}

	// Mark RUNNING + emit execution.started
	if err := s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		if err := s.execRepo.UpdateExecutionJobStatus(txCtx, job.ID, domain.ExecStatusRunning, nil, nil, false); err != nil {
			return err
		}
		_, err := s.appendEventTx(txCtx, job, "execution.started", map[string]any{
			"started_at": time.Now().UTC().Format(time.RFC3339),
		})
		return err
	}); err != nil {
		s.log.Error("cannot persist execution start", zap.Error(err))
		return
	}

	failJob := func(code, msg, devSN string) {
		persistCtx, persistCancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer persistCancel()
		if err := s.txMgr.WithTx(persistCtx, func(txCtx context.Context) error {
			if err := s.execRepo.UpdateExecutionJobStatus(txCtx, job.ID, domain.ExecStatusFailed, &code, &msg, true); err != nil {
				return err
			}
			_, err := s.appendEventTx(txCtx, job, "execution.failed", map[string]any{"reason_code": code, "message": msg, "device_sn": devSN})
			return err
		}); err != nil {
			s.log.Error("execution failure persistence failed", zap.Error(err))
		}
	}

	// Track per-device current node in memory for A* pathfinding
	devCurNode := make(map[uuid.UUID]uuid.UUID)

	wfID, wfSteps := s.resolveWorkflowSteps(ctx, job.SiteID, job.WorkflowCode)

	for _, mv := range moves {
		// Check cancellation before starting movement
		curJob, err := s.execRepo.GetExecutionJobByID(ctx, job.ID)
		if err == nil && curJob.Status == domain.ExecStatusCancelling {
			_ = s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
				_ = s.execRepo.UpdateExecutionJobStatus(txCtx, job.ID, domain.ExecStatusCancelled, nil, nil, true)
				_, err := s.appendEventTx(txCtx, job, "execution.cancelled", map[string]any{
					"reason_code": "USER_CANCELLED",
				})
				return err
			})
			return
		}

		fromB := cm.BindingByID[mv.FromBindingID]
		toB := cm.BindingByID[mv.ToBindingID]

		// Choose target area: if moving to a FLOOR slot, prefer FLOOR/CARRIER area; otherwise fromB.AreaID
		targetAreaID := fromB.AreaID
		preferCarrier := fromB.LocationType == domain.LocationTypeFloor || toB.LocationType == domain.LocationTypeFloor
		if toB.LocationType == domain.LocationTypeFloor {
			targetAreaID = toB.AreaID
		}

		// Resolve station/shaft codes serving this movement (e.g. C2 -> ST-M1-LIFTER-L01..L06)
		// so the exact lifter bound to that shaft is selected even when multiple towers share one area.
		stationCodes := cm.ResolveServedStationCodes(fromB.ID)
		if len(stationCodes) == 0 {
			stationCodes = cm.ResolveServedStationCodes(toB.ID)
		}

		device, adapter, err := s.devices.Select(ctx, job.SiteID, targetAreaID, job.Environment, preferCarrier, stationCodes...)
		if err != nil {
			failJob("NO_ELIGIBLE_DEVICE", err.Error(), "")
			return
		}

		if err := validateMovementWorkflow(wfSteps, job.Environment); err != nil {
			failJob("INVALID_MOVEMENT_WORKFLOW", err.Error(), device.SN)
			return
		}
		var commandConfig struct {
			ExecTimeoutMS int `json:"exec_timeout_ms"`
		}
		_ = json.Unmarshal(device.Config, &commandConfig)
		if commandConfig.ExecTimeoutMS <= 0 {
			commandConfig.ExecTimeoutMS = 30000
		}

		leaseKey := "device:" + device.ID.String()
		leaseHeld := false
		physicalLoadHeld := false

		// Materialize execution_steps for this movement
		var execSteps []domain.ExecutionStep
		for _, ws := range wfSteps {
			execSteps = append(execSteps, domain.ExecutionStep{
				ID:          uuid.New(),
				JobID:       job.ID,
				MovementID:  mv.ID,
				WorkflowID:  wfID,
				StepNo:      ws.StepNo,
				StepCode:    ws.StepCode,
				Name:        ws.Name,
				ActionType:  ws.ActionType,
				DeviceID:    &device.ID,
				Status:      domain.StepStatusPending,
				Attempt:     0,
				MaxAttempts: ws.RetryMax + 1,
			})
		}
		if s.wfRepo != nil && len(execSteps) > 0 {
			savedSteps, err := s.wfRepo.CreateExecutionSteps(ctx, execSteps)
			if err != nil {
				failJob("STEP_PERSIST_FAILED", err.Error(), device.SN)
				return
			}
			execSteps = savedSteps
		}

		syncProgress := func(bindingID uuid.UUID, prog ports.DeviceProgress) {

			ap := cm.APByBinding[bindingID]
			rt := domain.DeviceRuntime{
				DeviceID:         device.ID,
				OnlineState:      "ONLINE",
				OpState:          prog.OpState,
				CurrentSubMapID:  ap.SubMapID,
				CurrentNodeID:    ap.AccessNodeID,
				CurrentStationID: ap.StationID,
				X:                prog.X,
				Y:                prog.Y,
				Z:                prog.Z,
				BatteryPct:       0,
				HasLoad:          prog.HasLoad,
				RawState:         json.RawMessage(fmt.Sprintf(`{"driver":%q,"current_level":%d}`, device.Driver, prog.CurrentLevel)),
			}
			if !prog.Completed {
				rt.CurrentNodeID = nil
				rt.CurrentStationID = nil
			}
			if device.DeviceClass == domain.DeviceClassLifter {
				areaID := device.AreaID
				if sm, ok := cm.ResolveSubMapForFloor(prog.CurrentLevel, &areaID); ok {
					smID := sm.ID
					rt.CurrentSubMapID = &smID
				}
				if ap.AccessNodeID != nil {
					if n, ok := cm.NodeByID[*ap.AccessNodeID]; ok {
						rt.X = n.X
						rt.Y = n.Y
					}
				}
			}
			_ = s.execRepo.UpsertDeviceRuntime(ctx, rt)
		}

		buildTargetAddress := func(targetB domain.LocationBinding) json.RawMessage {
			if device.DeviceClass != domain.DeviceClassCarrier {
				return targetB.DeviceAddress
			}
			targetAP := cm.APByBinding[targetB.ID]
			if targetAP.AccessNodeID == nil {
				return targetB.DeviceAddress
			}
			goalNode := cm.NodeByID[*targetAP.AccessNodeID]
			payload := map[string]any{}
			if len(targetB.DeviceAddress) > 0 && json.Unmarshal(targetB.DeviceAddress, &payload) != nil {
				return targetB.DeviceAddress
			}
			if payload == nil {
				payload = map[string]any{}
			}
			payload["x"] = goalNode.X
			payload["y"] = goalNode.Y
			payload["z"] = goalNode.Z
			if startNodeID, ok := devCurNode[device.ID]; ok {
				if route, rErr := engine.FindPathAStar(cm, startNodeID, goalNode.ID, 0, nil); rErr == nil && len(route.Nodes) > 0 {
					payload["path"] = route.Nodes
				}
			}
			raw, _ := json.Marshal(payload)
			return raw
		}

		if validator, ok := adapter.(ports.CommandValidator); ok {
			for _, step := range wfSteps {
				action, binding, ok := movementCommand(step, fromB, toB)
				if !ok {
					continue
				}
				timeout := step.TimeoutMS
				if timeout <= 0 {
					timeout = commandConfig.ExecTimeoutMS
				}
				cmd := domain.Command{ActionType: action, TargetAddress: buildTargetAddress(binding), TimeoutMS: timeout}
				if err := validator.ValidateCommand(ctx, device, cmd, mv.LoadUnitCode); err != nil {
					failJob("GATEWAY_PREFLIGHT_FAILED", err.Error(), device.SN)
					return
				}
			}
		}

		dispatchHardwareCmd := func(action string, targetB domain.LocationBinding, stepNo, attemptNo int, timeoutMS int) (uuid.UUID, ports.CommandReceipt, error) {
			idemKey := fmt.Sprintf("%s:%s:s%d:%s:a%d", job.ExternalExecutionID, mv.ExternalMovementID, stepNo, action, attemptNo)
			targetAddr := buildTargetAddress(targetB)
			current, err := s.execRepo.GetExecutionJobByID(ctx, job.ID)
			if err != nil {
				return uuid.Nil, ports.CommandReceipt{ErrorCode: "JOB_STATE_UNAVAILABLE", ErrorMessage: err.Error()}, err
			}
			if current.Status == domain.ExecStatusCancelling {
				return uuid.Nil, ports.CommandReceipt{ErrorCode: "JOB_CANCELLED", ErrorMessage: "execution cancellation requested"}, fmt.Errorf("execution cancellation requested")
			}
			if timeoutMS <= 0 {
				timeoutMS = commandConfig.ExecTimeoutMS
			}
			savedCmd, err := s.execRepo.InsertCommand(ctx, domain.Command{
				ID:             uuid.New(),
				SiteID:         job.SiteID,
				JobID:          job.ID,
				MovementID:     mv.ID,
				DeviceID:       device.ID,
				IdempotencyKey: idemKey,
				ActionType:     action,
				TargetSlotRef:  targetB.PhysicalSlotRef,
				TargetAddress:  targetAddr,
				TimeoutMS:      timeoutMS,
				Status:         domain.CmdStatusSent,
			})
			if err != nil {
				return uuid.Nil, ports.CommandReceipt{}, err
			}

			receipt, err := adapter.ExecuteCommand(
				ctx,
				device,
				savedCmd,
				mv.LoadUnitCode,
				func(ack ports.CommandAck) {
					resp, _ := json.Marshal(ack)
					_ = s.execRepo.UpdateCommandStatus(ctx, savedCmd.ID, domain.CmdStatusAcked, nil, nil, resp, true, false)
				},
				func(prog ports.DeviceProgress) {
					syncProgress(targetB.ID, prog)
				},
			)
			if err != nil {
				code := "ADAPTER_ERROR"
				msg := err.Error()
				commandStatus := domain.CmdStatusTimeout
				code = "GATEWAY_OUTCOME_UNKNOWN"
				_ = s.execRepo.UpdateCommandStatus(ctx, savedCmd.ID, commandStatus, &code, &msg, nil, false, true)
				return savedCmd.ID, ports.CommandReceipt{Status: commandStatus, ErrorCode: code, ErrorMessage: msg}, err
			}

			respBytes, _ := json.Marshal(receipt)
			var errCodePtr, errMsgPtr *string
			if receipt.ErrorCode != "" {
				c := receipt.ErrorCode
				errCodePtr = &c
			}
			if receipt.ErrorMessage != "" {
				m := receipt.ErrorMessage
				errMsgPtr = &m
			}
			if err := s.execRepo.UpdateCommandStatus(ctx, savedCmd.ID, receipt.Status, errCodePtr, errMsgPtr, respBytes, false, true); err != nil {
				return savedCmd.ID, ports.CommandReceipt{Status: domain.CmdStatusTimeout, ErrorCode: "COMMAND_PERSIST_FAILED", ErrorMessage: err.Error()}, err
			}
			if receipt.Status == domain.CmdStatusDone {
				if ap := cm.APByBinding[targetB.ID]; ap.AccessNodeID != nil {
					devCurNode[device.ID] = *ap.AccessNodeID
				}
			}
			return savedCmd.ID, receipt, nil
		}

		_ = s.execRepo.UpdateMovementStatus(ctx, mv.ID, "RUNNING", &device.ID, false, false)

		// Execute each workflow step sequentially with retry & audit tracking
		for idx, ws := range wfSteps {
			es := execSteps[idx]
			now := time.Now().UTC()
			es.StartedAt = &now
			es.Status = domain.StepStatusRunning
			if s.wfRepo != nil {
				_ = s.wfRepo.UpdateExecutionStep(ctx, es)
			}

			targetB := fromB
			if ws.TargetSource == "TO" {
				targetB = toB
			}

			var stepErr error
			outcomeUncertain := false
			var lastCode, lastMsg string
			maxAttempts := ws.RetryMax + 1
			if maxAttempts < 1 || job.Environment == "PRODUCTION" {
				maxAttempts = 1
			}

			for attempt := 1; attempt <= maxAttempts; attempt++ {
				es.Attempt = attempt
				stepErr = nil
				lastCode, lastMsg = "", ""

				switch ws.ActionType {
				case domain.StepActionLockResource:
					if !leaseHeld {
						if err := s.worldState.AcquireWithWait(ctx, leaseKey, job.ExternalExecutionID); err != nil {
							stepErr = err
							lastCode = "LEASE_TIMEOUT"
							lastMsg = err.Error()
						} else {
							leaseHeld = true
						}
					}

				case domain.StepActionReleaseResource:
					if leaseHeld {
						if err := s.worldState.Release(ctx, leaseKey, job.ExternalExecutionID); err != nil {
							stepErr = err
							lastCode = "LEASE_RELEASE_FAILED"
							lastMsg = err.Error()
						} else {
							leaseHeld = false
						}
					}

				case domain.StepActionWaitSignal, domain.StepActionStationIO:
					// Simulated sensor / PLC IO handshake wait (replaced by StationIO adapter in REAL mode)
					waitDur := parseWaitMS(ws.Params, 200*time.Millisecond)
					select {
					case <-ctx.Done():
						stepErr = ctx.Err()
						lastCode = "CANCELLED"
						lastMsg = ctx.Err().Error()
					case <-time.After(waitDur):
					}

				case domain.StepActionMove:
					cmdID, receipt, err := dispatchHardwareCmd("MOVE_LEVEL", targetB, ws.StepNo, attempt, ws.TimeoutMS)
					if cmdID != uuid.Nil {
						es.CommandID = &cmdID
					}
					if err != nil || receipt.Status != domain.CmdStatusDone {
						outcomeUncertain = receipt.Status == domain.CmdStatusTimeout || receipt.ErrorCode == "EXECUTION_UNCERTAIN"
						stepErr = fmt.Errorf("%s: %s", receipt.ErrorCode, receipt.ErrorMessage)
						lastCode = receipt.ErrorCode
						lastMsg = receipt.ErrorMessage
					}

				case domain.StepActionPick:
					cmdID, pickReceipt, err := dispatchHardwareCmd("PICK", fromB, ws.StepNo, attempt, ws.TimeoutMS)
					if cmdID != uuid.Nil {
						es.CommandID = &cmdID
					}
					if err != nil || pickReceipt.Status != domain.CmdStatusDone {
						outcomeUncertain = pickReceipt.Status == domain.CmdStatusTimeout || pickReceipt.ErrorCode == "EXECUTION_UNCERTAIN"
						stepErr = fmt.Errorf("%s: %s", pickReceipt.ErrorCode, pickReceipt.ErrorMessage)
						lastCode = pickReceipt.ErrorCode
						lastMsg = pickReceipt.ErrorMessage
					} else {
						physicalLoadHeld = true
						if persistErr := s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
							if err := s.execRepo.UpdateMovementStatus(txCtx, mv.ID, "PICKED", &device.ID, true, false); err != nil {
								return err
							}
							if err := s.execRepo.UpsertLoadUnitRuntime(txCtx, domain.LoadUnitRuntime{
								SiteID:       job.SiteID,
								LoadUnitCode: mv.LoadUnitCode,
								LoadUnitType: job.LoadUnitType,
								HolderType:   "DEVICE",
								DeviceID:     &device.ID,
								ActiveJobID:  &job.ID,
							}); err != nil {
								return err
							}
							_, err := s.appendEventTx(txCtx, job, "movement.picked", map[string]any{
								"movement_id":        mv.ExternalMovementID,
								"load_unit_code":     mv.LoadUnitCode,
								"device_sn":          device.SN,
								"actual_location_id": fromB.LocationCode,
								"observed_level":     pickReceipt.CurrentLevel,
							})
							return err
						}); persistErr != nil {
							stepErr = persistErr
							lastCode = "MOVEMENT_PERSIST_FAILED"
							lastMsg = persistErr.Error()
						}
					}

				case domain.StepActionPlace:
					cmdID, placeReceipt, err := dispatchHardwareCmd("PLACE", toB, ws.StepNo, attempt, ws.TimeoutMS)
					if cmdID != uuid.Nil {
						es.CommandID = &cmdID
					}
					if err != nil || placeReceipt.Status != domain.CmdStatusDone {
						outcomeUncertain = placeReceipt.Status == domain.CmdStatusTimeout || placeReceipt.ErrorCode == "EXECUTION_UNCERTAIN"
						stepErr = fmt.Errorf("%s: %s", placeReceipt.ErrorCode, placeReceipt.ErrorMessage)
						lastCode = placeReceipt.ErrorCode
						lastMsg = placeReceipt.ErrorMessage
					} else {
						physicalLoadHeld = false
						if persistErr := s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
							if err := s.execRepo.UpdateMovementStatus(txCtx, mv.ID, "COMPLETED", &device.ID, false, true); err != nil {
								return err
							}
							slotRef := toB.PhysicalSlotRef
							locCode := toB.LocationCode
							if err := s.execRepo.UpsertLoadUnitRuntime(txCtx, domain.LoadUnitRuntime{
								SiteID:             job.SiteID,
								LoadUnitCode:       mv.LoadUnitCode,
								LoadUnitType:       job.LoadUnitType,
								HolderType:         "LOCATION",
								PhysicalSlotRef:    &slotRef,
								ExternalLocationID: toB.ExternalLocationID,
								LocationCode:       &locCode,
							}); err != nil {
								return err
							}
							_, err := s.appendEventTx(txCtx, job, "movement.placed", map[string]any{
								"movement_id":        mv.ExternalMovementID,
								"load_unit_code":     mv.LoadUnitCode,
								"device_sn":          device.SN,
								"actual_location_id": toB.LocationCode,
								"observed_level":     placeReceipt.CurrentLevel,
							})
							return err
						}); persistErr != nil {
							stepErr = persistErr
							lastCode = "MOVEMENT_PERSIST_FAILED"
							lastMsg = persistErr.Error()
						}
					}
				}

				if stepErr == nil || outcomeUncertain || lastCode == "GATEWAY_OUTCOME_UNKNOWN" || lastCode == "COMMAND_PERSIST_FAILED" || lastCode == "MOVEMENT_PERSIST_FAILED" {
					break
				}
			}

			fin := time.Now().UTC()
			es.FinishedAt = &fin
			if stepErr != nil {
				errStr := lastMsg
				if errStr == "" {
					errStr = stepErr.Error()
				}
				es.ErrorMessage = &errStr
				if ws.OnFail == domain.OnFailSkip && job.Environment == "SIMULATION" && (ws.ActionType == domain.StepActionWaitSignal || ws.ActionType == domain.StepActionStationIO) {
					es.Status = domain.StepStatusSkipped
					if s.wfRepo != nil {
						_ = s.wfRepo.UpdateExecutionStep(ctx, es)
					}
					continue
				}
				es.Status = domain.StepStatusFailed
				if s.wfRepo != nil {
					_ = s.wfRepo.UpdateExecutionStep(ctx, es)
				}
				if leaseHeld {
					leaseCtx, leaseCancel := context.WithTimeout(context.Background(), 3*time.Second)
					var leaseErr error
					if physicalLoadHeld || outcomeUncertain || lastCode == "GATEWAY_OUTCOME_UNKNOWN" || lastCode == "COMMAND_PERSIST_FAILED" || lastCode == "MOVEMENT_PERSIST_FAILED" || lastCode == "LEASE_RELEASE_FAILED" {
						leaseErr = s.worldState.Hold(leaseCtx, leaseKey, job.ExternalExecutionID, errStr)
					} else {
						leaseErr = s.worldState.Release(leaseCtx, leaseKey, job.ExternalExecutionID)
					}
					leaseCancel()
					if leaseErr != nil {
						s.log.Error("resource lease finalization failed", zap.Error(leaseErr))
					}
				}
				_ = s.execRepo.UpdateMovementStatus(ctx, mv.ID, "FAILED", &device.ID, false, false)
				if lastCode == "" {
					lastCode = "WORKFLOW_STEP_FAILED"
				}
				failJob(lastCode, fmt.Sprintf("step %s failed: %s", ws.StepCode, errStr), device.SN)
				return
			}

			es.Status = domain.StepStatusDone
			if s.wfRepo != nil {
				_ = s.wfRepo.UpdateExecutionStep(ctx, es)
			}
		}

		if leaseHeld {
			failJob("LEASE_NOT_RELEASED", "resource remains held for reconciliation", device.SN)
			return
		}
	}

	_ = s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		if err := s.execRepo.UpdateExecutionJobStatus(txCtx, job.ID, domain.ExecStatusCompleted, nil, nil, true); err != nil {
			return err
		}
		_, err := s.appendEventTx(txCtx, job, "execution.completed", map[string]any{
			"finished_at": time.Now().UTC().Format(time.RFC3339),
		})
		return err
	})
}

func (s *Service) ListExecutions(ctx context.Context, siteID uuid.UUID, limit int) ([]domain.ExecutionJob, error) {
	return s.execRepo.ListExecutionJobsBySite(ctx, siteID, limit)
}

func (s *Service) GetExecutionDetail(ctx context.Context, idOrExternal string) (ExecutionDetail, error) {
	var job domain.ExecutionJob
	var err error
	if uid, parseErr := uuid.Parse(idOrExternal); parseErr == nil {
		job, err = s.execRepo.GetExecutionJobByID(ctx, uid)
	} else {
		job, err = s.execRepo.GetExecutionJobByExternalID(ctx, idOrExternal)
	}
	if err != nil {
		return ExecutionDetail{}, err
	}
	moves, err := s.execRepo.ListMovementsByJob(ctx, job.ID)
	if err != nil {
		return ExecutionDetail{}, err
	}
	cmds, err := s.execRepo.ListCommandsByJob(ctx, job.ID)
	if err != nil {
		return ExecutionDetail{}, err
	}
	events, err := s.execRepo.ListOutboxEventsByExecution(ctx, job.ExternalExecutionID, 0)
	if err != nil {
		return ExecutionDetail{}, err
	}
	var steps []domain.ExecutionStep
	if s.wfRepo != nil {
		steps, _ = s.wfRepo.ListExecutionStepsByJob(ctx, job.ID)
	}
	if steps == nil {
		steps = []domain.ExecutionStep{}
	}
	return ExecutionDetail{
		Job:       job,
		Movements: moves,
		Steps:     steps,
		Commands:  cmds,
		Events:    events,
	}, nil
}

func (s *Service) ListExecutionEvents(ctx context.Context, idOrExternal string, afterSequence int64) ([]domain.OutboxEvent, error) {
	detail, err := s.GetExecutionDetail(ctx, idOrExternal)
	if err != nil {
		return nil, err
	}
	return s.execRepo.ListOutboxEventsByExecution(ctx, detail.Job.ExternalExecutionID, afterSequence)
}

func (s *Service) CancelExecution(ctx context.Context, idOrExternal string) (domain.ExecutionJob, error) {
	detail, err := s.GetExecutionDetail(ctx, idOrExternal)
	if err != nil {
		return domain.ExecutionJob{}, err
	}
	job := detail.Job
	if job.Status == domain.ExecStatusCompleted || job.Status == domain.ExecStatusCancelled || job.Status == domain.ExecStatusFailed {
		return job, fmt.Errorf("%w: execution already in terminal status %s", domain.ErrConflict, job.Status)
	}
	if err := s.execRepo.UpdateExecutionJobStatus(ctx, job.ID, domain.ExecStatusCancelling, nil, nil, false); err != nil {
		return domain.ExecutionJob{}, err
	}
	devices, err := s.execRepo.ListDevicesBySite(ctx, job.SiteID)
	if err != nil {
		return domain.ExecutionJob{}, err
	}
	for _, command := range detail.Commands {
		if command.Status != domain.CmdStatusSent && command.Status != domain.CmdStatusAcked {
			continue
		}
		for _, entry := range devices {
			dev := entry.Device
			if dev.ID != command.DeviceID {
				continue
			}
			adapter, err := s.adapters.Resolve(dev, job.Environment)
			if err != nil {
				return domain.ExecutionJob{}, err
			}
			state, err := adapter.QueryState(ctx, dev)
			if err != nil {
				return domain.ExecutionJob{}, err
			}
			if state.ActiveCmdID == command.ID.String() {
				if err := adapter.CancelCommand(ctx, dev, command.ID.String()); err != nil {
					return domain.ExecutionJob{}, err
				}
			}
		}
	}
	return s.execRepo.GetExecutionJobByID(ctx, job.ID)
}

func (s *Service) GetSiteRuntime(ctx context.Context, siteID uuid.UUID) (SiteRuntimeSnapshot, error) {
	devs, err := s.devices.ListDevices(ctx, siteID)
	if err != nil {
		return SiteRuntimeSnapshot{}, err
	}
	lus, err := s.execRepo.ListLoadUnitsBySite(ctx, siteID)
	if err != nil {
		return SiteRuntimeSnapshot{}, err
	}
	jobs, err := s.execRepo.ListExecutionJobsBySite(ctx, siteID, 20)
	if err != nil {
		return SiteRuntimeSnapshot{}, err
	}
	return SiteRuntimeSnapshot{
		SiteID:     siteID,
		Devices:    devs,
		LoadUnits:  lus,
		RecentJobs: jobs,
	}, nil
}

func validateMovementWorkflow(steps []domain.WorkflowStep, environment string) error {
	locked, picked, placed := false, false, false
	for _, step := range steps {
		switch step.ActionType {
		case domain.StepActionLockResource:
			if locked {
				return fmt.Errorf("duplicate resource lock")
			}
			locked = true
		case domain.StepActionReleaseResource:
			if !locked || !placed {
				return fmt.Errorf("resource release before placement")
			}
			locked = false
		case domain.StepActionMove:
			if !locked {
				return fmt.Errorf("move requires resource lock")
			}
		case domain.StepActionPick:
			if !locked || picked || placed {
				return fmt.Errorf("pick requires lock and exactly one unpicked load")
			}
			picked = true
		case domain.StepActionPlace:
			if !locked || !picked || placed {
				return fmt.Errorf("place requires locked picked load")
			}
			placed = true
		case domain.StepActionWaitSignal, domain.StepActionStationIO:
			if environment != "SIMULATION" {
				return fmt.Errorf("real station IO requires a Gateway IO command implementation")
			}
		default:
			return fmt.Errorf("unsupported workflow action %s", step.ActionType)
		}
	}
	if locked || !picked || !placed {
		return fmt.Errorf("movement requires lock, pick, place and release")
	}
	return nil
}
func movementCommand(step domain.WorkflowStep, from, to domain.LocationBinding) (string, domain.LocationBinding, bool) {
	switch step.ActionType {
	case domain.StepActionPick:
		return "PICK", from, true
	case domain.StepActionPlace:
		return "PLACE", to, true
	case domain.StepActionMove:
		if step.TargetSource == "TO" {
			return "MOVE_LEVEL", to, true
		}
		return "MOVE_LEVEL", from, true
	default:
		return "", domain.LocationBinding{}, false
	}
}

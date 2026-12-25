package execution

import (
	"context"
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

// PendingVerificationSummary surfaces the exact movement, device, command, and reason
// awaiting verification so operators or reconcilers can act safely.
type PendingVerificationSummary struct {
	MovementID         uuid.UUID  `json:"movement_id"`
	ExternalMovementID string     `json:"external_movement_id"`
	MovementNo         int        `json:"movement_no"`
	FromLocationCode   string     `json:"from_location_code,omitempty"`
	ToLocationCode     string     `json:"to_location_code,omitempty"`
	DeviceID           *uuid.UUID `json:"device_id,omitempty"`
	DeviceSN           string     `json:"device_sn,omitempty"`
	CommandID          *uuid.UUID `json:"command_id,omitempty"`
	IdempotencyKey     string     `json:"idempotency_key,omitempty"`
	VendorTaskID       string     `json:"vendor_task_id,omitempty"`
	MapVersionID       uuid.UUID  `json:"map_version_id"`
	ReasonCode         string     `json:"reason_code,omitempty"`
	ReasonMessage      string     `json:"reason_message,omitempty"`
}

// VerifyMovementInput records an operator or reconciler verification decision for a movement.
type VerifyMovementInput struct {
	Outcome            string `json:"outcome" binding:"required"` // COMPLETED | FAILED | UNKNOWN
	Source             string `json:"source"`                     // OPERATOR | VENDOR_RECONCILE | ...
	ObservedLocationID string `json:"observed_location_id,omitempty"`
	VendorTaskID       string `json:"vendor_task_id,omitempty"`
	Note               string `json:"note,omitempty"`
}

func isInProgressCommandStatus(st domain.CommandStatus) bool {
	return st == domain.CmdStatusAcked || st == domain.CmdStatusSent || st == domain.CmdStatusPending
}

func (s *Service) releaseMovementLeases(ctx context.Context, job domain.ExecutionJob, mv domain.ExecutionMovement) error {
	if s.worldState == nil {
		return nil
	}
	releaseCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()

	var firstErr error
	var failedKeys []string
	if mv.AssignedDeviceID != nil {
		key := "device:" + mv.AssignedDeviceID.String()
		if err := s.worldState.Release(releaseCtx, key, job.ExternalExecutionID); err != nil {
			firstErr = err
			failedKeys = append(failedKeys, key)
		}
	}
	loadKey := fmt.Sprintf("load:%s:%s", job.SiteID.String(), mv.LoadUnitCode)
	if err := s.worldState.Release(releaseCtx, loadKey, job.ExternalExecutionID); err != nil {
		if firstErr == nil {
			firstErr = err
		}
		failedKeys = append(failedKeys, loadKey)
	}
	// If this movement picked from a buffer and has already moved the load off it, ensure the buffer lease is also released.
	if cm, cmErr := s.mapCache.GetOrLoad(releaseCtx, job.MapVersionID); cmErr == nil {
		if fromB, ok := cm.BindingByID[mv.FromBindingID]; ok && isBufferBinding(fromB) {
			bufKey := bufferLeaseKey(job.SiteID, fromB)
			if err := s.worldState.Release(releaseCtx, bufKey, job.ExternalExecutionID); err != nil {
				if firstErr == nil {
					firstErr = err
				}
				failedKeys = append(failedKeys, bufKey)
			}
		}
	}
	if firstErr != nil {
		_ = s.txMgr.WithTx(releaseCtx, func(txCtx context.Context) error {
			_, err := s.appendEventTx(txCtx, job, "resource.release_pending", map[string]any{
				"movement_id":          mv.ID.String(),
				"external_movement_id": mv.ExternalMovementID,
				"resource_keys":        failedKeys,
				"error":                firstErr.Error(),
			})
			return err
		})
		return firstErr
	}
	return nil
}

func extractVendorTaskID(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var m map[string]any
	if json.Unmarshal(raw, &m) != nil {
		return ""
	}
	for _, key := range []string{"vendor_task_id", "CommandID", "command_id", "task_id"} {
		if v, ok := m[key].(string); ok && strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func (s *Service) buildPendingVerificationSummary(ctx context.Context, job domain.ExecutionJob, moves []domain.ExecutionMovement, cmds []domain.Command) *PendingVerificationSummary {
	var pendingMv *domain.ExecutionMovement
	for i := range moves {
		if moves[i].Status == "PENDING_VERIFICATION" {
			pendingMv = &moves[i]
			break
		}
	}
	if pendingMv == nil {
		return nil
	}

	summary := &PendingVerificationSummary{
		MovementID:         pendingMv.ID,
		ExternalMovementID: pendingMv.ExternalMovementID,
		MovementNo:         pendingMv.MovementNo,
		DeviceID:           pendingMv.AssignedDeviceID,
		MapVersionID:       job.MapVersionID,
	}
	if job.ErrorCode != nil {
		summary.ReasonCode = *job.ErrorCode
	}
	if job.ErrorMessage != nil {
		summary.ReasonMessage = *job.ErrorMessage
	}

	if cm, err := s.mapCache.GetOrLoad(ctx, job.MapVersionID); err == nil && cm != nil {
		if fb, ok := cm.BindingByID[pendingMv.FromBindingID]; ok {
			summary.FromLocationCode = fb.LocationCode
		}
		if tb, ok := cm.BindingByID[pendingMv.ToBindingID]; ok {
			summary.ToLocationCode = tb.LocationCode
		}
	}

	// Find latest command for this movement
	for i := len(cmds) - 1; i >= 0; i-- {
		if cmds[i].MovementID == pendingMv.ID {
			cmdID := cmds[i].ID
			summary.CommandID = &cmdID
			summary.IdempotencyKey = cmds[i].IdempotencyKey
			summary.VendorTaskID = extractVendorTaskID(cmds[i].ResponsePayload)
			if summary.DeviceID == nil {
				devID := cmds[i].DeviceID
				summary.DeviceID = &devID
			}
			break
		}
	}

	if summary.DeviceID != nil {
		if devs, err := s.execRepo.ListDevicesBySite(ctx, job.SiteID); err == nil {
			for _, d := range devs {
				if d.Device.ID == *summary.DeviceID {
					summary.DeviceSN = d.Device.SN
					break
				}
			}
		}
	}

	return summary
}

// applyMovementCompletedTx applies a confirmed movement completion inside an existing DB transaction.
// Shared between direct adapter completion, vendor reconciliation, and operator verification.
func (s *Service) applyMovementCompletedTx(
	txCtx context.Context,
	job domain.ExecutionJob,
	mv domain.ExecutionMovement,
	fromB, toB domain.LocationBinding,
	fromStationCode, toStationCode string,
	deviceID *uuid.UUID,
	deviceSN string,
	vendorTaskID string,
	source string,
	note string,
) error {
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
	payload := map[string]any{
		"movement_id":        mv.ExternalMovementID,
		"load_unit_code":     mv.LoadUnitCode,
		"device_sn":          deviceSN,
		"map_version_id":     job.MapVersionID.String(),
		"from_location_id":   fromB.LocationCode,
		"from_station_code":  fromStationCode,
		"actual_location_id": toB.LocationCode,
		"to_station_code":    toStationCode,
		"source":             source,
	}
	if vendorTaskID != "" {
		payload["vendor_task_id"] = vendorTaskID
	}
	if note != "" {
		payload["note"] = note
	}
	_, err := s.appendEventTx(txCtx, job, "movement.placed", payload)
	return err
}

// VerifyMovement applies a verification outcome (COMPLETED, FAILED, or UNKNOWN) to a movement
// in PENDING_VERIFICATION using a conditional DB update so concurrent verifications apply at most once.
// If the movement is confirmed COMPLETED and more PENDING movements remain, the job is moved to RUNNING
// in the same transaction and resumed from the next unexecuted movement using the job's map_version_id.
func (s *Service) VerifyMovement(ctx context.Context, jobIDOrExternal, movementIDOrExternal string, in VerifyMovementInput) (ExecutionDetail, error) {
	return s.applyMovementOutcome(ctx, jobIDOrExternal, movementIDOrExternal, "PENDING_VERIFICATION", in)
}

func (s *Service) applyMovementOutcome(ctx context.Context, jobIDOrExternal, movementIDOrExternal, expectedFromStatus string, in VerifyMovementInput) (ExecutionDetail, error) {
	outcome := strings.ToUpper(strings.TrimSpace(in.Outcome))
	if outcome != "COMPLETED" && outcome != "FAILED" && outcome != "UNKNOWN" {
		return ExecutionDetail{}, fmt.Errorf("%w: verification outcome must be COMPLETED, FAILED, or UNKNOWN", domain.ErrInvalidInput)
	}
	source := strings.TrimSpace(in.Source)
	if source == "" {
		source = "OPERATOR"
	}

	detail, err := s.GetExecutionDetail(ctx, jobIDOrExternal)
	if err != nil {
		return ExecutionDetail{}, err
	}
	job := detail.Job

	// Locate target movement by UUID or external_movement_id
	var targetMv *domain.ExecutionMovement
	mvUID, mvIsUUID := uuid.Parse(movementIDOrExternal)
	for i := range detail.Movements {
		m := &detail.Movements[i]
		if (mvIsUUID == nil && m.ID == mvUID) || m.ExternalMovementID == movementIDOrExternal {
			targetMv = m
			break
		}
	}
	if targetMv == nil {
		return ExecutionDetail{}, fmt.Errorf("%w: movement %q not found in execution %s", domain.ErrNotFound, movementIDOrExternal, job.ExternalExecutionID)
	}

	verifiedAt := time.Now().UTC()

	// Insufficient evidence -> remain in PENDING_VERIFICATION and log audit event
	if outcome == "UNKNOWN" {
		if targetMv.Status != "PENDING_VERIFICATION" {
			return detail, fmt.Errorf("%w: movement %s is in status %s, expected PENDING_VERIFICATION", domain.ErrConflict, targetMv.ExternalMovementID, targetMv.Status)
		}
		if err := s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
			_, err := s.appendEventTx(txCtx, job, "movement.verification_deferred", map[string]any{
				"movement_id":          targetMv.ID.String(),
				"external_movement_id": targetMv.ExternalMovementID,
				"source":               source,
				"verified_at":          verifiedAt.Format(time.RFC3339),
				"outcome":              outcome,
				"note":                 in.Note,
			})
			return err
		}); err != nil {
			return ExecutionDetail{}, err
		}
		return s.GetExecutionDetail(ctx, job.ID.String())
	}

	cm, err := s.mapCache.GetOrLoad(ctx, job.MapVersionID)
	if err != nil {
		return ExecutionDetail{}, err
	}
	fromB := cm.BindingByID[targetMv.FromBindingID]
	toB := cm.BindingByID[targetMv.ToBindingID]

	// Resolve station codes & device info for audit trail
	fromStationCode, toStationCode := "", ""
	if ap, err := cm.SelectAccessPoint(fromB.ID, engine.AccessPointQuery{Operation: "PICK"}); err == nil && ap.StationID != nil {
		fromStationCode = cm.StationByID[*ap.StationID].Code
	}
	if ap, err := cm.SelectAccessPoint(toB.ID, engine.AccessPointQuery{Operation: "PLACE"}); err == nil && ap.StationID != nil {
		toStationCode = cm.StationByID[*ap.StationID].Code
	}

	var lastCmd *domain.Command
	for i := len(detail.Commands) - 1; i >= 0; i-- {
		if detail.Commands[i].MovementID == targetMv.ID {
			c := detail.Commands[i]
			lastCmd = &c
			break
		}
	}
	vendorTaskID := strings.TrimSpace(in.VendorTaskID)
	if vendorTaskID == "" && lastCmd != nil {
		vendorTaskID = extractVendorTaskID(lastCmd.ResponsePayload)
	}
	deviceSN := ""
	if targetMv.AssignedDeviceID != nil {
		if devs, dErr := s.execRepo.ListDevicesBySite(ctx, job.SiteID); dErr == nil {
			for _, d := range devs {
				if d.Device.ID == *targetMv.AssignedDeviceID {
					deviceSN = d.Device.SN
					break
				}
			}
		}
	}

	shouldResume := false
	conflictDetected := false
	var conflictExistingStatus string

	// Special case: verifying a PICK command as COMPLETED transitions the movement to PICKED
	// (NOT COMPLETED), releases the source buffer reservation if picking from a buffer,
	// and resumes PLACE on the exact same assigned device.
	if outcome == "COMPLETED" && lastCmd != nil && lastCmd.ActionType == "PICK" {
		err = s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
			devID := lastCmd.DeviceID
			transitioned, tErr := s.execRepo.TransitionMovementStatus(
				txCtx,
				targetMv.ID,
				expectedFromStatus,
				"PICKED",
				&devID,
				true,
				false,
			)
			if tErr != nil {
				return tErr
			}
			if !transitioned {
				conflictDetected = true
				freshMoves, _ := s.execRepo.ListMovementsByJob(txCtx, job.ID)
				for _, fm := range freshMoves {
					if fm.ID == targetMv.ID {
						conflictExistingStatus = fm.Status
						break
					}
				}
				if conflictExistingStatus != "" && conflictExistingStatus != "PICKED" && conflictExistingStatus != "COMPLETED" {
					_, _ = s.appendEventTx(txCtx, job, "movement.verification_conflict", map[string]any{
						"movement_id":          targetMv.ID.String(),
						"external_movement_id": targetMv.ExternalMovementID,
						"existing_status":      conflictExistingStatus,
						"incoming_outcome":     outcome,
						"source":               source,
						"verified_at":          verifiedAt.Format(time.RFC3339),
						"note":                 in.Note,
					})
				}
				return nil
			}

			meta, _ := json.Marshal(map[string]any{
				"vendor_task_id": vendorTaskID,
				"verified_by":    source,
				"verified_at":    verifiedAt.Format(time.RFC3339),
				"outcome":        outcome,
				"note":           in.Note,
			})
			if err := s.execRepo.UpdateCommandStatus(txCtx, lastCmd.ID, domain.CmdStatusDone, nil, nil, meta, false, true); err != nil {
				return err
			}
			if s.wfRepo != nil {
				if steps, sErr := s.wfRepo.ListExecutionStepsByJob(txCtx, job.ID); sErr == nil {
					fin := verifiedAt
					for _, st := range steps {
						if st.MovementID != targetMv.ID {
							continue
						}
						if st.ActionType == domain.StepActionLockResource ||
							(st.ActionType == domain.StepActionMove && st.StepNo <= 2) ||
							st.ActionType == domain.StepActionPick {
							if st.Status != domain.StepStatusDone {
								st.Status = domain.StepStatusDone
								st.ErrorMessage = nil
								st.FinishedAt = &fin
								if err := s.wfRepo.UpdateExecutionStep(txCtx, st); err != nil {
									return err
								}
							}
						}
					}
				}
			}
			if err := s.execRepo.UpsertLoadUnitRuntime(txCtx, domain.LoadUnitRuntime{
				SiteID:       job.SiteID,
				LoadUnitCode: targetMv.LoadUnitCode,
				LoadUnitType: job.LoadUnitType,
				HolderType:   "DEVICE",
				DeviceID:     &devID,
				ActiveJobID:  &job.ID,
			}); err != nil {
				return err
			}
			if _, err := s.appendEventTx(txCtx, job, "movement.verified", map[string]any{
				"movement_id":          targetMv.ID.String(),
				"external_movement_id": targetMv.ExternalMovementID,
				"action_type":          "PICK",
				"source":               source,
				"verified_at":          verifiedAt.Format(time.RFC3339),
				"outcome":              outcome,
				"device_sn":            deviceSN,
				"vendor_task_id":       vendorTaskID,
				"note":                 in.Note,
			}); err != nil {
				return err
			}
			if _, err := s.appendEventTx(txCtx, job, "movement.picked", map[string]any{
				"movement_id":        targetMv.ExternalMovementID,
				"load_unit_code":     targetMv.LoadUnitCode,
				"device_sn":          deviceSN,
				"actual_location_id": fromB.LocationCode,
				"buffer_vacated":     isBufferBinding(fromB),
				"source":             source,
			}); err != nil {
				return err
			}
			if err := s.execRepo.UpdateExecutionJobStatus(txCtx, job.ID, domain.ExecStatusRunning, nil, nil, false); err != nil {
				return err
			}
			shouldResume = true
			return nil
		})
		if err != nil {
			return ExecutionDetail{}, err
		}
		if conflictDetected {
			return ExecutionDetail{}, fmt.Errorf("%w: movement %s already transitioned (status=%s)", domain.ErrConflict, targetMv.ExternalMovementID, conflictExistingStatus)
		}

		// B confirmed PICK from buffer -> release buffer reservation so waiting jobs can proceed,
		// and release RECONCILIATION hold on device B so B can execute PLACE.
		if s.worldState != nil {
			relCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			if isBufferBinding(fromB) {
				bufKey := bufferLeaseKey(job.SiteID, fromB)
				if relErr := s.worldState.Release(relCtx, bufKey, job.ExternalExecutionID); relErr == nil {
					_ = s.txMgr.WithTx(relCtx, func(txCtx context.Context) error {
						_, err := s.appendEventTx(txCtx, job, "buffer.released", map[string]any{
							"movement_id":          targetMv.ExternalMovementID,
							"load_unit_code":       targetMv.LoadUnitCode,
							"device_sn":            deviceSN,
							"buffer_location_code": fromB.LocationCode,
							"lease_key":            bufKey,
						})
						return err
					})
				}
			}
			_ = s.worldState.Release(relCtx, "device:"+lastCmd.DeviceID.String(), job.ExternalExecutionID)
			cancel()
		}

		if shouldResume && !s.disableAutoResume {
			go s.resumeJob(job.ID)
		}
		return s.GetExecutionDetail(ctx, job.ID.String())
	}

	err = s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		markPicked := outcome == "COMPLETED"
		markPlaced := outcome == "COMPLETED"
		transitioned, err := s.execRepo.TransitionMovementStatus(
			txCtx,
			targetMv.ID,
			expectedFromStatus,
			outcome,
			targetMv.AssignedDeviceID,
			markPicked,
			markPlaced,
		)
		if err != nil {
			return err
		}
		if !transitioned {
			conflictDetected = true
			// Inspect current persisted status to log conflicting late/concurrent verification
			freshMoves, _ := s.execRepo.ListMovementsByJob(txCtx, job.ID)
			for _, fm := range freshMoves {
				if fm.ID == targetMv.ID {
					conflictExistingStatus = fm.Status
					break
				}
			}
			if conflictExistingStatus != "" && conflictExistingStatus != outcome {
				_, _ = s.appendEventTx(txCtx, job, "movement.verification_conflict", map[string]any{
					"movement_id":          targetMv.ID.String(),
					"external_movement_id": targetMv.ExternalMovementID,
					"existing_status":      conflictExistingStatus,
					"incoming_outcome":     outcome,
					"source":               source,
					"verified_at":          verifiedAt.Format(time.RFC3339),
					"note":                 in.Note,
				})
			}
			return nil
		}

		// Update execution steps for this movement if workflow repo is configured
		if s.wfRepo != nil {
			if steps, sErr := s.wfRepo.ListExecutionStepsByJob(txCtx, job.ID); sErr == nil {
				fin := verifiedAt
				for _, st := range steps {
					if st.MovementID != targetMv.ID || st.Status == domain.StepStatusDone {
						continue
					}
					if outcome == "COMPLETED" {
						st.Status = domain.StepStatusDone
						st.ErrorMessage = nil
					} else {
						st.Status = domain.StepStatusFailed
						if in.Note != "" {
							n := in.Note
							st.ErrorMessage = &n
						}
					}
					st.FinishedAt = &fin
					if err := s.wfRepo.UpdateExecutionStep(txCtx, st); err != nil {
						return err
					}
				}
			}
		}

		// Update the movement's command status with verification evidence
		if lastCmd != nil {
			meta, _ := json.Marshal(map[string]any{
				"vendor_task_id": vendorTaskID,
				"verified_by":    source,
				"verified_at":    verifiedAt.Format(time.RFC3339),
				"outcome":        outcome,
				"note":           in.Note,
			})
			if outcome == "COMPLETED" {
				if err := s.execRepo.UpdateCommandStatus(txCtx, lastCmd.ID, domain.CmdStatusDone, nil, nil, meta, false, true); err != nil {
					return err
				}
			} else {
				c := "VERIFICATION_FAILED"
				m := in.Note
				if m == "" {
					m = "movement verified as failed"
				}
				if err := s.execRepo.UpdateCommandStatus(txCtx, lastCmd.ID, domain.CmdStatusFailed, &c, &m, meta, false, true); err != nil {
					return err
				}
			}
		}

		if outcome == "COMPLETED" {
			if _, err := s.appendEventTx(txCtx, job, "movement.verified", map[string]any{
				"movement_id":          targetMv.ID.String(),
				"external_movement_id": targetMv.ExternalMovementID,
				"source":               source,
				"verified_at":          verifiedAt.Format(time.RFC3339),
				"outcome":              outcome,
				"actual_location_id":   toB.LocationCode,
				"vendor_task_id":       vendorTaskID,
				"note":                 in.Note,
			}); err != nil {
				return err
			}
			if err := s.applyMovementCompletedTx(txCtx, job, *targetMv, fromB, toB, fromStationCode, toStationCode, targetMv.AssignedDeviceID, deviceSN, vendorTaskID, source, in.Note); err != nil {
				return err
			}

			// Check remaining movements in this job
			allMoves, err := s.execRepo.ListMovementsByJob(txCtx, job.ID)
			if err != nil {
				return err
			}
			hasRemaining := false
			for _, m := range allMoves {
				if m.ID != targetMv.ID && m.Status == "PENDING" {
					hasRemaining = true
					break
				}
			}
			if hasRemaining {
				if err := s.execRepo.UpdateExecutionJobStatus(txCtx, job.ID, domain.ExecStatusRunning, nil, nil, false); err != nil {
					return err
				}
				shouldResume = true
			} else {
				if err := s.execRepo.UpdateExecutionJobStatus(txCtx, job.ID, domain.ExecStatusCompleted, nil, nil, true); err != nil {
					return err
				}
				if _, err := s.appendEventTx(txCtx, job, "execution.completed", map[string]any{
					"finished_at": verifiedAt.Format(time.RFC3339),
					"verified_by": source,
				}); err != nil {
					return err
				}
			}
			return nil
		}

		// outcome == "FAILED"
		lastLoc := fromB
		if obs := strings.TrimSpace(in.ObservedLocationID); obs != "" {
			if b, ok := resolveBinding(cm.Snapshot.Bindings, obs); ok {
				lastLoc = b
			}
		}
		slotRef := lastLoc.PhysicalSlotRef
		locCode := lastLoc.LocationCode
		if err := s.execRepo.UpsertLoadUnitRuntime(txCtx, domain.LoadUnitRuntime{
			SiteID:             job.SiteID,
			LoadUnitCode:       targetMv.LoadUnitCode,
			LoadUnitType:       job.LoadUnitType,
			HolderType:         "LOCATION",
			PhysicalSlotRef:    &slotRef,
			ExternalLocationID: lastLoc.ExternalLocationID,
			LocationCode:       &locCode,
		}); err != nil {
			return err
		}

		if _, err := s.appendEventTx(txCtx, job, "movement.verified", map[string]any{
			"movement_id":             targetMv.ID.String(),
			"external_movement_id":    targetMv.ExternalMovementID,
			"source":                  source,
			"verified_at":             verifiedAt.Format(time.RFC3339),
			"outcome":                 outcome,
			"last_evidenced_location": lastLoc.LocationCode,
			"vendor_task_id":          vendorTaskID,
			"note":                    in.Note,
		}); err != nil {
			return err
		}

		errCode := "VERIFICATION_FAILED"
		errMsg := strings.TrimSpace(in.Note)
		if errMsg == "" {
			errMsg = fmt.Sprintf("movement %s verified as failed (last evidenced location: %s)", targetMv.ExternalMovementID, lastLoc.LocationCode)
		}
		if err := s.execRepo.UpdateExecutionJobStatus(txCtx, job.ID, domain.ExecStatusFailed, &errCode, &errMsg, true); err != nil {
			return err
		}
		_, err = s.appendEventTx(txCtx, job, "execution.failed", map[string]any{
			"reason_code":             errCode,
			"message":                 errMsg,
			"device_sn":               deviceSN,
			"last_evidenced_location": lastLoc.LocationCode,
			"source":                  source,
		})
		return err
	})
	if err != nil {
		return ExecutionDetail{}, err
	}
	if conflictDetected {
		return ExecutionDetail{}, fmt.Errorf("%w: movement %s already transitioned (status=%s)", domain.ErrConflict, targetMv.ExternalMovementID, conflictExistingStatus)
	}

	// Release held leases after state is safely committed.
	// If lease release fails, do NOT launch the next movement yet — RecoverInterruptedExecutions
	// will retry releasing the leases and resume only when resources are ready.
	leaseReleased := true
	if relErr := s.releaseMovementLeases(context.Background(), job, *targetMv); relErr != nil {
		leaseReleased = false
		s.log.Warn("lease release failed after verification; deferring next movement",
			zap.String("execution_id", job.ExternalExecutionID),
			zap.String("movement_id", targetMv.ExternalMovementID),
			zap.Error(relErr),
		)
	}

	if shouldResume && leaseReleased && !s.disableAutoResume {
		go s.resumeJob(job.ID)
	}

	return s.GetExecutionDetail(ctx, job.ID.String())
}

// ReconcileExecution queries the device/vendor adapter (when it implements TaskReconciler)
// for a movement currently in PENDING_VERIFICATION.
// - If the vendor reports still running (ACKED/SENT), the movement remains PENDING_VERIFICATION.
// - If the vendor confirms DONE or FAILED, VerifyMovement applies the outcome atomically.
func (s *Service) ReconcileExecution(ctx context.Context, jobIDOrExternal string) (ExecutionDetail, error) {
	detail, err := s.GetExecutionDetail(ctx, jobIDOrExternal)
	if err != nil {
		return ExecutionDetail{}, err
	}
	if detail.PendingVerification == nil || detail.PendingVerification.CommandID == nil {
		return detail, nil
	}
	pv := detail.PendingVerification

	var targetCmd *domain.Command
	for i := range detail.Commands {
		if detail.Commands[i].ID == *pv.CommandID {
			c := detail.Commands[i]
			targetCmd = &c
			break
		}
	}
	if targetCmd == nil {
		return detail, nil
	}

	dev, adapter, err := s.assignedAdapter(ctx, detail.Job, &targetCmd.DeviceID)
	if err != nil {
		return detail, err
	}
	reconciler, ok := adapter.(ports.TaskReconciler)
	if !ok {
		return detail, nil
	}

	recReceipt, found, err := reconciler.ReconcileCommand(ctx, dev, *targetCmd)
	if err != nil || !found {
		return detail, nil
	}

	switch recReceipt.Status {
	case domain.CmdStatusDone:
		switch targetCmd.ActionType {
		case "PICK":
			for _, mv := range detail.Movements {
				if mv.ID == pv.MovementID {
					if _, err := s.markPickCompletedAndResume(ctx, detail.Job, mv, *targetCmd, dev, recReceipt); err != nil {
						return detail, err
					}
					return s.GetExecutionDetail(ctx, detail.Job.ID.String())
				}
			}
			return detail, domain.ErrNotFound
		case "TRANSFER", "PLACE":
			// Completion of these commands confirms arrival at the destination.
		default:
			return detail, nil
		}
		return s.VerifyMovement(ctx, detail.Job.ID.String(), pv.MovementID.String(), VerifyMovementInput{
			Outcome:      "COMPLETED",
			Source:       "VENDOR_RECONCILE",
			VendorTaskID: recReceipt.CommandID,
			Note:         "reconciled as completed via vendor API",
		})
	case domain.CmdStatusFailed, domain.CmdStatusCancelled:
		note := recReceipt.ErrorMessage
		if note == "" {
			note = recReceipt.ErrorCode
		}
		return s.VerifyMovement(ctx, detail.Job.ID.String(), pv.MovementID.String(), VerifyMovementInput{
			Outcome:      "FAILED",
			Source:       "VENDOR_RECONCILE",
			VendorTaskID: recReceipt.CommandID,
			Note:         note,
		})
	default:
		// Still running (SENT / ACKED / PENDING) -> stay in PENDING_VERIFICATION, do NOT start next movement
		return detail, nil
	}
}

func (s *Service) resumeJob(jobID uuid.UUID) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	job, err := s.execRepo.GetExecutionJobByID(ctx, jobID)
	if err != nil {
		s.log.Error("resumeJob: load job failed", zap.Error(err))
		return
	}
	if job.Status != domain.ExecStatusRunning {
		return
	}
	moves, err := s.execRepo.ListMovementsByJob(ctx, job.ID)
	if err != nil {
		s.log.Error("resumeJob: load movements failed", zap.Error(err))
		return
	}
	s.runExecution(job, moves, job.MapVersionID)
}

// SetAutoResume toggles automatic background resumption after VerifyMovement.
// Primarily useful in crash-recovery integration tests to simulate a process stop
// between committing verification and starting the next movement.
func (s *Service) SetAutoResume(enabled bool) {
	s.disableAutoResume = !enabled
}

func (s *Service) assignedAdapter(ctx context.Context, job domain.ExecutionJob, deviceID *uuid.UUID) (domain.Device, ports.DeviceAdapter, error) {
	if deviceID != nil && s.adapters != nil {
		devices, err := s.execRepo.ListDevicesBySite(ctx, job.SiteID)
		if err != nil {
			return domain.Device{}, nil, err
		}
		for _, entry := range devices {
			dev := entry.Device
			if dev.ID == *deviceID && dev.IsEnabled {
				adapter, err := s.adapters.Resolve(dev, job.Environment)
				return dev, adapter, err
			}
		}
	}
	return domain.Device{}, nil, fmt.Errorf("assigned device unavailable")
}

func (s *Service) escalateRunningMovementToPendingVerification(
	ctx context.Context,
	job domain.ExecutionJob,
	mv domain.ExecutionMovement,
	lastCmd domain.Command,
	dev domain.Device,
	vendorTaskID, reasonCode, reasonMsg string,
) error {
	if s.worldState != nil {
		holdCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
		_ = s.worldState.Hold(holdCtx, "device:"+lastCmd.DeviceID.String(), job.ExternalExecutionID, reasonMsg)
		_ = s.worldState.Hold(holdCtx, fmt.Sprintf("load:%s:%s", job.SiteID.String(), mv.LoadUnitCode), job.ExternalExecutionID, reasonMsg)
		cancel()
	}
	return s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		devID := lastCmd.DeviceID
		transitioned, err := s.execRepo.TransitionMovementStatus(txCtx, mv.ID, mv.Status, "PENDING_VERIFICATION", &devID, false, false)
		if err != nil {
			return err
		}
		if !transitioned {
			return nil
		}
		if err := s.execRepo.UpdateExecutionJobStatus(txCtx, job.ID, domain.ExecStatusPendingVerification, &reasonCode, &reasonMsg, false); err != nil {
			return err
		}
		evtPayload := map[string]any{
			"movement_id":          mv.ID.String(),
			"external_movement_id": mv.ExternalMovementID,
			"command_id":           lastCmd.ID.String(),
			"idempotency_key":      lastCmd.IdempotencyKey,
			"device_id":            devID.String(),
			"device_sn":            dev.SN,
			"map_version_id":       job.MapVersionID.String(),
			"reason_code":          reasonCode,
			"message":              reasonMsg,
		}
		if vendorTaskID != "" {
			evtPayload["vendor_task_id"] = vendorTaskID
		}
		_, err = s.appendEventTx(txCtx, job, "execution.verification_required", evtPayload)
		return err
	})
}

func (s *Service) finalizeJobCompletedIfReady(ctx context.Context, job domain.ExecutionJob, note string) (bool, error) {
	finalized := false
	err := s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		cur, err := s.execRepo.GetExecutionJobByID(txCtx, job.ID)
		if err != nil {
			return err
		}
		if cur.Status != domain.ExecStatusRunning {
			return nil
		}
		moves, err := s.execRepo.ListMovementsByJob(txCtx, job.ID)
		if err != nil {
			return err
		}
		if len(moves) == 0 {
			return nil
		}
		for _, m := range moves {
			if m.Status != "COMPLETED" {
				return nil
			}
		}
		if err := s.execRepo.UpdateExecutionJobStatus(txCtx, job.ID, domain.ExecStatusCompleted, nil, nil, true); err != nil {
			return err
		}
		payload := map[string]any{
			"finished_at": time.Now().UTC().Format(time.RFC3339),
		}
		if note != "" {
			payload["note"] = note
		}
		if _, err := s.appendEventTx(txCtx, cur, "execution.completed", payload); err != nil {
			return err
		}
		finalized = true
		return nil
	})
	return finalized, err
}

func (s *Service) markPickCompletedAndResume(ctx context.Context, job domain.ExecutionJob, mv domain.ExecutionMovement, lastCmd domain.Command, dev domain.Device, recReceipt ports.CommandReceipt) (bool, error) {
	applied := false
	if err := s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
		if mv.Status != "PICKED" {
			changed, err := s.execRepo.TransitionMovementStatus(txCtx, mv.ID, mv.Status, "PICKED", &lastCmd.DeviceID, true, false)
			if err != nil || !changed {
				return err
			}
		}
		if mv.Status == "PENDING_VERIFICATION" {
			if s.worldState != nil {
				if err := s.worldState.ResumeVerifiedLease(txCtx, "device:"+lastCmd.DeviceID.String(), job.ExternalExecutionID); err != nil {
					return err
				}
			}
			if err := s.execRepo.UpdateExecutionJobStatus(txCtx, job.ID, domain.ExecStatusRunning, nil, nil, false); err != nil {
				return err
			}
		}
		applied = true
		if lastCmd.Status != domain.CmdStatusDone {
			respBytes, _ := json.Marshal(recReceipt)
			if err := s.execRepo.UpdateCommandStatus(txCtx, lastCmd.ID, domain.CmdStatusDone, nil, nil, respBytes, false, true); err != nil {
				return err
			}
		}
		if s.wfRepo != nil {
			if steps, sErr := s.wfRepo.ListExecutionStepsByJob(txCtx, job.ID); sErr == nil {
				fin := time.Now().UTC()
				for _, st := range steps {
					if st.MovementID != mv.ID {
						continue
					}
					if st.ActionType == domain.StepActionLockResource ||
						(st.ActionType == domain.StepActionMove && st.StepNo <= 2) ||
						st.ActionType == domain.StepActionPick {
						if st.Status != domain.StepStatusDone {
							st.Status = domain.StepStatusDone
							st.ErrorMessage = nil
							st.FinishedAt = &fin
							if st.ActionType == domain.StepActionPick {
								cmdID := lastCmd.ID
								st.CommandID = &cmdID
							}
							if err := s.wfRepo.UpdateExecutionStep(txCtx, st); err != nil {
								return err
							}
						}
					}
				}
			}
		}
		devID := lastCmd.DeviceID
		if err := s.execRepo.UpsertLoadUnitRuntime(txCtx, domain.LoadUnitRuntime{
			SiteID:       job.SiteID,
			LoadUnitCode: mv.LoadUnitCode,
			LoadUnitType: job.LoadUnitType,
			HolderType:   "DEVICE",
			DeviceID:     &devID,
			ActiveJobID:  &job.ID,
		}); err != nil {
			return err
		}
		// Release source buffer lease if picking from a buffer, now that PICK is confirmed DONE
		if cm, cErr := s.mapCache.GetOrLoad(txCtx, job.MapVersionID); cErr == nil && s.worldState != nil {
			if fb, ok := cm.BindingByID[mv.FromBindingID]; ok && isBufferBinding(fb) {
				bufKey := bufferLeaseKey(job.SiteID, fb)
				_ = s.worldState.Release(txCtx, bufKey, job.ExternalExecutionID)
			}
		}
		// Emit movement.picked only if not already emitted for this movement
		alreadyPickedEvt := false
		if evts, eErr := s.execRepo.ListOutboxEventsByExecution(txCtx, job.ExternalExecutionID, 0); eErr == nil {
			for _, ev := range evts {
				if ev.EventType == "movement.picked" && strings.Contains(string(ev.Envelope), fmt.Sprintf(`"movement_id":%q`, mv.ExternalMovementID)) {
					alreadyPickedEvt = true
					break
				}
			}
		}
		if !alreadyPickedEvt {
			fromLoc := job.FromLocationRef
			if cm, cErr := s.mapCache.GetOrLoad(txCtx, job.MapVersionID); cErr == nil {
				if fb, ok := cm.BindingByID[mv.FromBindingID]; ok {
					fromLoc = fb.LocationCode
				}
			}
			if _, err := s.appendEventTx(txCtx, job, "movement.picked", map[string]any{
				"movement_id":        mv.ExternalMovementID,
				"load_unit_code":     mv.LoadUnitCode,
				"device_sn":          dev.SN,
				"actual_location_id": fromLoc,
				"observed_level":     recReceipt.CurrentLevel,
				"source":             "RECOVERY_RECONCILE",
			}); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return false, err
	}

	if applied && !s.disableAutoResume {
		go s.resumeJob(job.ID)
	}
	return applied, nil
}

// recoverRunningMovement inspects a movement left in RUNNING/PICKED after a WCS restart.
// It distinguishes terminal movement actions (TRANSFER, PLACE) from intermediate actions (PICK, MOVE_LEVEL)
// so a completed PICK never marks the movement COMPLETED before PLACE runs.
func (s *Service) recoverRunningMovement(ctx context.Context, job domain.ExecutionJob, mv domain.ExecutionMovement) (bool, error) {
	cmds, err := s.execRepo.ListCommandsByJob(ctx, job.ID)
	if err != nil {
		return false, err
	}
	var lastCmd *domain.Command
	for i := len(cmds) - 1; i >= 0; i-- {
		if cmds[i].MovementID == mv.ID {
			c := cmds[i]
			lastCmd = &c
			break
		}
	}

	// Crashed before any command was persisted -> safe to reset RUNNING to PENDING and resume
	if lastCmd == nil {
		if mv.Status == "PICKED" {
			if !s.disableAutoResume {
				go s.resumeJob(job.ID)
			}
			return true, nil
		}
		var reset bool
		err := s.txMgr.WithTx(ctx, func(txCtx context.Context) error {
			var tErr error
			reset, tErr = s.execRepo.TransitionMovementStatus(txCtx, mv.ID, mv.Status, "PENDING", mv.AssignedDeviceID, false, false)
			return tErr
		})
		if err != nil {
			return false, err
		}
		if reset && !s.disableAutoResume {
			go s.resumeJob(job.ID)
		}
		return reset, nil
	}

	dev, adapter, _ := s.assignedAdapter(ctx, job, &lastCmd.DeviceID)
	vendorTaskID := extractVendorTaskID(lastCmd.ResponsePayload)
	isTerminalAction := lastCmd.ActionType == "TRANSFER" || lastCmd.ActionType == "PLACE"

	// Case 1: PICK was already persisted DONE right before WCS stopped (before PLACE was sent) ->
	// do NOT resend PICK and do NOT mark movement COMPLETED; resume from PLACE.
	if lastCmd.ActionType == "PICK" && lastCmd.Status == domain.CmdStatusDone {
		if mv.Status == "PICKED" {
			if !s.disableAutoResume {
				go s.resumeJob(job.ID)
			}
			return true, nil
		}
		return s.markPickCompletedAndResume(ctx, job, mv, *lastCmd, dev, ports.CommandReceipt{
			CommandID: lastCmd.ID.String(),
			DeviceSN:  dev.SN,
			Status:    domain.CmdStatusDone,
		})
	}

	// Case 2: Reconcile in-flight command via adapter TaskReconciler
	if reconciler, ok := adapter.(ports.TaskReconciler); ok {
		recReceipt, found, recErr := reconciler.ReconcileCommand(ctx, dev, *lastCmd)
		if recErr == nil && found {
			if recReceipt.CommandID != "" {
				vendorTaskID = recReceipt.CommandID
			}
			switch recReceipt.Status {
			case domain.CmdStatusDone:
				if isTerminalAction {
					_, err := s.applyMovementOutcome(ctx, job.ID.String(), mv.ID.String(), mv.Status, VerifyMovementInput{
						Outcome:      "COMPLETED",
						Source:       "VENDOR_RECONCILE",
						VendorTaskID: vendorTaskID,
						Note:         fmt.Sprintf("reconciled %s command as completed after restart", lastCmd.ActionType),
					})
					return err == nil, err
				}
				if lastCmd.ActionType == "PICK" {
					return s.markPickCompletedAndResume(ctx, job, mv, *lastCmd, dev, recReceipt)
				}
				// Other intermediate step (e.g. MOVE_LEVEL): never mark movement COMPLETED; escalate for verification
				err := s.escalateRunningMovementToPendingVerification(
					ctx, job, mv, *lastCmd, dev, vendorTaskID,
					"INTERMEDIATE_STEP_COMPLETED",
					fmt.Sprintf("intermediate command %s completed on restart; verification required before continuing", lastCmd.ActionType),
				)
				return err == nil, err
			case domain.CmdStatusFailed, domain.CmdStatusCancelled:
				note := recReceipt.ErrorMessage
				if note == "" {
					note = recReceipt.ErrorCode
				}
				_, err := s.applyMovementOutcome(ctx, job.ID.String(), mv.ID.String(), mv.Status, VerifyMovementInput{
					Outcome:      "FAILED",
					Source:       "VENDOR_RECONCILE",
					VendorTaskID: vendorTaskID,
					Note:         note,
				})
				return err == nil, err
			default:
				// Still running (ACKED / SENT / PENDING) -> escalate to PENDING_VERIFICATION
				err := s.escalateRunningMovementToPendingVerification(
					ctx, job, mv, *lastCmd, dev, vendorTaskID,
					"AWAITING_VENDOR_COMPLETION",
					fmt.Sprintf("movement %s still in progress (%s) on restart", mv.ExternalMovementID, recReceipt.Status),
				)
				return err == nil, err
			}
		}
	}

	// No reconciler or outcome unknown -> escalate to PENDING_VERIFICATION without resending
	err = s.escalateRunningMovementToPendingVerification(
		ctx, job, mv, *lastCmd, dev, vendorTaskID,
		"INTERRUPTED_WHILE_RUNNING",
		fmt.Sprintf("WCS restarted while movement %s was %s (%s); verification required before continuing", mv.ExternalMovementID, mv.Status, lastCmd.ActionType),
	)
	return err == nil, err
}

// StartRecoveryWorker runs RecoverInterruptedExecutions periodically while WCS is alive
// so transient lease-release failures and interrupted jobs recover without requiring a restart.
func (s *Service) StartRecoveryWorker(ctx context.Context, interval time.Duration) {
	if interval <= 0 {
		interval = 2 * time.Second
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			tickCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
			if _, err := s.RecoverInterruptedExecutions(tickCtx); err != nil {
				s.log.Warn("periodic execution recovery tick failed", zap.Error(err))
			}
			cancel()
		}
	}
}

// RecoverInterruptedExecutions scans PostgreSQL for jobs left in RUNNING or PENDING_VERIFICATION
// (e.g. after a WCS crash or restart, or after a transient lease-release failure),
// reconciles RUNNING/PICKED/PENDING_VERIFICATION movements via saved commands before dispatching anything new,
// retries any pending lease releases, resumes remaining PENDING movements, or finalizes jobs whose movements
// are all COMPLETED once leases are released.
func (s *Service) RecoverInterruptedExecutions(ctx context.Context) (int, error) {
	jobs, err := s.execRepo.ListExecutionJobsByStatuses(ctx, []domain.ExecutionStatus{
		domain.ExecStatusRunning,
		domain.ExecStatusPendingVerification,
	}, 100)
	if err != nil {
		return 0, err
	}

	recovered := 0
	for _, job := range jobs {
		if _, active := s.activeJobs.Load(job.ID); active {
			continue
		}
		if job.Status == domain.ExecStatusPendingVerification {
			if _, err := s.ReconcileExecution(ctx, job.ID.String()); err == nil {
				recovered++
			}
			continue
		}
		if job.Status == domain.ExecStatusRunning {
			moves, err := s.execRepo.ListMovementsByJob(ctx, job.ID)
			if err != nil {
				continue
			}

			var runningMv *domain.ExecutionMovement
			hasPending := false
			hasPendingVerif := false
			var completedMoves []domain.ExecutionMovement
			for i := range moves {
				m := moves[i]
				switch m.Status {
				case "PENDING_VERIFICATION":
					hasPendingVerif = true
				case "RUNNING", "PICKED":
					if runningMv == nil {
						mc := m
						runningMv = &mc
					}
				case "PENDING":
					hasPending = true
				case "COMPLETED":
					completedMoves = append(completedMoves, m)
				}
			}
			if hasPendingVerif {
				continue
			}
			if runningMv != nil {
				if ok, err := s.recoverRunningMovement(ctx, job, *runningMv); err == nil && ok {
					recovered++
				}
				continue
			}

			// Retry releasing any leases left behind by completed movements before resuming or finalizing
			leasesReady := true
			for _, cmv := range completedMoves {
				if relErr := s.releaseMovementLeases(ctx, job, cmv); relErr != nil {
					leasesReady = false
					break
				}
			}
			if !leasesReady {
				continue
			}

			if hasPending {
				recovered++
				go s.resumeJob(job.ID)
				continue
			}

			// All movements are COMPLETED and all leases are now released -> finalize job once
			if len(completedMoves) > 0 && len(completedMoves) == len(moves) {
				if finalized, err := s.finalizeJobCompletedIfReady(ctx, job, "finalized after lease release recovery"); err == nil && finalized {
					recovered++
				}
			}
		}
	}
	return recovered, nil
}

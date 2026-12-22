package execution

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/google/uuid"
	"go.uber.org/zap"

	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/engine"
	"warehouse_wcs/internal/ports"
)

type ManualMoveDeviceInput struct {
	MapVersionID   *uuid.UUID `json:"map_version_id,omitempty"`
	TargetNodeID   *uuid.UUID `json:"target_node_id,omitempty"`
	TargetNodeCode string     `json:"target_node_code,omitempty"`
}

type ManualMoveResult struct {
	CommandID      uuid.UUID `json:"command_id"`
	DeviceSN       string    `json:"device_sn"`
	TargetNodeCode string    `json:"target_node_code"`
	PathNodes      int       `json:"path_nodes"`
	Status         string    `json:"status"`
}

// ManualMoveDevice dispatches a point-to-point unloaded MOVE_LEVEL command
// directly to a device (Megvii-style manual operator dispatch on any ROUTE/map node).
func (s *Service) ManualMoveDevice(ctx context.Context, siteID, deviceID uuid.UUID, in ManualMoveDeviceInput) (ManualMoveResult, error) {
	devs, err := s.execRepo.ListDevicesBySite(ctx, siteID)
	if err != nil {
		return ManualMoveResult{}, err
	}
	var targetDev *domain.DeviceWithRuntime
	for i := range devs {
		if devs[i].Device.ID == deviceID {
			targetDev = &devs[i]
			break
		}
	}
	if targetDev == nil {
		return ManualMoveResult{}, fmt.Errorf("%w: device not found in site", domain.ErrNotFound)
	}
	dev := targetDev.Device

	jobEnv := "PRODUCTION"
	if dev.Mode == "SIM" {
		jobEnv = "SIMULATION"
	}
	adapter, err := s.adapters.Resolve(dev, jobEnv)
	if err != nil {
		return ManualMoveResult{}, err
	}

	// Resolve MapVersion (explicit -> published -> latest draft)
	var mv domain.MapVersion
	if in.MapVersionID != nil {
		mv, err = s.mapRepo.GetMapVersionByID(ctx, *in.MapVersionID)
	} else {
		mv, err = s.mapRepo.GetPublishedMapVersion(ctx, siteID)
		if err != nil {
			versions, lErr := s.mapRepo.ListMapVersionsBySite(ctx, siteID)
			if lErr == nil && len(versions) > 0 {
				mv = versions[0]
				err = nil
			}
		}
	}
	if err != nil {
		return ManualMoveResult{}, fmt.Errorf("%w: no map version available", domain.ErrNotFound)
	}

	cm, err := s.mapCache.GetOrLoad(ctx, mv.ID)
	if err != nil {
		return ManualMoveResult{}, err
	}

	// Find target node by ID or Code
	var goalNode *domain.Node
	if in.TargetNodeID != nil {
		if n, ok := cm.NodeByID[*in.TargetNodeID]; ok {
			cp := n
			goalNode = &cp
		}
	}
	if goalNode == nil && strings.TrimSpace(in.TargetNodeCode) != "" {
		needle := strings.TrimSpace(in.TargetNodeCode)
		for _, n := range cm.NodeByID {
			if n.Code == needle {
				cp := n
				goalNode = &cp
				break
			}
		}
	}
	if goalNode == nil {
		return ManualMoveResult{}, fmt.Errorf("%w: target node not found in map version", domain.ErrInvalidInput)
	}

	// Determine current position (query live state if available, fallback to DB runtime)
	curX, curY := 0, 0
	if targetDev.Runtime != nil {
		curX, curY = targetDev.Runtime.X, targetDev.Runtime.Y
	}
	if snap, qErr := adapter.QueryState(ctx, dev); qErr == nil && snap.Online {
		curX, curY = snap.X, snap.Y
	}

	// Find nearest node in the same sub_map to compute A* path
	var startNodeID uuid.UUID
	bestDist := math.MaxFloat64
	for _, n := range cm.NodeByID {
		if n.SubMapID != goalNode.SubMapID || !n.IsEnabled {
			continue
		}
		dist := math.Hypot(float64(n.X-curX), float64(n.Y-curY))
		if dist < bestDist {
			bestDist = dist
			startNodeID = n.ID
		}
	}

	payload := map[string]any{
		"x": goalNode.X,
		"y": goalNode.Y,
		"z": goalNode.Z,
	}
	pathCount := 1
	if startNodeID != uuid.Nil && startNodeID != goalNode.ID {
		if route, rErr := engine.FindPathAStar(cm, startNodeID, goalNode.ID, 0, nil); rErr == nil && len(route.Nodes) > 0 {
			payload["path"] = route.Nodes
			pathCount = len(route.Nodes)
		}
	}
	targetAddr, _ := json.Marshal(payload)

	timeoutMS := 60000
	if len(dev.Config) > 0 {
		var cfg struct {
			ExecTimeoutMS int `json:"exec_timeout_ms"`
		}
		if json.Unmarshal(dev.Config, &cfg) == nil && cfg.ExecTimeoutMS > timeoutMS {
			timeoutMS = cfg.ExecTimeoutMS
		}
	}

	cmdID := uuid.New()
	cmd := domain.Command{
		ID:             cmdID,
		SiteID:         siteID,
		DeviceID:       dev.ID,
		IdempotencyKey: fmt.Sprintf("manual:%s:%s", dev.SN, cmdID.String()),
		ActionType:     "MOVE_LEVEL",
		TargetSlotRef:  goalNode.Code,
		TargetAddress:  targetAddr,
		TimeoutMS:      timeoutMS,
		Status:         domain.CmdStatusSent,
	}

	if validator, ok := adapter.(ports.CommandValidator); ok {
		if err := validator.ValidateCommand(ctx, dev, cmd, ""); err != nil {
			return ManualMoveResult{}, fmt.Errorf("%w: %v", domain.ErrInvalidInput, err)
		}
	}

	// Dispatch asynchronously so HTTP returns immediately while UI polls live runtime
	go func() {
		bgCtx, cancel := context.WithTimeout(context.Background(), time.Duration(timeoutMS+10000)*time.Millisecond)
		defer cancel()

		leaseKey := "device:" + dev.ID.String()
		if err := s.worldState.AcquireWithWait(bgCtx, leaseKey, cmd.IdempotencyKey); err != nil {
			s.log.Warn("manual move lease failed", zap.String("sn", dev.SN), zap.Error(err))
			return
		}

		subMapID := goalNode.SubMapID
		receipt, err := adapter.ExecuteCommand(
			bgCtx,
			dev,
			cmd,
			"",
			nil,
			func(prog ports.DeviceProgress) {
				opState := prog.OpState
				if opState == "" {
					opState = "BUSY"
				}
				_ = s.execRepo.UpsertDeviceRuntime(bgCtx, domain.DeviceRuntime{
					DeviceID:        dev.ID,
					OnlineState:     "ONLINE",
					OpState:         opState,
					CurrentSubMapID: &subMapID,
					X:               prog.X,
					Y:               prog.Y,
					Z:               prog.Z,
					BatteryPct:      100,
					HasLoad:         prog.HasLoad,
					RawState:        json.RawMessage(fmt.Sprintf(`{"driver":%q,"current_level":%d}`, dev.Driver, prog.CurrentLevel)),
				})
			},
		)
		leaseCtx, leaseCancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer leaseCancel()
		if err != nil || receipt.Status != domain.CmdStatusDone {
			if holdErr := s.worldState.Hold(leaseCtx, leaseKey, cmd.IdempotencyKey, "manual move outcome requires reconciliation"); holdErr != nil {
				s.log.Error("manual move lease hold failed", zap.Error(holdErr))
			}
			s.log.Warn("manual move failed", zap.String("sn", dev.SN), zap.Error(err))
			return
		}
		if releaseErr := s.worldState.Release(leaseCtx, leaseKey, cmd.IdempotencyKey); releaseErr != nil {
			s.log.Error("manual move lease release failed", zap.Error(releaseErr))
			return
		}
		// Refresh final idle state
		if snap, qErr := adapter.QueryState(bgCtx, dev); qErr == nil {
			online := "OFFLINE"
			if snap.Online {
				online = "ONLINE"
			}
			_ = s.execRepo.UpsertDeviceRuntime(bgCtx, domain.DeviceRuntime{
				DeviceID:        dev.ID,
				OnlineState:     online,
				OpState:         "IDLE",
				CurrentSubMapID: &subMapID,
				X:               snap.X,
				Y:               snap.Y,
				Z:               snap.Z,
				BatteryPct:      100,
				HasLoad:         snap.HasLoad,
				RawState:        json.RawMessage(fmt.Sprintf(`{"driver":%q,"current_level":%d,"station":%q}`, dev.Driver, snap.CurrentLevel, snap.Station)),
			})
		}
	}()

	return ManualMoveResult{
		CommandID:      cmdID,
		DeviceSN:       dev.SN,
		TargetNodeCode: goalNode.Code,
		PathNodes:      pathCount,
		Status:         "DISPATCHED",
	}, nil
}

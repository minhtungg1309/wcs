package execution

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/engine"
)

// bufferLeaseKey builds a persistent reservation key scoped by site and physical slot ref
// so publishing a new map version never creates two separate locks on the same physical buffer.
func bufferLeaseKey(siteID uuid.UUID, b domain.LocationBinding) string {
	slot := strings.ToUpper(strings.TrimSpace(b.PhysicalSlotRef))
	if slot == "" {
		slot = strings.ToUpper(strings.TrimSpace(b.LocationCode))
	}
	return fmt.Sprintf("buffer:%s:%s", siteID.String(), slot)
}

func isBufferBinding(b domain.LocationBinding) bool {
	return b.LocationType == domain.LocationTypeBuffer
}

func matchesBindingLocation(lu domain.LoadUnitRuntime, b domain.LocationBinding) bool {
	if lu.HolderType != "LOCATION" {
		return false
	}
	if lu.PhysicalSlotRef != nil && strings.EqualFold(strings.TrimSpace(*lu.PhysicalSlotRef), strings.TrimSpace(b.PhysicalSlotRef)) && strings.TrimSpace(b.PhysicalSlotRef) != "" {
		return true
	}
	if lu.LocationCode != nil && strings.EqualFold(strings.TrimSpace(*lu.LocationCode), strings.TrimSpace(b.LocationCode)) && strings.TrimSpace(b.LocationCode) != "" {
		return true
	}
	return false
}

// findBufferOccupant returns the load unit code currently physically occupying the buffer binding, if any.
func (s *Service) findBufferOccupant(ctx context.Context, siteID uuid.UUID, bufB domain.LocationBinding) (string, bool, error) {
	lus, err := s.execRepo.ListLoadUnitsBySite(ctx, siteID)
	if err != nil {
		return "", false, err
	}
	for _, lu := range lus {
		if matchesBindingLocation(lu, bufB) {
			return lu.LoadUnitCode, true, nil
		}
	}
	return "", false, nil
}

// verifyPalletAtBinding checks PostgreSQL load_unit_runtime for evidence that loadCode is physically at binding b.
func (s *Service) verifyPalletAtBinding(ctx context.Context, siteID uuid.UUID, loadCode string, b domain.LocationBinding) (bool, string, error) {
	lus, err := s.execRepo.ListLoadUnitsBySite(ctx, siteID)
	if err != nil {
		return false, "", err
	}
	for _, lu := range lus {
		if lu.LoadUnitCode != loadCode {
			continue
		}
		if matchesBindingLocation(lu, b) {
			return true, b.LocationCode, nil
		}
		if lu.LocationCode != nil && *lu.LocationCode != "" {
			return false, fmt.Sprintf("%s:%s", lu.HolderType, *lu.LocationCode), nil
		}
		return false, lu.HolderType, nil
	}
	return false, "UNKNOWN", nil
}

// isHandoffDestination returns true if movement idx places into a buffer or hands off to movement idx+1.
func isHandoffDestination(moves []domain.ExecutionMovement, idx int, toB domain.LocationBinding) bool {
	if isBufferBinding(toB) {
		return true
	}
	if idx+1 < len(moves) && moves[idx+1].LoadUnitCode == moves[idx].LoadUnitCode && moves[idx+1].FromBindingID == moves[idx].ToBindingID {
		return true
	}
	return false
}

// isHandoffSource returns true if movement idx picks from a buffer or receives a handoff from movement idx-1.
func isHandoffSource(moves []domain.ExecutionMovement, idx int, fromB domain.LocationBinding) bool {
	if isBufferBinding(fromB) {
		return true
	}
	if idx > 0 && moves[idx-1].LoadUnitCode == moves[idx].LoadUnitCode && moves[idx-1].ToBindingID == moves[idx].FromBindingID {
		return true
	}
	return false
}

// isMovementHandoffIntoNext returns true if mv hands off to a subsequent PENDING movement on the same buffer.
func isMovementHandoffIntoNext(moves []domain.ExecutionMovement, mvID uuid.UUID, cm *engine.CachedMap) bool {
	for i := range moves {
		if moves[i].ID != mvID {
			continue
		}
		if i+1 < len(moves) && moves[i+1].LoadUnitCode == moves[i].LoadUnitCode && moves[i+1].FromBindingID == moves[i].ToBindingID {
			return true
		}
		if cm != nil {
			if toB, ok := cm.BindingByID[moves[i].ToBindingID]; ok && isBufferBinding(toB) && i+1 < len(moves) {
				return true
			}
		}
	}
	return false
}

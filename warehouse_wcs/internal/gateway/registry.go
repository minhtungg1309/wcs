package gateway

import (
	"fmt"
	"sync"
	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/ports"
)

type Registry struct {
	mu       sync.RWMutex
	adapters map[string]ports.DeviceAdapter
}

func NewRegistry() *Registry { return &Registry{adapters: make(map[string]ports.DeviceAdapter)} }
func (r *Registry) Register(adapter ports.DeviceAdapter) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.adapters[adapter.DriverName()+":"+adapter.Mode()] = adapter
}
func (r *Registry) Resolve(dev domain.Device, jobEnvironment string) (ports.DeviceAdapter, error) {
	expectedMode := "REAL"
	switch jobEnvironment {
	case "SIMULATION":
		expectedMode = "SIM"
	case "PRODUCTION":
	default:
		return nil, fmt.Errorf("%w: unknown execution environment %q", domain.ErrInvalidInput, jobEnvironment)
	}
	if dev.Mode != expectedMode {
		return nil, fmt.Errorf("%w: device %s mode does not match execution environment", domain.ErrConflict, dev.SN)
	}
	r.mu.RLock()
	adapter := r.adapters[dev.Driver+":"+expectedMode]
	r.mu.RUnlock()
	if adapter == nil {
		return nil, fmt.Errorf("%w: no gateway transport registered for %q", domain.ErrNotFound, dev.Driver)
	}
	if validator, ok := adapter.(ports.DeviceValidator); ok {
		if err := validator.ValidateDevice(dev); err != nil {
			return nil, fmt.Errorf("%w: %v", domain.ErrInvalidInput, err)
		}
	}
	return adapter, nil
}

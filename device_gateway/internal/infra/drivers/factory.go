package drivers

import (
	"encoding/json"
	"fmt"
	"net"

	"device_gateway/internal/infra/config"
	"device_gateway/internal/infra/drivers/seer"
	"device_gateway/internal/infra/drivers/shuttle"
	"device_gateway/internal/infra/postgres"
	"device_gateway/internal/ports"
)

// BuildFromRegistry instantiates hardware drivers from persisted registry records
// and returns any virtual device definitions to be provisioned separately.
func BuildFromRegistry(mode string, definitions []postgres.Device) (map[string]ports.Driver, []postgres.Device, error) {
	result := make(map[string]ports.Driver)
	physicalEndpoints := make(map[string]string)
	var virtualDefinitions []postgres.Device

	for _, definition := range definitions {
		if definition.Driver == "virtual_tower" || definition.Driver == "virtual_amr" {
			virtualDefinitions = append(virtualDefinitions, definition)
			continue
		}
		var entry config.DeviceConfig
		if err := json.Unmarshal(definition.Config, &entry); err != nil {
			return nil, nil, fmt.Errorf("unmarshal device %s config: %w", definition.SN, err)
		}
		if entry.SN != definition.SN || entry.Driver != definition.Driver {
			return nil, nil, fmt.Errorf("device registry identity mismatch for %s", definition.SN)
		}
		if _, exists := result[entry.SN]; exists {
			return nil, nil, fmt.Errorf("duplicate device %s", entry.SN)
		}

		switch entry.Driver {
		case "seer":
			robotIP := net.ParseIP(entry.Host)
			if robotIP == nil {
				return nil, nil, fmt.Errorf("invalid robot IP for %s", entry.SN)
			}
			if mode == "SIM" && !robotIP.IsLoopback() {
				return nil, nil, fmt.Errorf("SIM device %s must use a loopback simulator", entry.SN)
			}
			statusPort := entry.StatusPort
			if statusPort == "" {
				statusPort = "19204"
			}
			navigationPort := entry.NavigationPort
			if navigationPort == "" {
				navigationPort = "19206"
			}
			for _, port := range []string{statusPort, navigationPort} {
				key := net.JoinHostPort(robotIP.String(), port)
				if previous, exists := physicalEndpoints[key]; exists {
					return nil, nil, fmt.Errorf("duplicate robot endpoint %s for %s and %s", key, previous, entry.SN)
				}
				physicalEndpoints[key] = entry.SN
			}
			drv, err := seer.New(entry.Config)
			if err != nil {
				return nil, nil, err
			}
			result[entry.SN] = drv

		case "shuttle":
			identity := config.PhysicalIdentity(entry)
			if previous, exists := physicalEndpoints[identity]; exists {
				return nil, nil, fmt.Errorf("duplicate Shuttle endpoint for %s and %s", previous, entry.SN)
			}
			physicalEndpoints[identity] = entry.SN
			brokerHost, _, err := net.SplitHostPort(entry.Broker)
			if err != nil {
				return nil, nil, fmt.Errorf("invalid shuttle broker %q for %s: %w", entry.Broker, entry.SN, err)
			}
			if mode == "SIM" {
				ip := net.ParseIP(brokerHost)
				if brokerHost != "localhost" && (ip == nil || !ip.IsLoopback()) {
					return nil, nil, fmt.Errorf("SIM shuttle %s must use a loopback MQTT broker", entry.SN)
				}
			}
			drv, err := shuttle.New(shuttle.Config{
				SN:           entry.SN,
				ShuttleCode:  entry.ShuttleCode,
				Broker:       entry.Broker,
				Username:     entry.Username,
				Password:     entry.Password,
				CellMM:       entry.CellMM,
				DefaultFloor: entry.DefaultFloor,
			})
			if err != nil {
				return nil, nil, err
			}
			result[entry.SN] = drv

		default:
			return nil, nil, fmt.Errorf("unsupported driver %q for device %s", entry.Driver, entry.SN)
		}
	}

	return result, virtualDefinitions, nil
}

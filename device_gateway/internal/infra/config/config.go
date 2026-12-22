package config

import (
	"encoding/json"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"

	"device_gateway/internal/infra/drivers/seer"
	"github.com/goccy/go-yaml"
)

// DeviceConfig is the startup seed configuration for a physical or simulated device.
type DeviceConfig struct {
	Driver string `json:"driver"`
	seer.Config
	ShuttleCode  string `json:"shuttle_code"`
	Broker       string `json:"broker"`
	Username     string `json:"username"`
	Password     string `json:"password"`
	CellMM       int    `json:"cell_mm"`
	DefaultFloor int    `json:"default_floor"`
}

// Config is the startup configuration of a Device Gateway process.
type Config struct {
	GatewayID           string         `json:"gateway_id" yaml:"gateway_id"`
	DatabaseDSNValue    string         `json:"database_dsn,omitempty" yaml:"database_dsn,omitempty"`
	DatabaseDSNEnv      string         `json:"database_dsn_env" yaml:"database_dsn_env"`
	RedisAddress        string         `json:"redis_address" yaml:"redis_address"`
	RedisUsername       string         `json:"redis_username" yaml:"redis_username"`
	RedisPasswordEnv    string         `json:"redis_password_env" yaml:"redis_password_env"`
	TelemetryIntervalMS int            `json:"telemetry_interval_ms" yaml:"telemetry_interval_ms"`
	LegacyJournal       string         `json:"legacy_journal" yaml:"legacy_journal"`
	AllowVirtualDevices bool           `json:"allow_virtual_devices" yaml:"allow_virtual_devices"`
	Mode                string         `json:"mode" yaml:"mode"`
	Listen              string         `json:"listen" yaml:"listen"`
	Journal             string         `json:"journal" yaml:"journal"`
	Devices             []DeviceConfig `json:"devices" yaml:"devices"`
}

// Load reads, parses, and validates a Gateway YAML or JSON configuration file.
func Load(path string) (Config, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return Config{}, fmt.Errorf("read config %s: %w", path, err)
	}
	var cfg Config
	ext := strings.ToLower(filepath.Ext(path))
	if ext == ".yaml" || ext == ".yml" {
		jsonBytes, err := yaml.YAMLToJSON(raw)
		if err != nil {
			return Config{}, fmt.Errorf("parse yaml config %s: %w", path, err)
		}
		if err := json.Unmarshal(jsonBytes, &cfg); err != nil {
			return Config{}, fmt.Errorf("decode yaml config %s: %w", path, err)
		}
	} else {
		if err := json.Unmarshal(raw, &cfg); err != nil {
			return Config{}, fmt.Errorf("parse json config %s: %w", path, err)
		}
	}
	if cfg.Listen == "" || cfg.GatewayID == "" {
		return Config{}, fmt.Errorf("listen and gateway_id are required")
	}
	if cfg.DatabaseDSNEnv == "" {
		cfg.DatabaseDSNEnv = "GATEWAY_DATABASE_DSN"
	}
	if cfg.LegacyJournal == "" {
		cfg.LegacyJournal = cfg.Journal
	}
	if cfg.TelemetryIntervalMS <= 0 {
		cfg.TelemetryIntervalMS = 300
	}
	return cfg, nil
}

// DatabaseDSN resolves the PostgreSQL DSN from env override first, then config.database_dsn.
func (c Config) DatabaseDSN() (string, error) {
	if dsn := strings.TrimSpace(os.Getenv(c.DatabaseDSNEnv)); dsn != "" {
		return dsn, nil
	}
	if dsn := strings.TrimSpace(c.DatabaseDSNValue); dsn != "" {
		return dsn, nil
	}
	return "", fmt.Errorf("set %s or database_dsn in config", c.DatabaseDSNEnv)
}

// PhysicalIdentity returns a canonical uniqueness key for a physical device endpoint.
func PhysicalIdentity(entry DeviceConfig) string {
	switch entry.Driver {
	case "seer":
		host := entry.Host
		if ip := net.ParseIP(host); ip != nil {
			host = ip.String()
		}
		status := entry.StatusPort
		if status == "" {
			status = "19204"
		}
		nav := entry.NavigationPort
		if nav == "" {
			nav = "19206"
		}
		return "seer:" + net.JoinHostPort(host, status) + ":" + nav
	case "shuttle":
		host, port, err := net.SplitHostPort(entry.Broker)
		if err != nil {
			return "shuttle:" + entry.Broker + ":" + entry.ShuttleCode
		}
		host = strings.ToLower(host)
		if ip := net.ParseIP(host); ip != nil {
			host = ip.String()
		}
		if host == "localhost" {
			host = "127.0.0.1"
		}
		code := strings.TrimSpace(entry.ShuttleCode)
		if code == "" {
			code = entry.SN
		}
		return "shuttle:" + net.JoinHostPort(host, port) + ":" + code
	default:
		return ""
	}
}

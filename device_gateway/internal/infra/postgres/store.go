package postgres

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	gatewaydb "device_gateway/db"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	pb "wcs_contracts/device/v1"
)

var migrations = gatewaydb.Migrations

type Store struct {
	pool      *pgxpool.Pool
	id, mode  string
	owner     *pgxpool.Conn
	ownerMu   sync.Mutex
	legacyDir string
}
type Device struct {
	SN, Driver       string
	Config           []byte
	PhysicalIdentity string
}
type record struct {
	CommandID   string           `json:"command_id"`
	Fingerprint string           `json:"fingerprint"`
	Event       *pb.CommandEvent `json:"event"`
}

func Open(ctx context.Context, dsn, id, mode, legacyDir string) (*Store, error) {
	if id == "" || (mode != "SIM" && mode != "REAL") {
		return nil, fmt.Errorf("gateway ID and mode required")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("invalid database configuration")
	}
	cfg.MaxConns = 12
	cfg.MinConns = 2
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	s := &Store{pool: pool, id: id, mode: mode, legacyDir: legacyDir}
	if err = pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, err
	}
	return s, nil
}
func (s *Store) Close() {
	if s.owner != nil {
		s.owner.Release()
	}
	s.pool.Close()
}
func (s *Store) Migrate(ctx context.Context) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtext('wcs_gateway_migrations'))"); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, "CREATE SCHEMA IF NOT EXISTS gateway; CREATE TABLE IF NOT EXISTS gateway.schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"); err != nil {
		return err
	}
	entries, err := migrations.ReadDir("migrations")
	if err != nil {
		return err
	}
	for _, entry := range entries {
		var exists bool
		if err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM gateway.schema_migrations WHERE name=$1)", entry.Name()).Scan(&exists); err != nil {
			return err
		}
		if exists {
			continue
		}
		raw, err := migrations.ReadFile("migrations/" + entry.Name())
		if err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, string(raw)); err != nil {
			return fmt.Errorf("migration %s: %w", entry.Name(), err)
		}
		if _, err = tx.Exec(ctx, "INSERT INTO gateway.schema_migrations(name) VALUES($1)", entry.Name()); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
func (s *Store) Claim(ctx context.Context) error {
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return err
	}
	var locked bool
	if err = conn.QueryRow(ctx, "SELECT pg_try_advisory_lock(hashtext('wcs_gateway_owner'),hashtext($1))", s.id).Scan(&locked); err != nil || !locked {
		conn.Release()
		if err != nil {
			return err
		}
		return fmt.Errorf("gateway %s already running", s.id)
	}
	s.owner = conn
	var mode string
	err = s.pool.QueryRow(ctx, `INSERT INTO gateway.gateways(gateway_id,mode) VALUES($1,$2)
 ON CONFLICT(gateway_id) DO UPDATE SET gateway_id=EXCLUDED.gateway_id RETURNING mode`, s.id, s.mode).Scan(&mode)
	if err != nil {
		return err
	}
	if mode != s.mode {
		return fmt.Errorf("gateway ID belongs to another mode")
	}
	return nil
}
func (s *Store) checkOwner(ctx context.Context) error {
	s.ownerMu.Lock()
	defer s.ownerMu.Unlock()
	if s.owner == nil {
		return fmt.Errorf("gateway ownership not established")
	}
	// A dedicated session owns the advisory lock; never reconnect this session
	// automatically. Loss of ownership requires process restart.
	return s.owner.Conn().Ping(ctx)
}
func (s *Store) Seed(ctx context.Context, device Device) error {
	if device.SN == "" || device.Driver == "" {
		return fmt.Errorf("invalid device registration")
	}
	var physical any
	if device.PhysicalIdentity != "" {
		physical = device.PhysicalIdentity
	}
	_, err := s.pool.Exec(ctx, `INSERT INTO gateway.devices(gateway_id,sn,mode,driver,config,physical_identity)
 VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(gateway_id,sn) DO NOTHING`, s.id, device.SN, s.mode, device.Driver, device.Config, physical)
	return err
}
func (s *Store) Devices(ctx context.Context) ([]Device, error) {
	rows, err := s.pool.Query(ctx, `SELECT sn,driver,config,COALESCE(physical_identity,'') FROM gateway.devices WHERE gateway_id=$1 AND enabled ORDER BY sn`, s.id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Device
	for rows.Next() {
		var d Device
		if err := rows.Scan(&d.SN, &d.Driver, &d.Config, &d.PhysicalIdentity); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}
func (s *Store) RegisterSimulation(ctx context.Context, sn, profile string, config []byte) error {
	if s.mode != "SIM" {
		return status.Error(codes.FailedPrecondition, "SIM gateway required")
	}
	if err := s.Seed(ctx, Device{SN: sn, Driver: profile, Config: config}); err != nil {
		return err
	}
	var match bool
	err := s.pool.QueryRow(ctx, `SELECT enabled AND driver=$3 AND config=$4::jsonb FROM gateway.devices WHERE gateway_id=$1 AND sn=$2`, s.id, sn, profile, config).Scan(&match)
	if err != nil {
		return err
	}
	if !match {
		return status.Error(codes.AlreadyExists, "simulation registration differs from database")
	}
	return s.importActive(ctx, sn)
}
func hash(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])
}
func (s *Store) ImportLegacy(ctx context.Context) error {
	if s.legacyDir == "" {
		return nil
	}
	var done bool
	if err := s.pool.QueryRow(ctx, "SELECT legacy_imported FROM gateway.gateways WHERE gateway_id=$1", s.id).Scan(&done); err != nil {
		return err
	}
	if done {
		return nil
	}
	entries, err := os.ReadDir(s.legacyDir)
	if errors.Is(err, os.ErrNotExist) {
		entries = nil
	} else if err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() || len(name) != 69 || !strings.HasSuffix(name, ".json") {
			continue
		}
		if _, err := hex.DecodeString(name[:64]); err != nil {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(s.legacyDir, name))
		if err != nil {
			return err
		}
		var saved record
		if json.Unmarshal(raw, &saved) != nil || saved.Event == nil {
			return fmt.Errorf("invalid legacy receipt %s", name)
		}
		if _, err := tx.Exec(ctx, "INSERT INTO gateway.legacy_receipts(gateway_id,receipt_hash,record) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", s.id, name[:64], raw); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, "UPDATE gateway.gateways SET legacy_imported=true WHERE gateway_id=$1", s.id); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
func (s *Store) importActive(ctx context.Context, sn string) error {
	if s.legacyDir == "" {
		return nil
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var imported bool
	if err := tx.QueryRow(ctx, "SELECT legacy_active_imported FROM gateway.devices WHERE gateway_id=$1 AND sn=$2 FOR UPDATE", s.id, sn).Scan(&imported); err != nil {
		return err
	}
	if imported {
		return nil
	}
	raw, err := os.ReadFile(filepath.Join(s.legacyDir, hash(sn)+".active"))
	if err == nil {
		if len(raw) == 0 {
			return fmt.Errorf("empty legacy active marker for %s", sn)
		}
		if _, err = tx.Exec(ctx, "INSERT INTO gateway.active_commands(gateway_id,sn,command_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", s.id, sn, string(raw)); err != nil {
			return err
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if _, err = tx.Exec(ctx, "UPDATE gateway.devices SET legacy_active_imported=true WHERE gateway_id=$1 AND sn=$2", s.id, sn); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
func (s *Store) Active(ctx context.Context, sn string) (string, error) {
	if err := s.importActive(ctx, sn); err != nil {
		return "", err
	}
	var active string
	err := s.pool.QueryRow(ctx, "SELECT command_id FROM gateway.active_commands WHERE gateway_id=$1 AND sn=$2", s.id, sn).Scan(&active)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return active, err
}
func (s *Store) Begin(ctx context.Context, cmd *pb.Command, fingerprint string) (*pb.CommandEvent, error) {
	if err := s.checkOwner(ctx); err != nil {
		return nil, status.Error(codes.Unavailable, "gateway database ownership unavailable")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	var enabled bool
	if err = tx.QueryRow(ctx, "SELECT enabled FROM gateway.devices WHERE gateway_id=$1 AND sn=$2 FOR UPDATE", s.id, cmd.DeviceSn).Scan(&enabled); err != nil {
		return nil, err
	}
	if !enabled {
		return nil, status.Error(codes.FailedPrecondition, "device disabled")
	}
	var savedID, savedFingerprint string
	var receipt []byte
	err = tx.QueryRow(ctx, "SELECT command_id,fingerprint,receipt FROM gateway.commands WHERE gateway_id=$1 AND sn=$2 AND idempotency_key=$3", s.id, cmd.DeviceSn, cmd.IdempotencyKey).Scan(&savedID, &savedFingerprint, &receipt)
	if err == nil {
		if savedID != cmd.CommandId || savedFingerprint != fingerprint {
			return nil, status.Error(codes.AlreadyExists, "idempotency key conflict")
		}
		if len(receipt) == 0 {
			return nil, status.Error(codes.FailedPrecondition, "command outcome unknown; reconciliation required")
		}
		var event pb.CommandEvent
		if err = json.Unmarshal(receipt, &event); err != nil {
			return nil, err
		}
		return &event, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	var legacy []byte
	err = tx.QueryRow(ctx, "SELECT record FROM gateway.legacy_receipts WHERE gateway_id=$1 AND receipt_hash=$2", s.id, hash(cmd.DeviceSn+"\x00"+cmd.IdempotencyKey)).Scan(&legacy)
	if err == nil {
		var saved record
		if json.Unmarshal(legacy, &saved) != nil || saved.Event == nil {
			return nil, status.Error(codes.FailedPrecondition, "legacy outcome unknown")
		}
		if saved.CommandID != cmd.CommandId || saved.Fingerprint != fingerprint {
			return nil, status.Error(codes.AlreadyExists, "legacy idempotency key conflict")
		}
		return saved.Event, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	var active bool
	if err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM gateway.active_commands WHERE gateway_id=$1 AND sn=$2)", s.id, cmd.DeviceSn).Scan(&active); err != nil {
		return nil, err
	}
	if active {
		return nil, status.Error(codes.FailedPrecondition, "device has active or unconfirmed command")
	}
	raw, err := json.Marshal(cmd)
	if err != nil {
		return nil, err
	}
	if _, err = tx.Exec(ctx, "INSERT INTO gateway.commands(gateway_id,sn,idempotency_key,command_id,fingerprint,request) VALUES($1,$2,$3,$4,$5,$6)", s.id, cmd.DeviceSn, cmd.IdempotencyKey, cmd.CommandId, fingerprint, raw); err != nil {
		return nil, err
	}
	if _, err = tx.Exec(ctx, "INSERT INTO gateway.active_commands(gateway_id,sn,command_id) VALUES($1,$2,$3)", s.id, cmd.DeviceSn, cmd.CommandId); err != nil {
		return nil, err
	}
	return nil, tx.Commit(ctx)
}
func (s *Store) Acknowledge(ctx context.Context, cmd *pb.Command, fingerprint string, event *pb.CommandEvent) error {
	raw, err := json.Marshal(event)
	if err != nil {
		return err
	}
	tag, err := s.pool.Exec(ctx, "UPDATE gateway.commands SET ack=$1,acknowledged_at=COALESCE(acknowledged_at,now()) WHERE gateway_id=$2 AND sn=$3 AND idempotency_key=$4 AND fingerprint=$5 AND command_id=$6 AND receipt IS NULL", raw, s.id, cmd.DeviceSn, cmd.IdempotencyKey, fingerprint, cmd.CommandId)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return fmt.Errorf("ACK journal identity mismatch")
	}
	return nil
}
func (s *Store) Finish(ctx context.Context, cmd *pb.Command, fingerprint string, event *pb.CommandEvent, uncertain bool) error {
	raw, err := json.Marshal(event)
	if err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	result, err := tx.Exec(ctx, "UPDATE gateway.commands SET receipt=$1,uncertain=$2,finished_at=now() WHERE gateway_id=$3 AND sn=$4 AND idempotency_key=$5 AND fingerprint=$6 AND command_id=$7", raw, uncertain, s.id, cmd.DeviceSn, cmd.IdempotencyKey, fingerprint, cmd.CommandId)
	if err != nil {
		return err
	}
	if result.RowsAffected() != 1 {
		return fmt.Errorf("command journal identity mismatch")
	}
	if !uncertain {
		if _, err = tx.Exec(ctx, "DELETE FROM gateway.active_commands WHERE gateway_id=$1 AND sn=$2 AND command_id=$3", s.id, cmd.DeviceSn, cmd.CommandId); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
func (s *Store) LoadSnapshot(ctx context.Context, sn string) ([]byte, error) {
	var raw []byte
	err := s.pool.QueryRow(ctx, "SELECT snapshot FROM gateway.simulation_snapshots WHERE gateway_id=$1 AND sn=$2", s.id, sn).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		if s.legacyDir != "" {
			raw, err = os.ReadFile(filepath.Join(s.legacyDir, hash(sn)+".virtual.json"))
			if err == nil {
				return raw, s.SaveSnapshot(ctx, sn, raw)
			}
			if !errors.Is(err, os.ErrNotExist) {
				return nil, err
			}
		}
		return nil, nil
	}
	return raw, err
}
func (s *Store) SaveSnapshot(ctx context.Context, sn string, raw []byte) error {
	_, err := s.pool.Exec(ctx, "INSERT INTO gateway.simulation_snapshots(gateway_id,sn,snapshot) VALUES($1,$2,$3) ON CONFLICT(gateway_id,sn) DO UPDATE SET snapshot=EXCLUDED.snapshot,updated_at=now()", s.id, sn, raw)
	return err
}

type Sample struct {
	ObservedAt time.Time
	State      *pb.DeviceState
}

func (s *Store) InsertSamples(ctx context.Context, samples []Sample) error {
	rows := make([][]any, 0, len(samples))
	for _, sample := range samples {
		st := sample.State
		raw, err := json.Marshal(st)
		if err != nil {
			return err
		}
		var battery any
		if st.BatteryPct != nil {
			battery = *st.BatteryPct
		}
		rows = append(rows, []any{sample.ObservedAt, s.id, s.mode, st.DeviceSn, st.Online, st.OpState, st.XMm, st.YMm, st.ZMm, st.CurrentLevel, st.Station, st.HasLoad, st.LoadKnown, battery, raw})
	}
	_, err := s.pool.CopyFrom(ctx, pgx.Identifier{"telemetry", "device_samples"}, []string{"observed_at", "gateway_id", "mode", "sn", "online", "op_state", "x_mm", "y_mm", "z_mm", "current_level", "station", "has_load", "load_known", "battery_pct", "state"}, pgx.CopyFromRows(rows))
	return err
}

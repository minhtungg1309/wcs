package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"os"
	"path/filepath"
	pb "wcs_contracts/device/v1"
)

// Legacy file storage is retained for existing isolated tests.
type fileJournal struct{ dir string }

func (f fileJournal) activePath(sn string) string { return filepath.Join(f.dir, key(sn)+".active") }
func (f fileJournal) receiptPath(cmd *pb.Command) string {
	return filepath.Join(f.dir, key(cmd.DeviceSn+"\x00"+cmd.IdempotencyKey)+".json")
}
func (f fileJournal) Active(_ context.Context, sn string) (string, error) {
	raw, err := os.ReadFile(f.activePath(sn))
	if errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	return string(raw), err
}
func (f fileJournal) RegisterSimulation(context.Context, string, string, []byte) error { return nil }
func (f fileJournal) Begin(_ context.Context, cmd *pb.Command, fingerprint string) (*pb.CommandEvent, error) {
	raw, err := os.ReadFile(f.receiptPath(cmd))
	if err == nil {
		var saved record
		if json.Unmarshal(raw, &saved) != nil || saved.Event == nil {
			return nil, status.Error(codes.FailedPrecondition, "command outcome unknown")
		}
		if saved.Fingerprint != fingerprint || saved.CommandID != cmd.CommandId {
			return nil, status.Error(codes.AlreadyExists, "idempotency key conflict")
		}
		return saved.Event, nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	file, err := os.OpenFile(f.activePath(cmd.DeviceSn), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return nil, status.Error(codes.FailedPrecondition, "device already has active command")
	}
	_, err = file.WriteString(cmd.CommandId)
	if err == nil {
		err = file.Sync()
	}
	closeErr := file.Close()
	if err != nil {
		return nil, err
	}
	return nil, closeErr
}
func (f fileJournal) Finish(_ context.Context, cmd *pb.Command, fingerprint string, event *pb.CommandEvent, uncertain bool) error {
	raw, err := json.Marshal(record{CommandID: cmd.CommandId, Fingerprint: fingerprint, Event: event})
	if err != nil {
		return err
	}
	if err := writeReceipt(f.receiptPath(cmd), raw); err != nil {
		return err
	}
	if !uncertain {
		return os.Remove(f.activePath(cmd.DeviceSn))
	}
	return nil
}

func (f fileJournal) Acknowledge(context.Context, *pb.Command, string, *pb.CommandEvent) error {
	return nil
}

package virtual

import (
	"context"
	"testing"
	"time"

	pb "wcs_contracts/device/v1"
)

func TestTowerPickPlaceAndSafety(t *testing.T) {
	d, err := New("LIFTER-01", "virtual_tower", []byte(`{"level_travel_ms":10,"pick_place_ms":15}`))
	if err != nil {
		t.Fatal(err)
	}
	var levels []int32
	cmd := &pb.Command{DeviceSn: "LIFTER-01", Mode: "SIM", CommandId: "pick", Action: "PICK", LoadCode: "TRAY-01", TargetAddressJson: []byte(`{"level":4}`)}
	receipt, _ := d.Execute(context.Background(), cmd, func(event *pb.CommandEvent) {
		if event.Status == "RUNNING" {
			levels = append(levels, event.State.CurrentLevel)
		}
	})
	if receipt.Status != "DONE" || !receipt.State.HasLoad || receipt.State.CurrentLevel != 4 || len(levels) != 3 {
		t.Fatalf("pick %v levels %v", receipt, levels)
	}
	cmd.CommandId = "double-pick"
	receipt, _ = d.Execute(context.Background(), cmd, func(*pb.CommandEvent) {})
	if receipt.ErrorCode != "LIFTER_ALREADY_LOADED" {
		t.Fatalf("double pick: %v", receipt)
	}
	cmd.CommandId = "place"
	cmd.Action = "PLACE"
	cmd.TargetAddressJson = []byte(`{"level":1}`)
	receipt, _ = d.Execute(context.Background(), cmd, func(*pb.CommandEvent) {})
	if receipt.Status != "DONE" || receipt.State.HasLoad || receipt.State.CurrentLevel != 1 {
		t.Fatalf("place %v", receipt)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Millisecond)
	defer cancel()
	cmd.CommandId = "timeout"
	cmd.Action = "PICK"
	cmd.TargetAddressJson = []byte(`{"level":10}`)
	receipt, uncertain := d.Execute(ctx, cmd, func(*pb.CommandEvent) {})
	if receipt.Status != "TIMEOUT" || uncertain || receipt.State.HasLoad {
		t.Fatalf("timeout %v uncertain %v", receipt, uncertain)
	}
}

package redisstate

import (
	"context"
	"encoding/json"
	"time"

	"github.com/redis/go-redis/v9"
	"warehouse_wcs/internal/domain"
	"warehouse_wcs/internal/ports"
	pb "wcs_contracts/device/v1"
)

// Reader only reads Gateway-owned state keys. Control commands use the
// synchronous Gateway RPC instead of cached observations.
type Reader struct{ client *redis.Client }

func New(client *redis.Client) *Reader { return &Reader{client: client} }
func (r *Reader) Read(ctx context.Context, devices []domain.Device) map[string]ports.DeviceSnapshot {
	out := make(map[string]ports.DeviceSnapshot)
	if len(devices) == 0 {
		return out
	}
	keys := make([]string, len(devices))
	for i, dev := range devices {
		keys[i] = "gw:state:" + dev.Mode + ":" + dev.SN
	}
	ctx, cancel := context.WithTimeout(ctx, 500*time.Millisecond)
	defer cancel()
	values, err := r.client.MGet(ctx, keys...).Result()
	if err != nil {
		return out
	}
	for i, value := range values {
		raw, ok := value.(string)
		if !ok {
			continue
		}
		var event struct {
			Mode       string          `json:"mode"`
			ObservedAt time.Time       `json:"observed_at"`
			State      *pb.DeviceState `json:"state"`
		}
		if json.Unmarshal([]byte(raw), &event) != nil || event.State == nil {
			continue
		}
		dev := devices[i]
		st := event.State
		age := time.Since(event.ObservedAt)
		if age < 0 || age >= 5*time.Second || event.Mode != dev.Mode || st.DeviceSn != dev.SN || st.DeviceClass != string(dev.DeviceClass) {
			continue
		}
		out[dev.SN] = ports.DeviceSnapshot{DeviceSN: dev.SN, Online: st.Online, OpState: st.OpState, CurrentLevel: int(st.CurrentLevel), X: int(st.XMm), Y: int(st.YMm), Z: int(st.ZMm), Station: st.Station, LoadKnown: st.LoadKnown, HasLoad: st.HasLoad, LoadCode: st.LoadCode, ActiveCmdID: st.ActiveCommandId, LastDoneCmdID: st.LastDoneCommandId, LastObservedAt: event.ObservedAt, BatteryPct: st.BatteryPct}
	}
	return out
}

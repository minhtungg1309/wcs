package telemetry

import (
	"context"
	"encoding/json"
	"log"
	"sync"
	"sync/atomic"
	"time"

	"device_gateway/internal/infra/postgres"
	"github.com/redis/go-redis/v9"
	"google.golang.org/protobuf/proto"
	pb "wcs_contracts/device/v1"
)

const bufferCapacity = 8192

type Writer struct {
	store           *postgres.Store
	redis           *redis.Client
	mode, gatewayID string
	samples         chan postgres.Sample
	latestMu        sync.Mutex
	latest          map[string]postgres.Sample
	dropped         atomic.Uint64
}

func New(store *postgres.Store, cache *redis.Client, gatewayID, mode string) *Writer {
	return &Writer{store: store, redis: cache, mode: mode, gatewayID: gatewayID, samples: make(chan postgres.Sample, bufferCapacity), latest: make(map[string]postgres.Sample)}
}

// Observe copies data into bounded memory. It never performs network I/O.
func (w *Writer) Observe(st *pb.DeviceState) {
	if st == nil || st.DeviceSn == "" {
		return
	}
	sample := postgres.Sample{ObservedAt: time.Now().UTC(), State: proto.Clone(st).(*pb.DeviceState)}
	select {
	case w.samples <- sample:
	default:
		w.dropped.Add(1)
	}
	if w.redis != nil {
		w.latestMu.Lock()
		w.latest[st.DeviceSn] = sample
		w.latestMu.Unlock()
	}
}
func (w *Writer) Run(ctx context.Context) {
	go w.runDatabase(ctx)
	if w.redis != nil {
		go w.runRedis(ctx)
	}
}
func (w *Writer) runDatabase(ctx context.Context) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	pending := make([]postgres.Sample, 0, bufferCapacity)
	for {
		select {
		case <-ctx.Done():
			return
		case sample := <-w.samples:
			if len(pending) < bufferCapacity {
				pending = append(pending, sample)
			} else {
				w.dropped.Add(1)
			}
		case <-ticker.C:
			if count := w.dropped.Swap(0); count > 0 {
				log.Printf("telemetry buffer full: dropped %d samples", count)
			}
			if len(pending) == 0 {
				continue
			}
			writeCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
			err := w.store.InsertSamples(writeCtx, pending)
			cancel()
			if err != nil {
				log.Printf("telemetry batch deferred: %v", err)
				continue
			}
			pending = pending[:0]
		}
	}
}
func (w *Writer) runRedis(ctx context.Context) {
	ticker := time.NewTicker(300 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			w.latestMu.Lock()
			latest := w.latest
			w.latest = make(map[string]postgres.Sample)
			w.latestMu.Unlock()
			if len(latest) == 0 {
				continue
			}
			writeCtx, cancel := context.WithTimeout(ctx, time.Second)
			pipe := w.redis.Pipeline()
			for sn, sample := range latest {
				ttl := 5*time.Second - time.Since(sample.ObservedAt)
				if ttl <= 0 {
					continue
				}
				value, err := json.Marshal(struct {
					GatewayID  string          `json:"gateway_id"`
					Mode       string          `json:"mode"`
					ObservedAt time.Time       `json:"observed_at"`
					State      *pb.DeviceState `json:"state"`
				}{w.gatewayID, w.mode, sample.ObservedAt, sample.State})
				if err != nil {
					continue
				}
				pipe.Set(writeCtx, "gw:state:"+w.mode+":"+sn, value, ttl)
				pipe.Publish(writeCtx, "gw:state:updates", value)
			}
			if _, err := pipe.Exec(writeCtx); err != nil {
				log.Printf("telemetry cache unavailable: %v", err)
			}
			cancel()
		}
	}
}

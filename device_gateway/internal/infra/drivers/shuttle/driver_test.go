package shuttle

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"os"
	"testing"
	"time"

	pb "wcs_contracts/device/v1"
)

// startMockShuttleBroker simulates an MQTT broker + shuttle_simulator.py responses in-process.
func startMockShuttleBroker(t *testing.T, shuttleCode string) (string, func()) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	stop := make(chan struct{})
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go handleMockMQTTConn(conn, shuttleCode, stop)
		}
	}()
	return ln.Addr().String(), func() {
		close(stop)
		_ = ln.Close()
	}
}

func handleMockMQTTConn(conn net.Conn, shuttleCode string, stop chan struct{}) {
	defer conn.Close()
	r := bufio.NewReader(conn)
	for {
		select {
		case <-stop:
			return
		default:
		}
		hdr, err := r.ReadByte()
		if err != nil {
			return
		}
		remLen := 0
		mult := 1
		for i := 0; i < 4; i++ {
			b, err := r.ReadByte()
			if err != nil {
				return
			}
			remLen += int(b&127) * mult
			if b&128 == 0 {
				break
			}
			mult *= 128
		}
		body := make([]byte, remLen)
		if remLen > 0 {
			if _, err := io.ReadFull(r, body); err != nil {
				return
			}
		}
		pktType := hdr >> 4
		switch pktType {
		case 1: // CONNECT -> CONNACK
			_, _ = conn.Write([]byte{0x20, 0x02, 0x00, 0x00})
		case 8: // SUBSCRIBE -> SUBACK
			if len(body) >= 2 {
				_, _ = conn.Write([]byte{0x90, 0x03, body[0], body[1], 0x00})
			}
		case 12: // PINGREQ -> PINGRESP
			_, _ = conn.Write([]byte{0xD0, 0x00})
		case 3: // PUBLISH
			if len(body) < 2 {
				continue
			}
			tLen := int(binary.BigEndian.Uint16(body[:2]))
			topic := string(body[2 : 2+tLen])
			payload := body[2+tLen:]

			if topic == "shuttle/sendMission/"+shuttleCode {
				var mission map[string]any
				_ = json.Unmarshal(payload, &mission)
				id := int64(mission["id"].(float64))
				total := int(mission["totalStep"].(float64))
				lastStep, _ := mission[formatStepKey(total)].(string)
				lastQR := "1X0029Y0020"
				if idx := bytes.IndexByte([]byte(lastStep), '>'); idx > 0 {
					lastQR = lastStep[:idx]
				}
				// 1. Echo report ACK
				rep, _ := json.Marshal(map[string]any{"id": id})
				writePublish(conn, "shuttle/report/"+shuttleCode, rep)
				// 2. Emit information tick
				info, _ := json.Marshal(map[string]any{
					"no":                shuttleCode,
					"shuttleStatus":     7,
					"qrCode":            lastQR,
					"packageStatus":     1,
					"batteryPercentage": 92.5,
				})
				writePublish(conn, "shuttle/information/"+shuttleCode, info)
				// 3. Emit completeMission
				comp, _ := json.Marshal(map[string]any{
					"id":     id,
					"status": 1,
					"qrCode": lastQR,
				})
				writePublish(conn, "shuttle/completeMission/"+shuttleCode, comp)
			}
		}
	}
}

func formatStepKey(n int) string {
	return "step" + string(rune('0'+n))
}

func writePublish(conn net.Conn, topic string, payload []byte) {
	var body bytes.Buffer
	_ = binary.Write(&body, binary.BigEndian, uint16(len(topic)))
	body.WriteString(topic)
	body.Write(payload)

	var pkt bytes.Buffer
	pkt.WriteByte(0x30)
	x := body.Len()
	for {
		b := byte(x % 128)
		x /= 128
		if x > 0 {
			b |= 0x80
		}
		pkt.WriteByte(b)
		if x == 0 {
			break
		}
	}
	pkt.Write(body.Bytes())
	_, _ = conn.Write(pkt.Bytes())
}

func TestShuttleDriver_ExecutePickOverMQTT(t *testing.T) {
	broker, cleanup := startMockShuttleBroker(t, "SHUTTLE-001")
	defer cleanup()

	drv, err := New(Config{
		SN:           "SHUTTLE-001",
		ShuttleCode:  "SHUTTLE-001",
		Broker:       broker,
		CellMM:       1200,
		DefaultFloor: 1,
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	defer drv.Close()

	cmd := &pb.Command{
		DeviceSn:          "SHUTTLE-001",
		CommandId:         "cmd-1",
		Action:            "PICK",
		LoadCode:          "PALLET-01",
		TargetAddressJson: []byte(`{"qr_code":"1X0029Y0020"}`),
		TimeoutMs:         5000,
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	var events []string
	ev, uncertain := drv.Execute(ctx, cmd, func(e *pb.CommandEvent) {
		events = append(events, e.Status)
	})
	if uncertain {
		t.Fatalf("expected certain result, got uncertain")
	}
	if ev.Status != "DONE" {
		t.Fatalf("expected DONE, got %s (%s: %s)", ev.Status, ev.ErrorCode, ev.ErrorMessage)
	}
	if ev.State == nil || ev.State.Station != "1X0029Y0020" || !ev.State.HasLoad {
		t.Fatalf("unexpected final state: %+v", ev.State)
	}
	if len(events) == 0 {
		t.Fatalf("expected ACKED/RUNNING progress events, got none")
	}
}

// Run against a live MQTT broker + Python shuttle_simulator.py:
// SHUTTLE_LIVE_BROKER=127.0.0.1:1883 go test -v -run TestShuttleLiveSimulator ./internal/drivers/shuttle
func TestShuttleLiveSimulator(t *testing.T) {
	broker := os.Getenv("SHUTTLE_LIVE_BROKER")
	if broker == "" {
		t.Skip("set SHUTTLE_LIVE_BROKER=127.0.0.1:1883 to run live shuttle simulator test")
	}
	code := os.Getenv("SHUTTLE_LIVE_CODE")
	if code == "" {
		code = "SHUTTLE-001"
	}

	drv, err := New(Config{
		SN:           code,
		ShuttleCode:  code,
		Broker:       broker,
		CellMM:       1200,
		DefaultFloor: 1,
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	defer drv.Close()

	// Wait up to 3s for first shuttle/information/{code} heartbeat
	var initial *pb.DeviceState
	for i := 0; i < 15; i++ {
		st, err := drv.QueryState(context.Background())
		if err == nil && st.Online && st.Station != "" {
			initial = st
			break
		}
		time.Sleep(200 * time.Millisecond)
	}
	if initial == nil {
		t.Fatalf("did not receive live shuttle/information/%s heartbeat from %s", code, broker)
	}
	t.Logf("INITIAL LIVE STATE: sn=%s online=%v op=%s qr=%s x=%d y=%d level=%d has_load=%v",
		initial.DeviceSn, initial.Online, initial.OpState, initial.Station, initial.XMm, initial.YMm, initial.CurrentLevel, initial.HasLoad)

	// Move 2 cells along Y from current QR and perform PICK
	f, col, row, ok := parseQR(initial.Station, 1)
	if !ok {
		t.Fatalf("could not parse initial QR %q", initial.Station)
	}
	targetRow := row - 2
	if targetRow < 1 {
		targetRow = row + 2
	}
	targetQR := formatQR(f, col, targetRow)
	t.Logf("SENDING PICK MISSION: %s -> %s", initial.Station, targetQR)

	cmd := &pb.Command{
		DeviceSn:          code,
		CommandId:         "live-test-pick",
		Action:            "PICK",
		LoadCode:          "PALLET-LIVE-01",
		TargetAddressJson: []byte(`{"qr_code":"` + targetQR + `"}`),
		TimeoutMs:         25000,
	}

	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()

	progressCount := 0
	ev, uncertain := drv.Execute(ctx, cmd, func(e *pb.CommandEvent) {
		progressCount++
		if e.Status == "ACKED" || progressCount <= 5 {
			qr := ""
			if e.State != nil {
				qr = e.State.Station
			}
			t.Logf("  EVENT: status=%s qr=%s", e.Status, qr)
		}
	})
	if uncertain || ev.Status != "DONE" {
		t.Fatalf("PICK failed: status=%s uncertain=%v err=%s:%s", ev.Status, uncertain, ev.ErrorCode, ev.ErrorMessage)
	}
	t.Logf("FINAL LIVE STATE: status=%s qr=%s x=%d y=%d has_load=%v (received %d events)",
		ev.Status, ev.State.Station, ev.State.XMm, ev.State.YMm, ev.State.HasLoad, progressCount)
}

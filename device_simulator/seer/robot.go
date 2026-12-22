package seer

import (
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"sync"
	"time"
)

// Robot is a local SEER wire-protocol simulator for integration tests.
type Robot struct {
	mu               sync.Mutex
	station          string
	load             string
	taskID           string
	status           int
	dispatches       int
	pendingStation   string
	pendingOperation string
	completeAt       time.Time
}

func New() *Robot                { return &Robot{station: "LM01"} }
func (r *Robot) Dispatches() int { r.mu.Lock(); defer r.mu.Unlock(); return r.dispatches }
func (r *Robot) Serve(listener net.Listener) {
	for {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		go r.handle(conn)
	}
}
func (r *Robot) handle(conn net.Conn) {
	defer conn.Close()
	for {
		_ = conn.SetDeadline(time.Now().Add(30 * time.Second))
		header := make([]byte, 16)
		if _, err := io.ReadFull(conn, header); err != nil {
			return
		}
		if header[0] != 0x5a || header[1] != 1 {
			return
		}
		size := binary.BigEndian.Uint32(header[4:8])
		if size > 4*1024*1024 {
			return
		}
		body := make([]byte, size)
		if _, err := io.ReadFull(conn, body); err != nil {
			return
		}
		id := binary.BigEndian.Uint16(header[8:10])
		response := r.respond(id, body)
		raw, err := json.Marshal(response)
		if err != nil {
			return
		}
		binary.BigEndian.PutUint32(header[4:8], uint32(len(raw)))
		binary.BigEndian.PutUint16(header[8:10], id+10000)
		if _, err := conn.Write(append(header, raw...)); err != nil {
			return
		}
	}
}

func (r *Robot) respond(id uint16, body []byte) map[string]any {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.status == 2 && !time.Now().Before(r.completeAt) {
		r.station = r.pendingStation
		switch r.pendingOperation {
		case "SIM_PICK":
			r.load = "LU-TEST"
		case "SIM_PLACE":
			r.load = ""
		}
		r.status = 4
	}
	res := map[string]any{"ret_code": 0}
	switch id {
	case 1004:
		res["current_station"] = r.station
		res["x"] = 1.25
		res["y"] = 2.5
	case 1007:
		res["battery_level"] = 0.95
	case 1020:
		res["task_status"] = r.status
		res["containers"] = []map[string]any{{"has_goods": r.load != "", "goods_id": r.load}}
	case 3066:
		var req struct {
			Tasks []struct {
				ID        string `json:"id"`
				Source    string `json:"source_id"`
				Task      string `json:"task_id"`
				Operation string `json:"operation"`
			} `json:"move_task_list"`
		}
		if json.Unmarshal(body, &req) != nil || len(req.Tasks) != 1 || req.Tasks[0].Source != r.station || req.Tasks[0].ID == "" || req.Tasks[0].Task == "" || r.status == 2 {
			return map[string]any{"ret_code": 1, "err_msg": "invalid or busy simulator task"}
		}
		task := req.Tasks[0]
		if task.Operation != "" && task.Operation != "SIM_PICK" && task.Operation != "SIM_PLACE" {
			return map[string]any{"ret_code": 2, "err_msg": "unknown simulator operation"}
		}
		r.taskID = task.Task
		r.pendingStation = task.ID
		r.pendingOperation = task.Operation
		r.status = 2
		r.dispatches++
		r.completeAt = time.Now().Add(400 * time.Millisecond)
	case 1110:
		var req struct {
			IDs []string `json:"task_ids"`
		}
		if json.Unmarshal(body, &req) != nil || len(req.IDs) != 1 {
			return map[string]any{"ret_code": 1, "err_msg": "invalid task query"}
		}
		taskStatus := 404
		if req.IDs[0] == r.taskID {
			taskStatus = r.status
		}
		res["task_status_package"] = map[string]any{"task_status_list": []map[string]any{{"task_id": req.IDs[0], "status": taskStatus}}}
	case 3003:
		r.status = 6
	default:
		return map[string]any{"ret_code": 3, "err_msg": fmt.Sprintf("unsupported simulator command %d", id)}
	}
	return res
}

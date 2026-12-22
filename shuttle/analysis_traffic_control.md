# 🏭 Phân Tích Chi Tiết Dự Án Traffic Control System (TCS)

> **Ngôn ngữ**: Go | **Giao tiếp**: Kafka + MQTT + Redis PubSub | **DB**: PostgreSQL
> **Mục đích**: Điều phối tự động các thiết bị vận chuyển trong kho hàng (Shuttle, Lifter, AMR, Conveyor)

---

## 1. Kiến Trúc Tổng Quan

```mermaid
graph TB
    subgraph "Warehouse Management System (WMS)"
        WMS[NestJS Backend]
    end

    subgraph "Traffic Control System (TCS) - Go"
        KAFKA_IN["Kafka Consumer<br/>topic: outbox.event.task.created"]
        ORCH["Orchestrator<br/>(Allocation Engine)"]
        
        subgraph "Device Services"
            SHUTTLE["Shuttle Service"]
            LIFTER["Lifter Service"]
            AMR["AMR Service"]
            CONV["Conveyor Service"]
        end
        
        subgraph "Core Infrastructure"
            MAPSTATE["MapState Service<br/>(In-Memory Snapshot)"]
            PATHFIND["A* Pathfinder<br/>(HYBRID_WAIT)"]
        end
    end

    subgraph "Hardware Layer"
        MQTT_HW["MQTT Broker<br/>(Mosquitto)"]
        SHUTTLE_HW["Shuttle Robots"]
        LIFTER_HW["Lifter Hardware"]
    end

    subgraph "Data Stores"
        PG[(PostgreSQL)]
        REDIS[(Redis)]
        KAFKA_OUT["Kafka Producer"]
    end

    WMS -->|"task.created"| KAFKA_IN
    KAFKA_IN --> ORCH
    ORCH --> SHUTTLE
    ORCH --> LIFTER
    ORCH --> AMR
    ORCH --> CONV
    
    SHUTTLE --> PATHFIND
    PATHFIND --> MAPSTATE
    MAPSTATE --> REDIS
    
    SHUTTLE <-->|"command/status"| MQTT_HW
    LIFTER <-->|"command/complete"| MQTT_HW
    MQTT_HW <--> SHUTTLE_HW
    MQTT_HW <--> LIFTER_HW
    
    ORCH --> PG
    ORCH --> KAFKA_OUT
    KAFKA_OUT -->|"job.status.update<br/>task.tcs.updated<br/>location.tcs.updated"| WMS
```

### Các thành phần chính

| Thành phần | File | Chức năng |
|---|---|---|
| **Orchestrator** | [orchestrator.go](file:///d:/Projects/banana-system/traffic_control_banana/internal/orchestrator/orchestrator.go) | Điều phối task, gán device, quản lý dependency |
| **Shuttle Service** | [service.go](file:///d:/Projects/banana-system/traffic_control_banana/internal/service/control/shuttle/service.go) | Điều khiển xe shuttle, pathfinding, MQTT mission |
| **Lifter Service** | [service.go](file:///d:/Projects/banana-system/traffic_control_banana/internal/service/control/lifter/service.go) | Điều khiển thang nâng giữa các tầng |
| **MapState** | [map_state.go](file:///d:/Projects/banana-system/traffic_control_banana/internal/map_state/map_state.go) | Bản đồ kho in-memory với versioned snapshot |
| **Pathfinder** | [astar.go](file:///d:/Projects/banana-system/traffic_control_banana/internal/pathfinding/astar.go) | Thuật toán A* với chiến lược HYBRID_WAIT |
| **Models** | [shuttle_state.go](file:///d:/Projects/banana-system/traffic_control_banana/internal/models/shuttle_state.go), [task.go](file:///d:/Projects/banana-system/traffic_control_banana/internal/models/task.go) | Định nghĩa trạng thái & payload |

---

## 2. Luồng Nhập Hàng (IMPORT / INBOUND) — End-to-End

```mermaid
sequenceDiagram
    participant WMS as WMS (NestJS)
    participant KAFKA as Kafka
    participant ORCH as Orchestrator
    participant LIFTER_SVC as Lifter Service
    participant SHUTTLE_SVC as Shuttle Service
    participant LIFTER_HW as Lifter Hardware
    participant SHUTTLE_HW as Shuttle Robot
    participant MQTT as MQTT Broker

    Note over WMS: Người dùng tạo Job IMPORT<br/>WMS tạo N tasks với sub_order & depend_sub_order

    WMS->>KAFKA: Publish task (topic: outbox.event.task.created)
    
    rect rgb(40, 60, 80)
    Note over ORCH: === PHASE 1: Nhận Task ===
    KAFKA->>ORCH: Task 1: LIFTER MOVE (sub=1, dep=0)<br/>Di chuyển Lifter xuống tầng 1
    KAFKA->>ORCH: Task 2: SHUTTLE_LOAD (sub=2, dep=1)<br/>Shuttle lấy hàng tại conveyor/cổng nhập
    KAFKA->>ORCH: Task 3: SHUTTLE_MOVE (sub=3, dep=2)<br/>Shuttle di chuyển đến hầm Lifter tầng 1
    KAFKA->>ORCH: Task 4: LIFTER MOVE (sub=4, dep=3)<br/>Lifter nâng lên tầng đích
    KAFKA->>ORCH: Task 5: SHUTTLE_MOVE (sub=5, dep=4)<br/>Shuttle ra khỏi Lifter
    KAFKA->>ORCH: Task 6: SHUTTLE_UNLOAD (sub=6, dep=5)<br/>Shuttle đặt hàng vào vị trí lưu trữ
    end

    rect rgb(30, 80, 50)
    Note over ORCH: === PHASE 2: Allocation Engine ===
    ORCH->>ORCH: bootstrapJobStateFromDB()
    ORCH->>ORCH: isDependencySatisfied() → Task 1 OK (dep=0)
    ORCH->>ORCH: findAvailableDevice() → LIFTER-001
    ORCH->>ORCH: markTaskDispatched()
    end

    rect rgb(80, 50, 30)
    Note over LIFTER_SVC: === Task 1: Lifter về tầng 1 ===
    ORCH->>LIFTER_SVC: HandleTask(LIFTER-001, MOVE to floor 1)
    LIFTER_SVC->>LIFTER_HW: SendLiftToFloor(ip, level=1)
    LIFTER_HW-->>LIFTER_SVC: OK (đồng bộ giả lập)
    LIFTER_SVC->>KAFKA: task.tcs.updated → COMPLETED
    LIFTER_SVC->>ORCH: return nil (success)
    ORCH->>ORCH: handleTaskSuccess() → mark sub=1 COMPLETED
    ORCH->>ORCH: TriggerAllocation() → re-evaluate pending
    end

    rect rgb(30, 50, 80)
    Note over SHUTTLE_SVC: === Task 2: Shuttle LOAD hàng ===
    ORCH->>ORCH: isDependencySatisfied(dep=1) → ✓ sub=1 done
    ORCH->>ORCH: findAvailableDevice() → S01 (INBOUND shuttle)
    ORCH->>SHUTTLE_SVC: HandleTask(S01, SHUTTLE_LOAD)
    SHUTTLE_SVC->>SHUTTLE_SVC: resolveMissionCommand()<br/>A* tìm đường from→to
    SHUTTLE_SVC->>SHUTTLE_SVC: Tạo CommandPayload<br/>{step1: "QR>dir:action", ...}
    SHUTTLE_SVC->>MQTT: Publish shuttle/handle/S01
    SHUTTLE_SVC->>SHUTTLE_SVC: StartMission() → chờ DoneChan
    MQTT->>SHUTTLE_HW: Nhận lệnh di chuyển
    SHUTTLE_HW->>MQTT: completeMission (status=1, qrCode=target)
    MQTT->>SHUTTLE_SVC: Mission COMPLETED → closeMissionWithResult()
    Note over SHUTTLE_SVC: Cập nhật forcedPackageStatus[S01] = 1<br/>(Shuttle đang mang hàng)
    SHUTTLE_SVC->>KAFKA: task.tcs.updated → COMPLETED
    end

    rect rgb(60, 30, 60)
    Note over SHUTTLE_SVC: === Task 3-6: Tiếp tục tuần tự ===
    Note over SHUTTLE_SVC: Task 3: Shuttle MOVE đến hầm Lifter<br/>→ checkAndLockLifterGateIfNeeded()
    Note over LIFTER_SVC: Task 4: Lifter MOVE lên tầng đích<br/>→ waitForShuttleToClearNode()
    Note over SHUTTLE_SVC: Task 5: Shuttle MOVE ra khỏi Lifter
    Note over SHUTTLE_SVC: Task 6: Shuttle UNLOAD đặt hàng<br/>→ action = ShuttleOpDrop (12)
    end

    ORCH->>KAFKA: job.status.update → COMPLETED
    ORCH->>KAFKA: location.tcs.updated → is_occupied=true, status=2
    ORCH->>KAFKA: container.tcs.updated → current_location_id
    ORCH->>ORCH: releaseAllDevicesForJob()
```

### Chi tiết từng bước IMPORT

| Step | Task Type | Device | Mô tả | Node Rule |
|------|-----------|--------|--------|-----------|
| 1 | `LIFTER_MOVE` | LIFTER | Lifter di chuyển về tầng 1 (cổng nhập) | `DYNAMIC_DEVICE_NODE` |
| 2 | `SHUTTLE_LOAD` | SHUTTLE | Shuttle đến conveyor/cổng nhập, lấy pallet lên (`ShuttleOpPick=11`) | `TARGET_LOCATION` |
| 3 | `SHUTTLE_MOVE` | SHUTTLE | Shuttle chở hàng đến vị trí hầm Lifter tầng 1 | `TARGET_LOCATION` |
| 4 | `LIFTER_MOVE` | LIFTER | Lifter nâng Shuttle + hàng lên tầng đích | Explicit `target_floor` |
| 5 | `SHUTTLE_MOVE` | SHUTTLE | Shuttle thoát khỏi Lifter, đi vào khu lưu trữ | `TARGET_LOCATION` |
| 6 | `SHUTTLE_UNLOAD` | SHUTTLE | Shuttle đặt pallet xuống vị trí storage (`ShuttleOpDrop=12`) | `TARGET_LOCATION` |

> [!IMPORTANT]
> **Resolve Storage Destination**: Ở task UNLOAD, nếu `to_node_rule=TARGET_LOCATION` và chưa có `to_node_id`, Orchestrator sẽ gọi [resolveStorageDestinationIfNeeded()](file:///d:/Projects/banana-system/traffic_control_banana/internal/orchestrator/orchestrator.go#L1504-L1541) để tìm vị trí trống dựa trên `product_id` hoặc `zone_id`.

---

## 3. Luồng Xuất Hàng (EXPORT / OUTBOUND) — End-to-End

```mermaid
sequenceDiagram
    participant WMS as WMS
    participant ORCH as Orchestrator
    participant SHUTTLE as Shuttle Service
    participant LIFTER as Lifter Service

    Note over WMS: Job EXPORT: Lấy hàng từ storage → cổng xuất

    WMS->>ORCH: Task 1: LIFTER_MOVE (dep=0) → Lifter lên tầng chứa hàng
    WMS->>ORCH: Task 2: SHUTTLE_MOVE (dep=1) → Shuttle vào hầm Lifter
    WMS->>ORCH: Task 3: SHUTTLE_LOAD (dep=2) → Shuttle lấy hàng từ storage
    WMS->>ORCH: Task 4: SHUTTLE_MOVE (dep=3) → Shuttle chở hàng đến hầm Lifter
    WMS->>ORCH: Task 5: LIFTER_MOVE (dep=4) → Lifter hạ xuống tầng 1
    WMS->>ORCH: Task 6: SHUTTLE_MOVE (dep=5) → Shuttle ra khỏi Lifter
    WMS->>ORCH: Task 7: SHUTTLE_UNLOAD (dep=6) → Shuttle đặt hàng tại cổng xuất

    Note over ORCH: Mỗi task chờ depend_sub_order hoàn thành<br/>trước khi dispatch

    ORCH->>LIFTER: Task 1 → Lifter lên tầng
    LIFTER-->>ORCH: COMPLETED
    ORCH->>SHUTTLE: Task 2 → Shuttle vào hầm (từ tầng đích)
    SHUTTLE-->>ORCH: COMPLETED
    ORCH->>SHUTTLE: Task 3 → LOAD hàng (ShuttleOpPick)
    Note over SHUTTLE: packageStatus = 1 (mang hàng)<br/>A* chặn node có hàng khác
    SHUTTLE-->>ORCH: COMPLETED
    
    Note over ORCH: handleTaskSuccess():<br/>Location nguồn → is_occupied=false, status=0

    ORCH->>SHUTTLE: Task 4 → MOVE đến hầm Lifter
    SHUTTLE-->>ORCH: COMPLETED
    ORCH->>LIFTER: Task 5 → Lifter hạ xuống tầng 1
    Note over LIFTER: CARGO SIMULATION:<br/>Cập nhật location status theo Lifter
    LIFTER-->>ORCH: COMPLETED
    ORCH->>SHUTTLE: Task 6 → Shuttle ra khỏi Lifter
    SHUTTLE-->>ORCH: COMPLETED
    ORCH->>SHUTTLE: Task 7 → UNLOAD tại cổng xuất
    Note over SHUTTLE: ShuttleOpDrop (12)
    SHUTTLE-->>ORCH: COMPLETED
    
    Note over ORCH: handleTaskSuccess():<br/>Location đích → is_occupied=true, status=2
    ORCH->>WMS: Job COMPLETED + location_id + container_id
```

### Sự khác biệt IMPORT vs EXPORT

| Đặc điểm | IMPORT (INBOUND) | EXPORT (OUTBOUND) |
|-----------|------------------|-------------------|
| **Hướng di chuyển** | Cổng nhập → Tầng cao (storage) | Tầng cao (storage) → Cổng xuất |
| **Shuttle purpose** | `INBOUND` | `OUTBOUND` |
| **pathPurpose** | `INBOUND` (làn nhập) | `OUTBOUND` (làn xuất) |
| **LOAD location** | Cổng nhập/Conveyor | Vị trí storage (có hàng) |
| **UNLOAD location** | Vị trí storage (trống) | Cổng xuất/Conveyor |
| **Location update sau LOAD** | Source → `is_occupied=false` | Source → `is_occupied=false` |
| **Location update sau UNLOAD** | Dest → `is_occupied=true, status=2` | Dest → `is_occupied=true, status=2` |
| **Storage resolution** | `resolveStorageDestinationIfNeeded()` tìm ô trống | WMS chỉ định `from_node_id` cụ thể |

---

## 4. Logic Shuttle Chi Tiết

### 4.1 Vòng đời của một Shuttle Task

```mermaid
stateDiagram-v2
    [*] --> PENDING: Task từ Kafka
    PENDING --> DEPENDENCY_CHECK: Orchestrator xử lý
    DEPENDENCY_CHECK --> WAITING: dep chưa thỏa
    DEPENDENCY_CHECK --> MATCHMAKING: dep thỏa mãn
    WAITING --> DEPENDENCY_CHECK: TriggerAllocation()
    
    MATCHMAKING --> ALLOCATED: Tìm được device
    MATCHMAKING --> PENDING: Không có device rảnh
    
    ALLOCATED --> PATHFINDING: resolveMissionCommand()
    PATHFINDING --> FULL_PATH: Đường thông
    PATHFINDING --> HYBRID_WAIT: Đường bị chặn 1 phần
    PATHFINDING --> RETRY: Không tìm được đường
    RETRY --> PATHFINDING: Retry (max 10 lần × 2s)
    
    FULL_PATH --> MQTT_SEND: Gửi lệnh qua MQTT
    HYBRID_WAIT --> MQTT_SEND: Gửi partial path
    
    MQTT_SEND --> RUNNING: Shuttle nhận lệnh
    RUNNING --> STEP_COMPLETE: completeMission callback
    
    STEP_COMPLETE --> CONTINUATION: Có ContinuationPlan
    STEP_COMPLETE --> COMPLETED: Đến đích cuối
    STEP_COMPLETE --> FAILED: status=0 hoặc lỗi
    
    CONTINUATION --> PATHFINDING_2: Tìm đường tiếp
    PATHFINDING_2 --> MQTT_SEND: Gửi segment mới
    PATHFINDING_2 --> RETRY_BG: Chưa thông → retry background
    RETRY_BG --> PATHFINDING_2: Mỗi 2s thử lại
    
    COMPLETED --> RELEASE: Giải phóng node locks
    FAILED --> REQUEUE: ErrPathBlocked → đưa lại queue
    FAILED --> JOB_FAILED: Lỗi khác → Job FAILED
    
    RELEASE --> [*]
    REQUEUE --> PENDING
```

### 4.2 Cấu trúc CommandPayload (Lệnh gửi xuống Robot)

Mỗi lệnh gửi qua MQTT topic `shuttle/handle/{code}` có dạng:

```json
{
  "id": "task-uuid-1716000000000",
  "totalStep": 5,
  "step1": "1X0020Y0013>1:10",
  "step2": "1X0021Y0013>2:10", 
  "step3": "1X0021Y0012>1:16",
  "step4": "1X0021Y0011>1:16",
  "step5": "1X0021Y0010>0:12"
}
```

**Giải mã format `QRCode>Direction:Action`**:

| Phần | Ý nghĩa | Giá trị |
|------|---------|---------|
| `QRCode` | Mã QR của node đích | `1X0020Y0013` = Tầng 1, X=20, Y=13 |
| `Direction` | Hướng di chuyển | `0`=Dừng, `1`=Tiến, `2`=Phải, `3`=Lùi, `4`=Trái |
| `Action` | Hành động tại node | `10`=None, `11`=Pick, `12`=Drop, `13`=Slow1, `15`=StopFinal, `16`=FastHalf |

### 4.3 Chiến lược Tìm Đường A* — HYBRID_WAIT

> [!TIP]
> A* không đi vòng để tránh xe khác. Thay vào đó, nó đi **đường thẳng tối ưu**, dừng chờ trước chướng ngại vật và tự **tiếp tục khi đường thông**.

```mermaid
graph LR
    subgraph "Chiến lược WEIGHTED OPTIMAL PATH"
        A["1. Tìm đường ngắn nhất<br/>(Physical Shortest)"]
        B["2. Chặn cứng node có hàng<br/>(Location Status)"]
        C["3. Node bị Lock = soft block<br/>(cost = 1.000001)"]
        D["4. Quét va chạm đầu tiên<br/>→ Cắt thành Wait Node"]
    end
    A --> B --> C --> D
```

**3 kịch bản khi tìm đường** (xử lý tại [resolveMissionCommand()](file:///d:/Projects/banana-system/traffic_control_banana/internal/service/control/shuttle/service.go#L963-L1155)):

| Kịch bản | Điều kiện | Xử lý |
|-----------|-----------|-------|
| **Full Path** | Đường thông hoàn toàn | Gửi toàn bộ path, action cuối = Pick/Drop/StopFinal |
| **Hybrid Wait** | Path bị chặn giữa chừng | Cắt path tại `wait_node = blocked - 1`, action = StopFinal. Tạo `ContinuationPlan` |
| **No Path** | Chặn hoàn toàn | Retry 10 lần × 2s. Nếu hết → trả `ErrPathBlocked` → requeue task |

### 4.4 ContinuationPlan — Cơ chế tiếp tục khi đường bị chặn

Khi shuttle đến wait node và dừng lại, hệ thống kích hoạt [continueMission()](file:///d:/Projects/banana-system/traffic_control_banana/internal/service/control/shuttle/service.go#L1157-L1313):

```
┌────────────────────────────────────────────────────────┐
│  ContinuationPlan                                       │
│  ├─ FinalToNodeID:   "node-uuid-storage-1A3"           │
│  ├─ PathPurpose:     "INBOUND"                          │
│  ├─ AllowedFloorIDs: ["floor-uuid-1", "floor-uuid-2"]  │
│  ├─ TaskType:        "SHUTTLE_LOAD"                     │
│  └─ PackageStatus:   0 (chưa mang hàng)                │
└────────────────────────────────────────────────────────┘
```

**Luồng Continuation**:
1. Robot báo `completeMission` với `status=1/2` tại wait node
2. Shuttle Service gọi `continueMission()` → A* tìm đường từ wait node → đích cuối
3. **Nếu thành công**: Gửi segment mới qua MQTT, xóa `ContinuationPlan`
4. **Nếu thất bại** (Lifter chưa đến): Spawn goroutine retry mỗi 2s
5. Trong retry loop: Kiểm tra `IsLifterAtNode()` → `checkAndUnlockLifterGate()` khi Lifter đến

### 4.5 MQTT Communication Flow

```mermaid
graph TB
    subgraph "TCS → Robot"
        CMD["shuttle/handle/{code}<br/>CommandPayload JSON"]
        RUN["shuttle/run/{code}<br/>{status: 0|1|2}"]
    end
    
    subgraph "Robot → TCS"
        INFO["shuttle/information/{code}<br/>ShuttleStatusPayload"]
        COMP["shuttle/completeMission/{code}<br/>{id, status, qrCode}"]
    end
    
    subgraph "Status Values"
        S0["status=0: STOP khẩn + clear mission"]
        S1["status=1: Bước trung gian hoàn thành"]
        S2["status=2: Mission hoàn thành"]
    end

    CMD -->|"Gửi lệnh di chuyển"| INFO
    RUN -->|"Điều khiển chạy/dừng"| INFO
    INFO -->|"Telemetry liên tục"| COMP
```

**spamMission**: Lệnh được gửi lặp 10 lần × 500ms để đảm bảo robot nhận được (tại [spamMission()](file:///d:/Projects/banana-system/traffic_control_banana/internal/service/control/shuttle/service.go#L1870-L1894)).

---

## 5. Cơ chế Phối hợp Shuttle ↔ Lifter

### 5.1 Lifter Gate Locking

> [!WARNING]
> **Vấn đề**: Shuttle có thể đến hầm Lifter trước khi Lifter về đúng tầng → **Va chạm vật lý!**
> 
> **Giải pháp**: Hệ thống LIFTER_GATE lock node hầm Lifter cho đến khi Lifter thực sự có mặt.

```mermaid
sequenceDiagram
    participant A as A* Pathfinder
    participant S as Shuttle Service
    participant MS as MapState (RAM)
    participant R as Redis
    participant L as Lifter Service

    Note over S: Shuttle cần đến node hầm Lifter

    S->>S: checkAndLockLifterGateIfNeeded(targetNodeID)
    S->>MS: Kiểm tra ParkedNodes[targetNodeID]
    
    alt Lifter KHÔNG có mặt
        S->>R: SET pathfinding:robot_path:{wh}:LIFTER_GATE:{nodeID}
        S->>R: Publish robot_path_updates → SET_PATH
        Note over MS: Node bị LOCK bởi "LIFTER_GATE:{nodeID}"
        S->>A: FindPath() → HYBRID_WAIT<br/>Shuttle dừng trước cổng hầm
    else Lifter CÓ mặt
        S->>R: DEL LIFTER_GATE lock
        S->>R: Publish robot_path_updates → CLEAR_PATH
        Note over MS: Node được UNLOCK
        S->>A: FindPath() → Full path vào hầm
    end

    Note over L: Lifter hoàn thành di chuyển đến tầng
    L->>L: unlockLifterGateNode()
    L->>R: DEL LIFTER_GATE lock
    L->>R: Publish device_telemetry_updates
    Note over S: ContinuationPlan retry detects gate unlocked
    S->>S: continueMission() → thành công!
```

### 5.2 Lifter Auto-Return

Sau khi Shuttle rời khỏi hầm Lifter (task MOVE hoàn thành), Lifter **tự động** về tầng 1:

```go
// Trong handleTaskSuccess() của Orchestrator:
if payload.DeviceType == "SHUTTLE" && (payload.TaskType == "MOVE" || ...) {
    o.lifterService.TryAutoReturnToGroundIfNodeReleased(ctx, warehouseID, fromNodeID)
}
```

Điều kiện:
- Node được nhả nằm trên **tầng > 1**
- Có Lifter đang **đứng tại node đó** (match QRCode)
- Lifter đang **IDLE**

### 5.3 Cargo Simulation (Giả lập hàng trên Lifter)

Lifter Service theo dõi trạng thái hàng hóa qua `LocationState`:
- Khi Lifter nâng/hạ **có hàng** (`status=2, is_occupied=true`):
  - Node đích → `status=2, is_occupied=true`
  - Node nguồn → `status=0, is_occupied=false`

---

## 6. Orchestrator Pipeline — 5 Phase Chi Tiết

Xử lý tại [tryAllocateAndExecute()](file:///d:/Projects/banana-system/traffic_control_banana/internal/orchestrator/orchestrator.go#L423-L607):

```
┌─────────────────────────────────────────────────────────────────┐
│ PHASE 1: PRE-ALLOCATION NODE RESOLUTION                         │
│                                                                  │
│ Resolve FromNode & ToNode theo rule:                             │
│ ├─ TARGET_LOCATION: Cache job → DB depend → lastTargetNode       │
│ └─ DYNAMIC_DEVICE_NODE: Để Phase 4 (cần biết device trước)      │
│                                                                  │
│ resolveStorageDestinationIfNeeded() nếu UNLOAD + zone=STORAGE   │
├─────────────────────────────────────────────────────────────────┤
│ PHASE 2: DEPENDENCY CHECK                                        │
│                                                                  │
│ isDependencySatisfied():                                         │
│ ├─ dep ≤ 0 → Chạy ngay                                          │
│ ├─ dep < sub → INTRA-JOB: check cùng jobID                      │
│ └─ dep ≥ sub → CROSS-JOB: check job liền trước (by CreatedAt)   │
├─────────────────────────────────────────────────────────────────┤
│ PHASE 3: DEVICE MATCHMAKING                                      │
│                                                                  │
│ findAvailableDevice():                                           │
│ 1. Reuse device đã gán cho Job (sticky allocation)               │
│ 2. Ưu tiên device chỉ định (payload.DeviceID)                   │
│ 3. Matchmaking tự động:                                          │
│    ├─ SHUTTLE: atNode → nearest → anyByFlag → fallback           │
│    ├─ LIFTER: theo QR mapping + tower permission                 │
│    ├─ AMR: bất kỳ IDLE trong warehouse                          │
│    └─ CONVEYOR: bất kỳ IDLE trong warehouse                     │
├─────────────────────────────────────────────────────────────────┤
│ PHASE 4: POST-ALLOCATION LATE BINDING                            │
│                                                                  │
│ Chỉ cho DYNAMIC_DEVICE_NODE:                                     │
│ ├─ FromNode = Device current position (GetShuttleCurrentNode)    │
│ └─ ToNode = Parking node (vị trí gốc trong Job) hoặc current    │
├─────────────────────────────────────────────────────────────────┤
│ PHASE 5: PERSIST STATE & ASYNC EXECUTE                           │
│                                                                  │
│ ├─ markTaskDispatched() → tránh dispatch 2 lần                  │
│ ├─ Lưu allocation map, parking node                              │
│ ├─ UpdateTaskNodes() trong DB                                    │
│ ├─ rememberTargetNode() → cache cho task sau                     │
│ ├─ publishJobUpdated(RUNNING)                                    │
│ └─ go executeTask() → chạy bất đồng bộ                          │
│     └─ defer TriggerAllocation() → kích hoạt vòng lặp tiếp      │
└─────────────────────────────────────────────────────────────────┘
```

---

## 7. MapState — Bản đồ In-Memory với Immutable Snapshot

### 7.1 Kiến trúc dữ liệu

```mermaid
graph TB
    subgraph "Redis (Source of Truth)"
        R1["map_nodes:{warehouseID}<br/>Hash: nodeID → NodeData JSON"]
        R2["map_locations_status:{warehouseID}<br/>Hash: nodeID → LocationStatus JSON"]
        R3["map_locations_meta:{warehouseID}<br/>Hash: nodeID → LocationMeta JSON"]
        R4["pathfinding:robot_path:{wh}:{code}<br/>String: [nodeID1, nodeID2, ...]"]
        R5["device_pose:{wh}:{code}<br/>String: DevicePoseCache JSON"]
        R6["map_direction_groups_master<br/>Hash: dgID → DirectionGroup JSON"]
    end

    subgraph "MapStateService (RAM)"
        M1["mapNodes<br/>map[warehouseID]map[nodeID]*NodeData"]
        M2["locationStatus<br/>map[warehouseID]map[nodeID]*LocationStatus"]
        M3["lockedNodes<br/>map[warehouseID]map[nodeID]robotCode"]
        M4["parkedNodes<br/>map[warehouseID]map[nodeID]robotCode"]
        M5["robotPkgStatus<br/>map[warehouseID]map[robotCode]int"]
        SNAP["MapSnapshot (Immutable)<br/>Versioned, COW"]
    end

    R1 -->|"Init()"| M1
    R2 -->|"Init()"| M2
    R4 -->|"LoadLockedNodes()"| M3
    R5 -->|"LoadDevicePoses()"| M4
    
    M1 --> SNAP
    M2 --> SNAP
    M3 --> SNAP
    M4 --> SNAP
    M5 --> SNAP
```

### 7.2 Snapshot Versioning

- Mỗi khi có thay đổi (Kafka event, telemetry, lock/unlock) → **TriggerSnapshotRebuild()**
- Worker debounced (50ms) tạo **snapshot immutable mới** với version tăng dần
- A* lấy snapshot tại thời điểm bắt đầu và **không bị ảnh hưởng bởi thay đổi giữa chừng**
- Cơ chế **COW (Copy-On-Write)**: snapshot cũ vẫn tồn tại cho đến khi A* xong

### 7.3 Cập nhật Realtime

| Nguồn | Channel | Dữ liệu cập nhật |
|-------|---------|-------------------|
| Kafka Consumer | `outbox.event.location.*` | LocationStatus (is_occupied, status) |
| Redis PubSub | `robot_path_updates` | LockedNodes (SET_PATH, CLEAR_PATH, RELEASE_NODE) |
| Redis PubSub | `device_telemetry_updates` | ParkedNodes, RobotPositions, QRCode |
| Direct call | `UpdateRobotPackageStatus()` | RobotPackageStatus (mang hàng/không) |

---

## 8. Cơ chế An Toàn Va Chạm

### 8.1 Multi-layer Safety

```
┌─────────────────────────────────────────────┐
│ Layer 1: ORCHESTRATOR                        │
│ ├─ Per-device mutex (getDeviceMutex)         │
│ ├─ Task sequencing via depend_sub_order      │
│ ├─ Device sticky allocation per Job          │
│ └─ jobDispatchedTasks (tránh dispatch 2 lần) │
├─────────────────────────────────────────────┤
│ Layer 2: A* PATHFINDING                      │
│ ├─ HYBRID_WAIT strategy                      │
│ ├─ Node locking trong Redis + RAM snapshot   │
│ ├─ Soft block (cost=1.000001) cho locked     │
│ ├─ Hard block cho occupied (has cargo)       │
│ └─ Wait Node = blocked_node - 1 (buffer)     │
├─────────────────────────────────────────────┤
│ Layer 3: SHUTTLE SERVICE                     │
│ ├─ ContinuationPlan (đi → chờ → tiếp tục)   │
│ ├─ releaseTraversedNodes (nhả lock từng node) │
│ ├─ renewPathLockLease (gia hạn lock mỗi 20s) │
│ ├─ LIFTER_GATE locking                       │
│ └─ ErrPathBlocked → requeue (không fail)     │
├─────────────────────────────────────────────┤
│ Layer 4: LIFTER SERVICE                      │
│ ├─ waitForShuttleToClearNode() trước khi nâng │
│ ├─ unlockLifterGateNode() khi đến đích       │
│ └─ Auto-return to floor 1                    │
└─────────────────────────────────────────────┘
```

### 8.2 Node Lock Lifecycle

```
Shuttle bắt đầu task
    │
    ▼
A* FindPath() → persistRobotPath()
    │  SET pathfinding:robot_path:{wh}:{code} = [node1, node2, ..., nodeN]
    │  Publish robot_path_updates → SET_PATH
    │
    ▼
Shuttle di chuyển qua từng node
    │  completeMission(status=1, qrCode=nodeX)
    │  → releaseTraversedNodesByQRCode()
    │     Cắt [node1..nodeX-1] khỏi Redis path
    │     Publish RELEASE_NODE cho từng node đã qua
    │
    ▼
Shuttle đến đích cuối
    │  completeMission(status=2, qrCode=target)
    │
    ▼
HandleTask() return → defer cleanup
    │  DEL pathfinding:robot_path:{wh}:{code}
    │  Publish robot_path_updates → CLEAR_PATH
    │
    ▼
Tất cả node được giải phóng ✓
```

---

## 9. Dependency & Parallel Dispatch

### 9.1 Intra-Job Dependency

```
Job A:
  Task sub=1, dep=0  → Chạy ngay
  Task sub=2, dep=1  → Chờ sub=1 của Job A hoàn thành
  Task sub=3, dep=1  → Cũng chờ sub=1 → CHẠY SONG SONG với sub=2!
  Task sub=4, dep=2  → Chờ sub=2 của Job A
```

### 9.2 Cross-Job Dependency

```
Job A (CreatedAt: T1):
  Task sub=5, dep=0  → Chạy ngay (Lifter nâng tầng 3)

Job B (CreatedAt: T2, T2 > T1):
  Task sub=1, dep=5  → dep ≥ sub → CROSS-JOB!
                        → Chờ sub=5 của Job A (job liền trước theo CreatedAt)
```

> [!NOTE]
> `getPreviousJobID()` tìm Job liền trước dựa trên `CreatedAt`. Nếu Job trước đã hoàn thành và bị xóa khỏi memory → dependency tự động được coi là thỏa mãn.

---

## 10. Kafka Topics Map

| Topic | Producer | Consumer | Mô tả |
|-------|----------|----------|-------|
| `outbox.event.task.created` | WMS | TCS Orchestrator | Task mới cần xử lý |
| `task.tcs.updated` | TCS | WMS | Cập nhật trạng thái task (RUNNING/COMPLETED/FAILED) |
| `job.status.update` | TCS | WMS | Cập nhật trạng thái Job |
| `location.tcs.updated` | TCS | WMS | Cập nhật location (occupied/available) |
| `container.tcs.updated` | TCS | WMS | Cập nhật vị trí container |
| `device.tcs.updated` | TCS | WMS | Cập nhật trạng thái device (Lifter metadata) |
| `device.path.log` | TCS | WMS | Log pathfinding cho UI |
| `outbox.event.location.*` | WMS | TCS MapState | Đồng bộ location status vào RAM |
| `warehouse.map.node.updated` | WMS | TCS MapState | Cập nhật node data |
| `warehouse.map.reload` | WMS | TCS MapState | Reload toàn bộ bản đồ |

---

## 11. Trạng thái Shuttle

### Hardware Status (từ MQTT)

| Giá trị | Tên | Mô tả |
|---------|-----|-------|
| 0 | `ShuttleStatusManual` | Đang ở chế độ manual |
| 1 | `ShuttleStatusError` | Lỗi |
| 2 | `ShuttleStatusPicking` | Đang lấy hàng (nâng pallet) |
| 3 | `ShuttleStatusDropping` | Đang bỏ hàng (hạ pallet) |
| 4 | `ShuttleStatusLiftingWheel` | Nâng bánh (chuyển hướng) |
| 5 | `ShuttleStatusLoweringWheel` | Hạ bánh (chuyển hướng) |
| 6 | `ShuttleStatusSlowing` | Đang giảm tốc |
| 7 | `ShuttleStatusNormal` | Chạy bình thường |
| 8 | `ShuttleStatusWaiting` | Chờ lệnh → Map sang `IDLE` |

### DB Status (quản lý bởi TCS)

| Status | Điều kiện |
|--------|-----------|
| `IDLE` | `shuttleStatus=8` (Waiting) + Auto mode |
| `BUSY` | Đang chạy task (mặc định) |
| `ERROR` | `errorCode != "0"` hoặc `shuttleStatus=1` |
| `MANUAL` | `shuttleMode=1` |
| `OFFLINE` | Heartbeat timeout > 1800s |

---

## 12. Tổng kết & Điểm đáng chú ý

> [!CAUTION]
> **Rủi ro tiềm ẩn**:
> - In-memory state (`jobAllocations`, `jobCompletedTasks`, ...) **mất khi restart**. Có `bootstrapJobStateFromDB()` để khôi phục nhưng chỉ cover `COMPLETED` tasks.
> - `spamMission` gửi lệnh 10 lần → nếu robot xử lý nhanh, có thể nhận trùng lệnh.
> - Cross-job dependency dựa trên `CreatedAt` ordering → nếu 2 job có cùng timestamp, fallback so sánh alphabet JobID.

> [!TIP]
> **Điểm mạnh thiết kế**:
> - **Immutable Snapshot**: A* không bao giờ bị race condition dù Kafka cập nhật liên tục.
> - **HYBRID_WAIT**: Không đi vòng, luôn chọn đường tối ưu + chờ thông minh.
> - **Progressive Node Release**: Nhả lock từng node khi robot đi qua, không chờ đến cuối task.
> - **ContinuationPlan**: Tự động retry khi đường thông, không cần human intervention.
> - **Multi-layer Safety**: 4 tầng bảo vệ chống va chạm (Orchestrator → A* → Shuttle → Lifter).

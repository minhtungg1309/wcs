# Phân Tích Chi Tiết Hệ Thống Traffic Control (TCS)

> **Tài liệu phân tích kiến trúc, luồng xử lý, cơ chế đồng bộ, và rủi ro tiềm ẩn**
> Dựa trên source code tại `internal/`

---

## Mục lục

- [1. Tổng quan kiến trúc](#1-tổng-quan-kiến-trúc)
- [2. Orchestrator](#2-orchestrator)
- [3. MapState Service](#3-mapstate-service)
- [4. Pathfinding (A*)](#4-pathfinding-a)
- [5. Shuttle Control Service](#5-shuttle-control-service)
- [6. Lifter Control Service](#6-lifter-control-service)
- [7. AMR Control Service](#7-amr-control-service)
- [8. Conveyor Control Service](#8-conveyor-control-service)
- [9. Giao thức truyền thông liên dịch vụ](#9-giao-thức-truyền-thông-liên-dịch-vụ)
- [10. Concurrency & Thread Safety](#10-concurrency--thread-safety)
- [11. Recovery sau Restart](#11-recovery-sau-restart)
- [12. Lỗi & Rủi ro tiềm ẩn](#12-lỗi--rủi-ro-tiềm-ẩn)
- [13. Tổng kết Design Patterns](#13-tổng-kết-design-patterns)

---

## 1. Tổng quan kiến trúc

### 1.1 Sơ đồ luồng chính

```
WMS (Warehouse Management System)
  │
  ▼ Kafka: task messages
┌──────────────────────────────┐
│        ORCHESTRATOR          │  ← Bộ não trung tâm
│  (orchestrator.go ~1718 LOC) │
└──────┬───┬───┬───┬───────────┘
       │   │   │   │
       ▼   ▼   ▼   ▼
   ┌───┐ ┌───┐ ┌───┐ ┌────────┐
   │SHU│ │LIF│ │AMR│ │CONVEYOR│   ← 4 Control Services
   └─┬─┘ └─┬─┘ └─┬─┘ └───┬────┘
     │     │     │       │
     ▼     ▼     ▼       ▼
   MQTT   MQTT  MQTT    HTTP       ← Giao thức phần cứng
     │     │     │       │
     ▼     ▼     ▼       ▼
   Robot  Lifter  AMR  Conveyor    ← Thiết bị vật lý
```

### 1.2 Module chính

| Module | File | LOC | Vai trò |
|--------|------|-----|---------|
| Orchestrator | `internal/orchestrator/orchestrator.go` | ~1718 | Nhận task, phân bổ device, quản lý dependency, theo dõi trạng thái job |
| MapState | `internal/map_state/map_state.go` | ~1791 | Quản lý bản đồ kho trong RAM, snapshot immutable cho A* |
| MapState Kafka | `internal/map_state/kafka_consumer.go` | ~489 | Lắng nghe thay đổi bản đồ từ WMS qua Kafka |
| Pathfinding | `internal/pathfinding/astar.go` | ~464 | Thuật toán A* với hybrid hold |
| Shuttle Service | `internal/service/control/shuttle/service.go` | ~1777 | Điều khiển xe shuttle qua MQTT |
| Lifter Service | `internal/service/control/lifter/service.go` | ~821 | Điều khiển thang nâng qua MQTT/Hardware |
| AMR Service | `internal/service/control/amr/service.go` | ~264 | Điều khiển robot tự hành qua MQTT |
| Conveyor Service | `internal/service/control/conveyor/service.go` | ~51 | Điều khiển băng tải qua HTTP |

### 1.3 Tech Stack

- **Ngôn ngữ**: Go
- **Message Broker**: Apache Kafka (segmentio/kafka-go)
- **Cache/PubSub**: Redis
- **Database**: PostgreSQL (pgx)
- **IoT Protocol**: MQTT (Eclipse Paho)
- **Monitoring**: Prometheus metrics
- **Logging**: Uber Zap

---

## 2. Orchestrator

> **File**: `internal/orchestrator/orchestrator.go`
> **Vai trò**: Bộ não trung tâm — nhận task từ Kafka, phân bổ device, quản lý dependency giữa các task, theo dõi trạng thái job.

### 2.1 Cấu trúc dữ liệu chính

```go
type Orchestrator struct {
    // Kafka I/O
    kafkaReader     *kafka.Reader
    kafkaWriter     *kafka.Writer

    // 4 Control Services
    shuttleService  *shuttle.Service
    lifterService   *lifter.Service
    amrService      *amr.Service
    conveyorService *conveyor.Service

    // Repositories (DB access)
    deviceRepo      repo.IDeviceRepository
    taskRepo        repo.ITaskRepository
    nodeRepo        repo.INodeRepository

    // === In-memory state maps (mỗi map có mutex riêng) ===
    jobAllocations         map[string]map[string]*db.Device   // JobID → allocKey → Device
    jobParkingNodes        map[string]map[string]string        // JobID → DeviceID → NodeID (vị trí đỗ ban đầu)
    jobLastTargetNodes     map[string]map[string]string        // JobID → key → NodeID (node đích gần nhất)
    jobResolvedFromNodes   map[string]map[string]string        // JobID → ruleKey → NodeID
    jobResolvedToNodes     map[string]map[string]string        // JobID → ruleKey → NodeID
    failedJobs             map[string]string                   // JobID → reason
    jobCompletedTasks      map[string]map[string]bool          // JobID → TaskID → true
    jobCompletedSubOrders  map[string]map[int]bool             // JobID → SubOrder → true
    jobDispatchedTasks     map[string]map[string]bool          // JobID → TaskID → true

    // Event-driven queue
    pendingTasks   []models.TaskPayload
    triggerAlloc   chan struct{} // buffered channel (100)
}
```

### 2.2 Vòng đời xử lý Task

```
Start() ─────────────────────────────────────────────────────────
  │
  ├─ goroutine: allocationEngine()    ← Chờ signal triggerAlloc
  │    └─ processPendingTasks()
  │         └─ tryAllocateAndExecute()  ← Pipeline 5 pha
  │
  └─ main loop: Kafka consumer
       └─ ReadMessage → parse TaskPayload → append pendingTasks → TriggerAllocation()
```

### 2.3 Pipeline 5 pha: `tryAllocateAndExecute()`

Đây là **core logic** của toàn bộ hệ thống:

#### Pha 1: Pre-allocation Node Resolution

Resolve `FromNodeID` và `ToNodeID` nếu chưa có, dựa trên rule:

| Rule | Hành vi |
|------|---------|
| `TARGET_LOCATION` | Tìm vị trí lưu kho trống (ưu tiên cùng ProductID, rồi cùng SubZone) |
| `DYNAMIC_DEVICE_NODE` | Dùng vị trí hiện tại của device (resolve ở Pha 4 nếu chưa có cache) |

Cross-linking quan trọng:
```go
// Khi resolve ToNode cho task A, tự động set nó làm FromNode cho task B cùng rule
o.jobResolvedFromNodes[jobID][ruleKey] = nodeID
```

#### Pha 2: Dependency Check

```go
func (o *Orchestrator) isDependencySatisfied(payload, multiJobMode) (bool, string)
```

- `depend_sub_order <= 0` → không phụ thuộc → chạy ngay
- `depend_sub_order > 0` → chờ sub_order đó hoàn thành
- `depend_sub_order >= sub_order` → cross-job dependency (bỏ qua trong single-job)

**Parallel dispatch**: Nhiều task cùng depend vào 1 sub_order sẽ chạy đồng thời.

#### Pha 3: Device Matchmaking

```go
func (o *Orchestrator) findAvailableDevice(ctx, payload, purpose, allocKey) *db.Device
```

Thứ tự ưu tiên:

1. **Sticky reuse** — tái sử dụng device đã cấp cho job (tra cứu `allocKey = DeviceType:Purpose:Floor`)
2. **Fallback sticky** — cùng DeviceType + Purpose, khác floor (hỗ trợ multi-floor)
3. **Explicitly designated** — task chỉ định `DeviceID` cụ thể
4. **Auto matchmaking** — `matchmakingInternal()`:
   - **SHUTTLE**: shuttle tại FromNode → shuttle gần nhất cùng tầng (Manhattan) → bất kỳ shuttle rảnh
   - **LIFTER**: match theo QR code cố định hoặc TowerFloor permission
   - **AMR/CONVEYOR**: claim bất kỳ device rảnh

#### Pha 4: Post-allocation Late Binding

Sau khi có device, resolve `DYNAMIC_DEVICE_NODE`:
```go
deviceNode := o.shuttleService.GetShuttleCurrentNode(ctx, device)
if payload.FromNodeID == "" {
    payload.FromNodeID = deviceNode
}
```

#### Pha 5: Persist & Async Execute

```go
o.markTaskDispatched(payload.JobID, payload.ID)
// Lưu allocation, parking node
// Persist resolved nodes vào DB
// Publish RUNNING status

go func(dev *db.Device, p models.TaskPayload) {
    defer o.TriggerAllocation()
    o.executeTask(ctx, dev, p)
}(device, *payload)
```

### 2.4 Xử lý kết quả Task

#### Success (`handleTaskSuccess`)

1. Cập nhật Location status:
   - `UNLOAD` → mark location OCCUPIED (status=2)
   - `LOAD` → mark location AVAILABLE (status=0)
2. Trigger lifter auto-return (nếu shuttle vừa MOVE xong)
3. Cập nhật `jobCompletedTasks`, `jobCompletedSubOrders`
4. Nếu tất cả task hoàn thành → publish Job COMPLETED, release all devices

#### Failure (`handleTaskFailure`)

1. Publish Job FAILED
2. Mark job trong `failedJobs` map
3. Release reserved locations (nếu task là UNLOAD/MOVE)
4. Release device, clear tracking maps

#### Path Blocked (đặc biệt cho Shuttle)

```go
if errors.Is(err, shuttle.ErrPathBlocked) {
    // Re-enqueue task thay vì FAILED
    o.pendingTasks = append(o.pendingTasks, payload)
    o.TriggerAllocation()
}
```

### 2.5 Health Checker

```go
func (o *Orchestrator) StartHealthChecker(ctx context.Context)
```

- Chạy mỗi 2 giây
- Gọi `shuttleService.MarkOffline()` với timeout 300s
- Mark device OFFLINE nếu `last_seen_at` > 5 phút
- **Bỏ qua** LIFTER và CONVEYOR (thiết bị có dây/giả lập)

---

## 3. MapState Service

> **File**: `internal/map_state/map_state.go` (~1791 LOC) + `kafka_consumer.go` (~489 LOC)
> **Vai trò**: Quản lý bản đồ kho trong RAM, cung cấp snapshot immutable cho A*.

### 3.1 Kiến trúc Snapshot Immutable

Đây là **design pattern quan trọng nhất** — tách biệt:

- **Mutable state** — cập nhật real-time từ Kafka/PubSub, bảo vệ bởi mutex riêng
- **Immutable snapshot** — tạo bằng `buildSnapshot()`, lưu qua `sync.Map`

```go
// A* gọi hàm này 1 lần, rồi tính toán trên snapshot đó.
// Kafka cập nhật tạo snapshot mới → không ảnh hưởng A* cũ.
func (s *MapStateService) GetSnapshot(warehouseID string) *MapSnapshot {
    val, ok := s.snapshots.Load(warehouseID)
    if !ok { return nil }
    return val.(*MapSnapshot)
}
```

### 3.2 Cấu trúc MapSnapshot

```go
type MapSnapshot struct {
    Version         uint64
    CreatedAt       time.Time
    Nodes           map[string]*NodeData        // NodeID → static data (X, Y, Z, QR, Floor)
    CoordIndex      map[string]string           // "x:y:z" → NodeID
    LocationStatus  map[string]*LocationStatus  // NodeID → {IsOccupied, Status}
    NodeToSubZone   map[string]string           // NodeID → SubZoneID
    SubZoneToNodes  map[string][]string         // SubZoneID → []NodeID
    DirectionGroups map[string]*DirectionGroup  // GroupID → movement rules
    AdjacencyMap    map[string][]string         // NodeID → []NeighborNodeID (pre-computed)
    LockedNodes     map[string]string           // NodeID → RobotCode (đang di chuyển qua)
    LockedZones     map[string]string           // SubZoneID → RobotCode
    ParkedNodes     map[string]string           // NodeID → RobotCode (đang đỗ yên)
    QRIndex         map[string]string           // QRCode → NodeID
}
```

### 3.3 Snapshot Worker với Debounce

```go
// Đợi 50ms sau event cuối trước khi build snapshot
// 100 events cùng lúc → chỉ build 1 snapshot
go func() {
    timer := time.NewTimer(time.Hour)
    timer.Stop()
    pending := false
    for {
        select {
        case <-ch:
            if !pending {
                timer.Reset(50 * time.Millisecond)
                pending = true
            }
        case <-timer.C:
            s.buildSnapshot(warehouseID)
            s.NotifyChange()
            pending = false
        }
    }
}()
```

### 3.4 Quy trình `buildSnapshot()`

1. Copy `Nodes`, `CoordIndex`, `QRIndex`, `LocationStatus`, `LocationMeta`, `DirectionGroups` (pointer copy)
2. Copy `LockedNodes`, `ParkedNodes`
3. Tính `NodeToSubZone` và `SubZoneToNodes` từ LocationMeta
4. Tính `LockedZones` — nếu 2+ robot cùng sub-zone → mark "MULTI"
5. **Pre-compute AdjacencyMap** — tính sẵn hàng xóm cho tất cả nodes
6. Update Prometheus metrics
7. Atomic replace: `snapshots.Store(warehouseID, snap)`

### 3.5 Dual-channel Update: Kafka + Redis Pub/Sub

| Kênh | Latency | Topics/Channels |
|------|---------|-----------------|
| **Kafka** | ~200ms | `outbox.event.location.created/updated/deleted`, `warehouse.map.node.updated`, `warehouse.map.reload` |
| **Redis PubSub** | < 10ms | `map_location_updates`, `robot_path_updates`, `device_telemetry_updates`, `device_pose_updates`, `warehouse_map_update:*`, `device_permission_updates` |

Kafka xử lý nested Debezium Outbox format (payload lồng trong wrapper).

### 3.6 Robot Position Tracking

Hai cơ chế song song:

1. **`UpdateRobotPositionByQRCode`** — Nhận QR code từ telemetry → resolve NodeID bằng `qrIndex`. Có **5-second grace period** nếu QR không thuộc node nào (robot đang giữa đường).
2. **`UpdateRobotPositionByNodeID`** — Nhận trực tiếp NodeID từ WMS sync.

### 3.7 Locked Path Management

```go
// Shuttle Service gọi khi bắt đầu di chuyển
UpdateLockedPath(warehouseID, robotCode, path []string)

// Nhả từng node đã đi qua (progressive release)
ReleaseNodeFromPath(warehouseID, robotCode, nodeID)

// Giải phóng toàn bộ khi mission kết thúc
ClearLockedPath(warehouseID, robotCode)
```

### 3.8 Prometheus Metrics

| Metric | Mô tả |
|--------|--------|
| `map_ram_nodes_total` | Tổng số nodes trong RAM per warehouse |
| `map_ram_status_total` | Tổng số location statuses per warehouse |
| `map_ram_direction_groups_total` | Tổng số direction groups |
| `map_ram_snapshot_version` | Version hiện tại của snapshot per warehouse |

---

## 4. Pathfinding (A*)

> **File**: `internal/pathfinding/astar.go` (~464 LOC)
> **Vai trò**: Tìm đường ngắn nhất cho robot, xử lý va chạm và chờ đợi an toàn.

### 4.1 Thuật toán

- **A*** với **Manhattan Distance** heuristic
- Priority Queue (min-heap) cho open set
- Nhận snapshot immutable từ MapState → không race condition

### 4.2 Input/Output

```go
func (pf *PathfinderService) FindPath(
    warehouseID string,
    startNodeID string,
    endNodeID   string,
    robotCode   string,
    pkgStatus   string,       // mang hàng hay không
    allowedFloorIDs []string, // tầng được phép di chuyển
) *PathResult
```

```go
type PathResult struct {
    Path                 []PathNode
    TotalCost            float64
    NodesExplored        int
    Duration             time.Duration
    SnapshotVersion      uint64
    IsHybridHold         bool    // đang chờ tại safe node
    ContinuationRequired bool    // cần gọi lại FindPath sau
    WaitNodeID           string  // node đang chờ
    BlockedByNodeID      string
    BlockedByZoneID      string
    BlockedByRobotCode   string
}
```

### 4.3 Chiến lược HYBRID_WAIT (3 bước)

```
Bước 1: Strict Search ─────────────────────────────────────────
  │  runSearch(strict=true, trackWait=true)
  │  → Coi locked nodes là impassable
  │  → Đồng thời ghi nhận best wait candidate
  │
  ├─ Tìm được full path → Trả về trực tiếp ✓
  │
  └─ Path bị chặn ─────────────────────────────────────────────
       │
       ├─ Có wait candidate → Trả partial path đến wait node
       │   Set: ContinuationRequired = true, IsHybridHold = true
       │   Robot di chuyển → đợi → request continuation
       │
       └─ Không có wait candidate → Fail (no path found)
```

**Quan trọng**: Hệ thống **NEVER DETOURS** — không bao giờ đi vòng sang tầng khác hay đường xa.

### 4.4 Xử lý Obstacles

| Obstacle | Strict Mode | Non-strict Mode |
|----------|-------------|-----------------|
| Locked Node (robot khác) | Skip hoàn toàn, ghi wait candidate | Cho đi qua nhưng phạt +10,000 cost |
| Locked Zone (sub-zone bị lock) | Block toàn bộ nodes trong zone | Block toàn bộ nodes trong zone |
| Parked Node (robot đỗ) | Skip | Cho đi qua với penalty |
| Lifter Gate (cửa hầm) | Skip nếu locked | Skip nếu locked |

### 4.5 Persist Path

```go
func (pf *PathfinderService) persistRobotPath(warehouseID, robotCode string, path []PathNode)
```

Lưu path vào Redis key `pathfinding:robot_path:{warehouseID}:{robotCode}` để:
- Visualization trên UI
- Lock management cho collision avoidance
- Recovery sau restart

---

## 5. Shuttle Control Service

> **File**: `internal/service/control/shuttle/service.go` (~1777 LOC)
> **Vai trò**: Điều khiển xe shuttle qua MQTT, chuyển path thành command, theo dõi mission.

### 5.1 MQTT Topics

| Topic | Hướng | Mô tả |
|-------|-------|--------|
| `shuttle/handle/{code}` | Publish | Gửi command payload cho robot |
| `shuttle/completeMission/+` | Subscribe | Nhận kết quả mission hoàn thành |
| `shuttle/information/{code}` | Subscribe | Nhận status update (QR, battery, error) |
| `shuttle/run/{code}` | Publish | Control: stop(0), pause(1), resume(2) |

### 5.2 Command Payload Format

```json
{
  "id": "task-123-1714000000000",
  "totalStep": 5,
  "step1": "A001>1:0",
  "step2": "A002>2:0",
  "step3": "B002>1:0",
  "step4": "B003>1:0",
  "step5": "B004>1:1"
}
```

Format mỗi step: `{QRCode}>{Direction}:{Action}`

| Direction | Value | Action | Value |
|-----------|-------|--------|-------|
| Forward | 1 | None | 0 |
| Right | 2 | Pick | 1 |
| Backward | 3 | Drop | 2 |
| Left | 4 | StopFinal | 3 |

### 5.3 Mission Lifecycle

```
resolveMissionCommand()
  │
  ├─ extractPreplannedCommand() → bypass A* nếu Orchestrator gửi sẵn
  │
  └─ FindPath() → buildCommandFromPath()
       │
       ├─ Full path → gửi command trực tiếp
       │
       └─ Partial path (HYBRID_WAIT) → gửi partial + set ContinuationPlan
            │
            └─ completeMission handler → continueMission() → FindPath() lại
```

### 5.4 Mission Tracking

```go
type Mission struct {
    ShuttleCode  string
    WarehouseID  string
    Payload      CommandPayload
    CommandID    string
    TaskID       string
    JobID        string
    ContainerID  string
    StartTime    time.Time
    StopChan     chan struct{}       // Signal dừng spam/renew
    DoneChan     chan MissionResult  // Buffer 1, signal hoàn thành
    TargetQRCode string
    Continuation *ContinuationPlan
}
```

Goroutines đi kèm mỗi mission:
- **`spamMission`** — gửi MQTT command 10 lần, mỗi 500ms (đảm bảo robot nhận)
- **`renewPathLockLease`** — gia hạn TTL Redis path lock mỗi 20s

### 5.5 Throttle DB Updates

```go
newStateKey := fmt.Sprintf("%s|%s|%s", status, payload.QRCode, payload.ErrorCode)
// Chỉ update DB khi:
// (a) Trạng thái thay đổi, HOẶC
// (b) Đã quá 30 giây (heartbeat)
if newStateKey == prevStateKey && time.Since(lastUpdate) < 30*time.Second {
    return // skip DB update
}
```

### 5.6 Progressive Node Release

Khi robot báo `completeMission` tại một QR code:

```go
func (s *Service) releaseTraversedNodesByQRCode(ctx, warehouseID, robotCode, reachedNodeID)
```

1. Đọc path lock từ Redis
2. Tìm vị trí robot hiện tại trong path
3. Nhả lock tất cả nodes **phía sau** robot (đã đi qua)
4. Giữ lock nodes **phía trước** (chưa đi)
5. Publish `RELEASE_NODE` cho mỗi node nhả

### 5.7 Lifter Gate Safety

```go
func (s *Service) checkAndLockLifterGateIfNeeded(ctx, warehouseID, targetNodeID) bool
```

- Nếu `targetNodeID` thuộc zone LIFTER:
  - Lifter **ĐANG Ở** node → unlock gate, cho shuttle tiến vào
  - Lifter **KHÔNG Ở** → lock gate (`LIFTER_GATE:{nodeID}`), shuttle dùng HYBRID_WAIT đợi

### 5.8 Dual-publish Pattern

Mọi task status update đều publish 2 kênh:
- **Redis PubSub** (`task_status_updates`) — Fast Path cho UI (< 20ms)
- **Kafka** (`task.tcs.updated`) — Durable delivery cho backend

### 5.9 Recovery sau Restart

```go
func (s *Service) recoverStaleMissionsOnStartup()
```

1. Scan Redis `mission:shuttle:*`
2. Gửi STOP cho robot (an toàn vật lý)
3. Clear path locks
4. Xóa checkpoint

---

## 6. Lifter Control Service

> **File**: `internal/service/control/lifter/service.go` (~821 LOC)
> **Vai trò**: Điều khiển thang nâng giữa các tầng, quản lý cổng hầm.

### 6.1 Mapping QR Code cố định

```go
var lifterBaseQR = map[string]string{
    "LIFTER-01": "A01",
    "LIFTER-02": "A02",
    // ... 6 lifter
}
```

QR code tầng X = `{tầng}{base}` (ví dụ: tầng 2, base A01 → `2A01`)

### 6.2 HandleTask Flow

```
HandleTask()
  │
  ├─ resolveTargetLevel()  ← Từ TargetFloor hoặc WarehouseFloorID
  │
  ├─ waitForShuttleToClearNode()  ← Đợi tối đa 5 phút
  │   Kiểm tra ParkedNodes + LockedNodes cho shuttle
  │
  ├─ hardwareClient.SendLiftToFloor(ip, targetLevel)
  │
  ├─ Cập nhật metadata (QR, node_id, floor)
  │
  ├─ unlockLifterGateNode()  ← Mở cổng hầm
  │
  ├─ Publish telemetry (Redis PubSub)
  │
  └─ Signal DoneChan → COMPLETED
```

### 6.3 Auto-Return to Ground

```go
func (s *Service) TryAutoReturnToGroundIfNodeReleased(ctx, warehouseID, releasedNodeID)
```

Trigger: khi shuttle rời khỏi node lifter (tầng > 1):
1. Tìm lifter đang ở cùng QR code
2. Gửi lệnh về tầng 1 (`floor_number=1`)
3. Update DB + Kafka + Redis telemetry

### 6.4 Lifter Gate Lock/Unlock

```go
// Lock: Chặn shuttle tiến vào khi lifter chưa ở đúng vị trí
lockLifterGateNode(ctx, warehouseID, targetNodeID)
// Redis key: pathfinding:robot_path:{wh}:LIFTER_GATE:{nodeID}
// TTL: 2 giờ

// Unlock: Mở cho shuttle khi lifter đã sẵn sàng
unlockLifterGateNode(ctx, warehouseID, targetNodeID)
```

### 6.5 `EnsureLifterGateReady`

```go
func (s *Service) EnsureLifterGateReady(ctx, warehouseID, targetNodeID) bool
```

- Lifter ở **đúng** `targetNodeID` → unlock gate → return true
- Lifter ở cùng tower nhưng **sai node** → lock gate → return false
- Không tìm thấy lifter → lock gate → return false

### 6.6 Claiming Logic

```go
func (s *Service) ClaimAnyAvailableLifter(ctx, warehouseID, purpose, towerFloorID, nodeID)
```

Ưu tiên:
1. Match lifter theo QR code cố định (`lifterBaseQR`)
2. Kiểm tra TowerFloor permission (`mapState.GetDevicePermissions`)
3. Fallback: bất kỳ lifter IDLE có permission cho floor đó

---

## 7. AMR Control Service

> **File**: `internal/service/control/amr/service.go` (~264 LOC)
> **Vai trò**: Điều khiển robot tự hành (Autonomous Mobile Robot).

### 7.1 MQTT Topics

| Topic | Hướng | Mô tả |
|-------|-------|--------|
| `designatedNavigationTopic` | Publish | Gửi lệnh navigation |
| `robotSpeedTopic` | Subscribe | Nhận speed/stop status |
| `robotLocationTopic` | Subscribe | Nhận vị trí hiện tại |

**Lưu ý**: Topics hardcoded IP `10.14.80.251`.

### 7.2 HandleTask Flow

```go
func (s *Service) HandleTask(ctx, device, payload) error {
    // 1. Map node → robot point IDs (hiện tại hardcoded "PP12", "PP23")
    fromPoint, toPoint := MapNodeToRobotPointIDs(fromNodeCode, toNodeCode)

    // 2. Tạo AMRMission với DoneChan
    // 3. Publish navigation command qua MQTT
    // 4. Đợi DoneChan hoặc timeout 10 phút
}
```

### 7.3 Mission Completion

`robotLocationTopic` handler kiểm tra robot đến `TargetStation` → signal `DoneChan`.

### 7.4 Hạn chế

- **Hardcoded mapping**: Mọi node → "PP12"/"PP23"
- **Hardcoded IP**: Chỉ support 1 hệ thống AMR cụ thể
- **Không có pathfinding**: AMR tự navigate

---

## 8. Conveyor Control Service

> **File**: `internal/service/control/conveyor/service.go` (~51 LOC)
> **Vai trò**: Module đơn giản nhất — điều khiển băng tải qua HTTP.

```go
func (s *Service) HandleTask(ctx, device, payload) error {
    return s.hardwareClient.SendTransferCommand("127.0.0.1", payload.FromNodeID, payload.ToNodeID)
}
```

- Không có mission tracking
- Không có pathfinding
- IP hardcoded `127.0.0.1` (placeholder)

---

## 9. Giao thức truyền thông liên dịch vụ

### 9.1 Kafka Topics

| Topic | Producer | Consumer | Mô tả |
|-------|----------|----------|--------|
| `task.tcs.updated` | Orchestrator, Shuttle, Lifter | WMS | Trạng thái task (RUNNING/COMPLETED/FAILED) |
| `job.status.update` | Orchestrator | WMS | Trạng thái job |
| `location.tcs.updated` | Orchestrator | WMS | Trạng thái location (OCCUPIED/AVAILABLE) |
| `container.tcs.updated` | Orchestrator | WMS | Vị trí container |
| `device.tcs.updated` | Lifter | WMS | Trạng thái device |
| `device.path.log` | Shuttle | UI/Logger | Log pathfinding |
| `outbox.event.task_route.created` | Shuttle, Lifter | WMS | Task route records |
| `outbox.event.location.created/updated/deleted` | WMS | MapState | Thay đổi location |
| `warehouse.map.node.updated` | WMS | MapState | Thay đổi node |
| `warehouse.map.reload` | WMS | MapState | Full reload bản đồ |

### 9.2 Redis Pub/Sub Channels

| Channel | Publisher | Subscriber | Mô tả |
|---------|----------|------------|--------|
| `map_location_updates` | WMS | MapState | Fast-path location update (< 10ms) |
| `robot_path_updates` | Shuttle, Lifter | MapState | SET_PATH / CLEAR_PATH / RELEASE_NODE |
| `device_telemetry_updates` | Shuttle, Lifter | MapState | QR code positions |
| `device_pose_updates` | WMS | MapState | Device node positions |
| `device_permission_updates` | WMS | MapState | Floor permissions |
| `warehouse_map_update:{wh}` | WMS | MapState | Per-warehouse location changes |
| `task_status_updates` | Shuttle, Lifter, Orchestrator | UI | Fast-path task status |
| `location_status_updates:{wh}:{floor}` | MapState | UI | Per-floor location changes |
| `pathfinding_updates` | Shuttle | UI | Pathfinding logs |

### 9.3 Redis Keys

| Key Pattern | TTL | Mô tả |
|-------------|-----|--------|
| `pathfinding:robot_path:{wh}:{code}` | 1h (renew mỗi 20s) | Path lock của robot |
| `pathfinding:robot_path:{wh}:LIFTER_GATE:{node}` | 1-2h | Lifter gate lock |
| `mission:shuttle:{code}` | 30m | Mission checkpoint cho recovery |
| `device_pose:{wh}:{code}` | 20s | Vị trí robot cache |
| `device_perms:{code}` | — | Floor permissions |
| `map_nodes:{wh}` | — | Node data (Redis hash) |
| `map_locations_status:{wh}` | — | Location status (Redis hash) |

---

## 10. Concurrency & Thread Safety

### 10.1 Orchestrator Mutexes

| Mutex | Type | Bảo vệ |
|-------|------|--------|
| `allocMu` | RWMutex | `jobAllocations` |
| `parkingMu` | RWMutex | `jobParkingNodes` |
| `targetNodeMu` | RWMutex | `jobLastTargetNodes` |
| `resolvedNodesMu` | RWMutex | `jobResolvedFromNodes`, `jobResolvedToNodes` |
| `failedJobsMu` | RWMutex | `failedJobs` |
| `jobCompletedTasksMu` | RWMutex | `jobCompletedTasks`, `jobCompletedSubOrders` |
| `jobDispatchedTasksMu` | RWMutex | `jobDispatchedTasks` |
| `pendingTasksMu` | Mutex | `pendingTasks` |

### 10.2 MapState Mutexes

| Mutex | Type | Bảo vệ |
|-------|------|--------|
| `muNodes` | RWMutex | `mapNodes`, `devicePermissions` |
| `muCoord` | RWMutex | `coordIndex` |
| `muQR` | RWMutex | `qrIndex` |
| `muStatus` | RWMutex | `locationStatus` |
| `muLockedNodes` | RWMutex | `lockedNodes` |
| `muParkedNodes` | RWMutex | `parkedNodes`, `robotPositions` |
| `muDG` | RWMutex | `directionGroups` |
| `muLocationMeta` | RWMutex | `locationMeta` |

### 10.3 Shuttle Service Mutexes

| Mutex | Type | Bảo vệ |
|-------|------|--------|
| `missionsMu` | Mutex | `missions` map |
| `execMu` | Per-device Mutex | Sequential task execution per shuttle |
| `lastDeviceStateMu` | RWMutex | `lastDeviceState`, `lastUpdateAt` |
| `deviceWarehouseMu` | RWMutex | `deviceWarehouse` |
| `telemetryMu` | Mutex | `telemetryLastSent` |

### 10.4 Concurrency Design Principles

1. **Fine-grained locking**: Mỗi map có mutex riêng, tránh contention
2. **RWMutex**: Đọc nhiều ghi ít → dùng `RLock` cho read path
3. **Per-device mutex** (Shuttle): Đảm bảo 1 shuttle chỉ chạy 1 task tại 1 thời điểm
4. **Snapshot pattern** (MapState): A* đọc snapshot immutable, không cần lock
5. **Debounced rebuild**: Tránh build snapshot quá nhiều khi burst events

---

## 11. Recovery sau Restart

### 11.1 Orchestrator Recovery

```go
func (o *Orchestrator) bootstrapJobStateFromDB(ctx, jobID)
```

- Query DB lấy tất cả task COMPLETED của job
- Rebuild `jobCompletedTasks`, `jobCompletedSubOrders`
- Mark completed tasks là dispatched (tránh re-dispatch)

**Hạn chế**: Chỉ recover completed state. Các task đang RUNNING sẽ bị mất tracking → cần manual intervention.

### 11.2 MapState Recovery

| Nguồn | Hàm | Mô tả |
|-------|------|--------|
| Redis Hash | `LoadMapFromRedis()` | Nạp nodes, statuses |
| Redis Keys | `LoadLockedNodesFromRedis()` | Khôi phục locked paths |
| Redis Keys | `LoadDevicePosesFromRedis()` | Khôi phục vị trí robots |
| Redis Hash | `LoadDirectionGroupsFromRedis()` | Nạp direction groups |

### 11.3 Shuttle Mission Recovery

```go
func (s *Service) recoverStaleMissionsOnStartup()
```

1. Scan `mission:shuttle:*` từ Redis
2. Gửi STOP cho tất cả robot (an toàn vật lý)
3. Clear path locks từ Redis
4. Xóa mission checkpoints

### 11.4 Recovery Flow Tổng quát

```
TCS Restart
  │
  ├─ MapState.Init()
  │   ├─ LoadDirectionGroupsFromRedis()
  │   ├─ LoadMapFromRedis() per warehouse
  │   ├─ LoadLockedNodesFromRedis()
  │   ├─ LoadDevicePosesFromRedis()
  │   └─ buildSnapshot() per warehouse
  │
  ├─ ShuttleService.recoverStaleMissionsOnStartup()
  │   └─ STOP all stale missions + clear locks
  │
  ├─ MapState.StartPubSubListener()  ← Resume real-time updates
  │
  ├─ MapStateKafkaConsumer.Start()   ← Resume Kafka updates
  │
  └─ Orchestrator.Start()
      ├─ bootstrapJobStateFromDB() per job
      └─ Resume Kafka task consumption
```

---

## 12. Lỗi & Rủi ro tiềm ẩn

### 12.1 🔴 Nghiêm trọng cao

#### Bug #1: Task kẹt vĩnh viễn khi `ErrPathBlocked`

**Vị trí**: `orchestrator.go:538-611`

Task được `markTaskDispatched` (dòng 539) **trước khi** thực thi. Khi path blocked, task bị re-enqueue nhưng `isTaskDispatched` trả true → skip vĩnh viễn.

```
markTaskDispatched → executeTask → ErrPathBlocked → re-enqueue
→ processPendingTasks → isTaskDispatched = true → SKIP → task kẹt
```

**Hậu quả**: Device vẫn BUSY, job không bao giờ hoàn thành.

#### Bug #2: `handleTaskFailure` chỉ release 1 device type

**Vị trí**: `orchestrator.go:652`

```go
o.releaseDevice(ctx, payload.JobID, payload.DeviceType)
```

Nếu job có SHUTTLE + LIFTER running song song, SHUTTLE fail → chỉ release SHUTTLE. LIFTER vẫn BUSY vĩnh viễn.

#### Bug #3: Job COMPLETED published nhiều lần

**Vị trí**: `orchestrator.go:698-744`

Khi 2+ task cùng job hoàn thành đồng thời, cả hai goroutine đều thấy `completedCount >= total` → publish COMPLETED 2 lần, gọi `releaseAllDevicesForJob` 2 lần.

#### Bug #4: Circular HYBRID_WAIT deadlock

Robot A đợi Robot B, Robot B đợi Robot A → cả hai timeout sau 10 phút. Không có deadlock detection.

#### Bug #5: Memory leak — in-memory maps không cleanup

9 maps trong Orchestrator tích lũy entries cho mỗi job, không có TTL hay periodic cleanup. Chạy weeks → OOM.

### 12.2 🟠 Nghiêm trọng trung bình

#### Bug #6: Snapshot pointer copy — immutability fragile

**Vị trí**: `map_state.go:948-955`

Copy `*NodeData` pointer (không deep copy struct). Hiện tại an toàn vì `UpdateNodeInRAM` thay thế pointer. Nhưng nếu tương lai mutate field trực tiếp → snapshot cũ bị ảnh hưởng → A* race condition.

#### Bug #7: Redis Pub/Sub fire-and-forget → stale locks

Nếu `RELEASE_NODE` event bị mất (Redis connection drop) → node bị lock vĩnh viễn trong RAM.

#### Bug #8: Device pose TTL 20s quá ngắn

**Vị trí**: `map_state.go:789`

Robot IDLE không gửi telemetry → pose key expire → TCS restart → mất vị trí robot → A* route robot khác vào cùng node → va chạm.

#### Bug #9: Kafka write errors bị nuốt

**Vị trí**: `orchestrator.go:784`

```go
_ = o.kafkaWriter.WriteMessages(...)
```

Kafka down → task COMPLETED không publish → WMS mất sync inventory.

#### Bug #10: `unknownQRGrace` 5s → false release

Robot chậm (tắc, pin yếu) mất > 5s giữa 2 nodes → hệ thống xóa robot khỏi node cũ → node thành "trống" → robot khác route vào → va chạm.

#### Bug #11: Sub_order completion race condition

**Vị trí**: `orchestrator.go:711-718`

2 task cùng sub_order hoàn thành đồng thời → cả hai query DB → cả hai thấy `incomplete > 0` (chưa update DB) → sub_order không bao giờ mark completed → downstream tasks kẹt.

### 12.3 🟡 Nghiêm trọng thấp

| # | Vấn đề | Vị trí |
|---|--------|--------|
| 12 | `spamMission` gửi 10 lần → robot có thể restart mission | `shuttle/service.go:1648` |
| 13 | Recovery gửi STOP → dừng robot đang chạy hợp lệ | `shuttle/service.go:1625` |
| 14 | `GetNodeByCoord` hardcode 6 tầng | `map_state.go:181` |
| 15 | `IsLocationPassable` comment mâu thuẫn code | `map_state.go:196-216` |
| 16 | `lifterBaseQR` hardcode 6 lifter | `lifter/service.go` |
| 17 | AMR toàn bộ hardcoded (IP, point IDs) | `amr/service.go` |
| 18 | Raw SQL queries bypass repository pattern | Nhiều file |
| 19 | `context.Background()` trong async callbacks → goroutine leak | `orchestrator.go:231` |
| 20 | `CompactRobotLockedPath` xóa quá mạnh → va chạm tiềm ẩn | `map_state.go:932` |

---

## 13. Tổng kết Design Patterns

| Pattern | Module | Mô tả |
|---------|--------|--------|
| **Immutable Snapshot** | MapState | A* chạy trên bản sao cố định, Kafka/PubSub update bản mới → zero race condition |
| **Debounced Rebuild** | MapState | 50ms debounce tránh rebuild snapshot quá nhiều |
| **Dual-channel Update** | MapState, Shuttle, Lifter | Redis PubSub (< 10ms) + Kafka (~200ms) song song |
| **Progressive Node Release** | Shuttle | Nhả lock từng node đã đi qua, không chờ hết mission |
| **HYBRID_WAIT** | Pathfinding + Shuttle | Partial path đến safe node → đợi → continuation |
| **Sticky Device Allocation** | Orchestrator | Tái sử dụng device đã cấp cho job xuyên suốt multi-task |
| **Throttled DB Updates** | Shuttle | Chỉ write DB khi state thay đổi hoặc 30s heartbeat |
| **Lifter Gate Lock** | Shuttle + Lifter | Lock/unlock node lifter qua Redis path lock |
| **Mission Checkpoint** | Shuttle | Redis checkpoint cho recovery sau restart |
| **Cross-link Node Cache** | Orchestrator | ToNode task A tự động thành FromNode task B |
| **Per-device Mutex** | Shuttle | Sequential execution trên cùng 1 robot |
| **Event-driven Allocation** | Orchestrator | `triggerAlloc` channel thay vì polling |

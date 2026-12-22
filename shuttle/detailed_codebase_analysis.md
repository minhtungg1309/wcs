# Báo Cáo Phân Tích Kỹ Thuật Chi Tiết Codebase Hệ Thống Traffic Control (TCS) & Warehouse Control (WCS)

Hệ thống quản lý kho thông minh (Smart Warehouse) được chia thành hai cấu phần cốt lõi:
1. **WCS (Warehouse Control System - NestJS/TypeScript)**: Cổng nghiệp vụ quản lý sản phẩm, đơn hàng, cấu trúc sơ đồ kho, lưu trữ cache bản đồ vào Redis, và lập kế hoạch Job/Task.
2. **TCS (Traffic Control System - Go)**: Phân hệ điều khiển thiết bị vật lý trực tiếp, tính toán lộ trình tối ưu (A*), quản lý phân luồng giao thông robot trong RAM, và xử lý bất đồng bộ các tín hiệu phần cứng.

Tài liệu này cung cấp cái nhìn chi tiết và chính xác nhất về cấu trúc mã nguồn thực tế của dự án TCS hiện tại, đối chiếu trực tiếp với mã nguồn Go.

---

## 1. Tổng Quan Kiến Trúc & Luồng Dữ Liệu Liên Phân Hệ

Sự phối hợp giữa WCS và TCS được thiết kế dựa trên mô hình **Event-driven** kết hợp **Shared Database** và **Fast-path Caching**:

```mermaid
graph TD
    subgraph WCS_NESTJS [WCS System - NestJS]
        Gateway["api-gateway"] --> Warehouse["api-warehouse"]
        Warehouse --> Prisma["Prisma ORM"]
    end

    subgraph DATA_STORES [Data Stores]
        Postgres[("PostgreSQL DB 'warehouse'")]
        Redis[("Redis Cache / PubSub")]
        Kafka{{"Kafka Message Broker"}}
    end

    subgraph TCS_GO [TCS System - Go]
        Orch["Orchestrator (orchestrator.go)"]
        Map["MapState Service (map_state.go)"]
        AStar["Pathfinding Service (astar.go)"]
        ShuttleSvc["Shuttle Service"]
        LifterSvc["Lifter Service"]
        AMRSvc["AMR Service"]
    end

    %% Interactions
    Prisma -->|Write Map & Jobs| Postgres
    Prisma -->|Sync Map Data| Redis
    Warehouse -->|Publish Task| Kafka
    Kafka -->|Consume task.created| Orch
    
    %% Map Sync
    Redis -.->|Redis Pub/Sub & Telemetry| Map
    Kafka -.->|Location/Node Events| Map
    Map -->|RAM Cache| AStar
    
    %% Allocation & Exec
    Orch -->|Select Device| ShuttleSvc
    Orch -->|Select Device| LifterSvc
    ShuttleSvc -->|Path Request| AStar
    
    %% Physical Controls
    ShuttleSvc -->|MQTT Commands| Shuttle["Shuttle AGV"]
    LifterSvc -->|MQTT/TCP| Lifter["Lifter Tower"]
    AMRSvc -->|MQTT designatedNavigation| AMR["AMR Robot"]
```

### Các Kênh Giao Tiếp & Dữ Liệu
*   **PostgreSQL**: Cơ sở dữ liệu dùng chung (`warehouse`). WCS có toàn quyền thay đổi cấu trúc bảng (schema) thông qua Prisma Migrations. TCS chỉ thực hiện thao tác **Đọc (Read)** là chủ yếu thông qua thư viện sinh mã an toàn **SQLC** để tối ưu hóa hiệu năng truy vấn, tránh xung đột khóa hoặc ghi đè trạng thái nghiệp vụ cấp cao.
*   **Redis**:
    *   *Cache dữ liệu bản đồ tĩnh*: WCS lưu cấu trúc vật lý của kho (`map_nodes`, `map_locations_status`) vào Redis. TCS tải trực tiếp dữ liệu này vào bộ nhớ RAM của Go để xử lý nhanh.
    *   *Fast-path Pub/Sub*: Dùng cho các sự kiện cập nhật vị trí thiết bị (`device_pose`), trạng thái chiếm dụng node tức thời (`robot_path_updates`), và gửi phản hồi trạng thái hiển thị trực tiếp lên UI với độ trễ tối thiểu (< 10ms).
*   **Kafka**: Trục truyền thông tin cậy bất đồng bộ. WCS xuất bản Task mới thông qua cơ chế Outbox Pattern và CDC (Debezium) vào topic `outbox.event.task.created`. TCS đọc task này, xử lý phân bổ, điều phối thiết bị, rồi báo cáo ngược lại trạng thái thông qua các topic `task.tcs.updated`, `job.status.update`.

---

## 2. Cấu Trúc Tổ Chức Mã Nguồn (Codebase Structure)

Dự án TCS Go tuân thủ kiến trúc phân tầng (Layered Architecture) chặt chẽ, tận dụng tối đa nguyên lý SOLID và Dependency Injection được sinh mã tự động bằng Google Wire:

*   `cmd/`
    *   `server/main.go`: Điểm khởi chạy ứng dụng (Entry point). Chỉ chứa lời gọi `initialize.Run()`.
    *   `cli/`: Các công cụ chạy dòng lệnh đơn lẻ như seeding dữ liệu mẫu hoặc migrate cơ bản.
    *   `tools/`: Các công cụ phục vụ phát triển và kiểm thử độc lập:
        *   `map_sync/`: Đồng bộ dữ liệu bản đồ tĩnh từ PostgreSQL sang Redis cache.
        *   `path_tester/`: Công cụ kiểm tra độc lập và đo đạc hiệu suất của thuật toán A* tìm đường.
        *   `redis_inspector/`: Hỗ trợ debug, hiển thị trực quan các khóa trạng thái đang được lưu giữ trong Redis.
*   `db/`
    *   `schema.sql`: Định nghĩa cấu trúc bảng trong DB (được sao chép từ Prisma schema của WCS).
    *   `query/`: Các tệp câu lệnh SQL thuần túy (VD: `device.sql`, `task.sql`) dùng để SQLC biên dịch sang mã nguồn Go.
*   `internal/`
    *   `controller/`: Nhận các request API (REST API) thông qua Gin Framework, chịu trách nhiệm tiếp nhận và kiểm tra tính hợp lệ của dữ liệu đầu vào.
    *   `service/`: Chứa các nghiệp vụ trung gian, cụ thể là quản lý thiết bị và cập nhật trạng thái chung.
    *   `service/control/`: Tầng điều khiển trực tiếp phần cứng. Chứa các thư mục con riêng biệt ứng với 4 loại thiết bị: `shuttle/` (xe tự hành trong hầm hầm), `lifter/` (thang nâng), `amr/` (robot tự hành sàn phẳng), `conveyor/` (băng tải).
    *   `orchestrator/`: Bộ não phân phối chính (`orchestrator.go`), có nhiệm vụ sắp xếp, phân loại phụ thuộc, quản lý vòng đời và điều phối task bất đồng bộ.
    *   `pathfinding/`: Triển khai giải thuật tìm đường tối ưu (`astar.go`), quản lý min-heap priority queue, và bộ nhớ đệm cache đường đi (`cached_pathfinder.go`).
    *   `map_state/`: Quản lý trạng thái bản đồ trong RAM (`map_state.go`) và đồng bộ sự kiện qua Kafka (`kafka_consumer.go`).
    *   `repo/`: Tầng giao tiếp cơ sở dữ liệu sử dụng SQLC-generated code.
    *   `wire/`: Tệp cấu hình Dependency Injection (`device.wire.go`, `task.wire.go`) và mã nguồn tự động sinh ra (`wire_gen.go`).
    *   `initialize/`: Nơi định nghĩa các bước khởi tạo ứng dụng khi bắt đầu chạy (Postgres, Redis, Kafka, MapState, Router, Orchestrator).
    *   `models/`: Định nghĩa các cấu trúc dữ liệu truyền nhận (Payload, Event, Response).
*   `global/`: Lưu trữ các biến dùng chung toàn cục (DB connection pool, Redis client, Zap Logger, Cấu hình file YAML).

---

## 3. Phân Tích Sâu Các Thành Phần Cốt Lõi (TCS System)

### 3.1 Orchestrator (`internal/orchestrator/orchestrator.go`)

Orchestrator đóng vai trò trung tâm điều phối tất cả các hoạt động của TCS. Nó hoạt động dựa trên cơ chế vòng lặp xử lý hướng sự kiện (**Event-driven Allocation Engine**).

#### A. Quy Trình Khởi Động & Đồng Bộ Lại Trạng Thái (`bootstrapJobStateFromDB`)
Khi TCS khởi động lại đột ngột, toàn bộ bản đồ ghi nhận in-memory của các Job đang chạy dở sẽ bị mất. Điều này dễ dẫn đến việc hệ thống bị tê liệt do các task sau không xác định được trạng thái hoàn thành của các task trước thuộc cùng Job (Dependency Blocked). 

Để giải quyết vấn đề này, TCS cung cấp cơ chế tự động khôi phục (`bootstrapJobStateFromDB`):
1.  Khi nhận được bất kỳ task nào thuộc một `JobID` chưa từng xuất hiện trong RAM, hệ thống sẽ thực hiện truy vấn cơ sở dữ liệu:
    ```sql
    SELECT id, sub_order FROM task WHERE job_id = $1 AND status = 'COMPLETED' AND is_deleted = false
    ```
2.  Pre-populate các task đã hoàn thành này vào in-memory map `jobCompletedTasks`.
3.  Với mỗi `sub_order`, truy vấn kiểm tra xem tổng số task thuộc sub_order đó đã hoàn thành hết chưa:
    ```sql
    SELECT COUNT(*) FROM task WHERE job_id = $1 AND sub_order = $2 AND is_deleted = false
    ```
    Nếu số task đã COMPLETED lớn hơn hoặc bằng tổng số task thiết kế, hệ thống sẽ đánh dấu `jobCompletedSubOrders[jobID][subOrder] = true`.
4.  Cập nhật trạng thái in-flight vào `jobDispatchedTasks` để ngăn cản việc phân bổ lặp lại.

#### B. Pipeline Phân Bổ 5 Pha (`tryAllocateAndExecute`)
Hệ thống sử dụng cơ chế dispatch song song (**Parallel Dispatch**). Nhiều task cùng phụ thuộc vào một mốc hoàn thành (`depend_sub_order`) có thể chạy cùng một lúc trên các thiết bị khác nhau. Các pha phân bổ cụ thể bao gồm:

| Pha | Tên Pha | Logic Xử Lý Chi Tiết |
| :--- | :--- | :--- |
| **Pha 1** | **Pre-allocation Node Resolution** | Xác định trước điểm đầu (`FromNodeID`) và điểm cuối (`ToNodeID`) dựa trên quy tắc cấu hình (`FromNodeRule`/`ToNodeRule`). Nếu là `TARGET_LOCATION`, hệ thống sẽ ưu tiên tái sử dụng node từ bộ nhớ cache của các task trước đó thuộc cùng Job và cùng Purpose (mục đích), hoặc tìm kiếm trong cơ sở dữ liệu vị trí phụ thuộc. |
| **Pha 2** | **Dependency Check** | Kiểm tra điều kiện phụ thuộc. Điểm cải tiến lớn ở đây là loại bỏ hoàn toàn sequential gate cứng (tức là không bắt buộc `sub_order == last + 1`). Cổng kiểm tra duy nhất là `depend_sub_order`. Khi `depend_sub_order` đã COMPLETED thì toàn bộ các task có sub_order tiếp theo sẽ được kích hoạt đồng thời. |
| **Pha 3** | **Device Matchmaking** | Tìm kiếm thiết bị phù hợp. Ưu tiên hàng đầu là **Sticky Reuse** — tái sử dụng thiết bị đã được cấp phát cho Job hiện tại để tránh việc nhiều thiết bị chồng chéo trong một hầm hàng. Nếu không có thiết bị cũ, hệ thống sẽ chạy thuật toán tự động ghép cặp (`matchmakingInternal`): xe Shuttle gần nhất dựa trên khoảng cách Manhattan, Lifter tương thích theo QR code cố định hoặc quyền hạn tầng (`TowerFloor`). |
| **Pha 4** | **Post-allocation Late Binding** | Diễn ra sau khi đã liên kết được thiết bị cụ thể. Đối với quy tắc node động `DYNAMIC_DEVICE_NODE`, hệ thống sẽ truy vấn vị trí thực tế hiện tại của xe thông qua Shuttle Service (`GetShuttleCurrentNode`) hoặc đỗ ban đầu (`jobParkingNodes`) để gán vào `FromNodeID` hoặc `ToNodeID`. |
| **Pha 5** | **Persist State & Async Execute** | Đánh dấu task đã được dispatch, lưu vết ánh xạ, cập nhật DB và phát hành trạng thái `RUNNING` lên Kafka/Redis PubSub. Sau đó khởi chạy Goroutine bất đồng bộ để gọi Service điều khiển phần cứng cụ thể thực thi tác vụ. |

#### C. Cơ Chế Giải Phóng Thiết Bị Sớm (`Early Device Release`)
Thay vì đợi đến khi toàn bộ Job kết thúc mới giải phóng thiết bị, Orchestrator tối ưu hóa bằng cách theo dõi sub_order cao nhất của từng workflow step trực tiếp trong RAM (`workflowStepMaxSub`). Khi một task thuộc về thiết bị có `sub_order` đạt mốc tối đa của workflow step đó hoàn thành, Orchestrator sẽ lập tức giải phóng thiết bị (`releaseSpecificDevice`) để thiết bị có thể tiếp nhận Job khác ngay lập tức, tăng hiệu suất vận hành tổng thể của kho.

---

### 3.2 MapState Service (`internal/map_state/map_state.go`)

MapState Service là phân hệ lưu trữ cấu trúc hạ tầng kho hàng trong RAM của tiến trình Go, giúp tối đa hóa tốc độ tìm đường và kiểm tra va chạm.

#### A. Kiến Trúc Snapshot Immutable (Không Khóa - Lock-free Reader)
Để loại bỏ hoàn toàn hiện tượng nghẽn luồng dữ liệu (thread contention) hoặc lỗi race condition khi luồng chạy A* đang đọc bản đồ trong lúc Kafka/PubSub ghi dữ liệu bản đồ mới cập nhật, MapState triển khai mô hình **Copy-On-Write Snapshot**:
1.  **Mutable state**: Các thuộc tính bản đồ trong RAM Go được cập nhật liên tục từ Redis PubSub hoặc Kafka, được bảo vệ bằng các Mutex hạt mịn riêng biệt (ví dụ: `muNodes`, `muStatus`, `muLockedNodes`).
2.  **Immutable snapshot**: Khi có thay đổi, hệ thống sẽ biên dịch và sinh ra một cấu trúc `MapSnapshot` mới hoàn chỉnh bằng hàm `buildSnapshot()`. Các tiến trình tìm đường A* chỉ lấy con trỏ snapshot tại thời điểm bắt đầu thông qua `GetSnapshot(warehouseID)`. Do snapshot này là immutable (không thay đổi), luồng A* có thể thoải mái đọc dữ liệu mà không cần quan tâm đến bất kỳ thao tác ghi nào đang diễn ra song song.

```go
// Cách thức A* truy cập bản đồ an toàn mà không cần giữ khóa lâu dài
func (s *MapStateService) GetSnapshot(warehouseID string) *MapSnapshot {
    val, ok := s.snapshots.Load(warehouseID)
    if !ok { return nil }
    return val.(*MapSnapshot)
}
```

#### B. Cơ Chế Debounce Cập Nhật Bản Đồ
Khi WCS cập nhật hàng trăm vị trí ô kho cùng lúc (ví dụ khi đồng bộ dữ liệu lớn), việc sinh lại Snapshot liên tục sẽ gây quá tải CPU do phải tính toán lại bản đồ kề (`AdjacencyMap`). MapState xử lý tối ưu bằng cách triển khai cơ chế **Debounce 50ms**:
*   Khi nhận được tín hiệu thay đổi bản đồ, hệ thống không build snapshot ngay mà bắt đầu đặt một Timer 50ms.
*   Nếu có sự kiện thay đổi mới ập đến trong khoảng 50ms này, Timer sẽ được reset lại.
*   Chỉ khi hệ thống "im lặng" hoàn toàn trong 50ms, hàm `buildSnapshot()` mới được kích hoạt đúng 1 lần duy nhất để tạo ra snapshot mới.

#### C. Đồng Bộ Đa Kênh: Kafka & Redis Pub/Sub
Hệ thống sử dụng hai kênh song song để đảm bảo tính nhất quán dữ liệu bản đồ:
1.  **Kênh Kafka (Durable - Bền vững)**: Lắng nghe các thay đổi mang tính cấu trúc lâu dài từ WMS (`outbox.event.location.*`, `warehouse.map.node.updated`).
2.  **Kênh Redis Pub/Sub (Fast Path - Siêu tốc)**: Nhận các thay đổi trạng thái chiếm dụng động do robot di chuyển gửi lên (`robot_path_updates`, `map_location_updates`). Kênh này bỏ qua tầng lưu trữ trung gian giúp đảm bảo thời gian cập nhật vị trí luôn ở mức mili-giây.

---

### 3.3 Pathfinding A* (`internal/pathfinding/astar.go`)

Dịch vụ tìm đường chịu trách nhiệm tính toán lộ trình tối ưu cho xe Shuttle di chuyển trong cấu trúc ô kho nhiều tầng.

```
                  [ A* Pathfinding Search ]
                             │
            ┌────────────────┴────────────────┐
     Strict Search                      Non-strict Search
   (Coined Locked Nodes              (Locked Nodes get heavy
      as impassable)                    cost penalty +10k)
            │                                 │
     ┌──────┴──────┐                          │
 Path Found   Path Blocked                    │
     │             │                          │
(Return Path)  [Find Wait Candidate?]         │
               ┌───┴───┐                      ▼
              Yes      No             Path found with penalty
               │       └───────────> (Fallback to recalculate)
               ▼
       Partial Path to Wait Node
   (ContinuationRequired = True)
```

#### A. Chiến Lược Tìm Đường 3 Bước (HYBRID_WAIT)
Nhằm đối phó với môi trường động có nhiều robot cùng di chuyển trong hầm kho hẹp, A* triển khai cơ chế tìm kiếm lai ghép:
1.  **Bước 1: Tìm kiếm nghiêm ngặt (Strict Search)**: Coi tất cả các node đang bị robot khác chiếm dụng (`LockedNodes`), các zone bị khóa (`LockedZones`) hoặc cửa thang nâng chưa sẵn sàng là các chướng ngại vật không thể đi qua (`impassable`).
2.  **Bước 2: Tìm kiếm bán phần (Partial Path)**: Nếu đường đi bị chặn hoàn toàn, thuật toán không trả về lỗi ngay. Nó sẽ quét ngược lại trên lộ trình và tìm kiếm một điểm dừng chờ an toàn gần nhất (`Wait Candidate Node` - node không gây nghẽn mạch giao thông). Hệ thống sẽ trả về một lộ trình bán phần (partial path) dẫn robot đến node chờ này, đồng thời đánh dấu `ContinuationRequired = true` và `IsHybridHold = true`. Robot sẽ di chuyển tới đó, dừng lại và chờ đợi.
3.  **Bước 3: Tiếp tục hành trình (Continuation)**: Khi robot đến được node chờ, hoặc khi nhận được tín hiệu giải phóng đường đi từ robot khác thông qua Redis PubSub, hệ thống sẽ tự động gọi lại hàm `FindPath` một lần nữa từ vị trí hiện tại để dẫn robot đi tiếp chặng đường còn lại.

#### B. Định Nghĩa Chướng Ngại Vật Trong Hệ Thống
Giải thuật phân loại rõ các chướng ngại vật để áp dụng trọng số tính toán (`cost`) linh hoạt:
*   `Locked Node` (đang có robot di chuyển qua): Chặn hoàn toàn ở Strict Mode. Trong Non-strict Mode, hệ thống cho phép đi qua nhưng áp dụng mức phạt trọng số cực lớn (+10,000 cost) để ngăn cản việc robot chọn đường này trừ khi không còn bất kỳ đường nào khác.
*   `Locked Zone` (vùng bảo vệ đặc biệt): Block hoàn toàn, không có ngoại lệ.
*   `Lifter Gate` (Cửa hầm thông với thang nâng): Nếu thang nâng không ở đúng tầng hiện tại, gate này sẽ bị khóa chặt. A* coi node này là vật cản để shuttle đứng ngoài chờ, tránh tai nạn rơi tự do vào giếng thang.

---

### 3.4 Shuttle Control Service (`internal/service/control/shuttle/service.go`)

Shuttle Service trực tiếp làm việc với xe Shuttle tự hành chạy trong hầm kho.

#### A. Tập Lệnh MQTT Định Dạng Đặc Biệt
Dữ liệu chỉ thị di chuyển được gửi xuống xe thông qua MQTT topic `shuttle/handle/{code}` dưới định dạng JSON nén tối đa để tiết kiệm băng thông mạng công nghiệp:
```json
{
  "id": "task-uuid-timestamp",
  "totalStep": 3,
  "step1": "A001>1:0",
  "step2": "A002>2:0",
  "step3": "B002>1:3"
}
```
Cú pháp chỉ thị cho từng bước di chuyển: `{Mã QR vị trí}>{Hướng di chuyển (1-4)}:{Hành động (0-3)}`
*   **Hướng (Direction)**: `1` (Tiến), `2` (Phải), `3` (Lùi), `4` (Trái).
*   **Hành động (Action)**: `0` (Không làm gì - đi lướt qua), `1` (Lấy hàng - Pick), `2` (Đặt hàng - Drop), `3` (Dừng hẳn tại điểm cuối - StopFinal).

#### B. Cơ Chế Nhả Node Tuần Tự (Progressive Node Release)
Đây là tính năng an toàn cốt lõi giúp tối ưu hóa luồng giao thông. Khi xe di chuyển trên một lộ trình dài (ví dụ qua 10 node):
1.  Xe đi qua mỗi node và quét được mã QR thành công, nó sẽ gửi tin nhắn telemetry về MQTT.
2.  Shuttle Service bắt được sự kiện này, xác định vị trí hiện tại của xe trên lộ trình đã đăng ký trong Redis.
3.  Hệ thống thực hiện **Nhả khóa (Release lock)** cho toàn bộ các node nằm ở phía sau xe (những điểm xe đã đi qua và không thể lùi lại nữa).
4.  Đồng thời phát tín hiệu `RELEASE_NODE` qua Redis Pub/Sub để các xe khác đang dừng chờ ở khu vực lân cận có thể lập tức tái tính toán đường đi và di chuyển vào các node vừa trống, thay vì bắt các xe khác phải đợi cho đến khi xe hiện tại hoàn thành toàn bộ hành trình dài.

#### C. Mission Checkpoint & Phục Hồi Lỗi
Mỗi khi bắt đầu một hành trình di chuyển (`Mission`), Shuttle Service sẽ lưu một bản ghi tạm thời (Checkpoint) vào Redis với thời gian sống (TTL) 30 phút dưới khóa `mission:shuttle:{code}`.
*   **Gửi lặp lệnh phòng ngừa mất gói (`spamMission`)**: Do môi trường sóng Wi-Fi trong kho công nghiệp hẹp thường xuyên chập chờn, khi gửi lệnh MQTT đi, hệ thống sẽ chạy một goroutine phát lại lệnh đó 10 lần liên tục (mỗi lần cách nhau 500ms) hoặc dừng lại ngay khi xe gửi tín hiệu xác nhận đã nhận được lệnh (`ACK`).
*   **Gia hạn khóa lộ trình (`renewPathLockLease`)**: Định kỳ mỗi 20 giây, một Goroutine sẽ gia hạn thời gian chiếm giữ lộ trình trên Redis (`pathfinding:robot_path:*`) để ngăn các robot khác đè lộ trình lên khi xe đang di chuyển chậm.
*   **Phục hồi khi khởi động lại (`recoverStaleMissionsOnStartup`)**: Khi hệ thống TCS khởi động lại, nó sẽ quét toàn bộ các khóa `mission:shuttle:*` trong Redis. Để đảm bảo an toàn vật lý tuyệt đối, hệ thống sẽ gửi lệnh **STOP** khẩn cấp xuống tất cả các xe đang có checkpoint dở dang, giải phóng toàn bộ khóa đường cũ để người vận hành kho có thể can thiệp thủ công an toàn.

---

### 3.5 Lifter Control Service (`internal/service/control/lifter/service.go`)

Lifter Service chịu trách nhiệm điều phối hoạt động nâng hạ hàng hóa giữa các tầng tháp kho, phối hợp nhịp nhàng với xe Shuttle.

#### A. Bản Đồ Tọa Độ QR Cố Định
Không giống xe Shuttle di chuyển tự do, Thang nâng (Lifter) di chuyển theo trục thẳng đứng cố định tại các giếng nâng. Hệ thống quy ước mã QR của thang nâng theo công thức:
$$\text{Mã QR của tầng tháp nâng} = \text{Tên tầng} + \text{Mã QR chân tháp nâng}$$
*Ví dụ*: Chân giếng thang nâng `LIFTER-01` nằm ở tọa độ tĩnh `A01`. Khi thang nâng ở tầng 3, vị trí của nó sẽ được xác định là node `3A01`.

#### B. Phối Hợp An Toàn Qua Cổng Thang Nâng (Lifter Gate Safety)
Để ngăn ngừa tuyệt đối tai nạn xe Shuttle lao vào giếng thang nâng khi buồng nâng chưa di chuyển tới đúng tầng:
1.  Trước khi Shuttle Service gửi lệnh cho xe tiến vào giếng thang nâng, nó sẽ gọi hàm kiểm tra:
    ```go
    s.checkAndLockLifterGateIfNeeded(ctx, warehouseID, targetNodeID)
    ```
2.  Nếu Lifter đang ở **đúng** tầng (`targetNodeID`), hệ thống sẽ mở cổng an toàn và cho phép xe Shuttle tiếp tục di chuyển.
3.  Nếu Lifter chưa có mặt, hệ thống sẽ tạo một khóa cổng trong Redis dưới dạng:
    ```text
    pathfinding:robot_path:{warehouseID}:LIFTER_GATE:{nodeID}
    ```
    Khóa này đóng vai trò như một bức tường ảo. Giải thuật A* khi tìm đường cho xe Shuttle sẽ phát hiện ra khóa này và tự động chuyển sang trạng thái dừng chờ `HYBRID_WAIT` bên ngoài cổng hầm.
4.  Khi Lifter hoàn thành hành trình di chuyển tầng, nó sẽ gọi `unlockLifterGateNode()`, xóa bỏ khóa ảo này trong Redis và phát tín hiệu giải phóng để kích hoạt xe Shuttle tiếp tục di chuyển vào buồng nâng.

#### C. Tự Động Hạ Về Tầng Mặt Đất (Auto-Return to Ground)
Thang nâng tiêu thụ năng lượng lớn và việc đỗ ở các tầng cao gây mất an toàn chịu tải trọng thời gian dài. Do đó, Lifter Service đăng ký một hàm callback lắng nghe sự kiện giải phóng node của xe Shuttle:
*   Khi xe Shuttle hoàn thành việc đi ra khỏi buồng nâng của thang nâng ở một tầng bất kỳ ($>1$) và giải phóng node giếng nâng đó.
*   Hệ thống sẽ lập tức kích hoạt lệnh tự động hạ thang nâng về tầng 1 (`floor_number=1`) chạy ngầm, chuẩn bị sẵn sàng cho các nhiệm vụ tiếp nhận hàng hóa tiếp theo từ khu vực xuất nhập hàng mặt đất.

---

### 3.6 AMR & Conveyor Services

Các dịch vụ điều khiển robot tự hành sàn phẳng (AMR) và Băng tải (Conveyor) hiện tại được xây dựng khá đơn giản:
*   **AMR Service (`internal/service/control/amr/service.go`)**: Giao tiếp qua MQTT với địa chỉ IP cứng của bộ điều khiển trung tâm AMR (`10.14.80.251`). Điểm đặc biệt là hệ thống sử dụng một ánh xạ cố định (hardcoded mapping) mọi tọa độ đầu cuối về hai điểm trạm thực tế `"PP12"` và `"PP23"`. AMR tự chịu trách nhiệm điều hướng di chuyển vật lý mà không thông qua giải thuật A* của TCS Go.
*   **Conveyor Service (`internal/service/control/conveyor/service.go`)**: Sử dụng phương thức gửi lệnh HTTP POST đơn giản tới địa chỉ IP giả lập cứng `127.0.0.1` để chuyển đổi trạng thái bật tắt của các motor băng tải dựa trên tọa độ đầu cuối.

---

## 4. Các Tham Số Cấu Hình Kênh Giao Tiếp & Đồng Bộ

Hệ thống duy trì sự đồng bộ chặt chẽ giữa RAM, Redis và Kafka qua hệ thống tên khóa và chủ đề thống nhất:

### A. Các Chủ Đề Kafka (Kafka Topics)

| Topic | Phía Phát (Producer) | Phía Nhận (Consumer) | Nội Dung / Ý Nghĩa |
| :--- | :--- | :--- | :--- |
| `outbox.event.task.created` | WCS | TCS Orchestrator | Phát hành task mới được tạo từ bản thiết kế workflow để TCS xếp hàng chờ xử lý. |
| `task.tcs.updated` | TCS Services | WCS | Báo cáo thay đổi trạng thái của Task (`RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED`). |
| `job.status.update` | TCS Orchestrator | WCS | Cập nhật trạng thái tổng thể của Job. |
| `location.tcs.updated` | TCS Orchestrator | WCS | Cập nhật tình trạng vị trí ô lưu kho (`AVAILABLE` - 0, `OCCUPIED` - 2). |
| `outbox.event.location.*` | WCS | TCS MapState | CDC tự động khi có thay đổi vật lý của các ô chứa hàng để cập nhật lại RAM. |
| `warehouse.map.reload` | WCS | TCS MapState | Tín hiệu yêu cầu TCS xóa toàn bộ bản đồ cũ và tải lại mới từ đầu. |

### B. Các Kênh Redis Pub/Sub (Độ Trễ Thấp)

| Kênh (Channel) | Phía Phát | Phía Nhận | Ý Nghĩa Vận Hành |
| :--- | :--- | :--- | :--- |
| `robot_path_updates` | Shuttle / Lifter | MapState / UI | Thông báo chiếm dụng lộ trình: đăng ký mới, giải phóng từng điểm (`RELEASE_NODE`), giải phóng toàn bộ (`CLEAR_PATH`). |
| `device_telemetry_updates` | Shuttle / Lifter | MapState / UI | Cập nhật tọa độ quét QR thực tế tức thời của thiết bị để vẽ lên giao diện giám sát WMS. |
| `map_location_updates` | WCS | MapState | Kênh phản hỏa nhanh khi có thay đổi trạng thái ô kệ hàng. |
| `task_status_updates` | TCS | UI / Gateway | Đẩy trực tiếp trạng thái chạy tác vụ lên giao diện web Socket.io trong thời gian thực. |

---

## 5. Khởi Động & Tiêm Phụ Thuộc (Dependency Injection)

### A. Quy Trình Vệ Sinh Khởi Động (Startup Busy Reset)
Một trong những lỗi nghiêm trọng của các hệ thống IoT điều phối là thiết bị bị kẹt trạng thái **BUSY** trong cơ sở dữ liệu sau khi server bị mất điện hoặc crash đột ngột. Khi khởi động lại, thiết bị thực tế đang đứng im rảnh rỗi (IDLE) nhưng cơ sở dữ liệu vẫn ghi nhận là BUSY, dẫn đến việc Orchestrator không bao giờ phân bổ tác vụ mới cho thiết bị đó.

TCS Go giải quyết triệt để lỗi này bằng cách chèn một bước vệ sinh dữ liệu ngay khi khởi chạy trong `internal/initialize/orchestrator.go`:
```go
// Gọi Repository để quét và reset toàn bộ trạng thái thiết bị
if resetErr := deviceRepo.ResetAllBusyDevicesToIdle(startupCtx); resetErr != nil {
    global.Logger.Error("Startup: Failed to reset BUSY devices to IDLE: " + resetErr.Error())
} else {
    global.Logger.Info("Startup: All stale BUSY devices have been reset to IDLE")
}
```

### B. Thiết Lập Dependency Injection (Google Wire)
Để quản lý sự phức tạp khi khởi tạo các phân tầng logic mà vẫn đảm bảo tính lỏng lẻo trong liên kết (loose coupling) và dễ viết Unit Test, dự án sử dụng Google Wire.
*   Cấu hình tiêm phụ thuộc được viết trong `internal/wire/device.wire.go` và `task.wire.go`.
*   Mã nguồn sinh ra tự động nằm ở `internal/wire/wire_gen.go` định nghĩa hai hàm khởi tạo chính là `InitDeviceRouterHandler()` và `InitTaskRouterHandler()` để cung cấp bộ điều khiển (Controller) cho Router Gin mà không cần viết các đoạn mã khởi tạo chồng chéo thủ công.

---

## 6. Đánh Giá Ưu Điểm & Điểm Nghẽn Tiềm Ẩn (Analysis & Bottlenecks)

### 6.1 Ưu Điểm Thiết Kế
1.  **Immutable Map Snapshot**: Tách biệt hoàn toàn luồng Đọc bản đồ của giải thuật A* và luồng Ghi dữ liệu từ các kênh truyền thông. Đây là thiết kế xuất sắc giúp hệ thống đạt hiệu năng tìm đường vượt trội và loại bỏ hoàn toàn các lỗi nghẽn khóa (Deadlock/Race condition).
2.  **Progressive Node Release**: Tối ưu hóa cực kỳ tốt lưu lượng giao thông công nghiệp. Nhả xích khóa ngay khi đi qua giúp tận dụng tối đa không gian hoạt động của kho hàng, giảm thời gian chết của các robot xung quanh.
3.  **Bootstrapping Mạnh Mẽ**: Việc tự động quét DB để tái thiết lập trạng thái Job giúp TCS có khả năng phục hồi sau thảm họa (Disaster Recovery) rất tốt, hệ thống có thể bật tắt tùy ý mà không làm gián đoạn các phiên làm việc dài của kho.

### 6.2 Điểm Nghẽn & Rủi Ro Hệ Thống (Bottlenecks)
Mặc dù kiến trúc tổng thể của hệ thống rất tốt, tuy nhiên qua việc kiểm tra chi tiết codebase Go hiện tại, tôi phát hiện một số điểm nghẽn và rủi ro kỹ thuật sau:

```mermaid
rect rgb(240, 240, 240)
note right of Core_System: Các Rủi Ro & Hạn Chế Hiện Tại
end
classDef danger fill:#ffcccc,stroke:#ff3333,stroke-width:2px;
classDef warning fill:#ffe6cc,stroke:#ff9900,stroke-width:2px;

AMR["AMR Service: Hardcoded IPs (10.14.80.251) & Hardcoded Points ('PP12', 'PP23')"]:::danger
Conveyor["Conveyor Service: Hardcoded Localhost IP (127.0.0.1)"]:::danger
Schema["Database Schema: Lệ thuộc hoàn toàn vào Prisma (WCS) & Dễ lệch SQLC nếu quên đồng bộ"]:::warning
RedisPubSub["Redis PubSub: Không có cơ chế Delivery Guarantee (Mất gói tin -> Sai lệch bản đồ RAM)"]:::warning
```

1.  **Rủi Ro Đóng Cứng Thông Tin (Hardcoding) Trong AMR & Conveyor**:
    *   *AMR Service*: Địa chỉ IP MQTT Broker (`10.14.80.251`) và các điểm trạm (`PP12`, `PP23`) đang bị viết cứng vào mã nguồn. Nếu hệ thống mạng thay đổi hoặc thêm trạm mới, bắt buộc phải biên dịch lại toàn bộ mã nguồn Go.
    *   *Conveyor Service*: Gửi HTTP POST tới cổng localhost cứng `127.0.0.1`. Điều này chỉ hoạt động trong môi trường giả lập thử nghiệm và sẽ bị lỗi ngay lập tức khi chạy triển khai thực tế trên hạ tầng kho nơi băng tải nằm ở các phân vùng mạng riêng biệt.
2.  **Rủi Ro Mất Gói Trên Redis Pub/Sub**:
    *   Redis Pub/Sub là kênh truyền tải "Phát và Quên" (Fire-and-Forget), không hỗ trợ cơ chế lưu giữ hàng đợi hoặc xác nhận nhận tin (Delivery Guarantee). 
    *   Nếu mạng Wi-Fi công nghiệp bị chập chờn đúng thời điểm xe phát tin giải phóng node qua kênh Pub/Sub, MapState trong RAM có thể bị bỏ lỡ sự kiện đó. Hậu quả là node đó sẽ bị khóa vĩnh viễn trong RAM (nhầm tưởng xe vẫn đang đứng ở đó), gây nghẽn toàn bộ các robot phía sau cho đến khi hệ thống được reload thủ công hoặc khởi động lại.
3.  **Sự Lệ Thuộc Chặt Chẽ Về Database Schema**:
    *   TCS không quản lý migration mà chỉ đọc cấu trúc thông qua `db/schema.sql` để SQLC sinh mã. Nếu các lập trình viên bên phía WCS (NestJS) thực hiện cập nhật trường thông tin trong DB qua Prisma mà quên cập nhật tệp `db/schema.sql` bên phía Go và chạy sinh mã lại, các câu lệnh truy vấn của TCS sẽ bị crash ngay lập tức do lệch cấu trúc cột dữ liệu thực tế.
4.  **Tải Trọng Bộ Nhớ (Memory Overhead) Với Kho Cực Lớn**:
    *   Hàm `buildSnapshot()` thực hiện sao chép sâu (deep copy) toàn bộ dữ liệu ô kho và tính toán lại bản đồ kề (`AdjacencyMap`) cho tất cả các node. 
    *   Đối với các kho hàng khổng lồ có hàng trăm ngàn ô chứa hàng và sơ đồ phức tạp, việc deep copy và tính toán lại bản đồ kề mỗi 50ms (khi có debounce) có thể gây ra hiện tượng tăng đột biến mức sử dụng CPU và kích hoạt tiến trình Garbage Collector (GC) của Go chạy liên tục, dẫn đến hiện tượng trễ nhịp điều phối (Latency Spike).

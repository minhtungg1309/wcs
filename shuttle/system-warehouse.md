# Báo Cáo Chi Tiết: WCS-System & TCS-System

---

## 1. TỔNG QUAN HỆ THỐNG

Hai dự án này tạo thành một **hệ thống quản lý kho hàng thông minh (Smart Warehouse)** hoạt động phối hợp với nhau:

| | **WCS-System** | **TCS-System** |
|---|---|---|
| **Tên đầy đủ** | Warehouse Control System | Traffic Control System |
| **Ngôn ngữ** | TypeScript (NestJS) | Go |
| **Vai trò** | Hệ thống quản lý kho: quản lý sản phẩm, đơn hàng, tồn kho, bản đồ kho, lập kế hoạch điều phối | Hệ thống điều khiển giao thông: điều khiển thiết bị vật lý (robot, shuttle, lifter, conveyor), tìm đường |
| **Quy mô code** | ~84,800 dòng TS (979 file apps + 66 file libs) | ~12,063 dòng Go (65 file) |
| **Port mặc định** | 8888 (Gateway) | 8082 |
| **Giao tiếp** | Kafka (event-driven) + gRPC (giữa microservices nội bộ) | Kafka + MQTT (giao tiếp hardware) |

**Mối quan hệ**: WCS tạo Job & Task → đẩy qua **Kafka** → TCS nhận và điều phối thiết bị thực thi → TCS báo cáo kết quả qua Kafka → WCS cập nhật trạng thái. **Hai hệ thống dùng chung database PostgreSQL** (database `warehouse`).

---

## 2. WCS-SYSTEM (Chi tiết)

### 2.1 Kiến trúc
- **Monorepo NestJS** với kiến trúc **Microservices**
- Giao tiếp nội bộ giữa các service qua **gRPC** (có proto files)
- Event-driven qua **Kafka** cho các sự kiện bất đồng bộ (outbox pattern)
- **Webpack** compiler cho build

### 2.2 Các Microservices (6 apps)

| Service | Chức năng | Database | gRPC Port |
|---|---|---|---|
| **api-gateway** | Cổng vào duy nhất, routing, auth, Swagger docs, WebSocket realtime | - | Port 8888 |
| **api-account** | Quản lý tài khoản, phân quyền RBAC, menu, actions | PostgreSQL (`core-be`) | 50051 |
| **api-warehouse** | **Core**: Quản lý kho, bản đồ, thiết bị, Job/Task, tồn kho, container, workflow | PostgreSQL (`warehouse`) | 50052 |
| **api-product** | Quản lý sản phẩm, danh mục, đơn vị đo, phương thức (FIFO/LIFO/FEFO) | PostgreSQL (`product`) | 50054 |
| **api-media** | Upload file, tích hợp Cloudinary & MinIO S3 | - | 50053 |
| **central-service** | Trung tâm dữ liệu, đồng bộ Kafka → MongoDB (dùng cho báo cáo/analytics) | MongoDB (`datacenter`) | - |

### 2.3 Shared Libraries (7 libs)

| Library | Mô tả |
|---|---|
| **prisma** | Prisma client cho DB `core-be` (Account, Role, Permission, Resource, Outbox) |
| **prisma-warehouse** | Prisma client cho DB `warehouse` (Warehouse, Tower, Zone, Node, Device, Job, Task, Container, Inventory...) |
| **prisma-product** | Prisma client cho DB `product` (Product, Category, Method, UnitOfMeasure) |
| **prisma-datacenter** | Prisma client cho MongoDB `datacenter` (mirror data cho analytics) |
| **common** | Utilities dùng chung |
| **redis** | Redis client wrapper (ioredis) |
| **kafka** | Kafka producer/consumer wrapper (kafkajs) |
| **elasticsearch** | Elasticsearch client (@elastic/elasticsearch v9) |
| **tracing** | OpenTelemetry tracing |
| **util** | Helper functions |

### 2.4 Các Module Nghiệp Vụ Chính (api-gateway + api-warehouse)

**Quản lý Kho:**
- `warehouse` - Quản lý kho hàng
- `warehouse_floor` - Quản lý tầng kho
- `tower` / `tower_floor` - Quản lý tháp và tầng tháp (racking towers)
- `zone` / `zone_type` - Quản lý vùng trong kho (STORAGE, LIFTER, PARKING, WAITING...)
- `node` - Quản lý các điểm trên bản đồ (vị trí robot di chuyển)
- `location` - Quản lý vị trí lưu trữ
- `direction` / `direction_group` / `direction_type` - Quản lý hướng di chuyển cho robot

**Quản lý Thiết Bị:**
- `device` / `device_type` - Quản lý thiết bị (Shuttle, Lifter, AMR, Conveyor)
- `device-tag` - Tag gán cho thiết bị
- `tower_floor_device` - Gán thiết bị vào tầng tháp

**Quản lý Công Việc:**
- `job` - Quản lý công việc (IMPORT/EXPORT order → Job → Tasks)
- `task` / `task-item` / `task-route` - Quản lý task điều phối
- `workflow` / `workflow_step` - Quy trình công việc template (INBOUND_FLOOR_1, INBOUND_FLOOR_2...)
- `container` / `container_item` - Quản lý container vận chuyển

**Quản lý Sản Phẩm & Tồn Kho:**
- `product` / `category` / `method` / `unit_of_measure` - Quản lý sản phẩm
- `inventory` / `inventory_transaction` - Quản lý tồn kho và giao dịch

**Quản lý Tài Khoản:**
- `account` / `role` / `permission` / `resource` / `actions` - RBAC phân quyền
- `authorization` - JWT authentication
- `menu` / `menu_permission` - Quản lý menu UI

**Khác:**
- `realtime` - WebSocket (Socket.IO) cho real-time updates
- `upload_file` - Upload file
- `external_mapping` - Mapping với hệ thống bên ngoài
- `log` - Logging (Winston)

### 2.5 Infrastructure (Docker Compose)

| Service | Mục đích | Port |
|---|---|---|
| PostgreSQL 16 | Database chính (WAL logical cho CDC) | 5432 |
| MongoDB 7 | Database analytics/datacenter | 27017 |
| Redis | Cache, pub/sub | 6379 |
| Kafka Cluster (3 nodes, KRaft) | Message broker | 19092, 29092, 39092 |
| Elasticsearch 9.2.3 | Search engine | 9200 |
| MinIO | Object storage (S3-compatible) | 9000/9001 |
| Debezium | Change Data Capture (Postgres → Kafka) | 8083 |
| Prometheus + Grafana | Monitoring | 19090 / 13000 |
| APM Server | Application Performance Monitoring | 8200 |
| Kibana | Elasticsearch UI | 5601 |
| pgAdmin | PostgreSQL UI | 8085 |
| RedisInsight | Redis UI | 8001 |
| Kafka UI | Kafka UI | 9090 |
| Mongo Express | MongoDB UI | 8004 |

### 2.6 Luồng Nghiệp Vụ Chính (Inbound/Nhập Hàng)

```
Order (IMPORT) → WCS Planning (chọn Tower/Floor) → Tạo Job & Tasks (Blueprint)
→ Dispatcher kiểm tra capacity → Push Kafka (task.created)
→ TCS nhận task → Điều khiển Robot → Hoàn thành
→ Kafka (task.tcs.updated) → WCS cập nhật trạng thái + Inventory
```

**Kafka Topics quan trọng:**
- `outbox.event.task.created` - WCS → TCS: Task mới cần thực thi
- `task.tcs.updated` - TCS → WCS: Báo cáo trạng thái task
- `job.status.update` - Cập nhật trạng thái Job
- `outbox.event.location.created/updated/deleted` - Thay đổi bản đồ
- `outbox.event.node.updated` - Thay đổi node
- `inventory_transaction.created` - Biến động tồn kho

---

## 3. TCS-SYSTEM (Chi tiết)

### 3.1 Kiến trúc
- **Layered Architecture** (Controller → Service → Repository → Database)
- **Dependency Injection** với Google Wire
- **SQLC** cho type-safe SQL queries (không dùng ORM cho queries)
- **GORM** chỉ dùng cho kết nối cơ bản

### 3.2 Cấu Trúc Module

```
cmd/
├── server/main.go          # Entry point
├── cli/                    # CLI tools (seed, migrate, check_db, mock_wcs)
└── tools/                  
    ├── map_sync/           # Đồng bộ DB → Redis
    ├── path_tester/        # Test thuật toán A*
    └── redis_inspector/    # Kiểm tra Redis data

internal/
├── controller/             # HTTP endpoints (Gin)
│   ├── device.controller   # API thiết bị
│   ├── task.controller     # API task
│   └── map_state.controller # API reload bản đồ
├── service/
│   ├── task.service         # Xử lý Task event từ Kafka
│   └── control/
│       ├── shuttle/         # ⭐ 1,713 dòng - Điều khiển Shuttle robot
│       ├── lifter/          # ⭐ 818 dòng - Điều khiển thang nâng
│       ├── amr/             # Điều khiển AMR robot
│       └── conveyor/        # Điều khiển băng tải
├── orchestrator/            # ⭐ 1,450 dòng - Bộ não điều phối chính
├── pathfinding/             # ⭐ Thuật toán A* tìm đường
│   ├── astar.go             # A* implementation
│   ├── cached_pathfinder.go # Cache kết quả
│   ├── cache.go             # Cache layer
│   └── priority_queue.go    # Priority queue cho A*
├── map_state/               # ⭐ 1,790 dòng - Quản lý bản đồ trong RAM
│   ├── map_state.go         # Snapshot-based map (immutable)
│   └── kafka_consumer.go    # Lắng nghe thay đổi bản đồ
├── hardware/                # Client giao tiếp phần cứng
├── models/                  # Data models
├── repo/                    # Repository interfaces
├── database/db/             # Auto-generated SQLC code
├── wire/                    # DI configuration
├── routers/                 # Gin route definitions
└── initialize/              # App initialization
```

### 3.3 Các Thành Phần Cốt Lõi

#### A. Orchestrator (Bộ não điều phối - 1,450 dòng)
- Nhận task từ Kafka consumer
- Quản lý allocation: Job → Device (shuttle/lifter/amr/conveyor)
- Theo dõi trạng thái: dispatched tasks, completed tasks, failed jobs
- Hỗ trợ dependency giữa các task (sub_order)
- Recovery sau restart (bootstrap từ DB)
- Thread-safe với nhiều mutex cho concurrent access

#### B. MapState Service (Bản đồ RAM - 1,790 dòng)
- Load bản đồ từ **Redis** vào RAM (snapshot-based, immutable)
- Cập nhật real-time từ **Kafka** khi bản đồ thay đổi
- Quản lý: Nodes, Directions, Location Status, Locked Nodes/Zones
- Hỗ trợ Prometheus metrics cho monitoring
- **Snapshot pattern**: A* tìm đường trên snapshot cũ trong khi Kafka cập nhật tạo snapshot mới → không race condition

#### C. Pathfinding (A* - 464+ dòng)
- Thuật toán **A* với Manhattan Distance**
- Xử lý locked nodes (robot khác đang chiếm)
- Xử lý locked zones (khu vực đang bị khóa)
- Hỗ trợ "hybrid hold": robot dừng tại wait node khi đường bị chặn
- Chế độ tiếp tục (continuation) khi đường thông trở lại

#### D. Shuttle Control Service (1,713 dòng)
- Giao tiếp qua **MQTT** với shuttle robot vật lý
- Chuyển đổi path (A*) → command payload (QR code + direction + action)
- Mission tracking: theo dõi từng bước di chuyển
- Throttle: chỉ cập nhật DB khi trạng thái thay đổi hoặc heartbeat 30s
- Hỗ trợ: MOVE, LOAD (pick), UNLOAD (drop), STOP

#### E. Lifter Control Service (818 dòng)
- Điều khiển thang nâng hàng giữa các tầng
- Mapping lifter theo QR code vị trí (6 lifter cố định)
- Hỗ trợ tower floor phân quyền
- MQTT listener cho tín hiệu hoàn thành

#### F. AMR Control Service (263 dòng)
- Điều khiển Autonomous Mobile Robot
- Giao tiếp MQTT: designated navigation, speed, location
- Theo dõi đến station đích qua location updates

#### G. Conveyor Control Service (50 dòng)
- Điều khiển băng tải
- Giao tiếp qua hardware client HTTP

### 3.4 Giao Tiếp & Protocols

| Protocol | Mục đích | Chi tiết |
|---|---|---|
| **Kafka** | Nhận task từ WCS, báo cáo kết quả | Topics: task.created, task.tcs.updated, location events |
| **MQTT** | Giao tiếp real-time với thiết bị vật lý | Broker: Mosquitto (port 1883) |
| **Redis** | Cache bản đồ, trạng thái thiết bị | Dữ liệu: map_nodes, map_locations_status, device poses |
| **PostgreSQL** | Truy vấn dữ liệu task, device, node | Dùng chung DB `warehouse` với WCS |
| **HTTP** | API debug & management | Gin server port 8082 |
| **Prometheus** | Metrics monitoring | map_ram_nodes_total, map_ram_snapshot_version... |

### 3.5 Config (local.yaml)
- PostgreSQL: `localhost:5432/warehouse` (dùng chung với WCS)
- Redis: `localhost:6379`
- MQTT: `tcp://localhost:1883` (Shuttle) + `tcp://10.14.80.250:1883` (AMR)
- Kafka: `localhost:19092`
- Kafka consumer groups: `traffic-control-task-group`, `traffic-control-map-group`

---

## 4. MỐI QUAN HỆ GIỮA 2 HỆ THỐNG

```
┌─────────────────────────────────────────────────────────────────┐
│                        WCS-SYSTEM (NestJS)                       │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────────────┐ │
│  │api-gateway│  │api-account│  │api-product│  │  central-service │ │
│  └────┬─────┘  └──────────┘  └──────────┘  └──────────────────┘ │
│       │ gRPC                                                     │
│  ┌────▼──────────────────────────────────────────────────────┐   │
│  │              api-warehouse (Core)                          │   │
│  │  • Job Planning (InboundStrategy, OutboundStrategy)       │   │
│  │  • Task Blueprint Generation                               │   │
│  │  • Job Dispatcher (capacity-based)                         │   │
│  │  • Inventory Management                                    │   │
│  │  • Warehouse Map Management                                │   │
│  └────┬─────────────────────────────────────────┬────────────┘   │
│       │ Kafka: task.created                     │ Kafka:          │
│       │ Kafka: location.*, node.*               │ task.tcs.updated│
│       ▼                                         │                 │
└───────┼─────────────────────────────────────────┼─────────────────┘
        │              ┌─────────┐                │
        │              │  KAFKA  │                │
        │              └────┬────┘                │
        ▼                   │                     │
┌───────┼───────────────────┼─────────────────────┼─────────────────┐
│       │           TCS-SYSTEM (Go)               ▲                 │
│  ┌────▼────┐    ┌─────────▼──────┐    ┌────────┴───────┐         │
│  │Kafka    │    │  Orchestrator  │    │  Status Report │         │
│  │Consumer │───▶│  (Bộ điều phối)│───▶│  (Kafka Writer)│         │
│  └─────────┘    └───────┬────────┘    └────────────────┘         │
│                         │                                         │
│         ┌───────────────┼───────────────────┐                    │
│         ▼               ▼                   ▼                    │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐                 │
│  │  Shuttle   │  │   Lifter   │  │    AMR     │                 │
│  │  Service   │  │  Service   │  │  Service   │                 │
│  └──────┬─────┘  └─────┬──────┘  └─────┬──────┘                 │
│         │              │               │                          │
│         │  MQTT        │  MQTT         │  MQTT                   │
│         ▼              ▼               ▼                          │
│    [Shuttle]      [Lifter]         [AMR Robot]                   │
│                                                                   │
│  ┌──────────────────────────────┐                                │
│  │  PathfinderService (A*)      │ ← MapState (Redis → RAM)      │
│  │  Tìm đường tối ưu cho robot │                                │
│  └──────────────────────────────┘                                │
└───────────────────────────────────────────────────────────────────┘
```

### Shared Resources:
- **PostgreSQL** (DB `warehouse`): Dùng chung, WCS quản lý schema qua Prisma, TCS chỉ đọc qua SQLC
- **Redis**: WCS lưu cache bản đồ, TCS đọc vào RAM
- **Kafka**: Kênh giao tiếp chính giữa 2 hệ thống

---

## 5. CÔNG NGHỆ & DEPENDENCIES

### WCS-System
| Loại | Công nghệ |
|---|---|
| Framework | NestJS 11, Node 22 |
| Language | TypeScript 5.7 |
| ORM | Prisma 6.18 (4 schemas: core, warehouse, product, datacenter) |
| Message Broker | KafkaJS |
| Cache | ioredis |
| Auth | @nestjs/jwt |
| API Docs | @nestjs/swagger |
| Real-time | Socket.IO |
| Storage | Cloudinary, MinIO |
| Search | @elastic/elasticsearch v9 |
| Tracing | OpenTelemetry |
| Media | fluent-ffmpeg |
| Monitoring | Prometheus, Grafana |
| Testing | Jest, Supertest |
| Build | Webpack (NestJS CLI) |

### TCS-System
| Loại | Công nghệ |
|---|---|
| Language | Go 1.25 |
| Web Framework | Gin Gonic |
| Database | pgx/v5 + SQLC (query gen) + GORM (connection) |
| DI | Google Wire |
| Cache | go-redis/v9 |
| MQTT | eclipse/paho.mqtt.golang |
| Message Broker | segmentio/kafka-go |
| Logging | Uber Zap + Lumberjack (rotation) |
| Config | Viper (YAML config) |
| Monitoring | prometheus/client_golang |

---

## 6. DEPLOYMENT

- **Docker Compose** cho toàn bộ infrastructure
- `docker-compose.yml` - Infrastructure (DB, Kafka, Redis, Elasticsearch, MinIO...)
- `docker-compose.app.yml` - Application services (6 NestJS apps + TCS Go app)
- Multi-stage Docker builds cho cả 2 dự án
- PM2 có sẵn cho production NestJS

---

## 7. ĐIỂM NỔI BẬT KIẾN TRÚC

1. **Outbox Pattern**: Đảm bảo eventual consistency giữa DB write và Kafka publish
2. **Debezium CDC**: Capture database changes → Kafka tự động
3. **Snapshot-based Map**: TCS dùng immutable snapshot cho A* → không lock, không race condition
4. **Capacity-based Dispatching**: WCS kiểm tra capacity trước khi dispatch job
5. **Blueprint Pattern**: Workflow steps được template hóa, dễ mở rộng thêm kịch bản mới
6. **Task Chaining**: Tự động nối đuôi tọa độ giữa các task liên tiếp
7. **Multi-database**: Tách biệt DB theo domain (core, warehouse, product, datacenter)

# warehouse_wcs — Standalone Agnostic WCS / RCS (Go Modular Monolith)

Nền tảng điều phối và điều khiển thiết bị kho độc lập (**WCS / RCS**) viết bằng **Go**, được thiết kế theo **Clean Architecture + Modular Monolith**: **WMS-Agnostic · Device-Agnostic · Layout-Agnostic (`0D / 1D / 2D / 3D / Hybrid`)**.

---


## Device Gateway (gRPC)

WCS connects to the external [Device Gateway](../device_gateway/README.md) through the unified gRPC contract [device.proto](../contracts/device/v1/device.proto). Device drivers and physical simulation live in [device_gateway](../device_gateway) and [device_simulator](../device_simulator). The WCS device module handles registration and selection; execution depends on ports.

For the default Tower/AMR simulation, start the SIM Gateway:

```powershell
cd ../device_gateway
go run ./cmd/server -config configs/virtual.json
```

The WCS default SIM Gateway endpoint is `127.0.0.1:9096` (`gateway.simulation_endpoint` in configs/local.yaml). All devices use the `gateway_grpc` transport; virtual profiles are configured with `config.simulation_profile` (`virtual_tower` or `virtual_amr`). For SEER, the same `gateway_grpc` transport uses the configured Gateway endpoint and robot SN.

## 1. Kiến trúc Clean Architecture & Luật phụ thuộc

Hệ thống tuân thủ **Dependency Rule** của Clean Architecture — mọi mũi tên `import` chỉ đi **từ vòng ngoài vào vòng trong**, lõi nghiệp vụ không bao giờ phụ thuộc vào PostgreSQL, Kafka, HTTP hay giao thức PLC:

```text
  [ Vòng 4 · Adapters & Infra ]   cmd/ · integration (REST/Kafka) · gateway (PLC/Sim) · infra (Postgres/sqlc/Redis)
                │  (chỉ vòng 4 & initialize được import vòng ngoài)
                ▼
  [ Vòng 3 · Application ]        mapspace · execution · workflow · traffic · device · monitoring
                │  (chỉ import domain + ports)
                ▼
  [ Vòng 2 · Ports ]              internal/ports (Repository, TxManager, DeviceAdapter, WorkflowPlanner, DispatchStrategy)
                │  (chỉ import domain)
                ▼
  [ Vòng 1 · Domain Core ]        internal/domain (Entities, State Machine, Invariants, Errors — 0 thư viện ngoài)
```

### Quy tắc `import` bắt buộc
1. **`internal/domain`**: Tuyệt đối không import `pgx`, `sqlcdb`, `kafka`, `net/http`, `redis`, `mqtt` hay bất kỳ package nội bộ nào khác.
2. **`internal/ports`**: Chỉ import `internal/domain` và thư viện chuẩn Go (`context`, `time`, ...).
3. **Các module ứng dụng (`mapspace`, `execution`, `workflow`, `traffic`, `device`, `monitoring`)**: Chỉ giao tiếp với DB, Broker và Thiết bị qua interface trong `internal/ports`; chỉ **`execution`** được quyền quyết định chuyển trạng thái lệnh.
4. **`internal/integration`, `internal/gateway`, `internal/infra`**: Là tầng adapter triển khai các interface của `internal/ports` (không chứa luật nghiệp vụ).
5. **`internal/initialize`**: **Composition Root** duy nhất làm nhiệm vụ nối DI thủ công (không dùng magic container).

---

## 2. Cây thư mục chuẩn của dự án

```text
warehouse_wcs/
├── cmd/                                 # Entry points (chỉ gọi initialize, không chứa logic)
│   ├── server/
│   │   └── main.go                      # Binary chính Go WCS Modular Monolith
│   ├── simulator/                       # HTTP compatibility proxy to external SIM Gateway
│   │   └── main.go
│   └── tools/                           # Chỉ giữ các tool vận hành & kiểm thử cốt lõi
│       ├── migrate/                     # Chạy SQL migrations lên PostgreSQL
│       ├── seed_tower_m1/               # Seed dữ liệu mẫu Tower M1 (40 ô + Đệm + Cổng + LIFTER-M1)
│       └── mock_wms/                    # Giả lập WMS gửi lệnh EXPLICIT_PLAN / GOAL_BASED
│
├── configs/                             # File cấu hình theo môi trường & kịch bản mô phỏng
│   ├── local.yaml                       # Postgres, Redis, Kafka, MQTT, Auth JWKS
│   └── scenarios/                       # Kịch bản JSON cho simulator & đo chỉ số p95
│
├── db/                                  # Nguồn sự thật cơ sở dữ liệu (schema: wcs)
│   ├── migrations/                      # SQL migrations (000001, 000002, 000003...)
│   └── query/                           # Truy vấn *.sql cho sqlc
│
├── docs/                                # Đặc tả kiến trúc, DBML & sơ đồ trực quan HTML
│
├── internal/                            # Toàn bộ mã nguồn ứng dụng (không export ra ngoài repo)
│   ├── domain/                          # [VÒNG 1] Pure Go entities, state machine & domain errors
│   │   ├── job.go                       # ExecutionJob, Movement, Step, Command, trạng thái & resume_state
│   │   ├── map.go                       # Site, OperationalArea, MapVersion, SubMap, Node, Edge, Binding
│   │   ├── device.go                    # Device, Capability, DeviceRuntime, LoadUnitRuntime
│   │   ├── lease.go                     # ResourceLease, FencingToken, StationFlow
│   │   └── errors.go                    # Domain sentinel errors (PLAN_REQUIRED, STALE_TOKEN, ...)
│   │
│   ├── ports/                           # [VÒNG 2] Consumer-side interfaces (Dependency Inversion)
│   │   ├── repositories.go              # MapRepo, ExecutionRepo, DeviceRepo, LeaseRepo, InboxOutboxRepo
│   │   ├── tx.go                        # TxManager (giao dịch nguyên tử PostgreSQL)
│   │   ├── device_adapter.go            # DeviceAdapter (SendCommand, Cancel, QueryState, SubscribeEvents)
│   │   ├── workflow.go                  # WorkflowPlanner & DispatchStrategy plugin interfaces
│   │   └── event_bus.go                 # OutboxPublisher & RealtimeBroadcaster
│   │
│   ├── mapspace/                        # [VÒNG 3 · Module 02] Map & Location Binding
│   │   ├── service.go                   # CRUD bản đồ nháp (DRAFT), Validate trước Publish
│   │   └── binding.go                   # Auto-match location_bindings, xuất danh mục Location cho WMS
│   │
│   ├── execution/                       # [VÒNG 3 · Module 03] Execution Engine (Single Writer)
│   │   ├── engine.go                    # 3 giao dịch nguyên tử: Chấp nhận -> Cấp quyền -> Xử lý phản hồi
│   │   ├── handover.go                  # Điều phối station_flows & handover_events hai phía
│   │   └── reconciliation.go            # Mở/đóng reconciliation_cases & khóa tài nguyên khi thiếu chứng cứ
│   │
│   ├── workflow/                        # [VÒNG 3 · Module 04] Versioned Workflow Plugins
│   │   ├── registry.go                  # Đăng ký workflow theo (workflow_code, workflow_version)
│   │   ├── tower_v1.go                  # DirectStoragePlanner cho Tháp M1 (EXPLICIT_PLAN / double-deep)
│   │   ├── shuttle_v1.go                # (Sau M1) Lập bước đa tầng Shuttle + Thang nâng
│   │   └── amr_v1.go                    # (Sau M1) Lập bước sàn AMR (DIRECT / FLEET_MANAGER)
│   │
│   ├── traffic/                         # [VÒNG 3 · Module 05] Scheduler, Lease & Pathfinding
│   │   ├── scheduler.go                 # Chọn máy theo capability, xin lease, ghi step_waits
│   │   ├── strategy.go                  # Các DispatchStrategy theo operational_areas.workflow_strategy
│   │   ├── pathfinder.go                # (Sau M1) A*/Dijkstra trên đồ thị nodes/edges/topology_links
│   │   └── deadlock.go                  # (Sau M1) Phát hiện traffic_blockers & phát lệnh is_unloop
│   │
│   ├── device/                          # [VÒNG 3 · Module 06] Device Management & Runtime
│   │   ├── registry.go                  # Quản lý danh mục thiết bị, kiểm tra capability & mode SIM/REAL
│   │   └── runtime.go                   # Cập nhật device_runtime, load_unit_runtime & bắt online_ill_type
│   │
│   ├── monitoring/                      # [VÒNG 3 · Module 08] Recovery, Abnormals & Telemetry
│   │   ├── recovery.go                  # RecoverOnStartup đối chiếu lệnh/khay/lease sau restart
│   │   ├── abnormal.go                  # Gom lặp sự cố (abnormals) & phân tách ACKED vs RESOLVED
│   │   └── telemetry.go                 # Ghi device_events & tổng hợp chỉ số p95
│   │
│   ├── integration/                     # [VÒNG 4 · Module 01] Inbound Adapters (Northbound)
│   │   ├── http/                        # REST API server, handlers, DTO, middleware OIDC/JWKS RBAC
│   │   ├── kafka/                       # Consumer (wms.job.commands) & Outbox Worker (wcs.job.events)
│   │   └── ws/                          # Kênh giám sát 2D/3D chỉ đọc (MQTT WS / WebSocket)
│   │
│   ├── gateway/                         # [VÒNG 4 · Module 07] Outbound Device Adapters (Southbound)
│   │   ├── grpc_adapter.go              # Unified Device Gateway client
│   │   ├── registry.go                  # Transport selection and mode isolation
│   │   └── http_hub.go                  # Compatibility HTTP client
│   │
│   ├── infra/                           # [VÒNG 4] Hạ tầng & Triển khai kỹ thuật
│   │   ├── config/                      # Nạp & validate cấu hình YAML/ENV
│   │   ├── logger/                      # Structured logging (Zap)
│   │   ├── sqlcdb/                      # Mã Go sinh tự động bởi sqlc (không sửa tay)
│   │   ├── postgres/                    # Triển khai ports.*Repository & TxManager bọc sqlcdb
│   │   ├── redis/                       # Cache tùy chọn (không dùng cấp quyền tài nguyên)
│   │   └── broker/                      # Kết nối Kafka / MQTT client
│   │
│   └── initialize/                      # [COMPOSITION ROOT] Lắp ráp DI thủ công & lifecycle shutdown
│       └── app.go
│
├── docker-compose.yml                   # Hạ tầng local (PostgreSQL 16 + TimescaleDB, Redis)
├── sqlc.yaml                            # Cấu hình sinh code sqlc
└── go.mod
```

> **Ghi chú hiện trạng:** Các thư mục ghi *(Sau M1)* và *(Phần cứng thật)* là phần mở rộng theo lộ trình; hiện tại mã nguồn đã có sẵn khung `domain`, `ports`, `execution`, `workflow`, `integration`, `gateway`, `infra/config`, `infra/sqlcdb` và `initialize`.

---

## 3. Kế thừa & Khắc phục so với `traffic_control_banana`

| Khía cạnh ở `traffic_control_banana` | Đánh giá Clean Architecture | Cách chuẩn hóa trong `warehouse_wcs` |
| :--- | :--- | :--- |
| `cmd/server` + `internal/initialize` (Manual DI) + `sqlc` | **Tốt — Kế thừa** | Giữ nguyên DI thủ công rõ ràng, không dùng framework DI ẩn. |
| Chia tầng phẳng `controller / service / repo / dto / response` | **Chưa tối ưu — Dễ phình God-service** (`orchestrator.go` ~3000 dòng) | Chia vòng 3 theo **6 module nghiệp vụ có ranh giới rõ** (`mapspace`, `execution`, `workflow`, `traffic`, `device`, `monitoring`). |
| `service/{shuttle,amr,lifter,conveyor}` trộn nghiệp vụ & thiết bị | **Rò rỉ phần cứng vào lõi** | Tách sạch: bước trung tính ở `execution` / `workflow`, giao thức hãng nằm trong ứng dụng `device_gateway/`. |
| `database/`, `messaging/`, `config/`, `logger/` nằm ngang hàng `domain/` | **Mờ ranh giới hạ tầng** | Gom toàn bộ hạ tầng vào `internal/infra/`, chỉ tương tác với lõi qua `internal/ports/`. |
| `map_state` chứa cả `kafka_consumer.go` | **Trộn transport với state** | Tách toàn bộ HTTP/Kafka/WS vào `internal/integration/`; `mapspace/` chỉ giữ nghiệp vụ bản đồ. |
| `cmd/cli/` có ~18 lệnh debug tạm (`check_db`, `check_loc`, `test_insert`...) | **Rối công cụ vận hành** | Giữ gọn 3 tool cốt lõi trong `cmd/tools/` (`migrate`, `seed_tower_m1`, `mock_wms`) + `cmd/simulator/` độc lập; kiểm chứng bằng `go test`. |

---

## 4. Tài liệu kiến trúc (`docs/`)

- **Tài liệu tổng hợp đầy đủ (Kiến trúc + CSDL + Từ điển 35 bảng / 402 cột):** [WCS_ARCHITECTURE_AND_DATABASE_SPEC.md](docs/WCS_ARCHITECTURE_AND_DATABASE_SPEC.md)
- [00_OVERALL_ARCHITECTURE.html](docs/00_OVERALL_ARCHITECTURE.html) — Sơ đồ tổng thể 4 tầng (WMS ↔ Contract v1 ↔ Go WCS ↔ Thiết bị)
- [01_SYSTEM_ARCHITECTURE.md](docs/01_SYSTEM_ARCHITECTURE.md) ([HTML](docs/01_SYSTEM_ARCHITECTURE.html)) — Kiến trúc nội bộ 8 module & 3 giao dịch
- [02_DATABASE_DESIGN.md](docs/02_DATABASE_DESIGN.md) · [02_DATABASE_ERD.dbml](docs/02_DATABASE_ERD.dbml) · [02_DATABASE_ERD.html](docs/02_DATABASE_ERD.html) — Thiết kế CSDL (35 bảng đích / 25 bảng migration)
- [03_WMS_WCS_CONTRACT.md](docs/03_WMS_WCS_CONTRACT.md) — Hợp đồng Bắc hướng chuẩn Contract v1 & Auth OIDC/JWKS
- [04_EXECUTION_WORKFLOW_RECOVERY.md](docs/04_EXECUTION_WORKFLOW_RECOVERY.md) — Máy trạng thái, bàn giao & phục hồi sự cố
- [05_GATEWAY_AND_SIMULATOR.md](docs/05_GATEWAY_AND_SIMULATOR.md) — `DeviceAdapter` & mô hình Simulator độc lập
- [06_IMPLEMENTATION_ROADMAP.md](docs/06_IMPLEMENTATION_ROADMAP.md) — Lộ trình 4 mốc triển khai & nghiệm thu
- [07_BANANA_MEGVII_REVIEW.md](docs/07_BANANA_MEGVII_REVIEW.md) · [08_MEGVII_FIELD_REVIEW.md](docs/08_MEGVII_FIELD_REVIEW.md) · [09_STEEL_PLATE_M1.md](docs/09_STEEL_PLATE_M1.md)

---

## 5. Chạy nhanh môi trường phát triển (Tower M1 Simulator)

```powershell
# 1. Khởi động PostgreSQL 16 + TimescaleDB (:5435) và Redis (:6380)
docker compose up -d wcs_postgres wcs_redis

# 2. Chạy migration hiện hành + kích hoạt TimescaleDB hypertable
go run ./cmd/tools/migrate -config configs/local.yaml

# 3. Seed kho demo Tower M1 (40 ô double-deep + Buffer + Handoff + LIFTER-M1 + LU-A/LU-B)
go run ./cmd/tools/seed_tower_m1 -config configs/local.yaml

# 4. Chạy server WCS (:8090)
go run ./cmd/server -config configs/local.yaml

# 5. Ở terminal khác, bắn lệnh xuất ô sâu D2 bị chắn D1 bằng mock_wms
go run ./cmd/tools/mock_wms -load LU-B -from M1-A-L03-D2 -to M1-HANDOFF-01
```

## 6. Chạy kiểm thử tự động (Unit + Live E2E)

```powershell
$env:WCS_TEST_DSN = "postgres://wcs:wcs_dev_password@localhost:5435/warehouse_wcs?sslmode=disable&search_path=wcs,public"
go test -v ./...
```

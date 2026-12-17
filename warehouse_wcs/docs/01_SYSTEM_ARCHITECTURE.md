# 01. Kiến trúc điều phối warehouse_wcs

[Tổng quan](00_OVERALL_ARCHITECTURE.html) · [Sơ đồ kiến trúc WCS](01_SYSTEM_ARCHITECTURE.html) · [Thiết kế CSDL](02_DATABASE_DESIGN.md) · [ERD (35/25 bảng)](02_DATABASE_ERD.html) · [Contract v1](03_WMS_WCS_CONTRACT.md) · [Lộ trình](06_IMPLEMENTATION_ROADMAP.md)

**Tower M1 là mốc nghiệm thu đầu tiên.** WMS chọn khay, giữ chỗ, quản lý tồn và xác nhận xuất. WCS quản lý bản đồ, điều phối vận chuyển và đối soát vị trí vật lý. Hai bên dùng database riêng. Một ứng dụng Go chứa tám nhóm trách nhiệm. Một nhóm có thể nằm trong nhiều package và chưa cần tách thành dịch vụ.

| Phạm vi | Trạng thái |
|---|---|
| Có trong mã nguồn | [Khởi tạo](../internal/initialize/app.go) đăng ký DirectStoragePlanner và VirtualTowerAdapter cùng tiến trình, gọi RecoverOnStartup và phục vụ [REST API](../internal/integration/http_server.go). Có đường xử lý lease, command và outbox trong PostgreSQL. |
| Cần hoàn thiện và nghiệm thu M1 | Lý do chờ, xử lý kết quả đồng thời, bàn giao hai phía, mô phỏng độc lập và phục hồi khi chưa rõ khay đang ở đâu. |
| Sau M1 | Tích hợp Kafka và WMS thử nghiệm. Mở rộng Shuttle, điều phối nhiều xe, bản đồ đa tầng, theo dõi hiệu suất và adapter hãng theo hợp đồng đã kiểm chứng. |

## 1. Bốn Nguyên Tắc Nền Tảng

1. **Tách rạch ròi 4 vai trò:**
   - **WMS Steel Plate (NestJS):** Quản lý **Hàng hóa, Tồn kho, `Location` và Job. Chọn khay, giữ chỗ và gửi danh sách movement theo [hợp đồng v1](03_WMS_WCS_CONTRACT.md)**.
   - **WCS (Go):** Quản lý **Bản đồ không gian, Vận chuyển hàng, Điều phối thiết bị và Phục hồi sự cố**.
   - **Thiết bị (Shuttle / Lifter / AMR / PLC / Simulator):** Thực thi lệnh vật lý và báo cáo trạng thái.
   - **Frontend (Next.js):** Cổng giao diện chung cho cả WMS và WCS (ghép lớp tồn kho WMS + lớp bản đồ/xe WCS bằng site_id và location_id dạng chuỗi).
2. **Go Modular Monolith (8 module trong một tiến trình Go):**
   - Toàn bộ 8 module chạy trong 1 binary Go duy nhất giao tiếp qua Go interface (không tốn chi phí mạng nội bộ).
   - Khi mở rộng nhiều nhà máy hoặc mạng PLC cô lập, chỉ cần tách riêng module **`07. Device Gateway`** ra làm agent đặt tại hiện trường sau khi kiểm thử độ trễ và phục hồi kết nối.
3. **WCS tự làm chủ không gian vận hành (Bỏ Debezium CDC):**
   - WCS sở hữu Master data của `sub_maps`, `nodes`, `edges`, `stations`, `devices` và bảng cầu nối **`location_bindings (external_location_id + map_version_id ↔ access_node_id / plc_slot)`**.
   - Kho tháp nâng cố định (như Steel Plate Tower M1) dùng địa chỉ trực tiếp (`plc_slot / level / side / depth`) trên `location_bindings` mà **không bắt buộc vẽ lưới `Node/Edge` phức tạp như kho Shuttle**.
4. **3 cấp thực thi gọn (`ExecutionJob → Step → Command`):**
   - Bỏ tầng trung gian `Task` để state machine và cơ chế khôi phục sau restart đơn giản, bền vững hơn (tương đương `task → step → command` của Megvii `tes`).

---

## 2. Kiến Trúc 8 Module Bên Trong `warehouse_wcs`

Các module dưới đây mô tả thiết kế đích. Chỉ Execution Engine được quyết định chuyển trạng thái thực thi. Gateway chuyển bằng chứng về engine, giao diện đọc trạng thái đã ghi nhận.

| # | Module | Trách nhiệm | Ranh giới | Bảng trọng tâm (ERD đích) |
|---|---|---|---|---|
| 01 | Integration | Xác thực phạm vi kho, chuẩn hóa yêu cầu, chống lặp qua inbox và xuất sự kiện theo execution_id. | REST và Kafka dùng chung trình xử lý. | [`wcs_inbox`](02_DATABASE_ERD.html?schema=target#wcs_inbox) |
| 02 | Map & Binding | Ánh xạ location_id sang địa chỉ vật lý theo kho và phiên bản bản đồ. | Job giữ phiên bản đã nhận. `resource_key` dùng mã vật lý bất biến (`physical_slot_ref`, `device.sn`, `station.code`); publish V2 bị chặn nếu đổi mã vật lý của ô đang có job chạy. | [`location_bindings`](02_DATABASE_ERD.html?schema=target#location_bindings) |
| 03 | Execution | Quản lý Job → Step → Command, phụ thuộc, bàn giao, hủy và đối soát. | Ghi kết quả, vị trí khay và outbox trong cùng giao dịch khi chuyển trạng thái. | [`execution_jobs`](02_DATABASE_ERD.html?schema=target#execution_jobs) |
| 04 | Workflow | Lập bước có phiên bản từ các movement được phép. | Không tự thay khay hoặc ô đệm đã giữ. | [`step_dependencies`](02_DATABASE_ERD.html?schema=target#step_dependencies) |
| 05 | Scheduler & Traffic | Chọn máy và lối vào qua plugin `DispatchStrategy` (theo `operational_areas.workflow_strategy`), xin lease, ghi lý do chờ. Sau M1 bổ sung quy hoạch đường, giữ đoạn và phát hiện vòng chờ. | PostgreSQL cấp quyền (`wcs.fencing_token_seq`). Không nhét `if/else` loại kho vào `03. Execution`. Chỉ lập đường trong vùng do WCS điều phối. | [`step_waits`](02_DATABASE_ERD.html?schema=target#step_waits) |
| 06 | Device Management | Duy trì danh mục, capability, trạng thái máy và vị trí khay quan sát được. | Báo mâu thuẫn cho 03. Sổ tồn thuộc WMS. | [`load_unit_runtime`](02_DATABASE_ERD.html?schema=target#load_unit_runtime) |
| 07 | Device Gateway | Gửi, hủy, truy vấn và nhận sự kiện qua [DeviceAdapter](../internal/ports/device_adapter.go). | Ánh xạ riêng mã trạng thái theo hãng, phiên bản và ngữ cảnh. | [`command_receipts`](02_DATABASE_ERD.html?schema=target#command_receipts) |
| 08 | Monitoring & Recovery | Đối chiếu thiết bị, lịch sử, cảnh báo và thời gian chờ. | Đề xuất kết quả cho 03. Xác nhận đã đọc cảnh báo không tự đóng sự cố. | [`reconciliation_cases`](02_DATABASE_ERD.html?schema=target#reconciliation_cases) |
| DB | PostgreSQL · `wcs` | Ghi trạng thái thực thi, outbox và khóa quyền sử dụng tài nguyên trong cùng giao dịch. | Chỉ chủ sở hữu hợp lệ được nhả tài nguyên; TTL hết hạn chưa chứng minh máy rảnh. | [`resource_leases`](02_DATABASE_ERD.html?schema=target#resource_leases) |

### Ba giao dịch của một lần chuyển khay

1. **01 · Chấp nhận kế hoạch:** Chống lặp trong `wcs_inbox`, cố định `map_version_id`, lưu `execution_jobs`, `execution_movements`, `steps`, `step_dependencies` và sự kiện `execution.accepted` trong cùng một giao dịch. Cùng `event_id` nhưng khác `payload_hash` phải bị từ chối và đẩy sang `wcs_dlq`.
2. **02 · Cấp quyền trước khi gửi:** Khóa bước, kiểm tra trạng thái job và cấp `resource_leases` (hoặc ghi lý do chờ vào `step_waits`). Ghi bản ghi `commands` ở trạng thái `DISPATCHING` rồi commit trước khi gọi `DeviceAdapter`; khi gửi lại phải giữ nguyên `command ID`.
3. **03 · Xử lý phản hồi:** Kiểm tra thiết bị, mã lệnh và `receipt_key`, lưu bằng chứng vào `command_receipts` rồi cập nhật `commands`, `steps`, `load_unit_runtime`, `job_transitions` và `wcs_outbox` trong cùng một giao dịch. Thiếu bằng chứng hoặc mâu thuẫn thì mở `reconciliation_cases` và giữ nguyên tài nguyên.

### Luồng Tower M1 và các điểm phải kiểm chứng

[Thiết kế riêng cho kho thép tấm](09_STEEL_PLATE_M1.md) · [Thử chuyển mức và xuất khay](09_STEEL_PLATE_M1.html). M1 dùng địa chỉ kệ trực tiếp. Mức kệ độc lập với tầng nhà.

1. Steel Plate giữ khay, nguồn, đích, ô đệm và cổng. Với EXPLICIT_PLAN, WCS kiểm tra movement và binding. Nếu GOAL_BASED cần dời khay phụ ngoài quyền đã cấp, trả PLAN_REQUIRED trước khi phát lệnh.
2. Scheduler phân biệt máy bận, thiếu adapter và tài nguyên bị giữ. Ghi mã lý do, step, tài nguyên, thời điểm bắt đầu và kết thúc mỗi đợt chờ. Quét lặp cùng lý do không đặt lại đồng hồ. Chỉ mở cảnh báo khi thiếu cấu hình hoặc vượt ngưỡng nghiệp vụ.
3. Ghi lease và command trước khi gọi adapter. Tách trạng thái truyền tin khỏi kết quả thực thi. Kết quả đồng thời chỉ được tạo một lần chuyển trạng thái có hiệu lực. ACK muộn không được đảo ngược kết quả. Khi kết quả mâu thuẫn, lưu bằng chứng và đối soát.
4. Với bàn giao giữa hai thiết bị, station_flows liên kết khay với step gửi và nhận. Theo dõi giờ đến và hoàn tất từng bên. Thiếu bằng chứng nhận thì giữ cổng. Với cổng giao người, WMS xác nhận lấy khay riêng theo [quy trình M1](04_EXECUTION_WORKFLOW_RECOVERY.md).
5. Sau restart, đối chiếu command key, thiết bị, khay và lease. Nếu chưa rõ kết quả, giữ tài nguyên liên quan, không tự gửi lại thao tác vật lý. Thử với simulator vẫn chạy khi tiến trình WCS dừng.

### Quyền điều phối theo vùng

| Chế độ | Quyền và nghĩa vụ |
|---|---|
| DIRECT | WCS chọn máy và điều phối tài nguyên trong vùng được giao. Thiết bị báo trạng thái và bằng chứng thực thi. |
| FLEET_MANAGER | WCS giao mục tiêu cho bộ điều phối hãng. Hãng quyết định xe và đường trong vùng. Hợp đồng phải xác định điểm bàn giao, cách truy vấn, hủy và phục hồi. |
| SIM | Dùng adapter giả lập, tách dữ liệu và kết nối khỏi hiện trường. M1 cần thử cả mất phản hồi và restart. |

Mỗi vùng chỉ có một bên cấp quyền di chuyển. [Khảo sát Megvii](08_MEGVII_FIELD_REVIEW.md) tìm thấy dữ liệu điều hướng, nhiệm vụ và bàn giao ở TES. Chưa xác nhận Hub-Connecter tự điều phối đội xe. Chỉ chọn điểm tích hợp sau khi kiểm chứng hợp đồng đúng phiên bản và trace một nhiệm vụ trên môi trường thử.

## 3. Cấu trúc thư mục đích

Cây này gồm cả package dự kiến. Hiện một phần lập lịch và phục hồi nằm trong [engine.go](../internal/execution/engine.go).

```text
D:\Projects\warehouse_wcs\
├── cmd/
│   ├── simulator/                    # Tiến trình mô phỏng giữ trạng thái độc lập
│   ├── server/main.go                # Entry point chính (gọi initialize.Run)
│   └── tools/
│       ├── migrate/                  # Chạy SQL migrations
│       ├── seed_tower_m1/            # Seed kho demo Tower M1 (40 locations + Virtual Lifter)
│       └── mock_wms/                 # CLI bắn job test độc lập không cần NestJS WMS
├── configs/
│   ├── local.yaml                    # Postgres, TimescaleDB, Redis, Kafka, MQTT
│   └── scenarios/                    # File JSON kịch bản test cho Simulator
├── db/
│   ├── migrations/                   # SQL migrations cho schema wcs
│   └── query/                        # File *.sql cho sqlc
├── docs/                             # Tài liệu thiết kế + sơ đồ HTML/DBML
└── internal/
    ├── domain/                       # Pure Go entities (Job, Step, Command, Device, Map, LoadUnit)
    ├── ports/                        # Consumer-side interfaces (Repos, EventBus, DeviceAdapter)
    ├── integration/                  # 01. Kafka inbox/outbox, REST API, WebSocket
    ├── mapspace/                     # 02. Warehouse ref, SubMap, Node, Edge, LocationBinding, MapState
    ├── execution/                    # 03. Execution Engine (Job -> Step DAG -> Command, StationFlow)
    ├── workflow/                     # 04. Versioned Go workflows (tower_v1, shuttle_v1, amr_v1)
    ├── traffic/                      # 05. Scheduler, Pathfinding (Dijkstra/A*), ResourceLease, Unloop
    ├── device/                       # 06. Device Registry, Capability, Runtime & LoadUnit State
    ├── gateway/                      # 07. Adapters (tcp, mqtt, modbus, s7) + simulator/
    ├── monitoring/                   # 08. Telemetry writer (TimescaleDB), Alarms, Startup Recovery
    ├── infra/                        # sqlc generated DB, Redis, Kafka, EMQX, Zap logger
    └── initialize/                   # Composition Root (DI wiring thủ công)
```

---

## 4. Nguồn dữ liệu và truyền thông

| Thành phần | Vai trò |
|---|---|
| PostgreSQL | Trạng thái thực thi, resource_leases, vị trí khay, inbox, outbox, sự kiện và cảnh báo. Chỉ chủ sở hữu hợp lệ được nhả tài nguyên. TTL hết hạn chưa chứng minh máy rảnh. |
| Go RAM và Redis tùy chọn | Cache bản đồ và heartbeat có thể tái tạo. Lỗi đọc cache không cấp quyền dùng máy. |
| REST và Kafka | M1 dùng REST. Khi tích hợp Kafka, nhận wms.job.commands và trả wcs.job.events, cùng khóa execution_id. Dùng event_id và sequence để phát hiện trùng hoặc thiếu sự kiện. |
| MQTT và TimescaleDB tùy chọn | Chọn giao thức theo adapter. Chỉ bổ sung lưu trữ chuỗi thời gian khi cần truy vấn lịch sử lớn. |

[Migrations](../db/migrations) phản ánh schema thực thi hiện hành (**25 bảng · 62 FK**, xem [ERD hiện hành](02_DATABASE_ERD.html?schema=current)). [DBML](02_DATABASE_ERD.dbml) và [Thiết kế CSDL](02_DATABASE_DESIGN.md) mô tả thiết kế đích (**35 bảng · 77 FK**, xem [ERD đích](02_DATABASE_ERD.html?schema=target)). Thay đổi tài liệu không tạo bảng hoặc cột trong database.

## 5. Đo hiệu quả trước khi đổi thuật toán

Giữ cùng bản đồ, tập đơn và seed. Thử các tỷ lệ đơn có khay chắn 0%, 25% và 50%. Báo p95 chờ cấp máy, p95 chờ bàn giao, số lần đảo khay, khay bàn giao mỗi giờ mô phỏng và số đơn còn chờ. Khi thêm Shuttle, đo quãng đường rỗng và ghi quan hệ xe chờ tài nguyên để tái hiện vòng chờ. Loại phương án gây cấp trùng, mất dấu khay hoặc kết sổ sai.

Dùng [ca hồi quy Banana](07_BANANA_MEGVII_REVIEW.md) và [ma trận kiểm thử Megvii](08_MEGVII_FIELD_REVIEW.md) làm đầu vào cho nghiệm thu.

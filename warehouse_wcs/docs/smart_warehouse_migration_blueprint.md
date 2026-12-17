# Kế Hoạch Hoạch Định Kiến Trúc Chuẩn & Lộ Trình Chuyển Hóa (Thủ Công → Tự Động)

> **Mục tiêu:** Xây dựng một nền tảng kho thống nhất gồm **NestJS WMS** (tái cấu trúc từ `D:\Projects\warehouse_steel_plate`) và **Go WCS** (chương trình điều phối thiết bị mới học hỏi từ kiến trúc Megvii Hetu), cho phép **vận hành thủ công ngay lập tức** và **cắm thiết bị tự động (Shuttle / Tháp thép tấm / PLC) theo từng giai đoạn** mà không phải đập bỏ hay gián đoạn hệ thống đang chạy.
>
> **Sơ đồ trực quan đi kèm:** [smart_warehouse_migration_roadmap.html](smart_warehouse_migration_roadmap.html)

---

## 1. Nguyên Tắc Cốt Lõi: "Manual-First, Auto-Ready"

Để một kho vừa chạy **Thủ công (Manual)** được, vừa nâng cấp lên **Tự động (Automated)** khi ráp thiết bị (và có thể **chuyển nóng về Thủ công** khi xe/PLC bảo trì), kiến trúc phải tuân thủ **3 nguyên tắc cứng**:

1. **WMS chỉ làm việc với `location_code` (không biết `Node` hay `PLC`):**
   - Mọi nghiệp vụ tồn kho, vật tư, khay/pallet, phân bổ vị trí (`DoubleDeepPlanner`, FIFO) chỉ phụ thuộc vào `Location` (`location_code`, `level_number`, `side_code`, `depth`).
2. **Mọi lệnh di chuyển đi qua 1 cổng duy nhất (`JobExecutionPort`):**
   - Khi WMS tạo một `Job` (`INBOUND / OUTBOUND / TRANSFER`), WMS gọi qua interface `JobExecutionPort` và định tuyến theo chế độ vận hành của kho/khu (`execution_mode`):
     - `MANUAL` → **`ManualExecutor`**: Tạo tác vụ cho công nhân xác nhận trên Web/PDA.
     - `SIMULATION` → **`GoWcsExecutor`** (gửi sang Go WCS chạy `gateway/simulator`).
     - `AUTO` → **`GoWcsExecutor`** (gửi sang Go WCS điều khiển xe Shuttle / Thang máy / PLC thật).
3. **WCS giữ toàn bộ bản đồ thiết bị & bảng cầu nối `LocationBinding`:**
   - Khi chưa có thiết bị: không cần cài Go WCS.
   - Khi bắt đầu ráp thiết bị: cài Go WCS, vẽ bản đồ `SubMap → Node → Edge` và map `location_code ↔ access_node_id / plc_slot` trong `LocationBinding`, rồi bật cờ `execution_mode = AUTO` cho kho đó.

---

## 2. Thiết Kế Ranh Giới Dữ Liệu Chuẩn

### 2.1. Phía NestJS WMS (`wms_db` — nâng cấp từ `warehouse_steel_plate`)
Những điều chỉnh **tối thiểu, tương thích ngược 100%** trên `schema.prisma` hiện tại:

```prisma
model Warehouse {
  // ... giữ nguyên các cột cũ
  execution_mode String @default("MANUAL") @db.VarChar(32) // MANUAL | SIMULATION | AUTO
  wcs_endpoint   String? @db.VarChar(255)                  // URL của Go WCS nếu chạy AUTO/SIM
}

model Location {
  // ... giữ nguyên các cột cũ
  depth   Int     @default(1) @db.SmallInt                 // Độ sâu logic (1 = near, 2 = deep...)
  node_id String? @unique @map("node_id")                  // Đổi thành nullable (deprecated dần)
  node    Node?   @relation(fields: [node_id], references: [id], onDelete: SetNull) // BỎ Cascade!

  @@unique([warehouse_id, code])                           // Khóa nối nghiệp vụ chuẩn sang Go WCS
}
```

- **Giữ nguyên hoàn toàn ở WMS:** `Account/Role/Permission/Menu` (Auth), `Warehouse`, `Tower` (hoặc tổng quát dần thành `StorageUnit`), `Zone` (StorageZone), `Location`, `Material_grade`, `Material`, `Material_specification`, `Tray_type`, `Tray`, `Sheet_remnant`, `Tray_movement`, `Tray_stock_transaction`, `Job`, `Notification`.
- **Không phát triển thêm vào WMS:** `WarehouseElevation`, `Node`, `Direction_group`, `Tower.plc_ip_address` (giữ nguyên để app Steel Plate cũ chạy ổn định, mọi tính năng bản đồ/thiết bị mới làm bên **Go WCS**).

### 2.2. Phía Go WCS (`wcs_db` — PostgreSQL + TimescaleDB + Redis)
Tinh gọn từ 62 bảng của Megvii `tes` + 3 bảng `hub_connecter` xuống còn **12 bảng cốt lõi** gọn gàng, dễ bảo trì:

| Nhóm | Bảng trong `wcs_db` | Vai trò (tương ứng Megvii Hetu) |
| :--- | :--- | :--- |
| **Bản đồ không gian** | `sub_maps` | Các tầng / khu bản đồ (`map_id`, `floor_no`, kích thước, `version`). |
| | `nodes` | Đỉnh đồ thị (`x, y, z`, `point_type`, `rail_type: 1 mẹ / 2 con`, `no_rotate`, `charge_point`). |
| | `edges` | Cạnh có hướng (`from_node_id → to_node_id`, thẳng/Bézier, `max_velocity`, giới hạn tải trọng). |
| | `stations` | Thang máy (`is_elevator`, `peer_station_id`), băng tải, cổng Handoff (`carry_mode`). |
| | `traffic_zones` | Vùng giới hạn số xe (`limit_cars`) và vùng an toàn (`safe_area`). |
| **Cầu nối WMS** | **`location_bindings`** | **Ánh xạ `(warehouse_code, location_code)` ↔ `(sub_map_id, access_node_id, approach_dir, station_id, plc_slot)`.** |
| **Thiết bị** | `devices` | Hợp nhất `robot` + `hub_connecter.device` (`sn`, `device_type`, `ip:port`, `protocol: TCP/MQTT/MODBUS/S7`, `mode: REAL/SIM`, `online_state`, `current_node_id`, `battery`). |
| **Điều phối** | `wcs_jobs` | Bản sao nhẹ của Job từ WMS (`external_job_id`, `from_location_code`, `to_location_code`, `status`). |
| | `wcs_steps` | Các bước nguyên tử dạng DAG (`step_type`, `dep_step_id`, `assigned_device_id`, `priority`, `status`). |
| | `wcs_commands` | Lệnh cụ thể phát xuống thiết bị/PLC (`cmd_type`, `payload`, `send_status`, `response`). |
| **Dẫn đường** | `navi_states` | Trạng thái dẫn đường (`device_id`, `plan`, `reserve`, `block`, `avoid_path`) — khóa nóng đặt trên **Redis** để đạt tốc độ < 1ms. |
| **Time-Series** | `device_telemetry` *(Hypertable TimescaleDB)* | Lưu lịch sử tọa độ `(x, y, floor)`, tốc độ, pin, lỗi mỗi giây phục vụ phát lại quỹ đạo (thay hoàn toàn InfluxDB). |

---

## 3. Hợp Đồng Giao Tiếp Chuẩn (NestJS WMS ↔ Go WCS)

Hai chương trình giao tiếp **100% qua API/Event bằng `location_code`** (không dùng chung DB):

### 3.1. WMS → Go WCS: Tạo lệnh di chuyển
```http
POST /api/v1/wcs/jobs
Content-Type: application/json
```
```json
{
  "job_id": "9f1c2a10-...",
  "warehouse_code": "WH-THACO-01",
  "job_type": "OUTBOUND",
  "tray_code": "TRAY-001",
  "from_location_code": "F3-R02-C05",
  "to_location_code": "HANDOFF-01",
  "priority": 10,
  "idempotency_key": "job-9f1c2a10-v1"
}
```

### 3.2. Go WCS → WMS: Webhook báo tiến độ
```http
POST /api/v1/wms/integrations/wcs-callback
Content-Type: application/json
```
```json
{
  "job_id": "9f1c2a10-...",
  "status": "ACCEPTED | PICKED | IN_TRANSIT | COMPLETED | FAILED",
  "tray_code": "TRAY-001",
  "current_location_code": "HANDOFF-01",
  "device_sn": "SHUTTLE-03",
  "error_code": null,
  "error_message": null,
  "timestamp": "2026-12-16T09:30:00Z"
}
```
- Khi nhận `PICKED`: WMS đổi `tray.status = IN_TRANSIT`, giải phóng ô nguồn.
- Khi nhận `COMPLETED`: WMS cập nhật `tray.location_id`, `locations.is_occupied`, và ghi `tray_stock_transactions`.
- Khi nhận `FAILED`: WMS tạo `Notification` cảnh báo vận hành, cho phép chọn **Thử lại** hoặc **Chuyển sang hoàn tất Thủ công**.

### 3.3. WMS → Go WCS: Đồng bộ danh sách Location
- `GET /api/v1/wms/warehouses/:code/locations/export` (chỉ xuất `location_code`, `level_number`, `side_code`, `depth`, `storage_zone_code`) để trang Map Editor của Go WCS hiển thị danh sách ô cần map vào `Node`.

---

## 4. Lộ Trình Chuyển Hóa 4 Giai Đoạn (An Toàn — Không Dừng Kho)

### Giai đoạn 0 — Gỡ nút thắt Schema trong `warehouse_steel_plate` *(1–2 ngày)*
- **Làm gì:**
  1. Tạo 1 Prisma migration: đổi `Location.node_id` thành `String?` + `onDelete: SetNull`, thêm `Location.depth` (mặc định tính sẵn từ `x` và `lifter_x` hiện tại), thêm `@@unique([warehouse_id, code])`, thêm `Warehouse.execution_mode`.
  2. Cập nhật [double-deep-planner.ts](file:///D:/Projects/warehouse_steel_plate/manual-backend/src/modules/jobs/services/double-deep-planner.ts) đọc `slot.depth` thay vì tính từ `slot.x - tower.lifter_x`.
- **Kết quả:** Hệ thống Steel Plate WMS hiện tại chạy y hệt không đổi, nhưng đã **cắt đứt hoàn toàn sự phụ thuộc cứng vào `Node`**.

### Giai đoạn 1 — Chuẩn hóa chế độ Thủ Công (Manual-First) *(1 tuần)*
- **Làm gì:**
  1. Tạo interface `JobExecutionPort` trong `manual-backend/src/modules/jobs/` với 2 implementation ban đầu:
     - `ManualExecutor`: Tạo job ở trạng thái `PENDING` chờ nhân viên quét mã/xác nhận hoàn thành trên Web/PDA.
     - `LegacyTowerExecutor`: Giữ luồng tính `outbound_steps` hiện có cho kho thép tấm.
  2. Cho phép tạo kho mới ở chế độ `MANUAL` mà **không cần vẽ lưới `Node`**.
- **Kết quả:** Mọi kho mới (chưa lắp thiết bị) có thể đưa vào chạy **thủ công ngay lập tức**, ghi nhận tồn kho thật ngay từ ngày đầu.

### Giai đoạn 2 — Dựng Go WCS + Bộ Giả Lập (Simulator) *(2–4 tuần)*
- **Làm gì:**
  1. Khởi tạo dự án `go-wcs` (PostgreSQL + TimescaleDB + Redis + EMQX MQTT) gồm:
     - Module `mapgraph`: CRUD `SubMap / Node / Edge / LocationBinding` + thuật toán **Dijkstra** trên đồ thị có hướng.
     - Module `dispatch` & `navi`: Phân rã `Job → Step DAG`, vòng lặp lập lịch, khóa đoạn đường **Redis `reserve`**, kiểm tra va chạm & `unloop`.
     - Module `gateway/simulator`: Mô phỏng xe Shuttle & Thang máy di chuyển từng nút và bắn tọa độ lên EMQX MQTT.
  2. Viết `GoWcsExecutor` + endpoint `/integrations/wcs-callback` trong NestJS WMS.
- **Kết quả:** Chuyển `execution_mode = SIMULATION` → test trọn vẹn luồng **NestJS WMS ↔ Go WCS ↔ Xe ảo** trên màn hình 2D/3D trước khi có phần cứng.

### Giai đoạn 3 — Cắm Thiết Bị Thật & Vận Hành Hybrid *(Khi ráp thiết bị tại hiện trường)*
- **Làm gì:**
  1. Viết adapter phần cứng thật trong `go-wcs/internal/gateway/` (`shuttle` TCP/MQTT, `modbus` thang máy, `s7` PLC băng tải/tháp).
  2. Map `location_code ↔ node_id / plc_slot` tại hiện trường trong `location_bindings`.
  3. Chuyển kho từ `MANUAL` → `AUTO` (có thể bật dần từng khu vực / từng tháp).
  4. Giữ nút **Fallback về `MANUAL`** trên giao diện quản trị để khi xe/PLC bảo trì, công nhân vẫn nhập/xuất được mà kho không bị tê liệt.

---

## 5. Checklist Kiểm Chứng Trước Khi Chuyển Giai Đoạn

- [ ] **Giai đoạn 0:** Tạo mới 1 `Location` mà `node_id = null` thành công; xóa thử 1 `Node` test thì `Location` vẫn còn nguyên.
- [ ] **Giai đoạn 1:** Một kho `execution_mode = MANUAL` hoàn thành đủ chu trình Nhập → Tồn kho → Xuất trên Web/PDA mà không gọi bất kỳ bảng `Node/Elevation` nào.
- [ ] **Giai đoạn 2:** Tạo `Job` từ NestJS WMS (`SIMULATION`) → Go WCS nhận lệnh, xe ảo chạy trên màn hình 2D qua EMQX MQTT → gọi callback `COMPLETED` → WMS tự cộng/trừ tồn kho chính xác.
- [ ] **Giai đoạn 3:** Chuyển `device.mode` từ `SIM` sang `REAL` cho 1 xe Shuttle / 1 PLC thật mà **không cần sửa 1 dòng code nào ở NestJS WMS**.

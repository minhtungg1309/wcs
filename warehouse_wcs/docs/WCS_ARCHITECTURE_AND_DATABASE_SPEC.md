# TÀI LIỆU PHÂN TÍCH & THIẾT KẾ KIẾN TRÚC HỆ THỐNG WCS VÀ CƠ SỞ DỮ LIỆU (`warehouse_wcs`)

| Thuộc tính | Nội dung |
| :--- | :--- |
| **Dự án** | `warehouse_wcs` — Hệ thống Điều phối & Điều khiển Kho Tự động (Go WCS) |
| **Phiên bản** | `v1.1` — Bản chốt Kiến trúc, CSDL & Từ điển Dữ liệu Chi tiết (35 bảng · 402 cột) |
| **Ngày ban hành** | 16/12/2026 |
| **Phạm vi triển khai** | Mốc 1: Kho Thép Tấm Tower M1 (`DIRECT_STORAGE`, double-deep) · Mở rộng: Shuttle 4D, AMR 2D, kho hỗn hợp |
| **Công nghệ nền tảng** | Go Modular Monolith · PostgreSQL 16 (schema `wcs`) · Kafka · REST · OIDC/JWKS · MQTT/PLC Adapter |
| **Tài liệu trực quan đi kèm** | [00_OVERALL_ARCHITECTURE.html](00_OVERALL_ARCHITECTURE.html) · [01_SYSTEM_ARCHITECTURE.html](01_SYSTEM_ARCHITECTURE.html) · [02_DATABASE_ERD.html](02_DATABASE_ERD.html) · [02_DATABASE_ERD.dbml](02_DATABASE_ERD.dbml) |

---

## 1. Bối Cảnh, Mục Tiêu & Bài Học Kế Thừa

### 1.1. Bài toán thực tế và mục tiêu thiết kế

Trong quá trình xây dựng các hệ thống kho trước đó (kho Shuttle Banana và WMS Kho Thép Tấm), ranh giới nghiệp vụ giữa tầng **quản lý kho (WMS)** và tầng **điều phối thiết bị (WCS)** bị trộn lẫn: màn hình cấu hình kho vừa vẽ lưới tọa độ kỹ thuật (`Node / Direction`) vừa tự sinh ô lưu trữ (`Location`), backend quản lý kho đọc trực tiếp topology và loại thiết bị, hoặc phải đồng bộ bảng chéo qua CDC. Hệ quả là mỗi khi thay đổi layout, đổi hãng thiết bị hoặc áp dụng cho một loại kho khác (thủ công, tháp nâng, shuttle, AMR) đều phải sửa sâu cả hai hệ thống.

Mục tiêu của `warehouse_wcs` là xây dựng **một lõi WCS dùng chung duy nhất** đạt ba tính chất cốt lõi:

1. **Độc lập với mọi WMS (WMS-Agnostic):** Lõi WCS không biết khái niệm tồn kho, lô hàng hay quy cách thép; chỉ giao tiếp qua **Canonical Contract v1** với định danh chuỗi mờ và hộp kín `external_payload`.
2. **Độc lập với mọi mặt bằng (Layout-Agnostic):** Cùng một bộ bảng dữ liệu mô tả được kho thủ công, tháp nâng 0D (`SLOT_ADDRESS`), băng tải 1D (`LINEAR_1D`), lưới Shuttle 2D/3D (`GRID_MM`), sàn AMR tự do (`CONTINUOUS_MM`) và kho hỗn hợp nhiều khu vực.
3. **Độc lập với mọi hãng phần cứng (Device-Agnostic):** Thiết bị thật hay giả lập đều cắm qua cùng giao diện `DeviceAdapter`; hỗ trợ song song vùng do WCS tự lái (`DIRECT`) và vùng giao mục tiêu cho bộ điều phối hãng (`FLEET_MANAGER`).

### 1.2. Phép thử tính tổng quát (3 điểm mở rộng không sửa code lõi)

| Tình huống mở rộng | Việc cần làm | Có phải sửa code lõi WCS? |
| :--- | :--- | :---: |
| **Thêm kho mới / đổi layout** | Khai báo dữ liệu `sites`, `operational_areas`, `sub_maps`, `nodes/edges/stations`, `devices`, `location_bindings` | **Không** |
| **Thêm hãng thiết bị mới** | Viết thêm 1 driver triển khai `DeviceAdapter` (`Transport + Codec`) và đăng ký cấu hình | **Không** |
| **Ghép với WMS khác (Steel Plate, SAP, Odoo...)** | Viết 1 connector mỏng ở lớp biên ánh xạ sang Contract v1 (`SyncLocationCatalog` + Kafka/REST) | **Không** |

### 1.3. Bài học kế thừa từ Banana, Steel Plate và Megvii Hetu

| Nguồn tham chiếu | Bằng chứng / Vấn đề thực tế | Quyết định áp dụng vào `warehouse_wcs` |
| :--- | :--- | :--- |
| **Banana (API + TCS)** | Dispatcher tra trực tiếp node/tầng/loại máy; Redis lock đọc lỗi trả về giống thiếu khóa; đồng bộ chéo tạo vòng phản hồi trễ giữa 2 hệ thống. | Loại bỏ Debezium CDC và bảng `*_projection`. **PostgreSQL là nguồn duy nhất cấp quyền tài nguyên (`resource_leases`)**. Kế thừa thiết kế `inbox/outbox/dlq` có lease worker. |
| **Kho Thép Tấm (WMS)** | `Location` gắn 1–1 vào `Node` vẽ trên bản đồ sàn/tháp; cột `plc_ip_address` nằm trong bảng `Tower` của WMS. | WMS chỉ sinh `Location` logic theo công thức; WCS làm chủ bản đồ vật lý + thiết bị; nối 2 bên qua bảng cầu `location_catalog → location_bindings → binding_access_points`. |
| **Megvii Hetu (TES & Hub)** | TES quản lý `task → step → command`, phụ thuộc `FINISH/EVENT`, bắt tay trạm `t_station_flow`, phát hiện mâu thuẫn khi online lại (`online_ill_type`), gom lỗi `abnormal`, lưu lý do chưa tách bước và dữ liệu mô phỏng `simulation_info`. | Kế thừa trọn bộ cơ chế bằng chứng và đối soát vào 5 bảng M1 (`job_transitions`, `step_waits`, `command_receipts`, `handover_events`, `reconciliation_cases`), `commands.device_seq`, `is_unloop` và `abnormals`. Giữ phương án tích hợp Megvii ở mức kiểm chứng hợp đồng từng phiên bản. |

---

## 2. Kiến Trúc Tổng Thể 4 Tầng & Hợp Đồng WMS ↔ WCS

### 2.1. Mô hình tổng quan (1 Web – 2 Backend – 2 DB)

Hệ thống vận hành theo mô hình **một cổng giao diện Web duy nhất (một lần đăng nhập)**, nhưng phía sau tách rạch ròi **hai backend và hai cơ sở dữ liệu độc lập**:

- **Tầng 1 — Giao diện chung & phân quyền theo kho (Next.js):**
  - *Menu Kho (WMS):* Khai báo kho, tháp/vùng, sinh `Location` logic theo công thức, quản lý vật tư, khay, tồn kho và đơn nhập/xuất → chỉ gọi `/api/wms/*`.
  - *Menu Điều khiển (WCS):* Khai báo thiết bị/PLC, vẽ bản đồ vật lý, gán vị trí (`location_bindings`, hỗ trợ tự khớp theo quy ước mã), kiểm tra sẵn sàng và `Publish` phiên bản bản đồ → chỉ gọi `/api/wcs/*` (hoặc tách thành Web WCS riêng).
  - *Giám sát 2D/3D (Chỉ đọc):* Nhận trạng thái bản đồ, thiết bị và vị trí khay thời gian thực từ WCS (MQTT WS), kết hợp thông tin tồn kho từ WMS theo khóa `location_id` / `load_unit_code`.
- **Tầng 2 — WMS (Quản lý `WHAT`):** Giữ sổ tồn duy nhất, chọn khay, giữ chỗ nghiệp vụ (nguồn, đích, ô đệm, cổng), xác nhận bàn giao xuất hàng. Cổng `JobExecutionPort` cho phép chuyển đổi giữa `ManualExecutor` (kho thủ công/PDA không cần WCS) và `WcsConnector` (kho tự động).
- **Biên giới — Hợp đồng Bắc hướng chuẩn (Contract v1):** 3 cầu nối duy nhất (`SyncLocationCatalog`, `wms.job.commands`, `wcs.job.events`).
- **Tầng 3 — Go WCS (Điều phối `HOW`):** Tiếp nhận lệnh, cố định phiên bản bản đồ, phân rã bước trung tính, cấp máy/khóa tài nguyên qua PostgreSQL, điều khiển thiết bị và phục hồi sau sự cố.
- **Tầng 4 — Thiết bị hiện trường & Bộ mô phỏng (`SIM ↔ REAL`):** `VirtualTower` (tách tiến trình để thử restart), PLC tháp/thang nâng/băng tải (Modbus TCP / Siemens S7), Shuttle 4D (theo hợp đồng hãng đã xác minh) và đội xe AMR/AGV (VDA5050 / Fleet REST).

### 2.2. Hợp đồng Bắc hướng chuẩn (Canonical Contract v1)

#### 2.2.1. Định danh, Envelope và Nguyên tắc Chống trùng
- **Định danh mờ (Opaque String IDs):** `site_id`, `location_id`, `job_id`, `execution_id`, `load_unit_code`, `movement_id` đều là chuỗi (`varchar <= 128`), không ép kiểu UUID của một WMS cụ thể.
- **Envelope chuẩn:** `contract_version` (`1` — chỉ bổ sung trường mới, không đổi nghĩa trường cũ), `event_id` (duy nhất toàn hệ), `event_type`, `occurred_at` (UTC RFC3339), `site_id`, `job_id`, `execution_id`, `payload`. Chiều lệnh dùng `command_version` tăng từ 1; chiều sự kiện phản hồi dùng `sequence` tăng liên tục từ 1 theo từng `execution_id`.
- **Hộp kín `external_payload`:** Mọi dữ liệu đặc thù của WMS (mã đơn hàng, số lô, quy cách thép...) đặt trong `payload.external_payload`. Lõi WCS **không phân tích trường này**, lưu nguyên vào `execution_jobs.external_payload` và trả nguyên lại trong mọi sự kiện `wcs.job.events`.
- **Cùng đường nạp `wcs_inbox` cho REST và Kafka:** Mọi yêu cầu đến từ REST (M1) lẫn Kafka đều đi qua `wcs_inbox` kèm `payload_hash`. Trùng `event_id` + giống hash → bỏ qua (idempotent); trùng `event_id` + khác hash → cách ly sang `wcs_dlq` và mở cảnh báo `abnormals`.

#### 2.2.2. Hai chế độ lập kế hoạch (`planning_mode`)

- **Chế độ A — `GOAL_BASED` (WMS chỉ gửi nguồn → đích):** Áp dụng cho kho tiêu chuẩn hoặc vùng WCS được ủy quyền chọn ô đệm/đường đi. Nếu cần dời khay chắn ngoài phạm vi ủy quyền, WCS từ chối ngay với mã `PLAN_REQUIRED` trước khi phát lệnh vật lý.

```json
{
  "contract_version": 1,
  "event_type": "execution.requested",
  "event_id": "req-101-1",
  "occurred_at": "2026-12-16T03:00:00Z",
  "command_version": 1,
  "site_id": "WH-DEMO-01",
  "job_id": "JOB-101",
  "execution_id": "EXEC-101-1",
  "payload": {
    "execution_attempt": 1,
    "planning_mode": "GOAL_BASED",
    "environment": "SIMULATION",
    "operation_type": "OUTBOUND",
    "priority": 10,
    "load_unit": { "code": "LU-0001", "type": "PALLET", "weight_kg": 850.5, "attributes": {} },
    "from_location_id": "LOC-M1-A-L03-D2",
    "to_location_id": "LOC-M1-HANDOFF-01",
    "external_payload": { "order_no": "SO-2026-001", "batch_code": "LOT-A1" }
  }
}
```

- **Chế độ B — `EXPLICIT_PLAN` (WMS giữ chỗ & gửi chuỗi movement bất biến):** Áp dụng cho Kho Thép Tấm Tower M1 khi xuất khay ở ô sâu D2 cần đảo khay chắn D1 ra ô đệm. WCS xác thực binding, cố định `map_version_id` và thực thi đúng thứ tự mà không tự thay đổi ô đích.

```json
{
  "contract_version": 1,
  "event_type": "execution.requested",
  "event_id": "req-42-1",
  "occurred_at": "2026-12-16T03:00:00Z",
  "command_version": 1,
  "site_id": "10000000-0000-4000-8000-000000000001",
  "job_id": "JOB-42",
  "execution_id": "20000000-0000-4000-8000-000000000001",
  "payload": {
    "execution_attempt": 1,
    "planning_mode": "EXPLICIT_PLAN",
    "environment": "SIMULATION",
    "operation_type": "OUTBOUND",
    "priority": 10,
    "map_revision": 7,
    "load_unit": { "code": "TRAY-B", "type": "TRAY" },
    "external_payload": { "steel_spec": "SS400-12mm", "sales_order_id": "SO-STEEL-042" },
    "movements": [
      { "movement_id": "M1", "type": "RESHUFFLE",    "load_unit_code": "TRAY-A", "from_location_id": "LOC-D1",  "to_location_id": "LOC-BUF" },
      { "movement_id": "M2", "type": "PULL_FORWARD", "load_unit_code": "TRAY-B", "from_location_id": "LOC-D2",  "to_location_id": "LOC-D1"  },
      { "movement_id": "M3", "type": "OUTBOUND",     "load_unit_code": "TRAY-B", "from_location_id": "LOC-D1",  "to_location_id": "LOC-OUT" },
      { "movement_id": "M4", "type": "RESHUFFLE",    "load_unit_code": "TRAY-A", "from_location_id": "LOC-BUF", "to_location_id": "LOC-D1"  }
    ]
  }
}
```

#### 2.2.3. Bộ 9 sự kiện phản hồi (`wcs.job.events`)

Mọi sự kiện đều phát theo thứ tự `sequence` trên cùng partition key `execution_id`, mang `contract_version = 1` và trả nguyên `payload.external_payload`:

| `event_type` | Trường bắt buộc trong `payload` | Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- |
| `execution.accepted` | `workflow_code`, `workflow_version`, `map_revision`, `movements[]` | Đã kiểm tra hợp lệ, cố định bản đồ và nhận thực thi. |
| `execution.rejected` | `reason_code`, `message` | Từ chối trước khi di chuyển vật lý (sai binding, quá tải, `PLAN_REQUIRED`). |
| `execution.started` | `started_at` | Thiết bị bắt đầu thực thi bước đầu tiên. |
| `movement.picked` | `movement_id`, `load_unit_code`, `device_sn`, `actual_location_id` | Đã lấy kiện hàng rời khỏi vị trí nguồn (chưa nhả giữ chỗ ô đích). |
| `movement.placed` | `movement_id`, `load_unit_code`, `device_sn`, `actual_location_id` | Đã đặt kiện hàng xuống vị trí đích. |
| `execution.completed` | `finished_at` | Toàn bộ movement của kế hoạch đã `PLACED` đúng đích. |
| `execution.failed` | `reason_code`, `holders[]` | Thất bại nhưng kết quả vật lý đã xác định rõ nơi giữ từng kiện. |
| `execution.reconciliation_required` | `reason_code`, `holders[]` | Thiếu bằng chứng hoặc mâu thuẫn vật lý; khóa tài nguyên chờ đối soát. |
| `execution.cancelled` / `cancel_rejected` | `reason_code`, `holders[]` / `current_status` | Xác nhận hủy an toàn kèm vị trí cuối, hoặc từ chối hủy vì đã xong. |

#### 2.2.4. REST API chuẩn WCS (`/api/v1/wcs/sites/{site_code}`)
- **Đồng bộ danh mục vị trí (WMS đẩy vào WCS):** `PUT /locations/sync` (snapshot/delta danh sách `external_location_id`, `location_code`, `location_type`, `wms_enabled`, `catalog_revision`).
- **Bản đồ & Binding:** `GET /map`, `PUT /location-bindings` (bản nháp `DRAFT`), `POST /map-versions/{revision}/publish`.
- **Thực thi & đọc bù sự kiện:** `POST /executions`, `GET /executions/{execution_id}`, `GET /executions/{execution_id}/events?after_sequence=N` (trả `410 Gone` nếu vượt quá `retention_until` để chuyển đối soát), `POST .../pause|resume|cancel`.
- **Giám sát:** `GET /runtime`, `GET /healthz`, MQTT WS `wcs/monitor/{site_code}/{devices|loads|alarms}`.

### 2.3. Xác thực độc lập (OIDC/JWKS) & Quy ước màn hình Giám sát 2D/3D

- **Xác thực không lệ thuộc bảng user của WMS:** API `/api/v1/wcs/*` xác thực JWT ký bất đối xứng (`RS256` / `ES256`) qua URL `JWKS` cấu hình được (trỏ vào Steel Plate WMS hoặc IdP doanh nghiệp như Keycloak/Azure AD khi ghép SAP/Odoo). Bộ claim chuẩn gồm `sub`, `site_ids[]` và `wcs_roles[]` (`WCS_VIEWER`, `WCS_OPERATOR`, `WCS_MAP_ADMIN`, `WCS_RECOVERY_ADMIN`).
- **Tránh nhấp nháy lệch pha trên màn 2D/3D:** Phân tách rõ 2 lớp hiển thị: **Lớp vật lý (WCS — `load_unit_runtime` / `device_runtime`)** quyết định vị trí thật của xe và khay theo thời gian thực; **Lớp tồn kho (WMS)** gắn thông tin lô/vật tư và hiển thị trạng thái *"đang đồng bộ sổ tồn"* nếu `sequence` mới nhất từ WCS chưa được WMS xác nhận ghi sổ.

---

## 3. Kiến Trúc Nội Bộ Go WCS (Modular Monolith · 8 Module)

### 3.1. Ranh giới 8 module bên trong 1 tiến trình Go

Toàn bộ WCS chạy trong **một binary Go duy nhất** (Modular Monolith) giao tiếp nội bộ qua Go interface. **Chỉ duy nhất `03. Execution Engine` có quyền ghi nhận chuyển trạng thái thực thi.** Khi cần triển khai tại nhà máy có mạng PLC cô lập, có thể tách riêng `07. Device Gateway` thành edge agent mà không đổi kiến trúc lõi.

| # | Module | Trách nhiệm chính | Ranh giới & Bất biến | Bảng trọng tâm (ERD đích) |
| :---: | :--- | :--- | :--- | :--- |
| **01** | **Integration** | Xác thực phạm vi kho/môi trường, chống lặp qua inbox, phát sự kiện tuần tự theo `execution_id`. | REST M1 và Kafka dùng chung trình xử lý và cùng `wcs_inbox`. | `wcs_inbox` |
| **02** | **Map & Binding** | Quản lý bản đồ phân phiên bản (`DRAFT → PUBLISHED → RETIRED`) và ánh xạ `location_id` sang địa chỉ máy. | Job cố định `map_version_id`. `resource_key` dùng mã vật lý bất biến; cấm đổi mã vật lý của ô đang có job chạy khi publish V2. | `location_bindings` |
| **03** | **Execution Engine** | Điều khiển vòng đời `Job → Movement → Step → Command`, phụ thuộc DAG, bàn giao hai phía, hủy và đối soát. | Nơi duy nhất chuyển trạng thái; ghi trạng thái, vị trí khay, `job_transitions` và `wcs_outbox` trong cùng 1 transaction. | `execution_jobs` |
| **04** | **Workflow** | Phân rã danh sách movement được phép thành đồ thị `steps` và `step_dependencies` theo phiên bản (`tower_v1`, `shuttle_v1`, `amr_v1`). | Không tự thay đổi khay hoặc ô đệm đã giữ của `EXPLICIT_PLAN`. | `step_dependencies` |
| **05** | **Scheduler & Traffic** | Chọn máy & lối tiếp cận qua plugin `DispatchStrategy` (theo `operational_areas.workflow_strategy`), xin `resource_leases`, ghi lý do chờ. Sau M1 bổ sung `route_plans` và `traffic_blockers`. | PostgreSQL cấp quyền dùng tài nguyên (`wcs.fencing_token_seq`). Không nhét `if/else` loại kho vào `03. Execution`. Chỉ lập đường trong vùng do WCS điều phối. | `step_waits` |
| **06** | **Device Management** | Quản lý danh mục thiết bị, `capabilities[]`, trạng thái `device_runtime` và vị trí khay quan sát được `load_unit_runtime`. | Phát hiện 4 ca mâu thuẫn `online_ill_type` và báo `03` xử lý; sổ tồn thuộc WMS. | `load_unit_runtime` |
| **07** | **Device Gateway** | Gửi lệnh, hủy lệnh, truy vấn trạng thái và nhận sự kiện qua `DeviceAdapter`. | Tách `Transport` và `Codec`; ánh xạ mã lỗi riêng theo từng hãng và phiên bản. | `command_receipts` |
| **08** | **Monitoring & Recovery** | Phục hồi lúc khởi động, quản lý `reconciliation_cases`, gom lặp cảnh báo `abnormals` và telemetry. | Đề xuất kết quả cho `03`. Xác nhận đã đọc (`ACKED`) không tự đóng sự cố hay nhả máy. | `reconciliation_cases` |
| **DB** | **PostgreSQL · `wcs`** | Nguồn chân lý bền vững cho trạng thái, quyền giữ tài nguyên và outbox. | Chỉ chủ sở hữu hợp lệ được nhả lease; hết TTL không đồng nghĩa thiết bị rảnh. | `resource_leases` |

### 3.2. Ba giao dịch nguyên tử của một lần chuyển khay

1. **Giao dịch 01 — Chấp nhận kế hoạch:** Kiểm tra trùng `event_id` và `payload_hash` trong `wcs_inbox`; kiểm tra binding hợp lệ và cố định `map_version_id`; ghi `execution_jobs`, `execution_movements`, `steps`, `step_dependencies`, `job_transitions` và sự kiện `execution.accepted` vào `wcs_outbox` trong một transaction. Cùng ID nhưng khác nội dung phải bị từ chối và đẩy vào `wcs_dlq`.
2. **Giao dịch 02 — Cấp quyền trước khi gửi lệnh:** Khóa bước, kiểm tra trạng thái job và xin `resource_leases` (lấy `fencing_token` từ `wcs.fencing_token_seq`). Nếu chưa cấp được máy/tài nguyên, cập nhật `step_waits` mà không đặt lại `since` khi cùng lý do. Nếu cấp được, ghi `commands` ở trạng thái `DISPATCHING` rồi **commit xong mới gọi `DeviceAdapter.SendCommand`** (không giữ DB transaction khi chờ I/O mạng). Khi gửi lại, giữ nguyên `command ID` và chỉ tăng `attempt_no`.
3. **Giao dịch 03 — Xử lý phản hồi & bằng chứng:** Kiểm tra thiết bị, mã lệnh và ghi `command_receipts (command_id, receipt_key)` để chống lặp phản hồi đồng thời; cập nhật có điều kiện `commands`, `steps`, `execution_movements`, `load_unit_runtime`, `job_transitions` và ghi `wcs_outbox` trong cùng 1 transaction. `ACK` muộn không được đảo ngược trạng thái đã hoàn tất. Nếu phản hồi mâu thuẫn hoặc thiếu bằng chứng, mở `reconciliation_cases` và giữ nguyên lease.

### 3.3. Quyền điều phối theo vùng (`DIRECT` vs `FLEET_MANAGER` vs `SIM`)

> **Nguyên tắc bất biến:** Mỗi `operational_area` chỉ có **đúng một bên cấp quyền di chuyển** (`operational_areas.dispatch_owner = WCS | VENDOR`).

| Chế độ thiết bị (`control_mode`) | Quyền điều phối (`dispatch_owner`) | Phạm vi trách nhiệm & điều kiện áp dụng |
| :--- | :---: | :--- |
| **`DIRECT`** | `WCS` | WCS chọn máy, cấp `resource_leases`, lập tuyến (`route_plans` với Shuttle/AMR) và gửi lệnh trực tiếp tới PLC/Robot. |
| **`FLEET_MANAGER`** | `VENDOR` | WCS chỉ giao mục tiêu `X → Y` cho bộ điều phối hãng đã được xác minh hợp đồng (hãng tự chọn xe và tránh va chạm trong vùng đó). Bắt buộc xác định trước: điểm bàn giao, truy vấn theo ID, hủy và phục hồi. |
| **`SIM`** | `WCS` (cô lập) | Chạy với `environment = SIMULATION`, tách biệt DB/kết nối khỏi `PRODUCTION`; không cho phép adapter `REAL` nhận lệnh `SIMULATION` hay ngược lại. |

### 3.4. Giao diện mở rộng plugin & Cấu trúc mã nguồn Go đích

Ba điểm cắm mở rộng giúp giữ lõi WCS bất biến:
- **`WorkflowPlanner`** (`internal/workflow/`): `BuildPlan(ctx, job, movements) ([]Step, []StepDependency, error)` — đóng gói logic từng loại kho theo phiên bản (`tower_v1`, `shuttle_v1`, `amr_v1`).
- **`DispatchStrategy`** (`internal/traffic/`): chọn thiết bị và `binding_access_points` tối ưu theo `operational_areas.workflow_strategy` và `required_capabilities[]`.
- **`DeviceAdapter`** (`internal/ports/device_adapter.go`): `Connect`, `Disconnect`, `SendCommand`, `CancelCommand`, `QueryState`, `SubscribeEvents` — dùng chung cho mọi PLC/Robot/Fleet Manager/Simulator.

```text
warehouse_wcs/
├── cmd/
│   ├── server/main.go                # Entry point chính (Go Modular Monolith)
│   ├── simulator/                    # Tiến trình mô phỏng độc lập giữ trạng thái riêng
│   └── tools/{migrate,seed_tower_m1,mock_wms}/
├── configs/{local.yaml,scenarios/}
├── db/{migrations/,query/}           # SQL migrations & sqlc queries (schema wcs)
├── docs/                             # Tài liệu thiết kế, DBML & sơ đồ HTML
└── internal/
    ├── domain/                       # Pure Go entities
    ├── ports/                        # Interfaces (Repos, EventBus, DeviceAdapter)
    ├── integration/                  # 01. REST API, Kafka Inbox/Outbox/DLQ, Auth JWKS
    ├── mapspace/                     # 02. Site, MapVersion, SubMap, Node/Edge, Binding
    ├── execution/                    # 03. Execution Engine, Handover, Reconciliation
    ├── workflow/                     # 04. Versioned WorkflowPlanner plugins
    ├── traffic/                      # 05. Scheduler, DispatchStrategy, Lease, Routing
    ├── device/                       # 06. Registry, Capability, Runtime & LoadUnit
    ├── gateway/                      # 07. Adapters (modbus, s7, tcp, mqtt, fleet, sim)
    ├── monitoring/                   # 08. Startup Recovery, Abnormals, Telemetry
    ├── infra/                        # sqlc DB, Redis, Kafka, MQTT, Logger
    └── initialize/                   # Manual DI Composition Root
```

---

## 4. Luồng Thực Thi, Máy Trạng Thái & Phục Hồi Sự Cố

### 4.1. Máy trạng thái `ExecutionJob`

| Trạng thái | Được phép chuyển tới | Điều kiện & Nguyên tắc |
| :--- | :--- | :--- |
| `PENDING` | `RUNNING`, `REJECTED`, `CANCELLING` | Xác thực kế hoạch trước khi chấp nhận; lỗi cấu hình/binding từ chối ngay không di chuyển máy. |
| `RUNNING` | `PAUSED`, `CANCELLING`, `RECOVERING`, `RECONCILIATION_REQUIRED`, `COMPLETED`, `FAILED` | Chỉ `COMPLETED` khi mọi movement đã `PLACED` đúng đích và mọi bước bắt buộc đã xong. |
| `PAUSED` | `RUNNING`, `CANCELLING`, `RECOVERING` | Xác minh lại vị trí, thiết bị và lease trước khi tiếp tục. |
| `CANCELLING` | `CANCELLED`, `RECONCILIATION_REQUIRED`, `RECOVERING` | Ngừng phát `Step` mới; chờ kết quả các lệnh đang bay hoàn tất hoặc dừng an toàn. |
| `RECOVERING` | `RUNNING`, `PAUSED`, `CANCELLING`, `RECONCILIATION_REQUIRED`, `COMPLETED`, `FAILED` | Đọc **`resume_state`** đã lưu trước sự cố để khôi phục đúng ý định (không tự chạy tiếp job đang `PAUSED`/`CANCELLING`). |
| `RECONCILIATION_REQUIRED` | `RECOVERING` | Bắt buộc đóng `reconciliation_cases` kèm bằng chứng, `resolved_by` và `resolution` trước khi phục hồi. |
| `REJECTED`, `FAILED`, `CANCELLED`, `COMPLETED` | *(Kết thúc)* | Không hồi sinh `execution_id` cũ; WMS tạo `execution_id` mới tăng `execution_attempt`. |

### 4.2. Luồng chuẩn Kho Thép Tấm Tower M1 (Đảo khay double-deep)

Kịch bản xuất `TRAY-B` ở ô sâu `D2` khi `TRAY-A` đang chắn ở ô gần `D1` (WMS giữ chỗ cả 4 vị trí và gửi `EXPLICIT_PLAN` gồm 4 movement `M1..M4`):

| Mốc | D1 | D2 | Ô đệm (`BUF`) | Cổng (`OUT`) | Sự kiện cuối (`wcs.job.events`) |
| :--- | :---: | :---: | :---: | :---: | :--- |
| Ban đầu | A | B | — | — | `seq 1`: `execution.accepted` · `seq 2`: `execution.started` |
| **M1:** Đưa A ra đệm | — | B | **A** | — | `seq 3`: `picked` · `seq 4`: `movement.placed` |
| **M2:** Kéo B ra D1 | **B** | — | A | — | `seq 5`: `picked` · `seq 6`: `movement.placed` |
| **M3:** Đưa B tới cổng | — | — | A | **B** | `seq 7`: `picked` · `seq 8`: `movement.placed` *(WMS ghi B `AT_PORT`, chưa trừ tồn)* |
| **M4:** Trả A về D1 | **A** | — | — | B | `seq 9`: `picked` · `seq 10`: `movement.placed` |
| Hoàn tất vận chuyển | A | — | — | B | `seq 11`: `execution.completed` *(xác nhận lấy hàng ở cổng là bước riêng của WMS)* |

> **An toàn khi lỗi giữa chừng:** Nếu `M4` gặp lỗi sau khi `B` đã tới cổng ở `M3`, `A` vẫn đang ở ô đệm hoặc trên thiết bị → WCS **không** phát `execution.completed`, giữ lease ô đệm/máy và báo `holders[]` để đối soát.

### 4.3. Bàn giao hai phía & Quy trình Startup Recovery

- **Bàn giao hai phía (`station_flows` + `handover_events`):** Với bàn giao giữa hai thiết bị (ví dụ Tháp M1 ↔ Sàn AMR hoặc Shuttle ↔ Thang nâng), ghi riêng mốc `ARRIVED` và `FINISHED` cho hai phía `SEND` và `RECEIVE`. Chỉ xác nhận hoàn tất bàn giao và giải phóng cổng khi có đủ bằng chứng khớp cả hai phía cho cùng `load_unit_code` và `station_id`.
- **Startup Recovery sau khi WCS restart:**
  1. Chặn phát lệnh mới trong vùng cần phục hồi; lưu `resume_state` trước khi chuyển các job đang dở (kể cả `PAUSED` và `CANCELLING`) sang `RECOVERING` (không ghi đè `resume_state` nếu restart lặp).
  2. Quét mọi `commands` đang `DISPATCHING`, `SENT`, `ACKED`, `TIMEOUT` và gọi `DeviceAdapter.QueryState` đối chiếu theo `command ID`, trạng thái tải, cảm biến và vị trí khay.
  3. **Không coi `IDLE`, mất mạng hay hết TTL lease là bằng chứng máy chưa chạy.** Nếu không chứng minh chắc chắn kết quả vật lý, đặt `load_unit_runtime.holder_type = UNKNOWN`, giữ nguyên lease, mở `reconciliation_cases` và phát `execution.reconciliation_required`.
  4. **Simulator độc lập (`cmd/simulator`):** Phải chạy thành tiến trình riêng có bộ lưu trạng thái độc lập (không đọc `load_unit_runtime` của WCS) để kiểm thử sát thực tế khi tắt đột ngột WCS lúc thiết bị đang giữ khay.

---

## 5. Thiết Kế Cơ Sở Dữ Liệu (`wcs` · 35 Bảng Đích / 25 Bảng Hiện Hành)

### 5.1. Đối chiếu Hiện trạng Migration và Thiết kế Đích

| Tiêu chí | Hiện trạng Migration (`000001` + `000002`) | Thiết kế đích (`02_DATABASE_ERD.dbml`) |
| :--- | :--- | :--- |
| **Quy mô** | **25 bảng · 62 FK · 303 cột** | **35 bảng · 77 FK · 402 cột** |
| **Site & Phân khu** | `warehouses` · `operational_areas` (chưa phân quyền điều phối) | `sites` (thêm `environment`) · `operational_areas` (thêm `dispatch_owner`, `workflow_strategy`) |
| **3 lớp vị trí** | Gộp trong `location_bindings` (`access_index`, `wms_enabled`) | Tách sạch: **`location_catalog`** → **`location_bindings`** (composite FK 3 cột) → **`binding_access_points`** |
| **Thiết bị & Runtime** | `devices` · `device_runtime` cơ bản | `devices` (+`control_mode`, `connect_type`) · `device_runtime` (+`online_ill_type`, `manual_lock`, `rescue_mode`) |
| **Thực thi & Bằng chứng** | 5 bảng lõi (`execution_jobs.request_hash`, `job_type`, `mode`) | Nâng `execution_jobs` (+`contract_version`, `environment`, `operation_type`, `external_payload`, `resume_state`) + `commands` (+`device_seq`, `is_unloop`) + **3 bảng M1** (`job_transitions`, `step_waits`, `command_receipts`) |
| **Giao thông & Bàn giao** | `station_flows`, `resource_leases` | Thêm `UNIQUE (send_step_id, recv_step_id)`, `wcs.fencing_token_seq`, **1 bảng M1** (`handover_events`) + **2 bảng sau M1** (`route_plans`, `traffic_blockers`) |
| **Tích hợp Kafka** | `wcs_inbox`, `wcs_outbox`, `wcs_dlq` cơ bản | Thêm `contract_version`, `lease_owner`, `lease_expires_at`, `next_attempt_at`, `retention_until`, audit xử lý DLQ |
| **Telemetry & Đối soát** | `device_events` (chưa PK), `alarms` | `device_events` PK `(occurred_at, event_id)`, `abnormals` (gom `count`, `solve_type`), **`reconciliation_cases`** (M1), **`simulation_runs`** (SIM) |

### 5.2. Mô hình khai báo Bản đồ & Tách sạch 3 lớp vị trí

Để cùng một WCS dùng được cho mọi layout và tách hẳn việc vẽ bản đồ kỹ thuật khỏi nghiệp vụ quản lý ô của WMS, hệ thống tách thành 3 lớp:

1. **`location_catalog` (chỉ đọc từ WMS):** Nhận danh sách `(external_location_id, location_code, location_type, wms_enabled, catalog_revision)` từ `SyncLocationCatalog`. Xóa bản đồ WCS không ảnh hưởng sổ ô và tồn kho WMS.
2. **`location_bindings` (đích vật lý duy nhất):** Trong cùng một `map_version_id`, mỗi `external_location_id` ánh xạ 1–1 tới đúng 1 `physical_slot_ref` và địa chỉ kỹ thuật (`device_address JSONB`, `lane_code`, `depth_index`). Với tháp 0D như Tower M1, dùng `binding_type = DIRECT_ADDRESS` mà không bắt buộc vẽ `nodes/edges`.
3. **`binding_access_points` (1–N lối tiếp cận):** Tách riêng câu hỏi *"thiết bị nào đi vào ô này từ node/trạm nào, hướng nào, yêu cầu capability gì?"*. Giải quyết tự nhiên cả ô Shuttle vào từ 2 đầu (`N10`/`N20`) lẫn 2 ô sâu `D1`/`D2` dùng chung 1 trạm Lifter `L1`.

### 5.3. Danh mục đầy đủ 35 bảng đích theo 6 miền nghiệp vụ

Ký hiệu **`+`** đánh dấu 8 bảng bổ sung mới (hiển thị đồng bộ trên [02_DATABASE_ERD.html?schema=target](02_DATABASE_ERD.html?schema=target)).

#### Miền 1 — Bản đồ, Catalog & Binding (12 bảng)

| # | Tên bảng | Vai trò nghiệp vụ | Khóa & Cột trọng tâm |
| :---: | :--- | :--- | :--- |
| 1 | `sites` | Khai báo site/kho đa thuê bao, cô lập `SIMULATION \| PRODUCTION`. | `PK (id)`, `UQ (external_site_id)`, `UQ (site_code)`, `environment`, `mode` |
| 2 | `operational_areas` | Phân khu theo công nghệ (`DIRECT_STORAGE`, `SHUTTLE_GRID`, `FREE_SPACE`, `CONVEYOR_NETWORK`, `HYBRID`). | `PK (id)`, `FK (site_id)`, `UQ (site_id, code)`, `dispatch_owner`, `workflow_strategy` |
| 3 | `map_versions` | Quản lý vòng đời phiên bản bản đồ `DRAFT → PUBLISHED → RETIRED`. | `PK (id)`, `FK (site_id)`, `UQ (site_id, revision)`, Partial UQ 1 `PUBLISHED`/site |
| 4 | `sub_maps` | Mặt bằng con từng tầng/khu với hệ tọa độ riêng (`SLOT_ADDRESS`, `LINEAR_1D`, `GRID_MM`, `CONTINUOUS_MM`). | `PK (id)`, `FK (site_id, area_id, map_version_id)`, `UQ (site_id, code, map_version_id)`, `background_url` |
| 5 | `nodes` | Đỉnh đồ thị không gian (`x, y, z mm`, `heading_deg`), cờ `rail_type`, `no_rotate`, `qr_code`. | `PK (id)`, `FK (sub_map_id)`, `UQ (sub_map_id, code)`, `point_type`, `required_capabilities[]` |
| 6 | `edges` | Cạnh di chuyển có hướng (`LINE \| BEZIER \| ARC`), giới hạn tốc độ & tải trọng `limit_weight_kg`. | `PK (id)`, `FK (sub_map_id, from_node_id, to_node_id)`, `UQ (sub_map_id, from_node_id, to_node_id)` |
| 7 | `stations` | Trạm bàn giao, cổng, đệm, thang máy, trạm sạc (`carry_mode: CARRY_LOAD \| CARRY_DEVICE`). | `PK (id)`, `FK (site_id, area_id, map_version_id, sub_map_id, node_id)`, `UQ (map_version_id, code)`, `capacity` |
| 8 | `topology_links` | Cầu nối N–N xuyên tầng/xuyên khu (`VERTICAL_ELEVATOR`, `CONVEYOR_BRIDGE`, `AREA_GATE`, `RAMP`). | `PK (id)`, `FK (map_version_id, from_station_id, to_station_id)`, `UQ (map_version_id, from_station_id, to_station_id, link_type)` |
| 9 | `traffic_zones` | Vùng kiểm soát mật độ và khóa liên động an toàn (`CAPACITY_LIMIT`, `SAFETY_INTERLOCK`, `EXCLUSIVE`, `NO_ENTRY`). | `PK (id)`, `FK (map_version_id, sub_map_id)`, `UQ (map_version_id, code)`, `max_devices`, `is_locked` |
| 10 | `location_catalog` | Danh mục ô WMS đồng bộ 1 chiều qua `SyncLocationCatalog` (chỉ đọc ở WCS). | `PK (id)`, `FK (site_id)`, `UQ (site_id, external_location_id)`, `UQ (site_id, id, external_location_id)`, `wms_enabled` |
| 11 | `location_bindings` | Ánh xạ 1–1 ô WMS ↔ đích vật lý duy nhất (`physical_slot_ref` + `device_address`) trong `map_version`. | `PK (id)`, Composite FK `(site_id, catalog_id, external_location_id)`, `UQ (map_version_id, external_location_id)`, `UQ (map_version_id, physical_slot_ref)` |
| 12 | `binding_access_points` | Các điểm/lối tiếp cận thiết bị cho một `location_bindings` (`PICK \| PLACE \| BOTH`, `priority`). | `PK (id)`, `FK (binding_id, sub_map_id, access_node_id, station_id)`, `CHECK (access_node_id IS NOT NULL OR station_id IS NOT NULL)` |

#### Miền 2 — Thiết bị & Trạng thái vật lý (3 bảng)

| # | Tên bảng | Vai trò nghiệp vụ | Khóa & Cột trọng tâm |
| :---: | :--- | :--- | :--- |
| 13 | `devices` | Danh mục thiết bị độc lập hãng (`CARRIER`, `LIFTER`, `CONVEYOR`, `STATION_IO`, `SUB_GATEWAY`). | `PK (id)`, `FK (site_id, area_id)`, `UQ (sn)`, `control_mode`, `connect_type`, `transport`, `driver`, `capabilities[]` (GIN) |
| 14 | `device_runtime` | Bảng nóng trạng thái real-time; bắt 4 lỗi mâu thuẫn `online_ill_type`, `manual_lock`, `rescue_mode`. | `PK/FK (device_id)`, `online_state`, `op_state`, `online_ill_type`, `current_step_id`, `has_load`, `last_heartbeat_at` |
| 15 | `load_unit_runtime` | Vị trí vật lý quan sát được của từng kiện hàng (`LOCATION \| DEVICE \| STATION \| UNKNOWN`) — lõi của Recovery và `holders[]`. | `PK (site_id, load_unit_code)`, `FK (site_id, device_id, station_id, active_job_id)`, `holder_type` |

#### Miền 3 — Động cơ Thực thi (8 bảng: 5 lõi + 3 bằng chứng M1)

| # | Tên bảng | Vai trò nghiệp vụ | Khóa & Cột trọng tâm |
| :---: | :--- | :--- | :--- |
| 16 | `execution_jobs` | Lệnh vận chuyển Contract v1 (`GOAL_BASED \| EXPLICIT_PLAN`), lưu `external_payload` mờ & `resume_state`. | `PK (id)`, `UQ (external_execution_id)`, `UQ (site_id, external_job_id, execution_attempt)`, `map_version_id`, `plan_hash`, `resume_state`, Partial UQ 1 active attempt |
| 17 | `execution_movements` | Chặng di chuyển nghiệp vụ tương ứng `movement.picked` / `movement.placed` gửi về WMS. | `PK (id)`, `FK (job_id, from_binding_id, to_binding_id)`, `UQ (job_id, external_movement_id)`, `UQ (job_id, movement_no)`, `UQ (job_id, id)` |
| 18 | `steps` | Bước thực thi trung tính (`action_type` + `required_capabilities[]`) được phân rã từ movement. | `PK (id)`, Composite FK `(job_id, movement_id) → execution_movements(job_id, id)`, `UQ (job_id, step_no)`, `assigned_device_id` |
| 19 | `step_dependencies` | Đồ thị DAG phụ thuộc giữa các bước (`FINISH` khi xong bước trước \| `EVENT` theo sự kiện). | `PK (id)`, `FK (step_id, depends_on_step_id)`, `UQ (step_id, depends_on_step_id)`, `is_satisfied` |
| 20 | `commands` | Lệnh nguyên tử gửi xuống `DeviceAdapter`; tách `send_status` & `execution_status`, hỗ trợ `device_seq` và `is_unloop`. | `PK (id)`, `FK (step_id, device_id)`, `UQ (idempotency_key)`, `UQ (step_id, command_no)`, `fencing_token`, Partial UQ `(device_id, device_seq) WHERE device_seq > 0` |
| 21 | **`+ job_transitions`** *(M1)* | Nhật ký chuyển trạng thái bất biến của `execution_jobs`, ghi trong cùng transaction cập nhật job. | `PK (id)`, `FK (job_id)`, `UQ (job_id, revision)`, `from_state`, `to_state`, `reason_code`, `actor_ref` |
| 22 | **`+ step_waits`** *(M1)* | Theo dõi lý do và thời điểm bắt đầu chờ cấp máy/tài nguyên (quét lặp cùng lý do không đặt lại `since`). | `PK (id)`, `FK (step_id)`, `reason_code`, `resource_key`, `since`, `cleared_at`, Partial UQ 1 bản ghi mở/`step_id` |
| 23 | **`+ command_receipts`** *(M1)* | Kho bằng chứng phản hồi thiết bị (`ACK`, `DONE`, `FAILED`, `QUERY_SNAPSHOT`) chống xử lý lặp đồng thời. | `PK (id)`, `FK (command_id)`, `UQ (command_id, receipt_key)`, `event_type`, `evidence JSONB` |

#### Miền 4 — Giao thông, Khóa Tài nguyên & Bàn giao (5 bảng: 2 lõi + 1 M1 + 2 sau M1)

| # | Tên bảng | Vai trò nghiệp vụ | Khóa & Cột trọng tâm |
| :---: | :--- | :--- | :--- |
| 24 | `station_flows` | Phiên bắt tay bàn giao hai phía tại trạm trung chuyển giữa bước gửi và bước nhận. | `PK (id)`, `FK (job_id, station_id, send_step_id, recv_step_id)`, `UQ (send_step_id, recv_step_id)`, `send_status`, `recv_status`, `state` |
| 25 | `resource_leases` | Khóa độc quyền tài nguyên (`DEVICE \| LOCATION \| NODE \| EDGE \| STATION \| ZONE`) bằng PostgreSQL + `fencing_token`. | `PK (id)`, `FK (site_id, holder_device_id, step_id)`, `UQ (site_id, resource_type, resource_key)`, `fencing_token`, `expires_at` |
| 26 | **`+ handover_events`** *(M1)* | Mốc `ARRIVED` và `FINISHED` riêng biệt cho 2 phía `SEND` và `RECEIVE` gắn với `receipt_id`. | `PK (id)`, `FK (flow_id, receipt_id)`, `UQ (flow_id, side, milestone)`, `evidence JSONB` |
| 27 | **`+ route_plans`** *(Shuttle)* | Tuyến dự kiến có phiên bản theo máy & `map_version_id` (chỉ là ý định; quyền chiếm đoạn thuộc `resource_leases`). | `PK (id)`, `FK (step_id, device_id, map_version_id)`, `UQ (step_id, revision)`, Partial UQ 1 tuyến hiệu lực/`step_id` |
| 28 | **`+ traffic_blockers`** *(Shuttle)* | Đồ thị chờ giữa `waiting_plan_id` và `holder_step_id` trên tài nguyên kèm `holder_token` để phát hiện deadlock. | `PK (id)`, `FK (waiting_plan_id, holder_step_id)`, `holder_token`, Partial UQ 1 chặn mở/`(waiting_plan_id, resource_type, resource_key)` |

#### Miền 5 — Tích hợp Kafka Bền vững (3 bảng)

| # | Tên bảng | Vai trò nghiệp vụ | Khóa & Cột trọng tâm |
| :---: | :--- | :--- | :--- |
| 29 | `wcs_inbox` | Tiếp nhận idempotent cho cả REST và Kafka (`event_id` + `payload_hash` + `aggregate_version` + worker lease). | `PK (id)`, `UQ (event_id)`, `contract_version`, `payload_hash`, `lease_owner`, `next_attempt_at` |
| 30 | `wcs_outbox` | Transactional Outbox phát sự kiện theo `sequence` và lưu theo `retention_until` cho API lấy bù. | `PK (id)`, `UQ (event_id)`, `UQ (execution_id, sequence)`, `partition_key`, `retention_until` |
| 31 | `wcs_dlq` | Cách ly bản tin lỗi vĩnh viễn và lưu vết xử lý (`REPLAYED \| SNAPSHOT_RECONCILED \| MANUAL_IGNORE`). | `PK (id)`, `UQ/FK (inbox_id)`, `resolution_action`, `resolution_note`, `resolved_by` |

#### Miền 6 — Telemetry, Sự cố & Đối soát (4 bảng: 2 lõi + 1 M1 + 1 SIM)

| # | Tên bảng | Vai trò nghiệp vụ | Khóa & Cột trọng tâm |
| :---: | :--- | :--- | :--- |
| 32 | `device_events` | Chuỗi thời gian quan sát thiết bị (tương thích TimescaleDB Hypertable khi mở rộng). | `PK (occurred_at, event_id)`, `FK (device_id)`, `event_type`, `node_code`, `x, y, z`, `payload` |
| 33 | `abnormals` | Quản lý sự cố `DEVICE \| SYSTEM` có gom số lần lặp `count` và `solve_type` (`MANUAL \| HEARTBEAT_RECOVERED \| OFFLINE \| RETRY_OK`). | `PK (id)`, `FK (site_id, device_id, job_id)`, `severity`, `count`, `status`, Partial UQ gom lỗi mở |
| 34 | **`+ reconciliation_cases`** *(M1)* | Hồ sơ đối soát bắt buộc khi mất bằng chứng hoặc mâu thuẫn vật lý; ghi người xác nhận và kết luận. | `PK (id)`, `FK (job_id)`, `reason_code`, `evidence JSONB`, `resolved_by`, Partial UQ 1 hồ sơ mở/`job_id` |
| 35 | **`+ simulation_runs`** *(SIM)* | Lưu cấu hình kịch bản, `seed`, `planner_version` và bộ chỉ số `metrics` trong môi trường mô phỏng cô lập. | `PK (id)`, `FK (map_version_id)`, `seed`, `planner_version`, `scenario`, `metrics` |

### 5.4. Danh mục Bước trung tính (`steps.action_type`) & Capability

| `action_type` | Ý nghĩa trung tính trong lõi | Ví dụ `cmd_type` xuống Adapter | Ví dụ `required_capabilities[]` |
| :--- | :--- | :--- | :--- |
| `MOVE` | Di chuyển thiết bị theo tuyến hoặc tới điểm đích | `MOVE_PATH` | `["AMR_2D"]`, `["SHUTTLE_4WAY"]` |
| `PICK` | Lấy kiện hàng từ ô/trạm lên thiết bị | `PICK` | `["TOWER_LIFTER", "HEAVY_3500KG"]` |
| `PLACE` | Đặt kiện hàng từ thiết bị xuống ô/trạm | `PLACE` | `["TOWER_LIFTER", "HEAVY_3500KG"]` |
| `TRANSFER` | Chuyển khay qua cơ cấu đẩy / băng tải / thang nâng | `TRANSFER` | `["CONVEYOR_DRIVE"]`, `["ELEVATOR_CARRY"]` |
| `HANDOVER` | Phối hợp bàn giao hai phía qua `station_flows` + `handover_events` | `TRANSFER` / `WAIT_IO` | `["STATION_HANDSHAKE"]` |
| `WAIT_SIGNAL` | Chờ tín hiệu cảm biến / bằng tầng / cửa an toàn | `WAIT_IO` | `["PLC_IO"]` |
| `TRIGGER_IO` | Kích hoạt đầu ra IO (cửa cuốn, khóa bàn nâng, đèn báo) | `WAIT_IO` | `["PLC_IO"]` |
| `CHARGE` / `PARK` | Đưa thiết bị về trạm sạc hoặc vị trí đỗ rảnh | `MOVE_PATH` | `["AUTO_CHARGE"]`, `["SHUTTLE_4WAY"]` |

### 5.5. Sequence, 8 Partial Unique Indexes & Ràng buộc PostgreSQL Bắt buộc

Các bất biến dưới đây được thực thi trực tiếp tại PostgreSQL (bổ sung cho khóa chính/khóa ngoại trong DBML):

```sql
-- 0. Nguồn sinh fencing_token tăng đơn điệu bền vững qua restart
CREATE SEQUENCE IF NOT EXISTS wcs.fencing_token_seq START 1;

-- 1. Mỗi site chỉ có tối đa 1 phiên bản bản đồ đang PUBLISHED
CREATE UNIQUE INDEX one_published_map_per_site
    ON wcs.map_versions (site_id)
    WHERE status = 'PUBLISHED';

-- 2. Mỗi cặp (site_id, external_job_id) chỉ có tối đa 1 lần thực thi đang hoạt động
CREATE UNIQUE INDEX one_active_attempt_per_job
    ON wcs.execution_jobs (site_id, external_job_id)
    WHERE status IN ('PENDING','RUNNING','PAUSED','CANCELLING','RECOVERING','RECONCILIATION_REQUIRED');

-- 3. M1: Mỗi bước chỉ có tối đa 1 lý do chờ chính đang mở
CREATE UNIQUE INDEX one_open_wait_per_step
    ON wcs.step_waits (step_id)
    WHERE cleared_at IS NULL;

-- 4. M1: Mỗi job chỉ có tối đa 1 hồ sơ đối soát đang mở
CREATE UNIQUE INDEX one_open_reconciliation_per_job
    ON wcs.reconciliation_cases (job_id)
    WHERE resolved_at IS NULL;

-- 5. M1: Chống trùng thứ tự lệnh theo từng thiết bị (khi bật device_seq > 0)
CREATE UNIQUE INDEX uq_commands_device_seq
    ON wcs.commands (device_id, device_seq)
    WHERE device_seq > 0;

-- 6. Sau M1: Mỗi bước chỉ có tối đa 1 tuyến dự kiến còn hiệu lực
CREATE UNIQUE INDEX one_active_route_plan_per_step
    ON wcs.route_plans (step_id)
    WHERE retired_at IS NULL;

-- 7. Sau M1: Không ghi trùng quan hệ chờ đang mở cho cùng tuyến và tài nguyên
CREATE UNIQUE INDEX one_open_blocker_per_plan_resource
    ON wcs.traffic_blockers (waiting_plan_id, resource_type, resource_key)
    WHERE cleared_at IS NULL;

-- 8. Gom lặp cảnh báo đang mở theo site + thiết bị + mã lỗi
CREATE UNIQUE INDEX one_open_abnormal_dedup
    ON wcs.abnormals (site_id, COALESCE(device_id, '00000000-0000-0000-0000-000000000000'::uuid), code)
    WHERE status IN ('OPEN', 'ACKED');
```

**Ràng buộc toàn vẹn bổ sung:**
- **Khóa ngoại ghép:** `steps.(job_id, movement_id) → execution_movements.(job_id, id)` và `location_bindings.(site_id, catalog_id, external_location_id) → location_catalog.(site_id, id, external_location_id)`.
- **Ràng buộc `CHECK`:** `binding_access_points (access_node_id IS NOT NULL OR station_id IS NOT NULL)`; `execution_jobs (resume_state IS NULL OR resume_state IN ('RUNNING','PAUSED','CANCELLING'))`; và các cột enum `sites.environment`, `operational_areas.dispatch_owner`, `devices.control_mode`, `handover_events.side/milestone`.
- **Chỉ mục hiệu năng:** GIN trên `devices.capabilities`; B-tree trên `execution_jobs(site_id, status, priority DESC, created_at)`, `steps(status, job_id)`, `commands(send_status, execution_status)`, `wcs_outbox(status, next_attempt_at)` và `resource_leases(expires_at)`.

---

## 6. Lộ Trình Migration 2 Đợt, Tiêu Chí Nghiệm Thu & Đo Lường

### 6.1. Lộ trình Migration 2 đợt (25 → 30 → 35 bảng)

Không chuyển đổi ồ ạt từ 25 lên 35 bảng trong một bước để tránh làm gãy các truy vấn đã hoạt động:

| Đợt | Phạm vi bảng | Thay đổi chính | Thời điểm áp dụng |
| :---: | :---: | :--- | :--- |
| **Đợt 1 (M1)** | **25 → 30 bảng** *(migration `000003`)* | Giữ nguyên `warehouses` & `location_bindings` hiện hành; thêm **5 bảng M1** (`job_transitions`, `step_waits`, `command_receipts`, `handover_events`, `reconciliation_cases`), `execution_jobs.resume_state`, `commands.device_seq / is_unloop`, `wcs.fencing_token_seq`, `UNIQUE (send_step_id, recv_step_id)` và 3 partial unique index M1. Đưa REST M1 đi qua `wcs_inbox`. | Ngay trước nghiệm thu Tower M1 |
| **Đợt 2 (Mở rộng)** | **30 → 35 bảng** *(migration `000004+`)* | Đổi `warehouses → sites` (+`environment`), thêm `operational_areas.dispatch_owner / workflow_strategy`, tách `location_catalog` + `binding_access_points` (composite FK 3 cột + `CHECK`), nâng `alarms → abnormals`, chuẩn hóa `device_events(occurred_at, event_id)`, thêm `external_payload / operation_type / contract_version`, bổ sung `route_plans`, `traffic_blockers`, `simulation_runs`. | Trước khi nối WMS thật và mở rộng Shuttle/AMR |

### 6.2. Bốn mốc triển khai & nghiệm thu

1. **Mốc A — Khung Go & dữ liệu thử:** Migration từ DB trống sạch lỗi, seed lặp Tower M1 (40 ô + 1 đệm + 1 cổng = 42 binding) không nhân đôi, chặn liên kết sai kho.
2. **Mốc B — Chạy trọn Tower M1 với Simulator độc lập:** Hoàn tất luồng 1 movement trực tiếp và 4 movement `EXPLICIT_PLAN`, tách `cmd/simulator` độc lập để nghiệm thu toàn bộ các ca restart, mất ACK, hai kết quả đồng thời và tranh chấp cổng.
3. **Mốc C — Tích hợp Kafka & WMS thử:** Ghép `WcsConnector` vào bản WMS Steel Plate tách biệt (không chạm bản WMS đang chạy), kiểm thử `PUSH_BACK`, `PULL_FORWARD`, `RESHUFFLE`, đọc bù sự kiện khi thiếu `sequence` và đối soát khay sau restart.
4. **Mốc D — Mở rộng theo công trình:** Bổ sung Map Editor, `topology_links`, `traffic_zones`, `route_plans`/`traffic_blockers` cho Shuttle nhiều tầng và kiểm chứng adapter thiết bị hãng trong môi trường cách ly trước khi bật chế độ `AUTO`.

### 6.3. Ma trận ca kiểm thử bắt buộc trước khi ghép WMS thật

| Mốc | Ca kiểm thử bắt buộc | Điều kiện đạt |
| :---: | :--- | :--- |
| M1 | Phát lại cùng yêu cầu qua REST / Kafka | Đúng 1 `execution`, không tăng số thao tác vật lý. |
| M1 | Cùng `event_id` nhưng khác nội dung, sai kho hoặc sai `environment` | Chặn yêu cầu, ghi `wcs_dlq`, không ảnh hưởng lệnh gốc. |
| M1 | Nhận hai `CMD_COMPLETED` đồng thời cho cùng lệnh; hoặc `ACK` đến sau `DONE` | Đúng 1 lần chuyển trạng thái, 1 sự kiện outbox; `ACK` muộn không đảo ngược kết quả. |
| M1 | Tắt hẳn WCS sau khi simulator đã lấy khay A (trước ACK) | Đối chiếu `command ID` + trạng thái simulator, không lấy khay A lần 2; thiếu bằng chứng thì khóa máy chờ đối soát. |
| M1 | Hai job tranh cùng một cổng độc quyền | Chỉ 1 job được giữ cổng; sau restart vẫn truy ra chủ sở hữu hợp lệ. |
| M1 | Lỗi ở `M4` sau khi khay B đã tới cổng ở `M3` | Không phát `execution.completed`, WMS chưa kết sổ xuất, không nhả ô đệm đang giữ A. |
| M1 | Lease hết hạn khi thiết bị vẫn đang mang khay | Giữ nguyên quyền tài nguyên cho tới khi đối soát rõ vị trí khay. |
| M1 | Thiếu `sequence` (nhận 8 trước 7) rồi nhận lại 8 | Gọi API đọc bù sự kiện theo thứ tự, mỗi sự kiện áp dụng đúng 1 lần. |
| M1 | Publish bản đồ V2 khi job V1 đang chạy giữa `M2` và `M3` | Job V1 tiếp tục theo `map_version` đã cố định; chặn đổi mã vật lý ô đang có lease. |
| Shuttle | Bước kế yêu cầu chính xe đang giữ khay khi có xe khác gần hơn | Giữ xe đang mang khay cho tới khi có bàn giao hai phía xác nhận. |
| Shuttle | Hai vùng chạy độc lập dùng chung 1 thang nâng | Hai vùng chạy song song ở phần độc lập, không cấp trùng thang. |

### 6.4. Chỉ số đo lường trước khi tối ưu thuật toán

So sánh mọi thay đổi thuật toán trên cùng bản đồ, cùng tập đơn, cùng `seed` trong `simulation_runs` (với tỷ lệ đơn bị chắn 0%, 25% và 50%):

- **p95 thời gian chờ cấp máy** (phân tách theo `step_waits.reason_code`).
- **p95 thời gian chờ bàn giao** (từ mốc `ARRIVED` đầu tiên đến khi cả hai phía `FINISHED`).
- **Tỷ lệ quãng đường rỗng** và **số lần đảo khay trên mỗi đơn xuất**.
- **Năng suất khay bàn giao mỗi giờ mô phỏng** và **số đơn tồn cuối kỳ**.
- **Số hồ sơ đối soát (`reconciliation_cases`) / sự cố mất dấu khay:** Tiêu chí loại tuyệt đối — loại bỏ mọi phương án tăng tốc nhưng gây cấp lệnh trùng, mất dấu khay hoặc kết sổ sai.

---

## 7. Từ Điển Dữ Liệu Chi Tiết (35 Bảng · 402 Cột)

Chương này mô tả đầy đủ **chức năng của từng bảng** và **ý nghĩa chi tiết từng cột** trong thiết kế đích `wcs` (đồng bộ 100% với [02_DATABASE_ERD.dbml](02_DATABASE_ERD.dbml) và [02_DATABASE_ERD.html?schema=target](02_DATABASE_ERD.html?schema=target)).


### 7.1. Miền 1 — Bản đồ, Danh mục vị trí & Binding (12 bảng)


#### 7.1. Bảng `sites` — Đợt 2 (thay `warehouses`) (9 cột)

**Vai trò bảng:** Bảng gốc phân vùng đa kho trên cùng một hệ WCS. Định danh từng nhà kho/site kết nối với bất kỳ WMS/ERP nào thông qua `external_site_id` và `site_code`, đồng thời cô lập môi trường chạy (`SIMULATION` vs `PRODUCTION`).

> Mọi truy vấn vận hành đều lọc theo `site_id` để đảm bảo dữ liệu giữa các kho không trộn lẫn.


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `operational_areas.site_id` · FK → `map_versions.site_id` · FK → `sub_maps.site_id` · FK → `stations.site_id` · FK → `location_catalog.site_id` · FK → `location_bindings.site_id` · FK → `devices.site_id` · FK → `load_unit_runtime.site_id` · FK → `execution_jobs.site_id` · FK → `resource_leases.site_id` · FK → `abnormals.site_id` · NOT NULL | Khóa chính UUID định danh duy nhất site/kho nội bộ trong WCS. |
| `external_site_id` | `varchar(128)` | UQ · NOT NULL | Mã định danh mờ (chuỗi) của kho do hệ thống WMS/ERP bên ngoài cấp; là khóa nối giữa WMS và WCS. |
| `site_code` | `varchar(100)` | UQ · NOT NULL | Mã ngắn dễ đọc của kho (ví dụ `WH-STEEL-01`), dùng làm tham số trên đường dẫn REST API `/sites/{site_code}`. |
| `name` | `varchar(255)` | NOT NULL | Tên hiển thị đầy đủ của nhà kho / site. |
| `environment` | `varchar(24)` | NOT NULL · Mặc định `SIMULATION` | Cô lập môi trường vận hành: `SIMULATION` (mô phỏng) hoặc `PRODUCTION` (chạy thật); chặn lẫn lệnh giữa hai môi trường. |
| `mode` | `varchar(32)` | NOT NULL · Mặc định `SIMULATION` | Chế độ hoạt động hiện tại của site: `SIMULATION`, `AUTO` (tự động) hoặc `MAINTENANCE` (bảo trì). |
| `status` | `varchar(32)` | NOT NULL · Mặc định `ACTIVE` | Trạng thái kích hoạt của site (`ACTIVE`, `INACTIVE`, `LOCKED`). |
| `created_at` | `timestamptz` | NOT NULL | Thời điểm tạo bản ghi (UTC `timestamptz`). |
| `updated_at` | `timestamptz` | NOT NULL | Thời điểm cập nhật bản ghi gần nhất (UTC `timestamptz`). |

#### 7.2. Bảng `operational_areas` — Lõi · Nâng cấp Đợt 2 (9 cột)

**Vai trò bảng:** Chia một kho thành các phân khu vận hành theo công nghệ thiết bị (Tháp nâng 0D, Lưới Shuttle 3D, Sàn AMR tự do, Mạng băng tải, Khu hỗn hợp). Xác định rõ **bên nào nắm quyền điều phối** (`dispatch_owner`) và plugin chiến lược (`workflow_strategy`).

> Bất biến: mỗi phân khu chỉ có duy nhất một bên cấp quyền di chuyển (`WCS` hoặc `VENDOR`).

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(site_id, code)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `sub_maps.area_id` · FK → `stations.area_id` · FK → `location_bindings.area_id` · FK → `devices.area_id` · NOT NULL | Khóa chính UUID của phân khu vận hành. |
| `site_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới `sites.id` phân vùng dữ liệu theo từng kho. |
| `code` | `varchar(64)` | UQ ghép · NOT NULL | Mã phân khu duy nhất trong cùng site (ví dụ `TOWER-M1`, `FLOOR-AMR-01`, `SHUTTLE-A`). |
| `name` | `varchar(255)` | NOT NULL | Tên mô tả phân khu vận hành. |
| `area_type` | `varchar(32)` | NOT NULL | Loại công nghệ mặt bằng của phân khu: `DIRECT_STORAGE` (tháp 0D), `SHUTTLE_GRID`, `FREE_SPACE` (sàn AMR), `CONVEYOR_NETWORK` hoặc `HYBRID`. |
| `dispatch_owner` | `varchar(24)` | NOT NULL | Bên nắm quyền điều phối duy nhất trong phân khu: `WCS` (WCS tự chọn máy/tuyến) hoặc `VENDOR` (giao mục tiêu cho Fleet Manager hãng). |
| `workflow_strategy` | `varchar(64)` | NULL | Mã plugin chiến lược điều phối / chọn xe (`DispatchStrategy`) áp dụng riêng cho phân khu này. |
| `attributes` | `jsonb` | NOT NULL · Mặc định `{}` | Cấu hình mở rộng dạng JSON của phân khu (tham số tốc độ, ưu tiên trạm, luật xếp hàng...). |
| `created_at` | `timestamptz` | NOT NULL | Thời điểm tạo bản ghi (UTC `timestamptz`). |

#### 7.3. Bảng `map_versions` — Lõi (7 cột)

**Vai trò bảng:** Quản lý vòng đời phiên bản bản đồ theo quy trình `DRAFT → Validate → PUBLISHED → RETIRED` (học từ Megvii). Giúp kỹ sư chỉnh sửa bản đồ mới mà không làm gián đoạn các lệnh đang chạy trên phiên bản cũ.

> Partial Unique Index `one_published_map_per_site`: mỗi site chỉ có tối đa 1 bản đồ `PUBLISHED` tại một thời điểm.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(site_id, revision)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `sub_maps.map_version_id` · FK → `stations.map_version_id` · FK → `topology_links.map_version_id` · FK → `traffic_zones.map_version_id` · FK → `location_bindings.map_version_id` · FK → `execution_jobs.map_version_id` · FK → `route_plans.map_version_id` · FK → `simulation_runs.map_version_id` · NOT NULL | Khóa chính UUID của phiên bản bản đồ; được cố định vào từng `execution_jobs` lúc nhận lệnh. |
| `site_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới `sites.id` phân vùng dữ liệu theo từng kho. |
| `revision` | `bigint` | UQ ghép · NOT NULL | Số phiên bản bản đồ tăng dần theo từng site (1, 2, 3...). |
| `catalog_revision` | `bigint` | NOT NULL · Mặc định `0` | Mốc phiên bản danh mục `location_catalog` từ WMS mà phiên bản bản đồ này đã đối chiếu. |
| `status` | `varchar(16)` | NOT NULL | Trạng thái vòng đời bản đồ: `DRAFT` (đang sửa), `PUBLISHED` (đang chạy chính thức), `RETIRED` (đã ngừng). |
| `published_at` | `timestamptz` | NULL | Thời điểm phiên bản bản đồ được kiểm tra hợp lệ và kích hoạt `PUBLISHED`. |
| `created_at` | `timestamptz` | NOT NULL | Thời điểm tạo bản ghi (UTC `timestamptz`). |

#### 7.4. Bảng `sub_maps` — Lõi (15 cột)

**Vai trò bảng:** Mặt bằng con thuộc một phân khu và một phiên bản bản đồ (ví dụ: từng tầng của kho Shuttle, mặt bằng sàn AMR có ảnh nền CAD/SLAM, hoặc không gian địa chỉ 0D của Tháp M1).

> Hỗ trợ 4 hệ tọa độ (`SLOT_ADDRESS`, `LINEAR_1D`, `GRID_MM`, `CONTINUOUS_MM`) trên cùng một schema.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(site_id, code, map_version_id)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `nodes.sub_map_id` · FK → `edges.sub_map_id` · FK → `stations.sub_map_id` · FK → `traffic_zones.sub_map_id` · FK → `binding_access_points.sub_map_id` · FK → `device_runtime.current_sub_map_id` · NOT NULL | Khóa chính UUID của bản đồ con (tầng hoặc khu vực mặt bằng). |
| `site_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới `sites.id` phân vùng dữ liệu theo từng kho. |
| `area_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới phân khu vận hành `operational_areas.id`. |
| `map_version_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới phiên bản bản đồ `map_versions.id`. |
| `code` | `varchar(64)` | UQ ghép · NOT NULL | Mã bản đồ con duy nhất trong cùng site và phiên bản bản đồ (ví dụ `TOWER-M1-0D`, `FLOOR-1`, `SHUTTLE-F03`). |
| `floor_no` | `int` | NOT NULL · Mặc định `1` | Chỉ số tầng vật lý của bản đồ con (mặc định tầng `1`). |
| `coordinate_system` | `varchar(24)` | NOT NULL · Mặc định `GRID_MM` | Hệ tọa độ áp dụng: `SLOT_ADDRESS` (địa chỉ ô 0D), `LINEAR_1D` (tuyến băng tải), `GRID_MM` (lưới Shuttle), `CONTINUOUS_MM` (mặt phẳng liên tục AMR). |
| `width_mm` | `int` | NOT NULL · Mặc định `0` | Chiều rộng mặt bằng con tính bằng milimet (mm). |
| `height_mm` | `int` | NOT NULL · Mặc định `0` | Chiều dài/cao mặt bằng con tính bằng milimet (mm). |
| `origin_x_mm` | `int` | NOT NULL · Mặc định `0` | Tọa độ gốc X (mm) dùng để căn chỉnh bản đồ với hệ tọa độ hiện trường hoặc ảnh CAD. |
| `origin_y_mm` | `int` | NOT NULL · Mặc định `0` | Tọa độ gốc Y (mm) dùng để căn chỉnh bản đồ với hệ tọa độ hiện trường hoặc ảnh CAD. |
| `background_url` | `varchar(512)` | NULL | Đường dẫn ảnh nền CAD / bản đồ SLAM cho giao diện biên tập và giám sát 2D (sàn AMR). |
| `attributes` | `jsonb` | NOT NULL · Mặc định `{}` | Thuộc tính cấu hình mở rộng dạng JSON (tỷ lệ lưới, bước ô, cấu hình hiển thị...). |
| `is_active` | `boolean` | NOT NULL · Mặc định `true` | Cờ bật/tắt sử dụng bản đồ con này trong quá trình lập tuyến. |
| `created_at` | `timestamptz` | NOT NULL | Thời điểm tạo bản ghi (UTC `timestamptz`). |

#### 7.5. Bảng `nodes` — Lõi (11 cột)

**Vai trò bảng:** Đỉnh đồ thị không gian 2D/3D (tọa độ mm, góc hướng) cho khu vực chạy xe Shuttle/AMR. Lưu thuộc tính đặc thù như loại ray (`rail_type`: 1=ray mẹ, 2=ray con), cấm quay, cấm tránh và mã QR mặt sàn.

> Với kho tháp 0D (`SLOT_ADDRESS`), không bắt buộc tạo `nodes`.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(sub_map_id, code)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `edges.from_node_id` · FK → `edges.to_node_id` · FK → `stations.node_id` · FK → `binding_access_points.access_node_id` · FK → `device_runtime.current_node_id` · NOT NULL | Khóa chính UUID của đỉnh đồ thị không gian. |
| `sub_map_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới bản đồ con `sub_maps.id`. |
| `code` | `varchar(64)` | UQ ghép · NOT NULL | Mã điểm duy nhất trong cùng bản đồ con (ví dụ `N-01-05`, `QR-102`). |
| `x` | `int` | NOT NULL | Tọa độ X của điểm trên mặt bằng (đơn vị mm). |
| `y` | `int` | NOT NULL | Tọa độ Y của điểm trên mặt bằng (đơn vị mm). |
| `z` | `int` | NOT NULL · Mặc định `0` | Cao độ Z của điểm (đơn vị mm, mặc định `0`). |
| `heading_deg` | `smallint` | NOT NULL · Mặc định `0` | Góc hướng mặc định tại điểm tính bằng độ (0–359°). |
| `point_type` | `varchar(32)` | NOT NULL | Vai trò của điểm trên đồ thị: `STORAGE`, `ROUTE`, `TURN`, `WAIT`, `CHARGE`, `TRANSFER`, `HANDOFF`, `PARK`. |
| `required_capabilities` | `text[]` | NOT NULL · Mặc định `{}` | Danh sách năng lực tối thiểu thiết bị phải có để đi vào hoặc dừng tại điểm này. |
| `attributes` | `jsonb` | NOT NULL · Mặc định `{}` | Thuộc tính kỹ thuật JSON (ví dụ `rail_type`: 1=ray mẹ / 2=ray con, `no_rotate`, `no_avoid`, `qr_code`). |
| `is_enabled` | `boolean` | NOT NULL · Mặc định `true` | Cờ cho phép hoặc tạm khóa điểm (khi bảo trì/chướng ngại vật). |

#### 7.6. Bảng `edges` — Lõi (13 cột)

**Vai trò bảng:** Cạnh di chuyển có hướng nối giữa hai `nodes` (`LINE`, `BEZIER`, `ARC`), thay thế hoàn toàn khái niệm `Direction_group` cũ. Kiểm soát tốc độ tối đa, giới hạn tải trọng và capability yêu cầu để đi qua đoạn đường.

> Định tuyến chỉ xét các cạnh `is_enabled = true` và thiết bị thỏa đủ `required_capabilities` + `limit_weight_kg`.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(sub_map_id, from_node_id, to_node_id)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của cạnh di chuyển có hướng. |
| `sub_map_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới bản đồ con `sub_maps.id`. |
| `from_node_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới điểm xuất phát (`nodes.id`). |
| `to_node_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới điểm đích (`nodes.id`) theo chiều di chuyển cho phép. |
| `edge_type` | `varchar(16)` | NOT NULL · Mặc định `LINE` | Hình dạng quỹ đạo di chuyển: `LINE` (đường thẳng), `BEZIER` (đường cong Bezier), `ARC` (cung tròn). |
| `distance_mm` | `int` | NOT NULL | Chiều dài hình học của đoạn đường tính bằng milimet (mm). |
| `cost_weight` | `int` | NOT NULL · Mặc định `100` | Trọng số chi phí ưu tiên dùng trong thuật toán tìm đường (A*/Dijkstra); giá trị càng nhỏ càng được ưu tiên. |
| `max_velocity_mms` | `int` | NULL | Giới hạn tốc độ di chuyển tối đa trên đoạn đường (mm/giây). |
| `limit_weight_kg` | `numeric(10,2)` | NULL | Tải trọng tối đa cho phép (kg) đi qua cạnh (dùng cho kết cấu sàn/kệ chịu lực khác nhau). |
| `required_capabilities` | `text[]` | NOT NULL · Mặc định `{}` | Danh sách capability thiết bị bắt buộc có để di chuyển qua cạnh này. |
| `control_points` | `jsonb` | NULL | Tọa độ các điểm điều khiển đường cong (JSON) khi `edge_type` là `BEZIER` hoặc `ARC`. |
| `attributes` | `jsonb` | NOT NULL · Mặc định `{}` | Thuộc tính mở rộng JSON của cạnh (hướng xe bắt buộc, cảm biến an toàn...). |
| `is_enabled` | `boolean` | NOT NULL · Mặc định `true` | Cờ bật/tắt cho phép lưu thông trên cạnh. |

#### 7.7. Bảng `stations` — Lõi (12 cột)

**Vai trò bảng:** Các trạm thao tác, bàn giao, vùng đệm, cửa thang nâng, đầu băng tải hoặc trạm sạc. Là điểm giao tiếp giữa người–máy hoặc giữa hai loại thiết bị khác vùng (ví dụ Tháp M1 ↔ Sàn AMR).

> Phân biệt `carry_mode`: bàn giao kiện hàng (`CARRY_LOAD`) hay thang nâng chở cả xe (`CARRY_DEVICE`).

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(map_version_id, code)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `topology_links.from_station_id` · FK → `topology_links.to_station_id` · FK → `binding_access_points.station_id` · FK → `device_runtime.current_station_id` · FK → `load_unit_runtime.station_id` · FK → `station_flows.station_id` · NOT NULL | Khóa chính UUID của trạm thao tác / bàn giao. |
| `site_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới `sites.id` phân vùng dữ liệu theo từng kho. |
| `area_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới phân khu vận hành `operational_areas.id`. |
| `map_version_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới phiên bản bản đồ `map_versions.id`. |
| `sub_map_id` | `uuid` | NULL | Khóa ngoại trỏ tới bản đồ con `sub_maps.id`. |
| `node_id` | `uuid` | NULL | Khóa ngoại trỏ tới đỉnh đồ thị `nodes.id` (nếu có gắn với đồ thị 2D/3D). |
| `code` | `varchar(64)` | UQ ghép · NOT NULL | Mã trạm duy nhất trong phiên bản bản đồ (ví dụ `M1-HANDOFF-01`, `M1-BUFFER-01`, `ELV-01-F03`); đồng thời là mã tài nguyên vật lý bất biến. |
| `station_type` | `varchar(32)` | NOT NULL | Loại trạm: `HANDOFF` (cổng xuất/nhập), `BUFFER` (ô đệm), `ELEVATOR_PORT` (cửa thang), `CONVEYOR_PORT`, `CHARGE`, `WORKSTATION`. |
| `carry_mode` | `varchar(24)` | NOT NULL · Mặc định `CARRY_LOAD` | Chế độ vận chuyển tại trạm: `CARRY_LOAD` (bàn giao kiện/khay) hoặc `CARRY_DEVICE` (thang nâng chở cả xe Shuttle). |
| `capacity` | `int` | NOT NULL · Mặc định `1` | Sức chứa đồng thời tối đa (số kiện hoặc số thiết bị) tại trạm. |
| `attributes` | `jsonb` | NOT NULL · Mặc định `{}` | Thông số mở rộng JSON (địa chỉ IO cảm biến `haveCargo`, thời gian chờ bàn giao, danh sách thiết bị phục vụ...). |
| `status` | `varchar(32)` | NOT NULL · Mặc định `ACTIVE` | Trạng thái vận hành của trạm (`ACTIVE`, `PAUSED`, `DISABLED`, `MAINTENANCE`). |

#### 7.8. Bảng `topology_links` — Lõi (10 cột)

**Vai trò bảng:** Cầu nối N–N giữa các `stations` nằm trên các tầng hoặc phân khu khác nhau (thang nâng đứng nối 10 tầng, cầu băng tải, cổng chuyển vùng Tháp ↔ Sàn, đường dốc).

> Giúp thuật toán lập tuyến ghép liền mạch hành trình xuyên tầng / xuyên khu vực.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(map_version_id, from_station_id, to_station_id, link_type)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của liên kết xuyên tầng / xuyên khu vực. |
| `map_version_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới phiên bản bản đồ `map_versions.id`. |
| `from_station_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới trạm đầu nguồn (`stations.id`). |
| `to_station_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới trạm đầu đích (`stations.id`). |
| `link_type` | `varchar(32)` | UQ ghép · NOT NULL | Loại cầu nối vật lý: `VERTICAL_ELEVATOR` (thang nâng đứng), `CONVEYOR_BRIDGE` (băng tải), `AREA_GATE` (cổng liên khu), `RAMP` (dốc). |
| `required_capabilities` | `text[]` | NOT NULL · Mặc định `{}` | Danh sách capability yêu cầu để đi qua cầu nối này. |
| `travel_cost_ms` | `int` | NOT NULL · Mặc định `5000` | Thời gian di chuyển ước tính qua cầu nối (mili-giây) phục vụ tính chi phí tuyến đa tầng. |
| `bidirectional` | `boolean` | NOT NULL · Mặc định `true` | Cho phép di chuyển hai chiều (`true`) hay chỉ một chiều từ `from` sang `to` (`false`). |
| `attributes` | `jsonb` | NOT NULL · Mặc định `{}` | Cấu hình mở rộng JSON (mã thiết bị thang nâng trung gian, tín hiệu liên động...). |
| `is_enabled` | `boolean` | NOT NULL · Mặc định `true` | Cờ bật/tắt sử dụng cầu nối trong lập tuyến. |

#### 7.9. Bảng `traffic_zones` — Lõi (9 cột)

**Vai trò bảng:** Vùng kiểm soát giao thông và khóa liên động an toàn (giới hạn số xe đồng thời `CAPACITY_LIMIT`, cửa cuốn an toàn `SAFETY_INTERLOCK`, vùng độc quyền `EXCLUSIVE`, vùng cấm vào `NO_ENTRY`).

> Khi `is_locked = true` (ví dụ đang bảo trì hoặc chờ đối soát), Scheduler dừng cấp bước đi vào vùng này.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(map_version_id, code)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của vùng kiểm soát giao thông / an toàn. |
| `map_version_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới phiên bản bản đồ `map_versions.id`. |
| `sub_map_id` | `uuid` | NULL | Khóa ngoại trỏ tới bản đồ con `sub_maps.id`. |
| `code` | `varchar(64)` | UQ ghép · NOT NULL | Mã vùng giao thông duy nhất trong cùng phiên bản bản đồ. |
| `zone_type` | `varchar(32)` | NOT NULL | Kiểu luật kiểm soát: `CAPACITY_LIMIT` (giới hạn số xe), `SAFETY_INTERLOCK` (cửa cuốn/rào an toàn), `EXCLUSIVE` (độc quyền 1 xe), `NO_ENTRY` (cấm vào). |
| `max_devices` | `int` | NOT NULL · Mặc định `1` | Số lượng thiết bị tối đa được phép hoạt động đồng thời trong vùng. |
| `node_codes` | `text[]` | NOT NULL · Mặc định `{}` | Danh sách mã các `nodes` thuộc phạm vi kiểm soát của vùng. |
| `geometry` | `jsonb` | NOT NULL · Mặc định `{}` | Đa giác/hình học tọa độ JSON mô tả ranh giới vùng trên bản đồ 2D. |
| `is_locked` | `boolean` | NOT NULL · Mặc định `false` | Cờ khóa khẩn cấp hoặc khóa chờ đối soát toàn vùng (`true` sẽ ngừng cấp bước mới vào vùng). |

#### 7.10. Bảng `location_catalog` — Đợt 2 · Chuẩn hóa 3 lớp (9 cột)

**Vai trò bảng:** Bản sao chỉ đọc tại WCS của danh mục ô vị trí do WMS làm chủ, đồng bộ một chiều qua API `PUT /locations/sync` (`SyncLocationCatalog`). Tách hoàn toàn vòng đời ô nghiệp vụ WMS khỏi bản đồ kỹ thuật WCS.

> Khóa duy nhất kép `(site_id, external_location_id)` và `(site_id, id, external_location_id)` phục vụ khóa ngoại ghép từ `location_bindings`.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(site_id, external_location_id)` · UNIQUE ghép `(site_id, id, external_location_id)` · INDEX `(site_id, location_code)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · UQ ghép · NOT NULL | Khóa chính UUID nội bộ tại WCS cho bản ghi danh mục ô WMS. |
| `site_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới `sites.id` phân vùng dữ liệu theo từng kho. |
| `external_location_id` | `varchar(128)` | UQ ghép · NOT NULL | ID bất biến (chuỗi) của ô vị trí do WMS quản lý — dùng làm khóa nối duy nhất giữa WMS và WCS. |
| `location_code` | `varchar(128)` | NOT NULL | Mã hiển thị nghiệp vụ của ô từ WMS (ví dụ `M1-A-L03-D2`); có thể đổi tên mà không gãy liên kết theo ID. |
| `location_type` | `varchar(24)` | NOT NULL | Phân loại nghiệp vụ của ô từ WMS: `STORAGE` (ô lưu trữ), `BUFFER` (ô đệm), `HANDOFF` (cổng giao), `FLOOR` (ô sàn). |
| `wms_enabled` | `boolean` | NOT NULL · Mặc định `true` | Trạng thái bật/khóa ô từ phía WMS; nếu `false`, WCS từ chối tiếp nhận lệnh dùng ô này. |
| `catalog_revision` | `bigint` | NOT NULL · Mặc định `0` | Số phiên bản đồng bộ tăng dần của danh mục ô từ WMS để phát hiện thiếu delta. |
| `metadata` | `jsonb` | NOT NULL · Mặc định `{}` | Siêu dữ liệu phụ từ WMS dạng JSON (tên vùng WMS, nhóm hàng...) chỉ dùng hiển thị tham chiếu. |
| `synced_at` | `timestamptz` | NOT NULL | Thời điểm bản ghi này được đồng bộ gần nhất qua API `SyncLocationCatalog`. |

#### 7.11. Bảng `location_bindings` — Lõi · Nâng cấp Đợt 2 (15 cột)

**Vai trò bảng:** Cầu nối duy nhất giữa WMS và WCS, trả lời câu hỏi **'Ô logic của WMS nằm ở đích vật lý nào trên bản đồ WCS?'**. Ánh xạ 1–1 trong cùng `map_version` từ `external_location_id` sang `physical_slot_ref` và địa chỉ máy/PLC (`device_address`).

> Ràng buộc khóa ngoại ghép 3 cột `(site_id, catalog_id, external_location_id) → location_catalog` và `UNIQUE (map_version_id, physical_slot_ref)`.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(map_version_id, external_location_id)` · UNIQUE ghép `(map_version_id, physical_slot_ref)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `binding_access_points.binding_id` · FK → `execution_movements.from_binding_id` · FK → `execution_movements.to_binding_id` · FK → `steps.from_binding_id` · FK → `steps.to_binding_id` · NOT NULL | Khóa chính UUID của bản ghi ánh xạ vị trí. |
| `site_id` | `uuid` | FK ghép → `location_catalog` · NOT NULL | Khóa ngoại trỏ tới `sites.id` phân vùng dữ liệu theo từng kho. |
| `map_version_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới phiên bản bản đồ `map_versions.id`. |
| `catalog_id` | `uuid` | FK ghép → `location_catalog` · NOT NULL | Khóa ngoại ghép 3 cột `(site_id, catalog_id, external_location_id) → location_catalog` đảm bảo khớp đúng site và bản ghi danh mục WMS. |
| `external_location_id` | `varchar(128)` | FK ghép → `location_catalog` · UQ ghép · NOT NULL | ID ô logic từ WMS (tham gia khóa ngoại ghép và khóa duy nhất trong cùng `map_version`). |
| `location_code` | `varchar(128)` | NOT NULL | Ảnh chụp mã ô tại phiên bản bản đồ này để hiển thị nhanh và đối chiếu lịch sử. |
| `binding_type` | `varchar(24)` | NOT NULL | Kiểu ánh xạ vật lý: `DIRECT_ADDRESS` (địa chỉ PLC trực tiếp cho tháp 0D), `GRAPH_NODE` (đỉnh đồ thị), `STATION` (trạm), `LANE_SLOT` (ô trên làn sâu). |
| `physical_slot_ref` | `varchar(128)` | UQ ghép · NOT NULL | Mã đích vật lý duy nhất bất biến xuyên phiên bản bản đồ (ví dụ `M1:A:L03:D2`), làm khóa cấp `resource_leases` chống cấp trùng giữa V1 và V2. |
| `area_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới phân khu vận hành `operational_areas.id`. |
| `lane_code` | `varchar(64)` | NULL | Mã làn lưu trữ chung (dùng cho kệ double-deep / làn Shuttle nhiều độ sâu). |
| `depth_index` | `smallint` | NOT NULL · Mặc định `1` | Chỉ số độ sâu của ô trong làn (`1` = ô ngoài/gần lối vào, `2` = ô sâu bên trong...). |
| `device_address` | `jsonb` | NOT NULL · Mặc định `{}` | Địa chỉ vật lý riêng cho driver thiết bị dạng JSON (ví dụ `{tower:'M1', side:'A', level:3, depth:2, plc_slot:14}`). |
| `max_weight_kg` | `numeric(10,2)` | NULL | Tải trọng tối đa của ô lưu trữ (kg) dùng kiểm tra khả thi trước khi nhận lệnh. |
| `is_enabled` | `boolean` | NOT NULL · Mặc định `true` | Cờ bật/khóa kỹ thuật ô tại tầng WCS (ví dụ khóa ô do hỏng cảm biến kệ). |
| `updated_at` | `timestamptz` | NOT NULL | Thời điểm cập nhật bản ghi gần nhất (UTC `timestamptz`). |

#### 7.12. Bảng `binding_access_points` — Đợt 2 · Chuẩn hóa 3 lớp (11 cột)

**Vai trò bảng:** Tách riêng câu hỏi **'Thiết bị nào tiếp cận đích vật lý này từ đâu?'**. Một ô Shuttle sâu có thể khai báo 2 điểm tiếp cận từ 2 đầu ray (`N10`/`N20`); nhiều ô sâu `D1`/`D2` của Tháp M1 dùng chung 1 trạm Lifter `L1`.

> Ràng buộc `CHECK (access_node_id IS NOT NULL OR station_id IS NOT NULL)`.


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của điểm tiếp cận vật lý. |
| `binding_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới `location_bindings.id` mà điểm tiếp cận này phục vụ. |
| `sub_map_id` | `uuid` | NULL | Khóa ngoại trỏ tới bản đồ con `sub_maps.id`. |
| `access_node_id` | `uuid` | NULL | Khóa ngoại trỏ tới `nodes.id` nơi thiết bị đỗ để lấy/đặt hàng (phải thỏa `CHECK` không đồng thời NULL với `station_id`). |
| `station_id` | `uuid` | NULL | Khóa ngoại trỏ tới `stations.id` nơi thiết bị thao tác (ví dụ trạm Lifter L1 phục vụ cả D1 và D2). |
| `operation` | `varchar(16)` | NOT NULL · Mặc định `BOTH` | Phạm vi thao tác cho phép từ lối vào này: `PICK` (chỉ lấy), `PLACE` (chỉ đặt) hoặc `BOTH` (cả hai). |
| `approach_dir` | `smallint` | NOT NULL · Mặc định `0` | Hướng tiếp cận thiết bị tính bằng độ hoặc mã hướng chuẩn của làn (0, 90, 180, 270). |
| `device_class` | `varchar(32)` | NULL | Giới hạn nhóm thiết bị được dùng lối vào này (ví dụ `LIFTER`, `CARRIER`); `NULL` nếu mọi nhóm đủ capability đều dùng được. |
| `required_capabilities` | `text[]` | NOT NULL · Mặc định `{}` | Danh sách capability thiết bị bắt buộc có để thao tác từ điểm tiếp cận này. |
| `priority` | `smallint` | NOT NULL · Mặc định `1` | Độ ưu tiên khi ô có nhiều lối tiếp cận (`1` = ưu tiên cao nhất). |
| `is_enabled` | `boolean` | NOT NULL · Mặc định `true` | Cờ bật/tắt riêng từng lối tiếp cận (ví dụ tạm khóa 1 đầu làn khi sửa chữa). |

### 7.2. Miền 2 — Thiết bị & Trạng thái vật lý (3 bảng)


#### 7.13. Bảng `devices` — Lõi · Nâng cấp Đợt 2 (19 cột)

**Vai trò bảng:** Danh mục tài sản thiết bị độc lập hãng (Thang nâng, Shuttle, AMR, Băng tải, PLC IO, Sub-gateway). Tách rõ chế độ điều phối (`DIRECT` vs `FLEET_MANAGER`), chiều kết nối (`SERVER` vs `CLIENT`), tầng truyền tải (`transport`), codec (`driver`) và năng lực (`capabilities[]`).

> Chỉ mục GIN trên `capabilities` hỗ trợ Scheduler lọc nhanh thiết bị đáp ứng yêu cầu bước thực thi.


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `device_runtime.device_id` · FK → `load_unit_runtime.device_id` · FK → `steps.assigned_device_id` · FK → `commands.device_id` · FK → `resource_leases.holder_device_id` · FK → `device_events.device_id` · FK → `abnormals.device_id` · FK → `route_plans.device_id` · NOT NULL | Khóa chính UUID định danh thiết bị trong WCS. |
| `site_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới `sites.id` phân vùng dữ liệu theo từng kho. |
| `area_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới phân khu vận hành `operational_areas.id`. |
| `sn` | `varchar(64)` | UQ · NOT NULL | Số serial / mã định danh duy nhất toàn hệ thống của thiết bị (ví dụ `LIFTER-M1`, `SHUTTLE-01`, `AMR-02`). |
| `name` | `varchar(128)` | NOT NULL | Tên hiển thị dễ hiểu của thiết bị trên giao diện điều hành. |
| `device_class` | `varchar(32)` | NOT NULL | Nhóm thiết bị vật lý: `CARRIER` (Shuttle/AMR), `LIFTER` (thang nâng/tháp), `CONVEYOR` (băng tải), `STATION_IO` (cảm biến/cửa), `SUB_GATEWAY` (bộ điều phối hãng). |
| `control_mode` | `varchar(24)` | NOT NULL · Mặc định `DIRECT` | Chế độ điều khiển: `DIRECT` (WCS điều khiển trực tiếp) hoặc `FLEET_MANAGER` (giao mục tiêu cho phần mềm hãng). |
| `connect_type` | `varchar(16)` | NOT NULL · Mặc định `CLIENT` | Chiều thiết lập kết nối mạng: `SERVER` (thiết bị tự kết nối lên WCS) hoặc `CLIENT` (WCS chủ động kết nối tới PLC/Hub). |
| `vendor` | `varchar(64)` | NOT NULL · Mặc định `GENERIC` | Tên nhà sản xuất / hãng thiết bị (ví dụ `SIEMENS`, `MEGVII`, `GENERIC`). |
| `model` | `varchar(64)` | NOT NULL · Mặc định `GENERIC` | Mã dòng sản phẩm / model thiết bị phục vụ chọn đúng hồ sơ driver và giới hạn cơ khí. |
| `transport` | `varchar(32)` | NOT NULL | Giao thức tầng truyền tải: `SIM`, `TCP`, `MQTT`, `MODBUS_TCP`, `S7`, `OPC_UA`, `HTTP`. |
| `driver` | `varchar(64)` | NOT NULL | Tên codec plugin xử lý bản tin thiết bị (ví dụ `virtual_tower`, `virtual_amr`, `vda5050`, `megvii_hub`, `s7_plc`). |
| `endpoint` | `varchar(255)` | NULL | Địa chỉ kết nối mạng (IP:Port, URL REST hoặc MQTT topic prefix) của thiết bị / PLC / Fleet Hub. |
| `mode` | `varchar(16)` | NOT NULL · Mặc định `SIM` | Chế độ chạy của thiết bị: `SIM` (giả lập) hoặc `REAL` (phần cứng thật); chặn tuyệt đối gửi lệnh chéo môi trường. |
| `capabilities` | `text[]` | NOT NULL · Mặc định `{}` | Mảng năng lực của thiết bị (ví dụ `['TOWER_LIFTER','PICK','PLACE','HEAVY_3500KG']`) dùng để khớp với `steps.required_capabilities`. |
| `max_weight_kg` | `numeric(10,2)` | NULL | Tải trọng nâng/chở tối đa (kg) của thiết bị. |
| `config` | `jsonb` | NOT NULL · Mặc định `{}` | Cấu hình chi tiết theo từng driver dạng JSON (timeout, thanh ghi Modbus/DB S7, chu kỳ heartbeat, thông số xác thực...). |
| `is_enabled` | `boolean` | NOT NULL · Mặc định `true` | Cờ cho phép Scheduler phân bổ việc cho thiết bị (`false` khi đang ngừng bảo trì). |
| `updated_at` | `timestamptz` | NOT NULL | Thời điểm cập nhật bản ghi gần nhất (UTC `timestamptz`). |

#### 7.14. Bảng `device_runtime` — Lõi · Nâng cấp Đợt 2 (20 cột)

**Vai trò bảng:** Bảng nóng lưu trạng thái thời gian thực hiện tại của từng thiết bị (quan hệ 1–1 với `devices`). Kế thừa Megvii: ghi nhận 4 lỗi mâu thuẫn khi online lại (`online_ill_type`), cờ khóa tay (`manual_lock`) và chế độ cứu hộ (`rescue_mode`).

> Mỗi khi thiết bị online lại mà `online_ill_type > 0`, WCS không cấp việc mới cho đến khi đối soát xong.


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `device_id` | `uuid` | PK · NOT NULL | Khóa chính kiêm khóa ngoại 1–1 trỏ tới `devices.id`. |
| `online_state` | `varchar(16)` | NOT NULL · Mặc định `OFFLINE` | Trạng thái kết nối mạng hiện tại: `ONLINE` hoặc `OFFLINE`. |
| `op_state` | `varchar(24)` | NOT NULL · Mặc định `IDLE` | Trạng thái vận hành hiện tại của máy: `IDLE`, `BUSY`, `CHARGING`, `ERROR`, `PAUSED`. |
| `online_ill_type` | `smallint` | NOT NULL · Mặc định `0` | Mã phát hiện mâu thuẫn khi thiết bị online lại (học Megvii): `0`=OK, `1`=OFF_NODE (lệch điểm), `2`=LOAD_MISMATCH (lệch cảm biến có tải), `3`=LOAD_CODE_MISMATCH (sai mã khay), `4`=LIFTER_FAULT. |
| `manual_lock` | `boolean` | NOT NULL · Mặc định `false` | Cờ khóa thủ công bởi vận hành viên (`true` = chặn cấp việc tự động cho thiết bị này). |
| `rescue_mode` | `boolean` | NOT NULL · Mặc định `false` | Cờ chế độ cứu hộ (`true` = máy đang được điều khiển giải cứu xe lỗi hoặc xử lý sự cố hiện trường). |
| `current_sub_map_id` | `uuid` | NULL | Bản đồ con hiện tại nơi thiết bị đang đứng. |
| `current_node_id` | `uuid` | NULL | Đỉnh đồ thị gần nhất thiết bị báo cáo đang đứng. |
| `current_station_id` | `uuid` | NULL | Trạm hiện tại thiết bị đang đậu hoặc đang thao tác. |
| `x` | `int` | NULL | Tọa độ X thời gian thực của thiết bị (mm). |
| `y` | `int` | NULL | Tọa độ Y thời gian thực của thiết bị (mm). |
| `z` | `int` | NULL | Cao độ / tầng Z thời gian thực của thiết bị (mm). |
| `heading_deg` | `smallint` | NULL | Góc hướng hiện tại của thiết bị (độ). |
| `current_step_id` | `uuid` | NULL | Khóa ngoại trỏ tới `steps.id` mà thiết bị đang trực tiếp thực hiện. |
| `battery_pct` | `smallint` | NULL | Phần trăm pin hiện tại (0–100%) đối với xe chạy pin (Shuttle/AMR); `NULL` với PLC/Lifter cắm điện lưới. |
| `has_load` | `boolean` | NOT NULL · Mặc định `false` | Tín hiệu cảm biến thiết bị hiện đang mang kiện hàng/khay hay không (`true`/`false`). |
| `error_code` | `varchar(64)` | NULL | Mã lỗi phần cứng hiện hành từ PLC/Robot (nếu có). |
| `raw_state` | `jsonb` | NOT NULL · Mặc định `{}` | Bản sao nguyên vẹn gói trạng thái thô gần nhất từ thiết bị (JSON) phục vụ chẩn đoán sự cố. |
| `last_heartbeat_at` | `timestamptz` | NULL | Thời điểm nhận nhịp tim hoặc sự kiện trạng thái gần nhất từ thiết bị. |
| `updated_at` | `timestamptz` | NOT NULL | Thời điểm cập nhật bản ghi gần nhất (UTC `timestamptz`). |

#### 7.15. Bảng `load_unit_runtime` — Lõi (11 cột)

**Vai trò bảng:** Theo dõi vị trí vật lý quan sát được của từng kiện hàng / khay (`LOCATION`, `DEVICE`, `STATION`, `UNKNOWN`). Là nguồn dữ liệu cốt lõi cho Startup Recovery và mảng `holders[]` báo về WMS khi hủy hoặc đối soát.

> Phân biệt rõ với sổ tồn WMS: WCS chỉ lưu vị trí vật lý quan sát được, không quản lý số lượng tồn kho.

**Khóa / Chỉ mục bảng:** PK ghép `(site_id, load_unit_code)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `site_id` | `uuid` | PK · NOT NULL | Khóa chính ghép phần 1 kiêm khóa ngoại trỏ tới `sites.id`. |
| `load_unit_code` | `varchar(255)` | PK · NOT NULL | Khóa chính ghép phần 2 — mã định danh kiện hàng / khay / pallet (ví dụ `TRAY-A`, `TRAY-B`, `LU-0001`). |
| `load_unit_type` | `varchar(32)` | NOT NULL · Mặc định `LOAD` | Loại đơn vị tải trung tính (`TRAY`, `PALLET`, `BOX`, `LOAD`). |
| `holder_type` | `varchar(24)` | NOT NULL | Loại đối tượng hiện đang giữ kiện hàng: `LOCATION` (nằm ở ô), `DEVICE` (đang trên máy), `STATION` (đang ở trạm), `UNKNOWN` (chưa rõ, cần đối soát). |
| `external_location_id` | `varchar(128)` | NULL | ID ô WMS hiện đang giữ kiện hàng (có giá trị khi `holder_type = LOCATION`). |
| `location_code` | `varchar(128)` | NULL | Mã hiển thị của ô hiện đang giữ kiện hàng. |
| `device_id` | `uuid` | NULL | Khóa ngoại trỏ tới thiết bị hiện đang mang kiện hàng (khi `holder_type = DEVICE`). |
| `station_id` | `uuid` | NULL | Khóa ngoại trỏ tới trạm hiện đang giữ kiện hàng (khi `holder_type = STATION`). |
| `active_job_id` | `uuid` | NULL | Khóa ngoại trỏ tới `execution_jobs.id` đang trực tiếp vận chuyển kiện hàng này (nếu có). |
| `attributes` | `jsonb` | NOT NULL · Mặc định `{}` | Thuộc tính vật lý bổ sung dạng JSON (trọng lượng đo được, kích thước, tình trạng cảm biến). |
| `updated_at` | `timestamptz` | NOT NULL | Thời điểm cập nhật bản ghi gần nhất (UTC `timestamptz`). |

### 7.3. Miền 3 — Động cơ Thực thi & Bằng chứng M1 (8 bảng)


#### 7.16. Bảng `execution_jobs` — Lõi · Nâng cấp M1 & Đợt 2 (28 cột)

**Vai trò bảng:** Bảng trung tâm đại diện cho một lệnh vận chuyển chuẩn Contract v1 (hỗ trợ cả `GOAL_BASED` và `EXPLICIT_PLAN`). Cố định `map_version_id` và `plan_hash`, lưu hộp kín `external_payload` của WMS và lưu `resume_state` để phục hồi an toàn qua restart.

> Partial Unique Index `one_active_attempt_per_job`: mỗi `(site_id, external_job_id)` chỉ có tối đa 1 lần chạy đang hoạt động.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(site_id, external_job_id, execution_attempt)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `load_unit_runtime.active_job_id` · FK → `execution_movements.job_id` · FK → `steps.job_id` · FK → `station_flows.job_id` · FK → `abnormals.job_id` · FK → `job_transitions.job_id` · FK → `reconciliation_cases.job_id` · NOT NULL | Khóa chính UUID nội bộ của lệnh thực thi trong WCS. |
| `site_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới `sites.id` phân vùng dữ liệu theo từng kho. |
| `contract_version` | `smallint` | NOT NULL · Mặc định `1` | Phiên bản Hợp đồng Bắc hướng (mặc định `1`) áp dụng cho lệnh này. |
| `external_job_id` | `varchar(128)` | UQ ghép · NOT NULL | ID công việc nghiệp vụ (Job) do WMS cấp. |
| `external_execution_id` | `varchar(128)` | UQ · NOT NULL | ID duy nhất toàn hệ của một lần thử thực thi (dùng làm partition key Kafka và khóa chống trùng). |
| `execution_attempt` | `int` | UQ ghép · NOT NULL · Mặc định `1` | Số thứ tự lần thử thực thi của cùng một `external_job_id` (tăng lên 2, 3... nếu tạo lần chạy mới sau đối soát). |
| `environment` | `varchar(24)` | NOT NULL | Môi trường thực thi (`SIMULATION` \| `PRODUCTION`); phải khớp `sites.environment` và `devices.mode`. |
| `planning_mode` | `varchar(24)` | NOT NULL · Mặc định `GOAL_BASED` | Chế độ lập kế hoạch: `GOAL_BASED` (WCS tự lập chặng trong phạm vi ủy quyền) hoặc `EXPLICIT_PLAN` (WMS gửi chuỗi movement bất biến). |
| `operation_type` | `varchar(32)` | NOT NULL | Loại nghiệp vụ vận chuyển: `INBOUND`, `OUTBOUND`, `RELOCATE`, `TRANSFER`, `RETURN`. |
| `map_version_id` | `uuid` | NOT NULL | Phiên bản bản đồ được cố định lúc chấp nhận lệnh; bảo vệ lệnh khỏi bị lệch khi publish bản đồ mới. |
| `last_sequence` | `bigint` | NOT NULL · Mặc định `0` | Số thứ tự `sequence` sự kiện cao nhất đã ghi vào `wcs_outbox` cho lần chạy này. |
| `plan_hash` | `varchar(64)` | NOT NULL | Mã băm SHA-256 khóa bất biến kế hoạch movement đã chấp nhận. |
| `load_unit_code` | `varchar(255)` | NOT NULL | Mã kiện hàng/khay chính của yêu cầu vận chuyển. |
| `load_unit_type` | `varchar(32)` | NOT NULL · Mặc định `LOAD` | Loại kiện hàng chính (`TRAY`, `PALLET`, `LOAD`...). |
| `load_attributes` | `jsonb` | NOT NULL · Mặc định `{}` | Thuộc tính vật lý của kiện hàng (trọng lượng `weight_kg`, kích thước) dùng kiểm tra năng lực thiết bị và cạnh đường. |
| `external_payload` | `jsonb` | NOT NULL · Mặc định `{}` | Hộp kín JSON chứa dữ liệu đặc thù của WMS (mã đơn hàng, số lô, quy cách thép); lõi WCS không đọc, chỉ trả nguyên lại trong mọi sự kiện. |
| `from_location_ref` | `varchar(128)` | NOT NULL | ID ô nguồn ban đầu trong yêu cầu vận chuyển của WMS. |
| `to_location_ref` | `varchar(128)` | NOT NULL | ID ô đích cuối cùng trong yêu cầu vận chuyển của WMS. |
| `workflow_code` | `varchar(64)` | NOT NULL | Mã workflow plugin đã chọn để phân rã lệnh (ví dụ `tower_direct`, `shuttle_multifloor`). |
| `workflow_version` | `varchar(16)` | NOT NULL · Mặc định `v1` | Phiên bản workflow đã chốt (ví dụ `v1`) để đảm bảo phục hồi đúng logic cũ sau restart. |
| `priority` | `int` | NOT NULL · Mặc định `5` | Độ ưu tiên xếp hàng thực thi (số càng lớn càng ưu tiên cao). |
| `status` | `varchar(28)` | NOT NULL · Mặc định `PENDING` | Trạng thái hiện tại của job (`PENDING`, `RUNNING`, `PAUSED`, `CANCELLING`, `RECOVERING`, `RECONCILIATION_REQUIRED`, `COMPLETED`, `FAILED`, `CANCELLED`, `REJECTED`). |
| `resume_state` | `varchar(28)` | NULL | Trạng thái ý định được lưu lại trước khi vào `RECOVERING` (`RUNNING`, `PAUSED`, `CANCELLING`) để tránh restart lặp làm tự chạy tiếp job đang tạm dừng/hủy. |
| `error_code` | `varchar(64)` | NULL | Mã lỗi chuẩn hóa nếu job bị từ chối, thất bại hoặc chuyển đối soát. |
| `error_message` | `text` | NULL | Thông điệp chi tiết nguyên nhân lỗi phục vụ vận hành và nhật ký. |
| `created_at` | `timestamptz` | NOT NULL | Thời điểm tạo bản ghi (UTC `timestamptz`). |
| `updated_at` | `timestamptz` | NOT NULL | Thời điểm cập nhật bản ghi gần nhất (UTC `timestamptz`). |
| `finished_at` | `timestamptz` | NULL | Thời điểm job chuyển sang trạng thái kết thúc (`COMPLETED`, `FAILED`, `CANCELLED`, `REJECTED`). |

#### 7.17. Bảng `execution_movements` — Lõi (11 cột)

**Vai trò bảng:** Các chặng di chuyển cấp nghiệp vụ bên trong một `execution_jobs` (ví dụ 4 chặng `M1..M4` đảo khay ở Tower M1). Mỗi bản ghi tương ứng một cặp sự kiện `movement.picked` và `movement.placed` báo về WMS.

> Một movement có thể phân rã thành nhiều `steps` kỹ thuật tùy layout và số thiết bị tham gia.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(job_id, external_movement_id)` · UNIQUE ghép `(job_id, movement_no)` · UNIQUE ghép `(job_id, id)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · UQ ghép · NOT NULL | Khóa chính UUID của chặng di chuyển nghiệp vụ. |
| `job_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới lệnh thực thi cha `execution_jobs.id`. |
| `external_movement_id` | `varchar(128)` | UQ ghép · NOT NULL | ID chặng do WMS gửi (với `EXPLICIT_PLAN`, ví dụ `M1..M4`) hoặc do WCS sinh cố định (với `GOAL_BASED`). |
| `movement_no` | `int` | UQ ghép · NOT NULL | Thứ tự tuần tự của chặng trong job (1, 2, 3, 4...). |
| `movement_type` | `varchar(32)` | NOT NULL | Phân loại chặng nghiệp vụ (`INBOUND`, `OUTBOUND`, `RESHUFFLE`, `PUSH_BACK`, `PULL_FORWARD`, `TRANSFER`). |
| `load_unit_code` | `varchar(255)` | NOT NULL | Mã kiện hàng/khay cụ thể được di chuyển trong chặng này (ví dụ `TRAY-A` ở M1/M4, `TRAY-B` ở M2/M3). |
| `from_binding_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới `location_bindings.id` nguồn của chặng (đã cố định theo `map_version_id`). |
| `to_binding_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới `location_bindings.id` đích của chặng. |
| `status` | `varchar(24)` | NOT NULL · Mặc định `PENDING` | Trạng thái của chặng (`PENDING`, `RUNNING`, `PICKED`, `PLACED`, `FAILED`, `CANCELLED`). |
| `picked_at` | `timestamptz` | NULL | Thời điểm xác nhận thiết bị đã nhấc kiện rời khỏi nguồn (tương ứng sự kiện `movement.picked`). |
| `placed_at` | `timestamptz` | NULL | Thời điểm xác nhận thiết bị đã đặt kiện xuống đích (tương ứng sự kiện `movement.placed`). |

#### 7.18. Bảng `steps` — Lõi (14 cột)

**Vai trò bảng:** Bước thực thi trung tính độc lập loại máy (`MOVE`, `PICK`, `PLACE`, `TRANSFER`, `HANDOVER`, `WAIT_SIGNAL`, `TRIGGER_IO`, `CHARGE`, `PARK`) kèm `required_capabilities[]` để Scheduler chọn thiết bị phù hợp.

> Khóa ngoại ghép `(job_id, movement_id) → execution_movements(job_id, id)` ngăn gán bước nhầm giữa hai job khác nhau.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(job_id, step_no)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `device_runtime.current_step_id` · FK → `step_dependencies.step_id` · FK → `step_dependencies.depends_on_step_id` · FK → `commands.step_id` · FK → `station_flows.send_step_id` · FK → `station_flows.recv_step_id` · FK → `resource_leases.step_id` · FK → `step_waits.step_id` · FK → `route_plans.step_id` · FK → `traffic_blockers.holder_step_id` · NOT NULL | Khóa chính UUID của bước thực thi trung tính. |
| `job_id` | `uuid` | FK ghép → `execution_movements` · UQ ghép · NOT NULL | Khóa ngoại trỏ tới lệnh thực thi cha `execution_jobs.id`. |
| `movement_id` | `uuid` | FK ghép → `execution_movements` · NOT NULL | ID chặng cha; cùng với `job_id` tạo khóa ngoại ghép `(job_id, movement_id) → execution_movements(job_id, id)`. |
| `step_no` | `int` | UQ ghép · NOT NULL | Số thứ tự duy nhất của bước trong phạm vi job. |
| `action_type` | `varchar(32)` | NOT NULL | Hành động trung tính độc lập loại máy: `MOVE`, `PICK`, `PLACE`, `TRANSFER`, `HANDOVER`, `WAIT_SIGNAL`, `TRIGGER_IO`, `CHARGE`, `PARK`. |
| `required_capabilities` | `text[]` | NOT NULL · Mặc định `{}` | Mảng capability tối thiểu thiết bị phải có để nhận thực thi bước này. |
| `assigned_device_id` | `uuid` | NULL | Khóa ngoại trỏ tới thiết bị đã được Scheduler phân bổ cho bước (`NULL` khi chưa cấp máy). |
| `from_binding_id` | `uuid` | NULL | Vị trí binding nguồn liên quan đến bước (nếu có). |
| `to_binding_id` | `uuid` | NULL | Vị trí binding đích liên quan đến bước (nếu có). |
| `params` | `jsonb` | NOT NULL · Mặc định `{}` | Tham số kỹ thuật bổ sung cho bước dạng JSON (mã trạm, chế độ nâng, độ ưu tiên lối vào...). |
| `status` | `varchar(24)` | NOT NULL · Mặc định `PENDING` | Trạng thái vòng đời bước (`PENDING`, `READY`, `ASSIGNED`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED`). |
| `retry_count` | `int` | NOT NULL · Mặc định `0` | Số lần bước đã được thử lại sau lỗi có thể phục hồi. |
| `started_at` | `timestamptz` | NULL | Thời điểm bước bắt đầu được cấp máy/chạy. |
| `finished_at` | `timestamptz` | NULL | Thời điểm bước kết thúc. |

#### 7.19. Bảng `step_dependencies` — Lõi (7 cột)

**Vai trò bảng:** Đồ thị phụ thuộc có hướng (DAG) giữa các `steps` trong cùng một job. Hỗ trợ cả phụ thuộc hoàn tất (`FINISH`: xong bước trước mới chạy) lẫn phụ thuộc sự kiện (`EVENT`: chờ tín hiệu thang máy bằng tầng, cửa an toàn mở).

> Từ chối chu trình, tự phụ thuộc hoặc phụ thuộc khác job ngay lúc lập kế hoạch.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(step_id, depends_on_step_id)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của cạnh phụ thuộc giữa hai bước. |
| `step_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới bước đang chờ (`steps.id`). |
| `depends_on_step_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới bước tiên quyết (`steps.id`) phải thỏa mãn trước. |
| `dep_type` | `varchar(16)` | NOT NULL · Mặc định `FINISH` | Loại phụ thuộc: `FINISH` (bước tiên quyết hoàn tất) hoặc `EVENT` (chờ sự kiện trung gian). |
| `event_type` | `varchar(64)` | NULL | Tên sự kiện cần chờ khi `dep_type = EVENT` (ví dụ `ELEVATOR_LEVELLED`, `DOOR_OPENED`). |
| `event_condition` | `jsonb` | NULL | Điều kiện lọc bổ sung dạng JSON mà sự kiện phải khớp mới được đánh dấu thỏa mãn. |
| `is_satisfied` | `boolean` | NOT NULL · Mặc định `false` | Cờ đánh dấu điều kiện phụ thuộc đã được đáp ứng (`true` / `false`). |

#### 7.20. Bảng `commands` — Lõi · Nâng cấp M1 (18 cột)

**Vai trò bảng:** Lệnh nguyên tử gửi từ WCS xuống `DeviceAdapter`. Tách bạch trạng thái truyền tin (`send_status`) khỏi kết quả vật lý (`execution_status`), giữ nguyên ID lệnh qua các lần gửi lại (`attempt_no`), gắn `fencing_token`, `device_seq` và cờ giải vòng chờ `is_unloop`.

> Partial Unique Index `uq_commands_device_seq`: chống trùng thứ tự lệnh `(device_id, device_seq)` khi `device_seq > 0`.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(step_id, command_no)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `command_receipts.command_id` · NOT NULL | Khóa chính UUID của lệnh nguyên tử — được giữ nguyên xuyên suốt các lần gửi lại cùng một thao tác vật lý. |
| `step_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới bước thực thi `steps.id`. |
| `device_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới thiết bị `devices.id`. |
| `idempotency_key` | `varchar(128)` | UQ · NOT NULL | Khóa chống lặp duy nhất gửi kèm xuống thiết bị/adapter hỗ trợ idempotency. |
| `device_seq` | `bigint` | NOT NULL · Mặc định `0` | Số thứ tự tăng đơn điệu theo từng thiết bị chống đảo thứ tự gói lệnh (học từ Megvii; partial unique khi `> 0`). |
| `command_no` | `int` | UQ ghép · NOT NULL | Số thứ tự lệnh trong phạm vi một `step_id` (tạo khóa duy nhất `(step_id, command_no)`). |
| `attempt_no` | `int` | NOT NULL · Mặc định `1` | Số lần gửi truyền tin của cùng một `command ID` (tăng 1, 2, 3... khi retry mạng mà không sinh lệnh mới). |
| `fencing_token` | `bigint` | NOT NULL | Mã bài chắn đơn điệu lấy từ `wcs.fencing_token_seq` khớp với `resource_leases` để thiết bị/adapter từ chối lệnh cũ bị trễ. |
| `is_unloop` | `boolean` | NOT NULL · Mặc định `false` | Cờ đánh dấu lệnh tránh đường phá vòng chờ deadlock (học từ Megvii). |
| `cmd_type` | `varchar(48)` | NOT NULL | Loại lệnh chuẩn hóa giao cho `DeviceAdapter`: `MOVE_PATH`, `PICK`, `PLACE`, `TRANSFER`, `WAIT_IO`, `CANCEL`, `STOP`. |
| `payload` | `jsonb` | NOT NULL | Nội dung tham số lệnh dạng JSON (địa chỉ đích, danh sách điểm, mã khay, cờ kiểm tra cảm biến). |
| `send_status` | `varchar(24)` | NOT NULL · Mặc định `PENDING` | Trạng thái kênh truyền tin: `PENDING`, `DISPATCHING` (ghi trước khi gọi adapter), `SENT`, `ACKED`, `SEND_FAILED`. |
| `execution_status` | `varchar(24)` | NOT NULL · Mặc định `PENDING` | Kết quả thực thi vật lý độc lập với truyền tin: `PENDING`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED`, `UNKNOWN`. |
| `ack_payload` | `jsonb` | NULL | Dữ liệu phản hồi xác nhận tiếp nhận (`ACK`) từ thiết bị/adapter. |
| `result_payload` | `jsonb` | NULL | Dữ liệu kết quả hoàn tất / lỗi cuối cùng từ thiết bị/adapter. |
| `sent_at` | `timestamptz` | NULL | Thời điểm lệnh được gửi đi qua adapter. |
| `completed_at` | `timestamptz` | NULL | Thời điểm ghi nhận kết quả vật lý cuối cùng. |
| `timeout_at` | `timestamptz` | NULL | Mốc quá hạn phản hồi để kích hoạt truy vấn kiểm tra (`QueryState`) hoặc chuyển đối soát. |

#### 7.21. Bảng `job_transitions` — M1 · Bổ sung (+) (8 cột)

**Vai trò bảng:** Nhật ký kiểm toán (audit log) bất biến ghi lại mọi lần chuyển trạng thái của `execution_jobs` trong cùng transaction với bảng job. Giúp truy vết đầy đủ ai / lý do gì đã chuyển trạng thái job.

> `revision` tăng liên tục theo từng `job_id`, độc lập với `sequence` của `wcs_outbox`.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(job_id, revision)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của bản ghi lịch sử chuyển trạng thái. |
| `job_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới lệnh thực thi cha `execution_jobs.id`. |
| `revision` | `bigint` | UQ ghép · NOT NULL | Số thứ tự chuyển trạng thái tăng liên tục trong từng `job_id` (1, 2, 3...), độc lập với `wcs_outbox.sequence`. |
| `from_state` | `varchar(40)` | NULL | Trạng thái trước khi chuyển (`NULL` ở bản ghi khởi tạo đầu tiên). |
| `to_state` | `varchar(40)` | NOT NULL | Trạng thái mới của job sau giao dịch. |
| `reason_code` | `varchar(64)` | NOT NULL | Mã lý do chuẩn hóa giải thích nguyên nhân chuyển trạng thái (ví dụ `ACCEPTED`, `RECOVERY_START`, `RECONCILED`). |
| `actor_ref` | `varchar(128)` | NOT NULL | Định danh chủ thể gây chuyển trạng thái (mã dịch vụ WCS, mã thiết bị hoặc `sub` người vận hành từ JWT). |
| `recorded_at` | `timestamptz` | NOT NULL | Thời điểm ghi nhận chuyển trạng thái trong giao dịch PostgreSQL. |

#### 7.22. Bảng `step_waits` — M1 · Bổ sung (+) (6 cột)

**Vai trò bảng:** Ghi nhận lý do một bước sẵn sàng nhưng chưa được cấp máy (`DEVICE_BUSY`, `RESOURCE_LEASED`, `NO_ADAPTER`, `AREA_BLOCKED`...) cùng thời điểm bắt đầu chờ `since`. Phục vụ chẩn đoán tắc nghẽn và đo chỉ số `p95` chờ cấp máy.

> Partial Unique Index `one_open_wait_per_step`: mỗi bước chỉ có tối đa 1 lý do chờ đang mở; quét lặp cùng lý do không đặt lại `since`.


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của đợt chờ cấp máy/tài nguyên. |
| `step_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới bước thực thi `steps.id`. |
| `reason_code` | `varchar(64)` | NOT NULL | Mã lý do chờ chuẩn hóa (`DEVICE_BUSY`, `RESOURCE_LEASED`, `NO_ADAPTER`, `CAPABILITY_MISSING`, `AREA_BLOCKED`). |
| `resource_key` | `varchar(128)` | NULL | Mã tài nguyên cụ thể đang gây chặn (mã cổng, mã thiết bị, mã vùng...) nếu xác định được. |
| `since` | `timestamptz` | NOT NULL | Thời điểm bắt đầu đợt chờ; giữ nguyên không đặt lại khi Scheduler quét lại cùng một nguyên nhân. |
| `cleared_at` | `timestamptz` | NULL | Thời điểm đợt chờ kết thúc (`NULL` khi bước vẫn đang chờ lý do này). |

#### 7.23. Bảng `command_receipts` — M1 · Bổ sung (+) (7 cột)

**Vai trò bảng:** Kho bằng chứng phản hồi từ thiết bị/adapter (`ACK`, `PROGRESS`, `DONE`, `FAILED`, `QUERY_SNAPSHOT`). Là chốt chặn chống xử lý trùng khi 2 phản hồi hoàn tất đến đồng thời và tách bạch `ACK` tiếp nhận khỏi kết quả vật lý cuối.

> Khóa duy nhất `(command_id, receipt_key)` đảm bảo mỗi bằng chứng phản hồi chỉ được ghi nhận đúng 1 lần.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(command_id, receipt_key)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `handover_events.receipt_id` · NOT NULL | Khóa chính UUID của bằng chứng phản hồi lệnh. |
| `command_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới `commands.id` mà bằng chứng này thuộc về. |
| `receipt_key` | `varchar(160)` | UQ ghép · NOT NULL | Khóa chống lặp duy nhất cho từng bản tin phản hồi từ adapter (kết hợp `command_id` thành `UNIQUE`). |
| `event_type` | `varchar(48)` | NOT NULL | Loại bằng chứng nhận được (`ACK`, `PROGRESS`, `CMD_COMPLETED`, `CMD_FAILED`, `QUERY_SNAPSHOT`). |
| `evidence` | `jsonb` | NOT NULL | Bản chụp nguyên vẹn dữ liệu chứng minh từ thiết bị/cảm biến dạng JSON (vị trí, tải, mã lỗi, trạng thái). |
| `observed_at` | `timestamptz` | NULL | Thời điểm thiết bị/adapter ghi nhận sự kiện (nếu phần cứng có đồng hồ). |
| `recorded_at` | `timestamptz` | NOT NULL | Thời điểm WCS lưu bền vững bằng chứng vào PostgreSQL. |

### 7.4. Miền 4 — Giao thông, Khóa Tài nguyên & Bàn giao (5 bảng)


#### 7.24. Bảng `station_flows` — Lõi · Vá M1 (13 cột)

**Vai trò bảng:** Điều phối bắt tay hai chiều giữa bước gửi (`send_step_id`) và bước nhận (`recv_step_id`) tại một trạm trung chuyển (học từ `tes.t_station_flow` của Megvii). Theo dõi trạng thái độc lập hai phía trước khi xác nhận bàn giao xong.

> Khóa duy nhất `(send_step_id, recv_step_id)` chống tạo trùng phiên bàn giao cho cùng một cặp bước.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(send_step_id, recv_step_id)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `handover_events.flow_id` · NOT NULL | Khóa chính UUID của phiên bàn giao hai phía tại trạm. |
| `job_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới lệnh thực thi cha `execution_jobs.id`. |
| `station_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới trạm `stations.id`. |
| `send_step_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới bước của thiết bị gửi hàng vào trạm (`steps.id`). |
| `recv_step_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới bước của thiết bị nhận hàng tại trạm (`steps.id`). |
| `load_unit_code` | `varchar(255)` | NOT NULL | Mã kiện hàng/khay được bàn giao qua trạm để đối chiếu khớp giữa hai phía. |
| `carry_mode` | `varchar(24)` | NOT NULL · Mặc định `CARRY_LOAD` | Chế độ bàn giao (`CARRY_LOAD` bàn giao kiện hoặc `CARRY_DEVICE` chở xe qua thang). |
| `send_status` | `varchar(24)` | NOT NULL · Mặc định `PENDING` | Trạng thái riêng của phía gửi (`PENDING`, `ARRIVED`, `FINISHED`, `FAILED`). |
| `recv_status` | `varchar(24)` | NOT NULL · Mặc định `PENDING` | Trạng thái riêng của phía nhận (`PENDING`, `ARRIVED`, `FINISHED`, `FAILED`). |
| `send_finished_at` | `timestamptz` | NULL | Thời điểm phía gửi hoàn tất đặt hàng tại trạm. |
| `recv_finished_at` | `timestamptz` | NULL | Thời điểm phía nhận hoàn tất lấy hàng khỏi trạm. |
| `state` | `varchar(24)` | NOT NULL · Mặc định `INIT` | Trạng thái tổng hợp phiên bàn giao (`INIT`, `WAITING_PEER`, `IN_PROGRESS`, `HANDOVER_DONE`, `BLOCKED`). |
| `updated_at` | `timestamptz` | NOT NULL | Thời điểm cập nhật bản ghi gần nhất (UTC `timestamptz`). |

#### 7.25. Bảng `resource_leases` — Lõi (9 cột)

**Vai trò bảng:** Cơ chế khóa độc quyền tài nguyên vật lý ở tầng PostgreSQL (`DEVICE`, `LOCATION`, `NODE`, `EDGE`, `STATION`, `ZONE`) kèm `fencing_token` tăng đơn điệu từ `wcs.fencing_token_seq` để chặn lệnh cũ (stale command).

> Nguyên tắc an toàn: hết `expires_at` (TTL) **không** đồng nghĩa thiết bị rảnh; chỉ nhả lease khi chủ sở hữu hoàn tất hoặc đã đối soát rõ.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(site_id, resource_type, resource_key)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của bản ghi giữ quyền tài nguyên. |
| `site_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới `sites.id` phân vùng dữ liệu theo từng kho. |
| `resource_type` | `varchar(24)` | UQ ghép · NOT NULL | Loại tài nguyên bị khóa: `DEVICE`, `LOCATION`, `NODE`, `EDGE`, `STATION`, `ZONE`. |
| `resource_key` | `varchar(128)` | UQ ghép · NOT NULL | Mã định danh vật lý bất biến xuyên `map_version` (ví dụ `physical_slot_ref`, `device.sn`, `station.code`) tạo khóa duy nhất `(site_id, resource_type, resource_key)`. |
| `holder_device_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới thiết bị đang nắm quyền giữ tài nguyên. |
| `step_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới bước thực thi đang giữ quyền tài nguyên. |
| `fencing_token` | `bigint` | NOT NULL | Mã bài chắn đơn điệu lấy từ `wcs.fencing_token_seq`, tăng mỗi lần chuyển giao quyền sở hữu hợp lệ. |
| `expires_at` | `timestamptz` | NOT NULL | Mốc gia hạn/kiểm tra lại lease; hết hạn kích hoạt kiểm tra thiết bị chứ **không** tự xóa lease khi chưa rõ trạng thái vật lý. |
| `created_at` | `timestamptz` | NOT NULL | Thời điểm tạo bản ghi (UTC `timestamptz`). |

#### 7.26. Bảng `handover_events` — M1 · Bổ sung (+) (7 cột)

**Vai trò bảng:** Ghi nhận chi tiết 4 mốc bằng chứng bàn giao cho mỗi `station_flows`: phía `SEND` (`ARRIVED`, `FINISHED`) và phía `RECEIVE` (`ARRIVED`, `FINISHED`), liên kết về `command_receipts`. Thiếu bằng chứng một phía thì giữ trạm, không nhả cổng sớm.

> Khóa duy nhất `(flow_id, side, milestone)` và ràng buộc `CHECK` cho `side` / `milestone`.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(flow_id, side, milestone)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của sự kiện mốc bàn giao. |
| `flow_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới phiên bàn giao `station_flows.id`. |
| `side` | `varchar(12)` | UQ ghép · NOT NULL | Phía phát sinh bằng chứng: `SEND` (bên giao) hoặc `RECEIVE` (bên nhận). |
| `milestone` | `varchar(16)` | UQ ghép · NOT NULL | Mốc bàn giao đạt được: `ARRIVED` (đã tới trạm) hoặc `FINISHED` (đã hoàn tất giao/nhận). |
| `receipt_id` | `uuid` | NULL | Khóa ngoại tùy chọn liên kết tới bằng chứng lệnh gốc trong `command_receipts.id`. |
| `evidence` | `jsonb` | NOT NULL | Bằng chứng cảm biến / xác nhận thiết bị tại thời điểm mốc bàn giao (JSON). |
| `observed_at` | `timestamptz` | NOT NULL | Thời điểm ghi nhận mốc bàn giao dùng tính chỉ số `p95` chờ bàn giao. |

#### 7.27. Bảng `route_plans` — Sau M1 · Shuttle (+) (8 cột)

**Vai trò bảng:** Lưu tuyến đường dự kiến có phiên bản (`revision`, danh sách node/edge trong `path JSONB`) theo thiết bị và `map_version_id` cho kho nhiều xe Shuttle/AMR. Tuyến chỉ thể hiện ý định di chuyển; quyền chiếm đoạn đường luôn do `resource_leases` cấp.

> Partial Unique Index `one_active_route_plan_per_step`: mỗi bước chỉ có tối đa 1 tuyến đang hiệu lực (`retired_at IS NULL`).

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(step_id, revision)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `traffic_blockers.waiting_plan_id` · NOT NULL | Khóa chính UUID của phương án tuyến đường dự kiến. |
| `step_id` | `uuid` | UQ ghép · NOT NULL | Khóa ngoại trỏ tới bước thực thi `steps.id`. |
| `device_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới thiết bị `devices.id`. |
| `map_version_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới phiên bản bản đồ `map_versions.id`. |
| `revision` | `int` | UQ ghép · NOT NULL | Số phiên bản quy hoạch lại tuyến của cùng một `step_id` (1, 2, 3... khi tính lại đường tránh tắc). |
| `path` | `jsonb` | NOT NULL | Chuỗi tọa độ / danh sách `nodes`, `edges`, `topology_links` dự kiến đi qua (JSON). |
| `planned_at` | `timestamptz` | NOT NULL | Thời điểm thuật toán lập tuyến sinh ra phương án này. |
| `retired_at` | `timestamptz` | NULL | Thời điểm phương án tuyến hết hiệu lực do hoàn tất hoặc bị thay thế bởi revision mới (`NULL` = đang hiệu lực). |

#### 7.28. Bảng `traffic_blockers` — Sau M1 · Shuttle (+) (8 cột)

**Vai trò bảng:** Ghi đồ thị chờ giữa tuyến đang chờ (`waiting_plan_id`) và bước đang giữ tài nguyên (`holder_step_id`) kèm `holder_token`. Dùng để phát hiện vòng chờ deadlock (`A → B → C → A`) và kiểm tra lại token trước khi phát lệnh tránh đường `is_unloop`.

> Partial Unique Index `one_open_blocker_per_plan_resource`: không ghi trùng quan hệ chờ đang mở cho cùng tuyến và tài nguyên.


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của quan hệ chờ/chặn giao thông. |
| `waiting_plan_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới tuyến đường `route_plans.id` đang bị chặn không thể xin lease. |
| `holder_step_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới bước `steps.id` hiện đang giữ tài nguyên gây chặn. |
| `resource_type` | `varchar(24)` | NOT NULL | Loại tài nguyên đang bị tranh chấp (`NODE`, `EDGE`, `STATION`, `ZONE`). |
| `resource_key` | `varchar(128)` | NOT NULL | Mã tài nguyên cụ thể đang bị tranh chấp. |
| `holder_token` | `bigint` | NOT NULL | Bản chụp `fencing_token` của chủ sở hữu lúc phát hiện chặn; bắt buộc kiểm tra lại trước khi kích hoạt lệnh phá deadlock `is_unloop`. |
| `since` | `timestamptz` | NOT NULL | Thời điểm bắt đầu bị chặn. |
| `cleared_at` | `timestamptz` | NULL | Thời điểm hết bị chặn (`NULL` khi vẫn đang chờ). |

### 7.5. Miền 5 — Tích hợp Kafka & REST Bền vững (3 bảng)


#### 7.29. Bảng `wcs_inbox` — Lõi · Nâng cấp Đợt 2 (14 cột)

**Vai trò bảng:** Hộp thư đến idempotent dùng chung cho cả **REST (M1)** lẫn **Kafka**. Chặn xử lý trùng theo `event_id`, phát hiện xung đột nội dung qua `payload_hash`, kiểm soát thứ tự `aggregate_version` và chia tải worker qua `lease_owner`.

> Trùng `event_id` + giống `payload_hash` → bỏ qua; trùng `event_id` + khác `payload_hash` → đẩy `wcs_dlq`.


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · FK → `wcs_dlq.inbox_id` · NOT NULL | Khóa chính UUID của bản tin đầu vào. |
| `event_id` | `varchar(128)` | UQ · NOT NULL | ID duy nhất toàn hệ của bản tin đến (chống xử lý lặp cho cả REST và Kafka). |
| `event_type` | `varchar(64)` | NOT NULL | Loại lệnh/sự kiện đầu vào (`execution.requested`, `execution.cancel_requested`, `locations.sync`...). |
| `contract_version` | `smallint` | NOT NULL · Mặc định `1` | Phiên bản hợp đồng của bản tin đầu vào. |
| `aggregate_id` | `varchar(128)` | NOT NULL | Khóa đối tượng đích (thường là `external_execution_id` hoặc `site_code`). |
| `aggregate_version` | `bigint` | NOT NULL | Số thứ tự `command_version` của bản tin trên cùng `aggregate_id` để phát hiện bản tin cũ đến trễ. |
| `payload_hash` | `varchar(64)` | NOT NULL | Mã băm SHA-256 của nội dung gốc; cùng `event_id` nhưng khác `payload_hash` bị chặn và chuyển sang `wcs_dlq`. |
| `payload` | `jsonb` | NOT NULL | Toàn bộ envelope JSON gốc nhận được từ hệ thống ngoài. |
| `status` | `varchar(24)` | NOT NULL · Mặc định `RECEIVED` | Trạng thái xử lý hộp thư đến (`RECEIVED`, `PROCESSING`, `PROCESSED`, `FAILED`, `DLQ`). |
| `retry_count` | `int` | NOT NULL · Mặc định `0` | Số lần worker đã thử xử lý lại bản tin khi gặp lỗi tạm thời. |
| `next_attempt_at` | `timestamptz` | NOT NULL | Thời điểm sớm nhất cho phép worker thử xử lý lại (exponential backoff). |
| `lease_owner` | `varchar(64)` | NULL | Định danh instance worker đang giữ quyền xử lý bản tin này. |
| `lease_expires_at` | `timestamptz` | NULL | Thời điểm hết hạn thuê xử lý để worker khác tiếp quản nếu instance cũ sập. |
| `received_at` | `timestamptz` | NOT NULL | Thời điểm WCS tiếp nhận và lưu bản tin vào PostgreSQL. |

#### 7.30. Bảng `wcs_outbox` — Lõi · Nâng cấp Đợt 2 (15 cột)

**Vai trò bảng:** Transactional Outbox ghi chung transaction với thay đổi trạng thái thực thi để đảm bảo không bao giờ mất sự kiện phản hồi về WMS. Giữ thứ tự tăng liên tục `sequence` theo `execution_id` và lưu đến `retention_until` cho API đọc bù.

> Khóa duy nhất `(execution_id, sequence)` bảo đảm dòng sự kiện của mỗi lần chạy luôn tuần tự, không khe hở.

**Khóa / Chỉ mục bảng:** UNIQUE ghép `(execution_id, sequence)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của sự kiện đầu ra. |
| `event_id` | `varchar(128)` | UQ · NOT NULL | ID duy nhất toàn hệ của sự kiện phản hồi phát về WMS. |
| `event_type` | `varchar(64)` | NOT NULL | Loại sự kiện chuẩn Contract v1 (`execution.accepted`, `movement.picked`, `movement.placed`, `execution.completed`...). |
| `execution_id` | `varchar(128)` | UQ ghép · NOT NULL | Mã `external_execution_id` của job phát sinh sự kiện. |
| `sequence` | `bigint` | UQ ghép · NOT NULL | Số thứ tự tăng liên tục (1, 2, 3...) theo từng `execution_id` để WMS phát hiện thiếu hoặc lặp sự kiện. |
| `partition_key` | `varchar(128)` | NOT NULL | Khóa phân vùng Kafka (đặt bằng `execution_id`) bảo đảm thứ tự giao nhận. |
| `payload` | `jsonb` | NOT NULL | Toàn bộ envelope sự kiện JSON sẵn sàng phát ra Kafka hoặc trả qua REST API đọc bù. |
| `status` | `varchar(24)` | NOT NULL · Mặc định `PENDING` | Trạng thái phát tin (`PENDING`, `PUBLISHING`, `PUBLISHED`, `FAILED`). |
| `retry_count` | `int` | NOT NULL · Mặc định `0` | Số lần publisher thử phát lại khi Kafka tạm gián đoạn. |
| `next_attempt_at` | `timestamptz` | NOT NULL | Mốc thời gian thử phát lại kế tiếp. |
| `lease_owner` | `varchar(64)` | NULL | Định danh publisher worker đang giữ quyền phát bản tin. |
| `lease_expires_at` | `timestamptz` | NULL | Thời điểm hết hạn thuê phát tin của worker. |
| `created_at` | `timestamptz` | NOT NULL | Thời điểm tạo bản ghi (UTC `timestamptz`). |
| `published_at` | `timestamptz` | NULL | Thời điểm phát thành công sự kiện ra Kafka broker. |
| `retention_until` | `timestamptz` | NOT NULL | Hạn lưu giữ sự kiện phục vụ API đọc bù (`?after_sequence=N`); quá hạn này API trả HTTP `410 Gone`. |

#### 7.31. Bảng `wcs_dlq` — Lõi · Nâng cấp Đợt 2 (9 cột)

**Vai trò bảng:** Hàng đợi cách ly các bản tin lỗi vĩnh viễn từ `wcs_inbox` (hỏng JSON, trùng `event_id` nhưng khác `payload_hash`, sai schema) để không làm tắc consumer. Ghi đầy đủ hướng xử lý và người duyệt khi vận hành can thiệp.

> Quan hệ 1–1 với `wcs_inbox` qua `inbox_id UNIQUE`.


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của bản ghi lỗi cách ly. |
| `inbox_id` | `uuid` | UQ · NOT NULL | Khóa ngoại duy nhất 1–1 trỏ tới bản tin gốc bị lỗi trong `wcs_inbox.id`. |
| `error_message` | `text` | NOT NULL | Mô tả chi tiết lý do đẩy vào DLQ (xung đột hash, sai cấu trúc JSON, vi phạm hợp đồng). |
| `status` | `varchar(24)` | NOT NULL · Mặc định `OPEN` | Trạng thái xử lý bản ghi lỗi (`OPEN`, `REPLAYING`, `RESOLVED`, `IGNORED`). |
| `resolution_action` | `varchar(32)` | NULL | Hướng xử lý do vận hành chọn: `REPLAYED` (chạy lại), `SNAPSHOT_RECONCILED` (đối soát ảnh chụp), `MANUAL_IGNORE` (bỏ qua có chủ đích). |
| `resolution_note` | `text` | NULL | Ghi chú giải trình của kỹ sư vận hành khi đóng bản ghi DLQ. |
| `resolved_by` | `varchar(128)` | NULL | Định danh người duyệt đóng bản ghi lỗi (`sub` từ JWT). |
| `failed_at` | `timestamptz` | NOT NULL | Thời điểm bản tin bị cách ly vào DLQ. |
| `resolved_at` | `timestamptz` | NULL | Thời điểm bản ghi lỗi được xử lý xong. |

### 7.6. Miền 6 — Telemetry, Sự cố, Đối soát & Mô phỏng (4 bảng)


#### 7.32. Bảng `device_events` — Lõi · Nâng cấp Đợt 2 (10 cột)

**Vai trò bảng:** Nhật ký chuỗi thời gian lưu toàn bộ tín hiệu/sự kiện quan sát từ thiết bị (vị trí, nhịp tim, báo lỗi, đổi trạng thái). Thiết kế khóa chính ghép `(occurred_at, event_id)` tương thích trực tiếp với TimescaleDB Hypertable.

> M1 chạy như bảng PostgreSQL thường; khi mở rộng kho nhiều xe mới kích hoạt phân vùng TimescaleDB.

**Khóa / Chỉ mục bảng:** PK ghép `(occurred_at, event_id)`


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `event_id` | `uuid` | PK · NOT NULL | UUID phân biệt nhiều sự kiện xảy ra tại cùng một mốc mili-giây; hợp với `occurred_at` thành khóa chính ghép. |
| `occurred_at` | `timestamptz` | PK · NOT NULL | Thời điểm xảy ra sự kiện; là cột phân vùng thời gian của khóa chính ghép (tương thích TimescaleDB Hypertable). |
| `device_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới thiết bị `devices.id`. |
| `event_type` | `varchar(48)` | NOT NULL | Loại tín hiệu quan sát (`HEARTBEAT`, `POSITION`, `CMD_ACK`, `CMD_DONE`, `FAULT`, `SENSOR_IO`). |
| `sub_map_id` | `uuid` | NULL | ID bản đồ con tại thời điểm ghi nhận sự kiện (nếu có). |
| `node_code` | `varchar(64)` | NULL | Mã node gần nhất tại thời điểm ghi nhận sự kiện. |
| `x` | `int` | NULL | Tọa độ X quan sát được tại thời điểm sự kiện (mm). |
| `y` | `int` | NULL | Tọa độ Y quan sát được tại thời điểm sự kiện (mm). |
| `z` | `int` | NULL | Cao độ Z quan sát được tại thời điểm sự kiện (mm). |
| `payload` | `jsonb` | NULL | Dữ liệu chi tiết bổ sung dạng JSON của sự kiện quan sát. |

#### 7.33. Bảng `abnormals` — Đợt 2 (thay `alarms`) (14 cột)

**Vai trò bảng:** Quản lý sự cố thiết bị và hệ thống nâng cấp từ `tes.abnormal` của Megvii: phân loại `DEVICE`/`SYSTEM`, gom số lần lặp `count` chống spam cảnh báo, tách rõ xác nhận đã đọc (`ACKED`) khỏi giải quyết thực sự (`RESOLVED` kèm `solve_type`).

> Partial Unique Index `one_open_abnormal_dedup`: gom các lỗi đang mở có cùng `(site_id, device_id, code)` bằng cách tăng `count`.


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của sự cố / cảnh báo. |
| `site_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới `sites.id` phân vùng dữ liệu theo từng kho. |
| `device_id` | `uuid` | NULL | Khóa ngoại trỏ tới thiết bị `devices.id`. |
| `job_id` | `uuid` | NULL | Khóa ngoại trỏ tới lệnh thực thi cha `execution_jobs.id`. |
| `abnormal_type` | `varchar(16)` | NOT NULL | Phân loại nguồn sự cố: `DEVICE` (lỗi phần cứng/thiết bị) hoặc `SYSTEM` (lỗi cấu hình, thiếu adapter, DLQ, timeout hệ thống). |
| `severity` | `varchar(16)` | NOT NULL | Mức độ nghiêm trọng: `INFO`, `WARN`, `ERROR`, `CRITICAL`. |
| `code` | `varchar(64)` | NOT NULL | Mã lỗi chuẩn hóa (dùng gom lặp sự cố đang mở cùng với `site_id` và `device_id`). |
| `message` | `text` | NOT NULL | Nội dung mô tả sự cố hiển thị cho người vận hành. |
| `count` | `int` | NOT NULL · Mặc định `1` | Bộ đếm số lần lỗi lặp lại trên cùng một đợt sự cố mở (học từ Megvii nhằm chống spam cảnh báo). |
| `status` | `varchar(16)` | NOT NULL · Mặc định `OPEN` | Trạng thái xử lý cảnh báo: `OPEN` (mới mở), `ACKED` (đã xem — chưa tự giải phóng máy), `RESOLVED` (đã giải quyết xong). |
| `solve_type` | `varchar(24)` | NULL | Cách thức sự cố được giải quyết: `MANUAL` (xử lý tay), `HEARTBEAT_RECOVERED` (tự hồi kết nối), `OFFLINE`, `RETRY_OK`. |
| `operator` | `varchar(128)` | NULL | Định danh người vận hành xác nhận hoặc xử lý sự cố. |
| `created_at` | `timestamptz` | NOT NULL | Thời điểm tạo bản ghi (UTC `timestamptz`). |
| `resolved_at` | `timestamptz` | NULL | Thời điểm sự cố được đánh dấu `RESOLVED`. |

#### 7.34. Bảng `reconciliation_cases` — M1 · Bổ sung (+) (8 cột)

**Vai trò bảng:** Hồ sơ đối soát bắt buộc mở ra khi hệ thống không đủ bằng chứng xác định trạng thái vật lý (mất kết nối sau khi lấy khay, phản hồi mâu thuẫn, lỗi `online_ill_type`). Lưu bằng chứng chụp lại, người xác nhận và kết luận trước khi cho job phục hồi.

> Partial Unique Index `one_open_reconciliation_per_job`: mỗi job chỉ có tối đa 1 hồ sơ đối soát đang mở tại một thời điểm.


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của hồ sơ đối soát. |
| `job_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới lệnh thực thi cha `execution_jobs.id`. |
| `reason_code` | `varchar(64)` | NOT NULL | Mã nguyên nhân buộc phải đối soát (ví dụ `MISSING_DONE_EVIDENCE`, `LOAD_HOLDER_CONFLICT`, `DEVICE_UNREACHABLE_AFTER_RESTART`). |
| `evidence` | `jsonb` | NOT NULL | Bằng chứng kỹ thuật thu thập lúc mở hồ sơ dạng JSON (command cuối, snapshot thiết bị, lease đang giữ, vị trí khay). |
| `opened_at` | `timestamptz` | NOT NULL | Thời điểm mở hồ sơ đối soát (và khóa tài nguyên liên quan). |
| `resolved_at` | `timestamptz` | NULL | Thời điểm đóng hồ sơ đối soát (`NULL` = đang mở; mỗi job chỉ mở tối đa 1 hồ sơ). |
| `resolved_by` | `varchar(128)` | NULL | Định danh người chịu trách nhiệm xác minh hiện trường và phê duyệt phục hồi. |
| `resolution` | `text` | NULL | Ghi nhận kết luận đối soát và vị trí vật lý xác nhận cuối cùng của các kiện hàng. |

#### 7.35. Bảng `simulation_runs` — SIM · Cô lập (+) (8 cột)

**Vai trò bảng:** Lưu vết từng phiên chạy mô phỏng (bản đồ, `seed` ngẫu nhiên cố định, phiên bản thuật toán `planner_version`, cấu hình kịch bản và bộ chỉ số `metrics` đo được) để so sánh công bằng các thuật toán điều phối. Chỉ sử dụng trong môi trường `SIMULATION`.

> Tách biệt hoàn toàn khỏi dữ liệu vận hành `PRODUCTION`.


| Tên cột | Kiểu dữ liệu | Ràng buộc / Mặc định | Chức năng & Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | PK · NOT NULL | Khóa chính UUID của phiên chạy mô phỏng. |
| `map_version_id` | `uuid` | NOT NULL | Khóa ngoại trỏ tới phiên bản bản đồ `map_versions.id`. |
| `seed` | `bigint` | NOT NULL | Hạt giống ngẫu nhiên cố định giúp tái lập chính xác cùng một kịch bản giữa các lần so sánh thuật toán. |
| `planner_version` | `varchar(64)` | NOT NULL | Tên và phiên bản thuật toán lập lịch/phân xe được đem ra thử nghiệm. |
| `scenario` | `jsonb` | NOT NULL | Cấu hình đầu vào của bài thử dạng JSON (số xe, tồn ban đầu, tỷ lệ khay chắn 0%/25%/50%, phân bố đơn). |
| `started_at` | `timestamptz` | NOT NULL | Thời điểm bắt đầu chạy phiên mô phỏng. |
| `ended_at` | `timestamptz` | NULL | Thời điểm kết thúc phiên mô phỏng. |
| `metrics` | `jsonb` | NULL | Kết quả đo lường dạng JSON (`p95` chờ cấp máy, `p95` chờ bàn giao, tỷ lệ chạy rỗng, số lần đảo khay, khay/giờ, số ca đối soát). |

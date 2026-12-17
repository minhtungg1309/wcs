# 02. Thiết Kế Cơ Sở Dữ Liệu — `warehouse_wcs`

[Áp dụng vào kho thép M1](09_STEEL_PLATE_M1.md) · Phân biệt floor_no của mặt bằng với level trong địa chỉ máy tháp.

> **Phạm vi:** Tài liệu này đặc tả **thiết kế đích (35 bảng · 77 quan hệ FK · 405 cột)** và đối chiếu trực tiếp với **schema hiện hành trong [db/migrations](../db/migrations) (25 bảng · 62 quan hệ FK · 303 cột)**. Thay đổi tài liệu không tự động tạo bảng hoặc cột trong PostgreSQL.  
> **Sơ đồ ERD tương tác (2 chế độ xem + kéo thả):** [02_DATABASE_ERD.html](02_DATABASE_ERD.html) (`?schema=target` · `?schema=current`)  
> **Đặc tả DBML đích:** [02_DATABASE_ERD.dbml](02_DATABASE_ERD.dbml)  
> **Kiến trúc nội bộ WCS:** [01_SYSTEM_ARCHITECTURE.html](01_SYSTEM_ARCHITECTURE.html) · [01_SYSTEM_ARCHITECTURE.md](01_SYSTEM_ARCHITECTURE.md)

---

## WCS dựng map trước, ghép WMS sau

| Giai đoạn | Dữ liệu cần có |
|---|---|
| Dựng và chạy SIM | Site nội bộ, bản đồ, thiết bị giả lập và mã ô WCS. Hai trường ghép WMS có thể để trống. Bộ mô phỏng tra ô theo mã nội bộ trong phiên bản bản đồ. |
| Ghép kho thép | Nhập danh mục WMS, ghép từng ô với ID hiện hữu và kiểm tra mơ hồ theo kho, tháp, bên, mức và độ sâu. Cổng và đệm cần ghép nếu xuất hiện trong kế hoạch WMS. |
| Nhận lệnh WMS | Chỉ nhận vị trí đã ghép, đang bật và thuộc phiên bản được dùng. Tra theo ID nguồn và đích. Từ chối thiếu binding trước khi phát lệnh. |

`sub_maps.floor_no` biểu diễn tầng nhà. Với M1, các lớp chỉnh sửa mức kệ dùng `device_address.level` của các ô trong cùng vùng tháp. Mã ô nội bộ duy nhất theo phiên bản. Layout hiển thị có thể lấy từ `sub_maps.attributes`, tách khỏi địa chỉ gửi xuống thiết bị.

Thiết kế đích giữ khóa ngoại ghép theo site và thêm `CHECK ((catalog_id IS NULL) = (external_location_id IS NULL))`. PostgreSQL cho phép nhiều ô chưa ghép có ID ngoài NULL. Mỗi ID ngoài đã ghép chỉ xuất hiện một lần trong phiên bản. Khi thay đổi ánh xạ có ảnh hưởng vận hành, tạo phiên bản mới và kiểm tra trước khi phát hành. Job đang chạy giữ các binding theo phiên bản đã nhận.

## 1. Đối Chiếu Hai Chế Độ Schema (Migration 25 Bảng ↔ Thiết Kế Đích 35 Bảng)

| Tiêu chí | Hiện trạng Migration (`000001` + `000002`) | Thiết kế đích (`02_DATABASE_ERD.dbml`) |
| :--- | :--- | :--- |
| **Quy mô** | **25 bảng · 62 FK · 303 cột** | **35 bảng · 77 FK · 405 cột** |
| **Gốc site / kho** | `warehouses` (`warehouse_id`, `warehouse_code`) | `sites` (`site_id`, `site_code`, `external_site_id` nullable khi chạy WCS độc lập, thêm `environment` cô lập `SIMULATION \| PRODUCTION`) |
| **Quyền điều phối vùng** | `operational_areas` chưa có cột phân quyền | Thêm `dispatch_owner (WCS \| VENDOR)` và `workflow_strategy` — mỗi vùng chỉ có 1 bên cấp quyền di chuyển |
| **Tách 3 lớp vị trí** | Gộp vào `location_bindings` (`access_index`, `wms_enabled`) | **`location_bindings`** lưu ô vật lý WCS (`location_code` + `location_type`, `catalog_id` & `external_location_id` nullable tới khi ghép WMS), **`binding_access_points`** lưu lối vào, **`location_catalog`** bổ sung khi ghép WMS |
| **Thiết bị & kết nối** | `devices` có `transport`, `driver`, `mode` | Thêm `control_mode (DIRECT \| FLEET_MANAGER)` và `connect_type (SERVER \| CLIENT)` |
| **Mâu thuẫn runtime** | `device_runtime` lưu vị trí + `op_state` + `has_load` | Bổ sung `online_ill_type` (4 lỗi mâu thuẫn khi online lại), `manual_lock`, `rescue_mode` |
| **Thực thi & chống trùng** | 5 bảng lõi (`execution_jobs` có `request_hash`, `job_type`, `mode`) | Nâng cấp `execution_jobs` (`contract_version`, `environment`, `operation_type`, **`external_payload`** mờ, **`resume_state`** phục hồi) + `commands` (`device_seq`, `is_unloop`) + **3 bảng bằng chứng M1** (`job_transitions`, `step_waits`, `command_receipts`). Cả REST và Kafka đều đi qua `wcs_inbox.payload_hash` |
| **Giao thông & bàn giao** | 2 bảng (`station_flows`, `resource_leases`) | Thêm **1 bảng M1** (`handover_events`) + **2 bảng Shuttle sau M1** (`route_plans`, `traffic_blockers`) |
| **Inbox / Outbox / DLQ** | 3 bảng cơ bản | Bổ sung `contract_version`, `lease_owner`, `lease_expires_at`, `next_attempt_at`, `retention_until` và truy vết duyệt DLQ (`resolution_action`, `resolution_note`, `resolved_by`) |
| **Sự cố, đối soát & mô phỏng** | `device_events` (chưa có PK) + `alarms` | `device_events` PK ghép `(occurred_at, event_id)`; nâng `alarms` → **`abnormals`** (`abnormal_type`, `count`, `solve_type`, `operator`); thêm **`reconciliation_cases`** (M1) và **`simulation_runs`** (SIM cô lập) |

---

## 2. Danh Mục 35 Bảng Đích Theo 6 Miền

Ký hiệu **`+`** đánh dấu 8 bảng đề xuất bổ sung so với khung 27 bảng nền (hiển thị đồng bộ với nhãn `+` trong [02_DATABASE_ERD.html?schema=target](02_DATABASE_ERD.html?schema=target)).

| Miền nghiệp vụ | Số bảng (Đích / Migration) | Danh sách bảng đích |
| :--- | :---: | :--- |
| **1. Bản đồ, Catalog & Binding** | **12** / 10 | `sites`, `operational_areas`, `map_versions`, `sub_maps`, `nodes`, `edges`, `stations`, `topology_links`, `traffic_zones`, `location_catalog`, `location_bindings`, `binding_access_points` |
| **2. Thiết bị & Trạng thái vật lý** | **3** / 3 | `devices`, `device_runtime`, `load_unit_runtime` |
| **3. Động cơ thực thi (Job → Cmd)** | **8** / 5 | `execution_jobs`, `execution_movements`, `steps`, `step_dependencies`, `commands`, **`+ job_transitions`**, **`+ step_waits`**, **`+ command_receipts`** |
| **4. Giao thông, Khóa & Bàn giao** | **5** / 2 | `station_flows`, `resource_leases`, **`+ handover_events`**, **`+ route_plans`**, **`+ traffic_blockers`** |
| **5. Tích hợp Kafka bền vững** | **3** / 3 | `wcs_inbox`, `wcs_outbox`, `wcs_dlq` |
| **6. Telemetry, Sự cố & Đối soát** | **4** / 2 | `device_events` *(TimescaleDB tùy chọn)*, `abnormals`, **`+ reconciliation_cases`**, **`+ simulation_runs`** |

---

## 3. Chi Tiết 8 Bảng Bổ Sung (M1 · Đa Thiết Bị · Mô Phỏng)

### Nhóm A — Bằng chứng thực thi và đối soát (Bắt buộc cho nghiệm thu Tower M1)

| Bảng | Miền | Mục đích & Bất biến nghiệp vụ | Khóa chính / Khóa duy nhất chính |
| :--- | :--- | :--- | :--- |
| **`job_transitions`** | Thực thi | Nhật ký chuyển trạng thái bất biến cho `execution_jobs`, ghi trong cùng transaction với cập nhật trạng thái (`from_state → to_state`, `reason_code`, `actor_ref`). `revision` tăng theo từng job, độc lập với `sequence` của `wcs_outbox`. | `PK (id)` · `UQ (job_id, revision)` |
| **`step_waits`** | Thực thi | Ghi lý do và thời điểm một `step` chưa được cấp máy (`DEVICE_BUSY`, `RESOURCE_LEASED`, `NO_ADAPTER`, `AREA_BLOCKED`...). Quét lặp cùng lý do không được đặt lại `since`. Chỉ đóng (`cleared_at`) khi nguyên nhân thay đổi hoặc bước được cấp máy. | `PK (id)` · Partial UQ 1 bản ghi mở / `step_id` |
| **`command_receipts`** | Thực thi | Lưu mọi bằng chứng phản hồi từ thiết bị/adapter (`ACK`, `PROGRESS`, `DONE`, `FAILED`, `QUERY_SNAPSHOT`). Chống lặp phản hồi đồng thời và tách bạch `ACK` tiếp nhận khỏi kết quả vật lý cuối cùng. | `PK (id)` · `UQ (command_id, receipt_key)` |
| **`handover_events`** | Giao thông & Bàn giao | Ghi riêng mốc `ARRIVED` và `FINISHED` cho hai phía `SEND` và `RECEIVE` của một `station_flows` (có thể liên kết `receipt_id`). Thiếu bằng chứng từ một phía thì giữ trạm, không được giải phóng tài nguyên sớm. | `PK (id)` · `UQ (flow_id, side, milestone)` |
| **`reconciliation_cases`** | Telemetry & Đối soát | Hồ sơ đối soát khi trạng thái vật lý chưa rõ (mất kết nối khi đang giữ khay, xung đột phản hồi, lỗi `online_ill_type`). Phải có bằng chứng, `resolved_by` và `resolution` trước khi đóng hồ sơ và chuyển job sang `RECOVERING`. | `PK (id)` · Partial UQ 1 hồ sơ mở / `job_id` |

### Nhóm B — Điều phối nhiều xe (Mở rộng sau M1 cho Shuttle / AMR nhiều xe)

| Bảng | Miền | Mục đích & Bất biến nghiệp vụ | Khóa chính / Khóa duy nhất chính |
| :--- | :--- | :--- | :--- |
| **`route_plans`** | Giao thông & Bàn giao | Lưu tuyến dự kiến có phiên bản (`revision`, `path JSONB`) theo `step_id`, `device_id` và `map_version_id`. Tuyến chỉ phản ánh **ý định di chuyển**; quyền độc chiếm đoạn đường luôn do `resource_leases` cấp. | `PK (id)` · `UQ (step_id, revision)` · Partial UQ 1 tuyến hiệu lực / `step_id` |
| **`traffic_blockers`** | Giao thông & Bàn giao | Ghi quan hệ chờ giữa `waiting_plan_id` và `holder_step_id` trên một `(resource_type, resource_key)` kèm `holder_token`. Phục vụ phát hiện vòng chờ (deadlock) và kiểm chứng lại `fencing_token` trước khi phát lệnh `is_unloop`. | `PK (id)` · Partial UQ 1 chặn mở / `(waiting_plan_id, resource_type, resource_key)` |

### Nhóm C — Mô phỏng cô lập (Chỉ nạp trong môi trường `SIMULATION`)

| Bảng | Miền | Mục đích & Bất biến nghiệp vụ | Khóa chính / Khóa duy nhất chính |
| :--- | :--- | :--- | :--- |
| **`simulation_runs`** | Telemetry & Đối soát | Lưu `map_version_id`, `seed`, `planner_version`, cấu hình `scenario` và bộ chỉ số `metrics` (`p95` chờ cấp máy, `p95` chờ bàn giao, số lần đảo khay, quãng đường rỗng) để so sánh thuật toán công bằng trước khi đổi lịch trình. | `PK (id)` |

---

## 4. Partial Unique Indexes, Sequences & Ràng Buộc PostgreSQL Bắt Buộc

File [02_DATABASE_ERD.dbml](02_DATABASE_ERD.dbml) mô tả cấu trúc bảng và khóa ngoại chuẩn; **Sequence**, **8 Partial Unique Index** và các ràng buộc `CHECK` dưới đây phải được áp dụng trong SQL migration PostgreSQL để bảo vệ bất biến ở tầng cơ sở dữ liệu:

```sql
-- 0. Nguồn sinh fencing_token tăng đơn điệu bền vững qua restart (dùng cho resource_leases & commands)
CREATE SEQUENCE IF NOT EXISTS wcs.fencing_token_seq START 1;

-- 1. Mỗi site chỉ có tối đa 1 phiên bản bản đồ đang PUBLISHED (đã có ở migration 000002 trên warehouse_id)
CREATE UNIQUE INDEX one_published_map_per_site
    ON wcs.map_versions (site_id)
    WHERE status = 'PUBLISHED';

-- 2. Mỗi cặp (site_id, external_job_id) chỉ có tối đa 1 lần thực thi đang hoạt động (đã có ở migration 000002)
CREATE UNIQUE INDEX one_active_attempt_per_job
    ON wcs.execution_jobs (site_id, external_job_id)
    WHERE status IN ('PENDING', 'RUNNING', 'PAUSED', 'CANCELLING', 'RECOVERING', 'RECONCILIATION_REQUIRED');

-- 3. M1: Mỗi bước chỉ có tối đa 1 lý do chờ chính đang mở (không tạo trùng khi scheduler quét lại)
CREATE UNIQUE INDEX one_open_wait_per_step
    ON wcs.step_waits (step_id)
    WHERE cleared_at IS NULL;

-- 4. M1: Mỗi job chỉ có tối đa 1 hồ sơ đối soát đang mở
CREATE UNIQUE INDEX one_open_reconciliation_per_job
    ON wcs.reconciliation_cases (job_id)
    WHERE resolved_at IS NULL;

-- 5. M1: Chống trùng thứ tự lệnh theo từng thiết bị (cho các thiết bị có bật device_seq > 0)
CREATE UNIQUE INDEX uq_commands_device_seq
    ON wcs.commands (device_id, device_seq)
    WHERE device_seq > 0;

-- 6. Sau M1: Mỗi bước chỉ có tối đa 1 tuyến dự kiến còn hiệu lực
CREATE UNIQUE INDEX one_active_route_plan_per_step
    ON wcs.route_plans (step_id)
    WHERE retired_at IS NULL;

-- 7. Sau M1: Không ghi trùng quan hệ chờ đang mở cho cùng tuyến và cùng tài nguyên
CREATE UNIQUE INDEX one_open_blocker_per_plan_resource
    ON wcs.traffic_blockers (waiting_plan_id, resource_type, resource_key)
    WHERE cleared_at IS NULL;

-- 8. Gom lặp cảnh báo đang mở theo site + thiết bị + mã lỗi (tăng count thay vì tạo dòng trùng)
CREATE UNIQUE INDEX one_open_abnormal_dedup
    ON wcs.abnormals (site_id, COALESCE(device_id, '00000000-0000-0000-0000-000000000000'::uuid), code)
    WHERE status IN ('OPEN', 'ACKED');
```

**Các ràng buộc quan hệ và toàn vẹn bổ sung:**
- **Khóa ngoại ghép `steps.(job_id, movement_id) → execution_movements.(job_id, id)`:** Ngăn gán bước thuộc `job A` vào `movement` của `job B` ngay ở tầng DB.
- **Khóa ngoại ghép `location_bindings.(site_id, catalog_id, external_location_id) → location_catalog.(site_id, id, external_location_id)`:** Ngăn gắn chéo site và đảm bảo `catalog_id` luôn khớp `external_location_id` trên cùng một bản ghi danh mục WMS; khi WCS chạy độc lập trước khi ghép WMS, cả `catalog_id` và `external_location_id` đều `NULL` (`MATCH SIMPLE` bỏ qua FK và ràng buộc `CHECK ((catalog_id IS NULL) = (external_location_id IS NULL))`).
- **Chống tạo trùng phiên bàn giao `station_flows`:** `UNIQUE (send_step_id, recv_step_id)` (đã khai báo trực tiếp trong DBML).
- **Khóa địa chỉ vật lý duy nhất & nhất quán xuyên `map_version`:** Trong cùng một `map_version_id`, cả `(map_version_id, external_location_id)`, `(map_version_id, location_code)` lẫn `(map_version_id, physical_slot_ref)` đều `UNIQUE`. `resource_leases.resource_key` và `load_unit_runtime.physical_slot_ref` luôn sử dụng mã tài nguyên vật lý bất biến (`physical_slot_ref`, `device.sn`, `station.code`); validator khi publish `map_version` mới phải chặn đổi `physical_slot_ref` của ô đang có job hoạt động.
- **Chống gán chéo site (`site_id`):** Tầng repository (và tùy chọn composite FK ở Đợt 2) phải xác minh mọi tham chiếu `area_id`, `map_version_id`, `device_id`, `station_id` thuộc cùng `site_id` trước khi ghi.
- **Kiểm soát miền giá trị (`CHECK`):**
  - `location_bindings`: `CHECK ((catalog_id IS NULL) = (external_location_id IS NULL))` và `location_type IN ('STORAGE', 'BUFFER', 'HANDOFF', 'FLOOR')`.
  - `binding_access_points`: `CHECK (access_node_id IS NOT NULL OR station_id IS NOT NULL)` (mỗi điểm tiếp cận phải gắn với ít nhất một node hoặc trạm).
  - `execution_jobs`: `CHECK (resume_state IS NULL OR resume_state IN ('RUNNING', 'PAUSED', 'CANCELLING'))`.
  - Các trường enum lõi: `sites.environment` (`SIMULATION | PRODUCTION`), `operational_areas.dispatch_owner` (`WCS | VENDOR`), `devices.control_mode` (`DIRECT | FLEET_MANAGER`), `handover_events.side` (`SEND | RECEIVE`) và `milestone` (`ARRIVED | FINISHED`).
- **Thống nhất dấu vết chống trùng (`payload_hash` & `plan_hash`):** Cả REST M1 lẫn Kafka đều phải đi qua `wcs_inbox` và kiểm tra `wcs_inbox.payload_hash` (thay thế hoàn toàn `execution_jobs.request_hash` tạm ở migration `000002`), còn `execution_jobs.plan_hash` khóa bất biến chuỗi movement đã chấp nhận.

---

## 5. Năm Trụ Cột Thiết Kế Bất Biến

1. **Tách sạch 3 lớp vị trí (WMS ↔ WCS):**
   - `location_catalog`: danh sách ô đồng bộ 1 chiều từ bất kỳ WMS nào qua `SyncLocationCatalog` (chỉ đọc ở WCS).
   - `location_bindings`: lưu đích vật lý theo phiên bản. Khi đã ghép, mỗi `external_location_id` trỏ tới tối đa một đích trong phiên bản đó.
   - `binding_access_points`: tách riêng câu hỏi *"thiết bị tiếp cận từ đâu?"* — hỗ trợ 1 ô Shuttle vào từ 2 đầu (`N10`/`N20`), hoặc nhiều ô sâu `D1`/`D2` dùng chung 1 trạm Lifter `L1`.
2. **Độc lập hoàn toàn với mọi WMS:**
   - Mọi bảng lõi đều phân vùng theo `site_id`, mọi định danh từ hệ thống ngoài là chuỗi mờ `varchar(128)`.
   - `execution_jobs.external_payload (JSONB)`: hộp kín mang dữ liệu đặc thù của từng WMS (mã lô, quy cách thép...) — lõi WCS không phân tích, chỉ trả nguyên lại trong mọi sự kiện phản hồi.
3. **Độc lập hoàn toàn với phần cứng & layout (`0D / 1D / 2D / 3D / Hybrid`):**
   - `sub_maps.coordinate_system` hỗ trợ `SLOT_ADDRESS` (Tháp 0D), `LINEAR_1D` (Băng tải), `GRID_MM` (Shuttle), `CONTINUOUS_MM` (Sàn AMR).
   - `operational_areas.dispatch_owner` + `devices.control_mode` phân rạch ròi **`DIRECT`** (WCS lập đường và cấp lease) và **`FLEET_MANAGER`** (WCS giao mục tiêu cho hệ thống hãng đã xác minh hợp đồng theo [08_MEGVII_FIELD_REVIEW.md](08_MEGVII_FIELD_REVIEW.md)).
4. **Kế thừa cơ chế thực chiến từ Megvii Hetu:**
   - `device_runtime.online_ill_type` (4 ca mâu thuẫn khi kết nối lại: `OFF_NODE`, `LOAD_MISMATCH`, `LOAD_CODE_MISMATCH`, `LIFTER_FAULT`), `manual_lock`, `rescue_mode`.
   - `commands.device_seq` (thứ tự tăng dần theo thiết bị chống đảo lệnh) và `is_unloop` (cờ lệnh phá deadlock).
   - `abnormals` có `abnormal_type (DEVICE | SYSTEM)`, `count` gom lặp và `solve_type (MANUAL | HEARTBEAT_RECOVERED | OFFLINE | RETRY_OK)`.
5. **Kế thừa cơ chế chống mất tin chặt từ Banana:**
   - `wcs_inbox`, `wcs_outbox`, `wcs_dlq` tích hợp cơ chế thuê worker (`lease_owner`, `lease_expires_at`), lịch thử lại (`next_attempt_at`), thời hạn lưu sự kiện bù (`retention_until`) và audit xử lý DLQ (`resolution_action`, `resolution_note`, `resolved_by`).

---

## 6. Danh Mục Bước Trung Tính & Capability (Không Rò Rỉ Nghiệp Vụ Kho Vào Lõi)

Lõi thực thi chỉ thao tác trên bộ hành động trung tính `steps.action_type` và điều kiện năng lực `required_capabilities[]` (so khớp với `devices.capabilities`, `nodes.required_capabilities`, `edges.required_capabilities`, `binding_access_points.required_capabilities`):

| `steps.action_type` | Ý nghĩa trung tính | Ví dụ `cmd_type` xuống Adapter | Ví dụ `required_capabilities[]` |
| :--- | :--- | :--- | :--- |
| `MOVE` | Di chuyển thiết bị theo tuyến hoặc tới điểm đích | `MOVE_PATH` | `["AMR_2D"]`, `["SHUTTLE_4WAY"]` |
| `PICK` | Lấy kiện hàng từ ô / trạm lên thiết bị | `PICK` | `["TOWER_LIFTER", "HEAVY_3500KG"]` |
| `PLACE` | Đặt kiện hàng từ thiết bị xuống ô / trạm | `PLACE` | `["TOWER_LIFTER", "HEAVY_3500KG"]` |
| `TRANSFER` | Chuyển khay trực tiếp qua cơ cấu đẩy/băng tải/thang | `TRANSFER` | `["CONVEYOR_DRIVE"]`, `["ELEVATOR_CARRY"]` |
| `HANDOVER` | Phối hợp bàn giao hai phía qua `station_flows` + `handover_events` | `TRANSFER` / `WAIT_IO` | `["STATION_HANDSHAKE"]` |
| `WAIT_SIGNAL` | Chờ tín hiệu cảm biến / bằng tầng / cửa an toàn | `WAIT_IO` | `["PLC_IO"]` |
| `TRIGGER_IO` | Kích hoạt đầu ra IO (cửa cuốn, đèn báo, khóa bàn nâng) | `WAIT_IO` | `["PLC_IO"]` |
| `CHARGE` | Đưa thiết bị vào trạm sạc | `MOVE_PATH` | `["AUTO_CHARGE"]` |
| `PARK` | Đưa thiết bị về vị trí đỗ rảnh | `MOVE_PATH` | `["SHUTTLE_4WAY"]`, `["AMR_2D"]` |

---

## 7. Ghi Chú Vận Hành, TimescaleDB & Lộ Trình Migration

- **Chỉ mục hiệu năng cần có:**
  - `idx_devices_capabilities` (`GIN` trên `devices.capabilities`) phục vụ lọc máy theo năng lực.
  - `idx_execution_jobs_status` trên `(site_id, status, priority DESC, created_at)` cho hàng đợi cấp việc.
  - `idx_steps_status` trên `(status, job_id)` và `idx_commands_inflight` trên `(send_status, execution_status)` cho vòng quét thực thi và phục hồi khởi động.
  - `idx_wcs_outbox_pending` trên `(status, next_attempt_at)` và `idx_resource_leases_expires` trên `(expires_at)` (nhắc lại: **TTL hết hạn chưa chứng minh máy rảnh**, không tự xóa lease khi chưa đối soát thiết bị).
- **TimescaleDB cho `device_events`:** Khóa chính ghép `(occurred_at, event_id)` tương thích trực tiếp với `create_hypertable('wcs.device_events', 'occurred_at')` khi triển khai kho nhiều thiết bị cần lưu vết telemetry lớn; ở M1 có thể chạy như bảng PostgreSQL thường.
- **Lộ trình migration 2 đợt từ 25 bảng hiện hành lên 35 bảng đích** *(không dồn toàn bộ vào 1 migration để tránh phá vỡ query đang chạy)*:
  - **Đợt 1 — Nghiệm thu Tower M1 (`25 → 30 bảng`, migration `000003`):** Giữ nguyên khung `warehouses` và `location_bindings` hiện tại; bổ sung **5 bảng M1** (`job_transitions`, `step_waits`, `command_receipts`, `handover_events`, `reconciliation_cases`), cột `execution_jobs.resume_state`, `commands.device_seq` & `is_unloop`, `wcs.fencing_token_seq`, `UNIQUE (send_step_id, recv_step_id)` trên `station_flows`, và các partial unique index M1 (`one_open_wait_per_step`, `one_open_reconciliation_per_job`, `uq_commands_device_seq`). Chuyển đường REST M1 đi qua `wcs_inbox`.
  - **Đợt 2 — Chuẩn hóa đa kho & mở rộng Shuttle/AMR (`30 → 35 bảng`, migration `000004+`):** Thực hiện trước khi nối WMS thật / thêm công trình mới: đổi `warehouses → sites` (thêm `environment`), thêm `operational_areas.dispatch_owner` & `workflow_strategy`, tách `location_catalog` + `binding_access_points` (kèm composite FK 3 cột, `CHECK` cho cặp trường ghép và mã ô nội bộ duy nhất), nâng `alarms → abnormals`, chuẩn hóa `device_events(occurred_at, event_id)`, thêm `external_payload` / `operation_type` / `contract_version`, rồi bổ sung nhóm đa thiết bị (`route_plans`, `traffic_blockers`) và `simulation_runs`. Xem mốc nghiệm thu trong [06_IMPLEMENTATION_ROADMAP.md](06_IMPLEMENTATION_ROADMAP.md).

# 03. Hợp Đồng Chuẩn WMS ↔ Go WCS (Canonical Contract v1)

> **Nguyên tắc kiến trúc:** Go WCS phơi **1 hợp đồng chuẩn duy nhất (Canonical Contract)** độc lập với mọi WMS. Không ép kiểu UUID, không gắn cứng khái niệm "khay thép" (`tray`), và không gọi ngược API đặc thù của bất kỳ WMS nào từ lõi WCS. Mọi WMS khác nhau (Steel Plate NestJS, SAP, Odoo, WMS tự viết) chỉ cần một **WMS Connector mỏng** ở lớp biên để ánh xạ sang hợp đồng này.

---

## 1. Định Danh, Idempotency & Thứ Tự

- **2 Kafka Topic chuẩn:**
  - `wms.job.commands`: Hệ thống ngoài → Go WCS (partition key: `execution_id`).
  - `wcs.job.events`: Go WCS → Hệ thống ngoài (partition key: `execution_id`).
- **Định danh mờ (Opaque String IDs):** `site_id`, `location_id`, `job_id`, `execution_id`, `load_unit_code`, `movement_id` đều là chuỗi (`string <= 128`), tương thích mọi hệ thống ngoài.
- **Envelope chuẩn cho mọi sự kiện:**
  - `contract_version` (`1` — chỉ thêm trường mới, không đổi nghĩa trường cũ), `event_id` (unique), `event_type`, `occurred_at` (UTC RFC3339), `site_id`, `job_id`, `execution_id`, `payload`.
  - Chiều lệnh có `command_version` tăng từ 1; chiều phản hồi có `sequence` tăng liên tục từ 1 theo từng `execution_id`.
- **Hộp kín `external_payload`:** Dữ liệu đặc thù của từng WMS (mã đơn hàng, số lô, quy cách thép...) đặt trong `payload.external_payload` (JSON object). Lõi WCS **không đọc hay phụ thuộc** trường này, chỉ lưu vào `execution_jobs.external_payload` và trả nguyên lại trong mọi sự kiện `wcs.job.events`.
- **An toàn giao dịch:**
  - Cả đường **REST** lẫn **Kafka** đều ghi `wcs_inbox` kèm `payload_hash` trước khi xử lý / commit offset. Trùng `event_id` + giống hash → bỏ qua (idempotent); trùng `event_id` + khác hash → đẩy vào `wcs_dlq` + tạo `abnormals`.
  - Mọi thay đổi trạng thái `execution_jobs / movements / load_unit_runtime / job_transitions` được ghi chung transaction với `wcs_outbox`.

---

## 2. Hai Chế Độ Lập Kế Hoạch (`planning_mode`)

Để dùng được cho **cả WMS đơn giản** (chỉ biết nguồn → đích) lẫn **WMS giữ chỗ chi tiết** (như Steel Plate WMS muốn tự kiểm soát ô buffer/đảo khay), `execution.requested` hỗ trợ 2 chế độ:

### Chế độ A — `GOAL_BASED` *(Mặc định cho mọi WMS chuẩn)*
WMS chỉ gửi mục tiêu vận chuyển. Trong phạm vi đã được ủy quyền, WCS tra `location_bindings`, tự kiểm tra chắn đường / đảo khay / chọn thang máy / ghép tuyến đa thiết bị:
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
    "load_unit": {
      "code": "LU-0001",
      "type": "PALLET",
      "weight_kg": 850.5,
      "attributes": {}
    },
    "from_location_id": "LOC-M1-A-L03-D2",
    "to_location_id": "LOC-M1-HANDOFF-01",
    "external_payload": {
      "order_no": "SO-2026-001",
      "batch_code": "LOT-A1"
    }
  }
}
```

### Chế độ B — `EXPLICIT_PLAN` *(Khi WMS tự giữ chỗ buffer & truyền sẵn chuỗi movement)*
WMS gửi kèm mảng `movements` tuần tự; WCS xác thực tính khả thi trên bản sao trạng thái (`load_unit_runtime` + `location_bindings`), cố định `map_version`, và thực thi đúng kế hoạch mà không tự ý đổi ô đích:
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
    "external_payload": {
      "steel_spec": "SS400-12mm",
      "sales_order_id": "SO-STEEL-042"
    },
    "movements": [
      { "movement_id": "M1", "type": "RESHUFFLE",    "load_unit_code": "TRAY-A", "from_location_id": "LOC-D1", "to_location_id": "LOC-BUF" },
      { "movement_id": "M2", "type": "PULL_FORWARD", "load_unit_code": "TRAY-B", "from_location_id": "LOC-D2", "to_location_id": "LOC-D1"  },
      { "movement_id": "M3", "type": "OUTBOUND",     "load_unit_code": "TRAY-B", "from_location_id": "LOC-D1", "to_location_id": "LOC-OUT" },
      { "movement_id": "M4", "type": "RESHUFFLE",    "load_unit_code": "TRAY-A", "from_location_id": "LOC-BUF","to_location_id": "LOC-D1"  }
    ]
  }
}
```

### Lệnh hủy (`execution.cancel_requested`)
- Chuyển job sang `CANCELLING`, ngừng phát `Step` mới, chờ lệnh phần cứng đang bay hoàn tất hoặc dừng an toàn, sau đó đối soát và trả `execution.cancelled` kèm danh sách `holders` hiện tại.
- Nếu job đã hoàn tất → trả `execution.cancel_rejected` (không đảo ngược lịch sử).

---

## 3. Sự Kiện Phản Hồi (`wcs.job.events`: Go WCS → WMS)

> Mọi sự kiện phản hồi dưới đây đều mang `contract_version = 1` ở envelope và trả nguyên `external_payload` đã nhận lúc tạo lệnh (trong `payload.external_payload`).

| `event_type` | Trường bắt buộc trong `payload` | Ý nghĩa nghiệp vụ |
| :--- | :--- | :--- |
| `execution.accepted` | `workflow_code`, `workflow_version`, `map_revision`, `movements[]` | WCS đã kiểm tra hợp lệ & nhận thực thi (trả lại danh sách `movements` kể cả ở `GOAL_BASED`). |
| `execution.rejected` | `reason_code`, `message` | Từ chối trước khi di chuyển vật lý (sai binding, quá tải, không có đường đi). |
| `execution.started` | `started_at` | Thiết bị bắt đầu thực thi. |
| `movement.picked` | `movement_id`, `load_unit_code`, `device_sn`, `actual_location_id` | Thiết bị đã lấy kiện hàng rời khỏi vị trí nguồn. |
| `movement.placed` | `movement_id`, `load_unit_code`, `device_sn`, `actual_location_id` | Thiết bị đã đặt kiện hàng xuống vị trí đích. |
| `execution.completed` | `finished_at` | Toàn bộ các `movement` đã hoàn tất. |
| `execution.failed` / `execution.reconciliation_required` | `reason_code`, `holders[]` | Dừng cấp việc xung đột; báo vị trí vật lý hiện tại của từng `load_unit` (`LOCATION \| DEVICE \| STATION \| UNKNOWN`). |
| `execution.cancelled` | `reason_code`, `holders[]` | Đã hủy an toàn kèm vị trí cuối của các kiện hàng. |
| `execution.cancel_rejected` | `reason_code`, `current_status` | Không thể hủy (thường do đã hoàn tất). |

---

## 4. REST API Chuẩn Của WCS (Không Phụ Thuộc WMS)

Gốc API: `/api/v1/wcs/sites/{site_code}`

- **Đồng bộ danh mục vị trí (Push vào WCS — thay cho việc WCS gọi ngược API riêng của WMS):**
  - `PUT /locations/sync`: Connector của bất kỳ WMS nào đẩy snapshot/delta danh sách `(external_location_id, location_code, is_enabled, revision)` vào WCS.
- **Bản đồ & Binding:**
  - `GET /map` · `PUT /location-bindings` (bản nháp) · `POST /map-versions/{revision}/publish`
- **Thực thi & Đối soát:**
  - `POST /executions` (tạo lệnh trực tiếp qua REST — dùng cho tích hợp REST-only hoặc test độc lập)
  - `GET /executions/{execution_id}` · `GET /executions/{execution_id}/events?after_sequence=N`
  - `POST /executions/{execution_id}/pause` · `POST /executions/{execution_id}/resume` · `POST /executions/{execution_id}/cancel`
- **Giám sát & An toàn:**
  - `GET /runtime` (snapshot thiết bị, kiện hàng, cảnh báo) · `GET /healthz`
  - MQTT WS: `wcs/monitor/{site_code}/{devices|loads|alarms}` (chỉ phục vụ quan sát real-time trên UI).

## 5. Quy tắc áp dụng cho Tower M1 và các connector

- Steel Plate dùng EXPLICIT_PLAN. WMS giữ chỗ khay, nguồn, đích, đệm và cổng trước khi gửi. Không để WCS tính lại kế hoạch đảo khay. GOAL_BASED chỉ được chọn ô và di chuyển kiện phụ trong phạm vi đã giao quyền độc quyền hoặc đã được chủ kho xác nhận giữ chỗ. Nếu chưa có cơ chế này thì từ chối với PLAN_REQUIRED. Pending plan không được kích hoạt thiết bị.
- `site_id` ánh xạ `sites.external_site_id` và `site_code` là mã kho trên URL *(lưu ý: migration `000001`–`000002` hiện hành tạm đặt tên bảng `warehouses` / `warehouse_code`, sẽ chuẩn hóa sang `sites` ở đợt migration 2)*. Kiểm tra khớp `site_id`, `environment` (`SIMULATION | PRODUCTION`) và quyền người gọi. Connector thêm tiền tố nguồn khi cần để `event_id`, `execution_id` duy nhất toàn nền tảng. Gửi lại giữ nguyên các ID, `command_version` và nội dung. REST và Kafka dùng cùng `wcs_inbox`. Lệnh mới sau đối soát dùng `execution_id` mới, tăng `execution_attempt`.
- Inbox lưu aggregate_id = execution_id và aggregate_version = command_version. Xung đột phiên bản hoặc hash phải cách ly và lưu bằng chứng, không ghi đè sự kiện hợp lệ. Hủy đến trước tin tạo phải chặn cấp bước mới. Khi thiếu sequence, lấy lại sự kiện theo thứ tự. Nếu hết lịch sử trả 410 và chuyển đối soát. Outbox lưu cả envelope, giữ lịch sử đủ thời hạn phục hồi. Connector nhận bằng REST có thể đọc sự kiện qua API với cùng số thứ tự.
- Browser không quyết định tồn. WMS ghi nhận kết quả và khóa chống trùng trong cùng transaction, theo execution_id, movement_id và event_type. picked không giải phóng giữ chỗ cho job khác. placed sai đích phải đối soát. Khi tới cổng, chỉ ghi nhận AT_PORT. Chỉ kết sổ xuất sau khi nhận đủ chuyển động và xác nhận bàn giao đúng số lượng. Không gọi lại xử lý thủ công tự áp dụng các bước còn lại của kế hoạch.
- PUT /locations/sync cập nhật trạng thái cả các lối vào, gồm cả vô hiệu hóa. Cần lấy lại snapshot khi mất phiên bản. Trước khi có binding, connector giữ danh sách nguồn và đẩy lại khi tạo bản nháp. Không tự kích hoạt một binding mới bằng mã ô cũ. Kiểm tra quyền kho, môi trường, lưu nhật ký cho lệnh can thiệp. HTTP pause chỉ là yêu cầu tạm dừng vận hành.

Ví dụ kết quả M3 khi execution.accepted và execution.started lần lượt có sequence 1 và 2, mỗi movement có một cặp picked và placed.

```json
{
  "contract_version": 1, "event_id": "evt-42-8", "event_type": "movement.placed",
  "occurred_at": "2026-12-16T03:01:00Z", "sequence": 8,
  "site_id": "10000000-0000-4000-8000-000000000001",
  "job_id": "JOB-42", "execution_id": "20000000-0000-4000-8000-000000000001",
  "payload": {
    "movement_id": "M3", "load_unit_code": "TRAY-B", "device_sn": "LIFTER-M1",
    "actual_location_id": "LOC-OUT",
    "external_payload": { "steel_spec": "SS400-12mm", "sales_order_id": "SO-STEEL-042" }
  }
}
```

Ở sequence 8, A vẫn ở đệm. Chỉ sau khi M4 đặt A về D1 ở sequence 10 mới phát execution.completed ở sequence 11. Nếu người vận hành đã nhận B, lưu xác nhận riêng. Xem [quy trình phục hồi](04_EXECUTION_WORKFLOW_RECOVERY.md).

---

## 6. Xác Thực Độc Lập (OIDC / JWKS) & Quy Ước Màn Hình Giám Sát 2D/3D

- **Xác thực độc lập với WMS:** WCS không gắn cứng với bảng user của WMS. API `/api/v1/wcs/*` xác thực JWT chữ ký bất đối xứng (`RS256` / `ES256`) qua URL `JWKS` cấu hình được (có thể trỏ vào Steel Plate WMS hoặc một IdP độc lập như Keycloak/Azure AD khi ghép với SAP/Odoo). Bộ claim chuẩn bắt buộc gồm:
  - `sub` (mã người dùng/dịch vụ cho nhật ký `actor_ref`, `resolved_by`, `operator`)
  - `site_ids[]` (danh sách `site_code` hoặc `external_site_id` được phép truy cập)
  - `wcs_roles[]` (`WCS_VIEWER`, `WCS_OPERATOR`, `WCS_MAP_ADMIN`, `WCS_RECOVERY_ADMIN`)
- **Hiển thị 2D/3D tránh lệch pha giữa WMS và WCS:** Khi màn hình Giám sát 2D/3D ghép dữ liệu từ hai hệ thống bằng `location_id` / `load_unit_code`, giao diện phải phân biệt rõ 2 lớp:
  - **Lớp vị trí vật lý (WCS — `load_unit_runtime` & `device_runtime`):** Nguồn sự thật cho vị trí thực tế của xe và khay theo thời gian thực.
  - **Lớp tồn kho & vật tư (WMS):** Nguồn sự thật cho thông tin lô, quy cách, số lượng và giữ chỗ; gắn nhãn trạng thái *"đang đồng bộ sổ tồn"* nếu `sequence` cuối đã phát từ WCS chưa được WMS xác nhận ghi nhận.

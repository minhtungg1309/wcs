# Thiết Kế Nghiệp Vụ & Thuật Toán Nhập/Xuất Tự Động Cho Tháp Đôi (Double-Deep Push-Back / Pull-Forward)

> **Dự án:** Hệ thống Quản lý Kho Thông Minh Thép Tấm (KCN Bình Cơ — THACO ID-TECH & AUTO)  
> **Phạm vi:** Module `jobs` (Backend), `warehouse` (Locations/Towers), `trays` và giao diện tạo lệnh Nhập/Xuất (Frontend).  
> **Mục tiêu:** Chuyển từ cơ chế chọn ô lưu trữ thủ công sang cơ chế **hệ thống tự động tìm vị trí tối ưu theo nguyên tắc lưu trữ** kết hợp **đẩy dồn khi nhập (Push-back)**, **kéo dồn khi xuất (Pull-forward)** và **đảo khay chắn (Reshuffle)** cho tháp đôi.

---

## 1. Bối Cảnh Cơ Khí & Quy Ước Không Gian

Mỗi tầng của **Tháp đôi (Double-Deep Tower)** có 1 trục thang nâng `Lifter (LT)` ở giữa và 2 nhánh lưu trữ hai bên (`LEFT` / `RIGHT`), mỗi nhánh gồm 2 ô nối tiếp nhau:

```text
[ Ô sâu (depth=2) ] [ Ô gần (depth=1) ] [  LT  ] [ Ô gần (depth=1) ] [ Ô sâu (depth=2) ]
      (Nhánh LEFT)                       (Lifter)       (Nhánh RIGHT)
```

### 1.1. Xác định Nhánh (Lane) và Độ sâu (`depth`) từ DB hiện tại
Không cần thay đổi cấu trúc bản đồ 2D/3D hiện có:
- **Định danh Nhánh (`LaneKey`):** Bộ ba `(tower_id, level_number, side_code)` (ví dụ: `M1 | Tầng 1 | LEFT`).
- **Tự động tính độ sâu (`depth`):** Với mỗi tháp `tower_id`, lấy tọa độ cột `x` của node có `point_type = 'LIFTER'` (nếu tháp có nhiều node lifter cùng cột thì chung `x`). Với các `Location` (`location_scope = 'TOWER'`, `location_type = 'STORAGE'`) trên cùng `(tower_id, level_number, side_code)`:
  - Tính khoảng cách ngang tới Lifter: `distance = |node.x - lifter.x|`.
  - Sắp xếp tăng dần theo `distance`:
    - `depth = 1`: **Ô gần `LT`** (cửa nhánh, tiếp xúc trực tiếp với Lifter).
    - `depth = 2`: **Ô sâu** (phía trong, bị ô `depth = 1` chắn).
  - *(Thuật toán hoạt động tổng quát cho cả tháp đơn 1 ô sâu `maxDepth = 1` lẫn tháp đôi 2 ô sâu `maxDepth = 2`.)*

### 1.2. Bất biến trạng thái (Lane Invariants)
Với cơ chế **Đẩy dồn khi Nhập / Kéo dồn khi Xuất (đối xứng kiểu Stack / LIFO)**, một nhánh 2 ô ở trạng thái nghỉ chỉ có **3 trạng thái hợp lệ**:

| Trạng thái nhánh | Bố cục `[Sâu (depth=2), Gần (depth=1)]` | Số khay | Ý nghĩa |
|---|---|---:|---|
| `EMPTY` | `[Trống, Trống]` | `0` | Nhánh trống hoàn toàn |
| `PARTIAL` | `[Trống, K1]` | `1` | Khay duy nhất luôn nằm ở **ô gần `LT`** |
| `FULL` | `[K1, K2]` | `2` | Khay vào trước ở **ô sâu**, khay vào sau ở **ô gần** |

> **Bất biến:** Ở trạng thái nghỉ bình thường, không tồn tại trạng thái `[K1, Trống]`. (Nếu dữ liệu cũ trước khi áp dụng thuật toán có `[K1, Trống]`, thuật toán vẫn xử lý an toàn: nhập mới đặt vào `depth = 1` mà không cần đẩy; xuất `K1` rút trực tiếp từ `depth = 2`.)

---

## 2. Thuật Toán Tự Động Tìm Vị Trí Nhập (`Auto Putaway`)

Người vận hành chỉ cần chọn **Khay cần nhập (`tray_id`)**. Hệ thống lấy thông tin khay:
- `material_specification_id` (quy cách vật tư duy nhất trên khay)
- `material.is_frequently_used` (vật tư dùng thường xuyên / chạy nhanh)
- `material.storage_duration_days` (thời gian lưu trữ dự kiến)
- `gross_weight_kg = tray.current_weight_kg + tray_type.tare_weight_kg`

### 2.1. Vòng 1 — Lọc điều kiện cứng (Hard Constraints)
Chỉ giữ lại các nhánh thỏa mãn **tất cả** điều kiện sau:
1. `tower.is_active === true` và `tower.status !== 'INACTIVE'` và `tower.is_deleted === false`.
2. **Tổng tải trọng tháp:** Nếu `tower.max_capacity_kg != null`:
   $$\sum_{\text{khay trong tháp}} (\text{current\_weight\_kg} + \text{tare\_weight\_kg}) + \text{gross\_weight\_kg} \le \text{tower.max\_capacity\_kg}$$
3. Tất cả ô cần dùng trong nhánh có `is_deleted === false`, `status === 1`, và **không có ô nào bị giữ chỗ** bởi job `PENDING` / `RUNNING`.
4. Nhánh chưa đầy (`EMPTY` hoặc `PARTIAL`).
5. **Chừa ô dự phòng đảo khay (Reshuffle Reserve):** Nếu toàn kho còn nhiều hơn 1 chỗ trống, ưu tiên không chọn chỗ trống cuối cùng của 1 tháp (chừa ít nhất 1 chỗ trống/tháp để phục vụ đảo khay chắn). Chỉ dùng chỗ cuối khi toàn kho không còn nhánh nào khác.

### 2.2. Vòng 2 — Xếp hạng ưu tiên theo nguyên tắc lưu trữ (Priority Tiers)
1. **Tier 1 (Tốt nhất — Ghép cùng quy cách, 0% bị chắn):**
   - Nhánh `PARTIAL` (`[Trống, K_cũ]`) mà `K_cũ.material_specification_id === tray.material_specification_id`.
   - *Lý do:* Cùng 1 quy cách thép nên sau này xuất khay nào trước cũng được (LIFO), không bao giờ phải đảo khay mà vẫn lấp đầy 100% sức chứa 2 ô sâu.
2. **Tier 2 (Mở nhánh mới — Tránh trộn khác quy cách):**
   - Nhánh `EMPTY` (`[Trống, Trống]`).
3. **Tier 3 (Bất đắc dĩ khi hết nhánh trống — Ghép khác quy cách):**
   - Nhánh `PARTIAL` chứa khay khác quy cách; ưu tiên nhánh đang chứa hàng ít dùng (`is_frequently_used = false`) và lưu dài ngày (`storage_duration_days` lớn) để giảm xác suất phải đảo khay.

### 2.3. Vòng 3 — Chọn tầng & Cân bằng tải giữa các tháp (Tie-breakers)
Trong cùng 1 Tier:
1. **Theo tần suất sử dụng (khớp Mục 1.7 Phiếu xác nhận THACO):**
   - `is_frequently_used === true` → ưu tiên **tầng thấp nhất (`level_number` nhỏ, gần cửa nhập/xuất)** và `tower_order` gần đầu ra.
   - `is_frequently_used === false` → ưu tiên **tầng cao hơn** để nhường tầng thấp cho hàng chạy nhanh.
2. **Cân bằng tải giữa các tháp (`M1..M4`):**
   - Ưu tiên tháp có **tỷ lệ lấp đầy (occupancy ratio) thấp hơn** để phân bổ đều năng suất giữa các Lifter (đáp ứng 71 khay nhập / 50 khay xuất mỗi ngày).
3. **Ổn định thứ tự (Deterministic):** Theo `tower_order ASC`, `side_code ASC`, `location.code ASC`.

### 2.4. Thực thi Đẩy dồn (Push-back) trong 1 Transaction `Serializable`
- **Nếu nhánh là `EMPTY` (`[Trống, Trống]`):**
  - Đặt `K_mới` vào `near (depth=1)`, set `near.is_occupied = true`.
  - Ghi **1** `Tray_movement`: `K_mới: null → near`.
- **Nếu nhánh là `PARTIAL` (`[Trống, K_cũ]`):**
  - **Bước 1:** Cập nhật `K_cũ.location_id = deep.id`, `deep.is_occupied = true` *(phải chạy trước để giải phóng `near.id` do ràng buộc `@unique` trên `Tray.location_id`)*.
  - **Bước 2:** Cập nhật `K_mới.location_id = near.id`, `near.is_occupied = true`.
  - Ghi **2** `Tray_movement` cùng `job_id`:
    1. `K_cũ: near → deep` (đẩy dồn vào ô sâu)
    2. `K_mới: null → near` (nhập khay mới vào ô gần)
- Sau khi commit thành công: emit `location.status.updated` cho **tất cả các ô bị thay đổi** (cả `near` và `deep`) và `job.status.updated`.

---

## 3. Lập kế hoạch xuất khay

### 3.1. Chỉ định khay xuất

Người vận hành chọn khay tại ô cần xuất. Hệ thống dùng `tray_id` để lập kế hoạch lấy đúng khay đó.

### 3.2. Thực thi Kéo dồn (Pull-forward) & Đảo khay chắn (Reshuffle)

#### Trường hợp A — Khay cần xuất `K_mục_tiêu` nằm ở `depth = 1` (Ô gần `LT`)
- **Bước 1:** Rút `K_mục_tiêu` ra ngoài (`K_mục_tiêu.location_id = null`).
- **Bước 2:** Kiểm tra ô `deep (depth = 2)` cùng nhánh:
  - Nếu `deep` **trống** → set `near.is_occupied = false`. Ghi **1** `Tray_movement`: `K_mục_tiêu: near → null`.
  - Nếu `deep` **có khay `K_sâu`** → **tự động kéo dồn `K_sâu` ra ô gần**:
    - Cập nhật `K_sâu.location_id = near.id`, `near.is_occupied = true`, `deep.is_occupied = false`.
    - Ghi **2** `Tray_movement` cùng `job_id`:
      1. `K_mục_tiêu: near → null`
      2. `K_sâu: deep → near` (kéo dồn ra ô gần)

#### Trường hợp B — Khay cần xuất `K_mục_tiêu` nằm ở `depth = 2` (Ô sâu)
- **B.1 — Ô `near (depth = 1)` đang trống:**
  - Rút thẳng `K_mục_tiêu`: `K_mục_tiêu.location_id = null`, `deep.is_occupied = false`.
  - Ghi **1** `Tray_movement`: `K_mục_tiêu: deep → null`.
- **B.2 — Ô `near (depth = 1)` đang có khay chắn `K_chắn`:**
  - Chạy lại thuật toán **Auto Putaway** (Mục 2) với phạm vi giới hạn **trong cùng `tower_id` và loại trừ nhánh hiện tại** để tìm nhánh đích tối ưu cho `K_chắn`.
  - Nếu **không tìm thấy nhánh còn chỗ nào trong cùng tháp** (tháp đầy 100%) → trả `409 Conflict`: *"Tháp `<code`> đã đầy, không còn ô trống để đảo khay chắn `<K_chắn.tray_code>`. Vui lòng chuyển khay chắn ra ô tạm ngoài sàn trước."*
  - Nếu tìm thấy nhánh đích `(targetNear, targetDeep)`:
    - Thực thi nguyên chuỗi trong cùng 1 transaction `Serializable`:
      1. *(Nếu nhánh đích đang có `K_đích` ở `targetNear`)*: đẩy `K_đích: targetNear → targetDeep`, `targetDeep.is_occupied = true`.
      2. Đảo `K_chắn: near → targetNear`, `targetNear.is_occupied = true`, `near.is_occupied = false`.
      3. Xuất `K_mục_tiêu: deep → null`, `deep.is_occupied = false`.
    - Ghi đủ chuỗi `Tray_movement` (2 hoặc 3 chặng) cùng gắn `job_id`.
    - Emit `location.status.updated` cho tất cả các ô bị thay đổi.

---

## 4. Thiết Kế API & Giao Diện

### 4.1. API Backend mới & cập nhật
| Method & Endpoint | Quyền | Chức năng |
|---|---|---|
| `POST /api/warehouse/:warehouse_id/jobs/suggest-inbound` | `JOB:READ` | Nhận `{ tray_id }`. Trả về nhánh/ô đề xuất, lý do chọn (`reason_code`, `reason_text`) và danh sách bước dịch chuyển dự kiến (`steps`, gồm bước đẩy dồn nếu có). |
| `POST /api/warehouse/:warehouse_id/jobs/suggest-outbound` | `JOB:READ` | Nhận `{ tray_id, tower_id? }`. Trả về vị trí của khay được chỉ định và kế hoạch di chuyển (`steps`). |
| `POST /api/warehouse/:warehouse_id/trays/:tray_id/movements` | `TRAY:UPDATE` | `location_id` đổi thành **optional**: nếu không truyền khi `INBOUND`, backend tự chạy `Auto Putaway` ngay trong `Serializable` transaction; nếu truyền `location_id` (override thủ công) vẫn áp dụng đúng quy tắc đẩy dồn/kéo dồn của nhánh đó. |

### 4.2. Thay đổi trên Frontend (`ModalCreateJob`)
- **Nhập khay (`INBOUND`):**
  - Người dùng chọn **Khay cần nhập** → UI tự gọi `suggest-inbound` → hiển thị thẻ **"Vị trí hệ thống đề xuất"** (VD: `M1 · Tầng 1 · Trái (Ô M1-1-2)` + lý do *"Ghép cùng quy cách SS400-10mm, đẩy khay T01 vào ô sâu M1-1-1"*).
  - Có nút tùy chọn *"Chọn vị trí khác"* nếu người vận hành cần ghi đè thủ công.
- **Xuất khay (`OUTBOUND`):**
  - Người vận hành chỉ định khay theo mã khay hoặc mã ô đang chứa khay.
  - Hiển thị rõ kế hoạch thực thi nếu có **kéo dồn khay phía sau** hoặc **đảo khay chắn sang ô mới** trước khi bấm Lưu.

---

## 5. Ràng Buộc Đi Kèm Cần Vá Đồng Bộ

Để thuật toán không bị phá vỡ bất biến bởi các luồng phụ:
1. **`findActiveJobs` ([prisma-warehouse.repository.ts](file:///d:/Projects/warehouse_steel_plate/manual-backend/src/modules/warehouse/repositories/prisma-warehouse.repository.ts)):** Sửa điều kiện giữ chỗ từ `status: 'PENDING'` thành `status: { in: ['PENDING', 'RUNNING'] }`.
2. **`TrayService.update` ([tray.service.ts](file:///d:/Projects/warehouse_steel_plate/manual-backend/src/modules/trays/trays/tray.service.ts)):**
   - Sửa lỗi đổi `tray_code` (`code` → `tray_code`).
   - Chặn sửa trực tiếp `location_id` trên khay đang nằm trong tháp (hoặc bắt buộc đi qua luồng Job/Movement) để không phá vỡ trạng thái đẩy/kéo dồn của nhánh.
   - Kiểm tra lại khổ hàng & `max_payload_kg` khi đổi `tray_type_id`.
3. **Kiểm tra tải trọng tháp:** Sửa công thức trong `PrismaTrayMovementRepository` từ so sánh 1 khay sang so sánh **tổng trọng lượng tất cả các khay trong tháp + khay mới ≤ `tower.max_capacity_kg`**.

---

## 6. Ma Trận Kiểm Thử Bắt Buộc (Unit Tests)

1. **Auto Putaway:**
   - Ưu tiên ghép nhánh `PARTIAL` cùng quy cách trước nhánh `EMPTY`.
   - Không trộn khác quy cách khi vẫn còn nhánh `EMPTY`.
   - Hàng `is_frequently_used = true` chọn tầng thấp; `false` đẩy lên tầng cao.
   - Cân bằng tải giữa các tháp (`M1` đầy hơn thì chọn `M2`).
   - Chừa ô dự phòng đảo khay khi tháp sắp đầy; từ chối khi vượt `tower.max_capacity_kg`.
2. **Push-back (Nhập đẩy dồn):**
   - Nhập vào nhánh `EMPTY` → 1 `Tray_movement` (`null → near`).
   - Nhập vào nhánh `PARTIAL` (`[Trống, K1]`) → 2 `Tray_movement` (`K1: near → deep`, `K2: null → near`), không vi phạm `@unique` trên `Tray.location_id`.
   - Từ chối khi nhánh đã `FULL`.
3. **Pull-forward (Xuất kéo dồn) & Reshuffle (Đảo khay chắn):**
   - Xuất `K2` ở `near` khi nhánh là `[K1, K2]` → 2 `Tray_movement` (`K2: near → null`, `K1: deep → near`).
   - Xuất `K1` ở `deep` khi bị `K2` chắn → tự đảo `K2` sang nhánh trống/cùng quy cách trong cùng tháp rồi xuất `K1`.
   - Xuất `K1` ở `deep` khi cả tháp đầy 100% → ném `409 Conflict` kèm tên khay chắn.
4. **Concurrency:**
   - 2 request nhập đồng thời không truyền `location_id` vào cùng kho → `Serializable` đảm bảo không chọn đè lên cùng 1 ô.

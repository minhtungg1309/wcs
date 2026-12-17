# Đặc Tả Phân Tách 5 Thực Thể Cốt Lõi: `Warehouse · Tower · Zone · Node · Location` Giữa WMS Và Go WCS

> **Mục đích:** Chốt dứt điểm ranh giới dữ liệu, quyền sở hữu (Source of Truth) và quy trình phối hợp cho 5 thực thể dễ gây nhầm lẫn nhất khi xây dựng hệ thống **NestJS WMS** + **Go WCS** (chạy được cả **Thủ công** lẫn **Tự động** cho Kho thủ công, Kho thép tấm dạng tháp và Kho Shuttle 4 chiều).

---

## 1. Quy Tắc Vàng (Litmus Test) Để Không Bao Giờ Nhầm Tầng

Trước khi đặt bất kỳ bảng hay cột nào vào WMS hay WCS, chỉ cần hỏi **1 câu duy nhất**:

> **"Nếu ngày mai toàn bộ xe Shuttle, thang máy và PLC biến mất — kho quay về chạy 100% bằng con người và xe nâng tay — thì thông tin này có còn cần để quản lý tồn kho không?"**
> - **CÓ** → Thuộc **WMS** (`wms_db`).
> - **KHÔNG** → Thuộc **Go WCS** (`wcs_db`).

---

## 2. Ma Trận Phân Tách Chi Tiết 5 Thực Thể Giữa WMS Và Go WCS

| Thực thể | Ở **NestJS WMS** (`wms_db`) | Ở **Go WCS** (`wcs_db`) | Khóa liên kết giữa 2 tầng |
| :--- | :--- | :--- | :--- |
| **1. `Warehouse`** | **CHỦ SỞ HỮU (Master)**<br>Lưu `id`, `code`, `name`, `warehouse_type (MANUAL \| AUTOMATED)`, `execution_mode (MANUAL \| SIMULATION \| AUTO)`, phân quyền user (`account_warehouses`). | **Chỉ tham chiếu `warehouse_code`**<br>Dùng làm khóa phân vùng để nạp đúng bộ bản đồ (`sub_maps`), đội xe (`devices`) và ràng buộc `location_bindings`. *(Không sao chép bảng user/phân quyền từ WMS.)* | `warehouse_code` (VD: `WH-THACO-01`) |
| **2. `Tower` / Cấu trúc kệ** | **CHỦ SỞ HỮU LOGIC (`storage_units` / `towers`)**<br>Chỉ lưu phần phục vụ **nghiệp vụ xếp hàng & Slotting**: `code` (`M1`, `R02`), `unit_type` (`TOWER \| LANE \| RACK \| FLOOR`), `fill_order` (đầy M1 rồi sang M2), `max_capacity_kg`.<br>**BỎ** `plc_ip_address` và `lifter_x` khỏi đây! | **KHÔNG có khái niệm kinh doanh của Tower**<br>WCS chỉ quản lý các thực thể vật lý: `sub_maps` (tầng), `stations` (thang nâng / cửa Handoff) và `devices` (`plc_ip_address`, `port`, `protocol`). | Không cần nối trực tiếp — nối qua `location_code` |
| **3. `Zone`** *(Phải tách đôi!)* | **`storage_zones` (Vùng nghiệp vụ chứa hàng)**<br>Phục vụ luật tồn kho & phân bổ: vùng hàng hay dùng (`is_frequently_used`), vùng hàng nặng, vùng cách ly kiểm phẩm, vùng chờ xuất. | **`traffic_zones` (Vùng giao thông & an toàn)**<br>Phục vụ điều phối xe: giới hạn số xe cùng vào (`limit_cars`), vùng tránh kẹt (`avoid_zone`), vùng cửa an toàn dừng khẩn cấp (`safe_area`). | **Không đồng nhất làm 1!** 2 khái niệm hoàn toàn độc lập. |
| **4. `Location`** | **CHỦ SỞ HỮU (Master)**<br>Lưu ô chứa hàng nghiệp vụ: `location_code` (`UNIQUE(warehouse_id, code)`), `storage_unit_id`, `storage_zone_id`, `level_number`, `side_code`, **`depth`** (`1=near, 2=deep...`), `location_type` (`STORAGE \| BUFFER \| HANDOFF`), `is_occupied`, `tray_id`, `status`.<br>**BỎ** `node_id` bắt buộc (hoặc để nullable `SetNull` trong giai đoạn chuyển tiếp). | **KHÔNG quản lý tồn kho của Location**<br>WCS chỉ có bảng cầu nối **`location_bindings`**:<br>`(warehouse_code, location_code)` ↔ `(sub_map_id, access_node_id, approach_dir, station_id, plc_slot)`.<br>Nhận `from_location_code → to_location_code` từ Job để đổi ra tọa độ `Node` chạy xe. | `location_code` (VD: `M1-L03-02`, `F3-R02-C05`) |
| **5. `Node` (+ `Edge`)** | **KHÔNG TỒN TẠI TRONG WMS!**<br>WMS tuyệt đối không lưu `x, y, z`, `point_type`, `rail_type`, `direction_group`, `neighbor_mask`, `warehouse_elevations`. | **CHỦ SỞ HỮU (Master)**<br>Đồ thị không gian chạy thiết bị: `nodes` (`x, y, z`, `point_type: STORAGE \| ROUTE \| TURN \| WAIT \| CHARGE \| LIFTER`, `rail_type: 1 ray mẹ / 2 ray con`), `edges` (thẳng/Bézier, vận tốc, giới hạn tải trọng), `direction_groups`. | Không lộ `node_id` ngược về WMS |

---

## 3. Giải Đáp 4 Tình Huống Thực Tế Hay Gây Rối Nhất

### Tình huống 1: Khi triển khai 1 kho mới, bên nào khai báo trước?
1. **Bước 1 (Trên WMS — làm trước):** Quản trị viên tạo `Warehouse` → `StorageZone` → `StorageUnit (Tower/Lane/Rack)` → sinh danh sách `Location` (`location_code`, `level`, `side`, `depth`).
   - *Nếu là kho thủ công (`execution_mode = MANUAL`):* **Dừng tại đây là vận hành được ngay!**
2. **Bước 2 (Trên Go WCS — chỉ làm khi lắp thiết bị):** Kỹ sư tự động hóa mở Map Editor của Go WCS vẽ `SubMap → Node → Edge → Station`, gọi API lấy danh sách `location_code` từ WMS, rồi gán `location_code ↔ access_node_id` vào bảng **`location_bindings`**.
3. **Bước 3 (Kích hoạt):** Chuyển `Warehouse.execution_mode` từ `MANUAL` sang `SIMULATION` (test bằng xe ảo) → rồi sang `AUTO` (xe/PLC thật).

### Tình huống 2: Kỹ sư sửa bản đồ (dời `Node`, thêm nút rẽ/tránh) có làm mất tồn kho WMS không?
- **Tuyệt đối KHÔNG!** Vì WMS không trỏ khóa ngoại vào `Node`.
- Kỹ sư có thể xóa/vẽ lại toàn bộ lưới `Node/Edge` bên Go WCS, chỉ cần cập nhật lại bảng `location_bindings` (trỏ `location_code` sang `access_node_id` mới) — toàn bộ khay, vật tư, tồn kho và lịch sử `Job` bên WMS không hề bị ảnh hưởng.

### Tình huống 3: Một `Location` có nhất thiết chỉ gắn với đúng 1 `Node` không?
- **KHÔNG!** Tách bằng `location_bindings` giải quyết được mọi trường hợp thực tế mà `locations.node_id @unique` trước đây bó tay:
  - **Kho thủ công:** 1 `Location` → **0 `Node`**.
  - **Kho thép tấm / Shuttle 1 hướng:** 1 `Location` → **1 `Node`** (`approach_dir = 0`).
  - **Kho Shuttle làn xuyên (Drive-through / tiếp cận 2 đầu):** 1 `Location` → **2 `LocationBinding`** (vào từ đầu A hoặc đầu B tùy hướng xe thuận tiện hơn).
  - **Nút giao thông trên sàn (`ROUTE`, `TURN`, `WAIT`, `CHARGE`):** 1 `Node` → **0 `Location`** (WMS không bao giờ bị rác dữ liệu!).

### Tình huống 4: Màn hình 2D/3D trên Next.js cần hiển thị cả Bản đồ + Xe chạy + Tồn kho thì lấy dữ liệu từ đâu?
- **Tuyệt đối không JOIN database!** Ghép ở tầng **Frontend / BFF** theo nguyên lý 2 lớp (Layer Composition):
  - **Lớp nền & chuyển động (gọi Go WCS):**
    - `GET /wcs/maps/:warehouseCode` → lấy `sub_maps`, `nodes`, `edges`, `location_bindings`.
    - `EMQX MQTT WS` → nhận tọa độ `(x, y, floor, status)` của từng xe Shuttle / Thang máy real-time.
  - **Lớp hàng hóa (gọi NestJS WMS):**
    - `GET /wms/warehouses/:id/locations/occupancy` → trả về map `{ [location_code]: { is_occupied, tray_code, material_code, sheets } }`.
  - **Frontend ghép 2 lớp** bằng chính **`location_code`**: ô nào trên `Node` có binding tới `location_code` thì tô màu & hiện tooltip hàng hóa tương ứng!

---

## 4. Tóm Tắt Một Câu Để Chốt Với Team

- **WMS** nói ngôn ngữ của **Hàng hóa & Ô kệ (`location_code`, `level`, `side`, `depth`, `tray`, `stock`)**.
- **Go WCS** nói ngôn ngữ của **Tọa độ & Thiết bị (`sub_map`, `node (x,y,z)`, `edge`, `rail_type`, `device`, `plc_slot`)**.
- **Cầu nối duy nhất** giữa 2 ngôn ngữ là **`location_code`** (trong Kafka message `wms.job.commands` / `wcs.job.events` và trong bảng `wcs.location_bindings`).

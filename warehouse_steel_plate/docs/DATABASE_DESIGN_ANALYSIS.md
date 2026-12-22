# THACO WMS — PHÂN TÍCH THIẾT KẾ DATABASE

**Phiên bản đồng bộ theo codebase hiện tại · 29 bảng · PostgreSQL / Prisma**

Tài liệu mô tả cấu trúc dữ liệu, trách nhiệm từng bảng, từng trường, ràng buộc kỹ thuật và các quyết định nghiệp vụ đã triển khai cho hệ thống kho thép tấm THACO.
- **Nguồn đối chiếu chính**: `manual-backend/prisma/schema.prisma`, các script ràng buộc trong `manual-backend/prisma/sql/`, tài liệu `docs/TOWER_MAP_ARCHITECTURE.md` và mã nguồn backend (`manual-backend/src/modules/`).
- **Ngày cập nhật**: 30/11/2026 (cập nhật từ bản v9.2 · 34 bảng).

> [!NOTE]
> **Tóm tắt thay đổi lớn so với bản v9.2 (34 bảng → 29 bảng):**
> - **Bỏ 9 bảng**: `account_role_warehouse`, `warehouse_floors`, `tower_floors`, `buffer_areas`, `customers`, `stock_pickings`, `stock_picking_items`, `stock_picking_rejections`, `stock_picking_attachments`.
> - **Thêm 4 bảng**: `account_warehouses` (thay cho `account_role_warehouse`, kết hợp cờ `accounts.is_all_warehouses`), `revoked_tokens` (thu hồi JWT), `warehouse_elevations` (lưới 2D thống nhất toàn kho), `direction_groups` (nhóm hướng đi 4 chiều trên node).
> - **Cấu trúc kho chuyển sang Lưới 2D thống nhất (Unified 2D Grid)**: `zones`, `nodes`, `locations` gắn trực tiếp `warehouse_id` và phân tách `TOWER` (`tower_id IS NOT NULL`) vs `FLOOR` (`tower_id IS NULL`) bằng ràng buộc `CHECK`; xóa hoàn toàn khái niệm tầng (`warehouse_floors`, `tower_floors`) và `buffer_areas`.
> - **Vật liệu & Quy cách**: bỏ `density_g_cm3` trên `material_grades`; thêm `max_sheets_per_tray` và `UNIQUE(material_id, thickness_mm)` trên `material_specifications`.
> - **Xác thực & RBAC**: bỏ `accounts.salt` (hash mật khẩu tự chứa salt), thêm `accounts.must_change_password`, `accounts.is_all_warehouses`, chuẩn hóa tên bảng PostgreSQL dạng `snake_case` số nhiều (`accounts`, `roles`, `permissions`, ...).

---

## 1. Tổng quan kiến trúc

### 1.1 Phân vùng dữ liệu

| # | Phân vùng | Số bảng | Trách nhiệm |
| :-: | --- | :-: | --- |
| 1 | Quản trị người dùng, xác thực và phân quyền | 11 | Tài khoản, vai trò, phạm vi kho theo tài khoản, quyền hạn RBAC, menu động và thu hồi JWT token. |
| 2 | Cấu trúc kho, bản đồ 2D thống nhất (Tower / Floor) và vị trí | 8 | Thông tin kho, lưới 2D chung (`warehouse_elevations`), tháp vật lý (`towers`), khu vực (`zones`), hướng đi (`direction_groups`), điểm nút (`nodes`) và vị trí chứa khay (`locations`). |
| 3 | Danh mục vật liệu và quy cách | 3 | Mác thép (`material_grades`), mã vật tư kích thước chung dài × rộng (`materials`) và quy cách độ dày / định mức (`material_specifications`). |
| 4 | Quản lý khay, tồn kho và phôi thừa | 5 | Loại khay (`tray_types`), khay vật lý kèm tồn hiện tại (`trays`), sổ giao dịch tồn (`tray_stock_transactions`), phôi thừa (`sheet_remnants`) và lịch sử di chuyển khay (`tray_movements`). |
| 5 | Điều phối công việc và thông báo | 2 | Công việc nhập/xuất/di chuyển khay (`jobs`) và thông báo hệ thống (`notifications`). |
| | **Tổng cộng** | **29** | |

### 1.2 Mô hình sở hữu và ranh giới trách nhiệm

WMS là nguồn quản lý danh mục vật tư, tồn khay, cấu trúc bản đồ 2D/3D (Tower và mặt sàn Floor), vị trí kho và công việc điều phối (`jobs`, `tray_movements`). Các bảng `jobs`, `tray_movements`, `nodes` và `direction_groups` cung cấp dữ liệu phục vụ điều phối thủ công (`MANUAL`) và sẵn sàng mở rộng tự động (`AUTOMATED` / WCS). Ranh giới tích hợp cụ thể giữa WMS, WCS và thiết bị (PLC/AMR/Lifter) chưa được triển khai trong codebase hiện tại; cần thống nhất giao thức và nguồn xác nhận trạng thái trước khi bật chế độ tự động.

### 1.3 Chính sách dữ liệu

| Nguyên tắc | Áp dụng / lưu ý trong codebase hiện tại |
| --- | --- |
| Khóa chính và tên bảng | Toàn bộ khóa chính dùng `UUID` (`String @id @default(uuid())`, ngoại trừ `warehouse_elevations` dùng `warehouse_id` làm PK và `revoked_tokens` dùng `hash` làm PK). Tên bảng PostgreSQL thống nhất dạng `snake_case` số nhiều qua `@@map(...)`. |
| Khối lượng và kích thước | Đơn vị `kg`, `mm`; dùng `DECIMAL`/`NUMERIC` (`Decimal(8,2)` cho kích thước, `Decimal(10,2)` / `Decimal(10,3)` / `Decimal(12,2)` cho khối lượng). |
| Tồn kho | Số tấm (`total_sheets`) và khối lượng hàng hiện tại (`current_weight_kg`) lưu trực tiếp trên `trays` (không có bảng dòng tồn riêng). |
| Nguồn số liệu tồn | `trays.total_sheets` và `trays.current_weight_kg` là nguồn dữ liệu tồn hiện tại; mọi biến động tồn cần được ghi đồng thời vào `tray_stock_transactions` trong cùng transaction. |
| Phân tách Tower / Floor | Thực thi bằng ràng buộc `CHECK` trong PostgreSQL (`warehouse-unified-schema.sql`): `TOWER` bắt buộc `tower_id IS NOT NULL` (và với `locations` phải có `side_code IS NOT NULL AND level_number >= 1`); `FLOOR` bắt buộc `tower_id IS NULL`. |
| Soft-delete & Partial Unique | Các bảng danh mục/bản đồ dùng `is_deleted` kết hợp Partial Unique Index (`WHERE NOT is_deleted`) để tránh trùng mã/tọa độ đang hoạt động mà vẫn giữ được lịch sử. |
| Thời gian | Prisma `DateTime` ánh xạ `TIMESTAMP(3)` tại PostgreSQL; riêng `revoked_tokens.expiresAt` dùng `TIMESTAMPTZ`. Khuyến nghị chuẩn hóa `TIMESTAMPTZ` cho toàn bộ cột thời gian khi triển khai chính thức. |
| Bảo mật phiên | Mật khẩu băm bằng thuật toán tích hợp salt trong chuỗi hash (không cần cột `salt` riêng). JWT bị thu hồi lưu SHA-256 hash vào `revoked_tokens` cho đến khi hết hạn (`expiresAt`). |

### 1.4 Các quyết định nghiệp vụ đã chốt trong code

1. **Chuẩn hóa Vật liệu → Vật tư → Quy cách**: `material_grades` lưu mác thép (không còn lưu `density_g_cm3`); `materials` lưu mã vật tư và kích thước chung `width_mm × length_mm`; `material_specifications` lưu từng `thickness_mm`, `weight_per_sheet_kg` và `max_sheets_per_tray` với ràng buộc `UNIQUE(material_id, thickness_mm)`.
2. **Gắn quy cách trên khay**: Mỗi khay (`trays`) bắt buộc có `material_specification_id` ngay khi tạo; khay rỗng (`total_sheets = 0`) vẫn giữ quy cách. Chỉ được đổi quy cách khi `total_sheets = 0` và không còn `sheet_remnants` đang hoạt động (kiểm tra trong `TrayService.update`).
3. **Tồn kho trực tiếp trên `trays`**: `trays.total_sheets` và `trays.current_weight_kg` lưu trực tiếp trên khay; `trays.status` chỉ mô tả trạng thái vận hành (`IDLE`, `IN_TRANSIT`, `LOCKED`); trạng thái rỗng suy ra từ `total_sheets = 0`.
4. **Kiến trúc bản đồ 2D thống nhất (Unified 2D Grid)**: Loại bỏ hoàn toàn `warehouse_floors`, `tower_floors` và `buffer_areas`. Toàn bộ kho dùng chung một lưới tọa độ 2D `(x, y)` 1-based trong `warehouse_elevations`. Các đối tượng trên mặt sàn (lưu trữ tạm, điểm chờ, đường đi, bàn nhận/trả) được quản lý bằng phạm vi `FLOOR` (`tower_id = NULL`, `location_type = 'TEMPORARY'`) thay cho `buffer_areas`.
5. **Địa chỉ nghiệp vụ tách biệt tọa độ hiển thị**: Với ô trong tháp (`TOWER`), địa chỉ nghiệp vụ là `(tower_id, side_code, level_number)` được lưu đồng bộ trên `nodes` và `locations`; tọa độ hiển thị `(x, y)` có thể thay đổi bố cục mà không làm thay đổi địa chỉ nghiệp vụ.
6. **Phân quyền kho theo tài khoản**: Thay vì gắn kho vào từng `account_role`, hệ thống dùng `account_warehouses` gắn trực tiếp giữa `accounts` và `warehouses`, kết hợp cờ `accounts.is_all_warehouses` (thấy tất cả kho kể cả kho mới tạo). Các vai trò của tài khoản áp dụng đồng đều trên mọi kho được gán.
7. **Chưa triển khai phân hệ Phiếu xuất/Khách hàng (`stock_pickings` / `customers`)**: Nghiệp vụ nhập/xuất khay vào/ra tháp hiện đi trực tiếp qua module `jobs` (`TrayMovementService.confirm`) với transaction `Serializable` và `request_id` idempotent.

---

## 2. Chi tiết từng bảng (29 bảng)

### 2.1 PHÂN VÙNG 1: QUẢN TRỊ NGƯỜI DÙNG, XÁC THỰC VÀ PHÂN QUYỀN (11 bảng)

Các bảng trong nhóm: `accounts`, `roles`, `account_roles`, `account_warehouses`, `resources`, `actions`, `permissions`, `role_permissions`, `menus`, `menu_permissions`, `revoked_tokens`.

#### Bảng 1: `accounts` (Model `Account`) — Tài khoản truy cập hệ thống

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh duy nhất của tài khoản. |
| `code` | `VARCHAR(50)` · Unique, Not Null | Mã nhân viên / mã tài khoản nghiệp vụ. |
| `username` | `VARCHAR` · Unique, Not Null | Tên đăng nhập hệ thống. |
| `email` | `VARCHAR` · Unique, Not Null | Địa chỉ email duy nhất của tài khoản. |
| `name` | `VARCHAR` · Nullable | Họ tên hiển thị. |
| `password` | `VARCHAR` · Not Null | Chuỗi mật khẩu đã băm (tự chứa salt, đã bỏ cột `salt` riêng). |
| `avatar` | `VARCHAR` · Nullable | Đường dẫn ảnh đại diện. |
| `is_active` | `BOOLEAN` · Not Null, Default: `true` | Trạng thái kích hoạt tài khoản. |
| `must_change_password` | `BOOLEAN` · Not Null, Default: `false` | Đánh dấu buộc đổi mật khẩu ở lần đăng nhập kế tiếp (khi admin cấp mật khẩu tạm). |
| `is_all_warehouses` | `BOOLEAN` · Not Null, Default: `false` | Cho phép truy cập tất cả kho, bao gồm cả kho được tạo về sau. |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm tài khoản. |
| `created_at` | `TIMESTAMP` · Not Null, Default: `now()` | Thời điểm tạo bản ghi. |
| `updated_at` | `TIMESTAMP` · Not Null, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR` · Nullable | Người tạo bản ghi. |
| `updated_by` | `VARCHAR` · Nullable | Người cập nhật gần nhất. |

#### Bảng 2: `roles` (Model `Role`) — Danh mục vai trò

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh vai trò. |
| `code` | `VARCHAR(50)` · Unique, Not Null | Mã vai trò (VD: `ADMIN`, `OPERATOR`, ...). |
| `name` | `VARCHAR` · Not Null | Tên hiển thị vai trò. |
| `description` | `VARCHAR` · Nullable | Mô tả vai trò. |
| `created_at` | `TIMESTAMP` · Not Null, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Not Null, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR` · Nullable | Người cập nhật gần nhất. |

#### Bảng 3: `account_roles` (Model `AccountRole`) — Gán vai trò cho tài khoản

Ràng buộc bổ sung: `UNIQUE(account_id, role_id)`, `INDEX(role_id)`. Đã bỏ các cột `is_deleted`, `updated_at`, `updated_by` (thao tác gán/gỡ thực hiện trực tiếp).

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh bản ghi. |
| `account_id` | `VARCHAR` · Not Null, FK → `accounts.id` | Tài khoản được gán vai trò. |
| `role_id` | `VARCHAR` · Not Null, FK → `roles.id` | Vai trò được gán. |
| `created_at` | `TIMESTAMP` · Not Null, Default: `now()` | Thời điểm gán. |
| `created_by` | `VARCHAR` · Nullable | Người thực hiện gán. |

#### Bảng 4: `account_warehouses` (Model `AccountWarehouse`) — Phạm vi kho tài khoản được phép truy cập

Thay thế cho `account_role_warehouse` ở v9.2. Các vai trò của tài khoản áp dụng bình đẳng trên mọi kho được gán. Ràng buộc: `UNIQUE(account_id, warehouse_id)`, `INDEX(warehouse_id)`.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh bản ghi. |
| `account_id` | `VARCHAR` · Not Null, FK → `accounts.id` (`ON DELETE CASCADE`) | Tài khoản được cấp quyền vào kho. |
| `warehouse_id` | `VARCHAR` · Not Null, FK → `warehouses.id` (`ON DELETE CASCADE`) | Kho được phép thao tác. |
| `created_at` | `TIMESTAMP` · Not Null, Default: `now()` | Thời điểm gán. |
| `created_by` | `VARCHAR` · Nullable | Người gán. |

#### Bảng 5: `resources` (Model `Resource`) — Tài nguyên được bảo vệ

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh tài nguyên. |
| `name` | `VARCHAR` · Not Null | Tên hiển thị tài nguyên. |
| `code` | `VARCHAR` · Unique, Not Null | Mã tài nguyên duy nhất (VD: `WAREHOUSE`, `TRAY`, `MATERIAL`, ...). |
| `description` | `VARCHAR` · Nullable | Mô tả tài nguyên. |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm. |
| `created_at` | `TIMESTAMP` · Not Null, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Not Null, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR` · Nullable | Người cập nhật gần nhất. |

#### Bảng 6: `actions` (Model `Action`) — Hành động được phép thực hiện

Đã bỏ cột `group` so với v9.2 và thêm ràng buộc `UNIQUE` cho `code`.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh hành động. |
| `code` | `VARCHAR` · Unique, Not Null | Mã hành động (VD: `READ`, `CREATE`, `UPDATE`, `DELETE`). |
| `name` | `VARCHAR` · Not Null | Tên hiển thị hành động. |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm. |
| `created_at` | `TIMESTAMP` · Not Null, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Not Null, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR` · Nullable | Người cập nhật gần nhất. |

#### Bảng 7: `permissions` (Model `Permission`) — Quyền kết hợp tài nguyên và hành động

Ràng buộc bổ sung: `UNIQUE(resource_id, action_id)`, `INDEX(action_id)`.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh quyền. |
| `code` | `VARCHAR` · Unique, Not Null | Mã quyền chuẩn hóa (VD: `TRAY:READ`). |
| `resource_id` | `VARCHAR` · Not Null, FK → `resources.id` | Tham chiếu tài nguyên. |
| `action_id` | `VARCHAR` · Not Null, FK → `actions.id` | Tham chiếu hành động. |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm. |
| `created_at` | `TIMESTAMP` · Not Null, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Not Null, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR` · Nullable | Người cập nhật gần nhất. |

#### Bảng 8: `role_permissions` (Model `RolePermission`) — Gán quyền cho vai trò

Ràng buộc bổ sung: `UNIQUE(role_id, permission_id)`, `INDEX(permission_id)`. Đã bỏ `is_active`, `updated_at`, `updated_by`.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh bản ghi. |
| `role_id` | `VARCHAR` · Not Null, FK → `roles.id` | Vai trò được gán quyền. |
| `permission_id` | `VARCHAR` · Not Null, FK → `permissions.id` | Quyền được gán. |
| `created_at` | `TIMESTAMP` · Not Null, Default: `now()` | Thời điểm gán. |
| `created_by` | `VARCHAR` · Nullable | Người gán. |

#### Bảng 9: `menus` (Model `Menu`) — Cấu trúc cây menu giao diện

Hỗ trợ phân cấp cha–con qua self-relation `parent_id → menus.id`.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh mục menu. |
| `name` | `VARCHAR` · Not Null | Tên hiển thị trên thanh điều hướng. |
| `code` | `VARCHAR` · Unique, Not Null | Mã menu duy nhất. |
| `icon` | `VARCHAR` · Nullable | Tên icon hiển thị. |
| `parent_id` | `VARCHAR` · Nullable, FK → `menus.id` | Menu cha (NULL nếu là mục gốc). |
| `path` | `VARCHAR` · Nullable | Đường dẫn route trên frontend. |
| `level` | `INTEGER` · Nullable | Cấp độ phân cấp menu (level 1 mang quyền kiểm soát hiển thị). |
| `order_number` | `INTEGER` · Nullable | Thứ tự sắp xếp hiển thị. |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm. |
| `created_at` | `TIMESTAMP` · Not Null, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Not Null, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR` · Nullable | Người cập nhật gần nhất. |

#### Bảng 10: `menu_permissions` (Model `MenuPermission`) — Kiểm soát quyền hiển thị menu

Ràng buộc bổ sung: `UNIQUE(menu_id, permission_id)`, `INDEX(permission_id)`. Đã bỏ `is_deleted`, `updated_at`, `updated_by`.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh bản ghi. |
| `menu_id` | `VARCHAR` · Not Null, FK → `menus.id` | Tham chiếu menu. |
| `permission_id` | `VARCHAR` · Not Null, FK → `permissions.id` | Quyền cần có để thấy menu. |
| `created_at` | `TIMESTAMP` · Not Null, Default: `now()` | Thời điểm gán. |
| `created_by` | `VARCHAR` · Nullable | Người gán. |

#### Bảng 11: `revoked_tokens` (Model `RevokedToken`) — Danh sách JWT token đã bị thu hồi *(MỚI)*

Dùng để vô hiệu hóa access/refresh token khi người dùng đăng xuất hoặc bị thu hồi phiên trước thời hạn. Ràng buộc: `INDEX(expiresAt)` phục vụ dọn dẹp token hết hạn.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `hash` | `VARCHAR` · PK, Not Null | Giá trị băm (hash) của JWT token đã thu hồi. |
| `expiresAt` | `TIMESTAMPTZ` · Not Null | Thời điểm token hết hạn tự nhiên để tự động dọn rác. |

---

### 2.2 PHÂN VÙNG 2: CẤU TRÚC KHO, BẢN ĐỒ 2D THỐNG NHẤT VÀ VỊ TRÍ (8 bảng)

Các bảng trong nhóm: `warehouses`, `warehouse_elevations`, `towers`, `zone_types`, `zones`, `direction_groups`, `nodes`, `locations`.
*(Đã gỡ bỏ hoàn toàn `warehouse_floors`, `tower_floors` và `buffer_areas`.)*

#### Bảng 12: `warehouses` (Model `Warehouse`) — Thông tin kho và thống kê tổng quan

Đã bỏ các cột cũ không dùng: `warehouse_role`, `workshop_code`, `manager_code`, `number_floor`, `row`, `column`, `config`. Ràng buộc: `INDEX(is_deleted, status)`.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh kho. |
| `code` | `VARCHAR(100)` · Unique, Not Null | Mã kho duy nhất. |
| `name` | `VARCHAR(255)` · Not Null | Tên kho. |
| `status` | `VARCHAR(32)` · Not Null, Default: `NEW` | Trạng thái kho: `NEW \| ACTIVE \| INACTIVE`. |
| `warehouse_type` | `VARCHAR(32)` · Not Null, Default: `MANUAL` | Chế độ vận hành kho: `MANUAL \| AUTOMATED`. |
| `number_tower` | `SMALLINT` · Not Null, Default: `0` | Số lượng Tower vật lý thực sự đang hoạt động trong kho. |
| `total_position` | `INTEGER` · Not Null, Default: `0` | Tổng số `Location` lưu trữ đang hoạt động (không tính diện tích lưới). |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm. |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Nullable, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR(255)` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR(255)` · Nullable | Người cập nhật gần nhất. |

#### Bảng 13: `warehouse_elevations` (Model `WarehouseElevation`) — Lưới 2D thống nhất toàn kho *(MỚI)*

Quan hệ 1-1 với `warehouses`. Lưu kích thước lưới tọa độ 2D chung duy nhất cho toàn kho (gồm các Tower dựng theo mặt cắt dọc và khu vực mặt sàn Floor). Ràng buộc SQL: `CHECK (rows >= 1 AND columns >= 1 AND cell_size > 0)`.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `warehouse_id` | `VARCHAR` · PK, Not Null, FK → `warehouses.id` (`ON DELETE CASCADE`) | Khóa chính kiêm khóa ngoại tham chiếu 1-1 đến kho. |
| `rows` | `INTEGER` · Not Null | Tổng số hàng của lưới 2D. |
| `columns` | `INTEGER` · Not Null | Tổng số cột của lưới 2D. |
| `cell_size` | `DECIMAL(5,2)` · Not Null, Default: `1.0` | Kích thước ô lưới minh họa (tỷ lệ hiển thị). |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Nullable, `@updatedAt` | Thời điểm cập nhật gần nhất. |

#### Bảng 14: `towers` (Model `Tower`) — Danh mục tháp kệ vật lý

Chỉ lưu các tháp kệ vật lý thực sự (`M1`, `M2`, ...), không dùng để đại diện mặt sàn (đã xóa `tower_type` và dữ liệu `__SHARED_FLOOR__`).
Ràng buộc: `UNIQUE(warehouse_id, id)`, `INDEX(warehouse_id, is_deleted)`, và Partial Unique SQL `uq_towers_warehouse_code_live ON (warehouse_id, code) WHERE NOT is_deleted`.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh tháp. |
| `code` | `VARCHAR(100)` · Not Null | Mã tháp (duy nhất trong kho với bản ghi chưa xóa). |
| `name` | `VARCHAR(255)` · Not Null | Tên hiển thị tháp. |
| `warehouse_id` | `VARCHAR` · Not Null, FK → `warehouses.id` (`ON DELETE CASCADE`) | Kho chứa tháp. |
| `tower_order` | `INTEGER` · Nullable, Default: `1` | Thứ tự sắp xếp tháp. |
| `status` | `VARCHAR(32)` · Not Null, Default: `NEW` | Trạng thái tháp: `NEW \| ACTIVE \| INACTIVE`. |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm. |
| `plc_ip_address` | `VARCHAR(50)` · Nullable | Địa chỉ IP PLC điều khiển thang nâng của tháp. |
| `max_capacity_kg` | `DECIMAL(12,2)` · Nullable | Tải trọng tối đa an toàn (kg), hiện được kiểm tra khi xác nhận nhập khay vào ô thuộc tháp. |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Nullable, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR(255)` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR(255)` · Nullable | Người cập nhật gần nhất. |

#### Bảng 15: `zone_types` (Model `Zone_type`) — Danh mục loại khu vực chức năng

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh loại khu vực. |
| `code` | `VARCHAR(50)` · Unique, Not Null | Mã loại khu vực: `STORAGE`, `LIFTER`, `INBOUND`, `OUTBOUND`, `MOVING`, `WAITING`, `BUFFER`, `CHARGING`, ... |
| `name` | `VARCHAR(255)` · Not Null | Tên hiển thị loại khu vực. |
| `image` | `VARCHAR(100)` · Nullable | Đường dẫn ảnh/biểu tượng minh họa. |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm. |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Nullable, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR(255)` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR(255)` · Nullable | Người cập nhật gần nhất. |

#### Bảng 16: `zones` (Model `Zone`) — Khu vực chức năng trên lưới (Tower / Floor)

Đã gỡ `tower_floor_id`, `buffer_area_id`, `inbound_direction_x`, `inbound_direction_y`. Thay bằng `warehouse_id`, `zone_scope`, `tower_id` (nullable).
Ràng buộc SQL:
- `CHECK ((zone_scope = 'TOWER' AND tower_id IS NOT NULL) OR (zone_scope = 'FLOOR' AND tower_id IS NULL))`
- Partial Unique: `uq_zones_warehouse_code_live ON (warehouse_id, code) WHERE NOT is_deleted`
- Indexes: `(warehouse_id, zone_scope, is_deleted)`, `(tower_id, is_deleted)`, `(category_id)`.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh khu vực. |
| `warehouse_id` | `VARCHAR(255)` · Not Null, FK → `warehouses.id` (`ON DELETE CASCADE`) | Kho sở hữu khu vực. |
| `zone_scope` | `VARCHAR(32)` · Not Null, Default: `TOWER` | Phạm vi khu vực: `TOWER \| FLOOR`. |
| `tower_id` | `VARCHAR(255)` · Nullable, FK → `towers.id` (`ON DELETE CASCADE`) | Tháp sở hữu (bắt buộc khi `zone_scope = 'TOWER'`, NULL khi `FLOOR`). |
| `zone_type_id` | `VARCHAR` · Not Null, FK → `zone_types.id` | Loại chức năng của khu vực. |
| `category_id` | `VARCHAR` · Nullable, FK → `material_grades.id` | Mác thép gợi ý/phân loại ưu tiên cho khu vực (nếu có). |
| `code` | `VARCHAR(100)` · Not Null | Mã khu vực (duy nhất trong kho khi chưa xóa). |
| `name` | `VARCHAR(255)` · Not Null | Tên khu vực. |
| `description` | `VARCHAR(255)` · Nullable | Mô tả khu vực. |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm. |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Nullable, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR(255)` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR(255)` · Nullable | Người cập nhật gần nhất. |

#### Bảng 17: `direction_groups` (Model `Direction_group`) — Nhóm hướng đi được phép trên node *(MỚI)*

Chuẩn hóa tập hướng di chuyển 4 chiều theo thứ tự cố định **Trên, Phải, Dưới, Trái** (`UP, RIGHT, DOWN, LEFT`), biểu diễn bằng chuỗi mask 4 ký tự (VD: `1010`).

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh nhóm hướng. |
| `code` | `VARCHAR(100)` · Unique, Not Null | Mã nhóm hướng duy nhất. |
| `name` | `VARCHAR(255)` · Not Null | Tên hiển thị nhóm hướng. |
| `neighbor_mask` | `VARCHAR(255)` · Nullable | Mặt nạ hướng đi chuẩn hóa (VD: `1010` cho phép lên & xuống; `0000` không nối hướng nào). |
| `image` | `VARCHAR(255)` · Nullable | Ảnh/icon mũi tên minh họa. |
| `description` | `TEXT` · Nullable | Mô tả chi tiết. |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm. |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Nullable, `@updatedAt` | Thời điểm cập nhật gần nhất. |

#### Bảng 18: `nodes` (Model `Node`) — Ô tọa độ `(x, y)` trên lưới 2D toàn kho

Đã gỡ `tower_floor_id`, `buffer_area_id`, `z`. Bổ sung `warehouse_id`, `tower_id`, `node_type`, `point_type`, `direction_group_id`, `side_code`, `level_number`.
Ràng buộc SQL:
- `CHECK (x >= 1 AND y >= 1)`
- `CHECK ((node_type = 'TOWER' AND tower_id IS NOT NULL) OR (node_type = 'FLOOR' AND tower_id IS NULL))`
- Partial Unique: `uq_nodes_warehouse_xy_live ON (warehouse_id, x, y) WHERE NOT is_deleted`
- Partial Unique địa chỉ tháp: `nodes_live_tower_address_key ON (tower_id, side_code, level_number) WHERE NOT is_deleted AND is_storage AND tower_id IS NOT NULL AND side_code IS NOT NULL AND level_number IS NOT NULL`
- Indexes: `(warehouse_id, node_type, is_deleted)`, `(tower_id, is_deleted)`, `(zone_id)`, `(code)`, `(qrcode)`.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh node. |
| `warehouse_id` | `VARCHAR(255)` · Not Null, FK → `warehouses.id` (`ON DELETE CASCADE`) | Kho sở hữu node. |
| `tower_id` | `VARCHAR(255)` · Nullable, FK → `towers.id` (`ON DELETE CASCADE`) | Tháp chứa node (NULL nếu thuộc `FLOOR`). |
| `node_type` | `VARCHAR(32)` · Not Null, Default: `TOWER` | Phạm vi node: `TOWER \| FLOOR`. |
| `point_type` | `VARCHAR(32)` · Nullable | Loại điểm chức năng: `STORAGE \| LIFTER \| HANDOFF \| ROUTE \| WAIT`. |
| `zone_id` | `VARCHAR` · Nullable, FK → `zones.id` (`ON DELETE SET NULL`) | Khu vực chức năng chứa node. |
| `direction_group_id` | `VARCHAR` · Nullable, FK → `direction_groups.id` (`ON DELETE SET NULL`) | Nhóm hướng di chuyển được phép đi tiếp từ node này. |
| `code` | `VARCHAR(100)` · Not Null | Mã node. |
| `name` | `VARCHAR(255)` · Not Null | Tên hiển thị node. |
| `x` | `INTEGER` · Not Null | Tọa độ cột 1-based trên lưới 2D toàn kho. |
| `y` | `INTEGER` · Not Null | Tọa độ hàng 1-based trên lưới 2D toàn kho. |
| `is_storage` | `BOOLEAN` · Not Null, Default: `false` | Đánh dấu node có phải ô lưu trữ tạo `Location` hay không. |
| `side_code` | `VARCHAR(32)` · Nullable | Địa chỉ nghiệp vụ: bên chứa trong tháp (VD: `L`, `R`, `A`, `B`). |
| `level_number` | `INTEGER` · Nullable | Địa chỉ nghiệp vụ: mức cao trong tháp (1-based). |
| `qrcode` | `VARCHAR(255)` · Nullable | Mã QR gắn trên node (đồng bộ với `Location` khi cập nhật). |
| `value` | `JSONB` · Nullable | Giá trị cấu hình / mã điều phối PLC (VD: `"PLC-L05"` hoặc object JSON). |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm. |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Nullable, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR(255)` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR(255)` · Nullable | Người cập nhật gần nhất. |

#### Bảng 19: `locations` (Model `Location`) — Vị trí lưu trữ khay thực tế (1-1 với Node)

Đã gỡ các cột cũ: `capacity`, `spot_number`, `value`, `x`, `y`, `z`, `slot_height_mm`, `max_weight_kg`, `buffer_area_id`. Bổ sung `warehouse_id`, `location_scope`, `tower_id`, `side_code`, `level_number`, và đặt `node_id` là `UNIQUE` (1-1 với `nodes`).
Ràng buộc SQL:
- `CHECK ((location_scope = 'TOWER' AND tower_id IS NOT NULL AND side_code IS NOT NULL AND level_number >= 1) OR (location_scope = 'FLOOR' AND tower_id IS NULL))`
- Partial Unique: `uq_locations_warehouse_code_live ON (warehouse_id, code) WHERE NOT is_deleted`
- Partial Unique địa chỉ tháp: `uq_locations_tower_address_live ON (tower_id, side_code, level_number) WHERE NOT is_deleted AND location_scope = 'TOWER'`
- Indexes: `(warehouse_id, location_scope, is_deleted, status, is_occupied)`, `(tower_id, is_deleted)`, `(zone_id)`, `(code)`.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh vị trí. |
| `warehouse_id` | `VARCHAR(255)` · Not Null, FK → `warehouses.id` (`ON DELETE CASCADE`) | Kho sở hữu vị trí. |
| `location_scope` | `VARCHAR(32)` · Not Null, Default: `TOWER` | Phạm vi vị trí: `TOWER \| FLOOR`. |
| `tower_id` | `VARCHAR(255)` · Nullable, FK → `towers.id` (`ON DELETE CASCADE`) | Tháp chứa vị trí (bắt buộc khi `TOWER`, NULL khi `FLOOR`). |
| `zone_id` | `VARCHAR` · Not Null, FK → `zones.id` (`ON DELETE CASCADE`) | Khu vực chứa vị trí. |
| `node_id` | `VARCHAR` · Unique, Not Null, FK → `nodes.id` (`ON DELETE CASCADE`) | Node 1-1 tương ứng trên bản đồ 2D/3D. |
| `code` | `VARCHAR(100)` · Not Null | Mã vị trí duy nhất trong kho (khi chưa xóa). |
| `name` | `VARCHAR(255)` · Nullable | Tên hiển thị vị trí. |
| `location_type` | `VARCHAR(32)` · Not Null, Default: `STORAGE` | Loại vị trí: `STORAGE` (ô lưu trữ trong tháp) \| `TEMPORARY` (vị trí lưu trữ tạm trên mặt sàn). |
| `side_code` | `VARCHAR(32)` · Nullable | Địa chỉ bên chứa (đồng bộ từ `Node`, bắt buộc khi `TOWER`). |
| `level_number` | `INTEGER` · Nullable | Địa chỉ mức cao (đồng bộ từ `Node`, `>= 1` khi `TOWER`). |
| `qrcode` | `VARCHAR(255)` · Nullable | Mã QR của vị trí. |
| `status` | `SMALLINT` · Not Null, Default: `1` | Trạng thái khả dụng của ô (`1` = sẵn sàng sử dụng). |
| `is_occupied` | `BOOLEAN` · Not Null, Default: `false` | Đánh dấu vị trí hiện đang có khay chiếm chỗ. |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm. |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Nullable, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR(255)` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR(255)` · Nullable | Người cập nhật gần nhất. |

---

### 2.3 PHÂN VÙNG 3: DANH MỤC VẬT LIỆU VÀ QUY CÁCH (3 bảng)

Các bảng trong nhóm: `material_grades`, `materials`, `material_specifications`.

#### Bảng 20: `material_grades` (Model `Material_grade`) — Danh mục mác thép / chủng loại vật liệu

Đã bỏ `density_g_cm3` và `is_active`; bổ sung `is_deleted` (soft-delete). Liên kết thêm với `zones.category_id` để phân loại khu vực theo mác thép.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh mác thép. |
| `code` | `VARCHAR(80)` · Unique, Not Null | Mã vật liệu / mác thép: `SAPH440 PO`, `SS400`, `SUS304`, `Q345B`, `Hardox`, ... |
| `name` | `VARCHAR(255)` · Nullable | Tên hiển thị mác thép. |
| `description` | `TEXT` · Nullable | Mô tả chi tiết. |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm. |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Nullable, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR(255)` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR(255)` · Nullable | Người cập nhật gần nhất. |

#### Bảng 21: `materials` (Model `Material`) — Mã vật tư và kích thước chung dài × rộng

Đã bỏ `is_active` (dùng `is_deleted`). Thông tin chiều dài/rộng khai báo một lần cho nhiều quy cách độ dày.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh vật tư. |
| `code` | `VARCHAR(255)` · Unique, Not Null | Mã vật tư (VD: `VT-SS400-1500X3000`). |
| `name` | `VARCHAR(255)` · Not Null | Tên vật tư chung (không gồm độ dày). |
| `material_grade_id` | `VARCHAR(255)` · Not Null, FK → `material_grades.id` | Mác thép của vật tư. |
| `width_mm` | `DECIMAL(8,2)` · Not Null | Chiều rộng tấm (mm). |
| `length_mm` | `DECIMAL(8,2)` · Not Null | Chiều dài tấm (mm). |
| `storage_duration_days` | `INTEGER` · Nullable | Thời gian lưu kho tối đa khuyến nghị (ngày). |
| `is_frequently_used` | `BOOLEAN` · Not Null, Default: `false` | Đánh dấu vật tư sử dụng thường xuyên. |
| `description` | `TEXT` · Nullable | Mô tả bổ sung. |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm. |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Nullable, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR(255)` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR(255)` · Nullable | Người cập nhật gần nhất. |

#### Bảng 22: `material_specifications` (Model `Material_specification`) — Quy cách độ dày và định mức theo vật tư

Đã bổ sung cột `max_sheets_per_tray` và ràng buộc `UNIQUE(material_id, thickness_mm)` (`uq_material_specifications_material_thickness`).

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh quy cách. |
| `material_id` | `VARCHAR(255)` · Not Null, FK → `materials.id` | Vật tư cha. |
| `thickness_mm` | `DECIMAL(8,2)` · Not Null | Độ dày tấm (mm). Duy nhất trong phạm vi một `material_id`. |
| `weight_per_sheet_kg` | `DECIMAL(10,3)` · Not Null | Khối lượng 1 tấm (kg), nhập theo định mức hoặc cân thực tế. |
| `max_sheets_per_tray` | `INTEGER` · Nullable | Số tấm tối đa cho phép xếp trên một khay đối với quy cách này. |
| `note` | `TEXT` · Nullable | Ghi chú quy cách. |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm quy cách độ dày. |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Nullable, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR(255)` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR(255)` · Nullable | Người cập nhật gần nhất. |

---

### 2.4 PHÂN VÙNG 4: QUẢN LÝ KHAY, TỒN KHO VÀ PHÔI THỪA (5 bảng)

Các bảng trong nhóm: `tray_types`, `trays`, `tray_stock_transactions`, `sheet_remnants`, `tray_movements`.

#### Bảng 23: `tray_types` (Model `Tray_type`) — Danh mục loại khay, kích thước và tải trọng

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh loại khay. |
| `code` | `VARCHAR(50)` · Unique, Not Null | Mã loại khay (VD: `STANDARD_1530`). |
| `name` | `VARCHAR(255)` · Not Null | Tên hiển thị loại khay. |
| `width_mm` | `DECIMAL(8,2)` · Not Null | Chiều rộng hữu ích của khay (mm); dùng kiểm tra `material.width_mm <= tray_type.width_mm`. |
| `length_mm` | `DECIMAL(8,2)` · Not Null | Chiều dài hữu ích của khay (mm); dùng kiểm tra `material.length_mm <= tray_type.length_mm`. |
| `tare_weight_kg` | `DECIMAL(10,2)` · Not Null, Default: `450.00` | Tự trọng khay rỗng (kg). |
| `max_payload_kg` | `DECIMAL(10,2)` · Not Null, Default: `3000.00` | Tải trọng hàng tối đa trên khay (kg, chưa gồm tự trọng khay). |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Nullable, `@updatedAt` | Thời điểm cập nhật gần nhất. |

#### Bảng 24: `trays` (Model `Tray`) — Từng khay vật lý kèm tồn kho hiện tại

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh khay. |
| `tray_code` | `VARCHAR(255)` · Unique, Not Null | Mã khay vật lý (tự chuẩn hóa viết hoa, VD: `TRAY-01`). |
| `tray_type_id` | `VARCHAR(255)` · Not Null, FK → `tray_types.id` | Loại khay. |
| `warehouse_id` | `VARCHAR(255)` · Not Null, FK → `warehouses.id` | Kho quản lý khay. |
| `location_id` | `VARCHAR(255)` · Unique, Nullable, FK → `locations.id` | Vị trí hiện tại (`UNIQUE`: tối đa 1 khay/vị trí; `NULL` = khay đang ở ngoài chưa đặt vào vị trí nào). |
| `material_specification_id` | `VARCHAR(255)` · Not Null, FK → `material_specifications.id` | Quy cách vật tư gắn cố định cho khay ngay lúc tạo. Chỉ đổi được khi `total_sheets = 0` và không có phôi thừa hoạt động. |
| `status` | `VARCHAR(50)` · Not Null, Default: `IDLE` | Trạng thái vận hành: `IDLE \| IN_TRANSIT \| LOCKED`. Trạng thái rỗng suy ra từ `total_sheets = 0`. |
| `total_sheets` | `INTEGER` · Not Null, Default: `0` | Số tấm nguyên hiện có (nguồn tồn duy nhất); `0` = khay rỗng. |
| `current_weight_kg` | `DECIMAL(10,2)` · Not Null, Default: `0.00` | Khối lượng hàng nguyên tấm hiện tại (kg, chỉ tính hàng). |
| `is_deleted` | `BOOLEAN` · Not Null, Default: `false` | Cờ xóa mềm khay (giữ lịch sử giao dịch/lệnh). |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Nullable, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR(255)` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR(255)` · Nullable | Người cập nhật gần nhất. |

#### Bảng 25: `tray_stock_transactions` (Model `Tray_stock_transaction`) — Sổ giao dịch biến động tồn kho

Đã bỏ cột `stock_picking_item_id` (do không còn bảng `stock_picking_items`).

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh giao dịch. |
| `tray_id` | `VARCHAR(255)` · Not Null, FK → `trays.id` | Khay phát sinh biến động. |
| `material_specification_id` | `VARCHAR(255)` · Not Null, FK → `material_specifications.id` | Quy cách vật tư của giao dịch. |
| `txn_type` | `VARCHAR(20)` · Not Null | Loại giao dịch: `INBOUND \| OUTBOUND \| CUT_CONSUME \| ADJUST \| TRANSFER`. |
| `delta_sheets` | `INTEGER` · Not Null | Số tấm thay đổi (`+` nhập / `-` xuất). |
| `delta_weight_kg` | `DECIMAL(10,2)` · Not Null | Khối lượng thay đổi (kg). |
| `job_id` | `VARCHAR(255)` · Nullable, FK → `jobs.id` | Công việc điều phối liên quan (nếu có). |
| `note` | `TEXT` · Nullable | Ghi chú giao dịch. |
| `created_by` | `VARCHAR(255)` · Nullable | Người thực hiện. |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm ghi nhận giao dịch. |
| `heat_number` | `VARCHAR(100)` · Nullable | Mã mẻ luyện (Heat No) gắn theo giao dịch nhập. |
| `bundle_code` | `VARCHAR(100)` · Nullable | Mã bó thép gắn theo giao dịch nhập. |
| `production_order_code` | `VARCHAR(100)` · Nullable | Mã lệnh sản xuất (LSX) gắn theo giao dịch. |
| `manufacturing_date` | `TIMESTAMP` · Nullable | Ngày sản xuất theo giao dịch nhập. |
| `qr_payload` | `TEXT` · Nullable | Dữ liệu QR nguyên bản quét được lúc nhập. |

#### Bảng 26: `sheet_remnants` (Model `Sheet_remnant`) — Phôi thừa sau gia công

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh phôi thừa. |
| `tray_id` | `VARCHAR(255)` · Not Null, FK → `trays.id` | Khay chứa phôi thừa. |
| `material_specification_id` | `VARCHAR(255)` · Not Null, FK → `material_specifications.id` | Quy cách phôi (phải khớp quy cách của khay chứa). |
| `source_job_id` | `VARCHAR(255)` · Nullable, FK → `jobs.id` | Công việc cắt laser sinh ra phôi. |
| `remnant_code` | `VARCHAR(255)` · Unique, Not Null | Mã định danh phôi thừa. |
| `width_mm` | `DECIMAL(8,2)` · Not Null | Chiều rộng phôi (mm). |
| `length_mm` | `DECIMAL(8,2)` · Not Null | Chiều dài phôi (mm). |
| `estimated_weight_kg` | `DECIMAL(10,2)` · Nullable | Khối lượng ước tính (kg). |
| `dxf_file_url` | `VARCHAR(255)` · Nullable | Đường dẫn bản vẽ CAD/DXF của phôi. |
| `status` | `VARCHAR(20)` · Not Null, Default: `AVAILABLE` | Trạng thái phôi: `AVAILABLE \| SCRAPPED`. |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm ghi nhận. |
| `created_by` | `VARCHAR(255)` · Nullable | Người tạo. |

#### Bảng 27: `tray_movements` (Model `Tray_movement`) — Lịch sử di chuyển khay giữa các vị trí

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh lượt di chuyển. |
| `tray_id` | `VARCHAR(255)` · Not Null, FK → `trays.id` | Khay được di chuyển. |
| `job_id` | `VARCHAR(255)` · Nullable, FK → `jobs.id` | Công việc điều phối phát sinh lượt di chuyển. |
| `from_location_id` | `VARCHAR(255)` · Nullable, FK → `locations.id` | Vị trí nguồn (`NULL` khi nhập khay từ ngoài vào vị trí). |
| `to_location_id` | `VARCHAR(255)` · Nullable, FK → `locations.id` | Vị trí đích (`NULL` khi xuất khay ra khỏi vị trí). |
| `status` | `VARCHAR(40)` · Not Null, Default: `PENDING` | Trạng thái di chuyển: `PENDING \| IN_TRANSIT \| COMPLETED \| FAILED`. |
| `started_at` | `TIMESTAMP` · Nullable | Thời điểm bắt đầu vận chuyển. |
| `completed_at` | `TIMESTAMP` · Nullable | Thời điểm hoàn tất di chuyển. |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo bản ghi. |
| `note` | `TEXT` · Nullable | Ghi chú / mô tả lỗi (nếu có). |

---

### 2.5 PHÂN VÙNG 5: ĐIỀU PHỐI CÔNG VIỆC VÀ THÔNG BÁO (2 bảng)

Các bảng trong nhóm: `jobs`, `notifications`.
*(Đã gỡ bỏ toàn bộ 5 bảng `customers`, `stock_pickings`, `stock_picking_items`, `stock_picking_rejections`, `stock_picking_attachments` so với v9.2.)*

#### Bảng 28: `jobs` (Model `Job`) — Công việc điều phối và thực hiện trong kho

Đã bỏ `stock_picking_id`, `priority`, `execution_mode`, `input`, `note`, `is_deleted`, `station_code`, `error_code`, `external_wcs_job_id`. Ràng buộc: `INDEX(warehouse_id, job_type, created_at)`, `INDEX(warehouse_id, status)`. Trong luồng `confirm`, `id` có thể nhận từ `request_id` của client để bảo đảm idempotency. Bảng bất biến (không xóa cứng/mềm, chỉ hủy bằng `status = CANCELLED`).

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh công việc (hỗ trợ dùng `request_id` làm khóa idempotency). |
| `code` | `VARCHAR(255)` · Unique, Not Null | Mã công việc (tự sinh theo dạng `JOB-IN-YYMMDD-0001` / `JOB-OUT-YYMMDD-0001` nếu không truyền). |
| `job_type` | `VARCHAR(50)` · Not Null | Loại công việc: `INBOUND \| OUTBOUND \| TRANSFER \| COUNT`. |
| `status` | `VARCHAR(50)` · Not Null, Default: `PENDING` | Trạng thái: `PENDING \| RUNNING \| COMPLETED \| FAILED \| CANCELLED`. |
| `warehouse_id` | `VARCHAR` · Not Null, FK → `warehouses.id` (`ON DELETE RESTRICT`) | Kho thực hiện công việc. |
| `tray_id` | `VARCHAR(255)` · Nullable, FK → `trays.id` | Khay liên quan đến công việc. |
| `from_location_id` | `VARCHAR` · Nullable, FK → `locations.id` | Vị trí nguồn. |
| `to_location_id` | `VARCHAR` · Nullable, FK → `locations.id` | Vị trí đích. |
| `finished_at` | `TIMESTAMP` · Nullable | Thời điểm hoàn tất công việc. |
| `created_at` | `TIMESTAMP` · Not Null, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Not Null, `@updatedAt` | Thời điểm cập nhật gần nhất. |
| `created_by` | `VARCHAR(255)` · Nullable | Người tạo. |
| `updated_by` | `VARCHAR(255)` · Nullable | Người cập nhật gần nhất. |

#### Bảng 29: `notifications` (Model `Notification`) — Thông báo hệ thống

Đổi giá trị mặc định `category` từ `STOCK_PICKING` sang `GENERAL`. Xóa cứng khi user xóa. Indexes: `(user_id, is_read)`, `(warehouse_id)`, `(created_at)`.

| Field | Kiểu dữ liệu / ràng buộc | Mô tả chức năng |
| --- | --- | --- |
| `id` | `VARCHAR` · PK, Not Null, Default: `uuid()` | Định danh thông báo. |
| `user_id` | `VARCHAR(255)` · Not Null | ID tài khoản nhận thông báo (không FK cứng). |
| `warehouse_id` | `VARCHAR(255)` · Nullable | Kho liên quan đến thông báo (không FK cứng). |
| `title` | `VARCHAR(255)` · Not Null | Tiêu đề thông báo. |
| `content` | `TEXT` · Not Null | Nội dung thông báo. |
| `type` | `VARCHAR(50)` · Not Null, Default: `INFO` | Mức độ: `SUCCESS \| WARNING \| ERROR \| INFO`. |
| `category` | `VARCHAR(50)` · Nullable, Default: `GENERAL` | Phân nhóm thông báo (mặc định `GENERAL`). |
| `ref_type` | `VARCHAR(50)` · Nullable | Loại đối tượng tham chiếu (VD: `JOB`, `TRAY`). |
| `ref_id` | `VARCHAR(255)` · Nullable | ID đối tượng tham chiếu. |
| `ref_code` | `VARCHAR(255)` · Nullable | Mã đối tượng tham chiếu. |
| `is_read` | `BOOLEAN` · Not Null, Default: `false` | Trạng thái đã đọc. |
| `created_at` | `TIMESTAMP` · Nullable, Default: `now()` | Thời điểm tạo. |
| `updated_at` | `TIMESTAMP` · Nullable, `@updatedAt` | Thời điểm cập nhật gần nhất. |

---

## 3. Quan hệ dữ liệu và ràng buộc liên bảng

Schema Prisma hiện tại có **45 quan hệ khóa ngoại (FK)** (giảm từ 54 ở v9.2 sau khi dọn các bảng tầng, buffer và phiếu xuất):

| # | Bảng / trường nguồn | Bảng / trường đích | Cardinality | Hành vi xóa (`onDelete`) |
| :-: | --- | --- | --- | --- |
| 1 | `account_roles.account_id` | `accounts.id` | `many_to_one` | Restrict (mặc định) |
| 2 | `account_roles.role_id` | `roles.id` | `many_to_one` | Restrict |
| 3 | `account_warehouses.account_id` | `accounts.id` | `many_to_one` | `Cascade` |
| 4 | `account_warehouses.warehouse_id` | `warehouses.id` | `many_to_one` | `Cascade` |
| 5 | `permissions.resource_id` | `resources.id` | `many_to_one` | Restrict |
| 6 | `permissions.action_id` | `actions.id` | `many_to_one` | Restrict |
| 7 | `role_permissions.role_id` | `roles.id` | `many_to_one` | Restrict |
| 8 | `role_permissions.permission_id` | `permissions.id` | `many_to_one` | Restrict |
| 9 | `menus.parent_id` | `menus.id` | `many_to_one` | SetNull / Restrict |
| 10 | `menu_permissions.menu_id` | `menus.id` | `many_to_one` | Restrict |
| 11 | `menu_permissions.permission_id` | `permissions.id` | `many_to_one` | Restrict |
| 12 | `warehouse_elevations.warehouse_id` | `warehouses.id` | `one_to_one` | `Cascade` |
| 13 | `towers.warehouse_id` | `warehouses.id` | `many_to_one` | `Cascade` |
| 14 | `zones.warehouse_id` | `warehouses.id` | `many_to_one` | `Cascade` |
| 15 | `zones.tower_id` | `towers.id` | `many_to_one` | `Cascade` (nullable) |
| 16 | `zones.zone_type_id` | `zone_types.id` | `many_to_one` | Restrict |
| 17 | `zones.category_id` | `material_grades.id` | `many_to_one` | SetNull / Restrict (nullable) |
| 18 | `nodes.warehouse_id` | `warehouses.id` | `many_to_one` | `Cascade` |
| 19 | `nodes.tower_id` | `towers.id` | `many_to_one` | `Cascade` (nullable) |
| 20 | `nodes.zone_id` | `zones.id` | `many_to_one` | `SetNull` (nullable) |
| 21 | `nodes.direction_group_id` | `direction_groups.id` | `many_to_one` | `SetNull` (nullable) |
| 22 | `locations.warehouse_id` | `warehouses.id` | `many_to_one` | `Cascade` |
| 23 | `locations.tower_id` | `towers.id` | `many_to_one` | `Cascade` (nullable) |
| 24 | `locations.zone_id` | `zones.id` | `many_to_one` | `Cascade` |
| 25 | `locations.node_id` | `nodes.id` | `one_to_one` | `Cascade` |
| 26 | `materials.material_grade_id` | `material_grades.id` | `many_to_one` | Restrict |
| 27 | `material_specifications.material_id` | `materials.id` | `many_to_one` | Restrict |
| 28 | `trays.tray_type_id` | `tray_types.id` | `many_to_one` | Restrict |
| 29 | `trays.warehouse_id` | `warehouses.id` | `many_to_one` | Restrict |
| 30 | `trays.location_id` | `locations.id` | `one_to_one` | SetNull / Restrict (nullable) |
| 31 | `trays.material_specification_id` | `material_specifications.id` | `many_to_one` | Restrict |
| 32 | `sheet_remnants.tray_id` | `trays.id` | `many_to_one` | Restrict |
| 33 | `sheet_remnants.material_specification_id` | `material_specifications.id` | `many_to_one` | Restrict |
| 34 | `sheet_remnants.source_job_id` | `jobs.id` | `many_to_one` | SetNull / Restrict (nullable) |
| 35 | `tray_movements.tray_id` | `trays.id` | `many_to_one` | Restrict |
| 36 | `tray_movements.job_id` | `jobs.id` | `many_to_one` | SetNull / Restrict (nullable) |
| 37 | `tray_movements.from_location_id` | `locations.id` | `many_to_one` | SetNull / Restrict (nullable) |
| 38 | `tray_movements.to_location_id` | `locations.id` | `many_to_one` | SetNull / Restrict (nullable) |
| 39 | `tray_stock_transactions.tray_id` | `trays.id` | `many_to_one` | Restrict |
| 40 | `tray_stock_transactions.material_specification_id` | `material_specifications.id` | `many_to_one` | Restrict |
| 41 | `tray_stock_transactions.job_id` | `jobs.id` | `many_to_one` | SetNull / Restrict (nullable) |
| 42 | `jobs.warehouse_id` | `warehouses.id` | `many_to_one` | `Cascade` |
| 43 | `jobs.tray_id` | `trays.id` | `many_to_one` | SetNull / Restrict (nullable) |
| 44 | `jobs.from_location_id` | `locations.id` | `many_to_one` | SetNull / Restrict (nullable) |
| 45 | `jobs.to_location_id` | `locations.id` | `many_to_one` | SetNull / Restrict (nullable) |

---

## 4. Luồng nghiệp vụ đã triển khai trong codebase

### 4.1 Cấu hình kho & bản đồ 2D/3D (Module kho → Khu vực → Vị trí)
1. Tạo `warehouses` và khai báo kích thước lưới chung tại `warehouse_elevations` (`rows`, `columns`, `cell_size`).
2. Khai báo vùng các tháp vật lý (`towers`) và lưu snapshot bố cục (`PUT /warehouse/:id/tower-map/layout`).
3. Phân vùng khu vực (`zones`) theo `zone_scope` (`TOWER` hoặc `FLOOR`) gắn `zone_types` (`STORAGE`, `LIFTER`, `INBOUND`, `OUTBOUND`, `MOVING`, `WAITING`, `BUFFER`, `CHARGING`) và đồng bộ `nodes` + `locations` (`PUT /warehouse/:id/tower-map/zones`). Chỉ node thuộc khu `STORAGE` (hoặc khu tạm `FLOOR`) mới sinh `Location` 1-1.
4. Cấu hình chi tiết từng node/vị trí (`name`, `qrcode`, `value`, `side_code`, `level_number`, `directions` ánh xạ `direction_groups`). Mọi thao tác ghi khóa bản ghi kho trong transaction; chặn xóa/bỏ ô đang có khay hoặc đang có `job` chưa hoàn tất (`PENDING`/`RUNNING`).

### 4.2 Tạo danh mục vật tư
1. Tạo mác thép tại `material_grades` (`code`, `name`, `description`).
2. Tạo `materials` với `code`, `name`, `material_grade_id`, `width_mm`, `length_mm`, `storage_duration_days`, `is_frequently_used`.
3. Khai báo danh sách `material_specifications` gồm `thickness_mm`, `weight_per_sheet_kg`, `max_sheets_per_tray`, `note`. Kiểm tra không trùng `thickness_mm` cả ở tầng service lẫn ràng buộc `UNIQUE(material_id, thickness_mm)`.

### 4.3 Tạo khay và đổi quy cách khay
1. Chọn `tray_types` đang hoạt động, `material_specifications` đang hoạt động và `warehouses`.
2. Kiểm tra kích thước khổ vật tư: `material.width_mm <= tray_type.width_mm` và `material.length_mm <= tray_type.length_mm`.
3. Tính khối lượng ban đầu (`total_sheets × weight_per_sheet_kg` hoặc khối lượng truyền vào) và kiểm tra `<= tray_type.max_payload_kg`.
4. Tạo `trays` (nếu `total_sheets > 0`, tự sinh bản ghi khởi tạo trong `tray_stock_transactions`). Nếu gán `location_id`, kiểm tra vị trí chưa bị khay khác chiếm.
5. **Đổi quy cách (`TrayService.update`)**: chỉ cho phép khi `total_sheets = 0` và `countActiveRemnantsOnTray = 0`; đồng thời kiểm tra lại kích thước khổ vật tư mới có vừa loại khay hiện tại hay không.

### 4.4 Nhập / Xuất khay vào-ra vị trí Tower hoặc Floor (`TrayMovementService.confirm`)
1. Chạy trong transaction với mức cô lập **`Serializable`** (tự động retry tối đa 2 lần nếu gặp xung đột `P2002` / `P2034`).
2. Kiểm tra idempotency theo `request_id` (`jobs.id = request_id`): nếu job đã tồn tại và khớp tham số + `COMPLETED`, trả lại kết quả cũ mà không ghi đúp.
3. Kiểm tra `tray.status = 'IDLE'`, `tray.location_id = from_location_id` (`NULL` khi `INBOUND`, `location_id` khi `OUTBOUND`).
4. Kiểm tra `location` thuộc kho, chưa xóa, `location_type IN ('STORAGE', 'TEMPORARY')`. Khi `INBOUND`: kiểm tra tháp đang hoạt động (`status != 'INACTIVE'`), ô sẵn sàng (`status = 1`, `is_occupied = false`, chưa có khay), kiểm tra tổng khối lượng `tray.current_weight_kg + tray_type.tare_weight_kg <= tower.max_capacity_kg` (nếu tháp có cấu hình).
5. Kiểm tra không có `job` nào đang `PENDING` hoặc `RUNNING` trên cùng `tray_id` hoặc `location_id`.
6. Cập nhật đồng bộ `locations.is_occupied`, `trays.location_id`, tạo `jobs` (`status = 'COMPLETED'`) và `tray_movements` (`status = 'COMPLETED'`), sau đó phát sự kiện realtime (`location.status.updated`, `job.status.updated`).

---

## 5. Các điểm cần xác nhận / hoàn thiện tiếp trước triển khai sản xuất

1. **Nghiệp vụ nhập/xuất số lượng tấm trên khay**: Code hiện tại đã có `tray_stock_transactions` và khởi tạo tồn lúc tạo khay, nhưng cần hoàn thiện API tăng/giảm số tấm độc lập (nhập bổ sung, xuất cắt, kiểm kê) có khóa bản ghi `trays` (`SELECT ... FOR UPDATE` hoặc `Serializable`) và kiểm tra `max_sheets_per_tray`.
2. **Tải trọng theo từng ô (`Location`) vs tải trọng tháp (`Tower`)**: Hiện `locations` đã bỏ cột `max_weight_kg` và `slot_height_mm`, trong khi `PrismaTrayMovementRepository` đang so sánh `(current_weight_kg + tare_weight_kg)` với `tower.max_capacity_kg`. Cần xác nhận lại với THACO xem giới hạn theo ô hay theo toàn tháp (tổng các khay trong tháp) để tách biệt hai mức kiểm tra này.
3. **Phân hệ phiếu yêu cầu / khách hàng**: Hiện 5 bảng `stock_pickings*` và `customers` đã được gỡ bỏ khỏi schema. Nếu giai đoạn tới cần quy trình phê duyệt phiếu xuất/nhập nhiều bước, cần thống nhất lại phạm vi trước khi bổ sung bảng mới.
4. **Ràng buộc DB bổ sung**: Cần bổ sung `CHECK (total_sheets >= 0 AND current_weight_kg >= 0)` cho `trays` và `CHECK` chặn đổi quy cách khi còn `job` đang `PENDING`/`RUNNING` (hiện `TrayService.update` mới kiểm tra `total_sheets` và `sheet_remnants`, chưa kiểm tra active job).
5. **Tích hợp WCS / Thiết bị**: Hiện `TrayMovementService.confirm` xác nhận hoàn tất ngay (`COMPLETED`) cho chế độ `MANUAL`. Khi bật `AUTOMATED`, cần tách vòng đời `PENDING → RUNNING → COMPLETED/FAILED` và chỉ cập nhật `trays.location_id` khi nhận callback hoàn tất từ WCS.

---

## 6. Kết luận

Database hiện tại gồm **29 bảng** tổ chức theo **5 phân vùng chức năng**, tinh gọn hơn đáng kể so với bản thiết kế v9.2 (34 bảng) nhờ:
- Chuyển hoàn toàn cấu trúc kho sang **Lưới 2D thống nhất (Tower / Floor)**, loại bỏ tầng trung gian và `buffer_areas`.
- Đơn giản hóa mô hình phân quyền kho (`account_warehouses` + `is_all_warehouses`) và bổ sung bảo mật phiên (`revoked_tokens`, `must_change_password`).
- Giữ nguyên nguyên tắc cốt lõi **tồn kho lưu trực tiếp trên `trays`** và chuẩn hóa **Vật liệu → Vật tư → Quy cách** (bổ sung `max_sheets_per_tray`).

---

# PHỤ LỤC MỞ RỘNG — PHÂN TÍCH NGHIỆP VỤ, LUỒNG HỆ THỐNG VÀ RÀNG BUỘC KỸ THUẬT

Quy ước: **[ĐÃ TRIỂN KHAI]** là logic đã có trong codebase; **[CHỐT]** là nguyên tắc đã thống nhất; **[CẦN XÁC NHẬN]** là điểm mở cần chốt với THACO.

## 7. Phạm vi, tác nhân và thuật ngữ

| Tác nhân / thành phần | Vai trò nghiệp vụ | Bảng dữ liệu tương tác chính |
| --- | --- | --- |
| Quản trị hệ thống | Cấu hình tài khoản, vai trò, quyền, menu, gán kho và thiết lập bản đồ kho 2D/3D | `accounts`, `roles`, `account_warehouses`, `warehouses`, `warehouse_elevations`, `towers`, `zones`, `nodes`, `locations` |
| Nhân viên kho | Khai báo danh mục vật tư, tạo khay, nhập/xuất khay vào-ra vị trí Tower/Floor, theo dõi phôi thừa | `material_grades`, `materials`, `material_specifications`, `tray_types`, `trays`, `tray_stock_transactions`, `sheet_remnants`, `jobs` |
| WMS (Backend NestJS + Prisma) | Xác thực JWT, kiểm tra RBAC/phạm vi kho, khóa giao dịch đồng thời, phát sự kiện realtime | Toàn bộ 29 bảng PostgreSQL |
| WCS / PLC / Thiết bị *(giai đoạn tích hợp)* | Nhận lệnh `AUTOMATED`, điều khiển AMR/Lifter/Tower và trả kết quả thực tế | `jobs.external_wcs_job_id`, `jobs.error_code`, `towers.plc_ip_address`, `tray_movements` |

### 7.1 Khái niệm dữ liệu cốt lõi

| Khái niệm | Định nghĩa và quy tắc hiện hành |
| --- | --- |
| Mác thép (`material_grades`) | Chủng loại thép (`SAPH440 PO`, `SS400`, `SUS304`, ...). Có thể gán cho `zones.category_id` để gợi ý vùng chứa. |
| Mã vật tư (`materials`) | Định danh chung cho các tấm thép cùng mác thép và cùng khổ `width_mm × length_mm`. |
| Quy cách (`material_specifications`) | Biến thể theo `thickness_mm` của một vật tư, kèm `weight_per_sheet_kg` và `max_sheets_per_tray`. |
| Khay (`trays`) | Đối tượng vật lý gắn cố định 1 quy cách; lưu trực tiếp `total_sheets` và `current_weight_kg`. |
| Lưới 2D thống nhất (`warehouse_elevations`, `nodes`) | Hệ tọa độ `(x, y)` 1-based dùng chung toàn kho cho cả Tower (mặt cắt dọc) và Floor (mặt sàn). |
| Vị trí (`locations`) | Quan hệ 1-1 với `nodes`; phân loại `TOWER / STORAGE` (có `side_code`, `level_number`) hoặc `FLOOR / TEMPORARY`. |
| Công việc (`jobs`) & Di chuyển (`tray_movements`) | Ghi nhận lệnh nhập/xuất/chuyển vị trí khay; hỗ trợ idempotency qua `request_id`. |

## 8. Kiến trúc nghiệp vụ và ma trận bảng đọc/ghi

| Nghiệp vụ | Bảng đọc | Bảng ghi |
| --- | --- | --- |
| Đăng nhập / Đăng xuất / RBAC | `accounts`, `account_roles`, `roles`, `role_permissions`, `permissions`, `menus`, `account_warehouses`, `revoked_tokens` | `revoked_tokens`, `accounts` (khi đổi mật khẩu) |
| Cấu hình bản đồ kho 2D/3D | `warehouses`, `warehouse_elevations`, `towers`, `zone_types`, `zones`, `direction_groups`, `nodes`, `locations`, `trays`, `jobs` | `warehouse_elevations`, `towers`, `zones`, `nodes`, `locations`, `warehouses` (`number_tower`, `total_position`) |
| Tạo mã vật tư & quy cách | `material_grades`, `materials` | `materials`, `material_specifications` |
| Khai báo / Cập nhật khay | `tray_types`, `material_specifications`, `materials`, `warehouses`, `locations`, `trays`, `sheet_remnants` | `trays`, `locations` (`is_occupied`), `tray_stock_transactions` (nếu có tồn đầu) |
| Xác nhận nhập / xuất khay vào-ra vị trí | `trays`, `tray_types`, `locations`, `towers`, `jobs` | `locations` (`is_occupied`), `trays` (`location_id`), `jobs`, `tray_movements` |
| Hủy / Xóa công việc | `jobs` | `jobs`, `locations` (`is_occupied` khi hủy job `INBOUND` chưa xong) |
| Quản lý phôi thừa *(schema sẵn sàng)* | `trays`, `material_specifications`, `jobs` | `sheet_remnants` |

## 9. Quy tắc tính toán và ràng buộc kỹ thuật hiện tại

| Quy tắc | Công thức / điều kiện | Nơi thực thi hiện tại |
| --- | --- | --- |
| Kích thước lưới 2D hợp lệ | `rows >= 1 AND columns >= 1 AND cell_size > 0` | PostgreSQL `CHECK` (`chk_elevation_positive`) |
| Phân tách Tower vs Floor (`zones`, `nodes`, `locations`) | `scope = 'TOWER'` ⇔ `tower_id IS NOT NULL`; `scope = 'FLOOR'` ⇔ `tower_id IS NULL` | PostgreSQL `CHECK` (`chk_*_scope_tower`) |
| Tọa độ node dương & duy nhất | `x >= 1 AND y >= 1`; `UNIQUE(warehouse_id, x, y) WHERE NOT is_deleted` | PostgreSQL `CHECK` + Partial Unique Index |
| Địa chỉ ô trong tháp duy nhất | `UNIQUE(tower_id, side_code, level_number) WHERE NOT is_deleted AND location_scope = 'TOWER'` | PostgreSQL Partial Unique Index |
| 1-1 giữa `Location` và `Node` | `locations.node_id` là `UNIQUE` | Prisma `@unique` + PostgreSQL Index |
| Tối đa 1 khay mỗi vị trí | `trays.location_id` là `UNIQUE` | Prisma `@unique` + Domain check |
| Quy cách duy nhất trên vật tư | `UNIQUE(material_id, thickness_mm)` | Prisma `@@unique` + Service check |
| Khổ vật tư vừa khay | `material.width_mm <= tray_type.width_mm` và `material.length_mm <= tray_type.length_mm` | Domain (`TrayService`) |
| Tải trọng hàng trên khay | `current_weight_kg <= tray_type.max_payload_kg` | Domain (`TrayService`) |
| Tải trọng tổng khi nhập vào tháp | `tray.current_weight_kg + tray_type.tare_weight_kg <= tower.max_capacity_kg` | Domain (`PrismaTrayMovementRepository`) — *cần xác nhận ngữ nghĩa với THACO* |
| Đổi quy cách khay | `total_sheets = 0` và `countActiveRemnants = 0` *(cần bổ sung check active job)* | Domain (`TrayService.update`) |
| Chống ghi đè đồng thời & Idempotency | `IsolationLevel.Serializable` + retry `P2002`/`P2034` + kiểm tra `jobs.id = request_id` | Domain (`PrismaTrayMovementRepository.confirm`) |

## 10. Trạng thái các đối tượng chính trong code

| Đối tượng | Giá trị trạng thái trong schema/code | Lưu ý vận hành |
| --- | --- | --- |
| `warehouses.status` | `NEW \| ACTIVE \| INACTIVE` | Mặc định `NEW`. |
| `towers.status` | `NEW \| ACTIVE \| INACTIVE` | Chặn nhập khay vào ô nếu `status = 'INACTIVE'`. |
| `locations.status` & `is_occupied` | `status = 1` (sẵn sàng), `is_occupied` (`true`/`false`) | Nhập khay yêu cầu `status = 1 AND is_occupied = false AND tray IS NULL`. |
| `trays.status` | `IDLE \| IN_TRANSIT \| LOCKED` | Mặc định `IDLE`. Chỉ cho di chuyển khi `IDLE`. Khay rỗng suy ra từ `total_sheets = 0`. |
| `jobs.status` | `PENDING \| RUNNING \| COMPLETED \| FAILED \| CANCELLED` | Mặc định `PENDING`. Cấm xóa khi `RUNNING`; cấm hủy khi `COMPLETED`. |
| `tray_movements.status` | `PENDING \| IN_TRANSIT \| COMPLETED \| FAILED` | Mặc định `PENDING`. |
| `sheet_remnants.status` | `AVAILABLE \| SCRAPPED` | Mặc định `AVAILABLE`. |

## 11. Danh sách rủi ro, khoảng trống và vấn đề mở (gồm LSX / Heat No / Ngày sản xuất)

| Mức | Vấn đề | Tình trạng & hướng xử lý |
| :-: | --- | --- |
| **Cao** | **Nhầm lẫn phạm vi kiểm tra `tower.max_capacity_kg`**: Hiện `confirm()` so sánh khối lượng 1 khay với `tower.max_capacity_kg` (vốn mang nghĩa tổng tải toàn tháp), trong khi `locations` không còn `max_weight_kg`. | **[CẦN XÁC NHẬN]** Tách rõ giới hạn tải từng ô (`slot_max_weight_kg`) và tổng tải toàn tháp (`SUM` tất cả khay trong tháp). |
| **Cao** | **Chưa có API giao dịch nhập/xuất số tấm độc lập & kiểm tra `max_sheets_per_tray`**: Schema đã có `tray_stock_transactions` và `max_sheets_per_tray`, nhưng luồng nghiệp vụ tăng/giảm tấm trên khay hiện có cần được triển khai đầy đủ trong transaction có khóa. | **[CẦN TRIỂN KHAI]** Bổ sung service nhập/xuất/điều chỉnh tấm kiểm tra đồng thời `max_payload_kg` và `max_sheets_per_tray`. |
| **Cao** | **Nguồn dữ liệu LSX, Heat No, Ngày sản xuất (mục 16 bản v9.2)**: Hiện 3 trường `production_order_code`, `heat_number`, `manufacturing_date` mới nằm trên `tray_stock_transactions`, chưa gắn lên `trays` và chưa có bảng lô (`production_batches`). | **[CHƯA CHỐT]** Giữ nguyên schema hiện tại cho đến khi THACO xác nhận nguồn dữ liệu (ERP/MES/QR/nhập tay) và quy tắc đồng nhất lô trên 1 khay. |
| **Trung bình** | **Đổi quy cách khay chưa kiểm tra `job` đang chạy**: `TrayService.update` mới kiểm tra `total_sheets = 0` và phôi thừa, chưa chặn nếu khay đang có job `PENDING`/`RUNNING`. | **[CẦN BỔ SUNG]** Thêm kiểm tra job đang hoạt động vào `TrayService.update` và bọc trong transaction. |
| **Trung bình** | **Tải trọng phôi thừa (`sheet_remnants.estimated_weight_kg`)**: Chưa chốt có cộng vào tải trọng thực tế của khay khi kiểm tra quá tải hay không. | **[CẦN XÁC NHẬN]** Chốt định nghĩa tải trọng tổng của khay khi có cả tấm nguyên và phôi thừa. |
| **Trung bình** | **Ràng buộc `CHECK` tồn kho ở tầng PostgreSQL**: Chưa có `CHECK (total_sheets >= 0 AND current_weight_kg >= 0)` trên bảng `trays`. | **[ĐỀ XUẤT]** Bổ sung script SQL ràng buộc `CHECK` để bảo vệ dữ liệu ở tầng DB. |
| **Thấp** | **Chưa chuẩn hóa toàn bộ `TIMESTAMP` sang `TIMESTAMPTZ`**: Hiện chỉ có `revoked_tokens.expiresAt` dùng `@db.Timestamptz`. | **[ĐỀ XUẤT]** Chuyển các cột `DateTime` sang `Timestamptz` khi đóng gói migration chính thức. |

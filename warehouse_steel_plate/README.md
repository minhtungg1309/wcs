# 📦 Manual WMS Monolith

Hệ thống Quản lý Kho Hàng Thủ Công (Manual Warehouse Management System) được xây dựng theo kiến trúc **Monolith** tinh gọn, chuẩn chỉ, hiện đại và hiệu năng cao.

---

## 🌟 Điểm Nổi Bật

- **Kiến trúc Monolith:** 1 ứng dụng NestJS duy nhất thay thế hệ thống microservices phức tạp trước đây (loại bỏ gRPC, Kafka, Mongo Datacenter, Redis session outbox).
- **Phân quyền doanh nghiệp đầy đủ (Full RBAC Enterprise):**
  - Đầy đủ 10 bảng phân quyền: `Account`, `Role`, `AccountRole`, `AccountRoleWarehouse`, `Resource`, `Action`, `Permission`, `RolePermission`, `Menu`, `MenuPermission`.
  - Phân quyền theo ma trận Menu (`Permission Matrix`) trực quan.
  - Phân quyền kho theo tài khoản (`GLOBAL` hoặc danh sách kho cụ thể).
  - Tự động dựng cây Menu phân cấp linh hoạt cho Frontend.
- **PostgreSQL duy nhất:** Dữ liệu hợp nhất trong 1 cơ sở dữ liệu `manual_wms`.
- **Master Data dùng chung:** Danh mục Sản phẩm (`Product`), Loại thùng (`BoxType`), Ngành hàng (`Category`), Đơn vị tính (`UnitOfMeasure`) được chuẩn hóa dùng chung toàn công ty — không bị gán cứng `warehouse_id`.
- **Vận hành tức thì (Instant Confirmation):** Thao tác nhập/xuất/chuyển kho xác nhận 1-click, tự động cập nhật trạng thái ô kệ (`is_occupied`) và di chuyển Pallet.
- **Bản đồ 2D/3D Realtime:** Tích hợp WebSocket Socket.IO kết hợp EventEmitter2 nội bộ, bản đồ kho tự động cập nhật ngay khi hoàn thành lệnh mà không cần refresh.
- **Lưu trữ chứng từ MinIO:** Đính kèm trực tiếp hình ảnh, biên bản, chứng từ phiếu kho lên MinIO S3.
- **Tài liệu Swagger:** Hỗ trợ giao diện Swagger UI trực quan để kiểm thử toàn bộ API tại `/api/docs`.

---

## 📁 Cấu Trúc Thư Mục

```
manual-wms/
├── manual-backend/               # NestJS Monolith API (Port 3100)
│   ├── src/
│   │   ├── modules/
│   │   │   ├── auth/             # Đăng nhập, JWT, thông tin phiên đăng nhập
│   │   │   ├── accounts/         # Quản lý tài khoản, gán vai trò/kho
│   │   │   ├── roles/            # Vai trò và ma trận phân quyền
│   │   │   ├── permissions/      # Danh mục quyền
│   │   │   ├── resources/        # Danh mục tài nguyên
│   │   │   ├── actions/          # Danh mục hành động
│   │   │   ├── menus/            # Cây menu
│   │   │   ├── warehouse/        # Kho, tầng, tháp, bản đồ
│   │   │   ├── customer/         # Khách hàng, đối tác
│   │   │   ├── media/            # File MinIO
│   │   │   ├── notification/     # Thông báo
│   │   │   └── realtime/         # Socket.IO
│   │   ├── common/               # HTTP filter, interceptor, DTO chung
│   │   ├── config/               # Cấu hình môi trường
│   │   ├── shared/               # Data contracts
│   │   └── database/             # PrismaService kết nối PostgreSQL
│   ├── prisma/
│   │   ├── schema.prisma         # Schema cơ sở dữ liệu hợp nhất
│   │   └── seed.ts               # Script đổ dữ liệu mẫu toàn diện
│   └── .env
│
├── manual-frontend/              # Next.js Frontend (Port 3000)
│   ├── app/(auth)/login          # Màn hình đăng nhập
│   ├── app/(app)/system/         # Phân hệ Quản trị hệ thống (RBAC)
│   │   ├── accounts/             # Quản lý tài khoản người dùng
│   │   ├── roles/                # Quản lý vai trò & Ma trận phân quyền
│   │   ├── permissions/          # Quản lý cây menu & chức năng
│   │   ├── menus/                # Quản lý Menu
│   │   ├── resources/            # Quản lý Tài nguyên
│   │   └── actions/              # Quản lý Hành động
│   └── .env.local
│
├── docker-compose.yml            # Docker Compose cho PostgreSQL & MinIO
├── .gitignore
└── README.md
```

---

## 🚀 Hướng Dẫn Cài Đặt & Chạy Thử Nghiệm

### 1. Khởi động Cơ sở dữ liệu (PostgreSQL)
Đảm bảo PostgreSQL đang chạy trên cổng `5432` với database `manual_wms` (thông tin đăng nhập `admin:123` hoặc cấu hình trong `.env`).

### 2. Khởi động Backend (`manual-backend`)

```bash
cd manual-wms/manual-backend

# 1. Đồng bộ Schema Prisma vào Database
npm run prisma:push

# 2. Đổ dữ liệu mẫu RBAC (Tài khoản, Vai trò, Cây Menu, Permissions)
npx tsx prisma/seed.ts

# 3. Chạy Backend ở chế độ development
npm run start:dev
```

- **API Base URL:** `http://localhost:3100/api`
- **Swagger UI (Kiểm thử trực tiếp API):** `http://localhost:3100/api/docs`

### 3. Khởi động Frontend (`manual-frontend`)

```bash
cd manual-wms/manual-frontend

# Chạy Frontend
npm run dev
```

- **Frontend URL:** `http://localhost:3000`

---

## 🔐 Tài Khoản Kiểm Thử Mặc Định

Hệ thống đã được seed sẵn các tài khoản sau:

| Tên đăng nhập | Mật khẩu | Vai trò | Quyền hạn |
|---|---|---|---|
| `admin` | `123` | `ADMIN` | Toàn quyền quản trị hệ thống + Toàn bộ Menu + Toàn quyền kho (`GLOBAL`) |
| `manager` | `123` | `MANAGER` | Quản lý kho, duyệt phiếu, quản lý hàng hóa (`GLOBAL`) |
| `operator` | `123` | `OPERATOR` | Nhân viên vận hành kho |

---

## 📚 Danh Sách API Phân Quyền (RBAC) Kiểm Thử

### 1. Xác thực & Profile (`/api/authorization`)
- `POST /api/authorization`: Đăng nhập hệ thống (nhận JWT `token` và thông tin `account`).
- `GET /api/authorization/me`: Lấy thông tin tài khoản hiện tại, danh sách quyền và cây Menu động cho thanh Sidebar.
- `POST /api/authorization/logout`: Đăng xuất.

### 2. Quản lý Tài khoản (`/api/accounts`)
- `GET /api/accounts`: Danh sách tài khoản (phân trang `page`, `limit`, tìm kiếm `search`).
- `POST /api/accounts`: Tạo tài khoản mới.
- `GET /api/accounts/:id`: Chi tiết tài khoản.
- `PUT /api/accounts/admin/:id`: Cập nhật thông tin tài khoản.
- `PATCH /api/accounts/:id/toggle-active`: Khóa / Mở khóa tài khoản.
- `DELETE /api/accounts/:id`: Xóa tài khoản (soft delete).
- `GET /api/accounts/:id/roles`: Xem các vai trò đã gán cho tài khoản.
- `PUT /api/accounts/:id/roles`: Đồng bộ vai trò cho tài khoản.
- `GET /api/accounts/:id/warehouses`: Xem danh sách kho được phân quyền.
- `PUT /api/accounts/:id/warehouses`: Phân quyền kho cho tài khoản.
- `PATCH /api/accounts/admin/reset_password/:id`: Reset mật khẩu về mặc định (`123`).

### 3. Quản lý Vai trò & Ma trận quyền (`/api/roles`)
- `GET /api/roles`: Danh sách vai trò.
- `POST /api/roles`: Tạo vai trò mới.
- `GET /api/roles/:id`: Chi tiết vai trò.
- `PUT /api/roles/:id`: Cập nhật vai trò.
- `DELETE /api/roles/:id`: Xóa vai trò.
- `GET /api/roles/:id/permission-matrix`: **Ma trận phân quyền** (Trả về toàn bộ cây Menu và trạng thái `is_selected` của từng quyền phục vụ modal phân quyền).
- `PUT /api/roles/:id/permissions`: Đồng bộ quyền cho vai trò (`permission_ids: [...]`).

### 4. Quản lý Menu & Sắp xếp (`/api/menu`)
- `GET /api/menu/tree`: Danh sách cây Menu phân cấp đầy đủ kèm quyền gắn trên từng menu.
- `POST /api/menu`: Tạo Menu mới.
- `PATCH /api/menu/reorder`: **Sắp xếp thứ tự Menu cùng cấp (kéo thả kéo lên/xuống)**.
- `PUT /api/menu/:id/permissions`: Gán quyền chức năng cho Menu.
- `DELETE /api/menu/:id`: Xóa Menu.

### 5. Danh mục Chức năng (`/api/permissions`, `/api/resources`, `/api/actions`)
- `GET /api/permissions`: Danh mục 300+ quyền chi tiết (`resource:action`).
- `GET /api/resources`: Danh mục các phân hệ / tài nguyên (ACCOUNT, ROLE, WAREHOUSE, PALLET...).
- `GET /api/actions`: Danh mục các thao tác (CREATE, READ, UPDATE, DELETE, VIEW, APPROVE, EXECUTE).

---

## 🛠️ Hướng Dẫn Đẩy Code Lên Git Repository Mới

Tại thư mục gốc `manual-wms`:

```bash
cd manual-wms

# 1. Khởi tạo Git repository
git init

# 2. Thêm toàn bộ source code (.gitignore đã lọc bỏ node_modules, dist, .next, .env)
git add .

# 3. Kiểm tra các file chuẩn bị commit (đảm bảo không lọt node_modules hay .env)
git status

# 4. Tạo commit đầu tiên
git commit -m "feat: initial commit manual-wms (monolith backend & frontend with complete RBAC)"

# 5. Đổi nhánh chính sang main
git branch -M main

# 6. Thêm remote repository và push
git remote add origin <URL_REPO_CUA_BAN>
git push -u origin main
```

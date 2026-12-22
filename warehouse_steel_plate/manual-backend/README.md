# THACO Steel Plate WMS - Backend

Hệ thống Quản lý Kho Thép Tấm Tự Động (**THACO Steel Plate WMS**) được xây dựng trên nền tảng **NestJS (Node.js/TypeScript)**, **Prisma ORM** và **PostgreSQL 15**.

---

## Kiến trúc backend

Backend dùng modular monolith với các lớp controller, service và repository.
Đây là cấu trúc phân lớp thực dụng; chưa phải Clean Architecture với domain và
application hoàn toàn độc lập framework.

```text
prisma/                         schema, migrations, seed
src/
  main.ts                       bootstrap HTTP, validation, Swagger
  app.module.ts                 nối các feature module
  config/                       cấu hình app, validation môi trường
  common/dto/                   DTO phân trang dùng chung
  database/                     Prisma client và lifecycle kết nối
  generated/prisma-client/      code do prisma generate sinh ra
  modules/
    auth/
      dto/
      repositories/             truy vấn phục vụ đăng nhập và JWT
      strategies/               Passport JWT
      guards/                   guard xác thực, vai trò
      decorators/               CurrentUser, RequireLogin, Roles
      types/                    AuthenticatedUser, AuthenticatedRequest, JwtPayload
      utils/                    tiện ích mật khẩu nội bộ auth
      auth.controller.ts        giữ route /authorization hiện tại
      auth.service.ts           đăng nhập, thông tin và quyền người dùng
      auth.module.ts
    accounts/                   quản lý tài khoản, hồ sơ, gán vai trò/kho
    roles/                      quản lý vai trò và ma trận phân quyền
    permissions/                danh mục quyền
    resources/                  danh mục tài nguyên
    actions/                    danh mục hành động
    menus/                      menu và phân cấp cây
    warehouse/
      dto/
      repositories/
      services/                 catalog, tower, floor, zone, node, location, map
      warehouse.service.ts      facade giữ nguyên API nội bộ cho controller
    customer/
    media/
    notification/
    realtime/
  shared/types/                 các data record không import ORM hoặc NestJS
test/                           test ranh giới DI và HTTP
```

### Luồng phụ thuộc

```text
Controller → Service → Repository interface
                             ↑
                     Prisma repository → PrismaService
```

- Controller xử lý HTTP và DTO đầu vào.
- Service điều phối nghiệp vụ, sử dụng repository interface qua symbol token.
- Repository chứa lệnh truy vấn, include/select, persistence và transaction.
- Module khai báo `{ provide: TOKEN, useClass: PrismaRepository }`. Test có thể
  thay persistence bằng `overrideProvider(TOKEN)`.
- Service và controller không import `PrismaService` hoặc generated client.
- Interface repository không import implementation. Dữ liệu trả về dùng plain
  record contracts tại `shared/types/persistence-records.ts`.
- Auth guard/decorator thuộc auth. Không chuyển tiện ích riêng feature vào common.
- AppModule import trực tiếp auth, accounts, roles, permissions, resources,
  actions và menus. Các module này ngang hàng; AuthModule không import hoặc
  re-export các module quản trị.
- Mỗi module quản trị có DTO, repository, controller, service và module riêng.
  Module chỉ truy cập repository của chính mình; tích hợp ghi dữ liệu giữa các
  module cần qua service public. Auth đọc tài khoản/quyền qua repository phục vụ
  xác thực riêng, không phụ thuộc service quản trị accounts/roles.

### Tương thích và giới hạn

Route, quy tắc nghiệp vụ, schema và seed được giữ nguyên. HTTP response được
chuẩn hóa toàn cục; frontend có lớp tương thích tại `lib/api-response.ts` để các
action hiện tại vẫn đọc được `elements`, phân trang và thông tin đăng nhập.
Service cũ có thể còn trả envelope legacy, được interceptor chuẩn hóa một lần.
Một số repository còn nhận DTO hoặc filter có cấu trúc giống truy vấn cũ và các
kiểu `any` kế thừa từ code trước. Khi phát triển tiếp nên chuyển từng hợp đồng
sang input nghiệp vụ có kiểu cụ thể, theo ví dụ CustomerRepository.

Các transaction RBAC/menu được giữ nguyên trong repository. Refactor này không
tự bổ sung transaction cho các thao tác warehouse nhiều bước vốn chưa atomic.
Media vẫn giữ hành vi legacy của attachment khi model chưa có trong schema.

Không tạo trước các module inventory, inbound, outbound hoặc material khi chưa có
implementation. Khi bổ sung, chia theo trách nhiệm nghiệp vụ thay vì mỗi bảng
là một module. Đồng bộ tồn kho và lịch sử biến động cần cùng transaction.

### Xác thực và phân quyền

Auth dùng type AuthenticatedUser chung cho strategy, guard và CurrentUser.
Vai trò được lấy từ database theo role.code (không dùng tên hiển thị để cấp quyền); tài khoản,
vai trò hoặc liên kết vai trò đã bị xóa không được dùng để cấp quyền.

- current-user.decorator.ts chỉ cung cấp CurrentUser; đã bỏ alias AccountInfo.
- require-login.decorator.ts cung cấp RequireLogin cho endpoint cần đăng nhập.
- roles.decorator.ts khai báo vai trò; chỉ cần khớp một vai trò trong danh sách.
- permissions.decorator.ts khai báo permission code; phải có toàn bộ quyền đã khai báo.
- Nếu khai báo cả role và permission, phải thỏa mãn cả hai điều kiện.

AuthModule đăng ký các guard toàn cục theo thứ tự PolicyAuthGuard → RolesGuard →
PermissionsGuard → WarehouseScopeGuard. Route có Roles hoặc Permissions sẽ được xác thực JWT trước,
kể cả khi không gắn RequireLogin. Route không có metadata quyền giữ nguyên cơ chế
bảo vệ hiện tại. Socket.IO xác thực riêng bằng ticket ngắn hạn, được mô tả bên dưới.
PermissionsGuard đọc quyền hiện tại từ database mỗi request, không tin quyền lưu
trong token và không tự miễn kiểm tra cho ADMIN.

Ví dụ trên một handler (permission code phải đúng dữ liệu thực tế trong hệ thống):

```ts
@Roles('ADMIN', 'MANAGER')
@Permissions('ACCOUNT:READ')
@Get()
findAll() { /* ... */ }
```

Các API quản trị và kho khai báo permission cho thao tác đọc/ghi. Gán role, gán
phạm vi kho và reset mật khẩu quản trị còn yêu cầu ADMIN. Profile cá nhân và
đổi mật khẩu kiểm tra ownership; không dùng quyền đọc account để bỏ qua ownership.
Test auth-policy.e2e-spec.ts kiểm tra các trường hợp 401/403, thu hồi quyền và
kết hợp role/permission.

JWT_SECRET bắt buộc cấu hình trong môi trường; ứng dụng dừng khởi tạo nếu thiếu.
JWT_EXPIRES_IN mặc định 7d; nhận số giây nguyên dương hoặc thời lượng dạng 30m,
2h, 7d, 1w. Cấu hình tại src/config/jwt.config.ts dùng chung cho ký và xác minh;
AuthService không ghi đè thời hạn token. Không sửa hoặc xoay secret trong .env
hiện có khi refactor. Có thể tạo secret mới bằng:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

### Dựng database

`prisma/schema.prisma` là nguồn duy nhất mô tả database; không còn file SQL nâng
cấp chạy tay. Với database mới hoặc sau khi đổi schema:

```sh
npm run prisma:push
npm run prisma:generate
npm run seed
npm run build
```

### Phiên đăng nhập và thu hồi token

Bảng RevokedToken chỉ lưu SHA-256 của token, giữ đến đúng thời điểm token hết hạn.
Logout thu hồi đúng token đang dùng. Logout-all, reset/đổi mật khẩu, khóa hoặc xóa
tài khoản ghi một mốc thu hồi theo user: mọi token cấp trước mốc đó bị từ chối, và
mốc được ghi cùng transaction với thay đổi tài khoản. Token không có ver/aud bị từ
chối. Vé realtime (socket-token) sống 60 giây và gắn với phiên HTTP sinh ra nó, nên
logout phiên đó cũng cắt kết nối realtime. Lỗi database không bao giờ được bỏ qua
để chấp nhận token.

### Mật khẩu

Mật khẩu mới phải có ít nhất PASSWORD_MIN_LENGTH ký tự (mặc định 12) và tối đa 72
byte UTF-8; mật khẩu chỉ lưu dạng bcrypt. Phiên đăng nhập bằng mật khẩu ngắn hơn
mức tối thiểu, hoặc của tài khoản bị bắt buộc đổi mật khẩu, chỉ được xem profile
của chính mình, đổi mật khẩu hoặc logout; frontend tự chuyển người dùng về trang
đổi mật khẩu. Đổi mật khẩu xong phải đăng nhập lại.

Tạo tài khoản không kèm mật khẩu sẽ sinh mật khẩu ngẫu nhiên và trả về một lần.
Admin reset mật khẩu đặt về DEFAULT_RESET_PASSWORD và bật must_change_password.
Seed không thay mật khẩu, mở khóa hoặc khôi phục role của account đã tồn tại.
Bootstrap admin mới yêu cầu SEED_ADMIN_PASSWORD; tài khoản manager/operator chỉ
được tạo khi có SEED_MANAGER_PASSWORD/SEED_OPERATOR_PASSWORD tương ứng.

Hệ thống chỉ dùng nội bộ nên không giới hạn số lần đăng nhập sai. Cookie phiên
là HttpOnly, SameSite=Lax, thời hạn theo exp của JWT; bật Secure bằng
SESSION_COOKIE_SECURE=true khi chạy HTTPS. Frontend gọi logout backend trước khi
xóa cookie.

WarehouseScopeGuard kiểm tra cả kho trên URL và các tham chiếu tower/floor/zone/
node trong body/query, kể cả bulk. Danh sách kho được lọc theo phạm vi; không có
gán kho nghĩa là không có quyền kho. Chỉ role code ADMIN hoặc gán GLOBAL rõ ràng
mới có quyền toàn bộ kho. Thông báo cũng được lọc theo kho và account ID bất biến.
Profile không tự xóa file theo avatar URL do người dùng nhập; dọn storage cần có
bằng chứng ownership riêng. Upload được giới hạn 10 MiB mỗi file.

Frontend lấy ticket qua server action từ cookie HttpOnly; không đưa access token
vào JavaScript. Ticket có audience realtime, hết hạn sau 60 giây, chứa hash phiên
cha. Nó không dùng được trên HTTP API. Socket xác thực tài khoản hiện tại, kiểm tra
thu hồi phiên và quyền kho trước join/delivery; không nhận userId tùy ý từ client.
Khi ticket hết hạn, frontend kết nối lại với ticket mới. Event không có warehouse ID
không được broadcast dữ liệu kho. Nhóm thông báo được xét lại khi phân quyền thay đổi.

```sh
npm test
npm run test:e2e
npm run test:integration
```

Test integration dùng PostgreSQL thật, chỉ tạo account fixture có UUID ngẫu nhiên
và xóa fixture sau test. Không chạy seed hoặc reset mật khẩu người dùng thật.
Build Windows giữ Prisma DLL đang được nạp khi cần, nhưng không dừng process chạy:
phải khởi động lại backend để dùng build mới.

### Hợp đồng HTTP

`APP_INTERCEPTOR` đăng ký `ResponseInterceptor`, còn `APP_FILTER` đăng ký
`GlobalExceptionFilter` trong AppModule. Chúng xử lý HTTP; sự kiện Socket.IO
giữ payload riêng.

Response thành công:

```json
{
  "success": true,
  "data": [{ "id": "1" }],
  "meta": { "total": 1, "page": 1, "limit": 20 }
}
```

`message` và `meta` chỉ xuất hiện khi có dữ liệu tương ứng. Kết quả không có dữ
liệu dùng `data: null`. Phân trang, offset và số thông báo chưa đọc nằm trong meta.

Response lỗi giữ HTTP status (400, 401, 403, 404, 409, ...):

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Dữ liệu không hợp lệ",
    "details": ["username must be a string"]
  }
}
```

Lỗi HTTP 5xx và lỗi không dự kiến trả thông báo chung, không chứa stack trace,
SQL hoặc lỗi storage. Prisma P2002/P2003 chuyển thành 409; P2025 thành 404.
Request vẫn dùng DTO riêng cho từng endpoint và ValidationPipe toàn cục, không
bọc request trong một trường data. Các query chưa sử dụng DTO vẫn cần được
chuyển dần sang DTO nếu muốn validation đầy đủ.

File download dùng `@SkipResponse()` khi handler tự quản lý Express response;
`StreamableFile` và HTTP 204 không bị bọc JSON. Lỗi mở file trước khi stream
đi qua filter; lỗi stream sau khi gửi header đóng kết nối thay vì ghi thêm JSON.

Frontend đọc envelope tại serverFetch. Chạy test lớp tương thích bằng
`node --test lib/api-response.test.mjs` trong thư mục manual-frontend.

### Kiểm tra

```sh
npm run build
npx tsc --noEmit
npm run lint
npm test
npm run test:e2e
npm run test:cov
```

Test HTTP khởi tạo AppModule thật nhưng thay Prisma và MediaService bằng test
double, không cần PostgreSQL/MinIO. Chúng kiểm tra module wiring, JWT guard,
validation và response. Chúng không chứng minh kết nối database/storage thật.
Coverage bỏ generated client và tính các file ứng dụng, kể cả file chưa có test.
Build làm sạch dist để không giữ module cũ sau khi di chuyển source.

---

## 🛠️ Công Nghệ Sử Dụng

- **Core Framework:** [NestJS v12](https://nestjs.com/) (Node.js ES Modules)
- **Database & ORM:** [PostgreSQL 15](https://www.postgresql.org/) & [Prisma ORM v6](https://www.prisma.io/)
- **Object Storage:** [MinIO S3](https://min.io/) (Lưu trữ ảnh, bản vẽ phôi DXF, tài liệu phiếu kho)
- **Authentication:** JWT, Passport, RBAC Dynamic Matrix
- **Realtime:** `@nestjs/websockets` & `socket.io`
- **Documentation:** OpenAPI / Swagger (`/api/docs`)

---

## ⚡ Hướng Dẫn Cài Đặt & Khởi Chạy

### 1. Chuẩn bị biến môi trường (`manual-backend/.env`)

```env
# Database PostgreSQL (Cổng tách biệt 5434 cho Steel Plate WMS)
DATABASE_URL="postgresql://admin:123@localhost:5434/steel_plate_wms?schema=public"

# Backend Application
PORT=3200
JWT_SECRET="<secret-do-ban-tao>"
JWT_EXPIRES_IN="7d"

# MinIO S3 Object Storage
MINIO_ENDPOINT="localhost"
MINIO_PORT=9020
MINIO_USE_SSL=false
MINIO_ACCESS_KEY="admin"
MINIO_SECRET_KEY="thaco@1234"
MINIO_BUCKET="steel-plate-docs"
```

### 2. Khởi động Docker Containers

Tại thư mục gốc dự án (`warehouse_steel_plate/`):
```bash
docker compose up -d
```
Container hoạt động:
- `steel_plate_postgres`: Cổng `5434`
- `steel_plate_minio`: Cổng `9020` (API) và `9021` (Console)

### 3. Đồng bộ Cơ sở Dữ liệu & Khởi tạo Dữ liệu mẫu (Seed)

Tại thư mục `manual-backend/`:
```bash
# Đồng bộ Prisma Schema lên PostgreSQL
npx prisma db push

# Khởi tạo dữ liệu mẫu (17 resources, 238 permissions, root menus, accounts)
npm run seed
```

### 4. Chạy kiểm thử tự động

```bash
# Chạy các test tự động
npm test

# Chạy kiểm tra luồng phân quyền RBAC
npx tsx test/test_rbac.ts
```

### 5. Khởi chạy Backend

```bash
# Chế độ phát triển (Development watch mode)
npm run start:dev

# Build sản xuất
npm run build
```

- **Swagger Documentation:** `http://localhost:3200/api/docs`
- **Khởi tạo tài khoản:** cấu hình SEED_ADMIN_PASSWORD đủ mạnh trước khi seed lần đầu. Không có mật khẩu đăng nhập mặc định.

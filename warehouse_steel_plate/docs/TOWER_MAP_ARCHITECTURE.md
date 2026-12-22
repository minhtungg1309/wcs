# Map tower mặt cắt dọc — kiến trúc hiện tại

Luồng cấu hình: **Module kho → Khu vực → Vị trí**. Dùng lại Canvas và các thao tác chọn ô.

## Dữ liệu

- `Tower` thuộc `Warehouse`; `Zone` và `Node` liên kết trực tiếp bằng `tower_id`.
- `Location` liên kết tower, node và zone, biểu diễn một chỗ đặt khay.
- `side_code/level_number` là địa chỉ nghiệp vụ, lưu đồng bộ trên node và location.
- `Node.x/y` là tọa độ hiển thị một-based; đổi bố cục không đánh lại bên chứa hay mức khay.
- Chỉ node thuộc khu `STORAGE` tạo Location lưu trữ. `AISLE`/`LIFTER` không tính vào sức chứa.
- Sức chứa lấy từ Location lưu trữ đang sử dụng, không lấy diện tích lưới.
- `ModuleRegionConfig` trong frontend là vùng hiển thị, ID chính là Tower ID. Không có bảng region hoặc lớp trung gian.
- Chưa tạo `Tower_level`. Chưa triển khai map sàn hoặc thông số hình học 3D.

## API

- `GET /warehouse/:id/tower-map`: các tower, node, khu vực, Location và sức chứa.
- `PUT /warehouse/:id/tower-map/layout`: lưu snapshot các vùng tower.
- `PUT /warehouse/:id/tower-map/zones`: lưu snapshot khu vực và đồng bộ vị trí lưu trữ.
- `PUT /warehouse/:id/tower-map/positions/:locationId`: sửa tên, bên chứa, mức và QR tùy chọn.
- `PUT /warehouse/:id/tower-map/nodes/:nodeId`: cấu hình tên, QR, giá trị điều phối, hướng và địa chỉ lưu trữ tùy chọn. Dùng chung cho node lưu trữ và node đường đi.
- `GET /warehouse/:id/map`: cùng nguồn dữ liệu trực tiếp.
- Các API đọc node, zone, location và phân quyền đều đi theo tower, không qua tầng.

## Hướng đi trên node

Tab Vị trí dùng chung cho kho thủ công/tự động: chọn một node, sửa tên, giá trị
điều phối, QR và các hướng được phép đi tiếp. Chức năng node vẫn do khu vực xác
định; `0000` không tự biến node thành vật cản hoặc vị trí lưu trữ.

Thứ tự cố định: **Trên, Phải, Dưới, Trái** (`UP, RIGHT, DOWN, LEFT`). Ví dụ:

```json
{
  "name": "Điểm dừng lifter mức 5",
  "value": "PLC-L05",
  "qrcode": "L05",
  "directions": ["1", "0", "1", "0"]
}
```

API map và API node trả `directions` cùng `neighbor_mask` chuẩn hóa, ví dụ
`1010`. Chấp nhận đọc mask cũ có dấu `;`. Gửi bốn số 0 để chủ động bỏ toàn bộ
hướng; không gửi `directions` thì giữ nhóm hướng cũ. Tên/QR được đồng bộ với
Location đang hoạt động, nhưng không đổi mã hoặc ID. Giá trị `value` có sẵn dạng
JSON được giữ nguyên nếu người dùng không sửa trường này.

Lớp điều phối bên dưới chịu trách nhiệm tính tuyến, kiểm tra khả năng di chuyển
thực tế và chuyển thành bộ tín hiệu thiết bị. Cấu hình hiện tại không tự sinh
lệnh PLC, không giả định mọi ô cạnh nhau đều kết nối, và không suy chức năng từ
việc có hay không có hướng.

Các lần ghi chạy transaction và khóa bản ghi kho; chặn chồng ô, sai chủ sở hữu,
địa chỉ bị trùng, bỏ ô đang có khay hoặc công việc chưa hoàn tất. Ô trống bị bỏ
được soft-delete, không xóa lịch sử công việc.

## Dọn cấu trúc cũ

Đã gỡ API/controller/service/DTO/quan hệ Prisma dùng tầng. Các bảng
`warehouse_floors`, `tower_floors`, `tower_map_legacy_links` và cột
`nodes.tower_floor_id`, `zones.tower_floor_id` đã được xóa khỏi database local.
Bộ chọn tầng, sao chép tầng và trình cấu hình manual cũ không còn dùng.

Với database đã hoàn thành giai đoạn chuyển sang tower trực tiếp, sao lưu,
chuẩn bị bản ứng dụng mới và chạy **một lần** từ `manual-backend`:

```powershell
npx prisma db execute --file prisma/sql/tower-direct-contract.sql --schema prisma/schema.prisma
npx prisma generate
npm run build
```

Script từ chối xóa nếu còn kho đang dùng PLAN, node/zone tham chiếu tầng hoặc dữ
liệu map đang hoạt động chưa có chủ sở hữu. Không dùng DROP CASCADE.
Database local đã chạy xong bước này; không cần chạy lại.

Database mới: tạo trực tiếp từ schema Prisma hiện tại, sau đó áp dụng chỉ mục
trong `prisma/sql/tower-direct-address-index.sql`. Không chạy lại các script
`warehouse-map-view`, `tower-direct-schema`, `tower-direct-backfill`: chúng là
lịch sử giai đoạn chuyển đổi, có thể tái tạo cấu trúc đã bị loại bỏ.

Bước contract không đảo ngược bằng cách chạy lại ứng dụng cũ. Nếu cần khôi phục,
phải phục hồi cấu trúc cũ và dữ liệu từ bản sao lưu trước contract. Không thực
hiện rollback sau khi có ghi mới nếu chưa đối chiếu dữ liệu phát sinh.

## Kiểm tra

### Xem tower 3D

Trong trang xem bản đồ kho, chuyển nút **2D / 3D** sang **3D**. Có thể xoay,
zoom, chọn góc nhìn, lọc tower và chọn vị trí để xem thông tin. Lựa chọn vị trí
dùng chung với map 2D.

HUD được dùng lại từ repo binhco: nền xanh đậm, thanh góc nhìn phía trên trái,
thống kê phía trên phải, chú thích phía dưới trái và thanh thao tác phía dưới
phải. Nút **Xem thông tin** mở bộ lọc tower và danh sách vị trí; nút **Bản đồ
2D** quay về mặt cắt dọc. Có xoay camera tự động, đặt lại góc nhìn và toàn màn
hình. Chưa bật chức năng mô phỏng chuyển động thiết bị của demo gốc.

3D sử dụng Node, Zone và Location hiện có. Mỗi ô chứa tương ứng đúng một
Location, giữ nguyên ID, side_code và level_number. Các node đường đi, lifter,
nhập/xuất, chờ, sạc và node chưa gán loại cũng được ánh xạ mà không cần Location.
Node liên kết khu vực bằng zoneId, với tọa độ vùng làm fallback cho dữ liệu cũ.
Không tự sinh thêm ô cho các mức chưa cấu hình. Trạng thái chứa hàng, đặt trước
và thông tin khay lấy từ backend; API đọc vị trí bổ sung quan hệ tray. Không có
migration mới.

Tọa độ ngang dùng cột toàn kho nhân bước ngang chung, giữ khoảng cách giữa các
tower theo map 2D. Độ cao ô chứa dùng level_number; các node còn lại nội suy và
ngoại suy theo các mốc hàng/độ cao của ô chứa trong cùng tower. Khung và trục nâng
được dựng từ vị trí dãy chứa và node LIFTER, không mặc định đặt lifter ở giữa.
Lifter tĩnh hiển thị tại điểm dừng thấp nhất được khai báo trên mỗi trục.

Node INBOUND/OUTBOUND được dựng thành bàn nhận/trả dùng bộ mô hình cơ khí của
repo gốc tại đúng tọa độ đã quy đổi. Cao độ node là mặt con lăn, không phải chân
bàn; mặt mức 1 dùng 1.425 m minh họa để khớp mô hình bàn nạp. Ray ngang chỉ dựng
cho thành phần node có hướng nối liên tục cùng cao độ và có trạm nhận/trả.
Không tự nối trạm rời rạc hoặc tạo bàn cho các node MOVING/điểm chờ. Các bàn
này là mô hình tĩnh của vị trí chức năng, chưa phải thiết bị có telemetry.

Các node chức năng nằm trong cùng hệ tọa độ với ô chứa và được dùng làm dữ liệu
định vị. Không hiển thị nhãn, chấm node hay đường nối kỹ thuật trên mô hình 3D.
Hướng nối trong dữ liệu chỉ hình thành khi
node có cờ hướng và node đích tồn tại ở ô liền kề trong cùng tower; không nối
xuyên khoảng trống hoặc tự sinh tuyến. Có thể chọn node chức năng trong
danh sách **Xem thông tin**, dùng chung lựa chọn với 2D. Thống kê sức chứa
chỉ tính Location lưu trữ, không cộng các node chức năng.

Kích thước khung, khoảng cách tower và bước cao hiện là thông số minh họa trong
`tower-scene.ts`, chưa phải kích thước lắp đặt thực tế. Lifter chỉ xuất hiện
khi tower có node LIFTER và hiện đứng tĩnh; chưa kết nối tín hiệu thiết bị.
Mặt cắt dọc cung cấp địa chỉ ô và mức cao, còn tọa độ mặt sàn thực tế và kích
thước cơ khí sẽ cần bổ sung để thể hiện đúng tỷ lệ toàn kho.

Các bộ dựng mô hình được tái sử dụng từ repository binhco; nguồn và commit
được ghi trong `components/three/models/PROVENANCE.md`. Phần dữ liệu, chọn ô,
camera và vòng đời renderer được tích hợp riêng cho dự án này.

Kiểm tra frontend từ `manual-frontend`:

```powershell
node --test tests/*.test.cjs
npx playwright test
npm run build
```

Playwright dùng API fixture độc lập và thư mục `.next-e2e`, không ghi database
thật. Cấu hình hiện dùng Microsoft Edge đã cài trên máy.

- `tower-map.integration-spec.ts`: tạo map không cần tầng, giữ ID/địa chỉ/lịch sử,
  kiểm tra quyền sở hữu, chặn ô đang chứa/đặt trước và rollback khi lỗi.
- `tower-cleanup.integration-spec.ts`: xác nhận ba bảng và hai cột cũ không còn.
- Các test frontend kiểm tra phép chiếu, vùng module và cấu hình ba bước.

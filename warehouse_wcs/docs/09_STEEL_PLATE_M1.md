# Kho thép tấm M1 · Mặt bằng, địa chỉ và bàn giao

[Thử chọn mức và xuất khay](09_STEEL_PLATE_M1.html) · [Bản đồ dữ liệu đích](02_DATABASE_ERD.html?schema=target#location_bindings) · [Luồng thực thi](04_EXECUTION_WORKFLOW_RECOVERY.md)

## Đề xuất cho kho đang có

Trình chỉnh sửa WCS dùng một góc nhìn từ trên xuống và bộ chọn lớp. Lớp mặt sàn hiển thị chân tháp, cổng, đệm và các ô sàn. Chọn tháp M1 để mở các lớp mức kệ 01–10. Mọi lớp dùng cùng hướng nhìn và vị trí chân tháp. Trình chỉnh sửa chỉ ghi vào lớp đang chọn. Mặt cắt nhanh trong bản minh họa dùng để xem và chọn mức.

| Lớp chỉnh sửa | Đối tượng khai báo |
|---|---|
| Mặt sàn của tầng nhà | Chân tháp, vùng sàn, cổng và đệm đặt ở mặt sàn |
| M1 · Mức 01–10 | Ô theo bên và độ sâu, liên kết từng ô với địa chỉ máy |
| Tầng nhà có xe tự hành, nếu được triển khai | Đường xe, trạm và điểm chuyển tầng của thiết bị |

Khi nhập dữ liệu cũ, dùng loại TOWER/FLOOR để phân nhóm và dùng side, level, depth đã được xác nhận để đặt ô vào đúng lớp. Hiển thị trước danh sách ô thiếu địa chỉ hoặc ghép trùng để kỹ sư xử lý trước khi publish. Giữ ID vị trí WMS để bảo toàn liên kết với tồn và lịch sử.

| Khái niệm | Ví dụ | Dùng để làm gì |
|---|---|---|
| Tầng nhà | Sàn tầng 1 | Mặt bằng có hệ tọa độ riêng, có thể có đường xe |
| Mức kệ | M1, bên A, mức 03, D2 | Địa chỉ ngăn mà máy tháp có thể phục vụ |
| Hình hiển thị | Hình chữ nhật M1 trên mặt bằng, dòng 03 trong mặt cắt | Chọn, tô sáng và tra cứu cùng một khay |
| Vị trí WMS | site_id + location_id | Giữ chỗ, kế hoạch và tồn. Mã dễ đọc có thể thay đổi |
| Địa chỉ WCS | map_version_id + physical_slot_ref | Đích vật lý được ánh xạ và kiểm chứng trước khi chạy |

Trong [seed M1](../cmd/tools/seed_tower_m1/main.go), 10 mức × 2 bên × 2 độ sâu tạo 40 ô lưu trữ. Đệm và cổng là 2 điểm riêng. Tổng 42 binding ví dụ, không tính trục thang vào sức chứa. Đây là mô hình mẫu, cần đo và đối chiếu bố trí thật trước khi dùng.

## Cách biểu diễn trong WCS

- **Tháp** dùng vùng DIRECT_STORAGE. Theo DBML đích, nếu cần một submap để hiển thị thì dùng SLOT_ADDRESS cho cả M1. Binding LANE_SLOT có lane_code, depth_index và device_address chứa tower, side, level, depth cùng địa chỉ đã nghiệm thu. Không tạo 10 đồ thị giao thông chỉ để hiển thị 10 mức.
- **Sàn** có thể là vùng thủ công chỉ có vị trí WMS. Giao diện vẫn hiển thị được sàn qua dữ liệu WMS. Chỉ cần submap có tọa độ đo được, tuyến và trạm trong WCS nếu có máy tự hành hoặc thiết bị sàn do WCS quản lý.
- **Cổng** có một định danh nghiệp vụ và một trạng thái chiếm dụng cho mỗi vị trí đặt khay thật. Hai góc nhìn cùng tham chiếu cổng đó. Nếu có hai thiết bị tự động, mô hình hóa hai phía giao và nhận bằng station_flows. Chỉ sử dụng topology_links khi cần mô tả kết nối vận chuyển thật giữa các trạm. Hai mặt hiển thị không tự tạo thêm cổng.
- **Tầng xe có thể chạy** mới là lý do tách submap điều hướng theo tầng. Lúc đó bộ chọn tầng nhà và bộ chọn mức kệ vẫn độc lập. Trục lifter nội bộ M1 do adapter tháp phục vụ.

## Khai báo một lần, tránh hai bên cùng sửa danh mục

1. **Kho thép hiện hữu** giữ ID Location của WMS. Đọc TOWER và FLOOR từ hệ thống cũ để phân nhóm. Không dùng riêng x/y để suy ra tọa độ mm, bên kệ hoặc độ sâu. Báo thiếu dữ liệu nếu thiếu side, level hoặc depth ở lane double-deep.
2. **WMS → WCS** qua SyncLocationCatalog theo đặc tả v1.1. WCS ghép theo site và ID ngoài, gợi ý bằng mã khi thiết lập lần đầu, yêu cầu xác nhận nếu có nhiều ứng viên. Ô sàn thủ công nằm ngoài phạm vi tự động. Kiểm tra cả đệm lẫn cổng của kế hoạch M1.
3. **WCS** xác nhận địa chỉ máy, giới hạn tải và tài nguyên dùng chung. Chặn publish nếu hai ID cùng chiếm một đích, thiếu điểm đầu cuối hoặc có sai khác chưa xử lý. Job đang chạy vẫn giữ phiên bản cũ.
4. **Kho mới muốn vẽ trước ở WCS** có thể xuất danh sách đề xuất vị trí cho WMS duyệt và cấp ID. Sau đó dùng lại bước 2. Đây là tiện ích nhập liệu đề xuất, chưa có API ghi ngược trong Contract v1. Không tự tạo lại Location khi người dùng kéo tháp trên màn hình.

## Ranh giới công việc tại cổng

| Yêu cầu | Mốc WCS | Mốc nghiệp vụ |
|---|---|---|
| Xuất B ở D2, A chắn D1 | A ra đệm → B ra D1 → B tới cổng → trả A. Chỉ hoàn tất sau khi đủ kết quả | WMS ghi nhận B tới cổng, xác nhận lấy riêng, kết sổ đúng một lần khi đủ điều kiện |
| Chuyển B từ tháp ra ô sàn thủ công | Máy tháp kết thúc ở cổng và trả A | WMS theo dõi khâu người vận chuyển, xác nhận B đến ô sàn. Tổng tồn kho giữ nguyên |
| Chuyển B tới ô sàn tự động | Lập kế hoạch có chặng sàn và xác nhận chuyển giao thiết bị theo phạm vi đã tích hợp | Chỉ báo đến đích khi có bằng chứng tại ô sàn |

Mô phỏng HTML minh họa trường hợp người nhận lấy sau khi trả A. Nếu người nhận lấy trước, lưu sự kiện nhận độc lập. Khi trả A thất bại không tự coi toàn bộ job đã xong hoặc đưa B trở lại cổng trên màn hình.

## Tiêu chí nghiệm thu

- Xem mức 10 vẫn thấy ô sàn và cổng tại chỗ cũ. Chọn khay trong mặt cắt định vị đúng mức, bên và độ sâu trên mặt bằng.
- Hai ô cùng hình chiếu ở mức 03 và 04 có ID khác nhau. Không cho đặt ô sàn thực bên trong diện tích máy đã xác nhận là vùng cấm. Không dùng chiều cao hình mặt cắt để kiểm tra diện tích chiếm sàn.
- Kéo hình tháp trong bố cục minh họa không đổi mã ô, ID, địa chỉ PLC hoặc tồn. Dời máy thật phải tái kiểm tra bản đồ và binding.
- Đồng bộ lặp không tạo ô mới. Nếu một ô còn khay hoặc đang giữ chỗ bị vô hiệu hóa, ngăn cấp job mới và mở đối soát.

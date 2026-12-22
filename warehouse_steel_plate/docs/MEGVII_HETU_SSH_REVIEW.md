# Megvii Hetu trên máy ảo showroom

Khảo sát chỉ đọc ngày 16/12/2026, khoảng 10 giờ 36 phút giờ Việt Nam. Máy ảo ghi nhật ký theo UTC+8, sớm hơn giờ Việt Nam một giờ. Thời gian trong các trích dẫn nhật ký dưới đây dùng giờ máy ảo.

## Kết luận cho dự án kho thép

Giữ NestJS quản lý tồn và kế hoạch di chuyển giữa các vị trí. Go nhận kế hoạch, điều phối thiết bị và lưu kết quả thực tế. Nên tách giao tiếp thiết bị thành module có giao diện riêng ngay từ đầu. Chưa cần triển khai thành tiến trình độc lập. Gói khảo sát có TES và Hub-Connecter riêng, nhưng chưa cho thấy một chuỗi bắt buộc WMS → WES → TES → WCS.

## 1. Đã kiểm tra gì trên server?

SSH qua máy chủ đến hệ điều hành khách đã thành công. Gốc gói được đọc là `/data/mgks/somp/deploy/517966328112521216/unpack/srg/hetu/`.

| Bằng chứng trong gói | Kết quả | Ý nghĩa |
|---|---|---|
| hetu.yaml, các dòng image từ 10 đến 332 | Có 10 khai báo gồm auth, file-broker, hub-connecter, pc, plugin, router, telegraf, tes, web-eoms, web-tesplay. | Không thấy image mang tên wms, wes hay wcs riêng trong manifest này. Một chức năng có thể nằm trong thành phần khác hoặc hệ thống bên ngoài. |
| configs/tes-api.yaml, dòng 9 và 23 | Có địa chỉ Hub-Connecter và đường dẫn WMS kết thúc bằng /cst_wms_new. | Có cấu hình tham chiếu WMS. Chưa kiểm chứng dịch vụ đích có chạy hay đang được gọi. |
| configs/tes-http_api.yaml, dòng 1–92 | 33 trong 55 khai báo action nằm dưới hub-connecter, gồm gửi điều khiển, quản lý, dữ liệu bản đồ và trao đổi tín hiệu thiết bị. | Có cơ sở chia phần lập lịch và phần giao tiếp thiết bị. Không suy ra mọi giao tiếp đều qua HTTP. |
| Cùng file, dòng 150–174 | Nhóm plugin có 6 thao tác khởi tạo môi trường, tồn theo vùng, thêm nhiệm vụ vào/ra, dừng và xem tiến độ. Nhóm wms có một thao tác /containInfo/taskList. | Không gán sáu thao tác plugin cho API WMS. Đây là danh sách cấu hình gọi dịch vụ, chưa phải đặc tả đầy đủ API nhận lệnh của TES. |
| configs/tes-conf.yaml, dòng 141–160 | navReserveUseMemory bằng 0, enableWCSPalletLine bằng false, soloAutoStart bằng 1. Chú thích của giá trị cuối là tự khởi động mô phỏng thường. | Phân biệt khả năng đã cấu hình và tiến trình thực sự khởi động thành công. |
| Thư mục gói, /data/share, các thư mục dự án đã kiểm tra | Không tìm thấy mã nguồn Go, Java, TypeScript, JavaScript hay Python trong thư mục Hetu và /data/share. Có gói images.tar ở cấp unpack. | Đọc được cấu hình, SQL và log. Tài khoản hiện tại không có quyền Docker. Chưa đọc nội dung image hoặc kiểm chứng thuật toán trong binary. |

## 2. Đối chiếu SQL

Hai tệp sau khớp SHA-256 giữa gói triển khai và bản lưu local. Có thể dùng bản local để rà cấu trúc gốc mà không cần phụ thuộc tình trạng máy ảo.

| Tệp | SHA-256 |
|---|---|
| [tes-init.sql](../../shuttle_megvii/db/schema_original/tes-init.sql) | `0269b35dee1572c0d0a70ceda130a7d1e3eec6752f9447053400e3f26471616c` |
| [hub-connecter-init.sql](../../shuttle_megvii/db/schema_original/hub-connecter-init.sql) | `853ee648f79ebb14b012cf1617705a97399c3a7f787ee4fd78595875f74be28c` |

Trong tes-init.sql, lần theo [task](../../shuttle_megvii/db/schema_original/tes-init.sql#L347), [phụ thuộc](../../shuttle_megvii/db/schema_original/tes-init.sql#L410), [step](../../shuttle_megvii/db/schema_original/tes-init.sql#L441), [command](../../shuttle_megvii/db/schema_original/tes-init.sql#L132) và [t_station_flow](../../shuttle_megvii/db/schema_original/tes-init.sql#L606). Bản khởi tạo khớp không chứng minh schema sau migration hay dữ liệu sản xuất giống bản xuất local. Không truy vấn dữ liệu nghiệp vụ trực tiếp.

## 3. Trạng thái quan sát được

* Trong `/var/log/megvii/devops/instances/megvii.biz.hetu.tes/info.log`, lúc 11 giờ 36 phút có yêu cầu tới /api/v1/license, lỗi AuthFailed với HTTP 500 và stack panic. Supervisor ghi nhận TES thoát cùng thời điểm và trở lại trạng thái RUNNING khoảng 7 giây sau. Trạng thái này chưa xác nhận TES sẵn sàng nhận nhiệm vụ.
* Trong `/var/log/supervisor/supervisord.log`, Auth thoát với mã 0 và được khởi chạy lại nhiều lần, cách nhau khoảng 7 giây. Chưa có bằng chứng Auth gây ra lỗi license hoặc hai lỗi này gây mất SSH trước đó.
* Hub-Connecter được Supervisor ghi nhận RUNNING. Các cổng 10163 và 40002 ở trạng thái lắng nghe khi kiểm tra. Chưa kiểm chứng có thiết bị thật giao tiếp thành công.

## 4. Áp dụng cho WMS và Go

1. Giữ bước nghiệp vụ của [planner tháp đôi](../manual-backend/src/modules/jobs/services/double-deep-planner.ts#L557) làm đơn vị đối soát khay. Cấp ID riêng cho yêu cầu, lần thực thi, bước và lệnh thiết bị.
2. Bổ sung lớp tiếp nhận kế hoạch ở trước [orchestrator Banana](../../banana-system/traffic_control_banana/internal/initialize/orchestrator.go#L95). Lõi Go hiện nhận task đã phân rã. Không bắt WMS tạo sẵn tuyến đi hay chọn robot.
3. Tách trạng thái đã nhận lệnh khỏi kết quả chuyển khay. Khi bên gửi xác nhận nhưng bên nhận chưa xác nhận, giữ tài nguyên và đối soát. Không ghi khay đến đích theo suy đoán.
4. Trên màn hình theo dõi, phân biệt kết nối máy chủ, dịch vụ sẵn sàng, thiết bị khả dụng và job đã hoàn thành. Chỉ tự động phát lệnh khi phạm vi vận hành liên quan báo sẵn sàng.
5. Kiểm thử mô phỏng khi dịch vụ điều phối tạm mất liên lạc sau lúc lấy khay. WMS phải giữ được lịch sử, chưa trừ tồn, không phát lại chuyển động đã thực hiện. Kafka và Location Binding vẫn là lựa chọn của dự án, chưa xác định là giao thức Megvii dùng trong showroom.

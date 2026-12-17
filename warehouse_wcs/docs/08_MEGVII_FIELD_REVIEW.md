# Từ Megvii Hetu đến các phép thử cho warehouse_wcs

Khảo sát ngày 16/12/2026 · Máy ảo Shuttle · Phạm vi thiết kế và vận hành

**Quyết định đề xuất cho Tower M1** — Giữ Go modular monolith và PostgreSQL. Ưu tiên trả lời ba câu hỏi khi một khay đứng yên. Bước nào đang chờ? Ai đang giữ khay? Bằng chứng nào cho phép chuyển bước? Đo thời gian chờ trước khi thay thuật toán phân xe.

## 1. Mức độ tin cậy

| Nguồn trên VM | Đã đối chiếu | Giới hạn |
|---|---|---|
| Bộ cài SOMP, thư mục `unpack/srg/hetu/sql` | Đọc cấu trúc khai báo trong `tes-init.sql` và `hub-connecter-init.sql`. Tập 55 tên bảng TES khớp 55 tên tệp .ibd. Ba tên của Hub cũng khớp. | MySQL từ chối phiên client mặc định. Không đọc bản ghi hay nội dung .ibd. Chưa xác nhận thay đổi cột, chỉ mục và ràng buộc sau cài đặt. |
| Thư mục `configs` của bộ cài và `mgks.biz.hetu.tes/config_volumes` | 10 tệp YAML TES trùng từng byte, gồm cấu hình, hai tệp API và bảy ngôn ngữ. Phân tích nội dung từ bản tiếng Anh. | Tệp cấu hình không chứng minh mọi tính năng đang bật. |
| Cấu hình Grafana và Telegraf | Ba dashboard có 19, 7 và 34 phần tử cấp đầu, gồm cả phần tử bố cục. Tệp khởi tạo InfluxDB đặt thời hạn 15 ngày cho Telegraf. | Là định nghĩa dashboard, không có kết quả đo hiệu suất hoặc xác nhận thời hạn đang chạy. |
| Log TES và Hub hiện tại cùng các bản xoay còn lưu | Đếm được 19.285 dòng chứa `health check error` trong TES và 69 trong Hub. Auth tiếp tục ghi lỗi kiểm tra license. Tại thời điểm xem Docker, Hub chạy, TES vắng mặt. | Số dòng không phải số sự cố độc lập. Chưa thu được dấu vết trọn vẹn của một lần vận chuyển. |

Chỉ phân tích các thành phần liên quan đến WCS. Không sao chép mã nguồn hãng, dữ liệu kho, khóa, mật khẩu hoặc log thô. Không chạy SQL cài đặt, gọi API điều khiển hay thay đổi dịch vụ.

## 2. Ai điều phối và ai kết nối thiết bị?

Trong bộ cài này, Hub có `device`, `device_callback`, `hub_config`. TES có nhiệm vụ, phụ thuộc, lệnh, bản đồ, bàn giao và trạng thái điều hướng. Trong 55 action HTTP khai báo phía TES, 33 trỏ tới Hub, 8 tới Web EOMS, 6 tới Plugin, 5 tới Auth, còn lại mỗi nhóm TES, Conveyor và WMS một action. Đây là các đích gọi theo cấu hình, không phải danh sách API công khai tiếp nhận lệnh WMS.

**Suy luận** — Nhiều bằng chứng đặt phần lập kế hoạch ở TES. Chưa xác nhận Hub nhận một yêu cầu vận chuyển và tự tổ chức đội xe. Trong [sơ đồ hiện tại](00_OVERALL_ARCHITECTURE.html), phương án tích hợp Megvii được giữ ở mức dự kiến cho tới khi có hợp đồng đúng phiên bản.

| Trường hợp tích hợp | Ai chọn xe, giữ đường, giải xung đột? | Cần chứng minh trước khi triển khai |
|---|---|---|
| Giao mục tiêu cho hệ thống hãng | Một bộ điều phối của hãng được xác nhận qua hợp đồng | Nhận mục tiêu, tra cứu theo ID, phát lại yêu cầu, hủy, khôi phục và bàn giao |
| WCS trực tiếp điều phối | WCS chịu trách nhiệm trong vùng được giao | Adapter có giao thức được hỗ trợ, truy vấn trạng thái đáng tin cậy, thử nghiệm cách ly và nghiệm thu riêng |

Mỗi vùng chỉ có một bên cấp quyền di chuyển. Kiểm tra theo phiên bản sản phẩm và phạm vi vùng trước khi chọn adapter. Không suy diễn quyền điều khiển từ tên cổng hoặc tên service.

## 3. Đối chiếu chức năng và khoảng trống

| Bằng chứng trong Hetu | warehouse_wcs hiện có | Đề xuất và phép thử |
|---|---|---|
| `task`, `step`, `command` có ID riêng. Có bảng phụ thuộc ở cả task và step. Step phân biệt phụ thuộc hoàn tất và phụ thuộc sự kiện. | [step_dependencies](../db/migrations/000001_init_wcs.up.sql#L266) có loại, tên và điều kiện sự kiện. [Query hiện tại](../db/query/execution.sql#L123) giải phóng FINISH. | Chỉ cho phép loại đã thực thi. Kiểm thử sự kiện đến sớm, lặp, sai khay, sai execution và đến sau hủy. |
| 21 mẫu thông báo tiếng Anh giải thích lý do chưa tách được bước, gồm trạm hết chỗ, kiện chắn, xe đã gắn với kiện và bước trước đang chạy. | [Scheduler](../internal/execution/engine.go#L424) có nhánh chờ vòng sau khi thiếu thiết bị, adapter phù hợp hoặc không lấy được lease. | Lưu lý do chờ theo lần chuyển trạng thái. Hiển thị thời điểm bắt đầu chờ và tài nguyên gây chờ. Không ghi mới ở mọi vòng quét. |
| `command` tách `send_status` và `cmd_status`. Từ điển có các mốc gửi, ACK, phản hồi, hoàn tất. | [commands](../db/migrations/000001_init_wcs.up.sql#L277) đã có hai trường. [MarkCommandAcked](../db/query/execution.sql#L165) có điều kiện trạng thái, MarkCommandResult cập nhật theo ID. | Kiểm thử ACK đến sau kết quả, hai kết quả đồng thời và phản hồi mâu thuẫn. Chỉ một transaction được tạo hiệu ứng hoàn tất. |
| `t_station_flow` lưu cả hai step, trạng thái, giờ đến và giờ xong của mỗi phía. `map_station` có buffer, vùng chờ, trạm ghép và giới hạn task. | [station_flows](../db/migrations/000001_init_wcs.up.sql#L344) có hai bên và giờ xong. Chưa thấy query thực thi hai phía trong db/query. | Ghi thêm hai mốc đến hoặc suy ra từ sự kiện. Khi chỉ bên gửi báo xong, giữ lượt cổng, chưa xác nhận bàn giao. |
| `map_draft`, `map_history`, `map_sub_map`, `map_link` và `map_ver` của điều hướng. Node có loại ray, hạn chế quay, dừng và tránh. Edge có giới hạn kích thước, tải và hướng. | WCS đã có map_versions và kiểm tra binding theo phiên bản. | Khi publish V2 lúc job V1 đang chạy, giữ nguyên binding V1 hoặc dừng để đối soát. Chặn hai phiên bản cấp trùng cùng một tài nguyên vật lý. |
| `t_navi` phân biệt kế hoạch, phần giữ chỗ, thông tin chặn và số lần lập kế hoạch. `t_navi_loop` ghi vòng chờ và cách xử lý. `t_navi_avoid` lưu đường tránh. | Có traffic_zones và resource_leases. | Với Shuttle, lưu quan hệ xe chờ tài nguyên nào, ai đang giữ, thời điểm và phiên bản bản đồ. Tái hiện vòng A → B → C → A trên simulator trước khi tự giải quyết. |
| `abnormal` có cấp độ, số lần, lý do giải tỏa, thiết bị và nhiệm vụ. `device_error` lưu khoảng thời gian lỗi. | [alarms](../db/migrations/000001_init_wcs.up.sql#L439) đã có xác nhận và thời điểm đóng. | Gom cảnh báo lặp theo kho, thiết bị, mã và đợt sự cố. Phân biệt xác nhận đã xem với phục hồi có bằng chứng. |
| `simulation_info` có mục tiêu, kết quả, số xe, thang, tồn ban đầu, tỷ lệ pallet chắn. `simulation_flow` có vùng, lượng đơn và khoảng cách thời gian. | [VirtualTower](../internal/gateway/simulator/virtual_tower.go#L48) giữ trạng thái trong RAM. | Cố định dữ liệu đầu vào, seed và phiên bản planner. Tách vòng đời simulator khỏi WCS để thử restart sau khi lấy khay. |

### Hai chi tiết dễ hiểu sai

- Trong chú thích SQL, `carry_mode` của task dùng 0 cho bàn giao kiện và 1 cho xe đi qua bản đồ. Ở map_station, 0 lại chỉ không giới hạn và 2 chỉ kiện. Adapter nên ánh xạ riêng từng trường sang tên nghiệp vụ. Không dùng chung enum số.
- Chú thích SQL và từ điển tiếng Anh mô tả khác nhau ở một số mã lệnh trung gian. Cần mẫu giao thức đúng phiên bản trước khi ánh xạ. Bảng `frame` có barcode, tải trọng và vị trí. Tên bảng này chưa chứng minh đó là khung hình playback.

## 4. Triển khai đầu tiên trên Tower M1

**Ví dụ** — Khay A chắn khay B. WMS giữ chỗ ô đệm và gửi EXPLICIT_PLAN. Nếu ngoại lệ xảy ra sau khi A đã được lấy, WCS phải giải thích được ai đang cầm A trước khi chạy bước kế tiếp.

| Kịch bản | Dữ liệu cần thấy | Điều kiện đạt |
|---|---|---|
| Không tìm ra máy phù hợp | Phân biệt máy bận, thiếu capability và thiếu adapter | Máy bận được chờ. Cấu hình thiếu có cảnh báo rõ ràng. Giữ nguyên thời điểm bắt đầu nếu lý do không đổi. |
| Hai lệnh tranh cùng cổng | Mã cổng, step đang giữ, thứ tự chờ | Chỉ cấp một lượt. Gửi lại không tạo thêm lượt. Sau restart vẫn truy ra bên giữ. |
| Một phía đã giao, bên kia mất liên lạc | Mã khay, hai step, mốc đến và hoàn tất từng phía | Không giải phóng cổng hoặc ghi nhận xuất chỉ dựa vào ACK. Dữ liệu mâu thuẫn phải đối soát. |
| Simulator đã lấy A, WCS khởi động lại | ID lệnh, vị trí quan sát, khay trên máy và lease | Không lấy A lần nữa. Khi chưa đủ bằng chứng, không cấp lại máy và không đưa B ra. |
| Hai phản hồi hoàn tất đến đồng thời | Command, movement, thứ tự outbox và số lần chuyển trạng thái | Một lần cập nhật hiệu lực và một sự kiện hoàn tất tương ứng. ACK muộn không đảo ngược kết quả. |

Thiết kế tối thiểu cho lý do chờ gồm `step_id`, `reason_code`, `resource_id`, `since` và `cleared_at`. Tách mã nội bộ khỏi câu dịch. Cảnh báo chỉ mở khi chờ vượt ngưỡng nghiệp vụ hoặc phát hiện thiếu cấu hình. Khi một phụ thuộc chung lỗi, hiển thị một sự cố gốc kèm danh sách job chịu ảnh hưởng.

## 5. Đo trước khi tối ưu

Ba dashboard trong bộ cài phân biệt sức khỏe phần mềm, năng suất vận hành và kết quả mô phỏng. Các bảng analyse_task_2, analyse_step_2 và analyse_robot tách thời gian chạy rỗng, có tải, chờ bàn giao, đổi tầng và trạng thái xe. Các công thức dưới đây do dự án đề xuất.

| Chỉ số | Cách đo trong warehouse_wcs | Quyết định hỗ trợ |
|---|---|---|
| p95 chờ cấp máy | Từ lúc bước sẵn sàng đến khi cấp máy, tách theo lý do | Thiếu thiết bị hay tranh tài nguyên |
| p95 chờ bàn giao | Từ khi bên đầu tiên đến trạm tới lúc cả hai hoàn tất, báo riêng lượt chưa xong | Tắc cổng, buffer hay thiết bị nhận |
| Tỷ lệ quãng đường rỗng | Tổng quãng đường không tải chia tổng quãng đường có quan sát, bỏ kỳ không di chuyển | So sánh chiến lược phân xe |
| Số lần đảo khay trên mỗi đơn xuất | Tổng lần dời kiện chắn chia số đơn xuất hoàn tất trong cùng tập đơn | Điều chỉnh bố trí và kế hoạch double-deep |
| Khay mỗi giờ | Số khay bàn giao duy nhất chia thời gian mô phỏng tính theo giờ | So sánh cấu hình kho, không nhầm tốc độ tua nhanh với năng suất |
| Sự cố chưa đối soát | Đếm theo đợt và tuổi của sự cố mở | Không chấp nhận phương án nhanh hơn nhưng làm mất dấu khay |

Thí nghiệm đầu tiên dùng cùng bản đồ, cùng tập yêu cầu và seed cho từng cặp so sánh. Chạy ba mức đơn xuất có khay chắn 0%, 25%, 50%. Giữ số máy cố định trước khi thay đổi sức chứa cổng. Tách thời gian mô phỏng khỏi thời gian thực. Báo cả đơn tồn cuối kỳ để tránh kết luận sai từ các đơn hoàn tất sớm.

## 6. Những gì cần giữ ở mức giả thuyết

Từ điển tiếng Anh có 47 nhóm, 710 mục deviceErr, 11 nhóm deviceErrType và 708 mục errorMsg. Nhiều mục là thông tin chẩn đoán, không thể cộng thành số lỗi riêng biệt. Có mô tả lập lại đường, tránh xe và xử lý vòng chờ. Chưa nhận diện được thuật toán cụ thể, bảo đảm chống deadlock, trình tự bàn giao thực tế hoặc hiệu năng. Cần trace ứng dụng đã ẩn dữ liệu nhạy cảm và tài liệu tích hợp đúng phiên bản để xác nhận.

Đọc cùng [bài học từ Banana](07_BANANA_MEGVII_REVIEW.md) và [kế hoạch nghiệm thu](06_IMPLEMENTATION_ROADMAP.md).

# Kinh nghiệm từ Banana và Megvii cho warehouse_wcs

Ngày rà soát 16/12/2026 · Đề xuất kỹ thuật cho Tower M1 và Shuttle

## Quyết định cần giữ qua các phiên bản

WMS giữ sổ tồn, giữ chỗ nghiệp vụ và xác nhận bàn giao. WCS quản lý vị trí vật lý quan sát được, tuyến đi, thiết bị và tiến độ thực thi. Khi hai bên chưa thống nhất vị trí khay, khóa phạm vi liên quan để đối soát. Việc nhận được sự kiện mới hơn theo giờ máy chưa đủ để quyết định bên nào đúng.

Ví dụ xuất khay sâu có khay chắn phía trước. Theo [Contract v1](03_WMS_WCS_CONTRACT.md), WMS có thể giữ chỗ đệm rồi gửi EXPLICIT_PLAN gồm các lần chuyển giữa vị trí logic. WCS kiểm tra binding theo phiên bản bản đồ, chọn máy và thực thi. Nếu chỉ có GOAL_BASED mà chưa được phép di chuyển khay chắn, trả PLAN_REQUIRED trước khi gửi lệnh. Đến cổng và bàn giao xong là hai mốc riêng.

## Dấu vết trong Banana

Các đường dẫn dưới đây tính từ D:/Projects/warehouse. Backend quản lý kho cũ cũng dùng tên WCS. Bảng này phân biệt vai trò theo dữ liệu mà từng thành phần xử lý.

| Bằng chứng | Hệ quả | Cách áp dụng |
|---|---|---|
| warehouse_system_banana/apps/api-warehouse/src/job/job-dispatcher.service.ts, dòng 179–202 và 253–328. Dispatcher tra node, tầng, workflow step, loại máy và gửi task qua outbox. | Thay topology hoặc loại máy có thể kéo theo thay đổi backend kho. | Giữ outbox. Chỉ trao đổi site, vị trí logic, khay, yêu cầu và các movement đã được phép. Adapter WMS chịu trách nhiệm dịch mã. |
| traffic_control_banana/internal/service/orchestrator/orchestrator.go, dòng 1067–1179 và internal/service/map_state/kafka_consumer.go của cùng dự án, dòng 283–292. TCS cập nhật RAM và phát sự kiện vị trí. Consumer phải chống sự kiện phản hồi trễ, có nhánh riêng cho MANUAL. | Tách DB vẫn có thể tạo vòng cập nhật giữa hai hệ thống. | Tách số tồn, trạng thái quan sát và trạng thái giữ chỗ. Dùng execution_id, sequence, event_id để nhận biết phát lại. Thao tác tay trong vùng tự động cần đối soát trước khi cho vùng chạy lại. |
| traffic_control_banana/internal/service/orchestrator/orchestrator.go, dòng 2822–2890. Hàm đọc khóa Redis trả về cùng kết quả khi thiếu khóa và khi đọc lỗi. Ghi bằng SET, xóa bằng DEL theo thiết bị. | Riêng lớp Redis này không chứng minh được quyền sở hữu. Banana còn kiểm tra RAM và DB nên chưa thể kết luận đã cấp máy trùng. | PostgreSQL quyết định quyền cấp tài nguyên. Chỉ chủ sở hữu hiện hành được nhả. Không suy ra thiết bị rảnh từ TTL hết hạn hoặc cache lỗi. |
| traffic_control_banana/internal/service/orchestrator/storage_admission_test.go và orchestrator_test.go. Có kiểm thử xếp hàng, giữ vùng và dùng tiếp cùng Shuttle. | Đây là yêu cầu vận hành có thể tái dùng. | Chuyển từng hành vi thành test theo resource_id, quan hệ phụ thuộc và thiết bị đang giữ khay. Cấu hình chính sách theo layout, tránh gắn cứng tên bước của Banana. |

## Việc cần kiểm chứng trong code mới

1. **Hai phản hồi hoàn thành đến đồng thời.** [HandleDeviceEvent](../internal/execution/engine.go#L593) đọc trạng thái trước transaction. [MarkCommandResult](../db/query/execution.sql#L174) cập nhật theo ID. Hai handler có thể cùng vượt qua bước kiểm tra. Cần test đồng thời trên PostgreSQL và kiểm tra cả số sự kiện outbox. Đề xuất chuyển trạng thái có điều kiện trong transaction. Chỉ handler chuyển trạng thái thành công mới được cập nhật movement và ghi outbox. Nếu kết quả mâu thuẫn, lưu bằng chứng và chuyển đối soát.
2. **Restart không làm mất trạng thái thiết bị giả lập.** [VirtualTowerAdapter](../internal/gateway/simulator/virtual_tower.go#L48) lưu trạng thái trong RAM. Bước đầu giữ cùng simulator khi tạo lại engine và kiểm tra không đăng ký callback trùng. Sau đó chạy simulator ở tiến trình riêng để thử dừng hẳn WCS khi thiết bị đang làm việc.
3. **Giữ tài nguyên khi chưa đủ bằng chứng.** [DeleteExpiredResourceLeases](../db/query/execution.sql#L194) chỉ dọn lease hết hạn khi step và job đã hoàn tất. Giữ điều kiện này khi tối ưu. Kiểm tra thêm đường nhả chủ động và việc xử lý thiết bị không phản hồi lúc startup.

## Các ca nghiệm thu đề xuất

| Mốc | Tình huống | Điều kiện đạt |
|---|---|---|
| M1 | Cùng command nhận hai CMD_COMPLETED đồng thời | Một lần hoàn tất movement, một sự kiện tương ứng. Nếu là bước cuối, đúng một execution.completed. |
| M1 | Đã lấy khay, mất ACK rồi WCS restart | Đối chiếu command key, thiết bị và khay. Không phát lại thao tác lấy khi chưa rõ kết quả. |
| M1 | Thiết bị không trả lời sau restart | Không giao máy cho job khác. Hiển thị lý do và bước đối soát. |
| M1 | Hai job cùng cần một cổng độc quyền | Chỉ một job được dùng cổng. Gửi lại cùng yêu cầu không thêm lượt. Khi bàn giao xong mới chuyển lượt theo chính sách. |
| M1 | Sự kiện vị trí cũ đến sau khi khay đã rời ô | Không làm ô trống trở thành ô có khay. Phát hiện thiếu sequence và yêu cầu đọc lại. |
| M1 | Hàng đã đến cổng nhưng chưa có xác nhận nhận hàng | WMS chưa kết sổ xuất. Sau khi nhận xác nhận lặp, chỉ ghi một giao dịch. |
| Shuttle | Bước sau yêu cầu chính xe đang giữ khay, xe khác gần hơn | Giữ xe cũ cho tới khi có bàn giao xác nhận. |
| Shuttle | Hai vùng có hàng đợi độc lập nhưng dùng chung một thang | Hai vùng tiến hành song song ở phần độc lập, không cấp trùng thang. |

## Cách bổ sung bằng chứng Megvii

Lần khảo sát tiếp theo đã đối chiếu cấu trúc 55 bảng TES, 3 bảng Hub, cấu hình và dashboard. Xem [bằng chứng và kế hoạch áp dụng](08_MEGVII_FIELD_REVIEW.md). Các câu hỏi về hành vi khi chạy vẫn cần trace thực tế.

Khảo sát trước đây xác nhận có TES, Hub-Connecter, cấu hình mô phỏng và từ điển lỗi. Log ghi nhận Auth gặp HTTP 500 khi lấy license, TES báo không kết nối được Auth. Chưa xác minh thuật toán phân xe, quyền giữ đường, cơ chế khôi phục hoặc khả năng Hub-Connecter tự điều phối. Chưa đủ cơ sở để cam kết bỏ TES khi triển khai [kiến trúc đích](00_OVERALL_ARCHITECTURE.html).

Khi có môi trường thử được phép, chọn một ca nhập, một ca xuất và một ca bị gián đoạn. Với mỗi ca, lưu phiên bản hệ thống, thứ tự sự kiện đã ẩn dữ liệu nhạy cảm, mã tương quan, bên quyết định từng bước, thời điểm nhả tài nguyên và bằng chứng bàn giao. Phân biệt quan sát trực tiếp với suy luận. Chuyển hành vi có ích thành test trên simulator riêng.

| Câu hỏi | Bằng chứng cần có | Quyết định phụ thuộc |
|---|---|---|
| Ai nhận yêu cầu từ A đến B, chọn xe và giữ đường? | Hợp đồng API của hãng và trace cùng nhiệm vụ xuyên các service | Tích hợp ở TES hay tầng thiết bị. Mỗi vùng chỉ có một bên điều phối giao thông. |
| Sau mất liên lạc có truy vấn lại được lệnh cũ không? | ID xuyên suốt, trạng thái trước và sau kết nối lại | Quy tắc tiếp tục hoặc chuyển đối soát của adapter. |
| Khi nào một cổng được coi là trống? | Sự kiện từ hai phía bàn giao và thời điểm cập nhật tồn | Điều kiện nhả cổng, hoàn tất execution và ghi nhận hàng. |

Chỉ tối ưu phân xe sau khi các ca đúng trạng thái đã đạt. So sánh trên cùng layout, tập đơn và seed mô phỏng. Đo số khay hoàn thành mỗi giờ, p95 thời gian chờ cổng, quãng đường rỗng và số lần cần đối soát. Loại phương án tạo lệnh trùng hoặc mất dấu khay dù năng suất cao hơn.

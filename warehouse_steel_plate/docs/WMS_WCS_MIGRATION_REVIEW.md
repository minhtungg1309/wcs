# Tách WMS kho thép tấm và Go WCS

**Cập nhật sau khi kiểm tra dữ liệu Megvii Hetu** — [Đối chiếu SQL, phân quyền năm thực thể và thiết kế bàn giao](MEGVII_WMS_WCS_REVIEW.md). Ưu tiên phần cập nhật này khi thiết kế Location Binding và tách bước nghiệp vụ khỏi bước thiết bị.

**Khuyến nghị quyết định kiến trúc · 16/12/2026**

Giữ luồng thủ công đang dùng. Chốt hợp đồng vận chuyển và thử một luồng xuyên suốt từ WMS tới bộ mô phỏng ngay trong giai đoạn đầu. Phát triển Go WCS độc lập sau khi đã chứng minh WMS có thể nhận kết quả chính xác, kể cả khi mất kết nối giữa hai lần di chuyển. Chưa xóa Node, chưa tắt luồng sự kiện của Banana, chưa giao tồn kho cho Go.

Phạm vi là đọc tĩnh mã và tài liệu tại `D:/Projects/warehouse_steel_plate` và `D:/Projects/banana-system/traffic_control_banana`. Những tên API, trạng thái, bảng và thông điệp ghi là đề xuất dưới đây chưa được triển khai trong lần đánh giá này. Chưa kiểm tra dữ liệu, chỉ mục trên máy chủ đang chạy, cấu hình broker thực tế hay tín hiệu thiết bị.

## 1. Đánh giá từng kết luận trong đoạn trao đổi

| Nhận định | Đánh giá và quyết định |
|---|---|
| Giữ WMS, làm xong toàn bộ WCS rồi mới nối | Giữ hành vi MANUAL. Nối thử sớm vì mô hình lệnh, điểm ghi tồn và xử lý hủy quyết định WCS cần lưu gì. |
| Một web, hai chương trình, hai DB | Hợp lý cho đích đến. Dùng chung đăng nhập và phạm vi kho. Mỗi dịch vụ kiểm tra quyền và tự quản lý migration. Có thể dùng chung máy chủ PostgreSQL với DB và tài khoản riêng. |
| Chỉ nối bằng location_code | Chỉ đủ để tìm địa chỉ nếu biết kho và mã luôn ổn định. Cần thêm định danh khay, lần thực thi, bước, phiên bản và kết quả vật lý. |
| Hai loại lệnh, đúng sáu sự kiện | Đoạn gửi không liệt kê sáu sự kiện. Số lượng phụ thuộc cách tách bước, xử lý hủy và phục hồi. Hai topic cho vận chuyển là khả thi. Đồng bộ danh mục và đối soát còn cần giao thức riêng. |
| Bỏ Debezium | Có thể không dùng ở tích hợp mới nếu có cơ chế xuất bản bền vững thay thế. Chưa có cơ sở tắt hạ tầng đang cấp sự kiện cho Banana chỉ từ tên topic. |
| Chỉ tách bản đồ khi UI mới hoàn thành | Chưa đủ. Phải chuyển cả logic tính độ sâu, tạo địa chỉ, ràng buộc dữ liệu, báo cáo và luồng nhập xuất phụ thuộc Node. |
| Dừng khẩn cấp qua HTTP dưới 50 ms | Loại cam kết này khỏi thiết kế. Web có thể yêu cầu tạm dừng vận hành. Chức năng dừng khẩn cấp cần giải pháp an toàn máy được đánh giá và kiểm chứng tại công trình. |

## 2. Những phụ thuộc thực tế

### WMS kho thép

Các đường dẫn trong bảng tính từ thư mục dự án kho thép. Số dòng tương ứng với bản mã đã đọc.

| Bằng chứng | Ý nghĩa khi chuyển đổi |
|---|---|
| [Prisma](../manual-backend/prisma/schema.prisma#L197), dòng 197, 364, 487, 587 | Warehouse có warehouse_type. Location.node_id bắt buộc, duy nhất và xóa liên đới từ Node. Tray tách location_id và handoff_location_id. Job có outbound_steps và thứ tự trong lô. Chưa có định danh riêng cho mỗi lần WCS thực thi. |
| [SQL hợp nhất](../manual-backend/prisma/sql/warehouse-unified-schema.sql#L161) | Đã có script tạo unique theo (warehouse_id, code) cho ô chưa xóa. Prisma chỉ thể hiện index thường trên code. Phải kiểm tra DB trước khi kết luận thiếu hoặc thêm ràng buộc. Xóa mềm cho phép tái sử dụng mã. |
| [Tower map](../manual-backend/src/modules/warehouse/map/tower-map.repository.ts#L453) | Trình thiết lập gán nhãn theo cột và dùng Node để tạo Location. Cho hai trình sửa cùng ghi vào đây sẽ tạo hai nguồn sửa địa chỉ. |
| [Planner](../manual-backend/src/modules/jobs/services/double-deep-planner.ts#L117) và [tài liệu tháp đôi](DOUBLE_DEEP_PUTAWAY_RETRIEVAL.md) | Mã tính bên vật lý theo x so với lifter_x, rồi xếp gần/sâu theo khoảng cách. side_code có thể là nhãn cột A, B, C. Cần đối chiếu thực địa trước khi biến nó thành LEFT/RIGHT. |
| [Luồng di chuyển](../manual-backend/src/modules/jobs/repositories/prisma-tray-movement.repository.ts#L283), dòng 283–376, 1208–1375 | Khi bắt đầu xuất, WMS lưu kế hoạch. Ghi nhận tới cổng có thể áp dụng nhiều bước. Xác nhận cuối có thể áp dụng bước còn lại, đưa số tấm và khối lượng khay về 0, ghi giao dịch xuất khi có hàng. Luồng hiện tại cũng cho phép một số trường hợp xác nhận trực tiếp. |
| [Màn hình lệnh](../manual-frontend/app/(app)/jobs/components/ModalJobDetail.tsx#L141) và [hủy](../manual-backend/src/modules/jobs/repositories/prisma-job.repository.ts#L123) | Người dùng có thể ghi nhận tới cổng. Hủy hiện kiểm tra cổng khi đang xuất rồi cập nhật trong DB. Với AUTO, thiết bị có thể đã lấy hàng trước khi cổng báo bận. |
| [Hàng đợi](../manual-backend/src/modules/jobs/services/tray-movement.service.ts#L35) | Có logic thử chạy tiếp lô và phát sự kiện nội bộ. Cần kiểm soát cả luồng tự chạy tiếp khi chuyển chế độ. EventEmitter nội bộ không bảo đảm gửi sang Go sau khi tiến trình chết. |

[Tài liệu kiến trúc cũ](WMS_WCS_ARCHITECTURE.html#L531) đề cập một Map Master sửa cả zone, node, direction và location. Có thể giữ một màn hình điều phối, nhưng sau khi tách phải chỉ định nguồn ghi cho từng đối tượng. Giai đoạn chuyển tiếp, nhập bản đồ cũ sang Go dưới dạng bản nháp một chiều, kiểm tra rồi công bố. Không cho chỉnh cùng một trường ở hai bên.

### Go hiện có trong Banana

Đối chiếu [hợp đồng Banana](../../banana-system/INTERFACES.md) với mã nguồn cho thấy đây là bộ điều phối giao thông và thiết bị (TCS) có thể tái sử dụng để xây WCS. Kho thép là một ứng dụng khác với backend Banana.

* [Khởi tạo orchestrator](../../banana-system/traffic_control_banana/internal/initialize/orchestrator.go#L87) tạo bộ tìm đường, dịch vụ Shuttle, Lifter, AMR và Kafka reader nhận `outbox.event.task.created`. [TaskPayload](../../banana-system/traffic_control_banana/internal/models/task.go#L10) chứa thứ tự, phụ thuộc, thiết bị, node, workflow và container. Lệnh chỉ có khay và hai địa chỉ cần lớp phân rã thành task trước khi vào lõi hiện có.
* [Orchestrator](../../banana-system/traffic_control_banana/internal/orchestrator/orchestrator.go#L1239) phát `task.tcs.updated`, `job.status.update`, `location.tcs.updated`, `container.tcs.updated`. Cần chuyển các kết quả liên quan thành sự kiện có nghĩa với WMS thép. Không nối thẳng mọi cập nhật thiết bị vào sổ kho.
* [SQLC](../../banana-system/traffic_control_banana/sqlc.yaml) dùng db/schema.sql. [Truy vấn task](../../banana-system/traffic_control_banana/db/query/task.sql) đọc và cập nhật task, ghi task_route. Đổi topic vẫn để lại phụ thuộc DB. [Thiết kế phase 1](../../banana-system/traffic_control_banana/db/schema_tcs_phase1_recommended.dbml) đã phác thảo inbox, outbox, execution_job, execution_task, resource_lease, location_projection và device_command. Đây là cơ sở thiết kế, chưa chứng minh runtime dùng các bảng này.
* Có [mô phỏng AMR](../../banana-system/traffic_control_banana/cmd/tools/amr_simulator). Cần kiểm thử riêng tình huống tháp, cổng, ô đệm và xác nhận chuyển khay. Bắt đầu bằng bộ mô phỏng nhận lệnh và phát kết quả từng bước, sau đó nối lõi điều phối Go. Giữ luồng Banana cũ tách riêng trong suốt thử nghiệm.

## 3. Tình huống quyết định thiết kế

Theo [kế hoạch xuất ô sâu](../manual-backend/src/modules/jobs/services/double-deep-planner.ts#L557), giả sử A chắn phía trước B. Yêu cầu xuất B. Ký hiệu N là ô gần, D là ô sâu, T là ô đệm, P là cổng. Bảng mô tả sau từng lần đặt khay đã xác nhận.

| Mốc | N | D | T | P | Giao dịch xuất B |
|---|---|---|---|---|---|
| Ban đầu | A | B | — | — | Chưa |
| 1. Đưa A từ N ra T | — | B | A | — | Chưa |
| 2. Kéo B từ D ra N | B | — | A | — | Chưa |
| 3. Đưa B từ N ra P | — | — | A | B | Chưa |
| 4. Trả A từ T về N | A | — | — | B | Chưa |
| Xác nhận đã bàn giao B và cổng trống | A | — | — | — | Một lần theo nghiệp vụ xuất toàn khay hiện tại |

Nếu mất điện sau bước 1, gửi lại yêu cầu lấy B từ D có thể gây sai vị trí A. Nếu chỉ nhận AT_PORT ở bước 3, WMS chưa biết bước 4 đã thành công. Nếu gọi lại phương thức xác nhận thủ công, hệ thống có thể tự ghi bước 4 theo kế hoạch. Với xuất ô gần, hàm outboundArrivalStepCount còn gộp bước PULL_FORWARD ngay sau OUTBOUND. Vì vậy không dùng nguyên hai hàm xác nhận thủ công làm bộ nhận sự kiện AUTO.

**Khuyến nghị giai đoạn đầu** giữ WMS chọn khay, đề xuất ô, duyệt và giữ chỗ toàn bộ kế hoạch có ảnh hưởng tới vị trí hàng. Go kiểm tra khả thi, phân rã từng bước thành hành động thiết bị, quyết định đường đi, thứ tự tài nguyên và báo kết quả thực tế. Mỗi lần chuyển giữa hai địa chỉ quản lý phải có step_id và tray_id. Một bước có thể cần nhiều task thiết bị. Không phát sinh giao dịch tồn cho từng task.

Nếu sau này giao Go tự chọn ô đệm, Go phải xin WMS giữ chỗ trước khi chuyển vào ô có quản lý tồn. Với điểm trung gian chỉ thuộc thiết bị, Go quản lý nội bộ và báo khay đang vận chuyển. Chưa để hai bên tự lập hai kế hoạch đảo khay cho cùng một lệnh.

## 4. Thiết lập và đồng bộ

| Chức năng trên cùng web | Nguồn dữ liệu và quyền sửa |
|---|---|
| Cấu trúc, QR, sức chứa, chính sách lưu trữ | WMS quản lý kho, vùng, tháp, làn, tầng, độ sâu, STORAGE, BUFFER, HANDOFF, khóa nghiệp vụ và giữ chỗ. |
| Bản đồ kỹ thuật và thiết bị | Go quản lý đồ thị, điểm tiếp cận, hướng, thiết bị, trạng thái sẵn sàng, khóa đường và phiên bản bản đồ. |
| Liên kết và kiểm tra trước khi bật | Go lưu liên kết từ (warehouse_id, location_id) tới điểm tiếp cận và địa chỉ vật lý. WMS hoặc giao diện đọc kết quả kiểm tra. Nhiều ô sâu có thể dùng chung điểm tiếp cận nhưng cần phân biệt đích vật lý. |
| Giám sát | Giao diện ghép số liệu WMS và trạng thái Go bằng ID, hiển thị thời điểm nhận gần nhất. Mất tín hiệu phải đánh dấu dữ liệu cũ. Không dùng dữ liệu màn hình để ghi tồn. |

**Định danh.** Dùng ID ổn định của WMS làm tham chiếu ngoài, kèm code để hiển thị, quét và đối chiếu. Không tạo khóa ngoại xuyên DB. Nếu đổi mã, liên kết vẫn thuộc ID cũ. Xóa rồi tạo lại cùng mã phải gán lại. Nếu đổi ý nghĩa vật lý của một ô, buộc kiểm tra lại liên kết. Phân biệt warehouse_type với chế độ thực thi. Cho phép chọn theo tháp hoặc vùng nếu kho hỗn hợp, lưu chế độ đã chọn trên từng lần thực thi. Kho chưa cấu hình tiếp tục chạy MANUAL.

**Quy trình đề xuất**

1. WMS cung cấp snapshot theo kho có revision, danh sách ID, code, loại ô, làn, tầng, độ sâu, trạng thái và giới hạn cần cho vận chuyển. Go lấy khi khởi tạo và khi phát hiện thiếu bản cập nhật. Thông báo thay đổi có phiên bản, gồm cả vô hiệu hóa và xóa. Có thể dùng API lấy thay đổi theo revision để giữ hai topic vận chuyển.
2. Kỹ sư gán điểm tiếp cận, kiểm tra đúng kho, địa chỉ không mơ hồ, đủ cổng và ô đệm, các tuyến cần dùng khả thi. Chỉ công bố phiên bản khi các ô thuộc phạm vi AUTO đã đạt. Không bắt buộc ánh xạ ô thủ công ngoài phạm vi này.
3. WMS chặn lệnh mới nếu ô bị khóa nghiệp vụ. Go kiểm tra thêm khả năng tiếp cận, trạng thái thiết bị, phiên bản và tài nguyên trước khi nhận. Khóa mới khi đang chạy phải phân biệt trước và sau khi lấy khay. Không tự giải phóng vị trí khi chưa biết khay ở đâu.
4. Go trả khả năng phục vụ cho WMS theo ô hoặc vùng qua API hoặc sự kiện khi cần. Nếu WMS chưa biết sự cố thì Go vẫn phải từ chối với lý do cụ thể. WMS sở hữu tồn sổ sách, Go báo quan sát thực tế. Sai lệch chuyển sang đối soát và giữ chỗ liên quan.
5. Khi đổi bản đồ, chặn phát lệnh mới cho vùng liên quan, xử lý xong lệnh dở hoặc giữ phiên bản cũ đến khi hoàn tất. Không đổi đích của lệnh đang chạy theo bản đồ vừa xuất bản.

Không cần sao chép toàn bộ materials, tài khoản, đơn hàng và tồn kho. Gửi theo lệnh các thuộc tính cần thiết như loại khay, khối lượng vận chuyển đã xác minh và giới hạn kích thước nếu thiết bị cần. Tránh mặc định khối lượng thép bằng khối lượng cả khay. Web có thể định tuyến /api/wms và /api/wcs qua gateway. Mỗi API và kênh realtime phải kiểm tra quyền theo kho.

## 5. Hợp đồng vận chuyển đề xuất phiên bản 1

Dùng `wms.job.commands` và `wcs.job.events` nếu tiếp tục dùng Kafka. Chọn khóa phân vùng theo warehouse_id và execution_id để giữ thứ tự trong từng topic cho một lần chạy. Không giả định thứ tự xuyên hai topic. WMS giữ job_id nghiệp vụ. Mỗi lần thực thi mới có execution_id riêng. Gửi lại do mất phản hồi giữ nguyên command_id và execution_id.

Ví dụ rút gọn cho tình huống trên. Các chữ A, B, N, D, T, P thay cho ID thực. Trong ứng dụng thực, kiểm tra kiểu ID, phạm vi kho, quan hệ bước, tải trọng và phiên bản ở cả hai đầu.

```json
{
  "schema_version": 1,
  "type": "execution.requested",
  "command_id": "cmd-01",
  "warehouse_id": "wh-01",
  "job_id": "job-42",
  "execution_id": "run-01",
  "mode": "SIMULATION",
  "job_type": "OUTBOUND",
  "catalog_revision": 18,
  "binding_revision": 7,
  "steps": [
    {"step_id":"s1","tray_id":"A","from":"N","to":"T"},
    {"step_id":"s2","tray_id":"B","from":"D","to":"N"},
    {"step_id":"s3","tray_id":"B","from":"N","to":"P"},
    {"step_id":"s4","tray_id":"A","from":"T","to":"N"}
  ]
}
```

Mảng steps thực thi tuần tự trong phiên bản đầu. Lệnh hủy là `execution.cancel_requested` với command_id mới, cùng execution_id, kho, job và lý do. Go xác nhận kết quả hủy sau khi xác định trạng thái thực tế. Ví dụ sự kiện khi hoàn tất bước 3, giả sử chuỗi bắt đầu bằng accepted rồi ba cặp picked và placed.

```json
{
  "schema_version": 1,
  "type": "step.placed",
  "event_id": "evt-07",
  "warehouse_id": "wh-01",
  "job_id": "job-42",
  "execution_id": "run-01",
  "sequence": 7,
  "step_id": "s3",
  "tray_id": "B",
  "actual_from": "N",
  "actual_to": "P",
  "occurred_at": "2026-12-16T08:00:00+07:00",
  "binding_revision": 7
}
```

| Go trả về | WMS thực hiện |
|---|---|
| execution.accepted / rejected | Lưu đã nhận hoặc lý do từ chối. Chỉ nhả giữ chỗ nếu chắc chắn lệnh chưa tác động vật lý. |
| step.picked | Ghi khay đang được vận chuyển và vị trí cuối đã xác nhận. Không trừ tấm. Vẫn giữ ô cần dùng trong kế hoạch. |
| step.placed | Đối chiếu đúng khay, bước, nguồn, đích. Ghi vị trí và lịch sử một lần. Đích HANDOFF của khay xuất tạo mốc AT_PORT. Nếu sai đích, giữ thông tin quan sát và mở đối soát. |
| execution.completed | Đã xong phần vận chuyển. Kiểm tra đủ kết quả các bước. Chỉ kết sổ xuất khi có bằng chứng bàn giao theo quy trình đã duyệt. |
| execution.failed / reconciliation_required | Gửi mã lỗi, bước cuối chắc chắn, khay đang mang nếu có và vị trí quan sát được. Khóa phạm vi bị ảnh hưởng. Không tự chạy lại từ đầu. |
| execution.cancelled / cancel_rejected | Ghi kết quả thực thi và vị trí cuối từng khay liên quan. Nếu có di chuyển, giữ lịch sử và lập phương án xử lý tiếp. |
 
**Ba trạng thái độc lập** gồm tiến độ job nghiệp vụ, tiến độ thực thi và trạng thái bàn giao. Ví dụ job vẫn RUNNING, thực thi COMPLETED, bàn giao WAITING_CONFIRMATION. Nếu người vận hành nhận B trước bước 4, lưu xác nhận đó độc lập, giữ tài nguyên của A và chưa chạy lệnh xung đột. Chính sách thí điểm là chỉ đóng job khi đủ các bước và xác nhận bàn giao. Không buộc WCS đợi thao tác kế toán để kết thúc vận chuyển.

**Nhập kho.** WMS ghi nhận khay tại cổng, chọn đích và giữ chỗ, kể cả bước PUSH_BACK nếu có. Go báo lấy và đặt từng khay. WMS chỉ gán khay vào ô sau xác nhận đặt đúng đích. Không cộng số tấm lần thứ hai nếu đã ghi nhận khi tạo khay. Nếu luồng MANUAL tính lại kế hoạch lúc xác nhận, AUTO phải đối chiếu kế hoạch đã phát thay vì tính lại rồi ghi đè kết quả vật lý.

## 6. Giao nhận tin, lỗi và phục hồi

* WMS lưu lần thực thi, bước, giữ chỗ và bản ghi outbox trong cùng giao dịch. Tiến trình riêng gửi Kafka và đánh dấu đã gửi. Go ghi inbox chống trùng cùng dữ liệu thực thi trước khi xác nhận đã nhận. Chiều trả kết quả áp dụng tương tự. Có thể dùng tiến trình đọc outbox theo lịch nếu muốn bỏ phụ thuộc CDC.
* Chống trùng event_id, kiểm tra sequence theo execution_id và đặt ràng buộc duy nhất cho tác động theo bước. Cùng ID nhưng nội dung khác phải báo lỗi. Một event_id mới cho cùng bước đã ghi không được làm phát sinh giao dịch thứ hai. Không xóa trạng thái lần cũ khi tạo lần chạy mới.
* Khi thiếu số thứ tự hoặc hết thời gian chờ, truy vấn trạng thái Go theo warehouse_id và execution_id, lấy các sự kiện còn thiếu hoặc đối chiếu lịch sử bước. Không suy diễn timeout là thất bại. Khi Go đã gửi lệnh thiết bị nhưng thiếu xác nhận, kiểm tra trạng thái thực tế trước khi gửi lại. Chống trùng Kafka không tự bảo đảm thiết bị chỉ di chuyển một lần.
* Tách khóa dài hạn của kế hoạch khỏi giao dịch DB ngắn. WMS giữ khay, ô và cổng cần thiết bằng bản ghi có chủ sở hữu. Go quản lý tài nguyên chuyển động. Hai lệnh khác nhau cùng cần một BUFFER phải bị chặn dù khóa Kafka khác nhau. Không giữ transaction mở trong lúc chờ thiết bị.
* Với AUTO, chặn cả API xác nhận thủ công có thể ghi thay kết quả chuyển động. Cho phép xác nhận bàn giao riêng và màn hình xử lý ngoại lệ có phân quyền, lý do, người duyệt và dấu thời gian. Khi Go mất liên lạc, không tự chuyển lệnh đang chạy sang MANUAL.
* Tách SIMULATION khỏi thiết bị thật, dữ liệu tồn thật và nhóm tiêu thụ lệnh thật. Dùng kho thử hoặc DB thử. Kiểm tra chéo môi trường tại nơi phát và nơi nhận, tránh chỉ dựa vào trường mode trong tin nhắn.

## 7. Lộ trình có điều kiện nghiệm thu

| Giai đoạn | Việc làm | Điều kiện đi tiếp |
|---|---|---|
| 0. Chốt dữ liệu | Kiểm tra chỉ mục thật, mã trùng, mã tái sử dụng, địa chỉ gần/sâu, cổng dùng chung, cách xác nhận bàn giao. Ghi bộ ca MANUAL chuẩn. | Thống nhất ai có quyền ghi từng trường và thời điểm trừ tồn. |
| 1. Tích hợp thử | Dùng một tháp thử, một cổng, xuất một khay ô gần không cần đảo. Tách bộ thực thi MANUAL và bộ gửi WCS. Lưu lần chạy, outbox, inbox và API đối soát. | Chạy được từ web đến mô phỏng rồi về web. Phát lại kết quả không trừ tồn hai lần. MANUAL giữ hành vi cũ. |
| 2. Kiểm chứng tháp đôi | Chạy bốn bước ở mục 3, nhập có PUSH_BACK, xuất có PULL_FORWARD và hàng đợi dùng chung cổng. | Dừng sau từng bước, khởi động lại và xác định được vị trí từng khay. Không cấp trùng cổng hoặc ô đệm. |
| 3. Tách Go | Chuyển truy vấn khỏi bảng dùng chung, xây DB thực thi và phiên bản bản đồ riêng. Nối lớp nhận yêu cầu với lõi Go, kiểm thử thiết bị mô phỏng. | Chạy được khi Go không có tài khoản đọc DB WMS hay DB Banana. Xác minh nguồn cấp sự kiện cũ trước khi gỡ từng phụ thuộc. |
| 4. Chuyển địa chỉ | Bổ sung lane_id, depth và bên vật lý khi cần. Điền dữ liệu cũ, so sánh kết quả hai planner, rà index địa chỉ ở cả nodes và locations. Sau đó mới nới node_id và xử lý xóa liên kết. | Kết quả chọn ô và đảo khay khớp trên tập dữ liệu đã duyệt. Tạo kho thủ công không cần Node. Xóa Node thử không làm mất ô hoặc lịch sử. |
| 5. Thí điểm thật | Chỉ bật một phạm vi đã nghiệm thu thiết bị và an toàn máy. Đối chiếu tồn đầu và cuối ca. | Có nhật ký xuyên hai hệ thống, không còn sai lệch chưa giải thích và đã diễn tập quay lại MANUAL. |

Việc bổ sung địa chỉ nghiệp vụ ở giai đoạn 4 có thể đưa lên sớm nếu cần mở kho thủ công không có bản đồ. Không cần chờ hoàn thiện giao diện 3D hay thuật toán đa xe để kiểm tra hợp đồng ở giai đoạn 1.

**Quay lại MANUAL** bằng cách ngừng phát lệnh mới theo phạm vi, đối soát các lệnh dở và khay trên thiết bị, xác nhận cổng và ô đệm, kết thúc hoặc xử lý từng lần thực thi rồi mới chuyển chế độ cho lệnh mới. Không phát lại lệnh cũ bằng tay chỉ vì giao diện chưa nhận phản hồi.

### Bộ kiểm thử tối thiểu

| Tình huống | Kết quả bắt buộc |
|---|---|
| WMS chết sau commit trước gửi, Go chết sau nhận trước trả lời | Khôi phục từ dữ liệu bền vững, chỉ một lần thực thi. |
| Nhận sequence 7 trước 6, tiếp đó nhận 7 hai lần | Không ghi vượt bước, không ghi đúp. |
| Mất liên lạc sau khi lấy A, sau khi đặt A, sau khi B tới cổng | Phân biệt khay đang mang, khay đã đặt, khay chờ bàn giao. Không tự phục hồi vị trí ban đầu. |
| Hủy trước lấy, khi đang mang, khi đã tới cổng | Trả kết quả riêng theo trạng thái thực, không nhả tài nguyên sớm. |
| Hai lệnh cùng cần một cổng hoặc BUFFER | Chỉ một lệnh được cấp tài nguyên xung đột. |
| Đổi mã, tái sử dụng mã, khóa ô, sửa bản đồ khi đang chạy | Không chuyển khay theo liên kết của ô khác hoặc phiên bản khác. |
| Thiếu binding, nhầm kho, nhầm môi trường, khay vượt giới hạn | Từ chối trước thực thi, trả lý do có thể xử lý. |
| Người dùng xác nhận hai lần hoặc sự kiện cũ tới sau khi đổi chế độ | Không trừ tồn thêm và không khởi động lặp lệnh trong lô. |

### Những điều cần xác minh tại kho

1. Tín hiệu nào xác nhận lấy, đặt, đúng mã khay và bàn giao ra ngoài? Nếu chỉ biết cổng có vật, chưa đủ kết luận đó là khay nào.
2. Có xuất một phần tấm rồi đưa khay về không? Nếu có, phải bổ sung số tấm thực xuất, phần còn lại và lệnh trả khay. Không tái sử dụng quy tắc xuất toàn bộ hiện tại.
3. Cơ cấu có cho phép trả khay chắn khi khay xuất vẫn ở cổng không? Câu trả lời quyết định điều kiện bắt đầu bước 4.
4. Tháp và kho nào thực sự dùng chung đường, cổng hoặc ô đệm? Đây là phạm vi cần khóa khi thí điểm và khi quay lại thủ công.

Về dừng khẩn cấp, tham khảo nguyên tắc tại [mục 1.2.4.3, Phụ lục I, Chỉ thị máy móc 2006/42/EC](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A02006L0042-20260530). Đây là tham chiếu kỹ thuật, không phải kết luận về quy định áp dụng tại cơ sở. Thời gian đáp ứng một API không đo được thời gian dừng an toàn của máy.

# Đối chiếu Megvii Hetu với WMS thép tấm và Go WCS

**Kiểm tra trực tiếp ngày 16/12/2026.** Đã vào được máy ảo và đối chiếu gói Hetu. Xem [biên bản kiểm tra SSH](MEGVII_HETU_SSH_REVIEW.md) để biết phạm vi đã xác minh. Các mục dưới đây ghi lại phân tích từ SQL và tài liệu trước lần kiểm tra này.

**Cập nhật từ sổ tay vận hành** — Xem [mục 6](#6-wms-wes-tes-và-wcs) trước khi phân chia module. Tên Go WCS trong dự án bao gồm nhiều trách nhiệm mà sổ tay phân biệt riêng.

Phụ lục của [báo cáo chuyển đổi WMS–WCS](WMS_WCS_MIGRATION_REVIEW.md). Phạm vi là bản SQL và tài liệu phân tích tại máy, không phải kiểm thử hệ thống Hetu đang chạy.

## 1. Kết luận rút ra từ dữ liệu

Trong [bản xuất TES](../../shuttle_megvii/db/init/01_tes.sql) có 62 bảng. Nhóm bản đồ có hậu tố 1_3 có dữ liệu mẫu gồm 2 bản đồ con, 24 nút, 22 cạnh và 4 vùng. Không thấy INSERT cho map_node_alias, map_work_point, task, step và t_station_flow. Có thể kiểm tra thiết kế cột và ràng buộc, nhưng không thể dùng bản xuất này để dựng lại một lệnh thật đi xuyên hệ thống.

| Bằng chứng | Điều có thể kết luận | Ứng dụng cho dự án |
|---|---|---|
| [map_node_alias](../../shuttle_megvii/db/init/01_tes.sql#L1095) | Có map_id, sub_map_id, node_id và alias_code. Chỉ mục alias_code không duy nhất. | Có thể đặt bí danh cho nút. Không suy ra đây là khóa của ô tồn kho WMS. |
| [map_work_point](../../shuttle_megvii/db/init/01_tes.sql#L1394) | Khóa duy nhất là cặp robot_id, node_id. Có work_point, không có cột location_id hoặc station_id. | Cùng một điểm có thể cần cấu hình thao tác theo thiết bị. Không đồng nhất công vị với ô hàng. |
| [task](../../shuttle_megvii/db/init/01_tes.sql#L2444) | Tách request_id dùng chống trùng, biz_id, task_id. Có des_storage_id, des_node_id, des_zone_id và callback_url. | Phân biệt yêu cầu, công việc, đích logic và điểm điều hướng. Schema chưa chứng minh mọi yêu cầu đều truyền đủ các trường hoặc dùng Kafka. |
| [step](../../shuttle_megvii/db/init/01_tes.sql#L2109), [step_dependency](../../shuttle_megvii/db/init/01_tes.sql#L2184) | Có bước thực thi và quan hệ phụ thuộc giữa bước. | Bắt đầu bằng chuỗi tuần tự. Chỉ thêm chạy song song khi quy trình thật cần. |
| [t_station_flow](../../shuttle_megvii/db/init/01_tes.sql#L2398) | Bên gửi và bên nhận có step, trạng thái, thời gian tới và hoàn thành riêng. | Theo dõi bàn giao thiết bị độc lập với việc nhân viên nhận hàng ở cổng. |
| [frame](../../shuttle_megvii/db/init/01_tes.sql#L454) và [warehouse](../../shuttle_megvii/db/init/01_tes.sql#L2578) | TES lưu ngữ cảnh kho và thông tin vật mang hàng, gồm robot, vị trí và khóa. | WCS cần biết kho và khay đang di chuyển để phục hồi. WMS vẫn giữ sổ tồn. |
| [Hub-Connecter](../../shuttle_megvii/db/init/02_hub_connecter.sql#L33) | Có device, device_callback, hub_config. device_mode phân biệt bình thường và mô phỏng. | Tách giao tiếp thiết bị qua interface Go, kiểm tra môi trường khi chọn adapter. |

[Đặc tả ranh giới](../../shuttle_megvii/docs/wms_wcs_entity_boundary_spec.md) và [lộ trình chuyển đổi](../../shuttle_megvii/docs/smart_warehouse_migration_blueprint.md) là đề xuất cho hệ thống của đội phát triển. [Tài liệu điều phối](../../shuttle_megvii/docs/megvii_orchestration_and_device_comms.md) mô tả thuật toán từ phân tích trước đó. Chưa kiểm chứng lại binary hay lưu lượng thực tế. Không lấy MCMF, TTL 2 giây, QoS cụ thể hay danh sách công nghệ làm điều kiện bắt buộc.

Mô hình UI, WMS, WCS, Gateway, hạ tầng là cách nhóm phần mềm. [Mô tả ISA-95 của OPC Foundation](https://reference.opcfoundation.org/specs/OPC-10030/4.2) phân cấp hoạt động từ quá trình vật lý cấp 0 đến hoạch định doanh nghiệp cấp 4. Hạ tầng dữ liệu phục vụ nhiều cấp. Không dùng số lượng năm nhóm phần mềm làm bằng chứng tuân thủ ISA-95.

## 2. Ai tạo và ai sửa từng đối tượng?

| Đối tượng | WMS ghi | Go WCS ghi | Quy tắc khi thay đổi |
|---|---|---|---|
| Warehouse | ID, mã kho, tên, quyền nghiệp vụ | Tham chiếu warehouse_id, cấu hình vận hành | Đổi tên không tạo kho mới. |
| Tower | Tháp M1, sức chứa, chính sách lấp đầy, làn và tầng | Nhóm tài nguyên vật lý, trạm nâng, vùng phục vụ | Không ép mỗi tháp có đúng một thiết bị. |
| Zone | Phân khu hàng, cách ly, điều kiện lưu trữ | Vùng giao thông, giới hạn điều phối | Hai loại vùng có thể chồng lấn, không dùng chung khóa chỉ vì cùng tên. |
| Location | Ô tồn kho, ô đệm hoặc cổng cần theo dõi khay, địa chỉ logic và lịch sử | Liên kết với đích vật lý và phương án tiếp cận | Ô thủ công có thể chưa có liên kết. |
| Node | Chỉ còn dữ liệu tương thích trong quá trình chuyển đổi | Đồ thị, điểm dừng, hướng và phiên bản bản đồ | Đổi đường đi không xóa Location. |

**Quy tắc đối với BUFFER và HANDOFF** — Nếu phải trả lời khay nào đang ở đó khi kiểm kê, giữ chỗ hay phục hồi sau mất điện, tạo Location nghiệp vụ. Điểm xe chờ, rẽ hoặc đi qua chỉ thuộc WCS. Nếu khay đang nằm trên thiết bị, lưu tham chiếu thiết bị và lần thực thi, không tạo một ô tồn ảo cho từng tọa độ.

## 3. Thiết kế liên kết đề xuất cho Go

Tách hai câu hỏi “khay được đặt ở đâu?” và “thiết bị có thể tiếp cận từ đâu?”. Đây là lựa chọn thiết kế cho dự án, không phải tên bảng Megvii.

| Bảng đề xuất | Trường chính |
|---|---|
| location_bindings | id, warehouse_id, wms_location_id, location_code, physical_slot_ref, revision, status |
| binding_access_points | binding_id, map_version, sub_map_id, access_node_id, station_id, operation, approach_direction, device_class, priority |

Trong cùng phiên bản, mỗi ô thuộc phạm vi tự động có một đích vật lý xác định. Cho phép nhiều cách tiếp cận hợp lệ trên đích đó. Kho tháp có thể dùng trực tiếp địa chỉ slot qua bộ điều khiển mà không cần tạo đồ thị xe. Chỉ bắt buộc access_node_id đối với phương án sử dụng bản đồ dẫn đường.

| Ví dụ | Đích vật lý | Tiếp cận | Điều bất biến |
|---|---|---|---|
| Ô thủ công K1 | Chưa cấu hình | Người thao tác quét mã | WMS vận hành độc lập |
| M1 tầng 3, gần và sâu | Hai slot D1 và D2 | Cùng trạm nâng L1 | Hai ô có tồn và giữ chỗ riêng |
| Ô Shuttle S7 vào được từ hai đầu | Một slot S7 | N10 hoặc N20, tùy hướng và thiết bị | Một ô, một quyền giữ chỗ |

Trước khi công bố, kiểm tra đúng kho, không trùng đích lưu trữ ngoài chủ ý, có phương án lấy và đặt phù hợp, không thiếu cổng hay đệm. Khi lệnh đang chạy, cố định phiên bản. Trên giao diện, đếm tồn theo location_id trước khi ghép điểm tiếp cận để tránh nhân đôi số khay.

## 4. Phân rã lệnh và xử lý mất xác nhận

WMS lập kế hoạch thay đổi vị trí từng khay. Giữ tên step_id trong hợp đồng cũ với nghĩa bước nghiệp vụ. Go lưu nó dưới dạng external_step_id và tự cấp ID cho từng bước thiết bị. Khi Go phải đổi đường, các ID nghiệp vụ vẫn giữ nguyên.

Ví dụ bước S3 đưa B từ ô gần tới cổng P. Nếu có hai thiết bị phối hợp, Go có thể cần nhiều bước nội bộ. Khi bên gửi báo xong mà bên nhận chưa xác nhận, lưu trạng thái bàn giao chưa rõ kết quả cùng ID khay, trạm và hai bước liên quan. Không tự động phát step.placed tại P, không giao lại B lần nữa và không mở khóa cho lệnh xung đột. Đối soát bằng trạng thái thiết bị hoặc xác nhận vận hành có nhật ký.

Sau khi xác nhận B thực sự ở P, WMS ghi tới cổng. Bước S4 trả A từ đệm về ô gần vẫn được theo dõi riêng. Quyết định xuất tồn dựa vào bàn giao nghiệp vụ. Nếu tháp chỉ có một cơ cấu, dùng xác nhận lấy và đặt trực tiếp, không tạo thêm bên nhận giả.

## 5. Thứ tự thử nghiệm

1. Chụp dữ liệu tháp mẫu và đối chiếu cách WMS hiện suy ra gần/sâu từ [planner](../manual-backend/src/modules/jobs/services/double-deep-planner.ts#L117). Chưa bỏ node_id.
2. Tạo bản liên kết thử một tháp, hai ô gần/sâu, một đệm và một cổng. Chạy mô phỏng không có xe, chứng minh WMS không cần biết tọa độ.
3. Chạy kế hoạch bốn bước của báo cáo chính. Ngắt sau từng bước và giữa hai xác nhận bàn giao. Phát lại cùng yêu cầu và kiểm tra không có tác động trùng.
4. Thử một ô có hai lối vào. Đóng một lối và kiểm tra Go chọn lối còn lại mà WMS không đổi đích, không nhân đôi tồn và không cấp hai lệnh cùng giữ ô.
5. Chỉ sau đó mới chuyển dần [đầu vào task hiện tại của Go](../../banana-system/traffic_control_banana/internal/models/task.go#L10) sang lớp thực thi mới. Chưa cần thay broker hoặc tách Gateway thành tiến trình độc lập để làm các thử nghiệm trên.

## 6. WMS, WES, TES và WCS

Nguồn bổ sung là hai PDF tiếng Trung trong [2026-11.zip](../../shuttle_megvii/2026-11.zip). Số trang bên dưới tính từ trang đầu tệp PDF. Sổ tay vận hành có số in trong chân trang nhỏ hơn 3. Các bản có hậu tố (1) trùng nội dung với tệp cùng tên theo SHA-256.

**Phạm vi bằng chứng.** Tệp `运维平台V2.3.6-beta2-中文版-1.0.1.pdf` dài 185 trang, ghi tên ATOMIX. Hình 1 và hình 2 ở trang PDF 7–9 mô tả nền tảng sản phẩm. Sơ đồ cho thấy cả luồng WMS qua WES đến TES và đường WMS đến WCS. Chưa có bằng chứng máy ảo showroom chạy đủ các phân hệ hoặc đúng phiên bản này. Các tên dưới đây diễn giải vai trò trong sổ tay, còn cách tổ chức dự án là đề xuất.

| Vai trò trong sổ tay | Cách triển khai cho đội phát triển |
|---|---|
| WMS quản lý toàn kho, đơn hàng, dữ liệu gốc, tổng hợp tồn và theo dõi nhiệm vụ | NestJS giữ một sổ tồn chính thức. Mã khay, số tấm, giao dịch và xác nhận giao hàng thuộc WMS. |
| WES tổ chức công việc và quản lý tồn theo khu vực | Đặt module lập kế hoạch trong NestJS. Tái sử dụng [DoubleDeepPlanner](../manual-backend/src/modules/jobs/services/double-deep-planner.ts#L557), hàng đợi và giữ chỗ. Không tạo thêm sổ tồn song song. |
| TES nhận nhiệm vụ, phân bổ phương tiện, điều phối đội xe, mô phỏng | Dùng lõi điều phối Go của Banana cho nhiệm vụ cần nhiều phương tiện, đồ thị và khóa đường. |
| WCS phối hợp thiết bị qua PLC hoặc hệ thống điều phối cấp dưới | Dùng module Go cho quy trình tháp, thang nâng, băng tải và bàn giao. Adapter xử lý giao thức. Một tháp đơn có thể chạy trực tiếp quy trình cố định. |

Sổ tay còn tách công cụ xây dựng bản đồ, vận hành và đăng nhập chung. Có thể đặt các màn hình này trong một web với quyền riêng. WES có thể là module trong ứng dụng WMS. TES và điều khiển thiết bị có thể cùng chạy trong Go. Không cần triển khai bốn dịch vụ chỉ vì có bốn tên.

### Từ sơ đồ đến màn hình thiết lập

* Trang 8, 11 và 19 phân biệt khu vận hành có bản đồ và thiết bị với lớp điều hướng gồm nút và cạnh. Đề xuất định nghĩa operational_area ở Go để gom bản đồ, trạm và thiết bị. Không yêu cầu mỗi StorageZone của WMS tương ứng đúng một operational_area.
* Trang 22 yêu cầu so sánh và áp dụng bản đồ sau khi vẽ hoặc nhập. Màn hình Go nên cho xem các ô mất liên kết và lệnh bị ảnh hưởng trước khi công bố. Bản nháp chưa đổi tuyến của lệnh đang chạy.
* Trang 27–29 mô tả trạm là điểm bàn giao có thể kích hoạt công việc của thiết bị kế tiếp. Trạm được khai báo khi vẽ bản đồ. Màn hình vận hành quản lý trạng thái và chế độ nhập, xuất hoặc hai chiều. Với P là cổng xuất, WMS biết khay B đang chờ ở P, Go biết trạm nào đang phục vụ P và có nhận được chuyến kế tiếp hay không.

### Trạng thái cần bổ sung trước khi chạy AUTO

Trang 103–107, 110–112 và [bảng command](../../shuttle_megvii/db/init/01_tes.sql#L294) khớp nhau về phân cấp và xác nhận. Nhiệm vụ chính có thể dùng nhiều thiết bị, mỗi nhiệm vụ con gắn một thiết bị, có thể truy từng lệnh. Bảng command lưu cả task_id, step_id, cmd_status và send_status. Không cần thêm một cấp dữ liệu nữa chỉ để khớp cách dịch tên.

| Tình huống | Quyết định cho hệ thống kho thép |
|---|---|
| Thiết bị đã báo nhận nhưng chưa trả kết quả | Go lưu ACK, giữ nguyên trạng thái đang thực thi. Chưa phát step.placed. |
| Hủy sau khi khay A đã chuyển ra đệm | Khác luồng [hủy thủ công](../manual-backend/src/modules/jobs/repositories/prisma-job.repository.ts#L123), AUTO ghi CANCEL_REQUESTED, chờ kết quả thiết bị rồi xác nhận vị trí A và B. Hủy thành công vẫn phải giữ dữ liệu A ở đệm nếu A chưa được trả. |
| Nhân viên đã chuyển khay bằng tay do lỗi thiết bị | Trang 107 mô tả xác nhận hoàn tất thủ công có thể cập nhật vị trí và báo lên trên. Với kho thép, ghi riêng người xử lý, khay, nguồn, đích thực tế và lý do. Đối soát chuyển động với bàn giao xuất kho trước khi trừ tấm. |
| Muốn mô phỏng trước khi chạy thật | Trang 179 giới hạn chức năng quản lý mô phỏng của phiên bản này ở bản mô phỏng dành cho Shuttle bốn chiều, chưa hỗ trợ AGV. Không suy ra giới hạn cho mọi phiên bản. Kiểm thử riêng tháp thép, AMR và bàn giao giữa thiết bị. |

**Ca thử nên làm đầu tiên sau luồng cơ bản.** Đưa A ra đệm, cho thiết bị nhận lệnh lấy B, ngắt phản hồi rồi yêu cầu hủy. Kiểm tra A vẫn ở đệm, B không bị trừ tồn, Go không gửi lại lệnh lấy B khi chưa biết kết quả, WMS chưa cấp cùng đệm cho job khác. Sau khi khôi phục, sự kiện đến muộn phải được đối chiếu theo đúng lần thực thi.

### Phân biệt lỗi máy ảo và lỗi ứng dụng

Tệp `3.系统装机部署.pdf` dài 22 trang nói về cài đặt hệ điều hành, cấu hình mạng, triển khai một hoặc hai máy chủ. Không tìm thấy hướng dẫn riêng cho cổng chuyển tiếp 12222 của QEMU trong hai PDF. [Biên bản khảo sát cũ](../../shuttle_megvii/docs/megvii_shuttle_architecture.md#L165) ghi nhận TES khởi động lại sau lỗi HTTP 500 từ dịch vụ license và Auth khởi động lại theo chu kỳ. Đây là hiện tượng trong lần khảo sát cũ. Việc lần này không nhận được phản hồi SSH chưa xác định được lỗi bên trong máy ảo. Không thể dùng hai hiện tượng đó để kết luận máy ảo hỏng vì license.

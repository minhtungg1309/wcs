# Kế hoạch phát triển lõi map WCS đa kho

**Mục tiêu:** cùng một phiên bản WCS xử lý lệnh lấy/trả cho kho shuttle nhiều tầng và kho AMR do hãng điều phối. Mỗi kho cấu hình độc lập. WMS tiếp tục dùng mã vị trí nghiệp vụ khi kho thay đổi thiết bị hoặc mã trạm.

**Trạng thái:** đã triển khai và kiểm thử lõi đa kho (GĐ1, GĐ2, GĐ3 mô phỏng, GĐ4 đồng thời hai kho). Riêng mục đối chiếu API hãng thật ở GĐ3 để trống chờ quyền truy cập hệ thống hãng.

## Phạm vi kiến trúc

Giữ mô hình site, khu vận hành, phiên bản map, submap, node, cạnh, trạm, vị trí WMS và điểm tiếp cận. Dùng cấu hình để mô tả mặt bằng và khả năng của thiết bị. Adapter chịu trách nhiệm chuyển nhiệm vụ sang giao thức của hãng. Chiến lược điều phối được chọn theo khu vận hành. Với AMR, đợt đầu giả định hãng có bộ quản lý đội xe nhận nhiệm vụ theo trạm đích.

## Giai đoạn 1 — Sửa tra cứu trong luồng thực thi

| Hạng mục | Thay đổi | Ca nghiệm thu |
|---|---|---|
| Phạm vi mã node | Tra cứu theo submap và mã node. Xác định rõ cách áp vùng cấp phiên bản khi nhiều submap trùng mã. | Hai tầng cùng có N01. Khóa vùng thuộc tầng 1 chỉ chặn N01 tầng 1. Vùng cấp phiên bản có kết quả xác định khi mã lặp. |
| Nhiều điểm tiếp cận | Giữ danh sách theo binding. Khi chạy lệnh, lọc theo trạng thái, thao tác, loại thiết bị và năng lực, sau đó xét ưu tiên. Quy định cách chọn ổn định khi bằng ưu tiên. | A01 lấy mặt trước, trả mặt sau. Bỏ qua điểm đã tắt. Báo lý do khi thiếu điểm phù hợp. Map cũ có một điểm hợp lệ vẫn chạy được. |
| Hướng di chuyển | Khi xác định trạm phục vụ, xét chiều cạnh và liên kết (`Bidirectional`) theo chiều thực hiện thao tác. Nạp thông tin khu vận hành (`DispatchOwner`, `WorkflowStrategy`) vào cache để giới hạn quy tắc tìm thang nâng theo chiến lược khu, thay cho nhánh cứng theo `LocationTypeFloor`. | Tuyến một chiều chỉ phục vụ theo chiều cho phép. Liên kết hai chiều vẫn đi được cả hai hướng. Kho shuttle vẫn tìm đúng cổng thang; khu không dùng thang không tự quét sang cổng thang. |
| Thông tin đích gửi adapter | Truyền mã trạm và thông tin điểm tiếp cận đã chọn vào `TargetAddress` của lệnh thực thi, không chỉ bơm tọa độ `x, y, z, path` cho `CARRIER`. | Lệnh lấy/trả tại trạm ghi nhận đúng `station_code` đã chọn theo thao tác trước khi gửi sang adapter. |

- [x] Viết ca hồi quy cho từng tình huống và chạy qua cả bước chọn trạm của lệnh lấy/trả ([map_cache_test.go](../internal/engine/map_cache_test.go), [service_test.go](../internal/execution/service_test.go)).
- [x] Kiểm tra các nơi dùng cache (bao gồm [kiểm thử chọn thiết bị](../internal/device/service_test.go)) trước khi đổi cấu trúc tra cứu và chữ ký hàm.

Điểm sửa chính nằm trong [cache map](../internal/engine/map_cache.go) và [dịch vụ thực thi](../internal/execution/service.go).

## Giai đoạn 2 — Giữ đúng tọa độ và điểm tiếp cận khi thiết lập map

- [x] Đọc và lưu layout theo hệ tọa độ đã khai báo cho submap. Tách tọa độ hiển thị trên canvas khỏi tọa độ vật lý được lưu, đồng thời tránh ghi đè node khi hai điểm `CONTINUOUS_MM` gần nhau bị làm tròn vào cùng ô `(r, c)`.
- [x] Bảo toàn đầy đủ metadata của toàn bộ `access_points` (gồm cả điểm chính: `operation`, `approach_dir`, `priority`, `device_class`, `required_capabilities`, `is_enabled`) khi mở và lưu từ UI, không ép điểm chính về `BOTH`/`priority = 1`.
- [x] Với map AMR dùng milimét liên tục, mở trạm có tọa độ lệch lưới, cao độ thực, góc tiếp cận khác 0 và hai mặt lấy/trả. Đổi tên, lưu và tải lại qua API. Đối chiếu từng giá trị với bản đầu ([wcs-map-adapter.test.ts](../../manual-frontend/app/(app)/(warehouse)/warehouse/[id]/components/wcs-map-adapter.test.ts), [mapspace/service_test.go](../internal/mapspace/service_test.go)).
- [x] Với map shuttle dạng lưới, kiểm tra cả trường hợp chỉ đổi tên và trường hợp chủ động di chuyển node sang ô khác.

Điểm bắt đầu là [hàm chuyển đổi layout của giao diện](../../manual-frontend/app/(app)/(warehouse)/warehouse/[id]/components/wcs-map-adapter.ts) và [dịch vụ lưu map](../internal/mapspace/service.go).

## Giai đoạn 3 — Hoàn thành một tích hợp AMR theo trạm

- [ ] Đối chiếu API hãng về mã trạm, mã nhiệm vụ, trạng thái và cách tra lại nhiệm vụ sau khi mất kết nối. Chốt cách đối soát trước khi bật gửi lại lệnh. *(Chờ quyền truy cập API/hệ thống hãng thật; giao diện `ports.TaskReconciler` đã sẵn sàng).*
- [x] Chốt mô hình workflow cho khu `DispatchOwner = VENDOR` (`StepActionDispatchTask` / `TRANSFER` theo trạm, hỗ trợ `validateMovementWorkflow` song song với chuỗi `LOCK → PICK → PLACE → RELEASE`).
- [x] Cấu hình khu AMR với `DispatchOwner = VENDOR`. Ánh xạ điểm lấy của A01 và điểm trả của PACK-02 sang mã trạm trong đúng site và phiên bản map.
- [x] Chạy lệnh A01 → PACK-02 (mô phỏng). Đối chiếu trạm trong yêu cầu gửi hãng và kết quả trả về theo mã nhiệm vụ.
- [x] Thử trạm đích bận (`STATION_BUSY`) và mất kết nối sau khi hãng đã nhận lệnh (có đối soát qua `TaskReconciler` và không có đối soát -> giữ ở `PENDING_VERIFICATION` và đóng qua `ResolvePendingVerification`, không tạo nhiệm vụ trùng).

Có thể dùng mô phỏng để kiểm tra luồng trước. Ghi riêng kết quả thử với adapter và hệ thống của hãng khi có quyền truy cập.

## Giai đoạn 4 — Nghiệm thu đồng thời hai kho

| Bước | Thao tác | Kết quả cần đạt |
|---|---|---|
| 1 | Tạo site shuttle hai tầng có thang nâng và site AMR dùng tọa độ thực. Cả hai cùng dùng mã WMS A01. | Mỗi site xuất bản và tra được map của mình. |
| 2 | Gửi đồng thời lệnh lấy/trả cho hai site. | Kho shuttle chọn đúng tầng và cổng thang. Kho AMR chọn đúng mặt tiếp cận và đúng mã trạm hãng. |
| 3 | Trong lúc một lệnh AMR đang chạy, đổi mã trạm trên bản nháp và phát hành riêng cho site AMR. | Lệnh đang chạy giữ tham chiếu phiên bản ban đầu. Lệnh AMR mới dùng trạm mới. Lệnh tại site shuttle tiếp tục dùng map của site đó. |
| 4 | Đối chiếu lịch sử lệnh với yêu cầu gửi adapter và kết quả trả về. | Truy được site, phiên bản map, mã WMS, điểm tiếp cận, trạm đích và kết quả cho từng lệnh. |

- [x] Lưu cấu hình hai site và kết quả các ca nghiệm thu để chạy lại khi thêm loại thiết bị hoặc adapter (`TestPhase4_ConcurrentTwoSites_ShuttleAndAMR_WithLiveMapPublish` trong [execution/service_test.go](../internal/execution/service_test.go)).

**Bước bắt đầu:** thực hiện hai ca hồi quy đầu tiên của giai đoạn 1 (trùng mã node giữa các tầng và một vị trí có hai mặt lấy/trả), sau đó sửa cache và các nơi chọn điểm tiếp cận.

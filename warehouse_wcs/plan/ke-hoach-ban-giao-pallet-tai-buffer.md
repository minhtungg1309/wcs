# Bàn giao pallet tại buffer giữa hai thiết bị

**Mục tiêu.** WCS nhận một task cho pallet P01 gồm hai movement đã khai báo: A chở từ A01 đến BUFFER-01, B nhận tại BUFFER-01 rồi chở đến PACK-02. WCS phải xác nhận đúng pallet, đúng vị trí và đúng thiết bị trước mỗi lần chuyển giao. Job chỉ hoàn tất sau khi B đặt P01 tại PACK-02.

**Phạm vi đợt đầu.** Dùng một site, một map version, một buffer có sức chứa một pallet và hai thiết bị mô phỏng có vùng phục vụ khác nhau. Việc tự chia một yêu cầu đầu–cuối thành nhiều chặng thuộc giai đoạn sau. Nền tảng hiện có gồm [map đa kho](ke-hoach-map-da-kho.md) và [phục hồi task](ke-hoach-phuc-hoi-task-wcs.md).

## Trạng thái cần quan sát

| Mốc | Bằng chứng để chuyển trạng thái | Vị trí hoặc thiết bị giữ P01 |
|---|---|---|
| A lấy hàng | Lệnh PICK của A hoàn tất | A giữ P01 |
| A đặt hàng | Lệnh PLACE của A tại BUFFER-01 hoàn tất | P01 chiếm BUFFER-01 |
| B nhận hàng | B đã xác nhận PICK đúng P01 từ BUFFER-01 | B giữ P01; buffer trống |
| B giao hàng | B xác nhận PLACE tại PACK-02 | P01 ở PACK-02; job hoàn tất |

ACK chỉ xác nhận thiết bị đã nhận lệnh. Khi phản hồi chưa rõ, giữ trạng thái cuối có bằng chứng và đối soát bằng mã lệnh đã lưu. Nếu tích hợp thực tế yêu cầu cảm biến hoặc quét mã, xác định tín hiệu và cách liên kết tín hiệu với pallet trước khi nghiệm thu thiết bị thật.

## 1. Khai báo và kiểm tra hai chặng

- [x] Dùng API tạo execution hiện có. Lập fixture với cùng mã pallet `P01` trên hai movement (`M1: A01 → BUFFER-01`, `M2: BUFFER-01 → PACK-02`) cùng trỏ đến binding `BUFFER-01` trong map version của job ([handoff_integration_test.go](../internal/integration/http/handoff_integration_test.go)).
- [x] Kiểm tra tính liên tục của chuỗi bàn giao trong `CreateExecution` ([service.go](../internal/execution/service.go)) trước khi gửi lệnh đầu tiên: trả `400 Bad Request` chỉ rõ chặng sai khi lệch pallet, lệch buffer hoặc sai site; vẫn giữ hợp lệ cho các movement độc lập trong cùng job (`TestPG_Handoff_Validation_RejectsInvalidChainAndAllowsIndependentMovements`).
- [x] Bổ sung `ports.TwoEndDeviceSelector` / `device.Service.SelectForEndpoints` ([device/service.go](../internal/device/service.go)) kiểm tra cả đầu lấy (`PICK`) và đầu trả (`PLACE`) theo `served_station_codes` mà không ghi cứng mã thiết bị: `DEV-A` phục vụ `A01 → BUFFER-01`, `DEV-B` phục vụ `BUFFER-01 → PACK-02`.

**Nghiệm thu:** payload hợp lệ tạo được hai chặng theo đúng thứ tự. Payload bàn giao lệch binding bị từ chối trước khi adapter ghi nhận lệnh.

## 2. Giữ chỗ buffer và xác nhận bàn giao

- [x] Lưu bền vững quyền giữ chỗ trong `wcs.resource_leases` theo site và vị trí vật lý `buffer:<site_id>:<physical_slot_ref>` ([handoff.go](../internal/execution/handoff.go)), độc lập với `map_version_id`.
- [x] Giữ chỗ `BUFFER-01` trước khi cho A lấy pallet (ghi `buffer.reserved`). Nếu buffer đang bận hoặc có pallet khác chiếm chỗ, job sau chờ và A chưa nhận `PICK`. Khi A đặt xong, giải phóng A trong khi `P01` tiếp tục chiếm buffer (`TestPG_Handoff_BufferContention_SecondJobWaitsUntilBPicksFirstPallet`).
- [x] Trước khi gửi `PICK` cho B, xác minh chặng A đã `COMPLETED` từ PostgreSQL, `P01` đang tại đúng `BUFFER-01` trong `load_unit_runtime`, buffer thuộc đúng job và B sẵn sàng. Chỉ giải phóng `buffer:<site_id>:<slot>` (ghi `buffer.released`) sau khi B xác nhận đã `PICK` `P01`.
- [x] Lưu đủ dấu vết theo job, movement, `map_version_id`, pallet, buffer, thiết bị và mã lệnh; tách biệt quyền giữ chỗ (`wcs.resource_leases`) với bằng chứng chiếm chỗ vật lý (`wcs.load_unit_runtime`).

**Nghiệm thu:** hai job tranh BUFFER-01 thì chỉ một job được cấp chỗ. Job thứ hai chỉ tiếp tục sau khi B lấy pallet của job đầu và buffer được giải phóng.

## 3. Phục hồi tại các điểm chuyển giao

- [x] A đã nhận `PLACE` nhưng chưa có kết quả: B nhận 0 lệnh và tiếp tục chờ; sau khi xác minh A đặt thành công, B nhận đúng 1 `PICK` từ `BUFFER-01` và 1 `PLACE` tại `PACK-02` (`TestPG_Handoff_HoldAPlace_ThenVerifyDone_BRunsPickAndPlaceOnce`).
- [x] WCS dừng sau khi ghi `P01` tại buffer, trước khi giao B: khởi động lại từ PostgreSQL giữ nguyên `map_version_id` và tiếp tục từ chặng B (`TestPG_Handoff_RestartAfterAPlaces_AndBPickDisconnectRecovery/restart_after_P01_at_BUFFER01_before_B_starts`).
- [x] B đã nhận `PICK` nhưng WCS mất phản hồi: giữ buffer cho job đến khi có kết quả; khi xác minh B đã lấy, nhả buffer và tiếp tục `PLACE` bằng chính B; phản hồi trùng bị từ chối `409 Conflict` và không tạo thêm lệnh (`TestPG_Handoff_RestartAfterAPlaces_AndBPickDisconnectRecovery/B_PICK_disconnect_keeps_buffer_then_verify_resumes_PLACE_on_same_B`).
- [x] Hủy khi pallet còn ở buffer (`CancelExecution`): giữ `P01` tại `BUFFER-01` trong `load_unit_runtime`, giữ lease buffer ở trạng thái `RECONCILIATION` và ghi `buffer.occupancy_retained` (`TestPG_Handoff_CancelWhilePalletAtBuffer_RetainsOccupancy`).

## 4. Nghiệm thu qua API và PostgreSQL

- [x] Bổ sung bộ test tích hợp bàn giao 2 thiết bị tại [handoff_integration_test.go](../internal/integration/http/handoff_integration_test.go) cùng [recovery_integration_test.go](../internal/integration/http/recovery_integration_test.go), mỗi adapter có nhật ký độc lập gồm thiết bị, thao tác, vị trí, trạm và mã lệnh.
- [x] Chạy đủ các ca: giữ phản hồi `PLACE` của A, sai chuỗi bàn giao, thành công 2 thiết bị, tranh buffer giữa 2 job, restart sau khi A đặt, mất phản hồi `PICK` của B + xác minh trùng, và hủy khi pallet ở buffer.
- [x] Chạy lại toàn bộ test Go (`go test -count=1 ./...`) trên PostgreSQL thật đã áp migration: **PASS 100%** (17/17 ca PostgreSQL + HTTP API cùng `device`, `engine`, `execution`, `gateway`, `mapspace`). *(Kết quả trên xác minh bằng adapter mô phỏng; nghiệm thu phần cứng/cảm biến thực tế sẽ ghi riêng khi tích hợp thiết bị thật).*

**Bước triển khai đầu tiên:** viết một test xuyên suốt, chủ động giữ phản hồi PLACE của A. Trong lúc đó kiểm tra B nhận 0 lệnh; sau khi trả DONE, kiểm tra B nhận đúng một PICK từ BUFFER-01 và một PLACE tại PACK-02. Dùng kết quả test để xác định chính xác phần cần bổ sung trong engine.

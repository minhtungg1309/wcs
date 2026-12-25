# Phục hồi task WCS khi mất phản hồi từ thiết bị

**Mục tiêu nghiệm thu.** Một pallet đi từ A01 qua BUFFER-01 đến PACK-02. Nếu mất kết nối sau khi hãng nhận chặng đầu, WCS phải giữ được dấu vết lệnh, xác minh đúng pallet đã đến đâu và tiếp tục từ chặng phù hợp. Mỗi chặng chỉ tạo một nhiệm vụ vật lý. Job hoàn thành khi pallet đến PACK-02.

**Phạm vi đợt này.** Dùng API WCS, PostgreSQL thật và adapter AMR mô phỏng. Hai movement được khai báo trước trong task. Việc tự chia chặng và chọn hai thiết bị để bàn giao là mốc phát triển sau. Kế hoạch này tiếp nối [kế hoạch lõi map đa kho](ke-hoach-map-da-kho.md).

## 1. Lưu trạng thái chờ xác minh

- [x] Thêm migration kế tiếp ([000008_pending_verification_and_dispatch_task.up.sql](../db/migrations/000008_pending_verification_and_dispatch_task.up.sql) & [.down.sql](../db/migrations/000008_pending_verification_and_dispatch_task.down.sql)) cho phép `PENDING_VERIFICATION` trên job và movement, và `DISPATCH_TASK` trên bước workflow. Đã áp lên PostgreSQL thật và kiểm thử guard khi hạ phiên bản còn bản ghi dùng giá trị mới (`TestPG_Migration000008_DowngradeGuardRejectsActivePendingVerification`).
- [x] Trong nhánh kết quả chưa rõ, dùng một transaction duy nhất (`holdForVerification`) cập nhật đồng thời movement, job và ghi sự kiện `execution.verification_required` (kiểm tra lỗi từng lần ghi, rollback toàn bộ nếu lỗi). Giữ mã lệnh WCS, `idempotency_key`, thiết bị, `map_version_id` và `vendor_task_id` (sửa `UpdateCommandStatus` không ghi đè mất `response_payload` khi timeout).
- [x] Tách ba kết quả nghiệp vụ: hoàn tất (`DONE`), thất bại (`FAILED`), và chưa rõ / đang chạy (`TIMEOUT`/`EXECUTION_UNCERTAIN`/`ACKED`). ACK nhận lệnh chỉ lưu làm bằng chứng tiếp nhận; trong lúc chưa rõ kết quả, giữ lease thiết bị & pallet và chặn gửi lại.

**Nghiệm thu.** Sau khi chủ động ngắt phản hồi, đọc lại từ PostgreSQL thấy cả job và đúng movement đang chờ, có sự kiện trỏ tới lệnh cần tra. Nếu ghi sự kiện lỗi thì toàn bộ lần chuyển trạng thái được rollback.

Điểm sửa nằm trong [migration execution](../db/migrations/000002_init_wcs_execution.up.sql), [migration workflow](../db/migrations/000004_init_wcs_workflows.up.sql) và [dịch vụ thực thi](../internal/execution/service.go).

## 2. Xác minh theo movement và tiếp tục job

- [x] Mở rộng `ExecutionDetail` với `pending_verification` (movement, thiết bị, mã lệnh, `idempotency_key`, `vendor_task_id`, `map_version_id`, lý do chờ). Bổ sung `POST /api/v1/wcs/executions/:execution_id/movements/:movement_id/verify` và `POST /api/v1/wcs/executions/:execution_id/reconcile` trong [execution_handlers.go](../internal/integration/http/execution_handlers.go) và [server.go](../internal/integration/http/server.go). Ghi nguồn xác minh, thời điểm, kết quả và ghi chú.
- [x] Dùng chung logic áp dụng kết quả (`applyMovementCompletedTx` / `VerifyMovement` trong [verification.go](../internal/execution/verification.go)) cho adapter, đối soát và vận hành. Xác nhận `COMPLETED` cập nhật movement, step, vị trí tải và sự kiện trong cùng transaction; `FAILED` ghi nguyên nhân và vị trí cuối có bằng chứng; `UNKNOWN` giữ trạng thái chờ và ghi `movement.verification_deferred`.
- [x] Thay `ResolvePendingVerification` sang ủy quyền cho `VerifyMovement` theo movement, kiểm tra movement còn lại, tiếp tục từ chặng chưa thực hiện bằng đúng `map_version_id` của job, nhả lease trước khi bàn giao, và chỉ phát `execution.completed` khi toàn bộ chặng hoàn tất.
- [x] Dùng cập nhật có điều kiện `TransitionMovementStatus` (`WHERE id = $1 AND status = 'PENDING_VERIFICATION'`) để hai yêu cầu xác minh đồng thời chỉ áp dụng một lần (lần hai nhận `409 Conflict`, ghi `movement.verification_conflict` nếu mâu thuẫn). Thêm `RecoverInterruptedExecutions` (gọi khi khởi động trong [app.go](../internal/initialize/app.go)) để tìm lại job `RUNNING`/`PENDING_VERIFICATION` từ PostgreSQL sau khi dừng tiến trình.

**Nghiệm thu.** Xác minh chặng đầu hai lần và khởi động lại WCS tại thời điểm chuyển chặng. Lịch sử có một lần xác nhận đến BUFFER-01, một nhiệm vụ đi tiếp đến PACK-02 và một lần hoàn thành job.

## 3. Kiểm thử xuyên suốt qua API

Tạo fixture gồm site AMR do hãng điều phối, một map đã phát hành, ba trạm, pallet P01 và task hai movement. Adapter mô phỏng phải ghi nhận độc lập số nhiệm vụ nó đã nhận để phát hiện gửi trùng dù trạng thái trong WCS trông đúng.

| Tình huống | Bằng chứng cần đối chiếu |
|---|---|
| Hai chặng thành công | Lệnh lần lượt đến đúng trạm. Vị trí cuối là PACK-02. Hai movement hoàn tất trước khi job đóng. |
| Hãng đã nhận chặng đầu, mất phản hồi, sau đó tra lại được | Đối soát đúng mã lệnh. Khi hãng còn chạy thì chặng hai tiếp tục chờ. Khi hãng báo đến BUFFER-01 thì chặng hai mới bắt đầu. |
| Hãng đã nhận nhưng không có API tra lại | Job và movement giữ trạng thái chờ qua lần khởi động lại. Vận hành xác minh qua HTTP. Kiểm tra số nhiệm vụ hãng nhận cho chặng đầu bằng một. |
| Hãng xác nhận thất bại | Job có lý do lỗi, chặng hai chưa được gửi, pallet giữ vị trí cuối đã xác nhận. |
| Hai yêu cầu xác minh đồng thời hoặc có phản hồi muộn từ hãng | Chỉ một lần chuyển trạng thái và cấp chặng hai. Kết quả mâu thuẫn được ghi nhận để đối chiếu. |

- [x] Chạy bộ test Go hiện có và bộ tích hợp trên PostgreSQL đã áp migration (`go test -v ./internal/integration/http/... && go test ./...`): **PASS 9/9 ca tích hợp PostgreSQL + HTTP API** (gồm cả 3 hạng mục phục hồi nâng cao: chặng đang `RUNNING` khi khởi động lại ở cả chặng giữa lẫn chặng cuối, phản hồi trực tiếp `ACKED`/`SENT`, và phục hồi khi giải phóng lease lỗi) cùng toàn bộ các package Go khác.
- [x] Lưu fixture, lệnh chạy test và kết quả vào [recovery_integration_test.go](../internal/integration/http/recovery_integration_test.go). *(Kết quả trên thuộc adapter AMR mô phỏng; kết quả thử với hệ thống hãng thật sẽ ghi riêng khi có quyền truy cập).*

## Bổ sung hoàn tất trước mốc bàn giao 2 thiết bị

- [x] **Phục hồi chặng đang `RUNNING` / `PICKED` theo đúng loại lệnh (P1 #1):** `recoverRunningMovement` phân biệt lệnh kết thúc movement (`TRANSFER`, `PLACE`) với lệnh trung gian (`PICK`, `MOVE_LEVEL`). Khi `PICK` đã `DONE` trước lúc restart, WCS giữ movement ở `PICKED` và pallet ở trạng thái `DEVICE`, không đánh `COMPLETED` sớm, không gửi lại `PICK`, chỉ chạy tiếp `PLACE` đúng một lần rồi mới hoàn tất movement (`TestPG_Item1_RestartWhileRunning_IntermediateLegAndLastLeg`, `TestPG_P1_ShuttleRestartAfterPickDone_StaysPickedThenRunsPlaceOnce`).
- [x] **Xử lý trực tiếp phản hồi `ACKED` / `SENT`:** `dispatchHardwareCmd` giữ lệnh ở trạng thái `ACKED`/`SENT` (chưa đóng `finished_at`), chuyển job sang chờ hoàn tất (`AWAITING_VENDOR_COMPLETION`), giữ vị trí pallet ở điểm xác nhận gần nhất; khi nhận `DONE` mới cập nhật đích đúng một lần (`TestPG_Item2_DirectAckedAndSentReceipts_WaitThenApplyDoneOnce`).
- [x] **Phục hồi khi giải phóng tài nguyên lỗi kể cả chặng cuối + worker định kỳ (P1 #2):** sửa `LeaseManager.AcquireWithWait` (idempotent cho cùng owner `HELD`), `LeaseManager.Hold` (upsert `RECONCILIATION`), `LeaseManager.Release` (idempotent theo owner) và tách khóa tải theo `site_id`. `RecoverInterruptedExecutions` xử lý cả trường hợp mọi movement đã `COMPLETED` nhưng còn giải phóng lease để đóng job đúng một lần (`finalizeJobCompletedIfReady`), và chạy định kỳ qua `StartRecoveryWorker` trong [app.go](../internal/initialize/app.go) mà không cần restart (`TestPG_Item3_LeaseReleaseFailure_RetryReleasesAndResumesM2`, `TestPG_P1_LeaseReleaseFailureOnLastLeg_PeriodicWorkerFinalizesOnce`).

## Mốc kế tiếp

Sau khi các ca trên đạt, mở rộng ca A01 → BUFFER-01 → PACK-02 thành bàn giao giữa hai thiết bị. Thiết bị B chỉ nhận việc khi WCS đã xác nhận đúng pallet tại buffer và tài nguyên bàn giao sẵn sàng.

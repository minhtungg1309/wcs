# 04. Thực thi, workflow và phục hồi v1

[Hợp đồng sự kiện](03_WMS_WCS_CONTRACT.md) · [Mô hình dữ liệu](02_DATABASE_DESIGN.md)

## 1. Phân công

Với EXPLICIT_PLAN của Steel Plate, WMS giữ chỗ và gửi danh sách movement bất biến. Go tạo một ExecutionJob, lưu execution_movements theo thứ tự rồi phân rã thành Step và Command. Một movement có thể cần nhiều bước thiết bị. Chỉ phát picked tại nguồn và placed tại đích của movement. Bàn giao nội bộ giữa hai thiết bị đi qua station_flows. Khi cần thêm một vị trí thuộc sổ kho, phải xin kế hoạch mới từ WMS sau đối soát.

```go
type WorkflowPlanner interface {
    Code() string
    Version() string
    Supports(ctx WorkflowContext) bool
    BuildPlan(ctx WorkflowContext, job domain.ExecutionJob, movements []domain.Movement) ([]domain.Step, []domain.StepDependency, error)
}
```

Chọn và lưu workflow_code, workflow_version, map_version_id cùng kế hoạch trước khi phát execution.accepted. Khi phục hồi, dùng các bước đã lưu. Nếu phiên bản thực thi không còn được hỗ trợ, chặn tiếp tục và báo vận hành.

Với GOAL_BASED, Go chỉ được chọn vị trí đã được ủy quyền và giữ chỗ hợp lệ. Cố định cùng cấu trúc execution_movements trước khi chấp nhận. Thiếu quyền đảo hàng thì từ chối và yêu cầu EXPLICIT_PLAN.

## 2. Máy trạng thái

| Trạng thái | Có thể chuyển tới | Điều kiện |
|---|---|---|
| PENDING | RUNNING, REJECTED, CANCELLING | Kiểm tra kế hoạch trước khi chấp nhận. Thiếu tham chiếu để tạo job thì ghi từ chối bằng inbox và outbox. |
| RUNNING | PAUSED, CANCELLING, RECOVERING, RECONCILIATION_REQUIRED, COMPLETED, FAILED | Hoàn tất khi mọi movement đã PLACED đúng đích và mọi bước bắt buộc đã xong. |
| PAUSED | RUNNING, CANCELLING, RECOVERING | Xác minh vị trí, phiên bản, thiết bị và quyền giữ tài nguyên trước khi tiếp tục. |
| CANCELLING | CANCELLED, RECONCILIATION_REQUIRED, RECOVERING | Không cấp thêm bước. Chờ kết quả các lệnh đang dở. |
| RECOVERING | RUNNING, PAUSED, CANCELLING, RECONCILIATION_REQUIRED, COMPLETED, FAILED | Khôi phục ý định trước sự cố từ resume_state. Không tự chạy tiếp job đã tạm dừng hoặc đang hủy. |
| RECONCILIATION_REQUIRED | RECOVERING | Lưu bằng chứng, người xác nhận, lý do và thời điểm trước khi thử đối soát lại. |
| REJECTED, FAILED, CANCELLED, COMPLETED | Kết thúc | Không hồi sinh execution cũ. WMS chỉ cấp execution mới sau khi biết vị trí cuối và xác nhận lại kế hoạch. |

FAILED dành cho thất bại có kết quả vật lý đã xác định. Nếu thiếu bằng chứng thì giữ trạng thái RECONCILIATION_REQUIRED và quyền giữ chỗ. Thay đổi trạng thái bằng cập nhật có điều kiện và khóa dòng job. Ghi log chuyển trạng thái trong cùng giao dịch. Nếu lệnh hủy đến sau khi chuyển động cuối đã hoàn tất thì kết quả thực thi được ưu tiên.

## 3. Tower M1

### Xuất khay B ở ô sâu

Theo ví dụ EXPLICIT_PLAN, A và B viết tắt cho TRAY-A và TRAY-B. Mỗi dòng là kết quả sau khi xác nhận đã đặt. Dấu trống nghĩa là không có khay, không đồng nghĩa ô được cấp cho job khác.

| Mốc | D1 | D2 | Đệm | Cổng | Sự kiện cuối |
|---|---|---|---|---|---|
| Ban đầu | A | B | — | — | 2 · execution.started |
| M1 đưa A ra đệm | — | B | A | — | 4 · movement.placed |
| M2 kéo B ra gần | B | — | A | — | 6 · movement.placed |
| M3 đưa B tới cổng | — | — | A | B | 8 · movement.placed |
| M4 trả A | A | — | — | B | 10 · movement.placed |
| Kết thúc vận chuyển | A | — | — | B | 11 · execution.completed |

Mỗi movement tạo bước lấy và đặt. Tại M3, WMS ghi B tới cổng. Nếu M4 lỗi, A còn ở đệm hoặc trên thiết bị, không phát completed. Khi B được nhận trước M4, WMS lưu xác nhận riêng và cập nhật thực tế cổng. Chỉ kết sổ một lần khi đủ điều kiện hợp đồng.

### Nhập và xuất khác

- Nhập từ cổng vào ô trống bằng một movement. Nếu phải đẩy khay cũ từ D1 vào D2, WMS gửi PUSH_BACK trước INBOUND. WCS không tự chèn bước đổi ô.
- Xuất ô gần có thể kèm PULL_FORWARD cho khay phía sau. Phải thực hiện cả movement đó trước khi báo hoàn tất. Không suy diễn khay phía sau đã di chuyển vì khay chính đã tới cổng.
- Scheduler chỉ cấp bước READY khi mọi phụ thuộc FINISH đã xong và EVENT khớp đúng loại, job, bước nguồn và điều kiện đã lưu. Từ chối chu trình, tự phụ thuộc hoặc liên kết khác job. Tower v1 chỉ cần FINISH.
- Khi mở rộng Shuttle, theo dõi trạng thái gửi và nhận riêng. Chỉ ghi HANDOVER_DONE khi khớp hai phía cho cùng khay và trạm. Mất xác nhận một bên thì chặn tài nguyên liên quan.

## 4. Phát lệnh và phục hồi

1. Khóa và kiểm tra job, tài nguyên và thiết bị. Tạo command cùng trạng thái DISPATCHING trước khi gọi adapter. Khóa chống trùng là cặp step_id và command_no, giữ nguyên command ID qua các lần giao lại. attempt_no chỉ đếm lần gửi. Truyền fencing_token cho adapter có hỗ trợ. Không mở transaction khi chờ thiết bị.
2. Theo dõi send_status và execution_status độc lập. ACK chỉ chứng minh đã tiếp nhận. Phản hồi thành công có thể đến trước ACK. Không để ACK muộn ghi đè kết quả cuối. Ghi command, step, movement, vị trí khay, trạng thái phụ thuộc và outbox liên quan trong một transaction.
3. Khi restart, chặn phát lệnh mới trong vùng cần phục hồi. Nạp đúng phiên bản và kiểm tra toàn bộ job chưa kết thúc, kể cả job đang hủy hoặc tạm dừng. Giữ resume_state trước khi vào RECOVERING. Không ghi đè ý định khi restart thêm lần nữa. Soát cả DISPATCHING, SENT, ACKED, TIMEOUT và kết quả chưa rõ. Không dọn khóa chỉ vì hết TTL.
4. So sánh trạng thái adapter theo command ID, khay, nơi giữ, cảm biến và lần cập nhật. Chỉ công nhận hoàn tất khi có bằng chứng phù hợp. Ghi lại tác động còn thiếu một lần. Nếu đang thực hiện, theo dõi tiếp. Nếu chắc chắn chưa thực hiện và quyền giữ tài nguyên còn hợp lệ, cho phép giao lại cùng ID theo khả năng chống trùng của adapter.
5. IDLE, mất mạng hoặc không thấy mã lệnh chưa đủ chứng minh thiết bị chưa di chuyển. Nếu không thể phân biệt, đặt UNKNOWN cho kết quả chưa rõ, lưu quan sát cuối, tạo alarm và phát execution.reconciliation_required. Không tự nhả đệm hoặc phát lại hành động vật lý.
6. Đối soát xong mới mở từng vùng. Outbox có thể gửi lại tin cũ theo sequence ngay cả khi vùng bị chặn. Kiểm tra lần chạy và chủ sở hữu trước khi mở khóa. Chỉ tăng token khi đổi quyền sau xác minh, giữ bộ đếm bền vững.

[Ca kiểm thử cần chạy trước khi kết nối WMS](05_GATEWAY_AND_SIMULATOR.md)

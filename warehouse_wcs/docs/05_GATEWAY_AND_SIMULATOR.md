# 05. Device Gateway, Giao Thức Phần Cứng & Simulator (Tower M1 v1)

---

## 1. Giao Diện Thống Nhất (`DeviceAdapter`)

Mọi thiết bị thật lẫn thiết bị giả lập đều triển khai **cùng một Go interface** trong `internal/ports/device_adapter.go`:

```go
type DeviceAdapter interface {
    DeviceClass() string
    Connect(ctx context.Context, dev domain.Device) error
    Disconnect(sn string) error
    SendCommand(ctx context.Context, cmd domain.Command) (CommandAck, error)
    CancelCommand(ctx context.Context, sn string, cmdID string) error
    QueryState(ctx context.Context, sn string) (DeviceSnapshot, error)
    SubscribeEvents(handler func(ev domain.DeviceEvent))
}
```


Driver ánh xạ lệnh chuẩn sang giao thức, quản lý kết nối và chuẩn hóa phản hồi. Kiểm tra devices.capabilities trước khi gán step. Không giả định mọi thiết bị đều hỗ trợ hủy, truy vấn theo mã hoặc chống trùng. Adapter thiếu khả năng xác minh phải trả UNKNOWN để khóa chờ đối soát.

- CommandAck xác nhận tiếp nhận. DeviceEvent mang command ID, thiết bị, kết quả, thời điểm và nơi giữ kiện nếu xác định được. QueryState trả mã lệnh hiện tại, mã đã hoàn tất, nơi giữ, trạng thái tải và thời điểm quan sát nếu thiết bị hỗ trợ.
- TCP, MQTT, Modbus TCP, S7 hoặc OPC-UA được chọn theo tài liệu từng hãng. QoS vận chuyển tin không chứng minh thiết bị chỉ thực hiện một lần. Mọi can thiệp qua web chỉ là thao tác vận hành. Yêu cầu an toàn máy cần được kiểm chứng riêng tại công trình.
- Không nhận lệnh SIMULATION ở adapter REAL hay ngược lại. Tách DB, tài khoản, broker hoặc namespace và giới hạn kết nối mạng giữa môi trường thử và thật.

## 2. Hai cách chạy mô phỏng

| Cách chạy | Trạng thái | Mục đích |
|---|---|---|
| Trong tiến trình qua internal/gateway/simulator | Bộ nhớ riêng của ca thử, đồng hồ giả | Kiểm tra workflow nhanh, không cần phần cứng |
| Tiến trình cmd/simulator riêng | Lưu trạng thái thiết bị, khay, danh sách command ID và kết quả vào kho dữ liệu riêng | Restart WCS mà trạng thái vật lý mô phỏng vẫn còn |

Simulator độc lập không đọc load_unit_runtime của WCS để tạo câu trả lời. Nếu cùng lấy dữ liệu từ một nguồn, phép thử đối soát sẽ không phát hiện chênh lệch. Mô phỏng thời gian theo số tầng di chuyển, dùng 400 ms mỗi tầng và 800 ms cho thao tác lấy hoặc đặt như tham số thử, chưa dùng làm cam kết năng suất.

## 3. Dữ liệu thử Tower M1

- WH-STEEL-DEMO dùng site_id của ví dụ EXPLICIT_PLAN, revision 7, mode SIMULATION. Khu TOWER-M1 có area_type DIRECT_STORAGE.
- Thiết bị LIFTER-M1 có device_class LIFTER, mode SIM, transport SIM, driver virtual_tower, capabilities PICK và PLACE.
- Tạo 40 ô theo 10 tầng × 2 mặt A/B × 2 độ sâu, một đệm và một cổng. Dùng DIRECT_ADDRESS cho ô tháp, STATION cho đệm và cổng. Tổng 42 binding, không cần node.
- LOC-D1 và LOC-D2 tương ứng M1-A-L03-D1 và M1-A-L03-D2. LOC-BUF là M1-BUFFER-01, LOC-OUT là M1-HANDOFF-01. Đặt TRAY-A ở D1, TRAY-B ở D2, hai điểm còn lại trống.
- Mock WMS giữ chỗ cả bốn vị trí và hai khay, gửi [yêu cầu EXPLICIT_PLAN](03_WMS_WCS_CONTRACT.md). Đối chiếu [từng mốc](04_EXECUTION_WORKFLOW_RECOVERY.md) với dữ liệu riêng của simulator.

## 4. Tiêu chí kiểm thử bắt buộc

| Ca thử | Kết quả mong đợi |
|---|---|
| Phát lại cùng yêu cầu qua REST và Kafka | Một execution, không tăng số chuyển động vật lý |
| Cùng ID nhưng nội dung khác, sai kho hoặc mode | Chặn yêu cầu và ghi lý do, không làm mất lệnh gốc |
| Tắt WCS sau khi gửi PICK trước ACK | Đối chiếu command ID với simulator, không lấy khay lần hai |
| Mất phản hồi khi đang mang B rồi hủy | Chưa báo CANCELLED nếu chưa biết nơi giữ B, A vẫn ở đệm |
| Lỗi M4 sau khi B tới cổng | Không completed, không trừ tồn, không cấp lại đệm |
| Lease hết hạn khi thiết bị vẫn giữ khay | Giữ tài nguyên tới khi đối soát rõ |
| Nhận sequence 8 trước 7 rồi nhận lại 8 | Đọc bù sự kiện và chỉ ghi một lần |
| Đổi bản đồ giữa M2 và M3 | Tiếp tục với phiên bản đã cố định hoặc chặn khi không còn phù hợp |
| Hoàn thành bốn movement | A ở D1, B ở cổng, đệm trống, sequence 11. Mock WMS chờ bàn giao riêng |

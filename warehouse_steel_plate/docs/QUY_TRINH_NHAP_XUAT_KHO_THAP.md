# Quy trình nhập và xuất khay kho tháp

Tài liệu mô tả nghiệp vụ nguyên khay theo trao đổi hiện tại. Luồng nhập tạm thời dùng xác nhận thủ công. Thời điểm phát lệnh cho thiết bị và tín hiệu hoàn thành sẽ được đối chiếu khi có thông tin chi tiết từ kho tháp.

## Vị trí và quy tắc chung

- **Cổng chung (`HANDOFF`).** Mỗi tháp có một cổng dùng cho cả nhập và xuất. Khay có thể chờ tại cổng trước khi được đưa vào ô lưu trữ.
- **Ô 1 và ô 2.** Trong cùng một dãy và cùng một bên của tháp, ô 1 là ô ngoài, ô 2 là ô trong.
- **Buffer.** Vị trí tạm giữ khay ở ô 1 khi cần xuất khay ở ô 2.
- **Trạng thái ổn định.** Sau khi hoàn thành thao tác, nếu ô 2 có khay thì ô 1 cũng có khay.

## Nhập kho

1. Khai báo khay thuộc kho tương ứng và ghi nhận thông tin hàng trên khay. Khay chưa có ô lưu trữ.
2. Chọn tháp. Khi đặt khay tại cổng chung, ghi nhận khay đang chờ để hệ thống đánh dấu cổng bận.
3. Đưa khay vào dãy và bên được chọn. Nếu cả hai ô trống, đặt khay mới vào ô 1. Nếu ô 1 đã có khay và ô 2 trống, đẩy khay đang ở ô 1 vào ô 2 rồi đặt khay mới vào ô 1.
4. Sau khi khay đã vào đúng ô thực tế, người vận hành xác nhận nhập. Hệ thống hoàn thành job, cập nhật vị trí các khay và trạng thái các ô liên quan, đồng thời giải phóng cổng trong cùng một giao dịch.

Ví dụ, khi nhập khay A vào dãy trống rồi nhập thêm khay B vào cùng dãy và cùng bên, kết quả là B ở ô 1 và A ở ô 2.

## Xuất kho

Người vận hành chọn ô đang có khay cần xuất. Khay được đưa ra cổng chung của tháp.

1. Chọn **Bắt đầu xuất**. Hệ thống kiểm tra cổng trống và tạo job `RUNNING` để giữ cổng cùng các vị trí trong kế hoạch. Khay giữ nguyên vị trí và số tấm trên phần mềm trong lúc thao tác.
2. Thực hiện kế hoạch di chuyển của job. Khi khay đã ra đến cổng, mở chi tiết job và chọn **Ghi nhận khay đã tới cổng**. Cổng được đánh dấu có khay chờ lấy, còn job tiếp tục ở trạng thái `RUNNING`.
3. Sau khi đã lấy khay xuất khỏi cổng và hoàn thành các bước kéo dồn hoặc trả khay từ buffer, chọn **Xác nhận hoàn thành**. Hệ thống cập nhật vị trí các khay, trừ tồn và giải phóng cổng trong cùng một giao dịch.

Nếu cần hủy job, chỉ xác nhận hủy khi các khay đều ở vị trí ban đầu và cổng có thể sử dụng lại.

### Cơ cấu móc khi kéo khay ngoài

Khi cả hai ô đều có hàng, thao tác kéo khay ở ô 1 ra khỏi kệ đồng thời kéo khay ở ô 2 tiến lên ô 1 nhờ cơ cấu móc. Khi khay ngoài ra khỏi kệ, móc tách. Khay vừa được kéo từ ô 2 dừng ở ô 1 và ô 2 trống.

Hai tình huống dưới đây dùng cùng trạng thái ban đầu. Khay A ở ô 1 và khay B ở ô 2.

### Chọn xuất khay A ở ô 1

1. Kéo A ra khỏi kệ. Cơ cấu móc kéo B lên ô 1 trong cùng thao tác.
2. Khi móc tách, đưa A ra cổng chung. B ở lại ô 1 và ô 2 trống.

Nếu ô 2 đang trống, chỉ cần đưa A từ ô 1 ra cổng.

### Chọn xuất khay B ở ô 2

1. Kéo A ra khỏi kệ. Cơ cấu móc kéo B lên ô 1 trong cùng thao tác.
2. Khi móc tách, đưa A xuống buffer. B nằm ở ô 1 và ô 2 trống.
3. Đưa B từ ô 1 ra cổng chung.
4. Sau khi B xuất thành công, đưa A từ buffer về đúng ô 1. Ô 2 trống và buffer được giải phóng.

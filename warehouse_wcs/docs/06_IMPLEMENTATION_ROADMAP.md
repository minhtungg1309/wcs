# 06. Lộ Trình Triển Khai `warehouse_wcs` & Kế Thừa Từ `traffic_control_banana`

---

## 1. Bảng Kế Thừa Source Code Từ `D:\Projects\warehouse\traffic_control_banana`

| Thành phần trong Banana | Quyết định | Cách áp dụng vào `warehouse_wcs` |
| :--- | :---: | :--- |
| Clean Architecture (`cmd / internal / initialize`) | **Kiểm tra trước khi dùng** | Giữ nguyên cấu trúc DI thủ công qua `internal/initialize`, không dùng Wire. |
| `sqlc` + PostgreSQL migrations | **Kiểm tra trước khi dùng** | Giữ `sqlc`, sinh query theo 25 bảng hiện hành (migration `000001`–`000002`) và mở rộng dần theo thiết kế đích 35 bảng trong `02_DATABASE_ERD.dbml`. |
| `tcs_inbox / tcs_outbox / tcs_dlq` | **Kiểm tra trước khi dùng** | Đổi tên thành `wcs_inbox / wcs_outbox / wcs_dlq`, bỏ hoàn toàn phần Debezium projection. |
| `resource_lease` | **Kiểm tra trước khi dùng** | Dùng làm khóa tài nguyên thống nhất cho cả Tower Lifter, Buffer, Node & Segment Shuttle. |
| `internal/pathfinding` & `map_state` | **Kế thừa & Nâng cấp** | Giữ khung A*/Dijkstra, tách phụ thuộc DB; ở v2 bổ sung góc hướng + `rail_type` (học từ Megvii). |
| `service/shuttle`, `amr`, `lifter`, `conveyor` | **Kế thừa & Tách Adapter** | Chuyển phần gửi lệnh giao thức vào `internal/gateway/`, giữ phần nghiệp vụ ở `workflow/` & `execution/`. |
| `cmd/tools/amr_simulator` | **Kế thừa & Mở rộng** | Bổ sung thêm `VirtualTowerLifter` cho bài toán kiểm chứng v1 (Tower M1). |
| `*_projection` & Debezium CDC | **LOẠI BỎ** | WCS tự làm chủ bản đồ & thiết bị, chỉ nối WMS bằng `location_bindings`. |

---


## 2. Các mốc nghiệm thu

Đã có khung Go, migration, REST, DirectStoragePlanner và VirtualTower cùng tiến trình. Các mục dưới đây là tiêu chí nghiệm thu. Chưa xác nhận tích hợp WMS thật. Xem [kiến trúc](01_SYSTEM_ARCHITECTURE.md).

### A. Khung Go và dữ liệu thử

- Khởi tạo module Go, PostgreSQL, migration và sqlc theo [DBML](02_DATABASE_ERD.dbml). PostgreSQL là nguồn ghi trạng thái bền vững. Redis, TimescaleDB và EMQX có thể bổ sung sau.
- Kiểm thử ràng buộc bổ sung trong [thiết kế DB](02_DATABASE_DESIGN.md). Tạo bộ dữ liệu Tower M1 có 42 binding. Không cần chạy Banana hay WMS.
- Đạt khi migration từ DB trống thành công, seed chạy lại không nhân đôi và từ chối liên kết sai kho.

### B. Chạy trọn một lệnh bằng simulator

- Xây dựng execution, workflow Go có phiên bản, adapter giả lập, mock WMS qua REST. Làm trước một movement trực tiếp rồi thử bốn movement EXPLICIT_PLAN.
- Chạy simulator độc lập và kiểm thử [các tình huống mất kết nối](05_GATEWAY_AND_SIMULATOR.md). Chặn GOAL_BASED có đổi ô phụ nếu chưa được ủy quyền.
- Đạt khi không lặp tác động vật lý, không tự kết sổ tại cổng, phục hồi được từng mốc hoặc chuyển đối soát khi thiếu chứng cứ.

- Ghi lý do và thời điểm chờ. Hai job tranh cổng chỉ được cấp một lượt. Nhận hai kết quả đồng thời chỉ được hoàn tất một lần. Thử ACK muộn và mất kết nối khi đã lấy khay.
- Thử bàn giao thiếu một phía và giữ trạng thái simulator khi WCS restart. Đo p95 chờ cấp máy và chờ bàn giao theo [kịch bản M1](08_MEGVII_FIELD_REVIEW.md).

### C. Tích hợp kho thử

- Thêm Kafka, inbox, outbox, DLQ, checkpoint và API đọc lại sự kiện. Dùng cùng trình xử lý yêu cầu với REST. Bổ sung giao diện giám sát và phân quyền theo kho.
- Chỉ kết nối bản WMS thử tách biệt sau khi thống nhất connector. Kiểm tra giữ chỗ, nhập có PUSH_BACK, xuất có PULL_FORWARD, hủy và hàng đợi chung cổng. Không đổi WMS đang chạy trong giai đoạn thiết kế.
- Đạt khi có thể đối chiếu từng khay sau restart và ghi đúng một giao dịch khi đủ điều kiện bàn giao.

### D. Mở rộng theo công trình

- Bổ sung Map Editor, topology_links, traffic_zones, thuật toán đường đi và station_flows cho Shuttle nhiều tầng. Thử tranh chấp hai xe cùng trạm, bàn giao thiếu một phía và thay đổi phiên bản.
- Kiểm chứng adapter hãng thiết bị trên môi trường cách ly. Trước khi chuyển từng khu vực sang AUTO, nghiệm thu vận hành, an toàn máy và quy trình quay lại thủ công sau đối soát.
- Tách phụ thuộc Node của WMS thành hạng mục riêng khi planner đã dùng địa chỉ logic và có kiểm thử hồi quy.

# Tài Liệu Phân Tích & Thiết Kế Hệ Thống — Megvii Shuttle (Hetu / SOMP)

> **Mã tài liệu:** `SAD-MEGVII-SHUTTLE-01`  
> **Phiên bản hệ thống khảo sát:** Megvii Hetu `旷宇荣希越南展厅-beta1-20261026-1` (SOMP `26.4.9`, MySQL `8.0`)  
> **Nguồn dữ liệu:** Khảo sát chỉ đọc (Read-Only) trên VM `10.0.2.15` (Host `10.14.80.131`) và bản sao 104 bảng MySQL 8.0 tại `D:\Projects\shuttle_megvii\db\`.  
> **Sơ đồ trực quan đi kèm:**
> - [megvii_shuttle_architecture.html](megvii_shuttle_architecture.html) — Kiến trúc triển khai & phân tầng dịch vụ
> - [megvii_orchestration_comms_diagram.html](megvii_orchestration_comms_diagram.html) — Pipeline thuật toán TES & ma trận giao thức Hub-Connecter
> - [megvii_database_er_diagram.html](megvii_database_er_diagram.html) — Sơ đồ ERD tương tác đầy đủ 104 bảng & 87 quan hệ

---

## 1. Tổng Quan & Mục Tiêu Hệ Thống

**Megvii Hetu (河图)** là nền tảng điều phối và thực thi kho thông minh (RCS / WCS) chuyên cho hệ thống **xe Pallet Shuttle đa tầng**, thang máy nâng pallet/xe (Lifter), băng tải (Conveyor) và thiết bị ngoại vi (RFID, PLC, đèn báo, cửa an toàn).

### Mục tiêu thiết kế chính
1. **Tách biệt hoàn toàn "Bộ não điều phối" và "Phần cứng thiết bị":** Thuật toán lập lịch, tìm đường và chống va chạm trong `TES` không phụ thuộc vào hãng xe hay hãng PLC; mọi khác biệt giao thức được cô lập trong `Hub-Connecter`.
2. **Vận hành thời gian thực, an toàn tuyệt đối:** Chống va chạm 100% bằng cơ chế khóa đoạn đường (`t_navi.reserve` + `t_navi_lock`) và kiểm tra hình học đa giác (`polygon`), xử lý được bế tắc đối đầu trên ray hẹp (`t_navi_loop` + `t_navi_avoid`).
3. **Đóng gói khép kín, dễ triển khai tại hiện trường:** Toàn bộ hệ điều hành Ubuntu 24.04, Docker image, registry nội bộ và cấu hình được đóng gói trong 1 ảnh đĩa máy ảo KVM (`hetu.qcow2`, 4 vCPU, 16 GB RAM) quản lý qua **SOMP** và **Supervisor**.

---

## 2. Kiến Trúc Tổng Thể (Software & Deployment Architecture)

Hệ thống theo kiến trúc **Microservices + Event-Driven + Database-per-Service**, chia làm **4 tầng**:

### 2.1. Tầng Hạ tầng & Biên (Host → VM → Edge Gateway)
- **Host vật lý (`10.14.80.131`):** Chạy QEMU/KVM `hetu.qcow2` ở chế độ NAT nội bộ (`10.0.2.15`), mở port-forward trên `127.0.0.1`:
  - `12222 → 22` (SSH), `18880 → 18880` (SOMP), `28080 → 80` (Router HTTP), `28443 → 443` (Router HTTPS), `21947 → 1947` (Sentinel License), `5907` (VNC).
- **API Gateway (`mgks.biz.hetu.router` — OpenResty/Nginx + Lua, `:80/:443/:50051`):**
  - Mount `/var/run/docker.sock` (read-only) để tự động phát hiện các container đang chạy có biến `SERVICE_NAME` / `SERVICE_PORT` và định tuyến `/<SERVICE_NAME>/`.
  - Hỗ trợ cả HTTP/WebSocket lẫn gRPC (`:50051`), tự chuyển hướng `/` sang `/pc/login` (hoặc `/pda/login` trên thiết bị Android).
- **Cổng giao diện Web:** `pc` (cổng vận hành chính), `web-eoms` (`:16054`, giám sát thiết bị real-time qua MQTT WS `:28083`), `web-tesplay` (`:16207`, mô phỏng & phát lại quỹ đạo `tracePlay`).

### 2.2. Tầng Nghiệp vụ lõi (Core Microservices)
| Service | Ngôn ngữ | Cổng (VM) | Trách nhiệm cốt lõi |
| :--- | :---: | :---: | :--- |
| **`tes`** | Go | HTTP `10128`, gRPC `10134` | Lõi điều phối: bản đồ đa tầng, phân rã Task→Step DAG, lập lịch toàn cục (MCMF), tìm đường Dijkstra, khóa đoạn đường & giải deadlock. |
| **`hub-connecter`** | Go | HTTP `10163`, AGV `40002`, Listen `8101` | Cổng giao tiếp phần cứng đa giao thức: TCP/TLS cho Shuttle, MQTT, Modbus TCP, Siemens S7, Mitsubishi SLMP. |
| **`plugin`** | Go + JS | HTTP `10829` | Thực thi JS plugin tùy biến theo từng dự án (`/data/share/jsplugin/{tes,hub-connecter}`). |
| **`auth`** | Java (Spring Boot) | HTTP `16061` | Xác thực OAuth2, phân quyền RBAC, quản lý menu ứng dụng, i18n, WebSocket thông báo. |
| **`file-broker`** | HTTP | `81` | Lưu trữ file bản đồ, tài nguyên upload (`/data/lbg/file-broker/data`). |
| **`telegraf`** | Go | — | Thu thập dữ liệu vận hành đẩy vào InfluxDB. |

### 2.3. Tầng Dữ liệu & Truyền thông (Data & Messaging)
- **MySQL 8.0 (`:3306`):** Lưu trữ bền vững cho 4 database (`tes`, `hub_connecter`, `auth`, `nsq`).
- **Redis 7.2 (`:6379`):** Trạng thái online (`connecter-online`), nhịp tim thiết bị (`connecter-heartbeat:*`, TTL 2s), khóa nhanh.
- **EMQX 5.1.1 (`:1883` / WS `:28083`):** MQTT Broker thời gian thực giữa TES, Hub-Connecter, xe Shuttle và Web UI.
- **NSQ (`:4150–4171`):** Message queue bất đồng bộ nội bộ.
- **InfluxDB 1.8 (`:8086`):** Chuỗi thời gian (Time-Series) phục vụ phát lại quỹ đạo `web-tesplay`.
- **Elasticsearch 7.16 (`:9200`):** Lưu và tra cứu log trực quan hóa của TES (`tesLog`).

### 2.4. Tầng Quản trị & Bản quyền (Ops & Licensing)
- **`somp.server` (`:18880`)** + **MGKS DevOps** (`supervisor`, Registry `:5000`, Prometheus, Grafana, Alertmanager, Etcd, CoreDNS).
- **`devops-sentinel-license` (`:1947`)** + **License API (`:5481`)**: Kiểm tra bản quyền phần mềm (Sentinel HASP).

---

## 3. Phân Tích Thiết Kế Cơ Sở Dữ Liệu (4 Databases · 104 Bảng)

Hệ thống áp dụng triệt để mô hình **Database-per-Service**, không dùng Foreign Key vật lý xuyên database mà liên kết logic qua mã định danh nghiệp vụ (`device_sn`, `task_id`, `step_id`, `robot_id`, `map_id`).

### 3.1. Database `tes` (62 bảng — 2.75 MB) — Lõi điều phối Shuttle
Chia thành **4 phân hệ dữ liệu**:

#### A. Phân hệ Bản đồ kho đa tầng (25 bảng)
- **Cấu trúc phân cấp:** `warehouse` (kho) → `map_region_info` (phân khu) → `map_sub_map` (tầng / bản đồ con `map_id`, `sub_map_id`) → `map_node` (đỉnh) & `map_edge` (cạnh có hướng).
- **Đặc thù cho Pallet Shuttle trong `map_node`:**
  - `x, y, z`: Tọa độ 3D của nút.
  - `rail_type`: Phân biệt **`1 = Ray mẹ (母轨)`** và **`2 = Ray con (子轨)`** — cơ sở để thuật toán tính chi phí chuyển làn/đổi hướng của xe shuttle 4 chiều.
  - `no_rotate`, `pod_can_rotate`, `no_avoid`, `no_stop`, `charge_point`, `status` (cấm đi / cấm chở hàng).
- **Ràng buộc vật lý trong `map_edge`:**
  - `begin_uni → end_uni`, `type` (`0 = đường thẳng`, `1 = đường cong Bézier` kèm `control_points`), `max_velocity`, `max_acc`, `limit_width`, `limit_height`, `limit_weight`.
- **Vùng & Trạm liên tầng:**
  - `map_zone`: Làn lưu trữ / vùng chờ (`limit_cars`, `door_type`).
  - `map_station`: Trạm làm việc & **Thang máy (`is_elevator = 1`)**, nối liên tầng qua `peer_station_id_uni` và `peer_map_id`, quy định chế độ `carry_mode`.
  - `segment`: Tập các nút liên tiếp dùng để đặt trước theo đoạn; `safe_area_info`: vùng an toàn dừng khẩn cấp.
  - *(Lưu ý thiết kế: tồn tại song song 6 bảng hậu tố `*_1_3` để tương thích ngược định dạng bản đồ phiên bản cũ 1.3).*

#### B. Phân hệ Tác vụ, Phụ thuộc & Lệnh thực thi (11 bảng)
- **`task` & `task_dependency`:** Lưu yêu cầu nghiệp vụ tổng (nhập, xuất, đổi tầng, sạc) và đồ thị phụ thuộc DAG giữa các task.
- **`step` & `step_dependency`:** Mỗi `task` được phân rã thành chuỗi `step` nguyên tử (`step_type`: `1` quét, `2` chạy rỗng, `3` chở pallet, `4` sạc, `5` chuyển tầng, `6` gọi thang máy, `7` chạy thang máy, `60` ngoại vi). Cờ `can_be_deprived` cho phép tác vụ ưu tiên cao cướp quyền xe.
- **`t_station_flow`:** Máy trạng thái bắt tay 2 đầu (`send_step_id` ↔ `recv_step_id`) khi chuyển giao giữa xe Shuttle ↔ Thang máy ↔ Băng tải (`carry_mode = 1`: chở cả xe; `carry_mode = 2`: chỉ chuyển pallet).
- **`command`:** Lệnh cụ thể phát xuống robot hoặc PLC (`cmd_type`, `action`, `content`, `send_status`, `is_unloop`, `plc_code`).

#### C. Phân hệ Đội xe, Dẫn đường & Giải Deadlock (11 bảng)
- **`robot_group`, `robot_group_zone_relation`, `robot`:** Hồ sơ đội xe (`robot_id`, `device_sn`, `online_state`, `tes_state`, `current_point`, `max_floor`, `protocol_type`).
- **`t_navi` (1–1 với `robot`):** Bảng trạng thái dẫn đường thời gian thực: `plan` (lộ trình tổng), `reserve` (đoạn đường đã khóa cho xe chạy), `is_commit`, `rollback_content`, `common_path`, `block`, `turn_node`, `avoid_plan`, `avoid_cost`.
- **`t_navi_lock`:** Khóa nguyên tử theo tầng (`UNIQUE(map_id)`) chống race condition khi nhiều xe xin đường đồng thời.
- **`t_navi_loop` & `t_navi_avoid`:** Lưu các chu trình bế tắc (`loop_type`: `1` tránh khu vực, `2` thành vòng deadlock, `3` đối đầu ray hẹp), phương án `resolve_method` và đường tránh tạm `avoid_path` kèm cờ `auto_resume`.

#### D. Phân hệ PLC, Phân tích, Mô phỏng & Log (15 bảng)
- `plc_info`, `device_error`, `device_log`, `network_check`: Khai báo PLC và log thiết bị.
- `analyse_task`, `analyse_task_2`, `analyse_step_2`, `analyse_robot`, `statistics`: Thống kê KPI & hiệu suất.
- `simulation_info`, `simulation_flow`, `frame`, `frame_cold`: Dữ liệu mô phỏng và snapshot khung hình.

### 3.2. Database `hub_connecter` (3 bảng — 0.09 MB) — Cổng giao tiếp phần cứng
- **`device`:** Danh sách thiết bị kết nối (`UNIQUE(sn, device_type)`), liên kết logic với `tes.robot.device_sn`. Phân biệt `connect_type = 0` (Hub làm Server `:40002` chờ xe nối vào) và `connect_type = 1` (Hub làm Client nối tới PLC); `device_mode` (`0` thật / `1` giả lập).
- **`device_callback`:** Ánh xạ `device_type → url` callback HTTP trả về TES.
- **`hub_config`:** Cấu hình trung tâm dạng JSON: heartbeat (`1s`, TTL `2s`, retry `3s`), bảng ánh xạ `protoType`, và **bản đồ thanh ghi Modbus TCP của thang máy Megvii (`12288–12384`)**.

### 3.3. Database `auth` (38 bảng — 7.06 MB) & `nsq` (1 bảng)
- **`auth`:** Hệ thống định danh & phân quyền đầy đủ của Spring Boot: `user`, `account`, `role`, `user_role`, `resource`, `role_resource`, `application`, `role_application`, `oauth2_*`, `spring_session*`, `topic*` (thông báo), `i18n_term` (đa ngôn ngữ), `login_log*`, `operation_log*`.
- **`nsq.metadata`:** Metadata hỗ trợ hàng đợi tin nhắn NSQ.

---

## 4. Thiết Kế Thuật Toán Lõi (Xác Minh Từ Binary `tes`)

| Bài toán | Thuật toán thực tế | Module trong `tes` | Cơ chế hoạt động |
| :--- | :--- | :--- | :--- |
| **Tìm đường 1 tầng** | **Dijkstra trên `OrientedGraph`** + `DistanceMatrix` + `CalcManhattan` | `models/tesmap/dijkstra.go` | Tính đường ngắn nhất có xét **góc hướng xe/pallet**, phạt đổi hướng ray mẹ/ray con, kiểm tra giới hạn tải/kích thước theo hướng (`CheckLimitOriented`) và cộng trọng số tắc nghẽn từ **`naviHeatMap`** (cập nhật 10s). |
| **Tìm đường đa tầng** | **Đồ thị liên tầng `MapSubConnGraph`** | `dispatch/maproute/findroutev2.go` | Mô hình hóa mỗi tầng thành siêu nút nối qua thang máy (`GetElevatorTransStation`), tìm chuỗi chuyển tầng rồi ghép lộ trình từng tầng (`joinPath`). |
| **Ghép cặp Xe – Tác vụ** | **Min-Cost Max-Flow (`MCMF`) + `SPFA`** | `dispatch/matcher/basealgo/mcmf.go` | Mỗi `2s` (`startGlobalDispatch`), giải bài toán luồng cực đại chi phí cực tiểu để gán tối ưu tập xe khả dụng cho tập `step` chờ; hỗ trợ cướp quyền `can_be_deprived`. |
| **Chống va chạm đa xe** | **Windowed Reservation + Polygon Collision** | `execute/navi/algo/polygon.go`, `reserve/` | Kiểm tra giao cắt hình học đa giác thân xe/pallet (thẳng & Bézier), chỉ cấp đoạn khóa ngắn `t_navi.reserve` dưới khóa tầng `t_navi_lock`; bị chặn lâu sẽ gọi `checkNeedRePlan`. |
| **Giải Deadlock** | **Cycle Detection + Cost-based Avoidance** | `pallet_shuttle_rpg/step/unloop.go`, `advanceAvoid.go` | Dựng Wait-For Graph phát hiện vòng kẹt / đối đầu, ưu tiên chọn xe không tải (`avoid_with_pod = 0`) lùi vào `avoid_node` rồi `auto_resume`, kết hợp dọn xe rảnh sớm (`ScheduleAdvanceAvoidTask`). |

---

## 5. Thiết Kế Giao Tiếp & Giao Thức Phần Cứng

1. **TES ↔ Hub-Connecter (HTTP REST, timeout `500ms`, tải map `15s`):**
   - Lệnh đi: `/publish/control`, `/publish/manage`, `/publish/manageMapData`, `/device/plcDBControlMsg`, `/device/plcModbusControl`, `/device/plcSlmpControl`.
   - Phản hồi về (Callback phân tầng): **L0** (`controlResponseNotify`, `manageResponseNotify`) và **L1** (`dataResponseNotify`).
2. **EMQX MQTT Broker (`:1883` / WS `:28083`) — Phân cấp QoS:**
   - **QoS 2 (Exactly-once):** `megvii/device/control/*`, `megvii/device/megbot/daemon_response/*` (lệnh điều khiển tuyệt đối không được trùng/mất).
   - **QoS 1 (At-least-once):** `megvii/device/control_response/*`, `megvii/plc/device/*`, `megvii/monitor/{tracePlay,alive}/*`.
   - **QoS 0 (Fire-and-forget):** `megvii/device/report/*` (báo cáo vị trí tần suất cao, gói mới ghi đè gói cũ).
3. **Giao thức thiết bị hiện trường:**
   - **Xe Pallet Shuttle:** TCP Socket `:40002` / TLS `:40802` hoặc MQTT (`protoType: 1`, `palletShuttle.yaml`).
   - **Thang máy Megvii:** Modbus TCP (`slaveID: 1`, polling `2000ms`), đọc trạng thái `12288–12335` (`haveCar`, `haveCargo`, `CurrentLayer`, cảm biến bảo vệ trái/phải), ghi lệnh `12369–12384` (`Start/EndLayer`, `WCSInteractiveType`).
   - **PLC Băng tải / Cửa / Ngoại vi:** Siemens S7 (`rack: 0, slot: 1`, `timeout: 500ms`) và Mitsubishi SLMP (MC Protocol).

---

## 6. Luồng Nghiệp Vụ Đầu-Cuối (Ví Dụ: Xuất 1 Pallet Xuyên Tầng)

1. **Nhận lệnh:** WMS hoặc Web UI (`/pc`) gửi yêu cầu xuất pallet từ Tầng 3 về Băng tải xuất hàng Tầng 1 → `Router (:80)` chuyển vào `TES`.
2. **Phân rã DAG:** `TES` tạo `task` và chia thành chuỗi `step` có phụ thuộc trong `step_dependency`:
   - `Step 1`: Xe Shuttle Tầng 3 di chuyển không tải tới vị trí pallet (`step_type = 2`).
   - `Step 2`: Nâng pallet và chở ra cửa thang máy Tầng 3 (`step_type = 3`).
   - `Step 3`: Gọi thang máy lên Tầng 3 (`step_type = 6`), đồng bộ bắt tay qua `t_station_flow` (`haveCar` / `haveCargo` trên Modbus `12308–12309`).
   - `Step 4`: Thang máy hạ xuống Tầng 1 (`step_type = 7`, ghi thanh ghi `12373–12377`).
   - `Step 5`: Bàn giao pallet sang băng tải Tầng 1 (`step_type = 60`, PLC S7/SLMP).
3. **Lập lịch & Dẫn đường:** `MCMF + SPFA` chọn xe tối ưu → `Dijkstra` tính `plan` → `t_navi.reserve` cấp từng đoạn đường an toàn → `command` gửi qua `Hub-Connecter` xuống xe (`MQTT QoS 2` / `TCP :40002`).
4. **Giám sát khép kín:** Xe gửi báo cáo vị trí (`QoS 0`) & hoàn thành (`QoS 1`) → `Hub-Connecter` callback về `TES` → `TES` nhả khóa đoạn đường cũ, đẩy quỹ đạo lên `EMQX WS :28083` (`web-eoms`) và lưu `InfluxDB` (`web-tesplay`).

---

## 7. Hiện Trạng Vận Hành & Khuyến Nghị Kiến Trúc Cho Team

### 7.1. Hiện trạng cần lưu ý trên máy ảo khảo sát
- **`mgks.biz.hetu.tes`** hiện đang crash-loop do gọi `GET http://10.0.2.15:5481/api/v1/license` trả về HTTP `500` (cần kiểm tra Sentinel dongle / file license / đồng hồ VM `2026-12-12`).
- **`mgks.biz.hetu.auth`** đang tự thoát và khởi động lại theo chu kỳ ~7 giây trong `supervisord.log`.
- Toàn bộ hạ tầng dữ liệu (`MySQL`, `Redis`, `EMQX`, `NSQ`, `ES`, `InfluxDB`) và `hub-connecter`, `router`, `somp.server` đang hoạt động bình thường.

### 7.2. Bài học & Gợi ý nếu team tự xây dựng / mở rộng hệ thống
1. **Giữ kiến trúc tách `TES` và `Hub-Connecter`:** Đây là điểm thiết kế rất tốt của Megvii, giúp đổi hãng xe Shuttle hoặc PLC mà không phải sửa thuật toán điều phối.
2. **Đơn giản hóa stack cơ sở dữ liệu bằng PostgreSQL + TimescaleDB:** Thay vì vận hành song song MySQL + InfluxDB như Megvii, team có thể dùng **PostgreSQL** (cho dữ liệu nghiệp vụ + `JSONB` cho cấu hình linh hoạt) kết hợp extension **TimescaleDB** (cho dữ liệu chuỗi thời gian `tracePlay` / telemetry pin & tọa độ), giúp giảm chi phí vận hành và `JOIN` trực tiếp được bằng SQL.
3. **Tránh giữ song song bảng legacy (`*_1_3`):** Chuẩn hóa schema bản đồ bằng versioning cột `version` thay vì nhân đôi số lượng bảng vật lý.

---

## 8. Từ Điển Dữ Liệu Chi Tiết Toàn Bộ 104 Bảng (Data Dictionary)

Dưới đây là mô tả chi tiết **chức năng** và **mục đích sử dụng thực tế** của toàn bộ **104 bảng** trên 4 database (`tes`, `hub_connecter`, `auth`, `nsq`) đã dựng trên MySQL local `127.0.0.1:3306`:

### 8.1. Database `tes` — Phân hệ Bản đồ kho đa tầng (25 bảng)

| Tên bảng | Số cột | Chức năng chính | Dùng để làm gì trong hệ thống |
| :--- | :---: | :--- | :--- |
| `map_canvas` | 11 | Cấu hình khung vẽ giao diện bản đồ | Lưu kích thước, tỷ lệ nền canvas khi hiển thị sơ đồ kho trên Web UI (pc / web-eoms / web-tesplay). |
| `map_canvas_label` | 18 | Nhãn chữ chú thích trên bản đồ | Lưu các dòng chữ ghi chú (tên khu, số dãy kệ, mũi tên) hiển thị trực quan cho người vận hành. |
| `map_draft` | 11 | Bản nháp bản đồ đang chỉnh sửa | Lưu phiên bản bản đồ đang vẽ/sửa trên công cụ Map Editor trước khi bấm deploy áp dụng vào vận hành thật. |
| `map_edge` | 25 | Cạnh có hướng nối giữa 2 nút | Định nghĩa đường đi từ begin_uni → end_uni (đường thẳng hoặc đường cong Bézier), giới hạn vận tốc, gia tốc và tải trọng/kích thước theo hướng. |
| `map_edge_1_3` | 25 | Cạnh bản đồ (tương thích v1.3) | Bảng lưu cạnh bản đồ theo chuẩn cũ 1.3 phục vụ tương thích ngược. |
| `map_history` | 12 | Lịch sử các phiên bản bản đồ | Lưu snapshot bản đồ cũ theo version để đối chiếu hoặc khôi phục (rollback) khi cần. |
| `map_landmark` | 16 | Mốc định vị (Landmark / Reflector) | Lưu tọa độ gương phản xạ / mốc laser dùng cho định vị tương đối (relative navigation) hoặc xe SLAM. |
| `map_landmark_1_3` | 16 | Mốc định vị (tương thích v1.3) | Bảng lưu mốc định vị theo chuẩn cũ 1.3. |
| `map_link` | 10 | Liên kết chuyển tiếp liên bản đồ | Khai báo các cặp điểm kết nối giữa hai sub_map/tầng khác nhau để MapSubConnGraph lập lộ trình đa tầng. |
| `map_link_1_3` | 10 | Liên kết liên tầng (tương thích v1.3) | Bảng lưu kết nối liên bản đồ theo chuẩn cũ 1.3. |
| `map_node` | 30 | Đỉnh đồ thị bản đồ (tọa độ 3D) | Lưu tọa độ (x,y,z), góc dừng (stay_theta), loại ray (rail_type: 1 ray mẹ / 2 ray con), điểm sạc, cấm xoay/cấm dừng để Dijkstra tìm đường. |
| `map_node_1_3` | 30 | Nút bản đồ (tương thích v1.3) | Bảng lưu nút bản đồ theo chuẩn cũ 1.3 phục vụ chuyển đổi/đọc bản đồ legacy. |
| `map_node_alias` | 10 | Tên bí danh (alias) của nút bản đồ | Ánh xạ mã nút nội bộ sang mã vị trí nghiệp vụ dễ đọc (VD: mã ô kệ WMS) để hiển thị trên UI và tích hợp WMS. |
| `map_qr_info` | 10 | Thông tin mã QR dưới sàn / ray | Lưu ánh xạ mã QR vật lý gắn trên sàn/ray với tọa độ map_node giúp xe Shuttle/AGV định vị chính xác. |
| `map_region_info` | 15 | Phân khu chức năng trong kho | Chia kho lớn thành các khu vực quản lý (region_code) để gán đội xe, giới hạn phạm vi hoạt động và thống kê theo khu. |
| `map_station` | 41 | Trạm thao tác & Thang máy liên tầng | Khai báo trạm nhập/xuất, băng tải, máy bọc màng và thang máy (is_elevator = 1); liên kết 2 đầu thang máy các tầng qua peer_station_id & peer_map_id. |
| `map_station_1_3` | 41 | Trạm bản đồ (tương thích v1.3) | Bảng lưu trạm/thang máy theo chuẩn cũ 1.3 phục vụ tương thích ngược. |
| `map_sub_map` | 13 | Bản đồ từng tầng / phân khu con | Đại diện cho mỗi tầng kho (map_id, sub_map_id, kích thước width/height, version); mỗi tầng Shuttle là 1 sub_map nối nhau qua thang máy. |
| `map_sub_map_1_3` | 13 | Bản đồ tầng (tương thích v1.3) | Bảng lưu cấu trúc sub_map theo định dạng cũ 1.3 để tương thích ngược công cụ/gói bản đồ đời cũ. |
| `map_work_point` | 8 | Điểm công tác chi tiết tại trạm | Định nghĩa điểm dừng làm việc cụ thể (bên trái/phải thang máy, đầu băng tải pallet) gắn với map_station. |
| `map_zone` | 19 | Vùng / làn lưu trữ & vùng chờ | Gom nhóm các map_node thành làn kệ pallet, vùng chờ trạm, vùng cửa; kiểm soát giới hạn số xe cùng vào (limit_cars) và độ ưu tiên. |
| `map_zone_1_3` | 19 | Vùng bản đồ (tương thích v1.3) | Bảng lưu vùng/làn theo chuẩn cũ 1.3 phục vụ tương thích ngược. |
| `safe_area_info` | 27 | Vùng an toàn (Safety Zone) | Định nghĩa khu vực có cửa bảo vệ hoặc giao cắt người–xe để tự động dừng khẩn cấp các xe trong vùng khi cảm biến an toàn kích hoạt. |
| `segment` | 8 | Đoạn đường khóa theo cụm nút | Nhóm các nút liên tiếp thành 1 đoạn (segment) trong hành lang hẹp/làn ray để đặt trước và chống đối đầu. |
| `warehouse` | 7 | Khai báo kho vật lý | Lưu danh sách các kho (warehouse_id, tên kho, db_name) làm gốc phân vùng dữ liệu cho bản đồ, đội xe và tác vụ. |

### 8.2. Database `tes` — Phân hệ Tác vụ, Phụ thuộc & Lệnh thực thi (11 bảng)

| Tên bảng | Số cột | Chức năng chính | Dùng để làm gì trong hệ thống |
| :--- | :---: | :--- | :--- |
| `command` | 28 | Bản tin lệnh phát xuống thiết bị | Lưu từng lệnh cụ thể gửi tới robot hoặc PLC (nội dung lệnh, trạng thái gửi, phản hồi, lỗi, cờ lệnh giải deadlock is_unloop). |
| `impl_job` | 20 | Tác vụ triển khai / chạy hàng loạt | Quản lý các job nghiệp vụ nội bộ hoặc job sinh tự động trong quá trình vận hành/kiểm thử kho. |
| `messages` | 11 | Hàng đợi & lịch sử thông điệp | Lưu các bản tin sự kiện/callback gửi ra hệ thống ngoài (WMS) để theo dõi trạng thái gửi và chạy retryMessage (10s) khi lỗi. |
| `rate_limit` | 10 | Cấu hình giới hạn tần suất (Rate Limit) | Kiểm soát tốc độ nhận lệnh/tạo task tối đa trên mỗi robot hoặc vùng để tránh quá tải hệ thống điều phối. |
| `step` | 47 | Bước thực thi nguyên tử của Task | Mỗi task chia thành nhiều step (8 loại: quét, chạy rỗng, chở pallet, sạc, đổi tầng, gọi/chạy thang máy); là đơn vị trực tiếp gán cho xe. |
| `step_dependency` | 7 | Đồ thị phụ thuộc giữa các Step | Ràng buộc thứ tự chạy giữa các bước trong cùng 1 hoặc nhiều task (phụ thuộc hoàn thành hoặc phụ thuộc sự kiện thang máy/băng tải). |
| `t_sequence` | 4 | Bộ sinh mã số tự tăng tuần tự | Sinh mã ID duy nhất, liên tục cho task_id, step_id, cmd_id (cấu hình backend.sequence: mysql trong tes-conf.yaml). |
| `t_station_flow` | 20 | Đồng bộ bắt tay giao nhận 2 đầu | Quản lý trạng thái bàn giao giữa xe gửi và thiết bị nhận (Shuttle ↔ Thang máy ↔ Băng tải) theo carry_mode (chở cả xe hay chỉ chuyển pallet). |
| `task` | 47 | Tác vụ nghiệp vụ tổng | Lưu mỗi yêu cầu nhập kho, xuất kho, chuyển tầng, sạc pin từ WMS/UI (độ ưu tiên, trạng thái, điểm đích, ETA, callback_url). |
| `task_dependency` | 7 | Đồ thị phụ thuộc giữa các Task | Đảm bảo thứ tự nghiệp vụ: task_id chỉ được phép chạy sau khi dep_task_id đã hoàn thành hoặc được giải phóng (is_released = 1). |
| `template` | 6 | Mẫu kịch bản tác vụ (Template) | Lưu các bộ kịch bản chạy lặp lại (nhập/xuất mẫu, kịch bản demo showroom) để kích hoạt nhanh qua /apiv2/runTemplate. |

### 8.3. Database `tes` — Phân hệ Đội xe, Dẫn đường & Giải Deadlock (11 bảng)

| Tên bảng | Số cột | Chức năng chính | Dùng để làm gì trong hệ thống |
| :--- | :---: | :--- | :--- |
| `abnormal` | 27 | Nhật ký sự cố vận hành TES | Lưu các bất thường cấp hệ thống (xe kẹt quá lâu, mất kết nối, sai lệch vị trí) để cron resolveAbnormal (30s) xử lý hoặc báo vận hành. |
| `clean_qr` | 13 | Hàng đợi xử lý lỗi đọc mã QR | Theo dõi các điểm mã QR bị bẩn/mờ/đọc lỗi (cron cleanQR chạy mỗi 2s) để cảnh báo bảo trì sàn/ray. |
| `pod_layout` | 14 | Vị trí & cấu trúc pallet/container | Theo dõi pallet/container nào đang nằm ở tọa độ/ô lưu trữ nào, hướng mặt hàng và trạng thái khóa của pallet. |
| `pod_log` | 12 | Lịch sử dịch chuyển pallet | Ghi vết mọi lần nâng, hạ, di chuyển pallet bởi xe nào, lúc nào để truy xuất nguồn gốc và đối soát tồn kho. |
| `robot` | 66 | Hồ sơ & trạng thái xe Shuttle/AGV | Lưu thông tin định danh (robot_id, device_sn, IP), vị trí hiện tại (current_point, sub_map_id), trạng thái online/khóa/sạc/lỗi của từng xe. |
| `robot_group` | 12 | Nhóm đội xe | Phân nhóm xe theo loại hoặc khu vực (VD: nhóm Shuttle khu A) để lập lịch MCMF chỉ gán đúng nhóm xe phù hợp. |
| `robot_group_zone_relation` | 9 | Phân vùng hoạt động của nhóm xe | Ánh xạ N–N giữa robot_group và map_zone để quy định nhóm xe nào được phép vào làn/vùng nào. |
| `t_navi` | 37 | Trạng thái dẫn đường thời gian thực | Bảng lõi 1–1 với robot: lưu lộ trình tổng (plan), đoạn đường đã khóa an toàn (reserve), điểm xoay (turn_node), trạng thái bị chặn (block) và đường tránh. |
| `t_navi_avoid` | 11 | Lộ trình tránh tạm để giải kẹt | Lưu đường lùi tránh (avoid_path) của từng xe tham gia deadlock và cờ auto_resume để xe tự quay lại lộ trình cũ sau khi giải tỏa. |
| `t_navi_lock` | 5 | Khóa nguyên tử theo tầng bản đồ | Đảm bảo tại một thời điểm chỉ có 1 luồng tính toán sửa đổi bảng đặt trước (reserve) trên cùng map_id, tránh 2 xe khóa trùng 1 nút. |
| `t_navi_loop` | 13 | Bản ghi phát hiện bế tắc (Deadlock) | Lưu thông tin các xe đang khóa chéo thành vòng (loop_type=2) hoặc đối đầu ray hẹp (loop_type=3) và phương án giải vòng (resolve_method). |

### 8.4. Database `tes` — Phân hệ Phân tích, Mô phỏng & Nhật ký (11 bảng)

| Tên bảng | Số cột | Chức năng chính | Dùng để làm gì trong hệ thống |
| :--- | :---: | :--- | :--- |
| `analyse_robot` | 15 | Phân tích hiệu suất đội xe | Thống kê tỷ lệ chạy có tải, chạy rỗng, thời gian chờ, thời gian sạc và năng suất của từng xe Shuttle. |
| `analyse_step_2` | 13 | Phân tích hiệu suất từng Step | Đo thời gian thực tế của từng bước (chờ xe, di chuyển, chờ thang máy, nâng hạ) để tìm nút cổ chai kho. |
| `analyse_task` | 36 | Phân tích hiệu suất Task (v1) | Tổng hợp thời gian chờ, thời gian chạy, quãng đường của từng task phục vụ báo cáo KPI. |
| `analyse_task_2` | 13 | Phân tích hiệu suất Task (v2) | Phiên bản nâng cấp chi tiết hơn của bảng thống kê thời gian thực thi task (chạy định kỳ analyseTask: 60s). |
| `config` | 8 | Cấu hình động của dịch vụ TES | Lưu các tham số thuật toán và nghiệp vụ có thể bật/tắt nóng qua API (/apiv2/config/updateConfig) không cần khởi động lại container. |
| `frame` | 35 | Snapshot khung hình trạng thái kho | Lưu ảnh chụp trạng thái toàn kho định kỳ (saveSnapshotFrame: 300s) phục vụ tua lại/phục hồi trạng thái trên web-tesplay. |
| `frame_cold` | 35 | Lưu trữ lạnh các snapshot cũ | Tách dữ liệu snapshot lịch sử cũ từ bảng frame sang bảng lạnh để giữ bảng frame chính nhẹ và truy vấn nhanh. |
| `opt_log` | 11 | Nhật ký thao tác người vận hành | Ghi lại mọi thao tác can thiệp thủ công trên hệ thống (hủy lệnh, khóa xe, sửa trạng thái điểm) để kiểm toán. |
| `simulation_flow` | 15 | Luồng dữ liệu mô phỏng | Ghi nhận lưu lượng đơn hàng và kết quả từng chặng trong quá trình chạy mô phỏng kiểm thử công suất kho. |
| `simulation_info` | 32 | Cấu hình phiên mô phỏng kho | Lưu thông số các bài chạy mô phỏng (số lượng xe ảo, tốc độ simTimes, kịch bản tải) cho chế độ giả lập solo. |
| `statistics` | 19 | Bảng tổng hợp chỉ số định kỳ | Lưu các số liệu tổng hợp đẩy lên dashboard Grafana và màn hình giám sát (cron pushStatistic: 3s). |

### 8.5. Nhóm Thiết bị, PLC, `hub_connecter` & `nsq` (8 bảng)

| Tên bảng | Số cột | Chức năng chính | Dùng để làm gì trong hệ thống |
| :--- | :---: | :--- | :--- |
| `hub_connecter.device` | 11 | Danh sách thiết bị kết nối vào Gateway | Bảng lõi của Hub-Connecter: lưu SN, IP, kiểu kết nối (0: Hub làm Server :40002 cho Shuttle; 1: Hub làm Client nối PLC) và chế độ thật/mô phỏng. |
| `hub_connecter.device_callback` | 4 | Bảng định tuyến Callback về TES | Ánh xạ từng device_type sang URL HTTP callback của TES để Hub-Connecter biết gửi báo cáo thiết bị về đâu. |
| `hub_connecter.hub_config` | 7 | Cấu hình giao thức & thanh ghi phần cứng | Lưu thông số heartbeat (1s/TTL 2s), bảng ánh xạ protoType và toàn bộ bản đồ địa chỉ thanh ghi Modbus thang máy Megvii (12288–12384). |
| `nsq.metadata` | 9 | Metadata hàng đợi NSQ | Lưu thông tin cấu trúc/trạng thái phụ trợ cho hệ thống Message Queue NSQ nội bộ. |
| `device_error` | 18 | Lịch sử mã lỗi phần cứng thiết bị | Lưu mã lỗi, mức độ và thời điểm phát sinh lỗi từ xe Shuttle, thang máy, PLC để hiển thị cảnh báo và thống kê độ tin cậy. |
| `device_log` | 13 | Quản lý tệp log trích xuất từ thiết bị | Theo dõi các yêu cầu tải log từ bộ điều khiển xe Shuttle (ExtractLog) phục vụ kỹ sư chẩn đoán lỗi sâu. |
| `network_check` | 7 | Kết quả kiểm tra kết nối mạng | Lưu kết quả ping/kiểm tra độ trễ mạng từ server tới IP các xe Shuttle và PLC để phát hiện vùng sóng Wi-Fi yếu. |
| `plc_info` | 11 | Danh mục PLC trong kho | Khai báo IP, cổng, giao thức (S7/Modbus/SLMP) và URL đọc/ghi của từng tủ PLC thang máy, băng tải, cửa. |

### 8.6. Database `auth` — Xác thực, Phân quyền RBAC, Thông báo & Đa ngôn ngữ (38 bảng)

| Tên bảng | Số cột | Chức năng chính | Dùng để làm gì trong hệ thống |
| :--- | :---: | :--- | :--- |
| `auth.account` | 16 | Thông tin định danh đăng nhập | Lưu thông tin xác thực/định danh tài khoản (username, nhà cung cấp đăng nhập) liên kết với bảng user. |
| `auth.application` | 16 | Danh mục ứng dụng Web tích hợp | Đăng ký các ứng dụng con trong hệ sinh thái Hetu (pc, web-eoms, web-tesplay, somp) dùng chung 1 hệ thống đăng nhập SSO. |
| `auth.config` | 10 | Cấu hình hệ thống của Auth | Lưu tham số bảo mật (chính sách mật khẩu, thời gian hết hạn phiên, cấu hình giao diện chung). |
| `auth.databasechangelog` | 14 | Lịch sử migration schema (Liquibase) | Bảng tự động của Liquibase theo dõi các bản vá/nâng cấp cấu trúc database auth đã chạy. |
| `auth.dictionary` | 9 | Từ điển danh mục dùng chung | Lưu các bộ mã enum/danh mục hiển thị dropdown trên giao diện Web (trạng thái, loại thiết bị, mức cảnh báo). |
| `auth.document` | 16 | Tài liệu hướng dẫn / File đính kèm | Lưu metadata các tài liệu vận hành tải lên hệ thống. |
| `auth.document_directory` | 11 | Thư mục tài liệu nội bộ | Cấu trúc cây thư mục quản lý tài liệu hướng dẫn / file đính kèm trong cổng quản trị. |
| `auth.i18n_term` | 10 | Từ điển đa ngôn ngữ (i18n) | Lưu bản dịch nhãn giao diện và thông báo lỗi (Trung, Anh, Nhật, Hàn, Thái, Nga...) cho Web UI. |
| `auth.identity_provider` | 19 | Nhà cung cấp định danh ngoài (IdP) | Cấu hình tích hợp đăng nhập SSO bên ngoài (LDAP, OIDC, SAML) nếu kết nối với hệ thống công ty. |
| `auth.job` | 17 | Tác vụ nền định kỳ của Auth | Cấu hình các job nội bộ (dọn log cũ, đồng bộ dữ liệu định kỳ). |
| `auth.login_log` | 17 | Nhật ký đăng nhập gần đây | Ghi lại thời gian, IP, trạng thái thành công/thất bại mỗi lần đăng nhập để giám sát bảo mật. |
| `auth.login_log_history` | 18 | Lưu trữ lịch sử đăng nhập cũ | Bảng lưu trữ dài hạn (archive) dữ liệu cũ chuyển từ login_log sang để tối ưu truy vấn. |
| `auth.oauth2_authorization` | 25 | Phiên cấp phát Token OAuth2 | Lưu Access Token, Refresh Token, Authorization Code đang có hiệu lực để xác thực API qua Router. |
| `auth.oauth2_authorization_consent` | 3 | Lưu sự đồng ý cấp quyền OAuth2 | Ghi nhận phạm vi (scope) mà người dùng đã chấp thuận cho ứng dụng client. |
| `auth.oauth2_registered_client` | 12 | Cấu hình OAuth2 Client | Lưu danh sách ứng dụng client (client_id, secret, grant_types, redirect_uri) được phép xác thực qua Spring Authorization Server. |
| `auth.operation_log` | 21 | Nhật ký thao tác quản trị (Audit) | Ghi vết mọi hành động tạo/sửa/xóa tài khoản, phân quyền, đổi cấu hình trên toàn hệ thống. |
| `auth.operation_log_history` | 22 | Lưu trữ lịch sử thao tác cũ | Bảng lưu trữ dài hạn dữ liệu kiểm toán chuyển từ operation_log sang. |
| `auth.resource` | 18 | Danh mục tài nguyên / Menu / API | Khai báo cây menu giao diện, nút bấm chức năng và đường dẫn API cần kiểm soát quyền truy cập. |
| `auth.role` | 11 | Danh mục vai trò (Role) | Định nghĩa các nhóm quyền (Admin, Operator, Maintainer...) trong mô hình phân quyền RBAC. |
| `auth.role_application` | 8 | Phân quyền Vai trò – Ứng dụng | Quy định vai trò nào được phép truy cập vào ứng dụng Web nào. |
| `auth.role_resource` | 9 | Ma trận phân quyền Vai trò – Tài nguyên | Bảng trung gian N–N cấp quyền thao tác cụ thể của từng vai trò trên từng menu/API. |
| `auth.scheduled_tasks` | 11 | Lịch thực thi tác vụ nền | Lưu trạng thái lock và lịch chạy của các scheduled task trong Spring Boot. |
| `auth.sequence` | 3 | Bộ sinh mã tự tăng của Auth | Cấp phát ID tuần tự cho các nghiệp vụ nội bộ của service Auth. |
| `auth.spring_session` | 7 | Phiên đăng nhập Web (Spring Session) | Lưu trạng thái session đăng nhập tập trung trong DB giúp phiên làm việc bền vững khi container auth khởi động lại. |
| `auth.spring_session_attributes` | 3 | Thuộc tính chi tiết của Session | Lưu các cặp key-value dữ liệu phiên gắn với mỗi bản ghi trong spring_session. |
| `auth.subscription` | 10 | Cấu hình đăng ký nhận thông báo | Lưu quy tắc đăng ký kênh thông báo tổng quát trên hệ thống. |
| `auth.topic` | 16 | Danh mục kênh thông báo (Topic) | Định nghĩa các chủ đề thông báo hệ thống (cảnh báo lỗi thiết bị, báo động khẩn cấp, thông báo tác vụ). |
| `auth.topic_message` | 12 | Nội dung thông báo đã phát | Lưu chi tiết các bản tin cảnh báo/thông báo phát sinh trên từng topic. |
| `auth.topic_message_receiver` | 8 | Trạng thái nhận/đọc thông báo | Theo dõi người dùng nào đã nhận hoặc đã đọc bản tin trong topic_message. |
| `auth.topic_subscription` | 9 | Đăng ký theo dõi từng Topic | Liên kết quy tắc nhận cảnh báo với một topic cụ thể. |
| `auth.topic_subscription_resource` | 9 | Phạm vi tài nguyên của Topic | Lọc thông báo theo tài nguyên/khu vực cụ thể mà người nhận phụ trách. |
| `auth.topic_subscription_role` | 8 | Danh sách Role nhận cảnh báo Topic | Chỉ định nhóm vai trò nào sẽ tự động nhận thông báo từ topic_subscription. |
| `auth.topic_subscription_user` | 8 | Danh sách User nhận cảnh báo Topic | Chỉ định cụ thể những người dùng nào sẽ nhận thông báo từ topic_subscription. |
| `auth.user` | 16 | Danh sách người dùng hệ thống | Lưu thông tin tài khoản vận hành, kỹ sư, quản trị viên đăng nhập vào các cổng Web (/pc, /web-eoms, /web-tesplay). |
| `auth.user_import_record` | 11 | Lịch sử nhập tài khoản hàng loạt | Ghi nhận kết quả các lần import danh sách người dùng từ file Excel/CSV. |
| `auth.user_password_history` | 8 | Lịch sử mật khẩu người dùng | Lưu mã băm mật khẩu cũ để thực thi chính sách bảo mật không cho đặt trùng mật khẩu gần đây. |
| `auth.user_preference` | 8 | Tùy chọn cá nhân của người dùng | Lưu ngôn ngữ hiển thị, giao diện, cấu hình màn hình riêng của từng tài khoản. |
| `auth.user_role` | 8 | Liên kết Người dùng – Vai trò | Bảng trung gian N–N gán một hoặc nhiều vai trò cho từng người dùng. |

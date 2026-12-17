# Phân Tích Chuyên Sâu: Điều Phối (TES) & Giao Tiếp Thiết Bị (Hub-Connecter)

> **Phạm vi:** Phân tích 100% chỉ đọc từ cấu hình thực tế (`tes-conf.yaml`, `tes-http_api.yaml`, `hub-connecter-conf.yaml`) và schema cơ sở dữ liệu (`tes-init.sql`, `hub-connecter-init.sql`) của gói **Megvii Hetu (`旷宇荣希越南展厅-beta1-20261026-1`)**.

---

## 1. Kiến Trúc Giao Tiếp Tổng Thể Giữa TES, Hub-Connecter Và Thiết Bị

Hệ thống tách biệt rõ ràng 2 tầng trách nhiệm để thuật toán điều phối không bị phụ thuộc vào phần cứng cụ thể:

- **TES (`mgks.biz.hetu.tes`, Go, HTTP `:10128` / gRPC `:10134`)**: Chỉ làm việc với khái niệm trừu tượng (bản đồ đồ thị, robot, pallet, tác vụ, bước đi, điểm khóa).
- **Hub-Connecter (`mgks.biz.hetu.hub-connecter`, Go, HTTP `:10163`, Listen `:8101`, AGV `:40002`)**: Đóng vai trò **Protocol Gateway / Hardware Abstraction Layer**, chuyển đổi lệnh chuẩn từ TES sang giao thức riêng của từng loại xe shuttle, thang máy, băng tải, PLC, và chuyển ngược báo cáo thiết bị thành callback chuẩn trả về TES.

### 1.1. Hai mô hình kết nối vật lý (`device.connect_type`)
Trong bảng `hub_connecter.device`, mỗi thiết bị được cấu hình 1 trong 2 kiểu kết nối:
- **`connect_type = 0` (Hub làm Server):** Áp dụng cho **Xe Pallet Shuttle / AGV**. Xe chủ động mở kết nối TCP tới Hub-Connecter trên cổng **`40002`** (hoặc TLS **`40802`**) hoặc kết nối vào MQTT Broker **EMQX (`:1883`)**.
- **`connect_type = 1` (Hub làm Client):** Áp dụng cho **PLC / Thang máy / Băng tải / RFID**. Hub-Connecter chủ động kết nối tới IP của PLC và chạy vòng lặp kiểm tra tái kết nối (`ReconnectDevice`, chu kỳ `connectRetryTime: 3s`).
- Ngoài ra có cờ **`device_mode`**: `0` = thiết bị thật, `1` = chế độ giả lập (Simulator).

### 1.2. Cơ chế Heartbeat & Quản lý Online
- `hub-connecter` chạy cron `Heartbeat` mỗi **`1 giây`** (`heartbeatTime: 1`), cập nhật trạng thái vào Redis:
  - Tập thiết bị online: key `connecter-online`
  - Key nhịp tim từng thiết bị: `connecter-heartbeat:<id>` với TTL **`2 giây`** (`heartbeatKeyExpireTime: 2`)
  - URL callback theo loại thiết bị: `device-callback-url-<type>`

---

## 2. Chi Tiết Các Giao Thức Giao Tiếp Thiết Bị

### 2.1. Giao tiếp nội bộ TES ↔ Hub-Connecter (HTTP REST)
- **Chiều TES → Hub-Connecter (`http://devops-manager/hub-connecter/...`):**
  - Điều khiển xe/robot (timeout `500ms`, tải bản đồ `15000ms`):
    - `/publish/control` — Gửi lệnh di chuyển / nâng hạ / dừng khẩn cấp
    - `/publish/manage` — Gửi lệnh quản trị (khởi động lại, đổi chế độ, đồng bộ)
    - `/publish/data` — Gửi dữ liệu nghiệp vụ
    - `/publish/manageMapData` — Đồng bộ bản đồ xuống xe (`timeout: 15s`)
    - `/device/add`, `/device/update`, `/device/remove` — Quản lý vòng đời thiết bị
  - Điều khiển & đọc tín hiệu PLC / Thang máy:
    - Siemens S7: `/device/readPlcDBReport`, `/device/plcDBControlMsg`, `/device/sendEleS7PLC`, `/device/readS7PLC`, `/device/writeS7PLC`
    - Modbus TCP: `/device/readPlcModbusReport(s)`, `/device/plcModbusControl(Msg)`
    - Mitsubishi SLMP: `/device/readPlcSlmpReports`, `/device/plcSlmpControl`, `/device/writeSlmpData`, `/device/sendEleSlmpPLC`
- **Chiều Hub-Connecter → TES (Upstream HTTP Callback phân tầng L0 / L1):**
  - `L0 · TOPIC_CONTROL` → `POST http://devops-manager/tes/apiv2/robot/controlResponseNotify` (phản hồi thực thi lệnh)
  - `L0 · TOPIC_MANAGE` → `POST http://devops-manager/tes/apiv2/robot/manageResponseNotify` (phản hồi lệnh quản trị)
  - `L1 · TOPIC_DATA` → `POST http://devops-manager/tes/apiv2/robot/dataResponseNotify` (dữ liệu cảm biến/báo cáo định kỳ)

### 2.2. Giao tiếp qua MQTT Broker (EMQX 5.1.1 — `:1883` & WS `:28083`)
TES và Hub-Connecter sử dụng **EMQX** với bảng định tuyến topic và **mức QoS phân cấp theo độ quan trọng** (khai báo trong `tes-conf.yaml → routingRule`):

| Topic Pattern | Nhóm | QoS | Ý nghĩa & Lý do chọn QoS |
| :--- | :--- | :---: | :--- |
| `megvii/device/control/*` | `device` | **2** | Lệnh điều khiển xuống xe — **Exactly-once** (tuyệt đối không để mất hoặc chạy lặp 2 lần). |
| `megvii/device/megbot/daemon_response/*` | `device` | **2** | Phản hồi từ daemon trên robot — đảm bảo chính xác trạng thái hệ thống. |
| `megvii/device/control_response/*` | `device` | **1** | Xác nhận nhận lệnh từ xe — **At-least-once**. |
| `megvii/plc/device/report/*` | `device` | **1** | Báo cáo tín hiệu PLC (cảm biến, cửa, thang máy). |
| `megvii/plc/device/control_response/*` | `device` | **1** | Xác nhận lệnh điều khiển PLC. |
| `megvii/device/report/*` | `device` | **0** | Báo cáo vị trí, tốc độ, pin tần suất cao — **Fire-and-forget** (gói mới thay thế gói cũ, giảm trễ). |
| `megvii/monitor/tracePlay/*` | `monitor` | **1** | Dữ liệu quỹ đạo thời gian thực cho `web-tesplay` và `InfluxDB`. |
| `megvii/monitor/alive/*` | `monitor` | **1** | Trạng thái sống (heartbeat) cho màn hình giám sát `web-eoms`. |

### 2.3. Giao tiếp trực tiếp với Xe Pallet Shuttle (`TCP :40002` / `TLS :40802`)
- **Kênh vận chuyển:** TCP Socket dài hạn (`agvPort: 40002`, `agvTlsPort: 40802` với chứng chỉ `/data/share/server.crt`, `server.key`) hoặc MQTT.
- **Định tuyến theo `device_type` (`hub_config.protoType`):** Hub-Connecter ánh xạ mã loại thiết bị sang bộ giải mã giao thức tương ứng (`protoType: 1, 2, 3, 5, 14, 15, 106, 142`), trong đó nhóm `protoType = 1` bao gồm các dòng robot/shuttle chính của Megvii (`palletShuttle.yaml`).

### 2.4. Giao tiếp với PLC Thang Máy & Băng Tải (Modbus TCP, Siemens S7, Mitsubishi SLMP)
Hệ thống hỗ trợ đồng thời **3 giao thức PLC công nghiệp**:
1. **Siemens S7 (S7comm / ISO-on-TCP):** Cấu hình `rack: 0`, `slot: 1`, `timeout: 500ms`. Đọc/ghi trực tiếp vào các Data Block (`DB`) của PLC Siemens.
2. **Mitsubishi SLMP (MC Protocol):** Đọc/ghi thanh ghi cho PLC Mitsubishi (băng tải/thang máy Surui, Mitsu).
3. **Modbus TCP (`slaveID: 1`):** Dùng cho **Thang máy nâng pallet/xe Megvii (`megviiElevator`)** với chu kỳ polling `readInterval: 2000ms`, `readTimeout: 1000ms`, `retryTimes: 5`, `workTimeout: 36000ms`.

#### Bản đồ thanh ghi Modbus TCP của Thang máy Megvii (trích từ `hub_config`)
| Chiều | Địa chỉ thanh ghi | Tên trường | Chức năng |
| :--- | :---: | :--- | :--- |
| **Đọc (PLC → Hub)** | `12288` | `getPLCLifeCounter` | Bộ đếm nhịp tim từ PLC để phát hiện mất kết nối |
| **Đọc** | `12290–12293` | `FinishedWorkID`, `WorkStatus`, `WorkType`, `WorkDataUpdate` | Trạng thái công việc hiện tại & cờ hoàn thành |
| **Đọc** | `12299–12300` | `PLCInteractiveStatus`, `InteractiveDataUpdate` | Tín hiệu bắt tay giao nhận xe/hàng với tầng |
| **Đọc** | `12306–12311` | `Mode`, `AlarmStatus`, `haveCargo`, `haveCar`, `Left/RightGuard` | Chế độ, báo động, **cảm biến có pallet (`haveCargo`)**, **có xe shuttle (`haveCar`)**, cảm biến an toàn 2 bên |
| **Đọc** | `12312–12316` | `RunningWorkID`, `TotalLayers`, `CurrentLayer`, `Coordinate`, `Velocity` | Tầng hiện tại, tọa độ, vận tốc thang máy |
| **Đọc** | `12332–12335` | `getAlarmInfo1..4` | Mã lỗi chi tiết của thang máy |
| **Ghi (Hub → PLC)** | `12369` | `setWCSLifeCounter` | Nhịp tim gửi từ hệ thống WCS/TES xuống PLC |
| **Ghi** | `12371–12372` | `setWorkID`, `setWorkType` | Mã lệnh & loại tác vụ thang máy |
| **Ghi** | `12373–12376` | `StartPosition`, `StartLayer`, `EndPosition`, `EndLayer` | Tọa độ & tầng xuất phát → tầng đích |
| **Ghi** | `12377` | `setWCSWorkDataUpdate` | Cờ kích hoạt thực thi lệnh mới |
| **Ghi** | `12383–12384` | `setWCSInteractiveType`, `WCSInteractiveDataUpdate` | Tín hiệu xác nhận bắt tay (cho xe vào/ra cabin thang máy) |

---

## 3. Thuật Toán Điều Phối & Dẫn Đường Bên Trong TES

Toàn bộ bộ não điều phối của TES vận hành theo **4 tầng thuật toán nối tiếp nhau**, được kích hoạt bởi các vòng lặp định kỳ (`crontab` trong `tes-conf.yaml`) và sự kiện real-time từ thiết bị.

### 3.1. Tầng 1: Phân Rã Tác Vụ & Đồ Thị Phụ Thuộc (Task → Step DAG)
- Khi nhận một đơn hàng (từ WMS `/containInfo/taskList`, Web UI, hoặc JS Plugin `/apiv1/incrInTask`, `/apiv1/incrOutTask`), TES phân rã `task` thành chuỗi các `step` nguyên tử trong bảng `step` gồm 8 loại (`step_type`):
  1. `1` — Quét mã pallet/container (`scan_node_id`)
  2. `2` — Di chuyển xe không tải
  3. `3` — Di chuyển xe kèm pallet/container (`pod_id`, `unload_pod`)
  4. `4` — Đi sạc pin (đến ngưỡng `uc_power`)
  5. `5` — Chuyển tầng / chuyển bản đồ (`from_map_id → des_map_id`)
  6. `6` — Gọi thang máy
  7. `7` — Điều khiển thang máy di chuyển
  8. `60` — Tác vụ ngoại vi (băng tải, máy bọc màng, cửa)
- Các bước được ràng buộc bởi **Đồ thị phụ thuộc có hướng (DAG)** qua 2 bảng `task_dependency` và `step_dependency`:
  - `dep_type = 1` (**Phụ thuộc hoàn thành**): Bước sau chỉ chuyển sang `ready` khi bước trước đạt `status = 4 (thành công)`.
  - `dep_type = 2` (**Phụ thuộc sự kiện**): Bước sau được kích hoạt khi có sự kiện đồng bộ (ví dụ: thang máy tới tầng & mở chốt an toàn).
- **Đồng bộ giao nhận đa thiết bị (`t_station_flow`):** Với các bước chuyển tiếp giữa **Xe Shuttle ↔ Thang máy ↔ Băng tải**, TES quản lý state machine bắt tay 2 đầu (`send_step_id` & `recv_step_id`) theo `carry_mode`:
  - `carry_mode = 1`: Chở **cả xe shuttle** lên thang máy để đổi tầng.
  - `carry_mode = 2`: Chỉ chuyển giao **pallet/container** tại trạm trung chuyển.

### 3.2. Tầng 2: Lập Lịch Toàn Cục & Phân Bổ Xe (Global Dispatch)
- Chạy định kỳ mỗi **`2 giây`** (`startGlobalDispatch: 2`).
- Thuật toán gom tất cả `step` đang ở trạng thái chờ (`status = 1`), sắp xếp theo `priority` và thời gian chờ (`ready_time`), sau đó gán cho đội xe khả dụng theo:
  - Nhóm thiết bị (`device_type`, `device_group`), khoảng cách tới điểm lấy hàng, mức pin và tải hiện tại.
  - **Phân bổ động cho Pallet Shuttle:** Bật cờ `PSReturnWarehouseDynamicDistribute: true` (tự động chọn vị trí/làn trả pallet tối ưu) và `PSDynamicSelectArm: true`.
  - **Cơ chế cướp quyền (Preemption — `can_be_deprived`):** Nếu xuất hiện tác vụ khẩn cấp có `priority` cao hơn, TES có thể thu hồi xe đang chạy bước có cờ `can_be_deprived = 1` để phục vụ tác vụ ưu tiên.

### 3.3. Tầng 3: Quy Hoạch Đường Đi & Khóa Đoạn Đường (Path Planning & Windowed Reservation)
- **Mô hình bản đồ:** Đồ thị có hướng theo từng tầng (`map_id`), gồm nút (`map_node`, mã QR `map_qr_info`), cạnh (`map_edge`), đoạn đường (`segment`), vùng an toàn (`safe_area_info`).
- **Quy hoạch đường đi có trọng số động (`plan`):**
  - Tính đường đi tối ưu từ `start` → `destination` (có thể qua điểm trung gian `mid_des_node`), có tính đến góc xoay xe (`cur_theta`), góc xoay pallet (`cur_podtheta`), điểm xoay (`turn_node`, `turn_type`) và **bản đồ nhiệt tắc nghẽn (`naviHeatMap`, cập nhật mỗi 10s)** để né các nút giao đang đông xe.
- **Khóa nguyên tử theo tầng (`t_navi_lock`):** Mọi thao tác xin cấp đường trên một tầng (`map_id`) đều đi qua khóa đọc/ghi `t_navi_lock` để tránh race condition giữa hai xe cùng xin 1 ô lưới cùng lúc.
- **Thuật toán Đặt trước đoạn đường (Segment Reservation — `t_navi.reserve`):**
  - Xe **không** được phép chạy tự do toàn bộ `plan` ngay lập tức. Thay vào đó, TES chỉ cấp phát từng đoạn ngắn phía trước xe vào trường **`reserve`** (và đánh dấu `is_commit`).
  - Xe chỉ được chạy trong phạm vi `reserve` đã khóa. Khi xe đi qua nút cũ (báo cáo qua `megvii/device/report/*`), TES nhả khóa nút phía sau và xin mở rộng `reserve` về phía trước (sliding window).
  - Nếu xin mở rộng thất bại (nút phía trước đang bị xe khác giữ), TES giữ nguyên hoặc rollback bằng `rollback_content`, buộc xe dừng an toàn trước điểm xung đột — **chống va chạm 100%**.

### 3.4. Tầng 4: Phát Hiện & Giải Deadlock ("Thành Vòng" — Cycle Detection & Avoidance)
Trong kho Pallet Shuttle có nhiều lối đi hẹp và ngã tư ray, cơ chế reservation giúp không va chạm nhưng có thể phát sinh **Deadlock** (Xe A giữ nút Xe B cần, và ngược lại). TES giải quyết bằng bộ đôi bảng **`t_navi_loop`** và **`t_navi_avoid`**:

1. **Phát hiện xung đột / chu trình (`t_navi_loop`):**
   - TES xây dựng đồ thị chờ (Wait-For Graph) từ trường `block` và `common_path` trong `t_navi`.
   - Phân loại 3 kiểu bế tắc (`loop_type`):
     - `1` — **Tránh né khu vực (`区域避让`)**
     - `2` — **Deadlock thành vòng (`成环`)**: chu trình khép kín gồm $N \ge 2$ xe chờ lẫn nhau.
     - `3` — **Xung đột đối đầu (`避让`)**: 2 xe đối mặt nhau trên cùng 1 làn ray hẹp.
2. **Giải vòng & Tạo đường tránh (`t_navi_avoid`):**
   - TES tính chi phí tránh (`avoid_cost`) của từng xe tham gia vòng (có xét tới `avoid_with_pod` — ưu tiên cho xe **không tải** lùi tránh xe đang chở hàng).
   - Sinh phương án `resolve_method` và đường tránh tạm `avoid_path` hướng tới điểm tránh trống gần nhất (`avoid_node`), đồng thời đặt trước `avoid_reserve`.
   - Khi xe tránh lùi vào `avoid_node`, nút cổ chai được giải phóng cho xe ưu tiên đi qua.
   - Sau khi vòng giải xong (`status = 1`), nếu bật `auto_resume = 1`, xe tránh tự động hủy trạng thái tránh và tiếp tục lộ trình `plan` ban đầu.
3. **Giám sát bất thường & Tự phục hồi (`crontab`):**
   - `checkReportHalted: 10s`: Phát hiện xe đứng yên/mất báo cáo quá lâu.
   - `checkTaskExecuteTimeout: 10s`: Phát hiện bước chạy quá thời gian dự kiến (`estimate_finish_time`).
   - `retryMessage: 10s`: Gửi lại bản tin lệnh bị trượt.
   - `resolveAbnormal: 30s`: Chu kỳ kiểm tra và xử lý các điểm bất thường (`abnormal_node`).
   - `hubDataReport: 0.5s`: Đồng bộ trạng thái thiết bị từ Hub-Connecter với tần suất 2 lần/giây.


---

## 4. Thuật Toán Tìm Đường & Ghép Cặp Thực Tế (Xác Minh Từ Binary `tes`)

Kết quả đọc chỉ đọc từ cấu trúc symbol của binary `/usr/local/bin/tes` và schema `map_node` / `map_edge` cho thấy Megvii Hetu kết hợp **4 thuật toán lõi** thay vì chỉ dùng 1 thuật toán đơn lẻ:

1. **Dijkstra trên Đồ thị có hướng xét góc quay (`models/tesmap/dijkstra.go`, `OrientedGraph`):**
   - Tìm đường ngắn nhất (`FindShortPath`, `InitMinSetWithStartNodeV3`) trên đồ thị nút–cạnh có hướng, có xét đến **góc hướng hiện tại của xe & pallet** (`AngleWithCurTheta`, `EdgeFace`), chi phí xoay (`rotate.go`, `turn_node`), giới hạn kích thước/tải trọng theo hướng (`CheckLimitOriented`: `limit_width`, `limit_height`, `limit_weight`), phân loại **ray mẹ / ray con** của Shuttle (`rail_type: 1 = 母轨, 2 = 子轨`) và **bản đồ nhiệt tắc nghẽn (`naviHeatMap`)**.
   - Dùng **Ma trận khoảng cách tính sẵn (`DistanceMatrix.GetNodeMinDistance`)** và **khoảng cách Manhattan (`CalcManhattan`)** để truy vấn nhanh chi phí di chuyển khi lập lịch.
2. **Tìm đường đa tầng / liên bản đồ (`MapSubConnGraph` & `maproute/findroutev2.go`):**
   - Mô hình hóa các tầng kho (`map_id` / `sub_map_id`) thành đồ thị siêu nút nối qua **thang máy / trạm chuyển tiếp (`GetElevatorTransStation`)**, tìm chuỗi chuyển tầng (`FindRouteSteps`) rồi ghép lộ trình từng tầng (`joinPath`).
3. **Ghép cặp Xe – Tác vụ toàn cục bằng Min-Cost Max-Flow (`MCMF` + `SPFA`):**
   - Module `service/dispatch/matcher/basealgo/mcmf.go` (`(*MCMF).Spfa`) giải bài toán **Luồng cực đại – Chi phí cực tiểu (Min-Cost Max-Flow)** để phân bổ tối ưu tập xe khả dụng cho tập tác vụ chờ.
4. **Kiểm tra va chạm hình học đa giác + Tránh sớm + Giải vòng (`navi/algo/*`, `unloop.go`, `advanceAvoid.go`):**
   - `robot_route_planner.go` kết hợp `polygon.go`, `cross.go`, `curve.go` (hỗ trợ cả đoạn thẳng và đường cong **Bézier**), `line.go` để kiểm tra vùng quét thân xe/pallet khi đi thẳng, rẽ cong và xoay tại chỗ.
   - Kết hợp **Windowed Segment Reservation (`t_navi.reserve`)**, **Replan động (`checkNeedRePlan`)**, **Tránh sớm cho xe rảnh (`ScheduleAdvanceAvoidTask`)** và **Giải deadlock riêng cho Pallet Shuttle (`pallet_shuttle_rpg/step/unloop.go`)**.

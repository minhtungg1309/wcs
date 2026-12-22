# 05. Device Gateway, Giao Thức Phần Cứng & Simulator (Tower M1 v1)

---

## 1. WCS – Device Gateway contract

WCS uses the transport interface in [device_adapter.go](../internal/ports/device_adapter.go). The common gRPC schema is [device.proto](../../contracts/device/v1/device.proto). The WCS device service selects devices by area, class and mode. Gateway receives the SN and resolves the local driver. Gateway validates command metadata and device-specific target before workflow execution.

- WCS sends Execute, ValidateCommand, QueryState and Cancel over gRPC.
- Driver configuration and protocol implementation are in the external Gateway.
- Gateway owns command serialization, device identity, receipt replay and active-command journal.
- SIM and REAL modes are checked at both boundaries. Physical robot registration is local Gateway configuration; virtual registration is enabled only on selected SIM Gateways.
- Real IO and automatic execution reconciliation still require further implementation.

## 2. Run the simulators

| Process | Configuration | Purpose |
|---|---|---|
| Device Gateway | configs/virtual.yaml, port 9096 | Virtual Tower and AMR models, state snapshots and command journal |
| Device Gateway | configs/simulator.yaml, port 9095 | SEER driver connected to local TCP simulator |
| Device Gateway | configs/shuttle_sim.yaml, port 9098 | Shuttle 4D MQTT driver connected to `shuttle_simulator.py` (MQTT `127.0.0.1:1883`) |
| Device Simulator | cmd/seer | Robot TCP wire protocol simulator |

Start the default virtual Gateway before WCS:

```powershell
cd device_gateway
go run ./cmd/server -config configs/virtual.yaml
```

The virtual physical models live in [device_simulator/virtual](../../device_simulator/virtual). See [Gateway instructions](../../device_gateway/README.md) for registrations and SEER wiring.

## 3. Dữ liệu thử Tower M1

- WH-STEEL-DEMO dùng site_id của ví dụ EXPLICIT_PLAN, revision 7, mode SIMULATION. Khu TOWER-M1 có area_type DIRECT_STORAGE.
- Thiết bị LIFTER-M1 có device_class LIFTER, mode SIM, transport SIM, driver gateway_grpc, config.simulation_profile virtual_tower, capabilities PICK và PLACE.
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

---

## 5. Phân lớp Adapter/Driver & Quyết định gRPC vs MQTT Cluster

### 5.1. Ranh giới 3 lớp từ WCS xuống phần cứng

```text
WCS Core (warehouse_wcs)
  └─ internal/gateway/grpc_adapter.go    (Transport Adapter phía WCS — gRPC Client)
       │ gRPC (contracts/device/v1/device.proto)
       ▼
Device Gateway (device_gateway)
  └─ internal/gateway/server.go          (gRPC Server, SIM/REAL guard, Command Journal)
       ├─ internal/drivers/seer/         (Hardware Driver SEER — TCP 19204/19206)
       ├─ internal/drivers/shuttle/      (Hardware Driver Shuttle 4D — MQTT)
       ├─ internal/drivers/plc/          (Tương lai: PLC Tháp — Modbus TCP / Siemens S7)
       └─ device_simulator/virtual/      (Virtual Tower / Virtual AMR)
```

- **WCS Core** chỉ làm việc với 1 transport duy nhất (`gateway_grpc`), không phụ thuộc giao thức hãng.
- Thêm thiết bị mới chỉ cần viết thêm 1 thư mục driver trong `device_gateway/internal/drivers/`.

### 5.2. Khi nào dùng gRPC, khi nào dùng MQTT Cluster (EMQX)?

| Lớp giao tiếp | Giao thức khuyến nghị | Lý do & Lưu ý triển khai |
|---|---|---|
| **WCS Core ↔ Device Gateway** *(Control Plane)* | **gRPC** *(mặc định hiện tại)* | Schema chặt (`device.proto`), Request/Response + Stream rõ ràng (`ACK`, `ValidateCommand`, `Cancel`, lỗi trả về tức thì), không cần tự chế cơ chế ghép cặp request/response trên pub/sub. |
| **Device Gateway ↔ Shuttle / IoT / Cảm biến** *(Field / Telemetry)* | **MQTT** *(Production: **EMQX Cluster ≥ 3 node**)* | Nhẹ, chịu Wi-Fi chập chờn tốt, hỗ trợ nhiều thiết bị bắn telemetry chu kỳ 100–300ms. Khi lên xưởng thật nhiều xe, thay 1 con Mosquitto đơn lẻ bằng **EMQX Cluster 3 node** để chống sập (HA) và chia tải (Shared Subscription), không cần sửa code driver. |
| **WCS trên Cloud ↔ Nhiều nhà xưởng sau NAT/Firewall (không có VPN)** | **Cân nhắc thêm MQTT Cluster / Reverse Tunnel** | Nếu nhà xưởng không mở port gRPC vào được, Gateway tại xưởng có thể chủ động nối ra MQTT Cluster (EMQX) trên Cloud. Chỉ cần bổ sung thêm 1 Transport Adapter phía WCS mà không đổi kiến trúc lõi. |

### 5.3. Lộ trình bổ sung khi lên Production thực tế
1. **Background State Sync (`WatchState` / Heartbeat)**: đồng bộ `device_runtime` định kỳ 1–2s ngay cả khi thiết bị đứng yên để phát hiện tức thì `OFFLINE`, `E-Stop`, lỗi nguồn/pin.
2. **Startup Reconciliation**: khi WCS khởi động lại, đối soát các job đang `RUNNING` với `QueryState` và command journal trên Gateway.
3. **Multi-robot Traffic Lock**: mở rộng `WorldState` khóa thêm theo `node`/`segment` phía trước khi nhiều xe AMR/Shuttle chạy đồng thời trên cùng mặt sàn.
4. **Outbox Publisher**: bật worker đọc `wcs.wcs_outbox` đẩy sự kiện có `sequence` tăng dần ra Kafka/Webhook cho WMS.

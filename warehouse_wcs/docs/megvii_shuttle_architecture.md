# Báo Cáo Phân Tích Kiến Trúc Hệ Thống Megvii Shuttle (Hetu / SOMP)

> [!NOTE]
> Toàn bộ quá trình khảo sát được thực hiện **chỉ đọc (read-only)**, không tạo, sửa hay xóa bất kỳ tệp tin hoặc tiến trình nào trên máy chủ `10.14.80.131` và máy ảo `NOTSPECIFIED`.

---

## 1. Tổng Quan Dự Án & Kiến Trúc Hạ Tầng

Hệ thống bên Megvii cung cấp là nền tảng **Megvii Hetu (河图)** — hệ thống điều phối và thực thi tác vụ robot / xe shuttle kho thông minh (RCS / WCS), được triển khai và quản lý vòng đời qua **SOMP (Smart Operations Management Platform)** và **MGKS DevOps**.

- **Phiên bản gói triển khai:** `旷宇荣希越南展厅-beta1-20261026-1` (*Showroom Việt Nam - beta1*, đóng gói ngày `2026-10-26 14:57:33`).
- **Bộ cài nền tảng:** `lbg_deploy_26.4.9_somp-release_26.4.9_mysql8.0_install_amd64_deb.xz.run` (~2.4 GB).
- **Cách triển khai:** Chạy bên trong một **máy ảo QEMU/KVM** (`hetu.qcow2`, 4 vCPU, 16 GB RAM, Ubuntu 24.04.4 LTS) nằm trên máy chủ vật lý `10.14.80.131`.

```mermaid
flowchart LR
    WIN["Máy Windows của bạn"] -->|SSH Jump port 22| HOST["Máy chủ thật 10.14.80.131\n(user: rd-udcn-serverai)"]
    HOST -->|"QEMU Port Forward\n127.0.0.1:12222 / 18880 / 28080 / 21947"| VM["Máy ảo Ubuntu 24.04 (hetu.qcow2)\nIP nội bộ: 10.0.2.15"]

    subgraph VM_INNER["Bên trong Máy Ảo Megvii Hetu"]
        SUP["Supervisor + Docker"]
        SOMP["SOMP Server (:18880)\nQuản lý triển khai"]
        RTR["Hetu Router / OpenResty\n(:80, :443, :50051 gRPC)"]
        UI["Web UI\npc / web-eoms / web-tesplay"]
        TES["TES (:10128 / :10134)\nLõi lập lịch & dẫn đường"]
        HUB["Hub-Connecter (:10163 / :40002)\nCổng kết nối thiết bị & PLC"]
        INFRA["Hạ tầng dữ liệu\nMySQL · Redis · EMQX · NSQ · ES · InfluxDB"]
        LIC["Sentinel License (:1947)\nDevOps License API (:5481)"]

        RTR --> UI
        RTR --> TES
        RTR --> HUB
        TES <--> HUB
        TES <--> INFRA
        HUB <--> INFRA
        TES -.->|Check license| LIC
    end

    VM --> VM_INNER
```

---

## 2. Bản Đồ Các Thư Mục Trên Máy Ảo

Hầu hết thư mục ở gốc `/` (`bin`, `etc`, `usr`, `var`, `proc`, `sys`, `dev`, `boot`...) là của hệ điều hành Ubuntu. Phần của **Megvii Shuttle** tập trung ở các đường dẫn sau:

| Đường dẫn | Vai trò | Nội dung đáng chú ý |
| :--- | :--- | :--- |
| `/data/mgks/somp/` | **Trung tâm triển khai & cấu hình Hetu/SOMP** | Chứa `deploy/`, `conf/`, `scripts/`, `pkgs/`, `images/`, `mysql/`, `storage/` |
| `/data/mgks/somp/deploy/517966328112521216/unpack/srg/hetu/` | **Cấu hình lõi của cụm Hetu** | `hetu.yaml` (định nghĩa toàn bộ container), `configs/` (API, router, TES, Hub-Connecter, Auth), `sql/` (schema DB) |
| `/data/mgks/somp/scripts/` | **Script vận hành hệ thống** | `start.sh`, `uninstall.sh`, `backup-single.sh`, `restore.sh`, `change-ip-single.sh`, `change-ip-hotstandby.sh` |
| `/data/share/` | **Thư mục dùng chung & JS Plugin** | `jsplugin/tes/case`, `jsplugin/hub-connecter/case`, `tes/` *(hiện đang trống, dùng khi viết plugin mở rộng)* |
| `/data/lbg/file-broker/data` | **Kho lưu trữ file của `file-broker`** | Bản đồ kho, tài nguyên upload từ giao diện web |
| `/opt/mgks/devops/` | **Hạ tầng MGKS DevOps & Tài liệu** | Docker Registry nội bộ (`:5000`), Prometheus, Grafana, Alertmanager, Etcd, và tài liệu tại `/opt/mgks/devops/docs/manual/` |
| `/var/log/megvii/devops/instances/` | **Log ứng dụng nghiệp vụ** | `megvii.biz.hetu.tes/info.log`, `megvii.biz.hetu.hub-connecter/info.log` |
| `/var/log/supervisor/supervisord.log` | **Log giám sát tiến trình** | Theo dõi vòng đời start/stop/restart của toàn bộ service |
| `/home/security/` | **Bộ cài đặt gốc & log cài đặt** | File installer `.run` (2.4 GB), `install.sh.txt`, `uninstall.sh.txt`, `somp-install.log` |
| `/home/rd-udcn-serverai/hetu/` *(trên host `10.14.80.131`)* | **Ổ đĩa máy ảo** | `hetu.qcow2` (ảnh đĩa máy ảo) và `mon.sock` (QEMU monitor socket) |

---

## 3. Phân Tích Các Microservice Bên Trong

Toàn bộ dịch vụ được quản lý bởi `supervisor` và chạy dưới dạng container Docker (image kéo từ registry nội bộ `ampregistry:5000`).

### 3.1. Nhóm Nghiệp Vụ Hetu / Shuttle (`mgks.biz.hetu.*`)

| Container / Service | Ngôn ngữ / Công nghệ | Cổng (VM) | Chức năng chính |
| :--- | :--- | :--- | :--- |
| `mgks.biz.hetu.tes` | Go (`slg-service/tes`) | HTTP `10128`, gRPC `10134` | **Task Execution System (Bộ não):** Quản lý bản đồ kho, lập lịch tác vụ (task/step), dẫn đường (navigation), tránh va chạm/deadlock, phân tích hiệu suất và mô phỏng. |
| `mgks.biz.hetu.hub-connecter` | Go (`slg-service/hub-connecter`) | HTTP `10163`, Listen `8101`, AGV `40002`, `19999`, `32000-32010` | **Cổng kết nối phần cứng:** Giao tiếp trực tiếp với xe **Pallet Shuttle**, thang máy (Megvii/Surui Elevator), băng tải pallet (Pallet Line), RFID, PLC (Siemens S7, Modbus). |
| `mgks.biz.hetu.plugin` | Go (`slg-service/plugin`) | HTTP `10829` | Thực thi các **JS plugin** tùy biến nghiệp vụ cho `tes` và `hub-connecter` (mount từ `/data/share/jsplugin/`). |
| `mgks.biz.hetu.router` | OpenResty / Nginx + Lua | `80`, `443`, `8880`, gRPC `50051` | **API Gateway:** Tự động đọc `/var/run/docker.sock` để phát hiện container đang chạy và định tuyến `/<SERVICE_NAME>/` tương ứng. Truy cập `/` mặc định chuyển hướng sang `/pc/login` (hoặc `/pda/login` trên Android). |
| `mgks.biz.hetu.auth` | Java (Spring Boot) | HTTP `16061` | Xác thực, phân quyền người dùng, WebSocket chuyển tiếp thông báo (`/forward/message`). |
| `mgks.biz.hetu.file-broker` | HTTP File Service | `81` | Upload/download bản đồ, file cấu hình, lưu tại `/data/lbg/file-broker/data`. |
| `mgks.biz.hetu.pc` | Web Frontend (Nginx) | Qua Router (`/pc/`) | Cổng Web chính cho vận hành trên máy tính (`appCode: unity`). |
| `mgks.biz.hetu.web-eoms` | Web Frontend (Nginx) | `16054` (và `/web-eoms/`) | Giao diện quản trị vận hành thiết bị (EOMS), kết nối MQTT WebSocket `ws://devops-manager:28083`. |
| `mgks.biz.hetu.web-tesplay` | Web Frontend (Nginx) | `16207` (và `/web-tesplay/`) | Giao diện mô phỏng & phát lại quỹ đạo hoạt động của xe shuttle (`tracePlay`). |
| `mgks.biz.hetu.telegraf` | Telegraf | — | Thu thập dữ liệu vận hành từ `/data/share/tes` đẩy vào InfluxDB. |

### 3.2. Nhóm Hạ Tầng Dữ Liệu & Messaging (`mgks.infra.*`)

| Service | Cổng | Vai trò trong hệ thống |
| :--- | :--- | :--- |
| **MySQL 8.0** (`devops-hotstandby-infra.storage.mysql`) | `3306` | Lưu trữ chính cho `tes` (user `tes_rw`), `hub_connecter` (user `hub_rw`), `auth`. |
| **Redis 7.2** (`storage.redis`) | `6379` | Cache trạng thái thiết bị online (`connecter-online`), heartbeat, lock điều phối. |
| **EMQX 5.1.1** (`storage.emqx`) | `1883`, `1884`, `18083` (Dashboard), `28083` (WS) | **MQTT Broker** truyền nhận lệnh điều khiển và báo cáo trạng thái thời gian thực giữa TES, Hub-Connecter, Web UI và thiết bị (`megvii/device/*`, `megvii/plc/*`, `megvii/monitor/*`). |
| **NSQ** (`nsqd`, `nsqlookupd`, `nsqadmin`) | `4150-4171` | Hàng đợi tin nhắn (Message Queue) nội bộ bất đồng bộ. |
| **Elasticsearch 7.16.2** | `9200`, `9300` | Lưu log trực quan hóa của TES (`tesLog: elastic`). |
| **InfluxDB 1.8.10** | `8086` | Lưu dữ liệu chuỗi thời gian cho tính năng phát lại quỹ đạo (`tracePlay: influx`). |

### 3.3. Nhóm Quản Trị & Giám Sát (`devops-*` & `somp.server`)
- **`somp.server` (`:18880`):** Giao diện quản lý cài đặt, nâng cấp, cấu hình gói Hetu.
- **`devops-sentinel-license` (`:1947`) & DevOps License API (`:5481`):** Kiểm tra bản quyền (Sentinel HASP).
- **`devops-prometheus`, `devops-grafana`, `devops-alertmanager`, `devops-etcd`, `devops-coredns`, `devops-registry` (`:5000`).**

---

## 4. Luồng Điều Khiển Shuttle & Tích Hợp Thiết Bị

```mermaid
sequenceDiagram
    participant UI as Web UI / WMS bên ngoài
    participant RTR as Hetu Router (:80)
    participant TES as TES - Lõi điều phối (:10128)
    participant HUB as Hub-Connecter (:10163)
    participant DEV as Xe Shuttle / Thang máy / Băng tải / PLC

    UI->>RTR: Gửi yêu cầu tác vụ / điều khiển (HTTP/WS)
    RTR->>TES: Định tuyến /tes/...
    TES->>TES: Lập lịch task/step, tính đường đi (t_navi), tránh deadlock
    TES->>HUB: HTTP POST (/publish/control, /publish/manage, /device/forwardDeviceSignals)
    HUB->>DEV: Chuyển đổi giao thức (TCP :40002 / MQTT :1883 / Siemens S7 / Modbus)
    DEV-->>HUB: Báo cáo trạng thái, vị trí, cảm biến, lỗi
    HUB-->>TES: Callback HTTP (/tes/apiv2/robot/controlResponseNotify, dataResponseNotify, manageResponseNotify)
    TES-->>UI: Đẩy trạng thái real-time qua MQTT (EMQX :28083) & lưu InfluxDB/MySQL
```

### Các loại thiết bị `hub-connecter` đã được nạp sẵn cấu hình driver
Trong `hetu.yaml`, `hub-connecter` mount sẵn cấu hình cho nhiều loại phần cứng kho vận:
- **Xe Shuttle:** `palletShuttle.yaml` (xe pallet shuttle 4 chiều / 2 chiều)
- **Thang máy nâng pallet:** `megvii-elevator.yaml` (Modbus `slaveID: 1`), `surui-elevator.yaml`
- **Băng tải pallet:** `megvii-pallet-line.yaml`, `surui-palletline.yaml`
- **Thiết bị khác:** `hye-rfid.yaml` (đọc RFID), `kubo.yaml`, `mitsu.yaml`, `mujin.yaml`, `surui-fold.yaml`, `standard.yaml`
- **PLC Siemens S7:** cấu hình sẵn `rack: 0, slot: 1, timeout: 500ms`.

---

## 5. Cấu Trúc Cơ Sở Dữ Liệu Cốt Lõi (MySQL)

Dựa trên các file SQL trong `srg/hetu/sql/`:
- **Nhóm Bản đồ kho (`tes`):** `warehouse`, `map_region_info`, `map_sub_map`, `map_node`, `map_node_alias`, `map_edge`, `map_station`, `map_zone`, `map_link`, `map_work_point`, `map_qr_info`, `map_landmark`, `segment`.
- **Nhóm Điều phối & Dẫn đường (`tes`):** `task_dependency`, `step`, `step_dependency`, `impl_job`, `t_navi`, `t_navi_loop`, `t_navi_avoid`, `t_navi_lock`, `t_station_flow`, `safe_area_info`.
- **Nhóm Thiết bị & Mô phỏng (`tes` & `hub_connecter`):** `device`, `plc_info`, `device_error`, `device_log`, `simulation_info`, `simulation_flow`, `analyse_task`, `analyse_robot`, `statistics`.
- **Nhóm Xác thực (`auth`):** `auth-init.sql` quản lý tài khoản, vai trò, quyền truy cập.

---

## 6. Bản Đồ Cổng Mạng & Cách Truy Cập Từ Máy Windows

Trên máy chủ thật `10.14.80.131`, QEMU đang mở các cổng sau **chỉ nghe trên `127.0.0.1` của `10.14.80.131`**:

| Cổng trên `10.14.80.131` (`127.0.0.1`) | Chuyển tiếp tới VM (`10.0.2.15`) | Dịch vụ tương ứng |
| :--- | :--- | :--- |
| `12222` | `22` | SSH vào máy ảo (`security`) |
| `18880` | `18880` | **SOMP Web UI** (quản lý triển khai) |
| `28080` | `80` | **Hetu Router HTTP** (`/pc/login`, `/web-eoms/`, `/web-tesplay/`, `/tes/`) |
| `28443` | `443` | **Hetu Router HTTPS** |
| `15432` | `5432` | PostgreSQL (dự phòng) |
| `21947` | `1947` | **Sentinel HASP License Admin Control Center** |
| `5907` | VNC `:7` | Màn hình console VNC của máy ảo |

> [!TIP]
> Để mở các giao diện web (như SOMP `:18880` hoặc Hetu `:28080`) từ trình duyệt trên máy Windows của bạn, bạn chỉ cần tạo **SSH Local Port Forwarding** (Tunneling trong MobaXterm) qua `rd-udcn-serverai@10.14.80.131`, ví dụ forward `localhost:28080` → `127.0.0.1:28080` (và `18880` → `18880`).

---

## 7. Hiện Trạng Vận Hành & Cảnh Báo Quan Trọng

> [!WARNING]
> Trong quá trình kiểm tra chỉ đọc, phát hiện **2 dịch vụ lõi chưa chạy ổn định**:
>
> 1. **`mgks.biz.hetu.tes` đang bị crash-loop do lỗi License:**
>    - Khi khởi động, `tes` gọi `GET http://10.0.2.15:5481/api/v1/license` và nhận về **HTTP 500** (`AuthFailed, err=http request status no equal 200, is: 500`), khiến tiến trình panic và khởi động lại liên tục.
>    - Hậu quả phụ: file log `/var/log/megvii/devops/instances/megvii.biz.hetu.tes/info.log` đã phình lên **~390 MB**.
>    - Nguyên nhân khả dĩ: chưa cắm USB Sentinel dongle / chưa nạp file license hợp lệ cho máy ảo, hoặc **lệch thời gian hệ thống** (đồng hồ máy ảo đang là `2026-12-12`).
> 2. **`mgks.biz.hetu.auth` đang tự thoát và khởi động lại mỗi ~7 giây:**
>    - Trong `/var/log/supervisor/supervisord.log`, `mgks.biz.hetu.auth` liên tục `spawned` → `RUNNING` → `exited (exit status 0)` theo chu kỳ 7–8 giây.
>
> Trong khi đó, `hub-connecter`, `router`, `web-eoms`, `web-tesplay`, `MySQL`, `Redis`, `EMQX`, `NSQ`, `Elasticsearch`, `InfluxDB` và `somp.server` đều đang **RUNNING ổn định**.

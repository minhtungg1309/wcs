"""
Shuttle MQTT Simulator — khớp 100% ENUM_DATA_COMUNICATION.xlsx
==============================================================
Giả lập đúng protocol thực tế của shuttle.

Yêu cầu:
    pip install paho-mqtt flask flask-socketio

Chạy:
    python shuttle_simulator.py
  python shuttle_simulator.py --broker 192.168.1.100 --code SHUTTLE-002

========== TOPICS (từ tài liệu) ==========

[SHUTTLE → SERVER] chu kỳ 300ms:
    shuttle/information/{code}      → toàn bộ thông tin trạng thái

[SERVER → SHUTTLE]:
    shuttle/handle/{code}           → giao nhiệm vụ (steps)
    shuttle/sendMission/{code}      → giao nhiệm vụ có id
    shuttle/run/{code}              → bật/tắt chạy

[SHUTTLE → SERVER]:
    shuttle/completeMission/{code}  → phản hồi hoàn thành 1 bước
    shuttle/report/{code}           → echo lại gói vừa nhận (ACK)
    shuttle/missionStatus/receiver/{code} → trạng thái lệnh hiện tại

========== ENUM VALUES ==========

shuttleStatus:
    0=Đang ở manual, 1=ERROR, 2=Đang lấy hàng, 3=Đang bỏ hàng,
    4=Nâng bánh, 5=Hạ bánh, 6=Đi chậm, 7=Chạy bình thường, 8=Chờ lệnh

packageStatus:  0=Không mang hàng, 1=Có mang hàng, 2=Lệch hàng
shuttleMode:    0=Tự động, 1=Thủ công
palletLiftingStatus: 0=Hạ, 1=Nâng
chargeDischargeStatus: 1=Charging, 2=Discharging

errorCode: "00"=OK, E01=Mất kết nối động cơ, E10=Mất QR,
           E11=Đi quá giới hạn, E21=Quá tải, E22=Quá thời gian nâng hạ,
           W01=Cảnh báo EMG, W30=Cảnh báo pin yếu ...

Hướng di chuyển: 1=Tiến, 2=Phải, 3=Lùi, 4=Trái
Tác vụ: 10=Không làm gì, 11=Lấy hàng, 12=Bỏ hàng,
        13=Giảm tốc cấp 1, 14=Giảm tốc cấp 2,
        15=Dừng tại node cuối, 16=Đi nhanh 1/2, 90=Sạc pin
"""

import json
import re
import random
import time
import argparse
import threading
import signal
import sys
import logging
import os
from datetime import datetime
from copy import deepcopy

try:
    from flask import Flask, render_template_string, request, jsonify
    from flask_socketio import SocketIO, emit
    WEB_AVAILABLE = True
except ImportError:
    WEB_AVAILABLE = False

try:
    import paho.mqtt.client as mqtt
    # paho-mqtt 2.x yêu cầu CallbackAPIVersion
    try:
        from paho.mqtt.client import CallbackAPIVersion
        _PAHO_V2 = True
    except ImportError:
        _PAHO_V2 = False
except ImportError:
    print("[LỖI] pip install paho-mqtt flask flask-socketio")
    sys.exit(1)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("shuttle")

# ─── Enum constants (từ tài liệu) ────────────────────────────────────────────

SHUTTLE_STATUS = {
    0: "Đang ở manual",
    1: "ERROR",
    2: "Đang lấy hàng",
    3: "Đang bỏ hàng",
    4: "Nâng bánh",
    5: "Hạ bánh",
    6: "Đi chậm",
    7: "Chạy bình thường",
    8: "Chờ lệnh",
}

PACKAGE_STATUS = {0: "Không mang hàng", 1: "Có mang hàng", 2: "Lệch hàng"}
SHUTTLE_MODE   = {0: "Tự động", 1: "Thủ công"}

ERROR_CODES = {
    "0": "OK",
    "E01": "Mất kết nối động cơ",
    "E10": "Mất kết nối đầu đọc QR",
    "E11": "Đi quá giới hạn mã cho phép",
    "E12": "Mất mã ray xuất/nhập pallet",
    "E13": "Mất mã ray trung chuyển",
    "E21": "Quá tải",
    "E22": "Quá thời gian nâng hạ thủy lực",
    "W01": "Cảnh báo nhấn EMG",
    "W10": "Cảnh báo vật cản ray trung chuyển",
    "W11": "Cảnh báo vật cản ray nhập",
    "W12": "Cảnh báo có pallet hàng trên ray nhập",
    "W20": "Cảnh báo lệch pallet",
    "W30": "Cảnh báo pin yếu",
}

DIRECTION = {1: "Tiến", 2: "Phải", 3: "Lùi", 4: "Trái"}

TASK_CODE = {
    10: "Không làm gì",
    11: "Lấy hàng",
    12: "Bỏ hàng",
    13: "Giảm tốc cấp 1",
    14: "Giảm tốc cấp 2",
    15: "Dừng tại node cuối",
    16: "Đi nhanh 1/2",
    90: "Sạc pin",
}

# QR code format: {floor}X{col:04d}Y{row:04d}
def qr(x, y, f=""): return f"{f}X{x:04d}Y{y:04d}"


# Vị trí mặc định ban đầu cho từng shuttle
# format: code -> (floor, x, y)
DEFAULT_SHUTTLE_POSITIONS = {
  "SHUTTLE-001": (1, 29, 22),
  "SHUTTLE-002": (1, 29, 4),
  "SHUTTLE-003": (2, 29, 22),
  "SHUTTLE-004": (2, 29, 4),
  "SHUTTLE-005": (1, 17, 22),
  "SHUTTLE-006": (1, 17, 4),
  "SHUTTLE-007": (2, 17, 22),
  "SHUTTLE-008": (2, 17, 4),
  "SHUTTLE-009": (1, 5, 22),
  "SHUTTLE-010": (1, 5, 4),
  "SHUTTLE-011": (2, 5, 22),
  "SHUTTLE-012": (2, 5, 4),
  "SHUTTLE-013": (1, 33, 1),
  "SHUTTLE-014": (1, 21, 1),
  "SHUTTLE-015": (1, 9, 1),
  "SHUTTLE-016": (1, 33, 25),
  "SHUTTLE-017": (1, 21, 25),
  "SHUTTLE-018": (1, 9, 25),
}


def default_codes_range(start: int = 1, end: int = 18):
  return [f"SHUTTLE-{i:03d}" for i in range(start, end + 1)]


ZONE_ID_TO_LABEL = {
  "0411e2a9-66d0-4430-8736-48dfaac1310b": "Khu vực lifter",
  "8caa4e32-3da3-4780-abbe-0b2e38eb1bea": "Khu vực chứa hàng",
  "93f1318e-01f3-4ac4-89f7-613651bd3c0c": "Khu vực đường đi",
  "9dcc6c92-8731-455a-ba35-00699aed6687": "Khu vực nhập hàng",
  "b66054cd-79bb-47df-9436-99d2f1d59cb3": "Khu vực xuất hàng",
  "be9ef210-9e13-4506-96e8-57b7466a93b9": "Khu vực chờ",
  "ebbb6621-17b7-492d-a560-f3d8721f3dd1": "Khu vực sạc",
  "ec4b68ac-3d2e-4c0d-b9ba-1ca8c199f89d": "Khu vực đỗ",
}


def load_warehouse_nodes_from_sql(sql_path: str):
  """Parse node coordinates từ dump SQL và trả về list cho Web UI map."""
  if not os.path.exists(sql_path):
    log.warning(f"Không tìm thấy file node SQL: {sql_path}")
    return []

  # tower_floor_id -> floor_number (Theo yêu cầu người dùng)
  TARGET_TOWER_FLOOR_IDS = {
    '26c0974a-c133-4934-bd1a-11041da6cd37': 1,
    '35102631-b301-4adb-83c6-a87c40c2ff0f': 1,
    '4e9242a4-826f-4933-93cf-dfecb4d6c7cd': 1,
    'a9643516-595e-4c87-b942-1a6cd3b6e09a': 1,
    'bbf81553-05f8-41b5-9a30-5a23a2408d4e': 1,
    '6cf398d0-7d75-4b94-a4c8-6ed6cd69c0ba': 2,
    '987ec6cc-5207-4d2c-9e64-036517f00ddb': 2,
    '5a867537-e1f8-4b62-9d7e-c44c33d48c54': 2
  }

  nodes = []
  seen = set()
  zone_to_type = {}

  def extract_vals(line):
    match = re.search(r"VALUES \((.*)\);", line)
    if not match: return []
    content = match.group(1)
    tokens = []
    current = []
    in_quote = False
    for char in content:
      if char == "'": in_quote = not in_quote
      elif char == "," and not in_quote:
        tokens.append("".join(current).strip().strip("'"))
        current = []
        continue
      current.append(char)
    tokens.append("".join(current).strip().strip("'"))
    return tokens

  # Thử tìm file warehouse.sql trong cùng thư mục để lấy thông tin nhãn Zone
  wh_sql_path = sql_path.replace("node.sql", "warehouse.sql")
  if os.path.exists(wh_sql_path):
    with open(wh_sql_path, "r", encoding="utf-8") as f:
      for line in f:
        if "INSERT INTO public.zone VALUES" in line:
          vals = extract_vals(line)
          if len(vals) >= 9:
            z_id, tf_id, zt_id = vals[0], vals[3], vals[8]
            if tf_id in TARGET_TOWER_FLOOR_IDS:
              zone_to_type[z_id] = zt_id

  with open(sql_path, "r", encoding="utf-8") as f:
    for line in f:
      if "INSERT INTO public.node VALUES" in line:
        vals = extract_vals(line)
        if len(vals) >= 12:
          tf_id, z_id = vals[3], vals[4]
          if tf_id in TARGET_TOWER_FLOOR_IDS:
            try:
              x, y = int(vals[8]), int(vals[9])
              z = TARGET_TOWER_FLOOR_IDS[tf_id]
              is_storage = vals[11].lower() == 'true'
              
              key = (x, y, z)
              if key in seen: continue
              seen.add(key)
              
              zt_id = zone_to_type.get(z_id)
              zone_label = ZONE_ID_TO_LABEL.get(zt_id)
              if not zone_label:
                zone_label = "Khu vực chứa hàng" if is_storage else "Khu vực đường đi"
              
              nodes.append({"x": x, "y": y, "z": z, "zone": zone_label})
            except (ValueError, IndexError):
              continue

  log.info(f"Đã nạp {len(nodes)} node từ SQL: {sql_path} (Filtered by Tower Floors)")
  return nodes


def normalize_code(value: str) -> str:
  """Normalize robot code to SHUTTLE-XXX (accepts 001, SHUTTLE-001, shuttle-001...)."""
  if value is None:
    return "SHUTTLE-001"
  raw = str(value).strip().upper()
  m = re.search(r"(\d{1,3})$", raw)
  if m:
    return f"SHUTTLE-{int(m.group(1)):03d}"
  return raw if raw.startswith("SHUTTLE-") else f"SHUTTLE-{raw}"


# ─── Shuttle State ────────────────────────────────────────────────────────────

class ShuttleState:
    def __init__(self, code: str, ip: str):
        self.code               = code
        self.ip                 = ip
        self.shuttleMode        = 0          # 0=auto
        self.currentStep        = 0
        self.chargeCycle        = 5
        self.voltage            = 53.2
        self.current            = -0.5       # (+) sạc, (-) xả
        self.batteryCapacity    = 49.8
        self.batteryPercentage  = 99.0
        self.chargeDischargeStatus = 2       # 2=discharging
        self.shuttleStatus      = 8          # 8=chờ lệnh
        self.power              = 0.0
        self.errorCode          = "00"
        self.speed              = 0
        self.commandComplete    = 1          # 1=hoàn thành
        init_floor, init_x, init_y = DEFAULT_SHUTTLE_POSITIONS.get(code, (1, 0, 0))
        self.floor              = init_floor
        self.qrX                = init_x
        self.qrY                = init_y
        self.packageStatus      = 0          # 0=không hàng
        self.palletLiftingStatus= 0          # 0=hạ
        self.missionCompleted   = 0
        self.temperature        = 39.0
        self.pressure           = 0.3053

        # Trạng thái mượt mà (Smooth movement)
        self.posX               = float(self.qrX)
        self.posY               = float(self.qrY)
        self._start_x           = float(self.qrX)
        self._start_y           = float(self.qrY)
        self._end_x             = float(self.qrX)
        self._end_y             = float(self.qrY)

        # ⚡ TỐC ĐỘ GIẢ LẬP (Mức 1.5 là ổn định nhất để không bị lag UI)
        self.SPEED_FACTOR       = 1.5 
        self._step_duration     = int(8 / self.SPEED_FACTOR)

        # Mission queue
        self._mission_id        = None
        self._handled_missions  = set() # Lưu các ID đã hoàn thành để tránh lặp
        self._mission_steps     = []
        self._step_idx          = 0
        self._step_ticks        = 0
        self._running           = False      # shuttle/run (mặc định False, cần run status=1 để chạy)
        self._run_received      = False      # Đã nhận lệnh chạy (run status=1) hay chưa
        self.is_returning_home  = False      # Flag: sạc xong đang về home
        self._mission_queue     = []         # Hàng đợi nhiệm vụ khi đang bận/sạc
        self._last_completed_id = None       # Lưu ID nhiệm vụ vừa xong để loop gửi MQTT

    @property
    def qrCode(self): return qr(self.qrX, self.qrY, self.floor)

    def build_information(self) -> dict:
        """Payload cho shuttle/information/{code} — 300ms/lần"""
        return {
            "no":                    self.code,
            "ip":                    self.ip,
            "shuttleMode":           self.shuttleMode,
            "currentStep":           self.currentStep,
            "chargeCycle":           self.chargeCycle,
            "voltage":               round(self.voltage, 2),
            "current":               round(self.current, 2),
            "batteryCapacity":       round(self.batteryCapacity, 2),
            "batteryPercentage":     round(self.batteryPercentage, 1),
            "chargeDischargeStatus": self.chargeDischargeStatus,
            "shuttleStatus":         self.shuttleStatus,
            "power":                 round(self.power, 2),
            "errorCode":             self.errorCode,
            "speed":                 round(self.speed, 2),
            "commandComplete":       self.commandComplete,
            "qrCode":                self.qrCode,
            "packageStatus":         self.packageStatus,
            "palletLiftingStatus":   self.palletLiftingStatus,
            "missionCompleted":      self.missionCompleted,
            "temperature":           round(self.temperature, 1),
            "pressure":              round(self.pressure, 4)
        }

    def build_completeMission(self) -> dict:
        """Payload cho shuttle/completeMission/{code}"""
        qr_code = getattr(self, "_last_mission_qrCode", None) or self.qrCode
        return {
            "id":     self._last_completed_id or self._mission_id or 0,
            "status": 1,
            "qrCode": qr_code,
        }

    def build_missionStatusReceiver(self) -> dict:
        """Payload cho shuttle/missionStatus/receiver/{code}"""
        status = 0
        if self._mission_id is not None:
            status = 1 if self._mission_steps else 2
        return {
            "id":     self._mission_id or 0,
            "status": status,
        }

    def _start_mission(self, payload: dict):
        """Khởi động một nhiệm vụ mới từ payload MQTT."""
        m_id = payload.get("id", None)
        
        # [FIX LAG] CHỐNG RESET NHIỆM VỤ: Nếu ID trùng, tuyệt đối không khởi động lại
        is_repetitive = m_id and (self._mission_id == m_id or m_id in self._handled_missions)
        if is_repetitive:
            return

        total = payload.get("totalStep", 0)
        self._mission_id = m_id
        self._mission_steps = [payload.get(f"step{i+1}", "") for i in range(total)]
        
        # Lưu QR Code của bước cuối cùng để phục vụ báo cáo hoàn thành chính xác
        self._last_mission_qrCode = None
        if self._mission_steps:
            try:
                last_step = self._mission_steps[-1]
                if last_step and ">" in last_step:
                    qr_part, _ = last_step.split(">")
                    self._last_mission_qrCode = qr_part.strip()
            except Exception:
                pass
                
        self._step_idx   = 0
        self._step_ticks = 0
        self._step_duration = max(2, int(random.randint(4, 8) / self.SPEED_FACTOR))
        
        log.info(f"🚀 [MISSION] Bắt đầu nhiệm vụ {self._mission_id}: {total} bước.")

        # [FIX LAG] KHỬ RUNG KHI KHỞI ĐỘNG:
        # Ép posX/posY về đúng tâm Node nguyên để vạch xuất phát cực chuẩn
        self.posX = float(self.qrX)
        self.posY = float(self.qrY)
        self._start_x = self.posX
        self._start_y = self.posY
        
        self.shuttleStatus   = 7  
        self.commandComplete = 0
        self.errorCode       = "00"

        # Tự động đồng bộ Tầng (Floor) dựa trên bước đầu tiên của nhiệm vụ
        if self._mission_steps:
            try:
                qr_part, _ = self._mission_steps[0].split(">")
                m = re.match(r"(\d*)X(\d+)Y(\d+)", qr_part)
                if m and m.group(1):
                    new_floor = int(m.group(1))
                    if self.floor != new_floor:
                        log.info(f"🏢 {self.code} Đã nhận diện chuyển tầng: {self.floor} -> {new_floor}")
                        self.floor = new_floor
            except: pass

        # [NEW] XỬ LÝ NHẨY BƯỚC THÔNG MINH: 
        # Nếu bước 1 trùng với vị trí hiện tại, bỏ qua luôn để tránh giật/lag đứng im.
        if self._mission_steps:
            try:
                first_step = self._mission_steps[0]
                qr_part, _ = first_step.split(">")
                m = re.match(r"(\d*)X(\d+)Y(\d+)", qr_part)
                if m:
                    tx, ty = int(m.group(2)), int(m.group(3))
                    # Nếu robot đã ở node này (qrX, qrY khớp), ta nhảy sang bước kế tiếp ngay
                    if tx == self.qrX and ty == self.qrY:
                        log.info(f"⏩ {self.code} Bỏ qua Step 1 vì đã ở tại Node {tx}-{ty}")
                        log.info(f"shuttle/handle/{self.code}: {json.dumps(payload)}")
                        self._step_idx = 1 # Bắt đầu từ Step 2
                        self.currentStep = 1
            except: pass

        # Nếu sau khi bỏ qua mà hết bước -> Hoàn thành luôn
        if self._step_idx >= len(self._mission_steps):
            self._last_completed_id = m_id
            self.shuttleStatus = 8
            self.commandComplete = 1
            log.info(f"✅ {self.code} Hoàn thành nhiệm vụ ngay lập tức.")
            return

        # Cập nhật mục tiêu cho bước thực sự sẽ chạy
        self._step_ticks = 0
        try:
            qr_part, _ = self._mission_steps[self._step_idx].split(">")
            m = re.match(r"(\d*)X(\d+)Y(\d+)", qr_part)
            if m:
                self._end_x = float(m.group(2))
                self._end_y = float(m.group(3))
        except: pass

    def receive_handle(self, payload: dict):
        """Nhận lệnh shuttle/handle hoặc shuttle/sendMission."""
        m_id = payload.get("id", 0)
        if not getattr(self, "_run_received", False):
            log.warning(f"⚠️ {self.code} nhận lệnh handle nhưng CHƯA nhận lệnh chạy (shuttle/run status=1)... Bỏ qua!")
            if hasattr(self, "mqtt_client") and self.mqtt_client:
                self.mqtt_client.publish(
                    f"shuttle/completeMission/{self.code}",
                    {"id": m_id, "status": 0, "qrCode": self.qrCode}
                )
            return

        total = payload.get("totalStep", 0)
        
        # ACK ngay lập tức bằng Topic Report (Simulator logic)
        # (mqtt_client.publish được gọi ở lớp ShuttleMQTT)

        # Kiểm tra lệnh sạc
        is_charge_cmd = False
        for i in range(total):
            if ":90" in payload.get(f"step{i+1}", ""):
                is_charge_cmd = True
                break
        
        # Nếu đang sạc hoặc đang bận AUTO mission thì đưa vào hàng đợi
        is_auto = str(self._mission_id).startswith("AUTO-")
        if (self.chargeDischargeStatus == 1 or is_auto) and not is_charge_cmd:
            if not any(q.get("id") == m_id for q in self._mission_queue):
                self._mission_queue.append(payload)
                log.info(f"📥 [QUEUE] Đã đưa nhiệm vụ {m_id} vào hàng đợi. Tổng: {len(self._mission_queue)}")
            return

        self._start_mission(payload)

    def receive_run(self, payload: dict):
      # shuttle/run/{code}
      # status=0: Dừng khẩn, xóa toàn bộ mission hiện tại + hàng đợi, khóa không nhận mission
      # status=1: Kích hoạt chạy (RUN/START), cho phép nhận mission, bắt đầu/tiếp tục chạy
      # status=2: Tiếp tục chạy mission (RESUME)
      raw_status = payload.get("status", 2)
      try:
        status = int(raw_status)
      except (TypeError, ValueError):
        status = 2 if bool(raw_status) else 0

      if status == 0:
        log.warning(f"🛑 {self.code} nhận STOP khẩn (status=0): dọn dẹp mission, khóa không nhận lệnh di chuyển")
        self._run_received = False
        
        # 1. Dọn dẹp trạng thái hiện tại
        self._mission_id = None
        self._mission_steps = []
        self._step_idx = 0
        self._step_ticks = 0
        self.currentStep = 0
        self._mission_queue.clear()
        self._last_completed_id = None
        self.is_returning_home = False

        # 2. Lấy vị trí mặc định từ cấu hình
        init_floor, init_x, init_y = DEFAULT_SHUTTLE_POSITIONS.get(self.code, (self.floor, self.qrX, self.qrY))
        
        # 3. Thiết lập lộ trình quay về nhà (Home)
        self._mission_steps = self._generate_path_steps(init_x, init_y, task=15)
        self._step_idx = 0
        self._step_ticks = 0
        self._start_x = float(self.qrX)
        self._start_y = float(self.qrY)
        self._mission_id = f"EMG-HOME-{int(time.time())}"
        
        # 4. Kích hoạt chạy để thực hiện việc quay về
        self._running = True 
        self.shuttleStatus = 7 # Trạng thái chạy bình thường
        self.commandComplete = 0
        self.speed = 1.0 * self.SPEED_FACTOR
        return

      if status == 1:
        self._run_received = True
        self._running = True
        if self._mission_steps and self._step_idx < len(self._mission_steps):
          self.shuttleStatus = 7
          self.commandComplete = 0
        else:
          self.shuttleStatus = 8
          self.speed = 0
        log.info(f"▶️ {self.code} nhận RUN (status=1): kích hoạt trạng thái chạy, cho phép nhận mission")
        return

      if status == 2:
        self._running = True
        if self._mission_steps and self._step_idx < len(self._mission_steps):
          self.shuttleStatus = 7
          self.commandComplete = 0
        else:
          self.shuttleStatus = 8
          self.speed = 0
        log.info(f"▶️ {self.code} nhận RESUME (status=2): chạy tiếp mission")
        return

      log.warning(f"⚠️ {self.code} nhận status run không hợp lệ: {raw_status}")

    def _generate_path_steps(self, tx, ty, task=10):
        """Tạo danh sách các bước di chuyển từ vị trí hiện tại đến (tx, ty) theo hình chữ L."""
        steps = []
        curr_x, curr_y = self.qrX, self.qrY
        
        # Di chuyển theo trục Y trước (dọc hành lang)
        while curr_y != ty:
            curr_y += 1 if curr_y < ty else -1
            steps.append(f"{qr(curr_x, curr_y, self.floor)}>1:{task}")
            
        # Di chuyển theo trục X sau (vào ô)
        while curr_x != tx:
            curr_x += 1 if curr_x < tx else -1
            steps.append(f"{qr(curr_x, curr_y, self.floor)}>2:{task}")
            
        # Bước cuối cùng có thể kèm task đặc biệt (vd: 90=sạc)
        if steps:
            last_step = steps[-1].split(">")[0]
            steps[-1] = f"{last_step}>1:{task}"
        else:
            # Nếu đã ở đó rồi thì chỉ gửi 1 step tại chỗ với task
            steps.append(f"{qr(curr_x, curr_y, self.floor)}>1:{task}")
            
        return steps

    def _start_auto_charge(self):
        """Bắt đầu nhiệm vụ tự động đi sạc."""
        tx, ty = (10, 6) if self.code == "SHUTTLE-001" else (2, 6)
        if self.qrX == tx and self.qrY == ty:
            self.chargeDischargeStatus = 1
            self.shuttleStatus = 8
            return

        log.info(f"🔋 {self.code} Bắt đầu lộ trình tự động đi sạc tới ({tx}, {ty})...")
        self._mission_steps = self._generate_path_steps(tx, ty, task=90)
        self._step_idx = 0
        self._step_ticks = 0
        self.shuttleStatus = 7
        self._mission_id = f"AUTO-CHARGE-{int(time.time())}"

    def _start_return_home(self):
        """Bắt đầu nhiệm vụ tự động quay về Home sau khi sạc xong."""
        hx, hy = (9, 9) if self.code == "SHUTTLE-001" else (3, 9)
        log.info(f"🏠 {self.code} Sạc đầy, đang quay về vị trí HOME ({hx}, {hy})...")
        self._mission_steps = self._generate_path_steps(hx, hy, task=15)
        self._step_idx = 0
        self._step_ticks = 0
        self.shuttleStatus = 7
        self.is_returning_home = False # Reset flag vì đã có mission steps lo liệu
        self._mission_id = f"AUTO-HOME-{int(time.time())}"

    def tick(self):
        """Cập nhật state 1 chu kỳ (gọi mỗi 300ms)"""
        if not self._running: return

        # THỰC HIỆN MISSION (ƯU TIÊN CAO NHẤT)
        if self._mission_steps and self._step_idx < len(self._mission_steps):
            self._step_ticks += 1
            step = self._mission_steps[self._step_idx]
            
            # Chỉ parse tọa độ đích 1 lần khi bắt đầu bước mới
            if self._step_ticks == 1:
                try:
                    qr_part, _ = step.split(">")
                    m = re.match(r"(\d*)X(\d+)Y(\d+)", qr_part)
                    if m:
                        self._end_x = float(m.group(2))
                        self._end_y = float(m.group(3))
                except: pass

            # Nội suy vị trí (Interpolation) để di chuyển mượt mà
            progress = min(1.0, self._step_ticks / self._step_duration)
            self.posX = self._start_x + (self._end_x - self._start_x) * progress
            self.posY = self._start_y + (self._end_y - self._start_y) * progress

            # Cập nhật trạng thái liên tục
            self._execute_step_status(step)

            if self._step_ticks >= self._step_duration:
                # KẾT THÚC BƯỚC
                self._update_qr_from_step(step)
                
                # Cập nhật điểm bắt đầu cho bước kế tiếp chính xác tại điểm vừa đến
                self._start_x = self._end_x
                self._start_y = self._end_y
                self.posX = self._end_x
                self.posY = self._end_y

                self._step_ticks = 0
                self._step_idx  += 1
                self.currentStep = self._step_idx
                
                # Cập nhật duration cho bước tiếp theo (⚡ Áp dụng SPEED_FACTOR)
                self._step_duration = max(2, int(random.randint(6, 8) / self.SPEED_FACTOR))
                if self._step_idx < len(self._mission_steps):
                    try:
                        next_task = int(self._mission_steps[self._step_idx].split(":")[-1])
                        if next_task in (11, 12):
                            self._step_duration = int(random.randint(6, 9) / self.SPEED_FACTOR) # Thao tác lấy hàng
                        elif next_task in (13, 14):
                            self._step_duration = int(random.randint(10, 15) / self.SPEED_FACTOR) # Giảm tốc
                    except: pass

                if self._step_idx >= len(self._mission_steps):
                    # HOÀN THÀNH TOÀN BỘ NHIỆM VỤ
                    log.info(f"✅ {self.code} Hoàn thành: {self._mission_id}")
                    self._last_completed_id = self._mission_id # Đánh dấu để loop phát MQTT
                    if self._mission_id:
                        self._handled_missions.add(self._mission_id)

                    self.shuttleStatus   = 8
                    self.commandComplete = 1
                    self.missionCompleted += 1
                    self.speed = 0
                    self._mission_steps = []
                    # Ép vị trí về tâm node chuẩn khi xong việc
                    self.posX = float(self.qrX)
                    self.posY = float(self.qrY)

                    # Không tự động đi sạc khi pin yếu; chỉ xử lý nhiệm vụ đang chờ.
                    if self._mission_queue:
                        next_payload = self._mission_queue.pop(0)
                        self._start_mission(next_payload)
            return

        # Nếu không có mission thì chạy idle_tick
        self._idle_tick()

    def _execute_step_status(self, step: str):
        """Chỉ cập nhật trạng thái hoạt động (Status, Speed, Lifting...) tại mỗi tick."""
        try:
            _, rest = step.split(">")
            _, task_str = rest.split(":")
            task = int(task_str)

            if task == 11:
                self.shuttleStatus = 2; self.packageStatus = 1; self.palletLiftingStatus = 1
            elif task == 12:
                self.shuttleStatus = 3; self.packageStatus = 0; self.palletLiftingStatus = 0
            elif task == 90:
                self.shuttleStatus = 7; self.chargeDischargeStatus = 1
                self.current = abs(self.current)
                self.speed = round(random.uniform(0.5, 1.2) * self.SPEED_FACTOR, 2)
            elif task in (13, 14):
                self.shuttleStatus = 6
                self.speed = round(random.uniform(0.6, 1.0) * self.SPEED_FACTOR, 2)
            elif task == 15:
                self.shuttleStatus = 8; self.speed = 0
            else:
                self.shuttleStatus = 7
                self.speed = round(random.uniform(0.5, 1.2) * self.SPEED_FACTOR, 2)

            self.power = round(self.speed * 120 + random.uniform(-10, 10), 1)
        except Exception: pass

    def _update_qr_from_step(self, step: str):
        """Cập nhật tọa độ QR Code thực tế (Chỉ gọi khi Robot đã đi tới node đó)."""
        try:
            qr_part, _ = step.split(">")
            m = re.match(r"(\d*)X(\d+)Y(\d+)", qr_part)
            if m:
                if m.group(1): self.floor = int(m.group(1))
                self.qrX = int(m.group(2))
                self.qrY = int(m.group(3))
        except Exception: pass
    def _idle_tick(self):
        # ── PIN SẠC ──
        if self.chargeDischargeStatus == 1:  # Đang sạc
            # ⚡ Sạc nhanh hơn theo SPEED_FACTOR
            self.batteryPercentage = min(100.0, self.batteryPercentage + round(random.uniform(0.8, 2.0) * self.SPEED_FACTOR, 1))
            self.voltage = round(50 + self.batteryPercentage * 0.045, 2)
            self.batteryCapacity = round(self.batteryPercentage * 0.5, 2)
            self.current = round(2.0 + random.uniform(0, 1.0) * self.SPEED_FACTOR, 2)
            if self.batteryPercentage > 25: self.errorCode = "00"
            if self.batteryPercentage >= 100.0:
                self.chargeDischargeStatus = 2
                self._start_return_home()
            return

        # ── PIN XẢ siêu chậm (drop 0.1% mỗi ~30s) ──
        if random.random() < 0.01: 
            self.batteryPercentage = max(5.0, self.batteryPercentage - 0.1)
            self.voltage = round(48 + self.batteryPercentage * 0.052, 2)
            self.batteryCapacity = round(self.batteryPercentage * 0.5, 2)
            self.current = round(-0.3 - random.uniform(0, 0.4), 2)

        # Nhiệt độ dao động nhẹ
        self.temperature = round(self.temperature + random.uniform(-0.1, 0.1), 1)
        self.pressure    = round(0.3053 + random.uniform(-0.001, 0.001), 4)

        # Random nhẹ trạng thái idle (Đã tắt để tránh gây phiền hà)
        # if self.shuttleStatus == 8 and random.random() < 0.02:
        #     err = random.choice(list(ERROR_CODES.keys())[1:5])  # Random 1 lỗi nhẹ
        #     self.errorCode     = err
        #     self.shuttleStatus = 1
        # elif self.shuttleStatus == 1 and random.random() < 0.1:
        #     self.errorCode     = "00"
        #     self.shuttleStatus = 8


# ─── MQTT Client ─────────────────────────────────────────────────────────────

class ShuttleMQTT:
    def __init__(self, broker, port, state: ShuttleState, username=None, password=None, socketio=None):
        self.state = state
        self.state.mqtt_client = self  # Link state to its MQTT client
        self.sio   = socketio
        self.code  = state.code
        if _PAHO_V2:
            self.client = mqtt.Client(
                callback_api_version=mqtt.CallbackAPIVersion.VERSION1,
                client_id=f"shuttle_sim_{self.code}",
                clean_session=True
            )
        else:
            self.client = mqtt.Client(client_id=f"shuttle_sim_{self.code}", clean_session=True)
        if username:
            self.client.username_pw_set(username, password)
        self.client.on_connect    = self._on_connect
        self.client.on_message    = self._on_message
        self.client.on_disconnect = lambda c,u,rc: log.warning(f"Mất kết nối rc={rc}")
        self.broker = broker
        self.port   = port
        self._pending_complete = False

    def connect(self):
        self.client.connect(self.broker, self.port, keepalive=60)
        self.client.loop_start()

    def disconnect(self):
        self.client.loop_stop()
        self.client.disconnect()

    def _on_connect(self, client, userdata, flags, rc):
        if rc == 0:
            log.info(f"MQTT kết nối OK — broker {self.broker}:{self.port}")
            # Subscribe các topic nhận lệnh
            for t in [
                f"shuttle/handle/{self.code}",
                f"shuttle/sendMission/{self.code}",
                f"shuttle/run/{self.code}",
                f"shuttle/missionStatus/send/{self.code}",
            ]:
                self.client.subscribe(t, qos=1)
                log.info(f"  Subscribed: {t}")
        else:
            log.error(f"MQTT lỗi rc={rc}")

    def _on_message(self, client, userdata, msg):
        try:
            payload = json.loads(msg.payload.decode())
        except Exception:
            payload = {}

        topic = msg.topic
        log.info(f"[RECV] {topic}: {payload}")
        self._emit_log(topic, "cmd_recv", payload)

        # ACK ngay lập tức qua report
        self.publish(f"shuttle/report/{self.code}", payload)

        # Xử lý lệnh
        if "handle" in topic or "sendMission" in topic:
            self.state.receive_handle(payload)
        elif "run" in topic:
            self.state.receive_run(payload)
        elif "missionStatus/send" in topic:
            resp = self.state.build_missionStatusReceiver()
            self.publish(f"shuttle/missionStatus/receiver/{self.code}", resp)

    def publish(self, topic: str, payload: dict):
        msg = json.dumps(payload)
        self.client.publish(topic, msg, qos=1)
        # Xác định type để tô màu
        t = "information" if "information" in topic else \
            "complete"    if "completeMission" in topic else \
            "report"      if "report" in topic else \
            "status"      if "missionStatus" in topic else "cmd_recv"
        self._emit_log(topic, t, payload)

    def _emit_log(self, topic, t, payload):
        if self.sio:
            self.sio.emit("mqtt_msg", {"code": self.code, "topic": topic, "type": t, "payload": payload})


# ─── Simulator Loop ──────────────────────────────────────────────────────────

class Simulator:
    def __init__(self, mqtt_client: ShuttleMQTT, state: ShuttleState, socketio=None):
        self.mc      = mqtt_client
        self.state   = state
        self.sio     = socketio
        self.running = False
        self._prev_steps_remaining = 0
        self._prev_step_idx        = 0
        self._tick_count = 0
        self._mission_announced    = False

    def start(self):
        self.running = True
        threading.Thread(target=self._loop, daemon=True).start()

    def stop(self):
        self.running = False

    def _loop(self):
        code = self.state.code
        while self.running:
            self.state.tick()
            self._tick_count += 1
            # ⚡ Tăng tần suất cập nhật để khớp với tốc độ nhanh
            time.sleep(0.3 / self.state.SPEED_FACTOR if self.state.SPEED_FACTOR > 1 else 0.3)

            # Phát information mỗi tick (~300ms)
            info = self.state.build_information()
            self.mc.publish(f"shuttle/information/{code}", info)

            # Phát completeMission khi vừa xong mission
            steps_now = len(self.state._mission_steps)
            if self.state._last_completed_id is not None:
                complete = self.state.build_completeMission()
                self.mc.publish(f"shuttle/completeMission/{code}", complete)
                if self.sio:
                    self.sio.emit("mission_done", {"code": code, "id": self.state._last_completed_id})
                
                # Quan trọng: Xóa flag sau khi đã gửi để tránh gửi lặp
                self.state._last_completed_id = None
                self._mission_announced = False
            self._prev_steps_remaining = steps_now

            # Emit mission_start khi bắt đầu mission mới
            if self.sio and steps_now > 0 and not self._mission_announced:
                self._mission_announced = True
                self._prev_step_idx = 0
                self.sio.emit("mission_start", {"code": code, "steps": self.state._mission_steps})

            # Emit step_progress khi bước thay đổi
            cur_idx = self.state._step_idx
            if self.sio and cur_idx != self._prev_step_idx:
                self._prev_step_idx = cur_idx
                self.sio.emit("step_progress", {"code": code, "idx": cur_idx})

            # Phát missionStatus mỗi 5s
            if self._tick_count % 17 == 0:
                ms = self.state.build_missionStatusReceiver()
                self.mc.publish(f"shuttle/missionStatus/receiver/{code}", ms)

            # Emit state tới Web UI
            if self.sio:
                self.sio.emit("state_update", {"code": code, **info})

            time.sleep(0.3)  # 300ms


# ─── Web UI ───────────────────────────────────────────────────────────────────

WEB_TEMPLATE = r"""<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shuttle Control Panel</title>
<script src="https://cdnjs.cloudflare.com/ajax/libs/socket.io/4.6.1/socket.io.min.js"></script>
<style>
:root{--bg:#0d1117;--bg2:#161b22;--bg3:#21262d;--bd:#30363d;--tx:#e6edf3;--mu:#7d8590;--bl:#388bfd;--gr:#3fb950;--ye:#d29922;--re:#f85149;--or:#db6d28;--ac:#58a6ff}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--bg);color:var(--tx);font-family:'Courier New',monospace;font-size:12px;height:100vh;overflow:hidden}
.topbar{background:var(--bg2);border-bottom:1px solid var(--bd);padding:8px 16px;display:flex;align-items:center;gap:10px;height:44px}
.ttl{font-size:13px;font-weight:700;letter-spacing:.08em;color:var(--ac)}
.badge{display:flex;align-items:center;gap:5px;font-size:10px;color:var(--mu);background:var(--bg3);border:1px solid var(--bd);border-radius:20px;padding:2px 8px}
.led{width:6px;height:6px;border-radius:50%;background:var(--gr);box-shadow:0 0 5px var(--gr)}
.led.blink{animation:bl 1s infinite}
.led.move{animation:bl .4s infinite}
@keyframes bl{50%{opacity:.2}}
.layout{display:grid;grid-template-columns:260px 1fr;height:calc(100vh - 44px);overflow:hidden}

/* ── Sidebar ── */
.sb{background:var(--bg2);border-right:1px solid var(--bd);display:flex;flex-direction:column;overflow:hidden}
.sb-top{padding:10px;overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:8px}
.lbl{font-size:9px;font-weight:700;letter-spacing:.12em;color:var(--mu);text-transform:uppercase;margin-bottom:5px}
.card{background:var(--bg3);border:1px solid var(--bd);border-radius:6px;padding:10px}
.rname{font-size:15px;font-weight:700;color:var(--ac);margin-bottom:7px}
.spill{font-size:10px;font-weight:700;padding:2px 7px;border-radius:3px;display:inline-block;margin-bottom:7px}
.s8{background:#0f1f30;color:var(--bl);border:1px solid #1f4a8c}
.s7{background:#0d2b12;color:var(--gr);border:1px solid #1e5c28}
.s6{background:#1a1a0a;color:var(--ye);border:1px solid #5c3d10}
.s1{background:#2d0f0e;color:var(--re);border:1px solid #6b1c1a}
.s2,.s3{background:#1a1a0a;color:var(--ye);border:1px solid #5c3d10}
.s0{background:var(--bg);color:var(--mu);border:1px solid var(--bd)}
.mgrid{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-bottom:5px}
.mbox{background:var(--bg2);border:1px solid var(--bd);border-radius:4px;padding:5px 7px}
.ml{font-size:9px;color:var(--mu);margin-bottom:1px}
.mv{font-size:12px;font-weight:700}
.bbar{background:#0d1117;border-radius:2px;height:3px;margin-top:4px;overflow:hidden}
.bfill{height:100%;border-radius:2px;transition:width .8s}
.err{background:#2d0f0e;border:1px solid #6b1c1a;border-radius:4px;padding:5px 7px;margin-top:5px;font-size:10px;color:var(--re)}
.inp{background:#0d1117;border:1px solid var(--bd);border-radius:3px;color:var(--tx);font-family:inherit;font-size:10px;padding:3px 6px}
.inp:focus{outline:none;border-color:var(--ac)}
.btn{font-family:inherit;font-size:10px;font-weight:700;padding:4px 9px;border-radius:3px;border:1px solid;cursor:pointer;letter-spacing:.04em;transition:filter .15s}
.btn:hover{filter:brightness(1.2)}
.bbl{background:#0d2044;color:var(--bl);border-color:#1f4a8c}
.bgr{background:#0d2b12;color:var(--gr);border-color:#1e5c28}
.bre{background:#2d0f0e;color:var(--re);border-color:#6b1c1a}
.bgr2{background:var(--bg);color:var(--mu);border-color:var(--bd)}
.bfw{width:100%;margin-top:4px;padding:6px}
.task-row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:3px}
.step-row2{display:flex;gap:4px;align-items:center;margin-bottom:3px}
.add-btn{font-family:inherit;font-size:9px;color:var(--bl);background:none;border:1px dashed #1f4a8c;border-radius:3px;padding:3px 7px;cursor:pointer;width:100%;margin-top:3px}

/* ── Main: MAP ── */
.main{display:flex;flex-direction:column;overflow:hidden;background:var(--bg)}
.map-header{background:var(--bg2);border-bottom:1px solid var(--bd);padding:6px 14px;display:flex;align-items:center;gap:10px;flex-shrink:0}
.floor-sw{display:flex;gap:4px;margin-left:auto}
.fbtn{font-family:inherit;font-size:9px;font-weight:700;padding:2px 8px;border-radius:999px;border:1px solid var(--bd);background:var(--bg3);color:var(--mu);cursor:pointer}
.fbtn.active{background:#0d2044;border-color:#1f4a8c;color:var(--bl)}
.lg{display:flex;align-items:center;gap:4px;font-size:9px;color:var(--mu)}
.lg-dot{width:9px;height:9px;border-radius:2px;display:inline-block;border:1px solid #00000022}
.map-body{flex:1;overflow:auto;padding:12px}
.map-wrap{display:inline-block;position:relative;padding-left:26px;padding-top:20px}
.col-row{display:flex;position:absolute;top:0;left:26px}
.col-lbl{width:30px;height:20px;line-height:20px;text-align:center;font-size:8px;color:var(--mu);font-weight:700}
.map-rows{}
.map-row{display:flex;align-items:center}
.row-lbl{width:26px;height:30px;line-height:30px;text-align:right;font-size:8px;color:var(--mu);font-weight:700;padding-right:5px;flex-shrink:0}
.cell{width:30px;height:30px;display:flex;align-items:center;justify-content:center;position:relative;cursor:pointer;flex-shrink:0}
.cell:hover .nd{border-color:var(--ac)}
.nd{width:12px;height:12px;border:1.5px solid #30363d;border-radius:2px;transform:rotate(45deg);background:#161b22;transition:border-color .2s}
.nd.empty{opacity:.18}
.nd.cargo{background:#0d2044;border-color:#1f4a8c}
.nd.cargo::after{content:'';position:absolute;width:8px;height:8px;background:#388bfd;border-radius:1px;top:50%;left:50%;transform:translate(-50%,-50%)}
.nd.charger{background:#2b1d08;border-color:#5c3d10;border-radius:50%;transform:none;width:13px;height:13px}
.nd.io{background:#0d2044;border-color:#0369a1;transform:none;border-radius:3px;width:14px;height:14px}
.nd.sep{opacity:.2}
.nd.zone-storage{background:#0f3c2a;border-color:#1d7a51;transform:none;border-radius:3px}
.nd.zone-path{background:#1e3a8a;border-color:#3b82f6}
.nd.zone-wait{background:#5b21b6;border-color:#8b5cf6;transform:none;border-radius:3px}
.nd.zone-lifter{background:#78350f;border-color:#f59e0b;transform:none;border-radius:50%}
.nd.zone-export{background:#7f1d1d;border-color:#ef4444;transform:none;border-radius:3px}
.nd.zone-import{background:#0c4a6e;border-color:#06b6d4;transform:none;border-radius:3px}
.nd.zone-charge{background:#3f2a04;border-color:#facc15;transform:none;border-radius:50%}
.nd.zone-parking{background:#334155;border-color:#94a3b8;transform:none;border-radius:3px}
.robot{position:absolute;width:30px;height:30px;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:20;transition:top .35s cubic-bezier(.4,0,.2,1),left .35s cubic-bezier(.4,0,.2,1)}
.r-icon{width:20px;height:20px;background:#1d4ed8;border-radius:4px;display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 3px rgba(29,78,216,.3),0 0 12px rgba(29,78,216,.4)}
.r-icon.r2{background:#db6d28;box-shadow:0 0 0 3px rgba(219,109,40,.3),0 0 12px rgba(219,109,40,.4)}
.r-icon.pkg{background:#7c3aed;box-shadow:0 0 0 3px rgba(124,58,237,.3),0 0 12px rgba(124,58,237,.4)}
.r-icon.charging{background:#854f0b;box-shadow:0 0 0 3px rgba(133,79,11,.3)}
.trail-dot{position:absolute;width:4px;height:4px;border-radius:50%;background:#388bfd;pointer-events:none;z-index:10;transform:translate(-50%,-50%)}
.trail-dot.r2{background:#db6d28}
/* path overlay */
.path-seg{position:absolute;background:#388bfd;opacity:.25;pointer-events:none;z-index:8;border-radius:2px}
.path-seg.r2{background:#db6d28}

/* ── Log strip ── */
.log-strip{height:110px;background:var(--bg2);border-top:1px solid var(--bd);display:flex;flex-direction:column;flex-shrink:0}
.log-hdr{padding:4px 12px;display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--bd)}
.log-ttl{font-size:9px;font-weight:700;letter-spacing:.1em;color:var(--mu);flex:1}
.log-body{flex:1;overflow-y:auto;padding:4px 12px;font-size:10px;line-height:1.8}
.sbtn{font-family:inherit;font-size:9px;padding:1px 7px;border-radius:3px;border:1px solid var(--bd);background:var(--bg3);color:var(--mu);cursor:pointer}
.ci{color:#388bfd}.cc{color:#3fb950}.cr{color:#f85149}.cy{color:#d29922}.co{color:#db6d28}.cm{color:#7d8590}

/* step chips */
.chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.chip{font-size:9px;padding:2px 6px;border-radius:3px;border:1px solid var(--bd);color:var(--mu);background:var(--bg)}
.chip.done{background:#0d2b12;border-color:#1e5c28;color:var(--gr)}
.chip.active{background:#0d2044;border-color:#1f4a8c;color:var(--bl);font-weight:700}
</style>
</head>
<body>
<div class="topbar">
  <span class="ttl">◈ SHUTTLE CONTROL PANEL</span>
  <div class="badge"><span class="led blink" id="led"></span><span id="ctxt">Kết nối...</span></div>
  <div id="top-fleet" style="display:flex;align-items:center;gap:6px;overflow-x:auto;flex:1"></div>
  <button class="btn bre" onclick="sendStop()" style="padding:3px 8px">⬛ STOP TARGET</button>
</div>

<div class="layout">
<!-- ── SIDEBAR ── -->
<div class="sb">
<div class="sb-top">

  <div>
    <div class="lbl">Trạng thái</div>
    <div class="card">
      <div class="mgrid" id="fleet-cards" style="grid-template-columns:1fr;gap:8px;margin-bottom:8px"></div>
      <div style="font-size:9px;color:var(--mu);margin-bottom:3px">Tiến trình robot đang chọn ở mục Giao nhiệm vụ</div>
      <div class="chips" id="step-chips"></div>
    </div>
  </div>

  <div>
    <div class="lbl">Giao nhiệm vụ</div>
    <div class="card">
      <div style="display:flex;gap:4px;margin-bottom:5px;align-items:center">
        <span style="font-size:9px;color:var(--mu);min-width:56px">ROBOT</span>
        <select class="inp" id="target-code" style="width:120px"></select>
      </div>
      <div style="display:flex;gap:4px;margin-bottom:5px;align-items:center">
        <span style="font-size:9px;color:var(--mu);min-width:28px">ID</span>
        <input class="inp" style="width:46px" type="number" id="m-id" value="1">
      </div>
      <div id="steps-c">
        <div class="step-row2">
          <span style="font-size:9px;color:var(--mu);min-width:28px">B1</span>
          <input class="inp" style="width:74px" placeholder="X0000Y0000" id="qr0">
          <select class="inp" style="width:44px" id="dir0"><option value="1">↑</option><option value="2">→</option><option value="3">↓</option><option value="4">←</option></select>
          <select class="inp" style="width:68px" id="task0"><option value="10">Pass</option><option value="11">Lấy</option><option value="12">Bỏ</option><option value="13">Chậm1</option><option value="14">Chậm2</option><option value="15">Dừng</option><option value="16">Nhanh</option><option value="90">Sạc</option></select>
        </div>
      </div>
      <button class="add-btn" onclick="addStep()">+ Thêm bước</button>
      <button class="btn bbl bfw" onclick="sendMission()">↗ sendMission</button>
      <button class="btn bgr2 bfw" onclick="sendHandle()">↗ handle</button>
    </div>
  </div>

  <div>
    <div class="lbl">Điều khiển</div>
    <div class="card" style="display:flex;flex-direction:column;gap:4px">
      <div class="task-row">
        <button class="btn bgr" onclick="sendTask('pick')">↓ PICK</button>
        <button class="btn bbl" onclick="sendTask('drop')">↑ DROP</button>
        <button class="btn bgr2" onclick="sendTask('home')">⌂ HOME</button>
      </div>
      <button class="btn bre bfw" style="margin-top:2px" onclick="sendStop()">⬛ EMERGENCY STOP (TARGET)</button>
      <button class="btn bgr2" onclick="reqStatus()" style="padding:3px">? Trạng thái lệnh</button>
    </div>
  </div>

</div>
</div><!-- /sb -->

<!-- ── MAIN ── -->
<div class="main">
  <!-- Map header -->
  <div class="map-header">
    <span style="font-size:10px;font-weight:700;color:var(--mu);letter-spacing:.08em">WAREHOUSE MAP</span>
    <div class="badge" style="font-size:9px">X0000..X0040 × Y0000..Y0025</div>
    <div class="badge" style="font-size:9px">
      <span style="width:8px;height:8px;background:#1d4ed8;border-radius:2px;display:inline-block"></span> Robot
      <span style="width:8px;height:8px;background:#7c3aed;border-radius:2px;display:inline-block;margin-left:6px"></span> Có hàng
    </div>
    <div class="badge" style="font-size:9px;gap:8px">
      <span class="lg"><span class="lg-dot" style="background:#0f3c2a"></span>Chứa hàng</span>
      <span class="lg"><span class="lg-dot" style="background:#1e3a8a"></span>Đường đi</span>
      <span class="lg"><span class="lg-dot" style="background:#5b21b6"></span>Chờ</span>
      <span class="lg"><span class="lg-dot" style="background:#78350f"></span>Lifter</span>
      <span class="lg"><span class="lg-dot" style="background:#7f1d1d"></span>Xuất</span>
      <span class="lg"><span class="lg-dot" style="background:#0c4a6e"></span>Nhập</span>
      <span class="lg"><span class="lg-dot" style="background:#3f2a04"></span>Sạc</span>
    </div>
    <div class="badge" id="map-step-badge" style="font-size:9px;display:none">Bước <span id="map-step-cur">0</span>/<span id="map-step-tot">0</span></div>
    <div class="floor-sw">
      <button class="fbtn active" id="floor-1" onclick="setActiveFloor(1)">Tầng 1</button>
      <button class="fbtn" id="floor-2" onclick="setActiveFloor(2)">Tầng 2</button>
    </div>
  </div>

  <!-- Map canvas -->
  <div class="map-body" id="map-body">
    <div class="map-wrap" id="map-wrap" style="padding-top:20px; padding-left:0;">
      <div class="map-rows" id="map-rows"></div>
      <div class="col-row" id="col-row" style="left:26px; height:20px; top:0;"></div>
      <div id="robot-layer"></div>
    </div>
  </div>

  <!-- Log strip -->
  <div class="log-strip">
    <div class="log-hdr">
      <span class="log-ttl">MQTT LOG</span>
      <label style="font-size:9px;color:var(--mu);display:flex;align-items:center;gap:4px"><input type="checkbox" id="asc" checked> Auto-scroll</label>
      <button class="sbtn" onclick="document.getElementById('log-body').innerHTML=''">XÓA</button>
    </div>
    <div class="log-body" id="log-body"></div>
  </div>
</div><!-- /main -->
</div><!-- /layout -->

<script>
const socket = io();

// ── Map config ────────────────────────────────────────────────────────
const ROBOT_CODES = Array.from({length: 18}, (_, i) => `SHUTTLE-${String(i + 1).padStart(3, '0')}`);
const DEFAULT_POSITIONS = {
  'SHUTTLE-001': {z: 1, x: 29, y: 22},
  'SHUTTLE-002': {z: 1, x: 29, y: 4},
  'SHUTTLE-003': {z: 2, x: 29, y: 22},
  'SHUTTLE-004': {z: 2, x: 29, y: 04},
  'SHUTTLE-005': {z: 1, x: 17, y: 22},
  'SHUTTLE-006': {z: 1, x: 17, y: 4},
  'SHUTTLE-007': {z: 2, x: 17, y: 22},
  'SHUTTLE-008': {z: 2, x: 17, y: 4},
  'SHUTTLE-009': {z: 1, x: 5, y: 22},
  'SHUTTLE-010': {z: 1, x: 5, y: 4},
  'SHUTTLE-011': {z: 2, x: 5, y: 22},
  'SHUTTLE-012': {z: 2, x: 5, y: 4},
  'SHUTTLE-013': {z: 1, x: 36, y: 1},
  'SHUTTLE-014': {z: 1, x: 24, y: 1},
  'SHUTTLE-015': {z: 1, x: 12, y: 1},
  'SHUTTLE-016': {z: 1, x: 36, y: 25},
  'SHUTTLE-017': {z: 1, x: 24, y: 25},
  'SHUTTLE-018': {z: 1, x: 12, y: 25},
};
const COLS = Array.from({length: 41}, (_, i) => String(i).padStart(2, '0'));
const ROWS = 26;
const CELL = 30; // px per cell

const ZONE_CLASS = {
  'Khu vực chứa hàng': 'zone-storage',
  'Khu vực đường đi': 'zone-path',
  'Khu vực chờ': 'zone-wait',
  'Khu vực lifter': 'zone-lifter',
  'Khu vực xuất hàng': 'zone-export',
  'Khu vực nhập hàng': 'zone-import',
  'Khu vực sạc': 'zone-charge',
  'Khu vực đỗ': 'zone-parking',
};

const WAREHOUSE_NODES = __WAREHOUSE_NODES_JSON__;

function buildNodeData(){
  if (Array.isArray(WAREHOUSE_NODES) && WAREHOUSE_NODES.length > 0) {
    return WAREHOUSE_NODES;
  }

  const nodes = [];
  const add = (x, y, z, zone) => nodes.push({x, y, z, zone});
  const addRect = (x1, x2, y1, y2, z, zone) => {
    for(let x=x1; x<=x2; x++){
      for(let y=y1; y<=y2; y++) add(x, y, z, zone);
    }
  };

  // Bản đồ kho mở rộng cho 14 shuttle: hành lang chính theo trục X và nhánh dọc tại X=55
  addRect(1, 57, 10, 10, 1, 'Khu vực đường đi');
  addRect(1, 57, 10, 10, 2, 'Khu vực đường đi');
  addRect(55, 55, 1, 17, 1, 'Khu vực đường đi');

  // Các khu chức năng chính
  add(1, 10, 1, 'Khu vực chờ');
  add(1, 10, 2, 'Khu vực chờ');
  add(57, 10, 1, 'Khu vực xuất hàng');
  add(57, 10, 2, 'Khu vực xuất hàng');
  add(55, 1, 1, 'Khu vực nhập hàng');
  add(55, 17, 1, 'Khu vực sạc');
  add(20, 10, 1, 'Khu vực chứa hàng');
  add(20, 10, 2, 'Khu vực chứa hàng');
  add(39, 10, 1, 'Khu vực chứa hàng');
  add(39, 10, 2, 'Khu vực chứa hàng');

  return nodes;
}

const NODE_DATA = buildNodeData();
const NODES_BY_FLOOR = {1: new Map(), 2: new Map()};
NODE_DATA.forEach(n => {
  NODES_BY_FLOOR[n.z].set(`${n.x},${n.y}`, n);
});

let activeCode = 'SHUTTLE-001';
let activeFloor = 1;
let stepCount = 1;
const trails = Object.fromEntries(ROBOT_CODES.map(code => [code, []]));
const missionPlanByCode = Object.fromEntries(ROBOT_CODES.map(code => [code, []]));
const curStepIdxByCode = Object.fromEntries(ROBOT_CODES.map(code => [code, 0]));
const missionRunningByCode = Object.fromEntries(ROBOT_CODES.map(code => [code, false]));
const robotState = {};
const robotFloorByCode = Object.fromEntries(ROBOT_CODES.map(code => [code, DEFAULT_POSITIONS[code]?.z || 1]));

function normalizeCode(code){
  const raw = String(code || '').trim().toUpperCase();
  const m = raw.match(/(\d{1,3})$/);
  if (m) return `SHUTTLE-${String(Number(m[1])).padStart(3,'0')}`;
  return raw.startsWith('SHUTTLE-') ? raw : `SHUTTLE-${raw}`;
}

function codeKey(code){
  const m = normalizeCode(code).match(/(\d{3})$/);
  return m ? m[1] : '001';
}

function buildFleetUI(){
  const topFleet = document.getElementById('top-fleet');
  const fleetCards = document.getElementById('fleet-cards');
  const target = document.getElementById('target-code');

  topFleet.innerHTML = '';
  fleetCards.innerHTML = '';
  target.innerHTML = '';

  ROBOT_CODES.forEach(code => {
    const key = codeKey(code);

    const badge = document.createElement('div');
    badge.className = 'badge';
    badge.innerHTML = `${code}: <b id="t-status-${key}" style="margin-left:3px;color:var(--gr)">Chờ lệnh</b> | <b id="t-speed-${key}">0</b> m/s`;
    topFleet.appendChild(badge);

    const option = document.createElement('option');
    option.value = code;
    option.textContent = code;
    target.appendChild(option);

    const box = document.createElement('div');
    box.className = 'mbox';
    box.style.padding = '8px';
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
        <div class="rname" style="font-size:12px;margin-bottom:0">${code}</div>
        <span class="spill s8" id="p-pill-${key}" style="margin-bottom:0">CHỜ LỆNH</span>
      </div>
      <div class="mgrid" style="margin-top:6px;margin-bottom:4px">
        <div class="mbox"><div class="ml">QR</div><div class="mv" id="p-qr-${key}" style="font-size:10px">–</div></div>
        <div class="mbox"><div class="ml">TỐC ĐỘ</div><div class="mv" id="p-spd-${key}">0<span style="font-size:9px;color:var(--mu)"> m/s</span></div></div>
        <div class="mbox"><div class="ml">NHIỆT ĐỘ</div><div class="mv" id="p-temp-${key}">–<span style="font-size:9px;color:var(--mu)">°C</span></div></div>
        <div class="mbox"><div class="ml">ÁP SUẤT</div><div class="mv" id="p-pres-${key}">–<span style="font-size:9px;color:var(--mu)"> bar</span></div></div>
        <div class="mbox"><div class="ml">HÀNG</div><div class="mv" id="p-pkg-${key}" style="font-size:10px">–</div></div>
        <div class="mbox"><div class="ml">PALLET</div><div class="mv" id="p-pal-${key}" style="font-size:10px">–</div></div>
      </div>
      <div style="font-size:10px;color:var(--mu);margin-top:2px">Pin: <b id="p-bpct-${key}" style="color:var(--tx)">–</b>% <span id="p-chrg-${key}" style="font-size:9px;color:var(--gr)"></span></div>
      <div class="bbar" style="margin-top:3px"><div class="bfill" id="p-bfill-${key}" style="width:0;background:var(--gr)"></div></div>
      <div style="font-size:9px;color:var(--mu);margin-top:2px"><span id="p-volt-${key}">–</span>V | <span id="p-curr-${key}">–</span>A | <span id="p-cap-${key}">–</span>Ah</div>
      <div id="p-err-${key}"></div>
    `;
    fleetCards.appendChild(box);
  });
}

function buildRobotLayer(){
  const layer = document.getElementById('robot-layer');
  layer.innerHTML = '';
  ROBOT_CODES.forEach(code => {
    const key = codeKey(code);
    const robot = document.createElement('div');
    robot.className = 'robot';
    robot.id = `robot-${key}`;
    robot.innerHTML = `
      <div class="r-icon" id="r-icon-${key}">
        <svg width="11" height="11" viewBox="0 0 11 11" fill="none"><rect x="1.5" y="1.5" width="8" height="8" rx="1.5" fill="white" opacity=".9"/><circle cx="5.5" cy="5.5" r="1.5" fill="#1d4ed8"/></svg>
      </div>
    `;
    layer.appendChild(robot);
  });
}

function setActiveFloor(floor){
  activeFloor = floor === 2 ? 2 : 1;
  const f1 = document.getElementById('floor-1');
  const f2 = document.getElementById('floor-2');
  if (f1) f1.classList.toggle('active', activeFloor === 1);
  if (f2) f2.classList.toggle('active', activeFloor === 2);
  repaintNodesForFloor();
  updateRobotVisibilityByFloor();
}

function repaintNodesForFloor(){
  for(let row=0; row<ROWS; row++){
    for(let col=0; col<COLS.length; col++){
      const nd = document.getElementById(`nd-${col}-${row}`);
      if(!nd) continue;
      const node = NODES_BY_FLOOR[activeFloor].get(`${col},${row}`);
      nd.className = 'nd';
      if(node){
        const zoneClass = ZONE_CLASS[node.zone] || 'zone-path';
        nd.classList.add(zoneClass);
      } else {
        nd.classList.add('empty');
      }
    }
  }
}

function updateRobotVisibilityByFloor(){
  ROBOT_CODES.forEach(code => {
    const key = codeKey(code);
    const el = document.getElementById(`robot-${key}`);
    if(!el) return;
    el.style.display = robotFloorByCode[code] === activeFloor ? 'flex' : 'none';
  });
}

// ── Build map ─────────────────────────────────────────────────────────
function buildMap(){
  buildRobotLayer();
  const colRow = document.getElementById('col-row');
  COLS.forEach(c=>{
    const d=document.createElement('div'); d.className='col-lbl'; d.textContent=c; colRow.appendChild(d);
  });
  const rows = document.getElementById('map-rows');
  for(let r=0;r<ROWS;r++){
    const row=document.createElement('div'); row.className='map-row';
    const lbl=document.createElement('div'); lbl.className='row-lbl'; lbl.textContent=r; row.appendChild(lbl);
    COLS.forEach((c,ci)=>{
      const cell=document.createElement('div'); cell.className='cell';
      cell.id=`c-${ci}-${r}`;
      cell.title=`X${String(ci).padStart(4,'0')}Y${String(r).padStart(4,'0')}`;
      cell.onclick=()=>{ if(!missionRunningByCode[activeCode]) placeRobot(activeCode, ci, r); };
      const nd=document.createElement('div');
      nd.id=`nd-${ci}-${r}`;
      nd.className='nd empty';
      cell.appendChild(nd); row.appendChild(cell);
    });
    rows.appendChild(row);
  }
  repaintNodesForFloor();
  ROBOT_CODES.forEach(code => {
    const p = DEFAULT_POSITIONS[code] || {x: 0, y: 0, z: 1};
    robotFloorByCode[code] = p.z;
    placeRobot(code, p.x, p.y, false);
  });
  updateRobotVisibilityByFloor();
}

function cellXY(col,row){
  // OX on top, OY increases from top to bottom.
  const x = 26 + col*CELL;
  const y = 20 + row*CELL;
  return {x,y};
}

function getTargetCode(){
  const el = document.getElementById('target-code');
  return normalizeCode((el && el.value) ? el.value : activeCode);
}

function setActiveCode(code){
  const normalized = normalizeCode(code);
  const v = ROBOT_CODES.includes(normalized) ? normalized : 'SHUTTLE-001';
  activeCode = v;
  const targetEl = document.getElementById('target-code');
  if (targetEl && targetEl.value !== v) targetEl.value = v;
  updateSelectedRobotUI();
}

function placeRobot(code, col, row, animate=true){
  const key = codeKey(code);
  const el=document.getElementById(`robot-${key}`);
  if(!el) return;
  const {x,y}=cellXY(col,row);
  el.style.transition=animate?'top .35s cubic-bezier(.4,0,.2,1),left .35s cubic-bezier(.4,0,.2,1)':'none';
  el.style.left=x+'px'; el.style.top=y+'px';
  trails[code].push({col,row});
  if(trails[code].length>16) trails[code].shift();
  renderTrail();
}

function renderTrail(){
  document.querySelectorAll('.trail-dot,.path-seg').forEach(e=>e.remove());
  const wrap=document.getElementById('map-wrap');
  ROBOT_CODES.forEach(code => {
    const cls = '';
    const trail = trails[code] || [];
    trail.slice(0,-1).forEach((t,i)=>{
      const dot=document.createElement('div'); dot.className='trail-dot' + cls;
      const {x,y}=cellXY(t.col,t.row);
      dot.style.left=(x+15)+'px'; dot.style.top=(y+15)+'px';
      dot.style.opacity=(0.1+i*0.06).toFixed(2);
      dot.style.pointerEvents='none';
      wrap.appendChild(dot);
    });
    for(let i=0;i<trail.length-1;i++){
      const a=trail[i], b=trail[i+1];
      const ax=cellXY(a.col,a.row), bx=cellXY(b.col,b.row);
      const seg=document.createElement('div'); seg.className='path-seg' + cls;
      if(a.col===b.col){
        const top=Math.min(ax.y,bx.y)+15; const h=Math.abs(ax.y-bx.y);
        seg.style.cssText=`left:${ax.x+13}px;top:${top}px;width:3px;height:${h}px`;
      } else {
        const left=Math.min(ax.x,bx.x)+15; const w=Math.abs(ax.x-bx.x);
        seg.style.cssText=`left:${left}px;top:${ax.y+13}px;width:${w}px;height:3px`;
      }
      seg.style.opacity=(0.1+i*0.06).toFixed(2);
      wrap.appendChild(seg);
    }
  });
}

// ── MQTT state update ─────────────────────────────────────────────────
const SPILL={0:{c:'s0',t:'MANUAL'},1:{c:'s1',t:'ERROR'},2:{c:'s2',t:'LẤY HÀNG'},3:{c:'s2',t:'BỎ HÀNG'},4:{c:'s0',t:'NÂNG BÁNH'},5:{c:'s0',t:'HẠ BÁNH'},6:{c:'s6',t:'ĐI CHẬM'},7:{c:'s7',t:'ĐANG CHẠY'},8:{c:'s8',t:'CHỜ LỆNH'}};
const PKG={0:'Không hàng',1:'Có hàng',2:'⚠ Lệch'};
const PAL={0:'Hạ',1:'Nâng'};

function updateTopbar(code, s){
  const key = codeKey(code);
  const sp = SPILL[s.shuttleStatus] || SPILL[8];
  const sEl = document.getElementById(`t-status-${key}`);
  const vEl = document.getElementById(`t-speed-${key}`);
  if (sEl) {
    sEl.textContent = sp.t;
    sEl.style.color = s.shuttleStatus===7 ? 'var(--gr)' : s.shuttleStatus===1 ? 'var(--re)' : 'var(--mu)';
  }
  if (vEl) vEl.textContent = s.speed;
}

function updateRobotPanel(code, s){
  const key = codeKey(code);
  const sp=SPILL[s.shuttleStatus]||SPILL[8];
  const bp=s.batteryPercentage;
  const pill = document.getElementById(`p-pill-${key}`);
  if (pill) {
    pill.textContent = sp.t;
    pill.className = 'spill ' + sp.c;
  }
  const qrEl = document.getElementById(`p-qr-${key}`);
  if (qrEl) qrEl.textContent = s.qrCode || '–';
  const spdEl = document.getElementById(`p-spd-${key}`);
  if (spdEl) spdEl.innerHTML = `${s.speed}<span style="font-size:9px;color:var(--mu)"> m/s</span>`;
  const tempEl = document.getElementById(`p-temp-${key}`);
  if (tempEl) tempEl.innerHTML = `${s.temperature}<span style="font-size:9px;color:var(--mu)">°C</span>`;
  const presEl = document.getElementById(`p-pres-${key}`);
  if (presEl) presEl.innerHTML = `${s.pressure}<span style="font-size:9px;color:var(--mu)"> bar</span>`;
  const pkgEl = document.getElementById(`p-pkg-${key}`);
  if (pkgEl) pkgEl.textContent = PKG[s.packageStatus] || '–';
  const palEl = document.getElementById(`p-pal-${key}`);
  if (palEl) palEl.textContent = PAL[s.palletLiftingStatus] || '–';
  const bpctEl = document.getElementById(`p-bpct-${key}`);
  if (bpctEl) bpctEl.textContent = bp.toFixed ? bp.toFixed(1) : bp;
  const chrgEl = document.getElementById(`p-chrg-${key}`);
  if (chrgEl) chrgEl.textContent = s.chargeDischargeStatus===1 ? '⚡' : '';
  const bfillEl = document.getElementById(`p-bfill-${key}`);
  if (bfillEl) {
    bfillEl.style.width = bp + '%';
    bfillEl.style.background = bp>50 ? '#3fb950' : bp>20 ? '#d29922' : '#f85149';
  }
  const voltEl = document.getElementById(`p-volt-${key}`);
  if (voltEl) voltEl.textContent = s.voltage;
  const currEl = document.getElementById(`p-curr-${key}`);
  if (currEl) currEl.textContent = s.current;
  const capEl = document.getElementById(`p-cap-${key}`);
  if (capEl) capEl.textContent = s.batteryCapacity;
  const errEl = document.getElementById(`p-err-${key}`);
  if (errEl) errEl.innerHTML = s.errorCode && s.errorCode !== '00' ? `<div class="err">⚠ ${s.errorCode}</div>` : '';
}

function updateLedForActive(){
  const s = robotState[activeCode];
  if (!s) return;

  const led=document.getElementById('led');
  if(s.shuttleStatus===7||s.shuttleStatus===6){led.className='led move';led.style.background='var(--gr)';led.style.boxShadow='0 0 5px var(--gr)';}
  else if(s.shuttleStatus===1){led.className='led blink';led.style.background='var(--re)';led.style.boxShadow='0 0 5px var(--re)';}
  else{led.className='led';led.style.background='var(--gr)';led.style.boxShadow='0 0 5px var(--gr)';}
}

function updateSelectedRobotUI(){
  updateLedForActive();
  updateStepChipsForActive();
}

socket.on('state_update', s=>{
  const code = normalizeCode(s.code || s.no || '');
  if (!ROBOT_CODES.includes(code)) return;
  robotState[code] = s;

  const floorMatch = String(s.qrCode || '').match(/^(\d+)X/);
  robotFloorByCode[code] = floorMatch ? parseInt(floorMatch[1], 10) : 1;

  updateTopbar(code, s);
  updateRobotPanel(code, s);

  const m=String(s.qrCode||'').match(/X(\d+)Y(\d+)/);
  if(m){
    const col=parseInt(m[1]), row=parseInt(m[2]);
    if(col<COLS.length && row<ROWS){
      placeRobot(code, col, row, true);
      const icon=document.getElementById(`r-icon-${codeKey(code)}`);
      if (icon) {
        const base = 'r-icon';
        icon.className = s.packageStatus===1 ? `${base} pkg` : s.chargeDischargeStatus===1 ? `${base} charging` : base;
      }
    }
  }

  updateRobotVisibilityByFloor();

  if (code === activeCode) updateLedForActive();
});

// Step chips from mission
socket.on('mission_start', data=>{
  const code = normalizeCode(data.code || '');
  if (!ROBOT_CODES.includes(code)) return;
  missionPlanByCode[code] = data.steps || [];
  curStepIdxByCode[code] = 0;
  missionRunningByCode[code] = true;
  trails[code] = [];
  if (code === activeCode) updateStepChipsForActive();
});
socket.on('step_progress', data=>{
  const code = normalizeCode(data.code || '');
  if (!ROBOT_CODES.includes(code)) return;
  curStepIdxByCode[code] = Number(data.idx || 0);
  if (code === activeCode) updateStepChipsForActive();
});
socket.on('mission_done', data=>{
  const code = normalizeCode(data.code || '');
  if (!ROBOT_CODES.includes(code)) return;
  missionRunningByCode[code] = false;
  if (code === activeCode) updateStepChipsForActive();
});

function renderStepChips(plan, curIdx){
  const el=document.getElementById('step-chips'); el.innerHTML='';
  const DIR={1:'↑',2:'→',3:'↓',4:'←'};
  const TASK={10:'pass',11:'lấy',12:'bỏ',13:'chậm',14:'siêu chậm',15:'dừng',16:'nhanh',90:'sạc'};
  plan.forEach((s,i)=>{
    const [qr,rest]=s.split('>'); const [d,t]=rest.split(':');
    const chip=document.createElement('span'); chip.className='chip pending'; chip.id=`ch-${i}`;
    chip.textContent=`${i+1}.${qr} ${DIR[+d]||d} ${TASK[+t]||t}`;
    el.appendChild(chip);
  });
  updateChips(plan, curIdx);
}
function updateChips(plan, curIdx){
  plan.forEach((_,i)=>{
    const c=document.getElementById(`ch-${i}`); if(!c)return;
    c.className='chip '+(i<curIdx?'done':i===curIdx?'active':'');
  });
}

function updateStepChipsForActive(){
  const plan = missionPlanByCode[activeCode] || [];
  const idx = curStepIdxByCode[activeCode] || 0;
  const running = missionRunningByCode[activeCode];
  renderStepChips(plan, idx);
  document.getElementById('map-step-tot').textContent = plan.length;
  document.getElementById('map-step-cur').textContent = plan.length ? (idx + 1) : 0;
  document.getElementById('map-step-badge').style.display = (running && plan.length) ? 'flex' : 'none';
}

// MQTT log
const TYPE_CLR={information:'ci',complete:'cc',report:'cm',status:'cy',cmd_send:'co',cmd_recv:'co'};
socket.on('mqtt_msg',m=>{
  const ts=new Date().toLocaleTimeString('vi-VN',{hour12:false});
  const cl=TYPE_CLR[m.type]||'cm';
  const el=document.createElement('div');
  const code = m.code ? `R${m.code} ` : '';
  el.innerHTML=`<span class="cm">[${ts}]</span> <span class="${cl}">${code}${m.topic}</span> <span class="cm">→ ${JSON.stringify(m.payload)}</span>`;
  const body=document.getElementById('log-body');
  body.appendChild(el);
  if(body.children.length>300) body.removeChild(body.firstChild);
  if(document.getElementById('asc').checked) body.scrollTop=body.scrollHeight;
});

socket.on('connect',()=>{document.getElementById('ctxt').textContent='Đã kết nối';});
socket.on('disconnect',()=>{document.getElementById('ctxt').textContent='Mất kết nối';});

// ── Mission builder ───────────────────────────────────────────────────
function addStep(){
  stepCount++;
  const c=document.getElementById('steps-c');
  const row=document.createElement('div'); row.className='step-row2';
  row.innerHTML=`<span style="font-size:9px;color:var(--mu);min-width:28px">B${stepCount}</span>
    <input class="inp" style="width:74px" placeholder="X0000Y000${stepCount-1}" id="qr${stepCount-1}">
    <select class="inp" style="width:44px" id="dir${stepCount-1}"><option value="1">↑</option><option value="2">→</option><option value="3">↓</option><option value="4">←</option></select>
    <select class="inp" style="width:68px" id="task${stepCount-1}"><option value="10">Pass</option><option value="11">Lấy</option><option value="12">Bỏ</option><option value="13">Chậm1</option><option value="14">Chậm2</option><option value="15">Dừng</option><option value="16">Nhanh</option><option value="90">Sạc</option></select>`;
  c.appendChild(row);
}
function buildSteps(){
  const steps={};
  for(let i=0;i<stepCount;i++){
    const qE=document.getElementById('qr'+i), dE=document.getElementById('dir'+i), tE=document.getElementById('task'+i);
    if(!qE)continue;
    steps['step'+(i+1)]=`${qE.value||'X0000Y0000'}>${dE.value}:${tE.value}`;
  }
  return steps;
}
function sendMission(){
  const id=parseInt(document.getElementById('m-id').value)||1;
  const steps=buildSteps();
  socket.emit('cmd',{type:'sendMission',payload:{code:getTargetCode(),id,...steps,totalStep:stepCount}});
}
function sendHandle(){
  socket.emit('cmd',{type:'handle',payload:{code:getTargetCode(),...buildSteps(),totalStep:stepCount}});
}
function sendTask(a){ socket.emit('cmd',{type:'task',payload:{code:getTargetCode(),action:a}}); }
function sendStop(code){ socket.emit('cmd',{type:'stop',payload:{code:code||getTargetCode(),status:0}}); }
function reqStatus(){ socket.emit('cmd',{type:'missionStatus',payload:{code:getTargetCode(),status:1}}); }

buildFleetUI();
document.getElementById('target-code').addEventListener('change', e=> setActiveCode(e.target.value));
buildMap();
setActiveFloor(1);
setActiveCode('SHUTTLE-001');
</script>
</body>
</html>
"""


def create_web_app(robots: dict):
    app = Flask(__name__)
    app.config['SECRET_KEY'] = 'shuttle_key'
    sio = SocketIO(app, cors_allowed_origins="*", async_mode="threading")
    node_sql_path = os.path.join(os.path.dirname(__file__), "doc", "WH-2", "node.sql")
    warehouse_nodes = load_warehouse_nodes_from_sql(node_sql_path)

    for robot in robots.values():
        robot["mqtt"].sio = sio
        robot["sim"].sio = sio

    @app.route("/")
    def index():
        rendered_template = WEB_TEMPLATE.replace(
            "__WAREHOUSE_NODES_JSON__",
            json.dumps(warehouse_nodes, ensure_ascii=False),
        )
        return render_template_string(rendered_template)

    @sio.on("cmd")
    def handle_cmd(data):
        t = data.get("type", "")
        pay = dict(data.get("payload", {}))
        code = normalize_code(pay.get("code", data.get("code", "SHUTTLE-001")))
        robot = robots.get(code)
        if not robot:
            return

        state = robot["state"]
        mqtt_client = robot["mqtt"]

        if t == "sendMission":
            topic = f"shuttle/sendMission/{state.code}"
            mqtt_client.publish(topic, pay)
            state.receive_handle(pay)
        elif t == "handle":
            topic = f"shuttle/handle/{state.code}"
            mqtt_client.publish(topic, pay)
            state.receive_handle(pay)
        elif t == "run":
            topic = f"shuttle/run/{state.code}"
            mqtt_client.publish(topic, pay)
            state.receive_run(pay)
        elif t == "missionStatus":
            topic = f"shuttle/missionStatus/send/{state.code}"
            mqtt_client.publish(topic, pay)
            resp = state.build_missionStatusReceiver()
            mqtt_client.publish(f"shuttle/missionStatus/receiver/{state.code}", resp)
        elif t == "stop":
            payload = {"status": 0}
            topic = f"shuttle/run/{state.code}"
            mqtt_client.publish(topic, payload)
            state.receive_run(payload)
        elif t == "task":
            action = str(pay.get("action", "")).lower()
            if action == "home":
                mission = {
                    "id": int(time.time()) % 100000,
                    "totalStep": 1,
                    "step1": "X0000Y0000>1:15",
                }
            elif action == "pick":
                mission = {
                    "id": int(time.time()) % 100000,
                    "totalStep": 1,
                    "step1": f"{state.qrCode}>1:11",
                }
            elif action == "drop":
                mission = {
                    "id": int(time.time()) % 100000,
                    "totalStep": 1,
                    "step1": f"{state.qrCode}>1:12",
                }
            else:
                mission = {
                    "id": int(time.time()) % 100000,
                    "totalStep": 1,
                    "step1": f"{state.qrCode}>1:10",
                }
            topic = f"shuttle/sendMission/{state.code}"
            mqtt_client.publish(topic, mission)
            state.receive_handle(mission)

    return app, sio


# ─── Main ────────────────────────────────────────────────────────────────────

def main():
    default_codes_csv = ",".join(default_codes_range(1, 18))

    parser = argparse.ArgumentParser(description="Shuttle MQTT Simulator")
    parser.add_argument("--broker",   default="localhost")
    parser.add_argument("--port",     default=1883, type=int)
    parser.add_argument("--code",     default="SHUTTLE-001", help="Mã shuttle, ví dụ: SHUTTLE-001")
    parser.add_argument("--codes",    default=default_codes_csv, help="Danh sách mã shuttle, ví dụ: SHUTTLE-001,SHUTTLE-002")
    parser.add_argument("--ip",       default="192.168.1.10")
    parser.add_argument("--web-port", default=9009, type=int)
    parser.add_argument("--user",     default="tcs",      help="MQTT username")
    parser.add_argument("--password", default="thaco123", help="MQTT password")
    parser.add_argument("--no-sim",   action="store_true", help="Không auto-simulate, chỉ Web UI")
    args = parser.parse_args()

    codes = [normalize_code(c) for c in args.codes.split(",") if str(c).strip()]
    code_arg = normalize_code(args.code)
    if code_arg and code_arg not in codes:
      codes.append(code_arg)
    codes = sorted(set(codes))

    robots = {}
    for code in codes:
        state = ShuttleState(code=code, ip=args.ip)
        mc = ShuttleMQTT(
            broker=args.broker,
            port=args.port,
            state=state,
            username=args.user,
            password=args.password,
        )
        sim = Simulator(mqtt_client=mc, state=state)
        robots[code] = {"state": state, "mqtt": mc, "sim": sim}

    for code, robot in robots.items():
        robot["mqtt"].connect()
        if not args.no_sim:
            robot["sim"].start()
        log.info(f"Khởi động shuttle/{code}")

    if WEB_AVAILABLE:
        app, sio = create_web_app(robots)
        for robot in robots.values():
            robot["sim"].sio = sio
            robot["mqtt"].sio = sio
        log.info(f"Web UI: http://localhost:{args.web_port}")
        threading.Thread(
            target=lambda: sio.run(app, host="0.0.0.0", port=args.web_port, allow_unsafe_werkzeug=True),
            daemon=True
        ).start()
    else:
        log.warning("Flask/SocketIO chưa cài — Web UI không khả dụng.\n  pip install flask flask-socketio")

    def on_exit(sig, frame):
        log.info("Dừng...")
        for robot in robots.values():
            robot["sim"].stop()
            robot["mqtt"].disconnect()
        sys.exit(0)

    signal.signal(signal.SIGINT,  on_exit)
    signal.signal(signal.SIGTERM, on_exit)

    log.info(f"Đang chạy — {', '.join(f'shuttle/{c}' for c in codes)}. Ctrl+C để dừng.")
    while True:
        time.sleep(1)


if __name__ == "__main__":
    main()
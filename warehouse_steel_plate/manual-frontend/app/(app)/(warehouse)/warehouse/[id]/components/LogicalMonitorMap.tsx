"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Input,
  Segmented,
  Select,
  Space,
  Spin,
  Switch,
  Tag,
  Tooltip,
} from "antd";
import {
  ApiOutlined,
  AppstoreOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  LockOutlined,
  ReloadOutlined,
  RobotOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { useNotify } from "@/hook/notification/NotificationProvider";
import {
  getWarehouseLogicalMap,
  getWarehouseWcsRuntime,
  updateLocation,
} from "../../warehouseAcction";

export type MonitorViewMode = "INVENTORY" | "AUTOMATION" | "COMBINED";

interface LogicalMonitorMapProps {
  warehouseId: string;
  warehouses?: any[];
  onWarehouseChange?: (id: string) => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export default function LogicalMonitorMap({
  warehouseId,
  warehouses = [],
  onWarehouseChange,
  isFullscreen = false,
  onToggleFullscreen,
}: LogicalMonitorMapProps) {
  const notify = useNotify();
  const [logicalMap, setLogicalMap] = useState<any>(null);
  const [runtime, setRuntime] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<MonitorViewMode>("COMBINED");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSlot, setSelectedSlot] = useState<any>(null);
  const [togglingLock, setTogglingLock] = useState(false);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [mapRes, rtRes]: any[] = await Promise.all([
          getWarehouseLogicalMap(warehouseId),
          getWarehouseWcsRuntime(warehouseId),
        ]);
        const mapData = mapRes?.data ?? mapRes;
        if (mapData && !mapData.error) {
          setLogicalMap(mapData);
        }
        const rtData = rtRes?.data ?? rtRes;
        if (rtData) {
          setRuntime(rtData);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [warehouseId],
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  // Poll runtime & map every 5s when in AUTOMATION or COMBINED mode
  useEffect(() => {
    if (viewMode === "INVENTORY") return;
    const timer = setInterval(() => {
      void loadData(true);
    }, 5000);
    return () => clearInterval(timer);
  }, [viewMode, loadData]);

  // Index live LIFTER devices by tower area_id or tower code
  const lifterByTower = useMemo(() => {
    const map = new Map<string, { level: number; state: string; hasLoad: boolean; sn: string }>();
    const devices = Array.isArray(runtime?.devices) ? runtime.devices : [];
    const towers = Array.isArray(logicalMap?.towers) ? logicalMap.towers : [];

    for (const d of devices) {
      const dev = d?.device ?? d;
      const rt = d?.runtime ?? d;
      if ((dev?.device_class || "").toUpperCase() !== "LIFTER") continue;

      const rawLevel = Number(rt?.raw_state?.current_level);
      const level =
        Number.isFinite(rawLevel) && rawLevel > 0
          ? rawLevel
          : Math.max(1, Math.round(Number(rt?.z || 0) / 1000) + 1);

      const matchedTower =
        towers.find((t: any) => t.wcs_area_id && t.wcs_area_id === dev.area_id) ||
        towers.find((t: any) => (dev.sn || "").toUpperCase().includes(t.code.toUpperCase())) ||
        (towers.length === 1 ? towers[0] : null);

      if (matchedTower) {
        map.set(matchedTower.id, {
          level,
          state: String(rt?.op_state || "IDLE").toUpperCase(),
          hasLoad: Boolean(rt?.has_load),
          sn: String(dev?.sn || dev?.code || "LIFTER"),
        });
      }
    }
    return map;
  }, [runtime?.devices, logicalMap?.towers]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isSlotMatched = (slot: any): boolean => {
    if (!normalizedQuery) return false;
    const t = slot.tray;
    const hay = [
      slot.code,
      slot.lane_code,
      slot.wcs_location_id,
      slot.qrcode,
      t?.tray_code,
      t?.material_code,
      t?.material_name,
      t?.material_grade,
      t?.thickness_mm != null ? `${t.thickness_mm}mm` : "",
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(normalizedQuery);
  };

  const handleToggleLock = async (slot: any, checked: boolean) => {
    setTogglingLock(true);
    try {
      const res: any = await updateLocation(slot.id, { status: checked ? 1 : 0 });
      if (res?.error) {
        notify.error(res.error);
      } else {
        notify.success(checked ? `Đã mở khóa ô ${slot.code}` : `Đã khóa ô ${slot.code}`);
        setSelectedSlot({ ...slot, status: checked ? 1 : 0 });
        await loadData(true);
      }
    } finally {
      setTogglingLock(false);
    }
  };

  const showInventory = viewMode === "INVENTORY" || viewMode === "COMBINED";
  const showAutomation = viewMode === "AUTOMATION" || viewMode === "COMBINED";
  const summary = logicalMap?.summary;
  const towers: any[] = logicalMap?.towers || [];
  const floorLocations: any[] = logicalMap?.floor_locations || [];
  const wcsConnected = Boolean(runtime?.connected);

  const renderSlotCell = (slot: any | undefined, key: string) => {
    if (!slot) {
      return (
        <div
          key={key}
          className="w-[82px] h-[54px] rounded-md border border-dashed border-slate-200 bg-slate-50/40"
        />
      );
    }

    const matched = isSlotMatched(slot);
    const isLocked = slot.status !== 1;
    const isBuffer = slot.location_type === "BUFFER";
    const isHandoff = slot.location_type === "HANDOFF";
    const hasTray = Boolean(slot.tray) || slot.is_occupied;
    const isReserved = Boolean(slot.is_reserved);

    let bgClass = "bg-white border-slate-300 text-slate-700";
    if (!showInventory) {
      // Automation-only focus
      bgClass = isHandoff
        ? "bg-emerald-50 border-emerald-400 text-emerald-800"
        : isBuffer
          ? "bg-amber-50 border-amber-300 text-amber-800"
          : "bg-slate-50 border-slate-200 text-slate-500";
    } else if (isLocked) {
      bgClass = "bg-rose-50 border-rose-300 text-rose-700";
    } else if (isHandoff) {
      bgClass = hasTray
        ? "bg-emerald-100 border-emerald-500 text-emerald-900"
        : "bg-emerald-50 border-emerald-300 text-emerald-800";
    } else if (isBuffer) {
      bgClass = hasTray
        ? "bg-amber-100 border-amber-500 text-amber-900"
        : "bg-amber-50 border-amber-300 text-amber-800";
    } else if (isReserved) {
      bgClass = "bg-yellow-50 border-yellow-400 text-yellow-900";
    } else if (hasTray) {
      bgClass = "bg-sky-100 border-sky-500 text-sky-950";
    }

    return (
      <Tooltip
        key={slot.id}
        title={
          <div className="text-[11px] space-y-0.5">
            <div className="font-semibold text-sky-300">
              {slot.code} · {slot.location_type}
              {slot.depth_index ? ` · D${slot.depth_index}` : ""}
            </div>
            {slot.lane_code && <div>Làn: {slot.lane_code}</div>}
            {slot.tray ? (
              <>
                <div className="text-emerald-300 font-medium">
                  Khay: {slot.tray.tray_code} ({slot.tray.total_sheets} tấm · {slot.tray.current_weight_kg} kg)
                </div>
                {slot.tray.material_grade && (
                  <div>
                    Vật liệu: {slot.tray.material_grade}
                    {slot.tray.thickness_mm != null ? ` · ${slot.tray.thickness_mm}mm` : ""}
                  </div>
                )}
              </>
            ) : (
              <div className="text-slate-300">Trạng thái: {isLocked ? "Đang khóa" : "Trống"}</div>
            )}
            {slot.active_job_code && (
              <div className="text-amber-300">Đang giữ chỗ bởi lệnh: {slot.active_job_code}</div>
            )}
          </div>
        }
      >
        <button
          type="button"
          onClick={() => setSelectedSlot(slot)}
          className={`w-[82px] h-[54px] px-1.5 py-1 rounded-md border text-left flex flex-col justify-between transition-all cursor-pointer hover:shadow-sm ${bgClass} ${
            matched ? "ring-2 ring-blue-600 ring-offset-1 scale-[1.03] z-10" : ""
          } ${selectedSlot?.id === slot.id ? "ring-2 ring-[#076EB8]" : ""}`}
        >
          <div className="flex items-center justify-between gap-1 w-full">
            <span className="text-[11px] font-semibold truncate leading-tight">{slot.code}</span>
            {isLocked ? (
              <LockOutlined className="text-[10px] text-rose-600 shrink-0" />
            ) : isHandoff ? (
              <span className="text-[9px] font-bold px-1 rounded bg-emerald-600 text-white">NX</span>
            ) : isBuffer ? (
              <span className="text-[9px] font-bold px-1 rounded bg-amber-500 text-white">B</span>
            ) : slot.depth_index ? (
              <span className="text-[9px] opacity-65">D{slot.depth_index}</span>
            ) : null}
          </div>

          {showInventory && slot.tray ? (
            <div className="truncate text-[10px] leading-tight">
              <div className="font-semibold truncate">{slot.tray.tray_code}</div>
              <div className="opacity-80 truncate">
                {slot.tray.material_grade || slot.tray.material_code || `${slot.tray.total_sheets} tấm`}
                {slot.tray.thickness_mm != null ? ` · ${slot.tray.thickness_mm}mm` : ""}
              </div>
            </div>
          ) : (
            <div className="text-[10px] opacity-60 truncate">
              {isReserved
                ? `Lệnh: ${slot.active_job_code}`
                : isLocked
                  ? "Đã khóa"
                  : isHandoff
                    ? "Cổng NX"
                    : isBuffer
                      ? "Ô đệm"
                      : "Trống"}
            </div>
          )}
        </button>
      </Tooltip>
    );
  };

  return (
    <div className="flex flex-col h-full w-full bg-[#F8FAFC] overflow-hidden">
      {/* Top Control Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 bg-white border-b border-[#D6E4F0] shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[15px] font-semibold text-[#1E293B] m-0">
            Giám sát bản đồ kho
          </h2>
          {warehouses.length > 1 && onWarehouseChange && (
            <Select
              size="small"
              value={warehouseId}
              onChange={onWarehouseChange}
              style={{ minWidth: 180 }}
              options={warehouses.map((w: any) => ({
                value: String(w.id || w._id),
                label: `${w.name || w.code} (${w.map_source || "WMS"})`,
              }))}
            />
          )}
          <Segmented
            size="small"
            value={viewMode}
            onChange={(v) => setViewMode(v as MonitorViewMode)}
            options={[
              {
                label: (
                  <span className="inline-flex items-center gap-1">
                    <AppstoreOutlined /> Tồn kho
                  </span>
                ),
                value: "INVENTORY",
              },
              {
                label: (
                  <span className="inline-flex items-center gap-1">
                    <RobotOutlined /> Thiết bị WCS
                  </span>
                ),
                value: "AUTOMATION",
              },
              {
                label: (
                  <span className="inline-flex items-center gap-1">
                    <ApiOutlined /> Kết hợp
                  </span>
                ),
                value: "COMBINED",
              },
            ]}
          />
          {logicalMap?.warehouse?.map_source === "WCS" && (
            <Tag color={wcsConnected ? "green" : "default"} className="!m-0">
              <Badge
                status={wcsConnected ? "processing" : "default"}
                className="mr-1"
              />
              {wcsConnected
                ? `WCS Live · v${logicalMap?.warehouse?.map_revision ?? 1}`
                : "WCS Offline (Xem tồn kho WMS)"}
            </Tag>
          )}
        </div>

        <Space size={6} wrap>
          <Input
            size="small"
            allowClear
            prefix={<SearchOutlined className="text-slate-400" />}
            placeholder="Tìm khay, mác thép, độ dày, mã ô..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ width: 230 }}
          />
          <Button
            size="small"
            icon={<ReloadOutlined />}
            onClick={() => void loadData(false)}
          >
            Làm mới
          </Button>
          {onToggleFullscreen && (
            <Button
              size="small"
              icon={isFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
              onClick={onToggleFullscreen}
            />
          )}
        </Space>
      </div>

      {/* KPI Summary Strip */}
      {summary && (
        <div className="flex flex-wrap items-center gap-3 px-4 py-2 bg-[#F1F5F9] border-b border-slate-200 text-[12px] shrink-0">
          <span>
            Ô lưu trữ: <strong>{summary.total_storage}</strong>
          </span>
          <Tag color="blue" className="!m-0">
            Có hàng: {summary.occupied_storage}
          </Tag>
          <Tag className="!m-0">Trống: {summary.empty_storage}</Tag>
          <Tag color="gold" className="!m-0">
            Giữ chỗ: {summary.reserved_storage}
          </Tag>
          <Tag color="red" className="!m-0">
            Đang khóa: {summary.locked_storage}
          </Tag>
          <Tag color="green" className="!m-0">
            Cổng NX: {summary.total_handoff} · Đệm: {summary.total_buffer}
          </Tag>
          <span className="ml-auto text-slate-600">
            Tổng tồn: <strong>{summary.total_sheets} tấm</strong> ·{" "}
            <strong>{Number(summary.total_weight_kg || 0).toLocaleString("vi-VN")} kg</strong>
          </span>
        </div>
      )}

      {/* Main Map Area */}
      <div className="flex-1 min-h-0 overflow-auto p-4">
        {loading ? (
          <div className="h-full flex items-center justify-center">
            <Spin tip="Đang tải bản đồ giám sát..." />
          </div>
        ) : towers.length === 0 && floorLocations.length === 0 ? (
          <div className="h-full flex items-center justify-center">
            <Empty description="Kho chưa có dữ liệu vị trí. Hãy đồng bộ bản đồ từ Go WCS trong trang cấu hình kho." />
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-6 items-start">
              {towers.map((tower: any) => {
                const liveLifter = lifterByTower.get(tower.id);
                const homeLevel =
                  tower.levels.length > 0
                    ? tower.levels[tower.levels.length - 1].level_number
                    : 1;
                const cabinLevel = liveLifter?.level ?? homeLevel;
                const leftCols = Math.max(2, tower.max_left_depth || 2);
                const rightCols = Math.max(2, tower.max_right_depth || 2);

                return (
                  <Card
                    key={tower.id}
                    size="small"
                    className="shadow-sm border-slate-200"
                    title={
                      <div className="flex items-center justify-between gap-2">
                        <Space size={6}>
                          <span className="font-semibold text-[#0F172A]">
                            {tower.name?.toUpperCase().includes(tower.code.toUpperCase())
                              ? tower.name
                              : `${tower.name} (${tower.code})`}
                          </span>
                          <Tag color={tower.status === "INACTIVE" ? "red" : "blue"} className="!m-0">
                            {tower.levels.length} tầng
                          </Tag>
                        </Space>
                        {showAutomation && liveLifter && (
                          <Tag
                            color={liveLifter.state === "BUSY" ? "orange" : "green"}
                            className="!m-0"
                          >
                            {liveLifter.sn}: L{liveLifter.level} ({liveLifter.state})
                          </Tag>
                        )}
                      </div>
                    }
                    extra={
                      tower.max_capacity_kg ? (
                        <span className="text-[11px] text-slate-500">
                          Tải: {tower.current_weight_kg}/{tower.max_capacity_kg} kg
                        </span>
                      ) : null
                    }
                  >
                    <div className="flex flex-col gap-1.5">
                      {tower.levels.map((lvl: any, idx: number) => {
                        const isTop = idx === 0;
                        const isBottom = idx === tower.levels.length - 1;
                        const hasCabinHere = lvl.level_number === cabinLevel;

                        // Pad left & right to keep Lifter shaft vertically aligned
                        const leftPadded = [
                          ...Array(Math.max(0, leftCols - lvl.left_slots.length)).fill(undefined),
                          ...lvl.left_slots,
                        ];
                        const rightPadded = [
                          ...lvl.right_slots,
                          ...Array(Math.max(0, rightCols - lvl.right_slots.length)).fill(undefined),
                        ];

                        return (
                          <div
                            key={`${tower.id}-L${lvl.level_number}`}
                            className="flex items-center gap-1.5"
                          >
                            <div className="w-[34px] text-right text-[11px] font-semibold text-slate-500 pr-1 shrink-0">
                              L{String(lvl.level_number).padStart(2, "0")}
                            </div>

                            {/* Left Side Slots (outer -> inner) */}
                            <div className="flex items-center gap-1">
                              {leftPadded.map((slot: any, cIdx: number) =>
                                renderSlotCell(slot, `${tower.id}-L${lvl.level_number}-L-${cIdx}`),
                              )}
                            </div>

                            {/* Continuous Vertical Lifter Shaft */}
                            <Tooltip
                              title={
                                hasCabinHere
                                  ? liveLifter
                                    ? `Lifter ${liveLifter.sn} đang ở tầng L${lvl.level_number} (${liveLifter.state}${liveLifter.hasLoad ? " · Đang mang khay" : ""})`
                                    : `Vị trí Home của Lifter (tầng L${lvl.level_number})`
                                  : `Trục di chuyển Lifter · Điểm dừng tầng L${lvl.level_number}`
                              }
                            >
                              <div
                                className={`w-[50px] h-[54px] relative flex items-center justify-center shrink-0 transition-colors ${
                                  hasCabinHere && showAutomation
                                    ? liveLifter?.state === "BUSY"
                                      ? "bg-orange-200 ring-2 ring-orange-500 z-10"
                                      : "bg-orange-100"
                                    : "bg-[#FFFDF9]"
                                }`}
                                style={{
                                  borderLeft: "1.5px solid #FF8D28",
                                  borderRight: "1.5px solid #FF8D28",
                                  borderTop: isTop ? "1.5px solid #FF8D28" : "1px dashed #FED7AA",
                                  borderBottom: isBottom ? "1.5px solid #FF8D28" : "1px dashed #FED7AA",
                                }}
                              >
                                <svg
                                  viewBox="0 0 50 54"
                                  className="absolute inset-0 w-full h-full pointer-events-none"
                                  aria-hidden="true"
                                >
                                  <line
                                    x1="10"
                                    y1={isTop ? "4" : "0"}
                                    x2="10"
                                    y2={isBottom ? "50" : "54"}
                                    stroke="#FDBA74"
                                    strokeWidth="2"
                                  />
                                  <line
                                    x1="40"
                                    y1={isTop ? "4" : "0"}
                                    x2="40"
                                    y2={isBottom ? "50" : "54"}
                                    stroke="#FDBA74"
                                    strokeWidth="2"
                                  />
                                  {!hasCabinHere && (
                                    <>
                                      <line
                                        x1="25"
                                        y1={isTop ? "6" : "0"}
                                        x2="25"
                                        y2={isBottom ? "48" : "54"}
                                        stroke="#FB923C"
                                        strokeWidth="1"
                                        strokeDasharray="3 3"
                                        opacity="0.7"
                                      />
                                      <circle
                                        cx="25"
                                        cy="27"
                                        r="3"
                                        fill="#FFF7ED"
                                        stroke="#F97316"
                                        strokeWidth="1.25"
                                      />
                                    </>
                                  )}
                                </svg>
                                {hasCabinHere && (
                                  <img
                                    src="/svgMap/lifter-new.svg"
                                    alt="Lifter Cabin"
                                    className="w-[28px] h-[18px] relative z-[1]"
                                  />
                                )}
                                {hasCabinHere && showAutomation && liveLifter && (
                                  <span
                                    className={`absolute top-1 right-1 w-2 h-2 rounded-full border border-white z-[2] ${
                                      liveLifter.state === "BUSY"
                                        ? "bg-orange-600 animate-ping"
                                        : "bg-emerald-500"
                                    }`}
                                  />
                                )}
                              </div>
                            </Tooltip>

                            {/* Right Side Slots (inner -> outer) */}
                            <div className="flex items-center gap-1">
                              {rightPadded.map((slot: any, cIdx: number) =>
                                renderSlotCell(slot, `${tower.id}-L${lvl.level_number}-R-${cIdx}`),
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Card>
                );
              })}
            </div>

            {floorLocations.length > 0 && (
              <Card size="small" title={`Khu vực mặt sàn (${floorLocations.length} vị trí)`}>
                <div className="flex flex-wrap gap-2">
                  {floorLocations.map((slot: any) => renderSlotCell(slot, slot.id))}
                </div>
              </Card>
            )}
          </div>
        )}
      </div>

      {/* Slot & Inventory Detail Drawer */}
      <Drawer
        title={
          selectedSlot
            ? `Chi tiết vị trí ${selectedSlot.code}`
            : "Chi tiết vị trí"
        }
        open={Boolean(selectedSlot)}
        onClose={() => setSelectedSlot(null)}
        width={420}
      >
        {selectedSlot && (
          <div className="space-y-4">
            <Descriptions bordered size="small" column={1}>
              <Descriptions.Item label="Mã vị trí">
                <strong>{selectedSlot.code}</strong>
              </Descriptions.Item>
              <Descriptions.Item label="Loại ô">
                <Tag color="blue">{selectedSlot.location_type}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Tầng / Độ sâu">
                {selectedSlot.level_number != null ? `Tầng L${selectedSlot.level_number}` : "-"}
                {selectedSlot.depth_index != null ? ` · Độ sâu D${selectedSlot.depth_index}` : ""}
              </Descriptions.Item>
              <Descriptions.Item label="Làn (Lane)">
                {selectedSlot.lane_code || "-"}
              </Descriptions.Item>
              <Descriptions.Item label="WCS Slot Ref">
                <span className="font-mono text-xs">{selectedSlot.wcs_location_id || "-"}</span>
              </Descriptions.Item>
              <Descriptions.Item label="Trạng thái hoạt động">
                <Space>
                  <Switch
                    checked={selectedSlot.status === 1}
                    loading={togglingLock}
                    onChange={(checked) => void handleToggleLock(selectedSlot, checked)}
                  />
                  <span>{selectedSlot.status === 1 ? "Đang hoạt động" : "Đang khóa"}</span>
                </Space>
              </Descriptions.Item>
              {selectedSlot.active_job_code && (
                <Descriptions.Item label="Lệnh đang giữ chỗ">
                  <Tag color="gold">{selectedSlot.active_job_code}</Tag>
                </Descriptions.Item>
              )}
            </Descriptions>

            <Card size="small" title="Thông tin khay & tồn kho">
              {selectedSlot.tray ? (
                <Descriptions bordered size="small" column={1}>
                  <Descriptions.Item label="Mã khay">
                    <strong>{selectedSlot.tray.tray_code}</strong>
                  </Descriptions.Item>
                  <Descriptions.Item label="Trạng thái khay">
                    <Tag color="cyan">{selectedSlot.tray.status}</Tag>
                  </Descriptions.Item>
                  <Descriptions.Item label="Mác thép">
                    {selectedSlot.tray.material_grade || "-"}
                  </Descriptions.Item>
                  <Descriptions.Item label="Vật tư">
                    {selectedSlot.tray.material_code || "-"}
                    {selectedSlot.tray.material_name ? ` — ${selectedSlot.tray.material_name}` : ""}
                  </Descriptions.Item>
                  <Descriptions.Item label="Quy cách">
                    {selectedSlot.tray.thickness_mm != null
                      ? `Dày ${selectedSlot.tray.thickness_mm} mm`
                      : "-"}
                    {selectedSlot.tray.width_mm != null && selectedSlot.tray.length_mm != null
                      ? ` · ${selectedSlot.tray.width_mm} × ${selectedSlot.tray.length_mm} mm`
                      : ""}
                  </Descriptions.Item>
                  <Descriptions.Item label="Số lượng / Khối lượng">
                    <strong>{selectedSlot.tray.total_sheets} tấm</strong> ·{" "}
                    <strong>{selectedSlot.tray.current_weight_kg} kg</strong>
                  </Descriptions.Item>
                </Descriptions>
              ) : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Ô hiện đang trống" />
              )}
            </Card>
          </div>
        )}
      </Drawer>
    </div>
  );
}

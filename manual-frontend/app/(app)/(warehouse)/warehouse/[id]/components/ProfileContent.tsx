"use client";

import React, { useState, useMemo, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Button,
  Checkbox,
  Collapse,
  Segmented,
  Switch,
  ConfigProvider,
  Select,
  Input,
  Tag,
  Tooltip,
  Alert,
  Space,
} from "antd";
import BaseModal from "@/components/ui/BaseModal";
import ModalConfirmDelete from "@/components/ui/ModalConfirmDelete";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import {
  DownOutlined,
  PlusOutlined,
  ArrowLeftOutlined,
  CheckCircleOutlined,
  CloudUploadOutlined,
  ThunderboltOutlined,
  ExportOutlined,
  DeleteOutlined,
  LinkOutlined,
  CopyOutlined,
  PlayCircleOutlined,
} from "@ant-design/icons";
import CustomInput from "@/components/ui/CustomInput";
import CustomSelect from "@/components/ui/CustomSelect";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import LoadingComponent from "@/components/ui/LoadingComponent";
import WarehouseMap from "./WarehouseMap";
import OperationalAreasModal from "./OperationalAreasModal";
import ElevationPreviewMap from "./ElevationPreviewMap";
import { WarehouseConfigProvider, useWarehouseConfig } from "./WarehouseContext";
import {
  getSelectedTileName,
  type DirectionFlags,
  type TabKey,
} from "./warehouse-types";
import { useNotify } from "@/hook/notification/NotificationProvider";
import ModalThemeProvider from "@/components/ui/ModalThemeProvider";
import {
  createWcsDraftMapVersion,
  validateWcsMapVersion,
  publishWcsMapVersion,
  seedWcsTowerM1,
  upsertWcsArea,
  upsertWcsSubMap,
  deleteWcsSubMap,
  saveWcsSubMapLayout,
  upsertWcsTopologyLink,
  deleteWcsTopologyLink,
  upsertWcsTrafficZone,
  deleteWcsTrafficZone,
  setWcsTrafficZoneLock,
  exportWcsLocations,
} from "../../wcsActions";
import type {
  WcsBindingType,
  WcsCoordinateSystem,
  WcsExportLocationsResult,
  WcsLocationType,
  WcsSubMap,
  WcsValidationReport,
} from "@/types/wcs";
import {
  BINDING_TYPE_OPTIONS,
  buildSubMapCanvasNodes,
  cloneSubMapLayout,
  getSubMapGridSpec,
  LOCATION_TYPE_OPTIONS,
  POINT_TYPE_OPTIONS,
  pointTypeToAreaType,
  serializeSubMapLayout,
  STATION_TYPE_OPTIONS,
  TRAFFIC_ZONE_TYPE_OPTIONS,
  ZONE_TYPE_PRESETS,
  type WcsPositionConfig,
} from "./wcs-map-adapter";

const collapseStyles = {
  header: {
    height: 40,
    display: "flex",
    alignItems: "center",
    background: "#ffffff",
    fontSize: "14px",
    fontWeight: 400,
    borderRadius: 0,
    borderWidth: 0,
    borderStyle: "none",
  },
  body: {
    padding: 0,
    borderRadius: 0,
    borderWidth: 0,
    borderStyle: "none",
  },
};

const COORD_SYSTEM_OPTIONS: { value: WcsCoordinateSystem; label: string }[] = [
  { value: "GRID_MM", label: "GRID_MM (Lưới tọa độ mm)" },
  { value: "CONTINUOUS_MM", label: "CONTINUOUS_MM (Liên tục mm)" },
  { value: "SLOT_ADDRESS", label: "SLOT_ADDRESS (Địa chỉ ô trực tiếp)" },
  { value: "LINEAR_1D", label: "LINEAR_1D (Tuyến tính 1D)" },
];

const LINK_TYPE_OPTIONS = [
  { value: "VERTICAL_ELEVATOR", label: "Thang nâng dọc (VERTICAL_ELEVATOR)" },
  { value: "CONVEYOR_BRIDGE", label: "Cầu băng tải (CONVEYOR_BRIDGE)" },
  { value: "AREA_GATE", label: "Cổng nối khu vực (AREA_GATE)" },
  { value: "RAMP", label: "Dốc nối tầng (RAMP)" },
];

const genZoneId = () => `zone_${Math.random().toString(36).slice(2, 9)}`;

function ProfileInner({ id }: { id: string }) {
  const notify = useNotify();
  const router = useRouter();
  const searchParams = useSearchParams();

  const {
    wcsSite,
    wcsVersions,
    currentVersionId,
    setCurrentVersionId,
    wcsSnapshot,
    wcsAreas,
    wcsSubMaps,
    currentSubMap,
    isDraftVersion,
    hasLayoutDirty,
    setHasLayoutDirty,
    setCanvasNodes,
    nodes: savedNodes,
    activeTab,
    setActiveTab,
    selectedCells,
    setSelectedCells,
    editingId,
    setEditingId,
    setInitialEditingKeys,
    currentMapScopeId,
    setCurrentMapScopeId,
    posDirections,
    setPosDirections,
    discardUnsaved,
    warehouseName,
    isLoading,
    refreshGlobal,
    refreshFloor,
  } = useWarehouseConfig();

  const [sidebarTab, setSidebarTab] = useState<"grid" | "area" | "traffic" | "position">("area");

  useEffect(() => {
    if (activeTab !== "grid" && activeTab !== "area" && activeTab !== "position") {
      setActiveTab("area");
    }
  }, [activeTab, setActiveTab]);

  const [isSaving, setIsSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [canvasViewMode, setCanvasViewMode] = useState<"PLAN" | "ELEVATION">("PLAN");

  // Modals (Copy Floor, Validation, Export, Confirm Delete)
  const [copyModalVisible, setCopyModalVisible] = useState(false);
  const [copyFromSubMapId, setCopyFromSubMapId] = useState<string>("");
  const [validationModal, setValidationModal] = useState<{
    open: boolean;
    report: WcsValidationReport | null;
  }>({ open: false, report: null });
  const [exportModal, setExportModal] = useState<{
    open: boolean;
    result: WcsExportLocationsResult | null;
  }>({ open: false, result: null });
  const [confirmModal, setConfirmModal] = useState<{
    open: boolean;
    title: string;
    content: string;
    onConfirm: () => Promise<void> | void;
    loading?: boolean;
  }>({
    open: false,
    title: "",
    content: "",
    onConfirm: () => {},
  });

  // --- Tab 1 (grid = "Tầng"): Layer/Floor form ---
  const [layerForm, setLayerForm] = useState<{
    layerKind: "FLOOR" | "LEVEL";
    code: string;
    label: string;
    floor_no: number;
    rows: number;
    cols: number;
    cell_mm: number;
    coordinate_system: WcsCoordinateSystem;
  }>({
    layerKind: "FLOOR",
    code: "FLOOR-01",
    label: "Mặt sàn",
    floor_no: 1,
    rows: 8,
    cols: 12,
    cell_mm: 1200,
    coordinate_system: "GRID_MM",
  });

  const [linkForm, setLinkForm] = useState<{
    from_station_id: string;
    to_station_id: string;
    link_type: string;
    travel_cost_ms: number;
    bidirectional: boolean;
  }>({
    from_station_id: "",
    to_station_id: "",
    link_type: "VERTICAL_ELEVATOR",
    travel_cost_ms: 400,
    bidirectional: true,
  });

  // --- Tab 2 (area = "Vẽ ô"): Direct Cell Brush Palette ---
  const [brushAreaId, setBrushAreaId] = useState<string>("");
  const [activeBrushKey, setActiveBrushKey] = useState<string>("STORAGE");
  const [areasModalOpen, setAreasModalOpen] = useState<boolean>(false);
  const [tzForm, setTzForm] = useState<{
    code: string;
    zone_type: string;
    max_devices: number;
    node_codes: string[];
    is_locked: boolean;
  }>({
    code: "",
    zone_type: "CAPACITY_LIMIT",
    max_devices: 1,
    node_codes: [],
    is_locked: false,
  });

  // --- Tab 3 (position = "Vị trí"): Cell inspector ---
  const [cellPointType, setCellPointType] = useState<string>("STORAGE");
  const [cellCode, setCellCode] = useState<string>("");
  const [cellHeading, setCellHeading] = useState<number>(0);
  const [cellEnabled, setCellEnabled] = useState<boolean>(true);

  const [cellAreaId, setCellAreaId] = useState<string>("");
  const [hasStation, setHasStation] = useState<boolean>(false);
  const [stationCode, setStationCode] = useState<string>("");
  const [stationType, setStationType] = useState<string>("HANDOFF");
  const [stationCarryMode, setStationCarryMode] = useState<string>("CARRY_LOAD");
  const [stationCapacity, setStationCapacity] = useState<number>(1);

  const [hasBinding, setHasBinding] = useState<boolean>(false);
  const [bindingLocCode, setBindingLocCode] = useState<string>("");
  const [bindingLocType, setBindingLocType] = useState<WcsLocationType>("STORAGE");
  const [bindingType, setBindingType] = useState<WcsBindingType>("GRAPH_NODE");
  const [bindingSlotRef, setBindingSlotRef] = useState<string>("");
  const [bindingLaneCode, setBindingLaneCode] = useState<string>("");
  const [bindingDepth, setBindingDepth] = useState<number>(1);
  const [bindingMaxWeight, setBindingMaxWeight] = useState<string>("");
  const [bindingStationCode, setBindingStationCode] = useState<string>("");
  const [bindingSide, setBindingSide] = useState<string>("");
  const [bindingLevel, setBindingLevel] = useState<number | null>(null);
  const [bindingHandoffDir, setBindingHandoffDir] = useState<string>("INOUT");
  const [bindingDeviceAddr, setBindingDeviceAddr] = useState<string>("");
  const [applyDirsToMulti, setApplyDirsToMulti] = useState<boolean>(false);

  const displayWarehouseName =
    warehouseName || wcsSite?.name || searchParams?.get("name") || "";
  const isSingleSelect = selectedCells.size === 1;

  const areaById = useMemo(() => {
    const map = new Map<string, (typeof wcsAreas)[number]>();
    wcsAreas.forEach((a) => map.set(a.id, a));
    return map;
  }, [wcsAreas]);

  const isFloorLayer = (sm?: WcsSubMap | null): boolean => {
    if (!sm) return false;
    if (sm.attributes?.is_floor_layer === true) return true;
    if (sm.attributes?.is_floor_layer === false) return false;
    if (sm.code.toUpperCase().startsWith("FLOOR")) return true;
    const area = sm.area_id ? areaById.get(sm.area_id) : undefined;
    return area?.area_type === "FREE_SPACE" && sm.floor_no === 1;
  };

  const currentIsFloorLayer = isFloorLayer(currentSubMap);

  // Sync Layer form & default brush area when switching active floor/submap or reloading snapshot
  useEffect(() => {
    if (!currentSubMap) {
      return;
    }
    const spec = getSubMapGridSpec(currentSubMap);
    const isFloor = isFloorLayer(currentSubMap);
    setLayerForm({
      layerKind: isFloor ? "FLOOR" : "LEVEL",
      code: currentSubMap.code,
      label: String(currentSubMap.attributes?.label || currentSubMap.code),
      floor_no: currentSubMap.floor_no,
      rows: spec.rows,
      cols: spec.cols,
      cell_mm: spec.cellMM,
      coordinate_system: currentSubMap.coordinate_system,
    });
    setBrushAreaId((prev) => currentSubMap.area_id || prev || wcsAreas[0]?.id || "");
    setActiveBrushKey((prev) => prev || (isFloor ? "MOVING" : "STORAGE"));
    setSelectedCells(new Set());
  }, [currentSubMap, wcsAreas]);

  // Keep canvas in multi-cell drag selection mode while on "Vẽ ô" tab in DRAFT
  useEffect(() => {
    if (sidebarTab === "area" && isDraftVersion && currentSubMap) {
      setEditingId("brush_mode");
    }
  }, [sidebarTab, isDraftVersion, currentSubMap, setEditingId]);

  const currentFloorSummary = useMemo(() => {
    if (!currentSubMap) return { total: 0, byPointType: {} as Record<string, number>, stations: 0, bindings: 0 };
    const prefix = `map_${currentSubMap.id}:`;
    const byPointType: Record<string, number> = {};
    let total = 0;
    let stations = 0;
    let bindings = 0;
    Object.entries(savedNodes).forEach(([k, cfg]) => {
      if (!k.startsWith(prefix)) return;
      total++;
      const pt = (cfg.wcs?.point_type || cfg.pointType || "ROUTE").toUpperCase();
      byPointType[pt] = (byPointType[pt] || 0) + 1;
      if (cfg.wcs?.station) stations++;
      if (cfg.wcs?.binding) bindings++;
    });
    return { total, byPointType, stations, bindings };
  }, [savedNodes, currentSubMap]);

  // Apply the active brush (or ERASER) to all currently selected cells on the canvas
  const handleApplyBrush = () => {
    if (!isDraftVersion || !currentSubMap || selectedCells.size === 0) return;
    const prefix = `map_${currentSubMap.id}:`;

    if (activeBrushKey === "ERASE") {
      setCanvasNodes((prev) => {
        const next = { ...prev };
        selectedCells.forEach((cell) => delete next[`${prefix}${cell}`]);
        return next;
      });
      setHasLayoutDirty(true);
      notify.success(`Đã xóa ${selectedCells.size} ô (bấm Lưu để ghi lên WCS).`);
      setSelectedCells(new Set());
      return;
    }

    const preset = ZONE_TYPE_PRESETS.find((p) => p.key === activeBrushKey);
    if (!preset) return;

    const resolvedAreaId = brushAreaId || currentSubMap.area_id || "";
    if ((preset.stationType || preset.locationType) && !resolvedAreaId) {
      notify.warning("Vui lòng chọn Khu vận hành (Operational Area) trước khi tô ô có Trạm hoặc Vị trí.");
      return;
    }

    const brushArea = resolvedAreaId ? areaById.get(resolvedAreaId) : undefined;
    const towerCode =
      (typeof brushArea?.attributes?.tower_code === "string" && brushArea.attributes.tower_code) ||
      (brushArea?.code?.toUpperCase().startsWith("TOWER-")
        ? brushArea.code.slice(6).toUpperCase()
        : "");

    const { cellMM } = getSubMapGridSpec(currentSubMap);
    const zMM = (Math.max(1, currentSubMap.floor_no) - 1) * 1000;

    setCanvasNodes((prev) => {
      const next = { ...prev };
      selectedCells.forEach((cell) => {
        const [r, c] = cell.split(",").map(Number);
        const fullKey = `${prefix}${cell}`;
        const existing = next[fullKey];
        const code = existing?.code || `${currentSubMap.code}-R${r + 1}C${c + 1}`;
        const dirs = existing?.directions || { up: false, right: false, down: false, left: false };

        const station = preset.stationType
          ? {
              ...(existing?.wcs?.station || {
                code: `ST-${code}`,
                station_type: preset.stationType,
                carry_mode: "CARRY_LOAD",
                capacity: 1,
              }),
              station_type: preset.stationType,
              ...(resolvedAreaId ? { area_id: resolvedAreaId } : {}),
            }
          : null;

        const defaultAddr: Record<string, any> = {
          ...(existing?.wcs?.binding?.device_address || {}),
          ...(towerCode ? { tower: towerCode } : {}),
          level: existing?.wcs?.binding?.device_address?.level ?? currentSubMap.floor_no,
        };
        if (preset.locationType === "HANDOFF" && !defaultAddr.handoff_direction) {
          defaultAddr.handoff_direction =
            preset.key === "INBOUND" || preset.key === "OUTBOUND" ? preset.key : "INOUT";
        }

        const binding = preset.locationType
          ? {
              ...(existing?.wcs?.binding || {
                location_code: code,
                location_type: preset.locationType,
                binding_type: preset.bindingType || "GRAPH_NODE",
                physical_slot_ref: `${preset.key}:${code}`,
                station_code: station?.code,
                depth_index: 1,
              }),
              location_type: preset.locationType,
              binding_type: preset.bindingType || existing?.wcs?.binding?.binding_type || "GRAPH_NODE",
              ...(resolvedAreaId ? { area_id: resolvedAreaId } : {}),
              device_address: defaultAddr,
            }
          : null;

        next[fullKey] = {
          key: fullKey,
          regionId: resolvedAreaId,
          nodeType: currentIsFloorLayer ? "FLOOR" : "TOWER",
          pointType: preset.pointType,
          name: binding?.location_code || code,
          code,
          qrCode: binding?.physical_slot_ref || "",
          value: station?.code || "",
          areaType: preset.areaType,
          directions: dirs,
          imgName: getSelectedTileName(dirs, preset.areaType),
          isNew: false,
          cellKeys: [cell],
          nodeId: existing?.nodeId,
          x: (currentSubMap.origin_x_mm || 0) + c * cellMM,
          y: (currentSubMap.origin_y_mm || 0) + r * cellMM,
          z: zMM,
          wcs: {
            point_type: preset.pointType,
            heading_deg: existing?.wcs?.heading_deg ?? 0,
            is_enabled: existing?.wcs?.is_enabled ?? true,
            station,
            binding,
          },
        };
      });
      return next;
    });
    setHasLayoutDirty(true);
    notify.success(`Đã tô ${selectedCells.size} ô bằng mẫu "${preset.label.split("(")[0].trim()}" (bấm Lưu để ghi lên WCS).`);
    setSelectedCells(new Set());
  };

  // Sync cell inspector in "Vị trí" tab
  useEffect(() => {
    if (activeTab !== "position" || selectedCells.size === 0 || !currentMapScopeId) {
      if (activeTab === "position" && selectedCells.size === 0) {
        setCellCode("");
        setPosDirections({ up: false, right: false, down: false, left: false });
        setHasStation(false);
        setHasBinding(false);
      }
      return;
    }

    const firstCell = Array.from(selectedCells)[0];
    const cfg = savedNodes[`map_${currentMapScopeId}:${firstCell}`];
    if (cfg) {
      setCellPointType(cfg.wcs?.point_type || cfg.pointType || "ROUTE");
      setCellCode(cfg.code || "");
      setCellHeading(cfg.wcs?.heading_deg ?? 0);
      setCellEnabled(cfg.wcs?.is_enabled ?? true);
      setPosDirections(
        cfg.directions || { up: false, right: false, down: false, left: false },
      );

      if (cfg.wcs?.station) {
        setHasStation(true);
        setStationCode(cfg.wcs.station.code);
        setStationType(cfg.wcs.station.station_type);
        setStationCarryMode(cfg.wcs.station.carry_mode || "CARRY_LOAD");
        setStationCapacity(cfg.wcs.station.capacity || 1);
      } else {
        setHasStation(false);
        setStationCode("");
        setStationType("HANDOFF");
        setStationCarryMode("CARRY_LOAD");
        setStationCapacity(1);
      }

      if (cfg.wcs?.binding) {
        const addr = (cfg.wcs.binding.device_address || {}) as Record<string, any>;
        setCellAreaId(
          cfg.wcs.binding.area_id ||
            cfg.wcs.station?.area_id ||
            cfg.regionId ||
            currentSubMap?.area_id ||
            "",
        );
        setHasBinding(true);
        setBindingLocCode(cfg.wcs.binding.location_code);
        setBindingLocType(cfg.wcs.binding.location_type);
        setBindingType(cfg.wcs.binding.binding_type);
        setBindingSlotRef(cfg.wcs.binding.physical_slot_ref);
        setBindingLaneCode(cfg.wcs.binding.lane_code || "");
        setBindingDepth(cfg.wcs.binding.depth_index || 1);
        setBindingMaxWeight(
          cfg.wcs.binding.max_weight_kg != null
            ? String(cfg.wcs.binding.max_weight_kg)
            : "",
        );
        setBindingStationCode(cfg.wcs.binding.station_code || "");
        setBindingSide(typeof addr.side === "string" ? addr.side : "");
        setBindingLevel(
          typeof addr.level === "number" ? addr.level : currentSubMap?.floor_no ?? null,
        );
        setBindingHandoffDir(
          typeof addr.handoff_direction === "string" ? addr.handoff_direction : "INOUT",
        );
        setBindingDeviceAddr(
          cfg.wcs.binding.device_address
            ? JSON.stringify(cfg.wcs.binding.device_address)
            : "",
        );
      } else {
        setCellAreaId(
          cfg.wcs?.station?.area_id ||
            cfg.regionId ||
            currentSubMap?.area_id ||
            "",
        );
        setHasBinding(false);
        setBindingLocCode("");
        setBindingLocType(currentIsFloorLayer ? "FLOOR" : "STORAGE");
        setBindingType("GRAPH_NODE");
        setBindingSlotRef("");
        setBindingLaneCode("");
        setBindingDepth(1);
        setBindingMaxWeight("");
        setBindingStationCode("");
        setBindingSide("");
        setBindingLevel(currentSubMap?.floor_no ?? null);
        setBindingHandoffDir("INOUT");
        setBindingDeviceAddr("");
      }
      setApplyDirsToMulti(false);
    } else {
      const [r, c] = firstCell.split(",").map(Number);
      const prefix = currentSubMap?.code || "L1";
      const autoCode = `${prefix}-R${r + 1}C${c + 1}`;
      setCellPointType(currentIsFloorLayer ? "ROUTE" : "STORAGE");
      setCellCode(autoCode);
      setCellHeading(0);
      setCellEnabled(true);
      setCellAreaId(currentSubMap?.area_id || "");
      setPosDirections({ up: false, right: false, down: false, left: false });
      setHasStation(false);
      setStationCode(`ST-${autoCode}`);
      setStationType("HANDOFF");
      setHasBinding(false);
      setBindingLocCode(autoCode);
      setBindingLocType(currentIsFloorLayer ? "FLOOR" : "STORAGE");
      setBindingType("GRAPH_NODE");
      setBindingSlotRef(autoCode);
      setBindingLaneCode("");
      setBindingDepth(1);
      setBindingMaxWeight("");
      setBindingStationCode("");
      setBindingSide("");
      setBindingLevel(currentSubMap?.floor_no ?? null);
      setBindingHandoffDir("INOUT");
      setBindingDeviceAddr("");
      setApplyDirsToMulti(false);
    }
  }, [selectedCells, activeTab, savedNodes, currentMapScopeId, currentSubMap, currentIsFloorLayer, setPosDirections]);

  const positionPreviewImg = useMemo(() => {
    const areaType = pointTypeToAreaType(cellPointType);
    return getSelectedTileName(posDirections, areaType);
  }, [posDirections, cellPointType]);

  const currentFloorStations = useMemo(() => {
    if (!currentMapScopeId) return [];
    const prefix = `map_${currentMapScopeId}:`;
    const list: string[] = [];
    Object.entries(savedNodes).forEach(([k, v]) => {
      if (k.startsWith(prefix) && v.wcs?.station?.code) list.push(v.wcs.station.code);
    });
    return list;
  }, [savedNodes, currentMapScopeId]);

  const ensureDefaultAreaId = async (kind: "FLOOR" | "LEVEL"): Promise<string | null> => {
    const targetType = kind === "FLOOR" ? "FREE_SPACE" : "DIRECT_STORAGE";
    const existing = wcsAreas.find((a) => a.area_type === targetType);
    if (existing) {
      return existing.id;
    }
    const res = await upsertWcsArea(id, {
      code: kind === "FLOOR" ? "FLOOR" : "TOWER",
      name: kind === "FLOOR" ? "Mặt sàn kho" : "Khu tầng kho",
      area_type: targetType,
      dispatch_owner: "WCS",
    });
    if (!res.ok) {
      notify.error(res.error);
      return null;
    }
    return res.data.id;
  };

  // ==========================================
  // VERSION & COPY FLOOR ACTIONS
  // ==========================================

  const handleCreateDraft = async () => {
    setActionLoading("draft");
    try {
      const res = await createWcsDraftMapVersion(id);
      if (!res.ok) {
        notify.error(res.error);
        return;
      }
      notify.success(`Đã tạo bản nháp v${res.data.revision}`);
      setCurrentVersionId(res.data.id);
      refreshGlobal();
    } finally {
      setActionLoading(null);
    }
  };

  const handleCloneToDraft = async () => {
    if (!currentVersionId) return;
    setActionLoading("clone-draft");
    try {
      const res = await createWcsDraftMapVersion(id, currentVersionId);
      if (!res.ok) {
        notify.error(res.error);
        return;
      }
      notify.success(`Đã nhân bản thành bản nháp v${res.data.revision}`);
      setCurrentVersionId(res.data.id);
      refreshGlobal();
    } finally {
      setActionLoading(null);
    }
  };

  const handlePickCellsForTrafficZone = () => {
    if (!currentSubMap) return;
    const prefix = `map_${currentSubMap.id}:`;
    const codes: string[] = [];
    selectedCells.forEach((cell) => {
      const cfg = savedNodes[`${prefix}${cell}`];
      if (cfg?.code) codes.push(cfg.code);
    });
    if (codes.length === 0) {
      notify.warning("Hãy chọn các ô đã có Node trên bản đồ trước khi gán vào Traffic Zone.");
      return;
    }
    setTzForm((prev) => ({
      ...prev,
      node_codes: Array.from(new Set([...prev.node_codes, ...codes])),
    }));
  };

  const handleSaveTrafficZone = async () => {
    if (!currentVersionId || !isDraftVersion) return;
    if (!tzForm.code.trim()) {
      notify.warning("Vui lòng nhập mã Traffic Zone (VD: TZ-CROSS-01).");
      return;
    }
    setActionLoading("save-tz");
    try {
      const res = await upsertWcsTrafficZone(currentVersionId, {
        sub_map_id: currentSubMap?.id || null,
        code: tzForm.code.trim(),
        zone_type: tzForm.zone_type,
        max_devices: tzForm.max_devices > 0 ? tzForm.max_devices : 1,
        node_codes: tzForm.node_codes,
        is_locked: tzForm.is_locked,
      });
      if (!res.ok) {
        notify.error(res.error);
        return;
      }
      notify.success(`Đã lưu Traffic Zone ${res.data.code}`);
      setTzForm({
        code: "",
        zone_type: "CAPACITY_LIMIT",
        max_devices: 1,
        node_codes: [],
        is_locked: false,
      });
      refreshFloor();
    } finally {
      setActionLoading(null);
    }
  };

  const handleToggleTrafficZoneLock = async (zoneId: string, nextLocked: boolean) => {
    setActionLoading(`lock-tz-${zoneId}`);
    try {
      const res = await setWcsTrafficZoneLock(zoneId, nextLocked);
      if (!res.ok) notify.error(res.error);
      else {
        notify.success(nextLocked ? "Đã khóa vùng giao thông." : "Đã mở khóa vùng giao thông.");
        refreshFloor();
      }
    } finally {
      setActionLoading(null);
    }
  };

  const handleDeleteTrafficZone = async (zoneId: string, code: string) => {
    if (!isDraftVersion) return;
    setActionLoading(`del-tz-${zoneId}`);
    try {
      const res = await deleteWcsTrafficZone(zoneId);
      if (!res.ok) {
        notify.error(res.error);
        return;
      }
      notify.success(`Đã xóa Traffic Zone ${code}`);
      refreshFloor();
    } finally {
      setActionLoading(null);
    }
  };

  const handleSeedTowerM1 = () => {
    if (!currentVersionId || !isDraftVersion) return;
    setConfirmModal({
      open: true,
      title: "Khởi tạo mẫu Tháp Thép Tấm M1",
      content: "Hệ thống sẽ tạo 10 tầng mẫu M1-L01 → M1-L10 vào bản nháp hiện tại. Tiếp tục?",
      onConfirm: async () => {
        setActionLoading("seed");
        try {
          const res = await seedWcsTowerM1(currentVersionId);
          if (!res.ok) notify.error(res.error);
          else {
            notify.success("Đã khởi tạo mẫu Tháp M1 (10 tầng)!");
            refreshFloor();
            refreshGlobal();
          }
        } finally {
          setActionLoading(null);
          setConfirmModal((prev) => ({ ...prev, open: false }));
        }
      },
    });
  };

  const handleValidate = async () => {
    if (!currentVersionId) return;
    setActionLoading("validate");
    try {
      const res = await validateWcsMapVersion(currentVersionId);
      if (!res.ok) notify.error(res.error);
      else setValidationModal({ open: true, report: res.data });
    } finally {
      setActionLoading(null);
    }
  };

  const handlePublish = () => {
    if (!currentVersionId || !isDraftVersion) return;
    setConfirmModal({
      open: true,
      title: "Xuất bản phiên bản bản đồ",
      content: "Phiên bản này sẽ chuyển sang PUBLISHED (bản cũ sẽ chuyển sang RETIRED). Tiếp tục?",
      onConfirm: async () => {
        setActionLoading("publish");
        try {
          const res = await publishWcsMapVersion(id, currentVersionId);
          if (!res.ok) {
            notify.error(res.error);
            if (res.data && typeof res.data === "object" && "errors" in res.data) {
              setValidationModal({ open: true, report: res.data as WcsValidationReport });
            }
          } else {
            notify.success(`Đã xuất bản bản đồ v${res.data.version.revision}!`);
            refreshGlobal();
            refreshFloor();
          }
        } finally {
          setActionLoading(null);
          setConfirmModal((prev) => ({ ...prev, open: false }));
        }
      },
    });
  };

  const handleExportLocations = async () => {
    setActionLoading("export");
    try {
      const res = await exportWcsLocations(id, currentVersionId || undefined);
      if (!res.ok) notify.error(res.error);
      else setExportModal({ open: true, result: res.data });
    } finally {
      setActionLoading(null);
    }
  };

  const handleConfirmCopyFloor = async () => {
    if (!wcsSnapshot || !currentSubMap || !copyFromSubMapId) {
      notify.warning("Vui lòng chọn tầng nguồn để sao chép.");
      return;
    }
    const sourceSubMap = wcsSubMaps.find((s) => s.id === copyFromSubMapId);
    if (!sourceSubMap) return;
    setActionLoading("copy");
    try {
      const cloned = cloneSubMapLayout(sourceSubMap, currentSubMap, wcsSnapshot);
      const res = await saveWcsSubMapLayout(currentSubMap.id, cloned);
      if (!res.ok) {
        notify.error(res.error);
        return;
      }
      notify.success(`Đã sao chép cấu hình từ ${sourceSubMap.code} sang ${currentSubMap.code}!`);
      setCopyModalVisible(false);
      setCopyFromSubMapId("");
      refreshFloor();
    } finally {
      setActionLoading(null);
    }
  };

  // ==========================================
  // TAB 1 ("Tầng"): LAYER CRUD & CROSS-FLOOR LINKS
  // ==========================================

  const prepareNewLayerForm = (kind: "FLOOR" | "LEVEL") => {
    const nextFloorNo =
      kind === "FLOOR" ? 1 : Math.max(0, ...wcsSubMaps.map((s) => s.floor_no)) + 1;
    const floorCount = wcsSubMaps.filter((s) => isFloorLayer(s)).length;
    setLayerForm({
      layerKind: kind,
      code:
        kind === "FLOOR"
          ? `FLOOR-${String(floorCount + 1).padStart(2, "0")}`
          : `L${String(nextFloorNo).padStart(2, "0")}`,
      label: kind === "FLOOR" ? `Mặt sàn ${floorCount + 1}` : `Tầng ${nextFloorNo}`,
      floor_no: nextFloorNo,
      rows: kind === "FLOOR" ? 8 : 5,
      cols: kind === "FLOOR" ? 12 : 9,
      cell_mm: 1200,
      coordinate_system: "GRID_MM",
    });
    setActiveTab("grid");
  };

  const handleSaveLayer = async (override?: Partial<typeof layerForm>) => {
    if (!currentVersionId || !isDraftVersion) {
      notify.warning("Chỉ có thể thêm/sửa tầng ở phiên bản DRAFT.");
      return;
    }
    const f = { ...layerForm, ...override };
    const code = f.code.trim();
    if (!code) {
      notify.warning("Vui lòng nhập Mã tầng/lớp.");
      return;
    }
    setIsSaving(true);
    try {
      const areaId = await ensureDefaultAreaId(f.layerKind);
      if (!areaId) return;
      const cellMM = Math.max(100, Number(f.cell_mm) || 1200);
      const rows = Math.max(1, Number(f.rows) || 5);
      const cols = Math.max(1, Number(f.cols) || 9);

      const res = await upsertWcsSubMap(currentVersionId, {
        area_id: areaId,
        code,
        floor_no: Math.max(1, Number(f.floor_no) || 1),
        coordinate_system: f.coordinate_system,
        width_mm: cols * cellMM,
        height_mm: rows * cellMM,
        origin_x_mm: 0,
        origin_y_mm: 0,
        attributes: {
          cols,
          rows,
          cell_mm: cellMM,
          label: f.label.trim() || code,
          is_floor_layer: f.layerKind === "FLOOR",
        },
      });
      if (!res.ok) {
        notify.error(res.error);
        return;
      }
      notify.success(`Đã lưu ${res.data.code} (${rows}×${cols})`);
      setCurrentMapScopeId(res.data.id);
      refreshGlobal();
      refreshFloor();
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteLayer = (subMapId: string, code: string) => {
    setConfirmModal({
      open: true,
      title: "Xóa tầng/lớp bản đồ",
      content: `Bạn có chắc chắn muốn xóa "${code}" và toàn bộ dữ liệu trên tầng này?`,
      onConfirm: async () => {
        const res = await deleteWcsSubMap(subMapId);
        if (!res.ok) notify.error(res.error);
        else {
          notify.success(`Đã xóa ${code}`);
          if (currentMapScopeId === subMapId) setCurrentMapScopeId("");
          refreshFloor();
        }
        setConfirmModal((prev) => ({ ...prev, open: false }));
      },
    });
  };

  const handleAddTopologyLink = async () => {
    if (!currentVersionId || !isDraftVersion) return;
    if (!linkForm.from_station_id || !linkForm.to_station_id) {
      notify.warning("Vui lòng chọn Trạm đi và Trạm đến.");
      return;
    }
    if (linkForm.from_station_id === linkForm.to_station_id) {
      notify.warning("Trạm đi và Trạm đến không được trùng nhau.");
      return;
    }
    setIsSaving(true);
    try {
      const res = await upsertWcsTopologyLink(currentVersionId, {
        from_station_id: linkForm.from_station_id,
        to_station_id: linkForm.to_station_id,
        link_type: linkForm.link_type,
        travel_cost_ms: Math.max(100, Number(linkForm.travel_cost_ms) || 400),
        bidirectional: linkForm.bidirectional,
      });
      if (!res.ok) notify.error(res.error);
      else {
        notify.success("Đã lưu liên kết giữa các tầng.");
        refreshFloor();
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteTopologyLink = (linkId: string) => {
    setConfirmModal({
      open: true,
      title: "Xóa liên kết",
      content: "Bạn có chắc chắn muốn xóa liên kết này không?",
      onConfirm: async () => {
        const res = await deleteWcsTopologyLink(linkId);
        if (!res.ok) notify.error(res.error);
        else {
          notify.success("Đã xóa liên kết.");
          refreshFloor();
        }
        setConfirmModal((prev) => ({ ...prev, open: false }));
      },
    });
  };

  // ==========================================
  // TAB 3 ("Vị trí"): CELL EDITING & ATOMIC SAVE
  // ==========================================

  const handleAutoConnectEdges = () => {
    if (!isDraftVersion || !currentSubMap) return;
    const prefix = `map_${currentSubMap.id}:`;
    setCanvasNodes((prev) => {
      const next = { ...prev };
      const nodeByCoord = new Map<string, WcsPositionConfig>();
      Object.entries(next).forEach(([k, cfg]) => {
        if (k.startsWith(prefix)) nodeByCoord.set(k.slice(prefix.length), cfg);
      });
      // Never blindly connect two adjacent STORAGE cells back-to-back.
      const canConnect = (a: WcsPositionConfig, b?: WcsPositionConfig) => {
        if (!b) return false;
        const ptA = (a.wcs?.point_type || a.pointType || "ROUTE").toUpperCase();
        const ptB = (b.wcs?.point_type || b.pointType || "ROUTE").toUpperCase();
        if (ptA === "STORAGE" && ptB === "STORAGE") return false;
        return true;
      };
      nodeByCoord.forEach((cfg, coord) => {
        const fullKey = `${prefix}${coord}`;
        const [r, c] = coord.split(",").map(Number);
        const dirs: DirectionFlags = {
          up: canConnect(cfg, nodeByCoord.get(`${r - 1},${c}`)),
          right: canConnect(cfg, nodeByCoord.get(`${r},${c + 1}`)),
          down: canConnect(cfg, nodeByCoord.get(`${r + 1},${c}`)),
          left: canConnect(cfg, nodeByCoord.get(`${r},${c - 1}`)),
        };
        const areaType = cfg.areaType || pointTypeToAreaType(cfg.wcs?.point_type || cfg.pointType);
        next[fullKey] = {
          ...cfg,
          directions: dirs,
          imgName: getSelectedTileName(dirs, areaType),
        };
      });
      return next;
    });
    setHasLayoutDirty(true);
    notify.success("Đã tự động nối hướng đi (bỏ qua nối trực tiếp giữa 2 ô STORAGE; bấm Lưu để ghi lên WCS).");
  };

  const handleApplySelectedCells = () => {
    if (!isDraftVersion || !currentSubMap || selectedCells.size === 0) return;

    let parsedDeviceAddr: Record<string, any> | null = null;
    if (hasBinding && bindingDeviceAddr.trim()) {
      try {
        parsedDeviceAddr = JSON.parse(bindingDeviceAddr.trim());
      } catch {
        notify.error('Device Address phải là JSON hợp lệ (VD: {"zone":"FLOOR-A"}).');
        return;
      }
    }

    if ((hasStation || hasBinding) && !cellAreaId && !currentSubMap.area_id) {
      notify.warning("Vui lòng chọn Khu vận hành (Operational Area) cho Trạm / Vị trí trên tầng chung.");
      return;
    }

    const prefix = `map_${currentSubMap.id}:`;
    const areaType = pointTypeToAreaType(cellPointType);
    const { cellMM } = getSubMapGridSpec(currentSubMap);
    const zMM = (Math.max(1, currentSubMap.floor_no) - 1) * 1000;
    const shouldOverwriteDirs = selectedCells.size === 1 || applyDirsToMulti;

    setCanvasNodes((prev) => {
      const next = { ...prev };
      const selectedArr = Array.from(selectedCells);
      selectedArr.forEach((cell) => {
        const [r, c] = cell.split(",").map(Number);
        const fullKey = `${prefix}${cell}`;
        const existing = next[fullKey];
        const autoCode = `${currentSubMap.code}-R${r + 1}C${c + 1}`;
        const resolvedCode =
          selectedArr.length === 1 && cellCode.trim()
            ? cellCode.trim()
            : existing?.code || autoCode;

        const resolvedAreaId =
          cellAreaId ||
          existing?.wcs?.binding?.area_id ||
          existing?.wcs?.station?.area_id ||
          existing?.regionId ||
          currentSubMap.area_id ||
          "";

        const resolvedArea = resolvedAreaId ? areaById.get(resolvedAreaId) : undefined;
        const towerCode =
          (typeof resolvedArea?.attributes?.tower_code === "string" && resolvedArea.attributes.tower_code) ||
          (resolvedArea?.code?.toUpperCase().startsWith("TOWER-")
            ? resolvedArea.code.slice(6).toUpperCase()
            : "");

        const mergedDeviceAddr: Record<string, any> = {
          ...(parsedDeviceAddr || existing?.wcs?.binding?.device_address || {}),
        };
        if (towerCode) mergedDeviceAddr.tower = towerCode;
        if (bindingSide.trim()) mergedDeviceAddr.side = bindingSide.trim().toUpperCase();
        if (bindingLevel != null && Number.isFinite(bindingLevel)) {
          mergedDeviceAddr.level = bindingLevel;
        } else if (mergedDeviceAddr.level == null) {
          mergedDeviceAddr.level = currentSubMap.floor_no;
        }
        if (bindingLocType === "HANDOFF" && bindingHandoffDir) {
          mergedDeviceAddr.handoff_direction = bindingHandoffDir;
        }
        mergedDeviceAddr.depth = Math.max(1, Number(bindingDepth) || 1);

        const nextStation = hasStation
          ? {
              code:
                selectedArr.length === 1 && stationCode.trim()
                  ? stationCode.trim()
                  : `ST-${resolvedCode}`,
              ...(resolvedAreaId ? { area_id: resolvedAreaId } : {}),
              station_type: stationType || "HANDOFF",
              carry_mode: stationCarryMode || "CARRY_LOAD",
              capacity: Math.max(1, Number(stationCapacity) || 1),
            }
          : null;

        const nextBinding = hasBinding
          ? {
              location_code:
                selectedArr.length === 1 && bindingLocCode.trim()
                  ? bindingLocCode.trim()
                  : resolvedCode,
              ...(resolvedAreaId ? { area_id: resolvedAreaId } : {}),
              location_type: bindingLocType,
              binding_type: bindingType,
              physical_slot_ref:
                selectedArr.length === 1 && bindingSlotRef.trim()
                  ? bindingSlotRef.trim()
                  : resolvedCode,
              station_code: bindingStationCode || nextStation?.code || undefined,
              lane_code: bindingLaneCode.trim() || null,
              depth_index: Math.max(1, Number(bindingDepth) || 1),
              max_weight_kg: bindingMaxWeight.trim() ? Number(bindingMaxWeight.trim()) : null,
              device_address: Object.keys(mergedDeviceAddr).length > 0 ? mergedDeviceAddr : null,
              ...(existing?.wcs?.binding?.extra_access_points?.length
                ? { extra_access_points: existing.wcs.binding.extra_access_points }
                : {}),
            }
          : null;

        const nextDirs = shouldOverwriteDirs
          ? { ...posDirections }
          : existing?.directions || { up: false, right: false, down: false, left: false };

        next[fullKey] = {
          key: fullKey,
          regionId: resolvedAreaId,
          nodeType: currentIsFloorLayer ? "FLOOR" : "TOWER",
          pointType: cellPointType,
          name: nextBinding?.location_code || resolvedCode,
          code: resolvedCode,
          qrCode: nextBinding?.physical_slot_ref || "",
          value: nextStation?.code || "",
          areaType,
          directions: nextDirs,
          imgName: getSelectedTileName(nextDirs, areaType),
          isNew: false,
          cellKeys: [cell],
          nodeId: existing?.nodeId,
          x: (currentSubMap.origin_x_mm || 0) + c * cellMM,
          y: (currentSubMap.origin_y_mm || 0) + r * cellMM,
          z: zMM,
          wcs: {
            point_type: cellPointType,
            heading_deg: Number(cellHeading) || 0,
            is_enabled: cellEnabled,
            station: nextStation,
            binding: nextBinding,
          },
        };
      });
      return next;
    });

    setHasLayoutDirty(true);
    notify.success(`Đã cập nhật ${selectedCells.size} ô (bấm Lưu để ghi lên WCS).`);
  };

  const handleReassignAreaOnly = () => {
    if (!isDraftVersion || !currentSubMap || selectedCells.size === 0) return;
    if (!cellAreaId) {
      notify.warning("Vui lòng chọn Khu vận hành mới trước khi đổi.");
      return;
    }
    const targetArea = areaById.get(cellAreaId);
    const towerCode =
      (typeof targetArea?.attributes?.tower_code === "string" && targetArea.attributes.tower_code) ||
      (targetArea?.code?.toUpperCase().startsWith("TOWER-")
        ? targetArea.code.slice(6).toUpperCase()
        : "");
    const prefix = `map_${currentSubMap.id}:`;
    let updatedCount = 0;

    setCanvasNodes((prev) => {
      const next = { ...prev };
      selectedCells.forEach((cell) => {
        const fullKey = `${prefix}${cell}`;
        const existing = next[fullKey];
        if (!existing) return;
        updatedCount++;
        const nextStation = existing.wcs?.station
          ? { ...existing.wcs.station, area_id: cellAreaId }
          : existing.wcs?.station ?? null;
        const nextBinding = existing.wcs?.binding
          ? {
              ...existing.wcs.binding,
              area_id: cellAreaId,
              device_address: (() => {
                const addr = { ...(existing.wcs.binding.device_address || {}) };
                if (towerCode) addr.tower = towerCode;
                else delete addr.tower;
                return Object.keys(addr).length > 0 ? addr : null;
              })(),
            }
          : existing.wcs?.binding ?? null;

        next[fullKey] = {
          ...existing,
          regionId: cellAreaId,
          wcs: existing.wcs
            ? {
                ...existing.wcs,
                station: nextStation,
                binding: nextBinding,
              }
            : existing.wcs,
        };
      });
      return next;
    });

    if (updatedCount > 0) {
      setHasLayoutDirty(true);
      notify.success(
        `Đã chuyển ${updatedCount} ô sang khu "${targetArea?.code || cellAreaId}" (giữ nguyên loại ô & hướng đi; bấm Lưu để ghi lên WCS).`,
      );
    } else {
      notify.warning("Các ô đang chọn chưa có node nào trên bản đồ.");
    }
  };

  const handleClearSelectedCells = () => {
    if (!isDraftVersion || !currentSubMap || selectedCells.size === 0) return;
    const prefix = `map_${currentSubMap.id}:`;
    setCanvasNodes((prev) => {
      const next = { ...prev };
      selectedCells.forEach((cell) => delete next[`${prefix}${cell}`]);
      return next;
    });
    setHasLayoutDirty(true);
  };

  const handleSaveFloorLayout = async () => {
    if (!currentSubMap || !wcsSnapshot) return;
    if (!isDraftVersion) {
      notify.warning("Chỉ có thể lưu bản đồ ở phiên bản DRAFT.");
      return;
    }
    setIsSaving(true);
    try {
      const existingEdges = wcsSnapshot.edges.filter((e) => e.sub_map_id === currentSubMap.id);
      const existingNodes = wcsSnapshot.nodes.filter((n) => n.sub_map_id === currentSubMap.id);
      const payload = serializeSubMapLayout(currentSubMap, savedNodes, existingEdges, existingNodes);
      const res = await saveWcsSubMapLayout(currentSubMap.id, payload);
      if (!res.ok) {
        notify.error(res.error);
        return;
      }
      notify.success(
        `Đã lưu tầng ${currentSubMap.code} (${payload.nodes.length} node, ${payload.edges.length} cạnh, ${payload.stations.length} trạm, ${payload.bindings.length} vị trí).`,
      );
      setHasLayoutDirty(false);
      setEditingId(null);
      setSelectedCells(new Set());
      refreshFloor();
    } finally {
      setIsSaving(false);
    }
  };

  const handleFooterSave = () => {
    if (activeTab === "grid") return handleSaveLayer();
    return handleSaveFloorLayout();
  };

  const handleFooterCancel = () => {
    discardUnsaved();
    setSelectedCells(new Set());
  };

  const stationLabelById = useMemo(() => {
    const map = new Map<string, string>();
    (wcsSnapshot?.stations || []).forEach((s) => {
      const sm = wcsSubMaps.find((m) => m.id === s.sub_map_id);
      map.set(s.id, sm ? `${s.code} (${sm.code})` : s.code);
    });
    return map;
  }, [wcsSnapshot, wcsSubMaps]);

  const stationSelectOptions = useMemo(
    () =>
      (wcsSnapshot?.stations || []).map((s) => ({
        value: s.id,
        label: `${stationLabelById.get(s.id) || s.code} · ${s.station_type}`,
      })),
    [wcsSnapshot, stationLabelById],
  );

  return (
    <ModalThemeProvider>
      <div className="flex flex-col bg-white rounded-[20px] min-h-full h-full font-inter relative overflow-y-auto lg:overflow-hidden">
        {isLoading && (
          <div className="absolute inset-0 z-[2000] flex items-center justify-center bg-white/70 backdrop-blur-[2px]">
            <LoadingComponent />
          </div>
        )}

        {/* TOP HEADER BAR (matching manual-snoul: Title + Version + Floor Selector + Copy button) */}
        <div className="flex flex-wrap justify-between items-center gap-3 py-[14px] px-[15px] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => router.push("/warehouse")}
              className="flex items-center justify-center w-8 h-8 rounded-full hover:bg-gray-100 text-[#141416] hover:text-[#076EB8] transition-colors cursor-pointer shrink-0"
              title="Quay lại danh sách kho"
            >
              <ArrowLeftOutlined className="text-[16px]" />
            </button>
            <p className="text-[16px] font-medium text-[#141416] truncate">
              Thiết lập cấu hình kho{displayWarehouseName ? `: ${displayWarehouseName}` : ""}
            </p>
            {hasLayoutDirty && isDraftVersion && (
              <Tag color="orange" className="!m-0">Chưa lưu</Tag>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* WCS Version selector + quick actions */}
            <Select
              size="middle"
              style={{ width: 145, height: 35 }}
              placeholder="Phiên bản"
              value={currentVersionId || undefined}
              onChange={(val) => setCurrentVersionId(val)}
              options={wcsVersions.map((v) => ({
                value: v.id,
                label: `v${v.revision} · ${v.status}`,
              }))}
            />
            <Tooltip title="Tạo bản nháp (DRAFT) mới">
              <Button
                style={{ height: 35, borderRadius: 8 }}
                icon={<PlusOutlined />}
                loading={actionLoading === "draft"}
                onClick={handleCreateDraft}
              >
                Nháp
              </Button>
            </Tooltip>
            {currentVersionId && (
              <Tooltip title="Nhân bản phiên bản đang xem thành bản nháp (DRAFT) mới">
                <Button
                  style={{ height: 35, borderRadius: 8 }}
                  icon={<CopyOutlined />}
                  loading={actionLoading === "clone-draft"}
                  onClick={handleCloneToDraft}
                >
                  Clone
                </Button>
              </Tooltip>
            )}
            <Tooltip title="Kiểm tra hợp lệ bản đồ">
              <Button
                style={{ height: 35, borderRadius: 8 }}
                icon={<CheckCircleOutlined />}
                disabled={!currentVersionId}
                loading={actionLoading === "validate"}
                onClick={handleValidate}
              />
            </Tooltip>
            <Tooltip title="Xuất bản (Publish)">
              <Button
                style={{ height: 35, borderRadius: 8 }}
                icon={<CloudUploadOutlined />}
                disabled={!currentVersionId || !isDraftVersion}
                loading={actionLoading === "publish"}
                onClick={handlePublish}
              >
                Xuất bản
              </Button>
            </Tooltip>
            <Tooltip title="Export danh mục vị trí cho WMS">
              <Button
                style={{ height: 35, borderRadius: 8 }}
                icon={<ExportOutlined />}
                disabled={!currentVersionId}
                loading={actionLoading === "export"}
                onClick={handleExportLocations}
              />
            </Tooltip>
            <Tooltip title="Mở Giám sát & Giả lập chạy lệnh">
              <Button
                style={{ height: 35, borderRadius: 8, borderColor: "#059669", color: "#059669" }}
                icon={<PlayCircleOutlined />}
                onClick={() => router.push(`/warehouse/${id}/view`)}
              >
                Giám sát
              </Button>
            </Tooltip>

            <span className="text-gray-300">|</span>

            {/* Floor Selector Dropdown (exact manual-snoul style!) */}
            <ConfigProvider
              theme={{
                components: {
                  Select: { colorText: "#076EB8" },
                },
              }}
            >
              <CustomSelect
                value={currentMapScopeId || undefined}
                placeholder="Chọn tầng / lớp"
                onChange={(val: string) => {
                  setCurrentMapScopeId(val);
                  setEditingId(null);
                  setSelectedCells(new Set());
                }}
                options={wcsSubMaps.map((sm) => ({
                  value: sm.id,
                  label: sm.attributes?.label || `${isFloorLayer(sm) ? "Mặt sàn" : `Tầng ${sm.floor_no}`} (${sm.code})`,
                }))}
                style={{
                  width: 210,
                  height: 35,
                  border: "0.5px solid #076EB8",
                  color: "#076EB8",
                  borderRadius: "8px",
                }}
              />
            </ConfigProvider>

            {/* Copy Floor Button (exact manual-snoul style!) */}
            <Button
              disabled={!isDraftVersion || wcsSubMaps.length < 2 || !currentSubMap}
              onClick={() => setCopyModalVisible(true)}
              icon={<CopyOutlined />}
              style={{
                height: 35,
                borderRadius: 8,
                border: "0.5px solid #076EB8",
                backgroundColor: "#076EB8",
              }}
              type="primary"
            >
              Sao chép
            </Button>
          </div>
        </div>

        {/* MAIN SPLIT LAYOUT (matching manual-snoul) */}
        <div className="flex flex-col lg:flex-row flex-1 min-h-0 border-t-[0.5px] border-[#D9D9D9]">
          {/* LEFT SIDEBAR */}
          <div className="flex flex-col border-b lg:border-b-0 lg:border-r border-[#D9D9D9] pt-[12px] px-[15px] w-full lg:w-[460px] shrink-0 gap-[12px] relative h-auto lg:h-full overflow-hidden">
            {/* Segmented Tabs (matching manual-snoul rounded pills) */}
            <ConfigProvider
              theme={{
                components: {
                  Segmented: {
                    trackBg: "#fff",
                    itemColor: "#076EB8",
                    itemHoverBg: "#EAF6FF",
                    itemHoverColor: "#076EB8",
                    itemActiveBg: "#D2E9FF",
                    itemSelectedBg: "#076EB8",
                    itemSelectedColor: "white",
                    colorPrimaryBorder: "#076EB8",
                    controlHeight: 35,
                  },
                },
              }}
            >
              <Segmented
                size="middle"
                shape="round"
                value={sidebarTab}
                onChange={(val) => {
                  const nextTab = val as "grid" | "area" | "traffic" | "position";
                  setEditingId(null);
                  setSelectedCells(new Set());
                  setSidebarTab(nextTab);
                  setActiveTab(nextTab === "traffic" ? "position" : (nextTab as TabKey));
                }}
                options={[
                  { value: "grid", label: "Tầng" },
                  { value: "area", label: "Vẽ ô" },
                  { value: "traffic", label: "Luật GT" },
                  { value: "position", label: "Vị trí" },
                ]}
                block
                style={{ border: "0.5px solid #076EB8", padding: 0, fontSize: 13 }}
                className="!h-[35px] shrink-0"
              />
            </ConfigProvider>

            {/* Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-hidden">
              <OverlayScrollbarsComponent
                defer
                options={{ scrollbars: { autoHide: "leave", autoHideDelay: 400 } }}
                style={{ height: "100%" }}
              >
                <div className="pb-4 pr-1 space-y-3">
                  {/* TAB 1: TẦNG (Quản lý từng tầng / Mặt sàn) */}
                  {sidebarTab === "grid" && (
                    <div className="space-y-3">
                      <div
                        className="p-3 rounded-[8px] bg-white space-y-2.5"
                        style={{
                          border: "0.5px solid #076EB8",
                          boxShadow: "0px 4px 4px 0px rgba(0, 0, 0, 0.05)",
                        }}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[14px] font-medium text-[#076EB8]">
                            Thông tin tầng / lớp
                          </span>
                          {isDraftVersion && (
                            <Space size={4}>
                              <Button
                                size="small"
                                type="link"
                                className="!px-1 !text-[#059669]"
                                onClick={() => prepareNewLayerForm("FLOOR")}
                              >
                                + Mặt sàn
                              </Button>
                              <Button
                                size="small"
                                type="link"
                                className="!px-1"
                                onClick={() => prepareNewLayerForm("LEVEL")}
                              >
                                + Tầng mới
                              </Button>
                            </Space>
                          )}
                        </div>

                        <FormRow label="Loại lớp">
                          <Segmented
                            size="small"
                            block
                            disabled={!isDraftVersion}
                            value={layerForm.layerKind}
                            onChange={(v) =>
                              setLayerForm((p) => ({ ...p, layerKind: v as "FLOOR" | "LEVEL" }))
                            }
                            options={[
                              { value: "FLOOR", label: "Mặt sàn (Floor)" },
                              { value: "LEVEL", label: "Tầng (Level)" },
                            ]}
                          />
                        </FormRow>
                        <FormRow label="Mã tầng" required>
                          <CustomInput
                            disabled={!isDraftVersion}
                            className="!h-[35px] !rounded-[8px]"
                            value={layerForm.code}
                            onChange={(e) => setLayerForm((p) => ({ ...p, code: e.target.value }))}
                            placeholder="VD: FLOOR-01 hoặc L01"
                          />
                        </FormRow>
                        <FormRow label="Tên tầng">
                          <CustomInput
                            disabled={!isDraftVersion}
                            className="!h-[35px] !rounded-[8px]"
                            value={layerForm.label}
                            onChange={(e) => setLayerForm((p) => ({ ...p, label: e.target.value }))}
                            placeholder="VD: Mặt sàn / Tầng 1"
                          />
                        </FormRow>
                        <FormRow label="Số hàng × cột">
                          <div className="flex gap-2">
                            <Input
                              type="number"
                              min={1}
                              max={200}
                              disabled={!isDraftVersion}
                              value={layerForm.rows}
                              onChange={(e) =>
                                setLayerForm((p) => ({
                                  ...p,
                                  rows: Math.max(1, Number(e.target.value) || 1),
                                }))
                              }
                              addonBefore="H"
                            />
                            <Input
                              type="number"
                              min={1}
                              max={200}
                              disabled={!isDraftVersion}
                              value={layerForm.cols}
                              onChange={(e) =>
                                setLayerForm((p) => ({
                                  ...p,
                                  cols: Math.max(1, Number(e.target.value) || 1),
                                }))
                              }
                              addonBefore="C"
                            />
                          </div>
                        </FormRow>
                        <FormRow label="Tầng / Ô (mm)">
                          <div className="flex gap-2">
                            <Input
                              type="number"
                              min={1}
                              disabled={!isDraftVersion}
                              value={layerForm.floor_no}
                              onChange={(e) =>
                                setLayerForm((p) => ({
                                  ...p,
                                  floor_no: Math.max(1, Number(e.target.value) || 1),
                                }))
                              }
                              addonBefore="T"
                            />
                            <Input
                              type="number"
                              min={100}
                              step={100}
                              disabled={!isDraftVersion}
                              value={layerForm.cell_mm}
                              onChange={(e) =>
                                setLayerForm((p) => ({
                                  ...p,
                                  cell_mm: Math.max(100, Number(e.target.value) || 1200),
                                }))
                              }
                              addonAfter="mm"
                            />
                          </div>
                        </FormRow>
                        <FormRow label="Hệ tọa độ">
                          <Select
                            disabled={!isDraftVersion}
                            className="w-full"
                            value={layerForm.coordinate_system}
                            onChange={(v) => setLayerForm((p) => ({ ...p, coordinate_system: v }))}
                            options={COORD_SYSTEM_OPTIONS}
                          />
                        </FormRow>
                      </div>

                      <div className="text-[13px] font-medium text-[#374151]">
                        Danh sách tầng ({wcsSubMaps.length})
                      </div>
                      <div className="space-y-2">
                        {wcsSubMaps.map((sm) => {
                          const spec = getSubMapGridSpec(sm);
                          const isFloor = isFloorLayer(sm);
                          const isCurrent = sm.id === currentMapScopeId;
                          return (
                            <div
                              key={sm.id}
                              onClick={() => setCurrentMapScopeId(sm.id)}
                              className={`p-2.5 rounded-[8px] border cursor-pointer flex items-center justify-between gap-2 ${
                                isCurrent
                                  ? "border-[#076EB8] bg-[#EAF6FF]"
                                  : "border-[#e5e7eb] bg-white hover:border-[#076EB8]/50"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <Tag color={isFloor ? "green" : "blue"} className="!m-0 !text-[10px]">
                                    {isFloor ? "Mặt sàn" : `Tầng ${sm.floor_no}`}
                                  </Tag>
                                  <span className="text-[13px] font-medium text-[#076EB8] truncate">
                                    {sm.attributes?.label || sm.code}
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#6b7280] mt-0.5">
                                  {sm.code} · {spec.rows}×{spec.cols} ({spec.cellMM}mm)
                                </div>
                              </div>
                              {isDraftVersion && (
                                <Button
                                  size="small"
                                  type="text"
                                  danger
                                  icon={<DeleteOutlined />}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteLayer(sm.id, sm.code);
                                  }}
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Collapsible Cross-Floor Links */}
                      <Collapse
                        size="small"
                        expandIcon={({ isActive }) => (
                          <DownOutlined rotate={isActive ? -180 : 0} style={{ fontSize: 11 }} />
                        )}
                        items={[
                          {
                            key: "links",
                            label: (
                              <span className="text-[12px] font-medium text-[#076EB8] flex items-center gap-1.5">
                                <LinkOutlined />
                                Liên kết giữa các tầng ({wcsSnapshot?.topology_links.length || 0})
                              </span>
                            ),
                            children: (
                              <div className="space-y-2">
                                {isDraftVersion && (
                                  <div className="space-y-1.5">
                                    <Select
                                      size="small"
                                      showSearch
                                      optionFilterProp="label"
                                      className="w-full"
                                      placeholder="Trạm đi"
                                      value={linkForm.from_station_id || undefined}
                                      onChange={(v) =>
                                        setLinkForm((p) => ({ ...p, from_station_id: v }))
                                      }
                                      options={stationSelectOptions}
                                    />
                                    <Select
                                      size="small"
                                      showSearch
                                      optionFilterProp="label"
                                      className="w-full"
                                      placeholder="Trạm đến"
                                      value={linkForm.to_station_id || undefined}
                                      onChange={(v) =>
                                        setLinkForm((p) => ({ ...p, to_station_id: v }))
                                      }
                                      options={stationSelectOptions}
                                    />
                                    <div className="flex gap-1.5">
                                      <Select
                                        size="small"
                                        className="flex-1"
                                        value={linkForm.link_type}
                                        onChange={(v) =>
                                          setLinkForm((p) => ({ ...p, link_type: v }))
                                        }
                                        options={LINK_TYPE_OPTIONS}
                                      />
                                      <Button
                                        size="small"
                                        type="primary"
                                        onClick={handleAddTopologyLink}
                                        className="!bg-[#076EB8]"
                                      >
                                        Nối
                                      </Button>
                                    </div>
                                  </div>
                                )}
                                <div className="space-y-1 max-h-[140px] overflow-y-auto">
                                  {(wcsSnapshot?.topology_links || []).map((lk) => (
                                    <div
                                      key={lk.id}
                                      className="px-2 py-1 rounded border border-gray-100 bg-[#fafcff] flex items-center justify-between gap-1 text-[11px]"
                                    >
                                      <span className="truncate text-[#374151]">
                                        <b>{stationLabelById.get(lk.from_station_id) || lk.from_station_id}</b>{" "}
                                        {lk.bidirectional ? "⇄" : "→"}{" "}
                                        <b>{stationLabelById.get(lk.to_station_id) || lk.to_station_id}</b>
                                      </span>
                                      {isDraftVersion && (
                                        <Button
                                          size="small"
                                          type="text"
                                          danger
                                          icon={<DeleteOutlined />}
                                          onClick={() => handleDeleteTopologyLink(lk.id)}
                                        />
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ),
                          },
                        ]}
                      />
                    </div>
                  )}

                  {/* TAB 2: BẢNG CỌ VẼ Ô TRỰC TIẾP (không lưu "Khu vực ảo" vào DB) */}
                  {sidebarTab === "area" && (
                    <div
                      className="flex flex-col gap-3 bg-white p-3.5 rounded-[8px]"
                      style={{
                        border: "0.5px solid #076EB8",
                        boxShadow: "0px 4px 4px 0px rgba(0, 0, 0, 0.05)",
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[13px] font-semibold text-[#076EB8]">
                          Cọ vẽ nhanh lên mặt cắt tầng
                        </span>
                        <Tag color="blue" style={{ margin: 0 }}>
                          {currentFloorSummary.total} node
                        </Tag>
                      </div>

                      <FormRow label="1. Khu vận hành" required>
                        <div className="flex items-center gap-1.5 w-full">
                          <Select
                            disabled={!isDraftVersion}
                            className="flex-1 min-w-0"
                            placeholder="Chọn khu (VD: TOWER-M1, FLOOR-AMR)"
                            value={brushAreaId || currentSubMap?.area_id || undefined}
                            onChange={(v) => setBrushAreaId(v)}
                            options={wcsAreas.map((a) => ({
                              value: a.id,
                              label: `${a.code} · ${a.name} (${a.area_type})`,
                            }))}
                          />
                          <Tooltip title="Thêm / Quản lý Khu vận hành">
                            <Button
                              icon={<PlusOutlined />}
                              onClick={() => setAreasModalOpen(true)}
                            />
                          </Tooltip>
                        </div>
                      </FormRow>

                      <div className="space-y-1.5">
                        <span className="text-[12px] font-medium text-[#374151]">
                          2. Chọn mẫu tô ô (quét chọn ô trên bản đồ rồi bấm Áp dụng):
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {ZONE_TYPE_PRESETS.map((preset) => {
                            const active = activeBrushKey === preset.key;
                            const shortName = preset.label.split("(")[0].trim();
                            return (
                              <button
                                key={preset.key}
                                type="button"
                                disabled={!isDraftVersion}
                                onClick={() => setActiveBrushKey(preset.key)}
                                className={`flex items-center gap-2 px-2.5 py-2 rounded-[8px] border text-left transition-all cursor-pointer ${
                                  active
                                    ? "border-[#076EB8] bg-[#EAF6FF] text-[#076EB8] font-medium"
                                    : "border-[#e2e8f0] bg-white text-[#334155] hover:border-[#94a3b8]"
                                } ${!isDraftVersion ? "opacity-60 cursor-not-allowed" : ""}`}
                              >
                                <img
                                  src={`/svgMap/${preset.icon}`}
                                  alt={shortName}
                                  className="w-5 h-5 shrink-0"
                                />
                                <div className="min-w-0 flex flex-col">
                                  <span className="text-[12px] leading-tight truncate">
                                    {shortName}
                                  </span>
                                  <span className="text-[10px] text-gray-500 leading-tight truncate">
                                    {preset.pointType}
                                    {preset.locationType ? ` · ${preset.locationType}` : ""}
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            disabled={!isDraftVersion}
                            onClick={() => setActiveBrushKey("ERASE")}
                            className={`flex items-center gap-2 px-2.5 py-2 rounded-[8px] border text-left transition-all cursor-pointer ${
                              activeBrushKey === "ERASE"
                                ? "border-red-500 bg-red-50 text-red-600 font-medium"
                                : "border-[#e2e8f0] bg-white text-[#334155] hover:border-red-300"
                            } ${!isDraftVersion ? "opacity-60 cursor-not-allowed" : ""}`}
                          >
                            <DeleteOutlined className="text-[16px] shrink-0" />
                            <div className="min-w-0 flex flex-col">
                              <span className="text-[12px] leading-tight">Tẩy ô</span>
                              <span className="text-[10px] text-gray-500 leading-tight">
                                Xóa node đã chọn
                              </span>
                            </div>
                          </button>
                        </div>
                      </div>

                      {isDraftVersion && currentSubMap && (
                        <div className="flex flex-col gap-2 pt-1 border-t border-[#e5e7eb]">
                          <div className="flex items-center justify-between text-[12px] text-gray-600">
                            <span>Đang chọn trên lưới: <strong>{selectedCells.size}</strong> ô</span>
                            {selectedCells.size > 0 && (
                              <Button
                                size="small"
                                type="link"
                                onClick={() => setSelectedCells(new Set())}
                                className="!p-0"
                              >
                                Bỏ chọn
                              </Button>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              type="primary"
                              danger={activeBrushKey === "ERASE"}
                              disabled={selectedCells.size === 0}
                              onClick={handleApplyBrush}
                              className="flex-1"
                              style={activeBrushKey === "ERASE" ? undefined : { background: "#076EB8" }}
                            >
                              {activeBrushKey === "ERASE"
                                ? `Xóa ${selectedCells.size} ô đã chọn`
                                : `Tô ${selectedCells.size} ô đã chọn`}
                            </Button>
                            <Button size="middle" onClick={handleAutoConnectEdges}>
                              Tự nối Edge
                            </Button>
                          </div>
                        </div>
                      )}

                      <div className="pt-2 border-t border-[#e5e7eb] space-y-1.5">
                        <span className="text-[11px] font-medium text-gray-500">
                          Thống kê tầng {currentSubMap?.code || ""}: {currentFloorSummary.stations} trạm · {currentFloorSummary.bindings} vị trí WMS
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {Object.entries(currentFloorSummary.byPointType).map(([pt, cnt]) => (
                            <Tag key={pt} style={{ fontSize: 10, margin: 0 }}>
                              {pt}: {cnt}
                            </Tag>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 3: LUẬT GIAO THÔNG (wcs.traffic_zones) */}
                  {sidebarTab === "traffic" && (
                    <div className="flex flex-col gap-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[13px] font-semibold text-[#076EB8]">
                          Vùng luật giao thông (Traffic Zones)
                        </span>
                        <Tag color="blue" style={{ margin: 0 }}>
                          {(wcsSnapshot?.traffic_zones || []).filter(
                            (z) => !z.sub_map_id || z.sub_map_id === currentSubMap?.id,
                          ).length}
                        </Tag>
                      </div>
                      <p className="text-[12px] text-gray-500 -mt-1.5">
                        Đặt giới hạn số xe, khóa cửa an toàn hoặc vùng cấm lên các Node đã vẽ (1 Node có thể thuộc nhiều Traffic Zone).
                      </p>

                      {(wcsSnapshot?.traffic_zones || [])
                        .filter((z) => !z.sub_map_id || z.sub_map_id === currentSubMap?.id)
                        .map((tz) => (
                          <div
                            key={tz.id}
                            className="bg-white rounded-[8px] px-3 py-2 flex items-center justify-between gap-2"
                            style={{ border: "0.5px solid #cbd5e1" }}
                          >
                            <div
                              className="flex flex-col min-w-0 cursor-pointer"
                              onClick={() => {
                                if (!isDraftVersion) return;
                                setTzForm({
                                  code: tz.code,
                                  zone_type: tz.zone_type,
                                  max_devices: tz.max_devices,
                                  node_codes: tz.node_codes || [],
                                  is_locked: tz.is_locked,
                                });
                              }}
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="text-[13px] font-medium text-[#1e293b] truncate">
                                  {tz.code}
                                </span>
                                <Tag
                                  color={tz.is_locked ? "red" : "geekblue"}
                                  style={{ fontSize: 10, lineHeight: "16px", margin: 0 }}
                                >
                                  {tz.zone_type}
                                </Tag>
                              </div>
                              <span className="text-[11px] text-gray-500">
                                Tối đa {tz.max_devices} xe · {(tz.node_codes || []).length} node
                                {tz.is_locked ? " · Đang khóa" : ""}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {wcsVersions.find((v) => v.id === currentVersionId)?.status !== "RETIRED" && (
                                <Tooltip
                                  title={
                                    tz.is_locked
                                      ? "Mở khóa vùng (runtime)"
                                      : "Khóa khẩn cấp vùng (runtime)"
                                  }
                                >
                                  <Switch
                                    size="small"
                                    checked={tz.is_locked}
                                    loading={actionLoading === `lock-tz-${tz.id}`}
                                    onChange={(checked) =>
                                      handleToggleTrafficZoneLock(tz.id, checked)
                                    }
                                  />
                                </Tooltip>
                              )}
                              {isDraftVersion && (
                                <Button
                                  size="small"
                                  danger
                                  type="text"
                                  icon={<DeleteOutlined />}
                                  loading={actionLoading === `del-tz-${tz.id}`}
                                  onClick={() => handleDeleteTrafficZone(tz.id, tz.code)}
                                />
                              )}
                            </div>
                          </div>
                        ))}

                      {isDraftVersion && currentSubMap && (
                        <div
                          className="bg-white rounded-[8px] p-3 flex flex-col gap-2.5"
                          style={{
                            border: "0.5px solid #076EB8",
                            boxShadow: "0px 4px 4px 0px rgba(0, 0, 0, 0.05)",
                          }}
                        >
                          <span className="text-[13px] font-medium text-[#076EB8]">
                            Tạo / Cập nhật Traffic Zone
                          </span>
                          <FormRow label="Mã vùng" required>
                            <CustomInput
                              className="!h-[34px] !text-[13px] !rounded-[8px]"
                              placeholder="VD: TZ-CROSS-01"
                              value={tzForm.code}
                              onChange={(e) =>
                                setTzForm((p) => ({ ...p, code: e.target.value }))
                              }
                            />
                          </FormRow>
                          <FormRow label="Loại luật" required>
                            <Select
                              className="w-full"
                              value={tzForm.zone_type}
                              onChange={(v) =>
                                setTzForm((p) => ({
                                  ...p,
                                  zone_type: v,
                                  max_devices:
                                    v === "NO_ENTRY"
                                      ? 0
                                      : v === "EXCLUSIVE"
                                        ? 1
                                        : Math.max(1, p.max_devices || 1),
                                }))
                              }
                              options={TRAFFIC_ZONE_TYPE_OPTIONS}
                            />
                          </FormRow>
                          <FormRow label="Số xe tối đa">
                            <div className="flex items-center justify-between gap-2">
                              <Input
                                type="number"
                                min={tzForm.zone_type === "NO_ENTRY" ? 0 : 1}
                                disabled={
                                  tzForm.zone_type === "NO_ENTRY" ||
                                  tzForm.zone_type === "EXCLUSIVE"
                                }
                                style={{ width: 90 }}
                                value={tzForm.max_devices}
                                onChange={(e) =>
                                  setTzForm((p) => ({
                                    ...p,
                                    max_devices: Math.max(1, Number(e.target.value) || 1),
                                  }))
                                }
                              />
                              <div className="flex items-center gap-1.5 text-[12px] text-gray-600">
                                <span>Khóa vùng</span>
                                <Switch
                                  size="small"
                                  checked={tzForm.is_locked}
                                  onChange={(v) => setTzForm((p) => ({ ...p, is_locked: v }))}
                                />
                              </div>
                            </div>
                          </FormRow>
                          <FormRow label="Node áp dụng">
                            <div className="flex flex-col gap-1.5">
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[12px] text-gray-500">
                                  Đã gán: {tzForm.node_codes.length} node
                                </span>
                                <Button
                                  size="small"
                                  disabled={selectedCells.size === 0}
                                  onClick={handlePickCellsForTrafficZone}
                                >
                                  + Lấy từ {selectedCells.size} ô đang chọn
                                </Button>
                              </div>
                              {tzForm.node_codes.length > 0 && (
                                <div className="flex flex-wrap gap-1 max-h-[84px] overflow-y-auto">
                                  {tzForm.node_codes.map((nc) => (
                                    <Tag
                                      key={nc}
                                      closable
                                      onClose={() =>
                                        setTzForm((p) => ({
                                          ...p,
                                          node_codes: p.node_codes.filter((c) => c !== nc),
                                        }))
                                      }
                                      style={{ fontSize: 10, margin: 0 }}
                                    >
                                      {nc}
                                    </Tag>
                                  ))}
                                </div>
                              )}
                            </div>
                          </FormRow>
                          <Button
                            type="primary"
                            loading={actionLoading === "save-tz"}
                            onClick={handleSaveTrafficZone}
                            style={{ background: "#076EB8" }}
                          >
                            Lưu Traffic Zone
                          </Button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 4: VỊ TRÍ (matching manual-snoul) */}
                  {sidebarTab === "position" && (
                    <div
                      className="flex flex-col gap-3 bg-white p-4 rounded-[8px]"
                      style={{
                        border: "0.5px solid #076EB8",
                        boxShadow: "0px 4px 4px 0px rgba(0, 0, 0, 0.05)",
                      }}
                    >
                      <span className="text-[14px] font-semibold text-[#076EB8]">
                        Cấu hình vị trí và hướng di chuyển
                      </span>

                      <FormRow label="Vị trí" required>
                        <SelectedCellsTags
                          cells={Array.from(selectedCells)}
                          floorNo={currentSubMap?.floor_no || 1}
                          canRemove={isDraftVersion}
                          onRemove={(cell) => {
                            const next = new Set(selectedCells);
                            next.delete(cell);
                            setSelectedCells(next);
                          }}
                        />
                      </FormRow>

                      <FormRow label="Loại điểm" required>
                        <Select
                          disabled={!isDraftVersion || selectedCells.size === 0}
                          className="w-full"
                          value={cellPointType}
                          onChange={setCellPointType}
                          options={POINT_TYPE_OPTIONS}
                        />
                      </FormRow>

                      <FormRow label="Mã node">
                        <CustomInput
                          disabled={!isDraftVersion || !isSingleSelect}
                          className="!h-[35px] !rounded-[8px]"
                          value={cellCode}
                          onChange={(e) => setCellCode(e.target.value)}
                          placeholder={
                            selectedCells.size > 1
                              ? "Tự sinh theo tọa độ từng ô"
                              : "VD: F-A-01 hoặc M1-A-L01-D1"
                          }
                        />
                      </FormRow>

                      <FormRow label="Khu vận hành">
                        <div className="flex flex-col gap-1.5 w-full">
                          <div className="flex items-center gap-1.5 w-full">
                            <Select
                              disabled={!isDraftVersion || selectedCells.size === 0}
                              className="flex-1 min-w-0"
                              placeholder="Chọn khu (TOWER-M1, FLOOR-AMR...)"
                              value={cellAreaId || undefined}
                              onChange={(v) => setCellAreaId(v || "")}
                              options={wcsAreas.map((a) => ({
                                value: a.id,
                                label: `${a.code} · ${a.name} (${a.area_type})`,
                              }))}
                            />
                            <Tooltip title="Thêm / Quản lý Khu vận hành">
                              <Button
                                icon={<PlusOutlined />}
                                onClick={() => setAreasModalOpen(true)}
                              />
                            </Tooltip>
                          </div>
                          {isDraftVersion && selectedCells.size > 0 && cellAreaId && (
                            <Button
                              size="small"
                              onClick={handleReassignAreaOnly}
                              className="!text-[11px] self-start"
                            >
                              Chỉ đổi Khu vận hành cho {selectedCells.size} ô (giữ nguyên loại ô)
                            </Button>
                          )}
                        </div>
                      </FormRow>

                      <FormRow label="Hướng đi tiếp">
                        <div className="flex flex-col gap-1.5">
                          <Select
                            disabled={
                              !isDraftVersion ||
                              selectedCells.size === 0 ||
                              (selectedCells.size > 1 && !applyDirsToMulti)
                            }
                            mode="multiple"
                            className="w-full"
                            placeholder="Không có hướng đi tiếp"
                            value={Object.entries(posDirections)
                              .filter(([, v]) => v)
                              .map(([k]) => k)}
                            options={[
                              { value: "up", label: "Trên ↑" },
                              { value: "right", label: "Phải →" },
                              { value: "down", label: "Dưới ↓" },
                              { value: "left", label: "Trái ←" },
                            ]}
                            onChange={(values: string[]) =>
                              setPosDirections({
                                up: values.includes("up"),
                                right: values.includes("right"),
                                down: values.includes("down"),
                                left: values.includes("left"),
                              })
                            }
                          />
                          {selectedCells.size > 1 && isDraftVersion && (
                            <Checkbox
                              checked={applyDirsToMulti}
                              onChange={(e) => setApplyDirsToMulti(e.target.checked)}
                              className="!text-[11px] text-gray-500"
                            >
                              Áp dụng hướng đi này cho cả {selectedCells.size} ô đang chọn
                            </Checkbox>
                          )}
                        </div>
                      </FormRow>

                      <div className="flex items-center justify-between pt-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] text-[#374151]">Hình ảnh:</span>
                          <img
                            className="w-11 h-11 border rounded bg-white p-0.5"
                            src={`/svgMap/${positionPreviewImg || "node.svg"}`}
                            alt="Hướng di chuyển"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] text-[#374151]">Kích hoạt</span>
                          <Switch
                            size="small"
                            disabled={!isDraftVersion || selectedCells.size === 0}
                            checked={cellEnabled}
                            onChange={setCellEnabled}
                          />
                        </div>
                      </div>

                      {/* Station */}
                      <div className="pt-2 border-t border-[#e5e7eb] space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[13px] font-medium text-[#076EB8]">
                            Gắn Trạm (Station)
                          </span>
                          <Switch
                            size="small"
                            disabled={!isDraftVersion || selectedCells.size === 0}
                            checked={hasStation}
                            onChange={(checked) => {
                              setHasStation(checked);
                              if (checked && !stationCode && cellCode) {
                                setStationCode(`ST-${cellCode}`);
                              }
                            }}
                          />
                        </div>
                        {hasStation && (
                          <div className="space-y-2 pl-1">
                            <FormRow label="Mã trạm">
                              <CustomInput
                                disabled={!isDraftVersion || !isSingleSelect}
                                value={stationCode}
                                onChange={(e) => setStationCode(e.target.value)}
                                placeholder="VD: ST-FLOOR-IN-01"
                              />
                            </FormRow>
                            <FormRow label="Loại trạm">
                              <Select
                                disabled={!isDraftVersion}
                                className="w-full"
                                value={stationType}
                                onChange={setStationType}
                                options={STATION_TYPE_OPTIONS}
                              />
                            </FormRow>
                          </div>
                        )}
                      </div>

                      {/* Location Binding */}
                      <div className="pt-2 border-t border-[#e5e7eb] space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[13px] font-medium text-[#076EB8]">
                            Gắn Vị trí (Location Binding)
                          </span>
                          <Switch
                            size="small"
                            disabled={!isDraftVersion || selectedCells.size === 0}
                            checked={hasBinding}
                            onChange={(checked) => {
                              setHasBinding(checked);
                              if (checked && !bindingLocCode && cellCode) {
                                setBindingLocCode(cellCode);
                                setBindingSlotRef(cellCode);
                              }
                            }}
                          />
                        </div>
                        {hasBinding && (
                          <div className="space-y-2 pl-1">
                            <FormRow label="Mã vị trí">
                              <CustomInput
                                disabled={!isDraftVersion || !isSingleSelect}
                                value={bindingLocCode}
                                onChange={(e) => setBindingLocCode(e.target.value)}
                                placeholder="VD: F-A-01"
                              />
                            </FormRow>
                            <FormRow label="Loại vị trí">
                              <Select
                                disabled={!isDraftVersion}
                                className="w-full"
                                value={bindingLocType}
                                onChange={setBindingLocType}
                                options={LOCATION_TYPE_OPTIONS}
                              />
                            </FormRow>
                            <FormRow label="Kiểu Binding">
                              <Select
                                disabled={!isDraftVersion}
                                className="w-full"
                                value={bindingType}
                                onChange={setBindingType}
                                options={BINDING_TYPE_OPTIONS}
                              />
                            </FormRow>
                            <FormRow label="Physical Slot">
                              <CustomInput
                                disabled={!isDraftVersion || !isSingleSelect}
                                value={bindingSlotRef}
                                onChange={(e) => setBindingSlotRef(e.target.value)}
                                placeholder="VD: FLOOR:F-A-01"
                              />
                            </FormRow>
                            <FormRow label="Làn / Độ sâu">
                              <div className="flex gap-2">
                                <CustomInput
                                  disabled={!isDraftVersion}
                                  value={bindingLaneCode}
                                  onChange={(e) => setBindingLaneCode(e.target.value)}
                                  placeholder="Lane (tùy chọn)"
                                />
                                <Input
                                  type="number"
                                  min={1}
                                  disabled={!isDraftVersion}
                                  value={bindingDepth}
                                  onChange={(e) =>
                                    setBindingDepth(Math.max(1, Number(e.target.value) || 1))
                                  }
                                  style={{ width: 76 }}
                                />
                              </div>
                            </FormRow>
                            {currentFloorStations.length > 0 && (
                              <FormRow label="Trạm tiếp cận">
                                <Select
                                  allowClear
                                  disabled={!isDraftVersion}
                                  className="w-full"
                                  value={bindingStationCode || undefined}
                                  onChange={(v) => setBindingStationCode(v || "")}
                                  placeholder="Tùy chọn"
                                  options={currentFloorStations.map((sc) => ({
                                    value: sc,
                                    label: sc,
                                  }))}
                                />
                              </FormRow>
                            )}
                            <FormRow label="Bên / Mức">
                              <div className="flex gap-2">
                                <Select
                                  allowClear
                                  disabled={!isDraftVersion}
                                  placeholder="Bên (A/B)"
                                  value={bindingSide || undefined}
                                  onChange={(v) => setBindingSide(v || "")}
                                  style={{ width: 105 }}
                                  options={[
                                    { value: "A", label: "Bên A (Trái)" },
                                    { value: "B", label: "Bên B (Phải)" },
                                  ]}
                                />
                                <Input
                                  type="number"
                                  min={1}
                                  disabled={!isDraftVersion}
                                  placeholder="Mức"
                                  value={bindingLevel ?? currentSubMap?.floor_no ?? 1}
                                  onChange={(e) =>
                                    setBindingLevel(Math.max(1, Number(e.target.value) || 1))
                                  }
                                  style={{ width: 76 }}
                                />
                              </div>
                            </FormRow>
                            {bindingLocType === "HANDOFF" && (
                              <FormRow label="Hướng cổng">
                                <Select
                                  disabled={!isDraftVersion}
                                  className="w-full"
                                  value={bindingHandoffDir}
                                  onChange={setBindingHandoffDir}
                                  options={[
                                    { value: "INOUT", label: "INOUT (Nhập & Xuất)" },
                                    { value: "INBOUND", label: "INBOUND (Chỉ Nhập)" },
                                    { value: "OUTBOUND", label: "OUTBOUND (Chỉ Xuất)" },
                                  ]}
                                />
                              </FormRow>
                            )}
                            <FormRow label="Device Addr (JSON)">
                              <Input.TextArea
                                rows={2}
                                disabled={!isDraftVersion}
                                value={bindingDeviceAddr}
                                onChange={(e) => setBindingDeviceAddr(e.target.value)}
                                placeholder='{"zone":"FLOOR-A","node":"F-A-01"}'
                                className="!text-[12px] font-mono"
                              />
                            </FormRow>
                          </div>
                        )}
                      </div>

                      {isDraftVersion && (
                        <div className="flex gap-2 pt-2">
                          <Button
                            type="primary"
                            className="flex-1 !bg-[#076EB8]"
                            disabled={selectedCells.size === 0 || !currentSubMap}
                            onClick={handleApplySelectedCells}
                          >
                            Áp dụng ({selectedCells.size} ô)
                          </Button>
                          <Button
                            danger
                            icon={<DeleteOutlined />}
                            disabled={selectedCells.size === 0 || !currentSubMap}
                            onClick={handleClearSelectedCells}
                          >
                            Xóa ô
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </OverlayScrollbarsComponent>
            </div>

            {/* Footer Save / Cancel */}
            <div className="pt-2 pb-3 bg-white shrink-0 border-t border-[#f0f0f0]">
              <ModalActionButtons
                onClose={handleFooterCancel}
                onSubmit={handleFooterSave}
                isSubmitting={isSaving}
                cancelText="Hủy"
                submitText="Lưu"
                className="!mt-0"
              />
            </div>
          </div>

          {/* RIGHT CANVAS AREA */}
          <div className="flex flex-col w-full h-[550px] lg:h-full lg:flex-1 min-w-0 p-3 gap-2">
            {wcsSubMaps.length > 0 && (
              <div className="flex items-center justify-between gap-2 shrink-0">
                <Segmented
                  size="small"
                  value={canvasViewMode}
                  onChange={(v) => setCanvasViewMode(v as "PLAN" | "ELEVATION")}
                  options={[
                    { value: "PLAN", label: "Mặt bằng (Từ trên xuống · Chỉnh sửa)" },
                    { value: "ELEVATION", label: "Mặt đứng (Xem chồng tầng)" },
                  ]}
                />
                {canvasViewMode === "ELEVATION" && (
                  <span className="text-[12px] text-gray-500">
                    Nhấp tên tầng bên trái để chuyển về chỉnh sửa tầng đó
                  </span>
                )}
              </div>
            )}

            {canvasViewMode === "ELEVATION" && wcsSnapshot && wcsSubMaps.length > 0 ? (
              <ElevationPreviewMap
                snapshot={wcsSnapshot}
                subMaps={wcsSubMaps}
                activeSubMapId={currentMapScopeId}
                liveActiveNodes={savedNodes}
                onSelectSubMap={(smId) => {
                  setCurrentMapScopeId(smId);
                  setCanvasViewMode("PLAN");
                }}
              />
            ) : currentSubMap ? (
              <WarehouseMap floorPlan={true} />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-6">
                <div className="w-full max-w-[440px] bg-[#fafcff] border border-[#076EB8]/30 rounded-xl p-5 space-y-3 shadow-xs">
                  <div className="text-[16px] font-semibold text-[#076EB8]">
                    {!currentVersionId
                      ? "Tạo phiên bản bản đồ nháp (DRAFT)"
                      : "Chưa có tầng/lớp bản đồ"}
                  </div>
                  {!currentVersionId ? (
                    <>
                      <p className="text-[13px] text-gray-600">
                        Tạo bản nháp để bắt đầu thiết lập các tầng (Mặt sàn, Tầng 1, Tầng 2...).
                      </p>
                      <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        loading={actionLoading === "draft"}
                        onClick={handleCreateDraft}
                        className="!bg-[#076EB8]"
                      >
                        Tạo phiên bản nháp (DRAFT)
                      </Button>
                    </>
                  ) : !isDraftVersion ? (
                    <p className="text-[13px] text-gray-600">
                      Phiên bản này không phải DRAFT. Bấm <b>+ Nháp</b> để tạo phiên bản mới.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        loading={isSaving}
                        onClick={() =>
                          handleSaveLayer({
                            layerKind: "FLOOR",
                            code: "FLOOR-01",
                            label: "Mặt sàn",
                            floor_no: 1,
                            rows: 8,
                            cols: 12,
                            cell_mm: 1200,
                            coordinate_system: "GRID_MM",
                          })
                        }
                        className="!bg-[#059669] !border-[#059669]"
                      >
                        + Tạo Mặt sàn (8×12)
                      </Button>
                      <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        loading={isSaving}
                        onClick={() =>
                          handleSaveLayer({
                            layerKind: "LEVEL",
                            code: "L01",
                            label: "Tầng 1",
                            floor_no: 1,
                            rows: 5,
                            cols: 9,
                            cell_mm: 1200,
                            coordinate_system: "GRID_MM",
                          })
                        }
                        className="!bg-[#076EB8]"
                      >
                        + Tạo Tầng 1 (5×9)
                      </Button>
                      <Button
                        icon={<ThunderboltOutlined />}
                        loading={actionLoading === "seed"}
                        onClick={handleSeedTowerM1}
                      >
                        Seed mẫu Tháp M1
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Copy Floor Modal (exact manual-snoul feature!) */}
        <BaseModal
          title="Sao chép cấu hình tầng"
          open={copyModalVisible}
          onClose={() => setCopyModalVisible(false)}
          width={520}
        >
          <div className="w-full space-y-4">
            <FormRow label="Tầng đích">
              <CustomInput
                disabled
                value={currentSubMap?.attributes?.label || currentSubMap?.code || ""}
              />
            </FormRow>
            <FormRow label="Sao chép từ" required>
              <Select
                className="w-full"
                placeholder="Chọn tầng nguồn"
                value={copyFromSubMapId || undefined}
                onChange={setCopyFromSubMapId}
                options={wcsSubMaps
                  .filter((sm) => sm.id !== currentSubMap?.id)
                  .map((sm) => ({
                    value: sm.id,
                    label: sm.attributes?.label || sm.code,
                  }))}
              />
            </FormRow>
            <ModalActionButtons
              onClose={() => setCopyModalVisible(false)}
              onSubmit={handleConfirmCopyFloor}
              isSubmitting={actionLoading === "copy"}
              cancelText="Hủy"
              submitText="Sao chép"
            />
          </div>
        </BaseModal>

        {/* Validation Report Modal */}
        <BaseModal
          title="Kết quả kiểm tra bản đồ WCS"
          open={validationModal.open}
          onClose={() => setValidationModal({ open: false, report: null })}
          width={680}
        >
          {validationModal.report && (
            <div className="w-full space-y-3">
              <Alert
                type={validationModal.report.ready ? "success" : "error"}
                showIcon
                title={
                  validationModal.report.ready
                    ? "Bản đồ hợp lệ — Sẵn sàng xuất bản (PUBLISHED)!"
                    : `Phát hiện ${validationModal.report.errors.length} lỗi cần khắc phục`
                }
              />
              <div className="flex flex-wrap gap-2">
                {Object.entries(validationModal.report.summary || {}).map(([k, v]) => (
                  <Tag key={k} color="blue">
                    {k}: <b>{v}</b>
                  </Tag>
                ))}
              </div>
              {validationModal.report.errors?.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[13px] font-semibold text-red-600">Lỗi (Errors):</div>
                  <ul className="list-disc pl-5 text-[13px] text-red-700 max-h-[180px] overflow-y-auto">
                    {validationModal.report.errors.map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                </div>
              )}
              {validationModal.report.warnings?.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[13px] font-semibold text-amber-600">
                    Cảnh báo (Warnings):
                  </div>
                  <ul className="list-disc pl-5 text-[13px] text-amber-700 max-h-[140px] overflow-y-auto">
                    {validationModal.report.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </BaseModal>

        {/* Export Locations Modal */}
        <BaseModal
          title="Export Location Catalog cho WMS"
          open={exportModal.open}
          onClose={() => setExportModal({ open: false, result: null })}
          width={760}
        >
          {exportModal.result && (
            <div className="w-full space-y-3">
              <Space>
                <Tag color="blue">Site: {exportModal.result.site_code}</Tag>
                <Tag color="green">Revision: v{exportModal.result.map_revision}</Tag>
                <Tag color="purple">Tổng vị trí: {exportModal.result.total}</Tag>
              </Space>
              <pre className="bg-[#0f172a] text-[#e2e8f0] p-3 rounded-lg text-[12px] max-h-[420px] overflow-auto">
                {JSON.stringify(exportModal.result, null, 2)}
              </pre>
            </div>
          )}
        </BaseModal>

        <OperationalAreasModal
          open={areasModalOpen}
          siteId={id}
          areas={wcsAreas}
          onClose={() => setAreasModalOpen(false)}
          onChanged={() => refreshGlobal()}
        />

        <ModalConfirmDelete
          open={confirmModal.open}
          onClose={() => setConfirmModal((prev) => ({ ...prev, open: false }))}
          onConfirm={confirmModal.onConfirm}
          title={confirmModal.title}
          content={confirmModal.content}
          loading={confirmModal.loading}
        />
      </div>
    </ModalThemeProvider>
  );
}

function FormRow({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-row items-center gap-2">
      <p className="text-[#000000] text-[13px] font-normal min-w-[110px] shrink-0">
        {label}
        {required && <span className="text-red-500"> *</span>}
      </p>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}

function ActionIcons({ onEdit, onDelete }: { onEdit?: () => void; onDelete: () => void }) {
  return (
    <div className="flex items-center justify-center gap-2 pt-1 border-t border-[#076eb8]/10 mt-1">
      {onEdit && (
        <button
          type="button"
          onClick={onEdit}
          className="border-none p-1 bg-transparent hover:scale-110 active:scale-95 transition-all cursor-pointer"
          title="Chỉnh sửa vị trí trên bản đồ"
        >
          <img src="/svgMap/updatewarehouse.svg" alt="edit" className="w-[24px] h-[24px]" />
        </button>
      )}
      <button
        type="button"
        onClick={onDelete}
        className="border-none p-1 bg-transparent hover:scale-110 active:scale-95 transition-all cursor-pointer"
        title="Xóa"
      >
        <img src="/svgMap/deletewarehouse.svg" alt="delete" className="w-[24px] h-[24px]" />
      </button>
    </div>
  );
}

function SelectedCellsTags({
  cells,
  floorNo,
  canRemove,
  onRemove,
}: {
  cells: string[];
  floorNo: number;
  canRemove: boolean;
  onRemove: (cell: string) => void;
}) {
  if (cells.length === 0) {
    return (
      <div className="border-[0.5px] border-[#d9d9d9] bg-white rounded-lg px-2.5 py-1.5 text-[#8c8c8c] text-[13px] truncate">
        Chọn vị trí trên bản đồ
      </div>
    );
  }
  const getLabel = (cell: string) => {
    const [r, c] = cell.split(",").map(Number);
    let colName = "";
    let ci = c;
    while (ci >= 0) {
      colName = String.fromCharCode(65 + (ci % 26)) + colName;
      ci = Math.floor(ci / 26) - 1;
    }
    return `${floorNo}-${colName}${r + 1}`;
  };
  return (
    <div className="border border-[#D6E4F0] rounded-lg p-1.5 bg-white max-h-[96px] overflow-y-auto">
      <div className="flex flex-wrap gap-1">
        {cells.map((cell) => (
          <span
            key={cell}
            className="flex items-center gap-1 bg-[#F4FAFF] border border-[#D6E4F0] px-2 py-0.5 rounded text-[11px] text-[#333]"
          >
            {getLabel(cell)}
            {canRemove && (
              <span
                className="text-red-500 cursor-pointer ml-0.5 font-bold text-[13px] leading-none"
                onClick={() => onRemove(cell)}
              >
                ×
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function ProfileContent({
  id,
}: {
  id: string;
  initialModuleId?: string | null;
  viewMode?: "tower" | "floor";
  onViewModeChange?: (view: "tower" | "floor") => void;
}) {
  return (
    <WarehouseConfigProvider warehouseId={id}>
      <ProfileInner id={id} />
    </WarehouseConfigProvider>
  );
}

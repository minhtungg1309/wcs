"use client";

import React, { useState, useMemo, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Button,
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
  buildZonesFromCanvasNodes,
  cloneSubMapLayout,
  getSubMapGridSpec,
  LOCATION_TYPE_OPTIONS,
  POINT_TYPE_OPTIONS,
  pointTypeToAreaType,
  serializeSubMapLayout,
  STATION_TYPE_OPTIONS,
  TRAFFIC_ZONE_TYPE_OPTIONS,
  ZONE_TYPE_PRESETS,
  type WcsFloorZone,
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

  // --- Tab 2 (area = "Khu vực"): Named Zone cards (like manual-snoul) + Traffic Zones ---
  const [floorZones, setFloorZones] = useState<WcsFloorZone[]>([]);
  const [zoneCollapseKeys, setZoneCollapseKeys] = useState<string[]>([]);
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
  const [bindingDeviceAddr, setBindingDeviceAddr] = useState<string>("");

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

  // Sync Layer form & Zone cards when switching active floor/submap or reloading snapshot
  useEffect(() => {
    if (!currentSubMap) {
      setFloorZones([]);
      setZoneCollapseKeys([]);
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
  }, [currentSubMap]);

  // Rebuild Zone list from snapshot nodes whenever floor changes or snapshot reloads
  useEffect(() => {
    if (!currentSubMap || !wcsSnapshot) {
      setFloorZones([]);
      return;
    }
    const built = buildSubMapCanvasNodes(wcsSnapshot, currentSubMap);
    const zones = buildZonesFromCanvasNodes(currentSubMap.id, built.nodes);
    setFloorZones(zones);
    setEditingId(null);
    setSelectedCells(new Set());
  }, [currentSubMap, wcsSnapshot]);

  // Helper: sync a zone's cells onto the 2D canvas immediately
  const syncZoneToCanvas = (zone: WcsFloorZone, prevCells?: string[]) => {
    if (!currentSubMap) return;
    const prefix = `map_${currentSubMap.id}:`;
    const { cellMM } = getSubMapGridSpec(currentSubMap);
    const zMM = (Math.max(1, currentSubMap.floor_no) - 1) * 1000;
    const newSet = new Set(zone.nodes);

    setCanvasNodes((prev) => {
      const next = { ...prev };
      // Remove cells deselected from this zone
      (prevCells || []).forEach((cell) => {
        if (!newSet.has(cell)) {
          const fullKey = `${prefix}${cell}`;
          if (next[fullKey]?.wcs?.zone_id === zone.id || next[fullKey]?.zoneId === zone.id) {
            delete next[fullKey];
          }
        }
      });

      // Upsert cells belonging to this zone
      zone.nodes.forEach((cell) => {
        const [r, c] = cell.split(",").map(Number);
        const fullKey = `${prefix}${cell}`;
        const existing = next[fullKey];
        const code = existing?.code || `${currentSubMap.code}-R${r + 1}C${c + 1}`;
        const dirs = existing?.directions || { up: false, right: false, down: false, left: false };

        const station = zone.stationType
          ? existing?.wcs?.station || {
              code: `ST-${code}`,
              station_type: zone.stationType,
              carry_mode: "CARRY_LOAD",
              capacity: 1,
            }
          : null;

        const binding = zone.locationType
          ? existing?.wcs?.binding || {
              location_code: code,
              location_type: zone.locationType,
              binding_type: zone.bindingType || "GRAPH_NODE",
              physical_slot_ref: `${zone.code || zone.pointType}:${code}`,
              station_code: station?.code,
              depth_index: 1,
            }
          : null;

        next[fullKey] = {
          key: fullKey,
          regionId: currentSubMap.area_id || "",
          nodeType: currentIsFloorLayer ? "FLOOR" : "TOWER",
          pointType: zone.pointType,
          name: binding?.location_code || code,
          code,
          qrCode: binding?.physical_slot_ref || "",
          value: station?.code || "",
          areaType: zone.areaType,
          directions: dirs,
          imgName: getSelectedTileName(dirs, zone.areaType),
          isNew: false,
          cellKeys: [cell],
          nodeId: existing?.nodeId,
          zoneId: zone.id,
          x: (currentSubMap.origin_x_mm || 0) + c * cellMM,
          y: (currentSubMap.origin_y_mm || 0) + r * cellMM,
          z: zMM,
          wcs: {
            point_type: zone.pointType,
            heading_deg: existing?.wcs?.heading_deg ?? 0,
            is_enabled: existing?.wcs?.is_enabled ?? true,
            zone_id: zone.id,
            zone_code: zone.code,
            zone_name: zone.name,
            station,
            binding,
          },
        };
      });
      return next;
    });
    setHasLayoutDirty(true);
  };

  // Real-time sync when dragging/selecting cells on the map in "Khu vực" tab (exact manual-snoul pattern!)
  useEffect(() => {
    if (activeTab !== "area" || !editingId || !isDraftVersion) return;
    const currentKeys = Array.from(selectedCells);
    const targetZone = floorZones.find((z) => z.id === editingId);
    if (!targetZone) return;

    const isChanged =
      targetZone.nodes.length !== currentKeys.length ||
      targetZone.nodes.some((k, i) => k !== currentKeys[i]);
    if (!isChanged) return;

    const prevNodes = targetZone.nodes;
    const updatedZone: WcsFloorZone = { ...targetZone, nodes: currentKeys };
    setFloorZones((prev) => prev.map((z) => (z.id === editingId ? updatedZone : z)));
    syncZoneToCanvas(updatedZone, prevNodes);
  }, [selectedCells, editingId, activeTab, isDraftVersion]);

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
        setCellAreaId(
          cfg.wcs.binding.area_id ||
            cfg.wcs.station?.area_id ||
            cfg.regionId ||
            currentSubMap?.area_id ||
            wcsAreas[0]?.id ||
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
            wcsAreas[0]?.id ||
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
        setBindingDeviceAddr("");
      }
    } else {
      const [r, c] = firstCell.split(",").map(Number);
      const prefix = currentSubMap?.code || "L1";
      const autoCode = `${prefix}-R${r + 1}C${c + 1}`;
      setCellPointType(currentIsFloorLayer ? "ROUTE" : "STORAGE");
      setCellCode(autoCode);
      setCellHeading(0);
      setCellEnabled(true);
      setCellAreaId(currentSubMap?.area_id || wcsAreas[0]?.id || "");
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
      setBindingDeviceAddr("");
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
  // TAB 2 ("Khu vực"): ZONE COLLAPSE CARD HANDLERS (exact manual-snoul pattern!)
  // ==========================================

  const handleEditZone = (zone: WcsFloorZone) => {
    setEditingId(zone.id);
    setSelectedCells(new Set(zone.nodes));
    setInitialEditingKeys(new Set(zone.nodes));
    setZoneCollapseKeys([zone.id]);
  };

  const handleAddZone = () => {
    if (!isDraftVersion || !currentSubMap) return;
    const defaultPreset = currentIsFloorLayer ? ZONE_TYPE_PRESETS[2] : ZONE_TYPE_PRESETS[0];
    const newId = genZoneId();
    const idx = floorZones.length + 1;
    const newZone: WcsFloorZone = {
      id: newId,
      name: `Khu vực ${idx}`,
      code: `${currentSubMap.code}-Z${idx}`,
      pointType: defaultPreset.pointType,
      areaType: defaultPreset.areaType,
      locationType: defaultPreset.locationType,
      bindingType: defaultPreset.bindingType,
      stationType: defaultPreset.stationType,
      nodes: [],
      isNew: true,
    };
    setFloorZones((prev) => [...prev, newZone]);
    setEditingId(newId);
    setSelectedCells(new Set());
    setInitialEditingKeys(new Set());
    setZoneCollapseKeys([newId]);
  };

  const handleUpdateZoneMeta = (zoneId: string, patch: Partial<WcsFloorZone>) => {
    setFloorZones((prev) =>
      prev.map((z) => {
        if (z.id !== zoneId) return z;
        const updated = { ...z, ...patch };
        if (updated.nodes.length > 0) {
          syncZoneToCanvas(updated, updated.nodes);
        }
        return updated;
      }),
    );
  };

  const handleRemoveZone = (zone: WcsFloorZone) => {
    if (!currentSubMap) return;
    const prefix = `map_${currentSubMap.id}:`;
    setCanvasNodes((prev) => {
      const next = { ...prev };
      zone.nodes.forEach((cell) => delete next[`${prefix}${cell}`]);
      return next;
    });
    setFloorZones((prev) => prev.filter((z) => z.id !== zone.id));
    if (editingId === zone.id) {
      setEditingId(null);
      setSelectedCells(new Set());
    }
    setHasLayoutDirty(true);
  };

  // ==========================================
  // TAB 3 ("Vị trí"): CELL EDITING & ATOMIC SAVE
  // ==========================================

  const handleAutoConnectEdges = () => {
    if (!isDraftVersion || !currentSubMap) return;
    const prefix = `map_${currentSubMap.id}:`;
    setCanvasNodes((prev) => {
      const next = { ...prev };
      const coords = new Set<string>();
      Object.keys(next).forEach((k) => {
        if (k.startsWith(prefix)) coords.add(k.slice(prefix.length));
      });
      coords.forEach((coord) => {
        const fullKey = `${prefix}${coord}`;
        const cfg = next[fullKey];
        if (!cfg) return;
        const [r, c] = coord.split(",").map(Number);
        const dirs: DirectionFlags = {
          up: coords.has(`${r - 1},${c}`),
          right: coords.has(`${r},${c + 1}`),
          down: coords.has(`${r + 1},${c}`),
          left: coords.has(`${r},${c - 1}`),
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
    notify.success("Đã tự động nối hướng đi giữa các ô kề nhau (bấm Lưu để ghi lên WCS).");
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

    const prefix = `map_${currentSubMap.id}:`;
    const areaType = pointTypeToAreaType(cellPointType);
    const { cellMM } = getSubMapGridSpec(currentSubMap);
    const zMM = (Math.max(1, currentSubMap.floor_no) - 1) * 1000;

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
          wcsAreas[0]?.id ||
          "";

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
              device_address: parsedDeviceAddr,
            }
          : null;

        next[fullKey] = {
          key: fullKey,
          regionId: resolvedAreaId,
          nodeType: currentIsFloorLayer ? "FLOOR" : "TOWER",
          pointType: cellPointType,
          name: nextBinding?.location_code || resolvedCode,
          code: resolvedCode,
          qrCode: nextBinding?.physical_slot_ref || "",
          value: nextStation?.code || "",
          areaType: existing?.areaType || areaType,
          directions: { ...posDirections },
          imgName: getSelectedTileName(posDirections, existing?.areaType || areaType),
          isNew: false,
          cellKeys: [cell],
          nodeId: existing?.nodeId,
          zoneId: existing?.zoneId,
          x: (currentSubMap.origin_x_mm || 0) + c * cellMM,
          y: (currentSubMap.origin_y_mm || 0) + r * cellMM,
          z: zMM,
          wcs: {
            ...(existing?.wcs || {}),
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
    if (currentSubMap && wcsSnapshot) {
      setFloorZones(buildZonesFromCanvasNodes(currentSubMap.id, savedNodes));
    }
    setEditingId(null);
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

                  {/* TAB 2: VẼ Ô NHANH (Nhóm vẽ Node / Trạm / Vị trí WMS) */}
                  {sidebarTab === "area" && (
                    <div className="flex flex-col gap-3">
                      <Collapse
                        activeKey={zoneCollapseKeys}
                        onChange={(k) => setZoneCollapseKeys(k as string[])}
                        expandIcon={({ isActive }) => (
                          <DownOutlined
                            rotate={isActive ? -180 : 0}
                            style={{ color: "#076EB8", fontSize: 12 }}
                          />
                        )}
                        expandIconPlacement="end"
                        collapsible="header"
                        style={{ background: "transparent", border: "none" }}
                        styles={collapseStyles}
                        items={floorZones.map((zone, idx) => {
                          const isEditingThis = editingId === zone.id;
                          const matchedPreset =
                            ZONE_TYPE_PRESETS.find(
                              (p) =>
                                p.pointType === zone.pointType && p.areaType === zone.areaType,
                            ) || ZONE_TYPE_PRESETS.find((p) => p.pointType === zone.pointType);

                          return {
                            key: zone.id,
                            label: (
                              <div
                                className="w-full flex items-center justify-between pr-2"
                                onClick={() => {
                                  if (isDraftVersion && !isEditingThis) handleEditZone(zone);
                                }}
                              >
                                <span className="font-normal text-[#076EB8] text-[14px] truncate">
                                  {zone.name || `Khu vực ${idx + 1}`}
                                </span>
                                <span className="text-[11px] text-gray-500">
                                  {zone.nodes.length} ô
                                </span>
                              </div>
                            ),
                            style: {
                              marginBottom: 12,
                              border: isEditingThis
                                ? "1.5px solid #076EB8"
                                : "0.5px solid #076EB8",
                              borderRadius: "8px",
                              overflow: "hidden",
                              background: "#fff",
                              boxShadow: "0px 4px 4px 0px rgba(0, 0, 0, 0.05)",
                            },
                            children: (
                              <div>
                                <div className="h-[0.5px] bg-[#076EB8] mx-4" />
                                <div
                                  className={`flex flex-col gap-3 pt-3 pb-2.5 px-3 ${
                                    isEditingThis ? "bg-[#F8FCFF]" : ""
                                  }`}
                                >
                                  <FormRow label="Loại ô (Mẫu vẽ)" required>
                                    <div className="flex flex-col gap-1.5">
                                      <Select
                                        disabled={!isDraftVersion}
                                        className="w-full"
                                        value={matchedPreset?.key}
                                        onChange={(presetKey) => {
                                          const preset = ZONE_TYPE_PRESETS.find(
                                            (p) => p.key === presetKey,
                                          );
                                          if (!preset) return;
                                          const shortLabel = preset.label.split("(")[0].trim();
                                          const isDefaultName =
                                            !zone.name ||
                                            zone.name.startsWith("Khu vực ") ||
                                            ZONE_TYPE_PRESETS.some((p) =>
                                              p.label.startsWith(zone.name),
                                            );
                                          handleUpdateZoneMeta(zone.id, {
                                            pointType: preset.pointType,
                                            areaType: preset.areaType,
                                            locationType: preset.locationType,
                                            bindingType: preset.bindingType,
                                            stationType: preset.stationType,
                                            ...(isDefaultName ? { name: shortLabel } : {}),
                                            code: preset.key,
                                          });
                                        }}
                                        options={ZONE_TYPE_PRESETS.map((p) => ({
                                          value: p.key,
                                          label: p.label,
                                        }))}
                                      />
                                      <div className="flex flex-wrap gap-1">
                                        <Tag color="blue" style={{ fontSize: 10, margin: 0 }}>
                                          Node ({zone.pointType})
                                        </Tag>
                                        {zone.stationType && (
                                          <Tag color="purple" style={{ fontSize: 10, margin: 0 }}>
                                            + Trạm ({zone.stationType})
                                          </Tag>
                                        )}
                                        {zone.locationType && (
                                          <Tag color="green" style={{ fontSize: 10, margin: 0 }}>
                                            + Vị trí WMS ({zone.locationType})
                                          </Tag>
                                        )}
                                      </div>
                                    </div>
                                  </FormRow>

                                  <FormRow label="Tên nhóm">
                                    <CustomInput
                                      disabled={!isDraftVersion}
                                      className="!h-[35px] !text-[#484848] !rounded-[8px]"
                                      placeholder="Tự điền theo loại ô"
                                      value={zone.name}
                                      onChange={(e) =>
                                        handleUpdateZoneMeta(zone.id, { name: e.target.value })
                                      }
                                    />
                                  </FormRow>

                                  <FormRow label="Tiền tố mã">
                                    <CustomInput
                                      disabled={!isDraftVersion}
                                      className="!h-[35px] !text-[#484848] !rounded-[8px]"
                                      placeholder="VD: STORAGE, INBOUND, LIFTER"
                                      value={zone.code}
                                      onChange={(e) =>
                                        handleUpdateZoneMeta(zone.id, { code: e.target.value })
                                      }
                                    />
                                  </FormRow>

                                  <FormRow label="Vị trí" required>
                                    <div className="flex flex-col gap-1">
                                      <span className="text-[12px] text-[#484848]">
                                        Đã chọn:{" "}
                                        {isEditingThis ? selectedCells.size : zone.nodes.length} vị
                                        trí
                                      </span>
                                      <SelectedCellsTags
                                        cells={
                                          isEditingThis ? Array.from(selectedCells) : zone.nodes
                                        }
                                        floorNo={currentSubMap?.floor_no || 1}
                                        canRemove={isEditingThis && isDraftVersion}
                                        onRemove={(cell) => {
                                          const n = new Set(selectedCells);
                                          n.delete(cell);
                                          setSelectedCells(n);
                                        }}
                                      />
                                    </div>
                                  </FormRow>

                                  {isDraftVersion && (
                                    <ActionIcons
                                      onEdit={() => handleEditZone(zone)}
                                      onDelete={() => handleRemoveZone(zone)}
                                    />
                                  )}
                                </div>
                              </div>
                            ),
                          };
                        })}
                      />

                      {isDraftVersion && currentSubMap && (
                        <div className="flex items-center justify-between gap-2">
                          <Button
                            type="dashed"
                            icon={<PlusOutlined />}
                            onClick={handleAddZone}
                            className="!h-[34px] !text-[13px] !border-[#076EB8] !text-[#076EB8] rounded-lg font-medium"
                          >
                            + Thêm nhóm vẽ ô
                          </Button>
                          <Button size="small" onClick={handleAutoConnectEdges}>
                            Tự nối đường đi (Edge)
                          </Button>
                        </div>
                      )}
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
                              onChange={(v) => setTzForm((p) => ({ ...p, zone_type: v }))}
                              options={TRAFFIC_ZONE_TYPE_OPTIONS}
                            />
                          </FormRow>
                          <FormRow label="Số xe tối đa">
                            <div className="flex items-center justify-between gap-2">
                              <Input
                                type="number"
                                min={1}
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

                      <FormRow label="Hướng đi tiếp">
                        <Select
                          disabled={!isDraftVersion || selectedCells.size === 0}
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
                            <FormRow label="Device Addr">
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

"use client";
import React, { useState, useMemo, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Collapse, Segmented, Switch, Checkbox, ConfigProvider, Select, InputNumber, Input } from "antd";
import BaseModal from "@/components/ui/BaseModal";
import ModalConfirmDelete from "@/components/ui/ModalConfirmDelete";
import ModalActionButtons from "@/components/ui/ModalActionButtons";
import { DownOutlined, UpOutlined, PlusCircleFilled, PlusOutlined, EditOutlined, DeleteOutlined, ArrowLeftOutlined, AppstoreOutlined } from "@ant-design/icons";
import CustomInput from "@/components/ui/CustomInput";
import CustomSelect from "@/components/ui/CustomSelect";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import LoadingComponent from "@/components/ui/LoadingComponent";
import { serializeNodeDirections } from './node-config';
import { projectRow, validateMapLayout } from './map-coordinates';
import WarehouseMap from "./WarehouseMap";
import { WarehouseConfigProvider, useWarehouseConfig } from "./WarehouseContext";
import {
    IMPORT_DIRECTION_OPTIONS,
    type TabKey, type WarehouseModule, type ModuleRegionConfig, type AreaConfig, type DirectionFlags,
} from "./warehouse-types";
import { getSelectedTileName } from "./warehouse-types";
import { useNotify } from "@/hook/notification/NotificationProvider";
import { saveElevationGrid, saveTowerMap, saveTowerMapZones, saveTowerNode, updateWarehouse } from "../../warehouseAcction";
import ModalThemeProvider from "@/components/ui/ModalThemeProvider";
import {
    buildStandingTowerCells,
    getWarehouseConfigTabs,
    getMapEditingTab,
    validateManualZones,
} from "./manual-warehouse-config";

/* ============================
   Tab Segment labels
   ============================ */
// Menu cấu hình & Sidebar
//Là thành phần bao bọc bên ngoài và là thanh Sidebar bên trái để người dùng tương tác, nhập liệu
// File này bọc toàn bộ ứng dụng bằng <WarehouseConfigProvider> ở cuối file.

const ZONE_TYPE_MAP: Record<string, string> = {
    'STORAGE': 'storage',
    'WAITING': 'waiting',
    'CHARGING': 'charging',
    'INBOUND': 'inbound',
    'OUTBOUND': 'outbound',
    'MOVING': 'moving',
    'BUFFER': 'buffer',
    'LIFTER': 'lifter'
};

/* ============================
   Collapse styling shared
   ============================ */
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

const CustomNumberInput = ({
    value,
    onChange,
    onBelowMin,
    placeholder,
    className,
    disabled,
    step = 1,
    min,
    max,
    isError = false,
}: {
    value?: any;
    onChange?: (val: string) => void;
    onBelowMin?: (min: number) => void;
    placeholder?: string;
    className?: string;
    disabled?: boolean;
    step?: number;
    min?: number;
    max?: number;
    isError?: boolean;
}) => {
    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value;
        if (val === "" || /^-?[0-9]*$/.test(val)) {
            onChange?.(val);
        }
    };

    const handleIncrease = () => {
        if (disabled) return;
        const current = parseInt(String(value), 10) || 0;
        const next = current + (step || 1);
        if (max !== undefined && next > max) return;
        onChange?.(String(next));
    };

    const handleDecrease = () => {
        if (disabled) return;
        const current = parseInt(String(value), 10) || 0;
        const next = current - (step || 1);
        if (min === undefined || next >= min) {
            onChange?.(String(next));
        } else if (current > min) {
            onChange?.(String(min));
        } else {
            onBelowMin?.(min);
        }
    };

    const handleNumberKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (
            e.ctrlKey ||
            e.metaKey ||
            ["Backspace", "Delete", "Tab", "Escape", "Enter", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)
        ) {
            if (e.key === "ArrowUp") {
                e.preventDefault();
                handleIncrease();
            } else if (e.key === "ArrowDown") {
                e.preventDefault();
                handleDecrease();
            }
            return;
        }
        if (!/^[0-9]$/.test(e.key) && !(e.key === "-" && (min === undefined || min < 0))) {
            e.preventDefault();
        }
    };

    return (
        <div
            className={`flex w-full rounded-md border ${isError
                ? "!border-red-500 hover:!border-red-500 focus-within:!border-red-500"
                : "border-[#d9d9d9] hover:border-[#d9d9d9] focus-within:border-[#d9d9d9]"
                } transition-all overflow-hidden ${disabled ? "bg-[#f5f5f5] cursor-not-allowed" : "bg-white"} ${className || "h-[35px]"}`}
        >
            <Input
                value={value ?? ""}
                onChange={handleInputChange}
                onKeyDown={(e) => handleNumberKeyDown(e)}
                variant="borderless"
                placeholder={placeholder}
                disabled={disabled}
                className="w-full h-full px-2 shadow-none focus:shadow-none focus:border-none bg-transparent text-[13px] text-[#545454] disabled:!text-[#54545499] [&.ant-input-disabled]:!text-[#54545499] [&.ant-input-disabled]:!bg-transparent [&.ant-input-disabled]:!cursor-not-allowed [&::placeholder]:!text-[#54545499]"
            />
            <div className={`flex flex-col border-l ${isError ? "border-red-500" : "border-[#d9d9d9]"} w-[22px] shrink-0`}>
                <div
                    className={`flex-1 flex items-center justify-center min-h-0 overflow-hidden border-b border-[#d9d9d9] ${disabled ? "cursor-not-allowed opacity-50" : "hover:bg-gray-100 cursor-pointer"} transition-colors`}
                    onClick={handleIncrease}
                >
                    <img src="/icon.svg/up.svg" alt="Tăng" className="w-[7px] h-[7px] shrink-0 opacity-70 select-none" />
                </div>
                <div
                    className={`flex-1 flex items-center justify-center min-h-0 overflow-hidden ${disabled ? "cursor-not-allowed opacity-50" : "hover:bg-gray-100 cursor-pointer"} transition-colors`}
                    onClick={handleDecrease}
                >
                    <img src="/icon.svg/down.svg" alt="Giảm" className="w-[7px] h-[7px] shrink-0 opacity-70 select-none" />
                </div>
            </div>
        </div>
    );
};

/* ============================
   Main layout (inner, uses context)// nhận các sự kiện từ map
   ============================ */
function ProfileInner({
    id,
    initialModuleId,
    viewMode,
    onViewModeChange,
}: {
    id: string;
    initialModuleId?: string | null;
    viewMode?: 'tower' | 'floor';
    onViewModeChange?: (view: 'tower' | 'floor') => void;
}) {
    const notify = useNotify();
    const [gridRows, setGridRows] = useState<string | null>(null);
    const [gridColumns, setGridColumns] = useState<string | null>(null);
    const [savingGrid, setSavingGrid] = useState(false);
    const [whCode, setWhCode] = useState("");
    const [whName, setWhName] = useState("");

    const [towerDrafts, setTowerDrafts] = useState<Record<string, { levels?: number; cols?: number; anchor?: string }>>({});
    const [modulePositionOpenMap, setModulePositionOpenMap] = useState<Record<string, boolean>>({});
    const [unlockedModuleIds, setUnlockedModuleIds] = useState<Set<string>>(new Set());
    const [unlockedAreaIds, setUnlockedAreaIds] = useState<Set<string>>(new Set());
    const [towerAreaRegionId, setTowerAreaRegionId] = useState<string | null>(null);
    const [pickingTowerAnchor, setPickingTowerAnchor] = useState<string | null>(null);
    const [confirmModal, setConfirmModal] = useState<{
        open: boolean;
        title: string;
        content: string;
        onConfirm: () => void;
    }>({
        open: false,
        title: "",
        content: "",
        onConfirm: () => { },
    });
    const ctx = useWarehouseConfig();
    const {
        modules, regions, areas, nodes: savedNodes,
        positionItems, addPositionItem, updatePositionItem, removePositionItem, discardUnsaved,
        activeTab: selectedTab, setActiveTab, selectedCells,
        updateModule, addModule, removeModule,
        selectModuleRegion, updateRegion, saveRegionNodes,
        addArea, updateArea, removeArea, saveAreaNodes,
        upsertNodes, removeNodes, setSelectedCells,
        editingId, setEditingId, initialEditingKeys, setInitialEditingKeys,
        currentMapScopeId, clearModifiedFlags, setCurrentMapScopeId,
        posDirections, setPosDirections, posName, setPosName, posQrCode, setPosQrCode,
        zoneTypes, warehouses, mapScopes, restoreSnapshot,
        floorsCount, modulesCount, warehouseName, isLoading, refreshGlobal, refreshFloor,
        isManualWarehouse,
        zonesToDelete, regionsToDelete, clearDeleteQueue,
        allLocations, setAllLocations, allDevices
    } = useWarehouseConfig();
    const isElevation = ctx.mapView === 'ELEVATION';
    const activeTab = getMapEditingTab(selectedTab, ctx.mapView);
    const router = useRouter();
    const searchParams = useSearchParams();
    const [isSaving, setIsSaving] = useState(false);
    const [nodeValue, setNodeValue] = useState('');
    const [sideCode, setSideCode] = useState('');
    const [levelNumber, setLevelNumber] = useState('');

    useEffect(() => {
        if (initialModuleId) {
            selectModuleRegion(initialModuleId);
        }
    }, [initialModuleId, selectModuleRegion]);
    useEffect(() => {
        const cell = Array.from(selectedCells)[0];
        const node = savedNodes[`map_${currentMapScopeId}:${cell}`];
        setNodeValue(typeof node?.value === 'string' ? node.value : node?.value == null ? '' : JSON.stringify(node.value));
        setSideCode(node?.side_code || '');
        setLevelNumber(node?.level_number != null ? String(node.level_number) : '');
    }, [selectedCells, savedNodes, currentMapScopeId]);

    const displayWarehouseName = warehouseName || warehouses.find(w => w.id === id)?.name || searchParams?.get('name') || "";

    useEffect(() => {
        const w = warehouses.find(item => item.id === id);
        if (w) {
            setWhCode(w.code || "");
            setWhName(w.name || "");
        } else if (warehouseName) {
            setWhName(warehouseName);
        }
    }, [warehouses, id, warehouseName]);



    const { minRequiredRows, minRequiredCols } = useMemo(() => {
        let maxR = -1;
        let maxC = -1;
        const collect = (keys: string[]) => {
            keys.forEach(cell => {
                const [r, c] = cell.split(',').map(Number);
                if (!Number.isNaN(r) && r > maxR) maxR = r;
                if (!Number.isNaN(c) && c > maxC) maxC = c;
            });
        };
        regions.forEach(r => collect(r.nodes || []));
        areas.forEach(a => collect(a.nodes || []));
        Object.keys(savedNodes).forEach(k => {
            const coord = k.split(':')[1];
            if (coord) collect([coord]);
        });
        return {
            minRequiredRows: Math.max(1, maxR + 1),
            minRequiredCols: Math.max(1, maxC + 1),
        };
    }, [regions, areas, savedNodes]);

    const manualModuleCount = modules.length;
    const showMap = activeTab !== "module";
    useEffect(() => {
        if (isElevation && selectedTab === 'region') setActiveTab('module');
    }, [isElevation, selectedTab, setActiveTab]);
    //Đoạn code kiểm tra trạng thái chọn trên Sidebar để ẩn/hiển thị form nhập code và đổi
    const isSingleSelect = selectedCells.size === 1;
    const isMultiSelect = selectedCells.size > 1;

    // Lọc dữ liệu khi chọn và tầng và hiển thị bên sidebar
    const filteredRegions = useMemo(() => regions.filter(f => f.mapScopeId === currentMapScopeId), [regions, currentMapScopeId]);
    const regionIds = useMemo(() => filteredRegions.map(f => f.id), [filteredRegions]);
    const areaRegionIds = useMemo(() => new Set(
        towerAreaRegionId
            ? filteredRegions.filter(region => region.nodes.length > 0 && region.id === towerAreaRegionId).map(region => region.id)
            : [],
    ), [filteredRegions, towerAreaRegionId]);
    const filteredAreas = activeTab === 'area'
        ? (towerAreaRegionId
            ? areas.filter(area => area.regionId === towerAreaRegionId)
            : areas.filter(area => area.zoneScope === 'FLOOR' || !area.regionId))
        : areas;
    const filteredPositionItems = useMemo(() => positionItems.filter(p => regionIds.includes(p.regionId)), [positionItems, regionIds]);

    // Copy Modal state



    /**
     * Chuyển đổi trạng thái chỉnh sửa sang một item khác (Tầng/Khu vực)
     * Đồng thời tự động lưu lại nháp những thay đổi của item đang sửa hiện tại
     */
    const handleEdit = (id: string, initialNodes: string[]) => {
        // Commit current session before switching
        if (editingId && editingId !== id) {
            if (activeTab === 'region') saveRegionNodes(editingId, Array.from(selectedCells));
            else if (activeTab === 'area') saveAreaNodes(editingId, Array.from(selectedCells));
        }

        setEditingId(id);
        setSelectedCells(new Set(initialNodes));
        setInitialEditingKeys(new Set(initialNodes));
        if (activeTab === 'area') setAreaKeys([id]);
    };

    /**
     * Nút "Lưu": Gửi toàn bộ dữ liệu cấu hình đã thay đổi lên Server
     * Hàm này sẽ kiểm tra Tab hiện tại (Module/Tầng/Khu vực/Vị trí) để gọi API tương ứng
     */
    const handleSave = async () => {
        if (isSaving) return;
        if (selectedTab === 'module' && Object.keys(towerDrafts).length) {
            notify.warning('Vui lòng chọn thiết lập trước khi lưu cấu hình!');
            return;
        }
        setIsSaving(true);
        const snapshot = {
            modules: [...modules],
            regions: [...regions],
            areas: [...areas],
            nodes: { ...savedNodes },
            positionItems: [...positionItems]
        };

        try {
            // 2. Compute final data locally for API
            const currentSelectedArr = Array.from(selectedCells);

            // This local array is the "Source of Truth" for the current API call
            const finalAreas = areas.map(a => {
                if (a.id === editingId && activeTab === 'area') {
                    // Force the current editing session data into the object
                    return { ...a, nodes: currentSelectedArr, isModified: true };
                }
                return a;
            });

            const finalFloors = regions.map(f => {
                if (f.id === editingId && activeTab === 'region') {
                    return { ...f, nodes: currentSelectedArr, isModified: true };
                }
                return f;
            });

            if (isElevation) {
                let result: any;
                if (selectedTab === 'grid') {
                    setSavingGrid(true);
                    try {
                        const rawRows = (gridRows ?? (ctx.hasElevation ? String(ctx.rows) : "")).trim();
                        const rawCols = (gridColumns ?? (ctx.hasElevation ? String(ctx.columns) : "")).trim();
                        if (!rawRows || !rawCols) {
                            notify.warning('Vui lòng nhập đầy đủ số hàng và số cột.');
                            return;
                        }
                        const targetRows = Number(rawRows);
                        const targetCols = Number(rawCols);
                        if (!Number.isInteger(targetRows) || targetRows <= 0 || targetRows > 32767) {
                            notify.warning('Số hàng phải là số nguyên từ 1 đến 32767.');
                            return;
                        }
                        if (!Number.isInteger(targetCols) || targetCols <= 0 || targetCols > 32767) {
                            notify.warning('Số cột phải là số nguyên từ 1 đến 32767.');
                            return;
                        }
                        if (ctx.hasElevation && (targetRows < minRequiredRows || targetCols < minRequiredCols)) {
                            notify.warning(`Kích thước tối thiểu để không cắt mất dữ liệu đang có là ${minRequiredRows} hàng × ${minRequiredCols} cột.`);
                            return;
                        }
                        const res = await saveElevationGrid(id, targetRows, targetCols);
                        if (!res || typeof res !== 'object') throw new Error('Không thể lưu kích thước lưới kho.');
                        if ('error' in res) throw new Error(String(res.error));

                        const currentWh = warehouses.find(w => w.id === id);
                        if (whCode.trim() && whName.trim() && (whCode.trim() !== (currentWh?.code || '') || whName.trim() !== (currentWh?.name || ''))) {
                            const whRes = await updateWarehouse(id, {
                                code: whCode.trim(),
                                name: whName.trim(),
                                warehouse_type: ctx.warehouseType === 'MANUAL' ? 'MANUAL' : 'AUTOMATED',
                                number_tower: manualModuleCount,
                            });
                            if (typeof whRes === 'string' || whRes?.error) {
                                throw new Error(whRes?.error || whRes);
                            }
                        }

                        refreshFloor();
                        refreshGlobal();
                        notify.success('Đã lưu cấu hình kho.');
                        return;
                    } catch (err: any) {
                        throw new Error(err.message || 'Không thể lưu cấu hình kho.');
                    } finally {
                        setSavingGrid(false);
                    }
                } else if (activeTab === 'region') {
                    const error = validateMapLayout(finalFloors, ctx.rows, ctx.columns);
                    if (error) throw new Error(error);
                    result = await saveTowerMap(id, modules.map(module => ({
                        ...(module.isNew || module.id.startsWith('new_') ? {} : { id: module.id }),
                        code: module.code,
                        name: module.name,
                        ...(module.status ? { status: module.status } : {}),
                        ...(module.plc_ip_address !== undefined ? { plc_ip_address: module.plc_ip_address } : {}),
                        ...(module.max_capacity_kg !== undefined ? { max_capacity_kg: module.max_capacity_kg } : {}),
                        nodes: (() => {
                            const cells = finalFloors.filter(f => f.moduleId === module.id).flatMap(f => f.nodes);
                            const bottom = cells.reduce((min, cell) => Math.min(min, Number(cell.split(',')[0])), Infinity);
                            return cells.map(cell => {
                                const [r, c] = cell.split(',').map(Number);
                                const previous = savedNodes[`map_${currentMapScopeId}:${cell}`];
                                const old = previous?.regionId === module.id ? previous : undefined;
                                return {
                                    ...(old?.nodeId ? { id: old.nodeId } : {}),
                                    code: old?.code || `${module.code}-${c + 1}-${r + 1}`,
                                    name: old?.name || `${module.code}-${c + 1}-${r + 1}`,
                                    x: c + 1, y: r + 1,
                                    level_number: r - bottom + 1,
                                };
                            });
                        })(),
                    })));
                } else if (activeTab === 'area') {
                    const zones = finalAreas.map(area => {
                        const region = finalFloors.find(f => f.id === area.regionId);
                        const isFloor = area.zoneScope === 'FLOOR' || !area.regionId;
                        if (isFloor) {
                            return {
                                ...(area.isNew ? {} : { id: area.id }),
                                zone_scope: 'FLOOR' as const,
                                tower_id: null,
                                name: area.name, code: area.code, zone_type_id: area.zoneTypeId,
                                node_ids: [],
                                floor_cells: area.nodes.map(cell => {
                                    const [row, column] = cell.split(',').map(Number);
                                    return { x: column + 1, y: row + 1 };
                                }),
                            };
                        }
                        if (!region?.moduleId) throw new Error('Khu vực chưa được gán module.');
                        const nodeIds = area.nodes.map(cell => savedNodes[`map_${currentMapScopeId}:${cell}`]?.nodeId);
                        if (!nodeIds.length || nodeIds.some(value => !value)) throw new Error('Khu vực chưa khai báo vị trí.');
                        return {
                            ...(area.isNew ? {} : { id: area.id }),
                            zone_scope: 'TOWER' as const,
                            tower_id: region.moduleId,
                            name: area.name, code: area.code, zone_type_id: area.zoneTypeId,
                            node_ids: nodeIds,
                        };
                    });
                    result = await saveTowerMapZones(id, zones);
                } else if (activeTab === 'position') {
                    const selectedList = Array.from(selectedCells);
                    if (selectedList.length === 0) throw new Error('Vui lòng chọn ít nhất một vị trí.');
                    if (selectedList.length === 1) {
                        const cell = selectedList[0];
                        const node = savedNodes[`map_${currentMapScopeId}:${cell}`];
                        if (!node?.nodeId) throw new Error('Vị trí chưa được lưu.');
                        if (!posName.trim()) throw new Error('Vui lòng nhập tên vị trí.');
                        const location = allLocations.find(l => l.node_id === node.nodeId);
                        const isTowerStorage = Boolean(location && location.location_scope !== 'FLOOR' && node.nodeType !== 'FLOOR');
                        const address: { side_code?: string; level_number?: number } = {};
                        if (isTowerStorage) {
                            const level = Number(levelNumber);
                            if (!sideCode.trim() || !Number.isSafeInteger(level) || level < 1) throw new Error('Vui lòng nhập bên chứa và mức khay hợp lệ.');
                            address.side_code = sideCode.trim(); address.level_number = level;
                        }
                        const previousValue = typeof node.value === 'string' ? node.value : node.value == null ? '' : JSON.stringify(node.value);
                        result = await saveTowerNode(id, node.nodeId, {
                            name: posName.trim(), qrcode: posQrCode,
                            ...(nodeValue !== previousValue ? { value: nodeValue } : {}),
                            directions: serializeNodeDirections(posDirections),
                            ...address,
                        });
                    } else {
                        const nodesToUpdate = selectedList.map(cell => savedNodes[`map_${currentMapScopeId}:${cell}`]);
                        if (nodesToUpdate.some(n => !n?.nodeId)) {
                            throw new Error('Có ô được chọn chưa thuộc node đã lưu. Vui lòng lưu Module kho trước.');
                        }
                        const serializedDirs = serializeNodeDirections(posDirections);
                        const results = await Promise.all(
                            nodesToUpdate.map(n => saveTowerNode(id, n!.nodeId!, { directions: serializedDirs }))
                        );
                        const failed = results.find(r => typeof r === 'string' || (r && typeof r === 'object' && 'error' in r && Boolean((r as { error?: unknown }).error)));
                        result = failed || { success: true };
                    }
                }
                if (typeof result === 'string' || result?.error) {
                    restoreSnapshot(snapshot);
                    notify.error(String(result?.error || result));
                    return;
                }
                clearModifiedFlags(); clearDeleteQueue();
                setUnlockedModuleIds(new Set());
                setUnlockedAreaIds(new Set());
                setEditingId(null); setSelectedCells(new Set()); setInitialEditingKeys(new Set());
                refreshFloor(); refreshGlobal();
                notify.success('Lưu cấu hình tower thành công');
                return;
            }

            throw new Error('Kho tháp sử dụng cấu hình bản đồ 2D chung.');
        } catch (error: any) {
            console.error("Save error:", error);
            restoreSnapshot(snapshot);
            notify.error(`Lưu thất bại: ${error.message || "Vui lòng kiểm tra lại"}`);
        } finally {
            setIsSaving(false);
        }
    };

    /**
     * Nút "Hủy": Hủy bỏ toàn bộ các item mới tạo (chưa lưu) và xóa các thay đổi nháp
     */
    const handleCancel = () => {
        setTowerDrafts({});
        setUnlockedModuleIds(new Set());
        setUnlockedAreaIds(new Set());
        setPickingTowerAnchor(null);
        discardUnsaved();
        clearDeleteQueue();
        setEditingId(null);
        setSelectedCells(new Set());
        setInitialEditingKeys(new Set());
    };

    /**
     * Xử lý khi người dùng chuyển Tab (từ Module sang Tầng, Tầng sang Khu vực...)
     * Sẽ hiện cảnh báo nếu đang có thay đổi chưa được lưu
     */
    const handleTabChange = (val: TabKey) => {
        if (val === selectedTab && !towerAreaRegionId) return;
        if (selectedTab === 'module' && Object.keys(towerDrafts).length) {
            notify.warning('Vui lòng xác nhận lưu trước khi chuyển tab!');
            return;
        }
        setPickingTowerAnchor(null);
        if (isElevation && selectedTab === 'module' &&
            (modules.some(m => m.isModified) || regions.some(f => f.isModified || f.isNew))) {
            notify.warning('Vui lòng lưu cấu hình module trước khi chuyển sang bước tiếp theo.');
            return;
        }
        const hasUnsaved =
            regions.some(f => f.isModified || (f.isNew && f.nodes.length > 0)) ||
            areas.some(a => a.isModified || (a.isNew && Boolean(a.name.trim() || a.code.trim() || a.zoneTypeId || a.nodes.length > 0))) ||
            positionItems.some(p => p.isNew) ||
            zonesToDelete.length > 0 ||
            regionsToDelete.length > 0;
        if (hasUnsaved) {
            setConfirmModal({
                open: true,
                title: 'Xác nhận chuyển tab',
                content: 'Bạn có các thay đổi chưa lưu. Nếu chuyển tab, các mục mới chưa lưu sẽ bị xóa. Bạn có chắc chắn?',
                onConfirm: () => {
                    setTowerDrafts({});
                    setPickingTowerAnchor(null);
                    discardUnsaved();
                    clearDeleteQueue();
                    setTowerAreaRegionId(null);
                    setAreaKeys([]);
                    setActiveTab(val);
                    setInitialEditingKeys(new Set());
                    setConfirmModal(prev => ({ ...prev, open: false }));
                }
            });
        } else {
            discardUnsaved();
            setTowerAreaRegionId(null);
            setAreaKeys([]);
            setActiveTab(val);
            setEditingId(null);
            setSelectedCells(new Set());
            setInitialEditingKeys(new Set());
        }
    };

    /* ---- Active collapse keys per tab ---- */
    const [moduleKeys, setModuleKeys] = useState<string[]>([modules[0]?.id ?? ""]);
    const [regionKeys, setRegionKeys] = useState<string[]>([]);
    const [areaKeys, setAreaKeys] = useState<string[]>([]);
    const [positionKeys, setPositionKeys] = useState<string[]>([]);

    useEffect(() => {
        if (filteredRegions.length > 0) {
            const lastId = filteredRegions[filteredRegions.length - 1].id;
            if (!regionKeys.includes(lastId)) setRegionKeys(prev => [...prev, lastId]);
        }
    }, [filteredRegions.length]);

    useEffect(() => {
        if (filteredAreas.length > 0) {
            const lastArea = filteredAreas[filteredAreas.length - 1];
            if (lastArea.isNew && !areaKeys.includes(lastArea.id)) {
                setAreaKeys([lastArea.id]);
            }
        }
    }, [filteredAreas.length]);

    useEffect(() => {
        if (filteredPositionItems.length > 0) {
            const lastId = filteredPositionItems[filteredPositionItems.length - 1].key;
            if (!positionKeys.includes(lastId)) setPositionKeys(prev => [...prev, lastId]);
        }
    }, [filteredPositionItems.length]);

    useEffect(() => {
        if (activeTab === "position" && selectedCells.size > 0) {
            const selectedArr = Array.from(selectedCells);
            const firstCell = selectedArr[0];
            const [r, c] = firstCell.split(',').map(Number);
            const prefix = `map_${currentMapScopeId}:`;
            const firstNode = savedNodes[`${prefix}${firstCell}`];
            const loc = allLocations?.find(l =>
                (l.node_id && firstNode?.nodeId && l.node_id === firstNode.nodeId) ||
                (l.x === c + 1 && l.y === r + 1)
            );

            if (firstNode || loc) {
                if (isSingleSelect) setPosQrCode(firstNode?.qrCode || loc?.qrcode || "");
                if (firstNode?.directions) setPosDirections(firstNode.directions);
                setPosName(loc?.name || firstNode?.name || loc?.code || "");
            }
        } else if (activeTab === "position" && selectedCells.size === 0) {
            setPosName("");
            setPosQrCode("");
            setPosDirections({ up: false, right: false, down: false, left: false });
        }
    }, [selectedCells, activeTab, savedNodes, isSingleSelect, allLocations, currentMapScopeId]);

    // Sync selection back to the item being edited in real-time
    useEffect(() => {
        if (editingId) {
            const currentKeys = Array.from(selectedCells);
            if (activeTab === 'region') {
                const fl = regions.find(f => f.id === editingId);
                const isChanged = fl && (fl.nodes.length !== currentKeys.length || fl.nodes.some((k, i) => k !== currentKeys[i]));
                if (isChanged) updateRegion(editingId, { nodes: currentKeys });
            } else if (activeTab === 'area') {
                const ar = areas.find(a => a.id === editingId);
                if (ar) {
                    let newFloorId = ar.regionId;
                    if (currentKeys.length > 0) {
                        const firstCell = currentKeys[0];
                        const matchedFloor = regions.find(f => f.nodes.includes(firstCell));
                        if (matchedFloor && matchedFloor.id !== newFloorId) {
                            newFloorId = matchedFloor.id;
                        }
                    }

                    const isChanged = ar.nodes.length !== currentKeys.length || ar.nodes.some((k, i) => k !== currentKeys[i]) || newFloorId !== ar.regionId;
                    if (isChanged) {
                        updateArea(editingId, { nodes: currentKeys, regionId: newFloorId });
                    }
                }
            }
        }
    }, [selectedCells, editingId, activeTab, regions, areas, updateRegion, updateArea, removeNodes]);
    // chọn hướng đi ảnh thay đổi 
    const positionPreviewImg = useMemo(() => {
        // if (activeTab !== 'position') return 'node.svg';
        let areaType = "";
        if (selectedCells.size > 0) {
            const firstCell = Array.from(selectedCells)[0];
            const area = filteredAreas.find(a => a.nodes.includes(firstCell));
            areaType = area?.areaType || "";
        }
        return getSelectedTileName(posDirections, areaType);
    }, [posDirections, selectedCells, filteredAreas, activeTab]);

    // Auto-open and scroll to the collapse item when editingId changes
    useEffect(() => {
        if (editingId) {
            // Ensure the collapse is open
            if (activeTab === 'region') {
                if (isElevation) {
                    const moduleId = regions.find(f => f.id === editingId)?.moduleId;
                    if (moduleId) setModuleKeys([moduleId]);
                } else {
                    setRegionKeys(prev => prev.includes(editingId) ? prev : [...prev, editingId]);
                }
            } else if (activeTab === 'area') {
                setAreaKeys([editingId]);

            } else if (activeTab === 'position') {
                setPositionKeys(prev => prev.includes(editingId) ? prev : [...prev, editingId]);
            }

            // Scroll to the item
            // Use a small delay to ensure the DOM is updated/expanded
            const timer = setTimeout(() => {
                const element = document.getElementById(`collapse-item-${editingId}`);
                if (element) {
                    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
            }, 300);
            return () => clearTimeout(timer);
        }
    }, [editingId, activeTab, isElevation, regions]);

    /* ---- Options for select dropdowns ---- */
    const moduleOptions = modules.filter(m => m.name).map(m => ({ value: m.id, label: m.name || m.id }));
    const areaPresets = towerAreaRegionId ? [
        { type: 'STORAGE', name: 'Dãy khay trái', column: 0 },
        { type: 'LIFTER', name: 'Trục lifter', column: 1 },
        { type: 'STORAGE', name: 'Dãy khay phải', column: 2 },
    ] : [
        { type: 'MOVING', name: 'Đường di chuyển' },
        { type: 'INBOUND', name: 'Cổng nhập' },
        { type: 'OUTBOUND', name: 'Cổng xuất' },
        { type: 'WAITING', name: 'Khu chờ' },
        { type: 'BUFFER', name: 'Khu đệm' },
    ];
    const areaRegion = filteredRegions.find(region => region.id === towerAreaRegionId);
    const towerColumns = [...new Set(areaRegion?.nodes.map(cell => Number(cell.split(',')[1])))].sort((a, b) => a - b);
    const configureAreaPreset = (preset: { type: string; name: string; column?: number }) => {
        const zoneType = zoneTypes.find(type => type.code === preset.type);
        if (!zoneType) return;
        const column = preset.column === undefined || towerColumns.length !== 3 ? undefined : towerColumns[preset.column];
        const targetCells = column === undefined ? [] : (areaRegion?.nodes ?? []).filter(cell => Number(cell.split(',')[1]) === column);
        const currentAreas = filteredAreas.map(area => area.id === editingId ? { ...area, nodes: [...selectedCells] } : area);
        const existing = currentAreas.find(area => area.zoneTypeId === zoneType.id &&
            (area.name === preset.name || targetCells.some(cell => area.nodes.includes(cell))));
        if (existing) {
            if (existing.id !== editingId) handleEdit(existing.id, existing.nodes);
            return;
        }
        if (editingId) saveAreaNodes(editingId, [...selectedCells]);
        const taken = new Set(currentAreas.flatMap(area => area.nodes));
        const regionId = towerAreaRegionId || (areaRegionIds.size === 1 ? [...areaRegionIds][0] : '');
        const codePrefix = modules.find(module => module.id === areaRegion?.moduleId)?.code || 'SAN';
        const code = [codePrefix, preset.type, preset.column === undefined ? '' : preset.column + 1].filter(Boolean).join('-');
        let uniqueCode = code;
        for (let suffix = 2; areas.some(area => area.code === uniqueCode); suffix++) uniqueCode = `${code}-${suffix}`;
        addArea(regionId, {
            name: preset.name, code: uniqueCode, zoneTypeId: zoneType.id,
            areaType: ZONE_TYPE_MAP[preset.type], nodes: targetCells.filter(cell => !taken.has(cell)),
        });
    };
    const regionOptions = filteredRegions.filter(f => f.name).map(f => ({ value: f.id, label: isElevation ? (modules.find(m => m.id === f.moduleId)?.name || f.name) : f.name }));


    const areaEditor = activeTab === 'area' ? (
        <div className="flex flex-col ">
            <Collapse
                activeKey={areaKeys}
                onChange={(k) => setAreaKeys(k as string[])}
                expandIcon={({ isActive }) => <DownOutlined rotate={isActive ? -180 : 0} style={{ color: "#076EB8", fontSize: 12 }} />}
                expandIconPlacement="end" collapsible="header"
                style={{ background: "transparent", border: "none" }}
                styles={collapseStyles}
                items={filteredAreas.map((area, idx) => {
                    const isAreaUnlocked = Boolean(area.isNew) || unlockedAreaIds.has(area.id);
                    const isAreaFieldsDisabled = !isAreaUnlocked;
                    return {
                        key: area.id,
                        label: (
                            <div
                                className="w-full "
                                onClick={() => {
                                    if (editingId !== area.id) handleEdit(area.id, area.nodes);
                                }}
                            >
                                <span className="font-normal text-[#076EB8] text-[14px]">{area.name || `Khu vực ${idx + 1}`}</span>
                            </div>
                        ),
                        style: { marginBottom: 12, border: "0.5px solid #076EB8", borderRadius: "8px", overflow: "hidden", background: "#fff", boxShadow: "0px 4px 4px 0px rgba(0, 0, 0, 0.05)", },
                        children: (
                            <div>
                                <div className="h-[0.5px] bg-[#076EB8] mx-4 " />
                                <div id={`collapse-item-${area.id}`} className={`flex flex-col gap-3 pt-3 pb-2 px-2.5 ${area.id === editingId && 'bg-[#F8FCFF]'}`}>
                                    <FormRow label="Phạm vi" required>
                                        <CustomSelect
                                            className="!text-[#54545499] !h-[35px] !rounded-[8px]"
                                            placeholder="Mặt sàn (Floor)"
                                            options={[
                                                { value: '__FLOOR__', label: 'Mặt sàn (Floor)' },
                                                ...regionOptions.filter(option => areaRegionIds.has(option.value)),
                                            ]}
                                            value={area.regionId || '__FLOOR__'}
                                            onChange={(v) => updateArea(area.id, { regionId: v === '__FLOOR__' ? '' : v, zoneScope: v === '__FLOOR__' ? 'FLOOR' : 'TOWER' })}
                                            disabled
                                            suffixIcon={
                                                <svg width="14.45" height="7.16" viewBox="0 0 18 9" fill="none" xmlns="http://www.w3.org/2000/svg">
                                                    <path d="M8.6675 8.5975C7.9675 8.5975 7.2675 8.3275 6.7375 7.7975L0.2175 1.2775C-0.0725 0.987499 -0.0725 0.5075 0.2175 0.2175C0.5075 -0.0725 0.9875 -0.0725 1.2775 0.2175L7.7975 6.7375C8.2775 7.2175 9.0575 7.2175 9.5375 6.7375L16.0575 0.2175C16.3475 -0.0725 16.8275 -0.0725 17.1175 0.2175C17.4075 0.5075 17.4075 0.987499 17.1175 1.2775L10.5975 7.7975C10.0675 8.3275 9.3675 8.5975 8.6675 8.5975Z" fill="#076EB8" />
                                                </svg>
                                            }
                                        />
                                    </FormRow>
                                    <FormRow label="Loại khu vực" required>
                                        <CustomSelect
                                            disabled={isAreaFieldsDisabled}
                                            className={`!h-[35px] !rounded-[8px] ${isAreaFieldsDisabled ? '!text-[#54545499] [&_.ant-select-selection-item]:!text-[#54545499]' : '!text-[#484848]'}`}
                                            placeholder="Chọn loại khu vực"
                                            options={zoneTypes.map(zt => ({ value: zt.id, label: zt.name }))}
                                            value={area.zoneTypeId || undefined}
                                            onChange={(v) => {
                                                const selected = zoneTypes.find(zt => zt.id === v);
                                                const mappedType = selected ? ZONE_TYPE_MAP[selected.code] : '';
                                                updateArea(area.id, {
                                                    zoneTypeId: v,
                                                    areaType: mappedType,
                                                });
                                            }}
                                        />
                                    </FormRow>
                                    <FormRow label="Tên khu vực" required>
                                        <CustomInput disabled={isAreaFieldsDisabled} className={`!h-[35px] !rounded-[8px] ${isAreaFieldsDisabled ? '!text-[#54545499]' : '!text-[#484848]'}`} placeholder="Nhập tên khu vực" value={area.name} onChange={(e) => updateArea(area.id, { name: e.target.value })} />
                                    </FormRow>
                                    <FormRow label="Mã khu vực" required>
                                        <CustomInput disabled={isAreaFieldsDisabled} className={`!h-[35px] !rounded-[8px] ${isAreaFieldsDisabled ? '!text-[#54545499]' : '!text-[#484848]'}`} placeholder="Nhập mã khu vực" value={area.code} onChange={(e) => updateArea(area.id, { code: e.target.value })} />
                                    </FormRow>
                                    <FormRow label="Vị trí" required>
                                        <div className="flex flex-col gap-1">
                                            <span className="text-[12px] text-[#484848] truncate">Đã chọn: {editingId === area.id ? selectedCells.size : area.nodes.length} vị trí</span>
                                            <SelectedCellsTags
                                                cells={editingId === area.id ? Array.from(selectedCells) : area.nodes}
                                                canRemove={editingId === area.id && isAreaUnlocked}
                                                onRemove={(cell) => { const n = new Set(selectedCells); n.delete(cell); setSelectedCells(n); }}
                                            />
                                        </div>
                                    </FormRow>

                                    <ActionIcons
                                        onEdit={() => {
                                            if (unlockedAreaIds.has(area.id)) {
                                                setUnlockedAreaIds(prev => {
                                                    const next = new Set(prev);
                                                    next.delete(area.id);
                                                    return next;
                                                });
                                                if (editingId === area.id) {
                                                    saveAreaNodes(area.id, Array.from(selectedCells));
                                                    setEditingId(null);
                                                    setSelectedCells(new Set());
                                                    setInitialEditingKeys(new Set());
                                                }
                                            } else {
                                                setUnlockedAreaIds(prev => {
                                                    const next = new Set(prev);
                                                    next.add(area.id);
                                                    return next;
                                                });
                                                handleEdit(area.id, area.nodes);
                                            }
                                        }}
                                        onDelete={() => removeArea(area.id)}
                                    />
                                </div>
                            </div>
                        ),
                    };
                })}
            />
            {(!towerAreaRegionId || areaRegionIds.size > 0) && <AddButton label="Thêm khu vực" onClick={() => {
                if (editingId) saveAreaNodes(editingId, Array.from(selectedCells));
                addArea(towerAreaRegionId || (areaRegionIds.size === 1 ? [...areaRegionIds][0] : ''));
            }} />}
        </div>
    ) : null;

    return (
        <ModalThemeProvider>
            <div className="flex flex-col bg-white rounded-[20px] h-full font-inter relative overflow-hidden">
                {isLoading && (
                    <div className="absolute inset-0 z-[2000] flex items-center justify-center bg-white/70 backdrop-blur-[2px] ">
                        <LoadingComponent />
                    </div>
                )}
                <div className="flex flex-row justify-between items-center py-[15px] px-[15px] pb-0 mb-[15px] shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                        <button
                            type="button"
                            onClick={() => router.push('/warehouse')}
                            className="flex items-center justify-center w-8 h-8 rounded-full hover:bg-gray-100 text-[#141416] hover:text-[#076EB8] transition-colors cursor-pointer shrink-0"
                            title="Quay lại danh sách kho"
                        >
                            <ArrowLeftOutlined className="text-[16px]" />
                        </button>
                        <div className="flex items-center gap-2.5 truncate">
                            <p className="text-[16px] font-medium text-[#141416] truncate">
                                Thiết lập cấu hình kho{displayWarehouseName ? `: ${displayWarehouseName}` : ''}
                            </p>
                        </div>
                    </div>


                </div>

                <div className="flex flex-col lg:flex-row flex-1 min-h-0 border-t-[0.5px] border-[#D9D9D9] ">
                    <div className={`flex flex-col  border-b lg:border-b-0 lg:border-r border-[#D9D9D9] pt-[10px] pr-[15px] pl-[15px] w-full lg:w-[440px] shrink-0 gap-[15px] relative h-full overflow-hidden`}>
                        {/* chuyển tab ở cấu hình  */}
                        <ConfigProvider
                            theme={{
                                components: {
                                    Segmented: {
                                        trackBg: "#FFFFFF",
                                        itemColor: "#076EB8",
                                        itemHoverBg: "transparent",
                                        itemHoverColor: "#076EB8",
                                        itemActiveBg: "#E6F3FC",
                                        itemSelectedBg: "#076EB8",
                                        itemSelectedColor: "#ffffff",
                                        controlHeight: 36,
                                        borderRadius: 100,
                                        borderRadiusSM: 100,
                                        borderRadiusXS: 100,
                                    }
                                }
                            }}
                        >
                            <Segmented
                                size="middle" shape="round" value={towerAreaRegionId ? 'module' : selectedTab}
                                onChange={(val) => handleTabChange(val as TabKey)}
                                options={getWarehouseConfigTabs(isManualWarehouse, ctx.mapView, viewMode)} block
                                style={{ border: "0.5px solid #076EB8", borderRadius: 100, padding: 0, fontSize: 14 }}
                                className="!h-[36px]"
                            />
                        </ConfigProvider>

                        <div className="flex-1 mr-[-15px] flex flex-col gap-[15px] overflow-hidden min-h-0">
                            {selectedTab === "grid" && (
                                <OverlayScrollbarsComponent
                                    defer
                                    options={{ scrollbars: { visibility: 'auto', autoHide: 'leave' } }}
                                    className="w-full max-h-[580px] lg:max-h-[calc(100vh-280px)]"
                                >
                                    <div className="flex flex-col gap-3 pr-[15px] pl-[1px] pb-4">
                                        <div
                                            className="rounded-[8px] overflow-hidden bg-white shadow-[0px_4px_4px_0px_rgba(0,0,0,0.05)]"
                                            style={{ border: "0.5px solid #076EB8" }}
                                        >
                                            <div className="h-[40px] px-4 flex items-center justify-between bg-white">
                                                <span className="font-semibold text-[#076EB8] text-[14px]">
                                                    {whName || displayWarehouseName || "Thông tin kho"}
                                                </span>
                                            </div>
                                            <div className="h-[0.5px] bg-[#076EB8] mx-4" />
                                            <div className="flex flex-col gap-3 pt-3 pb-3 px-3 bg-[#F8FCFF]">
                                                <FormRow label="Mã kho" required>
                                                    <CustomInput
                                                        className="!h-[32px] !text-[#484848] !rounded-[8px]"
                                                        placeholder="Nhập mã kho"
                                                        value={whCode}
                                                        onChange={e => setWhCode(e.target.value)}
                                                    />
                                                </FormRow>
                                                <FormRow label="Tên kho" required>
                                                    <CustomInput
                                                        className="!h-[32px] !text-[#484848] !rounded-[8px]"
                                                        placeholder="Nhập tên kho"
                                                        value={whName}
                                                        onChange={e => setWhName(e.target.value)}
                                                    />
                                                </FormRow>
                                                <FormRow label="Số dãy (Hàng)" required>
                                                    <CustomNumberInput
                                                        className="h-[32px] !rounded-[8px]"
                                                        min={ctx.hasElevation ? minRequiredRows : 1}
                                                        max={32767}
                                                        placeholder="Nhập số hàng "
                                                        value={gridRows ?? (ctx.hasElevation ? String(ctx.rows) : "")}
                                                        onChange={(val) => setGridRows(val)}
                                                        onBelowMin={(min) => notify.warning(`Số hàng không được nhỏ hơn ${min} (đang có dữ liệu trên bản đồ).`)}
                                                    />
                                                </FormRow>
                                                <FormRow label="Số cột" required>
                                                    <CustomNumberInput
                                                        className="h-[32px] !rounded-[8px]"
                                                        min={ctx.hasElevation ? minRequiredCols : 1}
                                                        max={32767}
                                                        placeholder="Nhập số cột "
                                                        value={gridColumns ?? (ctx.hasElevation ? String(ctx.columns) : "")}
                                                        onChange={(val) => setGridColumns(val)}
                                                        onBelowMin={(min) => notify.warning(`Số cột không được nhỏ hơn ${min} (đang có dữ liệu trên bản đồ).`)}
                                                    />
                                                </FormRow>
                                                <FormRow label="Số module kho">
                                                    <CustomInput
                                                        disabled
                                                        className="!h-[32px] !text-[#484848] !rounded-[8px]"
                                                        value={manualModuleCount}
                                                    />
                                                </FormRow>
                                            </div>
                                        </div>
                                    </div>
                                </OverlayScrollbarsComponent>
                            )}

                            {(selectedTab === "module" || towerAreaRegionId) && (
                                <OverlayScrollbarsComponent
                                    defer
                                    options={{
                                        scrollbars: {
                                            visibility: 'hidden',
                                        },
                                    }}
                                    className="w-full max-h-[580px] lg:max-h-[calc(100vh-280px)]"
                                >

                                    <div className="flex flex-col pr-[15px] pl-[1px] pb-4">
                                        <Collapse
                                            activeKey={moduleKeys}
                                            onChange={(k) => setModuleKeys(k as string[])}
                                            expandIcon={({ isActive }) => <DownOutlined rotate={isActive ? -180 : 0} style={{ color: "#076EB8", fontSize: 12 }} />}
                                            expandIconPlacement="end" collapsible="header"
                                            style={{ background: "transparent", border: "none" }}
                                            styles={collapseStyles}
                                            items={modules.map((mod, modIdx) => {
                                                const modRegion = filteredRegions.find(f => f.moduleId === mod.id);
                                                const regionNodesList = modRegion?.nodes || [];
                                                const distinctRows = regionNodesList.length > 0 ? new Set(regionNodesList.map(k => Number(k.split(',')[0]))).size : 1;
                                                const distinctCols = regionNodesList.length > 0 ? new Set(regionNodesList.map(k => Number(k.split(',')[1]))).size : 3;
                                                const typeLabel = "Tháp";
                                                const isEditingThisMod = Boolean(modRegion && editingId === modRegion.id);
                                                const isPositionSectionOpen = modulePositionOpenMap[mod.id] ?? Boolean(mod.isNew);
                                                const isModuleUnlocked = Boolean(mod.isNew) || unlockedModuleIds.has(mod.id);
                                                const isModuleFieldsDisabled = Boolean(towerAreaRegionId) || !isModuleUnlocked;

                                                const draft = towerDrafts[mod.id];
                                                const updateDraft = (value: { levels?: number; cols?: number; anchor?: string }) => {
                                                    setTowerDrafts(prev => ({ ...prev, [mod.id]: { ...prev[mod.id], ...value } }));
                                                };
                                                const clearDraft = () => {
                                                    setTowerDrafts(prev => {
                                                        const next = { ...prev };
                                                        delete next[mod.id];
                                                        return next;
                                                    });
                                                    setPickingTowerAnchor(current => current === mod.id ? null : current);
                                                };
                                                const applyTower = () => {
                                                    const levels = draft?.levels ?? (regionNodesList.length ? distinctRows : 5);
                                                    const targetCols = draft?.cols ?? (regionNodesList.length ? distinctCols : 3);
                                                    if (!Number.isSafeInteger(levels) || levels < 1 || levels > 100) {
                                                        notify.warning('Nhập số tầng từ 1 đến 100.');
                                                        return;
                                                    }
                                                    if (!Number.isSafeInteger(targetCols) || targetCols < 1 || targetCols > 50) {
                                                        notify.warning('Nhập số dãy từ 1 đến 50.');
                                                        return;
                                                    }
                                                    if (!regionNodesList.length && !draft?.anchor) {
                                                        notify.warning('Vui lòng chọn 1 ô trên bản đồ làm vị trí bắt đầu.');
                                                        return;
                                                    }
                                                    const coordinates = regionNodesList.map(cell => cell.split(',').map(Number));
                                                    let nextCells: string[];
                                                    if (draft?.anchor) {
                                                        const [row, column] = draft.anchor.split(',').map(Number);
                                                        const baseRow = projectRow(row, ctx.rows, ctx.mapView);
                                                        const cells = buildStandingTowerCells(column, baseRow, levels, ctx.rows, ctx.columns, targetCols);
                                                        if (!cells) {
                                                            notify.error('Không đủ ô phía trên hoặc bên phải vị trí bắt đầu.');
                                                            return;
                                                        }
                                                        nextCells = cells.map(cell => {
                                                            const [screenRow, col] = cell.split(',').map(Number);
                                                            return `${projectRow(screenRow, ctx.rows, ctx.mapView)},${col}`;
                                                        });
                                                    } else {
                                                        const columns = [...new Set(coordinates.map(([, col]) => col))];
                                                        const minCol = Math.min(...columns);
                                                        const rows = coordinates.map(([row]) => row);
                                                        const base = Math.min(...rows) - 1;
                                                        if (regionNodesList.length !== columns.length * (Math.max(...rows) - base)) {
                                                            notify.warning('Bố trí hiện tại có ô trống giữa các tầng. Hãy chọn lại vị trí bắt đầu hoặc chỉnh trực tiếp trên lưới.');
                                                            return;
                                                        }
                                                        if (base + levels >= ctx.rows || minCol + targetCols > ctx.columns) {
                                                            notify.error('Không đủ hàng hoặc cột trên bản đồ cho cấu hình mới.');
                                                            return;
                                                        }
                                                        nextCells = Array.from({ length: levels }, (_, index) =>
                                                            Array.from({ length: targetCols }, (__, offset) => `${base + index + 1},${minCol + offset}`)).flat();
                                                    }
                                                    const occupied = new Set(regions.filter(region => region.id !== modRegion?.id).flatMap(region => region.nodes));
                                                    if (nextCells.some(cell => occupied.has(cell))) {
                                                        notify.error('Vùng tháp mới trùng với ô của module khác hoặc ô mặt sàn.');
                                                        return;
                                                    }
                                                    saveRegionNodes(mod.id, nextCells);
                                                    setEditingId(null);
                                                    setSelectedCells(new Set());
                                                    clearDraft();
                                                };

                                                return {
                                                    key: mod.id,
                                                    label: (
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-semibold text-[#076EB8] text-[14px]">{mod.name || `Module ${modIdx + 1}`}</span>
                                                            <span className="text-[11px] font-medium text-[#076EB8] bg-[#EEF6FF] border border-[#D6E8FA] px-2 py-0.5 rounded-full">
                                                                {typeLabel}
                                                            </span>
                                                        </div>
                                                    ),
                                                    style: {
                                                        marginBottom: 12,
                                                        border: isEditingThisMod ? "1.5px solid #076EB8" : "0.5px solid #076EB8",
                                                        borderRadius: "8px",
                                                        overflow: "hidden",
                                                        background: "#fff",
                                                        boxShadow: "0px 4px 4px 0px rgba(0, 0, 0, 0.05)"
                                                    },
                                                    children: (
                                                        <div id={`collapse-item-${mod.id}`}>
                                                            <div className="h-[0.5px] bg-[#076EB8] mx-4" />
                                                            <div className="flex flex-col gap-3 pt-3 pb-3 px-4 bg-white">
                                                                <fieldset disabled={isModuleFieldsDisabled} className="flex min-w-0 flex-col gap-3">
                                                                    <FormRow label="Mã module" required>
                                                                        <CustomInput disabled placeholder="Nhập mã" className="!h-[32px] !text-[#54545499] !rounded-[8px]" value={mod.code} onChange={(e) => updateModule(mod.id, { code: e.target.value })} />
                                                                    </FormRow>
                                                                    <FormRow label="Tên module" required>
                                                                        <CustomInput disabled={isModuleFieldsDisabled} placeholder="Nhập tên module" className={`!h-[32px] !rounded-[8px] ${isModuleFieldsDisabled ? '!text-[#54545499]' : '!text-[#484848]'}`} value={mod.name} onChange={(e) => updateModule(mod.id, { name: e.target.value })} />
                                                                    </FormRow>
                                                                    <FormRow label="Cấu hình" required>
                                                                        <div className="grid grid-cols-2 gap-2">
                                                                            <CustomNumberInput
                                                                                disabled={isModuleFieldsDisabled}
                                                                                className="h-[32px] !rounded-[8px]"
                                                                                min={1}
                                                                                max={100}
                                                                                placeholder="Số tầng"
                                                                                value={draft?.levels ?? (regionNodesList.length ? String(distinctRows) : "")}
                                                                                onChange={(val) => {
                                                                                    const parsed = parseInt(val, 10);
                                                                                    updateDraft({ levels: Number.isNaN(parsed) ? undefined : parsed });
                                                                                }}
                                                                            />
                                                                            <CustomNumberInput
                                                                                disabled={isModuleFieldsDisabled}
                                                                                className="h-[32px] !rounded-[8px]"
                                                                                min={1}
                                                                                max={50}
                                                                                placeholder="Số dãy"
                                                                                value={draft?.cols ?? (regionNodesList.length ? String(distinctCols) : "")}
                                                                                onChange={(val) => {
                                                                                    const parsed = parseInt(val, 10);
                                                                                    updateDraft({ cols: Number.isNaN(parsed) ? undefined : parsed });
                                                                                }}
                                                                            />
                                                                        </div>
                                                                    </FormRow>
                                                                    <FormRow label="Tải trọng (kg)">
                                                                        <CustomNumberInput
                                                                            disabled={isModuleFieldsDisabled}
                                                                            min={0}
                                                                            className="h-[32px] !rounded-[8px]"
                                                                            placeholder="Tải trọng tối đa 1 ô (kg)"
                                                                            value={mod.max_capacity_kg != null ? String(mod.max_capacity_kg) : ""}
                                                                            onChange={(val) => updateModule(mod.id, { max_capacity_kg: val === "" ? null : Number(val) })}
                                                                        />
                                                                    </FormRow>
                                                                    <FormRow label="IP PLC">
                                                                        <CustomInput
                                                                            disabled={isModuleFieldsDisabled}
                                                                            placeholder="VD: 192.168.1.10"
                                                                            maxLength={50}
                                                                            className={`!h-[32px] !rounded-[8px] ${isModuleFieldsDisabled ? '!text-[#54545499]' : '!text-[#484848]'}`}
                                                                            value={mod.plc_ip_address || ""}
                                                                            onChange={(e) => updateModule(mod.id, { plc_ip_address: e.target.value })}
                                                                        />
                                                                    </FormRow>
                                                                    <FormRow label="Trạng thái" required>
                                                                        <Select
                                                                            disabled={isModuleFieldsDisabled}
                                                                            style={{ width: "100%", height: 32 }}
                                                                            className={`!rounded-[8px] ${isModuleFieldsDisabled ? '!text-[#54545499] [&_.ant-select-selection-item]:!text-[#54545499]' : '!text-[#484848]'}`}
                                                                            value={mod.status || "NEW"}
                                                                            options={[
                                                                                { label: "Mới tạo", value: "NEW" },
                                                                                { label: "Đang sử dụng", value: "ACTIVE" },
                                                                                { label: "Đang bảo trì", value: "INACTIVE" },
                                                                            ]}
                                                                            onChange={(v) => updateModule(mod.id, { status: v })}
                                                                        />
                                                                    </FormRow>
                                                                </fieldset>
                                                                <div className="rounded-[10px] border border-[#E5E7EB] bg-white p-3 flex flex-col gap-2.5">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setModulePositionOpenMap(prev => ({ ...prev, [mod.id]: !isPositionSectionOpen }))}
                                                                        className="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
                                                                    >
                                                                        <div className="flex items-center gap-2 min-w-0">
                                                                            <img src="/svgMap/khuvucluutruvattu.svg" alt="module" className="w-[18px] h-[18px] shrink-0" />
                                                                            <span className="text-[13px] font-semibold text-[#484848] truncate">Vị trí module trên bản đồ</span>
                                                                        </div>
                                                                        <DownOutlined rotate={isPositionSectionOpen ? 0 : -90} style={{ color: "#076EB8", fontSize: 12 }} />
                                                                    </button>
                                                                    {isPositionSectionOpen && (
                                                                        <>
                                                                            <p className="text-[12px] text-[#8C8C8C] -mt-1">
                                                                                Chọn số tầng, số dãy và vị trí bắt đầu tương ứng trên bản đồ
                                                                            </p>
                                                                            <div className="rounded-lg border border-[#076EB8] bg-white p-2.5 flex flex-col gap-2">
                                                                                <div className="flex items-center justify-between gap-2 text-[12px]">
                                                                                    <span className="text-[#484848]">Vị trí bắt đầu:</span>
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => setPickingTowerAnchor(current => current === mod.id ? null : mod.id)}
                                                                                        className="font-semibold text-right text-[#076EB8] hover:underline cursor-pointer"
                                                                                    >
                                                                                        {draft?.anchor
                                                                                            ? draft.anchor.split(',').map((value, index) => `${index === 0 ? 'Hàng' : 'Cột'} ${Number(value) + 1}`).join(', ')
                                                                                            : pickingTowerAnchor === mod.id
                                                                                                ? 'Đang chọn trên bản đồ...'
                                                                                                : '(Chọn 1 ô trên bản đồ)'}
                                                                                    </button>
                                                                                </div>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={applyTower}
                                                                                    className="w-full h-[34px] rounded-lg flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors bg-[#076EB8] text-white hover:bg-[#065a96] cursor-pointer"
                                                                                >
                                                                                    <AppstoreOutlined className="text-[14px]" />
                                                                                    <span>Thiết lập</span>
                                                                                </button>
                                                                            </div>
                                                                            {regionNodesList.length > 0 ? (
                                                                                <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFAFA] p-2.5 flex flex-col gap-1.5">
                                                                                    <span className="text-[12px] text-[#484848] font-medium">
                                                                                        Đã thiết lập: {regionNodesList.length} vị trí
                                                                                    </span>
                                                                                    <SelectedCellsTags
                                                                                        cells={regionNodesList}
                                                                                        canRemove={false}
                                                                                        onRemove={() => { }}
                                                                                    />
                                                                                </div>
                                                                            ) : (
                                                                                <div className="rounded-lg border border-dashed border-[#D9D9D9] bg-[#FAFAFA] px-3 py-3.5 text-center text-[12px] italic text-[#8C8C8C]">
                                                                                    Chưa có vị trí nào được tạo. Chọn 1 ô trên bản đồ và nhấn &quot;Thiết lập&quot;.
                                                                                </div>
                                                                            )}
                                                                        </>
                                                                    )}
                                                                </div>
                                                                <div className="flex flex-col gap-3 border-t border-[#E5E7EB] pt-2.5">
                                                                    <button type="button"
                                                                        aria-expanded={Boolean(towerAreaRegionId && towerAreaRegionId === modRegion?.id)}
                                                                        onClick={() => {
                                                                            if (towerAreaRegionId && towerAreaRegionId === modRegion?.id) {
                                                                                handleTabChange('module');
                                                                                return;
                                                                            }
                                                                            if (towerAreaRegionId && areas.some(area => area.isNew || area.isModified)) {
                                                                                notify.warning('Hãy lưu khu vực đang chỉnh trước khi mở module khác.');
                                                                                return;
                                                                            }
                                                                            if (!modRegion?.nodes.length || regions.some(region => region.isNew || region.isModified) ||
                                                                                modules.some(module => module.isModified) || Object.keys(towerDrafts).length) {
                                                                                notify.warning('Hãy lưu bố trí module trước khi cấu hình khu vực.');
                                                                                return;
                                                                            }
                                                                            setTowerAreaRegionId(modRegion.id);
                                                                            setEditingId(null);
                                                                            setSelectedCells(new Set());
                                                                            setInitialEditingKeys(new Set());
                                                                            setActiveTab('area');
                                                                        }}
                                                                        className="flex w-full items-center justify-between text-left text-[13px] font-semibold text-[#076EB8]">
                                                                        <span>Cấu hình khu vực thuộc module</span>
                                                                        <DownOutlined rotate={towerAreaRegionId && towerAreaRegionId === modRegion?.id ? 0 : -90} />
                                                                    </button>
                                                                    {towerAreaRegionId && towerAreaRegionId === modRegion?.id && areaEditor}
                                                                </div>
                                                                <fieldset disabled={Boolean(towerAreaRegionId)} className="flex items-center justify-center gap-3 pt-1 disabled:opacity-50">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            if (unlockedModuleIds.has(mod.id)) {
                                                                                setUnlockedModuleIds(prev => {
                                                                                    const next = new Set(prev);
                                                                                    next.delete(mod.id);
                                                                                    return next;
                                                                                });
                                                                                setPickingTowerAnchor(current => current === mod.id ? null : current);
                                                                                if (modRegion && editingId === modRegion.id) {
                                                                                    saveRegionNodes(modRegion.id, Array.from(selectedCells));
                                                                                    setEditingId(null);
                                                                                    setSelectedCells(new Set());
                                                                                    setInitialEditingKeys(new Set());
                                                                                }
                                                                            } else {
                                                                                setUnlockedModuleIds(prev => {
                                                                                    const next = new Set(prev);
                                                                                    next.add(mod.id);
                                                                                    return next;
                                                                                });
                                                                                if (modRegion) {
                                                                                    handleEdit(modRegion.id, modRegion.nodes);
                                                                                } else {
                                                                                    selectModuleRegion(mod.id);
                                                                                }
                                                                            }
                                                                        }}
                                                                        className={`border-none p-1 rounded-full transition-all cursor-pointer hover:scale-110 active:scale-95 ${(isEditingThisMod || (!mod.isNew && isModuleUnlocked)) ? "bg-[#dcedf8]" : "bg-transparent"}`}
                                                                        title={isModuleUnlocked ? "Khóa chỉnh sửa module" : "Chỉnh sửa module"}
                                                                    >
                                                                        <img src="/svgMap/updatewarehouse.svg" alt="edit" className="w-[26px] h-[26px]" />
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            if (mod.isNew && regionNodesList.length === 0) {
                                                                                removeModule(mod.id);
                                                                            } else {
                                                                                setConfirmModal({
                                                                                    open: true,
                                                                                    title: 'Xác nhận xóa module',
                                                                                    content: `Bạn có chắc chắn muốn xóa ${mod.name || mod.code} không? Nhấn "Lưu" để áp dụng lên hệ thống.`,
                                                                                    onConfirm: () => {
                                                                                        removeModule(mod.id);
                                                                                        setConfirmModal(prev => ({ ...prev, open: false }));
                                                                                    },
                                                                                });
                                                                            }
                                                                        }}
                                                                        className="border-none p-1 bg-transparent rounded-full transition-all cursor-pointer hover:scale-110 active:scale-95"
                                                                        title="Xóa module"
                                                                    >
                                                                        <img src="/svgMap/deletewarehouse.svg" alt="delete" className="w-[26px] h-[26px]" />
                                                                    </button>
                                                                </fieldset>
                                                            </div>
                                                        </div>
                                                    ),
                                                };
                                            })}
                                        />
                                        {!towerAreaRegionId && (
                                            <AddButton label="Thêm module" onClick={() => {
                                                const newId = addModule();
                                                setModuleKeys(prev => [...prev, newId]);
                                            }} />
                                        )}
                                    </div>
                                </OverlayScrollbarsComponent>
                            )}

                            {activeTab === "area" && !towerAreaRegionId && (
                                <OverlayScrollbarsComponent defer className="w-full max-h-[580px] lg:max-h-[calc(100vh-280px)]">
                                    {areaEditor}
                                </OverlayScrollbarsComponent>
                            )}
                            <OverlayScrollbarsComponent
                                defer
                                options={{
                                    scrollbars: {
                                        visibility: 'hidden',
                                    },
                                }}
                                className="w-full max-h-[580px] lg:max-h-[calc(100vh-280px)]"
                            >
                                {activeTab === "position" && (

                                    <div className="pr-[15px]">
                                        <div className="flex flex-col gap-4 bg-white p-4 rounded-lg" style={{ border: "0.5px solid #076EB8" }}>
                                            <span className="text-[14px] font-semibold text-[#076EB8]">Cấu hình vị trí và hướng di chuyển</span>
                                            <FormRow label="Vị trí" required>
                                                {selectedCells.size ? (
                                                    <SelectedCellsTags
                                                        cells={Array.from(selectedCells)}
                                                        canRemove
                                                        onRemove={(cell) => {
                                                            const next = new Set(selectedCells);
                                                            next.delete(cell);
                                                            setSelectedCells(next);
                                                        }}
                                                    />
                                                ) : (
                                                    <CustomInput
                                                        disabled
                                                        className="!h-[32px] !rounded-[8px] !bg-white !text-[#54545499]"
                                                        placeholder="Quét chọn vị trí trên bản đồ"
                                                        value=""
                                                    />
                                                )}
                                            </FormRow>
                                            <FormRow label="Chức năng">
                                                <CustomInput
                                                    disabled
                                                    className="!h-[32px] !text-[#54545499] !rounded-[8px]"
                                                    placeholder="Chưa gán khu vực"
                                                    value={areas.find(a => a.nodes.includes(Array.from(selectedCells)[0]))?.name || ''}
                                                />
                                            </FormRow>
                                            <FormRow label="Mã node">
                                                <CustomInput disabled value={savedNodes[`map_${currentMapScopeId}:${Array.from(selectedCells)[0]}`]?.code || ''} />
                                            </FormRow>
                                            <FormRow label="Tên vị trí" required>
                                                <CustomInput disabled={!isSingleSelect} value={posName} onChange={e => setPosName(e.target.value)} placeholder="Nhập tên vị trí" />
                                            </FormRow>
                                            <FormRow label="Giá trị điều phối">
                                                <CustomInput disabled={!isSingleSelect} value={nodeValue} maxLength={255} onChange={e => setNodeValue(e.target.value)} placeholder="Mã điểm theo hệ thống thiết bị" />
                                            </FormRow>
                                            <FormRow label="QR / Mã nhận diện">
                                                <CustomInput disabled={!isSingleSelect} value={posQrCode} maxLength={255} onChange={e => setPosQrCode(e.target.value)} />
                                            </FormRow>
                                            <FormRow label="Hướng đi tiếp">
                                                <Select
                                                    disabled={selectedCells.size === 0}
                                                    mode="multiple"
                                                    style={{ minHeight: 32 }}
                                                    className="w-full !min-h-[32px] [&_.ant-select-selector]:!min-h-[32px] [&_.ant-select-selector]:!py-0 [&_.ant-select-selection-item]:!h-[22px] [&_.ant-select-selection-item]:!leading-[20px]"
                                                    placeholder="Không có hướng đi tiếp"
                                                    value={Object.entries(posDirections).filter(([, value]) => value).map(([key]) => key)}
                                                    options={[{ value: 'up', label: 'Trên ↑' }, { value: 'right', label: 'Phải →' }, { value: 'down', label: 'Dưới ↓' }, { value: 'left', label: 'Trái ←' }]}
                                                    onChange={(values: string[]) => setPosDirections({ up: values.includes('up'), right: values.includes('right'), down: values.includes('down'), left: values.includes('left') })}
                                                />
                                            </FormRow>
                                            {/* <p className="text-[12px] text-gray-500">
                                                {isMultiSelect
                                                    ? `Đang chọn ${selectedCells.size} ô: Bấm Lưu sẽ cập nhật hàng loạt hướng đi tiếp cho tất cả các ô đã chọn.`
                                                    : 'Hướng được phép đi tiếp từ node. Bỏ chọn tất cả không thay đổi chức năng của vị trí.'}
                                            </p> */}
                                            {isSingleSelect && allLocations.some(l => l.node_id === savedNodes[`map_${currentMapScopeId}:${Array.from(selectedCells)[0]}`]?.nodeId && l.location_scope !== 'FLOOR') && <>
                                                <FormRow label="Bên chứa" required><CustomInput value={sideCode} onChange={e => setSideCode(e.target.value)} /></FormRow>
                                                <FormRow label="Mức khay" required><CustomInput type="number" min={1} value={levelNumber} onChange={e => setLevelNumber(e.target.value)} /></FormRow>
                                            </>}
                                            {isSingleSelect && <FormRow label="Hình ảnh">
                                                <img className="w-12 h-12" src={`/svgMap/${positionPreviewImg || 'node.svg'}`} alt="Hướng di chuyển" />
                                            </FormRow>}
                                        </div>
                                    </div>
                                )}
                            </OverlayScrollbarsComponent>
                        </div>

                        <div className="pt-2 pb-2 bg-white shrink-0 border-t border-[#f0f0f0]">
                            <ModalActionButtons
                                onClose={handleCancel}
                                onSubmit={handleSave}
                                isSubmitting={isSaving}
                                cancelText="Hủy"
                                submitText="Lưu"
                                className="!mt-0"
                            />
                        </div>
                    </div>

                    {showMap && (
                        <div className="flex flex-col w-full h-[550px] lg:h-full lg:flex-1 min-w-0 max-h-[calc(100vh-180px)] lg:max-h-none mt-6 lg:mt-0 p-4 lg:p-0">
                            {ctx.hasElevation ? <WarehouseMap allowUnassignedAreaCells={activeTab === 'area' && !towerAreaRegionId} allowedAreaRegions={activeTab === 'area' ? areaRegionIds : undefined} pendingAnchors={selectedTab === 'module' ? Object.values(towerDrafts).flatMap(draft => draft.anchor ? [draft.anchor] : []) : undefined} onRegionClick={selectedTab === 'module' ? (regionId) => {
                                const moduleId = regions.find(f => f.id === regionId)?.moduleId || regionId;
                                if (moduleKeys.includes(moduleId)) {
                                    setModuleKeys([]);
                                    if (editingId === regionId) {
                                        setEditingId(null);
                                        setSelectedCells(new Set());
                                        setInitialEditingKeys(new Set());
                                    }
                                    return true;
                                }
                                setModuleKeys([moduleId]);
                                setTimeout(() => {
                                    const element = document.getElementById(`collapse-item-${moduleId}`);
                                    if (element) element.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                }, 150);
                                return false;
                            } : undefined} onAreaClick={activeTab === 'area' ? (areaId) => {
                                const area = filteredAreas.find(a => a.id === areaId);
                                if (!area) return false;
                                const isUnlocked = Boolean(area.isNew) || unlockedAreaIds.has(areaId);
                                if (isUnlocked) return false;
                                if (areaKeys.includes(areaId)) {
                                    setAreaKeys([]);
                                    if (editingId === areaId) {
                                        setEditingId(null);
                                        setSelectedCells(new Set());
                                        setInitialEditingKeys(new Set());
                                    }
                                    return true;
                                }
                                setAreaKeys([areaId]);
                                setEditingId(areaId);
                                setSelectedCells(new Set(area.nodes));
                                setInitialEditingKeys(new Set(area.nodes));
                                setTimeout(() => {
                                    const element = document.getElementById(`collapse-item-${areaId}`);
                                    if (element) element.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                }, 150);
                                return true;
                            } : undefined} onRequirePickAnchor={selectedTab === 'module' && !pickingTowerAnchor ? () => {
                                notify.warning('Vui lòng nhấn "(Chọn 1 ô trên bản đồ)" trước khi chọn vị trí trên bản đồ.');
                            } : undefined} onPickCell={selectedTab === 'module' && pickingTowerAnchor ? cell => {
                                const moduleId = pickingTowerAnchor;
                                setTowerDrafts(prev => {
                                    const current = prev[moduleId];
                                    if (current?.anchor === cell) {
                                        const { anchor: _removed, ...rest } = current;
                                        const next = { ...prev };
                                        if (Object.keys(rest).length === 0) delete next[moduleId];
                                        else next[moduleId] = rest;
                                        return next;
                                    }
                                    return { ...prev, [moduleId]: { ...current, anchor: cell } };
                                });
                            } : undefined} /> : <div className="w-full h-full bg-white rounded-xl" />}
                        </div>
                    )}
                </div>



                <ModalConfirmDelete
                    open={confirmModal.open}
                    onClose={() => setConfirmModal(prev => ({ ...prev, open: false }))}
                    onConfirm={confirmModal.onConfirm}
                    title={confirmModal.title}
                    content={confirmModal.content}
                />

                <style jsx global>{`
            `}</style>
            </div>
        </ModalThemeProvider>
    );
}

function FormRow({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
    return (
        <div className="flex flex-row items-center gap-2 ">
            <p className="text-[#000000] text-[14px] font-normal min-w-[120px] pt-[2px]">{label}{required && <span className="text-red-500"> *</span>}</p>
            <div className="flex-1 min-w-0">{children}</div>
        </div>
    );
}

function CounterInput({
    value,
    onChange,
    placeholder,
    disabled = false,
    min = 1,
    max = 999,
}: {
    value?: number | string;
    onChange?: (val: number) => void;
    placeholder?: string;
    disabled?: boolean;
    min?: number;
    max?: number;
}) {
    return (
        <div
            className={`flex w-full rounded-[8px] border border-[#d9d9d9] transition-all overflow-hidden ${disabled ? "bg-[rgba(0,0,0,0.04)] cursor-not-allowed" : "bg-white"}`}
            style={{ height: 32 }}
        >
            <input
                disabled={disabled}
                inputMode="numeric"
                value={value !== undefined && value !== null ? value : ""}
                onChange={(e) => {
                    if (disabled) return;
                    const raw = e.target.value;
                    if (raw === "" || /^\d*$/.test(raw)) {
                        const parsed = parseInt(raw, 10);
                        if (!Number.isNaN(parsed)) onChange?.(parsed);
                    }
                }}
                placeholder={placeholder}
                className="w-full h-full px-2.5 bg-transparent text-[14px] text-[#484848] outline-none disabled:text-[#484848] disabled:cursor-not-allowed"
            />
            <div className={`flex flex-col border-l border-[#d9d9d9] w-[22px] shrink-0 ${disabled ? "pointer-events-none" : ""}`}>
                <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onChange?.(Math.min(max, (Number(value) || 0) + 1))}
                    className="flex-1 flex items-center justify-center min-h-0 border-b border-[#d9d9d9] hover:bg-gray-100 cursor-pointer"
                >
                    <UpOutlined style={{ fontSize: 9, color: disabled ? "#bfbfbf" : "#484848" }} />
                </button>
                <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onChange?.(Math.max(min, (Number(value) || 0) - 1))}
                    className="flex-1 flex items-center justify-center min-h-0 hover:bg-gray-100 cursor-pointer"
                >
                    <DownOutlined style={{ fontSize: 9, color: disabled ? "#bfbfbf" : "#484848" }} />
                </button>
            </div>
        </div>
    );
}

function ActionIcons({ onEdit, onDelete }: { onEdit?: () => void; onDelete: () => void }) {
    return (
        <div className="flex items-center justify-center gap-2 pt-1 border-t border-[#076eb8]/10 mt-1">
            {onEdit && (
                <button type="button" onClick={onEdit} className="border-none p-1 bg-transparent hover:scale-110 active:scale-95 transition-all cursor-pointer" title="Chỉnh sửa">
                    <img src="/svgMap/updatewarehouse.svg" alt="update" className="w-[25px] h-[25px]" />
                </button>
            )}
            <button type="button" onClick={onDelete} className="border-none p-1 bg-transparent hover:scale-110 active:scale-95 transition-all cursor-pointer" title="Xóa">
                <img src="/svgMap/deletewarehouse.svg" alt="delete" className="w-[25px] h-[25px]" />
            </button>
        </div>
    );
}
// chuyển đổi tọa độ thành tên vị trí 
function SelectedCellsTags({ cells, canRemove, onRemove }: { cells: string[]; canRemove: boolean; onRemove: (cell: string) => void }) {
    const { currentMapScopeId, mapScopes } = useWarehouseConfig();
    const currentFloorNum = mapScopes.find(wf => wf.id.toString() === currentMapScopeId)?.floor_number || 1;
    if (cells.length === 0) return <div className="border-[0.5px] border-[#d9d9d9] bg-white rounded-lg p-2  h-[35px]min-h-[35px] text-[#545454] text-[14px] truncate ">Chọn vị trí trên bản đồ</div>;
    // code của vị trí tự sinh 
    const getLabel = (cell: string) => {
        const [r, c] = cell.split(',').map(Number);// 1. Tách toạ độ dạng chuỗi "hàng,cột" (ví dụ "0,3") thành 2 số: r (row) và c (column)
        let colName = '';
        // 2. Tự động chuyển đổi số thứ tự cột (0, 1, 2...) thành chữ cái (A, B, C... Z, AA, AB...)
        let ci = c;
        while (ci >= 0) {
            colName = String.fromCharCode(65 + (ci % 26)) + colName;
            ci = Math.floor(ci / 26) - 1;
        }
        // 3.Ghép lại: Tầng - Cột (chữ cái) - Hàng (cộng 1 cho dễ đọc)
        return `${currentFloorNum}-${colName}${r + 1}`;
    };
    return (
        <OverlayScrollbarsComponent
            defer
            options={{
                scrollbars: {
                    autoHide: 'leave',
                    autoHideDelay: 500,
                },
            }}
            style={{ maxHeight: '120px' }}
            className="border border-[#D6E4F0] rounded-lg p-2 bg-white"
        >
            <div className="flex flex-wrap gap-1.5">
                {cells.map(cell => (
                    <span key={cell} className="flex items-center gap-1 bg-[#F4FAFF] border border-[#D6E4F0] px-2 py-0.5 rounded text-[11px] text-[#333]">
                        {getLabel(cell)}
                        {canRemove && <span className="text-red-500 cursor-pointer ml-0.5 font-bold text-[13px] leading-none" onClick={() => onRemove(cell)}>×</span>}
                    </span>
                ))}
            </div>
        </OverlayScrollbarsComponent>
    );
}



function AddButton({ onClick, label = "Thêm mới" }: { onClick: () => void; label?: string }) {
    return (
        <div className="flex justify-start ">
            <Button
                type="dashed"
                onClick={onClick}
                icon={<PlusOutlined />}
                className="!h-[34px] !text-[13px] !border-[#076eb8] !text-[#076eb8] rounded-lg font-medium flex items-center gap-1.5"
            >
                {label}
            </Button>
        </div>
    );
}

function ProfileDispatcher({
    id,
    initialModuleId,
    viewMode,
    onViewModeChange,
}: {
    id: string;
    initialModuleId?: string | null;
    viewMode?: 'tower' | 'floor';
    onViewModeChange?: (view: 'tower' | 'floor') => void;
}) {
    return (
        <ProfileInner
            id={id}
            initialModuleId={initialModuleId}
            viewMode={viewMode}
            onViewModeChange={onViewModeChange}
        />
    );
}

/* ============================
   Wrapper with Provider
   ============================ */
export default function ProfileContent({
    id,
    initialModuleId,
    viewMode,
    onViewModeChange,
}: {
    id: string;
    initialModuleId?: string | null;
    viewMode?: 'tower' | 'floor';
    onViewModeChange?: (view: 'tower' | 'floor') => void;
}) {
    const searchParams = useSearchParams();
    const warehouseTypeParam = searchParams.get("warehouse_type") || undefined;

    return (
        <WarehouseConfigProvider warehouseId={id} initialWarehouseType={warehouseTypeParam}>
            <ProfileDispatcher
                id={id}
                initialModuleId={initialModuleId}
                viewMode={viewMode}
                onViewModeChange={onViewModeChange}
            />
        </WarehouseConfigProvider>
    );
}

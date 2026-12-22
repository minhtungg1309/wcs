'use client';
import { parseNodeDirections } from './node-config';
import React, { createContext, useContext, useState, useCallback } from 'react';
import { hasAnyDirection, getSelectedTileName } from './warehouse-types';
import type {
  TabKey, WarehouseModule, ModuleRegionConfig, AreaConfig, PositionConfig, DirectionFlags
} from './warehouse-types';
import { TowerProps, getTowerMap, getTower, getZoneType, getWarehouse, getWarehouseById, getLocations } from '../../warehouseAcction';
import { useRealtime } from '@/app/(app)/realtime/RealtimeProvider';
import { useWarehouseSocket } from './useWarehouseSocket';
import { resolveModuleRegion } from './module-regions';
import type { MapView } from './map-coordinates';
import { resolveZoneAreaType } from './manual-warehouse-config';
// giúp map và sideBar chia sẽ dữ liệu với nhau 
//Quan trọng hơn, đây là nơi chứa dữ liệu sống chạy trong ứng dụng bằng React State (useState). 
// Nó là bộ não tính toán xem ô nào đang chọn, dữ liệu tầng nào đang được load.
// Nơi định nghĩa các hành động (Actions): Chứa các hàm nghiệp vụ thực tế như xử lý copy tầng, xoá ô, lưu nháp...
interface WarehouseConfigContextType {
  // Data
  modules: TowerProps[];
  regions: ModuleRegionConfig[];
  areas: AreaConfig[];
  mapScopes: any[];
  currentMapScopeId: string;
  setCurrentMapScopeId: (id: string) => void;
  positionItems: PositionConfig[];
  images: Record<string, HTMLImageElement>;
  mapView: MapView;
  rows: number;
  columns: number;
  hasElevation?: boolean;
  floorsCount: number;
  modulesCount: number;
  warehouseCode: string;
  warehouseName: string;
  warehouseType: string;
  setWarehouseType: (t: string) => void;
  isManualWarehouse: boolean;
  // UI
  activeTab: TabKey;
  selectedCells: Set<string>;
  scale: number;
  editingId: string | null;
  setEditingId: (id: string | null) => void;
  initialEditingKeys: Set<string>;
  setInitialEditingKeys: (keys: Set<string>) => void;
  // Actions
  updateModule: (id: string, data: Partial<TowerProps>) => void;
  addModule: () => string;
  removeModule: (id: string) => void;
  selectModuleRegion: (moduleId: string) => void;
  updateRegion: (id: string, data: Partial<ModuleRegionConfig>) => void;
  saveRegionNodes: (regionId: string, nodes: string[]) => void;
  addArea: (regionId: string, initial?: Pick<AreaConfig, 'name' | 'code' | 'areaType' | 'zoneTypeId' | 'nodes'>) => void;
  updateArea: (id: string, data: Partial<AreaConfig>) => void;
  removeArea: (id: string) => void;
  saveAreaNodes: (areaId: string, nodes: string[]) => void;
  addPositionItem: (regionId: string) => void;
  updatePositionItem: (id: string, data: Partial<PositionConfig>) => void;
  removePositionItem: (id: string) => void;
  upsertNodes: (keys: string[], directions: DirectionFlags, qrCode?: string, areaType?: string, preserveDirections?: boolean, name?: string) => void;
  removeNodes: (keys: string[]) => void;
  discardUnsaved: () => void;
  clearModifiedFlags: () => void;

  // UI actions
  setActiveTab: (tab: TabKey) => void;
  setSelectedCells: (cells: Set<string>) => void;
  setScale: (s: number) => void;
  getAllRegionNodes: () => Set<string>;
  getAllAreaNodes: () => Set<string>;
  getTakenCells: (tab: TabKey, excludeId?: string) => Set<string>;
  getRegionNodes: (regionId: string) => Set<string>;
  nodes: Record<string, PositionConfig>;
  allDevices: any[];
  allDeviceTypes: any[];
  allLocations: any[];
  setAllLocations: React.Dispatch<React.SetStateAction<any[]>>;
  robotNodePositions: Record<string, string>;

  // Position Edit Preview State
  posDirections: DirectionFlags;
  setPosDirections: (d: DirectionFlags) => void;
  posName: string;
  setPosName: (n: string) => void;
  posQrCode: string;
  setPosQrCode: (q: string) => void;
  zoneTypes: any[];
  warehouses: any[];
  restoreSnapshot: (snapshot: any) => void;
  isLoading: boolean;
  refreshGlobal: () => void;
  refreshFloor: () => void;
  zonesToDelete: string[];
  regionsToDelete: ModuleRegionConfig[];
  clearDeleteQueue: () => void;
  readOnly?: boolean;
}
//lấy ra toàn bộ dữ liệu (như danh sách regions, areas, các hàm saveRegionNodes...).
export const WarehouseConfigContext = createContext<WarehouseConfigContextType | null>(null);

//"lấy" toàn bộ dữ liệu từ cái kho chung (Context) ra để các component khác sử dụng.
export const useWarehouseConfig = () => {
  const ctx = useContext(WarehouseConfigContext);
  if (!ctx) throw new Error('useWarehouseConfig must be used within WarehouseConfigProvider');
  return ctx;
};

const genId = () => Math.random().toString(36).slice(2, 10);
//WarehouseCo nfigProvider: Chứa các biến state khổng lồ như: danh sách module, 
// danh sách tầng, khu vực, vị trí từng ô vuông (nodes), ô nào đang được chọn (selectedCells), mức độ zoom của bản đồ (scale)
export const WarehouseConfigProvider: React.FC<{
  children: React.ReactNode;
  warehouseId: string;
  initialRows?: number;
  initialColumns?: number;
  initialModules?: number;
  initialFloors?: number;
  initialWarehouseType?: string;
  readOnly?: boolean;
}> = ({ children, warehouseId, initialRows = 14, initialColumns = 38, initialModules = 1, initialFloors = 1, initialWarehouseType, readOnly = false }) => {
  const { socket } = useRealtime();// lấy socket đã được thiết lập ( kết nối )
  const [mapView, setMapView] = useState<MapView>('ELEVATION');
  const [rows, setRows] = useState(Number.isFinite(initialRows) && initialRows > 0 ? initialRows : 14);
  const [columns, setColumns] = useState(Number.isFinite(initialColumns) && initialColumns > 0 ? initialColumns : 38);
  const [hasElevation, setHasElevation] = useState(false);
  const [floorsCount, setFloorsCount] = useState(initialFloors);
  const [modulesCount, setModulesCount] = useState(initialModules);
  const [warehouseCode, setWarehouseCode] = useState("");
  const [warehouseName, setWarehouseName] = useState("");
  const [warehouseType, setWarehouseType] = useState<string>(initialWarehouseType || "AUTOMATED");
  const isManualWarehouse = React.useMemo(() => {
    const t = (warehouseType || "").toUpperCase();
    return t === "MANUAL" || t.includes("THỦ CÔNG");
  }, [warehouseType]);

  const [modules, setModules] = useState<TowerProps[]>([]);
  const [regions, setRegions] = useState<ModuleRegionConfig[]>([]);
  const [areas, setAreas] = useState<AreaConfig[]>([]);
  const [nodes, setNodes] = useState<Record<string, PositionConfig>>({});
  const [positionItems, setPositionItems] = useState<PositionConfig[]>([]);
  const [mapScopes, setMapScopes] = useState<any[]>([]);
  const [allDevices, setAllDevices] = useState<any[]>([]);
  const [allDeviceTypes, setAllDeviceTypes] = useState<any[]>([]);
  const [allLocations, setAllLocations] = useState<any[]>([]);
  const [robotNodePositions, setRobotNodePositions] = useState<Record<string, string>>({});
  const [currentMapScopeId, setCurrentMapScopeId] = useState<string>("");
  const [zoneTypes, setZoneTypes] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [zonesToDelete, setZonesToDelete] = useState<string[]>([]);
  const [regionsToDelete, setRegionsToDelete] = useState<ModuleRegionConfig[]>([]);

  const clearDeleteQueue = useCallback(() => {
    setZonesToDelete([]);
    setRegionsToDelete([]);
  }, []);

  const [globalRefreshCounter, setGlobalRefreshCounter] = useState(0);
  const [floorRefreshCounter, setFloorRefreshCounter] = useState(0);

  const refreshGlobal = useCallback(() => setGlobalRefreshCounter(prev => prev + 1), []);
  const refreshFloor = useCallback(() => setFloorRefreshCounter(prev => prev + 1), []);

  const [activeTab, setActiveTab] = useState<TabKey>('module');
  const [selectedCells, setSelectedCells] = useState<Set<string>>(new Set());
  const [scale, setScale] = useState(1);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [initialEditingKeys, setInitialEditingKeys] = useState<Set<string>>(new Set());

  const [posDirections, setPosDirections] = useState<DirectionFlags>({ up: false, down: false, left: false, right: false });
  const [posName, setPosName] = useState("");
  const [posQrCode, setPosQrCode] = useState("");

  // Image caching logic moved from WarehouseMap for performance
  const [images, setImages] = useState<Record<string, HTMLImageElement>>({});
  React.useEffect(() => {
    const directions = ['up', 'down', 'left', 'right', 'straight-horizontal', 'straight-vertical', 'corner-lu', 'corner-ru', 'corner-ld', 'corner-rd', 't-up', 't-down', 't-left', 't-right', 'corner'];
    const suffixes = ['', '-import', '-export', '-wait', '-charge', '-storage', '-moving', '-lifter', '-buffer'];
    const svgNames = ['node.svg', 'st1-shuttle.svg', 'st2-shuttle.svg', 'st3-shuttle.svg', 'lifter.svg', 'lifter-new.svg', 'nx.svg', 'goods.svg'];
    suffixes.forEach(s => { if (s) svgNames.push(s.substring(1) + '.svg'); });
    directions.forEach(d => {
      suffixes.forEach(s => {
        if (s) { // Exclude empty suffix '' because standalone direction files like 'up.svg' or 't-left.svg' do not exist in public/svgMap/
          svgNames.push(`${d}${s}.svg`);
        }
      });
    });

    svgNames.forEach(name => {
      const img = new Image();
      img.src = `/svgMap/${name}`;
      img.onload = () => {
        setImages(prev => ({ ...prev, [name]: img }));
      };
      img.onerror = () => {
        console.warn(`Failed to load image: ${name}`);
      };
    });
  }, []);

  const getElements = (res: any) => res?.elements || res?.data || res?.rows || (Array.isArray(res) ? res : []);

  // --- API Sync ---
  React.useEffect(() => {
    if (!warehouseId) return;

    const fetchData = async () => {
      setIsLoading(true);
      try {
        const warehouseDetailData = await getWarehouseById(warehouseId);
        const detail = warehouseDetailData?.data || warehouseDetailData;
        const elevation = true;
        const [towerData, wFloorData, zoneTypeData, warehouseListData, locationData] = await Promise.all([
          getTower(warehouseId),
          Promise.resolve({ elements: [{ id: 'tower-map', name: 'Tower', floor_number: 1 }] }),
          getZoneType(), getWarehouse({ page: 1, limit: 100 }),
          getLocations(warehouseId, { page: 1, limit: 1000 }),
        ]);
        if (elevation) setCurrentMapScopeId('tower-map');

        const rawTowers = getElements(towerData);
        let nextModules: TowerProps[] = [];
        if (rawTowers.length > 0) {
          nextModules = rawTowers.map((t: any) => ({
            id: (t.tower_id || t.id).toString(),
            code: t.tower_code || t.code || "",
            name: t.tower_name || t.name || "",
            is_active: t.is_active ?? true,
            status: t.status || (t.is_active === false ? "INACTIVE" : "ACTIVE"),
            plc_ip_address: t.plc_ip_address ?? null,
            max_capacity_kg: t.max_capacity_kg != null ? Number(t.max_capacity_kg) : null,
            warehouse_id: t.warehouse_id || warehouseId,
            tower_order: t.tower_order || 1,
          }));
          setModules(nextModules);
        } else {
          setModules([{
            id: genId(),
            code: '',
            name: '',
            warehouse_id: warehouseId,
            tower_order: 1,
            status: 'NEW',
            isNew: true,
          }]);
        }

        const rawWFloors = getElements(wFloorData);
        if (rawWFloors.length > 0) {
          setMapScopes(rawWFloors);
          if (!currentMapScopeId) {
            const firstFloor = rawWFloors[0];
            setCurrentMapScopeId(firstFloor.id.toString());
          }
        }

        const rawZoneTypes = getElements(zoneTypeData);
        if (rawZoneTypes.length > 0) {
          setZoneTypes(rawZoneTypes);
        }

        const rawWarehouses = getElements(warehouseListData);
        if (rawWarehouses.length > 0) setWarehouses(rawWarehouses);
        // Read this warehouse directly; it may not be on the first list page.
        const wDetail = detail?.id === warehouseId ? detail : rawWarehouses.find((w: any) => w.id === warehouseId);
        if (wDetail) {
          setWarehouseCode(wDetail.code || "");
          setWarehouseName(wDetail.name || "");
          setMapView("ELEVATION");
          if (wDetail.warehouse_type) setWarehouseType(wDetail.warehouse_type);
          if (wDetail.number_floor) setFloorsCount(wDetail.number_floor);
          if (wDetail.number_tower) setModulesCount(wDetail.number_tower);
        }

        const rawLocations = getElements(locationData);
        if (rawLocations.length > 0) {
          setAllLocations(rawLocations);
        }
      } catch (error) {
        console.error("Error fetching initial data:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchData();
  }, [warehouseId, globalRefreshCounter]);

  // đồng bộ hóa và cập nhật tức thời vị trí của các ô khi có sự thay đổi (Socket.IO)
  useWarehouseSocket({
    socket,
    warehouseId,
    setAllLocations,
  });

  // Initial floor selection logic
  React.useEffect(() => {
    if (mapScopes.length > 0 && !currentMapScopeId) {
      setCurrentMapScopeId(mapScopes[0].id.toString());
    }
  }, [mapScopes, currentMapScopeId]);

  // --- Fetch data for specific floor ---
  React.useEffect(() => {
    if (!warehouseId || !currentMapScopeId) return;

    const fetchFloorData = async () => {
      try {
        let floorData: any, zoneData: any;
        const data: any = await getTowerMap(warehouseId);
        setHasElevation(Boolean(data?.elevation));
        setRows(Number.isFinite(Number(data?.elevation?.rows)) ? Number(data?.elevation?.rows) : 0);
        setColumns(Number.isFinite(Number(data?.elevation?.columns)) ? Number(data?.elevation?.columns) : 0);
        if (data?.error) throw new Error(data.error);
        floorData = { elements: (data.towers || []).map((t: any) => ({ ...t, tower_id: t.id })) };
        zoneData = { elements: data.zones || [] };

        const rawZones = getElements(zoneData);
        const nextPositions: Record<string, PositionConfig> = {};
        const regionToCoords = new Map<string, string[]>();
        const zoneToCoords = new Map<string, string[]>();

        let nextAreas: AreaConfig[] = [];
        if (rawZones.length > 0) {
          nextAreas = rawZones.map((z: any) => {
            const nodesInZone = z.nodes || z.node || [];
            const positions = nodesInZone.map((n: any) => `${n.y - 1},${n.x - 1}`);

            const areaType = resolveZoneAreaType(z.zone_type_code, z.zone_type_name);

            // Process nodes within this zone to build positions
            nodesInZone.forEach((n: any) => {
              const fId = (n.tower_id || '').toString();
              const zId = z.id.toString();
              const coord = `${n.y - 1},${n.x - 1}`;
              const fullKey = `map_${currentMapScopeId}:${coord}`;

              const directions = parseNodeDirections(n);

              const posConfig: PositionConfig = {
                key: fullKey,
                regionId: fId,
                nodeType: n.node_type === 'FLOOR' || !fId ? 'FLOOR' : 'TOWER',
                pointType: n.point_type || undefined,
                name: n.name || n.code || '',
                code: n.code || '',
                side_code: n.side_code,
                level_number: n.level_number,
                value: n.value || '',
                directions: directions,
                qrCode: n.qrcode || '',
                areaType: areaType,
                imgName: getSelectedTileName(directions, areaType),
                isNew: false,
                cellKeys: [coord],
                nodeId: n.id?.toString(),
                zoneId: zId,
                x: n.x,
                y: n.y,
                z: n.z,
              };

              nextPositions[fullKey] = posConfig;

              if (fId) {
                if (!regionToCoords.has(fId)) regionToCoords.set(fId, []);
                regionToCoords.get(fId)!.push(coord);
              }
              if (zId) {
                if (!zoneToCoords.has(zId)) zoneToCoords.set(zId, []);
                zoneToCoords.get(zId)!.push(coord);
              }
            });

            return {
              id: z.id.toString(),
              regionId: (z.tower_id || '').toString(),
              zoneScope: z.zone_scope === 'FLOOR' || !z.tower_id ? 'FLOOR' : 'TOWER',
              areaType: areaType,
              name: z.name || '',
              code: z.code || '',
              nodes: positions,
              importDirection: '',
              isNew: false,
              zoneTypeId: z.zone_type_id?.toString(),
            };
          });
        }

        // Also register standalone floor_nodes (node_type === 'FLOOR')
        const rawFloorNodes = Array.isArray(data.floor_nodes) ? data.floor_nodes : [];
        rawFloorNodes.forEach((n: any) => {
          const coord = `${n.y - 1},${n.x - 1}`;
          const fullKey = `map_${currentMapScopeId}:${coord}`;
          if (!nextPositions[fullKey]) {
            const directions = parseNodeDirections(n);
            nextPositions[fullKey] = {
              key: fullKey,
              regionId: '',
              nodeType: 'FLOOR',
              pointType: n.point_type || undefined,
              name: n.name || n.code || '',
              code: n.code || '',
              side_code: undefined,
              level_number: undefined,
              value: n.value || '',
              directions,
              qrCode: n.qrcode || '',
              areaType: '',
              imgName: getSelectedTileName(directions, ''),
              isNew: false,
              cellKeys: [coord],
              nodeId: n.id?.toString(),
              zoneId: n.zone_id?.toString(),
              x: n.x,
              y: n.y,
              z: n.z,
            };
          }
        });

        const rawFloors = getElements(floorData);
        let nextFloors: ModuleRegionConfig[] = [];
        if (rawFloors.length > 0) {
          nextFloors = rawFloors.map((f: any) => {
            const fId = f.id.toString();
            const nodes = f.node || f.nodes || [];
            const positions = nodes.map((n: any) => `${n.y - 1},${n.x - 1}`);

            // Process nodes from floorData to ensure we have nodeIds even without zones
            nodes.forEach((n: any) => {
              const coord = `${n.y - 1},${n.x - 1}`;
              const fullKey = `map_${currentMapScopeId}:${coord}`;
              if (!nextPositions[fullKey]) {
                const directions = parseNodeDirections(n);
                nextPositions[fullKey] = {
                  key: fullKey,
                  regionId: fId,
                  name: n.name || n.code || '',
                  code: n.code || '',
                  side_code: n.side_code,
                  level_number: n.level_number,
                  value: n.value || '',
                  directions: directions,
                  qrCode: n.qrcode || '',
                  areaType: '',
                  imgName: getSelectedTileName(directions, ''),
                  isNew: false,
                  cellKeys: [coord],
                  nodeId: n.id?.toString(),
                  zoneId: n.zone_id?.toString(),
                  x: n.x,
                  y: n.y,
                  z: n.z,
                };
              } else {
                if (!nextPositions[fullKey].nodeId) {
                  nextPositions[fullKey].nodeId = n.id?.toString();
                }
              }
            });

            return {
              id: fId,
              moduleId: (f.tower_id || '').toString(),
              mapScopeId: currentMapScopeId,
              name: f.name || `Tầng`,
              nodes: positions,
              devices: (f.devices || []).map((d: any) => ({
                id: (d.id || d.device_id)?.toString(),
                purpose: d.purpose || 'MULTIPLE'
              })),
              isNew: false
            };
          });
        }

        setNodes(prev => {
          const next = { ...prev };
          // Clear only the nodes belonging to the current warehouse floor ID to avoid duplication
          const prefix = `map_${currentMapScopeId}:`;
          Object.keys(next).forEach(k => { if (k.startsWith(prefix)) delete next[k]; });
          return { ...next, ...nextPositions };
        });
        setPositionItems(Object.values(nextPositions).filter(p => p.qrCode || p.name));

        setRegions(nextFloors.map(f => ({
          ...f,
          nodes: (f.nodes && f.nodes.length > 0) ? f.nodes : (regionToCoords.get(f.id) || [])
        })));
        if (nextAreas.length > 0) {
          setAreas(nextAreas.map(a => ({
            ...a,
            nodes: (a.nodes && a.nodes.length > 0) ? a.nodes : (zoneToCoords.get(a.id) || [])
          })));
        } else {
          setAreas([]);
        }
      } catch (err) {
        console.error("[WarehouseContext] Error fetching floor data:", err);
      }
    };

    fetchFloorData();
  }, [warehouseId, currentMapScopeId, floorRefreshCounter, globalRefreshCounter, mapView]);



  // --- Module ---
  /**
   * Cập nhật thông tin của Module
   * @param id ID của module cần cập nhật
   * @param data Dữ liệu mới cập nhật
   */
  const updateModule = useCallback((id: string, data: Partial<TowerProps>) => {
    setModules(prev => prev.map(m => {
      if (m.id === id) {
        const hasChanged = Object.entries(data).some(([key, value]) => (m as any)[key] !== value);
        if (hasChanged) return { ...m, ...data, isModified: true };
      }
      return m;
    }));
  }, []);

  const addModule = useCallback(() => {
    const newId = `new_${genId()}`;
    const nextIndex = modules.length + 1;
    let code = `M${nextIndex}`;
    for (let suffix = nextIndex; modules.some(m => m.code === code); suffix++) {
      code = `M${suffix}`;
    }
    const newModule: TowerProps = {
      id: newId,
      code,
      name: `Module ${nextIndex}`,
      warehouse_id: warehouseId,
      tower_order: modules.length + 1,
      status: 'NEW',
      plc_ip_address: null,
      max_capacity_kg: null,
      isNew: true,
    };
    const newRegion: ModuleRegionConfig = {
      id: newId,
      moduleId: newId,
      mapScopeId: currentMapScopeId,
      name: `Module ${nextIndex}`,
      nodes: [],
      devices: [],
      isNew: true,
    };
    setModules(prev => [...prev, newModule]);
    setRegions(prev => [...prev, newRegion]);
    return newId;
  }, [modules, warehouseId, currentMapScopeId]);

  const removeModule = useCallback((id: string) => {
    setModules(prev => prev.filter(m => m.id !== id));
    setRegions(prev => prev.filter(r => r.moduleId !== id && r.id !== id));
    setAreas(prev => prev.filter(a => a.regionId !== id));
    if (editingId === id) {
      setEditingId(null);
      setSelectedCells(new Set());
    }
  }, [editingId]);

  // --- Floor --- thêm tầng
  /** Thêm một tầng mới vào tầng vật lý hiện tại */
  // Vertical views assign a region directly from the module; no floor form is needed.
  const selectModuleRegion = useCallback((moduleId: string) => {
    const module = modules.find(m => m.id === moduleId);
    if (!module || !currentMapScopeId) return;
    const region = resolveModuleRegion(module, regions, currentMapScopeId, mapView === 'ELEVATION' ? module.id : genId());
    setRegions(prev => prev.some(f => f.id === region.id) ? prev : [...prev, region]);
    setEditingId(region.id);
    setSelectedCells(new Set(region.nodes));
    setInitialEditingKeys(new Set(region.nodes));
  }, [modules, regions, currentMapScopeId, mapView]);

  /** Cập nhật thông tin chi tiết của tầng (tên, module, thiết bị) */
  const updateRegion = useCallback((id: string, data: Partial<ModuleRegionConfig>) => {
    setRegions(prev => prev.map(f => {
      if (f.id === id) {
        const hasChanged = Object.entries(data).some(([key, value]) => {
          if (Array.isArray(value) && Array.isArray((f as any)[key])) {
            return JSON.stringify(value) !== JSON.stringify((f as any)[key]);
          }
          return (f as any)[key] !== value;
        });
        if (hasChanged) return { ...f, ...data, isModified: true };
      }
      return f;
    }));
  }, []);

  /** Xóa một tầng và dọn dẹp các khu vực, vị trí thuộc tầng đó */
  const saveRegionNodes = useCallback((regionId: string, ns: string[]) => {
    const module = modules.find(item => item.id === regionId);
    setRegions(prev => {
      if (prev.some(region => region.id === regionId)) {
        return prev.map(region => region.id === regionId ? { ...region, nodes: ns, isModified: true } : region);
      }
      if (!module || !currentMapScopeId || mapView !== 'ELEVATION') return prev;
      const region = resolveModuleRegion(module, prev, currentMapScopeId, module.id);
      return [...prev, { ...region, nodes: ns, isModified: true }];
    });
  }, [modules, currentMapScopeId, mapView]);

  // --- Area --- thêm khu vực
  /** Thêm một khu vực (Zone) mới vào tầng hiện tại */
  const addArea = useCallback((regionId: string, initial?: Pick<AreaConfig, 'name' | 'code' | 'areaType' | 'zoneTypeId' | 'nodes'>) => {
    const newId = genId();
    setAreas(prev => [...prev, {
      id: newId, regionId, areaType: '', name: '', code: '',
      nodes: [], importDirection: '', isNew: true,
      ...initial,
    }]);
    setEditingId(newId);
    setSelectedCells(new Set(initial?.nodes));
    setInitialEditingKeys(new Set(initial?.nodes));
  }, []);

  /** Cập nhật cấu hình của khu vực */
  const updateArea = useCallback((id: string, data: Partial<AreaConfig>) => {
    setAreas(prev => prev.map(a => {
      if (a.id === id) {
        const hasChanged = Object.entries(data).some(([key, value]) => {
          if (Array.isArray(value) && Array.isArray((a as any)[key])) {
            return JSON.stringify(value) !== JSON.stringify((a as any)[key]);
          }
          return (a as any)[key] !== value;
        });
        if (hasChanged) {
          return { ...a, ...data, isModified: true };
        }
      }
      return a;
    }));
  }, []);

  /** Xóa khu vực và reset lại loại khu vực (areaType) của các ô bị ảnh hưởng */
  const removeArea = useCallback((id: string) => {
    setAreas(prev => {
      const area = prev.find(a => a.id === id);
      if (area) {
        if (!area.isNew) {
          setZonesToDelete(d => [...d, id]);
        }
        setNodes(curr => {
          const next = { ...curr };
          const prefix = `map_${currentMapScopeId}:`;
          area.nodes.forEach(p => {
            const fullKey = `${prefix}${p}`;
            if (next[fullKey]) next[fullKey] = { ...next[fullKey], areaType: '' };
          });
          return next;
        });
      }
      return prev.filter(a => a.id !== id);
    });
    if (editingId === id) {
      setEditingId(null);
      setSelectedCells(new Set());
    }
  }, [editingId, currentMapScopeId]);

  /** Lưu tọa độ các ô vuông thuộc một khu vực */
  const saveAreaNodes = useCallback((areaId: string, ns: string[]) => {
    setAreas(prev => prev.map(a => a.id === areaId ? { ...a, nodes: ns, isModified: true } : a));
  }, []);

  // --- Position Items (Sidebar) ---
  /** Thêm mới một vị trí trong sidebar */
  const addPositionItem = useCallback((regionId: string) => {
    const newId = genId();
    setPositionItems(prev => [...prev, {
      key: newId, regionId, name: '', directions: { up: false, down: false, left: false, right: false }, qrCode: '', cellKeys: [], isNew: true
    }]);
    setEditingId(newId);
    setSelectedCells(new Set());
    setInitialEditingKeys(new Set());
  }, []);
  const updatePositionItem = useCallback((id: string, data: Partial<PositionConfig>) => {
    setPositionItems(prev => prev.map(p => p.key === id ? { ...p, ...data } : p));
  }, []);
  const removePositionItem = useCallback((id: string) => {
    setPositionItems(prev => {
      const item = prev.find(p => p.key === id);
      if (item && item.cellKeys) {
        const floorPrefix = `map_${currentMapScopeId}:`;

        const keysToRemove = item.cellKeys.map(k => `${floorPrefix}${k}`);
        setNodes(curr => {
          const next = { ...curr };
          keysToRemove.forEach(k => delete next[k]);
          return next;
        });
      }
      return prev.filter(p => p.key !== id);
    });
  }, [currentMapScopeId]);

  /** Xóa hoàn toàn cấu hình tại các ô đã chỉ định khỏi Map */
  const removeNodes = useCallback((keys: string[]) => {
    const floorPrefix = `map_${currentMapScopeId}:`;
    const fullKeys = keys.map(k => `${floorPrefix}${k}`);
    setNodes(prev => {
      const next = { ...prev };
      fullKeys.forEach(k => delete next[k]);
      return next;
    });
  }, [currentMapScopeId]);

  /** Hủy bỏ những cấu hình mới tạo nhưng chưa được lưu */
  const discardUnsaved = useCallback(() => {
    setRegions(prev => prev.filter(f => !f.isNew));
    setAreas(prev => prev.filter(a => !a.isNew));
    setPositionItems(prev => {
      const unsaved = prev.filter(p => p.isNew);
      const keysToRemove: string[] = [];
      unsaved.forEach(p => {
        const prefix = `map_${currentMapScopeId}:`;
        p.cellKeys?.forEach(k => keysToRemove.push(`${prefix}${k}`));
      });
      if (keysToRemove.length > 0) {
        setNodes(curr => {
          const next = { ...curr };
          keysToRemove.forEach(k => delete next[k]);
          return next;
        });
      }
      return prev.filter(p => !p.isNew);
    });
    setEditingId(null);
    setSelectedCells(new Set());
  }, [currentMapScopeId]);

  // --- Position (Individual Cells) ---
  /**
   * Tạo hoặc cập nhật thông tin cho hàng loạt ô vuông cùng lúc
   * @param keys Danh sách tọa độ (r,c)
   * @param directions Hướng di chuyển
   * @param qrCode Mã QR code 
   * @param areaType Loại khu vực
   */
  const upsertNodes = useCallback((keys: string[], directions: DirectionFlags, qrCode?: string, areaType?: string, preserveDirections?: boolean, name?: string) => {
    // Đảm bảo chỉ tạo/cập nhật map state cho tầng vật lý hiện tại
    const floorPrefix = `map_${currentMapScopeId}:`;

    setNodes(prev => {
      const next = { ...prev };
      keys.forEach(k => {
        const fullKey = `${floorPrefix}${k}`;
        const prevData = next[fullKey];

        const resolvedDirections = (preserveDirections && prevData && hasAnyDirection(prevData.directions)) ? prevData.directions : directions;
        const resolvedAreaType = areaType || prevData?.areaType || '';

        next[fullKey] = {
          key: fullKey,
          regionId: '',
          name: name !== undefined ? name : prevData?.name ?? '',
          directions: resolvedDirections,
          qrCode: qrCode !== undefined ? qrCode : prevData?.qrCode ?? '',
          areaType: resolvedAreaType,
          imgName: getSelectedTileName(resolvedDirections, resolvedAreaType),
          nodeId: prevData?.nodeId
        };
      });
      return next;
    });
  }, [currentMapScopeId]);

  // --- Clone Logic --- nhân bản tầng
  /**
   * Nhân bản cấu hình từ một tầng vật lý sang một tầng vật lý khác
   * (Copy toàn bộ tầng logic, khu vực, vị trí và các node trên bản đồ)
   */
  const clearModifiedFlags = useCallback(() => {
    setModules(prev => prev.map(m => ({ ...m, isNew: false, isModified: false })));
    setRegions(prev => prev.map(f => ({ ...f, isNew: false, isModified: false })));
    setAreas(prev => prev.map(a => ({ ...a, isNew: false, isModified: false })));
  }, []);

  // --- Derived ---
  const getAllRegionNodes = useCallback(() => {
    const set = new Set<string>();
    regions.filter(f => f.mapScopeId === currentMapScopeId).forEach(f => f.nodes.forEach(p => set.add(p)));
    return set;
  }, [regions, currentMapScopeId]);

  const getAllAreaNodes = useCallback(() => {
    const set = new Set<string>();
    const regionIds = regions.filter(f => f.mapScopeId === currentMapScopeId).map(f => f.id);
    areas.filter(a => regionIds.includes(a.regionId)).forEach(a => a.nodes.forEach(p => set.add(p)));
    return set;
  }, [areas, regions, currentMapScopeId]);

  const getTakenCells = useCallback((tab: TabKey, excludeId?: string) => {
    const set = new Set<string>();
    if (tab === 'region') {
      regions.filter(f => f.mapScopeId === currentMapScopeId && f.id !== excludeId).forEach(f => f.nodes.forEach(p => set.add(p)));
    } else if (tab === 'area') {
      const regionIds = regions.filter(f => f.mapScopeId === currentMapScopeId).map(f => f.id);
      areas.filter(a => regionIds.includes(a.regionId) && a.id !== excludeId).forEach(a => a.nodes.forEach(p => set.add(p)));
    } else if (tab === 'position') {
      const regionIds = regions.filter(f => f.mapScopeId === currentMapScopeId).map(f => f.id);
      positionItems.filter(p => regionIds.includes(p.regionId) && p.key !== excludeId).forEach(p => p.cellKeys?.forEach(k => set.add(k)));
    }
    return set;
  }, [regions, areas, positionItems, currentMapScopeId]);

  const getRegionNodes = useCallback((regionId: string) => {
    const floor = regions.find(f => f.id === regionId);
    return new Set(floor?.nodes ?? []);
  }, [regions]);

  const restoreSnapshot = useCallback((snapshot: any) => {
    if (snapshot.modules) setModules(snapshot.modules);
    if (snapshot.regions) setRegions(snapshot.regions);
    if (snapshot.areas) setAreas(snapshot.areas);
    if (snapshot.nodes) setNodes(snapshot.nodes);
    if (snapshot.positionItems) setPositionItems(snapshot.positionItems);
  }, []);
  const contextValue = React.useMemo(() => ({
    modules, regions, areas, nodes, positionItems,
    images, rows, columns, hasElevation, mapView,
    floorsCount, modulesCount, warehouseCode, warehouseName,
    activeTab, selectedCells, scale, editingId,
    updateModule, addModule, removeModule,
    selectModuleRegion, updateRegion, saveRegionNodes,
    addArea, updateArea, removeArea, saveAreaNodes,
    addPositionItem, updatePositionItem, removePositionItem, discardUnsaved,
    upsertNodes, removeNodes, clearModifiedFlags,
    setActiveTab, setSelectedCells, setScale, setEditingId, setInitialEditingKeys,
    getAllRegionNodes, getAllAreaNodes, getTakenCells, getRegionNodes,
    initialEditingKeys,
    posDirections, setPosDirections,
    posName, setPosName,
    posQrCode, setPosQrCode,
    mapScopes, currentMapScopeId, setCurrentMapScopeId,
    zoneTypes, warehouses, restoreSnapshot, isLoading, refreshGlobal, refreshFloor,
    allDevices, allDeviceTypes, allLocations, setAllLocations, robotNodePositions,
    zonesToDelete, regionsToDelete, clearDeleteQueue, readOnly,
    warehouseType, setWarehouseType, isManualWarehouse
  }), [
    modules, regions, areas, nodes, positionItems,
    images, rows, columns, hasElevation, mapView,
    floorsCount, modulesCount, warehouseCode, warehouseName,
    activeTab, selectedCells, scale, editingId,
    updateModule, addModule, removeModule,
    selectModuleRegion, updateRegion, saveRegionNodes,
    addArea, updateArea, removeArea, saveAreaNodes,
    addPositionItem, updatePositionItem, removePositionItem, discardUnsaved,
    upsertNodes, removeNodes, clearModifiedFlags,
    setActiveTab, setSelectedCells, setScale, setEditingId, setInitialEditingKeys,
    getAllRegionNodes, getAllAreaNodes, getTakenCells, getRegionNodes,
    initialEditingKeys,
    posDirections, setPosDirections,
    posName, setPosName,
    posQrCode, setPosQrCode,
    mapScopes, currentMapScopeId, setCurrentMapScopeId,
    zoneTypes, warehouses, restoreSnapshot, isLoading, refreshGlobal, refreshFloor,
    allDevices, allDeviceTypes, allLocations, setAllLocations, robotNodePositions,
    zonesToDelete, regionsToDelete, clearDeleteQueue, readOnly,
    warehouseType, isManualWarehouse
  ]);

  return (
    <WarehouseConfigContext.Provider value={contextValue}>
      {children}
    </WarehouseConfigContext.Provider>
  );
};

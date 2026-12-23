'use client';
import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import { hasAnyDirection, getSelectedTileName } from './warehouse-types';
import type {
  TabKey,
  ModuleRegionConfig,
  AreaConfig,
  PositionConfig,
  DirectionFlags,
} from './warehouse-types';
export interface TowerProps {
  id: string;
  code: string;
  name: string;
  status?: string;
  tower_order?: number;
  max_capacity_kg?: number | null;
}
import type { MapView } from './map-coordinates';
import {
  listWcsSites,
  listWcsAreas,
  listWcsMapVersions,
  getWcsVersionSnapshot,
} from '../../wcsActions';
import type {
  WcsSite,
  WcsOperationalArea,
  WcsMapVersion,
  WcsSubMap,
  WcsMapSnapshot,
} from '@/types/wcs';
import {
  buildSubMapCanvasNodes,
  getSubMapGridSpec,
  type WcsPositionConfig,
} from './wcs-map-adapter';

export interface WarehouseConfigContextType {
  // WCS State
  wcsSite: WcsSite | null;
  wcsVersions: WcsMapVersion[];
  currentVersionId: string;
  setCurrentVersionId: (id: string) => void;
  wcsSnapshot: WcsMapSnapshot | null;
  wcsAreas: WcsOperationalArea[];
  wcsSubMaps: WcsSubMap[];
  currentSubMap: WcsSubMap | null;
  isDraftVersion: boolean;
  hasLayoutDirty: boolean;
  setHasLayoutDirty: (dirty: boolean) => void;
  setCanvasNodes: React.Dispatch<React.SetStateAction<Record<string, WcsPositionConfig>>>;

  // Legacy / Shared Canvas Data (consumed by WarehouseMap.tsx)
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
  addArea: (
    regionId: string,
    initial?: Pick<AreaConfig, 'name' | 'code' | 'areaType' | 'zoneTypeId' | 'nodes'>,
  ) => void;
  updateArea: (id: string, data: Partial<AreaConfig>) => void;
  removeArea: (id: string) => void;
  saveAreaNodes: (areaId: string, nodes: string[]) => void;
  addPositionItem: (regionId: string) => void;
  updatePositionItem: (id: string, data: Partial<PositionConfig>) => void;
  removePositionItem: (id: string) => void;
  upsertNodes: (
    keys: string[],
    directions: DirectionFlags,
    qrCode?: string,
    areaType?: string,
    preserveDirections?: boolean,
    name?: string,
  ) => void;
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
  nodes: Record<string, WcsPositionConfig>;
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

export const WarehouseConfigContext = createContext<WarehouseConfigContextType | null>(null);

export const useWarehouseConfig = () => {
  const ctx = useContext(WarehouseConfigContext);
  if (!ctx) throw new Error('useWarehouseConfig must be used within WarehouseConfigProvider');
  return ctx;
};

const genId = () => Math.random().toString(36).slice(2, 10);

export const WarehouseConfigProvider: React.FC<{
  children: React.ReactNode;
  warehouseId: string;
  initialRows?: number;
  initialColumns?: number;
  initialModules?: number;
  initialFloors?: number;
  initialWarehouseType?: string;
  readOnly?: boolean;
}> = ({
  children,
  warehouseId,
  initialRows = 5,
  initialColumns = 9,
  initialModules = 1,
  initialFloors = 1,
  initialWarehouseType,
  readOnly = false,
}) => {
  // WCS Core States
  const [wcsSite, setWcsSite] = useState<WcsSite | null>(null);
  const [wcsVersions, setWcsVersions] = useState<WcsMapVersion[]>([]);
  const [currentVersionId, setCurrentVersionId] = useState<string>('');
  const [wcsSnapshot, setWcsSnapshot] = useState<WcsMapSnapshot | null>(null);
  const [wcsAreas, setWcsAreas] = useState<WcsOperationalArea[]>([]);
  const [hasLayoutDirty, setHasLayoutDirty] = useState(false);

  // Canvas & Shared States
  const [mapView] = useState<MapView>('PLAN');
  const [rows, setRows] = useState(initialRows);
  const [columns, setColumns] = useState(initialColumns);
  const [hasElevation, setHasElevation] = useState(true);
  const [floorsCount, setFloorsCount] = useState(initialFloors);
  const [modulesCount, setModulesCount] = useState(initialModules);
  const [warehouseCode, setWarehouseCode] = useState('');
  const [warehouseName, setWarehouseName] = useState('');
  const [warehouseType, setWarehouseType] = useState<string>(initialWarehouseType || 'AUTOMATED');

  const [modules, setModules] = useState<TowerProps[]>([]);
  const [regions, setRegions] = useState<ModuleRegionConfig[]>([]);
  const [areas, setAreas] = useState<AreaConfig[]>([]);
  const [nodes, setNodes] = useState<Record<string, WcsPositionConfig>>({});
  const [positionItems, setPositionItems] = useState<PositionConfig[]>([]);
  const [mapScopes, setMapScopes] = useState<any[]>([]);
  const [allDevices] = useState<any[]>([]);
  const [allDeviceTypes] = useState<any[]>([]);
  const [allLocations, setAllLocations] = useState<any[]>([]);
  const [robotNodePositions] = useState<Record<string, string>>({});
  const [currentMapScopeId, setCurrentMapScopeId] = useState<string>('');
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [zonesToDelete, setZonesToDelete] = useState<string[]>([]);
  const [regionsToDelete, setRegionsToDelete] = useState<ModuleRegionConfig[]>([]);

  const [globalRefreshCounter, setGlobalRefreshCounter] = useState(0);
  const [floorRefreshCounter, setFloorRefreshCounter] = useState(0);

  const refreshGlobal = useCallback(() => setGlobalRefreshCounter((p) => p + 1), []);
  const refreshFloor = useCallback(() => setFloorRefreshCounter((p) => p + 1), []);
  const clearDeleteQueue = useCallback(() => {
    setZonesToDelete([]);
    setRegionsToDelete([]);
  }, []);

  const [activeTab, setActiveTab] = useState<TabKey>('grid');
  const [selectedCells, setSelectedCells] = useState<Set<string>>(new Set());
  const [scale, setScale] = useState(1);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [initialEditingKeys, setInitialEditingKeys] = useState<Set<string>>(new Set());

  const [posDirections, setPosDirections] = useState<DirectionFlags>({
    up: false,
    down: false,
    left: false,
    right: false,
  });
  const [posName, setPosName] = useState('');
  const [posQrCode, setPosQrCode] = useState('');

  // Preload SVG tile images used by WarehouseMap.tsx
  const [images, setImages] = useState<Record<string, HTMLImageElement>>({});
  React.useEffect(() => {
    const directions = [
      'up',
      'down',
      'left',
      'right',
      'straight-horizontal',
      'straight-vertical',
      'corner-lu',
      'corner-ru',
      'corner-ld',
      'corner-rd',
      't-up',
      't-down',
      't-left',
      't-right',
      'corner',
    ];
    const suffixes = [
      '',
      '-import',
      '-export',
      '-wait',
      '-charge',
      '-storage',
      '-moving',
      '-lifter',
      '-buffer',
    ];
    const svgNames = [
      'node.svg',
      'st1-shuttle.svg',
      'st2-shuttle.svg',
      'st3-shuttle.svg',
      'lifter.svg',
      'lifter-new.svg',
      'nx.svg',
      'goods.svg',
    ];
    suffixes.forEach((s) => {
      if (s) svgNames.push(s.substring(1) + '.svg');
    });
    directions.forEach((d) => {
      suffixes.forEach((s) => {
        if (s) svgNames.push(`${d}${s}.svg`);
      });
    });

    svgNames.forEach((name) => {
      const img = new Image();
      img.src = `/svgMap/${name}`;
      img.onload = () => setImages((prev) => ({ ...prev, [name]: img }));
    });
  }, []);

  // 1. Load Site, Operational Areas, and Map Versions from WCS
  React.useEffect(() => {
    if (!warehouseId) return;
    let cancelled = false;

    const loadSiteData = async () => {
      setIsLoading(true);
      try {
        const [sitesRes, areasRes, versionsRes] = await Promise.all([
          listWcsSites(),
          listWcsAreas(warehouseId),
          listWcsMapVersions(warehouseId),
        ]);
        if (cancelled) return;

        if (sitesRes.ok) {
          setWarehouses(sitesRes.data);
          const found = sitesRes.data.find((s) => s.id === warehouseId) || null;
          setWcsSite(found);
          if (found) {
            setWarehouseCode(found.site_code);
            setWarehouseName(found.name);
          }
        }

        if (areasRes.ok) {
          setWcsAreas(areasRes.data);
          setModulesCount(areasRes.data.length);
        }

        if (versionsRes.ok) {
          const sorted = [...versionsRes.data].sort((a, b) => b.revision - a.revision);
          setWcsVersions(sorted);
          setCurrentVersionId((prev) => {
            if (prev && sorted.some((v) => v.id === prev)) return prev;
            const draft = sorted.find((v) => v.status === 'DRAFT');
            const published = sorted.find((v) => v.status === 'PUBLISHED');
            return draft?.id || published?.id || sorted[0]?.id || '';
          });
        }
      } catch (err) {
        console.error('[WarehouseContext] Error loading WCS site data:', err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    loadSiteData();
    return () => {
      cancelled = true;
    };
  }, [warehouseId, globalRefreshCounter]);

  // 2. Load Full Map Snapshot for selected MapVersion
  React.useEffect(() => {
    if (!currentVersionId) {
      setWcsSnapshot(null);
      setMapScopes([]);
      setCurrentMapScopeId('');
      setNodes({});
      setRows(0);
      setColumns(0);
      setHasElevation(false);
      return;
    }

    let cancelled = false;
    const loadSnapshot = async () => {
      setIsLoading(true);
      try {
        const snapRes = await getWcsVersionSnapshot(currentVersionId);
        if (cancelled) return;
        if (!snapRes.ok) {
          console.error('[WarehouseContext] Snapshot error:', snapRes.error);
          return;
        }
        const snap = snapRes.data;
        setWcsSnapshot(snap);
        setWcsAreas(snap.areas);
        setFloorsCount(snap.sub_maps.length);

        const sortedSubMaps = [...snap.sub_maps].sort(
          (a, b) => a.floor_no - b.floor_no || a.code.localeCompare(b.code),
        );
        setMapScopes(
          sortedSubMaps.map((sm) => ({
            id: sm.id,
            code: sm.code,
            name: sm.attributes?.label || sm.code,
            floor_number: sm.floor_no,
          })),
        );

        setCurrentMapScopeId((prev) => {
          if (prev && sortedSubMaps.some((sm) => sm.id === prev)) return prev;
          return sortedSubMaps[0]?.id || '';
        });
        setHasLayoutDirty(false);
      } catch (err) {
        console.error('[WarehouseContext] Error loading snapshot:', err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    loadSnapshot();
    return () => {
      cancelled = true;
    };
  }, [currentVersionId, floorRefreshCounter]);

  const wcsSubMaps = useMemo(
    () =>
      [...(wcsSnapshot?.sub_maps || [])].sort(
        (a, b) => a.floor_no - b.floor_no || a.code.localeCompare(b.code),
      ),
    [wcsSnapshot],
  );

  const currentSubMap = useMemo(
    () => wcsSubMaps.find((sm) => sm.id === currentMapScopeId) || null,
    [wcsSubMaps, currentMapScopeId],
  );

  const isDraftVersion = useMemo(() => {
    const activeVer = wcsVersions.find((v) => v.id === currentVersionId) || wcsSnapshot?.version;
    return activeVer?.status === 'DRAFT';
  }, [wcsVersions, currentVersionId, wcsSnapshot]);

  // 3. Build Canvas Grid Data when active SubMap or Snapshot changes
  React.useEffect(() => {
    if (!wcsSnapshot || !currentSubMap) {
      setNodes({});
      setRows(0);
      setColumns(0);
      setHasElevation(false);
      setAllLocations([]);
      setPositionItems([]);
      return;
    }

    const built = buildSubMapCanvasNodes(wcsSnapshot, currentSubMap);
    setRows(built.rows);
    setColumns(built.cols);
    setHasElevation(true);
    setNodes(built.nodes);
    setPositionItems(Object.values(built.nodes));
    setAllLocations([]);
    setSelectedCells(new Set());
    setHasLayoutDirty(false);
  }, [wcsSnapshot, currentSubMap]);

  // --- Legacy / Canvas helper callbacks (kept for WarehouseMap.tsx compatibility) ---
  const updateModule = useCallback((id: string, data: Partial<TowerProps>) => {
    setModules((prev) => prev.map((m) => (m.id === id ? { ...m, ...data, isModified: true } : m)));
  }, []);

  const addModule = useCallback(() => genId(), []);
  const removeModule = useCallback((id: string) => {
    setModules((prev) => prev.filter((m) => m.id !== id));
  }, []);
  const selectModuleRegion = useCallback((_moduleId: string) => {}, []);
  const updateRegion = useCallback((id: string, data: Partial<ModuleRegionConfig>) => {
    setRegions((prev) => prev.map((r) => (r.id === id ? { ...r, ...data } : r)));
  }, []);
  const saveRegionNodes = useCallback((regionId: string, ns: string[]) => {
    setRegions((prev) => prev.map((r) => (r.id === regionId ? { ...r, nodes: ns } : r)));
  }, []);
  const addArea = useCallback(
    (
      regionId: string,
      initial?: Pick<AreaConfig, 'name' | 'code' | 'areaType' | 'zoneTypeId' | 'nodes'>,
    ) => {
      const newId = genId();
      setAreas((prev) => [
        ...prev,
        {
          id: newId,
          regionId,
          areaType: '',
          name: '',
          code: '',
          nodes: [],
          importDirection: '',
          isNew: true,
          ...initial,
        },
      ]);
    },
    [],
  );
  const updateArea = useCallback((id: string, data: Partial<AreaConfig>) => {
    setAreas((prev) => prev.map((a) => (a.id === id ? { ...a, ...data } : a)));
  }, []);
  const removeArea = useCallback((id: string) => {
    setAreas((prev) => prev.filter((a) => a.id !== id));
  }, []);
  const saveAreaNodes = useCallback((areaId: string, ns: string[]) => {
    setAreas((prev) => prev.map((a) => (a.id === areaId ? { ...a, nodes: ns } : a)));
  }, []);
  const addPositionItem = useCallback((_regionId: string) => {}, []);
  const updatePositionItem = useCallback((id: string, data: Partial<PositionConfig>) => {
    setPositionItems((prev) => prev.map((p) => (p.key === id ? { ...p, ...data } : p)));
  }, []);
  const removePositionItem = useCallback((id: string) => {
    setPositionItems((prev) => prev.filter((p) => p.key !== id));
  }, []);

  const removeNodes = useCallback(
    (keys: string[]) => {
      const floorPrefix = `map_${currentMapScopeId}:`;
      setNodes((prev) => {
        const next = { ...prev };
        keys.forEach((k) => delete next[`${floorPrefix}${k}`]);
        return next;
      });
      setHasLayoutDirty(true);
    },
    [currentMapScopeId],
  );

  const upsertNodes = useCallback(
    (
      keys: string[],
      directions: DirectionFlags,
      qrCode?: string,
      areaType?: string,
      preserveDirections?: boolean,
      name?: string,
    ) => {
      const floorPrefix = `map_${currentMapScopeId}:`;
      setNodes((prev) => {
        const next = { ...prev };
        keys.forEach((k) => {
          const fullKey = `${floorPrefix}${k}`;
          const prevData = next[fullKey];
          const resolvedDirections =
            preserveDirections && prevData && hasAnyDirection(prevData.directions)
              ? prevData.directions
              : directions;
          const resolvedAreaType = areaType || prevData?.areaType || '';
          next[fullKey] = {
            ...(prevData || {}),
            key: fullKey,
            regionId: prevData?.regionId || '',
            name: name !== undefined ? name : prevData?.name ?? '',
            directions: resolvedDirections,
            qrCode: qrCode !== undefined ? qrCode : prevData?.qrCode ?? '',
            areaType: resolvedAreaType,
            imgName: getSelectedTileName(resolvedDirections, resolvedAreaType),
            nodeId: prevData?.nodeId,
          };
        });
        return next;
      });
      setHasLayoutDirty(true);
    },
    [currentMapScopeId],
  );

  const discardUnsaved = useCallback(() => {
    if (wcsSnapshot && currentSubMap) {
      const built = buildSubMapCanvasNodes(wcsSnapshot, currentSubMap);
      setNodes(built.nodes);
      const spec = getSubMapGridSpec(currentSubMap);
      setRows(Math.max(spec.rows, built.rows));
      setColumns(Math.max(spec.cols, built.cols));
    }
    setHasLayoutDirty(false);
    setEditingId(null);
    setSelectedCells(new Set());
  }, [wcsSnapshot, currentSubMap]);

  const clearModifiedFlags = useCallback(() => {
    setHasLayoutDirty(false);
  }, []);

  const getAllRegionNodes = useCallback(() => new Set<string>(), []);
  const getAllAreaNodes = useCallback(() => new Set<string>(), []);
  const getTakenCells = useCallback((_tab: TabKey, _excludeId?: string) => new Set<string>(), []);
  const getRegionNodes = useCallback((_regionId: string) => new Set<string>(), []);
  const restoreSnapshot = useCallback((snapshot: any) => {
    if (snapshot?.nodes) setNodes(snapshot.nodes);
  }, []);

  const effectiveReadOnly = readOnly || !isDraftVersion;

  return (
    <WarehouseConfigContext.Provider
      value={{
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
        setCanvasNodes: setNodes,

        modules,
        regions,
        areas,
        mapScopes,
        currentMapScopeId,
        setCurrentMapScopeId,
        positionItems,
        images,
        mapView,
        rows,
        columns,
        hasElevation,
        floorsCount,
        modulesCount,
        warehouseCode,
        warehouseName,
        warehouseType,
        setWarehouseType,
        isManualWarehouse: false,

        activeTab,
        selectedCells,
        scale,
        editingId,
        setEditingId,
        initialEditingKeys,
        setInitialEditingKeys,

        updateModule,
        addModule,
        removeModule,
        selectModuleRegion,
        updateRegion,
        saveRegionNodes,
        addArea,
        updateArea,
        removeArea,
        saveAreaNodes,
        addPositionItem,
        updatePositionItem,
        removePositionItem,
        upsertNodes,
        removeNodes,
        discardUnsaved,
        clearModifiedFlags,

        setActiveTab,
        setSelectedCells,
        setScale,
        getAllRegionNodes,
        getAllAreaNodes,
        getTakenCells,
        getRegionNodes,
        nodes,
        allDevices,
        allDeviceTypes,
        allLocations,
        setAllLocations,
        robotNodePositions,

        posDirections,
        setPosDirections,
        posName,
        setPosName,
        posQrCode,
        setPosQrCode,
        warehouses,
        restoreSnapshot,
        isLoading,
        refreshGlobal,
        refreshFloor,
        zonesToDelete,
        regionsToDelete,
        clearDeleteQueue,
        readOnly: effectiveReadOnly,
      }}
    >
      {children}
    </WarehouseConfigContext.Provider>
  );
};

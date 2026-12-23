'use client';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
function getMapEditingTab(tab: 'grid' | 'module' | 'region' | 'area' | 'position', mapView?: string) {
  return mapView === 'ELEVATION' && tab === 'module' ? 'region' : tab;
}
import { projectRow, locationMatchesNode } from './map-coordinates';
import { useWarehouseConfig } from './WarehouseContext';
import { hasAnyDirection, getSelectedTileName, AreaConfig, PositionConfig } from './warehouse-types';
import { useOverlayScrollbars } from 'overlayscrollbars-react';

const CELL_SIZE = 30;
// bản đồ tương tác trực quan để hiển thị bên trái màn hình ( dạng lưới Grid)
//Nó vẽ sơ đồ kho lên một thẻ <canvas> của HTML5 (giúp tối ưu hiệu năng hiển thị hàng ngàn ô vuông cùng lúc thay vì dùng thẻ div).
//lấy tọa độ từ warehouse context để biết ô nào thuộc Tầng nào,
//  ô nào thuộc Khu vực nào để tô màu (xanh, xám) và chèn ảnh SVG lên đúng tọa độ.
//Xử lý các sự kiện chuột phức tạp của người dùng: Kéo chuột để quét chọn nhiều ô vuông (selectionBoxRef),
// di chuột để xem thông tin ô (hoveredCell), hỗ trợ phóng to / thu nhỏ bản đồ (Zoom in / Zoom out).
/**
 * Component hiển thị bản đồ lưới của kho hàng (Canvas 2D)
 * Xử lý các logic: vẽ map, zoom, pan, select cells
 */
// Ngay đầu Component, nó sử dụng hook useWarehouseConfig() để lấy ra các State và các hàm cập nhật từ Context:
interface WarehouseMapProps { floorPlan?: boolean; onPickCell?: (cell: string) => void; onRegionClick?: (regionId: string) => boolean | void; onAreaClick?: (areaId: string) => boolean | void; onRequirePickAnchor?: () => void; pendingAnchors?: string[]; allowedAreaRegions?: ReadonlySet<string>; allowUnassignedAreaCells?: boolean }

const WarehouseMap: React.FC<WarehouseMapProps> = ({ floorPlan = false, onPickCell, onRegionClick, onAreaClick, onRequirePickAnchor, pendingAnchors, allowedAreaRegions, allowUnassignedAreaCells }) => {
  const {
    activeTab: selectedTab, selectedCells, setSelectedCells, scale, setScale,
    nodes, modules, regions, areas, getTakenCells, positionItems, initialEditingKeys,
    images, rows, columns, updateArea, editingId, setEditingId, setInitialEditingKeys,
    posDirections, posName, posQrCode, currentMapScopeId,
    setActiveTab, readOnly, allLocations, mapView
  } = useWarehouseConfig();

  const safeRows = Number.isFinite(rows) && rows > 0 ? rows : 0;
  const safeColumns = Number.isFinite(columns) && columns > 0 ? columns : 0;
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;

  const activeTab = getMapEditingTab(selectedTab, mapView);
  const screenRow = (row: number) => projectRow(row, safeRows, mapView);

  const scrollContainerRef = React.useRef<HTMLDivElement>(null);// Khung cuộn bản đồ
  const containerRef = React.useRef<HTMLDivElement>(null);// Vùng chứa bản đồ (dùng tính tọa độ chuột)
  const canvasRef = React.useRef<HTMLCanvasElement>(null);// Thẻ canvas để vẽ bản đồ
  const selectionBoxRef = React.useRef<HTMLDivElement>(null);// Khung chọn vùng (khi kéo chuột)
  const selectionStateRef = React.useRef<{// Lưu trạng thái chọn vùng
    isSelecting: boolean;
    startX: number;
    startY: number;
    startClientX?: number;
    startClientY?: number;
  }>({ isSelecting: false, startX: 0, startY: 0 });

  const [init] = useOverlayScrollbars({
    defer: true,
    options: { scrollbars: { autoHide: 'leave', theme: 'os-theme-dark os-theme-hover' } }
  });

  useEffect(() => {
    if (scrollContainerRef.current) {
      init({
        target: scrollContainerRef.current,
        elements: { viewport: scrollContainerRef.current }
      });
    }
  }, [init, scrollContainerRef]);

  const [visibleRange, setVisibleRange] = useState({
    rStart: 0, rEnd: 30,
    cStart: 0, cEnd: 40,
  });

  const [hoveredCell, setHoveredCell] = useState<string | null>(null);

  const valueToGridMap = useMemo(() => {
    const map = new Map<string, { r: number; c: number }>();
    const prefix = `map_${currentMapScopeId}:`;

    const extractStationId = (val: unknown): string | null => {
      if (!val) return null;
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
          try {
            return JSON.parse(trimmed);
          } catch (e) {
            return trimmed.replace(/^"+|"+$/g, '');
          }
        }
        if (trimmed.startsWith('{')) {
          try {
            const obj = JSON.parse(trimmed);
            return extractStationIdFromObject(obj);
          } catch (e) { }
        }
        return trimmed;
      }
      if (typeof val === 'object') {
        return extractStationIdFromObject(val);
      }
      return null;
    };

    const extractStationIdFromObject = (obj: unknown): string | null => {
      if (!obj) return null;
      const record = obj as Record<string, unknown>;
      const keys = ["station_id", "stationId", "point_id", "pointId", "id", "value"];
      for (const key of keys) {
        const value = record[key];
        if (typeof value === 'string' && value.trim() !== "") {
          return value.trim();
        }
      }
      const amr = record["amr"];
      if (amr && typeof amr === 'object') {
        const amrRecord = amr as Record<string, unknown>;
        for (const key of keys) {
          const value = amrRecord[key];
          if (typeof value === 'string' && value.trim() !== "") {
            return value.trim();
          }
        }
      }
      return null;
    };

    Object.values(nodes).forEach(n => {
      if (n.key.startsWith(prefix)) {
        const coordPart = n.key.split(':')[1];
        const [r, c] = coordPart.split(',').map(Number);
        const gridPos = { r, c };
        const registerGridValue = (value?: string | null) => {
          const trimmed = value?.trim();
          if (!trimmed) return;
          map.set(trimmed, gridPos);
          map.set(trimmed.toUpperCase(), gridPos);
          map.set(trimmed.toLowerCase(), gridPos);
        };

        const stationId = extractStationId(n.value);
        registerGridValue(stationId);

        if (n.value && typeof n.value === 'string' && n.value !== stationId) {
          registerGridValue(n.value);
        }

        registerGridValue(n.name);
      }
    });
    return map;
  }, [nodes, currentMapScopeId]);

  const nodeIdToGridMap = useMemo(() => {
    const map = new Map<string, { r: number; c: number }>();
    const prefix = `map_${currentMapScopeId}:`;

    Object.values(nodes).forEach(n => {
      if (!n.key.startsWith(prefix) || !n.nodeId) return;
      const coordPart = n.key.split(':')[1];
      const [r, c] = coordPart.split(',').map(Number);
      map.set(n.nodeId, { r, c });
    });

    return map;
  }, [nodes, currentMapScopeId]);




  //Tính toán sơ bộ toạ độ bằng useMemo (Dòng 47 - 121)
  //Trước khi vẽ, bản đồ cần biết nhanh toạ độ nào thuộc về tầng nào hoặc khu vực nào.
  // useMemo sẽ chạy để lọc ra danh sách ô chỉ thuộc về map hiện tại (currentMapScopeId)
  // và tạo các bản đồ ánh xạ nhanh (Maps):
  const {
    regionNodes, areaNodes, areaMap, cellToAreaMap, nodeMap,
    cellToPositionItemMap, positionItemByKeyMap, cellToRegionMap,
    storageAreas
  } = useMemo(() => {
    const fNodes = new Set<string>();
    const aNodes = new Set<string>();
    const aMap = new Map<string, AreaConfig>();
    const cToAMap = new Map<string, string>();
    const nMap = new Map<string, PositionConfig>();
    const cToPIMap = new Map<string, typeof positionItems[0]>();
    const pIByKeyMap = new Map<string, typeof positionItems[0]>();
    const cToFMap = new Map<string, string>();

    const currentFloorIds = regions.filter(f => f.mapScopeId === currentMapScopeId).map(f => f.id);

    regions.filter(f => f.mapScopeId === currentMapScopeId).forEach(f => {
      f.nodes.forEach(p => {
        fNodes.add(p);
        cToFMap.set(p, f.id);
      });
    });

    areas.filter(a => floorPlan || !a.regionId || a.zoneScope === 'FLOOR' || currentFloorIds.includes(a.regionId)).forEach(a => {
      aMap.set(a.id, a);
      a.nodes.forEach(p => {
        aNodes.add(p);
        cToAMap.set(p, a.id);
      });
    });

    const prefix = `map_${currentMapScopeId}:`;
    for (const fullKey in nodes) {
      if (fullKey.startsWith(prefix)) {
        nMap.set(fullKey.split(':')[1], nodes[fullKey]);
      }
    }

    positionItems.forEach(p => {
      pIByKeyMap.set(p.key, p);
      p.cellKeys?.forEach(k => cToPIMap.set(k, p));
    });

    const sAreas: { id: string; name: string; center: { r: number, c: number }; nodes: Set<string>; isVertical: boolean }[] = [];
    areas.filter(a => (!a.regionId || a.zoneScope === 'FLOOR' || currentFloorIds.includes(a.regionId) || a.id === editingId) && a.areaType === 'storage').forEach(a => {
      // Use live selection if currently editing this area
      const activeNodes = a.id === editingId ? Array.from(selectedCells) : a.nodes;

      const coords = activeNodes.map(p => p.split(',').map(Number));
      if (coords.length === 0) return;
      const sumR = coords.reduce((acc, curr) => acc + curr[0], 0);
      const sumC = coords.reduce((acc, curr) => acc + curr[1], 0);

      const rows_coords = coords.map(c => c[0]);
      const cols_coords = coords.map(c => c[1]);
      const minR = Math.min(...rows_coords);
      const maxR = Math.max(...rows_coords);
      const minC = Math.min(...cols_coords);
      const maxC = Math.max(...cols_coords);
      const height = maxR - minR + 1;
      const width = maxC - minC + 1;

      sAreas.push({
        id: a.id,
        name: a.name,
        center: { r: sumR / coords.length, c: sumC / coords.length },
        nodes: new Set(activeNodes),
        isVertical: height > width
      });
    });

    return {
      regionNodes: fNodes, areaNodes: aNodes, areaMap: aMap,
      cellToAreaMap: cToAMap, nodeMap: nMap, cellToPositionItemMap: cToPIMap,
      positionItemByKeyMap: pIByKeyMap, cellToRegionMap: cToFMap,
      storageAreas: sAreas
    };
  }, [regions, areas, nodes, positionItems, currentMapScopeId, editingId, selectedCells, floorPlan]);

  const hoveredArea = useMemo(() => {
    if (!hoveredCell) return null;
    const areaId = cellToAreaMap.get(hoveredCell);
    return areaId ? areaMap.get(areaId) : null;
  }, [hoveredCell, cellToAreaMap, areaMap]);

  const hoveredNode = useMemo(() => {
    if (!hoveredCell || activeTab !== 'position') return null;
    return nodeMap.get(hoveredCell);
  }, [hoveredCell, nodeMap, activeTab]);

  // Ref for event handlers to avoid stale closures
  const latestRef = React.useRef({
    activeTab, editingId, areas, cellToAreaMap, cellToRegionMap, areaNodes, regionNodes, selectedCells, getTakenCells, rows, columns, updateArea, setSelectedCells, setEditingId, setInitialEditingKeys, currentMapScopeId, nodeMap
  });
  useEffect(() => {
    latestRef.current = {
      activeTab, editingId, areas, cellToAreaMap, cellToRegionMap, areaNodes, regionNodes, selectedCells, getTakenCells, rows, columns, updateArea, setSelectedCells, setEditingId, setInitialEditingKeys, currentMapScopeId, nodeMap
    };
  });

  const getColName = (index: number) => {
    let name = '';
    let i = index;
    while (i >= 0) {
      name = String.fromCharCode(65 + (i % 26)) + name;
      i = Math.floor(i / 26) - 1;
    }
    return name;
  };

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const handleResize = () => {
      if (safeRows <= 0 || safeColumns <= 0) return;
      const cw = el.clientWidth - 50;
      const ch = el.clientHeight - 50;
      if (cw <= 0 || ch <= 0) return;
      const sw = safeColumns * CELL_SIZE;
      const sh = safeRows * CELL_SIZE;
      // Tự động tính tỷ lệ co giãn tối đa để vừa khít hoàn hảo với màn hình hiển thị (không giới hạn bởi 1)
      const fit = Math.min(cw / sw, ch / sh);
      if (!Number.isFinite(fit) || fit <= 0) return;

      // Trên thiết bị di động/máy tính bảng (chiều ngang hẹp), không để tỷ lệ zoom nhỏ hơn 0.65
      // để các ô kệ hiển thị to, rõ ràng và dễ dàng bấm chọn bằng ngón tay. Người dùng có thể cuộn ngang để xem.
      const isMobile = typeof window !== 'undefined' ? window.innerWidth < 1024 : false;
      const finalFit = isMobile ? Math.max(0.65, fit) : fit;

      setScale(Math.round(finalFit * 100) / 100);
    };

    handleResize();

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [setScale, safeRows, safeColumns]);

  /**
   * Tính toán vùng hiển thị (visibleRange) hiện tại trên canvas khi người dùng cuộn (scroll) bản đồ
   * Giúp tối ưu hiệu năng: chỉ vẽ những ô nằm trong khung nhìn
   */
  const handleScroll = useCallback(() => {
    if (!scrollContainerRef.current) return;
    if (safeRows <= 0 || safeColumns <= 0) {
      setVisibleRange(prev => {
        if (prev.rStart === 0 && prev.rEnd === -1 && prev.cStart === 0 && prev.cEnd === -1) return prev;
        return { rStart: 0, rEnd: -1, cStart: 0, cEnd: -1 };
      });
      return;
    }
    const { scrollTop, scrollLeft, clientHeight, clientWidth } = scrollContainerRef.current;
    const rStart = Math.max(0, Math.floor(scrollTop / (CELL_SIZE * safeScale)) - 2);
    const rEnd = Math.min(safeRows - 1, Math.ceil((scrollTop + clientHeight) / (CELL_SIZE * safeScale)) + 2);
    const cStart = Math.max(0, Math.floor(scrollLeft / (CELL_SIZE * safeScale)) - 2);
    const cEnd = Math.min(safeColumns - 1, Math.ceil((scrollLeft + clientWidth) / (CELL_SIZE * safeScale)) + 2);
    setVisibleRange(prev => {
      if (prev.rStart === rStart && prev.rEnd === rEnd && prev.cStart === cStart && prev.cEnd === cEnd) return prev;
      return { rStart, rEnd, cStart, cEnd };
    });
  }, [safeScale, safeRows, safeColumns]);

  useEffect(() => {
    const scrollContainer = scrollContainerRef.current;
    if (!scrollContainer) return;
    let ticking = false;
    const onScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          handleScroll();
          ticking = false;
        });
        ticking = true;
      }
    };
    scrollContainer.addEventListener('scroll', onScroll);
    handleScroll();
    return () => scrollContainer.removeEventListener('scroll', onScroll);
  }, [handleScroll]);

  // Scroll to selected nodes when editingId changes
  useEffect(() => {
    if (editingId && selectedCells.size > 0 && scrollContainerRef.current) {
      const coords = Array.from(selectedCells).map(k => k.split(',').map(Number));
      const minR = Math.min(...coords.map(c => c[0]));
      const maxR = Math.max(...coords.map(c => c[0]));
      const minC = Math.min(...coords.map(c => c[1]));
      const maxC = Math.max(...coords.map(c => c[1]));

      const centerR = screenRow((minR + maxR) / 2) + 0.5;
      const centerC = (minC + maxC + 1) / 2;

      const container = scrollContainerRef.current;
      const targetX = (centerC * CELL_SIZE * scale) - (container.clientWidth / 2) + 40; // +40 for margins
      const targetY = (centerR * CELL_SIZE * scale) - (container.clientHeight / 2) + 32;

      container.scrollTo({
        left: Math.max(0, targetX),
        top: Math.max(0, targetY),
        behavior: 'smooth'
      });
    }
  }, [editingId]); // Only trigger when we start editing a new item

  //Sử dụng requestAnimationFrame để giới hạn tần suất vẽ lại Canvas tối đa bằng tần số quét màn hình (60 FPS), loại bỏ lag.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = columns * CELL_SIZE;
    const h = rows * CELL_SIZE;
    const resolutionScale = scale * dpr;
    if (canvas.width !== Math.floor(w * resolutionScale) || canvas.height !== Math.floor(h * resolutionScale)) {
      canvas.width = Math.floor(w * resolutionScale);
      canvas.height = Math.floor(h * resolutionScale);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    // Vẽ đường lưới
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(resolutionScale, 0, 0, resolutionScale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#677594";
    for (let r = visibleRange.rStart; r <= visibleRange.rEnd; r++) {
      for (let c = visibleRange.cStart; c <= visibleRange.cEnd; c++) {
        ctx.beginPath();
        ctx.arc(c * CELL_SIZE + CELL_SIZE / 2, r * CELL_SIZE + CELL_SIZE / 2, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const isEditing = !!editingId;
    const currentPosItem = isEditing && activeTab === 'position' ? positionItemByKeyMap.get(editingId!) : null;
    const currentArea = isEditing && activeTab === 'area' ? areaMap.get(editingId!) : null;
    for (let r = visibleRange.rStart; r <= visibleRange.rEnd; r++) {
      for (let c = visibleRange.cStart; c <= visibleRange.cEnd; c++) {
        const key = `${screenRow(r)},${c}`;
        const isSelected = selectedCells.has(key);
        const hasFloorPos = regionNodes.has(key);
        const hasAreaPos = areaNodes.has(key);
        const nodeConfig = nodeMap.get(key);
        let imgName = '';
        let bgColor = '';
        let cellAreaType: string | undefined = undefined;
        // hiển thị màu khi onclick vào ô ở tầng
        if (isSelected) bgColor = 'rgba(7, 110, 184, 0.4)';
        if (floorPlan && hasAreaPos && !bgColor) bgColor = 'rgba(7, 110, 184, 0.15)';

        if (floorPlan) {
          const areaId = cellToAreaMap.get(key);
          const area = areaId ? areaMap.get(areaId) : null;
          if (nodeConfig) {
            cellAreaType = nodeConfig.areaType || area?.areaType;
            if (isSelected && activeTab === 'position') {
              imgName = getSelectedTileName(posDirections, cellAreaType);
            } else {
              imgName = nodeConfig.imgName || getSelectedTileName(nodeConfig.directions, cellAreaType);
            }
          } else if (isSelected && activeTab === 'position') {
            imgName = getSelectedTileName(posDirections, area?.areaType);
          }
        } else if (activeTab === 'region') {
          if (hasFloorPos && !bgColor) bgColor = 'rgba(7, 110, 184, 0.15)';
          if (hasFloorPos || isSelected) imgName = 'node.svg';
        } else if (activeTab === 'area') {
          // Show floor as gray
          if (hasFloorPos && !bgColor) bgColor = '#D8D8D833';

          const isPartOfCurrentEditingArea = isEditing && initialEditingKeys.has(key);
          // gọi hàm bên warehouse-types để lấy tên ảnh
          if (isSelected && isEditing) {
            cellAreaType = currentArea?.areaType;
            imgName = getSelectedTileName({ up: false, down: false, left: false, right: false }, currentArea?.areaType);
          } else if (isPartOfCurrentEditingArea && !isSelected) {
            // This was part of the area but is now deselected - show as floor (gray)
            if (hasFloorPos || isSelected) imgName = 'node.svg';
          } else if (hasAreaPos) {
            const areaId = cellToAreaMap.get(key);
            const area = areaId ? areaMap.get(areaId) : null;
            cellAreaType = area?.areaType;
            imgName = getSelectedTileName({ up: false, down: false, left: false, right: false }, area?.areaType);
          } else if (hasFloorPos || isSelected) {
            imgName = 'node.svg';
          }
        } else if (activeTab === 'position') {
          // Show Area and Position
          const areaId = cellToAreaMap.get(key);
          const area = areaId ? areaMap.get(areaId) : null;
          if (hasAreaPos || isSelected) {
            cellAreaType = area?.areaType;
          }
          if (isSelected) {
            // Khi đang click chọn/chỉnh sửa ở tab Vị trí
            // Lấy tên ảnh dựa trên hướng đi của form (posDirections) và loại khu vực hiện tại
            imgName = getSelectedTileName(posDirections, area?.areaType);
          } else if (nodeConfig && hasAnyDirection(nodeConfig.directions)) {
            // Nếu ô đã lưu cấu hình hướng đi từ trước, lấy ảnh tương ứng của nó
            imgName = nodeConfig.imgName || '';
          } else if (hasAreaPos) {
            // Lấy tên ảnh cơ bản (không hướng) dựa trên loại khu vực
            imgName = getSelectedTileName({ up: false, down: false, left: false, right: false }, area?.areaType);
          } else if (hasFloorPos) {
            // Maybe show floor dots or nothing? User said "hiển thị khu vực và vị trí"
            // I'll keep it subtle or just dots.
          }
        }

        if (cellAreaType === 'lifter') {
          if (!isSelected || activeTab === 'area') bgColor = '#FFFBF5';
        } else if (cellAreaType === 'inbound') {
          if (!isSelected || activeTab === 'area') bgColor = '#D2FFDB';
        }

        if (bgColor) {
          ctx.fillStyle = bgColor;
          ctx.fillRect(c * CELL_SIZE, r * CELL_SIZE, CELL_SIZE, CELL_SIZE);
        }

        if (cellAreaType === 'lifter') {
          ctx.strokeStyle = '#FF8D28';
          ctx.lineWidth = 0.5;
          ctx.strokeRect(c * CELL_SIZE + 0.25, r * CELL_SIZE + 0.25, CELL_SIZE - 0.5, CELL_SIZE - 0.5);
        } else if (cellAreaType === 'inbound') {
          ctx.strokeStyle = '#009130';
          ctx.lineWidth = 0.5;
          ctx.strokeRect(c * CELL_SIZE + 0.25, r * CELL_SIZE + 0.25, CELL_SIZE - 0.5, CELL_SIZE - 0.5);
        }

        // vẻ ảnh lên tọa độ c(cột) và r (hàng)
        if (imgName && images[imgName]) {
          if (imgName === 'lifter-new.svg') {
            const iw = 22;
            const ih = (22 * 16) / 24;
            ctx.drawImage(images[imgName], c * CELL_SIZE + (CELL_SIZE - iw) / 2, r * CELL_SIZE + (CELL_SIZE - ih) / 2, iw, ih);
          } else if (imgName === 'nx.svg') {
            const iconSize = 18;
            ctx.drawImage(images[imgName], c * CELL_SIZE + (CELL_SIZE - iconSize) / 2, r * CELL_SIZE + (CELL_SIZE - iconSize) / 2, iconSize, iconSize);
          } else {
            ctx.drawImage(images[imgName], c * CELL_SIZE, r * CELL_SIZE, CELL_SIZE, CELL_SIZE);
          }
        }

        if (pendingAnchors?.includes(key)) {
          ctx.strokeStyle = '#A85406';
          ctx.lineWidth = 2;
          ctx.strokeRect(c * CELL_SIZE + 2, r * CELL_SIZE + 2, CELL_SIZE - 4, CELL_SIZE - 4);
        }

        // hiển thị location lên map
        if (readOnly && allLocations && nodeConfig && nodeConfig.areaType !== 'lifter') {
          const hasOccupiedGoods = allLocations.some(loc =>
            loc.is_occupied && !loc.is_deleted && locationMatchesNode(loc, nodeConfig),
          );
          if (hasOccupiedGoods && images['goods.svg']) {
            const iconSize = 20;
            const offset = (CELL_SIZE - iconSize) / 2;
            ctx.drawImage(images['goods.svg'], c * CELL_SIZE + offset, r * CELL_SIZE + offset, iconSize, iconSize);
          }
        }
      }
    }

    // thêm viền xanh cho khu vực lưu trữ
    if (activeTab === 'area' || readOnly) {
      ctx.strokeStyle = "#076EB8";
      ctx.lineWidth = 1;
      ctx.lineJoin = 'round';
      for (const area of storageAreas) {
        const areaCells = area.nodes;
        ctx.beginPath();
        for (const cell of area.nodes) {
          const [r, c] = cell.split(',').map(Number);
          if (screenRow(r) < visibleRange.rStart - 1 || screenRow(r) > visibleRange.rEnd + 1 || c < visibleRange.cStart - 1 || c > visibleRange.cEnd + 1) continue;
          const x = c * CELL_SIZE;
          const y = screenRow(r) * CELL_SIZE;
          if (!areaCells.has(`${r + (mapView === 'ELEVATION' ? 1 : -1)},${c}`)) { ctx.moveTo(x, y); ctx.lineTo(x + CELL_SIZE, y); }
          if (!areaCells.has(`${r + (mapView === 'ELEVATION' ? -1 : 1)},${c}`)) { ctx.moveTo(x, y + CELL_SIZE); ctx.lineTo(x + CELL_SIZE, y + CELL_SIZE); }
          if (!areaCells.has(`${r},${c - 1}`)) { ctx.moveTo(x, y); ctx.lineTo(x, y + CELL_SIZE); }
          if (!areaCells.has(`${r},${c + 1}`)) { ctx.moveTo(x + CELL_SIZE, y); ctx.lineTo(x + CELL_SIZE, y + CELL_SIZE); }
        }
        ctx.stroke();
      }
    }

    // Vẽ khung bao Tower & nhãn tầng (T1..TN) để phân biệt rõ khối Tower dựng đứng với Mặt sàn
    // if (!floorPlan && regions.length > 0) {
    //   ctx.save();
    //   regions.forEach((region, idx) => {
    //     const mod = modules.find(m => m.id === region.moduleId);
    //     if (!mod || region.mapScopeId !== currentMapScopeId || !region.nodes.length) return;
    //     let minScreenR = Infinity;
    //     let maxScreenR = -Infinity;
    //     let minC = Infinity;
    //     let maxC = -Infinity;
    //     const distinctRows: number[] = [];

    //     region.nodes.forEach(cell => {
    //       const [r, c] = cell.split(',').map(Number);
    //       if (Number.isNaN(r) || Number.isNaN(c)) return;
    //       const sr = screenRow(r);
    //       if (sr < minScreenR) minScreenR = sr;
    //       if (sr > maxScreenR) maxScreenR = sr;
    //       if (c < minC) minC = c;
    //       if (c > maxC) maxC = c;
    //       if (!distinctRows.includes(sr)) distinctRows.push(sr);
    //     });

    //     if (!Number.isFinite(minScreenR) || !Number.isFinite(minC)) return;
    //     distinctRows.sort((a, b) => b - a); // Hàng dưới cùng trên màn hình = T1

    //     const boxX = minC * CELL_SIZE;
    //     const boxY = minScreenR * CELL_SIZE;
    //     const boxW = (maxC - minC + 1) * CELL_SIZE;
    //     const boxH = (maxScreenR - minScreenR + 1) * CELL_SIZE;

    //     ctx.strokeStyle = '#076EB8';
    //     ctx.lineWidth = 2;
    //     ctx.strokeRect(boxX + 1, boxY + 1, Math.max(0, boxW - 2), Math.max(0, boxH - 2));

    //     // Nhãn tên Tower phía trên khung
    //     const label = mod?.name || region.name || `Tower ${idx + 1}`;
    //     ctx.font = '600 10px Inter, sans-serif';
    //     const textW = ctx.measureText(label).width;
    //     const badgeW = Math.min(boxW, textW + 10);
    //     const badgeY = Math.max(0, boxY - 15);
    //     ctx.fillStyle = '#076EB8';
    //     ctx.fillRect(boxX, badgeY, badgeW, 14);
    //     ctx.fillStyle = '#FFFFFF';
    //     ctx.textBaseline = 'middle';
    //     ctx.fillText(label, boxX + 5, badgeY + 7, Math.max(10, badgeW - 8));

    //     // Ký hiệu tầng T1..TN ở mép trái khối Tower
    //     if (boxW === 3 * CELL_SIZE) {
    //       ctx.fillStyle = 'rgba(7, 110, 184, 0.08)';
    //       ctx.fillRect(boxX + CELL_SIZE, boxY, CELL_SIZE, boxH);
    //       ctx.strokeStyle = 'rgba(7, 110, 184, 0.45)';
    //       ctx.lineWidth = 1;
    //       ctx.strokeRect(boxX + CELL_SIZE, boxY + 1, CELL_SIZE, Math.max(0, boxH - 2));
    //     }
    //     ctx.font = '600 9px Inter, sans-serif';
    //     ctx.textBaseline = 'top';
    //     distinctRows.forEach((sr, levelIdx) => {
    //       ctx.fillStyle = 'rgba(7, 110, 184, 0.85)';
    //       ctx.fillText(`T${levelIdx + 1}`, boxX + 2, sr * CELL_SIZE + 2);
    //     });
    //   });
    //   ctx.restore();
    // }
  }, [visibleRange, selectedCells, activeTab, regionNodes, areaNodes, nodeMap, areaMap, cellToAreaMap, cellToPositionItemMap, positionItemByKeyMap, storageAreas, images, scale, editingId, initialEditingKeys, rows, columns, posDirections, posName, posQrCode, allLocations, mapView, readOnly, floorPlan, regions, modules, currentMapScopeId, pendingAnchors]);

  /**
   * Bắt đầu sự kiện kéo chuột (drag) để chọn nhiều ô
   */
  const handleMouseDown = (e: React.MouseEvent) => {
    if (readOnly || !containerRef.current) return;
    e.preventDefault();
    setHoveredCell(null); // Hide label during interaction
    const rect = containerRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / scale;
    const y = (e.clientY - rect.top) / scale;
    const startR = screenRow(Math.floor(y / CELL_SIZE));
    const startC = Math.floor(x / CELL_SIZE);
    if (startR < 0 || startR >= rows || startC < 0 || startC >= columns) return;
    const cellKey = `${startR},${startC}`;
    if (onPickCell) {
      onPickCell(cellKey);
      return;
    }

    const areaId = cellToAreaMap.get(cellKey);
    if (activeTab === 'area' && areaId && onAreaClick?.(areaId) === true) {
      return;
    }

    if (activeTab === 'area' && allowedAreaRegions) {
      const owner = cellToRegionMap.get(cellKey);
      if (owner ? !allowedAreaRegions.has(owner) : !allowUnassignedAreaCells || !editingId) return;
    }

    // Ở tab Vị trí: hỗ trợ click chọn 1 ô hoặc kéo chuột chọn nhiều ô để cập nhật hàng loạt hướng đi
    if (activeTab === 'position' && !floorPlan && !regionNodes.has(cellKey) && !areaNodes.has(cellKey)) {
      setSelectedCells(new Set());
      return;
    }

    selectionStateRef.current = {
      isSelecting: true,
      startX: x,
      startY: y,
      startClientX: e.clientX,
      startClientY: e.clientY
    };

    // Auto-switch editingId based on clicked cell if not already selecting
    const regionId = cellToRegionMap.get(cellKey);

    if (floorPlan && activeTab === 'area' && (!editingId || (areaId && areaId !== editingId))) {
      // Allow free cell/box selection on WCS floorPlan area tab
    } else if (activeTab === 'area' && areaId && areaId !== editingId) {
      const area = areaMap.get(areaId);
      if (area) {
        setEditingId(areaId);
        setSelectedCells(new Set(area.nodes));
        setInitialEditingKeys(new Set(area.nodes));
        (selectionStateRef.current as any).initialSelected = new Set(area.nodes);
      }
    } else if (activeTab === 'region' && onRequirePickAnchor) {
      selectionStateRef.current.isSelecting = false;
      if (regionId) {
        if (onRegionClick?.(regionId) !== true && regionId !== editingId) {
          const floor = regions.find(f => f.id === regionId);
          if (floor) {
            setEditingId(regionId);
            setSelectedCells(new Set(floor.nodes));
            setInitialEditingKeys(new Set(floor.nodes));
          }
        }
      } else {
        onRequirePickAnchor();
      }
      return;
    } else if (activeTab === 'region' && regionId) {
      if (onRegionClick?.(regionId) === true) {
        selectionStateRef.current.isSelecting = false;
        return;
      }
      if (regionId !== editingId) {
        const floor = regions.find(f => f.id === regionId);
        if (floor) {
          setEditingId(regionId);
          setSelectedCells(new Set(floor.nodes));
          setInitialEditingKeys(new Set(floor.nodes));
          (selectionStateRef.current as any).initialSelected = new Set(floor.nodes);
        }
      }
    }

    const isStartCellSelected = selectedCells.has(cellKey);
    (selectionStateRef.current as any).selectionMode = isStartCellSelected ? 'unselect' : 'select';
    (selectionStateRef.current as any).multiKey = e.shiftKey || e.ctrlKey || e.metaKey;
    if (!(selectionStateRef.current as any).initialSelected) {
      (selectionStateRef.current as any).initialSelected = new Set(selectedCells);
    }

    if (activeTab === 'area') {
      const currentArea = editingId ? areas.find(a => a.id === editingId) : null;
      (selectionStateRef.current as any).startFloorId = (currentArea && currentArea.regionId) ? currentArea.regionId : cellToRegionMap.get(cellKey);
    }
    if (selectionBoxRef.current) {
      selectionBoxRef.current.style.display = 'none';
      selectionBoxRef.current.style.left = `${x}px`;
      selectionBoxRef.current.style.top = `${y}px`;
      selectionBoxRef.current.style.width = '0px';
      selectionBoxRef.current.style.height = '0px';
    }
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  /**
   * Xử lý khi chuột di chuyển trong lúc đang giữ chuột (vẽ hình chữ nhật chọn vùng - selection box)
   */
  const handleMouseMove = (e: MouseEvent) => {
    const state = selectionStateRef.current;
    if (!state.isSelecting || !containerRef.current || !selectionBoxRef.current) return;

    // Only display visual box if dragged at least 5px
    const diffX = Math.abs(e.clientX - (state.startClientX ?? e.clientX));
    const diffY = Math.abs(e.clientY - (state.startClientY ?? e.clientY));
    if (diffX < 5 && diffY < 5) {
      selectionBoxRef.current.style.display = 'none';
      return;
    }

    selectionBoxRef.current.style.display = 'block';
    const rect = containerRef.current.getBoundingClientRect();
    const currentX = (e.clientX - rect.left) / scale;
    const currentY = (e.clientY - rect.top) / scale;
    const left = Math.min(state.startX, currentX);
    const top = Math.min(state.startY, currentY);
    const width = Math.abs(state.startX - currentX);
    const height = Math.abs(state.startY - currentY);
    selectionBoxRef.current.style.left = `${left}px`;
    selectionBoxRef.current.style.top = `${top}px`;
    selectionBoxRef.current.style.width = `${width}px`;
    selectionBoxRef.current.style.height = `${height}px`;
  };

  /**
   * Xử lý khi nhả chuột (kết thúc quá trình chọn vùng)
   * Tính toán xem những ô nào nằm trong vùng chọn và cập nhật State
   */
  const handleMouseUp = (e: MouseEvent) => {
    const state = selectionStateRef.current as any;
    const latest = latestRef.current;
    if (!state.isSelecting || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const endX = (e.clientX - rect.left) / scale;
    const endY = (e.clientY - rect.top) / scale;

    // Phát hiện nhấp chuột đơn giản (chuột di chuyển dưới 5px) để ngăn chặn việc vô tình chọn nhiều mục khi di chuyển chuột ở mức dưới pixel.
    const diffX = Math.abs(e.clientX - (state.startClientX ?? e.clientX));
    const diffY = Math.abs(e.clientY - (state.startClientY ?? e.clientY));
    const isClick = diffX < 5 && diffY < 5;

    const startR = isClick ? Math.floor(state.startY / CELL_SIZE) : Math.floor(Math.min(state.startY, endY) / CELL_SIZE);
    const endR = isClick ? Math.floor(state.startY / CELL_SIZE) : Math.floor(Math.max(state.startY, endY) / CELL_SIZE);
    const startC = isClick ? Math.floor(state.startX / CELL_SIZE) : Math.floor(Math.min(state.startX, endX) / CELL_SIZE);
    const endC = isClick ? Math.floor(state.startX / CELL_SIZE) : Math.floor(Math.max(state.startX, endX) / CELL_SIZE);

    const isFreeSelect = floorPlan && (latest.activeTab === 'position' || latest.activeTab === 'area');
    const newSelected =
      isFreeSelect && !state.multiKey
        ? new Set<string>()
        : new Set<string>(state.initialSelected);
    const finalStartR = Math.max(0, startR);
    const finalEndR = Math.min(latest.rows - 1, endR);
    const finalStartC = Math.max(0, startC);
    const finalEndC = Math.min(latest.columns - 1, endC);
    const takenCells = latest.getTakenCells(latest.activeTab, latest.editingId || undefined);
    let lockedAreaId: string | undefined | null = null;
    let lockedDirections: string | null = null;
    // khóa hướng đi nêu không giống đường đi (chỉ áp dụng cho chế độ WMS cũ, không khóa ở floorPlan WCS)
    if (latest.activeTab === 'position' && !floorPlan && state.initialSelected.size > 0) {
      const floorPrefix = `map_${latest.currentMapScopeId}:`;
      const firstKey = Array.from(state.initialSelected)[0] as string;
      lockedAreaId = latest.cellToAreaMap.get(firstKey);
      const firstNode = latest.nodeMap.get(firstKey);
      if (firstNode) lockedDirections = JSON.stringify(firstNode.directions);
    }
    for (let i = finalStartR; i <= finalEndR; i++) {
      for (let j = finalStartC; j <= finalEndC; j++) {
        const key = `${screenRow(i)},${j}`;
        if (latest.activeTab === 'area' && !floorPlan) {
          const owner = latest.cellToRegionMap.get(key);
          if (!(allowUnassignedAreaCells && !owner) && (!state.startFloorId || owner !== state.startFloorId)) continue;
        }
        if (latest.activeTab === 'position') {
          if (!floorPlan) {
            if (!latest.regionNodes.has(key)) continue;
            const cellAreaId = latest.cellToAreaMap.get(key);
            const cellNode = latest.nodeMap.get(key);
            const cellDirs = cellNode ? JSON.stringify(cellNode.directions) : null;

            if (state.selectionMode === 'select') { // ... Kiểm tra ràng buộc hướng đi, khu vực, trùng lặp ô ...
              if (lockedAreaId === null) lockedAreaId = cellAreaId;
              else if (cellAreaId !== lockedAreaId) continue;

              if (lockedDirections === null) lockedDirections = cellDirs;
              else if (cellDirs !== lockedDirections) continue;
            }
          }
        }
        if (state.selectionMode === 'select' && !isFreeSelect && latest.activeTab !== 'position' && takenCells.has(key)) continue;
        if (isFreeSelect && !state.multiKey) {
          newSelected.add(key);
        } else if (state.selectionMode === 'select') {
          newSelected.add(key); // Thêm vào danh sách chọn
        } else {
          newSelected.delete(key);// Bỏ khỏi danh sách chọn
        }
      }
    }
    latest.setSelectedCells(newSelected);
    if (latest.activeTab === 'area' && latest.editingId && state.startFloorId) {
      const area = latest.areas.find(a => a.id === latest.editingId);
      if (area && area.regionId !== state.startFloorId) latest.updateArea(latest.editingId, { regionId: state.startFloorId });
    }
    state.isSelecting = false;
    if (selectionBoxRef.current) selectionBoxRef.current.style.display = 'none';
    window.removeEventListener('mousemove', handleMouseMove);
    window.removeEventListener('mouseup', handleMouseUp);
  };

  /**
   * Xử lý di chuột tự do trên bản đồ (hiển thị tooltip toạ độ hoặc tên khu vực - Hover effect)
   */
  const handleContainerMouseMove = (e: React.MouseEvent) => {
    if (!containerRef.current || selectionStateRef.current.isSelecting) {
      if (hoveredCell) setHoveredCell(null);
      return;
    }
    const rect = containerRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / scale;
    const y = (e.clientY - rect.top) / scale;
    const r = screenRow(Math.floor(y / CELL_SIZE));
    const c = Math.floor(x / CELL_SIZE);

    if (r >= 0 && r < rows && c >= 0 && c < columns) {
      const key = `${r},${c}`;
      if (hoveredCell !== key) setHoveredCell(key);
    } else {
      if (hoveredCell) setHoveredCell(null);
    }
  };

  return (
    <div className="flex flex-col rounded-[10px] flex-1 select-none overflow-hidden relative h-full">
      {/* đặt ref chỗ này vì có overflow tạo thanh cuộn  */}
      <div ref={scrollContainerRef} className="overflow-auto flex-1 relative">
        <div
          className="relative ml-6 mt-6 pr-10 pb-10 origin-top-left"
          //  Hệ thống dùng vòng lặp sinh ra các nhãn cột dựa theo số cột giới hạn bởi columns
          //Vẽ Tên Cột (Chữ cái A, B, C...) ở trên đỉnh
          // style={{
          //   transform: `scale(${scale})`,
          //   width: columns * CELL_SIZE,
          //   height: rows * CELL_SIZE
          // }}
          style={{
            zoom: safeScale,
            width: safeColumns * CELL_SIZE,
            height: safeRows * CELL_SIZE
          }}
        >
          <div className="absolute -top-5 left-0 h-5">
            {Array.from({ length: Math.max(0, visibleRange.cEnd - visibleRange.cStart + 1) }).map((_, i) => {
              const c = visibleRange.cStart + i;
              return (
                <div key={`col-${c}`} className="text-[14px] text-[#545454] font-normal text-center absolute bottom-0" style={{ width: CELL_SIZE, left: c * CELL_SIZE }}>
                  {getColName(c)}
                </div>
              );
            })}
          </div>
          {/* Vẽ Tên Hàng (Số 1, 2, 3...) ở bên trái */}
          <div className="absolute -left-6 top-0" style={{ width: 24 }}>
            {Array.from({ length: Math.max(0, visibleRange.rEnd - visibleRange.rStart + 1) }).map((_, i) => {
              const r = visibleRange.rStart + i; // in ra số hàng bắt đầu từ 1
              return (
                <div key={`row-${r}`} className="text-[14px] text-[#545454] font-normal text-right absolute flex items-center justify-end pr-[5px] pt-[5px] pb-[5px]" style={{ height: CELL_SIZE, top: r * CELL_SIZE, width: 24 }}>
                  {screenRow(r) + 1}
                </div>
              );
            })}
          </div>
          {/* chiều rộng chiều cao * vào */}
          <div
            ref={containerRef}
            data-testid={floorPlan ? 'floor-map-grid' : undefined}
            onMouseDown={handleMouseDown}
            onMouseMove={handleContainerMouseMove}
            onMouseLeave={() => setHoveredCell(null)}
            className="relative bg-[white]"
            style={{ width: safeColumns * CELL_SIZE, height: safeRows * CELL_SIZE }}
          >
            <canvas
              ref={canvasRef}
              className="absolute top-0 left-0"
            />

            {/* {activeTab === 'position' && !selectionStateRef.current.isSelecting && Array.from(selectedCells).length === 1 && (
              <div
                className="absolute pointer-events-none bg-white border border-[#D6E4F0] px-2 py-1 rounded shadow-md z-40 text-[10px] font-bold text-[#076EB8]"
                style={{
                  left: (Array.from(selectedCells)[0].split(',').map(Number)[1] * CELL_SIZE) + CELL_SIZE / 2,
                  top: (Array.from(selectedCells)[0].split(',').map(Number)[0] * CELL_SIZE) + CELL_SIZE + 4,
                  transform: 'translateX(-50%)'
                }}
              >
                {`map_${currentMapScopeId}:${Array.from(selectedCells)[0]}`}
              </div>
            )} */}

            {/* Hiển thị tên khu vực lưu trữ */}
            {(activeTab === 'area' || readOnly) && !hoveredCell && !selectionStateRef.current.isSelecting && storageAreas.map(area => {
              const areaLabel = area.name;

              return (
                areaLabel && <div
                  key={`label-${area.id}`}
                  className="absolute pointer-events-none bg-white border border-[#D6E4F0] px-2 py-1 rounded shadow-md z-20 flex flex-col items-center justify-center min-w-[100px]"
                  style={{
                    left: (area.center.c + 0.5) * CELL_SIZE,
                    top: (screenRow(area.center.r) + 0.5) * CELL_SIZE,
                    transform: `translate(-50%, -50%) ${area.isVertical ? 'rotate(-90deg)' : ''}`,
                    boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
                    whiteSpace: 'nowrap'
                  }}
                >
                  <span className="text-[#076eb8] text-[12px] font-bold leading-tight">{areaLabel}</span>
                </div>
              );
            })}

            {/* Hover tooltip cho chế độ WCS floorPlan (cả khi chỉnh sửa và chỉ xem) */}
            {floorPlan && hoveredCell && !selectionStateRef.current.isSelecting && (() => {
              const nodeConfig = nodeMap.get(hoveredCell) as any;
              const [cellRow, cellCol] = hoveredCell.split(',').map(Number);
              const cellScreenTop = screenRow(cellRow) * CELL_SIZE;
              const cellCenterX = cellCol * CELL_SIZE + CELL_SIZE / 2;
              const showBelow = cellScreenTop < 60;
              return (
                <div
                  className="absolute pointer-events-none bg-[#0f172a]/95 text-white px-2.5 py-1.5 rounded-md shadow-lg z-40 text-[11px] leading-snug whitespace-nowrap"
                  style={{
                    left: cellCenterX,
                    top: showBelow ? cellScreenTop + CELL_SIZE + 6 : cellScreenTop - 6,
                    transform: showBelow ? 'translateX(-50%)' : 'translate(-50%, -100%)',
                  }}
                >
                  <div className="font-semibold text-[#7dd3fc]">
                    {getColName(cellCol)}{cellRow + 1}
                    {nodeConfig?.code ? ` · ${nodeConfig.code}` : ' · Ô trống'}
                  </div>
                  {nodeConfig?.pointType && (
                    <div className="text-gray-200">Loại: {nodeConfig.pointType}</div>
                  )}
                  {nodeConfig?.wcs?.station?.code && (
                    <div className="text-amber-300">Trạm: {nodeConfig.wcs.station.code} ({nodeConfig.wcs.station.station_type})</div>
                  )}
                  {nodeConfig?.wcs?.binding?.location_code && (
                    <div className="text-emerald-300">Vị trí: {nodeConfig.wcs.binding.location_code} [{nodeConfig.wcs.binding.location_type}]</div>
                  )}
                </div>
              );
            })()}

            {/* Hover hiển thị tên khu vực chứa hàng và chi tiết vị trí */}
            {!floorPlan && readOnly && hoveredArea?.code?.trim() && !selectionStateRef.current.isSelecting && (() => {

              const nodeConfig = hoveredCell ? nodeMap.get(hoveredCell) : null;
              const location = allLocations?.find(loc => {
                return !!nodeConfig && !loc.is_deleted && locationMatchesNode(loc, nodeConfig);
              });
              if (!location && hoveredArea.areaType !== 'storage') return null;

              const code = location?.code || nodeConfig?.name || 'N/A';
              const name = location?.name || location?.code || nodeConfig?.name || 'N/A';
              const qrCode = location?.qrcode || nodeConfig?.qrCode || 'N/A';
              const isOccupied = location ? location.is_occupied : false;

              const [cellRow, cellCol] = hoveredCell!.split(',').map(Number);
              const cellScreenTop = screenRow(cellRow) * CELL_SIZE;
              const cellCenterX = cellCol * CELL_SIZE + CELL_SIZE / 2;
              const containerRect = containerRef.current?.getBoundingClientRect();
              const scrollRect = scrollContainerRef.current?.getBoundingClientRect();
              const spaceAbove = (containerRect && scrollRect)
                ? (containerRect.top - scrollRect.top) + cellScreenTop * safeScale
                : cellScreenTop * safeScale;
              const spaceLeft = (containerRect && scrollRect)
                ? (containerRect.left - scrollRect.left) + cellCenterX * safeScale
                : cellCenterX * safeScale;
              const spaceRight = (containerRect && scrollRect)
                ? scrollRect.right - (containerRect.left + cellCenterX * safeScale)
                : Infinity;
              const showBelow = spaceAbove < 150 * safeScale;
              const halfTooltipWidth = 110 * safeScale;
              let tooltipLeft = cellCenterX;
              let translateX = '-50%';
              if (spaceLeft < halfTooltipWidth) {
                tooltipLeft = cellCol * CELL_SIZE;
                translateX = '0%';
              } else if (spaceRight < halfTooltipWidth) {
                tooltipLeft = (cellCol + 1) * CELL_SIZE;
                translateX = '-100%';
              }

              return (
                <div
                  className="absolute pointer-events-none bg-white text-[#484848] p-3 rounded-lg shadow-xl text-[11px] font-medium z-50 border border-[#D6E4F0] flex flex-col gap-1.5 min-w-[170px]"
                  style={{
                    left: tooltipLeft,
                    top: showBelow ? (cellScreenTop + CELL_SIZE + 6) : (cellScreenTop - 6),
                    transform: `translate(${translateX}, ${showBelow ? '0%' : '-100%'})`,
                    zIndex: 100
                  }}
                >
                  <div className="font-bold text-[#076eb8] border-b border-[#E8F2FA] pb-1 mb-1">{hoveredArea.code}</div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#888888]">Vị trí:</span>
                    <span className="text-[#545454] font-semibold">{name || code}</span>
                  </div>
                  {qrCode && qrCode !== 'N/A' && qrCode !== (name || code) && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#888888]">Mã QR:</span>
                      <span className="text-[#545454] font-semibold">{qrCode}</span>
                    </div>
                  )}
                  {mapView === 'ELEVATION' && (location?.side_code || nodeConfig?.side_code) && <div>
                    Bên chứa: {location?.side_code || nodeConfig?.side_code} · Mức khay: {location?.level_number ?? nodeConfig?.level_number}
                  </div>}
                  {readOnly && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#888888]">Trạng thái:</span>
                      <span className={isOccupied ? 'text-green-500 font-semibold' : location?.is_reserved ? 'text-amber-500 font-semibold' : 'text-[#076eb8] font-semibold'}>
                        {isOccupied ? 'Đang chứa hàng' : location?.is_reserved ? 'Đã đặt trước' : 'Ô trống'}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}


            {/* Hiển thị goods lên ô lifter/vị trí đặc biệt */}
            {readOnly && allLocations && allLocations.length > 0 && allLocations
              .filter(loc => loc.is_occupied && !loc.is_deleted)
              .map((loc) => {
                const node = Object.values(nodes).find((n) => {
                  const prefix = `map_${currentMapScopeId}:`;
                  return n.key.startsWith(prefix) && n.areaType === 'lifter' && locationMatchesNode(loc, n);
                });

                if (!node) return null;

                const coordPart = node.key.split(':')[1];
                const [row, col] = coordPart.split(',').map(Number);

                // zIndex:InBound (33) Lifter (30) < Goods (35) < Shuttle (45)
                const goodsZIndex = 35;

                return (
                  <div
                    key={`goods-lifter-overlay-${loc.id || loc.qrcode}`}
                    className="absolute pointer-events-none"
                    style={{
                      left: col * CELL_SIZE,
                      top: screenRow(row) * CELL_SIZE,
                      width: CELL_SIZE,
                      height: CELL_SIZE,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      zIndex: goodsZIndex,
                    }}
                  >
                    <img
                      src="/svgMap/goods.svg"
                      className="w-[20px] h-[20px] object-contain"
                      alt="goods on lifter"
                    />
                  </div>
                );
              })}

            {/* Selection Box Overlay (Still DOM for performance) */}
            <div
              ref={selectionBoxRef}
              className="absolute border-2 border-[#076EB8] bg-[rgba(7,110,184,0.15)] pointer-events-none z-10 rounded-[2px]"
              style={{ display: 'none' }}
            />
          </div>
        </div>
      </div>

      {/* Zoom Controls - bottom right */}
      <div className="absolute bottom-2 right-2 md:bottom-4 md:right-4 flex flex-col bg-white border border-gray-200 rounded-lg shadow-sm z-[300] overflow-hidden">
        <button
          onClick={() => setScale(Math.min(2, scale + 0.1))}
          className="w-7 h-7 md:w-8 md:h-8 flex items-center !text-[#076eb8] justify-center text-gray-600 hover:bg-gray-50 transition-colors text-sm md:text-lg font-bold"
        >
          +
        </button>
        <div className="border-t border-gray-200" />
        <button
          onClick={() => setScale(Math.max(0.3, scale - 0.1))}
          className="w-7 h-7 md:w-8 md:h-8 !text-[#076eb8] flex items-center justify-center text-gray-600 hover:bg-gray-50 transition-colors text-sm md:text-lg font-bold"
        >
          −
        </button>
      </div>
    </div>
  );
};

export default WarehouseMap;

export interface SceneModule { id: string; code: string; name: string }
export interface SceneNode {
  nodeId?: string; zoneId?: string; regionId: string; areaType?: string;
  x?: string | number; y?: string | number;
  name?: string; code?: string;
  directions?: Partial<Record<'up' | 'right' | 'down' | 'left', boolean>>;
}
export interface SceneZone { id: string; regionId: string; name: string; code: string; areaType: string; nodes: string[] }
export interface ScenePoint {
  id: string; nodeId: string; towerId: string; towerName: string;
  code: string; name: string; areaType: string; zoneId?: string; zoneName?: string; zoneCode?: string;
  column: number; row: number; x: number; y: number; z?: number;
  slotId?: string; directions: NonNullable<SceneNode['directions']>;
  occupancy?: { type?: string | null; occupied: boolean; reserved: boolean; trayCode?: string; sheets?: number };
}
export interface SceneFloorCell {
  id: string; nodeId: string; code: string; name: string; areaType: string;
  zoneName?: string; zoneCode?: string;
  column: number; row: number; x: number; z: number;
  locationId?: string; occupied: boolean; reserved: boolean; trayCode?: string;
}
export interface SceneEdge { from: string; to: string; towerId: string }
export interface SceneTransferTrack { towerId: string; xMin: number; xMax: number; y: number; z?: number }
export interface SceneLocation {
  id: string; node_id?: string | null; tower_id?: string | null; location_scope?: string | null;
  location_type?: string | null;
  side_code?: string | null; level_number?: number | null;
  code?: string; name?: string | null; is_occupied?: boolean; is_reserved?: boolean; is_deleted?: boolean;
  tray?: { tray_code: string; total_sheets: number; current_weight_kg: string | number } | null;
}
export interface SceneSlot {
  id: string; nodeId: string; towerId: string; towerName: string;
  code: string; name: string; side: string; level: number;
  x: number; y: number; z?: number; depth?: number; occupied: boolean; reserved: boolean;
  trayCode?: string; sheets?: number; weightKg?: number;
}
export interface SceneTower extends SceneModule {
  x: number; z?: number; width: number; depth?: number; height: number; sides: string[]; hasLifter: boolean;
  bankXs: number[]; shafts: { x: number; y: number; nodeId: string }[];
}
export interface TowerScene {
  towers: SceneTower[]; slots: SceneSlot[]; points: ScenePoint[]; edges: SceneEdge[];
  stations: ScenePoint[]; tracks: SceneTransferTrack[]; floorCells: SceneFloorCell[];
  towerRowRange?: { min: number; max: number };
  effectiveFloorRows?: number;
  rowZEdges?: number[];
  occupied: number;
}

/** Visual defaults in metres, not measured machine dimensions or floor coordinates. */
// Level-one surface matches CART_ROLLER_TOP_Y in the reused mechanical model.
export const PREVIEW = { base: 1.425, levelPitch: 0.8, columnPitch: 4, sidePitch: 8, width: 3.8, depth: 7.5, gap: 6 };

export function nodeTypeName(type: string): string {
  return ({ lifter: 'Lifter', inbound: 'Nhập hàng', outbound: 'Xuất hàng', handoff: 'Cổng nhập/xuất',
    parking: 'Điểm chờ', waiting: 'Điểm chờ', buffer: 'Vùng đệm', moving: 'Đường đi',
    charging: 'Sạc', storage: 'Lưu trữ' } as Record<string, string>)[type] || type || 'Node đường đi / chưa gán loại';
}

// Calibrate the elevation grid against actual slots. Display row is not assumed
// to equal business level; intermediate route nodes share the same projection.
function axisProjection(anchors: [number, number][], fallbackPitch: number, fallbackOrigin: number) {
  const unique = [...new Map(anchors.filter(pair => pair.every(Number.isFinite)).map(pair => [pair[0], pair])).values()].sort((a, b) => a[0] - b[0]);
  return (coordinate: number) => {
    if (!unique.length) return fallbackOrigin + (coordinate - 1) * fallbackPitch;
    if (unique.length === 1) return unique[0][1] + (coordinate - unique[0][0]) * fallbackPitch;
    let index = unique.findIndex(pair => pair[0] >= coordinate);
    index = index <= 0 ? (index === -1 ? unique.length - 1 : 1) : index;
    const [a, b] = [unique[index - 1], unique[index]];
    return a[1] + (coordinate - a[0]) / (b[0] - a[0]) * (b[1] - a[1]);
  };
}

export function buildTowerScene(
  modules: SceneModule[],
  nodes: SceneNode[],
  locations: SceneLocation[],
  zones: SceneZone[] = [],
  grid?: { rows?: number; columns?: number },
): TowerScene {
  const slots: SceneSlot[] = [];
  const towers: SceneTower[] = [];
  const nodesById = new Map(nodes.filter(n => n.nodeId).map(n => [n.nodeId!, n]));
  const nodesByCode = new Map<string, SceneNode>();
  for (const n of nodes) {
    if (!n.nodeId || !n.code) continue;
    const key = `${n.regionId || ''}::${n.code.trim().toUpperCase()}`;
    if (!nodesByCode.has(key)) nodesByCode.set(key, n);
  }
  const resolveNode = (location: SceneLocation): SceneNode | undefined => {
    if (location.node_id && nodesById.has(location.node_id)) {
      return nodesById.get(location.node_id);
    }
    const virtualNode = nodesById.get(`virt-node-${location.id}`);
    if (virtualNode) return virtualNode;
    if (location.code) {
      const codeKey = location.code.trim().toUpperCase();
      return (
        nodesByCode.get(`${location.tower_id || ''}::${codeKey}`) ||
        nodesByCode.get(`::${codeKey}`)
      );
    }
    return undefined;
  };
  const locationsByNode = new Map<string, SceneLocation>();
  for (const location of locations) {
    if (location.is_deleted) continue;
    const node = resolveNode(location);
    if (node?.nodeId && (!location.tower_id || location.tower_id === node.regionId)) {
      locationsByNode.set(node.nodeId, location);
    }
  }
  const occupancyFor = (location?: SceneLocation) => location && ({
    type: location.location_type,
    occupied: !!location.is_occupied,
    reserved: !!location.is_reserved,
    trayCode: location.tray?.tray_code,
    sheets: location.tray?.total_sheets,
  });
  const ids = new Set<string>();
  const minColumn = (id: string) => Math.min(...nodes.filter(n => n.regionId === id).map(n => Number(n.x)).filter(Number.isFinite), Infinity);
  const ordered = [...modules].sort((a, b) => minColumn(a.id) - minColumn(b.id));
  const validCoordinate = (value: unknown) => value !== '' && value != null && Number.isSafeInteger(Number(value)) && Number(value) > 0;
  const globalColumns = nodes.filter(node => validCoordinate(node.x)).map(node => Number(node.x));
  const hasExplicitGrid = Boolean(grid?.columns && Number.isSafeInteger(grid.columns) && grid.columns > 0);
  const columnCenter = hasExplicitGrid
    ? (1 + grid!.columns!) / 2
    : globalColumns.length ? (Math.min(...globalColumns) + Math.max(...globalColumns)) / 2 : 1;
  const projectX = (column: number) => (column - columnCenter) * PREVIEW.columnPitch;
  let emptyCursor = globalColumns.length ? projectX(Math.max(...globalColumns)) + PREVIEW.gap : 0;
  const hasExplicitRows = Boolean(grid?.rows && Number.isSafeInteger(grid.rows) && grid.rows > 0);

  // Compute each tower's exact 2D row span [minY, maxY] so its 3D floor footprint matches 2D 1-to-1,
  // while compressing row Z-pitch inside tower bands so towers keep realistic 3D proportions (~7.5m deep).
  const towerRowBounds = new Map<string, { min: number; max: number }>();
  for (const module of ordered) {
    const ys = nodes
      .filter(node => node.regionId === module.id && validCoordinate(node.y))
      .map(node => Number(node.y));
    if (ys.length) towerRowBounds.set(module.id, { min: Math.min(...ys), max: Math.max(...ys) });
  }
  const backBaseRow = towerRowBounds.size ? Math.max(...[...towerRowBounds.values()].map(b => b.min)) : 1;
  const effectiveFloorRows = hasExplicitRows ? grid!.rows! : undefined;

  // Build non-uniform row Z edges [front (+Z) -> back (-Z)] for rows 1..effectiveFloorRows.
  let rowZEdges: number[] | undefined;
  if (effectiveFloorRows) {
    const sortedBands = [...towerRowBounds.values()].sort((a, b) => a.min - b.min || a.max - b.max);
    const mergedBands: { min: number; max: number }[] = [];
    for (const band of sortedBands) {
      const last = mergedBands[mergedBands.length - 1];
      if (last && band.min <= last.max) last.max = Math.max(last.max, band.max);
      else mergedBands.push({ ...band });
    }
    const targetBandDepth = PREVIEW.depth + 0.5;
    const pitches: number[] = [];
    for (let r = 1; r <= effectiveFloorRows; r++) {
      const band = mergedBands.find(b => r >= b.min && r <= b.max);
      pitches.push(band ? targetBandDepth / (band.max - band.min + 1) : PREVIEW.columnPitch);
    }
    const totalDepth = pitches.reduce((sum, p) => sum + p, 0);
    rowZEdges = [totalDepth / 2];
    for (let i = 0; i < pitches.length; i++) {
      rowZEdges.push(rowZEdges[i] - pitches[i]);
    }
  }

  const rowCenter = effectiveFloorRows ? (1 + effectiveFloorRows) / 2 : 1;
  const projectRowZ = (row: number) => {
    if (rowZEdges && row >= 1 && row <= rowZEdges.length - 1) {
      return (rowZEdges[row - 1] + rowZEdges[row]) / 2;
    }
    return (rowCenter - row) * PREVIEW.columnPitch;
  };

  const projectTowerFootprint = (moduleId: string) => {
    const span = towerRowBounds.get(moduleId);
    if (!span) return { z: 0, depth: PREVIEW.depth };
    if (!rowZEdges) return { z: (backBaseRow - span.min) * PREVIEW.columnPitch, depth: PREVIEW.depth };
    const frontEdge = rowZEdges[Math.max(0, span.min - 1)];
    const backEdge = rowZEdges[Math.min(rowZEdges.length - 1, span.max)];
    return {
      z: (frontEdge + backEdge) / 2,
      depth: Math.max(2, Math.abs(frontEdge - backEdge) - 0.5),
    };
  };
  for (const module of ordered) {
    const members = locations.filter(location => {
      const node = resolveNode(location);
      return !location.is_deleted && node?.regionId === module.id && node.areaType === 'storage'
        && validCoordinate(node.x) && validCoordinate(node.y)
        && (!location.tower_id || location.tower_id === module.id)
        && !!location.side_code?.trim() && Number.isSafeInteger(location.level_number) && location.level_number! > 0;
    });
    const sides = [...new Set(members.map(l => l.side_code!.trim()))].sort((a, b) => {
      const sideColumn = (side: string) => Math.min(...members.filter(l => l.side_code!.trim() === side).map(l => Number(resolveNode(l)?.x)).filter(Number.isFinite), Infinity);
      return sideColumn(a) - sideColumn(b) || a.localeCompare(b);
    });
    const bankXs = [...new Set(members.map(location => projectX(Number(resolveNode(location)!.x))))].sort((a, b) => a - b);
    const moduleXs = nodes.filter(node => node.regionId === module.id && validCoordinate(node.x)).map(node => projectX(Number(node.x)));
    const centers = bankXs.length ? bankXs : moduleXs;
    const towerX = centers.length ? (Math.min(...centers) + Math.max(...centers)) / 2 : emptyCursor;
    const width = bankXs.length ? Math.max(...bankXs) - Math.min(...bankXs) + PREVIEW.width : PREVIEW.width;
    const maxLevel = Math.max(1, ...members.map(l => l.level_number!));
    const height = PREVIEW.base + (maxLevel - 1) * PREVIEW.levelPitch + 1.5;
    const { z: towerZ, depth: towerDepth } = projectTowerFootprint(module.id);
    const tower: SceneTower = { ...module, x: towerX, z: towerZ, width, depth: towerDepth, height, sides, bankXs, shafts: [],
      hasLifter: nodes.some(n => n.regionId === module.id && n.areaType === 'lifter') };
    towers.push(tower);
    for (const location of members) {
      if (ids.has(location.id)) continue;
      const node = resolveNode(location);
      if (!node?.nodeId) continue;
      ids.add(location.id);
      const side = location.side_code!.trim();
      slots.push({ id: location.id, nodeId: node.nodeId, towerId: module.id, towerName: module.name,
        code: location.code || location.id, name: location.name || location.code || '', side, level: location.level_number!,
        x: projectX(Number(node.x)),
        y: PREVIEW.base + (location.level_number! - 1) * PREVIEW.levelPitch,
        z: towerZ,
        depth: towerDepth,
        occupied: !!location.is_occupied, reserved: !!location.is_reserved,
        trayCode: location.tray?.tray_code, sheets: location.tray?.total_sheets,
        weightKg: location.tray ? Number(location.tray.current_weight_kg) : undefined,
      });
    }
    if (!centers.length) emptyCursor += width + PREVIEW.gap;
  }
  const points: ScenePoint[] = [];
  const pointIds = new Set<string>();
  for (const tower of towers) {
    const towerSlots = slots.filter(slot => slot.towerId === tower.id);
    const xProjection = projectX;
    const yProjection = axisProjection(towerSlots.map(slot => [Number(nodesById.get(slot.nodeId)?.y), slot.y]), PREVIEW.levelPitch, PREVIEW.base);
    for (const node of nodes.filter(node => node.regionId === tower.id)) {
      if (!node.nodeId || pointIds.has(node.nodeId) || node.x === '' || node.y === '' || node.x == null || node.y == null) continue;
      const column = Number(node.x), row = Number(node.y);
      if (!Number.isSafeInteger(column) || !Number.isSafeInteger(row) || column < 1 || row < 1) continue;
      pointIds.add(node.nodeId);
      const slot = towerSlots.find(slot => slot.nodeId === node.nodeId);
      const location = locationsByNode.get(node.nodeId);
      const zone = zones.find(zone => zone.regionId === tower.id && (node.zoneId ? zone.id === node.zoneId : zone.nodes.includes(`${row - 1},${column - 1}`)));
      points.push({ id: slot?.id || `node:${node.nodeId}`, nodeId: node.nodeId, towerId: tower.id, towerName: tower.name,
        code: location?.code || node.code || node.nodeId, name: location?.name || node.name || node.code || node.nodeId,
        areaType: zone?.areaType || node.areaType || (location?.location_type === 'HANDOFF' ? 'handoff' : ''),
        zoneId: zone?.id, zoneName: zone?.name, zoneCode: zone?.code,
        column, row, x: slot?.x ?? xProjection(column), y: slot?.y ?? yProjection(row), z: tower.z ?? 0,
        slotId: slot?.id, directions: node.directions || {}, occupancy: slot ? undefined : occupancyFor(location),
      });
    }
    const liftPoints = points.filter(point => point.towerId === tower.id && point.areaType === 'lifter').sort((a, b) => a.y - b.y);
    tower.shafts = [...new Map(liftPoints.map(point => [point.x, liftPoints.find(candidate => candidate.x === point.x)!])).values()].map(point => ({ x: point.x, y: point.y, nodeId: point.nodeId }));
    tower.hasLifter = tower.shafts.length > 0;
    tower.height = Math.max(tower.height, ...liftPoints.map(point => point.y + 1.5));
  }
  // Project standalone FLOOR nodes (regionId === '') onto their exact 2D (column, row) cell on the 3D floor.
  const towerRows = nodes
    .filter(n => Boolean(n.regionId) && validCoordinate(n.y))
    .map(n => Number(n.y));
  const minTowerRow = towerRows.length ? Math.min(...towerRows) : null;
  const maxTowerRow = towerRows.length ? Math.max(...towerRows) : null;
  const projectFloorZ = (row: number) => {
    if (hasExplicitRows) return projectRowZ(row);
    const pitchZ = PREVIEW.columnPitch;
    if (minTowerRow !== null && maxTowerRow !== null) {
      if (row < minTowerRow) return PREVIEW.depth / 2 + (minTowerRow - row - 0.5) * pitchZ;
      if (row > maxTowerRow) return -(PREVIEW.depth / 2 + (row - maxTowerRow - 0.5) * pitchZ);
      return 0;
    }
    return (rowCenter - row) * pitchZ;
  };

  const floorLocationsByNode = new Map<string, SceneLocation>();
  for (const l of locations) {
    if (l.is_deleted || l.location_scope !== 'FLOOR') continue;
    const node = resolveNode(l);
    if (node?.nodeId) floorLocationsByNode.set(node.nodeId, l);
  }
  const floorCells: SceneFloorCell[] = [];
  for (const node of nodes.filter(n => !n.regionId)) {
    if (!node.nodeId || pointIds.has(node.nodeId) || node.x === '' || node.y === '' || node.x == null || node.y == null) continue;
    const column = Number(node.x), row = Number(node.y);
    if (!Number.isSafeInteger(column) || !Number.isSafeInteger(row) || column < 1 || row < 1) continue;
    pointIds.add(node.nodeId);
    const zone = zones.find(z => !z.regionId && (node.zoneId ? z.id === node.zoneId : z.nodes.includes(`${row - 1},${column - 1}`)));
    const areaType = zone?.areaType || node.areaType || '';
    const x = projectX(column);
    const z = projectFloorZ(row);
    const floorLoc = floorLocationsByNode.get(node.nodeId);
    const pointId = floorLoc?.id || `node:${node.nodeId}`;
    points.push({
      id: pointId,
      nodeId: node.nodeId,
      towerId: '__FLOOR__',
      towerName: 'Mặt sàn',
      code: node.code || node.nodeId,
      name: node.name || node.code || node.nodeId,
      areaType,
      zoneId: zone?.id,
      zoneName: zone?.name,
      zoneCode: zone?.code,
      column,
      row,
      x,
      y: 0,
      z,
      directions: node.directions || {},
      occupancy: occupancyFor(floorLoc),
    });
    floorCells.push({
      id: pointId,
      nodeId: node.nodeId,
      code: node.code || node.nodeId,
      name: node.name || node.code || node.nodeId,
      areaType,
      zoneName: zone?.name,
      zoneCode: zone?.code,
      column,
      row,
      x,
      z,
      locationId: floorLoc?.id,
      occupied: Boolean(floorLoc?.is_occupied),
      reserved: Boolean(floorLoc?.is_reserved),
      trayCode: floorLoc?.tray?.tray_code,
    });
  }

  // Build routing edges within each tower, within the floor, and between floor <-> tower (never directly tower <-> tower)
  const byCoordinate = new Map(points.map(point => [`${point.column}:${point.row}`, point]));
  const edges: SceneEdge[] = [];
  for (const point of points) {
    for (const [direction, dx, dy] of [['up', 0, 1], ['right', 1, 0], ['down', 0, -1], ['left', -1, 0]] as const) {
      if (point.directions[direction] !== true) continue;
      const target = byCoordinate.get(`${point.column + dx}:${point.row + dy}`);
      const canConnect = target && (point.towerId === target.towerId || point.towerId === '__FLOOR__' || target.towerId === '__FLOOR__');
      if (canConnect) edges.push({ from: point.nodeId, to: target.nodeId, towerId: point.towerId });
    }
  }
  const stations = points.filter(point => !point.slotId &&
    (point.occupancy?.type === 'HANDOFF' || ['inbound', 'outbound', 'handoff'].includes(point.areaType)));
  const byNode = new Map(points.map(point => [point.nodeId, point]));
  const horizontal = new Map<string, Set<string>>();
  for (const edge of edges) {
    const a = byNode.get(edge.from)!, b = byNode.get(edge.to)!;
    if (a.slotId || b.slotId || Math.abs(a.y - b.y) > 0.001) continue;
    if (!horizontal.has(a.nodeId)) horizontal.set(a.nodeId, new Set());
    if (!horizontal.has(b.nodeId)) horizontal.set(b.nodeId, new Set());
    horizontal.get(a.nodeId)!.add(b.nodeId);
    horizontal.get(b.nodeId)!.add(a.nodeId);
  }
  const visited = new Set<string>();
  const tracks: SceneTransferTrack[] = [];
  for (const station of stations) {
    if (visited.has(station.nodeId)) continue;
    const pending = [station.nodeId], component: ScenePoint[] = [];
    while (pending.length) {
      const id = pending.pop()!;
      if (visited.has(id)) continue;
      visited.add(id); component.push(byNode.get(id)!);
      for (const neighbor of horizontal.get(id) || []) pending.push(neighbor);
    }
    if (component.length > 1) tracks.push({
      towerId: station.towerId,
      xMin: Math.min(...component.map(point => point.x)),
      xMax: Math.max(...component.map(point => point.x)),
      y: station.y,
      z: station.z ?? 0,
    });
  }
  return {
    towers, slots, points, edges, stations, tracks, floorCells,
    ...(minTowerRow !== null && maxTowerRow !== null ? { towerRowRange: { min: minTowerRow, max: maxTowerRow } } : {}),
    ...(effectiveFloorRows !== undefined ? { effectiveFloorRows } : {}),
    ...(rowZEdges ? { rowZEdges } : {}),
    occupied: slots.filter(s => s.occupied).length,
  };
}

import type {
  WcsBindingType,
  WcsEdge,
  WcsLayoutAccessPointInput,
  WcsLayoutBindingInput,
  WcsLayoutEdgeInput,
  WcsLayoutNodeInput,
  WcsLayoutStationInput,
  WcsLocationBinding,
  WcsLocationType,
  WcsMapSnapshot,
  WcsNode,
  WcsSaveSubMapLayoutInput,
  WcsStation,
  WcsSubMap,
} from '@/types/wcs';
import {
  getSelectedTileName,
  type DirectionFlags,
  type PositionConfig,
} from './warehouse-types';

export interface WcsCellStationMeta {
  code: string;
  area_id?: string;
  station_type: string;
  carry_mode: string;
  capacity: number;
}

export interface WcsCellBindingMeta {
  location_code: string;
  area_id?: string;
  location_type: WcsLocationType;
  binding_type: WcsBindingType;
  physical_slot_ref: string;
  station_code?: string;
  lane_code?: string | null;
  depth_index: number;
  max_weight_kg?: number | null;
  device_address?: Record<string, any> | null;
  primary_access_point?: WcsLayoutAccessPointInput | null;
  extra_access_points?: WcsLayoutAccessPointInput[];
}

export interface WcsCellMeta {
  point_type: string;
  heading_deg: number;
  is_enabled: boolean;
  required_capabilities?: string[];
  attributes?: Record<string, any> | null;
  physical_coord?: { x: number; y: number; z: number } | null;
  origin_cell?: { r: number; c: number } | null;
  station?: WcsCellStationMeta | null;
  binding?: WcsCellBindingMeta | null;
}

export interface WcsPositionConfig extends PositionConfig {
  wcs?: WcsCellMeta;
}

export interface WcsFloorZone {
  id: string;
  name: string;
  code: string;
  areaId?: string;
  pointType: string;
  areaType: string;
  locationType?: WcsLocationType;
  bindingType?: WcsBindingType;
  stationType?: string;
  nodes: string[]; // "r,c" keys
  isNew?: boolean;
}

export interface ZoneTypePreset {
  key: string;
  label: string;
  pointType: string;
  areaType: string;
  icon: string;
  locationType?: WcsLocationType;
  bindingType?: WcsBindingType;
  stationType?: string;
}

export const ZONE_TYPE_PRESETS: ZoneTypePreset[] = [
  { key: 'STORAGE', label: 'Khu lưu trữ (STORAGE)', pointType: 'STORAGE', areaType: 'storage', icon: 'storage.svg', locationType: 'STORAGE', bindingType: 'GRAPH_NODE' },
  { key: 'FLOOR_STORAGE', label: 'Ô chứa mặt sàn (FLOOR)', pointType: 'STORAGE', areaType: 'storage', icon: 'storage.svg', locationType: 'FLOOR', bindingType: 'GRAPH_NODE' },
  { key: 'MOVING', label: 'Đường di chuyển (ROUTE)', pointType: 'ROUTE', areaType: 'moving', icon: 'moving.svg' },
  { key: 'LIFTER', label: 'Thang nâng / Lifter (TRANSFER)', pointType: 'TRANSFER', areaType: 'lifter', icon: 'lifter-new.svg', stationType: 'ELEVATOR_PORT' },
  { key: 'INBOUND', label: 'Cổng nhập / Giao nhận (HANDOFF)', pointType: 'HANDOFF', areaType: 'inbound', icon: 'nx.svg', locationType: 'HANDOFF', bindingType: 'STATION', stationType: 'HANDOFF' },
  { key: 'OUTBOUND', label: 'Cổng xuất (HANDOFF)', pointType: 'HANDOFF', areaType: 'outbound', icon: 'export.svg', locationType: 'HANDOFF', bindingType: 'STATION', stationType: 'HANDOFF' },
  { key: 'WAITING', label: 'Khu chờ (WAIT)', pointType: 'WAIT', areaType: 'waiting', icon: 'wait.svg', locationType: 'BUFFER', bindingType: 'STATION', stationType: 'BUFFER' },
  { key: 'BUFFER', label: 'Khu đệm (BUFFER)', pointType: 'WAIT', areaType: 'buffer', icon: 'buffer.svg', locationType: 'BUFFER', bindingType: 'STATION', stationType: 'BUFFER' },
  { key: 'CHARGING', label: 'Khu sạc (CHARGE)', pointType: 'CHARGE', areaType: 'charging', icon: 'charge.svg', stationType: 'CHARGE' },
];

export const POINT_TYPE_OPTIONS = [
  { value: 'STORAGE', label: 'STORAGE (Ô chứa hàng)' },
  { value: 'ROUTE', label: 'ROUTE (Đường di chuyển)' },
  { value: 'TURN', label: 'TURN (Điểm rẽ / quay đầu)' },
  { value: 'TRANSFER', label: 'TRANSFER (Thang nâng / Lifter)' },
  { value: 'WAIT', label: 'WAIT (Ô chờ / Buffer)' },
  { value: 'HANDOFF', label: 'HANDOFF (Cổng giao nhận)' },
  { value: 'CHARGE', label: 'CHARGE (Trạm sạc)' },
  { value: 'PARK', label: 'PARK (Điểm đỗ robot)' },
];

export const STATION_TYPE_OPTIONS = [
  { value: 'ELEVATOR_PORT', label: 'ELEVATOR_PORT (Cổng thang nâng)' },
  { value: 'CONVEYOR_PORT', label: 'CONVEYOR_PORT (Cổng băng tải)' },
  { value: 'BUFFER', label: 'BUFFER (Trạm đệm)' },
  { value: 'HANDOFF', label: 'HANDOFF (Cổng giao nhận)' },
  { value: 'CHARGE', label: 'CHARGE (Trạm sạc)' },
  { value: 'WORKSTATION', label: 'WORKSTATION (Trạm thao tác)' },
];

export const LOCATION_TYPE_OPTIONS = [
  { value: 'STORAGE', label: 'STORAGE (Lưu trữ)' },
  { value: 'BUFFER', label: 'BUFFER (Đệm)' },
  { value: 'HANDOFF', label: 'HANDOFF (Giao nhận)' },
  { value: 'FLOOR', label: 'FLOOR (Mặt sàn)' },
];

export const BINDING_TYPE_OPTIONS = [
  { value: 'LANE_SLOT', label: 'LANE_SLOT (Ô trong làn / tháp)' },
  { value: 'GRAPH_NODE', label: 'GRAPH_NODE (Gắn trực tiếp Node)' },
  { value: 'STATION', label: 'STATION (Gắn Trạm)' },
  { value: 'DIRECT_ADDRESS', label: 'DIRECT_ADDRESS (Địa chỉ trực tiếp)' },
];

export const TRAFFIC_ZONE_TYPE_OPTIONS = [
  { value: 'CAPACITY_LIMIT', label: 'CAPACITY_LIMIT (Giới hạn số xe)' },
  { value: 'SAFETY_INTERLOCK', label: 'SAFETY_INTERLOCK (Khóa an toàn / Cửa)' },
  { value: 'EXCLUSIVE', label: 'EXCLUSIVE (Vùng độc quyền 1 xe)' },
  { value: 'NO_ENTRY', label: 'NO_ENTRY (Vùng cấm vào)' },
];

export function pointTypeToAreaType(pointType?: string): string {
  switch ((pointType || '').toUpperCase()) {
    case 'STORAGE':
      return 'storage';
    case 'ROUTE':
      return 'moving';
    case 'WAIT':
      return 'buffer';
    case 'HANDOFF':
      return 'inbound';
    case 'TRANSFER':
      return 'lifter';
    case 'CHARGE':
      return 'charging';
    default:
      return 'moving';
  }
}

export function getSubMapGridSpec(subMap?: WcsSubMap | null): {
  rows: number;
  cols: number;
  cellMM: number;
} {
  if (!subMap) return { rows: 5, cols: 9, cellMM: 1200 };
  const attrs = subMap.attributes || {};
  const cellMM = Number(attrs.cell_mm) > 0 ? Number(attrs.cell_mm) : 1200;
  const cols =
    Number(attrs.cols) > 0
      ? Number(attrs.cols)
      : subMap.width_mm > 0
        ? Math.max(1, Math.round(subMap.width_mm / cellMM))
        : 9;
  const rows =
    Number(attrs.rows) > 0
      ? Number(attrs.rows)
      : subMap.height_mm > 0
        ? Math.max(1, Math.round(subMap.height_mm / cellMM))
        : 5;
  return { rows, cols, cellMM };
}

export function buildSubMapCanvasNodes(
  snapshot: WcsMapSnapshot,
  subMap: WcsSubMap,
): {
  nodes: Record<string, WcsPositionConfig>;
  rows: number;
  cols: number;
  cellMM: number;
} {
  const { rows, cols, cellMM } = getSubMapGridSpec(subMap);
  const originX = subMap.origin_x_mm || 0;
  const originY = subMap.origin_y_mm || 0;

  const subMapNodes = snapshot.nodes.filter((n) => n.sub_map_id === subMap.id);
  const subMapEdges = snapshot.edges.filter((e) => e.sub_map_id === subMap.id);
  const subMapStations = snapshot.stations.filter((s) => s.sub_map_id === subMap.id);

  const nodeCoordById = new Map<string, { r: number; c: number; node: WcsNode }>();
  const occupiedCoords = new Set<string>();
  let maxR = rows - 1;
  let maxC = cols - 1;

  const findFreeCanvasCell = (baseR: number, baseC: number): { r: number; c: number } => {
    const startKey = `${baseR},${baseC}`;
    if (!occupiedCoords.has(startKey)) {
      return { r: baseR, c: baseC };
    }
    for (let radius = 1; radius <= 64; radius++) {
      for (let dr = -radius; dr <= radius; dr++) {
        for (let dc = -radius; dc <= radius; dc++) {
          if (Math.abs(dr) !== radius && Math.abs(dc) !== radius) continue;
          const nr = baseR + dr;
          const nc = baseC + dc;
          if (nr < 0 || nc < 0) continue;
          const key = `${nr},${nc}`;
          if (!occupiedCoords.has(key)) {
            return { r: nr, c: nc };
          }
        }
      }
    }
    return { r: baseR, c: baseC };
  };

  for (const n of subMapNodes) {
    const rawC = Math.max(0, Math.round((n.x - originX) / cellMM));
    const rawR = Math.max(0, Math.round((n.y - originY) / cellMM));
    const { r, c } = findFreeCanvasCell(rawR, rawC);
    occupiedCoords.add(`${r},${c}`);
    if (r > maxR) maxR = r;
    if (c > maxC) maxC = c;
    nodeCoordById.set(n.id, { r, c, node: n });
  }

  const directionsByNodeId = new Map<string, DirectionFlags>();
  for (const n of subMapNodes) {
    directionsByNodeId.set(n.id, { up: false, right: false, down: false, left: false });
  }
  for (const e of subMapEdges) {
    const from = nodeCoordById.get(e.from_node_id);
    const to = nodeCoordById.get(e.to_node_id);
    if (!from || !to) continue;
    const dirs = directionsByNodeId.get(e.from_node_id)!;
    const dr = to.r - from.r;
    const dc = to.c - from.c;
    if (dr === -1 && dc === 0) dirs.up = true;
    else if (dr === 1 && dc === 0) dirs.down = true;
    else if (dr === 0 && dc === 1) dirs.right = true;
    else if (dr === 0 && dc === -1) dirs.left = true;
  }

  const stationByNodeId = new Map<string, WcsStation>();
  const stationById = new Map<string, WcsStation>();
  for (const st of subMapStations) {
    stationById.set(st.id, st);
    if (st.node_id) stationByNodeId.set(st.node_id, st);
  }

  const bindingById = new Map<string, WcsLocationBinding>();
  for (const b of snapshot.bindings) bindingById.set(b.id, b);

  const apsByBindingId = new Map<string, typeof snapshot.access_points>();
  for (const ap of snapshot.access_points) {
    if (ap.sub_map_id !== subMap.id) continue;
    const list = apsByBindingId.get(ap.binding_id) || [];
    list.push(ap);
    apsByBindingId.set(ap.binding_id, list);
  }

  const bindingByNodeId = new Map<
    string,
    {
      binding: WcsLocationBinding;
      stationCode?: string;
      primaryAccessPoint?: WcsLayoutAccessPointInput;
      extraAccessPoints?: WcsCellBindingMeta['extra_access_points'];
    }
  >();
  for (const [bindingId, aps] of apsByBindingId.entries()) {
    const binding = bindingById.get(bindingId);
    if (!binding || aps.length === 0) continue;
    const sorted = [...aps].sort((a, b) => (a.priority || 1) - (b.priority || 1));
    const primary = sorted[0];
    const primaryStCode = primary.station_id ? stationById.get(primary.station_id)?.code : undefined;
    const primaryNodeId =
      primary.access_node_id ||
      (primary.station_id ? stationById.get(primary.station_id)?.node_id : undefined);
    if (!primaryNodeId) continue;

    const toAccessPointInput = (ap: (typeof sorted)[number]): WcsLayoutAccessPointInput => ({
      access_node_code: ap.access_node_id
        ? nodeCoordById.get(ap.access_node_id)?.node.code
        : undefined,
      station_code: ap.station_id ? stationById.get(ap.station_id)?.code : undefined,
      operation: ap.operation,
      approach_dir: ap.approach_dir,
      ...(ap.device_class != null ? { device_class: ap.device_class } : {}),
      ...(ap.required_capabilities?.length
        ? { required_capabilities: [...ap.required_capabilities] }
        : {}),
      priority: ap.priority,
      is_enabled: ap.is_enabled,
    });

    const primaryAccessPoint = toAccessPointInput(primary);
    const extraAccessPoints =
      sorted.length > 1 ? sorted.slice(1).map(toAccessPointInput) : undefined;

    bindingByNodeId.set(primaryNodeId, {
      binding,
      stationCode: primaryStCode,
      primaryAccessPoint,
      extraAccessPoints,
    });
  }

  const result: Record<string, WcsPositionConfig> = {};
  const prefix = `map_${subMap.id}:`;

  for (const n of subMapNodes) {
    const pos = nodeCoordById.get(n.id)!;
    const coord = `${pos.r},${pos.c}`;
    const fullKey = `${prefix}${coord}`;
    const dirs = directionsByNodeId.get(n.id) || { up: false, right: false, down: false, left: false };
    const attrs = n.attributes || {};
    const areaType =
      (typeof attrs.area_type === 'string' && attrs.area_type) ||
      pointTypeToAreaType(n.point_type);
    const st = stationByNodeId.get(n.id);
    const bInfo = bindingByNodeId.get(n.id);

    result[fullKey] = {
      key: fullKey,
      regionId: bInfo?.binding.area_id || st?.area_id || subMap.area_id || '',
      nodeType: 'FLOOR',
      pointType: n.point_type,
      name: bInfo?.binding.location_code || n.code,
      code: n.code,
      qrCode: bInfo?.binding.physical_slot_ref || '',
      value: st?.code || '',
      areaType,
      directions: dirs,
      imgName: getSelectedTileName(dirs, areaType),
      isNew: false,
      cellKeys: [coord],
      nodeId: n.id,
      x: n.x,
      y: n.y,
      z: n.z,
      wcs: {
        point_type: n.point_type,
        heading_deg: n.heading_deg,
        is_enabled: n.is_enabled,
        ...(n.required_capabilities?.length
          ? { required_capabilities: [...n.required_capabilities] }
          : {}),
        ...(n.attributes ? { attributes: { ...n.attributes } } : {}),
        physical_coord: { x: n.x, y: n.y, z: n.z },
        origin_cell: { r: pos.r, c: pos.c },
        station: st
          ? {
              code: st.code,
              area_id: st.area_id,
              station_type: st.station_type,
              carry_mode: st.carry_mode,
              capacity: st.capacity,
            }
          : null,
        binding: bInfo
          ? {
              location_code: bInfo.binding.location_code,
              area_id: bInfo.binding.area_id,
              location_type: bInfo.binding.location_type,
              binding_type: bInfo.binding.binding_type,
              physical_slot_ref: bInfo.binding.physical_slot_ref,
              station_code: bInfo.stationCode,
              lane_code: bInfo.binding.lane_code,
              depth_index: bInfo.binding.depth_index,
              max_weight_kg: bInfo.binding.max_weight_kg,
              device_address: bInfo.binding.device_address,
              ...(bInfo.primaryAccessPoint
                ? { primary_access_point: bInfo.primaryAccessPoint }
                : {}),
              ...(bInfo.extraAccessPoints?.length
                ? { extra_access_points: bInfo.extraAccessPoints }
                : {}),
            }
          : null,
      },
    };
  }

  return {
    nodes: result,
    rows: Math.max(rows, maxR + 1),
    cols: Math.max(cols, maxC + 1),
    cellMM,
  };
}

export function serializeSubMapLayout(
  subMap: WcsSubMap,
  allCanvasNodes: Record<string, WcsPositionConfig>,
  existingSubMapEdges: WcsEdge[],
  existingSubMapNodes: WcsNode[],
): WcsSaveSubMapLayoutInput {
  const { cellMM } = getSubMapGridSpec(subMap);
  const originX = subMap.origin_x_mm || 0;
  const originY = subMap.origin_y_mm || 0;
  const zMM = (Math.max(1, subMap.floor_no) - 1) * 1000;
  const prefix = `map_${subMap.id}:`;

  const coordToCode = new Map<string, string>();
  const nodes: WcsLayoutNodeInput[] = [];
  const stations: WcsLayoutStationInput[] = [];
  const bindings: WcsLayoutBindingInput[] = [];
  const entries: Array<{ r: number; c: number; code: string; cfg: WcsPositionConfig }> = [];

  for (const [fullKey, cfg] of Object.entries(allCanvasNodes)) {
    if (!fullKey.startsWith(prefix)) continue;
    const coord = fullKey.slice(prefix.length);
    const [r, c] = coord.split(',').map(Number);
    if (!Number.isInteger(r) || !Number.isInteger(c)) continue;
    const code = (cfg.code || cfg.name || `${subMap.code}-R${r + 1}C${c + 1}`).trim();
    const pointType = cfg.wcs?.point_type || cfg.pointType || 'ROUTE';

    coordToCode.set(coord, code);
    entries.push({ r, c, code, cfg });

    const nodeAttrs: Record<string, any> = {
      ...(cfg.wcs?.attributes || {}),
    };
    if (cfg.areaType) nodeAttrs.area_type = cfg.areaType;

    const originCell = cfg.wcs?.origin_cell;
    const movedOnCanvas =
      originCell != null && (originCell.r !== r || originCell.c !== c);
    const phys =
      cfg.wcs?.physical_coord ??
      (typeof cfg.x === 'number' && typeof cfg.y === 'number'
        ? { x: cfg.x, y: cfg.y, z: typeof cfg.z === 'number' ? cfg.z : zMM }
        : null);

    let outX = originX + c * cellMM;
    let outY = originY + r * cellMM;
    let outZ = zMM;

    if (phys != null) {
      if (!movedOnCanvas) {
        outX = phys.x;
        outY = phys.y;
        outZ = phys.z;
      } else if (subMap.coordinate_system === 'CONTINUOUS_MM' && originCell != null) {
        outX = phys.x + (c - originCell.c) * cellMM;
        outY = phys.y + (r - originCell.r) * cellMM;
        outZ = phys.z;
      } else {
        outZ = phys.z;
      }
    }

    nodes.push({
      code,
      x: outX,
      y: outY,
      z: outZ,
      heading_deg: cfg.wcs?.heading_deg ?? 0,
      point_type: pointType,
      ...(cfg.wcs?.required_capabilities?.length
        ? { required_capabilities: cfg.wcs.required_capabilities }
        : {}),
      ...(Object.keys(nodeAttrs).length > 0 ? { attributes: nodeAttrs } : {}),
      is_enabled: cfg.wcs?.is_enabled ?? true,
    });

    if (cfg.wcs?.station?.code?.trim() && cfg.wcs?.station?.station_type?.trim()) {
      stations.push({
        code: cfg.wcs.station.code.trim(),
        ...(cfg.wcs.station.area_id ? { area_id: cfg.wcs.station.area_id } : {}),
        node_code: code,
        station_type: cfg.wcs.station.station_type.trim(),
        carry_mode: cfg.wcs.station.carry_mode || 'CARRY_LOAD',
        capacity: cfg.wcs.station.capacity > 0 ? cfg.wcs.station.capacity : 1,
      });
    }
  }

  const stationCodeSet = new Set(stations.map((s) => s.code));

  const existingNodeById = new Map<string, WcsNode>();
  for (const n of existingSubMapNodes) existingNodeById.set(n.id, n);

  const existingEdgeByPair = new Map<string, WcsEdge>();
  for (const e of existingSubMapEdges) {
    const fromN = existingNodeById.get(e.from_node_id);
    const toN = existingNodeById.get(e.to_node_id);
    if (fromN && toN) {
      existingEdgeByPair.set(`${fromN.code}->${toN.code}`, e);
    }
  }

  const edgeKeys = new Set<string>();
  const edges: WcsLayoutEdgeInput[] = [];

  const pushEdge = (fromCode: string, toCode: string, distanceMM: number) => {
    const key = `${fromCode}->${toCode}`;
    if (edgeKeys.has(key) || fromCode === toCode) return;
    edgeKeys.add(key);
    const prev = existingEdgeByPair.get(key);
    edges.push({
      from_node_code: fromCode,
      to_node_code: toCode,
      edge_type: prev?.edge_type || 'LINE',
      distance_mm: prev?.distance_mm && prev.distance_mm > 0 ? prev.distance_mm : distanceMM,
      cost_weight: prev?.cost_weight && prev.cost_weight > 0 ? prev.cost_weight : 100,
      ...(prev?.max_velocity_mms != null ? { max_velocity_mms: prev.max_velocity_mms } : {}),
      ...(prev?.limit_weight_kg != null ? { limit_weight_kg: prev.limit_weight_kg } : {}),
      ...(prev?.required_capabilities?.length
        ? { required_capabilities: prev.required_capabilities }
        : {}),
      ...(prev?.control_points != null ? { control_points: prev.control_points } : {}),
      ...(prev?.attributes ? { attributes: prev.attributes } : {}),
      ...(prev ? { is_enabled: prev.is_enabled } : {}),
    });
  };

  for (const { r, c, code, cfg } of entries) {
    const d = cfg.directions;
    if (d?.up) {
      const target = coordToCode.get(`${r - 1},${c}`);
      if (target) pushEdge(code, target, cellMM);
    }
    if (d?.right) {
      const target = coordToCode.get(`${r},${c + 1}`);
      if (target) pushEdge(code, target, cellMM);
    }
    if (d?.down) {
      const target = coordToCode.get(`${r + 1},${c}`);
      if (target) pushEdge(code, target, cellMM);
    }
    if (d?.left) {
      const target = coordToCode.get(`${r},${c - 1}`);
      if (target) pushEdge(code, target, cellMM);
    }
  }

  const currentCodeSet = new Set(nodes.map((n) => n.code));

  for (const e of existingSubMapEdges) {
    const fromN = existingNodeById.get(e.from_node_id);
    const toN = existingNodeById.get(e.to_node_id);
    if (!fromN || !toN) continue;
    if (!currentCodeSet.has(fromN.code) || !currentCodeSet.has(toN.code)) continue;
    const fromC = Math.round((fromN.x - originX) / cellMM);
    const fromR = Math.round((fromN.y - originY) / cellMM);
    const toC = Math.round((toN.x - originX) / cellMM);
    const toR = Math.round((toN.y - originY) / cellMM);
    const manhattan = Math.abs(toR - fromR) + Math.abs(toC - fromC);
    if (manhattan !== 1) {
      pushEdge(fromN.code, toN.code, e.distance_mm || cellMM);
    }
  }

  for (const { code, cfg } of entries) {
    const b = cfg.wcs?.binding;
    if (!b || !b.location_code?.trim()) continue;
    const stationCode =
      b.station_code && stationCodeSet.has(b.station_code)
        ? b.station_code
        : cfg.wcs?.station?.code && stationCodeSet.has(cfg.wcs.station.code)
          ? cfg.wcs.station.code
          : undefined;
    const extraAps = (b.extra_access_points || []).filter(
      (ap) => (ap.access_node_code && currentCodeSet.has(ap.access_node_code)) || (ap.station_code && stationCodeSet.has(ap.station_code)),
    );
    const primaryMeta = b.primary_access_point;
    const primaryAp: WcsLayoutAccessPointInput = {
      access_node_code: code,
      ...(stationCode ? { station_code: stationCode } : {}),
      operation: primaryMeta?.operation || 'BOTH',
      ...(primaryMeta?.approach_dir != null ? { approach_dir: primaryMeta.approach_dir } : {}),
      ...(primaryMeta?.device_class != null ? { device_class: primaryMeta.device_class } : {}),
      ...(primaryMeta?.required_capabilities?.length
        ? { required_capabilities: primaryMeta.required_capabilities }
        : {}),
      priority: primaryMeta?.priority ?? 1,
      ...(primaryMeta?.is_enabled != null ? { is_enabled: primaryMeta.is_enabled } : {}),
    };
    const shouldEmitAccessPoints = primaryMeta != null || extraAps.length > 0;
    bindings.push({
      location_code: b.location_code.trim(),
      ...(b.area_id ? { area_id: b.area_id } : {}),
      location_type: b.location_type || 'STORAGE',
      binding_type: b.binding_type || 'GRAPH_NODE',
      physical_slot_ref: (b.physical_slot_ref || b.location_code).trim(),
      access_node_code: code,
      ...(stationCode ? { station_code: stationCode } : {}),
      ...(shouldEmitAccessPoints
        ? {
            access_points: [primaryAp, ...extraAps],
          }
        : {}),
      ...(b.lane_code ? { lane_code: b.lane_code } : {}),
      depth_index: b.depth_index > 0 ? b.depth_index : 1,
      ...(b.max_weight_kg != null ? { max_weight_kg: b.max_weight_kg } : {}),
      ...(b.device_address ? { device_address: b.device_address } : {}),
    });
  }

  return { nodes, edges, stations, bindings };
}

const DEFAULT_ZONE_LABEL: Record<string, { name: string; code: string }> = {
  STORAGE: { name: 'Khu lưu trữ', code: 'STORAGE' },
  ROUTE: { name: 'Đường di chuyển', code: 'MOVING' },
  TRANSFER: { name: 'Thang nâng / Lifter', code: 'LIFTER' },
  WAIT: { name: 'Khu chờ / Đệm', code: 'BUFFER' },
  HANDOFF: { name: 'Cổng giao nhận', code: 'HANDOFF' },
  CHARGE: { name: 'Khu sạc', code: 'CHARGE' },
};

export function buildZonesFromCanvasNodes(
  subMapId: string,
  allCanvasNodes: Record<string, WcsPositionConfig>,
): WcsFloorZone[] {
  const prefix = `map_${subMapId}:`;
  const map = new Map<string, WcsFloorZone>();

  for (const [fullKey, cfg] of Object.entries(allCanvasNodes)) {
    if (!fullKey.startsWith(prefix)) continue;
    const coord = fullKey.slice(prefix.length);
    const pointType = (cfg.wcs?.point_type || cfg.pointType || 'ROUTE').toUpperCase();
    const areaType = cfg.areaType || pointTypeToAreaType(pointType);
    const areaId = cfg.wcs?.binding?.area_id || cfg.wcs?.station?.area_id || cfg.regionId || '';
    const groupKey = `brush_${pointType}_${areaType}_${areaId || 'none'}`;

    let zone = map.get(groupKey);
    if (!zone) {
      const def = DEFAULT_ZONE_LABEL[pointType] || { name: pointType, code: pointType };
      zone = {
        id: groupKey,
        name: def.name,
        code: def.code,
        areaId: areaId || undefined,
        pointType,
        areaType,
        locationType: cfg.wcs?.binding?.location_type,
        bindingType: cfg.wcs?.binding?.binding_type,
        stationType: cfg.wcs?.station?.station_type,
        nodes: [],
        isNew: false,
      };
      map.set(groupKey, zone);
    }
    zone.nodes.push(coord);
  }

  return Array.from(map.values());
}

export function cloneSubMapLayout(
  sourceSubMap: WcsSubMap,
  targetSubMap: WcsSubMap,
  snapshot: WcsMapSnapshot,
): WcsSaveSubMapLayoutInput {
  const built = buildSubMapCanvasNodes(snapshot, sourceSubMap);
  const srcPrefix = `map_${sourceSubMap.id}:`;
  const dstPrefix = `map_${targetSubMap.id}:`;
  const srcCode = sourceSubMap.code;
  const dstCode = targetSubMap.code;

  const rewriteCode = (val: string) => {
    if (!val) return val;
    if (srcCode && val.includes(srcCode)) return val.split(srcCode).join(dstCode);
    const lvlSrc = `L${String(sourceSubMap.floor_no).padStart(2, '0')}`;
    const lvlDst = `L${String(targetSubMap.floor_no).padStart(2, '0')}`;
    if (lvlSrc !== lvlDst && val.includes(lvlSrc)) return val.split(lvlSrc).join(lvlDst);
    return `${dstCode}-${val}`;
  };

  const remapped: Record<string, WcsPositionConfig> = {};
  for (const [k, cfg] of Object.entries(built.nodes)) {
    const coord = k.slice(srcPrefix.length);
    const newCode = rewriteCode(cfg.code || `${dstCode}-${coord}`);
    remapped[`${dstPrefix}${coord}`] = {
      ...cfg,
      key: `${dstPrefix}${coord}`,
      code: newCode,
      name: rewriteCode(cfg.name || newCode),
      wcs: cfg.wcs
        ? {
            ...cfg.wcs,
            station: cfg.wcs.station
              ? { ...cfg.wcs.station, code: rewriteCode(cfg.wcs.station.code) }
              : null,
            binding: cfg.wcs.binding
              ? {
                  ...cfg.wcs.binding,
                  location_code: rewriteCode(cfg.wcs.binding.location_code),
                  physical_slot_ref: rewriteCode(cfg.wcs.binding.physical_slot_ref),
                  station_code: cfg.wcs.binding.station_code
                    ? rewriteCode(cfg.wcs.binding.station_code)
                    : undefined,
                  lane_code: cfg.wcs.binding.lane_code
                    ? rewriteCode(cfg.wcs.binding.lane_code)
                    : null,
                }
              : null,
          }
        : undefined,
    };
  }

  const srcEdges = snapshot.edges.filter((e) => e.sub_map_id === sourceSubMap.id);
  const srcNodes = snapshot.nodes.filter((n) => n.sub_map_id === sourceSubMap.id);
  return serializeSubMapLayout(targetSubMap, remapped, srcEdges, srcNodes);
}

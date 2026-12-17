export type ManualZoneForValidation = {
  name: string;
  code: string;
  regionId: string;
  zoneTypeId?: string;
  areaType: string;
  nodeIds: string[];
};

export type ManualZoneValidation =
  | { ok: true }
  | { ok: false; message: string };

export const MANUAL_ZONE_TYPE_MAP: Record<string, string> = {
  STORAGE: "storage",
  WAITING: "waiting",
  CHARGING: "charging",
  INBOUND: "inbound",
  OUTBOUND: "outbound",
  MOVING: "moving",
  LIFTER: "lifter",
  BUFFER: "buffer",
};

export function resolveZoneAreaType(code?: string | null, name?: string | null): string {
  const type = MANUAL_ZONE_TYPE_MAP[(code || '').trim().toUpperCase()];
  if (type) return type;
  const label = (name || '').toLowerCase();
  if (label.includes('nhập')) return 'inbound';
  if (label.includes('xuất')) return 'outbound';
  if (label.includes('sạc')) return 'charging';
  if (label.includes('đỗ') || label.includes('chờ')) return 'waiting';
  if (label.includes('đường đi') || label.includes('moving')) return 'moving';
  if (label.includes('chứa hàng') || label.includes('lưu trữ') || label.includes('storage')) return 'storage';
  if (label.includes('lifter')) return 'lifter';
  if (label.includes('buffer')) return 'buffer';
  return '';
}

export function getWarehouseConfigTabs(_isManualWarehouse?: boolean, _mapView?: string, _viewMode?: 'tower' | 'floor') {
  return [
    { value: "grid" as const, label: "Kho" },
    { value: "module" as const, label: "Module kho" },
    { value: "area" as const, label: "Khu vực" },
    { value: "position" as const, label: "Vị trí" },
  ];
}

/** Reuse region selection/persistence while presenting it inside Module kho. */
export function getMapEditingTab(tab: 'grid' | 'module' | 'region' | 'area' | 'position', mapView?: string) {
  return mapView === 'ELEVATION' && tab === 'module' ? 'region' : tab;
}

export function validateManualZones(
  zones: ManualZoneForValidation[],
): ManualZoneValidation {
  const missingBaseFields = zones.find(
    (zone) =>
      !zone.regionId ||
      !zone.zoneTypeId ||
      !zone.name.trim() ||
      !zone.code.trim(),
  );
  if (missingBaseFields) {
    return {
      ok: false,
      message: "Vui lòng nhập đầy đủ Tầng, Loại khu vực, Tên và Mã khu vực.",
    };
  }

  const zoneWithoutSavedPositions = zones.find((zone) => zone.nodeIds.length === 0);
  if (zoneWithoutSavedPositions) {
    return {
      ok: false,
      message: `Khu vực "${zoneWithoutSavedPositions.name || "Chưa đặt tên"}" chưa có vị trí đã lưu tại tab Tầng.`,
    };
  }

  return { ok: true };
}

export function buildStandingTowerCells(column: number, baseRow: number, levels: number, rows: number, columns: number, columnsCount = 3) {
    if (![column, baseRow, levels, columnsCount].every(Number.isSafeInteger) ||
        column < 0 || columnsCount < 1 || column + columnsCount - 1 >= columns || levels < 1 || baseRow < levels || baseRow >= rows) {
        return null;
    }

    const cells: string[] = [];
    for (let row = baseRow - levels; row < baseRow; row++) {
        for (let offset = 0; offset < columnsCount; offset++) cells.push(`${row},${column + offset}`);
    }
    return cells;
}

export type MapView = 'PLAN' | 'ELEVATION';

/** Involution: converts both logical rows to screen rows and back. */
export function projectRow(row: number, rows: number, view: MapView): number {
  return view === 'ELEVATION' ? rows - 1 - row : row;
}

type MapIdentity = {
  node_id?: string | null; nodeId?: string;
  qrcode?: string | null; qrCode?: string; code?: string | null; name?: string | null;
  x?: number | string | null; y?: number | string | null; z?: number | string | null;
};

/** An explicit node relationship always wins over legacy code/coordinate matches. */
export function locationMatchesNode(location: MapIdentity, node: MapIdentity): boolean {
  const normalize = (value?: string | null) => value?.trim().toUpperCase() || '';
  if (location.node_id && node.nodeId) return normalize(location.node_id) === normalize(node.nodeId);
  if (location.z != null && node.z != null && Number(location.z) !== Number(node.z)) return false;
  const equal = (a?: string | null, b?: string | null) => !!normalize(a) && normalize(a) === normalize(b);
  if (equal(location.qrcode, node.qrCode) || equal(location.code, node.name) || equal(location.code, node.qrCode)) return true;
  return location.z != null && node.z != null && location.x != null && location.y != null && node.x != null && node.y != null
    && Number(location.x) === Number(node.x) && Number(location.y) === Number(node.y);
}

/** All towers share global map coordinates within a physical warehouse floor. */
export function validateMapLayout(
  regions: ReadonlyArray<{ id: string; mapScopeId: string; nodes: string[] }>,
  rows: number,
  columns: number,
): string | null {
  const taken = new Map<string, string>();
  for (const floor of regions) {
    for (const key of floor.nodes) {
      const parts = key.split(',').map(Number);
      const [r, c] = parts;
      if (parts.length !== 2 || !Number.isInteger(r) || !Number.isInteger(c) || r < 0 || r >= rows || c < 0 || c >= columns) {
        return `Vị trí có tọa độ không hợp lệ hoặc nằm ngoài bản đồ: ${key}`;
      }
      const scoped = `${floor.mapScopeId}:${r},${c}`;
      const owner = taken.get(scoped);
      if (owner !== undefined && owner !== floor.id) {
        return `Các module bị trùng vị trí tại cột ${c + 1}, hàng/mức ${r + 1}.`;
      }
      taken.set(scoped, floor.id);
    }
  }
  return null;
}

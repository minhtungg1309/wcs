export const OUTBOUND_RECOMMENDATION_MODES = ['FEWEST', 'CONSOLIDATE'] as const;
export type OutboundRecommendationMode = typeof OUTBOUND_RECOMMENDATION_MODES[number];

interface OutboundCandidate {
  id: string;
  sheets: number;
  tower: string;
  towerCode?: string;
  order: number;
  depth: number;
  requires?: string;
}

export function selectOutboundTrays<T extends OutboundCandidate>(
  candidates: T[],
  quantity: number,
  mode: OutboundRecommendationMode,
): T[] {
  const compareTower = (a: T, b: T) => a.order - b.order ||
    (a.towerCode ?? a.tower).localeCompare(b.towerCode ?? b.tower, undefined, { numeric: true }) ||
    a.tower.localeCompare(b.tower);
  const groups = new Map<string, { items: T[]; sheets: number }>();
  for (const candidate of candidates) {
    const group = groups.get(candidate.tower) ?? { items: [], sheets: 0 };
    group.items.push(candidate);
    group.sheets += candidate.sheets;
    groups.set(candidate.tower, group);
  }
  const sufficient = [...groups.values()]
    .filter((group) => group.sheets >= quantity)
    .sort((a, b) => compareTower(a.items[0], b.items[0]));
  const pool = sufficient[0]?.items ?? candidates;
  if (pool.reduce((sum, item) => sum + item.sheets, 0) < quantity) return [];

  const bySize = [...pool].sort((a, b) =>
    (mode === 'CONSOLIDATE' ? a.sheets - b.sheets : b.sheets - a.sheets));
  const byId = new Map(pool.map((item) => [item.id, item]));
  const prefix = new Set<T>();
  let prefixTotal = 0;
  for (const item of bySize) {
    if (prefix.has(item)) continue;
    const required = item.requires ? byId.get(item.requires) : undefined;
    if (required && !prefix.has(required)) {
      prefix.add(required);
      prefixTotal += required.sheets;
      if (prefixTotal >= quantity) break;
    }
    prefix.add(item);
    prefixTotal += item.sheets;
    if (prefixTotal >= quantity) break;
  }
  let selected = [...prefix];
  if (mode === 'FEWEST' && (prefixTotal > quantity || pool.some((item) => item.requires))) {
    // Treat a deep tray with no free buffer as an option attached to its near tray.
    const dependents = new Map(pool.filter((item) => item.requires).map((item) => [item.requires, item]));
    const sums = new Map<number, T[]>([[0, []]]);
    let bestTotal = prefixTotal;
    for (const item of bySize.filter((candidate) => !candidate.requires)) {
      const dependent = dependents.get(item.id);
      const options = dependent ? [[item], [item, dependent]] : [[item]];
      for (const [total, set] of [...sums]) {
        for (const option of options) {
          const count = set.length + option.length;
          if (count > selected.length) continue;
          const next = total + option.reduce((sum, tray) => sum + tray.sheets, 0);
          if (next >= quantity) {
            if (count < selected.length || next < bestTotal) {
              selected = [...set, ...option];
              bestTotal = next;
            }
          } else if (count < selected.length && (sums.get(next)?.length ?? Infinity) > count) {
            sums.set(next, [...set, ...option]);
          }
        }
      }
      if (selected.length === 1 && bestTotal === quantity) break;
    }
  }

  // Taking a near tray can pull the deep tray forward. Its job is planned again when it starts.
  return selected.sort((a, b) => compareTower(a, b) || a.depth - b.depth);
}

export interface PlannerTower {
  id: string;
  code: string;
  name: string;
  tower_order: number;
  status: string;
  max_capacity_kg: number | null;
  lifter_x: number | null;
  current_weight_kg: number;
}

export interface PlannerTray {
  id: string;
  tray_code: string;
  location_id: string | null;
  status: string;
  material_specification_id: string;
  total_sheets?: number;
  current_weight_kg: number;
  tare_weight_kg: number;
  is_frequently_used: boolean;
  storage_duration_days: number | null;
  updated_at: Date | null;
}

export interface PlannerSlot {
  id: string;
  code: string;
  name: string;
  warehouse_id: string;
  location_scope: string;
  location_type: string;
  zone_type_code?: string | null;
  tower_id: string | null;
  side_code: string | null;
  level_number: number | null;
  lane_code?: string | null;
  depth_index?: number | null;
  handoff_direction?: string | null;
  x: number;
  status: number;
  is_occupied: boolean;
  is_reserved: boolean;
  tray: PlannerTray | null;
}

export type LaneState = 'EMPTY' | 'PARTIAL' | 'FULL' | 'LOCKED';

export interface TowerLane {
  key: string;
  tower: PlannerTower;
  level_number: number;
  side_code: string;
  /** Slots ordered by distance from lifter: index 0 = depth 1 (near LT), index 1 = depth 2 (deep) */
  slots: PlannerSlot[];
  near: PlannerSlot;
  deep: PlannerSlot | null;
  state: LaneState;
  free_count: number;
}

export type MovementStepKind =
  | 'PUSH_BACK'
  | 'INBOUND'
  | 'OUTBOUND'
  | 'PULL_FORWARD'
  | 'RESHUFFLE';

export interface MovementStep {
  kind: MovementStepKind;
  tray_id: string;
  tray_code: string;
  from_location_id: string | null;
  from_location_code: string | null;
  to_location_id: string | null;
  to_location_code: string | null;
}

export type PutawayReasonCode =
  | 'SAME_SPEC_MERGE'
  | 'EMPTY_LANE'
  | 'MIXED_SPEC_FALLBACK'
  | 'MANUAL_OVERRIDE';

export interface PutawayPlan {
  lane: TowerLane;
  target_location: PlannerSlot;
  reason_code: PutawayReasonCode;
  reason_text: string;
  steps: MovementStep[];
}

export interface RetrievalPlan {
  tray: PlannerTray;
  source_location: PlannerSlot;
  lane: TowerLane | null;
  /** 1 = Ô 1 (ô ngoài gần thang nâng), 2 = Ô 2 (ô trong sâu), null = mặt sàn */
  slot_depth: 1 | 2 | null;
  is_blocked: boolean;
  blocking_tray: PlannerTray | null;
  reshuffle_target: PlannerSlot | null;
  reason_text: string;
  steps: MovementStep[];
}

export function trayGrossWeight(tray: Pick<PlannerTray, 'current_weight_kg' | 'tare_weight_kg'>): number {
  return Number(tray.current_weight_kg || 0) + Number(tray.tare_weight_kg || 0);
}

function isSlotOccupied(slot: PlannerSlot): boolean {
  return Boolean(slot.tray) || slot.is_occupied;
}

function isSlotUsable(slot: PlannerSlot): boolean {
  return slot.status === 1 && !slot.is_reserved;
}

/**
 * Group TOWER STORAGE slots into ordered lanes keyed by (tower_id, level_number, side_code).
 * Depth 1 = nearest to tower lifter_x; Depth 2 = deeper slot behind depth 1.
 */
export function buildTowerLanes(
  towers: PlannerTower[],
  slots: PlannerSlot[],
): TowerLane[] {
  const towerMap = new Map(towers.map((t) => [t.id, t]));
  const grouped = new Map<string, { tower: PlannerTower; level: number; side: string; slots: PlannerSlot[] }>();

  for (const slot of slots) {
    if (
      slot.location_scope !== 'TOWER' ||
      slot.location_type !== 'STORAGE' ||
      !slot.tower_id ||
      slot.level_number == null
    ) {
      continue;
    }
    const tower = towerMap.get(slot.tower_id);
    if (!tower) continue;

    // Prefer WCS-synced lane_code & depth_index when available; fall back to Node.x relative to lifter_x for legacy WMS maps.
    const explicitLane = (slot.lane_code || '').trim();
    const side = explicitLane
      ? (slot.side_code || '').trim().toUpperCase() || explicitLane
      : tower.lifter_x !== null
        ? slot.x < tower.lifter_x
          ? 'LEFT'
          : 'RIGHT'
        : (slot.side_code || '').trim().toUpperCase();
    if (!side) continue;

    const key = explicitLane
      ? `${tower.id}:${explicitLane}`
      : `${tower.id}:${slot.level_number}:${side}`;
    let entry = grouped.get(key);
    if (!entry) {
      entry = { tower, level: slot.level_number, side, slots: [] };
      grouped.set(key, entry);
    }
    entry.slots.push(slot);
  }

  const lanes: TowerLane[] = [];
  for (const [key, entry] of grouped.entries()) {
    const lifterX = entry.tower.lifter_x;
    entry.slots.sort((a, b) => {
      if (a.depth_index != null && b.depth_index != null && a.depth_index !== b.depth_index) {
        return a.depth_index - b.depth_index;
      }
      if (lifterX !== null) {
        const distA = Math.abs(a.x - lifterX);
        const distB = Math.abs(b.x - lifterX);
        if (distA !== distB) return distA - distB;
      }
      return a.x - b.x || a.code.localeCompare(b.code);
    });

    const near = entry.slots[0];
    const deep = entry.slots[1] ?? null;
    const activeSlots = deep ? [near, deep] : [near];

    const towerInactive = entry.tower.status === 'INACTIVE';
    const anyLocked = towerInactive || activeSlots.some((s) => !isSlotUsable(s));
    const occupiedCount = activeSlots.filter(isSlotOccupied).length;
    const freeCount = activeSlots.length - occupiedCount;

    let state: LaneState;
    if (anyLocked) {
      state = 'LOCKED';
    } else if (occupiedCount === 0) {
      state = 'EMPTY';
    } else if (occupiedCount < activeSlots.length) {
      state = 'PARTIAL';
    } else {
      state = 'FULL';
    }

    lanes.push({
      key,
      tower: entry.tower,
      level_number: entry.level,
      side_code: entry.side,
      slots: activeSlots,
      near,
      deep,
      state,
      free_count: anyLocked ? 0 : freeCount,
    });
  }

  return lanes;
}

export interface PlannerPortRef {
  id: string;
  code: string;
}

export function buildPushBackSteps(
  lane: TowerLane,
  incomingTray: PlannerTray,
  inboundPort?: PlannerPortRef | null,
): MovementStep[] {
  const steps: MovementStep[] = [];
  // If near slot already holds a tray and deep slot is free, push the existing tray to deep first.
  if (lane.near.tray && lane.deep && !isSlotOccupied(lane.deep)) {
    steps.push({
      kind: 'PUSH_BACK',
      tray_id: lane.near.tray.id,
      tray_code: lane.near.tray.tray_code,
      from_location_id: lane.near.id,
      from_location_code: lane.near.code,
      to_location_id: lane.deep.id,
      to_location_code: lane.deep.code,
    });
  }
  steps.push({
    kind: 'INBOUND',
    tray_id: incomingTray.id,
    tray_code: incomingTray.tray_code,
    from_location_id: inboundPort?.id ?? incomingTray.location_id,
    from_location_code: inboundPort?.code ?? null,
    to_location_id: lane.near.id,
    to_location_code: lane.near.code,
  });
  return steps;
}

export interface FindPutawayOptions {
  /** Restrict search to a specific tower (used for reshuffling a blocking tray). */
  sameTowerId?: string;
  /** Exclude a specific lane key (used so reshuffle does not pick the source lane). */
  excludeLaneKey?: string;
  /** Skip tower weight check (true for intra-tower reshuffle since net weight is unchanged). */
  skipWeightCheck?: boolean;
  /** Prefer leaving at least 1 free slot per tower for future reshuffling. */
  reserveOneSlotPerTower?: boolean;
  /** Handoff port (INOUT / INBOUND) location where the inbound tray enters the tower. */
  inboundPort?: PlannerPortRef | null;
}

/**
 * Automatically select the optimal lane for an inbound tray according to:
 * 1. Hard constraints: active tower, tower weight capacity, unlocked & non-full lane.
 * 2. Sequential tower-by-tower, bottom-to-top, left-to-right lane filling:
 *    - Tower order ASC (or strictly `sameTowerId` when specified).
 *    - Lowest level_number ASC (fill lower levels first, moving up until full).
 *    - LEFT lane completely filled (near -> push-back to deep) before RIGHT lane on the same level.
 */
export function findOptimalPutawayPlan(
  lanes: TowerLane[],
  tray: PlannerTray,
  options: FindPutawayOptions = {},
): PutawayPlan | null {
  const {
    sameTowerId,
    excludeLaneKey,
    skipWeightCheck = false,
    reserveOneSlotPerTower = false,
    inboundPort = null,
  } = options;

  const gross = trayGrossWeight(tray);

  // Compute tower stats (occupancy ratio & free slots) if reserveOneSlotPerTower is explicitly requested.
  const towerStats = new Map<string, { total: number; occupied: number; free: number }>();
  for (const lane of lanes) {
    const stat = towerStats.get(lane.tower.id) ?? { total: 0, occupied: 0, free: 0 };
    stat.total += lane.slots.length;
    stat.occupied += lane.slots.filter(isSlotOccupied).length;
    stat.free += lane.free_count;
    towerStats.set(lane.tower.id, stat);
  }

  const eligible = lanes.filter((lane) => {
    if (lane.state !== 'EMPTY' && lane.state !== 'PARTIAL') return false;
    if (sameTowerId && lane.tower.id !== sameTowerId) return false;
    if (excludeLaneKey && lane.key === excludeLaneKey) return false;
    // Ensure if PARTIAL, we actually have a valid target: either near is free, or near has an IDLE unreserved tray & deep is free.
    if (lane.state === 'PARTIAL') {
      const canPush = Boolean(
        lane.near.tray &&
          lane.near.tray.status === 'IDLE' &&
          !lane.near.is_reserved &&
          lane.deep &&
          !isSlotOccupied(lane.deep) &&
          isSlotUsable(lane.deep),
      );
      const nearFree = !isSlotOccupied(lane.near) && isSlotUsable(lane.near);
      if (!canPush && !nearFree) return false;
    }
    if (!skipWeightCheck && lane.tower.max_capacity_kg !== null) {
      if (lane.tower.current_weight_kg + gross > lane.tower.max_capacity_kg) {
        return false;
      }
    }
    return true;
  });

  if (eligible.length === 0) return null;

  let pool = eligible;
  if (reserveOneSlotPerTower) {
    const withReserve = eligible.filter(
      (lane) => (towerStats.get(lane.tower.id)?.free ?? 0) >= 2,
    );
    if (withReserve.length > 0) {
      pool = withReserve;
    }
  }

  const existingTrayOf = (lane: TowerLane): PlannerTray | null =>
    lane.near.tray ?? lane.deep?.tray ?? null;

  const reasonOf = (lane: TowerLane): PutawayReasonCode => {
    if (lane.state === 'PARTIAL') {
      const existing = existingTrayOf(lane);
      if (existing && existing.material_specification_id === tray.material_specification_id) {
        return 'SAME_SPEC_MERGE';
      }
      return 'MIXED_SPEC_FALLBACK';
    }
    return 'EMPTY_LANE';
  };

  const sideRank = (side: string): number => {
    const normalized = side.trim().toUpperCase();
    if (normalized === 'LEFT') return 0;
    if (normalized === 'RIGHT') return 1;
    return 2;
  };

  const sorted = [...pool].sort((a, b) => {
    // 1. Fill tower-by-tower (tower_order ASC).
    if (a.tower.tower_order !== b.tower.tower_order) {
      return a.tower.tower_order - b.tower.tower_order;
    }
    if (a.tower.id !== b.tower.id) {
      return (
        a.tower.code.localeCompare(b.tower.code, undefined, { numeric: true }) ||
        a.tower.id.localeCompare(b.tower.id)
      );
    }

    // 2. Fill bottom-to-top (lowest level_number first).
    if (a.level_number !== b.level_number) {
      return a.level_number - b.level_number;
    }

    // 3. Within each level: fill LEFT lane completely before moving to RIGHT lane.
    const sideDiff = sideRank(a.side_code) - sideRank(b.side_code);
    if (sideDiff !== 0) return sideDiff;

    const sideCmp = a.side_code.localeCompare(b.side_code);
    if (sideCmp !== 0) return sideCmp;
    return a.near.code.localeCompare(b.near.code);
  });

  const best = sorted[0];
  const reason = reasonOf(best);
  const steps = buildPushBackSteps(best, tray, inboundPort);
  const pushStep = steps.find((s) => s.kind === 'PUSH_BACK');
  const sideLabel =
    best.side_code === 'LEFT'
      ? 'Trái'
      : best.side_code === 'RIGHT'
        ? 'Phải'
        : best.side_code;

  const reasonText = pushStep
    ? `Nhập tuần tự tại ${best.tower.code} · Tầng ${best.level_number} · ${sideLabel} (đẩy khay ${pushStep.tray_code} vào ô sâu ${pushStep.to_location_code})`
    : `Nhập tuần tự tại ${best.tower.code} · Tầng ${best.level_number} · ${sideLabel}`;

  return {
    lane: best,
    target_location: best.near,
    reason_code: reason,
    reason_text: reasonText,
    steps,
  };
}

export interface PlanOutboundOptions {
  /** Handoff port (INOUT / OUTBOUND) location where the outbound tray exits the tower. */
  outboundPort?: PlannerPortRef | null;
  /** Buffer slots (location_type = 'BUFFER') belonging to the tower for deep-slot staging. */
  bufferSlots?: PlannerSlot[];
  allowedBufferIds?: Set<string>;
}

/**
 * Plan outbound retrieval for a specific tray currently sitting at `sourceSlot`.
 * Handles:
 * - Direct withdrawal (FLOOR or depth=1 with empty deep)
 * - Pull-forward (depth=1 with tray behind at depth=2 -> pulls depth=2 tray to depth=1)
 * - Stage the blocking tray in an outer buffer until the deep tray exits.
 */
export function planOutboundForTray(
  lanes: TowerLane[],
  tray: PlannerTray,
  sourceSlot: PlannerSlot,
  options: PlanOutboundOptions = {},
): RetrievalPlan {
  const outboundPort = options.outboundPort ?? null;
  const toPortId = outboundPort?.id ?? null;
  const toPortCode = outboundPort?.code ?? null;
  const lane = lanes.find((entry) => entry.slots.some((slot) => slot.id === sourceSlot.id)) ?? null;
  const slotDepth = lane ? (lane.near.id === sourceSlot.id ? 1 : 2) : null;
  if (!isSlotUsable(sourceSlot) || lane?.tower.status === 'INACTIVE' ||
      (lane && lane.slots.some((slot) => slot.tray && !isSlotUsable(slot)))) {
    return {
      tray, source_location: sourceSlot, lane, slot_depth: slotDepth,
      is_blocked: true, blocking_tray: null, reshuffle_target: null, steps: [],
      reason_text: 'Tháp hoặc ô tham gia thao tác xuất đang bị khóa hoặc được giữ chỗ.',
    };
  }

  // Floor / non-tower location: direct 1-step withdrawal.
  if (sourceSlot.location_scope !== 'TOWER') {
    return {
      tray,
      source_location: sourceSlot,
      lane: null,
      slot_depth: null,
      is_blocked: false,
      blocking_tray: null,
      reshuffle_target: null,
      reason_text: `Xuất trực tiếp khay ${tray.tray_code} từ vị trí sàn ${sourceSlot.code}`,
      steps: [
        {
          kind: 'OUTBOUND',
          tray_id: tray.id,
          tray_code: tray.tray_code,
          from_location_id: sourceSlot.id,
          from_location_code: sourceSlot.code,
          to_location_id: toPortId,
          to_location_code: toPortCode,
        },
      ],
    };
  }

  if (!lane) {
    return {
      tray,
      source_location: sourceSlot,
      lane: null,
      slot_depth: null,
      is_blocked: true,
      blocking_tray: null,
      reshuffle_target: null,
      reason_text: 'Không xác định được ô 1 hoặc ô 2 của khay. Vui lòng kiểm tra cấu hình tháp.',
      steps: [],
    };
  }

  // Case 1: Tray is at Ô 1 (near slot, depth = 1).
  if (lane.near.id === sourceSlot.id) {
    // Hook mechanism: pulling Ô 1 out mechanically pulls Ô 2 forward into Ô 1.
    // If Ô 2 holds a tray that is LOCKED or reserved by another job, block withdrawal to preserve the stability invariant.
    if (
      lane.deep?.tray &&
      (lane.deep.tray.status !== 'IDLE' || lane.deep.is_reserved)
    ) {
      return {
        tray,
        source_location: sourceSlot,
        lane,
        slot_depth: 1,
        is_blocked: true,
        blocking_tray: lane.deep.tray,
        reshuffle_target: null,
        reason_text: `Không thể xuất khay ${tray.tray_code} tại ô 1 (${lane.near.code}) vì cơ cấu móc sẽ kéo khay ${lane.deep.tray.tray_code} ở ô 2 (${lane.deep.code}) lên ô 1, nhưng khay này đang bị khóa hoặc có job chưa hoàn tất.`,
        steps: [],
      };
    }

    const steps: MovementStep[] = [
      {
        kind: 'OUTBOUND',
        tray_id: tray.id,
        tray_code: tray.tray_code,
        from_location_id: lane.near.id,
        from_location_code: lane.near.code,
        to_location_id: toPortId,
        to_location_code: toPortCode,
      },
    ];
    let reasonText = `Xuất trực tiếp khay ${tray.tray_code} từ ô 1 (${lane.near.code})${toPortCode ? ` ra cổng ${toPortCode}` : ''}`;
    if (lane.deep?.tray) {
      steps.push({
        kind: 'PULL_FORWARD',
        tray_id: lane.deep.tray.id,
        tray_code: lane.deep.tray.tray_code,
        from_location_id: lane.deep.id,
        from_location_code: lane.deep.code,
        to_location_id: lane.near.id,
        to_location_code: lane.near.code,
      });
      reasonText = `Kéo khay ${tray.tray_code} từ ô 1 (${lane.near.code})${toPortCode ? ` ra cổng ${toPortCode}` : ''}, đồng thời cơ cấu móc kéo khay ${lane.deep.tray.tray_code} từ ô 2 (${lane.deep.code}) lên ô 1 (${lane.near.code}).`;
    }
    return {
      tray,
      source_location: sourceSlot,
      lane,
      slot_depth: 1,
      is_blocked: false,
      blocking_tray: null,
      reshuffle_target: null,
      reason_text: reasonText,
      steps,
    };
  }

  // Case 2: Tray is at Ô 2 (deep slot, depth = 2).
  const blockingTray = lane.near.tray;
  if (!blockingTray) {
    return {
      tray,
      source_location: sourceSlot,
      lane,
      slot_depth: 2,
      is_blocked: true,
      blocking_tray: null,
      reshuffle_target: null,
      reason_text: 'Ô 2 có khay trong khi ô 1 trống. Vui lòng kiểm tra vị trí thực tế.',
      steps: [],
    };
  }

  if (blockingTray.status !== 'IDLE' || lane.near.is_reserved) {
    return {
      tray,
      source_location: sourceSlot,
      lane,
      slot_depth: 2,
      is_blocked: true,
      blocking_tray: blockingTray,
      reshuffle_target: null,
      reason_text: `Khay ${tray.tray_code} đang ở ô 2 (${sourceSlot.code}), bị khay ${blockingTray.tray_code} chắn tại ô 1 (${lane.near.code}) nhưng khay chắn đang bị khóa hoặc có job chưa hoàn tất.`,
      steps: [],
    };
  }

  // Blocked by `blockingTray` at Ô 1 (`lane.near`):
  // Tower hook mechanism requires a free BUFFER slot in the same tower for the 4-step cycle:
  // 1. Pull blockingTray from Ô 1 -> BUFFER
  // 2. Hook pulls target tray from Ô 2 -> Ô 1
  // 3. Move target tray from Ô 1 -> HANDOFF port (OUTBOUND)
  // 4. Return blockingTray from BUFFER -> Ô 1 (Ô 2 empty, BUFFER released)
  // Determine depth before checking availability so a busy outer slot still blocks the inner one.
  const lifterX = lane.tower.lifter_x;
  const outerByLane = new Map<string, PlannerSlot>();
  for (const slot of options.bufferSlots ?? []) {
    if (slot.tower_id !== lane.tower.id || slot.location_type !== 'BUFFER') continue;

    let key: string;
    if (slot.depth_index != null) {
      const explicitLane = (slot.lane_code || '').trim();
      const side = (slot.side_code || '').trim().toUpperCase();
      if (explicitLane) {
        key = `lane:${explicitLane}`;
      } else if (side) {
        key = `side:${slot.level_number ?? 'na'}:${side}`;
      } else if (lifterX !== null && slot.x !== lifterX) {
        key = `x:${slot.level_number ?? 'na'}:${Math.sign(slot.x - lifterX)}`;
      } else {
        key = `level:${slot.level_number ?? 'na'}`;
      }
    } else {
      if (lifterX === null || slot.x === lifterX) continue;
      key = `x:${slot.level_number ?? 'na'}:${Math.sign(slot.x - lifterX)}`;
    }

    const outer = outerByLane.get(key);
    const isCloser =
      !outer ||
      (slot.depth_index != null && outer.depth_index != null
        ? slot.depth_index < outer.depth_index
        : lifterX !== null && Math.abs(slot.x - lifterX) < Math.abs(outer.x - lifterX));
    if (isCloser) {
      outerByLane.set(key, slot);
    }
  }
  const towerBufferSlots = [...outerByLane.values()].filter(
    (slot) => isSlotUsable(slot) && !isSlotOccupied(slot) &&
      (!options.allowedBufferIds || options.allowedBufferIds.has(slot.id)),
  );
  if (towerBufferSlots.length === 0) {
    return {
      tray,
      source_location: sourceSlot,
      lane,
      slot_depth: 2,
      is_blocked: true,
      blocking_tray: blockingTray,
      reshuffle_target: null,
      reason_text: `Khay ${tray.tray_code} đang ở ô 2 (${sourceSlot.code}), bị khay ${blockingTray.tray_code} chắn tại ô 1 (${lane.near.code}) và tháp ${lane.tower.code} không còn ô Buffer ngoài trống để tạm giữ khay chắn.`,
      steps: [],
    };
  }

  towerBufferSlots.sort((a, b) => a.code.localeCompare(b.code));
  const bufferSlot = towerBufferSlots[0];
  const steps: MovementStep[] = [
    {
      kind: 'RESHUFFLE',
      tray_id: blockingTray.id,
      tray_code: blockingTray.tray_code,
      from_location_id: lane.near.id,
      from_location_code: lane.near.code,
      to_location_id: bufferSlot.id,
      to_location_code: bufferSlot.code,
    },
    {
      kind: 'PULL_FORWARD',
      tray_id: tray.id,
      tray_code: tray.tray_code,
      from_location_id: sourceSlot.id,
      from_location_code: sourceSlot.code,
      to_location_id: lane.near.id,
      to_location_code: lane.near.code,
    },
    {
      kind: 'OUTBOUND',
      tray_id: tray.id,
      tray_code: tray.tray_code,
      from_location_id: lane.near.id,
      from_location_code: lane.near.code,
      to_location_id: toPortId,
      to_location_code: toPortCode,
    },
    {
      kind: 'RESHUFFLE',
      tray_id: blockingTray.id,
      tray_code: blockingTray.tray_code,
      from_location_id: bufferSlot.id,
      from_location_code: bufferSlot.code,
      to_location_id: lane.near.id,
      to_location_code: lane.near.code,
    },
  ];

  return {
    tray,
    source_location: sourceSlot,
    lane,
    slot_depth: 2,
    is_blocked: true,
    blocking_tray: blockingTray,
    reshuffle_target: bufferSlot,
    reason_text: `Khay ${tray.tray_code} đang ở ô 2 (${sourceSlot.code}). Kéo khay ${blockingTray.tray_code} xuống Buffer ngoài (${bufferSlot.code}), móc kéo ${tray.tray_code} lên ô 1 (${lane.near.code}) rồi xuất${toPortCode ? ` qua cổng ${toPortCode}` : ''}, sau đó đưa ${blockingTray.tray_code} từ Buffer về lại ô 1.`,
    steps,
  };
}

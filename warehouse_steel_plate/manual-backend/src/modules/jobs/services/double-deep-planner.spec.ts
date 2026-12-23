import {
  buildTowerLanes,
  findOptimalPutawayPlan,
  planOutboundForTray,
  type MovementStep,
  type PlannerSlot,
  type PlannerTower,
  type PlannerTray,
} from './double-deep-planner.js';

function makeTower(overrides: Partial<PlannerTower> = {}): PlannerTower {
  return {
    id: 'tower-1',
    code: 'M1',
    name: 'Module 1',
    tower_order: 1,
    status: 'ACTIVE',
    max_capacity_kg: 50000,
    lifter_x: 3,
    current_weight_kg: 0,
    ...overrides,
  };
}

function makeTray(overrides: Partial<PlannerTray> = {}): PlannerTray {
  return {
    id: 'tray-1',
    tray_code: 'T01',
    location_id: null,
    status: 'IDLE',
    material_specification_id: 'spec-A',
    current_weight_kg: 1000,
    tare_weight_kg: 450,
    is_frequently_used: true,
    storage_duration_days: 7,
    updated_at: new Date('2026-12-01T00:00:00Z'),
    ...overrides,
  };
}

function makeSlot(overrides: Partial<PlannerSlot> = {}): PlannerSlot {
  return {
    id: 'slot-1',
    code: 'M1-1-2',
    name: 'M1-1-2',
    warehouse_id: 'wh-1',
    location_scope: 'TOWER',
    location_type: 'STORAGE',
    tower_id: 'tower-1',
    side_code: 'LEFT',
    level_number: 1,
    x: 2,
    status: 1,
    is_occupied: false,
    is_reserved: false,
    tray: null,
    ...overrides,
  };
}

describe('double-deep-planner', () => {
  it('orders lane slots by distance to lifter_x (depth 1 = near, depth 2 = deep)', () => {
    const tower = makeTower({ lifter_x: 3 });
    const slots = [
      makeSlot({ id: 'l-deep', code: 'L-DEEP', side_code: 'LEFT', level_number: 1, x: 1 }),
      makeSlot({ id: 'l-near', code: 'L-NEAR', side_code: 'LEFT', level_number: 1, x: 2 }),
      makeSlot({ id: 'r-deep', code: 'R-DEEP', side_code: 'RIGHT', level_number: 1, x: 5 }),
      makeSlot({ id: 'r-near', code: 'R-NEAR', side_code: 'RIGHT', level_number: 1, x: 4 }),
    ];

    const lanes = buildTowerLanes([tower], slots);
    const left = lanes.find((l) => l.side_code === 'LEFT')!;
    const right = lanes.find((l) => l.side_code === 'RIGHT')!;

    expect(left.near.id).toBe('l-near');
    expect(left.deep?.id).toBe('l-deep');
    expect(right.near.id).toBe('r-near');
    expect(right.deep?.id).toBe('r-deep');
  });

  it('groups per-column side_code (A, B, C, D) into LEFT/RIGHT lanes by lifter_x and picks near slot (B) first', () => {
    const tower = makeTower({ lifter_x: 3 });
    const slots = [
      makeSlot({ id: 'a10', code: 'M1-1-10', side_code: 'A', level_number: 1, x: 1 }),
      makeSlot({ id: 'b10', code: 'M1-2-10', side_code: 'B', level_number: 1, x: 2 }),
      makeSlot({ id: 'c11', code: 'M1-4-11', side_code: 'C', level_number: 2, x: 4 }),
      makeSlot({ id: 'd11', code: 'M1-5-11', side_code: 'D', level_number: 2, x: 5 }),
    ];

    const lanes = buildTowerLanes([tower], slots);
    expect(lanes).toHaveLength(2);
    const lv1Left = lanes.find((l) => l.level_number === 1 && l.side_code === 'LEFT')!;
    expect(lv1Left.near.id).toBe('b10');
    expect(lv1Left.deep?.id).toBe('a10');

    const plan = findOptimalPutawayPlan(lanes, makeTray())!;
    expect(plan.target_location.id).toBe('b10');
  });

  it('prefers merging into a PARTIAL lane with same material_specification_id and generates push-back steps', () => {
    const tower = makeTower();
    const existingTray = makeTray({ id: 't-old', tray_code: 'T-OLD', location_id: 'l1-near', material_specification_id: 'spec-A' });
    const incomingTray = makeTray({ id: 't-new', tray_code: 'T-NEW', material_specification_id: 'spec-A' });

    const slots = [
      // Level 1 LEFT: PARTIAL with same spec-A
      makeSlot({ id: 'l1-deep', code: 'M1-L1-D', side_code: 'LEFT', level_number: 1, x: 1 }),
      makeSlot({ id: 'l1-near', code: 'M1-L1-N', side_code: 'LEFT', level_number: 1, x: 2, is_occupied: true, tray: existingTray }),
      // Level 1 RIGHT: EMPTY
      makeSlot({ id: 'r1-near', code: 'M1-R1-N', side_code: 'RIGHT', level_number: 1, x: 4 }),
      makeSlot({ id: 'r1-deep', code: 'M1-R1-D', side_code: 'RIGHT', level_number: 1, x: 5 }),
    ];

    const lanes = buildTowerLanes([tower], slots);
    const plan = findOptimalPutawayPlan(lanes, incomingTray)!;

    expect(plan.reason_code).toBe('SAME_SPEC_MERGE');
    expect(plan.target_location.id).toBe('l1-near');
    expect(plan.steps).toHaveLength(2);
    expect(plan.steps[0]).toMatchObject({
      kind: 'PUSH_BACK',
      tray_id: 't-old',
      from_location_id: 'l1-near',
      to_location_id: 'l1-deep',
    });
    expect(plan.steps[1]).toMatchObject({
      kind: 'INBOUND',
      tray_id: 't-new',
      from_location_id: null,
      to_location_id: 'l1-near',
    });
  });

  it('fills LEFT lane completely with push-back (even for different specs) before moving to RIGHT lane, then moves up level by level', () => {
    const tower = makeTower();
    const slots: PlannerSlot[] = [
      makeSlot({ id: 'lv1-l-deep', code: 'M1-L1-D', side_code: 'LEFT', level_number: 1, x: 1 }),
      makeSlot({ id: 'lv1-l-near', code: 'M1-L1-N', side_code: 'LEFT', level_number: 1, x: 2 }),
      makeSlot({ id: 'lv1-r-near', code: 'M1-R1-N', side_code: 'RIGHT', level_number: 1, x: 4 }),
      makeSlot({ id: 'lv1-r-deep', code: 'M1-R1-D', side_code: 'RIGHT', level_number: 1, x: 5 }),
      makeSlot({ id: 'lv2-l-deep', code: 'M1-L2-D', side_code: 'LEFT', level_number: 2, x: 1 }),
      makeSlot({ id: 'lv2-l-near', code: 'M1-L2-N', side_code: 'LEFT', level_number: 2, x: 2 }),
      makeSlot({ id: 'lv2-r-near', code: 'M1-R2-N', side_code: 'RIGHT', level_number: 2, x: 4 }),
      makeSlot({ id: 'lv2-r-deep', code: 'M1-R2-D', side_code: 'RIGHT', level_number: 2, x: 5 }),
    ];

    const applySteps = (steps: MovementStep[], traysById: Map<string, PlannerTray>) => {
      for (const step of steps) {
        if (step.from_location_id) {
          const from = slots.find((s) => s.id === step.from_location_id)!;
          from.tray = null;
          from.is_occupied = false;
        }
        if (step.to_location_id) {
          const to = slots.find((s) => s.id === step.to_location_id)!;
          const tray = traysById.get(step.tray_id)!;
          tray.location_id = to.id;
          to.tray = tray;
          to.is_occupied = true;
        }
      }
    };

    const trays = [
      makeTray({ id: 't1', tray_code: 'T1', material_specification_id: 'spec-A', is_frequently_used: false }),
      makeTray({ id: 't2', tray_code: 'T2', material_specification_id: 'spec-B', is_frequently_used: true }),
      makeTray({ id: 't3', tray_code: 'T3', material_specification_id: 'spec-C', is_frequently_used: false }),
      makeTray({ id: 't4', tray_code: 'T4', material_specification_id: 'spec-D', is_frequently_used: true }),
      makeTray({ id: 't5', tray_code: 'T5', material_specification_id: 'spec-E', is_frequently_used: false }),
    ];
    const traysById = new Map(trays.map((t) => [t.id, t]));

    // 1. Level 1 LEFT near
    const p1 = findOptimalPutawayPlan(buildTowerLanes([tower], slots), trays[0])!;
    expect(p1.target_location.id).toBe('lv1-l-near');
    expect(p1.steps.map((s) => `${s.kind}:${s.tray_id}->${s.to_location_id}`)).toEqual([
      'INBOUND:t1->lv1-l-near',
    ]);
    applySteps(p1.steps, traysById);

    // 2. Push t1 to Level 1 LEFT deep, put t2 at Level 1 LEFT near (fills LEFT lane)
    const p2 = findOptimalPutawayPlan(buildTowerLanes([tower], slots), trays[1])!;
    expect(p2.target_location.id).toBe('lv1-l-near');
    expect(p2.steps.map((s) => `${s.kind}:${s.tray_id}->${s.to_location_id}`)).toEqual([
      'PUSH_BACK:t1->lv1-l-deep',
      'INBOUND:t2->lv1-l-near',
    ]);
    applySteps(p2.steps, traysById);

    // 3. Level 1 LEFT is full -> move to Level 1 RIGHT near
    const p3 = findOptimalPutawayPlan(buildTowerLanes([tower], slots), trays[2])!;
    expect(p3.target_location.id).toBe('lv1-r-near');
    expect(p3.steps.map((s) => `${s.kind}:${s.tray_id}->${s.to_location_id}`)).toEqual([
      'INBOUND:t3->lv1-r-near',
    ]);
    applySteps(p3.steps, traysById);

    // 4. Push t3 to Level 1 RIGHT deep, put t4 at Level 1 RIGHT near (fills RIGHT lane)
    const p4 = findOptimalPutawayPlan(buildTowerLanes([tower], slots), trays[3])!;
    expect(p4.target_location.id).toBe('lv1-r-near');
    expect(p4.steps.map((s) => `${s.kind}:${s.tray_id}->${s.to_location_id}`)).toEqual([
      'PUSH_BACK:t3->lv1-r-deep',
      'INBOUND:t4->lv1-r-near',
    ]);
    applySteps(p4.steps, traysById);

    // 5. Level 1 is completely full -> move up to Level 2 LEFT near
    const p5 = findOptimalPutawayPlan(buildTowerLanes([tower], slots), trays[4])!;
    expect(p5.target_location.id).toBe('lv2-l-near');
    expect(p5.steps.map((s) => `${s.kind}:${s.tray_id}->${s.to_location_id}`)).toEqual([
      'INBOUND:t5->lv2-l-near',
    ]);
  });

  it('always fills from lowest level upward regardless of is_frequently_used', () => {
    const tower = makeTower();
    const slots = [
      makeSlot({ id: 'lv1-near', code: 'L1-N', level_number: 1, x: 2 }),
      makeSlot({ id: 'lv1-deep', code: 'L1-D', level_number: 1, x: 1 }),
      makeSlot({ id: 'lv3-near', code: 'L3-N', level_number: 3, x: 2 }),
      makeSlot({ id: 'lv3-deep', code: 'L3-D', level_number: 3, x: 1 }),
    ];
    const lanes = buildTowerLanes([tower], slots);

    const fastTray = makeTray({ id: 'fast', is_frequently_used: true });
    const slowTray = makeTray({ id: 'slow', is_frequently_used: false });

    expect(findOptimalPutawayPlan(lanes, fastTray)!.lane.level_number).toBe(1);
    expect(findOptimalPutawayPlan(lanes, slowTray)!.lane.level_number).toBe(1);
  });

  it('rejects towers whose max_capacity_kg would be exceeded', () => {
    const heavyTower = makeTower({ id: 't1', code: 'M1', max_capacity_kg: 2000, current_weight_kg: 1500 });
    const lightTower = makeTower({ id: 't2', code: 'M2', tower_order: 2, max_capacity_kg: 10000, current_weight_kg: 0 });
    const slots = [
      makeSlot({ id: 'm1-n', code: 'M1-N', tower_id: 't1', x: 2 }),
      makeSlot({ id: 'm1-d', code: 'M1-D', tower_id: 't1', x: 1 }),
      makeSlot({ id: 'm2-n', code: 'M2-N', tower_id: 't2', x: 2 }),
      makeSlot({ id: 'm2-d', code: 'M2-D', tower_id: 't2', x: 1 }),
    ];
    const lanes = buildTowerLanes([heavyTower, lightTower], slots);
    const plan = findOptimalPutawayPlan(lanes, makeTray({ current_weight_kg: 1000, tare_weight_kg: 450 }))!;

    expect(plan.lane.tower.id).toBe('t2');
  });

  it('pulls the deep tray forward when withdrawing the near tray', () => {
    const tower = makeTower();
    const deepTray = makeTray({ id: 't-deep', tray_code: 'T-DEEP', location_id: 'l1-deep' });
    const nearTray = makeTray({ id: 't-near', tray_code: 'T-NEAR', location_id: 'l1-near' });

    const slots = [
      makeSlot({ id: 'l1-deep', code: 'M1-L1-D', x: 1, is_occupied: true, tray: deepTray }),
      makeSlot({ id: 'l1-near', code: 'M1-L1-N', x: 2, is_occupied: true, tray: nearTray }),
    ];
    const lanes = buildTowerLanes([tower], slots);
    const plan = planOutboundForTray(lanes, nearTray, slots[1]);

    expect(plan.is_blocked).toBe(false);
    expect(plan.steps).toEqual([
      {
        kind: 'OUTBOUND',
        tray_id: 't-near',
        tray_code: 'T-NEAR',
        from_location_id: 'l1-near',
        from_location_code: 'M1-L1-N',
        to_location_id: null,
        to_location_code: null,
      },
      {
        kind: 'PULL_FORWARD',
        tray_id: 't-deep',
        tray_code: 'T-DEEP',
        from_location_id: 'l1-deep',
        from_location_code: 'M1-L1-D',
        to_location_id: 'l1-near',
        to_location_code: 'M1-L1-N',
      },
    ]);
  });

  it('blocks withdrawing near tray (slot 1) when deep tray (slot 2) is LOCKED due to hook mechanism', () => {
    const tower = makeTower();
    const lockedDeepTray = makeTray({
      id: 't-deep',
      tray_code: 'T-DEEP',
      location_id: 'l1-deep',
      status: 'LOCKED',
    });
    const nearTray = makeTray({ id: 't-near', tray_code: 'T-NEAR', location_id: 'l1-near' });

    const slots = [
      makeSlot({ id: 'l1-deep', code: 'M1-L1-D', x: 1, is_occupied: true, tray: lockedDeepTray }),
      makeSlot({ id: 'l1-near', code: 'M1-L1-N', x: 2, is_occupied: true, tray: nearTray }),
    ];
    const lanes = buildTowerLanes([tower], slots);
    const plan = planOutboundForTray(lanes, nearTray, slots[1]);

    expect(plan.slot_depth).toBe(1);
    expect(plan.is_blocked).toBe(true);
    expect(plan.blocking_tray?.id).toBe('t-deep');
    expect(plan.steps).toEqual([]);
  });

  it('rejects retrieving a blocked deep tray when tower has no free BUFFER slot (never reshuffles to another lane)', () => {
    const tower = makeTower();
    const deepTray = makeTray({ id: 't-deep', tray_code: 'T-DEEP', location_id: 'l1-deep' });
    const blockingTray = makeTray({ id: 't-block', tray_code: 'T-BLOCK', location_id: 'l1-near' });

    const slots = [
      makeSlot({ id: 'l1-deep', code: 'M1-L1-D', side_code: 'LEFT', level_number: 1, x: 1, is_occupied: true, tray: deepTray }),
      makeSlot({ id: 'l1-near', code: 'M1-L1-N', side_code: 'LEFT', level_number: 1, x: 2, is_occupied: true, tray: blockingTray }),
      makeSlot({ id: 'r1-near', code: 'M1-R1-N', side_code: 'RIGHT', level_number: 1, x: 4 }),
      makeSlot({ id: 'r1-deep', code: 'M1-R1-D', side_code: 'RIGHT', level_number: 1, x: 5 }),
    ];
    const lanes = buildTowerLanes([tower], slots);
    const plan = planOutboundForTray(lanes, deepTray, slots[0]);

    expect(plan.slot_depth).toBe(2);
    expect(plan.is_blocked).toBe(true);
    expect(plan.blocking_tray?.id).toBe('t-block');
    expect(plan.reshuffle_target).toBeNull();
    expect(plan.steps).toEqual([]);
  });

  it('uses tower BUFFER slot for a 4-step hook cycle when retrieving a deep tray (slot 2) even when all storage slots are full', () => {
    const tower = makeTower();
    const deepTray = makeTray({ id: 't-deep', tray_code: 'T-DEEP', location_id: 'l1-deep' });
    const blockingTray = makeTray({ id: 't-block', tray_code: 'T-BLOCK', location_id: 'l1-near' });

    const slots = [
      makeSlot({ id: 'l1-deep', code: 'M1-L1-D', side_code: 'LEFT', level_number: 1, x: 1, is_occupied: true, tray: deepTray }),
      makeSlot({ id: 'l1-near', code: 'M1-L1-N', side_code: 'LEFT', level_number: 1, x: 2, is_occupied: true, tray: blockingTray }),
    ];
    const bufferSlots = [
      makeSlot({
        id: 'buf-1',
        code: 'M1-1-9',
        location_type: 'BUFFER',
        side_code: null,
        level_number: 9,
        x: 2,
        is_occupied: false,
        tray: null,
      }),
    ];
    const outer = bufferSlots[0];
    const inner = { ...outer, id: 'inner', code: 'M1-0-9', x: 1 };
    bufferSlots.unshift(inner);
    const lanes = buildTowerLanes([tower], slots);
    for (const busy of [{ is_occupied: true }, { is_reserved: true }, { status: 0 }]) {
      const blocked = planOutboundForTray(lanes, deepTray, slots[0], {
        bufferSlots: [inner, { ...outer, ...busy }],
      });
      expect(blocked.is_blocked).toBe(true);
      expect(blocked.steps).toEqual([]);
    }
    expect(planOutboundForTray(lanes, deepTray, slots[0], {
      bufferSlots, allowedBufferIds: new Set([inner.id]),
    }).steps).toEqual([]);
    const plan = planOutboundForTray(lanes, deepTray, slots[0], {
      outboundPort: { id: 'port-1', code: 'M1-6-9' },
      bufferSlots,
    });

    expect(plan.slot_depth).toBe(2);
    expect(plan.is_blocked).toBe(true);
    expect(plan.blocking_tray?.id).toBe('t-block');
    expect(plan.reshuffle_target?.id).toBe('buf-1');
    expect(plan.steps).toEqual([
      {
        kind: 'RESHUFFLE',
        tray_id: 't-block',
        tray_code: 'T-BLOCK',
        from_location_id: 'l1-near',
        from_location_code: 'M1-L1-N',
        to_location_id: 'buf-1',
        to_location_code: 'M1-1-9',
      },
      {
        kind: 'PULL_FORWARD',
        tray_id: 't-deep',
        tray_code: 'T-DEEP',
        from_location_id: 'l1-deep',
        from_location_code: 'M1-L1-D',
        to_location_id: 'l1-near',
        to_location_code: 'M1-L1-N',
      },
      {
        kind: 'OUTBOUND',
        tray_id: 't-deep',
        tray_code: 'T-DEEP',
        from_location_id: 'l1-near',
        from_location_code: 'M1-L1-N',
        to_location_id: 'port-1',
        to_location_code: 'M1-6-9',
      },
      {
        kind: 'RESHUFFLE',
        tray_id: 't-block',
        tray_code: 'T-BLOCK',
        from_location_id: 'buf-1',
        from_location_code: 'M1-1-9',
        to_location_id: 'l1-near',
        to_location_code: 'M1-L1-N',
      },
    ]);
  });

  it('uses tower BUFFER slot via depth_index when lifter_x is null (WCS-synced tower)', () => {
    const tower = makeTower({ lifter_x: null });
    const deepTray = makeTray({ id: 't-deep', tray_code: 'KH_01', location_id: 'l2-deep' });
    const blockingTray = makeTray({ id: 't-block', tray_code: 'KH_02', location_id: 'l2-near' });

    const slots = [
      makeSlot({
        id: 'l2-deep',
        code: '-1-13',
        side_code: 'LEFT',
        level_number: 2,
        lane_code: 'M1-LEFT-L02',
        depth_index: 2,
        x: 0,
        is_occupied: true,
        tray: deepTray,
      }),
      makeSlot({
        id: 'l2-near',
        code: '-2-13',
        side_code: 'LEFT',
        level_number: 2,
        lane_code: 'M1-LEFT-L02',
        depth_index: 1,
        x: 0,
        is_occupied: true,
        tray: blockingTray,
      }),
    ];
    const outerBuffer = makeSlot({
      id: 'buf-outer',
      code: '-2-12',
      location_type: 'BUFFER',
      side_code: 'LEFT',
      level_number: 1,
      depth_index: 1,
      x: 0,
      is_occupied: false,
      tray: null,
    });
    const innerBuffer = makeSlot({
      id: 'buf-inner',
      code: '-1-12',
      location_type: 'BUFFER',
      side_code: 'LEFT',
      level_number: 1,
      depth_index: 2,
      x: 0,
      is_occupied: false,
      tray: null,
    });
    const lanes = buildTowerLanes([tower], slots);

    const plan = planOutboundForTray(lanes, deepTray, slots[0], {
      outboundPort: { id: 'port-1', code: '-4-12' },
      bufferSlots: [innerBuffer, outerBuffer],
    });
    expect(plan.is_blocked).toBe(true);
    expect(plan.reshuffle_target?.id).toBe('buf-outer');
    expect(plan.steps).toHaveLength(4);
    expect(plan.steps[0].to_location_id).toBe('buf-outer');

    // Busy outer buffer must still block using inner buffer
    const blocked = planOutboundForTray(lanes, deepTray, slots[0], {
      outboundPort: { id: 'port-1', code: '-4-12' },
      bufferSlots: [innerBuffer, { ...outerBuffer, is_occupied: true }],
    });
    expect(blocked.steps).toEqual([]);
  });

  it('reports unexecutable plan when deep tray is blocked and tower is 100% full', () => {
    const tower = makeTower();
    const deepTray = makeTray({ id: 't-deep', tray_code: 'T-DEEP', location_id: 'l1-deep' });
    const blockingTray = makeTray({ id: 't-block', tray_code: 'T-BLOCK', location_id: 'l1-near' });

    const slots = [
      makeSlot({ id: 'l1-deep', code: 'M1-L1-D', side_code: 'LEFT', level_number: 1, x: 1, is_occupied: true, tray: deepTray }),
      makeSlot({ id: 'l1-near', code: 'M1-L1-N', side_code: 'LEFT', level_number: 1, x: 2, is_occupied: true, tray: blockingTray }),
    ];
    const lanes = buildTowerLanes([tower], slots);
    const plan = planOutboundForTray(lanes, deepTray, slots[0]);

    expect(plan.is_blocked).toBe(true);
    expect(plan.steps).toHaveLength(0);
  });

  it('fills tower 1 before jumping to tower 2, and strictly respects sameTowerId filter', () => {
    const t1 = makeTower({ id: 't1', code: 'M1', tower_order: 1 });
    const t2 = makeTower({ id: 't2', code: 'M2', tower_order: 2 });
    const t1Tray = makeTray({ id: 'tr-1', tray_code: 'T1', location_id: 'm1-lv1-n', material_specification_id: 'spec-A' });
    const t2Tray = makeTray({ id: 'tr-2', tray_code: 'T2', location_id: 'm2-lv1-n', material_specification_id: 'spec-A' });

    const slots = [
      // M1 level 1 FULL (2 trays), M1 level 2 EMPTY
      makeSlot({ id: 'm1-lv1-d', code: 'M1-L1-D', tower_id: 't1', level_number: 1, x: 1, is_occupied: true, tray: makeTray({ id: 'tr-0', location_id: 'm1-lv1-d' }) }),
      makeSlot({ id: 'm1-lv1-n', code: 'M1-L1-N', tower_id: 't1', level_number: 1, x: 2, is_occupied: true, tray: t1Tray }),
      makeSlot({ id: 'm1-lv2-d', code: 'M1-L2-D', tower_id: 't1', level_number: 2, x: 1 }),
      makeSlot({ id: 'm1-lv2-n', code: 'M1-L2-N', tower_id: 't1', level_number: 2, x: 2 }),
      // M2 level 1 PARTIAL, M2 level 2 EMPTY
      makeSlot({ id: 'm2-lv1-d', code: 'M2-L1-D', tower_id: 't2', level_number: 1, x: 1 }),
      makeSlot({ id: 'm2-lv1-n', code: 'M2-L1-N', tower_id: 't2', level_number: 1, x: 2, is_occupied: true, tray: t2Tray }),
      makeSlot({ id: 'm2-lv2-d', code: 'M2-L2-D', tower_id: 't2', level_number: 2, x: 1 }),
      makeSlot({ id: 'm2-lv2-n', code: 'M2-L2-N', tower_id: 't2', level_number: 2, x: 2 }),
    ];
    const lanes = buildTowerLanes([t1, t2], slots);

    // Without tower filter, new spec-B tray fills M1 level 2 first (tower-by-tower)
    const autoPlan = findOptimalPutawayPlan(lanes, makeTray({ id: 'new-b', material_specification_id: 'spec-B' }))!;
    expect(autoPlan.lane.tower.id).toBe('t1');
    expect(autoPlan.lane.level_number).toBe(2);

    // With sameTowerId = 't2', strictly picks M2
    const m2Plan = findOptimalPutawayPlan(lanes, makeTray({ id: 'new-b', material_specification_id: 'spec-B' }), { sameTowerId: 't2' })!;
    expect(m2Plan.lane.tower.id).toBe('t2');
  });

  it('uses natural numeric tower code tie-breaker (M2 before M10) when tower_order collides', () => {
    const t10 = makeTower({ id: 't10', code: 'M10', tower_order: 1 });
    const t2 = makeTower({ id: 't2', code: 'M2', tower_order: 1 });
    const slots = [
      makeSlot({ id: 'm10-l1-n', code: 'M10-L1-N', tower_id: 't10', level_number: 1, x: 2 }),
      makeSlot({ id: 'm2-l2-n', code: 'M2-L2-N', tower_id: 't2', level_number: 2, x: 2 }),
    ];
    const lanes = buildTowerLanes([t10, t2], slots);

    const plan = findOptimalPutawayPlan(lanes, makeTray({ id: 'incoming' }))!;
    expect(plan.lane.tower.code).toBe('M2');
  });
});

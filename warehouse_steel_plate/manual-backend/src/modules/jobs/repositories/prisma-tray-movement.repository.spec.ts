import { BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaTrayMovementRepository } from './prisma-tray-movement.repository.js';
import type { PrismaService } from '../../../database/prisma.service.js';

describe('manual whole-tray movement (double-deep push-back & pull-forward)', () => {
  const input = {
    request_id: 'request',
    job_type: 'INBOUND' as const,
    tower_id: 'tower-1',
  };

  function setup(overrides?: {
    tray?: Record<string, unknown>;
    locations?: Record<string, unknown>[];
    towers?: Record<string, unknown>[];
    activeJobs?: Record<string, unknown>[];
  }) {
    const defaultTowers = overrides?.towers ?? [
      {
        id: 'tower-1',
        code: 'M1',
        name: 'Module 1',
        tower_order: 1,
        status: 'ACTIVE',
        max_capacity_kg: 50000,
        nodes: [{ x: 3 }],
      },
    ];
    const defaultLocations = overrides?.locations ?? [
      {
        id: 'port-m1',
        code: 'M1-6-9',
        name: 'M1-6-9',
        warehouse_id: 'warehouse',
        location_scope: 'TOWER',
        location_type: 'HANDOFF',
        tower_id: 'tower-1',
        side_code: null,
        level_number: 9,
        status: 1,
        is_occupied: false,
        node: { x: 6 },
        zone: { zone_type: { code: 'INOUT' } },
        tray: null,
      },
      {
        id: 'slot-deep',
        code: 'A02',
        name: 'A02',
        warehouse_id: 'warehouse',
        location_scope: 'TOWER',
        location_type: 'STORAGE',
        tower_id: 'tower-1',
        side_code: 'LEFT',
        level_number: 1,
        status: 1,
        is_occupied: false,
        node: { x: 1 },
        tray: null,
      },
      {
        id: 'slot-near',
        code: 'A01',
        name: 'A01',
        warehouse_id: 'warehouse',
        location_scope: 'TOWER',
        location_type: 'STORAGE',
        tower_id: 'tower-1',
        side_code: 'LEFT',
        level_number: 1,
        status: 1,
        is_occupied: false,
        node: { x: 2 },
        tray: null,
      },
    ];
    const defaultTray = {
      id: 'tray',
      tray_code: 'T01',
      location_id: null,
      status: 'IDLE',
      material_specification_id: 'spec-1',
      total_sheets: 5,
      current_weight_kg: 20,
      updated_at: new Date(),
      tray_type: { tare_weight_kg: 10 },
      material_specification: {
        max_sheets_per_tray: 15,
        material: { is_frequently_used: true, storage_duration_days: 7 },
      },
      ...overrides?.tray,
    };

    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'tower-1' }]),
      job: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue(overrides?.activeJobs ?? []),
        create: vi.fn(({ data }) => data),
        update: vi.fn(({ where, data }) => ({ id: where.id, ...data })),
      },
      tower: {
        findMany: vi.fn().mockResolvedValue(defaultTowers),
      },
      tray: {
        findFirst: vi.fn().mockResolvedValue(defaultTray),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      location: {
        findMany: vi.fn(async () => defaultLocations),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      tray_movement: { create: vi.fn() },
      tray_stock_transaction: { create: vi.fn() },
    };
    const db = {
      ...tx,
      $transaction: vi.fn((run) => run(tx)),
    };
    return {
      tx,
      repo: new PrismaTrayMovementRepository(db as unknown as PrismaService),
    };
  }

  it('confirms inbound into empty lane without changing stock', async () => {
    const { tx, repo } = setup();
    await repo.confirm('warehouse', 'tray', input, 'operator');
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(tx.tray.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { location_id: 'slot-near', handoff_location_id: null, updated_by: 'operator' },
      }),
    );
    expect(tx.tray_movement.create).toHaveBeenCalledOnce();
    expect(tx.job.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        code: expect.stringMatching(/^JOB-IN-\d{6}-0001$/),
        status: 'COMPLETED',
        to_location_id: 'slot-near',
      }),
    });
  });

  it('does not confirm outbound before a job has reserved the port', async () => {
    const { tx, repo } = setup({ tray: { location_id: 'slot-near' } });
    await expect(repo.confirm('warehouse', 'tray', {
      ...input, job_type: 'OUTBOUND', location_id: 'slot-near',
    })).rejects.toThrow('Bắt đầu xuất');
    expect(tx.tray.updateMany).not.toHaveBeenCalled();
    expect(tx.tray_stock_transaction.create).not.toHaveBeenCalled();
  });

  it('auto-selects optimal lane when location_id is omitted and pushes existing near tray to deep', async () => {
    const existingTray = {
      id: 'tray-existing',
      tray_code: 'T-OLD',
      location_id: 'slot-near',
      status: 'IDLE',
      material_specification_id: 'spec-1',
      current_weight_kg: 20,
      updated_at: new Date(),
      tray_type: { tare_weight_kg: 10 },
      material_specification: {
        material: { is_frequently_used: true, storage_duration_days: 7 },
      },
    };
    const { tx, repo } = setup({
      locations: [
        {
          id: 'port-m1',
          code: 'M1-6-9',
          name: 'M1-6-9',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'HANDOFF',
          tower_id: 'tower-1',
          side_code: null,
          level_number: 9,
          status: 1,
          is_occupied: false,
          node: { x: 6 },
          zone: { zone_type: { code: 'INOUT' } },
          tray: null,
        },
        {
          id: 'slot-deep',
          code: 'A02',
          name: 'A02',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: false,
          node: { x: 1 },
          tray: null,
        },
        {
          id: 'slot-near',
          code: 'A01',
          name: 'A01',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: true,
          node: { x: 2 },
          tray: existingTray,
        },
      ],
    });

    const result = await repo.confirm(
      'warehouse',
      'tray',
      { request_id: 'request', job_type: 'INBOUND', tower_id: 'tower-1' },
      'operator',
    );

    expect(result.steps).toHaveLength(2);
    expect(tx.tray.updateMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({ id: 'tray-existing', location_id: 'slot-near' }),
        data: { location_id: 'slot-deep', updated_by: 'operator' },
      }),
    );
    expect(tx.tray.updateMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({ id: 'tray', location_id: null }),
        data: { location_id: 'slot-near', handoff_location_id: null, updated_by: 'operator' },
      }),
    );
    expect(tx.tray_movement.create).toHaveBeenCalledTimes(2);
  });

  it('confirms outbound on near slot and pulls deep tray forward', async () => {
    const deepTray = {
      id: 'tray-deep',
      tray_code: 'T-DEEP',
      location_id: 'slot-deep',
      status: 'IDLE',
      material_specification_id: 'spec-1',
      current_weight_kg: 20,
      updated_at: new Date(),
      tray_type: { tare_weight_kg: 10 },
      material_specification: {
        material: { is_frequently_used: true, storage_duration_days: 7 },
      },
    };
    const nearTray = {
      id: 'tray',
      tray_code: 'T01',
      location_id: 'slot-near',
      status: 'IDLE',
      material_specification_id: 'spec-1',
      current_weight_kg: 20,
      updated_at: new Date(),
      tray_type: { tare_weight_kg: 10 },
      material_specification: {
        material: { is_frequently_used: true, storage_duration_days: 7 },
      },
    };
    const { tx, repo } = setup({
      tray: nearTray,
      locations: [
        {
          id: 'port-m1',
          code: 'M1-6-9',
          name: 'M1-6-9',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'HANDOFF',
          tower_id: 'tower-1',
          side_code: null,
          level_number: 9,
          status: 1,
          is_occupied: false,
          node: { x: 6 },
          zone: { zone_type: { code: 'INOUT' } },
          tray: null,
        },
        {
          id: 'slot-deep',
          code: 'A02',
          name: 'A02',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: true,
          node: { x: 1 },
          tray: deepTray,
        },
        {
          id: 'slot-near',
          code: 'A01',
          name: 'A01',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: true,
          node: { x: 2 },
          tray: nearTray,
        },
      ],
    });

    const options = { ...input, location_id: 'slot-near' };
    const { job } = await repo.startOutbound('warehouse', 'tray', options);
    expect(tx.tray.updateMany).not.toHaveBeenCalled();
    expect(tx.tray_stock_transaction.create).not.toHaveBeenCalled();
    expect(job.status).toBe('RUNNING');
    tx.job.findUnique.mockResolvedValue(job);
    tx.location.findMany.mockResolvedValue((await tx.location.findMany()).map((loc: { location_type?: string; [key: string]: unknown }) =>
      loc.location_type === 'HANDOFF' ? { ...loc, is_occupied: true } : loc,
    ));
    await repo.confirm('warehouse', 'tray', { ...options, job_type: 'OUTBOUND',
      location_id: 'slot-near',
    });
    expect(tx.tray.updateMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({ id: 'tray', location_id: 'slot-near' }),
        data: {
          location_id: null,
          total_sheets: 0,
          current_weight_kg: 0,
          status: 'COMPLETED',
          updated_by: undefined,
        },
      }),
    );
    expect(tx.tray.updateMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({ id: 'tray-deep', location_id: 'slot-deep' }),
        data: { location_id: 'slot-near', updated_by: undefined },
      }),
    );
    expect(tx.location.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'slot-deep' }),
        data: { is_occupied: false },
      }),
    );
    expect(tx.location.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'slot-near' }),
        data: { is_occupied: true },
      }),
    );
  });

  it('returns the completed job on replay without moving the tray again', async () => {
    const { tx, repo } = setup();
    const job = {
      id: 'request',
      warehouse_id: 'warehouse',
      tray_id: 'tray',
      job_type: 'INBOUND',
      from_location_id: null,
      to_location_id: 'slot-near',
      status: 'COMPLETED',
    };
    tx.job.findUnique.mockResolvedValue(job);
    await expect(
      repo.confirm('warehouse', 'tray', input),
    ).resolves.toMatchObject({ job, location: null });
    expect(tx.tray.updateMany).not.toHaveBeenCalled();
  });

  it('rejects confirmation when neither a staged port nor a legacy tower is available', async () => {
    const { tx, repo } = setup();
    await expect(
      repo.confirm('warehouse', 'tray', {
        request_id: 'request',
        job_type: 'INBOUND',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(tx.job.create).not.toHaveBeenCalled();
  });

  it('fills the first module before moving on and uses it again when a slot is freed', async () => {
    const { tx, repo } = setup();
    const [firstModule] = await tx.tower.findMany();
    const firstLocations = await tx.location.findMany();
    const secondLocations = firstLocations.map((slot) => ({
      ...slot, id: `m2-${slot.id}`, code: `M2-${slot.code}`, tower_id: 'tower-2',
    }));
    tx.tower.findMany.mockResolvedValue([
      firstModule, { ...firstModule, id: 'tower-2', code: 'M2', tower_order: 2 },
    ]);
    const suggest = () => repo.suggestInbound('warehouse', { tray_id: 'tray' });
    tx.location.findMany.mockResolvedValue([...firstLocations, ...secondLocations]);
    await expect(suggest()).resolves.toMatchObject({ tower_id: 'tower-1', from_location_id: 'port-m1' });

    const [port, ...slots] = firstLocations;
    const fullSlots = slots.map((slot) => ({ ...slot, is_occupied: true }));
    tx.location.findMany.mockResolvedValue([port, ...fullSlots, ...secondLocations]);
    await expect(suggest()).resolves.toMatchObject({ tower_id: 'tower-2' });
    await expect(repo.setInboundHandoff('warehouse', 'tray', 'tower-1', undefined, 'port-m1'))
      .rejects.toThrow('Cổng nhập đề xuất đã thay đổi');
    expect(tx.tray.updateMany).not.toHaveBeenCalled();

    tx.location.findMany.mockResolvedValue([{ ...port, is_occupied: true }, ...slots, ...secondLocations]);
    await expect(suggest()).rejects.toThrow('đang bận');

    tx.location.findMany.mockResolvedValue([...firstLocations, ...secondLocations]);
    await expect(suggest()).resolves.toMatchObject({ tower_id: 'tower-1' });

    const tray = await tx.tray.findFirst();
    tx.tray.findFirst.mockResolvedValueOnce({ ...tray, handoff_location_id: 'm2-port-m1' });
    await expect(suggest()).resolves.toMatchObject({ tower_id: 'tower-2', from_location_id: 'm2-port-m1' });

    tx.location.findMany.mockResolvedValue([
      port, ...fullSlots, ...secondLocations.map((slot) => ({ ...slot, is_occupied: true })),
    ]);
    await expect(suggest()).rejects.toThrow('Kho không còn vị trí lưu trữ phù hợp');
  });

  it('rejects manual location_id on INBOUND', async () => {
    const { tx, repo } = setup();
    await expect(
      repo.confirm('warehouse', 'tray', { ...input, location_id: 'slot-near' }),
    ).rejects.toThrow(BadRequestException);
    expect(tx.job.create).not.toHaveBeenCalled();
  });

  it('rejects inbound when tray has 0 sheets', async () => {
    const { tx, repo } = setup({ tray: { total_sheets: 0 } });
    await expect(repo.confirm('warehouse', 'tray', input)).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      repo.suggestInbound('warehouse', { tray_id: 'tray', tower_id: 'tower-1' }),
    ).rejects.toThrow(BadRequestException);
    expect(tx.job.create).not.toHaveBeenCalled();
  });

  it('rejects inbound when tray total_sheets exceeds material specification max_sheets_per_tray', async () => {
    const { tx, repo } = setup({
      tray: {
        total_sheets: 20,
        material_specification: {
          max_sheets_per_tray: 15,
          material: { is_frequently_used: true, storage_duration_days: 7 },
        },
      },
    });
    await expect(repo.confirm('warehouse', 'tray', input)).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      repo.suggestInbound('warehouse', { tray_id: 'tray', tower_id: 'tower-1' }),
    ).rejects.toThrow(BadRequestException);
    expect(tx.job.create).not.toHaveBeenCalled();
  });

  it('rejects inbound into a FULL lane', async () => {
    const { tx, repo } = setup({
      locations: [
        {
          id: 'port-m1',
          code: 'M1-6-9',
          name: 'M1-6-9',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'HANDOFF',
          tower_id: 'tower-1',
          side_code: null,
          level_number: 9,
          status: 1,
          is_occupied: false,
          node: { x: 6 },
          zone: { zone_type: { code: 'INOUT' } },
          tray: null,
        },
        {
          id: 'slot-deep',
          code: 'A02',
          name: 'A02',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: true,
          node: { x: 1 },
          tray: { id: 't1', tray_code: 'T1', location_id: 'slot-deep', status: 'IDLE', material_specification_id: 'spec-1', current_weight_kg: 10, updated_at: new Date(), tray_type: { tare_weight_kg: 10 } },
        },
        {
          id: 'slot-near',
          code: 'A01',
          name: 'A01',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: true,
          node: { x: 2 },
          tray: { id: 't2', tray_code: 'T2', location_id: 'slot-near', status: 'IDLE', material_specification_id: 'spec-1', current_weight_kg: 10, updated_at: new Date(), tray_type: { tare_weight_kg: 10 } },
        },
      ],
    });
    await expect(repo.confirm('warehouse', 'tray', input)).rejects.toThrow(
      ConflictException,
    );
    expect(tx.job.create).not.toHaveBeenCalled();
  });

  it('records INOUT handoff port as from_location_id on INBOUND without occupying the port', async () => {
    const { tx, repo } = setup({
      locations: [
        {
          id: 'port-m1',
          code: 'M1-6-9',
          name: 'M1-6-9',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'HANDOFF',
          tower_id: 'tower-1',
          side_code: null,
          level_number: 9,
          status: 1,
          is_occupied: false,
          node: { x: 6 },
          zone: { zone_type: { code: 'INOUT' } },
          tray: null,
        },
        {
          id: 'slot-deep',
          code: 'A02',
          name: 'A02',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: false,
          node: { x: 1 },
          zone: { zone_type: { code: 'STORAGE' } },
          tray: null,
        },
        {
          id: 'slot-near',
          code: 'A01',
          name: 'A01',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: false,
          node: { x: 2 },
          zone: { zone_type: { code: 'STORAGE' } },
          tray: null,
        },
      ],
    });

    await repo.confirm('warehouse', 'tray', input);

    expect(tx.tray.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'tray', location_id: null, status: 'IDLE' }),
        data: { location_id: 'slot-near', handoff_location_id: null, updated_by: undefined },
      }),
    );
    expect(tx.job.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          from_location_id: 'port-m1',
          to_location_id: 'slot-near',
        }),
      }),
    );
    expect(tx.tray_movement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          from_location_id: 'port-m1',
          to_location_id: 'slot-near',
        }),
      }),
    );
    expect(tx.location.updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'port-m1' }),
      }),
    );
  });

  it('executes 3-step BUFFER cycle, records INOUT port as to_location_id, closes tray lifecycle, and writes OUTBOUND stock transaction', async () => {
    const deepTray = {
      id: 'tray',
      tray_code: 'T-DEEP',
      location_id: 'slot-deep',
      status: 'IDLE',
      material_specification_id: 'spec-1',
      total_sheets: 8,
      current_weight_kg: 120,
      updated_at: new Date(),
      tray_type: { tare_weight_kg: 10 },
      material_specification: {
        max_sheets_per_tray: 15,
        material: { is_frequently_used: true, storage_duration_days: 7 },
      },
    };
    const blockingTray = {
      id: 'tray-near',
      tray_code: 'T-NEAR',
      location_id: 'slot-near',
      status: 'IDLE',
      material_specification_id: 'spec-1',
      total_sheets: 5,
      current_weight_kg: 80,
      updated_at: new Date(),
      tray_type: { tare_weight_kg: 10 },
      material_specification: {
        max_sheets_per_tray: 15,
        material: { is_frequently_used: true, storage_duration_days: 7 },
      },
    };

    const { tx, repo } = setup({
      tray: deepTray,
      locations: [
        {
          id: 'port-m1',
          code: 'M1-6-9',
          name: 'M1-6-9',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'HANDOFF',
          tower_id: 'tower-1',
          side_code: null,
          level_number: 9,
          status: 1,
          is_occupied: false,
          node: { x: 6 },
          zone: { zone_type: { code: 'INOUT' } },
          tray: null,
        },
        {
          id: 'buf-m1',
          code: 'M1-1-9',
          name: 'M1-1-9',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'BUFFER',
          tower_id: 'tower-1',
          side_code: null,
          level_number: 9,
          status: 1,
          is_occupied: false,
          node: { x: 1 },
          zone: { zone_type: { code: 'BUFFER' } },
          tray: null,
        },
        {
          id: 'slot-deep',
          code: 'A02',
          name: 'A02',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: true,
          node: { x: 1 },
          zone: { zone_type: { code: 'STORAGE' } },
          tray: deepTray,
        },
        {
          id: 'slot-near',
          code: 'A01',
          name: 'A01',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: true,
          node: { x: 2 },
          zone: { zone_type: { code: 'STORAGE' } },
          tray: blockingTray,
        },
      ],
    });

    const options = {
      request_id: 'request',
      tower_id: 'tower-1',
      location_id: 'slot-deep',
    };
    const { job } = await repo.startOutbound('warehouse', 'tray', options);
    tx.job.findUnique.mockResolvedValue(job);
    tx.location.findMany.mockResolvedValue((await tx.location.findMany()).map((loc: { location_type?: string; [key: string]: unknown }) =>
      loc.location_type === 'HANDOFF' ? { ...loc, is_occupied: true } : loc,
    ));
    await repo.confirm('warehouse', 'tray', { ...options, job_type: 'OUTBOUND' });

    expect(tx.$queryRaw).toHaveBeenCalledTimes(4);
    expect(tx.tray.updateMany).toHaveBeenCalledTimes(4);
    expect(tx.tray.updateMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({ id: 'tray-near', location_id: 'slot-near' }),
        data: { location_id: 'buf-m1', updated_by: undefined },
      }),
    );
    expect(tx.tray.updateMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({ id: 'tray', location_id: 'slot-deep' }),
        data: { location_id: 'slot-near', updated_by: undefined },
      }),
    );
    expect(tx.tray.updateMany).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        where: expect.objectContaining({ id: 'tray', location_id: 'slot-near' }),
        data: {
          location_id: null,
          total_sheets: 0,
          current_weight_kg: 0,
          status: 'COMPLETED',
          updated_by: undefined,
        },
      }),
    );
    expect(tx.tray.updateMany).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({
        where: expect.objectContaining({ id: 'tray-near', location_id: 'buf-m1' }),
        data: { location_id: 'slot-near', updated_by: undefined },
      }),
    );
    expect(tx.job.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          from_location_id: 'slot-deep',
          to_location_id: 'port-m1',
        }),
      }),
    );
    expect(tx.tray_stock_transaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tray_id: 'tray',
          txn_type: 'OUTBOUND',
          delta_sheets: -8,
          delta_weight_kg: -120,
          job_id: 'request',
        }),
      }),
    );
  });

  it('rejects INBOUND when selected tower has no HANDOFF port configured', async () => {
    const { tx, repo } = setup({
      locations: [
        {
          id: 'slot-near',
          code: 'A01',
          name: 'A01',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: false,
          node: { x: 2 },
          zone: { zone_type: { code: 'STORAGE' } },
          tray: null,
        },
      ],
    });
    await expect(repo.confirm('warehouse', 'tray', input)).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      repo.suggestInbound('warehouse', { tray_id: 'tray', tower_id: 'tower-1' }),
    ).rejects.toThrow(BadRequestException);
    expect(tx.job.create).not.toHaveBeenCalled();
  });

  it('does not push back a LOCKED or active-job-reserved tray sitting at near slot', async () => {
    const lockedNear = {
      id: 'tray-locked',
      tray_code: 'T-LOCK',
      location_id: 'slot-near',
      status: 'LOCKED',
      material_specification_id: 'spec-1',
      total_sheets: 5,
      current_weight_kg: 10,
      updated_at: new Date(),
      tray_type: { tare_weight_kg: 10 },
    };
    const { repo: repoLocked } = setup({
      locations: [
        {
          id: 'port-m1',
          code: 'M1-6-9',
          name: 'M1-6-9',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'HANDOFF',
          tower_id: 'tower-1',
          side_code: null,
          level_number: 9,
          status: 1,
          is_occupied: false,
          node: { x: 6 },
          zone: { zone_type: { code: 'INOUT' } },
          tray: null,
        },
        {
          id: 'slot-deep',
          code: 'A02',
          name: 'A02',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: false,
          node: { x: 1 },
          tray: null,
        },
        {
          id: 'slot-near',
          code: 'A01',
          name: 'A01',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: true,
          node: { x: 2 },
          tray: lockedNear,
        },
      ],
    });
    await expect(
      repoLocked.suggestInbound('warehouse', { tray_id: 'tray', tower_id: 'tower-1' }),
    ).rejects.toThrow(ConflictException);

    const reservedNear = { ...lockedNear, id: 'tray-res', status: 'IDLE' };
    const { repo: repoReserved } = setup({
      activeJobs: [{ tray_id: 'tray-res', from_location_id: null, to_location_id: null }],
      locations: [
        {
          id: 'port-m1',
          code: 'M1-6-9',
          name: 'M1-6-9',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'HANDOFF',
          tower_id: 'tower-1',
          side_code: null,
          level_number: 9,
          status: 1,
          is_occupied: false,
          node: { x: 6 },
          zone: { zone_type: { code: 'INOUT' } },
          tray: null,
        },
        {
          id: 'slot-deep',
          code: 'A02',
          name: 'A02',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: false,
          node: { x: 1 },
          tray: null,
        },
        {
          id: 'slot-near',
          code: 'A01',
          name: 'A01',
          warehouse_id: 'warehouse',
          location_scope: 'TOWER',
          location_type: 'STORAGE',
          tower_id: 'tower-1',
          side_code: 'LEFT',
          level_number: 1,
          status: 1,
          is_occupied: true,
          node: { x: 2 },
          tray: reservedNear,
        },
      ],
    });
    await expect(
      repoReserved.confirm('warehouse', 'tray', input),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects replay with same request_id when tower_id or job code differs', async () => {
    const { tx, repo } = setup();
    tx.job.findUnique.mockResolvedValue({
      id: 'request',
      code: 'JOB-IN-001',
      warehouse_id: 'warehouse',
      tray_id: 'tray',
      job_type: 'INBOUND',
      from_location_id: 'port-m1',
      to_location_id: 'slot-near',
      to_location: { tower_id: 'tower-1' },
      from_location: { tower_id: 'tower-1' },
      status: 'COMPLETED',
    });

    await expect(
      repo.confirm('warehouse', 'tray', { ...input, tower_id: 'tower-2' }),
    ).rejects.toThrow(ConflictException);
    await expect(
      repo.confirm('warehouse', 'tray', { ...input, code: 'JOB-IN-OTHER' }),
    ).rejects.toThrow(ConflictException);
  });
});

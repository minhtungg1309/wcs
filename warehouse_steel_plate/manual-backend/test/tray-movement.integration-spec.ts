import { randomUUID } from 'node:crypto';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaClient } from '../src/generated/prisma-client/index.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { PrismaTrayMovementRepository } from '../src/modules/jobs/repositories/prisma-tray-movement.repository.js';
import { PrismaJobRepository } from '../src/modules/jobs/repositories/prisma-job.repository.js';
import { TowerMapRepository } from '../src/modules/warehouse/map/tower-map.repository.js';
import { JobService } from '../src/modules/jobs/services/job.service.js';
import { TrayMovementService } from '../src/modules/jobs/services/tray-movement.service.js';

describe('whole-tray movements in PostgreSQL', () => {
  const db = new PrismaClient();
  const repo = new PrismaTrayMovementRepository(db as PrismaService);
  const events = new EventEmitter2();
  const service = new TrayMovementService(repo, events);
  const map = new TowerMapRepository(db as PrismaService);
  const jobList = new PrismaJobRepository(db as PrismaService);
  const fixture = randomUUID();

  afterAll(async () => {
    const jobs = { warehouse_id: fixture };
    await db.tray_movement.deleteMany({ where: { job: jobs } });
    await db.tray_stock_transaction.deleteMany({ where: { tray: jobs } });
    await db.job.deleteMany({ where: jobs });
    await db.tray.deleteMany({ where: jobs });
    await db.warehouse.deleteMany({ where: { id: fixture } });
    await db.material_specification.deleteMany({
      where: { material_id: fixture },
    });
    await db.material.deleteMany({ where: { id: fixture } });
    await db.material_grade.deleteMany({ where: { id: fixture } });
    await db.tray_type.deleteMany({ where: { id: fixture } });
    await db.$disconnect();
  });

  it('stages the tray, protects occupied storage and moves the tray in and out once', async () => {
    await db.warehouse.create({
      data: {
        id: fixture,
        code: fixture,
        name: 'Movement fixture',
        elevation: { create: { rows: 4, columns: 4 } },
      },
    });
    const tower = await db.tower.create({
      data: {
        warehouse_id: fixture,
        code: 'T1',
        name: 'Tower 1',
        status: 'ACTIVE',
        tower_order: 0,
      },
    });
    const storageType = await db.zone_type.upsert({
      where: { code: 'STORAGE' },
      create: { code: 'STORAGE', name: 'Storage' },
      update: {},
    });
    const handoffType = await db.zone_type.upsert({
      where: { code: 'INOUT' },
      create: { code: 'INOUT', name: 'Handoff' },
      update: {},
    });
    const position = async (
      code: string,
      x: number,
      type: string,
      zoneTypeId: string,
      towerId = tower.id,
      level = 1,
    ) => {
      const zone = await db.zone.create({
        data: {
          warehouse_id: fixture,
          tower_id: towerId,
          code,
          name: code,
          zone_type_id: zoneTypeId,
        },
      });
      const node = await db.node.create({
        data: {
          warehouse_id: fixture,
          tower_id: towerId,
          zone_id: zone.id,
          code,
          name: code,
          x,
          y: level,
        },
      });
      return db.location.create({
        data: {
          warehouse_id: fixture,
          tower_id: towerId,
          zone_id: zone.id,
          node_id: node.id,
          code,
          location_type: type,
          side_code: 'A',
          level_number: level,
        },
      });
    };
    const slot = await position('A1', 1, 'STORAGE', storageType.id);
    const port = await position('P1', 2, 'HANDOFF', handoffType.id);
    await db.material_grade.create({ data: { id: fixture, code: fixture } });
    await db.material.create({
      data: {
        id: fixture,
        code: fixture,
        name: 'Fixture',
        material_grade_id: fixture,
        width_mm: 100,
        length_mm: 100,
      },
    });
    const specification = await db.material_specification.create({
      data: { material_id: fixture, thickness_mm: 1, weight_per_sheet_kg: 2 },
    });
    await db.tray_type.create({
      data: {
        id: fixture,
        code: fixture,
        name: 'Fixture',
        width_mm: 100,
        length_mm: 100,
        tare_weight_kg: 10,
      },
    });
    const tray = await db.tray.create({
      data: {
        tray_code: fixture,
        tray_type_id: fixture,
        warehouse_id: fixture,
        material_specification_id: specification.id,
        total_sheets: 10,
        current_weight_kg: 20,
      },
    });

    const competitor = await db.tray.create({
      data: {
        tray_code: `${fixture}-second`,
        tray_type_id: fixture,
        warehouse_id: fixture,
        material_specification_id: specification.id,
        total_sheets: 10,
      },
    });
    const contenders = [tray, competitor];
    const proposals = await Promise.all(contenders.map((candidate) =>
      repo.suggestInbound(fixture, { tray_id: candidate.id }),
    ));
    expect(proposals.map((proposal) => proposal.from_location_id)).toEqual([port.id, port.id]);
    const placements = await Promise.allSettled(
      proposals.map((proposal) =>
        repo.setInboundHandoff(fixture, proposal.tray_id, proposal.tower_id, undefined, proposal.from_location_id),
      ),
    );
    expect(
      placements.filter((placement) => placement.status === 'fulfilled'),
    ).toHaveLength(1);
    const winner =
      contenders[
        placements.findIndex((placement) => placement.status === 'fulfilled')
      ]!;
    await repo.setInboundHandoff(fixture, winner.id, null);
    await repo.setInboundHandoff(fixture, tray.id, tower.id);
    expect(
      await db.tray.findUniqueOrThrow({ where: { id: tray.id } }),
    ).toMatchObject({
      location_id: null,
      handoff_location_id: port.id,
    });
    expect(
      await db.location.findUniqueOrThrow({ where: { id: port.id } }),
    ).toMatchObject({ is_occupied: true });
    await expect(
      repo.setInboundHandoff(fixture, competitor.id, tower.id),
    ).rejects.toThrow('đang bận');
    await repo.setInboundHandoff(fixture, tray.id, null);
    expect(
      await db.location.findUniqueOrThrow({ where: { id: port.id } }),
    ).toMatchObject({ is_occupied: false });
    await expect(
      repo.confirm(fixture, tray.id, {
        job_type: 'INBOUND',
        handoff_location_id: port.id,
      }),
    ).rejects.toThrow('Khay không còn chờ tại cổng');
    await repo.setInboundHandoff(fixture, tray.id, tower.id);

    const inbound = {
      request_id: randomUUID(),
      job_type: 'INBOUND' as const,
      handoff_location_id: port.id,
    };
    const [first, replay] = await Promise.all([
      repo.confirm(fixture, tray.id, inbound),
      repo.confirm(fixture, tray.id, inbound),
    ]);
    expect(first.job.id).toEqual(replay.job.id);
    expect(first.job).toMatchObject({
      status: 'COMPLETED',
      from_location_id: port.id,
    });
    expect(
      await db.location.findUniqueOrThrow({ where: { id: port.id } }),
    ).toMatchObject({ is_occupied: false });
    await expect(
      map.saveZones(fixture, {
        zones: [
          {
            id: slot.zone_id,
            tower_id: tower.id,
            code: slot.code,
            name: slot.code,
            zone_type_id: handoffType.id,
            node_ids: [slot.node_id],
          },
          {
            id: port.zone_id,
            tower_id: tower.id,
            code: port.code,
            name: port.code,
            zone_type_id: handoffType.id,
            node_ids: [port.node_id],
          },
        ],
      }),
    ).rejects.toThrow('Không thể bỏ vị trí đang có khay');
    expect(
      await db.location.findUniqueOrThrow({ where: { id: slot.id } }),
    ).toMatchObject({ location_type: 'STORAGE' });
    expect(
      await db.location.findUnique({ where: { id: slot.id } }),
    ).toMatchObject({ is_occupied: true });
    expect(await db.tray.findUnique({ where: { id: tray.id } })).toMatchObject({
      location_id: slot.id,
      handoff_location_id: null,
      total_sheets: 10,
    });

    await expect(repo.suggestOutbound(fixture, { tray_id: tray.id })).resolves.toMatchObject({
      tray_id: tray.id,
      location_id: slot.id,
      can_execute: true,
    });
    const outbound = {
      request_id: randomUUID(),
      job_type: 'OUTBOUND' as const,
      location_id: slot.id,
    };
    await repo.setInboundHandoff(fixture, competitor.id, tower.id);
    await expect(repo.suggestOutbound(fixture, { tray_id: tray.id })).rejects.toThrow('Cổng chung đang bận');
    await expect(repo.recommendOutbound(fixture, {
      material_specification_id: specification.id, quantity: 10, mode: 'FEWEST',
    })).resolves.toMatchObject({
      items: [], stored_sheets: 10, available_sheets: 0, busy_port_sheets: 10,
    });
    await expect(repo.startOutbound(fixture, tray.id, outbound)).rejects.toThrow('Cổng chung đang bận');
    await repo.setInboundHandoff(fixture, competitor.id, null);
    const abandoned = { ...outbound, request_id: randomUUID() };
    await repo.startOutbound(fixture, tray.id, abandoned);
    await jobList.cancel(fixture, abandoned.request_id);
    await expect(repo.confirm(fixture, tray.id, abandoned)).rejects.toThrow('không ở trạng thái');

    const [started, startedAgain] = await Promise.all([
      repo.startOutbound(fixture, tray.id, outbound),
      repo.startOutbound(fixture, tray.id, outbound),
    ]);
    expect(started.job.status).toBe('RUNNING');
    expect(started.job.id).toBe(startedAgain.job.id);
    await expect(repo.recommendOutbound(fixture, {
      material_specification_id: specification.id, quantity: 10, mode: 'FEWEST',
    })).resolves.toMatchObject({
      items: [], stored_sheets: 10, available_sheets: 0, reserved_sheets: 10,
    });
    expect(await db.tray.findUniqueOrThrow({ where: { id: tray.id } })).toMatchObject({
      location_id: slot.id, total_sheets: 10,
    });
    expect(await db.location.findUniqueOrThrow({ where: { id: port.id } })).toMatchObject({ is_occupied: false });
    await expect(repo.setInboundHandoff(fixture, competitor.id, tower.id)).rejects.toThrow('đang bận');
    await expect(repo.confirm(fixture, tray.id, outbound)).rejects.toThrow('chưa được ghi nhận đã tới cổng');
    await repo.markOutboundAtPort(fixture, started.job.id);
    await repo.markOutboundAtPort(fixture, started.job.id);
    expect(await db.location.findUniqueOrThrow({ where: { id: port.id } })).toMatchObject({ is_occupied: true });
    expect(await db.job.findUniqueOrThrow({ where: { id: started.job.id } })).toMatchObject({ status: 'RUNNING' });
    expect(await db.tray.findUniqueOrThrow({ where: { id: tray.id } })).toMatchObject({
      location_id: null, handoff_location_id: port.id, status: 'IN_TRANSIT', total_sheets: 10,
    });
    expect(await db.location.findUniqueOrThrow({ where: { id: slot.id } })).toMatchObject({ is_occupied: false });
    await expect(jobList.cancel(fixture, started.job.id)).rejects.toThrow('khay đã ở cổng');
    const [completed, completedAgain] = await Promise.all([
      repo.confirm(fixture, tray.id, outbound),
      repo.confirm(fixture, tray.id, outbound),
    ]);
    expect(completed.job.status).toBe('COMPLETED');
    expect(completed.job.id).toBe(completedAgain.job.id);
    expect(await db.location.findUniqueOrThrow({ where: { id: port.id } })).toMatchObject({ is_occupied: false });
    await repo.setInboundHandoff(fixture, competitor.id, tower.id);
    await repo.setInboundHandoff(fixture, competitor.id, null);
    expect(
      await db.location.findUnique({ where: { id: slot.id } }),
    ).toMatchObject({ is_occupied: false });
    const final = await db.tray.findUniqueOrThrow({ where: { id: tray.id } });
    expect(final).toMatchObject({ location_id: null, total_sheets: 0 });
    expect(Number(final.current_weight_kg)).toBe(0);
    expect(await db.tray_movement.count({ where: { tray_id: tray.id } })).toBe(
      2,
    );
    expect(
      await db.tray_stock_transaction.count({ where: { tray_id: tray.id } }),
    ).toBe(1);
    expect((await jobList.list(fixture, '', 1, 20, 'INBOUND')).total).toBe(1);
    const jobs = await jobList.list(fixture, tray.tray_code, 1, 1);
    expect(jobs.total).toBe(3);
    expect(jobs.data).toHaveLength(1);
    expect(jobs.data[0]).toMatchObject({
      job_type: 'OUTBOUND',
      tray: { tray_code: tray.tray_code },
      from_location: { code: slot.code },
    });
    expect(await jobList.list(randomUUID(), tray.tray_code, 1, 20)).toEqual({
      data: [],
      total: 0,
    });

    const deep = await position('A2', 3, 'STORAGE', storageType.id);
    await db.tray.update({ where: { id: tray.id }, data: { location_id: slot.id, status: 'IDLE', total_sheets: 50 } });
    await db.tray.update({ where: { id: competitor.id }, data: { location_id: deep.id, total_sheets: 55 } });
    await db.location.updateMany({ where: { id: { in: [slot.id, deep.id] } }, data: { is_occupied: true } });

    const outboundCriteria = { material_specification_id: specification.id, quantity: 100, mode: 'FEWEST' as const };
    const recommended = await repo.recommendOutbound(fixture, outboundCriteria);
    expect(recommended).toMatchObject({ total_sheets: 105, excess_sheets: 5 });
    expect(recommended.items.map((item) => item.id)).toEqual([tray.id, competitor.id]);

    const batch = {
      ...outboundCriteria, request_id: randomUUID(),
      tray_ids: recommended.items.map((item) => item.id), total_sheets: recommended.total_sheets,
    };
    await expect(repo.startOutboundBatch(fixture, { ...batch, total_sheets: 106 })).rejects.toThrow('Đề xuất đã thay đổi');
    const [batchJobs, replayedBatch] = await Promise.all([
      repo.startOutboundBatch(fixture, batch), repo.startOutboundBatch(fixture, batch),
    ]);
    expect(batchJobs.map(({ id }) => id)).toEqual(replayedBatch.map(({ id }) => id));
    expect(batchJobs.map(({ status }) => status)).toEqual(['RUNNING', 'PENDING']);
    await expect(repo.startOutboundBatch(fixture, { ...batch, request_id: randomUUID() }))
      .rejects.toThrow('Đề xuất đã thay đổi');
    await expect(repo.startOutbound(fixture, competitor.id, { request_id: batchJobs[1].id }))
      .rejects.toThrow('hoàn tất lệnh trước');
    await expect(repo.startOutbound(fixture, competitor.id, {})).rejects.toThrow('job chưa hoàn tất');
    await repo.markOutboundAtPort(fixture, batchJobs[0].id);
    await service.confirm(fixture, tray.id, { job_type: 'OUTBOUND', request_id: batchJobs[0].id });
    const next = await db.job.findUniqueOrThrow({ where: { id: batchJobs[1].id } });
    expect(next).toMatchObject({ id: batchJobs[1].id, status: 'RUNNING', from_location_id: slot.id });
    await repo.markOutboundAtPort(fixture, batchJobs[1].id);
    await repo.confirm(fixture, competitor.id, { job_type: 'OUTBOUND', request_id: batchJobs[1].id });
    const stockTransactions = await db.tray_stock_transaction.findMany({
      where: { job_id: { in: batchJobs.map(({ id }) => id) } },
    });
    expect(stockTransactions.map(({ delta_sheets }) => delta_sheets).sort()).toEqual([-50, -55]);
    await expect(repo.startNextOutboundInBatch(fixture, batch.request_id)).resolves.toBeNull();

    const buffer = await position('B1', 4, 'BUFFER', storageType.id);
    await db.tray.update({ where: { id: tray.id }, data: { location_id: slot.id, status: 'IDLE', total_sheets: 50 } });
    await db.tray.update({ where: { id: competitor.id }, data: { location_id: deep.id, status: 'IDLE', total_sheets: 55 } });
    await db.location.updateMany({ where: { id: { in: [slot.id, deep.id] } }, data: { is_occupied: true } });
    const inner = await repo.startOutbound(fixture, competitor.id, { location_id: deep.id });
    const onLocationUpdated = vi.fn();
    events.on('location.status.updated', onLocationUpdated);
    await service.markOutboundAtPort(fixture, inner.job.id);
    events.off('location.status.updated', onLocationUpdated);
    for (const [locationId, isOccupied] of [[deep.id, false], [buffer.id, true], [port.id, true]] as const) {
      expect(onLocationUpdated).toHaveBeenCalledWith(expect.objectContaining({
        location_id: locationId, is_occupied: isOccupied,
      }));
    }
    expect(await db.tray.findUniqueOrThrow({ where: { id: competitor.id } })).toMatchObject({
      location_id: null, handoff_location_id: port.id, total_sheets: 55,
    });
    expect(await db.tray.findUniqueOrThrow({ where: { id: tray.id } })).toMatchObject({ location_id: buffer.id });
    expect(await db.location.findUniqueOrThrow({ where: { id: deep.id } })).toMatchObject({ is_occupied: false });
    expect(await db.location.findUniqueOrThrow({ where: { id: port.id } })).toMatchObject({ is_occupied: true });
    expect(await db.tray_stock_transaction.count({ where: { job_id: inner.job.id } })).toBe(0);
    await expect(repo.setInboundHandoff(fixture, competitor.id, null)).rejects.toThrow('Khay đang ở cổng xuất');
    await repo.confirm(fixture, competitor.id, { request_id: inner.job.id, job_type: 'OUTBOUND', location_id: deep.id });
    expect(await db.tray.findUniqueOrThrow({ where: { id: tray.id } })).toMatchObject({ location_id: slot.id });
    expect(await db.tray.findUniqueOrThrow({ where: { id: competitor.id } })).toMatchObject({
      handoff_location_id: null, status: 'COMPLETED', total_sheets: 0,
    });

    const secondTower = await db.tower.create({ data: {
      warehouse_id: fixture, code: 'T2', name: 'Tower 2', status: 'ACTIVE', tower_order: 1,
    } });
    const secondPort = await position('P2', 2, 'HANDOFF', handoffType.id, secondTower.id);
    const secondSlot = await position('A3', 1, 'STORAGE', storageType.id, secondTower.id);
    const thirdSlot = await position('A4', 1, 'STORAGE', storageType.id, secondTower.id, 2);
    const fourthSlot = await position('A5', 1, 'STORAGE', storageType.id, secondTower.id, 3);
    await db.tray.update({ where: { id: competitor.id }, data: {
      location_id: secondSlot.id, status: 'IDLE', total_sheets: 55,
    } });
    const thirdTray = await db.tray.create({ data: {
      warehouse_id: fixture, tray_type_id: fixture, material_specification_id: specification.id,
      tray_code: `${fixture}-third`, location_id: thirdSlot.id, total_sheets: 2,
    } });
    const fourthTray = await db.tray.create({ data: {
      warehouse_id: fixture, tray_type_id: fixture, material_specification_id: specification.id,
      tray_code: `${fixture}-fourth`, location_id: fourthSlot.id, total_sheets: 1,
    } });
    await db.location.updateMany({
      where: { id: { in: [secondSlot.id, thirdSlot.id, fourthSlot.id] } }, data: { is_occupied: true },
    });

    const [usingFirstPort, waiting] = await repo.startOutboundBatch(fixture, {
      ...batch, request_id: randomUUID(),
    });
    const [usingSecondPort, nextAtSamePort] = await repo.startOutboundBatch(fixture, {
      ...outboundCriteria, request_id: randomUUID(), quantity: 3,
      tray_ids: [thirdTray.id, fourthTray.id], total_sheets: 3,
    });
    expect(usingFirstPort).toMatchObject({ status: 'RUNNING', to_location_id: port.id });
    expect(usingSecondPort).toMatchObject({ status: 'RUNNING', to_location_id: secondPort.id });
    await service.markOutboundAtPort(fixture, usingFirstPort.id);
    await service.confirm(fixture, tray.id, { request_id: usingFirstPort.id, job_type: 'OUTBOUND' });
    expect(await db.job.findUniqueOrThrow({ where: { id: waiting.id } })).toMatchObject({ status: 'PENDING' });

    const onJobUpdated = vi.fn();
    events.on('job.status.updated', onJobUpdated);
    await service.markOutboundAtPort(fixture, usingSecondPort.id);
    const releaseSecondPort = () => service.confirm(fixture, thirdTray.id, {
      request_id: usingSecondPort.id, job_type: 'OUTBOUND',
    });
    const generalQueue = vi.spyOn(service, 'resumeOutboundQueue').mockResolvedValue(undefined);
    await Promise.all([releaseSecondPort(), releaseSecondPort()]);
    generalQueue.mockRestore();
    expect(await db.job.findUniqueOrThrow({ where: { id: nextAtSamePort.id } })).toMatchObject({
      status: 'RUNNING', to_location_id: secondPort.id,
    });
    expect(await db.job.findUniqueOrThrow({ where: { id: waiting.id } })).toMatchObject({ status: 'PENDING' });
    expect(onJobUpdated.mock.calls.filter(([job]) => job.id === nextAtSamePort.id)).toEqual([
      [expect.objectContaining({ status: 'RUNNING' })],
    ]);
    await service.resumeOutboundQueue(fixture);
    expect(await db.job.findUniqueOrThrow({ where: { id: waiting.id } })).toMatchObject({ status: 'PENDING' });
    await service.markOutboundAtPort(fixture, nextAtSamePort.id);
    await service.confirm(fixture, fourthTray.id, { request_id: nextAtSamePort.id, job_type: 'OUTBOUND' });
    events.off('job.status.updated', onJobUpdated);
    expect(await db.job.findUniqueOrThrow({ where: { id: waiting.id } })).toMatchObject({
      status: 'RUNNING', to_location_id: secondPort.id,
    });
    expect(onJobUpdated.mock.calls.filter(([job]) => job.id === waiting.id)).toEqual([
      [expect.objectContaining({ status: 'RUNNING' })],
    ]);

    await db.tray.update({ where: { id: thirdTray.id }, data: {
      status: 'IDLE', location_id: thirdSlot.id, total_sheets: 1,
    } });
    await db.location.update({ where: { id: thirdSlot.id }, data: { is_occupied: true } });
    const afterCancel = await db.job.create({ data: {
      code: `queued-${fixture}`, warehouse_id: fixture, tray_id: thirdTray.id,
      job_type: 'OUTBOUND', status: 'PENDING', outbound_batch_id: randomUUID(), outbound_batch_position: 0,
    } });
    await new JobService(jobList, events, service).cancel(fixture, waiting.id);
    expect(await db.job.findUniqueOrThrow({ where: { id: afterCancel.id } })).toMatchObject({
      status: 'RUNNING', to_location_id: secondPort.id,
    });
  }, 30000);
});

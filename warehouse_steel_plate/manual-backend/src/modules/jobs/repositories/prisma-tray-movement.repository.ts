import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../../database/prisma.service.js';
import { Prisma } from '../../../generated/prisma-client/index.js';
import type {
  ConfirmTrayMovementDto,
  RecommendOutboundDto,
  StartOutboundDto,
  StartOutboundBatchDto,
  SuggestInboundDto,
  SuggestOutboundDto,
} from '../dto/tray-movement.dto.js';
import {
  buildPushBackSteps,
  buildTowerLanes,
  findOptimalPutawayPlan,
  planOutboundForTray,
  trayGrossWeight,
  type MovementStep,
  type PlannerSlot,
  type PlannerTower,
  type PlannerTray,
  type TowerLane,
} from '../services/double-deep-planner.js';
import { selectOutboundTrays } from '../services/outbound-recommendation.js';

export interface LocationStatusUpdate {
  warehouse_id: string;
  location_id: string;
  code: string;
  name: string | null;
  status: number;
  is_occupied: boolean;
}

type DbClient = PrismaService | Prisma.TransactionClient;

@Injectable()
export class PrismaTrayMovementRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private mapTray(raw: {
    id: string;
    tray_code: string;
    location_id: string | null;
    status: string;
    material_specification_id: string;
    total_sheets?: number | null;
    current_weight_kg: unknown;
    updated_at: Date | null;
    tray_type?: { tare_weight_kg: unknown } | null;
    material_specification?: {
      material?: {
        is_frequently_used?: boolean | null;
        storage_duration_days?: number | null;
      } | null;
    } | null;
  }): PlannerTray {
    return {
      id: raw.id,
      tray_code: raw.tray_code,
      location_id: raw.location_id,
      status: raw.status,
      material_specification_id: raw.material_specification_id,
      total_sheets:
        raw.total_sheets !== undefined ? Number(raw.total_sheets ?? 0) : undefined,
      current_weight_kg: Number(raw.current_weight_kg ?? 0),
      tare_weight_kg: Number(raw.tray_type?.tare_weight_kg ?? 0),
      is_frequently_used: Boolean(
        raw.material_specification?.material?.is_frequently_used,
      ),
      storage_duration_days:
        raw.material_specification?.material?.storage_duration_days ?? null,
      updated_at: raw.updated_at ?? null,
    };
  }

  private async loadWarehousePlannerState(db: DbClient, warehouseId: string, ownJobId?: string, batchId?: string): Promise<{
    towers: PlannerTower[];
    slots: PlannerSlot[];
    managedSlots: PlannerSlot[];
    bufferSlotsByTower: Map<string, PlannerSlot[]>;
    inboundPorts: PlannerSlot[];
    outboundPortByTower: Map<string, PlannerSlot>;
    lanes: TowerLane[];
    reservedTrayIds: Set<string>;
    reservedLocationIds: Set<string>;
  }> {
    const [rawTowers, rawLocations, activeJobs] = await Promise.all([
      db.tower.findMany({
        where: { warehouse_id: warehouseId, is_deleted: false },
        orderBy: [{ tower_order: 'asc' }, { created_at: 'asc' }, { id: 'asc' }],
        include: {
          nodes: {
            where: { is_deleted: false, point_type: 'LIFTER' },
            select: { x: true },
            take: 1,
          },
        },
      }),
      db.location.findMany({
        where: {
          warehouse_id: warehouseId,
          is_deleted: false,
          location_type: { in: ['STORAGE', 'TEMPORARY', 'BUFFER', 'HANDOFF'] },
          OR: [
            {
              location_scope: 'TOWER',
              tower: { warehouse_id: warehouseId, is_deleted: false },
            },
            { location_scope: 'FLOOR' },
          ],
        },
        include: {
          node: { select: { x: true } },
          zone: {
            select: {
              zone_type: { select: { code: true } },
            },
          },
          tray: {
            include: {
              tray_type: { select: { tare_weight_kg: true } },
              material_specification: {
                include: {
                  material: {
                    select: {
                      is_frequently_used: true,
                      storage_duration_days: true,
                    },
                  },
                },
              },
            },
          },
        },
        orderBy: [{ code: 'asc' }, { id: 'asc' }],
      }),
      db.job.findMany({
        where: {
          warehouse_id: warehouseId,
          ...(ownJobId && { id: { not: ownJobId } }),
          status: { in: ['PENDING', 'RUNNING'] },
          ...(batchId && { OR: [
            { outbound_batch_id: null },
            { outbound_batch_id: { not: batchId } },
            { status: 'RUNNING' },
          ] }),
        },
        select: {
          tray_id: true,
          from_location_id: true,
          to_location_id: true,
          outbound_steps: true,
        },
      }),
    ]);

    const reservedTrayIds = new Set<string>();
    const reservedLocationIds = new Set<string>();
    for (const j of activeJobs) {
      if (j.tray_id) reservedTrayIds.add(j.tray_id);
      if (j.from_location_id) reservedLocationIds.add(j.from_location_id);
      if (j.to_location_id) reservedLocationIds.add(j.to_location_id);
      for (const step of this.outboundSteps(j.outbound_steps)) {
        reservedTrayIds.add(step.tray_id);
        if (step.from_location_id) reservedLocationIds.add(step.from_location_id);
        if (step.to_location_id) reservedLocationIds.add(step.to_location_id);
      }
    }

    const towerWeightMap = new Map<string, number>();
    const slots: PlannerSlot[] = [];
    const managedSlots: PlannerSlot[] = [];
    const bufferSlotsByTower = new Map<string, PlannerSlot[]>();
    const inboundPorts: PlannerSlot[] = [];
    const outboundPortByTower = new Map<string, PlannerSlot>();

    for (const loc of rawLocations) {
      const mappedTray = loc.tray ? this.mapTray(loc.tray) : null;
      const zoneTypeCode = loc.zone?.zone_type?.code?.trim().toUpperCase() ?? null;
      const slot: PlannerSlot = {
        id: loc.id,
        code: loc.code,
        name: loc.name ?? loc.code,
        warehouse_id: loc.warehouse_id,
        location_scope: loc.location_scope,
        location_type: loc.location_type,
        zone_type_code: zoneTypeCode,
        tower_id: loc.tower_id,
        side_code: loc.side_code,
        level_number: loc.level_number,
        lane_code: loc.lane_code,
        depth_index: loc.depth_index,
        handoff_direction: loc.handoff_direction,
        x: loc.node?.x ?? 0,
        status: loc.status,
        is_occupied: loc.is_occupied,
        is_reserved:
          reservedLocationIds.has(loc.id) ||
          Boolean(mappedTray && reservedTrayIds.has(mappedTray.id)),
        tray: mappedTray,
      };

      if (loc.location_type === 'HANDOFF') {
        if (loc.tower_id && loc.status === 1) {
          const handoffDir = (
            loc.handoff_direction ||
            zoneTypeCode ||
            'INOUT'
          )
            .trim()
            .toUpperCase();
          const isInboundCapable =
            handoffDir === 'INOUT' || handoffDir === 'INBOUND';
          const isOutboundCapable =
            handoffDir === 'INOUT' || handoffDir === 'OUTBOUND';
          if (isInboundCapable) {
            inboundPorts.push(slot);
          }
          if (isOutboundCapable && !outboundPortByTower.has(loc.tower_id)) {
            outboundPortByTower.set(loc.tower_id, slot);
          }
        }
        continue;
      }

      managedSlots.push(slot);

      if (loc.location_type === 'BUFFER') {
        if (loc.tower_id) {
          const list = bufferSlotsByTower.get(loc.tower_id) ?? [];
          list.push(slot);
          bufferSlotsByTower.set(loc.tower_id, list);
        }
        continue;
      }

      if (mappedTray && loc.tower_id) {
        const prev = towerWeightMap.get(loc.tower_id) ?? 0;
        towerWeightMap.set(loc.tower_id, prev + trayGrossWeight(mappedTray));
      }
      slots.push(slot);
    }

    const towers: PlannerTower[] = rawTowers.map((t, index) => ({
      id: t.id,
      code: t.code,
      name: t.name,
      tower_order: t.tower_order ?? index + 1,
      status: t.status,
      max_capacity_kg: t.max_capacity_kg != null ? Number(t.max_capacity_kg) : null,
      lifter_x: t.nodes[0]?.x ?? null,
      current_weight_kg: towerWeightMap.get(t.id) ?? 0,
    }));

    const lanes = buildTowerLanes(towers, slots);
    return {
      towers,
      slots,
      managedSlots,
      bufferSlotsByTower,
      inboundPorts,
      outboundPortByTower,
      lanes,
      reservedTrayIds,
      reservedLocationIds,
    };
  }

  private outboundSteps(value: Prisma.JsonValue | undefined): MovementStep[] {
    return Array.isArray(value) ? value as unknown as MovementStep[] : [];
  }

  private assertOutboundPort(source: PlannerSlot, port: PlannerSlot | null, completing = false) {
    if (source.location_scope === 'TOWER' && !port) {
      throw new BadRequestException('Tháp chưa có cổng xuất (HANDOFF) khả dụng.');
    }
    if (port && ((!completing && port.is_occupied) || port.tray || port.is_reserved)) {
      throw new ConflictException('Cổng chung đang bận. Vui lòng thử lại khi cổng trống.');
    }
    if (completing && port && !port.is_occupied) {
      throw new ConflictException('Khay chưa được ghi nhận đã tới cổng xuất.');
    }
  }

  private outboundArrivalStepCount(steps: MovementStep[]) {
    let count = steps.findIndex((step) => step.kind === 'OUTBOUND') + 1;
    // The hook pulls the rear tray forward as the near tray leaves the lane.
    while (count > 0 && steps[count]?.kind === 'PULL_FORWARD') count++;
    return count;
  }

  private async moveWithinTower(tx: Prisma.TransactionClient, warehouseId: string, step: MovementStep, username?: string) {
    const updated = await tx.tray.updateMany({
      where: {
        id: step.tray_id, warehouse_id: warehouseId, location_id: step.from_location_id, status: 'IDLE',
      },
      data: { location_id: step.to_location_id, updated_by: username },
    });
    if (updated.count !== 1) throw new ConflictException('Vị trí hoặc khay vừa thay đổi. Vui lòng kiểm tra lại.');
  }

  private async writeOccupancies(
    tx: Prisma.TransactionClient,
    warehouseId: string,
    occupied: Map<string, boolean>,
    slots: ReadonlyMap<string, Pick<LocationStatusUpdate, 'code' | 'name' | 'status'>>,
  ): Promise<LocationStatusUpdate[]> {
    const updates: LocationStatusUpdate[] = [];
    for (const [id, isOccupied] of occupied) {
      const slot = slots.get(id);
      if (!slot) throw new ConflictException('Vị trí di chuyển hiện không khả dụng.');
      const result = await tx.location.updateMany({
        where: { id, is_deleted: false, status: slot.status },
        data: { is_occupied: isOccupied },
      });
      if (result.count !== 1) throw new ConflictException('Vị trí hoặc khay vừa thay đổi. Vui lòng kiểm tra lại.');
      updates.push({
        warehouse_id: warehouseId, location_id: id, code: slot.code, name: slot.name,
        status: slot.status, is_occupied: isOccupied,
      });
    }
    return updates;
  }

  async markOutboundAtPort(warehouseId: string, jobId: string, username?: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockWarehouse(tx, warehouseId);
      const job = await tx.job.findFirst({ where: { id: jobId, warehouse_id: warehouseId, job_type: 'OUTBOUND' } });
      if (!job) throw new NotFoundException('Không tìm thấy job xuất trong kho.');
      const steps = this.outboundSteps(job.outbound_steps);
      if (job.status !== 'RUNNING' || !job.to_location_id || !job.tray_id || !steps.some(
        (step) => step.kind === 'OUTBOUND' && step.tray_id === job.tray_id && step.to_location_id === job.to_location_id,
      )) {
        throw new ConflictException('Job xuất chưa giữ cổng hoặc không ở trạng thái đang thực hiện.');
      }
      const port = await tx.location.findFirst({
        where: { id: job.to_location_id, warehouse_id: warehouseId, location_type: 'HANDOFF', is_deleted: false, status: 1 },
        include: { tray: { select: { id: true } }, waiting_tray: { select: { id: true } } },
      });
      if (!port || port.tray || (port.waiting_tray && port.waiting_tray.id !== job.tray_id)) {
        throw new ConflictException('Cổng xuất không khả dụng hoặc đang có khay khác.');
      }
      const portUpdate = { warehouse_id: warehouseId, location_id: port.id, code: port.code, name: port.name, status: port.status, is_occupied: true };
      if (port.waiting_tray?.id === job.tray_id && port.is_occupied) {
        return { port: portUpdate, locations: [] };
      }

      const arrivalSteps = steps.slice(0, this.outboundArrivalStepCount(steps));
      const occupied = new Map<string, boolean>();
      for (const step of arrivalSteps) {
        if (!step.from_location_id || !step.to_location_id) {
          throw new ConflictException('Kế hoạch xuất thiếu vị trí di chuyển.');
        }
        if (step.kind === 'OUTBOUND') {
          const moved = await tx.tray.updateMany({
            where: {
              id: step.tray_id, warehouse_id: warehouseId, location_id: step.from_location_id,
              handoff_location_id: null, status: 'IDLE', is_deleted: false,
            },
            data: {
              location_id: null, handoff_location_id: port.id, status: 'IN_TRANSIT', updated_by: username,
            },
          });
          if (moved.count !== 1) throw new ConflictException('Khay xuất không còn ở vị trí đã lập kế hoạch.');
        } else {
          await this.moveWithinTower(tx, warehouseId, step, username);
        }
        occupied.set(step.from_location_id, false);
        occupied.set(step.to_location_id, true);
      }
      const locations = await tx.location.findMany({
        where: { id: { in: [...occupied.keys()] }, warehouse_id: warehouseId, is_deleted: false, status: 1 },
        select: { id: true, code: true, name: true, status: true },
      });
      return {
        port: portUpdate,
        locations: await this.writeOccupancies(tx, warehouseId, occupied, new Map(locations.map((loc) => [loc.id, loc]))),
      };
    });
  }

  private async loadTrayForPlanner(
    db: DbClient,
    warehouseId: string,
    trayId: string,
  ): Promise<
    PlannerTray & { total_sheets: number; max_sheets_per_tray: number | null; handoff_location_id: string | null }
  > {
    const raw = await db.tray.findFirst({
      where: { id: trayId, warehouse_id: warehouseId, is_deleted: false },
      include: {
        tray_type: { select: { tare_weight_kg: true } },
        material_specification: {
          include: {
            material: {
              select: {
                is_frequently_used: true,
                storage_duration_days: true,
              },
            },
          },
        },
      },
    });
    if (!raw) throw new NotFoundException('Không tìm thấy khay trong kho');
    return {
      ...this.mapTray(raw),
      handoff_location_id: raw.handoff_location_id ?? null,
      total_sheets: Number(raw.total_sheets ?? 0),
      max_sheets_per_tray:
        raw.material_specification?.max_sheets_per_tray ?? null,
    };
  }

  private assertTrayEligibleForInbound(tray: {
    total_sheets: number;
    max_sheets_per_tray: number | null;
  }): void {
    if (!Number.isInteger(tray.total_sheets) || tray.total_sheets < 1) {
      throw new BadRequestException(
        'Khay phải có ít nhất 1 tấm hàng mới được nhập vào tháp',
      );
    }
    if (
      tray.max_sheets_per_tray !== null &&
      tray.total_sheets > tray.max_sheets_per_tray
    ) {
      throw new BadRequestException(
        `Số tấm trên khay (${tray.total_sheets}) vượt quá định mức tối đa của quy cách vật tư (${tray.max_sheets_per_tray} tấm/khay)`,
      );
    }
  }

  private async lockTower(
    tx: Prisma.TransactionClient,
    warehouseId: string,
    towerId: string,
  ): Promise<void> {
    if (typeof tx.$queryRaw !== 'function') return;
    await tx.$queryRaw`
      SELECT id
      FROM towers
      WHERE id = ${towerId}
        AND warehouse_id = ${warehouseId}
        AND is_deleted = false
      FOR UPDATE
    `;
  }

  private async lockWarehouse(tx: Prisma.TransactionClient, warehouseId: string) {
    if (typeof tx.$queryRaw !== 'function') return;
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM warehouses WHERE id = ${warehouseId} AND NOT is_deleted FOR UPDATE
    `;
    if (!rows.length) throw new NotFoundException('Không tìm thấy kho');
  }

  private selectInboundPort(ports: PlannerSlot[], towerId: string, stagedPortId: string | null, towerLabel = 'tháp') {
    const towerPorts = ports.filter((port) => port.tower_id === towerId);
    if (!towerPorts.length) {
      throw new BadRequestException(`${towerLabel} chưa được cấu hình cổng nhập.`);
    }
    const port = stagedPortId
      ? towerPorts.find((entry) => entry.id === stagedPortId && !entry.is_reserved)
      : towerPorts.find((entry) => !entry.is_occupied && !entry.tray && !entry.is_reserved);
    if (!port) {
      throw new ConflictException(stagedPortId
        ? 'Khay đang chờ tại cổng khác hoặc cổng hiện không khả dụng.'
        : `Cổng nhập của ${towerLabel} đang bận. Vui lòng thử lại khi cổng trống.`);
    }
    return port;
  }

  private planInbound(
    lanes: TowerLane[],
    ports: PlannerSlot[],
    tray: PlannerTray & { handoff_location_id: string | null },
    requestedTowerId?: string,
  ) {
    const stagedPortId = tray.handoff_location_id;
    const stagedTowerId = stagedPortId ? ports.find((port) => port.id === stagedPortId)?.tower_id : null;
    if (stagedPortId && (!stagedTowerId || (requestedTowerId && stagedTowerId !== requestedTowerId))) {
      throw new ConflictException('Khay đang chờ tại cổng khác hoặc cổng hiện không khả dụng.');
    }

    const towerId = stagedTowerId ?? requestedTowerId;
    const plan = findOptimalPutawayPlan(lanes, tray, { sameTowerId: towerId });
    if (!plan) {
      throw new ConflictException(towerId
        ? 'Module không còn vị trí lưu trữ phù hợp (đầy, đang bảo trì hoặc vượt tải trọng).'
        : 'Kho không còn vị trí lưu trữ phù hợp cho khay này.');
    }

    const tower = plan.lane.tower;
    return {
      plan,
      inboundPort: this.selectInboundPort(ports, tower.id, stagedPortId, tower.name || tower.code),
    };
  }

  async setInboundHandoff(warehouseId: string, trayId: string, towerId: string | null, username?: string, expectedPortId?: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockWarehouse(tx, warehouseId);
      const tray = await this.loadTrayForPlanner(tx, warehouseId, trayId);
      if (tray.status === 'IN_TRANSIT' && tray.handoff_location_id) {
        throw new ConflictException('Khay đang ở cổng xuất. Vui lòng hoàn thành lệnh xuất.');
      }
      if (towerId === null && !tray.handoff_location_id) return null;

      let portId = tray.handoff_location_id;
      if (towerId !== null) {
        if (tray.status !== 'IDLE' || tray.location_id) {
          throw new ConflictException('Khay không sẵn sàng để đặt tại cổng nhập.');
        }
        this.assertTrayEligibleForInbound(tray);
        await this.lockTower(tx, warehouseId, towerId);
        const state = await this.loadWarehousePlannerState(tx, warehouseId);
        if (!state.towers.some((tower) => tower.id === towerId && tower.status !== 'INACTIVE')) {
          throw new ConflictException('Tháp không khả dụng.');
        }
        if (state.reservedTrayIds.has(trayId)) {
          throw new ConflictException('Khay đang có job chưa hoàn tất.');
        }
        if (expectedPortId) {
          const { inboundPort } = this.planInbound(state.lanes, state.inboundPorts, tray);
          if (inboundPort.tower_id !== towerId || inboundPort.id !== expectedPortId) {
            throw new ConflictException('Cổng nhập đề xuất đã thay đổi. Vui lòng kiểm tra lại vị trí thực tế của khay.');
          }
          portId = inboundPort.id;
        } else {
          portId = this.selectInboundPort(state.inboundPorts, towerId, portId).id;
        }
      }
      const port = await tx.location.findFirst({
        where: { id: portId!, warehouse_id: warehouseId, location_type: 'HANDOFF', is_deleted: false },
      });
      if (!port) throw new ConflictException('Không tìm thấy cổng đang giữ khay.');

      const placing = towerId !== null;
      if (placing && tray.handoff_location_id === port.id) return port;
      const updated = await tx.tray.updateMany({
        where: { id: trayId, warehouse_id: warehouseId, location_id: null, handoff_location_id: tray.handoff_location_id, is_deleted: false, ...(placing && { status: 'IDLE' }) },
        data: { handoff_location_id: placing ? port.id : null, updated_by: username },
      });
      const occupied = await tx.location.updateMany({
        where: { id: port.id, location_type: 'HANDOFF', is_deleted: false, is_occupied: !placing, ...(placing && { status: 1 }) },
        data: { is_occupied: placing },
      });
      if (updated.count !== 1 || occupied.count !== 1) {
        throw new ConflictException('Cổng hoặc khay vừa thay đổi. Vui lòng kiểm tra lại.');
      }
      return { ...port, is_occupied: placing };
    });
  }

  async suggestInbound(warehouseId: string, dto: SuggestInboundDto) {
    const tray = await this.loadTrayForPlanner(
      this.prisma,
      warehouseId,
      dto.tray_id,
    );
    if (tray.status !== 'IDLE' || tray.location_id !== null) {
      throw new ConflictException(
        'Khay không sẵn sàng hoặc đang nằm trong vị trí lưu trữ',
      );
    }
    this.assertTrayEligibleForInbound(tray);

    const { lanes, reservedTrayIds, inboundPorts } =
      await this.loadWarehousePlannerState(this.prisma, warehouseId);
    if (reservedTrayIds.has(tray.id)) {
      throw new ConflictException('Khay đang có job chưa hoàn tất');
    }

    const { plan, inboundPort } = this.planInbound(lanes, inboundPorts, tray, dto.tower_id);

    return {
      tray_id: tray.id,
      tray_code: tray.tray_code,
      from_location_id: inboundPort.id,
      from_location_code: inboundPort.code,
      location_id: plan.target_location.id,
      location_code: plan.target_location.code,
      tower_id: plan.lane.tower.id,
      tower_code: plan.lane.tower.code,
      tower_name: plan.lane.tower.name,
      level_number: plan.lane.level_number,
      side_code: plan.lane.side_code,
      reason_code: plan.reason_code,
      reason_text: plan.reason_text,
      steps: buildPushBackSteps(plan.lane, tray, inboundPort),
    };
  }

  async suggestOutbound(warehouseId: string, dto: SuggestOutboundDto) {
    const tray = await this.loadTrayForPlanner(
      this.prisma,
      warehouseId,
      dto.tray_id,
    );
    if (tray.status !== 'IDLE' || !tray.location_id) {
      throw new ConflictException(
        'Khay không sẵn sàng hoặc chưa nằm trong vị trí lưu trữ',
      );
    }

    const {
      slots,
      lanes,
      reservedTrayIds,
      bufferSlotsByTower,
      outboundPortByTower,
    } = await this.loadWarehousePlannerState(this.prisma, warehouseId);

    if (reservedTrayIds.has(tray.id)) {
      throw new ConflictException('Khay đang có job chưa hoàn tất');
    }
    const sourceSlot = slots.find((s) => s.id === tray.location_id);
    if (!sourceSlot) {
      throw new NotFoundException('Không tìm thấy vị trí hiện tại của khay');
    }
    if (dto.tower_id && sourceSlot.tower_id !== dto.tower_id) {
      throw new ConflictException('Khay này không nằm trong tháp đã chọn');
    }
    const outboundPort = sourceSlot.tower_id
      ? outboundPortByTower.get(sourceSlot.tower_id) ?? null
      : null;
    this.assertOutboundPort(sourceSlot, outboundPort);
    const bufferSlots = sourceSlot.tower_id
      ? bufferSlotsByTower.get(sourceSlot.tower_id) ?? []
      : [];
    const plan = planOutboundForTray(lanes, tray, sourceSlot, {
      outboundPort,
      bufferSlots,
    });

    return {
      tray_id: plan.tray.id,
      tray_code: plan.tray.tray_code,
      location_id: plan.source_location.id,
      location_code: plan.source_location.code,
      to_location_id: outboundPort?.id ?? null,
      to_location_code: outboundPort?.code ?? null,
      tower_code: plan.lane?.tower.code ?? null,
      level_number: plan.source_location.level_number,
      side_code: plan.source_location.side_code,
      slot_depth: plan.slot_depth,
      is_blocked: plan.is_blocked,
      can_execute: !plan.is_blocked || plan.steps.length > 0,
      blocking_tray_code: plan.blocking_tray?.tray_code ?? null,
      reshuffle_target_code: plan.reshuffle_target?.code ?? null,
      reason_text: plan.reason_text,
      steps: plan.steps,
    };
  }

  async listOutboundMaterials(warehouseId: string) {
    const trays = await this.prisma.tray.findMany({
      where: {
        warehouse_id: warehouseId, is_deleted: false, total_sheets: { gt: 0 },
        location: { is_deleted: false, location_type: 'STORAGE' },
      },
      distinct: ['material_specification_id'],
      select: { material_specification: { select: {
        id: true, thickness_mm: true,
        material: { select: {
          code: true, name: true, length_mm: true, width_mm: true,
          material_grade: { select: { code: true } },
        } },
      } } },
    });
    return trays.map(({ material_specification }) => material_specification);
  }

  async recommendOutbound(warehouseId: string, dto: RecommendOutboundDto, db: DbClient = this.prisma) {
    const { slots, lanes, towers, outboundPortByTower, bufferSlotsByTower } =
      await this.loadWarehousePlannerState(db, warehouseId);
    const towerById = new Map(towers.map((tower) => [tower.id, tower]));
    let storedSheets = 0;
    let reservedSheets = 0;
    let busyPortSheets = 0;
    const allCandidates: Array<{
      id: string;
      sheets: number;
      tray_code: string;
      location_code: string;
      tower_id: string | null;
      tower_code: string | null;
      tower_name: string;
      tower_order: number;
      port_code: string | null;
      slot_depth: 1 | 2;
      selectable: boolean;
      unavailable_reason: string | null;
      requires_tray_id: string | null;
    }> = [];

    const candidates = slots.flatMap((slot) => {
      const tray = slot.tray;
      if (!tray || tray.material_specification_id !== dto.material_specification_id ||
          !tray.total_sheets || slot.location_type !== 'STORAGE') return [];
      storedSheets += tray.total_sheets;
      const tower = slot.tower_id ? towerById.get(slot.tower_id) : undefined;
      const outboundPort = tower ? outboundPortByTower.get(tower.id) : undefined;
      const lane = lanes.find((entry) => entry.slots.some((s) => s.id === slot.id));
      const slotDepth: 1 | 2 = lane && lane.near.id !== slot.id ? 2 : 1;
      const baseInfo = {
        id: tray.id,
        sheets: tray.total_sheets,
        tray_code: tray.tray_code,
        location_code: slot.code,
        tower_id: tower?.id ?? null,
        tower_code: tower?.code ?? null,
        tower_name: tower?.name ?? 'Mặt sàn',
        tower_order: tower?.tower_order ?? Number.MAX_SAFE_INTEGER,
        port_code: outboundPort?.code ?? null,
        slot_depth: slotDepth,
      };

      if (slot.is_reserved) {
        reservedSheets += tray.total_sheets;
        allCandidates.push({
          ...baseInfo,
          selectable: false,
          unavailable_reason: 'Đang được giữ cho lệnh khác',
          requires_tray_id: null,
        });
        return [];
      }
      if (tray.status !== 'IDLE' || slot.status !== 1) {
        allCandidates.push({
          ...baseInfo,
          selectable: false,
          unavailable_reason: 'Khay hoặc ô đang bị khóa',
          requires_tray_id: null,
        });
        return [];
      }
      if (slot.tower_id && (!tower || tower.status === 'INACTIVE' || !outboundPort)) {
        allCandidates.push({
          ...baseInfo,
          selectable: false,
          unavailable_reason: 'Module đang bảo trì hoặc chưa có cổng xuất',
          requires_tray_id: null,
        });
        return [];
      }
      if (outboundPort && (outboundPort.is_reserved || outboundPort.is_occupied || outboundPort.tray)) {
        busyPortSheets += tray.total_sheets;
        allCandidates.push({
          ...baseInfo,
          selectable: false,
          unavailable_reason: 'Cổng xuất đang bận',
          requires_tray_id: null,
        });
        return [];
      }
      const plan = planOutboundForTray(lanes, tray, slot, {
        outboundPort, bufferSlots: tower ? bufferSlotsByTower.get(tower.id) : undefined,
      });
      let requires: string | undefined;
      if (!plan.steps.length) {
        const near = plan.lane?.near;
        if (plan.slot_depth !== 2 || !near?.tray?.total_sheets ||
            near.tray.material_specification_id !== dto.material_specification_id ||
            near.tray.status !== 'IDLE') {
          allCandidates.push({
            ...baseInfo,
            selectable: false,
            unavailable_reason: plan.reason_text || 'Không thể rút khay do bị chắn',
            requires_tray_id: null,
          });
          return [];
        }
        const nearPlan = planOutboundForTray(lanes, near.tray, near, { outboundPort });
        if (!nearPlan.steps.some((step) => step.kind === 'PULL_FORWARD' && step.tray_id === tray.id)) {
          allCandidates.push({
            ...baseInfo,
            selectable: false,
            unavailable_reason: plan.reason_text || 'Không thể rút khay do bị chắn',
            requires_tray_id: null,
          });
          return [];
        }
        requires = near.tray.id;
      }
      allCandidates.push({
        ...baseInfo,
        selectable: true,
        unavailable_reason: null,
        requires_tray_id: requires ?? null,
      });
      return [{
        id: tray.id, sheets: tray.total_sheets, tower: tower?.id ?? '', towerCode: tower?.code,
        order: tower?.tower_order ?? Number.MAX_SAFE_INTEGER, depth: plan.slot_depth ?? 1,
        requires,
        tray_code: tray.tray_code, location_code: slot.code,
        tower_name: tower?.name ?? 'Mặt sàn', port_code: outboundPort?.code ?? null,
      }];
    });
    allCandidates.sort((a, b) =>
      a.tower_order - b.tower_order ||
      (a.tower_code ?? '').localeCompare(b.tower_code ?? '', undefined, { numeric: true }) ||
      a.location_code.localeCompare(b.location_code, undefined, { numeric: true }),
    );
    const selected = selectOutboundTrays(candidates, dto.quantity, dto.mode);
    const totalSheets = selected.reduce((sum, tray) => sum + tray.sheets, 0);
    return {
      items: selected.map(({ id, sheets, tray_code, location_code, tower_name, port_code }) => ({
        id, sheets, tray_code, location_code, tower_name, port_code,
      })),
      candidates: allCandidates.map(({ tower_order: _order, ...rest }) => rest),
      requested_sheets: dto.quantity,
      stored_sheets: storedSheets,
      reserved_sheets: reservedSheets,
      busy_port_sheets: busyPortSheets,
      available_sheets: candidates.reduce((sum, tray) => sum + tray.sheets, 0),
      total_sheets: totalSheets,
      excess_sheets: Math.max(0, totalSheets - dto.quantity),
    };
  }

  async startOutboundBatch(warehouseId: string, dto: StartOutboundBatchDto, username?: string) {
    return this.retryMovement(() => this.prisma.$transaction(async (tx) => {
      await this.lockWarehouse(tx, warehouseId);
      const existing = await tx.job.findMany({
        where: { outbound_batch_id: dto.request_id },
        orderBy: { outbound_batch_position: 'asc' },
      });
      if (existing.length) {
        const expectedIds = new Set(dto.tray_ids);
        if (existing.length !== dto.tray_ids.length ||
            existing.some((job) => job.warehouse_id !== warehouseId || !job.tray_id || !expectedIds.has(job.tray_id))) {
          throw new ConflictException('Mã yêu cầu đã được dùng cho nhóm xuất khác.');
        }
        return existing;
      }

      const recommendation = await this.recommendOutbound(warehouseId, dto, tx);
      let orderedTrayIds = dto.tray_ids;

      if (dto.is_designated) {
        const candidateById = new Map(recommendation.candidates.map((item) => [item.id, item]));
        const selectedIdSet = new Set(dto.tray_ids);
        const picked = dto.tray_ids.map((id) => {
          const entry = candidateById.get(id);
          if (!entry) {
            throw new ConflictException('Một hoặc nhiều khay đã chọn không còn thuộc quy cách này.');
          }
          if (!entry.selectable) {
            throw new ConflictException(`Khay ${entry.tray_code} hiện không thể xuất: ${entry.unavailable_reason ?? 'không khả dụng'}.`);
          }
          if (entry.requires_tray_id && !selectedIdSet.has(entry.requires_tray_id)) {
            const blocker = candidateById.get(entry.requires_tray_id);
            throw new ConflictException(
              `Khay ${entry.tray_code} đang ở ô sâu và chưa có Buffer ngoài trống; vui lòng chọn kèm khay chắn ${blocker?.tray_code ?? 'ở ô ngoài'}.`,
            );
          }
          return entry;
        });
        const actualSheets = picked.reduce((sum, item) => sum + item.sheets, 0);
        if (actualSheets !== dto.total_sheets) {
          throw new ConflictException('Số tấm trên khay đã thay đổi. Vui lòng kiểm tra lại danh sách khay.');
        }
        orderedTrayIds = [...picked]
          .sort((a, b) =>
            (a.tower_code ?? '').localeCompare(b.tower_code ?? '', undefined, { numeric: true }) ||
            a.slot_depth - b.slot_depth ||
            a.location_code.localeCompare(b.location_code, undefined, { numeric: true }),
          )
          .map((item) => item.id);
      } else if (
        recommendation.total_sheets !== dto.total_sheets ||
        recommendation.items.length !== dto.tray_ids.length ||
        recommendation.items.some((item, index) => item.id !== dto.tray_ids[index])
      ) {
        throw new ConflictException('Đề xuất đã thay đổi. Vui lòng kiểm tra lại danh sách khay.');
      }

      const jobs = [];
      for (const [index, trayId] of orderedTrayIds.entries()) {
        jobs.push(await tx.job.create({ data: {
          code: await this.generateJobCode(tx, 'OUTBOUND', new Date()),
          warehouse_id: warehouseId, job_type: 'OUTBOUND', status: 'PENDING', tray_id: trayId,
          outbound_batch_id: dto.request_id, outbound_batch_position: index,
          ...(dto.order_id ? { order_id: dto.order_id } : {}),
          created_by: username,
        } }));
      }
      const first = jobs[0];
      const started = await this.recordMovement(tx, warehouseId, first.tray_id!, {
        job_type: 'OUTBOUND', request_id: first.id,
      }, username, true);
      return [started.job, ...jobs.slice(1)];
    }));
  }

  async listWaitingOutboundBatchHeads(warehouseId: string) {
    const heads = await this.prisma.job.findMany({
      where: {
        warehouse_id: warehouseId, job_type: 'OUTBOUND', outbound_batch_id: { not: null },
        status: { in: ['PENDING', 'RUNNING'] },
      },
      distinct: ['outbound_batch_id'],
      orderBy: [{ created_at: 'asc' }, { outbound_batch_position: 'asc' }, { id: 'asc' }],
      select: { id: true, status: true, outbound_batch_id: true },
    });
    return heads.flatMap((head) => head.status === 'PENDING' && head.outbound_batch_id
      ? [{ jobId: head.id, batchId: head.outbound_batch_id }] : []);
  }

  async startNextOutboundInBatch(warehouseId: string, batchId: string, username?: string, expectedJobId?: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockWarehouse(tx, warehouseId);
      return this.startWaitingOutboundJob(tx, warehouseId, batchId, username, { jobId: expectedJobId });
    });
  }

  private async startWaitingOutboundJob(
    tx: Prisma.TransactionClient,
    warehouseId: string,
    batchId: string,
    username?: string,
    expected?: { jobId?: string; portId?: string },
  ) {
    const running = await tx.job.findFirst({
      where: { warehouse_id: warehouseId, outbound_batch_id: batchId, status: 'RUNNING' },
      select: { id: true },
    });
    if (running) return null;
    const next = await tx.job.findFirst({
      where: { warehouse_id: warehouseId, outbound_batch_id: batchId, status: 'PENDING' },
      orderBy: { outbound_batch_position: 'asc' },
    });
    if (!next?.tray_id || (expected?.jobId && next.id !== expected.jobId)) return null;
    const result = await this.recordMovement(tx, warehouseId, next.tray_id, {
      job_type: 'OUTBOUND', request_id: next.id,
    }, username, true, expected?.portId);
    return result.job;
  }

  async confirm(
    warehouseId: string,
    trayId: string,
    dto: ConfirmTrayMovementDto,
    username?: string,
  ) {
    return this.runMovement(warehouseId, trayId, dto, username);
  }

  async startOutbound(warehouseId: string, trayId: string, dto: StartOutboundDto, username?: string) {
    return this.runMovement(warehouseId, trayId, { ...dto, job_type: 'OUTBOUND' }, username, true);
  }

  private async runMovement(
    warehouseId: string,
    trayId: string,
    dto: ConfirmTrayMovementDto,
    username?: string,
    startingOutbound = false,
  ) {
    // Read reservations after acquiring the warehouse and tower locks shared with inbound and map edits.
    const isolationLevel = Prisma.TransactionIsolationLevel.ReadCommitted;

    return this.retryMovement(
      () => this.prisma.$transaction(
        async (tx) => {
          const result = await this.recordMovement(tx, warehouseId, trayId, dto, username, startingOutbound);
          const { job, locations } = result;
          if (!startingOutbound && dto.job_type === 'OUTBOUND' && locations.length &&
              job.status === 'COMPLETED' && job.outbound_batch_id && job.to_location_id) {
            // Transfer the port in the same warehouse transaction so another group cannot take it in between.
            try {
              const continuedJob = await this.startWaitingOutboundJob(
                tx, warehouseId, job.outbound_batch_id, username, { portId: job.to_location_id },
              );
              return { ...result, continuedJob };
            } catch (error) {
              if (!(error instanceof ConflictException || error instanceof BadRequestException || error instanceof NotFoundException)) {
                throw error;
              }
              // A blocked tray leaves the port available for the general queue.
            }
          }
          return { ...result, continuedJob: null };
        },
        { isolationLevel },
      ),
      dto.code,
    );
  }

  private async retryMovement<T>(execute: () => Promise<T>, customCode?: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await execute();
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          !['P2002', 'P2034'].includes(error.code)
        ) {
          throw error;
        }
        if (error.code === 'P2002') {
          const target = Array.isArray(error.meta?.target)
            ? error.meta.target
            : typeof error.meta?.target === 'string'
              ? [error.meta.target]
              : [];
          if (target.includes('code') && customCode?.trim()) {
            throw new ConflictException('Mã job đã tồn tại');
          }
        }
        if (attempt === 2) {
          throw new ConflictException(
            'Vị trí hoặc khay vừa thay đổi. Vui lòng kiểm tra lại.',
          );
        }
      }
    }
  }

  private async recordMovement(
    tx: Prisma.TransactionClient,
    warehouseId: string,
    trayId: string,
    dto: ConfirmTrayMovementDto,
    username?: string,
    startingOutbound = false,
    expectedOutboundPortId?: string,
  ) {
    const inbound = dto.job_type === 'INBOUND';
    const requestId = dto.request_id || randomUUID();

    await this.lockWarehouse(tx, warehouseId);
    if (inbound) {
      if (dto.location_id) {
        throw new BadRequestException(
          'Lệnh nhập kho tự động chỉ định vị trí theo quy tắc tháp, không hỗ trợ chọn ô thủ công',
        );
      }
      // Serialize concurrent inbound/outbound operations on the same tower via row-level FOR UPDATE lock.
      if (dto.tower_id) await this.lockTower(tx, warehouseId, dto.tower_id);
    } else {
      let lockTowerId: string | null = dto.tower_id ?? null;
      if (!lockTowerId && typeof tx.tray?.findFirst === 'function') {
        const trayLoc = await tx.tray.findFirst({
          where: { id: trayId, warehouse_id: warehouseId, is_deleted: false },
          select: { location: { select: { tower_id: true } } },
        });
        lockTowerId = trayLoc?.location?.tower_id ?? null;
      }
      if (lockTowerId) {
        await this.lockTower(tx, warehouseId, lockTowerId);
      }
    }

    const existing = await tx.job.findUnique({
      where: { id: requestId },
      include: {
        from_location: { select: { tower_id: true } },
        to_location: { select: { tower_id: true } },
      },
    });
    if (existing) {
      const expectedLocationMatch = dto.location_id
        ? inbound
          ? existing.to_location_id === dto.location_id
          : existing.from_location_id === dto.location_id
        : true;
      const existingTowerId = inbound
        ? existing.to_location?.tower_id ?? existing.from_location?.tower_id ?? null
        : existing.from_location?.tower_id ?? existing.to_location?.tower_id ?? null;
      const expectedTowerMatch =
        dto.tower_id && existingTowerId !== null
          ? existingTowerId === dto.tower_id
          : true;
      const trimmedCode = dto.code?.trim();
      const expectedCodeMatch = trimmedCode
        ? existing.code === trimmedCode
        : true;
      if (
        existing.warehouse_id !== warehouseId ||
        existing.tray_id !== trayId ||
        existing.job_type !== dto.job_type ||
        !expectedLocationMatch ||
        !expectedTowerMatch ||
        !expectedCodeMatch ||
        (inbound && dto.handoff_location_id && existing.from_location_id !== dto.handoff_location_id)
      ) {
        throw new ConflictException('Mã yêu cầu đã được sử dụng');
      }
      if (existing.status === 'COMPLETED' || (startingOutbound && existing.status === 'RUNNING')) {
        return { job: existing, location: null, locations: [], steps: [] };
      }
      const startingQueued = !inbound && startingOutbound && existing.status === 'PENDING' &&
        existing.outbound_batch_id && existing.outbound_batch_position !== null;
      if (startingQueued) {
        const previous = await tx.job.findFirst({
          where: {
            warehouse_id: warehouseId, outbound_batch_id: existing.outbound_batch_id,
            outbound_batch_position: { lt: existing.outbound_batch_position! },
            status: { in: ['PENDING', 'RUNNING'] },
          },
        });
        if (previous) throw new ConflictException('Vui lòng hoàn tất lệnh trước trong nhóm xuất.');
      } else if (inbound || startingOutbound || existing.status !== 'RUNNING') {
        throw new ConflictException('Job không ở trạng thái có thể xác nhận.');
      }
    }
    if (!inbound && !startingOutbound && (!existing || !this.outboundSteps(existing.outbound_steps).length)) {
      throw new ConflictException('Vui lòng Bắt đầu xuất trước khi xác nhận hoàn thành.');
    }

    const tray = await this.loadTrayForPlanner(tx, warehouseId, trayId);
    const arrivedPortId = !inbound && !startingOutbound && tray.status === 'IN_TRANSIT' &&
      tray.handoff_location_id && existing?.to_location_id === tray.handoff_location_id
      ? tray.handoff_location_id : null;
    if (tray.status !== 'IDLE' && !arrivedPortId) {
      throw new ConflictException(
        'Khay không sẵn sàng hoặc vị trí nguồn đã thay đổi',
      );
    }
    if (inbound && tray.location_id !== null) {
      throw new ConflictException(
        'Khay không sẵn sàng hoặc vị trí nguồn đã thay đổi',
      );
    }
    if (inbound) {
      if (dto.handoff_location_id && tray.handoff_location_id !== dto.handoff_location_id) {
        throw new ConflictException('Khay không còn chờ tại cổng đã chọn. Vui lòng kiểm tra lại.');
      }
      if (!tray.handoff_location_id && !dto.tower_id) {
        throw new BadRequestException('Vui lòng ghi nhận khay tại cổng nhập trước khi xác nhận.');
      }
      this.assertTrayEligibleForInbound(tray);
    }
    if (!inbound && !arrivedPortId && !tray.location_id) {
      throw new ConflictException(
        'Khay không sẵn sàng hoặc vị trí nguồn đã thay đổi',
      );
    }
    if (!inbound && !arrivedPortId && dto.location_id && tray.location_id !== dto.location_id) {
      throw new ConflictException(
        'Khay không sẵn sàng hoặc vị trí nguồn đã thay đổi',
      );
    }

    const {
      slots,
      managedSlots,
      bufferSlotsByTower,
      inboundPorts,
      outboundPortByTower,
      lanes,
      reservedTrayIds,
    } = await this.loadWarehousePlannerState(tx, warehouseId, existing?.id, existing?.outbound_batch_id ?? undefined);
    if (reservedTrayIds.has(tray.id)) {
      throw new ConflictException(
        'Khay hoặc ô lưu trữ đang có job chưa hoàn tất',
      );
    }

    const slotById = new Map(slots.map((s) => [s.id, s]));
    const managedSlotById = new Map(managedSlots.map((s) => [s.id, s]));
    let steps: MovementStep[] = [];
    let primaryFrom: string | null = null;
    let primaryTo: string | null = null;

    if (inbound) {
      const { plan, inboundPort } = this.planInbound(lanes, inboundPorts, tray, dto.tower_id);
      if (!dto.tower_id) await this.lockTower(tx, warehouseId, plan.lane.tower.id);
      if (tray.handoff_location_id) managedSlotById.set(inboundPort.id, inboundPort);
      steps = buildPushBackSteps(plan.lane, tray, inboundPort);
      primaryFrom = inboundPort.id;
      primaryTo = plan.target_location.id;
    } else if (arrivedPortId && existing) {
      const port = [...outboundPortByTower.values()].find((slot) => slot.id === arrivedPortId);
      if (!port || !port.is_occupied || port.tray || port.is_reserved) {
        throw new ConflictException('Cổng xuất hoặc khay tại cổng vừa thay đổi.');
      }
      managedSlotById.set(port.id, port);
      steps = this.outboundSteps(existing.outbound_steps);
      primaryFrom = existing.from_location_id;
      primaryTo = port.id;
    } else {
      const sourceSlotId = dto.location_id || tray.location_id!;
      const sourceSlot = slotById.get(sourceSlotId);
      if (!sourceSlot) {
        throw new NotFoundException(
          'Không tìm thấy ô lưu trữ hợp lệ trong kho',
        );
      }
      if (dto.tower_id && sourceSlot.tower_id !== dto.tower_id) {
        throw new ConflictException('Khay cần xuất không nằm trong tháp đã chọn');
      }
      if (sourceSlot.is_reserved) {
        throw new ConflictException(
          'Khay hoặc ô lưu trữ đang có job chưa hoàn tất',
        );
      }
      const outboundPort = sourceSlot.tower_id
        ? outboundPortByTower.get(sourceSlot.tower_id) ?? null
        : null;
      if (expectedOutboundPortId && outboundPort?.id !== expectedOutboundPortId) {
        throw new ConflictException('Lệnh tiếp theo của nhóm dùng cổng xuất khác.');
      }
      this.assertOutboundPort(sourceSlot, outboundPort, !startingOutbound);
      const bufferSlots = sourceSlot.tower_id
        ? bufferSlotsByTower.get(sourceSlot.tower_id) ?? []
        : [];
      const savedSteps = this.outboundSteps(existing?.outbound_steps);
      const plan = planOutboundForTray(lanes, tray, sourceSlot, {
        outboundPort,
        bufferSlots,
        allowedBufferIds: startingOutbound ? undefined : new Set(
          savedSteps.flatMap((step) => step.to_location_id ? [step.to_location_id] : []),
        ),
      });
      if (plan.is_blocked && plan.steps.length === 0) {
        throw new ConflictException(plan.reason_text);
      }
      steps = plan.steps;
      primaryFrom = sourceSlot.id;
      primaryTo = outboundPort?.id ?? null;
      if (startingOutbound) {
        const outboundSteps = steps.map((step) => ({ ...step }));
        const job = existing ? await tx.job.update({
          where: { id: existing.id, status: 'PENDING' },
          data: {
            from_location_id: primaryFrom, to_location_id: primaryTo,
            status: 'RUNNING', outbound_steps: outboundSteps, updated_by: username,
          },
        }) : await tx.job.create({ data: {
          id: requestId,
          code: dto.code?.trim() || await this.generateJobCode(tx, 'OUTBOUND', new Date()),
          job_type: 'OUTBOUND', warehouse_id: warehouseId, tray_id: trayId,
          ...(dto.order_id ? { order_id: dto.order_id } : {}),
          from_location_id: primaryFrom, to_location_id: primaryTo,
          status: 'RUNNING', outbound_steps: outboundSteps,
          created_by: username,
        } });
        return { job, location: null, locations: [], steps };
      }
      if (existing?.from_location_id !== primaryFrom || existing?.to_location_id !== primaryTo ||
          steps.length !== savedSteps.length || steps.some((step, index) =>
            step.kind !== savedSteps[index].kind || step.tray_id !== savedSteps[index].tray_id ||
            step.from_location_id !== savedSteps[index].from_location_id || step.to_location_id !== savedSteps[index].to_location_id,
          )) {
        throw new ConflictException('Điều kiện thực hiện đã thay đổi so với kế hoạch xuất. Vui lòng kiểm tra vị trí thực tế.');
      }
      steps = savedSteps;
      if (outboundPort) managedSlotById.set(outboundPort.id, outboundPort);
    }

    // Track occupancy deltas for storage, buffers and the port used by the job.
    const occupiedMap = new Map<string, boolean>();
    const markSlot = (locId: string | null, occupied: boolean) => {
      if (!locId || !managedSlotById.has(locId)) return;
      occupiedMap.set(locId, occupied);
    };

    if (arrivedPortId) {
      const removed = await tx.tray.updateMany({
        where: {
          id: trayId, warehouse_id: warehouseId, location_id: null,
          handoff_location_id: arrivedPortId, status: 'IN_TRANSIT', is_deleted: false,
        },
        data: {
          handoff_location_id: null, total_sheets: 0, current_weight_kg: 0,
          status: 'COMPLETED', updated_by: username,
        },
      });
      if (removed.count !== 1) throw new ConflictException('Khay không còn ở cổng xuất.');
      markSlot(arrivedPortId, false);
    }

    const remainingSteps = arrivedPortId ? steps.slice(this.outboundArrivalStepCount(steps)) : steps;
    for (const step of remainingSteps) {
      if (step.kind === 'INBOUND') {
        // Tray starts outside any storage slot (location_id = null); from_location_id is the HANDOFF port for audit.
        const updatedTray = await tx.tray.updateMany({
          where: {
            id: step.tray_id,
            warehouse_id: warehouseId,
            location_id: null,
            handoff_location_id: tray.handoff_location_id,
            is_deleted: false,
            status: 'IDLE',
          },
          data: { location_id: step.to_location_id, handoff_location_id: null, updated_by: username },
        });
        if (updatedTray.count !== 1) {
          throw new ConflictException(
            'Vị trí hoặc khay vừa thay đổi. Vui lòng kiểm tra lại.',
          );
        }
        markSlot(step.to_location_id, true);
        markSlot(tray.handoff_location_id, false);
      } else if (step.kind === 'OUTBOUND') {
        // Tray leaves storage via HANDOFF port and closes its one-time LPN lifecycle.
        markSlot(step.from_location_id, false);
        markSlot(step.to_location_id, false);
        const updatedTray = await tx.tray.updateMany({
          where: {
            id: step.tray_id,
            warehouse_id: warehouseId,
            location_id: step.from_location_id,
            status: 'IDLE',
          },
          data: {
            location_id: null,
            total_sheets: 0,
            current_weight_kg: 0,
            status: 'COMPLETED',
            updated_by: username,
          },
        });
        if (updatedTray.count !== 1) {
          throw new ConflictException(
            'Vị trí hoặc khay vừa thay đổi. Vui lòng kiểm tra lại.',
          );
        }
      } else {
        // Internal tower moves: PUSH_BACK, PULL_FORWARD, RESHUFFLE (including via BUFFER).
        markSlot(step.from_location_id, false);
        await this.moveWithinTower(tx, warehouseId, step, username);
        markSlot(step.to_location_id, true);
      }
    }

    const affectedLocations = await this.writeOccupancies(tx, warehouseId, occupiedMap, managedSlotById);

    const now = new Date();
    const job = existing ? await tx.job.update({
      where: { id: existing.id, status: 'RUNNING' },
      data: { status: 'COMPLETED', finished_at: now, updated_by: username },
    }) : await tx.job.create({
      data: {
        id: requestId,
        code: dto.code?.trim() || await this.generateJobCode(tx, dto.job_type, now),
        job_type: dto.job_type,
        warehouse_id: warehouseId,
        ...(dto.order_id ? { order_id: dto.order_id } : {}),
        tray_id: trayId,
        from_location_id: primaryFrom,
        to_location_id: primaryTo,
        status: 'COMPLETED',
        finished_at: now,
        created_by: username,
      },
    });

    if (
      !inbound &&
      (tray.total_sheets > 0 || tray.current_weight_kg > 0) &&
      typeof tx.tray_stock_transaction?.create === 'function'
    ) {
      await tx.tray_stock_transaction.create({
        data: {
          tray_id: tray.id,
          material_specification_id: tray.material_specification_id,
          txn_type: 'OUTBOUND',
          delta_sheets: -tray.total_sheets,
          delta_weight_kg: -tray.current_weight_kg,
          job_id: job.id,
          note: `Xuất khay ${tray.tray_code} qua lệnh ${job.code}`,
          created_by: username,
        },
      });
    }

    for (const step of steps) {
      await tx.tray_movement.create({
        data: {
          job_id: job.id,
          tray_id: step.tray_id,
          from_location_id: step.from_location_id,
          to_location_id: step.to_location_id,
          status: 'COMPLETED',
          completed_at: now,
        },
      });
    }

    const primaryLocId = inbound ? primaryTo : primaryFrom;
    const primaryLocation =
      affectedLocations.find((l) => l.location_id === primaryLocId) ??
      affectedLocations[0] ??
      null;

    return {
      job,
      location: primaryLocation,
      locations: affectedLocations,
      steps,
    };
  }

  private async generateJobCode(
    tx: Prisma.TransactionClient,
    jobType: 'INBOUND' | 'OUTBOUND',
    now: Date,
  ): Promise<string> {
    const vnDate = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const yy = String(vnDate.getUTCFullYear()).slice(-2);
    const mm = String(vnDate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(vnDate.getUTCDate()).padStart(2, '0');
    const typeCode = jobType === 'INBOUND' ? 'IN' : 'OUT';
    const prefix = `JOB-${typeCode}-${yy}${mm}${dd}-`;

    const latest = await tx.job.findFirst({
      where: { code: { startsWith: prefix } },
      orderBy: { code: 'desc' },
      select: { code: true },
    });

    const lastSeq = latest?.code
      ? Number.parseInt(latest.code.slice(prefix.length), 10)
      : 0;
    const nextSeq = Number.isFinite(lastSeq) && lastSeq > 0 ? lastSeq + 1 : 1;
    return `${prefix}${String(nextSeq).padStart(4, '0')}`;
  }
}

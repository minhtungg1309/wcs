import { randomUUID } from 'node:crypto';
import { PrismaClient } from '../src/generated/prisma-client/index.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { TowerMapRepository } from '../src/modules/warehouse/map/tower-map.repository.js';
import { WarehouseAccessRepository } from '../src/modules/auth/repositories/warehouse-access.repository.js';

describe('direct tower map PostgreSQL persistence', () => {
  const db = new PrismaClient();
  const map = new TowerMapRepository(db as PrismaService);
  let warehouseId: string;
  let towerIds: string[];
  let storageType: string;
  let otherType: string;

  beforeAll(async () => {
    storageType = (await db.zone_type.upsert({ where: { code: 'STORAGE' }, create: { code: 'STORAGE', name: 'Storage' }, update: {} })).id;
    otherType = (await db.zone_type.upsert({ where: { code: 'LIFTER' }, create: { code: 'LIFTER', name: 'Lifter' }, update: {} })).id;
  });
  beforeEach(async () => {
    warehouseId = randomUUID();
    await db.warehouse.create({ data: { id: warehouseId, code: `test-${warehouseId}`, name: 'Tower test', elevation: { create: { rows: 10, columns: 12 } } } });
    towerIds = [];
    for (let i = 0; i < 2; i++) {
      const tower = await db.tower.create({ data: { warehouse_id: warehouseId, name: `T${i}`, code: `T${i}`, tower_order: i } });
      towerIds.push(tower.id);
    }
    await map.saveLayout(warehouseId, { towers: towerIds.map((id, t) => ({ id, name: `T${t}`, code: `T${t}`, nodes: [2, 5].flatMap(y => [1, 3].map(x => ({ x: x + t * 6, y, code: `${t}-${x}-${y}`, name: `${t}-${x}-${y}` }))) })) });
  });
  afterEach(async () => {
    if (!warehouseId) return;
    await db.job.deleteMany({ where: { warehouse_id: warehouseId } });
    await db.location.deleteMany({ where: { warehouse_id: warehouseId } });
    await db.node.deleteMany({ where: { warehouse_id: warehouseId } });
    await db.zone.deleteMany({ where: { warehouse_id: warehouseId } });
    await db.tower.deleteMany({ where: { warehouse_id: warehouseId } });
    await db.warehouse.delete({ where: { id: warehouseId } });
  });
  afterAll(async () => { await db.$disconnect(); });

  const toLayoutNode = <T extends { level_number: number | null }>(n: T) => ({
    ...n,
    level_number: n.level_number ?? undefined,
  });

  async function configureStorage() {
    const { towers } = await map.read(warehouseId);
    return map.saveZones(warehouseId, { zones: towers.map(t => ({ tower_id: t.id, code: t.code, name: t.name, zone_type_id: storageType, node_ids: t.nodes.map(n => n.id) })) });
  }

  it('creates tower-owned nodes and locations without any floor records, retaining sparse levels', async () => {
    const scene = await configureStorage();
    expect(scene.towers.map(t => t.capacity)).toEqual([4, 4]);
    expect(scene.towers[0]!.nodes.map(n => n.level_number).sort((a, b) => a! - b!)).toEqual([2, 2, 5, 5]);
    expect((await db.warehouse.findUniqueOrThrow({ where: { id: warehouseId } })).total_position).toBe(8);
  });

  it('creates shared floor nodes directly from coordinates and rejects tower overlap', async () => {
    const zone = { code: 'SAN-01', name: 'Đường đi', zone_type_id: otherType, node_ids: [] };
    await expect(map.saveZones(warehouseId, { zones: [{ ...zone, floor_cells: [{ x: 1, y: 2 }] }] }))
      .rejects.toThrow('Ô mặt sàn trùng');
    const scene = await map.saveZones(warehouseId, { zones: [{ ...zone, floor_cells: [{ x: 1, y: 1 }] }] });
    expect(scene.floor_nodes[0]).toMatchObject({ x: 1, y: 1, is_storage: false });
    const saved = scene.zones.find(area => area.code === zone.code)!;
    const updated = await map.saveZones(warehouseId, {
      zones: [{ ...zone, id: saved.id, zone_scope: 'FLOOR', floor_cells: [{ x: 1, y: 1 }, { x: 2, y: 1 }] }],
    });
    expect(updated.zones.find(area => area.id === saved.id)?.nodes).toHaveLength(2);
    expect(updated.floor_nodes.find(node => node.x === 1)?.id).toBe(scene.floor_nodes[0]!.id);
  });

  it('moves display coordinates while retaining IDs, business addresses and completed job history', async () => {
    const before = await configureStorage();
    const node = before.towers[0]!.nodes[0]!;
    const location = node.locations[0]!;
    const job = await db.job.create({ data: { warehouse_id: warehouseId, code: randomUUID(), job_type: 'COUNT', status: 'COMPLETED', from_location_id: location.id } });
    const towers = before.towers.map(t => ({ ...t, nodes: t.nodes.map(n => toLayoutNode({ ...n, y: n.y + 1 })) }));
    await map.saveLayout(warehouseId, { towers });
    const after = await db.node.findUniqueOrThrow({ where: { id: node.id } });
    expect(after.y).toBe(node.y + 1);
    expect(after.level_number).toBe(node.level_number);
    expect(after.side_code).toBe(node.side_code);
    expect((await db.location.findUniqueOrThrow({ where: { id: location.id } })).code).toBe(location.code);
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).from_location_id).toBe(location.id);
  });

  it('rejects removing an occupied location and rolls back the whole layout', async () => {
    const before = await configureStorage();
    const node = before.towers[1]!.nodes[0]!;
    await db.location.update({ where: { id: node.locations[0]!.id }, data: { is_occupied: true } });
    const towers = before.towers.map((t, i) => ({ ...t, name: 'must rollback', nodes: (i ? t.nodes.filter(n => n.id !== node.id) : t.nodes).map(toLayoutNode) }));
    await expect(map.saveLayout(warehouseId, { towers })).rejects.toThrow(/khay/);
    expect((await db.tower.findUniqueOrThrow({ where: { id: towerIds[0]! } })).name).toBe('T0');
    expect((await db.node.findUniqueOrThrow({ where: { id: node.id } })).is_deleted).toBe(false);
  });

  it('does not create storage locations for a lifter zone', async () => {
    const scene = await map.read(warehouseId);
    await map.saveZones(warehouseId, { zones: scene.towers.map(t => ({ tower_id: t.id, code: 'L', name: 'Lifter', zone_type_id: otherType, node_ids: t.nodes.map(n => n.id) })) });
    expect(await db.location.count({ where: { tower_id: { in: towerIds } } })).toBe(0);
    expect((await map.read(warehouseId)).towers.map(t => t.capacity)).toEqual([0, 0]);
  });

  it('rejects assigning a node from a different tower and duplicate business addresses', async () => {
    const scene = await configureStorage();
    await expect(map.saveZones(warehouseId, { zones: [{ id: scene.zones[0]!.id, tower_id: towerIds[0]!, name: 'X', code: 'X', zone_type_id: storageType, node_ids: [scene.towers[1]!.nodes[0]!.id] }] })).rejects.toThrow();
    const nodes = scene.towers[0]!.nodes;
    await expect(map.updatePosition(warehouseId, nodes[0]!.locations[0]!.id, { name: 'Duplicate', side_code: nodes[1]!.side_code!, level_number: nodes[1]!.level_number! })).rejects.toThrow(/Trùng/);
  });

  it('soft deletes empty removed positions while preserving completed history', async () => {
    const scene = await configureStorage();
    const node = scene.towers[0]!.nodes[0]!;
    const location = node.locations[0]!;
    const job = await db.job.create({ data: { warehouse_id: warehouseId, code: randomUUID(), job_type: 'COUNT', status: 'COMPLETED', from_location_id: location.id } });
    await map.saveLayout(warehouseId, { towers: scene.towers.map(t => ({ ...t, nodes: t.nodes.filter(n => n.id !== node.id).map(toLayoutNode) })) });
    expect((await db.location.findUniqueOrThrow({ where: { id: location.id } })).is_deleted).toBe(true);
    expect(await db.job.findUnique({ where: { id: job.id } })).not.toBeNull();
  });

  it('resolves warehouse authorization directly for zones, nodes and locations without floor links', async () => {
    const scene = await configureStorage();
    const access = new WarehouseAccessRepository(db as PrismaService);
    expect(await access.warehouseOf('zone', scene.zones[0]!.id)).toBe(warehouseId);
    expect(await access.warehouseOf('node', scene.towers[0]!.nodes[0]!.id)).toBe(warehouseId);
    expect(await access.warehouseOf('location', scene.towers[0]!.nodes[0]!.locations[0]!.id)).toBe(warehouseId);
  });

  it('protects empty positions reserved by active jobs', async () => {
    const scene = await configureStorage();
    const node = scene.towers[0]!.nodes[0]!;
    await db.job.create({ data: { warehouse_id: warehouseId, code: randomUUID(), job_type: 'INBOUND', status: 'PENDING', to_location_id: node.locations[0]!.id } });
    await expect(map.saveLayout(warehouseId, { towers: scene.towers.map(t => ({ ...t, nodes: t.nodes.filter(n => n.id !== node.id).map(toLayoutNode) })) })).rejects.toThrow(/công việc/);
    expect((await db.node.findUniqueOrThrow({ where: { id: node.id } })).is_deleted).toBe(false);
  });

  it('saves routing directions, value and QR on non-storage nodes without creating a location', async () => {
    const scene = await map.read(warehouseId);
    const node = scene.towers[0]!.nodes[0]!;
    await map.configureNode(warehouseId, node.id, { name: 'Lift stop', value: 'PLC-05', qrcode: 'STOP-05', directions: ['1', '0', '1', '0'] });
    const loaded = (await map.read(warehouseId)).towers[0]!.nodes.find(n => n.id === node.id)!;
    expect(loaded.neighbor_mask).toBe('1010');
    expect(loaded.directions).toEqual(['1', '0', '1', '0']);
    expect(loaded.value).toBe('PLC-05');
    expect(loaded.qrcode).toBe('STOP-05');
    expect(loaded.locations).toHaveLength(0);
    await map.configureNode(warehouseId, node.id, { name: 'Rename only' });
    expect((await map.read(warehouseId)).towers[0]!.nodes.find(n => n.id === node.id)!.neighbor_mask).toBe('1010');
    await map.configureNode(warehouseId, node.id, { directions: ['0', '0', '0', '0'] });
    expect((await map.read(warehouseId)).towers[0]!.nodes.find(n => n.id === node.id)!.neighbor_mask).toBe('0000');
  });

  it('synchronizes storage names and QR without replacing location identity or address', async () => {
    const scene = await configureStorage();
    const node = scene.towers[0]!.nodes[0]!;
    const location = node.locations[0]!;
    await map.configureNode(warehouseId, node.id, { name: 'Slot renamed', qrcode: 'SLOT-QR', directions: ['0', '1', '0', '0'] });
    const after = await db.location.findUniqueOrThrow({ where: { id: location.id } });
    expect(after.name).toBe('Slot renamed');
    expect(after.qrcode).toBe('SLOT-QR');
    expect(after.side_code).toBe(location.side_code);
    expect(after.level_number).toBe(location.level_number);
    await expect(map.configureNode(randomUUID(), node.id, { directions: ['1', '0', '1', '0'] })).rejects.toThrow();
  });
});

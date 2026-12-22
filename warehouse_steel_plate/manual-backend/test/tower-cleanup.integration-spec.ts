import { PrismaClient } from '../src/generated/prisma-client/index.js';

describe('completed tower schema contract', () => {
  const db = new PrismaClient();
  afterAll(async () => { await db.$disconnect(); });

  it('has no legacy floor or migration archive tables', async () => {
    const rows = await db.$queryRaw<{ name: string }[]>`
      SELECT table_name AS name FROM information_schema.tables
      WHERE table_schema=current_schema() AND table_name IN ('tower_floors','warehouse_floor_maps','tower_map_legacy_links')
    `;
    expect(rows).toEqual([]);
  });

  it('has no legacy floor relationship columns', async () => {
    const rows = await db.$queryRaw<{ name: string }[]>`
      SELECT column_name AS name FROM information_schema.columns
      WHERE table_schema=current_schema() AND table_name IN ('nodes','zones') AND column_name='tower_floor_id'
    `;
    expect(rows).toEqual([]);
  });
});

import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../../../../database/prisma.service.js';
import { PrismaTrayRepository } from './prisma-tray.repository.js';

describe('PrismaTrayRepository.create', () => {
  const data = {
    tray_code: 'TRAY-01',
    tray_type_id: 'type-01',
    material_specification_id: 'spec-01',
    warehouse_id: 'warehouse-01',
    total_sheets: 10,
  };

  function setup() {
    const tray = { id: 'tray-01', ...data, location_id: null };
    const tx = {
      location: {
        updateMany: vi.fn(),
      },
      tray: { create: vi.fn().mockResolvedValue(tray) },
      tray_stock_transaction: { create: vi.fn() },
    };
    const prisma = {
      $transaction: (run: (client: typeof tx) => unknown) => run(tx),
    };
    return {
      repository: new PrismaTrayRepository(prisma as unknown as PrismaService),
      tray,
      tx,
    };
  }

  it('rejects direct location assignment even when the location is in the same warehouse', async () => {
    const { repository, tx } = setup();

    await expect(
      repository.create({ ...data, location_id: 'location-01' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.tray.create).not.toHaveBeenCalled();
    expect(tx.location.updateMany).not.toHaveBeenCalled();
    expect(tx.tray_stock_transaction.create).not.toHaveBeenCalled();
  });

  it('creates a tray outside storage and writes its initial stock entry', async () => {
    const { repository, tray, tx } = setup();

    await expect(repository.create(data)).resolves.toEqual(tray);
    expect(tx.tray.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ location_id: null }),
      }),
    );
    expect(tx.location.updateMany).not.toHaveBeenCalled();
    expect(tx.tray_stock_transaction.create).toHaveBeenCalledOnce();
  });
});

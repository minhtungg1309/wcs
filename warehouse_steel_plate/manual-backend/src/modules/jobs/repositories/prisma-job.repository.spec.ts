import { PrismaJobRepository } from './prisma-job.repository.js';
import type { PrismaService } from '../../../database/prisma.service.js';

describe('PrismaJobRepository', () => {
  function setup() {
    const tx = {
      job: {
        findFirst: vi.fn(),
        update: vi.fn(),
      },
      tray: {
        findFirst: vi.fn(),
      },
      location: {
        update: vi.fn(),
      },
    };
    const db = {
      job: tx.job,
      $transaction: vi.fn((run) => (typeof run === 'function' ? run(tx) : Promise.all(run))),
    };
    return {
      tx,
      repo: new PrismaJobRepository(db as unknown as PrismaService),
    };
  }

  it('does not clear location is_occupied on cancel if a tray is already occupying the slot', async () => {
    const { tx, repo } = setup();
    tx.job.findFirst.mockResolvedValue({
      id: 'job-1',
      status: 'PENDING',
      job_type: 'INBOUND',
      to_location_id: 'loc-1',
    });
    tx.tray.findFirst.mockResolvedValue({ id: 'tray-1' });
    tx.job.update.mockResolvedValue({ id: 'job-1', status: 'CANCELLED' });

    const res = await repo.cancel('wh-1', 'job-1', 'operator');
    expect(res.status).toBe('CANCELLED');
    expect(tx.location.update).not.toHaveBeenCalled();
  });

  it('clears location is_occupied on cancel when slot has no occupying tray', async () => {
    const { tx, repo } = setup();
    tx.job.findFirst.mockResolvedValue({
      id: 'job-1',
      status: 'PENDING',
      job_type: 'INBOUND',
      to_location_id: 'loc-1',
    });
    tx.tray.findFirst.mockResolvedValue(null);
    tx.job.update.mockResolvedValue({ id: 'job-1', status: 'CANCELLED' });

    await repo.cancel('wh-1', 'job-1', 'operator');
    expect(tx.location.update).toHaveBeenCalledWith({
      where: { id: 'loc-1' },
      data: { is_occupied: false },
    });
  });
});

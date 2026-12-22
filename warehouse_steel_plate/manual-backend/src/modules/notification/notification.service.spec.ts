import type { AuthService } from '../auth/auth.service.js';
import type { WarehouseAccessRepository } from '../auth/repositories/warehouse-access.repository.js';
import { PrismaNotificationRepository } from './repositories/prisma-notification.repository.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NotificationService } from './notification.service.js';

describe('NotificationService', () => {
  let service: NotificationService;
  let mockPrisma: any;
  let mockEventEmitter: any;
  let mockAuth: { hasPermission: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    mockPrisma = {
      notification: {
        create: vi
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ id: 'notif-1', ...data }),
          ),
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'notif-1',
            title: 'Test',
            is_read: false,
            created_at: new Date(),
          },
        ]),
        count: vi.fn().mockResolvedValue(1),
        findFirst: vi.fn().mockImplementation((args) => {
          if (args?.where?.category === 'INVENTORY_AGING')
            return Promise.resolve(null);
          return Promise.resolve({ id: 'notif-1', is_read: false });
        }),
        update: vi
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ id: 'notif-1', ...data }),
          ),
        updateMany: vi.fn().mockResolvedValue({ count: 5 }),
      },
      product_inventory: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      product: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      warehouse: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    };

    mockEventEmitter = {
      emit: vi.fn(),
    };
    mockAuth = { hasPermission: vi.fn().mockResolvedValue(true) };

    service = new NotificationService(
      new PrismaNotificationRepository(mockPrisma),
      mockEventEmitter,
      {
        allowedIds: vi.fn().mockResolvedValue(null),
        assert: vi.fn(),
      } as unknown as WarehouseAccessRepository,
      mockAuth as unknown as AuthService,
    );
  });

  it('includes the approver audience only with the approve permission', async () => {
    mockAuth.hasPermission.mockResolvedValueOnce(false);
    await service.findAll('user-1', 'user', {} as never);
    expect(mockAuth.hasPermission).toHaveBeenCalledWith(
      'user-1',
      'STOCK_PICKING:APPROVE',
    );
    expect(
      mockPrisma.notification.findMany.mock.calls.at(-1)[0].where.user_id,
    ).toEqual({ in: ['user-1', 'ALL_USERS'] });

    await service.findAll('user-1', 'user', {} as never);
    expect(
      mockPrisma.notification.findMany.mock.calls.at(-1)[0].where.user_id,
    ).toEqual({ in: ['user-1', 'ALL_USERS', 'ALL_APPROVERS'] });
  });

  it('should create notification and emit realtime event', async () => {
    const res = await service.createNotification({
      user_id: 'user-1',
      title: 'Phiếu bị từ chối',
      content: 'Lý do từ chối',
      type: 'ERROR',
      ref_type: 'INBOUND',
      ref_code: 'NK-001',
    });

    expect(res).toHaveLength(1);
    expect(mockPrisma.notification.create).toHaveBeenCalled();
    expect(mockEventEmitter.emit).toHaveBeenCalledWith(
      'notification.created',
      expect.objectContaining({
        notification: expect.objectContaining({ title: 'Phiếu bị từ chối' }),
        targetUserIds: ['user-1'],
      }),
    );
  });

  it('should get unread count correctly', async () => {
    const res = await service.getUnreadCount('user-1', 'admin');
    expect(res.count).toBe(1);
  });

  it('should mark notification as read and emit event', async () => {
    const res = await service.markAsRead('notif-1', 'user-1');
    expect(res.status).toBe('success');
    expect(mockEventEmitter.emit).toHaveBeenCalledWith(
      'notification.read',
      expect.objectContaining({ id: 'notif-1', is_read: true }),
    );
  });

  it('should mark all notifications as read', async () => {
    const res = await service.markAllAsRead('user-1', 'admin');
    expect(res.status).toBe('success');
    expect(res.affected).toBe(5);
    expect(mockEventEmitter.emit).toHaveBeenCalledWith(
      'notification.read',
      expect.objectContaining({ all: true }),
    );
  });
});

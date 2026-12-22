import type { CreateNotificationParams } from './types/notification.types.js';
import {
  NOTIFICATION_REPOSITORY,
  type NotificationRepository,
} from './repositories/notification.repository.interface.js';
import {
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
  ForbiddenException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { QueryNotificationDto } from './dto/notification.dto.js';
import { AuthService } from '../auth/auth.service.js';
import { APPROVE_PERMISSION } from '../auth/constants/permission-codes.js';
import { WarehouseAccessRepository } from '../auth/repositories/warehouse-access.repository.js';

@Injectable()
export class NotificationService implements OnModuleInit {
  constructor(
    @Inject(NOTIFICATION_REPOSITORY)
    private readonly repository: NotificationRepository,
    private readonly eventEmitter: EventEmitter2,
    @Inject(WarehouseAccessRepository)
    private readonly access: WarehouseAccessRepository,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  async onModuleInit() {
    // Notification service initialized
  }

  private async warehouseFilter(userId: string, requested?: string) {
    const allowed = await this.access.allowedIds(userId);
    if (requested && allowed !== null && !allowed.includes(requested))
      throw new ForbiddenException('Bạn không được truy cập kho này');
    if (requested) return [{ warehouse_id: requested }, { warehouse_id: null }];
    return allowed === null
      ? undefined
      : [{ warehouse_id: { in: allowed } }, { warehouse_id: null }];
  }

  async checkAndGenerateInventoryAgingNotifications(_warehouseId?: string) {
    return { success: true, count: 0, created: 0 };
  }

  async createNotification(params: CreateNotificationParams) {
    const userIds =
      params.user_ids && params.user_ids.length > 0
        ? params.user_ids
        : [params.user_id || 'ALL_APPROVERS'];

    const createdNotifications = [];

    for (const uid of userIds) {
      const created = await this.repository.create(uid, params);
      createdNotifications.push(created);
    }

    const firstNotification = createdNotifications[0];
    if (firstNotification) {
      this.eventEmitter.emit('notification.created', {
        notification: firstNotification,
        targetUserIds: userIds,
      });
    }

    return createdNotifications;
  }

  /** Audiences this account receives: itself, everyone, and approvers if granted. */
  private async getTargetUsers(
    userId: string,
    _username: string,
  ): Promise<string[]> {
    const targets = [userId, 'ALL_USERS'];
    if (await this.auth.hasPermission(userId, APPROVE_PERMISSION))
      targets.push('ALL_APPROVERS');
    return targets;
  }

  async findAll(userId: string, username: string, query: QueryNotificationDto) {
    const targetUsers = await this.getTargetUsers(userId, username);

    const where: any = {
      user_id: { in: targetUsers },
    };

    if (query.is_read !== undefined && query.is_read !== null) {
      if (typeof query.is_read === 'string') {
        where.is_read = (query.is_read as string).toLowerCase() === 'true';
      } else {
        where.is_read = Boolean(query.is_read);
      }
    }

    where.OR = await this.warehouseFilter(userId, query.warehouse_id);

    const limit = query.limit ? Math.min(Math.max(1, query.limit), 100) : 30;
    const offset = query.offset ? Math.max(0, query.offset) : 0;

    const [items, total, unread] = await Promise.all([
      this.repository.findMatching(where, limit, offset),
      this.repository.countMatching(where),
      this.repository.countUnreadMatching(where),
    ]);

    return {
      status: 'success',
      data: items,
      elements: items,
      total,
      unread,
      limit,
      offset,
    };
  }

  async getUnreadCount(userId: string, username: string, warehouseId?: string) {
    const targetUsers = await this.getTargetUsers(userId, username);

    const where: any = {
      is_read: false,
      user_id: { in: targetUsers },
    };

    where.OR = await this.warehouseFilter(userId, warehouseId);

    const count = await this.repository.countMatching(where);

    return {
      status: 'success',
      count,
    };
  }

  async markAsRead(id: string, userId: string, username?: string) {
    const targetUsers = await this.getTargetUsers(userId, username || 'admin');

    const notification = await this.repository.findVisibleById(id, targetUsers);

    if (!notification) {
      throw new NotFoundException(`Không tìm thấy thông báo`);
    }

    if (notification.warehouse_id)
      await this.access.assert(userId, notification.warehouse_id);
    const updated = await this.repository.markAsRead(id);

    this.eventEmitter.emit('notification.read', {
      id,
      is_read: true,
      user_id: userId,
    });

    return {
      status: 'success',
      data: updated,
    };
  }

  async markAllAsRead(userId: string, username: string, warehouseId?: string) {
    const targetUsers = await this.getTargetUsers(userId, username);

    const where: any = {
      user_id: { in: targetUsers },
      is_read: false,
    };

    where.OR = await this.warehouseFilter(userId, warehouseId);

    const result = await this.repository.markAllAsRead(where);

    this.eventEmitter.emit('notification.read', { all: true, user_id: userId });

    return {
      status: 'success',
      affected: result.count,
      message: 'Đã đánh dấu tất cả thông báo là đã đọc',
    };
  }

  async remove(id: string, userId: string, username?: string) {
    const targetUsers = await this.getTargetUsers(userId, username || 'admin');

    const notification = await this.repository.findOwnedById(id, targetUsers);

    if (!notification) {
      throw new NotFoundException(`Không tìm thấy thông báo`);
    }

    if (notification.warehouse_id)
      await this.access.assert(userId, notification.warehouse_id);
    await this.repository.softDelete(id);

    return {
      status: 'success',
      message: 'Đã xóa thông báo',
    };
  }
}

export type { CreateNotificationParams } from './types/notification.types.js';

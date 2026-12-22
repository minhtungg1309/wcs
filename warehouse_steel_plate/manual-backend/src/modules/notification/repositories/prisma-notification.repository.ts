import type { CreateNotificationParams } from '../types/notification.types.js';
import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service.js';
import type { NotificationRepository } from './notification.repository.interface.js';
import type { NotificationRecord } from '../../../shared/types/persistence-records.js';

@Injectable()
export class PrismaNotificationRepository implements NotificationRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  async create(
    uid: string,
    params: CreateNotificationParams,
  ): Promise<NotificationRecord> {
    return this.prisma.notification.create({
      data: {
        user_id: uid,
        warehouse_id: params.warehouse_id || null,
        title: params.title,
        content: params.content,
        type: params.type || 'INFO',
        category: params.category || 'GENERAL',
        ref_type: params.ref_type || null,
        ref_id: params.ref_id || null,
        ref_code: params.ref_code || null,
        is_read: false,
      },
    });
  }

  async findMatching(
    where: any,
    limit: number,
    offset: number,
  ): Promise<NotificationRecord[]> {
    return this.prisma.notification.findMany({
      where,
      orderBy: { created_at: 'desc' },
      take: limit,
      skip: offset,
    });
  }

  async countMatching(where: any): Promise<number> {
    return this.prisma.notification.count({ where });
  }

  async countUnreadMatching(where: any): Promise<number> {
    return this.prisma.notification.count({
      where: {
        ...where,
        is_read: false,
      },
    });
  }

  async findVisibleById(
    id: string,
    targetUsers: string[],
  ): Promise<NotificationRecord | null> {
    return this.prisma.notification.findFirst({
      where: {
        id,
        user_id: { in: targetUsers },
      },
    });
  }

  async markAsRead(id: string): Promise<NotificationRecord> {
    return this.prisma.notification.update({
      where: { id },
      data: { is_read: true },
    });
  }

  async markAllAsRead(where: any): Promise<{ count: number }> {
    return this.prisma.notification.updateMany({
      where,
      data: { is_read: true },
    });
  }

  async softDelete(id: string): Promise<NotificationRecord> {
    return this.prisma.notification.delete({
      where: { id },
    });
  }
  async findOwnedById(
    id: string,
    targetUsers: string[],
  ): Promise<NotificationRecord | null> {
    return this.prisma.notification.findFirst({
      where: { id, user_id: { in: targetUsers } },
    });
  }
}

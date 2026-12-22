import type { CreateNotificationParams } from '../types/notification.types.js';
import type { NotificationRecord } from '../../../shared/types/persistence-records.js';

export const NOTIFICATION_REPOSITORY = Symbol('NOTIFICATION_REPOSITORY');

export interface NotificationRepository {
  create(
    uid: string,
    params: CreateNotificationParams,
  ): Promise<NotificationRecord>;
  findMatching(
    where: any,
    limit: number,
    offset: number,
  ): Promise<NotificationRecord[]>;
  countMatching(where: any): Promise<number>;
  countUnreadMatching(where: any): Promise<number>;
  findVisibleById(
    id: string,
    targetUsers: string[],
  ): Promise<NotificationRecord | null>;
  markAsRead(id: string): Promise<NotificationRecord>;
  markAllAsRead(where: any): Promise<{ count: number }>;
  softDelete(id: string): Promise<NotificationRecord>;
  findOwnedById(
    id: string,
    targetUsers: string[],
  ): Promise<NotificationRecord | null>;
}

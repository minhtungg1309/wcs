import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
} from '@nestjs/websockets';
import { Inject } from '@nestjs/common';
import { Namespace, Socket } from 'socket.io';
import { OnEvent } from '@nestjs/event-emitter';
import { JwtService } from '@nestjs/jwt';
import { JwtStrategy } from '../auth/strategies/jwt.strategy.js';
import { AuthService } from '../auth/auth.service.js';
import { APPROVE_PERMISSION } from '../auth/constants/permission-codes.js';
import { hasAllPermissions } from '../auth/utils/permission-match.util.js';
import { WarehouseAccessRepository } from '../auth/repositories/warehouse-access.repository.js';
import type {
  AuthenticatedUser,
  JwtPayload,
} from '../auth/types/authenticated-user.interface.js';

@WebSocketGateway({ namespace: '/realtime', cors: { origin: false } })
export class RealtimeGateway implements OnGatewayConnection {
  @WebSocketServer() server: Namespace;
  constructor(
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(JwtStrategy) private readonly strategy: JwtStrategy,
    @Inject(WarehouseAccessRepository)
    private readonly access: WarehouseAccessRepository,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}
  private isApprover(user: AuthenticatedUser): Promise<boolean> {
    if (user.permissions)
      return Promise.resolve(
        hasAllPermissions(user.permissions, [APPROVE_PERMISSION]),
      );
    return this.auth.hasPermission(user.id, APPROVE_PERMISSION);
  }
  private async authenticate(client: Socket): Promise<AuthenticatedUser> {
    const token: unknown = client.handshake.auth?.token;
    if (typeof token !== 'string') throw new Error('Authentication required');
    const payload = this.jwt.verify<JwtPayload & { ath?: string }>(token, {
      audience: 'realtime',
    });
    if (!payload.ath) throw new Error('Parent session required');
    return this.strategy.validate(
      {
        headers: { authorization: `Bearer ${token}` },
        parentTokenHash: payload.ath,
      },
      { ...payload, aud: 'api' },
    );
  }
  async handleConnection(client: Socket) {
    try {
      const user = await this.authenticate(client);
      client.data.user = user;
      await client.join(`user_${user.id}`);
      await client.join('user_ALL_USERS');
      if (await this.isApprover(user)) await client.join('user_ALL_APPROVERS');
      const token = this.jwt.decode(client.handshake.auth.token) as {
        exp: number;
      };
      const timer = setTimeout(
        () => client.disconnect(true),
        Math.max(0, token.exp * 1000 - Date.now()),
      );
      client.once('disconnect', () => clearTimeout(timer));
      timer.unref();
    } catch {
      client.disconnect(true);
    }
  }
  @SubscribeMessage('join_warehouse')
  async handleJoinWarehouse(client: Socket, warehouseId: string) {
    try {
      const user = await this.authenticate(client);
      await this.access.assert(user.id, warehouseId);
      await client.join(`warehouse_${warehouseId}`);
      return { event: 'joined', warehouseId };
    } catch {
      return { event: 'error', message: 'Không được truy cập kho' };
    }
  }
  @SubscribeMessage('leave_warehouse')
  async handleLeaveWarehouse(client: Socket, warehouseId: string) {
    await client.leave(`warehouse_${warehouseId}`);
    return { event: 'left', warehouseId };
  }
  @SubscribeMessage('JOIN_PICKING_ROOM')
  async handleJoinPickingRoom(
    client: Socket,
    payload: { warehouseId?: string },
  ) {
    if (payload?.warehouseId)
      return this.handleJoinWarehouse(client, payload.warehouseId);
    try {
      await this.authenticate(client);
      return { event: 'joined_picking_room' };
    } catch {
      client.disconnect(true);
    }
  }
  @SubscribeMessage('JOIN_USER_ROOM')
  async handleJoinUserRoom(client: Socket) {
    try {
      const user = await this.authenticate(client);
      await client.join(`user_${user.id}`);
      return { event: 'joined_user_room' };
    } catch {
      client.disconnect(true);
    }
  }
  private async deliver(
    event: string,
    payload: unknown,
    rooms?: string[],
    warehouseId?: string,
  ) {
    const sockets = rooms?.length
      ? await this.server.in(rooms).fetchSockets()
      : await this.server.fetchSockets();
    for (const remote of sockets) {
      const client = this.server.sockets.get(remote.id);
      if (!client) continue;
      try {
        const user = await this.authenticate(client);
        if (
          rooms?.includes('user_ALL_APPROVERS') &&
          !(await this.isApprover(user))
        ) {
          await client.leave('user_ALL_APPROVERS');
          continue;
        }
        if (warehouseId) await this.access.assert(user.id, warehouseId);
        client.emit(event, payload);
      } catch {
        client.disconnect(true);
      }
    }
  }
  @OnEvent('location.status.updated') async handleLocationStatusUpdate(
    payload: any,
  ) {
    if (payload.warehouse_id)
      await this.deliver(
        'location_status_updates',
        payload,
        [`warehouse_${payload.warehouse_id}`],
        payload.warehouse_id,
      );
  }
  @OnEvent('job.status.updated') async handleJobStatusUpdate(payload: any) {
    const id = payload.warehouse_id || payload.warehouseId;
    if (id)
      await this.deliver(
        'job_status_updates',
        payload,
        [`warehouse_${id}`],
        id,
      );
  }
  @OnEvent('picking.status.updated') async handlePickingStatusUpdate(
    payload: any,
  ) {
    const id = payload.warehouse_id || payload.warehouseId;
    if (id) {
      await this.deliver(
        'picking_status_updates',
        payload,
        [`warehouse_${id}`],
        id,
      );
      await this.deliver(
        'PICKING_BADGE_UPDATE',
        payload,
        [`warehouse_${id}`],
        id,
      );
    }
  }
  @OnEvent('notification.created') async handleNotificationCreated(payload: {
    notification: any;
    targetUserIds?: string[];
  }) {
    const id = payload.notification?.warehouse_id;
    const rooms = payload.targetUserIds?.length
      ? payload.targetUserIds.map((user) => `user_${user}`)
      : id
        ? [`warehouse_${id}`]
        : undefined;
    await this.deliver('NEW_NOTIFICATION', payload.notification, rooms, id);
    // A badge invalidation carries no notification contents.
    await this.deliver('PICKING_BADGE_UPDATE', { warehouseId: id }, rooms, id);
  }
  @OnEvent('notification.read') async handleNotificationRead(payload: any) {
    const id = payload.user_id || payload.userId;
    if (id) await this.deliver('NOTIFICATION_READ', payload, [`user_${id}`]);
  }
}

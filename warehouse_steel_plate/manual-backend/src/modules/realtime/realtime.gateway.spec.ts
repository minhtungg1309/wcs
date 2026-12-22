import { describe, expect, it, vi } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import type { Namespace, Socket } from 'socket.io';
import { RealtimeGateway } from './realtime.gateway.js';
import type { JwtStrategy } from '../auth/strategies/jwt.strategy.js';
import type { AuthService } from '../auth/auth.service.js';
import type { WarehouseAccessRepository } from '../auth/repositories/warehouse-access.repository.js';

describe('realtime authorization', () => {
  const jwt = new JwtService({ secret: 'socket-test-only' });
  function fixture(audience = 'realtime') {
    const strategy = {
      validate: vi
        .fn()
        .mockResolvedValue({ id: 'actor', username: 'actor', roles: [] }),
    };
    const access = { assert: vi.fn().mockResolvedValue(undefined) };
    const auth = { hasPermission: vi.fn().mockResolvedValue(false) };
    const socket = {
      id: 'socket-1',
      handshake: {
        auth: {
          token: jwt.sign(
            { sub: 'actor', ver: 'v1', ath: 'parent-hash', aud: audience },
            { expiresIn: 60 },
          ),
        },
      },
      data: {},
      join: vi.fn(),
      leave: vi.fn(),
      once: vi.fn(),
      disconnect: vi.fn(),
      emit: vi.fn(),
    };
    const gateway = new RealtimeGateway(
      jwt,
      strategy as unknown as JwtStrategy,
      access as unknown as WarehouseAccessRepository,
      auth as unknown as AuthService,
    );
    gateway.server = {
      sockets: new Map([[socket.id, socket]]),
      in: vi
        .fn()
        .mockReturnValue({ fetchSockets: vi.fn().mockResolvedValue([socket]) }),
      fetchSockets: vi.fn().mockResolvedValue([socket]),
    } as unknown as Namespace;
    return {
      gateway,
      socket: socket as unknown as Socket,
      strategy,
      access,
      auth,
      mock: socket,
    };
  }
  it('rejects access tokens as realtime tickets', async () => {
    const f = fixture('api');
    await f.gateway.handleConnection(f.socket);
    expect(f.mock.disconnect).toHaveBeenCalledWith(true);
  });
  it('checks warehouse membership before joining', async () => {
    const f = fixture();
    f.access.assert.mockRejectedValue(new Error('Forbidden'));
    await f.gateway.handleJoinWarehouse(f.socket, 'other');
    expect(f.mock.join).not.toHaveBeenCalled();
  });
  it('does not emit data after session revocation', async () => {
    const f = fixture();
    f.strategy.validate.mockRejectedValue(new Error('Revoked'));
    await f.gateway.handleLocationStatusUpdate({ warehouse_id: 'warehouse-1' });
    expect(f.mock.emit).not.toHaveBeenCalled();
    expect(f.mock.disconnect).toHaveBeenCalled();
  });
  it('joins the approver room only with the approve permission', async () => {
    const f = fixture();
    await f.gateway.handleConnection(f.socket);
    expect(f.auth.hasPermission).toHaveBeenCalledWith(
      'actor',
      'STOCK_PICKING:APPROVE',
    );
    expect(f.mock.join).not.toHaveBeenCalledWith('user_ALL_APPROVERS');

    const approver = fixture();
    approver.auth.hasPermission.mockResolvedValue(true);
    await approver.gateway.handleConnection(approver.socket);
    expect(approver.mock.join).toHaveBeenCalledWith('user_ALL_APPROVERS');
  });
  it('drops approver broadcasts once the permission is revoked', async () => {
    const f = fixture();
    await f.gateway.handleNotificationCreated({
      notification: { id: 'n1' },
      targetUserIds: ['ALL_APPROVERS'],
    });
    expect(f.mock.emit).not.toHaveBeenCalled();
    expect(f.mock.leave).toHaveBeenCalledWith('user_ALL_APPROVERS');
  });
  it('does not broadcast location payloads lacking a warehouse', async () => {
    const f = fixture();
    await f.gateway.handleLocationStatusUpdate({ location_id: 'location-1' });
    expect(f.mock.emit).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash } from 'node:crypto';
import { AuthService } from './auth.service.js';
import type { AuthRepository } from './repositories/auth.repository.interface.js';
import { allowedDuringPasswordChange } from './guards/policy-auth.guard.js';
import { WarehouseScopeGuard } from './guards/warehouse-scope.guard.js';
import type { WarehouseAccessRepository } from './repositories/warehouse-access.repository.js';
import { activeRoleCodes } from './utils/role-codes.util.js';
import { isAdmin } from './constants/roles.js';
import { stripApiPrefix } from './utils/request-path.util.js';

describe('activeRoleCodes', () => {
  it('keeps non-empty role codes', () => {
    expect(
      activeRoleCodes([
        { role: { code: 'ADMIN' } },
        { role: { code: '' } },
        { role: { code: null } },
      ]),
    ).toEqual(['ADMIN']);
  });
});

describe('isAdmin', () => {
  it('recognises the ADMIN role code only', () => {
    expect(isAdmin(['USER', 'ADMIN'])).toBe(true);
    expect(isAdmin(['admin'])).toBe(false);
    expect(isAdmin(undefined)).toBe(false);
  });
});

describe('stripApiPrefix', () => {
  it('removes only a whole /api segment', () => {
    expect(stripApiPrefix('/api/accounts')).toBe('/accounts');
    expect(stripApiPrefix('/api')).toBe('');
    expect(stripApiPrefix('/apiary/x')).toBe('/apiary/x');
  });
});

describe('allowedDuringPasswordChange', () => {
  it.each([
    ['GET', '/authorization/me'],
    ['GET', '/accounts/u1/profile'],
    ['PATCH', '/accounts/update_password/u1'],
    ['POST', '/authorization/logout'],
    ['POST', '/authorization/logout-all'],
  ])('allows %s %s', (method, path) => {
    expect(allowedDuringPasswordChange(method, path, 'u1')).toBe(true);
  });

  it.each([
    ['GET', '/accounts/u2/profile'],
    ['PATCH', '/accounts/update_password/u2'],
    ['POST', '/authorization/socket-token'],
    ['DELETE', '/authorization/me'],
    ['GET', '/warehouse'],
  ])('blocks %s %s', (method, path) => {
    expect(allowedDuringPasswordChange(method, path, 'u1')).toBe(false);
  });
});

describe('AuthService.issueSocketToken', () => {
  it('binds a short-lived realtime ticket to the HTTP session', () => {
    const jwt = new JwtService({ secret: 'test-secret' });
    const service = new AuthService({} as AuthRepository, jwt);
    const session = jwt.sign({
      sub: 'u1',
      username: 'op',
      ver: '123',
      aud: 'api',
    });

    const ticket = jwt.verify<Record<string, unknown>>(
      service.issueSocketToken(session),
      { audience: 'realtime' },
    );

    expect(ticket).toMatchObject({ sub: 'u1', username: 'op', ver: '123' });
    expect(ticket.ath).toBe(createHash('sha256').update(session).digest('hex'));
    expect((ticket.exp as number) - (ticket.iat as number)).toBe(60);
  });

  it('rejects a token it did not sign', () => {
    const service = new AuthService(
      {} as AuthRepository,
      new JwtService({ secret: 'test-secret' }),
    );
    const forged = new JwtService({ secret: 'other' }).sign({ sub: 'u1' });
    expect(() => service.issueSocketToken(forged)).toThrow();
  });
});

describe('WarehouseScopeGuard', () => {
  function run(
    request: Record<string, unknown>,
    owner: Record<string, string> = {},
    allowed: string[] | null = ['w1'],
  ) {
    const access = {
      allowedIds: vi.fn(async () => allowed),
      warehouseOf: vi.fn(
        async (_entity: string, id: string) => owner[id] ?? null,
      ),
    };
    const req = {
      method: 'GET',
      params: {},
      query: {},
      body: {},
      user: { id: 'u1' },
      ...request,
    };
    const context = {
      getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    const guard = new WarehouseScopeGuard(
      access as unknown as WarehouseAccessRepository,
    );
    return { result: guard.canActivate(context), req, access };
  }

  it('ignores routes outside /warehouse', async () => {
    await expect(run({ path: '/api/accounts' }).result).resolves.toBe(true);
  });

  it('lets anyone list warehouses but only global accounts create one', async () => {
    const list = run({ path: '/api/warehouse' });
    await expect(list.result).resolves.toBe(true);
    expect(list.req).toMatchObject({
      warehouseList: true,
      allowedWarehouseIds: ['w1'],
    });
    await expect(
      run({ path: '/api/warehouse', method: 'POST' }).result,
    ).rejects.toThrow(ForbiddenException);
    await expect(
      run({ path: '/api/warehouse', method: 'POST' }, {}, null).result,
    ).resolves.toBe(true);
  });

  it('blocks a warehouse the account is not assigned', async () => {
    await expect(
      run({ path: '/api/warehouse/w2', params: { id: 'w2' } }).result,
    ).rejects.toThrow('Bạn không được truy cập kho này');
  });

  it('rejects body references that belong to another warehouse', async () => {
    const { result } = run(
      {
        path: '/api/warehouse/w1/towers',
        method: 'PUT',
        params: { warehouse_id: 'w1' },
        body: { towers: [{ id: 't-other' }] },
      },
      { w1: 'w1', 't-other': 'w2' },
    );
    await expect(result).rejects.toThrow(
      'Dữ liệu không thuộc kho được yêu cầu',
    );
  });

  it('accepts references inside the addressed warehouse, including id lists', async () => {
    const { result } = run(
      {
        path: '/api/warehouse/w1/zones',
        method: 'PUT',
        params: { warehouse_id: 'w1' },
        body: { node_ids: ['n1'], tower_id: 't1', zones: [{ id: 'z1' }] },
      },
      { w1: 'w1', n1: 'w1', t1: 'w1', z1: 'w1' },
    );
    await expect(result).resolves.toBe(true);
  });

  it('does not treat inherited object keys such as "constructor" as references', async () => {
    const { result, access } = run(
      {
        path: '/api/warehouse/w1',
        method: 'PATCH',
        params: { id: 'w1' },
        body: { constructor: 'x', toString: 'y' },
      },
      { w1: 'w1' },
    );
    await expect(result).resolves.toBe(true);
    expect(access.warehouseOf).not.toHaveBeenCalled();
  });
});

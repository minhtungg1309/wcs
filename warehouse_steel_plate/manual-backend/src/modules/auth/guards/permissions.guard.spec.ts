import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { AuthService } from '../auth.service.js';
import { PermissionsGuard } from './permissions.guard.js';
import type { AuthenticatedUser } from '../types/authenticated-user.interface.js';

function setup(user: Partial<AuthenticatedUser>, required = ['ACCOUNT:READ']) {
  const reflector = {
    getAllAndOverride: vi.fn((key: string) =>
      key === 'permissions' ? required : undefined,
    ),
  } as unknown as Reflector;
  const auth = { getUserPermissions: vi.fn(async () => ['ACCOUNT:READ']) };
  const context = {
    getType: () => 'http',
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ user, params: {} }) }),
  } as unknown as ExecutionContext;
  const guard = new PermissionsGuard(reflector, auth as unknown as AuthService);
  return { guard, auth, context };
}

describe('PermissionsGuard', () => {
  it('uses the permissions already loaded for the request without querying again', async () => {
    const { guard, auth, context } = setup({
      id: 'u1',
      permissions: ['ACCOUNT:READ'],
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(auth.getUserPermissions).not.toHaveBeenCalled();
  });

  it('denies when the loaded permissions lack the required code', async () => {
    const { guard, auth, context } = setup({ id: 'u1', permissions: [] });
    await expect(guard.canActivate(context)).resolves.toBe(false);
    expect(auth.getUserPermissions).not.toHaveBeenCalled();
  });

  it('falls back to a database read when the request carries no permissions', async () => {
    const { guard, auth, context } = setup({ id: 'u1' });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(auth.getUserPermissions).toHaveBeenCalledWith('u1');
  });
});

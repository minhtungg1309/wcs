import { describe, expect, it } from 'vitest';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { RolesGuard } from './roles.guard.js';
import { ROLES_KEY } from '../decorators/roles.decorator.js';

describe('RolesGuard', () => {
  const handler = () => undefined;
  function context(user?: object): ExecutionContext {
    return {
      getType: () => 'http',
      getHandler: () => handler,
      getClass: () => Object,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as unknown as ExecutionContext;
  }
  it('accepts any matching role from the authenticated roles array', () => {
    Reflect.defineMetadata(ROLES_KEY, ['ADMIN', 'MANAGER'], handler);
    expect(
      new RolesGuard(new Reflector()).canActivate(
        context({ roles: ['OPERATOR', 'MANAGER'] }),
      ),
    ).toBe(true);
  });
  it('denies missing users and roles without a match', () => {
    Reflect.defineMetadata(ROLES_KEY, ['ADMIN'], handler);
    const guard = new RolesGuard(new Reflector());
    expect(guard.canActivate(context())).toBe(false);
    expect(guard.canActivate(context({ roles: ['OPERATOR'] }))).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { AuthModule } from '../src/modules/auth/auth.module.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { AccountModule } from '../src/modules/system/accounts/account.module.js';
import { AccountService } from '../src/modules/system/accounts/account.service.js';
import { RoleModule } from '../src/modules/system/roles/role.module.js';
import { RoleService } from '../src/modules/system/roles/role.service.js';
import { ConfigService } from '@nestjs/config';

describe('feature module boundaries', () => {
  it('can compose authentication without account administration', async () => {
    const module = await Test.createTestingModule({
      imports: [AuthModule],
    })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({ JWT_SECRET: 'feature-module-test-secret-only' }),
      )
      .compile();
    try {
      expect(module.get(AuthService)).toBeInstanceOf(AuthService);
      expect(() => module.get(AccountService)).toThrow();
      expect(() => module.get(RoleService)).toThrow();
    } finally {
      await module.close();
    }
  });

  it('allows administration modules to be composed independently', async () => {
    const module = await Test.createTestingModule({
      imports: [AccountModule, RoleModule],
    }).compile();
    try {
      expect(module.get(AccountService)).toBeInstanceOf(AccountService);
      expect(module.get(RoleService)).toBeInstanceOf(RoleService);
      expect(() => module.get(AuthService)).toThrow();
    } finally {
      await module.close();
    }
  });
});

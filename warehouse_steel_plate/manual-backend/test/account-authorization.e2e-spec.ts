import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { vi } from 'vitest';
import request from 'supertest';
import { AuthModule } from '../src/modules/auth/auth.module.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { JWT_STRATEGY_REPOSITORY } from '../src/modules/auth/repositories/jwt.repository.interface.js';
import { TokenRevocationService } from '../src/modules/auth/services/token-revocation.service.js';
import { AccountController } from '../src/modules/system/accounts/account.controller.js';
import { AccountService } from '../src/modules/system/accounts/account.service.js';
import { ACCOUNT_REPOSITORY } from '../src/modules/system/accounts/repositories/account.repository.interface.js';
import { ResponseInterceptor } from '../src/common/interceptors/response.interceptor.js';
import { hashPassword } from '../src/modules/auth/utils/password.util.js';

describe('account authorization and serialization', () => {
  let app: INestApplication;
  let token: string;
  const actor = {
    id: 'actor',
    code: 'actor',
    username: 'actor',
    email: 'a@example.test',
    name: 'Actor',
    is_active: true,
    is_deleted: false,
    roles: ['OPERATOR'],
  };
  const auth = {
    getUserPermissions: vi
      .fn()
      .mockResolvedValue(['ACCOUNT:CREATE', 'ACCOUNT:UPDATE']),
  };
  const account = {
    ...actor,
    // Filled in beforeAll: hashPassword is async and cannot run here.
    password: '',
    created_at: new Date(),
    updated_at: new Date(),
    roles: [],
    is_all_warehouses: false,
    warehouses: [],
  };
  const repository = {
    setActive: vi.fn().mockResolvedValue(account),
    findById: vi.fn().mockResolvedValue(account),
    updatePassword: vi.fn(),
    createWithRoles: vi.fn(),
    findAvatarById: vi.fn(),
    updateAdmin: vi.fn(),
    findDuplicateAccount: vi.fn().mockResolvedValue(null),
    findIdentifierConflict: vi.fn().mockResolvedValue(null),
    findWithRoles: vi.fn().mockResolvedValue(account),
    findWarehouseSummaries: vi.fn().mockResolvedValue([]),
    findAllWarehouses: vi.fn().mockResolvedValue([]),
  };
  beforeAll(async () => {
    account.password = await hashPassword('Old-synthetic-password');
    const module = await Test.createTestingModule({
      imports: [AuthModule],
      controllers: [AccountController],
      providers: [
        AccountService,
        { provide: ACCOUNT_REPOSITORY, useValue: repository },
        { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
      ],
    })
      .overrideProvider(ConfigService)
      .useValue(new ConfigService({ JWT_SECRET: 'account-test-only' }))
      .overrideProvider(JWT_STRATEGY_REPOSITORY)
      .useValue({ findAccountForValidation: vi.fn().mockResolvedValue(actor) })
      .overrideProvider(AuthService)
      .useValue(auth)
      .overrideProvider(TokenRevocationService)
      .useValue({ isTokenRevoked: vi.fn().mockResolvedValue(false) })
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    token = module
      .get(JwtService)
      .sign({ sub: 'actor', username: 'actor', aud: 'api', ver: 'v' });
  });
  beforeEach(() => vi.clearAllMocks());
  afterAll(async () => {
    await app.close();
  });
  it('does not return password hashes when toggling status', async () => {
    const response = await request(app.getHttpServer())
      .patch('/accounts/actor/toggle-active')
      .set('Authorization', `Bearer ${token}`)
      .send({ is_active: true })
      .expect(200);
    expect(response.body.data).not.toHaveProperty('password');
  });
  it('forbids disabling or deleting one’s own account over HTTP', async () => {
    await request(app.getHttpServer())
      .patch('/accounts/actor/toggle-active')
      .set('Authorization', `Bearer ${token}`)
      .send({ is_active: false })
      .expect(403);
    expect(repository.setActive).not.toHaveBeenCalled();
  });
  it('prevents a non-admin from assigning roles through account updates', async () => {
    await request(app.getHttpServer())
      .put('/accounts/admin/actor')
      .set('Authorization', `Bearer ${token}`)
      .send({ role_ids: ['00000000-0000-4000-8000-000000000001'] })
      .expect(403);
    expect(repository.updateAdmin).not.toHaveBeenCalled();
  });

  it('prevents assigning privileged roles through account creation', async () => {
    await request(app.getHttpServer())
      .post('/accounts')
      .set('Authorization', `Bearer ${token}`)
      .send({
        code: 'NEW1',
        username: 'new-user',
        email: 'new@example.test',
        role_ids: ['00000000-0000-4000-8000-000000000001'],
      })
      .expect(403);
    expect(repository.createWithRoles).not.toHaveBeenCalled();
  });
  it('rejects assigning two roles at the HTTP boundary', async () => {
    await request(app.getHttpServer())
      .put('/accounts/admin/actor')
      .set('Authorization', `Bearer ${token}`)
      .send({
        role_ids: [
          '00000000-0000-4000-8000-000000000001',
          '00000000-0000-4000-8000-000000000002',
        ],
      })
      .expect(400);
    expect(repository.updateAdmin).not.toHaveBeenCalled();
  });
  it('accepts and persists the avatar when creating an account', async () => {
    repository.createWithRoles.mockResolvedValueOnce({
      id: 'new-avatar',
      password: 'hash',
      avatar: '/media/file/avatar.png',
    });
    const response = await request(app.getHttpServer())
      .post('/accounts')
      .set('Authorization', `Bearer ${token}`)
      .send({
        username: 'new-avatar',
        email: 'new-avatar@example.test',
        avatar: '/media/file/avatar.png',
      })
      .expect(201);
    expect(response.body.data.avatar).toBe('/media/file/avatar.png');
    expect(repository.createWithRoles.mock.calls[0]![1]).toMatchObject({
      avatar: '/media/file/avatar.png',
    });
    expect(response.body.data).not.toHaveProperty('password');
  });
  it('protects direct account reads while allowing the owner profile', async () => {
    await request(app.getHttpServer())
      .get('/accounts/other')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/accounts/actor/profile')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });
  it('lets a role without ACCOUNT:READ see only its own profile and warehouses', async () => {
    for (const path of ['profile', 'warehouses']) {
      await request(app.getHttpServer())
        .get(`/accounts/other/${path}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
      await request(app.getHttpServer())
        .get(`/accounts/actor/${path}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
    }
  });
  it('grants reading other profiles by ACCOUNT:READ, not by role name', async () => {
    auth.getUserPermissions.mockResolvedValueOnce(['ACCOUNT:READ']);
    await request(app.getHttpServer())
      .get('/accounts/other/profile')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });
  it('denies another account password change and requires the old password for the owner', async () => {
    await request(app.getHttpServer())
      .patch('/accounts/update_password/other')
      .set('Authorization', `Bearer ${token}`)
      .send({ new_password: 'New-synthetic-password' })
      .expect(403);
    await request(app.getHttpServer())
      .patch('/accounts/update_password/actor')
      .set('Authorization', `Bearer ${token}`)
      .send({ new_password: 'New-synthetic-password' })
      .expect(400);
    expect(repository.updatePassword).not.toHaveBeenCalled();
  });
  it('rejects a wrong old password and accepts the correct one', async () => {
    // Guards against a missing await on verifyPassword: a pending Promise is
    // truthy and would let any old password through.
    await request(app.getHttpServer())
      .patch('/accounts/update_password/actor')
      .set('Authorization', `Bearer ${token}`)
      .send({
        old_password: 'Wrong-synthetic-password',
        new_password: 'New-synthetic-password',
      })
      .expect(400);
    expect(repository.updatePassword).not.toHaveBeenCalled();

    await request(app.getHttpServer())
      .patch('/accounts/update_password/actor')
      .set('Authorization', `Bearer ${token}`)
      .send({
        old_password: 'Old-synthetic-password',
        new_password: 'New-synthetic-password',
      })
      .expect(200);
    expect(repository.updatePassword).toHaveBeenCalledOnce();
    const [, storedHash] = repository.updatePassword.mock.calls[0]!;
    expect(storedHash).toMatch(/^\$2[aby]\$10\$/);
  });
});

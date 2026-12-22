import { AuthService } from '../src/modules/auth/auth.service.js';
import { TokenRevocationService } from '../src/modules/auth/services/token-revocation.service.js';
import { WarehouseAccessRepository } from '../src/modules/auth/repositories/warehouse-access.repository.js';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { MediaService } from '../src/modules/media/media.service.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;
  const database = {
    account: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
    },
    role: { findMany: vi.fn(), count: vi.fn() },
    permission: { findMany: vi.fn(), count: vi.fn() },
    resource: { findMany: vi.fn(), count: vi.fn() },
    action: { findMany: vi.fn() },
    warehouse: { findMany: vi.fn() },
    menu: { findMany: vi.fn() },
    /** JwtStrategy reads account, roles and permissions in one raw query. */
    $queryRaw: vi.fn(),
  };
  let token: string;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(database)
      .overrideProvider(MediaService)
      .useValue({})
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          JWT_SECRET: 'http-test-secret-only',
          JWT_EXPIRES_IN: '1h',
        }),
      )
      .overrideProvider(TokenRevocationService)
      .useValue({
        isTokenRevoked: vi.fn().mockResolvedValue(false),
      })
      .overrideProvider(WarehouseAccessRepository)
      .useValue({
        allowedIds: vi.fn().mockResolvedValue(null),
        warehouseOf: vi.fn().mockResolvedValue('warehouse-1'),
        assert: vi.fn().mockResolvedValue(undefined),
      })
      .overrideProvider(AuthService)
      .useValue({
        getUserPermissions: vi
          .fn()
          .mockResolvedValue([
            'WAREHOUSE:READ',
            'ACCOUNT:READ',
            'ROLE:READ',
            'PERMISSION:READ',
            'RESOURCE:READ',
            'ACTION:READ',
            'MENU:READ',
          ]),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
    vi.clearAllMocks();
    database.$queryRaw.mockResolvedValue([
      {
        id: 'account-1',
        code: 'A1',
        username: 'admin',
        name: 'Admin',
        email: 'admin@example.test',
        is_active: true,
        is_deleted: false,
        roles: [],
        permissions: [
          'WAREHOUSE:READ',
          'ACCOUNT:READ',
          'ROLE:READ',
          'PERMISSION:READ',
          'RESOURCE:READ',
          'ACTION:READ',
          'MENU:READ',
        ],
      },
    ]);
    token = moduleFixture.get(JwtService).sign({
      aud: 'api',
      ver: 'test-version',
      sub: 'account-1',
      username: 'admin',
    });
  });

  it('/api (GET)', () => {
    return request(app.getHttpServer())
      .get('/api')
      .expect(200)
      .expect({ success: true, data: 'Hello World!' });
  });

  it('keeps warehouse routes protected after module relocation', async () => {
    await request(app.getHttpServer()).get('/api/warehouse').expect(401);
    expect(database.warehouse.findMany).not.toHaveBeenCalled();
  });

  it('resolves warehouse facade, focused service and repository for an authenticated request', async () => {
    database.warehouse.findMany.mockResolvedValue([
      { id: 'warehouse-1', name: 'Main warehouse' },
    ]);
    const response = await request(app.getHttpServer())
      .get('/api/warehouse')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(response.body).toMatchObject({
      success: true,
      meta: { total: 1 },
      data: [{ id: 'warehouse-1' }],
    });
    expect(database.warehouse.findMany).toHaveBeenCalledOnce();
  });

  it('resolves menu controller from its own feature module', async () => {
    database.menu.findMany.mockResolvedValue([]);
    const response = await request(app.getHttpServer())
      .get('/api/menu/tree')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(response.body).toEqual({ success: true, data: [] });
    expect(database.menu.findMany).toHaveBeenCalledOnce();
  });

  it('rejects malformed login requests before reaching persistence', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/authorization')
      .send({ unexpected: true })
      .expect(400);
    expect(response.body).toMatchObject({
      success: false,
      error: { code: 'VALIDATION_ERROR', details: expect.any(Array) },
    });
    expect(database.account.findFirst).not.toHaveBeenCalled();
  });

  it.each([
    ['accounts', 'account'],
    ['roles', 'role'],
    ['permissions', 'permission'],
    ['resources', 'resource'],
    ['actions', 'action'],
  ] as const)(
    'keeps /api/%s wired and protected as an independent module',
    async (route, model) => {
      database[model].findMany.mockResolvedValue([]);
      if ('count' in database[model])
        (
          database[model] as { count: ReturnType<typeof vi.fn> }
        ).count.mockResolvedValue(0);
      database.warehouse.findMany.mockResolvedValue([]);
      await request(app.getHttpServer()).get(`/api/${route}`).expect(401);
      const response = await request(app.getHttpServer())
        .get(`/api/${route}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(response.body).toMatchObject({ success: true, data: [] });
      expect(database[model].findMany).toHaveBeenCalledOnce();
    },
  );

  afterEach(async () => {
    await app.close();
  });
});

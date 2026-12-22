import { TokenRevocationService } from '../src/modules/auth/services/token-revocation.service.js';
import { WarehouseAccessRepository } from '../src/modules/auth/repositories/warehouse-access.repository.js';
import { Controller, Get, Post, INestApplication } from '@nestjs/common';
import { Public } from '../src/modules/auth/decorators/public.decorator.js';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { vi } from 'vitest';
import request from 'supertest';
import { AuthModule } from '../src/modules/auth/auth.module.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { JWT_STRATEGY_REPOSITORY } from '../src/modules/auth/repositories/jwt.repository.interface.js';
import { Roles } from '../src/modules/auth/decorators/roles.decorator.js';
import { Permissions } from '../src/modules/auth/decorators/permissions.decorator.js';

@Controller('policy')
class PolicyController {
  @Get('public') @Public() public() {
    return 'public';
  }
  @Get('plain') plain() {
    return 'plain';
  }
  @Get('role') @Roles('ADMIN') role() {
    return 'role accepted';
  }
  @Get('permissions')
  @Permissions('ACCOUNT_READ', 'ACCOUNT_UPDATE')
  permissions() {
    return 'permissions accepted';
  }
  @Get('combined') @Roles('ADMIN') @Permissions('ACCOUNT_UPDATE') combined() {
    return 'combined accepted';
  }
}

/** Mirrors the media download routes, which accept the session cookie. */
@Controller('media')
class MediaLikeController {
  @Get('file/*') download() {
    return 'file';
  }
  @Post('file/*') mutate() {
    return 'mutated';
  }
}

describe('auth policy enforcement', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const accounts = { findAccountForValidation: vi.fn() };
  const auth = {
    getUserPermissions: vi.fn(),
    login: vi.fn(),
    issueSocketToken: vi.fn(),
  };
  const account = {
    id: '1',
    code: 'A1',
    username: 'admin',
    name: 'Admin',
    email: 'a@example.test',
    is_active: true,
    is_deleted: false,
    /** Role codes, as the repository returns them; never display names. */
    roles: ['ADMIN'],
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AuthModule],
      controllers: [PolicyController, MediaLikeController],
    })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          JWT_SECRET: 'auth-policy-tests-secret-only',
          JWT_EXPIRES_IN: '2h',
        }),
      )
      .overrideProvider(JWT_STRATEGY_REPOSITORY)
      .useValue(accounts)
      .overrideProvider(AuthService)
      .useValue(auth)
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
      .compile();
    jwt = module.get(JwtService);
    app = module.createNestApplication();
    await app.init();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    auth.issueSocketToken.mockImplementation((accessToken: string) =>
      new AuthService({} as never, jwt).issueSocketToken(accessToken),
    );
    accounts.findAccountForValidation.mockResolvedValue(account);
    auth.getUserPermissions.mockResolvedValue([
      'ACCOUNT_READ',
      'ACCOUNT_UPDATE',
    ]);
  });
  afterAll(async () => {
    await app.close();
  });
  const token = () =>
    jwt.sign({ aud: 'api', ver: 'test-version', sub: '1', username: 'admin' });

  it('serves @Public() routes without authentication', async () => {
    await request(app.getHttpServer()).get('/policy/public').expect(200);
    expect(accounts.findAccountForValidation).not.toHaveBeenCalled();
  });
  it('requires authentication on routes without any decorator', async () => {
    await request(app.getHttpServer()).get('/policy/plain').expect(401);
    expect(accounts.findAccountForValidation).not.toHaveBeenCalled();
    await request(app.getHttpServer())
      .get('/policy/plain')
      .set('Authorization', `Bearer ${token()}`)
      .expect(200);
  });
  it('keeps the login endpoint public', async () => {
    auth.login.mockResolvedValue({ status: 'success' });
    await request(app.getHttpServer())
      .post('/authorization')
      .send({ username: 'x', password: 'y' })
      .expect(201);
    expect(auth.login).toHaveBeenCalledOnce();
    expect(accounts.findAccountForValidation).not.toHaveBeenCalled();
  });
  it('rejects media downloads without a session', async () => {
    await request(app.getHttpServer()).get('/media/file/doc.pdf').expect(401);
  });
  it('accepts the session cookie for media downloads', async () => {
    await request(app.getHttpServer())
      .get('/media/file/doc.pdf')
      .set('Cookie', `username=admin; accessToken=${token()}`)
      .expect(200);
  });
  it('rejects an invalid session cookie for media downloads', async () => {
    await request(app.getHttpServer())
      .get('/media/file/doc.pdf')
      .set('Cookie', 'accessToken=not-a-jwt')
      .expect(401);
  });
  it('does not accept the session cookie outside media downloads', async () => {
    await request(app.getHttpServer())
      .get('/policy/plain')
      .set('Cookie', `accessToken=${token()}`)
      .expect(401);
    await request(app.getHttpServer())
      .post('/media/file/doc.pdf')
      .set('Cookie', `accessToken=${token()}`)
      .expect(401);
  });
  it.each(['role', 'permissions', 'combined'])(
    'requires a token for %s without RequireLogin',
    async (route) => {
      await request(app.getHttpServer()).get(`/policy/${route}`).expect(401);
      expect(auth.getUserPermissions).not.toHaveBeenCalled();
    },
  );
  it('matches the role code instead of its display name', async () => {
    await request(app.getHttpServer())
      .get('/policy/role')
      .set('Authorization', `Bearer ${token()}`)
      .expect(200);
  });
  it('denies an account whose role was removed', async () => {
    accounts.findAccountForValidation.mockResolvedValue({
      ...account,
      roles: [],
    });
    await request(app.getHttpServer())
      .get('/policy/role')
      .set('Authorization', `Bearer ${token()}`)
      .expect(403);
  });
  it('requires all permissions and rechecks current grants on each request', async () => {
    const bearer = `Bearer ${token()}`;
    await request(app.getHttpServer())
      .get('/policy/permissions')
      .set('Authorization', bearer)
      .expect(200);
    auth.getUserPermissions.mockResolvedValue(['ACCOUNT_READ']);
    await request(app.getHttpServer())
      .get('/policy/permissions')
      .set('Authorization', bearer)
      .expect(403);
    expect(auth.getUserPermissions).toHaveBeenCalledTimes(2);
    expect(auth.getUserPermissions).toHaveBeenCalledWith('1');
  });
  it('does not bypass permissions for administrators', async () => {
    auth.getUserPermissions.mockResolvedValue([]);
    await request(app.getHttpServer())
      .get('/policy/combined')
      .set('Authorization', `Bearer ${token()}`)
      .expect(403);
  });
  it('normalizes permission codes across delimiters and case', async () => {
    auth.getUserPermissions.mockResolvedValue([
      'account:read',
      'account:update',
    ]);
    await request(app.getHttpServer())
      .get('/policy/permissions')
      .set('Authorization', `Bearer ${token()}`)
      .expect(200);
  });
  it('rejects disabled accounts before checking grants', async () => {
    accounts.findAccountForValidation.mockResolvedValue({
      ...account,
      is_active: false,
    });
    await request(app.getHttpServer())
      .get('/policy/permissions')
      .set('Authorization', `Bearer ${token()}`)
      .expect(401);
    expect(auth.getUserPermissions).not.toHaveBeenCalled();
  });
  it('honors the configured token lifetime', () => {
    const claims = jwt.verify<{ iat: number; exp: number }>(token());
    expect(claims.exp - claims.iat).toBe(7200);
  });

  it('restricts weak-password sessions on handlers without policy metadata', async () => {
    const restricted = jwt.sign({
      sub: '1',
      username: 'admin',
      aud: 'api',
      ver: 'test-version',
      pwdChangeRequired: true,
    });
    await request(app.getHttpServer())
      .get('/policy/plain')
      .set('Authorization', `Bearer ${restricted}`)
      .expect(403);
    await request(app.getHttpServer())
      .post('/authorization/socket-token')
      .set('Authorization', `Bearer ${restricted}`)
      .expect(403);
  });

  it('issues a scoped short-lived ticket and rejects it on HTTP API routes', async () => {
    const response = await request(app.getHttpServer())
      .post('/authorization/socket-token')
      .set('Authorization', `Bearer ${token()}`)
      .expect(201);
    const ticket = response.body.token as string;
    const claims = jwt.verify<{
      aud: string;
      ath: string;
      exp: number;
      iat: number;
    }>(ticket, { audience: 'realtime' });
    expect(claims.exp - claims.iat).toBe(60);
    expect(claims.ath).toMatch(/^[a-f0-9]{64}$/);
    await request(app.getHttpServer())
      .get('/policy/permissions')
      .set('Authorization', `Bearer ${ticket}`)
      .expect(401);
  });

  it('does not trust an administrator role claimed by the token', async () => {
    accounts.findAccountForValidation.mockResolvedValue({
      ...account,
      roles: ['OPERATOR'],
    });
    const forgedRoleClaim = jwt.sign({
      aud: 'api',
      ver: 'test-version',
      sub: '1',
      username: 'admin',
      roles: ['ADMIN'],
    });
    await request(app.getHttpServer())
      .get('/policy/role')
      .set('Authorization', `Bearer ${forgedRoleClaim}`)
      .expect(403);
  });

  it('rejects expired tokens before reading permissions', async () => {
    const expired = jwt.sign(
      { sub: '1', username: 'admin' },
      { expiresIn: -1 },
    );
    await request(app.getHttpServer())
      .get('/policy/permissions')
      .set('Authorization', `Bearer ${expired}`)
      .expect(401);
    expect(auth.getUserPermissions).not.toHaveBeenCalled();
  });
});

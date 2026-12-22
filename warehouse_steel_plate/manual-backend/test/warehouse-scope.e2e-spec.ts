import {
  Body,
  Controller,
  Get,
  INestApplication,
  Param,
  Put,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { vi } from 'vitest';
import { AuthModule } from '../src/modules/auth/auth.module.js';
import { JWT_STRATEGY_REPOSITORY } from '../src/modules/auth/repositories/jwt.repository.interface.js';
import { TokenRevocationService } from '../src/modules/auth/services/token-revocation.service.js';
import { WarehouseAccessRepository } from '../src/modules/auth/repositories/warehouse-access.repository.js';

const reached = vi.fn();
@Controller('warehouse/:id')
class ScopedController {
  @Get() read(@Param('id') id: string) {
    reached();
    return { id };
  }
  @Put('zone') write(@Body() body: unknown) {
    reached();
    return body;
  }
}
describe('warehouse ownership boundaries', () => {
  let app: INestApplication;
  let token: string;
  const access = {
    allowedIds: vi.fn().mockResolvedValue(['warehouse-1']),
    warehouseOf: vi.fn(async (_entity: string, id: string) =>
      id.endsWith('-2') ? 'warehouse-2' : 'warehouse-1',
    ),
  };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AuthModule],
      controllers: [ScopedController],
    })
      .overrideProvider(ConfigService)
      .useValue(new ConfigService({ JWT_SECRET: 'scope-test-only' }))
      .overrideProvider(JWT_STRATEGY_REPOSITORY)
      .useValue({
        findAccountForValidation: vi.fn().mockResolvedValue({
          id: 'actor',
          username: 'actor',
          is_active: true,
          is_deleted: false,
          roles: [],
        }),
      })
      .overrideProvider(TokenRevocationService)
      .useValue({ isTokenRevoked: vi.fn().mockResolvedValue(false) })
      .overrideProvider(WarehouseAccessRepository)
      .useValue(access)
      .compile();
    app = module.createNestApplication();
    await app.init();
    token = module
      .get(JwtService)
      .sign({ sub: 'actor', username: 'actor', aud: 'api', ver: 'fixture' });
  });
  beforeEach(() => reached.mockClear());
  afterAll(async () => {
    await app.close();
  });
  it('rejects requests without JWT', async () => {
    await request(app.getHttpServer())
      .get('/warehouse/warehouse-1')
      .expect(401);
    expect(reached).not.toHaveBeenCalled();
  });
  it('allows assigned warehouses and denies other warehouses', async () => {
    await request(app.getHttpServer())
      .get('/warehouse/warehouse-1')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    reached.mockClear();
    await request(app.getHttpServer())
      .get('/warehouse/warehouse-2')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(reached).not.toHaveBeenCalled();
  });
  it('rejects a bulk item referencing another warehouse before writing', async () => {
    await request(app.getHttpServer())
      .put('/warehouse/warehouse-1/zone')
      .set('Authorization', `Bearer ${token}`)
      .send({ zones: [{ id: 'zone-2', node_ids: ['node-1'] }] })
      .expect(403);
    expect(reached).not.toHaveBeenCalled();
  });
  it('rejects cross-warehouse nested node IDs', async () => {
    await request(app.getHttpServer())
      .put('/warehouse/warehouse-1/zone')
      .set('Authorization', `Bearer ${token}`)
      .send({ zones: [{ id: 'zone-1', node_ids: ['node-2'] }] })
      .expect(403);
    expect(reached).not.toHaveBeenCalled();
  });
});

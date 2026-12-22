import {
  Controller,
  Get,
  INestApplication,
  InternalServerErrorException,
  NotFoundException,
  StreamableFile,
  HttpCode,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { Prisma } from '../src/generated/prisma-client/index.js';
import { SkipResponse } from '../src/common/decorators/skip-response.decorator.js';
import { Test } from '@nestjs/testing';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import request from 'supertest';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter.js';
import { ResponseInterceptor } from '../src/common/interceptors/response.interceptor.js';

@Controller()
class ContractController {
  @Get('list') list() {
    return {
      status: 'success',
      elements: [{ id: '1' }],
      total: 1,
      page: 1,
      limit: 20,
    };
  }
  @Get('entity') entity() {
    return { id: '1', status: 2 };
  }
  @Get('missing') missing() {
    throw new NotFoundException('Không tìm thấy');
  }
  @Get('broken') broken() {
    throw new Error('password=secret database internals');
  }
  @Get('http-error') httpError() {
    throw new InternalServerErrorException('private storage details');
  }
  @Get('file') file() {
    return new StreamableFile(Buffer.from('file contents'), {
      type: 'text/plain',
    });
  }
  @Get('raw') @SkipResponse() raw(@Res() response: Response) {
    response.type('text/plain').send('raw content');
  }
  @Get('empty') @HttpCode(204) empty() {
    return undefined;
  }
  @Get('canonical') canonical() {
    return { success: true, data: { id: '1' } };
  }
  @Get('conflict') conflict() {
    throw new Prisma.PrismaClientKnownRequestError('private table and SQL', {
      code: 'P2002',
      clientVersion: '6',
    });
  }
}

describe('global HTTP contract', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ContractController],
      providers: [
        { provide: APP_FILTER, useClass: GlobalExceptionFilter },
        { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useLogger(false);
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
  });
  it('normalizes legacy lists once and preserves pagination', async () => {
    const response = await request(app.getHttpServer())
      .get('/list')
      .expect(200);
    expect(response.body).toEqual({
      success: true,
      data: [{ id: '1' }],
      meta: { total: 1, page: 1, limit: 20 },
    });
  });
  it('preserves domain status fields', async () => {
    const response = await request(app.getHttpServer())
      .get('/entity')
      .expect(200);
    expect(response.body).toEqual({
      success: true,
      data: { id: '1', status: 2 },
    });
  });
  it('preserves public HTTP errors and status', async () => {
    const response = await request(app.getHttpServer())
      .get('/missing')
      .expect(404);
    expect(response.body).toEqual({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Không tìm thấy' },
    });
  });
  it.each(['/broken', '/http-error'])(
    'hides private error details for %s',
    async (path) => {
      const response = await request(app.getHttpServer()).get(path).expect(500);
      expect(response.body).toEqual({
        success: false,
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Lỗi hệ thống. Vui lòng thử lại sau.',
        },
      });
    },
  );
  it('does not wrap streamed files', async () => {
    await request(app.getHttpServer())
      .get('/file')
      .expect(200)
      .expect('Content-Type', /text\/plain/)
      .expect('file contents');
  });
  it('allows handlers to own the raw response', async () => {
    await request(app.getHttpServer())
      .get('/raw')
      .expect(200)
      .expect('raw content');
  });
  it('keeps 204 responses empty', async () => {
    await request(app.getHttpServer()).get('/empty').expect(204).expect('');
  });
  it('does not wrap canonical envelopes again', async () => {
    const response = await request(app.getHttpServer())
      .get('/canonical')
      .expect(200);
    expect(response.body).toEqual({ success: true, data: { id: '1' } });
  });
  it('maps Prisma conflicts without exposing table or query details', async () => {
    const response = await request(app.getHttpServer())
      .get('/conflict')
      .expect(409);
    expect(response.body).toEqual({
      success: false,
      error: { code: 'CONFLICT', message: 'Dữ liệu đã tồn tại' },
    });
  });
});

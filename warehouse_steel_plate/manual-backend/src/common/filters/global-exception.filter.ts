import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Inject } from '@nestjs/common';
import { Prisma } from '../../generated/prisma-client/index.js';
import type { ApiFailure } from '../interfaces/api-response.interface.js';

const codes: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'UNPROCESSABLE_ENTITY',
  429: 'TOO_MANY_REQUESTS',
};

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);
  constructor(
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
  ) {}

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') throw exception;
    const response = host.switchToHttp().getResponse();
    const adapter = this.adapterHost.httpAdapter;
    if (adapter.isHeadersSent(response)) return;
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let error: ApiFailure['error'] = {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Lỗi hệ thống. Vui lòng thử lại sau.',
    };
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      if (status < 500) {
        const body = exception.getResponse();
        const message =
          typeof body === 'string'
            ? body
            : (body as { message?: unknown }).message;
        const details = Array.isArray(message)
          ? message.filter((item): item is string => typeof item === 'string')
          : undefined;
        error = {
          code: details ? 'VALIDATION_ERROR' : (codes[status] ?? 'HTTP_ERROR'),
          message: details
            ? 'Dữ liệu không hợp lệ'
            : typeof message === 'string'
              ? message
              : exception.message,
          ...(details ? { details } : {}),
        };
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      const mapped: Record<string, [number, string, string]> = {
        P2002: [409, 'CONFLICT', 'Dữ liệu đã tồn tại'],
        P2025: [404, 'NOT_FOUND', 'Không tìm thấy dữ liệu'],
        P2003: [
          409,
          'CONFLICT',
          'Dữ liệu đang được tham chiếu hoặc liên kết không hợp lệ',
        ],
      };
      const match = mapped[exception.code];
      if (match) {
        status = match[0];
        error = { code: match[1], message: match[2] };
      }
    }
    if (status >= 500)
      this.logger.error(
        `Request failed: ${exception instanceof Error ? exception.name : 'UnknownError'}`,
      );
    adapter.reply(
      response,
      { success: false, error } satisfies ApiFailure,
      status,
    );
  }
}

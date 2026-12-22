import {
  CallHandler,
  ExecutionContext,
  Inject,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { map, Observable } from 'rxjs';
import { SKIP_RESPONSE } from '../decorators/skip-response.decorator.js';
import type { ApiSuccess } from '../interfaces/api-response.interface.js';

const metadataKeys = [
  'total',
  'page',
  'limit',
  'pagesize',
  'totalPages',
  'offset',
  'unread',
];
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function normalizeResponse(value: unknown): ApiSuccess<unknown> {
  // Only the canonical envelope is eligible for pass-through.
  if (
    isObject(value) &&
    value.success === true &&
    Object.hasOwn(value, 'data') &&
    Object.keys(value).every((key) =>
      ['success', 'data', 'message', 'meta'].includes(key),
    )
  ) {
    return value as unknown as ApiSuccess<unknown>;
  }
  if (!isObject(value) || value.status !== 'success') {
    return { success: true, data: value ?? null };
  }
  const {
    status: _status,
    elements,
    data,
    message,
    success: _success,
    ...rest
  } = value;
  const meta: Record<string, unknown> = {};
  for (const key of metadataKeys) {
    if (Object.hasOwn(rest, key)) {
      meta[key] = rest[key];
      delete rest[key];
    }
  }
  const hasPayload =
    Object.hasOwn(value, 'data') || Object.hasOwn(value, 'elements');
  const result: ApiSuccess<unknown> = {
    success: true,
    data: hasPayload
      ? Object.hasOwn(value, 'data')
        ? data
        : elements
      : Object.keys(rest).length
        ? rest
        : null,
  };
  if (hasPayload && Object.keys(rest).length) Object.assign(meta, rest);
  if (Object.keys(meta).length) result.meta = meta;
  if (typeof message === 'string') result.message = message;
  return result;
}

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (
      context.getType() !== 'http' ||
      this.reflector.getAllAndOverride<boolean>(SKIP_RESPONSE, [
        context.getHandler(),
        context.getClass(),
      ])
    )
      return next.handle();
    const response = context
      .switchToHttp()
      .getResponse<{ headersSent: boolean; statusCode: number }>();
    return next.handle().pipe(
      map((value) => {
        if (
          response.headersSent ||
          response.statusCode === 204 ||
          value instanceof StreamableFile
        )
          return value;
        const result = normalizeResponse(value);
        const request = context.switchToHttp().getRequest<{
          warehouseList?: boolean;
          allowedWarehouseIds?: string[] | null;
        }>();
        if (
          request.warehouseList &&
          request.allowedWarehouseIds !== null &&
          Array.isArray(result.data)
        ) {
          const allowed = new Set(request.allowedWarehouseIds ?? []);
          result.data = result.data.filter(
            (item: { id?: string }) => item?.id && allowed.has(item.id),
          );
          result.meta = {
            ...result.meta,
            total: (result.data as unknown[]).length,
          };
        }
        return result;
      }),
    );
  }
}

import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  WarehouseAccessRepository,
  type WarehouseEntity,
} from '../repositories/warehouse-access.repository.js';
import type { AuthenticatedRequest } from '../types/authenticated-user.interface.js';
import { stripApiPrefix } from '../utils/request-path.util.js';

export interface ScopedRequest extends AuthenticatedRequest {
  warehouseList?: boolean;
  allowedWarehouseIds?: string[] | null;
}

/** Request fields whose value is the id of an entity inside a warehouse. */
const REFERENCE_FIELDS = new Map<string, WarehouseEntity>([
  ['warehouse_id', 'warehouse'],
  ['tower_id', 'tower'],
  ['node_id', 'node'],
  ['zone_id', 'zone'],
]);

/** Nested collections whose items' `id` is an entity of the given kind. */
const COLLECTION_ENTITIES = new Map<string, WarehouseEntity>([
  ['towers', 'tower'],
  ['zones', 'zone'],
  ['items', 'node'],
]);

/** Arrays of ids, keyed by field name. */
const ID_LIST_ENTITIES = new Map<string, WarehouseEntity>([
  ['node_ids', 'node'],
  ['ids', 'zone'],
]);

/**
 * Limits /warehouse/* routes to the warehouses an account is assigned, and
 * rejects any id in the request that belongs to a different warehouse than
 * the one being addressed.
 */
@Injectable()
export class WarehouseScopeGuard implements CanActivate {
  constructor(
    @Inject(WarehouseAccessRepository)
    private readonly access: WarehouseAccessRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<ScopedRequest>();
    const parts = stripApiPrefix(req.path).split('/').filter(Boolean);
    if (parts[0] !== 'warehouse') return true;
    if (!req.user) throw new UnauthorizedException();

    const allowed = await this.access.allowedIds(req.user.id);
    req.allowedWarehouseIds = allowed;

    if (parts.length === 1 || parts[1] === 'all-active')
      return this.authorizeCollection(req, allowed);

    const warehouse = await this.targetWarehouse(req, parts[1]);
    if (!warehouse || (allowed !== null && !allowed.includes(warehouse)))
      throw new ForbiddenException('Bạn không được truy cập kho này');

    await this.assertReferencesWithin(warehouse, req);
    return true;
  }

  /** Anyone may list (filtered later); only global accounts may create. */
  private authorizeCollection(
    req: ScopedRequest,
    allowed: string[] | null,
  ): boolean {
    if (req.method === 'GET') {
      req.warehouseList = true;
      return true;
    }
    if (allowed !== null)
      throw new ForbiddenException('Chỉ tài khoản toàn hệ thống được tạo kho');
    return true;
  }

  private async targetWarehouse(
    req: ScopedRequest,
    resource: string | undefined,
  ): Promise<string | null> {
    if (resource === 'locations')
      return this.access.warehouseOf('location', req.params.id as string);
    return ((req.params.warehouse_id || req.params.id) as string) || null;
  }

  private async assertReferencesWithin(
    warehouse: string,
    req: ScopedRequest,
  ): Promise<void> {
    const assertReference = async (entity: WarehouseEntity, id: unknown) => {
      if (typeof id !== 'string' || !id)
        throw new ForbiddenException('Tham chiếu kho không hợp lệ');
      if ((await this.access.warehouseOf(entity, id)) !== warehouse)
        throw new ForbiddenException('Dữ liệu không thuộc kho được yêu cầu');
    };

    const inspect = async (
      value: unknown,
      entity?: WarehouseEntity,
    ): Promise<void> => {
      if (!value || typeof value !== 'object') return;
      if (Array.isArray(value)) {
        for (const item of value) await inspect(item, entity);
        return;
      }
      for (const [key, item] of Object.entries(value)) {
        const reference = REFERENCE_FIELDS.get(key);
        const listEntity = ID_LIST_ENTITIES.get(key);
        if (reference && item) await assertReference(reference, item);
        else if (key === 'id' && entity && item)
          await assertReference(entity, item);
        else if (listEntity && Array.isArray(item))
          for (const id of item) await assertReference(listEntity, id);
        else await inspect(item, COLLECTION_ENTITIES.get(key));
      }
    };

    await inspect(req.body);
    await inspect(req.query);
    for (const [key, value] of Object.entries(req.params)) {
      const reference = REFERENCE_FIELDS.get(key);
      if (reference) await assertReference(reference, value);
    }
  }
}

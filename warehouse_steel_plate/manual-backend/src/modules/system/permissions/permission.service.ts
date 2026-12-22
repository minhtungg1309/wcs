import { normalizeCode } from '../../../common/utils/normalize-code.util.js';
import {
  PERMISSION_REPOSITORY,
  type PermissionRepository,
} from './repositories/permission.repository.interface.js';
import {
  Inject,
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { isProtectedPermission } from '../../auth/constants/protected-permissions.js';

@Injectable()
export class PermissionService {
  constructor(
    @Inject(PERMISSION_REPOSITORY)
    private readonly repository: PermissionRepository,
  ) {}

  async findAll(page = 1, limit = 100, search?: string) {
    const skip = (page - 1) * limit;
    const where: any = {};

    if (search) {
      where.OR = [{ code: { contains: search, mode: 'insensitive' } }];
    }

    const [total, permissions] = await Promise.all([
      this.repository.countMatching(where),
      this.repository.findMatching(where, skip, limit),
    ]);

    return {
      status: 'success',
      elements: permissions,
      total,
      page,
      limit,
    };
  }

  async findOne(id: string) {
    const perm = await this.repository.findById(id);

    if (!perm) {
      throw new NotFoundException('Không tìm thấy quyền');
    }

    return {
      status: 'success',
      elements: perm,
    };
  }

  async create(body: { code: string; resource_id: string; action_id: string }) {
    const perm = await this.repository.create({
      ...body,
      code: normalizeCode(body.code),
    });

    return {
      status: 'success',
      message: 'Tạo quyền thành công',
      elements: perm,
    };
  }

  async update(
    id: string,
    body: { code?: string; resource_id?: string; action_id?: string },
  ) {
    const { elements: current } = await this.findOne(id);
    if (isProtectedPermission(current.code))
      throw new ForbiddenException(
        'Không được thay đổi quyền quản trị hệ thống',
      );
    const perm = await this.repository.update(id, {
      ...body,
      ...(body.code !== undefined && { code: normalizeCode(body.code) }),
    });

    return {
      status: 'success',
      message: 'Cập nhật quyền thành công',
      elements: perm,
    };
  }

  async delete(id: string) {
    const { elements: current } = await this.findOne(id);
    if (isProtectedPermission(current.code))
      throw new ForbiddenException('Không được xóa quyền quản trị hệ thống');
    await this.repository.softDelete(id);

    return {
      status: 'success',
      message: 'Xóa quyền thành công',
    };
  }
}

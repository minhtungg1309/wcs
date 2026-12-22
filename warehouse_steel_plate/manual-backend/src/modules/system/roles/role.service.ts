import {
  ROLE_REPOSITORY,
  type RoleRepository,
} from './repositories/role.repository.interface.js';
import {
  ForbiddenException,
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isProtectedPermission } from '../../auth/constants/protected-permissions.js';
import { ADMIN_ROLE } from '../../auth/constants/roles.js';

function normalizeRoleCode(code: string): string {
  return code.trim().toUpperCase();
}

@Injectable()
export class RoleService {
  constructor(
    @Inject(ROLE_REPOSITORY) private readonly repository: RoleRepository,
  ) {}

  async findAll(page = 1, limit = 10) {
    const skip = (page - 1) * limit;
    const where = {};

    const [total, roles] = await Promise.all([
      this.repository.countMatching(where),
      this.repository.findMatching(where, skip, limit),
    ]);

    return {
      status: 'success',
      elements: roles,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  private async findLiveRole(id: string) {
    const role = await this.repository.findActiveById(id);
    if (!role) throw new NotFoundException('Không tìm thấy vai trò');
    return role;
  }

  async findOne(id: string) {
    const role = await this.repository.findById(id);

    if (!role) {
      throw new NotFoundException('Không tìm thấy vai trò');
    }

    return {
      status: 'success',
      elements: role,
    };
  }

  async create(body: { code?: string; name: string; description?: string }) {
    const code =
      (body.code && normalizeRoleCode(body.code)) ||
      normalizeRoleCode(body.name).replace(/\s+/g, '_');
    if (code === ADMIN_ROLE)
      throw new ForbiddenException('Không được tạo thêm vai trò ADMIN');

    const role = await this.repository.create(code, body);

    return {
      status: 'success',
      message: 'Tạo vai trò thành công',
      elements: role,
    };
  }

  async update(
    id: string,
    body: { code?: string; name?: string; description?: string },
  ) {
    const current = await this.findLiveRole(id);
    // ADMIN checks match on the code, so renaming to/from it changes who is admin.
    if (body.code !== undefined) {
      const isAdmin = current.code === ADMIN_ROLE;
      const becomesAdmin = normalizeRoleCode(body.code) === ADMIN_ROLE;
      if (isAdmin !== becomesAdmin)
        throw new ForbiddenException('Không được đổi mã của vai trò ADMIN');
    }
    const role = await this.repository.update(id, body);

    return {
      status: 'success',
      message: 'Cập nhật vai trò thành công',
      elements: role,
    };
  }

  async delete(id: string) {
    const current = await this.findLiveRole(id);
    if (current.code === ADMIN_ROLE)
      throw new ForbiddenException('Không được xóa vai trò ADMIN');
    await this.repository.softDelete(id);

    return {
      status: 'success',
      message: 'Xóa vai trò thành công',
    };
  }

  async getPermissionsByRoleId(roleId: string) {
    const rolePermissions = await this.repository.findActivePermissions(roleId);

    return {
      status: 'success',
      elements: rolePermissions.map((rp) => rp.permission_id),
    };
  }

  async syncPermissions(roleId: string, permissionIds: string[]) {
    const role = await this.findLiveRole(roleId);
    const permissions = await this.repository.findPermissions();
    const selected = new Set(permissionIds);
    const available = new Set(permissions.map((p) => p.id));
    if ([...selected].some((id) => !available.has(id)))
      throw new BadRequestException('Có quyền không tồn tại hoặc đã bị xóa');
    if (
      role.code === ADMIN_ROLE &&
      permissions.some(
        (p) => isProtectedPermission(p.code) && !selected.has(p.id),
      )
    ) {
      throw new ForbiddenException(
        'Không được gỡ quyền quản trị tài khoản và phân quyền khỏi vai trò ADMIN',
      );
    }
    await this.repository.syncPermissions(roleId, [...selected]);

    return {
      status: 'success',
      message: 'Đồng bộ quyền cho vai trò thành công',
    };
  }

  async getPermissionMatrix(roleId: string) {
    const role = await this.repository.findActiveById(roleId);

    if (!role) {
      throw new NotFoundException('Không tìm thấy vai trò');
    }

    // 1. Get all active permission IDs owned by this role
    const rolePermissions = await this.repository.findPermissionIds(roleId);
    const ownedPermissionIds = new Set<string>(
      rolePermissions.map((rp) => rp.permission_id),
    );

    // 2. Query all menus and their attached permissions & actions
    const allMenus = await this.repository.findPermissionMatrixMenus();

    // 3. Format nodes
    const serializedMenus = allMenus.map((menu) => {
      const permissionsConfig: Record<
        string,
        { permissionId: string; is_selected: boolean }
      > = {};

      for (const mp of menu.permissions) {
        if (
          mp.permission &&
          mp.permission.action
        ) {
          const actionCode = mp.permission.action.code;
          permissionsConfig[actionCode] = {
            permissionId: mp.permission.id,
            is_selected: ownedPermissionIds.has(mp.permission.id),
          };
        }
      }

      return {
        menu_id: menu.id,
        menuName: menu.name,
        level: menu.level ?? 1,
        parent_id: menu.parent_id || null,
        permissions: permissionsConfig,
        children: [] as any[],
      };
    });

    // 4. Build Tree
    const nodeMap = new Map<string, any>();
    for (const node of serializedMenus) {
      nodeMap.set(node.menu_id, node);
    }

    const rootNodes: any[] = [];
    for (const node of serializedMenus) {
      if (node.parent_id && nodeMap.has(node.parent_id)) {
        nodeMap.get(node.parent_id).children.push(node);
      } else {
        rootNodes.push(node);
      }
    }

    return {
      status: 'success',
      data: rootNodes,
      elements: rootNodes,
    };
  }
}

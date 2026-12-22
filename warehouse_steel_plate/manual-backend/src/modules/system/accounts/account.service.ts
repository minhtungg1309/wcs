import { randomBytes } from 'node:crypto';
import {
  ACCOUNT_REPOSITORY,
  type AccountRepository,
  type AccountWithAccess,
} from './repositories/account.repository.interface.js';
import {
  Inject,
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hashPassword, verifyPassword } from '../../auth/utils/password.util.js';
import { assertPasswordAllowed } from '../../auth/utils/password-policy.util.js';
import { ADMIN_ROLE, isAdmin } from '../../auth/constants/roles.js';

/** Legacy request value meaning "every warehouse". */
const ALL_WAREHOUSES_SENTINEL = 'GLOBAL';
const IDENTIFIER_TAKEN =
  'Tên đăng nhập, email hoặc mã tài khoản đã được sử dụng';

interface WarehouseSummary {
  id: string;
  name: string;
}

/** Who is performing an account mutation. */
export interface AccountActor {
  id: string;
  roles: string[];
}

interface Identifiers {
  username?: string;
  email?: string;
  code?: string;
}

/** True when the account holds a live ADMIN role assignment. */
function isAdminAccount(account: AccountWithAccess): boolean {
  return account.roles.some((ar) => ar.role.code === ADMIN_ROLE);
}

/** Mirrors WarehouseAccessRepository.allowedIds: ADMIN or the flag see all. */
function seesAllWarehouses(account: AccountWithAccess): boolean {
  return account.is_all_warehouses || isAdminAccount(account);
}

/**
 * The warehouses an account can actually use, for display. `is_all_warehouses`
 * is the stored flag (what an admin edits), not the ADMIN-role effect.
 */
function describeWarehouses(
  account: AccountWithAccess,
  allWarehouses: WarehouseSummary[],
) {
  const assigned = new Set(account.warehouses.map((w) => w.warehouse_id));
  const visible = seesAllWarehouses(account)
    ? allWarehouses
    : allWarehouses.filter((w) => assigned.has(w.id));
  return {
    is_all_warehouses: account.is_all_warehouses,
    warehouse_ids: visible.map((w) => w.id),
    warehouse_names: visible.map((w) => w.name),
  };
}

function describeRoles(account: AccountWithAccess) {
  const live = account.roles;
  return {
    roles: live.map((ar) => ({
      id: ar.role.id,
      name: ar.role.name,
      code: ar.role.code,
      description: ar.role.description,
    })),
    role_names: live.map((ar) => ar.role.name),
  };
}

function describeAccount(
  account: AccountWithAccess,
  allWarehouses: WarehouseSummary[],
) {
  return {
    id: account.id,
    code: account.code,
    username: account.username,
    email: account.email,
    name: account.name,
    avatar: account.avatar,
    is_active: account.is_active,
    must_change_password: account.must_change_password,
    created_at: account.created_at.toISOString(),
    updated_at: account.updated_at.toISOString(),
    ...describeRoles(account),
    ...describeWarehouses(account, allWarehouses),
  };
}

/** Trims a required text field and rejects it when blank. */
function requireText(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new BadRequestException(`${label} không được để trống`);
  return trimmed;
}

/** Turns a unique-constraint violation into a 400 instead of a 500. */
function rethrowUniqueViolation(err: unknown): never {
  if ((err as { code?: string })?.code === 'P2002')
    throw new BadRequestException(IDENTIFIER_TAKEN);
  throw err;
}

function sanitizeAccount<T extends Record<string, any>>(
  account: T,
): Omit<T, 'password'> {
  const { password: _p, ...safeAccount } = account;
  return safeAccount;
}

@Injectable()
export class AccountService {
  constructor(
    @Inject(ACCOUNT_REPOSITORY) private readonly repository: AccountRepository,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  private async findLiveAccount(id: string): Promise<AccountWithAccess> {
    const account = await this.repository.findWithRoles(id);
    if (!account || account.is_deleted) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }
    return account;
  }

  /**
   * Guards mutations of another account and returns the target:
   * - only an ADMIN may modify, disable or delete an ADMIN account;
   * - nobody may disable or delete their own account;
   * - the last active ADMIN can never be disabled or deleted.
   */
  private async assertCanManage(
    targetId: string,
    actor: AccountActor,
    options: { disablesTarget: boolean },
  ): Promise<AccountWithAccess> {
    if (options.disablesTarget && targetId === actor.id) {
      throw new ForbiddenException(
        'Bạn không thể tự khóa hoặc tự xóa tài khoản của chính mình',
      );
    }
    const target = await this.findLiveAccount(targetId);
    if (!isAdminAccount(target)) return target;
    if (!isAdmin(actor.roles)) {
      throw new ForbiddenException(
        'Chỉ ADMIN được thao tác trên tài khoản ADMIN',
      );
    }
    if (options.disablesTarget) await this.assertAnotherAdminRemains(targetId);
    return target;
  }

  private async assertAnotherAdminRemains(accountId: string): Promise<void> {
    if ((await this.repository.countActiveAdmins(accountId)) === 0) {
      throw new ForbiddenException(
        'Hệ thống phải còn ít nhất một tài khoản ADMIN đang hoạt động',
      );
    }
  }

  /** Rejects identifiers already used by another account in any field. */
  private async assertIdentifiersFree(
    values: Identifiers,
    excludeId?: string,
  ): Promise<void> {
    const list = [values.username, values.email, values.code].filter(
      (v): v is string => typeof v === 'string' && v.length > 0,
    );
    if (!list.length) return;
    if (await this.repository.findIdentifierConflict(list, excludeId)) {
      throw new BadRequestException(IDENTIFIER_TAKEN);
    }
  }

  /** Validates a role set and that applying it keeps an ADMIN in the system. */
  private async validateRoleChange(
    target: AccountWithAccess | null,
    roleIds: string[],
    actor?: AccountActor,
  ): Promise<string[]> {
    const ids = [...new Set(roleIds)];
    if (ids.length > 1)
      throw new BadRequestException('Mỗi tài khoản chỉ được gán một vai trò');
    const roles = await this.repository.findActiveRolesByIds(ids);
    if (roles.length !== ids.length) {
      throw new BadRequestException('Có vai trò không tồn tại hoặc đã bị xóa');
    }
    const keepsAdmin = roles.some((r) => r.code === ADMIN_ROLE);
    if (target && isAdminAccount(target) && !keepsAdmin) {
      if (actor && target.id === actor.id) {
        throw new ForbiddenException(
          'Bạn không thể tự gỡ vai trò ADMIN của chính mình',
        );
      }
      await this.assertAnotherAdminRemains(target.id);
    }
    return ids;
  }

  async findAll(page = 1, limit = 10, search?: string) {
    const skip = (page - 1) * limit;
    const where: any = { is_deleted: false };

    if (search) {
      where.OR = [
        { username: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { code: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [total, accounts, allWarehouses] = await Promise.all([
      this.repository.countMatching(where),
      this.repository.findMatching(where, skip, limit),
      this.repository.findWarehouseNames(),
    ]);

    return {
      status: 'success',
      elements: accounts.map((acc) => describeAccount(acc, allWarehouses)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(id: string) {
    const [account, allWarehouses] = await Promise.all([
      this.repository.findWithRoles(id),
      this.repository.findWarehouseSummaries(),
    ]);

    if (!account || account.is_deleted) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }

    return {
      status: 'success',
      elements: describeAccount(account, allWarehouses),
    };
  }

  async create(body: {
    code?: string;
    username: string;
    email: string;
    name?: string;
    password?: string;
    avatar?: string;
    role_ids?: string[];
  }) {
    const username = requireText(body.username, 'Tên đăng nhập');
    const email = requireText(body.email, 'Email');
    const code =
      body.code?.trim() ||
      `ACC_${randomBytes(4).toString('hex').toUpperCase()}`;
    await this.assertIdentifiersFree({ username, email, code });

    const roleIds = body.role_ids?.length
      ? await this.validateRoleChange(null, body.role_ids)
      : [];

    if (body.password !== undefined) assertPasswordAllowed(body.password);
    const rawPassword = body.password ?? randomBytes(24).toString('base64url');
    const hashedPassword = await hashPassword(rawPassword);

    // The admin knows the initial password, so the user must replace it.
    const account = await this.repository
      .createWithRoles(
        code,
        {
          username,
          email,
          name: body.name?.trim() || username,
          ...(body.avatar !== undefined ? { avatar: body.avatar } : {}),
        },
        hashedPassword,
        roleIds,
        true,
      )
      .catch(rethrowUniqueViolation);

    return {
      status: 'success',
      message: 'Tạo tài khoản thành công',
      elements: {
        ...sanitizeAccount(account),
        ...(body.password === undefined
          ? { temporary_password: rawPassword }
          : {}),
      },
    };
  }

  async updateAdmin(
    id: string,
    body: {
      name?: string;
      email?: string;
      is_active?: boolean;
      role_ids?: string[];
      avatar?: string;
      code?: string;
      username?: string;
    },
    actor: AccountActor,
  ) {
    const target = await this.assertCanManage(id, actor, {
      disablesTarget: body.is_active === false,
    });

    const updateData: Record<string, unknown> = {};
    if (body.name !== undefined) updateData.name = body.name.trim();
    if (body.avatar !== undefined) updateData.avatar = body.avatar;
    if (body.is_active !== undefined) updateData.is_active = body.is_active;
    if (body.email !== undefined)
      updateData.email = requireText(body.email, 'Email');
    if (body.code !== undefined)
      updateData.code = requireText(body.code, 'Mã tài khoản');
    if (body.username !== undefined)
      updateData.username = requireText(body.username, 'Tên đăng nhập');
    await this.assertIdentifiersFree(updateData as Identifiers, id);

    // Validate the role change before writing anything.
    const roleIds =
      body.role_ids !== undefined
        ? await this.validateRoleChange(target, body.role_ids, actor)
        : undefined;

    const account = await this.repository
      .updateAdmin(id, updateData, roleIds)
      .catch(rethrowUniqueViolation);

    return {
      status: 'success',
      message: 'Cập nhật tài khoản thành công',
      elements: sanitizeAccount(account),
    };
  }

  async updateProfile(
    id: string,
    body: { name?: string; avatar?: string; username?: string },
  ) {
    await this.findLiveAccount(id);
    const updateData: Record<string, unknown> = {};
    if (body.name !== undefined) updateData.name = body.name.trim();
    if (body.avatar !== undefined) updateData.avatar = body.avatar;
    if (body.username !== undefined) {
      const username = requireText(body.username, 'Tên đăng nhập');
      await this.assertIdentifiersFree({ username }, id);
      updateData.username = username;
    }

    const account = await this.repository
      .updateProfile(id, updateData)
      .catch(rethrowUniqueViolation);

    return {
      status: 'success',
      message: 'Cập nhật hồ sơ thành công',
      elements: sanitizeAccount(account),
    };
  }

  async toggleActive(id: string, isActive: boolean, actor: AccountActor) {
    await this.assertCanManage(id, actor, { disablesTarget: !isActive });
    const account = await this.repository.setActive(id, isActive);

    return {
      status: 'success',
      message: `Đã ${isActive ? 'kích hoạt' : 'vô hiệu hóa'} tài khoản thành công`,
      elements: sanitizeAccount(account),
    };
  }

  async remove(id: string, actor: AccountActor) {
    await this.assertCanManage(id, actor, { disablesTarget: true });
    await this.repository.softDelete(id);

    return {
      status: 'success',
      message: 'Xóa tài khoản thành công',
    };
  }

  async getAccountRoles(id: string) {
    const accountRoles = await this.repository.findRoles(id);

    return {
      status: 'success',
      elements: accountRoles.map((ar) => ({
          id: ar.role.id,
          name: ar.role.name,
          description: ar.role.description,
        })),
    };
  }

  async syncRoles(id: string, roleIds: string[], actor: AccountActor) {
    const target = await this.findLiveAccount(id);
    const ids = await this.validateRoleChange(target, roleIds, actor);
    await this.repository.syncRoles(id, ids);

    return {
      status: 'success',
      message: 'Cập nhật vai trò thành công',
    };
  }

  async getAccountWarehouses(id: string) {
    const [account, allWarehouses] = await Promise.all([
      this.repository.findWithRoles(id),
      this.repository.findAllWarehouses(),
    ]);
    if (!account || account.is_deleted) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }
    const scope = describeWarehouses(account, allWarehouses);
    const visible = new Set(scope.warehouse_ids);

    return {
      status: 'success',
      is_all_warehouses: scope.is_all_warehouses,
      warehouse_ids: scope.warehouse_ids,
      elements: allWarehouses.filter((w) => visible.has(w.id)),
    };
  }

  /**
   * Sets which warehouses an account may use. `isAllWarehouses` grants every
   * warehouse, including future ones; the legacy 'GLOBAL' id means the same.
   */
  async syncWarehouses(
    id: string,
    warehouseIds: string[],
    isAllWarehouses?: boolean,
  ) {
    const account = await this.repository.findById(id);
    if (!account || account.is_deleted) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }

    const isAll =
      isAllWarehouses ?? warehouseIds.includes(ALL_WAREHOUSES_SENTINEL);
    const ids = [
      ...new Set(warehouseIds.filter((w) => w !== ALL_WAREHOUSES_SENTINEL)),
    ];
    const found = await this.repository.findWarehousesByIds(ids);
    if (found.length !== ids.length) {
      throw new BadRequestException('Có kho không tồn tại hoặc đã bị xóa');
    }

    await this.repository.syncWarehouses(id, ids, isAll);

    return {
      status: 'success',
      message: 'Cấu hình kho cho tài khoản thành công',
    };
  }

  /**
   * Resets to the configured default password. Because that password is
   * shared, the account is flagged to change it at the next login.
   */
  async resetPassword(id: string) {
    const defaultPassword = process.env.DEFAULT_RESET_PASSWORD;
    if (!defaultPassword) {
      throw new BadRequestException(
        'Chưa cấu hình DEFAULT_RESET_PASSWORD trong file .env',
      );
    }
    await this.findLiveAccount(id);
    const hashedPassword = await hashPassword(defaultPassword);

    await this.repository.resetPassword(id, hashedPassword);

    return {
      status: 'success',
      message:
        'Mật khẩu đã được đặt lại theo cấu hình hệ thống. Người dùng phải đổi mật khẩu ở lần đăng nhập tiếp theo.',
      data: { temporary_password: defaultPassword },
    };
  }

  /**
   * Changes a password. A user's own change clears the must-change flag; an
   * admin setting someone else's password sets it, since the admin knows it.
   */
  async updatePassword(
    id: string,
    body: {
      old_password?: string;
      new_password?: string;
      confirm_new_password?: string;
    },
    isAdminOverride = false,
  ) {
    assertPasswordAllowed(body.new_password);

    if (
      body.confirm_new_password !== undefined &&
      body.new_password !== body.confirm_new_password
    ) {
      throw new BadRequestException('Xác nhận mật khẩu mới không khớp');
    }

    const account = await this.repository.findById(id);
    if (!account || account.is_deleted) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }

    if (!isAdminOverride) {
      if (!body.old_password) {
        throw new BadRequestException('Vui lòng nhập mật khẩu cũ');
      }
      const isValid = await verifyPassword(body.old_password, account.password);
      if (!isValid) {
        throw new BadRequestException('Mật khẩu cũ không chính xác');
      }
    }
    if (await verifyPassword(body.new_password, account.password)) {
      throw new BadRequestException('Mật khẩu mới phải khác mật khẩu hiện tại');
    }

    const hashedPassword = await hashPassword(body.new_password);

    await this.repository.updatePassword(id, hashedPassword, isAdminOverride);

    return {
      status: 'success',
      message: 'Đổi mật khẩu thành công',
    };
  }
}

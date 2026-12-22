import {
  AUTH_REPOSITORY,
  type AuthRepository,
} from './repositories/auth.repository.interface.js';
import {
  Inject,
  Injectable,
  UnauthorizedException,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomUUID } from 'node:crypto';
import {
  hasAllPermissions,
  normalizePermission,
} from './utils/permission-match.util.js';
import { passwordMinLength } from './utils/password-policy.util.js';
import { verifyPassword } from './utils/password.util.js';
import { activeRoleCodes } from './utils/role-codes.util.js';
import type { JwtPayload } from './types/authenticated-user.interface.js';
import type {
  MenuPermissionRecord,
  MenuRecord,
  PermissionRecord,
} from '../../shared/types/persistence-records.js';

const INVALID_CREDENTIALS = 'Tài khoản hoặc mật khẩu không chính xác';
/** Realtime tickets are exchanged immediately, so they only live briefly. */
const SOCKET_TOKEN_TTL_SECONDS = 60;
/** Menu level whose entries carry permissions; parents are shown through them. */
const PERMISSION_MENU_LEVEL = 1;
/** Dashboard menus every signed-in account may open. */
const ALWAYS_VISIBLE_MENU_CODES = new Set([
  'DASHBOARD_PARENT',
  'DASHBOARD_VIEW',
  'ADMIN_DASHBOARD',
]);
const ALWAYS_VISIBLE_PATH_PREFIX = '/dashboard';

type MenuEntry = MenuRecord & {
  permissions: ({ permission: PermissionRecord } & MenuPermissionRecord)[];
};

export interface MenuNode {
  id: string;
  name: string;
  code: string;
  icon: string;
  parent_id: string;
  path: string;
  level: number;
  order_number: number;
  children: MenuNode[];
}

/** What the current request already knows about its session. */
export interface SessionContext {
  /** Permissions JwtStrategy read for this request; saves a query. */
  permissions?: string[];
  mustChangePassword?: boolean;
}

function isAlwaysVisible(menu: MenuEntry): boolean {
  return (
    ALWAYS_VISIBLE_MENU_CODES.has(menu.code) ||
    (menu.path?.startsWith(ALWAYS_VISIBLE_PATH_PREFIX) ?? false)
  );
}

function toMenuNode(menu: MenuEntry): MenuNode {
  return {
    id: menu.id,
    name: menu.name,
    code: menu.code,
    icon: menu.icon || '',
    parent_id: menu.parent_id || '',
    path: menu.path || '',
    level: menu.level || 0,
    order_number: menu.order_number || 0,
    children: [],
  };
}

/** Nests menus under their parents; orphans become roots. */
function buildMenuTree(menus: MenuEntry[]): MenuNode[] {
  const nodes = new Map(menus.map((menu) => [menu.id, toMenuNode(menu)]));
  const roots: MenuNode[] = [];
  for (const menu of menus) {
    const node = nodes.get(menu.id)!;
    const parent = menu.parent_id ? nodes.get(menu.parent_id) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(AUTH_REPOSITORY)
    private readonly repository: AuthRepository,
    private readonly jwtService: JwtService,
  ) {}

  async login(credentials: { username: string; password: string }) {
    // Capture the issue time before reading credentials: a password reset
    // that lands after the read is then newer than this session and revokes it.
    const issuedAtMs = Date.now();
    const account = await this.repository.findLoginAccount(credentials);
    if (!account) throw new UnauthorizedException(INVALID_CREDENTIALS);

    if (!(await verifyPassword(credentials.password, account.password)))
      throw new UnauthorizedException(INVALID_CREDENTIALS);

    // Only reveal the account state to someone who knows the password.
    if (!account.is_active || account.is_deleted) {
      throw new UnauthorizedException(
        'Tài khoản của bạn đã bị vô hiệu hóa. Vui lòng liên hệ Admin.',
      );
    }

    const payload: JwtPayload = {
      ver: String(issuedAtMs),
      jti: randomUUID(),
      aud: 'api',
      pwdChangeRequired:
        account.must_change_password ||
        credentials.password.length < passwordMinLength(),
      sub: account.id,
      id: account.id,
      username: account.username,
      email: account.email,
      roles: activeRoleCodes(account.roles),
    };

    return {
      status: 'success',
      message: 'Đăng nhập thành công',
      elements: {
        token: this.jwtService.sign(payload),
        account: {
          id: account.id,
          code: account.code,
          username: account.username,
          email: account.email,
          name: account.name || account.username,
          avatar: account.avatar,
          is_active: account.is_active,
          must_change_password: payload.pwdChangeRequired,
          roles: payload.roles,
          created_at: account.created_at.toISOString(),
        },
      },
    };
  }

  /**
   * Short-lived ticket for the realtime gateway, bound to the HTTP session it
   * came from (`ath`) so logging out that session also cuts the socket.
   */
  issueSocketToken(accessToken: string): string {
    const session = this.jwtService.verify<JwtPayload>(accessToken);
    return this.jwtService.sign(
      {
        sub: session.sub,
        username: session.username,
        ver: session.ver,
        aud: 'realtime',
        ath: createHash('sha256').update(accessToken).digest('hex'),
      },
      { expiresIn: SOCKET_TOKEN_TTL_SECONDS },
    );
  }

  async getMe(userId: string, session: SessionContext = {}) {
    const account = await this.repository.findProfileAccount(userId);
    if (!account) {
      throw new NotFoundException('Không tìm thấy tài khoản người dùng');
    }

    const permissions =
      session.permissions ?? (await this.getUserPermissions(userId));
    const menus = await this.getUserMenus(permissions);

    return {
      user: {
        id: account.id,
        username: account.username,
        email: account.email,
        name: account.name || account.username,
        roles: activeRoleCodes(account.roles),
        must_change_password: session.mustChangePassword === true,
      },
      permissions,
      menus,
    };
  }

  async getUserPermissions(userId: string): Promise<string[]> {
    const accountRoles = await this.repository.findAccountPermissions(userId);
    const permissions = new Set<string>();
    for (const accountRole of accountRoles) {
      for (const { permission } of accountRole.role.permissions) {
        if (permission)
          permissions.add(permission.code);
      }
    }
    return Array.from(permissions);
  }

  async hasPermission(userId: string, permission: string): Promise<boolean> {
    const granted = await this.getUserPermissions(userId);
    return hasAllPermissions(granted, [permission]);
  }

  /**
   * Menus the permissions unlock, plus the dashboard. Matching is the same as
   * PermissionsGuard's, so a visible menu is a usable one.
   */
  async getUserMenus(permissionCodes: string[]): Promise<MenuNode[]> {
    const allMenus = await this.repository.findAccessibleMenuEntries();
    const granted = new Set(permissionCodes.map(normalizePermission));
    const isGranted = (menu: MenuEntry) =>
      menu.level === PERMISSION_MENU_LEVEL &&
      menu.permissions.some(
        ({ permission }) =>
          permission &&
          granted.has(normalizePermission(permission.code)),
      );

    const visible = new Set<string>();
    for (const menu of allMenus) {
      if (!isGranted(menu) && !isAlwaysVisible(menu)) continue;
      visible.add(menu.id);
      if (menu.parent_id) visible.add(menu.parent_id);
    }

    return buildMenuTree(allMenus.filter((menu) => visible.has(menu.id)));
  }
}

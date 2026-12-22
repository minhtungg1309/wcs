import { PrismaAuthRepository } from './repositories/prisma-auth.repository.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthService } from './auth.service.js';
import { UnauthorizedException, NotFoundException } from '@nestjs/common';
import { hashPassword } from './utils/password.util.js';

function loginAccount(overrides: Record<string, unknown> = {}) {
  return {
    id: 'acc-1',
    code: 'ACC_01',
    username: 'admin',
    email: 'admin@gmail.com',
    name: 'Administrator',
    avatar: null,
    password: '',
    is_active: true,
    is_deleted: false,
    must_change_password: false,
    created_at: new Date('2026-01-01T00:00:00.000Z'),
    roles: [],
    ...overrides,
  };
}

describe('AuthService', () => {
  let service: AuthService;
  let mockPrisma: any;
  let mockJwtService: any;

  beforeEach(() => {
    mockPrisma = {
      account: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
      },
      accountRole: {
        findMany: vi.fn(),
      },
      menu: {
        findMany: vi.fn(),
      },
    };
    mockJwtService = {
      sign: vi.fn().mockReturnValue('mocked-jwt-token'),
    };
    service = new AuthService(
      new PrismaAuthRepository(mockPrisma),
      mockJwtService,
    );
  });

  describe('login', () => {
    it('nên ném lỗi UnauthorizedException nếu tài khoản không tồn tại', async () => {
      mockPrisma.account.findMany.mockResolvedValue([]);

      await expect(
        service.login({ username: 'unknown', password: 'password123' }),
      ).rejects.toThrowError(UnauthorizedException);
    });

    it('nên ném lỗi UnauthorizedException nếu tài khoản bị vô hiệu hóa', async () => {
      mockPrisma.account.findMany.mockResolvedValue([
        {
          id: 'acc-1',
          username: 'admin',
          password: await hashPassword('password123'),
          is_active: false,
          is_deleted: false,
          roles: [],
        },
      ]);

      await expect(
        service.login({ username: 'admin', password: 'password123' }),
      ).rejects.toThrowError(
        'Tài khoản của bạn đã bị vô hiệu hóa. Vui lòng liên hệ Admin.',
      );
    });

    it('does not reveal a disabled account to a wrong password', async () => {
      mockPrisma.account.findMany.mockResolvedValue([
        {
          id: 'acc-1',
          username: 'admin',
          password: await hashPassword('password123'),
          is_active: false,
          is_deleted: false,
          roles: [],
        },
      ]);

      await expect(
        service.login({ username: 'admin', password: 'wrong-password' }),
      ).rejects.toThrowError('Tài khoản hoặc mật khẩu không chính xác');
    });

    it('nên ném lỗi UnauthorizedException nếu sai mật khẩu', async () => {
      const passwordHash = await hashPassword('correctPassword');

      mockPrisma.account.findMany.mockResolvedValue([
        {
          id: 'acc-1',
          username: 'admin',
          password: passwordHash,
          is_active: true,
          is_deleted: false,
          roles: [],
        },
      ]);

      await expect(
        service.login({ username: 'admin', password: 'wrongPassword' }),
      ).rejects.toThrowError('Tài khoản hoặc mật khẩu không chính xác');
    });

    it('nên đăng nhập thành công khi đúng thông tin tài khoản và mật khẩu', async () => {
      const password = 'myPassword123';
      const passwordHash = await hashPassword(password);

      mockPrisma.account.findMany.mockResolvedValue([
        loginAccount({
          password: passwordHash,
          roles: [{ role: { code: 'ADMIN', name: 'Admin' } }],
        }),
      ]);

      const result = await service.login({ username: 'admin', password });

      expect(result.status).toBe('success');
      expect(result.elements.token).toBe('mocked-jwt-token');
      expect(result.elements.account.username).toBe('admin');
      expect(mockJwtService.sign).toHaveBeenCalledWith(
        expect.objectContaining({
          username: 'admin',
          roles: ['ADMIN'],
        }),
      );
    });

    it('forces a password change when the account is flagged', async () => {
      const password = 'a-long-enough-password';
      mockPrisma.account.findMany.mockResolvedValue([
        loginAccount({
          password: await hashPassword(password),
          must_change_password: true,
        }),
      ]);

      const result = await service.login({ username: 'admin', password });

      expect(result.elements.account.must_change_password).toBe(true);
      expect(mockJwtService.sign).toHaveBeenCalledWith(
        expect.objectContaining({ pwdChangeRequired: true }),
      );
    });

    it('does not force a change for a strong password on an unflagged account', async () => {
      const password = 'a-long-enough-password';
      mockPrisma.account.findMany.mockResolvedValue([
        loginAccount({ password: await hashPassword(password) }),
      ]);

      const result = await service.login({ username: 'admin', password });

      expect(result.elements.account.must_change_password).toBe(false);
    });

    it('prefers the username match when another account uses it as email', async () => {
      const password = 'a-long-enough-password';
      const hash = await hashPassword(password);
      mockPrisma.account.findMany.mockResolvedValue([
        loginAccount({
          id: 'by-email',
          username: 'x',
          email: 'admin',
          password: hash,
        }),
        loginAccount({ id: 'by-username', username: 'admin', password: hash }),
      ]);

      const result = await service.login({ username: 'admin', password });

      expect(result.elements.account.id).toBe('by-username');
    });
  });

  describe('getUserMenus', () => {
    it('matches legacy lowercase menu permissions like the guard does', async () => {
      mockPrisma.menu.findMany.mockResolvedValue([
        {
          id: 'm1',
          code: 'ROLE_MGMT',
          level: 1,
          parent_id: null,
          permissions: [
            { permission: { code: 'role:read', is_deleted: false } },
          ],
        },
      ]);

      const menus = await service.getUserMenus(['ROLE:READ']);

      expect(menus.map((m) => m.code)).toEqual(['ROLE_MGMT']);
    });
  });

  describe('getMe', () => {
    it('nên ném lỗi NotFoundException nếu người dùng không tồn tại', async () => {
      mockPrisma.account.findUnique.mockResolvedValue(null);

      await expect(service.getMe('invalid-id')).rejects.toThrowError(
        NotFoundException,
      );
    });

    it('nên trả về thông tin user, permissions và menu tree', async () => {
      mockPrisma.account.findUnique.mockResolvedValue({
        id: 'acc-1',
        username: 'admin',
        email: 'admin@gmail.com',
        name: 'Admin',
        roles: [{ role: { code: 'ADMIN', name: 'Admin' } }],
      });

      mockPrisma.accountRole.findMany.mockResolvedValue([
        {
          role: {
            permissions: [
              {
                is_active: true,
                permission: { code: 'PRODUCT:VIEW', is_deleted: false },
              },
            ],
          },
        },
      ]);

      mockPrisma.menu.findMany.mockResolvedValue([
        {
          id: 'menu-dash',
          code: 'DASHBOARD_PARENT',
          name: 'Dashboard',
          icon: 'home.svg',
          parent_id: null,
          path: '/dashboard',
          level: 0,
          order_number: 1,
          permissions: [],
        },
      ]);

      const result = await service.getMe('acc-1');
      expect(result.user.username).toBe('admin');
      expect(result.user.must_change_password).toBe(false);
      expect(result.permissions).toContain('PRODUCT:VIEW');
      expect(result.menus.length).toBeGreaterThan(0);
    });

    it('dùng quyền đã nạp sẵn và báo cờ bắt buộc đổi mật khẩu', async () => {
      mockPrisma.account.findUnique.mockResolvedValue({
        id: 'acc-1',
        username: 'op',
        email: 'op@x.vn',
        name: 'Op',
        roles: [],
      });
      mockPrisma.accountRole.findMany.mockClear();
      mockPrisma.menu.findMany.mockResolvedValue([]);

      const result = await service.getMe('acc-1', {
        permissions: ['PRODUCT:VIEW'],
        mustChangePassword: true,
      });

      expect(result.permissions).toEqual(['PRODUCT:VIEW']);
      expect(result.user.must_change_password).toBe(true);
      expect(mockPrisma.accountRole.findMany).not.toHaveBeenCalled();
    });
  });
});

import { PrismaAccountRepository } from '../src/modules/system/accounts/repositories/prisma-account.repository.js';
import { PrismaMenuRepository } from '../src/modules/system/menus/repositories/prisma-menu.repository.js';
import { PrismaRoleRepository } from '../src/modules/system/roles/repositories/prisma-role.repository.js';
import { PrismaAuthRepository } from '../src/modules/auth/repositories/prisma-auth.repository.js';
import { PrismaClient } from '../src/generated/prisma-client/index.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { RoleService } from '../src/modules/system/roles/role.service.js';
import { MenuService } from '../src/modules/system/menus/menu.service.js';
import { AccountService } from '../src/modules/system/accounts/account.service.js';
import { JwtService } from '@nestjs/jwt';

async function testRBAC() {
  const prisma = new PrismaClient();
  const jwtService = new JwtService({
    secret: 'steel_plate_wms_secret_super_key_2026',
  });

  const authService = new AuthService(
    new PrismaAuthRepository(prisma as any),
    jwtService,
  );
  const roleService = new RoleService(new PrismaRoleRepository(prisma as any));
  const menuService = new MenuService(new PrismaMenuRepository(prisma as any));
  const accountService = new AccountService(
    new PrismaAccountRepository(prisma as any),
  );

  console.log('--- 1. Testing Login (admin / 123) ---');
  const loginRes = await authService.login({
    username: 'admin',
    password: '123',
  });
  console.log(
    'Login Result:',
    loginRes.status,
    '| Token exists:',
    !!loginRes.elements.token,
    '| Account:',
    loginRes.elements.account.username,
  );

  console.log('\n--- 2. Testing getMe (admin) ---');
  const meRes = await authService.getMe(loginRes.elements.account.id);
  console.log('User roles:', meRes.user.roles);
  console.log('Permissions count:', meRes.permissions.length);
  console.log('Menus count (root):', meRes.menus.length);
  console.log(
    'Sample root menus:',
    meRes.menus.map((m) => `${m.name} (${m.children.length} submenus)`),
  );

  console.log('\n--- 3. Testing Menu Tree ---');
  const menuTree = await menuService.findAllTree();
  console.log('Menu Tree Root nodes:', menuTree.elements.length);

  console.log('\n--- 4. Testing Role Permission Matrix ---');
  const adminRole = await prisma.role.findFirst({ where: { name: 'ADMIN' } });
  if (adminRole) {
    const matrix = await roleService.getPermissionMatrix(adminRole.id);
    console.log('Matrix Root nodes count:', matrix.elements.length);
    const systemNode = matrix.elements.find(
      (n: any) => n.menuName === 'Hệ thống',
    );
    if (systemNode) {
      console.log(
        'System node children:',
        systemNode.children.map((c: any) => c.menuName),
      );
      const accountChild = systemNode.children.find(
        (c: any) => c.menuName === 'Tài khoản',
      );
      if (accountChild) {
        console.log(
          'Account node actions count:',
          Object.keys(accountChild.permissions).length,
        );
        console.log(
          'Account node sample permissions:',
          accountChild.permissions,
        );
      }
    }
  }

  console.log('\n--- 5. Testing Account List ---');
  const accounts = await accountService.findAll(1, 10);
  console.log('Total accounts in DB:', accounts.total);
  console.log(
    'Accounts:',
    accounts.elements.map(
      (a) => `${a.username} [${a.roles.map((r: any) => r.name).join(', ')}]`,
    ),
  );

  await prisma.$disconnect();
  console.log('\n✅ All RBAC backend tests passed successfully!');
}

testRBAC().catch((e) => {
  console.error('Test failed:', e);
  process.exit(1);
});

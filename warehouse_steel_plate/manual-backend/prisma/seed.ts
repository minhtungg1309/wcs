import { PrismaClient } from '../src/generated/prisma-client/index.js';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 10);
}

const SEED_ACTOR = 'seed_system';

/**
 * SEED DỮ LIỆU HỆ THỐNG (SYSTEM SEED)
 *
 * File này chỉ tập trung khởi tạo các dữ liệu nền tảng cốt lõi của hệ thống:
 * 1. Actions (Hành động chuẩn)
 * 2. Resources (Tài nguyên hệ thống)
 * 3. Permissions (Ma trận toàn bộ quyền Resource x Action)
 * 4. Roles (Vai trò và phân quyền tương ứng cho ADMIN, MANAGER, OPERATOR, USER)
 * 5. Menus & Menu Permissions (Cây menu và phân quyền menu)
 * 6. Revoked Tokens mẫu
 * 7. Tài khoản người dùng hệ thống (admin, manager, operator, user)
 *
 * Lưu ý: Dữ liệu nghiệp vụ (Kho, Tháp, Vị trí, Vật tư, Khay chứa, Lệnh ASRS, Tồn kho)
 * đã được tách riêng sang file `seed_ba.ts` (chạy bằng `npm run seed:ba`).
 */
async function main() {
  console.log('🌱 Bắt đầu nạp dữ liệu HỆ THỐNG cho WMS Thép Tấm...');

  // ==========================================
  // 1. ACTIONS (actions) - Đầy đủ các hành động
  // ==========================================
  console.log('  [1/6] Seeding actions (7)...');
  const actions = [
    { code: 'CREATE', name: 'Thêm mới' },
    { code: 'READ', name: 'Xem danh sách' },
    { code: 'UPDATE', name: 'Cập nhật' },
    { code: 'DELETE', name: 'Xóa' },
    { code: 'EXECUTE', name: 'Thực thi' },
    { code: 'VIEW', name: 'Xem chi tiết' },
    { code: 'APPROVE', name: 'Phê duyệt' },
  ];

  for (const act of actions) {
    await prisma.action.upsert({
      where: { code: act.code },
      update: { name: act.name },
      create: { code: act.code, name: act.name, created_by: SEED_ACTOR },
    });
  }
  const actionEntities = await prisma.action.findMany();
  const actionMap = new Map(actionEntities.map((a) => [a.code, a.id]));

  // ==========================================
  // 2. RESOURCES (resources) - Đầy đủ 27 tài nguyên
  // ==========================================
  console.log('  [2/6] Seeding resources (27)...');
  const resources = [
    { code: 'ACCOUNT', name: 'Tài khoản', description: 'Quản lý tài khoản người dùng' },
    { code: 'ROLE', name: 'Vai trò', description: 'Quản lý vai trò và phân quyền' },
    { code: 'PERMISSION', name: 'Quyền', description: 'Quản lý danh mục quyền hạn' },
    { code: 'MENU', name: 'Menu', description: 'Quản lý hệ thống menu' },
    { code: 'RESOURCE', name: 'Tài nguyên', description: 'Quản lý tài nguyên hệ thống' },
    { code: 'ACTION', name: 'Hành động', description: 'Quản lý hành động hệ thống' },
    { code: 'WAREHOUSE', name: 'Kho', description: 'Quản lý thông tin kho hàng' },
    { code: 'WAREHOUSE_FLOOR', name: 'Tầng kho', description: 'Quản lý các tầng trong kho' },
    { code: 'TOWER', name: 'Tháp kho', description: 'Quản lý module/tháp kho' },
    { code: 'TOWER_FLOOR', name: 'Tầng tháp', description: 'Quản lý tầng trong tháp' },
    { code: 'ZONE', name: 'Khu vực', description: 'Quản lý khu vực trong kho' },
    { code: 'ZONE_TYPE', name: 'Loại khu vực', description: 'Quản lý danh mục loại khu vực' },
    { code: 'NODE', name: 'Tọa độ ô vị trí', description: 'Quản lý tọa độ ô vị trí kho' },
    { code: 'LOCATION', name: 'Vị trí', description: 'Quản lý vị trí lưu trữ trong kho' },
    { code: 'CATEGORY', name: 'Nhóm sản phẩm / Mác thép', description: 'Quản lý phân loại sản phẩm thép tấm' },
    { code: 'PRODUCT', name: 'Vật tư thép tấm', description: 'Quản lý danh mục quy cách thép tấm' },
    { code: 'UNIT_OF_MEASURE', name: 'Đơn vị tính', description: 'Quản lý đơn vị tính' },
    { code: 'MATERIAL_GRADE', name: 'Mác thép / Vật liệu', description: 'Quản lý danh mục mác thép và tỷ trọng' },
    { code: 'MATERIAL', name: 'Vật tư thép tấm', description: 'Quản lý danh mục vật tư quy cách rộng x dài' },
    { code: 'MATERIAL_SPECIFICATION', name: 'Quy cách độ dày', description: 'Quản lý độ dày và khối lượng tấm' },
    { code: 'TRAY_TYPE', name: 'Loại khay', description: 'Quản lý chủng loại và tải trọng khay' },
    { code: 'TRAY', name: 'Khay chứa & Tồn kho', description: 'Quản lý khay và tồn kho trên khay' },
    { code: 'BUFFER_AREA', name: 'Khu vực đệm (Buffer)', description: 'Quản lý các khu đệm ngoài tháp' },
    { code: 'STOCK_PICKING', name: 'Phiếu xuất nhập', description: 'Quản lý phiếu xuất/nhập khay và thép tấm' },
    { code: 'JOB', name: 'Lệnh điều khiển / PLC', description: 'Quản lý lệnh vận hành thang nâng tự động' },
    { code: 'MEDIA', name: 'Tài liệu & Tệp', description: 'Quản lý tệp tin và chứng từ' },
    { code: 'NOTIFICATION', name: 'Thông báo', description: 'Quản lý thông báo người dùng' },
  ];

  for (const res of resources) {
    await prisma.resource.upsert({
      where: { code: res.code },
      update: { name: res.name, description: res.description },
      create: { code: res.code, name: res.name, description: res.description, created_by: SEED_ACTOR },
    });
  }
  const resourceEntities = await prisma.resource.findMany();
  const resourceMap = new Map(resourceEntities.map((r) => [r.code, r.id]));

  // ==========================================
  // 3. PERMISSIONS (permissions) - Ma trận toàn bộ quyền (Resource x Action)
  // ==========================================
  console.log('  [3/6] Seeding permissions (full matrix)...');
  for (const res of resources) {
    for (const act of actions) {
      const resourceId = resourceMap.get(res.code);
      const actionId = actionMap.get(act.code);
      if (!resourceId || !actionId) continue;

      const code = `${res.code}:${act.code}`.toUpperCase();
      await prisma.permission.upsert({
        where: { code },
        update: { resource_id: resourceId, action_id: actionId },
        create: { code, resource_id: resourceId, action_id: actionId, created_by: SEED_ACTOR },
      });
    }
  }
  const allPermissions = await prisma.permission.findMany();

  // ==========================================
  // 4. ROLES (roles) & ROLE PERMISSIONS (role_permissions)
  // ==========================================
  console.log('  [4/6] Seeding roles and role_permissions...');
  const roles = [
    { code: 'ADMIN', name: 'Quản trị viên', description: 'Quản trị viên toàn hệ thống - Có TOÀN BỘ quyền hạn' },
    { code: 'MANAGER', name: 'Quản lý kho', description: 'Quản lý kho - Vận hành kho, vị trí, chứng từ, vật tư' },
    { code: 'OPERATOR', name: 'Nhân viên vận hành', description: 'Nhân viên vận hành - Thực hiện các tác vụ kho, cập nhật vị trí' },
    { code: 'USER', name: 'Người dùng xem', description: 'Người dùng tra cứu thông tin hệ thống' },
  ];

  for (const r of roles) {
    await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description },
      create: { code: r.code, name: r.name, description: r.description, created_by: SEED_ACTOR },
    });
  }
  const roleEntities = await prisma.role.findMany();
  const adminRole = roleEntities.find((r) => r.code === 'ADMIN')!;
  const managerRole = roleEntities.find((r) => r.code === 'MANAGER')!;
  const operatorRole = roleEntities.find((r) => r.code === 'OPERATOR')!;
  const userRole = roleEntities.find((r) => r.code === 'USER')!;

  // 4.1 ADMIN: Gán ĐẦY ĐỦ 100% tất cả các quyền hệ thống
  console.log(`    -> Gán toàn bộ ${allPermissions.length} quyền cho vai trò ADMIN...`);
  for (const perm of allPermissions) {
    await prisma.rolePermission.upsert({
      where: { role_id_permission_id: { role_id: adminRole.id, permission_id: perm.id } },
      update: {},
      create: { role_id: adminRole.id, permission_id: perm.id, created_by: SEED_ACTOR },
    });
  }

  // 4.2 MANAGER: Nghiệp vụ kho, vị trí, khay, vật tư, thông báo, phê duyệt phiếu
  if (managerRole) {
    const managerResources = [
      'WAREHOUSE', 'WAREHOUSE_FLOOR', 'TOWER', 'TOWER_FLOOR', 'ZONE', 'ZONE_TYPE',
      'NODE', 'LOCATION', 'CATEGORY', 'PRODUCT', 'UNIT_OF_MEASURE', 'MATERIAL_GRADE',
      'MATERIAL', 'MATERIAL_SPECIFICATION', 'TRAY_TYPE', 'TRAY', 'BUFFER_AREA',
      'STOCK_PICKING', 'JOB', 'MEDIA', 'NOTIFICATION',
    ];
    const managerPerms = allPermissions.filter((p) => {
      const prefix = p.code.split(':')[0];
      return managerResources.includes(prefix) || p.code === 'STOCK_PICKING:APPROVE';
    });
    for (const perm of managerPerms) {
      await prisma.rolePermission.upsert({
        where: { role_id_permission_id: { role_id: managerRole.id, permission_id: perm.id } },
        update: {},
        create: { role_id: managerRole.id, permission_id: perm.id, created_by: SEED_ACTOR },
      });
    }
  }

  // 4.3 OPERATOR: Vận hành vị trí, xem kho, vật tư, khay, thông báo
  if (operatorRole) {
    const operatorPerms = allPermissions.filter((p) => {
      const c = p.code;
      return (
        c.startsWith('WAREHOUSE:READ') || c.startsWith('WAREHOUSE:VIEW') ||
        c.startsWith('LOCATION:READ') || c.startsWith('LOCATION:VIEW') || c.startsWith('LOCATION:UPDATE') ||
        c.startsWith('ZONE:READ') || c.startsWith('NODE:READ') ||
        c.startsWith('MATERIAL_GRADE:READ') || c.startsWith('MATERIAL:READ') ||
        c.startsWith('MATERIAL_SPECIFICATION:READ') ||
        c.startsWith('TRAY_TYPE:READ') || c.startsWith('TRAY:READ') ||
        c.startsWith('JOB:READ') || c.startsWith('JOB:EXECUTE') ||
        c.startsWith('NOTIFICATION:READ') || c.startsWith('NOTIFICATION:UPDATE')
      );
    });
    for (const perm of operatorPerms) {
      await prisma.rolePermission.upsert({
        where: { role_id_permission_id: { role_id: operatorRole.id, permission_id: perm.id } },
        update: {},
        create: { role_id: operatorRole.id, permission_id: perm.id, created_by: SEED_ACTOR },
      });
    }
  }

  // 4.4 USER: Chỉ xem (READ / VIEW)
  if (userRole) {
    const userPerms = allPermissions.filter((p) => p.code.includes(':READ') || p.code.includes(':VIEW'));
    for (const perm of userPerms) {
      await prisma.rolePermission.upsert({
        where: { role_id_permission_id: { role_id: userRole.id, permission_id: perm.id } },
        update: {},
        create: { role_id: userRole.id, permission_id: perm.id, created_by: SEED_ACTOR },
      });
    }
  }

  // ==========================================
  // 5. MENUS (menus) & MENU PERMISSIONS (menu_permissions) - Cây Menu chuẩn của dự án
  // ==========================================
  console.log('  [5/6] Seeding menus and menu_permissions...');
  const menuConfig = [
    // Level 0: Top-level Groups
    { name: 'Quản lý kho', code: 'WAREHOUSE_MGMT', icon: '', path: '/warehouse', level: 0, order: 2 },
    { name: 'Quản lý nhập/xuất', code: 'MENU_IN_OUT_MGMT', icon: '', path: '/jobs', level: 0, order: 5 },
    { name: 'Vật liệu & Vật tư', code: 'MENU_MATERIALS', icon: '', path: '/materials', level: 0, order: 4 },
    { name: 'Quản lý Khay chứa', code: 'MENU_TRAYS', icon: '', path: '/trays', level: 0, order: 3 },
    { name: 'Quản trị hệ thống', code: 'SYSTEM', icon: '', path: '/system', level: 0, order: 1 },

    // Level 1: Quản lý kho
    {
      name: 'Thiết lập kho hàng', code: 'WAREHOUSE_LIST', icon: '', path: '/warehouse', level: 1, order: 1, parent_code: 'WAREHOUSE_MGMT',
      permissions: ['WAREHOUSE:VIEW', 'WAREHOUSE:READ', 'WAREHOUSE:CREATE', 'WAREHOUSE:UPDATE', 'WAREHOUSE:DELETE'],
    },
    {
      name: 'Loại khu vực', code: 'ZONE_TYPES', icon: '', path: '/zonetype', level: 1, order: 2, parent_code: 'WAREHOUSE_MGMT',
      permissions: ['ZONE_TYPE:VIEW', 'ZONE_TYPE:READ', 'ZONE_TYPE:CREATE', 'ZONE_TYPE:UPDATE', 'ZONE_TYPE:DELETE'],
    },

    // Level 1: Quản lý nhập/xuất (Phiếu & Lệnh vận hành)
    {
      name: 'Quản lý lệnh nhập', code: 'MENU_JOBS_INBOUND', icon: '', path: '/jobs/import', level: 1, order: 1, parent_code: 'MENU_IN_OUT_MGMT',
      permissions: ['JOB:VIEW', 'JOB:READ', 'JOB:UPDATE', 'JOB:EXECUTE'],
    },
    {
      name: 'Quản lý lệnh xuất', code: 'MENU_JOBS_OUTBOUND', icon: '', path: '/jobs/export', level: 1, order: 2, parent_code: 'MENU_IN_OUT_MGMT',
      permissions: ['JOB:VIEW', 'JOB:READ', 'JOB:UPDATE', 'JOB:EXECUTE'],
    },
    {
      name: 'Phiếu nhập kho', code: 'MENU_ORDERS_INBOUND', icon: '', path: '/orders/inbound', level: 1, order: 3, parent_code: 'MENU_IN_OUT_MGMT',
      permissions: ['STOCK_PICKING:VIEW', 'STOCK_PICKING:READ', 'STOCK_PICKING:CREATE', 'STOCK_PICKING:UPDATE', 'STOCK_PICKING:DELETE'],
    },
    {
      name: 'Phiếu xuất kho', code: 'MENU_ORDERS_OUTBOUND', icon: '', path: '/orders/outbound', level: 1, order: 4, parent_code: 'MENU_IN_OUT_MGMT',
      permissions: ['STOCK_PICKING:VIEW', 'STOCK_PICKING:READ', 'STOCK_PICKING:CREATE', 'STOCK_PICKING:UPDATE', 'STOCK_PICKING:DELETE'],
    },
    {
      name: 'Duyệt phiếu', code: 'MENU_ORDERS_APPROVE', icon: '', path: '/approve', level: 1, order: 5, parent_code: 'MENU_IN_OUT_MGMT',
      permissions: ['STOCK_PICKING:READ', 'STOCK_PICKING:APPROVE'],
    },
    {
      name: 'Cấu hình luồng duyệt', code: 'MENU_WORKFLOW_SETTINGS', icon: '', path: '/approve/workflow', level: 1, order: 6, parent_code: 'MENU_IN_OUT_MGMT',
      permissions: ['STOCK_PICKING:READ', 'STOCK_PICKING:UPDATE'],
    },

    // Level 1: Vật liệu & Vật tư
    {
      name: 'Danh mục vật tư tấm', code: 'MENU_MATERIALS_LIST', icon: '', path: '/materials', level: 1, order: 1, parent_code: 'MENU_MATERIALS',
      permissions: ['MATERIAL:VIEW', 'MATERIAL:READ', 'MATERIAL:CREATE', 'MATERIAL:UPDATE', 'MATERIAL:DELETE'],
    },
    {
      name: 'Mác thép / Tỷ trọng', code: 'MENU_MATERIAL_GRADES', icon: '', path: '/materials/grades', level: 1, order: 2, parent_code: 'MENU_MATERIALS',
      permissions: ['MATERIAL_GRADE:VIEW', 'MATERIAL_GRADE:READ', 'MATERIAL_GRADE:CREATE', 'MATERIAL_GRADE:UPDATE', 'MATERIAL_GRADE:DELETE'],
    },
    {
      name: 'Theo dõi tồn kho vật tư', code: 'MENU_MATERIAL_INVENTORY', icon: '', path: '/materials/inventory', level: 1, order: 3, parent_code: 'MENU_MATERIALS',
      permissions: ['TRAY:VIEW', 'TRAY:READ', 'MATERIAL:READ'],
    },
    {
      name: 'Nhật ký biến động vật tư', code: 'MENU_MATERIAL_DIARY', icon: '', path: '/materials/diary', level: 1, order: 4, parent_code: 'MENU_MATERIALS',
      permissions: ['TRAY:VIEW', 'TRAY:READ', 'MATERIAL:READ'],
    },

    // Level 1: Quản lý Khay chứa
    {
      name: 'Danh sách khay', code: 'MENU_TRAYS_LIST', icon: '', path: '/trays', level: 1, order: 1, parent_code: 'MENU_TRAYS',
      permissions: ['TRAY:VIEW', 'TRAY:READ', 'TRAY:CREATE', 'TRAY:UPDATE', 'TRAY:DELETE'],
    },
    {
      name: 'Cấu hình loại khay', code: 'MENU_TRAY_TYPES', icon: '', path: '/trays/types', level: 1, order: 2, parent_code: 'MENU_TRAYS',
      permissions: ['TRAY_TYPE:VIEW', 'TRAY_TYPE:READ', 'TRAY_TYPE:CREATE', 'TRAY_TYPE:UPDATE', 'TRAY_TYPE:DELETE'],
    },

    // Level 1: Quản trị hệ thống
    {
      name: 'Tài khoản người dùng', code: 'ACCOUNT_MGMT', icon: '', path: '/system/accounts', level: 1, order: 1, parent_code: 'SYSTEM',
      permissions: ['ACCOUNT:VIEW', 'ACCOUNT:READ', 'ACCOUNT:CREATE', 'ACCOUNT:UPDATE', 'ACCOUNT:DELETE'],
    },
    {
      name: 'Vai trò & Phân quyền', code: 'ROLE_MGMT', icon: '', path: '/system/roles', level: 1, order: 2, parent_code: 'SYSTEM',
      permissions: ['ROLE:VIEW', 'ROLE:READ', 'ROLE:CREATE', 'ROLE:UPDATE', 'ROLE:DELETE'],
    },
    {
      name: 'Danh mục quyền hạn', code: 'PERMISSION_MGMT', icon: '', path: '/system/permissions', level: 1, order: 3, parent_code: 'SYSTEM',
      permissions: ['PERMISSION:VIEW', 'PERMISSION:READ', 'PERMISSION:CREATE', 'PERMISSION:UPDATE', 'PERMISSION:DELETE'],
    },
    {
      name: 'Tài nguyên hệ thống', code: 'RESOURCE_MGMT', icon: '', path: '/system/resources', level: 1, order: 4, parent_code: 'SYSTEM',
      permissions: ['RESOURCE:VIEW', 'RESOURCE:READ', 'RESOURCE:CREATE', 'RESOURCE:UPDATE', 'RESOURCE:DELETE'],
    },
    {
      name: 'Quản lý Menu', code: 'MENU_MGMT', icon: '', path: '/system/menus', level: 1, order: 5, parent_code: 'SYSTEM',
      permissions: ['MENU:VIEW', 'MENU:READ', 'MENU:CREATE', 'MENU:UPDATE', 'MENU:DELETE'],
    },
    {
      name: 'Quản lý Hành động', code: 'ACTION_MGMT', icon: '', path: '/system/actions', level: 1, order: 6, parent_code: 'SYSTEM',
      permissions: ['ACTION:VIEW', 'ACTION:READ', 'ACTION:CREATE', 'ACTION:UPDATE', 'ACTION:DELETE'],
    },
  ];

  // 5.1 Level 0
  const menuMap = new Map<string, string>();
  for (const m of menuConfig.filter((x) => x.level === 0)) {
    const upserted = await prisma.menu.upsert({
      where: { code: m.code },
      update: { name: m.name, icon: m.icon, path: m.path, level: m.level, order_number: m.order },
      create: { name: m.name, code: m.code, icon: m.icon, path: m.path, level: m.level, order_number: m.order, created_by: SEED_ACTOR },
    });
    menuMap.set(m.code, upserted.id);
  }

  // 5.2 Level 1
  for (const m of menuConfig.filter((x) => x.level === 1)) {
    const parentId = m.parent_code ? menuMap.get(m.parent_code) : null;
    const upserted = await prisma.menu.upsert({
      where: { code: m.code },
      update: { name: m.name, icon: m.icon, path: m.path, level: m.level, order_number: m.order, parent_id: parentId },
      create: { name: m.name, code: m.code, icon: m.icon, path: m.path, level: m.level, order_number: m.order, parent_id: parentId, created_by: SEED_ACTOR },
    });
    menuMap.set(m.code, upserted.id);

    if (m.permissions) {
      for (const pCode of m.permissions) {
        const perm = await prisma.permission.findFirst({ where: { code: pCode } });
        if (perm) {
          await prisma.menuPermission.upsert({
            where: { menu_id_permission_id: { menu_id: upserted.id, permission_id: perm.id } },
            update: {},
            create: { menu_id: upserted.id, permission_id: perm.id, created_by: SEED_ACTOR },
          });
        }
      }
    }
  }

  // Sample Revoked Tokens
  await prisma.revokedToken.upsert({
    where: { hash: 'sample_revoked_token_hash_01' },
    update: { expiresAt: new Date(Date.now() + 86400 * 1000) },
    create: { hash: 'sample_revoked_token_hash_01', expiresAt: new Date(Date.now() + 86400 * 1000) },
  });
  await prisma.revokedToken.upsert({
    where: { hash: 'sample_revoked_token_hash_02' },
    update: { expiresAt: new Date(Date.now() + 172800 * 1000) },
    create: { hash: 'sample_revoked_token_hash_02', expiresAt: new Date(Date.now() + 172800 * 1000) },
  });

  // ==========================================
  // 6. TÀI KHOẢN TIÊU CHUẨN CỦA HỆ THỐNG
  // ==========================================
  console.log('  [6/6] Seeding standard system user accounts...');
  const accountsToSeed = [
    {
      code: 'ADM001',
      username: 'admin',
      email: 'admin@thaco.com.vn',
      name: 'System Administrator',
      role: 'ADMIN',
      password: process.env.SEED_ADMIN_PASSWORD || 'Admin@123456',
      is_all_warehouses: true,
    },
    {
      code: 'MGR001',
      username: 'manager',
      email: 'manager@thaco.com.vn',
      name: 'Nguyễn Văn Quản Lý',
      role: 'MANAGER',
      password: process.env.SEED_MANAGER_PASSWORD || 'Manager@123456',
      is_all_warehouses: false,
    },
    {
      code: 'OPR001',
      username: 'operator',
      email: 'operator@thaco.com.vn',
      name: 'Trần Văn Vận Hành',
      role: 'OPERATOR',
      password: process.env.SEED_OPERATOR_PASSWORD || 'Operator@123456',
      is_all_warehouses: false,
    },
    {
      code: 'USR001',
      username: 'user',
      email: 'user@thaco.com.vn',
      name: 'Lê Thị Thu Ngân',
      role: 'USER',
      password: process.env.SEED_USER_PASSWORD || 'User@123456',
      is_all_warehouses: false,
    },
  ];

  for (const acc of accountsToSeed) {
    const hashedPassword = hashPassword(acc.password);
    const account = await prisma.account.upsert({
      where: { username: acc.username },
      update: {
        name: acc.name,
        email: acc.email,
        password: hashedPassword,
        is_active: true,
        is_deleted: false,
        is_all_warehouses: acc.is_all_warehouses,
      },
      create: {
        code: acc.code,
        username: acc.username,
        email: acc.email,
        name: acc.name,
        password: hashedPassword,
        is_active: true,
        is_all_warehouses: acc.is_all_warehouses,
        created_by: SEED_ACTOR,
      },
    });

    const targetRole = roleEntities.find((r) => r.code === acc.role);
    if (targetRole && account) {
      await prisma.accountRole.upsert({
        where: { account_id_role_id: { account_id: account.id, role_id: targetRole.id } },
        update: {},
        create: { account_id: account.id, role_id: targetRole.id, created_by: SEED_ACTOR },
      });
    }
  }

  // Thông báo hệ thống cho admin
  const adminAccount = await prisma.account.findUnique({ where: { username: 'admin' } });
  if (adminAccount) {
    await prisma.notification.create({
      data: {
        user_id: adminAccount.id,
        title: 'Khởi tạo hệ thống thành công',
        content: 'Toàn bộ ma trận phân quyền RBAC và cấu hình menu hệ thống đã được đồng bộ hoàn hảo.',
        type: 'SUCCESS',
        category: 'SYSTEM',
      },
    });
  }

  console.log('\n🎉 THÀNH CÔNG! Đã khởi tạo hoàn tất dữ liệu HỆ THỐNG.');
  console.log('------------------------------------------------------------');
  console.log('👑 Phân quyền: Vai trò ADMIN sở hữu 100% tất cả các quyền hệ thống.');
  console.log('📑 Cấu hình: Actions, Resources, Permissions, Roles, Menus đã sẵn sàng.');
  console.log('------------------------------------------------------------');
  console.log('📌 Tài khoản đăng nhập hệ thống:');
  console.log('   - Admin:    admin    / Admin@123456    (Toàn quyền tất cả các kho)');
  console.log('   - Manager:  manager  / Manager@123456  (Quản lý kho)');
  console.log('   - Operator: operator / Operator@123456 (Nhân viên vận hành kho)');
  console.log('   - User:     user     / User@123456     (Người dùng tra cứu xem)');
  console.log('------------------------------------------------------------');
  console.log('💡 Để nạp dữ liệu nghiệp vụ kho (towers, trays, materials...), chạy:');
  console.log('   npm run seed:ba');
  console.log('------------------------------------------------------------');
}

main()
  .catch((e) => {
    console.error('❌ System Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

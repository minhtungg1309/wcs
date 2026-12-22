import process from 'node:process';
import { PrismaClient } from '../src/generated/prisma-client/index.js';

const prisma = new PrismaClient();

/**
 * RESET DỮ LIỆU NGHIỆP VỤ (RESET BUSINESS DATA ONLY)
 *
 * File này chỉ xóa trắng toàn bộ dữ liệu nghiệp vụ:
 * - Kho bãi, tháp, vị trí, khu vực
 * - Vật tư, mác thép, quy cách độ dày
 * - Khay chứa, tồn kho, phôi vụn, lịch sử dịch chuyển & giao dịch
 * - Lệnh vận hành ASRS/PLC, phân bổ kho tài khoản
 *
 * TOÀN BỘ DỮ LIỆU HỆ THỐNG ĐƯỢC GIỮ NGUYÊN 100%:
 * - Accounts, Roles, Permissions, Resources, Actions, Menus, MenuPermissions, RolePermissions
 */
async function resetBusinessData() {
  console.log('🧹 Bắt đầu RESET (xóa trắng) toàn bộ dữ liệu nghiệp vụ...');

  try {
    // 1. Dữ liệu vận hành, giao dịch và thông báo nghiệp vụ
    console.log('  [1/5] Xóa lịch sử giao dịch tồn kho, lệnh PLC, nhật ký di chuyển, phôi vụn...');
    await prisma.notification.deleteMany({
      where: { category: { in: ['JOB', 'STOCK', 'INVENTORY', 'ALERT'] } },
    });
    await prisma.job.deleteMany({});
    await prisma.tray_stock_transaction.deleteMany({});
    await prisma.tray_movement.deleteMany({});
    await prisma.sheet_remnant.deleteMany({});

    // 2. Khay chứa & chủng loại khay
    console.log('  [2/5] Xóa khay chứa (trays) và chủng loại khay (tray_types)...');
    await prisma.tray.deleteMany({});
    await prisma.tray_type.deleteMany({});

    // 3. Quy cách, vật tư & mác thép
    console.log('  [3/5] Xóa quy cách độ dày, danh mục vật tư thép tấm và mác thép...');
    await prisma.material_specification.deleteMany({});
    await prisma.material.deleteMany({});
    await prisma.material_grade.deleteMany({});

    // 4. Vị trí, ô tọa độ, vùng đệm, hướng di chuyển, khu vực
    console.log('  [4/5] Xóa vị trí (locations), ô tọa độ (nodes), vùng đệm, hướng đi, zones...');
    await prisma.location.deleteMany({});
    await prisma.node.deleteMany({});
    await prisma.direction_group.deleteMany({});
    await prisma.zone.deleteMany({});
    await prisma.zone_type.deleteMany({});

    // 5. Cấu trúc kho & liên kết kho tài khoản
    console.log('  [5/5] Xóa tháp kho (towers), kho hàng (warehouses), liên kết kho người dùng...');
    await prisma.accountWarehouse.deleteMany({});
    await prisma.tower.deleteMany({});
    await prisma.warehouse.deleteMany({});

    console.log('\n✨ RESET THÀNH CÔNG! Đã xóa sạch toàn bộ dữ liệu nghiệp vụ.');
    console.log('🔒 Dữ liệu hệ thống (Tài khoản, Phân quyền, Menus) vẫn được BẢO LƯU 100% nguyên vẹn.');
  } catch (error) {
    console.error('❌ Lỗi khi reset dữ liệu nghiệp vụ:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

resetBusinessData();

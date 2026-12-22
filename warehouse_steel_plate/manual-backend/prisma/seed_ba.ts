import process from 'node:process';
import { PrismaClient } from '../src/generated/prisma-client/index.js';

const prisma = new PrismaClient();
const SEED_ACTOR = 'seed_ba';

/**
 * SEED DỮ LIỆU NGHIỆP VỤ (BA / BUSINESS DATA SEED)
 *
 * File này quản lý riêng phần dữ liệu kho bãi, vật tư, khay chứa, phân bổ kho cho tài khoản
 * và các lệnh vận hành thực tế (ASRS / WMS Thép Tấm).
 *
 * Lưu ý:
 * - Dữ liệu cốt lõi hệ thống (Actions, Resources, Permissions, Roles, Menus, Admin Accounts)
 *   được duy trì nguyên vẹn ở file `seed.ts`.
 * - File này có thể chạy độc lập: `npx tsx prisma/seed_ba.ts` hoặc tích hợp gọi sau seed hệ thống.
 */
async function main() {
  console.log('🏭 Bắt đầu khởi tạo dữ liệu nghiệp vụ kho thép tấm (BA Business Seed)...');

  // ==========================================
  // 1. KHO & CẤU TRÚC KHO VẬT LÝ (WAREHOUSE, TOWERS, ZONES, NODES, LOCATIONS)
  // ==========================================
  console.log('  [1/5] Seeding Warehouses & Infrastructure...');

  // 1.1 Warehouses
  const warehouse1 = await prisma.warehouse.upsert({
    where: { code: 'WH-STEEL-01' },
    update: {
      name: 'Kho Thép Tấm Chu Lai (Main Warehouse)',
      warehouse_type: 'MANUAL',
      number_tower: 2,
      total_position: 24,
      elevation: { upsert: { create: { rows: 4, columns: 6 }, update: { rows: 4, columns: 6 } } },
      is_deleted: false,
    },
    create: {
      code: 'WH-STEEL-01',
      name: 'Kho Thép Tấm Chu Lai (Main Warehouse)',
      warehouse_type: 'MANUAL',
      number_tower: 2,
      total_position: 24,
      elevation: { create: { rows: 4, columns: 6 } },
      created_by: SEED_ACTOR,
    },
  });

  const warehouse2 = await prisma.warehouse.upsert({
    where: { code: 'WH-STEEL-02' },
    update: {
      name: 'Xưởng Cắt & Gia Công Tấm Chu Lai (Workshop)',
      warehouse_type: 'MANUAL',
      number_tower: 1,
      total_position: 12,
      elevation: { upsert: { create: { rows: 2, columns: 6 }, update: { rows: 2, columns: 6 } } },
      is_deleted: false,
    },
    create: {
      code: 'WH-STEEL-02',
      name: 'Xưởng Cắt & Gia Công Tấm Chu Lai (Workshop)',
      warehouse_type: 'MANUAL',
      number_tower: 1,
      total_position: 12,
      elevation: { create: { rows: 2, columns: 6 } },
      created_by: SEED_ACTOR,
    },
  });

  // 1.2 Towers
  let towerA = await prisma.tower.findFirst({
    where: { warehouse_id: warehouse1.id, code: 'TOWER-A', is_deleted: false },
  });
  if (!towerA) {
    towerA = await prisma.tower.create({
      data: {
        warehouse_id: warehouse1.id,
        code: 'TOWER-A',
        name: 'Tháp A - Thép tấm cán nóng dày',
        tower_order: 1,
        status: 'ACTIVE',
        created_by: SEED_ACTOR,
      },
    });
  }

  let towerB = await prisma.tower.findFirst({
    where: { warehouse_id: warehouse1.id, code: 'TOWER-B', is_deleted: false },
  });
  if (!towerB) {
    towerB = await prisma.tower.create({
      data: {
        warehouse_id: warehouse1.id,
        code: 'TOWER-B',
        name: 'Tháp B - Thép cuộn cắt phẳng',
        tower_order: 2,
        status: 'ACTIVE',
        created_by: SEED_ACTOR,
      },
    });
  }

  // 1.3 Zone Types
  const zoneTypeStorage = await prisma.zone_type.upsert({
    where: { code: 'STORAGE' },
    update: { name: 'Khu vực lưu trữ ASRS' },
    create: { code: 'STORAGE', name: 'Khu vực lưu trữ ASRS', created_by: SEED_ACTOR },
  });

  const zoneTypeBuffer = await prisma.zone_type.upsert({
    where: { code: 'BUFFER' },
    update: { name: 'Khu vực đệm trung chuyển' },
    create: { code: 'BUFFER', name: 'Khu vực đệm trung chuyển', created_by: SEED_ACTOR },
  });

  // 1.4 Zones
  let zoneA1 = await prisma.zone.findFirst({
    where: { warehouse_id: warehouse1.id, tower_id: towerA.id, code: 'ZONE-A1', is_deleted: false },
  });
  if (!zoneA1) {
    zoneA1 = await prisma.zone.create({
      data: {
        warehouse_id: warehouse1.id,
        zone_scope: 'TOWER',
        tower_id: towerA.id,
        code: 'ZONE-A1',
        name: 'Khu vực Tôn dày SS400 Tháp A',
        zone_type_id: zoneTypeStorage.id,
        description: 'Lưu trữ các tấm thép kết cấu dày SS400',
        created_by: SEED_ACTOR,
      },
    });
  }

  let zoneB1 = await prisma.zone.findFirst({
    where: { warehouse_id: warehouse1.id, tower_id: towerB.id, code: 'ZONE-B1', is_deleted: false },
  });
  if (!zoneB1) {
    zoneB1 = await prisma.zone.create({
      data: {
        warehouse_id: warehouse1.id,
        zone_scope: 'TOWER',
        tower_id: towerB.id,
        code: 'ZONE-B1',
        name: 'Khu vực Đệm chuyển tiếp Tháp B',
        zone_type_id: zoneTypeBuffer.id,
        description: 'Đệm trung chuyển tôn mỏng',
        created_by: SEED_ACTOR,
      },
    });
  }

  // 1.6 Direction Groups
  const dirIn = await prisma.direction_group.upsert({
    where: { code: 'DIR-INBOUND' },
    update: { name: 'Hướng nhập kho' },
    create: { code: 'DIR-INBOUND', name: 'Hướng nhập kho', description: 'Luồng hàng nhập từ cầu trục' },
  });

  const dirOut = await prisma.direction_group.upsert({
    where: { code: 'DIR-OUTBOUND' },
    update: { name: 'Hướng xuất kho' },
    create: { code: 'DIR-OUTBOUND', name: 'Hướng xuất kho', description: 'Luồng hàng xuất ra xưởng gia công' },
  });

  // 1.7 Nodes
  let node1 = await prisma.node.findFirst({
    where: { code: 'N-A1-01', tower_id: towerA.id, is_deleted: false },
  });
  if (!node1) {
    node1 = await prisma.node.create({
      data: {
        warehouse_id: warehouse1.id,
        node_type: 'TOWER',
        point_type: 'STORAGE',
        tower_id: towerA.id,
        side_code: 'A',
        level_number: 1,
        zone_id: zoneA1.id,
        direction_group_id: dirIn.id,
        code: 'N-A1-01',
        name: 'Ô vị trí Tháp A Hàng 1 Cột 1',
        qrcode: 'QR-N-A1-01',
        x: 1,
        y: 1,
        is_storage: true,
        value: { row: 1, column: 1, max_weight_ton: 35 },
        created_by: SEED_ACTOR,
      },
    });
  }

  let node2 = await prisma.node.findFirst({
    where: { code: 'N-B1-01', tower_id: towerB.id, is_deleted: false },
  });
  if (!node2) {
    node2 = await prisma.node.create({
      data: {
        warehouse_id: warehouse1.id,
        node_type: 'TOWER',
        point_type: 'STORAGE',
        tower_id: towerB.id,
        side_code: 'A',
        level_number: 1,
        zone_id: zoneB1.id,
        direction_group_id: dirOut.id,
        code: 'N-B1-01',
        name: 'Ô vị trí Tháp B Hàng 1 Cột 1',
        qrcode: 'QR-N-B1-01',
        x: 4,
        y: 1,
        is_storage: true,
        value: { row: 1, column: 1, max_weight_ton: 35 },
        created_by: SEED_ACTOR,
      },
    });
  }

  // 1.8 Locations
  let loc1 = await prisma.location.findFirst({
    where: { code: 'LOC-A1-01', node_id: node1.id, is_deleted: false },
  });
  if (!loc1) {
    loc1 = await prisma.location.create({
      data: {
        warehouse_id: warehouse1.id,
        location_scope: 'TOWER',
        code: 'LOC-A1-01',
        name: 'Vị trí Tháp A Ô 1-1',
        node_id: node1.id,
        tower_id: towerA.id,
        side_code: 'A',
        level_number: 1,
        zone_id: zoneA1.id,
        status: 1,
        is_occupied: true,
        qrcode: 'QR-LOC-A1-01',
        location_type: 'STORAGE',
        created_by: SEED_ACTOR,
      },
    });
  }

  let loc2 = await prisma.location.findFirst({
    where: { code: 'LOC-B1-01', node_id: node2.id, is_deleted: false },
  });
  if (!loc2) {
    loc2 = await prisma.location.create({
      data: {
        warehouse_id: warehouse1.id,
        location_scope: 'TOWER',
        code: 'LOC-B1-01',
        name: 'Vị trí Tháp B Ô 1-1',
        node_id: node2.id,
        tower_id: towerB.id,
        side_code: 'A',
        level_number: 1,
        zone_id: zoneB1.id,
        status: 1,
        is_occupied: false,
        qrcode: 'QR-LOC-B1-01',
        location_type: 'STORAGE',
        created_by: SEED_ACTOR,
      },
    });
  }

  // ==========================================
  // 2. VẬT TƯ & QUY CÁCH (MATERIAL GRADES, MATERIALS, SPECIFICATIONS)
  // ==========================================
  console.log('  [2/5] Seeding Materials & Specifications...');

  const gradeSS400 = await prisma.material_grade.upsert({
    where: { code: 'SS400' },
    update: { name: 'Thép kết cấu carbon thông dụng SS400' },
    create: {
      code: 'SS400',
      name: 'Thép kết cấu carbon thông dụng SS400',
      description: 'Tiêu chuẩn Nhật JIS G3101',
      created_by: SEED_ACTOR,
    },
  });

  const gradeQ345B = await prisma.material_grade.upsert({
    where: { code: 'Q345B' },
    update: { name: 'Thép hợp kim thấp cường độ cao Q345B' },
    create: {
      code: 'Q345B',
      name: 'Thép hợp kim thấp cường độ cao Q345B',
      description: 'Tiêu chuẩn Trung Quốc GB/T 1591',
      created_by: SEED_ACTOR,
    },
  });

  const matSS400 = await prisma.material.upsert({
    where: { code: 'VT-SS400-1530' },
    update: {
      name: 'Thép tấm SS400 1500x3000',
      material_grade_id: gradeSS400.id,
      width_mm: 1500,
      length_mm: 3000,
      storage_duration_days: 180,
      is_deleted: false,
    },
    create: {
      code: 'VT-SS400-1530',
      name: 'Thép tấm SS400 1500x3000',
      material_grade_id: gradeSS400.id,
      width_mm: 1500,
      length_mm: 3000,
      storage_duration_days: 180,
      is_frequently_used: true,
      created_by: SEED_ACTOR,
    },
  });

  const matQ345B = await prisma.material.upsert({
    where: { code: 'VT-Q345B-1530' },
    update: {
      name: 'Thép tấm Q345B 1500x3000',
      material_grade_id: gradeQ345B.id,
      width_mm: 1500,
      length_mm: 3000,
      storage_duration_days: 180,
      is_deleted: false,
    },
    create: {
      code: 'VT-Q345B-1530',
      name: 'Thép tấm Q345B 1500x3000',
      material_grade_id: gradeQ345B.id,
      width_mm: 1500,
      length_mm: 3000,
      storage_duration_days: 180,
      is_frequently_used: false,
      created_by: SEED_ACTOR,
    },
  });

  const specSS400 = await prisma.material_specification.upsert({
    where: {
      uq_material_specifications_material_thickness: {
        material_id: matSS400.id,
        thickness_mm: 10,
      },
    },
    update: { weight_per_sheet_kg: 353.25, is_deleted: false },
    create: {
      material_id: matSS400.id,
      thickness_mm: 10,
      weight_per_sheet_kg: 353.25,
      note: 'Dày 10mm tiêu chuẩn',
      created_by: SEED_ACTOR,
    },
  });

  const specQ345B = await prisma.material_specification.upsert({
    where: {
      uq_material_specifications_material_thickness: {
        material_id: matQ345B.id,
        thickness_mm: 12,
      },
    },
    update: { weight_per_sheet_kg: 423.9, is_deleted: false },
    create: {
      material_id: matQ345B.id,
      thickness_mm: 12,
      weight_per_sheet_kg: 423.9,
      note: 'Dày 12mm chịu lực',
      created_by: SEED_ACTOR,
    },
  });

  // ==========================================
  // 3. KHAY CHỨA & TỒN KHO TRÊN KHAY (TRAYS, REMNANTS, MOVEMENTS, TRANSACTIONS)
  // ==========================================
  console.log('  [3/5] Seeding Tray Types, Trays & Stock...');

  const trayTypeStandard = await prisma.tray_type.upsert({
    where: { code: 'STANDARD_1530' },
    update: {
      name: 'Khay tiêu chuẩn 1500x3000 (Tải 5 tấn)',
      width_mm: 1600,
      length_mm: 3200,
      tare_weight_kg: 450,
      max_payload_kg: 5000,
    },
    create: {
      code: 'STANDARD_1530',
      name: 'Khay tiêu chuẩn 1500x3000 (Tải 5 tấn)',
      width_mm: 1600,
      length_mm: 3200,
      tare_weight_kg: 450,
      max_payload_kg: 5000,
    },
  });

  const trayTypeHeavy = await prisma.tray_type.upsert({
    where: { code: 'HEAVY_2060' },
    update: {
      name: 'Khay khổ lớn 2000x6000 (Tải 10 tấn)',
      width_mm: 2200,
      length_mm: 6400,
      tare_weight_kg: 850,
      max_payload_kg: 10000,
    },
    create: {
      code: 'HEAVY_2060',
      name: 'Khay khổ lớn 2000x6000 (Tải 10 tấn)',
      width_mm: 2200,
      length_mm: 6400,
      tare_weight_kg: 850,
      max_payload_kg: 10000,
    },
  });

  const tray1 = await prisma.tray.upsert({
    where: { tray_code: 'TRAY-001' },
    update: {
      tray_type_id: trayTypeStandard.id,
      warehouse_id: warehouse1.id,
      location_id: loc1.id,
      material_specification_id: specSS400.id,
      status: 'IDLE',
      total_sheets: 5,
      current_weight_kg: 1766.25,
    },
    create: {
      tray_code: 'TRAY-001',
      tray_type_id: trayTypeStandard.id,
      warehouse_id: warehouse1.id,
      location_id: loc1.id,
      material_specification_id: specSS400.id,
      status: 'IDLE',
      total_sheets: 5,
      current_weight_kg: 1766.25,
      created_by: SEED_ACTOR,
    },
  });

  const tray2 = await prisma.tray.upsert({
    where: { tray_code: 'TRAY-002' },
    update: {
      tray_type_id: trayTypeHeavy.id,
      warehouse_id: warehouse1.id,
      location_id: null,
      material_specification_id: specQ345B.id,
      status: 'IDLE',
      total_sheets: 0,
      current_weight_kg: 0,
    },
    create: {
      tray_code: 'TRAY-002',
      tray_type_id: trayTypeHeavy.id,
      warehouse_id: warehouse1.id,
      location_id: null,
      material_specification_id: specQ345B.id,
      status: 'IDLE',
      total_sheets: 0,
      current_weight_kg: 0,
      created_by: SEED_ACTOR,
    },
  });

  // Sheet Remnants (Phôi thép thừa)
  await prisma.sheet_remnant.upsert({
    where: { remnant_code: 'REM-001' },
    update: {
      tray_id: tray1.id,
      material_specification_id: specSS400.id,
      width_mm: 1200,
      length_mm: 1500,
      estimated_weight_kg: 141.3,
      status: 'AVAILABLE',
    },
    create: {
      remnant_code: 'REM-001',
      tray_id: tray1.id,
      material_specification_id: specSS400.id,
      width_mm: 1200,
      length_mm: 1500,
      estimated_weight_kg: 141.3,
      status: 'AVAILABLE',
      created_by: SEED_ACTOR,
    },
  });

  await prisma.sheet_remnant.upsert({
    where: { remnant_code: 'REM-002' },
    update: {
      tray_id: tray1.id,
      material_specification_id: specSS400.id,
      width_mm: 800,
      length_mm: 1000,
      estimated_weight_kg: 62.8,
      status: 'AVAILABLE',
    },
    create: {
      remnant_code: 'REM-002',
      tray_id: tray1.id,
      material_specification_id: specSS400.id,
      width_mm: 800,
      length_mm: 1000,
      estimated_weight_kg: 62.8,
      status: 'AVAILABLE',
      created_by: SEED_ACTOR,
    },
  });

  // Tray movements & Stock transactions
  const existingMovements = await prisma.tray_movement.findMany({ take: 2 });
  if (existingMovements.length < 2) {
    await prisma.tray_movement.create({
      data: {
        tray_id: tray1.id,
        to_location_id: loc1.id,
        status: 'COMPLETED',
        note: 'Nhập khay hàng mẫu TRAY-001 vào vị trí LOC-A1-01',
        started_at: new Date(Date.now() - 3600 * 1000),
        completed_at: new Date(),
      },
    });
    await prisma.tray_movement.create({
      data: {
        tray_id: tray2.id,
        from_location_id: loc1.id,
        to_location_id: loc2.id,
        status: 'COMPLETED',
        note: 'Điều chuyển khay rỗng TRAY-002 qua vị trí LOC-B1-01',
        started_at: new Date(Date.now() - 1800 * 1000),
        completed_at: new Date(),
      },
    });
  }

  const existingTxns = await prisma.tray_stock_transaction.findMany({ take: 2 });
  if (existingTxns.length < 2) {
    await prisma.tray_stock_transaction.create({
      data: {
        tray_id: tray1.id,
        material_specification_id: specSS400.id,
        txn_type: 'INBOUND',
        delta_sheets: 5,
        delta_weight_kg: 1766.25,
        heat_number: 'HEAT-2026-01',
        bundle_code: 'BDL-SS400-01',
        note: 'Nhập kho ban đầu cho khay TRAY-001',
        created_by: SEED_ACTOR,
      },
    });
    await prisma.tray_stock_transaction.create({
      data: {
        tray_id: tray1.id,
        material_specification_id: specSS400.id,
        txn_type: 'ADJUST',
        delta_sheets: 0,
        delta_weight_kg: 0,
        note: 'Kiểm kê đối soát dữ liệu định kỳ',
        created_by: SEED_ACTOR,
      },
    });
  }

  // ==========================================
  // 4. LỆNH VẬN HÀNH PLC & THÔNG BÁO (JOBS, NOTIFICATIONS)
  // ==========================================
  console.log('  [4/5] Seeding Operational Jobs & Notifications...');

  await prisma.job.upsert({
    where: { code: 'JOB-IN-001' },
    update: {
      warehouse_id: warehouse1.id,
      tray_id: tray1.id,
      job_type: 'INBOUND',
      status: 'COMPLETED',
    },
    create: {
      code: 'JOB-IN-001',
      warehouse_id: warehouse1.id,
      tray_id: tray1.id,
      job_type: 'INBOUND',
      status: 'COMPLETED',
      created_by: SEED_ACTOR,
    },
  });

  await prisma.job.upsert({
    where: { code: 'JOB-OUT-001' },
    update: {
      warehouse_id: warehouse1.id,
      tray_id: tray2.id,
      job_type: 'OUTBOUND',
      status: 'PENDING',
    },
    create: {
      code: 'JOB-OUT-001',
      warehouse_id: warehouse1.id,
      tray_id: tray2.id,
      job_type: 'OUTBOUND',
      status: 'PENDING',
      created_by: SEED_ACTOR,
    },
  });

  // Gắn kho cho tài khoản nghiệp vụ nếu các tài khoản đã được tạo từ seed.ts
  console.log('  [5/5] Mapping Accounts to Warehouses & Sample Notifications...');
  const managerAccount = await prisma.account.findUnique({ where: { username: 'manager' } });
  const operatorAccount = await prisma.account.findUnique({ where: { username: 'operator' } });
  const userAccount = await prisma.account.findUnique({ where: { username: 'user' } });

  const scopeAccounts = [managerAccount, operatorAccount, userAccount].filter(Boolean);
  for (const acc of scopeAccounts) {
    if (!acc) continue;
    await prisma.accountWarehouse.deleteMany({ where: { account_id: acc.id } });
    await prisma.accountWarehouse.create({
      data: { account_id: acc.id, warehouse_id: warehouse1.id, created_by: SEED_ACTOR },
    });
  }

  // Sample Notifications
  if (operatorAccount) {
    await prisma.notification.create({
      data: {
        user_id: operatorAccount.id,
        warehouse_id: warehouse1.id,
        title: 'Lệnh vận hành mới',
        content: 'Có 1 lệnh xuất kho (JOB-OUT-001) đang chờ xử lý.',
        type: 'INFO',
        category: 'JOB',
        ref_type: 'WAREHOUSE',
        ref_id: warehouse1.id,
        ref_code: warehouse1.code,
      },
    });
  }

  console.log('\n✅ Hoàn thành khởi tạo dữ liệu nghiệp vụ (BA Seed)!');
  console.log('------------------------------------------------------------');
  console.log('📦 Kho: Chu Lai WH-STEEL-01, Xưởng cắt WH-STEEL-02');
  console.log('🏗️ Tháp & Vị trí: TOWER-A, TOWER-B, LOC-A1-01, LOC-B1-01');
  console.log('📑 Vật tư & Khay: SS400, Q345B, TRAY-001 (5 tấm), TRAY-002 (trống)');
  console.log('⚙️ Lệnh vận hành: JOB-IN-001, JOB-OUT-001');
  console.log('------------------------------------------------------------');
}

main()
  .catch((e) => {
    console.error('❌ BA Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

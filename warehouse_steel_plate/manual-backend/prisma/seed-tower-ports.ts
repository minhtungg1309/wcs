import 'dotenv/config';
import { PrismaClient } from '../src/generated/prisma-client/index.js';

const prisma = new PrismaClient();

/**
 * Standalone, idempotent seed script that ONLY:
 * 1. Ensures zone_type `INOUT` ("Khu vực nhập/xuất hàng") exists.
 * 2. Re-links existing Tower zones named INOUT* (e.g. INOUT, INOUT2) from INBOUND -> INOUT.
 * 3. Creates/syncs Location records for Tower handoff ports (location_type = 'HANDOFF')
 *    and Tower buffer slots (location_type = 'BUFFER') without touching any other data.
 */
async function main() {
  const inoutZoneType = await prisma.zone_type.upsert({
    where: { code: 'INOUT' },
    update: {},
    create: {
      code: 'INOUT',
      name: 'Khu vực nhập/xuất hàng',
      image: 'inout',
      created_by: 'seed-tower-ports',
    },
  });
  console.log(`Ensured zone_type INOUT (${inoutZoneType.id})`);

  const towerZones = await prisma.zone.findMany({
    where: {
      zone_scope: 'TOWER',
      is_deleted: false,
      tower_id: { not: null },
    },
    include: {
      zone_type: true,
      nodes: {
        where: { is_deleted: false, node_type: 'TOWER' },
      },
    },
  });

  let updatedZones = 0;
  let upsertedLocations = 0;

  for (const zone of towerZones) {
    let typeCode = zone.zone_type.code.trim().toUpperCase();

    // Migrate zones whose code is INOUT* (currently tagged INBOUND) to zone_type INOUT
    if (
      typeCode === 'INBOUND' &&
      zone.code.trim().toUpperCase().startsWith('INOUT')
    ) {
      await prisma.zone.update({
        where: { id: zone.id },
        data: { zone_type_id: inoutZoneType.id, updated_by: 'seed-tower-ports' },
      });
      typeCode = 'INOUT';
      updatedZones++;
      console.log(`Updated zone ${zone.code} -> zone_type INOUT`);
    }

    const isHandoff =
      typeCode === 'INOUT' || typeCode === 'INBOUND' || typeCode === 'OUTBOUND';
    const isBuffer = typeCode === 'BUFFER';

    if (!isHandoff && !isBuffer) continue;

    const pointType = isHandoff ? 'HANDOFF' : 'WAIT';
    const locationType = isHandoff ? 'HANDOFF' : 'BUFFER';

    for (const node of zone.nodes) {
      const levelNumber = node.level_number ?? node.y;

      await prisma.node.update({
        where: { id: node.id },
        data: {
          point_type: pointType,
          is_storage: false,
          side_code: null,
          level_number: levelNumber,
          updated_by: 'seed-tower-ports',
        },
      });

      const existingLoc = await prisma.location.findUnique({
        where: { node_id: node.id },
      });

      const locData = {
        warehouse_id: zone.warehouse_id,
        location_scope: 'TOWER',
        tower_id: zone.tower_id,
        zone_id: zone.id,
        location_type: locationType,
        side_code: null,
        level_number: levelNumber,
        is_deleted: false,
      };

      if (existingLoc) {
        await prisma.location.update({
          where: { id: existingLoc.id },
          data: { ...locData, updated_by: 'seed-tower-ports' },
        });
      } else {
        await prisma.location.create({
          data: {
            ...locData,
            node_id: node.id,
            code: node.code,
            name: node.name,
            qrcode: node.qrcode || node.code,
            created_by: 'seed-tower-ports',
          },
        });
      }
      upsertedLocations++;
      console.log(
        `Synced ${locationType} location for node ${node.code} (zone ${zone.code})`,
      );
    }
  }

  console.log(
    `Done. Zones updated: ${updatedZones}, HANDOFF/BUFFER locations synced: ${upsertedLocations}.`,
  );
}

main()
  .catch((err) => {
    console.error('seed-tower-ports failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

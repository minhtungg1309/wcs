// Local-only HTTP stand-in. Never connects to or writes to the warehouse database.
import { createServer } from 'node:http';
const warehouse = { id: 'scene-test', code: 'TEST', name: 'Tower 3D test', warehouse_type: 'MANUAL', number_tower: 2 };
const types = [{ id: 'storage-type', code: 'STORAGE', name: 'Lưu trữ' }, { id: 'lift-type', code: 'LIFTER', name: 'Thang nâng' }, { id: 'moving-type', code: 'MOVING', name: 'Đường đi' }, { id: 'out-type', code: 'OUTBOUND', name: 'Xuất hàng' }];
const towers = [0, 1].map(index => ({ id: `t${index}`, code: `T${index}`, name: `Tower ${index + 1}`, tower_type: 'TOWER', tower_order: index, warehouse_id: warehouse.id,
  nodes: [2, index ? 3 : 5].flatMap(level => [1, 3].map((x, side) => ({ id: `n-${index}-${side}-${level}`, tower_id: `t${index}`, zone_id: `z${index}`, code: `T${index}-${side ? 'B' : 'A'}-${level}`, name: `Ô ${index}-${side}-${level}`, x: x + index * 6, y: level, z: 1, side_code: side ? 'B' : 'A', level_number: level, is_storage: true, directions: ['0','0','0','0'], neighbor_mask: '0000' }))),
}));
const zones = towers.map(t => ({ id: `z${t.tower_order}`, tower_id: t.id, name: t.name, code: t.code, zone_type_id: types[0].id, zone_type_code: 'STORAGE', zone_type_name: 'Lưu trữ', nodes: [...t.nodes] }));
for (const tower of towers) {
  const liftNodes = [2, 5].map(level => ({ id: `lift-${tower.id}-${level}`, tower_id: tower.id, zone_id: `lift-zone-${tower.id}`, code: `LIFT-${tower.id}-${level}`, name: 'Lift stop', x: 2 + tower.tower_order * 6, y: level, z: 1, is_storage: false, neighbor_mask: '1010' }));
  zones.push({ id: `lift-zone-${tower.id}`, tower_id: tower.id, name: 'Lifter', code: `L-${tower.id}`, zone_type_id: types[1].id, zone_type_code: 'LIFTER', zone_type_name: 'Thang nâng', nodes: liftNodes });
  tower.nodes.push(...liftNodes);
  const pathNodes = [2, 3].map(x => ({ id: `path-${tower.id}-${x}`, tower_id: tower.id, zone_id: `path-zone-${tower.id}`, code: `PATH-${tower.id}-${x}`, name: 'Đường đi phía dưới', x: x + tower.tower_order * 6, y: 1, is_storage: false, neighbor_mask: x === 2 ? '1100' : '0100' }));
  const outNode = { id: `out-${tower.id}`, tower_id: tower.id, zone_id: `out-zone-${tower.id}`, code: `OUT-${tower.id}`, name: 'Điểm xuất bên phải', x: 4 + tower.tower_order * 6, y: 1, is_storage: false, neighbor_mask: '0001' };
  zones.push({ id: `path-zone-${tower.id}`, tower_id: tower.id, name: 'Đường đi', code: `PATH-${tower.id}`, zone_type_id: types[2].id, zone_type_code: 'MOVING', zone_type_name: 'Đường đi', nodes: pathNodes });
  zones.push({ id: `out-zone-${tower.id}`, tower_id: tower.id, name: 'Khu xuất hàng', code: `OUT-${tower.id}`, zone_type_id: types[3].id, zone_type_code: 'OUTBOUND', zone_type_name: 'Xuất hàng', nodes: [outNode] });
  tower.nodes.push(...pathNodes, outNode);
}
const locations = towers.flatMap(t => t.nodes.filter(n => n.is_storage).map((n, index) => ({ id: `loc-${n.id}`, node_id: n.id, tower_id: t.id, zone_id: n.zone_id, code: n.code, name: n.name, x: n.x, y: n.y, side_code: n.side_code, level_number: n.level_number, location_type: 'STORAGE', is_occupied: index === 0, is_reserved: index === 1, node: n, zone: zones.find(z => z.id === n.zone_id) })));
const handoff = towers[1].nodes.find(node => node.id === 'out-t1');
locations.push({
  id: 'loc-handoff-t1', node_id: handoff.id, tower_id: handoff.tower_id,
  zone_id: handoff.zone_id, code: handoff.code, name: handoff.name, x: handoff.x, y: handoff.y,
  location_scope: 'TOWER', location_type: 'HANDOFF', is_occupied: true, is_reserved: true,
});
const movementJobs = [];
const movementWarehouse = { id: "movement-test", name: "Kho kiểm thử", code: "TEST-JOB" };
const movementTower = { id: 'movement-tower', name: 'Module 1', code: 'M1' };
const movementSlot = { id: 'movement-slot', code: 'A-01', status: 1, is_occupied: false, tower_id: movementTower.id };
const movementPort = { id: 'movement-port', code: 'IN-01', tower_id: movementTower.id };
const movementTray = { id: 'movement-tray', tray_code: 'TRAY-E2E', warehouse_id: 'movement-test', status: 'IDLE', total_sheets: 10, gross_weight_kg: 30, location_id: null, location: null, handoff_location: null };
const movementPath = '/warehouse/movement-test/trays/movement-tray/movements';

async function readBody(req) {
  let body = '';
  for await (const chunk of req) body += chunk;
  return JSON.parse(body);
}

function invalidMovement(res) {
  res.writeHead(400, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ message: 'Invalid movement' }));
}
let floorLayout = { version: 0 };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname.replace(/^\/api/, '');
  let data = { elements: [], total: 0 };
  if (path === '/health') data = { ok: true };
  else if (path === '/authorization/me') data = { user: { id: 'fixture-user', name: '3D test', roles: ['ADMIN'], must_change_password: false }, menus: [], data: { permissions: ['TRAY:UPDATE', 'LOCATION:READ', 'WAREHOUSE:READ', 'JOB:READ'] } };
  else if (path === '/trays') data = { data: [movementTray], meta: { total: 1 } };
  else if (path === '/warehouse/movement-test/jobs') {
    const type = new URL(req.url, 'http://localhost').searchParams.get('job_type');
    const jobs = movementJobs.filter(job => !type || job.job_type === type);
    data = { success: true, data: jobs, meta: { total: jobs.length } };
  }
  else if (path === '/warehouse/movement-test/locations') data = { data: [movementSlot] };
  else if (path === '/warehouse/movement-test/tower') data = { elements: [movementTower] };
  else if (path === '/warehouse/movement-test/jobs/outbound-materials') {
    data = { success: true, data: [{
      id: 'spec-1', thickness_mm: 5,
      material: { code: 'THEP-01', name: 'Thép kiểm thử', width_mm: 100, length_mm: 200, material_grade: null },
    }] };
  }
  else if (path === '/warehouse/movement-test/jobs/recommend-outbound' && req.method === 'POST') {
    const body = await readBody(req);
    if (body.material_specification_id !== 'spec-1' || ![8, 9].includes(body.quantity) ||
        !['FEWEST', 'CONSOLIDATE'].includes(body.mode)) return invalidMovement(res);
    data = { success: true, data: body.quantity === 9 ? {
      requested_sheets: 9, stored_sheets: 10, available_sheets: 0, reserved_sheets: 0,
      busy_port_sheets: 10, total_sheets: 0, excess_sheets: 0, items: [],
    } : {
      requested_sheets: 8, stored_sheets: 10, available_sheets: 10, total_sheets: 10, excess_sheets: 2,
      items: [{ id: movementTray.id, tray_code: movementTray.tray_code, sheets: 10, tower_name: movementTower.name,
        location_code: movementSlot.code, port_code: movementPort.code }],
    } };
  }
  else if (path === '/warehouse/movement-test/jobs/outbound-batches' && req.method === 'POST') {
    const body = await readBody(req);
    if (!body.request_id || body.material_specification_id !== 'spec-1' || body.quantity !== 8 ||
        body.mode !== 'CONSOLIDATE' || body.total_sheets !== 10 || body.tray_ids?.[0] !== movementTray.id ||
        movementTray.location_id !== movementSlot.id) return invalidMovement(res);
    movementJobs.unshift({
      id: body.request_id, code: 'OUTBOUND-' + body.request_id, job_type: 'OUTBOUND', status: 'RUNNING',
      tray: { tray_code: movementTray.tray_code }, created_at: new Date().toISOString(),
      from_location: movementSlot, to_location: movementPort,
    });
    data = { success: true, data: [movementJobs[0]], message: 'Đã tạo 1 lệnh xuất nguyên khay' };
  }
  else if (path === '/warehouse/movement-test/jobs/suggest-inbound' && req.method === 'POST') {
    const body = await readBody(req);
    if (body.tray_id !== movementTray.id || body.tower_id !== undefined) return invalidMovement(res);
    data = { data: {
      tray_id: movementTray.id, tower_id: movementTower.id, tower_code: movementTower.code,
      tower_name: movementTower.name, location_code: movementSlot.code, location_id: movementSlot.id,
      from_location_id: movementPort.id, from_location_code: movementPort.code, level_number: 1, side_code: 'LEFT',
    } };
  }
  else if (path === `${movementPath}/inbound-handoff/${movementTower.id}` && req.method === 'PUT') {
    const body = await readBody(req);
    if (body.handoff_location_id !== movementPort.id) return invalidMovement(res);
    movementTray.handoff_location = movementPort;
    data = { data: movementPort };
  }
  else if (path === '/warehouse/movement-test/jobs/suggest-outbound' && req.method === 'POST') {
    data = { data: { can_execute: true, tray_code: movementTray.tray_code, location_code: movementSlot.code } };
  }
  else if ((path === movementPath || path === `${movementPath}/start-outbound`) && req.method === 'POST') {
    const body = await readBody(req);
    const inbound = path === movementPath;
    const job_type = inbound ? 'INBOUND' : 'OUTBOUND';
    if (!body.request_id || (inbound
      ? body.job_type !== 'INBOUND' || !movementTray.handoff_location || body.handoff_location_id !== movementTray.handoff_location.id || body.tower_id !== undefined || body.location_id !== undefined
      : body.location_id !== movementSlot.id || movementTray.location_id !== movementSlot.id)) return invalidMovement(res);
    if (inbound) {
      movementSlot.is_occupied = true;
      movementTray.location_id = movementSlot.id;
      movementTray.location = movementSlot;
      movementTray.handoff_location = null;
    }
    movementJobs.unshift({
      id: body.request_id, code: job_type + '-' + body.request_id, job_type, status: inbound ? 'COMPLETED' : 'RUNNING',
      tray: { tray_code: movementTray.tray_code }, created_at: new Date().toISOString(),
      from_location: inbound ? movementPort : movementSlot,
      to_location: inbound ? movementSlot : movementPort,
    });
    data = { success: true, data: { id: body.request_id } };
  }
  else if (path === '/warehouse') data = { elements: [warehouse, movementWarehouse] };
  else if (path === '/warehouse/scene-test') data = warehouse;
  else if (path === '/warehouse/scene-test/tower') data = { elements: [...towers, ...[2, 3].map(i => ({ ...towers[0], id: 't' + i, name: 'Tower ' + (i + 1), nodes: [] }))] };
  else if (path === '/warehouse/scene-test/floor-map') {
    if (req.method === 'PUT') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const layout = JSON.parse(body);
      floorLayout = { ...layout, version: layout.version + 1 };
    }
    data = floorLayout;
  }
  else if (path === '/warehouse/scene-test/tower-map') data = { towers, zones, elevation: { rows: 10, columns: 12 } };
  else if (path === '/warehouse/scene-test/locations') data = { elements: locations, total: locations.length };
  else if (path === '/zone-type') data = { elements: types };
  res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data));
});
server.listen(3306, '127.0.0.1');
process.on('SIGTERM', () => server.close());

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function helpers() {
  const exports = {};
  const source = fs.readFileSync('app/(app)/(warehouse)/warehouse/[id]/components/three/tower-scene.ts', 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports });
  return exports;
}
test('3D uses exact location IDs and sparse business levels, not display rows or generated slots', () => {
  const { buildTowerScene } = helpers();
  const nodes = [
    { nodeId: 'n1', regionId: 't1', areaType: 'storage', x: 2, y: 9 },
    { nodeId: 'n2', regionId: 't1', areaType: 'storage', x: 4, y: 3 },
    { nodeId: 'lift', regionId: 't1', areaType: 'lifter', x: 3, y: 1 },
  ];
  const locations = [
    { id: 'loc1', node_id: 'n1', tower_id: 't1', side_code: 'A', level_number: 2, is_occupied: true },
    { id: 'loc2', node_id: 'n2', tower_id: 't1', side_code: 'B', level_number: 5, is_occupied: false },
  ];
  const scene = buildTowerScene([{ id: 't1', code: 'T01', name: 'Tower 1' }], nodes, locations);
  assert.equal(scene.slots.length, 2);
  assert.deepEqual(Array.from(scene.towers[0].sides), ['A', 'B']);
  assert.ok(scene.slots[0].x < scene.slots[1].x);
  assert.deepEqual(Array.from(scene.slots, s => s.id), ['loc1', 'loc2']);
  assert.equal(scene.slots[0].level, 2);
  assert.equal(scene.slots[1].level, 5);
  assert.ok(scene.slots[1].y > scene.slots[0].y);
  assert.equal(scene.towers[0].hasLifter, true);
  assert.equal(scene.occupied, 1);
});
test('functional tower locations preserve occupancy without increasing storage capacity', () => {
  const { buildTowerScene } = helpers();
  const modules = [{ id: 't1', code: 'T01', name: 'Tower 1' }];
  const nodes = [
    { nodeId: 'handoff', regionId: 't1', x: 2, y: 1 },
    { nodeId: 'buffer', regionId: 't1', areaType: 'buffer', x: 3, y: 1 },
    { nodeId: 'deleted', regionId: 't1', areaType: 'buffer', x: 4, y: 1 },
  ];
  const locations = [
    { id: 'port', node_id: 'handoff', tower_id: 't1', location_type: 'HANDOFF', is_occupied: true },
    { id: 'temp', node_id: 'buffer', tower_id: 't1', location_type: 'BUFFER', is_occupied: false, is_reserved: true },
    { id: 'old', node_id: 'deleted', tower_id: 't1', location_type: 'BUFFER', is_occupied: true, is_deleted: true },
  ];
  const scene = buildTowerScene(modules, nodes, locations);
  assert.equal(scene.points.find(point => point.nodeId === 'handoff').occupancy?.occupied, true);
  assert.equal(scene.points.find(point => point.nodeId === 'buffer').occupancy?.reserved, true);
  assert.equal(scene.points.find(point => point.nodeId === 'buffer').occupancy?.occupied, false);
  assert.equal(scene.points.find(point => point.nodeId === 'deleted').occupancy, undefined);
  assert.ok(scene.stations.some(point => point.nodeId === 'handoff'));
  assert.equal(scene.slots.length, 0);
  assert.equal(buildTowerScene(modules, nodes, locations.map(location =>
    location.id === 'temp' ? { ...location, is_occupied: true } : location,
  )).points.find(point => point.nodeId === 'buffer').occupancy?.occupied, true);
});

test('different tower heights, empty towers and an empty warehouse never get phantom capacity', () => {
  const { buildTowerScene } = helpers();
  const scene = buildTowerScene([{ id: 'a', name: 'A', code: 'A' }, { id: 'b', name: 'B', code: 'B' }], [], []);
  assert.equal(scene.slots.length, 0);
  assert.equal(scene.occupied, 0);
  assert.equal(scene.towers.length, 2);
  assert.equal(buildTowerScene([], [], []).towers.length, 0);
});
test('rejects foreign, deleted, non-storage and malformed locations instead of guessing coordinates', () => {
  const { buildTowerScene } = helpers();
  const nodes = [{ nodeId: 'n', regionId: 't', areaType: 'storage', x: 1, y: 1 }];
  const base = { id: 'valid', node_id: 'n', tower_id: 't', side_code: 'A', level_number: 7 };
  const locations = [base, { ...base, id: 'foreign', tower_id: 'other' }, { ...base, id: 'deleted', is_deleted: true }, { ...base, id: 'bad-level', level_number: 0 }];
  const result = buildTowerScene([{ id: 't', code: 'T', name: 'T' }], nodes, locations);
  assert.equal(result.slots.length, 1);
  assert.equal(result.slots[0].level, 7);
});

test('maps non-storage zones and directed adjacent nodes without requiring a Location or level', () => {
  const { buildTowerScene, PREVIEW } = helpers();
  const modules = [{ id: 't', code: 'T', name: 'Tower' }];
  const nodes = [
    { nodeId: 'left', regionId: 't', areaType: 'storage', x: 2, y: 2 },
    { nodeId: 'right', regionId: 't', areaType: 'storage', x: 4, y: 2 },
    { nodeId: 'lift', regionId: 't', areaType: 'lifter', x: 3, y: 2, directions: { down: true, right: true } },
    { nodeId: 'path', regionId: 't', areaType: '', x: 3, y: 1, directions: { right: true } },
    { nodeId: 'out', regionId: 't', areaType: 'outbound', x: 4, y: 1 },
    { nodeId: 'unknown', regionId: 't', areaType: 'custom', x: 5, y: 1, directions: { right: true } },
    { nodeId: 'foreign', regionId: 'other', x: 6, y: 1 },
    { nodeId: 'bad', regionId: 't', x: '', y: 1 },
  ];
  const locations = ['left', 'right'].map((id, index) => ({ id: `loc-${id}`, node_id: id, tower_id: 't', side_code: index ? 'B' : 'A', level_number: 2 }));
  const zones = [{ id: 'z-out', regionId: 't', name: 'Điểm trả hàng', code: 'OUT-01', areaType: 'outbound', nodes: ['0,3'] }];
  const scene = buildTowerScene(modules, nodes, locations, zones);
  assert.equal(scene.slots.length, 2, 'functional nodes do not increase storage capacity');
  assert.equal(scene.points.length, 6);
  const lift = scene.points.find(p => p.nodeId === 'lift');
  const out = scene.points.find(p => p.nodeId === 'out');
  const path = scene.points.find(p => p.nodeId === 'path');
  assert.equal(lift.x, (scene.slots[0].x + scene.slots[1].x) / 2);
  assert.equal(lift.y, scene.slots[0].y);
  assert.equal(path.y, PREVIEW.base);
  assert.equal(out.x, scene.slots[1].x);
  assert.equal(out.zoneId, 'z-out');
  assert.equal(out.zoneName, 'Điểm trả hàng');
  assert.equal(scene.points.find(p => p.nodeId === 'left').slotId, 'loc-left');
  assert.deepEqual(Array.from(scene.edges, e => `${e.from}>${e.to}`).sort(), ['lift>path', 'lift>right', 'path>out']);
  assert.ok(scene.points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
});

test('route projection follows calibrated storage heights and never connects across towers or gaps', () => {
  const { buildTowerScene } = helpers();
  const modules = [{ id: 'a', code: 'A', name: 'A' }, { id: 'b', code: 'B', name: 'B' }];
  const nodes = [
    { nodeId: 's1', regionId: 'a', areaType: 'storage', x: 1, y: 1 },
    { nodeId: 's5', regionId: 'a', areaType: 'storage', x: 1, y: 5 },
    { nodeId: 'p', regionId: 'a', x: 2, y: 3, directions: { right: true, up: true } },
    { nodeId: 'gap', regionId: 'a', x: 2, y: 5 },
    { nodeId: 'other', regionId: 'b', x: 3, y: 3 },
  ];
  const locations = [{ id: 'l1', node_id: 's1', side_code: 'A', level_number: 2 }, { id: 'l5', node_id: 's5', side_code: 'A', level_number: 6 }];
  const scene = buildTowerScene(modules, nodes, locations);
  const p = scene.points.find(p => p.nodeId === 'p');
  assert.equal(p.y, (scene.slots[0].y + scene.slots[1].y) / 2);
  assert.equal(scene.edges.length, 0);
  assert.equal(buildTowerScene([], nodes, locations).points.length, 0);
});

test('all towers keep global 2D column spacing and the lifter shaft follows its configured column', () => {
  const { buildTowerScene, PREVIEW } = helpers();
  const nodes = [
    { nodeId: 'a-left', regionId: 'a', areaType: 'storage', x: 2, y: 2 },
    { nodeId: 'a-right', regionId: 'a', areaType: 'storage', x: 6, y: 2 },
    { nodeId: 'lift', regionId: 'a', areaType: 'lifter', x: 3, y: 2 },
    { nodeId: 'out', regionId: 'a', areaType: 'outbound', x: 7, y: 1 },
    { nodeId: 'b-left', regionId: 'b', areaType: 'storage', x: 12, y: 2 },
  ];
  const locations = ['a-left', 'a-right', 'b-left'].map((nodeId, i) => ({ id: `loc-${nodeId}`, node_id: nodeId, side_code: i === 1 ? 'B' : 'A', level_number: 2 }));
  const scene = buildTowerScene([{ id: 'a', code: 'A', name: 'A' }, { id: 'b', code: 'B', name: 'B' }], nodes, locations);
  const point = id => scene.points.find(p => p.nodeId === id);
  assert.equal(point('b-left').x - point('a-left').x, 10 * PREVIEW.columnPitch);
  assert.equal(point('lift').x - point('a-left').x, PREVIEW.columnPitch);
  assert.equal(scene.towers[0].shafts[0].x, point('lift').x);
  assert.equal(scene.towers[0].bankXs[1], point('a-right').x);
  assert.ok(point('out').x > scene.towers[0].bankXs[1]);
});

test('functional-only module retains zone identities without inventing storage banks', () => {
  const { buildTowerScene } = helpers();
  const zones = [
    { id: 'z-wrong', regionId: 't', areaType: 'storage', name: 'Wrong', code: 'S', nodes: ['0,0'] },
    { id: 'z-right', regionId: 't', areaType: 'outbound', name: 'Output', code: 'OUT', nodes: ['0,0'] },
  ];
  const scene = buildTowerScene([{ id: 't', name: 'Tower', code: 'T' }], [
    { nodeId: 'out', zoneId: 'z-right', regionId: 't', x: 1, y: 1 },
    { nodeId: 'plain', regionId: 't', x: 2, y: 1 },
  ], [], zones);
  assert.equal(scene.points[0].zoneId, 'z-right');
  assert.equal(scene.points[0].areaType, 'outbound');
  assert.equal(scene.points[1].zoneId, undefined);
  assert.equal(scene.points.length, 2);
  assert.equal(scene.towers[0].bankXs.length, 0);
  assert.equal(scene.slots.length, 0);
  assert.equal(scene.edges.length, 0);
});

test('transfer stations use the exact functional node pose and tracks only follow connected horizontal nodes', () => {
  const { buildTowerScene, PREVIEW } = helpers();
  const nodes = [
    { nodeId: 'left', regionId: 't', areaType: 'storage', x: 2, y: 2 },
    { nodeId: 'right', regionId: 't', areaType: 'storage', x: 4, y: 2 },
    { nodeId: 'lift', regionId: 't', areaType: 'lifter', x: 3, y: 9 },
    { nodeId: 'bottom', regionId: 't', x: 3, y: 1, directions: { right: true } },
    { nodeId: 'path', regionId: 't', areaType: 'moving', x: 4, y: 1, directions: { right: true } },
    { nodeId: 'in', regionId: 't', areaType: 'inbound', x: 5, y: 1 },
    { nodeId: 'out', regionId: 't', areaType: 'outbound', x: 8, y: 1 },
    { nodeId: 'waiting', regionId: 't', areaType: 'waiting', x: 9, y: 1 },
  ];
  const locations = ['left', 'right'].map((node_id, i) => ({ id: node_id, node_id, side_code: i ? 'B' : 'A', level_number: 2 }));
  const scene = buildTowerScene([{ id: 't', code: 'T', name: 'T' }], nodes, locations);
  assert.deepEqual(Array.from(scene.stations, point => point.nodeId), ['in', 'out']);
  const inbound = scene.stations[0];
  assert.equal(inbound.x, scene.points.find(p => p.nodeId === 'in').x);
  assert.equal(inbound.y, PREVIEW.base);
  assert.ok(Math.abs(scene.towers[0].shafts[0].y - (PREVIEW.base + 8 * PREVIEW.levelPitch)) < 1e-9);
  assert.equal(scene.tracks.length, 1, 'no invented route to disconnected outbound station');
  assert.equal(scene.tracks[0].xMin, scene.points.find(p => p.nodeId === 'bottom').x);
  assert.equal(scene.tracks[0].xMax, inbound.x);
  assert.equal(scene.tracks[0].y, inbound.y);
  assert.equal(scene.slots.length, 2);
});

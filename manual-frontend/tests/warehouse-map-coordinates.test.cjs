const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function helpers() {
  const exports = {};
  const source = fs.readFileSync('app/(app)/(warehouse)/warehouse/[id]/components/map-coordinates.ts', 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports });
  return exports;
}

test('plan retains existing coordinates; elevation places level one at bottom', () => {
  const { projectRow } = helpers();
  assert.equal(projectRow(0, 30, 'PLAN'), 0);
  assert.equal(projectRow(0, 30, 'ELEVATION'), 29);
  assert.equal(projectRow(29, 30, 'ELEVATION'), 0);
});

test('projection round trips every level, including fractional label centers', () => {
  const { projectRow } = helpers();
  for (const mode of ['PLAN', 'ELEVATION']) {
    for (const rows of [1, 5, 30, 100]) {
      for (let row = 0; row < rows; row += 0.5) {
        assert.equal(projectRow(projectRow(row, rows, mode), rows, mode), row);
      }
    }
  }
});

test('four double towers keep distinct global columns at every level', () => {
  const { projectRow, validateMapLayout } = helpers();
  const regions = Array.from({ length: 4 }, (_, tower) => ({
    id: `t${tower}`, mapScopeId: 'f1',
    nodes: Array.from({ length: 30 }, (_, level) => [0, 1].map(side => `${level},${tower * 3 + side}`)).flat(),
  }));
  assert.equal(validateMapLayout(regions, 30, 11), null);
  const cells = regions.flatMap(f => f.nodes.map(key => {
    const [row, col] = key.split(',').map(Number);
    return `${projectRow(row, 30, 'ELEVATION')},${col}`;
  }));
  assert.equal(new Set(cells).size, 240);
  regions[1].nodes.push('0,0');
  assert.match(validateMapLayout(regions, 30, 11), /trùng/);
});

test('layout rejects out of bounds and permits same coordinates on separate physical regions', () => {
  const { validateMapLayout } = helpers();
  const a = { id: 'a', mapScopeId: 'f1', nodes: ['0,0'] };
  assert.equal(validateMapLayout([a, { ...a, id: 'b', mapScopeId: 'f2' }], 1, 1), null);
  for (const key of ['-1,0', '1,0', '0,1', '0.5,0', 'NaN,0']) {
    assert.match(validateMapLayout([{ ...a, nodes: [key] }], 1, 1), /tọa độ/);
  }
});

test('goods follow node identity even when another tower or floor has matching codes', () => {
  const { locationMatchesNode } = helpers();
  const node = { nodeId: 'node-a', name: 'A01', x: 1, y: 1, z: 1 };
  assert.equal(locationMatchesNode({ node_id: 'node-b', code: 'A01', x: 1, y: 1, z: 1 }, node), false);
  assert.equal(locationMatchesNode({ node_id: ' NODE-A ', x: 99, y: 99, z: 2 }, node), true);
  assert.equal(locationMatchesNode({ x: 1, y: 1, z: 2 }, node), false);
  assert.equal(locationMatchesNode({ x: '1', y: '1', z: '1' }, node), true);
  assert.equal(locationMatchesNode({ x: 1, y: 1 }, node), false);
  assert.equal(locationMatchesNode({ code: 'A01', z: 2 }, node), false);
  assert.equal(locationMatchesNode({ qrcode: 'qr-1' }, { qrCode: 'QR-1' }), true);
});

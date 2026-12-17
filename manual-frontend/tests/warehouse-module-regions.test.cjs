const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function helpers() {
  const exports = {};
  const source = fs.readFileSync('app/(app)/(warehouse)/warehouse/[id]/components/module-regions.ts', 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports });
  return exports;
}

test('selecting a tower reuses its existing region and node identities', () => {
  const { resolveModuleRegion } = helpers();
  const existing = { id: 'tf1', moduleId: 't1', mapScopeId: 'f1', nodes: ['0,0'], devices: [] };
  const region = resolveModuleRegion({ id: 't1', name: 'Tower 1' }, [existing], 'f1', 'draft');
  assert.equal(region, existing);
});

test('selecting an unconfigured tower creates a region already linked to tower and physical floor', () => {
  const { resolveModuleRegion } = helpers();
  const otherFloor = { id: 'old', moduleId: 't1', mapScopeId: 'f2', nodes: ['0,0'], devices: [] };
  const region = resolveModuleRegion({ id: 't1', name: 'Tower 1' }, [otherFloor], 'f1', 'draft');
  assert.equal(region.id, 'draft');
  assert.equal(region.moduleId, 't1');
  assert.equal(region.mapScopeId, 'f1');
  assert.equal(region.name, 'Tower 1');
  assert.equal(region.isNew, true);
  assert.equal(region.nodes.length, 0);
  assert.equal(resolveModuleRegion({ id: 't1', name: 'Tower 1' }, [region], 'f1', 'draft2'), region);
});

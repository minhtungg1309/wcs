const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

test('zone type code wins over misleading display names', () => {
  const { resolveZoneAreaType } = helpers();
  assert.equal(resolveZoneAreaType('LIFTER', 'Khu vực chờ'), 'lifter');
  assert.equal(resolveZoneAreaType(' lifter ', 'Bãi đỗ'), 'lifter');
  assert.equal(resolveZoneAreaType('MOVING', 'Khu vực lưu trữ'), 'moving');
  assert.equal(resolveZoneAreaType('WAITING', 'Thang lifter'), 'waiting');
  assert.equal(resolveZoneAreaType('', 'Khu vực chờ'), 'waiting');
});

function helpers() {
  const exports = {};
  const source = fs.readFileSync(
    'app/(app)/(warehouse)/warehouse/[id]/components/manual-warehouse-config.ts',
    'utf8',
  );
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  vm.runInNewContext(code, { exports });
  return exports;
}

test('manual zone requires type, name, code, floor and saved positions', () => {
  const { validateManualZones } = helpers();
  const result = validateManualZones([
    {
      name: '',
      code: '',
      regionId: '',
      zoneTypeId: '',
      areaType: '',
      nodeIds: [],
    },
  ]);

  assert.equal(result.ok, false);
  assert.match(result.message, /Loại khu vực/);
});

test('storage zone is a generic tray storage zone and does not require material', () => {
  const { validateManualZones } = helpers();

  const storage = validateManualZones([
    {
      name: 'Kệ A', code: 'ST-A', regionId: 'floor-1', zoneTypeId: 'type-storage',
      areaType: 'storage', nodeIds: ['node-1'],
    },
  ]);
  assert.equal(storage.ok, true);

  const waiting = validateManualZones([
    {
      name: 'Chờ', code: 'WAIT', regionId: 'floor-1', zoneTypeId: 'type-wait',
      areaType: 'waiting', nodeIds: ['node-2'],
    },
  ]);
  assert.equal(waiting.ok, true);
});

test('manual warehouse uses the shared configuration UI with all relevant tabs', () => {
  const { getWarehouseConfigTabs } = helpers();
  assert.deepEqual(
    Array.from(getWarehouseConfigTabs(true), (tab) => tab.value),
    ['grid', 'module', 'area', 'position'],
  );
  assert.deepEqual(
    Array.from(getWarehouseConfigTabs(false), (tab) => tab.value),
    ['grid', 'module', 'area', 'position'],
  );

  const profile = fs.readFileSync(
    'app/(app)/(warehouse)/warehouse/[id]/components/ProfileContent.tsx',
    'utf8',
  );
  assert.doesNotMatch(profile, /import ManualWarehouseConfigContent/);
});

test('elevation config has module, area and position steps, with module editing the map region', () => {
  const { getWarehouseConfigTabs, getMapEditingTab } = helpers();
  const tabs = Array.from(getWarehouseConfigTabs(true, 'ELEVATION'), tab => tab.value);
  assert.deepEqual(tabs, ['grid', 'module', 'area', 'position']);
  assert.equal(getMapEditingTab('module', 'ELEVATION'), 'region');
  assert.equal(getMapEditingTab('module', 'PLAN'), 'module');
  assert.equal(getMapEditingTab('area', 'ELEVATION'), 'area');
  assert.equal(getMapEditingTab('position', 'ELEVATION'), 'position');
});

test('standing tower rises from its base with three columns and leaves the floor row free', () => {
  const { buildStandingTowerCells } = helpers();
  assert.equal(Array.from(buildStandingTowerCells(2, 4, 2, 5, 5)).join('|'), '2,2|2,3|2,4|3,2|3,3|3,4');
  assert.equal(buildStandingTowerCells(2, 4, 5, 5, 5), null);
  assert.equal(buildStandingTowerCells(3, 4, 2, 5, 5), null);
});

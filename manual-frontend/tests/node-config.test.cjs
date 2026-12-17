const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const exportsObject = {};
const source = fs.readFileSync('app/(app)/(warehouse)/warehouse/[id]/components/node-config.ts', 'utf8');
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: exportsObject });

test('every direction combination survives save and reload in UP RIGHT DOWN LEFT order', () => {
  const { parseNodeDirections, serializeNodeDirections } = exportsObject;
  for (let value = 0; value < 16; value++) {
    const mask = value.toString(2).padStart(4, '0');
    assert.equal(Array.from(serializeNodeDirections(parseNodeDirections({ neighbor_mask: mask }))).join(''), mask);
    assert.equal(Array.from(serializeNodeDirections(parseNodeDirections({ neighbor_mask: mask.split('').join(';') }))).join(''), mask);
  }
});
test('array flags take priority and missing or malformed directions stay empty', () => {
  const { parseNodeDirections, serializeNodeDirections } = exportsObject;
  assert.equal(Array.from(serializeNodeDirections(parseNodeDirections({ directions: ['0','1','0','1'], neighbor_mask: '1111' }))).join(''), '0101');
  for (const node of [{}, { neighbor_mask: 'bad' }, { directions: [] }]) {
    assert.equal(Array.from(serializeNodeDirections(parseNodeDirections(node))).join(''), '0000');
  }
});

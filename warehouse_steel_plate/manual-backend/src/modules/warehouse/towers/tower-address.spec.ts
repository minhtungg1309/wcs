import { describe, expect, it } from 'vitest';
import { validateTowerLayout, validateStorageAddresses } from './tower-address.js';

describe('direct tower map', () => {
  it('accepts sparse levels without renumbering', () => {
    const nodes = [{ x: 1, y: 1, side_code: 'A', level_number: 1 }, { x: 1, y: 5, side_code: 'A', level_number: 5 }];
    expect(() => validateTowerLayout([{ id: 't1', nodes }], 10, 10)).not.toThrow();
    expect(() => validateStorageAddresses(nodes)).not.toThrow();
    expect(nodes[1].level_number).toBe(5);
  });
  it('rejects overlapping tower regions, duplicate towers and out of bounds cells', () => {
    expect(() => validateTowerLayout([{ id: 'a', nodes: [{ x: 1, y: 1 }] }, { id: 'b', nodes: [{ x: 1, y: 1 }] }], 10, 10)).toThrow();
    expect(() => validateTowerLayout([{ id: 'a', nodes: [] }, { id: 'a', nodes: [] }], 10, 10)).toThrow();
    expect(() => validateTowerLayout([{ id: 'a', nodes: [{ x: 11, y: 1 }] }], 10, 10)).toThrow();
  });
  it('rejects duplicate business addresses independently of display coordinates', () => {
    expect(() => validateStorageAddresses([{ side_code: 'A', level_number: 2 }, { side_code: 'A', level_number: 2 }])).toThrow();
    expect(() => validateStorageAddresses([{ side_code: '', level_number: 1 }])).toThrow();
  });
});

describe('shared map floor ownership', () => {
  it('rejects a tower cell that overlaps an existing floor cell', () => {
    const tower = { id: 'tower', nodes: [{ x: 2, y: 2 }] };
    const floorCells = new Set(['2,2']);
    expect(() => validateTowerLayout([tower], 5, 5, floorCells)).toThrow('mặt sàn');
  });
});

import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { validateSync } from 'class-validator';
import { TowerNodeConfigDto } from '../map/tower-map.dto.js';
import { directionMask, readDirections } from './node-directions.js';

describe('node direction contract', () => {
  it('uses UP RIGHT DOWN LEFT and accepts explicit zero directions', () => {
    expect(directionMask(['1', '0', '1', '0'])).toBe('1010');
    expect(directionMask(['0', '0', '0', '0'])).toBe('0000');
    expect(readDirections('1;0;1;0').directions).toEqual(['1', '0', '1', '0']);
    expect(readDirections(null).neighbor_mask).toBe('0000');
    expect(readDirections('invalid').neighbor_mask).toBe('0000');
  });
  it('rejects malformed flags and null values rather than silently resetting directions', () => {
    for (const directions of [[], ['1'], ['1', '0', '2', '0'], [1, 0, 1, 0], null]) {
      expect(() => directionMask(directions as string[])).toThrow();
      expect(validateSync(Object.assign(new TowerNodeConfigDto(), { directions })).length).toBeGreaterThan(0);
    }
    expect(validateSync(Object.assign(new TowerNodeConfigDto(), { name: 'Rename only' }))).toEqual([]);
    expect(validateSync(Object.assign(new TowerNodeConfigDto(), { name: ' ' })).length).toBeGreaterThan(0);
  });
});

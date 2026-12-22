import type { DirectionFlags } from './warehouse-types';

export function parseNodeDirections(node: { directions?: unknown; neighbor_mask?: string | null }): DirectionFlags {
  const array = Array.isArray(node.directions) ? node.directions.map(String) : [];
  const mask = array.length === 4 && array.every(value => value === '0' || value === '1')
    ? array.join('') : (node.neighbor_mask || '').replace(/;/g, '');
  const valid = /^[01]{4}$/.test(mask) ? mask : '0000';
  return { up: valid[0] === '1', right: valid[1] === '1', down: valid[2] === '1', left: valid[3] === '1' };
}

export function serializeNodeDirections(flags: DirectionFlags): string[] {
  return [flags.up, flags.right, flags.down, flags.left].map(value => value ? '1' : '0');
}

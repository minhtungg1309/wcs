import { BadRequestException } from '@nestjs/common';

/** Canonical order: UP, RIGHT, DOWN, LEFT. Zero directions is not a node type. */
export function directionMask(directions: string[]): string {
  if (!Array.isArray(directions) || directions.length !== 4 || directions.some(v => v !== '0' && v !== '1')) {
    throw new BadRequestException('Hướng phải gồm 4 giá trị 0/1 theo thứ tự Trên, Phải, Dưới, Trái.');
  }
  return directions.join('');
}

export function readDirections(mask?: string | null) {
  const normalized = (mask || '').replace(/;/g, '');
  const neighbor_mask = /^[01]{4}$/.test(normalized) ? normalized : '0000';
  return { neighbor_mask, directions: neighbor_mask.split('') };
}

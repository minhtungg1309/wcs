import { BadRequestException } from '@nestjs/common';

export function validateTowerLayout(
  towers: { id?: string; nodes: { x: number; y: number }[] }[],
  rows: number,
  columns: number,
  floorCells: ReadonlySet<string> = new Set(),
) {
  const ids = new Set<string>();
  const cells = new Set<string>();
  for (const tower of towers) {
    if (tower.id) {
      if (ids.has(tower.id)) throw new BadRequestException('Module bị lặp trong cấu hình.');
      ids.add(tower.id);
    }
    for (const node of tower.nodes) {
      if (!Number.isSafeInteger(node.x) || !Number.isSafeInteger(node.y) || node.x < 1 || node.y < 1 || node.x > columns || node.y > rows) {
        throw new BadRequestException('Tọa độ nằm ngoài bản đồ.');
      }
      const key = `${node.x},${node.y}`;
      if (floorCells.has(key)) {
        throw new BadRequestException('Ô tháp trùng với vị trí mặt sàn.');
      }
      if (cells.has(key)) {
        throw new BadRequestException('Các vùng trên bản đồ bị trùng vị trí.');
      }
      cells.add(key);
    }
  }
}

export function validateStorageAddresses(nodes: { side_code: string | null; level_number: number | null }[]) {
  const addresses = new Set<string>();
  for (const node of nodes) {
    if (!node.side_code?.trim() || !Number.isSafeInteger(node.level_number) || node.level_number! < 1) {
      throw new BadRequestException('Vị trí lưu trữ cần có bên chứa và mức khay hợp lệ.');
    }
    const key = `${node.side_code.trim().toUpperCase()}:${node.level_number}`;
    if (addresses.has(key)) throw new BadRequestException('Trùng bên chứa và mức khay trong tower.');
    addresses.add(key);
  }
}

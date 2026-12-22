import { describe, it, expect, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { MenuModule } from '../src/modules/system/menus/menu.module.js';
import { MenuService } from '../src/modules/system/menus/menu.service.js';
import { MENU_REPOSITORY } from '../src/modules/system/menus/repositories/menu.repository.interface.js';
import { NotFoundException } from '@nestjs/common';

describe('Menu repository boundary', () => {
  it('calculates sibling order without depending on a database client', async () => {
    const target = { id: 'target', parent_id: 'parent' };
    const repository = {
      findById: vi.fn().mockResolvedValue(target),
      findSiblings: vi
        .fn()
        .mockResolvedValue([target, { id: 'a' }, { id: 'b' }]),
      saveOrder: vi.fn().mockResolvedValue([]),
    };
    const module = await Test.createTestingModule({ imports: [MenuModule] })
      .overrideProvider(MENU_REPOSITORY)
      .useValue(repository)
      .compile();
    try {
      const result = await module.get(MenuService).reorder('target', 2);
      expect(result.status).toBe('success');
      expect(repository.saveOrder).toHaveBeenCalledWith([
        { id: 'a' },
        target,
        { id: 'b' },
      ]);
    } finally {
      await module.close();
    }
  });

  it('rejects ordering a missing menu before writing anything', async () => {
    const repository = {
      findById: vi.fn().mockResolvedValue(null),
      findSiblings: vi.fn(),
      saveOrder: vi.fn(),
    };
    const module = await Test.createTestingModule({ imports: [MenuModule] })
      .overrideProvider(MENU_REPOSITORY)
      .useValue(repository)
      .compile();
    try {
      await expect(
        module.get(MenuService).reorder('missing', 1),
      ).rejects.toThrow(NotFoundException);
      expect(repository.findSiblings).not.toHaveBeenCalled();
      expect(repository.saveOrder).not.toHaveBeenCalled();
    } finally {
      await module.close();
    }
  });
});

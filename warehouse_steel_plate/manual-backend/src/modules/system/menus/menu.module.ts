import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../database/prisma.module.js';
import { MenuController } from './menu.controller.js';
import { MenuService } from './menu.service.js';
import { MENU_REPOSITORY } from './repositories/menu.repository.interface.js';
import { PrismaMenuRepository } from './repositories/prisma-menu.repository.js';

@Module({
  imports: [PrismaModule],
  controllers: [MenuController],
  providers: [
    MenuService,
    { provide: MENU_REPOSITORY, useClass: PrismaMenuRepository },
  ],
  exports: [MenuService],
})
export class MenuModule {}

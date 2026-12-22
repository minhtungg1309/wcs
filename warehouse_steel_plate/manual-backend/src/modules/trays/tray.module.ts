import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module.js';
import { MaterialModule } from '../materials/material.module.js';
import { WarehouseModule } from '../warehouse/warehouse.module.js';
import { TrayTypeController } from './tray-types/tray-type.controller.js';
import { TrayController } from './trays/tray.controller.js';
import { TrayTypeService } from './tray-types/tray-type.service.js';
import { TrayService } from './trays/tray.service.js';
import { TRAY_TYPE_REPOSITORY } from './tray-types/repositories/tray-type.repository.interface.js';
import { PrismaTrayTypeRepository } from './tray-types/repositories/prisma-tray-type.repository.js';
import { TRAY_REPOSITORY } from './trays/repositories/tray.repository.interface.js';
import { PrismaTrayRepository } from './trays/repositories/prisma-tray.repository.js';

@Module({
  imports: [PrismaModule, MaterialModule, WarehouseModule],
  controllers: [TrayTypeController, TrayController],
  providers: [
    TrayTypeService,
    TrayService,
    {
      provide: TRAY_TYPE_REPOSITORY,
      useClass: PrismaTrayTypeRepository,
    },
    {
      provide: TRAY_REPOSITORY,
      useClass: PrismaTrayRepository,
    },
  ],
  exports: [
    TrayTypeService,
    TrayService,
    TRAY_TYPE_REPOSITORY,
    TRAY_REPOSITORY,
  ],
})
export class TrayModule {}

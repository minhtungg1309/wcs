import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module.js';
import { MaterialGradeModule } from '../material-grades/material-grade.module.js';
import { MaterialController } from './controllers/material.controller.js';
import { MaterialService } from './services/material.service.js';
import { MATERIAL_REPOSITORY } from './repositories/material.repository.interface.js';
import { PrismaMaterialRepository } from './repositories/prisma-material.repository.js';

@Module({
  imports: [PrismaModule, MaterialGradeModule],
  controllers: [MaterialController],
  providers: [
    MaterialService,
    {
      provide: MATERIAL_REPOSITORY,
      useClass: PrismaMaterialRepository,
    },
  ],
  exports: [MaterialService, MATERIAL_REPOSITORY],
})
export class MaterialModule {}

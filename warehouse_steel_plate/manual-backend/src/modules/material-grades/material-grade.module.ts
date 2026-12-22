import { Module } from '@nestjs/common';
import { MaterialGradeController } from './controllers/material-grade.controller.js';
import { MaterialGradeService } from './services/material-grade.service.js';
import { MATERIAL_GRADE_REPOSITORY } from './repositories/material-grade.repository.interface.js';
import { PrismaMaterialGradeRepository } from './repositories/prisma-material-grade.repository.js';

@Module({
  controllers: [MaterialGradeController],
  providers: [
    MaterialGradeService,
    {
      provide: MATERIAL_GRADE_REPOSITORY,
      useClass: PrismaMaterialGradeRepository,
    },
  ],
  exports: [MaterialGradeService, MATERIAL_GRADE_REPOSITORY],
})
export class MaterialGradeModule {}

import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module.js';
import { JobController } from './controllers/job.controller.js';
import { TrayMovementController } from './controllers/tray-movement.controller.js';
import { PrismaJobRepository } from './repositories/prisma-job.repository.js';
import { PrismaTrayMovementRepository } from './repositories/prisma-tray-movement.repository.js';
import { JobService } from './services/job.service.js';
import { TrayMovementService } from './services/tray-movement.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [JobController, TrayMovementController],
  providers: [
    JobService,
    PrismaJobRepository,
    TrayMovementService,
    PrismaTrayMovementRepository,
  ],
})
export class JobModule {}

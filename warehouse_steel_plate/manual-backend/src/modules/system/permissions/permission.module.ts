import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../database/prisma.module.js';
import { PermissionController } from './permission.controller.js';
import { PermissionService } from './permission.service.js';
import { PERMISSION_REPOSITORY } from './repositories/permission.repository.interface.js';
import { PrismaPermissionRepository } from './repositories/prisma-permission.repository.js';

@Module({
  imports: [PrismaModule],
  controllers: [PermissionController],
  providers: [
    PermissionService,
    { provide: PERMISSION_REPOSITORY, useClass: PrismaPermissionRepository },
  ],
  exports: [PermissionService],
})
export class PermissionModule {}

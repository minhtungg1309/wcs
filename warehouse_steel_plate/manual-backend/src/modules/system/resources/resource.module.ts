import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../database/prisma.module.js';
import { ResourceController } from './resource.controller.js';
import { ResourceService } from './resource.service.js';
import { RESOURCE_REPOSITORY } from './repositories/resource.repository.interface.js';
import { PrismaResourceRepository } from './repositories/prisma-resource.repository.js';

@Module({
  imports: [PrismaModule],
  controllers: [ResourceController],
  providers: [
    ResourceService,
    { provide: RESOURCE_REPOSITORY, useClass: PrismaResourceRepository },
  ],
  exports: [ResourceService],
})
export class ResourceModule {}

import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../database/prisma.module.js';
import { RoleController } from './role.controller.js';
import { RoleService } from './role.service.js';
import { ROLE_REPOSITORY } from './repositories/role.repository.interface.js';
import { PrismaRoleRepository } from './repositories/prisma-role.repository.js';

@Module({
  imports: [PrismaModule],
  controllers: [RoleController],
  providers: [
    RoleService,
    { provide: ROLE_REPOSITORY, useClass: PrismaRoleRepository },
  ],
  exports: [RoleService],
})
export class RoleModule {}

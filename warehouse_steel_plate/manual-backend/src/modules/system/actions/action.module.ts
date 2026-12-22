import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../database/prisma.module.js';
import { ActionController } from './action.controller.js';
import { ActionService } from './action.service.js';
import { ACTION_REPOSITORY } from './repositories/action.repository.interface.js';
import { PrismaActionRepository } from './repositories/prisma-action.repository.js';

@Module({
  imports: [PrismaModule],
  controllers: [ActionController],
  providers: [
    ActionService,
    { provide: ACTION_REPOSITORY, useClass: PrismaActionRepository },
  ],
  exports: [ActionService],
})
export class ActionModule {}

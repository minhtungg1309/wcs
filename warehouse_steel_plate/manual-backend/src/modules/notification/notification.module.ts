import { NOTIFICATION_REPOSITORY } from './repositories/notification.repository.interface.js';
import { PrismaNotificationRepository } from './repositories/prisma-notification.repository.js';
import { Module } from '@nestjs/common';
import { NotificationService } from './notification.service.js';
import { NotificationController } from './notification.controller.js';
import { PrismaModule } from '../../database/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [NotificationController],
  providers: [
    {
      provide: NOTIFICATION_REPOSITORY,
      useClass: PrismaNotificationRepository,
    },
    NotificationService,
  ],
  exports: [NotificationService],
})
export class NotificationModule {}

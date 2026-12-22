import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationModule } from '../notification/notification.module.js';
import { WorkflowStepSettingModule } from '../workflow-step-settings/workflow-step-setting.module.js';
import { OrdersController } from './orders.controller.js';
import { OrderApprovalService } from './services/order-approval.service.js';
import { OrderService } from './services/order.service.js';

@Module({
  imports: [AuthModule, NotificationModule, WorkflowStepSettingModule],
  controllers: [OrdersController],
  providers: [OrderService, OrderApprovalService],
  exports: [OrderService, OrderApprovalService],
})
export class OrdersModule {}

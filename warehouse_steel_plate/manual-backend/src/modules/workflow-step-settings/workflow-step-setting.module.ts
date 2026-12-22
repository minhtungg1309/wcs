import { Module } from '@nestjs/common';
import { WorkflowStepSettingController } from './workflow-step-setting.controller.js';
import { WorkflowStepSettingService } from './workflow-step-setting.service.js';

@Module({
  controllers: [WorkflowStepSettingController],
  providers: [WorkflowStepSettingService],
  exports: [WorkflowStepSettingService],
})
export class WorkflowStepSettingModule {}

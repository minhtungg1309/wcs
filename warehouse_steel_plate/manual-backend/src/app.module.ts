import { MenuModule } from './modules/system/menus/menu.module.js';
import { ActionModule } from './modules/system/actions/action.module.js';
import { ResourceModule } from './modules/system/resources/resource.module.js';
import { PermissionModule } from './modules/system/permissions/permission.module.js';
import { RoleModule } from './modules/system/roles/role.module.js';
import { AccountModule } from './modules/system/accounts/account.module.js';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter.js';
import { ResponseInterceptor } from './common/interceptors/response.interceptor.js';
import { ConfigModule } from '@nestjs/config';
import appConfig from './config/app.config.js';
import { validateEnvironment } from './config/env.validation.js';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { PrismaModule } from './database/prisma.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { WarehouseModule } from './modules/warehouse/warehouse.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { NotificationModule } from './modules/notification/notification.module.js';
import { MaterialGradeModule } from './modules/material-grades/material-grade.module.js';
import { MaterialModule } from './modules/materials/material.module.js';
import { TrayModule } from './modules/trays/tray.module.js';
import { JobModule } from './modules/jobs/job.module.js';
import { WorkflowStepSettingModule } from './modules/workflow-step-settings/workflow-step-setting.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { WcsIntegrationModule } from './modules/wcs-integration/wcs-integration.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      load: [appConfig],
      validate: validateEnvironment,
    }),
    EventEmitterModule.forRoot(),
    PrismaModule,
    AuthModule,
    MenuModule,
    ActionModule,
    ResourceModule,
    PermissionModule,
    RoleModule,
    AccountModule,
    WarehouseModule,
    MediaModule,
    RealtimeModule,
    NotificationModule,
    MaterialGradeModule,
    MaterialModule,
    TrayModule,
    JobModule,
    WorkflowStepSettingModule,
    OrdersModule,
    WcsIntegrationModule,
  ],
  controllers: [],
  providers: [
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
  ],
})
export class AppModule {}

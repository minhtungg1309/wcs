import { Module } from '@nestjs/common';
import { PrismaModule } from '../../database/prisma.module.js';
import { WcsClient } from './wcs.client.js';
import { MapSyncRepository } from './map-sync.repository.js';
import { MapSyncService } from './map-sync.service.js';
import { MapSyncController } from './map-sync.controller.js';

@Module({
  imports: [PrismaModule],
  controllers: [MapSyncController],
  providers: [WcsClient, MapSyncRepository, MapSyncService],
  exports: [WcsClient, MapSyncService],
})
export class WcsIntegrationModule {}

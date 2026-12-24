import { Body, Controller, Get, Headers, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Permissions } from '../auth/decorators/permissions.decorator.js';
import { Public } from '../auth/decorators/public.decorator.js';
import {
  MapSyncService,
  type LinkWarehouseWcsDto,
  type MapPublishedWebhookDto,
  type SyncWarehouseWcsDto,
} from './map-sync.service.js';

@ApiTags('WCS Integration')
@ApiBearerAuth('access-token')
@Controller('wcs-integration')
export class MapSyncController {
  constructor(@Inject(MapSyncService) private readonly mapSync: MapSyncService) {}

  @Get('sites')
  @Permissions('WAREHOUSE:READ')
  @ApiOperation({ summary: 'Lấy danh sách Site đang có trên Go WCS' })
  listSites() {
    return this.mapSync.listWcsSites();
  }

  @Post('warehouses/:id/link')
  @Permissions('WAREHOUSE:UPDATE')
  @ApiOperation({ summary: 'Liên kết kho WMS với Site trên Go WCS (chọn sẵn hoặc tạo mới)' })
  @ApiParam({ name: 'id', description: 'ID kho WMS' })
  linkWarehouse(@Param('id') id: string, @Body() dto: LinkWarehouseWcsDto) {
    return this.mapSync.linkWarehouseToWcs(id, dto || {});
  }

  @Get('warehouses/:id/status')
  @Permissions('WAREHOUSE:READ')
  @ApiOperation({ summary: 'Xem trạng thái đồng bộ bản đồ WCS của kho' })
  @ApiParam({ name: 'id', description: 'ID kho WMS' })
  getStatus(@Param('id') id: string) {
    return this.mapSync.getSyncStatus(id);
  }

  @Get('warehouses/:id/runtime')
  @Permissions('WAREHOUSE:READ')
  @ApiOperation({ summary: 'Lấy trạng thái thiết bị realtime từ Go WCS cho màn hình giám sát' })
  @ApiParam({ name: 'id', description: 'ID kho WMS' })
  getRuntime(@Param('id') id: string) {
    return this.mapSync.getWcsRuntime(id);
  }

  @Get('warehouses/:id/location-catalog')
  @Permissions('WAREHOUSE:READ')
  @ApiOperation({ summary: 'Xuất danh mục Location nghiệp vụ của WMS cho chiều đồng bộ WMS -> WCS' })
  @ApiParam({ name: 'id', description: 'ID kho WMS' })
  exportLocationCatalog(@Param('id') id: string) {
    return this.mapSync.exportLocationCatalogForWcs(id);
  }

  @Get('warehouses/:id/preview')
  @Permissions('WAREHOUSE:READ')
  @ApiOperation({ summary: 'Xem trước thay đổi & xung đột tồn kho trước khi đồng bộ từ WCS' })
  @ApiParam({ name: 'id', description: 'ID kho WMS' })
  @ApiQuery({ name: 'wcs_site_id', required: false })
  @ApiQuery({ name: 'version_id', required: false })
  preview(
    @Param('id') id: string,
    @Query('wcs_site_id') wcsSiteId?: string,
    @Query('version_id') versionId?: string,
  ) {
    return this.mapSync.previewSync(id, wcsSiteId, versionId);
  }

  @Post('warehouses/:id/sync')
  @Permissions('WAREHOUSE:UPDATE')
  @ApiOperation({ summary: 'Đồng bộ cấu trúc bản đồ (Tower & Location) từ Go WCS về WMS' })
  @ApiParam({ name: 'id', description: 'ID kho WMS' })
  sync(@Param('id') id: string, @Body() dto: SyncWarehouseWcsDto) {
    return this.mapSync.syncMap(id, dto);
  }

  @Public()
  @Post('webhook/map-published')
  @ApiOperation({ summary: 'Webhook nội bộ nhận sự kiện map.published từ Go WCS' })
  webhookMapPublished(
    @Body() payload: MapPublishedWebhookDto,
    @Headers('x-wcs-signature') signature?: string,
    @Headers('x-wcs-webhook-secret') secretHeader?: string,
    @Req() req?: { rawBody?: Buffer | string },
  ) {
    this.mapSync.verifyWebhookAuth(payload || {}, signature, secretHeader, req?.rawBody);
    return this.mapSync.handleMapPublishedWebhook(payload || {});
  }
}

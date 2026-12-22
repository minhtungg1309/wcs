import { Body, Controller, Delete, Inject, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { ConfirmTrayMovementDto, StageInboundDto, StartOutboundDto } from '../dto/tray-movement.dto.js';
import { TrayMovementService } from '../services/tray-movement.service.js';

@ApiTags('Jobs')
@ApiBearerAuth('access-token')
@Controller('warehouse/:warehouse_id/trays/:tray_id/movements')
export class TrayMovementController {
  constructor(
    @Inject(TrayMovementService) private readonly service: TrayMovementService,
  ) {}

  @Put('inbound-handoff/:tower_id')
  @Permissions('TRAY:UPDATE')
  @ApiOperation({ summary: 'Ghi nhận đặt khay chờ tại cổng nhập của tháp' })
  async stageInbound(
    @Param('warehouse_id', ParseUUIDPipe) warehouseId: string,
    @Param('tray_id', ParseUUIDPipe) trayId: string,
    @Param('tower_id', ParseUUIDPipe) towerId: string,
    @Body() dto: StageInboundDto,
    @CurrentUser('username') username?: string,
  ) {
    return this.service.setInboundHandoff(warehouseId, trayId, towerId, username, dto?.handoff_location_id);
  }

  @Delete('inbound-handoff')
  @Permissions('TRAY:UPDATE')
  @ApiOperation({ summary: 'Ghi nhận gỡ khay đang chờ khỏi cổng nhập' })
  async unstageInbound(
    @Param('warehouse_id', ParseUUIDPipe) warehouseId: string,
    @Param('tray_id', ParseUUIDPipe) trayId: string,
    @CurrentUser('username') username?: string,
  ) {
    return this.service.setInboundHandoff(warehouseId, trayId, null, username);
  }

  @Post('start-outbound')
  @Permissions('TRAY:UPDATE')
  @ApiOperation({ summary: 'Bắt đầu xuất khay và giữ cổng chung cho job' })
  async startOutbound(
    @Param('warehouse_id', ParseUUIDPipe) warehouseId: string,
    @Param('tray_id', ParseUUIDPipe) trayId: string,
    @Body() dto: StartOutboundDto,
    @CurrentUser('username') username?: string,
  ) {
    return this.service.startOutbound(warehouseId, trayId, dto, username);
  }

  @Post()
  @Permissions('TRAY:UPDATE')
  @ApiOperation({
    summary:
      'Xác nhận nhập hoặc xuất nguyên khay (hỗ trợ tự động chọn vị trí, đẩy dồn, kéo dồn và đảo khay chắn)',
  })
  @ApiParam({ name: 'warehouse_id', description: 'ID kho hàng', format: 'uuid' })
  @ApiParam({ name: 'tray_id', description: 'ID khay cần di chuyển', format: 'uuid' })
  async confirm(
    @Param('warehouse_id', ParseUUIDPipe) warehouseId: string,
    @Param('tray_id', ParseUUIDPipe) trayId: string,
    @Body() dto: ConfirmTrayMovementDto,
    @CurrentUser('username') username?: string,
  ) {
    return this.service.confirm(warehouseId, trayId, dto, username);
  }
}

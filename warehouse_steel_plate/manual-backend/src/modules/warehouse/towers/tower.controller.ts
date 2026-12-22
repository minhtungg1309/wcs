import { Controller, Get, Post, Put, Body, Param } from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
} from '@nestjs/swagger';
import { WarehouseService } from '../warehouse.service.js';
import { BulkTowerDto } from '../dto/warehouse-config.dto.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';

@ApiTags('Warehouse Towers')
@ApiBearerAuth('access-token')
@Controller('warehouse/:id/tower')
export class TowerController {
  constructor(private warehouseService: WarehouseService) {}

  @ApiOperation({ summary: 'Lấy danh sách module (towers) của kho' })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  @Get()
  @Permissions('WAREHOUSE:READ')
  async getTowers(@Param('id') id: string) {
    return this.warehouseService.findTowers(id);
  }

  @ApiOperation({ summary: 'Lưu hàng loạt module kho (POST bulk)' })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  @Post('bulk')
  @Permissions('WAREHOUSE:UPDATE')
  async bulkCreateTowers(@Param('id') id: string, @Body() dto: BulkTowerDto) {
    return this.warehouseService.bulkUpsertTowers(id, dto);
  }

  @ApiOperation({ summary: 'Cập nhật hàng loạt module kho (PUT bulk)' })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  @Put('bulk')
  @Permissions('WAREHOUSE:UPDATE')
  async bulkUpdateTowers(@Param('id') id: string, @Body() dto: BulkTowerDto) {
    return this.warehouseService.bulkUpsertTowers(id, dto);
  }
}

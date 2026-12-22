import { Controller, Get, Patch, Body, Param, Query } from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { WarehouseService } from '../warehouse.service.js';
import { UpdateLocationDto } from './map.dto.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';

@ApiTags('Warehouse Locations')
@ApiBearerAuth('access-token')
@Controller('warehouse')
export class LocationController {
  constructor(private warehouseService: WarehouseService) {}

  @ApiOperation({
    summary: 'Lấy danh sách vị trí lưu trữ (Locations) trong kho',
  })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description: 'Trang',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: 'Số lượng',
  })
  @Get(':id/locations')
  @Permissions('WAREHOUSE:READ')
  async getLocations(
    @Param('id') id: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.warehouseService.findLocations(id, { page, limit });
  }

  @ApiOperation({
    summary: 'Cập nhật thông tin / trạng thái vị trí (Location)',
  })
  @ApiParam({ name: 'id', description: 'ID vị trí lưu trữ' })
  @Patch('locations/:id')
  @Permissions('WAREHOUSE:UPDATE')
  async updateLocation(
    @Param('id') id: string,
    @Body() dto: UpdateLocationDto,
  ) {
    return this.warehouseService.updateLocation(id, dto);
  }
}

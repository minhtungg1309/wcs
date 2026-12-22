import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
} from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
} from '@nestjs/swagger';

import { WarehouseService } from '../warehouse.service.js';
import { CreateWarehouseDto, UpdateWarehouseDto } from './warehouse.dto.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';

@ApiTags('Warehouses')
@ApiBearerAuth('access-token')
@Controller('warehouse')
export class WarehouseController {
  constructor(private warehouseService: WarehouseService) {}

  @ApiOperation({ summary: 'Lấy danh sách tất cả các kho' })
  @Get()
  @Permissions('WAREHOUSE:READ')
  async getAllWarehouses() {
    const list = await this.warehouseService.findAllWarehouses();
    return {
      status: 'success',
      elements: list,
      total: list.length,
    };
  }

  @ApiOperation({ summary: 'Lấy danh sách kho đang hoạt động' })
  @Get('all-active')
  @Permissions('WAREHOUSE:READ')
  async getAllActiveWarehouses() {
    const list = await this.warehouseService.findAllWarehouses();
    return {
      status: 'success',
      elements: list,
      data: list,
      total: list.length,
    };
  }

  @ApiOperation({ summary: 'Lấy thông tin chi tiết kho theo ID' })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  @Get(':id')
  @Permissions('WAREHOUSE:READ')
  async getWarehouseById(@Param('id') id: string) {
    return this.warehouseService.findWarehouseById(id);
  }

  @ApiOperation({ summary: 'Tạo mới kho' })
  @Post()
  @Permissions('WAREHOUSE:CREATE')
  async createWarehouse(@Body() dto: CreateWarehouseDto) {
    return this.warehouseService.createWarehouse(dto);
  }

  @ApiOperation({ summary: 'Cập nhật thông tin kho' })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  @Put(':id')
  @Permissions('WAREHOUSE:UPDATE')
  async updateWarehouse(
    @Param('id') id: string,
    @Body() dto: UpdateWarehouseDto,
  ) {
    return this.warehouseService.updateWarehouse(id, dto);
  }

  @ApiOperation({ summary: 'Xóa kho (soft delete)' })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  @Delete(':id')
  @Permissions('WAREHOUSE:DELETE')
  async deleteWarehouse(@Param('id') id: string) {
    return this.warehouseService.deleteWarehouse(id);
  }

  @ApiOperation({ summary: 'Lấy toàn bộ dữ liệu map 2D/3D kho' })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  @Get(':id/map')
  @Permissions('WAREHOUSE:READ')
  async getWarehouseMap(@Param('id') id: string) {
    return this.warehouseService.getWarehouseMap(id);
  }
}

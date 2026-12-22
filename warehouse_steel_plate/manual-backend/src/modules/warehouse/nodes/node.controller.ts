import { Controller, Get, Put, Body, Param, Query } from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { WarehouseService } from '../warehouse.service.js';
import {
  BulkUpdateNodeQrDto,
  UpdateSingleNodeDto,
} from '../dto/warehouse-config.dto.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';

@ApiTags('Warehouse Nodes')
@ApiBearerAuth('access-token')
@Controller('warehouse/:id/nodes')
export class NodeController {
  constructor(private warehouseService: WarehouseService) {}

  @ApiOperation({ summary: 'Lấy danh sách toàn bộ node/ô của kho' })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description: 'Trang',
  })
  @ApiQuery({
    name: 'pagesize',
    required: false,
    type: Number,
    description: 'Số lượng node mỗi trang',
  })
  @Get()
  @Permissions('WAREHOUSE:READ')
  async getNodes(
    @Param('id') id: string,
    @Query('page') page?: number,
    @Query('pagesize') pagesize?: number,
  ) {
    return this.warehouseService.findNodes(id, { page, pagesize });
  }

  @ApiOperation({
    summary: 'Cập nhật hàng loạt mã QR và hướng di chuyển cho nodes',
  })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  @Put('bulk-qrcode-direction')
  @Permissions('WAREHOUSE:UPDATE')
  async bulkUpdateNodesQr(
    @Param('id') id: string,
    @Body() dto: BulkUpdateNodeQrDto,
  ) {
    return this.warehouseService.bulkUpdateNodesQrDirections(id, dto);
  }

  @ApiOperation({ summary: 'Cập nhật 1 node vị trí cụ thể' })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  @ApiParam({ name: 'node_id', description: 'ID node vị trí' })
  @Put(':node_id')
  @Permissions('WAREHOUSE:UPDATE')
  async updateSingleNode(
    @Param('id') id: string,
    @Param('node_id') node_id: string,
    @Body() dto: UpdateSingleNodeDto,
  ) {
    return this.warehouseService.updateSingleNode(id, node_id, dto);
  }
}

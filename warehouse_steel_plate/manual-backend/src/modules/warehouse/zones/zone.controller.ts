import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { WarehouseService } from '../warehouse.service.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';

@ApiTags('Warehouses')
@ApiBearerAuth('access-token')
@Controller('warehouse/:id/zone')
export class ZoneController {
  constructor(private readonly warehouse: WarehouseService) {}

  @Get()
  @Permissions('WAREHOUSE:READ')
  @ApiOperation({ summary: 'Lấy danh sách các khu vực (Zones) theo kho' })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  find(@Param('id') id: string) {
    return this.warehouse.findZones(id);
  }
}

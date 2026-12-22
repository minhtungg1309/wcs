import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { LogicalMapService } from './logical-map.service.js';

@ApiTags('Warehouses')
@ApiBearerAuth('access-token')
@Controller('warehouse')
export class LogicalMapController {
  constructor(
    @Inject(LogicalMapService) private readonly logicalMap: LogicalMapService,
  ) {}

  @Get(':id/logical-map')
  @Permissions('WAREHOUSE:READ')
  @ApiOperation({
    summary:
      'Lấy bản đồ nghiệp vụ (Logical Map) của kho dựng từ Tower & Location (không phụ thuộc bảng Node)',
  })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  getLogicalMap(@Param('id') id: string) {
    return this.logicalMap.getLogicalMap(id);
  }
}

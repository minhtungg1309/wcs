import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { WarehouseService } from '../warehouse.service.js';
import {
  CreateZoneTypeDto,
  UpdateZoneTypeDto,
} from './zone-type.dto.js';

@ApiTags('Zone Types')
@ApiBearerAuth('access-token')
@Controller('zone-type')
export class ZoneTypeController {
  constructor(private warehouseService: WarehouseService) {}

  @ApiOperation({ summary: 'Lấy danh sách các loại khu vực (Zone Types)' })
  @ApiQuery({ name: 'search', required: false, description: 'Tìm theo tên hoặc mã' })
  @Get()
  @Permissions('ZONE_TYPE:READ')
  async getZoneTypes(@Query('search') search?: string) {
    return this.warehouseService.findZoneTypes({ search });
  }

  @ApiOperation({ summary: 'Lấy chi tiết 1 loại khu vực theo ID' })
  @ApiParam({ name: 'id', description: 'ID loại khu vực' })
  @Get(':id')
  @Permissions('ZONE_TYPE:READ')
  async getZoneTypeById(@Param('id') id: string) {
    return this.warehouseService.findZoneTypeById(id);
  }

  @ApiOperation({ summary: 'Tạo mới loại khu vực (Zone Type)' })
  @Post()
  @Permissions('ZONE_TYPE:CREATE')
  async createZoneType(@Body() dto: CreateZoneTypeDto, @Req() req: any) {
    const actorId = req.user?.sub || req.user?.id;
    return this.warehouseService.createZoneType(dto, actorId);
  }

  @ApiOperation({ summary: 'Cập nhật loại khu vực (Zone Type)' })
  @ApiParam({ name: 'id', description: 'ID loại khu vực' })
  @Put(':id')
  @Permissions('ZONE_TYPE:UPDATE')
  async updateZoneType(
    @Param('id') id: string,
    @Body() dto: UpdateZoneTypeDto,
    @Req() req: any,
  ) {
    const actorId = req.user?.sub || req.user?.id;
    return this.warehouseService.updateZoneType(id, dto, actorId);
  }

  @ApiOperation({ summary: 'Xóa loại khu vực (Zone Type)' })
  @ApiParam({ name: 'id', description: 'ID loại khu vực' })
  @Delete(':id')
  @Permissions('ZONE_TYPE:DELETE')
  async deleteZoneType(@Param('id') id: string, @Req() req: any) {
    const actorId = req.user?.sub || req.user?.id;
    return this.warehouseService.deleteZoneType(id, actorId);
  }
}

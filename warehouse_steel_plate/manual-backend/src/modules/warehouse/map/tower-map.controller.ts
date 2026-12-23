import { BadRequestException, Body, Controller, Get, Inject, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../../../database/prisma.service.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import {
  SaveTowerGridDto,
  SaveTowerMapDto,
  SaveTowerZonesDto,
  TowerNodeConfigDto,
  TowerPositionDto,
} from './tower-map.dto.js';
import { TowerMapRepository } from './tower-map.repository.js';

@ApiTags('Warehouses')
@ApiBearerAuth('access-token')
@Controller('warehouse/:id/tower-map')
export class TowerMapController {
  constructor(
    @Inject(TowerMapRepository) private readonly map: TowerMapRepository,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  private async assertEditableInWms(warehouseId: string) {
    const wh = await this.prisma.warehouse.findUnique({
      where: { id: warehouseId },
      select: { map_source: true, code: true },
    });
    if (wh?.map_source === 'WCS') {
      throw new BadRequestException(
        `Kho "${wh.code}" đang sử dụng bản đồ từ Go WCS. Vui lòng chỉnh sửa bản đồ trên WCS Map Editor và bấm Đồng bộ bản đồ.`,
      );
    }
  }

  @Get()
  @Permissions('WAREHOUSE:READ')
  @ApiOperation({
    summary: 'Lấy cấu trúc bản đồ 2D hợp nhất của kho (lưới, tháp, node mặt sàn, khu vực)',
  })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  read(@Param('id') id: string) {
    return this.map.read(id);
  }

  @Put('grid')
  @Permissions('WAREHOUSE:UPDATE')
  @ApiOperation({
    summary: 'Cập nhật kích thước lưới bản đồ 2D (rows, columns, cell_size) và số lượng module',
  })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  async grid(@Param('id') id: string, @Body() dto: SaveTowerGridDto) {
    await this.assertEditableInWms(id);
    return this.map.saveGrid(id, dto);
  }

  @Put('layout')
  @Permissions('WAREHOUSE:UPDATE')
  @ApiOperation({ summary: 'Lưu bố cục các module / tháp và lưới tọa độ nodes trên bản đồ 2D' })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  async layout(@Param('id') id: string, @Body() dto: SaveTowerMapDto) {
    await this.assertEditableInWms(id);
    return this.map.saveLayout(id, dto);
  }

  @Put('zones')
  @Permissions('WAREHOUSE:UPDATE')
  @ApiOperation({
    summary: 'Lưu cấu hình khu vực (Zones - cả TOWER và FLOOR) và gán nodes vào khu vực',
  })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  async zones(@Param('id') id: string, @Body() dto: SaveTowerZonesDto) {
    await this.assertEditableInWms(id);
    return this.map.saveZones(id, dto);
  }

  @Put('nodes/:nodeId')
  @Permissions('WAREHOUSE:UPDATE')
  @ApiOperation({ summary: 'Cấu hình chi tiết một ô vị trí (Node): tên, QR, hướng di chuyển, tầng' })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  @ApiParam({ name: 'nodeId', description: 'ID node cần cấu hình' })
  async node(
    @Param('id') id: string,
    @Param('nodeId') nodeId: string,
    @Body() dto: TowerNodeConfigDto,
  ) {
    await this.assertEditableInWms(id);
    return this.map.configureNode(id, nodeId, dto);
  }

  @Put('positions/:locationId')
  @Permissions('WAREHOUSE:UPDATE')
  @ApiOperation({ summary: 'Cập nhật thông tin vị trí lưu trữ (Location): tên, QR, phía, tầng' })
  @ApiParam({ name: 'id', description: 'ID kho hàng' })
  @ApiParam({ name: 'locationId', description: 'ID vị trí lưu trữ (Location)' })
  async position(
    @Param('id') id: string,
    @Param('locationId') locationId: string,
    @Body() dto: TowerPositionDto,
  ) {
    const wh = await this.prisma.warehouse.findUnique({
      where: { id },
      select: { map_source: true, code: true },
    });
    if (wh?.map_source === 'WCS' && (dto.side_code !== undefined || dto.level_number !== undefined)) {
      throw new BadRequestException(
        `Kho "${wh.code}" đồng bộ cấu trúc từ Go WCS: chỉ được sửa tên hoặc mã QR tại WMS, không sửa bên kệ/tầng.`,
      );
    }
    return this.map.updatePosition(id, locationId, dto);
  }
}

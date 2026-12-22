import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
} from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
} from '@nestjs/swagger';
import { MaterialService } from '../services/material.service.js';
import {
  CreateMaterialDto,
  UpdateMaterialDto,
  QueryMaterialDto,
  CreateMaterialSpecificationDto,
  UpdateMaterialSpecificationDto,
} from '../dto/material.dto.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';

@ApiTags('Materials & Specs (Vật tư & Quy cách độ dày)')
@ApiBearerAuth('access-token')
@Controller('materials')
export class MaterialController {
  constructor(private readonly service: MaterialService) {}

  @Get()
  @Permissions('MATERIAL:READ')
  @ApiOperation({
    summary: 'Lấy danh sách vật tư thép tấm kèm quy cách độ dày',
  })
  async findAll(@Query() query: QueryMaterialDto) {
    return this.service.findAll(query);
  }

  @Get(':id')
  @Permissions('MATERIAL:READ')
  @ApiOperation({ summary: 'Lấy chi tiết vật tư theo ID' })
  @ApiParam({ name: 'id', description: 'ID vật tư' })
  async findById(@Param('id') id: string) {
    return this.service.findById(id);
  }

  @Post()
  @Permissions('MATERIAL:CREATE')
  @ApiOperation({
    summary: 'Khai báo vật tư thép tấm mới kèm danh sách độ dày ban đầu',
  })
  async create(
    @Body() dto: CreateMaterialDto,
    @CurrentUser('username') username?: string,
  ) {
    return this.service.create(dto, username);
  }

  @Put(':id')
  @Permissions('MATERIAL:UPDATE')
  @ApiOperation({ summary: 'Cập nhật thông tin vật tư' })
  @ApiParam({ name: 'id', description: 'ID vật tư' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateMaterialDto,
    @CurrentUser('username') username?: string,
  ) {
    return this.service.update(id, dto, username);
  }

  @Delete(':id')
  @Permissions('MATERIAL:DELETE')
  @ApiOperation({ summary: 'Xóa mềm vật tư' })
  @ApiParam({ name: 'id', description: 'ID vật tư' })
  async delete(
    @Param('id') id: string,
    @CurrentUser('username') username?: string,
  ) {
    return this.service.delete(id, username);
  }

  // ==========================================
  // Sub-routes: Material Specifications (Độ dày)
  // ==========================================

  @Post(':id/specifications')
  @Permissions('MATERIAL:CREATE')
  @ApiOperation({ summary: 'Thêm quy cách độ dày cho vật tư (BƯỚC 3)' })
  @ApiParam({ name: 'id', description: 'ID vật tư' })
  async addSpecification(
    @Param('id') id: string,
    @Body() dto: CreateMaterialSpecificationDto,
    @CurrentUser('username') username?: string,
  ) {
    return this.service.addSpecification(id, dto, username);
  }

  @Put(':id/specifications/:specId')
  @Permissions('MATERIAL:UPDATE')
  @ApiOperation({ summary: 'Cập nhật quy cách độ dày' })
  @ApiParam({ name: 'id', description: 'ID vật tư' })
  @ApiParam({ name: 'specId', description: 'ID quy cách độ dày' })
  async updateSpecification(
    @Param('id') id: string,
    @Param('specId') specId: string,
    @Body() dto: UpdateMaterialSpecificationDto,
    @CurrentUser('username') username?: string,
  ) {
    return this.service.updateSpecification(id, specId, dto, username);
  }

  @Delete(':id/specifications/:specId')
  @Permissions('MATERIAL:DELETE')
  @ApiOperation({ summary: 'Xóa hoặc vô hiệu hóa quy cách độ dày' })
  @ApiParam({ name: 'id', description: 'ID vật tư' })
  @ApiParam({ name: 'specId', description: 'ID quy cách độ dày' })
  async deleteSpecification(
    @Param('id') id: string,
    @Param('specId') specId: string,
  ) {
    return this.service.deleteSpecification(id, specId);
  }
}

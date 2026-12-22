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
import { MaterialGradeService } from '../services/material-grade.service.js';
import {
  CreateMaterialGradeDto,
  UpdateMaterialGradeDto,
  QueryMaterialGradeDto,
} from '../dto/material-grade.dto.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';

@ApiTags('Materials (Vật liệu)')
@ApiBearerAuth('access-token')
@Controller('material-grades')
export class MaterialGradeController {
  constructor(private readonly service: MaterialGradeService) {}

  @Get()
  @Permissions('MATERIAL_GRADE:READ')
  @ApiOperation({ summary: 'Lấy danh sách vật liệu' })
  async findAll(@Query() query: QueryMaterialGradeDto) {
    return this.service.findAll(query);
  }

  @Get(':id')
  @Permissions('MATERIAL_GRADE:READ')
  @ApiOperation({ summary: 'Lấy chi tiết vật liệu theo ID' })
  @ApiParam({ name: 'id', description: 'ID vật liệu' })
  async findById(@Param('id') id: string) {
    return this.service.findById(id);
  }

  @Post()
  @Permissions('MATERIAL_GRADE:CREATE')
  @ApiOperation({ summary: 'Thêm mới vật liệu' })
  async create(
    @Body() dto: CreateMaterialGradeDto,
    @CurrentUser('username') username?: string,
  ) {
    return this.service.create(dto, username);
  }

  @Put(':id')
  @Permissions('MATERIAL_GRADE:UPDATE')
  @ApiOperation({ summary: 'Cập nhật vật liệu' })
  @ApiParam({ name: 'id', description: 'ID vật liệu' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateMaterialGradeDto,
    @CurrentUser('username') username?: string,
  ) {
    return this.service.update(id, dto, username);
  }

  @Delete(':id')
  @Permissions('MATERIAL_GRADE:DELETE')
  @ApiOperation({ summary: 'Xóa vật liệu' })
  @ApiParam({ name: 'id', description: 'ID vật liệu' })
  async delete(@Param('id') id: string) {
    return this.service.delete(id);
  }
}

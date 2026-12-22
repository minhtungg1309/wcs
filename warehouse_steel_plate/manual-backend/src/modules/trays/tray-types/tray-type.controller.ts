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
import { TrayTypeService } from './tray-type.service.js';
import {
  CreateTrayTypeDto,
  UpdateTrayTypeDto,
  QueryTrayTypeDto,
} from './tray-type.dto.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';

@ApiTags('Tray Types (Loại khay)')
@ApiBearerAuth('access-token')
@Controller('tray-types')
export class TrayTypeController {
  constructor(private readonly service: TrayTypeService) {}

  @Get()
  @Permissions('TRAY_TYPE:READ')
  @ApiOperation({ summary: 'Lấy danh sách các loại khay' })
  async findAll(@Query() query: QueryTrayTypeDto) {
    return this.service.findAll(query);
  }

  @Get(':id')
  @Permissions('TRAY_TYPE:READ')
  @ApiOperation({ summary: 'Lấy chi tiết loại khay theo ID' })
  @ApiParam({ name: 'id', description: 'ID loại khay' })
  async findById(@Param('id') id: string) {
    return this.service.findById(id);
  }

  @Post()
  @Permissions('TRAY_TYPE:CREATE')
  @ApiOperation({ summary: 'Tạo loại khay mới (kích thước, tải trọng)' })
  async create(@Body() dto: CreateTrayTypeDto) {
    return this.service.create(dto);
  }

  @Put(':id')
  @Permissions('TRAY_TYPE:UPDATE')
  @ApiOperation({ summary: 'Cập nhật loại khay' })
  @ApiParam({ name: 'id', description: 'ID loại khay' })
  async update(@Param('id') id: string, @Body() dto: UpdateTrayTypeDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @Permissions('TRAY_TYPE:DELETE')
  @ApiOperation({ summary: 'Xóa loại khay' })
  @ApiParam({ name: 'id', description: 'ID loại khay' })
  async delete(@Param('id') id: string) {
    return this.service.delete(id);
  }
}

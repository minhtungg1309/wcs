import {
  Controller,
  Get,
  Post,
  Body,
  Put,
  Param,
  Delete,
  Query,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiParam,
  ApiBearerAuth,
  ApiBody,
} from '@nestjs/swagger';
import { ResourceService } from './resource.service.js';
import { RequireLogin } from '../../auth/decorators/require-login.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { CreateResourceDto, UpdateResourceDto } from './dto/resource.dto.js';

@ApiTags('Resources')
@ApiBearerAuth('access-token')
@Controller('resources')
export class ResourceController {
  constructor(private readonly resourceService: ResourceService) {}

  @Post()
  @RequireLogin()
  @Permissions('RESOURCE:CREATE')
  @ApiOperation({ summary: 'Tạo tài nguyên mới' })
  @ApiBody({ type: CreateResourceDto })
  create(@Body() body: CreateResourceDto) {
    return this.resourceService.create(body);
  }

  @Get()
  @Permissions('RESOURCE:READ')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy danh sách tất cả tài nguyên' })
  findAll(@Query() query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 100;
    return this.resourceService.findAll(page, limit);
  }

  @Get(':id')
  @Permissions('RESOURCE:READ')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy thông tin tài nguyên' })
  @ApiParam({ name: 'id', description: 'UUID của tài nguyên' })
  findOne(@Param('id') id: string) {
    return this.resourceService.findOne(id);
  }

  @Put(':id')
  @RequireLogin()
  @Permissions('RESOURCE:UPDATE')
  @ApiOperation({ summary: 'Cập nhật tài nguyên' })
  @ApiParam({ name: 'id', description: 'UUID của tài nguyên' })
  @ApiBody({ type: UpdateResourceDto })
  update(@Param('id') id: string, @Body() body: UpdateResourceDto) {
    return this.resourceService.update(id, body);
  }

  @Delete(':id')
  @RequireLogin()
  @Permissions('RESOURCE:DELETE')
  @ApiOperation({ summary: 'Xóa tài nguyên' })
  @ApiParam({ name: 'id', description: 'UUID của tài nguyên' })
  delete(@Param('id') id: string) {
    return this.resourceService.delete(id);
  }
}

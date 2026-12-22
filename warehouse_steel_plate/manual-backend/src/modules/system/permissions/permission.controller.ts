import { Roles } from '../../auth/decorators/roles.decorator.js';
import { ADMIN_ROLE } from '../../auth/constants/roles.js';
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
import { PermissionService } from './permission.service.js';
import { RequireLogin } from '../../auth/decorators/require-login.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import {
  CreatePermissionDto,
  UpdatePermissionDto,
} from './dto/permission.dto.js';

@ApiTags('Permissions')
@ApiBearerAuth('access-token')
@Controller('permissions')
export class PermissionController {
  constructor(private readonly permissionService: PermissionService) {}

  @Post()
  @RequireLogin()
  @Permissions('PERMISSION:CREATE')
  @Roles(ADMIN_ROLE)
  @ApiOperation({ summary: 'Tạo quyền mới' })
  @ApiBody({ type: CreatePermissionDto })
  create(@Body() body: CreatePermissionDto) {
    return this.permissionService.create(body);
  }

  @Get()
  @Permissions('PERMISSION:READ')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy danh sách tất cả quyền' })
  findAll(@Query() query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 100;
    return this.permissionService.findAll(page, limit, query.search);
  }

  @Get(':id')
  @Permissions('PERMISSION:READ')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy chi tiết quyền' })
  @ApiParam({ name: 'id', description: 'UUID của quyền' })
  findOne(@Param('id') id: string) {
    return this.permissionService.findOne(id);
  }

  @Put(':id')
  @RequireLogin()
  @Permissions('PERMISSION:UPDATE')
  @Roles(ADMIN_ROLE)
  @ApiOperation({ summary: 'Cập nhật quyền' })
  @ApiParam({ name: 'id', description: 'UUID của quyền' })
  @ApiBody({ type: UpdatePermissionDto })
  update(@Param('id') id: string, @Body() body: UpdatePermissionDto) {
    return this.permissionService.update(id, body);
  }

  @Delete(':id')
  @RequireLogin()
  @Permissions('PERMISSION:DELETE')
  @Roles(ADMIN_ROLE)
  @ApiOperation({ summary: 'Xóa quyền' })
  @ApiParam({ name: 'id', description: 'UUID của quyền' })
  delete(@Param('id') id: string) {
    return this.permissionService.delete(id);
  }
}

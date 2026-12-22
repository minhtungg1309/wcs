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
  ApiResponse,
  ApiBearerAuth,
  ApiBody,
} from '@nestjs/swagger';

import { RoleService } from './role.service.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { ADMIN_ROLE } from '../../auth/constants/roles.js';
import { RequireLogin } from '../../auth/decorators/require-login.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

import {
  CreateRoleDto,
  UpdateRoleDto,
  SyncRolePermissionsDto,
} from './dto/role.dto.js';

@ApiTags('Roles')
@ApiBearerAuth('access-token')
@Controller('roles')
export class RoleController {
  constructor(private readonly roleService: RoleService) {}

  @Post()
  @RequireLogin()
  @Permissions('ROLE:CREATE')
  @Roles(ADMIN_ROLE)
  @ApiOperation({ summary: 'Tạo vai trò mới' })
  @ApiResponse({ status: 201, description: 'Tạo role thành công' })
  @ApiBody({ type: CreateRoleDto })
  create(@Body() body: CreateRoleDto) {
    return this.roleService.create(body);
  }

  @Get()
  @Permissions('ROLE:READ')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy danh sách tất cả vai trò' })
  findAll(@Query() query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    return this.roleService.findAll(page, limit);
  }

  @Get(':role_id')
  @Permissions('ROLE:READ')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy thông tin chi tiết một vai trò' })
  @ApiParam({ name: 'role_id', description: 'UUID của vai trò' })
  findOne(@Param('role_id') role_id: string) {
    return this.roleService.findOne(role_id);
  }

  @Put(':role_id')
  @RequireLogin()
  @Permissions('ROLE:UPDATE')
  @Roles(ADMIN_ROLE)
  @ApiOperation({ summary: 'Cập nhật thông tin vai trò' })
  @ApiParam({ name: 'role_id', description: 'UUID của vai trò' })
  @ApiBody({ type: UpdateRoleDto })
  update(@Param('role_id') role_id: string, @Body() body: UpdateRoleDto) {
    return this.roleService.update(role_id, body);
  }

  @Delete(':role_id')
  @RequireLogin()
  @Permissions('ROLE:DELETE')
  @Roles(ADMIN_ROLE)
  @ApiOperation({ summary: 'Xóa vai trò' })
  @ApiParam({ name: 'role_id', description: 'UUID của vai trò' })
  deleteRole(@Param('role_id') role_id: string) {
    return this.roleService.delete(role_id);
  }

  @Get(':role_id/permissions')
  @Permissions('ROLE:READ')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy danh sách quyền của một vai trò' })
  @ApiParam({ name: 'role_id', description: 'UUID của vai trò' })
  getPermissions(@Param('role_id') role_id: string) {
    return this.roleService.getPermissionsByRoleId(role_id);
  }

  @Put(':role_id/permissions')
  @RequireLogin()
  @Permissions('ROLE:UPDATE')
  @Roles(ADMIN_ROLE)
  @ApiOperation({ summary: 'Đồng bộ quyền cho vai trò' })
  @ApiParam({ name: 'role_id', description: 'UUID của vai trò' })
  @ApiBody({ type: SyncRolePermissionsDto })
  syncPermissions(
    @Param('role_id') role_id: string,
    @Body() body: SyncRolePermissionsDto,
  ) {
    return this.roleService.syncPermissions(role_id, body.permission_ids ?? []);
  }

  @Get(':role_id/permission-matrix')
  @Permissions('ROLE:READ')
  @RequireLogin()
  @ApiOperation({
    summary: 'Lấy ma trận quyền của một vai trò (dạng cây Menu)',
  })
  @ApiParam({ name: 'role_id', description: 'UUID của vai trò' })
  getPermissionMatrix(@Param('role_id') role_id: string) {
    return this.roleService.getPermissionMatrix(role_id);
  }
}

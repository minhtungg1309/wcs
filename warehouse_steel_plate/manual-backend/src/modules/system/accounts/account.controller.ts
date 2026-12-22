import { Roles } from '../../auth/decorators/roles.decorator.js';
import { ADMIN_ROLE, isAdmin } from '../../auth/constants/roles.js';
import {
  Controller,
  Post,
  Body,
  Get,
  Param,
  Query,
  Put,
  Delete,
  Patch,
  ForbiddenException,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBearerAuth,
  ApiBody,
} from '@nestjs/swagger';

import { AccountService } from './account.service.js';
import { RequireLogin } from '../../auth/decorators/require-login.decorator.js';
import {
  Permissions,
  PermissionsUnlessSelf,
} from '../../auth/decorators/permissions.decorator.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user.interface.js';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto.js';

import {
  CreateAccountDto,
  UpdateAdminAccountDto,
  UpdateProfileDto,
  ToggleActiveDto,
  SyncRolesDto,
  SyncWarehousesDto,
  UpdatePasswordDto,
} from './dto/account.dto.js';

@ApiTags('Accounts')
@ApiBearerAuth('access-token')
@Controller('accounts')
export class AccountController {
  constructor(private readonly accountService: AccountService) {}

  @Post()
  @RequireLogin()
  @Permissions('ACCOUNT:CREATE')
  @ApiOperation({ summary: 'Tạo tài khoản mới' })
  @ApiResponse({ status: 201, description: 'Tạo tài khoản thành công' })
  @ApiBody({ type: CreateAccountDto })
  create(
    @Body() body: CreateAccountDto,
    @CurrentUser('roles') roles: string[] = [],
  ) {
    if (body.role_ids?.length && !isAdmin(roles))
      throw new ForbiddenException('Chỉ ADMIN được gán vai trò');
    return this.accountService.create(body);
  }

  @Get()
  @Permissions('ACCOUNT:READ')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy danh sách tất cả tài khoản' })
  findAll(@Query() query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    return this.accountService.findAll(page, limit, query.search);
  }

  @Get(':id')
  @Permissions('ACCOUNT:READ')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy tài khoản theo Id' })
  @ApiParam({ name: 'id', description: 'UUID của tài khoản' })
  findOne(@Param('id') id: string) {
    return this.accountService.findOne(id);
  }

  @Get(':id/profile')
  @RequireLogin()
  @PermissionsUnlessSelf('id', 'ACCOUNT:READ')
  @ApiOperation({ summary: 'Xem profile tài khoản' })
  @ApiParam({ name: 'id', description: 'UUID của tài khoản' })
  getProfile(@Param('id') id: string) {
    return this.accountService.findOne(id);
  }

  @Patch(':id/profile')
  @RequireLogin()
  @ApiOperation({ summary: 'Cập nhật profile cá nhân' })
  @ApiParam({ name: 'id', description: 'UUID của tài khoản' })
  @ApiBody({ type: UpdateProfileDto })
  updateProfile(
    @Param('id') id: string,
    @Body() body: UpdateProfileDto,
    @CurrentUser('id') currentUserId: string,
    @CurrentUser('roles') roles: string[] = [],
  ) {
    if (currentUserId !== id && !isAdmin(roles)) {
      throw new ForbiddenException(
        'Bạn không có quyền cập nhật thông tin của người dùng khác',
      );
    }
    return this.accountService.updateProfile(id, body);
  }

  @Put('admin/:id')
  @RequireLogin()
  @Permissions('ACCOUNT:UPDATE')
  @ApiOperation({ summary: 'Admin cập nhật thông tin tài khoản' })
  @ApiParam({ name: 'id', description: 'UUID của tài khoản' })
  @ApiBody({ type: UpdateAdminAccountDto })
  updateAdmin(
    @Param('id') id: string,
    @Body() body: UpdateAdminAccountDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (body.role_ids !== undefined && !isAdmin(user.roles))
      throw new ForbiddenException('Chỉ ADMIN được gán vai trò');
    return this.accountService.updateAdmin(id, body, user);
  }

  @Patch(':id/toggle-active')
  @RequireLogin()
  @Permissions('ACCOUNT:UPDATE')
  @ApiOperation({ summary: 'Kích hoạt / hủy kích hoạt tài khoản' })
  @ApiParam({ name: 'id', description: 'UUID của tài khoản' })
  @ApiBody({ type: ToggleActiveDto })
  toggleActive(
    @Param('id') id: string,
    @Body() body: ToggleActiveDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.accountService.toggleActive(id, body.is_active, user);
  }

  @Delete(':id')
  @RequireLogin()
  @Permissions('ACCOUNT:DELETE')
  @ApiOperation({ summary: 'Xóa tài khoản' })
  @ApiParam({ name: 'id', description: 'UUID của tài khoản' })
  remove(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.accountService.remove(id, user);
  }

  @Get(':id/roles')
  @Permissions('ACCOUNT:READ')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy danh sách vai trò của một tài khoản' })
  @ApiParam({ name: 'id', description: 'UUID của tài khoản' })
  getRoles(@Param('id') id: string) {
    return this.accountService.getAccountRoles(id);
  }

  @Put(':id/roles')
  @Roles(ADMIN_ROLE)
  @RequireLogin()
  @Permissions('ACCOUNT:UPDATE')
  @ApiOperation({ summary: 'Gán vai trò cho tài khoản' })
  @ApiParam({ name: 'id', description: 'UUID của tài khoản' })
  @ApiBody({ type: SyncRolesDto })
  syncRoles(
    @Param('id') id: string,
    @Body() body: SyncRolesDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.accountService.syncRoles(id, body.role_ids ?? [], user);
  }

  @Get(':id/warehouses')
  @RequireLogin()
  @PermissionsUnlessSelf('id', 'ACCOUNT:READ')
  @ApiOperation({ summary: 'Lấy danh sách kho gán cho tài khoản' })
  @ApiParam({ name: 'id', description: 'UUID của tài khoản' })
  getWarehouses(@Param('id') id: string) {
    return this.accountService.getAccountWarehouses(id);
  }

  @Put(':id/warehouses')
  @Roles(ADMIN_ROLE)
  @RequireLogin()
  @Permissions('ACCOUNT:UPDATE')
  @ApiOperation({ summary: 'Cấu hình danh sách kho cho tài khoản' })
  @ApiParam({ name: 'id', description: 'UUID của tài khoản' })
  @ApiBody({ type: SyncWarehousesDto })
  syncWarehouses(@Param('id') id: string, @Body() body: SyncWarehousesDto) {
    return this.accountService.syncWarehouses(
      id,
      body.warehouse_ids ?? [],
      body.is_all_warehouses,
    );
  }

  @Patch('admin/reset_password/:id')
  @Roles(ADMIN_ROLE)
  @RequireLogin()
  @Permissions('ACCOUNT:UPDATE')
  @ApiOperation({ summary: 'Admin tạo mật khẩu ngẫu nhiên mới' })
  @ApiParam({ name: 'id', description: 'UUID của tài khoản' })
  resetPassword(@Param('id') id: string) {
    return this.accountService.resetPassword(id);
  }

  @Patch('update_password/:id')
  @RequireLogin()
  @ApiOperation({ summary: 'Người dùng tự đổi mật khẩu' })
  @ApiParam({ name: 'id', description: 'UUID của tài khoản' })
  @ApiBody({ type: UpdatePasswordDto })
  updatePassword(
    @Param('id') id: string,
    @Body() body: UpdatePasswordDto,
    @CurrentUser('id') currentUserId: string,
    @CurrentUser('roles') roles: string[] = [],
  ) {
    if (currentUserId !== id && !isAdmin(roles)) {
      throw new ForbiddenException(
        'Bạn chỉ có thể đổi mật khẩu của chính mình',
      );
    }
    return this.accountService.updatePassword(id, body, currentUserId !== id);
  }
}

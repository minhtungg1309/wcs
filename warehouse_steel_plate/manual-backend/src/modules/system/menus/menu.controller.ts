import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Put,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiParam,
  ApiBearerAuth,
  ApiBody,
} from '@nestjs/swagger';
import { MenuService } from './menu.service.js';
import { RequireLogin } from '../../auth/decorators/require-login.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import {
  CreateMenuDto,
  UpdateMenuDto,
  ReorderMenuDto,
  AssignMenuPermissionsDto,
} from './dto/menu.dto.js';

@ApiTags('Menus')
@ApiBearerAuth('access-token')
@Controller('menu')
export class MenuController {
  constructor(private readonly menuService: MenuService) {}

  @Post()
  @RequireLogin()
  @Permissions('MENU:CREATE')
  @ApiOperation({ summary: 'Tạo menu mới' })
  @ApiBody({ type: CreateMenuDto })
  create(@Body() body: CreateMenuDto) {
    return this.menuService.create(body);
  }

  @Get('tree')
  @Permissions('MENU:READ')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy danh sách menu dạng cây phân cấp' })
  async findAllTree() {
    const result = await this.menuService.findAllTree();
    return result.elements;
  }

  @Get(':menu_id')
  @Permissions('MENU:READ')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy thông tin chi tiết một menu' })
  @ApiParam({ name: 'menu_id', description: 'UUID của menu' })
  findOne(@Param('menu_id') menu_id: string) {
    return this.menuService.findOne(menu_id);
  }

  @Patch('reorder')
  @RequireLogin()
  @Permissions('MENU:UPDATE')
  @ApiOperation({ summary: 'Sắp xếp lại thứ tự menu cùng cấp (kéo thả)' })
  @ApiBody({ type: ReorderMenuDto })
  reorder(@Body() body: ReorderMenuDto) {
    return this.menuService.reorder(body.menu_id, body.new_order_number);
  }

  @Delete(':menu_id')
  @RequireLogin()
  @Permissions('MENU:DELETE')
  @ApiOperation({ summary: 'Xóa menu' })
  @ApiParam({ name: 'menu_id', description: 'UUID của menu' })
  remove(@Param('menu_id') menu_id: string) {
    return this.menuService.remove(menu_id);
  }

  @Patch(':menu_id')
  @RequireLogin()
  @Permissions('MENU:UPDATE')
  @ApiOperation({ summary: 'Cập nhật thông tin của một menu' })
  @ApiParam({ name: 'menu_id', description: 'UUID của menu' })
  @ApiBody({ type: UpdateMenuDto })
  update(@Param('menu_id') menu_id: string, @Body() body: UpdateMenuDto) {
    return this.menuService.update(menu_id, body);
  }

  @Put(':menu_id/permissions')
  @RequireLogin()
  @Permissions('MENU:UPDATE')
  @ApiOperation({ summary: 'Gán quyền tương ứng cho menu' })
  @ApiParam({ name: 'menu_id', description: 'UUID của menu' })
  @ApiBody({ type: AssignMenuPermissionsDto })
  assignMenuPermissions(
    @Param('menu_id') menu_id: string,
    @Body() body: AssignMenuPermissionsDto,
  ) {
    return this.menuService.assignPermissionsToMenu(
      menu_id,
      body.permissions ?? [],
    );
  }
}

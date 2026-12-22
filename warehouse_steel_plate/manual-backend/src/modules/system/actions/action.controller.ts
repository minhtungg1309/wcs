import {
  Controller,
  Get,
  Post,
  Body,
  Put,
  Param,
  Delete,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiParam,
  ApiBearerAuth,
  ApiBody,
} from '@nestjs/swagger';
import { ActionService } from './action.service.js';
import { RequireLogin } from '../../auth/decorators/require-login.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { CreateActionDto, UpdateActionDto } from './dto/action.dto.js';

@ApiTags('Actions')
@ApiBearerAuth('access-token')
@Controller('actions')
export class ActionController {
  constructor(private readonly actionService: ActionService) {}

  @Post()
  @RequireLogin()
  @Permissions('ACTION:CREATE')
  @ApiOperation({ summary: 'Tạo hành động mới' })
  @ApiBody({ type: CreateActionDto })
  create(@Body() body: CreateActionDto) {
    return this.actionService.create(body);
  }

  @Get()
  @Permissions('ACTION:READ')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy danh sách tất cả hành động' })
  findAll() {
    return this.actionService.findAll();
  }

  @Get(':id')
  @Permissions('ACTION:READ')
  @RequireLogin()
  @ApiOperation({ summary: 'Lấy thông tin hành động' })
  @ApiParam({ name: 'id', description: 'UUID của hành động' })
  findOne(@Param('id') id: string) {
    return this.actionService.findOne(id);
  }

  @Put(':id')
  @RequireLogin()
  @Permissions('ACTION:UPDATE')
  @ApiOperation({ summary: 'Cập nhật hành động' })
  @ApiParam({ name: 'id', description: 'UUID của hành động' })
  @ApiBody({ type: UpdateActionDto })
  update(@Param('id') id: string, @Body() body: UpdateActionDto) {
    return this.actionService.update(id, body);
  }

  @Delete(':id')
  @RequireLogin()
  @Permissions('ACTION:DELETE')
  @ApiOperation({ summary: 'Xóa hành động' })
  @ApiParam({ name: 'id', description: 'UUID của hành động' })
  delete(@Param('id') id: string) {
    return this.actionService.delete(id);
  }
}

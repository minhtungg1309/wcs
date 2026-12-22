import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Permissions } from '../auth/decorators/permissions.decorator.js';
import {
  CreateStepSettingDto,
  QueryWorkflowStepSettingDto,
  SetWorkflowStepSettingDto,
  UpdateStepSettingDto,
} from './dto/workflow-step-setting.dto.js';
import { WorkflowStepSettingService } from './workflow-step-setting.service.js';

@ApiTags('Workflow Step Settings')
@ApiBearerAuth('access-token')
@Controller('workflow-step-settings')
export class WorkflowStepSettingController {
  constructor(
    @Inject(WorkflowStepSettingService)
    private readonly service: WorkflowStepSettingService,
  ) {}

  @Get()
  @Permissions('STOCK_PICKING:READ')
  @ApiOperation({
    summary: 'Lấy cấu hình luồng duyệt mặc định (chung hoặc theo kho / loại phiếu)',
  })
  getDefaultWorkflow(@Query() query: QueryWorkflowStepSettingDto) {
    return this.service.getDefaultWorkflow(query);
  }

  @Put()
  @Permissions('STOCK_PICKING:UPDATE')
  @ApiOperation({
    summary: 'Thiết lập / ghi đè toàn bộ luồng duyệt mặc định',
  })
  @ApiBody({ type: SetWorkflowStepSettingDto })
  setDefaultWorkflow(
    @Body() body: SetWorkflowStepSettingDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.service.setDefaultWorkflow(body, userId);
  }

  @Post('steps')
  @Permissions('STOCK_PICKING:UPDATE')
  @ApiOperation({
    summary: 'Thêm một bước duyệt vào luồng mặc định',
  })
  @ApiBody({ type: CreateStepSettingDto })
  addStep(
    @Body() body: CreateStepSettingDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.service.addStep(body, userId);
  }

  @Put(':id')
  @Permissions('STOCK_PICKING:UPDATE')
  @ApiOperation({
    summary: 'Chỉnh sửa một bước duyệt trong luồng mặc định',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: UpdateStepSettingDto })
  updateStep(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateStepSettingDto,
    @CurrentUser('id') userId?: string,
  ) {
    return this.service.updateStep(id, body, userId);
  }

  @Delete(':id')
  @Permissions('STOCK_PICKING:UPDATE')
  @ApiOperation({
    summary: 'Xóa một bước duyệt khỏi luồng mặc định và tự đánh lại số thứ tự',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  deleteStep(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId?: string,
  ) {
    return this.service.deleteStep(id, userId);
  }

  @Delete()
  @Permissions('STOCK_PICKING:UPDATE')
  @ApiOperation({
    summary: 'Xóa toàn bộ cấu hình luồng duyệt mặc định theo phạm vi',
  })
  resetWorkflow(@Query() query: QueryWorkflowStepSettingDto) {
    return this.service.resetWorkflow(query);
  }
}

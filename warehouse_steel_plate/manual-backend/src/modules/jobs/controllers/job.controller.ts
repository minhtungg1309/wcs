import {
  BadRequestException,
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Inject,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { RecommendOutboundDto, StartOutboundBatchDto, SuggestInboundDto, SuggestOutboundDto } from '../dto/tray-movement.dto.js';
import { JobService } from '../services/job.service.js';
import { TrayMovementService } from '../services/tray-movement.service.js';

@ApiTags('Jobs')
@ApiBearerAuth('access-token')
@Controller('warehouse/:warehouse_id/jobs')
export class JobController {
  constructor(
    @Inject(JobService) private readonly service: JobService,
    @Inject(TrayMovementService) private readonly movementService: TrayMovementService,
  ) {}

  @Post('suggest-inbound')
  @Permissions('JOB:READ')
  @ApiOperation({
    summary: 'Gợi ý vị trí nhập kho tối ưu cho khay (theo nguyên tắc lưu trữ & đẩy dồn tháp đôi)',
  })
  @ApiParam({ name: 'warehouse_id', description: 'ID kho hàng', format: 'uuid' })
  async suggestInbound(
    @Param('warehouse_id', ParseUUIDPipe) warehouseId: string,
    @Body() dto: SuggestInboundDto,
  ) {
    return this.movementService.suggestInbound(warehouseId, dto);
  }

  @Post('suggest-outbound')
  @Permissions('JOB:READ')
  @ApiOperation({
    summary: 'Lập kế hoạch xuất cho khay được chỉ định',
  })
  @ApiParam({ name: 'warehouse_id', description: 'ID kho hàng', format: 'uuid' })
  async suggestOutbound(
    @Param('warehouse_id', ParseUUIDPipe) warehouseId: string,
    @Body() dto: SuggestOutboundDto,
  ) {
    return this.movementService.suggestOutbound(warehouseId, dto);
  }

  @Get('outbound-materials')
  @Permissions('JOB:READ')
  @ApiOperation({ summary: 'Lấy quy cách thép đang có trong các khay ở kho' })
  listOutboundMaterials(@Param('warehouse_id', ParseUUIDPipe) warehouseId: string) {
    return this.movementService.listOutboundMaterials(warehouseId);
  }

  @Post('recommend-outbound')
  @Permissions('JOB:READ')
  @ApiOperation({ summary: 'Gợi ý nhóm khay xuất theo quy cách và số tấm cần lấy' })
  recommendOutbound(
    @Param('warehouse_id', ParseUUIDPipe) warehouseId: string,
    @Body() dto: RecommendOutboundDto,
  ) {
    return this.movementService.recommendOutbound(warehouseId, dto);
  }

  @Post('outbound-batches')
  @Permissions('TRAY:UPDATE')
  @ApiOperation({ summary: 'Giữ nhóm khay đã duyệt và bắt đầu lệnh xuất đầu tiên' })
  startOutboundBatch(
    @Param('warehouse_id', ParseUUIDPipe) warehouseId: string,
    @Body() dto: StartOutboundBatchDto,
    @CurrentUser('username') username?: string,
  ) {
    return this.movementService.startOutboundBatch(warehouseId, dto, username);
  }

  @Get()
  @Permissions('JOB:READ')
  @ApiOperation({ summary: 'Lấy danh sách lệnh công việc (Jobs) theo kho' })
  @ApiParam({ name: 'warehouse_id', description: 'ID kho hàng', format: 'uuid' })
  @ApiQuery({ name: 'search', required: false, description: 'Tìm theo mã job hoặc mã khay' })
  @ApiQuery({
    name: 'job_type',
    required: false,
    enum: ['INBOUND', 'OUTBOUND', 'TRANSFER'],
    description: 'Lọc theo loại lệnh',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20 })
  async list(
    @Param('warehouse_id', ParseUUIDPipe) warehouseId: string,
    @Query('search') search?: string,
    @Query('job_type') jobType?: 'INBOUND' | 'OUTBOUND' | 'TRANSFER',
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit = 20,
  ) {
    if (
      jobType !== undefined &&
      jobType !== 'INBOUND' &&
      jobType !== 'OUTBOUND' &&
      jobType !== 'TRANSFER'
    ) {
      throw new BadRequestException('Loại job không hợp lệ');
    }
    return this.service.list(
      warehouseId,
      typeof search === 'string' ? search : '',
      page,
      limit,
      jobType,
    );
  }

  @Get(':id')
  @Permissions('JOB:READ')
  @ApiOperation({ summary: 'Xem chi tiết một job (kèm lịch sử di chuyển khay)' })
  @ApiParam({ name: 'warehouse_id', description: 'ID kho hàng', format: 'uuid' })
  @ApiParam({ name: 'id', description: 'ID job', format: 'uuid' })
  async getById(
    @Param('warehouse_id', ParseUUIDPipe) warehouseId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.getById(warehouseId, id);
  }

  @Post(':id/outbound-at-port')
  @Permissions('TRAY:UPDATE')
  @ApiOperation({ summary: 'Ghi nhận khay của job xuất đã tới cổng' })
  async markOutboundAtPort(
    @Param('warehouse_id', ParseUUIDPipe) warehouseId: string,
    @Param('id', ParseUUIDPipe) jobId: string,
    @CurrentUser('username') username?: string,
  ) {
    return this.movementService.markOutboundAtPort(warehouseId, jobId, username);
  }

  @Post(':id/cancel')
  @Permissions('JOB:UPDATE')
  @ApiOperation({ summary: 'Hủy job chưa hoàn tất' })
  @ApiParam({ name: 'warehouse_id', description: 'ID kho hàng', format: 'uuid' })
  @ApiParam({ name: 'id', description: 'ID job', format: 'uuid' })
  async cancel(
    @Param('warehouse_id', ParseUUIDPipe) warehouseId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('username') username?: string,
  ) {
    return this.service.cancel(warehouseId, id, username);
  }
}

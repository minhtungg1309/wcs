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
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Permissions } from '../auth/decorators/permissions.decorator.js';
import {
  ApproveBulkOrderDto,
  ApproveWorkflowStepDto,
  CreateOrderCommentDto,
  CreateOrderDto,
  QueryOrdersDto,
  UpdateOrderDto,
} from './dto/order.dto.js';
import { OrderApprovalService } from './services/order-approval.service.js';
import { OrderService } from './services/order.service.js';

@ApiTags('Orders')
@ApiBearerAuth('access-token')
@Controller('orders')
export class OrdersController {
  constructor(
    @Inject(OrderService) private readonly orderService: OrderService,
    @Inject(OrderApprovalService)
    private readonly approvalService: OrderApprovalService,
  ) {}

  @Post('approve')
  @ApiOperation({ summary: 'Duyệt hoặc trả lại bước phê duyệt hiện tại của phiếu' })
  @ApiBody({ type: ApproveWorkflowStepDto })
  approveStep(
    @Body() body: ApproveWorkflowStepDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.approvalService.approveStep(body, userId);
  }

  @Post('approve-bulk')
  @ApiOperation({ summary: 'Duyệt hoặc trả lại hàng loạt nhiều phiếu' })
  @ApiBody({ type: ApproveBulkOrderDto })
  approveBulk(
    @Body() body: ApproveBulkOrderDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.approvalService.approveBulk(body, userId);
  }

  @Post()
  @Permissions('STOCK_PICKING:CREATE')
  @ApiOperation({
    summary:
      'Tạo phiếu nhập / xuất mới. Truyền is_approval=true (Body hoặc Query) để tự duyệt bước 1 và gửi duyệt ngay',
  })
  @ApiQuery({ name: 'is_approval', required: false, type: Boolean })
  @ApiBody({ type: CreateOrderDto })
  create(
    @Body() body: CreateOrderDto,
    @CurrentUser('id') userId: string,
    @Query('is_approval') isApprovalQuery?: string,
  ) {
    const queryFlag =
      String(isApprovalQuery).toLowerCase() === 'true' || isApprovalQuery === '1';
    return this.orderService.create(body, userId, queryFlag);
  }

  @Get()
  @Permissions('STOCK_PICKING:READ')
  @ApiOperation({ summary: 'Lấy danh sách phiếu nhập / xuất có lọc và phân trang' })
  findAll(@Query() query: QueryOrdersDto, @CurrentUser('id') userId: string) {
    return this.orderService.findAll(query, userId);
  }

  @Get('my-orders')
  @Permissions('STOCK_PICKING:READ')
  @ApiOperation({
    summary:
      'Lấy danh sách phiếu liên quan tới người dùng (chờ mình duyệt / đang xử lý / đã duyệt / bị trả lại)',
  })
  findMyOrders(
    @Query() query: QueryOrdersDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.orderService.findMyOrders(query, userId);
  }

  @Get(':id/workflow-steps')
  @Permissions('STOCK_PICKING:READ')
  @ApiOperation({ summary: 'Lấy tiến trình các bước phê duyệt của phiếu' })
  @ApiParam({ name: 'id', format: 'uuid' })
  getWorkflowSteps(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.approvalService.getWorkflowSteps(id, userId);
  }

  @Get(':id/comments')
  @Permissions('STOCK_PICKING:READ')
  @ApiOperation({ summary: 'Lấy danh sách bình luận / ghi chú của phiếu' })
  @ApiParam({ name: 'id', format: 'uuid' })
  getComments(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.orderService.getComments(id, userId);
  }

  @Post(':id/comments')
  @Permissions('STOCK_PICKING:READ')
  @ApiOperation({ summary: 'Thêm bình luận / ghi chú vào phiếu' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: CreateOrderCommentDto })
  addComment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateOrderCommentDto,
    @CurrentUser('id') userId: string,
  ) {
    return this.orderService.addComment(id, body, userId);
  }

  @Get(':id/timeline')
  @Permissions('STOCK_PICKING:READ')
  @ApiOperation({
    summary: 'Lấy đầy đủ tiến trình duyệt + bình luận + lịch sử trả lại của phiếu',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  getTimeline(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.approvalService.getTimeline(id, userId);
  }

  @Get(':id')
  @Permissions('STOCK_PICKING:READ')
  @ApiOperation({ summary: 'Lấy chi tiết phiếu nhập / xuất' })
  @ApiParam({ name: 'id', format: 'uuid' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.orderService.findOne(id, userId);
  }

  @Put(':id')
  @Permissions('STOCK_PICKING:UPDATE')
  @ApiOperation({
    summary:
      'Cập nhật phiếu (khi DRAFT / PENDING / REJECTED). Truyền is_approval=true để gửi duyệt ngay',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiQuery({ name: 'is_approval', required: false, type: Boolean })
  @ApiBody({ type: UpdateOrderDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateOrderDto,
    @CurrentUser('id') userId: string,
    @Query('is_approval') isApprovalQuery?: string,
  ) {
    const queryFlag =
      String(isApprovalQuery).toLowerCase() === 'true' || isApprovalQuery === '1';
    return this.orderService.update(id, body, userId, queryFlag);
  }

  @Delete(':id')
  @Permissions('STOCK_PICKING:DELETE')
  @ApiOperation({ summary: 'Xóa mềm phiếu (chỉ khi DRAFT / PENDING / REJECTED)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.orderService.remove(id, userId);
  }
}

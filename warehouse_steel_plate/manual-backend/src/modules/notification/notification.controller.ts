import {
  Controller,
  Get,
  Patch,
  Post,
  Delete,
  Param,
  Query,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { NotificationService } from './notification.service.js';
import { QueryNotificationDto } from './dto/notification.dto.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Permissions } from '../auth/decorators/permissions.decorator.js';

@ApiTags('Notifications')
@ApiBearerAuth('access-token')
@Controller('notifications')
export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách thông báo của người dùng' })
  async getNotifications(
    @CurrentUser('id') userId: string,
    @CurrentUser('username') username: string,
    @Query() query: QueryNotificationDto,
  ) {
    return this.notificationService.findAll(userId, username || 'admin', query);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Lấy số lượng thông báo chưa đọc' })
  async getUnreadCount(
    @CurrentUser('id') userId: string,
    @CurrentUser('username') username: string,
    @Query('warehouse_id') warehouseId?: string,
  ) {
    return this.notificationService.getUnreadCount(
      userId,
      username || 'admin',
      warehouseId,
    );
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Đánh dấu thông báo là đã đọc' })
  async markAsRead(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('username') username: string,
  ) {
    return this.notificationService.markAsRead(id, userId, username);
  }

  @Post('mark-all-read')
  @ApiOperation({ summary: 'Đánh dấu tất cả thông báo là đã đọc' })
  async markAllAsRead(
    @CurrentUser('id') userId: string,
    @CurrentUser('username') username: string,
    @Query('warehouse_id') warehouseId?: string,
  ) {
    return this.notificationService.markAllAsRead(
      userId,
      username || 'admin',
      warehouseId,
    );
  }

  @Post('sync-aging')
  @Permissions('NOTIFICATION:EXECUTE')
  @ApiOperation({ summary: 'Quét và tạo thông báo tuổi hàng tồn kho realtime' })
  async syncAgingNotifications(@Query('warehouse_id') warehouseId?: string) {
    return this.notificationService.checkAndGenerateInventoryAgingNotifications(
      warehouseId,
    );
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xóa thông báo' })
  async remove(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('username') username: string,
  ) {
    return this.notificationService.remove(id, userId, username);
  }
}

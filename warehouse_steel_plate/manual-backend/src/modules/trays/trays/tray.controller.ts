import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
} from '@nestjs/common';
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
} from '@nestjs/swagger';
import { TrayService } from './tray.service.js';
import { CreateTrayDto, UpdateTrayDto, QueryTrayDto, QueryInventoryReportDto, QueryInventoryTransactionsDto } from './tray.dto.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';

@ApiTags('Trays & Stock (Khay & Tồn kho trên khay)')
@ApiBearerAuth('access-token')
@Controller('trays')
export class TrayController {
  constructor(private readonly service: TrayService) {}

  @Get()
  @Permissions('TRAY:READ')
  @ApiOperation({
    summary:
      'Lấy danh sách khay (kèm loại khay, vị trí, quy cách, số tấm tồn kho)',
  })
  async findAll(@Query() query: QueryTrayDto) {
    return this.service.findAll(query);
  }

  @Get('inventory-report')
  @Permissions('TRAY:READ')
  @ApiOperation({
    summary: 'Báo cáo theo dõi tồn kho vật tư (gom theo quy cách kèm danh sách khay/vị trí)',
  })
  async getInventoryReport(@Query() query: QueryInventoryReportDto) {
    return this.service.getInventoryReport(query);
  }

  @Get('inventory-transactions')
  @Permissions('TRAY:READ')
  @ApiOperation({
    summary: 'Nhật ký biến động vật tư (lịch sử nhập/xuất/điều chỉnh tồn kho trên khay)',
  })
  async getInventoryTransactions(@Query() query: QueryInventoryTransactionsDto) {
    return this.service.getInventoryTransactions(query);
  }

  @Get(':id')
  @Permissions('TRAY:READ')
  @ApiOperation({
    summary:
      'Lấy chi tiết khay (kèm tồn kho, lịch sử giao dịch gần đây, phôi thừa)',
  })
  @ApiParam({ name: 'id', description: 'ID khay' })
  async findById(@Param('id') id: string) {
    return this.service.findById(id);
  }

  @Post()
  @Permissions('TRAY:CREATE')
  @ApiOperation({
    summary:
      'Tạo khay mới (gắn đúng 1 quy cách vật tư, vị trí tùy chọn, số tấm ban đầu)',
  })
  async create(
    @Body() dto: CreateTrayDto,
    @CurrentUser('username') username?: string,
  ) {
    return this.service.create(dto, username);
  }

  @Put(':id')
  @Permissions('TRAY:UPDATE')
  @ApiOperation({
    summary:
      'Cập nhật khay (đổi vị trí lưu trữ, trạng thái; chỉ đổi được quy cách khi khay rỗng 0 tấm)',
  })
  @ApiParam({ name: 'id', description: 'ID khay' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateTrayDto,
    @CurrentUser('username') username?: string,
  ) {
    return this.service.update(id, dto, username);
  }

  @Delete(':id')
  @Permissions('TRAY:DELETE')
  @ApiOperation({
    summary: 'Xóa khay (chỉ xóa được khi khay rỗng không có hàng tồn)',
  })
  @ApiParam({ name: 'id', description: 'ID khay' })
  async delete(@Param('id') id: string) {
    return this.service.delete(id);
  }
}

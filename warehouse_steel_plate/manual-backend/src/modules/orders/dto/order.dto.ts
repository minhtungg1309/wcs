import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  ORDER_APPROVAL_STATUSES,
  ORDER_STATUSES,
  ORDER_TYPES,
  OUTBOUND_TYPES,
  type OrderApprovalStatus,
  type OrderStatus,
  type OrderType,
  type OutboundType,
} from '../constants/order.constants.js';

export class CreateOrderItemDto {
  @ApiProperty({ description: 'ID quy cách thép tấm (Material_specification)', format: 'uuid' })
  @IsUUID()
  material_specification_id: string;

  @ApiPropertyOptional({ description: 'ID khay chỉ định (tùy chọn)', format: 'uuid' })
  @IsOptional()
  @IsUUID()
  tray_id?: string;

  @ApiProperty({ description: 'Số lượng tấm', minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity_sheets: number;

  @ApiPropertyOptional({ description: 'Khối lượng (kg)', minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  weight_kg?: number;

  @ApiPropertyOptional({ description: 'Số lô / Heat number', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  heat_number?: string;

  @ApiPropertyOptional({ description: 'Mã kiện / bó thép', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  bundle_code?: string;

  @ApiPropertyOptional({ description: 'Mã lệnh sản xuất', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  production_order_code?: string;

  @ApiPropertyOptional({ description: 'Ghi chú dòng vật tư' })
  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateOrderWorkflowStepDto {
  @ApiProperty({ description: 'ID tài khoản người ký duyệt', format: 'uuid' })
  @IsUUID()
  account_id: string;

  @ApiPropertyOptional({ description: 'Thứ tự bước (1, 2, 3...)', minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  step_order?: number;

  @ApiPropertyOptional({ description: 'Mô tả vai trò / cấp duyệt', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}

export class CreateOrderAttachmentDto {
  @ApiProperty({ description: 'Tên file đính kèm', maxLength: 255 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  file_name: string;

  @ApiProperty({ description: 'Đường dẫn / URL file đính kèm' })
  @IsString()
  @IsNotEmpty()
  file_path: string;

  @ApiPropertyOptional({ description: 'MIME type', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  mime_type?: string;

  @ApiPropertyOptional({ description: 'Dung lượng file (bytes)', minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  file_size?: number;
}

export class CreateOrderDto {
  @ApiProperty({ description: 'ID kho hàng', format: 'uuid' })
  @IsUUID()
  warehouse_id: string;

  @ApiPropertyOptional({ description: 'Mã phiếu (tự động sinh nếu không truyền)', maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  code?: string;

  @ApiProperty({ enum: ORDER_TYPES, description: 'Loại phiếu: INBOUND | OUTBOUND' })
  @IsIn(ORDER_TYPES)
  type: OrderType;

  @ApiPropertyOptional({
    enum: OUTBOUND_TYPES,
    description: 'Phân loại xuất kho (chỉ dùng cho OUTBOUND)',
  })
  @IsOptional()
  @IsIn(OUTBOUND_TYPES)
  outbound_type?: OutboundType;

  @ApiPropertyOptional({ description: 'Mô tả / lý do nhập xuất' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({
    type: [String],
    description: 'Danh sách account_id người thực hiện phiếu',
  })
  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  execute_by?: string[];

  @ApiProperty({
    type: [CreateOrderItemDto],
    description: 'Danh sách vật tư thép tấm trên phiếu',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items: CreateOrderItemDto[];

  @ApiPropertyOptional({
    type: [CreateOrderWorkflowStepDto],
    description:
      'Danh sách bước ký duyệt (tối thiểu 2 bước; bỏ trống sẽ lấy luồng mặc định)',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderWorkflowStepDto)
  workflow_steps?: CreateOrderWorkflowStepDto[];

  @ApiPropertyOptional({
    type: [CreateOrderAttachmentDto],
    description: 'Danh sách file đính kèm',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderAttachmentDto)
  attachments?: CreateOrderAttachmentDto[];

  @ApiPropertyOptional({
    description: 'True = tự động duyệt bước 1 (gửi duyệt ngay sau khi tạo)',
    default: false,
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  is_approval?: boolean;
}

export class UpdateOrderDto {
  @ApiPropertyOptional({ enum: OUTBOUND_TYPES })
  @IsOptional()
  @IsIn(OUTBOUND_TYPES)
  outbound_type?: OutboundType;

  @ApiPropertyOptional({ description: 'Mô tả / lý do nhập xuất' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID(undefined, { each: true })
  execute_by?: string[];

  @ApiPropertyOptional({ type: [CreateOrderItemDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items?: CreateOrderItemDto[];

  @ApiPropertyOptional({ type: [CreateOrderWorkflowStepDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderWorkflowStepDto)
  workflow_steps?: CreateOrderWorkflowStepDto[];

  @ApiPropertyOptional({ type: [CreateOrderAttachmentDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderAttachmentDto)
  attachments?: CreateOrderAttachmentDto[];

  @ApiPropertyOptional({
    description: 'True = tự động duyệt bước 1 (gửi duyệt lại sau khi cập nhật)',
    default: false,
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  is_approval?: boolean;
}

export class QueryOrdersDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouse_id?: string;

  @ApiPropertyOptional({ enum: ORDER_TYPES })
  @IsOptional()
  @IsIn(ORDER_TYPES)
  type?: OrderType;

  @ApiPropertyOptional({ enum: OUTBOUND_TYPES })
  @IsOptional()
  @IsIn(OUTBOUND_TYPES)
  outbound_type?: OutboundType;

  @ApiPropertyOptional({ enum: ORDER_APPROVAL_STATUSES })
  @IsOptional()
  @IsIn(ORDER_APPROVAL_STATUSES)
  approval_status?: OrderApprovalStatus;

  @ApiPropertyOptional({ enum: ORDER_STATUSES })
  @IsOptional()
  @IsIn(ORDER_STATUSES)
  status?: OrderStatus;

  @ApiPropertyOptional({ description: 'Tìm theo mã phiếu hoặc mô tả' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: 'Từ ngày (YYYY-MM-DD)' })
  @IsOptional()
  @IsString()
  start_date?: string;

  @ApiPropertyOptional({ description: 'Đến ngày (YYYY-MM-DD)' })
  @IsOptional()
  @IsString()
  end_date?: string;
}

export class ApproveWorkflowStepDto {
  @ApiProperty({ description: 'ID phiếu (Order ID)', format: 'uuid' })
  @IsUUID()
  order_id: string;

  @ApiProperty({
    description: '1 = Duyệt (Approved), 0 = Trả lại (Rejected)',
    enum: [0, 1],
  })
  @Type(() => Number)
  @IsInt()
  @IsIn([0, 1])
  status: 0 | 1;

  @ApiPropertyOptional({ description: 'Ghi chú / lý do duyệt hoặc trả lại' })
  @IsOptional()
  @IsString()
  comment?: string;
}

export class ApproveBulkOrderDto {
  @ApiProperty({
    type: [String],
    description: 'Danh sách ID phiếu cần duyệt / trả lại hàng loạt',
  })
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID(undefined, { each: true })
  order_ids: string[];

  @ApiProperty({
    description: '1 = Duyệt (Approved), 0 = Trả lại (Rejected)',
    enum: [0, 1],
  })
  @Type(() => Number)
  @IsInt()
  @IsIn([0, 1])
  status: 0 | 1;

  @ApiPropertyOptional({ description: 'Ghi chú chung cho các phiếu' })
  @IsOptional()
  @IsString()
  comment?: string;
}

export class CreateOrderCommentDto {
  @ApiProperty({ description: 'Nội dung bình luận / ghi chú' })
  @IsString()
  @IsNotEmpty()
  content: string;
}

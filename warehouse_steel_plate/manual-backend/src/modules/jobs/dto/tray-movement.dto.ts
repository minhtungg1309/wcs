import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { ArrayNotEmpty, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { OUTBOUND_RECOMMENDATION_MODES, type OutboundRecommendationMode } from '../services/outbound-recommendation.js';

export class ConfirmTrayMovementDto {
  @ApiPropertyOptional({
    description: 'ID yêu cầu chống trùng lặp (nếu không truyền sẽ tự sinh UUID)',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4')
  request_id?: string;

  @ApiPropertyOptional({ description: 'Mã job tùy chọn (duy nhất)' })
  @IsOptional()
  @IsString()
  code?: string;

  @ApiProperty({
    enum: ['INBOUND', 'OUTBOUND'],
    description: 'Chiều di chuyển khay: INBOUND (nhập vào kho) hoặc OUTBOUND (xuất ra khỏi kho)',
  })
  @IsIn(['INBOUND', 'OUTBOUND'])
  job_type: 'INBOUND' | 'OUTBOUND';

  @ApiPropertyOptional({
    description:
      'ID tháp để giới hạn lệnh xuất hoặc hỗ trợ luồng nhập cũ. Luồng nhập tự động xác định tháp từ cổng đang giữ khay.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  tower_id?: string;

  @ApiPropertyOptional({ description: 'Cổng đang giữ khay tại thời điểm xác nhận nhập', format: 'uuid' })
  @IsOptional()
  @IsUUID()
  handoff_location_id?: string;

  @ApiPropertyOptional({
    description:
      'ID ô lưu trữ (chỉ dùng cho OUTBOUND khi muốn chỉ định vị trí nguồn; không dùng cho INBOUND vì hệ thống tự chọn ô theo quy tắc tháp).',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  location_id?: string;

  @ApiPropertyOptional({
    description: 'ID phiếu nhập/xuất đã được duyệt để gắn với lệnh này (tùy chọn)',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  order_id?: string;
}

export class StartOutboundDto extends PickType(ConfirmTrayMovementDto, [
  'request_id', 'code', 'tower_id', 'location_id', 'order_id',
] as const) {}

export class StageInboundDto extends PickType(ConfirmTrayMovementDto, [
  'handoff_location_id',
] as const) {}

export class SuggestInboundDto {
  @ApiProperty({
    description: 'ID khay cần tìm vị trí nhập kho tối ưu',
    format: 'uuid',
  })
  @IsUUID()
  tray_id: string;

  @ApiPropertyOptional({
    description: 'ID tháp cho luồng nhập cũ. Bỏ qua để chọn tháp theo thứ tự nhập.',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  tower_id?: string;
}

export class SuggestOutboundDto {
  @ApiProperty({
    description: 'ID khay do người vận hành chỉ định xuất',
    format: 'uuid',
  })
  @IsUUID(undefined, { message: 'Vui lòng chỉ định khay cần xuất' })
  tray_id: string;

  @ApiPropertyOptional({
    description: 'ID tháp (Tower) chỉ định xuất từ tháp đó (tùy chọn)',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  tower_id?: string;
}

export class RecommendOutboundDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  material_specification_id: string;

  @ApiProperty({ minimum: 1, maximum: 2147483647 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  quantity: number;

  @ApiProperty({ enum: OUTBOUND_RECOMMENDATION_MODES })
  @IsIn(OUTBOUND_RECOMMENDATION_MODES)
  mode: OutboundRecommendationMode;
}

export class StartOutboundBatchDto extends RecommendOutboundDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  request_id: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  tray_ids: string[];

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  total_sheets: number;

  @ApiPropertyOptional({ description: 'true khi người vận hành tự chỉ định danh sách khay xuất' })
  @IsOptional()
  @IsBoolean()
  is_designated?: boolean;

  @ApiPropertyOptional({
    description: 'ID phiếu xuất đã được duyệt để gắn với lô lệnh xuất (tùy chọn)',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID()
  order_id?: string;
}

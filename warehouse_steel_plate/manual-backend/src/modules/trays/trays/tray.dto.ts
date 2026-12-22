import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

export const TrayStatusEnum = ['IDLE', 'IN_TRANSIT', 'LOCKED'] as const;
export type TrayStatus = (typeof TrayStatusEnum)[number];

export class CreateTrayDto {
  @ApiProperty({
    description: 'Mã khay vật lý (VD: TRAY-01, TRAY-A1-001)',
    example: 'TRAY-01',
  })
  @IsNotEmpty({ message: 'Mã khay không được để trống' })
  @IsString()
  @MaxLength(255)
  tray_code: string;

  @ApiProperty({
    description: 'FK tray_types (Loại khay)',
    example: 'uuid-tray-type',
  })
  @IsNotEmpty({ message: 'Loại khay không được để trống' })
  @IsString()
  tray_type_id: string;

  @ApiProperty({
    description: 'FK warehouses (Kho chứa khay)',
    example: 'uuid-warehouse',
  })
  @IsNotEmpty({ message: 'Kho không được để trống' })
  @IsString()
  warehouse_id: string;

  @ApiProperty({
    description:
      'FK material_specifications (Quy cách vật tư chỉ định cho khay lúc tạo. Khay chỉ chứa đúng loại này)',
    example: 'uuid-spec-id',
  })
  @IsNotEmpty({ message: 'Loại vật tư quy cách không được để trống' })
  @IsString()
  material_specification_id: string;

  @ApiPropertyOptional({
    description: 'Bỏ trống khi khai báo khay. Ô lưu trữ được gán khi hoàn thành lệnh nhập kho.',
    deprecated: true,
  })
  @IsOptional()
  @IsString()
  location_id?: string;

  @ApiPropertyOptional({
    description: 'Trạng thái vận hành của khay',
    enum: TrayStatusEnum,
    default: 'IDLE',
  })
  @IsOptional()
  @IsIn(TrayStatusEnum, {
    message: 'Trạng thái khay phải là IDLE, IN_TRANSIT hoặc LOCKED',
  })
  status?: TrayStatus;

  @ApiProperty({
    description: 'Số tấm nguyên ban đầu trên khay (bắt buộc >= 1 và <= max_sheets_per_tray của quy cách)',
    minimum: 1,
    example: 10,
  })
  @IsInt({ message: 'Số tấm nguyên phải là số nguyên' })
  @Min(1, { message: 'Số tấm nguyên trên khay phải lớn hơn hoặc bằng 1' })
  @Type(() => Number)
  total_sheets: number;

  @ApiPropertyOptional({
    description:
      'Khối lượng hàng ban đầu (kg). Tự tính từ total_sheets x weight_per_sheet nếu không nhập.',
    default: 0,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  current_weight_kg?: number;
}

export class UpdateTrayDto {
  @ApiPropertyOptional({ description: 'Mã khay vật lý' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  tray_code?: string;

  @ApiPropertyOptional({ description: 'FK tray_types' })
  @IsOptional()
  @IsString()
  tray_type_id?: string;

  @ApiPropertyOptional({
    description:
      'FK material_specifications (Lưu ý: Chỉ đổi được khi khay rỗng 0 tấm và không có phôi thừa)',
  })
  @IsOptional()
  @IsString()
  material_specification_id?: string;

  @ApiPropertyOptional({
    description: 'FK locations (Gán vị trí mới hoặc null để đưa ra khỏi ô)',
  })
  @IsOptional()
  @IsString()
  location_id?: string | null;

  @ApiPropertyOptional({
    description: 'Trạng thái vận hành của khay',
    enum: TrayStatusEnum,
  })
  @IsOptional()
  @IsIn(TrayStatusEnum)
  status?: TrayStatus;
}

export class QueryTrayDto {
  @ApiPropertyOptional({ description: 'Tìm kiếm theo mã khay (tray_code)' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: 'Lọc theo ID kho' })
  @IsOptional()
  @IsString()
  warehouse_id?: string;

  @ApiPropertyOptional({ description: 'Lọc theo loại khay' })
  @IsOptional()
  @IsString()
  tray_type_id?: string;

  @ApiPropertyOptional({ description: 'Lọc theo quy cách vật tư' })
  @IsOptional()
  @IsString()
  material_specification_id?: string;

  @ApiPropertyOptional({
    description: 'Lọc theo trạng thái vận hành',
    enum: TrayStatusEnum,
  })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({
    description: 'Lọc khay rỗng (true = 0 tấm, false = có hàng)',
  })
  @IsOptional()
  @Transform(({ value }) =>
    value === true || value === 'true'
      ? true
      : value === false || value === 'false'
        ? false
        : undefined,
  )
  is_empty?: boolean;

  @ApiPropertyOptional({
    description: 'Lọc theo trạng thái trong kho (true = đã nằm trong ô, false = chưa vào ô)',
  })
  @IsOptional()
  @Transform(({ value }) =>
    value === true || value === 'true'
      ? true
      : value === false || value === 'false'
        ? false
        : undefined,
  )
  in_storage?: boolean;

  @ApiPropertyOptional({ description: 'Trang hiện tại', default: 1 })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  page?: number;

  @ApiPropertyOptional({ description: 'Số bản ghi trên trang', default: 20 })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  limit?: number;
}

export class QueryInventoryReportDto {
  @ApiPropertyOptional({ description: 'Tìm kiếm theo mã/tên vật tư, mác thép, mã khay, mã vị trí' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: 'Lọc theo ID kho' })
  @IsOptional()
  @IsString()
  warehouse_id?: string;

  @ApiPropertyOptional({ description: 'Lọc theo mác thép (material_grade_id)' })
  @IsOptional()
  @IsString()
  material_grade_id?: string;

  @ApiPropertyOptional({ description: 'Lọc theo vật tư (material_id)' })
  @IsOptional()
  @IsString()
  material_id?: string;

  @ApiPropertyOptional({
    description: 'Lọc theo vị trí tồn kho (true = đã lưu trên ô kệ, false = chưa vào ô)',
  })
  @IsOptional()
  @Transform(({ value }) =>
    value === true || value === 'true'
      ? true
      : value === false || value === 'false'
        ? false
        : undefined,
  )
  in_storage?: boolean;

  @ApiPropertyOptional({ description: 'Trang hiện tại', default: 1 })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  page?: number;

  @ApiPropertyOptional({ description: 'Số bản ghi trên trang', default: 20 })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  limit?: number;
}

export class QueryInventoryTransactionsDto {
  @ApiPropertyOptional({ description: 'Tìm kiếm theo mã/tên vật tư, mã khay, mã lệnh, vị trí' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: 'Lọc theo ID kho' })
  @IsOptional()
  @IsString()
  warehouse_id?: string;

  @ApiPropertyOptional({ description: 'Lọc theo vật tư (material_id)' })
  @IsOptional()
  @IsString()
  material_id?: string;

  @ApiPropertyOptional({ description: 'Loại biến động (INBOUND, OUTBOUND, ADJUST, TRANSFER, CUT_CONSUME)' })
  @IsOptional()
  @IsString()
  transaction_type?: string;

  @ApiPropertyOptional({ description: 'Từ ngày (YYYY-MM-DD)' })
  @IsOptional()
  @IsString()
  start_date?: string;

  @ApiPropertyOptional({ description: 'Đến ngày (YYYY-MM-DD)' })
  @IsOptional()
  @IsString()
  end_date?: string;

  @ApiPropertyOptional({ description: 'Trang hiện tại', default: 1 })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  page?: number;

  @ApiPropertyOptional({ description: 'Số bản ghi trên trang', default: 20 })
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  limit?: number;
}

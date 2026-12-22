import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

const maxSheetsPerTraySchema = {
  description: 'Số tấm tối đa mỗi khay',
  type: 'integer' as const,
  nullable: true,
  minimum: 1,
  maximum: 2_147_483_647,
  example: 10,
};

export class CreateMaterialSpecificationDto {
  @ApiProperty({
    description: 'Độ dày thép tấm (mm) - cột Quy cách trên form',
    example: 14.0,
  })
  @IsNotEmpty({ message: 'Độ dày không được để trống' })
  @IsNumber({}, { message: 'Độ dày phải là số' })
  @IsPositive({ message: 'Độ dày phải lớn hơn 0' })
  @Type(() => Number)
  thickness_mm: number;

  @ApiPropertyOptional({
    description:
      'Khối lượng 1 tấm (kg) = dày x rộng x dài x tỷ trọng / 10^6. Tự động tính nếu không nhập.',
    example: 989.1,
  })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Type(() => Number)
  weight_per_sheet_kg?: number;

  @ApiPropertyOptional(maxSheetsPerTraySchema)
  @IsOptional()
  @IsInt()
  @IsPositive()
  @Max(maxSheetsPerTraySchema.maximum)
  @Type(() => Number)
  max_sheets_per_tray?: number | null;

  @ApiPropertyOptional({ description: 'Ghi chú quy cách' })
  @IsOptional()
  @IsString()
  note?: string;
}

export class UpdateMaterialSpecificationDto {
  @ApiPropertyOptional({ description: 'Độ dày tấm (mm)' })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Type(() => Number)
  thickness_mm?: number;

  @ApiPropertyOptional({ description: 'Khối lượng 1 tấm (kg)' })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Type(() => Number)
  weight_per_sheet_kg?: number;

  @ApiPropertyOptional(maxSheetsPerTraySchema)
  @IsOptional()
  @IsInt()
  @IsPositive()
  @Max(maxSheetsPerTraySchema.maximum)
  @Type(() => Number)
  max_sheets_per_tray?: number | null;

  @ApiPropertyOptional({ description: 'Ghi chú' })
  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateMaterialDto {
  @ApiProperty({
    description: 'Mã vật tư chung (VD: VT-SS400-1500X6000)',
    example: 'VT-SS400-1500X6000',
  })
  @IsNotEmpty({ message: 'Mã vật tư không được để trống' })
  @IsString()
  @MaxLength(255)
  code: string;

  @ApiProperty({
    description: 'Tên vật tư chung (không gồm độ dày)',
    example: 'Thép tấm SS400 1500x6000',
  })
  @IsNotEmpty({ message: 'Tên vật tư không được để trống' })
  @IsString()
  @MaxLength(255)
  name: string;

  @ApiProperty({
    description: 'FK material_grades (Vật liệu mác thép)',
    example: 'uuid-grade-ss400',
  })
  @IsNotEmpty({ message: 'Vật liệu / mác thép không được để trống' })
  @IsString()
  material_grade_id: string;

  @ApiProperty({
    description: 'Chiều rộng tấm (mm)',
    example: 1500,
  })
  @IsNotEmpty({ message: 'Chiều rộng tấm không được để trống' })
  @IsNumber()
  @IsPositive({ message: 'Chiều rộng tấm phải > 0' })
  @Type(() => Number)
  width_mm: number;

  @ApiProperty({
    description: 'Chiều dài tấm (mm)',
    example: 6000,
  })
  @IsNotEmpty({ message: 'Chiều dài tấm không được để trống' })
  @IsNumber()
  @IsPositive({ message: 'Chiều dài tấm phải > 0' })
  @Type(() => Number)
  length_mm: number;

  @ApiPropertyOptional({
    description: 'Lưu kho tối đa (ngày)',
    example: 180,
  })
  @IsOptional()
  @IsInt()
  @IsPositive()
  @Type(() => Number)
  storage_duration_days?: number;

  @ApiPropertyOptional({
    description: 'Sử dụng thường xuyên',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  is_frequently_used?: boolean;

  @ApiPropertyOptional({ description: 'Mô tả vật tư' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({
    description: 'Danh sách các độ dày quy cách ban đầu (BƯỚC 3)',
    type: [CreateMaterialSpecificationDto],
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateMaterialSpecificationDto)
  specifications?: CreateMaterialSpecificationDto[];
}

export class UpdateMaterialDto {
  @ApiPropertyOptional({ description: 'Mã vật tư' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  code?: string;

  @ApiPropertyOptional({ description: 'Tên vật tư chung' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({ description: 'FK material_grades' })
  @IsOptional()
  @IsString()
  material_grade_id?: string;

  @ApiPropertyOptional({ description: 'Chiều rộng tấm (mm)' })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Type(() => Number)
  width_mm?: number;

  @ApiPropertyOptional({ description: 'Chiều dài tấm (mm)' })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Type(() => Number)
  length_mm?: number;

  @ApiPropertyOptional({ description: 'Lưu kho tối đa (ngày)' })
  @IsOptional()
  @IsInt()
  @IsPositive()
  @Type(() => Number)
  storage_duration_days?: number;

  @ApiPropertyOptional({ description: 'Sử dụng thường xuyên' })
  @IsOptional()
  @IsBoolean()
  is_frequently_used?: boolean;

  @ApiPropertyOptional({ description: 'Mô tả' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({
    description: 'Danh sách các độ dày quy cách khi cập nhật (thêm mới/cập nhật)',
    type: [CreateMaterialSpecificationDto],
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateMaterialSpecificationDto)
  specifications?: CreateMaterialSpecificationDto[];
}

export class QueryMaterialDto {
  @ApiPropertyOptional({ description: 'Tìm kiếm theo mã, tên vật tư' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: 'Lọc theo mác thép (material_grade_id)' })
  @IsOptional()
  @IsString()
  material_grade_id?: string;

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

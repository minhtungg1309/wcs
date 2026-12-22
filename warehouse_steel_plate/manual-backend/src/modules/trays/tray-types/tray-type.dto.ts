import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateTrayTypeDto {
  @ApiProperty({
    description: 'Mã loại khay (VD: STANDARD_1530, HEAVY_2080)',
    example: 'STANDARD_1530',
  })
  @IsNotEmpty({ message: 'Mã loại khay không được để trống' })
  @IsString()
  @MaxLength(50)
  code: string;

  @ApiProperty({
    description: 'Tên loại khay',
    example: 'Khay tiêu chuẩn 1500x3000',
  })
  @IsNotEmpty({ message: 'Tên loại khay không được để trống' })
  @IsString()
  @MaxLength(255)
  name: string;

  @ApiProperty({
    description: 'Chiều rộng khay (mm) - Khổ vật tư phải vừa kích thước khay',
    example: 1550,
  })
  @IsNotEmpty({ message: 'Chiều rộng khay không được để trống' })
  @IsNumber()
  @IsPositive({ message: 'Chiều rộng khay phải > 0' })
  @Type(() => Number)
  width_mm: number;

  @ApiProperty({
    description: 'Chiều dài khay (mm)',
    example: 3100,
  })
  @IsNotEmpty({ message: 'Chiều dài khay không được để trống' })
  @IsNumber()
  @IsPositive({ message: 'Chiều dài khay phải > 0' })
  @Type(() => Number)
  length_mm: number;

  @ApiPropertyOptional({
    description: 'Tự trọng khay rỗng (kg)',
    example: 450.0,
    default: 450.0,
  })
  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'Tự trọng khay phải >= 0' })
  @Type(() => Number)
  tare_weight_kg?: number;

  @ApiPropertyOptional({
    description: 'Tải trọng tối đa của HÀNG (kg, chưa gồm khay)',
    example: 3000.0,
    default: 3000.0,
  })
  @IsOptional()
  @IsNumber()
  @IsPositive({ message: 'Tải trọng hàng tối đa phải > 0' })
  @Type(() => Number)
  max_payload_kg?: number;
}

export class UpdateTrayTypeDto {
  @ApiPropertyOptional({ description: 'Mã loại khay' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  code?: string;

  @ApiPropertyOptional({ description: 'Tên loại khay' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({ description: 'Chiều rộng khay (mm)' })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Type(() => Number)
  width_mm?: number;

  @ApiPropertyOptional({ description: 'Chiều dài khay (mm)' })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Type(() => Number)
  length_mm?: number;

  @ApiPropertyOptional({ description: 'Tự trọng khay rỗng (kg)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  tare_weight_kg?: number;

  @ApiPropertyOptional({ description: 'Tải trọng hàng tối đa (kg)' })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Type(() => Number)
  max_payload_kg?: number;
}

export class QueryTrayTypeDto {
  @ApiPropertyOptional({ description: 'Tìm kiếm theo mã, tên loại khay' })
  @IsOptional()
  @IsString()
  search?: string;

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

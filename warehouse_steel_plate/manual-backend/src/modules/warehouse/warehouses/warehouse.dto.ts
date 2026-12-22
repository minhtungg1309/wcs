import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

export class CreateWarehouseDto {
  @ApiProperty({ example: 'WH-01', description: 'Mã kho (duy nhất)' })
  @IsString()
  @IsNotEmpty()
  code: string;

  @ApiProperty({ example: 'Kho thép tấm số 1', description: 'Tên kho hàng' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({
    example: 'MANUAL',
    description: 'Loại kho hàng',
    enum: ['MANUAL', 'AUTOMATED'],
    default: 'MANUAL',
  })
  @IsString()
  @IsOptional()
  warehouse_type?: string;

  @ApiPropertyOptional({
    example: 'WCS',
    description: 'Nguồn quản lý bản đồ (WMS | WCS)',
    enum: ['WMS', 'WCS'],
    default: 'WMS',
  })
  @IsString()
  @IsOptional()
  map_source?: string;

  @ApiPropertyOptional({
    description: 'ID Site tương ứng bên Go WCS (nếu map_source = WCS)',
  })
  @IsString()
  @IsOptional()
  wcs_site_id?: string;

  @ApiPropertyOptional({
    example: 4,
    description: 'Số lượng module / tháp khởi tạo ban đầu',
    default: 0,
  })
  @IsNumber()
  @IsOptional()
  number_tower?: number;

  @ApiPropertyOptional({
    example: 0,
    description: 'Tổng số vị trí lưu trữ ban đầu',
    default: 0,
  })
  @IsNumber()
  @IsOptional()
  total_position?: number;
}

export class UpdateWarehouseDto {
  @ApiPropertyOptional({ example: 'WH-01', description: 'Mã kho (duy nhất)' })
  @IsString()
  @IsOptional()
  code?: string;

  @ApiPropertyOptional({
    example: 'MANUAL',
    description: 'Loại kho hàng',
    enum: ['MANUAL', 'AUTOMATED'],
  })
  @IsString()
  @IsOptional()
  warehouse_type?: string;

  @ApiPropertyOptional({
    example: 'WCS',
    description: 'Nguồn quản lý bản đồ (WMS | WCS)',
    enum: ['WMS', 'WCS'],
  })
  @IsString()
  @IsOptional()
  map_source?: string;

  @ApiPropertyOptional({
    description: 'ID Site tương ứng bên Go WCS',
  })
  @IsString()
  @IsOptional()
  wcs_site_id?: string;

  @ApiPropertyOptional({ example: 'Kho thép tấm số 1', description: 'Tên kho hàng' })
  @IsString()
  @IsOptional()
  name?: string;

  @ApiPropertyOptional({
    example: 4,
    description: 'Số lượng module / tháp của kho',
  })
  @IsNumber()
  @IsOptional()
  number_tower?: number;

  @ApiPropertyOptional({
    example: 120,
    description: 'Tổng số vị trí lưu trữ',
  })
  @IsNumber()
  @IsOptional()
  total_position?: number;
}

export class CreateTowerDto {
  @ApiProperty({ example: 'M1', description: 'Mã module / tháp' })
  @IsString()
  @IsNotEmpty()
  code: string;

  @ApiProperty({ example: 'Module 1', description: 'Tên module / tháp' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ example: 1, description: 'Thứ tự hiển thị của module / tháp' })
  @IsNumber()
  @IsOptional()
  tower_order?: number;
}

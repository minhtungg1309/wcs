import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CreateMaterialGradeDto {
  @ApiProperty({
    description: 'Mã vật liệu (VD: SAPH440 PO, SS400, SUS304, Q345B)',
    example: 'SAPH440 PO',
  })
  @IsNotEmpty({ message: 'Mã vật liệu không được để trống' })
  @IsString()
  @MaxLength(80, { message: 'Mã vật liệu tối đa 80 ký tự' })
  code: string;

  @ApiProperty({
    description: 'Tên vật liệu',
    example: 'Mác thép cán nóng cường độ cao chuẩn JIS G3113',
  })
  @IsNotEmpty({ message: 'Tên vật liệu không được để trống' })
  @IsString()
  @MaxLength(255, { message: 'Tên vật liệu tối đa 255 ký tự' })
  name: string;

  @ApiPropertyOptional({ description: 'Mô tả thêm về vật liệu' })
  @IsOptional()
  @IsString()
  description?: string;
}

export class UpdateMaterialGradeDto {
  @ApiPropertyOptional({ description: 'Mã vật liệu' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  code?: string;

  @ApiPropertyOptional({ description: 'Tên vật liệu' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({ description: 'Mô tả chi tiết' })
  @IsOptional()
  @IsString()
  description?: string;
}

export class QueryMaterialGradeDto {
  @ApiPropertyOptional({ description: 'Tìm kiếm theo mã hoặc tên vật liệu' })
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

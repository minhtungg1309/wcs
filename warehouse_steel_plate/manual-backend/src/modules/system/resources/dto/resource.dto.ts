import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateResourceDto {
  @ApiProperty({ example: 'PRODUCT', description: 'Mã tài nguyên hệ thống' })
  @IsString()
  @IsNotEmpty()
  code: string;

  @ApiProperty({
    example: 'Quản lý sản phẩm',
    description: 'Tên mô tả tài nguyên',
  })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({
    example: 'Tài nguyên chức năng sản phẩm',
    description: 'Mô tả chi tiết tài nguyên',
  })
  @IsOptional()
  @IsString()
  description?: string;
}

export class UpdateResourceDto {
  @ApiPropertyOptional({
    example: 'PRODUCT',
    description: 'Mã tài nguyên hệ thống',
  })
  @IsOptional()
  @IsString()
  code?: string;

  @ApiPropertyOptional({
    example: 'Quản lý sản phẩm',
    description: 'Tên mô tả tài nguyên',
  })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({
    example: 'Tài nguyên chức năng sản phẩm',
    description: 'Mô tả chi tiết tài nguyên',
  })
  @IsOptional()
  @IsString()
  description?: string;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateActionDto {
  @ApiProperty({ example: 'CREATE', description: 'Mã hành động phân quyền' })
  @IsString()
  @IsNotEmpty()
  code: string;

  @ApiProperty({
    example: 'Thêm mới',
    description: 'Tên hiển thị của hành động',
  })
  @IsString()
  @IsNotEmpty()
  name: string;
}

export class UpdateActionDto {
  @ApiPropertyOptional({
    example: 'CREATE',
    description: 'Mã hành động phân quyền',
  })
  @IsOptional()
  @IsString()
  code?: string;

  @ApiPropertyOptional({
    example: 'Thêm mới',
    description: 'Tên hiển thị của hành động',
  })
  @IsOptional()
  @IsString()
  name?: string;
}

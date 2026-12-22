import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreatePermissionDto {
  @ApiProperty({
    example: 'PRODUCT:CREATE',
    description: 'Mã định danh quyền hạn',
  })
  @IsString()
  @IsNotEmpty()
  code: string;

  @ApiProperty({
    example: 'uuid-resource-1',
    description: 'UUID của tài nguyên hệ thống',
  })
  @IsString()
  @IsNotEmpty()
  resource_id: string;

  @ApiProperty({ example: 'uuid-action-1', description: 'UUID của hành động' })
  @IsString()
  @IsNotEmpty()
  action_id: string;
}

export class UpdatePermissionDto {
  @ApiPropertyOptional({
    example: 'PRODUCT:CREATE',
    description: 'Mã định danh quyền hạn',
  })
  @IsOptional()
  @IsString()
  code?: string;

  @ApiPropertyOptional({
    example: 'uuid-resource-1',
    description: 'UUID của tài nguyên hệ thống',
  })
  @IsOptional()
  @IsString()
  resource_id?: string;

  @ApiPropertyOptional({
    example: 'uuid-action-1',
    description: 'UUID của hành động',
  })
  @IsOptional()
  @IsString()
  action_id?: string;
}

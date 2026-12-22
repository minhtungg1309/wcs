import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateRoleDto {
  @ApiPropertyOptional({
    example: 'ROLE_MANAGER',
    description: 'Mã định danh vai trò',
  })
  @IsOptional()
  @IsString()
  code?: string;

  @ApiProperty({ example: 'Quản lý kho', description: 'Tên vai trò' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({
    example: 'Quản lý các hoạt động nhập xuất kho',
    description: 'Mô tả chi tiết quyền hạn vai trò',
  })
  @IsOptional()
  @IsString()
  description?: string;
}

export class UpdateRoleDto {
  @ApiPropertyOptional({
    example: 'ROLE_MANAGER',
    description: 'Mã định danh vai trò',
  })
  @IsOptional()
  @IsString()
  code?: string;

  @ApiPropertyOptional({ example: 'Quản lý kho', description: 'Tên vai trò' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({
    example: 'Quản lý các hoạt động nhập xuất kho',
    description: 'Mô tả chi tiết quyền hạn vai trò',
  })
  @IsOptional()
  @IsString()
  description?: string;
}

export class SyncRolePermissionsDto {
  @ApiProperty({
    example: ['uuid-perm-1', 'uuid-perm-2'],
    description: 'Danh sách UUID các quyền cần gán',
  })
  @IsArray()
  permission_ids: string[];
}

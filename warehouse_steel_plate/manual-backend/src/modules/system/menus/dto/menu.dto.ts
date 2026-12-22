import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class CreateMenuDto {
  @ApiPropertyOptional({
    description: 'Resource dùng để liên kết các quyền với menu',
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  resource_id?: string | null;

  @ApiProperty({ example: 'Quản lý kho', description: 'Tên hiển thị menu' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({
    example: 'MENU_WAREHOUSE',
    description: 'Mã menu (tự sinh nếu để trống)',
  })
  @IsOptional()
  @IsString()
  code?: string;

  @ApiPropertyOptional({
    example: 'warehouse.svg',
    description: 'Tên file icon svg',
  })
  @IsOptional()
  @IsString()
  icon?: string;

  @ApiPropertyOptional({
    example: '/warehouse',
    description: 'Đường dẫn router của menu',
  })
  @IsOptional()
  @IsString()
  path?: string;

  @ApiPropertyOptional({
    example: 'uuid-parent-menu',
    description: 'UUID của menu cha (nếu có)',
  })
  @IsOptional()
  @IsString()
  parent_id?: string;

  @ApiPropertyOptional({
    example: 0,
    description: 'Cấp bậc menu (0: root, 1: cấp 1)',
  })
  @IsOptional()
  @IsInt()
  level?: number;

  @ApiPropertyOptional({ example: 1, description: 'Thứ tự hiển thị menu' })
  @IsOptional()
  @IsInt()
  order_number?: number;
}

export class UpdateMenuDto {
  @ApiPropertyOptional({
    description: 'Resource dùng để liên kết các quyền với menu',
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  resource_id?: string | null;

  @ApiPropertyOptional({
    example: 'Quản lý kho',
    description: 'Tên hiển thị menu',
  })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ example: 'MENU_WAREHOUSE', description: 'Mã menu' })
  @IsOptional()
  @IsString()
  code?: string;

  @ApiPropertyOptional({
    example: 'warehouse.svg',
    description: 'Tên file icon svg',
  })
  @IsOptional()
  @IsString()
  icon?: string;

  @ApiPropertyOptional({
    example: '/warehouse',
    description: 'Đường dẫn router của menu',
  })
  @IsOptional()
  @IsString()
  path?: string;

  @ApiPropertyOptional({
    example: 'uuid-parent-menu',
    description: 'UUID của menu cha',
  })
  @IsOptional()
  @IsString()
  parent_id?: string;

  @ApiPropertyOptional({ example: 0, description: 'Cấp bậc menu' })
  @IsOptional()
  @IsInt()
  level?: number;

  @ApiPropertyOptional({ example: 1, description: 'Thứ tự hiển thị menu' })
  @IsOptional()
  @IsInt()
  order_number?: number;
}

export class ReorderMenuDto {
  @ApiProperty({
    example: 'uuid-menu-1',
    description: 'UUID của menu cần thay đổi thứ tự',
  })
  @IsString()
  @IsNotEmpty()
  menu_id: string;

  @ApiProperty({ example: 2, description: 'Vị trí thứ tự mới (1-based index)' })
  @IsInt()
  @Min(1)
  new_order_number: number;
}

export class AssignMenuPermissionsDto {
  @ApiProperty({
    example: ['uuid-perm-1', 'uuid-perm-2'],
    description: 'Danh sách UUID các quyền gắn với menu',
  })
  @IsArray()
  permissions: string[];
}

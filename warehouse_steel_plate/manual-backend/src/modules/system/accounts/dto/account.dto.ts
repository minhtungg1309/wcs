import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  ArrayMaxSize,
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

/** Matches `code @db.VarChar(50)` on Account. */
const CODE_MAX_LENGTH = 50;
const TEXT_MAX_LENGTH = 100;

export class CreateAccountDto {
  @ApiPropertyOptional({ description: 'Đường dẫn ảnh đại diện' })
  @IsOptional()
  @IsString()
  avatar?: string;
  @ApiPropertyOptional({
    example: 'ACC_001',
    description: 'Mã tài khoản (tự sinh nếu để trống)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(CODE_MAX_LENGTH)
  code?: string;

  @ApiProperty({ example: 'nguyen_van_a', description: 'Tên đăng nhập' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_MAX_LENGTH)
  username: string;

  @ApiProperty({
    example: 'nguyenvana@gmail.com',
    description: 'Địa chỉ email',
  })
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @ApiPropertyOptional({
    example: 'Nguyễn Văn A',
    description: 'Họ và tên người dùng',
  })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ example: '123456', description: 'Mật khẩu khởi tạo' })
  @IsOptional()
  @IsString()
  password?: string;

  @ApiPropertyOptional({
    example: ['uuid-role-1'],
    description: 'Danh sách UUID vai trò',
  })
  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  @ArrayMaxSize(1)
  role_ids?: string[];
}

export class UpdateAdminAccountDto {
  @ApiPropertyOptional({ example: 'Nguyễn Văn A', description: 'Họ và tên' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({
    example: 'nguyenvana@gmail.com',
    description: 'Email',
  })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: true, description: 'Trạng thái hoạt động' })
  @IsOptional()
  @IsBoolean()
  is_active?: boolean;

  @ApiPropertyOptional({
    example: ['uuid-role-1'],
    description: 'Danh sách UUID vai trò',
  })
  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  @ArrayMaxSize(1)
  role_ids?: string[];

  @ApiPropertyOptional({
    example: '/uploads/avatar.png',
    description: 'Đường dẫn ảnh đại diện',
  })
  @IsOptional()
  @IsString()
  avatar?: string;

  @ApiPropertyOptional({ example: 'ACC_001', description: 'Mã tài khoản' })
  @IsOptional()
  @IsString()
  @MaxLength(CODE_MAX_LENGTH)
  code?: string;

  @ApiPropertyOptional({
    example: 'nguyen_van_a',
    description: 'Tên đăng nhập',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_MAX_LENGTH)
  username?: string;
}

export class UpdateProfileDto {
  @ApiPropertyOptional({
    example: 'Nguyễn Văn A',
    description: 'Họ và tên hiển thị',
  })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({
    example: '/uploads/avatar.png',
    description: 'Đường dẫn ảnh đại diện',
  })
  @IsOptional()
  @IsString()
  avatar?: string;

  @ApiPropertyOptional({
    example: 'nguyen_van_a',
    description: 'Tên đăng nhập',
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_MAX_LENGTH)
  username?: string;
}

export class ToggleActiveDto {
  @ApiProperty({ example: true, description: 'Trạng thái kích hoạt tài khoản' })
  @IsBoolean()
  is_active: boolean;
}

export class SyncRolesDto {
  @ApiProperty({
    example: ['uuid-role-1'],
    description: 'Danh sách UUID các vai trò',
  })
  @IsArray()
  @IsUUID('all', { each: true })
  @ArrayMaxSize(1)
  role_ids: string[];
}

export class SyncWarehousesDto {
  @ApiProperty({
    example: ['uuid-wh-1'],
    description: 'Danh sách UUID các kho hàng',
  })
  @IsArray()
  @IsString({ each: true })
  warehouse_ids: string[];

  @ApiPropertyOptional({
    example: false,
    description: 'Cho phép dùng mọi kho, kể cả kho tạo sau này',
  })
  @IsOptional()
  @IsBoolean()
  is_all_warehouses?: boolean;
}

export class UpdatePasswordDto {
  @ApiPropertyOptional({ example: '123456', description: 'Mật khẩu hiện tại' })
  @IsOptional()
  @IsString()
  old_password?: string;

  @ApiProperty({ example: '654321', description: 'Mật khẩu mới' })
  @IsString()
  @IsNotEmpty()
  new_password: string;

  @ApiPropertyOptional({
    example: '654321',
    description: 'Xác nhận mật khẩu mới',
  })
  @IsOptional()
  @IsString()
  confirm_new_password?: string;
}

import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class LoginAccountDto {
  @ApiProperty({
    example: 'admin',
    description: 'Tên đăng nhập, email hoặc mã tài khoản',
  })
  @IsString()
  @IsNotEmpty()
  username: string;

  @ApiProperty({ example: '123456', description: 'Mật khẩu đăng nhập' })
  @IsString()
  @IsNotEmpty()
  password: string;
}

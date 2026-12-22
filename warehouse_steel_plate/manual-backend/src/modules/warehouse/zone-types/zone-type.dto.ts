import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class CreateZoneTypeDto {
  @IsString()
  @IsNotEmpty({ message: 'Mã loại khu vực không được để trống' })
  code: string;

  @IsString()
  @IsNotEmpty({ message: 'Tên loại khu vực không được để trống' })
  name: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  image?: string;
}

export class UpdateZoneTypeDto {
  @IsString()
  @IsOptional()
  code?: string;

  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  image?: string;
}

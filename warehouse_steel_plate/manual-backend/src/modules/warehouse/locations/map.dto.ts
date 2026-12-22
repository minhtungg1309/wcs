import { IsBoolean, IsNumber, IsOptional, IsString } from 'class-validator';

export class UpdateLocationDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  code?: string;

  @IsString()
  @IsOptional()
  qrcode?: string;

  @IsNumber()
  @IsOptional()
  status?: number;

  @IsBoolean()
  @IsOptional()
  is_occupied?: boolean;
}

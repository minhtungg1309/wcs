import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class SaveTowerGridDto {
  @ApiProperty({
    example: 15,
    description: 'Số hàng (trục Y) của lưới bản đồ 2D (1 - 32767)',
    minimum: 1,
    maximum: 32767,
  })
  @IsInt()
  @Min(1)
  @Max(32767)
  rows: number;

  @ApiProperty({
    example: 24,
    description: 'Số cột (trục X) của lưới bản đồ 2D (1 - 32767)',
    minimum: 1,
    maximum: 32767,
  })
  @IsInt()
  @Min(1)
  @Max(32767)
  columns: number;

  @ApiPropertyOptional({
    example: 1.0,
    description: 'Kích thước cạnh mỗi ô lưới theo mét (> 0 và <= 100)',
    maximum: 100,
  })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Max(100)
  cell_size?: number;

  @ApiPropertyOptional({
    example: 4,
    description: 'Số lượng module / tháp của kho (1 - 200)',
    minimum: 1,
    maximum: 200,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  number_tower?: number;
}

export class TowerMapNodeDto {
  @ApiPropertyOptional({
    description: 'ID node hiện có (bỏ trống khi tạo node mới)',
  })
  @IsOptional()
  @IsString()
  id?: string;

  @ApiProperty({ example: 'M1-1-1', description: 'Mã node' })
  @IsString()
  @IsNotEmpty()
  code: string;

  @ApiProperty({ example: 'Ô (1, 1)', description: 'Tên hiển thị của node' })
  @IsString()
  name: string;

  @ApiProperty({ example: 1, description: 'Tọa độ cột X trên bản đồ 2D (>= 1)', minimum: 1 })
  @IsInt()
  @Min(1)
  x: number;

  @ApiProperty({ example: 1, description: 'Tọa độ hàng Y trên bản đồ 2D (>= 1)', minimum: 1 })
  @IsInt()
  @Min(1)
  y: number;

  @ApiPropertyOptional({
    example: 1,
    description: 'Tầng vật lý của node trong tháp (>= 1)',
    minimum: 1,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  level_number?: number;
}

export class TowerMapItemDto {
  @ApiPropertyOptional({
    description: 'ID tháp hiện có (bỏ trống khi tạo tháp mới)',
  })
  @IsOptional()
  @IsString()
  id?: string;

  @ApiProperty({ example: 'Module 1', description: 'Tên module / tháp' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({ example: 'M1', description: 'Mã module / tháp' })
  @IsString()
  code: string;

  @ApiPropertyOptional({ example: 'ACTIVE', description: 'Trạng thái vận hành của tháp' })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({
    example: '192.168.1.10',
    description: 'Địa chỉ IP PLC điều khiển tháp',
    nullable: true,
    maxLength: 50,
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  plc_ip_address?: string | null;

  @ApiPropertyOptional({
    example: 50000,
    description: 'Tải trọng tối đa của tháp (kg)',
    nullable: true,
    minimum: 0,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  max_capacity_kg?: number | null;

  @ApiProperty({
    type: () => [TowerMapNodeDto],
    description: 'Danh sách các node thuộc tháp trên lưới 2D',
  })
  @IsArray()
  @ArrayMaxSize(20000)
  @ValidateNested({ each: true })
  @Type(() => TowerMapNodeDto)
  nodes: TowerMapNodeDto[];
}

export class SaveTowerMapDto {
  @ApiProperty({
    type: () => [TowerMapItemDto],
    description: 'Danh sách toàn bộ module / tháp và lưới tọa độ nodes của kho',
  })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => TowerMapItemDto)
  towers: TowerMapItemDto[];
}

export class FloorZoneCellDto {
  @ApiProperty({ example: 1, description: 'Tọa độ cột X của ô mặt sàn (>= 1)', minimum: 1 })
  @IsInt()
  @Min(1)
  x: number;

  @ApiProperty({ example: 1, description: 'Tọa độ hàng Y của ô mặt sàn (>= 1)', minimum: 1 })
  @IsInt()
  @Min(1)
  y: number;
}

export class TowerZoneDto {
  @ApiPropertyOptional({ description: 'ID khu vực hiện có (bỏ trống khi tạo mới)' })
  @IsOptional()
  @IsString()
  id?: string;

  @ApiPropertyOptional({
    enum: ['TOWER', 'FLOOR'],
    example: 'TOWER',
    description: 'Phạm vi khu vực: TOWER (thuộc tháp) hoặc FLOOR (thuộc mặt sàn)',
  })
  @IsOptional()
  @IsIn(['TOWER', 'FLOOR'])
  zone_scope?: 'TOWER' | 'FLOOR';

  @ApiPropertyOptional({
    description: 'ID tháp sở hữu khu vực (bắt buộc nếu zone_scope = TOWER, null nếu FLOOR)',
    nullable: true,
  })
  @IsOptional()
  @IsString()
  tower_id?: string | null;

  @ApiProperty({ example: 'Khu lưu trữ thép tấm SS400', description: 'Tên khu vực' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({ example: 'Z-ST-01', description: 'Mã khu vực' })
  @IsString()
  @IsNotEmpty()
  code: string;

  @ApiProperty({ description: 'ID loại khu vực (ZoneType)' })
  @IsString()
  @IsNotEmpty()
  zone_type_id: string;

  @ApiProperty({
    type: [String],
    description: 'Danh sách ID các node thuộc khu vực (dùng cho khu vực TOWER hoặc node mặt sàn đã tồn tại)',
  })
  @IsArray()
  @ArrayMaxSize(20000)
  @IsString({ each: true })
  node_ids: string[];

  @ApiPropertyOptional({
    type: () => [FloorZoneCellDto],
    description: 'Danh sách tọa độ (x, y) các ô mặt sàn (dùng khi zone_scope = FLOOR)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20000)
  @ValidateNested({ each: true })
  @Type(() => FloorZoneCellDto)
  floor_cells?: FloorZoneCellDto[];
}

export class SaveTowerZonesDto {
  @ApiProperty({
    type: () => [TowerZoneDto],
    description: 'Danh sách khu vực (Zones) cần lưu cho kho (gồm cả TOWER và FLOOR)',
  })
  @IsArray()
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => TowerZoneDto)
  zones: TowerZoneDto[];
}

export class TowerPositionDto {
  @ApiProperty({ example: 'M1-L-01', description: 'Tên vị trí lưu trữ (Location)' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ example: 'QR-M1-L-01', description: 'Mã QR của vị trí lưu trữ' })
  @IsOptional()
  @IsString()
  qrcode?: string;

  @ApiPropertyOptional({
    example: 'LEFT',
    description: 'Phía / nhánh của vị trí trong tháp (ví dụ: LEFT, RIGHT)',
    maxLength: 32,
  })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  side_code?: string;

  @ApiPropertyOptional({
    example: 1,
    description: 'Tầng (level) của vị trí lưu trữ (>= 1)',
    minimum: 1,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  level_number?: number;
}

export class TowerNodeConfigDto {
  @ApiPropertyOptional({ example: 'Node (1, 1)', description: 'Tên hiển thị của node', maxLength: 255 })
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @Matches(/\S/)
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({ example: 'QR-NODE-01', description: 'Mã QR gắn trên node', maxLength: 255 })
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(255)
  qrcode?: string;

  @ApiPropertyOptional({ example: 'M1-1-1', description: 'Giá trị / mã định danh bổ sung của node', maxLength: 255 })
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(255)
  value?: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['1', '0', '1', '0'],
    description: 'Mảng 4 phần tử biểu diễn hướng di chuyển [UP, RIGHT, DOWN, LEFT] với giá trị "0" hoặc "1"',
    minItems: 4,
    maxItems: 4,
  })
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @ArrayMinSize(4)
  @ArrayMaxSize(4)
  @IsIn(['0', '1'], { each: true })
  directions?: string[];

  @ApiPropertyOptional({
    example: 'LEFT',
    description: 'Phía / nhánh của vị trí (nếu node là vị trí lưu trữ trong tháp)',
    maxLength: 32,
  })
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @Matches(/\S/)
  @MaxLength(32)
  side_code?: string;

  @ApiPropertyOptional({
    example: 1,
    description: 'Tầng vật lý của node / vị trí lưu trữ (>= 1)',
    minimum: 1,
  })
  @ValidateIf((_o, v) => v !== undefined)
  @IsInt()
  @Min(1)
  level_number?: number;
}

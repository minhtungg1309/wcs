import {
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

// ==========================================
// 1. TOWER (MODULE) DTOs
// ==========================================
export class TowerItemDto {
  @IsString()
  @IsOptional()
  id?: string;

  @IsString()
  @IsNotEmpty()
  code: string;

  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsOptional()
  warehouse_id?: string;

  @IsNumber()
  @IsOptional()
  tower_order?: number;

  @IsString()
  @IsOptional()
  status?: string;

  @IsString()
  @IsOptional()
  plc_ip_address?: string;

  @IsNumber()
  @IsOptional()
  max_capacity_kg?: number;
}

export class BulkTowerDto {
  @IsArray()
  towers: TowerItemDto[];
}

// ==========================================
// 2. TOWER FLOOR DTOs
// ==========================================
export class NodeBulkItemDto {
  @IsString()
  @IsNotEmpty()
  node_id: string;

  @IsString()
  @IsOptional()
  qrcode?: string;
}

export class BulkUpdateNodeQrDto {
  @IsArray()
  items: NodeBulkItemDto[];

  @IsArray()
  @IsOptional()
  directions?: string[];

  @IsString()
  @IsOptional()
  updated_by?: string;
}

export class UpdateSingleNodeDto {
  @IsString()
  @IsOptional()
  code?: string;

  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  qrcode?: string;

  @IsArray()
  @IsOptional()
  directions?: string[];
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export const WORKFLOW_ORDER_TYPES = ['INBOUND', 'OUTBOUND'] as const;
export type WorkflowOrderType = (typeof WORKFLOW_ORDER_TYPES)[number];

export class WorkflowStepSettingItemDto {
  @ApiProperty({ description: 'ID tài khoản người duyệt', format: 'uuid' })
  @IsUUID()
  account_id: string;

  @ApiPropertyOptional({ description: 'Thứ tự bước (1, 2, 3...)', minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  step_order?: number;

  @ApiPropertyOptional({ description: 'Mô tả vai trò / cấp duyệt', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}

export class QueryWorkflowStepSettingDto {
  @ApiPropertyOptional({ description: 'ID kho (để trống = luồng chung)', format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouse_id?: string;

  @ApiPropertyOptional({
    enum: WORKFLOW_ORDER_TYPES,
    description: 'Loại phiếu (INBOUND | OUTBOUND, để trống = áp dụng chung)',
  })
  @IsOptional()
  @IsIn(WORKFLOW_ORDER_TYPES)
  order_type?: WorkflowOrderType;
}

export class SetWorkflowStepSettingDto extends QueryWorkflowStepSettingDto {
  @ApiProperty({
    type: [WorkflowStepSettingItemDto],
    description: 'Danh sách các bước duyệt mặc định theo thứ tự',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => WorkflowStepSettingItemDto)
  steps: WorkflowStepSettingItemDto[];
}

export class CreateStepSettingDto extends QueryWorkflowStepSettingDto {
  @ApiProperty({ description: 'ID tài khoản người duyệt', format: 'uuid' })
  @IsUUID()
  account_id: string;

  @ApiPropertyOptional({ description: 'Vị trí chèn bước (mặc định chèn cuối)', minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  step_order?: number;

  @ApiPropertyOptional({ description: 'Mô tả bước duyệt', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}

export class UpdateStepSettingDto {
  @ApiPropertyOptional({ description: 'ID tài khoản người duyệt mới', format: 'uuid' })
  @IsOptional()
  @IsUUID()
  account_id?: string;

  @ApiPropertyOptional({ description: 'Thứ tự bước mới (1..N)', minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  step_order?: number;

  @ApiPropertyOptional({ description: 'Mô tả bước duyệt', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;
}

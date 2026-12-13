import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { BUDGET_ITEM_PERIODS, type BudgetItemPeriod } from '../budgets.utils';

export class ListBudgetsQueryDto {
  @ApiPropertyOptional({ description: 'Include archived budgets' })
  @IsOptional()
  @IsString()
  includeArchived?: string;

  @ApiPropertyOptional({
    description: 'Optional reference date (YYYY-MM-DD)',
  })
  @IsOptional()
  @IsString()
  date?: string;
}

export class ListBudgetTransactionsQueryDto {
  @ApiPropertyOptional({
    description: 'Cursor transaction ID for pagination',
  })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({
    description: 'Page size (default 20, max 50)',
    default: 20,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class CreateBudgetDto {
  @ApiProperty({ example: 'Food & Groceries' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name: string;

  @ApiProperty({ minimum: 0.01, example: 450 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount: number;

  @ApiProperty({ enum: BUDGET_ITEM_PERIODS, example: 'monthly' })
  @IsString()
  @IsIn(BUDGET_ITEM_PERIODS)
  period: BudgetItemPeriod;

  @ApiPropertyOptional({
    description: 'Start date (YYYY-MM-DD), required when period = "once"',
    example: '2026-12-10',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  startDate?: string | null;

  @ApiPropertyOptional({
    description: 'End date (YYYY-MM-DD), required when period = "once"',
    example: '2026-12-20',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  endDate?: string | null;

  @ApiPropertyOptional({
    description:
      'Expense category slugs automatically counted toward this budget',
    type: [String],
    example: ['food', 'groceries'],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  categories?: string[];

  @ApiPropertyOptional({ example: '#fb923c' })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;

  @ApiPropertyOptional({ example: 'utensils' })
  @IsOptional()
  @IsString()
  @MaxLength(48)
  icon?: string;
}

export class UpdateBudgetDto {
  @ApiPropertyOptional({ example: 'Food & Dining' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ minimum: 0.01, example: 500 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount?: number;

  @ApiPropertyOptional({ enum: BUDGET_ITEM_PERIODS })
  @IsOptional()
  @IsString()
  @IsIn(BUDGET_ITEM_PERIODS)
  period?: BudgetItemPeriod;

  @ApiPropertyOptional({ example: '2026-12-10', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  startDate?: string | null;

  @ApiPropertyOptional({ example: '2026-12-20', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  endDate?: string | null;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  categories?: string[];

  @ApiPropertyOptional({ example: '#fb923c' })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;

  @ApiPropertyOptional({ example: 'utensils' })
  @IsOptional()
  @IsString()
  @MaxLength(48)
  icon?: string;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @ApiPropertyOptional({ description: 'Archive or restore this budget' })
  @IsOptional()
  @IsBoolean()
  archived?: boolean;
}

export class ReorderBudgetsDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @IsUUID('4', { each: true })
  budgetIds: string[];
}

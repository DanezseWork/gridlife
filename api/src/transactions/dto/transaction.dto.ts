import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class CreateTransactionDto {
  @ApiProperty({
    enum: ['income', 'expense', 'transfer'],
    example: 'expense',
  })
  @IsIn(['income', 'expense', 'transfer'])
  type: 'income' | 'expense' | 'transfer';

  @ApiProperty({ minimum: 0, example: 42.5 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @ValidateIf((o: CreateTransactionDto) => o.type !== 'expense')
  @Min(0.01)
  amount: number;

  @ApiProperty({
    description: 'Transaction date (ISO date string)',
    example: '2026-06-18',
  })
  @IsString()
  date: string;

  @ApiPropertyOptional({
    description: 'Category slug (validated against active user categories)',
    example: 'food',
  })
  @IsOptional()
  @IsString()
  @MaxLength(48)
  category?: string;

  @ApiPropertyOptional({
    description: 'Exclude one-off expense from spending budget for this period',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  excludeFromFlex?: boolean;

  @ApiPropertyOptional({
    description:
      'Mark as balance adjustment (updates wallet balance but excluded from income, expense, cash-flow, and budget totals)',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  isAdjustment?: boolean;

  @ApiPropertyOptional({
    description:
      'Optional explicit budget ID (expense only; overrides category matching)',
    example: 'budget-uuid',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  budgetId?: string | null;

  @ApiPropertyOptional({ example: 'Coffee' })
  @IsOptional()
  @IsString()
  note?: string;

  @ApiPropertyOptional({
    description: 'Required for expense and transfer',
    example: 'wallet-uuid',
  })
  @ValidateIf(
    (o: CreateTransactionDto) => o.type === 'expense' || o.type === 'transfer',
  )
  @IsString()
  fromWalletId?: string;

  @ApiPropertyOptional({
    description: 'Required for income and transfer',
    example: 'wallet-uuid',
  })
  @ValidateIf(
    (o: CreateTransactionDto) => o.type === 'income' || o.type === 'transfer',
  )
  @IsString()
  toWalletId?: string;
}

export class UpdateTransactionDto {
  @ApiPropertyOptional({
    enum: ['income', 'expense', 'transfer'],
    example: 'expense',
  })
  @IsOptional()
  @IsIn(['income', 'expense', 'transfer'])
  type?: 'income' | 'expense' | 'transfer';

  @ApiPropertyOptional({ minimum: 0, example: 45 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  amount?: number;

  @ApiPropertyOptional({
    description: 'Transaction date (YYYY-MM-DD)',
    example: '2026-06-18',
  })
  @IsOptional()
  @IsString()
  date?: string;

  @ApiPropertyOptional({
    description: 'Category slug',
    example: 'food',
  })
  @IsOptional()
  @IsString()
  @MaxLength(48)
  category?: string;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  excludeFromFlex?: boolean;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isAdjustment?: boolean;

  @ApiPropertyOptional({
    description:
      'Explicit budget ID (expense only; null clears back to category match)',
    example: 'budget-uuid',
    nullable: true,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  budgetId?: string | null;

  @ApiPropertyOptional({ example: 'Updated note', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  note?: string | null;

  @ApiPropertyOptional({ example: 'wallet-uuid', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  fromWalletId?: string | null;

  @ApiPropertyOptional({ example: 'wallet-uuid', nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  toWalletId?: string | null;
}

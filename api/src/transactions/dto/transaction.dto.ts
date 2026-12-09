import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateIf,
} from 'class-validator';

export const TRANSACTION_CATEGORIES = [
  'food',
  'transport',
  'relationship',
  'church',
  'personal',
  'treat',
  'care',
  'bills',
  'savings',
  'investment',
  'income',
  'other',
] as const;

export type TransactionCategory = (typeof TRANSACTION_CATEGORIES)[number];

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
    enum: TRANSACTION_CATEGORIES,
    example: 'food',
  })
  @IsOptional()
  @IsString()
  @IsIn(TRANSACTION_CATEGORIES)
  category?: TransactionCategory;

  @ApiPropertyOptional({
    description: 'Exclude one-off expense from half-month flex pool',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  excludeFromFlex?: boolean;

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

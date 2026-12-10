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

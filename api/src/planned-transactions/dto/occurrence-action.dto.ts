import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class ReceiveOccurrenceDto {
  @ApiPropertyOptional({
    description: 'Actual received amount (defaults to rule amount)',
    minimum: 0.01,
    example: 2400,
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount?: number;

  @ApiPropertyOptional({
    description: 'Actual received date YYYY-MM-DD (defaults to today)',
    example: '2026-06-16',
  })
  @IsOptional()
  @IsString()
  date?: string;

  @ApiPropertyOptional({
    description: 'Destination wallet ID (defaults to rule toWalletId)',
    example: 'wallet-uuid',
  })
  @IsOptional()
  @IsString()
  walletId?: string;

  @ApiPropertyOptional({
    description: 'Optional note override (defaults to rule note)',
    example: 'Bi-weekly paycheck',
  })
  @IsOptional()
  @IsString()
  note?: string;
}

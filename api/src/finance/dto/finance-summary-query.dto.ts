import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class FinanceSummaryQueryDto {
  @ApiPropertyOptional({
    description: 'Calendar month YYYY-MM (defaults to current month)',
    example: '2026-06',
  })
  @IsOptional()
  @IsString()
  month?: string;
}

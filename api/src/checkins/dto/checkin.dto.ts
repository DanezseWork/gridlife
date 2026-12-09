import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

export class CheckinDateQueryDto {
  @ApiProperty({
    description: 'Check-in date (YYYY-MM-DD)',
    example: '2026-06-18',
    pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date: string;
}

export class UpsertCheckinDto {
  @ApiPropertyOptional({ nullable: true, example: 142 })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(1)
  @Max(366)
  bibleRecapDay?: number | null;

  @ApiPropertyOptional({ nullable: true, example: 5.2 })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(500)
  runKm?: number | null;

  @ApiPropertyOptional({ nullable: true, example: 1680 })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(0)
  @Max(86400)
  runSeconds?: number | null;

  @ApiPropertyOptional({ nullable: true, example: 'SQL 3' })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  studySession?: string | null;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  floorDay?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  phoneOut?: boolean;

  @ApiPropertyOptional({ nullable: true, example: 'no spend' })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  notes?: string | null;
}

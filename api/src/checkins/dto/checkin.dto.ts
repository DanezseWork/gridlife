import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export const CHECKIN_FIELD_TYPES = [
  'integer',
  'decimal',
  'duration',
  'boolean',
  'text',
  'rating',
] as const;

export type CheckinFieldType = (typeof CHECKIN_FIELD_TYPES)[number];

export class ListCheckinFieldsQueryDto {
  @ApiPropertyOptional({ description: 'Include archived check-in fields' })
  @IsOptional()
  @IsString()
  includeArchived?: string;
}

export class CreateCheckinFieldDto {
  @ApiProperty({ example: 'Sleep hours' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  label: string;

  @ApiPropertyOptional({
    example: 'sleep_hours',
    pattern: '^[a-z0-9]+(?:_[a-z0-9]+)*$',
  })
  @IsOptional()
  @IsString()
  @MaxLength(48)
  @Matches(/^[a-z0-9]+(?:_[a-z0-9]+)*$/, {
    message: 'key must be lowercase letters, numbers, and underscores',
  })
  key?: string;

  @ApiProperty({ enum: CHECKIN_FIELD_TYPES, example: 'decimal' })
  @IsString()
  @IsIn(CHECKIN_FIELD_TYPES)
  type: CheckinFieldType;

  @ApiPropertyOptional({ nullable: true, example: 'h' })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(20)
  unit?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 0 })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber()
  min?: number | null;

  @ApiPropertyOptional({ nullable: true, example: 24 })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber()
  max?: number | null;

  @ApiPropertyOptional({ nullable: true, example: '7.5' })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(80)
  placeholder?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'run' })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(40)
  group?: string | null;
}

export class UpdateCheckinFieldDto {
  @ApiPropertyOptional({ example: 'Sleep duration' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  label?: string;

  @ApiPropertyOptional({ nullable: true, example: 'h' })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(20)
  unit?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber()
  min?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsNumber()
  max?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(80)
  placeholder?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(40)
  group?: string | null;

  @ApiPropertyOptional({ description: 'Archive or restore this field' })
  @IsOptional()
  @IsBoolean()
  archived?: boolean;
}

export class ReorderCheckinFieldsDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @IsUUID('4', { each: true })
  fieldIds: string[];
}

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
  @ApiPropertyOptional({
    description: 'Dynamic check-in field values keyed by CheckinField.key',
    example: { mood: 4, sleep_hours: 7.5 },
  })
  @IsOptional()
  @IsObject()
  values?: Record<string, unknown>;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  noSpend?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  floorDay?: boolean;

  @ApiPropertyOptional({ nullable: true, example: 'Quiet evening at home' })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(4000)
  notes?: string | null;

  // Legacy transition fields (kept for expand-window backwards compatibility)
  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(1)
  @Max(366)
  bibleRecapDay?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(500)
  runKm?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(0)
  @Max(86400)
  runSeconds?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  studySession?: string | null;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  phoneOut?: boolean;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export const STUDY_SESSION_KINDS = [
  'build',
  'rebuild',
  'explain',
  'checkpoint',
] as const;
export type StudySessionKind = (typeof STUDY_SESSION_KINDS)[number];

export class CreateStudyPlanDto {
  @ApiProperty({ example: 'SQL & Query Tuning' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title: string;

  @ApiPropertyOptional({
    example: 'Write and optimize complex Postgres queries',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  goal?: string;

  @ApiPropertyOptional({ nullable: true, example: '2027-03-01' })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  targetDate?: string | null;

  @ApiPropertyOptional({ example: '#00ffff' })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;

  @ApiPropertyOptional({ example: 'graduation-cap' })
  @IsOptional()
  @IsString()
  icon?: string;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  linkedHabitId?: string | null;
}

export class UpdateStudyPlanDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  goal?: string;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  targetDate?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  icon?: string;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  linkedHabitId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  archive?: boolean;
}

export class CreateStudyPhaseDto {
  @ApiProperty({ example: 'Joins & Aggregations' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  order?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  endsWithCheckpoint?: boolean;
}

export class UpdateStudyPhaseDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  order?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  endsWithCheckpoint?: boolean;
}

export class CreateStudySessionDto {
  @ApiProperty({ example: 'Build a window-function leaderboard query' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiProperty({ enum: STUDY_SESSION_KINDS, example: 'build' })
  @IsString()
  @IsIn(STUDY_SESSION_KINDS)
  kind: StudySessionKind;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(4000)
  details?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  order?: number;
}

export class UpdateStudySessionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ enum: STUDY_SESSION_KINDS })
  @IsOptional()
  @IsString()
  @IsIn(STUDY_SESSION_KINDS)
  kind?: StudySessionKind;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(4000)
  details?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(4000)
  notes?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  order?: number;
}

export class CompleteStudySessionDto {
  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  @MaxLength(4000)
  notes?: string | null;
}

export class CreateDeckDto {
  @ApiProperty({ example: 'Postgres SQL' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title: string;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  planId?: string | null;

  @ApiPropertyOptional({ default: 10 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(500)
  newPerDay?: number;
}

export class UpdateDeckDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsString()
  planId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(500)
  newPerDay?: number;
}

export class CreateCardDto {
  @ApiProperty({
    example: 'What is the difference between `WHERE` and `HAVING`?',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(10000)
  front: string;

  @ApiProperty({
    example:
      '`WHERE` filters rows before grouping; `HAVING` filters groups after `GROUP BY`.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(10000)
  back: string;

  @ApiPropertyOptional({ type: [String], example: ['sql', 'aggregation'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  tags?: string[];
}

export class UpdateCardDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(10000)
  front?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(10000)
  back?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  tags?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  suspended?: boolean;
}

export class ReviewCardDto {
  @ApiProperty({ description: '1=Again, 2=Hard, 3=Good, 4=Easy', example: 3 })
  @IsInt()
  @IsIn([1, 2, 3, 4])
  rating: 1 | 2 | 3 | 4;
}

export class ImportCardsDto {
  @ApiProperty({
    description: 'Anki Notes in Plain Text (.txt/.tsv) or CSV content',
  })
  @IsString()
  @IsNotEmpty()
  content: string;

  @ApiPropertyOptional({ enum: ['txt', 'csv'] })
  @IsOptional()
  @IsIn(['txt', 'csv'])
  format?: 'txt' | 'csv';
}

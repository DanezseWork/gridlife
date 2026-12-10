import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export class ListAreasQueryDto {
  @ApiPropertyOptional({ description: 'Include archived task areas' })
  @IsOptional()
  @IsString()
  includeArchived?: string;
}

export class CreateAreaDto {
  @ApiProperty({ example: 'Work' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name: string;

  @ApiPropertyOptional({
    example: 'work',
    pattern: '^[a-z0-9]+(?:_[a-z0-9]+)*$',
  })
  @IsOptional()
  @IsString()
  @MaxLength(48)
  @Matches(/^[a-z0-9]+(?:_[a-z0-9]+)*$/, {
    message: 'slug must be lowercase letters, numbers, and underscores',
  })
  slug?: string;

  @ApiPropertyOptional({ example: '#60a5fa' })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;
}

export class UpdateAreaDto {
  @ApiPropertyOptional({ example: 'Work & Projects' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({ example: '#60a5fa' })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;

  @ApiPropertyOptional({ description: 'Archive or restore this area' })
  @IsOptional()
  @IsBoolean()
  archived?: boolean;
}

export class ReorderAreasDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @IsUUID('4', { each: true })
  areaIds: string[];
}

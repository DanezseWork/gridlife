import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export const CATEGORY_KINDS = ['expense', 'income', 'both'] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];

export class ListCategoriesQueryDto {
  @ApiPropertyOptional({ description: 'Include archived categories' })
  @IsOptional()
  @IsString()
  includeArchived?: string;
}

export class CreateCategoryDto {
  @ApiProperty({ example: 'Groceries' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name: string;

  @ApiPropertyOptional({
    example: 'groceries',
    pattern: '^[a-z0-9]+(?:_[a-z0-9]+)*$',
  })
  @IsOptional()
  @IsString()
  @MaxLength(48)
  @Matches(/^[a-z0-9]+(?:_[a-z0-9]+)*$/, {
    message: 'slug must be lowercase letters, numbers, and underscores',
  })
  slug?: string;

  @ApiPropertyOptional({ enum: CATEGORY_KINDS, default: 'expense' })
  @IsOptional()
  @IsString()
  @IsIn(CATEGORY_KINDS)
  kind?: CategoryKind;

  @ApiPropertyOptional({ example: '#84cc16' })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;

  @ApiPropertyOptional({ example: 'shopping-bag' })
  @IsOptional()
  @IsString()
  @MaxLength(48)
  icon?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  countsTowardBudget?: boolean;
}

export class UpdateCategoryDto {
  @ApiPropertyOptional({ example: 'Groceries & Market' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({ enum: CATEGORY_KINDS })
  @IsOptional()
  @IsString()
  @IsIn(CATEGORY_KINDS)
  kind?: CategoryKind;

  @ApiPropertyOptional({ example: '#84cc16' })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  color?: string;

  @ApiPropertyOptional({ example: 'shopping-bag' })
  @IsOptional()
  @IsString()
  @MaxLength(48)
  icon?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  countsTowardBudget?: boolean;

  @ApiPropertyOptional({ description: 'Archive or restore this category' })
  @IsOptional()
  @IsBoolean()
  archived?: boolean;
}

export class ReorderCategoriesDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @IsUUID('4', { each: true })
  categoryIds: string[];
}

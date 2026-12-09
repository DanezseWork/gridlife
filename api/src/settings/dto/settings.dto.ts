import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  registerDecorator,
  ValidateIf,
  type ValidationOptions,
} from 'class-validator';

const ALLOWED_CURRENCIES = [
  'PHP',
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'AUD',
  'CAD',
  'SGD',
  'INR',
  'CNY',
  'KRW',
  'THB',
  'MYR',
  'IDR',
  'VND',
  'HKD',
  'NZD',
  'CHF',
] as const;

function IsIanaTimezone(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isIanaTimezone',
      target: object.constructor,
      propertyName,
      options: {
        message: 'timezone must be a valid IANA timezone name',
        ...validationOptions,
      },
      validator: {
        validate(value: unknown) {
          if (typeof value !== 'string' || !value.trim()) return false;
          try {
            Intl.DateTimeFormat(undefined, { timeZone: value.trim() });
            return true;
          } catch {
            return false;
          }
        },
      },
    });
  };
}

function IsPaydaysArray(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isPaydaysArray',
      target: object.constructor,
      propertyName,
      options: {
        message:
          'paydays must be a non-empty array of day numbers (1-31) or "last"',
        ...validationOptions,
      },
      validator: {
        validate(value: unknown) {
          if (!Array.isArray(value) || value.length < 1 || value.length > 4) {
            return false;
          }
          return value.every(
            (item) =>
              item === 'last' ||
              (typeof item === 'number' &&
                Number.isInteger(item) &&
                item >= 1 &&
                item <= 31),
          );
        },
      },
    });
  };
}

export class UpdateSettingsDto {
  @ApiPropertyOptional({
    description: 'App base theme color (hex)',
    example: '#000000',
    pattern: '^#[0-9a-fA-F]{6}$',
  })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  baseColor?: string;

  @ApiPropertyOptional({
    description: 'App accent color (hex)',
    example: '#ffffff',
    pattern: '^#[0-9a-fA-F]{6}$',
  })
  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-fA-F]{6}$/)
  accentColor?: string;

  @ApiPropertyOptional({
    enum: ALLOWED_CURRENCIES,
    description: 'Default display currency',
    example: 'PHP',
  })
  @IsOptional()
  @IsString()
  @IsIn(ALLOWED_CURRENCIES)
  currency?: string;

  @ApiPropertyOptional({
    description: 'IANA timezone identifier',
    example: 'UTC',
  })
  @IsOptional()
  @IsIanaTimezone()
  timezone?: string;

  @ApiPropertyOptional({
    description: 'Flex spending target per half-month (nullable)',
    nullable: true,
    example: 10000,
  })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  flexTargetPerHalf?: number | null;

  @ApiPropertyOptional({
    description: 'Monthly payday markers (day numbers 1-31 or "last")',
    example: [15, 'last'],
  })
  @IsOptional()
  @IsPaydaysArray()
  paydays?: Array<number | 'last'>;

  @ApiPropertyOptional({
    description: 'Minimum savings balance floor (nullable)',
    nullable: true,
    example: 50000,
  })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  savingsFloor?: number | null;

  @ApiPropertyOptional({
    description: 'Target study sessions per week (nullable)',
    nullable: true,
    example: 4,
  })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(0)
  @Max(50)
  studySessionsPerWeek?: number | null;

  @ApiPropertyOptional({
    description: 'Default wallet name for quick spend logging (nullable)',
    nullable: true,
    example: 'Cash',
  })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  defaultSpendWallet?: string | null;
}

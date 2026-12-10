import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  registerDecorator,
  ValidateIf,
  type ValidationOptions,
} from 'class-validator';
import {
  BUDGET_PERIODS,
  type BudgetPeriod,
  isDayOfMonthMarker,
  isValidIsoDateKey,
  type PeriodAnchors,
} from '../../common/budget-period.utils';

export const ALLOWED_CURRENCIES = [
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'AUD',
  'CAD',
  'SGD',
  'CHF',
  'PHP',
  'INR',
  'CNY',
  'KRW',
  'THB',
  'MYR',
  'IDR',
  'VND',
  'HKD',
  'NZD',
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
          return value.every(isDayOfMonthMarker);
        },
      },
    });
  };
}

function IsPeriodAnchorsShape(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isPeriodAnchorsShape',
      target: object.constructor,
      propertyName,
      options: {
        message:
          'periodAnchors must be a day array ([1..31|"last"]), {"anchor":"YYYY-MM-DD"}, or {"weekStart":0..6}',
        ...validationOptions,
      },
      validator: {
        validate(value: unknown) {
          if (Array.isArray(value)) {
            return value.length <= 4 && value.every(isDayOfMonthMarker);
          }
          if (typeof value === 'object' && value !== null) {
            const obj = value as Record<string, unknown>;
            if ('anchor' in obj) {
              return isValidIsoDateKey(obj.anchor);
            }
            if ('weekStart' in obj) {
              return (
                typeof obj.weekStart === 'number' &&
                Number.isInteger(obj.weekStart) &&
                obj.weekStart >= 0 &&
                obj.weekStart <= 6
              );
            }
            return Object.keys(obj).length === 0;
          }
          return false;
        },
      },
    });
  };
}

export class UpdateSettingsDto {
  @ApiPropertyOptional({
    description: 'Owner display name (nullable)',
    nullable: true,
    example: 'Alex',
  })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(80)
  name?: string | null;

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
    example: 'USD',
  })
  @IsOptional()
  @IsString()
  @IsIn(ALLOWED_CURRENCIES)
  currency?: string;

  @ApiPropertyOptional({
    description: 'IANA timezone identifier',
    example: 'Europe/Berlin',
  })
  @IsOptional()
  @IsIanaTimezone()
  timezone?: string;

  @ApiPropertyOptional({
    enum: BUDGET_PERIODS,
    description: 'Spending budget period cadence',
    example: 'monthly',
  })
  @IsOptional()
  @IsString()
  @IsIn(BUDGET_PERIODS)
  budgetPeriod?: BudgetPeriod;

  @ApiPropertyOptional({
    description:
      'Period boundary anchors ([d], [d1, d2], {"anchor":"YYYY-MM-DD"}, or {"weekStart":0..6})',
    example: [1],
  })
  @IsOptional()
  @IsPeriodAnchorsShape()
  periodAnchors?: PeriodAnchors;

  @ApiPropertyOptional({
    description: 'Spending budget target per period (nullable)',
    nullable: true,
    example: 1200,
  })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  budgetTarget?: number | null;

  @ApiPropertyOptional({
    description: 'Label for streak-protecting rest/floor days',
    example: 'Rest day',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  floorDayLabel?: string;

  @ApiPropertyOptional({
    description: 'Mark first-run onboarding complete',
  })
  @IsOptional()
  @IsBoolean()
  completeOnboarding?: boolean;

  // Legacy transition fields (kept until contract PR)
  @ApiPropertyOptional({
    description: 'Legacy flex spending target per half-month (nullable)',
    nullable: true,
  })
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  flexTargetPerHalf?: number | null;

  @ApiPropertyOptional({
    description: 'Legacy monthly payday markers (day numbers 1-31 or "last")',
    example: [15, 'last'],
  })
  @IsOptional()
  @IsPaydaysArray()
  paydays?: Array<number | 'last'>;

  @ApiPropertyOptional({
    description: 'Minimum savings balance floor (nullable)',
    nullable: true,
    example: 10000,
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

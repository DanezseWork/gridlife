import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, type UserSettings } from '@prisma/client';
import {
  type BudgetPeriod,
  defaultAnchorsForPeriod,
  validatePeriodAnchors,
} from '../common/budget-period.utils';
import { todayDateKey } from '../common/date.utils';
import { PrismaService } from '../prisma.service';
import { UpdateSettingsDto } from './dto/settings.dto';

export function serializeUserSettings(settings: UserSettings) {
  return {
    ...settings,
    budgetTarget: settings.budgetTarget
      ? settings.budgetTarget.toString()
      : null,
    onboardedAt: settings.onboardedAt
      ? settings.onboardedAt.toISOString()
      : null,
    savingsFloor: settings.savingsFloor
      ? settings.savingsFloor.toString()
      : null,
  };
}

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async update(userId: string, dto: UpdateSettingsDto) {
    const budgetTarget =
      dto.budgetTarget === undefined
        ? undefined
        : dto.budgetTarget === null
          ? null
          : new Prisma.Decimal(dto.budgetTarget);

    const savingsFloor =
      dto.savingsFloor === undefined
        ? undefined
        : dto.savingsFloor === null
          ? null
          : new Prisma.Decimal(dto.savingsFloor);

    const defaultSpendWallet =
      dto.defaultSpendWallet === undefined
        ? undefined
        : dto.defaultSpendWallet?.trim() || null;

    const floorDayLabel =
      dto.floorDayLabel === undefined
        ? undefined
        : dto.floorDayLabel.trim() || 'Rest day';

    return this.prisma.$transaction(async (prisma) => {
      if (dto.name !== undefined) {
        await prisma.user.update({
          where: { id: userId },
          data: { name: dto.name?.trim() || null },
        });
      }

      const existing = await prisma.userSettings.findUnique({
        where: { userId },
      });

      const effectivePeriod: BudgetPeriod =
        dto.budgetPeriod ??
        (existing?.budgetPeriod as BudgetPeriod | undefined) ??
        'monthly';

      let nextAnchors: Prisma.InputJsonValue | undefined;
      if (dto.periodAnchors !== undefined) {
        nextAnchors = dto.periodAnchors;
      } else if (
        dto.budgetPeriod !== undefined &&
        dto.budgetPeriod !== existing?.budgetPeriod
      ) {
        nextAnchors = defaultAnchorsForPeriod(dto.budgetPeriod, todayDateKey());
      }

      if (nextAnchors !== undefined || dto.budgetPeriod !== undefined) {
        const anchorsToValidate =
          nextAnchors !== undefined
            ? nextAnchors
            : (existing?.periodAnchors ??
              defaultAnchorsForPeriod(effectivePeriod, todayDateKey()));
        const check = validatePeriodAnchors(effectivePeriod, anchorsToValidate);
        if (!check.valid) {
          throw new BadRequestException(
            check.message ?? 'Invalid periodAnchors',
          );
        }
      }

      const settings = await prisma.userSettings.upsert({
        where: { userId },
        update: {
          ...(dto.baseColor !== undefined && { baseColor: dto.baseColor }),
          ...(dto.accentColor !== undefined && {
            accentColor: dto.accentColor,
          }),
          ...(dto.currency !== undefined && { currency: dto.currency }),
          ...(dto.timezone !== undefined && { timezone: dto.timezone.trim() }),
          ...(dto.budgetPeriod !== undefined && {
            budgetPeriod: effectivePeriod,
          }),
          ...(nextAnchors !== undefined && { periodAnchors: nextAnchors }),
          ...(budgetTarget !== undefined && { budgetTarget }),
          ...(floorDayLabel !== undefined && { floorDayLabel }),
          ...(dto.completeOnboarding === true &&
            !existing?.onboardedAt && { onboardedAt: new Date() }),
          ...(savingsFloor !== undefined && { savingsFloor }),
          ...(dto.studySessionsPerWeek !== undefined && {
            studySessionsPerWeek: dto.studySessionsPerWeek,
          }),
          ...(defaultSpendWallet !== undefined && { defaultSpendWallet }),
        },
        create: {
          userId,
          baseColor: dto.baseColor ?? '#000000',
          accentColor: dto.accentColor ?? '#ffffff',
          currency: dto.currency ?? 'USD',
          timezone: dto.timezone?.trim() ?? 'UTC',
          budgetPeriod: effectivePeriod,
          periodAnchors:
            nextAnchors ??
            (defaultAnchorsForPeriod(
              effectivePeriod,
              todayDateKey(),
            ) as Prisma.InputJsonValue),
          budgetTarget: budgetTarget ?? null,
          floorDayLabel: floorDayLabel ?? 'Rest day',
          onboardedAt: dto.completeOnboarding ? new Date() : null,
          savingsFloor: savingsFloor ?? null,
          studySessionsPerWeek: dto.studySessionsPerWeek ?? null,
          defaultSpendWallet: defaultSpendWallet ?? null,
        },
      });

      return serializeUserSettings(settings);
    });
  }
}

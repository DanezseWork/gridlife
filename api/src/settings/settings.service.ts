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
    flexTargetPerHalf: settings.flexTargetPerHalf
      ? settings.flexTargetPerHalf.toString()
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
    const budgetTargetRaw =
      dto.budgetTarget !== undefined ? dto.budgetTarget : dto.flexTargetPerHalf;

    const budgetTarget =
      budgetTargetRaw === undefined
        ? undefined
        : budgetTargetRaw === null
          ? null
          : new Prisma.Decimal(budgetTargetRaw);

    const flexTarget =
      dto.flexTargetPerHalf !== undefined
        ? dto.flexTargetPerHalf === null
          ? null
          : new Prisma.Decimal(dto.flexTargetPerHalf)
        : budgetTarget;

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
        (dto.paydays !== undefined
          ? 'semi_monthly'
          : ((existing?.budgetPeriod as BudgetPeriod | undefined) ??
            'monthly'));

      let nextAnchors: Prisma.InputJsonValue | undefined;
      if (dto.periodAnchors !== undefined) {
        nextAnchors = dto.periodAnchors;
      } else if (dto.paydays !== undefined) {
        nextAnchors = dto.paydays;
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

      // Dual-write legacy paydays column when period is semi_monthly
      const nextPaydays: Prisma.InputJsonValue | undefined =
        dto.paydays !== undefined
          ? dto.paydays
          : effectivePeriod === 'semi_monthly' && Array.isArray(nextAnchors)
            ? nextAnchors
            : undefined;

      const settings = await prisma.userSettings.upsert({
        where: { userId },
        update: {
          ...(dto.baseColor !== undefined && { baseColor: dto.baseColor }),
          ...(dto.accentColor !== undefined && {
            accentColor: dto.accentColor,
          }),
          ...(dto.currency !== undefined && { currency: dto.currency }),
          ...(dto.timezone !== undefined && { timezone: dto.timezone.trim() }),
          ...((dto.budgetPeriod !== undefined || dto.paydays !== undefined) && {
            budgetPeriod: effectivePeriod,
          }),
          ...(nextAnchors !== undefined && { periodAnchors: nextAnchors }),
          ...(budgetTarget !== undefined && { budgetTarget }),
          ...(floorDayLabel !== undefined && { floorDayLabel }),
          ...(dto.completeOnboarding === true &&
            !existing?.onboardedAt && { onboardedAt: new Date() }),
          ...(flexTarget !== undefined && { flexTargetPerHalf: flexTarget }),
          ...(nextPaydays !== undefined && { paydays: nextPaydays }),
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
          flexTargetPerHalf: flexTarget ?? null,
          paydays: nextPaydays ?? [15, 'last'],
          savingsFloor: savingsFloor ?? null,
          studySessionsPerWeek: dto.studySessionsPerWeek ?? null,
          defaultSpendWallet: defaultSpendWallet ?? null,
        },
      });

      return serializeUserSettings(settings);
    });
  }
}

import { Injectable } from '@nestjs/common';
import { Prisma, type UserSettings } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { UpdateSettingsDto } from './dto/settings.dto';

export function serializeUserSettings(settings: UserSettings) {
  return {
    ...settings,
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
    const flexTarget =
      dto.flexTargetPerHalf === undefined
        ? undefined
        : dto.flexTargetPerHalf === null
          ? null
          : new Prisma.Decimal(dto.flexTargetPerHalf);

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

    return this.prisma.$transaction(async (prisma) => {
      const settings = await prisma.userSettings.upsert({
        where: { userId },
        update: {
          ...(dto.baseColor !== undefined && { baseColor: dto.baseColor }),
          ...(dto.accentColor !== undefined && {
            accentColor: dto.accentColor,
          }),
          ...(dto.currency !== undefined && { currency: dto.currency }),
          ...(dto.timezone !== undefined && { timezone: dto.timezone.trim() }),
          ...(flexTarget !== undefined && { flexTargetPerHalf: flexTarget }),
          ...(dto.paydays !== undefined && { paydays: dto.paydays }),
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
          currency: dto.currency ?? 'PHP',
          timezone: dto.timezone?.trim() ?? 'UTC',
          flexTargetPerHalf: flexTarget ?? null,
          paydays: dto.paydays ?? [15, 'last'],
          savingsFloor: savingsFloor ?? null,
          studySessionsPerWeek: dto.studySessionsPerWeek ?? null,
          defaultSpendWallet: defaultSpendWallet ?? null,
        },
      });

      return serializeUserSettings(settings);
    });
  }
}

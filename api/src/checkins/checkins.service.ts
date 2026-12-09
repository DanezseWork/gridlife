import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, type DailyCheckin } from '@prisma/client';
import {
  formatDateKeyUtc,
  isLoggableHabitDateKey,
  parseDateKey,
} from '../common/date.utils';
import { PrismaService } from '../prisma.service';
import {
  dayBoundsUtcForTimezone,
  normalizeTimezone,
} from '../study/study-timezone.utils';
import { UpsertCheckinDto } from './dto/checkin.dto';

@Injectable()
export class CheckinsService {
  constructor(private readonly prisma: PrismaService) {}

  private async getFinishedStudySessionTitlesForDate(
    userId: string,
    dateKey: string,
  ): Promise<string[]> {
    const settings = await this.prisma.userSettings.findUnique({
      where: { userId },
      select: { timezone: true },
    });
    const timezone = normalizeTimezone(settings?.timezone);
    const { startUtc, endUtc } = dayBoundsUtcForTimezone(dateKey, timezone);

    const attempts = await this.prisma.studySessionAttempt.findMany({
      where: {
        status: 'finished',
        finishedAt: { gte: startUtc, lte: endUtc },
        session: { phase: { plan: { userId } } },
      },
      orderBy: { finishedAt: 'asc' },
      select: {
        session: { select: { title: true } },
      },
    });

    return Array.from(new Set(attempts.map((a) => a.session.title)));
  }

  async findForDate(userId: string, dateKey: string) {
    const date = parseDateKey(dateKey);
    const [checkin, txCount, completedStudySessions] = await Promise.all([
      this.prisma.dailyCheckin.findUnique({
        where: { userId_date: { userId, date } },
      }),
      this.prisma.transaction.count({
        where: { userId, date },
      }),
      this.getFinishedStudySessionTitlesForDate(userId, dateKey),
    ]);

    const spendingLogged =
      txCount > 0 || /no spend/i.test(checkin?.notes ?? '');

    return {
      date: dateKey,
      checkin: checkin ? this.serialize(checkin) : null,
      spendingLogged,
      completedStudySessions,
    };
  }

  async upsertForDate(userId: string, dateKey: string, dto: UpsertCheckinDto) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      throw new BadRequestException('Invalid date format');
    }

    if (!isLoggableHabitDateKey(dateKey)) {
      throw new BadRequestException(
        'Daily check-in can only be edited for today or yesterday',
      );
    }

    const date = parseDateKey(dateKey);
    const runKm =
      dto.runKm === undefined
        ? undefined
        : dto.runKm === null
          ? null
          : new Prisma.Decimal(dto.runKm);
    const studySession =
      dto.studySession === undefined
        ? undefined
        : dto.studySession?.trim() || null;
    const notes =
      dto.notes === undefined ? undefined : dto.notes?.trim() || null;

    const [checkin, txCount, completedStudySessions] = await Promise.all([
      this.prisma.dailyCheckin.upsert({
        where: { userId_date: { userId, date } },
        update: {
          ...(dto.bibleRecapDay !== undefined && {
            bibleRecapDay: dto.bibleRecapDay,
          }),
          ...(runKm !== undefined && { runKm }),
          ...(dto.runSeconds !== undefined && { runSeconds: dto.runSeconds }),
          ...(studySession !== undefined && { studySession }),
          ...(dto.floorDay !== undefined && { floorDay: dto.floorDay }),
          ...(dto.phoneOut !== undefined && { phoneOut: dto.phoneOut }),
          ...(notes !== undefined && { notes }),
        },
        create: {
          userId,
          date,
          bibleRecapDay: dto.bibleRecapDay ?? null,
          runKm: runKm ?? null,
          runSeconds: dto.runSeconds ?? null,
          studySession: studySession ?? null,
          floorDay: dto.floorDay ?? false,
          phoneOut: dto.phoneOut ?? false,
          notes: notes ?? null,
        },
      }),
      this.prisma.transaction.count({
        where: { userId, date },
      }),
      this.getFinishedStudySessionTitlesForDate(userId, dateKey),
    ]);

    const spendingLogged = txCount > 0 || /no spend/i.test(checkin.notes ?? '');

    return {
      date: dateKey,
      checkin: this.serialize(checkin),
      spendingLogged,
      completedStudySessions,
    };
  }

  private serialize(checkin: DailyCheckin) {
    return {
      id: checkin.id,
      date: formatDateKeyUtc(checkin.date),
      bibleRecapDay: checkin.bibleRecapDay,
      runKm: checkin.runKm ? checkin.runKm.toString() : null,
      runSeconds: checkin.runSeconds,
      studySession: checkin.studySession,
      floorDay: checkin.floorDay,
      phoneOut: checkin.phoneOut,
      notes: checkin.notes,
    };
  }
}

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type CheckinField, type DailyCheckin } from '@prisma/client';
import {
  formatDateKeyUtc,
  isLoggableHabitDateKey,
  parseDateKey,
} from '../common/date.utils';
import { slugifyIdentifier } from '../common/defaults';
import { PrismaService } from '../prisma.service';
import {
  dayBoundsUtcForTimezone,
  normalizeTimezone,
} from '../study/study-timezone.utils';
import {
  CreateCheckinFieldDto,
  ReorderCheckinFieldsDto,
  UpdateCheckinFieldDto,
  UpsertCheckinDto,
} from './dto/checkin.dto';

const RESERVED_CHECKIN_KEYS = new Set([
  'fields',
  'floor_day',
  'floorday',
  'no_spend',
  'nospend',
  'notes',
  'habits',
  'done',
  'spend',
]);

export function validateCheckinFieldValue(
  field: Pick<CheckinField, 'key' | 'type' | 'min' | 'max'>,
  rawValue: unknown,
): number | boolean | string | null {
  if (rawValue === null || rawValue === undefined) {
    return null;
  }

  if (field.type === 'text') {
    if (typeof rawValue !== 'string') {
      throw new BadRequestException(
        `Check-in field "${field.key}" expects text`,
      );
    }
    const trimmed = rawValue.trim();
    if (!trimmed) return null;
    if (trimmed.length > 2000) {
      throw new BadRequestException(
        `Check-in field "${field.key}" exceeds 2000 characters`,
      );
    }
    return trimmed;
  }

  if (field.type === 'boolean') {
    if (typeof rawValue !== 'boolean') {
      throw new BadRequestException(
        `Check-in field "${field.key}" expects a boolean`,
      );
    }
    return rawValue;
  }

  if (field.type === 'integer') {
    if (
      typeof rawValue !== 'number' ||
      !Number.isFinite(rawValue) ||
      !Number.isInteger(rawValue)
    ) {
      throw new BadRequestException(
        `Check-in field "${field.key}" expects an integer`,
      );
    }
    if (field.min !== null && rawValue < field.min) {
      throw new BadRequestException(
        `Check-in field "${field.key}" must be >= ${field.min}`,
      );
    }
    if (field.max !== null && rawValue > field.max) {
      throw new BadRequestException(
        `Check-in field "${field.key}" must be <= ${field.max}`,
      );
    }
    return rawValue;
  }

  if (field.type === 'rating') {
    if (
      typeof rawValue !== 'number' ||
      !Number.isFinite(rawValue) ||
      !Number.isInteger(rawValue)
    ) {
      throw new BadRequestException(
        `Check-in field "${field.key}" expects an integer rating`,
      );
    }
    const min = field.min ?? 1;
    const max = field.max ?? 5;
    if (rawValue < min || rawValue > max) {
      throw new BadRequestException(
        `Check-in field "${field.key}" rating must be between ${min} and ${max}`,
      );
    }
    return rawValue;
  }

  if (field.type === 'decimal') {
    if (typeof rawValue !== 'number' || !Number.isFinite(rawValue)) {
      throw new BadRequestException(
        `Check-in field "${field.key}" expects a number`,
      );
    }
    const rounded = Math.round(rawValue * 10000) / 10000;
    if (field.min !== null && rounded < field.min) {
      throw new BadRequestException(
        `Check-in field "${field.key}" must be >= ${field.min}`,
      );
    }
    if (field.max !== null && rounded > field.max) {
      throw new BadRequestException(
        `Check-in field "${field.key}" must be <= ${field.max}`,
      );
    }
    return rounded;
  }

  if (field.type === 'duration') {
    let seconds: number;
    if (typeof rawValue === 'number') {
      if (!Number.isFinite(rawValue) || !Number.isInteger(rawValue)) {
        throw new BadRequestException(
          `Check-in field "${field.key}" duration must be integer seconds or mm:ss`,
        );
      }
      seconds = rawValue;
    } else if (typeof rawValue === 'string') {
      const trimmed = rawValue.trim();
      if (!trimmed) return null;
      if (/^\d+:[0-5]\d$/.test(trimmed)) {
        const [m, s] = trimmed.split(':').map(Number);
        seconds = m * 60 + s;
      } else if (/^\d+:[0-5]\d:[0-5]\d$/.test(trimmed)) {
        const [h, m, s] = trimmed.split(':').map(Number);
        seconds = h * 3600 + m * 60 + s;
      } else {
        throw new BadRequestException(
          `Check-in field "${field.key}" duration must be integer seconds, mm:ss, or h:mm:ss`,
        );
      }
    } else {
      throw new BadRequestException(
        `Check-in field "${field.key}" duration must be integer seconds or mm:ss`,
      );
    }

    const min = field.min ?? 0;
    if (seconds < min) {
      throw new BadRequestException(
        `Check-in field "${field.key}" duration must be >= ${min}`,
      );
    }
    if (field.max !== null && seconds > field.max) {
      throw new BadRequestException(
        `Check-in field "${field.key}" duration must be <= ${field.max}`,
      );
    }
    return seconds;
  }

  throw new BadRequestException(
    `Unsupported check-in field type "${field.type}"`,
  );
}

@Injectable()
export class CheckinsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAllFields(userId: string, includeArchived = false) {
    return this.prisma.checkinField.findMany({
      where: {
        userId,
        ...(includeArchived ? {} : { archivedAt: null }),
      },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async createField(userId: string, dto: CreateCheckinFieldDto) {
    const label = dto.label.trim();
    const key = dto.key
      ? dto.key.trim().toLowerCase()
      : slugifyIdentifier(label);
    if (!key) {
      throw new BadRequestException(
        'Field label must contain at least one letter or number',
      );
    }
    if (RESERVED_CHECKIN_KEYS.has(key)) {
      throw new BadRequestException(
        `Field key "${key}" is reserved by the check-in interface`,
      );
    }
    if (
      dto.min !== undefined &&
      dto.min !== null &&
      dto.max !== undefined &&
      dto.max !== null &&
      dto.min > dto.max
    ) {
      throw new BadRequestException('min cannot be greater than max');
    }

    const existing = await this.prisma.checkinField.findUnique({
      where: { userId_key: { userId, key } },
    });

    const min =
      dto.min !== undefined ? dto.min : dto.type === 'rating' ? 1 : null;
    const max =
      dto.max !== undefined ? dto.max : dto.type === 'rating' ? 5 : null;

    if (existing) {
      if (existing.archivedAt === null) {
        throw new BadRequestException(`Check-in field "${key}" already exists`);
      }
      if (existing.type !== dto.type) {
        throw new BadRequestException(
          `Archived field "${key}" has type "${existing.type}" and cannot be recreated as "${dto.type}"`,
        );
      }
      return this.prisma.checkinField.update({
        where: { id: existing.id },
        data: {
          label,
          unit: dto.unit?.trim() || null,
          min,
          max,
          placeholder: dto.placeholder?.trim() || null,
          group: dto.group?.trim() || null,
          archivedAt: null,
        },
      });
    }

    const agg = await this.prisma.checkinField.aggregate({
      where: { userId },
      _max: { sortOrder: true },
    });
    const sortOrder = (agg._max.sortOrder ?? -1) + 1;

    return this.prisma.checkinField.create({
      data: {
        userId,
        key,
        label,
        type: dto.type,
        unit: dto.unit?.trim() || null,
        min,
        max,
        placeholder: dto.placeholder?.trim() || null,
        group: dto.group?.trim() || null,
        sortOrder,
      },
    });
  }

  async updateField(
    userId: string,
    fieldId: string,
    dto: UpdateCheckinFieldDto,
  ) {
    const field = await this.ensureFieldOwnership(userId, fieldId);

    const nextMin = dto.min !== undefined ? dto.min : field.min;
    const nextMax = dto.max !== undefined ? dto.max : field.max;
    if (nextMin !== null && nextMax !== null && nextMin > nextMax) {
      throw new BadRequestException('min cannot be greater than max');
    }

    return this.prisma.checkinField.update({
      where: { id: field.id },
      data: {
        ...(dto.label !== undefined && { label: dto.label.trim() }),
        ...(dto.unit !== undefined && { unit: dto.unit?.trim() || null }),
        ...(dto.min !== undefined && { min: dto.min }),
        ...(dto.max !== undefined && { max: dto.max }),
        ...(dto.placeholder !== undefined && {
          placeholder: dto.placeholder?.trim() || null,
        }),
        ...(dto.group !== undefined && { group: dto.group?.trim() || null }),
        ...(dto.archived !== undefined && {
          archivedAt: dto.archived ? (field.archivedAt ?? new Date()) : null,
        }),
      },
    });
  }

  async reorderFields(userId: string, dto: ReorderCheckinFieldsDto) {
    const fields = await this.prisma.checkinField.findMany({
      where: { userId },
      select: { id: true },
    });
    const ownedIds = new Set(fields.map((f) => f.id));
    for (const id of dto.fieldIds) {
      if (!ownedIds.has(id)) {
        throw new BadRequestException(`Unknown check-in field id "${id}"`);
      }
    }

    await this.prisma.$transaction(
      dto.fieldIds.map((id, index) =>
        this.prisma.checkinField.update({
          where: { id },
          data: { sortOrder: index },
        }),
      ),
    );

    return this.findAllFields(userId, true);
  }

  async removeField(userId: string, fieldId: string) {
    const field = await this.ensureFieldOwnership(userId, fieldId);

    const checkins = await this.prisma.dailyCheckin.findMany({
      where: { userId },
      select: {
        values: true,
        bibleRecapDay: true,
        runKm: true,
        runSeconds: true,
        studySession: true,
        phoneOut: true,
      },
    });

    const hasData = checkins.some((row) => {
      if (
        row.values &&
        typeof row.values === 'object' &&
        !Array.isArray(row.values) &&
        Object.prototype.hasOwnProperty.call(row.values, field.key)
      ) {
        return true;
      }
      if (field.key === 'bible_recap_day' && row.bibleRecapDay !== null)
        return true;
      if (field.key === 'run_km' && row.runKm !== null) return true;
      if (field.key === 'run_seconds' && row.runSeconds !== null) return true;
      if (field.key === 'study_session' && row.studySession !== null)
        return true;
      if (field.key === 'phone_out' && row.phoneOut) return true;
      return false;
    });

    if (hasData) {
      throw new BadRequestException(
        `Cannot delete check-in field "${field.key}" because it has recorded values. Archive it instead.`,
      );
    }

    await this.prisma.checkinField.delete({ where: { id: field.id } });
    return { deleted: true, id: field.id };
  }

  private async ensureFieldOwnership(userId: string, fieldId: string) {
    const field = await this.prisma.checkinField.findUnique({
      where: { id: fieldId },
    });
    if (!field) {
      throw new NotFoundException('Check-in field not found');
    }
    if (field.userId !== userId) {
      throw new ForbiddenException();
    }
    return field;
  }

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

  private computeSpendingLogged(
    txCount: number,
    checkin: Pick<DailyCheckin, 'noSpend' | 'notes'> | null,
  ): boolean {
    return (
      txCount > 0 ||
      Boolean(checkin?.noSpend) ||
      /no spend/i.test(checkin?.notes ?? '')
    );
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

    const spendingLogged = this.computeSpendingLogged(txCount, checkin);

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
    const [existing, allFields] = await Promise.all([
      this.prisma.dailyCheckin.findUnique({
        where: { userId_date: { userId, date } },
      }),
      this.prisma.checkinField.findMany({
        where: { userId },
      }),
    ]);

    const fieldByKey = new Map<string, CheckinField>();
    for (const f of allFields) {
      fieldByKey.set(f.key, f);
    }

    const existingValues: Record<string, Prisma.JsonValue> =
      existing &&
      existing.values &&
      typeof existing.values === 'object' &&
      !Array.isArray(existing.values)
        ? { ...(existing.values as Record<string, Prisma.JsonValue>) }
        : {};

    const nextValues: Record<string, Prisma.JsonValue> = { ...existingValues };
    const touchedKeys = new Set<string>();

    // Merge legacy DTO props into incoming map so both payloads dual-write cleanly
    const incoming: Record<string, unknown> = {
      ...(dto.bibleRecapDay !== undefined && {
        bible_recap_day: dto.bibleRecapDay,
      }),
      ...(dto.runKm !== undefined && { run_km: dto.runKm }),
      ...(dto.runSeconds !== undefined && { run_seconds: dto.runSeconds }),
      ...(dto.studySession !== undefined && {
        study_session: dto.studySession,
      }),
      ...(dto.phoneOut !== undefined && { phone_out: dto.phoneOut }),
      ...(dto.values ?? {}),
    };

    const legacyDefaults: Record<
      string,
      Pick<CheckinField, 'key' | 'type' | 'min' | 'max'>
    > = {
      bible_recap_day: {
        key: 'bible_recap_day',
        type: 'integer',
        min: 1,
        max: 366,
      },
      run_km: { key: 'run_km', type: 'decimal', min: 0, max: 500 },
      run_seconds: { key: 'run_seconds', type: 'duration', min: 0, max: 86400 },
      study_session: {
        key: 'study_session',
        type: 'text',
        min: null,
        max: null,
      },
      phone_out: { key: 'phone_out', type: 'boolean', min: null, max: null },
    };

    for (const [key, rawVal] of Object.entries(incoming)) {
      const field = fieldByKey.get(key);
      if (field) {
        // If field is archived and caller passed back its unchanged existing value, keep it intact
        if (field.archivedAt !== null) {
          if (existingValues[key] === rawVal) {
            continue;
          }
          throw new BadRequestException(`Check-in field "${key}" is archived`);
        }
        const validated = validateCheckinFieldValue(field, rawVal);
        if (validated === null) {
          delete nextValues[key];
        } else {
          nextValues[key] = validated;
        }
        touchedKeys.add(key);
        continue;
      }

      // Transition compatibility for legacy DTO callers when no CheckinField row was created
      if (key in legacyDefaults && !(dto.values && key in dto.values)) {
        const validated = validateCheckinFieldValue(
          legacyDefaults[key],
          rawVal,
        );
        if (validated === null) {
          delete nextValues[key];
        } else {
          nextValues[key] = validated;
        }
        touchedKeys.add(key);
        continue;
      }

      throw new BadRequestException(`Unknown check-in field "${key}"`);
    }

    // Dual-write legacy columns whenever their key was touched
    const nextBible = touchedKeys.has('bible_recap_day')
      ? typeof nextValues.bible_recap_day === 'number'
        ? nextValues.bible_recap_day
        : null
      : undefined;

    const nextRunKm = touchedKeys.has('run_km')
      ? typeof nextValues.run_km === 'number'
        ? new Prisma.Decimal(nextValues.run_km)
        : null
      : undefined;

    const nextRunSeconds = touchedKeys.has('run_seconds')
      ? typeof nextValues.run_seconds === 'number'
        ? nextValues.run_seconds
        : null
      : undefined;

    const nextStudySession = touchedKeys.has('study_session')
      ? typeof nextValues.study_session === 'string'
        ? nextValues.study_session
        : null
      : undefined;

    const nextPhoneOut = touchedKeys.has('phone_out')
      ? typeof nextValues.phone_out === 'boolean'
        ? nextValues.phone_out
        : false
      : undefined;

    const notes =
      dto.notes === undefined ? undefined : dto.notes?.trim() || null;

    const [checkin, txCount, completedStudySessions] = await Promise.all([
      this.prisma.dailyCheckin.upsert({
        where: { userId_date: { userId, date } },
        update: {
          values: nextValues,
          ...(dto.noSpend !== undefined && { noSpend: dto.noSpend }),
          ...(dto.floorDay !== undefined && { floorDay: dto.floorDay }),
          ...(notes !== undefined && { notes }),
          ...(nextBible !== undefined && { bibleRecapDay: nextBible }),
          ...(nextRunKm !== undefined && { runKm: nextRunKm }),
          ...(nextRunSeconds !== undefined && { runSeconds: nextRunSeconds }),
          ...(nextStudySession !== undefined && {
            studySession: nextStudySession,
          }),
          ...(nextPhoneOut !== undefined && { phoneOut: nextPhoneOut }),
        },
        create: {
          userId,
          date,
          values: nextValues,
          noSpend: dto.noSpend ?? false,
          floorDay: dto.floorDay ?? false,
          notes: notes ?? null,
          bibleRecapDay: nextBible ?? null,
          runKm: nextRunKm ?? null,
          runSeconds: nextRunSeconds ?? null,
          studySession: nextStudySession ?? null,
          phoneOut: nextPhoneOut ?? false,
        },
      }),
      this.prisma.transaction.count({
        where: { userId, date },
      }),
      this.getFinishedStudySessionTitlesForDate(userId, dateKey),
    ]);

    const spendingLogged = this.computeSpendingLogged(txCount, checkin);

    return {
      date: dateKey,
      checkin: this.serialize(checkin),
      spendingLogged,
      completedStudySessions,
    };
  }

  private serialize(checkin: DailyCheckin) {
    const values =
      checkin.values &&
      typeof checkin.values === 'object' &&
      !Array.isArray(checkin.values)
        ? (checkin.values as Record<string, unknown>)
        : {};

    return {
      id: checkin.id,
      date: formatDateKeyUtc(checkin.date),
      values,
      noSpend: checkin.noSpend,
      floorDay: checkin.floorDay,
      notes: checkin.notes,
      bibleRecapDay: checkin.bibleRecapDay,
      runKm: checkin.runKm ? checkin.runKm.toString() : null,
      runSeconds: checkin.runSeconds,
      studySession: checkin.studySession,
      phoneOut: checkin.phoneOut,
    };
  }
}

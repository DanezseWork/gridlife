export function normalizeTimezone(timezone?: string | null): string {
  const candidate = timezone?.trim();
  if (!candidate) return 'UTC';
  try {
    Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function dateKeyInTimezone(instant: Date, timezone: string): string {
  const tz = normalizeTimezone(timezone);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

function getWallOffsetMs(utcMs: number, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));

  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? '0');

  const year = get('year');
  const month = get('month');
  const day = get('day');
  const rawHour = get('hour');
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = get('minute');
  const second = get('second');

  const ms = ((utcMs % 1000) + 1000) % 1000;
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  return wallAsUtc - utcMs;
}

export function localWallToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  ms: number,
  timezone: string,
): Date {
  const tz = normalizeTimezone(timezone);
  const targetWallMs = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const firstOffset = getWallOffsetMs(targetWallMs, tz);
  const firstGuess = targetWallMs - firstOffset;
  const secondOffset = getWallOffsetMs(firstGuess, tz);
  return new Date(targetWallMs - secondOffset);
}

export function dayBoundsUtcForTimezone(
  dateKey: string,
  timezone: string,
): { startUtc: Date; endUtc: Date } {
  const [y, m, d] = dateKey.split('-').map(Number);
  const nextDayUtc = new Date(Date.UTC(y, m - 1, d + 1));
  const ny = nextDayUtc.getUTCFullYear();
  const nm = nextDayUtc.getUTCMonth() + 1;
  const nd = nextDayUtc.getUTCDate();

  const startUtc = localWallToUtc(y, m, d, 0, 0, 0, 0, timezone);
  const nextStartUtc = localWallToUtc(ny, nm, nd, 0, 0, 0, 0, timezone);
  const endUtc = new Date(nextStartUtc.getTime() - 1);
  return { startUtc, endUtc };
}

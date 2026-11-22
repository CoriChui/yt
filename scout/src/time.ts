function parts(d: Date, tz: string): Record<string, string> {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });
  const out: Record<string, string> = {};
  for (const p of fmt.formatToParts(d)) out[p.type] = p.value;
  return out;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** YYYY-MM-DD in the given zone. */
export function localDate(d: Date, tz: string): string {
  const p = parts(d, tz);
  return `${p.year}-${p.month}-${p.day}`;
}

/** The zone's offset at that moment, e.g. UTC+5 or UTC+5:30, for display without naming a place. */
export function utcOffset(d: Date, tz: string): string {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
    .formatToParts(d)
    .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const m = /^GMT([+-])(\d{2}):(\d{2})$/.exec(name);
  if (!m) return 'UTC';
  const [, sign, hh, mm] = m;
  // newer ICU writes UTC itself as GMT+00:00 (older wrote plain GMT)
  if (hh === '00' && mm === '00') return 'UTC';
  return `UTC${sign}${Number(hh)}${mm === '00' ? '' : `:${mm}`}`;
}

/** YouTube quota resets at midnight Pacific, so quota days are Pacific dates. */
export function pacificDay(d: Date): string {
  return localDate(d, 'America/Los_Angeles');
}

export function localHourMinute(d: Date, tz: string): { h: number; m: number; weekday: number } {
  const p = parts(d, tz);
  return { h: Number(p.hour), m: Number(p.minute), weekday: WEEKDAYS.indexOf(p.weekday) };
}

/** YYYY-MM-DD HH:MM in the given zone. */
export function localDateTime(d: Date, tz: string): string {
  const { h, m } = localHourMinute(d, tz);
  return `${localDate(d, tz)} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** ISO 8601 week of the local date, e.g. 2026-W45. */
export function isoWeek(d: Date, tz: string): string {
  const [y, m, day] = localDate(d, tz).split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, day));
  const dow = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dow); // Thursday of this week decides the year
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((date.getTime() - yearStart) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

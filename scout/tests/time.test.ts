import { describe, it, expect } from 'vitest';
import { pacificDay, localDate, localHourMinute, isoWeek, utcOffset } from '../src/time.js';

describe('time helpers', () => {
  it('pacificDay uses Los Angeles time', () => {
    expect(pacificDay(new Date('2026-11-04T07:30:00Z'))).toBe('2026-11-03');
  });
  it('localDate uses the given zone', () => {
    expect(localDate(new Date('2026-11-04T20:00:00Z'), 'Etc/GMT-5')).toBe('2026-11-05');
  });
  it('localHourMinute gives hour, minute and weekday', () => {
    expect(localHourMinute(new Date('2026-11-08T05:00:00Z'), 'Etc/GMT-5')).toEqual({ h: 10, m: 0, weekday: 0 });
  });
  it('isoWeek is the local ISO week', () => {
    expect(isoWeek(new Date('2026-11-08T06:00:00Z'), 'Etc/GMT-5')).toBe('2026-W45');
    expect(isoWeek(new Date('2027-01-01T06:00:00Z'), 'Etc/GMT-5')).toBe('2026-W53');
  });
  it('utcOffset shows the offset, never the zone name', () => {
    const d = new Date('2026-11-08T05:00:00Z');
    expect(utcOffset(d, 'Etc/GMT-5')).toBe('UTC+5');
    expect(utcOffset(d, 'Etc/GMT+3')).toBe('UTC-3');
    expect(utcOffset(d, 'UTC')).toBe('UTC');
    expect(utcOffset(d, 'Asia/Kolkata')).toBe('UTC+5:30');
  });
});

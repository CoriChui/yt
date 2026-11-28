import { describe, it, expect } from 'vitest';
import { median, outlierRatio, viewSpeed, isShort, parseIsoDuration, viewsPerDay } from '../../src/yt/outliers.js';

describe('outlier math', () => {
  it('median of odd, even and empty lists', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
  });
  it('outlierRatio divides by the baseline median', () => {
    expect(outlierRatio(1000, [100, 200, 300])).toBe(5);
  });
  it('outlierRatio needs at least 3 baseline videos', () => {
    expect(outlierRatio(1000, [100, 200])).toBeNull();
  });
  it('outlierRatio is null for a zero median', () => {
    expect(outlierRatio(5, [0, 0, 0])).toBeNull();
  });
  it('viewSpeed is views per hour', () => {
    expect(viewSpeed({ at: '2026-11-04T00:00:00Z', views: 100 }, { at: '2026-11-04T02:00:00Z', views: 700 })).toBe(300);
    expect(viewSpeed({ at: '2026-11-04T02:00:00Z', views: 100 }, { at: '2026-11-04T02:00:00Z', views: 700 })).toBe(0);
  });
  it('parses ISO durations', () => {
    expect(parseIsoDuration('PT1H2M3S')).toBe(3723);
    expect(parseIsoDuration('PT45S')).toBe(45);
    expect(parseIsoDuration('P1DT1S')).toBe(86401);
    expect(parseIsoDuration('')).toBe(0);
  });
  it('Shorts are 180 s or less', () => {
    expect(isShort(180)).toBe(true);
    expect(isShort(181)).toBe(false);
  });
});

describe('viewsPerDay', () => {
  const now = new Date('2026-11-10T12:00:00Z');
  it('divides by the days since upload', () => {
    expect(viewsPerDay(30000, '2026-11-07T12:00:00Z', now)).toBe(10000);
  });
  it('counts a video under a day old as one day', () => {
    expect(viewsPerDay(5000, '2026-11-10T06:00:00Z', now)).toBe(5000);
  });
  it('a 3 day climber ranks above a 30 day hit with the same total', () => {
    expect(viewsPerDay(90000, '2026-11-07T12:00:00Z', now)).toBeGreaterThan(viewsPerDay(90000, '2026-10-11T12:00:00Z', now));
  });
  it('returns the views when the date is missing or bad', () => {
    expect(viewsPerDay(700, null, now)).toBe(700);
    expect(viewsPerDay(700, 'nope', now)).toBe(700);
  });
});

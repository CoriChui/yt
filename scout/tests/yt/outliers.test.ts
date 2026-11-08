import { describe, it, expect } from 'vitest';
import { median, outlierRatio, viewSpeed, isShort, parseIsoDuration } from '../../src/yt/outliers.js';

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

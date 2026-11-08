import { describe, it, expect, beforeEach } from 'vitest';
import { freshDb } from '../helpers.js';
import { dueSlot, markSent, isSent } from '../../src/out/slots.js';

const TZ = 'Etc/GMT-5'; // UTC+5, a zone that names no place
const at = (local: string) => new Date(`${local}+05:00`);
const none = () => false;

beforeEach(() => freshDb());

describe('dueSlot daily', () => {
  it('is not due before 08:00', () => expect(dueSlot('daily', at('2026-11-04T07:59:00'), TZ, none)).toBeNull());
  it('is due at 08:00', () => expect(dueSlot('daily', at('2026-11-04T08:00:00'), TZ, none)).toBe('2026-11-04'));
  it('is still due late the same day when unsent', () => expect(dueSlot('daily', at('2026-11-04T23:00:00'), TZ, none)).toBe('2026-11-04'));
  it('is not due once sent', () => expect(dueSlot('daily', at('2026-11-04T09:00:00'), TZ, () => true)).toBeNull());
});

describe('dueSlot weekly', () => {
  it('Sunday before 10:00 is not due', () => expect(dueSlot('weekly', at('2026-11-08T09:59:00'), TZ, none)).toBeNull());
  it('Sunday 10:00 is due', () => expect(dueSlot('weekly', at('2026-11-08T10:00:00'), TZ, none)).toBe('2026-W45'));
  it('a missed Sunday is skipped on Monday', () => expect(dueSlot('weekly', at('2026-11-09T08:00:00'), TZ, none)).toBeNull());
});

describe('markSent', () => {
  it('only the first mark wins', () => {
    const now = new Date();
    expect(markSent('daily', '2026-11-04', now)).toBe(true);
    expect(markSent('daily', '2026-11-04', now)).toBe(false);
    expect(isSent('daily', '2026-11-04')).toBe(true);
  });
});

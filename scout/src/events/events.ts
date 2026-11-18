import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { configFile } from '../channel.js';
import { config } from '../config.js';
import { getState, setState } from '../db.js';
import { fetchJson } from '../hooks/types.js';
import type { IdeaConfig } from '../idea/config.js';
import { ideaTerms } from '../idea/signals.js';
import { localDate } from '../time.js';

export const EVENT_KINDS = ['game', 'film', 'ai', 'holiday'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export interface EventItem {
  name: string;
  /** YYYY-MM-DD */
  date: string;
  kind: EventKind;
  topics: string[];
  source: string;
}

export interface UpcomingEvent extends EventItem {
  id: string;
  daysUntil: number;
}

export const WINDOW_DAYS = 60;
const HEADER_MAX = 6;
const DAY = 86400_000;
/** The active channel's events.yaml. */
export const defaultEvents = (): string => configFile('events');
const STATE_KEY = 'events_holidays';

const dayNumber = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`) / DAY;
const realDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The hand-kept events (the channel's events.yaml). Every event needs a real date, a known kind and a source link. */
export function loadEvents(file = defaultEvents()): { events: EventItem[]; holidayCountry: string } {
  const y = (parse(readFileSync(file, 'utf8')) as { events?: unknown[]; holidays?: { country?: unknown } } | null) ?? {};
  const events = (y.events ?? []).map((raw, i) => {
    const e = (raw ?? {}) as Record<string, unknown>;
    const at = `${file}: event ${i + 1}`;
    if (typeof e.name !== 'string' || !e.name.trim()) throw new Error(`${at} has no name`);
    if (typeof e.date !== 'string' || !realDate(e.date)) throw new Error(`${at} (${e.name}) has no real date (YYYY-MM-DD)`);
    if (!(EVENT_KINDS as readonly unknown[]).includes(e.kind)) throw new Error(`${at} (${e.name}) has an unknown kind, use ${EVENT_KINDS.join(', ')}`);
    if (typeof e.source !== 'string' || !/^https?:\/\//.test(e.source)) throw new Error(`${at} (${e.name}) has no source link`);
    return { name: e.name.trim(), date: e.date, kind: e.kind as EventKind, topics: Array.isArray(e.topics) ? e.topics.map(String) : [], source: e.source };
  });
  return { events, holidayCountry: String(y.holidays?.country ?? '').trim() };
}

/** Events and holidays from today up to `windowDays` ahead, soonest first. Today counts as 0 days. */
export function upcomingEvents(events: EventItem[], holidays: EventItem[], now: Date, windowDays = WINDOW_DAYS): UpcomingEvent[] {
  const today = dayNumber(localDate(now, config.tz));
  return [...events, ...holidays]
    .map((e) => ({ ...e, id: `event:${e.date}:${slug(e.name)}`, daysUntil: dayNumber(e.date) - today }))
    .filter((e) => e.daysUntil >= 0 && e.daysUntil <= windowDays)
    .sort((a, b) => a.daysUntil - b.daysUntil || a.name.localeCompare(b.name));
}

/** Upcoming events whose topic the idea names: every word of one topic phrase is among the idea's words. */
export function matchEvents(terms: string[], upcoming: UpcomingEvent[], cfg: IdeaConfig): UpcomingEvent[] {
  const have = new Set(terms);
  return upcoming.filter((e) =>
    e.topics.some((t) => {
      const words = ideaTerms(t, cfg);
      return words.length > 0 && words.every((w) => have.has(w));
    }));
}

interface NagerHoliday { date: string; name: string; global: boolean; types?: string[] }

/** Global public holidays of the configured country from the keyless Nager.Date feed, for the window. Nothing when no country is set. */
export async function collectEvents(now: Date): Promise<EventItem[]> {
  const country = config.holidayCountry || loadEvents().holidayCountry;
  if (!country) return [];
  const today = localDate(now, config.tz);
  const end = localDate(new Date(now.getTime() + WINDOW_DAYS * DAY), config.tz);
  const years = [...new Set([today.slice(0, 4), end.slice(0, 4)])];
  const out: EventItem[] = [];
  let ok = 0;
  for (const year of years) {
    const rows = await fetchJson<NagerHoliday[]>(`https://date.nager.at/api/v3/PublicHolidays/${year}/${encodeURIComponent(country)}`);
    if (!Array.isArray(rows)) continue;
    ok++;
    for (const h of rows) {
      if (!h.global || !(h.types ?? ['Public']).includes('Public') || h.date < today || h.date > end) continue;
      out.push({ name: h.name, date: h.date, kind: 'holiday', topics: [], source: 'https://date.nager.at' });
    }
  }
  if (!ok) throw new Error('Holidays: the feed failed');
  setState(STATE_KEY, JSON.stringify(out));
  return out;
}

function storedHolidays(): EventItem[] {
  try {
    const v = JSON.parse(getState(STATE_KEY) ?? '[]');
    return Array.isArray(v) ? (v as EventItem[]) : [];
  } catch {
    return [];
  }
}

/** Everything upcoming: the yaml events plus the holidays the last scout pass stored. */
export function currentEvents(now: Date, file = defaultEvents()): UpcomingEvent[] {
  return upcomingEvents(loadEvents(file).events, storedHolidays(), now);
}

/** The pack header line. */
export function eventsLine(now: Date, file = defaultEvents()): string {
  const up = currentEvents(now, file);
  const label = `Upcoming (${WINDOW_DAYS} days): `;
  if (!up.length) return `${label}none`;
  return label + up.slice(0, HEADER_MAX).map((e) => `${e.name} in ${e.daysUntil}d`).join(', ');
}

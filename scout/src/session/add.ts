import { randomUUID } from 'node:crypto';
import { getDb } from '../db.js';
import { dedupDecision, evidenceStrength } from '../pitch/dedup.js';
import { rankOf } from '../pitch/rank.js';
import { findPitchByPrefix, insertPitch } from '../pitch/store.js';
import { AXES, type Axis, type Evidence, type Packaging, type Pitch } from '../pitch/types.js';
import { evidenceContext, resolveOutlierRef, resolveRef, type EvidenceContext } from './evidence.js';
import { packagingOutlier } from './outliers.js';

const DEDUP_DAYS = 30;
/** One packaging outlier backs at most this many pitches saved in the last REUSE_DAYS. */
const REUSE_MAX = 2;
const REUSE_DAYS = 7;

export interface AddResult {
  title: string;
  id?: string;
  rank?: number;
  status: 'saved' | 'rising-again' | 'duplicate' | 'rejected';
  reason?: string;
}

type Fields = Pick<Pitch, 'title' | 'build' | 'whyNow' | 'axes' | 'effortDays' | 'trendLifeDays' | 'risk' | 'short' | 'promote'> & {
  scores: Record<Axis, number>;
  refs: string[];
  duplicateOf: string | null;
  packaging: { title: string; thumbnail: string; query: string; outliers: string[] };
};

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** The checked fields of one pitch from the session file, or the reason it is unusable. */
function validate(raw: unknown): Fields | string {
  if (!raw || typeof raw !== 'object') return 'not an object';
  const r = raw as Record<string, unknown>;
  for (const k of ['title', 'build', 'whyNow', 'short'] as const) if (!text(r[k])) return `${k} is missing`;
  const axes = Array.isArray(r.axes) ? r.axes : [];
  if (!axes.length || !axes.every((a) => (AXES as unknown[]).includes(a))) return 'axes must be a non-empty subset of entertaining, useful, trendy';
  const sc = (r.scores ?? {}) as Record<string, unknown>;
  if (!AXES.every((a) => Number.isInteger(sc[a]) && (sc[a] as number) >= 1 && (sc[a] as number) <= 5)) {
    return 'scores need entertaining, useful and trendy as whole numbers 1 to 5';
  }
  if (!positive(r.effortDays)) return 'effortDays must be a positive number';
  if (!positive(r.trendLifeDays)) return 'trendLifeDays must be a positive number';
  const promote = Array.isArray(r.promote) ? r.promote.map(text).filter(Boolean) : [];
  if (!promote.length) return 'promote must list at least one place to post';
  const refs = Array.isArray(r.evidence) ? r.evidence.map(text).filter(Boolean) : [];
  if (!refs.length) return 'evidence is empty';
  if (!r.packaging || typeof r.packaging !== 'object') return 'packaging is missing (title, thumbnail and 2 or 3 outliers)';
  const pk = r.packaging as Record<string, unknown>;
  if (!text(pk.title)) return 'packaging.title is missing';
  if (!text(pk.thumbnail)) return 'packaging.thumbnail is missing';
  const query = norm(text(pk.query));
  if (!query) return 'packaging.query is missing (the search the video competes in)';
  const outliers = [...new Set(Array.isArray(pk.outliers) ? pk.outliers.map(text).filter(Boolean) : [])];
  if (outliers.length < 2 || outliers.length > 3) return 'packaging.outliers needs 2 or 3 different refs';
  return {
    packaging: { title: text(pk.title), thumbnail: text(pk.thumbnail), query, outliers },
    title: text(r.title), build: text(r.build), whyNow: text(r.whyNow), short: text(r.short), promote,
    axes: axes as Axis[], scores: { entertaining: sc.entertaining, useful: sc.useful, trendy: sc.trendy } as Record<Axis, number>,
    effortDays: r.effortDays as number, trendLifeDays: r.trendLifeDays as number, risk: text(r.risk),
    refs, duplicateOf: text(r.duplicateOf) || null,
  };
}

/** How many pitches saved in the last REUSE_DAYS cite each packaging outlier video. */
function recentUse(now: Date): Map<string, number> {
  const since = new Date(now.getTime() - REUSE_DAYS * 86400_000).toISOString();
  const rows = getDb()
    .prepare(`SELECT packaging FROM pitches WHERE packaging IS NOT NULL AND status != 'dropped' AND created_at >= ? AND created_at <= ?`)
    .all(since, now.toISOString()) as Array<{ packaging: string }>;
  const use = new Map<string, number>();
  for (const r of rows) {
    for (const o of (JSON.parse(r.packaging) as Packaging).outliers ?? []) use.set(o.ref, (use.get(o.ref) ?? 0) + 1);
  }
  return use;
}

/** The packaging with its outliers resolved, or the reason it is unusable. */
function packagingOf(f: Fields, now: Date, ctx: EvidenceContext): Packaging | string {
  const { query } = f.packaging;
  const outliers: Evidence[] = [];
  let fits = false;
  for (const ref of f.packaging.outliers) {
    const e = resolveOutlierRef(ref, now, ctx);
    if (!e) return `packaging outlier ${ref} is not an imported outlier (o:) or a current breakout video (v:)`;
    if (ref.startsWith('o:') && packagingOutlier(e.ref)?.queries.some((q) => norm(q) === query)) fits = true;
    if (!outliers.some((o) => o.ref === e.ref)) outliers.push(e);
  }
  if (outliers.length < 2) return 'packaging.outliers needs 2 or 3 different videos';
  if (!fits) return `packaging has no outlier found by "${query}": run just find-outliers "${query}" and cite one as o:<id>`;
  const use = recentUse(now);
  const busy = outliers.find((o) => (use.get(o.ref) ?? 0) >= REUSE_MAX);
  if (busy) return `packaging outlier ${busy.ref} already backs ${REUSE_MAX} pitches from the last ${REUSE_DAYS} days: find one that fits this pitch`;
  return { title: f.packaging.title, thumbnail: f.packaging.thumbnail, query, outliers };
}

/** The earlier pitch this one repeats: by `duplicateOf` id prefix, else an exact title in the last 30 days. */
function earlier(f: Fields, now: Date): { strength: number } | null {
  if (f.duplicateOf) return findPitchByPrefix(f.duplicateOf);
  const since = new Date(now.getTime() - DEDUP_DAYS * 86400_000).toISOString();
  const row = getDb()
    .prepare(`SELECT strength FROM pitches WHERE created_at >= ? AND status != 'dropped' AND lower(trim(title)) = lower(?) LIMIT 1`)
    .get(since, f.title) as { strength: number | null } | undefined;
  return row ? { strength: row.strength ?? 1 } : null;
}

/** Saves the pitches the session wrote, each held to the file format and backed by collected data. */
export function addPitches(input: unknown, now: Date): AddResult[] {
  if (!Array.isArray(input)) throw new Error('pitch file must be a JSON array');
  const ctx = evidenceContext(now);
  return input.map((raw): AddResult => {
    const title = text((raw as Record<string, unknown> | null)?.title) || '(untitled)';
    const f = validate(raw);
    if (typeof f === 'string') return { title, status: 'rejected', reason: f };
    const packaging = packagingOf(f, now, ctx);
    if (typeof packaging === 'string') return { title, status: 'rejected', reason: packaging };

    const evidence: Evidence[] = [];
    for (const ref of f.refs) {
      const e = resolveRef(ref, now, ctx);
      if (e) evidence.push(e);
      else console.warn(`[add] "${f.title}": unknown evidence ref ${ref}, dropped`);
    }
    if (!evidence.length) return { title, status: 'rejected', reason: 'no evidence ref matches collected data' };

    let match: { strength: number } | null;
    try {
      match = earlier(f, now);
    } catch (e) {
      return { title, status: 'rejected', reason: e instanceof Error ? e.message : String(e) };
    }
    const strength = evidenceStrength(evidence);
    const decision = dedupDecision(match, strength);
    if (decision === 'drop') return { title, status: 'duplicate', reason: 'same idea in the last 30 days and the evidence did not double' };

    const rank = rankOf(f.scores);
    const pitch: Pitch = {
      id: randomUUID(), createdAt: now.toISOString(), title: f.title, build: f.build, whyNow: f.whyNow,
      axes: f.axes, evidence, effortDays: f.effortDays, trendLifeDays: f.trendLifeDays, strength,
      status: 'graded', risingAgain: decision === 'rising-again', scores: f.scores, rank, risk: f.risk,
      short: f.short, promote: f.promote, packaging,
    };
    insertPitch(pitch);
    return { title, id: pitch.id, rank, status: decision === 'rising-again' ? 'rising-again' : 'saved' };
  });
}

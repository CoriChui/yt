import { describe, it, expect, beforeEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freshDb } from '../helpers.js';
import type { Db } from '../../src/db.js';
import { applySchema, openDb } from '../../src/db.js';
import { dhash, grayHash, hamming, observePackaging, pickThumbUrl, THUMB_CHANGE_BITS, THUMB_RECHECK_H } from '../../src/yt/packaging.js';

const T0 = new Date('2026-12-01T12:00:00Z');
const at = (h: number) => new Date(T0.getTime() + h * 3600_000);
let db: Db;

const hex = (bits: number) => 'f'.repeat(bits / 4).padEnd(16, '0');
const changes = () => db.prepare('SELECT * FROM packaging_changes ORDER BY id').all() as Array<Record<string, any>>;
const video = (id = 'v1') => db.prepare('SELECT title, thumb_url, thumb_hash, thumb_checked_at FROM videos WHERE id = ?').get(id) as Record<string, any>;

function seed(title = 'Old title') {
  db.prepare(`INSERT INTO videos (id, channel_id, title, published_at, track_until) VALUES ('v1','UC1',?, ?, ?)`).run(title, T0.toISOString(), at(24 * 14).toISOString());
}
const item = (over: Partial<{ title: string; thumbUrl: string | null }> = {}) => ({ id: 'v1', title: 'Old title', thumbUrl: 'https://i.ytimg.com/vi/v1/mqdefault.jpg', ...over });
const hasher = (map: Record<string, string>) => ({ hashImage: async (url: string) => map[url] ?? Promise.reject(new Error('no image')) });

beforeEach(() => {
  db = freshDb();
  seed();
});

describe('dhash', () => {
  it('is 16 hex characters and sets a bit where a pixel is brighter than its right neighbour', () => {
    const gray = new Uint8Array(72);
    for (let row = 0; row < 8; row++) for (let c = 0; c < 9; c++) gray[row * 9 + c] = 255 - c * 20; // falling left to right: all 64 bits set
    expect(dhash(gray)).toBe('ffffffffffffffff');
    expect(dhash(new Uint8Array(72))).toBe('0000000000000000');
  });
  it('refuses a wrong-sized buffer', () => {
    expect(() => dhash(new Uint8Array(10))).toThrow(/72/);
  });
  it('counts differing bits', () => {
    expect(hamming('0000000000000000', 'ffffffffffffffff')).toBe(64);
    expect(hamming('00000000000000f0', '0000000000000000')).toBe(4);
  });
});

describe('pickThumbUrl', () => {
  it('prefers medium (16:9, no black bars), then high, then default', () => {
    expect(pickThumbUrl({ default: { url: 'd' }, medium: { url: 'm' }, high: { url: 'h' } })).toBe('m');
    expect(pickThumbUrl({ default: { url: 'd' }, high: { url: 'h' } })).toBe('h');
    expect(pickThumbUrl({ default: { url: 'd' } })).toBe('d');
    expect(pickThumbUrl(undefined)).toBeNull();
  });
});

describe('observePackaging', () => {
  it('the first reading sets the baseline and records no change', async () => {
    await observePackaging([item()], at(1), hasher({ [item().thumbUrl!]: hex(16) }));
    expect(changes()).toEqual([]);
    expect(video()).toMatchObject({ title: 'Old title', thumb_hash: hex(16), thumb_checked_at: at(1).toISOString() });
  });

  it('records a title change with the time of the snapshot before it', async () => {
    const h = hasher({ [item().thumbUrl!]: hex(16) });
    db.prepare(`INSERT INTO snapshots (video_id, at, views) VALUES ('v1', ?, 100)`).run(at(5).toISOString());
    await observePackaging([item()], at(1), h);
    await observePackaging([item({ title: 'New title' })], at(9), h);
    const [c] = changes();
    expect(changes()).toHaveLength(1);
    expect(c).toMatchObject({ video_id: 'v1', kind: 'title', old_title: 'Old title', new_title: 'New title', at: at(9).toISOString(), prev_at: at(5).toISOString() });
    expect(video().title).toBe('New title');
  });

  it('records a thumbnail change when the hash moves past the threshold', async () => {
    const url = item().thumbUrl!;
    await observePackaging([item()], at(1), hasher({ [url]: hex(0) }));
    await observePackaging([item()], at(1 + THUMB_RECHECK_H), hasher({ [url]: hex(THUMB_CHANGE_BITS + 4) }));
    const [c] = changes();
    expect(changes()).toHaveLength(1);
    expect(c).toMatchObject({ kind: 'thumbnail', old_thumb_hash: hex(0), new_thumb_hash: hex(THUMB_CHANGE_BITS + 4), new_thumb_url: url });
    expect(c.thumb_distance).toBe(THUMB_CHANGE_BITS + 4);
    expect(video().thumb_hash).toBe(hex(THUMB_CHANGE_BITS + 4));
  });

  it('a re-encode (a few bits) is not a change and the stored hash stays put', async () => {
    const url = item().thumbUrl!;
    await observePackaging([item()], at(1), hasher({ [url]: hex(0) }));
    await observePackaging([item()], at(1 + THUMB_RECHECK_H), hasher({ [url]: hex(4) }));
    expect(changes()).toEqual([]);
    expect(video().thumb_hash).toBe(hex(0));
  });

  it('title and thumbnail together are one change of kind both', async () => {
    const url = item().thumbUrl!;
    await observePackaging([item()], at(1), hasher({ [url]: hex(0) }));
    await observePackaging([item({ title: 'New' })], at(1 + THUMB_RECHECK_H), hasher({ [url]: hex(40) }));
    expect(changes().map((c) => c.kind)).toEqual(['both']);
  });

  it('does not download the thumbnail again inside the recheck gap, but still sees a title change', async () => {
    let calls = 0;
    const deps = { hashImage: async () => { calls++; return hex(0); } };
    await observePackaging([item()], at(1), deps);
    await observePackaging([item({ title: 'New' })], at(2), deps);
    expect(calls).toBe(1);
    expect(changes().map((c) => c.kind)).toEqual(['title']);
  });

  it('a failed download never throws and never records a thumbnail change', async () => {
    await observePackaging([item()], at(1), hasher({}));
    expect(changes()).toEqual([]);
    expect(video().thumb_hash).toBeNull();
    await observePackaging([item({ title: 'New' })], at(2), hasher({}));
    expect(changes().map((c) => c.kind)).toEqual(['title']);
  });

  it('an empty stored title (from an upload list without one) is a baseline, not a change', async () => {
    db.prepare(`UPDATE videos SET title = ''`).run();
    await observePackaging([item()], at(1), hasher({ [item().thumbUrl!]: hex(0) }));
    expect(changes()).toEqual([]);
    expect(video().title).toBe('Old title');
  });

  it('a video without a thumbnail url is title-only', async () => {
    await observePackaging([item({ thumbUrl: null, title: 'New' })], at(1), hasher({}));
    expect(changes().map((c) => c.kind)).toEqual(['title']);
  });
});

describe('migration', () => {
  it('adds the columns and the table to a database made before them', () => {
    const old = openDb(':memory:');
    old.exec(`DROP TABLE packaging_changes; ALTER TABLE videos DROP COLUMN thumb_url; ALTER TABLE videos DROP COLUMN thumb_hash; ALTER TABLE videos DROP COLUMN thumb_checked_at;`);
    applySchema(old);
    const cols = (old.prepare('PRAGMA table_info(videos)').all() as Array<{ name: string }>).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(['thumb_url', 'thumb_hash', 'thumb_checked_at']));
    expect(old.prepare('SELECT COUNT(*) c FROM packaging_changes').get()).toEqual({ c: 0 });
  });
});

const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
describe.skipIf(!ffmpeg)('grayHash with real images (ffmpeg)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scout-thumb-'));
  const make = (name: string, args: string[]) => {
    const out = join(dir, name);
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args, '-frames:v', '1', out]);
    expect(r.status).toBe(0);
    return readFileSync(out);
  };
  it('a re-encode stays under the threshold and a new design goes over it', async () => {
    const a = make('a.jpg', ['-f', 'lavfi', '-i', 'testsrc=size=320x180', '-q:v', '2']);
    writeFileSync(join(dir, 'a-src.jpg'), a);
    const recoded = make('a2.jpg', ['-i', join(dir, 'a-src.jpg'), '-vf', 'scale=300:170,scale=320:180', '-q:v', '12']);
    const other = make('b.jpg', ['-f', 'lavfi', '-i', 'mandelbrot=size=320x180', '-q:v', '2']);
    const [ha, hr, ho] = await Promise.all([grayHash(a), grayHash(recoded), grayHash(other)]);
    expect(hamming(ha, hr)).toBeLessThan(THUMB_CHANGE_BITS);
    expect(hamming(ha, ho)).toBeGreaterThanOrEqual(THUMB_CHANGE_BITS);
  });
});

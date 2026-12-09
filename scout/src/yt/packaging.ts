import { spawn } from 'node:child_process';
import { getDb } from '../db.js';

/** A thumbnail whose hash differs from the stored one by more than this many of 64 bits counts as a new design. A re-encode moves a few bits. */
export const THUMB_CHANGE_BITS = 12;
/** Hours between thumbnail downloads for one video. The title is read on every snapshot; the image about twice a day. */
export const THUMB_RECHECK_H = 12;

export interface PackagingItem {
  id: string;
  title: string;
  thumbUrl: string | null;
}
export interface PackagingDeps {
  /** Downloads the image at the url and returns its dHash (16 hex). */
  hashImage: (url: string) => Promise<string>;
}

/** The size to hash: medium (mqdefault, 320x180) is 16:9 with no black bars; high has bars; default is tiny. */
export function pickThumbUrl(thumbs: Record<string, { url?: string } | undefined> | undefined): string | null {
  for (const k of ['medium', 'high', 'default']) {
    const u = thumbs?.[k]?.url;
    if (u) return u;
  }
  return null;
}

/** dHash of a 9x8 grayscale image (72 bytes): bit = pixel brighter than the one to its right. 64 bits as 16 hex characters. */
export function dhash(gray: Uint8Array): string {
  if (gray.length !== 72) throw new Error(`dhash needs 72 gray bytes (9x8), got ${gray.length}`);
  let bits = 0n;
  for (let row = 0; row < 8; row++) {
    for (let c = 0; c < 8; c++) {
      bits = (bits << 1n) | (gray[row * 9 + c] > gray[row * 9 + c + 1] ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

export function hamming(a: string, b: string): number {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let n = 0;
  while (x) {
    n += Number(x & 1n);
    x >>= 1n;
  }
  return n;
}

/** Decodes an image (any format ffmpeg reads) to 9x8 gray and hashes it. ffmpeg is already a requirement of the yt foundation. */
export function grayHash(image: Uint8Array): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-vf', 'scale=9:8:flags=area,format=gray', '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let err = '';
    p.stdout.on('data', (d: Buffer) => out.push(d));
    p.stderr.on('data', (d: Buffer) => (err += d));
    p.on('error', reject);
    p.stdin.on('error', () => {});
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg could not read the thumbnail: ${err.trim().slice(0, 200)}`));
      try {
        resolve(dhash(new Uint8Array(Buffer.concat(out))));
      } catch (e) {
        reject(e);
      }
    });
    p.stdin.end(Buffer.from(image));
  });
}

const defaultDeps: PackagingDeps = {
  async hashImage(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`thumbnail ${url} returned HTTP ${res.status}`);
    return grayHash(new Uint8Array(await res.arrayBuffer()));
  },
};

let deps: PackagingDeps = defaultDeps;
export function setPackagingDepsForTests(d: PackagingDeps | null): void {
  deps = d ?? defaultDeps;
}

interface VideoState {
  title: string | null;
  thumb_url: string | null;
  thumb_hash: string | null;
  thumb_checked_at: string | null;
}

/**
 * Compares each video's title and thumbnail with what was stored and writes a packaging_changes row for a change. Call it
 * before the snapshot of `now` is inserted. It stores the new title. A first reading is a baseline, never a change.
 * A failed download is skipped (tried again next time) and never throws. No YouTube quota: the title comes from the videos.list
 * call the snapshot already makes, and the image is a plain download from i.ytimg.com.
 */
export async function observePackaging(items: PackagingItem[], now: Date, d: PackagingDeps = deps): Promise<void> {
  const db = getDb();
  const state = db.prepare(`SELECT title, thumb_url, thumb_hash, thumb_checked_at FROM videos WHERE id = ?`);
  const prevSnap = db.prepare(`SELECT MAX(at) at FROM snapshots WHERE video_id = ? AND at < ?`);
  const insert = db.prepare(
    `INSERT INTO packaging_changes (video_id, at, prev_at, kind, old_title, new_title, old_thumb_url, new_thumb_url, old_thumb_hash, new_thumb_hash, thumb_distance)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const save = db.prepare(`UPDATE videos SET title = ?, thumb_url = ?, thumb_hash = ?, thumb_checked_at = ? WHERE id = ?`);

  for (const it of items) {
    const was = state.get(it.id) as VideoState | undefined;
    if (!was) continue;
    const titleChanged = !!was.title && !!it.title && was.title !== it.title;

    let newHash: string | null = null;
    let distance: number | null = null;
    let checked = was.thumb_checked_at;
    const due = !was.thumb_checked_at || now.getTime() - new Date(was.thumb_checked_at).getTime() >= THUMB_RECHECK_H * 3600_000;
    if (it.thumbUrl && due) {
      try {
        newHash = await d.hashImage(it.thumbUrl);
        checked = now.toISOString();
        if (was.thumb_hash) distance = hamming(was.thumb_hash, newHash);
      } catch (e) {
        console.error(`[packaging] ${it.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const thumbChanged = distance !== null && distance > THUMB_CHANGE_BITS;

    if (titleChanged || thumbChanged) {
      const prev = (prevSnap.get(it.id, now.toISOString()) as { at: string | null }).at;
      insert.run(
        it.id, now.toISOString(), prev, titleChanged && thumbChanged ? 'both' : titleChanged ? 'title' : 'thumbnail',
        titleChanged ? was.title : null, titleChanged ? it.title : null,
        thumbChanged ? was.thumb_url : null, thumbChanged ? it.thumbUrl : null,
        thumbChanged ? was.thumb_hash : null, thumbChanged ? newHash : null, thumbChanged ? distance : null,
      );
    }
    // keep the old hash through a re-encode, so small shifts cannot add up to a "change" over weeks
    const keepHash = newHash && (!was.thumb_hash || thumbChanged) ? newHash : was.thumb_hash;
    save.run(it.title || was.title || '', newHash ? it.thumbUrl : was.thumb_url, keepHash, checked, it.id);
  }
}

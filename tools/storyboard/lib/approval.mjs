// The owner's storyboard verdict, kept in the video folder (storyboard/approvals.jsonl, tracked: it is the
// owner's call) with their words and the cut's fingerprint. Lines are never removed: a clear voids the
// newest approval. A cut whose fingerprint changed since is stale, and the beats that changed are named
// by timeline time. yt build --final needs a current approval; a rough build only says so.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beatHashes, cutHash } from '../../roughcut/lib/cut-hash.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs';

const fileOf = (root) => join(root, 'storyboard', 'approvals.jsonl');

function entries(root) {
  const f = fileOf(root);
  if (!existsSync(f)) return [];
  return readFileSync(f, 'utf8').split('\n').flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });
}

/** The newest approval no clear voided, or null. */
export function liveApproval(root) {
  const live = [];
  for (const e of entries(root)) {
    if (e.cleared) live.pop();
    else if (e.hash) live.push(e);
  }
  return live.at(-1) ?? null;
}

const append = (root, e) => {
  mkdirSync(join(root, 'storyboard'), { recursive: true });
  appendFileSync(fileOf(root), JSON.stringify(e) + '\n');
};

export function approve(root, cut, words, { now = () => new Date() } = {}) {
  const e = { at: now().toISOString(), hash: cutHash(cut), beats: beatHashes(cut), words };
  append(root, e);
  return e;
}

/** Voids the newest live approval; returns it, or null (writing nothing) when there is none. */
export function clearApproval(root, { now = () => new Date() } = {}) {
  const live = liveApproval(root);
  if (!live) return null;
  append(root, { at: now().toISOString(), cleared: live.hash });
  return live;
}

/** { state: 'approved' | 'stale' | 'none', approval, changed: ['beat 2 at 0:01.0', ...] } */
export function approvalStatus(root, cut, { config }) {
  const approval = liveApproval(root);
  if (!approval) return { state: 'none', approval: null, changed: [] };
  if (approval.hash === cutHash(cut)) return { state: 'approved', approval, changed: [] };
  const now = beatHashes(cut);
  const starts = timelineStarts(readCut(cut, { config }));
  const at = (i) => `beat ${i + 1} at ${fmtTimeline(starts[i].start)}`;
  const changed = [];
  now.forEach((h, i) => {
    if (i >= (approval.beats ?? []).length) changed.push(`${at(i)} is new`);
    else if (h !== approval.beats[i]) changed.push(at(i));
  });
  const gone = (approval.beats ?? []).length - now.length;
  if (gone > 0) changed.push(`${gone} beat${gone === 1 ? '' : 's'} removed from the end`);
  return { state: 'stale', approval, changed };
}

/** For yt build: { ok, message }. final: a render for real, which needs the owner's current approval. */
export function storyboardGate(root, cut, { config, final }) {
  const s = approvalStatus(root, cut, { config });
  if (s.state === 'approved') return { ok: true, message: null };
  const message = s.state === 'none'
    ? 'the storyboard is not approved: run yt storyboard, show it to the owner, and record their yes with yt storyboard approve --words "<their words>"'
    : `the storyboard changed since the owner approved it: ${s.changed.join(', ')}. Show the new one and record their yes again`;
  return { ok: !final, message };
}

// Findings and proposals. Each measure reading leaves its findings in <outputBase>/measure-notes.jsonl: a dip or
// a replay at a beat, with the beat's shows, peak and length. One video's dip is a note; the same kind seen in two
// videos becomes a proposal. A proposal is printed and written, never applied: the owner approves each change.
// Kinds: plain-footage (footage under a voice line with no push-in, spotlight or annotation), end-card (a card in
// the closing run), else dip-<shows>; replays are replay-<peak or shows>.
import { DEFAULT_CHANNEL, rowChannel } from '../../core/lib/channel.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { hasPointing, isFootage } from '../../roughcut/lib/story.mjs';
import { timelineStarts } from '../../roughcut/lib/timeline.mjs';

const r2 = (x) => Math.round(x * 100) / 100;

/** The kind of a dip at beat index i of a raw cut. */
function dipKind(raw, i) {
  const b = raw.beats[i];
  let tail = raw.beats.length;
  while (tail > 0 && raw.beats[tail - 1].shows === 'card') tail--;
  if (b.shows === 'card' && i >= tail) return { kind: 'end-card', from: tail };
  if (isFootage(b) && String(b.voice ?? '').trim() && !hasPointing(b)) return { kind: 'plain-footage', from: i };
  return { kind: `dip-${b.shows ?? 'untagged'}`, from: i };
}

/** The findings of one reading: [{ channel, video, label, takenAt, type, kind, at, beat, beatLabel, shows, peak, lengthSec, intoSec, points }]. */
export function findingsOf(reading, { video, raw, config = null }) {
  const starts = timelineStarts(readCut(raw, { config }));
  const channel = config?.channel?.id ?? DEFAULT_CHANNEL;
  const one = (type, e) => {
    const i = e.beat - 1;
    const b = raw.beats[i] ?? {};
    const k = type === 'dip' ? dipKind(raw, i) : { kind: `replay-${b.peak ?? b.shows ?? 'untagged'}`, from: i };
    return {
      channel, video, label: reading.label, takenAt: reading.takenAt, type, kind: k.kind, at: e.at, beat: e.beat, beatLabel: b.label ?? '',
      shows: b.shows ?? null, peak: b.peak ?? null, lengthSec: r2(starts[i].end - starts[i].start), intoSec: r2(e.sec - starts[k.from].start), points: e.points,
    };
  };
  // beats cut off or removed by a tail trim are not in the upload: no finding for them
  const gone = new Set((reading.trim?.notInUpload ?? []).map((b) => b.beat));
  const keep = (e) => !gone.has(e.beat);
  return [...(reading.dips ?? []).filter(keep).map((e) => one('dip', e)), ...(reading.replays ?? []).filter(keep).map((e) => one('replay', e))];
}

/**
 * The notes file's text with this reading's findings in place of any earlier ones for the same channel, video and label.
 * video and label are passed, so a re-read that finds nothing still clears the old findings. A row with no channel is
 * agent-devlog's, so another channel's video with the same slug never replaces it.
 */
export function mergeNotes(text, findings, { video, label, channel = DEFAULT_CHANNEL }) {
  const drop = new Set([`${channel}\u0000${video}\u0000${label}`]);
  const kept = String(text ?? '')
    .split('\n')
    .filter(Boolean)
    .filter((l) => {
      try {
        const n = JSON.parse(l);
        return !drop.has(`${rowChannel(n)}\u0000${n.video}\u0000${n.label}`);
      } catch {
        return true;
      }
    });
  const lines = [...kept, ...findings.map((f) => JSON.stringify(f))];
  return lines.length ? `${lines.join('\n')}\n` : '';
}

/** Notes from the jsonl text; a line that is not JSON is skipped. */
export const readNotes = (text) =>
  String(text ?? '')
    .split('\n')
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    });

// The thresholds a kind can move: where it lives and what a finding says the value should be.
const MOVES = {
  'plain-footage': { key: 'story.thresholds.plainFootageSec', value: (n) => n.lengthSec, what: (to) => `dips at plain footage over ${to} s` },
  'end-card': { key: 'story.thresholds.endCardSec', value: (n) => n.intoSec, what: (to) => `dips ${to} s or more into the end cards` },
};

const get = (obj, key) => key.split('.').reduce((o, k) => o?.[k], obj);
const list = (xs) => (xs.length > 2 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs.join(' and '));

/**
 * notes: every finding so far; only the config's channel's rows count (a row with no channel is agent-devlog's).
 * Returns [{ kind, videos, change: { key, from, to } | null, text }] for each kind
 * seen in two or more videos. config is read for the current values; it is never changed here.
 */
export function proposalsFrom(notes, config) {
  const byKind = new Map();
  const mine = config?.channel?.id ?? DEFAULT_CHANNEL;
  for (const n of notes) {
    if (rowChannel(n) !== mine) continue;
    if (!byKind.has(n.kind)) byKind.set(n.kind, new Map());
    const videos = byKind.get(n.kind);
    // one finding per video: the latest reading wins
    if (!videos.has(n.video) || String(n.takenAt) > String(videos.get(n.video).takenAt)) videos.set(n.video, n);
  }
  const out = [];
  for (const [kind, videos] of byKind) {
    if (videos.size < 2) continue;
    const seen = [...videos.values()];
    const where = list(seen.map((n) => `${n.video} ${n.at}`));
    const move = MOVES[kind];
    if (move) {
      const from = get(config, move.key);
      const to = Math.floor(Math.min(...seen.map(move.value)));
      if (Number.isFinite(from) && to < from) {
        out.push({ kind, videos: seen.map((n) => n.video), change: { key: move.key, from, to }, text: `${move.key} ${from} -> ${to}: ${move.what(to)} in ${where}` });
        continue;
      }
      out.push({ kind, videos: seen.map((n) => n.video), change: null, text: `${kind} dips in ${where} are already past ${move.key} ${from}: the story check warns there; hold to it` });
      continue;
    }
    const about = kind.startsWith('replay-') ? `replays at ${kind.slice(7)} beats in ${where}: more of these` : `dips at ${kind.slice(4)} beats in ${where}: look at what those beats share`;
    out.push({ kind, videos: seen.map((n) => n.video), change: null, text: about });
  }
  return out;
}

/** measure/proposals.md */
export function formatProposals(proposals, { notes }) {
  const kinds = new Set(notes.map((n) => n.kind)).size;
  return [
    '# Measure proposals',
    '',
    `${notes.length} findings of ${kinds} kinds across ${new Set(notes.map((n) => n.video)).size} videos. A kind seen in two videos is a proposal. Nothing here is applied: the owner says yes to each change, and it lands as its own commit.`,
    '',
    ...(proposals.length ? proposals.map((p) => `- ${p.text}`) : ['No kind is seen in two videos yet.']),
    '',
  ].join('\n');
}

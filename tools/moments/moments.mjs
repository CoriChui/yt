#!/usr/bin/env node
// yt moments [--since T] [--until T] [--gaps]
//
// Mines the recording into moments for the edit: prompts to the agents, the end of each agent turn,
// self-corrections, tool errors and long tool runs (from the agent panes' session transcripts),
// markers (voided ones left out), recording events, and commits in the repos the agents work in. Each
// moment has an id and says where it is on disk: OBS files (approx where a file lost time) and casts
// (exact). Writes moments/moments.json (ids kept across reruns) and moments/moments.md. moments/ is
// untracked: it quotes transcripts. T is an ISO time or "HH:MM" today (default: today so far).
// yt moments digest [--ids a,b]: one line per named moment (all when no ids), with its footage ranges, for helper agents.
// --gaps adds a scratchpad Log row for each moment no footage covers, once per moment.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs';
import { mergeMoments } from './lib/ids.mjs';
import { appendGaps, collectMoments } from './lib/sources.mjs';
import { exitIfOff } from '../capture/lib/settings.mjs';

const digestArgs = process.argv.slice(2);
if (digestArgs[0] === 'digest') {
  const ii = digestArgs.indexOf('--ids');
  if (digestArgs.length > 1 && (ii !== 1 || !digestArgs[2] || digestArgs.length > 3)) { console.error('usage: yt moments digest [--ids a,b]'); process.exit(2); }
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
  const file = root && join(root, 'moments', 'moments.json');
  if (!file || !existsSync(file)) {
    console.error('yt moments digest: no moments/moments.json here (run yt moments first)');
    process.exit(1);
  }
  const { momentsDigest } = await import('./lib/digest.mjs');
  console.log(momentsDigest(JSON.parse(readFileSync(file, 'utf8')), ii > 0 ? digestArgs[2].split(',').filter(Boolean) : null));
  process.exit(0);
}

// a final video records nothing: the off line before any argument or OBS call
exitIfOff();

const args = process.argv.slice(2);
const usage = (msg = 'usage: yt moments [--since T] [--until T] [--gaps]') => {
  console.error(msg);
  process.exit(2);
};
const fail = (msg) => {
  console.error(`yt moments: ${msg}`);
  process.exit(1);
};
const opts = { gaps: false };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--gaps') opts.gaps = true;
  else if (args[i] === '--since' || args[i] === '--until') {
    if (!args[i + 1]) usage(`yt moments: ${args[i]} needs a time`);
    opts[args[i].slice(2)] = args[++i];
  } else usage();
}
const today = new Date();
const parseTime = (v, fallback, flag) => {
  if (!v) return fallback;
  if (/^\d{1,2}:\d{2}$/.test(v)) {
    const d = new Date(today);
    const [h, m] = v.split(':').map(Number);
    d.setHours(h, m, 0, 0);
    return d.getTime();
  }
  const t = Date.parse(v);
  if (!Number.isFinite(t)) usage(`yt moments: --${flag} takes an ISO time or HH:MM, not "${v}"`);
  return t;
};
const since = parseTime(opts.since, new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime(), 'since');
const until = parseTime(opts.until, Date.now(), 'until');

const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
if (!root) fail('run it in a video folder (no video.json found)');
const { config } = loadConfigOrExit(root, 'yt moments');

const r = collectMoments({ config, root, since, until });
const dir = join(root, 'moments');
mkdirSync(dir, { recursive: true });
const file = join(dir, 'moments.json');
let old = [];
if (existsSync(file)) {
  try {
    old = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(old)) fail(`${file} is not a list of moments; move it away and run again`);
  } catch (e) {
    fail(`${file}: ${e.message}`);
  }
}
const all = mergeMoments(old, r.moments, { voidedMarkers: r.voidedMarkers });
writeFileSync(file, JSON.stringify(all, null, 2) + '\n');

const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB');
const counts = {};
for (const m of r.moments) counts[m.kind] = (counts[m.kind] ?? 0) + 1;
const countText = Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ') || 'none';
writeFileSync(join(dir, 'moments.md'), [
  '# Moments',
  '',
  `${all.length} moments. OBS offsets marked (approx) are in a file that lost time. Cast offsets are exact.`,
  '',
  ...all.map((m) => `- **${clock(m.at)}** ${m.id} ${m.side} · ${m.kind} · ${String(m.text).replace(/\n/g, ' ')}${m.where?.length ? `\n  ${m.where.join(' · ')}` : ''}`),
  '',
].join('\n'));

const gaps = r.moments.filter((m) => !m.where.length);
console.log(`moments: ${r.moments.length} in this window (${countText}); ${all.length} in moments/moments.json`);
console.log(`sessions: ${r.sessions.map((s) => `${s.side} ${clock(new Date(s.from).toISOString())}-${clock(new Date(s.to).toISOString())}`).join(', ') || 'none found for the agent panes'}`);
if (r.nonInteractive) console.log(`sessions: ${r.nonInteractive} session${r.nonInteractive === 1 ? '' : 's'} skipped as not interactive (no user line with an entrypoint in moments.entrypoints; check that setting if this is wrong)`);
const skipped = Object.entries(r.skipped).map(([k, n]) => `${n} ${k}`).join(', ');
if (skipped) console.log(`transcript lines skipped: ${skipped}`);
console.log(gaps.length ? `gaps: ${gaps.length} moment${gaps.length === 1 ? '' : 's'} with no footage or cast` : 'gaps: none');
for (const g of gaps.slice(0, 10)) console.log(`  ${clock(g.at)} ${g.id} ${g.kind}: ${g.text}`);
if (opts.gaps && gaps.length) {
  const pad = join(root, 'scratchpad.md');
  if (!existsSync(pad)) console.log('gaps: no scratchpad.md here; add the gaps by hand');
  else {
    const out = appendGaps(readFileSync(pad, 'utf8'), gaps);
    if (out.added) writeFileSync(pad, out.text);
    console.log(out.added ? `gaps: ${out.added} row${out.added === 1 ? '' : 's'} added to the scratchpad Log` : 'gaps: already in the scratchpad (or it has no Log table)');
  }
}

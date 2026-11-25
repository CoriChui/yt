// Where moments come from. Each source reads one kind of record; the pure find.mjs functions turn it
// into moments. Sources: the agent panes' session transcripts, the marker log (voided markers left
// out), rec.log, the git history of the repos the agents work in, the capture cards and flags (with their
// R and F ids), and the footage on disk (OBS files and terminal casts) that says where each moment can be seen.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import { runtimeName } from '../../core/lib/foundation.mjs';
import { expandHome } from '../../core/lib/project.mjs';
import { readMarkers } from '../../marker/lib/log.mjs';
import { statePaths } from '../../rec/lib/state.mjs';
import { capturePaths, readCards, readFlags } from '../../capture/lib/store.mjs';
import { locate, markerMoments, recMoments, sortMoments, transcriptMoments } from './find.mjs';
import { momentId } from './ids.mjs';

/**
 * The transcript adapter. The runtime's log format can change, so a line it doesn't know (not JSON,
 * another type, a user or assistant line missing its time) is skipped and counted, never a crash.
 */
export function readTranscript(text) {
  const entries = [];
  const skipped = {};
  const skip = (why) => (skipped[why] = (skipped[why] ?? 0) + 1);
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      skip('not JSON');
      continue;
    }
    if (e?.type !== 'user' && e?.type !== 'assistant') skip(String(e?.type ?? 'line without a type'));
    else if (!e.timestamp || !Number.isFinite(Date.parse(e.timestamp))) skip(`${e.type} line without a timestamp`);
    else {
      const content = e.message?.content;
      if (Array.isArray(content) && content.some((b) => b == null)) {
        for (const b of content) if (b == null) skip('null content block');
        e = { ...e, message: { ...e.message, content: content.filter((b) => b != null) } };
      }
      entries.push(e);
    }
  }
  return { entries, skipped };
}

/** The runtime keeps one folder of session logs per working folder, named by the path with every other character a dash. */
export function sessionLogDir(base, cwd) {
  return join(base, cwd.replace(/[^a-zA-Z0-9]/g, '-'));
}

const readJsonLines = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

function castFootage(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.cast')).flatMap((f) => {
    try {
      const text = readFileSync(join(dir, f), 'utf8');
      const nl = text.indexOf('\n');
      const header = JSON.parse(text.slice(0, nl));
      let t = 0;
      // one bad line (a partial last line after a crash) is skipped, not the whole cast
      for (const line of text.slice(nl + 1).split('\n')) {
        if (!line.trim()) continue;
        try {
          const step = JSON.parse(line)[0];
          if (Number.isFinite(step)) t += step;
        } catch {}
      }
      return [{ name: `cast ${f}`, start: header.timestamp * 1000, wallMs: t * 1000, approx: false }];
    } catch {
      return [];
    }
  });
}

/** OBS files named by their start time ("2026-11-09 10-00-00.mp4"); a file that lost time is marked approx. */
function obsFootage(dir, run, approxMs) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    const m = f.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2})-(\d{2})-(\d{2})( [\w-]+)?\.(mp4|mov|mkv)$/);
    if (!m) return [];
    const start = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
    const wallMs = statSync(join(dir, f)).mtimeMs - start;
    const probe = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(dir, f)]);
    const durMs = Number(String(probe.stdout ?? '').trim()) * 1000;
    if (!Number.isFinite(durMs) || durMs <= 0) return [];
    return [{ name: `OBS ${f}`, start, wallMs, approx: wallMs - durMs > approxMs }];
  });
}

const defaultRun = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' });

/**
 * ctx: { config, root, since, until (ms), run(cmd, args) -> { status, stdout }, home }.
 * Returns { moments: [{ id, at (ISO), side, kind, text, marker?, where }], sessions, footage, skipped, voidedMarkers,
 * nonInteractive (sessions in the window left out as not interactive: a renamed entrypoint shows here) }.
 */
export function collectMoments({ config, root, since, until, run = defaultRun, home = homedir() }) {
  const mc = config.moments ?? {};
  const panes = (config.recording?.panes ?? []).filter((p) => p.agent);
  const logsBase = mc.sessionLogs ? expandHome(mc.sessionLogs, home) : join(home, `.${runtimeName()}`, 'projects');
  const entrypoints = mc.entrypoints ?? ['cli'];
  let moments = [];
  const sessions = [];
  const skipped = {};
  let nonInteractive = 0;

  for (const pane of panes) {
    const dir = sessionLogDir(logsBase, resolve(root, pane.cwd ?? '.'));
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) {
      const t = readTranscript(readFileSync(join(dir, f), 'utf8'));
      for (const [k, n] of Object.entries(t.skipped)) skipped[k] = (skipped[k] ?? 0) + n;
      // interactive sessions only: a headless test run is not a story beat
      const interactive = t.entries.some((e) => e.type === 'user' && entrypoints.includes(e.entrypoint));
      const stamps = t.entries.map((e) => Date.parse(e.timestamp));
      if (!stamps.length || Math.max(...stamps) < since || Math.min(...stamps) > until) continue;
      if (!interactive) {
        nonInteractive++;
        continue;
      }
      sessions.push({ side: pane.name, file: f, from: Math.min(...stamps), to: Math.max(...stamps) });
      moments.push(...transcriptMoments(t.entries, pane.name, { longToolMs: mc.longToolMs, turnGapMs: mc.turnGapMs }));
    }
  }

  const paths = statePaths(config, root);
  const markerText = readJsonLines(paths.markers);
  moments.push(...markerMoments(readMarkers(markerText)));
  const voidedMarkers = new Set(markerText.split('\n').flatMap((l) => { try { const e = JSON.parse(l); return e?.void ? [e.void] : []; } catch { return []; } }));
  if (existsSync(paths.log)) moments.push(...recMoments(readFileSync(paths.log, 'utf8')));

  moments.push(...captureMoments(capturePaths(config, root)));

  const repos = new Set();
  for (const pane of panes) {
    const top = run('git', ['-C', resolve(root, pane.cwd ?? '.'), 'rev-parse', '--show-toplevel']);
    if (top.status === 0) repos.add(String(top.stdout).trim());
  }
  for (const repo of repos) {
    const log = run('git', ['-C', repo, 'log', '--since', new Date(since).toISOString(), '--format=%aI%x09%s']);
    if (log.status !== 0) continue;
    for (const line of String(log.stdout).split('\n').filter(Boolean)) {
      const [iso, subject] = line.split('\t');
      moments.push({ at: Date.parse(iso), side: 'repo', kind: 'commit', text: subject });
    }
  }

  const footage = [
    ...(mc.footageDirs ?? []).flatMap((d) => obsFootage(expandHome(d, home), run, mc.approxMs ?? 30_000)),
    ...castFootage(join(root, 'casts')),
  ];
  moments = sortMoments(moments)
    .filter((m) => m.at >= since && m.at <= until)
    .map((m) => {
      const out = { at: new Date(m.at).toISOString(), side: m.side, kind: m.kind, text: m.text };
      const refs = { ...(m.marker ? { marker: m.marker } : {}), ...(m.card ? { card: m.card } : {}), ...(m.flag ? { flag: m.flag } : {}) };
      return { id: momentId(out), ...out, ...refs, where: locate(m.at, footage) };
    });
  return { moments, sessions, footage, skipped, voidedMarkers, nonInteractive };
}

const oneLine = (s, max = 120) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}...` : t;
};

/**
 * The capture cards (an owner request, at the time it was asked) and the moment flags, each with its card or flag
 * id. The text is only what never changes (the id and the owner's words or the flag's words), so moment ids stay put
 * when a card gets its note or a flag its yes.
 */
export function captureMoments(paths) {
  const out = [];
  for (const c of readCards(paths)) {
    const at = Date.parse(c.promptAt);
    if (Number.isFinite(at)) out.push({ at, side: 'owner', kind: 'card', card: c.id, text: `${c.id}: ${oneLine(c.words)}` });
  }
  for (const f of readFlags(paths)) {
    const at = Date.parse(f.at);
    if (Number.isFinite(at)) out.push({ at, side: 'capture', kind: 'flag', flag: f.id, ...(f.card ? { card: f.card } : {}), text: `${f.id}: ${oneLine(f.what)}${f.storyboard ? ' (on the storyboard)' : ''}` });
  }
  return out;
}

const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const clock = (iso) => new Date(iso).toLocaleTimeString('en-GB');

/**
 * Adds one scratchpad Log row per gap (a moment no footage or cast covers), at the end of the Log
 * table, never twice for the same id. Returns { text, added }; added is 0 when there is no Log table.
 */
export function appendGaps(text, gaps) {
  const lines = text.split('\n');
  const head = lines.findIndex((l) => /^##\s+Log\b/.test(l));
  if (head < 0) return { text, added: 0 };
  let first = head + 1;
  while (first < lines.length && !lines[first].startsWith('|') && !lines[first].startsWith('#')) first++;
  if (first >= lines.length || !lines[first].startsWith('|')) return { text, added: 0 };
  let end = first;
  while (end + 1 < lines.length && lines[end + 1].startsWith('|')) end++;
  const fresh = gaps.filter((g) => !text.includes(g.id));
  const rows = fresh.map((g) => `| ${clock(g.at)} | none | no footage covers moment ${g.id} (${cell(g.kind)}: ${cell(g.text)}) | | capture gap: say it once in the voice or the description |`);
  lines.splice(end + 1, 0, ...rows);
  return { text: lines.join('\n'), added: rows.length };
}

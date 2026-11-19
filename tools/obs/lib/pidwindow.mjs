// Finding a terminal's window by the process that owns it, for yt obs window --pid / --self. OBS lists
// windows by name ("[Ghostty] title") and the title of an agent's own window keeps changing, so a name
// pattern can't hold it. macOS knows the owner pid of every window (CGWindowList), and OBS's window id
// is that list's window number, so a pid gives the id. One terminal process can own many windows
// (Ghostty owns all of its windows): a pid with more than one candidate is refused, never guessed,
// unless a title part narrows it. --self goes further for that case: it sets a unique marker title on
// the caller's own tty and sees which window took it.
import { spawnSync } from 'node:child_process';

const MIN_W = 200;
const MIN_H = 100;

/** `ps -A -o pid=,ppid=,tty=,command=` -> Map(pid -> { pid, ppid, tty, command }). */
export function parsePs(text) {
  const table = new Map();
  for (const line of String(text).split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (m) table.set(Number(m[1]), { pid: Number(m[1]), ppid: Number(m[2]), tty: m[3] === '??' || m[3] === '-' ? null : m[3], command: m[4] });
  }
  return table;
}

/**
 * Walks up from `from`: the nearest ancestor that is a macOS app (its command is inside an .app bundle),
 * and the first tty on the way (the terminal's pty the caller is on). -> { app: pid, tty } or null when no
 * app is above the caller (a daemonised zellij server has none: its parent is launchd).
 */
export function terminalOf(table, from) {
  let tty = null;
  const seen = new Set();
  for (let p = table.get(from); p && !seen.has(p.pid); p = table.get(p.ppid)) {
    seen.add(p.pid);
    tty ??= p.tty;
    if (/\.app\/Contents\/MacOS\//.test(p.command)) return { app: p.pid, tty };
  }
  return null;
}

/** The windows of `pid` that look like terminal windows: normal layer, not a sliver or a popup. */
export function windowsOf(list, pid) {
  return list.filter((w) => w.pid === pid && w.layer === 0 && w.w >= MIN_W && w.h >= MIN_H).map((w) => ({ id: w.id, title: w.title ?? '', w: w.w, h: w.h }));
}

const describe = (ws) => ws.map((w) => `${w.id} "${w.title || '(no title)'}" ${w.w}x${w.h}`).join('; ');

/**
 * The one window of `pid`, narrowed by a part of its title when given. -> { id, title } or { error }.
 * Titles are empty when the terminal app lacks the Screen Recording permission: then a pid with several
 * windows can't be told apart, and that is said.
 */
export function pickByPid(list, pid, title) {
  const all = windowsOf(list, pid);
  if (!all.length) return { error: `process ${pid} owns no window (is it a terminal app that is still open? only normal windows count)` };
  const hits = title ? all.filter((w) => w.title.toLowerCase().includes(title.toLowerCase())) : all;
  if (hits.length === 1) return hits[0];
  if (!hits.length) return { error: `process ${pid} has no window whose title has "${title}". Its windows: ${describe(all)}` };
  const blank = hits.every((w) => !w.title);
  return { error: `process ${pid} owns ${hits.length} windows, so it can't tell which to capture: ${describe(hits)}. ${blank ? 'Their titles are empty: allow the terminal app under Screen Recording so titles can be read. ' : ''}Narrow it with --title <part of the title>${title ? '' : ', or use --self from the window you want'}.` };
}

const osc = (text) => `\u001b]2;${text}\u0007`;

/**
 * The window the caller is typing in. One window for the app: that one. Several: a unique marker title is
 * written to the caller's tty and the window that took it is the answer; its old title is put back.
 * io: { ps(), windows() -> CGWindowList rows, writeTty(tty, text), sleep(ms), marker() }
 * -> { id, title, app } or { error }
 */
export async function selfWindow({ io, from }) {
  const table = parsePs(io.ps());
  const term = terminalOf(table, from);
  if (!term) return { error: 'no terminal app above this process, so its window is unknown (inside zellij or a daemon?). Give the terminal app\'s pid with --pid (and --title)' };
  const all = windowsOf(io.windows(), term.app);
  if (!all.length) return { error: `the terminal app (pid ${term.app}) owns no window` };
  if (all.length === 1) return { ...all[0], app: term.app };
  if (!term.tty) return { error: `the terminal app (pid ${term.app}) owns ${all.length} windows and the caller has no tty to mark its own. Use --pid ${term.app} --title <part of the window's title>` };
  const before = new Map(all.map((w) => [w.id, w.title]));
  const mark = io.marker();
  io.writeTty(term.tty, osc(mark));
  let hit = null;
  for (let i = 0; i < 10 && !hit; i++) {
    await io.sleep(100);
    hit = windowsOf(io.windows(), term.app).filter((w) => w.title === mark);
    hit = hit.length ? hit : null;
  }
  if (!hit) return { error: `marked the caller's tty but no window of pid ${term.app} took the title (a multiplexer or the app may hold titles back). Use --pid ${term.app} --title <part of the window's title>` };
  if (hit.length > 1) return { error: `${hit.length} windows took the marker title, so it can't tell which is the caller's` };
  const w = hit[0];
  io.writeTty(term.tty, osc(before.get(w.id) ?? ''));
  return { id: w.id, title: before.get(w.id) ?? '', app: term.app, w: w.w, h: w.h };
}

const JXA = `ObjC.import('CoreGraphics');
const l = ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionAll, 0)).js;
const out = [];
for (const w of l) { const d = w.js; const b = d.kCGWindowBounds.js;
  out.push({ pid: d.kCGWindowOwnerPID.js, id: d.kCGWindowNumber.js, layer: d.kCGWindowLayer.js, title: d.kCGWindowName ? d.kCGWindowName.js : '', w: Math.round(b.Width.js), h: Math.round(b.Height.js) }); }
JSON.stringify(out);`;

/** Every window macOS knows (CoreGraphics through JavaScript for Automation). Throws when it can't read them. */
export function listWindows() {
  const r = spawnSync('osascript', ['-l', 'JavaScript', '-e', JXA], { encoding: 'utf8', timeout: 10_000 });
  if (r.status !== 0) throw new Error(`could not list the windows: ${(r.stderr || '').trim() || 'osascript failed'}`);
  return JSON.parse(r.stdout);
}

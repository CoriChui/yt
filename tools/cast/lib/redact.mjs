// Draws over private text in a cast: tokens and keys, the user and host names, the home path and the
// video's own words (redact-terms.txt). Each character is covered by a block of the same width in the
// cell's own background colour, so nothing moves and the patch blends in, never a blur. Matching reads the
// output as one stream of visible text, so a term split over two events or broken up by colour codes is
// still found. Title, folder and host sequences are dropped first (dropTitles).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { dropTitles, TITLE_OSC } from './cast.mjs';

const BLOCK = '\u2588';
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// One escape sequence at a position: CSI, OSC (ended by BEL or ST, or cut off), DCS/SOS/PM/APC, or a short
// ESC sequence. A lone ESC at the end counts as one too.
const ESC_AT = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[PX^_][^\x1b]*(?:\x1b\\)?|[ -/]*[0-~])?/y;

// --- matchers -------------------------------------------------------------------------------------------

/** Terms from a terms file: one per line, # comments. Any case; a space, dash or underscore may be any of them or none. */
export function termMatchers(text) {
  return String(text ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((term) => ({
      kind: 'term',
      re: new RegExp([...term].map((c) => (/[ _-]/.test(c) ? '[ \\t_-]?' : escapeRe(c))).join(''), 'giu'),
    }));
}

const START = '(?<![A-Za-z0-9])';
const SHAPES = [
  ['GitHub token', `${START}gh[pousr]_[A-Za-z0-9]{30,}`, 'g'],
  ['GitHub token', `${START}github_pat_[A-Za-z0-9_]{22,}`, 'g'],
  ['GitLab token', `${START}glpat-[A-Za-z0-9_-]{20,}`, 'g'],
  ['API key', `${START}sk-[A-Za-z0-9_-]{20,}`, 'g'],
  ['Slack token', `${START}xox[bap]-[A-Za-z0-9-]{10,}`, 'g'],
  ['AWS key', `${START}AKIA[0-9A-Z]{16}(?![A-Za-z0-9])`, 'g'],
  ['Epidemic key', `${START}epidemic_live_[A-Za-z0-9_-]{8,}`, 'g'],
  // only the value: the name before it stays readable
  ['secret value', `(?<=(?:token|key|secret)=["']?)[A-Za-z0-9+/_.-]{20,}={0,2}`, 'gi'],
  ['secret value', `(?<=authorization:[ \\t]*(?:(?:bearer|basic|token)[ \\t]+)?)[A-Za-z0-9._~+/-]{16,}={0,2}`, 'gi'],
];
const WORD = (s) => `(?<![A-Za-z0-9_-])${escapeRe(s)}(?![A-Za-z0-9_-])`;

/** The machine's own user, host and home, as builtinMatchers wants them. */
export function whoAmI() {
  let user = '';
  try {
    user = os.userInfo().username;
  } catch {}
  return { user, host: os.hostname(), home: os.homedir() };
}

/**
 * Token shapes, plus the user name, host name (whole and its first part) and home path when given.
 * Names shorter than 3 letters and "localhost" are skipped: they would match ordinary words.
 */
export function builtinMatchers({ user, host, home } = {}) {
  const out = SHAPES.map(([kind, src, flags]) => ({ kind, re: new RegExp(src, flags) }));
  if (home && home.length > 1) out.push({ kind: 'home path', re: new RegExp(`${escapeRe(home.replace(/\/+$/, ''))}(?![A-Za-z0-9_-])`, 'gi') });
  if (user && user.length >= 3) out.push({ kind: 'user name', re: new RegExp(WORD(user), 'gi') });
  const hosts = host ? [...new Set([host, host.split('.')[0]])] : [];
  for (const h of hosts) if (h.length >= 3 && h.toLowerCase() !== 'localhost') out.push({ kind: 'host name', re: new RegExp(WORD(h), 'gi') });
  return out;
}

/** The terms files (each --terms, plus the video's redact-terms.txt when there is one) and the built-ins. */
export function videoMatchers({ root = null, termFiles = [], who = whoAmI() } = {}) {
  const files = termFiles.map((f) => path.resolve(f));
  const own = root ? path.join(root, 'redact-terms.txt') : null;
  if (own && fs.existsSync(own) && !files.includes(own)) files.push(own);
  const matchers = files.flatMap((f) => termMatchers(fs.readFileSync(f, 'utf8')));
  return { matchers: [...matchers, ...builtinMatchers(who)], files };
}

/** Every match in a plain string, overlaps merged (the earliest start wins, then the longest, then list order). */
function findAll(plain, matchers) {
  const hits = [];
  matchers.forEach(({ kind, re }, order) => {
    re.lastIndex = 0;
    for (const m of plain.matchAll(re)) if (m[0].length) hits.push({ start: m.index, end: m.index + m[0].length, kind, order });
  });
  hits.sort((a, b) => a.start - b.start || b.end - a.end || a.order - b.order);
  const merged = [];
  for (const h of hits) {
    const last = merged.at(-1);
    if (last && h.start < last.end) last.end = Math.max(last.end, h.end);
    else merged.push({ ...h });
  }
  return merged;
}

// --- widths ---------------------------------------------------------------------------------------------

const WIDE = [[0x1100, 0x115f], [0x2e80, 0x303e], [0x3041, 0x33ff], [0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xa000, 0xa4cf], [0xac00, 0xd7a3],
  [0xf900, 0xfaff], [0xfe30, 0xfe4f], [0xff00, 0xff60], [0xffe0, 0xffe6], [0x1f300, 0x1f64f], [0x1f900, 0x1f9ff], [0x20000, 0x3fffd]];

/** Terminal cells one character takes: 0 for controls and marks, 2 for wide (CJK, emoji), else 1. */
export function charWidth(ch) {
  const cp = ch.codePointAt(0);
  if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if (/[\p{Mn}\p{Me}\p{Cf}]/u.test(ch)) return 0;
  if (WIDE.some(([a, b]) => cp >= a && cp <= b) || /\p{Emoji_Presentation}/u.test(ch)) return 2;
  return 1;
}

// --- the output stream ----------------------------------------------------------------------------------

const DEFAULT_SGR = Object.freeze({ attrs: Object.freeze([]), rev: false, fg: null, bg: null });
const ATTR_OFF = { 22: ['1', '2'], 23: ['3'], 24: ['4'], 25: ['5', '6'], 28: ['8'], 29: ['9'], 55: ['53'] };

/** The colour state after one SGR sequence's parameters. */
function applySgr(st, params) {
  const p = params === '' ? ['0'] : params.split(';');
  let attrs = new Set(st.attrs);
  let { rev, fg, bg } = st;
  for (let k = 0; k < p.length; k++) {
    const raw = p[k];
    if (raw.includes(':')) {
      // colon forms: 38:5:n, 38:2::r:g:b (or 38:2:r:g:b), 4:3 underline styles
      const sub = raw.split(':');
      const c = Number(sub[0]);
      if (c === 38 || c === 48) {
        const spec = sub[1] === '5' ? `${c};5;${sub[2]}` : sub[1] === '2' ? `${c};2;${sub.slice(-3).join(';')}` : null;
        if (spec && c === 38) fg = spec;
        if (spec && c === 48) bg = spec;
      } else if (c === 4) {
        if (sub[1] === '0') attrs.delete('4');
        else attrs.add('4');
      }
      continue;
    }
    const n = raw === '' ? 0 : Number(raw);
    if (n === 0) {
      attrs = new Set();
      rev = false;
      fg = null;
      bg = null;
    } else if (n === 38 || n === 48) {
      let spec = null;
      if (p[k + 1] === '5') {
        spec = `${n};5;${p[k + 2]}`;
        k += 2;
      } else if (p[k + 1] === '2') {
        spec = `${n};2;${p[k + 2]};${p[k + 3]};${p[k + 4]}`;
        k += 4;
      }
      if (n === 38) fg = spec;
      else bg = spec;
    } else if ((n >= 30 && n <= 37) || (n >= 90 && n <= 97)) fg = String(n);
    else if (n === 39) fg = null;
    else if ((n >= 40 && n <= 47) || (n >= 100 && n <= 107)) bg = String(n);
    else if (n === 49) bg = null;
    else if (n === 7) rev = true;
    else if (n === 27) rev = false;
    else if ([1, 2, 3, 4, 5, 6, 8, 9, 53].includes(n)) attrs.add(String(n));
    else if (ATTR_OFF[n]) for (const a of ATTR_OFF[n]) attrs.delete(a);
  }
  return Object.freeze({ attrs: Object.freeze([...attrs].sort((a, b) => a - b)), rev, fg, bg });
}

const sgr = (parts) => `\x1b[${parts.join(';')}m`;
const restore = (st) => sgr(['0', ...st.attrs, ...(st.rev ? ['7'] : []), ...(st.fg ? [st.fg] : []), ...(st.bg ? [st.bg] : [])]);
const toBg = (fg) => (fg.startsWith('38;') ? `48;${fg.slice(3)}` : String(Number(fg) + 10));
const toFg = (bg) => (bg.startsWith('48;') ? `38;${bg.slice(3)}` : String(Number(bg) - 10));

/** The default background and foreground from an agg theme given as hex colours ("bg,fg,palette..."); null for a named theme. */
function themeColours(theme) {
  if (typeof theme !== 'string' || !/^[0-9a-f]{6}(,[0-9a-f]{6})+$/i.test(theme.trim())) return null;
  const [bg, fg] = theme.trim().split(',').map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(';'));
  return { bg: `38;2;${bg}`, fg: `38;2;${fg}` };
}

/** The SGR that paints a block in the colour the cell shows behind its text, or a plain reset when that colour is unknown. */
function patchColour(st, theme) {
  if (st.rev && st.fg) return sgr(['0', st.fg, toBg(st.fg)]);
  if (st.rev) return theme ? sgr(['0', theme.fg, toBg(theme.fg)]) : sgr(['0']);
  if (st.bg) return sgr(['0', toFg(st.bg), st.bg]);
  return theme ? sgr(['0', theme.bg]) : sgr(['0']);
}

/**
 * Splits a stream into visible characters, each with its place in the stream and the colour state it is
 * drawn with. `plain` is the visible text; `unit[k]` is the character behind UTF-16 unit k of `plain`.
 */
function tokenize(stream) {
  const chars = [];
  const unit = [];
  let plain = '';
  let st = DEFAULT_SGR;
  let i = 0;
  while (i < stream.length) {
    if (stream[i] === '\x1b') {
      ESC_AT.lastIndex = i;
      const m = ESC_AT.exec(stream);
      const seq = m[0];
      const csi = /^\x1b\[([0-9;:]*)m$/.exec(seq);
      if (csi) st = applySgr(st, csi[1]);
      i += seq.length;
      continue;
    }
    const ch = String.fromCodePoint(stream.codePointAt(i));
    for (let u = 0; u < ch.length; u++) unit.push(chars.length);
    chars.push({ s: i, e: i + ch.length, ch, st });
    plain += ch;
    i += ch.length;
  }
  return { chars, unit, plain };
}

/** Matches in a stream: [{ start, end (character indices), kind, text }]. */
function streamMatches(tok, matchers) {
  return findAll(tok.plain, matchers).map((h) => ({
    start: tok.unit[h.start],
    end: tok.unit[h.end - 1] + 1,
    kind: h.kind,
    text: tok.plain.slice(h.start, h.end),
  }));
}

const coverable = (ch) => !/^[\s\p{Cc}]$/u.test(ch);

/**
 * The edits that draw over the matched characters: runs of neighbouring characters with no escape between
 * them and inside one event, each replaced by blocks of the same width. Spaces and controls are left as they are.
 */
function patchEdits(tok, matches, eventOf, paint) {
  const edits = [];
  for (const m of matches) {
    let run = null;
    for (let c = m.start; c < m.end; c++) {
      const x = tok.chars[c];
      if (!coverable(x.ch)) {
        run = null;
        continue;
      }
      if (run && run.e === x.s && eventOf(run.s) === eventOf(x.s)) {
        run.e = x.e;
        run.w += charWidth(x.ch);
      } else {
        run = { s: x.s, e: x.e, w: charWidth(x.ch), st: x.st };
        edits.push(run);
      }
    }
  }
  return edits.map((r) => ({ s: r.s, e: r.e, text: paint(r.st, BLOCK.repeat(r.w)) }));
}

function applyEdits(s, edits, base = 0) {
  let out = '';
  let at = 0;
  for (const ed of edits) {
    out += s.slice(at, ed.s - base) + ed.text;
    at = ed.e - base;
  }
  return out + s.slice(at);
}

/** Draws over a plain string (a title, typed input, a marker) with blocks in the current colour. */
function redactPlain(s, matchers) {
  const tok = tokenize(s);
  const matches = streamMatches(tok, matchers);
  const edits = patchEdits(tok, matches, () => 0, (_st, blocks) => blocks);
  return { text: applyEdits(s, edits), count: matches.length, matches };
}

const HEADER_TEXT = ['title', 'command'];
const WHERE = { i: 'input', m: 'marker' };

/** Where each event starts in time, and its output as one stream with each event's offset. */
function layout(events) {
  const times = [];
  let t = 0;
  for (const e of events) times.push(Number((t += e[0]).toFixed(6)));
  const outs = [];
  let stream = '';
  events.forEach((e, idx) => {
    if (e[1] !== 'o') return;
    outs.push({ idx, off: stream.length, len: e[2].length });
    stream += e[2];
  });
  const eventOf = (pos) => {
    let lo = 0;
    let hi = outs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (outs[mid].off <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  return { times, outs, stream, eventOf };
}

/**
 * Every private match in a cast, after title sequences are dropped: [{ t, where, kind, text }], where is
 * output, input, marker, title or command; t is seconds into the cast. Sorted by time.
 */
export function scanCast(cast, matchers) {
  const { header, events } = dropTitles(cast);
  const found = [];
  for (const k of HEADER_TEXT) {
    if (typeof header[k] === 'string') for (const m of redactPlain(header[k], matchers).matches) found.push({ t: 0, seq: -1, where: k, kind: m.kind, text: m.text });
  }
  const { times, outs, stream, eventOf } = layout(events);
  const tok = tokenize(stream);
  for (const m of streamMatches(tok, matchers)) {
    const o = outs[eventOf(tok.chars[m.start].s)];
    found.push({ t: times[o.idx], seq: o.idx, where: 'output', kind: m.kind, text: m.text });
  }
  events.forEach((e, idx) => {
    if (!WHERE[e[1]] || typeof e[2] !== 'string') return;
    for (const m of redactPlain(e[2], matchers).matches) found.push({ t: times[idx], seq: idx, where: WHERE[e[1]], kind: m.kind, text: m.text });
  });
  return found.sort((a, b) => a.seq - b.seq).map(({ seq, ...f }) => f);
}

/**
 * A copy of the cast with title sequences dropped, the header env removed and every match drawn over:
 * in output with blocks in the cell's background colour (from the SGR state, or the theme's colours for
 * the default background), elsewhere with plain blocks. Returns { cast, count }.
 */
export function redactCast(cast, matchers, { theme } = {}) {
  const colours = themeColours(theme);
  const { header, events } = dropTitles(cast);
  let count = 0;
  const head = { ...header };
  delete head.env;
  for (const k of HEADER_TEXT) {
    if (typeof head[k] !== 'string') continue;
    const r = redactPlain(head[k], matchers);
    head[k] = r.text;
    count += r.count;
  }
  const { outs, stream, eventOf } = layout(events);
  const tok = tokenize(stream);
  const matches = streamMatches(tok, matchers);
  count += matches.length;
  const edits = patchEdits(tok, matches, eventOf, (st, blocks) => patchColour(st, colours) + blocks + restore(st));
  const byEvent = new Map();
  for (const ed of edits) {
    const o = outs[eventOf(ed.s)];
    if (!byEvent.has(o.idx)) byEvent.set(o.idx, []);
    byEvent.get(o.idx).push(ed);
  }
  const out = events.map((e, idx) => {
    if (e[1] === 'o') {
      const eds = byEvent.get(idx);
      return eds ? [e[0], e[1], applyEdits(e[2], eds, outs[eventOf(eds[0].s)].off)] : e;
    }
    if (WHERE[e[1]] && typeof e[2] === 'string') {
      const r = redactPlain(e[2], matchers);
      count += r.count;
      return [e[0], e[1], r.text];
    }
    return e;
  });
  return { cast: { header: head, events: out }, count };
}

/** How many title, folder and host sequences dropTitles takes out of a cast's output. */
export function countTitles(cast) {
  return (cast.events.filter((e) => e[1] === 'o').map((e) => e[2]).join('').match(TITLE_OSC) ?? []).length;
}

// --- checking ---------------------------------------------------------------------------------------------

// The re-check strips codes with its own pattern rather than the tokenizer above, so a bug there does not hide here.
const STRIP = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[PX^_][^\x1b]*(?:\x1b\\)?|\x1b[ -/]*[0-~]?/g;

/** What is still readable in a cast's text (output, input, markers, title), masked. Empty when clean. */
export function recheck(cast, matchers) {
  const texts = [
    cast.events.filter((e) => e[1] === 'o').map((e) => e[2]).join(''),
    ...cast.events.filter((e) => WHERE[e[1]] && typeof e[2] === 'string').map((e) => e[2]),
    ...HEADER_TEXT.map((k) => cast.header[k]).filter((v) => typeof v === 'string'),
  ];
  return texts.flatMap((t) => {
    const plain = t.replace(STRIP, '');
    return findAll(plain, matchers).map((h) => mask(plain.slice(h.start, h.end)));
  });
}

/** A match shown without giving it away: its first few characters, stars for the rest, and its length. */
export function mask(text) {
  const cps = [...text];
  const keep = Math.min(4, Math.floor(cps.length / 4));
  return `${cps.slice(0, keep).join('')}${'*'.repeat(Math.min(40, cps.length - keep))} (${cps.length} chars)`;
}

/** The rendered width of each line of terminal output (codes stripped, wide characters counted as two). */
export function lineWidths(text) {
  return tokenize(text)
    .plain.split('\n')
    .map((line) => [...line].reduce((w, ch) => w + charWidth(ch), 0));
}

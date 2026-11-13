// Draws over private text in a cast: tokens and keys, the user and host names, the home path and the
// video's own words (redact-terms.txt). Each character is covered by a block of the same width in the
// cell's own background colour, so nothing moves and the patch blends in, never a blur.
//
// Matching reads the output as one stream of visible text, in two views: the text as written (so a term
// split over two events or broken up by colour codes is found), and the text as the screen shows it, with
// hard line wraps joined (a newline plus indent or a box border, as TUIs wrap long lines) and backspace
// corrections applied. The stream is read in windows of a few MB that overlap, so a cast of any size runs
// in bounded memory. Title, folder, clipboard and link-target sequences are dropped or blanked first.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { dropOsc, TITLE_OSC } from './cast.mjs';

const BLOCK = '█';
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// One escape sequence at a position: CSI, OSC (ended by BEL or ST, cut off by ESC, or aborted by CAN or SUB,
// after which the text shows again), DCS/SOS/PM/APC, or a short ESC sequence. A lone ESC counts as one too.
// The 8-bit forms of CSI (0x9B) and OSC (0x9D) count as well: a terminal reads them the same way.
const ESC_AT = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b\x18\x1a]*(?:\x07|\x1b\\)?|[PX^_][^\x1b]*(?:\x1b\\)?|[ -/]*[0-~])?|\x9b[0-?]*[ -/]*[@-~]?|\x9d[^\x07\x1b\x18\x1a\x9c]*(?:\x07|\x1b\\|\x9c)?/y;
const ESC_START = /[\x1b\x9b\x9d]/g;
const SGR_SEQ = /^(?:\x1b\[|\x9b)([0-9;:]*)m$/;

// What the redacted copy drops on top of the titles: OSC 52 (clipboard), all of OSC 1337 (iTerm2: user
// variables, folders, files) and OSC 3008 (systemd context: user, cwd). An OSC 8 link keeps its text and loses
// its target.
// CAN and SUB abort an OSC and the text after them shows, so they are never swallowed.
const REDACT_OSC = /\x1b\](?:(?:[01267]|633|1337|52|3008);[^\x07\x1b\x18\x1a]*|8;[^;\x07\x1b\x18\x1a]*;[^\x07\x1b\x18\x1a]*)(?:\x07|\x1b\\|(?=\x1b))/g;
const redactOsc = (m) => (m.startsWith('\x1b]8;') ? '\x1b]8;;\x07' : '');

// A hard wrap: optional trailing spaces and a right border, the line break, then a left border and indent.
const BORDER = '[\\u2502\\u2503\\u2551\\u2506\\u2507\\u250a\\u250b\\u254e\\u254f|]';
const WRAP_SRC = `[ \\t]*${BORDER}?[ \\t]*\\r?\\n[ \\t]*${BORDER}?[ \\t]*`;

const WINDOW_RAW = 1 << 21; // stream units read per window, more when a window has little visible text
const OVERLAP = 4096; // visible units carried into the next window: a match up to this long is always seen whole
const LOOKBEHIND = 256; // context before a window's first accepted match, for look-behinds and the name before a value

// --- matchers -------------------------------------------------------------------------------------------

/** Terms from a terms file: one per line, # comments. Any case; a space, dash, underscore or no-break space may be any of them or none. */
export function termMatchers(text) {
  return String(text ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((term) => ({
      kind: 'term',
      len: term.length,
      re: new RegExp([...term].map((c) => (/[ _\u00a0-]/.test(c) ? '[ \\t\\u00a0_-]?' : escapeRe(c))).join(''), 'giu'),
    }));
}

const START = '(?<![A-Za-z0-9])';
// a value after a name: the name and separator are matched, only group 1 is drawn over
const NAMED = (names, value) => `(?:${names})["']?[ \\t]*[:=][ \\t]*["']?(${value})`;
const B64 = (min) => `(?:[A-Za-z0-9+/_.~-]|%[0-9A-Fa-f]{2}){${min},}={0,2}`;
// after "key" a dotted value is a config name (editor.formatOnSave), so the value class has no dot
const KEYVAL = (min) => `(?:[A-Za-z0-9+/_~-]|%[0-9A-Fa-f]{2}){${min},}={0,2}`;
// a password is anything but spaces, quotes, separators and the block characters the copy draws
const PASSVAL = `[^\\s"'&;,<>\\u2580-\\u259f]{6,}`;

/**
 * A value that looks generated, as keys and tokens are: letters and digits mixed, 16 digits or more, or long
 * with many capitals (base64). Words and config names (customer_order_identifier) don't.
 */
export function looksGenerated(value) {
  const s = value.replace(/=+$/, '');
  if (/[0-9]/.test(s) && /[A-Za-z]/.test(s)) return true;
  if (/^[0-9]{16,}$/.test(s)) return true;
  const upper = (s.match(/[A-Z]/g) ?? []).length;
  return s.length >= 24 && /[a-z]/.test(s) && upper / s.length >= 0.2;
}

/**
 * Prose after a name, not a password: one plain lowercase word with a space after it, and only after ": "
 * ("Password: required for this account"). After "=" or in a flag (--password=supersecret, PGPASSWORD=x) a
 * lowercase word is a password.
 */
const notProse = (value, after, { prefix = '', before = '' } = {}) =>
  !(/^[a-z]+$/.test(value) && after === ' ' && /:[ \t]+["']?$/.test(prefix) && before !== '-');

/** Whether the first word at `at` looks generated: a JWT, long hex, or 12+ characters by looksGenerated. */
function generatedWordAt(text, at) {
  const word = /^["']?([^\s"',;]+)/.exec(text.slice(at, at + 4096))?.[1] ?? '';
  return /^eyJ[\w-]+\.[\w-]+/.test(word) || /^[0-9a-f]{16,}$/i.test(word) || (word.length >= 12 && looksGenerated(word));
}

const SHAPES = [
  ['GitHub token', `${START}gh[pousr]_[A-Za-z0-9]{30,}`, 'g'],
  ['GitHub token', `${START}github_pat_[A-Za-z0-9_]{22,}`, 'g'],
  ['GitLab token', `${START}glpat-[A-Za-z0-9_-]{20,}`, 'g'],
  ['API key', `${START}sk-[A-Za-z0-9_-]{20,}`, 'g'],
  ['Slack token', `${START}xox[bap]-[A-Za-z0-9-]{10,}`, 'g'],
  ['AWS key', `${START}AKIA[0-9A-Z]{16}(?![A-Za-z0-9])`, 'g'],
  ['Epidemic key', `${START}epidemic_live_[A-Za-z0-9_-]{8,}`, 'g'],
  ['JWT', `(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]+\\.eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g'],
  ['secret value', NAMED('token', B64(16)), 'dgi', looksGenerated],
  ['secret value', NAMED('api[_-]?key|(?<![A-Za-z0-9])key', KEYVAL(16)), 'dgi', looksGenerated],
  ['secret value', NAMED('password|passwd|secret', PASSVAL), 'dgi', notProse],
  ['secret value', `authorization["']?[ \\t]*:[ \\t]*["']?(?:bearer|basic|token|digest)[ \\t]+(${B64(8)})`, 'dgi'],
  ['secret value', `authorization["']?[ \\t]*:[ \\t]*["']?(${B64(16)})`, 'dgi'],
];
// a dash or underscore next to a name does not protect it: testuser-dev and my_testuser are covered
const WORD = (s) => `(?<![A-Za-z0-9])${escapeRe(s)}(?![A-Za-z0-9])`;

// A name with spaces or an apostrophe: any run of spaces between words, a straight or curly apostrophe.
const NAME = (s) =>
  `(?<![A-Za-z0-9])${[...s.trim()].map((c) => (/\s/.test(c) ? '[ \\t\\u00a0]+' : /['\u2019]/.test(c) ? "['\\u2019]" : escapeRe(c))).join('').replace(/(\[ \\t\\u00a0\]\+)+/g, '[ \\t\\u00a0]+')}(?![A-Za-z0-9])`;

// Identity values that are ordinary words on their own: matching them would hide plain text everywhere.
const COMMON = new Set(['user', 'users', 'admin', 'root', 'test', 'guest', 'owner', 'dev', 'developer', 'default', 'name', 'home',
  'local', 'localhost', 'computer', 'mac', 'macbook', 'imac', 'mini', 'pro', 'air', 'staff', 'unknown', 'none', 'me', 'the', 'and']);
// a value made only of common words ("Test User", "MacBook Pro") counts as one too
const usable = (v) => typeof v === 'string' && v.trim().length >= 3 && !v.trim().toLowerCase().split(/[\s'\u2019-]+/).every((w) => COMMON.has(w) || w === 's');

/** Runs a command and gives its first output line; '' when it is missing or fails. */
function firstLine(cmd, args) {
  const { spawnSync } = process.getBuiltinModule('node:child_process');
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 3000 });
  if (r.error || r.status !== 0) throw r.error ?? new Error(`${cmd} exited ${r.status}`);
  return r.stdout;
}

/**
 * The machine's own identity, read at run time and never stored: user, host and home, the macOS full name
 * (id -F), the computer name and local host name (scutil), and git user.name and user.email (from the video
 * folder's git config, else the global one). A command that is missing or fails gives ''. `run` is for tests.
 */
export function whoAmI({ root = null, run = firstLine } = {}) {
  const ask = (cmd, ...args) => {
    try {
      return String(run(cmd, args) ?? '').split('\n')[0].trim();
    } catch {
      return '';
    }
  };
  let user = '';
  try {
    user = os.userInfo().username;
  } catch {}
  const git = (key) => (root ? ask('git', '-C', root, 'config', '--get', key) : ask('git', 'config', '--global', '--get', key));
  return {
    user, host: os.hostname(), home: os.homedir(),
    fullName: ask('id', '-F'),
    computerName: ask('scutil', '--get', 'ComputerName'),
    localHostName: ask('scutil', '--get', 'LocalHostName'),
    gitName: git('user.name'),
    gitEmail: git('user.email'),
  };
}

/**
 * Token shapes, plus the machine's identity when given: user name, host name (whole and its first part), home
 * path, full name (whole, and each word of 3 letters or more), computer name, local host name, git name and
 * email. Values shorter than 3 characters, "localhost" and common words on their own are skipped: they would
 * match ordinary text.
 */
export function builtinMatchers({ user, host, home, fullName, computerName, localHostName, gitName, gitEmail } = {}) {
  const out = SHAPES.map(([kind, src, flags, accept]) => ({ kind, re: new RegExp(src, flags), accept }));
  if (home && home.length > 1) out.push({ kind: 'home path', len: home.length, re: new RegExp(`${escapeRe(home.replace(/\/+$/, ''))}(?![A-Za-z0-9_-])`, 'gi') });
  if (user && user.length >= 3) out.push({ kind: 'user name', len: user.length, re: new RegExp(WORD(user), 'gi') });
  const hosts = host ? [...new Set([host, host.split('.')[0]])] : [];
  for (const h of hosts) if (h.length >= 3 && h.toLowerCase() !== 'localhost') out.push({ kind: 'host name', len: h.length, re: new RegExp(WORD(h), 'gi') });
  const seen = new Set([user, ...hosts].filter(Boolean).map((v) => v.toLowerCase()));
  const add = (kind, value) => {
    if (!usable(value) || seen.has(value.trim().toLowerCase())) return;
    seen.add(value.trim().toLowerCase());
    out.push({ kind, len: value.length, re: new RegExp(NAME(value), 'giu') });
  };
  // whole values first, so a whole name is one find with its own kind
  add('full name', fullName);
  add('git name', gitName);
  add('git email', gitEmail);
  add('computer name', computerName);
  add('host name', localHostName);
  for (const part of (fullName ?? '').split(/\s+/)) if (/^\p{L}{3,}$/u.test(part)) add('full name', part);
  return out;
}

/** The terms files (each one given, plus the video's redact-terms.txt when there is one) and the built-ins. */
export function videoMatchers({ root = null, termFiles = [], who = whoAmI({ root }) } = {}) {
  const files = [...new Set(termFiles.map((f) => fs.realpathSync(path.resolve(f))))];
  const own = root ? path.join(root, 'redact-terms.txt') : null;
  if (own && fs.existsSync(own) && !files.includes(fs.realpathSync(own))) files.push(fs.realpathSync(own));
  const matchers = files.flatMap((f) => termMatchers(fs.readFileSync(f, 'utf8')));
  return { matchers: [...matchers, ...builtinMatchers(who)], files };
}

/** The overlap a window needs: OVERLAP, or more for a very long term (twice it, for wraps inside it). */
function overlapFor(matchers) {
  return Math.max(OVERLAP, ...matchers.map((m) => 2 * (m.len ?? 0) + LOOKBEHIND));
}

const ONLY_BLOCKS = /^[\s\u2580-\u259f]*$/;

/**
 * Every match in a string, not merged: { at (where the whole match starts), s, e (the part to cover), kind,
 * order }. A matcher's `accept(value, nextChar)` can turn a match down; a match of only the blocks the copy
 * draws never counts.
 */
function findAll(text, matchers) {
  const hits = [];
  matchers.forEach(({ kind, re, accept }, order) => {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      if (!m[0].length) continue;
      const [s, e] = m.indices?.[1] ?? [m.index, m.index + m[0].length];
      if (e <= s) continue;
      const value = text.slice(s, e);
      if (ONLY_BLOCKS.test(value) || (accept && !accept(value, text[e], { prefix: text.slice(m.index, s), before: text[m.index - 1] ?? '' }))) continue;
      hits.push({ at: m.index, s, e, kind, order });
    }
  });
  return hits;
}

/** Hits with overlapping extents merged: the earliest start wins, then the longest, then list order. Segments are sorted ranges. */
function mergeHits(hits) {
  hits.sort((a, b) => a.segs[0][0] - b.segs[0][0] || b.segs.at(-1)[1] - a.segs.at(-1)[1] || a.order - b.order);
  const merged = [];
  for (const h of hits) {
    const last = merged.at(-1);
    if (last && h.segs[0][0] < last.segs.at(-1)[1]) {
      last.segs = unionSegs([...last.segs, ...h.segs]);
      last.at = Math.min(last.at, h.at);
    } else merged.push({ ...h, segs: [...h.segs] });
  }
  return merged;
}

function unionSegs(segs) {
  segs.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [s, e] of segs) {
    const last = out.at(-1);
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

/** Sorted unit indices as ranges. */
function toSegs(units) {
  const sorted = [...new Set(units)].sort((a, b) => a - b);
  const out = [];
  for (const u of sorted) {
    const last = out.at(-1);
    if (last && u === last[1]) last[1]++;
    else out.push([u, u + 1]);
  }
  return out;
}

// --- widths ---------------------------------------------------------------------------------------------

const WIDE = [[0x1100, 0x115f], [0x2e80, 0x303e], [0x3041, 0x33ff], [0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xa000, 0xa4cf], [0xac00, 0xd7a3],
  [0xf900, 0xfaff], [0xfe30, 0xfe4f], [0xff00, 0xff60], [0xffe0, 0xffe6], [0x1f300, 0x1f64f], [0x1f900, 0x1f9ff], [0x20000, 0x3fffd]];

/** Terminal cells one character takes: 0 for controls and marks, 2 for wide (CJK, emoji), else 1. */
export function charWidth(ch) {
  const cp = ch.codePointAt(0);
  if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if (cp < 0x300) return 1;
  if (/[\p{Mn}\p{Me}\p{Cf}]/u.test(ch)) return 0;
  if (WIDE.some(([a, b]) => cp >= a && cp <= b) || /\p{Emoji_Presentation}/u.test(ch)) return 2;
  return 1;
}

// --- colour state ---------------------------------------------------------------------------------------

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
  return { attrs: [...attrs].sort((a, b) => a - b), rev, fg, bg };
}

/** Colour states by number, so a window keeps one Int32 per character instead of an object. */
function stateTable() {
  const list = [{ attrs: [], rev: false, fg: null, bg: null }];
  const ids = new Map([['||false||', 0]]);
  const steps = new Map();
  return {
    list,
    apply(id, params) {
      const k = `${id}|${params}`;
      let next = steps.get(k);
      if (next === undefined) {
        const st = applySgr(list[id], params);
        const key = `${st.attrs.join(',')}||${st.rev}||${st.fg}||${st.bg}`;
        next = ids.get(key);
        if (next === undefined) {
          next = list.push(st) - 1;
          ids.set(key, next);
        }
        if (steps.size < 100000) steps.set(k, next);
      }
      return next;
    },
  };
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

// --- the engine -----------------------------------------------------------------------------------------

/**
 * The visible characters of one window of the stream: `plain` (no-break spaces read as spaces), and for each
 * of its units the place in the window (`pos`) and the colour state it is drawn with (`sid`). An escape that
 * runs into the window's end is left for the next window unless this is the last one.
 */
function tokenizeWindow(raw, sid0, final, table) {
  const pos = new Int32Array(raw.length);
  const sid = new Int32Array(raw.length);
  const pieces = [];
  let n = 0;
  let cur = sid0;
  let i = 0;
  while (i < raw.length) {
    ESC_START.lastIndex = i;
    const e = ESC_START.exec(raw)?.index ?? -1;
    const stop = e < 0 ? raw.length : e;
    if (stop > i) {
      const piece = raw.slice(i, stop);
      pieces.push(piece.includes('\u00a0') ? piece.replaceAll('\u00a0', ' ') : piece);
      for (let k = i; k < stop; k++) {
        pos[n] = k;
        sid[n++] = cur;
      }
    }
    if (e < 0) break;
    ESC_AT.lastIndex = e;
    const seq = ESC_AT.exec(raw)[0];
    if (!final && e + seq.length >= raw.length) break;
    const m = SGR_SEQ.exec(seq);
    if (m) cur = table.apply(cur, m[1]);
    i = e + seq.length;
  }
  return { plain: pieces.join(''), pos, sid, n };
}

const decoder = new TextDecoder('utf-16le');

// The start of a new prompt line: a prompt sign and a space, or user@host.
export const PROMPT_START = /^(?:[$%#>❯➜»](?: |$)|[\w.-]+@[\w.-]+(?:[:\s]|$))/;
// The end of a line that waits for input, like "password: ", followed by a line that does not start with a
// generated-looking word. Word-wrapping programs keep the space after "KEY: " and push the key to the next line.
const ASKS = (plain, brk) => plain[brk.index - 1] === ':' && /^[ \t]/.test(brk[0]) && !generatedWordAt(plain, brk.index + brk[0].length);

const stickies = new WeakMap();
function sticky(re) {
  let y = stickies.get(re);
  if (!y) stickies.set(re, (y = new RegExp(re.source, re.flags.replace('g', '') + 'y')));
  return y;
}

/**
 * Whether the screen view joins the lines around a break. It does, so a wrapped key is covered to its end even
 * when a program wrapped it well short of the terminal width, unless the next line is clearly not the rest of
 * the one before: the line before waits for input (ends in ": " and the next line does not start with a
 * generated-looking word), the next line starts a new prompt, or the next
 * line starts with a whole match of its own (a second token on its own line). A match may run on into the first
 * word of the next line; one word too many covered is the price of never leaving a key's tail readable.
 */
function joins(plain, brk, matchers) {
  if (ASKS(plain, brk)) return false;
  const at = brk.index + brk[0].length;
  if (PROMPT_START.test(plain.slice(at, at + 80))) return false;
  for (const { re, accept } of matchers) {
    const y = sticky(re);
    y.lastIndex = at;
    const m = y.exec(plain);
    if (!m || !m[0].length) continue;
    const [s, e] = m.indices?.[1] ?? [m.index, m.index + m[0].length];
    if (!accept || accept(plain.slice(s, e), plain[e], { prefix: plain.slice(m.index, s), before: plain[m.index - 1] ?? '' })) return false;
  }
  return true;
}

/**
 * The window's text the way the screen shows it: hard wraps joined (see joins), and a backspace or carriage
 * return moving the cursor back so the next characters overwrite. `map` gives each unit's place in `plain`.
 * A break that does not join stays a line break, which no match crosses.
 */
function screenView(plain, matchers) {
  const units = new Uint16Array(plain.length);
  const map = new Int32Array(plain.length);
  const wrap = new RegExp(WRAP_SRC, 'g');
  let next = wrap.exec(plain);
  let len = 0;
  let cur = 0;
  let lineStart = 0;
  for (let k = 0; k < plain.length; ) {
    if (next && k === next.index) {
      if (!joins(plain, next, matchers)) {
        units[len] = 10;
        map[len++] = next.index + next[0].indexOf('\n');
      }
      cur = len;
      lineStart = len;
      k += next[0].length;
      next = wrap.exec(plain);
      continue;
    }
    const u = plain.charCodeAt(k++);
    if (u === 8) {
      if (cur > lineStart) cur -= cur - 1 > lineStart && (units[cur - 1] & 0xfc00) === 0xdc00 ? 2 : 1;
      continue;
    }
    if (u === 13) {
      cur = lineStart;
      continue;
    }
    units[cur] = u;
    map[cur++] = k - 1;
    if (cur > len) len = cur;
  }
  return { text: decoder.decode(new Uint8Array(units.buffer, 0, len * 2)), map };
}

/** The window's hits from both views, merged, in `plain` units. */
function windowHits(plain, matchers) {
  const hits = findAll(plain, matchers).map((h) => ({ ...h, segs: [[h.s, h.e]], text: plain.slice(h.s, h.e) }));
  const screen = screenView(plain, matchers);
  for (const h of findAll(screen.text, matchers)) {
    const units = [];
    for (let j = h.s; j < h.e; j++) units.push(screen.map[j]);
    hits.push({ ...h, at: screen.map[h.at], segs: toSegs(units), text: screen.text.slice(h.s, h.e) });
  }
  return mergeHits(hits);
}

const coverable = (ch) => !/^[\s\p{Cc}]$/u.test(ch);

/**
 * Scans a stream given as pieces (the output events in order). Returns the hits ({ piece, text, kind }) and,
 * when `runs` is asked for, the runs to draw over: neighbouring characters in one piece with no escape between
 * them and one colour state ({ piece, s, e (in the piece), w (cells), sid }). Spaces and controls are never covered.
 */
function scanStream(pieces, matchers, table, { runs: wantRuns = false, window = WINDOW_RAW } = {}) {
  const starts = new Float64Array(pieces.length + 1);
  for (let p = 0; p < pieces.length; p++) starts[p + 1] = starts[p] + pieces[p].length;
  const total = starts[pieces.length];
  const pieceOf = (g) => {
    let lo = 0;
    let hi = pieces.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= g) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const slice = (g0, g1) => {
    const out = [];
    for (let p = pieceOf(g0); p < pieces.length && starts[p] < g1; p++) out.push(pieces[p].slice(Math.max(0, g0 - starts[p]), g1 - starts[p]));
    return out.join('');
  };
  const overlap = overlapFor(matchers);
  const hits = [];
  const runs = [];
  let g = 0;
  let sid0 = 0;
  let acceptFrom = 0;
  let size = window;
  let coveredTo = 0; // stream units before this are already drawn over
  let extentEnd = 0; // a hit starting before this continues one already counted
  for (;;) {
    const gEnd = Math.min(total, g + size);
    const final = gEnd >= total;
    const tok = tokenizeWindow(slice(g, gEnd), sid0, final, table);
    if (!final && tok.n < 2 * overlap + LOOKBEHIND) {
      size *= 2;
      continue;
    }
    const cut = final ? Infinity : tok.n - overlap;
    for (const h of windowHits(tok.plain, matchers)) {
      if (h.at < acceptFrom || h.at >= cut) continue;
      const first = g + tok.pos[h.segs[0][0]];
      const last = g + tok.pos[h.segs.at(-1)[1] - 1] + 1;
      if (first >= extentEnd) hits.push({ piece: pieceOf(first), text: h.text, kind: h.kind });
      extentEnd = Math.max(extentEnd, last);
      if (!wantRuns) continue;
      let run = null;
      for (const [s, e] of h.segs) {
        for (let k = s; k < e; ) {
          const cp = tok.plain.codePointAt(k);
          const ch = String.fromCodePoint(cp);
          const at = g + tok.pos[k];
          k += ch.length;
          if (at < coveredTo || !coverable(ch)) {
            run = null;
            continue;
          }
          const sid = tok.sid[k - ch.length];
          if (run && run.end === at && run.sid === sid && at < starts[run.piece + 1]) {
            run.end = at + ch.length;
            run.w += charWidth(ch);
          } else {
            const piece = pieceOf(at);
            run = { piece, start: at, end: at + ch.length, w: charWidth(ch), sid };
            runs.push(run);
          }
          coveredTo = at + ch.length;
        }
        run = null;
      }
    }
    if (final) break;
    const from = cut - LOOKBEHIND;
    sid0 = tok.sid[from];
    g += tok.pos[from];
    acceptFrom = LOOKBEHIND;
    size = window;
  }
  return { hits, runs: runs.map((r) => ({ piece: r.piece, s: r.start - starts[r.piece], e: r.end - starts[r.piece], w: r.w, sid: r.sid })) };
}

/** Draws runs over their pieces: `paint(sid, blocks)` gives the text for a run. */
function applyRuns(pieces, runs, paint) {
  const byPiece = new Map();
  for (const r of runs) {
    if (!byPiece.has(r.piece)) byPiece.set(r.piece, []);
    byPiece.get(r.piece).push(r);
  }
  const out = new Map();
  for (const [p, rs] of byPiece) {
    rs.sort((a, b) => a.s - b.s);
    let s = '';
    let at = 0;
    for (const r of rs) {
      s += pieces[p].slice(at, r.s) + paint(r.sid, BLOCK.repeat(r.w));
      at = r.e;
    }
    out.set(p, s + pieces[p].slice(at));
  }
  return out;
}

/** Every string in the header, with its path: title, command, term.type, tags.0, env.SHELL and so on. */
function headerStrings(value, at = []) {
  if (typeof value === 'string') return [{ path: at, text: value }];
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => headerStrings(v, [...at, k]));
  return [];
}
const WHERE = { i: 'input', m: 'marker' };

function timesOf(events) {
  const times = new Float64Array(events.length);
  let t = 0;
  events.forEach((e, k) => {
    t += e[0];
    times[k] = Number(t.toFixed(6));
  });
  return times;
}

/** Scans or redacts the other text of a cast (every header string, typed input, markers), one string at a time. */
function eachSmallText(cast, matchers, table, fn) {
  for (const { path: p, text } of headerStrings(cast.header)) fn({ where: p.join('.'), path: p, idx: -1 }, scanStream([text], matchers, table, { runs: true }));
  cast.events.forEach((e, idx) => {
    if (WHERE[e[1]] && typeof e[2] === 'string') fn({ where: WHERE[e[1]], idx }, scanStream([e[2]], matchers, table, { runs: true }));
  });
}

/**
 * Every private match in a cast, after title sequences are dropped: { found: [{ t, where, kind, text }],
 * titles }, where is output, input, marker, or the header field (title, command, term.type, tags.0, env.SHELL);
 * t is seconds into the cast. Sorted by time.
 */
export function scanCastInfo(cast, matchers, { window } = {}) {
  const { cast: c, count: titles } = dropOsc(cast, TITLE_OSC);
  const times = timesOf(c.events);
  const table = stateTable();
  const found = [];
  eachSmallText(c, matchers, table, ({ where, idx }, r) => {
    for (const h of r.hits) found.push({ t: idx < 0 ? 0 : times[idx], seq: idx, where, kind: h.kind, text: h.text });
  });
  const outIdx = [];
  const pieces = [];
  c.events.forEach((e, idx) => {
    if (e[1] === 'o') {
      outIdx.push(idx);
      pieces.push(e[2]);
    }
  });
  for (const h of scanStream(pieces, matchers, table, { window }).hits) {
    const idx = outIdx[h.piece];
    found.push({ t: times[idx], seq: idx, where: 'output', kind: h.kind, text: h.text });
  }
  found.sort((a, b) => a.seq - b.seq);
  return { found: found.map(({ seq, ...f }) => f), titles };
}

export function scanCast(cast, matchers, opts) {
  return scanCastInfo(cast, matchers, opts).found;
}

/**
 * A copy of the cast with title, clipboard and other private sequences dropped, link targets blanked, the
 * header env removed and every match drawn over: in output with blocks in the cell's background colour (from
 * the SGR state, or the theme's colours for the default background), elsewhere with plain blocks.
 * Returns { cast, count, dropped }.
 */
export function redactCast(cast, matchers, { theme, window } = {}) {
  const colours = themeColours(theme);
  const { cast: c, count: dropped } = dropOsc(cast, REDACT_OSC, redactOsc);
  const table = stateTable();
  let count = 0;
  const head = structuredClone(c.header);
  delete head.env;
  const events = [...c.events];
  eachSmallText(c, matchers, table, ({ path: p, idx }, r) => {
    if (idx < 0 && p[0] === 'env') return; // dropped whole
    count += r.hits.length;
    if (!r.runs.length) return;
    const text = idx < 0 ? p.reduce((o, k) => o[k], c.header) : c.events[idx][2];
    const s = applyRuns([text], r.runs, (_sid, blocks) => blocks).get(0);
    if (idx < 0) p.slice(0, -1).reduce((o, k) => o[k], head)[p.at(-1)] = s;
    else events[idx] = [c.events[idx][0], c.events[idx][1], s];
  });
  const outIdx = [];
  const pieces = [];
  c.events.forEach((e, idx) => {
    if (e[1] === 'o') {
      outIdx.push(idx);
      pieces.push(e[2]);
    }
  });
  const r = scanStream(pieces, matchers, table, { runs: true, window });
  count += r.hits.length;
  for (const [p, s] of applyRuns(pieces, r.runs, (sid, blocks) => patchColour(table.list[sid], colours) + blocks + restore(table.list[sid]))) {
    const e = c.events[outIdx[p]];
    events[outIdx[p]] = [e[0], e[1], s];
  }
  return { cast: { header: head, events }, count, dropped };
}

// --- checking ---------------------------------------------------------------------------------------------

// The re-check strips codes and joins wraps with its own patterns rather than the engine above, so a bug
// there does not hide here. It reads the output in overlapping windows cut at line ends.
const STRIP = /\x9b[0-?]*[ -/]*[@-~]?|\x9d[^\x07\x1b\x18\x1a\x9c]*(?:\x07|\x1b\\|\x9c)?|\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b\x18\x1a]*(?:\x07|\x1b\\)?|\x1b[PX^_][^\x1b]*(?:\x1b\\)?|\x1b[ -/]*[0-~]?/g;
const RECHECK_WRAP = /[ \t]*[\u2502\u2503\u2551\u2506\u2507\u250a\u250b\u254e\u254f|]?[ \t]*\r?\n[ \t]*[\u2502\u2503\u2551\u2506\u2507\u250a\u250b\u254e\u254f|]?[ \t]*/g;
const plainOf = (t) => t.replace(STRIP, '').replaceAll('\u00a0', ' ');
// joins every wrap except after a line waiting for input ("password: ") or before a new prompt
const screenOf = (t) => {
  let s = plainOf(t).replace(RECHECK_WRAP, (brk, at, all) =>
    (all[at - 1] === ':' && /^[ \t]/.test(brk) && !generatedWordAt(all, at + brk.length)) || PROMPT_START.test(all.slice(at + brk.length, at + brk.length + 80)) ? '\n' : '');
  for (let guard = 0; guard < 64 && /[^\x08\n]\x08/.test(s); guard++) s = s.replace(/[^\x08\n]\x08/g, '');
  return s;
};

function* outputWindows(events, size) {
  let buf = '';
  for (const e of events) {
    if (e[1] !== 'o') continue;
    buf += e[2];
    if (buf.length >= size) {
      const nl = buf.lastIndexOf('\n');
      const at = nl > size / 2 ? nl + 1 : buf.length;
      yield [buf.slice(0, at), false];
      buf = buf.slice(at);
    }
  }
  yield [buf, true];
}

/** What is still readable in a cast's text (output, input, markers, title), masked. Empty when clean. */
export function recheck(cast, matchers, { window = WINDOW_RAW } = {}) {
  const left = new Set();
  // matches that start in `tail` are left to the next window, which starts with it. The two views often find
  // the same leftover (one line of it, and all of it joined): a find inside a longer one is the same leftover.
  const look = (full, tail = '') => {
    const texts = [];
    for (const view of [plainOf, screenOf]) {
      const v = view(full);
      const end = tail ? v.length - view(tail).length : Infinity;
      for (const h of findAll(v, matchers)) if (h.at < end) texts.push(v.slice(h.s, h.e));
    }
    const kept = [];
    for (const t of texts.sort((a, b) => b.length - a.length)) if (!kept.some((k) => k.includes(t))) kept.push(t);
    for (const t of kept) left.add(mask(t));
  };
  const overlap = overlapFor(matchers);
  let tail = '';
  for (const [seg, final] of outputWindows(cast.events, window)) {
    const full = tail + seg;
    let next = final ? '' : full.slice(-overlap * 2);
    const nl = next.indexOf('\n');
    if (nl >= 0 && nl < next.length - 1) next = next.slice(nl + 1);
    look(full, next);
    tail = next;
  }
  for (const e of cast.events) if (WHERE[e[1]] && typeof e[2] === 'string') look(e[2]);
  for (const { text } of headerStrings(cast.header)) look(text);
  return [...left];
}

/** A match shown without giving it away: its first few characters, stars for the rest, and its length. */
export function mask(text) {
  const cps = [...text];
  const keep = Math.min(4, Math.floor(cps.length / 4));
  return `${cps.slice(0, keep).join('')}${'*'.repeat(Math.min(40, cps.length - keep))} (${cps.length} chars)`;
}

/** The rendered width of each line of terminal output (codes stripped, wide characters counted as two). */
export function lineWidths(text) {
  return plainOf(text)
    .split('\n')
    .map((line) => [...line].reduce((w, ch) => w + charWidth(ch), 0));
}

// unexplained-code: on-screen text or a voice line that shows a raw code or identifier a viewer can't read, with no
// plain name in the same beat. Codes found: an all-caps game code (MTNK, GAWEAP) in a line of ordinary text or with no
// vowel at all, a file name (commander.ts), a flag (--no-captions), a snake_case identifier. A plain all-caps word
// (ATTACK, SOLD) or a heading in capitals is not a code, and neither is a known acronym (qa.codes.allow).
// A code is explained when the same text defines it inline (CODE = name, CODE (name), name (CODE)), or the video lists it in
// qa.glossary ([{ code, plain }]) and the beat says the plain name in its voice or on screen. A warning.
// Owner, 2026-12-08: "people shouldn't read the cards" and the cards showed HTNK, NACNST, NAREFN with no plain name.
import { strings } from '../../core/lib/strings.mjs';
import { DEFAULT_QA } from './qa-config.mjs';

const SKIP_KEYS = new Set(['file', 'source', 'image', 'frames', 'trace', 'src', 'video', 'color', 'kind', 'composition', 'id', 'theme', 'format', 'font', 'ease', 'role']);
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The raw codes in one text, each once, in order of appearance. th: qa.codes. */
export function codesIn(text, th = DEFAULT_QA.codes) {
  const t = String(text ?? '');
  const allow = new Set((th.allow ?? []).map((a) => a.toUpperCase()));
  const found = [];
  const add = (idx, code) => found.push({ idx, code });
  const files = new RegExp(`(?<![A-Za-z0-9_-])[A-Za-z0-9_-]+\\.(?:${(th.files ?? []).join('|')})(?![A-Za-z0-9_])`, 'gi');
  for (const m of t.matchAll(files)) add(m.index, m[0]);
  for (const m of t.matchAll(/(?<![\w-])--[a-z][a-z0-9-]+/g)) add(m.index, m[0]);
  for (const m of t.matchAll(/(?<![A-Za-z0-9_])[a-z]+(?:_[a-z0-9]+)+(?![A-Za-z0-9_])/g)) add(m.index, m[0]);
  const prose = /[a-z]/.test(t);
  for (const m of t.matchAll(new RegExp(`(?<![A-Za-z0-9_])[A-Z]{${th.minLen},}(?![A-Za-z0-9_])`, 'g'))) {
    if (allow.has(m[0])) continue;
    if (prose || !/[AEIOUY]/.test(m[0])) add(m.index, m[0]);
  }
  return [...new Set(found.sort((a, b) => a.idx - b.idx).map((f) => f.code))].filter((c) => !allow.has(c.toUpperCase()));
}

/** Every text a motion shot draws: string leaves of its props, minus file paths, colours and technical keys. */
export function shotTexts(shot) {
  const out = [];
  const walk = (v, key) => {
    if (typeof v === 'string') {
      if (!SKIP_KEYS.has(key) && v.trim() && !/^(file|frame):/.test(v) && !/^#[0-9a-f]{3,8}$/i.test(v)) out.push(v);
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!SKIP_KEYS.has(k)) walk(x, k);
  };
  walk(shot?.props ?? {}, '');
  return out;
}

const says = (text, name) => new RegExp(`(?<![A-Za-z0-9])${esc(name).replace(/\s+/g, '\\s+')}(?![A-Za-z0-9])`, 'i').test(text);
const defined = (text, code) => {
  const c = esc(code);
  return new RegExp(`${c}\\s*(=|:|\\(|\\u2013|\\u2192|means\\b|stands for\\b)|\\(\\s*${c}\\s*\\)`, 'i').test(text);
};

/**
 * beats: [{ n, voice, held }]; items: [{ beat, shot }] the motion shots with the beat each draws; glossary: qa.glossary.
 * One warning per beat that shows a code nobody explains.
 */
export function checkCodes(beats, items, th = DEFAULT_QA.codes, glossary = DEFAULT_QA.glossary) {
  const flags = [];
  for (const b of beats) {
    const texts = [];
    if (b.voice) texts.push({ text: String(b.voice), where: 'the voice line' });
    for (const s of strings(b.held)) texts.push({ text: s, where: 'the held label' });
    for (const x of items.filter((i) => i.beat === b.n)) for (const s of shotTexts(x.shot)) texts.push({ text: s, where: `shot ${x.shot.name ?? x.shot.composition}` });
    if (!texts.length) continue;
    const all = texts.map((t) => t.text).join('\n');
    const bad = new Map();
    for (const t of texts) {
      for (const code of codesIn(t.text, th)) {
        if (bad.has(code) || defined(t.text, code) || defined(all, code)) continue;
        const entry = (glossary ?? []).find((g) => String(g.code).toLowerCase() === code.toLowerCase());
        if (entry && says(all, entry.plain)) continue;
        bad.set(code, { where: t.where, plain: entry?.plain ?? null });
      }
    }
    if (!bad.size) continue;
    const list = [...bad].map(([code, v]) => `"${code}" in ${v.where}${v.plain ? ` (the glossary calls it "${v.plain}", but the beat never says that)` : ''}`).join(', ');
    flags.push({ beat: b.n, rule: 'unexplained-code', severity: 'warn', evidence: `a viewer can't read ${list}: say or show its plain name in the same beat, or list it in qa.glossary and say the name. A raw code on screen or in the voice with no plain name stays unread` });
  }
  return flags;
}

// raw-id-on-screen: designed on-screen text shows a raw game or code id (an all-caps building code like GAPOWR, a file name,
// a flag, a snake_case name). An error. Unlike unexplained-code (qa-codes.mjs, a warning on the voice and the screen) the
// voice never excuses it and neither does an inline "CODE = name": a viewer reads the screen, so the screen says the plain
// in-game name. Codes found are the ones qa-codes finds, plus every code in qa.glossary even when it stands alone.
// Owner, 2026-12-10: a draft showed "sell GAPOWR" (an internal building code) in a designed overlay.
// What counts as on screen: the text of a designed shot's props, the beat's held label, fx.chips and the overlay's text or label.
import { strings } from '../../core/lib/strings.mjs';
import { codesIn, shotTexts } from './qa-codes.mjs';
import { DEFAULT_QA } from './qa-config.mjs';

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every text a beat puts on screen: [{ text, where }]. items: [{ beat, shot }]. */
export function screenTexts(beat, items = []) {
  const out = [];
  for (const s of strings(beat.held)) out.push({ text: s, where: 'the held label' });
  for (const c of beat.fx?.chips ?? []) for (const s of strings(c)) out.push({ text: s, where: 'a chip' });
  for (const k of ['text', 'label', 'title']) if (typeof beat.overlay?.[k] === 'string') out.push({ text: beat.overlay[k], where: `the overlay ${k === 'text' ? 'text' : k}` });
  for (const x of items.filter((i) => i.beat === beat.n)) for (const s of shotTexts(x.shot)) out.push({ text: s, where: `shot ${x.shot.name ?? x.shot.composition}` });
  return out;
}

/** One error per beat that shows a raw id. th: qa.codes, glossary: qa.glossary, own: qa.screenIds ({ allow }). */
export function checkScreenIds(beats, items, th = DEFAULT_QA.codes, glossary = DEFAULT_QA.glossary, own = DEFAULT_QA.screenIds) {
  const allow = new Set((own?.allow ?? []).map((a) => String(a).toUpperCase()));
  const flags = [];
  for (const b of beats) {
    const bad = new Map();
    for (const t of screenTexts(b, items)) {
      const found = codesIn(t.text, th);
      for (const g of glossary ?? []) if (new RegExp(`(?<![A-Za-z0-9_])${esc(g.code)}(?![A-Za-z0-9_])`, 'i').test(t.text) && !found.some((c) => c.toLowerCase() === String(g.code).toLowerCase())) found.push(g.code);
      for (const code of found) {
        if (allow.has(code.toUpperCase()) || bad.has(code)) continue;
        const entry = (glossary ?? []).find((g) => String(g.code).toLowerCase() === code.toLowerCase());
        bad.set(code, { where: t.where, plain: entry?.plain ?? null });
      }
    }
    if (!bad.size) continue;
    const list = [...bad].map(([code, v]) => `"${code}" in ${v.where}, write ${v.plain ? `"${v.plain}"` : 'its plain in-game name'}`).join('; ');
    flags.push({ beat: b.n, rule: 'raw-id-on-screen', severity: 'error', evidence: `a raw id is on screen: ${list}. A viewer reads the screen, so the plain in-game name goes there, even when the voice explains the id. List the id and its name in qa.glossary, or add a real acronym to qa.screenIds.allow` });
  }
  return flags;
}

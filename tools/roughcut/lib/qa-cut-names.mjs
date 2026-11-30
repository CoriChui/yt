// cut-name-on-screen: a designed shot still shows a name the video lists as cut (a chapters card with six names after the
// story went down to three). The names are qa.cutNames in video.json, nothing is guessed from prose. They are looked for in
// the OCR lines the gate already read: whole words, any case, also when a name is broken over lines of one text block.
// samples: [{ t, lines: [{ text, box }] }]; one finding per name, at the first frame that shows it.
import { DEFAULT_QA } from './qa-config.mjs';
import { leakHits, leakKey } from './leak-words.mjs';

const MAX_LINES = 6;

/** Does line b carry on line a: the next one down in its column, or the next one right on its row? */
function carriesOn(a, b) {
  const [ax, ay, aw, ah] = a.box;
  const [bx, by, bw, bh] = b.box;
  const tall = Math.max(ah, bh);
  if (Math.min(ay + ah, by + bh) - Math.max(ay, by) > Math.min(ah, bh) / 2) return bx >= ax + aw - tall / 2 && bx - (ax + aw) <= tall;
  return by > ay && by - (ay + ah) <= tall && Math.min(ax + aw, bx + bw) - Math.max(ax, bx) > 0;
}

/** The text blocks a name may run over: every line alone, and with the lines that carry it on. */
function readings(lines) {
  const boxed = lines.filter((l) => l.box);
  const loose = lines.filter((l) => !l.box);
  const out = loose.length ? [loose.map((l) => l.text).join(' ')] : [];
  const next = new Map(boxed.map((a) => [a, boxed.filter((b) => b !== a && carriesOn(a, b))]));
  const walk = (path) => {
    const more = path.length < MAX_LINES ? next.get(path[path.length - 1]).filter((l) => !path.includes(l)) : [];
    if (!more.length) out.push(path.map((l) => l.text).join(' '));
    for (const l of more) walk([...path, l]);
  };
  for (const l of boxed) walk([l]);
  return out;
}

export function checkCutNames(samples, names = DEFAULT_QA.cutNames) {
  let left = (names ?? []).filter((n) => leakKey(n));
  const out = [];
  for (const s of samples) {
    if (!left.length) break;
    const texts = readings(s.lines);
    for (const name of left.filter((n) => texts.some((t) => leakHits(t, [n]).length))) {
      out.push({ name, t: s.t, rule: 'cut-name-on-screen', severity: 'warn', evidence: `the shot still shows "${name}", a name listed as cut (qa.cutNames): change the shot, or take the name off the list` });
    }
    left = left.filter((n) => !out.some((f) => f.name === n));
  }
  return out;
}

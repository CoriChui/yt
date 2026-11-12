// yt audio sfx list          the sound library (config audio.sfx.dir) against its SOURCES.md (config audio.sfx.sources)
// yt audio sfx check [cut]   the cut list's sound cues: each one's file, level and the ceiling the voice sets
//
// The library holds licensed files only (AGENTS.md and the motion spec: nothing synthesised or agent-made). Every
// file has a SOURCES line: name | URL | licence | date.
import fs from 'node:fs';
import path from 'node:path';

import { cueCeilingDb, peakDb, sfxDir, sfxSettings, sfxSources } from './lib/sfx.mjs';
import { readCut } from '../roughcut/lib/cut.mjs';

const SOUND = /\.(wav|mp3|ogg|flac|aif|aiff|m4a)$/i;

/**
 * The lines of the "In the library" section of SOURCES.md: "- file | URL | licence | date". The "To fetch" section is
 * a shopping list for the owner, not the library, and is not read.
 */
export function parseSources(text) {
  const out = [];
  let inLibrary = false;
  for (const line of String(text).split('\n')) {
    const h = /^##\s+(.*)$/.exec(line);
    if (h) {
      inLibrary = /^in the library/i.test(h[1].trim());
      continue;
    }
    if (!inLibrary) continue;
    const m = /^-\s+(.+)$/.exec(line);
    if (!m) continue;
    const [file, url = '', licence = '', date = ''] = m[1].split('|').map((x) => x.trim());
    out.push({ file, url, licence, date });
  }
  return out;
}

/** Problems of a library: files is the folder's listing, lines what SOURCES.md says. */
export function libraryProblems(files, lines) {
  const sounds = files.filter((f) => SOUND.test(f));
  const out = [];
  for (const f of sounds) if (!lines.some((l) => l.file === f)) out.push(`${f} has no line in SOURCES.md`);
  for (const l of lines) {
    if (!sounds.includes(l.file)) out.push(`${l.file} is in SOURCES.md but not in the folder`);
    if (!/^https?:\/\//.test(l.url)) out.push(`${l.file}: the URL is missing`);
    if (!l.licence) out.push(`${l.file}: the licence is missing`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.date)) out.push(`${l.file}: the date must be YYYY-MM-DD`);
  }
  // a line for a file that is not in the folder was already named above; a bad line has no file to name
  return [...new Set(out)];
}

function listing(config) {
  const dir = sfxDir(config);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const srcFile = sfxSources(config);
  const lines = fs.existsSync(srcFile) ? parseSources(fs.readFileSync(srcFile, 'utf8')) : [];
  return { dir, files, lines, problems: fs.existsSync(srcFile) ? libraryProblems(files, lines) : [`no SOURCES.md at ${srcFile}`] };
}

/** The `yt audio sfx` command. helpers: fail, readCutFile, voiceFile from audio.mjs. */
export function sfx(ctx, argv, { fail, readCutFile, voiceFile }) {
  const [sub, ...rest] = argv;
  if (sub === 'list') {
    const l = listing(ctx.config);
    const sounds = l.files.filter((f) => SOUND.test(f));
    console.log(`${sounds.length} sound(s) in ${l.dir}`);
    for (const f of sounds) {
      const line = l.lines.find((x) => x.file === f);
      console.log(`  ${f}  ${line ? `${line.licence}, ${line.date}` : 'NO SOURCES LINE'}`);
    }
    for (const p of l.problems) console.log(`problem: ${p}`);
    if (l.problems.length) fail(`${l.problems.length} problem(s) in the sound library`);
    return;
  }
  if (sub === 'check') {
    if (rest.length > 1) fail('usage: yt audio sfx check [cut.json]');
    const { raw } = readCutFile(ctx, rest[0]);
    let cut;
    try {
      cut = readCut(raw, { config: ctx.config });
    } catch (e) {
      fail(e.message);
    }
    const l = listing(ctx.config);
    const s = sfxSettings(ctx.config);
    const vf = voiceFile(ctx);
    const voicePeak = vf && fs.existsSync(vf) ? peakDb(vf) : null;
    const ceiling = cueCeilingDb(voicePeak, s.maxBelowVoiceDb);
    console.log(`${cut.sfx.length} cue(s); ${ceiling === null ? 'no voice recording, so no level ceiling' : `voice peak ${voicePeak.toFixed(1)} dB, cues held under ${ceiling.toFixed(1)} dB`}`);
    let bad = 0;
    for (const c of cut.sfx) {
      const peak = peakDb(path.join(l.dir, c.file));
      const at = peak + c.gain;
      const turn = ceiling !== null && at > ceiling ? `, the mix turns it down ${(at - ceiling).toFixed(1)} dB` : '';
      const lic = l.lines.find((x) => x.file === c.file);
      if (!lic) bad++;
      console.log(`  ${c.at.toFixed(2)} s  ${c.file}  peak ${at.toFixed(1)} dB${turn}${lic ? '' : '  NO SOURCES LINE'}`);
    }
    if (bad) fail(`${bad} cue(s) use a file with no SOURCES line`);
    return;
  }
  fail('usage: yt audio sfx list | check [cut.json]');
}

#!/usr/bin/env node
// yt packaging check [cut.json]              the packaging rules on packaging/upload.json, before the upload.
//   For a Short (shorts/<name>/cut.json, or no argument inside that folder) it reads shorts/<name>/packaging.json instead:
//   title, 1 or 2 plain intro lines, a link, 3 to 6 hashtags and the synthetic answer, with the same private-word,
//   em-dash, stock-phrase and disclosure rules. No thumbnail, chapters or export record. See docs/how-to/package-a-short.md.
// yt packaging chapters [cut.json] [--write]  chapter lines from the cut's scenes; --write puts them in upload.json
// yt packaging candidates [--after] [--fixture pitch.json]  print and check packaging/candidates.json (3 thumbnail ideas first, then 10 titles, the owner's pick); never writes it.
//   The file must list the Packaging rule ids it applied (rulesApplied); without them the command prints the Packaging section and says to run /yt:candidates.
// yt packaging glance [candidates.json] [--check]  the first-glance strip: every thumbnail candidate's image (its sketch, else its
//   frame) at 320x180 and 168x94 among real thumbnails from the same search (yt outliers' thumbs), in packaging/glance.png, each
//   candidate alone in packaging/glance/, and the image hashes in packaging/glance.json so a changed image makes it stale.
//   --check renders nothing: exit 1 when the glance is missing or stale. See docs/how-to/write-packaging-candidates.md.
// yt packaging thumbgen <brief.md> [--ref img]... [--out dir] [--prompt "more"] [--model m] [--effort e] [--timeout min] [--dry-run]
//   runs the image tool's CLI (codex exec) on a thumbnail brief: references shrunk to 1280 px into <out>/refs/, the images
//   of the round before copied into <out>/rounds/round-<n>/, the prompt on stdin, its output in <out>/run.log. Uses the
//   owner's ChatGPT weekly limit. --dry-run prints the command and the prompt and runs nothing.
// yt packaging compose <spec.json> [--out file]  the real logo and the real mark badges on an image (tools/packaging/py/thumb_compose.py)
// yt packaging feed [--queries "a,b"] [--versions a.png,b.png] [--out dir] [--from feed.json] [--title t]  the feed scroll test page:
//   the current top search results with our versions at a random spot, as one responsive page (the phone
//   home feed at 700px wide or less, the desktop browse grid above it). See docs/how-to/make-the-thumbnail.md.
//
// The final check also wants the upload title to be one of the candidate titles (a new one is added to the list first and
// passes the same checks). A video folder made before candidates (no candidatesRequired in video.json) gets a warning, not a failure.
//
// packaging/upload.json in the video folder: { title, description: "description.md", thumbnail, thumbnailText,
// chapters, pinned, synthetic: { answer: "yes" | "no", why } }. The description and thumbnail sit next to it.
// The check reads the text off the thumbnail image (tools/roughcut/lib/ocr.mjs) and holds it to the same rules.
// A beat marked `synthetic` (realistic AI-made media) gets a warning to tick the platform's box at upload.
// A cut with Epidemic Sound subscription music gets a note with the publishing condition (a problem only after
// audio.music.subscriptionUntil). Packaging also needs a fresh passing `yt export check` of the newest export, for this
// cut (tools/export/lib/records.mjs). The check writes a 320x180 copy of the thumbnail to <output>/packaging/ for the
// phone-size look. Nothing here uploads, publishes or posts: the owner does that.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs';
import { ocrBoxes, ocrImages } from '../roughcut/lib/ocr.mjs';
import { chaptersFromCut } from './lib/chapters.mjs';
import { aiHeadlineException, checkPackaging, musicCheck, packagingWarnings, phoneSizeWarnings, privacyWords, syntheticWarnings, THUMB } from './lib/check.mjs';
import { loadMusicIndex, musicLibrary } from '../audio/lib/music-library.mjs';
import { currentExport } from '../export/lib/current.mjs';
import { finalCandidateCheck } from './lib/candidates.mjs';
import { runCandidates } from './lib/candidates-run.mjs';
import { GLANCE_PNG, glanceStatus } from './lib/glance.mjs';
import { renderGlance } from './lib/glance-render.mjs';
import { judgmentLines, scoreText } from '../rules/lib/judgment.mjs';
import { DEFAULTS as GEN, changedSince, codexArgs, defaultPrompt, keepRound, prepareRefs, runCodex, snapshot } from './lib/thumbgen.mjs';
import { feedPage, itemsOf, mergeFeeds, saveThumbs, search, slugOf } from './lib/feed.mjs';
import { thumbnailImages } from './lib/glance.mjs';
import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs';
import { citeProblem, ruleSection } from '../core/lib/creator-rules.mjs';
import { defaultList, listConfig, shortOf } from '../core/lib/short.mjs';
import { checkShortPackaging, shortDescription, shortPackagingWarnings, SHORT_PACKAGING } from './lib/short.mjs';

const USAGE = 'usage: yt packaging check [cut.json] | chapters [cut.json] [--write] | candidates [--after] [--fixture pitch.json] | glance [candidates.json] [--check] | thumbgen <brief.md> [--ref img]... [--out dir] [--dry-run] | compose <spec.json> [--out file] | feed [--queries "a,b"] [--versions a.png,b.png] [--out dir] [--from feed.json]';
const TEMPLATE = 'templates/project/packaging/upload.json';

function fail(msg) {
  console.error(`yt packaging: ${msg}`);
  process.exit(1);
}

function project() {
  let root;
  try {
    root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
  } catch (e) {
    fail(e.message);
  }
  if (!root) fail(`run yt packaging in a video folder (no video.json in ${process.cwd()} or above)`);
  const { config } = loadConfigOrExit(root, 'yt packaging');
  return { root, config };
}

function readJson(file, what) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    fail(`could not read ${what} ${file}: ${e.message}`);
  }
}

const cutFileOf = (root, pos) => path.resolve(pos[0] ?? path.join(root, 'cut.json'));
const cutOf = (root, pos) => readJson(cutFileOf(root, pos), 'the cut list');
const uploadFile = (root) => path.join(root, 'packaging', 'upload.json');

/** { width, height } of an image, or null when it is missing. */
function imageSize(file) {
  if (!fs.existsSync(file)) return null;
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', file], { encoding: 'utf8' });
  if (r.error) fail(`ffprobe not found (brew install ffmpeg): ${r.error.message}`);
  const m = /^(\d+)x(\d+)/.exec(r.stdout.trim());
  if (r.status !== 0 || !m) fail(`ffprobe could not read the thumbnail ${file}: ${r.stderr.trim()}`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

/** The text lines on the thumbnail image (the same on-device OCR the QA gate uses): { lines, problem }. */
async function thumbnailText(file, config, { boxes = false } = {}) {
  try {
    const read = boxes ? ocrBoxes : ocrImages;
    return { lines: (await read([file], { jobs: 1, cacheDir: config.paths.cacheDir })).get(file) ?? [], problem: null };
  } catch (e) {
    return { lines: null, problem: `could not read the text on the image: ${e.message}` };
  }
}

/** A Short's packaging.json against its cut: the problems, the warnings and the description it makes. Writes nothing. */
function checkShort({ root, config }, file) {
  const s = shortOf(file, root);
  const cfg = listConfig(config, { root, file });
  const pkFile = path.join(s.dir, SHORT_PACKAGING);
  const rel = path.relative(root, pkFile);
  if (!fs.existsSync(pkFile)) fail(`no ${rel}; write it (schema/short-packaging.schema.json, docs/how-to/package-a-short.md)`);
  const doc = readJson(pkFile, 'the Short packaging file');
  const raw = readJson(file, 'the cut list');
  const priv = privacyWords(config, { root });
  const problems = checkShortPackaging({ doc, cut: raw, config: cfg, privacy: priv.words });
  if (priv.problem) problems.push({ where: 'privacy', message: priv.problem });
  const warnings = [...syntheticWarnings(raw, cfg), ...shortPackagingWarnings({ doc, config: cfg })];
  console.log(`yt packaging check: ${rel}`);
  for (const p of problems) console.log(`  ${p.where}: ${p.message}`);
  for (const w of warnings) console.log(`  warning: ${w}`);
  if (problems.length) {
    console.log(`  ${problems.length} problem${problems.length > 1 ? 's' : ''}: fix them and run yt packaging check again`);
    process.exit(1);
  }
  console.log('  description:');
  for (const l of shortDescription(doc).trimEnd().split('\n')) console.log(l ? `    ${l}` : '');
  console.log('  passed: ready to upload (the owner, or yt youtube upload-private on the owner\'s yes)');
}

async function check({ root, config }, argv) {
  const pos = argv.filter((a) => !a.startsWith('--'));
  const listFile = pos[0] ? path.resolve(pos[0]) : defaultList(root, process.cwd());
  let isShort;
  try {
    isShort = shortOf(listFile, root);
  } catch (e) {
    fail(e.message);
  }
  if (isShort) return checkShort({ root, config }, listFile);
  const file = uploadFile(root);
  if (!fs.existsSync(file)) fail(`no packaging/upload.json in ${root}; start from the foundation's ${TEMPLATE}`);
  const upload = readJson(file, 'the upload answers');
  const dir = path.dirname(file);
  const descFile = path.resolve(dir, upload.description ?? 'description.md');
  const description = fs.existsSync(descFile) ? fs.readFileSync(descFile, 'utf8') : null;
  const thumbFile = path.resolve(dir, upload.thumbnail ?? 'thumbnail.png');
  const thumbnail = imageSize(thumbFile);
  const priv = privacyWords(config, { root });
  const ocr = thumbnail ? await thumbnailText(thumbFile, config) : { lines: null, problem: null };
  const raw = cutOf(root, pos);
  const local = readJson(path.join(root, 'video.json'), 'video.json');
  const problems = checkPackaging({ upload, description, cut: raw, config, thumbnail, privacy: priv.words, thumbnailOcr: ocr.lines });
  const warnings = [...syntheticWarnings(raw, config), ...packagingWarnings({ upload, config, local })];
  // the title comes from the candidates; after recording (moments exist) planned refs must have become moments
  const cand = runCandidates({ root, config, mode: fs.existsSync(path.join(root, 'moments', 'moments.json')) ? 'after' : 'before' });
  const final = finalCandidateCheck({ upload, doc: cand.doc, stale: cand.stale, required: cand.required, problems: cand.problems });
  problems.push(...final.problems);
  warnings.push(...final.warnings);
  // the judge's scores: a warning here, so a video picked before the judge existed still ships; yt packaging candidates fails on them
  for (const m of [...(cand.judged?.problems ?? []), ...(cand.judged?.warnings ?? [])]) warnings.push(`candidates: ${m}`);
  if (priv.problem) problems.push({ where: 'privacy', message: priv.problem });
  if (ocr.problem) problems.push({ where: 'thumbnail image', message: ocr.problem });
  // subscription music: a note that does not block, and a problem once audio.music.subscriptionUntil has passed
  // a missing or unreadable index is a note too, so the check never passes music it could not look at
  const notes = [];
  const aiNote = aiHeadlineException(config, local).note;
  if (aiNote) notes.push(aiNote);
  if (Array.isArray(raw.music) && raw.music.length) {
    let entries = null;
    let why;
    try {
      entries = loadMusicIndex(musicLibrary(config))?.entries ?? null;
    } catch (e) {
      why = `the music index could not be read (${e.message})`;
    }
    const music = musicCheck({ cut: raw, config, entries, today: new Date(), base: root, ...(why ? { why } : {}) });
    notes.push(...music.notes);
    problems.push(...music.problems);
  }
  // the export that goes up: a passing yt export check of the newest export, for this cut, unchanged since
  const exportProblem = currentExport({ root, config, raw, file: cutFileOf(root, pos) }).problem;
  if (exportProblem) problems.push({ where: 'export', message: exportProblem });
  // the phone check: the thumbnail at the size a phone shows it
  let small = null;
  if (thumbnail) {
    small = path.join(config.paths.output, 'packaging', 'thumbnail-320x180.png');
    fs.mkdirSync(path.dirname(small), { recursive: true });
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', thumbFile, '-vf', `scale=${THUMB.width / 4}:${THUMB.height / 4}:flags=lanczos`, '-frames:v', '1', small], { encoding: 'utf8' });
    if (r.error || r.status !== 0) fail(`ffmpeg could not make the phone-size thumbnail: ${(r.stderr || String(r.error)).trim()}`);
  }
  if (small) warnings.push(...phoneSizeWarnings(upload.thumbnailText ?? '', await thumbnailText(small, config, { boxes: true }), config.packaging.candidates.phoneMinTextPx));
  console.log(`yt packaging check: ${path.relative(root, file)}`);
  for (const p of problems) console.log(`  ${p.where}: ${p.message}`);
  for (const w of warnings) console.log(`  warning: ${w}`);
  for (const n of notes) console.log(`  note: ${n}`);
  if (small) console.log(`  phone-size thumbnail: ${small}`);
  if (problems.length) {
    console.log(`  ${problems.length} problem${problems.length > 1 ? 's' : ''}: fix them and run yt packaging check again`);
    process.exit(1);
  }
  console.log('  passed: ready to upload (the owner, or yt youtube upload-private on the owner\'s yes)');
}

function chapters({ root, config }, argv) {
  const write = argv.includes('--write');
  const unknown = argv.filter((a) => a.startsWith('--') && a !== '--write');
  if (unknown.length) fail(`unknown option ${unknown[0]}\n${USAGE}`);
  const pos = argv.filter((a) => !a.startsWith('--'));
  const r = chaptersFromCut(cutOf(root, pos), { config });
  console.log(r.lines.join('\n'));
  for (const p of r.problems) console.log(`  problem: ${p}`);
  if (!write) return;
  if (r.problems.length) fail('not written: fix the scenes above first');
  const file = uploadFile(root);
  if (!fs.existsSync(file)) fail(`no packaging/upload.json in ${root}; start from the foundation's ${TEMPLATE}`);
  const upload = readJson(file, 'the upload answers');
  fs.writeFileSync(file, JSON.stringify({ ...upload, chapters: r.lines }, null, 2) + '\n');
  console.log(`wrote ${r.lines.length} chapters to packaging/upload.json`);
  console.log('undo: git checkout packaging/upload.json');
}

function candidates({ root, config }, argv) {
  const args = [...argv];
  const after = args.includes('--after');
  if (after) args.splice(args.indexOf('--after'), 1);
  let fixture = null;
  const at = args.indexOf('--fixture');
  if (at >= 0) {
    fixture = args[at + 1];
    if (!fixture) fail(`--fixture needs a file\n${USAGE}`);
    args.splice(at, 2);
  }
  if (args.length) fail(`${args[0].startsWith('--') ? 'unknown option' : 'unexpected argument'} ${args[0]}\n${USAGE}`);
  const r = runCandidates({ root, config, fixture, mode: after ? 'after' : 'before' });
  if (r.missing) fail('no packaging/candidates.json; /yt:candidates drafts the thumbnail ideas from the idea');
  // the raw command used to skip the Packaging rules; the file must cite the ones applied (a raw run prints the section)
  let rules;
  try {
    rules = ruleSection('Packaging');
  } catch (e) {
    fail(e.message);
  }
  const uncited = r.doc ? citeProblem(r.doc.rulesApplied, rules, { command: 'yt packaging candidates', slash: '/yt:candidates' }) : null;
  if (uncited) fail(`packaging/candidates.json ${uncited}`);
  console.log(`yt packaging candidates: ${path.relative(root, r.file)}`);
  if (r.doc) {
    const titles = Array.isArray(r.doc.titles) ? r.doc.titles : [];
    const thumbs = Array.isArray(r.doc.thumbnails) ? r.doc.thumbnails : [];
    const j = r.judgment;
    const why = (id) => { const e = j?.byId.get(id); return e ? `\n      ${e.why}${e.glance ? `\n      first glance: ${e.glance.seen}; ${e.glance.feeling} (${e.glance.verdict})` : ''}${(e.fails ?? []).map((f) => `\n      fails ${f.id}: ${f.why}`).join('')}${(e.notes ?? []).map((n) => `\n      note ${n.id}: ${n.why}`).join('')}` : ''; };
    console.log('thumbnails:');
    thumbs.forEach((t, k) => console.log(`  ${k + 1}. ${t.idea}  ${scoreText(j, `thumbnail-${k + 1}`)}  (moment: ${t.moment}; words: "${t.words}")${r.stale.thumbnails.has(k + 1) ? ' (stale)' : ''}${why(`thumbnail-${k + 1}`)}`));
    console.log(titles.length ? 'titles:' : 'titles: none yet; they are written after the thumbnail pick');
    titles.forEach((t, k) => console.log(`  ${k + 1}. ${t.text}  ${scoreText(j, `title-${k + 1}`)}  (angle: ${t.angle}; facts: ${(t.facts ?? []).join(', ') || 'none'})${r.stale.titles.has(k + 1) ? ' (stale)' : ''}${why(`title-${k + 1}`)}`));
    for (const l of judgmentLines(j).filter((l) => l.startsWith('  best: '))) console.log(l);
    if (j?.doc) console.log(`judged by ${j.doc.judge.model} at ${j.doc.judge.at}: ${j.state}`);
    const p = r.doc.pick;
    const parts = p ? [p.thumbnail !== undefined ? `thumbnail ${p.thumbnail}` : 'thumbnail not yet', p.title !== undefined ? `title ${p.title}` : 'title not yet'] : [];
    console.log(p ? `pick: ${parts.join(', ')} ("${p.words}", ${p.date})` : 'pick: none yet; the owner picks the thumbnail first, then the title');
  }
  const problems = [...r.problems, ...(r.judged?.problems ?? [])];
  for (const w of [...r.warnings, ...(r.judged?.warnings ?? [])]) console.log(`  warning: ${w}`);
  for (const p of problems) console.log(`  problem: ${p}`);
  if (problems.length) {
    console.log(`  ${problems.length} problem${problems.length > 1 ? 's' : ''}: fix them and run yt packaging candidates again`);
    process.exit(1);
  }
  console.log(`  Packaging rules applied: ${r.doc.rulesApplied.join(', ')} (creator-rules.md, Packaging section)`);
  console.log('  passed');
}

const FROM = { sketch: 'sketch', frame: 'frame', idea: 'named in the idea text; write it in "sketch" or "frame"' };

function glance({ root }, argv) {
  const checkOnly = argv.includes('--check');
  const unknown = argv.filter((a) => a.startsWith('--') && a !== '--check');
  if (unknown.length) fail(`unknown option ${unknown[0]}\n${USAGE}`);
  const pos = argv.filter((a) => !a.startsWith('--'));
  const file = path.resolve(pos[0] ?? path.join(root, 'packaging', 'candidates.json'));
  if (!fs.existsSync(file)) fail(`no ${path.relative(root, file)}; /yt:candidates drafts the thumbnail ideas from the idea`);
  const doc = readJson(file, 'the candidates');
  console.log(`yt packaging glance: ${path.relative(root, file)}`);
  if (checkOnly) {
    const g = glanceStatus(root, doc);
    for (const p of g.problems) console.log(`  problem: ${p}`);
    if (g.state === 'none') console.log('  no thumbnail candidate has an image yet: no glance needed (image rules may be na)');
    else if (g.state === 'fresh') console.log(`  fresh: ${GLANCE_PNG} matches the images`);
    process.exit(g.problems.length ? 1 : 0);
  }
  let r;
  try {
    r = renderGlance(root, doc);
  } catch (e) {
    fail(e.message);
  }
  for (const i of r.images) console.log(i.rel ? `  ${i.id}: ${i.rel} (${FROM[i.from]}), image ${i.hash}` : `  ${i.id}: no image (no sketch or frame yet; its image rules may be na)`);
  const c = r.competitors;
  if (c.from) console.log(`  competitors: ${c.items.length} thumbnails from ${c.from}/thumbs${c.items[0]?.rank ? ` (outliers.json ranks ${c.items.map((x) => x.rank).join(', ')})` : ''}`);
  else console.log(`  competitors: none found (looked in ${c.looked.map((d) => `${d}/thumbs`).join(', ')}), so the strip shows ours alone; yt outliers fetches them`);
  console.log(`  wrote ${path.relative(root, r.files.png)} (320x180 rows, then 168x94), ${r.files.each.map((f) => path.relative(root, f)).join(', ') || 'no single files'}, ${path.relative(root, r.files.json)}`);
  console.log('  next: the judge reads the strip and answers the first-glance test per thumbnail (TH90)');
}

/** --name value pairs (repeatable ones gather into a list) and the rest. */
function opts(argv, { repeat = [], flags = [] } = {}) {
  const o = {};
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    const k = a.slice(2);
    if (flags.includes(k)) { o[k] = true; continue; }
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) fail(`${a} needs a value\n${USAGE}`);
    i++;
    if (repeat.includes(k)) (o[k] ??= []).push(v); else o[k] = v;
  }
  return { o, pos };
}

async function thumbgen(_ctx, argv) {
  const { o, pos } = opts(argv, { repeat: ['ref'], flags: ['dry-run'] });
  const known = ['ref', 'out', 'prompt', 'model', 'effort', 'timeout', 'dry-run'];
  const bad = Object.keys(o).find((k) => !known.includes(k));
  if (bad) fail(`unknown option --${bad}\n${USAGE}`);
  if (pos.length !== 1) fail(`thumbgen needs one brief file\n${USAGE}`);
  const brief = path.resolve(pos[0]);
  if (!fs.existsSync(brief)) fail(`no brief ${brief}; start from the foundation's templates/thumbnail-brief.md`);
  const dir = path.resolve(o.out ?? path.dirname(brief));
  fs.mkdirSync(dir, { recursive: true });
  if (path.dirname(brief) !== dir) fs.copyFileSync(brief, path.join(dir, path.basename(brief)));
  const refs = (o.ref ?? []).map((r) => path.resolve(r));
  const timeoutMin = o.timeout ? Number(o.timeout) : GEN.timeoutMin;
  if (!(timeoutMin > 0)) fail('--timeout is minutes, a number over 0');
  if (o['dry-run']) {
    const shown = refs.map((r, i) => path.join(dir, 'refs', `ref${i + 1}-${path.basename(r).replace(/\.[^.]+$/, '')}.png`));
    console.log(`yt packaging thumbgen (dry run): codex ${codexArgs({ dir, refs: shown, model: o.model, effort: o.effort }).join(' ')}`);
    console.log('prompt (on stdin):');
    process.stdout.write(defaultPrompt({ brief, refs: shown, dir, extra: o.prompt ?? '' }));
    return;
  }
  let prepared;
  try {
    prepared = prepareRefs(dir, refs);
  } catch (e) {
    fail(e.message);
  }
  const kept = keepRound(dir);
  const before = snapshot(dir);
  const files = prepared.map((r) => r.file);
  const args = codexArgs({ dir, refs: files, model: o.model, effort: o.effort });
  console.log(`yt packaging thumbgen: ${path.relative(process.cwd(), brief) || brief}`);
  for (const r of prepared) console.log(`  ref: ${path.relative(dir, r.file)} ${r.width}x${r.height}${r.shrunk ? ` (shrunk from ${path.basename(r.from)})` : ''}`);
  if (kept) console.log(`  kept the round before in ${path.relative(dir, kept)}`);
  console.log(`  running codex ${args.slice(0, 7).join(' ')} ... (this uses the owner's ChatGPT weekly limit; output in run.log)`);
  const r = await runCodex({ args, prompt: defaultPrompt({ brief, refs: files, dir, extra: o.prompt ?? '' }), dir, timeoutMin });
  const made = changedSince(dir, before);
  for (const f of made) console.log(`  image: ${path.join(dir, f)}`);
  if (r.timedOut) fail(`codex ran past ${timeoutMin} min and was stopped; see ${r.log}`);
  if (r.code !== 0) fail(`codex exited ${r.code ?? r.signal}; see ${r.log}`);
  if (!made.length) fail(`codex wrote no new image in ${dir}; see ${r.log}`);
  console.log(`  done: ${made.length} image${made.length > 1 ? 's' : ''}, notes in notes.md, log in run.log`);
}

function compose(_ctx, argv) {
  const { o, pos } = opts(argv);
  if (pos.length !== 1) fail(`compose needs one spec file\n${USAGE}`);
  const specFile = path.resolve(pos[0]);
  const spec = readJson(specFile, 'the compose spec');
  const at = (p) => (typeof p === 'string' ? path.resolve(path.dirname(specFile), p) : p);
  if (typeof spec.base !== 'string') fail('the spec needs "base": the picture to put the logo and marks on');
  const out = o.out ? path.resolve(o.out) : at(spec.out ?? `${spec.base.replace(/\.[^.]+$/, '')}-composed.png`);
  const abs = { ...spec, base: at(spec.base), out, ...(spec.logo ? { logo: { ...spec.logo, file: at(spec.logo.file) } } : {}), ...(Array.isArray(spec.marks) ? { marks: spec.marks.map((m) => ({ ...m, file: at(m.file) })) } : {}) };
  for (const f of [abs.base, abs.logo?.file, ...(abs.marks ?? []).map((m) => m.file)].filter(Boolean)) if (!fs.existsSync(f)) fail(`not there: ${f}`);
  if (!abs.logo && !abs.marks?.length) fail('the spec places nothing: give it a "logo", "marks" or both');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const tmp = path.join(path.dirname(out), `.compose-${process.pid}.json`);
  fs.writeFileSync(tmp, JSON.stringify(abs));
  const r = spawnSync('python3', ['-I', '-B', path.join(FOUNDATION_ROOT, 'tools', 'packaging', 'py', 'thumb_compose.py'), tmp], { encoding: 'utf8' });
  fs.rmSync(tmp, { force: true });
  if (r.error) fail(`could not start python3: ${r.error.message}`);
  if (r.status !== 0) fail(`compose failed: ${(r.stderr || r.stdout).trim().split('\n').at(-1)}`);
  const done = JSON.parse(r.stdout.trim().split('\n').at(-1));
  console.log(`yt packaging compose: ${path.relative(process.cwd(), specFile) || specFile}`);
  for (const [k, m] of (done.marks ?? []).entries()) console.log(`  mark ${k + 1}: centre ${m.x},${m.y}, ${m.diameter} px`);
  if (done.logo) console.log(`  logo: ${done.logo.width}x${done.logo.height} at ${done.logo.x},${done.logo.y}`);
  console.log(`  wrote ${out} (${done.size.join('x')})`);
}

async function feed(ctx, argv) {
  const { o, pos } = opts(argv);
  if (pos.length) fail(`unexpected argument ${pos[0]}\n${USAGE}`);
  const bad = Object.keys(o).find((k) => !['queries', 'versions', 'out', 'from', 'title', 'n'].includes(k));
  if (bad) fail(`unknown option --${bad}\n${USAGE}`);
  const { root, config } = ctx;
  const dir = path.resolve(o.out ?? path.join(root, 'packaging', 'feed'));
  fs.mkdirSync(dir, { recursive: true });
  let items;
  if (o.from) {
    items = readJson(path.resolve(o.from), 'the feed');
    if (!Array.isArray(items)) fail(`${o.from} is not a list of feed items`);
  } else {
    const queries = String(o.queries ?? '').split(',').map((q) => q.trim()).filter(Boolean);
    if (!queries.length) fail('--queries "a,b" names the searches the video competes in (or --from feed.json to reuse a fetched feed)');
    const lists = [];
    for (const q of queries) {
      let found;
      try {
        found = search(q, { n: o.n ? Number(o.n) : undefined });
      } catch (e) {
        fail(e.message);
      }
      fs.writeFileSync(path.join(dir, `q-${slugOf(q)}.json`), JSON.stringify(found));
      lists.push(itemsOf(found, q));
      console.log(`  "${q}": ${lists.at(-1).length} videos`);
    }
    items = mergeFeeds(lists);
  }
  const failed = await saveThumbs(dir, items);
  const shown = items.filter((v) => !failed.includes(v.id));
  fs.writeFileSync(path.join(dir, 'feed.json'), JSON.stringify(shown, null, 1) + '\n');
  // ours: the files named, else every thumbnail candidate's image (sketch, else frame)
  let doc = null;
  try { doc = JSON.parse(fs.readFileSync(path.join(root, 'packaging', 'candidates.json'), 'utf8')); } catch { /* no candidates yet */ }
  const named = o.versions ? String(o.versions).split(',').map((v) => v.trim()).filter(Boolean).map((v) => ({ name: path.basename(v), file: path.resolve(v) })) : thumbnailImages(root, doc).filter((i) => i.file).map((i) => ({ name: `${i.id}: ${path.basename(i.rel)}`, file: i.file }));
  if (!named.length) fail('no versions: name them with --versions a.png,b.png, or give the thumbnail candidates a sketch or frame');
  for (const v of named) if (!fs.existsSync(v.file)) fail(`not there: ${v.file}`);
  const real = fs.realpathSync(dir);
  const versions = named.map((v) => ({ name: v.name, src: path.relative(real, fs.realpathSync(v.file)).split(path.sep).join('/') }));
  const pick = doc?.pick?.title !== undefined ? doc?.titles?.[doc.pick.title - 1]?.text : null;
  const ours = { title: o.title ?? pick ?? config.title ?? config.slug, channel: 'Your channel', duration: 900 };
  const page = path.join(dir, 'feed.html');
  fs.writeFileSync(page, feedPage({ feed: shown, versions, ours }));
  console.log(`yt packaging feed: ${shown.length} videos${failed.length ? ` (${failed.length} with no thumbnail left out)` : ''}, ${versions.length} of ours`);
  console.log(`  wrote ${page}`);
  console.log('  open it in a browser, scroll at normal speed and tap the first video that stops you; try each layout and each version');
}

const COMMANDS = { check, chapters, candidates, glance, thumbgen, compose, feed };

const [cmd, ...rest] = process.argv.slice(2);
if (!Object.hasOwn(COMMANDS, cmd ?? '')) {
  console.error(USAGE);
  process.exit(cmd ? 1 : 0);
}
await COMMANDS[cmd](project(), rest);

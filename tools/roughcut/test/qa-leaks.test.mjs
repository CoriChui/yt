// The final leak scan: made-up OCR lines and props, never a real private string. The "user" is a made-up name
// passed in as the machine's, the runtime's name is built the way the repo builds it.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { runtimeName } from '../../core/lib/foundation.mjs';
import { fileListing, fileNames, mergeRuns, scanLines, scanProps, textPatterns, titleBars } from '../lib/qa-leaks.mjs';

const { config } = loadConfig(null);
const final = config.privacy.finalScan;
const env = { username: 'zeldaq', home: '/Users/zeldaq', uid: 777 };
const patterns = textPatterns(config, env);
const rt = runtimeName();
const MODEL = config.privacy.blurWords[0];
const MODEL2 = config.privacy.blurWords[1];
const L = (text, box = [0.1, 0.4, 0.3, 0.03]) => ({ text, box });
const kinds = (lines, o = {}) => scanLines(lines, { patterns, final, ...o }).map((h) => h.kind);

test('the user name in an absolute path, and the home folder, are found; the name in plain prose is not this scan\'s job', () => {
  assert.deepEqual(kinds([L('cd /Users/zeldaq/Desktop/x')]), ['home path']);
  assert.deepEqual(kinds([L('cd /Users/anyoneelse/x')]), ['home path']);
  assert.deepEqual(kinds([L('see /home/zeldaq/code')]), ['home path']);
  assert.deepEqual(kinds([L('C:\\Users\\bob\\x')]), ['home path']);
  assert.deepEqual(kinds([L('zeldaq said hello')]), []);
  assert.deepEqual(kinds([L('the /usr/local/bin folder')]), []);
});

test('temp paths of the agent runtime are found by their shape, with the user id', () => {
  assert.deepEqual(kinds([L(`/private/tmp/${rt}-777/proj/x`)]), ['temp path']);
  assert.deepEqual(kinds([L(`${rt}-501 scratch`)]), ['temp path']);
  assert.deepEqual(kinds([L(`config in .${rt}/settings`)]), ['temp path']);
  assert.deepEqual(kinds([L('/pravate/tmp/x')]), ['temp path']);
  assert.deepEqual(kinds([L('/var/folders/ab/cd/T/x')]), ['temp path']);
  assert.deepEqual(kinds([L('a plain /tmp-like word and tmp files')]), []);
  assert.deepEqual(kinds([L(`${rt} is a word with no number`)]), []);
});

test('model names are fine in the picture; the bug-report scrubber still finds them (owner, 2026-11-23: "drop it")', () => {
  assert.deepEqual(kinds([L(`model ${MODEL} | ctx 12%`)]), []);
  assert.deepEqual(kinds([L(MODEL2.replace(' ', ''))]), []);
  assert.deepEqual(kinds([L('using GPT-4 today')]), []);
  const scrub = textPatterns(config, env, { withVendor: true });
  const k = (t) => scanLines([L(t)], { patterns: scrub, final }).map((h) => h.kind);
  assert.deepEqual(k(`model ${MODEL} | ctx 12%`), ['model name']);
  assert.deepEqual(k(MODEL2.replace(' ', '')), ['model name']);
  assert.deepEqual(k('using GPT-4 today'), ['model name']);
  assert.deepEqual(k('Llama 3 8B'), ['model name']);
  // a name with no version, or a look-alike word, is not a model line
  assert.deepEqual(k('the sonnet form has 14 lines'), []);
  assert.deepEqual(k('a gptable file'), []);
});

test('leak words: Latin whole words, and other scripts anywhere in the line', () => {
  const leak = ['acmecorp', '秘密会社'];
  assert.deepEqual(kinds([L('works at AcmeCorp now')], { leak }), ['leak word']);
  assert.deepEqual(kinds([L('acmecorporation is a different word')], { leak }), []);
  assert.deepEqual(kinds([L('これは秘密 会社の話')], { leak }), ['leak word']);
});

test('title bars: an app name in the top band, an emulator title anywhere; the same word in the body is fine', () => {
  const top = (text) => [{ text, box: [0.3, 0.01, 0.2, 0.03] }];
  const body = (text) => [{ text, box: [0.3, 0.5, 0.2, 0.03] }];
  assert.deepEqual(kinds(top('Android Emulator - Pixel_6:5554'), { titles: true }), ['title bar']);
  assert.deepEqual(kinds(top('Ghostty'), { titles: true }), ['title bar']);
  assert.deepEqual(kinds(body('Ghostty'), { titles: true }), []);
  assert.deepEqual(kinds(body('emulator-5554 offline'), { titles: true }), ['title bar']);
  // off for designed shots (a card heading may name an app)
  assert.deepEqual(kinds(top('Ghostty')), []);
  assert.deepEqual(titleBars(top('Ghosttyx'), final), []);
});

test('file listings: ls -l rows, or three or more bare names; code and sentences are not listings', () => {
  assert.ok(fileListing([L('-rw-r--r--  1 zeldaq  staff  1204 Nov  9 22:11 timer.js')], final)?.long);
  assert.equal(fileListing([L('timer.js'), L('timer.test.js'), L('README.md')], final).n, 3);
  assert.equal(fileListing([L('├── timer.js'), L('├── timer.test.js'), L('└── spec.md')], final).n, 3);
  assert.equal(fileListing([L('timer.js  timer.test.js  spec.md')], final).n, 3);
  assert.equal(fileListing([L('src/'), L('docs/'), L('spec.md')], final).n, 3);
  assert.equal(fileListing([L('timer.js'), L('spec.md')], final), null, 'two names are not a listing');
  assert.equal(fileListing([L('import x from "./timer.js"'), L('Wrote timer.js and timer.test.js and spec.md')], final), null);
  assert.equal(fileListing([L('the version is 3.14 and the ratio is 2.5')], final), null);
  assert.deepEqual(fileNames('Created timer.js', final.fileExts), []);
});

test('a hit carries its kind and position, never the private text', () => {
  const [h] = scanLines([L('cd /Users/zeldaq/secret', [0.25, 0.5, 0.4, 0.03])], { patterns, final });
  assert.equal(h.rule, 'privacy-final');
  assert.match(h.where, /^home path on screen at x 25%, y 50%/);
  assert.ok(!JSON.stringify(h).includes('zeldaq') && !JSON.stringify(h).includes('secret'));
});

test('props: every string is read, file references are not, and the message names the prop, not the text', () => {
  const props = { lines: [{ text: 'built in /Users/zeldaq/x' }, { text: 'fine', tone: 'dim' }], pop: { image: '/Users/zeldaq/pic.png' }, bg: 'file:~/Users/zeldaq/a.png', note: `${MODEL} did it` };
  const r = scanProps(props, { patterns, final });
  assert.deepEqual(r.map((x) => x.kind).sort(), ['home path']);
  assert.ok(r.every((x) => x.rule === 'privacy-props' && !x.where.includes('zeldaq')));
  assert.ok(r.some((x) => x.where === 'home path in the props (lines[0].text)'));
  assert.deepEqual(scanProps({ lines: [{ text: 'One page, one timer' }] }, { patterns, final }), []);
});

test('props: file names spread over several items still make a listing', () => {
  const r = scanProps({ items: [{ text: 'timer.js' }, { text: 'timer.test.js' }, { text: 'spec.md' }] }, { patterns, final });
  assert.deepEqual(r.map((x) => x.rule), ['privacy-props']);
});

test('runs: consecutive frames of one kind make one run, a gap makes two', () => {
  const h = (kind) => [{ kind, rule: 'privacy-path', where: kind }];
  const frames = [0, 0.1, 0.2, 1.0, 1.1].map((t) => ({ t, hits: h('temp path') })).concat([{ t: 1.2, hits: [] }]);
  const runs = mergeRuns(frames, 0.25);
  assert.deepEqual(runs.map((r) => [r.from, r.to, r.frames]), [[0, 0.2, 3], [1, 1.1, 2]]);
});

test('the config holds the settings and none of the private strings', () => {
  assert.ok(final.fileExts.includes('js') && final.appNames.length && final.titlePatterns.length);
  const text = JSON.stringify(config.privacy);
  assert.ok(!text.toLowerCase().includes(rt));
});

test('the runtime and maker names are not scanned for in the picture; paths and accounts still are', async () => {
  const { makerName } = await import('../../core/lib/foundation.mjs');
  const cfg = { ...config, privacy: { ...config.privacy, blurWords: [...config.privacy.blurWords, `${rt} Code 2`], finalScan: { ...final, modelNames: [rt, makerName()] } } };
  const text = [L(`${rt} Code 2`), L(`${rt} 4`), L(`${makerName()} 3`), L(MODEL)];
  assert.deepEqual(scanLines(text, { patterns: textPatterns(cfg, env), final }).map((h) => h.kind), []);
  assert.deepEqual(kinds([L(`/private/tmp/${rt}-777/x`)]), ['temp path']);
  const withPaths = scanLines([L(`/private/tmp/${rt}-777/x`), L('cd /Users/anyone/x')], { patterns: textPatterns(cfg, env, {}), final }).map((h) => h.kind);
  assert.deepEqual(withPaths, ['temp path', 'home path']);
});

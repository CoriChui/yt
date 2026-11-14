// Filing Freesound and Mixkit downloads into the library inbox, on temp folders only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { classifyDownload, fileDownloads, freesoundLicence, freesoundSearchUrl } from '../lib/sfx-inbox.mjs';

test('classifyDownload reads Freesound and Mixkit names and ignores the rest', () => {
  assert.deepEqual(classifyDownload('531947__eminyildirim__ui-click.wav'), { source: 'freesound', id: '531947', user: 'eminyildirim', title: 'ui-click' });
  assert.deepEqual(classifyDownload('mixkit-soft-click-1124 (1).wav'), { source: 'mixkit', id: '1124' });
  assert.equal(classifyDownload('2026-07-05.mp3'), null);
  assert.equal(classifyDownload('voice note.ogg'), null);
});

test('freesoundSearchUrl carries the CC0 and duration filters in the site syntax', () => {
  const u = freesoundSearchUrl('soft click', 6);
  assert.equal(u, 'https://freesound.org/search/?q=soft+click&f=license%3A%22Creative+Commons+0%22+duration%3A%5B0+TO+6%5D&d0=0&d1=6');
});

// The licence markup of a real sound page (https://freesound.org/s/531947/, checked 2026-11-13), trimmed: the sound's own licence is
// the link titled "Go to the full license text". The CC0 page is the same markup with the CC0 link.
const licenceBlock = (href, label) => `<div class="v-spacing-top-5 middle">
  <span class="bw-icon-by text-light-grey text-30"></span> <a title="Go to the full license text" href="${href}" target="_blank" class="bw-link--black text-20 h-spacing-left-2 padding-right-4">${label}</a>
</div>`;
const PAGE_CC0 = licenceBlock('https://creativecommons.org/publicdomain/zero/1.0/', 'Creative Commons 0');
const PAGE_BY = licenceBlock('https://creativecommons.org/licenses/by/4.0/', 'Attribution 4.0');
const PAGE_BY_MENTIONING_CC0 = `<div class="description">Remix of a Creative Commons 0 sound, see <a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a></div>${PAGE_BY}`;

test('freesoundLicence reads the sound own licence link only', () => {
  assert.equal(freesoundLicence(PAGE_CC0), 'CC0 1.0');
  assert.equal(freesoundLicence(PAGE_BY), 'other');
  assert.equal(freesoundLicence(PAGE_BY_MENTIONING_CC0), 'other');
  assert.equal(freesoundLicence(`${PAGE_CC0}${PAGE_BY}`), 'other');
  assert.equal(freesoundLicence('<p>Creative Commons 0</p><a href="https://creativecommons.org/publicdomain/zero/1.0/">x</a>'), null);
  assert.equal(freesoundLicence(''), null);
});

const NOW = new Date('2026-11-13T10:00:00Z');
const manifestOf = (lib) => JSON.parse(fs.readFileSync(path.join(lib, 'inbox', 'manifest.json'), 'utf8'));

test('fileDownloads files, rejects and sets aside as the brief says', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-sfx-inbox-')));
  const downloads = path.join(root, 'Downloads');
  const lib = path.join(root, 'lib');
  fs.mkdirSync(downloads);
  fs.mkdirSync(path.join(lib, 'inbox', 'mixkit'), { recursive: true });
  const w = (f, s) => fs.writeFileSync(f, s);
  w(path.join(downloads, '100__ann__tick.wav'), 'cc0 bytes');
  w(path.join(downloads, '200__bob__by.wav'), 'by bytes');
  w(path.join(downloads, '300__cat__broken.wav'), 'broken');
  w(path.join(downloads, 'mixkit-soft-click-1124.wav'), 'mixkit one');
  w(path.join(downloads, 'mixkit-soft-click-1124 (1).wav'), 'mixkit one');
  w(path.join(downloads, 'mixkit-pop-2358.wav'), 'new pop bytes');
  w(path.join(downloads, 'voice note.ogg'), 'mine');
  w(path.join(lib, 'inbox', 'mixkit', 'mixkit-pop-2358.wav'), 'old pop');
  w(path.join(lib, 'inbox', 'manifest.json'), JSON.stringify([{ file: 'mixkit/mixkit-pop-2358.wav', source: 'mixkit' }]));
  const pages = { 'https://freesound.org/s/100/': PAGE_CC0, 'https://freesound.org/s/200/': PAGE_BY };
  const readPage = async (u) => {
    if (u.includes('/300/')) throw new Error('offline');
    return pages[u];
  };
  const r = await fileDownloads({ downloads, libraryDir: lib, readPage, now: NOW });

  assert.equal(r.filed.length, 3);
  assert.deepEqual(fs.readdirSync(path.join(lib, 'raw', 'duplicates')), ['mixkit-soft-click-1124 (1).wav']);
  assert.equal(r.duplicates.length, 1);
  assert.deepEqual(r.left.map((l) => l.why).sort(), ['could not read the Freesound page', 'licence is not CC0']);
  assert.ok(fs.existsSync(path.join(downloads, 'voice note.ogg')));
  assert.ok(fs.existsSync(path.join(downloads, '200__bob__by.wav')));
  assert.ok(fs.existsSync(path.join(lib, 'inbox', 'freesound', '100__ann__tick.wav')));
  assert.ok(fs.existsSync(path.join(lib, 'inbox', 'mixkit', 'mixkit-pop-2358 (2).wav')));
  assert.equal(fs.readFileSync(path.join(lib, 'inbox', 'mixkit', 'mixkit-pop-2358.wav'), 'utf8'), 'old pop');

  const m = manifestOf(lib);
  assert.equal(m.length, 4);
  const fsr = m.find((x) => x.file === 'freesound/100__ann__tick.wav');
  assert.deepEqual(fsr, { file: 'freesound/100__ann__tick.wav', source: 'freesound', pack_or_category: 'ann', author: 'ann', page_url: 'https://freesound.org/s/100/', licence: 'CC0 1.0', licence_url: 'https://creativecommons.org/publicdomain/zero/1.0/', licence_proof: 'https://freesound.org/s/100/', fetched: '2026-11-13' });
  const mk = m.find((x) => x.file === 'mixkit/mixkit-soft-click-1124.wav');
  assert.equal(mk.mixkit_id, '1124');
  assert.equal(mk.licence, 'Mixkit Sound Effects Free License');
  assert.equal(mk.licence_url, 'https://mixkit.co/license/#sfxFree');
  assert.equal(mk.licence_proof, 'https://mixkit.co/license/#sfxFree');
  assert.equal(mk.pack_or_category, 'mixkit');
  assert.ok(m.find((x) => x.file === 'mixkit/mixkit-pop-2358 (2).wav'));
});

function plainSetup(manifest) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-sfx-inbox-')));
  const downloads = path.join(root, 'Downloads');
  const lib = path.join(root, 'lib');
  fs.mkdirSync(downloads);
  fs.mkdirSync(path.join(lib, 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(downloads, 'mixkit-a-1.wav'), 'one');
  fs.writeFileSync(path.join(downloads, 'mixkit-b-2.wav'), 'two');
  if (manifest !== undefined) fs.writeFileSync(path.join(lib, 'inbox', 'manifest.json'), manifest);
  return { downloads, lib };
}

test('a corrupt or non-list manifest refuses before anything moves', async () => {
  for (const bad of ['{not json', '{"a":1}']) {
    const { downloads, lib } = plainSetup(bad);
    await assert.rejects(fileDownloads({ downloads, libraryDir: lib, now: NOW }), /manifest\.json.*nothing was moved/);
    assert.deepEqual(fs.readdirSync(downloads).sort(), ['mixkit-a-1.wav', 'mixkit-b-2.wav']);
    assert.equal(fs.readFileSync(path.join(lib, 'inbox', 'manifest.json'), 'utf8'), bad);
  }
});

test('a move that fails part-way still leaves a record for each file already moved', async () => {
  const { downloads, lib } = plainSetup('[]');
  let n = 0;
  const moveFile = (from, to) => {
    if (++n === 2) throw new Error('EACCES: permission denied');
    fs.renameSync(from, to);
  };
  await assert.rejects(
    fileDownloads({ downloads, libraryDir: lib, now: NOW, moveFile }),
    (e) => /EACCES/.test(e.message) && e.filed.length === 1,
  );
  assert.deepEqual(manifestOf(lib).map((r) => r.file), ['mixkit/mixkit-a-1.wav']);
  assert.ok(fs.existsSync(path.join(lib, 'inbox', 'mixkit', 'mixkit-a-1.wav')));
  assert.ok(fs.existsSync(path.join(downloads, 'mixkit-b-2.wav')));
});

// the command line, over a temp Downloads and library named by config
const AUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs');

function cliSetup({ recording = false } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-sfx-inbox-cli-')));
  const out = path.join(dir, 'out');
  const lib = path.join(dir, 'lib');
  const downloads = path.join(dir, 'Downloads');
  fs.mkdirSync(path.join(out, 'state'), { recursive: true });
  fs.mkdirSync(downloads);
  if (recording) fs.writeFileSync(path.join(out, 'state', 'recording.json'), '{}');
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out }, audio: { sfx: { library: lib, downloads } } }));
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.2', path.join(downloads, 'mixkit-soft-click-1124.wav')]);
  assert.equal(r.status, 0, String(r.stderr));
  return { dir, lib, downloads };
}
const yt = (dir, ...args) => spawnSync('node', [AUDIO, 'sfx', ...args], { cwd: dir, encoding: 'utf8' });

test('inbox refuses while OBS records and moves nothing', () => {
  const { dir, downloads } = cliSetup({ recording: true });
  const r = yt(dir, 'inbox');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /OBS is recording/);
  assert.ok(fs.existsSync(path.join(downloads, 'mixkit-soft-click-1124.wav')));
});

test('inbox files a Mixkit download, re-indexes, and find shows the Freesound link', () => {
  const { dir, lib, downloads } = cliSetup();
  const r = yt(dir, 'inbox');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 filed, 0 left in Downloads, 0 duplicate\(s\) set aside/);
  assert.match(r.stdout, /1 sounds offered \(mixkit 1\)/);
  assert.equal(fs.existsSync(path.join(downloads, 'mixkit-soft-click-1124.wav')), false);
  assert.ok(fs.existsSync(path.join(lib, 'inbox', 'mixkit', 'mixkit-soft-click-1124.wav')));
  const f = yt(dir, 'find', 'soft', 'click');
  assert.equal(f.status, 0, f.stderr);
  assert.match(f.stdout, /^Freesound: https:\/\/freesound\.org\/search\/\?q=soft\+click&f=license/m);
  assert.match(f.stdout, /mixkit\/mixkit-soft-click-1124\.wav/);
});

// Epidemic Sound browser downloads: the download's Content-Disposition name is "ES_<title> - Epidemic Sound.<wav|mp3>"
test('classifyDownload reads Epidemic names, with a (1) copy suffix and a music track\'s artist, and leaves other ES_ names alone', () => {
  const name = 'ES_Games, Video, Negative Answer, Disconnected - Epidemic Sound.wav';
  assert.deepEqual(classifyDownload(name), { source: 'epidemic', title: 'Games, Video, Negative Answer, Disconnected' });
  assert.deepEqual(classifyDownload('ES_Soft Tap - Epidemic Sound (1).mp3'), { source: 'epidemic', title: 'Soft Tap' });
  assert.deepEqual(classifyDownload('es_Soft Tap - epidemic sound.WAV'), { source: 'epidemic', title: 'Soft Tap' });
  assert.equal(classifyDownload('ES_foo.wav'), null);
  // a music track is named after its artist (Epidemic's stem bundle for Computer Wiz, 2026-11-13: "ES_Computer Wiz - Marten Moses.wav")
  assert.deepEqual(classifyDownload('ES_foo - Someone Else.wav'), { source: 'epidemic', title: 'foo', artist: 'Someone Else' });
  assert.equal(classifyDownload('ES_foo - Epidemic Sound.ogg'), null);
});

test('fileDownloads files Epidemic downloads without an id, sets a copy aside and leaves ES_foo.wav', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-sfx-inbox-')));
  const downloads = path.join(root, 'Downloads');
  const lib = path.join(root, 'lib');
  fs.mkdirSync(downloads);
  fs.mkdirSync(path.join(lib, 'inbox'), { recursive: true });
  const name = 'ES_Games, Video, Negative Answer, Disconnected - Epidemic Sound.wav';
  fs.writeFileSync(path.join(downloads, name), 'epidemic bytes');
  fs.writeFileSync(path.join(downloads, name.replace('.wav', ' (1).wav')), 'epidemic bytes');
  fs.writeFileSync(path.join(downloads, 'ES_foo.wav'), 'other');
  const r = await fileDownloads({ downloads, libraryDir: lib, readPage: async () => { throw new Error('no page reads for Epidemic'); }, now: NOW });
  assert.equal(r.filed.length, 1);
  assert.equal(r.duplicates.length, 1);
  assert.ok(fs.existsSync(path.join(lib, 'inbox', 'epidemic', name)));
  assert.ok(fs.existsSync(path.join(downloads, 'ES_foo.wav')));
  assert.deepEqual(manifestOf(lib), [{
    file: `epidemic/${name}`,
    source: 'epidemic',
    pack_or_category: 'epidemic',
    licence: 'Epidemic Sound subscription',
    licence_url: 'https://www.epidemicsound.com/licensing/',
    page_url: null,
    licence_proof: `epidemic download, id unknown: ${name}`,
    epidemic_id: null,
    title: 'Games, Video, Negative Answer, Disconnected',
    fetched: '2026-11-13',
  }]);
});

test('inbox on the command line says an Epidemic file was filed without an id', () => {
  const { dir, lib, downloads } = cliSetup();
  const name = 'ES_Soft Tap - Epidemic Sound.wav';
  const r0 = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=500:duration=0.2', path.join(downloads, name)]);
  assert.equal(r0.status, 0, String(r0.stderr));
  const r = yt(dir, 'inbox');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /filed without an Epidemic id: ES_Soft Tap - Epidemic Sound\.wav; run yt audio sfx add .*--id <uuid>.* to record it/);
  assert.match(r.stdout, /2 sounds offered \(epidemic 1, mixkit 1\)/);
  assert.ok(fs.existsSync(path.join(lib, 'inbox', 'epidemic', name)));
});

test('fileDownloads leaves an ES_ file of the music minimum or more and says to run music inbox', async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-sfx-inbox-')));
  const downloads = path.join(root, 'Downloads');
  const lib = path.join(root, 'lib');
  fs.mkdirSync(downloads);
  fs.mkdirSync(path.join(lib, 'inbox'), { recursive: true });
  fs.writeFileSync(path.join(downloads, 'ES_Long Song - Epidemic Sound.wav'), '30');
  fs.writeFileSync(path.join(downloads, 'ES_Soft Tap - Epidemic Sound.wav'), '5');
  const measure = (f) => Number(fs.readFileSync(f, 'utf8'));
  const r = await fileDownloads({ downloads, libraryDir: lib, musicMinSec: 20, measure, now: NOW });
  assert.deepEqual(r.filed.map((f) => path.basename(f.from)), ['ES_Soft Tap - Epidemic Sound.wav']);
  assert.deepEqual(r.left, [{ file: 'ES_Long Song - Epidemic Sound.wav', why: 'music: run yt audio music inbox' }]);
  assert.ok(fs.existsSync(path.join(downloads, 'ES_Long Song - Epidemic Sound.wav')));
});

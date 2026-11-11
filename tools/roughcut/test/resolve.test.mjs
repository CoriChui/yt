import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readCut } from '../lib/cut.mjs';
import { beatMarkers, importFile, luaString, resolveScriptDirs } from '../lib/resolve.mjs';
import { slateArgs, slateFile, slateText } from '../lib/slate.mjs';

const cut = readCut({
  media: { B: '/m/b.mp4' },
  beats: [
    { scene: 'SC01', label: 'HOOK', placeholder: 2, note: 'needs the tool' },
    { scene: 'SC07', label: 'Publish "02"', src: 'B', in: 10, dur: 3 },
    { label: 'no scene', src: 'B', in: 20, dur: 1.5 },
  ],
});

test('markers: one per beat at its start frame, placeholders red', () => {
  assert.deepEqual(beatMarkers(cut), [
    { frame: 0, color: 'Red', name: 'SC01 HOOK', note: 'needs the tool' },
    { frame: 120, color: 'Blue', name: 'SC07 Publish "02"', note: '' },
    { frame: 300, color: 'Blue', name: 'no scene', note: '' },
  ]);
});

test('lua strings and the import file', () => {
  assert.equal(luaString('a "b"\\c\nd'), '"a \\"b\\"\\\\c\\nd"');
  const lua = importFile({ fcpxml: '/x/ep1.fcpxml', timelineName: 'Ep 1', report: '/x/r.txt', markers: beatMarkers(cut) });
  assert.match(lua, /^-- Written by yt cut timeline/);
  assert.match(lua, /fcpxml = "\/x\/ep1.fcpxml",/);
  assert.match(lua, /\{ frame = 120, color = "Blue", name = "SC07 Publish \\"02\\"", note = "" \},/);
  assert.match(lua, /return \{[\s\S]*\}\n$/);
});

test('slates: text, stable names, ffmpeg arguments', () => {
  const b = cut.beats[0];
  assert.equal(slateText(b), 'PLACEHOLDER  SC01\nHOOK\nneeds the tool');
  const f1 = slateFile('/s', b, cut);
  assert.match(f1, /^\/s\/slate-[0-9a-f]{10}\.mp4$/);
  assert.equal(slateFile('/s', b, cut), f1);
  assert.notEqual(slateFile('/s', { ...b, durSec: 3 }, cut), f1);
  const a = slateArgs({ textFiles: ['/t0.txt', '/t1.txt'], out: '/o.mp4', durSec: 2, fps: 60, width: 3840, height: 2160, font: '/System/Library/Fonts/Supplemental/Arial.ttf', ink: '0xece6da', paper: '0x1e1e2e' });
  assert.ok(a.includes('color=c=0x1e1e2e:s=3840x2160:r=60:d=2'));
  const vf = a[a.indexOf('-vf') + 1];
  assert.equal(vf.split(',drawtext=').length, 2); // one drawtext per line
  assert.ok(vf.includes('textfile=/t0.txt') && vf.includes('textfile=/t1.txt'));
  assert.equal(a[a.length - 1], '/o.mp4');
  // with the backdrop png the slate is that picture held, not a flat colour
  const b2 = slateArgs({ textFiles: ['/t0.txt'], out: '/o.mp4', durSec: 2, fps: 60, width: 3840, height: 2160, font: '/f.ttf', ink: '0xece6da', paper: '0x1e1e2e', image: '/s/backdrop.png' });
  assert.ok(b2.join(' ').includes('-loop 1 -framerate 60 -t 2 -i /s/backdrop.png'));
  assert.ok(!b2.join(' ').includes('color=c='));
  // a new backdrop makes new slates
  assert.notEqual(slateFile('/s', b, cut, { edge: '#0d0f1b' }), slateFile('/s', b, cut, {}));
  assert.equal(slateFile('/s', b, cut, {}), slateFile('/s', b, cut, {}));
});

test('resolve script folders for both builds', () => {
  const d = resolveScriptDirs('/Users/u');
  assert.equal(d.appStore, '/Users/u/Library/Containers/com.blackmagic-design.DaVinciResolveLite/Data/Library/Application Support/Fusion/Scripts/Utility');
  assert.equal(d.download, '/Users/u/Library/Application Support/Blackmagic Design/DaVinci Resolve/Fusion/Scripts/Utility');
});

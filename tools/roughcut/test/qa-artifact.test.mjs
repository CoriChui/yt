import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { runTimeline } from '../build-timeline.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { gate, project, skip } from './qa-rules-helpers.mjs';

test('artifact silence fails QA and the timeline build even under an audible preview', { skip, timeout: 180000 }, async () => {
  assert.ok(RULES.includes('artifact-silent'));
  const p = project({ beats: [
    { label: 'Footage', src: 'A', in: 0, dur: 3, artifactSound: true },
    { label: 'Intentional pause', src: 'A', in: 3, dur: 3, artifactSound: { silent: 'Owner chose a silent pause' } },
  ] });
  // The preview still has sound. The artifact's first window has none and its second does.
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-threads', '8', '-filter_threads', '1', '-f', 'lavfi', '-i', 'color=s=320x180:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=1000:d=6', '-af', "volume=if(lt(t\\,3)\\,0\\,1):eval=frame", '-c:v', 'libx264', '-preset', 'ultrafast', p.clip], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const result = await gate(p, { layoutOnly: true });
  const flags = result.flags.filter((f) => f.rule === 'artifact-silent');
  assert.deepEqual(flags.map((f) => [f.beat, f.severity, f.timeline]), [[1, 'error', 0]]);
  assert.equal(result.ok, false);
  const before = fs.readdirSync(p.out);
  assert.throws(() => runTimeline(p.ctx(), { gaps: true }), /artifact sound failed:[\s\S]*beat 1 at 0:00.0/);
  assert.deepEqual(fs.readdirSync(p.out), before);
  assert.ok(!fs.existsSync(path.join(p.out, 'cut.fcpxml')));
  // The loud part of the same capture passes. A changed-only gate must recheck sound intent.
  const raw = structuredClone(p.raw);
  raw.beats[0].in = 3;
  raw.beats[1].artifactSound = true;
  p.write(raw);
  const pass = await gate(p, { layoutOnly: true, changed: true });
  assert.equal(pass.flags.filter((f) => f.rule === 'artifact-silent').length, 0);
});

test('configured capture aliases need sound without individual beat tags', { skip, timeout: 180000 }, async () => {
  const p = project({ video: { audio: { artifact: 'artifact-sound.json' } } });
  fs.writeFileSync(path.join(p.root, 'artifact-sound.json'), JSON.stringify({ captures: { TAKE: { file: p.clip, events: 'events.json' } } }));
  const raw = structuredClone(p.raw);
  raw.beats[0].mute = true;
  p.write(raw);
  const result = await gate(p, { layoutOnly: true });
  assert.deepEqual(result.flags.filter((f) => f.rule === 'artifact-silent').map((f) => f.beat), [1]);
  const repeated = await gate(p, { layoutOnly: true, changed: true });
  assert.deepEqual(repeated.flags.filter((f) => f.rule === 'artifact-silent').map((f) => f.beat), [1]);
  assert.throws(() => runTimeline(p.ctx(), { gaps: true }), /beat 1[\s\S]*muted/);
  raw.beats[0].artifactSound = { silent: 'A deliberate silent pause' };
  p.write(raw);
  const pass = await gate(p, { layoutOnly: true });
  assert.equal(pass.flags.filter((f) => f.rule === 'artifact-silent').length, 0);
});

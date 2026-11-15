// shotView: a HyperFrames shot carries what its scene resolves; a failure is never silent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { shotView } from '../lib/shot-view.mjs';

const hf = { name: 'q', composition: 'Quote', engine: 'hyperframes', props: { text: 'one two three' } };

test('a Remotion shot is the shot with the list defaults, nothing else', () => {
  const v = shotView({ defaults: { Card: { step: 1 } } }, { name: 'c', composition: 'Card', engine: 'remotion', props: { lines: [] } }, { config: loadConfig(null).config });
  assert.deepEqual(v, { name: 'c', composition: 'Card', engine: 'remotion', props: { step: 1, lines: [] } });
});

test('a HyperFrames shot carries tokens, look and the word times file times', () => {
  const { config } = loadConfig(null);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-view-'));
  const c = { ...config, paths: { ...config.paths, output: out } };
  fs.mkdirSync(path.join(out, 'audio'), { recursive: true });
  const times = [{ word: 'one', at: 0.5 }, { word: 'two', at: 1 }, { word: 'three', at: 3.8 }];
  fs.writeFileSync(path.join(out, 'audio', 'word-times.json'), JSON.stringify({ voice: 'real', shots: { q: { beat: 1, times } } }));
  const v = shotView({}, hf, { config: c });
  assert.deepEqual(v.times, times);
  assert.ok(v.tokens && v.look && !v.viewError);
});

test('when the shot cannot be resolved the view says why instead of dropping it silently', () => {
  const v = shotView({}, hf, { config: { look: null, motion: {}, timeline: {} } });
  assert.equal(v.props.text, 'one two three');
  assert.equal(typeof v.viewError, 'string');
  assert.ok(v.viewError.length > 0);
});

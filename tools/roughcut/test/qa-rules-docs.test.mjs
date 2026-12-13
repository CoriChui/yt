// The ported rules are listed in the video-qa skill, known to the waiver check, and their settings are in config.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadConfig } from '../../core/lib/project.mjs';
import { RULES } from '../lib/qa-waivers.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const NEW = ['raw-id-on-screen', 'highlight-off-object', 'draft-voice-in-final', 'standin-in-final', 'banned-design-word', 'banned-voice-word', 'illustration-label', 'quote-source', 'replayed-footage', 'camera-move', 'caption-overlap', 'card-row', 'edge-text', 'empty-start', 'empty-end', 'real-footage-count', 'underline-offset', 'frame-height', 'backdrop-mismatch', 'one-stagger', 'linear-move', 'reference-distance', 'sound-off', 'overlay-blank', 'overlay-clipped', 'overlay-outside-safe', 'overlay-timing', 'overlay-size', 'same-moment-zoom', 'full-frame-flash', 'picture-loops-back', 'slow-mo-held-frames', 'footage-repeated-frames', 'overlay-covers-footage', 'unexplained-code', 'camera-reversal', 'camera-no-cause', 'camera-budget', 'loss-mark-pile', 'loss-mark-on-building'];

test('every ported rule is in the video-qa skill and is a known rule name', () => {
  const skill = fs.readFileSync(path.join(root, 'skills', 'video-qa', 'rules.md'), 'utf8');
  for (const r of NEW) {
    assert.ok(skill.includes(`\`${r}\``), `${r} is not in skills/video-qa/rules.md`);
    assert.ok(RULES.includes(r), `${r} is not in RULES`);
  }
});

test('the settings of the ported rules are in config/defaults.json, and nothing is built in for a project', () => {
  const { config } = loadConfig(null);
  assert.deepEqual(config.story.bannedWords, []);
  assert.deepEqual(config.qa.severity, {});
  for (const k of ['replay', 'camera', 'captionZone', 'cardRow', 'edgeText', 'emptyStart', 'emptyEnd', 'realFootage', 'underline', 'illustration']) assert.equal(typeof config.qa[k], 'object', k);
  assert.deepEqual(config.qa.cardRow.scenes, {});
  assert.deepEqual(config.qa.realFootage.srcs, []);
  // every th.<group>.<key> that the new code reads is there
  const lib = path.join(root, 'tools', 'roughcut', 'lib');
  const groups = { 'qa-camera.mjs': ['camera', 'captionZone'], 'qa-layout.mjs': ['cardRow', 'realFootage'], 'qa-designed.mjs': ['edgeText', 'emptyStart', 'emptyEnd'], 'qa-underline.mjs': ['underline'], 'qa-replay.mjs': ['replay'] };
  for (const [file, names] of Object.entries(groups)) {
    const text = fs.readFileSync(path.join(lib, file), 'utf8');
    for (const m of text.matchAll(/\bth\.([a-zA-Z]+)\b/g)) assert.ok(names.some((g) => m[1] in config.qa[g]), `${file}: th.${m[1]} is not in qa.${names.join(' or qa.')}`);
  }
});

// The sound studio's music panel, driven the way the owner uses it: the page's own script runs in a vm over a small fake
// page and a fake Web Audio, and the test presses its buttons and moves its sliders. Every track here is a TEST FIXTURE (no
// file is read); the fake audio only records what the page asks it to play and at what level.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';

import { MUSIC_DEFAULTS } from '../lib/music-library.mjs';
import { studioPage } from '../lib/sfx-studio-page.mjs';

const DUCK = MUSIC_DEFAULTS.duck;
const ALT = { id: 'a1', title: 'Paper Lanterns', licence: 'Epidemic Sound subscription', bpm: null, durSec: 120, moods: ['calm'], in: 0, proposed: true };

function el(tag = 'div') {
  const h = {};
  const attrs = {};
  return {
    tagName: tag.toUpperCase(), textContent: '', value: '', checked: false, hidden: false, disabled: false, type: '', className: '', title: '',
    style: {}, dataset: {}, children: [], clientWidth: 800, max: '', min: '', currentTime: 0, paused: true, readyState: 4, volume: 1, muted: false, playbackRate: 1,
    addEventListener(t, f) { (h[t] ??= []).push(f) },
    fire(t, e = {}) { for (const f of h[t] ?? []) f.call(this, { target: this, preventDefault() {}, ...e }) },
    appendChild(c) { this.children.push(c); return c },
    setAttribute(k, v) { attrs[k] = String(v) },
    getAttribute(k) { return attrs[k] ?? null },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 30 }),
    closest: () => null, focus() {}, setPointerCapture() {}, play() { this.paused = false }, pause() { this.paused = true },
  };
}

// a gain param that keeps its value at the audio clock's time from the calls the page makes
function param(clock) {
  const calls = [];
  return {
    calls, value: 1,
    setValueAtTime(v, t) { calls.push({ v, t }) },
    setTargetAtTime(v, t) { calls.push({ v, t }) },
    linearRampToValueAtTime(v, t) { calls.push({ v, t }) },
    exponentialRampToValueAtTime(v, t) { calls.push({ v, t }) },
    db() { const past = calls.filter((c) => c.t <= clock.t + 1e-9); return 20 * Math.log10(past.length ? past.at(-1).v : this.value) },
  };
}

/** The page with one music lane and no cues, running in a vm; returns the handles the tests press. */
function openPage(alts = [ALT]) {
  const html = studioPage({
    title: 'Sound studio', cutName: 'Try', beats: [{ tlStart: 0, pStart: 0, tlLen: 10, pLen: 10 }, { tlStart: 10, pStart: 10, tlLen: 20, pLen: 20 }], total: 30,
    cues: [], base: [], changes: 0, voicePeak: null, ceilingDb: null, tailMs: 150, frameSec: 1 / 30, alternatives: 8, freesoundMaxSec: 6,
    music: { cues: [], base: [], speech: null, duck: DUCK, dynamic: MUSIC_DEFAULTS.dynamic, spots: [], changes: 0 },
  });
  const script = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  const els = new Map();
  const byId = (id) => { if (!els.has(id)) els.set(id, el(id === 'v' ? 'video' : 'div')); return els.get(id) };
  const clock = { t: 0 };
  const sources = [];
  const gains = [];
  const posts = [];
  const timers = [];
  const ac = {
    get currentTime() { return clock.t }, state: 'running', destination: {}, resume() {},
    createGain() { const g = { gain: param(clock), connect() {} }; gains.push(g); return g },
    createBufferSource() {
      const s = { buffer: null, playbackRate: { value: 1 }, connect(g) { s.gain = g }, start(when, off, dur) { s.started = { when, off: off ?? 0, dur } }, stop() { s.stopped = true } };
      sources.push(s);
      return s;
    },
    decodeAudioData: () => Promise.resolve({ duration: 120 }),
  };
  const fetch = (url, opts = {}) => {
    if (opts.method === 'POST') posts.push({ url, body: JSON.parse(opts.body) });
    const j = url.startsWith('music-alternatives') ? alts : url.startsWith('alternatives') ? [] : { ok: true, changes: 1 };
    return Promise.resolve({ ok: true, json: () => Promise.resolve(j), arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) });
  };
  const win = { addEventListener() {}, AudioContext: function () { return ac } };
  const sandbox = {
    document: { getElementById: byId, createElement: el, createElementNS: (_, t) => el(t), createTextNode: (t) => ({ textContent: t }) },
    window: win, fetch, navigator: { sendBeacon() {} }, URLSearchParams, Blob: class {}, Promise, Math, JSON, Map, Set, Object, Array, Number, String, Infinity, isFinite,
    requestAnimationFrame() {}, setInterval() {}, setTimeout(f) { timers.push(f); return timers.length }, clearTimeout(n) { if (n) timers[n - 1] = null },
  };
  vm.runInNewContext(script, sandbox);
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)) };
  const flush = async () => { await settle(); timers.splice(0).forEach((f) => f && f()); await settle() };
  const click = async (id) => { const e = byId(id); assert.ok(!e.disabled, `${id} is enabled`); e.fire('click'); await settle() };
  const toggle = async (id) => { const e = byId(id); assert.ok(!e.disabled, `${id} is enabled`); e.checked = !e.checked; e.fire('click'); e.fire('change'); await settle() };
  const slide = async (id, v) => { const e = byId(id); assert.ok(!e.disabled, `${id} is enabled`); e.value = String(v); e.fire('input'); await settle() };
  // the Play and Use buttons of the first alternative in the list
  const altButton = (name) => byId('malts').children[0].children[1].children.find((b) => b.textContent === name);
  const audition = () => sources.filter((s) => s.started && !s.stopped).at(-1);
  return { byId, click, toggle, slide, flush, settle, altButton, audition, sources, posts, clock };
}

test('Play from here follows the Level slider while it plays', async () => {
  const p = openPage();
  await p.click('madd');
  p.altButton('Use').fire('click');
  await p.flush();
  await p.click('mhere');
  assert.equal(p.byId('mhere').textContent, 'Stop');
  const a = p.audition();
  assert.ok(a, 'the track plays');
  assert.ok(Math.abs(a.gain.gain.db() + 12) < 0.01, 'at the cue level, -12 dB');
  p.clock.t = 1;
  await p.slide('mgain', 0);
  assert.equal(p.byId('mgainv').textContent, '0 dB');
  const now = p.audition();
  assert.ok(Math.abs(now.gain.gain.db()) < 0.01, `the audition is heard at 0 dB now, not ${now.gain.gain.db().toFixed(1)} dB`);
  await p.flush();
  assert.equal(p.posts.at(-1).body.proposed[0].gain, 0, 'and the level is saved');
});

test('Play from here follows the In point: -1 s and +1 s play the track again from the new place', async () => {
  const p = openPage();
  await p.click('madd');
  p.altButton('Use').fire('click');
  await p.flush();
  await p.click('mhere');
  assert.equal(p.audition().started.off, 0);
  await p.click('min+1');
  assert.equal(p.byId('minv').textContent, '0:01.0');
  assert.equal(p.audition().started.off, 1, 'heard from 0:01.0');
  await p.slide('min', 30);
  assert.equal(p.audition().started.off, 30, 'heard from 0:30.0 after the slider');
});

test('trying a track with Play before Use: the Level slider still changes what is heard', async () => {
  const p = openPage();
  await p.click('madd');
  p.altButton('Play').fire('click');
  await p.settle();
  assert.ok(Math.abs(p.audition().gain.gain.db() + 12) < 0.01);
  p.clock.t = 1;
  await p.slide('mgain', -3);
  assert.ok(Math.abs(p.audition().gain.gain.db() + 3) < 0.01, 'heard at -3 dB');
});

test('a new music cue with no track yet says nothing is saved until a track is picked, and keeps the settings for then', async () => {
  const p = openPage();
  await p.click('madd');
  assert.match(p.byId('mname').textContent, /pick one below/);
  assert.match(p.byId('mname').textContent, /Use/, 'says how to add it');
  assert.ok(p.byId('min-1').disabled && p.byId('min+1').disabled, 'no In point to move without a track, like the In slider');
  await p.slide('mgain', -20);
  await p.toggle('munder');
  await p.flush();
  assert.equal(p.posts.length, 0, 'nothing saved yet');
  p.altButton('Use').fire('click');
  await p.flush();
  const c = p.posts.at(-1).body.proposed[0];
  assert.equal(c.gain, -20);
  assert.equal(c.underVoice, true);
});

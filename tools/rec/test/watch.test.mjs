import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  RATE_MIN_OBS_PER_SEC,
  RATE_WINDOW_MOVING,
  classify,
  classifyRate,
  countChanges,
  createChoppy,
  createLag,
  createSpeed,
  createWatch,
  ownerFloatingOnScreen,
  pictureRates,
} from '../lib/watch.mjs';

test('classify: OBS frame moving is live, nothing moving is idle, only the window moving is a stall', () => {
  assert.equal(classify(null, { win: 'a', obs: 'x' }), 'first');
  assert.equal(classify({ win: 'a', obs: 'x' }, { win: 'b', obs: 'y' }), 'live');
  assert.equal(classify({ win: 'a', obs: 'x' }, { win: 'a', obs: 'x' }), 'idle');
  assert.equal(classify({ win: 'a', obs: 'x' }, { win: 'b', obs: 'x' }), 'stalled');
  assert.equal(classify({ win: 'a', obs: 'x' }, { win: null, obs: 'x' }), 'stalled'); // window gone
});

test('one stalled sample is not enough, two in a row restart the source', () => {
  const w = createWatch(2);
  assert.equal(w.next({ win: 'a', obs: 'x' }).restart, false);
  assert.deepEqual(w.next({ win: 'b', obs: 'x' }), { state: 'stalled', restart: false });
  assert.deepEqual(w.next({ win: 'c', obs: 'x' }), { state: 'stalled', restart: true });
  assert.equal(w.next({ win: 'd', obs: 'x' }).state, 'first'); // starts over after a restart
});

test('a live sample in between resets the count', () => {
  const w = createWatch(2);
  w.next({ win: 'a', obs: 'x' });
  w.next({ win: 'b', obs: 'x' });
  w.next({ win: 'c', obs: 'y' });
  assert.equal(w.next({ win: 'd', obs: 'y' }).restart, false);
});

test('speed: a recording falling behind the clock alerts once per slow stretch', () => {
  const sp = createSpeed(0.95, 2);
  assert.deepEqual(sp.next(0, 0), { ratio: null, alert: false });
  assert.equal(sp.next(10_000, 10_000).alert, false); // full speed
  const a = sp.next(14_500, 20_000); // 0.45
  assert.equal(a.alert, false);
  assert.ok(Math.abs(a.ratio - 0.45) < 1e-9);
  assert.equal(sp.next(19_000, 30_000).alert, true); // second slow sample in a row
  assert.equal(sp.next(23_500, 40_000).alert, false); // still slow, already reported
  assert.equal(sp.next(33_500, 50_000).alert, false); // recovered
});

test('render lag: one start event per burst, an end event with the total', () => {
  const lag = createLag(30);
  assert.deepEqual(lag.next(100), { event: null });
  assert.deepEqual(lag.next(110), { event: null }); // 10 frames: noise
  assert.deepEqual(lag.next(400), { event: 'start', skipped: 290 });
  assert.deepEqual(lag.next(900), { event: null }); // still lagging
  assert.deepEqual(lag.next(905), { event: 'end', skipped: 790 });
  assert.deepEqual(lag.next(906), { event: null });
  assert.deepEqual(lag.next(0), { event: null }); // counter reset (OBS restart)
});

test('any floating pane of the owner\'s counts, unless its name has the ignored prefix', () => {
  const layout = (names, extra = {}) => ({ floating: names.length, floatingNames: names, hideFloating: false, ...extra });
  assert.equal(ownerFloatingOnScreen(layout(['tool-a']), { ignorePrefix: 'tool-' }), false);
  assert.equal(ownerFloatingOnScreen(layout(['tool-a', 'lazygit']), { ignorePrefix: 'tool-' }), true);
  assert.equal(ownerFloatingOnScreen(layout(['tool-a'])), true);
  assert.equal(ownerFloatingOnScreen(layout(['tool-a', '']), { ignorePrefix: 'tool-' }), true); // an unnamed pane is not ours
  assert.equal(ownerFloatingOnScreen(layout(['shell'], { hideFloating: true })), false);
  assert.equal(ownerFloatingOnScreen(layout([])), false);
});

test('countChanges counts differences between neighbours and skips gaps', () => {
  assert.equal(countChanges([]), 0);
  assert.equal(countChanges(['a', 'a', 'a']), 0);
  assert.equal(countChanges(['a', 'b', 'b', 'c', 'a']), 3);
  assert.equal(countChanges(['a', null, 'a', 'b']), 1);
});

test('classifyRate: choppy only when the window is moving and OBS gives few pictures', () => {
  assert.equal(classifyRate({ obs: 0.5, moving: 1 }), 'choppy');
  assert.equal(classifyRate({ obs: 4.9, moving: 0.8 }), 'choppy');
  assert.equal(classifyRate({ obs: RATE_MIN_OBS_PER_SEC, moving: 1 }), 'ok'); // 5 or more a second is fine
  assert.equal(classifyRate({ obs: 15, moving: 1 }), 'ok');
  assert.equal(classifyRate({ obs: 0, moving: 0 }), 'still'); // idle terminal, nothing to judge
  assert.equal(classifyRate({ obs: 0, moving: 0.5 }), 'still'); // blinking cursor
  assert.equal(classifyRate({ obs: 0, moving: RATE_WINDOW_MOVING }), 'choppy');
  assert.equal(classifyRate({ obs: 0, moving: null }), 'still'); // too few screenshots
});

test('pictureRates: per-second rates, and the share of window screenshots that changed', () => {
  const r = pictureRates(['a', 'b', 'c', 'd', 'e'], ['x', 'x', 'y', 'y', 'y'], 2);
  assert.deepEqual(r, { win: 2, obs: 0.5, moving: 1 });
  assert.equal(pictureRates(['a', 'a', 'b', null], [], 3).moving, 0.5); // nulls (window gone) are skipped
  assert.equal(pictureRates(['a', 'b'], [], 3).moving, null);
});

test('choppy: two choppy samples in a row restart the source, ok resets, still leaves the count', () => {
  const c = createChoppy(2);
  assert.deepEqual(c.next({ obs: 0.5, moving: 1 }), { state: 'choppy', restart: false });
  assert.deepEqual(c.next({ obs: 0.5, moving: 1 }), { state: 'choppy', restart: true });
  assert.equal(c.next({ obs: 0.5, moving: 1 }).restart, false); // counting starts over
  c.next({ obs: 20, moving: 1 }); // ok
  assert.equal(c.next({ obs: 0.5, moving: 1 }).restart, false);
  c.next({ obs: 0, moving: 0 }); // still window in between
  assert.equal(c.next({ obs: 0.5, moving: 1 }).restart, true);
});

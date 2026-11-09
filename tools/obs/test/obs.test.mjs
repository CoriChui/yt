import assert from 'node:assert/strict';
import { test } from 'node:test';

const MAIN = /^\[Viewer\] Main\b/;

import { ObsError, obsRequests, pickWindow, resolveScene } from '../lib/obs.mjs';

test('scene names match without case', () => {
  const scenes = [{ sceneName: 'Terminal' }, { sceneName: 'App' }];
  assert.equal(resolveScene(scenes, 'app'), 'App');
  assert.throws(() => resolveScene(scenes, 'browser'), ObsError);
});

test("picks the app's main window, not other apps or its tool windows", () => {
  const items = [
    { itemEnabled: true, itemName: '[Ghostty] sample | agent', itemValue: 5489 },
    { itemEnabled: true, itemName: '[Viewer] Memory window', itemValue: 7001 },
    { itemEnabled: true, itemName: '[Viewer] Main - file', itemValue: 5628 },
  ];
  assert.equal(pickWindow(items, MAIN), 5628);
  assert.equal(pickWindow(items.slice(0, 2), MAIN), null);
});

test('after a launch, only a window that was not there before counts, newest first', () => {
  const items = [
    { itemEnabled: true, itemName: '[Viewer] Main - file', itemValue: 5628 },
    { itemEnabled: true, itemName: '[Viewer] Main - file', itemValue: 6100 },
  ];
  assert.equal(pickWindow(items, MAIN), 6100);
  assert.equal(pickWindow(items, MAIN, [5628, 6100]), null);
  assert.equal(pickWindow(items.slice(0, 1), MAIN, []), 5628);
});

test('OBS not running is a clean ObsError, not a crash', async () => {
  await assert.rejects(obsRequests([['GetVersion']], { password: 'x', url: 'ws://127.0.0.1:9', timeoutMs: 2000 }), ObsError);
});

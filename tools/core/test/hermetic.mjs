// Loaded before every test file (node --test --import, set by tools/core/run-tests.mjs). It points HOME at a fresh temp
// folder, so no test can reach the real ~/Movies/yt, ~/Library/Caches/yt or anything else under the owner's home: a config
// default such as ~/Movies/yt/music then lands in the temp folder. Child processes a test starts inherit it.
// YT_TEST_HOME names the folder once, so the test runner and every test file in a run share one; the runner removes it.
// Tools that live under the real home and are only read (Playwright's browsers) keep their own path through their env.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The newest chrome-headless-shell HyperFrames or Puppeteer downloaded under `home`, or null. */
function headlessChrome(home) {
  for (const base of [path.join(home, '.cache', 'hyperframes', 'chrome', 'chrome-headless-shell'), path.join(home, '.cache', 'puppeteer', 'chrome-headless-shell')]) {
    let versions = [];
    try {
      versions = fs.readdirSync(base).sort().reverse();
    } catch {
      continue;
    }
    for (const v of versions) {
      for (const sub of fs.readdirSync(path.join(base, v)).filter((d) => d.startsWith('chrome-headless-shell'))) {
        const bin = path.join(base, v, sub, 'chrome-headless-shell');
        if (fs.existsSync(bin)) return bin;
      }
    }
  }
  return null;
}

if (!process.env.YT_TEST_HOME) {
  const realHome = os.homedir();
  // Playwright looks for its browsers under the home folder; point it at the real ones before HOME moves
  if (!process.env.PLAYWRIGHT_BROWSERS_PATH) process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(realHome, 'Library', 'Caches', 'ms-playwright');
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-test-home-')));
  process.env.YT_TEST_HOME = home;
  // read-only things the real home holds, handed over without opening the home itself:
  // the pinned FCPXML DTD (checksum-checked, config fcpxml.dtd) is copied to the same place under the test home
  const dtd = path.join('Library', 'Caches', 'yt', 'FCPXMLv1_9.dtd');
  if (fs.existsSync(path.join(realHome, dtd))) {
    fs.mkdirSync(path.join(home, path.dirname(dtd)), { recursive: true });
    fs.copyFileSync(path.join(realHome, dtd), path.join(home, dtd));
  }
  // HyperFrames' headless Chrome, which it downloads under ~/.cache on the first render
  const chrome = headlessChrome(realHome);
  if (chrome && !process.env.HYPERFRAMES_BROWSER_PATH) process.env.HYPERFRAMES_BROWSER_PATH = chrome;
  if (!process.env.PUPPETEER_CACHE_DIR) process.env.PUPPETEER_CACHE_DIR = path.join(realHome, '.cache', 'puppeteer');
  // python's user packages (numpy, scipy for the tracer and the shot checks) live under the real home: keep finding them
  if (!process.env.PYTHONUSERBASE) {
    const r = spawnSync('python3', ['-c', 'import site; print(site.getuserbase())'], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) process.env.PYTHONUSERBASE = r.stdout.trim();
  }
  // the process that made it removes it; every test file in the run has finished by then
  process.on('exit', () => fs.rmSync(home, { recursive: true, force: true }));
}
// a hand run of `yt outliers` starts a scout broker; tests must never start the real one (it would open the real Keychain and quota log)
if (!process.env.YT_SCOUT_BIN) process.env.YT_SCOUT_BIN = '/nonexistent/scout';
process.env.HOME = process.env.YT_TEST_HOME;
if (os.homedir() !== process.env.YT_TEST_HOME) throw new Error(`hermetic tests: HOME is ${os.homedir()}, not the test home`);

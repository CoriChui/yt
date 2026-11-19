// Minimal OBS websocket (v5) client. The password comes from the macOS Keychain entry named in config
// (obs.keychain: service and account), read only when OBS asks for one, then kept for the process.
//
// Avoid GetInputPropertiesListPropertyItems on a screen capture's "display_uuid": in OBS 33.0.1 it
// crashed OBS (null string in obs-websocket). Listing "window" is fine. Listing an sck_audio_capture's
// "application" crashed OBS 33.0.1 too (2026-11-07): set it by bundle id, never list it.

import crypto from 'node:crypto';

import { keychainSecret } from '../../core/lib/keychain.mjs';
import { sessionName } from '../../session/lib/session.mjs';
import { reach } from './reach.mjs';

export class ObsError extends Error {}

const DEFAULT_URL = 'ws://localhost:4455';
const keychainOf = (config) => config?.obs?.keychain ?? { service: 'obs-websocket', account: 'yt' };
const entry = ({ service, account }) => `service ${service}, account ${account}`;
// obs-websocket closes with 4009 when the authentication string is wrong
const AUTH_FAILED = 4009;
const ABNORMAL = 1006;

const sha = (s) => crypto.createHash('sha256').update(s).digest('base64');

// One Keychain read per entry per process: the capture-rate check connects every 20 ms.
const passwords = new Map();
/** The password for a Keychain entry, read on first use and kept in memory. A failed read is not kept. */
export function readPasswordOnce(keychain, read = keychainSecret) {
  const key = `${keychain.service}\n${keychain.account}`;
  if (!passwords.has(key)) passwords.set(key, read(keychain));
  return passwords.get(key);
}

/**
 * Sends requests in order on one connection. Resolves with each response's data; throws an ObsError on
 * the first failure. opts: config (obs.url, obs.timeoutMs, obs.keychain), and seams for tests:
 * password, readPassword(keychain), WebSocketImpl, explain(url) -> why the connection failed.
 */
export function obsRequests(requests, opts = {}) {
  const { config } = opts;
  const url = opts.url ?? config?.obs?.url ?? DEFAULT_URL;
  const timeoutMs = opts.timeoutMs ?? config?.obs?.timeoutMs ?? 5000;
  const keychain = keychainOf(config);
  const readPassword = opts.readPassword ?? ((k) => readPasswordOnce(k));
  const explain = opts.explain ?? (async (u) => (await reach(u)).message ?? 'OBS is not running or its websocket server is off');
  const WS = opts.WebSocketImpl ?? globalThis.WebSocket;
  return new Promise((resolve, reject) => {
    let ws;
    try {
      ws = new WS(url);
    } catch (e) {
      reject(new ObsError(`can't reach OBS: ${e.message}`));
      return;
    }
    const out = [];
    let n = 0;
    let settled = false;
    let identified = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        ws.close(); // throws when the connection never opened
      } catch {}
      err ? reject(err) : resolve(out);
    };
    const timer = setTimeout(() => finish(new ObsError(identified ? 'OBS did not answer in time' : 'OBS did not finish the websocket handshake in time')), timeoutMs);
    const next = () => {
      if (n >= requests.length) return finish();
      const [requestType, requestData = {}] = requests[n];
      ws.send(JSON.stringify({ op: 6, d: { requestType, requestId: String(n), requestData } }));
    };
    let explaining = false;
    const unreachable = () => {
      if (settled || explaining) return;
      explaining = true;
      explain(url).then((why) => finish(new ObsError(why)), () => finish(new ObsError('OBS is not running or its websocket server is off')));
    };
    ws.onerror = unreachable;
    ws.onclose = (ev) => {
      if (settled || explaining) return;
      // an abnormal close before the handshake is a failed connection (newer Node fires it after the error)
      if (ev?.code === ABNORMAL && !identified) unreachable();
      else if (ev?.code === AUTH_FAILED) finish(new ObsError(`OBS refused the websocket password (Keychain ${entry(keychain)})`));
      else finish(new ObsError(`OBS closed the connection${ev?.code ? ` (code ${ev.code})` : ''}`));
    };
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.op === 0) {
        const d = { rpcVersion: 1 };
        if (m.d.authentication) {
          let password = opts.password;
          if (password === undefined) {
            try {
              password = readPassword(keychain);
            } catch {
              return finish(new ObsError(`no OBS websocket password in the Keychain (${entry(keychain)})`));
            }
          }
          const { challenge, salt } = m.d.authentication;
          d.authentication = sha(sha(password + salt) + challenge);
        }
        ws.send(JSON.stringify({ op: 1, d }));
      } else if (m.op === 2) {
        identified = true;
        next();
      } else if (m.op === 7) {
        const st = m.d.requestStatus;
        if (!st.result) return finish(new ObsError(`${requests[n][0]} failed: ${st.comment ?? st.code}`));
        out.push(m.d.responseData ?? {});
        n++;
        next();
      }
    };
  });
}

/** A chapter in the file OBS is recording (OBS 30.2 or newer, Hybrid MP4 only). */
export async function createChapter(name, opts = {}) {
  await obsRequests([['CreateRecordChapter', { chapterName: name }]], opts);
}

/** "terminal" -> "Terminal": scene names match without case. */
export function resolveScene(scenes, wanted) {
  const hit = scenes.find((s) => s.sceneName.toLowerCase() === wanted.toLowerCase());
  if (!hit) throw new ObsError(`no scene "${wanted}" (have: ${scenes.map((s) => s.sceneName).join(', ')})`);
  return hit.sceneName;
}

/** Newest window (highest id) whose OBS list name matches `re`, skipping ids in `ignore`. */
export function pickWindow(items, re, ignore = []) {
  const ids = items.filter((i) => i.itemEnabled && re.test(i.itemName) && !ignore.includes(i.itemValue)).map((i) => i.itemValue);
  return ids.length ? Math.max(...ids) : null;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A scene's window pattern, with {session} filled in by the terminal session's name ("<slug>-rec" unless set). */
export function windowRegex(scene, config) {
  const session = sessionName(config);
  return new RegExp(String(scene.window ?? '').replaceAll('{session}', escapeRe(session)));
}

/**
 * Points a window capture at the newest window matching `re`, or at `windowId` when one is given (then `re` is not used). It goes through window 0 first, which
 * restarts a stalled capture. An input that is not a window capture in OBS is refused, not changed. The input is never removed: removing it lost a scene once (2026-11-04).
 * obs(requests) is the request function; returns the window id.
 */
export async function repointWindow(obs, scene, re, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)), ignore = [], windowId = null, verifyFrame = false } = {}) {
  if (scene.kind !== 'window') throw new ObsError(`"${scene.input}" is not a window capture, so it has no window to point at`);
  // the input OBS has must already be a window capture: its type is the owner's, never changed here
  const [{ inputKind, inputSettings }] = await obs([['GetInputSettings', { inputName: scene.input }]]);
  if (inputKind !== 'screen_capture' || inputSettings?.type !== 1) {
    const what = inputKind !== 'screen_capture' ? `a ${inputKind}` : 'a screen capture of another type';
    throw new ObsError(`"${scene.input}" is not a window capture in OBS (it is ${what}); set it to a window capture in OBS, or point the scene at another input`);
  }
  // OBS caches its window list and leaves out windows other than the front tab of an app: a window chosen by
  // process is listed only with show_hidden_windows on, and reading the list refreshes the cache
  if (windowId != null) await obs([['SetInputSettings', { inputName: scene.input, inputSettings: { type: 1, show_hidden_windows: true } }]]);
  const [{ propertyItems }] = await obs([['GetInputPropertiesListPropertyItems', { inputName: scene.input, propertyName: 'window' }]]);
  let id;
  if (windowId != null) {
    // a window chosen by its owner process: OBS must list that exact window, or it can't capture it
    id = propertyItems.some((i) => i.itemValue === windowId) ? windowId : null;
    if (id == null) throw new ObsError(`OBS does not list window ${windowId} for "${scene.input}" (it may be closed, minimised or on a space OBS can't see)`);
  } else {
    id = pickWindow(propertyItems, re, ignore);
    if (id == null) throw new ObsError(`no window matching ${re} for "${scene.input}"`);
  }
  await obs([['SetInputSettings', { inputName: scene.input, inputSettings: { type: 1, window: 0 } }]]);
  await sleep(500);
  await obs([['SetInputSettings', { inputName: scene.input, inputSettings: { type: 1, window: id, show_cursor: false, ...(windowId != null ? { show_hidden_windows: true } : {}) } }]]);
  if (verifyFrame) {
    await sleep(500);
    const why = await frameProblem(obs, scene.input);
    if (why) throw new ObsError(`OBS gets no picture from window ${id} for "${scene.input}": ${why}. A background tab gives OBS no frames even when it is listed (macOS still screenshots it, so a screencapture check proves nothing): bring the window to the front, or give it its own window instead of a tab`);
  }
  return id;
}

/** A PNG of a 320 px wide blank (white or black) frame is tiny; a terminal with text is several times bigger. */
const BLANK_BASE64_CHARS = 2000;

/**
 * Asks OBS itself for a frame of the input (never macOS: screencapture grabs windows OBS can't). null when
 * the frame has content, else why not: the request failed, or the picture is blank.
 */
export async function frameProblem(obs, inputName) {
  let img;
  try {
    [img] = await obs([['GetSourceScreenshot', { sourceName: inputName, imageFormat: 'png', imageWidth: 320 }]]);
  } catch (e) {
    if (!(e instanceof ObsError)) throw e;
    return `its screenshot request failed (${e.message})`;
  }
  const data = String(img?.imageData ?? '');
  if (!data) return 'its screenshot came back empty';
  if (data.length < BLANK_BASE64_CHARS) return 'its screenshot is a blank frame';
  return null;
}

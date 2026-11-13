// The owner's identity beyond the user name: full name, computer name, local host name, git name and email.
// The values are injected here; the real ones are read at run time and never stored.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { builtinMatchers, redactCast, scanCast, whoAmI } from '../lib/redact.mjs';

const castOf = (...lines) => ({ header: { version: 3, term: { cols: 80, rows: 24 }, timestamp: 1.7e9 }, events: [[0.1, 'o', `${lines.join('\r\n')}\r\n`]] });
const strip = (s) => s.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
const covered = (who, ...lines) => strip(redactCast(castOf(...lines), builtinMatchers(who)).cast.events[0][2]);
const WHO = {
  user: 'ada', host: 'adas-mbp.local', home: '/Users/ada',
  fullName: 'Ada Lovelace', computerName: 'Ada\'s MacBook Pro', localHostName: 'Adas-MacBook-Pro',
  gitName: 'Ada L', gitEmail: 'ada.lovelace@example.com',
};

test('the full name is covered whole and as first and last name', () => {
  const text = covered(WHO, 'Author: Ada Lovelace <x>', 'thanks, Lovelace', 'hi Ada!', 'ada lovelace');
  assert.doesNotMatch(text, /Ada|Lovelace/i, text);
  assert.match(text, /^Author: ███ ████████ <x>/);
  assert.equal(scanCast(castOf('Author: Ada Lovelace'), builtinMatchers(WHO))[0].kind, 'full name');
});

test('the git email, the computer name and the local host name are covered', () => {
  const text = covered(WHO, 'Author: Ada L <ada.lovelace@example.com>', 'AirDrop: Ada\u2019s MacBook Pro', 'ssh Adas-MacBook-Pro.local');
  assert.doesNotMatch(text, /lovelace@|example\.com|MacBook|Adas-/i, text);
});

test('short values and common words are skipped', () => {
  const who = { fullName: 'Test User', gitName: 'user', gitEmail: 'a@', computerName: 'Mac', localHostName: 'xy' };
  assert.deepEqual(builtinMatchers(who).filter((m) => !/token|key|JWT|secret/i.test(m.kind)).map((m) => m.kind), []);
  const text = covered(who, 'the user ran a test on the Mac');
  assert.equal(text, 'the user ran a test on the Mac\r\n');
});

test('whoAmI reads each value at run time, and a missing scutil or git config does not fail', () => {
  const calls = [];
  const answers = { id: 'Ada Lovelace\n', scutil: null, git: null };
  const run = (cmd, args) => {
    calls.push([cmd, ...args].join(' '));
    const a = answers[cmd];
    if (a === null) throw Object.assign(new Error(`spawn ${cmd} ENOENT`), { code: 'ENOENT' });
    return a;
  };
  const who = whoAmI({ root: '/videos/v', run });
  assert.equal(who.fullName, 'Ada Lovelace');
  assert.equal(who.computerName, '');
  assert.equal(who.gitEmail, '');
  assert.ok(calls.includes('id -F'));
  assert.ok(calls.includes('scutil --get ComputerName') && calls.includes('scutil --get LocalHostName'));
  assert.ok(calls.includes('git -C /videos/v config --get user.name') && calls.includes('git -C /videos/v config --get user.email'), calls.join('\n'));
  // no video folder: the global git config
  calls.length = 0;
  answers.git = 'Ada L\n';
  assert.equal(whoAmI({ root: null, run }).gitName, 'Ada L');
  assert.ok(calls.includes('git config --global --get user.name'), calls.join('\n'));
  // every call failing still gives a usable answer
  const none = whoAmI({ run: () => { throw new Error('nope'); } });
  assert.equal(none.fullName, '');
  assert.ok(Array.isArray(builtinMatchers(none)));
});

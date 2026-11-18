import { setSecurityRunner } from '../src/secrets.js';

// No test reads the real Keychain: every item is "missing" unless a test passes its own reader or runner.
setSecurityRunner(() => {
  throw new Error('no Keychain in tests');
});

// No test writes the real quota ledger in ~/Library/Caches/yt: every test gets a temp folder of its own.
import { beforeEach } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setLedgerRoot } from '../src/yt/ledger.js';
setLedgerRoot(mkdtempSync(join(tmpdir(), 'scout-quota-')));
beforeEach(() => setLedgerRoot(mkdtempSync(join(tmpdir(), 'scout-quota-'))));

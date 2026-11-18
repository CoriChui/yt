import { setSecurityRunner } from '../src/secrets.js';

// No test reads the real Keychain: every item is "missing" unless a test passes its own reader or runner.
setSecurityRunner(() => {
  throw new Error('no Keychain in tests');
});

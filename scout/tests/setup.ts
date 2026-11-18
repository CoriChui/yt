import { setClientReader } from '../src/config.js';

// No test reads the real Keychain: the client item is "missing" unless a test passes its own reader.
setClientReader(() => {
  throw new Error('no Keychain in tests');
});

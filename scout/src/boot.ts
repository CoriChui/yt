// Imported first by index.ts. ES modules run their imports in order, and config.ts reads the environment when it loads,
// so the channel (its channel.env and DATA_DIR) has to be applied here, before config.ts is evaluated.
import { applyChannel, resolveChannel } from './channel.js';

function pick() {
  try {
    return resolveChannel(process.argv.slice(2), process.env);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}

export const channel = pick();
applyChannel(channel);

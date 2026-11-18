import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir } from '../channel.js';
import { collectAll } from '../collect.js';
import { buildPack } from './pack.js';

/** Collects (unless told not to), builds the evidence pack, saves it to <DATA_DIR>/pack.md and returns it. */
export async function runScout(now: Date, collect = true): Promise<string> {
  if (collect) await collectAll(now);
  const pack = buildPack(now);
  const dir = dataDir();
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'pack.md'), pack);
  return pack;
}

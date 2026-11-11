// The QA thresholds and the frame size, read once from config/defaults.json. A check takes the
// settings it should use as an argument (the video's merged config, from loadConfig) and falls back
// to these, so the numbers live in one place and a test can call a check with no config.
import fs from 'node:fs';

const defaults = JSON.parse(fs.readFileSync(new URL('../../../config/defaults.json', import.meta.url), 'utf8'));

export const DEFAULT_QA = defaults.qa;
export const DEFAULT_MOTION = defaults.motion;
export const DEFAULT_FRAME = { width: defaults.timeline.width, height: defaults.timeline.height };

// The labelled still-picture set: short clips made with ffmpeg, each labelled still or moving. They cover
// what the whole-frame rule got wrong in episode 1: a small sprite moving on a dark, sparse frame (real
// play changed only 1.5 to 3.6% of the frame per 3 s), and a text card on a slow push-in. The still ones
// hold a card, a card with only a blinking cursor, and a dim frame.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ff = (args) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`);
};
const enc = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'];
const level = 'drawbox=x=100:y=500:w=900:h=40:c=0x405060:t=fill,drawbox=x=300:y=380:w=120:h=30:c=0x405060:t=fill';

/** Makes the clips in dir; returns [{ name, label, file }]. */
export function makeStillSet(dir, sec = 5) {
  writeFileSync(join(dir, 'card.txt'), 'Three checks then ship');
  writeFileSync(join(dir, 'line1.txt'), 'line of terminal output 1234');
  writeFileSync(join(dir, 'line2.txt'), 'another line here');
  const card = join(dir, 'card.png');
  ff(['-f', 'lavfi', '-i', 'color=c=0x1e1e2e:s=1280x720:r=30:d=1', '-vf', `drawtext=textfile=${join(dir, 'card.txt')}:fontsize=64:fontcolor=0xcdd6f4:x=(w-tw)/2:y=(h-th)/2`, '-frames:v', '1', card]);
  const sprite = (name, speed) => {
    ff(['-f', 'lavfi', '-i', `color=c=0x101018:s=1280x720:r=30:d=${sec}`, '-f', 'lavfi', '-i', `color=c=0xd0a040:s=48x48:r=30:d=${sec}`,
      '-filter_complex', `[0:v]${level}[bg];[bg][1:v]overlay=x='200+t*${speed}':y=452[v]`, '-map', '[v]', ...enc, join(dir, name)]);
  };
  const set = [
    ['moving-sprite.mp4', 'moving', () => sprite('moving-sprite.mp4', 40)],
    ['moving-sprite-slow.mp4', 'moving', () => sprite('moving-sprite-slow.mp4', 16)],
    ['moving-pushin.mp4', 'moving', () => ff(['-loop', '1', '-i', card, '-vf', "zoompan=z='1+0.015*on/30':d=1:s=1280x720:fps=30:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'", '-t', String(sec), ...enc, join(dir, 'moving-pushin.mp4')])],
    ['moving-terminal.mp4', 'moving', () => ff(['-f', 'lavfi', '-i', `color=c=0x1e1e2e:s=1280x720:r=30:d=${sec}`, '-vf',
      `drawtext=textfile=${join(dir, 'line1.txt')}:fontsize=28:fontcolor=0xcdd6f4:x=40:y='h-mod(t*90\\,h)',drawtext=textfile=${join(dir, 'line2.txt')}:fontsize=28:fontcolor=0xcdd6f4:x=40:y='h-mod(t*90+200\\,h)'`, ...enc, join(dir, 'moving-terminal.mp4')])],
    ['still-card.mp4', 'still', () => ff(['-loop', '1', '-i', card, '-t', String(sec), '-r', '30', ...enc, join(dir, 'still-card.mp4')])],
    ['still-cursor.mp4', 'still', () => ff(['-loop', '1', '-i', card, '-t', String(sec), '-r', '30', '-vf', "drawbox=x=1000:y=345:w=14:h=30:c=0xcdd6f4:t=fill:enable='lt(mod(t\\,1)\\,0.5)'", ...enc, join(dir, 'still-cursor.mp4')])],
    ['still-dim.mp4', 'still', () => ff(['-f', 'lavfi', '-i', `color=c=0x080808:s=1280x720:r=30:d=${sec}`, '-vf', 'drawbox=x=400:y=300:w=200:h=60:c=0x141414:t=fill', ...enc, join(dir, 'still-dim.mp4')])],
  ];
  return set.map(([name, label, make]) => {
    make();
    return { name, label, file: join(dir, name) };
  });
}

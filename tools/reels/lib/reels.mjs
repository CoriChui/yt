// What the owner needs to post a Short as an Instagram Reel by hand from the phone: the caption (from the Short's
// packaging.json) and the upload checklist. Pure text. Nothing here talks to Instagram or any network.
import path from 'node:path';

import { syntheticBeats } from '../../packaging/lib/check.mjs';

/** The Reel caption: the intro lines, the credits, then the hashtags. The link is left out: Instagram does not make caption links clickable. */
export function reelsCaption(doc) {
  const parts = [doc.intro.join('\n')];
  if ((doc.credits ?? []).length) parts.push(doc.credits.join('\n'));
  parts.push(doc.hashtags.join(' '));
  return `${parts.join('\n\n')}\n`;
}

/** The music tracks of a cut, by file name without the extension. */
function tracks(cut) {
  const names = (cut.music ?? []).map((m) => path.basename(String(cut.media?.[m.src] ?? m.src)).replace(/\.[a-z0-9]+$/i, ''));
  return [...new Set(names)];
}

/**
 * The checklist as markdown. files: { video, cover, caption } (absolute paths). The AI label step comes when the cut marks a
 * beat synthetic or the packaging answer is "yes"; the safelist step when the cut has music.
 */
export function reelsChecklist({ doc, cut, config, files }) {
  const marked = syntheticBeats(cut, config);
  const label = Boolean(marked) || doc.synthetic?.answer === 'yes';
  const music = tracks(cut);
  const account = doc.reels?.handle ? `the Instagram account ${doc.reels.handle}` : 'the Instagram account you post from';
  const steps = [
    `Send these three files to the phone (AirDrop or cable): ${files.video}, ${files.cover}, ${files.caption}.`,
    'Instagram, New reel, pick the video.',
    'Cover: Edit cover, Add from camera roll, pick cover.png. The profile grid shows the middle 3:4 of it (1080x1440), so check the cover still reads when cropped that way.',
    'Caption: paste the text of caption.txt. It has the intro, any credits and the hashtags. The link is left out because Instagram does not make caption links clickable.',
    label
      ? `AI label: turn on the AI label switch before sharing.${marked ? ` The cut marks realistic AI media: ${marked}.` : ''}${doc.synthetic?.answer === 'yes' ? ` Packaging answer: yes (${doc.synthetic.why}).` : ''}`
      : 'AI label: no AI label needed. No beat marks synthetic media and the packaging answer is no.',
    music.length
      ? `Music: safelist ${account} in Epidemic Sound before you post, or the sound can be muted or claimed. Tracks in this cut: ${music.join(', ')}.`
      : 'Music: no music in this cut, nothing to safelist.',
    'Share. Agents never post; this step is yours.',
  ];
  return `# Post "${doc.title}" as a Reel\n\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n`;
}

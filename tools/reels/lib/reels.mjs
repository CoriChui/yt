// What the owner needs to post a Short as an Instagram Reel and on TikTok by hand from the phone: the captions (from the
// Short's packaging.json) and the upload checklists. Pure text. Nothing here talks to Instagram, TikTok or any network.
import path from 'node:path';

import { syntheticBeats } from '../../packaging/lib/check.mjs';

/** The Reel caption: the intro lines, the credits, then the hashtags. The link is left out: Instagram does not make caption links clickable. */
export function reelsCaption(doc) {
  const parts = [doc.intro.join('\n')];
  if ((doc.credits ?? []).length) parts.push(doc.credits.join('\n'));
  parts.push(doc.hashtags.join(' '));
  return `${parts.join('\n\n')}\n`;
}

const YOUTUBE_TAG = /^#(?:youtube)?shorts$/i;

/** The TikTok caption: the Reel caption without the hashtags that name YouTube's own format (#Shorts). */
export function tiktokCaption(doc) {
  const parts = [doc.intro.join('\n')];
  if ((doc.credits ?? []).length) parts.push(doc.credits.join('\n'));
  const tags = doc.hashtags.filter((h) => !YOUTUBE_TAG.test(h));
  if (tags.length) parts.push(tags.join(' '));
  return `${parts.join('\n\n')}\n`;
}

/** The music tracks of a cut, by file name without the extension. */
function tracks(cut) {
  const names = (cut.music ?? []).map((m) => path.basename(String(cut.media?.[m.src] ?? m.src)).replace(/\.[a-z0-9]+$/i, ''));
  return [...new Set(names)];
}

const SEND = (files) => `Send these three files to the phone (Quick Share or cable, not a chat app, which can shrink the video): ${files.video}, ${files.cover}, ${files.caption}.`;

/** The AI label step: `on` is how to turn it on when the cut marks a beat synthetic or the packaging answer is "yes". */
function labelStep({ doc, cut, config, on }) {
  const marked = syntheticBeats(cut, config);
  if (!marked && doc.synthetic?.answer !== 'yes') return 'AI label: no AI label needed. No beat marks synthetic media and the packaging answer is no.';
  return `AI label: ${on}${marked ? ` The cut marks realistic AI media: ${marked}.` : ''}${doc.synthetic?.answer === 'yes' ? ` Packaging answer: yes (${doc.synthetic.why}).` : ''}`;
}

/** The safelist step when the cut has music. */
function musicStep(cut, account) {
  const music = tracks(cut);
  return music.length
    ? `Music: safelist ${account} in Epidemic Sound before you post, or the sound can be muted or claimed. Tracks in this cut: ${music.join(', ')}.`
    : 'Music: no music in this cut, nothing to safelist.';
}

const numbered = (title, steps) => `# ${title}\n\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n`;

/** The Reel checklist as markdown. files: { video, cover, caption } (absolute paths). */
export function reelsChecklist({ doc, cut, config, files }) {
  const account = doc.reels?.handle ? `the Instagram account ${doc.reels.handle}` : 'the Instagram account you post from';
  return numbered(`Post "${doc.title}" as a Reel`, [
    SEND(files),
    'Instagram, New reel, pick the video.',
    'Cover: Edit cover, Add from camera roll, pick cover.png. The profile grid shows the middle 3:4 of it (1080x1440), so check the cover still reads when cropped that way.',
    'Caption: paste the text of caption.txt. It has the intro, any credits and the hashtags. The link is left out because Instagram does not make caption links clickable.',
    labelStep({ doc, cut, config, on: 'turn on the AI label switch before sharing.' }),
    musicStep(cut, account),
    'Share. Agents never post; this step is yours.',
  ]);
}

/**
 * The TikTok checklist as markdown. files: { video, cover, caption } (absolute paths); at: the second of the cover frame.
 * The button names are from TikTok's help pages (read 2026-12-01), which only describe picking a frame as the cover.
 */
export function tiktokChecklist({ doc, cut, config, files, at }) {
  const account = doc.tiktok?.handle ? `the TikTok account ${doc.tiktok.handle}` : 'the TikTok account you post from';
  return numbered(`Post "${doc.title}" on TikTok`, [
    SEND(files),
    `TikTok: check that you are on ${account}, tap +, pick the video. Add no sound, effect or sticker.`,
    `Cover: on the post screen tap Select cover on the thumbnail, drag to the frame at ${at} s, tap Save. If your app can take a picture there, use cover.png.`,
    'Caption: paste the text of tiktok-caption.txt. It has the intro, any credits and the hashtags. The link and the #Shorts tag are left out.',
    'Location: add no location and tag nobody.',
    labelStep({ doc, cut, config, on: 'tap More options (...) and turn on AI-generated content before posting.' }),
    musicStep(cut, account),
    'Post. Agents never post; this step is yours.',
  ]);
}

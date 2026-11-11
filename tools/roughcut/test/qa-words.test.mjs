// QA rules about words: a banned word in designed text or the voice, an illustration that does not say so.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bannedIn, bannedInShot, checkDesignWords, checkIllustrations, checkQuoteSources, checkVoiceWords } from '../lib/qa-words.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { gate, project, skip, only } from './qa-rules-helpers.mjs';

const beats = [
  { n: 1, label: 'Open', voice: 'We ship the widget today.', evidence: 'render' },
  { n: 2, label: 'Chart', voice: 'Here is the plan.', evidence: 'illustration' },
];

test('bannedIn finds a whole word, its plural and a two-word phrase, and nothing without a list', () => {
  assert.equal(bannedIn('Three widgets here', ['widget']), 'widgets');
  assert.equal(bannedIn('a gadgetry of parts', ['gadget']), null);
  assert.equal(bannedIn('such a game  changer', ['game changer']), 'game  changer');
  assert.equal(bannedIn('anything', []), null);
  assert.equal(bannedIn('anything', undefined), null);
});

test('designed text is walked, quoted paths in verbatim are exempt, and ids and files are skipped', () => {
  const shot = { name: 's1', props: { title: 'The widget', lines: [{ text: 'a quoted widget' }, { text: 'plain' }], file: 'widget.png', verbatim: ['lines[0].text'] } };
  assert.deepEqual(bannedInShot(shot, ['widget']).map((h) => h.path), ['title']);
  const flags = checkDesignWords([{ beat: 1, shot }], ['widget']);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].rule, 'banned-design-word');
  assert.equal(flags[0].severity, 'warn');
  assert.equal(flags[0].beat, 1);
  assert.deepEqual(checkDesignWords([{ beat: 1, shot }], []), []);
});

test('a banned word in the voice is flagged on its beat', () => {
  const flags = checkVoiceWords(beats, ['widget']);
  assert.deepEqual(flags.map((f) => [f.beat, f.rule, f.severity]), [[1, 'banned-voice-word', 'warn']]);
  assert.match(flags[0].evidence, /widget/);
});

test('an illustration says so in a line on screen or in the voice; a marked shot or a beat evidence counts', () => {
  const words = ['illustration', 'made up'];
  const marked = { beat: 2, shot: { name: 's2', props: { illustration: true, title: 'The plan', sub: 'five boxes' } } };
  assert.deepEqual(checkIllustrations([beats[1]], [marked], words).map((f) => f.rule), ['illustration-label']);
  const said = { beat: 2, shot: { name: 's2', props: { illustration: true, title: 'The plan', eyebrow: 'An illustration' } } };
  assert.deepEqual(checkIllustrations([beats[1]], [said], words), []);
  assert.deepEqual(checkIllustrations([{ ...beats[1], voice: 'This is made up, to show the idea.' }], [marked], words), []);
  // the word in the key "illustration" itself does not count; a shot not marked and a beat of another evidence are left alone
  assert.deepEqual(checkIllustrations([beats[0]], [{ beat: 1, shot: { name: 's', props: { title: 'x' } } }], words), []);
  // a beat marked in the cut list with no shot at all: the voice has to say it
  assert.equal(checkIllustrations([beats[1]], [], words).length, 1);
  assert.equal(checkIllustrations([beats[1]], [], words)[0].severity, 'warn');
});

test('a Quote needs who and a source: an error naming what is missing; other scenes are left alone', () => {
  const q = (props, composition = 'Quote') => ({ beat: 4, shot: { name: 'q1', composition, props } });
  assert.deepEqual(checkQuoteSources([q({ text: 'Words', who: 'Agent', source: 'log, line 9' })]), []);
  const noSource = checkQuoteSources([q({ text: 'Words', who: 'Agent' })]);
  assert.deepEqual(noSource.map((f) => [f.beat, f.rule, f.severity]), [[4, 'quote-source', 'error']]);
  assert.match(noSource[0].evidence, /props\.source/);
  assert.doesNotMatch(noSource[0].evidence, /props\.who/);
  assert.match(checkQuoteSources([q({ text: 'Words', source: '   ' })])[0].evidence, /props\.who and props\.source/);
  assert.deepEqual(checkQuoteSources([q({ text: 'Words' }, 'Card')]), []);
  // the motion list's defaults count, so a shared source need not be repeated
  assert.deepEqual(checkQuoteSources([q({ text: 'Words', who: 'Agent' })], { Quote: { source: 'session log' } }), []);
});

test('the words of a Quote scene are quoted as written: a banned word in them is not flagged, and the source is not drawn text', () => {
  const shot = { name: 'q', composition: 'Quote', props: { text: 'a widget here', highlight: ['widget'], who: 'Agent', source: 'widget log' } };
  assert.deepEqual(bannedInShot(shot, ['widget']), []);
  assert.equal(bannedInShot({ ...shot, composition: 'Card' }, ['widget']).length, 2, 'only the quote scene is exempt');
  const flags = checkDesignWords([{ beat: 1, shot: { ...shot, props: { ...shot.props, who: 'The widget' } } }], ['widget']);
  assert.equal(flags.length, 1, 'who is designed text, so it still counts');
});

test('the new rule names are known to the waiver check', () => {
  for (const r of ['banned-design-word', 'banned-voice-word', 'illustration-label', 'quote-source']) assert.ok(RULES.includes(r), r);
});

test('the gate reads story.bannedWords from config: a warning that does not close the gate, and a waiver lets it through', { skip, timeout: 180000 }, async () => {
  const beatsList = [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3, voice: 'The widget works.' },
    { scene: 'S2', label: 'Two', src: 'A', in: 3, dur: 3, voice: 'Nothing special.' },
  ];
  const p = project({ video: { story: { bannedWords: ['widget'] } }, beats: beatsList });
  const r = await gate(p);
  const hit = only(r, 'banned-voice-word');
  assert.equal(hit.length, 1);
  assert.equal(hit[0].beat, 1);
  assert.equal(hit[0].severity, 'warn');
  assert.equal(r.ok, true);
  // no list, no flag
  const none = await gate(project({ beats: beatsList }));
  assert.deepEqual(only(none, 'banned-voice-word'), []);
  // a waiver by family
  p.raw.beats[0].qa = { allow: ['banned'], why: 'the word is the product name here' };
  p.write(p.raw);
  const waived = await gate(p);
  assert.deepEqual(only(waived, 'banned-voice-word'), []);
  assert.ok(waived.waived.some((f) => f.rule === 'banned-voice-word'));
});

test('a --changed run picks up a banned word added to the list since the last run', { skip, timeout: 180000 }, async () => {
  const beatsList = [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3, voice: 'The widget works.' },
    { scene: 'S2', label: 'Two', src: 'A', in: 3, dur: 3, voice: 'Nothing special.' },
  ];
  const p = project({ beats: beatsList });
  const first = await gate(p, { gate: false });
  assert.deepEqual(only(first, 'banned-voice-word'), []);
  const v = JSON.parse((await import('node:fs')).readFileSync(`${p.root}/video.json`, 'utf8'));
  (await import('node:fs')).writeFileSync(`${p.root}/video.json`, JSON.stringify({ ...v, story: { bannedWords: ['widget'] } }));
  const second = await gate(p, { gate: false, changed: true });
  assert.equal(only(second, 'banned-voice-word').length, 1);
});

test('a marked illustration with no word for it is flagged by the gate; the motion shot carries the mark', { skip, timeout: 180000 }, async () => {
  const beatsList = [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3, voice: 'First.' },
    { scene: 'S2', label: 'Chart', src: 'G', in: 0, dur: 3, type: 'graphic', evidence: 'illustration', voice: 'Here is how it fits.' },
  ];
  const motion = { shots: [{ name: 'chart', beat: 'Chart', composition: 'Card', props: { title: 'How it fits', lines: [{ text: 'five boxes' }] } }] };
  const p = project({ beats: beatsList, motion });
  const r = await gate(p);
  assert.deepEqual(only(r, 'illustration-label').map((f) => f.beat), [2]);
  motion.shots[0].props.eyebrow = 'Illustration';
  (await import('node:fs')).writeFileSync(`${p.root}/motion.json`, JSON.stringify(motion));
  assert.deepEqual(only(await gate(p), 'illustration-label'), []);
});

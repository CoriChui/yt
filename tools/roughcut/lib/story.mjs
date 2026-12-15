// Story checker for cut lists: pure functions, no file access.
// analyzeStory(cut, { thresholds, connectives, starts, numberAllow, shownText }) -> { stats, findings }, formatReport(result) -> text.
// thresholds and connectives come from config (config/defaults.json "story"); starts from
// lib/timeline.mjs, so beat times match the FCPXML frame for frame. numberAllow (config story.numberAllow) lists
// phrases whose numbers need no picture; shownText is { beat number: text } the motion shots draw or OCR reads;
// readText is { beat number: text } the viewer has to read (core/lib/reading.mjs beatReadText), for reading-time.
// tooFast is [{ n, words, sec, wpm }]: the readings yt audio script flags over audio.maxWpm (story-inputs.mjs passes
// them, with maxWpm), so the story check and the cue sheet never disagree on pace.
//
// Reads these optional fields (docs/how-to/make-a-rough-cut.md):
//   top level  story: { artifact, use, claim, thresholds? }
//   per beat   shows (artifact|process|explain|card|person), peak (reveal|fail|twist|difference|joke|quote),
//              goal: true, held: "label", numbersShown: [numbers], over: "artifact" (a card shown over the artifact),
//              built: true (the artifact beat shows the thing this video built, not something it is measured against)
// Without starts, timeline seconds are (dur ?? placeholder) / (speed ?? 1).
// All thresholds are provisional: first guesses, tuned from real cuts. config.story.thresholds sets
// them, and a cut's own story.thresholds overrides them.

export const SHOWS = ['artifact', 'process', 'explain', 'card', 'person'];
export const PEAKS = ['reveal', 'fail', 'twist', 'difference', 'joke', 'quote'];
// Every rule id analyzeStory can raise. A test keeps this list and the add() calls in step, so a bracket in the rules can name one.
export const STORY_RULES = [
  'long-silence', 'voice-overlap',
  'story-missing', 'bad-field', 'untagged', 'artifact-share', 'artifact-first', 'built-first', 'artifact-last', 'end-card',
  'ends-on-artifact', 'length', 'goal-early', 'peaks', 'status-line', 'connectives', 'number-without-picture',
  'plain-footage-narration', 'explain-designed', 'reading-time', 'hook-phrase', 'promise-first', 'ending-phrase', 'long-sentence', 'reading-level', 'voice-stock', 'speech-opening', 'speech-banned', 'shot-length',
  'replay-unsaid', 'replay-order', 'replay-card', 'opening-silence', 'opening-static',
  'fragments', 'gapped-clause', 'gag-list', 'bare-possessive', 'squeeze', 'shot-fit',
];

import { fmtTimeline } from './timeline.mjs';
import { resolvePace } from '../../core/lib/pace.mjs';
import { countWords, readingSec } from '../../core/lib/reading.mjs';
import { lineProblems } from '../../packaging/lib/check.mjs';
import { bannedIn, openingProblems } from '../../core/lib/speech.mjs';
import { earProblems, trackSentences } from '../../core/lib/by-ear.mjs';

// fx keys that point at something on screen (a push-in, spotlight, chip or annotation)
const POINTING_FX = ['zoom', 'isolate', 'target', 'lit', 'chips', 'spotlight', 'annotate', 'annotations'];

// ---- spoken words (numerals read as people say them: "1986" is nineteen eighty-six, "40%" forty percent,
// "3.5" three point five). The script check, the voice timing, caption pacing and these checks all read
// numbers through spokenTokens, so none of them can drift apart. A compound like "eighty-six" is one word. ----
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS_WORDS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALE_WORDS = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion', 'quintillion'];
const under100 = (n) => (n < 20 ? ONES[n] : TENS_WORDS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ''));
const under1000 = (n) => (n >= 100 ? [ONES[Math.floor(n / 100)], 'hundred', ...(n % 100 ? [under100(n % 100)] : [])] : n ? [under100(n)] : []);

/** One numeral ("1986", "82,922", "3.5") as the words it takes to say it. */
export function numberWords(tok) {
  const [int, frac] = tok.replace(/,/g, '').split('.');
  const n = Number(int);
  let w;
  if (!tok.includes(',') && /^\d{4}$/.test(int) && n >= 1100 && n <= 2099 && n % 100 && !(n >= 2000 && n < 2010)) {
    // a year: nineteen eighty-six, nineteen oh five
    w = [under100(Math.floor(n / 100)), ...(n % 100 < 10 ? ['oh', ONES[n % 100]] : [under100(n % 100)])];
  } else if (n === 0) {
    w = ['zero'];
  } else {
    w = [];
    let g = n;
    for (let scale = 0; g > 0; scale++, g = Math.floor(g / 1000)) {
      const part = g % 1000;
      if (part) w = [...under1000(part), ...(scale ? [SCALE_WORDS[scale] ?? 'zillion'] : []), ...w];
    }
  }
  return [...w, ...(frac ? ['point', ...[...frac].map((d) => ONES[Number(d)])] : [])];
}
// Known limits, read the plain way for now: a clock time ("10:05" is ten five, not ten oh five), money ("$5"
// is five, with no dollars) and a minus sign ("-3" is three).
const NUM = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;
const letterRuns = (s) => s.split(/[^A-Za-z]+/).filter(Boolean);
const ORDINAL = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
/** The last word of a number as an ordinal: one -> first, twenty-one -> twenty-first, twenty -> twentieth. */
const ordinal = (word) => {
  const parts = word.split('-');
  const last = parts.pop();
  const o = ORDINAL[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`);
  return [...parts, o].join('-');
};
const tokenSpoken = (tok) => {
  if (!/\d/.test(tok)) return [tok];
  const out = [];
  let last = 0;
  let percent = tok.includes('%');
  for (const m of tok.matchAll(NUM)) {
    out.push(...letterRuns(tok.slice(last, m.index)), ...numberWords(m[0]));
    last = m.index + m[0].length;
    // 1st, 2nd, 3rd, 4th: the suffix makes the number an ordinal
    const suffix = /^(st|nd|rd|th)(?![A-Za-z])/i.exec(tok.slice(last));
    if (suffix && !m[0].includes('.')) {
      out.push(ordinal(out.pop()));
      last += suffix[0].length;
    }
    if (percent && tok[last] === '%') {
      out.push('percent');
      percent = false;
    }
  }
  out.push(...letterRuns(tok.slice(last)));
  if (percent) out.push('percent');
  return out;
};
/** A line as the words it takes to say it: words stay as written, numerals become words. */
export const spokenTokens = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean).flatMap(tokenSpoken);
export const spokenWords = (s) => spokenTokens(s).length;

// ---- numbers in text ----
const UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const SCALES = { thousand: 1e3, million: 1e6, billion: 1e9 };

// A numeral glued to a letter ("3D", "4K", "mp4", "H264", "3.5s") is a name or a code, not a count the voice
// says. A trailing "x" alone ("10x") is a multiplier and stays a number.
const fusedToLetters = (s, start, end) => /[A-Za-z]/.test(s[start - 1] ?? '') || (/[A-Za-z]/.test(s[end] ?? '') && !/^x(?![A-Za-z0-9])/.test(s.slice(end)));

// Whether a number word of value v carries on the spoken number in run: "twenty one", "one hundred five",
// "two thousand twenty", and a year's second half. A year is only the usual shape: a teens or tens word
// and then a tens word ("nineteen eighty", "twenty twenty"); "eleven twelve" and "ten twenty" stay two
// numbers. Two units side by side are two numbers too ("two one" is not three).
const isTens = (n) => n >= 20 && n <= 90 && n % 10 === 0;
const carriesOn = (run, v) => {
  const low = run.cur % 100;
  if (run.cur === 0) return true;
  if (low === 0) return true;
  if (v < 10) return low >= 20 && low % 10 === 0;
  return run.total === 0 && run.words === 1 && isTens(v) && ((run.cur >= 11 && run.cur <= 19) || isTens(run.cur));
};

/**
 * Numbers in a text, as values: numerals ("82,922", "3.5") and spoken ("thirty-three", "twelve").
 * A lone "one" is skipped (it is nearly always a pronoun: "one judge", "one wrong"), as are ordinals.
 * Number words join only across spaces, hyphens and "and": "Round two: one story" is 2 (and a lone one),
 * never 3. A numeral fused to letters ("3D", "mp4") is skipped unless codes is set; text on screen sets
 * it, so "12s" in a picture still shows the 12 the voice says.
 */
export function numbersIn(text, { codes = false } = {}) {
  const out = [];
  const s = String(text ?? '');
  for (const m of s.matchAll(NUM)) {
    if (!codes && fusedToLetters(s, m.index, m.index + m[0].length)) continue;
    out.push(Number(m[0].replace(/,/g, '')));
  }
  // odd entries are words, even entries what stands between them; a numeral in between ends a run too
  const parts = s.replace(NUM, ',').toLowerCase().split(/([a-z]+)/);
  let run = null;
  const flush = () => {
    if (run && run.n > 0 && !(run.words === 1 && run.total + run.cur === 1)) out.push(run.total + run.cur);
    run = null;
  };
  for (let i = 0; i < parts.length; i++) {
    const t = parts[i];
    if (i % 2 === 0) {
      if (/[^\s-]/.test(t)) flush();
      continue;
    }
    if (t in UNITS || t in TENS) {
      const v = UNITS[t] ?? TENS[t];
      if (run && !carriesOn(run, v)) flush();
      run ??= { total: 0, cur: 0, words: 0, n: 0 };
      // a year's second half: nineteen eighty is 1980
      run.cur = run.cur % 100 && v >= 10 ? run.cur * 100 + v : run.cur + v;
      run.words++;
      run.n++;
    } else if (t === 'hundred' && run) {
      run.cur = (run.cur || 1) * 100;
      run.words++;
    } else if (t in SCALES && run) {
      run.total += (run.cur || 1) * SCALES[t];
      run.cur = 0;
      run.words++;
    } else if (t === 'and' && run && run.cur >= 100) {
      // "one hundred and five"
    } else flush();
  }
  flush();
  return out;
}

const NUMW = 'zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion';
// {number} in an allow pattern stands for a numeral ("60", "1,200") or spoken number ("sixty", "two hundred", "twenty-four")
const NUMBER_PATTERN = `(?:\\d[\\d,.]*|(?:${NUMW})(?:[\\s-]+(?:and[\\s-]+)?(?:${NUMW}))*)`;

/** The regular expressions of config story.numberAllow (case-insensitive; {number} is expanded). A bad pattern throws. */
export function numberAllowRes(patterns) {
  return (patterns ?? []).map((p) => {
    try {
      return new RegExp(`\\b${String(p).replaceAll('{number}', NUMBER_PATTERN)}`, 'gi');
    } catch (e) {
      throw new Error(`story.numberAllow: bad pattern "${p}": ${e.message}`);
    }
  });
}

/** The voice with the phrases of the allow list (numberAllowRes) taken out: what is left must be shown. */
export function withoutAllowed(voice, allowRes) {
  let out = String(voice ?? '');
  for (const re of allowRes) out = out.replace(re, ' ');
  return out;
}

const strings = (v) => (v == null ? [] : Array.isArray(v) ? v.flatMap(strings) : typeof v === 'object' ? Object.values(v).flatMap(strings) : [String(v)]);

// ---- timeline ----
export const beatLen = (b) => (b.dur ?? b.placeholder ?? 0) / (b.speed ?? 1);
export const isFootage = (b) => b.type === 'footage' || (!b.type && b.kind !== 'placeholder' && b.src && b.placeholder === undefined);
const isMotion = (b) => b.type === 'graphic';
export const hasPointing = (b) => !!b.held || (b.fx && typeof b.fx === 'object' && POINTING_FX.some((k) => b.fx[k] !== undefined && b.fx[k] !== false && !(Array.isArray(b.fx[k]) && !b.fx[k].length)));

const mmss = fmtTimeline;

/** The options analyzeStory reads: config.story plus the packaging stock phrases that suit a spoken line (gap 9). */
export function storyOptions(config) {
  const skip = new Set((config.story?.voiceStockSkip ?? []).map((p) => p.toLowerCase()));
  const stockPhrases = (config.packaging?.stockPhrases ?? []).filter((p) => !skip.has(p.toLowerCase()));
  return { ...config.story, stockPhrases, speech: config.speech, pace: resolvePace(config) };
}

/** Which of the phrases a text holds: case-insensitive, on word edges, with ' and ’ alike. Returns them as written in the list. */
export function phraseHits(text, phrases) {
  const low = String(text ?? '').toLowerCase();
  return (phrases ?? []).filter((p) => new RegExp(`(^|[^a-z0-9])${String(p).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['’]")}(?=$|[^a-z0-9])`).test(low));
}
const pct = (x) => Math.round(x * 10) / 10;

/** Checks the story of a cut list. Returns { stats, findings }; each finding is { rule, level, beats: [{n, start, label}], detail }. */
export function analyzeStory(cut, { thresholds = {}, connectives = [], starts = null, numberAllow = [], shownText = {}, readText = {}, hookPhrases = [], endingPhrases = [], stockPhrases = [], speech = null, cardIds = null, tooFast = [], maxWpm = null, voiceWpm = null, voiceLead = null, voiceReal = null, pace = null, final = false } = {}) {
  const allowRes = numberAllowRes(numberAllow);
  const story = cut.story ?? {};
  // the video's pace (yt pace) sits over the channel's numbers; a cut's own story.thresholds still win
  const T = { ...thresholds, ...(pace?.thresholds ?? {}), ...(story.thresholds ?? {}) };
  const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, (c) => `\\${c}`);
  const connectiveRe = connectives.length ? new RegExp(`\\b(${connectives.map(escape).join('|')})\\b`, 'g') : null;
  const findings = [];
  const add = (rule, level, detail, beats = []) =>
    findings.push({ rule, level, detail, beats: beats.map((b) => ({ n: b.n, start: Math.round(b.start * 10) / 10, label: b.label })) });

  let clock = 0;
  const bs = (cut.beats ?? []).map((b, i) => {
    const at = starts?.[i];
    const start = at ? at.start : clock;
    const len = at ? at.end - at.start : beatLen(b);
    const x = { ...b, n: i + 1, start, len, label: b.label ?? '' };
    clock = start + len;
    return x;
  });
  const total = clock;

  if (!story.artifact || !story.use || !story.claim) add('story-missing', 'warn', 'top level story needs artifact, use and claim (in words)');

  for (const b of bs) {
    if (b.shows !== undefined && !SHOWS.includes(b.shows)) add('bad-field', 'error', `shows "${b.shows}" is not one of ${SHOWS.join(', ')}`, [b]);
    if (b.peak !== undefined && !PEAKS.includes(b.peak)) add('bad-field', 'error', `peak "${b.peak}" is not one of ${PEAKS.join(', ')}`, [b]);
  }

  // shares count only tagged beats
  const tagged = bs.filter((b) => SHOWS.includes(b.shows));
  // a meme beat is a joke, not part of the story, so it is never counted as untagged
  const untagged = bs.filter((b) => !SHOWS.includes(b.shows) && b.meme === undefined);
  const taggedSec = tagged.reduce((a, b) => a + b.len, 0);
  const share = Object.fromEntries(SHOWS.map((k) => [k, taggedSec ? pct((tagged.filter((b) => b.shows === k).reduce((a, b) => a + b.len, 0) / taggedSec) * 100) : 0]));

  const firstArtifact = bs.find((b) => b.shows === 'artifact');
  const firstBuilt = bs.find((b) => b.shows === 'artifact' && b.built === true);
  const goalBeat = bs.find((b) => b.goal === true);
  const peaks = bs.filter((b) => PEAKS.includes(b.peak));
  const peakTypes = [...new Set(peaks.map((b) => b.peak))];

  // spoken words and connectives
  let wordsTotal = 0;
  let connTotal = 0;
  for (const b of bs) {
    const v = (b.voice ?? '').trim();
    if (!v) continue;
    wordsTotal += spokenWords(v);
    connTotal += connectiveRe ? (v.toLowerCase().match(connectiveRe) ?? []).length : 0;
  }
  const connRate = wordsTotal ? pct((connTotal / wordsTotal) * 1000) : 0;

  // shot lengths: a beat is one shot in the cut list (a beat holds one clip, picture or designed shot), so a shot's length is its beat's
  const shortSec = T.shortShotSec ?? 2;
  const shotLens = bs.map((b) => b.len).sort((a, b) => a - b);
  const half = shotLens.length >> 1;
  const medianShotSec = shotLens.length ? (shotLens.length % 2 ? shotLens[half] : (shotLens[half - 1] + shotLens[half]) / 2) : 0;
  const shortShots = shotLens.filter((x) => x < shortSec - 1e-6).length;
  const shortShotPct = shotLens.length ? pct((shortShots / shotLens.length) * 100) : 0;

  const stats = {
    medianShotSec: Math.round(medianShotSec * 100) / 100,
    shortShots,
    shortShotPct,
    shortShotSec: shortSec,
    totalSec: Math.round(total * 10) / 10,
    beats: bs.length,
    tagged: tagged.length,
    untagged: untagged.length,
    artifactPct: share.artifact,
    processPct: share.process,
    explainPct: share.explain,
    cardPct: share.card,
    personPct: share.person,
    firstArtifactSec: firstArtifact ? Math.round(firstArtifact.start * 10) / 10 : null,
    firstBuiltSec: firstBuilt ? Math.round(firstBuilt.start * 10) / 10 : null,
    goalSec: goalBeat ? Math.round(goalBeat.start * 10) / 10 : null,
    peaks: peaks.map((b) => ({ n: b.n, start: Math.round(b.start * 10) / 10, peak: b.peak })),
    peakTypes,
    words: wordsTotal,
    connectivesPer1000: connRate,
  };

  // shot length: warns only when the channel or the video sets a threshold (provisional, from three reference videos in one niche).
  // Each warning names the beats to change, by timeline time, with the fix and the command that makes it.
  const secText = (x) => `${Math.round(x * 10) / 10} s`;
  const shotFix = (b) => {
    if (isMotion(b)) return 'split it into two designed shots (two beats, each with its own motion shot) or shorten its dur, then send it to the motion designer';
    if (b.placeholder !== undefined) return 'shorten the placeholder, or fill it with footage and cut that into shorter beats';
    return `split it at a cut point into two beats of the same recording (set in and dur on each), or punch in: set fx.zoom and fx.target on the beat and run yt cut focus --only ${b.n}, or set speed above 1 if nothing happens in it (yt audio tighten does this for idle tails once the voice is timed)`;
  };
  const longSec = typeof T.shotMedianMaxSec === 'number' ? T.shotMedianMaxSec * 2 : null;
  const longBeats = longSec === null ? [] : bs.filter((b) => b.len > longSec + 1e-6);
  if (typeof T.shotMedianMaxSec === 'number' && bs.length && medianShotSec > T.shotMedianMaxSec) {
    add('shot-length', 'warn', `the median shot is ${secText(medianShotSec)}, above the ${T.shotMedianMaxSec} s limit; the shots over ${secText(longSec)} are listed next, longest first`);
    for (const b of [...longBeats].sort((x, y) => y.len - x.len)) {
      add('shot-length', 'warn', `beat ${b.n} is one ${secText(b.len)} shot at ${mmss(b.start)}: ${shotFix(b)}`);
    }
  }
  if (pace && !pace.set && bs.length) {
    add('shot-length', 'warn', `no pace is picked for this video, so the shot-length check uses ${pace.level}; ask the owner at the storyboard stop (yt pace), then run yt pace set <fast|medium|slow> --words "<their words>"`);
  }
  if (typeof T.shortShotMinPct === 'number' && bs.length && shortShotPct < T.shortShotMinPct) {
    const biggest = [...bs].sort((x, y) => y.len - x.len).slice(0, 5).map((b) => `beat ${b.n} at ${mmss(b.start)} (${secText(b.len)})`).join(', ');
    add('shot-length', 'warn', `${shortShotPct}% of shots are under ${shortSec} s, below the ${T.shortShotMinPct}% minimum; cut shorter shots by splitting the longest beats (${biggest}) with a second beat of the same recording (set in and dur), or add inserts of other footage`);
  }

  // 12 untagged
  if (untagged.length) {
    const rest = tagged.length ? `the share rules count only the ${tagged.length} tagged ones` : 'the share and artifact rules are skipped';
    add('untagged', 'warn', `${untagged.length} of ${bs.length} beats have no shows; ${rest}`, untagged);
  }

  if (tagged.length) {
    // 1 artifact-share
    // a threshold of 0 never fires (share is never below 0); the story channel sets both to 0
    if (share.artifact < T.artifactShareError) add('artifact-share', 'error', `artifact is ${share.artifact}% of tagged runtime, error below ${T.artifactShareError}%`);
    else if (share.artifact < T.artifactShareWarn) add('artifact-share', 'warn', `artifact is ${share.artifact}% of tagged runtime, warn below ${T.artifactShareWarn}%`);
    // 2 artifact-first (artifactFirstBy null: the channel has no build artifact, so this, promise-first and built-first are off)
    const wantFirst = T.artifactFirstBy !== null && T.artifactFirstBy !== undefined;
    if (wantFirst && !firstArtifact) add('artifact-first', 'warn', 'no beat shows the artifact');
    else if (wantFirst && firstArtifact.start > T.artifactFirstBy) add('artifact-first', 'warn', `first artifact beat starts at ${mmss(firstArtifact.start)}, wanted by ${T.artifactFirstBy} s`, [firstArtifact]);
    // 2a promise-first (R6): inside the hard limit, but later than the picture the thumbnail promised should show
    else if (wantFirst && firstArtifact.start > T.promiseFirstBy) add('promise-first', 'warn', `first artifact beat starts at ${mmss(firstArtifact.start)}, the promise wanted by ${T.promiseFirstBy} s (R6); move the working thing up`, [firstArtifact]);
    // 2b built-first: the thing this episode built, not only the original it is measured against
    if (wantFirst && !firstBuilt) add('built-first', 'warn', 'no artifact beat has built: true (the thing this episode built)');
    else if (wantFirst && firstBuilt.start > T.artifactFirstBy) add('built-first', 'warn', `the built artifact first shows at ${mmss(firstBuilt.start)}, wanted by ${T.artifactFirstBy} s`, [firstBuilt]);
    // 3 artifact-last
    // a meme beat is a joke, so it never counts as one of the last two
    // endOnArtifact false (the story channel) turns this off; absent means on, so the long-form default needs no entry
    const lastTwo = bs.filter((b) => b.meme === undefined).slice(-2);
    if (T.endOnArtifact !== false && !lastTwo.some((b) => b.shows === 'artifact' || (b.shows === 'card' && b.over === 'artifact'))) add('artifact-last', 'warn', 'neither of the last two beats shows the artifact (or a card over it)', lastTwo);
    // 11 end-card
    const tail = [];
    for (let i = bs.length - 1; i >= 0 && bs[i].shows === 'card'; i--) tail.unshift(bs[i]);
    const bare = tail.filter((b) => b.over !== 'artifact');
    const bareSec = bare.reduce((a, b) => a + b.len, 0);
    if (bareSec > T.endCardSec) add('end-card', 'warn', `${pct(bareSec)} s of end cards without the artifact behind them, limit ${T.endCardSec} s`, bare);
  }

  // Shorts: one moment ends on the artifact, and runs a set length (config shorts.story, lengthSec)
  if (T.endOnArtifact && bs.length) {
    const last = bs[bs.length - 1];
    if (last.shows !== 'artifact') add('ends-on-artifact', 'error', `the last beat shows ${last.shows ?? 'nothing'}; a Short ends on the artifact`, [last]);
  }
  if (Array.isArray(T.lengthSec) && (total < T.lengthSec[0] || total > T.lengthSec[1])) {
    add('length', 'error', `the cut is ${mmss(total)} long; a Short runs ${T.lengthSec[0]} to ${T.lengthSec[1]} s`);
  }

  // 4 goal-early (a Short is one moment and has no goal beat: goalRequired false)
  if (!goalBeat) { if (T.goalRequired !== false) add('goal-early', 'error', 'no beat has goal: true'); }
  else if (goalBeat.start > T.goalBy) add('goal-early', 'warn', `the goal beat starts at ${mmss(goalBeat.start)}, wanted by ${T.goalBy} s`, [goalBeat]);

  // 5 peaks
  if (peaks.length < T.minPeaks || peakTypes.length < T.minPeakTypes) {
    add('peaks', 'warn', `${peaks.length} peak(s) of ${peakTypes.length} type(s), wanted at least ${T.minPeaks} of ${T.minPeakTypes}; at ${peaks.map((b) => `${mmss(b.start)} ${b.peak}`).join(', ') || 'none'}`, peaks);
  }

  // 6 status-line
  const status = bs.filter((b) => {
    const v = (b.voice ?? '').trim();
    if (!v || PEAKS.includes(b.peak)) return false;
    const sentences = v.split(/(?<=[.!?])\s+/).filter(Boolean);
    return spokenWords(v) <= T.statusMaxWords || sentences.every((x) => spokenWords(x) <= T.statusSentenceMaxWords);
  });
  if (status.length) add('status-line', 'warn', `voice of ${T.statusMaxWords} words or fewer, or only sentences of ${T.statusSentenceMaxWords} or fewer, and no peak: ${status.map((b) => `"${b.voice.trim()}"`).join(', ')}`, status);

  // 7 connectives
  if (wordsTotal && connRate < T.connectivesPer1000) add('connectives', 'warn', `${connRate} ${connectives.join('/')} per 1,000 spoken words (${connTotal} in ${wordsTotal}), wanted ${T.connectivesPer1000}`);

  // 14 hook-phrase (R15): throat-clearing in the opening seconds
  for (const b of bs) {
    if (b.start >= T.hookPhraseSec) continue;
    for (const p of phraseHits(b.voice, hookPhrases)) add('hook-phrase', 'warn', `"${p}" at ${mmss(b.start)} in the opening; cut it and start on the result (R15)`, [b]);
  }

  // 14b speech-opening: warnings on the first seconds (channels/<id>/voice.md). Off without speech.opening. Never an error.
  if (speech?.opening) {
    const win = speech.opening.windowSec;
    const inside = bs.filter((b) => b.start < win && (b.voice ?? '').trim());
    inside.forEach((b, i) => {
      // the length of the opening is judged on the first voiced beat only
      for (const p of openingProblems(b.voice, speech.opening)) if (i === 0 || p.id !== 'long-opening') add('speech-opening', 'warn', `${p.id} at ${mmss(b.start)}: ${p.detail}`, [b]);
    });
    // 14c speech-banned: after the window stock phrases are a warning, so an honest line can stay (owner, 2026-11-18)
    for (const b of bs) {
      if (b.start < win) continue;
      const found = bannedIn(b.voice, speech.opening);
      if (found.length) add('speech-banned', 'warn', `"${found[0]}" at ${mmss(b.start)}; it reads as a stock line, say it plainly or keep it on purpose`, [b]);
    }
  }

  // 15 ending-phrase (R149): ending words tell viewers to leave, so they wait for the last story beat
  const lastStory = bs.findLast((b) => PEAKS.includes(b.peak) || b.shows === 'artifact');
  const lastPeak = bs.findLast((b) => b.peak);
  if (lastStory && lastPeak) {
    for (const b of bs) {
      if (b.n >= lastStory.n) break;
      if (b.n >= lastPeak.n || b.start + beatLen(b) > total - T.endingEarlySec) continue;
      for (const p of phraseHits(b.voice, endingPhrases)) add('ending-phrase', 'warn', `"${p}" at ${mmss(b.start)} comes before the last story beat at ${mmss(lastStory.start)}; save it for the end or cut it (R149)`, [b]);
    }
  }

  // 16 long-sentence and 17 reading-level (R21): short plain sentences for a non-native narrator. The score is LIX:
  // mean words per sentence plus the percent of long words. It is not a grade formula, because tech terms skew grades.
  const sentenceLens = (v) => v.split(/(?<=[.!?])\s+/).filter(Boolean).map((x) => spokenWords(x));
  let sentenceTotal = 0;
  let longWords = 0;
  const longest = [];
  for (const b of bs) {
    const v = (b.voice ?? '').trim();
    if (!v) continue;
    const lens = sentenceLens(v);
    const top = Math.max(0, ...lens);
    sentenceTotal += lens.length;
    longWords += spokenTokens(v).filter((t) => t.replace(/[^\p{L}]/gu, '').length >= T.longWordLetters).length;
    longest.push({ b, top });
    if (top > T.sentenceWordsMax) add('long-sentence', 'warn', `a sentence of ${top} spoken words at ${mmss(b.start)}, wanted ${T.sentenceWordsMax} or fewer (R21); split it`, [b]);
  }
  if (wordsTotal >= T.readingMinWords && sentenceTotal) {
    const mean = wordsTotal / sentenceTotal;
    const share = (longWords / wordsTotal) * 100;
    const lix = Math.round(mean + share);
    if (lix > T.lixMax) {
      const worst = longest.sort((a, c) => c.top - a.top).slice(0, 3).map((x) => x.b);
      add('reading-level', 'warn', `reading score ${lix} (${pct(mean)} words a sentence, ${Math.round(share)}% long words), wanted ${T.lixMax} or lower (R21); start with the longest sentences in these beats`, worst);
    }
  }

  // 18 voice-stock (gap 9): stock phrases and em-dashes on the voice lines, as on titles and descriptions
  for (const b of bs) {
    const v = (b.voice ?? '').trim();
    if (!v) continue;
    for (const p of lineProblems('voice', v, { stock: stockPhrases })) add('voice-stock', 'warn', `${p.message} at ${mmss(b.start)}`, [b]);
  }

  // 8 number-without-picture: a number the voice says must be on screen (an error). Plain rates in numberAllow
  // ("sixty times a second") are taken out of the voice first; they need no picture.
  for (const b of bs) {
    const said = numbersIn(withoutAllowed(b.voice, allowRes));
    if (!said.length) continue;
    // on screen a numeral glued to a unit ("12s") still shows the number
    const onScreen = (t) => numbersIn(t, { codes: true });
    const shown = new Set([...onScreen(strings(b.verify).join(' ')), ...onScreen(strings(b.fx?.chips).join(' ')), ...onScreen(strings(b.fx?.target).join(' ')), ...strings(b.numbersShown).flatMap(onScreen), ...onScreen(shownText[b.n])]);
    const missing = [...new Set(said)].filter((n) => !shown.has(n));
    if (missing.length) add('number-without-picture', 'error', `said but not shown: ${missing.join(', ')}`, [b]);
  }

  // 9 plain-footage-narration
  const plain = bs.filter((b) => isFootage(b) && b.len > T.plainFootageSec && (b.voice ?? '').trim() && !hasPointing(b));
  if (plain.length) add('plain-footage-narration', 'warn', `footage over ${T.plainFootageSec} s with voice and no push-in, spotlight, chip or annotation`, plain);

  // 10 explain-designed
  const bad = bs.filter((b) => b.shows === 'explain' && !(isMotion(b) || (isFootage(b) && hasPointing(b))));
  if (bad.length) add('explain-designed', 'error', 'shows=explain must be a motion or render beat, or footage with an annotating fx', bad);

  // 13 reading-time: the words a beat puts on screen (readText, from lib/reading.mjs) need longer than the beat is on screen
  for (const b of bs) {
    const words = countWords(readText[b.n]);
    const need = readingSec(words, T);
    if (need > b.len + 1e-6) add('reading-time', 'warn', `${words} words on screen need ${pct(need)} s to read, the beat is on screen ${pct(b.len)} s (${mmss(b.start)} to ${mmss(b.start + b.len)})`, [b]);
  }

  // 19 replays (capture): a beat that plays a frozen version again (replayOf: "R3") is honest only when the voice calls
  // it a replay, and each replay sits where its change happened, so replay beats keep card order. Back-to-back beats of
  // one card are one replay: the line may say it once. cardIds (the capture cards, in order) is null when not known.
  const runs = [];
  for (const b of bs) {
    if (!b.replayOf) continue;
    const last = runs.at(-1);
    if (last && last.card === b.replayOf && last.beats.at(-1).n === b.n - 1) last.beats.push(b);
    else runs.push({ card: b.replayOf, beats: [b] });
  }
  const order = cardIds ? new Map(cardIds.map((id, i) => [id, i])) : null;
  const rank = (id) => (order ? order.get(id) : Number(String(id).slice(1)));
  for (const r of runs) {
    if (order && !order.has(r.card)) add('replay-card', 'warn', `replayOf ${r.card} at ${mmss(r.beats[0].start)} names no capture card (yt card list)`, r.beats);
    if (!r.beats.some((b) => /\b(replay(s|ed|ing)?|again)\b/i.test(b.voice ?? ''))) add('replay-unsaid', 'warn', `the replay of ${r.card} at ${mmss(r.beats[0].start)} is never called one; the voice must say it is a replay (or again), or a viewer takes it for the live build`, r.beats);
  }
  const known = runs.filter((r) => rank(r.card) !== undefined && !Number.isNaN(rank(r.card)));
  for (let i = 1; i < known.length; i++) {
    const prev = known[i - 1];
    const cur = known[i];
    if (rank(cur.card) < rank(prev.card)) add('replay-order', 'warn', `the replay of ${cur.card} at ${mmss(cur.beats[0].start)} comes after the replay of ${prev.card} at ${mmss(prev.beats[0].start)}; replays sit where their change happened, in card order`, [prev.beats[0], cur.beats[0]]);
  }

  // 20 by ear (core/lib/by-ear.mjs): narration a listener can follow with no picture. Heuristics, warnings only. A sentence
  // that runs on from one beat into the next is read whole; each finding sits on the beat its sentence starts in.
  const voiced = bs.filter((b) => (b.voice ?? '').trim());
  const ear = earProblems(trackSentences(voiced.map((b) => ({ text: b.voice, at: b }))), T);
  stats.fragmentPct = ear.stats.fragmentPct;
  const said = (p) => `"${p.text}" at ${mmss(p.at.start)}`;
  for (const p of ear.problems) {
    if (p.id === 'fragments') {
      const eg = p.frags.slice(0, 6).map((f) => `"${f.text}" at ${mmss(f.at.start)}`).join(', ');
      add('fragments', 'warn', `${p.detail}: ${eg}${p.frags.length > 6 ? ', ...' : ''}`, [...new Set(p.frags.map((f) => f.at))]);
    } else if (p.id === 'gapped-clause') add('gapped-clause', 'warn', `${said(p)}: ${p.detail}`, [p.at]);
    else if (p.id === 'gag-list') add('gag-list', 'warn', `${said(p)}: ${p.detail}`, [p.at]);
    else if (p.id === 'bare-possessive') add('bare-possessive', 'warn', `${said(p)}: ${p.detail}`, [p.at]);
  }

  // 21 squeeze: a reading faster than a person speaks (the readings yt audio script flags, over audio.maxWpm)
  for (const r of tooFast) {
    const b = bs[r.n - 1];
    if (b) add('squeeze', 'warn', `${r.words} words in ${pct(r.sec)} s at ${mmss(b.start)} is ${r.wpm} words a minute, over ${maxWpm}; lengthen the shot to the line, or cut words that carry nothing`, [b]);
  }

  // 22 shot-fit: a run of beats where every line is short and every shot about the same length. The lines were cut to the
  // shots, so the story is told in pieces; the line should set the shot length, not the reverse.
  if (typeof T.fitRunBeats === 'number') {
    const fits = (b) => (b.voice ?? '').trim() && b.voiceSpan === undefined && spokenWords(b.voice) <= T.fitWordsMax;
    let run = [];
    const close = () => {
      if (run.length >= T.fitRunBeats) {
        const lens = run.map((b) => b.len);
        const a = run[0];
        const z = run.at(-1);
        add('shot-fit', 'warn', `beats ${a.n} to ${z.n} (${mmss(a.start)} to ${mmss(z.start + z.len)}): ${run.length} lines in a row of ${T.fitWordsMax} words or fewer on shots of ${pct(Math.min(...lens))} to ${pct(Math.max(...lens))} s, so the lines were cut to fit the shots. Write each line as a whole thought first, then cut the shots to the line (a line may run over two shots with voiceSpan)`, [a, z]);
      }
      run = [];
    };
    for (const b of bs) {
      if (!fits(b)) { close(); continue; }
      const lens = [...run, b].map((x) => x.len);
      if (Math.max(...lens) - Math.min(...lens) > T.fitSpreadSec + 1e-6) { close(); }
      run.push(b);
    }
    close();
  }

  // 23 the dead opening (owner, 2026-12-10: "the hook part super boring, the shots are static, nothing haapening on the
  // screen, a lot of long silences, no excitement whatsoever"). In the first openingSec: a stretch with no voice and no
  // designed motion over silenceMaxSec, and a still picture held over staticShotMaxSec. Voice timing is the estimate the
  // storyboard uses (voiceAt else the lead, then words at the preview wpm), so no video is decoded. Warnings only.
  if (typeof T.openingSec === 'number' && T.openingSec > 0) {
    const win = Math.min(T.openingSec, total);
    const wpm = voiceWpm > 0 ? voiceWpm : 165;
    const lead = typeof voiceLead === 'number' ? voiceLead : 0.25;
    // what already moves or sounds with no voice: a designed shot, the artifact's own sound, an overlay card, a meme
    const alive = (b) => isMotion(b) || b.ownSound === true || b.overlay !== undefined || b.meme !== undefined;
    const talking = bs.filter((b) => (b.voice ?? '').trim()).map((b) => {
      if (voiceReal?.[b.n]) return voiceReal[b.n];
      const from = b.start + (typeof b.voiceAt === 'number' ? b.voiceAt : lead);
      return [from, from + (spokenWords(b.voice) * 60) / wpm];
    });
    const covered = [...talking, ...bs.filter(alive).map((b) => [b.start, b.start + b.len])].sort((a, c) => a[0] - c[0]);
    const quiet = [];
    let at = 0;
    for (const [from, to] of covered) {
      if (from > at) quiet.push([at, Math.min(from, win)]);
      at = Math.max(at, to);
      if (at >= win) break;
    }
    if (at < win) quiet.push([at, win]);
    const maxQuiet = typeof T.silenceMaxSec === 'number' ? T.silenceMaxSec : 1;
    for (const [from, to] of quiet) {
      if (to - from <= maxQuiet + 1e-6) continue;
      const under = bs.filter((b) => b.start < to - 1e-6 && b.start + b.len > from + 1e-6);
      add('opening-silence', 'warn', `${secText(to - from)} of silence with no voice and no designed motion from ${mmss(from)} to ${mmss(to)}, over the ${maxQuiet} s limit in the first ${Math.round(win)} s (owner: "a lot of long silences"); put a line there, or cut the beat shorter, or give it a designed shot or the artifact's own sound (ownSound)`, under);
    }
    const stillRe = T.staticSrcPattern ? new RegExp(T.staticSrcPattern, 'i') : null;
    const isStill = (b) => {
      if (isMotion(b) || b.placeholder !== undefined) return false;
      if (b.fx && typeof b.fx === 'object' && b.fx.zoom !== undefined && b.fx.zoom !== false) return false;
      const file = String((cut.media ?? {})[b.src] ?? '');
      return b.still === true || /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(file) || (stillRe !== null && stillRe.test(file.split('/').pop()));
    };
    const maxStill = typeof T.staticShotMaxSec === 'number' ? T.staticShotMaxSec : 2;
    const statics = bs.filter((b) => b.start < win && b.len > maxStill + 1e-6 && isStill(b));
    if (statics.length) {
      add('opening-static', 'warn', `${statics.length} still picture(s) held over ${maxStill} s in the first ${Math.round(win)} s (owner: "the shots are static, nothing happening on the screen"); replace each with moving footage or a designed shot, punch in (fx.zoom and fx.target, then yt cut focus), or cut it to ${maxStill} s or less`, statics);
    }
  }

  // 24 long silences over the whole cut (owner, 2026-12-15, C397: "we need to shorten those super silences ... and all
  // such too unnecessary too long silences"). A stretch with no voice line (estimated as in 23) longer than
  // silenceLongSec. A beat with `quiet: "<why>"`, a `held` label or a tagged `peak` and no line is a planned quiet hold and is not counted as silence. A warning in a
  // draft, an error in a final (yt cut story --final, yt build --final). The video's pace can change silenceLongSec.
  if (typeof T.silenceLongSec === 'number' && T.silenceLongSec > 0) {
    const wpm = voiceWpm > 0 ? voiceWpm : 165;
    const lead = typeof voiceLead === 'number' ? voiceLead : 0.25;
    // planned quiet: `quiet: "<why>"`, a result held on screen (`held`), or a tagged peak (reveal, fail, twist ...) with no line of its own
    const planned = (b) => (typeof b.quiet === 'string' && b.quiet.trim() !== '') || (typeof b.held === 'string' && b.held.trim() !== '') || (!!b.peak && !(b.voice ?? '').trim());
    const talking = bs.filter((b) => (b.voice ?? '').trim()).map((b) => {
      if (voiceReal?.[b.n]) return voiceReal[b.n];
      const from = b.start + (typeof b.voiceAt === 'number' ? b.voiceAt : lead);
      return [from, from + (spokenWords(b.voice) * 60) / wpm];
    });
    const covered = [...talking, ...bs.filter(planned).map((b) => [b.start, b.start + b.len])].sort((a, c) => a[0] - c[0]);
    const quiet = [];
    let at = 0;
    for (const [from, to] of covered) {
      if (from > at) quiet.push([at, from]);
      at = Math.max(at, to);
    }
    if (at < total) quiet.push([at, total]);
    const long = quiet.filter(([from, to]) => to - from > T.silenceLongSec + 1e-6);
    stats.longSilences = long.map(([from, to]) => ({ from: Math.round(from * 10) / 10, to: Math.round(to * 10) / 10 }));
    for (const [from, to] of long) {
      const under = bs.filter((b) => b.start < to - 1e-6 && b.start + b.len > from + 1e-6);
      add('long-silence', final ? 'error' : 'warn', `${secText(to - from)} with no voice line from ${mmss(from)} to ${mmss(to)}, over the ${T.silenceLongSec} s limit (owner: "too long silences"); add or stretch a line, cut the stretch, or mark a planned quiet hold with "quiet": "<why>"`, under);
    }
  }

  // 25 two lines talking at once. Only with the real timed voice (voiceReal: the heard words of each line on the timeline,
  // from yt audio retime): the estimate has no real overlap to find. A warning in a draft, an error in a final.
  if (voiceReal && T.voiceOverlapSec !== 0) {
    const maxOverlap = typeof T.voiceOverlapSec === 'number' ? T.voiceOverlapSec : 0.15;
    const real = bs.filter((b) => voiceReal[b.n]).sort((a, c) => voiceReal[a.n][0] - voiceReal[c.n][0]);
    for (let k = 1; k < real.length; k++) {
      const prev = real[k - 1];
      const cur = real[k];
      const over = voiceReal[prev.n][1] - voiceReal[cur.n][0];
      if (over > maxOverlap + 1e-6) {
        add('voice-overlap', final ? 'error' : 'warn', `the voice of beat ${prev.n} runs ${secText(over)} into the line of beat ${cur.n} at ${mmss(voiceReal[cur.n][0])}, over the ${maxOverlap} s limit (two lines talking at once); lengthen beat ${prev.n}, shorten its line, or run yt audio retime again`, [prev, cur]);
      }
    }
  }

  findings.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
  return { stats, findings };
}

/** Plain-text report. */
export function formatReport(result) {
  const { stats: s, findings } = result;
  const lines = [];
  if (!findings.length) lines.push('no findings');
  for (const f of findings) {
    lines.push(`${f.level.toUpperCase().padEnd(5)} ${f.rule}: ${f.detail}`);
    for (const b of f.beats.slice(0, 20)) lines.push(`        beat ${String(b.n).padStart(2)}  ${mmss(b.start).padStart(5)}  ${b.label}`);
    if (f.beats.length > 20) lines.push(`        ... and ${f.beats.length - 20} more`);
  }
  const errors = findings.filter((f) => f.level === 'error').length;
  const warns = findings.length - errors;
  lines.push('');
  lines.push(`summary: ${mmss(s.totalSec)}, ${s.beats} beats (${s.untagged} untagged); artifact ${s.artifactPct}%, process ${s.processPct}%, explain ${s.explainPct}%, card ${s.cardPct}%, person ${s.personPct}%`);
  lines.push(`         first artifact ${s.firstArtifactSec === null ? 'none' : mmss(s.firstArtifactSec)}, first built ${s.firstBuiltSec === null ? 'none' : mmss(s.firstBuiltSec)}, goal ${s.goalSec === null ? 'none' : mmss(s.goalSec)}, peaks ${s.peaks.length} (${s.peaks.map((p) => `${mmss(p.start)} ${p.peak}`).join(', ') || 'none'}), connectives ${s.connectivesPer1000}/1000 words`);
  lines.push(`         shots: median ${s.medianShotSec} s, ${s.shortShots} of ${s.beats} (${s.shortShotPct}%) under ${s.shortShotSec} s; sentences with no verb ${s.fragmentPct ?? 0}%`);
  lines.push(`         ${errors} error(s), ${warns} warning(s). Thresholds are provisional.`);
  return lines.join('\n');
}

// The effects budget (config audio.sfx.budget, the owner's decision D5): effect cues on story moments only, about 4 a minute.
//
// It reads the cut list's sfx list as written (a cue's `at` is a timeline time) and says:
//   problems (lint errors), each tied to the cue that breaks the rule:
//     sound-budget   more than avgPerMin on average, more than maxFirstMin in the first 60 s, more than maxInAnyMin in any
//                    60 s, or two cues closer than minGapSec
//     sound-moment   a library cue that does not say which story moment it marks (its `moment`)
//     sound-banned   a cue whose file name has a banned word (typing ticks)
//     waiver         a cue's waiver with no why, or naming a rule that is not one of the above
//   warnings:
//     fewer than quietMinutes whole minutes with quietMax cues or fewer, in a cut of 3 minutes or more
//     library cues and meme cues together over maxInAnyMin in any 60 s (memes are not counted for the errors: each has the
//     owner's own yes through /yt:memes, but a viewer hears the total)
// A cue waives a rule with "qa": { "allow": ["sound-budget"], "why": "..." }, the shape a beat's waiver has; "sound" waives
// all three. A cue that waives sound-budget is left out of the counts.
import { fmtTimeline, parseTime } from '../../roughcut/lib/timeline.mjs';

export const BUDGET_DEFAULTS = {
  avgPerMin: 4,
  maxInAnyMin: 8,
  maxFirstMin: 6,
  minGapSec: 0.4,
  quietMinutes: 2,
  quietMax: 2,
  bannedWords: ['typing', 'keyboard', 'keystroke', 'keypress', 'tick'],
  why: {
    avgPerMin: 'owner decision D5 (2026-11-14): 13 videos with 1M+ views averaged about 4 effects a minute (measured 2026-11-12); nes-rebuild episode 1 had 78 a minute and the owner said "we overuse sounds"',
    maxInAnyMin: 'D5: the same 1M+ videos never had more than 8 in any minute, even in a montage',
    maxFirstMin: 'D5: the opening is the hook and belongs to the voice and the artifact; at most 6 effects there',
    minGapSec: 'two effects closer than 0.4 s are heard as one blurred sound (nes-rebuild episode 1\'s sound plan rule)',
    quietMinutes: 'the owner\'s 2026-11-12 rules ask for some quiet minutes: a cut of 3 minutes or more should have at least 2 whole minutes with few effects',
    quietMax: 'a minute with 2 effects or fewer is heard as quiet',
    bannedWords: 'the owner (2026-11-12): no typing ticks; half of episode 1\'s 433 effects were one 40 ms tick in typing bursts',
  },
};

export const CUE_RULES = ['sound-budget', 'sound-moment', 'sound-banned'];
const waives = (c, rule) => (Array.isArray(c?.qa?.allow) ? c.qa.allow : []).some((a) => a === rule || a === 'sound');
const isMeme = (c) => c?.meme !== undefined;
/** A data-sonification cue (owner exception 2026-11-19): the whole sonified shot counts as one effect cue, however many cues it has. */
const isSon = (c) => c?.sonification !== undefined;
/** The cues, with the later cues of a sonified shot left out: each shot counts once, at its first cue. */
const oncePerShot = (list) => {
  const seen = new Set();
  return list.filter((x) => {
    if (!isSon(x.c)) return true;
    if (seen.has(x.c.sonification)) return false;
    seen.add(x.c.sonification);
    return true;
  });
};

/** config audio.sfx.budget over the defaults (why merges key by key). */
export function budgetSettings(config) {
  const b = config?.audio?.sfx?.budget ?? {};
  return { ...BUDGET_DEFAULTS, ...b, why: { ...BUDGET_DEFAULTS.why, ...b.why } };
}

/** The first banned word a file name has as a whole word (or its plural), or null. "keyboardTyping_01.wav" has "keyboard". */
export function bannedWordIn(file, words) {
  const tokens = String(file).replace(/\.[a-z0-9]+$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  for (const t of tokens) {
    const w = words.find((x) => t === x || t === `${x}s`);
    if (w) return w;
  }
  return null;
}

/** The cues with their number in the list (from 1) and their time in seconds; a cue whose time can't be read is left out (the cut reader names it). */
function timed(list) {
  const out = [];
  (Array.isArray(list) ? list : []).forEach((c, i) => {
    if (!c || typeof c !== 'object') return;
    let t;
    try {
      t = parseTime(c.at, 'at');
    } catch {
      return;
    }
    out.push({ c, n: i + 1, t });
  });
  return out.sort((a, b) => a.t - b.t || a.n - b.n);
}

/** The most sounds in a 60 s window that starts on a sound: { count, from (seconds), inWin } or null. */
function busiest(list) {
  let best = null;
  for (const a of list) {
    const inWin = list.filter((x) => x.t >= a.t && x.t < a.t + 60);
    if (!best || inWin.length > best.count) best = { count: inWin.length, from: a.t, inWin };
  }
  return best;
}

/**
 * The budget for a cut's sfx list (as written). totalSec: the timeline's length. Returns { problems, warnings }, each
 * [{ rule, cue (number in the list, from 1), at (seconds), text }].
 */
export function cueBudget(list, { totalSec, settings = BUDGET_DEFAULTS } = {}) {
  const s = { ...BUDGET_DEFAULTS, ...settings };
  const problems = [];
  const warnings = [];
  const all = timed(list);
  const put = (to, rule, x, text) => to.push({ rule, cue: x.n, at: x.t, text });
  for (const x of all) {
    const allow = x.c.qa?.allow;
    if (Array.isArray(allow) && allow.length) {
      if (!String(x.c.qa.why ?? '').trim()) put(problems, 'waiver', x, `waives ${allow.map((a) => `"${a}"`).join(', ')} with no "why": a waiver needs a written reason in qa.why`);
      for (const a of allow) if (a !== 'sound' && !CUE_RULES.includes(a)) put(problems, 'waiver', x, `waives "${a}", which is no known sound cue rule (${['sound', ...CUE_RULES].join(', ')})`);
    }
    if (isMeme(x.c)) continue;
    if (!String(x.c.moment ?? '').trim() && !waives(x.c, 'sound-moment')) put(problems, 'sound-moment', x, 'says no moment: effects go on story moments only (a reveal, a result, a fail, a deliberate transition, a joke); write which story moment it marks in "moment", or drop it');
    const word = bannedWordIn(x.c.file, s.bannedWords);
    if (word && !waives(x.c, 'sound-banned')) put(problems, 'sound-banned', x, `the file name has "${word}": no typing ticks (owner, 2026-11-12); pick a round sound for a story moment, or drop it`);
  }

  const counted = oncePerShot(all.filter((x) => !isMeme(x.c) && !waives(x.c, 'sound-budget')));
  const minutes = Math.max(totalSec, 60) / 60;
  const allowed = Math.floor(s.avgPerMin * minutes + 1e-9);
  if (counted.length > allowed) {
    const per = counted.length / minutes;
    put(problems, 'sound-budget', counted[allowed], `${counted.length} cues in ${fmtTimeline(totalSec)} is ${per.toFixed(1)} a minute (at most ${s.avgPerMin} on average): keep the strongest story moments, drop the rest`);
  }
  const first = counted.filter((x) => x.t < 60);
  if (first.length > s.maxFirstMin) put(problems, 'sound-budget', first[s.maxFirstMin], `${first.length} cues in the first 60 s (at most ${s.maxFirstMin}): the opening belongs to the voice and the artifact`);
  const busy = busiest(counted);
  if (busy && busy.count > s.maxInAnyMin) put(problems, 'sound-budget', busy.inWin[s.maxInAnyMin], `${busy.count} cues within 60 s from ${fmtTimeline(busy.from)} (at most ${s.maxInAnyMin} in any 60 s)`);
  for (let i = 1; i < counted.length; i++) {
    const gap = Math.round((counted[i].t - counted[i - 1].t) * 1000) / 1000;
    if (gap < s.minGapSec) put(problems, 'sound-budget', counted[i], `comes ${Math.round(gap * 1000)} ms after cue ${counted[i - 1].n} (at least ${Math.round(s.minGapSec * 1000)} ms apart, or the two blur into one)`);
  }

  if (totalSec >= 180 && counted.length) {
    const whole = Math.floor(totalSec / 60);
    let quiet = 0;
    for (let m = 0; m < whole; m++) if (counted.filter((x) => x.t >= m * 60 && x.t < (m + 1) * 60).length <= s.quietMax) quiet++;
    if (quiet < s.quietMinutes) put(warnings, 'sound-quiet', counted[0], `only ${quiet} whole minute(s) have ${s.quietMax} cues or fewer (want ${s.quietMinutes}): leave quiet minutes for the voice and the artifact's own sound`);
  }
  const heard = oncePerShot(all.filter((x) => isMeme(x.c) || !waives(x.c, 'sound-budget')));
  const total = busiest(heard);
  if (total && total.count > s.maxInAnyMin && !(busy && busy.count > s.maxInAnyMin)) {
    const memes = total.inWin.filter((x) => isMeme(x.c)).length;
    put(warnings, 'sound-total', total.inWin[s.maxInAnyMin], `${total.count} sounds within 60 s from ${fmtTimeline(total.from)} with the meme sounds (${total.count - memes} effects, ${memes} memes; at most ${s.maxInAnyMin} in any 60 s): a viewer hears them all`);
  }
  return { problems, warnings };
}

/**
 * The cues per whole minute of the timeline, for yt audio sfx check and moments: [{ minute (from 0), effects (counted),
 * memes, waived, left (maxInAnyMin minus effects, never below 0) }]. A part minute at the end is a minute of its own.
 */
export function minuteCounts(list, { totalSec, settings = BUDGET_DEFAULTS } = {}) {
  const s = { ...BUDGET_DEFAULTS, ...settings };
  const all = timed(list);
  const n = Math.max(1, Math.ceil(totalSec / 60 - 1e-9));
  return Array.from({ length: n }, (_, m) => {
    const inMin = oncePerShot(all).filter((x) => x.t >= m * 60 && x.t < (m + 1) * 60);
    const memes = inMin.filter((x) => isMeme(x.c)).length;
    const waived = inMin.filter((x) => !isMeme(x.c) && waives(x.c, 'sound-budget')).length;
    const effects = inMin.length - memes - waived;
    return { minute: m, effects, memes, waived, left: Math.max(0, s.maxInAnyMin - effects) };
  });
}

/**
 * The places that may earn an effect, for yt audio sfx moments and /yt:sfx: each beat with a peak tag (a reveal, a fail, a
 * twist, a difference, a joke, a quote) and each scene change, in timeline order. cut: from readCut. starts: from
 * timelineStarts. Returns [{ beat (from 1), label, kind (the peak, or "scene"), startSec, scene }]; a beat that is both is
 * listed once, by its peak.
 */
export function effectMoments(cut, starts) {
  const out = [];
  cut.beats.forEach((b, i) => {
    const scene = String(b.scene ?? '').trim();
    const prev = i > 0 ? String(cut.beats[i - 1].scene ?? '').trim() : '';
    const sceneChange = i > 0 && scene && prev && scene !== prev;
    const kind = typeof b.peak === 'string' && b.peak ? b.peak : sceneChange ? 'scene' : null;
    if (kind) out.push({ beat: i + 1, label: b.label, kind, startSec: starts[i].start, scene });
  });
  return out;
}

/**
 * What to say about a sound plan's cut stamp: null when it is the cut's stamp now, else one sentence. A plan's times are timeline
 * times, so after a retime, tighten or any beat change its cues may sit on old times. planStamp: the plan's `stamp` (or none).
 */
export function planStampNote(planStamp, stamp) {
  if (planStamp === stamp) return null;
  if (typeof planStamp !== 'string' || !planStamp) return 'the sound plan has no cut stamp, so it may be for an earlier version of this cut; check its times, or run /yt:sfx again';
  return 'the sound plan was made for an earlier version of this cut (a retime, tighten or beat change since); its cues may sit on old times: run /yt:sfx again';
}

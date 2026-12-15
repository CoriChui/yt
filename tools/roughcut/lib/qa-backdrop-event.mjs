// backdrop-before-event: a result or reply card that sits on game footage must show a backdrop from after the event it reports.
// Owner, ai-vs-ai-rts 2026-12-15 (C431): the dogs result card said the refinery was sold over footage of the refinery still standing.
// Two optional fields, game time as seconds or "M:SS":
//   backdropAt  the game time of the footage behind the card
//   eventAt     the game time of the last event the card reports
// They go on the card's cut beat or on its motion shot's props (props.backdropAt, props.eventAt). A card with only one of them
// is not checked. A warning; the beat's `qa.allow` can waive it with the reason.
import { DEFAULT_QA } from './qa-config.mjs';
import { parseClock } from './qa-game-clock.mjs';

/** items: [{ beat, name, backdropAt, eventAt }] (raw values). Returns [{ beat, rule, severity: 'warn', evidence }]. */
export function checkBackdropEvent(items, th = DEFAULT_QA.backdropEvent) {
  const T = { ...DEFAULT_QA.backdropEvent, ...(th ?? {}) };
  const out = [];
  for (const it of items) {
    if (it.backdropAt === undefined || it.eventAt === undefined) continue;
    const back = parseClock(it.backdropAt);
    const event = parseClock(it.eventAt);
    if (back === null || event === null) {
      out.push({ beat: it.beat, rule: 'backdrop-before-event', severity: 'warn', evidence: `${it.name ?? 'card'}: backdropAt (${JSON.stringify(it.backdropAt)}) or eventAt (${JSON.stringify(it.eventAt)}) is not a game time (seconds or "M:SS")` });
      continue;
    }
    if (back < event - T.toleranceSec) {
      out.push({ beat: it.beat, rule: 'backdrop-before-event', severity: 'warn',
        evidence: `${it.name ?? 'card'} reports an event at game ${fmtClock(event)} but its backdrop is from game ${fmtClock(back)}, ${(event - back).toFixed(0)} s earlier: the picture behind it shows the state before the event. Use footage from after it, or waive it with the reason` });
    }
  }
  return out;
}

const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The items for checkBackdropEvent from the cut's raw beats and the motion shots: a shot's props win over nothing, a beat's fields win over the shot's. shotFor: Map beat n -> shot. */
export function backdropItems(beats, shotFor) {
  return beats.flatMap((b) => {
    const props = shotFor?.get?.(b.n)?.props ?? {};
    const raw = b.raw ?? {};
    const backdropAt = raw.backdropAt ?? props.backdropAt;
    const eventAt = raw.eventAt ?? props.eventAt;
    return backdropAt === undefined && eventAt === undefined ? [] : [{ beat: b.n, name: b.label, backdropAt, eventAt }];
  });
}

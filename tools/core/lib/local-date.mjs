// The owner's calendar date and clock, not UTC. A date stamp the owner reads (an owner quote, a file name, a
// "made on" field) uses these. A stamp that is meant as UTC (ends in Z, or is sent to an API) keeps toISOString.
const p = (n, w = 2) => String(n).padStart(w, '0')

/** The local calendar date as YYYY-MM-DD. Takes a Date, or a number of milliseconds. */
export function localDate(d = new Date()) {
  const t = d instanceof Date ? d : new Date(d)
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`
}

/** The local date and time with its offset, like 2026-12-12T02:30:00+05:00. */
export function localIso(d = new Date()) {
  const t = d instanceof Date ? d : new Date(d)
  const off = -t.getTimezoneOffset()
  const sign = off < 0 ? '-' : '+'
  const a = Math.abs(off)
  return `${localDate(t)}T${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}${sign}${p(Math.floor(a / 60))}:${p(a % 60)}`
}

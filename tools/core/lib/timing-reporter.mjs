// A node --test reporter that writes one JSON line per test file: { file, ms, tests, failed }. The runner adds it next to
// the normal output (tools/core/run-tests.mjs), so every run leaves a record of which files are slow.
// ms is the file's wall time: from the moment it leaves the queue to its last event, so a slow import or a slow before() counts too.
import path from 'node:path'

export default async function* timingReporter(source) {
  const files = new Map()
  const root = process.cwd()
  for await (const ev of source) {
    const file = ev.data?.file
    if (!file) continue
    const now = Date.now()
    const f = files.get(file) ?? { start: null, end: now, tests: 0, failed: 0 }
    // every file is enqueued at the start of the run; it starts when it is first taken off the queue
    if (f.start === null && ev.type === 'test:dequeue') f.start = now
    f.end = now
    if (ev.data.nesting === 0 && (ev.type === 'test:pass' || ev.type === 'test:fail')) {
      f.tests++
      if (ev.type === 'test:fail') f.failed++
      // a file's own time when it ran in one process: the longest top-level test is a floor
      f.longest = Math.max(f.longest ?? 0, ev.data.details?.duration_ms ?? 0)
    }
    files.set(file, f)
  }
  for (const [file, f] of files) {
    const ms = Math.round(Math.max(f.start === null ? 0 : f.end - f.start, f.longest ?? 0))
    yield JSON.stringify({ file: path.relative(root, file), ms, tests: f.tests, failed: f.failed }) + '\n'
  }
}

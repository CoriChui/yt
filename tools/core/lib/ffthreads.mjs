// The machine rule for heavy jobs. They run at utility priority (taskpolicy -c utility): the fast cores when they are
// free, the efficiency cores when the owner is busy. ffmpeg is capped at 8 threads so the fans stay down.

/** The thread cap every encode uses. */
export const FF_THREADS = 8

/** The taskpolicy clamp for heavy jobs. */
export const HEAVY_QOS = 'utility'

/** Puts `-threads 8` just before the output file, the last argument of an ffmpeg call that writes a file. */
export const capThreads = (args) => [...args.slice(0, -1), '-threads', String(FF_THREADS), args[args.length - 1]]

/** [cmd, args] for a heavy command: under taskpolicy at HEAVY_QOS on a Mac, as is elsewhere. */
export const heavyCmd = (cmd, args, platform = process.platform) => (platform === 'darwin' ? ['taskpolicy', ['-c', HEAVY_QOS, cmd, ...args]] : [cmd, args])

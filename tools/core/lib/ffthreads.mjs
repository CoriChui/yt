// The machine rule for every encode: cap ffmpeg at 6 threads so the fans stay quiet.

/** Puts `-threads 6` just before the output file, the last argument of an ffmpeg call that writes a file. */
export const capThreads = (args) => [...args.slice(0, -1), '-threads', '6', args[args.length - 1]]

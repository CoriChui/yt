// The clean app window: Chrome in app mode (no tabs, no address bar) with its own empty profile, so no
// tabs, bookmarks, extensions or history reach the camera. Chrome normally plays sound from a helper
// process that starts with the first sound, after OBS has looked for the app, and that capture
// recorded silence (2026-11-07). With AudioServiceOutOfProcess off the main process plays it, and the
// window capture records it, so no separate app-audio source is needed.

// Optional: debugPort adds --remote-debugging-port (an agent can drive the owned window; the clean
// profile keeps it away from the owner's browser), x and y place the window.
export function chromeArgs({ url, profile, width = 1280, height = 800, x = 80, y = 80, debugPort }) {
  return [
    `--app=${url}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=Translate,MediaRouter,AudioServiceOutOfProcess',
    '--disable-sync',
    '--disable-notifications', // no "allow notifications" prompt from the fresh profile
    `--window-size=${width},${height}`,
    `--window-position=${x},${y}`,
    ...(debugPort ? [`--remote-debugging-port=${debugPort}`] : []),
  ];
}

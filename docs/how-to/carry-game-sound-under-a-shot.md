# Carry the game's sound under a designed shot

A designed shot drawn over game footage (a Telestrator tag shot, a card piece with a clip) used to render silent, so the game's own sound dropped out under it. Now the render lays the footage's sound under the picture. No per-video script.

How it works (tools/motion/lib/hf-shot.mjs, `gameSound`, `muxSound`, `ensureGameSound`):

- A shot with a `video` prop ("file:...") gets that clip's sound, from the start of the clip, cut to the shot's length. The picture is copied, not encoded again. A `rate` prop keeps the pitch.
- A clip cut without sound (a marks-src clip made with no audio) names the source window instead: `"sound": { "file": "file:~/path/source.mp4", "from": 216.5 }`. `from` is seconds in that source.
- `"sound": false` keeps a shot silent on purpose.
- A scene that hands back its own `sound` (Focus) keeps it; that wins over the above.
- A render kept from before this ("current, kept") gets its sound laid under it on the next `yt motion render`, with no new render. The log line says "game sound added".
- A clip with no audio stream, and no `sound` window, stays silent.

Not covered: several clips in one shot (a Deck with video cards) carry no sound, since there is no single window to pick. Give such a shot a `sound` window.

Check: `ffprobe` the shot's mp4 for an audio stream. Test: tools/motion/test/game-sound.test.mjs.

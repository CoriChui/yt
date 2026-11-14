# Voice clone Implementation Plan

> For agentic workers: use superpowers:executing-plans (inline, chosen by the owner). Steps use checkbox syntax.

Goal: `yt voice clone read | revoice | mark` make and mark the owner's cloned voice, with no network call in tests.

Architecture: one vendor module (key from the Keychain at call time, an injectable fetch, the own-voice check), one module
for the read and the revoice (cache, reading, sidecar), one for the marks (sidecar lookup, unmarked beats) that lint also
uses. The CLI in `tools/voice/clone.mjs` is thin; every core function takes `fetch`, `secret` and `decode` so tests stub them.

Tech stack: node 22 (built-in fetch, FormData, Blob), ffmpeg for decoding, node:test.

Spec: workspace/features/voice-clone/spec.md

## Global Constraints

- No new dependencies: node's fetch, ffmpeg. Never while OBS records (read and revoice; `--dry-run` and mark are fine).
- No network calls in tests, and no API call while a cached result exists.
- The key is read with `keychainSecret` at call time, never printed, logged or written. No key: one line naming the service
  and account and `security add-generic-password -s <service> -a <account> -w` with no value in it.
- `voiceId` comes only from config, never a flag.
- The vendor may be named in code, config and the spec only. Plain words, no em-dashes, never the runtime vendor word.
- Config keys only under `voice.clone` (and the guard's heavyCommands value list).

## Review Focus

1. A line with a pronounce entry: the text sent is the spoken form, the sidecar keeps the written line (mark matches on it).
2. A vendor error (HTTP 401, 422): one line with the status and the first 200 characters of the body, never the key, and
   no half-written cache file.
3. `--beats` naming a beat with no voice line: one line naming it.
4. A cut edited after the read: mark matches on the line text, so an edited line is no longer counted as cloned.
5. voice.file pointing at the booth reading (`voice-assembled.loud.wav`): its sidecar has no `clone` marker, nothing is cloned.

---

### Task 1: config, the key and the vendor client

Files:
- Modify: `config/defaults.json` (voice.clone), `schema/video.schema.json` (voice.clone), `tools/core/lib/keychain.mjs`
- Create: `tools/voice/lib/clone-vendor.mjs`
- Test: `tools/voice/test/clone-vendor.test.mjs`

Interfaces:
- Produces: `cloneConfig(config) -> { vendor, voiceId, keychain: {service, account}, read: {model, settings}, revoice: {model, settings}, cache, format }`
  (cache expanded); `keyMissingMessage({service, account}) -> string`; `vendorClient({ keychain, fetch = globalThis.fetch, secret = keychainSecret }) -> { voice(id), speak(id, body, format), revoice(id, wavBuffer, {model, settings}, format) }`
  (speak and revoice resolve to a Buffer; the key is read on the first call and kept in a closure only);
  `checkOwnVoice(client, voiceId) -> Promise<{ name, category }>` (throws a plain Error).

Values: vendor "elevenlabs", voiceId null, keychain { service "elevenlabs-api-key", account null }. Episode 1 reads its item
with `-s` only, so the account is unknown; `keychainSecret` learns to leave out `-a` when the account is null (one test).
read { model "eleven_v4", settings { stability 0.45, similarity_boost 0.8, style 0.3, use_speaker_boost true } },
revoice { model "eleven_multilingual_sts_v2", settings { stability 0.65, similarity_boost 0.55, style 0, use_speaker_boost false } },
cache "~/Library/Caches/yt/voice/clone", format "wav_48000". Endpoints: GET /v1/voices/{id}; POST /v1/text-to-speech/{id}?output_format=;
POST /v1/voice-changer/{id}?output_format= (multipart: audio, model_id, voice_settings as a JSON string, remove_background_noise false).

- [ ] Tests: defaults carry the values above; `keyMissingMessage` names service and account and the command, holds no secret;
  a secret stub that throws gives that message; speak sends the JSON body with header xi-api-key = the stub's value and
  the URL with the voice id and format; a non-200 reply throws `HTTP 422: <body start>` without the key; checkOwnVoice
  refuses category "premade" (and anything but "cloned" or "professional"), naming the category; a null voiceId is refused
  with the config key to set.
- [ ] Run, see red; write the module; run `npm test`, green; commit.

### Task 2: yt voice clone read

Files:
- Create: `tools/voice/lib/clone.mjs`, `tools/voice/clone.mjs`
- Modify: `tools/voice/voice.mjs` (route `clone`, usage line)
- Test: `tools/voice/test/clone-read.test.mjs`

Interfaces:
- Consumes: Task 1; `boothLines` (lines.n, beat, label, text); `writeWav` from lib/assemble.mjs.
- Produces: `parseBeats(spec) -> Set<number>` ("3,7-9"); `spokenText(text, pron) -> string`;
  `readItems({ lines, cfg, voiceId, pron }) -> [{ line, body, key, file }]` (key: sha1 of [voiceId, body] hex 16, file in cfg.cache);
  `runRead({ lines, cfg, voiceId, pron, only, outDir, dryRun, client, decode, gapSec, log }) -> Promise<{ made, cached, chars, wrote, missing }>`;
  `sidecarFor(voiceFile) -> path` (the stem before the first dot plus `.json`).
- Reading: each cached line trimmed of the model's silence (-50 dB, 30 ms kept before, 80 ms after), lines in script order
  with `voice.assemble.gapSec` between them, to `<output>/audio/voice-clone.wav` and `voice-clone.json`
  `{ clone: true, mode: "read", lines: [{ n, beat, label, line, file, start, end }] }`.
- A line that fails with its neighbours as context is tried once without them (as episode 1).
- [ ] Tests: the body (text, model_id, voice_settings, previous_text, next_text), the spoken form from pronounce, the cache key
  and file; a first run makes N calls plus one voice check, a second run zero calls; `--dry-run` counts make, cached and
  characters with zero calls; `--beats` makes only those, and the reading is not written while a line is missing; the
  sidecar fields; parseBeats ranges and a bad spec.
- [ ] Red, code, green, commit.

### Task 3: yt voice clone revoice

Files: `tools/voice/lib/clone.mjs` (add), `tools/voice/clone.mjs` (add), test `tools/voice/test/clone-revoice.test.mjs`.

Interfaces:
- Produces: `fitPiece(orig: Float32Array, got: Float32Array, rate) -> Float32Array` (lined up by the 10 ms loudness curve over
  lags of -100 to 100 ms, cut or padded to orig's length, brought to orig's level by the 90th percentile of 50 ms RMS,
  10 ms fades); `runRevoice({ samples, pieces, booth, cfg, voiceId, outDir, dryRun, client, decode, log })`.
- Pieces come from `voice-assembled.json` (at, sec, lines); a piece under 0.3 s or silent is skipped. The cache key is sha1
  of the 16-bit piece bytes plus [voiceId, model, settings]. Output `voice-revoiced.wav` as long as the input, silent
  outside the pieces, sidecar `voice-revoiced.json` (clone: true, mode "revoice", one entry per line with its piece's start and end).
- [ ] Tests: on a tone track whose stub reply is the tone 20 ms late and 6 dB quieter, each piece keeps its start, its length
  and its level within 0.5 dB; the multipart call carries the model and settings; a second run zero calls; dry run counts.
- [ ] Red, code, green, commit.

### Task 4: marks and lint

Files: `tools/voice/lib/clone-mark.mjs`, `tools/voice/clone.mjs` (mark), `tools/roughcut/lib/lint.mjs`,
`tools/roughcut/cut.mjs` (pass root), tests `tools/voice/test/clone-mark.test.mjs`, `tools/roughcut/test/lint-clone.test.mjs`,
draft-voice test.

Interfaces:
- Produces: `SYNTHETIC_CLONE = "a line in the owner's cloned voice"`; `clonedLines({ config, root }) -> string[]` (lines of
  the sidecar of voice.file when it has `clone: true`, else []); `unmarkedCloned(raw, lines) -> number[]` (beat indexes);
  `markCloned(raw, idx) -> raw copy`; `cloneMarkProblems(raw, { lines, vendorNames, where }) -> string[]`.
- lint takes `root` and `cloned` (undefined reads from disk) and adds cloneMarkProblems to problems (no waiver path).
- [ ] Tests: lists only unmarked cloned beats; --write adds only those; lint errors on a missing mark and on a synthetic text
  naming a vendor word (case-insensitive, whole word); the booth sidecar (no clone marker) counts nothing;
  `draftVoiceProblems` is empty for voice-clone.wav and voice-revoiced.loud.wav.
- [ ] Red, code, green, commit.

### Task 5: guard, docs

Files: `config/defaults.json` (guard.heavyCommands value), `docs/how-to/clone-the-voice.md`, `commands/voiceover.md`,
`workspace/features/yt-foundation/spec.md`, test in clone-read.test.mjs for the heavy pattern.

- [ ] Test: `yt voice clone read` and `yt voice clone revoice x.wav` are heavy; with `--dry-run`, and `yt voice clone mark`, are not.
- [ ] Red, add the pattern, write the docs, green, commit.

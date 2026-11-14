# Spec: the owner's cloned voice

Status: approved by the owner on 2026-11-15 ("approve"), with the recommended answer to every open question.

## Intent

W11 of the yt audio fold-in (`nes-rebuild/workspace/features/yt-audio/plan.md`). D1 (2026-11-14), the owner: "can you clone".
A clone of the owner's own voice may reach a final cut. Only the owner's voice; never a stock voice or anyone else's. Episode 1:
"Keep it my cloned voice, don't change the text."

On 2026-11-15 the owner dropped AI-use disclosure for the whole channel. A line in the cloned voice is realistic AI media, so
its beat carries `synthetic: "<what>"` in the cut list, the packaging check warns to tick YouTube's "Altered or synthetic
content" box, and errors if `upload.json`'s synthetic answer is "no" (AGENTS.md, Disclosure). The plan's options a and b about
spoken disclosure are superseded.

Episode 1 did this with `nes-rebuild/tools/voice/tts.py` (reads the script, neighbours as context, cached) and `sts.py`
(re-voices the owner's takes line by line, keeping timing and level). yt ports both, in node.

## Goals

1. **`yt voice clone read [cut.json] [--beats 3,7-9]`**: text to speech of the voice lines in the owner's clone, one file per
   line with its neighbours sent as context so the reading flows, cached in `voice.clone.cache` by text, voice, model and
   settings. Then one reading in script order to `<output>/audio/voice-clone.wav` with a sidecar `voice-clone.json`
   (beat label, line, cached file, start and end). The usual chain follows: loudness, transcribe, script-check, retime.
2. **`yt voice clone revoice [file]`**: speech to speech on the assembled booth reading (default
   `<output>/audio/voice-assembled.wav`), line by line from assemble's spans, lined up by the loudness curve, trimmed to the
   original length and level, 10 ms fades, silence between lines (as `sts.py`). Same cache and sidecar, `voice-revoiced.wav`.
3. **`--dry-run`** on both: lines to make, lines cached, characters to send. Nothing leaves the machine.
4. **Config** `voice.clone` in `config/defaults.json`, each value with a why: `vendor` ("elevenlabs"), `voiceId` (null; set
   once in the foundation's user config), `keychain` ({ service, account }), `read` and `revoice` ({ model, settings }, from
   episode 1's scripts: read stability 0.45, similarity 0.8, style 0.3; revoice 0.65, 0.55, 0), `cache`
   ("~/Library/Caches/yt/voice/clone"), `format` ("wav_48000").
5. **The key** is read with `keychainSecret` (`tools/core/lib/keychain.mjs`) at call time, never printed or written. No key:
   one line naming the service and account and the `security add-generic-password` command with no value in it.
6. **Only the owner's voice.** Before the first call the tool reads the voice's record from the vendor; a stock voice
   (category "premade") is refused. `voiceId` comes only from config, never a flag.
7. **Marking.** `yt voice clone mark [cut.json] [--write]` lists every beat whose line the sidecar of `voice.file` names and
   that has no `synthetic`; `--write` adds `synthetic: "a line in the owner's cloned voice"`. Lint (`tools/roughcut/lib/lint.mjs`)
   makes a missing mark an error that cannot be waived, and flags a `synthetic` text that names a word in
   `packaging.vendorNames`.
8. **Not a draft.** Clone files never use the `draft-` names, so `draftVoiceProblems` passes them. The booth's local guide
   voice stays a draft and never reaches a final.
9. **Docs**: `docs/how-to/clone-the-voice.md`; the cloned path as a branch in `commands/voiceover.md`; the "synthetic voices"
   non-goal in `workspace/features/yt-foundation/spec.md` gets a dated note pointing at D1.

## Anti-goals

- Any voice but the owner's clone. Changing the owner's text. The vendor's name on screen, in captions or in packaging.
- Network calls in tests, or an API call while a cached result exists.
- Spoken or written AI-use disclosure.

## Tests

- Read and revoice with an injected fetch and keychain: the body sent, the cache key, a second run with zero calls.
- No key: the error names service and account and holds no secret. A "premade" voice is refused.
- Revoice keeps each line's start, length and level within 0.5 dB on a test tone track.
- Mark: lists unmarked cloned beats, `--write` adds only those, lint errors on a missing mark and on a vendor word.
- `draftVoiceProblems` is empty for `voice-clone.wav`.

## Constraints

- No new dependencies: node's fetch, ffmpeg. Never while OBS records.
- The vendor may be named in code, config and this spec only. Plain words, no em-dashes, never the runtime vendor word.

## Open questions for the owner

1. The API key: reuse the Keychain item episode 1 uses (`elevenlabs-api-key`) or add a new `yt-elevenlabs` one? Recommended:
   reuse it. One key, one place, and config names it.
2. Who writes `synthetic` on cloned beats? Recommended: `yt voice clone mark --write` on your yes, and lint blocks a build
   that misses one.
3. Should the booth's guide reading switch to your clone? Recommended: no. A guide in your own voice could be taken for a take,
   and the local guide costs nothing.

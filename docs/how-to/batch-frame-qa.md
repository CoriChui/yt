# Check frames in bulk with a batch job (off by default)

Use this only when reading every frame in process is too slow or too costly. It sends frames to an outside reader and costs money per frame, so it is off until you turn it on. The default checks (OCR and the look rules in `yt cut qa`) stay as they are.

Turn it on in `video.json`:

```
"qa": { "batch": { "enabled": true, "adapter": "/path/to/your-adapter.mjs", "keychain": "<keychain service name>" } }
```

Three steps, each its own command.

```
yt cut qa-batch write     # cuts the frames, writes <output>/qa/batch/requests.jsonl. No key, nothing sent.
yt cut qa-batch submit    # hands the requests to your adapter
yt cut qa-batch fetch     # later: asks your adapter for the answers (writes results.jsonl)
yt cut qa-batch read      # joins answers and requests, lists findings by beat and timeline time
```

`write` takes `qa.batch.lookFrames` (4) frames of each designed beat for the look question, and one frame every `audio.pictureSync.ocrStepSec` for the text question. It stops past `qa.batch.maxFrames` (400).

## The adapter

None ships. You write one for the reader you use. It is a module with two functions:

- `submit({ requests, dir, config, getKey })`: send the requests, keep the job id.
- `fetch({ dir, config, getKey })`: write `results.jsonl`, one `{ "id", "text" }` a line.

`getKey()` reads the key from the macOS Keychain, under the service in `qa.batch.keychain`, when the adapter calls it. The framework never prints, logs or writes the key and never calls `getKey` itself. Do the same in the adapter.

## What the answers mean

- A look answer starts with PASS or FAIL and one short reason. A FAIL is a finding. An answer that is neither is a finding too.
- A text answer is the text read in the frame, one line per row.
- A request with no answer is a finding. A missing answer is never a pass.

`read` also writes `<output>/qa/batch/results.json`. Findings are not QA flags: they are a list to check by eye at their timeline times.

## A helper's report

The same holds for a helper that looked at frames. "All correct" with no frame named for each beat counts as not checked: send it back for the frame per beat.

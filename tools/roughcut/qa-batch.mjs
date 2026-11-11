// yt cut qa-batch write|submit|fetch|read [cut.json]    bulk frame QA as a batch job. OFF by default: see lib/qa-batch.mjs.
//   write   cut the frames of the designed beats and write the requests (needs no key, sends nothing)
//   submit  hand the requests to the adapter in qa.batch.adapter (reads a Keychain key only inside that adapter)
//   fetch   ask the adapter for finished answers (writes results.jsonl)
//   read    join the answers with the requests and list the findings by beat and timeline time
import fs from 'node:fs';

import { isRecording } from '../../hooks/lib/context.mjs';
import { readCut } from './lib/cut.mjs';
import { batchDir, fetchResults, planRequests, readResults, requireEnabled, submit, writeRequests } from './lib/qa-batch.mjs';
import { cutStampOf } from './lib/stamp.mjs';
import { findPreview, reviewBeats } from './review.mjs';

/** Runs one step. Returns false when it refused or failed. */
export async function runBatch(ctx, args = []) {
  const step = args[0];
  const { config, raw, root, file } = ctx;
  const dir = batchDir(config);
  try {
    requireEnabled(config);
    if (step === 'write') {
      if (isRecording(config, root)) throw new Error('OBS is recording; this cuts frames with ffmpeg and would make the recording stutter. Run it after yt rec stop.');
      const preview = findPreview(ctx);
      if (!preview) throw new Error('no preview of the cut yet: run yt build');
      const beats = reviewBeats(raw, readCut(raw, { config })).map((b, i) => ({ ...b, start: b.pStart, designed: raw.beats[i]?.type === 'graphic' }));
      const B = config.qa.batch;
      const plan = planRequests(beats, { look: B.lookFrames, textStep: config.audio?.pictureSync?.ocrStepSec ?? 0.5, max: B.maxFrames });
      const r = writeRequests(plan, { previewFile: preview, dir, cutHash: cutStampOf({ raw, file, root }) });
      console.log(`yt cut qa-batch: ${r.count} requests in ${r.file}\n  nothing was sent. Next: yt cut qa-batch submit`);
    } else if (step === 'submit') {
      const job = await submit({ config, dir });
      console.log(`yt cut qa-batch: submitted${job ? ` (${typeof job === 'string' ? job : JSON.stringify(job)})` : ''}. Later: yt cut qa-batch fetch, then read`);
    } else if (step === 'fetch') {
      await fetchResults({ config, dir });
      console.log('yt cut qa-batch: answers fetched. Next: yt cut qa-batch read');
    } else if (step === 'read') {
      if (!fs.existsSync(dir)) throw new Error('no batch yet: run yt cut qa-batch write');
      const r = readResults(dir);
      const c = r.counts;
      console.log(`yt cut qa-batch: ${c.answered} of ${c.asked} answered, ${c.pass} pass, ${c.fail} fail, ${c.unclear} unclear, ${c.missing} missing`);
      for (const f of r.findings) console.log(`  ${f.where}: ${f.evidence}`);
      return r.findings.length === 0;
    } else throw new Error('usage: yt cut qa-batch write|submit|fetch|read [cut.json]');
    return true;
  } catch (e) {
    console.error(`yt cut qa-batch: ${e.message}`);
    return false;
  }
}

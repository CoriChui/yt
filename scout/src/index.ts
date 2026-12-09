import { channel } from './boot.js';
import { activeChannel, configFile, keychainNames } from './channel.js';
import cron from 'node-cron';
import { config, loadSecrets } from './config.js';
import { runCatchUp, runDigest, runPass, runWeekly } from './run.js';
import { seedChannels } from './yt/discovery.js';
import { recordUnits, projectUnitsToday } from './yt/api.js';
import { readFileSync } from 'node:fs';
import { runScout } from './session/scout.js';
import { addPitches } from './session/add.js';
import { addVerdict, undoVerdict, verdictUndoHint } from './session/verdicts.js';
import { importOutliers } from './session/outliers.js';
import { linkShipped } from './session/shipped.js';
import { findOutliers } from './session/finder.js';
import { runSweep } from './session/sweep.js';
import { packagingWins, winsReport } from './session/wins.js';
import { serveParent } from './yt/broker.js';
import { basename, dirname, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { authorize, keychainStore } from './yt/oauth.js';
import { ensureReachJob, syncOwnAnalytics, videoDetail } from './yt/analytics.js';
import { setState } from './db.js';
import { suggestFor } from './hooks/suggest.js';
import { searchRecent } from './yt/recent.js';
import { recordPick } from './idea/ledger.js';
import { compareIdeas, gatherIdea, scoreIdea } from './idea/run.js';
import { WAITING } from './idea/score.js';
import type { IdeaInput } from './idea/types.js';
import { writeBrief } from './idea/brief.js';
import { loadIdeaConfig } from './idea/config.js';
import { HOOK_UNTESTED, hookPicked } from './idea/rules.js';

const argv = channel.argv;
console.error(`scout: channel ${channel.id}`);
const has = (flag: string) => argv.includes(flag);
/** The arguments after a flag, up to the next flag. */
const after = (flag: string): string[] => {
  const rest = argv.slice(argv.indexOf(flag) + 1);
  const end = rest.findIndex((a) => a.startsWith('--'));
  return end === -1 ? rest : rest.slice(0, end);
};

/** A session command: prints one line and exits with code 1 on any error. */
async function command(fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}

async function session(): Promise<boolean> {
  const now = new Date();
  if (has('--scout') || has('--pack')) {
    await command(async () => {
      process.stdout.write(await runScout(now, has('--scout')));
    });
    return true;
  }
  if (has('--add-pitches')) {
    await command(() => {
      const [file] = after('--add-pitches');
      if (!file) throw new Error('usage: --add-pitches <file.json>');
      let input: unknown;
      try {
        input = JSON.parse(readFileSync(file, 'utf8'));
      } catch (e) {
        throw new Error(`cannot read ${file}: ${e instanceof Error ? e.message : String(e)}`);
      }
      for (const r of addPitches(input, now)) {
        const tail = r.id ? ` ${r.id.slice(0, 8)} rank ${r.rank}` : ` (${r.reason})`;
        console.log(`${r.status}: ${r.title}${tail}`);
      }
    });
    return true;
  }
  if (has('--import-outliers')) {
    await command(() => {
      const files = after('--import-outliers');
      if (!files.length) throw new Error('usage: --import-outliers <outliers.json>...');
      for (const file of files) {
        let input: unknown;
        try {
          input = JSON.parse(readFileSync(file, 'utf8'));
        } catch (e) {
          throw new Error(`cannot read ${file}: ${e instanceof Error ? e.message : String(e)}`);
        }
        const n = importOutliers(input, basename(dirname(resolve(file))), now);
        console.log(`imported ${n} outliers from ${file}`);
      }
    });
    return true;
  }
  if (has('--find-outliers')) {
    await command(async () => {
      const results = await findOutliers(after('--find-outliers'), now);
      for (const r of results) {
        if (r.error) console.log(`"${r.query}": failed (${r.error})`);
        else if (!r.count) console.log(`"${r.query}": no outliers, so this search can't back packaging`);
        else console.log(`"${r.query}": imported ${r.count} outliers from ${r.folder}`);
      }
      if (results.every((r) => r.error)) process.exitCode = 1;
    });
    return true;
  }
  if (has('--sweep')) {
    await command(async () => {
      const s = await runSweep(now, { fresh: has('--fresh') });
      console.log(`sweep ${s.status}: ${s.kept} breakouts from ${s.searches} searches, ${s.units} units${s.reason ? `; ${s.reason}` : ''}`);
      if (s.status === 'failed') process.exitCode = 1;
    });
    return true;
  }
  if (has('--api-broker')) {
    // Started by a hand run of `yt outliers`: answers its YouTube calls over IPC until it lets go.
    await command(() => serveParent());
    return true;
  }
  if (has('--shipped')) {
    await command(() => {
      const [id, video] = after('--shipped');
      if (!id || !video) throw new Error('usage: --shipped <pitch-id> <video id or link>');
      const p = linkShipped(id, video);
      console.log(`shipped: ${p.title} -> ${p.videoId}`);
    });
    return true;
  }
  if (has('--wins')) {
    await command(() => {
      const [days] = has('--days') ? after('--days') : [];
      if (has('--days') && !(Number(days) > 0)) throw new Error('usage: --wins [--days <n>] [--json]');
      const rows = packagingWins(now, { sinceDays: days ? Number(days) : undefined });
      process.stdout.write(has('--json') ? `${JSON.stringify(rows, null, 2)}\n` : winsReport(rows, now));
    });
    return true;
  }
  if (has('--video-detail')) {
    await command(async () => {
      const [id] = after('--video-detail');
      if (!id) throw new Error('usage: --video-detail <video-id>');
      console.log(JSON.stringify(await videoDetail(id, now), null, 2));
    });
    return true;
  }
  if (has('--auth-youtube')) {
    await command(async () => {
      // applyChannel put the channel's own id in the env: from its channel.env, or for agent-devlog the value already set.
      const token = await authorize(keychainStore(), (url) => {
        console.log(`Opening Google sign-in. If no browser opens, visit:\n${url}`);
        execFile('open', [url], () => {});
      }, { ownChannelId: config.ownChannelId, channelId: activeChannel().id, count: () => recordUnits('channels') });
      console.log(`signed in; the refresh token is in the login Keychain (${keychainNames().service})`);
      // A new sign-in may be another account or brand channel: look the job up again.
      setState('reach_job_id', null);
      console.log(`reach report job: ${await ensureReachJob(token)}`);
      // Pull once now, so the stored status (yt doctor, the morning pack) says connected without waiting for the next run.
      console.log(`analytics: ${await syncOwnAnalytics(now)}`);
    });
    return true;
  }
  if (has('--idea-gather')) {
    await command(async () => {
      const [file] = after('--idea-gather');
      if (!file) throw new Error('usage: --idea-gather <idea.json> [--cheap] (an absolute path)');
      let input: unknown;
      try {
        input = JSON.parse(readFileSync(file, 'utf8'));
      } catch (e) {
        throw new Error(`cannot read ${file}: ${e instanceof Error ? e.message : String(e)}`);
      }
      const e = await gatherIdea(input as IdeaInput, { now, cheap: has('--cheap') });
      for (const p of e.parts) console.log(`  ${p.label}: ${p.failed ? `${p.failed.startsWith(WAITING) ? '' : 'failed: '}${p.failed}` : p.score}`);
      console.log(`folder: ${e.dir}`);
    });
    return true;
  }
  if (has('--idea-brief')) {
    await command(() => {
      const [dir] = after('--idea-brief');
      if (!dir) throw new Error('usage: --idea-brief <idea folder>');
      console.log(`judge brief: ${writeBrief(resolve(dir), loadIdeaConfig())}`);
      console.log('give the scorer this brief and evidence.json; it writes judge.json with rulesApplied');
    });
    return true;
  }
  if (has('--idea-score')) {
    await command(() => {
      const [dir] = after('--idea-score');
      if (!dir) throw new Error('usage: --idea-score <idea folder> [--no-save]');
      const s = scoreIdea(dir, now, { save: !has('--no-save') });
      if (typeof s === 'string') throw new Error(s);
      const o = s.evidence.outlook;
      if (s.judge.stranger) console.log(`"${s.judge.stranger.line}"`);
      console.log(`${s.verdict.word}: ${s.judge.rulesOk ? `${s.total} of 100${s.partial ? ' (partial)' : ''}${s.capped ? ' (too thin, capped)' : ''}` : 'not scored'}. ${s.verdict.reason}`);
      if (o.views) console.log(`outlook: ${o.views.low} to ${o.views.high} views, ${o.subs?.low} to ${o.subs?.high} subscribers (rough) after 28 days`);
      for (const w of s.ruleWarnings ?? []) console.log(`warning ${w.rule}: ${w.message}`);
      if (!s.hookTested) console.log(`warning: ${HOOK_UNTESTED}`);
      console.log(s.saved);
      console.log(`report: ${dir}/report.html`);
    });
    return true;
  }
  if (has('--idea-compare')) {
    await command(() => {
      const dirs = after('--idea-compare');
      if (!dirs.length) throw new Error('usage: --idea-compare <idea folder>...');
      console.log(`compare: ${compareIdeas(dirs, now)}`);
    });
    return true;
  }
  if (has('--verdict')) {
    await command(() => {
      const [id, word, ...reason] = after('--verdict');
      if (!id || !word) throw new Error('usage: --verdict <pitch-id> <taken|skipped|liked> [reason]');
      const p = addVerdict(id, word, reason.join(' '), now);
      recordPick(p.id, word, now);
      console.log(`${word}: ${p.title}`);
      if (word === 'taken' && !hookPicked()) console.log(`warning: ${HOOK_UNTESTED}`);
      console.log(verdictUndoHint(p.id));
    });
    return true;
  }
  if (has('--verdict-undo')) {
    await command(() => {
      const [id] = after('--verdict-undo');
      if (!id) throw new Error('usage: --verdict-undo <pitch-id>');
      const { pitch, voided } = undoVerdict(id, now);
      if (voided.verdict === 'taken') recordPick(pitch.id, 'undo-taken', now);
      console.log(`undone: ${voided.verdict} on ${pitch.title} (${voided.at})`);
    });
    return true;
  }
  if (has('--suggest')) {
    await command(async () => {
      const topic = after('--suggest').join(' ');
      if (!topic) throw new Error('usage: --suggest <topic>');
      const list = await suggestFor(topic, now);
      console.log(list.length
        ? `${list.map((s) => `- q:${s}`).join('\n')}\nsaved: cite any of these as evidence`
        : 'no suggestions (or the endpoint did not answer)');
    });
    return true;
  }
  if (has('--made')) {
    await command(async () => {
      const topic = after('--made').join(' ');
      if (!topic) throw new Error('usage: --made <topic>');
      const hits = await searchRecent(topic, now);
      console.log(hits.length
        ? hits.map((h) => `- ${h.views.toLocaleString('en-US')} views · ${h.channel}: ${h.title} · ${h.url}`).join('\n')
        : 'nothing in the last 30 days');
      console.log(`YouTube units today ${projectUnitsToday()}`);
    });
    return true;
  }
  return false;
}

let busy = false;
/** One job at a time: a slow pass must not overlap the next tick. */
async function exclusive(name: string, fn: () => Promise<unknown>): Promise<void> {
  if (busy) {
    console.log(`[scheduler] ${name} skipped, previous job still running`);
    return;
  }
  busy = true;
  const t0 = Date.now();
  try {
    await fn();
  } catch (e) {
    console.error(`[scheduler] ${name} failed: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    busy = false;
    console.log(`[scheduler] ${name} done in ${((Date.now() - t0) / 1000).toFixed(1)}s, YouTube units today ${projectUnitsToday()}`);
  }
}

async function main(): Promise<void> {
  loadSecrets();
  if (await session()) return;
  console.log(`video-idea-scout · tz ${config.tz} · telegram ${config.dryRun ? 'dry run' : 'live'}`);
  if (!config.ytKey) console.warn('no YouTube API key (Keychain item youtube-api-key): YouTube collectors will fail');

  if (has('--seed-channels')) {
    const n = await seedChannels(configFile('channels'), { force: has('--force') });
    console.log(`wrote ${n} channels to ${configFile('channels')} (YouTube units today ${projectUnitsToday()})`);
    return;
  }
  if (has('--once')) return exclusive('pass', () => runPass());
  if (has('--digest-once')) return exclusive('digest', () => runDigest());
  if (has('--weekly-once')) return exclusive('weekly', () => runWeekly());

  const opts = { timezone: config.tz };
  cron.schedule('0 */3 * * *', () => void exclusive('pass', () => runPass()), opts);
  cron.schedule('0 8 * * *', () => void exclusive('catch-up', () => runCatchUp()), opts);
  cron.schedule('0 10 * * 0', () => void exclusive('catch-up', () => runCatchUp()), opts);
  cron.schedule('*/15 * * * *', () => void exclusive('catch-up', () => runCatchUp()), opts);
  console.log('scheduler running: pass every 3h, digest 08:00, weekly Sunday 10:00, catch-up every 15 min');
  await exclusive('catch-up', () => runCatchUp());
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

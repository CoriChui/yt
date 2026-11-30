// The bucket, through rclone. The key comes from the Keychain and goes only into the rclone child's environment; the
// endpoint and the bucket's name come from ~/.config/yt/archive.json. Nothing rclone prints is shown with any of them in it.
// Object keys are paths relative to the home folder.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { keychainSecret } from '../../core/lib/keychain.mjs'

const REMOTE = 'ytarchive'
const SERVICE = 'r2-video-archive'
const TRIES = 3

export function settings(home) {
  const file = path.join(home, '.config', 'yt', 'archive.json')
  let s
  try { s = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { throw new Error('no bucket settings: ~/.config/yt/archive.json with {"endpoint": "https://...", "bucket": "..."}') }
  if (!/^https:\/\/[A-Za-z0-9.-]+\/?$/.test(s.endpoint ?? '')) throw new Error('~/.config/yt/archive.json: endpoint is not an https address')
  if (!/^[a-z0-9][a-z0-9.-]{1,62}$/.test(s.bucket ?? '')) throw new Error('~/.config/yt/archive.json: bucket is not a bucket name')
  return { endpoint: s.endpoint, bucket: s.bucket, service: s.service ?? SERVICE }
}

/** The access key id is the Keychain item's account, the secret its password. */
export function credentials(service = SERVICE, exec = execFileSync) {
  let text = ''
  try {
    text = String(exec('security', ['find-generic-password', '-s', service], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
  } catch {
    throw new Error(`no bucket key in the Keychain (service ${service})`)
  }
  const id = /"acct"<blob>="([^"\n]+)"/.exec(text)?.[1]
  if (!id) throw new Error(`the Keychain item ${service} has no account (the access key id)`)
  return { id, secret: keychainSecret({ service, account: id }, exec) }
}

export function rcloneEnv({ endpoint, id, secret }, env = process.env) {
  const p = `RCLONE_CONFIG_${REMOTE.toUpperCase()}_`
  const own = Object.fromEntries(Object.entries(env).filter(([k]) => !k.startsWith('RCLONE_')))
  return { ...own, RCLONE_CONFIG: '/dev/null', [`${p}TYPE`]: 's3', [`${p}PROVIDER`]: 'Cloudflare', [`${p}ACCESS_KEY_ID`]: id, [`${p}SECRET_ACCESS_KEY`]: secret, [`${p}ENDPOINT`]: endpoint, [`${p}REGION`]: 'auto', [`${p}NO_CHECK_BUCKET`]: 'true' }
}

/** Replaces the key, the secret, the endpoint and the bucket's name in a line of rclone's output. */
export function scrub(text, { endpoint, id, secret, bucket }) {
  let out = String(text)
  for (const s of [secret, id, new URL(endpoint).host, new URL(endpoint).host.split('.')[0], bucket]) if (s) out = out.split(s).join('***')
  return out
}

/** openBucket({ home }) -> { push(paths), pull(paths), list(paths), read(path) }, all async. */
export function openBucket({ home, env = process.env, log = () => {}, tries = TRIES, waitMs = 5000, exec = execFileSync, stopWhen = () => null, pollMs = 15000 } = {}) {
  const s = settings(home)
  const key = { ...credentials(s.service, exec), endpoint: s.endpoint, bucket: s.bucket }
  const remote = `${REMOTE}:${s.bucket}`

  const once = (args, show) => new Promise((resolve, reject) => {
    const child = spawn('taskpolicy', ['-c', 'utility', 'rclone', ...args], { env: rcloneEnv(key, env), stdio: ['ignore', 'pipe', 'pipe'] })
    const out = []
    let err = ''
    let part = ''
    let stop = null
    const watch = setInterval(() => { stop = stopWhen(); if (stop) child.kill() }, pollMs)
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (d) => {
      err = (err + d).slice(-20000)
      const lines = (part + d).split('\n')
      part = lines.pop()
      if (show) for (const l of lines) if (l.trim()) log(scrub(l, key))
    })
    child.on('error', () => { clearInterval(watch); reject(new Error('taskpolicy did not start, so rclone could not run')) })
    child.on('close', (code) => {
      clearInterval(watch)
      if (stop) return reject(new Error(stop))
      if (code === 127) return reject(new Error('rclone did not start (brew install rclone)'))
      return (code === 0 ? resolve(Buffer.concat(out).toString('utf8')) : reject(Object.assign(new Error(`rclone ${args[0]} failed: ${scrub(err.trim().split('\n').slice(-4).join(' | '), key) || `exit ${code}`}`), { code })))
    })
  })
  const run = async (args, show = false) => {
    for (let i = 1; ; i++) {
      try { return await once(args, show) } catch (e) {
        if (i >= tries || e.code === undefined) throw e
        log(`${e.message}. Trying again (${i + 1} of ${tries}).`)
        await new Promise((r) => setTimeout(r, waitMs))
      }
    }
  }
  const withList = async (paths, go) => {
    for (const p of paths) if (/[\n\r]/.test(p) || path.isAbsolute(p) || p.split('/').includes('..')) throw new Error(`not an object path: ${JSON.stringify(p)}`)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-archive-'))
    try {
      const file = path.join(dir, 'files.txt')
      fs.writeFileSync(file, paths.map((p) => `${p}\n`).join(''))
      return await go(file)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
  const COPY = ['--no-traverse', '--transfers', '4', '--checkers', '8', '--retries', '3', '--low-level-retries', '20', '--stats', '30s', '--stats-one-line', '--stats-log-level', 'NOTICE']

  return {
    /** Uploads the files, over whatever is there. */
    async push(paths) {
      if (paths.length) await withList(paths, (f) => run(['copy', home, remote, '--files-from-raw', f, '--ignore-times', '--s3-chunk-size', '64M', ...COPY], true))
    },
    /** Copies one object to another key inside the bucket. */
    async copy(from, to) {
      for (const p of [from, to]) if (/[\n\r]/.test(p) || path.isAbsolute(p) || p.split('/').includes('..')) throw new Error(`not an object path: ${JSON.stringify(p)}`)
      await run(['copyto', `${remote}/${from}`, `${remote}/${to}`, '--ignore-times', '--retries', '3'])
    },
    /** Downloads the files that are not on the disk. A file on the disk is never written over. */
    async pull(paths) {
      if (paths.length) await withList(paths, (f) => run(['copy', remote, home, '--files-from-raw', f, '--ignore-existing', ...COPY], true))
    },
    /** A Map of path -> { size, md5 } for the objects that are there; md5 is null when the bucket knows none. */
    async list(paths) {
      if (!paths.length) return new Map()
      const text = await withList(paths, (f) => run(['lsjson', remote, '-R', '--files-only', '--hash', '--hash-type', 'md5', '--no-mimetype', '--no-modtime', '--checkers', '16', '--files-from-raw', f]))
      const asked = new Set(paths)
      return new Map(JSON.parse(text || '[]').filter((o) => asked.has(o.Path)).map((o) => [o.Path, { size: o.Size, md5: /^[0-9a-f]{32}$/.test(o.Hashes?.md5 ?? '') ? o.Hashes.md5 : null }]))
    },
    /** The text of one object, or null when it is not there. */
    async read(p) {
      if (!(await this.list([p])).has(p)) return null
      return run(['cat', `${remote}/${p}`])
    },
  }
}

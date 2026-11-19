// Takes secrets and private words out of a bug report's text before it is written.
// It reuses the cast redactor's matchers (token shapes, the machine's identity, the video's redact-terms),
// the final-scan path and model-name patterns, and the owner's private words.
import os from 'node:os'

import { builtinMatchers } from '../../cast/lib/redact.mjs'
import { leakKey } from '../../roughcut/lib/leak-words.mjs'
import { textPatterns } from '../../roughcut/lib/qa-leaks.mjs'

export const MARK = '[removed]'

function machineEnv() {
  let username = ''
  try { username = os.userInfo().username } catch {}
  return { username, home: os.homedir(), uid: process.getuid?.() ?? null }
}

// a private word as it is kept (folded, spaces between words) turned into a pattern that also matches "zebra-cake" or "Zebra  Cake"
function wordRe(word) {
  const key = leakKey(word)
  if (!key) return null
  const parts = key.split(' ').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(`(?<![\\p{L}\\p{N}])${parts.join('[^\\p{L}\\p{N}]+')}(?![\\p{L}\\p{N}])`, 'giu')
}

/**
 * The text with every match replaced by [removed].
 * privacy: the owner's private words. config: the merged config (privacy, packaging.vendorNames).
 * matchers: extra redactor matchers (the video's terms, the full machine identity). env: { username, home, uid } for tests.
 */
export function scrubText(text, { privacy = [], config = {}, matchers = [], env = machineEnv() } = {}) {
  let s = String(text ?? '')
  const mine = builtinMatchers({ user: env.username, home: env.home })
  for (const { re, accept } of [...matchers, ...mine]) {
    const g = new RegExp(re.source, re.flags.includes('d') ? re.flags : `${re.flags}d`)
    const hits = []
    for (const m of s.matchAll(g)) {
      if (!m[0].length) continue
      const [a, b] = m.indices?.[1] ?? [m.index, m.index + m[0].length]
      if (b <= a) continue
      if (accept && !accept(s.slice(a, b), s[b], { prefix: s.slice(m.index, a), before: s[m.index - 1] ?? '' })) continue
      hits.push([a, b])
    }
    for (const [a, b] of hits.reverse()) s = s.slice(0, a) + MARK + s.slice(b)
  }
  for (const { re } of textPatterns(config, env, { withVendor: true })) s = s.replace(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`), MARK)
  for (const w of privacy) {
    const re = wordRe(w)
    if (re) s = s.replace(re, MARK)
  }
  return s.replace(/(\[removed\])(?:[ \t]*\[removed\])+/g, MARK)
}

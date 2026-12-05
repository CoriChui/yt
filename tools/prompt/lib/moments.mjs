// The key poses a pose sheet needs, read from a shot's text in scenario.md with fixed rules (no model call).
// pose-tracer method step 1: every moment a hand meets, grips, moves or lets go of a prop, and every change of a prop's state,
// is its own pose, so no second sheet is needed later. A scenario line names the action ("0.8 scoops soil from the pot into it
// with the spoon"); the rules spell out the poses inside it (take the spoon, dig, lift out, tip into the cup) and the ones the
// line leaves unsaid (the spoon laid down before the same glove presses the bean in).
//
// A pose is { at, kind, text }: kind is grip, move, contact, release, state, look or pose.

const SURFACES = ['sill', 'floor', 'table', 'counter', 'shelf', 'ledge', 'desk', 'ground', 'worktop', 'bench']
const SKIP = /\b(murmur|chime|ting|plip|sound|silence|held to the cut|no new pose|picture only|hard cut)\b|["“”]/i
const SUBJECT = /^(?:(his|her|its|the|a|an|both|one)\s+)?((?:\w+'s\s+)?(?:gloves?|hands?|arms?|eyes?|fingers?|feet|foot|body|spout|arm))\b/i

const clean = (s) =>
  String(s)
    .replace(/\([^)]*\)/g, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\b(day-\d+|G\d+)\b/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;])/g, '$1')
    .replace(/\bthe\s+(?=\w)/g, 'the ')
    .trim()
    .replace(/[.,;]+$/, '')
const the = (np) => { const t = String(np).trim(); return /^(a|an|the|his|her|its|some)\s+/i.test(t) ? t.replace(/^\w+\s+/, 'the ') : `the ${t}` }
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const sentence = (s) => cap(s.trim().replace(/[.;,]+$/, '')) + '.'

/** the shot text cut at its times: [{ at, text }]; a time range "1.0-2.2" starts at 1.0. Text before the first time is at 0. */
export function clauses(text) {
  const parts = String(text).split(/(?<=[.;!?]["”]?)\s+(?=\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?\s)/)
  return parts
    .map((p) => {
      const m = /^(\d+(?:\.\d+)?)(?:-\d+(?:\.\d+)?)?\s+([\s\S]*)$/.exec(p.trim())
      return m ? { at: Number(m[1]), text: m[2] } : { at: 0, text: p.trim() }
    })
    .filter((c) => c.text && !/^none\.?$/i.test(c.text))
}

/** one clause cut into its actions: sentences, then ";", ", then" and "and" before a new subject or verb */
export function actions(text) {
  const out = []
  // quoted words (a murmur's line) go with their sentence, so a period inside quotes does not split it
  const sentences = clean(text).replace(/"[^"]*"|“[^”]*”/g, (q) => q.replace(/\./g, '․')).split(/(?<=\.)\s+/)
  for (const s of sentences) {
    for (const part of s.split(/;\s+|,\s+then\s+|\s+and\s+(?=(?:his|her|its|the|a|an|he|she|it)\s|(?:\w+s)\b)/i)) {
      const a = clean(part.replace(/․/g, '.'))
      if (a) out.push(a)
    }
  }
  return out
}

/** the first surface word in the shot's text ("the sill"), or null */
export function surfaceOf(text) {
  const m = new RegExp(`\\b(?:on|onto|along|across|to)\\s+(?:the\\s+)?(?:\\w+\\s+)?(${SURFACES.join('|')})\\b`, 'i').exec(String(text)) ?? new RegExp(`\\b(${SURFACES.join('|')})\\b`, 'i').exec(String(text))
  return m ? `the ${m[1].toLowerCase()}` : null
}

/** { subject, verb, rest } of an action: the subject words ("his gloves", "his eyes") and the first word after them */
function parse(a, prevSubject) {
  const m = SUBJECT.exec(a)
  let subject = null, rest = a
  if (m) { subject = m[0]; rest = a.slice(m[0].length).trim() }
  else if (/^(he|she|it)\b/i.test(a)) { subject = a.split(' ')[0]; rest = a.slice(subject.length).trim() }
  const [verb = '', ...tail] = rest.split(' ')
  return { subject: subject ?? prevSubject, own: !!subject, verb: verb.toLowerCase().replace(/[^a-z']/g, ''), rest: tail.join(' '), text: a }
}

const stem = (v) => v.replace(/(ies)$/, 'y').replace(/(sses|shes|ches|xes)$/, (m) => m.slice(0, -2)).replace(/([^s])s$/, '$1')

/**
 * The poses of one shot. text: the character's line of the shot; house: the house's line (props that move on their own);
 * name: the character's name. Returns [{ at, kind, text }] in time order.
 */
export function moments(text, { house = '', name = 'The character' } = {}) {
  const all = [...clauses(text).map((c) => ({ ...c, who: 'char' })), ...clauses(house).map((c) => ({ ...c, who: 'house' }))].sort((a, b) => a.at - b.at)
  const surface = surfaceOf(`${text} ${house}`)
  const poses = []
  let held = null, lastObj = null, content = null, prevSubject = null, houseSubject = null
  // "he" and "his" become the character's name, so every pose reads on its own
  const named = (t) => t.replace(/^(he|she)\b/i, name).replace(/^(his|her)\s+/i, `${name}'s `)
  const add = (at, kind, t) => poses.push({ at, kind, text: sentence(named(t)) })
  const releaseHeld = (at, why) => {
    if (!held) return
    add(at, 'release', `the glove that held ${held} lays it down flat on ${surface ?? 'the floor'}${lastObj ? ` beside ${lastObj}` : ''}, so it is free to ${why}`)
    held = null
  }
  for (const c of all) {
    prevSubject = null; houseSubject = null
    for (const a of actions(c.text)) {
      if (SKIP.test(a)) continue
      const p = parse(a, prevSubject)
      if (c.who === 'house') {
        // the house's subject is the noun phrase before its first verb ("the coffee machine's spout swings in")
        const w = a.split(' '), i = w.findIndex((x, j) => j > 0 && /^[a-z]+s$/.test(x) && !/'s$/.test(x) && !/^(his|its|this|is|was|has|does)$/.test(x))
        if (i > 0 && !/^(drips|swings|pours|rolls|slides|beeps)$/.test(w[0])) { houseSubject = w.slice(0, i).join(' '); p.subject = houseSubject; p.verb = w[i]; p.rest = w.slice(i + 1).join(' '); p.own = true }
        else if (houseSubject) { p.subject = houseSubject; p.verb = w[0].toLowerCase(); p.rest = w.slice(1).join(' ') }
      }
      prevSubject = p.subject
      const v = stem(p.verb), who = p.own ? p.subject : c.who === 'house' ? null : name
      const subj = (s) => (s ? s : name)
      const r = p.rest
      let m
      if (c.who === 'house') {
        if (v === 'drip' && (m = /^(.+?)\s+(?:on|onto|into)\s+(.+)$/.exec(r))) {
          add(c.at, 'state', `${p.subject ?? 'it'} drips ${m[1]} onto ${m[2]}: a few drops in the air between them`)
          add(c.at, 'state', `the drops land in ${the(m[2])}; it is wet`)
        } else add(c.at, 'move', a)
        continue
      }
      if (['set', 'put', 'place', 'stand'].includes(v) && (m = /^(.+?)\s+(?:on|onto|down on)\s+(.+)$/.exec(r))) {
        const obj = m[1], on = m[2]
        add(c.at, 'grip', `${subj(who)} hold ${obj} just above ${on}, the fingers wrapped round its sides`.replace(/^(\w+) hold/, '$1 holds'))
        add(c.at, 'release', `${the(obj)} stands on ${on}; the fingers open off it`)
        lastObj = the(obj)
      } else if (v === 'scoop' && (m = /^(.+?)\s+from\s+(.+?)(?:\s+into\s+(.+?))?(?:\s+with\s+(.+))?$/.exec(r))) {
        const stuff = m[1], src = m[2], dst = !m[3] || /^(it|them)$/i.test(m[3]) ? lastObj ?? 'the container' : m[3], tool = m[4] ? the(m[4]) : 'the scoop'
        add(c.at, 'grip', `one glove takes ${tool} in a fist`)
        add(c.at, 'contact', `${tool} digs into ${the(stuff)} in ${src}, its bowl in ${the(stuff)}`)
        add(c.at, 'move', `${tool} lifts out of ${src}, its bowl full of ${stuff}`)
        add(c.at, 'state', `${tool} tips ${the(stuff)} into ${the(dst)}; crumbs of ${stuff} fall in`)
        held = tool; content = { stuff: the(stuff), in: the(dst) }; lastObj = the(dst)
      } else if (['take', 'grab', 'pick'].includes(v)) {
        const obj = r.replace(/^up\s+/, '')
        add(c.at, 'grip', `one glove takes ${obj}`)
        held = the(obj.split(/\s+(?:from|off|out of)\s+/)[0])
      } else if (v === 'press' && (m = /^(.+?)\s+(in|into .+?|onto .+?|on .+?)?(?:\s+with\s+(.+))?$/.exec(`${r} `.trim()))) {
        releaseHeld(c.at, 'press')
        const where = m[2] === 'in' && content ? `into ${content.stuff} in ${content.in}` : m[2] ?? ''
        const finger = m[3] && /finger/.test(m[3]) ? 'one straight index finger, the other fingers curled under' : m[3] ?? 'the glove'
        add(c.at, 'contact', `one glove presses ${m[1]} ${where} with ${finger}`.replace(/\s+/g, ' '))
        add(c.at, 'state', `${the(m[1])} sits ${content ? `in ${content.stuff}` : 'where it was pressed'}; the finger lifts off`)
      } else if (v === 'pat') {
        releaseHeld(c.at, 'pat')
        const twice = /\btwice\b/.test(r), obj = r.replace(/\s*\btwice\b/, '')
        add(c.at, 'contact', `one glove pats ${obj} with flat fingertips${twice ? ', two small motion ticks above the fingers: it pats twice' : ''}`)
      } else if (v === 'rest') {
        releaseHeld(c.at, 'rest')
        add(c.at, 'release', `${subj(who)} rests flat ${r}`.replace(/^(.*?glove)s? rests/, '$1 rests'))
      } else if (v === 'reach' && (m = /^(.+?)\s+into\s+(.+?)(\s+to the elbow)?$/.exec(r))) {
        add(c.at, 'move', `${name} reaches ${m[1]} into ${m[2]}${m[3] ? ' up to the elbow: the forearm and glove are hidden inside, only the upper arm and a bent elbow show' : ''}`)
      } else if (v === 'feel') {
        add(c.at, 'move', `${name} feels around inside with the hidden glove, the upper arm shifted`)
      } else if (v === 'pull' && (m = /^(?:out\s+)?(.+?)(?:\s+out)?(?:,\s*(.+))?$/.exec(r))) {
        releaseHeld(c.at, 'pull')
        add(c.at, 'grip', `${name} pulls the arm back out: the glove pinches ${m[1]} between thumb and index finger${m[2] ? `, ${m[2]}` : ''}`)
        lastObj = the(m[1])
      } else if (v === 'flick' && (m = /^(.+?)\s+off(?:\s+with\s+(.+))?$/.exec(r))) {
        add(c.at, 'contact', `${name} flicks ${m[1]} off with ${m[2] ?? 'one finger'} of the other glove`)
        add(c.at, 'state', `${the(m[1])} is in the air just past the fingertip`)
      } else if (['tip', 'pour', 'drop'].includes(v) && (m = /^(.+?)\s+(?:into|onto|in|on)\s+(.+)$/.exec(r))) {
        add(c.at, 'move', `${subj(who)} holds ${m[1]} over ${m[2]}`)
        add(c.at, 'state', `${the(m[1])} ${v === 'drop' ? 'falls' : 'pours'} into ${m[2]}`)
      } else if (['lay', 'drop'].includes(v)) {
        add(c.at, 'release', a)
        held = null
      } else if (['lift', 'raise', 'lower', 'stop', 'hold', 'hand', 'give', 'push', 'tap', 'wipe', 'open', 'close', 'catch', 'throw', 'dig', 'plant'].includes(v)) {
        add(c.at, ['hold', 'catch'].includes(v) ? 'grip' : ['push', 'tap', 'wipe', 'dig'].includes(v) ? 'contact' : 'move', p.own ? a : `${name} ${a}`)
      } else if (/\b(eyes?|look|looks|glance|stare|blink|notice|notices|lookat)\b/i.test(a) || ['look', 'glance', 'stare', 'notice', 'widen', 'follow', 'go'].includes(v)) {
        add(c.at, 'look', p.own || /^(he|she)\b/i.test(a) ? a : p.subject ? `${p.subject} ${a}` : `${name} ${a}`)
      } else if (/^(a|an|the)\s/i.test(a) && !p.own) {
        add(c.at, 'state', a)
      } else {
        add(c.at, 'pose', p.own || /^(he|she)\b/i.test(a) ? a : /^[a-z]+s\b/.test(a) ? `${name} ${a}` : `${name}: ${a}`)
      }
    }
  }
  return poses
}

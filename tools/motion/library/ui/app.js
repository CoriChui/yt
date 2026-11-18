// The light table page. The catalog, saved recipes and saving come from the server (api/components, api/recipes).
// Generate, clashes and suggestions come from compose.mjs, the same module the CLI uses, so the copied prompt matches
// `yt motion prompt <recipe>` exactly. This file only draws and wires the page.
import { compose, clashesOf, suggest, SECTION_ORDER, CAT_LABEL, TARGETS, TARGET_LABEL } from './compose.mjs'
import { createPreviews } from './previews.js'
import { VIEWS, VIEW_LABEL, asView, matches as matchesFilter, viewCounts, addToStrip } from './filter.js'

const CODE = { style: 'STY', camera: 'CAM', lens: 'LNS', transition: 'TRN', animation: 'ANI', 'light-grade': 'LGT', type: 'TYP', sound: 'SND' }
const TARGET_ICON = { video: 'film', hyperframes: 'layers', still: 'image' }
const TARGET_SHORT = { video: 'Video', hyperframes: 'HyperFrames', still: 'Still' }
const STORE = 'yt-motion-library'

let ALL = []
let CATS = []
let byId = {}
let idx = {}
let recipes = []
let problems = { components: [], recipes: [] }

const state = {
  cats: new Set(),
  view: 'all', // the switch over the sheet: all, screen (scope screen or both) or scene (scope scene or both)
  q: '',
  selected: null,
  stack: [],
  target: 'video',
  length: 6,
  composed: null, // { result, error } for the strip as it stands
  printed: null, // the compose result shown in the print
  recipeName: '', // the name of the recipe the strip came from, if any
  justAdded: null, // the card whose add button shows its check for a moment
}

const $ = (s) => document.querySelector(s)
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const pad = (n) => String(n).padStart(2, '0')
const icon = (id, s = 16) => `<svg width="${s}" height="${s}" aria-hidden="true"><use href="#i-${id}"/></svg>`
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const stackComps = () => state.stack.map((id) => byId[id]).filter(Boolean)

const previews = createPreviews({ componentOf: (id) => byId[id] })

/* ---------- small conveniences kept in the browser (chips, target, length, the draft strip) ---------- */
function remember() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ cats: [...state.cats], view: state.view, target: state.target, length: state.length, stack: state.stack }))
  } catch {}
}
function recall() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || 'null')
    if (!s) return
    if (Array.isArray(s.cats)) s.cats.filter((c) => CATS.includes(c)).forEach((c) => state.cats.add(c))
    // an older page kept a Screen recording chip as screen: true
    state.view = asView(s.view ?? (s.screen === true ? 'screen' : 'all'))
    if (TARGETS.includes(s.target)) state.target = s.target
    if (Number.isInteger(s.length) && s.length >= 1 && s.length <= 600) state.length = s.length
    if (Array.isArray(s.stack)) state.stack = [...new Set(s.stack.filter((id) => byId[id]))]
  } catch {}
}

const canvas = (id) => `<canvas data-pv="${esc(id)}" aria-hidden="true"></canvas>`
const stage = (m) => `<span class="stage-wrap"><span class="stage">${canvas(m.id)}</span></span>`

const GREASE = `<svg class="grease" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M8 4 C 30 1.5, 70 2.5, 93 3.5 C 98.5 4, 98.8 9, 98.5 30 C 98 60, 99.5 84, 97 95 C 95 98.6, 70 98, 40 97.6 C 18 97.4, 4 98.4, 2.4 94 C 1.2 80, 1.6 40, 2 14 C 2.2 6, 5 3.6, 14 3.2"/></svg>`

/* ---------- chips and the contact sheet ---------- */
// the search and the switch narrow everything; the category chips then pick groups, and count under the first two
const matches = (m) => matchesFilter(m, { q: state.q, view: state.view })
function renderChips() {
  const visible = ALL.filter(matches)
  const count = (c) => visible.filter((m) => m.cat === c).length
  $('#chips').innerHTML =
    `<button class="chip" type="button" data-cat="" aria-pressed="${state.cats.size === 0}">All <span>${visible.length}</span></button>` +
    CATS.map((c) => `<button class="chip" type="button" data-cat="${c}" aria-pressed="${state.cats.has(c)}">${esc(CAT_LABEL[c] ?? c)} <span>${count(c)}</span></button>`).join('')
  renderViews()
  $('#totalCount').textContent = ALL.length
}
function renderViews() {
  const n = viewCounts(ALL, { q: state.q, cats: state.cats })
  $('#views').innerHTML = VIEWS.map((v) => `<label class="view"><input type="radio" name="view" value="${v}" ${v === state.view ? 'checked' : ''}>${esc(VIEW_LABEL[v])} <span>${n[v]}</span></label>`).join('')
}
function renderSheet() {
  const cats = state.cats.size ? CATS.filter((c) => state.cats.has(c)) : CATS
  const groups = cats.map((c) => [c, ALL.filter((m) => m.cat === c && matches(m))]).filter(([, l]) => l.length)
  const box = $('#sheetScroll')
  if (!groups.length) {
    box.innerHTML = `<div class="empty"><h2>Nothing on the table</h2><p>${state.q ? `No frame is called “${esc(state.q)}”. Try a shorter word${state.cats.size || state.view !== 'all' ? ', or show every frame' : ''}.` : state.view === 'screen' ? 'Nothing in these categories is tagged for screen recordings yet.' : state.view === 'scene' ? 'Every frame in these categories is made for screen recordings.' : 'No frames in these categories.'}</p><button class="btn-ghost" type="button" id="clearAll">Clear search and filters</button></div>`
    return
  }
  box.innerHTML = groups.map(([c, list]) => `
    <section class="group" aria-labelledby="g-${CODE[c] ?? c}">
      <div class="group-h"><h2 id="g-${CODE[c] ?? c}">${esc(CAT_LABEL[c] ?? c)}</h2><span>${pad(list.length)} frames</span></div>
      <ul class="frames" style="list-style:none;margin:0;padding:0">${list.map(frameHTML).join('')}</ul>
    </section>`).join('')
  syncMarks()
  previews.paint(box)
}
function frameHTML(m) {
  const n = idx[m.id]
  const marks = (m.house ? `<span class="stamp" title="Channel default">House</span>` : '') +
    (m.rule === 'warn' ? `<span title="Check the channel rules">${icon('warn', 14)}</span>` : '')
  return `<li class="frame play" draggable="true" data-id="${m.id}">
    <div class="film">
      <div class="rail"></div>
      <button class="frame-open" type="button" data-open="${m.id}" aria-keyshortcuts="A" aria-label="${esc(m.name)}, ${esc(CAT_LABEL[m.cat] ?? m.cat)}${m.rule === 'warn' ? ', check the channel rules' : ''}. Open in the loupe">${stage(m)}</button>
      <div class="edge" aria-hidden="true"><span>${pad(n)}</span><span>${CODE[m.cat] ?? ''}</span><span>${n}A</span></div>
      <div class="rail"></div>
    </div>
    <div class="cap"><span class="nm">${esc(m.name)}</span><span class="marks">${marks}</span></div>
    <button class="add" type="button" data-card-add="${m.id}"></button>
    ${GREASE}
  </li>`
}
function syncMarks() {
  document.querySelectorAll('.frame').forEach((el) => {
    const id = el.dataset.id, m = byId[id], pos = state.stack.indexOf(id)
    el.classList.toggle('is-sel', id === state.selected)
    el.querySelector('.frame-open').setAttribute('aria-current', id === state.selected ? 'true' : 'false')
    const b = el.querySelector('.add')
    const on = pos >= 0, fresh = on && id === state.justAdded
    b.dataset.on = on
    b.classList.toggle('just', fresh)
    b.setAttribute('aria-label', on ? `${m.name} is frame ${pos + 1} on the strip` : `Add ${m.name} to the strip`)
    b.innerHTML = on ? `${icon('check', 14)}<span>${fresh ? 'On strip' : pad(pos + 1)}</span>` : `${icon('plus', 14)}<span>Add</span>`
  })
}

/* ---------- loupe ---------- */
function renderLoupe() {
  const m = byId[state.selected]
  const el = $('#loupe')
  if (!m) {
    el.innerHTML = '<p class="none">Pick a frame to look at it up close.</p>'
    return
  }
  const n = idx[m.id], pos = state.stack.indexOf(m.id)
  const catList = ALL.filter((x) => x.cat === m.cat)
  const goes = (m.goes || []).filter((id) => byId[id])
  const clashes = Object.entries(m.clashes || {}).filter(([id]) => byId[id])
  const ruleNote = m.ruleNote || (m.rule === 'ok' ? 'Fits the channel rules as written.' : 'Check the channel rules before using it.')
  el.innerHTML = `
    <div class="loupe-head">
      <div class="lens play" tabindex="0" role="img" aria-label="Preview of ${esc(m.name)}">
        <div class="lens-film"><div class="rail"></div>${stage(m)}<div class="edge" aria-hidden="true"><span>${pad(n)}</span><span>${CODE[m.cat] ?? ''}</span><span>${n}A</span></div><div class="rail"></div></div>
      </div>
      <div class="loupe-meta">
        <span class="code">${esc(CAT_LABEL[m.cat] ?? m.cat)}<br>${pad(catList.indexOf(m) + 1)} of ${pad(catList.length)}</span>
        <span class="code fno" style="color:var(--fg-3);white-space:nowrap">Frame ${pad(n)} of ${pad(ALL.length)}</span>
        ${m.house ? '<span class="stamp">House default</span>' : ''}
      </div>
    </div>
    <h2 class="lname">${esc(m.name)}</h2>
    <p class="ldesc">${esc(m.desc)}</p>
    <button class="btn-add" type="button" data-toggle="${m.id}">${icon(pos >= 0 ? 'x' : 'plus', 15)}${pos >= 0 ? `In the strip as frame ${pos + 1}. Take it out` : 'Add to strip'}</button>
    <div class="lsec"><h3>Prompt piece</h3><p class="piece">${esc(m.piece)}</p></div>
    ${m.variants?.length ? `<div class="lsec"><h3>Variants</h3><p class="piece">${m.variants.map(esc).join(', ')}</p></div>` : ''}
    <div class="lsec"><h3>Numbers</h3>${m.numbers?.length ? `<ul class="nums">${m.numbers.map((x) => `<li><b>${esc(x.v)}</b><span>${x.tag === 'UNVERIFIED' ? '<i class="unv">Unverified</i> ' : ''}${esc(x.src)}</span></li>`).join('')}</ul>` : '<p class="none">No measured numbers on file yet.</p>'}</div>
    <div class="lsec"><h3>Examples</h3>${m.examples?.length ? `<ul class="exs">${m.examples.map((x) => `<li><b>${esc(x.label)}</b><span>${esc(x.ref)}</span></li>`).join('')}</ul>` : '<p class="none">No examples on file yet.</p>'}</div>
    <div class="lsec"><h3>Channel rule</h3><p class="rule ${m.rule === 'warn' ? 'warn' : ''}">${icon(m.rule === 'warn' ? 'warn' : 'ok', 15)}<span><small>${m.rule === 'warn' ? 'Check' : 'OK'}${m.house ? ', house default' : ''}</small>${esc(ruleNote)}</span></p></div>
    ${goes.length ? `<div class="lsec"><h3>Goes with</h3><div class="links">${goes.map((id) => `<button class="link" type="button" data-open="${id}">${esc(byId[id].name)}</button>`).join('')}</div></div>` : ''}
    ${clashes.length ? `<div class="lsec"><h3>Clashes with</h3>${clashes.map(([id, why]) => `<p class="clash-li">${icon('cross', 15)}<span><b>${esc(byId[id].name)}.</b> ${esc(why)}</span></p>`).join('')}</div>` : ''}
  `
  previews.paint(el)
}

/* ---------- strip ---------- */
function composeStrip() {
  if (!state.stack.length) return { result: null, error: 'Add a frame first' }
  try {
    return { result: compose({ components: stackComps(), target: state.target, lengthSec: state.length }), error: null }
  } catch (e) {
    return { result: null, error: cap(e.message) }
  }
}
function renderStrip(focusKey) {
  const comps = stackComps()
  const clashes = clashesOf(comps)
  const hot = new Set(clashes.flatMap((c) => [c.a, c.b]))
  const n = comps.length
  $('#slots').innerHTML = comps.map((m, i) => `<li class="slot play ${hot.has(m.id) ? 'clashing' : ''}" draggable="true" tabindex="0" data-id="${m.id}" data-i="${i}" aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Delete" aria-label="Frame ${i + 1}: ${esc(m.name)}${hot.has(m.id) ? ', clashes' : ''}. Alt and arrow keys move it, Delete takes it out">
      ${stage(m)}
      ${hot.has(m.id) ? `<span class="xmark">${icon('cross', 18)}</span>` : ''}
      <div class="slot-cap" aria-hidden="true"><i>${pad(i + 1)}</i><span>${esc(m.name)}</span></div>
      <div class="slot-tools">
        <button class="tool" type="button" tabindex="-1" data-move="-1" data-key="l-${m.id}" aria-label="Move ${esc(m.name)} earlier" ${i === 0 ? 'disabled' : ''}>${icon('left', 14)}</button>
        <button class="tool" type="button" tabindex="-1" data-move="1" data-key="r-${m.id}" aria-label="Move ${esc(m.name)} later" ${i === n - 1 ? 'disabled' : ''}>${icon('right', 14)}</button>
        <button class="tool" type="button" tabindex="-1" data-remove="${m.id}" aria-label="Remove ${esc(m.name)} from the strip">${icon('x', 14)}</button>
      </div>
    </li>`).join('') + Array.from({ length: n ? 1 : 2 }, () => `<li class="leader" aria-hidden="true">${icon('plus', 18)}</li>`).join('')
  $('#strip .strip-empty')?.remove()
  if (!n) $('#strip').insertAdjacentHTML('beforeend', `<div class="strip-empty"><b>Strip is empty</b>Drag a frame down here, or press the plus on any frame.</div>`)
  $('#stripCount').textContent = `${pad(n)} ${n === 1 ? 'frame' : 'frames'}`

  $('#clashes').innerHTML = clashes.length
    ? clashes.map((c) => `<p class="clash" style="margin:0">${icon('cross', 15)}<span><b>${esc(byId[c.a].name)} and ${esc(byId[c.b].name)}.</b> ${esc(c.why)}</span></p>`).join('')
    : n > 1 ? `<span class="ok">${icon('ok', 14)}No clashes in the strip</span>` : ''

  renderSuggest()
  state.composed = composeStrip()
  const g = $('#gen')
  g.disabled = !state.composed.result
  $('#genSub').textContent = state.composed.result
    ? `${plural(n, 'frame')} · ${state.target === 'still' ? 'one picture' : `${state.length} s`}`
    : state.composed.error
  previews.paint($('#slots'))
  if (focusKey) {
    const slot = document.querySelector(`.slot[data-id="${CSS.escape(focusKey)}"]`)
    slot?.focus()
  }
  remember()
}
function renderSuggest() {
  const comps = stackComps()
  const rows = suggest(comps, ALL, 6)
  const names = (ids) => ids.map((id) => byId[id].name)
  const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
  $('#suggest').innerHTML = rows.length
    ? `<span class="lbl">${comps.length ? 'Goes with' : 'Start with'}</span>` + rows.map((r) => {
        const why = r.because.length ? `Goes with ${list(names(r.because))}` : 'A channel default'
        return `<button class="sug" type="button" data-add="${r.id}" aria-label="Add ${esc(byId[r.id].name)}. ${esc(why)}" title="${esc(why)}">${icon('plus', 13)}${esc(byId[r.id].name)}</button>`
      }).join('')
    : ''
}

/* ---------- actions ---------- */
function live(msg) {
  const t = $('#toast')
  t.textContent = msg
  try {
    if (t.matches(':popover-open')) t.hidePopover()
    t.showPopover()
  } catch {}
  requestAnimationFrame(() => t.classList.add('on'))
  clearTimeout(live.t)
  live.t = setTimeout(() => {
    t.classList.remove('on')
    setTimeout(() => {
      try {
        if (!t.classList.contains('on')) t.hidePopover()
      } catch {}
    }, 260)
  }, 2200)
}
function add(id, at) {
  if (!byId[id]) return
  const cur = state.stack.indexOf(id)
  if (cur >= 0) {
    if (at == null) return
    state.stack.splice(cur, 1)
    if (cur < at) at--
  }
  at = at == null ? state.stack.length : Math.max(0, Math.min(at, state.stack.length))
  state.stack.splice(at, 0, id)
  afterStack()
  const c = clashesOf(stackComps()).find((c) => c.a === id || c.b === id)
  const other = c && byId[c.a === id ? c.b : c.a]
  live(c ? `${byId[id].name} is frame ${at + 1}. It clashes with ${other.name}.` : `${byId[id].name} is frame ${at + 1}`)
}
function remove(id) {
  state.stack = state.stack.filter((x) => x !== id)
  afterStack()
  live(`${byId[id].name} is off the strip`)
}
function move(id, d) {
  const i = state.stack.indexOf(id), j = i + d
  if (i < 0 || j < 0 || j >= state.stack.length) return
  ;[state.stack[i], state.stack[j]] = [state.stack[j], state.stack[i]]
  afterStack(id)
  live(`${byId[id].name} is now frame ${j + 1}`)
}
function afterStack(focusKey) {
  renderStrip(focusKey)
  syncMarks()
  renderLoupe()
}
function select(id) {
  state.selected = id
  syncMarks()
  renderLoupe()
}
function toggle(id) {
  state.stack.includes(id) ? remove(id) : add(id)
}
// the add button on a card: adds once, and for a frame already on the strip points at its slot instead
function addFromCard(id) {
  if (!byId[id]) return
  const r = addToStrip(state.stack, id)
  if (!r.added) {
    flashSlot(id)
    live(`${byId[id].name} is already frame ${r.at + 1} on the strip`)
    return
  }
  state.justAdded = id
  add(id)
  clearTimeout(addFromCard.t)
  addFromCard.t = setTimeout(() => {
    state.justAdded = null
    syncMarks()
  }, 1400)
  flashSlot(id)
}
function flashSlot(id) {
  const slot = document.querySelector(`.slot[data-id="${CSS.escape(id)}"]`)
  if (!slot) return
  slot.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  slot.classList.remove('flash')
  void slot.offsetWidth // restart the flash when the button is pressed again quickly
  slot.classList.add('flash')
  setTimeout(() => slot.classList.remove('flash'), 900)
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('button')
  if (!t) return
  if (t.matches('.chip')) {
    const c = t.dataset.cat
    if (!c) state.cats.clear()
    else state.cats.has(c) ? state.cats.delete(c) : state.cats.add(c)
    renderChips()
    renderSheet()
    remember()
    document.querySelector(`.chip[data-cat="${CSS.escape(c)}"]`)?.focus()
  } else if (t.dataset.open) select(t.dataset.open)
  else if (t.dataset.cardAdd) addFromCard(t.dataset.cardAdd)
  else if (t.dataset.toggle) {
    toggle(t.dataset.toggle)
    $('#loupe .btn-add')?.focus()
  } else if (t.dataset.add) {
    add(t.dataset.add)
    ;($('#suggest .sug') || $('#gen')).focus()
  } else if (t.dataset.remove) {
    const id = t.dataset.remove, i = state.stack.indexOf(id)
    remove(id)
    const s = document.querySelectorAll('.slot')
    ;(s[Math.min(i, s.length - 1)] || $('#q')).focus()
  } else if (t.dataset.move) move(t.closest('.slot').dataset.id, +t.dataset.move)
  else if (t.dataset.recipe) loadRecipe(t.dataset.recipe)
  else if (t.id === 'clearAll') {
    state.q = ''
    $('#q').value = ''
    state.cats.clear()
    state.view = 'all'
    renderChips()
    renderSheet()
    remember()
    $('#q').focus()
  }
})

$('#views').addEventListener('change', (e) => {
  if (e.target.name !== 'view') return
  state.view = asView(e.target.value)
  renderChips()
  renderSheet()
  remember()
  document.querySelector(`#views input[value="${state.view}"]`)?.focus()
})

const q = $('#q')
q.addEventListener('input', () => {
  state.q = q.value.trim().toLowerCase()
  renderChips()
  renderSheet()
})
document.addEventListener('keydown', (e) => {
  const inField = e.target.closest('input,textarea,select,dialog,[popover]')
  if (e.key === '/' && !inField) {
    e.preventDefault()
    q.focus()
    q.select()
    return
  }
  if (e.key === 'Escape' && document.activeElement === q && q.value) {
    q.value = ''
    q.dispatchEvent(new Event('input'))
    return
  }
  // A on a focused frame adds it to the strip, or takes it out
  const open = e.target.closest('.frame-open')
  if (open && (e.key === 'a' || e.key === 'A') && !e.altKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault()
    toggle(open.dataset.open)
    open.focus()
    return
  }
  // in the strip: Alt+Left and Alt+Right move a frame, Delete or Backspace takes it out
  const slot = e.target.matches?.('.slot') ? e.target : null
  if (slot) {
    const id = slot.dataset.id
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault()
      move(id, e.key === 'ArrowLeft' ? -1 : 1)
    } else if (!e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault()
      ;(e.key === 'ArrowLeft' ? slot.previousElementSibling : slot.nextElementSibling)?.matches('.slot') &&
        (e.key === 'ArrowLeft' ? slot.previousElementSibling : slot.nextElementSibling).focus()
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      const i = state.stack.indexOf(id)
      remove(id)
      const s = document.querySelectorAll('.slot')
      ;(s[Math.min(i, s.length - 1)] || $('#q')).focus()
    }
  }
})

/* ---------- target and length ---------- */
function renderTargets() {
  $('#targets').innerHTML = TARGETS.map((t) => `<label class="tgt"><input type="radio" name="target" value="${t}" ${t === state.target ? 'checked' : ''}>${icon(TARGET_ICON[t])}<span class="long">${esc(cap(TARGET_LABEL[t]))}</span><span class="short">${TARGET_SHORT[t]}</span><span class="dot"></span></label>`).join('')
}
$('#targets').addEventListener('change', (e) => {
  if (e.target.name !== 'target') return
  state.target = e.target.value
  renderStrip()
})
const len = $('#len')
const setLen = (v) => {
  v = Math.max(1, Math.min(600, Math.round(+v || 1)))
  state.length = v
  len.value = v
  renderStrip()
}
len.addEventListener('change', () => setLen(len.value))
$('#lenDown').addEventListener('click', () => setLen(state.length - 1))
$('#lenUp').addEventListener('click', () => setLen(state.length + 1))

/* ---------- drag and drop ---------- */
const strip = $('#strip'), ins = $('#insert')
let dragFrom = null
document.addEventListener('dragstart', (e) => {
  const f = e.target.closest?.('.frame, .slot')
  if (!f) return
  dragFrom = f.classList.contains('slot') ? 'strip' : 'sheet'
  e.dataTransfer.setData('text/plain', f.dataset.id)
  e.dataTransfer.effectAllowed = dragFrom === 'strip' ? 'move' : 'copyMove'
  document.body.classList.add('dragging')
  if (dragFrom === 'strip') requestAnimationFrame(() => f.classList.add('dragging-src'))
})
document.addEventListener('dragend', () => {
  document.body.classList.remove('dragging')
  strip.classList.remove('over')
  document.querySelectorAll('.dragging-src').forEach((x) => x.classList.remove('dragging-src'))
  dragFrom = null
})
function dropIndex(x) {
  const slots = [...strip.querySelectorAll('.slot')]
  const sr = strip.getBoundingClientRect()
  for (let i = 0; i < slots.length; i++) {
    const r = slots[i].getBoundingClientRect()
    if (x < r.left + r.width / 2) {
      ins.style.left = `${r.left - sr.left + strip.scrollLeft}px`
      return i
    }
  }
  const last = slots[slots.length - 1]
  const lx = last ? last.getBoundingClientRect().right + 8 : sr.left + 16
  ins.style.left = `${lx - sr.left + strip.scrollLeft}px`
  return slots.length
}
strip.addEventListener('dragover', (e) => {
  e.preventDefault()
  e.dataTransfer.dropEffect = dragFrom === 'strip' ? 'move' : 'copy'
  strip.classList.add('over')
  dropIndex(e.clientX)
})
strip.addEventListener('dragleave', (e) => {
  if (!strip.contains(e.relatedTarget)) strip.classList.remove('over')
})
strip.addEventListener('drop', (e) => {
  e.preventDefault()
  const id = e.dataTransfer.getData('text/plain')
  const at = dropIndex(e.clientX)
  strip.classList.remove('over')
  add(id, at)
})

/* ---------- generate: the print shows compose's own text, line by line ---------- */
const dlg = $('#dlg')
let lastFocus = null
function printLines(text) {
  const out = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const at = line.indexOf(': ')
    const label = at > 0 ? line.slice(0, at) : ''
    const body = at > 0 ? line.slice(at + 2) : line
    const cls = label === 'Look' ? 'lead' : label === 'Watch for' ? 'watch' : label === 'Left out' ? 'left' : ''
    out.push({ label, body, cls })
  }
  return out
}
function slateDate(d = new Date()) {
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}`
}
$('#gen').addEventListener('click', () => {
  const p = state.composed?.result
  if (!p) return
  state.printed = { result: p, components: [...state.stack], target: state.target, length: state.length }
  const dropped = new Set(p.dropped.map((d) => d.id))
  const kept = stackComps().filter((m) => !dropped.has(m.id))
  let i = 3
  const L = ({ label, body, cls }) => `<li class="dev ${cls}" style="--i:${i++}"><small>${esc(label)}</small><p>${esc(body)}</p></li>`
  $('#print').innerHTML = `
    <div class="print-inner">
      <div class="clap"></div>
      <div class="slate dev" style="--i:0">
        <div><small>Target</small><b>${esc(cap(TARGET_LABEL[state.target]))}</b></div>
        <div><small>Recipe</small><b id="slateRecipe">${esc(state.recipeName || 'Unsaved')}</b></div>
        <div><small>Length</small><b>${state.target === 'still' ? 'Still' : `${state.length} s`}</b></div>
        <div><small>Frames</small><b>${pad(kept.length)}</b></div>
        <div><small>Date</small><b>${slateDate()}</b></div>
      </div>
      <div class="print-title dev" style="--i:1"><h2 id="printTitle">Developed</h2><span>${p.text.split(/\s+/).filter(Boolean).length} words, house order</span></div>
      <div class="contact dev" style="--i:2" aria-hidden="true">${kept.map((m) => `<figure><div class="stage">${canvas(m.id)}</div><figcaption>${pad(idx[m.id])}</figcaption></figure>`).join('')}</div>
      <ol class="lines">${printLines(p.text).map(L).join('')}</ol>
    </div>
    <div class="tint" aria-hidden="true"></div>`
  $('#saveRow').hidden = true
  $('#askRow').hidden = true
  $('#useRow').hidden = true
  $('#saveBtn').hidden = false
  lastFocus = document.activeElement
  dlg.showModal()
  previews.paint(dlg)
  $('#copyBtn').focus()
})
dlg.addEventListener('close', () => lastFocus?.focus?.())
dlg.addEventListener('click', (e) => {
  if (e.target === dlg) dlg.close()
})
$('#closeBtn').addEventListener('click', () => dlg.close())

async function copy(text, what) {
  let ok = false
  try {
    await navigator.clipboard.writeText(text)
    ok = true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      dlg.appendChild(ta)
      ta.select()
      ok = document.execCommand('copy')
      ta.remove()
    } catch {}
  }
  live(ok ? `${what} copied` : 'Could not reach the clipboard. Select the text and copy it by hand.')
}
$('#copyBtn').addEventListener('click', () => state.printed && copy(state.printed.result.text, 'Prompt'))

/* ---------- save through the server ---------- */
const nameEl = $('#recipeName'), noteEl = $('#recipeNote'), errEl = $('#saveErr')
function suggestedName() {
  if (state.recipeName) return state.recipeName
  const dropped = new Set(state.printed.result.dropped.map((d) => d.id))
  const kept = state.printed.components.filter((id) => !dropped.has(id)).map((id) => byId[id].name)
  return kept.slice(0, 2).join(' and ') || 'New recipe'
}
$('#saveBtn').addEventListener('click', () => {
  if (!state.printed) return
  nameEl.value = suggestedName()
  nameEl.removeAttribute('aria-invalid')
  errEl.textContent = ''
  $('#saveRow').hidden = false
  $('#saveBtn').hidden = true
  nameEl.focus()
  nameEl.select()
})
$('#saveCancel').addEventListener('click', () => {
  $('#saveRow').hidden = true
  $('#saveBtn').hidden = false
  $('#saveBtn').focus()
})
async function save(overwrite) {
  const name = nameEl.value.trim()
  if (!name) {
    nameEl.setAttribute('aria-invalid', 'true')
    errEl.textContent = 'Give the recipe a name first.'
    nameEl.focus()
    return
  }
  const body = { name, target: state.printed.target, lengthSec: state.printed.length, components: state.printed.components }
  if (noteEl.value.trim()) body.note = noteEl.value.trim()
  if (overwrite) body.overwrite = true
  $('#saveGo').disabled = true
  let res, data
  try {
    res = await fetch('api/recipes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    data = await res.json().catch(() => ({}))
  } catch {
    $('#saveGo').disabled = false
    errEl.textContent = 'The page lost its server. Run yt motion library again and reload.'
    return
  }
  $('#saveGo').disabled = false
  if (res.status === 409) {
    $('#saveRow').hidden = true
    $('#askText').innerHTML = `<b>${esc(name)}</b> is already saved. Replace it?`
    $('#askRow').hidden = false
    $('#askNo').focus()
    return
  }
  if (!res.ok) {
    nameEl.setAttribute('aria-invalid', 'true')
    errEl.textContent = `Not saved: ${data.error ?? `the server answered ${res.status}`}.`
    nameEl.focus()
    return
  }
  nameEl.removeAttribute('aria-invalid')
  $('#saveRow').hidden = true
  $('#askRow').hidden = true
  $('#saveBtn').hidden = true
  $('#useCode').innerHTML = `<i>$</i> ${esc(data.use)}`
  $('#useCode').dataset.cmd = data.use
  $('#useRow').hidden = false
  state.recipeName = data.recipe.name
  const sr = $('#slateRecipe')
  if (sr) sr.textContent = data.recipe.name
  live(overwrite ? `Replaced ${data.recipe.id}` : `Saved as ${data.recipe.id}`)
  $('#useCopy').focus()
  loadRecipeList()
}
$('#saveRow').addEventListener('submit', (e) => {
  e.preventDefault()
  save(false)
})
$('#askYes').addEventListener('click', () => save(true))
$('#askNo').addEventListener('click', () => {
  $('#askRow').hidden = true
  $('#saveRow').hidden = false
  nameEl.focus()
  nameEl.select()
})
$('#useCopy').addEventListener('click', () => copy($('#useCode').dataset.cmd, 'Command'))

/* ---------- saved recipes and library problems ---------- */
async function loadRecipeList() {
  try {
    const r = await fetch('api/recipes')
    const data = await r.json()
    recipes = (data.recipes ?? []).sort((a, b) => String(b.created).localeCompare(String(a.created)))
    problems.recipes = data.problems ?? []
  } catch {
    recipes = []
  }
  renderRecipes()
  renderProblems()
}
function renderRecipes() {
  const n = recipes.length
  $('#recipesBtn').innerHTML = n ? `<b>${n}</b> ${n === 1 ? 'recipe' : 'recipes'} saved` : 'No recipes saved'
  $('#recipesList').innerHTML = n
    ? `<ul>${recipes.map((r) => `<li><button class="rec" type="button" data-recipe="${esc(r.id)}"><b>${esc(r.name)}</b><i>${esc(TARGET_SHORT[r.target] ?? r.target)}</i><span>${plural(r.components.length, 'frame')}, ${r.lengthSec} s${r.status === 'draft' ? ' · draft' : ''} · yt motion use ${esc(r.id)}</span></button></li>`).join('')}</ul>`
    : '<p class="none">Nothing saved yet. Generate a prompt and press Save as recipe.</p>'
}
function loadRecipe(id) {
  const r = recipes.find((x) => x.id === id)
  if (!r) return
  const missing = r.components.filter((c) => !byId[c])
  state.stack = [...new Set(r.components.filter((c) => byId[c]))]
  state.target = TARGETS.includes(r.target) ? r.target : 'video'
  state.length = Math.max(1, Math.min(600, Math.round(r.lengthSec) || 6))
  state.recipeName = r.name
  len.value = state.length
  renderTargets()
  afterStack()
  try {
    $('#recipesPop').hidePopover()
  } catch {}
  $('#gen').focus()
  live(missing.length ? `Loaded ${r.name}. Not in the library any more: ${missing.join(', ')}` : `Loaded ${r.name}`)
}
function renderProblems() {
  const all = [...problems.components, ...problems.recipes]
  const b = $('#probsBtn')
  b.hidden = !all.length
  b.innerHTML = `${icon('warn', 14)}${plural(all.length, 'problem')}`
  b.setAttribute('aria-label', `${plural(all.length, 'problem')} in the library files. Show them`)
  $('#probsList').innerHTML = all.map((p) => `<li>${esc(p)}</li>`).join('')
}

/* ---------- boot ---------- */
async function boot() {
  $('#orderHint').textContent = `Prompt order: ${SECTION_ORDER.map((c) => CAT_LABEL[c].toLowerCase()).join(', ')}`
  let data
  try {
    const r = await fetch('api/components')
    data = await r.json()
  } catch {
    $('#sheetScroll').innerHTML = '<div class="empty"><h2>No frames loaded</h2><p>The page could not reach its server. Run yt motion library again and open the new address.</p></div>'
    return
  }
  ALL = data.components ?? []
  problems.components = data.problems ?? []
  byId = Object.fromEntries(ALL.map((m) => [m.id, m]))
  idx = Object.fromEntries(ALL.map((m, i) => [m.id, i + 1]))
  CATS = [...new Set(ALL.map((m) => m.cat))]
  state.selected = (ALL.find((m) => m.house) || ALL[0] || {}).id ?? null
  recall()
  len.value = state.length
  renderTargets()
  if (!ALL.length) {
    $('#sheetScroll').innerHTML = '<div class="empty"><h2>No frames loaded</h2><p>The library folder has no components that pass the checks. See the problems list.</p></div>'
  } else {
    renderChips()
    renderSheet()
  }
  renderLoupe()
  renderStrip()
  renderProblems()
  loadRecipeList()
  // type stills need the vendored fonts; draw everything once more when they are in
  document.fonts?.ready.then(() => previews.paint())
  let rt = 0
  addEventListener('resize', () => {
    clearTimeout(rt)
    rt = setTimeout(() => previews.paint(), 120)
  })
}
boot()

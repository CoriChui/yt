// Offline research index: these are references, not yt-ready scenes.
// URLs are pinned to the inspected upstream revision; no code is fetched or executed here.
export const revision = '84c0dcf1a348c9e8381a8791d46c6db3347890fd'
const base = `https://github.com/heygen-com/hyperframes/blob/${revision}/registry/components`
export const references = [
  {
    id: 'icon-morph-beat',
    tags: ['icon', 'morph', 'state', 'transition'],
    summary: 'An icon changes shape to show a state change; its SVG paths have matching commands and points.',
    caution: 'A preset icon is not proof of an event. Match the state change to the record; the default halo drifts.',
    url: `${base}/icon-morph-beat/icon-morph-beat.html`,
  },
  {
    id: 'morph-swap',
    tags: ['swap', 'transition', 'scale', 'carry'],
    summary: 'Two layered elements hand off through scale and opacity; it is not a geometric shape morph.',
    caution: 'Use only when the handoff has a story cause; it counts against the transition budget.',
    url: `${base}/morph-swap/morph-swap.html`,
  },
  {
    id: 'facet-morph',
    tags: ['facet', 'morph', 'shape', 'reveal'],
    summary: 'An authored faceted shape changes between silhouettes with time-based vertex and colour updates.',
    caution: 'Abstract art may not suit the shot; remove idle wobble and use the approved look.',
    url: `${base}/facet-morph/facet-morph.html`,
  },
]

/** Search is deliberately local; all query terms must match the record. */
export function searchReferences(query = '') {
  const terms = String(query).toLowerCase().trim().split(/\s+/).filter(Boolean)
  return references.filter((r) => {
    const text = [r.id, r.summary, ...r.tags].join(' ').toLowerCase()
    return terms.every((term) => text.includes(term))
  })
}

import { h, start, $, actions, refresh } from '/web/ui.js'
import { loadMeta } from '/web/data.js'
import { header, footer } from './core.js'
import { home, search, advanced, catalog } from './browse.js'

const pages = {
  home,
  search,
  advanced,
  catalog,
  detail: async (q) => (await import('./detail.js')).detail(q),
  stats: async (q) => (await import('./statistics.js')).stats(q),
  map: async (q) => (await import('./map.js')).mapPage(q),
  ...Object.fromEntries(
    ['books', 'topic', 'entities', 'sources', 'time'].map((v) => [
      v,
      async (q) => (await import('./channels.js'))[v](q),
    ]),
  ),
  ...Object.fromEntries(
    ['saved', 'mine', 'help'].map((v) => [v, async (q) => (await import('./personal.js'))[v](q)]),
  ),
}
actions.exportSearch = async (raw) => (await import('./personal.js')).exportDialog(JSON.parse(raw))
actions.downloadOne = (id) => actions.exportSearch(JSON.stringify({ ids: JSON.stringify([id]) }))
document.addEventListener('keydown', (e) => {
  if (
    e.key === '/' &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !e.target.closest('input,textarea,select,[contenteditable]') &&
    !$('dialog[open]')
  ) {
    e.preventDefault()
    if ($('#filters [name=q]')) $('#filters [name=q]').focus()
    else actions.quick()
  }
})
window.addEventListener('storage', (e) => {
  if (e.key === 'wl:reader:picked' && !$('dialog[open]')) refresh()
})
let ready = false
start(async (view, q) => {
  if (!ready) {
    await loadMeta()
    ready = true
  }
  const page = await (Object.hasOwn(pages, view) ? pages[view] : home)(q)
  return {
    ...page,
    body: h`${header(view)}<main id="content" class="reader ${view === 'map' ? 'map-shell' : ''}">${page.body}</main>${view !== 'map' && footer()}`,
  }
})

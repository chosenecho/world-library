import { h, start, $, $$, actions, refresh } from '/web/ui.js'
import { loadMeta } from '/web/data.js'
import { header, footer, supportsAtlas, alternateMap } from './core.js'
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
document.addEventListener('click', (e) => {
  for (const menu of $$('.explore[open],.result-actions[open]')) {
    if (!menu.contains(e.target) || e.target.closest('button,a')) menu.open = false
  }
})
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  for (const menu of $$('.explore[open],.result-actions[open]')) {
    menu.open = false
    $('summary', menu).focus()
  }
})

let ready = false,
  mountLookup
function loadStyles(file) {
  return new Promise((resolve, reject) => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = file
    link.onload = resolve
    link.onerror = () => reject(Error('无法读取页面样式，请刷新后重试。'))
    document.head.append(link)
  })
}
function upgradeNotice() {
  // A running pre-atlas server reads changed files, but it cannot serve new
  // modules until restarted. Never redirect a query or local data to a port.
  return {
    title: '地图服务已更新',
    body: h`<section class="splash">
    <img src="/web/brand.svg" alt="" width="54"><strong>地图服务已更新</strong>
    <p>新版地图需要最新的本机服务。请从新的读者端地址打开地图。</p>
    ${alternateMap() && h`<a class="button primary" rel="noreferrer" href="${alternateMap()}">打开新版地图 · 8771</a>`}
    <p><small>你仍可在这里检索馆藏、查看已选资料与书签。</small></p>
  </section>`,
  }
}
start(async (view, q) => {
  if (!ready) {
    await loadMeta()
    if (supportsAtlas()) {
      const [lookup] = await Promise.all([
        import('./lookup.js'),
        loadStyles('/navigation.css'),
        loadStyles('/atlas.css'),
      ])
      mountLookup = lookup.mountLookup
    }
    ready = true
  }
  const page =
    view === 'map' && !supportsAtlas()
      ? upgradeNotice()
      : await (Object.hasOwn(pages, view) ? pages[view] : home)(q)
  return {
    ...page,
    mount() {
      const mounted = page.mount?.()
      mountLookup?.()
      return mounted
    },
    body: h`${header(view)}<main id="content" class="reader ${view === 'map' ? 'map-shell' : ''}">${page.body}</main>${view !== 'map' && footer()}`,
  }
})

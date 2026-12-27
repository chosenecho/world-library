import { $, $$, h, set, params, link, label, request, ctx, shorten } from '/web/ui.js'
import { meta, themes, name } from '/web/data.js'
import { pref, doclink } from './core.js'

export function findRegions(query) {
  const key = query.trim().toLowerCase()
  if (!key) return []
  const score = (id) => {
    const names = [id, name(id), ...(meta.regionNames?.[id] || [])].map((n) => n.toLowerCase())
    return names.includes(key)
      ? 3
      : names.some((n) => n.startsWith(key))
        ? 2
        : names.some((n) => n.includes(key))
          ? 1
          : 0
  }
  return Object.keys(meta.regions)
    .map((id) => [id, score(id)])
    .filter(([, s]) => s)
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id)
}
const group = (title, items) =>
  items.length
    ? h`<div role="group" aria-label="${title}"><small>${title}</small>${items}</div>`
    : ''
const popular = ['韩国制造业增加值', '日本总人口', '森林覆盖率']

function offers(key, records = []) {
  const recent = (pref('recentQueries') || []).slice(0, 3)
  if (!key)
    return h`${group(
      recent.length ? '最近搜索' : '试试搜索',
      (recent.length ? recent : popular).map((q) =>
        link('search', label(recent.length ? 'time' : 'search', shorten(q, 48)), { q }),
      ),
    )}
    <div class="lookup-foot">${link('advanced', label('filter', '高级检索'))}${link('search', '浏览全部馆藏')}</div>`
  const places = findRegions(key).slice(0, 2)
  const topics = themes
    .filter((t) => (t.name + t.en + t.group).toLowerCase().includes(key.toLowerCase()))
    .slice(0, 2)
  return h`${group(
    '地点',
    places.map((id) => link('map', label('map', name(id) + ' · 查看地图'), { region: id })),
  )}
    ${group(
      '专题',
      topics.map((t) => link('topic', label('book', t.name), { id: t.id })),
    )}
    ${group(
      '馆藏资料',
      records.map((r) =>
        doclink(r, label(r.kind === '统计序列' ? 'chart' : 'book', shorten(r.title, 46))),
      ),
    )}
    <div class="lookup-foot">${link('search', label('search', '搜索“' + shorten(key, 20) + '”'), { q: key })}${link('advanced', '高级检索', { q: key })}</div>`
}
// The same keyboard behaviour is used for catalogue suggestions and map locations.
// Each lookup owns its timer and abort signal, including when the route changes.
export function attachLookup(input, box, suggestions = offers, records = true) {
  if (!input || !box) return
  let timer,
    controller,
    selected = -1,
    options = []
  const dispose = () => {
    clearTimeout(timer)
    controller?.abort()
    input.setAttribute('aria-expanded', 'false')
    input.removeAttribute('aria-activedescendant')
    box.hidden = true
    selected = -1
  }
  function paint(key, items) {
    if (!input.isConnected || !input.closest('.lookup').contains(document.activeElement)) return
    const active = options[selected]?.outerText
    set(box, suggestions(key, items))
    options = $$('a,button', box)
    selected = -1
    options.forEach((el, i) => {
      el.id = box.id + '-' + i
      el.setAttribute('role', 'option')
      el.tabIndex = -1
      if (active === el.outerText) selected = i
    })
    mark()
    box.hidden = !options.length
    input.setAttribute('aria-expanded', String(!box.hidden))
  }
  function mark() {
    options.forEach((el, i) => el.setAttribute('aria-selected', String(i === selected)))
    if (selected >= 0) input.setAttribute('aria-activedescendant', options[selected].id)
    else input.removeAttribute('aria-activedescendant')
  }
  const show = () => {
    dispose()
    const key = input.value.trim()
    paint(key, [])
    if (!records || !key || key.length > 120) return
    controller = new AbortController()
    const { signal } = controller
    timer = setTimeout(async () => {
      try {
        const r = await request('/suggest?' + params({ q: key }), { signal })
        const data = await r.json()
        if (!signal.aborted && selected < 0) paint(key, data)
      } catch {
        if (!signal.aborted) paint(key, [])
      }
    }, 180)
  }
  input.addEventListener('focus', show)
  input.addEventListener('click', () => {
    if (box.hidden) show()
  })
  input.addEventListener('input', (e) => {
    if (!e.isComposing) show()
  })
  input.addEventListener('compositionend', show)
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return
    if (e.key === 'Escape' && !box.hidden) {
      e.preventDefault()
      e.stopPropagation()
      dispose()
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (box.hidden) show()
      if (!options.length) return
      e.preventDefault()
      selected =
        selected < 0
          ? e.key === 'ArrowDown'
            ? 0
            : options.length - 1
          : (selected + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
      mark()
      options[selected].scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter' && selected >= 0 && !box.hidden) {
      e.preventDefault()
      options[selected].click()
    }
  })
  input.closest('.lookup').addEventListener('focusout', (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) dispose()
  })
  box.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') e.preventDefault()
  })
  box.addEventListener('click', dispose)
  return dispose
}
export function mountLookup() {
  const dispose = attachLookup($('#filters input'), $('#matches'))
  if (!dispose) return
  const leave = ctx.beforeLeave
  ctx.beforeLeave = () => {
    dispose()
    leave?.()
  }
}

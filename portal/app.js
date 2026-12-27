import {
  h,
  $,
  $$,
  set,
  link,
  btn,
  icon,
  label,
  actions,
  forms,
  fmt,
  badge,
  ctx,
  go,
  empty,
  url,
  refresh,
  store,
  authorize,
  start,
} from '/web/ui.js'
import { meta } from '/web/data.js'
import {
  db,
  sync,
  submitted,
  pending,
  src,
  taskMatches,
  sourceLink,
  taskLink,
  projectLink,
  newTask,
  reviewed,
  title,
  listRow,
  section,
  matches,
} from './core.js'
import { workbench, queue } from './workbench.js'
import { sources, acquire, gaps } from './acquisition.js'
import { holdings } from './holdings.js'
import { processPage } from './processing.js'
import { production } from './production.js'
import { quality, delivery, system } from './editorial.js'

const groups = [
  ['home', '工作台', 'grid'],
  [
    'library',
    '馆藏建设',
    'book',
    [
      ['sources', '来源管理'],
      ['acquire', '采集计划与任务'],
      ['gaps', '收录缺口'],
      ['holdings', '馆藏中心'],
      ['process', '资料加工'],
    ],
  ],
  ['production', '数据生产', 'layers'],
  [
    'review',
    '审核与交付',
    'shield',
    [
      ['quality', '质量与审核'],
      ['delivery', '发布与交付'],
    ],
  ],
]
const moduleFor = (v) =>
  groups.find(([key, , , items]) => key === v || items?.some(([id]) => id === v))
export const readerUrl = () =>
  'http://127.0.0.1:' + (db.readerPort || store('portal:readerPort') || 8770)
function navigation(view) {
  const active = moduleFor(view)
  const count = submitted().length + pending().length
  return h`<aside id="sidebar" class="no-print">
   ${link('home', h`<img src="/web/brand.svg" width="42" height="42" alt=""><div><strong>世界资料库</strong><small>维护管理端</small></div>`, {}, 'brand')}
   <nav aria-label="维护导航">${groups.map((g) => {
     const [id, title, symbol, items] = g
     const cls = 'module' + (active === g ? ' active' : '')
     if (!items)
       return h`<a data-route href="${url(id)}" title="${title}" aria-label="${title}" class="${cls}">${icon(symbol)}<span>${title}</span></a>`
     return h`<details class="rail-group" name="rail" ${active === g ? 'open' : ''}>
        <summary class="${cls}" title="${title}" aria-label="${title}">${icon(symbol)}<span>${title}</span>${id === 'review' && count > 0 && badge(count)}${icon('down')}</summary>
        <div class="subnav">${items.map(([v, t]) => link(v, t, {}, view === v ? 'current' : ''))}</div></details>`
   })}</nav>
   ${link('system', h`${icon('settings')}<span>系统管理</span>`, {}, 'module rail-settings' + (view === 'system' ? ' active' : ''))}
   <div class="orb" aria-hidden="true"></div></aside>`
}
document.addEventListener('click', (event) => {
  const menu = $('.work-menu[open]')
  if (menu && (!menu.contains(event.target) || event.target.closest('button,a'))) menu.open = false
  if (
    event.target.closest('.rail-group summary') &&
    document.body.classList.contains('collapsed')
  ) {
    document.body.classList.remove('collapsed')
    store('portal:collapsed', false)
    if (event.target.closest('details').open) event.preventDefault()
  }
})
function top(view, page) {
  const active = moduleFor(view)
  return h`<header class="topbar row no-print">
 ${btn('toggleNav', icon('pane'), '', 'plain', '展开或收起导航')}
 <div class="row trail"><strong>${active?.[1] || (view === 'system' ? '系统管理' : '工作空间')}</strong>${active?.[3] && h`${icon('right')}<span>${page.title}</span>`}</div>
 <form id="global" class="quick push" data-form="global">${icon('search')}<input name="q" type="search" placeholder="搜索馆藏、来源、任务…" value="${view === 'lookup' ? ctx.q.q : ''}" aria-label="全局搜索" required><kbd>/</kbd></form>
 <a class="reader-link" href="${readerUrl()}" rel="noopener noreferrer" target="_blank">读者端 ${icon('external')}</a>
 ${btn('reload', icon('refresh'), '', 'plain', '刷新数据')}
 ${view !== 'home' && queue().length > 0 && link('home', h`${icon('bell')}${badge(queue().length)}`, { mode: 'queue' }, 'inbox')}</header>`
}
forms.global = ({ q }) => go('lookup', { q })
actions.reload = () => refresh()
actions.focus = () => {
  const on = document.body.classList.toggle('focus')
  $$('#root [data-action=focus]').forEach((b) =>
    set(b, label('pane', on ? '退出专注' : '专注模式')),
  )
}
actions.toggleNav = () => {
  if (innerWidth <= 960) document.body.classList.toggle('open-nav')
  else store('portal:collapsed', document.body.classList.toggle('collapsed'))
}
async function lookup(q) {
  const query = q.q || ''
  const results = [
    ...db.sources
      .filter((s) => matches(query, s.name, s.url))
      .map((s) => listRow(sourceLink(s.id), badge('来源'), s.url)),
    ...db.tasks
      .filter((t) => taskMatches(t, query))
      .map((t) => listRow(taskLink(t), reviewed(t), src(t.source))),
    ...db.projects
      .filter((p) => matches(query, p.title))
      .map((p) => listRow(projectLink(p, p.title), badge('生产项目'))),
    ...meta.metrics
      .filter((m) => matches(query, m.label, m.id, m.en))
      .map((m) =>
        listRow(link('production', m.label, { mode: 'metrics', q: m.id }), badge('指标'), m.id),
      ),
  ]
  return {
    title: '全局搜索',
    body: h`${title('搜索结果', newTask(), query + ' · ' + fmt(results.length) + ' 项')}
 <div class="panel">${section('工作区', link('holdings', label('search', '在全部公开馆藏检索'), { scope: 'public', q: query }, 'button'))}
 ${results.length ? results.slice(0, 100) : empty('工作区没有匹配项', '可继续查询已发布的只读馆藏。')}</div>`,
  }
}
const pages = {
  home: workbench,
  sources,
  acquire,
  gaps,
  holdings,
  process: processPage,
  production,
  quality,
  delivery,
  system,
  lookup,
}
const token = location.hash.slice(1)
if (/^[a-f0-9]{64}$/.test(token)) {
  sessionStorage.setItem('wl:maintenance', token)
  history.replaceState(null, '', location.pathname + location.search)
}
authorize(sessionStorage.getItem('wl:maintenance') || '')
const compact = matchMedia('(max-width:960px)')
const adaptSidebar = () =>
  document.body.classList.toggle('collapsed', !compact.matches && !!store('portal:collapsed'))
adaptSidebar()
compact.addEventListener('change', adaptSidebar)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('dialog[open]')) {
    if ($('.work-menu[open]')) {
      $('.work-menu[open]').open = false
      $('.work-menu summary').focus()
    } else if (document.body.classList.contains('open-nav'))
      document.body.classList.remove('open-nav')
    else if (document.body.classList.contains('focus')) actions.focus()
  }
  if (
    e.key === '/' &&
    !e.target.closest('input,textarea,select,[contenteditable]') &&
    !$('dialog[open]')
  ) {
    e.preventDefault()
    $('#global input')?.focus()
  }
})
let lastView
start(async (view, q) => {
  document.body.classList.remove('open-nav')
  if (
    view !== lastView ||
    !(
      (view === 'process' && ['proof', 'normalize'].includes(q.mode)) ||
      (view === 'production' && !['metrics', 'projects', undefined].includes(q.mode))
    )
  )
    document.body.classList.remove('focus')
  lastView = view
  await sync()
  const page = await (Object.hasOwn(pages, view) ? pages[view] : workbench)(q)
  return {
    ...page,
    body: h`${navigation(view)}<button class="nav-mask" data-action="toggleNav" aria-label="关闭导航"></button>
 <div class="workspace">${top(view, page)}<main id="content" class="workspace-main stack">${page.body}</main></div>`,
  }
})

// Only refresh live task views while a transfer is in flight. Never replace an open editor.
let polling = false
setInterval(async () => {
  if (
    polling ||
    document.hidden ||
    !['home', 'acquire', 'sources', 'holdings', 'gaps', 'process'].includes(ctx.view)
  )
    return
  if (
    $('dialog[open]') ||
    document.activeElement?.matches('input,textarea,select') ||
    (ctx.view === 'process' && ctx.q.mode && ctx.q.mode !== 'jobs')
  )
    return
  if (ctx.view === 'home' && ctx.q.mode === 'queue') return
  const busy = db.tasks.some((t) => ['queued', 'running'].includes(t.state))
  if (!busy && !db.sources.some((s) => s.due && s.due <= Date.now() / 1000)) return
  polling = true
  try {
    if (!$('#root[aria-busy]')) await refresh()
  } finally {
    polling = false
  }
}, 1800)

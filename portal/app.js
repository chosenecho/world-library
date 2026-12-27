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
import { production, productionRoute } from './production.js'
import { quality, delivery, system } from './editorial.js'

const groups = [
  [
    '工作空间',
    [
      [
        'home',
        '工作台',
        'grid',
        [
          ['overview', '综合概览'],
          ['queue', '任务队列'],
          ['projects', '生产项目'],
        ],
      ],
    ],
  ],
  [
    '馆藏建设',
    [
      [
        'sources',
        '来源与采集',
        'database',
        [
          ['ledger', '来源管理'],
          ['tasks', '采集计划与任务', 'acquire'],
          ['gaps', '收录缺口', 'gaps'],
        ],
      ],
      [
        'holdings',
        '馆藏中心',
        'book',
        [
          ['catalog', '统一目录'],
          ['explore', '资源管理器'],
          ['record', '档案与追溯'],
        ],
      ],
      [
        'process',
        '资料加工',
        'edit',
        [
          ['jobs', '加工任务'],
          ['proof', '原件对照'],
          ['normalize', '数据标准化'],
          ['templates', '加工模板'],
        ],
      ],
      [
        'production',
        '数据生产',
        'layers',
        [
          ['projects', '生产项目'],
          ['matrix', '数据生产矩阵'],
          ['metrics', '指标与口径'],
          ['verify', '候选与采用'],
          ['calculate', '计算与估算'],
          ['missing', '数据缺口'],
          ['changes', '变更与修订'],
          ['outline', '专题编排'],
        ],
      ],
    ],
  ],
  [
    '审核与交付',
    [
      [
        'quality',
        '质量与审核',
        'shield',
        [
          ['queue', '审核队列'],
          ['access', '授权核验'],
          ['projects', '生产审核'],
          ['feedback', '读者反馈'],
        ],
      ],
      [
        'delivery',
        '发布与交付',
        'send',
        [
          ['publish', '发布预览'],
          ['versions', '版本与撤回'],
          ['packages', '交付资料包'],
          ['products', '生产成果'],
        ],
      ],
    ],
  ],
  [
    '配置',
    [
      [
        'system',
        '系统管理',
        'settings',
        [
          ['settings', '系统设置'],
          ['dictionary', '指标字典'],
          ['rules', '加工规则'],
          ['log', '操作记录'],
        ],
      ],
    ],
  ],
]
const modules = groups.flatMap((g) => g[1])
export const readerUrl = () =>
  'http://127.0.0.1:' + (db.readerPort || store('portal:readerPort') || 8770)
const moduleFor = (v) => modules.find((m) => m[0] === v || m[3].some((e) => e[2] === v))
function navigation(view, q) {
  const active = moduleFor(view)
  return h`<aside id="sidebar" class="no-print">
 ${link('home', h`<img src="/web/brand.svg" width="42" height="42" alt=""><div><strong>世界资料库</strong><small>维护管理端</small></div>`, {}, 'brand')}
 <nav>${groups.map(
   ([title, list]) => h`<section><small>${title}</small>
 ${list.map((m) => {
   const [v, t, i, sub] = m,
     on = active === m
   return h`<a href="${url(v)}" data-route title="${t}" aria-label="${t}" class="module ${on ? 'active' : ''}">${icon(i)}<span>${t}</span>${v === 'quality' ? badge(submitted().length + pending().length) : icon(on ? 'down' : 'right')}</a>
 ${on && h`<div class="subnav">${sub.map(([mode, name, page]) => link(page || v, name, v === 'production' ? productionRoute(q, mode) : v === 'process' && ['normalize', 'proof'].includes(mode) ? { mode, id: q.id } : { mode }, (page ? page === view : v === view && (v === 'sources' || (q.mode || sub[0][0]) === mode)) ? 'current' : ''))}</div>`}`
 })}</section>`,
 )}</nav>
 <div class="orb" aria-hidden="true"></div></aside>`
}
function top(view, page) {
  const active = moduleFor(view)
  return h`<header class="topbar row no-print">
 ${btn('toggleNav', icon('pane'), '', 'plain', '展开或收起导航')}
 <div class="row trail"><span>${active?.[1] || '工作空间'}</span>${icon('right')}<strong>${page.title}</strong></div>
 <form id="global" class="quick push" data-form="global">${icon('search')}<input name="q" type="search" placeholder="搜索馆藏、来源、任务…" value="${view === 'lookup' ? ctx.q.q : ''}" aria-label="全局搜索" required><kbd>/</kbd></form>
 <a class="reader-link" href="${readerUrl()}" rel="noopener noreferrer" target="_blank">读者端 ${icon('external')}</a>
 ${btn('reload', icon('refresh'), '', 'plain', '刷新数据')}
 ${link('home', h`${icon('bell')}${queue().length ? badge(queue().length) : ''}`, { mode: 'queue' }, 'inbox')}
 ${link('system', h`<span class="avatar">馆</span><span>本地维护</span>`, {}, 'profile')}</header>`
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
document.body.classList.toggle('collapsed', !!store('portal:collapsed'))
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('dialog[open]')) {
    if (document.body.classList.contains('open-nav')) document.body.classList.remove('open-nav')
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
    body: h`${navigation(view, q)}<button class="nav-mask" data-action="toggleNav" aria-label="关闭导航"></button>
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

import {
  h,
  link,
  btn,
  icon,
  forms,
  fmt,
  badge,
  ctx,
  toast,
  empty,
  kv,
  date,
  area,
  refresh,
  shorten,
} from '/web/ui.js'
import { byCode } from '/web/data.js'
import {
  db,
  submitted,
  pending,
  ready,
  src,
  latest,
  taskName,
  taskLink,
  projectLink,
  newTask,
  reviewed,
  title,
  listRow,
  section,
  matches,
  note,
  writeNote,
  progress,
  total,
  quick,
  tabs,
  paged,
  coverage,
} from './core.js'

export function queue() {
  const a = []
  for (const t of db.tasks.filter((r) => r.state === 'failed'))
    a.push({
      kind: '采集失败',
      key: 'retry-' + t.id,
      title: t.target,
      when: t.finished,
      view: 'acquire',
      q: { id: t.id },
      detail: t.error,
      urgent: true,
    })
  for (const s of submitted())
    a.push({
      kind: '生产审核',
      key: 'submission-' + s.id,
      title: s.title,
      when: s.created,
      view: 'quality',
      q: { mode: 'projects', id: s.id },
      detail: s.reason,
    })
  for (const t of pending()) {
    const r = latest(t.id)
    a.push({
      key: 'task-' + t.id,
      kind: r ? '复核冲突' : '资料加工',
      title: taskName(t),
      when: t.finished,
      view: 'process',
      q: { mode: 'proof', id: t.id },
      detail: src(t.source) + ' · ' + (r?.note || t.target),
      urgent: !!r,
    })
  }
  for (const g of db.gaps.filter((x) => !x.task && x.status !== '未出版' && coverage(x).open))
    a.push({
      kind: '收录缺口',
      key: 'gap-' + g.id,
      title: g.title,
      view: 'gaps',
      q: { id: g.id },
      detail: src(g.source) + ' · ' + g.status,
    })
  for (const p of db.projects) {
    const n = p.count.pending + p.count.draft + p.count.stale
    if (n)
      a.push({
        kind: '候选核验',
        key: 'project-' + p.id,
        title: p.title,
        view: 'production',
        q: { mode: 'matrix', id: p.id },
        detail: n + ' 项尚需核验，' + p.count.stale + ' 项依据变化',
        when: p.created,
        urgent: p.count.stale > 0,
      })
    if (p.count.gap)
      a.push({
        kind: '数据缺口',
        key: 'missing-' + p.id,
        title: p.title,
        view: 'production',
        q: { mode: 'missing', id: p.id },
        detail: p.count.gap + ' 项缺少同口径观测',
      })
  }
  for (const t of ready())
    a.push({
      kind: '发布确认',
      key: 'publish-' + t.id,
      title: taskName(t),
      view: 'delivery',
      q: { review: latest(t.id).id },
      detail: src(t.source) + ' · ' + latest(t.id).locator,
      when: latest(t.id).created,
    })
  for (const r of db.notes.filter(
    (r) => ['feedback', 'request'].includes(r.scope) && !r.data.closed,
  ))
    a.push({
      kind: r.scope === 'feedback' ? '读者反馈' : r.data.kind || '补加工',
      title: r.data.record || r.data.kind,
      detail: r.data.message,
      key: r.scope + '-' + r.item,
      view: 'quality',
      q: { mode: 'feedback', id: r.item },
      when: r.created,
    })
  return a
}
function projects() {
  return db.projects.length
    ? h`<div class="stack tight project-shortcuts">${db.projects.slice(0, 4).map((p) =>
        projectLink(
          p,
          h`<img src="/web/art/${p.cover}.webp" alt=""><div class="stack tight"><h3>${p.title}</h3>
 <small>已采用 ${p.count.adopted} / ${total(p)}　·　${p.count.gap} 项缺口</small>${progress(p.count.adopted, total(p))}</div>`,
          'mini-project',
        ),
      )}</div>`
    : h`<div class="stack"><img class="wide-art" src="/web/art/industry.webp" alt=""><p class="muted">按地区、指标和年度创建项目，从可用馆藏核对候选。</p>${btn('newProject', '新建生产项目')}</div>`
}
export function activities() {
  return [
    ...db.tasks.map((t) => [
      t.finished || t.created,
      taskLink(t, shorten(t.target, 42)),
      reviewed(t),
    ]),
    ...db.reviews.map((r) => [
      r.created,
      link('process', r.title, { mode: 'proof', id: r.task }),
      badge('复核'),
    ]),
    ...db.editions.map((e) => [
      e.created,
      link('delivery', e.record + ' · ' + e.reason, { mode: 'versions' }),
      badge('版本 v' + e.id),
    ]),
    ...db.notes.map((r) => [
      r.created,
      shorten(r.data.title || r.data.record || r.item),
      badge('工作记录', 'gray'),
    ]),
    ...db.submissions.map((s) => [
      s.reviewed || s.created,
      link('quality', s.title, { mode: 'projects', id: s.id }),
      badge('生产审核'),
    ]),
  ].sort((a, b) => b[0] - a[0])
}
function tasks(list, full = false) {
  const filter = ctx.q.filter || ''
  const filtered = list.filter(
    (x) =>
      (!filter || filter === x.kind || (filter === 'urgent' && x.urgent)) &&
      matches(ctx.q.q, x.title, x.detail, x.kind),
  )
  return filtered.length
    ? paged(
        filtered,
        (items) =>
          items.map((x) =>
            link(
              full ? 'home' : x.view,
              h`<div class="row">
 ${badge(x.kind, x.urgent ? 'bad' : x.kind.includes('缺口') ? 'warn' : '')}<strong class="grow">${shorten(x.title, 40)}</strong>
 ${x.when && h`<small>${date(x.when).slice(5)}</small>`}${icon('right')}</div><small>${shorten(x.detail, 64)}</small>`,
              full ? { ...ctx.q, id: x.key } : x.q,
              'todo-item ' + (full && ctx.q.id === x.key ? 'current' : ''),
            ),
          ),
        full ? 10 : 6,
      )
    : empty('当前没有待办', '新收资料、复核冲突和生产审核会在这里显示。', newTask())
}
function desk(list, q) {
  const item =
    list.find((x) => x.key === q.id) ||
    list.find(
      (x) =>
        (!q.filter || q.filter === x.kind || (q.filter === 'urgent' && x.urgent)) &&
        matches(q.q, x.title, x.detail),
    )
  return h`<div class="panel queue-grid">
 <aside class="stack tight">${[['', '全部待办'], ['urgent', '优先处理'], ...byCode(list, (x) => x.kind).map((k) => [k, k])].map(([k, t]) => link('home', h`${t} ${badge(list.filter((x) => !k || x.kind === k || (k === 'urgent' && x.urgent)).length, 'gray')}`, { mode: 'queue', filter: k }, 'row between ' + ((q.filter || '') === k ? 'active' : '')))}</aside>
 <section>${quick('q', '搜索当前队列')}${tasks(list, true)}</section>
 <section class="stack">${
   item
     ? h`<div class="row">${badge(item.kind)}${item.urgent && badge('优先处理', 'warn')}</div>
 <h2>${item.title}</h2><p class="note">${item.detail}</p>
 ${kv([
   ['工作项', item.key],
   ['记录时间', date(item.when)],
 ])}
 <form data-form="worknote" class="stack"><input type="hidden" name="item" value="${item.key}">${area('message', '跟进备注', note('task', 'todo-' + item.key)?.data.message, 5, '记录核对要点或下一步')}
 <div class="row"><button>保存备注</button>${link(item.view, '进入处理', item.q, 'button primary push')}</div></form>`
     : empty('没有选中工作项')
 }</section></div>`
}
forms.worknote = async ({ item, message }) => {
  await writeNote('task', 'todo-' + item, { message })
  await refresh()
  toast('已保存跟进备注')
}
function timeline() {
  const rows = Array.from({ length: 7 }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() - 6 + i)
    const all = db.tasks.filter(
      (t) => new Date(t.created * 1000).toDateString() === d.toDateString() && t.state === 'draft',
    )
    return {
      d: d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }),
      all: all.length,
      dupes: all.filter((t) => t.duplicate).length,
    }
  })
  const max = Math.max(1, ...rows.map((x) => x.all))
  return h`<div class="row muted">近 7 日　${badge('入馆')}${badge('重复原件', 'warn')}</div>
 <div class="timeline">${rows.map((r) => h`<div><strong>${r.all}</strong><svg viewBox="0 0 42 92" width="42" height="92"><rect x="2" y="${90 - (88 * r.all) / max}" width="20" height="${(88 * r.all) / max}" rx="2" fill="#45927d"/><rect x="25" y="${90 - (88 * r.dupes) / max}" width="12" height="${(88 * r.dupes) / max}" rx="2" fill="#d9ac65"/></svg><small>${r.d}</small></div>`)}</div>`
}

export function workbench(q) {
  const mode = q.mode || 'overview',
    list = queue()
  const nav = tabs(
    [
      ['overview', '综合概览', 'grid'],
      ['queue', '任务队列', 'list'],
      ['projects', '生产项目', 'layers'],
    ],
    mode,
  )
  const titleText =
    { overview: '综合工作台', queue: '任务队列', projects: '生产项目' }[mode] || '工作台'
  const top = title(
    titleText,
    [
      mode === 'overview' &&
        list.length > 0 &&
        link('home', '继续处理', { mode: 'queue' }, 'button'),
      newTask(),
    ],
    new Date().toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'long',
    }),
  )
  let body = desk(list, q)
  if (mode === 'overview') {
    const metrics = [
      ['我的待办', list.length, 'home', { mode: 'queue' }, 'list', ''],
      [
        '采集排队与运行',
        db.tasks.filter((x) => ['running', 'queued'].includes(x.state)).length,
        'acquire',
        {},
        'refresh',
        'blue',
      ],
      ['收录缺口', db.gaps.filter((x) => !coverage(x).record).length, 'gaps', {}, 'time', 'warn'],
      ['待生产审核', submitted().length, 'quality', { mode: 'projects' }, 'send', 'purple'],
    ]
    body = h`<div class="four">${metrics.map(([t, n, v, q, i, c]) => link(v, h`<div class="row between"><div>${t}<strong>${fmt(n)}</strong></div><span class="symbol ${c}">${icon(i)}</span></div>`, q, 'panel kpi'))}</div>
  <div class="desk-grid"><section class="panel">${section('待办事项', link('home', '进入队列 ›', { mode: 'queue' }))}
  ${tabs(
    [
      ['', '全部'],
      ...byCode(list, (x) => x.kind)
        .slice(0, 5)
        .map((k) => [k, k]),
    ],
    q.filter || '',
    'filter',
  )}${tasks(list)}</section>
  <section class="panel">${section('生产项目', link('home', '项目视图 ›', { mode: 'projects' }))}${projects()}</section>
  <section class="panel">${section('采集概况', link('sources', '运行监测 ›', { mode: 'monitor' }))}${timeline()}</section>
  <section class="panel">${section('最近动态', link('system', '查看全部 ›', { mode: 'log' }))}${activities()
    .slice(0, 5)
    .map(([t, text, state]) =>
      listRow(text, state, date(t)),
    )}${!activities().length && h`<p class="hint">尚无采集、复核或发布记录。</p>`}</section></div>`
  } else if (mode === 'projects') {
    body = h`<div class="panel">${section('项目进度', link('production', '打开数据生产', {}, 'button primary'))}
   ${db.projects.length ? db.projects.map((p) => listRow(projectLink(p, p.title), [progress(p.count.adopted, total(p)), projectLink(p)], '已采用 ' + p.count.adopted + ' / ' + total(p) + '　待核验 ' + p.count.pending + '　缺口 ' + p.count.gap)) : projects()}</div>`
  }
  return { title: titleText, body: h`${top}${nav}${body}` }
}

import {
  h,
  link,
  btn,
  icon,
  label,
  actions,
  changes,
  forms,
  fmt,
  select,
  badge,
  ctx,
  go,
  replace,
  empty,
  dialog,
  get,
  post,
  pager,
  area,
} from '/web/ui.js'
import { loadMeta } from '/web/data.js'
export const db = {
  tasks: [],
  reviews: [],
  gaps: [],
  projects: [],
  editions: [],
  sources: [],
  notes: [],
  submissions: [],
  extracts: [],
  mappings: [],
}
let metaDirty = true
export async function sync() {
  const [data, projects] = await Promise.all([
    get('state'),
    get('projects'),
    metaDirty ? loadMeta() : null,
  ])
  metaDirty = false
  for (const r of data.extracts) r.data = JSON.parse(r.fields)
  for (const m of data.mappings) m.data = JSON.parse(m.settings)
  for (const r of data.notes) r.data = JSON.parse(r.content)
  for (const e of data.editions) e.data = JSON.parse(e.payload)
  Object.assign(db, data, { projects })
}
export const invalidate = () => (metaDirty = true)
export const getTask = (id) => db.tasks.find((t) => t.id == id)
export const getSource = (id) => db.sources.find((s) => s.id == id)
export const src = (id) => getSource(id)?.name || '未登记'
export const latest = (id) => db.reviews.find((r) => r.task == id)
export const info = (rid) => db.extracts.find((x) => x.id == rid)?.data || {}
export const mapping = (rid) => db.mappings.find((x) => x.id == rid)?.data
export const taskName = (t) => latest(t.id)?.title || t.target
export const complete = () => db.tasks.filter((t) => t.state === 'draft')
export const note = (scope, id) => db.notes.find((r) => r.scope === scope && r.item === String(id))
export function writeNote(scope, id, content, previous = note(scope, id)?.id ?? null) {
  return post('note', { scope, item: String(id), content, previous })
}
export const accessLabel = {
  catalog: '仅目录',
  text: '开放文字与表格',
  file: '开放原件及内容',
  none: '已撤回',
}
export const decisionLabel = { checked: '已核对', conflict: '有冲突', rejected: '已退回' }
export const actionLabel = { add: '新增', correct: '更正', withdraw: '撤回' }
export const methods = { catalog: '登记书目', file: '本地上传', url: '网址采集' }
export const submitted = () => db.submissions.filter((r) => !r.decision)
export const publications = () =>
  db.editions.filter(
    (e, i) => db.editions.findIndex((x) => x.record === e.record) === i && e.action !== 'withdraw',
  )
export const marked = (t) => db.editions.find((e) => e.review === latest(t.id)?.id)
export const pending = () =>
  complete().filter((t) => !latest(t.id) || latest(t.id).decision === 'conflict')
export const ready = () =>
  complete().filter((t) => latest(t.id)?.decision === 'checked' && !marked(t))
export const stateLabels = { queued: '排队中', running: '运行中', failed: '失败', draft: '已入馆' }
export const status = (t) =>
  badge(stateLabels[t.state], { failed: 'bad', running: 'blue', queued: 'gray' }[t.state])
export function reviewed(t) {
  const r = latest(t.id)
  if (t.state !== 'draft') return status(t)
  if (!r) return badge(note('task', t.id)?.data?.values ? '加工中' : '待加工', 'warn')
  return badge(
    decisionLabel[r.decision],
    r.decision === 'checked' ? '' : r.decision === 'conflict' ? 'bad' : 'gray',
  )
}
export const matches = (needle, ...parts) =>
  !needle ||
  parts
    .filter((x) => x != null)
    .join(' ')
    .toLowerCase()
    .includes(needle.trim().toLowerCase())
export const taskMatches = (t, q) =>
  matches(
    q,
    t.id,
    t.target,
    t.sha256,
    src(t.source),
    taskName(t),
    info(latest(t.id)?.id).region,
    info(latest(t.id)?.id).topic,
  )
export const anySource = (id, title = '选择来源', required = true) =>
  h`<label>${title}<select name="source" ${required ? 'required' : ''}>${db.sources.length ? db.sources.map((s, i) => h`<option value="${s.id}" ${s.id == id || (!id && !i) ? 'selected' : ''}>${s.name}</option>`) : h`<option value="">请先登记来源</option>`}</select></label>`
export const sourceLink = (id) => link('sources', src(id), { mode: 'file', id })
export const taskLink = (t, title = taskName(t)) => link('acquire', title, { id: t.id })
export const recordLink = (t, title = '馆藏档案') =>
  link('holdings', title, { mode: 'record', id: t.id })
export const workLink = (t, title = '核对原件', mode = 'proof', cls = '') =>
  link('process', title, { mode, id: t.id }, cls)
export function title(text, actions = '', subtitle = '') {
  return h`<div class="row between section-head"><div><h1>${text}</h1>${subtitle && h`<p class="muted">${subtitle}</p>`}</div><div class="row">${actions}</div></div>`
}
export function tabs(list, active, key = 'mode', q = {}, view = ctx.view, cls = 'tabs') {
  return h`<nav class="${cls}">${list.map(([id, t, i]) => link(view, label(i, t), { ...q, [key]: id, page: null }, id === active ? 'active' : ''))}</nav>`
}
export function localTabs(list, active, key = 'tab', q = ctx.q) {
  return tabs(list, active, key, q, ctx.view, 'segments')
}
export const quick = (key = 'q', placeholder = '搜索名称、来源或编号') =>
  h`<form class="quick" data-form="quick">${icon('search')}<input name="${key}" value="${ctx.q[key]}" type="search" placeholder="${placeholder}" aria-label="${placeholder}"><button class="plain" aria-label="提交搜索">${icon('arrow')}</button></form>`
forms.quick = (values) =>
  go(
    ctx.view,
    { ...ctx.q, ...values, page: null, id: ctx.view === 'production' ? ctx.q.id : undefined },
    false,
    true,
  )
changes.filter = (v, el) => replace({ [el.name]: v, page: null })
export const sourceFilter = (q) =>
  select(
    'source',
    '来源',
    [['', '全部来源'], ...db.sources.map((s) => [s.id, s.name])],
    q.source,
    'filter',
  )
export const focusBtn = () =>
  btn('focus', label('pane', document.body.classList.contains('focus') ? '退出专注' : '专注模式'))
export const tools = (links = []) =>
  h`<div class="row tools">${links.map(([v, t, i, q]) => link(v, label(i, t), q || {}))}</div>`
export const section = (heading, action = '') =>
  h`<div class="row between section"><h2>${heading}</h2>${action}</div>`
export const progress = (x, n) =>
  h`<progress aria-label="进度" max="${n || 1}" value="${+x || 0}"></progress>`
export const total = (p) => p.metrics.length * p.regions.length * p.years.length
export const countSummary = (p) =>
  h`${p.regions.length} 个地区　·　${p.metrics.length} 项指标　·　${p.years.join('、')} 年`
export const projectLink = (p, text = '进入生产矩阵', cls = '') =>
  link('production', text, { mode: 'matrix', id: p.id }, cls)
export const libraryLink = (id, text) => link('holdings', text, { mode: 'record', public: id })
export const reasonNote = (label = '处理说明') =>
  area('reason', label, '', 3, '请输入本次处理的理由', true)
export function paged(items, render, size = 20, key = 'page') {
  const page = Math.max(0, +ctx.q[key] || 0)
  if (page && page * size >= items.length)
    return empty('本页已经没有记录', '', link(ctx.view, '返回第一页', { ...ctx.q, [key]: null }))
  return h`${render(items.slice(page * size, (page + 1) * size))}${pager(items.length, size, page, key)}`
}
export const noItems = (msg = '当前条件下没有匹配项') =>
  empty(
    msg,
    '可切换视图或清除筛选条件。',
    link(ctx.view, '重置条件', { mode: ctx.q.mode }, 'button'),
  )
export function submissionState(r) {
  return r.decision
    ? badge(r.decision === 'passed' ? '已通过' : '已退回', r.decision === 'passed' ? '' : 'bad')
    : badge('待审核', 'warn')
}
export const listRow = (title, tail, sub = '') =>
  h`<div class="row list-row"><div class="grow"><strong>${title}</strong>${sub && h`<div class="muted">${sub}</div>`}</div>${tail}</div>`
export function statsLine(stats) {
  return h`<div class="dashboard-stats panel">${stats.map(([t, n, i, c, v, q]) => {
    const b = h`<span class="symbol ${c}">${icon(i)}</span><div>${t}<strong>${fmt(n)}</strong></div>`
    return v ? link(v, b, q, 'row') : h`<div class="row">${b}</div>`
  })}</div>`
}
export const newTask = () => btn('newTask', label('plus', '新建任务'), '', 'primary')
actions.newTask = () =>
  dialog(
    '新建任务',
    h`<div class="stack">${btn('newSource', label('database', '登记来源'))}${btn('upload', label('folder', '导入本地资料'))}${btn('collectUrl', label('download', '网址采集'))}${btn('book', label('book', '登记书目'))}${btn('newProject', label('layers', '新建生产项目'))}${btn('gap', '登记收录缺口')}</div>`,
  )

// Only the latest visible edition can close a collection gap. A catalogue-only
// match still permits a follow-up request for the original.
export function coverage(g) {
  const found = publications()
    .map((e) => e.data)
    .find(
      (d) =>
        d.title === g.title &&
        src(g.source) === d.source &&
        (g.year == null || g.year === d.year) &&
        (!g.region || g.region === d.region) &&
        (!g.topic || g.topic === d.topic),
    )
  return {
    record: found?.id,
    open: !found || found.access === 'catalog',
    status: !found ? g.status : found.access === 'catalog' ? '已登记目录' : '已收录',
  }
}

import {
  h,
  $,
  $$,
  link,
  btn,
  label,
  actions,
  changes,
  forms,
  inputs,
  fmt,
  table,
  select,
  field,
  tick,
  badge,
  ctx,
  go,
  toast,
  empty,
  dialog,
  kv,
  get,
  post,
  url,
  date,
  area,
  refresh,
  hide,
  csv,
} from '/web/ui.js'
import {
  meta,
  name,
  metric,
  themes,
  byCode,
  definition,
  chart,
  flag,
  shownUnit,
  value,
} from '/web/data.js'
import {
  db,
  getTask,
  taskName,
  complete,
  note,
  writeNote,
  matches,
  recordLink,
  workLink,
  title,
  tabs,
  localTabs,
  quick,
  section,
  progress,
  reasonNote,
  paged,
  noItems,
  listRow,
  statsLine,
  focusBtn,
  projectLink,
  countSummary,
  total,
  libraryLink,
} from './core.js'
import { gapForm } from './acquisition.js'

const subtabs = [
  ['candidates', '候选比较'],
  ['spec', '指标口径'],
  ['calc', '计算与估算'],
  ['changes', '版本变化'],
  ['history', '采用历史'],
]
const text = {
  pending: '待核验',
  gap: '数据缺口',
  draft: '采用草稿',
  adopted: '已采用',
  stale: '待重核',
  revoke: '已撤销',
}
const severity = { pending: 'warn', gap: 'bad', stale: 'bad', draft: 'blue', revoke: 'gray' }
const tag = (s) => badge(text[s], severity[s])
const presetRegions = ['KOR', 'JPN', 'DEU', 'USA', 'FRA', 'IND', 'BRA', 'GBR']
const projectById = (id) => (id ? db.projects.find((p) => p.id == id) : db.projects[0])
const create = () => btn('newProject', label('plus', '新建生产项目'), '', 'primary')
const templateOptions = () =>
  themes.filter((t) => t.metrics.length && t.metrics.every((m) => meta.defs[m]))
const projectProgress = (p) =>
  h`<div class="row"><strong class="percent">${fmt((100 * p.count.adopted) / total(p), 0)}%</strong>${progress(p.count.adopted, total(p))}<small>已采用 ${p.count.adopted} / ${total(p)}</small></div>`
const cover = (p) =>
  h`<div class="illustration"><img src="/web/art/${p.cover}.webp" alt=""><span>${p.years[0]}${p.years.length > 1 ? '—' + p.years.at(-1) : ''} 年 · ${p.regions.length} 个地区</span></div>`
const projectSummary = (p) =>
  kv([
    ['项目名称', p.title],
    ['编制说明', p.description],
    ['地区', p.regions.map(name).join('、')],
    ['指标', p.metrics.map((m) => m.label + '（' + m.unit + '）').join('、')],
    ['目标年度', p.years.join('、')],
    ['已采用', p.count.adopted],
    ['待核验', p.count.pending],
    ['缺口', p.count.gap],
    ['采用草稿', p.count.draft],
    ['待重核', p.count.stale],
  ])
actions.summary = (id) => {
  const p = projectById(id)
  dialog(
    '项目概况',
    h`<div class="stack">${cover(p)}${projectSummary(p)}${projectProgress(p)}
 <div class="row">${link('production', '专题编排', { mode: 'outline', id: p.id }, 'button')}${btn('copyProject', '复制项目范围', p.id)}${projectLink(p, '进入生产矩阵', 'button primary push')}</div></div>`,
    'drawer',
  )
}
actions.copyProject = (id) => openProject(null, projectById(id))
actions.newProject = (id) => openProject(id)
function openProject(key, p) {
  const available = templateOptions()
  const t = available.find((x) => x.id === key)
  const regions = p?.regions || (t ? presetRegions.filter((r) => meta.regions[r]) : [])
  const metrics = p?.metrics.map((m) => m.id) || t?.metrics || []
  const years = p?.years || (meta.years.includes(2024) && t ? [2024] : meta.years.slice(0, 1))
  const name = p ? p.title + ' · 副本' : t?.name || ''
  dialog(
    '新建生产项目',
    h`<form data-form="project" id="newProject" class="stack">
 <div class="row"><strong>选择范围模板</strong>${available.map((a) => btn('newProject', a.name, a.id, 'small ' + (key === a.id ? 'active' : '')))}${btn('newProject', '自定义', '', 'small')}</div>
 ${!meta.metrics.length && h`<div class="note warn">还没有指标。可先在资料加工中核对一张统计表，建立指标和候选记录。${link('process', '前往资料加工')}</div>`}
 <div class="two">${field('title', '项目名称', name, '如 世界制造业 · 年度样本', true)}
 ${field('years', '目标年份，多个年份用逗号分隔', years.join(', '), '如 2023, 2024', true)}</div>
 <div class="two">
 <div class="stack tight"><label>国家与地区<input data-input="checklist" type="search" placeholder="搜索地区或代码"></label>
 <div class="checklist">${Object.keys(meta.regions)
   .sort((a, b) => regions.includes(b) - regions.includes(a) || a.localeCompare(b))
   .map((k) => tick('region', nameFor(k), regions.includes(k), k))}</div>
 ${field('custom', '其他地区代码或名称', '', '用逗号分隔')}</div>
 <div class="stack tight"><label>目标指标<input type="search" data-input="checklist" placeholder="搜索指标或代码"></label>
 <div class="checklist">${[...meta.metrics].sort((a, b) => metrics.includes(b.id) - metrics.includes(a.id)).map((d) => tick('metric', d.label + ' · ' + d.id, metrics.includes(d.id), d.id))}</div>
 <label>项目封面${select(
   'cover',
   '项目封面',
   themes.map((t) => [t.id, t.name]),
   p?.cover || t?.id,
 )}</label></div></div>
 ${field('description', '编制说明', p?.description || t?.desc, '说明采用口径、范围和用途')}
 <div class="row"><p class="hint grow">模板只预填范围，创建后从实际馆藏匹配候选。复制范围不会继承采用结果。</p><button class="primary">创建并进入矩阵</button></div></form>`,
    'large',
  )
}
const nameFor = (k) => (name(k) === k ? k : name(k) + ' · ' + k)
inputs.checklist = (v, el) =>
  $$('label', el.closest('label').nextElementSibling).forEach(
    (l) => (l.hidden = !matches(v, l.textContent)),
  )
forms.project = async (v, form) => {
  const f = new FormData(form),
    parts = (s) =>
      s
        .split(/[，,、\n]/)
        .map((s) => s.trim())
        .filter(Boolean)
  const regions = [...new Set([...f.getAll('region'), ...parts(v.custom)])]
  const metrics = f.getAll('metric')
  const years = parts(v.years).map(Number)
  if (!regions.length || !metrics.length || !years.length)
    throw new Error('请选择至少一个地区、指标和年份')
  const id = await post('project', {
    title: v.title,
    metrics,
    years,
    regions,
    description: v.description,
    cover: v.cover,
  })
  await go('production', { mode: 'matrix', id })
  toast('生产项目已创建')
}
function cards(q) {
  const all = db.projects
  const sum = (k) => all.reduce((n, p) => n + p.count[k], 0)
  const list = all.filter(
    (p) =>
      (!q.state || p.count[q.state]) &&
      matches(q.q, p.title, p.description, ...p.metrics.map((d) => d.label)),
  )
  const mode = q.layout || 'cards'
  const stats = [
    ['生产项目', all.length, 'layers'],
    ['目标记录', all.reduce((n, p) => n + total(p), 0), 'table', 'blue'],
    ['已采用', sum('adopted'), 'check'],
    ['待核验', sum('pending'), 'time', 'warn'],
    ['数据缺口', sum('gap'), 'bell', 'bad'],
    ['待重核', sum('stale'), 'refresh', 'purple'],
  ]
  if (!all.length)
    return h`${statsLine(stats)}<section class="panel stack">
 ${section('从现有馆藏建立第一个项目', create())}
 <p class="hint">选择下列模板预填指标与年度，或自定义项目范围。采用状态从空白开始。</p>
 <div class="three">${templateOptions().map((t) => h`<div class="project-card panel"><img src="/web/art/${t.id}.webp" alt=""><div class="stack"><h2>${t.name}</h2><p>${t.desc}</p>${btn('newProject', '使用这个模板', t.id)}</div></div>`)}</div>
 ${!meta.metrics.length && empty('先准备统计资料', '当前没有已安装的统计选集。将原始表格导入并完成标准化与复核，即可作为生产候选使用。', link('process', '进入资料加工', {}, 'button'))}</section>`
  return h`${statsLine(stats)}
 <div class="row between">${tabs(
   [
     ['', '全部项目'],
     ['pending', '待核验'],
     ['gap', '存在缺口'],
     ['draft', '有草稿'],
     ['stale', '待重核'],
   ],
   q.state || '',
   'state',
   q,
 )}
 ${quick('q', '搜索项目或指标')}${localTabs(
   [
     ['cards', '卡片', 'grid'],
     ['list', '列表', 'list'],
   ],
   mode,
   'layout',
 )}</div>
 ${
   !list.length
     ? noItems()
     : mode === 'cards'
       ? h`<div class="three projects">${list.map(
           (p) => h`<article class="panel project-card">${cover(p)}
 <div class="stack tight"><div class="row between"><h2>${p.title}</h2>${badge(p.count.adopted === total(p) ? '已齐备' : '生产中')}</div>
 <p class="muted">${countSummary(p)}</p>
 ${projectProgress(p)}
 <div class="row"><span>待核验 ${p.count.pending}</span>${badge('缺口 ' + p.count.gap, p.count.gap ? 'bad' : 'gray')}${p.count.stale > 0 && tag('stale')}</div>
 <div class="row between task-footer">${btn('summary', '项目概况', p.id, 'plain small')}${projectLink(p, label('right', '进入生产矩阵'), 'button')}</div></div>
 </article>`,
         )}</div>`
       : h`<div class="panel">${table(
           ['项目名称', '范围', '采用进度', '待核验', '缺口', '操作'],
           list.map((p) => [
             btn('summary', p.title, p.id, 'plain'),
             countSummary(p),
             projectProgress(p),
             p.count.pending,
             p.count.gap,
             projectLink(p),
           ]),
         )}</div>`
 }
 <section class="panel">${section('优先处理', link('quality', '审核队列 ›', { mode: 'projects' }))}
 ${list.map((p) => ['stale', 'pending', 'gap'].filter((k) => p.count[k]).map((k) => listRow(p.title, h`${tag(k)}　${p.count[k]}　${link('production', '查看明细', { mode: 'matrix', id: p.id, layout: 'issues', state: k })}`)))}
 ${!sum('stale') && !sum('pending') && !sum('gap') && h`<p class="muted">没有待核验项或缺口。</p>`}</section>`
}

let projectData,
  activeRows = [],
  currentCell,
  currentCandidate
const currentProject = () => ({ ...projectData.project, count: projectData.count })
const currentCells = () => projectData.rows
const coordKey = (r, m, y) => JSON.stringify([r, m, +y])
const sameCell = (c, x) => c.metric === x.metric && c.year == x.year && c.region === x.region
const keyParams = (c) => ({
  id: currentProject().id,
  region: c.region,
  metric: c.metric,
  year: c.year,
})
// Keep unsaved reasoning in this tab only. A new adoption or source version invalidates it.
const pendingChoices = new Map()
const pendingKey = (c) =>
  JSON.stringify([currentProject().id, c.region, c.metric, c.year, c.latest?.id])
const rememberSelection = () => {
  if (currentCandidate && currentCell)
    pendingChoices.set(pendingKey(currentCell), {
      key: currentCandidate.key,
      reason: $('#adoptReason')?.value || '',
    })
}
inputs.choice = rememberSelection
export function productionRoute(q, mode) {
  const options = { id: q.id, mode }
  if (!['verify', 'calculate', 'matrix', 'missing', 'changes', 'outline'].includes(mode))
    return { mode }
  if (!['verify', 'calculate', 'matrix', 'missing', 'changes', 'outline'].includes(q.mode))
    return options
  const context = {
    ...options,
    year: q.year,
    region: q.region,
    metric: q.metric,
    layout: q.mode === 'missing' ? 'issues' : q.layout,
    state: q.mode === 'missing' ? 'gap' : q.state,
    raw: q.raw,
    q: q.q,
    matrixPage: q.mode === 'matrix' || q.mode === 'missing' ? q.page : q.matrixPage,
  }
  if (mode === 'matrix') return { ...context, page: context.matrixPage, matrixPage: null }
  return context
}
const verifyParams = (c) => ({ ...productionRoute(ctx.q, 'verify'), ...keyParams(c) })
const spec = (c) => currentProject().metrics.find((m) => m.id === c.metric)
const suitable = (c, def = spec(c)) => c.candidates.filter((v) => v.unit === def?.unit)
const candidate = (c, def = spec(c)) => {
  const valid = suitable(c, def)
  return valid.find((v) => v.key === c.latest?.candidate.key) || valid[0]
}
const cellTitle = (c) => name(c.region) + ' · ' + spec(c).label + ' · ' + c.year + ' 年'
const cellLink = (c, t, tab = 'candidates', cls = '') =>
  link('production', t, { ...verifyParams(c), tab }, cls)
const number = (r, raw = false) => (!r ? '—' : raw ? String(r.value) : value(r.value, r.unit))
const amount = (r, raw = false) =>
  r ? number(r, raw) + ' ' + (raw ? r.unit : shownUnit(r.unit)) : '—'
const projectPath = (p) => h`<div class="row project-path">
 ${select(
   'id',
   '切换生产项目',
   db.projects.map((x) => [x.id, x.title]),
   p.id,
   'projectSwitch',
 )}
 ${badge(p.years.join('、') + ' 年')}<span class="muted">${p.regions.length} 个地区　/　${p.metrics.length} 项指标</span>
 <details class="work-menu push"><summary>项目工具 ${label('down', '')}</summary>
 <div class="stack tight">${btn('summary', '项目概况', p.id, 'plain')}
 ${[
   ['projects', '项目中心'],
   ['metrics', '指标与口径'],
   ['missing', '数据缺口'],
   ['changes', '变更与修订'],
   ['outline', '专题编排'],
 ].map(([mode, t]) =>
   link('production', t, productionRoute({ ...ctx.q, id: p.id }, mode), 'button plain'),
 )}
 </div></details></div>`
changes.projectSwitch = (id) => go('production', { mode: ctx.q.mode, id })
const matrixViews = [
  ['area', '国家 × 指标'],
  ['years', '国家 × 年份'],
  ['measures', '指标 × 年份'],
  ['issues', '问题清单'],
]
function matrix(q) {
  const p = currentProject(),
    all = currentCells()
  const layout = q.layout || 'area'
  const m = p.metrics.find((m) => m.id === q.metric)?.id || p.metrics[0].id
  const region = p.regions.includes(q.region) ? q.region : p.regions[0]
  const y = p.years.find((y) => y == q.year) || p.years.at(-1)
  const raw = q.raw === '1'
  const modes = [
    ['', '全部'],
    ['adopted', '已采用'],
    ['pending', '待核验'],
    ['draft', '草稿'],
    ['gap', '数据缺口'],
    ['stale', '待重核'],
  ]
  const axis =
    layout === 'area'
      ? select(
          'year',
          '目标年份',
          p.years.map((y) => [y, y + ' 年 · 目标']),
          y,
          'filter',
        )
      : layout === 'years'
        ? select(
            'metric',
            '指标',
            p.metrics.map((m) => [m.id, m.label]),
            m,
            'filter',
          )
        : layout === 'measures'
          ? select(
              'region',
              '国家或地区',
              p.regions.map((r) => [r, nameFor(r)]),
              region,
              'filter',
            )
          : ''
  const match = (c) => matches(q.q, name(c.region), c.region, c.metric, spec(c).label, c.year)
  const cells = all.filter(
    (c) =>
      match(c) &&
      (layout === 'issues'
        ? c.state !== 'adopted'
        : layout === 'area'
          ? c.year === y
          : layout === 'years'
            ? c.metric === m
            : c.region === region),
  )
  const visible = (activeRows = cells.filter((c) => !q.state || q.state === c.state))
  const lookup = new Map(visible.map((c) => [coordKey(c.region, c.metric, c.year), c]))
  const cols = layout === 'area' ? p.metrics : p.years
  const names = layout === 'measures' ? p.metrics : p.regions
  const pickCell = (c) =>
    h`<input class="matrix-pick" type="checkbox" name="entry" value="${c.index}" data-change="countPicks" aria-label="选择 ${cellTitle(c)}">`
  const cell = (c) =>
    c
      ? h`<div class="observation ${c.state}">${pickCell(c)}
 ${btn('inspectCell', h`<strong>${number(candidate(c), raw)}</strong><small>${text[c.state]}${c.candidates.length > 1 ? ' · ' + c.candidates.length + ' 个来源' : ''}</small>`, c.index, 'plain', cellTitle(c))}
 </div>`
      : h`<span class="muted">·</span>`
  const grid = names
    .map((row) => {
      const sub = cols.map((col) =>
        layout === 'area'
          ? lookup.get(coordKey(row, col.id, y))
          : layout === 'years'
            ? lookup.get(coordKey(row, m, col))
            : lookup.get(coordKey(region, row.id, col)),
      )
      return { row, sub }
    })
    .filter((r) => r.sub.some(Boolean))
  const panel =
    layout === 'issues'
      ? paged(
          visible,
          (items) =>
            table(
              ['选择', '国家与地区', '指标', '年份', '候选值', '状态', '处理'],
              items.map((c) => [
                pickCell(c),
                nameFor(c.region),
                spec(c).label,
                c.year,
                amount(candidate(c), raw),
                tag(c.state),
                cellLink(c, c.state === 'gap' ? '处理缺口' : '核对候选'),
              ]),
              'dense',
            ),
          50,
        )
      : paged(
          grid,
          (items) =>
            table(
              [
                layout === 'measures' ? '指标' : '国家与地区',
                ...cols.map((col) =>
                  layout === 'area'
                    ? h`${col.label}<p class="muted">${raw ? col.unit : shownUnit(col.unit)}</p>`
                    : col + ' 年',
                ),
              ],
              items.map(({ row, sub }) => [
                btn(
                  'pickMatrixRow',
                  layout === 'measures'
                    ? h`${row.label}<small> ${raw ? row.unit : shownUnit(row.unit)}</small>`
                    : h`${name(row)} <small>${row}</small>`,
                  JSON.stringify(sub.filter(Boolean).map((c) => c.index)),
                  'plain small',
                ),
                ...sub.map(cell),
              ]),
              'matrix-table',
            ),
          35,
        )
  return h`<section class="panel matrix">
 <div class="row between">${localTabs(matrixViews, layout, 'layout')}
 <div class="row">${axis}${select(
   'raw',
   '数值格式',
   [
     ['', '展示数值'],
     ['1', '原始数值'],
   ],
   q.raw,
   'filter',
 )}</div></div>
 <div class="row between">${tabs(
   modes
     .filter(([k]) => !k || cells.some((c) => c.state === k))
     .map(([k, t]) => [k, t + ' ' + cells.filter((c) => !k || c.state === k).length]),
   q.state || '',
   'state',
   q,
 )}
 ${quick('q', '国家、指标或代码')}</div>
 ${visible.length ? panel : noItems('没有匹配的目标记录')}
 <div class="row matrix-footer">${btn('allMatrix', '选择本页', '', 'small plain')}<span id="matched">匹配 ${visible.length} 项　·　已选 0 项</span>${btn('clearMatrix', '清空选择', '', 'small plain')}
 ${btn('matchSources', '匹配馆藏', '', 'push')}${btn('batchDraft', '生成采用草稿', '', 'primary')}</div>
 </section><p class="hint">点击单元格核对候选，点击行名选择整行。数值沿用来源单位，美元金额按需换算为亿美元。多来源按项核对，缺失值不补零。</p>`
}
const checkedCells = () => $$('input[name=entry]:checked').map((el) => currentCells()[+el.value])
changes.countPicks = () => {
  if ($('#matched'))
    $('#matched').textContent =
      '匹配 ' + activeRows.length + ' 项　·　已选 ' + checkedCells().length + ' 项'
}
function checkItems(els, clear = false) {
  const checked = !clear && !els.every((el) => el.checked)
  els.forEach((el) => (el.checked = checked))
  changes.countPicks()
}
actions.pickMatrixRow = (ids) =>
  checkItems(
    JSON.parse(ids)
      .map((i) => $('input[name=entry][value="' + i + '"]'))
      .filter(Boolean),
  )
actions.allMatrix = () => checkItems($$('input[name=entry]'))
actions.clearMatrix = () => checkItems($$('input[name=entry]'), true)
actions.matchSources = async () => {
  const ids = checkedCells().map((c) => c.index)
  const p = currentProject()
  const fresh = await get('matrix', { id: p.id })
  const rows = (ids.length ? ids : activeRows.map((c) => c.index)).map((i) => fresh.rows[i])
  dialog(
    '馆藏匹配结果',
    h`<div class="stack">
 ${kv([
   ['匹配目标', rows.length],
   ['无同口径记录', rows.filter((c) => c.state === 'gap').length],
   ['单一候选', rows.filter((c) => c.candidates.length === 1).length],
   ['多个候选', rows.filter((c) => c.candidates.length > 1).length],
   ['依据发生变化', rows.filter((c) => c.state === 'stale').length],
 ])}
 <p class="note">从当前只读选集和已核对的加工记录重新匹配。匹配结果不会自动采用。</p>${btn('refresh', '刷新矩阵', '', 'primary')}</div>`,
  )
}
const entry = (c, v) => ({
  region: c.region,
  metric: c.metric,
  year: c.year,
  previous: c.latest?.id ?? null,
  key: v?.key,
})
actions.batchDraft = () => {
  const selected = checkedCells()
  if (!selected.length) throw new Error('请先勾选目标记录')
  if (selected.length > 500) throw new Error('每次最多处理 500 项，请按地区或年份分批选择')
  const entries = selected
    .filter((c) => c.state === 'pending' && c.candidates.length === 1 && candidate(c))
    .map((c) => entry(c, candidate(c)))
  dialog(
    '批量生成采用草稿',
    h`<div class="stack"><p>选中 ${selected.length} 项，可生成 ${entries.length} 份草稿。</p>
 <p class="note">跳过多来源、缺口、已有草稿、待重核和已采用的记录。草稿需要逐条确认。</p>
 ${entries.length > 0 && btn('confirmBatch', '生成 ' + entries.length + ' 份草稿', '', 'primary')}</div>`,
  )
  actions.confirmBatch = async () => {
    await post('decide', { project: currentProject().id, decision: 'draft', entries })
    await refresh()
    toast('草稿已生成')
  }
}
actions.exportMatrix = () => {
  const selected = checkedCells()
  const rows = selected.length ? selected : activeRows
  csv(currentProject().title + '-生产矩阵', [
    [
      '地区',
      '代码',
      '指标',
      '指标代码',
      '年份',
      '状态',
      '候选原值',
      '原始单位',
      '来源',
      '定位',
      '依据',
      '采用理由',
    ],
    ...rows.map((c) => {
      const item = candidate(c)
      return [
        name(c.region),
        c.region,
        spec(c).label,
        c.metric,
        c.year,
        text[c.state],
        item?.value,
        item?.unit,
        item?.source,
        item?.locator,
        item?.kind,
        c.latest?.reason,
      ]
    }),
  ])
}

function showCandidate(v, chosen) {
  return h`<section class="candidate stack tight ${chosen?.key === v.key ? 'selected' : ''}">
 <div class="row between"><strong>${v.source}</strong>${flag(v.kind)}<strong class="push">${amount(v)}</strong></div>
 <div class="row muted">${v.locator}　${v.position} ${v.version && badge(v.version, 'gray')}</div>
 ${v.note && h`<span class="muted">${v.note}</span>`}
 <div class="row">${candidateLink(v)}
 ${v.unit !== spec(currentCell).unit ? badge('单位不符', 'bad') : btn('selectCandidate', chosen?.key === v.key ? '当前候选' : '选用此候选', v.key, 'small push')}</div></section>`
}
function candidateLink(v) {
  if (v.task)
    return h`${recordLink(getTask(v.task))}${workLink(getTask(v.task), '加工结果', 'normalize')}`
  return h`${libraryLink(v.id, '馆藏档案')}${btn('baseSpec', '查看依据', v.metric, 'small plain')}`
}
function gapActions(c) {
  return h`<div class="stack">
 <div class="note warn">没有满足该项目地区、指标、年份及单位要求的可用观测。保留缺口，取得资料后重新匹配。</div>
 <div class="row">${btn('cellGap', '登记补采', c.index, 'primary')}${btn('reprocess', '申请补加工', c.index)}
 ${link('holdings', '检索馆藏', { scope: 'public', q: name(c.region) + ' ' + spec(c).label })}</div></div>`
}
actions.cellGap = (i) => {
  const c = currentCells()[i]
  gapForm({
    title: cellTitle(c),
    region: c.region,
    topic: c.metric,
    year: c.year,
    status: '待核实',
  })
}
actions.reviewReminder = (i) => {
  const c = currentCells()[i],
    p = currentProject()
  dialog(
    '建立复核提醒',
    h`<form class="stack" data-form="reminder"><h3>${cellTitle(c)}</h3>
 ${area('message', '需复核事项', '', 4, '例如 来源新版本发布后，重新核对历史读数', true)}
 <p class="hint">该提醒将进入工作台任务队列。</p><button class="primary">保存提醒</button></form>`,
  )
  forms.reminder = async ({ message }) => {
    if (!message.trim()) throw new Error('请填写需复核事项')
    await writeNote('request', crypto.randomUUID(), {
      record: cellTitle(c),
      message,
      kind: '复核提醒',
      project: p.id,
      coordinates: { ...keyParams(c), tab: 'changes' },
    })
    await refresh()
    toast('复核提醒已放入工作台任务队列')
  }
}
actions.reprocess = (i) => {
  const c = currentCells()[i]
  dialog(
    '申请补加工',
    h`<form class="stack" data-form="reprocess"><p>${cellTitle(c)}</p>
 <input type="hidden" name="index" value="${i}">${area('message', '待核对或补加工内容', '', 4, '说明缺少的表格、列或单位', true)}
 ${select('task', '关联原件', [['', '暂不指定原件'], ...complete().map((t) => [t.id, taskName(t)])])}<button class="primary">提交申请</button></form>`,
  )
}
forms.reprocess = async ({ index, message, task }) => {
  const c = currentCells()[index]
  await writeNote('request', crypto.randomUUID(), {
    record: cellTitle(c),
    message,
    task,
    kind: '补加工',
    project: currentProject().id,
    coordinates: keyParams(c),
  })
  hide()
  toast('已提交到任务队列')
}
actions.inspectCell = (i) => {
  const c = currentCells()[+i]
  currentCell = c
  currentCandidate = candidate(c)
  dialog(
    cellTitle(c),
    h`<div class="stack"><div class="row">${tag(c.state)} ${badge(c.metric, 'gray')}</div>
 ${
   !currentCandidate
     ? gapActions(c)
     : h`<div class="note"><small>当前匹配值</small><h2>${amount(currentCandidate)}</h2>原值 ${amount(currentCandidate, true)}</div>
 ${kv([
   ['来源', currentCandidate.source],
   ['候选数量', c.candidates.length],
   ['类型', flag(currentCandidate.kind)],
   ['版本', currentCandidate.version],
   ['来源定位', currentCandidate.locator],
   ['采用理由', c.latest?.reason],
 ])}`
 }
 ${c.state === 'stale' && h`<p class="note warn">原依据已变化。旧值 ${amount(c.latest.candidate, true)}，请重新核对。</p>`}
 ${cellLink(c, '进入核验与计算', 'candidates', 'button primary')}${cellLink(c, '查看采用历史', 'history', 'button')}
 ${currentCandidate && candidateLink(currentCandidate)}</div>`,
    'drawer',
  )
}
actions.selectCandidate = (key) => {
  const v = currentCell.candidates.find((v) => v.key === key)
  if (!v) return
  currentCandidate = v
  rememberSelection()
  return refresh()
}
function proposed(c, v, reason = '') {
  if (!v) return h`<h3>采用结果</h3>${gapActions(c)}`
  return h`<div class="row between"><h2>拟采用结果</h2>${flag(v.kind)}</div>
 <strong class="proposed-value">${amount(v)}</strong><small>${cellTitle(c)}</small><hr>
 ${kv([
   ['项目', currentProject().title],
   ['指标代码', c.metric],
   ['原值', String(v.value)],
   ['原始单位', v.unit],
   ['来源', v.source],
   ['来源版本', v.version],
   ['依据定位', v.position || v.locator],
 ])}
 ${c.latest && h`<p class="note ${c.state === 'stale' ? 'warn' : ''}">${tag(c.state)} 原记录　${amount(c.latest.candidate, true)}<br>${c.latest.reason}</p>`}
 <label>采用或修订理由<textarea data-input="choice" id="adoptReason" name="reason" rows="4" maxlength="800" placeholder="说明核对口径、原值和使用理由">${reason}</textarea></label>
 <div class="row">${c.latest?.decision !== 'adopted' && btn('decide', '存草稿', 'draft')}
 ${btn('decide', c.latest?.decision === 'adopted' ? '修订采用' : '确认采用', 'adopted', 'primary')}
 ${c.latest && c.latest.decision !== 'revoke' && btn('decide', '撤销记录', 'revoke', 'danger small plain')}</div>
 ${c.state === 'adopted' && c.latest.candidate.key === v.key && referenceButton('references', c.latest.id)}`
}
actions.decide = async (decision) => {
  const reason = $('#adoptReason')?.value.trim() || ''
  if (!reason && decision !== 'draft') throw new Error('请填写本次采用、修订或撤销的理由')
  const c = currentCell,
    v = currentCandidate
  if (!v && decision !== 'revoke') throw new Error('请先选择同口径候选')
  const send = async () => {
    await post('decide', { project: currentProject().id, decision, reason, entries: [entry(c, v)] })
    pendingChoices.delete(pendingKey(c))
    await refresh()
    toast('已保存 · ' + text[decision])
  }
  if (decision === 'draft') return send()
  dialog(
    decision === 'revoke' ? '撤销当前记录' : '确认采用记录',
    h`<div class="stack">
 ${kv([
   ['生产项目', currentProject().title],
   ['目标', cellTitle(c)],
   ['来源', decision === 'revoke' ? c.latest.candidate.source : v.source],
   ['原值', amount(decision === 'revoke' ? c.latest.candidate : v, true)],
   ['理由', reason],
 ])}
 <p class="note">此次操作将新增一条采用历史，影响关联计算与审核版本。馆藏原始记录保持不变。</p>
 ${btn('confirmChoice', decision === 'revoke' ? '确认撤销' : '确认保存采用', '', 'primary')}</div>`,
  )
  actions.confirmChoice = send
}
actions.viewProof = () => {
  if (!currentCell) return
  const list = currentCell.candidates
  const ordered = currentCandidate
    ? [currentCandidate, ...list.filter((v) => v !== currentCandidate)]
    : list
  dialog(
    '原始证据',
    h`<div class="stack evidence-list"><strong>${cellTitle(currentCell)}</strong>
    ${ordered.length ? ordered.map(proof) : gapActions(currentCell)}</div>`,
    'drawer evidence-drawer',
  )
}
function proof(v) {
  return h`<div class="panel stack"><div class="row between"><h3>${v.source}</h3>${flag(v.kind)}</div>
 ${kv([
   ['版本', v.version],
   ['指标', v.metric],
   ['地区与年份', name(v.region) + ' · ' + v.year],
   ['数值', amount(v, true)],
   ['原单元格', v.original && v.original + ' ' + v.originalUnit],
   ['地区原名', v.originalRegion],
   ['换算倍数', v.scale],
   ['换算依据', v.conversion],
   ['原始定位', v.locator],
   ['表内位置', v.position],
   ['脚注', v.note],
   ['证据文件', v.evidence],
   ['采集时许可', v.terms],
   ['当前许可', v.current_terms],
   ['原件摘要', v.sha256],
 ])}
 ${v.kind === 'legacy' && !v.evidence && h`<p class="note warn">历史沿用读数没有提供原表行号。可按来源、指标代码、地区与年份追溯。</p>`}
 <div class="row">${candidateLink(v)}</div></div>`
}
actions.baseSpec = async (code) => {
  if (meta.defs[code]?.domain === 0)
    return dialog(
      '馆内加工指标',
      kv([
        ['代码', code],
        ['单位', metric(code).unit],
        ['名称', metric(code).label],
      ]),
    )
  const d = (await get('statistics', { metrics: code })).definitions[code]
  dialog('指标定义与原始来源', definition(d), 'large')
}
function historyRows(list) {
  return list.length
    ? table(
        ['处理时间', '目标', '决定', '原值', '来源与版本', '处理理由'],
        list.map((x) => [
          date(x.created),
          cellLink(x, cellTitle(x), 'history'),
          tag(x.decision),
          amount(x.candidate, true),
          x.candidate.source + ' · ' + (x.candidate.version || ''),
          x.reason || '—',
        ]),
        'dense',
      )
    : empty('尚无采用记录')
}

async function calculation(c) {
  const p = currentProject()
  const a = currentCells().find(
    (x) => x.region === c.region && x.year === c.year && x.metric === 'NV.IND.MANF.CD',
  )
  if (!a)
    return empty(
      '当前项目没有制造业增加值',
      '人均制造业增加值需要同地区、同年金额和人口。其他指标可以在原始证据中核对估算方法。',
      link('production', '查看生产项目'),
    )
  const sources = db.projects.filter(
    (x) =>
      x.metrics.some((m) => m.id === 'SP.POP.TOTL') &&
      x.regions.includes(c.region) &&
      x.years.includes(c.year),
  )
  const other =
    sources.find((x) => x.id == ctx.q.population) ||
    sources.find((x) => x.id === p.id) ||
    sources[0]
  const data = other
    ? other.id === p.id
      ? projectData
      : await get('matrix', { id: other.id })
    : null
  const b = data?.rows.find(
    (x) => x.region === c.region && x.year === c.year && x.metric === 'SP.POP.TOTL',
  )
  const total = sameCell(a, c) ? currentCandidate : candidate(a)
  const people = b
    ? other.id === p.id && sameCell(b, c)
      ? currentCandidate
      : candidate(
          b,
          other.metrics.find((d) => d.id === b.metric),
        )
    : meta.defs['SP.POP.TOTL']?.domain
      ? (
          await get('statistics', { metrics: 'SP.POP.TOTL', regions: c.region, years: c.year })
        ).rows.find((x) => x.source === metric('SP.POP.TOTL').source)
      : null
  const result = +people?.value > 0 && total ? total.value / people.value : null
  const adopted = (x, v) => x?.state === 'adopted' && x.latest.candidate.key === v?.key
  const ready = result != null && adopted(a, total) && adopted(b, people)
  const list = projectData.calculations.filter(
    (x) => x.inputs[0].region === c.region && x.inputs[0].year === c.year,
  )
  const byProject = other
    ? select(
        'population',
        '人口来源项目',
        sources.map((x) => [x.id, x.title]),
        other.id,
        'filter',
      )
    : btn('newProject', '新建人口项目', 'population')
  const detail = (x, v, id) =>
    link('production', x.state === 'adopted' && !adopted(x, v) ? '未采用此候选' : text[x.state], {
      mode: 'verify',
      ...keyParams(x),
      id,
    })
  const inputs = [
    ['A · 制造业增加值', total?.value, '当年美元', total?.source, detail(a, total, p.id)],
    [
      'B · 总人口',
      people?.value,
      '人',
      people?.source,
      b ? detail(b, people, other.id) : '尚未纳入项目',
    ],
  ]
  actions.saveCalc = async () => {
    if (!ready) throw new Error('请先完成同地区、同年份两项采用')
    await post('calculate', { project: p.id, numerator: a.latest.id, denominator: b.latest.id })
    await refresh()
    toast('已记录计算草稿与输入依据')
  }
  actions.exportCalc = () =>
    csv('人均制造业增加值-试算', [
      ['地区', '年份', '当年美元', '总人口', '美元/人', '方法'],
      [c.region, c.year, total?.value, people?.value, result, 'NV.IND.MANF.CD ÷ SP.POP.TOTL'],
    ])
  return h`<div class="stack"><div class="row between"><h2>人均制造业增加值</h2>${badge('衍生计算 · 非直接观测', 'blue')}</div>
 ${byProject}
 ${table(['输入', '原值', '单位', '来源', '采用情况'], inputs)}
 <div class="note"><h2>A ÷ B　＝　${fmt(result, 2)} 美元 / 人</h2>
 <p>${ready ? '按同地区、同年度已采用的未舍入金额和人口计算。' : result == null ? '缺少有效输入，不能计算。' : '当前仅可试算。请先在相应项目采用两个输入值。'}</p></div>
 <div class="row">${result != null && btn('exportCalc', '导出试算')}${ready && btn('saveCalc', '保存计算草稿', '', 'primary')}</div>
 ${list.map((x) => listRow(fmt(x.value, 2) + ' 美元 / 人', [badge(x.current ? '输入有效' : '输入已变化', x.current ? '' : 'bad'), x.current && referenceButton('derived', x.id)], '采用记录 #' + x.numerator + ' / #' + x.denominator + ' · ' + date(x.created)))}</div>`
}
async function comparison(q, c) {
  const p = currentProject(),
    tab = q.mode === 'calculate' ? 'calc' : q.tab || 'candidates'
  currentCell = c
  const pending = pendingChoices.get(pendingKey(c))
  const chosen = suitable(c).find((v) => v.key === pending?.key)
  currentCandidate = chosen || candidate(c)
  if (!chosen) pendingChoices.delete(pendingKey(c))
  const previous = projectData.history.filter((x) => sameCell(x, c))
  let body
  const data =
    spec(c).domain === 0 ? null : await get('statistics', { metrics: c.metric, regions: c.region })
  if (tab === 'history') body = historyRows(previous)
  else if (tab === 'spec')
    body = data
      ? definition(data.definitions[c.metric])
      : kv([
          ['指标', spec(c).label],
          ['代码', c.metric],
          ['单位', spec(c).unit],
          ['来源', '馆内加工'],
        ])
  else if (tab === 'proof')
    body = c.candidates.length
      ? [
          currentCandidate && proof(currentCandidate),
          ...c.candidates.filter((v) => v !== currentCandidate).map(proof),
        ]
      : gapActions(c)
  else if (tab === 'calc') body = await calculation(c)
  else if (tab === 'changes') {
    body = h`<div class="stack"><h2>采用依据与版本变化</h2>
  ${c.state === 'stale' && h`<div class="note warn">原有候选已不在当前复核版本中。引用此读数的生产审核和衍生计算需要重新核验。</div>`}
  ${c.latest ? proof(c.latest.candidate) : '当前没有历史采用依据。'}
  ${section('影响范围', btn('reviewReminder', '建立复核提醒', c.index, 'small'))}
  ${kv([
    [
      '关联计算',
      projectData.calculations.filter((x) => x.inputs.some((i) => sameCell(i, c))).length,
    ],
    ['项目审核版本', db.submissions.filter((s) => s.project === p.id).length],
    ['专题编排', note('outline', p.id) ? '已编排' : '尚未编排'],
  ])}
  ${historyRows(previous)}</div>`
  } else {
    const points = (data?.rows || []).filter(
      (r) => !currentCandidate?.task && r.source === (currentCandidate?.source || spec(c).source),
    )
    const local = currentCells()
      .filter((x) => x.metric === c.metric && x.region === c.region)
      .flatMap((x) =>
        x.candidates.filter((v) => v.review === currentCandidate?.review && !!v.review),
      )
    const series = currentCandidate?.task ? local : points
    body = h`<div class="stack"><div class="row between"><h2>候选资料</h2><small>${byCode(c.candidates, (x) => x.source).length} 个来源标识 · ${c.candidates.length} 条候选</small></div>
  <div class="stack tight" id="candidates">${c.candidates.length ? c.candidates.map((v) => showCandidate(v, currentCandidate)) : empty('该年没有候选读数')}</div>
  ${series.length > 0 && h`<h3>历年对照</h3>${chart([{ label: series[0].source, rows: series }], { unit: spec(c).unit, year: c.year, target: (r) => (p.years.includes(r.year) ? url('production', { ...verifyParams(c), year: r.year }) : url('holdings', { mode: 'record', public: r.id })) })}`}
  <div class="row">${btn('cellGap', '登记补采', c.index)}${btn('reprocess', '申请补加工', c.index)}</div></div>`
  }
  const all = currentCells()
  const back = all[c.index - 1],
    next = all[c.index + 1]
  return h`<div class="row"><span>${p.title}　/</span><h2>${name(c.region)} · ${spec(c).label}</h2>
 ${select('year', '目标年份', p.years, c.year, 'filter')}${tag(c.state)}
 <div class="push row">${back && cellLink(back, '‹ 上一项', tab)}${next && cellLink(next, '下一项 ›', tab)}</div></div>
 <section class="panel verify-panel">${tabs(subtabs, tab, 'tab', { ...verifyParams(c), population: q.population })}
 <div class="verify-grid"><section>${body}</section><aside id="proposed" class="stack">${proposed(c, currentCandidate, chosen ? pending.reason : c.state === 'draft' ? c.latest.reason : '')}
 ${!currentCandidate && c.latest && c.latest.decision !== 'revoke' && h`<label>撤销理由<textarea data-input="choice" id="adoptReason" rows="3"></textarea></label>${btn('decide', '撤销旧记录', 'revoke', 'danger')}`}</aside></div></section>`
}

function referenceButton(type, id) {
  const doc = note('outline', currentProject().id)?.data || {}
  return doc[type]?.includes(id)
    ? link(
        'production',
        '已引用 · 查看专题编排',
        { mode: 'outline', id: currentProject().id },
        'button small',
      )
    : btn(
        'citeProject',
        type === 'derived' ? '引用试算到专题' : '引用到专题',
        type + ':' + id,
        'small',
      )
}
function referenceInfo(type, id) {
  if (type === 'derived') {
    const calc = projectData.calculations.find((v) => v.id === id)
    if (!calc) return { title: '试算 #' + id }
    const [a, b] = calc.inputs
    return {
      title: name(a.region) + ' · ' + a.year + ' 年人均制造业增加值',
      value: fmt(calc.value, 2) + ' 美元 / 人',
      current: calc.current,
      source: '试算 #' + id + '　' + a.candidate.value + ' 当年美元 ÷ ' + b.candidate.value + ' 人',
      detail: cellLink(a, '核实试算', 'calc'),
    }
  }
  const item = projectData.history.find((v) => v.id === id)
  if (!item) return { title: '采用记录 #' + id }
  return {
    title: cellTitle(item),
    value: amount(item.candidate),
    current: currentCells().some((v) => v.state === 'adopted' && v.latest.id === id),
    source:
      '采用 #' +
      id +
      '　' +
      item.candidate.source +
      ' · ' +
      (item.candidate.version || '') +
      '　' +
      item.candidate.locator,
    detail: cellLink(item, '核实采用', 'history'),
  }
}
actions.citeProject = (raw) => {
  const p = currentProject(),
    [type, token] = raw.split(':'),
    id = Number(token)
  const info = referenceInfo(type, id)
  if (!info.current) throw new Error('依据已变化，请重新核验')
  const doc = note('outline', p.id)?.data || {
    title: p.title,
    intro: p.description,
    chapters: p.metrics.map((m) => m.id).join('\n'),
  }
  dialog(
    '引用到专题',
    h`<div class="stack"><h3>${doc.title}</h3>
 <div class="note"><small>${info.title}</small><h2>${info.value}</h2>${info.source}</div>
 <p>${type === 'derived' ? '试算将作为单独的计算附注保存，保留两个输入和计算方法。' : '将引用已采用的原值、单位和出处。'}引用依据发生变化后，需要重新核验才能送审。</p>
 ${btn('confirmReference', '确认引用', '', 'primary')}</div>`,
  )
  actions.confirmReference = async () => {
    await writeNote('outline', p.id, { ...doc, [type]: [...new Set([...(doc[type] || []), id])] })
    await refresh()
    toast('已引用到本项目的专题编排')
  }
}
actions.exportAdopted = () => {
  const records = currentCells().filter((c) => c.state === 'adopted')
  if (!records.length) throw new Error('当前没有已采用记录')
  csv(currentProject().title + '-已采用', [
    [
      '地区',
      '地区代码',
      '指标',
      '指标代码',
      '年份',
      '原值',
      '单位',
      '来源',
      '来源版本',
      '依据定位',
      '原表单元格',
      '读数性质',
      '采用编号',
      '采用理由',
      '采用时间',
    ],
    ...records.map((c) => {
      const x = c.latest,
        v = x.candidate
      return [
        name(c.region),
        c.region,
        spec(c).label,
        c.metric,
        c.year,
        v.value,
        v.unit,
        v.source,
        v.version,
        v.locator,
        v.position,
        v.kind,
        x.id,
        x.reason,
        date(x.created),
      ]
    }),
  ])
}
actions.submitProject = () => {
  const p = currentProject()
  dialog(
    '提交生产审核',
    h`<form class="stack" data-form="submitProject">
 <h3>${p.title}</h3>${projectProgress(p)}
 <p class="note">本次提交已采用的记录及当前专题编排。正文引用的试算将单列附注。未采用、草稿、待重核和缺口均不计入已采用值。</p>
 ${p.count.adopted > 0 && btn('exportAdopted', label('download', '导出已采用 CSV'), '', 'small')}
 ${reasonNote('本轮编制与缺口说明')}<button class="primary">预览送审范围</button></form>`,
  )
}
forms.submitProject = async ({ reason }) => {
  const project = currentProject().id
  const v = await post('submit', { project, reason })
  dialog(
    '核对送审范围',
    h`<div class="stack">${kv([
      ['项目', currentProject().title],
      ['送审记录', v.adopted],
      ['试算附注', v.calculations],
      ['未送审', total(currentProject()) - v.adopted],
      ['说明', reason],
    ])}
 ${btn('confirmSubmit', '确认提交审核', '', 'primary')}</div>`,
  )
  actions.confirmSubmit = async () => {
    const id = await post('submit', { project, reason, confirm: v.confirm })
    await go('quality', { mode: 'projects', id })
    toast('已生成生产审核版本')
  }
}
function outline(p) {
  const doc = note('outline', p.id)?.data || {}
  const list = p.metrics.map((m) => m.id)
  return h`<div class="two"><form class="panel stack" data-form="outline"><h2>专题编排</h2>
 ${field('title', '专题名称', doc.title || p.title, '', true)}${area('intro', '导言', doc.intro || p.description, 5)}
 ${area('chapters', '章节顺序，每行一个项目指标代码', doc.chapters || list.join('\n'), Math.min(12, list.length + 2))}
 ${area('notes', '口径、引用与使用说明', doc.notes, 5)}
 <h3>数值引用与试算附注</h3>
 <p class="hint">在核验页引用已采用值和有效试算。取消勾选后保存即可移除，失效引用需移除或重新核对。</p>
 ${['references', 'derived'].map((type) =>
   (doc[type] || []).map((id) => {
     const info = referenceInfo(type, id)
     return h`<div class="stack tight">${tick(type, info.title, true, id)}
  <div class="row">${info.value} ${!info.current && badge('依据已变化', 'bad')}${info.detail}</div><small>${info.source}</small></div>`
   }),
 )}
 <button class="primary">保存编排</button></form>
 <section class="panel stack"><h2>编排预览</h2>${cover(p)}
 <h3>${doc.title || p.title}</h3><p class="pre">${doc.intro || p.description}</p>
 ${(doc.chapters || list.join('\n')).split('\n').map((id, i) => {
   const all = currentCells().filter((c) => c.metric === id)
   return listRow(
     i + 1 + '　' + metric(id).label,
     link('production', '查看指标', { mode: 'matrix', id: p.id, layout: 'years', metric: id }),
     all.filter((c) => c.state === 'adopted').length + ' / ' + all.length + ' 项已采用',
   )
 })}
 ${['references', 'derived'].map((type) =>
   (doc[type] || []).map((id) => {
     const info = referenceInfo(type, id)
     return h`<div class="note ${info.current ? '' : 'warn'}"><small>${type === 'derived' ? '试算附注' : '采用值'}　·　${info.title}</small><h3>${info.current ? info.value : '依据已变化，需重新核验'}</h3>${info.source}</div>`
   }),
 )}
 <p class="pre">${doc.notes}</p><p class="hint">专题编排随生产版本送审，供本地交付使用。不会自动覆盖读者专题。</p></section></div>`
}
forms.outline = async (data, form) => {
  const fields = new FormData(form)
  for (const key of ['references', 'derived']) data[key] = fields.getAll(key).map(Number)
  const p = currentProject(),
    ids = data.chapters
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean)
  if (
    !ids.length ||
    ids.some((x) => !p.metrics.some((m) => m.id === x)) ||
    new Set(ids).size !== ids.length
  )
    throw new Error('请核对章节，每个代码须在项目内且仅出现一次')
  await writeNote('outline', p.id, { ...data, chapters: ids.join('\n') })
  await refresh()
  toast('已保存专题编排')
}
function definitions(q) {
  const list = meta.metrics.filter((d) => matches(q.q, d.label, d.en, d.id, d.source))
  return h`<section class="panel stack"><div class="row between">${quick('q', '搜索指标名称、代码或来源')}<span>共 ${fmt(list.length)} 个指标</span></div>
 ${
   list.length
     ? paged(list, (items) =>
         table(
           ['指标名称', '指标代码', '原始单位', '来源', '版次', '操作'],
           items.map((d) => [
             d.label,
             d.id,
             d.unit,
             d.source,
             d.release,
             btn('baseSpec', '核对定义', d.id, 'small'),
           ]),
         ),
       )
     : noItems('没有相应指标')
 }</section>`
}
export async function production(q) {
  const mode = q.mode || 'projects'
  const p = projectById(q.id)
  if (!p && q.id)
    return {
      title: '项目不可用',
      body: empty(
        '当前工作区没有这个项目',
        '请重新选择需要处理的项目。',
        link('production', '打开项目中心'),
      ),
    }
  const names = {
    projects: '数据生产',
    matrix: '数据生产矩阵',
    verify: '数据核验与计算',
    metrics: '指标与口径',
    calculate: '计算与估算',
    missing: '数据缺口',
    changes: '变更与修订',
    outline: '专题编排',
  }
  const inProject = p && !['projects', 'metrics'].includes(mode)
  const actions = inProject
    ? [
        focusBtn(),
        mode === 'matrix'
          ? btn('exportMatrix', label('download', '导出数据'))
          : link('production', '返回矩阵', productionRoute({ ...q, id: p.id }, 'matrix'), 'button'),
        mode === 'verify' || mode === 'calculate'
          ? btn('viewProof', label('book', '原始证据'), '', 'primary')
          : btn('submitProject', label('send', '提交审核'), '', 'primary'),
      ]
    : [
        mode === 'metrics'
          ? link('production', '项目中心', {}, 'button')
          : link('production', label('book', '指标与口径'), { mode: 'metrics' }, 'button'),
        create(),
      ]
  const top = title(names[mode] || '数据生产', actions)
  let content
  if (mode === 'projects') content = cards(q)
  else if (mode === 'metrics') content = definitions(q)
  else if (!p)
    content = empty(
      '请先建立生产项目',
      '完成项目范围设置后，可以进入生产矩阵和深入核验。',
      create(),
    )
  else {
    const data = await get('matrix', { id: p.id })
    data.rows.forEach((r, i) => (r.index = i))
    projectData = data
    const c =
      data.rows.find(
        (c) =>
          (!q.metric || c.metric === q.metric) &&
          (!q.region || q.region === c.region) &&
          (!q.year || c.year == q.year),
      ) || data.rows[0]
    if (['matrix', 'missing'].includes(mode))
      content = matrix(mode === 'matrix' ? q : { ...q, state: 'gap', layout: 'issues' })
    else if (mode === 'changes')
      content = h`<div class="panel stack">${section('依据变化与历史决定')}
   ${data.rows.filter((x) => x.state === 'stale').map((x) => listRow(cellLink(x, cellTitle(x), 'changes'), tag(x.state)))}
   ${paged(data.history, historyRows)}</div>`
    else if (mode === 'outline') content = outline(p)
    else content = await comparison(q, c)
  }
  return {
    title: names[mode] || '数据生产',
    body: h`${top}${inProject && projectPath(p)}${content}`,
  }
}

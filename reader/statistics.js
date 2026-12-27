import {
  h,
  $$,
  link,
  btn,
  icon,
  label,
  actions,
  changes,
  forms,
  inputs,
  fmt,
  pager,
  table,
  select,
  tick,
  topicArt,
  badge,
  ctx,
  go,
  replace,
  toast,
  empty,
  shorten,
  split,
  params,
  dialog,
  get,
  url,
  csv,
} from '/web/ui.js'
import {
  meta,
  name,
  metric,
  domains,
  definition,
  chart,
  byCode,
  shownUnit,
  value,
} from '/web/data.js'
import { result, sectionTitle, tabs, doclink, pick, titleRegion, noData, remember } from './core.js'
import { smallSearch, rows } from './browse.js'

const defaultRegions = ['KOR', 'JPN', 'DEU', 'USA', 'FRA', 'IND', 'BRA', 'GBR']
const popular = [
  ['SP.POP.TOTL', 1],
  ['NV.IND.MANF.CD', 2],
  ['AG.LND.TOTL.K2', 0],
  ['EG.USE.ELEC.KH.PC', 4],
]
const metricOptions = () => meta.metrics.map((m) => [m.id, m.label + ' · ' + m.id])
function dictionary(q) {
  const domain = q.domain ?? ''
  const list = meta.metrics.filter(
    (d) =>
      (domain === '' || d.domain == domain) &&
      (d.id + d.label + d.en + d.source).toLowerCase().includes((q.q || '').toLowerCase()),
  )
  const n = Number(q.page || 0) * 25
  const sections = byCode(meta.metrics, (x) => x.domain).sort((a, b) => a - b)
  return h`<div class="with-side"><aside class="stack tight"><h3>指标分类</h3>
 ${[['', '全部指标'], ...sections.map((k) => [k, domains[k]])].map(([k, t]) => link('stats', h`${t} <small>${meta.metrics.filter((x) => k === '' || x.domain === k).length}</small>`, { domain: k, q: q.q }, 'row between side-link ' + (String(k) === domain ? 'active' : '')))}</aside>
 <section>${
   !q.q &&
   h`${sectionTitle('常用指标', link('stats', '进入统计分析', { mode: 'analysis' }))}
 <div class="popular">${popular.map(([m, i]) => meta.defs[m] && link('stats', h`${topicArt(i)}<div><strong>${metric(m).label}</strong><p class="gold">${metric(m).regions} 个地区 ${icon('arrow')}</p></div>`, { mode: 'table', metric: m }))}</div>`
 }
 ${sectionTitle((domains[domain] || '全部指标') + ' · ' + fmt(list.length), btn('customStats', '自定义数据表', '', 'small'))}
 ${list.slice(n, n + 25).map(
   (d) => h`<div class="row metric-item">
 <div class="grow stack tight">${link('stats', d.label, { metric: d.id, mode: 'table' }, 'result-title')}<p class="muted">${d.en}</p>
 <div class="row muted">${badge(d.unit)}${d.regions} 个地区　·　${d.start}—${d.end} 年　·　${shorten(d.source, 32)}</div></div>
 <div class="row">${link('stats', label('table', '数据表'), { metric: d.id, mode: 'table' })}
 ${link('stats', label('chart', '趋势'), { metric: d.id, mode: 'analysis' })}
 ${link('map', label('map', '地图'), { metric: d.id, mode: 'stats' })}
 ${btn('definition', '口径', d.id, 'small plain')}</div></div>`,
 )}
 ${!list.length && noData()}${pager(list.length, 25, q.page)}</section></div>`
}
actions.definition = async (m) =>
  dialog(
    '指标与口径',
    definition((await get('statistics', { metrics: m })).definitions[m]),
    'large',
  )
actions.customStats = () => {
  let q = ctx.q
  const codes = split(q.metric || q.metrics || meta.metrics[0]?.id)
  dialog(
    '自定义数据表',
    h`<form class="stack" data-form="customStats">
 <div class="two"><div class="stack tight"><h3>选择指标</h3><input type="search" data-input="filterList" aria-label="筛选指标" placeholder="指标名称或代码">
 <div class="checklist">${meta.metrics.map((d) => tick('metric', d.label + ' · ' + d.id, codes.includes(d.id), d.id))}</div></div>
 <div class="stack tight"><h3>选择地区</h3><input type="search" data-input="filterList" aria-label="筛选地区" placeholder="地区名称或代码">
 <div class="checklist">${Object.keys(meta.regions)
   .sort()
   .map((r) => tick('regions', titleRegion(r), split(q.regions).includes(r), r))}</div></div></div>
 <div class="row">${meta.years.map((y) => tick('years', String(y), !q.years || split(q.years).includes(String(y)), y))}</div>
 <p class="hint">可选 1 至 12 个指标，地区留空时显示所有有记录的地区。不同来源分行列出。</p>
 <button class="primary">生成数据表</button></form>`,
    'large',
  )
}
inputs.filterList = (v, el) =>
  $$('label', el.nextElementSibling).forEach(
    (l) => (l.hidden = !l.textContent.toLowerCase().includes(v.toLowerCase())),
  )
forms.customStats = (_, form) => {
  const f = new FormData(form),
    metrics = f.getAll('metric'),
    years = f.getAll('years')
  if (!metrics.length || metrics.length > 12 || !years.length)
    throw new Error('请选择 1 至 12 个指标和至少一个年份')
  return go('stats', {
    mode: 'table',
    metric: metrics.join(','),
    regions: f.getAll('regions').join(','),
    years: years.join(','),
  })
}
export function gridData(data) {
  const series = new Map()
  for (let row of data.rows) {
    const key = row.id
    if (!series.has(key))
      series.set(key, {
        id: key,
        source: row.source,
        region: row.region,
        metric: row.metric,
        points: {},
      })
    series.get(key).points[row.year] = row
  }
  return [...series.values()]
}
let currentTable
actions.exportTable = () => csv('统计数据', currentTable)
actions.saveTable = () => {
  remember('tables', { q: ctx.q, when: Date.now() }, (a, b) => params(a.q) === params(b.q))
  toast('已保存制表条件，可在我的资料库重新打开')
}
function tabulate(q, data, metrics) {
  const years = (q.years ? split(q.years).map(Number) : byCode(data.rows, (r) => r.year)).sort(
    (a, b) => a - b,
  )
  const source = q.source
  let list = gridData(data).filter((s) => !source || s.source === source)
  const keyword = q.q?.toLowerCase()
  if (keyword)
    list = list.filter((s) =>
      (titleRegion(s.region) + metric(s.metric).label + s.source).toLowerCase().includes(keyword),
    )
  if (q.sortYear)
    list.sort(
      (a, b) =>
        (b.points[q.sortYear]?.value ?? -Infinity) - (a.points[q.sortYear]?.value ?? -Infinity),
    )
  const off = Number(q.page || 0) * 30
  const slice = list.slice(off, off + 30)
  currentTable = [
    [
      '地区',
      '地区代码',
      '指标',
      '指标代码',
      '单位',
      '年份',
      '数值',
      '来源',
      '性质',
      '脚注',
      '证据',
      '资料编号',
    ],
    ...list.flatMap((s) =>
      years.map((y) => {
        const d = metric(s.metric),
          r = s.points[y]
        return [
          name(s.region),
          s.region,
          d.label,
          s.metric,
          d.unit,
          y,
          r?.value,
          s.source,
          r?.kind,
          r?.note,
          r?.evidence,
          s.id,
        ]
      }),
    ),
  ]
  return h`<div class="row space">
 ${btn('customStats', label('filter', '调整地区、指标与年份'))}
 ${select('source', '来源', [['', '全部来源'], ...byCode(data.rows, (d) => d.source)], q.source, 'stat')}
 ${metrics.length === 1 && select('sortYear', '数值排序', [['', '地区代码顺序'], ...years.map((y) => [y, y + ' 年降序'])], q.sortYear, 'stat')}
 ${btn('saveTable', label('bookmark', '保存条件'), '', 'plain push')}
 ${btn('exportTable', label('download', '导出 CSV'), '', 'primary')}</div>
 <div class="row between"><span>${fmt(list.length)} 条序列 · ${metrics.length} 个指标</span>${btn('pickPage', '本页加入已选', JSON.stringify(slice.map((s) => s.id)), 'plain')}</div>
 ${
   list.length
     ? table(
         ['国家与地区', '指标与单位', '来源', ...years.map((y) => y + ' 年'), '操作'],
         slice.map((s) => {
           const d = metric(s.metric)
           return [
             link('search', name(s.region), { region: s.region, group: 'stats' }),
             h`${d.label}<p class="muted">${shownUnit(d.unit)}</p>`,
             h`<span title="${s.source}">${shorten(s.source, 25)}</span>`,
             ...years.map((y) =>
               s.points[y] ? doclink(s, value(s.points[y].value, d.unit), { y }, 'number') : '—',
             ),
             pick(s.id, true),
           ]
         }),
         'numeric stats-table',
       )
     : noData()
 }
 ${pager(list.length, 30, q.page)}
 <p class="hint">点击数值查阅口径、脚注和原始记录。横线表示无观测，导出使用原始单位和精度。</p>`
}
changes.stat = (v, el) =>
  replace({
    [el.name]: v,
    page: null,
    ...(el.name === 'metric' ? { source: null, regions: null } : {}),
  })

function analysis(q, data, m) {
  const def = metric(m),
    sources = byCode(data.rows, (r) => r.source)
  const source = q.source || (sources.includes(def.source) ? def.source : sources[0])
  const series = gridData(data).filter((r) => r.source === source)
  const all = series.map((s) => s.region)
  let regions = q.regions
    ? split(q.regions)
    : defaultRegions.filter((c) => all.includes(c)).slice(0, 4)
  if (!regions.length) regions = all.slice(0, 4)
  const chosen = regions
    .map((r) => series.find((s) => s.region === r))
    .filter(Boolean)
    .slice(0, 8)
  const years = byCode(
    data.rows.filter((x) => x.source === source),
    (r) => r.year,
  ).sort((a, b) => a - b)
  const base = years.includes(+q.base) ? +q.base : years[0]
  const mode = q.method || 'numeric'
  const selected = chosen.map((s) => ({
    label: name(s.region),
    rows: years.map((y) => {
      const a = s.points[y],
        start = s.points[mode === 'change' ? y - 1 : base]
      let value = a?.value
      if (mode !== 'numeric')
        value =
          value == null || !start?.value
            ? null
            : (value / start.value - (mode === 'change' ? 1 : 0)) * 100
      return { ...a, year: y, value }
    }),
  }))
  const unit = mode === 'numeric' ? def.unit : mode === 'index' ? '指数（基期 = 100）' : '%'
  currentTable = [
    [
      '地区',
      '指标',
      '来源',
      '年份',
      '原值（' + def.unit + '）',
      '展示值（' + shownUnit(def.unit) + '）',
      mode === 'index'
        ? '基期指数（' + base + ' 年 = 100）'
        : mode === 'change'
          ? '同比变化（%）'
          : '原始数值（' + unit + '）',
      '性质',
    ],
    ...chosen.flatMap((s, i) =>
      selected[i].rows.map((r) => [
        name(s.region),
        m,
        source,
        r.year,
        s.points[r.year]?.value,
        s.points[r.year] && value(s.points[r.year].value, def.unit),
        r.value,
        r.kind,
      ]),
    ),
  ]
  return h`<div class="stack space"><div class="row">
 ${select('metric', '分析指标', metricOptions(), m, 'stat')}
 ${select('source', '选择来源', sources, source, 'stat')}
 ${btn('analysisRegions', '选择对比地区', JSON.stringify({ all, regions }))}
 ${btn('exportTable', label('download', '导出分析'), '', 'push')}</div>
 <div class="row">${tabs(
   'stats',
   [
     ['numeric', '原值'],
     ['change', '同比变化'],
     ['index', '基期指数'],
   ],
   mode,
   'method',
   q,
   'segments',
 )}
 ${
   mode === 'index' &&
   select(
     'base',
     '基期',
     years.map((y) => [y, y + ' 年 = 100']),
     String(base),
     'stat',
   )
 }
 ${tabs(
   'stats',
   [
     ['line', '折线', 'chart'],
     ['bar', '柱状', 'grid'],
   ],
   q.chart || 'line',
   'chart',
   q,
   'segments',
 )}</div>
 <div class="chart-box">${chart(selected, { bar: q.chart === 'bar', unit, target: (r) => url('detail', { id: r.id, y: r.year }) })}</div>
 <p class="hint">${mode === 'numeric' ? '各地区采用同一数据来源，按原指标口径比较。' : mode === 'change' ? '同比变化按（本年值 ÷ 上年值 − 1）× 100 计算。' : '基期指数按 本年值 ÷ 基期值 × 100 计算。'} 缺少输入或分母为零时不计算。点击数据点核对原值。</p>
 ${regions.length > 8 && h`<p class="note">当前图表最多展示前 8 个地区，可重新选择。</p>`}
 ${table(
   ['地区', ...years],
   selected.map((s) => [
     s.label,
     ...s.rows.map((r) =>
       r.value == null ? '—' : link('detail', value(r.value, unit), { id: r.id, y: r.year }),
     ),
   ]),
   'numeric',
 )}
 ${definition(data.definitions[m])}</div>`
}
actions.analysisRegions = (raw) => {
  const { all, regions } = JSON.parse(raw)
  dialog(
    '选择 1 至 8 个地区',
    h`<form class="stack" data-form="analysisRegions"><input type="search" data-input="filterList" aria-label="筛选地区" placeholder="搜索地区">
 <div class="checklist">${all.map((r) => tick('regions', titleRegion(r), regions.includes(r), r))}</div><button class="primary">更新图表</button></form>`,
  )
}
forms.analysisRegions = (_, form) => {
  const regions = new FormData(form).getAll('regions')
  if (!regions.length || regions.length > 8) throw new Error('请选择 1 至 8 个地区')
  return replace({ regions: regions.join(',') })
}
export async function stats(q) {
  let mode = q.mode || 'browse'
  const metrics = split(
    q.metric || meta.metrics.find((d) => d.id === themesFirst)?.id || meta.metrics[0]?.id,
  )
  const m = metrics[0]
  const top = h`<div class="row page-head between"><div><h1>统计数据</h1><p class="lead">${meta.release || '本地馆藏'} · ${meta.metrics.length} 个指标 · ${Object.keys(meta.regions).length} 个地区</p></div>
 ${mode !== 'analysis' && smallSearch('localSearch', q.q, mode === 'table' ? '筛选地区、指标或来源' : '搜索指标、来源或代码')}
 ${meta.metrics.length > 0 && btn('customStats', label('table', '自定义数据表'), '', 'primary')}</div>`
  if (!m) {
    const data = await result({ group: 'stats', ...q })
    return {
      title: '统计数据',
      body: h`${top}${data.rows.length ? rows(data, q) : empty('暂无统计序列', '当前目录中还没有可供制表的选集。', link('search', '浏览全部馆藏'))}`,
    }
  }
  const nav = h`<div class="row between toolbar">${tabs(
    'stats',
    [
      ['browse', '指标目录', 'list'],
      ['table', '数据表', 'table'],
      ['analysis', '统计分析', 'chart'],
    ],
    mode,
    'mode',
    { metric: q.metric, regions: q.regions, source: q.source },
  )}
 ${link('mine', label('bookmark', '我的数据表'), { mode: 'tables' })}</div>`
  if (mode === 'browse') return { title: '统计数据', body: h`${top}${nav}${dictionary(q)}` }
  const data = await get('statistics', {
    metrics: mode === 'analysis' ? m : metrics.join(','),
    regions: mode === 'table' ? q.regions : null,
    years: mode === 'table' ? q.years : null,
  })
  return {
    title: mode === 'analysis' ? '统计分析' : '统计数据表',
    body: h`${top}${nav}
 ${sectionTitle(metrics.length > 1 && mode !== 'analysis' ? metrics.length + ' 项指标' : metric(m).label, [btn('definition', '指标口径', m, 'small plain'), link('map', '查看分布', { mode: 'stats', metric: m, source: q.source })])}
 ${mode === 'analysis' ? analysis(q, data, m) : tabulate(q, data, metrics)}`,
  }
}
const themesFirst = 'NV.IND.MANF.CD'

import {
  h,
  $,
  set,
  link,
  btn,
  label,
  actions,
  changes,
  forms,
  fmt,
  highlight,
  table,
  select,
  replace,
  toast,
  empty,
  shorten,
  params,
  dialog,
  kv,
  get,
  ext,
  url,
  csv,
  saveFile,
  run,
} from '/web/ui.js'
import { name, definition, themes, value, shownUnit, chart, flag } from '/web/data.js'
import {
  supportsAtlas,
  sectionTitle,
  tabs,
  doclink,
  pick,
  years,
  titleRegion,
  sourceName,
  itemInfo,
  remember,
  citation,
} from './core.js'
import { breadcrumbs } from './browse.js'

function lines(d) {
  return d.text ? d.text.split('\f') : []
}
function whichPage(d, q) {
  const a = lines(d)
  const match = a.findIndex((x) => q.q && x.toLowerCase().includes(q.q.toLowerCase()))
  return Math.min(Math.max((Number(q.p) || match + 1 || 1) - 1, 0), Math.max(0, a.length - 1))
}
function provenance(d) {
  return h`<div class="stack"><h3>数据出处</h3>
 ${kv([
   ['来源', link('sources', sourceName(d.source), { mode: 'dataset', id: d.source })],
   ['资料编号', d.id],
   ['版本', d.version],
   ['定位', d.locator],
   ['发行时间', d.issued],
   ['使用范围', d.terms],
   ['文件摘要', d.sha256],
 ])}
 ${ext(d.url, '打开原始链接')}${link('sources', label('database', '核对来源与版本'), { id: d.source, mode: 'verify', record: d.id })}</div>`
}
function statsBody(d, q) {
  const rows = d.observations.filter((r) => r.source === d.source)
  const current = q.y ? rows.find((r) => r.year == q.y) : rows.at(-1)
  if (!current)
    return empty(
      '该来源在所选年份没有观测值',
      '缺失值不以其他年份或来源代替。',
      link('detail', '查看该序列有效年份', { ...q, y: null }, 'button'),
    )
  const { year } = current
  const def = d.definition || {}
  const prev = rows.find((r) => r.year === year - 1)
  const rate = current.value != null && prev?.value ? (current.value / prev.value - 1) * 100 : null
  const extra = Array.from(new Set(d.observations.map((r) => r.source)))
  const compare = extra
    .filter((s) => s === d.source || q.compare)
    .map((s) => ({ label: sourceName(s), rows: d.observations.filter((r) => r.source === s) }))
  return h`<div class="focus-number"><div class="row">${select(
    'y',
    '观测年份',
    rows.map((r) => [r.year, r.year + ' 年']),
    year,
    'detail',
  )}
 ${rate != null && h`<span class="accent">同比 ${fmt(rate, 2)}%</span>`}${flag(current.kind)}</div>
 <div class="row"><strong>${value(current.value, d.unit)}</strong>${shownUnit(d.unit)}</div>
 <p class="hint">原值　${current.value ?? '缺失'} ${d.unit}${current.note && '　·　' + current.note}</p></div>
 <section id="trend">${sectionTitle(
   '变化趋势',
   tabs(
     'detail',
     [
       ['line', '折线', 'chart'],
       ['bar', '柱状', 'grid'],
     ],
     q.chart || 'line',
     'chart',
     q,
     'segments',
   ),
 )}
 <div class="chart-box">${chart(compare, { unit: d.unit, year, bar: q.chart === 'bar', target: (r) => url('detail', { ...q, id: r.id, y: r.year }) })}</div>
 <div class="row between hint top"><span>${d.unit === '当年美元' ? '以当年价格计，未扣除通胀。' : ''}缺失年份不补零。</span>
 ${extra.length > 1 && link('detail', q.compare ? '仅看当前来源' : '并列来源（' + extra.length + '）', { ...q, compare: q.compare ? '' : 1 })}
 ${link('stats', label('chart', '地区对比'), { metric: d.metric, regions: d.region, mode: 'analysis', source: d.source })}</div></section>
 <section id="values">${sectionTitle('年度数据', btn('csvDoc', label('download', '导出序列'), d.id, 'plain small'))}
 ${table(
   ['年份', '数值（' + shownUnit(d.unit) + '）', '来源', '性质', '脚注'],
   (q.compare ? d.observations : rows).map((r) => [
     r.year,
     btn(
       'observation',
       value(r.value, d.unit),
       JSON.stringify([r.id, r.source, r.year]),
       'plain small number',
     ),
     r.source,
     flag(r.kind),
     r.note || '—',
   ]),
   'dense',
 )}</section>
 <details id="spec" class="detail-extra"><summary>指标口径</summary>${definition(def)}
 ${d.source !== def.source && h`<p class="note warn top">指标定义来自 ${def.source}。当前序列出自 ${d.source}，请单独核对来源和口径。</p>`}</details>`
}
actions.observation = async (raw) => {
  const [id, s, y] = JSON.parse(raw),
    { doc: d } = await get('detail', { id })
  const v = d.observations.find((r) => r.source === s && r.year === y)
  if (!v) throw new Error('当前读数已变化')
  dialog(
    '核对原始记录',
    h`<div class="stack"><h3>${d.title} · ${y} 年</h3>
 ${kv([
   ['原值', v.value == null ? '缺失' : String(v.value) + ' ' + d.unit],
   ['来源', s],
   ['读数性质', flag(v.kind)],
   ['地区', titleRegion(d.region)],
   ['指标', d.locator],
   ['证据定位', v.evidence || '未提供原表行号'],
   ['脚注', v.note],
   ['来源版本', s === d.definition.source ? d.definition.release : d.version],
 ])}
 ${v.kind === 'legacy' && h`<p class="note warn">历史沿用值，不能推定为直接观测。可按指标、地区与年份查找对应记录。</p>`}
 ${s === d.definition.source && ext(d.definition.url, '来源数据集')}
 <div class="row">${btn('copy', '复制引用', citation({ ...d, source: s }, d.locator + ' · ' + y + ' 年'), 'primary')}${link('search', '查看该来源序列', { metrics: d.metric, region: d.region, source: s })}</div></div>`,
  )
}
actions.csvDoc = async (id) => {
  const { doc: d } = await get('detail', { id })
  if (!d.table?.length) throw new Error('该表已不可获取')
  csv(d.title, d.table)
}
function historyBlock(history, q) {
  if (history.length < 2) return ''
  const left = history.find((r) => r.version == q.old) || history[1]
  const right = history.find((r) => r.version == q.new) || history[0]
  const options = history.map((r) => [r.version, 'v' + r.version + ' · ' + r.title])
  const changes = Object.keys(right).filter(
    (k) =>
      left[k] !== right[k] && !['version', 'created', 'sha256', 'filename', 'size'].includes(k),
  )
  const labels = {
    text: '校正文字',
    table: '表格',
    title: '题名',
    source: '机构',
    reason: '修订说明',
    access: '可用范围',
    year: '描述年代',
    locator: '引用位置',
    terms: '授权',
    aliases: '别名',
    issued: '出版时间',
    region: '地区',
    topic: '主题',
  }
  return h`<section id="history">${sectionTitle('版本对照')}
 <div class="two">${select('old', '旧版本', options, left.version, 'detail')}${select('new', '新版本', options, right.version, 'detail')}</div>
 <div class="top">${
   changes.length
     ? table(
         ['变更字段', 'v' + left.version, 'v' + right.version],
         changes.map((k) => [
           labels[k] || k,
           h`<div class="pre">${left[k]}</div>`,
           h`<div class="pre">${right[k]}</div>`,
         ]),
       )
     : '所选版本的可见内容一致。'
 }</div>
 ${history.map((x) => h`<details class="list-line"><summary>v${x.version}　${x.title} · ${x.reason}</summary><div class="pre">${x.text}</div><div class="pre">${x.table}</div></details>`)}</section>`
}
function bookBody(d, q) {
  const pages = lines(d),
    i = whichPage(d, q)
  const mode = q.read || 'text',
    file = d.access === 'file'
  const loc = [d.locator, pages.length ? '第 ' + (i + 1) + ' 个文本页' : '']
    .filter(Boolean)
    .join(' · ')
  const available = pages.flatMap((p, n) =>
    !q.q || p.toLowerCase().includes(q.q.toLowerCase()) ? [[n + 1, '第 ' + (n + 1) + ' 页']] : [],
  )
  const tableData = d.table?.length
  return h`${itemInfo(d)}<div class="top">${kv([
    ['书目定位', d.locator],
    ['出版时间', d.issued],
    ['别名', d.aliases],
    ['关联对象', d.objects],
    ['可用范围', d.terms],
  ])}</div>
 <section id="read" class="space">
 ${tabs(
   'detail',
   [
     ['text', '阅读文字', 'book'],
     ['original', '原件对照', 'pane'],
     ['table', '表格与引用', 'table'],
   ],
   mode,
   'read',
   q,
 )}
 ${
   d.access === 'catalog'
     ? h`<p class="note warn top">当前仅开放目录。可通过来源机构核实原文获取方式。</p>`
     : h`<div class="stack top">
 ${
   mode !== 'table' && pages.length > 0
     ? h`<div class="row"><div class="row">${i > 0 && link('detail', '上一页', { ...q, p: i }, 'button small')}${select(
         'p',
         '文本页',
         pages.map((_, n) => [n + 1, n + 1 + ' / ' + pages.length]),
         i + 1,
         'detail',
       )}${i + 1 < pages.length && link('detail', '下一页', { ...q, p: i + 2 }, 'button small')}</div>
 ${btn('bookmark', label('bookmark', '加书签'), JSON.stringify([d.id, i + 1]), 'small push')}</div>
 <form class="row" data-form="inBook"><input type="search" aria-label="文内查找" name="q" value="${q.q}" placeholder="搜索校正文字"><button>文内查找</button>
 ${q.q && (available.length ? select('p', '跳转至命中页', available, i + 1, 'detail') : '本书无匹配文字')}</form>
 <p class="muted">${loc}　/　校正文字</p><div class="prose">${highlight(pages[i], q.q)}</div>
 <div class="row">${btn('copy', label('copy', '引用本页'), citation(d, loc), 'small')}${link('help', '反馈校对问题', { mode: 'feedback', id: d.id, locator: loc })}</div>`
     : mode === 'text' && '暂无可读文字。'
 }
 ${mode === 'original' && (file ? h`<div id="facsimile">正在校验原件…</div>` : '本版本未开放原件。')}
 ${
   (mode === 'table' || (mode === 'text' && tableData)) &&
   h`<div>${sectionTitle('数据表', tableData ? btn('csvDoc', '导出 CSV', d.id, 'small') : '')}
 ${
   tableData
     ? h`${table(
         d.table[0].map((v) => highlight(v, q.q)),
         d.table.slice(1).map((row) => row.map((v) => highlight(v, q.q))),
         'dense',
       )}${btn('copy', '复制表格引用', citation(d, d.locator + ' · 数据表'), 'plain small')}`
     : '本版本没有提取表格。'
 }</div>`
 }
 </div>`
 }
 ${file && h`<div class="top"><a class="button" href="/original?${params({ id: d.id })}" download>${label('download', '下载授权原件')} · ${d.filename}</a></div>`}
 </section>`
}

async function original(d, node) {
  const src = '/original?' + params({ id: d.id, preview: 1 })
  if (/\.(png|jpg|webp|jpeg)$/i.test(d.filename)) {
    set(node, h`<img class="facsimile" alt="授权原件" src="${src}">`)
  } else if (/\.txt$/i.test(d.filename)) {
    const r = await fetch(src)
    set(node, r.ok ? h`<pre>${(await r.text()).slice(0, 200000)}</pre>` : '暂时无法校验原件。')
  } else set(node, '此格式请下载原件后在本机打开。')
}
function objectBody(d) {
  const p = d.properties || {},
    props = p.properties || {}
  const keys = {
    name: '名称',
    source: '来源',
    country: '地区',
    date: '日期',
    coordinates: '坐标',
    cloud_cover_pct: '云量（%）',
    item_id: '场景编号',
    gsd_m: '地面采样间距（米）',
    arrangement: '说明',
    source_record_id: '原始编号',
    region: '区域',
    detail: '记录详情',
    observed_at: '观测日期',
    valid_from: '起始日期',
    valid_to: '结束日期',
    type: '类型',
    precision: '精度',
    bbox: '场景范围',
    category: '分类',
    confidence: '置信度',
    limitation: '局限性',
  }
  const info = Object.entries({ ...p, ...props }).filter(
    ([k, v]) => v != null && !['geometry', 'properties'].includes(k),
  )
  return h`${itemInfo(d)}<section id="object" class="top stack">
 ${kv([
   ['编号', d.id],
   ['其他名称', d.aliases],
   ['主题', d.topic],
   ['精度说明', d.precision],
 ])}
 ${(d.lon != null || d.id.startsWith('country:')) && h`<div class="map-promo">${supportsAtlas() && h`<canvas id="detail-map" width="1000" height="500" aria-label="记录位置"></canvas>`}${link('map', '进入地图', { region: d.region, lon: d.lon, lat: d.lat, id: d.id, mode: 'objects' }, 'button')}</div>`}
 ${d.kind === '遥感目录' && h`<div class="note">本条记录描述卫星场景的范围与属性。影像像素不包含在目录内。</div>`}
 ${info.length > 0 && h`<h3>来源属性</h3>${kv(info.map(([k, v]) => [keys[k] || k, typeof v === 'object' ? JSON.stringify(v) : typeof v === 'string' && /^https?:/.test(v) ? ext(v) : String(v)]))}`}
 ${p.geometry && btn('geometry', '导出 GeoJSON', d.id)}
 <div class="row">${link('search', '查询同类资料', { topic: d.topic })}${link('search', '关联记录', { q: d.title, group: 'events' })}${link('search', '相关文献', { q: d.title, group: 'books' })}
 ${link('search', '本地区统计', { region: d.region, group: 'stats' })}</div></section>`
}
actions.geometry = async (id) => {
  const { doc: d } = await get('detail', { id })
  saveFile(
    d.title + '.geojson',
    JSON.stringify({
      type: 'Feature',
      geometry: d.properties.geometry,
      properties: { id, title: d.title, source: d.source, terms: d.terms },
    }),
    'application/geo+json',
  )
}
actions.bookmark = (raw) => {
  const [id, p] = JSON.parse(raw)
  remember('marks', { id, p, when: Date.now() }, (a, b) => a.id === b.id && a.p === b.p)
  toast('书签已保存到我的资料库')
}
changes.detail = (v, el) => replace({ [el.name]: v })
forms.inBook = (values) => replace({ q: values.q, p: null })
actions.jump = (id) => {
  const target = document.getElementById(id)
  if (!target) return
  if (target.closest('details')) target.closest('details').open = true
  target.scrollIntoView({
    block: 'start',
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
}
export async function detail(q) {
  let data
  try {
    data = await get('detail', { id: q.id })
  } catch {
    return {
      title: '资料不可用',
      body: empty('无法读取资料', '该资料可能已撤回或编号已变更。', [
        btn('back', '返回上页'),
        link('search', '重新检索'),
      ]),
    }
  }
  const { doc: d, related, history } = data
  const stat = !!d.definition,
    book = !!d.access,
    kind = stat ? '统计数据' : book ? '文献与档案' : '对象与关系'
  const item = { id: d.id, p: book ? whichPage(d, q) + 1 : null, when: Date.now() }
  remember('recent', item, (a, b) => a.id === b.id)
  const anchors = [
    ['overview', '资料概览'],
    ...(stat
      ? [
          ['trend', '变化趋势'],
          ['values', '年度数据'],
          ['spec', '指标口径'],
        ]
      : book
        ? [['read', '阅读与获取']]
        : [['object', '对象档案']]),
    ...(history.length > 1 ? [['history', '版本对照']] : []),
    ['evidence', '来源与版本'],
  ]
  const topic = themes.find(
    (t) => t.metrics.includes(d.metric) || (d.topic === '机场' && t.id === 'airport'),
  )
  return {
    title: d.title,
    body: h`${breadcrumbs(d.title, [link(stat ? 'stats' : book ? 'books' : 'entities', kind)])}
 <div class="detail-layout document-view">
 <article id="overview"><div class="gold">${kind}　·　${d.topic}　·　${d.region}</div><h1>${d.title}</h1>
 ${stat && h`<p class="muted">${d.definition.en}</p>`}
 <hr>${stat ? statsBody(d, q) : book ? bookBody(d, q) : objectBody(d)}
 ${history.length > 1 && h`<details class="detail-extra" ${q.old || q.new ? 'open' : ''}><summary>版本对照 · ${history.length} 版</summary>${historyBlock(history, q)}</details>`}
 <details id="evidence" class="detail-extra"><summary>来源与版本　·　${shorten(sourceName(d.source), 35)}</summary>${provenance(d)}</details></article>
 <aside class="detail-right stack">
 ${pick(d.id)}
 <div class="row">${btn('cite', label('copy', '复制引用'), d.id, 'grow')}${btn('downloadOne', label('download', '获取资料'), d.id, 'grow')}</div>
 <details class="doc-index"><summary>页内目录</summary>${anchors.map(([k, t]) => btn('jump', t, k, 'plain small'))}</details>
 ${stat && link('stats', label('table', '各地区数据表'), { metric: d.metric, mode: 'table', source: d.source })}
 ${stat && link('map', label('globe', '查看全球分布'), { mode: 'stats', metric: d.metric, year: q.y, source: d.source })}
 ${topic && link('topic', label('book', topic.name), { mode: 'read', id: topic.id })}
 <hr>
 ${kv([
   ['来源', sourceName(d.source)],
   ['地区', link('search', name(d.region), { region: d.region })],
   ['版本', d.definition?.source === d.source ? d.definition.release : d.version],
   ['年份', years(d)],
 ])}
 ${link('help', label('edit', '问题反馈'), { mode: 'feedback', id: d.id, locator: d.locator }, 'muted')}
 ${related.length > 0 && h`<details class="doc-index"><summary>相关资料 · ${related.length}</summary>${related.map((x) => doclink(x, h`${shorten(x.title, 35)}<p class="muted">${shorten(sourceName(x.source), 31)}</p>`))}</details>`}</aside></div>`,
    mount() {
      const originalNode = $('#facsimile'),
        mapNode = $('#detail-map')
      if (originalNode) run(() => original(d, originalNode))
      if (mapNode) run(() => import('./map.js').then((m) => m.mini(mapNode, d)))
    },
  }
}

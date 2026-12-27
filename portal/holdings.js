import {
  h,
  $,
  set,
  link,
  btn,
  icon,
  label,
  actions,
  changes,
  fmt,
  table,
  select,
  badge,
  ctx,
  replace,
  empty,
  shorten,
  kv,
  get,
  pager,
  date,
  bytes,
  run,
  ext,
  csv,
} from '/web/ui.js'
import { name, metric, byCode, chart, flag, definition } from '/web/data.js'
import {
  db,
  getTask,
  getSource,
  src,
  latest,
  info,
  taskName,
  complete,
  accessLabel,
  decisionLabel,
  methods,
  status,
  reviewed,
  taskMatches,
  sourceLink,
  taskLink,
  recordLink,
  workLink,
  title,
  tabs,
  localTabs,
  quick,
  sourceFilter,
  tools,
  section,
  paged,
  noItems,
  listRow,
  libraryLink,
  mapping,
} from './core.js'

const views = [
  ['catalog', '统一目录', 'list'],
  ['explore', '资源管理器', 'grid'],
  ['record', '档案与追溯', 'book'],
]
const sections = [
  ['summary', '概览'],
  ['original', '原件与版本'],
  ['content', '内容'],
  ['output', '加工成果'],
  ['proof', '证据'],
  ['use', '关联使用'],
  ['history', '历史'],
]
const materials = () => complete()
const tasksMatching = (q) =>
  materials().filter(
    (t) =>
      (!q.source || t.source == q.source) && taskMatches(t, q.q) && (!q.kind || q.kind === t.kind),
  )
const ingest = () => [
  btn('upload', label('folder', '导入资料')),
  btn('book', label('plus', '登记资料'), '', 'primary'),
]
const emptyLocal = () =>
  empty('本地还没有待管理的资料', '可登记书目、导入原件，或查阅已经发布的只读馆藏。', [
    ...ingest(),
    link('holdings', '浏览公开馆藏', { scope: 'public' }, 'button'),
  ])
function catalog(q) {
  const list = tasksMatching(q)
  return !materials().length
    ? emptyLocal()
    : h`<section class="panel stack"><div class="row">
 ${quick()}${sourceFilter(q)}${select('kind', '获取方式', [['', '全部方式'], ...Object.entries(methods)], q.kind, 'filter')}
 ${btn('exportHoldings', label('download', '导出目录'), '', 'plain push')}</div>
 ${
   list.length
     ? paged(list, (items) =>
         table(
           ['资料名称', '来源', '取得方式', '原件', '编目状态', '入馆时间', '操作'],
           items.map((t) => {
             const r = latest(t.id),
               d = info(r?.id)
             return [
               h`<div>${recordLink(t, shorten(taskName(t), 68))}</div><small>WL-${t.id}　${d.kind || '未编目'}　${d.year}</small>`,
               sourceLink(t.source),
               methods[t.kind],
               t.kind === 'catalog'
                 ? '无原件'
                 : t.duplicate
                   ? badge('重复副本', 'warn')
                   : bytes(t.total),
               reviewed(t),
               date(t.finished),
               workLink(t, '加工 ›'),
             ]
           }),
         ),
       )
     : noItems()
 }<p class="muted">共 ${fmt(list.length)} 条本地馆藏</p></section>`
}
actions.exportHoldings = () =>
  csv('本地馆藏目录', [
    ['编号', '题名', '来源', '类型', '许可快照', '原件摘要', '入馆时间'],
    ...tasksMatching(ctx.q).map((t) => [
      'WL-' + t.id,
      taskName(t),
      src(t.source),
      info(latest(t.id)?.id).kind,
      t.terms,
      t.sha256,
      date(t.finished),
    ]),
  ])
function explorer(q) {
  const all = materials()
  if (!all.length) return emptyLocal()
  const dimension = q.groupBy || 'source'
  const group = (t) =>
    dimension === 'source'
      ? src(t.source)
      : dimension === 'topic'
        ? info(latest(t.id)?.id).topic || '未分主题'
        : info(latest(t.id)?.id).kind || methods[t.kind]
  const keys = byCode(all, group),
    k = q.key || keys[0]
  const list = all.filter((t) => group(t) === k && taskMatches(t, q.q))
  const t = list.find((t) => t.id == q.id) || list[0],
    d = info(latest(t?.id)?.id)
  return h`<div class="panel explorer triple"><aside class="stack tight">
 ${select(
   'groupBy',
   '分组方式',
   [
     ['source', '按来源归集'],
     ['type', '按资料类型'],
     ['topic', '按主题'],
   ],
   dimension,
   'groupBy',
 )}
 ${keys.map((x) => link('holdings', h`${label('folder', x)}　${badge(all.filter((t) => group(t) === x).length, 'gray')}`, { mode: 'explore', groupBy: dimension, key: x }, x === k ? 'current' : ''))}</aside>
 <section class="stack"><h2>${k}</h2>${quick('q', '在集合内查找卷册或文件')}
 ${
   list.length
     ? paged(list, (items) =>
         items.map((t) =>
           link(
             'holdings',
             h`<div class="row"><span class="grow">${taskName(t)}</span>${reviewed(t)}</div>
 <small>${info(latest(t.id)?.id).year || '未标年代'}　·　WL-${t.id}</small>`,
             { ...q, id: t.id },
             'todo-item ' + (q.id == t.id ? 'current' : ''),
           ),
         ),
       )
     : noItems()
 }</section>
 <aside class="stack"><h3>资料预览</h3>${
   t &&
   h`<div class="record-book"><strong>${shorten(taskName(t), 58)}</strong><small>${d.year || 'WL-' + t.id}</small>${icon('book')}</div>
 ${kv([
   ['资料来源', src(t.source)],
   ['文件大小', bytes(t.total)],
   ['加工进度', reviewed(t)],
   ['授权范围', accessLabel[d.access] || '待核验'],
 ])}
 ${link('holdings', '查看完整档案', { mode: 'record', id: t.id }, 'button primary')}${workLink(t, '补充编目', 'proof', 'button')}`
 }</aside></div>`
}
changes.groupBy = (v) => replace({ groupBy: v, key: null, id: null, q: null, page: null })

function localRecord(q) {
  const t = getTask(q.id) || materials()[0]
  if (!t) return emptyLocal()
  const history = db.reviews.filter((r) => r.task === t.id)
  const review = history.find((r) => r.id == q.rid) || history[0]
  const d = info(review?.id),
    s = getSource(t.source)
  const related = db.tasks.filter((x) => x.id !== t.id && x.sha256 && x.sha256 === t.sha256)
  const editions = db.editions.filter(
    (e) => history.some((x) => x.id === e.review) || e.record === 'WL-' + t.id,
  )
  const tab = q.tab || 'summary'
  let body
  if (tab === 'original')
    body = h`${kv([
      ['原件', t.target],
      ['文件大小', bytes(t.total)],
      ['内容摘要', t.sha256],
      ['相同原件', related.length + ' 条'],
    ])}
 ${t.kind !== 'catalog' && btn('original', '核验并获取原件', t.id, 'primary')}
 ${related.map((x) => listRow(recordLink(x, taskName(x)), reviewed(x), date(x.created)))}
 ${history.map((x) => listRow(link('holdings', '复核 #' + x.id + ' · ' + x.title, { ...q, tab: 'content', rid: x.id }), badge(decisionLabel[x.decision]), x.locator))}`
  else if (tab === 'content')
    body = h`<h3>复核 #${review?.id || '—'}</h3>
 <div class="paper pre">${d.text || '暂无校正文字'}</div>
 ${d.table && h`<pre class="paper">${d.table}</pre>`}${kv([
   ['关联对象', d.objects],
   ['别名', d.aliases],
   ['坐标', d.lon != null ? d.lon + '，' + d.lat : '未标注'],
 ])}`
  else if (tab === 'output') {
    const m = mapping(review?.id)
    body = h`${kv([
      ['文字', fmt(d.text?.length || 0) + ' 字'],
      ['表格', d.table ? '已提取' : '未提取'],
      ['指标', m?.metric],
      ['目标单位', m?.unit],
      ['复核说明', review?.note],
    ])}
   <div class="row">${workLink(t, '原件对照', 'proof', 'button')}${workLink(t, '数据标准化', 'normalize', 'button primary')}</div>`
  } else if (tab === 'proof')
    body = h`${kv([
      ['来源', sourceLink(t.source)],
      ['采集任务', taskLink(t, 'CL-' + t.id)],
      ['采集时间', date(t.finished)],
      ['取得时条款', t.terms],
      ['当前条款', s.terms],
      ['原始定位', review?.locator],
      ['原件摘要', t.sha256],
    ])}
 ${t.kind !== 'catalog' && btn('original', '核验并下载原件', t.id)}`
  else if (tab === 'use')
    body = h`${section('关联发布')}${editions.length ? editions.map((e) => listRow(link('delivery', e.record + ' · v' + e.id, { mode: 'versions' }), e.reason, date(e.created))) : '尚未发布'}
 ${section('关联生产项目')}<div class="stack" id="usage">正在核对引用…</div>`
  else if (tab === 'history')
    body = h`${history.map((x) => listRow('复核 #' + x.id + '　' + x.note, badge(decisionLabel[x.decision]), date(x.created)))}${listRow('入馆 · ' + methods[t.kind], status(t), date(t.finished))}`
  else
    body = kv([
      ['资料编号', 'WL-' + t.id],
      ['资料标题', taskName(t)],
      ['资料来源', sourceLink(t.source)],
      ['取得方式', methods[t.kind]],
      ['地区', name(d.region)],
      ['主题', d.topic],
      ['描述年代', d.year],
      ['语种', s.language],
      ['定位', review?.locator],
      ['访问范围', accessLabel[d.access] || '待核验'],
      ['采集时间', date(t.finished)],
    ])
  return h`<section class="panel stack"><div class="row"><h2>${taskName(t)}</h2>${reviewed(t)}${workLink(t, '进入加工', 'proof', 'button push primary')}</div>
 ${tabs(sections, tab, 'tab', { ...q, id: t.id })}<div class="stack record-main">${body}</div></section>`
}

async function readOnly(q, node) {
  if (!node) return
  const data = await get('search', {
    q: q.q,
    kind: q.type,
    region: q.region,
    source: q.provider,
    page: q.page,
  })
  if (!node.isConnected) return
  const filter = (key, labelName, items) =>
    select(
      key,
      labelName,
      [
        ['', '全部' + labelName],
        ...items.map(([v, n]) => [v, (key === 'region' ? name(v) : v) + ' · ' + n]),
      ],
      q[key],
      'filter',
    )
  set(
    node,
    h`<div class="row">${quick('q', '跨馆藏检索')}${filter('type', '类型', data.facets.kind)}${filter('region', '地区', data.facets.region)}${filter('provider', '来源', data.facets.source)}
 ${link('holdings', '清除条件', { scope: 'public' })}</div><p>共 ${fmt(data.count)} 条已发布资料</p>
 ${
   data.count
     ? table(
         ['名称', '地区', '主题', '资料类型', '来源', '状态'],
         data.rows.map((d) => [
           libraryLink(d, d.title),
           name(d.region),
           d.topic,
           d.kind,
           shorten(d.source, 50),
           badge(d.status),
         ]),
       )
     : empty('暂无公开记录')
 }
 ${pager(data.count, data.pageSize, q.page)}`,
  )
}
async function publicRecord(id) {
  const { doc: d, related } = await get('detail', { id })
  return h`<section class="panel stack"><div class="row"><h2>${d.title}</h2>${badge('只读选集', 'blue')}${btn('back', '返回', '', 'push')}</div>
 ${kv([
   ['资料编号', id],
   ['来源', d.source],
   ['版本', d.version],
   ['地区', name(d.region)],
   ['主题', d.topic],
   ['许可', d.terms],
   ['证据定位', d.locator],
   ['网址', ext(d.url)],
 ])}
 ${
   d.definition &&
   h`${chart([{ label: d.title, rows: d.observations.filter((r) => r.source === d.source) }], { unit: d.unit })}
 ${table(
   ['年份', '原值', '单位', '来源', '性质', '证据'],
   d.observations.map((x) => [
     x.year,
     String(x.value),
     d.unit,
     x.source,
     flag(x.kind),
     x.evidence || x.note || '未提供',
   ]),
 )}
 ${definition(d.definition)}${link('production', '查阅指标与口径', { mode: 'metrics', q: d.metric }, 'button')}`
 }
 ${d.text && h`<div class="paper pre">${d.text}</div>`}
 ${d.properties && h`<details><summary>原始属性</summary><pre>${JSON.stringify(d.properties, null, 2)}</pre></details>`}
 ${related.length > 0 && h`<h3>关联资料</h3>${related.map((x) => libraryLink(x.id, x.title))}`}</section>`
}
async function usage(node, t) {
  if (!node || !t) return
  const used = []
  for (const p of db.projects) {
    const { history } = await get('matrix', { id: p.id })
    for (const c of history.filter((c) => c.candidate.task === t.id))
      used.push(
        link(
          'production',
          p.title +
            ' · ' +
            name(c.region) +
            ' · ' +
            c.year +
            ' · ' +
            metric(c.metric).label +
            ' · 记录 #' +
            c.id,
          {
            mode: 'verify',
            id: p.id,
            metric: c.metric,
            region: c.region,
            year: c.year,
            tab: 'history',
          },
        ),
      )
  }
  set(node, used.length ? used : '尚无采用记录')
}
export async function holdings(q) {
  const mode = q.mode || 'catalog'
  const published = q.scope === 'public'
  let body =
    mode === 'record'
      ? q.public
        ? await publicRecord(q.public)
        : localRecord(q)
      : mode === 'explore'
        ? explorer(q)
        : h`${localTabs(
            [
              ['local', '本地入馆 · ' + materials().length],
              ['public', '已发布馆藏'],
            ],
            q.scope || 'local',
            'scope',
            { mode: 'catalog' },
          )}
 ${published ? h`<section class="panel stack" id="public-index"><div class="note">正在读取公开馆藏。首次查阅需要建立临时索引，可先处理其他工作。</div></section>` : catalog(q)}`
  return {
    title: '馆藏中心',
    body: h`${title('馆藏中心', ingest())}
 <div class="row between">${tabs(views, mode)}${tools([
   ['acquire', '采集中心', 'database'],
   ['process', '资料加工', 'edit'],
 ])}</div>${body}`,
    mount() {
      if ($('#public-index')) run(() => readOnly(q, $('#public-index')))
      if ($('#usage')) run(() => usage($('#usage'), getTask(q.id) || materials()[0]))
    },
  }
}

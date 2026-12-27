import {
  h,
  $,
  set,
  get,
  link,
  btn,
  icon,
  label,
  actions,
  forms,
  fmt,
  highlight,
  pager,
  table,
  select,
  field,
  topicArt,
  badge,
  ctx,
  go,
  toast,
  dialog,
  empty,
  shorten,
} from '/web/ui.js'
import { meta, name, themes } from '/web/data.js'
import {
  supportsAtlas,
  groups,
  fields,
  channel,
  filters,
  shown,
  searchForm,
  sectionTitle,
  tabs,
  doclink,
  result,
  facet,
  pref,
  pick,
  changePicked,
  art,
  years,
  sourceName,
  itemInfo,
  noData,
  remember,
} from './core.js'

const categories = [
  ['自然地理', 0, [1]],
  ['人口与社会', 1, [2]],
  ['经济与产业', 2, [8, 11]],
  ['农业与粮食', 3, [9]],
  ['能源与资源', 4, [7]],
  ['交通运输', 5, [3, 4, 5, 6]],
  ['国际贸易', 6, [10]],
  ['科技与教育', 7, [12]],
  ['公共健康', 8, [14]],
  ['生态环境', 9, [1]],
  ['国际组织', 10, [15]],
  ['公共事务', 11, [13]],
]
function category(c) {
  const [, i, ds] = c
  return meta.metrics.filter(
    (d) =>
      ds.includes(d.domain) &&
      (ds[0] !== 1 || /森林|保护区|排放|暴露|污染|环境|水资源|气温/.test(d.label) === (i === 9)),
  )
}
const catLink = (c, body, cls = '') => link('catalog', body, { mode: 'tree', cat: c[1] }, cls)
export const cover = (t, sub = true) =>
  link(
    'topic',
    h`<img src="/web/art/${t.id}.webp" alt=""><div><h3>${t.name}</h3>${sub && h`<span>${['制造业规模、比重与实际增速', '人口规模、结构与城市化', '森林覆盖、面积与土地利用', '机场设施与遥感场景'][themes.indexOf(t)]}</span>`}</div>`,
    { id: t.id, mode: 'read' },
    'cover',
  )
export function home() {
  return {
    title: '馆藏检索',
    body: h`<section class="home-hero"><div>
    <h1>馆藏检索</h1>
    <p>查找世界各地的文献、统计数据与地理记录</p>
    ${searchForm({}, true)}
    </div></section>
    <div class="home-shelf">
    ${sectionTitle('精选专题', link('topic', h`全部专题 ${icon('arrow')}`))}
    <div class="covers">${themes.slice(0, 3).map((t) => cover(t))}</div>
    ${supportsAtlas() && link('map', h`<div><h2>从地图探索</h2><p>选择一个地方，查阅当地的资料与统计。</p><span>打开地图 ${icon('arrow')}</span></div><canvas id="miniMap" width="1000" height="500" aria-hidden="true"></canvas>`, {}, 'map-invite')}
    </div>`,
    mount() {
      const canvas = $('#miniMap')
      if (!canvas) return
      const show = () => import('./map.js').then((m) => m.mini(canvas)).catch(() => {})
      const watch = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            watch.disconnect()
            show()
          }
        },
        { rootMargin: '160px' },
      )
      watch.observe(canvas)
      ctx.beforeLeave = () => watch.disconnect()
    },
  }
}
export function smallSearch(form, value, placeholder = '检索本页资料') {
  return h`<form data-form="${form}" class="compact-search">${icon('search')}<input type="search" name="q" aria-label="${placeholder}" value="${value}" placeholder="${placeholder}"><button class="plain" aria-label="查找">${icon('arrow')}</button></form>`
}
forms.localSearch = (values) => go(ctx.view, { ...ctx.q, ...values, page: null })
export function breadcrumbs(title, links = []) {
  return h`<div class="row crumbs">${btn('back', label('left', '返回'), '', 'plain')}${link('home', '首页')}${[...links, title].map((x) => [icon('right'), x])}</div>`
}
export function chips(q) {
  return h`<div class="row chips" id="chips">${Object.entries(filters(q)).map(([k, v]) => fields[k] && btn('removeFilter', h`${fields[k]} · ${shorten(shown(k, v), 39)} ${icon('close')}`, k, 'small'))}
  ${Object.keys(filters(q)).length > 0 && link(ctx.view, '清除条件', channel(), 'quiet')}</div>`
}
actions.removeFilter = (k) => go(ctx.view, { ...ctx.q, [k]: null, page: null })
function checkYears(values) {
  if (values.from && values.to && +values.from > +values.to) throw new Error('起年不能晚于止年')
  if (!values.from && !values.to) values.date = null
}
forms.interval = (values) => {
  checkYears(values)
  go(ctx.view, { ...ctx.q, ...values, page: null })
}
function dateFields(q) {
  return h`${select(
    'date',
    '年代类型',
    [
      ['year', '描述年代'],
      ['issued', '出版时间'],
    ],
    q.date,
  )}
 <div class="row"><input aria-label="起年" type="number" min="-9999" max="9999" placeholder="起年" name="from" value="${q.from}">—<input aria-label="止年" type="number" min="-9999" max="9999" name="to" placeholder="止年" value="${q.to}"></div>`
}
export function interval(q) {
  return h`<form class="stack tight" data-form="interval">${dateFields(q)}<button>应用时间范围</button></form>`
}
const facetKeys = ['kind', 'region', 'topic', 'source', 'language', 'status']
function filterDrawer(q, facets) {
  return h`<form class="stack filter-drawer" data-form="applyFilters">
    ${facetKeys.map((k) => h`<label>${fields[k]}${facet(k, facets[k], q[k], fields[k], '')}</label>`)}
    <div class="stack tight">${dateFields(q)}</div>
    <div class="row">${link('advanced', '高级检索', { ...filters(q), mode: q.within ? 'text' : null })}</div>
    <div class="filter-footer">
      <button class="primary">应用筛选</button>
      <button value="map">${label('map', '地图选区')}</button>
      <button type="button" class="plain" data-action="clearDrawer">重置</button>
    </div>
  </form>`
}
actions.clearDrawer = (_, el) => {
  for (const field of el.form.querySelectorAll('input,select')) {
    if (field.tagName === 'SELECT') field.selectedIndex = 0
    else field.value = ''
  }
}
forms.applyFilters = (values, _, button) => {
  checkYears(values)
  const next = { ...ctx.q, ...values, page: null }
  if (button?.value === 'map') return go('map', { ...filters(next), mode: 'objects', tool: 'box' })
  go('search', next)
}
export function sidebar(q, facets, keys = facetKeys, scope = q) {
  return h`<aside class="filters stack"><div class="row between"><h3>筛选资料</h3>${link(ctx.view, '重置', channel(), 'muted')}</div>
 ${keys.map((k) => h`<label>${fields[k]}${facet(k, facets[k], q[k])}</label>`)}
 ${interval(q)}${link('map', label('map', '地图选区'), { ...filters(scope), mode: 'objects', tool: 'box', page: null }, 'button')}</aside>`
}
export const sortSelect = (q) =>
  select(
    'sort',
    '排序',
    [
      ['', '相关性'],
      ['recent', '最近入库'],
      ['issued', '出版时间'],
      ['year', '描述年代 ↓'],
      ['old', '描述年代 ↑'],
      ['title', '标题'],
    ],
    q.sort,
    'filter',
  )
export const modeSelect = (q, def = 'list') =>
  tabs(
    ctx.view,
    [
      ['list', '列表', 'list'],
      ['table', '表格', 'table'],
    ],
    q.layout || def,
    'layout',
    q,
    'segments',
  )

function titleHit(title, query) {
  const words = query?.trim().toLowerCase()
  if (words && title.includes(' · ') && title.replaceAll(' · ', '').toLowerCase().includes(words))
    return h`<mark>${title}</mark>`
  return highlight(title, query)
}
export function rows(data, q, { hideMeta = false } = {}) {
  const { pageSize, count, rows: items } = data
  if (!items.length)
    return q.page > 0
      ? empty('当前页已没有资料', '', link(ctx.view, '返回第一页', { ...q, page: 0 }))
      : noData()
  // Description years constrain an observation. Publication years do not.
  // Keep a single selected year even when the value is missing.
  const period = q.date !== 'issued' && (q.from || q.to)
  const selectedYears = period
    ? meta.years.filter((y) => (!q.from || y >= +q.from) && (!q.to || y <= +q.to)).join(',')
    : null
  const endYear = (d) => {
    if (!d.metric || !period || !q.to) return null
    return q.from === q.to ? +q.to : Math.min(+q.to, d.last ?? +q.to)
  }
  const detail = (d) =>
    doclink(
      d,
      titleHit(d.title, q.q),
      { q: q.q, y: endYear(d), read: q.within === 'table' ? 'table' : null },
      'result-title',
    )
  return h`<div id="results">${
    q.layout === 'table'
      ? table(
          ['资料名称', '类型', '地区', '年代', '来源', '可用范围', '操作'],
          items.map((d) => [
            detail(d),
            d.kind,
            name(d.region),
            years(d),
            shorten(sourceName(d.source), 40),
            badge(d.status),
            pick(d.id, true),
          ]),
          'dense',
        )
      : items.map(
          (d) => h`<div class="hit">
 ${art(d)}<div class="stack tight grow">${detail(d)}${itemInfo(d)}
 ${
   d.metric
     ? h`<p class="snippet">原始单位　${d.unit || '未标明'}　·　${d.release ? '来源版次　' + d.release : '馆藏版本　' + d.version}</p>
 <div class="row hit-compare">${link('stats', '地区比较', { mode: 'table', metric: d.metric, source: d.source, years: selectedYears })}${link('map', '查看分布', { mode: 'stats', metric: d.metric, source: d.source, year: endYear(d) })}</div>`
     : q.q && h`<p class="snippet">${highlight(d.snippet, q.q)}</p>`
 }
 ${!hideMeta && h`<details class="hit-actions"><summary>引用与来源</summary><div class="row muted">${d.metric || d.topic} ${d.language !== '未知' && ' · ' + d.language} ${btn('cite', '引用', d.id, 'small plain')}${link('sources', '核对来源', { id: d.source, mode: 'verify', record: d.id })}</div></details>`}</div>
 ${pick(d.id, true)}</div>`,
        )
  }</div>${pager(count, pageSize, q.page)}`
}
export function resultTools(data, q, more = '') {
  return h`<div class="row results-bar"><strong id="total" role="status">${fmt(data.count)} 条资料</strong>${more}<div class="push row">${sortSelect(q)}${modeSelect(ctx.q, ctx.view === 'books' ? 'table' : 'list')}</div></div>
 <details class="result-actions"><summary>更多操作</summary><div class="row tools">${data.rows.length > 0 && btn('pickPage', label('plus', '本页加入已选'), JSON.stringify(data.rows.map((d) => d.id)), 'plain small')}
 ${btn('saveQuery', label('bookmark', '保存检索'), JSON.stringify(filters(q)), 'plain small')}${data.count > 0 && btn('exportSearch', label('download', '导出结果'), JSON.stringify(filters(q)), 'plain small')}</div></details>`
}
actions.pickPage = (v) => {
  changePicked(JSON.parse(v))
  toast('本页资料已加入已选')
}
export async function search(q) {
  const data = await result(q)
  if (q.q) remember('recentQueries', q.q)
  return {
    title: '搜索结果',
    body: h`<section class="search-page">
    <div class="row search-summary"><h1>${q.q ? '检索结果' : '全部馆藏'}</h1>
    ${btn('openFilters', label('filter', '筛选'), '', 'push')}
    ${select('group', '资料门类', [['', '全部门类'], ...groups], q.group, 'filter')}
    </div>${chips(q)}
    <section>${resultTools(data, q)}${rows(data, q)}</section></section>`,
    mount() {
      actions.openFilters = () => dialog('筛选资料', filterDrawer(q, data.facets), 'side-dialog')
    },
  }
}
export async function advanced(q) {
  const { facets } = await result()
  return {
    title: '高级检索',
    body: h`${breadcrumbs('高级检索')}<h1>高级检索</h1><p class="lead">组合题名、正文、地区与年代，缩小检索范围。</p>
 ${tabs(
   'advanced',
   [
     ['build', '组合检索', 'filter'],
     ['text', '全文检索', 'book'],
     ['saved', '检索历史', 'time'],
   ],
   q.mode || 'build',
   'mode',
   q,
 )}
 ${
   q.mode === 'saved'
     ? h`<div class="two space"><div class="stack"><h2>最近检索</h2>${(pref('recentQueries') || []).map((x) => link('search', x, { q: x }))}</div><div class="stack"><h2>已保存的条件</h2>${(pref('queries') || []).map(({ q }) => link('search', Object.values(q).filter(Boolean).join(' · ') || '全部', q))}${link('mine', '管理检索记录', { mode: 'queries' })}</div></div>`
     : h`<form class="stack search-builder" data-form="advanced">
 ${
   q.mode === 'text' &&
   h`<label>检索范围${select(
     'within',
     '检索范围',
     [
       ['body', '校正正文和提取表格'],
       ['text', '仅校正正文'],
       ['table', '仅提取表格'],
     ],
     q.within || 'body',
   )}</label>`
 }
 <div class="row"><label class="grow">关键词<input type="search" name="q" value="${q.q}" placeholder="多词用空格隔开" maxlength="500"></label>
 <label>匹配规则${select(
   'match',
   '匹配规则',
   [
     ['all', '包含全部关键词'],
     ['any', '包含任一关键词'],
     ['phrase', '精确短语'],
   ],
   q.match,
 )}</label></div>
 <div class="two">${field('title', '题名包含', q.title, '限定资料名称')}${field('exclude', '排除词', q.exclude, '不包含以下关键词')}</div>
 <div class="two"><label>资料门类${select('group', '资料门类', [['', '全部门类'], ...groups], q.group)}</label>
 ${['region', 'topic', 'kind', 'source', 'language', 'status'].map((k) => h`<label>${fields[k]}${facet(k, facets[k], q[k], fields[k], '')}</label>`)}
 <label>时间依据${select(
   'date',
   '时间依据',
   [
     ['year', '描述年代'],
     ['issued', '出版时间'],
   ],
   q.date,
 )}</label>
 ${field('from', '起年', q.from, '如 1900', false, 'number')}${field('to', '止年', q.to, '如 2024', false, 'number')}</div>
 <p class="hint">${q.mode === 'text' ? '关键词和排除词只检索当前开放的内容。题名可另作限制，未提取和仅有目录的资料不会命中。' : '检索覆盖资料名称、别名、主题、来源与已开放内容。多词可以选用全部、任一或精确短语匹配。'}</p>
 <div class="row">${link('advanced', '重置', { mode: q.mode })}<button class="primary push">${label('search', '检索资料')}</button></div></form>`
 }`,
  }
}
forms.advanced = (values) => {
  if (values.from && values.to && +values.from > +values.to) throw new Error('起年不能晚于止年')
  return go('search', values)
}
export function catalog(q) {
  const mode = q.mode || 'overview',
    cat = categories[Number(q.cat) || 0] || categories[0]
  return {
    title: '馆藏目录',
    body: h`<div class="page-head row between"><div><h1>馆藏目录</h1><p class="lead">按主题、类型、地区或来源查找资料</p></div>${smallSearch('localSearch', q.q, '搜索分类、指标、国家或来源机构')}</div>
 ${tabs(
   'catalog',
   [
     ['overview', '目录总览', 'grid'],
     ['tree', '分类浏览', 'list'],
     ['quick', '快速定位', 'search'],
   ],
   mode,
 )}
 <div id="catalog-body" class="space">${
   mode === 'overview'
     ? h`${sectionTitle('知识主题', link('catalog', '展开分类树', { mode: 'tree' }))}
 <div class="three cat-grid">${categories
   .filter(
     ([t, i]) =>
       !q.q || [t, ...category(categories[i]).map((d) => d.label)].join(' ').includes(q.q),
   )
   .map((c) => {
     const [text, i] = c,
       ms = category(c)
     return catLink(
       c,
       h`${topicArt(i)}<div class="stack tight"><h3><small class="gold">${String(i + 1).padStart(2, '0')}</small>　${text}</h3><span class="muted">${
         ms
           .slice(0, 3)
           .map((d) => d.label)
           .join('　') || '按主题检索资料'
       }</span><span class="gold">${fmt(ms.length)} 个指标 ${icon('arrow')}</span></div>`,
       'cat-link',
     )
   })}</div>${sectionTitle('按资料门类')}
 <div class="three" id="catalog-groups" aria-live="polite">${groups.map(([id, t], i) => link('search', h`${topicArt(i, 'kind')}${t}${icon('right')}`, { group: id, q: q.q }, 'cat-link'))}</div>`
     : h`<div class="with-side"><aside class="stack tight">${mode === 'tree' ? categories.map((c) => catLink(c, c[0], cat === c ? 'active' : 'side-link')) : Object.entries({ region: '地区', kind: '资料类型', topic: '主题', source: '来源', language: '语言', metric: '统计指标' }).map(([k, t]) => link('catalog', t, { mode, by: k }, k === (q.by || 'region') ? 'active' : 'side-link'))}</aside>
 <section>${
   mode === 'tree'
     ? h`${sectionTitle(cat[0], link('search', '搜索相关资料', { q: cat[0] }))}
 ${category(cat)
   .filter((m) => !q.q || (m.label + m.id + m.en).toLowerCase().includes(q.q.toLowerCase()))
   .map(
     (m) =>
       h`<div class="row list-line"><div class="grow">${link('search', m.label, { metrics: m.id })}<p class="hint">${m.id} · ${m.unit}</p></div>${link('stats', '制表', { mode: 'table', metric: m.id })}${link('map', '分布', { mode: 'stats', metric: m.id })}</div>`,
   )}
 ${!category(cat).length && empty('暂无该主题指标', '', link('search', '按主题词检索', { q: cat[0] }))}`
     : h`<div class="three" id="quick-list">正在读取目录…</div>`
 }</section></div>`
 }</div>`,
    async mount() {
      if (mode === 'overview') {
        const node = $('#catalog-groups')
        const summary = await get('groups', { q: q.q })
        set(
          node,
          groups.map(([id, t], i) => {
            const scope = summary[id] || {}
            const total = Object.values(scope).reduce((a, b) => a + b, 0)
            const key = { q: q.q, group: id }
            return h`<div class="cat-link">${topicArt(i, 'kind')}
        <div class="stack tight"><h3>${link('search', t + ' · ' + fmt(total), key)}</h3>
        <div class="row">${Object.entries(scope).map(([status, n]) => link('search', status + ' ' + fmt(n), { ...key, status }, 'muted'))}${total === 0 && h`<small>暂无匹配资料</small>`}</div></div></div>`
          }),
        )
        return
      }
      if (mode !== 'quick') return
      const node = $('#quick-list')
      const k = q.by || 'region'
      const list =
        k === 'metric'
          ? meta.metrics.map((m) => [m.id, m.regions])
          : (await result()).facets[k] || []
      const items = list.filter(([v]) =>
        (String(v) + shown(k === 'metric' ? 'metrics' : k, v))
          .toLowerCase()
          .includes((q.q || '').toLowerCase()),
      )
      set(
        node,
        items.length
          ? items.map(([v, n]) =>
              link(
                'search',
                h`${shown(k === 'metric' ? 'metrics' : k, v)} <small>${fmt(n)}${k === 'metric' ? ' 地区' : ''}</small>`,
                { [k === 'metric' ? 'metrics' : k]: v },
                'list-line',
              ),
            )
          : noData(),
      )
    },
  }
}

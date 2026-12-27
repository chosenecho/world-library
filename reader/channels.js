import {
  h,
  link,
  btn,
  icon,
  label,
  fmt,
  table,
  select,
  badge,
  empty,
  shorten,
  kv,
  get,
  ext,
  url,
  highlight,
  pager,
} from '/web/ui.js'
import {
  meta,
  name,
  metric,
  themes,
  theme,
  definition,
  chart,
  byCode,
  shownUnit,
  value,
  flag,
} from '/web/data.js'
import {
  result,
  filters,
  sectionTitle,
  tabs,
  doclink,
  pick,
  titleRegion,
  sourceName,
  itemInfo,
  noData,
  facet,
} from './core.js'
import { smallSearch, rows, resultTools, chips, sidebar, breadcrumbs } from './browse.js'

function banner(title, intro, q, image = 'books') {
  return h`<div class="channel-hero ${image}"><div><h1>${title}</h1><p class="lead">${intro}</p>${smallSearch('localSearch', q.q, '检索' + title)}</div></div>`
}
const includes = (s, key) => !key || String(s).toLowerCase().includes(key.trim().toLowerCase())
export async function books(q) {
  const mode = q.mode || 'shelf',
    args = { ...filters(q), group: 'books' }
  const data = await result(args)
  let content
  if (!data.count)
    content = empty(
      q.q || q.status ? '未找到匹配文献' : '尚无已发布的文献',
      '本地采集的文献经复核、发布后会出现在这里。目录、文字和原件分别按授权开放。',
      [link('books', '全部文献'), link('search', '浏览其他馆藏', {}, 'button')],
    )
  else if (mode === 'shelf') {
    const focus = data.rows.find((d) => d.id === q.id) || data.rows[0]
    content = h`<div class="row space between"><h2>馆藏书架　<small>${fmt(data.count)} 册</small></h2>${facet('status', data.facets.status, q.status)}</div>
  <div class="bookshelf">${data.rows.map((d) =>
    link(
      'books',
      h`<div class="binding"><span>${shorten(d.kind, 12)}</span><strong>${shorten(d.title, 24)}</strong><span>${d.issued || '馆藏目录'}</span>${icon('book')}</div>
  <strong>${shorten(d.title, 16)}</strong><small>${shorten(d.source, 17)}</small>`,
      { ...q, id: d.id },
      d === focus ? 'active' : '',
    ),
  )}</div>
  ${
    focus &&
    h`<div class="two space"><div class="stack">${itemInfo(focus)}<h2>${focus.title}</h2><p>${focus.locator}</p>
  <div class="row">${doclink(focus, label('book', focus.access === 'catalog' ? '书目信息' : '开始阅读'), { q: q.q }, 'button primary')}${pick(focus.id)}${btn('cite', '引用', focus.id)}</div></div>${kv(
    [
      ['来源', focus.source],
      ['主题', focus.topic],
      ['语言', focus.language],
      ['使用范围', focus.terms],
      ['发布时间', focus.issued],
    ],
  )}</div>`
  }
  ${pager(data.count, data.pageSize, q.page)}`
  } else if (mode === 'series') {
    content = h`${sectionTitle('按来源与主题归集')}<div class="two"><div class="stack">${data.facets.source.map(([s, n]) => link('books', h`${s}　${badge(n + ' 册')}`, { mode: 'list', source: s }, 'list-line'))}</div>
   <div class="stack">${data.facets.topic.map(([t, n]) => link('books', h`${t}　${badge(n + ' 册')}`, { mode: 'list', topic: t }, 'list-line'))}</div></div>`
  } else
    content = h`${chips(q)}<div class="with-side">${sidebar(q, data.facets, undefined, args)}<section>${resultTools(data, args)}${rows(data, { ...q, layout: q.layout || 'table' })}</section></div>`
  return {
    title: '文献与档案',
    body: h`${banner('文献与档案', '从书架挑选读本，按书目或馆藏系列查找卷册。', q)}
 ${tabs(
   'books',
   [
     ['shelf', '藏书架', 'book'],
     ['list', '专业书目', 'list'],
     ['series', '馆藏系列', 'layers'],
   ],
   mode,
   'mode',
   { q: q.q },
 )}${content}`,
  }
}
export async function entities(q) {
  const mode = q.mode || 'countries'
  const args = {
    ...filters(q),
    group: mode === 'countries' ? 'countries' : mode === 'events' ? 'events' : 'objects',
  }
  const data = await result(args)
  return {
    title: '对象与关系',
    body: h`<div class="page-head row between"><div><h1>对象与关系</h1><p class="lead">按地名、机构、设施和组织关系查找对象档案</p></div>${smallSearch('localSearch', q.q)}</div>
 ${tabs(
   'entities',
   [
     ['countries', '国家与地区', 'globe'],
     ['objects', '对象名录', 'grid'],
     ['events', '事件与关系', 'layers'],
   ],
   mode,
   'mode',
   { q: q.q },
 )}
 ${chips(q)}
 ${
   mode === 'countries'
     ? h`${sectionTitle('地区档案 · ' + fmt(data.count), link('map', '从地图探索'))}
 <div class="four">${data.rows.map(
   (
     d,
   ) => h`<div class="stack tight country-card">${doclink(d, h`<h3>${highlight(d.title, q.q)}　<small>${d.region}</small></h3>`)}<p class="muted">${shorten(d.snippet, 64)}</p>
 <div class="row">${link('entities', '对象', { mode: 'objects', region: d.region })}${link('entities', '关系', { mode: 'events', region: d.region })}${link('search', '统计', { group: 'stats', region: d.region })}${pick(d.id, true)}</div></div>`,
 )}</div>
 ${!data.rows.length && noData()}${pager(data.count, data.pageSize, q.page)}`
     : h`<div class="with-side">${sidebar(q, data.facets, ['region', 'topic', 'source', 'kind'], args)}<section>${resultTools(data, args)}${rows(data, q)}</section></div>`
 }`,
  }
}
async function publicationYears(q, data) {
  const choices = data.facets.issued.filter(([v]) => Number.isInteger(v)).sort(([a], [b]) => b - a)
  const known = choices.reduce((sum, [, n]) => sum + n, 0)
  const opening = h`${sectionTitle('出版与来源版次')}<p class="hint">统计序列按来源标明的发布年份归类，文献按出版年归类。共 ${fmt(known)} 条有年份，${fmt(data.count - known)} 条未标明。打开资料可核对当前版本与可见的历史修订。</p>`
  if (!choices.length)
    return [
      opening,
      empty(
        '当前资料未标明出版或发布年份',
        '可按描述年代浏览。',
        link('time', '按年代浏览', { ...q, mode: 'years' }),
      ),
    ]
  const choose = (year, fallback) => choices.find(([y]) => y == year)?.[0] || choices[fallback]?.[0]
  const second = choose(q.second, 0)
  const first = choose(q.first, 1)
  const query = (y) => ({
    ...filters(q),
    date: 'issued',
    from: y,
    to: y,
    page: null,
    sort: 'recent',
  })
  const periods = first
    ? [
        ['first', first],
        ['second', second],
      ]
    : [['second', second]]
  const columns = await Promise.all(
    periods.map(async ([key, y]) => {
      const args = query(y)
      const items =
        known === data.count && choices.length === 1 && !q.page ? data : await result(args)
      return h`<section class="stack panel">
    <div class="row between">${select(
      key,
      key === 'first' ? '对照年份' : '出版年份',
      choices.map(([v]) => [v, v + ' 年']),
      y,
      'filter',
    )}${badge(fmt(items.count) + ' 条资料')}</div>
    <div class="row muted">${items.facets.source.length} 个来源　·　${items.facets.kind.length} 种类型</div>
    <div>${items.rows.slice(0, 6).map((d) => h`<div class="list-line stack tight">${doclink(d, shorten(d.title, 44))}<small class="muted">${sourceName(d.source)}　·　${d.id.startsWith('WL-') ? '发布 #' + d.version : d.release || d.version}</small></div>`)}</div>
    ${link('time', '查看该年全部资料', { ...args, mode: 'list' }, 'button')}</section>`
    }),
  )
  return [opening, h`<div class="${first ? 'two' : ''} top">${columns}</div>`]
}
export async function time(q) {
  const data = await result(filters(q))
  const facets = data.facets.year.slice().sort((a, b) => a[0] - b[0])
  const mode = q.mode || 'years'
  const years = facets.map(
    ([y, n]) =>
      h`<a data-route class="time-block" href="${url('time', { ...q, from: y, to: y, mode: 'list', date: 'year', page: null })}"><strong>${y} 年</strong><meter min="0" max="${Math.max(1, ...facets.map((x) => x[1]))}" value="${n}"></meter>${fmt(n)} 条</a>`,
  )
  return {
    title: '年代目录',
    body: h`<div class="page-head row between"><div><h1>年代目录</h1><p class="lead">统计序列按首年计数，年代范围检索包含与该区间交叠的序列。</p></div>${smallSearch('localSearch', q.q)}</div>
 ${tabs(
   'time',
   [
     ['years', '按年代浏览', 'time'],
     ['list', '时期资料', 'list'],
     ['compare', '版本与出版', 'book'],
   ],
   mode,
   'mode',
   q,
 )}
 <div class="with-side">${sidebar(q, data.facets, ['kind', 'region', 'source'])}<section>${chips(q)}
 ${mode === 'compare' ? await publicationYears(q, data) : mode === 'years' ? h`${sectionTitle('描述年代')}<div class="three">${years.length ? years : empty('没有明确年代')}</div>` : h`${resultTools(data, q)}${rows(data, q)}`}</section></div>`,
  }
}

function sourceLink(id, count) {
  return link(
    'sources',
    h`<div class="grow"><h3>${sourceName(id)}</h3><p class="muted">${fmt(count)} 条资料</p></div>${icon('right')}`,
    { id, mode: 'dataset' },
    'row list-line',
  )
}
export async function sources(q) {
  let mode = q.mode || 'directory'
  const id = q.id || q.source
  if (!id && mode === 'verify') mode = 'directory'
  const scope = { ...filters(q), source: id }
  const data = await result(id ? scope : {})
  let content, head
  if (!id) {
    const list = data.facets.source.filter(
      ([s]) => includes(sourceName(s), q.q) || includes(s, q.q),
    )
    const offset = (+q.page || 0) * 24
    const recents = [...meta.metrics]
      .filter((x) => x.release && includes(x.label + x.source, q.q))
      .sort((a, b) => b.release.localeCompare(a.release))
    head = banner(
      '来源与数据集',
      '从发布机构和资料系列出发，查阅覆盖范围、版本与原始出处。',
      q,
      'library',
    )
    content =
      mode === 'dataset'
        ? h`${sectionTitle('统计数据集 · ' + recents.length)}
  ${table(
    ['指标与单位', '来源', '覆盖范围', '版本', '操作'],
    recents
      .slice(offset, offset + 24)
      .map((d) => [
        h`${d.label}　${badge(d.unit)}`,
        sourceName(d.source),
        d.regions + ' 个地区',
        d.release,
        link('sources', '查看数据集', { mode: 'dataset', id: d.source, metrics: d.id }),
      ]),
  )}${pager(recents.length, 24, q.page)}`
        : mode === 'updates'
          ? h`${sectionTitle('来源标明的版次')}
  ${recents.slice(offset, offset + 24).map((d) => h`<div class="row list-line">${badge(d.release)}${link('sources', d.label, { id: d.source, mode: 'dataset', metrics: d.id })}<small class="grow">${sourceName(d.source)}</small></div>`)}
  ${pager(recents.length, 24, q.page)}`
          : h`${sectionTitle('常用来源')}
  <div class="three">${list.slice(0, 3).map(([s, n]) => link('sources', h`${icon('globe')}<div class="grow"><h3>${shorten(sourceName(s), 42)}</h3><small>${fmt(n)} 条资料</small></div>${icon('right')}`, { mode: 'dataset', id: s }, 'source-chip row'))}</div>
  ${sectionTitle('全部来源 · ' + fmt(list.length))}<div class="two">${list.slice(offset, offset + 24).map(([s, n]) => sourceLink(s, n))}</div>
  ${!list.length && noData()}${pager(list.length, 24, q.page)}`
  } else {
    head = h`${breadcrumbs('来源档案', [link('sources', '来源与数据集')])}<div class="row between"><h1>${sourceName(id)}</h1>${smallSearch('localSearch', q.q, '在该来源中检索')}</div><p class="lead">${fmt(data.count)} 条资料 · ${data.facets.region.length} 个地区 · ${data.facets.topic.length} 个主题</p>`
    if (mode === 'verify') {
      const record = q.record || data.rows[0]?.id
      if (record) {
        const { doc: d, history } = await get('detail', { id: record })
        const matching = d.source === id
        content = matching
          ? h`<div class="with-side"><aside class="stack"><h3>选择核验记录</h3>${data.rows.map((r) => link('sources', shorten(r.title, 48), { ...q, record: r.id }, r.id === record ? 'active' : 'side-link'))}${pager(data.count, data.pageSize, q.page)}</aside>
     <section class="stack"><h2>${d.title}</h2>${itemInfo(d)}
     ${kv([
       ['资料编号', d.id],
       ['当前版本', d.version],
       ['引用位置', d.locator || d.properties?.source_record_id],
       ['许可范围', d.terms],
       ['校验摘要', d.sha256 || d.properties?.metadata_sha256],
       ['原始位置', ext(d.url)],
     ])}
     ${d.definition && definition(d.definition)}
     ${
       d.observations &&
       table(
         ['年份', '原始数值', '来源', '性质', '证据'],
         d.observations.map((r) => [
           r.year,
           String(r.value),
           r.source,
           flag(r.kind),
           r.evidence || r.note || '未附原表行号',
         ]),
       )
     }
     ${history.map((x) => h`<div class="list-line">版本 ${x.version}　${x.reason}</div>`)}
     <div class="row">${doclink(d, '打开完整资料', {}, 'button primary')}${btn('cite', '复制引用', d.id)}${pick(d.id)}</div></section></div>`
          : empty('记录不属于当前来源')
      } else content = noData()
    } else {
      content = h`${chips({ ...q, source: null })}<div class="with-side">${sidebar(q, data.facets, ['kind', 'region', 'topic', 'status'], scope)}<section>${resultTools(data, scope)}${rows(data, q)}</section></div>`
    }
  }
  return {
    title: '来源与数据集',
    body: h`${head}${
      !id
        ? tabs(
            'sources',
            [
              ['directory', '来源名录', 'book'],
              ['dataset', '数据集目录', 'list'],
              ['updates', '版本记录', 'time'],
            ],
            mode,
            'mode',
            { q: q.q },
          )
        : h`<div class="row between">${tabs(
            'sources',
            [
              ['dataset', '数据集目录', 'database'],
              ['verify', '记录核验', 'shield'],
            ],
            mode,
            'mode',
            { ...q, record: null },
          )}${link('sources', '返回来源名录')}</div>`
    }${content}`,
  }
}
const guides = {
  industry: [
    '制造业增加值记录制造活动创造的新增价值。当年美元是名义金额，跨年度比较会受到价格与汇率变化影响。',
    '制造业增加值占 GDP 的比例反映制造业在本经济体中的相对规模。',
    '实际增速以不变价衡量。名义总量的变化与实际增长率应分开阅读。',
    '中高技术制造业增加值占比可观察产业内部结构。请核对各项数据实际覆盖年份。',
  ],
  population: [
    '总人口为理解人口结构的基数。',
    '年度增速反映人口变动方向。',
    '老年人口占比描述年龄结构。',
    '城市人口占比受各地城市定义影响。',
  ],
  forest: [
    '森林覆盖率以陆地面积为分母。',
    '绝对面积和覆盖率需要并列解读。',
    '耕地占比可以补充土地利用背景。',
    '土地面积与国土表面积有不同的水域口径。',
  ],
}
function shelf(q) {
  const list = themes.filter((t) => includes(t.name + t.en + t.group + t.desc, q.q))
  const first = list[0]
  const buttons = (t) =>
    h`<div class="row">${link('topic', label('book', '阅读专题'), { mode: 'read', id: t.id }, 'button primary')}${link('topic', '浏览资料集', { id: t.id, mode: 'collection' }, 'button')}</div>`
  return h`<div class="row between page-head"><h1>专题资料</h1>${smallSearch('localSearch', q.q, '搜索专题、主题或关键词')}</div>
 ${tabs(
   'topic',
   [
     ['shelf', '专题推荐', 'book'],
     ['all', '全部专题', 'grid'],
   ],
   q.mode || 'shelf',
   'mode',
   { q: q.q },
 )}
 ${
   !first
     ? noData()
     : h`${q.mode !== 'all' && h`<div class="feature-book"><img src="/web/art/${first.id}.webp" alt=""><div class="stack"><span class="gold">本期推荐　/　${first.group}</span><h1>${first.name}</h1><em>${first.en}</em><p>${first.desc}</p>${buttons(first)}</div></div>`}
 ${sectionTitle(q.mode === 'all' ? '全部专题' : '更多专题')}<div class="three">${list.slice(q.mode === 'all' ? 0 : 1).map((t) => h`<div class="stack tight">${link('topic', h`<img class="topic-poster" src="/web/art/${t.id}.webp" alt="${t.name}">`, { mode: 'read', id: t.id })}<small class="gold">${t.group}</small><h2>${t.name}</h2><p>${t.desc}</p>${buttons(t)}</div>`)}</div>`
 }`
}

export async function topic(q) {
  if (!q.id) return { title: '专题资料', body: shelf(q) }
  const t = theme(q.id),
    air = t.id === 'airport'
  const metrics = t.metrics.filter((m) => meta.defs[m])
  const scope = air ? { topic: '机场' } : { metrics: metrics.join(',') }
  const mode = q.mode || 'read'
  const head = h`${breadcrumbs(t.name, [link('topic', '专题资料')])}<div class="row between"><h1>${t.name}</h1>
 ${tabs(
   'topic',
   [
     ['read', '专题读本', 'book'],
     ['collection', '专题资料集', 'database'],
   ],
   mode,
   'mode',
   { id: t.id, chapter: q.chapter },
 )}</div>`
  if (!air && !metrics.length)
    return {
      title: t.name,
      body: h`${head}${empty('本地选集尚未收录本专题指标', t.desc, link('topic', '浏览其他专题'))}`,
    }
  if (mode === 'collection') {
    const args = { ...filters(q), ...scope }
    if (q.m && metrics.includes(q.m)) args.metrics = q.m
    const data = await result(args)
    return {
      title: t.name + ' · 资料集',
      body: h`${head}
  <div class="row space between">${smallSearch('localSearch', q.q, '在本专题内搜索地区、标题或指标')}
  ${air ? h`${link('topic', '大型机场', { id: t.id, mode, q: '大型机场' }, 'button')}${link('topic', '遥感目录', { id: t.id, mode, kind: '遥感目录' }, 'button')}` : select('m', '选取指标', [['', '全部指标'], ...metrics.map((m) => [m, metric(m).label])], q.m, 'filter')}
  ${btn('exportSearch', label('download', '获取专题资料包'), JSON.stringify(args), 'primary')}</div>
  <div class="with-side">${sidebar(q, data.facets, ['kind', 'region', 'source'], args)}<section>${resultTools(data, args)}${rows(data, q)}</section></div>`,
    }
  }
  const chapters = air
    ? ['机场与航空设施', '大型机场', '遥感场景目录', '估算与精度']
    : ['专题导读', ...metrics.map((m) => metric(m).label), '地区对照', '资料来源', '编制说明']
  const n = Math.min(chapters.length - 1, Math.max(0, +q.chapter || 0))
  const chapterLink = (i, title, cls = '') =>
    link('topic', title, { id: t.id, mode: 'read', chapter: i, y: q.y }, cls)
  const related = (text, extra = {}) =>
    link('topic', text, { mode: 'collection', id: t.id, chapter: n, ...extra }, 'button')
  let body
  if (air) {
    const args = [{}, { q: '大型机场', kind: '对象' }, { kind: '遥感目录' }, { kind: '遥感估算' }][
      n
    ]
    const data = await result({ ...scope, ...args })
    body = h`<p class="reading">${['机场档案和周边观测资料可以从不同角度说明设施分布。请分别核对位置与来源。', '按来源提供的机场规模标记筛选。位置表示设施点。', '场景范围仅表示影像覆盖，整景云量不代表机场局部云量。目录不提供影像像素。', '估算值需要结合测量方法与精度说明使用。'][n]}</p>
   <div class="row">${badge(fmt(data.count) + ' 条记录')}${related('查看本节资料', args)}${link('map', '在地图中查看', { mode: 'objects', ...scope, ...args })}</div>
   ${data.rows.slice(0, 7).map((d) => h`<div class="list-line">${doclink(d)}${itemInfo(d)}</div>`)}`
  } else if (!n) {
    body = h`<img class="topic-poster" alt="" src="/web/art/${t.id}.webp"><p class="reading">${t.desc}</p>
  ${metrics.map((m, i) => h`<section class="list-line"><h3>${chapterLink(i + 1, metric(m).label)}</h3><p>${guides[t.id][t.metrics.indexOf(m)]}</p></section>`)}`
  } else if (n === chapters.length - 2) {
    body = h`${metrics.map(
      (m) =>
        h`<div class="stack list-line"><h3>${metric(m).label}</h3>${kv([
          [
            '来源',
            link('sources', sourceName(metric(m).source), {
              id: metric(m).source,
              mode: 'dataset',
              metrics: m,
            }),
          ],
          ['版本', metric(m).release],
          ['指标代码', m],
          ['覆盖地区', metric(m).regions],
        ])}</div>`,
    )}`
  } else if (n === chapters.length - 1) {
    body = h`<p class="reading">专题读本按本地选集的指标定义自动整理，地区对照优先选用各指标标注的主来源。同一地区的其他来源可在详情中并列核验。未取得的年份保留为空，历史沿用记录仍标明原有性质。</p>
   <p>所属选集　${meta.release}</p>${related('核对所有资料')}`
  } else {
    const selected = metrics[n - 1]
    const data = await get('statistics', { metrics: metrics.join(',') })
    const items = data.rows.filter((r) => metric(r.metric).source === r.source)
    const years = byCode(items, (r) => r.year)
    const year = Number(q.y) || years.at(-2) || years.at(-1)
    const regions = byCode(items, (r) => r.region)
    const codes = [
      ...new Set([q.region || 'KOR', 'JPN', 'DEU', 'USA', 'FRA', 'IND', 'BRA', 'GBR']),
    ].filter((c) => regions.includes(c))
    const columns = selected ? [selected] : metrics
    const cell = (c, m, y) => items.find((r) => r.region === c && r.year === y && r.metric === m)
    body = h`<div class="row">${select(
      'y',
      '比较年份',
      years.map((y) => [y, y + ' 年']),
      year,
      'filter',
    )}
   ${select(
     'region',
     '重点地区',
     regions.map((c) => [c, titleRegion(c)]),
     q.region || 'KOR',
     'filter',
   )}
   ${related('本节资料', selected ? { m: selected } : {})}</div>
   <p class="reading">${selected ? guides[t.id][t.metrics.indexOf(selected)] : '选择同一年份横向比较，点击任一数值查看地区、来源和年度记录。'}</p>
   ${
     selected &&
     chart(
       codes.slice(0, 3).map((c) => ({
         label: name(c),
         rows: items.filter((r) => r.region === c && r.metric === selected),
       })),
       { unit: metric(selected).unit, year, target: (r) => url('detail', { id: r.id, y: r.year }) },
     )
   }
   ${table(
     [
       '国家与地区',
       ...columns.map(
         (m) => h`${metric(m).label}<p class="muted">${shownUnit(metric(m).unit)}</p>`,
       ),
     ],
     codes.map((c) => [
       name(c),
       ...columns.map((m) => {
         const r = cell(c, m, year)
         return r ? doclink(r, value(r.value, metric(m).unit), { y: year }, 'number') : '—'
       }),
     ]),
     'numeric',
   )}
   <p class="hint">仅展示指标主来源。横线表示该年无观测记录。</p>
   <div class="row">${link('stats', '多指标比较', { mode: 'table', metric: columns.join(','), regions: codes.join(',') }, 'button')}
   ${link('map', '全球分布', { mode: 'stats', metric: columns[0], year }, 'button')}</div>`
  }
  return {
    title: t.name + ' · ' + chapters[n],
    body: h`${head}<div class="with-side reading-view ${q.focus ? 'reading-focus' : ''}"><aside class="stack tight">
 <h3>章节目录</h3>${chapters.map((title, i) => chapterLink(i, String(i + 1).padStart(2, '0') + '　' + title, i === n ? 'active' : 'side-link'))}
 </aside><article class="stack"><div class="row between"><small>第 ${n + 1} / ${chapters.length} 章</small>${link('topic', q.focus ? '显示目录' : '专注阅读', { ...q, focus: q.focus ? null : 1 })}</div>
 <h2>${chapters[n]}</h2>${body}<hr><div class="row between">${n > 0 ? chapterLink(n - 1, '上一章') : '导读'}${n < chapters.length - 1 ? chapterLink(n + 1, '下一章　' + chapters[n + 1]) : related('进入专题资料集')}</div></article></div>`,
  }
}

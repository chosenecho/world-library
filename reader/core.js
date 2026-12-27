import {
  h,
  $,
  $$,
  link,
  btn,
  icon,
  label,
  badge,
  topicArt,
  fmt,
  store,
  toast,
  actions,
  ctx,
  params,
  get,
  go,
  refresh,
  changes,
  forms,
  dialog,
  select,
  empty,
} from '/web/ui.js'
import { name, metric, meta } from '/web/data.js'

// A running pre-atlas server can still provide the release and items saved
// on its browser origin. Only load the atlas when its resources exist.
export const supportsAtlas = () => !meta.release || Object.hasOwn(meta, 'mapUnits')
export const alternateMap = () =>
  location.port === '8770' ? 'http://127.0.0.1:8771/?view=map' : null

export const groups = [
  ['books', '文献与档案'],
  ['stats', '统计数据'],
  ['geo', '地图与空间'],
  ['objects', '对象资料'],
  ['events', '事件与关系'],
  ['media', '多媒体'],
]
export const fields = {
  within: '检索范围',
  q: '关键词',
  group: '资料门类',
  kind: '资料类型',
  region: '国家与地区',
  topic: '主题',
  source: '来源',
  language: '语言',
  status: '可用状态',
  from: '起年',
  to: '止年',
  box: '地图选区',
  metrics: '指标',
  title: '题名',
  exclude: '排除',
  located: '空间位置',
  regions: '地区集合',
  ids: '指定资料',
}
export const filters = (q) =>
  Object.fromEntries(
    Object.entries(q).filter(
      ([k, v]) =>
        v != null &&
        v !== '' &&
        [...Object.keys(fields), 'date', 'match', 'page', 'sort'].includes(k),
    ),
  )
export const result = (q = {}) => get('search', filters(q))
export const titleRegion = (code) =>
  name(code) + (name(code) && name(code) !== code ? ' · ' + code : '')
export const years = (d) =>
  d.year == null
    ? '年代未详'
    : d.last && d.year !== d.last
      ? d.year + '—' + d.last + ' 年'
      : d.year + ' 年'
export const sourceName = (s) => (s === 'WDI' ? '世界银行 · WDI' : s)
export const doclink = (d, text, q = {}, cls = '') =>
  link('detail', text ?? d.title, { id: d.id, ...q }, cls)
export function shown(k, v) {
  if (k === 'within') return { body: '正文和表格', text: '校正正文', table: '提取表格' }[v] || v
  if (k === 'region') return titleRegion(v)
  if (k === 'group')
    return (
      groups.find((g) => g[0] === v)?.[1] || { countries: '国家与地区', live: '本地发布' }[v] || v
    )
  if (k === 'metrics')
    return String(v)
      .split(',')
      .map((m) => metric(m).label)
      .join('、')
  if (k === 'ids') return '已选范围'
  if (k === 'source') return sourceName(v)
  if (k === 'located') return '有坐标'
  return v
}
export function facet(k, list, current = '', title = fields[k], change = 'filter') {
  const values = [...(list || [])]
  if (current && !values.some(([v]) => v == current)) values.unshift([current, null])
  return select(
    k,
    title,
    [
      ['', '全部' + title],
      ...values.map(([v, n]) => [v, shown(k, v) + (n == null ? '' : ' · ' + fmt(n))]),
    ],
    current,
    change,
  )
}
export function searchForm(q = {}, large = false) {
  return h`<div class="lookup ${large ? 'hero-lookup' : 'head-lookup'}"><form id="filters" class="searchbar ${large ? 'hero-search' : ''}" data-form="search" role="search">
    ${icon('search')}<input type="search" aria-label="全库检索" name="q" placeholder="${large ? '搜索资料、国家、地点或统计指标' : '搜索馆藏'}" value="${q.q}" maxlength="500" role="combobox" aria-expanded="false" aria-controls="matches" aria-autocomplete="list" autocomplete="off">
    <button class="primary" aria-label="搜索">${large ? '搜索' : icon('arrow')}</button></form>
    <div class="matches" id="matches" hidden role="listbox" aria-label="检索建议"></div></div>`
}
export function tabs(view, list, active, key = 'mode', q = {}, cls = 'tabs') {
  return h`<nav class="${cls}">${list.map(([id, text, i]) => link(view, label(i, text), { ...q, [key]: id, page: null }, active === id ? 'active' : ''))}</nav>`
}
export const sectionTitle = (title, tail = '') =>
  h`<div class="row section-title"><h2>${title}</h2><span></span>${tail}</div>`
const explore = [
  ['catalog', '分类目录', 'grid'],
  ['stats', '统计数据', 'chart'],
  ['books', '文献与档案', 'book'],
  ['entities', '对象与关系', 'map'],
  ['time', '年代目录', 'time'],
  ['sources', '来源与数据集', 'database'],
]
export function header(view) {
  const inside = explore.some(([id]) => id === view)
  return h`<header class="reader-head no-print"><div class="row">
  ${link('home', h`<img src="/web/brand.svg" alt="" width="38" height="38"><strong>世界资料库</strong>`, {}, 'brand')}
  <nav class="primary-nav" aria-label="主导航">
   <details class="explore ${inside ? 'current' : ''}"><summary>探索${icon('down')}</summary>
   <div class="explore-box">${explore.map(([id, t, i]) => link(id, label(i, t), {}, view === id ? 'current' : ''))}
   ${link('search', label('list', '全部馆藏'))}${link('advanced', label('filter', '高级检索'))}</div></details>
   ${!supportsAtlas() && alternateMap() ? h`<a href="${alternateMap()}" rel="noreferrer">地图</a>` : link('map', '地图', {}, view === 'map' ? 'active' : '')}
   ${link('topic', '专题', {}, view === 'topic' ? 'active' : '')}
  </nav>
  ${!['home', 'map'].includes(view) && searchForm(view === 'search' ? ctx.q : {})}
  <div class="my-links">
  ${link('saved', h`已选<span class="pick-count">${picked().length}</span>`, {}, 'picked' + (picked().length ? '' : ' none'))}
  ${link('mine', label('folder', '我的资料'), {}, 'my-folder' + (['mine', 'saved'].includes(view) ? ' active' : ''))}</div>
  </div></header>`
}
export const footer = () =>
  h`<footer class="row between no-print"><span>世界资料库　/　本地只读馆藏</span><div class="row">${link('help', '使用帮助')}${link('help', '问题反馈', { mode: 'feedback' })}</div></footer>`
actions.quick = () => {
  const input = $('#filters input') || $('#place-search')
  input?.focus()
  input?.select()
}
forms.search = (values) =>
  go('search', {
    ...(ctx.view === 'search' && !$('dialog[open]') ? { ...ctx.q, page: null } : {}),
    ...values,
  })
changes.filter = (v, el) => go(ctx.view, { ...ctx.q, [el.name]: v, page: null }, false, true)
export const pref = (k, value) => store('reader:' + k, value)
export const picked = () => pref('picked') || []
export const folders = () => pref('folders') || []
export function remember(k, item, equal = (x, y) => x === y) {
  const a = pref(k) || []
  pref(k, [item, ...a.filter((x) => !equal(x, item))].slice(0, 200))
}
export function pick(id, short = false) {
  const yes = picked().includes(id)
  return h`<button type="button" class="pick ${short ? 'small plain' : 'primary'}" data-action="pick" data-value="${id}" data-short="${short ? '1' : ''}" aria-pressed="${String(yes)}">${label(yes ? 'check' : 'plus', yes ? '已加入' : '加入已选')}</button>`
}
export function changePicked(ids, add = true) {
  const all = add ? [...new Set([...picked(), ...ids])] : picked().filter((i) => !ids.includes(i))
  pref('picked', all)
  $('.picked')?.classList.toggle('none', !all.length)
  $$('.pick-count').forEach((x) => (x.textContent = all.length))
  $$('button.pick').forEach(
    (el) => (el.outerHTML = String(pick(el.dataset.value, !!el.dataset.short))),
  )
}
actions.pick = (id) => {
  const yes = picked().includes(id)
  changePicked([id], !yes)
  if (ctx.view === 'saved' || ctx.view === 'mine') refresh()
  toast(yes ? '已从已选资料移除' : '已加入已选资料')
}
actions.saveQuery = (raw) => {
  const q = { ...(raw ? JSON.parse(raw) : filters(ctx.q)), layout: ctx.q.layout, page: null }
  remember('queries', { q, when: Date.now() }, (a, b) => params(a.q) === params(b.q))
  toast('已保存到我的资料库')
}
export function art(d) {
  return topicArt(
    d.id.startsWith('series:')
      ? 1
      : d.id.startsWith('country:')
        ? 2
        : d.kind === '对象'
          ? 3
          : d.kind.includes('关联')
            ? 4
            : d.kind.includes('遥感')
              ? 5
              : 0,
    'kind',
  )
}
export function citation(d, locator = '') {
  return [
    d.source,
    d.title,
    years(d),
    '版本 ' + (d.release || d.version),
    locator || d.locator,
    d.id,
    d.url,
  ]
    .filter(Boolean)
    .join('．')
}
actions.cite = async (id) => {
  const { doc } = await get('detail', { id })
  dialog(
    '引用与定位',
    h`<div class="stack"><p>${citation(doc)}</p>${btn('copy', label('copy', '复制引用'), citation(doc), 'primary')}<p class="hint">使用范围　${doc.terms}</p></div>`,
  )
}
export function channel() {
  const { mode, layout, id, chapter, source } = ctx.q
  if (ctx.view === 'search') return { layout }
  return { mode, layout, id: ctx.view === 'sources' ? id || source : id, chapter }
}
export const noData = () =>
  empty(
    '没有符合条件的资料',
    '可放宽地区、年代或来源限制。',
    link(ctx.view, '清除筛选', channel(), 'button'),
  )
export function itemInfo(d) {
  return h`<div class="row muted">${badge(d.kind)}<span>${name(d.region)}</span><span>${years(d)}</span><span>${sourceName(d.source)}</span>${badge(d.status, d.status === '仅有目录' ? 'warn' : '')}</div>`
}

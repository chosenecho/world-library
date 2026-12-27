// Markup from catalogue fields and form values is always escaped at interpolation.
class Markup {
  constructor(value) {
    this.value = value
  }
  toString() {
    return this.value
  }
}
const chars = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export function escape(value) {
  if (value == null || value === false) return ''
  if (value instanceof Markup) return value.value
  if (Array.isArray(value)) return value.map(escape).join('')
  return String(value).replace(/[&<>"']/g, (c) => chars[c])
}
export function h(strings, ...parts) {
  return new Markup(strings.reduce((out, s, i) => out + s + escape(parts[i]), ''))
}
export const $ = (q, root = document) => root.querySelector(q)
export const $$ = (q, root = document) => Array.from(root.querySelectorAll(q))
export const set = (element, markup) => {
  ;(typeof element === 'string' ? $(element) : element).innerHTML = escape(markup)
}
export const fmt = (n, digits) =>
  n == null || n === '' || !Number.isFinite(+n)
    ? '—'
    : (+n).toLocaleString('zh-CN', {
        minimumFractionDigits: digits ?? 0,
        maximumFractionDigits: digits ?? 2,
      })
export const date = (sec) => (sec ? new Date(sec * 1000).toLocaleString('sv-SE').slice(0, 16) : '—')
export function bytes(n) {
  return n == null
    ? '—'
    : n < 1024
      ? n + ' B'
      : n < 1024 ** 2
        ? fmt(n / 1024, 1) + ' KiB'
        : fmt(n / 1024 ** 2, 2) + ' MiB'
}
export function highlight(text, words) {
  let terms = (words || '').trim().split(/\s+/).filter(Boolean)
  if (!terms.length) return text
  let re = new RegExp(
    '(' + terms.map((w) => w.replace(/[.*+?^$${}()|[\]\\]/g, '\\$&')).join('|') + ')',
    'ig',
  )
  return String(text || '')
    .split(re)
    .map((s, i) => (i % 2 ? h`<mark>${s}</mark>` : s))
}
const icons = {
  search: 'M17 17l5 5M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  right: 'M9 5l7 7-7 7',
  left: 'M15 5l-7 7 7 7',
  arrow: 'M4 12h16M14 6l6 6-6 6',
  down: 'M5 9l7 7 7-7',
  book: 'M2 4q6-2 10 2 4-4 10-2v15q-6-2-10 2-4-4-10-2zM12 6v15',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c6 6 6 14 0 20-6-6-6-14 0-20',
  list: 'M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1',
  table: 'M3 4h18v16H3zM3 9h18M3 14h18M10 9v11',
  check: 'M3 12l6 6L21 5',
  plus: 'M5 12h14M12 5v14',
  close: 'M5 5l14 14M5 19 19 5',
  download: 'M12 2v14M6 10l6 6 6-6M3 15v6h18v-6',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  menu: 'M3 5h18M3 12h18M3 19h18',
  filter: 'M3 6h8m4 0h6M3 12h3m4 0h11M3 18h10m4 0h4M11 4h4v4h-4zM6 10h4v4H6zM13 16h4v4h-4z',
  map: 'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17M15 5v17',
  edit: 'M13 5H4v16h16V11M9 15l1-4L19 2l3 3-9 9z',
  database: 'M3 6c0-5 18-5 18 0S3 11 3 6v12c0 5 18 5 18 0V6M3 12c0 5 18 5 18 0',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  time: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 3',
  chart: 'M3 3v18h18M6 15l5-6 4 3 6-8',
  bell: 'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0',
  shield: 'M12 2l9 4v6q0 6-9 10-9-4-9-10V6zM8 12l3 3 5-6',
  send: 'M2 9l20-7-7 20-4-9zM11 13 22 2',
  copy: 'M3 3h13v4M3 3v13h4M8 8h13v13H8z',
  settings: 'M12 2l9 5v10l-9 5-9-5V7zM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  pane: 'M2 4h20v16H2zM9 4v16',
  external: 'M14 3h7v7M21 3 10 14M10 5H4v15h15v-6',
  refresh: 'M20 8a9 9 0 1 0 .5 7M20 3v6h-6',
  folder: 'M2 5h8l2 3h10v12H2z',
}
export const icon = (k) =>
  k && icons[k]
    ? h`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[k]}"/></svg>`
    : ''
export const label = (k, text) => h`${icon(k)}${text}`
export function ext(url, text = '原始链接') {
  return /^https?:\/\//i.test(url || '')
    ? h`<a href="${url}" target="_blank" rel="noreferrer">${text} ${icon('external')}</a>`
    : ''
}

export const params = (obj) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(obj || {}))
    if (v != null && v !== '' && v !== false) p.set(k, Array.isArray(v) ? v.join(',') : v)
  return p.toString()
}
export const url = (view, q) => '/?' + params({ view, ...q })
export const link = (view, text, q = {}, cls = '') =>
  h`<a data-route href="${url(view, q)}" class="${cls}">${text}</a>`
export const btn = (action, text, value = '', cls = '', title = '') =>
  h`<button type="button" class="${cls}" data-action="${action}" data-value="${value}" ${title ? h`aria-label="${title}" title="${title}"` : ''}>${text}</button>`
export const badge = (text, cls = '') => h`<span class="badge ${cls}">${text}</span>`
export const empty = (title, text = '', actions = '') =>
  h`<div class="empty">${icon('book')}<strong>${title}</strong><p>${text}</p><div class="row center">${actions}</div></div>`
export const opts = (list, current) =>
  list.map((x) => {
    const [k, v] = Array.isArray(x) ? x : [x, x]
    return h`<option value="${k}" ${(Array.isArray(current) ? current.map(String).includes(String(k)) : String(k) === String(current ?? '')) ? 'selected' : ''}>${v}</option>`
  })
export const select = (name, title, list, current = '', change = '') =>
  h`<select name="${name}" aria-label="${title}" title="${title}" data-change="${change}">${opts(list, current)}</select>`
export const field = (name, title, value = '', placeholder = '', required = false, type = 'text') =>
  h`<label>${title}<input name="${name}" type="${type}" placeholder="${placeholder}" value="${value}" ${required ? 'required' : ''}></label>`
export const area = (name, title, value = '', rows = 3, hint = '', required = false) =>
  h`<label>${title}<textarea name="${name}" rows="${rows}" placeholder="${hint}" ${required ? 'required' : ''}>${value}</textarea></label>`
export const tick = (name, title, checked = false, value = '1') =>
  h`<label class="tick"><input type="checkbox" name="${name}" value="${value}" ${checked ? 'checked' : ''}>${title}</label>`
export const kv = (rows) =>
  h`<dl>${rows.filter((a) => a && a[1] != null && a[1] !== '').map(([k, v]) => h`<dt>${k}</dt><dd>${v}</dd>`)}</dl>`
export const table = (heads, rows, cls = '', id = '') =>
  h`<div class="scroll"><table id="${id}" class="${cls}"><thead><tr>${heads.map((v) => h`<th scope="col">${v}</th>`)}</tr></thead><tbody>${rows.map((row) => h`<tr>${row.map((v) => h`<td>${v ?? '—'}</td>`)}</tr>`)}</tbody></table></div>`
export function saveFile(name, body, type = 'application/json') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(body instanceof Blob ? body : new Blob([body], { type }))
  a.download = name.replace(/[\\/:*?"<>|]/g, '-')
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export function csv(name, rows) {
  const quote = (v) => {
    let s = String(v ?? '')
    if (
      typeof v === 'string' &&
      /^\s*[=+@\-\t\r]/.test(s) &&
      !/^[-+]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(s)
    )
      s = "'" + s
    return '"' + s.replaceAll('"', '""') + '"'
  }
  saveFile(
    name + '.csv',
    '\uFEFF' + rows.map((row) => row.map(quote).join(',')).join('\r\n'),
    'text/csv;charset=utf-8',
  )
}
let token = ''
export function authorize(value) {
  token = value
}
export async function request(path, init = {}) {
  const response = await fetch(path, {
    ...init,
    headers: { ...(token ? { 'X-Token': token } : {}), ...init.headers },
  })
  if (!response.ok) {
    const msg = await response.json().catch(() => null)
    throw new Error(
      typeof msg === 'string'
        ? msg
        : response.status === 400
          ? '资料或授权已变化，请重新查询。'
          : '暂时无法读取，请检查本地服务。',
    )
  }
  return response
}
// A slower catalogue lookup must never repopulate a route that has been left.
// Only cancel reads. A submitted write is allowed to finish on the server.
let reads = new AbortController()
export const get = async (path, q = {}) =>
  (await request('/' + path + (params(q) ? '?' + params(q) : ''), { signal: reads.signal })).json()
export const post = async (path, obj) =>
  (
    await request('/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(obj),
    })
  ).json()
let timer
export function toast(message, bad = false) {
  clearTimeout(timer)
  const box = $('#toast')
  if (!box) return
  box.textContent = message
  box.className = bad ? 'error' : ''
  box.hidden = false
  const node = $('dialog[open]') || document.body
  node.append(box)
  timer = setTimeout(() => (box.hidden = true), bad ? 6200 : 3000)
}
export function hide() {
  const modal = $('#modal')
  if (!modal) return
  if (modal.contains($('#toast'))) document.body.append($('#toast'))
  modal.close()
  modal.replaceChildren()
}
export function dialog(title, body, cls = '') {
  hide()
  const modal = $('#modal')
  modal.className = cls
  set(
    modal,
    h`<header class="row"><h2 id="dialogTitle">${title}</h2>${btn('close', icon('close'), '', 'plain push', '关闭')}</header><div class="modal-body">${body}</div>`,
  )
  modal.showModal()
}
export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    toast('已复制到剪贴板')
  } catch {
    dialog('复制内容', area('copy', '选择下方文字复制', text, 6))
    $('#modal textarea').select()
  }
}
export const formValues = (form) => Object.fromEntries(new FormData(form))
export const actions = {
  close: hide,
  copy,
  back: () => (history.state?.wl ? history.back() : go('home')),
  refresh: () => refresh(),
}
export const forms = {}
export const changes = {}
export const inputs = {}
export const ctx = { view: 'home', q: {} }
let render,
  serial = 0
export const replace = (q = {}, keep = true) => go(ctx.view, { ...ctx.q, ...q }, true, keep)
export function go(view, q = {}, same = false, keep = false) {
  if (!same) history.replaceState({ ...history.state, scroll: scrollY }, '')
  history[same ? 'replaceState' : 'pushState'](
    { wl: same ? !!history.state?.wl : true },
    '',
    url(view, q),
  )
  return refresh(keep)
}
export async function refresh(keep = true, position = null) {
  const seq = ++serial
  reads.abort()
  reads = new AbortController()
  // Let an editor preserve its unsubmitted fields before replacing the route.
  if (ctx.beforeLeave) {
    const save = ctx.beforeLeave
    ctx.beforeLeave = null
    save()
  }
  hide()
  const { view = 'home', ...q } = Object.fromEntries(new URLSearchParams(location.search))
  Object.assign(ctx, { view, q })
  const y = position ?? (keep ? scrollY : 0)
  const root = $('#root')
  root.setAttribute('aria-busy', 'true')
  let loading = setTimeout(() => {
    if (seq === serial) document.body.classList.add('loading')
  }, 220)
  try {
    const { body, title, mount } = await render(view, q)
    if (seq !== serial) return
    document.title = title + ' · 世界资料库'
    set(root, body)
    $$('nav a.active,nav a.current,a.module.active', root).forEach((el) =>
      el.setAttribute('aria-current', 'page'),
    )
    if (mount) await mount()
    if (seq === serial) scrollTo(0, y)
  } catch (e) {
    if (seq !== serial || e.name === 'AbortError') return
    set(
      root,
      empty('暂时无法显示这一页', e.message, [
        btn('refresh', '重新读取', '', 'primary'),
        link('home', '返回首页'),
      ]),
    )
    if (!(e instanceof Error) || e.name !== 'Error') console.error(e)
  } finally {
    clearTimeout(loading)
    if (seq === serial) {
      root.removeAttribute('aria-busy')
      document.body.classList.remove('loading')
    }
  }
}

export async function run(fn, element) {
  if (element?.dataset.busy) return
  if (element) element.dataset.busy = '1'
  try {
    return await fn()
  } catch (e) {
    if (e.name === 'AbortError') return
    toast(e.message || '操作失败', true)
    if (e.name !== 'Error') console.error(e)
  } finally {
    if (element) delete element.dataset.busy
  }
}
export function start(fn) {
  render = fn
  history.scrollRestoration = 'manual'
  window.addEventListener('pagehide', () => reads.abort())
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) refresh()
  })
  window.addEventListener('popstate', () => refresh(false, history.state?.scroll ?? 0))
  $('#modal').addEventListener('cancel', (e) => {
    e.preventDefault()
    hide()
  })
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action],a[data-route]')
    if (!el || e.defaultPrevented) return
    if (el.matches('a')) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return
      e.preventDefault()
      const { view, ...q } = Object.fromEntries(new URL(el.href).searchParams)
      return go(view || 'home', q)
    }
    e.preventDefault()
    const fn = actions[el.dataset.action]
    if (fn) run(() => fn(el.dataset.value, el, e), el)
  })
  document.addEventListener('submit', (e) => {
    if (!e.target.matches('[data-form]')) return
    e.preventDefault()
    let form = e.target
    const handler = forms[form.dataset.form]
    if (handler) run(() => handler(formValues(form), form, e.submitter), form)
  })
  for (const [name, map] of [
    ['change', changes],
    ['input', inputs],
  ]) {
    document.addEventListener(name, (e) => {
      const el = e.target
      const fn = map[el.dataset[name]]
      if (fn) run(() => fn(el.value, el, e))
    })
  }
  return refresh(false)
}
export const split = (v) =>
  String(v || '')
    .split(',')
    .filter(Boolean)
export const shorten = (s, n = 48) => (String(s || '').length > n ? String(s).slice(0, n) + '…' : s)
export function pager(count, size, page = 0, key = 'page') {
  const max = Math.ceil(count / size)
  if (max < 2) return ''
  const item = (p, label, cls) =>
    link(ctx.view, label, { ...ctx.q, [key]: p }, 'button ' + (cls || ''))
  page = +page || 0
  const pages = Array.from(
    new Set(
      [0, page - 2, page - 1, page, page + 1, page + 2, max - 1].filter((n) => n >= 0 && n < max),
    ),
  )
  return h`<nav class="pager row center">${page > 0 && item(page - 1, '上一页')}${pages.map((n, i) => [i && pages[i - 1] < n - 1 ? '…' : '', item(n, n + 1, n === page ? 'primary' : 'plain')])}${page < max - 1 && item(page + 1, '下一页')}</nav>`
}
export const topicArt = (i, kind = 'theme') =>
  h`<span aria-hidden="true" class="tile-art ${kind} art-${i}"></span>`
export function store(key, value) {
  try {
    if (value === undefined) return JSON.parse(localStorage.getItem('wl:' + key) || 'null')
    localStorage.setItem('wl:' + key, JSON.stringify(value))
  } catch {
    toast('浏览器没有可用的本地存储。', true)
    return null
  }
}

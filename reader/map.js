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
  inputs,
  forms,
  fmt,
  ctx,
  get,
  request,
  params,
  url,
  run,
  shorten,
} from '/web/ui.js'
import { meta, name } from '/web/data.js'
import { filters, result, facet, pick, doclink } from './core.js'
import { rows, resultTools, interval, chips } from './browse.js'
import { attachLookup, findRegions } from './lookup.js'
import { parseView, serialize, wrap, clamp } from './projection.js'
import { loadAtlas, loadDetails, retainTerrain, releaseTerrain } from './atlas.js'
import { camera } from './camera.js'
import { distribution } from './map-statistics.js'
export { mini } from './atlas.js'

let active
const tool = (action, image, title, value = '') =>
  btn(action, image ? icon(image) : '−', value, 'plain', title)
const controls = () => h`<section class="map-stage" aria-label="交互式地图">
  <canvas id="map" tabindex="0" aria-label="世界地图，可拖动或使用方向键平移，加减号缩放，Home 查看全球，回车选择中心地点"></canvas>
  <canvas id="ink" aria-hidden="true"></canvas>
  <div class="map-bar">
    <div class="lookup">
      <form class="place-form" data-form="mapSearch" role="search">
       ${icon('search')}<input id="place-search" aria-label="搜索国家、地区或地点" placeholder="搜索国家、地区或地点" type="search" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="places" aria-autocomplete="list" name="q" maxlength="160">
       <button class="plain" aria-label="查找地点">${icon('arrow')}</button>
      </form>
      <div class="matches" id="places" role="listbox" aria-label="地点建议" hidden></div>
    </div>
    ${btn('atlasPanel', label('layers', '图层'), 'layers', 'layer-open')}
  </div>
  <aside class="map-info" aria-label="地图资料" hidden></aside>
  <div class="map-tools">${tool('atlasZoom', 'plus', '放大', '1')}${tool('atlasZoom', '', '缩小', '-1')}${tool('atlasReset', 'globe', '查看全球')}</div>
  <div id="map-tip" role="status" hidden></div>
  <div id="box-mode" hidden>拖动框选地图范围 ${btn('atlasBox', '取消', 'off', 'small plain')}</div>
  <div id="timeline" hidden></div>
  <div class="map-caption" id="legend"><span id="scale"></span><span id="map-tip-help">拖动平移 · 滚轮缩放</span></div>
  <div class="map-credit">${btn('atlasPanel', 'Natural Earth · 地图说明', 'about', 'plain')}</div>
  <div id="layer-note" hidden></div>
</section><div id="atlas-results"></div>`
function coordinateForm(box) {
  const values = box?.split(',') || []
  return h`<details><summary>输入经纬度范围</summary>
  <form class="stack tight top" data-form="coordinates">
  <div class="two">${[
    ['west', '西侧经度', 180],
    ['south', '南侧纬度', 90],
    ['east', '东侧经度', 180],
    ['north', '北侧纬度', 90],
  ].map(
    ([k, t, limit], i) =>
      h`<label>${t}<input type="number" name="${k}" min="-${limit}" max="${limit}" step="any" value="${values[i]}" required></label>`,
  )}</div>
  <p class="hint">东经、北纬用正值。西边界大于东边界时自动跨日期变更线。</p>
  <button>按坐标框选</button></form></details>`
}
const degrees = (lon, lat) =>
  Math.abs(lat).toFixed(3) +
  '° ' +
  (lat < 0 ? 'S' : 'N') +
  '　' +
  Math.abs(lon).toFixed(3) +
  '° ' +
  (lon < 0 ? 'W' : 'E')
function parseBox(input) {
  if (!input) return
  const b = input.split(',').map(Number)
  if (
    b.length !== 4 ||
    !b.every(Number.isFinite) ||
    Math.max(Math.abs(b[0]), Math.abs(b[2])) > 180 ||
    b[1] < -90 ||
    b[3] > 90 ||
    b[1] > b[3]
  )
    throw Error('请检查地图选区坐标。')
  return b
}
function matchesCity(city, key, exact = false) {
  return [city[2], ...(city[5] || [])].some((name) =>
    exact ? name.toLowerCase() === key : name.toLowerCase().includes(key),
  )
}
function locateResults(data, key, items = []) {
  const codes = key
    ? findRegions(key).slice(0, 3)
    : ['KOR', 'JPN', 'DEU'].filter((c) => data.regions.has(c))
  const query = key.toLowerCase()
  const cities =
    key && data.cities ? data.cities.filter((c) => matchesCity(c, query)).slice(0, 3) : []
  const records = items.filter((r) => r.lon != null).slice(0, 4)
  const recordName = (r) =>
    records.some((other) => other !== r && other.title === r.title)
      ? h`<span>${shorten(r.title, 28)} <span class="muted">${degrees(r.lon, r.lat)}</span></span>`
      : shorten(r.title, 36)
  return h`<small>${key ? '匹配地点' : '从这里开始'}</small>
   ${codes.map((c) => btn('atlasRegion', label('globe', name(c)), c, 'plain'))}
   ${cities.map(([lon, lat, title]) => btn('atlasPoint', label('map', title), JSON.stringify({ lon, lat, title }), 'plain'))}
   ${records.map((r) => btn('atlasPoint', label('bookmark', recordName(r)), JSON.stringify(r), 'plain'))}
   ${key && btn('atlasFind', label('search', '在空间记录中查找“' + shorten(key, 18) + '”'), key, 'plain')}`
}
function exactRegion(q) {
  return findRegions(q).find((k) =>
    [k, name(k), ...(meta.regionNames?.[k] || [])].some((s) => s.toLowerCase() === q.toLowerCase()),
  )
}
function layers(cfg) {
  const mode = ctx.q.mode
  const row = (id, i, title, desc, chosen) =>
    btn(
      'atlasLayer',
      h`${icon(i)}<span><b>${title}</b><small>${desc}</small></span>${chosen ? icon('check') : icon('right')}`,
      id,
      'plain',
    )
  return h`<div class="layer-options">
    ${row('world', 'globe', '地理底图', '国家、城市与河流', !mode || mode === 'world')}
    ${row('stats', 'chart', '统计着色', '按指标和年份查看分布', mode === 'stats')}
    ${row('objects', 'map', '空间记录', '查看馆藏在地图上的位置', mode === 'objects' && !ctx.q.kind)}
    ${row('imagery', 'layers', '遥感目录', '定位影像场景与采集范围', ctx.q.kind === '遥感目录')}
    <hr><label class="tick"><input type="checkbox" data-change="atlasNames" ${cfg.labels ? 'checked' : ''}>显示地名</label>
    ${btn('atlasBox', label('grid', '框选资料'), 'on')}
    ${coordinateForm(ctx.q.box)}
  </div>`
}
function createMap(data, q) {
  retainTerrain()
  const stage = $('.map-stage'),
    info = $('.map-info'),
    tip = $('#map-tip'),
    input = $('#place-search')
  const saved = parseView(q.cam)
  const cfg = {
    view: saved,
    labels: q.labels !== '0',
    region: q.place || q.region,
    tool: q.tool || 'pan',
    wrap: q.wrap === '1',
    box: parseBox(q.box),
    focus:
      q.lon != null && q.lat != null && Number.isFinite(+q.lon) && Number.isFinite(+q.lat)
        ? { lon: +q.lon, lat: +q.lat, id: q.id, title: q.placeName }
        : null,
  }
  let viewport,
    stats,
    panel,
    serial = 0,
    closed = false,
    responses = 0,
    contents,
    points,
    cancelLookup
  const controller = new AbortController()
  const sync = (patch, reset = false) => {
    if (closed || ctx.view !== 'map') return
    const next = reset ? { cam: ctx.q.cam, labels: ctx.q.labels, ...patch } : { ...ctx.q, ...patch }
    const search = new URLSearchParams(params(next))
    ctx.q = Object.fromEntries(search)
    history.replaceState({ ...history.state }, '', url('map', ctx.q))
  }
  function closePanel(clear = false) {
    responses++
    panel = null
    info.hidden = true
    stage.classList.remove('panel-open')
    if (clear) {
      cfg.focus = null
      input.value = ctx.q.q || ''
      cfg.region = ctx.q.mode === 'objects' ? ctx.q.region : null
      sync({ place: null, placeName: null, lon: null, lat: null, id: null, region: cfg.region })
      viewport.redraw()
    }
    if (contents && ctx.q.mode === 'objects') showBadge()
  }
  function show(title, body, type) {
    const same = panel === type
    panel = type
    info.hidden = false
    stage.classList.add('panel-open')
    $('#layer-note').hidden = true
    const pos = same ? $('.panel-body', info)?.scrollTop || 0 : 0
    set(
      info,
      h`<div class="map-panel-head"><h2>${title}</h2>${tool('foldMap', 'close', '关闭资料面板')}</div><div class="panel-body">${body}</div>`,
    )
    $('.panel-body', info).scrollTop = pos
  }
  function openPanel(type) {
    if (panel === type && type === 'layers') {
      closePanel()
      return
    }
    if (type === 'layers') show('图层与工具', layers(cfg), 'layers')
    if (type === 'about')
      show(
        '地图说明',
        h`<div class="stack"><p>地形与地名底图取自 Natural Earth 1∶1000 万数据。分区轮廓和可查记录来自当前馆藏，未收录的地区仅显示底图。</p>
       <p>全球视图采用 Natural Earth I 投影。放大后过渡到局部墨卡托视图。比例尺以视图中心附近的东西距离估算。</p>
       <p>拖动平移，双击、滚轮或双指缩放。键盘支持方向键、加减号、Home 复位和回车选择中心地点。</p>
       <small>用于资料定位，不能用于导航或界线认定。遥感目录显示的是场景记录。</small></div>`,
        'about',
      )
    if (type === 'metric' && stats) show('统计着色', stats.choices(), 'metric')
    if (type === 'objects' && contents) spatialPanel()
  }
  function showBadge() {
    const note = $('#layer-note')
    note.hidden = false
    set(
      note,
      btn(
        'atlasPanel',
        label('layers', (ctx.q.kind || '空间记录') + ' · ' + fmt(contents.count)),
        'objects',
      ),
    )
  }
  function spatialPanel() {
    const q = ctx.q
    const status = points ? fmt(points.visible) + ' 个位置在当前视野内' : '按视野显示记录'
    show(
      q.kind === '遥感目录' ? '遥感目录' : q.region ? name(q.region) : '空间记录',
      h`<div class="stack tight">
      <strong>${fmt(contents.count)} 条资料</strong>
      <span id="visible-count" class="hint">${status}</span>
      ${q.q && h`<span>搜索　${q.q}</span>`}
      ${btn('gotoMapList', label('list', '查看联动列表'), '', 'primary')}
      ${q.box && btn('atlasClearBox', '清除选区')}
      ${btn('atlasBox', label('grid', '框选资料'), 'on')}
      <label class="tick"><input type="checkbox" id="wrap" data-change="wrap" ${cfg.wrap ? 'checked' : ''}>跨日期变更线</label>
      ${coordinateForm(q.box)}
      <details><summary>筛选资料</summary>
      <div class="stack tight top">${['kind', 'topic', 'source'].map((k) => facet(k, contents.facets[k], q[k]))}${interval(q)}</div>
      </details>
      ${btn('atlasLayer', '重置地图条件', 'objects', 'plain small')}
    </div>`,
      'objects',
    )
  }
  function objectsList() {
    if (!contents) return
    const q = ctx.q
    set(
      '#atlas-results',
      h`<section id="map-list">
      <div class="row">${btn('atlasTop', label('map', '返回地图'), '', 'plain')}${link('search', '在检索页打开', { ...filters(q), located: 1 }, 'push')}</div>
      ${chips(q)}${resultTools(contents, { ...q, located: 1 })}${rows(contents, q)}
    </section>`,
    )
  }
  function countryCard(code, focus = true) {
    if (!code || closed) return
    stats?.stop()
    cfg.region = code
    cfg.focus = null
    sync({
      place: code,
      region: ctx.q.mode === 'objects' ? ctx.q.region : null,
      lon: null,
      lat: null,
      id: null,
      placeName: null,
    })
    input.value = name(code)
    input.blur()
    const base = { region: code }
    const related = h`<div class="stack tight">
      ${stats && stats.card(code)}
      <div id="country-summary" class="country-summary">正在读取馆藏…</div>
      <div class="stack tight">
      ${link('detail', label('book', '查看地区档案'), { id: 'country:' + code }, stats ? 'button' : 'button primary')}
      ${link('search', '全部相关资料', base, 'button')}
      ${btn('atlasSpatial', '在地图上查看当地资料', code, 'plain small')}</div></div>`
    show(name(code), related, 'region')
    const n = ++responses
    get('search', base)
      .then((d) => {
        if (closed || n !== responses || panel !== 'region' || cfg.region !== code) return
        const counts = new Map(d.facets.kind)
        set(
          '#country-summary',
          h`<div class="row between"><strong>${fmt(d.count)} 条资料</strong><span>${code}</span></div>
       ${['统计序列', '对象', '遥感目录'].filter((k) => counts.get(k)).map((k) => link('search', h`${k}<span>${fmt(counts.get(k))} ${icon('right')}</span>`, { region: code, kind: k }, 'country-stat'))}`,
        )
      })
      .catch(() => {
        if (n === responses && panel === 'region' && $('#country-summary'))
          set('#country-summary', '资料计数暂不可用')
      })
    if (focus) viewport.region(code)
    else viewport.redraw()
  }
  function pointCard(point, focus = true) {
    stats?.stop()
    const { lon, lat, title, id } = point
    cfg.focus = point
    cfg.region = null
    sync({
      lon,
      lat,
      region: ctx.q.mode === 'objects' ? ctx.q.region : null,
      place: null,
      placeName: title,
      id,
    })
    input.value = title || ''
    input.blur()
    const key = ++responses
    const nearby = [
      wrap(lon - 0.45),
      Math.max(-90, lat - 0.32),
      wrap(lon + 0.45),
      Math.min(90, lat + 0.32),
    ].map((n) => n.toFixed(5))
    show(
      title || '记录位置',
      h`<div class="stack">
      <p>${degrees(lon, lat)}</p>
      ${id && h`<div id="point-info"></div>${doclink(point, '查看资料详情', {}, 'button primary')}${pick(id)}`}
      ${link('search', '查看附近馆藏', { box: nearby, located: 1 }, 'button')}
      ${btn('atlasNearby', '在此处框选', nearby.join(','), 'plain')}
    </div>`,
      'point',
    )
    if (id)
      get('detail', { id })
        .then(({ doc }) => {
          if (key !== responses || closed || panel !== 'point') return
          $('.map-panel-head h2', info).textContent = doc.title
          set('#point-info', h`<div class="muted">${doc.kind}　·　${doc.source}</div>`)
        })
        .catch(() => {})
    if (focus) viewport.place(lon, lat, Math.max(5.3, viewport.view.z))
    else viewport.redraw()
  }
  function select(info, coords) {
    if (!coords) return closePanel(true)
    if (info.cell) {
      const [, , count, w, s, e, n] = info.cell
      if (count > 1 && (w !== e || s !== n) && viewport.view.z < 8.66) {
        closePanel()
        viewport.bounds([wrap(w), s, wrap(e), n])
        return
      }
      const pad = 0.0000005
      const box = [wrap(w - pad), Math.max(-90, s - pad), wrap(e + pad), Math.min(90, n + pad)]
      const scope = {
        ...filters(ctx.q),
        box: box.map((d) => d.toFixed(7)).join(','),
        located: 1,
        page: null,
      }
      const pass = ++responses
      run(async () => {
        const hits = await result(scope)
        if (pass !== responses || closed) return
        if (hits.rows.length === 1) pointCard(hits.rows[0])
        else
          show(
            '此处的资料',
            h`<div class="stack">${hits.rows.slice(0, 6).map((r) => doclink(r))}${link('search', '查看关联资料 · ' + fmt(hits.count), scope, 'button')}</div>`,
            'cell',
          )
      })
    } else if (info.city) pointCard(info.city)
    else if (info.code) countryCard(info.code)
    else closePanel(true)
  }
  function hover(info, pt, coords) {
    if (!info || !coords || cfg.tool === 'box') {
      tip.hidden = true
      return
    }
    let text
    if (info.cell) text = fmt(info.cell[2]) + ' 条资料' + (info.cell[2] > 1 ? ' · 点击展开' : '')
    else if (info.city) text = info.city.title
    else if (info.code) text = name(info.code) + (stats ? '　' + stats.values(info.code) : '')
    if (!text) {
      tip.hidden = true
      return
    }
    if (tip.textContent !== text) tip.textContent = text
    tip.hidden = false
    tip.style.left = clamp(pt[0] + 14, 5, canvas.clientWidth - tip.offsetWidth - 6) + 'px'
    tip.style.top = Math.max(4, pt[1] - tip.offsetHeight - 12) + 'px'
  }
  const canvas = $('#map')
  viewport = camera(canvas, $('#ink'), data, cfg, {
    settle: (view) => {
      sync({ cam: serialize(view) })
    },
    panelVisible: () => !info.hidden,
    scale: ([len, text]) => {
      const ruler = $('#scale')
      ruler.style.width = len + 'px'
      ruler.textContent = text
    },
    count: (d) => {
      points = d
      if (d) stage.dataset.total = d.total
      if ($('#visible-count'))
        $('#visible-count').textContent = d
          ? fmt(d.visible) + ' 条记录在当前视野内'
          : '暂时无法绘制点位，请查看联动列表'
    },
    select,
    hover,
    box: (b) => run(() => selectBox(b)),
  })
  function boxTool(on) {
    cfg.tool = on ? 'box' : 'pan'
    canvas.classList.toggle('selecting', on)
    $('#box-mode').hidden = !on
    if (on) closePanel()
    sync({ tool: on ? 'box' : null })
  }
  function selectBox(box, focus = false) {
    boxTool(false)
    cfg.box = box
    cfg.wrap = box[0] > box[2]
    const filtersForBox = ctx.q.mode === 'objects' ? filters(ctx.q) : {}
    if (focus) viewport.bounds(box)
    return layer('objects', {
      ...filtersForBox,
      box: box.join(','),
      wrap: cfg.wrap ? 1 : null,
      page: null,
    })
  }
  async function layer(mode, args = {}, initial = false) {
    const token = ++serial
    const aborted = () => closed || token !== serial
    stats?.stop()
    stats = null
    contents = null
    points = null
    stage.classList.toggle('thematic', mode === 'stats')
    stage.removeAttribute('data-total')
    closePanel()
    if (!initial) {
      boxTool(false)
      input.value = args.q || ''
    }
    $('#layer-note').hidden = true
    $('#timeline').hidden = true
    set('#atlas-results', '')
    viewport.clearPoints()
    if (mode === 'imagery') {
      mode = 'objects'
      args.kind = '遥感目录'
    }
    const scope = { ...args, mode: mode === 'world' ? null : mode }
    if (mode === 'stats' && scope.place == null && ctx.q.place) scope.place = ctx.q.place
    sync(scope, true)
    Object.assign(cfg, {
      fills: null,
      values: null,
      rows: null,
      box: parseBox(scope.box),
      region: scope.place || scope.region,
    })
    if (!initial) cfg.focus = null
    if (mode === 'stats') {
      try {
        const incoming = await distribution(cfg, {
          sync,
          hasArea: (code) => data.regions.has(code),
          updated(transition) {
            viewport.redraw(transition)
            if (panel === 'metric') openPanel('metric')
            if (panel === 'region' && cfg.region && $('.stat-detail', info)) {
              $('.stat-detail', info).outerHTML = String(stats.card(cfg.region))
            }
          },
        })
        if (aborted()) return
        stats = incoming
        stats.mount()
        if (!initial && cfg.region) countryCard(cfg.region, false)
      } catch (error) {
        if (!aborted() && error.name !== 'AbortError')
          show(
            '统计着色',
            h`<p>${error.message}</p>${btn('atlasLayer', '返回地理底图', 'world')}`,
            'empty',
          )
      }
    } else if (mode === 'objects') {
      show('空间记录', '正在读取当前范围的馆藏…', 'loading')
      const list = { ...filters(scope), located: 1 }
      const locationFilters = { ...list, page: null, sort: null }
      const dataRequest = result(list)
      const positions = request('/positions?' + params(locationFilters), {
        signal: controller.signal,
      }).then((r) => r.arrayBuffer())
      const [resultData, buffer] = await Promise.all([dataRequest, positions])
      if (aborted()) return
      contents = resultData
      cfg.rows = contents.rows
      viewport.points(buffer)
      if (panel === 'loading') spatialPanel()
      else if (!panel) showBadge()
      objectsList()
      if (!initial && scope.region && !scope.box) viewport.region(scope.region)
    }
    if (aborted()) return
    if (initial) {
      if (cfg.focus) {
        pointCard(cfg.focus, false)
        if (!saved) viewport.place(+cfg.focus.lon, +cfg.focus.lat, 5.5, false)
      } else if (cfg.region) {
        if (scope.place || mode !== 'objects') countryCard(cfg.region, false)
        if (!saved) viewport.region(cfg.region, false)
      } else if (cfg.box && !saved) viewport.bounds(cfg.box, false)
      if (scope.tool === 'box') boxTool(true)
    }
    viewport.redraw()
  }
  function find(text) {
    const key = text.trim()
    if (!key) return input.focus()
    const region = exactRegion(key)
    if (region) return countryCard(region)
    const city = data.cities?.find((c) => matchesCity(c, key.toLowerCase(), true))
    if (city) return pointCard({ lon: city[0], lat: city[1], title: city[2] })
    return layer('objects', { q: key })
  }
  function dismiss() {
    if (cfg.tool === 'box') boxTool(false)
    else if (panel) closePanel(['region', 'point'].includes(panel))
  }
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && !$('dialog[open]')) dismiss()
    },
    { signal: controller.signal },
  )
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) stats?.stop()
    },
    { signal: controller.signal },
  )
  cancelLookup = attachLookup(input, $('#places'), (text, items) =>
    locateResults(data, text, items),
  )
  input.value = q.q || ''
  const refreshDetails = () => {
    if (!closed) viewport.redraw()
  }
  loadDetails(data).then(refreshDetails)
  return {
    mount: () => layer(q.mode || 'world', q, true),
    dispose() {
      closed = true
      serial++
      responses++
      stats?.stop()
      controller.abort()
      cancelLookup?.()
      viewport.dispose()
      releaseTerrain(data)
    },
    zoom: (delta) => viewport.zoom(+delta * 0.85),
    reset() {
      closePanel(true)
      boxTool(false)
      input.value = ''
      viewport.reset()
    },
    toggleNames(enabled) {
      cfg.labels = enabled
      sync({ labels: enabled ? null : '0' })
      viewport.redraw()
    },
    wrap(on) {
      cfg.wrap = on
      sync({ wrap: on ? 1 : null })
    },
    boxTool,
    selectBox,
    openPanel,
    dismiss,
    layer,
    pointCard,
    countryCard,
    find,
    clearBox() {
      cfg.wrap = false
      cfg.box = null
      return layer('objects', { ...filters(ctx.q), box: null, wrap: null, page: null })
    },
    metric(field, v) {
      if (field === 'year') return stats?.choose(v)
      return layer('stats', {
        metric: field === 'metric' ? v : ctx.q.metric,
        source: field === 'source' ? v : null,
        place: cfg.region,
      }).then(() => {
        if (stats) openPanel('metric')
      })
    },
    play: () => stats?.play(),
    scrub: (i) => stats?.scrub(i),
    compare: (id) => stats?.toggle(id),
  }
}
actions.atlasZoom = (v) => active?.zoom(v)
actions.atlasReset = () => active?.reset()
actions.atlasPanel = (v) => active?.openPanel(v)
actions.atlasLayer = (v) => active?.layer(v)
actions.atlasSpatial = (v) => active?.layer('objects', { region: v })
actions.atlasBox = (v) => active?.boxTool(v === 'on')
actions.atlasClearBox = () => active?.clearBox()
actions.atlasNearby = (v) => active?.selectBox(parseBox(v), true)
actions.atlasRegion = (v) => active?.countryCard(v)
actions.atlasPoint = (v) => active?.pointCard(JSON.parse(v))
actions.atlasFind = (q) => active?.layer('objects', { q })
actions.atlasPlay = () => active?.play()
actions.atlasCompare = (v) => active?.compare(v)
actions.foldMap = () => active?.dismiss()
actions.gotoMapList = () =>
  $('#map-list')?.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
actions.atlasTop = () => window.scrollTo(0, 0)
inputs.scrubYear = (v) => active?.scrub(+v)
changes.atlasMetric = (v, el) => active?.metric(el.name, v)
changes.wrap = (_, el) => active?.wrap(el.checked)
changes.atlasNames = (_, el) => active?.toggleNames(el.checked)
forms.mapSearch = ({ q }) => active?.find(q)
forms.coordinates = (v) =>
  active?.selectBox(parseBox([v.west, v.south, v.east, v.north].join(',')), true)
export async function mapPage(q) {
  const data = await loadAtlas()
  return {
    title: '地图',
    body: controls(),
    mount() {
      active = createMap(data, q)
      ctx.beforeLeave = () => {
        active?.dispose()
        active = null
      }
      return active.mount()
    },
  }
}

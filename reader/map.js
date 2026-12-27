import {
  h,
  $,
  $$,
  link,
  btn,
  icon,
  label,
  actions,
  changes,
  forms,
  fmt,
  table,
  select,
  topicArt,
  ctx,
  go,
  replace,
  get,
} from '/web/ui.js'
import { meta, name, metric, byCode, shownUnit, value } from '/web/data.js'
import { result, filters, tabs, doclink, facet } from './core.js'
import { smallSearch, rows, resultTools, interval, chips } from './browse.js'

const palette = ['#efe6b8', '#c7d4a2', '#87b496', '#4d927d', '#207160', '#0f5144']
let basemap, viewport
async function polygons() {
  if (!basemap) basemap = await get('boundaries')
  return basemap
}
function configure(canvas, world, config) {
  const g = canvas.getContext('2d')
  let zoom = 1,
    cx = 0,
    cy = 0,
    areas = [],
    drag,
    wrap = false,
    tool = config.tool || 'pan',
    labels = true
  const w = canvas.width,
    H = canvas.height
  const px = (lon, lat) => [
    ((lon - cx) * w * zoom) / 360 + w / 2,
    ((cy - lat) * H * zoom) / 180 + H / 2,
  ]
  const coords = (a, b) => [
    Math.max(-180, Math.min(180, cx + ((a / w - 0.5) * 360) / zoom)),
    Math.max(-90, Math.min(90, cy - ((b / H - 0.5) * 180) / zoom)),
  ]
  function position(e) {
    const box = canvas.getBoundingClientRect()
    return [((e.clientX - box.left) * w) / box.width, ((e.clientY - box.top) * H) / box.height]
  }
  function polygon(line) {
    let p = new Path2D()
    line.forEach(([x, y], i) => p[i ? 'lineTo' : 'moveTo'](...px(x, y)))
    return p
  }
  function rect(bounds) {
    const [l, b, r, t] = bounds.map(Number)
    const [a, c] = px(l, t),
      [d, e] = px(r, b)
    g.strokeStyle = '#035546'
    g.fillStyle = '#32896e33'
    g.lineWidth = 3
    for (const [start, width] of l > r
      ? [
          [0, d],
          [a, w - a],
        ]
      : [[a, d - a]]) {
      g.fillRect(start, c, width, e - c)
      g.strokeRect(start, c, width, e - c)
    }
  }
  function draw() {
    areas = []
    g.fillStyle = '#deece9'
    g.fillRect(0, 0, w, H)
    g.lineWidth = 1
    g.strokeStyle = '#ccdfd9'
    for (let x = -180; x <= 180; x += 30)
      g.stroke(
        polygon([
          [x, -90],
          [x, 90],
        ]),
      )
    for (let y = -90; y <= 90; y += 30)
      g.stroke(
        polygon([
          [-180, y],
          [180, y],
        ]),
      )
    const text = []
    for (const [code, rings] of Object.entries(world)) {
      const fill = config.fills?.get(code)
      g.fillStyle =
        fill || (config.region === code ? '#83b39f' : config.fills ? '#eff0e8' : '#e5e6cd')
      g.strokeStyle = code === config.region ? '#0e5e4d' : '#95ab98'
      g.lineWidth = code === config.region ? 2.5 : 0.8
      let largest = 0
      for (const ring of rings) {
        const path = polygon(ring)
        path.closePath()
        g.fill(path)
        g.stroke(path)
        areas.push([code, path])
        if (!labels || ring.length < 10) continue
        let minX = w * 10,
          maxX = -w * 10,
          minY = H * 10,
          maxY = -H * 10
        for (const pair of ring) {
          const [x, y] = px(...pair)
          minX = Math.min(x, minX)
          maxX = Math.max(x, maxX)
          minY = Math.min(y, minY)
          maxY = Math.max(y, maxY)
        }
        const size = (maxX - minX) * (maxY - minY)
        if (size > largest && maxX - minX < 0.87 * w && size > 4600 && code !== 'ATA') {
          largest = size
          text.push([name(code), (maxX + minX) / 2, (maxY + minY) / 2, size, code])
        }
      }
    }
    g.font = '17px "Microsoft YaHei",sans-serif'
    g.textAlign = 'center'
    g.lineWidth = 3
    const printed = []
    for (const [t, x, y, , code] of text.sort((a, b) => b[3] - a[3])) {
      if (
        x < 0 ||
        x > w ||
        y < 0 ||
        y > H ||
        printed.some((a) => a[2] === code || (Math.abs(a[0] - x) < 86 && Math.abs(a[1] - y) < 28))
      )
        continue
      printed.push([x, y, code])
      g.strokeStyle = '#fffefaab'
      g.fillStyle = '#2d594f'
      g.strokeText(t, x, y)
      g.fillText(t, x, y)
    }
    g.fillStyle = '#197964a3'
    for (const [x, y] of config.dots || []) {
      g.beginPath()
      g.arc(...px(x, y), 3, 0, 2 * Math.PI)
      g.fill()
    }
    for (const r of config.rows || []) {
      if (r.geometry) geometry(r.geometry)
      if (r.lon == null) continue
      g.fillStyle = '#ba662e'
      g.strokeStyle = '#fff'
      g.lineWidth = 2
      g.beginPath()
      g.arc(...px(r.lon, r.lat), 6, 0, 2 * Math.PI)
      g.fill()
      g.stroke()
    }
    if (config.box) rect(config.box.split(','))
  }
  function geometry(geo) {
    const { type, coordinates: c } = geo
    let lines =
      type === 'MultiPolygon'
        ? c.flat()
        : type === 'Polygon' || type === 'MultiLineString'
          ? c
          : type === 'LineString'
            ? [c]
            : []
    g.strokeStyle = '#995524'
    g.lineWidth = 2
    for (const line of lines) g.stroke(polygon(line))
  }
  function focus(x, y, z) {
    zoom = Math.max(1, Math.min(z, 64))
    const w = 180 - 180 / zoom,
      h = 90 - 90 / zoom
    cx = Math.max(-w, Math.min(+x, w))
    cy = Math.max(-h, Math.min(+y, h))
    draw()
  }
  if (config.lon != null && config.lat != null)
    focus(+config.lon, +config.lat, config.mini ? 2.7 : 6)
  else draw()
  if (config.mini) return
  const tip = $('#map-tip')
  const country = (x, y) => areas.find(([, p]) => g.isPointInPath(p, x, y))?.[0]
  function range(a, b) {
    const [x, y] = coords(...a),
      [x2, y2] = coords(...b)
    const west = Math.min(x, x2),
      east = Math.max(x, x2)
    return [wrap ? east : west, Math.min(y, y2), wrap ? west : east, Math.max(y, y2)].map((n) =>
      n.toFixed(5),
    )
  }
  canvas.onpointerdown = (e) => {
    drag = { start: position(e), cx, cy }
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    const [x, y] = position(e)
    if (!drag) {
      const code = country(x, y),
        r = config.values?.get(code)
      tip.textContent = code
        ? name(code) +
          '　' +
          (r
            ? value(r.value, config.unit) + ' ' + shownUnit(config.unit)
            : config.values
              ? '无当年观测'
              : '点击查看资料')
        : coords(x, y)
            .map((n) => n.toFixed(2) + '°')
            .join(' / ')
      return
    }
    if (tool === 'box') {
      draw()
      rect(range(drag.start, [x, y]))
    } else
      focus(
        drag.cx + ((drag.start[0] - x) * 360) / (w * zoom),
        drag.cy + ((y - drag.start[1]) * 180) / (H * zoom),
        zoom,
      )
  }
  canvas.onpointercancel = () => {
    drag = null
    draw()
  }
  canvas.onpointerup = (e) => {
    if (!drag) return
    const [x, y] = position(e),
      { start } = drag
    drag = null
    const moved = Math.hypot(start[0] - x, start[1] - y) > 6
    if (tool === 'box' && moved) {
      go('map', {
        ...filters(ctx.q),
        mode: 'objects',
        page: null,
        box: range(start, [x, y]).join(','),
        wrap: wrap ? 1 : '',
      })
    } else if (!moved) {
      const near = config.rows?.find((d) => {
        if (d.lon == null) return false
        const [a, b] = px(d.lon, d.lat)
        return Math.hypot(a - x, b - y) < 14
      })
      if (near) return go('detail', { id: near.id })
      const code = country(x, y)
      if (code && config.values?.has(code)) {
        const r = config.values.get(code)
        return go('detail', { id: r.id, y: r.year })
      }
      if (code) return go('map', { mode: 'objects', region: code })
      if (!Object.keys(world).length || tool === 'box') {
        return go('map', {
          mode: 'objects',
          box: range([x - 12, y - 12], [x + 12, y + 12]).join(','),
        })
      }
    }
  }
  return {
    zoom: (factor) => focus(cx, cy, zoom * factor),
    reset: () => focus(0, 0, 1),
    tool: (v) => {
      tool = v
      canvas.classList.toggle('selecting', v === 'box')
    },
    wrap: (v) => (wrap = v),
    labels: () => {
      labels = !labels
      draw()
    },
  }
}
export async function mini(canvas, d = {}) {
  if (!canvas) return
  const world = await polygons()
  if (!canvas.isConnected) return
  configure(canvas, world, {
    region: d.region,
    rows: d.lon != null ? [{ ...d, geometry: d.properties?.geometry }] : [],
    lon: d.lon,
    lat: d.lat,
    mini: true,
  })
}

function distribution(q, data, config) {
  const m = q.metric,
    def = metric(m)
  const sources = byCode(data.rows, (r) => r.source)
  const source = q.source || (sources.includes(def.source) ? def.source : sources[0])
  const rows = data.rows.filter((r) => r.source === source)
  const years = byCode(rows, (r) => r.year).sort((a, b) => a - b)
  const y = +q.year || years.at(-1)
  const points = rows
    .filter((r) => r.year === y && r.value != null)
    .sort((a, b) => b.value - a.value)
  const domain = points.map((r) => r.value)
  const lo = Math.min(...domain),
    hi = Math.max(...domain)
  const color = (n) => palette[Math.min(5, Math.floor(((n - lo) / (hi - lo || 1)) * 6))]
  config.fills = new Map(points.map((r) => [r.region, color(r.value)]))
  config.values = new Map(points.map((r) => [r.region, r]))
  config.unit = def.unit
  return h`<div class="map-info stack">
 <h2>${def.label}</h2>
 ${select(
   'metric',
   '着色指标',
   meta.metrics.map((d) => [d.id, d.label]),
   m,
   'map',
 )}
 ${select('source', '数据来源', source && !sources.includes(source) ? [[source, source + ' · 无记录'], ...sources] : sources, source, 'map')}
 ${select('year', '地图年份', [...(y && !years.includes(y) ? [[y, y + ' 年 · 无记录']] : []), ...years.map((y) => [y, y + ' 年'])], y, 'map')}
 ${
   points.length
     ? h`<div><div class="map-ramp"></div>
 <div class="row between muted">${value(lo, def.unit)}<span>${shownUnit(def.unit)}</span> ${value(hi, def.unit)}</div></div>
 <span>${fmt(points.length)} 个地区 · 灰色为无值</span>
 ${table(
   ['地区', '数值'],
   points.map((r) => [name(r.region), doclink(r, value(r.value, def.unit), { y })]),
   'dense numeric',
 )}`
     : '该年份无数值'
 }
 ${link('stats', '打开统计表', { mode: 'table', metric: m, source, years: y }, 'button')}</div>`
}
actions.mapTool = (v, el) => {
  if (!viewport) return
  if (v === 'in' || v === 'out') viewport.zoom(v === 'in' ? 1.65 : 1 / 1.65)
  else if (v === 'pan' || v === 'box') {
    viewport.tool(v)
    $$('[data-action=mapTool]').forEach((x) => x.classList.toggle('chosen', x === el))
  } else viewport[v]()
}
changes.map = (v, el) =>
  replace({
    [el.name]: v,
    page: null,
    ...(el.name === 'metric'
      ? { source: null, year: null }
      : el.name === 'source'
        ? { year: null }
        : {}),
  })
actions.foldMap = (v, el) => {
  const panel = $('.map-info,.map-welcome')
  panel.hidden = !panel.hidden
  const title = panel.hidden ? '展开地图面板' : '收起地图面板'
  el.title = title
  el.setAttribute('aria-label', title)
  el.setAttribute('aria-expanded', String(!panel.hidden))
}
changes.wrap = (v, el) => viewport?.wrap(el.checked)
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
 <p class="hint">东经、北纬用正值。西边界大于东边界时，自动跨日期变更线。</p>
 <button>按坐标框选</button></form></details>`
}
forms.coordinates = (v) => {
  const box = [v.west, v.south, v.east, v.north].map(Number)
  if (box[1] > box[3]) throw new Error('南边界应小于或等于北边界')
  return go('map', { ...ctx.q, box: box.join(','), wrap: box[0] > box[2] ? 1 : null, page: null })
}
forms.mapSearch = ({ q }) => {
  const r = Object.keys(meta.regions).find((k) => k === q.toUpperCase() || name(k) === q)
  return go('map', { mode: 'objects', ...(r ? { region: r } : { q }) })
}
export async function mapPage(q) {
  const mode = q.mode || 'world'
  const m =
    q.metric || meta.metrics.find((d) => d.id === 'NV.IND.MANF.CD')?.id || meta.metrics[0]?.id
  const config = {
    region: q.region,
    lon: q.lon,
    lat: q.lat,
    box: q.box,
    tool: mode === 'objects' ? 'box' : 'pan',
  }
  const [world, data] = await Promise.all([
    polygons(),
    mode === 'objects'
      ? result({ ...filters(q), located: 1 })
      : mode === 'stats' && m
        ? get('statistics', { metrics: m })
        : null,
  ])
  let panel = '',
    list = ''
  if (mode === 'stats') {
    panel = data
      ? distribution({ ...q, metric: m }, data, config)
      : h`<div class="map-info">暂未安装统计选集。</div>`
  } else if (mode === 'objects') {
    Object.assign(config, { dots: data.dots, rows: data.rows })
    panel = h`<div class="map-info stack tight"><h3>${name(q.region) || '空间记录'} · ${fmt(data.count)} 条</h3>
   ${['kind', 'topic', 'source'].map((k) => facet(k, data.facets[k], q[k]))}
   ${interval(q)}${coordinateForm(q.box)}<label class="tick"><input type="checkbox" id="wrap" data-change="wrap" ${q.wrap ? 'checked' : ''}>跨日期变更线</label>
   <p class="hint">${data.truncated ? '预览前 5,000 个位置。' : ''}橙色标示本页记录，点击可查看详情。</p>
   ${q.box && link('map', '清除选区', { ...q, box: null, page: null }, 'button')}${link('map', '重置地图条件', { mode: 'objects' })}
   ${btn('gotoMapList', label('down', '查看联动列表'))}</div>`
    list = h`<section id="map-list">${chips(q)}${resultTools(data, { ...q, located: 1 }, link('search', '切换为检索结果', { ...filters(q), located: 1 }))}${rows(data, q)}</section>`
  } else {
    panel = h`<div class="map-welcome stack"><div class="row">${topicArt(2, 'kind')}<div><h3>世界地理图</h3><p class="hint">点击地区，查找馆藏和相关资料</p></div></div>
   <div class="row">${['KOR', 'JPN', 'DEU', 'BRA'].map((r) => meta.regions[r] && link('map', name(r), { mode: 'objects', region: r }, 'button small'))}
   ${link('map', '框选资料', { mode: 'objects' }, 'button small')}</div></div>`
  }
  const item = (k, i, t) =>
    btn('mapTool', i ? icon(i) : t, k, 'plain ' + (config.tool === k ? 'chosen' : ''), t)
  return {
    title: '地图与空间',
    body: h`<section class="map-stage">
 <canvas aria-label="世界地图，可拖动、点选或切换到框选工具" id="map" width="1680" height="840" class="${config.tool === 'box' ? 'selecting' : ''}"></canvas>
 <div class="map-bar row">${smallSearch('mapSearch', q.q, '搜索国家、地区或地点')}
 ${tabs(
   'map',
   [
     ['world', '地区探索', 'globe'],
     ['objects', '空间记录', 'map'],
     ['stats', '统计地图', 'chart'],
   ],
   mode,
 )}
 ${link('map', label('layers', '地图与影像'), { mode: 'objects', kind: '遥感目录' }, 'button imagery')}</div>
 <div class="map-tools stack">${item('in', 'plus', '放大')}${item('out', null, '−')}${item('reset', 'globe', '复位')}${item('pan', 'map', '平移')}
 ${mode !== 'stats' && item('box', 'grid', '框选')}${item('labels', 'layers', '切换地名')}${btn('foldMap', icon('pane'), '', 'plain', '收起地图面板')}</div>
 ${panel}
 <div id="legend"><span id="map-tip">${config.tool === 'box' ? '拖动框选，或点击地区' : '拖动平移，点击地区查看资料'}</span>　·　简化边界示意</div>
 </section>${list}`,
    mount() {
      viewport = configure($('#map'), world, config)
      if (q.wrap) viewport.wrap(true)
    },
  }
}
actions.gotoMapList = () => $('#map-list').scrollIntoView()

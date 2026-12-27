import { name, meta } from '/web/data.js'
import { clamp, wrap, projection, fitBounds } from './projection.js'

// These are label positions, not new catalogue records. Long countries and
// archipelagos need typographic anchors away from their bounding-box centres.
const anchors = {
  RUS: [93, 61],
  CAN: [-107, 57],
  USA: [-101, 39],
  BRA: [-51, -10],
  MEX: [-102, 23],
  NOR: [9, 62],
  SWE: [15, 62],
  FRA: [2.4, 46.7],
  GBR: [-2.1, 54],
  KOR: [127.8, 36.2],
  JPN: [138, 36.4],
  IND: [79, 22],
  AUS: [134, -25],
  NZL: [172.4, -41.8],
  CHL: [-71, -36],
  ARG: [-65, -35],
  IDN: [114, -1],
  MYS: [102, 4],
  PHL: [122, 13],
  VNM: [107, 16],
  THA: [101, 16],
  ITA: [12.4, 43],
  EGY: [29, 26],
  TUR: [35, 39],
  ZAF: [24, -29],
  KAZ: [67, 48],
  GRL: [-42, 73],
  PRT: [-8, 39.7],
  FIN: [26, 65],
  ISL: [-19, 65],
  UKR: [32, 49],
  MDG: [46.7, -19],
  ESP: [-3.8, 40],
  DEU: [10.4, 51],
  MAR: [-6, 32],
}
const seas = [
  ['北 太 平 洋', -154, 19],
  ['南 太 平 洋', -128, -26],
  ['北 大 西 洋', -36, 31],
  ['南 大 西 洋', -16, -27],
  ['印 度 洋', 77, -19],
  ['北 冰 洋', -19, 84],
  ['南 冰 洋', 50, -60],
]
let atlas, details, high, local, releaseTimer
const read = async (path) => {
  const response = await fetch(path)
  if (!response.ok) throw Error('无法读取地图资源')
  return response.json()
}
async function texture(key) {
  const img = new Image()
  img.src = '/atlas/' + key + '.webp'
  await img.decode()
  // Convert the georeferenced terrain layer to a contiguous, north-up pixel
  // buffer. Downsampling a large source image separately for each row can
  // otherwise cause a multi-hundred-millisecond stall in the compositor.
  {
    const tmp = document.createElement('canvas')
    tmp.width = img.width
    tmp.height = img.height
    const g = tmp.getContext('2d', { willReadFrequently: true })
    g.drawImage(img, 0, 0)
    const pixels = new Uint32Array(g.getImageData(0, 0, img.width, img.height).data.buffer)
    tmp.width = tmp.height = 1
    return { width: img.width, height: img.height, pixels }
  }
}
function bounds(ring) {
  let w = 180,
    s = 90,
    e = -180,
    n = -90
  for (const [x, y] of ring) {
    w = Math.min(x, w)
    e = Math.max(x, e)
    s = Math.min(s, y)
    n = Math.max(n, y)
  }
  return [w, s, e, n]
}
function previewPath(points, tolerance) {
  if (points.length < 10 || !tolerance) return points
  const simple = [points[0]]
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i],
      a = simple.at(-1)
    if (Math.abs(x - a[0]) + Math.abs(y - a[1]) >= tolerance) simple.push(points[i])
  }
  simple.push(points.at(-1))
  return simple.length >= 4 ? simple : points
}
function feature(code, rings, tolerance = 0) {
  const box = bounds(rings[0]),
    [w, s, e, n] = box
  return {
    code,
    rings,
    rough: tolerance ? rings.map((r) => previewPath(r, tolerance)) : rings,
    box,
    area: (e - w) * (n - s),
    anchor: anchors[code] || [(w + e) / 2, (s + n) / 2],
  }
}
export function loadAtlas() {
  if (!atlas)
    atlas = Promise.all([read('/boundaries?format=polygons'), texture('overview')])
      .then(([world, overview]) => {
        const land = Object.entries(world)
          .flatMap(([code, polygons]) => polygons.map((poly) => feature(code, poly, 0.34)))
          .sort((a, b) => b.area - a.area)
        const regions = new Map()
        for (const item of land) if (!regions.has(item.code)) regions.set(item.code, item)
        return { land, regions, overview }
      })
      .catch((e) => {
        atlas = null
        throw e
      })
  return atlas
}
async function highResolution() {
  if (typeof OffscreenCanvas !== 'undefined' && typeof Worker !== 'undefined') {
    let worker
    try {
      worker = new Worker('/relief-worker.js', { type: 'module' })
      const result = await new Promise((resolve, reject) => {
        worker.onmessage = (e) => resolve(e.data)
        worker.onerror = reject
        worker.postMessage('decode')
      })
      if (result) return result
    } catch {
      // Fall through to the same decoder used for the small overview.
    } finally {
      worker?.terminate()
    }
  }
  return texture('relief')
}
export function needsRelief(p, pixels) {
  return p.scale < 2500 && (p.scale > 320 || pixels >= 1850)
}
export function retainTerrain() {
  clearTimeout(releaseTimer)
}
export function releaseTerrain(data) {
  // Returning immediately from a record should reuse the terrain. A reader
  // staying in a book or at the search page should not pay for it indefinitely.
  releaseTimer = setTimeout(() => {
    data.relief = null
    high = null
  }, 30000)
}
export function loadRelief(data) {
  if (!high)
    high = highResolution()
      .then((img) => {
        data.relief = img
      })
      .catch(() => {
        high = null
      })
  return high
}
function unpack(coords) {
  const line = []
  let x = 0,
    y = 0
  for (let i = 0; i < coords.length; i += 2)
    line.push([(x += coords[i]) / 1e4, (y += coords[i + 1]) / 1e4])
  return line
}
export function loadLocal(data) {
  if (!local)
    local = Promise.all([read('/atlas/outlines.json'), read('/atlas/districts.json')])
      .then(([outlines, districts]) => {
        const shapes = []
        for (const [unit, polygons] of Object.entries(outlines)) {
          const code = Object.hasOwn(meta.mapUnits || {}, unit) ? meta.mapUnits[unit] : null
          for (const poly of polygons) shapes.push(feature(code, poly.map(unpack), 0.021))
        }
        data.districts = districts.map(([rank, coords]) => ({
          ...feature(null, [unpack(coords)]),
          rank,
        }))
        // Grey land outside the selection too. Without this layer the relief
        // beneath missing countries could be mistaken for a valid class colour.
        data.statLand = [
          ...data.land,
          ...shapes.filter((item) => !item.code).map((item) => feature(null, item.rough, 0.25)),
        ]
        data.shapes = shapes.sort((a, b) => b.area - a.area)
      })
      .catch(() => {
        local = null
      })
  return local
}
export async function roads(p, signal) {
  const dx = Math.min(31, (p.w / p.unit(p.lat)) * 0.72)
  const box = [wrap(p.lon - dx), p.latitude(p.h * 1.2), wrap(p.lon + dx), p.latitude(-p.h * 0.2)]
  if (box[3] - box[1] > 55) return []
  const reply = await fetch('/transport?box=' + box.join(','), { signal })
  if (!reply.ok) return []
  const rows = await reply.json()
  return rows.map(([rank, line]) => ({ ...feature('', [line]), rank }))
}
export function loadDetails(data) {
  if (!details)
    details = Promise.all([read('/atlas/cities.json'), read('/atlas/water.json')])
      .then(([cities, water]) => {
        data.cities = cities
        for (const group of ['rivers', 'lakes']) {
          data[group] = water[group].map(([rank, coords]) => {
            const line = unpack(coords)
            return { ...feature('', [line]), rank }
          })
        }
      })
      .catch(() => {
        details = null
      })
  return details
}
export function regionView(data, id, w, h, margin = 0, top = 0, bottom = 0) {
  const item = data.regions.get(id)
  if (!item) return null
  // Use a regional envelope for archipelagos; overseas possessions should not
  // force a continent-sized zoom for a mainland. Keep the panel clear.
  const extent =
    {
      KOR: [125, 33, 130.95, 38.7],
      JPN: [128, 30, 146, 46],
      IDN: [95, -11, 141, 7],
      NZL: [166, -48, 179, -34],
      PHL: [116, 5, 127, 20],
      GBR: [-9, 49, 2, 59],
      CAN: [-140, 43, -55, 78],
      RUS: [28, 42, 185, 77],
    }[id] || item.box
  return fitBounds(extent, w, h, margin, top, bottom)
}
export function resolution(canvas, w, h, limit = Infinity) {
  // Bound the backing store on very large screens, never stretch the map to
  // fill a window with a different aspect ratio.
  const density = Math.min(window.devicePixelRatio || 1, limit, Math.sqrt(15000000 / (w * h)))
  const W = Math.round(w * density),
    H = Math.round(h * density)
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W
    canvas.height = H
  }
  const g = canvas.getContext('2d')
  g.setTransform(W / w, 0, 0, H / h, 0, 0)
  return g
}
function outline(p) {
  const path = new Path2D()
  for (let lat = -90; lat <= 90; lat++) path.lineTo(p.w * 0.5 - 180 * p.unit(lat), p.y(lat))
  for (let lat = 90; lat >= -90; lat--) path.lineTo(p.w * 0.5 + 180 * p.unit(lat), p.y(lat))
  path.closePath()
  return path
}
const movingBases = new WeakMap()
function relief(g, p, img, moving) {
  const target = moving ? Math.min(Math.round(p.w), 1600) : Math.min(g.canvas.width, 4096)
  // Let the canvas smoothly enlarge texture samples when zooming past
  // their native scale. Keep vector edges and text at the display density.
  const native = (p.w * img.width) / (360 * p.unit(p.lat))
  const level = clamp(Math.floor(Math.log2(target / native) + 0.55), 0, 4)
  const width = Math.max(1, Math.round(target / 2 ** level))
  const height = Math.max(1, Math.round((width * p.h) / p.w))
  let pool = movingBases.get(g.canvas)
  if (!pool) {
    pool = {}
    movingBases.set(g.canvas, pool)
  }
  const key = level
  let temp = pool[key]
  if (!temp || temp.width !== width || temp.height !== height) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    const buffer = context.createImageData(width, height)
    temp = { width, height, canvas, context, buffer, pixels: new Uint32Array(buffer.data.buffer) }
    pool[key] = temp
  }
  const columns = img.width,
    mask = columns - 1
  const centre = (p.lon / 360 + 0.5) * columns
  const input = img.pixels
  // Both authored textures have a power-of-two width. A mask wraps at ±180°.
  for (let i = 0; i < height; i++) {
    const lat = p.latitude(((i + 0.5) * p.h) / height)
    const row = clamp(Math.floor(((90 - lat) * img.height) / 180), 0, img.height - 1) * columns
    const step = ((columns / 360 / p.unit(lat)) * p.w) / width
    const start = centre - (width - 1) * 0.5 * step + columns * 2
    let offset = i * width
    if (img.palette) {
      const colors = img.palette
      for (let j = 0; j < width; j++)
        temp.pixels[offset++] = colors[input[row + ((start + j * step) & mask)]]
    } else {
      for (let j = 0; j < width; j++)
        temp.pixels[offset++] = input[row + ((start + j * step) & mask)]
    }
  }
  temp.context.putImageData(temp.buffer, 0, 0)
  g.drawImage(temp.canvas, 0, 0, p.w, p.h)
}
function geometry(p, item, isLine = false, moving = false) {
  const [west, south, east, north] = item.box
  if (south > p.bounds[1] || north < p.bounds[0]) return null
  const halfView = Math.min(180, (p.w * 0.5) / Math.min(p.unit(p.bounds[0]), p.unit(p.bounds[1])))
  const diff = (west + east) * 0.5 - p.lon
  const offset = 360 * Math.round(diff / 360)
  if (Math.abs(diff - offset) > (east - west) * 0.5 + halfView) return null
  const shape = new Path2D()
  const start = p.lon + offset
  const centres = [start]
  if (east - start > 180) centres.push(start + 360)
  if (west - start < -180) centres.push(start - 360)
  for (const centre of centres)
    for (const ring of moving ? item.rough : item.rings) {
      let first = true
      for (const [lon, lat] of ring) {
        const x = p.w * 0.5 + (lon - centre) * p.unit(lat)
        const y = p.y(lat)
        if (first) {
          shape.moveTo(x, y)
          first = false
        } else shape.lineTo(x, y)
      }
      if (!isLine) shape.closePath()
    }
  return shape
}
function drawContext(g, p, data, cfg, moving) {
  if (!data.districts || p.scale < 1500) return
  g.save()
  g.strokeStyle = '#7e968b99'
  g.setLineDash([3, 2])
  g.lineWidth = 0.72
  for (const item of data.districts) {
    if (moving && p.scale < 3400) continue
    const path = geometry(p, item, true, moving)
    if (path) g.stroke(path)
  }
  g.setLineDash([])
  if (!cfg.fills && p.scale > 2400 && cfg.roads) {
    g.lineJoin = 'round'
    for (const item of cfg.roads) {
      const path = geometry(p, item, true)
      if (!path) continue
      if (item.rank === 2) {
        g.strokeStyle = '#718b8b99'
        g.lineWidth = 0.8
        g.setLineDash([3.5, 2.5])
        g.stroke(path)
        g.setLineDash([])
      } else {
        g.strokeStyle = item.rank === 0 ? '#cfaf73' : '#dfd1a8'
        g.lineWidth = item.rank === 0 ? 2.3 : 1.5
        g.stroke(path)
        g.strokeStyle = '#fffcef'
        g.lineWidth = item.rank === 0 ? 1.25 : 0.82
        g.stroke(path)
      }
    }
  }
  g.restore()
}
function drawWater(g, p, data) {
  if (!data.rivers || p.scale < 370) return
  for (const key of ['rivers', 'lakes']) {
    const rivers = key === 'rivers'
    g.lineJoin = 'round'
    g.strokeStyle = rivers ? '#599eaeaa' : '#649ca6bd'
    g.fillStyle = '#a7cdd5'
    for (const item of data[key]) {
      if (item.rank > 2 + Math.log2(p.scale / 400) * 2.4) continue
      const path = geometry(p, item, rivers)
      if (!path) continue
      g.lineWidth = rivers
        ? clamp(0.98 + Math.log2(p.scale / 1400) * 0.25 - item.rank * 0.055, 0.48, 1.5)
        : 0.6
      if (!rivers) g.fill(path)
      g.stroke(path)
    }
  }
}
function lettering(g, p, data, cfg) {
  const blocks = [],
    targets = []
  const mini = cfg.mini
  g.lineJoin = 'round'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  function print(text, [u, v], size, type, code) {
    const [x, y] = p.point(u, v)
    if (x < 0 || x > p.w || y < 0 || y > p.h) return
    const city = type === 'city',
      ocean = type === 'sea',
      active = code && code === cfg.region
    g.font =
      (city ? '400 ' : ocean ? '500 ' : '600 ') +
      size +
      'px "Microsoft YaHei UI","PingFang SC",sans-serif'
    const width = g.measureText(text).width + 6
    const cx = city ? x + width * 0.5 + 5 : x
    const a = cx - width * 0.5 - 3,
      b = cx + width * 0.5 + 3
    if (
      a < 3 ||
      b > p.w - 3 ||
      y < 12 ||
      y > p.h - 12 ||
      blocks.some(([l, r, t]) => a <= r && b >= l && Math.abs(t - y) < size + 9)
    )
      return
    blocks.push([a, b, y])
    if (!ocean)
      targets.push({
        left: a,
        right: b,
        y,
        code,
        city: city ? { title: text, lon: u, lat: v } : null,
      })
    const dark = cfg.fills && ['#22817e', '#0e5358'].includes(cfg.fills.get(code))
    g.fillStyle = dark
      ? '#fffff4'
      : active
        ? '#0a493e'
        : ocean
          ? '#3f7682'
          : city
            ? '#455b55'
            : '#344f46'
    g.strokeStyle = dark ? '#0d4b4fe1' : ocean ? '#d7f0f447' : '#fffff0d9'
    g.lineWidth = ocean ? 2 : 3
    if (city) {
      g.beginPath()
      g.arc(x, y, 2.35, 0, Math.PI * 2)
      g.stroke()
      g.fill()
    }
    g.strokeText(text, cx, y)
    g.fillText(text, cx, y)
  }
  if (!cfg.labels) return targets
  const chosen = data.regions.get(cfg.region)
  if (chosen) print(name(chosen.code), chosen.anchor, 16, 'country', chosen.code)
  if (p.scale < 1600 && p.w > 420 && !mini)
    for (const [s, x, y] of seas) print(s, [x, y], clamp(p.scale * 0.06, 12, 17), 'sea')
  for (const { code, area, anchor } of data.regions.values()) {
    if (code === cfg.region || code === 'ATA') continue
    const px = area * p.unit(anchor[1]) ** 2
    if (px < (mini ? 2300 : 1900)) continue
    const label = name(code)
    if (label.length > 6 && px < 7000) continue
    const size = mini ? 11 : clamp(11 + Math.log2(px / 1450) * 0.78, 11.5, 16)
    print(label, anchor, size, 'country', code)
  }
  if (data.cities && !mini && p.scale > 540)
    for (const [lon, lat, text, min, capital] of data.cities) {
      if (
        lat < p.bounds[0] ||
        lat > p.bounds[1] ||
        Math.abs(wrap(lon - p.lon)) * p.unit(lat) > p.w * 0.5
      )
        continue
      const z = Math.log2((p.scale * 2 * Math.PI) / 512)
      if (z < Math.max(min - (capital ? 0.65 : 0), capital ? 2.8 : 4.3)) continue
      print(text, [lon, lat], capital ? 13 : 12, 'city')
    }
  return targets
}

export function drawAtlas(g, p, data, cfg, moving = false) {
  g.clearRect(0, 0, p.w, p.h)
  const edge = outline(p)
  const paths = new Map()
  g.save()
  g.fillStyle = '#b6d4d8'
  if (p.z < 1.2 && !moving) {
    g.shadowColor = '#35584c38'
    g.shadowBlur = 15
    g.shadowOffsetY = 5
  }
  g.fill(edge)
  g.shadowColor = 'transparent'
  g.clip(edge)
  const regional = data.shapes && p.scale >= 850
  const detail = regional ? clamp((p.scale - 850) / 1650, 0, 1) : 0
  if (detail < 1)
    relief(
      g,
      p,
      data.relief && needsRelief(p, g.canvas.width) ? data.relief : data.overview,
      moving,
    )
  if (detail > 0) {
    g.fillStyle = 'rgba(191,219,225,' + detail + ')'
    g.fill(edge)
  }
  g.lineJoin = 'round'
  for (const item of regional
    ? data.shapes
    : cfg.fills && data.statLand
      ? data.statLand
      : data.land) {
    const { code, area } = item
    if (area * p.scale * p.scale < (moving ? 1700 : 130)) continue
    const shape = geometry(p, item, false, moving)
    if (!shape) continue
    if (detail > 0 && !cfg.fills) {
      g.fillStyle = 'rgba(237,239,222,' + detail + ')'
      g.fill(shape, 'evenodd')
    }
    if (!code) {
      if (cfg.fills) {
        g.fillStyle = '#e7e7dc'
        g.fill(shape, 'evenodd')
      }
      continue
    }
    const color = cfg.fills?.get(code)
    if (cfg.fills) {
      g.fillStyle = color || '#e7e7dc'
      g.fill(shape, 'evenodd')
    } else if (code === cfg.region) {
      g.fillStyle = '#39846354'
      g.fill(shape, 'evenodd')
    }
    g.strokeStyle = cfg.fills ? '#fffef9dc' : '#647e77b0'
    g.lineWidth = cfg.fills ? 0.85 : clamp(0.46 + p.z * 0.13, 0.52, 1.25)
    g.stroke(shape)
    if (!paths.has(code)) paths.set(code, [])
    paths.get(code).push(shape)
  }
  if (regional) drawContext(g, p, data, cfg, moving)
  if (!cfg.fills && !moving) drawWater(g, p, data)
  if (paths.has(cfg.region)) {
    g.lineWidth = 2.25
    g.strokeStyle = cfg.fills ? '#cd8326' : '#10634c'
    for (const path of paths.get(cfg.region)) g.stroke(path)
  }
  if (cfg.rows)
    for (const row of cfg.rows) {
      if (row.geometry) traceRecord(g, p, row.geometry)
    }
  if (cfg.box) selection(g, p, cfg.box)
  const printed = lettering(g, p, data, cfg)
  g.restore()
  return { paths, printed, edge }
}
function traceRecord(g, p, geo) {
  const { type, coordinates: c } = geo
  const lines =
    type === 'MultiPolygon'
      ? c.flat()
      : ['Polygon', 'MultiLineString'].includes(type)
        ? c
        : type === 'LineString'
          ? [c]
          : []
  g.strokeStyle = '#a75630'
  g.lineWidth = 2
  for (const line of lines) {
    const path = geometry(p, feature('', [line]), true)
    if (path) g.stroke(path)
  }
}
export function selection(g, p, box) {
  const [west, south, east, north] = box
  const pieces =
    west > east
      ? [
          [west, 180],
          [-180, east],
        ]
      : [[west, east]]
  g.save()
  g.clip(outline(p))
  g.strokeStyle = '#085b50'
  g.fillStyle = '#218e7840'
  g.lineWidth = 1.7
  for (const [a, b] of pieces) {
    const ring = []
    const steps = Math.max(1, Math.ceil((north - south) / 2))
    for (let i = 0; i <= steps; i++) ring.push([a, south + ((north - south) * i) / steps])
    for (let i = steps; i >= 0; i--) ring.push([b, south + ((north - south) * i) / steps])
    const path = geometry(p, feature('', [ring]))
    if (path) {
      g.fill(path)
      g.stroke(path)
    }
  }
  g.restore()
}
export function markers(g, p, clusters, focus, mini = false) {
  const spots = []
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (const cell of clusters || []) {
    const [u, v, count] = cell
    const [x, y] = p.point(u, v)
    if (x < 0 || x > p.w || y < 0 || y > p.h) continue
    const r = count === 1 ? 5 : Math.min(21, 10 + Math.log10(count) * 2.2)
    const label = count >= 10000 ? Math.round(count / 1000) + 'k' : count.toString()
    g.fillStyle = count === 1 ? '#ba6128' : '#126353ea'
    g.strokeStyle = '#fffffc'
    g.lineWidth = 1.6
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fill()
    g.stroke()
    if (count > 1) {
      g.fillStyle = 'white'
      g.font = '600 11px system-ui'
      g.fillText(label, x, y)
    }
    spots.push({ x, y, r, cell })
  }
  if (focus && focus.lon != null && focus.lat != null) {
    const [x, y] = p.point(+focus.lon, +focus.lat)
    g.fillStyle = '#ae542b2e'
    g.beginPath()
    g.arc(x, y, mini ? 10 : 15, 0, Math.PI * 2)
    g.fill()
    g.beginPath()
    g.arc(x, y, mini ? 5 : 7, 0, Math.PI * 2)
    g.fillStyle = '#b55224'
    g.strokeStyle = 'white'
    g.lineWidth = 2
    g.fill()
    g.stroke()
  }
  return spots
}
export function hit(g, scene, p, x, y) {
  if (!scene) return {}
  const spot = scene.spots?.find((t) => Math.hypot(x - t.x, y - t.y) <= t.r + 5)
  if (spot) return { cell: spot.cell }
  const text = scene.printed.find((t) => x >= t.left && x <= t.right && Math.abs(y - t.y) < 10)
  if (text) return text
  if (!p.inverse(x, y, true)) return {}
  const { width, height } = g.canvas
  const px = (x * width) / p.w,
    py = (y * height) / p.h
  for (const [code, paths] of scene.paths) {
    if (paths.some((path) => g.isPointInPath(path, px, py, 'evenodd'))) return { code }
  }
  return {}
}

export async function mini(canvas, d = {}) {
  if (!canvas?.isConnected) return
  let data
  try {
    data = await loadAtlas()
  } catch {
    if (canvas.isConnected && document.visibilityState !== 'hidden')
      canvas.setAttribute('aria-label', '地图暂时不可用')
    return
  }
  if (!canvas.isConnected) return
  if (d.region || d.lon != null) await Promise.all([loadLocal(data), loadDetails(data)])
  if (!canvas.isConnected) return
  function paint() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    const g = resolution(canvas, w, h)
    const view =
      d.lon != null
        ? { lon: +d.lon, lat: +d.lat, z: 3.1 }
        : regionView(data, d.region, w, h) || { lon: 0, lat: 0, z: 0 }
    const p = projection(view, w, h)
    drawAtlas(g, p, data, {
      mini: true,
      labels: !!d.region,
      region: d.region,
      rows: [{ geometry: d.properties?.geometry }],
    })
    markers(g, p, [], d, true)
  }
  paint()
  const observer = new ResizeObserver(() => {
    if (!canvas.isConnected) {
      observer.disconnect()
      return
    }
    paint()
  })
  observer.observe(canvas)
}

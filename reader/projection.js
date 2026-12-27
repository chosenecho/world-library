// Geographic positions are in degrees. The projection and inverse both use CSS
// pixels. Pixel density belongs only to the canvas backing store.
const degree = Math.PI / 180
export const clamp = (v, min, max) => Math.max(min, Math.min(max, v))
export const wrap = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180
export const mix = (a, b, t) => a + (b - a) * t
export const smooth = (t) => t * t * (3 - 2 * t)
const worldWidth = 2 * Math.PI * 0.8707

// Natural Earth I at world scale. Blend continuously into a north-up local
// Mercator view. Continue the meridian along its tangent beyond 80° so both
// poles remain reachable. Tabulate latitude only, never longitude or paths.
const steps = 3600
const worldX = new Float64Array(steps + 1)
const worldY = new Float64Array(steps + 1)
const localY = new Float64Array(steps + 1)
const limit = 80 * degree
const mercator = (phi) => Math.asinh(Math.tan(phi))
for (let i = 0; i <= steps; i++) {
  const phi = (i / steps - 0.5) * Math.PI,
    p = phi * phi
  worldX[i] = 0.8707 - 0.131979 * p - 0.013791 * p ** 2 + 0.003971 * p ** 5 - 0.001529 * p ** 6
  worldY[i] =
    phi * (1.007226 + 0.015085 * p - 0.044475 * p ** 3 + 0.028874 * p ** 4 - 0.005916 * p ** 5)
  const a = Math.abs(phi)
  localY[i] =
    Math.sign(phi) * (a <= limit ? mercator(a) : mercator(limit) + (a - limit) / Math.cos(limit))
}
function lookup(table, lat) {
  const i = clamp((90 + lat) * 20, 0, steps),
    n = Math.min(steps - 1, Math.floor(i))
  return mix(table[n], table[n + 1], i - n)
}
export function defaultView(w, h, mini = false) {
  if (mini || w / h >= 1.12) return { lon: 0, lat: 0, z: 0 }
  // A portrait phone opens on East Asia. The global fit is always one tap away.
  return { lon: 100, lat: 20, z: clamp(Math.log2((1.18 * h) / w), 0.35, 1.85) }
}
export function validView(view) {
  return {
    lon: wrap(+view.lon || 0),
    lat: clamp(+view.lat || 0, -90, 90),
    z: clamp(+view.z || 0, 0, 9),
  }
}
export function parseView(raw) {
  if (!raw) return null
  const parts = raw.split(',').map(Number)
  if (parts.length !== 3 || !parts.every(Number.isFinite)) return null
  return validView({ lon: parts[0], lat: parts[1], z: parts[2] })
}
export function serialize({ lon, lat, z }) {
  return [lon, lat, z].map((v) => Number(v.toFixed(6))).join(',')
}
export function projection(view, w, h) {
  const { lon, lat, z } = view
  const scale = Math.min(w / worldWidth, h / (worldY[steps] * 2)) * 0.949 * 2 ** z
  const t = smooth(clamp((z - 0.14) / 1.9, 0, 1))
  const yAt = (v) => scale * mix(lookup(worldY, v), lookup(localY, v), t)
  const unit = (v) => scale * degree * mix(lookup(worldX, v), 1, t)
  const offset = h * 0.5 + yAt(lat)
  const y = (v) => offset - yAt(v)
  const x = (u, v) => w * 0.5 + wrap(u - lon) * unit(v)
  const point = (u, v) => [x(u, v), y(v)]
  function latitude(pixel) {
    const height = (offset - pixel) / scale
    let a = 0,
      b = steps
    while (b - a > 1) {
      const mid = (a + b) >> 1
      if (mix(worldY[mid], localY[mid], t) < height) a = mid
      else b = mid
    }
    const start = mix(worldY[a], localY[a], t)
    const end = mix(worldY[b], localY[b], t)
    return (a + clamp((height - start) / (end - start), 0, 1)) / 20 - 90
  }
  function inverse(px, py, strict = false) {
    const v = latitude(py),
      delta = (px - w * 0.5) / unit(v)
    if (strict && (Math.abs(delta) > 180 || py < y(90) || py > y(-90))) return null
    return [wrap(lon + clamp(delta, -179.999999, 179.999999)), v]
  }
  // Keep a geographic anchor beneath the pointer across projection changes.
  function anchor([u, v], [px, py]) {
    return validView({ lon: u - (px - w * 0.5) / unit(v), lat: latitude(y(v) - py + h * 0.5), z })
  }
  const bounds = [latitude(h), latitude(0)]
  return { w, h, lon, lat, z, scale, unit, x, y, point, latitude, inverse, anchor, bounds }
}
export function fitBounds([west, south, east, north], w, h, margin = 0, top = 0, bottom = 0) {
  const center = wrap(west + ((east < west ? 360 : 0) + east - west) / 2)
  const lat = (south + north) / 2
  const lonSpan = east < west ? 360 + east - west : east - west
  let a = 0,
    b = 8.7
  for (let i = 0; i < 15; i++) {
    const z = (a + b) * 0.5,
      p = projection({ lon: center, lat, z }, w, h)
    const span = lonSpan * p.unit(clamp(0, south, north))
    if (
      span > (w - margin) * 0.76 ||
      Math.max(h * 0.5 - p.y(north), p.y(south) - h * 0.5) > Math.max(90, h - top - bottom) * 0.38
    )
      b = z
    else a = z
  }
  const p = projection({ lon: center, lat, z: a }, w, h)
  return p.anchor([center, lat], [(w + margin) * 0.5, (h + top - bottom) * 0.5])
}
// For long flights, zoom out enough to see the journey. Parameterise
// movement by the geographic width of the viewport, so the ground moves
// more slowly when the camera approaches its target. Longitude always takes
// the short path, including journeys across the date line.
export function flightPath(from, to, w, h) {
  const delta = wrap(to.lon - from.lon)
  const middle = (from.lat + to.lat) / 2
  const wide = projection({ lon: from.lon, lat: middle, z: Math.min(from.z, to.z) }, w, h)
  const screens = Math.hypot(
    (delta * wide.unit(middle)) / w,
    (wide.y(from.lat) - wide.y(to.lat)) / h,
  )
  const retreat = clamp(Math.log2(Math.max(screens * 1.15, 1)), 0, wide.z)
  const zoom = (k) => Math.max(0, mix(from.z, to.z, k) - 4 * k * (1 - k) * retreat)
  const segments = 64
  const distance = new Float64Array(segments + 1)
  for (let i = 1; i <= segments; i++) {
    distance[i] = distance[i - 1] + 2 ** -zoom((i - 0.5) / segments)
  }
  return {
    retreat,
    at(k) {
      const offset = clamp(k, 0, 1) * segments
      const i = Math.min(segments - 1, Math.floor(offset))
      const ratio = mix(distance[i], distance[i + 1], offset - i) / distance[segments]
      return { lon: wrap(from.lon + delta * ratio), lat: mix(from.lat, to.lat, ratio), z: zoom(k) }
    },
  }
}

export function distanceLabel(p) {
  const km = (111.195 * Math.max(0.01, Math.cos(p.lat * degree))) / p.unit(p.lat)
  const max = km * Math.min(114, p.w / 4)
  const magnitude = 10 ** Math.floor(Math.log10(max))
  const d = magnitude * ([5, 2, 1].find((n) => n * magnitude <= max) || 1)
  return [Math.round(d / km), d >= 1 ? d + ' km' : Math.round(d * 1000) + ' m']
}

// Rebin all matching positions in screen space, off the UI thread.
// No sample, no deduplication: several records may describe the same point.
import { projection } from './projection.js'
let coords
self.onmessage = ({ data }) => {
  if (data.buffer) coords = new Float64Array(data.buffer)
  if (!coords) return
  const { view, w, h, seq } = data
  const p = projection(view, w, h)
  const cells = new Map()
  const size = w < 600 ? 48 : 56
  let visible = 0
  for (let i = 0; i < coords.length; i += 2) {
    const lon = coords[i],
      lat = coords[i + 1]
    if (lat < p.bounds[0] || lat > p.bounds[1]) continue
    const x = p.x(lon, lat),
      y = p.y(lat)
    if (x < 0 || x > w || y < 0 || y > h) continue
    const key = (Math.floor(x / size) << 16) + Math.floor(y / size)
    const c = cells.get(key)
    if (!c) cells.set(key, [lon, lat, 1, lon, lat, lon, lat])
    else {
      // Unwrap adjacent locations on either side of the date line first.
      const u = lon + 360 * Math.round((c[0] - lon) / 360)
      c[2]++
      c[0] += (u - c[0]) / c[2]
      c[1] += (lat - c[1]) / c[2]
      c[3] = Math.min(c[3], u)
      c[4] = Math.min(c[4], lat)
      c[5] = Math.max(c[5], u)
      c[6] = Math.max(c[6], lat)
    }
    visible++
  }
  self.postMessage({ seq, clusters: [...cells.values()], visible, total: coords.length / 2 })
}

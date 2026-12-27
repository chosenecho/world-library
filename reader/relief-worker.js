// Index exact decoded colours in strips. For the shipped 8192 x 4096 image
// this halves the retained pixel buffer and avoids a second full-size canvas.
function indexPixels(image) {
  const { width, height } = image
  const stripHeight = 96
  const surface = new OffscreenCanvas(width, stripHeight)
  const g = surface.getContext('2d', { willReadFrequently: true })
  const index = new Map()
  const pixels = new Uint16Array(width * height)
  const palette = new Uint32Array(65536)
  let prior = -1,
    slot = 0
  for (let y = 0; y < height; y += stripHeight) {
    const rows = Math.min(stripHeight, height - y)
    g.drawImage(image, 0, y, width, rows, 0, 0, width, rows)
    const rgba = new Uint32Array(g.getImageData(0, 0, width, rows).data.buffer)
    let position = y * width
    for (let i = 0; i < rgba.length; i++) {
      const color = rgba[i]
      if (color !== prior) {
        slot = index.get(color)
        if (slot === undefined) {
          slot = index.size
          // A replacement texture may contain more colours than fit. Let
          // the caller use its regular RGBA decoder instead of losing data.
          if (slot === palette.length) return null
          index.set(color, slot)
          palette[slot] = color
        }
        prior = color
      }
      pixels[position++] = slot
    }
  }
  return { width, height, pixels, palette: palette.slice(0, index.size) }
}
self.onmessage = async () => {
  let image
  try {
    const response = await fetch('/atlas/relief.webp')
    if (!response.ok) throw Error('无法读取地形图')
    image = await createImageBitmap(await response.blob())
    const result = indexPixels(image)
    if (result) self.postMessage(result, [result.pixels.buffer, result.palette.buffer])
    else self.postMessage(null)
  } catch {
    self.postMessage(null)
  } finally {
    image?.close()
  }
}

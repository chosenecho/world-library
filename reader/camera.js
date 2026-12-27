import {
  projection,
  validView,
  wrap,
  mix,
  clamp,
  defaultView,
  smooth,
  fitBounds,
  flightPath,
  distanceLabel,
} from './projection.js'
import {
  loadLocal,
  needsRelief,
  loadRelief,
  roads,
  drawAtlas,
  regionView,
  resolution,
  selection,
  hit,
  markers,
} from './atlas.js'

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const mid = (a, b) => [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5]
export function camera(canvas, overlay, data, cfg, events) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  // Keep the high-density result intact during a gesture. Animation frames
  // use a separate backing store; resizing the destination on every wheel
  // event would invalidate the browser's compositor and lose pointer capture.
  const motion = document.createElement('canvas')
  motion.id = 'motion'
  motion.setAttribute('aria-hidden', 'true')
  canvas.after(motion)
  let preview, fade
  const pointers = new Map()
  let requestedLocal = false,
    requestedRelief = false,
    roadTimer,
    roadsAbort,
    roadQuery
  function prepare(scale, needTerrain) {
    if (!requestedRelief && !data.relief && needTerrain) {
      requestedRelief = true
      loadRelief(data).then(() => {
        if (data.relief && !abort.signal.aborted && !flight && !gesture) draw()
      })
    }
    if ((scale >= 480 || cfg.fills) && !requestedLocal && !data.shapes) {
      requestedLocal = true
      loadLocal(data).then(() => {
        if (!abort.signal.aborted && !flight && !gesture) draw()
      })
    }
  }
  function context() {
    prepare(p.scale, needsRelief(p, canvas.width))
    if (p.scale < 2400 || cfg.fills || !data.regions.size) return
    const id = [p.lon, p.lat, p.scale, w, h].join(',')
    if (roadQuery === id) return
    roadQuery = id
    clearTimeout(roadTimer)
    roadsAbort?.abort()
    roadsAbort = new AbortController()
    const { signal } = roadsAbort
    const current = p
    roadTimer = setTimeout(async () => {
      try {
        const lines = await roads(current, signal)
        if (signal.aborted || abort.signal.aborted) return
        cfg.roads = lines
        if (!flight && !gesture) draw()
      } catch {
        if (!signal.aborted) roadQuery = null
      }
    }, 130)
  }
  const abort = new AbortController()
  const on = (el, type, fn, options = {}) =>
    el.addEventListener(type, fn, { ...options, signal: abort.signal })
  let w, h, g, ink, p, view, scene, moveFrame, tap, gesture, flight, hoverFrame, lastTap
  let clusters = [],
    task,
    seq = 0,
    hover,
    outline
  const position = (e) => {
    const rect = canvas.getBoundingClientRect()
    return [e.clientX - rect.left, e.clientY - rect.top]
  }
  function highlight(code) {
    ink.clearRect(0, 0, w, h)
    if (code && scene.paths.has(code)) {
      ink.save()
      ink.clip(scene.edge)
      ink.fillStyle = '#18715e28'
      ink.lineWidth = 1.8
      ink.strokeStyle = '#14614e'
      for (const path of scene.paths.get(code)) {
        ink.fill(path, 'evenodd')
        ink.stroke(path)
      }
      ink.restore()
    }
    if (outline) selection(ink, p, outline)
    scene.spots = markers(ink, p, clusters, cfg.focus)
  }
  function draw(moving = false) {
    if (!canvas.isConnected || !w || !h) return
    fade?.cancel()
    p = projection(view, w, h)
    if (moving && gesture?.pinch) prepare(p.scale, needsRelief(p, canvas.width))
    canvas.classList.toggle('travelling', moving)
    scene = drawAtlas(moving ? preview : g, p, data, cfg, moving)
    highlight()
    events.scale(distanceLabel(p))
    if (!moving) {
      context()
      if (task) task.postMessage({ seq: ++seq, view, w, h })
      events.settle(view)
    }
  }
  function stop() {
    fade?.cancel()
    cancelAnimationFrame(moveFrame)
    cancelAnimationFrame(hoverFrame)
    clearTimeout(tap)
    flight = null
    hover = null
    events.hover(null)
  }
  function dragDraw() {
    cancelAnimationFrame(moveFrame)
    moveFrame = requestAnimationFrame(() => draw(true))
  }
  function fly(target, duration = 690, anchor = null) {
    stop()
    const start = view
    target = validView(target)
    if (reduced.matches || !duration) {
      view = target
      draw()
      return
    }
    const path = anchor ? null : flightPath(start, target, w, h)
    duration += Math.min(460, (path?.retreat || 0) * 130)
    const startAt = performance.now()
    flight = target
    // Request the layers for the whole flight now. Waiting for pointer-up
    // lets an overview pixel span a whole coastline in intermediate frames.
    const finish = projection(target, w, h)
    const peak = Math.max(p.scale, finish.scale)
    const trough = Math.min(p.scale, finish.scale) * 2 ** -(path?.retreat || 0)
    prepare(peak, peak > 320 && trough < 2500)
    function frame(now) {
      const t = clamp((now - startAt) / duration, 0, 1)
      const k = anchor ? 1 - (1 - t) ** 3 : smooth(t)
      if (anchor) {
        const z = mix(start.z, target.z, k)
        view = projection({ ...start, z }, w, h).anchor(...anchor)
      } else {
        view = path.at(k)
      }
      if (t < 1) {
        draw(true)
        moveFrame = requestAnimationFrame(frame)
      } else {
        flight = null
        view = target
        draw()
      }
    }
    moveFrame = requestAnimationFrame(frame)
  }
  function zoom(amount, point = [w / 2, h / 2], duration = 330) {
    const z = clamp((flight?.z ?? view.z) + amount, 0, 9)
    if (z === 0 && amount < 0 && view.z < 0.001) return
    const origin = projection(view, w, h).inverse(...point, true)
    if (!origin) return fly({ ...view, z }, duration)
    const anchor = [origin, point]
    fly(projection({ ...view, z }, w, h).anchor(...anchor), duration, anchor)
  }
  function resize() {
    const width = canvas.clientWidth,
      height = canvas.clientHeight
    if (!width || !height) return
    stop()
    w = width
    h = height
    g = resolution(canvas, w, h)
    ink = resolution(overlay, w, h)
    preview = resolution(motion, w, h, 1)
    if (!view) view = cfg.view || defaultView(w, h)
    draw()
  }
  function begin() {
    const points = [...pointers.values()]
    if (!points.length) {
      gesture = null
      return
    }
    const pinch = points.length > 1
    const point = pinch ? mid(...points) : points[0]
    const proj = projection(view, w, h)
    gesture = {
      pinch,
      start: point,
      view,
      origin: proj.inverse(...point),
      separation: pinch ? dist(...points) : 0,
      previous: point,
      time: performance.now(),
      speed: [0, 0],
      moved: pinch,
      box: !pinch && cfg.tool === 'box',
    }
  }
  function boxFor(start, end) {
    // Curved meridians mean the limiting longitudes can fall between the
    // corners, e.g. when the selection touches the right edge near the equator.
    const north = p.latitude(Math.min(start[1], end[1])),
      south = p.latitude(Math.max(start[1], end[1]))
    const widths = [north, south, clamp(0, south, north)].map((lat) => p.unit(lat))
    const delta = (x, unit) => clamp((x - w * 0.5) / unit, -180, 180)
    const westRaw =
      p.lon + Math.min(...widths.map((unit) => delta(Math.min(start[0], end[0]), unit)))
    const eastRaw =
      p.lon + Math.max(...widths.map((unit) => delta(Math.max(start[0], end[0]), unit)))
    let west = wrap(westRaw)
    let east = eastRaw === 180 ? 180 : wrap(eastRaw)
    if (eastRaw - westRaw >= 360) {
      west = -180
      east = 180
    }
    if (cfg.wrap && west < east) [west, east] = [east, west]
    return [west, south, east, north].map((n) => +n.toFixed(6))
  }
  on(canvas, 'pointerdown', (e) => {
    if (e.button !== 0) return
    stop()
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, position(e))
    outline = null
    begin()
    canvas.classList.add('dragging')
  })
  on(canvas, 'pointermove', (e) => {
    const point = position(e)
    if (!pointers.has(e.pointerId)) {
      if (gesture || flight || e.pointerType === 'touch') return
      cancelAnimationFrame(hoverFrame)
      hoverFrame = requestAnimationFrame(() => {
        const info = hit(g, scene, p, ...point)
        const key = info.code || info.cell || info.city
        canvas.classList.toggle('over', !!key)
        if (hover !== key) {
          hover = key
          highlight(info.code)
        }
        events.hover(info, point, p.inverse(...point, true))
      })
      return
    }
    pointers.set(e.pointerId, point)
    const a = gesture,
      points = [...pointers.values()]
    const pos = a.pinch ? mid(...points) : point
    if (!a.moved && dist(a.start, pos) < 4) return
    a.moved = true
    if (a.box) {
      outline = boxFor(a.start, pos)
      highlight()
      return
    }
    const now = performance.now(),
      dt = now - a.time
    if (dt >= 5) {
      a.speed = [0, 1].map((i) =>
        mix(a.speed[i], clamp((pos[i] - a.previous[i]) / dt, -2.6, 2.6), 0.6),
      )
      a.time = now
      a.previous = pos
    }
    const z = a.pinch
      ? clamp(a.view.z + Math.log2(Math.max(1, dist(...points)) / Math.max(1, a.separation)), 0, 9)
      : a.view.z
    view = projection({ ...a.view, z }, w, h).anchor(a.origin, pos)
    dragDraw()
  })
  function release(e, cancel = false) {
    if (!pointers.delete(e.pointerId)) return
    const a = gesture
    begin()
    if (gesture) {
      gesture.moved = true
      return
    }
    canvas.classList.remove('dragging')
    cancelAnimationFrame(moveFrame)
    const point = position(e)
    if (canvas.classList.contains('travelling') && !a.moved) draw()
    outline = null
    if (cancel) {
      draw()
      return
    }
    if (a.box) {
      highlight()
      if (a.moved) events.box(boxFor(a.start, point))
      else events.box(boxFor([point[0] - 8, point[1] - 8], [point[0] + 8, point[1] + 8]))
      return
    }
    if (a.moved || dist(a.start, point) > 5) {
      const speed = dist(a.speed, [0, 0])
      if (performance.now() - a.time < 90 && speed > 0.12 && !a.pinch && !reduced.matches) {
        const c = [w * 0.5, h * 0.5]
        const end = [c[0] + a.speed[0] * 120, c[1] + a.speed[1] * 120]
        const proj = projection(view, w, h)
        const dest = proj.anchor([view.lon, view.lat], end)
        const from = view,
          t0 = performance.now()
        function glide(now) {
          const t = clamp((now - t0) / 360, 0, 1),
            k = 1 - (1 - t) ** 3
          view = {
            lon: wrap(from.lon + wrap(dest.lon - from.lon) * k),
            lat: mix(from.lat, dest.lat, k),
            z: from.z,
          }
          draw(t < 1)
          if (t < 1) moveFrame = requestAnimationFrame(glide)
          else flight = null
        }
        flight = dest
        moveFrame = requestAnimationFrame(glide)
      } else draw()
      return
    }
    const now = performance.now()
    if (lastTap && now - lastTap.when < 300 && dist(lastTap.point, point) < 24) {
      lastTap = null
      clearTimeout(tap)
      zoom(1.15, point, 380)
    } else {
      lastTap = { when: now, point }
      const info = hit(g, scene, p, ...point)
      tap = setTimeout(() => {
        if (!gesture) events.select(info, p.inverse(...point, true))
      }, 240)
    }
  }
  on(canvas, 'pointerup', (e) => release(e))
  on(canvas, 'pointercancel', (e) => release(e, true))
  on(canvas, 'lostpointercapture', (e) => release(e, true))
  on(canvas, 'pointerleave', () => {
    cancelAnimationFrame(hoverFrame)
    if (!gesture && scene) {
      hover = null
      events.hover(null)
      highlight()
    }
  })
  on(
    canvas,
    'wheel',
    (e) => {
      e.preventDefault()
      if (gesture) return
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? h : 1)
      zoom(clamp(-dy * (e.ctrlKey ? 0.017 : 0.0029), -1.3, 1.3), position(e), 200)
    },
    { passive: false },
  )
  function reset() {
    fly({ lon: 0, lat: 0, z: 0 }, 760)
  }
  on(canvas, 'keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const pan = { ArrowRight: [-84, 0], ArrowLeft: [84, 0], ArrowUp: [0, 84], ArrowDown: [0, -84] }[
      e.key
    ]
    if (pan) fly(p.anchor([view.lon, view.lat], [w / 2 + pan[0], h / 2 + pan[1]]), 220)
    else if (e.key === '+' || e.key === '=') zoom(0.8)
    else if (e.key === '-') zoom(-0.8)
    else if (e.key === 'Home') reset()
    else if (e.key === 'Enter') events.select(hit(g, scene, p, w / 2, h / 2), [view.lon, view.lat])
    else return
    e.preventDefault()
  })
  resize()
  const observer = new ResizeObserver(() => {
    if (w !== canvas.clientWidth || h !== canvas.clientHeight) resize()
  })
  observer.observe(canvas)
  on(window, 'resize', resize)
  function insets() {
    if (!events.panelVisible()) return [0, 0, 0]
    if (w <= 760 && h >= 510) return [0, 74, Math.min(h * 0.54 + 16, 442)]
    return [Math.min(w * 0.34, 390), 0, 0]
  }
  return {
    zoom,
    reset,
    fly,
    get view() {
      return view
    },
    redraw(transition = false) {
      if (flight || gesture) return
      if (!transition || reduced.matches) return draw()
      // Cross-fade once on a change of year. Do not rasterise the world on
      // every animation frame. A new gesture can interrupt this immediately.
      preview.clearRect(0, 0, w, h)
      preview.drawImage(canvas, 0, 0, w, h)
      draw()
      fade = motion.animate(
        [
          { visibility: 'visible', opacity: 1 },
          { visibility: 'visible', opacity: 0 },
        ],
        { duration: 245, easing: 'ease-out' },
      )
    },
    region(code, animate = true) {
      const dest = regionView(data, code, w, h, ...insets())
      if (dest) fly(dest, animate ? 830 : 0)
      else draw()
    },
    place(lon, lat, z = 5.3, animate = true) {
      const [left, top, bottom] = insets()
      const dest = projection({ lon, lat, z }, w, h).anchor(
        [lon, lat],
        [(w + left) * 0.5, (h + top - bottom) * 0.5],
      )
      fly(dest, animate ? 770 : 0)
    },
    bounds(box, animate = true) {
      fly(fitBounds(box, w, h, ...insets()), animate ? 690 : 0)
    },
    clearPoints() {
      task?.terminate()
      task = null
      clusters = []
      highlight()
    },
    points(buffer) {
      this.clearPoints()
      task = new Worker('/atlas-worker.js', { type: 'module' })
      task.onmessage = ({ data }) => {
        if (data.seq !== seq) return
        clusters = data.clusters
        if (!flight && !gesture) highlight()
        events.count(data)
      }
      task.onerror = () => events.count(null)
      task.postMessage({ seq: ++seq, view, w, h, buffer }, [buffer])
    },
    dispose() {
      clearTimeout(roadTimer)
      roadsAbort?.abort()
      stop()
      observer.disconnect()
      task?.terminate()
      abort.abort()
    },
  }
}

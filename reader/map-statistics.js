import { h, $, set, btn, link, icon, select, get, fmt, ctx } from '/web/ui.js'
import { meta, metric, name, byCode, value, shownUnit } from '/web/data.js'
import { doclink, sourceName } from './core.js'

const colors = ['#f3e4b9', '#cbddad', '#92c39e', '#53a695', '#22817e', '#0e5358']
// Class breaks are fixed across years so a stable value never changes colour on playback.
export function breaks(rows) {
  const values = rows
    .filter((r) => r.value != null)
    .map((r) => +r.value)
    .sort((a, b) => a - b)
  return [
    ...new Set(
      colors.slice(1).map((_, i) => values[Math.floor(((i + 1) * values.length) / colors.length)]),
    ),
  ].filter((n) => n != null && n !== values.at(-1))
}
export async function distribution(cfg, callbacks) {
  const key =
    ctx.q.metric || meta.metrics.find((d) => d.id === 'NV.IND.MANF.CD')?.id || meta.metrics[0]?.id
  if (!key) throw Error('当前馆藏没有可以着色的统计指标。')
  const def = metric(key)
  const data = await get('statistics', { metrics: key })
  const sources = byCode(data.rows, (r) => r.source)
  const source = ctx.q.source || (sources.includes(def.source) ? def.source : sources[0])
  const records = data.rows.filter((r) => r.source === source)
  const years = byCode(records, (r) => r.year)
    .map(Number)
    .sort((a, b) => a - b)
  let year = +ctx.q.year || years.at(-1)
  if (year && !years.includes(year)) {
    years.push(year)
    years.sort((a, b) => a - b)
  }
  const limits = breaks(records)
  const ramp = colors.slice(0, limits.length + 1)
  const color = (n) => ramp[limits.filter((x) => n > x).length]
  const unit = shownUnit(def.unit)
  const compare = new Set(
    (ctx.q.compare || '').split(',').filter((id) => Object.hasOwn(meta.regions, id)),
  )
  let timer, lastYear
  function stop() {
    clearInterval(timer)
    timer = null
    const play = $('[data-action=atlasPlay]')
    if (play) {
      play.textContent = '▶'
      play.setAttribute('aria-label', '播放年份')
      play.title = '播放年份'
    }
  }
  function update() {
    const rows = records
      .filter((r) => +r.year === year && r.value != null)
      .sort((a, b) => b.value - a.value)
    cfg.fills = new Map(rows.map((r) => [r.region, color(r.value)]))
    cfg.values = new Map(rows.map((r) => [r.region, r]))
    cfg.unit = def.unit
    callbacks.sync({ mode: 'stats', metric: key, year, source, compare: [...compare].join(',') })
    const slider = $('#atlas-year')
    $('#stat-count').textContent = rows.length ? fmt(rows.length) + ' 个地区有值' : '该年无观测'
    if (slider) {
      slider.value = years.indexOf(year)
      slider.setAttribute('aria-valuetext', year + ' 年')
      $('#year-label').textContent = year + ' 年'
    }
    callbacks.updated(lastYear != null && lastYear !== year)
    lastYear = year
  }
  const values = (code) => {
    const r = cfg.values.get(code)
    return r ? value(r.value, def.unit) + ' ' + (unit || '') : '当年无值'
  }
  const choices = () => {
    const missing = [...cfg.values.keys()].filter((code) => !callbacks.hasArea(code))
    return h`<div class="stack tight">
    ${select(
      'metric',
      '着色指标',
      meta.metrics.map((d) => [d.id, d.label]),
      key,
      'atlasMetric',
    )}
    ${select('source', '数据来源', source && !sources.includes(source) ? [[source, source + ' · 无记录'], ...sources] : sources, source, 'atlasMetric')}
    ${
      years.length
        ? select(
            'year',
            '地图年份',
            years.map((y) => [y, y + ' 年']),
            year,
            'atlasMetric',
          )
        : '暂无观测'
    }
    <div class="scale-classes">${ramp.map((k, i) => h`<span class="tone tone-${i}">${!limits.length ? '全部' : i === 0 ? '≤ ' + value(limits[0], def.unit) : i === limits.length ? '> ' + value(limits.at(-1), def.unit) : value(limits[i - 1], def.unit) + ' – ' + value(limits[i], def.unit)}</span>`)}</div>
    <small>${unit}　·　所有年份共用分组，灰色表示当年无值或未收录。</small>
    ${missing.length > 0 && h`<small>有观测但缺少地图轮廓的地区为${missing.map(name).join('、')}，可在表中查看。</small>`}
    ${link('stats', '在统计表中查看', { mode: 'table', metric: key, source, years: year }, 'button')}
    <details><summary>按数值查找地区</summary>
    <div class="stat-ranking">${[...cfg.values.values()].map((r) => btn('atlasRegion', h`${name(r.region)}<span>${value(r.value, def.unit)}</span>`, r.region, 'plain'))}</div></details>
    </div>`
  }
  const card = (code) => {
    const row = cfg.values.get(code)
    return h`<div class="stack tight stat-detail">
    <span>${def.label} · ${year} 年</span>
    <strong class="stat-value">${values(code)}</strong>
    <small>${sourceName(source)}</small>
    ${!callbacks.hasArea(code) && h`<small>馆藏暂缺该地区轮廓，地图保留在当前视野。</small>`}
    ${
      row &&
      h`<details><summary>原始数值</summary>${String(row.value)} ${def.unit}</details>
    ${doclink(row, '查看统计序列与出处', { y: year }, 'button primary')}`
    }
    ${btn('atlasCompare', compare.has(code) ? '移出对照' : '加入对照', code)}
    ${
      compare.size > 0 &&
      h`<div class="region-comparison">${[...compare].map((c) => h`<div class="row">${name(c)}<span class="push">${values(c)}</span>${btn('atlasCompare', icon('close'), c, 'plain small', '移除' + name(c))}</div>`)}
    ${link('stats', '比较各年数据', { mode: 'table', regions: [...compare].join(','), metric: key, source })}</div>`
    }
    </div>`
  }
  function mount() {
    set(
      '#timeline',
      h`<div class="row stat-header">${btn('atlasPanel', h`${def.label} ${icon('down')}`, 'metric', 'plain')}<small id="stat-count"></small></div>
      <div class="ramp-key"><span>低</span>${ramp.map((_, i) => h`<i class="tone-${i}"></i>`)}<span>高</span><span>${unit} · 灰色为无值</span></div>
      ${
        years.length > 0 &&
        h`<div class="row scrubber">${years.length > 1 && btn('atlasPlay', '▶', '', 'plain', '播放年份')}
      <input id="atlas-year" type="range" min="0" step="1" max="${years.length - 1}" data-input="scrubYear" aria-label="选择地图年份">
      <strong id="year-label"></strong></div>`
      }`,
    )
    $('#timeline').hidden = false
    update()
  }
  return {
    mount,
    values,
    choices,
    card,
    stop,
    choose(y) {
      stop()
      year = +y
      update()
    },
    scrub(i) {
      stop()
      year = years[i]
      update()
    },
    toggle(code) {
      if (compare.has(code)) compare.delete(code)
      else compare.add(code)
      update()
    },
    play() {
      if (timer) return stop()
      const play = $('[data-action=atlasPlay]')
      play.textContent = 'Ⅱ'
      play.title = '暂停'
      play.setAttribute('aria-label', '暂停')
      const step = () => {
        year = years[(years.indexOf(year) + 1) % years.length]
        update()
      }
      step()
      timer = setInterval(step, 1450)
    },
  }
}

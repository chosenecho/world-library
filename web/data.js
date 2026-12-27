import { h, get, fmt, empty, kv, ext, badge } from './ui.js'

export const meta = { metrics: [], regions: {}, years: [], defs: {} }
export async function loadMeta() {
  const data = await get('meta')
  Object.assign(meta, data, { defs: Object.fromEntries(data.metrics.map((d) => [d.id, d])) })
}
export const name = (code) => (Object.hasOwn(meta.regions, code) ? meta.regions[code] : code)
export const metric = (code) =>
  Object.hasOwn(meta.defs, code) ? meta.defs[code] : { label: code, id: code, unit: '' }
export const domains = [
  '馆内加工',
  '自然地理与环境',
  '人口与社会',
  '铁路运输',
  '道路与交通',
  '海运与港口',
  '民用航空',
  '能源与资源',
  '工业与制造业',
  '农业与粮食',
  '贸易与服务',
  '国民经济',
  '科技与教育',
  '公共事务',
  '医疗与公共健康',
  '国际发展',
]
export const themes = [
  {
    id: 'industry',
    name: '世界制造业',
    en: 'World Manufacturing',
    group: '经济与产业',
    desc: '从产业规模、经济比重到技术结构，比较不同经济体的制造业。',
    metrics: ['NV.IND.MANF.CD', 'NV.IND.MANF.ZS', 'NV.IND.MANF.KD.ZG', 'NV.MNF.TECH.ZS.UN'],
  },
  {
    id: 'population',
    name: '全球人口变化',
    en: 'Population Change',
    group: '人口与社会',
    desc: '从人口总量、增长和年龄结构到城市化，了解人口变化。',
    metrics: ['SP.POP.TOTL', 'SP.POP.GROW', 'SP.POP.65UP.TO.ZS', 'SP.URB.TOTL.IN.ZS'],
  },
  {
    id: 'forest',
    name: '森林与土地',
    en: 'Forests and Land',
    group: '生态环境',
    desc: '将森林面积与覆盖比例放在一起，比较各地区的土地利用。',
    metrics: ['AG.LND.FRST.ZS', 'AG.LND.FRST.K2', 'AG.LND.ARBL.ZS', 'AG.LND.TOTL.K2'],
  },
  {
    id: 'airport',
    name: '世界主要机场',
    en: 'Airports of the World',
    group: '交通与基础设施',
    desc: '从机场档案、坐标和遥感场景目录，查找全球航空设施。',
    metrics: [],
  },
]
export function theme(id) {
  return themes.find((t) => t.id === id) || themes[0]
}
export function shownUnit(unit) {
  return unit === '当年美元' ? '亿美元' : unit
}
export const scaled = (n, unit) => (n == null ? null : unit === '当年美元' ? +n / 1e8 : +n)
export function value(n, unit, digits = 2) {
  const v = scaled(n, unit)
  if (v != null && v !== 0 && Math.abs(v) < 0.005) return v.toPrecision(4)
  return fmt(v, unit === '人' && Number.isInteger(v) ? 0 : digits)
}
export const types = {
  legacy: '历史沿用值',
  official_estimate: '官方估算',
  official_annual: '官方年度值',
  official_provisional: '官方暂定值',
  official_imputed: '官方补值',
  reviewed: '馆内核对值',
  statistical_model_estimate: '统计模型估算',
  derived_model_estimate: '衍生模型估算',
  third_party_estimate: '第三方估算',
  official_model_estimate: '官方模型估算',
  third_party_model_estimate: '第三方模型估算',
  derived_official_estimate: '依据官方数据估算',
  derived_from_official: '据官方数据计算',
  official_annual_legacy: '官方年度沿用值',
  official_derived_model_estimate: '官方衍生模型估算',
  official_annual_provisional: '官方年度暂定值',
  official_annual_derived: '官方年度衍生值',
  official_ilo_modelled_estimate: '国际劳工组织模型估算',
  derived_official_statistic: '官方衍生统计值',
}
export const flag = (k) =>
  badge(
    types[k] || k || '未标注',
    k === 'legacy' || String(k).includes('estimate') ? 'warn' : 'blue',
  )
export function definition(d) {
  if (!d) return empty('没有指标定义')
  return h`<div class="stack"><div><h3>${d.label}</h3><p class="muted">${d.en}</p></div>${kv([
    ['指标代码', d.id],
    ['原始单位', d.unit],
    ['主来源', d.source],
    ['来源版本', d.release],
    ['提供机构', d.provider],
    ['统计范围', d.description],
    ['许可', d.terms],
    ['来源文件', d.file],
    ['文件摘要', d.sha],
  ])}
  <div class="row">${ext(d.doc, '指标说明')}${ext(d.url, '来源数据')}${ext(d.terms_url, '许可原文')}</div></div>`
}
export const colors = [
  '#146854',
  '#b07930',
  '#427ca3',
  '#85598a',
  '#6c7a32',
  '#bd5644',
  '#23646c',
  '#3f3d78',
]
export const byCode = (list, fn) =>
  Array.from(new Set(list.map(fn))).sort((a, b) => String(a).localeCompare(String(b), 'zh'))
export function chart(series, { unit = '', bar = false, year, caption = '年度变化', target } = {}) {
  // A null observation opens a gap in the line. Different sources are separate paths.
  const rows = series
    .flatMap((s) => s.rows)
    .filter((r) => r.value != null && Number.isFinite(+r.value))
  if (!rows.length) return empty('当前条件下没有可绘制的观测值')
  const first = Math.min(...rows.map((r) => r.year)),
    last = Math.max(...rows.map((r) => r.year))
  const span = last - first
  const years =
    span < 120 ? Array.from({ length: span + 1 }, (_, i) => first + i) : byCode(rows, (r) => r.year)
  const vals = rows.map((r) => scaled(r.value, unit))
  const min = Math.min(...vals),
    max = Math.max(...vals),
    pad = (max - min || Math.abs(max) || 1) * 0.11
  const bot = bar ? Math.min(min, 0) : min - pad,
    top = bar ? Math.max(max, 0) || 1 : max + pad
  const x = (y) => (years.length === 1 ? 362 : 95 + years.indexOf(y) * (530 / (years.length - 1)))
  const y = (v) => 213 - ((v - bot) / (top - bot)) * 184
  const width = Math.min(36, 430 / years.length) / series.length
  return h`<figure class="stack tight"><figcaption class="row">${series.map((s, i) => h`<span><svg width="22" height="10" aria-hidden="true"><path d="M1 6H20" stroke="${colors[i % 8]}" stroke-width="3"/></svg> ${s.label}</span>`)}<span class="push muted">${shownUnit(unit)}</span></figcaption>
  <svg viewBox="0 0 660 255" role="group" aria-label="${caption}" class="chart">
  ${Array.from({ length: 5 }, (_, i) => h`<line x1="82" y1="${29 + i * 46}" x2="645" y2="${29 + i * 46}"/><text x="74" y="${34 + i * 46}" text-anchor="end">${Math.abs(top) > 999999 ? Number(top - ((top - bot) * i) / 4).toExponential(2) : fmt(top - ((top - bot) * i) / 4)}</text>`)}
  ${years.map((yr, i) => i % Math.ceil(years.length / 8) === 0 && h`<text x="${x(yr)}" y="240" text-anchor="middle">${yr}</text>`)}
  ${series.map((s, i) => {
    const color = colors[i % 8],
      data = new Map(s.rows.filter((r) => r.value != null).map((r) => [r.year, r]))
    let path = '',
      move = true
    const points = years.map((yr) => {
      const r = data.get(yr)
      if (!r) {
        move = true
        return ''
      }
      const a = x(yr),
        b = y(scaled(r.value, unit))
      path += (move ? 'M' : 'L') + a + ' ' + b
      move = false
      const point = h`<title>${s.label} · ${yr} 年 · ${r.value} ${unit}</title>${bar ? h`<rect x="${a + (i - series.length / 2) * width}" y="${Math.min(y(0), b)}" width="${width * 0.9}" height="${Math.abs(y(0) - b)}" fill="${color}"/>` : h`<circle cx="${a}" cy="${b}" r="${year == yr ? 6 : 4}" stroke="${color}" stroke-width="2" fill="${year == yr ? '#e3b366' : '#fff'}"/>`}`
      return target
        ? h`<a href="${target(r)}" data-route aria-label="${s.label} ${yr} 年 ${r.value}">${point}</a>`
        : h`<g>${point}</g>`
    })
    return h`${!bar && h`<path d="${path}" fill="none" stroke="${color}" stroke-width="2.4"/>`}${points}`
  })}
  </svg></figure>`
}

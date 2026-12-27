import {
  h,
  $,
  $$,
  set,
  link,
  btn,
  actions,
  changes,
  forms,
  table,
  select,
  field,
  tick,
  badge,
  ctx,
  go,
  toast,
  empty,
  shorten,
  dialog,
  kv,
  post,
  request,
  date,
  bytes,
  area,
  refresh,
  hide,
  run,
  formValues,
  csv,
  opts,
} from '/web/ui.js'
import { meta, name } from '/web/data.js'
import {
  db,
  getTask,
  getSource,
  src,
  latest,
  info,
  mapping,
  taskName,
  complete,
  note,
  writeNote,
  accessLabel,
  decisionLabel,
  methods,
  reviewed,
  taskMatches,
  sourceLink,
  taskLink,
  recordLink,
  workLink,
  title,
  tabs,
  quick,
  sourceFilter,
  tools,
  section,
  paged,
  noItems,
  listRow,
  statsLine,
  newTask,
  focusBtn,
  invalidate,
} from './core.js'

const views = [
  ['jobs', '加工任务', 'list'],
  ['proof', '原件对照', 'book'],
  ['normalize', '数据标准化', 'table'],
  ['templates', '加工模板', 'layers'],
]
let current,
  previewUrl,
  rawText = '',
  normalized
const drafts = (t) => note('task', t.id)?.data
const currentDraft = (t) => {
  const d = drafts(t)
  return d && d.base === (latest(t.id)?.id ?? null) ? d : null
}
// Unsubmitted changes stay in memory only, tied to the exact revision that was opened.
const unsaved = new Map()
let baseline, openVersion
const versionOf = (t) => [t.id, latest(t.id)?.id, note('task', t.id)?.id].join('/')
const local = (t) => unsaved.get(versionOf(t))
const mappingFor = (t) => {
  const draft = local(t) || currentDraft(t)
  return draft ? draft.mapping : mapping(latest(t.id)?.id)
}
const draftContent = (p, submitted = false) => ({
  base: p.previous,
  values: {
    ...p.metadata,
    authorized: false,
    title: p.title,
    locator: p.locator,
    note: p.note,
    decision: p.decision,
  },
  mapping: p.mapping,
  submitted,
})
const dirty = () => editor() && baseline && JSON.stringify(formValues(editor())) !== baseline
function rememberEdit() {
  if (dirty()) unsaved.set(openVersion, draftContent(payload()))
  baseline = null
}
function discardEdit() {
  unsaved.delete(openVersion)
  baseline = null
}
window.addEventListener('beforeunload', (e) => {
  if (dirty() || unsaved.size) {
    e.preventDefault()
    e.returnValue = true
  }
})
const noTasks = () =>
  empty('暂无待加工的馆藏', '可上传资料、登记书目，或等待采集完成。', [
    btn('upload', '导入资料', '', 'primary'),
    btn('book', '登记书目'),
  ])
const templateList = () => db.notes.filter((x) => x.scope === 'template' && x.data.mapping)
function jobs(q) {
  const list = complete().filter((t) => (!q.source || q.source == t.source) && taskMatches(t, q.q))
  const state = (t) =>
    local(t)
      ? 'editing'
      : currentDraft(t)?.submitted
        ? 'submitted'
        : currentDraft(t)
          ? 'editing'
          : latest(t.id)?.decision || 'pending'
  const rows = list.filter((t) => !q.state || state(t) === q.state)
  const stats = [
    ['全部任务', list.length, 'layers'],
    ['待加工', list.filter((t) => state(t) === 'pending').length, 'edit', 'warn'],
    ['已提交复核', list.filter((t) => state(t) === 'submitted').length, 'shield', 'blue'],
    ['已核对', list.filter((t) => state(t) === 'checked').length, 'check'],
    ['有冲突', list.filter((t) => state(t) === 'conflict').length, 'bell', 'bad'],
  ]
  return h`${statsLine(stats)}<div class="panel stack">
 ${tabs(
   [
     ['', '全部'],
     ['pending', '待加工'],
     ['editing', '加工中'],
     ['submitted', '待复核'],
     ['conflict', '有冲突'],
     ['rejected', '已退回'],
     ['checked', '已核对'],
   ],
   q.state || '',
   'state',
   { mode: 'jobs', source: q.source },
 )}
 <div class="row">${quick('q', '检索资料、来源或编号')}${sourceFilter(q)}${link('quality', '进入复核队列', { mode: 'queue' }, 'push')}</div>
 ${
   !complete().length
     ? noTasks()
     : rows.length
       ? paged(rows, (items) =>
           table(
             ['资料名称', '来源', '获取方式', '处理状态', '入馆时间', '操作'],
             items.map((t) => [
               h`${recordLink(t, shorten(taskName(t), 60))}<small>　WL-${t.id}</small>`,
               sourceLink(t.source),
               methods[t.kind],
               local(t)
                 ? badge('未保存', 'warn')
                 : currentDraft(t)
                   ? badge(currentDraft(t).submitted ? '待复核' : '加工中', 'blue')
                   : reviewed(t),
               date(t.finished),
               h`<div class="row">${workLink(t, '原件对照', 'proof', 'button small')}${workLink(t, '标准化', 'normalize', 'button small')}</div>`,
             ]),
           ),
         )
       : noItems()
 }</div>`
}
async function preview(t, node) {
  if (t.kind === 'catalog') {
    set(
      node,
      h`<div class="paper stack"><h2>${t.target}</h2><p>书目登记，仅有目录。</p>${kv([
        ['来源', src(t.source)],
        ['使用范围', t.terms],
      ])}</div>`,
    )
    return
  }
  try {
    const r = await request('/original/' + t.id)
    if (!node.isConnected) return
    const blob = await r.blob()
    if (!node.isConnected) return
    const suffix = t.target.split('?')[0].split('.').pop().toLowerCase()
    if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(suffix)) {
      previewUrl = URL.createObjectURL(
        blob.slice(0, blob.size, 'image/' + (suffix === 'jpg' ? 'jpeg' : suffix)),
      )
      set(node, h`<img class="original-image" src="${previewUrl}" alt="馆藏原件">`)
    } else {
      const raw = await blob.slice(0, 250000).arrayBuffer()
      if (!node.isConnected) return
      if (suffix === 'pdf' || new Uint8Array(raw).includes(0))
        return set(
          node,
          empty(
            '原件已通过摘要校验',
            '该格式请下载后在本机核对。',
            btn('original', '下载原件', t.id),
          ),
        )
      try {
        rawText = new TextDecoder('utf-8', { fatal: true }).decode(raw)
      } catch {
        rawText = new TextDecoder('gb18030').decode(raw)
      }
      set(
        node,
        h`<div class="row">${btn('useText', '填入正文', '', 'small')}${btn('useCSV', '填入表格', '', 'small')}${blob.size > 250000 && badge('预览前 250 KB', 'warn')}</div><pre class="paper" id="sample">${rawText}</pre>`,
      )
    }
  } catch (e) {
    set(node, h`<p class="note warn">${e.message}</p>`)
  }
}
const editor = () => $('#reviewForm')
function showTab(key) {
  $$('#reviewForm [data-pane]').forEach((el) => (el.hidden = el.dataset.pane !== key))
  $$('[data-action=editorTab]').forEach((el) =>
    el.classList.toggle('active', el.dataset.value === key),
  )
}
actions.editorTab = showTab
function fillText(key) {
  const t = editor().elements[key]
  if (!rawText) throw new Error('没有可读取的内容')
  if (rawText.length > 100000 || current.total > 250000)
    throw new Error('请选取所需部分，整份文字超出字段上限')
  const paste = () => {
    t.value = rawText
    showTab(key)
  }
  if (t.value && t.value !== rawText) {
    dialog(
      '替换当前编辑内容',
      h`<div class="stack"><p>将以原件预览内容替换当前字段，尚未保存的编辑会丢失。</p>${btn('confirmPaste', '确认替换', key, 'primary')}</div>`,
    )
  } else paste()
}
actions.confirmPaste = (key) => {
  editor().elements[key].value = rawText
  showTab(key)
  hide()
}
actions.useText = () => fillText('text')
actions.useCSV = () => fillText('table')
actions.inspectTable = async () => {
  const grid = await post('table', { table: editor().elements.table.value })
  if (!grid.length) throw new Error('请先填写表格')
  const head = grid[0]
  dialog(
    '校对表格',
    h`<div class="stack"><p>点击单元格修改，保存后回填 CSV。共 ${grid.length - 1} 行，编辑前 100 行。</p>
 ${table(
   ['行号', ...head],
   grid
     .slice(1, 101)
     .map((row, i) => [
       i + 2,
       ...row.map(
         (x, j) =>
           h`<input aria-label="第 ${i + 2} 行 ${head[j]}" data-row="${i + 1}" data-col="${j}" value="${x}">`,
       ),
     ]),
   'dense edit-grid',
 )}
 ${btn('applyTable', '保存校对结果', '', 'primary')}</div>`,
    'large',
  )
  actions.applyTable = () => {
    $$('dialog input[data-row]').forEach(
      (el) => (grid[+el.dataset.row][+el.dataset.col] = el.value),
    )
    editor().elements.table.value = grid
      .map((row) =>
        row.map((x) => (/[,"\n\r]/.test(x) ? '"' + x.replaceAll('"', '""') + '"' : x)).join(','),
      )
      .join('\n')
    resetPreview()
    hide()
  }
}
actions.exportCSV = async () => {
  const grid = await post('table', { table: editor().elements.table.value })
  if (!grid.length) throw new Error('请先填写表格')
  csv(taskName(current), grid)
}

function mappingFields(m = {}) {
  const current = meta.defs[m.metric]
  const templates = templateList()
  const columns = ['region', 'year', 'value']
  return h`<div class="stack" id="mapping"><div class="row between">
 <h3>字段映射</h3>${templates.length ? select('template', '复用模板', [['', '选择加工模板'], ...templates.map((r) => [r.item, r.item])], '', 'template') : ''}</div>
 <div class="two">${field('metric', '指标代码', m.metric, '已有代码或新代码')}
 <label>指标名称<input name="label" value="${m.label || current?.label}" placeholder="如 制造业增加值"></label></div>
 <datalist id="codes">${meta.metrics.map((x) => h`<option value="${x.id}">${x.label}</option>`)}</datalist>
 <div class="two">${field('unit', '目标单位', m.unit || current?.unit, '如 当年美元')}${field('originalUnit', '原始单位', m.originalUnit, '默认同目标单位')}
 ${field('scale', '换算倍数', m.scale || '1')}${field('conversion', '换算依据', m.conversion, '如 亿美元 × 10⁸')}</div>
 ${tick('wide', '宽表展开，年份为列名', m.wide)}
 ${tick('thousands', '将数字中的英文逗号视作千位分隔符', m.thousands)}
 <div class="row between"><strong>数据列</strong>${btn('loadColumns', '读取表头', '', 'small')}</div>
 <div class="three">${columns.map((k, i) => h`<label>${['地区列', '年份列', '数值列'][i]}<input name="${'col_' + k}" list="heads" value="${m[k]}" placeholder="原表列名"></label>`)}</div>
 <datalist id="heads"></datalist>
 ${area('areaAliases', '地区名称对照', m.aliases, 2, '每行一组，例如 Republic of Korea=KOR')}
 <p class="hint">已登记中文地区名会自动匹配。其他原名按对照转换，未匹配的名称保留原值。</p>
 <div class="row">${btn('template', '保存为模板')}${btn('normalize', '执行标准化预览', '', 'primary push')}</div>
 </div>`
}
function readMapping(form = editor()) {
  const v = formValues(form)
  return {
    metric: v.metric?.trim(),
    label: v.label?.trim(),
    unit: v.unit?.trim(),
    originalUnit: v.originalUnit?.trim(),
    scale: v.scale || '1',
    conversion: v.conversion,
    aliases: v.areaAliases,
    wide: !!v.wide,
    thousands: !!v.thousands,
    region: v.col_region,
    year: v.col_year,
    value: v.col_value,
  }
}
function applyMapper() {
  const form = editor(),
    el = form.elements.metric
  el.setAttribute('list', 'codes')
  el.onchange = () => {
    const def = meta.defs[el.value]
    if (def) {
      form.elements.label.value = def.label
      form.elements.unit.value = def.unit
    }
  }
  const wide = form.elements.wide
  wide.onchange = () => {
    for (const k of ['col_year', 'col_value'])
      form.elements[k].closest('label').hidden = wide.checked
  }
  wide.onchange()
}
changes.template = (id) => {
  const m = templateList().find((x) => x.item === id)?.data.mapping
  if (!m) return
  $('#mapping').outerHTML = String(mappingFields(m))
  applyMapper()
  resetPreview()
  toast('已套用模板，请检查列名与单位')
}
actions.loadColumns = async () => {
  const grid = await post('table', { table: editor().elements.table.value })
  if (!grid.length) throw new Error('请先填入 CSV 数据')
  const head = grid[0]
  set('#heads', opts(head))
  const v = editor().elements
  const match = (re) => head.find((c) => re.test(c)) || ''
  v.col_region.value = match(/地区|代码|country code|region|entity|iso3/i) || head[0]
  v.col_year.value = match(/年(份|度)?$|^year$/i)
  v.col_value.value = match(/数值|^value$/i)
  v.wide.checked = !v.col_year.value && head.some((x) => /^\d{4}$/.test(x))
  v.wide.onchange()
  resetPreview()
  toast('已读取 ' + head.length + ' 列，请确认映射')
}
actions.template = () => {
  const m = readMapping()
  if (!m.metric || !m.unit || !m.region) throw new Error('请先填写指标、目标单位及地区列')
  dialog(
    '保存加工模板',
    h`<form data-form="template" class="stack">${field('title', '模板名称', m.label || m.metric, '', true)}
 <p class="hint">保存列映射、地区对照和换算规则。同名模板会产生新版本。</p><button class="primary">保存</button></form>`,
  )
}
forms.template = async ({ title }) => {
  const mapping = readMapping()
  const id = await writeNote('template', title.trim(), { mapping })
  db.notes.unshift({ id, item: title.trim(), scope: 'template', data: { mapping } })
  hide()
  toast('模板已保存')
}
function normalizedGrid(data) {
  const { rows, missing, errors, errorCount } = data
  return h`<div class="stack"><div class="row">${badge(rows.length + ' 个候选值')}${badge(missing + ' 项缺失', 'warn')}${badge(errorCount + ' 个错误', errorCount ? 'bad' : '')}
 ${rows.length > 0 && btn('exportNormalized', '导出 CSV', '', 'small push')}</div>
 ${errors.length > 0 && h`<p class="note warn pre">${errors.join('\n')}</p>`}
 ${rows.length > 0 && h`<div><strong>${rows[0].label || rows[0].metric}</strong>　<small>${rows[0].metric}</small></div>`}
 <p class="hint">预览前 100 个候选。复核通过后，全部有效记录才会进入生产项目。</p>
 ${table(
   [
     '地区',
     '年份',
     h`原值<small>${rows[0]?.originalUnit}</small>`,
     h`换算结果<small>${rows[0]?.unit}</small>`,
     '原表定位',
   ],
   rows.slice(0, 100).map((r) => [name(r.region), r.year, r.original, r.value, r.position]),
   'dense',
 )}</div>`
}
function resetPreview() {
  normalized = null
  if ($('#normalized'))
    set('#normalized', h`<p class="note">请重新执行标准化预览，核对最新字段与数值。</p>`)
}
async function normalize() {
  const form = editor(),
    fingerprint = () =>
      JSON.stringify({ table: form.elements.table.value, mapping: readMapping(form) })
  const source = fingerprint()
  const data = await post('normalize', JSON.parse(source))
  if (form !== editor() || source !== fingerprint()) throw new Error('表格或映射已变动，请重新预览')
  normalized = data.rows
  set('#normalized', normalizedGrid(data))
  return data
}
actions.normalize = normalize
actions.exportNormalized = () =>
  csv('标准化结果', [
    ['地区', '指标', '年份', '原值', '原单位', '数值', '单位', '换算依据', '原始定位'],
    ...normalized.map((x) => [
      x.region,
      x.metric,
      x.year,
      x.original,
      x.originalUnit,
      x.value,
      x.unit,
      x.conversion,
      x.position,
    ]),
  ])
function valuesFor(t) {
  const r = latest(t.id),
    d = info(r?.id),
    draft = local(t) || currentDraft(t)
  return (
    draft?.values || {
      title: r?.title || t.target.slice(0, 300),
      locator: r?.locator || '',
      note: '',
      decision: 'checked',
      ...d,
      access: d.access || 'catalog',
    }
  )
}
function reviewInputs(v, t) {
  return h`<div class="stack tight"><h3>编目与引用</h3>${field('title', '资料题名', v.title, '资料的正式名称', true)}
 <div class="two">${field('region', '国家或地区', v.region)}${field('topic', '资料主题', v.topic)}
 ${field('kind', '资料类型', v.kind, '如 统计年鉴、对象、地图')}${field('year', '描述年度', v.year, '', false, 'number')}
 ${field('issued', '出版年度', v.issued, '', false, 'number')}${field('record', '更正已有编号', v.record, '如 WL-1，新增留空')}</div>
 ${field('locator', '原始定位', v.locator, '卷次、页码、表号或来源位置')}
 <details><summary>别名、对象与空间位置</summary><div class="stack tight top">
 ${field('aliases', '别名与原名', v.aliases)}${field('objects', '关联对象', v.objects, '多个名称用逗号分隔')}
 <div class="two">${field('lon', '经度', v.lon, '−180 至 180')}${field('lat', '纬度', v.lat, '−90 至 90')}</div></div></details>
 <hr><h3>开放范围与复核</h3><p class="hint">取得时条款　${t.terms}</p>
 ${t.terms !== getSource(t.source).terms && h`<div class="note warn">当前来源条款已变更　${getSource(t.source).terms}</div>`}
 <label>发布范围${select(
   'access',
   '发布范围',
   Object.entries(accessLabel).filter(
     ([k]) => k !== 'none' && (k === 'catalog' || t.kind !== 'catalog'),
   ),
   v.access,
 )}</label>
 ${t.kind !== 'catalog' && tick('authorized', '已核实相应内容的分发权限', false)}
 ${field('note', '复核意见', v.note, '填写核对结果或退回原因')}
 <label>复核结论${select('decision', '复核结论', Object.entries(decisionLabel), v.decision || 'checked')}</label>
 </div>`
}

function editorPage(t, q) {
  const v = valuesFor(t),
    m = mappingFor(t)
  const standard = q.mode === 'normalize'
  const history = db.reviews.filter((x) => x.task === t.id)
  const tabs = [
    ['text', '正文校对'],
    ['table', '表格提取'],
    ['meta', '编目与复核'],
  ]
  return h`<div class="row">${link('process', '‹ 加工任务')}${badge('WL-' + t.id, 'gray')}<strong class="grow">${taskName(t)}</strong>${reviewed(t)}
 ${sourceLink(t.source)}${recordLink(t)}</div>
 ${local(t) && h`<div class="note warn row">已恢复本标签页内未保存的加工内容。请保存草稿后再关闭页面。${btn('discardEdit', '放弃修改', t.id, 'small push')}</div>`}
 <form id="reviewForm" data-form="review" class="panel stack">
 <div class="row between"><div class="tabs">${tabs.map(([k, text]) => btn('editorTab', text, k))}</div>
 <div class="row">${btn('saveDraft', '保存草稿')}${btn('saveDraft', standard ? '返回原件对照' : '转入标准化', standard ? 'proof' : 'normalize')}
 ${btn('saveDraft', '提交复核', 'submit')}<button class="primary" type="submit">保存复核结论</button></div></div>
 <div class="proof-grid">
 ${
   !standard
     ? h`<div class="stack"><div class="row between"><h3>原件对照</h3>${t.kind !== 'catalog' && btn('original', '下载原件', t.id, 'small')}</div>
 <div id="raw" class="raw stack tight">正在核验原件…</div>
 ${kv([
   ['采集任务', taskLink(t, 'CL-' + t.id)],
   ['摘要', t.sha256],
   ['原件大小', bytes(t.total)],
 ])}</div>`
     : ''
 }
 <div class="stack edit-pane"><div data-pane="text" class="stack">${area('text', '校正文字', v.text, 18, '可粘贴已核对的文字。换页符分隔文本页。')}
 <div class="row">${btn('pageBreak', '插入换页符')}<small>每份记录最多 100,000 字</small></div></div>
 <div data-pane="table" class="stack"><div class="row between"><h3>原始表格</h3><div class="row">${btn('inspectTable', '单元格校对', '', 'small')}${btn('exportCSV', '导出 CSV', '', 'small')}</div></div>
 ${area('table', 'CSV · 第一行为唯一列名', v.table, standard ? 7 : 17, '地区,年份,数值')}
 ${standard ? h`<div id="normalized"><p class="note">先读取列名，再核对地区、目标单位及年份。标准化不会覆盖原始表格。</p></div>` : ''}</div>
 <div data-pane="meta">${reviewInputs(v, t)}</div>
 ${m && !standard && h`<div class="note">已关联指标　${m.metric}　·　${m.unit}。提交时将重新核对映射。${tick('removeMapping', '本次取消指标映射')}</div>`}</div>
 ${standard ? mappingFields(m || {}) : ''}</div>
 <details id="history"><summary>复核历史（${history.length}）</summary>${history.map((x) => h`<div class="list-row">${badge(decisionLabel[x.decision])}　${x.title} · ${x.locator}　${date(x.created)}<p>${x.note}</p></div>`)}</details>
 </form>`
}
actions.pageBreak = () => {
  const el = editor().elements.text
  el.setRangeText('\f', el.selectionStart, el.selectionEnd, 'end')
  el.focus()
}
function payload() {
  const v = formValues(editor())
  const metadata = Object.fromEntries(
    [
      'region',
      'topic',
      'kind',
      'year',
      'issued',
      'aliases',
      'record',
      'objects',
      'lon',
      'lat',
      'text',
      'table',
      'access',
    ].map((k) => [k, v[k] || '']),
  )
  metadata.authorized = !!v.authorized
  const mapped = ctx.q.mode === 'normalize' ? readMapping() : mappingFor(current)
  const configured =
    mapped && (mapped.metric || mapped.region || mapped.year || mapped.value || mapped.unit)
  return {
    task: current.id,
    title: v.title,
    previous: latest(current.id)?.id ?? null,
    locator: v.locator,
    note: v.note,
    decision: v.decision,
    metadata,
    mapping: v.removeMapping || !configured ? null : mapped,
  }
}
actions.discardEdit = () => {
  dialog(
    '放弃未保存的修改',
    h`<div class="stack"><p>将返回上一次保存的版本。</p>${btn('confirmDiscard', '确认放弃', '', 'danger')}</div>`,
  )
  actions.confirmDiscard = () => {
    discardEdit()
    return refresh()
  }
}
actions.saveDraft = async (next) => {
  const p = payload()
  if (next === 'submit') {
    if (!p.title.trim() || !p.locator.trim()) {
      showTab('meta')
      throw new Error('请填写资料题名和原始定位')
    }
    if (ctx.q.mode === 'normalize' && (await normalize()).errorCount)
      throw new Error('请先处理标准化错误')
  }
  const content = draftContent(p, next === 'submit')
  await writeNote('task', current.id, content)
  discardEdit()
  if (next === 'submit') await go('quality', { id: current.id })
  else if (next) await go('process', { id: current.id, mode: next })
  else await refresh()
  toast(next === 'submit' ? '已放入复核队列' : '已保存加工草稿')
}
forms.review = async () => {
  const data = payload()
  if (
    !data.locator.trim() ||
    !data.note.trim() ||
    !data.title.trim() ||
    (data.metadata.access !== 'catalog' && !data.metadata.authorized)
  ) {
    showTab('meta')
    throw new Error('请核对题名、原始定位、复核意见与分发授权')
  }
  if (data.mapping && ctx.q.mode === 'normalize' && data.decision === 'checked') {
    const result = await normalize()
    if (result.errorCount) {
      showTab('table')
      throw new Error('请先处理标准化错误')
    }
  }
  dialog(
    '确认复核结论',
    h`<div class="stack">${kv([
      ['资料名称', data.title],
      ['定位', data.locator],
      ['复核意见', data.note],
      ['开放范围', accessLabel[data.metadata.access]],
      ['结论', decisionLabel[data.decision]],
      ['指标', data.mapping?.metric],
    ])}
 <p class="note">保存会新增复核版本。读者端内容须另行预览并确认发布。</p>
 ${btn('confirmReview', '确认保存复核', '', 'primary')}</div>`,
  )
  actions.confirmReview = async () => {
    const rid = await post('review', data)
    discardEdit()
    invalidate()
    await go('holdings', { mode: 'record', id: data.task, rid, tab: 'output' })
    toast('已保存复核版本 #' + rid)
  }
}
export function processPage(q) {
  current = q.id ? getTask(q.id) : complete()[0]
  rawText = ''
  normalized = null
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl)
    previewUrl = null
  }
  const mode = q.mode || 'jobs'
  const name =
    { jobs: '资料加工', proof: '原件对照加工台', normalize: '数据标准化', templates: '加工模板' }[
      mode
    ] || '资料加工'
  const editing = ['proof', 'normalize'].includes(mode)
  let body
  if (mode === 'jobs') body = jobs(q)
  else if (mode === 'templates')
    body = h`<div class="panel stack">${section('字段映射与换算模板')}
 ${templateList().length ? templateList().map((r) => listRow(r.item, link('process', '在标准化中使用', { mode: 'normalize', template: r.item }, 'button small'), r.data.mapping.metric + ' · ' + r.data.mapping.unit + ' · ' + date(r.created))) : empty('还没有加工模板', '在数据标准化页确认列名与换算规则后，可保存为模板。')}</div>`
  else body = current?.state === 'draft' ? editorPage(current, q) : noTasks()
  return {
    title: name,
    body: h`${title(name, [editing ? focusBtn() : newTask(), link('holdings', '馆藏中心', {}, 'button')])}
 <div class="row between">${tabs(views, mode, 'mode', { id: q.id })}${tools([
   ['production', '数据生产', 'layers'],
   ['quality', '审核队列', 'shield'],
 ])}</div>${body}`,
    mount() {
      if (!editor()) return
      openVersion = versionOf(current)
      baseline = JSON.stringify(formValues(editor()))
      ctx.beforeLeave = rememberEdit
      showTab(q.tab || (mode === 'normalize' ? 'table' : 'meta'))
      if (mode === 'normalize') {
        editor().addEventListener('input', (e) => {
          if (e.target.name === 'table' || e.target.closest('#mapping')) resetPreview()
        })
        applyMapper()
        if (q.template) changes.template(q.template)
      } else run(() => preview(current, $('#raw')))
    },
  }
}

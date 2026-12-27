import {
  h,
  $,
  $$,
  set,
  link,
  btn,
  label,
  actions,
  changes,
  forms,
  fmt,
  table,
  select,
  field,
  tick,
  badge,
  ctx,
  go,
  toast,
  empty,
  params,
  dialog,
  kv,
  get,
  post,
  request,
  url,
  saveFile,
  pager,
  date,
  bytes,
  area,
  copy,
  refresh,
} from '/web/ui.js'
import { name, chart, byCode } from '/web/data.js'
import {
  filters,
  tabs,
  doclink,
  pref,
  pick,
  picked,
  folders,
  changePicked,
  sourceName,
  itemInfo,
  noData,
  remember,
  years,
  citation,
} from './core.js'
import { smallSearch } from './browse.js'

async function preview(id) {
  const { doc: d } = await get('detail', { id })
  return h`<div class="preview stack"><small>资料预览</small><h2>${d.title}</h2>${itemInfo(d)}
 ${d.definition ? chart([{ label: d.source, rows: d.observations.filter((r) => r.source === d.source) }], { unit: d.unit, target: (r) => url('detail', { id, y: r.year }) }) : h`<p class="prose">${d.text?.slice(0, 360) || d.properties?.detail || d.locator || d.topic}</p>`}
 ${doclink(d, '打开完整详情', {}, 'button primary')}
 <form data-form="memo" class="stack tight"><input type="hidden" name="id" value="${id}">${area('text', '个人备注', pref('memo:' + id) || '', 4, '记录用途或待核实问题')}<button>保存备注</button></form></div>`
}
export async function saved(q) {
  const f = getFolder()
  if (q.folder && !f)
    return {
      title: '资料夹不可用',
      body: empty('资料夹已移除或不在此浏览器中', '', link('mine', '打开我的资料库')),
    }
  const ids = f ? f.ids : picked()
  const records = await getItems(ids)
  const mode = q.mode || 'split'
  visible = records.filter(
    (d) =>
      (!q.kind || q.kind === d.kind) &&
      (!q.q ||
        (d.title + d.id + d.source + (pref('memo:' + d.id) || ''))
          .toLowerCase()
          .includes(q.q.toLowerCase())),
  )
  const a = (Number(q.page) || 0) * 30,
    items = visible.slice(a, a + 30),
    focus = items.find((d) => d.id === q.id) || items[0]
  const nameCell = (d) =>
    h`<div class="row">${tick('record', '', false, d.id)}${mode === 'table' ? doclink(d) : link('saved', d.title, { ...q, id: d.id }, 'grow')}</div>`
  const content =
    mode === 'table'
      ? table(
          ['资料名称', '类型', '地区', '年代', '来源', '操作'],
          items.map((d) => [
            nameCell(d),
            d.kind,
            name(d.region),
            years(d),
            sourceName(d.source),
            btn('removeSelected', '移除', d.id, 'plain small'),
          ]),
        )
      : items.map(
          (d) => h`<div class="record-strip stack tight ${d === focus ? 'active' : ''}">
 ${nameCell(d)}${itemInfo(d)}<div class="row">${doclink(d, '完整详情')}${btn('removeSelected', '移除', d.id, 'plain small push')}</div></div>`,
        )
  const body = h`<div class="row between page-head"><div><h1>${f ? f.name : '已选资料'}</h1><p class="lead">${fmt(records.length)} 条可用资料 · ${byCode(records, (d) => d.kind).length} 种类型</p></div>
 ${tabs(
   'saved',
   [
     ['list', '清单', 'list'],
     ['split', '分栏', 'pane'],
     ['table', '表格', 'table'],
   ],
   mode,
   'mode',
   q,
   'segments',
 )}
 <div class="row">${link('search', '继续查找', {}, 'button')}${records.length > 0 && btn('downloadSelected', label('download', '导出资料'), '', 'primary')}</div></div>
 <div class="with-side">${listNav(q)}<section class="stack">
 ${ids.length !== records.length && h`<p class="note warn">${ids.length - records.length} 条资料已撤回或不再可用，已从本次预览和下载中排除。</p>`}
 <div class="row">${f && btn('renameFolder', '重命名资料夹')}${(ids.length > 0 || f) && btn('forget', f ? '删除资料夹' : '清空已选', f ? 'folders' : 'picked', 'plain small danger push')}</div>
 ${
   records.length
     ? h`<div class="row between">${smallSearch('localSearch', q.q, '检索标题、编号或备注')}
 ${select('kind', '资料类型', [['', '全部类型'], ...byCode(records, (d) => d.kind)], q.kind, 'filter')}</div>
 <div class="row tools">${btn('checkPage', '勾选本页', '', 'small plain')}${btn('compareSelected', label('table', '制表'), '', 'small plain')}${btn('fileSelection', label('folder', '放入资料夹'), '', 'small plain')}${btn('batchCite', '复制引用', '', 'small plain')}${btn('removeSelected', '移除勾选', '', 'small plain danger')}${f && btn('addSelection', '加入已选', '', 'small plain')}</div>
 <p class="hint">未勾选时，导出、引用和归档使用全部筛选结果。</p>
 <div class="${mode === 'split' ? 'two' : ''}"><div>${items.length ? content : noData()}${pager(visible.length, 30, q.page)}</div>
 ${mode === 'split' && focus && (await preview(focus.id))}</div>`
     : empty(
         '这里还没有资料',
         '在检索结果或详情中点击“加入已选”，即可在此比较、归档和获取资料。',
         link('catalog', '浏览馆藏目录', {}, 'button primary'),
       )
 }</section></div>`
  return { title: '已选资料', body }
}
export async function mine(q) {
  const mode = q.mode || 'folders'
  const list = mode === 'folders' ? folders() : pref(mode) || []
  let content
  if (mode === 'folders') {
    content = h`<div class="row between space"><h2>资料夹</h2>${btn('newFolder', label('plus', '新建资料夹'))}</div>
   <div class="three">${link('saved', label('bookmark', '当前已选 · ' + picked().length), {}, 'panel')}${folders().map((f) => link('saved', label('folder', f.name + ' · ' + f.ids.length), { folder: f.id }, 'panel'))}</div>`
  } else if (['marks', 'recent'].includes(mode)) {
    const docs = await getItems(list.map((x) => x.id))
    content = list.map((x) => {
      const d = docs.find((d) => d.id === x.id)
      return h`<div class="row list-line">${d ? doclink(d, d.title, { p: x.p }) : '资料已不可用'} ${x.p && badge('第 ' + x.p + ' 页')}<small class="push">${date(x.when / 1000)}</small>${d && pick(d.id, true)}</div>`
    })
  } else if (['queries', 'tables'].includes(mode))
    content = list.map(
      ({ q, when }) =>
        h`<div class="row list-line">${link(mode === 'tables' ? 'stats' : 'search', Object.values(q).filter(Boolean).join(' · ') || '全库目录', q)}<small class="push">${date(when / 1000)}</small></div>`,
    )
  else content = []
  return {
    title: '我的资料库',
    body: h`<div class="page-head"><h1>我的资料库</h1><p class="lead">当前浏览器中的资料夹、浏览位置和检索记录</p></div>
 ${tabs(
   'mine',
   [
     ['folders', '资料夹', 'folder'],
     ['marks', '阅读书签', 'bookmark'],
     ['recent', '浏览历史', 'time'],
     ['queries', '保存的检索', 'search'],
     ['tables', '我的数据表', 'table'],
   ],
   mode,
 )}
 ${content}${mode !== 'folders' && (list.length ? h`<div class="row top">${btn('forget', '清空本页记录', mode, 'danger small')}</div>` : empty('尚无记录', '', link('home', '返回馆藏首页')))}
 <div class="note space">此处仅保留编号、浏览位置、查询条件及个人备注。清除网站数据或变更本地端口将影响记录的可用性。</div>`,
  }
}

let scope = {},
  serial = 0
export function exportDialog(query = {}) {
  scope = Object.fromEntries(
    Object.entries(filters(query))
      .filter(([k]) => k !== 'page')
      .map(([k, v]) => [k, k === 'ids' ? (Array.isArray(v) ? v : JSON.parse(v)) : String(v)]),
  )
  dialog(
    '获取资料包',
    h`<form data-form="download" class="stack">
 <p>范围　${scope.ids ? '指定的 ' + fmt(scope.ids.length) + ' 条资料' : Object.values(scope).join(' · ') || '全部馆藏'}</p>
 <label>导出内容${select(
   'mode',
   '导出内容',
   [
     ['catalog', '仅目录'],
     ['data', '目录与可用数据'],
     ['file', '目录与获授权的原件'],
   ],
   'catalog',
   'estimate',
 )}</label>
 <div id="estimate" class="stack tight" role="status"></div>
 <p class="hint">下载前会再次检查可用范围和版本。受限内容仍保留目录。大小为压缩前估算，最终大小以实际文件为准。</p>
 <button class="primary" disabled id="save">${label('download', '下载 ZIP')}</button></form>`,
  )
  return estimate('catalog')
}
async function estimate(mode) {
  const node = $('#estimate'),
    n = ++serial,
    button = $('#save')
  button.disabled = true
  set(node, '正在检查资料版本与授权范围…')
  const d = await post('preview', { ...scope, mode })
  if (n !== serial || !node.isConnected) return
  button.dataset.token = d.token
  button.disabled = !d.count
  set(
    node,
    h`${kv([
      ['目录', fmt(d.count) + ' 条'],
      ['数据或文件', fmt(d.files) + ' 项'],
      ['受限或无原件', fmt(d.restricted) + ' 项'],
      ['预计大小', bytes(d.size)],
    ])}
 ${d.blocked.length > 0 && h`<div class="note warn">以下资料仅含目录　${d.blocked.join('、')}${d.restricted > d.blocked.length ? ' 等' : ''}</div>`}
 ${d.available.length > 0 && h`<div class="note">可下载原件　${d.available.join('、')}</div>`}`,
  )
}
changes.estimate = estimate
forms.download = async ({ mode }, form) => {
  const token = $('#save', form).dataset.token
  const payload = { ...scope, mode, token }
  const query = params({ ...payload, ids: scope.ids ? JSON.stringify(scope.ids) : null })
  if (query.length < 35000) {
    const a = document.createElement('a')
    a.href = '/download?' + query
    a.download = 'library.zip'
    a.click()
    return
  }
  const r = await request('/download', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  saveFile('library.zip', await r.blob())
}
function listNav(q) {
  return h`<aside class="stack tight"><h3>我的资料</h3>${link('saved', h`${label('bookmark', '当前已选')}　${picked().length}`, {}, !q.folder ? 'active' : 'side-link')}
 ${link('mine', label('time', '最近查看'), { mode: 'recent' })}<hr><div class="row between"><h3>资料夹</h3>${btn('newFolder', label('plus', ''), '', 'plain', '新建资料夹')}</div>
 ${folders().map((f) => link('saved', label('folder', f.name + '　' + f.ids.length), { folder: f.id }, q.folder === f.id ? 'active' : 'side-link'))}
 <hr><p class="hint">资料夹、书签和备注保存在当前浏览器中。每次打开时重新核对资料是否可用。</p>${link('mine', '管理个人资料库')}</aside>`
}
const getItems = (ids) => (ids.length ? post('items', { ids }) : [])
const getFolder = () => folders().find((f) => f.id === ctx.q.folder)
function folderForm(ids = [], edit) {
  dialog(
    edit ? '重命名资料夹' : '新建资料夹',
    h`<form class="stack" data-form="folder">
 ${field('title', '资料夹名称', edit?.name, '例如 东亚工业', true)}
 <input type="hidden" name="ids" value="${JSON.stringify(ids)}"><input type="hidden" name="id" value="${edit?.id}">
 <button class="primary">保存资料夹</button></form>`,
  )
}
actions.newFolder = () => folderForm()
actions.renameFolder = () => folderForm([], getFolder())
forms.folder = ({ title, id, ids }) => {
  const a = folders()
  title = title.trim()
  if (!title || a.some((f) => f.name === title && f.id !== id))
    throw new Error('请使用不同的有效名称')
  const f = a.find((f) => f.id === id)
  if (f) f.name = title
  else a.push({ id: (id = crypto.randomUUID()), name: title, ids: JSON.parse(ids) })
  pref('folders', a)
  return go('saved', { folder: id })
}
let visible = []
const checked = () => $$('input[name=record]:checked').map((el) => el.value)
const selected = () => (checked().length ? checked() : visible.map((d) => d.id))
actions.checkPage = () => {
  const items = $$('input[name=record]')
  const all = items.every((x) => x.checked)
  items.forEach((x) => (x.checked = !all))
}
actions.fileSelection = () => {
  const ids = selected()
  if (!ids.length) throw new Error('还没有可归档的资料')
  if (!folders().length) return folderForm(ids)
  dialog(
    '放入资料夹',
    h`<div class="stack"><p>添加 ${ids.length} 条资料</p>${folders().map((f) => btn('fileTo', f.name, f.id))}${btn('newWithItems', '新建资料夹并放入', '', 'primary')}</div>`,
  )
}
actions.newWithItems = () => folderForm(selected())
actions.fileTo = (id) => {
  const a = folders(),
    folder = a.find((f) => f.id === id)
  folder.ids = [...new Set([...folder.ids, ...selected()])]
  pref('folders', a)
  toast('已放入 ' + folder.name)
  return refresh()
}
actions.removeSelected = (raw) => {
  const ids = raw ? [raw] : checked()
  if (!ids.length) throw new Error('请先勾选要移除的资料')
  const f = getFolder()
  if (f)
    pref(
      'folders',
      folders().map((x) =>
        x.id === f.id ? { ...x, ids: x.ids.filter((i) => !ids.includes(i)) } : x,
      ),
    )
  else changePicked(ids, false)
  return refresh()
}
actions.batchCite = () =>
  copy(
    visible
      .filter((d) => selected().includes(d.id))
      .map((d) => citation(d))
      .join('\n'),
  )
actions.downloadSelected = () => exportDialog({ ids: selected() })
actions.compareSelected = () => {
  const series = visible.filter((d) => d.metric && selected().includes(d.id))
  if (!series.length) throw new Error('请选择统计序列')
  const metrics = byCode(series, (d) => d.metric)
  if (metrics.length > 12) throw new Error('每次可比较 1 至 12 个指标')
  return go('stats', {
    mode: 'table',
    metric: metrics.join(','),
    regions: byCode(series, (d) => d.region).join(','),
  })
}
actions.addSelection = () => {
  changePicked(selected())
  toast('已放入当前已选')
}
actions.forget = (key) => {
  const labels = {
    folders: '删除此资料夹',
    picked: '清空已选资料',
    recent: '清空浏览历史',
    marks: '删除全部书签',
    tables: '清空制表条件',
    queries: '清空已保存检索',
    recentQueries: '清空最近检索',
    feedback: '清空反馈记录',
  }
  dialog(
    labels[key],
    h`<div class="stack"><p>只移除当前浏览器中的记录，馆藏原件与其他资料夹不受影响。</p>${btn('confirmedForget', '确认' + labels[key], key, 'danger')}</div>`,
  )
}
actions.confirmedForget = (k) => {
  if (k === 'folders') {
    pref(
      'folders',
      folders().filter((f) => f.id !== ctx.q.folder),
    )
    return go('saved')
  }
  pref(k, [])
  return refresh()
}
forms.memo = ({ id, text }) => {
  pref('memo:' + id, text.trim())
  toast('备注已保存在此浏览器')
}

export function help(q) {
  const mode = q.mode || 'guide'
  const guides = [
    [
      '如何查找资料？',
      '可按名称、别名、地点或关键词搜索。多个关键词用空格分隔，高级检索可以限定题名、年代及匹配方式。',
    ],
    [
      '统计数据怎样核实？',
      '从数据表点入年度记录，核对原始数值、单位、提供方与脚注。历史沿用值和模型估算均有独立标记。',
    ],
    [
      '地图与年代如何联动？',
      '打开空间记录，拖动框选，再指定起年、止年。跨日期变更线时勾选对应选项。简化地图用于查找资料，不适合测量。',
    ],
    [
      '怎样获得文件？',
      '将资料加入已选，选择导出目录、数据或授权原件。受限项只导出目录。目录文件 catalog.jsonl 每行描述一份资料。',
    ],
    [
      '阅读记录保存在哪里？',
      '个人资料夹、书签和备注保存在当前浏览器。原文按实时权限查询，撤回后无法再打开。',
    ],
  ]
  const feedback = pref('feedback') || []
  return {
    title: '帮助与反馈',
    body: h`<div class="page-head"><h1>帮助与反馈</h1></div>
 ${tabs(
   'help',
   [
     ['guide', '使用帮助', 'book'],
     ['cite', '引用与使用', 'copy'],
     ['feedback', '问题反馈', 'edit'],
   ],
   mode,
 )}
 ${
   mode === 'feedback'
     ? h`<div class="two space"><form class="stack" data-form="feedback"><h2>记录问题</h2>
 ${field('record', '资料编号', q.id, '可从详情页带入')}${field('locator', '引用位置', q.locator, '页码、列名或年份')}
 ${select('kind', '问题类型', ['资料内容', '数据错误', '来源与许可', '地图位置', '收录建议', '其他'])}
 ${area('message', '问题说明', '', 5, '请说明需要核对的内容和依据', true)}
 <p class="note">本机读者服务保持只读。保存后可将反馈文件交给维护者，在“质量与审核”中导入。</p><button class="primary">保存并下载反馈文件</button></form>
 <section><h2>本机反馈记录</h2>${feedback.map((f, i) => h`<div class="list-line"><small>${date(f.when / 1000)} · ${f.kind}</small><p>${f.message}</p>${btn('feedbackFile', '下载记录', i, 'plain small')}</div>`)}
 ${feedback.length ? btn('forget', '清空反馈记录', 'feedback', 'danger small') : '暂无记录'}</section></div>`
     : mode === 'cite'
       ? h`<section class="space stack"><h2>引用与定位</h2><p>建议保留提供机构、资料名称、描述年代、版本、原件位置、资料编号和原始链接。引用统计数据时请同时注明指标代码、单位和年份。</p><p class="note">每条资料的许可范围以其来源和版本说明为准。本地选集仅供本地研究，禁止公开整包分发。不得将估算、预报或沿用值标为实测。</p>${link('sources', '查看来源与数据集')}</section>`
       : guides.map(
           ([t, p]) =>
             h`<details class="list-line" open><summary>${t}</summary><p class="muted top">${p}</p></details>`,
         )
 }`,
  }
}
actions.feedbackFile = (i) =>
  saveFile('馆藏反馈.json', JSON.stringify(pref('feedback')[i], null, 2))
forms.feedback = async (v) => {
  if (!v.message.trim()) throw new Error('请填写问题说明')
  remember('feedback', { ...v, id: crypto.randomUUID(), when: Date.now() })
  actions.feedbackFile(0)
  await go('help', { mode: 'feedback' })
  toast('已保存至本机，尚未发送')
}

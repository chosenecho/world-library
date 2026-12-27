import {
  h,
  $,
  set,
  link,
  btn,
  icon,
  label,
  actions,
  forms,
  fmt,
  table,
  select,
  field,
  badge,
  ctx,
  go,
  toast,
  empty,
  shorten,
  params,
  dialog,
  kv,
  post,
  request,
  saveFile,
  date,
  bytes,
  refresh,
  ext,
  csv,
} from '/web/ui.js'
import { name } from '/web/data.js'
import {
  db,
  getTask,
  getSource,
  src,
  latest,
  taskName,
  note,
  writeNote,
  decisionLabel,
  methods,
  stateLabels,
  status,
  reviewed,
  matches,
  taskMatches,
  anySource,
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
  progress,
  paged,
  noItems,
  listRow,
  coverage,
} from './core.js'

const addSource = () => btn('newSource', label('plus', '登记来源'), '', 'primary')
const uploadBtn = (id) => btn('upload', label('folder', '手动导入'), id)
const collectBtn = (id) => btn('collectUrl', label('download', '临时采集'), id)
const emptySources = () =>
  empty(
    '先登记第一个来源',
    '填写名称、语言和使用限制后，即可导入原件、添加书目或设置采集周期。',
    addSource(),
  )
const emptyTasks = () =>
  db.sources.length
    ? empty('还没有采集记录', '从已登记的来源导入文件或提交网址。', [
        uploadBtn(),
        collectBtn(),
        btn('book', '登记书目'),
      ])
    : emptySources()
const sourceTasks = (id) => db.tasks.filter((t) => t.source == id)
const schedule = (s) => (s.days ? '每 ' + s.days + ' 天' : '手动')
const outcome = (s) => sourceTasks(s.id).find((t) => t.kind === 'url')
const sourceMeta = (s) => note('source', s.id)?.data || {}
const scheduleState = (s) =>
  outcome(s)?.state === 'failed'
    ? badge('异常', 'bad')
    : s.days
      ? badge('已启用')
      : badge('手动', 'gray')
function sourceForm(id) {
  const s = getSource(id) || {}
  dialog(s.id ? '编辑来源与计划' : '登记来源', h`<div id="editor"></div>`)
  const form = $('#sourceForm').content.firstElementChild.cloneNode(true)
  $('#editor').append(form)
  const more = sourceMeta(s),
    extra = document.createElement('div')
  extra.className = 'two'
  set(
    extra,
    h`${field('agency', '所属机构', more.agency, '机构或出版方')}${field('category', '来源类别', more.category, '如统计数据库、年鉴')}`,
  )
  form.firstElementChild.after(extra)
  form.dataset.id = s.id || ''
  for (const k of ['name', 'language', 'terms', 'url', 'days'])
    if (s[k] != null) form.elements[k].value = s[k]
}
actions.newSource = sourceForm
forms.source = async ({ name, language, terms, url, days, agency, category }, form) => {
  const id = await post('source', {
    id: +form.dataset.id || null,
    name,
    language,
    terms,
    url,
    days: Number(days),
  })
  if (agency || category || note('source', id)) await writeNote('source', id, { agency, category })
  await go('sources', { mode: 'file', id })
  toast('来源已保存')
}
actions.exportSources = () =>
  csv('来源台账', [
    ['名称', '机构', '类别', '语言', '使用条款', '网址', '周期（天）', '最近检查'],
    ...db.sources.map((s) => [
      s.name,
      sourceMeta(s).agency,
      sourceMeta(s).category,
      s.language,
      s.terms,
      s.url,
      s.days,
      date(s.checked),
    ]),
  ])
actions.pausePlan = async (id) => {
  const s = getSource(id)
  await post('source', {
    id: s.id,
    name: s.name,
    url: s.url,
    language: s.language,
    terms: s.terms,
    days: 0,
  })
  await refresh()
  toast('已停用后续定期检查，在途任务继续执行')
}
actions.retry = async (id) => {
  await post('retry', { id: +id })
  await go('acquire', { id })
  toast('已重新入队')
}
function sourceFile(q) {
  const s = getSource(q.id) || db.sources[0]
  if (!s) return emptySources()
  const tasks = sourceTasks(s.id),
    extra = sourceMeta(s)
  return h`<div class="explorer panel"><aside class="stack tight">
 <h3>来源与机构</h3>${db.sources.map((x) => link('sources', x.name, { mode: 'file', id: x.id }, x.id === s.id ? 'current' : ''))}</aside>
 <div class="stack"><div class="row between"><h2>${s.name}</h2>${scheduleState(s)}${btn('newSource', label('edit', '编辑来源'), s.id, 'push')}</div>
 ${kv([
   ['所属机构', extra.agency || '尚未填写'],
   ['资料类别', extra.category],
   ['语言', s.language],
   ['使用条款', s.terms],
   ['采集网址', ext(s.url, s.url)],
   ['采集周期', schedule(s)],
   ['上次检查', date(s.checked)],
   ['下次检查', date(s.due)],
 ])}
 <div class="row">${uploadBtn(s.id)}${collectBtn(s.id)}${btn('book', '登记书目', s.id)}
 ${link('holdings', '查看馆藏', { source: s.id })}${link('process', '查看加工任务', { source: s.id })}</div>
 <hr>${section('采集记录', link('acquire', '任务中心 ›', { source: s.id }))}
 ${tasks.length ? taskTable(tasks) : empty('该来源尚未采集')}</div></div>`
}
function sourceTable(q, monitor) {
  const list = db.sources
    .filter((s) =>
      matches(
        q.q,
        s.name,
        s.language,
        s.url,
        s.terms,
        sourceMeta(s).agency,
        sourceMeta(s).category,
      ),
    )
    .filter(
      (s) =>
        !q.state ||
        (q.state === 'auto'
          ? s.days > 0
          : q.state === 'manual'
            ? !s.days
            : outcome(s)?.state === 'failed'),
    )
  if (!db.sources.length) return emptySources()
  return h`<section class="panel stack">${tabs(
    [
      ['', '全部来源'],
      ['auto', '定期采集'],
      ['manual', '手动'],
      ['failed', '运行异常'],
    ],
    q.state || '',
    'state',
    { mode: q.mode },
  )}
 <div class="row between">${quick('q', '搜索来源、机构或域名')}${btn('exportSources', label('download', '导出台账'), '', 'plain')}</div>
 ${
   list.length
     ? paged(list, (items) =>
         table(
           monitor
             ? ['来源', '运行状态', '上次检查', '下次检查', '最近任务', '处理']
             : ['来源名称', '所属机构', '采集周期', '状态', '使用条款', '最近检查', '操作'],
           items.map((s) => {
             const last = outcome(s),
               more = sourceMeta(s)
             return monitor
               ? [
                   sourceLink(s.id),
                   scheduleState(s),
                   date(s.checked),
                   date(s.due),
                   last ? taskLink(last, last.error || stateLabels[last.state]) : '无网址任务',
                   h`<div class="row">${last?.state === 'failed' && btn('retry', '重试', last.id, 'small')}${s.days > 0 ? btn('pausePlan', '停用周期', s.id, 'small') : btn('newSource', '设置周期', s.id, 'small')}</div>`,
                 ]
               : [
                   h`<div class="row">${icon('database')}<div>${sourceLink(s.id)}<div class="muted">${more.category || s.language}</div></div></div>`,
                   more.agency || '—',
                   schedule(s),
                   scheduleState(s),
                   shorten(s.terms, 46),
                   date(s.checked),
                   btn('newSource', '编辑', s.id, 'small'),
                 ]
           }),
         ),
       )
     : noItems()
 }<div class="hint">共 ${list.length} 个来源　·　检查周期仅在后台服务运行期间生效。条款由维护者核验。</div></section>`
}
export function sources(q) {
  const mode = q.mode || 'ledger'
  return {
    title: '来源管理',
    body: h`${title('来源管理', [link('acquire', '采集计划与任务', {}, 'button'), addSource()])}
 ${tabs(
   [
     ['ledger', '来源台账', 'database'],
     ['file', '机构与档案', 'book'],
     ['monitor', '运行监测', 'chart'],
   ],
   mode,
 )}
 ${mode === 'file' ? sourceFile(q) : sourceTable(q, mode === 'monitor')}`,
  }
}
const sourceOrFirst = (id) => getSource(id)?.id || getSource(ctx.q.source)?.id || db.sources[0]?.id
function intake(kind, id) {
  if (!db.sources.length) return sourceForm()
  const labels = { upload: '导入本地资料', url: '临时采集', book: '登记书目' }
  const source = sourceOrFirst(id)
  dialog(
    labels[kind],
    h`<form class="stack" data-form="${kind}" id="${kind === 'upload' ? 'filesForm' : 'intakeForm'}">
 ${anySource(source)}
 ${
   kind === 'upload'
     ? h`<label>选择一个或多个文件<input type="file" id="files" multiple></label><label>或选择文件夹<input type="file" id="folder" webkitdirectory multiple></label>
 <p class="hint">单件最多 128 MiB。文件按原始字节保存并校验，重复文件保留独立采集记录。</p><div id="upload-status" role="status"></div>`
     : kind === 'url'
       ? h`${field('url', '最终下载网址', getSource(source)?.url, 'https://', true, 'url')}
 <p class="hint">仅支持公网 HTTPS 的 443 端口。提交后后台会立即开始下载。</p>`
       : h`${field('title', '书目题名', '', '请输入文献或资料的名称', true)}<p class="hint">用于尚未取得原件的目录记录。仅可发布书目信息。</p>`
 }
 <button class="primary">${kind === 'upload' ? '开始导入' : kind === 'url' ? '提交采集' : '登记书目'}</button></form>`,
  )
}
actions.upload = (id) => intake('upload', id)
actions.collectUrl = (id) => intake('url', id)
actions.book = (id) => intake('book', id)
forms.book = async ({ source, title }) =>
  go('process', { mode: 'proof', id: await post('bibliography', { source: +source, title }) })
forms.url = async ({ source, url }) =>
  go('acquire', { id: await post('url', { source: +source, url }) })
forms.upload = async ({ source }, form) => {
  const files = [...$('#files').files, ...$('#folder').files]
  if (!files.length) throw new Error('请选择要导入的文件或文件夹')
  const node = $('#upload-status')
  let id,
    failed = []
  for (let i = 0; i < files.length; i++) {
    if (!form.isConnected) break
    const f = files[i],
      filename = f.webkitRelativePath || f.name
    node.textContent = '正在导入 ' + (i + 1) + ' / ' + files.length + '　' + filename
    try {
      if (f.size === 0 || f.size > 128 * 1024 * 1024) throw new Error('文件大小超出范围')
      id = await (
        await request('/upload?' + params({ source, name: filename }), { method: 'POST', body: f })
      ).json()
    } catch (e) {
      failed.push(filename + ' · ' + e.message)
    }
  }
  if (!form.isConnected) return
  await go('acquire', { id })
  if (failed.length) dialog('部分文件未入队', h`<p class="pre">${failed.join('\n')}</p>`)
  else toast('已提交 ' + files.length + ' 件资料，正在核验原件')
}

function taskTable(list) {
  return paged(list, (items) =>
    table(
      ['编号', '原件或书目', '来源', '时间', '结果', '处理'],
      items.map((t) => [
        'CL-' + t.id,
        taskLink(t, shorten(taskName(t), 70)),
        sourceLink(t.source),
        date(t.finished || t.created),
        h`${reviewed(t)} ${t.duplicate ? badge('重复', 'gray') : ''}`,
        t.state === 'draft' ? recordLink(t, '核验成果') : taskLink(t, '查看任务'),
      ]),
      'dense',
    ),
  )
}
function plans() {
  return db.sources.length
    ? h`<section class="panel stack">${section('采集计划', addSource())}
 <p class="hint">每个来源可以设置一个定期检查网址。手动来源可临时采集或导入本地资料。</p>
 ${paged(db.sources, (list) =>
   table(
     ['来源', '最终网址', '周期', '下次执行', '状态', '操作'],
     list.map((s) => [
       sourceLink(s.id),
       s.url ? ext(s.url, shorten(s.url, 38)) : '本地导入',
       schedule(s),
       date(s.due),
       scheduleState(s),
       h`<div class="row">${btn('newSource', '编辑计划', s.id, 'small')}${s.days > 0 && btn('pausePlan', '停用周期', s.id, 'plain small')}${s.url ? btn('collectUrl', '立即采集', s.id, 'small') : uploadBtn(s.id)}</div>`,
     ]),
   ),
 )}</section>`
    : emptySources()
}
function tasksPanel(q, list) {
  const task = list.find((t) => t.id == q.id) || list[0]
  if (!task) return db.tasks.length ? noItems() : emptyTasks()
  const t = task,
    r = latest(t.id)
  const tab = q.tab || 'progress'
  const links = [
    ['progress', '执行详情'],
    ['result', '采集成果'],
    ['log', '执行记录'],
  ]
  const pct = t.state === 'draft' ? 100 : t.total ? Math.floor((100 * t.received) / t.total) : null
  const infoBlock =
    tab === 'log'
      ? h`${kv([
          ['加入队列', date(t.created)],
          ['尝试次数', t.attempts],
          ['完成时间', date(t.finished)],
          ['最近错误', t.error || '无'],
          ['下载标记', t.etag],
        ])}
 ${db.reviews.filter((x) => x.task === t.id).map((x) => listRow(x.note, badge(decisionLabel[x.decision]), date(x.created)))}`
      : tab === 'result'
        ? t.state === 'draft'
          ? h`${kv([
              ['入馆编号', 'WL-' + t.id],
              [
                '存储情况',
                t.kind === 'catalog'
                  ? '登记目录'
                  : t.duplicate
                    ? '重复原件，沿用内容副本'
                    : '独立原件',
              ],
              ['文件大小', bytes(t.total)],
              ['SHA-256', t.sha256],
              ['加工状态', reviewed(t)],
              ['定位', r?.locator],
            ])}`
          : empty('暂未生成可核验成果')
        : h`<div class="steps">${['检查来源', '加入队列', '获取原件', '完整性校验', '转入馆藏'].map((x, i) => h`<span class="${i < 2 || t.state === 'draft' || (i === 2 && t.state === 'running') ? 'done' : ''}">${i + 1}　${x}</span>`)}</div>
 <div class="note stack tight"><div class="row between"><strong>${stateLabels[t.state]}</strong>${pct != null ? pct + '%' : ''}</div>
 ${t.kind !== 'catalog' && progress(pct, 100)}<span>${t.kind === 'catalog' ? '书目无原件' : bytes(t.received) + ' / ' + bytes(t.total)}</span></div>
 ${kv([
   ['来源', sourceLink(t.source)],
   ['采集方式', methods[t.kind]],
   ['目标', t.kind === 'url' ? ext(t.target, t.target) : t.target],
   ['许可快照', t.terms],
   ['提交时间', date(t.created)],
   ['结果', reviewed(t)],
 ])}`
  return h`<div id="tasks" class="task-grid">
 <div class="task-list">${paged(
   list,
   (items) =>
     items.map((x) =>
       link(
         'acquire',
         h`<div class="row between"><strong class="grow">${shorten(taskName(x), 34)}</strong>${status(x)}</div>
 <div class="row muted">CL-${x.id}　${shorten(src(x.source), 24)} ${x.duplicate ? badge('重复', 'gray') : ''}</div>
 ${x.state === 'running' && progress(x.received, x.total)}`,
         { ...q, id: x.id },
         'todo-item ' + (x.id === t.id ? 'current' : ''),
       ),
     ),
   12,
 )}</div>
 <div class="stack work-detail"><div class="row between"><small>CL-${t.id}　/　${methods[t.kind]}</small>${status(t)}</div>
 <h2>${taskName(t)}</h2>
 ${tabs(links, tab, 'tab', { ...q, id: t.id })}${infoBlock}
 ${t.error && h`<div class="note warn">${t.error}</div>`}
 <div class="row task-footer">${t.state === 'failed' && btn('retry', '重试任务', t.id, 'primary')}
 ${t.state === 'draft' && h`${recordLink(t)}${t.kind !== 'catalog' && btn('original', label('download', '获取原件'), t.id)}${workLink(t, '核对原件', 'proof', 'button primary push')}`}
 ${sourceLink(t.source)}</div></div></div>`
}
export function acquire(q) {
  const mode = q.mode || 'tasks'
  const all = db.tasks.filter((t) => (!q.source || t.source == q.source) && taskMatches(t, q.q))
  const list = all.filter(
    (t) =>
      (!q.state || t.state === q.state) &&
      (mode !== 'history' || ['draft', 'failed'].includes(t.state)),
  )
  const nav = [
    ['plans', '采集计划', 'list'],
    ['tasks', '任务中心', 'chart'],
    ['history', '批次与结果', 'layers'],
  ]
  const states = [['', '全部'], ...Object.entries(stateLabels)]
  const body =
    mode === 'plans'
      ? plans()
      : !db.tasks.length
        ? emptyTasks()
        : h`<section class="panel stack">
 <div class="row between">${tabs(
   states.map(([k, v]) => [k, v + ' ' + all.filter((t) => !k || t.state === k).length]),
   q.state || '',
   'state',
   { mode, source: q.source },
 )}${sourceFilter(q)}</div>
 <div class="row between">${quick('q', '搜索任务、来源或摘要')}<small id="counts">${fmt(list.length)} 条记录　·　重复 ${list.filter((t) => t.duplicate).length}</small></div>
 ${mode === 'history' ? (list.length ? taskTable(list) : noItems()) : tasksPanel(q, list)}
 </section>`
  return {
    title: '采集计划与任务',
    body: h`${title('采集计划与任务', [uploadBtn(), collectBtn(), btn('newSource', label('plus', '新建计划'), '', 'primary')])}
 <div class="row between">${tabs(nav, mode)}${tools([
   ['sources', '来源管理', 'database'],
   ['home', '工作台', 'grid'],
 ])}</div>${body}`,
  }
}
actions.original = async (id) => {
  const task = getTask(id)
  const r = await request('/original/' + task.id)
  saveFile(task.target.split('/').pop().split('?')[0] || 'original.bin', await r.blob())
}
const gapStatus = ['未采集', '未出版', '无法取得', '待核实']
export function gapForm(initial = {}) {
  if (!db.sources.length) return dialog('登记收录缺口', emptySources())
  const g = initial
  dialog(
    g.id ? '编辑收录缺口' : '登记收录缺口',
    h`<form class="stack" data-form="gap" id="gapForm">
 <input type="hidden" name="id" value="${g.id}">${anySource(g.source)}
 ${field('title', '缺少的资料', g.title, '书名、版本或指标名称', true)}
 <div class="two">${field('region', '国家与地区', g.region)}${field('topic', '主题或指标代码', g.topic)}
 ${field('year', '年份', g.year, '', false, 'number')}<label>缺口状态${select('status', '缺口状态', gapStatus, g.status)}</label></div>
 ${field('url', '补采网址', g.url, '留空使用来源默认网址', false, 'url')}
 <button class="primary">保存缺口</button></form>`,
  )
}
actions.gap = (id) => gapForm(db.gaps.find((g) => g.id == id))
forms.gap = async (v) => {
  const id = await post('gap', { ...v, source: +v.source, id: +v.id || null })
  await go('gaps', { id })
  toast('收录缺口已登记')
}
actions.collectGap = (id) => {
  const g = db.gaps.find((x) => x.id == id)
  const url = g.url || getSource(g.source)?.url
  if (!url) return gapForm(g)
  dialog(
    '提交补采',
    h`<div class="stack"><strong>${g.title}</strong>${kv([
      ['来源', src(g.source)],
      ['网址', url],
    ])}
 <p>将立即创建采集任务。取得文件后仍需核验。</p>${btn('confirmGap', '确认补采', id, 'primary')}</div>`,
  )
}
actions.confirmGap = async (id) => go('acquire', { id: await post('collect', { id: +id }) })
export function gaps(q) {
  const list = db.gaps
    .map((g) => ({ ...g, match: coverage(g) }))
    .filter(
      (g) =>
        (!q.source || g.source == q.source) &&
        (!q.status || g.match.status === q.status) &&
        matches(
          q.q,
          g.title,
          g.region,
          g.topic,
          src(g.source),
          g.year,
          getSource(g.source)?.language,
          g.match.status,
        ),
    )
  const matched = list.filter((g) => g.match.record).length
  return {
    title: '收录缺口',
    body: h`${title('收录缺口', btn('gap', label('plus', '登记缺口'), '', 'primary'))}
 <div class="panel stack"><div class="row">${quick()}${sourceFilter(q)}${select('status', '缺口状态', [['', '全部状态'], ...gapStatus, '已登记目录', '已收录'], q.status, 'filter')}
 <strong id="coverage" class="push">预期 ${list.length} 项　已登记 ${matched} 项　缺口 ${list.length - matched} 项</strong></div>
 ${
   list.length
     ? paged(list, (items) =>
         table(
           ['缺少资料', '来源', '地区与年代', '状态', '关联采集', '操作'],
           items.map((g) => [
             h`<strong>${g.title}</strong><p class="muted">${g.topic}</p>`,
             sourceLink(g.source),
             [name(g.region), g.year].filter(Boolean).join(' · ') || '不限',
             h`${badge(g.match.status, g.match.open ? 'warn' : '')} ${g.match.record}`,
             g.task ? taskLink(getTask(g.task), 'CL-' + g.task) : '未补采',
             h`<div class="row">${btn('gap', '编辑', g.id, 'small')}${g.match.open && g.status !== '未出版' && btn('collectGap', '补采', g.id, 'small')}</div>`,
           ]),
         ),
       )
     : empty('暂无匹配的收录缺口', '可从生产矩阵按国家、指标和年份登记缺口。')
 }</div>`,
  }
}

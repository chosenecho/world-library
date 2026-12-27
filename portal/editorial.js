import {
  h,
  set,
  link,
  btn,
  label,
  actions,
  changes,
  forms,
  inputs,
  fmt,
  table,
  field,
  badge,
  go,
  toast,
  empty,
  shorten,
  dialog,
  kv,
  get,
  post,
  request,
  saveFile,
  date,
  area,
  refresh,
  store,
  run,
  opts,
} from '/web/ui.js'
import { meta, name, metric, flag } from '/web/data.js'
import {
  db,
  getTask,
  getSource,
  src,
  latest,
  info,
  taskName,
  complete,
  note,
  writeNote,
  accessLabel,
  actionLabel,
  reviewed,
  matches,
  taskMatches,
  sourceLink,
  recordLink,
  workLink,
  title,
  tabs,
  quick,
  sourceFilter,
  section,
  paged,
  noItems,
  listRow,
  total,
  publications,
  ready,
  submissionState,
} from './core.js'
import { activities } from './workbench.js'

const draft = (t) => {
  const n = note('task', t.id)
  return n?.data?.base === (latest(t.id)?.id ?? null) ? n.data : null
}
function reviewQueue(q) {
  const list = complete().filter((t) => taskMatches(t, q.q) && (!q.source || q.source == t.source))
  const rows = list.filter((t) =>
    !q.kind
      ? draft(t)?.submitted || !latest(t.id) || latest(t.id)?.decision === 'conflict'
      : q.kind === 'all' || latest(t.id)?.decision === q.kind,
  )
  const selected = rows.find((x) => x.id == q.id) || rows[0]
  const d = selected && draft(selected)
  const r = latest(selected?.id)
  const v = d?.values || info(r?.id)
  return h`<div class="panel stack">
 <div class="row between">${tabs(
   [
     ['', '待复核'],
     ['conflict', '有冲突'],
     ['checked', '已核对'],
     ['rejected', '已退回'],
     ['all', '全部'],
   ],
   q.kind || '',
   'kind',
   { mode: 'queue' },
 )}
 ${quick('q', '检索资料或来源')}${sourceFilter(q)}</div>
 ${
   !rows.length
     ? empty(
         '没有匹配的复核任务',
         '送复核的新资料和有冲突的记录在此集中处理。',
         link('process', '资料加工', {}, 'button'),
       )
     : h`<div class="task-grid"><section class="task-list">${paged(
         rows,
         (items) =>
           items.map((t) =>
             link(
               'quality',
               h`<div class="row between"><strong>${shorten(draft(t)?.values?.title || taskName(t), 40)}</strong>${draft(t)?.submitted ? badge('待复核', 'blue') : reviewed(t)}</div>
 <small>${src(t.source)}　/　WL-${t.id}</small>`,
               { ...q, id: t.id },
               'todo-item ' + (selected === t ? 'current' : ''),
             ),
           ),
         15,
       )}</section>
 <section class="work-detail stack"><h2>${v.title || taskName(selected)}</h2>
 ${kv([
   ['来源', sourceLink(selected.source)],
   ['时间', date(selected.finished)],
   ['授权条款', selected.terms],
   ['原件摘要', selected.sha256],
   ['定位', v.locator || r?.locator],
   ['目标范围', accessLabel[v.access || 'catalog']],
   ['复核意见', v.note || r?.note],
 ])}
 ${v.text && h`<div class="paper pre">${v.text.slice(0, 1200)}</div>`}
 ${v.table && h`<pre class="paper">${v.table.slice(0, 1400)}</pre>`}
 <div class="row">${recordLink(selected)}${workLink(selected, '打开原件复核', d?.mapping ? 'normalize' : 'proof', 'button primary push')}</div></section></div>`
 }
 </div>`
}
function permission(q) {
  const rows = complete().filter((t) => taskMatches(t, q.q))
  return h`<section class="panel stack">${section('授权范围核验', quick())}
 <p class="note">取得时的条款与当前来源条款分别保留。扩大范围必须重新核验授权，发布时由服务再次检查。</p>
 ${
   rows.length
     ? paged(rows, (items) =>
         table(
           ['资料', '取得时条款', '当前来源条款', '复核范围', '条款变化', '操作'],
           items.map((t) => [
             recordLink(t, taskName(t)),
             t.terms,
             getSource(t.source).terms,
             accessLabel[info(latest(t.id)?.id).access] || '待核验',
             t.terms !== getSource(t.source).terms ? badge('有变化', 'warn') : badge('一致'),
             workLink(t, '核对授权'),
           ]),
         ),
       )
     : empty('尚无授权记录')
 }</section>`
}
function projectVersions(q, published = false) {
  const list = db.submissions.filter(
    (s) =>
      (!published || s.decision === 'passed') &&
      (!q.state || (s.decision || 'pending') === q.state) &&
      matches(q.q, s.title, s.reason),
  )
  return h`<section class="panel stack">
 <div class="row between">${
   published
     ? h`<h2>已通过的生产版本</h2>`
     : tabs(
         [
           ['', '全部'],
           ['pending', '待审'],
           ['passed', '已通过'],
           ['returned', '退回'],
         ],
         q.state || '',
         'state',
         { mode: 'projects' },
       )
 }${quick()}</div>
 ${published && h`<p class="note">供本地生产与核验使用。导出前会重新校验采用依据。此处不会写入正式选集或对外发布。</p>`}
 ${
   list.length
     ? paged(list, (items) =>
         table(
           ['送审编号', '生产项目', '记录数', '送审说明', '提交时间', '状态', '操作'],
           items.map((s) => [
             'PR-' + s.id,
             link('production', s.title, { mode: 'matrix', id: s.project }),
             s.adopted,
             s.reason,
             date(s.created),
             submissionState(s),
             h`<div class="row">${btn('submission', s.decision ? '查看记录' : '核验版本', s.id, 'small')}${published && btn('exportProduct', '导出 JSON', s.id, 'small primary')}</div>`,
           ]),
         ),
       )
     : empty(
         '当前没有生产审核版本',
         '先在生产矩阵核验并采用数值，再提交生产审核。',
         link('production', '查看生产项目'),
       )
 }</section>`
}
actions.submission = async (id) => {
  const r = await get('submission', { id })
  const p = r.snapshot.project
  dialog(
    '生产审核　PR-' + id,
    h`<div class="stack">
 <div class="row between"><h2>${p.title}</h2>${submissionState(r)}</div>
 ${!r.current && h`<p class="note warn">当前依据或编排与送审时不同，不能通过或导出此版本。请查看修订记录。</p>`}
 ${kv([
   ['送审说明', r.reason],
   ['覆盖范围', r.snapshot.adopted.length + ' / ' + total(p) + ' 条目标记录'],
   ['目标年份', p.years.join('、')],
   ['提交时间', date(r.created)],
   ['审核意见', r.note],
 ])}
 ${
   r.snapshot.outline &&
   h`<details><summary>查看专题编排</summary><pre>${['title', 'intro', 'chapters', 'notes']
     .map((k) => r.snapshot.outline.content[k])
     .filter(Boolean)
     .join('\n')}</pre>
 ${r.snapshot.outline.content.references?.length > 0 && h`<p>引用采用编号　${r.snapshot.outline.content.references.join('、')}</p>`}</details>`
 }
 ${table(
   ['地区', '指标', '年份', '采用原值', '来源与类型', '采用理由'],
   r.snapshot.adopted.map((x) => [
     name(x.region),
     link('production', metric(x.metric).label, {
       mode: 'verify',
       id: p.id,
       region: x.region,
       metric: x.metric,
       year: x.year,
       tab: 'proof',
     }),
     x.year,
     String(x.candidate.value) + ' ' + x.candidate.unit,
     h`${x.candidate.source}　${flag(x.candidate.kind)}`,
     x.reason,
   ]),
   'dense',
 )}
 ${
   r.snapshot.calculations?.length > 0 &&
   h`<h3>计算附注 · 仅供本地核验</h3>
 ${table(
   ['地区', '年份', '金额（当年美元）', '总人口（人）', '试算（美元 / 人）', '输入采用编号'],
   r.snapshot.calculations.map((x) => [
     name(x.inputs[0].region),
     x.inputs[0].year,
     x.inputs[0].candidate.value,
     x.inputs[1].candidate.value,
     h`<details><summary>${fmt(x.value, 2)}</summary><small>${x.value}</small></details>`,
     '#' + x.numerator + ' ÷ #' + x.denominator,
   ]),
   'dense',
 )}`
 }
 ${
   !r.decision
     ? h`<form class="stack" data-form="resolve">
 <input type="hidden" name="id" value="${r.id}">${field('note', '审核意见', '', '说明结论及需要修订的内容', true)}
 <div class="row"><button name="decision" value="returned" class="danger">退回修订</button>
 ${r.current && h`<button name="decision" value="passed" class="primary push">确认通过审核</button>`}</div></form>`
     : r.decision === 'passed' && r.current
       ? btn('exportProduct', '导出本地核验文件', id, 'primary')
       : ''
 }</div>`,
    'large',
  )
}
forms.resolve = async ({ id, note }, form, button) => {
  if (!button?.value) throw new Error('请选择审核结论')
  await post('resolve', { id: +id, note, decision: button.value })
  await go('quality', { mode: 'projects' })
  toast('生产审核意见已保存')
}
actions.exportProduct = async (id) => {
  const data = await get('delivery', { id })
  saveFile(data.snapshot.project.title + '-PR-' + id + '.json', JSON.stringify(data, null, 2))
}

function feedback(q) {
  const all = db.notes.filter((r) => ['request', 'feedback'].includes(r.scope))
  const list = all.filter((r) => (q.state === 'closed' ? r.data.closed : !r.data.closed))
  return h`<section class="panel stack"><div class="row between">${tabs(
    [
      ['', '待处理'],
      ['closed', '已处理'],
    ],
    q.state || '',
    'state',
    { mode: 'feedback' },
  )}
 ${btn('feedbackImport', label('folder', '导入读者反馈'))}</div>
 ${
   list.length
     ? list.map(
         (r) => h`<article class="list-row stack tight">${badge(r.data.kind)}
 <strong>${r.data.record || '未指定资料'}　${r.data.locator}</strong>
 <p>${r.data.message}</p><small>${date(r.created)}</small>
 <div class="row">${r.data.task && getTask(r.data.task) && workLink(getTask(r.data.task), '打开加工任务')}
 ${r.data.project && link('production', '查看生产记录', { mode: 'verify', ...r.data.coordinates })}
 ${r.data.record && link('holdings', '查询档案', { q: r.data.record, scope: r.scope === 'feedback' ? 'public' : 'local' })}
 ${r.data.closed ? h`<p>处理意见　${r.data.reply}</p>` : btn('resolveFeedback', '记录处理意见', r.id, 'small push')}</div></article>`,
       )
     : empty(
         '暂无相关反馈',
         '读者可以在“帮助与反馈”中生成本地反馈文件。生产端的补加工申请也会进入这里。',
       )
 }</section>`
}
actions.feedbackImport = () =>
  dialog(
    '导入读者反馈',
    h`<form class="stack" data-form="feedbackImport"><label>读者端反馈文件<input type="file" accept=".json" name="file" required></label><button class="primary">导入本地工作区</button></form>`,
  )
forms.feedbackImport = async ({ file }) => {
  if (file.size > 100000) throw new Error('反馈文件过大')
  let d
  try {
    d = JSON.parse(await file.text())
  } catch {
    throw new Error('文件格式错误')
  }
  if (
    !d ||
    !['id', 'kind', 'record', 'message', 'locator'].every((k) => typeof d[k] === 'string') ||
    !d.message ||
    !d.id
  )
    throw new Error('请选择读者端生成的反馈文件')
  if (note('feedback', d.id)) throw new Error('该反馈已导入')
  await writeNote('feedback', d.id, {
    kind: d.kind,
    record: d.record,
    locator: d.locator,
    message: d.message,
  })
  await go('quality', { mode: 'feedback' })
  toast('反馈已导入')
}
actions.resolveFeedback = (id) => {
  const r = db.notes.find((x) => x.id == id)
  dialog(
    '处理反馈',
    h`<form class="stack" data-form="resolveFeedback"><p>${r.data.message}</p>${area('reply', '处理意见', '', 5, '记录修改情况或保留原记录的原因', true)}
 <button class="primary">标为已处理</button></form>`,
  )
  forms.resolveFeedback = async ({ reply }) => {
    await writeNote(r.scope, r.item, { ...r.data, closed: true, reply }, r.id)
    await refresh()
  }
}
export function quality(q) {
  const mode = q.mode || 'queue'
  return {
    title: '质量与审核',
    body: h`${title('质量与审核', link('delivery', '发布与交付', {}, 'button'))}
 ${tabs(
   [
     ['queue', '复核队列', 'list'],
     ['access', '授权核验', 'shield'],
     ['projects', '生产审核', 'layers'],
     ['feedback', '反馈与补加工', 'edit'],
   ],
   mode,
 )}
 ${mode === 'queue' ? reviewQueue(q) : mode === 'access' ? permission(q) : mode === 'projects' ? projectVersions(q) : feedback(q)}`,
    mount() {
      if (mode === 'projects' && q.id && db.submissions.some((x) => x.id == q.id))
        run(() => actions.submission(q.id))
    },
  }
}

function editionForm(q) {
  const choices = [
    ...ready().map((t) => [
      'review.' + latest(t.id).id,
      '发布 · ' + taskName(t) + ' · 复核 #' + latest(t.id).id,
    ]),
    ...publications().map((e) => [
      'withdraw.' + e.record,
      '撤回 · ' + e.record + ' · ' + e.data.title,
    ]),
  ]
  const selected = q.review ? 'review.' + q.review : q.withdraw ? 'withdraw.' + q.withdraw : ''
  return choices.length
    ? h`<div class="two">
 <section class="panel stack"><h2>版本操作</h2><form id="editionForm" class="stack" data-form="edition">
 <label>选择已复核资料或要撤回的版本<select name="choice" id="editionChoice" required data-change="resetEdition">${opts([['', '请选择操作'], ...choices], selected)}</select></label>
 <label>发布、更正或撤回原因<input name="reason" data-input="resetEdition" required maxlength="800"></label>
 <p class="hint">更正同一资料时保留稳定编号。撤回后，读者检索、原件访问和后续资料包将不再提供该记录。</p><button class="primary">预览影响范围</button></form></section>
 <section class="panel stack"><h2>发布预览</h2><div id="preview" class="stack"><p class="hint">请先选择操作并填写原因，核对预览后才能提交。</p></div></section>
 </div>`
    : empty(
        '暂时没有可以发布或撤回的资料',
        '需要先在资料加工中保存通过核对的复核结论。',
        link('process', '打开加工任务', {}, 'button'),
      )
}
changes.resetEdition = inputs.resetEdition = () => set('#preview', '请重新预览影响范围。')
forms.edition = async ({ choice, reason }, form) => {
  const [type, id] = choice.split('.')
  const input = { reason, [type]: type === 'review' ? +id : id }
  const data = await post('edition', input)
  if (
    !form.isConnected ||
    form.elements.choice.value !== choice ||
    form.elements.reason.value !== reason
  )
    return
  const labels = {
    text: '正文',
    table: '表格',
    region: '地区',
    title: '题名',
    year: '描述年代',
    issued: '出版时间',
    sha256: '原件摘要',
    size: '大小',
    filename: '文件名',
    topic: '主题',
    kind: '资料类型',
    access: '开放范围',
    terms: '条款',
    aliases: '别名',
    objects: '对象',
    source: '来源',
    lat: '纬度',
    lon: '经度',
    url: '出处',
    language: '语言',
    id: '编号',
    locator: '定位',
  }
  set(
    '#preview',
    h`${kv([
      ['操作', badge(actionLabel[data.action], data.action === 'withdraw' ? 'bad' : 'blue')],
      ['资料', data.title],
      ['稳定编号', data.record],
      ['上一版', data.previous ? 'v' + data.previous : '无'],
      ['可用范围', accessLabel[data.access]],
      ['条款', data.terms],
      ['理由', data.reason],
      ['变动字段', data.changes.map((k) => labels[k] || k).join('、')],
    ])}
 <p class="note warn">确认后将立即影响当前存储目录的读者端。</p>
 <button type="button" data-action="confirmEdition" id="confirmEdition" class="${data.action === 'withdraw' ? 'danger' : 'primary'}">确认${actionLabel[data.action]}</button>`,
  )
  actions.confirmEdition = async () => {
    if (form.elements.choice.value !== choice || form.elements.reason.value !== reason)
      throw new Error('请重新预览')
    const id = await post('edition', { ...input, confirm: data.confirm })
    await go('delivery', { mode: 'versions' })
    toast('已记录馆藏版本 v' + id)
  }
}
function versions(q) {
  return h`<div class="panel stack" id="editions">
 ${section('发布、更正与撤回记录', quick('q', '按编号或题名查找'))}
 ${
   db.editions.length
     ? paged(
         db.editions.filter((e) => matches(q.q, e.record, e.reason, e.data.title, 'v' + e.id)),
         (items) =>
           table(
             ['版本', '编号', '动作', '资料名称', '说明', '时间', '操作'],
             items.map((e) => [
               'v' + e.id,
               e.record,
               badge(actionLabel[e.action], e.action === 'withdraw' ? 'bad' : ''),
               e.data.title || '已撤回',
               e.reason,
               date(e.created),
               publications().some((x) => x.id === e.id)
                 ? h`<div class="row">${workLink(getTask(db.reviews.find((r) => r.id === e.review)?.task), '更正')}${link('delivery', '撤回', { withdraw: e.record }, 'button small danger')}</div>`
                 : '历史版本',
             ]),
           ),
       )
     : empty('尚无发布版本')
 }</div>`
}

function packages() {
  const n = db.editions[0]?.id || 0
  return h`<div class="two"><section class="panel stack"><h2>馆藏交付资料包</h2>
 ${kv([
   ['当前版本', 'v' + n],
   ['可见资料', publications().length + ' 条'],
   ['含授权原件', publications().filter((e) => e.data.access === 'file').length + ' 条'],
 ])}
 <form class="stack" data-form="downloadPackage">
 <label>接收方已有版本<input type="number" name="since" value="0" min="0" max="${n}" required></label>
 <p class="hint">填 0 获取全部当前发布内容。填写其他版本号，仅获取该版本以后的变动与可见资料。</p>
 <button class="primary" id="downloadPackage">${label('download', '下载 ZIP 资料包')}</button></form></section>
 <section class="panel stack"><h2>交付说明</h2>${kv([
   ['manifest.json', '版本范围、字段说明与文件摘要'],
   ['records.json', '当前可见资料及授权范围'],
   ['changes.json', '新增、更正与撤回的编号'],
   ['objects/', '允许交付且校验通过的原件'],
 ])}<p class="note">先按变更清单移除旧记录，再导入资料。请遵循各来源使用限制。</p></section></div>`
}
forms.downloadPackage = async ({ since }) => {
  const res = await request('/package?since=' + encodeURIComponent(since))
  saveFile('holdings.zip', await res.blob())
}
export function delivery(q) {
  const mode = q.mode || 'publish'
  return {
    title: '发布与交付',
    body: h`${title('发布与交付', link('quality', '返回审核队列', {}, 'button'))}
 ${tabs(
   [
     ['publish', '发布预览', 'send'],
     ['versions', '版本与撤回', 'time'],
     ['packages', '交付资料包', 'download'],
     ['products', '生产成果', 'layers'],
   ],
   mode,
 )}
 ${mode === 'publish' ? editionForm(q) : mode === 'versions' ? versions(q) : mode === 'packages' ? packages() : projectVersions(q, true)}`,
  }
}
export function system(q) {
  const mode = q.mode || 'settings'
  let content
  if (mode === 'dictionary')
    content = h`<section class="panel stack">${section('指标字典', quick())}
 ${paged(
   meta.metrics.filter((m) => matches(q.q, m.id, m.label, m.source)),
   (items) =>
     items.length
       ? table(
           ['代码', '名称', '单位', '主来源', '操作'],
           items.map((m) => [
             m.id,
             m.label,
             m.unit,
             m.source,
             btn('baseSpec', '定义', m.id, 'small'),
           ]),
         )
       : noItems(),
 )}</section>`
  else if (mode === 'log')
    content = h`<section class="panel stack">${section('采集、复核与版本记录')}
 ${activities().length ? paged(activities(), (items) => items.map(([when, t, b]) => listRow(t, b, date(when)))) : empty('暂无操作记录')}</section>`
  else if (mode === 'rules')
    content = h`<section class="panel stack"><h2>加工与审核规则</h2>
 ${kv([
   ['原件', '依据内容摘要校验，同一原件允许多次登记。'],
   ['缺失', '缺失不补零，同地区、指标和年度的重复单元须先处理。'],
   ['单位', '变更单位要求记录原始单位和换算依据。'],
   ['候选', '只有已核对的表格或已安装的只读选集可以提供生产候选。'],
   ['采用', '批量生成草稿，逐条确认采用。'],
   ['发布', '只有最新通过复核的资料可以预览并确认发布。'],
 ])}
 ${link('process', '管理字段映射与加工模板', { mode: 'templates' }, 'button')}</section>`
  else
    content = h`<div class="two"><section class="panel stack"><h2>本地服务</h2>
 ${kv([
   ['维护端', location.origin],
   ['只读选集', meta.release || '未安装'],
   ['地区', Object.keys(meta.regions).length],
   ['可用指标', meta.metrics.length],
   ['访问方式', '仅本机，令牌仅保存在当前标签页的会话中'],
 ])}
 <p class="hint">采集与维护工作保存在启动时指定的存储目录。关闭维护服务后，周期采集将暂停。</p></section>
 <section class="panel stack"><h2>读者端入口</h2><form class="stack" data-form="readerPort">
 <label>本机服务端口<input name="port" type="number" min="1" max="65535" required value="${db.readerPort || store('portal:readerPort') || 8770}" ${db.readerPort ? 'readonly' : ''}></label>
 ${db.readerPort ? h`<p class="hint">已与维护端一起启动。读者服务只提供公开目录与已授权内容，端口由启动参数指定。</p>` : h`<p class="hint">请填写读者服务使用的端口。此设置只影响本浏览器的跳转链接。</p><button class="primary">保存设置</button>`}</form></section></div>`
  return {
    title: '系统管理',
    body: h`${title('系统管理')}${tabs(
      [
        ['settings', '本地设置', 'settings'],
        ['dictionary', '指标字典', 'book'],
        ['rules', '加工规则', 'shield'],
        ['log', '操作记录', 'time'],
      ],
      mode,
    )}${content}`,
  }
}
forms.readerPort = async ({ port }) => {
  store('portal:readerPort', +port)
  await refresh()
  toast('已更新入口')
}

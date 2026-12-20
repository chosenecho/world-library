for(const key of ['review','gap','edition'])$(key+'Tab').onclick=()=>show(key)
const verbs={add:'新增',correct:'更正',withdraw:'撤回'}
function active(){
  const byId=new Map()
  for(const e of data.editions)if(!byId.has(e.record))byId.set(e.record,e)
  return [...byId.values()].filter(e=>e.action!=='withdraw')
}
function renderGaps(){
  const rows=$('gapList'),q=$('gapSearch').value.toLowerCase().trim()
  rows.replaceChildren()
  const docs=active().map(e=>JSON.parse(e.payload))
  let count=0,matched=0
  for(const g of data.gaps){
    const s=data.sources.find(item=>item.id===g.source)
    const found=docs.find(d=>d.title===g.title&&s.name===d.source&&(!g.year||g.year===d.year)&&(!g.region||g.region===d.region)&&(!g.topic||g.topic===d.topic))
    const status=found?(found.access==='catalog'?'已登记目录':'已收录'):g.status
    const fields=[g.title,g.region,g.topic,g.year,s.name,s.language,status].filter(v=>v!=null&&v!=='').join(' · ')
    if(!fields.toLowerCase().includes(q))continue
    count++;if(found)matched++
    const row=node('article','',rows)
    node('div',fields,row)
    node('small',found?.id||(g.task?'采集任务 #'+g.task:'尚未关联'),row)
    const actions=node('div','',row)
    node('button','编辑',actions).onclick=()=>{
      for(const [k,v] of Object.entries(g)){
        const field=$('gapForm').elements.namedItem(k)
        if(field)field.value=v??''
      }
      $('gapForm').scrollIntoView()
    }
    if((!found||found.access==='catalog')&&g.status!=='未出版')node('button','创建补采任务',actions).onclick=()=>act(async()=>{
      const id=await api('collect',{id:g.id});$('message').textContent='已创建任务 #'+id
    })
  }
  $('coverage').textContent='预期 '+count+' 项 · 已登记 '+matched+' 项 · 缺口 '+(count-matched)+' 项'
}
$('gapSearch').oninput=renderGaps
for(const [id,path] of [['catalogForm','bibliography'],['gapForm','gap']]){
  const f=$(id)
  f.onsubmit=e=>{
    e.preventDefault()
    act(async()=>{
      const args=Object.fromEntries(new FormData(f))
      args.source=Number(args.source)
      if(args.id)args.id=Number(args.id);else delete args.id
      await api(path,args);f.reset()
    })
  }
}
function renderEditorial(){
  for(const name of ['catalogForm','gapForm']){
    const select=$(name).elements.source,old=select.value
    select.replaceChildren(...data.sources.map(s=>new Option(s.name,s.id)))
    if(data.sources.some(s=>String(s.id)===old))select.value=old
  }
  renderGaps()
  const choices=$('editionChoice'),previous=choices.value
  choices.replaceChildren(new Option('请选择',''))
  $('queue').replaceChildren()
  const submitted=new Set(data.editions.map(e=>e.review))
  for(const t of data.tasks.filter(t=>t.state==='draft')){
    const r=data.reviews.find(r=>r.task===t.id)
    const row=node('article','',$('queue'))
    node('div','#'+t.id+' · '+(r?.title||t.target)+' · '+t.terms,row)
    node('small',(decisions[r?.decision]||'待审')+(submitted.has(r?.id)?' · 已提交版本':'')+(t.duplicate?' · 重复原件':''),row)
    node('button','核对资料',row).onclick=()=>act(()=>inspectTask(t))
    if(r?.decision==='checked'&&!submitted.has(r.id))choices.add(new Option('发布 #'+t.id+' '+r.title,r.id))
  }
  for(const e of active())choices.add(new Option('撤回 '+e.record+' '+JSON.parse(e.payload).title,e.record))
  if([...choices.options].some(o=>o.value===previous))choices.value=previous
  $('editions').replaceChildren()
  for(const e of data.editions){
    const row=node('article','',$('editions'))
    node('strong','v'+e.id+' · '+verbs[e.action]+' '+e.record+' '+(JSON.parse(e.payload).title||''),row)
    node('span',e.reason,row);node('small',date(e.created),row)
  }
}
const ef=$('editionForm')
ef.oninput=()=>{$('preview').hidden=$('confirmEdition').hidden=true}
ef.onsubmit=e=>{
  e.preventDefault();ef.oninput()
  act(async()=>{
    const selected=$('editionChoice').value
    const args={reason:ef.elements.reason.value,...(selected.startsWith('WL-')?{withdraw:selected}:{review:Number(selected)})}
    const p=await api('edition',args)
    $('preview').textContent=[verbs[p.action]+' '+p.record+' · '+p.title,'上一版 '+(p.previous||'无'),p.terms,
      '分发范围 '+({file:'含原件',text:'校正内容',catalog:'仅目录',none:'不再提供'})[p.access],
      '变动字段 '+p.changes.join('、'),p.reason].join('\n')
    $('preview').hidden=$('confirmEdition').hidden=false
    $('confirmEdition').onclick=()=>act(async()=>{
      ef.oninput()
      const version=await api('edition',{...args,confirm:p.confirm})
      ef.reset();$('message').textContent='本机馆藏已更新至 v'+version
    })
  })
}
$('downloadPackage').onclick=()=>act(async()=>{
  const res=await fetch('/package?since='+encodeURIComponent($('since').value),{headers:{'X-Token':token}})
  if(!res.ok)throw Error('版本或原件核验失败')
  const link=document.createElement('a')
  link.download='holdings-v'+(data.editions[0]?.id||0)+'.zip';link.href=URL.createObjectURL(await res.blob())
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)
})

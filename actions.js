// Dates match the deployment's UTC+8 form defaults.
function timestamp() {
  return new Date(Date.now()+8*3600000).toISOString().slice(0,19).replace('T',' ')
}

function hours(value) {
  if (value == null || String(value).trim()==='' || !Number.isFinite(Number(value)) || Number(value)<0)
    throw Error('禅道工时缺失或无效，未提交')
  return Number(value)
}

function taskFields(task,args) {
  const team=Object.keys(task.team ?? {}).length>0
  const currentConsumed=args.currentConsumed ?? (hours(task.estimate) || 1)
  const previous=hours(team ? task.myConsumed : task.consumed)
  const consumed=Math.round((previous+currentConsumed)*1000)/1000
  return {status:'done',currentConsumed,consumed,assignedTo:task.nextBy ?? '',
    finishedDate:timestamp().slice(0,10)}
}

function bugFields(page,args) {
  const builds=String(page.bug.openedBuild ?? '').split(',').map(x=>x.trim()).filter(Boolean)
  if (args.resolvedBuild==null && builds.length!==1)
    throw Error('影响版本为空或有多个，请用 resolvedBuild 指定一个解决版本 ID')
  const resolvedBuild=String(args.resolvedBuild ?? builds[0])
  if (!resolvedBuild || !Object.hasOwn(page.builds ?? {},resolvedBuild))
    throw Error('解决版本不在禅道可选列表中，请指定可用的 resolvedBuild')
  return {status:'resolved',resolution:'fixed',resolvedBuild,
    assignedTo:page.assignedTo ?? '',resolvedDate:timestamp()}
}

async function execute(client,kind,args) {
  const {id,dryRun=false,comment=''}=args
  const task=kind==='task'
  const route=(task?'task-finish-':'bug-resolve-')+id
  const page=await client.read(route)
  const row=page[kind]
  if (Number(row?.id)!==id || Number(row.deleted)>0) throw Error('记录不可用，未提交')
  if (task ? !['wait','doing','pause'].includes(row.status) : row.status!=='active')
    throw Error('当前状态 '+row.status+' 不允许该操作，未提交')
  const fields={...(task?taskFields(row,args):bugFields(page,args)),comment}
  const result={id,dryRun,title:task?row.name:row.title,previousStatus:row.status,fields}
  if (task) result.estimate=row.estimate
  else {
    result.openedBuild=row.openedBuild
    result.buildName=page.builds[fields.resolvedBuild]
  }
  if (dryRun) return result

  // Never retry a POST: even a timeout may mean the hours were recorded.
  let failure
  try {
    // ZenTao uses the request view type when building notification links.
    await client.request(route,new URLSearchParams(fields),'html')
  } catch(e) { failure=e.message }
  let after
  try {
    after=(await client.read(kind+'-view-'+id))[kind]
  } catch { throw Error('提交后无法回读，请在禅道核对，不要重复提交') }
  const matches=task
    ? Math.abs(Number(after?.consumed)-(hours(row.consumed)+fields.currentConsumed))<0.0005
    : after?.resolution==='fixed' && String(after.resolvedBuild)===fields.resolvedBuild
  if (Number(after?.id)!==id || after.status!==fields.status || !matches)
    throw Error('未确认预期结果，请先核对禅道记录，避免重复提交。'+(failure ?? '当前状态 '+after?.status))
  return {...result,verified:true,status:after.status,...(task?{totalConsumed:after.consumed}:{resolvedBuild:after.resolvedBuild})}
}

export function createActions(client) {
  let queue=Promise.resolve()
  return (kind,args)=>{
    const job=queue.then(()=>execute(client,kind,args))
    queue=job.catch(()=>{})
    return job
  }
}

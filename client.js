import {createHash} from 'node:crypto'
import {CookieJar} from 'tough-cookie'

const md5 = s => createHash('md5').update(s).digest('hex')
function strength(p) {
  const categories = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/]
  let score = Math.max(0, new Set(p.split('')).size - 4) - 2
  categories.forEach((re,i) => { if (re.test(p)) score += [3,4,4,5][i] })
  return p.length < 6 ? 0 : Math.min(2, Math.floor(score / 10))
}
class Expired extends Error {}
function decode(raw) {
  if (/^\s*</.test(raw) && /user-login|verifyRand/.test(raw)) throw new Expired()
  let obj
  try {
    obj = JSON.parse(raw)
    if (typeof obj.data === 'string' && /^[\s]*[\[{]/.test(obj.data)) obj.data = JSON.parse(obj.data)
  } catch { throw Error('禅道没有返回有效 JSON，请检查根地址和访问权限') }
  if (/user-login/.test(String(obj.locate || obj.data?.locate || ''))) throw new Expired()
  if (obj.result === 'fail' || obj.status === 'fail') throw Error('禅道拒绝请求，请检查登录信息或权限')
  return obj.data ?? obj
}
export class ZenTao {
  constructor({url,account,password,sid}) {
    const base = new URL(url)
    if (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost','127.0.0.1'].includes(base.hostname))) throw Error('请使用 HTTPS')
    if (base.username || base.password || base.search || base.hash || /\.html?$/.test(base.pathname)) throw Error('请填写禅道根地址')
    this.base = base.href.replace(/\/+$/, '') + '/'
    this.account = account
    this.password = password
    this.sid = sid
    this.jar = new CookieJar()
    this.queue = Promise.resolve()
    if (sid) {
      if (!/^[a-zA-Z0-9,-]+$/.test(sid)) throw Error('请只填写 zentaosid 的值')
      this.jar.setCookieSync('zentaosid='+sid+'; Path=/',this.base)
    }
  }
  async request(route, form, view = 'json') {
    const url = this.base + route + '.' + view
    const headers = {cookie:this.jar.getCookieStringSync(url),referer:this.base+'user-login.html','X-Requested-With':'XMLHttpRequest'}
    let res, raw
    try {
      res = await fetch(url,{headers,method:form?'POST':'GET',body:form,redirect:'manual',signal:AbortSignal.timeout(15000)})
      raw = await res.text()
    } catch { throw Error('禅道网络连接失败，请检查网络、VPN 和证书') }
    for (const cookie of res.headers.getSetCookie()) this.jar.setCookieSync(cookie,url,{ignoreError:true})
    if (res.status===401 || /user-login/.test(res.headers.get('location')||'')) throw new Expired()
    if (!res.ok) throw Error('禅道 HTTP '+res.status)
    // HTML actions can return a browser script. The caller verifies the record separately.
    if (view === 'html' && /^\s*</.test(raw) && !/user-login|verifyRand/.test(raw)) return
    return decode(raw)
  }
  async login() {
    if (!this.account || !this.password) throw Error('请先运行 npm run setup 配置禅道登录')
    this.jar = new CookieJar()
    const {rand} = await this.request('user-login')
    if (!/^\d+$/.test(String(rand))) throw Error('登录页缺少随机数 rand')
    const form = new URLSearchParams({account:this.account,password:md5(md5(this.password)+rand),
      verifyRand:String(rand),passwordStrength:String(strength(this.password)),referer:this.base,keepLogin:'off'})
    const result = await this.request('user-login',form)
    if (result.result==='fail' || result.status==='fail') throw Error('登录失败，请检查本地账号或改用会话')
    this.loggedIn = true
  }
  read(route) {
    const job = this.queue.then(async()=>{
      const fresh = !this.sid && !this.loggedIn
      try {
        if (fresh) await this.login()
        return await this.request(route)
      } catch(e) {
        if (!(e instanceof Expired)) throw e
        if (this.sid) throw Error('会话失效，请运行 npm run setup 更新 zentaosid 并重启 MCP')
        if (fresh) throw Error('未获得有效会话，请检查登录方式')
        this.loggedIn = false
        await this.login()
        return this.request(route)
      }
    })
    this.queue = job.catch(()=>{})
    return job.catch(e=>{if(e instanceof Expired) throw Error('登录失败或会话已失效'); throw e})
  }
  async list(kind,{page,pageSize}) {
    const data = await this.read('my-'+kind+'-assignedTo-id_desc-0-'+pageSize+'-'+page)
    const rows = data[kind+'s']
    if (!rows || typeof rows !== 'object') throw Error('未找到列表，请检查禅道权限或版本')
    const fields = ['id','name','title','status','pri','severity','project','product','module','branch','assignedTo','deadline','estimate','consumed','left','openedDate']
    const items = Object.values(rows).map(row=>Object.fromEntries(fields.filter(k=>k in row).map(k=>[k,row[k]])))
    // The 11.7 "my" endpoints only include IDs. Resolve each distinct
    // project, product branch and module once within this page.
    const names = new Map()
    const modules = new Map()
    for (const item of items) {
      const task = kind === 'task'
      const field = task ? 'projectName' : 'branchName'
      const key = task ? item.project : item.branch
      const scope = task ? String(key) : item.product + ':' + key
      const moduleKey = String(item.module)
      if ((key != null && !names.has(scope)) ||
          (Number(item.module) > 0 && !modules.has(moduleKey))) {
        const detail = await this.detail(kind,Number(item.id))
        if (String(detail[task ? 'project' : 'branch']) === String(key) &&
            (task || String(detail.product) === String(item.product))) {
          names.set(scope,detail[field])
        }
        if (String(detail.module) === moduleKey) {
          modules.set(moduleKey,{moduleName:detail.moduleName,modulePath:detail.modulePath})
        }
      }
      item[field] = names.get(scope) ?? null
      Object.assign(item,modules.get(moduleKey) ?? {moduleName:null,modulePath:[]})
    }
    return {page,pageSize,total:data.pager?.recTotal ?? null,items}
  }
  async detail(kind,id) {
    const data = await this.read(kind+'-view-'+id)
    if (Number(data[kind]?.id)!==id) throw Error('未找到记录或无权查看')
    const row = data[kind]
    const path = Object.values(data.modulePath || {}).filter(node=>node?.name)
    const moduleName = path.find(node=>String(node.id)===String(row.module))?.name
      ?? data.storyModule?.name ?? data.bugModule?.name ?? row.moduleName ?? null
    const modulePath = path.map(node=>node.name)
    const owner = kind === 'task'
      ? {projectName:data.project?.name ?? row.projectName ?? null}
      : {branchName:data.branches?.[row.branch] ?? data.branchName ?? row.branchName ?? null}
    if (kind==='story') {
      owner.productName=data.product?.name ?? row.productName ?? null
      owner.planTitles=typeof row.planTitle==='string' ? [row.planTitle].filter(Boolean) : Object.values(row.planTitle ?? {})
    }
    return {...row,...owner,moduleName,modulePath,url:this.base+kind+'-view-'+id+'.html'}
  }
}

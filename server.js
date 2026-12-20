#!/usr/bin/env node
import {createActions} from './actions.js'
import {detailContent} from './images.js'
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js'
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {z} from 'zod'
import {readFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {ZenTao} from './client.js'

const env = process.env
let config = {}
if (!env.ZENTAO_SID && !env.ZENTAO_PASSWORD) {
  try { config = JSON.parse(readFileSync(homedir()+'/.config/zentao-legacy-mcp/config.json','utf8')) }
  catch(e) { if(e.code!=='ENOENT') throw Error('无法读取本地禅道配置') }
}
const url = config.url ?? env.ZENTAO_URL
if (!url) throw Error('请运行 npm run setup 或设置 ZENTAO_URL 和登录凭据')
const client = new ZenTao({
  url,
  account:config.account ?? env.ZENTAO_ACCOUNT,
  password:config.password ?? env.ZENTAO_PASSWORD,
  sid:config.sid ?? env.ZENTAO_SID
})
const {name, version} = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
const server = new McpServer({name, version})
function register(name,description,inputSchema,run,readOnly=true) {
  server.registerTool(name,{description,inputSchema,annotations:{readOnlyHint:readOnly,destructiveHint:!readOnly}},async args=>{
    try {
      return {content:await run(args)}
    } catch(e) {
      return {isError:true,content:[{type:'text',text:e.message}]}
    }
  })
}
for (const [kind,title] of [['task','任务'],['bug','Bug']]) {
  register('get_my_'+kind+'s','列出禅道指派给我的'+title+'，按 ID 倒序，含模块名称、路径及任务所属项目或 Bug 所属分支',{
    page:z.number().int().min(1).max(100000).default(1),
    pageSize:z.number().int().min(1).max(100).default(20)
  },async args=>[{type:'text',text:JSON.stringify(await client.list(kind,args))}])
  register('get_'+kind,'按 ID 读取禅道'+title+'详情、所属模块、项目或分支和原文链接，自动返回正文图片',{
    id:z.number().int().positive().max(2147483647),
    ...(kind==='task'?{includeStory:z.boolean().default(true).describe('附带最新关联需求详情')}: {})
  },({id,includeStory})=>detailContent(client,kind,id,includeStory))
}
register('get_story','读取禅道需求、验收标准、关联任务及正文图片',{
  id:z.number().int().positive().max(2147483647)
},({id})=>detailContent(client,'story',id))
const action=createActions(client)
const common={
  id:z.number().int().positive().max(2147483647),
  comment:z.string().max(10000).optional(),
  dryRun:z.boolean().default(false).describe('true 仅预览，不提交')
}
function submit(kind) {
  return async args=>[{type:'text',text:JSON.stringify(await action(kind,args))}]
}
register('finish_task','完成禅道任务并登记本次工时。默认使用最初预计工时，预计为 0 时记 1 小时。默认实际提交。',{
  ...common,currentConsumed:z.number().positive().multipleOf(0.001).finite().optional().describe('本次消耗的小时数')
},submit('task'),false)
register('resolve_bug','将激活的 Bug 标记为已解决（fixed），默认解决版本与影响版本一致。默认实际提交。',{
  ...common,resolvedBuild:z.union([z.string().regex(/^(?:[0-9]+|trunk)$/),z.number().int().positive()]).optional().describe('解决版本 ID 或 trunk')
},submit('bug'),false)
await server.connect(new StdioServerTransport())

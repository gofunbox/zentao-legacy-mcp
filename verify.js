import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {fileURLToPath} from 'node:url'
const client = new Client({name:'local-check',version:'1'})
async function read(name,args) {
  const r = await client.callTool({name,arguments:args})
  if (r.isError) throw Error(r.content[0].text)
  return JSON.parse(r.content[0].text)
}
try {
  await client.connect(new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('./server.js',import.meta.url))],env:Object.fromEntries(Object.entries(process.env).filter(([k])=>k.startsWith('ZENTAO_')))}))
  for (const kind of ['task','bug']) {
    const list = 'get_my_'+kind+'s'
    const {items} = await read(list,{pageSize:1})
    console.log(list+' 读取成功')
    if(items.length) {
      await read('get_'+kind,{id:Number(items[0].id)})
      console.log('get_'+kind+' 读取成功')
    } else console.log('列表为空，跳过详情验证')
  }
} catch(e) {
  console.error(e.message)
  process.exitCode=1
} finally { await client.close() }

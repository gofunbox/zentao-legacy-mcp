import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {ZenTao} from './client.js'
const md5 = s=>createHash('md5').update(s).digest('hex')
test('MCP stdio + ZenTao 11.7',async t=>{
  let logins = 0, expired = false
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const requests = []
  const writes=[]
  const task={id:70,status:'doing',estimate:'0',consumed:'2',nextBy:'tester',name:'测试'}
  const bug={id:80,status:'active',openedBuild:'42',title:'测试'}
  const http = createServer(async(req,res)=>{
    function send(data){res.end(JSON.stringify({status:'success',data:JSON.stringify(data)}))}
    if(req.url==='/user-login.json'){
      if(req.method==='GET'){
        res.setHeader('Set-Cookie','zentaosid=start; HttpOnly; Path=/')
        return send({rand:123456})
      }
      let raw=''
      for await(const chunk of req) raw+=chunk
      const form = new URLSearchParams(raw)
      if(req.headers.cookie!=='zentaosid=start' || form.get('account')!=='demo' || form.get('password')!==md5(md5('sample')+'123456') || form.get('verifyRand')!=='123456' || !form.has('passwordStrength')) return res.end('{"result":"fail"}')
      logins++
      expired=false
      res.setHeader('Set-Cookie','zentaosid=valid; Path=/')
      return res.end('{"result":"success","locate":"/"}')
    }
    if(expired || req.headers.cookie!=='zentaosid=valid') return res.end("<script>self.location='/user-login-abc.json'</script>")
    requests.push(req.url)
    const suffix=req.method==='GET' ? '.json' : '.html'
    if (req.url==='/task-finish-70'+suffix || req.url==='/bug-resolve-80'+suffix) {
      if(req.method==='GET') return send({task,bug,assignedTo:'qa',builds:{42:'1.2.0',trunk:'主干'}})
      let body=''
      for await(const chunk of req) body+=chunk
      const fields=Object.fromEntries(new URLSearchParams(body))
      writes.push(fields)
      Object.assign(req.url.startsWith('/task')?task:bug,fields)
      if(req.url.startsWith('/task')) return res.end('<script>parent.location.href="/task-view-70.html"</script>')
      return res.end('{"result":"success"}')
    }
    switch(req.url){
      case '/bug-view-80.json':return send({bug})
      case '/task-view-70.json':return send({task})
      case '/file-read-1.png':
      case '/file-read-2.png':
        res.setHeader('Content-Type','image/png')
        return res.end(Buffer.from(png,'base64'))
      case '/file-read-3.png':
        res.writeHead(302,{Location:'/unexpected'})
        return res.end()
      case '/task-view-9.json':return send({task:{id:9,
        desc:'<img src="/file-read-1.png"><img src="file-read-1.png?v=2"><img src="/file-read-3.png"><img src="/unexpected"><img src="https://example.org/file-read-4.png">',
        storySpec:'<IMG SRC=file-read-2.png>',storyVerify:'<img src="/file-read-2.png">'}})
      case '/bug-view-10.json':return send({bug:{id:10,steps:'<img src="/file-read-1.png">'}})
      case '/my-task-assignedTo-id_desc-0-20-1.json':return send({tasks:[{id:7,project:'21',module:'23',name:'任务'}],pager:{recTotal:1}})
      case '/my-bug-assignedTo-id_desc-0-5-2.json':return send({bugs:{8:{id:8,product:'16',branch:'11',module:'24',title:'Bug'}}})
      case '/story-view-30.json':return send({product:{name:'产品'},branches:{2:'分支'},story:{id:30,branch:2,planTitle:{1:'计划'},spec:'需求',verify:'<img src="/file-read-2.png">'}})
      case '/task-view-7.json':return send({project:{name:'迭代'},modulePath:[{id:'22',name:'示例模块'},{id:'23',name:'子模块'}],task:{id:'7',story:'30',project:'21',module:'23',desc:'内容'}})
      case '/bug-view-8.json':return send({branches:{11:'APP'},modulePath:[{id:'24',name:'系统设置'}],bug:{id:8,product:'16',branch:'11',module:'24',steps:'复现'}})
      default:res.writeHead(403);res.end()
    }
  })
  await new Promise(resolve=>http.listen(0,'127.0.0.1',resolve))
  t.after(()=>http.close())
  const url='http://127.0.0.1:'+http.address().port
  const client=new Client({name:'test',version:'1'})
  await client.connect(new StdioClientTransport({command:process.execPath,args:['server.js'],env:{ZENTAO_URL:url,ZENTAO_ACCOUNT:'demo',ZENTAO_PASSWORD:'sample'}}))
  t.after(()=>client.close())
  const tools=(await client.listTools()).tools
  assert.deepEqual(tools.map(t=>t.name).sort(),['finish_task','get_bug','get_my_bugs','get_my_tasks','get_story','get_task','resolve_bug'])
  for (const tool of tools) assert.equal(tool.annotations.readOnlyHint,tool.name.startsWith('get_'))
  async function call(name,args={}){
    const r=await client.callTool({name,arguments:args})
    assert.ok(!r.isError,r.content[0].text)
    return JSON.parse(r.content[0].text)
  }
  assert.equal((await call('get_my_tasks')).items[0].name,'任务')
  assert.equal((await call('get_task',{id:7})).desc,'内容')
  const story=await call('get_story',{id:30})
  assert.equal(story.productName,'产品')
  assert.deepEqual(story.planTitles,['计划'])
  assert.equal(story.images[0].field,'verify')
  const linked=await call('get_task',{id:7})
  assert.equal(linked.storyDetail.spec,'需求')
  assert.equal(linked.images[0].field,'storyDetail.verify')
  assert.equal((await call('get_task',{id:7,includeStory:false})).storyDetail,undefined)
  expired=true
  assert.equal((await call('get_my_bugs',{page:2,pageSize:5})).items[0].id,8)
  assert.equal((await call('get_bug',{id:8})).steps,'复现')
  const listedTask=(await call('get_my_tasks')).items[0]
  assert.equal(listedTask.projectName,'迭代')
  assert.equal(listedTask.moduleName,'子模块')
  assert.deepEqual(listedTask.modulePath,['示例模块','子模块'])
  const listedBug=(await call('get_my_bugs',{page:2,pageSize:5})).items[0]
  assert.equal(listedBug.branchName,'APP')
  assert.equal(listedBug.moduleName,'系统设置')
  assert.equal(logins,2)
  const preview=await call('finish_task',{id:70,dryRun:true,currentConsumed:1.5})
  assert.equal(preview.fields.consumed,3.5)
  assert.equal((await call('resolve_bug',{id:80,dryRun:true,resolvedBuild:'trunk'})).buildName,'主干')
  assert.equal(writes.length,0)
  const done=await call('finish_task',{id:70,comment:'完成'})
  assert.deepEqual(requests.slice(-3),['/task-finish-70.json','/task-finish-70.html','/task-view-70.json'])
  assert.equal(done.verified,true)
  assert.equal(writes[0].currentConsumed,'1')
  assert.equal(writes[0].consumed,'3')
  assert.equal(writes[0].status,'done')
  assert.equal(writes[0].assignedTo,'tester')
  assert.equal(writes[0].comment,'完成')
  assert.ok((await client.callTool({name:'finish_task',arguments:{id:70}})).isError)
  bug.openedBuild='42,trunk'
  assert.ok((await client.callTool({name:'resolve_bug',arguments:{id:80}})).isError)
  bug.openedBuild='42'
  assert.equal((await call('resolve_bug',{id:80})).verified,true)
  assert.deepEqual(requests.slice(-3),['/bug-resolve-80.json','/bug-resolve-80.html','/bug-view-80.json'])
  assert.equal(writes[1].resolution,'fixed')
  assert.equal(writes[1].resolvedBuild,'42')
  assert.equal(writes[1].status,'resolved')
  assert.equal(writes[1].assignedTo,'qa')
  assert.ok((await client.callTool({name:'resolve_bug',arguments:{id:80}})).isError)
  assert.equal(writes.length,2)
  const result=await client.callTool({name:'get_task',arguments:{id:9}})
  const meta=JSON.parse(result.content[0].text)
  assert.deepEqual(result.content.map(x=>x.type),['text','image','image'])
  assert.equal(meta.skippedImages,2)
  assert.equal(meta.images[1].error,'HTTP 302')
  assert.equal(meta.images[2].field,'storySpec')
  assert.equal(meta.images[2].contentIndex,2)
  assert.equal(requests.filter(x=>x==='/file-read-1.png').length,1)
  assert.ok(!requests.includes('/unexpected'))
  const bugResult=await client.callTool({name:'get_bug',arguments:{id:10}})
  assert.deepEqual(bugResult.content[1],{type:'image',mimeType:'image/png',data:png})
  assert.ok((await client.callTool({name:'get_bug',arguments:{id:-1}})).isError)
  assert.ok((await client.callTool({name:'get_task',arguments:{id:999}})).isError)
  assert.equal((await new ZenTao({url,sid:'valid'}).detail('task',7)).id,'7')
  await assert.rejects(new ZenTao({url,sid:'invalid'}).detail('task',7),/失效/)
  await assert.rejects(new ZenTao({url,account:'demo',password:'wrong'}).detail('task',7),/拒绝/)
})

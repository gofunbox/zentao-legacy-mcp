import {parseFragment} from 'parse5'

const MAX_BYTES = 8 * 1024 * 1024
const MAX_IMAGES = 10

function *sources(html) {
  const stack = [parseFragment(html)]
  while (stack.length) {
    const node = stack.pop()
    if (node.tagName === 'img') {
      const src = node.attrs.find(a=>a.name==='src')?.value?.trim()
      if (src) yield src
    }
    const children = node.childNodes ?? []
    for (let i=children.length-1;i>=0;i--) stack.push(children[i])
  }
}

// Never let an HTML author turn a read-only tool into an arbitrary
// authenticated GET. Only known image routes inside this installation.
function imageURL(src,base) {
  const url = new URL(src,base)
  url.hash = ''
  if (!url.href.startsWith(base) || url.username || url.password) return null
  const path = url.pathname.slice(new URL(base).pathname.length)
  if (!/^(?:file-read-\d+|data\/upload\/(?:[\w-]+\/)*[\w.-]+)\.(?:png|jpe?g|gif|webp)$/i.test(path)) return null
  url.search = ''
  return url
}

function mime(bytes) {
  if (bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a') return 'image/png'
  if (bytes.subarray(0,3).toString('hex')==='ffd8ff') return 'image/jpeg'
  if (/^GIF8[79]a/.test(bytes.toString('ascii',0,6))) return 'image/gif'
  if (bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') return 'image/webp'
  throw Error('未返回支持的图片，可能会话失效')
}

async function download(client,url,remaining,signal) {
  const res = await fetch(url,{redirect:'manual',signal,headers:{
    cookie:client.jar.getCookieStringSync(url.href)
  }})
  if (!res.ok || !res.body || Number(res.headers.get('content-length'))>remaining) {
    await res.body?.cancel()
    throw Error(res.ok?'超过图片大小限制':'HTTP '+res.status)
  }
  const chunks=[]
  let size=0
  for await (const chunk of res.body) {
    size+=chunk.length
    if (size>remaining) throw Error('超过图片大小限制')
    chunks.push(chunk)
  }
  const bytes=Buffer.concat(chunks)
  return {bytes,mimeType:mime(bytes)}
}

export async function detailContent(client,kind,id,includeStory=true) {
  const detail=await client.detail(kind,id)
  const fields=kind==='story'?['spec','verify']:kind==='task'?['desc']:['steps']
  if (kind==='task' && includeStory) {
    fields.push('storySpec','storyVerify')
    const storyId=Number(detail.story)
    if (Number.isSafeInteger(storyId) && storyId>0) {
      try {
        detail.storyDetail=await client.detail('story',storyId)
        fields.push('storyDetail.spec','storyDetail.verify')
      } catch {
        detail.storyError='关联需求读取失败，请检查权限或单独调用 get_story'
      }
    }
  }
  const images=[], blocks=[], seen=new Set()
  let remaining=MAX_BYTES, skipped=0
  const signal=AbortSignal.timeout(15000)
  for (const field of fields) {
    const html=field.split('.').reduce((obj,key)=>obj?.[key],detail)
    if (typeof html!=='string') continue
    for (const src of sources(html)) {
      const url=URL.canParse(src,client.base) && imageURL(src,client.base)
      if (!url) { skipped++; continue }
      if (seen.has(url.href)) continue
      seen.add(url.href)
      if (images.length>=MAX_IMAGES || !remaining || signal.aborted) { skipped++; continue }
      const entry={field,src}
      images.push(entry)
      try {
        const {bytes,mimeType}=await download(client,url,remaining,signal)
        remaining-=bytes.length
        entry.contentIndex=blocks.length+1
        entry.mimeType=mimeType
        blocks.push({type:'image',mimeType,data:bytes.toString('base64')})
      } catch(e) {
        entry.error=signal.aborted?'图片请求超时':e.message
      }
    }
  }
  return [{type:'text',text:JSON.stringify({...detail,images,skippedImages:skipped})},...blocks]
}

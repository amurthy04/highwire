// Serve Vite's compiled app and the local, read-only map assets together.
import { createServer } from 'node:http'
import { open, realpath } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'

const gameRoot=fileURLToPath(new URL('.',import.meta.url))
const types={
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.json':'application/json','.txt':'text/plain; charset=utf-8',
  '.svg':'image/svg+xml','.woff':'font/woff','.woff2':'font/woff2','.webp':'image/webp',
  '.png':'image/png','.jpg':'image/jpeg','.mp3':'audio/mpeg','.glb':'model/gltf-binary',
  '.wasm':'application/wasm'
}
function decodePath(url){
  const path=decodeURIComponent(url.split('?',1)[0])
  if (path==='/') return 'index.html'
  if (!path.startsWith('/') || /[\\\u0000-\u001f]/.test(path))return
  const components=path.slice(1).split('/')
  if (components.some(part=>!part||part[0]==='.'))return
  return components.join('/')
}
function rangeBounds(range,size){
  if(!range)return [0,size-1]
  const m=/^bytes=([0-9]*)-([0-9]*)$/.exec(range)
  if(!m||(!m[1]&&!m[2]))return
  const a=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]))
  const b=m[1]&&m[2]?Math.min(Number(m[2]),size-1):size-1
  if(a<=b&&b<size)return [a,b]
}
async function locate(roots,name){
  for(const root of roots){
    let file
    try{
      const onDisk=await realpath(join(root,name))
      if(!onDisk.startsWith(root+sep))continue
      file=await open(onDisk,'r')
      const info=await file.stat()
      if(info.isFile())return {file,info}
      await file.close()
    }catch(e){
      if(file)await file.close()
      if(!['ENOENT','ENOTDIR','EACCES','ELOOP'].includes(e.code))throw e
    }
  }
}

export async function createGameServer(root=gameRoot){
  const roots=await Promise.all(['dist','public'].map(name=>realpath(join(root,name))))
  const app=await locate(roots.slice(0,1),'index.html')
  if(!app)throw new Error('Build the game with npm run build before starting it.')
  await app.file.close()
  return createServer(async(req,res)=>{
    const empty=(code,headers={})=>{res.writeHead(code,headers);res.end()}
    if(req.method!=='GET'&&req.method!=='HEAD')return empty(405,{Allow:'GET, HEAD'})
    let name
    try{name=decodePath(req.url)}catch{return empty(400)}
    if(!name)return empty(404)
    let handle
    try{
      const found=await locate(roots,name)
      if(!found)return empty(404)
      const {file,info}=found
      handle=file
      const {size,mtimeMs}=info
      const etag='"'+size.toString(16)+'-'+Math.trunc(mtimeMs).toString(16)+'"'
      const cache=name.startsWith('assets/')&&/-[0-9a-z_-]{8,}\.(?:css|js)$/i.test(name)
          ?'private, max-age=31536000, immutable':'private, no-cache'
      const headers={
        'X-Content-Type-Options':'nosniff','Content-Type':types[extname(name)]||'application/octet-stream',
        'Accept-Ranges':'bytes','Cache-Control':cache,'ETag':etag,'Referrer-Policy':'no-referrer'
      }
      if(req.headers['if-none-match']===etag)return empty(304,headers)
      const range=req.headers['if-range']&&req.headers['if-range']!==etag?undefined:req.headers.range
      const bounds=rangeBounds(range,size)
      if(!bounds)return empty(416,{'Content-Range':'bytes */'+size})
      const [start,end]=bounds
      headers['Content-Length']=end-start+1
      if(range)headers['Content-Range']='bytes '+start+'-'+end+'/'+size
      res.writeHead(range?206:200,headers)
      if(!size||req.method==='HEAD'){res.end();return}
      // The game handles compression of its binary surveys itself.
      await pipeline(file.createReadStream({start,end,autoClose:false}),res)
    }catch(error){
      if(!res.headersSent)empty(500)
      else res.destroy()
    }finally{if(handle)await handle.close().catch(()=>{})}
  })
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const port=Number(process.env.PORT||49271),host=process.env.HOST||'127.0.0.1'
  const server=await createGameServer()
  server.on('error',error=>{console.error(error.message);process.exitCode=1})
  server.listen(port,host,()=>console.log('Highwire is running at http://'+host+':'+server.address().port+'/'))
}

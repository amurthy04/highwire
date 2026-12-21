import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {createGameServer} from '../server.mjs'
import {mkdtemp,writeFile,mkdir,symlink,rm} from 'node:fs/promises'
import {join} from 'node:path'

let base:string,root:string,server:Awaited<ReturnType<typeof createGameServer>>
const get=(path:string,opts?:RequestInit)=>fetch(base+path,opts)

before(async()=>{
  root=await mkdtemp(join(process.cwd(),'server-test-'))
  await mkdir(join(root,'dist','assets'),{recursive:true})
  await mkdir(join(root,'public','geo'),{recursive:true})
  await writeFile(join(root,'dist','index.html'),'<div>Highwire</div>')
  await writeFile(join(root,'dist','assets','main-12345678.js'),'const game=42')
  await writeFile(join(root,'public','geo','midtown.bin'),Buffer.from([31,139,8,0,1,2,3,4]))
  await writeFile(join(root,'outside.txt'),'private')
  await symlink(join(root,'outside.txt'),join(root,'public','escape.txt'))
  server=await createGameServer(root)
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
  base='http://127.0.0.1:'+server.address().port
})
after(async()=>{
  if(server)await new Promise<void>(resolve=>server.close(resolve))
  if(root)await rm(root,{force:true,recursive:true})
})
test('production serves built scripts and public data without changing tile bytes',async()=>{
  assert.equal(await (await get('/?quality=high')).text(),'<div>Highwire</div>')
  const script=await get('/assets/main-12345678.js')
  assert.match(script.headers.get('Content-Type')||'',/javascript/)
  assert.match(script.headers.get('Cache-Control')||'',/immutable/)
  await script.text()
  const res=await get('/geo/midtown.bin')
  assert.equal(res.headers.get('Content-Encoding'),null)
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())],[31,139,8,0,1,2,3,4])
  const tag=res.headers.get('etag')!
  assert.equal((await get('/geo/midtown.bin',{headers:{'If-None-Match':tag}})).status,304)
})
test('ranged audio and binary requests support closed, open and suffix reads',async()=>{
  for(const [range,bytes] of [['bytes=1-2',[139,8]],['bytes=-3',[2,3,4]],['bytes=6-',[3,4]]] as const){
    const r=await get('/geo/midtown.bin',{headers:{Range:range}})
    assert.equal(r.status,206)
    assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],bytes)
  }
  for(const range of ['bytes=9-','bytes=5-1','bytes=-','bytes=1-2,2-4'])
    assert.equal((await get('/geo/midtown.bin',{headers:{Range:range}})).status,416)
  const head=await get('/geo/midtown.bin',{method:'HEAD'})
  assert.equal(head.headers.get('Content-Length'),'8')
  assert.equal(await head.text(),'')
})
test('server exposes only build and public files, with no directory listing', async()=>{
  for(const path of ['/outside.txt','/escape.txt','/geo/%2e%2e%2f%2e%2e%2foutside.txt','/geo/','/dist/index.html','/%00','/%5C','/.hidden'])
    assert.equal((await get(path)).status,404,path)
  assert.equal((await get('/%QQ')).status,400)
  assert.equal((await get('/',{method:'POST'})).status,405)
})

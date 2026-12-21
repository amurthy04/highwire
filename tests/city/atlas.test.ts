import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import atlas from '../../src/city/atlas.json'
import scatter from '../../src/city/scatter.json'
import {nearestField,ProbeStream,readScatter} from '../../src/city/irradiance'

const bytes=(path:string)=>readFileSync('public/city/'+path)
const midtown=atlas.find(a=>a.id==='midtown')!
const princeton=atlas.find(a=>a.id==='princeton')!

test('the diffuse path bakes match the 12 signed transport fields and local height datums',()=>{
  assert.equal(atlas.length,12)
  assert.deepEqual(Object.keys(scatter).sort(),atlas.map(a=>a.id).sort())
  for(const a of atlas){
    const packed=bytes(a.id+'.scatter')
    const signature=createHash('sha256').update(packed).digest('hex')
    assert.equal(signature,scatter[a.id as keyof typeof scatter],a.id)
    const raw=gunzipSync(packed)
    const data=raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length) as ArrayBuffer
    assert.equal(readScatter(data,a).length,4*256*256*24)
    assert.throws(()=>readScatter(data,{...a,datum:a.datum+1}))
    assert.throws(()=>readScatter(data,{...a,features:a.features+1}))
    assert.throws(()=>readScatter(data.slice(0,96),a))
  }
})

test('switch adjoining light fields inside the border fade without oscillating on the seam',()=>{
  let pairs=0
  for(let i=0;i<atlas.length;i++)for(let j=i+1;j<atlas.length;j++){
    const a=atlas[i],b=atlas[j]
    const dx=b.x-a.x,dz=b.z-a.z
    if(Math.max(Math.abs(dx),Math.abs(dz))!==2048)continue
    pairs++
    for(const [prev,next] of [[a,b],[b,a]])for(const metres of [0,2,10,30,64]){
      const x=(a.x+b.x)/2+(Math.abs(dx)===2048?Math.sign(next.x-prev.x)*metres:0)
      const z=(a.z+b.z)/2+(Math.abs(dz)===2048?Math.sign(next.z-prev.z)*metres:0)
      assert.equal(nearestField(x,z,prev.id)?.id,metres<6?prev.id:next.id)
    }
  }
  assert.equal(pairs,6)
  assert.equal(nearestField(8888888,8888888),undefined)
})

test('compact fallback keeps the path field, swaps both textures on travel and frees them outside coverage',async t=>{
  const lights=new ProbeStream('high'),u=lights.uniforms
  const requests:string[]=[]
  t.after(()=>lights.dispose())
  t.mock.method(console,'warn',()=>{})
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    const file=url.split('?')[0].slice('/city/'.length)
    requests.push(file)
    if(!file.endsWith('-lite.gi')&&!file.endsWith('.scatter'))return new Response(null,{status:404})
    return new Response(bytes(file))
  })
  await lights.focus(midtown,true)
  assert.equal(requests.length,3)
  assert.equal(lights.state,'midtown:128+paths')
  const old=u.uTransport.value,oldPaths=u.uScatter.value
  assert.equal(old.image.width,128)
  assert.equal(oldPaths.image.width,256)
  let disposed=0
  for(const texture of [old,oldPaths])texture.addEventListener('dispose',()=>{disposed++})
  await lights.focus(midtown)
  assert.equal(requests.length,3)
  await lights.focus(princeton)
  assert.equal(u.uTransport.value,old)
  assert.equal(u.uScatter.value,oldPaths)
  assert.equal(disposed,0)
  for(let i=0;i<65;i++)lights.update(1/60,princeton)
  assert.equal(disposed,2)
  assert.equal(lights.region,'princeton')
  assert.equal(u.uGIWeight.value,1)
  assert.ok(Math.abs(u.uLevels.value.x-princeton.datum-1.15)<.001)
  for(let i=0;i<25;i++)lights.update(1/60,{x:-27765,z:16532})
  assert.equal(lights.region,undefined)
  assert.equal(u.uGIWeight.value,0)
  assert.equal(u.uTransport.value.image.width,1)
  assert.equal(u.uScatter.value.image.width,1)
})

test('late loads cannot overwrite a snapped destination or trigger repeated requests',async t=>{
  const lights=new ProbeStream('low')
  t.after(()=>lights.dispose())
  let release!:()=>void
  const delayed=new Promise<void>(r=>{release=r})
  const requests:string[]=[]
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    const file=url.split('?')[0].slice('/city/'.length)
    requests.push(file)
    if(file==='midtown-lite.gi')await delayed
    return new Response(bytes(file))
  })
  const late=lights.focus(midtown)
  const travel=lights.focus(princeton)
  assert.equal(lights.focus(princeton,true),travel)
  await lights.ready
  assert.equal(lights.region,'princeton')
  assert.equal(lights.uniforms.uGIWeight.value,1)
  release()
  await late
  assert.equal(lights.state,'princeton:128')
  assert.deepEqual(requests,['midtown-lite.gi','princeton-lite.gi'])
  lights.dispose()
  await lights.focus(midtown)
  assert.equal(requests.length,2)
  assert.equal(lights.state,'local')
})

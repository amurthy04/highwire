import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {BufferGeometry,Mesh,Scene} from 'three'
import {loadTile} from '../../src/geo'
import {removeBridgeFootprints} from '../../src/bridges'
import {exclusions,infillLots,lotKey,type LotsJob,type LotsResult} from '../../src/city/lots'
import {Neighbourhood} from '../../src/city/neighbourhood'
import {build,type PackedBatch} from '../../src/city/kernel'

test('Restored terraces use their original survey cell and exclude active skyline and bridge geometry',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  for(const [tx,tz] of [[1,-1],[2,0]]){
    const tile=removeBridgeFootprints(await loadTile(tx,tz,'distant'))
    const skyline=build({id:0,tx,tz,buildings:tile.buildings,quality:'low',detail:false})
    assert.ok(!skyline.error)
    const denied=exclusions(tile,skyline.culled??[])
    const present=new Set(tile.buildings.filter(b=>!skyline.culled?.includes(b.id)).map(b=>b.id))
    let count=0
    for(let j=0;j<16;j++){
      const x=4*tx+j%4,z=4*tz+Math.floor(j/4)
      const raw=removeBridgeFootprints(await loadTile(x,z))
      const skip=Uint32Array.from(denied[j])
      for(const id of skip)assert.ok(present.has(id))
      const lots=infillLots(raw.buildings,skip,'low')
      assert.ok(lots.every(b=>b.ownerX===x&&b.ownerZ===z&&!present.has(b.id)))
      assert.ok(infillLots(raw.buildings,skip,'high').length>=lots.length)
      count+=lots.length
    }
    assert.ok(count>1000,'Additional Long Island City lots '+count)
  }
})

test('A travel cancellation cannot resurrect a stale cell. Detail cover and geometry disposal are atomic',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  const tile=await loadTile(1,-1,'distant')
  const jobs:LotsJob[]=[]
  let created=0,disposed=0
  let deliver:(r:LotsResult)=>void
  const original=Object.getOwnPropertyDescriptor(globalThis,'Worker')
  class FakeWorker {
    onmessage?:(e:{data:LotsResult})=>void
    constructor(){deliver=data=>this.onmessage?.({data})}
    postMessage(job:LotsJob){jobs.push(job)}
    terminate(){}
  }
  Object.defineProperty(globalThis,'Worker',{value:FakeWorker,configurable:true})
  try {
    const scene=new Scene(),cover=new Set<number>()
    const a=new Neighbourhood(scene,'high',cover,()=>{
      const g=new BufferGeometry()
      g.addEventListener('dispose',()=>disposed++)
      created++
      return new Mesh(g)
    })
    const answer=()=>deliver({id:jobs.shift()!.id,count:12,batch:{} as PackedBatch})
    a.add(0,tile,[])
    a.update(3050,-920)
    assert.equal(jobs.length,2)
    a.remove(0)
    a.add(1,tile,[])
    a.update(3050,-920)
    answer();answer()
    assert.equal(created,0)
    const first=jobs[0]
    const key=lotKey(first.x,first.z)
    cover.add(key);a.show(key,false)
    answer()
    assert.equal(scene.children[0].visible,false)
    cover.delete(key);a.show(key,true)
    assert.equal(scene.children[0].visible,true)
    a.update(3050,-920)
    while(jobs.length)answer()
    assert.equal(a.pending,0)
    assert.equal(a.stats.count,16*12)
    a.update(9034,13891)
    assert.equal(disposed,created)
    assert.equal(scene.children.length,0)
    a.dispose()
  }finally{
    if(original)Object.defineProperty(globalThis,'Worker',original)
    else Reflect.deleteProperty(globalThis,'Worker')
  }
})

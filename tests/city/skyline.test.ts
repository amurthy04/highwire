import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {loadTile,type Building} from '../../src/geo'
import {loadTerrain,elevateTile} from '../../src/terrain'
import {loadRoofs,applySurveys} from '../../src/world/roofs'
import {measuredProfiles} from '../../src/city/surveys'
import {skylineRoof} from '../../src/city/skyline'
import {build} from '../../src/city/kernel'
import crowns from '../../src/city/skyline-roofs.json'

function signature(b:Building){
  const ground=b.ground??0
  return b.points.map(v=>Math.round(v*10)).join(',')+'/'+b.roofY?.map(v=>Math.round((v-ground)*20)).join(',')
}

test('far roofs reuse exact surveyed vertices, stay with their original geometry bucket and cost under 2,200 triangles',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  const sources=new Set<number>()
  let added=0
  const coarse=new Map<string,Building[]>(),detailed=new Map<string,Building[]>()
  for(const [id,record,,x,z] of crowns){
    const tx=Math.floor(x/4),tz=Math.floor(z/4)
    const a=tx+'_'+tz,b=x+'_'+z
    if(!coarse.has(a)){
      const tile=await loadTile(tx,tz,'distant')
      await loadTerrain(tx*2048,tz*2048)
      coarse.set(a,elevateTile(tile).buildings)
    }
    if(!detailed.has(b)){
      const [cell,tile]=await Promise.all([loadRoofs(tx,tz),loadTile(x,z)])
      detailed.set(b,measuredProfiles(applySurveys(tile,cell),cell).buildings)
    }
    assert.ok(!sources.has(id))
    sources.add(id)
    const tower=coarse.get(a)!.find(b=>b.id===id)!
    assert.ok(tower,id.toString())
    const parts=skylineRoof(tower)
    assert.ok(parts&&parts.length>1)
    const measurements=detailed.get(b)!.filter(p=>p.id===id&&p.doittId===record)
    const valid=new Set(measurements.map(signature))
    for(const crest of parts.slice(1)){
      assert.equal(crest.base,parts[0].height)
      assert.ok(valid.has(signature(crest)),id.toString())
      assert.ok(crest.roofY!.every(v=>v>crest.base))
    }
    assert.equal(skylineRoof({...tower,height:tower.height+.5}),undefined)
    assert.equal(skylineRoof({...tower,ownerX:x+1}),undefined)
    const triangles=(quality:'high'|'low')=>{
      const {batches,error}=build({id,buildings:[tower],tx,tz,detail:false,quality})
      assert.equal(error,undefined)
      assert.equal(batches.length,1)
      assert.deepEqual([batches[0].x,batches[0].z],[x,z])
      assert.ok(batches[0].position.every(Number.isFinite))
      return batches[0].triangles.length/3
    }
    const delta=triangles('high')-triangles('low')
    assert.ok(delta>0&&delta<=96)
    added+=delta
  }
  assert.ok(sources.size>=40)
  assert.ok(added<2200)
})

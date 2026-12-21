import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { loadTile, type Building, type GeoTile } from '../../src/geo'
import { loadTerrain, elevateTile } from '../../src/terrain'
import { loadRoofs, applySurveys } from '../../src/world/roofs'
import { contains, SpatialIndex } from '../../src/world/spatial'
import { surveyedTowers } from '../../src/world/landmarks/manhattan'
import { prepareCityLandmarks } from '../../src/city/theatre'
import { measuredProfiles, surveyGroup } from '../../src/city/surveys'
import links from '../../src/city/survey-links.json'

const read=(path:string)=>new Response(readFileSync('public'+path))
const family=(tile:GeoTile,id:number)=>tile.buildings.filter(b=>(b.parentId??b.id)===id)

test('every registered high-rise uses a unique municipal survey, matched after terrain elevation',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>read(url))
  const seen=new Set<number>()
  const tiles=new Set(links.map(([x,z])=>x+'_'+z))
  for(const key of tiles){
    const [x,z]=key.split('_').map(Number)
    const [tile,cell]=await Promise.all([loadTile(x,z),loadRoofs(Math.floor(x/4),Math.floor(z/4)),loadTerrain(x*512,z*512)])
    assert.ok(cell,key)
    const base=surveyedTowers(applySurveys(elevateTile(tile),cell))
    const full=prepareCityLandmarks(base,cell)
    for(const [tx,tz,id,record,signature,shaft] of links){
      if(tx!==x||tz!==z)continue
      const old=family(base,id),revised=family(full,id)
      assert.equal(surveyGroup(old).signature,signature,key)
      assert.ok(!seen.has(record)&&!base.buildings.some(b=>b.doittId===record),key)
      seen.add(record)
      assert.ok(revised.length>old.length,id.toString())
      const measured=revised.filter(b=>b.doittId===record)
      assert.ok(measured.length)
      for(const p of measured){
        assert.equal(p.roofY?.length,p.points.length/2)
        assert.ok(p.height>p.base)
        assert.ok(p.roofY!.every(v=>v>=p.base))
      }
      // A split property may acquire a detailed crown, but never a
      // replacement for the other wings of its podium.
      if(shaft)for(const b of old)if(b.id!==shaft)assert.ok(revised.includes(b))
    }
    assert.equal(measuredProfiles(full,cell),full)
  }
  assert.equal(seen.size,links.length)
})

test('a missing, redeveloped or incomplete source preserves the original model',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>read(url))
  const tile=await loadTile(1,-1),cell=await loadRoofs(0,-1)
  const buildings=family(tile,531751310)
  assert.ok(buildings.length>1)
  const source={...tile,buildings}
  assert.equal(measuredProfiles(source,null),source)
  for(const change of [
    (b:Building)=>({...b,height:b.height+2}),
    (b:Building)=>({...b,year:2025}),
    (b:Building)=>({...b,points:b.points.map((p,i)=>i?p:p+.125)}),
  ]) {
    const revision={...tile,buildings:[change(buildings[0]),...buildings.slice(1)]}
    assert.equal(measuredProfiles(revision,cell),revision)
  }
  const incomplete={...tile,buildings:buildings.slice(1)}
  assert.equal(measuredProfiles(incomplete,cell),incomplete)
  const coarse={...source,lod:'distant' as const}
  assert.equal(measuredProfiles(coarse,cell),coarse)
})

test('the Midtown tower keeps its mapped podium, stepped upper surfaces and collision in agreement',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>read(url))
  const tile=await loadTile(1,-1),cell=await loadRoofs(0,-1)
  await loadTerrain(512,-512)
  const base=applySurveys(elevateTile(tile),cell)
  const full=prepareCityLandmarks(base,cell)
  const tower=family(full,531751310).filter(b=>b.id===2155808191)
  const levels=tower.map(b=>Math.round((b.height-b.ground!)*100)).sort((a,b)=>a-b)
  assert.deepEqual(levels,[14460,15345,15640,15640,15640])
  const spatial=new SpatialIndex()
  spatial.add(full)
  for(const b of tower){
    const [x,z]=b.points
    assert.ok(spatial.query(x,z,.2).includes(b))
  }
  const atLaunch=(b:Building)=>contains(b,540.767,-364.368)
  const perch=base.buildings.filter(atLaunch)
  assert.ok(perch.length)
  assert.deepEqual(full.buildings.filter(atLaunch),perch)
})

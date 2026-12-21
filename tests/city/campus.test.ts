import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {loadTile,DISTANT_SIZE,type Building} from '../../src/geo'
import {CAMPUS} from '../../src/game/places'
import {loadTerrain,elevateTile} from '../../src/terrain'
import {campusBuildings} from '../../src/world/landmarks/campus'
import {build} from '../../src/city/kernel'
import type {Quality} from '../../src/environment'

function count(tx:number,tz:number,quality:Quality,buildings:Building[]){
  const result=build({tx,tz,id:1,detail:false,quality,buildings})
  assert.equal(result.error,undefined)
  return result.batches.reduce((n,b)=>n+b.triangles.length/3,0)
}

test('sparse university districts keep substantial mapped halls under a bounded cost',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  for(const pin of [CAMPUS[0],CAMPUS[1],CAMPUS[4]]){
    const tx=Math.floor(pin.x/DISTANT_SIZE),tz=Math.floor(pin.z/DISTANT_SIZE)
    const [tile]=await Promise.all([loadTile(tx,tz,'distant'),loadTerrain(pin.x,pin.z)])
    const buildings=campusBuildings(elevateTile(tile)).buildings
    const control=buildings.map(b=>b.kind==='institutional'?{...b,kind:'other' as const}:b)
    for(const quality of ['low','medium','high'] as const){
      const delta=count(tx,tz,quality,buildings)-count(tx,tz,quality,control)
      assert.ok(delta<(quality==='low'?2500:1800))
      if(quality==='low')assert.ok(delta>600,pin.name)
    }
  }
})

test('one school or a dense city block keeps the normal distant mesh budget',()=>{
  const block:Building[]=Array.from({length:200},(_,i)=>{
    const x=32*(i%10),z=24*Math.floor(i/10)
    return {id:i+1,kind:'other',base:0,height:16,roof:'flat',points:[x,z,x+26,z,x+26,z+18,x,z+18]}
  })
  const tagged=block.map(b=>({...b,kind:'institutional' as const}))
  const low=(b:Building[])=>count(0,0,'low',b)
  assert.equal(low(block),low([tagged[0],...block.slice(1)]))
  const towers=block.map(b=>({...b,id:b.id+1000,base:16,height:96}))
  assert.equal(low([...block,...towers]),low([...tagged,...towers]))
})

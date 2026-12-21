import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {loadTile} from '../../src/geo'
import {makeCell} from '../../src/street/network'
import {planting} from '../../src/street/planting'
import {meadowPatch} from '../../src/street/tufts'
import {pack,unpack,encodeTrees,decodeTrees} from '../../src/street/transfer'
import {contains} from '../../src/world/spatial'
import type {GeoTile} from '../../src/geo/types'

function verify(tile:GeoTile){
  const cell=makeCell(tile)
  const job=pack(tile,cell,'high')
  const trees=decodeTrees(encodeTrees(planting(makeCell(unpack(job),job.urban))))
  const wet=tile.areas.filter(a=>a.kind==='water')
  const submerged=trees.filter(t=>wet.some(a=>contains(a,t.x,t.z)))
  assert.equal(submerged.length,0,'submerged trees out of '+trees.length)
  for(const t of trees){
    assert.equal(Math.floor(t.x/tile.size),tile.tx)
    assert.equal(Math.floor(t.z/tile.size),tile.tz)
  }
  return trees
}

test('Hudson River Park overlaps open water west of Manhattan',async()=>{
  const previous=globalThis.fetch
  globalThis.fetch=async url=>new Response(await readFile('public'+String(url)))
  try {
    const tile=await loadTile(-4,-2)
    assert.ok(tile.areas.some(a=>a.kind==='park'))
    assert.ok(tile.areas.some(a=>a.kind==='water'))
    assert.ok(verify(tile).length>0)
  }finally{globalThis.fetch=previous}
})

test('Bryant Park keeps the central lawn open and the surveyed rows along its walk',async()=>{
  const previous=globalThis.fetch
  globalThis.fetch=async url=>new Response(await readFile('public'+String(url)))
  try {
    const tile=await loadTile(0,-2)
    const trees=verify(tile)
    let north=0,south=0
    for(const {x,z} of trees){
      // Local axes follow the east-west sides of the perimeter walk.
      const u=.876*(x-182)+.482*(z+596),v=.876*(z+596)-.482*(x-182)
      if(Math.abs(u)>43)continue
      assert.ok(v<=-28||v>=30)
      if(v> -36&&v< -30)north++
      if(v>31&&v<37)south++
    }
    assert.ok(north>=12&&south>=12)
    // The infill exclusion does not erase a newly surveyed tree.
    const extra=verify({...tile,trees:[...tile.trees,182,-596]})
    assert.ok(extra.some(t=>t.x===182&&t.z===-596))
  }finally{globalThis.fetch=previous}
})

test('Final tree coordinates respect lakes, dry islands and clipped tile edges',()=>{
  const box=[0,0,512,0,512,512,0,512]
  const tile:GeoTile={tx:0,tz:0,lod:'detail',size:512,buildings:[],roads:[],trees:[10,10,250,250],
    areas:[{kind:'woods',points:box},{kind:'water',points:[...box,210,210,210,290,290,290,290,210],holes:[4]}]}
  const trees=verify(tile)
  assert.ok(trees.length>20)
  assert.ok(trees.some(t=>t.x===250&&t.z===250))
  verify({...tile,areas:tile.areas.slice(0,1)})
})

test('The cut lawn stays shorter than surrounding park grass across tile refreshes',()=>{
  const cell=makeCell({tx:0,tz:-2,size:512,lod:'detail',buildings:[],roads:[],trees:[],
    areas:[{kind:'park',points:[0,-1024,512,-1024,512,-512,0,-512]}]})
  const grass=meadowPatch(cell,45,-149,11)
  assert.deepEqual(grass,meadowPatch(cell,45,-149,11))
  const border=meadowPatch(cell,39,-141,11)
  const mean=(roots:typeof grass)=>roots.reduce((n,root)=>n+root[3],0)/roots.length
  assert.ok(grass.length>60&&border.length>60)
  assert.ok(mean(grass)<mean(border)*.8)
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import type {Building,GeoTile} from '../../src/geo/types'
import {plan,gardenStyle,houseEntries} from '../../src/city/style'
import {Batch,emitBuilding} from '../../src/city/geometry'
import {dress} from '../../src/city/detail'
import {pack,unpack} from '../../src/street/transfer'
import {makeCell} from '../../src/street/network'
import {streets} from '../../src/street/surfaces'

const home:Building={id:3,base:0,height:5.6,ground:0,minGround:-.4,kind:'residential',
  material:'wood',points:[-19438,-7270,-19418,-7270,-19418,-7260,-19438,-7260]}

test('Residential trim and entrances stay registered to the ground-floor panels',()=>{
  const batch=new Batch()
  const s=emitBuilding(batch,home,true)!
  assert.equal(s.style,24)
  assert.equal(s.floors,1)
  const entries=houseEntries(home,s,s.style)
  const geometry=batch.build()
  const panel=geometry.getAttribute('panel')
  let doorVertices=0
  for(let i=0;i<panel.count;i++)if(panel.getX(i)===39)doorVertices++
  assert.equal(doorVertices,entries.size*4)
  const parts=dress({kind:'dress',quality:'medium',x:s.cx,z:s.cz},[[{b:home,s}]])
  const canopies=parts.batches.flatMap(b=>b.forms??[]).filter(f=>f.base<s.eave)
  assert.equal(canopies.length,entries.size)
  assert.ok(parts.batches.every(b=>b.position.every(Number.isFinite)))
  assert.equal(plan({...home,roof:'flat'}).pitch,0)
})

test('Garden and path geometry is identical in the worker and fallback',()=>{
  const tile:GeoTile={tx:-38,tz:-15,size:512,lod:'detail',roads:[],areas:[],trees:[],buildings:[home]}
  const cell=makeCell(tile)
  const restored=unpack(pack(tile,cell,'medium'))
  assert.equal(gardenStyle(restored.buildings[0]),24)
  const a=streets(cell,'medium')
  assert.ok(a.length>0)
  assert.deepEqual(a,streets(makeCell(restored,cell.urban),'medium'))
  assert.ok(a.some((v,i)=>i%14===6 && v===12))
  for(const kind of ['industrial','garage','commercial','office'] as const)
    assert.equal(gardenStyle({...home,kind}),0)
  assert.equal(gardenStyle({...home,roofY:[5.4,5.4,5.7,5.7]}),0)
})

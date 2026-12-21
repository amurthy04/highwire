import { test } from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import type {MotionBuilding,MotionWorld} from '../../src/motion/types'
import {touches} from '../../src/motion/geometry'
import {landing} from '../../src/game/patrol'
import {HOME} from '../../src/game/places'
import {makeCell} from '../../src/street/network'
import {BRIDGES} from '../../src/bridges'

const pin={x:70,z:80,name:'Center of campus building',area:'Princeton',street:true}
const direction=new Vector3(1,0,0)
const building:MotionBuilding={id:1,base:0,height:23,points:[62,60,78,60,78,97,62,97]}
const world:MotionWorld={floor:()=>0,water:()=>false,query:()=>[building]}

test('a street arrival clears the whole building and uses a real nearby sidewalk',()=>{
  const cell=makeCell({
    tx:0,tz:0,size:512,lod:'detail',areas:[],trees:[],buildings:[],
    roads:[{id:12,width:8,points:[90,1,90,206],lanes:2,oneWay:false,bridge:false,tunnel:false,kind:'residential'}]
  },.7)
  const {base,forward,perch}=landing(world,pin,direction,undefined,[cell])
  assert.equal(perch,false)
  assert.equal(base.y,0)
  assert.ok(!touches(building,base.x,base.z,.4))
  const {curb,walk}=cell.routes[0]
  assert.ok(Math.abs(90-base.x)>=curb)
  assert.ok(Math.abs(90-base.x)<=curb+walk)
  assert.equal(Math.abs(forward.z),1)
})
test('the street command never uses the perched pose, even at the home coordinate',()=>{
  const empty={...world,query:()=>[]}
  assert.equal(landing(empty,HOME,direction).perch,true)
  assert.equal(landing(empty,{...HOME,street:true},direction).perch,false)
})
test('absent sidewalk data, a pin inside masonry lands nearby without entering it',()=>{
  const {base}=landing(world,pin,direction)
  assert.ok(!touches(building,base.x,base.z,.4))
  assert.ok(Math.hypot(pin.x-base.x,pin.z-base.z)<20)
  assert.equal(base.y,0)
  assert.equal(landing(world,{...pin,street:false},direction).base.y,23)
})
test('on a bridge, street travel prefers the deck over the river bottom',()=>{
  const {x,z,deck}=BRIDGES[0]
  const overWater={...world,water:()=>true,query:()=>[{
    id:2,base:deck-2,height:deck,points:[x-8,z-8,x+8,z-8,x+8,z+8,x-8,z+8]
  }]}
  assert.equal(landing(overWater,{...pin,x,z},direction).base.y,deck)
})
test('raised architecture allows safe pedestrian passage under high spans',()=>{
  const elevated={...world,query:()=>[{...building,base:6}]}
  assert.deepEqual(landing(elevated,pin,direction).base.toArray(),[pin.x,0,pin.z])
})

import {PICKS} from '../../src/game/places'
import {arrivalView} from '../../src/game/views'

test('Campus and harbor street arrivals aim at the landmark, leaving rooftop travel untouched',()=>{
  for(const index of [8,9,10,11,12,13]) {
    const place=PICKS[index]
    const focus=arrivalView(place)!
    const empty={...world,query:()=>[]}
    const {base,forward}=landing(empty,{...place,street:true},direction.clone())
    const landmark=new Vector3(focus.look.x-base.x,0,focus.look.z-base.z).normalize()
    assert.ok(landmark.dot(forward)>.999)
    const rooftop=landing(empty,{...place,street:false},direction.clone())
    assert.equal(rooftop.base.x,place.x)
    assert.equal(rooftop.base.z,place.z)
  }
  assert.equal(!!arrivalView(HOME),false)
})

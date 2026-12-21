import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion,type MotionBuilding} from '../../src/motion'
import {block,city,north,still} from './fixtures'

const reel={forward:north,move:still,swing:true,glide:true}
const facade=block(1,13,-95,24,65,92)
function gliding(hz:number,buildings:MotionBuilding[]=[facade],manual=false){
  const m=new Motion(city(buildings))
  m.manualSwing=manual
  m.teleport(new Vector3(0,87,0),north)
  m.setVelocity(new Vector3(0,-1,-19))
  m.update(1/hz,reel)
  assert.equal(m.mode,'glide')
  assert.equal(m.anchors.length,0)
  return m
}

test('One neutral trick tap during a web search descends to a reachable hook and reels on it',()=>{
  for(const hz of [24,30,60,120,144]){
    const m=gliding(hz)
    let contact=0
    for(let i=0;i<2*hz;i++){
      m.update(1/hz,{...reel,trick:i===0})
      assert.equal(m.trickChain,0)
      assert.ok(m.invertReel)
      if(!m.anchors.length)assert.equal(m.reelSpeed,0)
      else if(!contact)contact=i/hz
    }
    assert.ok(contact>.93&&contact<1.3)
    assert.equal(m.anchors[0].buildingId,facade.id)
    assert.ok(m.anchors[0].carried&&m.reelSpeed>4)
  }
})

test('A blocked descent, empty skyline or manual cable leaves the wings open and expires the tap',()=>{
  for(const [buildings,manual] of [
    [[facade,block(2,-3,-23,9,10,78)],false],
    [[],false],
    [[facade],true],
  ] as const){
    const m=gliding(60,[...buildings],manual)
    for(let i=0;i<120;i++){
      m.update(1/60,{...reel,trick:i===0})
      assert.equal(m.mode,'glide')
      if(i<60)assert.ok(m.invertReel)
    }
    assert.ok(!m.invertReel)
    assert.equal(m.trickChain,0)
  }
})

test('Steering or releasing either control cancels a pending inversion through the next catch',()=>{
  for(const cancel of [{swing:false},{glide:false},{move:new Vector3(1,0,0)}]){
    const m=gliding(60)
    m.update(1/60,{...reel,trick:true})
    assert.equal(m.mode,'fall')
    assert.ok(m.invertReel)
    m.update(1/60,{...reel,...cancel})
    if(!('glide' in cancel))assert.equal(m.mode,'glide')
    for(let i=0;i<120;i++){
      m.update(1/60,reel)
      assert.ok(!m.invertReel)
      assert.equal(m.trickChain,0)
    }
  }
})

test('Air tricks keep their original keys and raw stick direction when the camera consumes movement',()=>{
  for(const [keys,name] of [
    [{swing:false,glide:false},'Backflip'],
    [{swing:false},'Backflip'],
    [{glide:false},'Backflip'],
    [{horizontal:1},'Right barrel roll'],
    [{vertical:1},'Frontflip'],
    [{vertical:-1},'Layout backflip'],
    [{horizontal:-1,vertical:1},'Left corkscrew'],
  ] as const){
    const m=gliding(60)
    m.update(1/60,{...reel,...keys,trick:true})
    assert.equal(m.mode,'trick')
    assert.equal(m.trickName,name)
    assert.ok(!m.invertReel)
  }
})

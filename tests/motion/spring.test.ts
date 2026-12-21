import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import {springElevation} from '../../src/motion/vault'
import {block,city,north,still} from './fixtures'

const rates=[24,30,60,120,144]

function launch(hz:number,kind:'rail'|'ledge',gap:number,rise:number){
  const buildings=[block(22,-20,-70-gap,40,42,9+rise)]
  if(kind==='ledge')buildings.push(block(11,-12,-40,24,12,9))
  const world=city(buildings)
  if(kind==='rail')world.perches=()=>[{kind,id:-620,pos:new Vector3(0,9,-28),
    edge:new Vector3(1,0,0),distance:28}]
  const m=new Motion(world)
  m.teleport(new Vector3(0,kind==='rail'?0:9,0),north,kind==='ledge')
  for(let i=0;i<4*hz&&m.mode!=='spring';i++)
    m.update(1/hz,{forward:north,move:still,zip:i===0,jump:m.pointWindow})
  assert.equal(m.mode,'spring')
  assert.equal(m.pointTarget?.kind,kind)
  assert.equal(m.pointTarget?.id,kind==='rail'?-620:11)
  assert.ok(m.pointPerfect)
  return m
}

test('A timed push off a lamp or roof clears both close and distant setbacks',()=>{
  const cases=[['rail',24,13,34],['ledge',24,13,34],['ledge',4.4,11,9]] as const
  for(const hz of rates)for(const [kind,gap,rise,minimum] of cases){
    const m=launch(hz,kind,gap,rise)
    const edge=-28-gap
    for(let i=0;i<.8*hz&&m.pos.z>edge;i++){
      m.update(1/hz,{forward:north,move:north})
      assert.ok(!m.grounded&&m.mode!=='wallrun'&&m.mode!=='vault')
    }
    assert.ok(m.pos.z<=edge&&m.pos.y>9+rise)
    assert.ok(m.vel.dot(north)>minimum,'keep carrying forward over the lip')
  }
})

test('An unavoidable wall takes a lamp spring into a fast upward stride',()=>{
  for(const hz of rates)for(const gap of [1.2,7]){
    const m=launch(hz,'rail',gap,184)
    let loss=0
    for(let i=0;i<.7*hz&&m.mode!=='wallrun';i++){
      const before=m.vel.length()
      m.update(1/hz,{forward:north,move:north})
      loss=Math.max(loss,before-m.vel.length())
    }
    assert.equal(m.mode,'wallrun')
    assert.ok(m.wallNormal.z>.99&&m.vel.y>37)
    assert.ok(loss<5,`lost ${loss} m/s at ${hz} Hz`)
  }
})

test('A fast Midtown lamp launch clears the lower roof and leaves room to steer before the tower',()=>{
  // Surveyed footprints on the same line of travel, 11.2 and 18.5 m ahead.
  const world=city([
    {id:2155809615,base:18.977,height:33.977,points:[92.1875,-755.0625,95.5625,-761.125,
      122,-745.8125,135.375,-768.8125,139.5625,-766.375,152.0625,-787.8125,135.5625,-797.3125,
      137.125,-800.125,155.1875,-790.0625,125.125,-736.8125]},
    {id:2155808004,base:19.009,height:298.009,points:[110.4375,-752.5,134.875,-768.5625,
      135.375,-768.8125,122,-745.8125]},
  ])
  const start=new Vector3(136.598,28.454,-733.889)
  const forward=new Vector3(-41.32,0,-34.99).normalize(),speed=63.58
  const y=springElevation(world,start,forward,speed,.5235)
  const h=speed*Math.sqrt(1-y*y)
  assert.ok(h>12&&h<21)
  for(const side of [-1,1]){
    const move=new Vector3(-forward.z*side,0,forward.x*side)
    const m=new Motion(world)
    m.teleport(start,forward)
    m.setVelocity(forward.clone().multiplyScalar(h).setY(speed*y))
    for(let i=0;i<72;i++){
      m.update(1/120,{forward,move})
      assert.ok(m.vel.length()>51&&m.mode!=='wallrun')
    }
    const offset=m.pos.clone().sub(start)
    assert.ok(offset.dot(move)>1&&offset.dot(forward)>7)
  }
})

test('Open, glancing and underpass routes keep the chosen launch angle',()=>{
  const p=new Vector3(0,9,0)
  const wall=city([block(1,1.2,-60,10,70,150)])
  const bridge=city([block(2,-15,-12,30,9,22,17)])
  const shoulder=city([block(3,.45,-60,10,70,90)])
  const glance=new Vector3(.17,0,-1).normalize()
  const along=new Vector3(.036,0,-1).normalize()
  for(const pitch of [.23,.36,.776]){
    assert.equal(springElevation(wall,p,north,64,pitch),pitch)
    assert.equal(springElevation(wall,p,glance,64,pitch),pitch)
    assert.equal(springElevation(shoulder,p,along,64,pitch),pitch)
  }
  assert.equal(springElevation(bridge,p,north,64,.23),.23)
})

test('The push fits between a projecting ceiling and the next raised lip',()=>{
  const world=city([block(1,-12,-7,24,10,18,16),block(2,-12,-30,24,12,18)])
  const speed=56,y=springElevation(world,new Vector3(0,9,0),north,speed,.23)
  const heightAt=(d:number)=>{
    const t=d/(speed*Math.sqrt(1-y*y))
    return 9+y*speed*t-4.905*t*t
  }
  assert.ok(heightAt(7.4)+1.85<16)
  assert.ok(heightAt(17.6)>18)
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import {findRoll} from '../../src/motion/rollout'
import {block,city,north,still} from './fixtures'

const rates=[24,30,60,120,144]
function drop(h=16,down=40,w=city()){
  const m=new Motion(w)
  m.teleport(new Vector3(0,2,0),north)
  m.setVelocity(new Vector3(0,-down,-h))
  return m
}
test('A shoulder roll absorbs a fast dive before running or stopping',()=>{
  for(const hz of rates)for(const move of [north,still]){
    const m=drop()
    let last=16,count=0,furthest=0
    for(let k=0;k<hz*1.3;k++){
      m.update(1/hz,{move,forward:north})
      if(m.mode==='land'){
        assert.ok(m.rollout&&m.grounded)
        assert.ok(Math.abs(m.vel.z+last)*hz<70)
        count++
        furthest=-m.pos.z
      }
      last=-m.vel.z
    }
    assert.ok(count/hz>.53&&count/hz<.68)
    assert.ok(furthest>5&&furthest<7)
    assert.ok(m.grounded&&!m.rollout)
    assert.equal(m.mode,move===north?'run':'idle')
    assert.ok(Math.abs(m.vel.z+(move===north?10.5:0))<.08)
  }
})
test('A roll can be interrupted by a fresh jump, swing, dodge or launch',()=>{
  for(const key of ['jump','swing','evade','boost']){
    const m=drop()
    for(let k=0;k<21;k++)m.update(1/60,{move:north,forward:north})
    assert.ok(m.rollout)
    m.update(1/60,{move:north,forward:north,[key]:true})
    assert.ok(!m.rollout)
    assert.notEqual(m.mode,'land')
  }
})
test('A high vertical landing settles into a crouch and maintains support at a wall',()=>{
  for(const hz of rates){
    const m=drop(16,40,city([block(1,-4,-6,8,4,50)]))
    let count=0,hold=0
    for(let i=0;i<hz;i++){
      m.update(1/hz,{move:still,forward:north})
      if(m.mode!=='land')continue
      count++
      assert.ok(!m.rollout)
      if(m.landingWall?.contact===1){
        assert.ok(m.landingWall.gap<=.49&&m.landingWall.normal.z>.99)
        hold++
      }
    }
    assert.ok(count/hz>.37&&hold/hz>.29)
    assert.ok(!m.landingWall&&m.mode==='idle'&&m.pos.z>=-1.60001)
  }
})
test('Do not roll off roofs, over water, through counters or into traffic',()=>{
  const east=new Vector3(14,0,0)
  const find=(w:ReturnType<typeof city>,y=0)=>findRoll(w,new Vector3(0,y,0),east,29,8,1)
  assert.ok(find(city()))
  assert.equal(find(city([block(11,-2,-3,6,6,50)]),50),undefined)
  assert.equal(find(city([block(12,3,-1,1,2,1)])),undefined)
  assert.equal(find(city([],true)),undefined)
  const traffic=city()
  traffic.obstacles=()=>[{kind:'vehicle',id:1,base:0,height:1.5,x:4,z:-.8,dx:1,dz:0,halfLength:2.3,halfWidth:.86,speed:0}]
  assert.equal(find(traffic),undefined)
})
test('An early second launch reports cooldown only on demand',()=>{
  const m=drop(12,3)
  const step=(boost:boolean)=>m.update(1/60,{move:still,forward:north,boost})
  step(true);step(false)
  assert.ok(m.boostCooldown>2)
  assert.equal(m.launchWait,0)
  step(true)
  assert.equal(m.launchWait,m.boostCooldown)
  for(let i=0;i<24;i++)step(false)
  assert.equal(m.launchWait,0)
  for(let i=0;i<240;i++)step(true)
  assert.equal(m.launchWait,0)
  assert.equal(m.mode,'charge')
})
